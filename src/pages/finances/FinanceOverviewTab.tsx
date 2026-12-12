import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  compositionLines,
  capBarSegments,
  incomeLines,
  salariesLines,
} from '../financesPresentation'
import type { FinanceSnapshot, FinanceTotals } from '../financesModel'
import { formatUsdFull } from '../financesModel'

interface Props {
  snapshot: FinanceSnapshot
  totals: FinanceTotals
  contractsFixedAnnual: number
}

export function FinanceOverviewTab({ snapshot, totals, contractsFixedAnnual }: Props) {
  const lines = compositionLines({ ...totals, contractsFixedAnnual })
  const incomes = incomeLines({ ...totals, contractsFixedAnnual })
  const salaries = salariesLines(totals)
  const segments = capBarSegments(totals)

  return (
    <div className="apx-fin-tab-root">
      <div className="apx-fin-grid-2">
        <Card className="apx-fin-card">
          <CardHeader>
            <CardTitle className="apx-fin-card-title">Composição financeira</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="apx-fin-block-hint">
              Caixa e teto tratados separadamente · autorizações em aberto de P&D e obras retêm
              caixa e teto.
            </p>
            <ul className="apx-fin-composition">
              {lines.map((l) => (
                <li
                  key={l.key}
                  className={
                    l.emphasis
                      ? 'apx-fin-comp-line apx-fin-comp-line--emphasis'
                      : 'apx-fin-comp-line'
                  }
                >
                  <span className="apx-fin-comp-label">{l.label}</span>
                  <span className="apx-fin-comp-value">{l.value}</span>
                  <span className="apx-fin-comp-hint">{l.hint}</span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>

        <div className="apx-fin-col">
          <Card className="apx-fin-card">
            <CardHeader>
              <CardTitle className="apx-fin-card-title">Utilização do teto de gastos</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="apx-fin-block-hint">
                Operações que ultrapassam o limite são bloqueadas pelo sistema.
              </p>
              <div
                className="apx-fin-capbar"
                role="img"
                aria-label="Barra de utilização do teto de gastos"
              >
                {segments.map((s) => (
                  <div
                    key={s.key}
                    className="apx-fin-capbar-seg"
                    style={{ width: `${s.pct}%`, background: s.color }}
                    title={`${s.label}: ${formatUsdFull(s.value)}`}
                  />
                ))}
              </div>
              <div className="apx-fin-capbar-legend">
                {segments.map((s) => (
                  <div key={s.key} className="apx-fin-capbar-legend-item">
                    <span className="apx-fin-legend-dot" style={{ background: s.color }} />
                    <span className="apx-fin-legend-label">{s.label}</span>
                    <span className="apx-fin-legend-value">{formatUsdFull(s.value)}</span>
                  </div>
                ))}
              </div>
              <div className="apx-fin-capbar-notes">
                <div className="apx-fin-capbar-note">
                  <span>Margem antes de reservas</span>
                  <strong>{formatUsdFull(totals.capBudget - totals.capSpent)}</strong>
                </div>
                <div className="apx-fin-capbar-note">
                  <span>Margem efetiva</span>
                  <strong>{formatUsdFull(totals.capEffectiveMargin)}</strong>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="apx-fin-card">
            <CardHeader>
              <CardTitle className="apx-fin-card-title">Receitas</CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="apx-fin-composition">
                {incomes.map((l) => (
                  <li key={l.key} className="apx-fin-comp-line">
                    <span className="apx-fin-comp-label">{l.label}</span>
                    <span className="apx-fin-comp-value">{l.value}</span>
                    <span className="apx-fin-comp-hint">{l.hint}</span>
                  </li>
                ))}
              </ul>
              <p className="apx-fin-block-hint">
                A receita-base é creditada em parcela única na virada de temporada; os contratos
                pagam conforme a frequência de cada um durante o calendário.
              </p>
            </CardContent>
          </Card>

          <Card className="apx-fin-card">
            <CardHeader>
              <CardTitle className="apx-fin-card-title">Salários contratados</CardTitle>
            </CardHeader>
            <CardContent>
              {salaries.map((l) => (
                <div key={l.key} className="apx-fin-salary-line">
                  <span className="apx-fin-comp-label">{l.label}</span>
                  <span className="apx-fin-comp-value">{l.value}</span>
                  <span className="apx-fin-comp-hint">{l.hint}</span>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      </div>
      <span hidden aria-hidden="true">
        {snapshot.career.id}
      </span>
    </div>
  )
}
