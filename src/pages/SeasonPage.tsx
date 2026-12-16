import { useEffect, useState } from 'react'
import { useSearchParams, useNavigate } from 'react-router-dom'
import { Trophy, RefreshCw, History } from 'lucide-react'
import {
  careerService,
  CareerRecord,
  CareerStateRecord,
  CareerReceiptRecord,
} from '@/services/career'
import {
  teamManagementService,
  SeasonRecord,
  SeasonEventRecord,
  CarComponentRecord,
} from '@/services/teamManagement'
import { teams, drivers, findCanonicalDriver } from '@/data/game'
import { readChallengerState } from '@/services/challengerService'
import pb from '@/lib/pocketbase/client'
import { Button } from '@/components/ui/button'
import { toast } from 'sonner'
import { GrandPrixModal } from '@/components/GrandPrixModal'
import { SeasonRecapModal } from '@/components/season/SeasonRecapModal'
import { seasonRecapService, SeasonRecapSnapshot } from '@/services/seasonRecapService'
import { SeasonTeamReplacementModal } from '@/components/season/SeasonTeamReplacementModal'
import {
  seasonTeamReplacementService,
  identifyEligibleTeam,
  getAvailableCandidateTeams,
  type EligibleTeamDTO,
  type CandidateTeamDTO,
} from '@/services/seasonTeamReplacementService'
import { Season2027RepairPanel } from '@/components/season/Season2027RepairPanel'
import { Season2027PropagatePanel } from '@/components/season/Season2027PropagatePanel'
import { Season2027StandingsIdentityRepairPanel } from '@/components/season/Season2027StandingsIdentityRepairPanel'
import { WeekendStateRecoveryPanel } from '@/components/season/WeekendStateRecoveryPanel'
import type { RaceSimulationResult, CarSetupConfig } from '@/services/raceEngine'
import { WeekendSimulationModal } from '@/components/weekend/WeekendSimulationModal'
import {
  weekendSimulationService,
  type WeekendSimulationProgress,
  type WeekendSimulationSummary,
} from '@/services/weekendSimulationService'
import { SeasonHeaderBand } from '@/components/season/SeasonHeaderBand'
import { SeasonTabsNav, type SeasonTab } from '@/components/season/SeasonTabsNav'
import { SeasonCalendarOverview } from '@/components/season/SeasonCalendarOverview'
import { SeasonOverviewTab } from '@/components/season/SeasonOverviewTab'
import { circuits } from '@/data/game'

export function SeasonPage() {
  const navigate = useNavigate()
  const [career, setCareer] = useState<CareerRecord | null>(null)
  const [state, setState] = useState<CareerStateRecord | null>(null)
  const [season, setSeason] = useState<SeasonRecord | null>(null)
  const [events, setEvents] = useState<SeasonEventRecord[]>([])
  const [components, setComponents] = useState<CarComponentRecord[]>([])
  const [receipts, setReceipts] = useState<CareerReceiptRecord[]>([])
  // UX-08A: a aba ativa vive na URL (?aba=overview|calendar|drivers|constructors).
  // Visão geral é o DEFAULT (novo). Links legados /temporada?aba=drivers|constructors
  // continuam funcionando exatamente como antes.
  const [searchParams, setSearchParams] = useSearchParams()
  const abaParam = searchParams.get('aba')
  const activeTab: SeasonTab =
    abaParam === 'overview' || abaParam === 'drivers' || abaParam === 'constructors'
      ? abaParam
      : abaParam === 'calendar'
        ? 'calendar'
        : 'overview' // default quando ?aba= não vem
  const setActiveTab = (tab: SeasonTab) => {
    setSearchParams(tab === 'overview' ? {} : { aba: tab })
  }
  const [loading, setLoading] = useState(true)
  const [advancing, setAdvancing] = useState(false)
  const [transitioning, setTransitioning] = useState(false)
  const [gpModalOpen, setGpModalOpen] = useState(false)
  const [simModalOpen, setSimModalOpen] = useState(false)
  const [recapModalOpen, setRecapModalOpen] = useState(false)
  const [replacementModalOpen, setReplacementModalOpen] = useState(false)
  const [eligibleTeam, setEligibleTeam] = useState<EligibleTeamDTO | null>(null)
  const [replacementCandidates, setReplacementCandidates] = useState<CandidateTeamDTO[]>([])
  const [recapSnapshot, setRecapSnapshot] = useState<SeasonRecapSnapshot | null>(null)
  const [isHistoricalRecap, setIsHistoricalRecap] = useState(false)
  const [pastSeasons, setPastSeasons] = useState<number[]>([])
  const [selectedPastYear, setSelectedPastYear] = useState<number | null>(null)
  const [simulatingEvent, setSimulatingEvent] = useState<SeasonEventRecord | null>(null)
  const [isSimulating, setIsSimulating] = useState(false)
  const [simProgress, setSimProgress] = useState<WeekendSimulationProgress | null>(null)
  const [simSummary, setSimSummary] = useState<WeekendSimulationSummary | null>(null)
  // UX-08 (correção final): a Visão geral não tem mais acesso a "Detalhes" —
  // sem estado do CircuitDetailDialog nesta página (o componente segue no
  // projeto, disponível a outras páginas).

  const loadData = async () => {
    try {
      setLoading(true)
      const activeCareer = await careerService.getActiveCareer()
      if (activeCareer) {
        setCareer(activeCareer)
        const s = await careerService.getCareerState(activeCareer.id)
        setState(s)
        const { season: sn, events: evs } =
          await teamManagementService.ensureSeasonInitialized(activeCareer)
        setSeason(sn)
        setEvents(evs)
        const comps = await teamManagementService.getCarComponents(activeCareer.id)
        setComponents(comps)
        const recs = await careerService.getCareerReceipts(
          activeCareer.id,
          'DRIVER_LICENCE_KM_RECORDED',
        )
        setReceipts(recs)

        // Buscar anos anteriores para histórico
        try {
          const allSeasons = await pb.collection('seasons').getFullList<SeasonRecord>({
            filter: `career_id = "${activeCareer.id}"`,
            sort: 'year',
          })
          const pastYears = allSeasons
            .map((s) => s.year)
            .filter((y) => y < sn.year || (sn.status === 'COMPLETED' && y <= sn.year))
          setPastSeasons(pastYears)
        } catch {
          setPastSeasons([])
        }
      }
    } catch {
      toast.error('Erro ao carregar dados da temporada')
    } finally {
      setLoading(false)
    }
  }

  // STANDINGS-RECOVERY-01 (30/11/2026): ao abrir a temporada, se o fechamento
  // anterior deixou uma pendência de classificação (falha transitória na
  // reconstrução do Mundial), tenta reprocessar UMA vez. Não repete o fechamento
  // da corrida: só reescreve as duas tabelas a partir dos artefatos homologados.
  //
  // Silencioso por desenho: se não houver pendência, não faz nada; se ainda
  // falhar, mantém a pendência e a tela segue funcionando.
  const [recuperouClassificacao, setRecuperouClassificacao] = useState(false)
  useEffect(() => {
    loadData()
  }, [])

  useEffect(() => {
    if (recuperouClassificacao || !career) return
    setRecuperouClassificacao(true)
    void (async () => {
      try {
        const { recuperarClassificacaoPendente } =
          await import('@/services/standingsRecoveryService')
        const r = await recuperarClassificacaoPendente(career.id)
        if (r.tentou && r.limpouPendencia) {
          toast.success(`Classificação recuperada: ${r.drivers} pilotos · ${r.totalPontos} pts`)
          await loadData()
        } else if (r.tentou) {
          console.warn('[STANDINGS-RECOVERY-01] pendência mantida:', r.motivo)
        }
      } catch (err) {
        console.warn('[STANDINGS-RECOVERY-01] recuperação não executada:', err)
      }
    })()
  }, [career, recuperouClassificacao])

  if (loading || !career || !season) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh]">
        <RefreshCw className="w-8 h-8 animate-spin text-primary" />
      </div>
    )
  }

  const currentEvent =
    events.find((ev) => ev.round === season.current_round && ev.status !== 'COMPLETED') ||
    events.find((ev) => ev.status !== 'COMPLETED') ||
    events.find((ev) => ev.round === season.current_round) ||
    events[0]

  // Abertura do fluxo completo do Grande Prêmio
  const handleOpenGrandPrixModal = () => {
    if (!currentEvent || currentEvent.status === 'COMPLETED') {
      toast.info('Temporada já concluída ou sem rodada pendente.')
      return
    }
    setGpModalOpen(true)
  }

  // UX-08 (correção final): a Visão geral não tem mais acesso a "Detalhes" —
  // o CircuitDetailDialog permanece no projeto, disponível a outras páginas.

  // Abertura do modal de simulação de fim de semana (WEEKEND-SIM-01)
  const handleOpenSimulationModal = (ev: SeasonEventRecord) => {
    if (!season) return
    const check = weekendSimulationService.canSimulateEvent(season, ev)
    if (!check.allowed) {
      toast.error(check.reason || 'Etapa não pode ser simulada.')
      return
    }
    setSimulatingEvent(ev)
    setSimSummary(null)
    setSimProgress(null)
    setSimModalOpen(true)
  }

  // Execução da simulação autônoma canônica
  const handleExecuteSimulation = async () => {
    if (!career || !season || !simulatingEvent) return
    try {
      setIsSimulating(true)
      // SIM-WEEKEND-DEADLOCK-01: a simulação roda no navegador. Se ela não terminar, a
      // promessa nunca resolve e o modal fica em "Simulando..." para sempre — sem erro e
      // sem saída, porque nesse estado o modal ignora o fechamento. O timeout garante que
      // a espera acabe e o jogador veja uma mensagem em vez de uma tela parada.
      const { comTimeout } = await import('@/lib/pbRetry')
      const res = await comTimeout(
        () =>
          weekendSimulationService.simulateWeekend(career, season, simulatingEvent, {
            onProgress: (prog) => {
              setSimProgress(prog)
            },
          }),
        180000,
        'A simulação do fim de semana não terminou em 3 minutos. Nada foi oficializado — tente novamente. Se repetir, recarregue a página antes de tentar.',
      )
      setSimSummary(res)
      toast.success(`Fim de semana em ${res.trackName} simulado com sucesso!`)
      await loadData()
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Falha na simulação do fim de semana')
      setIsSimulating(false)
    } finally {
      setIsSimulating(false)
    }
  }

  // Oficialização do resultado gerado pelo Race Engine
  const handleOfficializeGP = async (
    simResult: RaceSimulationResult,
    setups: { car1: CarSetupConfig; car2: CarSetupConfig },
  ) => {
    if (!currentEvent) return
    try {
      setAdvancing(true)
      const res = await teamManagementService.advanceNextRound(
        career,
        season,
        currentEvent,
        simResult,
        setups,
      )
      setSeason(res.updatedSeason)
      toast.success(
        `GP Oficial #${currentEvent.round} (${currentEvent.track_name}) oficializado com sucesso! Pontos e desgastes persistidos.`,
      )
      await loadData()
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Falha na oficialização do GP')
      throw err
    } finally {
      setAdvancing(false)
    }
  }

  // Executa o processamento real de fechamento da temporada
  const executeSeasonClosingTransition = async () => {
    if (!career || !season) return
    // RATE-LIMIT-BATCH-01: o 429 "Too Many Requests" é transitório e já é re-tentado
    // com backoff pelo comRetry do lote. Se ainda assim escapar um erro cru
    // (ClientResponseError), o jogador vê uma mensagem clara — nunca o texto cru do
    // servidor — e a re-execução pelo recibo idempotente é segura.
    const mensagemAmigavelDeErro = (err: unknown): string => {
      if (err instanceof Error) {
        if (/too many requests|429/i.test(err.message)) {
          return 'O servidor está ocupado (muitas requisições). A transição foi interrompida com segurança — aguarde alguns segundos e clique em "Encerrar Temporada" novamente para concluí-la.'
        }
        if (/failed to fetch|network|load failed/i.test(err.message)) {
          return 'Falha de conexão com o servidor. Verifique sua internet e clique em "Encerrar Temporada" novamente — a transição é retomada de onde parou, sem duplicar efeitos.'
        }
        return err.message
      }
      return 'Falha na transição anual'
    }
    try {
      setTransitioning(true)

      // 1. Processar a virada anual canônica (mercado, roster, progressão, etc.)
      await teamManagementService.closeAndTransitionSeason(career, season)

      // 2. Gerar ou obter o snapshot do Season Recap para o ano encerrado
      const { snapshot } = await seasonRecapService.getOrBuildSeasonRecap({
        career,
        season,
        events,
        careerState: state,
      })

      // 3. Exibir o Recap para o jogador antes de navegar para a próxima temporada
      setRecapSnapshot(snapshot)
      setIsHistoricalRecap(false)
      setRecapModalOpen(true)

      toast.success(
        `Temporada ${season.year} concluída com sucesso! Confira o resumo de encerramento.`,
      )
    } catch (err: unknown) {
      // BATCH-REJECT-FALLBACK-01: o erro cru do backend não vaza mais para a
      // tela — a transição grava progresso idempotente (recibo + componentes
      // RETIRED/criados), então a operação sempre pode ser retomada clicando
      // em "Encerrar Temporada" novamente.
      //
      // SEASON-TRANSITION-ERROR-01 (19/11/2026): o detalhe ia SÓ para o console.
      // Três tentativas seguidas mostraram a mesma frase sem motivo, e precisei caçar
      // no log do servidor um erro que o app já tinha em mãos. Agora o motivo sobe na
      // tela, junto da mensagem de retomada.
      console.warn('[SEASON-TRANSITION] Falha na transição anual:', err)
      const detalhe = err instanceof Error ? err.message : String(err ?? '')
      const legivel = detalhe && detalhe !== 'undefined' ? detalhe : 'motivo não informado'
      toast.error(
        `A operação está incompleta e pode ser retomada após nova tentativa. Motivo: ${legivel}`,
        { duration: 15000 },
      )
    } finally {
      setTransitioning(false)
    }
  }

  // Transição anual de temporada (INV-02 + SEASON-TEAM-REPLACEMENT-01 + SEASON-RECAP-01)
  const handleSeasonTransition = async () => {
    if (!career || !season) return
    try {
      // 0. SEASON-TEAM-REPLACEMENT-01: Verificar se já existe decisão persistida de substituição
      const existingDecision = await seasonTeamReplacementService.getPersistedDecision(
        career.id,
        season.year,
      )

      if (!existingDecision) {
        // Se ainda não foi decidida, identificar a equipe elegível (última colocada no mundial de construtores)
        const eligible = identifyEligibleTeam({
          season,
          managedTeamId: career.managed_team_id,
          teamsConfigFrozen: career.teams_config_frozen || [],
        })

        if (eligible) {
          // Identificar candidatas ativas no grid atual
          const activeIds =
            season.constructors_standings && season.constructors_standings.length > 0
              ? season.constructors_standings.map((c) => c.teamId)
              : (career.teams_config_frozen || []).map((f) => f.teamId)

          const candidatesBase = getAvailableCandidateTeams({ activeTeamIds: activeIds })
          const candidates = await enriquecerCandidatasComChallenger(candidatesBase)

          setEligibleTeam(eligible)
          setReplacementCandidates(candidates)
          setReplacementModalOpen(true)
          return
        }
      }

      // Se a decisão já existe ou não há elegível, executar a transição diretamente
      await executeSeasonClosingTransition()
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Falha ao iniciar transição')
    }
  }

  /**
   * ENTREGA-04, item 2 — CANDIDATAS DA CHALLENGER NO MODAL EXISTENTE.
   *
   * O modal de substituição já pergunta "manter ou trocar" e já persiste a
   * decisão. Faltava ele OFERECER as equipes da Challenger: as candidatas que
   * ele montava eram só as do catálogo que não estavam no grid.
   *
   * Aqui a lista é enriquecida com as equipes da Challenger da carreira, sem
   * duplicar: equipe que já está no grid não entra duas vezes, e o modal é o
   * MESMO — não há tela nova.
   */
  const enriquecerCandidatasComChallenger = async (
    base: CandidateTeamDTO[],
  ): Promise<CandidateTeamDTO[]> => {
    if (!career) return base
    try {
      const estado = await careerService.getCareerState(career.id)
      const challenger = readChallengerState(estado)
      if (!challenger) return base

      const ativos = new Set(base.map((c) => c.id))
      const daChallenger: CandidateTeamDTO[] = challenger.teams
        .filter((t) => !ativos.has(t.teamId))
        .map((t) => {
          const cat = teams.find((x) => x.id === t.teamId)
          return {
            id: t.teamId,
            name: t.teamName,
            code: cat?.codigo || t.teamName.slice(0, 3).toUpperCase(),
            country: cat?.pais || '',
            countryCode: cat?.codigoPais || '',
            primaryColor: cat?.corPrimaria || '#D4AF37',
            secondaryColor: cat?.corSecundaria || '#1a1a1a',
            logoUrl: cat?.emblema,
            carImageUrl: cat?.imagem,
            engineId: t.engineId,
          }
        })

      // Challenger primeiro: é a novidade da temporada e a razão de existir do
      // campeonato paralelo — quem sobe, sobe de lá.
      return [...daChallenger, ...base]
    } catch {
      return base
    }
  }

  // Confirmação de manutenção da equipe pelo modal
  const handleConfirmKeepTeam = async () => {
    if (!career || !season || !eligibleTeam) return
    try {
      await seasonTeamReplacementService.persistDecision({
        career,
        season,
        eligibleTeamId: eligibleTeam.teamId,
        decision: 'KEEP_TEAM',
      })
      setReplacementModalOpen(false)
      await executeSeasonClosingTransition()
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Falha ao salvar decisão de grade')
    }
  }

  // Confirmação de substituição da equipe pelo modal
  const handleConfirmReplaceTeam = async (incomingTeamId: string) => {
    if (!career || !season || !eligibleTeam) return
    try {
      await seasonTeamReplacementService.persistDecision({
        career,
        season,
        eligibleTeamId: eligibleTeam.teamId,
        decision: 'REPLACE_TEAM',
        incomingTeamId,
      })
      setReplacementModalOpen(false)
      await executeSeasonClosingTransition()
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Falha ao registrar substituição de equipe')
    }
  }

  // Reabertura histórica do Season Recap
  const handleOpenHistoricalRecap = async (year: number) => {
    if (!career) return
    try {
      setSelectedPastYear(year)
      let snap = await seasonRecapService.getHistoricalRecap(career.id, year)
      if (!snap && season && season.year === year) {
        // Fallback para temporada atual caso esteja concluída
        const res = await seasonRecapService.getOrBuildSeasonRecap({
          career,
          season,
          events,
          careerState: state,
        })
        snap = res.snapshot
      }

      if (snap) {
        setRecapSnapshot(snap)
        setIsHistoricalRecap(true)
        setRecapModalOpen(true)
      } else {
        toast.info(`Nenhum resumo arquivado para o ano ${year}.`)
      }
    } catch {
      toast.error(`Erro ao carregar resumo da temporada ${year}`)
    }
  }

  // Conclusão do Recap e liberação da navegação para o próximo ano
  const handleConfirmNextSeason = async () => {
    setRecapModalOpen(false)
    await loadData()
  }

  return (
    <div className="space-y-6 animate-in fade-in">
      <SeasonHeaderBand
        career={career}
        season={season}
        events={events}
        nextEvent={
          season.status === 'COMPLETED' || currentEvent.status === 'COMPLETED'
            ? undefined
            : currentEvent
        }
      />

      {/* Abas: Visão geral | Calendário | Mundial de Pilotos | Mundial de Construtores | Radar */}
      <SeasonTabsNav active={activeTab} onChange={setActiveTab} />

      {/* Painéis regulamentares/reparos (2027): preservados, abaixo das abas */}
      {season.year === 2027 && (
        <Season2027RepairPanel career={career} season={season} onApplied={loadData} />
      )}

      {season.year === 2027 && (
        <Season2027PropagatePanel career={career} season={season} onApplied={loadData} />
      )}

      {season.year === 2027 && (
        <Season2027StandingsIdentityRepairPanel
          career={career}
          season={season}
          onApplied={loadData}
        />
      )}

      {/* Seletor de Resumo Histórico caso haja anos anteriores */}
      {pastSeasons.length > 0 && (
        <div className="p-3 rounded-xl border border-border/40 bg-card/40 flex flex-wrap items-center justify-between gap-3 text-xs">
          <span className="font-mono text-muted-foreground flex items-center gap-1.5">
            <History className="w-3.5 h-3.5 text-primary" /> Histórico de Resumos de Temporada:
          </span>
          <div className="flex items-center gap-2 flex-wrap">
            {pastSeasons.map((yr) => (
              <Button
                key={yr}
                variant="outline"
                size="sm"
                onClick={() => handleOpenHistoricalRecap(yr)}
                className="h-7 text-xs font-mono"
              >
                Resumo {yr}
              </Button>
            ))}
          </div>
        </div>
      )}

      {/* Visão de Calendário */}
      {activeTab === 'calendar' && (
        <div className="space-y-4">
          <SeasonCalendarOverview
            season={season}
            events={events}
            circuits={circuits}
            onSimulate={handleOpenSimulationModal}
            onAdjust={handleOpenGrandPrixModal}
            onOpenWeekend={(ev) => navigate(`/temporada/fim-de-semana/${ev.id}`)}
            onOpenResult={(ev) => navigate(`/temporada/resultado/${ev.id}`)}
          />
        </div>
      )}

      {/* Visão de Classificação (Pontuação FIA Canônica INV-01) */}
      {activeTab === 'constructors' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Construtores */}
          <div className="rounded-2xl border border-border/50 bg-card/40 p-6 backdrop-blur space-y-4">
            <h3 className="font-bold text-lg flex items-center gap-2">
              <Trophy className="w-5 h-5 text-amber-400" /> Mundial de Construtores
            </h3>
            <div className="space-y-2">
              {season.constructors_standings?.map((cs, idx) => {
                const isManaged = cs.teamId === career.managed_team_id
                return (
                  <div
                    key={cs.teamId}
                    className={`p-3 rounded-xl border flex items-center justify-between text-xs font-mono ${
                      isManaged
                        ? 'border-primary bg-primary/20 font-bold'
                        : 'border-border/30 bg-black/40'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <span className="w-6 text-center text-muted-foreground font-black">
                        {idx + 1}º
                      </span>
                      <div>
                        <p className="text-sm text-foreground">{cs.teamName}</p>
                        <span className="text-[11px] text-muted-foreground">{cs.teamCode}</span>
                      </div>
                    </div>
                    <div className="text-right">
                      <span className="text-base font-extrabold text-foreground">
                        {cs.points} pts
                      </span>
                      <span className="text-[10px] text-muted-foreground block">
                        {cs.wins} vitórias
                      </span>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      )}

      {activeTab === 'drivers' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Pilotos */}
          <div className="rounded-2xl border border-border/50 bg-card/40 p-6 backdrop-blur space-y-4">
            <h3 className="font-bold text-lg flex items-center gap-2">
              <Trophy className="w-5 h-5 text-primary" /> Mundial de Pilotos
            </h3>
            <div className="space-y-2 max-h-[600px] overflow-y-auto pr-1">
              {season.drivers_standings?.map((ds, idx) => (
                <div
                  key={ds.driverId}
                  className="p-3 rounded-xl border border-border/30 bg-black/40 flex items-center justify-between text-xs font-mono"
                >
                  <div className="flex items-center gap-3">
                    <span className="w-6 text-center text-muted-foreground font-black">
                      {idx + 1}º
                    </span>
                    <div>
                      {/* NAME-RESOLVE-01 (19/11/2026): a classificação mostrava o id
                          cru do piloto — "gen_86d890_2026_0001", "gen_38d97d_2027_0001"
                          — porque o registro de standings guarda o id quando o piloto
                          foi gerado proceduralmente e não está no catálogo fixo.
                          Ordem de resolução: catálogo -> nome do novato gerado
                          (career_state.contracts_ledger.generatedRookies) -> rótulo
                          legível derivado do próprio id (nunca o id cru na tela). */}
                      <p className="text-sm font-bold text-foreground">
                        {(() => {
                          const canon = findCanonicalDriver(ds.driverId)
                          if (canon?.nome) return canon.nome
                          const rookies =
                            (
                              state?.contracts_ledger as unknown as
                                | {
                                    generatedRookies?: Array<{ id?: string; nome?: string }>
                                  }
                                | undefined
                            )?.generatedRookies || []
                          const gen = rookies.find((r) => r?.id === ds.driverId)
                          if (gen?.nome) return gen.nome
                          const bruto = String(ds.driverName || ds.driverId || '')
                          if (bruto.startsWith('gen_')) {
                            const ano = bruto.match(/(\d{4})/)?.[1]
                            return `Novato ${ano || 'da base'} · ${bruto.slice(-4)}`
                          }
                          return bruto
                        })()}
                      </p>
                      <span className="text-[11px] text-muted-foreground">{ds.teamName}</span>
                    </div>
                  </div>
                  <div className="text-right">
                    <span className="text-base font-extrabold text-foreground">
                      {ds.points} pts
                    </span>
                    <span className="text-[10px] text-muted-foreground block">
                      {ds.wins} vitórias
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
      {/* Modal de Mudança na Grade — Substituição de Equipe (SEASON-TEAM-REPLACEMENT-01) */}
      {eligibleTeam && (
        <SeasonTeamReplacementModal
          isOpen={replacementModalOpen}
          onClose={() => setReplacementModalOpen(false)}
          seasonYear={season.year}
          targetSeasonYear={season.year + 1}
          eligibleTeam={eligibleTeam}
          candidates={replacementCandidates}
          onConfirmKeep={handleConfirmKeepTeam}
          onConfirmReplace={handleConfirmReplaceTeam}
        />
      )}

      {/* UX-08A — VISÃO GERAL: GP protagonista + progresso de sessões + janela 6 etapas.
          Bloco FORA do modal de substituição de equipe (correção de aninhamento). */}
      {activeTab === 'overview' && (
        <SeasonOverviewTab
          season={season}
          events={events}
          currentEvent={currentEvent}
          career={career}
          onOpenWeekend={(ev) => navigate(`/temporada/fim-de-semana/${ev.id}`)}
          onSimulate={handleOpenSimulationModal}
          onVerCalendario={() => setActiveTab('calendar')}
          onStateRepaired={loadData}
        />
      )}

      {/* Modal do Resumo da Temporada (SEASON-RECAP-01) */}
      {recapSnapshot && (
        <SeasonRecapModal
          isOpen={recapModalOpen}
          onClose={() => setRecapModalOpen(false)}
          snapshot={recapSnapshot}
          onConfirmNextSeason={handleConfirmNextSeason}
          isHistoricalView={isHistoricalRecap}
        />
      )}

      {/* Modal do Grande Prêmio */}
      {currentEvent && (
        <GrandPrixModal
          isOpen={gpModalOpen}
          onClose={() => setGpModalOpen(false)}
          career={career}
          season={season}
          event={currentEvent}
          components={components}
          onOfficialize={handleOfficializeGP}
        />
      )}

      {/* Modal de Simulação de Fim de Semana (WEEKEND-SIM-01) */}
      {simulatingEvent && (
        <WeekendSimulationModal
          isOpen={simModalOpen}
          onClose={() => {
            if (!isSimulating) setSimModalOpen(false)
          }}
          onConfirmSimulate={handleExecuteSimulation}
          isSimulating={isSimulating}
          progress={simProgress}
          summary={simSummary}
          isPartial={weekendSimulationService.canSimulateEvent(season, simulatingEvent).isPartial}
          roundNumber={simulatingEvent.round}
          trackName={simulatingEvent.track_name}
          onAdvanceToNextRound={async () => {
            setSimModalOpen(false)
            await loadData()
          }}
        />
      )}
    </div>
  )
}
