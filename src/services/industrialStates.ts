/**
 * src/services/industrialStates.ts
 *
 * APEX 2.01 — Engenharia V2, Etapa E2: MÁQUINA DE ESTADOS INDUSTRIAL, CHAVES
 * CANÔNICAS E CONTROLE DE ATIVAÇÃO (infraestrutura — nada de interface).
 *
 * Implementa EXCLUSIVAMENTE os contratos exigidos por
 * src/services/industrialPersistence.ts. Reutiliza (importa, NUNCA duplica)
 * os mecanismos e configurações da E1 em src/services/industrialPolicy.ts.
 *
 * Conteúdo:
 * 1. Estados operacionais (INDUSTRIAL_ORDER_STATES) e financeiros
 *    (INDUSTRIAL_FINANCE_STATES) — os MESMOS valores da migração 0128
 *    (select values das coleções industrial_orders / industrial_cycle_receipts).
 * 2. Máquina de transições PERMITIDAS entre estados operacionais
 *    (canTransitionIndustrialOrderState / assertIndustrialOrderStateTransition),
 *    com append de evento de histórico (appendIndustrialOrderHistoryEvent).
 * 3. Chave canônica de idempotência da ordem (buildIndustrialOrderKey) —
 *    MESMA normalização da chave de ciclo da E1 (buildIndustrialCycleKey).
 * 4. Chave determinística de UNIDADE física (buildIndustrialUnitKey):
 *    `<idempotency_key>#U<n>` — identificador único das futuras entregas
 *    físicas da E3 (nunca duplicado por reprocessamento).
 * 5. Gate de ativação (isIndustrialPersistenceEnabled) — DESATIVADO POR
 *    PADRÃO, no MESMO padrão do gate RD_SPECIFICATIONS_ENABLED da D2-B2
 *    (rdTargetComponentPolicy.ts): a AUTORIZAÇÃO EFETIVA vem SEMPRE da rota
 *    de ativação do backend (INDUSTRIAL_ACTIVATION_ROUTE, consultada por
 *    fetchIndustrialActivation em industrialPersistence.ts) — a constante
 *    local NUNCA autoriza por si só, é apenas o default conservador.
 *
 * Proibições respeitadas: sem `any`, sem supressões de TypeScript, sem
 * implementações fictícias. Nenhum efeito esportivo, nenhuma ordem real,
 * nenhum movimento de componente, nenhuma despesa nesta camada.
 */

import type { ChassisComponentCostKey } from '@/config/economyComponentCosts'
import { buildIndustrialCycleKey } from '@/services/industrialPolicy'

// ---------------------------------------------------------------------------
// 1. Estados canônicos (migração 0128 — mesmos valores do select do banco)
// ---------------------------------------------------------------------------

/** Estados operacionais canônicos de uma ordem industrial (select da 0128). */
export const INDUSTRIAL_ORDER_STATES = [
  'AGUARDANDO_AUTORIZACAO',
  'NA_FILA',
  'EM_EXECUCAO',
  'CONCLUIDA',
  'CANCELADA',
] as const

/** Estados da autorização financeira (select da 0128 — execução é a E3). */
export const INDUSTRIAL_FINANCE_STATES = ['PENDENTE', 'AUTORIZADA', 'REJEITADA'] as const

export type IndustrialOrderState = (typeof INDUSTRIAL_ORDER_STATES)[number]
export type IndustrialFinanceState = (typeof INDUSTRIAL_FINANCE_STATES)[number]

/** Guarda de tipo sem `any`: reduz string arbitrária ao estado canônico ou null. */
export function asIndustrialOrderState(value: unknown): IndustrialOrderState | null {
  const raw = typeof value === 'string' ? value.trim() : ''
  return (INDUSTRIAL_ORDER_STATES as readonly string[]).includes(raw)
    ? (raw as IndustrialOrderState)
    : null
}

/** Guarda de tipo sem `any`: reduz string arbitrária ao estado financeiro ou null. */
export function asIndustrialFinanceState(value: unknown): IndustrialFinanceState | null {
  const raw = typeof value === 'string' ? value.trim() : ''
  return (INDUSTRIAL_FINANCE_STATES as readonly string[]).includes(raw)
    ? (raw as IndustrialFinanceState)
    : null
}

/** Erro canônico da máquina de estados (pt-BR, terminologia APEX). */
export class IndustrialStateError extends Error {}

// ---------------------------------------------------------------------------
// 2. Transições permitidas (máquina de estados da ordem industrial)
// ---------------------------------------------------------------------------

/**
 * Transições PERMITIDAS entre estados operacionais. Estados terminais
 * (CONCLUIDA, CANCELADA) não transicionam. A conclusão exige passagem por
 * EM_EXECUCAO; a execução exige que a ordem tenha entrado na fila.
 */
export const INDUSTRIAL_ORDER_STATE_TRANSITIONS: Record<
  IndustrialOrderState,
  readonly IndustrialOrderState[]
> = {
  AGUARDANDO_AUTORIZACAO: ['NA_FILA', 'CANCELADA'],
  NA_FILA: ['EM_EXECUCAO', 'CANCELADA'],
  EM_EXECUCAO: ['CONCLUIDA', 'CANCELADA'],
  CONCLUIDA: [],
  CANCELADA: [],
}

/** True quando a transição `from → to` é permitida pela máquina de estados. */
export function canTransitionIndustrialOrderState(
  from: IndustrialOrderState,
  to: IndustrialOrderState,
): boolean {
  return (INDUSTRIAL_ORDER_STATE_TRANSITIONS[from] as readonly string[]).includes(to)
}

/**
 * Valida e devolve a transição `from → to`; lança IndustrialStateError quando
 * proibida (o chamador decide se registra o evento de rejeição no histórico).
 */
export function assertIndustrialOrderStateTransition(params: {
  from: IndustrialOrderState
  to: IndustrialOrderState
}): { from: IndustrialOrderState; to: IndustrialOrderState } {
  if (!canTransitionIndustrialOrderState(params.from, params.to)) {
    throw new IndustrialStateError(
      `Transição de estado industrial proibida: ${params.from} → ${params.to}.`,
    )
  }
  return { from: params.from, to: params.to }
}

/** Evento append-only do histórico da ordem (formato da migração 0128). */
export interface IndustrialHistoryEventInput {
  kind: string
  description: string
  gpId?: string
  /** Timestamp ISO (opcional — default: agora, quando o chamador não informa). */
  at?: string
}

/**
 * Anexa um evento ao histórico APPEND-ONLY da ordem (nunca reordena, nunca
 * reescreve eventos anteriores). Não muta o array recebido: devolve um novo.
 */
export function appendIndustrialOrderHistoryEvent(
  history: readonly unknown[] | null | undefined,
  event: IndustrialHistoryEventInput,
): import('@/services/industrialPersistence').IndustrialOrderHistoryEvent[] {
  const at = event.at ?? new Date().toISOString()
  const kind = String(event.kind ?? '').trim()
  const description = String(event.description ?? '').trim()
  if (!kind || !description) {
    throw new IndustrialStateError('Evento de histórico industrial exige kind e description.')
  }
  const previous = Array.isArray(history) ? history : []
  const next: import('@/services/industrialPersistence').IndustrialOrderHistoryEvent = {
    at,
    kind,
    description,
    ...(event.gpId ? { gpId: String(event.gpId) } : {}),
  }
  return [...previous, next]
}

// ---------------------------------------------------------------------------
// 3. Chave canônica de idempotência da ordem (mesma normalização da E1)
// ---------------------------------------------------------------------------

/**
 * Identificador canônico e DETERMINÍSTICO da solicitação industrial:
 * MESMA entrada ⇒ MESMA chave. Reutiliza a normalização canônica da E1
 * (buildIndustrialCycleKey) para derivar o segmento de ciclo
 * `IND-<carreira>-<temporada>-<EQUIPE>-<GP>` e anexa a operação, a família e
 * a unidade física (quando existir) — nenhuma ordem duplicada, nem sob
 * reprocessamento ou requisições concorrentes (índice UNIQUE da 0128).
 */
export function buildIndustrialOrderKey(params: {
  careerId: string
  teamId: string
  seasonYear: number
  operation: 'FABRICATION' | 'REVISION' | 'EMERGENCY_FABRICATION'
  componentType: ChassisComponentCostKey
  physicalUnitId?: string | null
  requestGpId?: string | null
}): string {
  const operation = String(params.operation ?? '')
    .trim()
    .toUpperCase()
  if (!operation) {
    throw new IndustrialStateError(
      'Chave de idempotência industrial exige operação (FABRICATION, REVISION ou EMERGENCY_FABRICATION).',
    )
  }
  const componentType = String(params.componentType ?? '').trim()
  if (!componentType) {
    throw new IndustrialStateError(
      'Chave de idempotência industrial exige a família do componente.',
    )
  }
  const physicalUnit = String(params.physicalUnitId ?? '').trim()
  const requestGp = String(params.requestGpId ?? '').trim()
  const segment = buildIndustrialCycleKey({
    careerId: params.careerId,
    teamId: params.teamId,
    seasonYear: params.seasonYear,
    gpId: requestGp || 'NOROUND',
  })
  const parts = [segment, operation, componentType]
  if (physicalUnit) parts.push(physicalUnit)
  return parts.join('#')
}

// ---------------------------------------------------------------------------
// 4. Chave determinística da UNIDADE física (entrega é a E3)
// ---------------------------------------------------------------------------

/**
 * Identificador determinístico de conclusão da unidade:
 * `<idempotency_key>#U<n>` (1-based). A E3 usará esta chave para criar a
 * unidade física UMA ÚNICA vez — nunca duplicada por reprocessamento.
 */
export function buildIndustrialUnitKey(params: {
  idempotencyKey: string
  position: number
}): string {
  const key = String(params.idempotencyKey ?? '').trim()
  const position = Math.floor(Number(params.position))
  if (!key || !Number.isInteger(position) || position < 1) {
    throw new IndustrialStateError(
      'Chave de unidade industrial inválida: exige idempotency_key e posição inteira ≥ 1.',
    )
  }
  return `${key}#U${position}`
}

// ---------------------------------------------------------------------------
// 5. Gate de ativação (mesmo padrão do RD_SPECIFICATIONS_ENABLED da D2-B2)
// ---------------------------------------------------------------------------

/**
 * Controle de ativação da persistência industrial — DESATIVADO POR PADRÃO.
 * Este default é a única fonte da flag no frontend: a AUTORIZAÇÃO EFETIVA
 * vem SEMPRE da rota de ativação do backend (INDUSTRIAL_ACTIVATION_ROUTE,
 * consultada por fetchIndustrialActivation em industrialPersistence.ts, que
 * lerá a variável de ambiente INDUSTRIAL_ORDERS_ENABLED, default 'false').
 * A constante local NUNCA autoriza por si só — é apenas o default
 * conservador usado quando a consulta ao backend falha ou ainda não ocorreu.
 */
export const INDUSTRIAL_ORDERS_ENABLED = false

/** Motivo canônico exibido enquanto a persistência industrial está desativada. */
export const INDUSTRIAL_PERSISTENCE_DISABLED_MESSAGE =
  'O novo modelo de ordens industriais ainda não está ativo nesta temporada.'

/**
 * E4.3B.2c.4 — falha de CARGA (nada em tela) quando o gate está ABERTO.
 *
 * A mensagem do gate só é verdadeira com o gate desligado. Quando ele está
 * aberto e a consulta falha, o problema é de rede/servidor — dizer "modelo
 * ainda não está ativo" ao jogador era informação errada.
 */
export const INDUSTRIAL_LOAD_FAILED_MESSAGE =
  'Não foi possível carregar a fila industrial do servidor. Verifique a conexão e tente novamente.'

/**
 * E4.3B.2c.4 — falha de SINCRONIZAÇÃO: já existe fila em tela e a
 * reconsulta falhou. Os dados são MANTIDOS e o jogador é avisado de que a
 * visualização pode estar desatualizada — nunca se apaga a tela.
 */
export const INDUSTRIAL_SYNC_FAILED_MESSAGE =
  'Não foi possível sincronizar com o servidor. Os dados exibidos podem estar desatualizados — a última leitura confirmada permanece na tela.'

/**
 * Estado local do gate: enquanto o backend não autorizar (rota de ativação),
 * a persistência industrial permanece DESATIVADA — inclusive se esta função
 * for chamada sem consulta prévia ao backend.
 */
export function isIndustrialPersistenceEnabled(): boolean {
  return INDUSTRIAL_ORDERS_ENABLED
}
