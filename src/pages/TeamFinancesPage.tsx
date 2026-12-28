import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import pb from '@/lib/pocketbase/client'
import { careerService, type CareerReceiptRecord, type CareerStateRecord } from '@/services/career'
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
import FinanceCommercialIdentityTab from './finances/FinanceCommercialIdentityTab'
import { buildCommercialIdentitySnapshot } from './finances/commercialIdentityModel'
import { findCanonicalDriver } from '@/data/game'
import {
  RECEIPT_PAGE_LIMIT,
  computeTotals,
  formatUsdMillions,
  toCommercialRow,
  type FinanceSnapshot,
} from './finances/financesModel'
import './finances/team-finances-tabs.css'
import './finances/team-commercial-identity.css'

const TAB_IDS = ['visao', 'contratos', 'mercado', 'extrato', 'identidade'] as const
type TabId = (typeof TAB_IDS)[number]

/** Rótulo do número preferido do piloto (ou null quando não catalogado). */
function driverNumberLabel(driverId: string | null | undefined): string | null {
  if (!driverId) return null
  const d = findCanonicalDriver(driverId)
  return d?.numeroPreferido != null ? String(d.numeroPreferido) : null
}

const TAB_LABELS: Record<TabId, string> = {
  visao: 'Visão financeira',
  contratos: 'Contratos comerciais',
  mercado: 'Mercado e negociação',
  extrato: 'Extrato financeiro',
  identidade: 'Identidade Comercial',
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
  const [state, setState] = useState<CareerStateRecord | null>(null)
  const [snapshot, setSnapshot] = useState<FinanceSnapshot | null>(null)
  // Identidade dos pilotos titulares (nomes reais + números), resolvidos no load.
  const [driverIdentity, setDriverIdentity] = useState<{
    driver1Name: string
    driver2Name: string
    driver1Number: string | null
    driver2Number: string | null
  } | null>(null)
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

        // SPONSOR-MAP-06 (28/12/2026) — O `await` NÃO É DETALHE.
        //
        // `getOrInitializeSponsorProposals` virou assíncrona (precisa gravar as
        // ofertas no banco). Sem o `await` aqui, `stateWithProposals` virava uma
        // Promise e a tela inteira caía com
        // "Cannot read properties of undefined (reading 'cash_balance')".
        const { updatedState: stateWithProposals, proposals } =
          await getOrInitializeSponsorProposals({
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
        if (cancelled) return
        // Pilotos titulares: ledger de contratos (autoridade) com fallback
        // para o teams_config_frozen da carreira — mesmas fontes do summary.
        const cfgFrozen = selected.teams_config_frozen?.find(
          (tc) => tc.teamId === selected.managed_team_id,
        )
        const d1Id = stateWithProposals.contracts_ledger?.driver1?.driverId || cfgFrozen?.driver1Id
        const d2Id = stateWithProposals.contracts_ledger?.driver2?.driverId || cfgFrozen?.driver2Id
        setDriverIdentity({
          driver1Name: summary.driver1Name,
          driver2Name: summary.driver2Name,
          driver1Number: driverNumberLabel(d1Id),
          driver2Number: driverNumberLabel(d2Id),
        })
        // FIM-FIN-RUNTIME-01: o estado da carreira precisa ficar no state do
        // React também. Sem isto, `state` permanecia null e a guarda
        // `if (!career || !state || !snapshot) return null` escondia a página
        // inteira em silêncio (só cabeçalho global, fundo e rodapé visíveis).
        setState(stateWithProposals)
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

  // Snapshot da aba Identidade Comercial: APENAS contratos ativos
  // (propostas abertas nunca entram). Associação área↔patrocinador é
  // demonstrativa (Fase A) e não persiste nada.
  const identitySnapshot = useMemo(() => {
    if (!snapshot) return null
    return buildCommercialIdentitySnapshot(
      snapshot.sponsorContracts
        .filter((c) => c.status === 'ACTIVE')
        .map((c) => ({
          id: c.id,
          sponsorName: c.sponsorName,
          type: c.type === 'MAIN' ? ('MAIN' as const) : ('SECONDARY' as const),
          fixedPaymentUsd: Number(c.fixedPaymentUsd) || 0,
          paymentFrequency: c.paymentFrequency,
        })),
      snapshot.totalRounds,
    )
  }, [snapshot])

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

  if (!snapshot) {
    // Defensivo: sem snapshot, sem loading e sem erro não deve acontecer —
    // se acontecer, mostra mensagem em vez de tela em branco.
    return (
      <div className="apx2fin-page">
        <ErrorState
          title="Finanças indisponíveis"
          message="Não foi possível carregar o estado financeiro da carreira. Tente novamente."
          action={
            <DsButton onClick={() => setReloadToken((t) => t + 1)}>Tentar novamente</DsButton>
          }
        />
      </div>
    )
  }

  return (
    <div className="apx2fin-page">
      <header className="apx2fin-header">
        <Link to="/equipe" className="apx2fin-back">
          ← Minha Equipe
        </Link>
        <h1 className="apx2fin-title">Finanças e Teto da Equipe</h1>
      </header>

      {context && (
        <p className="apx2fin-context">
          {context.teamName} · Temporada {context.seasonYear} · {context.roundLabel} · Caixa
          disponível {context.availableCash} · Margem no teto {context.margin}
        </p>
      )}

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
        {tab === 'identidade' && identitySnapshot && driverIdentity && (
          <FinanceCommercialIdentityTab
            snapshot={identitySnapshot}
            driver1Name={driverIdentity.driver1Name}
            driver2Name={driverIdentity.driver2Name}
            driver1Number={driverIdentity.driver1Number}
            driver2Number={driverIdentity.driver2Number}
            baseIncomeAnnual={
              computeTotals(
                snapshot.state,
                snapshot.receipts,
                snapshot.sponsorContracts,
                snapshot.seasonYear,
              ).baseIncomeAnnual
            }
            activeContracts={snapshot.sponsorContracts
              .filter((c) => c.status === 'ACTIVE')
              .map((c) => ({
                id: c.id,
                sponsorName: c.sponsorName,
                type: c.type === 'MAIN' ? ('MAIN' as const) : ('SECONDARY' as const),
                fixedPaymentUsd: Number(c.fixedPaymentUsd) || 0,
                paymentFrequency: c.paymentFrequency,
              }))}
            career={snapshot.career}
            careerState={snapshot.state}
            contracts={snapshot.sponsorContracts}
            proposals={snapshot.sponsorProposals}
            seasonYear={snapshot.seasonYear}
            currentRound={snapshot.currentRound}
            onStateUpdated={(s) => {
              setState(s)
              setSnapshot((prev) => (prev ? { ...prev, state: s } : prev))
              setReloadToken((t) => t + 1)
            }}
          />
        )}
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
