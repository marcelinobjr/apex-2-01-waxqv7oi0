/**
 * src/services/componentRevisionPolicy.ts
 *
 * APEX 2.01 — E4.3A: ELEGIBILIDADE DE REVISÃO DE COMPONENTES FÍSICOS.
 *
 * Camada PURA de apresentação: decide O QUE A INTERFACE PODE OFERECER. NÃO
 * grava nada, NÃO debita nada, NÃO altera estado físico. A elegibilidade
 * DEFINITIVA é sempre do servidor (industrial_orders.js valida de novo na
 * criação da ordem) — aqui só evitamos oferecer uma ação que o backend
 * recusaria.
 *
 * REGRAS (E4.3A §2), todas derivadas do inventário físico real:
 *  - Só as OITO famílias industriais não-PU (INDUSTRIAL_COMPONENT_TYPES).
 *    Unidades de potência ficam de fora por construção.
 *  - Nunca instalada nos carros.
 *  - Nunca aposentada ou arquivada.
 *  - Nunca com 100% de integridade (não necessita revisão).
 *  - Nunca destruída/irrecuperável.
 *  - NUNCA confundir "indisponível para instalação por desgaste" com
 *    "não pode ser revisada": uma peça abaixo de 25% (limite de instalação)
 *    É justamente o melhor candidato a revisão. Por isso UNAVAILABLE entra
 *    como elegível — é o caso de uso principal, não a exceção.
 *  - Uma única revisão ativa por unidade física (o servidor também garante
 *    isso pelo índice da chave de idempotência + consulta de ordem existente).
 *
 * O custo e os pontos vêm SEMPRE de industrialPolicy (E1) — nenhuma
 * constante local, nenhuma fórmula reescrita. É o que garante o exemplo
 * canônico: Freios 44% → US$ 100.000 novos, US$ 54.800 de revisão, 1 ponto.
 */

import type { ChassisComponentCostKey } from '@/config/economyComponentCosts'
import {
  INDUSTRIAL_COMPONENT_TYPES,
  getRevisionPoints,
  getUnitFabricationCost,
  planComponentRevision,
  type RevisionPlan,
  type UnitRecoverability,
} from '@/services/industrialPolicy'
import type { PhysicalInventoryUnit } from '@/services/physicalComponentInventory'

/** Integridade devolvida por uma revisão concluída (E4.3A §3 e §8). */
export const REVISION_RESTORED_INTEGRITY_PCT = 100

export interface RevisionEligibility {
  eligible: boolean
  /** Motivo canônico quando NÃO elegível (pt-BR, para exibir direto). */
  reason?: string
}

/** True quando a família pertence às oito famílias industriais não-PU. */
export function isIndustrialFamily(
  componentType: string,
): componentType is ChassisComponentCostKey {
  return (INDUSTRIAL_COMPONENT_TYPES as readonly string[]).includes(componentType)
}

/**
 * Recuperabilidade da unidade física.
 *
 * Só a categoria ARCHIVED e o estado RETIRED saem como DESTROYED por
 * decisão: são irrecuperáveis por REGRA, não por desgaste. Integridade
 * zero também é tratada como destruída — uma peça a 0% não tem o que
 * restaurar. Tudo o mais (inclusive UNAVAILABLE, abaixo do limite de
 * instalação) é RECOVERABLE, que é exatamente a distinção que a E4.3A §2
 * manda não confundir.
 */
export function resolveUnitRecoverability(
  unit: Pick<PhysicalInventoryUnit, 'category' | 'conditionPct' | 'status'>,
): UnitRecoverability {
  if (unit.category === 'ARCHIVED') return 'DESTROYED'
  if (unit.category === 'RETIRED') return 'DESTROYED'
  if (unit.status === 'RETIRED') return 'DESTROYED'
  if (!Number.isFinite(unit.conditionPct) || unit.conditionPct <= 0) return 'DESTROYED'
  return 'RECOVERABLE'
}

/**
 * Elegibilidade de revisão de UMA unidade.
 *
 * `hasActiveRevision` vem da fila industrial já carregada: uma unidade com
 * ordem de revisão viva (não cancelada) não pode receber outra. Sem esse
 * dado, a interface oferece e o servidor recusa — por isso o parâmetro é
 * obrigatório, e não opcional com default silencioso.
 */
export function checkRevisionEligibility(params: {
  unit: PhysicalInventoryUnit
  componentType: string
  hasActiveRevision: boolean
  seasonClosed: boolean
}): RevisionEligibility {
  const { unit, componentType, hasActiveRevision, seasonClosed } = params

  if (seasonClosed) {
    return { eligible: false, reason: 'Temporada encerrada — banco em somente leitura.' }
  }
  if (!isIndustrialFamily(componentType)) {
    return {
      eligible: false,
      reason: 'Família fora da política industrial (unidades de potência).',
    }
  }
  if (
    unit.isInstalled ||
    unit.category === 'INSTALLED_CAR_1' ||
    unit.category === 'INSTALLED_CAR_2'
  ) {
    return {
      eligible: false,
      reason: 'Peça instalada no carro — remover antes de enviar para revisão.',
    }
  }
  if (unit.category === 'RETIRED' || unit.status === 'RETIRED') {
    return { eligible: false, reason: 'Peça aposentada — não pode ser revisada.' }
  }
  if (unit.category === 'ARCHIVED') {
    return { eligible: false, reason: 'Peça arquivada — não pode ser revisada.' }
  }
  if (resolveUnitRecoverability(unit) === 'DESTROYED') {
    return { eligible: false, reason: 'Peça destruída ou irrecuperável — não pode ser revisada.' }
  }
  if (unit.conditionPct >= REVISION_RESTORED_INTEGRITY_PCT) {
    return { eligible: false, reason: 'Integridade já em 100% — não necessita revisão.' }
  }
  if (hasActiveRevision) {
    return {
      eligible: false,
      reason: 'Esta unidade já possui uma revisão em andamento na fila industrial.',
    }
  }

  return { eligible: true }
}

/** Números apresentados no diálogo — todos vindos do motor canônico. */
export interface RevisionQuote {
  componentType: ChassisComponentCostKey
  unitFabricationCost: number
  revisionCost: number
  /** Economia absoluta em relação a fabricar uma unidade nova. */
  savings: number
  /** Economia percentual (0–100), arredondada. */
  savingsPct: number
  industrialPoints: number
  integrityBefore: number
  integrityAfter: number
  mileageKm: number
}

/**
 * Monta o orçamento de revisão para o diálogo.
 *
 * Reutiliza `planComponentRevision` (E1) — NÃO recalcula a fórmula aqui.
 * Se o motor considerar inelegível (100% ou destruída), devolve o motivo em
 * vez de um custo inventado.
 */
export function buildRevisionQuote(params: {
  componentType: ChassisComponentCostKey
  integrityPct: number
  mileageKm: number
  recoverability: UnitRecoverability
}): { quote: RevisionQuote } | { reason: string } {
  const plan: RevisionPlan = planComponentRevision({
    componentType: params.componentType,
    unit: { integrityPct: params.integrityPct, recoverability: params.recoverability },
  })

  if (!plan.eligible) {
    return { reason: plan.reason ?? 'Unidade não elegível para revisão.' }
  }

  const newUnitCost = getUnitFabricationCost(params.componentType)
  const savings = newUnitCost - plan.cost
  const savingsPct = newUnitCost > 0 ? Math.round((savings / newUnitCost) * 100) : 0

  return {
    quote: {
      componentType: params.componentType,
      unitFabricationCost: newUnitCost,
      revisionCost: plan.cost,
      savings,
      savingsPct,
      industrialPoints: getRevisionPoints(params.componentType),
      integrityBefore: params.integrityPct,
      integrityAfter: REVISION_RESTORED_INTEGRITY_PCT,
      mileageKm: params.mileageKm,
    },
  }
}

/**
 * Previsão de conclusão em ciclos. A capacidade por ciclo é
 * C = 2 + Fábrica + Estrutura Industrial e a fila é determinística — sem
 * consultar a fila real não há como prometer um GP. Por isso devolvemos o
 * texto honesto de "depende da fila" em vez de inventar uma data (E4.3A §3
 * diz "previsão de conclusão, QUANDO CALCULÁVEL").
 */
export function describeRevisionForecast(pointsOverCapacity: number | null): string | null {
  if (pointsOverCapacity === null || !Number.isFinite(pointsOverCapacity)) return null
  if (pointsOverCapacity <= 1) return 'Estimativa: conclui no próximo ciclo produtivo.'
  return `Estimativa: cerca de ${Math.ceil(pointsOverCapacity)} ciclos produtivos.`
}
