/* Aba "Visão financeira" — composição explícita do caixa e do teto.
 * Valores vêm do snapshot (career_state via serviço); nada é fixado em código. */
import { useMemo } from 'react'
import { DsCard, MetricCard, AttributeBar, StatusBadge } from '@/components/ds'
import {
  computeTotals,
  formatUsdCompact,
  formatUsdFull,
  formatUsdMillions,
  actionTypeLabel,
} from './financesModel'
import {
  buildSummaryCards,
  capBarSegments,
  buildRevenueRows,
  buildBaseIncomeRow,
  formatM,
} from './financesPresentation'
import type { FinanceSnapshot } from './financesModel'

/** Percentual em pt-BR (vírgula decimal) — apenas apresentação, sem alterar valores. */
function formatPctPtBr(value: number): string {
  return value.toFixed(1).replace('.', ',')
}

export function FinanceOverviewTab({ snapshot }: { snapshot: FinanceSnapshot }) {
  const totals = useMemo(
    () =>
      computeTotals(
        snapshot.state,
        snapshot.receipts,
        snapshot.sponsorContracts,
        snapshot.seasonYear,
      ),
    [snapshot],
  )
  const summary = buildSummaryCards(totals)
  const segments = capBarSegments(totals)

  const composition = [
    { key: 'gross', label: 'Saldo em caixa', value: totals.grossCash },
    { key: 'reserved-cash', label: 'Caixa reservado', value: totals.reservedCash },
    { key: 'available', label: 'Caixa disponível', value: totals.availableCash, strong: true },
    { key: 'cap', label: 'Teto anual', value: totals.capBudget },
    { key: 'spent', label: 'Gasto acumulado', value: totals.capSpent },
    { key: 'reserved-cap', label: 'Teto reservado', value: totals.reservedCap },
    { key: 'margin', label: 'Margem efetiva', value: totals.capEffectiveMargin, strong: true },
  ]

  return (
    <section className="apx2fin-section" aria-label="Visão financeira">
      <div className="apx2fin-grid-2">
        <MetricCard
          label={summary.availableCashLabel}
          value={formatM(totals.availableCash)}
          valueTone={
            summary.availableCashTone === 'default' ? 'default' : summary.availableCashTone
          }
          subValue={summary.availableCashSub}
        />
        <MetricCard
          label={summary.effectiveMarginLabel}
          value={formatM(totals.capEffectiveMargin)}
          valueTone={
            summary.effectiveMarginTone === 'default' ? 'default' : summary.effectiveMarginTone
          }
          subValue={summary.effectiveMarginSub}
        />
      </div>

      <DsCard className="apx2fin-card">
        <h2 className="apx2fin-card-title">Composição do caixa e do teto</h2>
        <dl className="apx2fin-composition">
          {composition.map((row) => (
            <div className="apx2fin-composition-row" key={row.key}>
              <dt>{row.label}</dt>
              <dd className={row.strong ? 'apx2fin-strong' : undefined}>{formatM(row.value)}</dd>
            </div>
          ))}
        </dl>

        <h3 className="apx2fin-card-subtitle">Distribuição do teto</h3>
        <div
          className="apx2fin-capbar"
          role="img"
          aria-label={`Teto anual: consumido ${formatM(totals.capSpent)}, reservado ${formatM(totals.reservedCap)}, livre ${formatM(totals.capEffectiveMargin)}`}
        >
          {segments.map((seg) => (
            <div
              key={seg.key}
              className={`apx2fin-capbar-seg apx2fin-capbar-${seg.key}`}
              style={{ width: `${seg.widthPct}%` }}
            />
          ))}
        </div>
        <ul className="apx2fin-capbar-legend">
          {segments.map((seg) => (
            <li key={seg.key}>
              <span className={`apx2fin-legend-dot apx2fin-capbar-${seg.key}`} aria-hidden="true" />
              {seg.label}: {formatM(seg.value)} ({formatPctPtBr(seg.widthPct)}%)
            </li>
          ))}
        </ul>
      </DsCard>

      <DsCard className="apx2fin-card">
        <h2 className="apx2fin-card-title">Receitas</h2>
        <ul className="apx2fin-revenue-list">
          <li className="apx2fin-revenue-row apx2fin-revenue-base">
            <div>
              <span className="apx2fin-revenue-label">{buildBaseIncomeRow(snapshot).label}</span>
              <span className="apx2fin-revenue-note">{buildBaseIncomeRow(snapshot).note}</span>
            </div>
            <span className="apx2fin-revenue-value apx2fin-strong">
              {formatUsdMillions(buildBaseIncomeRow(snapshot).value)}
            </span>
          </li>
          {buildRevenueRows(totals)
            .filter((r) => r.key !== 'base')
            .map((row) => (
              <li className="apx2fin-revenue-row" key={row.key}>
                <div>
                  <span className="apx2fin-revenue-label">{row.label}</span>
                  {row.note && <span className="apx2fin-revenue-note">{row.note}</span>}
                </div>
                <span className="apx2fin-revenue-value">{formatUsdMillions(row.value)}</span>
              </li>
            ))}
        </ul>
      </DsCard>
    </section>
  )
}
