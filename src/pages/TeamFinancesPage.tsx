import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import pb from '@/lib/pocketbase/client'
import { ClientResponseError } from 'pocketbase'
import type {
  CareerRecord,
  CareerReceiptRecord,
  CareerStateRecord,
  ContractsLedger,
} from '@/services/career'
import { careerService } from '@/services/career'
import { ensureSponsorContractsInLedger } from '@/services/sponsorRevenueService'
import type { SponsorContract } from '@/services/sponsorRevenueService'
import { getOrInitializeSponsorProposals } from '@/services/sponsorNegotiationService'
import type { SponsorProposal } from '@/services/sponsorNegotiationService'
import { computeTotals, toCommercialRow } from './finances/financesModel'
import type { FinanceTotals, FinanceSnapshot } from './finances/financesModel'
import { RECEIPT_PAGE_LIMIT } from './finances/financesModel'
import { summaryCards } from './finances/financesPresentation'
import { FinanceOverviewTab } from './finances/FinanceOverviewTab'
import { FinanceContractsTab } from './finances/FinanceContractsTab'
import { FinanceMarketTab } from './finances/FinanceMarketTab'
import { FinanceLedgerTab } from './finances/FinanceLedgerTab'
import './finances/team-finances-tabs.css'

const TABS = [
  { id: 'visao', label: 'Visão financeira' },
  { id: 'contratos', label: 'Contratos comerciais' },
  { id: 'mercado', label: 'Mercado e negociação' },
  { id: 'extrato', label: 'Extrato financeiro' },
] as const

type TabId = (typeof TABS)[number]['id']

export function TeamFinancesPage() {
  const [tab, setTab] = useState<TabId>('visao')
  const [snapshot, setSnapshot] = useState<FinanceSnapshot | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const career: CareerRecord | null = await careerService.getActiveCareer()
      if (!career) {
        throw new Error(
          'Nenhuma carreira ativa encontrada. Abra uma carreira para ver as finanças.',
        )
      }

      // Fonte única do estado: getCareerSummary já devolve career + state + temporada.
      const summary = await careerService.getCareerSummary(career)
      const baseState = summary.state
      if (!baseState) {
        throw new Error('Estado financeiro da carreira indisponível.')
      }

      const seasonYear = summary.seasonYear
      const totalRounds = summary.totalRounds

      // Garante contratos de patrocínio no ledger (função pura do serviço, sem escrita aqui).
      const { updatedState, contracts } = ensureSponsorContractsInLedger(
        baseState,
        career.managed_team_id,
        seasonYear,
      )
      const state: CareerStateRecord = updatedState
      const ledger = (state.contracts_ledger || {}) as ContractsLedger

      const proposals: SponsorProposal[] = await getOrInitializeSponsorProposals({
        career,
        careerState: state,
      })

      const receipts = await pb.collection('career_receipts').getList(1, RECEIPT_PAGE_LIMIT, {
        filter: `career_id = "${career.id}"`,
        sort: '-created',
      })

      setSnapshot({
        career,
        state,
        ledger,
        receipts: receipts.items as CareerReceiptRecord[],
        receiptsTotal: receipts.totalItems,
        sponsorContracts: contracts as SponsorContract[],
        sponsorProposals: proposals,
        teamName: summary.teamName,
        seasonYear,
        currentRound: summary.currentRound,
        totalRounds,
      })
    } catch (e) {
      setError(
        e instanceof ClientResponseError
          ? 'Não foi possível carregar os dados financeiros da carreira.'
          : e instanceof Error
            ? e.message
            : 'Erro inesperado ao carregar as finanças.',
      )
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const totals: FinanceTotals | null = useMemo(
    () =>
      snapshot
        ? computeTotals(
            snapshot.state,
            snapshot.receipts,
            snapshot.sponsorContracts,
            snapshot.totalRounds,
          )
        : null,
    [snapshot],
  )

  const commercialRows = useMemo(() => {
    if (!snapshot) return []
    return snapshot.sponsorContracts.map((c) =>
      toCommercialRow(c, snapshot.seasonYear, snapshot.totalRounds),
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
          <div className="apx-fin-summary-mobile">
            <h2 className="apx-fin-summary-mobile-title">Resumo da equipe</h2>
            <div className="apx-fin-summary-mobile-grid">
              {cards.map((c) => (
                <div key={c.key} className="apx-fin-side-card">
                  <span className="apx-fin-side-label">{c.title}</span>
                  <strong className="apx-fin-side-value">{c.value}</strong>
                  <span className="apx-fin-side-note">{c.note}</span>
                </div>
              ))}
            </div>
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
            {tab === 'visao' && <FinanceOverviewTab snapshot={snapshot} totals={totals} />}
            {tab === 'contratos' && (
              <FinanceContractsTab
                snapshot={snapshot}
                totals={totals}
                rows={commercialRows}
                careerYear={snapshot.seasonYear}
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
