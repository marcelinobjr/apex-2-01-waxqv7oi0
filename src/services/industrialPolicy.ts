/**
 * src/services/industrialPolicy.ts
 *
 * APEX 2.01 — Etapa E1: MOTOR CANÔNICO DE CAPACIDADE E PRODUÇÃO
 * (Política Industrial V1, aprovada pelo proprietário).
 *
 * Camada PURA de cálculo e planejamento industrial — sem I/O, sem PocketBase,
 * sem interface, sem persistência e sem efeitos colaterais. NÃO executa ordens
 * reais, NÃO cria unidades físicas, NÃO debita orçamento, NÃO altera o
 * pipeline legado de P&D nem o motor esportivo. A proteção definitiva no banco
 * (idempotência do ciclo por GP) será na etapa E2; aqui apenas chave/função pura.
 *
 * Regras canônicas da Política Industrial V1:
 * - Custos e pontos das 8 famílias NÃO-PU centralizados (reutiliza
 *   economyComponentCosts.ts; Power Units EXCLUÍDAS desta política).
 * - Capacidade produtiva por intervalo de GP:
 *     C = 2 + nível da Fábrica + nível da Estrutura Industrial
 *   (níveis efetivos via resolveTeamFacilityLevel, escala 1–5 já existente —
 *   sem criar novas escalas ou limites). Fabricação e revisão COMPARTILHAM a
 *   mesma capacidade. Exemplos de conferência: F1+E1=4; F3+E3=8; F5+E5=12.
 * - Custo de revisão = custo de fabricação × (0,10 + 0,80 × desgaste), com
 *   desgaste = (100 − integridade%)/100, arredondado para dólares inteiros.
 *   Peças 100% íntegras não necessitam revisão; unidades destruídas/não
 *   recuperáveis não podem ser revisadas; revisão consome metade dos pontos
 *   de fabricação da família, arredondados para cima.
 * - Fila industrial DETERMINÍSTICA ordenada por prioridade (ordem definida
 *   pelo gestor): fabricação e manutenção na mesma fila; nunca ultrapassar a
 *   capacidade do ciclo; progresso parcial permitido entre ciclos; capacidade
 *   ociosa NÃO se acumula para ciclos futuros.
 * - A futura integração avançará a produção UMA ÚNICA vez por GP oficialmente
 *   concluído (chave por carreira+equipe+temporada+GP); sprint, treinos,
 *   classificação, reload ou reprocessamento do encerramento NÃO concedem
 *   capacidade adicional — NÃO integrado ao fechamento oficial nesta etapa.
 * - Fabricação emergencial: 150% do custo normal, 1 unidade por equipe por GP,
 *   sem reserva elegível, especificação liberada, disponibilidade imediata na
 *   janela operacional anterior ao fim de semana, incidência integral no teto
 *   orçamentário e restrições de parque fechado preservadas. Sem execução
 *   financeira nem criação de peças nesta rodada.
 * - Encerramento de temporada (declarativo): não reutilizar fisicamente
 *   componentes entre temporadas; arquivar o inventário anterior preservando
 *   histórico; conceder o estoque inicial da nova temporada UMA única vez.
 *   Preserva as regras existentes de evolução técnica entre temporadas.
 */

import {
  CHASSIS_COMPONENT_FABRICATION_REFERENCE_COSTS,
  type ChassisComponentCostKey,
} from '@/config/economyComponentCosts'
import { resolveTeamFacilityLevel } from '@/services/facilityLevelService'
import type { FacilityStateLike, CareerLike } from '@/services/facilityLevelService'

/** Famílias não-PU cobertas pela Política Industrial V1 (PU excluídas). */
export const INDUSTRIAL_COMPONENT_TYPES: readonly ChassisComponentCostKey[] = [
  'floor',
  'diffuser',
  'brakes',
  'front_wing',
  'rear_wing',
  'gearbox',
  'sidepods',
  'suspension',
]

/** Pontos de capacidade de FABRICAÇÃO por unidade (tabela canônica aprovada). */
export const INDUSTRIAL_FABRICATION_POINTS: Record<ChassisComponentCostKey, number> = {
  floor: 4,
  diffuser: 3,
  brakes: 1,
  front_wing: 2,
  rear_wing: 2,
  gearbox: 6,
  sidepods: 3,
  suspension: 2,
}

/** Pontos de UMA revisão = teto(pontos de fabricação / 2) — tabela canônica aprovada. */
export const INDUSTRIAL_REVISION_POINTS: Record<ChassisComponentCostKey, number> = {
  floor: 2, // ceil(4/2)
  diffuser: 2, // ceil(3/2)
  brakes: 1, // ceil(1/2)
  front_wing: 1, // ceil(2/2)
  rear_wing: 1, // ceil(2/2)
  gearbox: 3, // ceil(6/2)
  sidepods: 2, // ceil(3/2)
  suspension: 1, // ceil(2/2)
}

/** Coeficientes canônicos da fórmula de revisão: custo × (0,10 + 0,80 × desgaste). */
export const REVISION_COST_BASE_RATE = 0.1
export const REVISION_COST_WEAR_RATE = 0.8

/** Percentual canônico da fabricação emergencial (150% do custo normal). */
export const EMERGENCY_FABRICATION_MULTIPLIER = 1.5

/** Tipos de ordem da fila (fabricação e revisão COMPARTILHAM a capacidade). */
export type IndustrialOrderKind = 'FABRICATION' | 'REVISION'

/** Estados de recuperabilidade da unidade para revisão. */
export type UnitRecoverability = 'RECOVERABLE' | 'DESTROYED'

/** Erro canônico da camada (mensagens pt-BR, terminologia APEX). */
export class IndustrialPolicyError extends Error {}

function assertFamily(componentType: ChassisComponentCostKey): void {
  if (!(INDUSTRIAL_COMPONENT_TYPES as readonly string[]).includes(componentType)) {
    throw new IndustrialPolicyError(
      `Família inválida ou fora da Política Industrial V1 (PU excluídas): ${String(componentType)}.`,
    )
  }
}

// ---------------------------------------------------------------------------
// 1. Capacidade industrial
// ---------------------------------------------------------------------------

/**
 * Capacidade produtiva por intervalo de GP:
 * C = 2 + nível da Fábrica + nível da Estrutura Industrial.
 * Usa os níveis efetivos JÁ EXISTENTES (resolveTeamFacilityLevel, escala 1–5
 * com precedência facilities_state → catálogo → neutro 3): F1+E1=4 · F3+E3=8
 * · F5+E5=12. Fabricação e revisão compartilham a mesma capacidade.
 */
export function computeIndustrialCapacity(params: {
  teamId: string
  careerState?: FacilityStateLike | null
  career?: CareerLike | null
}): number {
  const factory = resolveTeamFacilityLevel(
    params.teamId,
    'factory',
    params.careerState,
    params.career,
  )
  const industrial = resolveTeamFacilityLevel(
    params.teamId,
    'industrialStructure',
    params.careerState,
    params.career,
  )
  return 2 + factory + industrial
}

// ---------------------------------------------------------------------------
// 2. Custos e pontos
// ---------------------------------------------------------------------------

/** Custo unitário canônico de fabricação da família (reutiliza a config central). */
export function getUnitFabricationCost(componentType: ChassisComponentCostKey): number {
  assertFamily(componentType)
  return CHASSIS_COMPONENT_FABRICATION_REFERENCE_COSTS[componentType]
}

/** Pontos de capacidade de fabricação de UMA unidade da família. */
export function getFabricationPoints(componentType: ChassisComponentCostKey): number {
  assertFamily(componentType)
  return INDUSTRIAL_FABRICATION_POINTS[componentType]
}

/** Pontos de capacidade de UMA revisão (teto da metade da fabricação). */
export function getRevisionPoints(componentType: ChassisComponentCostKey): number {
  assertFamily(componentType)
  return INDUSTRIAL_REVISION_POINTS[componentType]
}

/** Desgaste canônico: (100 − integridade%)/100, saturado em [0,1]. */
export function computeWear(integrityPct: number): number {
  if (!Number.isFinite(integrityPct)) return 0
  return Math.min(1, Math.max(0, (100 - integrityPct) / 100))
}

/**
 * Custo de revisão = custo de fabricação × (0,10 + 0,80 × desgaste),
 * arredondado para dólares inteiros.
 * Exemplo OBRIGATÓRIO: freios de carbono 44% → desgaste 0,56 → US$ 54.800.
 */
export function computeRevisionCost(params: {
  componentType: ChassisComponentCostKey
  integrityPct: number
}): number {
  const wear = computeWear(params.integrityPct)
  const cost =
    getUnitFabricationCost(params.componentType) *
    (REVISION_COST_BASE_RATE + REVISION_COST_WEAR_RATE * wear)
  return Math.round(cost)
}

// ---------------------------------------------------------------------------
// 3. Revisão (manutenção) — validações puras
// ---------------------------------------------------------------------------

export interface RevisionableUnitInput {
  /** Integridade percentual atual da unidade (0–100). */
  integrityPct: number
  /** Unidade destruída/não recuperável não pode ser revisada. */
  recoverability?: UnitRecoverability
}

export interface RevisionPlan {
  componentType: ChassisComponentCostKey
  /** Integridade avaliada. */
  integrityPct: number
  /** Desgaste (0–1). */
  wear: number
  /** Custo da revisão (dólares inteiros). */
  cost: number
  /** Pontos de capacidade consumidos pela revisão. */
  points: number
  /** False quando a peça não precisa de revisão (100%) ou está destruída. */
  eligible: boolean
  /** Motivo canônico da inelegibilidade (pt-BR). */
  reason?: string
}

/**
 * Planeja a revisão de UMA unidade. Regras:
 * - 100% de integridade → não necessita revisão (eligible=false, custo 0).
 * - DESTROYED → não pode ser revisada (eligible=false, custo 0).
 * - A unidade ficará INDISPONÍVEL durante a manutenção no FUTURO modelo
 *   (apenas anotado: SEASON_CLOSEOUT_POLICY.unitUnavailableDuringRevision) —
 *   sem implementar indisponibilidade. Serial, versão, quilometragem e
 *   histórico permanecem preservados: esta função NÃO altera nenhuma unidade.
 */
export function planComponentRevision(params: {
  componentType: ChassisComponentCostKey
  unit: RevisionableUnitInput
}): RevisionPlan {
  assertFamily(params.componentType)
  const wear = computeWear(params.unit.integrityPct)
  const points = getRevisionPoints(params.componentType)
  const base: RevisionPlan = {
    componentType: params.componentType,
    integrityPct: params.unit.integrityPct,
    wear,
    cost: 0,
    points,
    eligible: false,
  }
  if (params.unit.recoverability === 'DESTROYED') {
    return { ...base, reason: 'Unidade destruída ou não recuperável — não pode ser revisada.' }
  }
  if (params.unit.integrityPct >= 100) {
    return { ...base, reason: 'Unidade com 100% de integridade — não necessita revisão.' }
  }
  return {
    ...base,
    cost: computeRevisionCost({
      componentType: params.componentType,
      integrityPct: params.unit.integrityPct,
    }),
    eligible: true,
  }
}

// ---------------------------------------------------------------------------
// 4. Planejamento da produção (N unidades da MESMA especificação)
// ---------------------------------------------------------------------------

export interface ProductionPlanInput {
  componentType: ChassisComponentCostKey
  /** Quantidade solicitada de unidades físicas da MESMA especificação. */
  quantity: number
  /** Capacidade disponível no intervalo (computeIndustrialCapacity). */
  availableCapacity: number
  /** Pontos já consumidos por ordens anteriores da fila, neste ciclo. */
  accumulatedPoints?: number
}

export interface ProductionPlan {
  componentType: ChassisComponentCostKey
  quantity: number
  /** Custo unitário canônico de fabricação. */
  unitCost: number
  /** Custo total da ordem (unitário × quantidade). */
  totalCost: number
  /** Pontos necessários para concluir TODAS as unidades solicitadas. */
  requiredPoints: number
  /** Capacidade disponível informada. */
  availableCapacity: number
  /** Pontos já consumidos por ordens anteriores. */
  accumulatedPoints: number
  /** Pontos restantes após esta ordem (0 quando estoura). */
  remainingPoints: number
  /** Unidades concluídas com os pontos efetivamente disponíveis. */
  completedUnits: number
  /** Capacidade ociosa após concluir as unidades possíveis (não se acumula). */
  leftoverCapacity: number
  /** False quando a capacidade não basta nem para 1 unidade. */
  feasible: boolean
}

/**
 * Planeja a fabricação de N unidades da MESMA especificação — capacidade
 * consumida proporcional à quantidade. Fabricar novas unidades de uma
 * especificação existente NÃO implica novo investimento em P&D: nada aqui
 * toca rd_projects; o custo é exclusivamente o de fabricação.
 */
export function planProductionRun(input: ProductionPlanInput): ProductionPlan {
  assertFamily(input.componentType)
  if (!Number.isInteger(input.quantity) || input.quantity < 1) {
    throw new IndustrialPolicyError(
      'Quantidade inválida: a ordem de produção deve solicitar ao menos uma unidade física.',
    )
  }
  const unitCost = getUnitFabricationCost(input.componentType)
  const pointsPerUnit = getFabricationPoints(input.componentType)
  const totalCost = unitCost * input.quantity
  const requiredPoints = pointsPerUnit * input.quantity
  const accumulatedPoints = Math.max(0, Math.floor(input.accumulatedPoints ?? 0))
  const remaining = input.availableCapacity - accumulatedPoints
  const affordableUnits = Math.max(0, Math.floor(remaining / pointsPerUnit))
  const completedUnits = Math.min(input.quantity, affordableUnits)
  const usedPoints = completedUnits * pointsPerUnit
  return {
    componentType: input.componentType,
    quantity: input.quantity,
    unitCost,
    totalCost,
    requiredPoints,
    availableCapacity: input.availableCapacity,
    accumulatedPoints,
    remainingPoints: Math.max(0, remaining - requiredPoints),
    completedUnits,
    leftoverCapacity: Math.max(0, remaining - usedPoints),
    feasible: remaining >= pointsPerUnit,
  }
}

// ---------------------------------------------------------------------------
// 5. Fila industrial determinística (fabricação + revisão na MESMA fila)
// ---------------------------------------------------------------------------

/** UMA ordem da fila industrial. */
export interface IndustrialQueueOrder {
  /** Identificador único da ordem (definido pelo gestor/chamador). */
  id: string
  kind: IndustrialOrderKind
  componentType: ChassisComponentCostKey
  /** Prioridade: menor valor = processada primeiro (ordem definida pelo gestor). */
  priority: number
  /** Fabricação: quantidade de unidades físicas; Revisão: sempre 1. */
  quantity: number
  /** Identificador da unidade física (revisão) — serial preservado. */
  unitId?: string
  /** Integridade da unidade (revisão). */
  integrityPct?: number
  /** Recuperabilidade da unidade (revisão). */
  recoverability?: UnitRecoverability
  /** Custo da revisão (revisão) — pré-calculado pelo chamador, se desejar. */
  revisionCost?: number
  /**
   * E1-06 / PROGRESS-PARTIAL-01 (07/12/2026) — PONTOS JÁ CONSUMIDOS na unidade
   * em progresso (0 ≤ parcial < pontos da unidade). Preenchido por
   * `processIndustrialQueueOverCycles` ao devolver a ordem para o ciclo
   * seguinte. Sem ele, o progresso parcial era PERDIDO: a ordem voltava com a
   * quantidade original e os mesmos 6 pontos eram reaplicados a cada ciclo,
   * de modo que uma peça de 6 pontos com capacidade 4 gastava 4 em cada ciclo
   * e NUNCA concluía.
   */
  partialPoints?: number
}

export interface IndustrialQueueResultOrder {
  orderId: string
  kind: IndustrialOrderKind
  componentType: ChassisComponentCostKey
  /** Pontos solicitados pela ordem (qty × pontos unitários). */
  requestedPoints: number
  /** Pontos efetivamente consumidos NESTE ciclo. */
  consumedPoints: number
  /** Pontos pendentes para os próximos ciclos (progresso preservado). */
  pendingPoints: number
  /** Fabricação: unidades concluídas NESTE ciclo. */
  completedUnits: number
  /** Unidades em progresso (iniciadas, não concluídas — progresso preservado). */
  inProgressUnits: number
  /** Unidades não iniciadas (capacidade esgotada antes). */
  notStartedUnits: number
  /** True quando a ordem terminou neste ciclo (consumida por completo). */
  completed: boolean
  /** Identificadores individuais das unidades concluídas. */
  completedUnitIds: string[]
  /** Custo da ordem neste ciclo (fabricação: unidades concluídas; revisão: total). */
  cost: number
  /** Motivo canônico quando a ordem não terminou (pt-BR). */
  reason?: string
}

export interface IndustrialQueueCycleResult {
  /** Capacidade total do ciclo (nunca ultrapassada). */
  capacity: number
  /** Pontos consumidos no ciclo. */
  consumedPoints: number
  /** Capacidade ociosa do ciclo (NÃO se acumula para ciclos futuros). */
  idlePoints: number
  /** Resultado por ordem, na ordem determinística de prioridade. */
  orders: IndustrialQueueResultOrder[]
  /** Ordens ainda pendentes (com pontos restantes) após o ciclo. */
  pendingOrderIds: string[]
}

/** Identidade determinística das unidades de uma ordem. */
function buildOrderUnitIds(order: IndustrialQueueOrder): string[] {
  if (order.kind === 'REVISION') {
    return [order.unitId ?? `${order.id}-unit-1`]
  }
  return Array.from({ length: order.quantity }, (_, i) => `${order.id}-unit-${i + 1}`)
}

/**
 * Processa UMA fila industrial DETERMINISTICAMENTE por um ciclo de capacidade.
 * - Ordena por prioridade crescente; empate resolve por id (determinístico).
 * - Fabricação e revisão COMPARTILHAM a capacidade do ciclo.
 * - NUNCA ultrapassa a capacidade: cada ordem consome no máximo o que sobrar.
 * - Progresso parcial: a ordem consome os pontos disponíveis, marca unidades
 *   em progresso e preserva os pontos pendentes para o próximo ciclo.
 * - Identifica individualmente as unidades concluídas.
 * - A capacidade ociosa NÃO se acumula: o que sobrar no ciclo é perdido.
 * - NESTA ETAPA o processamento só RETORNA resultados calculados — sem
 *   persistência, sem criação de componentes e sem débitos.
 */
export function processIndustrialQueue(params: {
  orders: IndustrialQueueOrder[]
  capacity: number
}): IndustrialQueueCycleResult {
  if (!Number.isInteger(params.capacity) || params.capacity < 0) {
    throw new IndustrialPolicyError('Capacidade inválida: deve ser um número inteiro ≥ 0.')
  }
  const capacity = params.capacity
  let remaining = capacity
  const resultOrders: IndustrialQueueResultOrder[] = []

  // DETERMINÍSTICO: prioridade crescente; empate preserva a ordem de entrada.
  const ordered = [...params.orders].sort(
    (a, b) => a.priority - b.priority || a.id.localeCompare(b.id),
  )

  for (const order of ordered) {
    assertFamily(order.componentType)
    const quantity = Math.max(1, Math.floor(order.quantity))
    const unitPoints =
      order.kind === 'REVISION'
        ? getRevisionPoints(order.componentType)
        : getFabricationPoints(order.componentType)
    const unitIds = buildOrderUnitIds(order)
    const requestedPoints = unitPoints * quantity
    // E1-06 — progresso parcial herdado do ciclo anterior. É consumo JÁ
    // contabilizado: soma-se ao que este ciclo aplicar e ambos são reportados,
    // para que o acumulado da ordem reflita o total real. `carry` nunca
    // alcança `unitPoints` (uma unidade completa não fica "em progresso").
    const carry = Math.min(Math.max(0, Math.floor(order.partialPoints ?? 0)), unitPoints - 1)
    const applied = Math.min(requestedPoints - carry, Math.max(0, remaining))
    remaining -= applied
    const consumed = carry + applied

    const fullyCompletedUnits = Math.floor(consumed / unitPoints)
    const hasPartialUnit = consumed % unitPoints > 0
    const inProgressUnits = hasPartialUnit ? 1 : 0
    const notStartedUnits = Math.max(0, quantity - fullyCompletedUnits - inProgressUnits)
    const pendingPoints = requestedPoints - consumed
    const completed = pendingPoints === 0

    // Unidades individuais concluídas: as inteiras + a parcial (em progresso),
    // sempre sem exceder o total solicitado.
    const completedUnitIds = unitIds.slice(
      0,
      Math.min(quantity, fullyCompletedUnits + inProgressUnits),
    )

    let cost = 0
    if (order.kind === 'REVISION') {
      // A revisão é INDIVISÍVEL: só sai com os pontos completos no ciclo
      // (o progresso parcial entre ciclos vale para a FABRICAÇÃO).
      if (completed) {
        cost =
          order.revisionCost ??
          computeRevisionCost({
            componentType: order.componentType,
            integrityPct: order.integrityPct ?? 100,
          })
      }
    } else {
      // Fabricação: custo proporcional às unidades efetivamente concluídas.
      cost = getUnitFabricationCost(order.componentType) * fullyCompletedUnits
    }

    resultOrders.push({
      orderId: order.id,
      kind: order.kind,
      componentType: order.componentType,
      requestedPoints,
      consumedPoints: consumed,
      pendingPoints,
      completedUnits: fullyCompletedUnits,
      inProgressUnits,
      notStartedUnits,
      completed,
      completedUnitIds,
      cost,
      reason:
        consumed === 0
          ? 'Capacidade do ciclo esgotada antes desta ordem — permanece na fila.'
          : pendingPoints > 0
            ? 'Progresso parcial: a ordem continua no próximo ciclo com os pontos restantes.'
            : undefined,
    })
  }

  const consumedPoints = capacity - Math.max(0, remaining)
  return {
    capacity,
    consumedPoints,
    idlePoints: Math.max(0, remaining),
    orders: resultOrders,
    pendingOrderIds: resultOrders.filter((r) => r.pendingPoints > 0).map((r) => r.orderId),
  }
}

/**
 * Processa a fila por MÚLTIPLOS ciclos consecutivos (helper puro para simular
 * intervalos de GP): preserva o progresso parcial entre ciclos (a ordem
 * parcialmente consumida volta com a QUANTIDADE restante de unidades) e NUNCA
 * acumula a capacidade ociosa de um ciclo para o próximo.
 */
export function processIndustrialQueueOverCycles(params: {
  orders: IndustrialQueueOrder[]
  capacityPerCycle: number
  cycles: number
}): IndustrialQueueCycleResult[] {
  let working: IndustrialQueueOrder[] = [...params.orders]
  const results: IndustrialQueueCycleResult[] = []

  for (let cycleIndex = 0; cycleIndex < params.cycles; cycleIndex++) {
    if (working.length === 0) break
    const cycle = processIndustrialQueue({
      orders: working,
      capacity: params.capacityPerCycle,
    })
    results.push(cycle)

    const next: IndustrialQueueOrder[] = []
    for (const order of working) {
      const r = cycle.orders.find((x) => x.orderId === order.id)
      if (!r || r.completed) continue
      if (order.kind === 'REVISION') {
        // Revisão indivisível permanece intacta na fila.
        next.push(order)
        continue
      }
      // E1-06 / PROGRESS-PARTIAL-01 (07/12/2026) — PRESERVAR O PROGRESSO PARCIAL.
      //
      // DEFEITO CORRIGIDO: antes a ordem voltava só com a quantidade de unidades
      // restantes, e os pontos parciais já gastos na unidade em andamento eram
      // DESCARTADOS. Uma transmissão de 6 pontos com capacidade 4 consumia 4 no
      // ciclo 1 e outros 4 no ciclo 2 (recontando do zero), ficando sempre com
      // 2 pendentes: NUNCA concluía e o teto de capacidade era cobrado duas vezes
      // pela mesma unidade.
      //
      // Agora o progresso é levado em `partialPoints`. A unidade parcial conta
      // como a próxima a ser concluída, então a quantidade restante inclui essa
      // unidade: quantity - completedUnits (e não - inProgress).
      const remainingQty = order.quantity - r.completedUnits
      if (remainingQty > 0) {
        const partial = r.pendingPoints > 0 ? r.consumedPoints % unitPointsFor(order) : 0
        next.push({
          ...order,
          quantity: remainingQty,
          partialPoints: partial,
        })
      }
    }
    working = next
  }
  return results
}

/**
 * Pontos por unidade de uma ordem — mesma regra de `processIndustrialQueue`
 * (revisão usa getRevisionPoints; fabricação usa getFabricationPoints).
 * Existe para que o encadeamento de ciclos não duplique a regra.
 */
function unitPointsFor(order: IndustrialQueueOrder): number {
  return order.kind === 'REVISION'
    ? getRevisionPoints(order.componentType)
    : getFabricationPoints(order.componentType)
}

// ---------------------------------------------------------------------------
// 6. Ciclo produtivo e idempotência (chave por GP — proteção no banco na E2)
// ---------------------------------------------------------------------------

/** Identificador canônico do GP, normalizado nesta camada (ex.: round/event id). */
export type IndustrialCycleGpIdentifier = string

/**
 * Chave de processamento do ciclo produtivo: a produção avança UMA ÚNICA vez
 * por GP oficialmente concluído, por carreira + equipe + temporada + GP.
 * A MESMA entrada sempre resolve à MESMA chave — sprint, treinos,
 * classificação, reload da página ou reprocessamento do encerramento não
 * geram chave nova e, portanto, não concedem capacidade adicional.
 * A proteção definitiva no banco será implementada na E2.
 */
export function buildIndustrialCycleKey(params: {
  careerId: string
  teamId: string
  seasonYear: number
  gpId: IndustrialCycleGpIdentifier
}): string {
  // E3B2C-01 (corrigido em 07/12/2026): `'   '` é truthy, então um identificador
  // de GP só com espaços PASSAVA na validação e gerava a chave "...-   " — o
  // teste "capacidade industrial exige identificador canônico do GP" reprovava
  // com razão. Agora os três campos são comparados já aparados.
  if (
    !String(params.careerId ?? '').trim() ||
    !String(params.teamId ?? '').trim() ||
    !String(params.gpId ?? '').trim()
  ) {
    throw new IndustrialPolicyError(
      'Chave de ciclo inválida: carreira, equipe e identificador canônico do GP são obrigatórios.',
    )
  }
  const shortCareer = params.careerId.substring(0, 8)
  const shortTeam = params.teamId.substring(0, 6).toUpperCase()
  return `IND-${shortCareer}-${params.seasonYear}-${shortTeam}-${String(params.gpId).trim().toUpperCase()}`
}

/** Idempotência pura da chave: o MESMO GP sempre resolve à MESMA chave. */
export function isSameIndustrialCycle(
  a: Parameters<typeof buildIndustrialCycleKey>[0],
  b: Parameters<typeof buildIndustrialCycleKey>[0],
): boolean {
  return buildIndustrialCycleKey(a) === buildIndustrialCycleKey(b)
}

// ---------------------------------------------------------------------------
// 7. Fabricação emergencial (cálculo e validações — sem execução nesta rodada)
// ---------------------------------------------------------------------------

export interface EmergencyFabricationContext {
  /** Já houve fabricação emergencial desta equipe NESTE GP? (limite: 1 por GP). */
  emergencyAlreadyUsedThisGp: boolean
  /** Existem reservas ELEGÍVEIS disponíveis da família? */
  hasEligibleReserve: boolean
  /** A especificação está previamente LIBERADA para fabricação? */
  specificationReleased: boolean
  /** A janela operacional ANTERIOR ao fim de semana está aberta? */
  operationalWindowOpen: boolean
  /** A equipe está em PARQUE FECHADO (proibida de fabricar)? */
  parcFermé?: boolean
}

export type EmergencyFabricationDecision =
  | { eligible: true; unitCost: number; multiplier: number; constraints: string[] }
  | {
      eligible: false
      unitCost: number
      multiplier: number
      constraints: string[]
      reason: string
    }

/**
 * Calcula e valida a FABRICAÇÃO EMERGENCIAL (sem execução financeira nem
 * criação de peças nesta rodada):
 * - Custo de 150% do normal (ex.: asa dianteira 150.000 → emergencial 225.000).
 * - Uma unidade por equipe por GP.
 * - Ausência de reserva elegível da família.
 * - Especificação previamente liberada.
 * - Disponibilidade imediata na janela operacional anterior ao fim de semana.
 * - Incidência INTEGRAL no teto orçamentário (declarativo: nenhum débito aqui).
 * - Restrições de parque fechado preservadas.
 */
export function planEmergencyFabrication(params: {
  componentType: ChassisComponentCostKey
  context: EmergencyFabricationContext
}): EmergencyFabricationDecision {
  assertFamily(params.componentType)
  const unitCost = Math.round(
    getUnitFabricationCost(params.componentType) * EMERGENCY_FABRICATION_MULTIPLIER,
  )
  const constraints: string[] = [
    'Custo de 150% do valor normal, incidindo INTEGRALMENTE no teto orçamentário.',
    'Uma unidade emergencial por equipe por GP.',
    'Disponibilidade imediata na janela operacional anterior ao fim de semana.',
    'Restrições de parque fechado preservadas.',
  ]
  const reject = (reason: string): EmergencyFabricationDecision => ({
    eligible: false,
    unitCost,
    multiplier: EMERGENCY_FABRICATION_MULTIPLIER,
    constraints,
    reason,
  })
  if (params.context.emergencyAlreadyUsedThisGp) {
    return reject('A equipe já utilizou sua fabricação emergencial neste GP (limite de 1 por GP).')
  }
  if (params.context.hasEligibleReserve) {
    return reject(
      'Existe reserva elegível disponível da família — fabricação emergencial não autorizada.',
    )
  }
  if (!params.context.specificationReleased) {
    return reject('A especificação não está previamente liberada para fabricação.')
  }
  if (!params.context.operationalWindowOpen) {
    return reject('Fora da janela operacional anterior ao fim de semana.')
  }
  if (params.context.parcFermé) {
    return reject('Parque fechado: fabricação emergencial não autorizada.')
  }
  return { eligible: true, unitCost, multiplier: EMERGENCY_FABRICATION_MULTIPLIER, constraints }
}

// ---------------------------------------------------------------------------
// 8. Encerramento de temporada (constantes/regras declarativas — sem execução)
// ---------------------------------------------------------------------------

/** Regras declarativas canônicas do encerramento de temporada. */
export const SEASON_CLOSEOUT_POLICY = {
  /** Não reutilizar fisicamente componentes entre temporadas. */
  forbidPhysicalReuseAcrossSeasons: true,
  /** Arquivar o inventário anterior preservando o histórico. */
  archivePreviousSeasonInventoryPreservingHistory: true,
  /** Conceder o estoque inicial da nova temporada UMA única vez. */
  grantNewSeasonInitialStockOnce: true,
  /** Preservar as regras existentes de evolução técnica entre temporadas. */
  preserveExistingTechnicalProgressionRules: true,
  /**
   * Padrão da marca de idempotência da concessão — reutiliza o escopo canônico
   * da Política de Estoque Inicial (B1, buildInitialStockGrantScopeKey).
   */
  initialStockGrantScopeKeyPattern: 'INITIAL_STOCK_<careerId>_<teamId>_<seasonYear>' as const,
  /**
   * A unidade ficará INDISPONÍVEL durante a manutenção no futuro modelo —
   * apenas anotado na política (indisponibilidade NÃO implementada na E1).
   */
  unitUnavailableDuringRevision: 'NOTED_NOT_IMPLEMENTED' as const,
} as const

export type SeasonCloseoutPolicy = typeof SEASON_CLOSEOUT_POLICY
