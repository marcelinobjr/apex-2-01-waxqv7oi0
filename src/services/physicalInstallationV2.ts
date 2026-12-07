// src/services/physicalInstallationV2.ts
// APEX 2.01 — ETAPA F1A — Instalação física transacional por cockpit.
//
// Princípio fundamental (Etapa F): desenvolvimento de especificação e fabricação
// NÃO melhoram desempenho automaticamente. Somente a unidade física
// EFETIVAMENTE INSTALADA conta — e a aplicação dos efeitos esportivos é a F2,
// FORA do escopo desta etapa. Aqui NÃO se altera: atributos globais, ganhos de
// P&D, classificação de desempenho, tempos de volta, motor de corrida ou desgaste.
//
// Regras financeiras (F1A): instalar uma unidade já fabricada e paga custa
// EXATAMENTE US$ 0, consome teto 0 e 0 pontos industriais. Nenhum lançamento
// fictício: o recibo operacional registra o custo zero de forma idempotente.
//
// Idempotência (F1A-17): a chave identifica UMA operação específica (reenvio da
// MESMA operação é idempotente) mas nunca bloqueia substituições legítimas
// futuras — V1→V2, V2→V1 e V1→V2 novamente são três chaves distintas.
//
// Unidades de potência (F1A-18): EXCLUÍDAS integralmente desta operação.
//
// Gate (F1A-16): enquanto INDUSTRIAL_ORDERS_ENABLED / RD_SPECIFICATIONS_ENABLED
// estiverem false, a operação é INDISPONÍVEL em qualquer camada (servidor e
// funções puras desta arquivo). Nenhuma constante local autoriza a operação.

import pb from '@/lib/pocketbase/client'
import { APP_VERSION } from '@/config/version'

// ============================ FAMÍLIAS E ESTADOS ============================

/** Famílias de chassi abrangidas pela instalação física da Engenharia V2. */
export const PHYSICAL_INSTALLATION_FAMILIES = [
  'floor',
  'diffuser',
  'brakes',
  'front_wing',
  'rear_wing',
  'gearbox',
  'sidepods',
  'suspension',
] as const

export type PhysicalInstallationFamily = (typeof PHYSICAL_INSTALLATION_FAMILIES)[number]

/** Unidades de potência: integralmente EXCLUÍDAS da F1A (F1A-18). */
export const POWER_UNIT_FAMILIES = ['engine'] as const

export type PowerUnitFamily = (typeof POWER_UNIT_FAMILIES)[number]

/** Famílias aceitas pela requisição (chassi + PU, para rejeição explícita). */
export type PhysicalInstallationFamilyRequest =
  | PhysicalInstallationFamily
  | PowerUnitFamily
  | (string & {})

/**
 * Estados canônicos de car_components.status (select do schema): somente
 * ACTIVE_INSTALLED | AVAILABLE_BENCH | MAINTENANCE | RETIRED. Estados
 * destruído/irrecuperável/arquivado não existem no select — chegam ao hook
 * como requisições inválidas e são rejeitados (F1A-07).
 */
export type PhysicalUnitStatus =
  | 'AVAILABLE_BENCH'
  | 'ACTIVE_INSTALLED'
  | 'MAINTENANCE'
  | 'RETIRED'
  | 'DESTROYED'
  | 'IRRECOVERABLE'
  | 'ARCHIVED'

/** Estados físicos que INVIABILIZAM a instalação (F1A-06/07). */
export const PHYSICAL_UNIT_INELIGIBLE_STATUSES: readonly PhysicalUnitStatus[] = [
  'MAINTENANCE',
  'DESTROYED',
  'IRRECOVERABLE',
  'RETIRED',
  'ARCHIVED',
]

/** Integridade mínima para instalação (> 25%). */
export const PHYSICAL_INSTALLATION_MIN_INTEGRITY_PCT = 25

/** Estado canônico de especificação LIBERADA (contrato 0125). */
export const RELEASED_SPECIFICATION_STATES = ['LIBERADA'] as const

/**
 * Limite canônico da chave de idempotência DO CLIENTE (F1A-17). O servidor
 * grava a chave em career_receipts.idempotency_key (max:120) com prefixo
 * curto 'F1A:' — a chave do cliente fica ≤100, com folga para o prefixo.
 */
export const PHYSICAL_INSTALLATION_IDEMPOTENCY_KEY_MAX = 100

// ============================== CONTRATOS ==================================

export interface PhysicalInstallationUnit {
  id: string
  component_type: string
  career_id: string
  team_id: string
  season_year: number
  physical_serial: string
  condition_pct: number
  status: PhysicalUnitStatus
  is_installed: boolean
  car_index: number
  mileage_km: number
  specification_id: string | null
  specification_version: number
  usage_history: unknown[]
  installation_history: unknown[]
  maintenance_history: unknown[]
}

export interface PhysicalInstallationSpecification {
  id: string
  component_family: string
  release_state: string
  career_id: string
  team_id: string
  season_year: number
}

export interface PhysicalInstallationRequest {
  careerId: string
  teamId: string
  seasonYear: number
  family: PhysicalInstallationFamilyRequest
  targetCockpit: 1 | 2
  newUnitId: string
  /** Unidade atualmente instalada no cockpit de destino, quando existir. */
  currentUnitId?: string | null
  /** Chave de idempotência DESTA operação específica (F1A-17). */
  idempotencyKey: string
}

export interface PhysicalInstallationWeekendState {
  /** Estado esportivo persistido existe e é comprovável (falso ⇒ bloqueio conservador). */
  hasPersistedState: boolean
  parcFermé: boolean
  operationalWindowOpen: boolean
}

export interface PhysicalInstallationContext {
  units: PhysicalInstallationUnit[]
  specifications: PhysicalInstallationSpecification[]
  weekend: PhysicalInstallationWeekendState
  gates: { industrialOrdersEnabled: boolean; rdSpecificationsEnabled: boolean }
  /** Autorizações de revisão ativas por unidade (F1A-19). */
  activeRevisionUnitIds?: string[]
  /** Temporada operacional válida. */
  seasonOperational?: boolean
  /** Recibos já registrados (para o caminho idempotente em memória). */
  receipts?: PhysicalInstallationReceipt[]
  /** Injeção de falha para o teste de rollback integral (F1A-14). */
  faultAfterRemoval?: boolean
}

export type PhysicalInstallationRejectionCode =
  | 'FEATURE_DISABLED'
  | 'POWER_UNIT_FAMILY'
  | 'UNKNOWN_FAMILY'
  | 'REQUEST_MALFORMED'
  | 'UNIT_NOT_FOUND'
  | 'SCOPE_MISMATCH'
  | 'FAMILY_MISMATCH'
  | 'STATUS_INELIGIBLE'
  | 'MAINTENANCE_STATUS'
  | 'INTEGRITY_BELOW_MINIMUM'
  | 'UNIT_ALREADY_INSTALLED_OTHER_COCKPIT'
  | 'SPECIFICATION_LINK_MISSING'
  | 'SPECIFICATION_NOT_RELEASED'
  | 'SPECIFICATION_SCOPE_MISMATCH'
  | 'REVISION_CONFLICT'
  | 'REGULATORY_BLOCKED'
  | 'SEASON_NOT_OPERATIONAL'
  | 'STALE_EXPECTATION'
  | 'COCKPIT_OCCUPIED'

export interface PhysicalInstallationStep {
  order: number
  kind:
    | 'VALIDATE'
    | 'DETACH_PREVIOUS'
    | 'RETURN_TO_STOCK'
    | 'INSTALL'
    | 'WRITE_HISTORY'
    | 'PERSIST_IDEMPOTENT'
  description: string
}

export interface PhysicalInstallationReceipt {
  actionType: 'ENGINEERING_INSTALLATION_V2'
  idempotencyKey: string
  costUsd: 0
  costCapConsumedUsd: 0
  industrialPoints: 0
  newUnitId: string
  removedUnitId: string | null
  targetCockpit: 1 | 2
  at: string
}

export interface PhysicalInstallationDecision {
  authorized: boolean
  costUsd: 0
  costCapConsumedUsd: 0
  industrialPoints: 0
  /** Verdadeiro quando a requisição é reenvio de operação já registrada. */
  idempotent?: boolean
  rejectionCode?: PhysicalInstallationRejectionCode
  rejectionMessage?: string
  steps: PhysicalInstallationStep[]
}

export interface PhysicalInstallationExecutionResult {
  ok: boolean
  idempotent: boolean
  code?: PhysicalInstallationRejectionCode
  message?: string
  rolledBack?: boolean
  unitsAfter?: PhysicalInstallationUnit[]
  receipt?: PhysicalInstallationReceipt
}

export interface PhysicalInstallationServerResponse {
  ok: boolean
  idempotent?: boolean
  code?: string
  message?: string
  receipt?: PhysicalInstallationReceipt
}

// ============================ REGRAS PURAS =================================

export function isPowerUnitFamily(family: string): family is PowerUnitFamily {
  return (POWER_UNIT_FAMILIES as readonly string[]).includes(family)
}

export function isPhysicalInstallationFamily(family: string): family is PhysicalInstallationFamily {
  return (PHYSICAL_INSTALLATION_FAMILIES as readonly string[]).includes(family)
}

export function buildInstallationIdempotencyKey(input: {
  careerId: string
  teamId: string
  seasonYear: number
  family: string
  targetCockpit: 1 | 2
  newUnitId: string
  previousUnitId?: string | null
  /** Sequência da operação (nonce): V1→V2, V2→V1, V1→V2 têm sequências distintas. */
  sequence: number
}): string {
  // Formato compacto: o servidor grava com prefixo 'F1A:' em um campo max:120.
  return [
    'I',
    input.careerId,
    input.teamId,
    input.seasonYear,
    input.family,
    input.targetCockpit,
    input.newUnitId,
    input.previousUnitId ?? '-',
    input.sequence,
  ].join('~')
}

function cloneUnits(units: PhysicalInstallationUnit[]): PhysicalInstallationUnit[] {
  return units.map((u) => ({
    ...u,
    usage_history: [...u.usage_history],
    installation_history: [...u.installation_history],
    maintenance_history: [...u.maintenance_history],
  }))
}

// car_index é BASE 1 no banco (migração 0004: min:1/max:2 — chassi C1 ⇒ 1,
// chassi C2 ⇒ 2; confirmado nos dados vivos). O cockpit N é car_index N.
function cockpitIndex(cockpit: 1 | 2): number {
  return cockpit
}

/**
 * Avalia a ELEGIBILIDADE completa da substituição (espelho das validações
 * server-side). NÃO aplica mutação: apenas decide.
 */
export function planPhysicalInstallation(
  request: PhysicalInstallationRequest,
  context: PhysicalInstallationContext,
): PhysicalInstallationDecision {
  const reject = (
    code: PhysicalInstallationRejectionCode,
    message: string,
    steps: PhysicalInstallationStep[] = [],
  ): PhysicalInstallationDecision => ({
    authorized: false,
    costUsd: 0,
    costCapConsumedUsd: 0,
    industrialPoints: 0,
    rejectionCode: code,
    rejectionMessage: message,
    steps,
  })

  // F1A-16: gates desativados ⇒ operação indisponível, SEM qualquer mutação.
  if (!context.gates.industrialOrdersEnabled || !context.gates.rdSpecificationsEnabled) {
    return reject(
      'FEATURE_DISABLED',
      'Instalação física da Engenharia V2 indisponível: gates INDUSTRIAL_ORDERS_ENABLED/RD_SPECIFICATIONS_ENABLED desativados (Etapa F1B pendente).',
    )
  }

  // F1A-18: unidades de potência NUNCA passam por esta operação.
  if (isPowerUnitFamily(request.family)) {
    return reject(
      'POWER_UNIT_FAMILY',
      'Unidades de potência são integralmente excluídas da instalação física da Engenharia V2 (F1A-18).',
    )
  }
  if (!isPhysicalInstallationFamily(request.family)) {
    return reject(
      'UNKNOWN_FAMILY',
      `Família desconhecida para instalação física: ${request.family}.`,
    )
  }

  if (
    !request.careerId ||
    !request.teamId ||
    !request.seasonYear ||
    (request.targetCockpit !== 1 && request.targetCockpit !== 2) ||
    !request.newUnitId ||
    !request.idempotencyKey
  ) {
    return reject(
      'REQUEST_MALFORMED',
      'Requisição incompleta: carreira, equipe, temporada, cockpit (1|2), unidade e chave de idempotência são obrigatórios.',
    )
  }

  if (context.seasonOperational === false) {
    return reject(
      'SEASON_NOT_OPERATIONAL',
      'Temporada não está operacional para instalação física.',
    )
  }

  // Unidade selecionada — registro real, persistido.
  const newUnit = context.units.find((u) => u.id === request.newUnitId)
  if (!newUnit) {
    return reject(
      'UNIT_NOT_FOUND',
      'Unidade selecionada não encontrada no inventário físico persistido.',
    )
  }

  if (
    newUnit.career_id !== request.careerId ||
    newUnit.team_id !== request.teamId ||
    newUnit.season_year !== request.seasonYear
  ) {
    return reject(
      'SCOPE_MISMATCH',
      'Unidade pertence a outra carreira/equipe/temporada (escopo divergente da requisição).',
    )
  }

  if (newUnit.component_type !== request.family) {
    return reject(
      'FAMILY_MISMATCH',
      `Unidade é da família ${newUnit.component_type} e não corresponde à posição ${request.family}.`,
    )
  }

  if (newUnit.status === 'MAINTENANCE') {
    return reject(
      'MAINTENANCE_STATUS',
      'Unidade está em manutenção e não pode ser instalada (F1A-06).',
    )
  }
  if (PHYSICAL_UNIT_INELIGIBLE_STATUSES.includes(newUnit.status)) {
    return reject(
      'STATUS_INELIGIBLE',
      `Unidade em estado ${newUnit.status} não é elegível (destruída, irrecuperável, aposentada ou arquivada).`,
    )
  }
  if (newUnit.condition_pct <= PHYSICAL_INSTALLATION_MIN_INTEGRITY_PCT) {
    return reject(
      'INTEGRITY_BELOW_MINIMUM',
      `Integridade ${newUnit.condition_pct}% ≤ 25%: instalação bloqueada (F1A-08).`,
    )
  }
  if (newUnit.is_installed && newUnit.car_index !== cockpitIndex(request.targetCockpit)) {
    return reject(
      'UNIT_ALREADY_INSTALLED_OTHER_COCKPIT',
      'Unidade já está instalada no outro cockpit; dupla instalação é proibida (F1A-11).',
    )
  }

  // Vínculo unidade↔especificação: NUNCA inferido do nome V1/V2/V3 (item 5).
  const spec = context.specifications.find((s) => s.id === newUnit.specification_id)
  if (!newUnit.specification_id || !spec) {
    return reject(
      'SPECIFICATION_LINK_MISSING',
      'Vínculo técnico unidade↔especificação ausente ou inconsistente; vínculos fictícios não são criados para componentes legados.',
    )
  }
  if (spec.component_family !== request.family) {
    return reject(
      'SPECIFICATION_SCOPE_MISMATCH',
      'Especificação vinculada pertence a outra família.',
    )
  }
  if (
    spec.career_id !== request.careerId ||
    spec.team_id !== request.teamId ||
    spec.season_year !== request.seasonYear
  ) {
    return reject(
      'SPECIFICATION_SCOPE_MISMATCH',
      'Especificação vinculada pertence a outro escopo (carreira/equipe/temporada).',
    )
  }
  if (!(RELEASED_SPECIFICATION_STATES as readonly string[]).includes(spec.release_state)) {
    return reject(
      'SPECIFICATION_NOT_RELEASED',
      'Especificação técnica válida e LIBERADA é exigida; especificação não liberada bloqueia a instalação.',
    )
  }

  // F1A-19: conflito com autorização de revisão da mesma unidade.
  if ((context.activeRevisionUnitIds ?? []).includes(newUnit.id)) {
    return reject(
      'REVISION_CONFLICT',
      'Unidade possui autorização de revisão ativa; instalação e revisão são mutuamente exclusivas (F1A-19).',
    )
  }

  // F1A-15: validação regulamentar do estado persistido do fim de semana.
  if (
    !context.weekend.hasPersistedState ||
    context.weekend.parcFermé ||
    !context.weekend.operationalWindowOpen
  ) {
    return reject(
      'REGULATORY_BLOCKED',
      'Impedimento regulamentar: estado esportivo persistido ausente, parque fechado ou janela operacional fechada. Bloqueio conservador.',
    )
  }

  // Expectativa do cliente sobre a unidade atualmente instalada (F1A-20).
  const cockpit = cockpitIndex(request.targetCockpit)
  const installedInCockpit = context.units.find(
    (u) => u.is_installed && u.car_index === cockpit && u.component_type === request.family,
  )
  const expectedCurrent = request.currentUnitId ?? null
  if ((installedInCockpit?.id ?? null) !== expectedCurrent) {
    return reject(
      'STALE_EXPECTATION',
      'A unidade instalada no cockpit diverge da expectativa do cliente (estado desatualizado); reconsulte e refaça a solicitação.',
    )
  }
  if (installedInCockpit && installedInCockpit.id === newUnit.id) {
    return reject(
      'REQUEST_MALFORMED',
      'A unidade selecionada já é a instalada neste cockpit; use o caminho idempotente de reenvio.',
    )
  }

  // F1A-12: reenvio da MESMA operação ⇒ idempotente, sem nova mutação.
  const existingReceipt = (context.receipts ?? []).find(
    (r) => r.idempotencyKey === request.idempotencyKey,
  )
  if (existingReceipt) {
    return {
      authorized: true,
      costUsd: 0,
      costCapConsumedUsd: 0,
      industrialPoints: 0,
      idempotent: true,
      steps: [
        {
          order: 1,
          kind: 'PERSIST_IDEMPOTENT',
          description: `Recibo ${existingReceipt.idempotencyKey} já persistido: resultado idempotente, nenhuma nova mutação.`,
        },
      ],
    }
  }

  return {
    authorized: true,
    costUsd: 0,
    costCapConsumedUsd: 0,
    industrialPoints: 0,
    steps: [
      {
        order: 1,
        kind: 'VALIDATE',
        description: 'Unidade, escopo, especificação liberada e regulamento validados no servidor.',
      },
      ...(installedInCockpit
        ? [
            {
              order: 2,
              kind: 'DETACH_PREVIOUS' as const,
              description: `Retirar ${installedInCockpit.physical_serial} do cockpit ${request.targetCockpit}.`,
            },
            {
              order: 3,
              kind: 'RETURN_TO_STOCK' as const,
              description:
                'Retornar unidade anterior ao estoque preservando integridade, série, versão e quilometragem.',
            },
          ]
        : []),
      {
        order: 4,
        kind: 'INSTALL',
        description: `Instalar ${newUnit.physical_serial} exclusivamente no cockpit ${request.targetCockpit}.`,
      },
      {
        order: 5,
        kind: 'WRITE_HISTORY',
        description: 'Registrar histórico de instalação/remoção de ambas as unidades.',
      },
      {
        order: 6,
        kind: 'PERSIST_IDEMPOTENT',
        description: 'Persistir recibo operacional de custo zero (US$ 0, teto 0, 0 pontos).',
      },
    ],
  }
}

/**
 * Executor de SIMULAÇÃO TRANSACIONAL em memória: aplica os passos da decisão
 * com snapshot para rollback integral. NÃO prova atomicidade/concorrência de
 * servidor — isso é da transação real do hook (requiresBackend).
 */
export function executePhysicalInstallationSimulation(
  request: PhysicalInstallationRequest,
  context: PhysicalInstallationContext,
): PhysicalInstallationExecutionResult {
  const decision = planPhysicalInstallation(request, context)

  if (!decision.authorized || decision.idempotent) {
    // F1A-16/12: rejeição ou idempotência NUNCA mutam o estado.
    if (decision.idempotent) {
      const receipt = (context.receipts ?? []).find(
        (r) => r.idempotencyKey === request.idempotencyKey,
      )
      return { ok: true, idempotent: true, receipt, unitsAfter: cloneUnits(context.units) }
    }
    if (decision.rejectionCode === 'FEATURE_DISABLED') {
      return {
        ok: false,
        idempotent: false,
        code: 'FEATURE_DISABLED',
        message: decision.rejectionMessage,
        unitsAfter: cloneUnits(context.units),
      }
    }
    return {
      ok: false,
      idempotent: false,
      code: decision.rejectionCode,
      message: decision.rejectionMessage,
      unitsAfter: cloneUnits(context.units),
    }
  }

  const snapshot = cloneUnits(context.units)
  const units = cloneUnits(context.units)
  const now = new Date().toISOString()
  const cockpit = cockpitIndex(request.targetCockpit)
  const newUnit = units.find((u) => u.id === request.newUnitId)!
  const removedUnit = request.currentUnitId
    ? units.find((u) => u.id === request.currentUnitId)
    : undefined

  // (3)+(4) Retirar a anterior e retornar ao estoque quando recuperável.
  // car_index é PRESERVADO: o campo é number min:1/max:2 (migração 0004) —
  // gravar 0 violaria a validação. A retirada é provada por is_installed=false
  // + estado de estoque (espelho do hook transacional).
  if (removedUnit) {
    removedUnit.is_installed = false
    removedUnit.status =
      removedUnit.condition_pct > PHYSICAL_INSTALLATION_MIN_INTEGRITY_PCT
        ? 'AVAILABLE_BENCH'
        : 'MAINTENANCE'
    removedUnit.installation_history = [
      ...removedUnit.installation_history,
      {
        at: now,
        kind: 'REMOVED_TO_STOCK',
        carIndex: request.targetCockpit,
        counterpartyUnitId: newUnit.id,
        idempotencyKey: request.idempotencyKey,
      },
    ]
    if (context.faultAfterRemoval) {
      // F1A-14: falha intermediária ⇒ ROLLBACK INTEGRAL (estado = snapshot).
      return {
        ok: false,
        idempotent: false,
        code: 'STALE_EXPECTATION',
        message: 'Falha intermediária injetada: transação revertida integralmente.',
        rolledBack: true,
        unitsAfter: snapshot,
      }
    }
  }

  // (5) Instalar a nova unidade EXCLUSIVAMENTE no cockpit selecionado.
  newUnit.is_installed = true
  newUnit.car_index = cockpit
  newUnit.status = 'ACTIVE_INSTALLED'
  newUnit.installation_history = [
    ...newUnit.installation_history,
    {
      at: now,
      kind: 'INSTALLED',
      carIndex: request.targetCockpit,
      counterpartyUnitId: removedUnit?.id ?? null,
      idempotencyKey: request.idempotencyKey,
    },
  ]

  // (7) Recibo operacional de custo ZERO (sem lançamento financeiro fictício).
  const receipt: PhysicalInstallationReceipt = {
    actionType: 'ENGINEERING_INSTALLATION_V2',
    idempotencyKey: request.idempotencyKey,
    costUsd: 0,
    costCapConsumedUsd: 0,
    industrialPoints: 0,
    newUnitId: newUnit.id,
    removedUnitId: removedUnit?.id ?? null,
    targetCockpit: request.targetCockpit,
    at: now,
  }

  return { ok: true, idempotent: false, unitsAfter: units, receipt }
}

// ====================== CLIENTE DA OPERAÇÃO SERVER-SIDE ====================

/**
 * Submete a instalação física ao hook transacional
 * POST /api/apex/engineering/v2/installation.
 * Enquanto os gates estiverem desativados o servidor responde FEATURE_DISABLED
 * e nenhuma mutação acontece.
 */
export async function requestPhysicalInstallation(
  request: PhysicalInstallationRequest,
): Promise<PhysicalInstallationServerResponse> {
  return pb.send<PhysicalInstallationServerResponse>(
    '/backend/v1/engineering/v2/physical-installation',
    {
      method: 'POST',
      body: {
        career_id: request.careerId,
        team_id: request.teamId,
        season_year: request.seasonYear,
        component_type: request.family,
        target_cockpit: request.targetCockpit,
        new_unit_id: request.newUnitId,
        current_unit_id: request.currentUnitId ?? '',
        idempotency_key: request.idempotencyKey,
      },
    },
  )
}

/** Versão canônica da regra F1A (para relatórios de suíte). */
export const PHYSICAL_INSTALLATION_RULE_VERSION = `F1A@${APP_VERSION}`
