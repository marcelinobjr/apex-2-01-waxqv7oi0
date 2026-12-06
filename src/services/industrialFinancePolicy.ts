// APEX 2.01 — Engenharia V2, Etapa E3-A1: AUTORIZAÇÃO FINANCEIRA DE ORDENS INDUSTRIAIS.
//
// Módulo PURO (sem I/O): calcula e valida a autorização financeira das três
// modalidades da Política Industrial V1, a partir dos custos canônicos da
// configuração central (economyComponentCosts.ts) e das regras da Política
// Industrial V1 (industrialPolicy.ts — E1). Espelho obrigatório da
// implementação server-side em pocketbase/hooks/industrial_orders.js (rota
// authorize) — a equivalência é garantida pela suíte isolada E3-A.
//
// Regras fundamentais:
// - O cliente NUNCA informa custo, desconto, estado financeiro ou pontos
//   industriais: tudo é DERIVADO aqui e no servidor dos valores canônicos.
// - Fabricação: custo total = quantidade × custo unitário canônico.
// - Revisão: custo = custo da peça nova × (0,10 + 0,80 × desgaste),
//   desgaste = (100 − integridade%)/100, arredondado para dólares inteiros.
// - Emergencial: custo = custo da peça nova × 1,50 (sempre 1 unidade).
// - Não cobra novamente desenvolvimento de especificação já liberada: o
//   desenvolvimento (P&D) é pago na liberação da especificação — a ordem
//   industrial custa SOMENTE a fabricação/revisão, nunca o custo de spec.
// - Nenhum segundo ledger: a autorização consome cash_balance e
//   cost_cap_spent do estado da carreira, com recibo em career_receipts,
//   DENTRO da MESMA transação da gravação da ordem.

import {
  INDUSTRIAL_COMPONENT_TYPES,
  getUnitFabricationCost,
  getFabricationPoints,
  getRevisionPoints,
  computeRevisionCost,
  computeWear,
} from '@/services/industrialPolicy'
import type { ChassisComponentCostKey } from '@/config/economyComponentCosts'
import type { IndustrialFinanceState, IndustrialOrderState } from '@/services/industrialStates'
import { INDUSTRIAL_ORDER_STATES, INDUSTRIAL_FINANCE_STATES } from '@/services/industrialStates'

// Modalidades de autorização (espelho das operações do hook industrial_orders).
export const INDUSTRIAL_FINANCE_OPERATIONS = [
  'FABRICATION',
  'REVISION',
  'EMERGENCY_FABRICATION',
] as const
export type IndustrialFinanceOperation = (typeof INDUSTRIAL_FINANCE_OPERATIONS)[number]

export function isIndustrialFinanceOperation(value: unknown): value is IndustrialFinanceOperation {
  return (
    typeof value === 'string' &&
    (INDUSTRIAL_FINANCE_OPERATIONS as readonly string[]).includes(value)
  )
}

// ============================== CÁLCULOS PUROS ==============================

/** Custo unitário canônico de UMA unidade, pela modalidade (política V1). */
export function computeIndustrialUnitCost(
  operation: IndustrialFinanceOperation,
  componentType: ChassisComponentCostKey,
  integrityPct = 100,
): number {
  if (operation === 'REVISION') {
    return computeRevisionCost({ componentType, integrityPct })
  }
  if (operation === 'EMERGENCY_FABRICATION') {
    return Math.round(getUnitFabricationCost(componentType) * 1.5)
  }
  return getUnitFabricationCost(componentType)
}

/** Custo TOTAL da ordem (fabricação: quantidade × unitário; revisão e emergencial = 1 unidade). */
export function computeIndustrialTotalCost(
  operation: IndustrialFinanceOperation,
  componentType: ChassisComponentCostKey,
  quantity: number,
  integrityPct = 100,
): number {
  const qty = operation === 'FABRICATION' ? normalizeQuantity(quantity) : 1
  return computeIndustrialUnitCost(operation, componentType, integrityPct) * qty
}

/** Pontos industriais exigidos pela ordem (política V1 — revisão usa pontos próprios). */
export function computeIndustrialPoints(
  operation: IndustrialFinanceOperation,
  componentType: ChassisComponentCostKey,
  quantity: number,
): number {
  const pointsPerUnit =
    operation === 'REVISION'
      ? getRevisionPoints(componentType)
      : getFabricationPoints(componentType)
  const qty = operation === 'FABRICATION' ? normalizeQuantity(quantity) : 1
  return pointsPerUnit * qty
}

/** Desgaste canônico da unidade (delegado à política V1). */
export function industrialWear(integrityPct: number): number {
  return computeWear(integrityPct)
}

function normalizeQuantity(quantity: number): number {
  const q = Math.floor(Number(quantity))
  if (!Number.isInteger(q) || q < 1 || q > 24) {
    throw new Error(`Quantidade inválida para autorização financeira: ${quantity}.`)
  }
  return q
}

// ======================== VALIDAÇÕES PRÉ-AUTORIZAÇÃO ========================

/** Entrada mínima da requisição (o cliente nunca manda custo/estado/pontos). */
export interface IndustrialFinanceRequest {
  operation: IndustrialFinanceOperation
  componentType: ChassisComponentCostKey
  quantity: number
  integrityPct?: number
  hasReleasedSpecification: boolean
  specificationFamilyMatches: boolean
  /** Revisão: unidade existe, mesma família, não aposentada e integridade < 100. */
  unitEligible: boolean
  /** Revisão: já existe revisão ativa da mesma unidade (proibido). */
  unitHasActiveRevision: boolean
  /** Emergencial: 1 por equipe/GP respeitado E sem reserva elegível da família. */
  emergencyAllowed: boolean
  cashBalance: number
  costCapSpent: number
  costCapLimit: number
  /** Gate: RD_SPECIFICATIONS_ENABLED / INDUSTRIAL_ORDERS_ENABLED (server-side). */
  industrialEnabled: boolean
}

export type IndustrialFinanceRejection =
  | 'GATE_DESATIVADO'
  | 'OPERACAO_INVALIDA'
  | 'FAMILIA_INVALIDA'
  | 'QUANTIDADE_INVALIDA'
  | 'SPECIFICACAO_EXIGIDA'
  | 'SPECIFICACAO_INCOMPATIVEL'
  | 'UNIDADE_INELEGIVEL'
  | 'REVISAO_SIMULTANEA'
  | 'EMERGENCIAL_INDISPONIVEL'
  | 'SALDO_INSUFICIENTE'
  | 'TETO_INSUFICIENTE'

export interface IndustrialFinanceDecision {
  authorized: boolean
  rejection?: IndustrialFinanceRejection
  unitCost: number
  totalCost: number
  pointsRequired: number
}

/** Mensagens em pt-BR com terminologia APEX (padrão APEX-I18N-ERRORS). */
export const INDUSTRIAL_FINANCE_REJECTION_MESSAGES: Record<IndustrialFinanceRejection, string> = {
  GATE_DESATIVADO:
    'Operações industriais estão DESATIVADAS nesta temporada: nenhuma ordem real é autorizada enquanto a engenharia V2 estiver desativada.',
  OPERACAO_INVALIDA: 'Operação industrial inválida.',
  FAMILIA_INVALIDA: 'Família de componente inválida ou fora da Política Industrial V1.',
  QUANTIDADE_INVALIDA: 'Quantidade inválida: solicite de 1 a 24 unidades por ordem.',
  SPECIFICACAO_EXIGIDA:
    'Fabricação emergencial exige a especificação técnica previamente liberada.',
  SPECIFICACAO_INCOMPATIVEL:
    'A especificação não pertence a esta equipe/temporada ou à família informada.',
  UNIDADE_INELEGIVEL: 'Unidade física inelegível para revisão nesta carreira.',
  REVISAO_SIMULTANEA:
    'Já existe uma revisão ativa para esta unidade física — revisões simultâneas da mesma peça não são permitidas.',
  EMERGENCIAL_INDISPONIVEL:
    'A equipe já utilizou sua fabricação emergencial neste GP (limite de 1 por GP).',
  SALDO_INSUFICIENTE: 'Saldo de caixa insuficiente para autorizar esta ordem industrial.',
  TETO_INSUFICIENTE:
    'O teto orçamentário não comporta esta ordem industrial (consumo de teto excedido).',
}

/**
 * Validação COMPLETA pré-autorização (espelho puro). A parte crítica — saldo,
 * teto, unicidade da ordem e da emergencial — é REVALIDADA DENTRO da transação
 * no servidor; aqui fica a decisão consultiva com os mesmos critérios.
 */
export function evaluateIndustrialFinanceAuthorization(
  req: IndustrialFinanceRequest,
): IndustrialFinanceDecision {
  const reject = (r: IndustrialFinanceRejection): IndustrialFinanceDecision => ({
    authorized: false,
    rejection: r,
    unitCost: 0,
    totalCost: 0,
    pointsRequired: 0,
  })

  // 0) GATE — nenhum parâmetro do cliente contorna o bloqueio.
  if (!req.industrialEnabled) return reject('GATE_DESATIVADO')

  if (!isIndustrialFinanceOperation(req.operation)) return reject('OPERACAO_INVALIDA')
  if (!(INDUSTRIAL_COMPONENT_TYPES as readonly string[]).includes(req.componentType)) {
    return reject('FAMILIA_INVALIDA')
  }

  const q = Math.floor(Number(req.quantity))
  if (!Number.isInteger(q) || q < 1 || q > 24) return reject('QUANTIDADE_INVALIDA')
  const quantity = req.operation === 'FABRICATION' ? q : 1

  // 1) Especificação liberada quando aplicável e compatível.
  if (req.operation === 'EMERGENCY_FABRICATION' && !req.hasReleasedSpecification) {
    return reject('SPECIFICACAO_EXIGIDA')
  }
  if (req.hasReleasedSpecification && !req.specificationFamilyMatches) {
    return reject('SPECIFICACAO_INCOMPATIVEL')
  }

  // 2) Elegibilidade da unidade física (revisão) e restrições da emergencial.
  if (req.operation === 'REVISION') {
    if (!req.unitEligible) return reject('UNIDADE_INELEGIVEL')
    if (req.unitHasActiveRevision) return reject('REVISAO_SIMULTANEA')
  }
  if (req.operation === 'EMERGENCY_FABRICATION' && !req.emergencyAllowed) {
    return reject('EMERGENCIAL_INDISPONIVEL')
  }

  // 3) Custos canônicos (nunca informados pelo cliente).
  const integrity = Math.min(100, Math.max(0, Number(req.integrityPct ?? 100)))
  let unitCost: number
  try {
    unitCost = computeIndustrialUnitCost(req.operation, req.componentType, integrity)
  } catch {
    return reject('FAMILIA_INVALIDA')
  }
  const totalCost = unitCost * quantity
  const pointsRequired = computeIndustrialPoints(req.operation, req.componentType, quantity)

  // 4) Saldo suficiente e teto orçamentário suficiente.
  if (Number(req.cashBalance) < totalCost) return reject('SALDO_INSUFICIENTE')
  if (Number(req.costCapLimit) - Number(req.costCapSpent) < totalCost) {
    return reject('TETO_INSUFICIENTE')
  }

  return { authorized: true, unitCost, totalCost, pointsRequired }
}

// ============================ ESTADO FINANCEIRO =============================

/** Estado financeiro inicial da ordem (nasce aguardando autorização). */
export const INDUSTRIAL_FINANCE_INITIAL_STATE: IndustrialFinanceState = 'PENDENTE'

/** Estado financeiro após a autorização (débito integral + teto + recibo). */
export const INDUSTRIAL_FINANCE_AUTHORIZED_STATE: IndustrialFinanceState = 'AUTORIZADA'

/** Estado da ordem após a autorização: encaminhamento à fila industrial. */
export const INDUSTRIAL_POST_AUTHORIZATION_STATE: IndustrialOrderState = 'NA_FILA'

/** Espelho tipado das listas canônicas de industrialStates.ts (comparação server/client). */
export const INDUSTRIAL_FINANCE_STATES_MIRROR = INDUSTRIAL_FINANCE_STATES
export const INDUSTRIAL_ORDER_STATES_MIRROR = INDUSTRIAL_ORDER_STATES

/** Chave de idempotência do RECIBO financeiro em career_receipts — inequivocamente ligada à ordem de origem. */
export function buildIndustrialFinanceReceiptKey(orderIdempotencyKey: string): string {
  return 'FIN#' + orderIdempotencyKey
}

/** Recibo inequívoco: referência à ordem de origem + chave de idempotência. */
export function buildIndustrialFinanceReceiptPayload(input: {
  orderId: string
  orderKey: string
  operation: IndustrialFinanceOperation
  componentType: ChassisComponentCostKey
  quantity: number
  unitCost: number
  totalCost: number
  seasonYear: number
  requestGpId: string
}): Record<string, unknown> {
  return {
    origin: 'industrial_orders',
    order_id: input.orderId,
    order_idempotency_key: input.orderKey,
    operation: input.operation,
    component_type: input.componentType,
    quantity: input.quantity,
    unit_cost_authorized: input.unitCost,
    total_cost_authorized: input.totalCost,
    season_year: input.seasonYear,
    request_gp_id: input.requestGpId || 'NOROUND',
  }
}
