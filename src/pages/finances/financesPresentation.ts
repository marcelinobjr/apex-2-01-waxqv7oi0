/* Camada de apresentação das Finanças (Apex 2.01 — aba de Finanças e Teto).
 * Funções puras: dado o snapshot financeiro, devolve rótulos, tons de badge
 * e segmentos da barra do teto prontos para a UI. Nada de regra econômica
 * aqui — apenas mapeamento de dados já calculados em financesModel.ts. */
import {
  MOVEMENT_LABELS,
  type CommercialRow,
  type FinanceSnapshot,
  type FinanceTotals,
  type LedgerRow,
  type LedgerMovement,
} from './financesModel'

export interface FinanceSummaryCards {
  availableCashLabel: string
  availableCashTone: 'positive' | 'negative' | 'default'
  effectiveMarginLabel: string
  effectiveMarginTone: 'positive' | 'negative' | 'default'
  availableCashSub: string
  effectiveMarginSub: string
}

export function buildSummaryCards(totals: FinanceTotals): FinanceSummaryCards {
  return {
    availableCashLabel: 'Caixa disponível',
    availableCashTone:
      totals.availableCash < 0 ? 'negative' : totals.availableCash === 0 ? 'default' : 'positive',
    availableCashSub: `Saldo em caixa ${formatM(totals.grossCash)} · Caixa reservado ${formatM(totals.reservedCash)}`,
    effectiveMarginLabel: 'Margem livre no teto',
    effectiveMarginTone:
      totals.capEffectiveMargin < 0
        ? 'negative'
        : totals.capEffectiveMargin === 0
          ? 'default'
          : 'positive',
    effectiveMarginSub: `Gasto acumulado ${formatM(totals.capSpent)} · Teto reservado ${formatM(totals.reservedCap)}`,
  }
}

export function formatM(value: number): string {
  const millions = value / 1_000_000
  return `US$ ${millions.toLocaleString('pt-BR', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })} M`
}

export interface CapBarSegment {
  key: 'consumed' | 'reserved' | 'free'
  label: string
  value: number
  widthPct: number
}

/** Barra do teto em 3 segmentos: consumido, reservado, livre. */
export function capBarSegments(totals: FinanceTotals): CapBarSegment[] {
  const budget = Math.max(0, totals.capBudget)
  const safePct = (v: number) => (budget > 0 ? Math.max(0, (v / budget) * 100) : 0)
  return [
    {
      key: 'consumed',
      label: 'Consumido',
      value: totals.capSpent,
      widthPct: safePct(totals.capSpent),
    },
    {
      key: 'reserved',
      label: 'Reservado',
      value: totals.reservedCap,
      widthPct: safePct(totals.reservedCap),
    },
    {
      key: 'free',
      label: 'Livre',
      value: totals.capEffectiveMargin,
      widthPct: Math.max(0, 100 - safePct(totals.capSpent) - safePct(totals.reservedCap)),
    },
  ]
}

export const MOVEMENT_TONE: Record<
  LedgerMovement,
  'success' | 'danger' | 'warning' | 'info' | 'neutral'
> = {
  REVENUE_RECEIVED: 'success',
  EXPENSE_EXECUTED: 'danger',
  RESERVED: 'warning',
  RESERVE_CONSUMED: 'warning',
  RESERVE_RELEASED: 'info',
  INFO_ONLY: 'neutral',
}

export function movementBadgeTone(row: LedgerRow) {
  return MOVEMENT_TONE[row.movement] ?? 'neutral'
}

/** Rótulo + tom prontos para a tabela do extrato (usados por FinanceLedgerTab). */
export function movementStyles(row: LedgerRow): { label: string; tone: string } {
  return {
    label: MOVEMENT_LABELS[row.movement] ?? 'Registro operacional',
    tone: MOVEMENT_TONE[row.movement] ?? 'neutral',
  }
}

export interface ReceiptBreakdown {
  revenue: number
  expense: number
  reserved: number
  reserveConsumed: number
  reserveReleased: number
}

/** Totais do extrato por tipo de movimento (para o resumo da aba Extrato). */
export function receiptBreakdown(rows: LedgerRow[]): ReceiptBreakdown {
  const acc: ReceiptBreakdown = {
    revenue: 0,
    expense: 0,
    reserved: 0,
    reserveConsumed: 0,
    reserveReleased: 0,
  }
  for (const r of rows) {
    switch (r.movement) {
      case 'REVENUE_RECEIVED':
        acc.revenue += r.cashEffect ?? 0
        break
      case 'EXPENSE_EXECUTED':
        acc.expense += r.cashEffect ?? 0
        break
      case 'RESERVED':
        acc.reserved += r.cashEffect ?? 0
        break
      case 'RESERVE_CONSUMED':
        acc.reserveConsumed += r.cashEffect ?? 0
        break
      case 'RESERVE_RELEASED':
        acc.reserveReleased += r.cashEffect ?? 0
        break
    }
  }
  return acc
}

export interface RevenueCompositionRow {
  key: string
  label: string
  value: number
  note?: string
}

export function buildRevenueRows(totals: FinanceTotals): RevenueCompositionRow[] {
  return [
    {
      key: 'base',
      label: 'Receita-base anual',
      value: totals.baseIncomeAnnual,
      note: 'Crédito na virada da temporada',
    },
    {
      key: 'contracts',
      label: 'Contratos anualizados',
      value: totals.contractsFixedAnnual,
      note: 'Soma da vigência anual dos contratos ativos',
    },
    { key: 'bonus', label: 'Bônus realizados', value: totals.bonusRealized },
    { key: 'prize', label: 'Premiação FIA (realizada)', value: totals.championshipRealized },
    { key: 'other', label: 'Outras receitas (realizadas)', value: totals.otherRealized },
  ]
}

export interface CommercialGroup {
  key: string
  title: string
  rows: CommercialRow[]
}

/** Agrupa as linhas comerciais: principal primeiro, depois secundários. */
export function buildCommercialGroups(rows: CommercialRow[]): CommercialGroup[] {
  const main = rows.filter((r) => r.typeLabel === 'Patrocinador principal')
  const secondary = rows.filter((r) => r.typeLabel !== 'Patrocinador principal')
  const groups: CommercialGroup[] = []
  if (main.length > 0) groups.push({ key: 'main', title: 'Patrocinador principal', rows: main })
  if (secondary.length > 0)
    groups.push({ key: 'secondary', title: 'Patrocinadores secundários', rows: secondary })
  return groups
}

/** Linha destacada da receita-base (não é patrocinador fictício). */
export function buildBaseIncomeRow(snapshot: FinanceSnapshot): RevenueCompositionRow {
  return {
    key: 'base-identified',
    label: 'Receita-base anual (patrocínio institucional)',
    value: Number(snapshot.state.sponsor_income_annual || 0),
    note: 'Registrada separadamente — não é um contrato comercial',
  }
}
