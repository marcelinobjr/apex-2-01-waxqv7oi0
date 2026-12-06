// APEX 2.01 — ENGENHARIA V2 — ETAPA E3-A
// Política FINANCEIRA Industrial V1 (aprovada pelo proprietário).
// Camada pura — sem I/O, sem dependência de PocketBase/PB SDK.
// Reutiliza: industrialPolicy (custos canônicos de fabricação via
// economyComponentCosts), industrialStates (estados da ordem).
// NUNCA aceitar preços/descontos do cliente: o backend deriva tudo.
import {
  CHASSIS_COMPONENT_FABRICATION_REFERENCE_COSTS,
  INDUSTRIAL_FABRICATION_COMPONENTS,
  type IndustrialFabricationComponentId,
} from '@/config/economyComponentCosts'
import type { IndustrialOrderKind } from './industrialStates'

// ---------------------------------------------------------------------------
// Fórmulas da Política Financeira Industrial V1 (cânone)
// ---------------------------------------------------------------------------
// Fabricação convencional : quantidade × custo unitário canônico
// Revisão industrial      : unitário novo × (0,10 + 0,80 × desgaste)
//                           desgaste = (100 − integridade %) / 100
//                           arredondado para dólares inteiros
// Fabricação emergencial  : unitário canônico × 1,50
// Estorno                 : valor exato lançado na autorização

export const INDUSTRIAL_EMERGENCY_MULTIPLIER = 1.5
export const INDUSTRIAL_REVIEW_BASE_FRACTION = 0.1
export const INDUSTRIAL_REVIEW_WEAR_FRACTION = 0.8

// Natureza financeira de cada lançamento (campo "nature" do payload do ledger)
export type IndustrialFinanceNature =
  | 'industrial_fabrication'
  | 'industrial_review'
  | 'industrial_emergency_fabrication'
  | 'industrial_refund'

export const INDUSTRIAL_FINANCE_NATURE_LABELS: Record<IndustrialFinanceNature, string> = {
  industrial_fabrication: 'Fabricação industrial',
  industrial_review: 'Revisão industrial',
  industrial_emergency_fabrication: 'Fabricação emergencial',
  industrial_refund: 'Estorno industrial',
}

/** Mapa natureza → categoria do ledger financeiro canônico. */
export function industrialFinanceCategoryFor(nature: IndustrialFinanceNature): string {
  // Reutiliza categorias semanticamente adequadas do ledger existente.
  switch (nature) {
    case 'industrial_fabrication':
      return 'chassis_fabrication'
    case 'industrial_review':
      return 'chassis_fabrication'
    case 'industrial_emergency_fabrication':
      return 'emergency_chassis_fabrication'
    case 'industrial_refund':
      return 'refund'
  }
}

// ---------------------------------------------------------------------------
// Custos unitários canônicos (única fonte: economyComponentCosts.ts)
// ---------------------------------------------------------------------------
export function industrialUnitCost(componentId: IndustrialFabricationComponentId): number {
  if (INDUSTRIAL_FABRICATION_COMPONENTS.includes(componentId)) {
    const cost = CHASSIS_COMPONENT_FABRICATION_REFERENCE_COSTS[componentId]
    if (typeof cost === 'number' && Number.isFinite(cost) && cost > 0) return cost
  }
  throw new Error(`APEX-IND-FIN-01: custo unitário canônico inexistente para ${componentId}`)
}

// ---------------------------------------------------------------------------
// Cálculo do valor da ordem — chamado SOMENTE no backend/hook
// ---------------------------------------------------------------------------
export interface IndustrialFinanceInput {
  kind: IndustrialOrderKind
  componentId: string
  quantity: number
  /** Integridade da unidade física em % (0–100) — obrigatória para revisão. */
  integrityPct?: number | null
  /** Desgaste explícito em % (0–100), quando a unidade reporta desgaste em vez de integridade. */
  wearPct?: number | null
}

export interface IndustrialFinanceCalculation {
  kind: IndustrialOrderKind
  componentId: string
  quantity: number
  unitCost: number
  /** Valor integral a debitar na autorização, em dólares inteiros. */
  totalCost: number
  /** Fração da Política Financeira aplicada (diagnóstico/ledger). */
  formula: string
}

function roundToWholeDollars(value: number): number {
  // Arredondamento canônico: half-up, para dólares inteiros.
  return Math.round(value + Number.EPSILON)
}

/**
 * Deriva o custo total da ordem pelas fórmulas da Política Financeira
 * Industrial V1. Lança erro pt-BR/APEX quando os parâmetros não permitem
 * derivar o valor (nunca aceitar valor vindo do cliente).
 */
export function calculateIndustrialOrderCost(
  input: IndustrialFinanceInput,
): IndustrialFinanceCalculation {
  const { kind, componentId, quantity } = input

  if (quantity === null || quantity === undefined || !Number.isFinite(quantity) || quantity <= 0) {
    throw new Error('APEX-IND-FIN-02: quantidade inválida para o cálculo financeiro da ordem.')
  }

  const unitCost = industrialUnitCost(componentId as IndustrialFabricationComponentId)

  switch (kind) {
    case 'FABRICACAO': {
      const totalCost = roundToWholeDollars(unitCost * quantity)
      return { kind, componentId, quantity, unitCost, totalCost, formula: 'unitario × quantidade' }
    }
    case 'REVISAO': {
      if (input.integrityPct === null || input.integrityPct === undefined) {
        throw new Error('APEX-IND-FIN-03: revisão exige a integridade da unidade física.')
      }
      const integrity = Number(input.integrityPct)
      if (!Number.isFinite(integrity) || integrity < 0 || integrity > 100) {
        throw new Error('APEX-IND-FIN-04: integridade da unidade fora do intervalo 0–100.')
      }
      const wear = (100 - integrity) / 100
      const fraction = INDUSTRIAL_REVIEW_BASE_FRACTION + INDUSTRIAL_REVIEW_WEAR_FRACTION * wear
      const totalCost = roundToWholeDollars(unitCost * fraction)
      return {
        kind,
        componentId,
        quantity,
        unitCost,
        totalCost,
        formula: 'unitário novo × (0,10 + 0,80 × desgaste)',
      }
    }
    case 'EMERGENCIAL': {
      const totalCost = roundToWholeDollars(unitCost * INDUSTRIAL_EMERGENCY_MULTIPLIER)
      return { kind, componentId, quantity, unitCost, totalCost, formula: 'unitário × 1,50' }
    }
    default:
      throw new Error('APEX-IND-FIN-05: natureza de ordem industrial desconhecida.')
  }
}

// ---------------------------------------------------------------------------
// Regras de cancelamento (Política Financeira Industrial V1)
// ---------------------------------------------------------------------------
export type IndustrialCancelWindow = 'ANTES_DO_INICIO' | 'APOS_INICIO'

export interface IndustrialCancelDecision {
  allowed: boolean
  /** true quando já existe pagamento autorizado → estorno integral. */
  refundDue: boolean
  refundAmount: number
  reason: string
}

/**
 * Decide a janela de cancelamento. Qualquer progresso (pontos consumidos,
 * unidade concluída/entregue) fecha a janela ANTES_DO_INICIO.
 */
export function evaluateIndustrialCancel(params: {
  orderStatus: string
  financialStatus: string
  pointsConsumed: number
  unitsCompleted: number
  unitsDelivered: number
}): IndustrialCancelDecision {
  const { orderStatus, financialStatus, pointsConsumed, unitsCompleted, unitsDelivered } = params

  if (orderStatus === 'CANCELADA') {
    return {
      allowed: false,
      refundDue: false,
      refundAmount: 0,
      reason: 'APEX-IND-FIN-06: ordem já está CANCELADA.',
    }
  }
  if (orderStatus === 'CONCLUIDA' || unitsCompleted > 0 || unitsDelivered > 0) {
    return {
      allowed: false,
      refundDue: false,
      refundAmount: 0,
      reason: 'APEX-IND-FIN-07: ordem com unidade concluída/entregue não pode ser cancelada.',
    }
  }
  if (pointsConsumed > 0) {
    return {
      allowed: false,
      refundDue: false,
      refundAmount: 0,
      reason: 'APEX-IND-FIN-08: ordem com progresso de produção não pode ser cancelada.',
    }
  }

  const refundDue = financialStatus === 'PAGA'
  return {
    allowed: true,
    refundDue,
    refundAmount: refundDue ? -1 : 0, // valor real preenchido pelo hook a partir da ordem
    reason: refundDue
      ? 'Cancelamento antes do início com estorno integral.'
      : 'Cancelamento antes do início sem pagamento.',
  }
}
