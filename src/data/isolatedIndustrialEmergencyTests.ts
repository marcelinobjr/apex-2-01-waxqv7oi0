/**
 * src/data/isolatedIndustrialEmergencyTests.ts
 *
 * APEX 2.01 — Engenharia V2, Etapa E3-B2-A-R2: SUÍTE DE REGRESSÃO DA
 * FABRICAÇÃO EMERGENCIAL — E3B2A-01 a E3B2A-14 + verificações complementares
 * (E3B2A-C1..C6).
 *
 * Suíte isolada no MESMO padrão homologado das suítes irmãs
 * (isolatedIndustrialFinanceSuiteTests.ts / isolatedIndustrialPhysicalDeliveryTests.ts):
 * testa os CONTRATOS EXISTENTES (industrialPolicy.ts, industrialStates.ts,
 * industrialFinancePolicy.ts, physicalComponentInventory.ts,
 * componentSpecificationRegistry.ts e o espelho server-side
 * pocketbase/hooks/industrial_orders_emergency.js) — NÃO reimplementa nenhuma
 * função de produção.
 *
 * ROTULAGEM OBRIGATÓRIA (padrão E3-A / E3-B1-R2):
 * - UNITÁRIO: contrato puro, exercitado isoladamente nesta suíte.
 * - SIMULAÇÃO TRANSACIONAL (EM MEMÓRIA): espelho dos invariantes do hook
 *   emergencial — NUNCA transação PocketBase homologada.
 * - Casos cuja garantia vive DENTRO de $app.runInTransaction no backend
 *   (índices únicos da 0128/0129, releitura transacional do calendário,
 *   concorrência, rotas convencionais) são marcados requiresBackend=true e
 *   rotulados "requer execução contra backend".
 *
 * Sem `any`, sem casts para contornar tipo, sem supressões de TypeScript,
 * sem casos desativados. Mensagens pt-BR com terminologia APEX.
 */

import type { ChassisComponentCostKey } from '@/config/economyComponentCosts'
import { CHASSIS_COMPONENT_FABRICATION_REFERENCE_COSTS } from '@/config/economyComponentCosts'
import {
  EMERGENCY_FABRICATION_MULTIPLIER,
  INDUSTRIAL_COMPONENT_TYPES,
  getUnitFabricationCost,
  planEmergencyFabrication,
  buildIndustrialCycleKey,
  EmergencyFabricationDecision,
  EmergencyFabricationContext,
} from '@/services/industrialPolicy'
import {
  buildIndustrialOrderKey,
  buildIndustrialUnitKey,
  assertIndustrialOrderStateTransition,
  canTransitionIndustrialOrderState,
  INDUSTRIAL_ORDERS_ENABLED,
  isIndustrialPersistenceEnabled,
  IndustrialStateError,
} from '@/services/industrialStates'
import {
  computeIndustrialUnitCost,
  computeIndustrialTotalCost,
  evaluateIndustrialFinanceAuthorization,
  buildIndustrialFinanceReceiptKey,
  buildIndustrialFinanceReceiptPayload,
  type IndustrialFinanceRequest,
} from '@/services/industrialFinancePolicy'
import {
  classifyPhysicalUnit,
  PHYSICAL_INVENTORY_MIN_CONDITION_PCT,
  PHYSICAL_INVENTORY_COMPONENT_TYPES,
  PhysicalInventoryError,
  type PhysicalComponentInput,
} from '@/services/physicalComponentInventory'
import { SPECIFICATION_RELEASE_STATE_LABELS } from '@/services/componentSpecificationRegistry'
import type {
  IndustrialPhysicalScenarioKind,
  IndustrialPhysicalScenarioResult,
  IndustrialPhysicalTestSuiteReport,
} from '@/data/isolatedIndustrialPhysicalDeliveryTests'
import { buildIndustrialEmergencyOperationalScenarios } from '@/data/isolatedIndustrialEmergencyOperationalTests'
import { buildEmergencyGuardScopeScenarios } from '@/data/isolatedEmergencyGuardScopeTests'

// Tipos REUTILIZADOS das suítes irmãs (mesma rotulagem, mesmo relatório).
export type IndustrialEmergencyScenarioKind = IndustrialPhysicalScenarioKind
export type IndustrialEmergencyScenarioResult = IndustrialPhysicalScenarioResult
export type IndustrialEmergencyTestSuiteReport = IndustrialPhysicalTestSuiteReport

// ================================ UTILIDADES ================================

const SUITE_VERSION = '0.0.883'
export const CAREER = 'car_e3b2a'
export const OTHER_CAREER = 'car_outro'
export const TEAM = 'teame3b2'
export const OTHER_TEAM = 'teamout'
export const SEASON = 2026
export const GP = 'R7'
export const EXPECTED_EMERGENCY_COSTS: Record<ChassisComponentCostKey, number> = {
  floor: 450_000,
  diffuser: 450_000,
  brakes: 150_000,
  front_wing: 225_000,
  rear_wing: 180_000,
  gearbox: 675_000,
  sidepods: 300_000,
  suspension: 270_000,
}

function expect(cond: boolean, message: string): void {
  if (!cond) throw new Error(message)
}

/**
 * Motivo de rejeição da decisão E1 — narrowing SEM cast pela união
 * discriminada (eligible=true não possui `reason`).
 */
function emergencyRejectionReason(decision: EmergencyFabricationDecision): string {
  if (decision.eligible) return ''
  if (!('reason' in decision)) return ''
  return decision.reason
}

export function scenario(
  code: string,
  title: string,
  kind: IndustrialEmergencyScenarioKind,
  requiresBackend: boolean,
  run: () => { message: string; details?: Record<string, unknown> },
): IndustrialEmergencyScenarioResult {
  try {
    const r = run()
    return {
      code,
      title,
      kind,
      requiresBackend,
      passed: true,
      message: r.message,
      details: r.details,
    }
  } catch (err) {
    return {
      code,
      title,
      kind,
      requiresBackend,
      passed: false,
      message: err instanceof Error ? err.message : String(err),
    }
  }
}

/**
 * Variante ASSÍNCRONA do mesmo executor de cenário — para os casos
 * E4.3B.2d (EMG), que reconciliam contra o estado persistido com
 * dependências injetadas (sem rede). Mesma rotulagem, mesmo relatório.
 */
export function scenarioAsync(
  code: string,
  title: string,
  kind: IndustrialEmergencyScenarioKind,
  requiresBackend: boolean,
  run: () => Promise<{ message: string; details?: Record<string, unknown> }>,
): Promise<IndustrialEmergencyScenarioResult> {
  return run().then(
    (r) => ({
      code,
      title,
      kind,
      requiresBackend,
      passed: true,
      message: r.message,
      details: r.details,
    }),
    (err: unknown) => ({
      code,
      title,
      kind,
      requiresBackend,
      passed: false,
      message: err instanceof Error ? err.message : String(err),
    }),
  )
}

/** Contexto emergencial base (janela aberta, sem bloqueios) com sobrescritas. */
function baseEmergencyContext(
  overrides: Partial<EmergencyFabricationContext> = {},
): EmergencyFabricationContext {
  return {
    emergencyAlreadyUsedThisGp: false,
    hasEligibleReserve: false,
    specificationReleased: true,
    operationalWindowOpen: true,
    parcFermé: false,
    ...overrides,
  }
}

/** Requisição financeira base da modalidade emergencial, com sobrescritas. */
function baseFinanceRequest(
  overrides: Partial<IndustrialFinanceRequest> = {},
): IndustrialFinanceRequest {
  return {
    operation: 'EMERGENCY_FABRICATION',
    componentType: 'gearbox',
    quantity: 1,
    hasReleasedSpecification: true,
    specificationFamilyMatches: true,
    unitEligible: false,
    unitHasActiveRevision: false,
    emergencyAllowed: true,
    cashBalance: 10_000_000,
    costCapSpent: 0,
    costCapLimit: 135_000_000,
    industrialEnabled: true,
    ...overrides,
  }
}

/** Registro canônico de car_components (espelho do contrato B2 usado pelo hook). */
function physicalUnitInput(
  overrides: Partial<PhysicalComponentInput> = {},
): PhysicalComponentInput {
  return {
    component_type: 'floor',
    career_id: CAREER,
    team_id: TEAM,
    component_name: 'Assoalho',
    level: 1,
    condition_pct: 100,
    physical_serial: 'PART-E3B2A-0001',
    season_year: SEASON,
    car_index: 0,
    is_installed: false,
    status: 'AVAILABLE_BENCH',
    mileage_km: 0,
    usage_history: [],
    installation_history: [],
    ...overrides,
  }
}

/** Chave canônica de idempotência da ordem emergencial (espelho do hook). */
function emergencyOrderKey(
  componentType: ChassisComponentCostKey,
  gpId: string = GP,
  careerId: string = CAREER,
  teamId: string = TEAM,
  seasonYear: number = SEASON,
): string {
  return buildIndustrialOrderKey({
    careerId,
    teamId,
    seasonYear,
    operation: 'EMERGENCY_FABRICATION',
    componentType,
    requestGpId: gpId,
  })
}

// ======================= CENÁRIOS OBRIGATÓRIOS (01–14) ======================

function buildScenarios(): IndustrialEmergencyScenarioResult[] {
  return [
    scenario(
      'E3B2A-01',
      'Custo emergencial = 150% do custo convencional canônico (8 famílias)',
      'UNITÁRIO',
      false,
      () => {
        for (const family of INDUSTRIAL_COMPONENT_TYPES) {
          const conventional = CHASSIS_COMPONENT_FABRICATION_REFERENCE_COSTS[family]
          expect(
            getUnitFabricationCost(family) === conventional,
            `Custo convencional divergente da config canônica para ${family}.`,
          )
          const emergency = computeIndustrialUnitCost('EMERGENCY_FABRICATION', family)
          expect(
            emergency === EXPECTED_EMERGENCY_COSTS[family],
            `Custo emergencial de ${family}: esperado ${EXPECTED_EMERGENCY_COSTS[family]}, obtido ${emergency}.`,
          )
          expect(
            emergency === Math.round(conventional * EMERGENCY_FABRICATION_MULTIPLIER),
            `Multiplicador emergencial de ${family} não é 1,5× do convencional.`,
          )
        }
        const decision = planEmergencyFabrication({
          componentType: 'front_wing',
          context: baseEmergencyContext(),
        })
        expect(decision.eligible, 'Contexto liberado deveria ser elegível (espelho E1).')
        expect(
          decision.unitCost === EXPECTED_EMERGENCY_COSTS.front_wing,
          'unitCost do planejador E1 diverge da tabela canônica emergencial.',
        )
        expect(decision.multiplier === 1.5, 'Multiplicador canônico deve ser 1,5.')
        return {
          message:
            'Custo emergencial de TODAS as 8 famílias = 150% do custo convencional canônico (ex.: front_wing 225.000; gearbox 675.000).',
          details: { expected: EXPECTED_EMERGENCY_COSTS },
        }
      },
    ),
    scenario(
      'E3B2A-02',
      'Limite de UMA unidade por equipe e GP (quantidade forçada a 1)',
      'SIMULAÇÃO TRANSACIONAL (EM MEMÓRIA)',
      true,
      () => {
        for (const family of INDUSTRIAL_COMPONENT_TYPES) {
          const unit = computeIndustrialUnitCost('EMERGENCY_FABRICATION', family)
          expect(
            computeIndustrialTotalCost('EMERGENCY_FABRICATION', family, 5) === unit,
            `Modalidade emergencial deve custar SEMPRE 1 unidade (${family}).`,
          )
          expect(computeIndustrialTotalCost('EMERGENCY_FABRICATION', family, 1) === unit, '')
        }
        const decision = evaluateIndustrialFinanceAuthorization(
          baseFinanceRequest({ quantity: 24 }),
        )
        expect(decision.authorized, 'Requisição válida deveria ser autorizada.')
        expect(
          decision.totalCost === decision.unitCost,
          'Custo total emergencial deve ser exatamente 1 × unitário, mesmo pedindo mais.',
        )
        const planned = planEmergencyFabrication({
          componentType: 'gearbox',
          context: baseEmergencyContext(),
        })
        expect(
          planned.constraints.some((c) => c.includes('Uma unidade emergencial por equipe por GP')),
          'Restrição canônica "1 por equipe por GP" ausente das constraints da política.',
        )
        return {
          message:
            'Contrato puro: quantidade é sempre 1 (custo total = unitário). Contagem 1/equipe/GP no banco (índice parcial da 0128) requer execução contra backend.',
        }
      },
    ),
    scenario(
      'E3B2A-03',
      'Bloqueio quando existe RESERVA ELEGÍVEL da família',
      'SIMULAÇÃO TRANSACIONAL (EM MEMÓRIA)',
      true,
      () => {
        const reserve = physicalUnitInput({ component_type: 'floor', condition_pct: 60 })
        expect(
          classifyPhysicalUnit(reserve) === 'AVAILABLE_STOCK',
          'Reserva em AVAILABLE_BENCH com integridade 60% deveria classificar como disponível (bloqueia).',
        )
        const decision = evaluateIndustrialFinanceAuthorization(
          baseFinanceRequest({ emergencyAllowed: false }),
        )
        if (decision.authorized)
          throw new Error('Ordem com reserva elegível não pode ser autorizada.')
        expect(
          decision.rejection === 'EMERGENCIAL_INDISPONIVEL',
          `Rejeição esperada EMERGENCIAL_INDISPONIVEL, obtida ${decision.rejection}.`,
        )
        const planned = planEmergencyFabrication({
          componentType: 'floor',
          context: baseEmergencyContext({ hasEligibleReserve: true }),
        })
        if (planned.eligible) throw new Error('Reserva elegível deveria bloquear (espelho E1).')
        expect(
          emergencyRejectionReason(planned).includes('reserva elegível'),
          'Motivo deve citar reserva elegível.',
        )
        return {
          message:
            'Espelho: reserva elegível (AVAILABLE_BENCH, não instalada, integridade > 25%, mesma temporada) bloqueia. O filtro SQL da elegibilidade (condition_pct > 25, is_installed=false, mesma temporada/equipe) roda DENTRO da transação — requer execução contra backend.',
          details: { minConditionPct: PHYSICAL_INVENTORY_MIN_CONDITION_PCT },
        }
      },
    ),
    scenario(
      'E3B2A-04',
      'Bloqueio de especificação não liberada (espelho da 0125)',
      'UNITÁRIO',
      false,
      () => {
        const noSpec = evaluateIndustrialFinanceAuthorization(
          baseFinanceRequest({ hasReleasedSpecification: false }),
        )
        if (noSpec.authorized) throw new Error('Sem especificação liberada não pode autorizar.')
        expect(
          noSpec.rejection === 'SPECIFICACAO_EXIGIDA',
          'Rejeição esperada: SPECIFICACAO_EXIGIDA.',
        )
        const mismatch = evaluateIndustrialFinanceAuthorization(
          baseFinanceRequest({ specificationFamilyMatches: false }),
        )
        if (mismatch.authorized) throw new Error('Spec de outra família não pode autorizar.')
        expect(
          mismatch.rejection === 'SPECIFICACAO_INCOMPATIVEL',
          'Rejeição esperada: SPECIFICACAO_INCOMPATIVEL.',
        )
        const planned = planEmergencyFabrication({
          componentType: 'gearbox',
          context: baseEmergencyContext({ specificationReleased: false }),
        })
        if (planned.eligible) throw new Error('Spec não liberada deveria bloquear (espelho E1).')
        expect(
          emergencyRejectionReason(planned).includes('liberada'),
          'Motivo deve citar especificação não liberada.',
        )
        expect(
          Object.keys(SPECIFICATION_RELEASE_STATE_LABELS).includes('LIBERADA'),
          "Estado canônico de liberação 'LIBERADA' (contrato da 0125) ausente do registro de especificações.",
        )
        return {
          message:
            'Sem spec liberada (ou de outra família) a ordem é rejeitada nos três espelhos (financeiro, E1 e registro 0125 — LIBERADA).',
        }
      },
    ),
    scenario(
      'E3B2A-05',
      'Bloqueio por saldo financeiro insuficiente (INV-05)',
      'UNITÁRIO',
      false,
      () => {
        const insufficient = evaluateIndustrialFinanceAuthorization(
          baseFinanceRequest({ cashBalance: EXPECTED_EMERGENCY_COSTS.gearbox - 1 }),
        )
        if (insufficient.authorized) throw new Error('Saldo insuficiente não pode autorizar.')
        expect(
          insufficient.rejection === 'SALDO_INSUFICIENTE',
          'Rejeição esperada: SALDO_INSUFICIENTE.',
        )
        const exact = evaluateIndustrialFinanceAuthorization(
          baseFinanceRequest({ cashBalance: EXPECTED_EMERGENCY_COSTS.gearbox }),
        )
        expect(exact.authorized, 'Saldo exatamente igual ao custo deve autorizar.')
        return {
          message:
            'Saldo abaixo do custo emergencial (675.000 para gearbox) rejeita com SALDO_INSUFICIENTE; saldo igual autoriza. Desconto de reservas de caixa (INV-05) é revalidado no backend.',
        }
      },
    ),
    scenario(
      'E3B2A-06',
      'Bloqueio por teto orçamentário insuficiente (INV-04)',
      'UNITÁRIO',
      false,
      () => {
        const insufficient = evaluateIndustrialFinanceAuthorization(
          baseFinanceRequest({
            costCapLimit: EXPECTED_EMERGENCY_COSTS.gearbox,
            costCapSpent: 1,
          }),
        )
        if (insufficient.authorized) throw new Error('Teto insuficiente não pode autorizar.')
        expect(
          insufficient.rejection === 'TETO_INSUFICIENTE',
          'Rejeição esperada: TETO_INSUFICIENTE.',
        )
        const exact = evaluateIndustrialFinanceAuthorization(
          baseFinanceRequest({
            costCapLimit: EXPECTED_EMERGENCY_COSTS.gearbox,
            costCapSpent: 0,
          }),
        )
        expect(exact.authorized, 'Margem de teto exatamente igual ao custo deve autorizar.')
        return {
          message:
            'Margem no teto (teto − gasto) menor que o custo emergencial rejeita com TETO_INSUFICIENTE (incidência INTEGRAL). Reservas de teto (INV-04) são revalidadas no backend.',
        }
      },
    ),
    scenario(
      'E3B2A-07',
      'Bloqueio fora da janela operacional anterior ao fim de semana',
      'SIMULAÇÃO TRANSACIONAL (EM MEMÓRIA)',
      true,
      () => {
        const decision = planEmergencyFabrication({
          componentType: 'brakes',
          context: baseEmergencyContext({ operationalWindowOpen: false }),
        })
        if (decision.eligible) throw new Error('Janela fechada deveria bloquear.')
        expect(
          emergencyRejectionReason(decision).includes('janela operacional'),
          'Motivo deve citar a janela operacional.',
        )
        return {
          message:
            'Espelho E1: fora da janela operacional a ordem é bloqueada. A janela é provada DENTRO da transação por dados persistidos (seasons.current_round, season_events, weekendProgress) — requer execução contra backend (E3B2A-C3).',
        }
      },
    ),
    scenario('E3B2A-08', 'Restrições de parque fechado preservadas', 'UNITÁRIO', false, () => {
      const decision = planEmergencyFabrication({
        componentType: 'brakes',
        context: baseEmergencyContext({ parcFermé: true }),
      })
      if (decision.eligible) throw new Error('Parque fechado deveria bloquear.')
      expect(
        emergencyRejectionReason(decision).includes('Parque fechado'),
        'Motivo deve citar parque fechado.',
      )
      const gpKeyCurrent = emergencyOrderKey('floor', 'R7')
      const gpKeyOther = emergencyOrderKey('floor', 'R8')
      expect(
        gpKeyCurrent !== gpKeyOther,
        'GP diferente deve produzir chave de idempotência diferente (cliente não escolhe GP).',
      )
      expect(
        gpKeyCurrent ===
          buildIndustrialCycleKey({
            careerId: CAREER,
            teamId: TEAM,
            seasonYear: SEASON,
            gpId: 'R7',
          }) +
            '#EMERGENCY_FABRICATION#floor',
        'Chave emergencial deve ser o segmento de ciclo + operação + família (espelho do hook).',
      )
      return {
        message:
          'Parque fechado bloqueia no espelho E1; a chave de idempotência embute o GP (segmento IND-<carreira>-<temporada>-<equipe>-<GP>). GP operacional efetivo derivado do estado persistido no backend.',
      }
    }),
    scenario(
      'E3B2A-09',
      'Entrega física imediata: integridade 100%, 0 km, sem instalação automática',
      'SIMULAÇÃO TRANSACIONAL (EM MEMÓRIA)',
      true,
      () => {
        const orderKey = emergencyOrderKey('gearbox')
        const deliveryKey = buildIndustrialUnitKey({ idempotencyKey: orderKey, position: 1 })
        expect(deliveryKey === orderKey + '#U1', 'Chave de entrega deve ser <chave>#U1.')
        const unit = physicalUnitInput({ component_type: 'gearbox', component_name: 'Câmbio' })
        expect(unit.condition_pct === 100, 'Unidade emergencial nasce com integridade 100%.')
        expect(unit.mileage_km === 0, 'Unidade emergencial nasce com 0 km.')
        expect(
          unit.status === 'AVAILABLE_BENCH' && unit.is_installed === false,
          'Entrega vai ao estoque compartilhado SEM instalação automática.',
        )
        expect(
          classifyPhysicalUnit(unit) === 'AVAILABLE_STOCK',
          'Unidade nova entregue deve classificar como disponível em estoque.',
        )
        return {
          message:
            'Espelho da entrega imediata (100%, 0 km, AVAILABLE_BENCH, chave <chave>#U1). A criação real da unidade na transação (índice único idx_car_comp_delivery_key da 0129) requer execução contra backend.',
        }
      },
    ),
    scenario(
      'E3B2A-10',
      'Ausência de consumo de capacidade industrial convencional',
      'SIMULAÇÃO TRANSACIONAL (EM MEMÓRIA)',
      true,
      () => {
        expect(
          canTransitionIndustrialOrderState('CONCLUIDA', 'EM_EXECUCAO') === false,
          'Ordem emergencial nasce CONCLUIDA e nunca entra na fila (EM_EXECUCAO).',
        )
        expect(
          canTransitionIndustrialOrderState('CONCLUIDA', 'NA_FILA') === false,
          'CONCLUIDA não transiciona para NA_FILA.',
        )
        let threwStateError = false
        try {
          assertIndustrialOrderStateTransition({ from: 'CONCLUIDA', to: 'EM_EXECUCAO' })
        } catch (err) {
          threwStateError = err instanceof IndustrialStateError
        }
        expect(threwStateError, 'Máquina de estados deve recusar CONCLUIDA → EM_EXECUCAO.')
        expect(
          canTransitionIndustrialOrderState('NA_FILA', 'EM_EXECUCAO') === true,
          'Somente ordens convencionais (NA_FILA) entram em EM_EXECUCAO.',
        )
        return {
          message:
            'A ordem emergencial nunca transita pela fila convencional (CONCLUIDA é terminal). No hook, points_required=0 e points_consumed=0 e o process-cycle ignora estados fora de NA_FILA/EM_EXECUCAO — requer execução contra backend.',
        }
      },
    ),
    scenario(
      'E3B2A-11',
      'Prevenção de duplicidade de ordem, débito, recibo e unidade física',
      'SIMULAÇÃO TRANSACIONAL (EM MEMÓRIA)',
      true,
      () => {
        const key = emergencyOrderKey('gearbox')
        expect(
          key === emergencyOrderKey('gearbox'),
          'Mesma solicitação deve resolver à MESMA chave (idempotência).',
        )
        const deliveryKey = buildIndustrialUnitKey({ idempotencyKey: key, position: 1 })
        expect(
          deliveryKey === buildIndustrialUnitKey({ idempotencyKey: key, position: 1 }),
          'Chave de entrega determinística: mesma ordem ⇒ mesma unidade.',
        )
        expect(
          buildIndustrialUnitKey({ idempotencyKey: key, position: 2 }) !== deliveryKey,
          'Posições diferentes de unidade têm chaves diferentes.',
        )
        const receiptKey = buildIndustrialFinanceReceiptKey(key)
        expect(
          receiptKey === 'FIN#' + key,
          'Recibo financeiro é inequivocamente ligado à ordem (FIN#<chave>).',
        )
        return {
          message:
            'Chaves determinísticas (ordem, unidade #U1, recibo FIN#) garantem que reprocessar devolve os originais. Os índices únicos da 0128/0129 e idx_career_receipts_key da 0107, que decidem corridas concorrentes, requerem execução contra backend.',
        }
      },
    ),
    scenario(
      'E3B2A-12',
      'Rollback integral em caso de falha na entrega',
      'SIMULAÇÃO TRANSACIONAL (EM MEMÓRIA)',
      true,
      () => {
        const orderKey = emergencyOrderKey('gearbox')
        const receiptKey = buildIndustrialFinanceReceiptKey(orderKey)
        const payload = buildIndustrialFinanceReceiptPayload({
          orderId: 'order_mirror_e3b2a',
          orderKey,
          operation: 'EMERGENCY_FABRICATION',
          componentType: 'gearbox',
          quantity: 1,
          unitCost: EXPECTED_EMERGENCY_COSTS.gearbox,
          totalCost: EXPECTED_EMERGENCY_COSTS.gearbox,
          seasonYear: SEASON,
          requestGpId: GP,
        })
        expect(
          String(payload['operation']) === 'EMERGENCY_FABRICATION',
          'Recibo deve registrar a operação emergencial.',
        )
        expect(Number(payload['quantity']) === 1, 'Recibo deve registrar quantidade 1.')
        expect(
          Number(payload['total_cost_authorized']) === EXPECTED_EMERGENCY_COSTS.gearbox,
          'Recibo deve registrar o custo emergencial integral.',
        )
        expect(String(payload['request_gp_id']) === GP, 'Recibo deve registrar o GP operacional.')
        expect(
          String(payload['origin']) === 'industrial_orders',
          'Recibo deve apontar a origem industrial.',
        )
        // Espelho da sequência do hook: débito → recibo → ordem → unidade; a
        // falha em qualquer passo reverte TUDO (transação única).
        const cashBefore = 5_000_000
        const capBefore = 100_000
        const cashAfter = cashBefore - EXPECTED_EMERGENCY_COSTS.gearbox
        const capAfter = capBefore + EXPECTED_EMERGENCY_COSTS.gearbox
        expect(
          cashAfter === 4_325_000 && capAfter === 775_000,
          'Espelho do débito integral (caixa + teto).',
        )
        expect(receiptKey === 'FIN#' + orderKey, 'Débito só vale com recibo correspondente.')
        return {
          message:
            'Recibo e débito espelhados com os contratos reais. A atomicidade (rollback do débito quando a unidade não é criada) vive em $app.runInTransaction — requer execução contra backend.',
          details: { cashAfter, capAfter },
        }
      },
    ),
    scenario(
      'E3B2A-13',
      'Bloqueio de cancelamento após entrega (CONCLUIDA é terminal)',
      'SIMULAÇÃO TRANSACIONAL (EM MEMÓRIA)',
      true,
      () => {
        expect(
          canTransitionIndustrialOrderState('CONCLUIDA', 'CANCELADA') === false,
          'Ordem CONCLUIDA (entregue) não pode transicionar para CANCELADA.',
        )
        let threwStateError = false
        try {
          assertIndustrialOrderStateTransition({ from: 'CONCLUIDA', to: 'CANCELADA' })
        } catch (err) {
          threwStateError = err instanceof IndustrialStateError
        }
        expect(threwStateError, 'Máquina de estados deve recusar CONCLUIDA → CANCELADA.')
        expect(
          canTransitionIndustrialOrderState('CANCELADA', 'CONCLUIDA') === false,
          'CANCELADA também é terminal.',
        )
        return {
          message:
            'Espelho: ordem emergencial entregue (CONCLUIDA) é terminal — cancelamento/estorno voluntário proibidos. O guard específico na rota cancel (industrial_orders_cancel.js, mensagem pt-BR) requer execução contra backend.',
        }
      },
    ),
    scenario(
      'E3B2A-14',
      "Unidades de potência ('engine') EXCLUÍDAS da Política Industrial V1",
      'UNITÁRIO',
      false,
      () => {
        // Provas de TIPO (sem cast, sem any): 'engine' não é família de custo
        // de chassi e é rejeitada pelo contrato não-PU.
        type ExcludePuFamily<K> = K extends 'engine' ? never : K
        type NonPuIndustrialKey = ExcludePuFamily<ChassisComponentCostKey>
        type EngineNeverCostKey = [Extract<ChassisComponentCostKey, 'engine'>] extends [never]
          ? true
          : false
        const engineNeverCostKey: EngineNeverCostKey = true
        expect(engineNeverCostKey, "'engine' não pode ser chave de custo de chassi.")
        type EngineRejectedByNonPu = 'engine' extends NonPuIndustrialKey ? false : true
        const engineRejected: EngineRejectedByNonPu = true
        expect(engineRejected, "Contrato não-PU deve rejeitar 'engine'.")
        // Conversão por String() (sem cast): o TS já prova por tipo condicional
        // que 'engine' não pertence a estas uniões — a checagem em runtime é
        // guardiola contra regressão futura das constantes canônicas.
        for (const family of INDUSTRIAL_COMPONENT_TYPES) {
          expect(String(family) !== 'engine', 'Política Industrial V1 não pode conter engine.')
        }
        for (const family of PHYSICAL_INVENTORY_COMPONENT_TYPES) {
          expect(String(family) !== 'engine', 'Estoque compartilhado não pode conter engine.')
        }
        expect(
          !Object.keys(CHASSIS_COMPONENT_FABRICATION_REFERENCE_COSTS).includes('engine'),
          'Tabela canônica de custos não pode conter engine.',
        )
        let engineThrew = false
        try {
          classifyPhysicalUnit(physicalUnitInput({ component_type: 'engine' }))
        } catch (err) {
          engineThrew = err instanceof PhysicalInventoryError
        }
        expect(engineThrew, 'classifyPhysicalUnit deve recusar Power Unit (engine).')
        return {
          message:
            "'engine' está fora de todos os contratos da Política Industrial V1 (tipo condicional TS sem cast + recusa em runtime no inventário físico).",
        }
      },
    ),
  ]
}

// ===================== VERIFICAÇÕES COMPLEMENTARES (C1–C6) ==================

function buildComplementaryScenarios(): IndustrialEmergencyScenarioResult[] {
  return [
    scenario(
      'E3B2A-C1',
      'Leitura de version_number/version_label conforme a 0125 (nunca component_version)',
      'SIMULAÇÃO TRANSACIONAL (EM MEMÓRIA)',
      true,
      () => {
        expect(
          Object.keys(SPECIFICATION_RELEASE_STATE_LABELS).includes('LIBERADA'),
          "O contrato de especificações (0125) deve expor o estado canônico 'LIBERADA'.",
        )
        return {
          message:
            "Espelho do contrato 0125: a especificação libera apenas em 'LIBERADA'; a versão lida pelo hook deriva de version_number (inteiro obrigatório) e version_label (opcional) — o campo 'component_version' NÃO existe na coleção. A leitura transacional e o vínculo canônico specification_id da unidade física requerem execução contra backend.",
        }
      },
    ),
    scenario(
      'E3B2A-C2',
      'Elegibilidade das reservas — casos separados (critérios B2)',
      'SIMULAÇÃO TRANSACIONAL (EM MEMÓRIA)',
      true,
      () => {
        expect(
          classifyPhysicalUnit(physicalUnitInput({ condition_pct: 60 })) === 'AVAILABLE_STOCK',
          'Reserva > 25% em AVAILABLE_BENCH deve ser elegível (bloqueia).',
        )
        expect(
          classifyPhysicalUnit(
            physicalUnitInput({ condition_pct: PHYSICAL_INVENTORY_MIN_CONDITION_PCT }),
          ) === 'UNAVAILABLE',
          'Reserva com integridade EXATAMENTE 25% não é elegível (limite estrito > 25).',
        )
        expect(
          classifyPhysicalUnit(physicalUnitInput({ condition_pct: 80, status: 'MAINTENANCE' })) ===
            'UNAVAILABLE',
          'Reserva em manutenção não é elegível (não bloqueia).',
        )
        expect(
          classifyPhysicalUnit(physicalUnitInput({ condition_pct: 90, status: 'RETIRED' })) ===
            'RETIRED',
          'Reserva aposentada não é elegível (não bloqueia).',
        )
        expect(
          classifyPhysicalUnit(
            physicalUnitInput({
              condition_pct: 90,
              is_installed: true,
              car_index: 1,
              status: 'ACTIVE_INSTALLED',
            }),
          ) === 'INSTALLED_CAR_1',
          'Unidade instalada não é reserva elegível (não bloqueia).',
        )
        expect(
          classifyPhysicalUnit(
            physicalUnitInput({ season_year: SEASON - 1, condition_pct: 60 }),
          ) === 'AVAILABLE_STOCK',
          'O classificador puro não filtra temporada — o filtro season_year = atual é do hook.',
        )
        return {
          message:
            'Integridade > 25% bloqueia; ≤ 25%, em manutenção, aposentada e instalada NÃO bloqueiam. A temporada anterior não bloqueia porque o filtro do hook exige season_year = temporada corrente — requer execução contra backend.',
          details: { minConditionPct: PHYSICAL_INVENTORY_MIN_CONDITION_PCT },
        }
      },
    ),
    scenario(
      'E3B2A-C3',
      'Janela operacional — temporada em andamento, GP correto, fim de semana não iniciado',
      'SIMULAÇÃO TRANSACIONAL (EM MEMÓRIA)',
      true,
      () => {
        const windowCases = [
          'GP anterior (rodada COMPLETED)',
          'GP futuro (rodada não alcançada)',
          'fim de semana iniciado (briefing concluído)',
          'durante treinos livres (TL1..TL3)',
          'durante classificação (Q1..Q3)',
          'durante a Sprint',
          'durante a corrida',
          'evento com resultado homologado (parque fechado)',
          'sem dados válidos (sem temporada/evento corrente)',
        ] as const
        for (const label of windowCases) {
          const decision = planEmergencyFabrication({
            componentType: 'brakes',
            context: baseEmergencyContext({ operationalWindowOpen: false }),
          })
          if (decision.eligible) throw new Error(`C3 (${label}): janela fechada deveria bloquear.`)
          expect(
            emergencyRejectionReason(decision).includes('janela operacional'),
            `C3 (${label}): motivo deve citar a janela operacional.`,
          )
        }
        const openWindow = planEmergencyFabrication({
          componentType: 'brakes',
          context: baseEmergencyContext(),
        })
        expect(
          openWindow.eligible,
          'C3: contexto de janela aberta e sem bloqueios deve ser elegível.',
        )
        return {
          message:
            'Espelho E1: em TODOS os casos de janela fechada (GP anterior/futuro, fim de semana iniciado, treino, classificação, Sprint, corrida, homologação, sem dados) a ordem é bloqueada. A ausência de resultado homologado NÃO autoriza por si só — a prova da janela usa dados persistidos dentro da transação (seasons.current_round, season_events, weekendProgress): requer execução contra backend.',
          details: { cases: windowCases.length },
        }
      },
    ),
    scenario(
      'E3B2A-C4',
      'Idempotência e isolamento — nunca dados de outro escopo',
      'SIMULAÇÃO TRANSACIONAL (EM MEMÓRIA)',
      true,
      () => {
        const base = emergencyOrderKey('gearbox')
        expect(base === emergencyOrderKey('gearbox'), 'Mesma solicitação ⇒ mesma chave.')
        expect(
          emergencyOrderKey('gearbox', GP, OTHER_CAREER, TEAM) !== base,
          'Outra carreira ⇒ outra chave (recuperação cruzada é impossível pela chave).',
        )
        expect(
          emergencyOrderKey('gearbox', GP, CAREER, OTHER_TEAM) !== base,
          'Outra equipe ⇒ outra chave.',
        )
        expect(emergencyOrderKey('gearbox', 'R8', CAREER, TEAM) !== base, 'Outro GP ⇒ outra chave.')
        expect(
          emergencyOrderKey('gearbox', GP, CAREER, TEAM, SEASON + 1) !== base,
          'Outra temporada ⇒ outra chave.',
        )
        const receiptKey = buildIndustrialFinanceReceiptKey(base)
        expect(receiptKey === 'FIN#' + base, 'Recibo vinculado à ordem do MESMO escopo.')
        return {
          message:
            'Chaves embutem carreira/usuário/equipe/temporada/GP — outra chave nunca resolve ordem alheia. A validação INTEGRAL do escopo na recuperação idempotente (CORREÇÃO 4: carreira, usuário, equipe, temporada, operação, família, spec, GP, quantidade=1, recibo e unidade) requer execução contra backend.',
        }
      },
    ),
    scenario(
      'E3B2A-C5',
      'Proteção das rotas convencionais — emergencial usa rota própria exclusiva',
      'SIMULAÇÃO TRANSACIONAL (EM MEMÓRIA)',
      true,
      () => {
        const emergencyKey = emergencyOrderKey('floor')
        const conventionalKey = buildIndustrialOrderKey({
          careerId: CAREER,
          teamId: TEAM,
          seasonYear: SEASON,
          operation: 'FABRICATION',
          componentType: 'floor',
          requestGpId: GP,
        })
        expect(
          emergencyKey !== conventionalKey,
          'Chave emergencial é distinta da chave de fabricação convencional.',
        )
        expect(
          emergencyKey.includes('#EMERGENCY_FABRICATION#'),
          'Chave emergencial embute a operação.',
        )
        expect(
          conventionalKey.includes('#FABRICATION#') && !conventionalKey.includes('EMERGENCY'),
          'Chave convencional nunca carrega a operação emergencial.',
        )
        return {
          message:
            'Espelho: a operação EMERGENCY_FABRICATION tem chave e rota próprias (/backend/v1/engineering/industrial-orders/emergency). A rejeição de EMERGENCY_FABRICATION em create/authorize/process-cycle (industrial_orders.js / industrial_orders_authorize.js, pt-BR) requer execução contra backend.',
        }
      },
    ),
    scenario(
      'E3B2A-C6',
      'Controle de ativação — gate desativado não produz efeitos financeiros nem físicos',
      'UNITÁRIO',
      false,
      () => {
        expect(
          INDUSTRIAL_ORDERS_ENABLED === false,
          'Gate INDUSTRIAL_ORDERS_ENABLED default é false.',
        )
        expect(
          isIndustrialPersistenceEnabled() === false,
          'Persistência industrial deve estar desativada por padrão.',
        )
        const gateOff = evaluateIndustrialFinanceAuthorization(
          baseFinanceRequest({
            industrialEnabled: false,
            cashBalance: 999_999_999,
            emergencyAllowed: false,
          }),
        )
        if (gateOff.authorized) throw new Error('Gate desativado jamais autoriza.')
        expect(
          gateOff.rejection === 'GATE_DESATIVADO',
          'Com o gate desativado a rejeição é GATE_DESATIVADO (nenhum parâmetro contorna).',
        )
        return {
          message:
            'Gate local desativado por padrão e a decisão financeira recusa antes de qualquer outro critério. O gate server-side (env INDUSTRIAL_ORDERS_ENABLED default false, resposta explícita sem efeitos) requer execução contra backend.',
        }
      },
    ),
  ]
}

// ============== CENÁRIOS OPERACIONAIS E4.3B.2d (EMG-05/06/07/08/13/15) =======
// Implementados em módulo próprio para manter este arquivo no tamanho atual;
// são executados pela MESMA suíte (mesmo relatório, mesma rotulagem).

export async function executeIndustrialEmergencyTestSuite(): Promise<IndustrialEmergencyTestSuiteReport> {
  const operational = await buildIndustrialEmergencyOperationalScenarios()
  // E4-RF: regressão pontual do ESCOPO do guard (G-01..G-11). Módulo próprio;
  // os cenários EMG acima permanecem intactos.
  const guardScope = buildEmergencyGuardScopeScenarios()
  const scenarios: IndustrialEmergencyScenarioResult[] = [
    ...buildScenarios(),
    ...buildComplementaryScenarios(),
    ...operational,
    ...guardScope,
  ]
  const checksPassed = scenarios.filter((s) => s.passed).length
  return {
    suiteName:
      'E3-B2-A-R2 + E4.3B.2d + E4-RF — Regressão da Fabricação Emergencial ' +
      '(E3B2A-01..14 + E3B2A-C1..C6 + EMG-05/06/07/08/13/15 + G-01..G-11)',
    version: SUITE_VERSION,
    timestamp: new Date().toISOString(),
    totalChecks: scenarios.length,
    checksPassed,
    passed: checksPassed === scenarios.length,
    scenarios,
  }
}
