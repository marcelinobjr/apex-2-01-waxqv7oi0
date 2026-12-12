import type { FinanceSnapshot, FinanceTotals, LedgerRow } from './financesModel'
import { MOVEMENT_LABELS, formatUsdFull, formatUsdMillions } from './financesModel'

export function summaryCards(snapshot: FinanceSnapshot, totals: FinanceTotals) {
  const capPct =
    totals.capBudget > 0 ? Math.min(100, (totals.capCommitted / totals.capBudget) * 100) : 0
  const spentPct =
    totals.capBudget > 0 ? Math.min(100, (totals.capSpent / totals.capBudget) * 100) : 0
  return [
    {
      key: 'cash',
      title: 'Caixa disponível',
      value: formatUsdMillions(totals.availableCash),
      note: 'Após reservas',
    },
    {
      key: 'cap',
      title: 'Teto livre efetivo',
      value: formatUsdMillions(totals.capEffectiveMargin),
      note: `${capPct.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}% comprometido`,
    },
    {
      key: 'contracts',
      title: 'Contratos comerciais',
      value: `${snapshot.sponsorContracts.length} patrocinadores`,
      note: `${snapshot.sponsorContracts.filter((c) => c.type === 'MAIN').length} principal · ${snapshot.sponsorContracts.filter((c) => c.type === 'SECONDARY').length} secundários`,
    },
    {
      key: 'meta',
      title: 'Equipe e temporada',
      value: `${snapshot.career.teamName || '—'} · ${snapshot.career.currentYear || '—'}`,
      note: `Etapa ${snapshot.currentRound} em andamento`,
    },
  ]
}

export function capBarSegments(totals: FinanceTotals) {
  const total = Math.max(totals.capBudget, 1)
  return [
    { key: 'spent', label: 'Consumido', value: totals.capSpent, color: 'var(--apx-fin-seg-spent)' },
    {
      key: 'reserved',
      label: 'Reservado',
      value: totals.reservedCap,
      color: 'var(--apx-fin-seg-reserved)',
    },
    {
      key: 'free',
      label: 'Livre',
      value: totals.capEffectiveMargin,
      color: 'var(--apx-fin-seg-free)',
    },
  ].map((s) => ({ ...s, pct: Math.max(0, Math.min(100, (s.value / total) * 100)) }))
}

export interface CompositionLine {
  key: string
  label: string
  hint: string
  value: string
  emphasis?: boolean
}

export function compositionLines(totals: FinanceTotals): CompositionLine[] {
  return [
    {
      key: 'gross-cash',
      label: 'Saldo em caixa',
      hint: 'Saldo bruto antes de reservas',
      value: formatUsdMillions(totals.grossCash),
    },
    {
      key: 'reserved-cash',
      label: 'Caixa reservado',
      hint: 'Compromissos retidos (P&D e obras)',
      value: formatUsdMillions(totals.reservedCash),
    },
    {
      key: 'available-cash',
      label: 'Caixa disponível',
      hint: 'Saldo em caixa − caixa reservado',
      value: formatUsdMillions(totals.availableCash),
      emphasis: true,
    },
    {
      key: 'cap-budget',
      label: 'Teto anual',
      hint: 'Ruleset congelado da carreira',
      value: formatUsMillions(totals.capBudget),
    },
    {
      key: 'cap-spent',
      label: 'Gasto acumulado',
      hint: 'Operações que consomem o teto',
      value: formatUsdMillions(totals.capSpent),
    },
    {
      key: 'cap-reserved',
      label: 'Teto reservado',
      hint: 'Autorizações em aberto (P&D e obras)',
      value: formatUsdMillions(totals.reservedCap),
    },
    {
      key: 'cap-margin',
      label: 'Margem efetiva',
      hint: 'Teto − gasto acumulado − teto reservado',
      value: formatUsdMillions(totals.capEffectiveMargin),
      emphasis: true,
    },
  ]
}

export function incomeLines(totals: FinanceTotals): CompositionLine[] {
  return [
    {
      key: 'base',
      label: 'Receita-base anual da equipe',
      hint: 'Crédito integral na virada de temporada',
      value: formatUsdFull(totals.baseIncomeAnnual),
    },
    {
      key: 'contracts',
      label: 'Receita fixa anualizada dos contratos',
      hint: 'Patrocinadores vigentes, sem bônus',
      value: formatUsdFull(totals.contractsFixedAnnual),
    },
    {
      key: 'bonus',
      label: 'Bônus por desempenho',
      hint: 'Realizado no período',
      value: formatUsdFull(totals.bonusRealized),
    },
    {
      key: 'championship',
      label: 'Premiação de campeonato',
      hint: 'Realizado no período',
      value: formatUsdFull(totals.championshipRealized),
    },
    {
      key: 'other',
      label: 'Outras receitas realizadas',
      hint: 'Merchandising, hospitality, licenciamento e eventos',
      value: formatUsdFull(totals.otherRealized),
    },
  ]
}

export function salariesLines(totals: FinanceTotals): CompositionLine[] {
  return [
    {
      key: 'd1',
      label: 'Salários anuais contratados (pilotos)',
      hint: 'A incidência no teto depende das regras da carreira',
      value: formatUsdFull(totals.salariesAnnual),
    },
  ]
}

export function movementStyles(row: LedgerRow) {
  switch (row.movement) {
    case 'REVENUE_RECEIVED':
      return { tone: 'in', label: MOVEMENT_LABELS[row.movement] }
    case 'EXPENSE_EXECUTED':
      return { tone: 'out', label: MOVEMENT_LABELS[row.movement] }
    case 'RESERVED':
      return { tone: 'reserved', label: MOVEMENT_LABELS[row.movement] }
    case 'RESERVE_CONSUMED':
      return { tone: 'out', label: MOVEMENT_LABELS[row.movement] }
    case 'RESERVE_RELEASED':
      return { tone: 'released', label: MOVEMENT_LABELS[row.movement] }
    default:
      return { tone: 'info', label: MOVEMENT_LABELS[row.movement] }
  }
}

export function cashEffectLabel(row: LedgerRow) {
  if (row.cashEffect == null || row.cashEffectKind === 'NONE') return '—'
  if (row.cashEffectKind === 'CASH_IN') return `+ ${formatUsdFull(row.cashEffect)}`
  return `− ${formatUsdFull(row.cashEffect)}`
}

export function capEffectLabel(row: LedgerRow) {
  if (row.capEffect == null) return '—'
  if (row.capEffectKind === 'CAP_RESERVE') return `Reservado ${formatUsdFull(row.capEffect)}`
  if (row.capEffectKind === 'CAP_CONSUMED') return `Consumido ${formatUsdFull(row.capEffect)}`
  if (row.capEffectKind === 'CAP_RELEASED') return `Liberado ${formatUsdFull(row.capEffect)}`
  return '—'
}
