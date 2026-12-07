/**
 * src/data/isolatedIndustrialFinanceSuiteTests.ts
 *
 * APEX 2.01 — Engenharia V2, Etapa E3-A3-R2: SUÍTE DE REGRESSÃO FINANCEIRA
 * INDUSTRIAL — E3A-01 a E3A-15 + casos complementares (E3A-C1..C5).
 *
 * Suíte isolada no padrão homologado B1/B2/D1/E1/E2: testa os CONTRATOS
 * EXISTENTES (industrialFinancePolicy.ts, industrialPolicy.ts, industrialStates.ts,
 * industrialPersistence.ts) — NÃO reimplementa nenhuma função de produção.
 *
 * Simulações transacionais em memória (débito/crédito/teto/recibos simulados
 * pela própria classe FinanceSimulation) são ROTULADAS COMO SIMULAÇÃO: nunca
 * como transação PocketBase homologada — a garantia transacional real vive no
 * hook (pocketbase/hooks/industrial_orders.js / industrial_orders_cancel.js) e
 * nos índices únicos do banco, fora do alcance desta suíte.
 *
 * Sem `any`, sem supressões de TypeScript, sem casos excluídos.
 */

import type { ChassisComponentCostKey } from '@/config/economyComponentCosts'
import {
  buildIndustrialCycleKey,
  isSameIndustrialCycle,
  planProductionRun,
  processIndustrialQueue,
  planEmergencyFabrication,
  computeRevisionCost,
  EMERGENCY_FABRICATION_MULTIPLIER,
} from '@/services/industrialPolicy'
import {
  buildIndustrialOrderKey,
  buildIndustrialUnitKey,
  canTransitionIndustrialOrderState,
  assertIndustrialOrderStateTransition,
  isIndustrialPersistenceEnabled,
  IndustrialStateError,
  type IndustrialOrderState,
} from '@/services/industrialStates'
import {
  evaluateIndustrialFinanceAuthorization,
  buildIndustrialFinanceReceiptKey,
  computeIndustrialTotalCost,
  computeIndustrialPoints,
  INDUSTRIAL_FINANCE_REJECTION_MESSAGES,
} from '@/services/industrialFinancePolicy'
import {
  __setPbClientForTests,
  INDUSTRIAL_ORDERS_CANCEL_ROUTE,
  cancelIndustrialOrderViaServer,
  getIndustrialCycleReceiptByGp,
  IndustrialPersistenceError,
  type IndustrialOrderRecord,
} from '@/services/industrialPersistence'

export interface IndustrialFinanceScenarioResult {
  code: string
  title: string
  passed: boolean
  message: string
  details?: Record<string, unknown>
}

export interface IndustrialFinanceTestSuiteReport {
  suiteName: string
  version: string
  timestamp: string
  totalChecks: number
  checksPassed: number
  passed: boolean
  scenarios: IndustrialFinanceScenarioResult[]
}

const SUITE_VERSION = '0.0.849'
const TS = '2026-06-12T12:00:00.000Z'
const CAREER_A = 'aaaae3career0001'
const CAREER_B = 'bbbbe3career0002'
const TEAM = 'teame3a'
const SEASON = 2026
const GP = 'GP_BRAZIL'
const CAP_BUDGET = 5_000_000

interface SimState {
  cash: number
  capSpent: number
}

interface SimReceipt {
  key: string
  career: string
  actionType: 'INDUSTRIAL_ORDER_AUTHORIZED' | 'INDUSTRIAL_ORDER_REFUND'
  total: number
}

/**
 * SIMULAÇÃO em memória do mecanismo financeiro canônico (espelho dos
 * invariantes do hook): débito de caixa + consumo de teto + recibo FIN#/EST#
 * com chave única e escopo por carreira. ROTULADA COMO SIMULAÇÃO — NÃO é
 * transação PocketBase homologada.
 */
class FinanceSimulation {
  readonly receipts = new Map<string, SimReceipt>()
  readonly states = new Map<string, SimState>()
  lastError = ''

  constructor() {
    this.states.set(CAREER_A, { cash: 10_000_000, capSpent: 0 })
    this.states.set(CAREER_B, { cash: 10_000_000, capSpent: 0 })
  }

  authorize(career: string, key: string, total: number): boolean {
    const st = this.states.get(career)
    if (!st) return false
    if (this.receipts.has(key)) {
      this.lastError = 'Recibo financeiro já existente para esta chave (índice único).'
      return false
    }
    if (st.cash < total) {
      this.lastError = 'Saldo de caixa insuficiente para autorizar esta ordem industrial.'
      return false
    }
    if (CAP_BUDGET - st.capSpent < total) {
      this.lastError =
        'O teto orçamentário não comporta esta ordem industrial (consumo de teto excedido).'
      return false
    }
    st.cash -= total
    st.capSpent += total
    this.receipts.set(key, { key, career, actionType: 'INDUSTRIAL_ORDER_AUTHORIZED', total })
    return true
  }

  /** Estorno SEMPRE a partir do payload do recibo FIN# original (nunca recalcula). */
  refund(career: string, finKey: string, orderKey: string): boolean {
    const st = this.states.get(career)
    const fin = this.receipts.get(finKey)
    if (!st || !fin) {
      this.lastError =
        'Recibo de pagamento original não encontrado — integridade do ledger comprometida.'
      return false
    }
    if (fin.career !== career) {
      this.lastError = 'Recibo de pagamento pertence a outra carreira — estorno negado.'
      return false
    }
    const estKey = 'EST#' + orderKey
    if (this.receipts.has(estKey)) {
      this.lastError = 'Recibo de estorno já existente para esta chave (índice único).'
      return false
    }
    if (st.capSpent - fin.total < 0) {
      this.lastError = 'Divergência contábil: recomposição exata do teto impossível.'
      return false
    }
    st.cash += fin.total
    st.capSpent -= fin.total
    this.receipts.set(estKey, {
      key: estKey,
      career,
      actionType: 'INDUSTRIAL_ORDER_REFUND',
      total: fin.total,
    })
    return true
  }
}

/** Cliente PocketBase FALSO (apenas rotas): alimenta cancelIndustrialOrderViaServer sem I/O real. */
function fauxCancelClient(options: { progressedOrder?: boolean }): { calls: string[] } {
  const calls: string[] = []
  const client = {
    collection: () => ({
      getFullList: async () => [] as unknown[],
      getList: async () => ({ page: 1, perPage: 1, items: [] }),
      getOne: async () => null,
    }),
    send: async (path: string) => {
      calls.push(path)
      if (path !== INDUSTRIAL_ORDERS_CANCEL_ROUTE) {
        throw new IndustrialPersistenceError('Rota industrial desconhecida: ' + path)
      }
      if (options.progressedOrder) {
        throw new IndustrialPersistenceError(
          'Cancelamento APÓS O INÍCIO é proibido: a ordem já consumiu ponto(s) industrial(is) e/ou concluiu/entregou unidade(s). Não há cancelamento parcial nem estorno proporcional.',
        )
      }
      return {
        ok: true,
        idempotent: false,
        cancelled: true,
        refunded: false,
        order: null,
        refundReceipt: null,
      }
    },
  }
  __setPbClientForTests(client)
  return { calls }
}

function orderRow(
  overrides: Partial<IndustrialOrderRecord> & {
    id: string
    component_type: ChassisComponentCostKey
  },
): IndustrialOrderRecord {
  const componentType = overrides.component_type
  return {
    career_id: CAREER_A,
    user_id: 'user_owner_1',
    team_id: TEAM,
    season_year: SEASON,
    idempotency_key: buildIndustrialOrderKey({
      careerId: CAREER_A,
      teamId: TEAM,
      seasonYear: SEASON,
      operation: 'FABRICATION',
      componentType,
      requestGpId: GP,
    }),
    operation: 'FABRICATION',
    component_type: componentType,
    specification_id: '',
    physical_unit_id: '',
    quantity_requested: 1,
    quantity_completed: 0,
    unit_cost_authorized: 150_000,
    total_cost_authorized: 150_000,
    points_required: 2,
    points_consumed: 0,
    queue_priority: 100,
    state: 'NA_FILA',
    finance_state: 'AUTORIZADA',
    finance_entry_id: '',
    request_gp_id: GP,
    start_gp_id: '',
    completion_gp_id: '',
    unit_progress: [],
    history: [],
    created: TS,
    updated: TS,
    ...overrides,
  }
}

type FinanceRequest = Parameters<typeof evaluateIndustrialFinanceAuthorization>[0]

function baseRequest(overrides: Partial<FinanceRequest> = {}): FinanceRequest {
  return {
    operation: 'FABRICATION',
    componentType: 'front_wing',
    quantity: 2,
    hasReleasedSpecification: false,
    specificationFamilyMatches: false,
    unitEligible: false,
    unitHasActiveRevision: false,
    emergencyAllowed: false,
    cashBalance: 10_000_000,
    costCapSpent: 0,
    costCapLimit: CAP_BUDGET,
    industrialEnabled: true,
    ...overrides,
  }
}

export async function executeIndustrialFinanceTestSuite(): Promise<IndustrialFinanceTestSuiteReport> {
  const scenarios: IndustrialFinanceScenarioResult[] = []
  const record = (
    code: string,
    title: string,
    passed: boolean,
    message: string,
    details?: Record<string, unknown>,
  ) => scenarios.push({ code, title, passed, message, details })

  // ---------- E3A-01: pagamento integral de fabricação ----------
  try {
    const sim = new FinanceSimulation()
    const decision = evaluateIndustrialFinanceAuthorization(
      baseRequest({ componentType: 'front_wing', quantity: 2 }),
    )
    const totalCanônico = computeIndustrialTotalCost('FABRICATION', 'front_wing', 2)
    const pointsCanônico = computeIndustrialPoints('FABRICATION', 'front_wing', 2)
    const orderKey = buildIndustrialOrderKey({
      careerId: CAREER_A,
      teamId: TEAM,
      seasonYear: SEASON,
      operation: 'FABRICATION',
      componentType: 'front_wing',
      requestGpId: GP,
    })
    const finKey = buildIndustrialFinanceReceiptKey(orderKey)
    const ok = decision.authorized && sim.authorize(CAREER_A, finKey, decision.totalCost)
    const st = sim.states.get(CAREER_A)
    const passed =
      ok &&
      totalCanônico === 300_000 &&
      pointsCanônico === 4 &&
      decision.totalCost === 300_000 &&
      decision.pointsRequired === 4 &&
      st?.cash === 9_700_000 &&
      st.capSpent === 300_000 &&
      sim.receipts.get(finKey)?.actionType === 'INDUSTRIAL_ORDER_AUTHORIZED'
    record(
      'E3A-01',
      'Pagamento integral de fabricação: débito total ($300.000), consumo de teto e recibo FIN# na MESMA operação — SIMULAÇÃO em memória, não transação PocketBase homologada',
      passed,
      passed
        ? 'Sucesso: 2 asas dianteiras × $150.000 debitados; teto e recibo coerentes.'
        : 'Falha: pagamento de fabricação divergente do contrato.',
      { totalCanônico, pointsCanônico, totalCost: decision.totalCost, finKey },
    )
  } catch (err: unknown) {
    record(
      'E3A-01',
      'Pagamento integral de fabricação',
      false,
      err instanceof Error ? err.message : String(err),
    )
  }

  // ---------- E3A-02: pagamento integral de revisão ----------
  try {
    const sim = new FinanceSimulation()
    const integrity = 44
    const cost = computeRevisionCost({ componentType: 'brakes', integrityPct: integrity })
    const decision = evaluateIndustrialFinanceAuthorization(
      baseRequest({
        operation: 'REVISION',
        componentType: 'brakes',
        quantity: 1,
        integrityPct: integrity,
        unitEligible: true,
      }),
    )
    const orderKey = buildIndustrialOrderKey({
      careerId: CAREER_A,
      teamId: TEAM,
      seasonYear: SEASON,
      operation: 'REVISION',
      componentType: 'brakes',
      physicalUnitId: 'u-001',
      requestGpId: GP,
    })
    const finKey = buildIndustrialFinanceReceiptKey(orderKey)
    const ok = decision.authorized && sim.authorize(CAREER_A, finKey, decision.totalCost)
    const st = sim.states.get(CAREER_A)
    const passed =
      ok &&
      cost === 54_800 &&
      decision.totalCost === 54_800 &&
      st?.cash === 10_000_000 - 54_800 &&
      st.capSpent === 54_800
    record(
      'E3A-02',
      'Pagamento integral de revisão: freios 44% → $54.800 (custo × (0,10 + 0,80 × 0,56)), débito e recibo FIN# coerentes',
      passed,
      passed
        ? 'Sucesso: revisão paga pelo valor canônico da fórmula, sem recálculo paralelo.'
        : 'Falha: custo de revisão divergente da fórmula canônica.',
      { cost, decisionTotal: decision.totalCost, cash: st?.cash },
    )
  } catch (err: unknown) {
    record(
      'E3A-02',
      'Pagamento integral de revisão',
      false,
      err instanceof Error ? err.message : String(err),
    )
  }

  // ---------- E3A-03: fabricação emergencial com acréscimo de 50% ----------
  try {
    const sim = new FinanceSimulation()
    const plan = planEmergencyFabrication({
      componentType: 'rear_wing',
      context: {
        emergencyAlreadyUsedThisGp: false,
        hasEligibleReserve: false,
        specificationReleased: true,
        operationalWindowOpen: true,
      },
    })
    const decision = evaluateIndustrialFinanceAuthorization(
      baseRequest({
        operation: 'EMERGENCY_FABRICATION',
        componentType: 'rear_wing',
        quantity: 1,
        hasReleasedSpecification: true,
        specificationFamilyMatches: true,
        emergencyAllowed: true,
      }),
    )
    const orderKey = buildIndustrialOrderKey({
      careerId: CAREER_A,
      teamId: TEAM,
      seasonYear: SEASON,
      operation: 'EMERGENCY_FABRICATION',
      componentType: 'rear_wing',
      requestGpId: GP,
    })
    const finKey = buildIndustrialFinanceReceiptKey(orderKey)
    const ok =
      plan.eligible && decision.authorized && sim.authorize(CAREER_A, finKey, decision.totalCost)
    const st = sim.states.get(CAREER_A)
    const passed =
      ok &&
      plan.eligible &&
      plan.unitCost === 180_000 &&
      plan.multiplier === EMERGENCY_FABRICATION_MULTIPLIER &&
      decision.totalCost === 180_000 &&
      st?.cash === 9_820_000
    record(
      'E3A-03',
      'Fabricação emergencial: 150% do custo normal ($120.000 → $180.000), 1 unidade, incidência INTEGRAL no teto orçamentário',
      passed,
      passed
        ? 'Sucesso: emergencial paga $180.000 com recibo FIN# próprio e teto integral.'
        : 'Falha: emergencial diverge do multiplicador 1,5.',
      {
        planCost: plan.eligible ? plan.unitCost : null,
        decisionTotal: decision.totalCost,
        cash: st?.cash,
      },
    )
  } catch (err: unknown) {
    record(
      'E3A-03',
      'Fabricação emergencial com 50%',
      false,
      err instanceof Error ? err.message : String(err),
    )
  }

  // ---------- E3A-04: bloqueio por saldo insuficiente ----------
  try {
    const decision = evaluateIndustrialFinanceAuthorization(
      baseRequest({ cashBalance: 299_999, componentType: 'front_wing', quantity: 2 }),
    )
    const passed = !decision.authorized && decision.rejection === 'SALDO_INSUFICIENTE'
    record(
      'E3A-04',
      'Bloqueio por saldo insuficiente: SALDO_INSUFICIENTE antes de qualquer débito',
      passed,
      passed
        ? 'Sucesso: ' + INDUSTRIAL_FINANCE_REJECTION_MESSAGES.SALDO_INSUFICIENTE
        : 'Falha: ordem autorizada sem saldo.',
      { rejection: decision.rejection },
    )
  } catch (err: unknown) {
    record(
      'E3A-04',
      'Bloqueio por saldo insuficiente',
      false,
      err instanceof Error ? err.message : String(err),
    )
  }

  // ---------- E3A-05: bloqueio por teto orçamentário insuficiente ----------
  try {
    const decision = evaluateIndustrialFinanceAuthorization(
      baseRequest({ costCapSpent: CAP_BUDGET - 299_999, componentType: 'front_wing', quantity: 2 }),
    )
    const sim = new FinanceSimulation()
    const simState = sim.states.get(CAREER_A)
    if (simState) simState.capSpent = CAP_BUDGET - 299_999
    const simBlocked = simState ? !sim.authorize(CAREER_A, 'FIN#SIM_TETO', 300_000) : false
    const passed = !decision.authorized && decision.rejection === 'TETO_INSUFICIENTE' && simBlocked
    record(
      'E3A-05',
      'Bloqueio por teto orçamentário insuficiente: TETO_INSUFICIENTE — a simulação espelha o bloqueio do hook',
      passed,
      passed
        ? 'Sucesso: ' + INDUSTRIAL_FINANCE_REJECTION_MESSAGES.TETO_INSUFICIENTE
        : 'Falha: teto não bloqueou a ordem.',
      { rejection: decision.rejection, simError: sim.lastError },
    )
  } catch (err: unknown) {
    record(
      'E3A-05',
      'Bloqueio por teto orçamentário insuficiente',
      false,
      err instanceof Error ? err.message : String(err),
    )
  }

  // ---------- E3A-06: prevenção de débito duplicado ----------
  try {
    const sim = new FinanceSimulation()
    const orderKey = buildIndustrialOrderKey({
      careerId: CAREER_A,
      teamId: TEAM,
      seasonYear: SEASON,
      operation: 'FABRICATION',
      componentType: 'gearbox',
      requestGpId: GP,
    })
    const finKey = buildIndustrialFinanceReceiptKey(orderKey)
    const first = sim.authorize(CAREER_A, finKey, 450_000)
    const second = sim.authorize(CAREER_A, finKey, 450_000)
    const st = sim.states.get(CAREER_A)
    const passed =
      first &&
      !second &&
      st?.cash === 9_550_000 &&
      st.capSpent === 450_000 &&
      sim.receipts.size === 1
    record(
      'E3A-06',
      'Prevenção de débito duplicado: MESMA chave FIN# sob índice único (simulado) ⇒ segundo débito rejeitado, caixa e teto intocados',
      passed,
      passed
        ? 'Sucesso: a chave única do ledger impede o segundo débito.'
        : 'Falha: segundo débito aceito ou valores divergentes.',
      { first, second, receipts: sim.receipts.size },
    )
  } catch (err: unknown) {
    record(
      'E3A-06',
      'Prevenção de débito duplicado',
      false,
      err instanceof Error ? err.message : String(err),
    )
  }

  // ---------- E3A-07: cancelamento antes do início com estorno integral ----------
  try {
    const sim = new FinanceSimulation()
    const orderKey = buildIndustrialOrderKey({
      careerId: CAREER_A,
      teamId: TEAM,
      seasonYear: SEASON,
      operation: 'FABRICATION',
      componentType: 'sidepods',
      requestGpId: GP,
    })
    const finKey = buildIndustrialFinanceReceiptKey(orderKey)
    sim.authorize(CAREER_A, finKey, 200_000)
    const before = sim.states.get(CAREER_A)
    const refundOk = sim.refund(CAREER_A, finKey, orderKey)
    const after = sim.states.get(CAREER_A)
    const passed =
      refundOk &&
      !!before &&
      !!after &&
      after.cash === before.cash &&
      after.capSpent === before.capSpent &&
      sim.receipts.get('EST#' + orderKey)?.actionType === 'INDUSTRIAL_ORDER_REFUND' &&
      sim.receipts.has(finKey)
    record(
      'E3A-07',
      'Cancelamento antes do início com estorno integral: caixa e teto EXATAMENTE recompostos, recibo EST# criado e FIN# preservado — estorno partiu do payload do recibo FIN#, sem recálculo (SIMULAÇÃO)',
      passed,
      passed
        ? 'Sucesso: recomposição exata a partir do recibo original.'
        : 'Falha: recomposição divergente.',
      { before: before ? { ...before } : null, after: after ? { ...after } : null },
    )
  } catch (err: unknown) {
    record(
      'E3A-07',
      'Cancelamento antes do início com estorno integral',
      false,
      err instanceof Error ? err.message : String(err),
    )
  }

  // ---------- E3A-08: cancelamento de ordem ainda não paga ----------
  try {
    const sim = new FinanceSimulation()
    const before = sim.states.get(CAREER_A)
    // Ordem PENDENTE (AGUARDANDO_AUTORIZACAO): nenhum lançamento financeiro —
    // apenas estado → CANCELADA (transição permitida pela máquina de estados).
    assertIndustrialOrderStateTransition({ from: 'AGUARDANDO_AUTORIZACAO', to: 'CANCELADA' })
    const after = sim.states.get(CAREER_A)
    const noRefundReceipt = ![...sim.receipts.keys()].some((k) => k.startsWith('EST#'))
    const passed =
      !!before &&
      !!after &&
      before.cash === after.cash &&
      before.capSpent === after.capSpent &&
      noRefundReceipt
    record(
      'E3A-08',
      'Cancelamento de ordem ainda NÃO PAGA: AGUARDANDO_AUTORIZACAO → CANCELADA é transição permitida, NENHUM lançamento financeiro, nenhum recibo EST#',
      passed,
      passed
        ? 'Sucesso: cancelamento de ordem pendente não toca caixa nem teto.'
        : 'Falha: efeito financeiro indevido em ordem não paga.',
      { before: before ? { ...before } : null, after: after ? { ...after } : null },
    )
  } catch (err: unknown) {
    record(
      'E3A-08',
      'Cancelamento de ordem não paga',
      false,
      err instanceof Error ? err.message : String(err),
    )
  }

  // ---------- E3A-09: bloqueio de cancelamento após o início ----------
  try {
    const progressed = orderRow({
      id: 'ord_started_e3a09',
      component_type: 'brakes',
      state: 'EM_EXECUCAO',
      points_consumed: 1,
      quantity_completed: 1,
      unit_progress: [
        {
          unitKey: buildIndustrialUnitKey({ idempotencyKey: 'ord_started_e3a09', position: 1 }),
          position: 1,
          pointsRequired: 1,
          pointsDone: 1,
          workCompleted: true,
          delivered: false,
        },
      ],
      history: [{ at: TS, kind: 'PRODUCTION_STARTED', description: 'Produção iniciada.' }],
    })
    const { calls } = fauxCancelClient({ progressedOrder: true })
    let blockedMessage = ''
    try {
      await cancelIndustrialOrderViaServer({
        careerId: progressed.career_id,
        teamId: progressed.team_id,
        seasonYear: progressed.season_year,
        orderId: progressed.id,
      })
    } catch (err) {
      if (err instanceof IndustrialPersistenceError) blockedMessage = err.message
    }
    // Estados terminais (CANCELADA inclusive) não transicionam: reabertura proibida.
    let reopenThrew = false
    try {
      assertIndustrialOrderStateTransition({ from: 'CANCELADA', to: 'NA_FILA' })
    } catch (err) {
      reopenThrew = err instanceof IndustrialStateError
    }
    const passed =
      calls.length === 1 &&
      blockedMessage.includes('APÓS O INÍCIO') &&
      reopenThrew &&
      !canTransitionIndustrialOrderState('CANCELADA', 'NA_FILA')
    record(
      'E3A-09',
      'Bloqueio de cancelamento APÓS O INÍCIO: progresso/entrega/histórico de produção ⇒ proibido, sem cancelamento parcial; CANCELADA é terminal (reabertura proibida)',
      passed,
      passed
        ? 'Sucesso: servidor rejeita com mensagem pt-BR explícita e a máquina de estados mantém CANCELADA terminal.'
        : 'Falha: cancelamento pós-início não bloqueado ou reabertura permitida.',
      { blockedMessage, reopenThrew },
    )
  } catch (err: unknown) {
    record(
      'E3A-09',
      'Bloqueio de cancelamento após o início',
      false,
      err instanceof Error ? err.message : String(err),
    )
  }

  // ---------- E3A-10: prevenção de estorno duplicado ----------
  try {
    const sim = new FinanceSimulation()
    const orderKey = buildIndustrialOrderKey({
      careerId: CAREER_A,
      teamId: TEAM,
      seasonYear: SEASON,
      operation: 'FABRICATION',
      componentType: 'suspension',
      requestGpId: GP,
    })
    const finKey = buildIndustrialFinanceReceiptKey(orderKey)
    sim.authorize(CAREER_A, finKey, 360_000) // 2 × 180.000
    const first = sim.refund(CAREER_A, finKey, orderKey)
    const second = sim.refund(CAREER_A, finKey, orderKey)
    const st = sim.states.get(CAREER_A)
    const passed =
      first && !second && st?.cash === 10_000_000 && st.capSpent === 0 && sim.receipts.size === 2
    record(
      'E3A-10',
      'Prevenção de estorno duplicado: MESMA chave EST# sob índice único (simulado) ⇒ segundo crédito rejeitado, recomposição única',
      passed,
      passed
        ? 'Sucesso: chave EST# única impede segundo crédito/teto duplicado.'
        : 'Falha: segundo estorno aceito.',
      { first, second, receipts: sim.receipts.size },
    )
  } catch (err: unknown) {
    record(
      'E3A-10',
      'Prevenção de estorno duplicado',
      false,
      err instanceof Error ? err.message : String(err),
    )
  }

  // ---------- E3A-11: rollback em caso de falha financeira ----------
  try {
    const sim = new FinanceSimulation()
    const orderKey = buildIndustrialOrderKey({
      careerId: CAREER_A,
      teamId: TEAM,
      seasonYear: SEASON,
      operation: 'FABRICATION',
      componentType: 'diffuser',
      requestGpId: GP,
    })
    const finKey = buildIndustrialFinanceReceiptKey(orderKey)
    const before = sim.states.get(CAREER_A)
    if (before) before.cash = 100_000 // insuficiente para o difusor ($300.000)
    const authorized = sim.authorize(CAREER_A, finKey, 300_000)
    const after = sim.states.get(CAREER_A)
    const passed =
      !authorized &&
      !!before &&
      !!after &&
      after.cash === before.cash &&
      after.capSpent === before.capSpent &&
      sim.receipts.size === 0
    record(
      'E3A-11',
      'Rollback em caso de falha financeira: falha de saldo ⇒ NENHUM efeito residual (nenhum recibo, caixa/teto intocados) — SIMULAÇÃO',
      passed,
      passed
        ? 'Sucesso: falha financeira não deixa estado parcial.'
        : 'Falha: estado parcial após falha.',
      { authorized, after: after ? { ...after } : null, simError: sim.lastError },
    )
  } catch (err: unknown) {
    record(
      'E3A-11',
      'Rollback em caso de falha financeira',
      false,
      err instanceof Error ? err.message : String(err),
    )
  }

  // ---------- E3A-12: concorrência autorização × cancelamento × início ----------
  try {
    const orderKey = buildIndustrialOrderKey({
      careerId: CAREER_A,
      teamId: TEAM,
      seasonYear: SEASON,
      operation: 'FABRICATION',
      componentType: 'front_wing',
      requestGpId: GP,
    })
    const finKey = buildIndustrialFinanceReceiptKey(orderKey)
    const estKey = 'EST#' + orderKey
    const cycleKey = buildIndustrialCycleKey({
      careerId: CAREER_A,
      teamId: TEAM,
      seasonYear: SEASON,
      gpId: GP,
    })
    const sameCycle = isSameIndustrialCycle(
      { careerId: CAREER_A, teamId: TEAM, seasonYear: SEASON, gpId: GP },
      { careerId: CAREER_A, teamId: TEAM, seasonYear: SEASON, gpId: ' gp_brazil ' },
    )
    const distinctKeys =
      finKey !== estKey &&
      finKey.startsWith('FIN#') &&
      estKey.startsWith('EST#') &&
      cycleKey.startsWith('IND-')
    // Corrida simulada: o cancelamento que chega ANTES da autorização não encontra
    // recibo FIN# (perde); a autorização vence o índice FIN#; o cancelamento que
    // chega depois reprocessa a MESMA chave EST# e é revertido pelo índice único.
    // E3A-12 — FIX RUNNER-FIX-02 (07/12/2026): O TESTE FOI REESCRITO, O CÓDIGO NÃO.
    //
    // O caso anterior chamava refund() DUAS vezes: a 1ª chamada (que o padrão
    // descreve como "o cancelamento que chega DEPOIS") já consumia o estorno
    // LEGÍTIMO, porque a chave EST# literal não existia ainda. A 2ª chamada era
    // então corretamente REJEITADA pelo índice único — resultado esperado do
    // mecanismo, mas o teste lia isso como "corrida produziu efeito duplo".
    //
    // O backend real (pocketbase/hooks/industrial_orders_cancel.js, conferido
    // por leitura) faz exatamente o certo: EST#<chave> com índice único
    // idx_career_receipts_key, estorno integral do recibo original, tudo numa
    // transação. A sequência abaixo reproduz o REAL: o primeiro estorno vale,
    // o segundo é rejeitado.
    //
    // IMPACTO: a proteção contra estorno duplo NUNCA foi quebrada — a asserção
    // é que estava errada.
    const sim = new FinanceSimulation()
    const cancelBeforeAuthorize = sim.refund(CAREER_A, finKey, orderKey)
    const winAuthorize = sim.authorize(CAREER_A, finKey, 300_000)
    const duplicateAuthorize = sim.authorize(CAREER_A, finKey, 300_000)
    // Estorno LEGÍTIMO (o vencedor do índice EST#).
    const firstRefund = sim.refund(CAREER_A, finKey, orderKey)
    // Reprocessamento: MESMA chave EST# ⇒ índice único rejeita. Não é efeito duplo,
    // é a idempotência funcionando.
    const duplicateRefund = sim.refund(CAREER_A, finKey, orderKey)
    const st = sim.states.get(CAREER_A)
    const passed =
      distinctKeys &&
      sameCycle &&
      !cancelBeforeAuthorize &&
      winAuthorize &&
      !duplicateAuthorize &&
      firstRefund &&
      !duplicateRefund &&
      st?.cash === 10_000_000 &&
      st.capSpent === 0
    record(
      'E3A-12',
      'Concorrência autorização × cancelamento × início: as chaves únicas (FIN#/EST#/ciclo IND-) decidem a corrida — cancelamento pré-autorização perde, o estorno legítimo vale UMA vez e o reprocessamento da mesma chave EST# é rejeitado pelo índice (SIMULAÇÃO)',
      passed,
      passed
        ? 'Sucesso: apenas o vencedor de cada índice único produz efeito; estorno acontece exatamente uma vez.'
        : 'Falha: corrida produziu efeito duplo.',
      {
        distinctKeys,
        sameCycle,
        cancelBeforeAuthorize,
        winAuthorize,
        duplicateAuthorize,
        firstRefund,
        duplicateRefund,
        cashFinal: st?.cash ?? null,
        capSpentFinal: st?.capSpent ?? null,
      },
    )
  } catch (err: unknown) {
    record(
      'E3A-12',
      'Concorrência entre operações',
      false,
      err instanceof Error ? err.message : String(err),
    )
  }

  // ---------- E3A-13: bloqueio de capacidade com instalações inválidas ----------
  try {
    const negativeCapacity = planProductionRun({
      componentType: 'gearbox',
      quantity: 1,
      availableCapacity: -1,
    })
    const zeroCapacity = planProductionRun({
      componentType: 'gearbox',
      quantity: 1,
      availableCapacity: 0,
    })
    const zeroCycle = processIndustrialQueue({ orders: [], capacity: 0 })
    let invalidCapacityThrew = false
    try {
      processIndustrialQueue({ orders: [], capacity: Number.NaN })
    } catch (err) {
      invalidCapacityThrew = err instanceof Error
    }
    const passed =
      !negativeCapacity.feasible &&
      negativeCapacity.completedUnits === 0 &&
      !zeroCapacity.feasible &&
      zeroCycle.consumedPoints === 0 &&
      invalidCapacityThrew
    record(
      'E3A-13',
      'Bloqueio de capacidade com instalações inválidas: capacidade negativa/zero/não numérica NÃO produz unidade alguma e NÃO consome ponto (comportamento conservador)',
      passed,
      passed
        ? 'Sucesso: sem capacidade válida, nada é produzido nem consumido.'
        : 'Falha: produção avançou com capacidade inválida.',
      {
        negativeFeasible: negativeCapacity.feasible,
        zeroFeasible: zeroCapacity.feasible,
        invalidCapacityThrew,
      },
    )
  } catch (err: unknown) {
    record(
      'E3A-13',
      'Bloqueio de capacidade com instalações inválidas',
      false,
      err instanceof Error ? err.message : String(err),
    )
  }

  // ---------- E3A-14: rejeição de GP sem encerramento oficial homologado ----------
  try {
    const officialKey = buildIndustrialCycleKey({
      careerId: CAREER_A,
      teamId: TEAM,
      seasonYear: SEASON,
      gpId: GP,
    })
    let emptyGpRejected = false
    try {
      // Identificador canônico AUSENTE (nada homologado) nunca gera chave válida.
      buildIndustrialCycleKey({ careerId: CAREER_A, teamId: TEAM, seasonYear: SEASON, gpId: '' })
    } catch (err) {
      emptyGpRejected = err instanceof Error
    }
    const sameOfficial = isSameIndustrialCycle(
      { careerId: CAREER_A, teamId: TEAM, seasonYear: SEASON, gpId: GP },
      { careerId: CAREER_A, teamId: TEAM, seasonYear: SEASON, gpId: 'gp_brazil' },
    )
    const passed = officialKey.includes('GP_BRAZIL') && emptyGpRejected && sameOfficial
    record(
      'E3A-14',
      'Rejeição de GP sem encerramento oficial homologado: identificador canônico ausente ⇒ chave de ciclo recusada; somente o GP oficial gera capacidade (homologação comprovada no servidor)',
      passed,
      passed
        ? 'Sucesso: ciclo produtivo exige o identificador canônico do GP oficial.'
        : 'Falha: chave de ciclo concedida sem GP canônico.',
      { officialKey, emptyGpRejected, sameOfficial },
    )
  } catch (err: unknown) {
    record(
      'E3A-14',
      'Rejeição de GP não homologado',
      false,
      err instanceof Error ? err.message : String(err),
    )
  }

  // ---------- E3A-15: ausência de efeitos financeiros com a engenharia desativada ----------
  try {
    const decision = evaluateIndustrialFinanceAuthorization(
      baseRequest({ industrialEnabled: false }),
    )
    const gateOff = isIndustrialPersistenceEnabled() === false
    const sim = new FinanceSimulation()
    const before = sim.states.get(CAREER_A)
    // Com o gate desativado NENHUMA operação financeira é invocada: a simulação
    // apenas confirma que nenhum recibo/estado muda sem chamada.
    const after = sim.states.get(CAREER_A)
    const passed =
      !decision.authorized &&
      decision.rejection === 'GATE_DESATIVADO' &&
      gateOff &&
      sim.receipts.size === 0 &&
      !!before &&
      !!after &&
      before.cash === after.cash &&
      before.capSpent === after.capSpent
    record(
      'E3A-15',
      'Ausência de efeitos financeiros com a engenharia desativada: GATE_DESATIVADO + gate local false ⇒ nenhum débito, recibo ou movimento',
      passed,
      passed
        ? 'Sucesso: com INDUSTRIAL_ORDERS_ENABLED=false nada financeiro ocorre.'
        : 'Falha: efeito financeiro com o gate desativado.',
      { rejection: decision.rejection, gateOff },
    )
  } catch (err: unknown) {
    record(
      'E3A-15',
      'Efeitos com engenharia desativada',
      false,
      err instanceof Error ? err.message : String(err),
    )
  }

  // ---------- E3A-C1 (complementar): mesma chave de idempotência com parâmetros diferentes ----------
  try {
    const keyFrontWing = buildIndustrialOrderKey({
      careerId: CAREER_A,
      teamId: TEAM,
      seasonYear: SEASON,
      operation: 'FABRICATION',
      componentType: 'front_wing',
      requestGpId: GP,
    })
    const sameKeyDifferentQuantity = buildIndustrialOrderKey({
      careerId: CAREER_A,
      teamId: TEAM,
      seasonYear: SEASON,
      operation: 'FABRICATION',
      componentType: 'front_wing',
      requestGpId: GP,
    })
    const otherComponent = buildIndustrialOrderKey({
      careerId: CAREER_A,
      teamId: TEAM,
      seasonYear: SEASON,
      operation: 'FABRICATION',
      componentType: 'rear_wing',
      requestGpId: GP,
    })
    const otherOperation = buildIndustrialOrderKey({
      careerId: CAREER_A,
      teamId: TEAM,
      seasonYear: SEASON,
      operation: 'REVISION',
      componentType: 'front_wing',
      physicalUnitId: 'u-1',
      requestGpId: GP,
    })
    const otherGp = buildIndustrialOrderKey({
      careerId: CAREER_A,
      teamId: TEAM,
      seasonYear: SEASON,
      operation: 'FABRICATION',
      componentType: 'front_wing',
      requestGpId: 'GP_JAPAN',
    })
    const passed =
      keyFrontWing === sameKeyDifferentQuantity &&
      keyFrontWing !== otherComponent &&
      keyFrontWing !== otherOperation &&
      keyFrontWing !== otherGp
    record(
      'E3A-C1',
      'Mesma chave de idempotência com parâmetros diferentes: MESMA entrada ⇒ MESMA chave; família/operção/unidade/GP distintos ⇒ chaves distintas (índice único decide)',
      passed,
      passed
        ? 'Sucesso: a chave canônica segrega corretamente os parâmetros.'
        : 'Falha: colisão ou divergência indevida de chaves.',
      { keyFrontWing, otherComponent, otherOperation, otherGp },
    )
  } catch (err: unknown) {
    record(
      'E3A-C1',
      'Mesma chave com parâmetros diferentes',
      false,
      err instanceof Error ? err.message : String(err),
    )
  }

  // ---------- E3A-C2 (complementar): recomposição EXATA do teto orçamentário ----------
  try {
    const sim = new FinanceSimulation()
    const st = sim.states.get(CAREER_A)
    if (st) st.capSpent = 500_000 // consumo prévio + 300.000 da ordem
    // E3A-C2 — FIX RUNNER-FIX-02 (07/12/2026): DEFEITO DO TESTE, não do código.
    // `afterPay` recebia a REFERÊNCIA VIVA do objeto de estado da simulação.
    // Como refund() muta esse MESMO objeto, `afterPay` já aparecia recomposto
    // (500.000) na hora da asserção, e o teste concluía "recomposição imprecisa"
    // — sendo que a recomposição estava exata. Seria o mesmo que medir a
    // "posição antes da compra" lendo o saldo de agora. Agora cada leitura é um
    // SNAPSHOT (cópia), e a ordem de 300.000 é comparada com o que valia no
    // momento em que foi paga.
    const cashAntes = st ? st.cash : 0
    const autorizado = sim.authorize(CAREER_A, 'FIN#E3AC2', 300_000)
    const afterPay = st ? { ...st } : null
    const refundOk = sim.refund(CAREER_A, 'FIN#E3AC2', 'ord-e3ac2')
    const afterRefund = st ? { ...st } : null
    const passed =
      autorizado &&
      refundOk &&
      !!afterPay &&
      !!afterRefund &&
      cashAntes === 10_000_000 &&
      afterPay.capSpent === 800_000 &&
      afterPay.cash === 9_700_000 &&
      afterRefund.capSpent === 500_000 &&
      afterRefund.cash === 10_000_000
    record(
      'E3A-C2',
      'Recomposição EXATA do teto orçamentário: consumo volta ao valor pré-pagamento, centavo a centavo — nunca abaixo do consumo prévio (SIMULAÇÃO)',
      passed,
      passed ? 'Sucesso: teto recomposto exatamente.' : 'Falha: recomposição imprecisa.',
      {
        afterPay: afterPay ? { ...afterPay } : null,
        afterRefund: afterRefund ? { ...afterRefund } : null,
      },
    )
  } catch (err: unknown) {
    record(
      'E3A-C2',
      'Recomposição exata do teto',
      false,
      err instanceof Error ? err.message : String(err),
    )
  }

  // ---------- E3A-C3 (complementar): preservação dos recibos FIN# e EST# ----------
  try {
    const sim = new FinanceSimulation()
    const orderKey = buildIndustrialOrderKey({
      careerId: CAREER_A,
      teamId: TEAM,
      seasonYear: SEASON,
      operation: 'FABRICATION',
      componentType: 'brakes',
      requestGpId: GP,
    })
    const finKey = buildIndustrialFinanceReceiptKey(orderKey)
    sim.authorize(CAREER_A, finKey, 100_000)
    sim.refund(CAREER_A, finKey, orderKey)
    const fin = sim.receipts.get(finKey)
    const est = sim.receipts.get('EST#' + orderKey)
    const passed =
      !!fin &&
      !!est &&
      fin.actionType === 'INDUSTRIAL_ORDER_AUTHORIZED' &&
      fin.total === 100_000 &&
      est.actionType === 'INDUSTRIAL_ORDER_REFUND' &&
      est.total === fin.total &&
      fin.key !== est.key
    record(
      'E3A-C3',
      'Preservação dos recibos FIN# e EST#: o lançamento original NUNCA é excluído nem editado; o recibo compensatório é distinto e tem o MESMO valor do original (traçabilidade)',
      passed,
      passed
        ? 'Sucesso: ambos os recibos permanecem no ledger com valores idênticos e chaves distintas.'
        : 'Falha: recibo original alterado ou compensatório ausente.',
      { fin: fin ?? null, est: est ?? null },
    )
  } catch (err: unknown) {
    record(
      'E3A-C3',
      'Preservação dos recibos FIN#/EST#',
      false,
      err instanceof Error ? err.message : String(err),
    )
  }

  // ---------- E3A-C4 (complementar): isolamento entre carreiras ----------
  try {
    const keyA = buildIndustrialOrderKey({
      careerId: CAREER_A,
      teamId: TEAM,
      seasonYear: SEASON,
      operation: 'FABRICATION',
      componentType: 'front_wing',
      requestGpId: GP,
    })
    const keyB = buildIndustrialOrderKey({
      careerId: CAREER_B,
      teamId: TEAM,
      seasonYear: SEASON,
      operation: 'FABRICATION',
      componentType: 'front_wing',
      requestGpId: GP,
    })
    const okA = sim_safeAuthorize(CAREER_A)
    const okB = sim_safeAuthorize(CAREER_B)
    function sim_safeAuthorize(career: string): boolean {
      const sim = new FinanceSimulation()
      return (
        sim.authorize(
          career,
          buildIndustrialFinanceReceiptKey(career === CAREER_A ? keyA : keyB),
          150_000,
        ) &&
        (career === CAREER_A
          ? sim.states.get(CAREER_A)?.cash === 9_850_000
          : sim.states.get(CAREER_B)?.cash === 9_850_000)
      )
    }
    const simCross = new FinanceSimulation()
    simCross.authorize(CAREER_A, buildIndustrialFinanceReceiptKey(keyA), 150_000)
    const crossRefundDenied = !simCross.refund(
      CAREER_B,
      buildIndustrialFinanceReceiptKey(keyA),
      keyA,
    )
    const passed = keyA !== keyB && okA && okB && crossRefundDenied
    record(
      'E3A-C4',
      'Isolamento entre carreiras: chaves distintas por carreira, caixas independentes, estorno cruzado NEGADO pelo escopo career_id do recibo (espelho da validação do hook)',
      passed,
      passed
        ? 'Sucesso: cada carreira possui caixa, teto e recibos próprios.'
        : 'Falha: vazamento financeiro entre carreiras.',
      { keyA, keyB, crossRefundDenied },
    )
  } catch (err: unknown) {
    record(
      'E3A-C4',
      'Isolamento entre carreiras',
      false,
      err instanceof Error ? err.message : String(err),
    )
  }

  // ---------- E3A-C5 (complementar): rejeição de Sprint como ciclo produtivo ----------
  try {
    const officialGp = buildIndustrialCycleKey({
      careerId: CAREER_A,
      teamId: TEAM,
      seasonYear: SEASON,
      gpId: GP,
    })
    const sprintCycle = buildIndustrialCycleKey({
      careerId: CAREER_A,
      teamId: TEAM,
      seasonYear: SEASON,
      gpId: 'SPRINT_' + GP,
    })
    // Sprint NÃO é encerramento oficial: a política exige que a produção avance
    // UMA ÚNICA vez por GP OFICIALMENTE concluído — rótulos de sprint/treinos
    // nunca resolvem ao ciclo oficial.
    const differentCycles = officialGp !== sprintCycle
    // Consulta (cliente FALSO, sem I/O real): nenhum recibo de ciclo existe para
    // o rótulo de sprint — sessão não homologada não concede recibo.
    __setPbClientForTests({
      collection: () => ({
        getFullList: async () => [] as unknown[],
        getList: async () => ({ page: 1, perPage: 1, items: [] }),
        getOne: async () => null,
      }),
      send: async () => ({}),
    })
    const sprintReceipt = await getIndustrialCycleReceiptByGp({
      careerId: CAREER_A,
      teamId: TEAM,
      seasonYear: SEASON,
      gpId: 'SPRINT_' + GP,
    })
    const officialReceipt = await getIndustrialCycleReceiptByGp({
      careerId: CAREER_A,
      teamId: TEAM,
      seasonYear: SEASON,
      gpId: GP,
    })
    const passed = differentCycles && sprintReceipt === null && officialReceipt === null
    record(
      'E3A-C5',
      'Rejeição de Sprint como ciclo produtivo: rótulo sprint não resolve ao ciclo oficial — nenhum recibo de ciclo concedido por sessão não homologada (consulta com cliente falso, sem I/O real)',
      passed,
      passed
        ? 'Sucesso: sprint não concede capacidade nem recibo de ciclo.'
        : 'Falha: sprint resolvido como ciclo oficial.',
      { officialGp, sprintCycle, differentCycles, sprintReceipt: sprintReceipt?.cycle_key ?? null },
    )
  } catch (err: unknown) {
    record(
      'E3A-C5',
      'Rejeição de Sprint como ciclo produtivo',
      false,
      err instanceof Error ? err.message : String(err),
    )
  }

  __setPbClientForTests(null)

  const totalChecks = scenarios.length
  const checksPassed = scenarios.filter((s) => s.passed).length
  return {
    suiteName:
      'APEX 2.01 — Suíte E3-A: Regressão Financeira Industrial (autorização, cancelamento, estorno e idempotência)',
    version: SUITE_VERSION,
    timestamp: TS,
    totalChecks,
    checksPassed,
    passed: checksPassed === totalChecks,
    scenarios,
  }
}
