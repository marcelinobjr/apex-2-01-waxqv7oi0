import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import pb from '@/lib/pocketbase/client'
import { ClientResponseError } from 'pocketbase'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { LoadingState } from '@/components/ds'
import { ErrorState } from '@/components/ds'
import type {
  CareerRecord,
  CareerReceiptRecord,
  CareerStateRecord,
  ContractsLedger,
} from '@/services/career'
import { careerService } from '@/services/career'
import { listSponsorContracts } from '@/services/sponsorRevenueService'
import type { SponsorContract } from '@/services/sponsorRevenueService'
import { getOrInitializeSponsorProposals } from '@/services/sponsorNegotiationService'
import type { SponsorProposal } from '@/services/sponsorNegotiationService'
import { computeTotals, countContractSummary, toCommercialRow } from './financesModel'
import type { FinanceTotals, FinanceSnapshot } from './financesModel'
import { RECEIPT_PAGE_LIMIT } from './financesModel'
import {
  summaryCards,
  capBarSegments,
  compositionLines,
  incomeLines,
  salariesLines,
  capEffectLabel,
  cashEffectLabel,
  movementStyles,
} from './financesPresentation'
import { FinanceOverviewTab } from './FinanceOverviewTab'
import { FinanceContractsTab } from './FinanceContractsTab'
import { FinanceMarketTab } from './FinanceMarketTab'
import { FinanceLedgerTab } from './FinanceLedgerTab'
import './team-finances-tabs.css'

const TABS = [
  { id: 'visao', label: 'Visão financeira' },
  { id: 'contratos', label: 'Contratos comerciais' },
  { id: 'mercado', label: 'Mercado e negociação' },
  { id: 'extrato', label: 'Extrato financeiro' },
] as const

type TabId = (typeof TABS)[number]['id']

export default function TeamFinancesPage() {
  const [tab, setTab] = useState<TabId>('visao')
  const [snapshot, setSnapshot] = useState<FinanceSnapshot | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const career = await careerService.getActiveCareer()
      if (!career) throw new Error('Nenhuma carreira ativa encontrada.')

      const [state, contractsRaw, proposalsRaw] = await Promise.all([
        careerService.getState(career.id),
        pb.collection('career_state').getFirstListItem(`career='${career.id}'`),
        pb.collection('career_state').getFirstListItem(`career='${career.id}'`),
      ])

      const ledger = (state.contracts_ledger || {}) as ContractsLedger
      const contracts: SponsorContract[] = listSponsorContracts(ledger)

      const proposals: SponsorProposal[] = await getOrInitializeSponsorProposals({
        career,
        careerState: state,
      })

      const receipts = await pb.collection('career_receipts').getList(1, RECEIPT_PAGE_LIMIT, {
        filter: `career='${career.id}'`,
        sort: '-created',
      })

      setSnapshot({
        career,
        state,
        receipts: receipts.items as CareerReceiptRecord[],
        receiptsTotal: receipts.totalItems,
        sponsorContracts: contracts,
        sponsorProposals: proposals,
        currentRound: state.current_round || 1,
      })
    } catch (e) {
      setError(
        e instanceof ClientResponseError
          ? 'Não foi possível carregar os dados financeiros da carreira.'
          : e instanceof Error
            ? e.message
            : 'Erro inesperado ao carregar finanças.',
      )
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const totals: FinanceTotals | null = useMemo(
    () => (snapshot ? computeTotals(snapshot.state, snapshot.receipts) : null),
    [snapshot],
  )

  const commercialRows = useMemo(() => {
    if (!snapshot) return []
    return snapshot.sponsorContracts.map((c) =>
      toCommercialRow(c, snapshot.career.currentYear || new Date().getFullYear()),
    )
  }, [snapshot])

  if (loading) return <LoadingState label="Carregando finanças da carreira..." />
  if (error && !snapshot)
    return <ErrorState title="Finanças indisponíveis" description={error} onRetry={load} />

  if (!snapshot || !totals) return null

  const cards = summaryCards(snapshot, totals)

  return (
    <div className="apx-fin-page">
      <div className="apx-fin-header">
        <Link to="/equipe" className="apx-fin-back">
          ← Minha Equipe
        </Link>
        <h1 className="apx-fin-title">Finanças &amp; Teto Regulamentar</h1>
      </div>

      <div className="apx-fin-layout">
        <aside className="apx-fin-side" aria-label="Resumo financeiro">
          {cards.map((c) => (
            <div key={c.key} className="apx-fin-side-card">
              <span className="apx-fin-side-label">{c.title}</span>
              <strong className="apx-fin-side-value">{c.value}</strong>
              <span className="apx-fin-side-note">{c.note}</span>
            </div>
          ))}
        </aside>

        <main className="apx-fin-main">
          <div className="apx-fin-summary-mobile" aria-hidden="false">
            {cards.map((c) => (
              <div key={c.key} className="apx-fin-side-card">
                <span className="apx-fin-side-label">{c.title}</span>
                <strong className="apx-fin-side-value">{c.value}</strong>
              </div>
            ))}
          </div>

          <div role="tablist" aria-label="Seções de finanças" className="apx-fin-tabs">
            {TABS.map((t) => (
              <button
                key={t.id}
                role="tab"
                id={`tab-${t.id}`}
                aria-selected={tab === t.id}
                aria-controls={`panel-${t.id}`}
                type="button"
                className={tab === t.id ? 'apx-fin-tab apx-fin-tab--active' : 'apx-fin-tab'}
                onClick={() => setTab(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div
            role="tabpanel"
            id={`panel-${tab}`}
            aria-labelledby={`tab-${tab}`}
            className="apx-fin-panel"
          >
            {tab === 'visao' && (
              <FinanceOverviewTab
                snapshot={snapshot}
                totals={totals}
                contractsFixedAnnual={totals.contractsFixedAnnual}
              />
            )}
            {tab === 'contratos' && (
              <FinanceContractsTab
                snapshot={snapshot}
                totals={totals}
                rows={commercialRows}
                careerYear={snapshot.career.currentYear || new Date().getFullYear()}
              />
            )}
            {tab === 'mercado' && (
              <FinanceMarketTab
                snapshot={snapshot}
                proposals={snapshot.sponsorProposals}
                onProposalsUpdated={(s) =>
                  setSnapshot((prev) => (prev ? { ...prev, state: s } : prev))
                }
              />
            )}
            {tab === 'extrato' && <FinanceLedgerTab snapshot={snapshot} />}
          </div>
        </main>
      </div>
    </div>
  )
}
