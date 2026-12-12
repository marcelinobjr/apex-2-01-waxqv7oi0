import type {
  CareerReceiptRecord,
  CareerRecord,
  CareerStateRecord,
  ContractsLedger,
} from '@/services/career'
import type { SponsorContract } from '@/services/sponsorRevenueService'
import type { SponsorProposal } from '@/services/sponsorNegotiationService'

export const RECEIPT_PAGE_LIMIT = 300

export interface FinanceSnapshot {
  career: CareerRecord
  state: CareerStateRecord
  receipts: CareerReceiptRecord[]
  receiptsTotal: number
  sponsorContracts: SponsorContract[]
  sponsorProposals: SponsorProposal[]
  currentRound: number
}

export interface FinanceTotals {
  grossCash: number
  reservedCash: number
  availableCash: number
  capBudget: number
  capSpent: number
  reservedCap: number
  capCommitted: number
  capEffectiveMargin: number
  baseIncomeAnnual: number
  contractsFixedAnnual: number
  bonusRealized: number
  championshipRealized: number
  otherRealized: number
  salariesAnnual: number
}

export interface CommercialRow {
  id: string
  sponsorName: string
  status: string
  typeLabel: string
  frequencyLabel: string
  fixedPaymentUsd: number
  fixedAnnualUsd: number | null
  annualizationNote: string
  startLabel: string
  endLabel: string
  bonuses: { description: string; rewardUsd: number }[]
}

const FREQUENCY_LABELS: Record<SponsorContract['paymentFrequency'], string> = {
  PER_RACE: 'Por corrida',
  MONTHLY: 'Mensal',
  PER_SEASON: 'Por temporada',
}

const FREQUENCY_ROUNDS: Record<SponsorContract['paymentFrequency'], number> = {
  PER_RACE: 24,
  MONTHLY: 12,
  PER_SEASON: 1,
}

export function annualizeContract(contract: SponsorContract, careerYear: number) {
  const freq = contract.paymentFrequency
  let perPeriodUsd = 0
  let periods = 0
  let note = ''

  if (freq === 'PER_RACE' && contract.startRound && contract.endRound) {
    perPeriodUsd = contract.fixedPaymentUsd
    periods = contract.endRound - contract.startRound + 1
    note = `${contract.startRound} → ${contract.endRound} GPs (calendário da carreira)`
    return { perPeriodUsd, periods, annual: perPeriodUsd * periods, note }
  }

  if (freq === 'PER_SEASON') {
    perPeriodUsd = contract.fixedPaymentUsd
    periods = 1
    note = 'Parcela única por temporada'
    return { perPeriodUsd, periods, annual: perPeriodUsd * periods, note }
  }

  if (freq === 'MONTHLY' && contract.startRound && contract.endRound) {
    perPeriodUsd = contract.fixedPaymentUsd
    periods = contract.endRound - contract.startRound + 1
    note = `${contract.startRound} → ${contract.endRound} meses do calendário`
    return { perPeriodUsd, periods, annual: perPeriodUsd * periods, note }
  }

  perPeriodUsd = contract.fixedPaymentUsd
  periods = FREQUENCY_ROUNDS[freq]
  note = `Equivalente ${periods} pagamentos de ${formatUsdCompact(perPeriodUsd)} (frequência ${FREQUENCY_LABELS[freq]})`
  return { perPeriodUsd, periods, annual: perPeriodUsd * periods, note }
}

export function toCommercialRow(contract: SponsorContract, careerYear: number): CommercialRow {
  const a = annualizeContract(contract, careerYear)
  return {
    id: contract.id,
    sponsorName: contract.sponsorName,
    status: contract.status === 'ACTIVE' ? 'Ativo' : contract.status,
    typeLabel: contract.type === 'MAIN' ? 'Patrocinador principal' : 'Patrocinador secundário',
    frequencyLabel: FREQUENCY_LABELS[contract.paymentFrequency] ?? contract.paymentFrequency,
    fixedPaymentUsd: contract.fixedPaymentUsd,
    fixedAnnualUsd: a.annual,
    annualizationNote: a.note,
    startLabel:
      contract.paymentFrequency === 'PER_SEASON' || !contract.startRound
        ? `Temporada ${careerYear}`
        : contract.paymentFrequency === 'MONTHLY'
          ? `Mês ${contract.startRound}`
          : `GP ${contract.startRound}`,
    endLabel:
      contract.paymentFrequency === 'PER_SEASON' || !contract.endRound
        ? `Temporada ${careerYear + (contract.durationYears || 1) - 1}`
        : contract.paymentFrequency === 'MONTHLY'
          ? `Mês ${contract.endRound}`
          : `GP ${contract.endRound}`,
    bonuses: contract.bonuses.map((b) => ({
      description: b.description,
      rewardUsd: b.rewardUsd,
    })),
  }
}

export function computeTotals(
  state: CareerStateRecord,
  receipts: CareerReceiptRecord[],
): FinanceTotals {
  const grossCash = Number(state.cash_balance || 0)
  const reservedCash = Number(state.reserved_cash || 0)
  const capBudget = Number(state.cost_cap_budget || 0)
  const capSpent = Number(state.cost_cap_spent || 0)
  const reservedCap = Number(state.reserved_cost_cap || 0)

  let bonusRealized = 0
  let championshipRealized = 0
  let otherRealized = 0
  for (const r of receipts) {
    const p = (r.payload || {}) as Record<string, unknown>
    const income = Number(p.income ?? p.amountUsd ?? 0)
    if (!Number.isFinite(income) || income <= 0) continue
    const t = r.action_type
    if (t === 'SPONSOR_BONUS_PAYMENT' || t === 'SPONSOR_RACE_PAYMENT') {
      bonusRealized += income
    } else if (t === 'FIA_PRIZE_MONEY' || t === 'PRIZE_MONEY' || t === 'FIA_PRIZE_MONEY_TABLE') {
      championshipRealized += income
    } else if (t.startsWith('REVENUE_')) {
      otherRealized += income
    }
  }

  const ledger = (state.contracts_ledger || {}) as ContractsLedger
  const salariesAnnual =
    Number(ledger.driver1?.salaryAnnual || 0) + Number(ledger.driver2?.salaryAnnual || 0)

  return {
    grossCash,
    reservedCash,
    availableCash: grossCash - reservedCash,
    capBudget,
    capSpent,
    reservedCap,
    capCommitted: capSpent + reservedCap,
    capEffectiveMargin: capBudget - (capSpent + reservedCap),
    baseIncomeAnnual: Number(state.sponsor_income_annual || 0),
    contractsFixedAnnual: 0,
    bonusRealized,
    championshipRealized,
    otherRealized,
    salariesAnnual,
  }
}

export function countContractSummary(contracts: SponsorContract[]) {
  const main = contracts.filter((c) => c.type === 'MAIN').length
  const secondary = contracts.filter((c) => c.type === 'SECONDARY').length
  return { main, secondary }
}

export function countProposalSummary(proposals: SponsorProposal[]) {
  const main = proposals.filter((p) => p.sponsorType === 'MAIN').length
  const secondary = proposals.filter((p) => p.sponsorType === 'SECONDARY').length
  const open = proposals.filter((p) => p.status === 'OPEN').length
  const accepted = proposals.filter((p) => p.status === 'ACCEPTED').length
  return { main, secondary, open, accepted }
}

const STATUS_LABELS: Record<string, string> = {
  OPEN: 'Disponível',
  IN_NEGOTIATION: 'Em negociação',
  ACCEPTED: 'Aceita',
  REJECTED: 'Recusada',
  EXPIRED: 'Expirada',
}

export function proposalStatusLabel(p: SponsorProposal) {
  return STATUS_LABELS[p.status] ?? p.status
}

export function formatUsdCompact(value: number) {
  if (value >= 1_000_000) {
    return `US$ ${(value / 1_000_000).toLocaleString('pt-BR', {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    })}M`
  }
  if (value >= 1_000) {
    return `US$ ${(value / 1_000).toLocaleString('pt-BR', { maximumFractionDigits: 0 })}k`
  }
  return `US$ ${value.toLocaleString('pt-BR')}`
}

export function formatUsdFull(value: number) {
  return `US$ ${Math.round(value).toLocaleString('pt-BR')}`
}

export function formatUsdMillions(value: number, decimals = 1) {
  return `US$ ${(value / 1_000_000).toLocaleString('pt-BR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })} M`
}

const FINANCIAL_RECEIPT_TYPES = new Set([
  'SPONSOR_ANNUAL_INCOME',
  'SPONSOR_RACE_PAYMENT',
  'SPONSOR_MONTHLY_PAYMENT',
  'SPONSOR_BONUS_PAYMENT',
  'FIA_PRIZE_MONEY',
  'FIA_PRIZE_MONEY_TABLE',
  'PRIZE_MONEY',
  'REVENUE_MERCHANDISING',
  'REVENUE_HOSPITALITY',
  'REVENUE_LICENSING',
  'REVENUE_COMMERCIAL_EVENTS',
  'FINANCIAL_OPERATION',
  'DRIVER_CONTRACT_UPDATED',
  'FACILITY_UPGRADE',
  'RD_FABRICATION_ORDER',
])

const RESERVE_TYPES = new Set(['FINANCE_RESERVE'])
const COMMIT_TYPES = new Set(['FINANCE_COMMIT'])
const RELEASE_TYPES = new Set(['FINANCE_RELEASE'])

export type LedgerMovement =
  | 'REVENUE_RECEIVED'
  | 'EXPENSE_EXECUTED'
  | 'RESERVED'
  | 'RESERVE_CONSUMED'
  | 'RESERVE_RELEASED'
  | 'INFO_ONLY'

export interface LedgerRow {
  receipt: CareerReceiptRecord
  when: string
  movement: LedgerMovement
  description: string
  cashEffect: number | null
  capEffect: number | null
  cashEffectKind: 'CASH_IN' | 'CASH_OUT' | 'NONE'
  capEffectKind: 'CAP_CONSUMED' | 'CAP_RESERVE' | 'CAP_RELEASED' | 'NONE'
  isFinancial: boolean
  idempotencyKey: string
}

function payloadNumber(p: Record<string, unknown>, ...keys: string[]): number {
  for (const k of keys) {
    const v = Number(p[k])
    if (Number.isFinite(v)) return v
  }
  return 0
}

export function classifyMovement(actionType: string): LedgerMovement {
  if (RESERVE_TYPES.has(actionType)) return 'RESERVED'
  if (COMMIT_TYPES.has(actionType)) return 'RESERVE_CONSUMED'
  if (RELEASE_TYPES.has(actionType)) return 'RESERVE_RELEASED'
  if (FINANCIAL_RECEIPT_TYPES.has(actionType)) {
    return actionType.startsWith('SPONSOR') ||
      actionType.startsWith('REVENUE_') ||
      actionType === 'FIA_PRIZE_MONEY' ||
      actionType === 'FIA_PRIZE_MONEY_TABLE' ||
      actionType === 'PRIZE_MONEY'
      ? 'REVENUE_RECEIVED'
      : 'EXPENSE_EXECUTED'
  }
  return 'INFO_ONLY'
}

export const MOVEMENT_LABELS: Record<LedgerMovement, string> = {
  REVENUE_RECEIVED: 'Receita recebida',
  EXPENSE_EXECUTED: 'Despesa realizada',
  RESERVED: 'Valor reservado',
  RESERVE_CONSUMED: 'Consumo de reserva',
  RESERVE_RELEASED: 'Reserva liberada',
  INFO_ONLY: 'Registro operacional',
}

export function buildLedgerRow(receipt: CareerReceiptRecord): LedgerRow {
  const p = (receipt.payload || {}) as Record<string, unknown>
  const movement = classifyMovement(receipt.action_type)
  const isReserveFamily =
    movement === 'RESERVED' || movement === 'RESERVE_CONSUMED' || movement === 'RESERVE_RELEASED'

  let cashEffect: number | null = null
  let capEffect: number | null = null
  let cashEffectKind: LedgerRow['cashEffectKind'] = 'NONE'
  let capEffectKind: LedgerRow['capEffectKind'] = 'NONE'

  if (isReserveFamily) {
    const costCash = payloadNumber(p, 'costCash', 'amount')
    const costCap = payloadNumber(p, 'costCap', 'amount')
    if (movement === 'RESERVED') {
      cashEffect = costCash
      cashEffectKind = costCash > 0 ? 'CASH_OUT' : 'NONE'
      capEffect = costCap
      capEffectKind = costCap > 0 ? 'CAP_RESERVE' : 'NONE'
    } else if (movement === 'RESERVE_CONSUMED') {
      cashEffect = costCash
      cashEffectKind = costCash > 0 ? 'CASH_OUT' : 'NONE'
      capEffect = costCap
      capEffectKind = costCap > 0 ? 'CAP_CONSUMED' : 'NONE'
    } else {
      const releasedCash = payloadNumber(p, 'releasedCash', 'costCash')
      const releasedCap = payloadNumber(p, 'releasedCap', 'costCap')
      cashEffect = releasedCash
      cashEffectKind = 'NONE'
      capEffect = releasedCap
      capEffectKind = 'CAP_RELEASED'
    }
  } else if (movement === 'REVENUE_RECEIVED' || movement === 'EXPENSE_EXECUTED') {
    const income = payloadNumber(p, 'income', 'amountUsd')
    const cost = payloadNumber(p, 'cost', 'amountUsd', 'amount')
    if (movement === 'REVENUE_RECEIVED') {
      cashEffect = income
      cashEffectKind = 'CASH_IN'
      capEffect = null
      capEffectKind = 'NONE'
    } else {
      cashEffect = cost
      cashEffectKind = 'CASH_OUT'
      const counts = p.countsAgainstCostCap !== false
      capEffect = counts ? cost : 0
      capEffectKind = 'CAP_CONSUMED'
    }
  }

  return {
    receipt,
    when: new Date(receipt.created).toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }),
    movement,
    description: buildLedgerDescription(receipt),
    cashEffect,
    capEffect,
    cashEffectKind,
    capEffectKind,
    isFinancial: movement !== 'INFO_ONLY',
    idempotencyKey: receipt.idempotency_key,
  }
}

export function buildLedgerDescription(receipt: CareerReceiptRecord): string {
  const p = (receipt.payload || {}) as Record<string, any>
  if (typeof p.description === 'string' && p.description.trim()) {
    return p.description
  }
  const t = receipt.action_type
  const usd = (v: number) => formatUsdCompact(v)
  const income = Number(p.income ?? p.amountUsd ?? p.amount ?? 0)
  const cost = Number(p.cost ?? p.amount ?? p.amountUsd ?? 0)

  switch (t) {
    case 'SPONSOR_ANNUAL_INCOME':
      return `Receita-base anual de patrocínio — crédito de ${usd(income)}`
    case 'SPONSOR_RACE_PAYMENT':
      return `Patrocínio — pagamento por corrida (${usd(income)})`
    case 'SPONSOR_MONTHLY_PAYMENT':
      return `Patrocínio — pagamento mensal (${usd(income)})`
    case 'SPONSOR_BONUS_PAYMENT':
      return `Bônus de patrocínio por desempenho (${usd(income)})`
    case 'FIA_PRIZE_MONEY':
    case 'FIA_PRIZE_MONEY_TABLE':
    case 'PRIZE_MONEY':
      return `Premiação de campeonato (${usd(income)})`
    case 'REVENUE_MERCHANDISING':
      return `Merchandising — receita registrada (${usd(income)})`
    case 'REVENUE_HOSPITALITY':
      return `Hospitality & Paddock — receita registrada (${usd(income)})`
    case 'REVENUE_LICENSING':
      return `Licenciamento de marca — receita registrada (${usd(income)})`
    case 'REVENUE_COMMERCIAL_EVENTS':
      return `Eventos comerciais — receita registrada (${usd(income)})`
    case 'FINANCIAL_OPERATION':
      return cost > 0
        ? `Operação financeira — despesa de ${usd(cost)}`
        : `Operação financeira — receita de ${usd(income)}`
    case 'FINANCE_RESERVE':
      return `Reserva financeira retida (${usd(Number(p.costCash ?? p.costCap ?? p.amount ?? 0))})`
    case 'FINANCE_COMMIT':
      return `Reserva confirmada como despesa (${usd(Number(p.costCash ?? p.costCap ?? 0))})`
    case 'FINANCE_RELEASE':
      return `Reserva liberada (${usd(Number(p.releasedCash ?? p.releasedCap ?? 0))})`
    case 'DRIVER_CONTRACT_UPDATED':
      return `Contrato de piloto atualizado — salário ${usd(Number(p.salaryAnnual ?? 0))}/ano`
    case 'FACILITY_UPGRADE':
      return `Melhoria de instalação (${usd(cost)})`
    case 'RD_FABRICATION_ORDER':
      return `Encomenda de fabricação (${usd(cost)})`
    default:
      return t
  }
}

export function contractStatusLabel(c: SponsorContract): string {
  switch (c.status) {
    case 'ACTIVE':
      return 'Ativo'
    case 'PENDING':
      return 'Pendente de assinatura'
    case 'EXPIRED':
      return 'Expirado'
    default:
      return c.status
  }
}
