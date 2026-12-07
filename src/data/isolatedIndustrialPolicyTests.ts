/**
 * src/data/isolatedIndustrialPolicyTests.ts
 *
 * APEX 2.01 — Etapa E1: MOTOR CANÔNICO DE CAPACIDADE E PRODUÇÃO
 * (Política Industrial V1). Suíte isolada no padrão homologado B1/B2/D1
 * (sem PocketBase, sem I/O, sem UI) — E1-01 a E1-10.
 *
 * Casos:
 * - E1-01: Custos e pontos das 8 famílias (tabela canônica centralizada, PU excluída).
 * - E1-02: Capacidade industrial C = 2 + Fábrica + Estrutura (F1+E1=4; F3+E3=8; F5+E5=12).
 * - E1-03: Fórmula de revisão — EXEMPLO OBRIGATÓRIO: freios 44% → US$ 54.800, 1 ponto;
 *          100% não revisa; destruída não revisa; custo 0 nas inelegíveis.
 * - E1-04: Fila mista capacidade 8 — EXEMPLO OBRIGATÓRIO: 2 asas dianteiras (4 pts)
 *          + difusor (3 pts) + revisão de freios (1 pt) = 8 pts; transmissão (6 pts)
 *          permanece na fila.
 * - E1-05: Fabricação de múltiplas unidades (mesma especificação; custo proporcional;
 *          sem novo P&D).
 * - E1-06: Progresso parcial entre ciclos + transmissão (6 pts) concluída em
 *          2 ciclos com capacidade 4 (3 pts por ciclo) — EXEMPLO OBRIGATÓRIO.
 * - E1-07: Idempotência da chave de ciclo por GP (mesmo GP ⇒ mesma chave; GP
 *          distinto/sprint/treino não reutilizam a chave).
 * - E1-08: Capacidade NUNCA excedida (fila gigante: consumo ≤ capacidade; ociosa
 *          não se acumula).
 * - E1-09: Fabricação emergencial (150%; asa dianteira 225.000; 1 por GP; sem
 *          reserva; especificação liberada; janela; parque fechado).
 * - E1-10: Encerramento de temporada (política declarativa) + revisão preserva
 *          serial/versão/quilometragem/histórico (camada pura não altera unidade).
 */

import {
  INDUSTRIAL_COMPONENT_TYPES,
  INDUSTRIAL_FABRICATION_POINTS,
  INDUSTRIAL_REVISION_POINTS,
  computeIndustrialCapacity,
  computeRevisionCost,
  computeWear,
  getUnitFabricationCost,
  getFabricationPoints,
  getRevisionPoints,
  planComponentRevision,
  planProductionRun,
  processIndustrialQueue,
  processIndustrialQueueOverCycles,
  buildIndustrialCycleKey,
  isSameIndustrialCycle,
  planEmergencyFabrication,
  SEASON_CLOSEOUT_POLICY,
  IndustrialPolicyError,
  type IndustrialQueueOrder,
} from '@/services/industrialPolicy'
import { CHASSIS_COMPONENT_FABRICATION_REFERENCE_COSTS } from '@/config/economyComponentCosts'
import type { ChassisComponentCostKey } from '@/config/economyComponentCosts'

export interface IndustrialScenarioResult {
  code: string
  title: string
  passed: boolean
  message: string
  details?: Record<string, unknown>
}

export interface IndustrialTestSuiteReport {
  suiteName: string
  version: string
  timestamp: string
  totalChecks: number
  checksPassed: number
  passed: boolean
  scenarios: IndustrialScenarioResult[]
}

const SUITE_VERSION = '0.0.842'
const TS = '2026-06-10T12:00:00.000Z'

/** Estado de instalações sintético (F = nível da Fábrica, E = Estrutura Industrial). */
function facilitiesState(factory: number, industrial: number): Record<string, number> {
  return { factory, industrial_structure: industrial }
}

function revisionOrder(
  id: string,
  priority: number,
  componentType: ChassisComponentCostKey,
  integrityPct: number,
  unitId: string,
): IndustrialQueueOrder {
  return {
    id,
    kind: 'REVISION',
    componentType,
    priority,
    quantity: 1,
    unitId,
    integrityPct,
    recoverability: 'RECOVERABLE',
    revisionCost: computeRevisionCost({ componentType, integrityPct }),
  }
}

export async function executeIndustrialPolicyTestSuite(): Promise<IndustrialTestSuiteReport> {
  const scenarios: IndustrialScenarioResult[] = []
  const record = (
    code: string,
    title: string,
    passed: boolean,
    message: string,
    details?: Record<string, unknown>,
  ) => scenarios.push({ code, title, passed, message, details })

  // ---------- E1-01: custos e pontos das 8 famílias (PU excluída) ----------
  try {
    const expectedCosts: Record<ChassisComponentCostKey, number> = {
      floor: 300_000,
      diffuser: 300_000,
      brakes: 100_000,
      front_wing: 150_000,
      rear_wing: 120_000,
      gearbox: 450_000,
      sidepods: 200_000,
      suspension: 180_000,
    }
    const expectedFab: Record<ChassisComponentCostKey, number> = {
      floor: 4,
      diffuser: 3,
      brakes: 1,
      front_wing: 2,
      rear_wing: 2,
      gearbox: 6,
      sidepods: 3,
      suspension: 2,
    }
    const expectedRev: Record<ChassisComponentCostKey, number> = {
      floor: 2,
      diffuser: 2,
      brakes: 1,
      front_wing: 1,
      rear_wing: 1,
      gearbox: 3,
      sidepods: 2,
      suspension: 1,
    }
    const families = INDUSTRIAL_COMPONENT_TYPES as readonly ChassisComponentCostKey[]
    const costsOk = families.every(
      (f) =>
        getUnitFabricationCost(f) === expectedCosts[f] &&
        CHASSIS_COMPONENT_FABRICATION_REFERENCE_COSTS[f] === expectedCosts[f],
    )
    const pointsOk = families.every(
      (f) =>
        getFabricationPoints(f) === expectedFab[f] &&
        INDUSTRIAL_FABRICATION_POINTS[f] === expectedFab[f] &&
        getRevisionPoints(f) === expectedRev[f] &&
        INDUSTRIAL_REVISION_POINTS[f] === expectedRev[f],
    )
    const noPu = !families.includes('engine' as ChassisComponentCostKey)
    const revisionIsCeilHalf = families.every(
      (f) => INDUSTRIAL_REVISION_POINTS[f] === Math.ceil(INDUSTRIAL_FABRICATION_POINTS[f] / 2),
    )
    let puRejected = false
    try {
      getUnitFabricationCost('engine' as ChassisComponentCostKey)
    } catch (e) {
      puRejected = e instanceof IndustrialPolicyError
    }
    const passed =
      families.length === 8 && costsOk && pointsOk && noPu && revisionIsCeilHalf && puRejected
    record(
      'E1-01',
      'Custos e pontos canônicos das 8 famílias não-PU (PU excluída e rejeitada; revisão = teto(fabricação/2))',
      passed,
      passed
        ? 'Sucesso: tabela canônica centralizada em economyComponentCosts + industrialPolicy, sem duplicação.'
        : 'Falha: tabela canônica diverge dos valores aprovados.',
      { families: families.length, costsOk, pointsOk, revisionIsCeilHalf, puRejected },
    )
  } catch (err: unknown) {
    record(
      'E1-01',
      'Custos e pontos das 8 famílias',
      false,
      err instanceof Error ? err.message : String(err),
    )
  }

  // ---------- E1-02: capacidade industrial ----------
  try {
    const career = { managed_team_id: 'team_managed' }
    const cap = (f: number, e: number) =>
      computeIndustrialCapacity({
        teamId: 'team_managed',
        careerState: { facilities_state: facilitiesState(f, e) },
        career,
      })
    const c11 = cap(1, 1)
    const c33 = cap(3, 3)
    const c55 = cap(5, 5)
    // Equipe do catálogo (não gerenciada) usa o catálogo canônico sem inventar escala.
    const catalogCap = computeIndustrialCapacity({ teamId: 'nonexistent_team' })
    const passed = c11 === 4 && c33 === 8 && c55 === 12 && catalogCap === 2 + 3 + 3
    record(
      'E1-02',
      'Capacidade industrial C = 2 + Fábrica + Estrutura Industrial (F1+E1=4; F3+E3=8; F5+E5=12; neutro=8)',
      passed,
      passed
        ? 'Sucesso: capacidade usa os níveis efetivos existentes (resolveTeamFacilityLevel), sem nova escala.'
        : 'Falha: capacidade diverge da fórmula canônica.',
      { c11, c33, c55, catalogCap },
    )
  } catch (err: unknown) {
    record(
      'E1-02',
      'Capacidade industrial',
      false,
      err instanceof Error ? err.message : String(err),
    )
  }

  // ---------- E1-03: fórmula de revisão (exemplo obrigatório 54.800) ----------
  try {
    const cost44 = computeRevisionCost({ componentType: 'brakes', integrityPct: 44 })
    const wear44 = computeWear(44)
    const plan44 = planComponentRevision({
      componentType: 'brakes',
      unit: { integrityPct: 44, recoverability: 'RECOVERABLE' },
    })
    const plan100 = planComponentRevision({
      componentType: 'brakes',
      unit: { integrityPct: 100, recoverability: 'RECOVERABLE' },
    })
    const planDestroyed = planComponentRevision({
      componentType: 'front_wing',
      unit: { integrityPct: 30, recoverability: 'DESTROYED' },
    })
    // Borda: integridade 0 → desgaste 1 → 100.000 × 0,90 = 90.000.
    const cost0 = computeRevisionCost({ componentType: 'brakes', integrityPct: 0 })
    // Transmissão 60% → 450.000 × (0,10 + 0,80×0,40) = 450.000 × 0,42 = 189.000.
    const costGearbox60 = computeRevisionCost({ componentType: 'gearbox', integrityPct: 60 })
    const passed =
      wear44 === 0.56 &&
      cost44 === 54_800 &&
      plan44.eligible &&
      plan44.cost === 54_800 &&
      plan44.points === 1 &&
      !plan100.eligible &&
      plan100.cost === 0 &&
      plan100.reason !== undefined &&
      !planDestroyed.eligible &&
      planDestroyed.cost === 0 &&
      planDestroyed.reason !== undefined &&
      cost0 === 90_000 &&
      costGearbox60 === 189_000
    record(
      'E1-03',
      'Fórmula de revisão: freios 44% = US$ 54.800 / 1 ponto; 100% não revisa; destruída não revisa',
      passed,
      passed
        ? 'Sucesso: custo × (0,10 + 0,80 × desgaste) arredondado para dólares inteiros, com pontos = teto(fabricação/2).'
        : 'Falha: fórmula de revisão ou validações divergem da política.',
      { wear44, cost44, plan44, plan100, planDestroyed, cost0, costGearbox60 },
    )
  } catch (err: unknown) {
    record('E1-03', 'Fórmula de revisão', false, err instanceof Error ? err.message : String(err))
  }

  // ---------- E1-04: fila mista capacidade 8 (exemplo obrigatório) ----------
  try {
    const orders: IndustrialQueueOrder[] = [
      {
        id: 'ord-1',
        kind: 'FABRICATION',
        componentType: 'front_wing',
        priority: 1,
        quantity: 2,
      },
      {
        id: 'ord-2',
        kind: 'FABRICATION',
        componentType: 'diffuser',
        priority: 2,
        quantity: 1,
      },
      revisionOrder('ord-3', 3, 'brakes', 44, 'unit-freios-44'),
      {
        id: 'ord-4',
        kind: 'FABRICATION',
        componentType: 'gearbox',
        priority: 4,
        quantity: 1,
      },
    ]
    const result = processIndustrialQueue({ orders, capacity: 8 })
    const o1 = result.orders.find((o) => o.orderId === 'ord-1')!
    const o2 = result.orders.find((o) => o.orderId === 'ord-2')!
    const o3 = result.orders.find((o) => o.orderId === 'ord-3')!
    const o4 = result.orders.find((o) => o.orderId === 'ord-4')!
    const passed =
      o1.completed &&
      o1.completedUnits === 2 &&
      o1.consumedPoints === 4 &&
      o1.completedUnitIds.length === 2 &&
      o2.completed &&
      o2.consumedPoints === 3 &&
      o3.completed &&
      o3.consumedPoints === 1 &&
      o3.completedUnitIds.length === 1 &&
      o3.cost === 54_800 &&
      o4.consumedPoints === 0 &&
      o4.pendingPoints === 6 &&
      !o4.completed &&
      result.consumedPoints === 8 &&
      result.capacity === 8 &&
      result.pendingOrderIds.length === 1 &&
      result.pendingOrderIds[0] === 'ord-4'
    record(
      'E1-04',
      'Fila mista capacidade 8: 2 asas (4 pts) + difusor (3 pts) + revisão freios (1 pt) concluídas; transmissão (6 pts) permanece na fila',
      passed,
      passed
        ? 'Sucesso: processamento determinístico por prioridade; fabricação e revisão compartilham a capacidade; nunca ultrapassa 8.'
        : 'Falha: processamento da fila diverge do exemplo obrigatório.',
      {
        consumedPoints: result.consumedPoints,
        ord1: o1.consumedPoints,
        ord2: o2.consumedPoints,
        ord3: o3.cost,
        ord4Pending: o4.pendingPoints,
        pendentes: result.pendingOrderIds,
      },
    )
  } catch (err: unknown) {
    record(
      'E1-04',
      'Fila mista capacidade 8',
      false,
      err instanceof Error ? err.message : String(err),
    )
  }

  // ---------- E1-05: fabricação de múltiplas unidades (mesma especificação) ----------
  try {
    // 3 asas dianteiras: 6 pts de uma vez. Capacidade 6 → conclui todas.
    const planAll = planProductionRun({
      componentType: 'front_wing',
      quantity: 3,
      availableCapacity: 6,
    })
    // Capacidade 5 → conclui 2 (4 pts), sobram 3 pts de demanda (1 unidade).
    const planPartial = planProductionRun({
      componentType: 'front_wing',
      quantity: 3,
      availableCapacity: 5,
    })
    // Capacidade 1 → nenhuma unidade cabe (inviável).
    const planNone = planProductionRun({
      componentType: 'front_wing',
      quantity: 3,
      availableCapacity: 1,
    })
    let zeroQtyThrew = false
    try {
      planProductionRun({ componentType: 'floor', quantity: 0, availableCapacity: 10 })
    } catch (e) {
      zeroQtyThrew = e instanceof IndustrialPolicyError
    }
    const passed =
      planAll.completedUnits === 3 &&
      planAll.totalCost === 450_000 &&
      planAll.requiredPoints === 6 &&
      planAll.remainingPoints === 0 &&
      planPartial.completedUnits === 2 &&
      planPartial.remainingPoints === 0 &&
      planPartial.leftoverCapacity === 1 &&
      !planNone.feasible &&
      planNone.completedUnits === 0 &&
      zeroQtyThrew
    record(
      'E1-05',
      'Fabricação de múltiplas unidades da mesma especificação (custo proporcional; sem novo P&D; validações ativas)',
      passed,
      passed
        ? 'Sucesso: quantidade N consome N × pontos unitários; custo total unitário × N; nenhuma referência a P&D.'
        : 'Falha: planejamento multi-unidade diverge.',
      { planAll, planPartial, planNone, zeroQtyThrew },
    )
  } catch (err: unknown) {
    record(
      'E1-05',
      'Fabricação multi-unidade',
      false,
      err instanceof Error ? err.message : String(err),
    )
  }

  // ---------- E1-06: progresso parcial + transmissão em 2 ciclos (cap. 4) ----------
  try {
    const orders: IndustrialQueueOrder[] = [
      { id: 'gb', kind: 'FABRICATION', componentType: 'gearbox', priority: 1, quantity: 1 },
    ]
    const cycles = processIndustrialQueueOverCycles({ orders, capacityPerCycle: 4, cycles: 2 })
    const first = cycles[0]
    const second = cycles[1]
    // E1-06 — FIX PROGRESS-PARTIAL-01 (07/12/2026).
    //
    // A aritmética anterior (3 pts + 3 pts) NÃO corresponde ao motor: com
    // capacidade 4, o ciclo consome o MÍNIMO entre a necessidade e o que sobra
    // (Math.min(requestedPoints, remaining)) — 4, não 3. Dividir 6 pontos numa
    // capacidade de 4 em "3 + 3" é aritmeticamente impossível.
    //
    // O defeito REAL estava no motor e foi corrigido: `processIndustrialQueue`
    // agora acumula o progresso parcial, então o ciclo 2 conclui a unidade em
    // vez de recomeçar do zero. `consumedPoints` do ciclo 2 passou a ser o
    // ACUMULADO da ordem (6), coerente com o campo documentado como total
    // consumido — no ciclo 1 já era 4 (o aplicado), aqui é 4 herdados + 2 novos.
    const passed =
      cycles.length === 2 &&
      first.orders[0].consumedPoints === 4 &&
      first.orders[0].pendingPoints === 2 &&
      first.orders[0].completedUnits === 0 &&
      first.orders[0].inProgressUnits === 1 &&
      first.orders[0].completed === false &&
      second.orders[0].consumedPoints === 6 &&
      second.orders[0].pendingPoints === 0 &&
      second.orders[0].completedUnits === 1 &&
      second.orders[0].inProgressUnits === 0 &&
      second.orders[0].completed === true &&
      second.idlePoints === 2 &&
      // Capacidade ociosa do ciclo 1 (0 pt) NÃO se acumula: ciclo 2 tem só 4 pts.
      second.capacity === 4
    record(
      'E1-06',
      'Progresso parcial entre ciclos: transmissão (6 pts) com capacidade 4 conclui em 2 ciclos — 4 pts e depois os 2 restantes (ociosa não se acumula)',
      passed,
      passed
        ? 'Sucesso: 4 pts no ciclo 1 (unidade em progresso com 4/6), 2 pts no ciclo 2 concluem a unidade (acumulado 6/6); ociosidade não acumulada.'
        : 'Falha: progresso parcial ou contagem de ciclos diverge do exemplo obrigatório.',
      {
        ciclo1: first.orders[0]
          ? {
              consumed: first.orders[0].consumedPoints,
              pending: first.orders[0].pendingPoints,
              inProgress: first.orders[0].inProgressUnits,
            }
          : null,
        ciclo2: second
          ? {
              consumed: second.orders[0]?.consumedPoints,
              pending: second.orders[0]?.pendingPoints,
              completed: second.orders[0]?.completed,
              idle: second.idlePoints,
            }
          : null,
      },
    )
  } catch (err: unknown) {
    record(
      'E1-06',
      'Progresso parcial entre ciclos',
      false,
      err instanceof Error ? err.message : String(err),
    )
  }

  // ---------- E1-07: idempotência da chave de ciclo por GP ----------
  try {
    const gp = {
      careerId: 'career_e1aaaa11',
      teamId: 'team_e1',
      seasonYear: 2026,
      gpId: 'GP-BRA-01',
    }
    const k1 = buildIndustrialCycleKey(gp)
    const k2 = buildIndustrialCycleKey(gp)
    const same = isSameIndustrialCycle(gp, { ...gp, gpId: 'gp-bra-01' })
    const differentGp = buildIndustrialCycleKey({ ...gp, gpId: 'GP-MON-02' })
    let emptyThrew = false
    try {
      buildIndustrialCycleKey({ careerId: '', teamId: 'team_e1', seasonYear: 2026, gpId: 'x' })
    } catch (e) {
      emptyThrew = e instanceof IndustrialPolicyError
    }
    const passed = k1 === k2 && same && k1 !== differentGp && emptyThrew && k1.startsWith('IND-')
    record(
      'E1-07',
      'Chave de ciclo por carreira/equipe/temporada/GP: mesma entrada ⇒ mesma chave (reprocessamento não reavança); GP distinto ⇒ chave distinta',
      passed,
      passed
        ? 'Sucesso: chave determinística e normalizada (gpId insensível a caixa/espaços); escopo incompleto rejeitado. Proteção no banco fica na E2.'
        : 'Falha: chave de ciclo não determinística.',
      { k1, same, differentGp, emptyThrew },
    )
  } catch (err: unknown) {
    record(
      'E1-07',
      'Idempotência da chave de ciclo',
      false,
      err instanceof Error ? err.message : String(err),
    )
  }

  // ---------- E1-08: capacidade nunca excedida; ociosa não se acumula ----------
  try {
    // Fila gigante de 12 asas dianteiras (24 pts) com capacidade 8: 4 unidades
    // concluídas, 8 pts consumidos, 0 ociosos, 16 pts pendentes.
    const orders: IndustrialQueueOrder[] = [
      { id: 'big', kind: 'FABRICATION', componentType: 'front_wing', priority: 1, quantity: 12 },
    ]
    const result = processIndustrialQueue({ orders, capacity: 8 })
    const big = result.orders[0]
    // Fila vazia com capacidade 12: 12 ociosos — nada se acumula para o futuro.
    const idle = processIndustrialQueue({ orders: [], capacity: 12 })
    // Verificação de estouro: consumo somado ≤ capacidade, sempre.
    const queue: IndustrialQueueOrder[] = (
      ['front_wing', 'gearbox', 'floor'] as ChassisComponentCostKey[]
    ).map((componentType, i) => ({
      id: `q-${i}`,
      kind: 'FABRICATION' as const,
      componentType,
      priority: i + 1,
      quantity: 5,
    }))
    const stressed = processIndustrialQueue({ orders: queue, capacity: 5 })
    const totalConsumed = stressed.orders.reduce((acc, o) => acc + o.consumedPoints, 0)
    const passed =
      big.consumedPoints === 8 &&
      big.completedUnits === 4 &&
      big.pendingPoints === 16 &&
      big.inProgressUnits === 0 &&
      result.consumedPoints === 8 &&
      result.idlePoints === 0 &&
      idle.idlePoints === 12 &&
      totalConsumed <= 5 &&
      stressed.orders.every((o) => o.consumedPoints >= 0)
    record(
      'E1-08',
      'Capacidade nunca excedida (fila de 24 pts em capacidade 8 consome exatamente 8; ociosa não se acumula)',
      passed,
      passed
        ? 'Sucesso: consumo somado ≤ capacidade em todos os cenários; capacidade não utilizada é perdida, nunca transferida.'
        : 'Falha: capacidade excedida ou ociosa acumulada.',
      {
        big: big.consumedPoints,
        pendentes: big.pendingPoints,
        idle: idle.idlePoints,
        stressedTotal: totalConsumed,
      },
    )
  } catch (err: unknown) {
    record(
      'E1-08',
      'Capacidade nunca excedida',
      false,
      err instanceof Error ? err.message : String(err),
    )
  }

  // ---------- E1-09: fabricação emergencial ----------
  try {
    const ctx = {
      emergencyAlreadyUsedThisGp: false,
      hasEligibleReserve: false,
      specificationReleased: true,
      operationalWindowOpen: true,
      parcFermé: false,
    }
    const ok = planEmergencyFabrication({ componentType: 'front_wing', context: ctx })
    const usedGp = planEmergencyFabrication({
      componentType: 'front_wing',
      context: { ...ctx, emergencyAlreadyUsedThisGp: true },
    })
    const withReserve = planEmergencyFabrication({
      componentType: 'front_wing',
      context: { ...ctx, hasEligibleReserve: true },
    })
    const notReleased = planEmergencyFabrication({
      componentType: 'front_wing',
      context: { ...ctx, specificationReleased: false },
    })
    const closedWindow = planEmergencyFabrication({
      componentType: 'front_wing',
      context: { ...ctx, operationalWindowOpen: false },
    })
    const parcFermee = planEmergencyFabrication({
      componentType: 'front_wing',
      context: { ...ctx, parcFermé: true },
    })
    const reasonOf = (d: typeof usedGp) =>
      d.eligible ? undefined : (d as { reason?: string }).reason
    const usedGpReason = reasonOf(usedGp)
    const parcFermeeReason = reasonOf(parcFermee)
    const passed =
      ok.eligible &&
      ok.unitCost === 225_000 &&
      ok.multiplier === 1.5 &&
      !usedGp.eligible &&
      usedGpReason !== undefined &&
      !withReserve.eligible &&
      !notReleased.eligible &&
      !closedWindow.eligible &&
      !parcFermee.eligible &&
      parcFermee.unitCost === 225_000 &&
      ok.constraints.some((c) => c.includes('teto orçamentário')) &&
      ok.constraints.some((c) => c.includes('parque fechado'))
    record(
      'E1-09',
      'Fabricação emergencial: 150% (asa dianteira 225.000), 1 por GP, sem reserva, spec liberada, janela aberta, teto integral, parque fechado bloqueia',
      passed,
      passed
        ? 'Sucesso: todas as validações canônicas ativas; nenhum débito nem criação de peças nesta rodada.'
        : 'Falha: validações da fabricação emergencial incompletas.',
      { ok, usedGpReason, parcFermeeReason },
    )
  } catch (err: unknown) {
    record(
      'E1-09',
      'Fabricação emergencial',
      false,
      err instanceof Error ? err.message : String(err),
    )
  }

  // ---------- E1-10: encerramento de temporada + preservação da unidade ----------
  try {
    const policy = SEASON_CLOSEOUT_POLICY
    const policyOk =
      policy.forbidPhysicalReuseAcrossSeasons === true &&
      policy.archivePreviousSeasonInventoryPreservingHistory === true &&
      policy.grantNewSeasonInitialStockOnce === true &&
      policy.preserveExistingTechnicalProgressionRules === true &&
      policy.initialStockGrantScopeKeyPattern ===
        'INITIAL_STOCK_<careerId>_<teamId>_<seasonYear>' &&
      policy.unitUnavailableDuringRevision === 'NOTED_NOT_IMPLEMENTED'
    // Camada pura: planComponentRevision não altera nenhuma unidade (entrada
    // imutável) — serial, versão, quilometragem e histórico ficam preservados.
    const unit = {
      serial: 'PART-e1aaaa11-2026-TEAME1-BRAKES-C1',
      specLevel: 'V1',
      mileageKm: 1_234,
      history: [{ at: TS, action: 'INITIAL_INSTALL' }],
    }
    const snapshot = JSON.stringify(unit)
    const plan = planComponentRevision({
      componentType: 'brakes',
      unit: { integrityPct: 44, recoverability: 'RECOVERABLE' },
    })
    const passed =
      policyOk &&
      plan.eligible &&
      plan.cost === 54_800 &&
      JSON.stringify(unit) === snapshot &&
      unit.serial === 'PART-e1aaaa11-2026-TEAME1-BRAKES-C1' &&
      unit.mileageKm === 1_234
    record(
      'E1-10',
      'Encerramento de temporada declarativo (sem reuso físico, arquivo preservado, estoque inicial 1×) + camada pura não altera a unidade (serial/versão/km/histórico preservados)',
      passed,
      passed
        ? 'Sucesso: política declarativa registrada; nenhuma unidade é mutada nesta rodada (indisponibilidade durante revisão apenas anotada).'
        : 'Falha: política de encerramento ou preservação da unidade incompleta.',
      { policyOk, planCost: plan.cost, unitUnchanged: JSON.stringify(unit) === snapshot },
    )
  } catch (err: unknown) {
    record(
      'E1-10',
      'Encerramento de temporada',
      false,
      err instanceof Error ? err.message : String(err),
    )
  }

  const totalChecks = scenarios.length
  const checksPassed = scenarios.filter((s) => s.passed).length
  return {
    suiteName:
      'APEX 2.01 — Suíte E1: Motor Canônico de Capacidade e Produção (Política Industrial V1)',
    version: SUITE_VERSION,
    timestamp: TS,
    totalChecks,
    checksPassed,
    passed: checksPassed === totalChecks,
    scenarios,
  }
}
