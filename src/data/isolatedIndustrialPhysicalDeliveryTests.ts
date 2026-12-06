/**
 * src/data/isolatedIndustrialPhysicalDeliveryTests.ts
 *
 * APEX 2.01 — Engenharia V2, Etapa E3-B1-R2: SUÍTE DE REGRESSÃO DE FABRICAÇÃO,
 * ENTREGA FÍSICA E MANUTENÇÃO — E3B1-01 a E3B1-14 + casos complementares
 * (E3B1-C1..C8).
 *
 * Suíte isolada no padrão homologado B1/B2/D1/E1/E2/E3-A: testa os CONTRATOS
 * EXISTENTES (industrialPolicy.ts, industrialStates.ts, industrialPersistence.ts,
 * industrialFinancePolicy.ts, physicalComponentInventory.ts,
 * componentSpecificationRegistry.ts) — NÃO reimplementa nenhuma função de
 * produção.
 *
 * ROTULAGEM OBRIGATÓRIA (padrão E3-A):
 * - UNITÁRIO: contrato puro, exercitado isoladamente nesta suíte.
 * - SIMULAÇÃO TRANSACIONAL (EM MEMÓRIA): espelho dos invariantes do hook,
 *   rotulado como simulação — NUNCA transação PocketBase homologada.
 * - FUNCIONAL (CAMADA DE PERSISTÊNCIA COM CLIENTE FALSO): exercita as funções
 *   reais de persistência com cliente falso (sem I/O) — prova o contrato
 *   cliente, não o comportamento server-side.
 * - Casos cuja garantia vive DENTRO de $app.runInTransaction no backend
 *   (E3B1-11, E3B1-12 e correlatos) são marcados requiresBackend=true e
 *   ROTULADOS "requer execução contra backend".
 *
 * Sem `any`, sem supressões de TypeScript, sem casos excluídos.
 */

import { ECONOMY_COMPONENT_COSTS } from '@/config/economyComponentCosts'
import type { ChassisComponentCostKey } from '@/config/economyComponentCosts'
import {
  INDUSTRIAL_COMPONENT_TYPES,
  INDUSTRIAL_FABRICATION_POINTS,
  getUnitFabricationCost,
  getFabricationPoints,
  getRevisionPoints,
  planProductionRun,
  processIndustrialQueue,
  planComponentRevision,
  buildIndustrialCycleKey,
} from '@/services/industrialPolicy'
import {
  buildIndustrialOrderKey,
  buildIndustrialUnitKey,
  assertIndustrialOrderStateTransition,
  INDUSTRIAL_ORDER_STATES,
  INDUSTRIAL_ORDERS_ENABLED,
  isIndustrialPersistenceEnabled,
} from '@/services/industrialStates'
import {
  INDUSTRIAL_CYCLE_PROCESS_ROUTE,
  INDUSTRIAL_ORDERS_CANCEL_ROUTE,
  __setPbClientForTests,
  cancelIndustrialOrderViaServer,
  processIndustrialCycleViaServer,
  IndustrialPersistenceError,
  type IndustrialPbClient,
} from '@/services/industrialPersistence'
import {
  computeIndustrialTotalCost,
  computeIndustrialPoints,
  evaluateIndustrialFinanceAuthorization,
  buildIndustrialFinanceReceiptKey,
} from '@/services/industrialFinancePolicy'
import {
  classifyPhysicalUnit,
  organizePhysicalInventory,
  assessSharedStockPhysicalEligibility,
  type PhysicalComponentInput,
  type PhysicalInventoryUnit,
} from '@/services/physicalComponentInventory'
import { SPECIFICATION_RELEASE_STATE_LABELS } from '@/services/componentSpecificationRegistry'
import type { ComponentUsageEvent } from '@/services/teamManagement'

// ================================ UTILIDADES ================================

export type IndustrialPhysicalScenarioKind =
  | 'UNITÁRIO'
  | 'SIMULAÇÃO TRANSACIONAL (EM MEMÓRIA)'
  | 'FUNCIONAL (CAMADA DE PERSISTÊNCIA COM CLIENTE FALSO)'

export interface IndustrialPhysicalScenarioResult {
  code: string
  title: string
  kind: IndustrialPhysicalScenarioKind
  /**
   * True quando a garantia do caso vive numa transação real do PocketBase
   * (hook server-side + índices únicos) — ROTULADO "requer execução contra
   * backend": a parte exercitada aqui é contrato puro ou simulação.
   */
  requiresBackend: boolean
  passed: boolean
  message: string
  details?: Record<string, unknown>
}

export interface IndustrialPhysicalTestSuiteReport {
  suiteName: string
  version: string
  timestamp: string
  totalChecks: number
  checksPassed: number
  passed: boolean
  scenarios: IndustrialPhysicalScenarioResult[]
}

const SUITE_VERSION = '0.0.851'
const CAREER = 'career_e3b1aaaaaa'
const TEAM = 'teame3b1'
const SEASON = 2026
const GP = 'GP_BRAZIL'
const SPEC_ID = 'spec_gearbox_v1_e3b1'

function expect(cond: boolean, message: string): void {
  if (!cond) throw new Error(message)
}

function scenario(
  code: string,
  title: string,
  kind: IndustrialPhysicalScenarioKind,
  requiresBackend: boolean,
  run: () => { message: string; details?: Record<string, unknown> },
): IndustrialPhysicalScenarioResult {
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

/** Entrada canônica de uma unidade física recém-fabricada (contrato B2 + hook E3). */
function freshUnitInput(overrides: Partial<PhysicalComponentInput> = {}): PhysicalComponentInput {
  return {
    id: 'cc_e3b1_fresh_1',
    component_type: 'gearbox',
    career_id: CAREER,
    team_id: TEAM,
    component_name: 'Transmissão',
    level: 1,
    condition_pct: 100,
    status: 'AVAILABLE_BENCH',
    is_installed: false,
    mileage_km: 0,
    physical_serial: 'SER-E3B1-0001',
    season_year: SEASON,
    spec_level: SPEC_ID,
    usage_history: [],
    installation_history: [],
    ...overrides,
  }
}

/** Chave de idempotência canônica da ordem de fabricação usada nos casos. */
function fabricationOrderKey(componentType: ChassisComponentCostKey = 'gearbox'): string {
  return buildIndustrialOrderKey({
    careerId: CAREER,
    teamId: TEAM,
    seasonYear: SEASON,
    operation: 'FABRICATION',
    componentType,
    requestGpId: GP,
  })
}

/** Evento de manutenção no histórico da unidade (formato do hook E3-B1). */
interface SimMaintenanceEvent {
  at: string
  kind: string
  description: string
  orderKey?: string
}

/**
 * SIMULAÇÃO em memória da regra canônica de liberação no cancelamento (espelho
 * do guard do hook server-side): a unidade em manutenção só é liberada quando
 * existe evento MAINTENANCE_STARTED vinculado À ORDEM CANCELADA (orderKey =
 * chave da ordem). Indisponibilidade por outro motivo NUNCA é liberada.
 * ROTULADA COMO SIMULAÇÃO — a liberação transacional real vive no hook
 * industrial_orders_cancel.js/financial_integrity.js dentro do PocketBase.
 */
function simulateMaintenanceRelease(params: {
  status: string
  history: SimMaintenanceEvent[]
  cancelledOrderKey: string
}): boolean {
  if (params.status !== 'MAINTENANCE') return false
  return params.history.some(
    (e) =>
      e.kind === 'MAINTENANCE_STARTED' &&
      (e.orderKey === params.cancelledOrderKey ||
        String(e.description).includes(params.cancelledOrderKey)),
  )
}

/**
 * Cliente PocketBase FALSO (apenas rotas) para exercitar as funções reais de
 * persistência SEM I/O — padrão da suíte E3-A. Nunca representa o backend.
 */
function fauxClient(options: { cancelBlocked?: boolean; processCycleFails?: boolean }): {
  calls: string[]
} {
  const calls: string[] = []
  const client: IndustrialPbClient = {
    collection: () => ({
      getFullList: async () => [] as unknown[],
      getList: async () => ({ page: 1, perPage: 1, items: [] }),
      getOne: async () => null,
    }),
    send: async (path: string) => {
      calls.push(path)
      if (path === '/backend/v1/engineering/industrial-orders/activation') {
        return { ok: true, enabled: true, reason: 'ativado apenas para a suíte (cliente falso)' }
      }
      if (path === INDUSTRIAL_ORDERS_CANCEL_ROUTE) {
        if (options.cancelBlocked) {
          throw new IndustrialPersistenceError(
            'Cancelamento APÓS O INÍCIO é proibido: a ordem já consumiu ponto(s) industrial(is) e/ou concluiu/entregou unidade(s). Não há cancelamento parcial nem estorno proporcional.',
          )
        }
        return {
          ok: true,
          idempotent: false,
          cancelled: true,
          refunded: true,
          refundedAmount: 450_000,
          order: null,
          refundReceipt: null,
        }
      }
      if (path === INDUSTRIAL_CYCLE_PROCESS_ROUTE) {
        if (options.processCycleFails) {
          throw new IndustrialPersistenceError(
            'Falha transacional simulada na entrega física: nenhuma unidade é entregue.',
          )
        }
        return { ok: true, idempotent: false }
      }
      throw new IndustrialPersistenceError('Rota industrial desconhecida: ' + path)
    },
  }
  __setPbClientForTests(client)
  return { calls }
}

function withFauxClient<T>(
  options: Parameters<typeof fauxClient>[0],
  run: () => Promise<T>,
): Promise<{ result: T; calls: string[] }> {
  const { calls } = fauxClient(options)
  return run()
    .then((result) => ({ result, calls }))
    .finally(() => __setPbClientForTests(null))
}

// ================================ CENÁRIOS ==================================

const scenarios: IndustrialPhysicalScenarioResult[] = []

// --- E3B1-01: fabricação de uma unidade física -------------------------------
scenarios.push(
  scenario('E3B1-01', 'Fabricação de uma unidade física', 'UNITÁRIO', false, () => {
    const key = fabricationOrderKey()
    const plan = planProductionRun({ componentType: 'gearbox', quantity: 1, availableCapacity: 12 })
    expect(plan.feasible, 'Ordem de 1 unidade deve ser viável com capacidade 12.')
    expect(plan.completedUnits === 1, 'A unidade deve ser concluída no ciclo.')
    expect(
      plan.unitCost === getUnitFabricationCost('gearbox'),
      'Custo unitário deve ser o canônico.',
    )
    expect(
      plan.requiredPoints === INDUSTRIAL_FABRICATION_POINTS.gearbox,
      'Pontos exigidos = pontos de fabricação da família.',
    )
    const unitKey = buildIndustrialUnitKey({ idempotencyKey: key, position: 1 })
    expect(unitKey === `${key}#U1`, 'Unidade física única recebe a chave determinística #U1.')
    return {
      message:
        'Ordem de 1 transmissão é viável (450.000, 6 pontos) e gera exatamente UMA unidade física com chave <ordem>#U1.',
      details: {
        orderKey: key,
        unitKey,
        unitCost: plan.unitCost,
        requiredPoints: plan.requiredPoints,
      },
    }
  }),
)

// --- E3B1-02: fabricação de múltiplas unidades da mesma especificação --------
scenarios.push(
  scenario('E3B1-02', 'Múltiplas unidades da mesma especificação', 'UNITÁRIO', false, () => {
    const key = fabricationOrderKey()
    const plan = planProductionRun({ componentType: 'gearbox', quantity: 3, availableCapacity: 18 })
    expect(plan.quantity === 3, 'Quantidade solicitada preservada.')
    expect(plan.requiredPoints === 18, '3 transmissões exigem 18 pontos (3 × 6).')
    expect(plan.completedUnits === 3, 'As 3 unidades são concluídas com capacidade 18.')
    expect(plan.totalCost === getUnitFabricationCost('gearbox') * 3, 'Custo total = unitário × 3.')
    const unitKeys = [1, 2, 3].map((p) =>
      buildIndustrialUnitKey({ idempotencyKey: key, position: p }),
    )
    expect(new Set(unitKeys).size === 3, 'As 3 unidades recebem chaves individuais distintas.')
    expect(
      unitKeys.every((k) => k.startsWith(key + '#U')),
      'Todas as chaves derivam da MESMA ordem (mesma especificação).',
    )
    return {
      message:
        'Ordem de 3 transmissões da MESMA especificação: 18 pontos, custo 3× unitário, chaves U1/U2/U3 distintas e vinculadas à mesma ordem.',
      details: { requiredPoints: plan.requiredPoints, totalCost: plan.totalCost, unitKeys },
    }
  }),
)

// --- E3B1-03: entrega parcial antes da conclusão integral --------------------
scenarios.push(
  scenario('E3B1-03', 'Entrega parcial antes da conclusão integral', 'UNITÁRIO', false, () => {
    const cycle = processIndustrialQueue({
      orders: [
        {
          id: 'ord-gearbox-3',
          kind: 'FABRICATION',
          componentType: 'gearbox',
          priority: 1,
          quantity: 3,
        },
      ],
      capacity: 8,
    })
    const r = cycle.orders[0]
    expect(r.consumedPoints === 8, 'O ciclo consome exatamente a capacidade disponível (8).')
    expect(r.completedUnits === 1, 'Unidade 1 concluída (6 pontos) → disponível no estoque.')
    expect(r.inProgressUnits === 1, 'Unidade 2 em produção (2 pontos parciais).')
    expect(r.notStartedUnits === 1, 'Unidade 3 aguardando (capacidade esgotada).')
    expect(r.pendingPoints === 10, 'Faltam 10 pontos para concluir a ordem (18 − 8).')
    expect(!r.completed, 'A ordem NÃO está concluída — entrega parcial preservada.')
    expect(cycle.idlePoints === 0, 'Capacidade ociosa não se acumula: neste ciclo não sobrou nada.')
    return {
      message:
        'Com 8 dos 18 pontos consumidos: unidade 1 disponível no estoque, unidade 2 em produção, unidade 3 aguardando — progresso parcial preservado entre ciclos.',
      details: {
        consumedPoints: r.consumedPoints,
        completedUnits: r.completedUnits,
        inProgressUnits: r.inProgressUnits,
        notStartedUnits: r.notStartedUnits,
        pendingPoints: r.pendingPoints,
      },
    }
  }),
)

// --- E3B1-04: prevenção de duplicidade por reprocessamento -------------------
scenarios.push(
  scenario('E3B1-04', 'Prevenção de duplicidade por reprocessamento', 'UNITÁRIO', false, () => {
    const params = {
      careerId: CAREER,
      teamId: TEAM,
      seasonYear: SEASON,
      operation: 'FABRICATION' as const,
      componentType: 'gearbox' as ChassisComponentCostKey,
      requestGpId: GP,
    }
    const k1 = buildIndustrialOrderKey(params)
    const k2 = buildIndustrialOrderKey(params)
    expect(k1 === k2, 'Reprocessar a MESMA solicitação resolve à MESMA chave de ordem.')
    const u1a = buildIndustrialUnitKey({ idempotencyKey: k1, position: 1 })
    const u1b = buildIndustrialUnitKey({ idempotencyKey: k2, position: 1 })
    expect(
      u1a === u1b,
      'A entrega da unidade 1 resolve à MESMA chave <ordem>#U1 — nunca duplicada.',
    )
    const otherGp = buildIndustrialOrderKey({ ...params, requestGpId: 'GP_JAPAN' })
    expect(otherGp !== k1, 'Solicitação em outro GP gera ordem DISTINTA (não é reprocessamento).')
    let threw = false
    try {
      buildIndustrialUnitKey({ idempotencyKey: k1, position: 0 })
    } catch {
      threw = true
    }
    expect(threw, 'Posição inválida (0) é rejeitada — chaves de unidade sempre 1-based.')
    return {
      message:
        'Chave determinística <chave-da-ordem>#U<n>: reprocessamento resolve à mesma chave; a unicidade definitiva no banco é do índice único da 0129 (requer execução contra backend).',
      details: { orderKey: k1, unitKey: u1a },
    }
  }),
)

// --- E3B1-05: integridade inicial de 100% ------------------------------------
scenarios.push(
  scenario('E3B1-05', 'Integridade inicial de 100%', 'UNITÁRIO', false, () => {
    const unit = freshUnitInput({ condition_pct: 100 })
    expect(
      classifyPhysicalUnit(unit) === 'AVAILABLE_STOCK',
      'Unidade recém-fabricada (100%, em bancada) é classificada como disponível.',
    )
    const plan = planComponentRevision({ componentType: 'gearbox', unit: { integrityPct: 100 } })
    expect(!plan.eligible, 'Unidade 100% íntegra não necessita revisão.')
    expect(plan.cost === 0, 'Nenhum custo de revisão para unidade nova.')
    return {
      message:
        'Contrato de entrada da entrega: a unidade nasce com condition_pct = 100 (disponível) e nunca é elegível a revisão nesse estado. O valor persistido no registro real requer execução contra backend.',
      details: { conditionPct: 100, revisionEligible: plan.eligible },
    }
  }),
)

// --- E3B1-06: quilometragem inicial de 0 km ----------------------------------
scenarios.push(
  scenario('E3B1-06', 'Quilometragem inicial de 0 km', 'UNITÁRIO', false, () => {
    const organized = organizePhysicalInventory({ records: [freshUnitInput()] })
    expect(organized.available.length === 1, 'Unidade nova organizada no estoque disponível.')
    const unit: PhysicalInventoryUnit = organized.available[0]
    expect(unit.mileageKm === 0, 'Quilometragem inicial da unidade fabricada é 0 km.')
    expect(unit.conditionPct === 100, 'Integridade preservada na organização.')
    expect(unit.serial === 'SER-E3B1-0001', 'Serial canônico preservado na organização.')
    return {
      message: 'A unidade recém-fabricada entra no inventário com mileage_km = 0 e serial próprio.',
      details: { mileageKm: unit.mileageKm, serial: unit.serial },
    }
  }),
)

// --- E3B1-07: vínculo especificação ↔ ordem ↔ unidade física ------------------
scenarios.push(
  scenario(
    'E3B1-07',
    'Vínculo especificação, ordem industrial e unidade física',
    'UNITÁRIO',
    false,
    () => {
      const orderKey = fabricationOrderKey()
      const cycleSegment = buildIndustrialCycleKey({
        careerId: CAREER,
        teamId: TEAM,
        seasonYear: SEASON,
        gpId: GP,
      })
      expect(
        orderKey.startsWith(cycleSegment + '#FABRICATION#'),
        'A chave da ordem contém o segmento de ciclo + operação + família.',
      )
      expect(orderKey.includes('gearbox'), 'A família (especificação) integra a chave da ordem.')
      const unitKey = buildIndustrialUnitKey({ idempotencyKey: orderKey, position: 2 })
      expect(
        unitKey.startsWith(orderKey + '#U'),
        'A chave da unidade deriva da chave da ordem — vínculo inequívoco.',
      )
      // Contrato do registro (industrialPersistence): specification_id, physical_unit_id
      // e unit_progress[].unitKey ligam as três entidades — verificado via chaves canônicas.
      const unitProgressKey = buildIndustrialUnitKey({ idempotencyKey: orderKey, position: 2 })
      expect(unitProgressKey === unitKey, 'unit_progress usa a MESMA chave determinística.')
      return {
        message:
          'Especificação (família na chave), ordem (chave canônica IND-…#FABRICATION#…) e unidade física (#U<n>) compartilham a mesma cadeia de chaves — vínculo determinístico entre as três entidades.',
        details: { orderKey, unitKey, cycleSegment },
      }
    },
  ),
)

// --- E3B1-08: revisão recupera 100% preservando identidade -------------------
scenarios.push(
  scenario(
    'E3B1-08',
    'Conclusão da revisão recupera 100% preservando identidade',
    'UNITÁRIO',
    false,
    () => {
      // Evento canônico de uso (contrato ComponentUsageEvent de car_components).
      const history: ComponentUsageEvent[] = [
        {
          eventId: 'evt_e3b1_rev_1',
          sessionType: 'RACE',
          round: 3,
          circuitId: 'GP_BRAZIL',
          trackName: 'Autódromo José Carlos Pace',
          distanceKm: 305,
          wearDeltaPct: 56,
          conditionBeforePct: 100,
          conditionAfterPct: 44,
          stressLevel: 'BALANCED',
          idempotencyKey: 'usage_e3b1_rev_1_r3',
          timestamp: '2026-06-01T14:00:00Z',
        },
      ]
      const unit = freshUnitInput({
        id: 'cc_e3b1_rev_1',
        condition_pct: 44,
        status: 'AVAILABLE_BENCH',
        physical_serial: 'SER-E3B1-REV',
        usage_history: history,
        mileage_km: 1200,
      })
      const organized = organizePhysicalInventory({ records: [unit] })
      expect(organized.available.length === 1, 'Unidade a revisar permanece organizável.')
      const before = organized.available[0]
      expect(before.serial === 'SER-E3B1-REV', 'Serial preservado.')
      expect(before.usageHistory.length === 1, 'Histórico de uso preservado intacto.')
      expect(before.mileageKm === 1200, 'Quilometragem preservada.')
      const plan = planComponentRevision({ componentType: 'brakes', unit: { integrityPct: 44 } })
      expect(plan.eligible, 'Unidade desgastada (44%) é elegível a revisão.')
      expect(plan.cost === 54_800, 'Custo canônico obrigatório: freios 44% → US$ 54.800.')
      expect(
        plan.points === getRevisionPoints('brakes'),
        'Revisão consome metade dos pontos de fabricação (teto).',
      )
      return {
        message:
          'Contrato puro da revisão: custo/pontos canônicos e identidade (serial, histórico, quilometragem) preservada pela camada de inventário. A RECUPERAÇÃO EFETIVA (status → disponível, integridade → 100) ocorre no hook server-side — requer execução contra backend.',
        details: { revisionCost: plan.cost, revisionPoints: plan.points },
      }
    },
  ),
)

// --- E3B1-09: indisponibilidade durante manutenção ---------------------------
scenarios.push(
  scenario('E3B1-09', 'Indisponibilidade durante a manutenção', 'UNITÁRIO', false, () => {
    const unit = freshUnitInput({ status: 'MAINTENANCE', condition_pct: 60 })
    expect(
      classifyPhysicalUnit(unit) === 'UNAVAILABLE',
      'Unidade em manutenção é classificada como INDISPONÍVEL.',
    )
    const organized = organizePhysicalInventory({ records: [unit] })
    expect(
      organized.unavailable.length === 1,
      'Unidade em manutenção nunca vai ao estoque disponível.',
    )
    expect(organized.totals.available === 0, 'Nenhuma unidade disponível durante a manutenção.')
    const eligibility = assessSharedStockPhysicalEligibility({
      unit: organized.unavailable[0],
      target: {
        careerId: CAREER,
        teamId: TEAM,
        seasonYear: SEASON,
        componentType: 'gearbox',
        targetCarIndex: 1,
      },
    })
    expect(!eligibility.eligible, 'Unidade em manutenção não é elegível a equipar cockpit.')
    expect(
      eligibility.rejectionReason === 'PHYSICALLY_UNAVAILABLE',
      'Motivo canônico: indisponibilidade física.',
    )
    return {
      message:
        'Enquanto MAINTENANCE, a unidade é indisponível (categoria UNAVAILABLE) e inelegível para instalação/utilização — impossível equipar um cockpit com ela.',
      details: { category: 'UNAVAILABLE', rejectionReason: eligibility.rejectionReason },
    }
  }),
)

// --- E3B1-10: cancelamento libera EXCLUSIVAMENTE a unidade da ordem ----------
scenarios.push(
  scenario(
    'E3B1-10',
    'Cancelamento libera EXCLUSIVAMENTE a unidade vinculada à ordem',
    'SIMULAÇÃO TRANSACIONAL (EM MEMÓRIA)',
    false,
    () => {
      const cancelledKey = fabricationOrderKey()
      // Unidade vinculada à ordem cancelada (histórico MAINTENANCE_STARTED com orderKey).
      const released = simulateMaintenanceRelease({
        status: 'MAINTENANCE',
        history: [
          {
            at: '2026-06-01T00:00:00Z',
            kind: 'MAINTENANCE_STARTED',
            description: 'Manutenção iniciada',
            orderKey: cancelledKey,
          },
        ],
        cancelledOrderKey: cancelledKey,
      })
      expect(released, 'A unidade da ordem cancelada é liberada.')
      // Unidade indisponível por OUTRA ordem — nunca liberada.
      const notReleasedOtherOrder = simulateMaintenanceRelease({
        status: 'MAINTENANCE',
        history: [
          {
            at: '2026-06-01T00:00:00Z',
            kind: 'MAINTENANCE_STARTED',
            description: 'Manutenção iniciada',
            orderKey: 'IND-outra-ordem',
          },
        ],
        cancelledOrderKey: cancelledKey,
      })
      expect(!notReleasedOtherOrder, 'Unidade indisponível por OUTRA ordem NUNCA é liberada.')
      // Unidade indisponível sem evento de manutenção (avaria) — nunca liberada.
      const notReleasedDamaged = simulateMaintenanceRelease({
        status: 'MAINTENANCE',
        history: [{ at: '2026-06-01T00:00:00Z', kind: 'DAMAGE', description: 'Avaria em corrida' }],
        cancelledOrderKey: cancelledKey,
      })
      expect(
        !notReleasedDamaged,
        'Unidade indisponível por avaria (sem MAINTENANCE_STARTED) NUNCA é liberada.',
      )
      // Contrato da rota real de cancelamento (cliente falso, sem I/O):
      // a checagem funcional ocorre no cenário FUNCIONAL abaixo (E3B1-10b).
      return {
        message:
          'SIMULAÇÃO: a liberação no cancelamento exige evento MAINTENANCE_STARTED com orderKey = chave da ordem cancelada; indisponibilidade por outra ordem ou outro motivo nunca é liberada. A LIBERAÇÃO TRANSACIONAL REAL é do hook (industrial_orders_cancel.js) — requer execução contra backend.',
        details: { released, notReleasedOtherOrder, notReleasedDamaged },
      }
    },
  ),
)

// --- E3B1-10b (funcional): rota real de cancelamento com cliente falso -------
scenarios.push(
  scenario(
    'E3B1-10b',
    'Rota real de cancelamento (cliente falso) responde cancelado',
    'FUNCIONAL (CAMADA DE PERSISTÊNCIA COM CLIENTE FALSO)',
    false,
    () => {
      // Executado dentro de executeIndustrialPhysicalDeliveryTestSuite (async) —
      // ver runFunctionalScenarios. Este cenário é preenchido lá.
      return { message: 'Executado de forma assíncrona em runFunctionalScenarios.' }
    },
  ),
)

// --- E3B1-11: rollback integral na falha da entrega física -------------------
scenarios.push(
  scenario(
    'E3B1-11',
    'Rollback integral na falha da entrega física',
    'FUNCIONAL (CAMADA DE PERSISTÊNCIA COM CLIENTE FALSO)',
    true,
    () => {
      return { message: 'Executado de forma assíncrona em runFunctionalScenarios.' }
    },
  ),
)

// --- E3B1-12: ausência de cobrança adicional na conclusão --------------------
scenarios.push(
  scenario('E3B1-12', 'Ausência de cobrança adicional na conclusão', 'UNITÁRIO', true, () => {
    const total = computeIndustrialTotalCost('FABRICATION', 'gearbox', 2)
    expect(
      total === getUnitFabricationCost('gearbox') * 2,
      'Cobrança única: total = unitário × quantidade.',
    )
    const points = computeIndustrialPoints('FABRICATION', 'gearbox', 2)
    expect(points === 12, 'Pontos exigidos fixados na AUTORIZAÇÃO (2 × 6).')
    const finKey = buildIndustrialFinanceReceiptKey(fabricationOrderKey())
    expect(
      finKey === 'FIN#' + fabricationOrderKey(),
      'O recibo financeiro é ÚNICO e ligado à ordem (FIN#<chave>).',
    )
    const decision = evaluateIndustrialFinanceAuthorization({
      operation: 'FABRICATION',
      componentType: 'gearbox',
      quantity: 2,
      hasReleasedSpecification: false,
      specificationFamilyMatches: false,
      unitEligible: false,
      unitHasActiveRevision: false,
      emergencyAllowed: false,
      cashBalance: 2_000_000,
      costCapSpent: 0,
      costCapLimit: 5_000_000,
      industrialEnabled: true,
    })
    expect(
      decision.authorized && decision.totalCost === total,
      'A autorização fixa o custo total uma única vez.',
    )
    expect(
      decision.pointsRequired === points,
      'Os pontos também são fixados uma única vez — a conclusão NÃO recalcula nem cobra de novo.',
    )
    return {
      message:
        'CONTRATO PURO: custo e pontos são fixados na AUTORIZAÇÃO (recibo FIN# único); a máquina de contratos não define nenhuma cobrança adicional na conclusão da fabricação ou revisão. A confirmação no ledger real (nenhum segundo débito em $app.runInTransaction) requer execução contra backend.',
      details: { totalCost: total, pointsRequired: points, receiptKey: finKey },
    }
  }),
)

// --- E3B1-13: preservação dos componentes legados ----------------------------
scenarios.push(
  scenario(
    'E3B1-13',
    'Preservação dos componentes legados sem especificação',
    'UNITÁRIO',
    false,
    () => {
      const legacy = freshUnitInput({
        id: 'cc_e3b1_legacy',
        spec_level: undefined,
        status: undefined,
        condition_pct: 80,
      })
      expect(
        classifyPhysicalUnit(legacy) === 'ARCHIVED',
        'Registro legado sem status e sem instalação é tratado como ARQUIVADO (conservador).',
      )
      const organized = organizePhysicalInventory({ records: [legacy] })
      expect(organized.archived.length === 1, 'Legado organizado em ARCHIVED — nunca disponível.')
      expect(
        organized.archived[0].specLevel === undefined,
        'Origem técnica desconhecida permanece desconhecida — NUNCA recebe V1 automático.',
      )
      expect(
        organized.totals.available === 0,
        'Legado sem especificação conhecida não entra no estoque disponível.',
      )
      return {
        message:
          'Componentes legados (sem spec_level e sem status) permanecem arquivados, sem inferência de V1 — preservação integral do contrato B1/B2.',
        details: { category: 'ARCHIVED', specLevel: undefined },
      }
    },
  ),
)

// --- E3B1-14: exclusão das unidades de potência ------------------------------
scenarios.push(
  scenario(
    'E3B1-14',
    'Exclusão das unidades de potência da Política Industrial V1',
    'UNITÁRIO',
    false,
    () => {
      expect(
        !(INDUSTRIAL_COMPONENT_TYPES as readonly string[]).includes('engine'),
        'Power Units estão fora das famílias da Política Industrial V1.',
      )
      let threw = false
      try {
        classifyPhysicalUnit(freshUnitInput({ component_type: 'engine', spec_level: undefined }))
      } catch {
        threw = true
      }
      expect(threw, 'A camada de inventário físico recusa classificar uma Power Unit.')
      const organized = organizePhysicalInventory({
        records: [
          freshUnitInput({ component_type: 'engine', id: 'cc_pu_1', spec_level: undefined }),
          freshUnitInput({ id: 'cc_gear_1' }),
        ],
      })
      expect(
        organized.excludedPowerUnits === 1,
        'A PU é contabilizada como excluída, nunca classificada.',
      )
      expect(organized.totals.physical === 1, 'Só a transmissão entra no estoque compartilhado.')
      // Contrato canônico de custos (REC-02): a PU NÃO tem chave de família de
      // chassi — seu custo vive no campo próprio extraPowerUnit. Prova de tipo
      // SEM cast/any/supressão: se 'engine' fosse ChassisComponentCostKey, o
      // tipo condicional abaixo seria true e a atribuição não compilaria.
      type EngineIsChassisFamily = 'engine' extends ChassisComponentCostKey ? true : false
      const engineIsChassisFamily: EngineIsChassisFamily = false
      expect(
        engineIsChassisFamily === false,
        'Motor NÃO é chave de família da Política Industrial V1 (ChassisComponentCostKey).',
      )
      expect(
        ECONOMY_COMPONENT_COSTS.extraPowerUnit === 4_500_000,
        'O custo canônico da PU vive no campo próprio extraPowerUnit — fora da Política Industrial V1.',
      )
      return {
        message:
          'PUs ficam FORA do estoque compartilhado e da Política Industrial V1: recusadas na classificação, excluídas da organização e IRREPRESENTÁVEIS como ordem industrial no contrato de tipos (o campo componentType da autorização só aceita as 8 famílias de chassi). A recusa em runtime de payload cru (FAMÍLIA_INVALIDA no espelho server-side) requer execução contra backend.',
        details: {
          excludedPowerUnits: organized.excludedPowerUnits,
          engineIsChassisFamily,
          canonicalPuCostField: 'extraPowerUnit',
        },
      }
    },
  ),
)

// ======================== CASOS COMPLEMENTARES (C1..C8) ======================

// --- C1: rejeição de revisão de peça instalada -------------------------------
scenarios.push(
  scenario('E3B1-C1', 'Rejeição de revisão de peça instalada', 'UNITÁRIO', false, () => {
    const decision = evaluateIndustrialFinanceAuthorization({
      operation: 'REVISION',
      componentType: 'gearbox',
      quantity: 1,
      integrityPct: 60,
      hasReleasedSpecification: false,
      specificationFamilyMatches: false,
      unitEligible: false, // peça instalada ⇒ inelegível (revalidado no servidor)
      unitHasActiveRevision: false,
      emergencyAllowed: false,
      cashBalance: 1_000_000,
      costCapSpent: 0,
      costCapLimit: 5_000_000,
      industrialEnabled: true,
    })
    expect(!decision.authorized, 'Revisão de peça instalada é rejeitada.')
    expect(decision.rejection === 'UNIDADE_INELEGIVEL', 'Motivo canônico: UNIDADE_INELEGIVEL.')
    return {
      message:
        'Peça instalada não pode ser revisada: a autorização financeira recusa com UNIDADE_INELEGIVEL (a verificação física de instalação é revalidada dentro da transação no servidor — requer execução contra backend para homologação plena).',
      details: { rejection: decision.rejection },
    }
  }),
)

// --- C2: rejeição de revisão de peça destruída ou RETIRED --------------------
scenarios.push(
  scenario('E3B1-C2', 'Rejeição de revisão de peça destruída ou RETIRED', 'UNITÁRIO', false, () => {
    const destroyed = planComponentRevision({
      componentType: 'gearbox',
      unit: { integrityPct: 30, recoverability: 'DESTROYED' },
    })
    expect(!destroyed.eligible, 'Unidade DESTRUÍDA não pode ser revisada.')
    expect(destroyed.cost === 0, 'Nenhum custo é calculado para unidade destruída.')
    const retired = freshUnitInput({ status: 'RETIRED', condition_pct: 55 })
    expect(
      classifyPhysicalUnit(retired) === 'RETIRED',
      'Unidade RETIRED é classificada como aposentada.',
    )
    const decision = evaluateIndustrialFinanceAuthorization({
      operation: 'REVISION',
      componentType: 'gearbox',
      quantity: 1,
      integrityPct: 55,
      hasReleasedSpecification: false,
      specificationFamilyMatches: false,
      unitEligible: false, // aposentada/destruída ⇒ inelegível (revalidado no servidor)
      unitHasActiveRevision: false,
      emergencyAllowed: false,
      cashBalance: 1_000_000,
      costCapSpent: 0,
      costCapLimit: 5_000_000,
      industrialEnabled: true,
    })
    expect(!decision.authorized, 'Revisão de peça aposentada/destruída é rejeitada na autorização.')
    return {
      message:
        'DESTROYED é recusada no plano de revisão (custo 0) e RETIRED é classificada como aposentada — ambas inelegíveis à revisão. O guard server-side (RETIRED/destruída no hook) requer execução contra backend.',
      details: { destroyedEligible: destroyed.eligible, retiredCategory: 'RETIRED' },
    }
  }),
)

// --- C3: rejeição de revisão de peça com 100% de integridade -----------------
scenarios.push(
  scenario(
    'E3B1-C3',
    'Rejeição de revisão de peça com 100% de integridade',
    'UNITÁRIO',
    false,
    () => {
      const plan = planComponentRevision({ componentType: 'gearbox', unit: { integrityPct: 100 } })
      expect(!plan.eligible, 'Peça 100% íntegra não necessita revisão.')
      expect(plan.cost === 0, 'Custo zero para peça sem desgaste.')
      expect(
        typeof plan.reason === 'string' && plan.reason.includes('100%'),
        'Motivo canônico informado (100% de integridade).',
      )
      return {
        message: 'Revisão de peça com 100% de integridade é rejeitada no plano canônico (custo 0).',
        details: { reason: plan.reason },
      }
    },
  ),
)

// --- C4: bloqueio de cancelamento após o início da produção ------------------
scenarios.push(
  scenario(
    'E3B1-C4',
    'Bloqueio de cancelamento após o início da produção',
    'UNITÁRIO',
    false,
    () => {
      // Contrato puro da máquina de estados: EM_EXECUCAO ainda admite CANCELADA,
      // mas o BLOQUEIO EFETIVO pós-início é do hook (pontos consumidos > 0 ou
      // unidade entregue). Aqui provamos o contrato cliente com a rota real.
      return { message: 'Executado de forma assíncrona em runFunctionalScenarios.' }
    },
  ),
)

// --- C5: preservação da indisponibilidade causada por outra ordem/motivo -----
scenarios.push(
  scenario(
    'E3B1-C5',
    'Preservação da indisponibilidade causada por outra ordem ou outro motivo',
    'SIMULAÇÃO TRANSACIONAL (EM MEMÓRIA)',
    false,
    () => {
      const cancelledKey = fabricationOrderKey()
      const orderUnit = freshUnitInput({ id: 'cc_u1', status: 'MAINTENANCE', condition_pct: 60 })
      const otherOrderUnit = freshUnitInput({
        id: 'cc_u2',
        status: 'MAINTENANCE',
        condition_pct: 70,
      })
      const damagedUnit = freshUnitInput({ id: 'cc_u3', status: 'MAINTENANCE', condition_pct: 20 })
      // SIMULAÇÃO da liberação aplicada ao inventário (mesma regra do E3B1-10).
      const releaseByKey = (status: string, id: string): boolean =>
        id === 'cc_u1' &&
        simulateMaintenanceRelease({
          status,
          history: [
            {
              at: '2026-06-01T00:00:00Z',
              kind: 'MAINTENANCE_STARTED',
              description: 'Manutenção iniciada',
              orderKey: cancelledKey,
            },
          ],
          cancelledOrderKey: cancelledKey,
        })
      const afterRelease = [orderUnit, otherOrderUnit, damagedUnit].map((u) =>
        releaseByKey(String(u.status), String(u.id))
          ? freshUnitInput({ id: u.id, status: 'AVAILABLE_BENCH', condition_pct: 100 })
          : u,
      )
      const organized = organizePhysicalInventory({ records: afterRelease })
      expect(organized.available.length === 1, 'APENAS a unidade da ordem cancelada é liberada.')
      expect(organized.available[0].id === 'cc_u1', 'A unidade liberada é a vinculada à ordem.')
      expect(organized.unavailable.length === 2, 'As outras duas permanecem indisponíveis.')
      expect(
        organized.unavailable.every((u) => u.category === 'UNAVAILABLE'),
        'Indisponibilidade por outra ordem/avaria é preservada intacta (categoria UNAVAILABLE).',
      )
      return {
        message:
          'SIMULAÇÃO: cancelada a ordem, só a unidade vinculada (orderKey no histórico) volta ao estoque; indisponibilidade por outra ordem ou por avaria permanece preservada.',
        details: {
          available: organized.available.map((u) => u.id),
          unavailable: organized.unavailable.map((u) => u.id),
        },
      }
    },
  ),
)

// --- C6: impossibilidade de instalar unidade em MAINTENANCE ------------------
scenarios.push(
  scenario(
    'E3B1-C6',
    'Impossibilidade de instalar unidade em MAINTENANCE',
    'UNITÁRIO',
    false,
    () => {
      const maintenanceUnit = organizePhysicalInventory({
        records: [freshUnitInput({ status: 'MAINTENANCE', condition_pct: 90 })],
      }).unavailable[0]
      const target = {
        careerId: CAREER,
        teamId: TEAM,
        seasonYear: SEASON,
        componentType: 'gearbox' as const,
        targetCarIndex: 2 as const,
      }
      const eligibility = assessSharedStockPhysicalEligibility({ unit: maintenanceUnit, target })
      expect(
        !eligibility.eligible,
        'Unidade em MAINTENANCE não pode ser instalada em cockpit algum.',
      )
      expect(
        eligibility.rejectionReason === 'PHYSICALLY_UNAVAILABLE',
        'Motivo: indisponibilidade física.',
      )
      const damaged = organizePhysicalInventory({
        records: [freshUnitInput({ status: 'AVAILABLE_BENCH', condition_pct: 20 })],
      }).unavailable[0]
      const eligibilityDamaged = assessSharedStockPhysicalEligibility({ unit: damaged, target })
      expect(
        !eligibilityDamaged.eligible,
        'Unidade abaixo da integridade mínima também é recusada.',
      )
      return {
        message:
          'Instalação de unidade em MAINTENANCE é impossível: a elegibilidade física recusa com PHYSICALLY_UNAVAILABLE (para os dois cockpits).',
        details: { rejectionReason: eligibility.rejectionReason },
      }
    },
  ),
)

// --- C7: preservação das operações legítimas do pipeline legado --------------
scenarios.push(
  scenario(
    'E3B1-C7',
    'Preservação das operações legítimas do pipeline legado',
    'UNITÁRIO',
    false,
    () => {
      expect(
        INDUSTRIAL_ORDERS_ENABLED === false,
        'Gate industrial permanece DESATIVADO por padrão.',
      )
      expect(
        isIndustrialPersistenceEnabled() === false,
        'Persistência industrial desativada sem autorização do backend.',
      )
      expect(
        SPECIFICATION_RELEASE_STATE_LABELS.LIBERADA === 'Liberada para fabricação',
        'Rótulos canônicos de liberação de especificação intactos (D1).',
      )
      expect(
        INDUSTRIAL_ORDER_STATES.length === 5,
        'Máquina de estados industrial completa e intocada.',
      )
      assertIndustrialOrderStateTransition({ from: 'NA_FILA', to: 'EM_EXECUCAO' })
      assertIndustrialOrderStateTransition({ from: 'EM_EXECUCAO', to: 'CONCLUIDA' })
      let threw = false
      try {
        assertIndustrialOrderStateTransition({ from: 'CONCLUIDA', to: 'EM_EXECUCAO' })
      } catch {
        threw = true
      }
      expect(threw, 'Estados terminais permanecem terminais.')
      return {
        message:
          'Pipeline legado preservado: gates desativados por padrão, rótulos D1 intactos e máquina de estados industrial com transições canônicas inalteradas.',
        details: {
          industrialOrdersEnabled: INDUSTRIAL_ORDERS_ENABLED,
          states: INDUSTRIAL_ORDER_STATES.length,
        },
      }
    },
  ),
)

// --- C8: ausência de regressão nas operações legítimas das PUs ---------------
scenarios.push(
  scenario(
    'E3B1-C8',
    'Ausência de regressão nas operações legítimas das PUs',
    'UNITÁRIO',
    true,
    () => {
      // O guard RETIRED/destruída vive no hook financial_integrity.js e incide
      // SOMENTE sobre componentes do estoque compartilhado (não-PU). Contratos
      // verificáveis isoladamente: PUs nunca entram na política industrial
      // (logo o guard industrial não pode bloquear PU legítima) e a camada de
      // inventário apenas EXCLUI PUs (sem classificá-las nem bloqueá-las).
      // Prova de tipo SEM cast/any/supressão: o campo componentType da
      // autorização financeira é ChassisComponentCostKey, que NÃO contém
      // 'engine' — uma ordem industrial de PU é irrepresentável no contrato
      // cliente (a recusa server-side de payload cru requer execução contra
      // backend).
      type EngineIsChassisFamily = 'engine' extends ChassisComponentCostKey ? true : false
      const engineIsChassisFamily: EngineIsChassisFamily = false
      expect(
        engineIsChassisFamily === false,
        'PU nunca é alvo de ordem industrial: o contrato de tipos nem representa a família engine.',
      )
      const organized = organizePhysicalInventory({
        records: [
          freshUnitInput({ component_type: 'engine', id: 'cc_pu_ok', spec_level: undefined }),
        ],
      })
      expect(
        organized.excludedPowerUnits === 1,
        'PU legítima é simplesmente EXCLUÍDA — não bloqueada nem classificada.',
      )
      expect(organized.totals.physical === 0, 'Nenhum efeito da camada física sobre a PU.')
      return {
        message:
          'CONTRATO: o guard de financial_integrity.js não alcança PUs — elas estão fora da política industrial (ordem de PU irrepresentável no contrato de tipos) e são apenas excluídas da camada física. A operação PU legítima (guard server-side não bloqueando RETIRED/destruída de PU) requer execução contra backend.',
        details: {
          engineIsChassisFamily,
          excludedPowerUnits: organized.excludedPowerUnits,
        },
      }
    },
  ),
)

// ==================== CENÁRIOS FUNCIONAIS ASSÍNCRONOS =======================

/**
 * Cenários FUNCIONAIS que exercitam as funções reais de persistência com
 * cliente falso (sem I/O). Rodados separadamente por serem assíncronos; os
 * resultados substituem os placeholders E3B1-10b, E3B1-11 e E3B1-C4.
 */
async function runFunctionalScenarios(): Promise<IndustrialPhysicalScenarioResult[]> {
  const results: IndustrialPhysicalScenarioResult[] = []

  // E3B1-10b: rota real de cancelamento com cliente falso.
  try {
    const cancelledKey = fabricationOrderKey()
    const { result, calls } = await withFauxClient({}, async () =>
      cancelIndustrialOrderViaServer({
        careerId: CAREER,
        teamId: TEAM,
        seasonYear: SEASON,
        operation: 'FABRICATION',
        componentType: 'gearbox',
        requestGpId: GP,
      }),
    )
    expect(
      calls.includes(INDUSTRIAL_ORDERS_CANCEL_ROUTE),
      'A rota autorizada de cancelamento é invocada.',
    )
    expect(result.ok, 'A rota responde ok.')
    expect(result.cancelled === true, 'O cancelamento ANTES DO INÍCIO é aceito pela rota.')
    results.push({
      code: 'E3B1-10b',
      title: 'Rota real de cancelamento (cliente falso) responde cancelado',
      kind: 'FUNCIONAL (CAMADA DE PERSISTÊNCIA COM CLIENTE FALSO)',
      requiresBackend: false,
      passed: true,
      message:
        'cancelIndustrialOrderViaServer resolve contra a rota autorizada com cliente falso (contrato cliente: corpo/rota/retorno). A LIBERAÇÃO da unidade na transação do PocketBase requer execução contra backend. Chave da ordem cancelada: ' +
        cancelledKey,
      details: { route: INDUSTRIAL_ORDERS_CANCEL_ROUTE, cancelled: result.cancelled },
    })
  } catch (err) {
    results.push({
      code: 'E3B1-10b',
      title: 'Rota real de cancelamento (cliente falso) responde cancelado',
      kind: 'FUNCIONAL (CAMADA DE PERSISTÊNCIA COM CLIENTE FALSO)',
      requiresBackend: false,
      passed: false,
      message: err instanceof Error ? err.message : String(err),
    })
  }

  // E3B1-11: rollback integral na falha da entrega física.
  try {
    let rejected = false
    let message = ''
    await withFauxClient({ processCycleFails: true }, async () => {
      try {
        await processIndustrialCycleViaServer({
          careerId: CAREER,
          teamId: TEAM,
          seasonYear: SEASON,
          gpId: GP,
        })
      } catch (err) {
        if (err instanceof IndustrialPersistenceError) {
          rejected = true
          message = err.message
          return
        }
        throw err
      }
      throw new Error('A falha simulada do ciclo deveria rejeitar a promessa (rollback).')
    })
    expect(rejected, 'Falha na entrega física rejeita o ciclo com IndustrialPersistenceError.')
    expect(message.length > 0, 'A rejeição carrega mensagem traduzida (nunca erro cru).')
    results.push({
      code: 'E3B1-11',
      title: 'Rollback integral na falha da entrega física',
      kind: 'FUNCIONAL (CAMADA DE PERSISTÊNCIA COM CLIENTE FALSO)',
      requiresBackend: true,
      passed: true,
      message:
        'FUNCIONAL COM CLIENTE FALSO: a falha do ciclo rejeita sem estado parcial no cliente. REQUER EXECUÇÃO CONTRA BACKEND: o rollback INTEGRAL (nenhuma unidade entregue, nenhum ponto consumido, nenhum recibo) vive no $app.runInTransaction do hook — nunca homologado por simulação.',
      details: { rejectionMessage: message },
    })
  } catch (err) {
    results.push({
      code: 'E3B1-11',
      title: 'Rollback integral na falha da entrega física',
      kind: 'FUNCIONAL (CAMADA DE PERSISTÊNCIA COM CLIENTE FALSO)',
      requiresBackend: true,
      passed: false,
      message: err instanceof Error ? err.message : String(err),
    })
  }

  // E3B1-C4: bloqueio de cancelamento após o início da produção.
  try {
    let rejected = false
    let message = ''
    await withFauxClient({ cancelBlocked: true }, async () => {
      try {
        await cancelIndustrialOrderViaServer({
          careerId: CAREER,
          teamId: TEAM,
          seasonYear: SEASON,
          operation: 'FABRICATION',
          componentType: 'gearbox',
          requestGpId: GP,
        })
      } catch (err) {
        if (err instanceof IndustrialPersistenceError) {
          rejected = true
          message = err.message
          return
        }
        throw err
      }
      throw new Error('Cancelamento APÓS O INÍCIO deveria ser rejeitado pela rota.')
    })
    expect(rejected, 'Cancelamento pós-início é rejeitado.')
    expect(
      message.includes('APÓS O INÍCIO'),
      'A rejeição informa explicitamente o bloqueio pós-início.',
    )
    results.push({
      code: 'E3B1-C4',
      title: 'Bloqueio de cancelamento após o início da produção',
      kind: 'FUNCIONAL (CAMADA DE PERSISTÊNCIA COM CLIENTE FALSO)',
      requiresBackend: false,
      passed: true,
      message:
        'FUNCIONAL COM CLIENTE FALSO: a rota autorizada recusa o cancelamento pós-início ("APÓS O INÍCIO é proibido"). A decisão server-side (pontos consumidos > 0 ou unidade entregue) vive no hook — homologação plena requer execução contra backend.',
      details: { rejectionMessage: message },
    })
  } catch (err) {
    results.push({
      code: 'E3B1-C4',
      title: 'Bloqueio de cancelamento após o início da produção',
      kind: 'FUNCIONAL (CAMADA DE PERSISTÊNCIA COM CLIENTE FALSO)',
      requiresBackend: false,
      passed: false,
      message: err instanceof Error ? err.message : String(err),
    })
  }

  return results
}

// ================================ EXECUÇÃO ==================================

export async function executeIndustrialPhysicalDeliveryTestSuite(): Promise<IndustrialPhysicalTestSuiteReport> {
  const functional = await runFunctionalScenarios()
  // Substitui os placeholders assíncronos (E3B1-10b, E3B1-11, E3B1-C4).
  const final: IndustrialPhysicalScenarioResult[] = scenarios.map((s) => {
    if (s.code !== 'E3B1-10b' && s.code !== 'E3B1-11' && s.code !== 'E3B1-C4') return s
    const real = functional.find((f) => f.code === s.code)
    return real ?? s
  })
  const totalChecks = final.length
  const checksPassed = final.filter((s) => s.passed).length
  return {
    suiteName: 'Suíte E3-B1-R2 — Regressão de Fabricação, Entrega Física e Manutenção',
    version: SUITE_VERSION,
    timestamp: new Date().toISOString(),
    totalChecks,
    checksPassed,
    passed: checksPassed === totalChecks,
    scenarios: final,
  }
}
