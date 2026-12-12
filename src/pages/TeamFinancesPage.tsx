import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import pb from '@/lib/pocketbase/client'
import {
  careerService,
  type CareerReceiptRecord,
  type CareerRecord,
  type CareerStateRecord,
} from '@/services/career'
import type { SponsorProposal } from '@/services/sponsorNegotiationService'
import { ensureSponsorContractsInLedger } from '@/services/sponsorRevenueService'
import { getOrInitializeSponsorProposals } from '@/services/sponsorNegotiationService'
import { NavigationTabs, type NavigationTabItem } from '@/components/ds'
import { PageErrorBoundary } from '@/components/PageErrorBoundary'
import { LoadingState } from '@/components/ds/LoadingState'
import { ErrorState } from '@/components/ds/ErrorState'
import { DsButton } from '@/components/ds/DsButton'
import { FinanceOverviewTab } from './finances/FinanceOverviewTab'
import { FinanceContractsTab } from './finances/FinanceContractsTab'
import { FinanceMarketTab } from './finances/FinanceMarketTab'
import { FinanceLedgerTab } from './finances/FinanceLedgerTab'
import {
  RECEIPT_PAGE_LIMIT,
  computeTotals,
  formatUsdMillions,
  toCommercialRow,
  type FinanceSnapshot,
} from './finances/financesModel'
import './finances/team-finances-tabs.css'

const TAB_IDS = ['visao', 'contratos', 'mercado', 'extrato'] as const
type TabId = (typeof TAB_IDS)[number]

const TAB_LABELS: Record<TabId, string> = {
  visao: 'Visão financeira',
  contratos: 'Contratos comerciais',
  mercado: 'Mercado e negociação',
  extrato: 'Extrato financeiro',
}

/** Chave de carreira da URL (?carreira=…), para deep-link. */
function readCareerIdFromLocation(): string | null {
  try {
    const params = new URLSearchParams(window.location.search)
    return params.get('carreira')
  } catch {
    return null
  }
}

function TeamFinancesPageInner() {
  const [tab, setTab] = useState<TabId>('visao')
  const [career, setCareer] = useState<CareerRecord | null>(null)
  const [state, setState] = useState<CareerStateRecord | null>(null)
  const [snapshot, setSnapshot] = useState<FinanceSnapshot | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reloadToken, setReloadToken] = useState(0)

  useEffect(() => {
    let cancelled = false
    async function load() {
      setLoading(true)
      setError(null)
      try {
        // Pega a carreira ativa do usuário (mesma regra do restante do app).
        const careers = await careerService.listUserCareers()
        if (careers.length === 0) {
          throw new Error('Nenhuma carreira ativa encontrada para o usuário.')
        }
        const requestedCareerId = readCareerIdFromLocation()
        const activeId =
          requestedCareerId && careers.some((c) => c.id === requestedCareerId)
            ? requestedCareerId
            : localStorage.getItem(careerService.getActiveCareerStorageKey())
        const selected =
          (activeId ? careers.find((c) => c.id === activeId) : undefined) ?? careers[0]

        // Carrega o estado uma única vez e reutiliza em todas as abas.
        const careerState = await careerService.getCareerState(selected.id)
        if (!careerState) {
          throw new Error('Não foi possível carregar o estado financeiro da carreira.')
        }
        const summary = await careerService.getCareerSummary(selected)
        const seasonYear = summary.seasonYear

        // Contratos + propostas a partir do ledger (sem duplicar fetch do estado).
        // Nada é gravado aqui: a página é somente leitura sobre os dados da carreira.
        const { updatedState, contracts } = ensureSponsorContractsInLedger(
          careerState,
          selected.managed_team_id,
          seasonYear,
        )

        const { updatedState: stateWithProposals, proposals } = getOrInitializeSponsorProposals({
          careerState: updatedState,
          teamId: selected.managed_team_id,
          currentYear: seasonYear,
          currentRound: summary.currentRound,
        })

        // Extrato: janela dos 300 recibos mais recentes (FIN-PERF-01), com total.
        const baseFilter = `career_id = "${selected.id}"`
        let receipts: CareerReceiptRecord[] = []
        let receiptsTotal = 0
        try {
          const result = await pb.collection('career_receipts').getList(1, RECEIPT_PAGE_LIMIT, {
            filter: baseFilter,
            sort: '-created',
          })
          receipts = (result.items as unknown as CareerReceiptRecord[]) || []
          receiptsTotal = result.totalItems
        } catch {
          receipts = []
          receiptsTotal = 0
        }

        if (cancelled) return
        setSnapshot({
          career: selected,
          state: stateWithProposals,
          receipts,
          receiptsTotal,
          sponsorContracts: contracts,
          sponsorProposals: proposals,
          teamName: summary.teamName,
          seasonYear: summary.seasonYear,
          currentRound: summary.currentRound,
          totalRounds: summary.totalRounds,
        })
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : 'Falha ao carregar os dados financeiros da carreira.',
          )
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    load()
    return () => {
      cancelled = true
    }
  }, [reloadToken])

  // Sincroniza o objeto `career` com o snapshot carregado (a página é
  // somente leitura: nenhuma escrita em banco acontece nas abas).
  useEffect(() => {
    if (snapshot) setCareer(snapshot.career)
  }, [snapshot])

  const handleProposalUpdated = useCallback((updatedState: CareerStateRecord) => {
    setState(updatedState)
    setSnapshot((prev) => (prev ? { ...prev, state: updatedState } : prev))
  }, [])

  const tabItems: NavigationTabItem[] = useMemo(
    () =>
      TAB_IDS.map((id) => ({
        value: id,
        label: TAB_LABELS[id],
      })),
    [],
  )

  // Contexto da carreira acessível entre as abas (equipe/temporada/caixa/margem).
  const context = useMemo(() => {
    if (!snapshot) return null
    const t = computeTotals(
      snapshot.state,
      snapshot.receipts,
      snapshot.sponsorContracts,
      snapshot.seasonYear,
    )
    return {
      teamName: snapshot.teamName,
      seasonYear: snapshot.seasonYear,
      roundLabel: `GP ${snapshot.currentRound}/${snapshot.totalRounds}`,
      availableCash: formatUsdMillions(t.availableCash),
      margin: formatUsdMillions(t.capEffectiveMargin),
    }
  }, [snapshot])

  if (loading && !snapshot && !error) {
    return (
      <div className="apx2fin-page" role="region" aria-label="Finanças e Teto da Equipe">
        <LoadingState variant="skeleton" preset="metric" label="Carregando finanças da equipe…" />
      </div>
    )
  }

  if (error) {
    return (
      <div className="apx2fin-page">
        <ErrorState
          title="Não foi possível abrir as Finanças"
          message={error}
          action={
            <DsButton onClick={() => setReloadToken((t) => t + 1)}>Tentar novamente</DsButton>
          }
        />
      </div>
    )
  }

  if (!career || !state || !snapshot) {
    return null
  }

  return (
    <div className="apx2fin-page">
      <header className="apx2fin-header">
        <Link to="/equipe" className="apx2fin-back">
          ← Minha Equipe
        </Link>
        <h1 className="apx2fin-title">Finanças e Teto da Equipe</h1>
      </header>

      <NavigationTabs
        items={tabItems}
        value={tab}
        aria-label="Seções das Finanças e Teto"
        onValueChange={(id) => setTab(id as TabId)}
      />

      <div className="apx2fin-body">
        {tab === 'visao' && <FinanceOverviewTab snapshot={snapshot} />}
        {tab === 'contratos' && (
          <FinanceContractsTab
            snapshot={snapshot}
            totals={computeTotals(
              snapshot.state,
              snapshot.receipts,
              snapshot.sponsorContracts,
              snapshot.seasonYear,
            )}
            rows={snapshot.sponsorContracts.map((c) => toCommercialRow(c, snapshot.seasonYear))}
            careerYear={snapshot.seasonYear}
          />
        )}
        {tab === 'mercado' && (
          <FinanceMarketTab
            snapshot={snapshot}
            proposals={snapshot.sponsorProposals}
            onProposalsUpdated={handleProposalUpdated}
          />
        )}
        {tab === 'extrato' && <FinanceLedgerTab snapshot={snapshot} />}
      </div>
    </div>
  )
}

export function TeamFinancesPage() {
  return (
    <PageErrorBoundary>
      <TeamFinancesPageInner />
    </PageErrorBoundary>
  )
}

export default TeamFinancesPage
