import { useMemo, useState } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import type { FinanceSnapshot, FinanceTotals, CommercialRow } from './financesModel'
import { formatUsdFull, contractStatusLabel } from './financesModel'
import { formatUsdMillions } from './financesModel'

interface Props {
  snapshot: FinanceSnapshot
  totals: FinanceTotals
  rows: CommercialRow[]
  careerYear: number
}

const OTHER_REVENUE_LABELS: Record<string, string> = {
  REVENUE_MERCHANDISING: 'Merchandising',
  REVENUE_HOSPITALITY: 'Hospitality & Paddock',
  REVENUE_LICENSING: 'Licenciamento',
  REVENUE_COMMERCIAL_EVENTS: 'Eventos comerciais',
}

export function FinanceContractsTab({ snapshot, totals, rows, careerYear }: Props) {
  const [expanded, setExpanded] = useState<string | null>(rows[0]?.id ?? null)
  const main = rows.find(
    (r) => snapshot.sponsorContracts.find((c) => c.id === r.id)?.type === 'MAIN',
  )

  const otherRevenueByType = useMemo(() => {
    const map = new Map<string, number>()
    for (const r of snapshot.receipts) {
      const t = r.action_type
      if (!t.startsWith('REVENUE_')) continue
      const p = (r.payload || {}) as Record<string, unknown>
      const income = Number(p.income ?? p.amountUsd ?? 0)
      if (!Number.isFinite(income) || income <= 0) continue
      map.set(t, (map.get(t) || 0) + income)
    }
    return map
  }, [snapshot.receipts])

  // Outras receitas registradas no ledger da carreira (campo canônico
  // contracts_ledger.otherRevenues — OtherRevenueEntry[]) — nada é inventado.
  const ledger = (snapshot.state.contracts_ledger || {}) as { otherRevenues?: unknown[] }
  const fallbackOther = (ledger.otherRevenues as { amountUsd?: number }[] | undefined) ?? []

  return (
    <div className="apx-fin-tab-root">
      <div className="apx-fin-grid-2">
        <div className="apx-fin-col">
          <Card className="apx-fin-card">
            <CardHeader>
              <CardTitle className="apx-fin-card-title">Contratos vigentes</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="apx-fin-block-hint">
                {rows.length} {rows.length === 1 ? 'contrato ativo' : 'contratos ativos'} · receita
                fixa anualizada de {formatUsdFull(totals.contractsFixedAnnual)} (sem bônus
                variáveis). A receita-base anual da equipe é listada separadamente abaixo.
              </p>
              {main && (
                <div className="apx-fin-main-contract">
                  <div className="apx-fin-main-head">
                    <span className="apx-fin-sponsor-name">{main.sponsorName}</span>
                    <span className="apx-fin-badge apx-fin-badge--main">{main.typeLabel}</span>
                  </div>
                  <p className="apx-fin-block-hint">
                    {contractStatusLabel(snapshot.sponsorContracts.find((c) => c.id === main.id)!)}{' '}
                    · {main.frequencyLabel} · vigência {main.startLabel} → {main.endLabel}
                  </p>
                  <div className="apx-fin-stat-row">
                    <div>
                      <span className="apx-fin-stat-label">Valor por pagamento</span>
                      <strong>{formatUsdFull(main.fixedPaymentUsd)}</strong>
                    </div>
                    <div>
                      <span className="apx-fin-stat-label">Equivalente anual</span>
                      <strong>
                        {main.fixedAnnualUsd != null
                          ? formatUsdFull(main.fixedAnnualUsd)
                          : 'Indisponível'}
                      </strong>
                    </div>
                  </div>
                  {main.bonuses.length > 0 && (
                    <div className="apx-fin-bonus-box">
                      <span className="apx-fin-stat-label">Bônus por desempenho</span>
                      {main.bonuses.map((b, i) => (
                        <p key={i} className="apx-fin-bonus-line">
                          {b.description} — {formatUsdFull(b.rewardUsd)}
                        </p>
                      ))}
                      <p className="apx-fin-comp-hint">
                        Bônus são acumuláveis no mesmo GP, creditados na conquista e pagos por
                        equipe.
                      </p>
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="apx-fin-card">
            <CardHeader>
              <CardTitle className="apx-fin-card-title">Patrocinadores secundários</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="apx-fin-sec-list">
                {rows.filter(
                  (r) => snapshot.sponsorContracts.find((c) => c.id === r.id)?.type === 'SECONDARY',
                ).length === 0 && (
                  <p className="apx-fin-block-hint">Nenhum patrocinador secundário ativo.</p>
                )}
                {rows
                  .filter(
                    (r) =>
                      snapshot.sponsorContracts.find((c) => c.id === r.id)?.type === 'SECONDARY',
                  )
                  .map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      className="apx-fin-sec-item"
                      onClick={() => setExpanded(expanded === r.id ? null : r.id)}
                      aria-expanded={expanded === r.id}
                    >
                      <div className="apx-fin-sec-head">
                        <span className="apx-fin-sponsor-name">{r.sponsorName}</span>
                        <span className="apx-fin-badge">{r.status}</span>
                      </div>
                      <span className="apx-fin-sec-meta">
                        {r.frequencyLabel} · {r.startLabel} → {r.endLabel}
                      </span>
                      <span className="apx-fin-sec-value">
                        {formatUsdFull(r.fixedPaymentUsd)} / pagamento
                        {r.fixedAnnualUsd != null &&
                          ` · anualizado ${formatUsdMillions(r.fixedAnnualUsd)}`}
                      </span>
                      {/* Bônus vêm do contrato real (contracts_ledger) e aparecem
                          sempre no cartão, sem exigir expansão. */}
                      {r.bonuses.length > 0 && (
                        <div className="apx-fin-sec-detail">
                          {r.bonuses.map((b, i) => (
                            <p key={i} className="apx-fin-bonus-line">
                              Bônus: {b.description} — {formatUsdFull(b.rewardUsd)}
                            </p>
                          ))}
                        </div>
                      )}
                      {expanded === r.id && (
                        <div className="apx-fin-sec-detail">
                          <p className="apx-fin-comp-hint">Anualização: {r.annualizationNote}</p>
                        </div>
                      )}
                    </button>
                  ))}
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="apx-fin-col">
          <Card className="apx-fin-card">
            <CardHeader>
              <CardTitle className="apx-fin-card-title">Receita-base anual da equipe</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="apx-fin-comp-value apx-fin-comp-value--lg">
                {formatUsdFull(totals.baseIncomeAnnual)}
              </p>
              <p className="apx-fin-block-hint">
                Receita-base da equipe na temporada {careerYear} — creditada em parcela única na
                virada de temporada, distinta dos contratos comerciais listados ao lado.
              </p>
            </CardContent>
          </Card>

          <Card className="apx-fin-card">
            <CardHeader>
              <CardTitle className="apx-fin-card-title">
                Receitas comerciais diversificadas
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="apx-fin-block-hint">
                Apenas valores efetivamente registrados no livro-razão da temporada {careerYear}.
              </p>
              {otherRevenueByType.size === 0 && fallbackOther.length === 0 && (
                <p className="apx-fin-block-hint">
                  Nenhuma receita diversificada registrada no período.
                </p>
              )}
              <ul className="apx-fin-composition">
                {[...otherRevenueByType.entries()].map(([type, value]) => (
                  <li key={type} className="apx-fin-comp-line">
                    <span className="apx-fin-comp-label">{OTHER_REVENUE_LABELS[type] ?? type}</span>
                    <span className="apx-fin-comp-value">{formatUsdFull(value)}</span>
                  </li>
                ))}
                {otherRevenueByType.size === 0 && fallbackOther.length > 0 && (
                  <li className="apx-fin-comp-line">
                    <span className="apx-fin-comp-label">Outras receitas registradas</span>
                    <span className="apx-fin-comp-value">
                      {formatUsdFull(
                        fallbackOther.reduce((sum, r) => sum + (Number(r.amountUsd) || 0), 0),
                      )}
                    </span>
                  </li>
                )}
              </ul>
            </CardContent>
          </Card>

          <Card className="apx-fin-card">
            <CardHeader>
              <CardTitle className="apx-fin-card-title">Salários contratados</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="apx-fin-comp-value">{formatUsdFull(totals.salariesAnnual)}</p>
              <p className="apx-fin-block-hint">
                Salários anuais CONTRATADOS dos pilotos. Pagamentos e incidência no teto dependem
                das regras da carreira.
              </p>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}
