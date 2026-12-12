// Helpers de apresentação da página Finanças & Teto.
// APENAS formatação/classificação de dados já existentes — nenhuma regra econômica aqui.
import type { CareerReceiptRecord, CareerStateRecord } from '@/services/career'
import type { SponsorContract } from '@/services/sponsorRevenueService'

export function fmtM(usd: number): string {
  const v = Number(usd) || 0
  return `US$ ${(v / 1_000_000).toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} M`
}

export function fmtSignedM(usd: number): string {
  const v = Number(usd) || 0
  return `${v > 0 ? '+' : v < 0 ? '−' : ''}${fmtM(Math.abs(v))}`
}

export function fmtSmart(usd: number): string {
  const v = Number(usd) || 0
  const abs = Math.abs(v)
  if (abs >= 1_000_000) return fmtM(v)
  if (abs >= 1_000)
    return `US$ ${(v / 1_000).toLocaleString('pt-BR', { maximumFractionDigits: 0 })} mil`
  return `US$ ${v.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}`
}

export function paymentFrequencyLabel(f?: string): string {
  switch (f) {
    case 'PER_RACE':
      return 'Por corrida'
    case 'MONTHLY':
      return 'Mensal'
    case 'PER_SEASON':
      return 'Por temporada'
    default:
      return 'Não informado'
  }
}

export function sponsorStatusLabel(s?: string): string {
  switch (s) {
    case 'ACTIVE':
      return 'Ativo'
    case 'PENDING':
      return 'Pendente'
    case 'EXPIRED':
      return 'Expirado'
    case 'TERMINATED':
      return 'Encerrado'
    default:
      return 'Não informado'
  }
}

export function proposalStatusLabel(s: string, expired: boolean): string {
  if (expired || s === 'EXPIRED') return 'Expirada'
  switch (s) {
    case 'OPEN':
      return 'Disponível'
    case 'ACCEPTED':
      return 'Aceita'
    case 'REJECTED':
      return 'Recusada'
    default:
      return 'Em análise'
  }
}

export function riskProfileLabel(r?: string): string {
  switch (r) {
    case 'CONSERVATIVE':
      return 'Conservador'
    case 'BALANCED':
      return 'Equilibrado'
    case 'AGGRESSIVE':
      return 'Agressivo'
    default:
      return 'Não informado'
  }
}

/**
 * Anualização do valor fixo de um contrato respeitando a frequência de pagamento
 * e a janela de vigência (não fixa 24 GPs nem 12 meses). Retorna null quando
 * não há dados suficientes para calcular (ex.: por corrida sem janela e sem
 * total de etapas da temporada).
 */
export function annualizeContract(c: SponsorContract, totalRounds: number | null): number | null {
  if (!c) return null
  const fixed = Number(c.fixedPaymentUsd || 0)
  switch (c.paymentFrequency) {
    case 'PER_RACE': {
      let races: number | null = null
      if (c.startRound && c.endRound) races = c.endRound - c.startRound + 1
      else if (totalRounds && totalRounds > 0) races = totalRounds
      return races == null ? null : fixed * races
    }
    case 'MONTHLY':
      return fixed * 12
    case 'PER_SEASON':
      return fixed
    default:
      return null
  }
}

export function contractValidityLabel(c: SponsorContract): string {
  if (c.startRound && c.endRound) return `Etapas ${c.startRound} a ${c.endRound}`
  if (c.startMonth && c.endMonth) return `Meses ${c.startMonth} a ${c.endMonth}`
  if (c.season_year) return `Temporada ${c.season_year}`
  return 'Vigência não informada'
}

// (annualizeContract acima permanece a variante local deste módulo; a variante
// usada pelas abas é a de financesModel.ts, com nota de annualização.)

// ------------------------------------------------------------------
// Resumo financeiro canônico (fonte única para sidebar e abas).
// cash_balance é SALDO BRUTO: caixa disponível = bruto − reservado,
// subtraído uma única vez.
// ------------------------------------------------------------------
export interface FinancesSummary {
  grossCash: number
  reservedCash: number
  availableCash: number
  capBudget: number
  capSpent: number
  capReserved: number
  marginBeforeReserves: number
  marginEffective: number
  baseIncomeAnnual: number
}

export function buildFinancesSummary(state: CareerStateRecord): FinancesSummary {
  const grossCash = Number(state.cash_balance || 0)
  const reservedCash = Number(state.reserved_cash || 0)
  const capBudget = Number(state.cost_cap_budget || 0)
  const capSpent = Number(state.cost_cap_spent || 0)
  const capReserved = Number(state.reserved_cost_cap || 0)
  const marginBeforeReserves = capBudget - capSpent
  return {
    grossCash,
    reservedCash,
    availableCash: grossCash - reservedCash,
    capBudget,
    capSpent,
    capReserved,
    marginBeforeReserves,
    marginEffective: marginBeforeReserves - capReserved,
    baseIncomeAnnual: Number(state.sponsor_income_annual || 0),
  }
}

// ------------------------------------------------------------------
// Extrato: leitura/classificação de recibos (sem criar lançamentos).
// ------------------------------------------------------------------
export type MovementKind =
  | 'receita'
  | 'despesa'
  | 'reserva'
  | 'consumo_reserva'
  | 'liberacao'
  | 'evento'

export interface ReceiptReading {
  kind: MovementKind
  movement: string
  amount: number
  cashDelta: number | null
  capConsumed: number
  capReserved: number
  capReleased: number
  financial: boolean
}

function num(v: unknown): number {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

export function readReceipt(r: CareerReceiptRecord): ReceiptReading {
  const p = (r.payload || {}) as Record<string, any>
  const income = num(p.income)
  const cost = num(p.cost)
  const hasCashBounds = p.previousCash !== undefined && p.newCash !== undefined

  if (r.action_type === 'FINANCE_RESERVE') {
    const cashRes = p.costCash !== undefined ? num(p.costCash) : num(p.amount)
    const capRes =
      p.costCap !== undefined ? num(p.costCap) : p.source === 'RD_V2' ? num(p.amount) : 0
    return {
      kind: 'reserva',
      movement: 'Valor reservado',
      amount: Math.max(cashRes, capRes),
      cashDelta: hasCashBounds ? num(p.newCash) - num(p.previousCash) : null,
      capConsumed: 0,
      capReserved: capRes,
      capReleased: 0,
      financial: true,
    }
  }
  if (r.action_type === 'FINANCE_COMMIT') {
    const cashCost = p.costCash !== undefined ? num(p.costCash) : num(p.cost)
    const capCost = p.costCap !== undefined ? num(p.costCap) : 0
    return {
      kind: 'consumo_reserva',
      movement: 'Despesa realizada (consumo de reserva)',
      amount: Math.max(cashCost, capCost),
      cashDelta: hasCashBounds ? num(p.newCash) - num(p.previousCash) : -cashCost,
      capConsumed: capCost,
      capReserved: 0,
      capReleased: 0,
      financial: true,
    }
  }
  if (r.action_type === 'FINANCE_RELEASE') {
    const releasedCash = p.releasedCash !== undefined ? num(p.releasedCash) : num(p.costCash)
    const releasedCap = p.releasedCostCap !== undefined ? num(p.releasedCostCap) : num(p.costCap)
    return {
      kind: 'liberacao',
      movement: 'Reserva liberada (não é receita)',
      amount: Math.max(releasedCash, releasedCap),
      cashDelta: hasCashBounds ? num(p.newCash) - num(p.previousCash) : null,
      capConsumed: 0,
      capReserved: 0,
      capReleased: Math.max(releasedCash, releasedCap),
      financial: true,
    }
  }
  if (income > 0 && cost <= 0) {
    return {
      kind: 'receita',
      movement: 'Receita recebida',
      amount: income,
      cashDelta: hasCashBounds ? num(p.newCash) - num(p.previousCash) : income,
      capConsumed: 0,
      capReserved: 0,
      capReleased: 0,
      financial: true,
    }
  }
  if (cost > 0) {
    const countsCap = p.countsAgainstCostCap !== false
    return {
      kind: 'despesa',
      movement: 'Despesa realizada',
      amount: cost,
      cashDelta: hasCashBounds ? num(p.newCash) - num(p.previousCash) : -cost,
      capConsumed: countsCap ? cost : 0,
      capReserved: 0,
      capReleased: 0,
      financial: true,
    }
  }
  return {
    kind: 'evento',
    movement: 'Registro de evento (sem efeito financeiro)',
    amount: 0,
    cashDelta: hasCashBounds ? num(p.newCash) - num(p.previousCash) : null,
    capConsumed: 0,
    capReserved: 0,
    capReleased: 0,
    financial: false,
  }
}

export function movementCategoryLabel(r: CareerReceiptRecord): string {
  const kind = readReceipt(r).kind
  switch (kind) {
    case 'receita':
      return 'Receita recebida'
    case 'despesa':
      return 'Despesa realizada'
    case 'reserva':
      return 'Valor reservado'
    case 'consumo_reserva':
      return 'Consumo de reserva'
    case 'liberacao':
      return 'Reserva liberada'
    default:
      return 'Registro de evento'
  }
}

export function receiptStatusLabel(s: string): string {
  switch (s) {
    case 'EXECUTED':
      return 'Executado'
    case 'RESERVED':
      return 'Reservado'
    case 'REVERTED':
      return 'Estornado'
    case 'VOIDED':
      return 'Anulado'
    default:
      return 'Situação não informada'
  }
}

export function receiptDescription(r: CareerReceiptRecord): string {
  const p = (r.payload || {}) as Record<string, any>
  if (p.description) return String(p.description)
  switch (r.action_type) {
    case 'SPONSOR_ANNUAL_INCOME':
      return 'Receita-base anual da equipe'
    case 'SPONSOR_RACE_PAYMENT':
      return 'Patrocínio — pagamento por corrida'
    case 'SPONSOR_BONUS_PAYMENT':
      return 'Bônus de patrocinador por desempenho'
    case 'SPONSOR_MONTHLY_PAYMENT':
      return 'Patrocínio — pagamento mensal'
    case 'SPONSOR_CONTRACT_FORMALIZED':
      return 'Formalização de contrato comercial'
    case 'FINANCE_RESERVE':
      return p.source === 'RD_V2' ? 'Reserva de projeto de P&D' : 'Reserva financeira'
    case 'FINANCE_COMMIT':
      return 'Confirmação de reserva como despesa'
    case 'FINANCE_RELEASE':
      return 'Liberação de reserva (cancelamento)'
    case 'FIA_PRIZE_MONEY':
    case 'FIA_PRIZE_MONEY_TABLE':
    case 'PRIZE_MONEY':
      return 'Premiação de campeonato'
    case 'DRIVER_CONTRACT_UPDATED':
      return 'Atualização de contrato de piloto'
    case 'FACILITY_UPGRADE':
      return 'Melhoria de instalação da equipe'
    case 'RD_FABRICATION_ORDER':
      return 'Encomenda de fabricação'
    default:
      if (r.action_type.startsWith('REVENUE_')) return 'Receita comercial realizada'
      if (r.action_type.startsWith('SPONSOR')) return 'Movimentação de patrocínio'
      if (r.action_type.startsWith('RD_')) return 'Operação de P&D'
      return 'Registro de operação da carreira'
  }
}

export const REVENUE_CATEGORY_LABELS: Record<string, string> = {
  MERCHANDISING: 'Merchandising',
  HOSPITALITY: 'Hospitality & Paddock',
  LICENSING: 'Licenciamento',
  COMMERCIAL_EVENTS: 'Eventos comerciais',
  OWNER_INVESTMENT: 'Aporte do proprietário',
  TECHNICAL_REVENUE: 'Receita técnica',
  OTHER_INCOME: 'Outras receitas',
  PRIZE_MONEY: 'Premiação',
}
