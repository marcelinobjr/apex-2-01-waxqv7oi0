/**
 * APEX GP Manager 2.0 — Weekend Hub Page (RACE-WEEKEND-01A)
 *
 * Ponto de entrada unificado para o Fim de Semana de Corrida:
 * - Renderiza as etapas na ordem canônica (Briefing -> TL1 -> TL2 -> TL3 -> ... -> Corrida)
 * - Garante gating rigoroso: não permite pular etapas não concluídas
 * - Navegação integrada com suporte a recarregamento sem perder o progresso
 */

import React, { useState, useEffect } from 'react'
import { useParams, useNavigate, useSearchParams } from 'react-router-dom'
import pb from '@/lib/pocketbase/client'
import { useAuth } from '@/contexts/AuthContext'
import { circuits, type Circuit } from '@/data/game'
import { careerService, type CareerRecord } from '@/services/career'
import type { SeasonRecord, SeasonEventRecord } from '@/services/teamManagement'
import { weekendStateService } from '@/services/weekendStateService'
import type { WeekendProgressState, WeekendStageCode } from '@/services/weekendModel'
import { CircuitBriefingPage } from '@/components/weekend/CircuitBriefingPage'
import { FreePracticeSessionPage } from '@/components/weekend/FreePracticeSessionPage'
import { QualifyingQ1SessionPage } from '@/components/weekend/QualifyingQ1SessionPage'
import { QualifyingStageSessionPage } from '@/components/weekend/QualifyingStageSessionPage'
import { TyreStrategyPanel } from '@/components/weekend/TyreStrategyPanel'
import { OfficialGridPage } from '@/components/weekend/OfficialGridPage'
import { RaceGridHomologatedPanel } from '@/components/weekend/RaceGridHomologatedPanel'

/**
 * WEEKEND-STEPPER-NAV-01 (12/11/2026): destino de navegação de cada etapa da esteira.
 *
 * Só etapas que vivem numa ROTA própria recebem destino. As sessões que rodam DENTRO do
 * WeekendHub (treinos livres, classificações, grids) ficam de fora de propósito: reabrir
 * uma sessão já concluída reescreveria resultado homologado.
 */
function stageNavTarget(stage: string, eventId?: string, currentStage?: string): string | null {
  if (!eventId) return null
  if (stage === 'Resultado Sprint') return `/temporada/resultado/${eventId}?mode=sprint`
  if (stage === 'Podium') return `/temporada/resultado/${eventId}`
  // 'Corrida' só é destino enquanto o fim de semana está NELA. Depois de concluída, reabrir
  // a tela ao vivo poderia remontar uma corrida já homologada — o mesmo tipo de dano que
  // custou a sprint do Miami. Quem já correu usa 'Podium' para rever o resultado.
  if (stage === 'Corrida' && currentStage === 'Corrida') {
    return `/temporada/corrida-live/${eventId}`
  }
  return null
}
import { WeekendSimulationModal } from '@/components/weekend/WeekendSimulationModal'
import {
  weekendSimulationService,
  type WeekendSimulationProgress,
  type WeekendSimulationSummary,
} from '@/services/weekendSimulationService'
import { FastForward } from 'lucide-react'
import { SessionSaveOverlay } from '@/components/weekend/SessionSaveOverlay'
import { toast } from 'sonner'
import { RaceLivePage } from '@/pages/RaceLivePage'
import type { RaceSimulationResult } from '@/services/raceEngine'
import { buildCompetitorsList, simulateQualifying } from '@/services/raceEngine'
import type { SprintRaceResultData } from '@/services/weekendModel'
import { findCanonicalDriver } from '@/data/game'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { SaveStatusIndicator } from '@/components/weekend/SaveStatusIndicator'
import {
  detectRecoverableSession,
  reconstructMinimalWeekendProgress,
  type RecoverableSessionInfo,
} from '@/services/seasonEventResultsService'
import {
  diagnoseUnconsolidatedRace,
  diagnoseUnconsolidatedSprint,
  recoverUnconsolidatedEvent,
} from '@/services/raceRecoveryService'
import {
  Flag,
  Compass,
  Timer,
  ChevronRight,
  AlertCircle,
  ArrowLeft,
  Zap,
  ShieldAlert,
  Trophy,
  CheckCircle2,
  Award,
  PlayCircle,
  RotateCcw,
} from 'lucide-react'

export const WeekendHubPage: React.FC = () => {
  const { eventId } = useParams<{ eventId: string }>()
  const navigate = useNavigate()
  const { user } = useAuth()
  // Lido no TOPO do componente: hooks não podem ser chamados depois de um
  // `return` antecipado (o lint acusa "called conditionally" e o React quebra
  // a ordem entre renders). O valor só é USADO mais abaixo, na escolha do painel.
  const [searchParams, setSearchParams] = useSearchParams()

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  // WEEKEND-LOAD-FIX-03: aviso NÃO bloqueante, com a mensagem real do erro.
  // Sem isto eu ficava adivinhando a causa remota; agora o dono me manda o texto.
  const [loadWarning, setLoadWarning] = useState<string | null>(null)
  const [career, setCareer] = useState<CareerRecord | null>(null)
  const [season, setSeason] = useState<SeasonRecord | null>(null)
  const [event, setEvent] = useState<SeasonEventRecord | null>(null)
  const [circuit, setCircuit] = useState<Circuit | null>(null)
  const [weekendState, setWeekendState] = useState<WeekendProgressState | null>(null)
  const [isPersistingTransition, setIsPersistingTransition] = useState(false)
  const [simModalOpen, setSimModalOpen] = useState(false)
  const [isSimulating, setIsSimulating] = useState(false)
  const [simProgress, setSimProgress] = useState<WeekendSimulationProgress | null>(null)
  const [simSummary, setSimSummary] = useState<WeekendSimulationSummary | null>(null)
  const [transitionErrorMessage, setTransitionErrorMessage] = useState<string | null>(null)
  const [recoverableSession, setRecoverableSession] = useState<RecoverableSessionInfo | null>(null)
  const [isRecovering, setIsRecovering] = useState(false)

  useEffect(() => {
    async function loadWeekend() {
      if (!eventId) return
      setLoading(true)
      setError(null)
      setLoadWarning(null)
      try {
        let ev = await pb.collection('season_events').getOne<SeasonEventRecord>(eventId)
        setEvent(ev)

        // RACE-HOMOLOG-RECOVERY-01C: a conclusão da sessão NUNCA pode deixar o evento
        // SCHEDULED com resultados preservados. Se a homologação falhou na conclusão,
        // este é o ponto mais cedo de recuperação: ao abrir o hub, homologa a partir do
        // estado persistido (sem re-simular, recibo idempotente) ou trava a
        // re-inicialização marcando o evento como RECOVERABLE.
        // A detecção cobre GP (interactiveSessionState) e Sprint (sprintInteractiveState);
        // a homologação usa o dispatcher canônico Sprint -> GP.
        if (ev.status !== 'COMPLETED') {
          const evRes = (ev.results || {}) as Record<string, unknown>
          const raceStateFinished = Boolean(
            (evRes.interactiveSessionState as { isFinished?: boolean } | undefined)?.isFinished,
          )
          const sprintStateFinished = Boolean(
            (evRes.sprintInteractiveState as { isFinished?: boolean } | undefined)?.isFinished,
          )
          const diag = diagnoseUnconsolidatedRace(ev)
          const diagSprint = diagnoseUnconsolidatedSprint(ev)
          const pendingRecovery =
            diag.canRecover || (raceStateFinished && ev.status === 'SCHEDULED')
          const pendingSprintRecovery =
            diagSprint.canRecover || (sprintStateFinished && ev.status === 'SCHEDULED')
          if (pendingRecovery || pendingSprintRecovery) {
            try {
              const rec = await recoverUnconsolidatedEvent(ev.id)
              if (rec.success) {
                const fixed = await pb.collection('season_events').getOne<SeasonEventRecord>(ev.id)
                ev = fixed
                setEvent(fixed)
                if (fixed.status === 'COMPLETED') {
                  // Sprint + GP consolidados: fim de semana encerrado, vai para o resultado.
                  toast.success(`Resultado de ${ev.track_name} homologado automaticamente.`)
                  navigate(`/temporada/resultado/${ev.id}`, { replace: true })
                  return
                }
                // Só a Sprint consolidou (a Sprint não encerra o fim de semana): segue a
                // esteira normal para o GP, já com o resultado da Sprint salvo no evento.
                toast.success(
                  `Sprint de ${ev.track_name} homologada automaticamente a partir do estado salvo.`,
                )
              }
            } catch (recErr) {
              console.warn('[RACE-HOMOLOG-RECOVERY-01C] Recuperação automática falhou:', recErr)
              try {
                ev = await pb.collection('season_events').update<SeasonEventRecord>(ev.id, {
                  status: 'RECOVERABLE',
                })
                setEvent(ev)
              } catch (stErr) {
                console.warn('[RACE-HOMOLOG-RECOVERY-01C] Falha ao marcar RECOVERABLE:', stErr)
              }
            }
          }
        }

        // Carrega carreira
        const car = await careerService.getCareerById(ev.career_id)
        if (!car) throw new Error('Carreira vinculada ao GP não encontrada.')
        setCareer(car)

        // Carrega temporada vinculada ao evento
        const sn = await pb.collection('seasons').getOne<SeasonRecord>(ev.season_id)
        setSeason(sn)

        // Circuito
        const cir = circuits.find((c) => c.id === ev.circuit_id) || circuits[0]
        setCircuit(cir)

        // Se o evento já está finalizado (COMPLETED), encaminha para o resultado oficial
        if (ev.status === 'COMPLETED') {
          navigate(`/temporada/resultado/${ev.id}`, { replace: true })
          return
        }

        // WE-STATE-PERSIST-01: Detectar se há sessão recuperável com checkpoint válido
        const rec = detectRecoverableSession(ev, car)
        setRecoverableSession(rec)

        // Estado do fim de semana.
        //
        // WEEKEND-LOAD-FIX-03 (16/11/2026): o dono continuava vendo "Erro no Fim de
        // Semana" no Baku mesmo depois do FIX-02, e eu NÃO conseguia reproduzir
        // (a tela exige login). Em vez de adivinhar de novo, a página deixa de ser
        // "tudo ou nada":
        //   1. cada passo acessório tem seu próprio try/catch;
        //   2. se o estado do fim de semana falhar, a página ABRE com um estado
        //      mínimo e mostra a mensagem real do erro num aviso — que o dono pode
        //      copiar e me mandar, em vez de "não foi possível carregar".
        let wkState: ReturnType<typeof weekendStateService.getWeekendState> | null = null
        try {
          wkState = weekendStateService.getWeekendState(ev, car)
        } catch (stateErr) {
          const msg = stateErr instanceof Error ? stateErr.message : String(stateErr)
          console.error('[WEEKEND-LOAD-FIX-03] getWeekendState falhou:', stateErr)
          setLoadWarning(`Falha ao montar o estado do fim de semana: ${msg}`)
          // Estado mínimo: abre a tela em BRIEFING para não travar o usuário.
          // Se até isso falhar, aí sim o load é interrompido — mas com o motivo.
          try {
            wkState = weekendStateService.getWeekendState({ ...ev, results: {} } as typeof ev, car)
          } catch (fallbackErr) {
            throw new Error(
              `estado mínimo também falhou: ${
                fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr)
              }`,
            )
          }
        }

        // Se estiver no Grid (ou GridSprint), garante reconciliação idempotente com o grid completo da carreira
        let competitors: ReturnType<typeof buildCompetitorsList> = []
        try {
          competitors = buildCompetitorsList(car)
        } catch (compErr) {
          console.error('[WEEKEND-LOAD-FIX-03] buildCompetitorsList falhou:', compErr)
          setLoadWarning(
            `Falha ao montar a lista de competidores: ${
              compErr instanceof Error ? compErr.message : String(compErr)
            }`,
          )
        }
        const expectedTotal = competitors.length
        if (expectedTotal > 0) {
          let stateNeedsPersist = false
          // WEEKEND-LOAD-FIX-02: a reconciliação do grid é ACESSÓRIA. Se ela
          // falhar, o fim de semana ainda tem de abrir — antes, um erro aqui
          // derrubava o load inteiro e a tela virava "Erro no Fim de Semana".
          try {
            // O grid precisa existir JÁ na engenharia de pneus: é a etapa que
            // antecede o grid na ordem correta (classificação -> engenharia ->
            // grid -> corrida), e a tela da engenharia mostra a formação. Se a
            // montagem só acontecesse na etapa 'Grid', quem entrasse na engenharia
            // veria grid vazio.
            if (wkState.currentStage === 'Grid' || wkState.currentStage === 'Strategy') {
              if (!wkState.officialGrid || wkState.officialGrid.length !== expectedTotal) {
                weekendStateService.buildOfficialGrid(ev, car, wkState)
                stateNeedsPersist = true
              }
            } else if (wkState.currentStage === 'GridSprint') {
              if (!wkState.sprintGrid || wkState.sprintGrid.length !== expectedTotal) {
                weekendStateService.buildSprintGrid(ev, car, wkState)
                stateNeedsPersist = true
              }
            }
          } catch (gridErr) {
            console.warn(
              '[WEEKEND-LOAD-FIX-02] reconciliação do grid falhou (não bloqueia):',
              gridErr,
            )
          }
          if (stateNeedsPersist) {
            weekendStateService.saveWeekendState(ev.id, wkState).catch((err) => {
              console.warn('Erro ao salvar grid reconciliado:', err)
            })
          }
        }

        setWeekendState(wkState)
      } catch (err) {
        console.error('Erro ao carregar Fim de Semana de Corrida:', err)
        setError('Não foi possível carregar os dados deste fim de semana.')
      } finally {
        setLoading(false)
      }
    }

    loadWeekend()
  }, [eventId, navigate])

  // Helpers para alimentar a sessão da Sprint (definidos antes dos retornos antecipados para cumprir as regras dos hooks)
  const sprintCompetitors = React.useMemo(
    () => (career ? buildCompetitorsList(career) : []),
    [career],
  )

  const sprintStartingGrid = React.useMemo(() => {
    if (weekendState?.sprintGrid && weekendState.sprintGrid.length > 0) {
      return weekendState.sprintGrid.map((g, idx) => ({
        position: g.gridPosition || idx + 1,
        driverId: g.driverId,
        driverName: g.driverName,
        driverShort: g.driverShort || g.driverName.substring(0, 3).toUpperCase(),
        teamName: g.teamName,
        teamCode: g.teamCode || g.teamName.substring(0, 3).toUpperCase(),
        teamColor: g.teamColor || '#4f46e5',
        bestTimeS: g.bestTimeS || 80.0,
        gapToLeaderS: g.gapToPoleS ?? 0,
        isPlayerTeam: Boolean(g.isPlayerTeam),
        phaseReached: g.phaseReached || 'SQ3',
      }))
    }
    if (!career || !circuit || !event) return []
    const gpSeed = `${career.master_seed || 'APEX'}_Y${career.current_year || 2026}_R${event.round}`
    return simulateQualifying(sprintCompetitors, circuit, gpSeed).startingGrid
  }, [weekendState?.sprintGrid, sprintCompetitors, circuit, career, event])

  const sprintSimResult = React.useMemo<RaceSimulationResult>(() => {
    const defaultCircuit = circuit || circuits[0]
    return {
      circuit: defaultCircuit,
      round: event?.round || 1,
      totalLaps: Math.max(5, Math.ceil((defaultCircuit.voltas || 50) * 0.3)),
      qualifying: {
        q1Results: sprintStartingGrid,
        q2Results: sprintStartingGrid,
        q3Results: sprintStartingGrid,
        startingGrid: sprintStartingGrid,
      },
      race: {
        results: sprintStartingGrid.map((g) => ({
          position: g.position,
          driverId: g.driverId,
          driverName: g.driverName,
          driverShort: g.driverShort,
          teamId: 'team_gen',
          teamName: g.teamName,
          teamCode: g.teamCode,
          teamColor: g.teamColor,
          isPlayerTeam: g.isPlayerTeam,
          totalTimeS: 0,
          gapToWinnerS: 0,
          fastestLapS: 0,
          status: 'FINISHED' as const,
          points: 0,
          pitStopsCount: 0,
          tyresUsed: ['MEDIUM' as const],
          startGridPosition: g.position,
          gridDelta: 0,
          hasFastestLapBonus: false,
        })),
        fastestLap: {
          driverId: '',
          driverName: '',
          teamName: '',
          timeS: 0,
          lap: 0,
        },
        lapSnapshots: [],
      },
    }
  }, [circuit, event?.round, sprintStartingGrid])

  const sprintSetups = React.useMemo(() => {
    const totalSprintLaps = Math.max(5, Math.ceil((circuit?.voltas || 50) * 0.3))
    return {
      car1: {
        startingTyre: 'MEDIUM' as const,
        secondTyre: 'HARD' as const,
        plannedStopLap: Math.floor(totalSprintLaps * 0.5),
        aggression: 'BALANCED' as const,
      },
      car2: {
        startingTyre: 'SOFT' as const,
        secondTyre: 'MEDIUM' as const,
        plannedStopLap: Math.floor(totalSprintLaps * 0.45),
        aggression: 'BALANCED' as const,
      },
    }
  }, [circuit?.voltas])

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] space-y-4">
        <div className="h-10 w-10 border-4 border-emerald-500 border-t-transparent rounded-full animate-spin" />
        <p className="text-sm text-slate-400">Carregando Fim de Semana de Corrida...</p>
      </div>
    )
  }

  if (error || !event || !career || !circuit || !weekendState) {
    return (
      <div className="max-w-2xl mx-auto my-12 p-6 bg-slate-900 border border-slate-800 rounded-xl space-y-4">
        <div className="flex items-center gap-3 text-red-400">
          <AlertCircle className="h-6 w-6" />
          <h2 className="text-lg font-bold">Erro no Fim de Semana</h2>
        </div>
        <p className="text-sm text-slate-300">{error || 'Dados indisponíveis.'}</p>
        <Button onClick={() => navigate('/temporada')}>Voltar para a Temporada</Button>
      </div>
    )
  }

  // RACE-HOMOLOG-RECOVERY-01: bloqueio de re-inicialização sobre resultado preservado.
  // Evento RECOVERABLE não é re-inicializável: 'Iniciar TL1' e as etapas ficam travadas
  // para não sobrescrever o resultado que o jogador já tem salvo no evento.
  const evResults = (event.results || {}) as Record<string, unknown>
  const hasPreservedResult = Boolean(
    evResults.homologatedResult ||
    evResults.raceResults ||
    evResults.homologatedSprintResult ||
    evResults.sprintResult ||
    (evResults.interactiveSessionState as { isFinished?: boolean } | undefined)?.isFinished ||
    (evResults.sprintInteractiveState as { isFinished?: boolean } | undefined)?.isFinished,
  )
  if (event.status === 'RECOVERABLE' && hasPreservedResult) {
    return (
      <div className="max-w-2xl mx-auto my-12 p-6 bg-slate-900 border border-amber-500/50 rounded-xl space-y-4">
        <div className="flex items-center gap-3 text-amber-400">
          <ShieldAlert className="h-6 w-6" />
          <h2 className="text-lg font-bold">Resultado preservado aguardando homologação</h2>
        </div>
        <p className="text-sm text-slate-300">
          A conclusão desta etapa não chegou a ser consolidada, mas o resultado da corrida está
          preservado neste evento. Para proteger o seu resultado, a re-inicialização do fim de
          semana (TL1) está bloqueada. Use o botão abaixo para homologar o resultado salvo — sem
          re-simular e sem duplicar pontos, desgaste ou despesas.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            onClick={async () => {
              try {
                await recoverUnconsolidatedEvent(event.id)
                toast.success('Resultado homologado a partir do estado salvo.')
                window.location.reload()
              } catch (retryErr) {
                console.error('[RACE-HOMOLOG-RECOVERY-01C] Falha ao homologar:', retryErr)
                toast.error('Não foi possível homologar agora. Tente novamente.')
              }
            }}
            className="bg-amber-500 hover:bg-amber-400 text-neutral-950 font-bold"
          >
            <RotateCcw className="h-4 w-4 mr-1" />
            Homologar resultado salvo
          </Button>
          <Button variant="outline" onClick={() => navigate('/temporada')}>
            Voltar para a Temporada
          </Button>
        </div>
      </div>
    )
  }

  // Sequência de etapas canônicas
  const sequence = weekendStateService.getWeekendStagesSequence(event)

  // ── O PARÂMETRO ?etapa= PASSA A SER HONRADO ────────────────────────────────
  //
  // DEFEITO: o painel "Grid homologado" oferecia o botão "Ir para a Engenharia
  // de Pneus", que navegava para este hub com `?etapa=Strategy`. Só que o hub
  // escolhe o painel por `weekendState.currentStage` e NUNCA lia o parâmetro:
  // a URL mudava, a página recarregava e mostrava exatamente o mesmo painel.
  // Para o jogador, o clique simplesmente não fazia nada — era o que ele via.
  //
  // Agora o parâmetro é lido e, quando pede a etapa de ESTRATÉGIA, ela é exibida
  // mesmo que o estado persistido já esteja em Grid ou Corrida (os únicos casos
  // em que a engenharia é a etapa certa a mostrar: ela antecede o grid na ordem
  // classificação -> engenharia -> grid -> corrida).
  //
  // O parâmetro NÃO reescreve estado nenhum: apenas decide qual painel abre. Quem
  // grava a etapa continua sendo `advanceStage`.
  const etapaParam = searchParams.get('etapa')
  // WEEKEND-SPRINT-STRATEGY-DEADLOCK-01 (25/12/2026) — ESTA LISTA CRIAVA UM IMPASSE.
  //
  // A condição abaixo só aceitava a etapa vinda por parâmetro quando o fim de
  // semana já estava em `Strategy`, `Grid` ou `Corrida` — a ordem do fim de
  // semana NORMAL. Mas no fim de semana SPRINT a sequência canônica é
  //   SQ3 -> GridSprint -> Sprint -> Resultado -> Q1 -> Q2 -> Q3 -> Grid -> Strategy -> Corrida
  // e o estado do jogador estava em `Sprint`.
  //
  // Consequência medida na Sprint de Xangai: o portão da largada exige
  // `results.sprintStrategyPlan`, esse plano só é gravado pelo painel da etapa
  // `Strategy`, e a etapa `Strategy` só é alcançável DEPOIS da Sprint — que não
  // larga sem o plano. Um ciclo fechado, sem saída possível pela interface.
  //
  // Incluir as etapas do fim de semana Sprint abre o atalho que faltava. O
  // parâmetro continua sem reescrever estado: ele só decide qual painel abre.
  const pedeEstrategia =
    etapaParam === 'Strategy' &&
    ['Strategy', 'Grid', 'Corrida', 'Sprint', 'GridSprint', 'Q3', 'SQ3'].includes(
      weekendState.currentStage,
    )

  // RACE-PROCEDURE-02 (25/12/2026) — A CORRIDA EM ANDAMENTO NÃO PODE SER SUBSTITUÍDA.
  //
  // DEFEITO MEDIDO (relato do dono): "estou travado na volta 6, fui pra engenharia
  // de pneus e nao consegui retornar a prova".
  //
  // O que acontecia: com o fim de semana em `Corrida` e o GP salvo na volta 6/56,
  // `pedeEstrategia` virava verdadeiro e `currentStage` passava a ser `Strategy`.
  // O painel da ETAPA — ou seja, a tela ao vivo da corrida — deixava de ser
  // renderizado e a Engenharia de Pneus tomava o lugar. Não havia caminho de
  // volta: o jogador ficava fora da própria corrida.
  //
  // Regra correta: a engenharia de pneus é ferramenta de ANTES da largada. Se o
  // fim de semana já está numa etapa de CORRIDA (`Corrida` ou `Sprint`) e há
  // sessão salva em andamento, o atalho mostra a engenharia como bloco ADICIONAL,
  // e a corrida continua logo abaixo. Só quando não há corrida em andamento o
  // painel substitui a etapa — como sempre foi para quem está em Grid/Q3.
  const etapaAtual = weekendState.currentStage
  const corridaEmAndamento =
    etapaAtual === 'Corrida' || etapaAtual === 'Sprint' || etapaAtual === 'Resultado Sprint'
  const estrategiaComoBloco = pedeEstrategia && corridaEmAndamento

  const currentStage: WeekendStageCode =
    pedeEstrategia && !estrategiaComoBloco ? 'Strategy' : etapaAtual

  // Avançar após o Briefing
  const handleBriefingCompleted = (updatedState?: WeekendProgressState) => {
    if (updatedState) {
      const newResults = {
        ...((event.results || {}) as Record<string, unknown>),
        weekendProgress: updatedState,
      }
      setEvent({ ...event, results: newResults as never })
      setWeekendState({ ...updatedState })
    } else {
      const updated = weekendStateService.getWeekendState(event, career)
      setWeekendState({ ...updated })
    }
  }

  // Avançar após um Treino Livre
  const handlePracticeCompleted = (updatedState: WeekendProgressState) => {
    const newResults = {
      ...((event.results || {}) as Record<string, unknown>),
      weekendProgress: updatedState,
    }
    setEvent({ ...event, results: newResults as never })
    setWeekendState({ ...updatedState })
  }

  // Avançar após qualquer fase de qualificação (Q1, Q2, Q3, SQ1, SQ2, SQ3) com persistência protegida
  const handleQualifyingStageCompleted = async (updatedState: WeekendProgressState) => {
    if (isPersistingTransition || !event) return
    setIsPersistingTransition(true)
    setTransitionErrorMessage(null)
    try {
      await weekendStateService.saveWeekendState(event.id, updatedState)
      const newResults = {
        ...((event.results || {}) as Record<string, unknown>),
        weekendProgress: updatedState,
      }
      setEvent({ ...event, results: newResults as never })
      setWeekendState({ ...updatedState })
      setIsPersistingTransition(false)
    } catch (err) {
      console.error('Erro ao persistir avanço de fase de qualificação:', err)
      setIsPersistingTransition(false)
      const sanitized = err instanceof Error ? err.message : 'Falha na persistência.'
      const userMsg = `Não foi possível salvar o progresso. Tente novamente. (${sanitized})`
      setTransitionErrorMessage(userMsg)
      toast.error(userMsg)
      throw err
    }
  }

  // Avançar do Grid Oficial do GP para a Estratégia Pré-Corrida / Corrida Principal
  // APEX-UX-PNEUS-STRAT-01 — O GRID LEVA À ENGENHARIA DE PNEUS, NÃO À CORRIDA.
  //
  // A sequência canônica do fim de semana tem a etapa `Strategy` entre `Grid` e
  // `Corrida`. Antes, este botão avançava direto para `Corrida` e a etapa
  // Strategy ficava sem uso — a estratégia só podia ser mexida dentro da
  // corrida ao vivo, que é tarde para estudar.
  //
  // Agora: Grid -> Strategy (estudo/definição) -> Corrida, que é a ordem que o
  // dono pediu. `handleAdvanceToRace` (usado pelo painel de estratégia) é quem
  // faz o pulo final.
  const handleAdvanceFromGrid = async () => {
    if (isPersistingTransition || !event || !career) return
    setIsPersistingTransition(true)
    setTransitionErrorMessage(null)
    try {
      // Recarrega evento + progresso: a etapa Strategy é renderizada a partir
      // de weekendState.currentStage, então o estado local precisa acompanhar.
      // O GRID É A ÚLTIMA PARADA ANTES DA LARGADA.
      //
      // Antes este botão avançava Grid -> Strategy, o que fechava o laço: a Q3
      // levava ao Grid, o Grid devolvia à Estratégia, e a corrida exigia
      // estratégia confirmada. Agora a ordem é a que o dono definiu:
      // classificação -> engenharia de pneus -> grid -> corrida.
      // O botão do grid larga; se por algum motivo o plano não estiver definido,
      // a própria corrida mostra o gate com o motivo — não voltamos em silêncio.
      await weekendStateService.advanceStage(event, career, 'Corrida')
      const refreshedEvent = await pb
        .collection('season_events')
        .getOne<SeasonEventRecord>(event.id)
      setEvent(refreshedEvent)
      const progressoAtualizado = refreshedEvent.results?.weekendProgress as
        | WeekendProgressState
        | undefined
      if (progressoAtualizado) setWeekendState(progressoAtualizado)
      setIsPersistingTransition(false)
      // A LARGADA ACONTECE NA TELA AO VIVO.
      //
      // Sem esta navegação o estado virava 'Corrida' mas a tela ficava no hub,
      // mostrando o painel "Grid homologado" — o jogador via a etapa mudar na
      // esteira e nada acontecer. É o mesmo tipo de falha que o laço anterior.
      navigate(`/temporada/corrida-live/${eventId || event.id}`)
    } catch (err) {
      setIsPersistingTransition(false)
      console.error('Erro ao largar do Grid para a Corrida:', err)
      toast.error('Não foi possível iniciar a corrida. Tente novamente.')
    }
  }

  // Botão "Iniciar corrida" do painel de estratégia: Strategy -> Grid -> Corrida.
  //
  // A ordem do fim de semana é: classificação homologada -> engenharia de pneus ->
  // grid -> corrida. Este botão da engenharia leva ao GRID (revisão da formação de
  // largada com o plano já definido); é o botão do grid que larga.
  const handleAdvanceToRace = async () => {
    if (isPersistingTransition || !event || !career) return
    setIsPersistingTransition(true)
    setTransitionErrorMessage(null)
    try {
      await weekendStateService.advanceStage(event, career, 'Grid')
      // Descarta o override da URL.
      //
      // Quem chegou aqui veio de `?etapa=Strategy` (o painel do grid homologado
      // ou um atalho). Sem limpar o parâmetro, o override continuaria pedindo a
      // engenharia e a tela nunca mostraria o grid, mesmo com o estado em 'Grid'.
      setSearchParams({}, { replace: true })
      // Recarrega o evento e o progresso: o painel da etapa é escolhido por
      // weekendState.currentStage, então sem esta releitura a tela continuava
      // mostrando a engenharia de pneus mesmo com o estado já em 'Grid'.
      const refreshedEvent = await pb
        .collection('season_events')
        .getOne<SeasonEventRecord>(event.id)
      setEvent(refreshedEvent)
      const progressoAtualizado = refreshedEvent.results?.weekendProgress as
        | WeekendProgressState
        | undefined
      if (progressoAtualizado) setWeekendState(progressoAtualizado)
      setIsPersistingTransition(false)
    } catch (err) {
      console.error('Erro ao avançar do Grid para Corrida:', err)
      setIsPersistingTransition(false)
      const sanitized = err instanceof Error ? err.message : 'Falha na gravação dos dados.'
      const userMsg = `Não foi possível salvar o progresso. Tente novamente. (${sanitized})`
      setTransitionErrorMessage(userMsg)
      toast.error(userMsg)
    }
  }

  // Avançar do Grid Sprint para a Corrida Sprint (Incremento C2)
  const handleAdvanceFromSprintGrid = async () => {
    if (isPersistingTransition || !event || !career) return
    setIsPersistingTransition(true)
    setTransitionErrorMessage(null)
    try {
      await weekendStateService.advanceStage(event, career, 'Sprint')
      setIsPersistingTransition(false)
      navigate(`/temporada/corrida-live/${eventId || event.id}?mode=sprint`)
    } catch (err) {
      console.error('Erro ao avançar Grid Sprint para Sprint:', err)
      setIsPersistingTransition(false)
      const sanitized = err instanceof Error ? err.message : 'Falha na gravação dos dados.'
      const userMsg = `Não foi possível salvar o progresso. Tente novamente. (${sanitized})`
      setTransitionErrorMessage(userMsg)
      toast.error(userMsg)
    }
  }

  // Callback de conclusão da Corrida Sprint (Incremento C2)
  const handleSprintCompleted = async (
    sprintResultData: SprintRaceResultData,
    finalInteractiveState?: import('@/services/raceInteractiveModel').InteractiveRaceSessionState,
  ) => {
    if (isPersistingTransition) return
    setIsPersistingTransition(true)
    setTransitionErrorMessage(null)
    try {
      const updatedState = await weekendStateService.completeSprintRace(
        event,
        career,
        sprintResultData,
        weekendState,
        finalInteractiveState,
      )
      // Atualiza estado local mantendo evento e progresso sincronizados
      const refreshedEvent = await pb
        .collection('season_events')
        .getOne<SeasonEventRecord>(event.id)
      setEvent(refreshedEvent)
      setWeekendState(updatedState)
      setIsPersistingTransition(false)
    } catch (err) {
      console.error('Erro ao processar conclusão da Sprint no WeekendHub:', err)
      setIsPersistingTransition(false)
      const sanitized = err instanceof Error ? err.message : 'Falha na gravação dos dados.'
      const userMsg = `Não foi possível salvar o progresso da Sprint. Tente novamente. (${sanitized})`
      setTransitionErrorMessage(userMsg)
      toast.error(userMsg)
      throw err
    }
  }

  // Iniciar sessão de Classificação Q1 com persistência garantida
  const handleStartQ1 = async () => {
    if (isPersistingTransition || !event || !career || !weekendState) return
    setIsPersistingTransition(true)
    setTransitionErrorMessage(null)
    try {
      const { state: updatedState } = weekendStateService.ensureQualifyingSession(
        event,
        career,
        'Q1',
        weekendState,
      )
      updatedState.currentStage = 'Q1'
      await weekendStateService.saveWeekendState(event.id, updatedState)
      const newResults = {
        ...((event.results || {}) as Record<string, unknown>),
        weekendProgress: updatedState,
      }
      setEvent({ ...event, results: newResults as never })
      setWeekendState({ ...updatedState })
      setIsPersistingTransition(false)
    } catch (err) {
      console.error('Erro ao salvar transição para Q1:', err)
      setIsPersistingTransition(false)
      const sanitized = err instanceof Error ? err.message : 'Falha na conexão.'
      const userMsg = `Não foi possível salvar o progresso para iniciar o Q1. Tente novamente. (${sanitized})`
      setTransitionErrorMessage(userMsg)
      toast.error(userMsg)
    }
  }

  // Iniciar sessão de Qualificação Sprint SQ1 com persistência garantida
  const handleStartSQ1 = async () => {
    if (isPersistingTransition || !event || !career || !weekendState) return
    setIsPersistingTransition(true)
    setTransitionErrorMessage(null)
    try {
      const { state: updatedState } = weekendStateService.ensureQualifyingSession(
        event,
        career,
        'SQ1',
        weekendState,
      )
      updatedState.currentStage = 'SQ1'
      await weekendStateService.saveWeekendState(event.id, updatedState)
      const newResults = {
        ...((event.results || {}) as Record<string, unknown>),
        weekendProgress: updatedState,
      }
      setEvent({ ...event, results: newResults as never })
      setWeekendState({ ...updatedState })
      setIsPersistingTransition(false)
    } catch (err) {
      console.error('Erro ao salvar transição para SQ1:', err)
      setIsPersistingTransition(false)
      const sanitized = err instanceof Error ? err.message : 'Falha na conexão.'
      const userMsg = `Não foi possível salvar o progresso para iniciar o SQ1. Tente novamente. (${sanitized})`
      setTransitionErrorMessage(userMsg)
      toast.error(userMsg)
    }
  }

  const isSprintWeekend = event.weekend_format === 'SPRINT'

  // WE-STATE-PERSIST-01: Retomada segura da corrida a partir de checkpoint persistido
  const handleResumeRecoverableRace = async () => {
    if (!event || !career || !recoverableSession || isRecovering) return
    setIsRecovering(true)
    try {
      // Se o weekendProgress não estiver no estágio correto, reconstrói o mínimo
      const results = (event.results || {}) as Record<string, unknown>
      if (
        !results.weekendProgress ||
        (results.weekendProgress as any).currentStage !==
          (recoverableSession.sessionType === 'SPRINT' ? 'Sprint' : 'Corrida')
      ) {
        const reconstructedWp = reconstructMinimalWeekendProgress(event, career, recoverableSession)
        await weekendStateService.saveWeekendState(event.id, reconstructedWp)
        setWeekendState(reconstructedWp)
      }

      const targetUrl =
        recoverableSession.sessionType === 'SPRINT'
          ? `/temporada/corrida-live/${event.id}?mode=sprint`
          : `/temporada/corrida-live/${event.id}`

      toast.success(`Retomando corrida na volta ${recoverableSession.currentLap}...`)
      navigate(targetUrl)
    } catch (err) {
      console.error('Erro ao retomar sessão recuperável:', err)
      toast.error('Não foi possível retomar a sessão salva.')
      setIsRecovering(false)
    }
  }

  return (
    <div className="space-y-6 relative">
      {/* WEEKEND-LOAD-FIX-03: aviso não bloqueante com a mensagem REAL do erro.
          A página abre mesmo com falha parcial; este quadro diz o que falhou. */}
      {loadWarning && (
        <div className="rounded-xl border border-amber-500/60 bg-amber-500/10 p-3">
          <div className="flex items-start gap-2 text-amber-300">
            <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
            <div className="min-w-0">
              <p className="text-xs font-bold">O fim de semana abriu, mas um passo falhou</p>
              <p className="text-[11px] font-mono break-words mt-1">{loadWarning}</p>
            </div>
          </div>
        </div>
      )}
      <SessionSaveOverlay
        isSaving={isPersistingTransition || isRecovering}
        message={isRecovering ? 'Restaurando sessão...' : 'Salvando progresso...'}
      />

      {/* WE-STATE-PERSIST-01: Card de Progresso Recuperável */}
      {recoverableSession && (
        <Card className="border-amber-500/50 bg-gradient-to-r from-amber-950/40 via-slate-900 to-amber-950/20 text-white shadow-lg shadow-amber-950/20">
          <CardContent className="p-4 sm:p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <RotateCcw className="w-5 h-5 text-amber-400 animate-pulse" />
                <span className="font-bold text-amber-300 text-sm sm:text-base">
                  Progresso recuperável encontrado
                </span>
                <Badge
                  variant="outline"
                  className="border-amber-400/40 text-amber-300 text-[10px] font-mono"
                >
                  VOLTA {recoverableSession.currentLap}/{recoverableSession.totalLaps}
                </Badge>
              </div>
              <p className="text-xs text-slate-300 max-w-xl">
                Há uma {recoverableSession.sessionType === 'SPRINT' ? 'Corrida Sprint' : 'corrida'}{' '}
                salva até a volta {recoverableSession.currentLap}. Você pode retomar a disputa
                exatamente de onde parou sem perder o progresso.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto">
              <Button
                onClick={handleResumeRecoverableRace}
                disabled={isRecovering}
                className="w-full sm:w-auto bg-amber-500 hover:bg-amber-400 text-neutral-950 font-bold text-xs gap-2 shadow-md shadow-amber-500/20"
              >
                <PlayCircle className="w-4 h-4 fill-current" />
                Retomar corrida — volta {recoverableSession.currentLap}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {transitionErrorMessage && (
        <div className="bg-red-950/70 border border-red-500/50 text-red-200 p-4 rounded-xl flex items-center justify-between gap-3 text-xs font-mono">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-5 h-5 text-red-400 shrink-0" />
            <span>{transitionErrorMessage}</span>
          </div>
          <Button
            size="sm"
            variant="outline"
            className="border-red-500/60 text-red-300 hover:bg-red-500/20 text-xs shrink-0"
            onClick={() => setTransitionErrorMessage(null)}
          >
            Dispensar
          </Button>
        </div>
      )}

      {/* Barra de Navegação Sequencial Superior */}
      {/* MOBILE-RACELIVE-01: no celular a barra quebra em linhas (flex-wrap) em vez de
          rolar/cortar na borda direita — o botão "Simular restante" fica inteiro. */}
      <div className="bg-slate-900/80 border border-slate-800 p-3 sm:p-4 rounded-xl flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => navigate('/temporada')}
            className="text-slate-400 hover:text-white mr-2"
          >
            <ArrowLeft className="h-4 w-4 mr-1" />
            Temporada
          </Button>

          {isSprintWeekend && (
            <Badge className="bg-cyan-500/20 text-cyan-300 border-cyan-500/40 text-xs font-bold mr-1">
              <Zap className="h-3 w-3 mr-1 fill-current" /> SPRINT WEEKEND
            </Badge>
          )}

          {event && <SaveStatusIndicator eventId={event.id} />}

          {/* Botão de Simulação de Fim de Semana (WEEKEND-SIM-01) */}
          {season && event && (
            <Button
              size="sm"
              variant="outline"
              disabled={isSimulating || isPersistingTransition}
              onClick={() => {
                const check = weekendSimulationService.canSimulateEvent(season, event)
                if (!check.allowed) {
                  toast.error(check.reason || 'Etapa não pode ser simulada.')
                  return
                }
                setSimSummary(null)
                setSimProgress(null)
                setSimModalOpen(true)
              }}
              className="border-amber-500/60 text-amber-400 hover:bg-amber-500/10 font-bold text-xs gap-1.5 h-8 mr-1 shadow-sm shrink-0"
              title="Simular todas as sessões restantes desta etapa e avançar"
            >
              <FastForward className="h-3.5 w-3.5 shrink-0" />
              {/* MOBILE-RACELIVE-01: no celular o rótulo encurta para não cortar
                  na borda direita; desktop mantém o texto completo. */}
              <span>
                {weekendSimulationService.canSimulateEvent(season, event).isPartial
                  ? 'Simular restante'
                  : 'Simular fim de semana'}
              </span>
            </Button>
          )}

          <span className="text-xs font-mono text-slate-500">|</span>

          {sequence.map((stage, idx) => {
            const isCurrent = stage === currentStage
            const isCompleted = weekendState.stagesHistory.some((s) => s.stage === stage)
            const isSprintStage =
              stage === 'SQ1' ||
              stage === 'SQ2' ||
              stage === 'SQ3' ||
              stage === 'GridSprint' ||
              stage === 'Sprint' ||
              stage === 'Resultado Sprint'

            let stageBadgeStyle = 'text-slate-500 border-slate-800'
            if (isCurrent) {
              stageBadgeStyle = isSprintStage
                ? 'bg-cyan-600 text-white font-bold ring-2 ring-cyan-400/40'
                : 'bg-amber-600 text-white font-bold'
            } else if (isCompleted) {
              stageBadgeStyle = isSprintStage
                ? 'bg-cyan-950/40 text-cyan-400 border-cyan-600/40'
                : 'bg-emerald-950/40 text-emerald-400 border-emerald-600/40'
            } else if (isSprintStage) {
              stageBadgeStyle = 'text-cyan-500/60 border-cyan-950'
            }

            return (
              <div key={stage} className="flex items-center gap-1.5 shrink-0">
                {/*
                  WEEKEND-STEPPER-NAV-01 (12/11/2026): a esteira de etapas era só decorativa —
                  apenas "Resultado Sprint" respondia a clique. Ao retomar um fim de semana
                  interrompido, o dono não tinha como saltar direto para a sessão em que parou.

                  Agora cada etapa que vive numa rota própria é um botão. As sessões que rodam
                  DENTRO deste hub (treinos, classificações, grids) continuam sem salto direto de
                  propósito: reabrir uma sessão já concluída reescreveria resultado homologado.
                  Para essas, o clique apenas rola até o painel da etapa atual.
                */}
                <Badge
                  variant={isCurrent ? 'default' : 'outline'}
                  className={`text-xs px-2.5 py-1 ${
                    stageNavTarget(stage, event?.id, currentStage)
                      ? 'cursor-pointer hover:brightness-125'
                      : ''
                  } ${stageBadgeStyle}`}
                  title={
                    stageNavTarget(stage, event?.id)
                      ? 'Ir direto para esta etapa'
                      : 'Esta sessão é disputada dentro do fim de semana'
                  }
                  onClick={() => {
                    if (!event) return
                    const dest = stageNavTarget(stage, event.id, currentStage)
                    if (dest) {
                      navigate(dest)
                      return
                    }
                    if (isCurrent) {
                      document
                        .getElementById('weekend-current-stage')
                        ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                    }
                  }}
                >
                  {stage === 'GridSprint' ? 'Grid Sprint' : stage}
                </Badge>
                {idx < sequence.length - 1 && <ChevronRight className="h-3 w-3 text-slate-600" />}
              </div>
            )
          })}
        </div>
      </div>

      {/* Renderização da Etapa Atual */}
      <div id="weekend-current-stage" />
      {currentStage === 'BRIEFING' && (
        <CircuitBriefingPage
          event={event}
          career={career}
          circuit={circuit}
          weekendState={weekendState}
          onAdvanceToPractice={handleBriefingCompleted}
        />
      )}

      {(currentStage === 'TL1' || currentStage === 'TL2' || currentStage === 'TL3') && (
        <FreePracticeSessionPage
          key={currentStage}
          sessionCode={currentStage}
          event={event}
          career={career}
          circuit={circuit}
          initialWeekendState={weekendState}
          onCompleteSession={handlePracticeCompleted}
        />
      )}

      {/* Sessões interativas de Qualificação Sprint (SQ1, SQ2, SQ3) */}
      {currentStage === 'SQ1' && (
        <QualifyingStageSessionPage
          key="SQ1"
          stageCode="SQ1"
          event={event}
          career={career}
          circuit={circuit}
          initialWeekendState={weekendState}
          onCompleteStage={handleQualifyingStageCompleted}
        />
      )}

      {currentStage === 'SQ2' && (
        <QualifyingStageSessionPage
          key="SQ2"
          stageCode="SQ2"
          event={event}
          career={career}
          circuit={circuit}
          initialWeekendState={weekendState}
          onCompleteStage={handleQualifyingStageCompleted}
        />
      )}

      {currentStage === 'SQ3' && (
        <QualifyingStageSessionPage
          key="SQ3"
          stageCode="SQ3"
          event={event}
          career={career}
          circuit={circuit}
          initialWeekendState={weekendState}
          onCompleteStage={handleQualifyingStageCompleted}
        />
      )}

      {/* Grid Oficial da Sprint (GridSprint) */}
      {currentStage === 'GridSprint' && (
        <OfficialGridPage
          event={event}
          career={career}
          weekendState={weekendState}
          isSprintGrid={true}
          onAdvanceToStrategy={() => {}}
          onAdvanceSprintTransition={handleAdvanceFromSprintGrid}
        />
      )}

      {/* Corrida Sprint Real Interativa (Incremento C2) */}
      {currentStage === 'Sprint' && (
        <div className="space-y-4 animate-in fade-in">
          <RaceLivePage
            career={career}
            event={event}
            simResult={sprintSimResult}
            setups={sprintSetups}
            onOfficialize={async () => {}}
            officializing={false}
            isSprintRace={true}
            onSprintCompleted={handleSprintCompleted}
            onEventRefresh={setEvent}
          />
        </div>
      )}

      {/* Etapa Interativa "Resultado Sprint" posicionada entre Sprint e Q1 */}
      {currentStage === 'Resultado Sprint' && (
        <Card className="bg-slate-900/90 border-cyan-800/60 shadow-2xl overflow-hidden animate-in fade-in">
          <CardHeader className="bg-gradient-to-r from-cyan-950/80 via-slate-900 to-slate-900 py-4 px-6 border-b border-cyan-900/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Badge className="bg-cyan-500 text-slate-950 font-black text-xs uppercase tracking-wider">
                Sprint Oficializada
              </Badge>
              <div>
                <CardTitle className="text-lg font-bold text-white flex items-center gap-2">
                  <Trophy className="h-5 w-5 text-cyan-400" />
                  Resultado Oficial da Corrida Sprint · {circuit?.nome || event.track_name}
                </CardTitle>
                <p className="text-xs font-mono text-cyan-300/80 mt-0.5">
                  Pontuação FIA 8-7-6-5-4-3-2-1 creditada · Posições homologadas no Ledger
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => navigate(`/temporada/resultado/${event.id}?mode=sprint`)}
                className="font-bold border-cyan-500/50 text-cyan-400 hover:bg-cyan-500/10 gap-1.5"
              >
                <Trophy className="h-4 w-4" /> Abrir Resultado Completo
              </Button>
              <Button
                size="sm"
                disabled={isPersistingTransition}
                onClick={async () => {
                  if (isPersistingTransition) return
                  setIsPersistingTransition(true)
                  setTransitionErrorMessage(null)
                  try {
                    await weekendStateService.advanceStage(event, career, 'Q1')
                    setIsPersistingTransition(false)
                    await handleStartQ1()
                  } catch (err) {
                    console.error('Erro ao avançar de Resultado Sprint para Q1:', err)
                    setIsPersistingTransition(false)
                    const sanitized = err instanceof Error ? err.message : 'Falha na persistência.'
                    const userMsg = `Não foi possível salvar o progresso. Tente novamente. (${sanitized})`
                    setTransitionErrorMessage(userMsg)
                    toast.error(userMsg)
                  }
                }}
                className="font-bold bg-purple-600 hover:bg-purple-700 text-white shadow-lg shadow-purple-600/20 gap-1.5"
              >
                Avançar para a Classificação (Q1) do GP <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </CardHeader>
          <CardContent className="p-6 space-y-4">
            {weekendState.sprintResult ? (
              <>
                <div className="flex items-center justify-between text-xs font-mono text-slate-400 pb-2 border-b border-slate-800">
                  <span className="font-bold text-white">
                    Vencedor:{' '}
                    <strong className="text-cyan-400">
                      {findCanonicalDriver(weekendState.sprintResult.winnerDriverId)?.nome ||
                        weekendState.sprintResult.results[0]?.driverName ||
                        'P1'}
                    </strong>
                  </span>
                  <span>
                    Total de voltas: {weekendState.sprintResult.totalLaps} · Participantes:{' '}
                    {weekendState.sprintResult.results.length}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2.5 text-xs font-mono">
                  {weekendState.sprintResult.results.slice(0, 8).map((r) => {
                    const isManaged = r.isPlayerTeam
                    const driverObj = findCanonicalDriver(r.driverId)
                    return (
                      <div
                        key={r.driverId}
                        className={`p-2.5 rounded-lg border flex items-center justify-between ${
                          isManaged
                            ? 'bg-cyan-950/40 border-cyan-500/60 text-white font-bold'
                            : 'bg-slate-950/60 border-slate-800 text-slate-300'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0 truncate">
                          <span className="text-cyan-400 font-black w-6">{r.position}º</span>
                          <span className="truncate">{driverObj?.nome || r.driverName}</span>
                        </div>
                        <Badge className="bg-cyan-500/20 text-cyan-300 border-cyan-500/40 text-[10px] shrink-0 font-bold">
                          +{r.points} pts
                        </Badge>
                      </div>
                    )
                  })}
                </div>

                <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs font-mono text-slate-400 border-t border-slate-800/80">
                  <span className="flex items-center gap-1.5 text-cyan-300">
                    <CheckCircle2 className="h-4 w-4 text-cyan-400 shrink-0" />
                    Etapa concluída e idempotente: os pontos foram gravados e não serão creditados
                    novamente.
                  </span>
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      disabled={isPersistingTransition}
                      onClick={async () => {
                        if (isPersistingTransition) return
                        setIsPersistingTransition(true)
                        setTransitionErrorMessage(null)
                        try {
                          await weekendStateService.advanceStage(event, career, 'Q1')
                          setIsPersistingTransition(false)
                          await handleStartQ1()
                        } catch (err) {
                          console.error('Erro ao avançar para Q1:', err)
                          setIsPersistingTransition(false)
                          const sanitized =
                            err instanceof Error ? err.message : 'Falha na persistência.'
                          const userMsg = `Não foi possível salvar o progresso. Tente novamente. (${sanitized})`
                          setTransitionErrorMessage(userMsg)
                          toast.error(userMsg)
                        }
                      }}
                      className="font-bold bg-purple-600 hover:bg-purple-700 text-white gap-1.5"
                    >
                      Iniciar Q1 do GP <ChevronRight className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              </>
            ) : (
              <div className="py-8 text-center text-sm font-mono text-slate-400 space-y-3">
                <p>Nenhum resultado de Sprint disponível nesta sessão.</p>
                <Button
                  size="sm"
                  disabled={isPersistingTransition}
                  onClick={() => handleStartQ1()}
                  className="bg-purple-600 hover:bg-purple-700 text-white"
                >
                  Iniciar Classificação (Q1) do GP
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Banner / Card de Resultado Oficial da Sprint se concluída recentemente (quando em Q1) */}
      {currentStage === 'Q1' && weekendState.sprintResult && (
        <Card className="bg-slate-900/90 border-cyan-800/60 shadow-xl overflow-hidden mb-4">
          <CardHeader className="bg-gradient-to-r from-cyan-950/60 via-slate-900 to-slate-900 py-3.5 px-4 border-b border-cyan-900/40 flex flex-row items-center justify-between">
            <div className="flex items-center gap-2">
              <Badge className="bg-cyan-500 text-slate-950 font-black text-xs uppercase tracking-wider">
                Sprint Concluída
              </Badge>
              <CardTitle className="text-sm font-bold text-white flex items-center gap-1.5">
                <Trophy className="h-4 w-4 text-cyan-400" />
                Resultado Oficial da Corrida Sprint · Pontos e Consequências Lançados
              </CardTitle>
            </div>
            <div className="flex items-center gap-2 font-mono text-xs">
              <Badge variant="outline" className="border-cyan-500/40 text-cyan-300">
                Vencedor:{' '}
                {findCanonicalDriver(weekendState.sprintResult.winnerDriverId)?.nome ||
                  weekendState.sprintResult.results[0]?.driverName ||
                  'P1'}
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="p-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2 text-xs font-mono">
              {weekendState.sprintResult.results.slice(0, 8).map((r) => {
                const isManaged = r.isPlayerTeam
                const driverObj = findCanonicalDriver(r.driverId)
                return (
                  <div
                    key={r.driverId}
                    className={`p-2 rounded border flex items-center justify-between ${
                      isManaged
                        ? 'bg-cyan-950/40 border-cyan-500/60 text-white font-bold'
                        : 'bg-slate-950/60 border-slate-800 text-slate-300'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 truncate">
                      <span className="text-cyan-400 font-black w-5">{r.position}º</span>
                      <span className="truncate">{driverObj?.nome || r.driverName}</span>
                    </div>
                    <Badge className="bg-cyan-500/20 text-cyan-300 border-cyan-500/40 text-[10px] shrink-0">
                      +{r.points} pts
                    </Badge>
                  </div>
                )
              })}
            </div>
            <div className="flex items-center justify-between pt-2 border-t border-slate-800/80 text-xs text-slate-400 font-mono">
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-cyan-400" />
                Q1 do GP liberado — a posição de chegada na Sprint não afeta o grid da corrida
                principal.
              </span>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Sessão interativa de Classificação Q1 (GP) */}
      {currentStage === 'Q1' && (
        <QualifyingStageSessionPage
          key="Q1"
          stageCode="Q1"
          event={event}
          career={career}
          circuit={circuit}
          initialWeekendState={weekendState}
          onCompleteStage={handleQualifyingStageCompleted}
        />
      )}

      {/* Sessão interativa de Classificação Q2 (GP) */}
      {currentStage === 'Q2' && (
        <QualifyingStageSessionPage
          key="Q2"
          stageCode="Q2"
          event={event}
          career={career}
          circuit={circuit}
          initialWeekendState={weekendState}
          onCompleteStage={handleQualifyingStageCompleted}
        />
      )}

      {/* APEX-UX-PNEUS-STRAT-01 — ETAPA `Strategy` DO FIM DE SEMANA.
          A etapa já existia na sequência canônica (getWeekendStagesSequence,
          entre Grid e Corrida) mas NÃO tinha bloco aqui: o fluxo saltava de Grid
          para Corrida e só dava para mexer em estratégia dentro da corrida ao
          vivo, tarde demais para estudar. Este é o estudo e a definição da
          estratégia antes da largada. */}
      {/*
        WEEKEND-STRATEGY-DEEPLINK-01 / RACE-PROCEDURE-02 (25/12/2026)

        DEFEITO MEDIDO — E FOI EU QUE INTRODUZI HOJE.

        O atalho "Ir para a Engenharia de Pneus" navega para este hub com
        `?etapa=Strategy`, e a condição acima transforma isso em
        `currentStage = 'Strategy'`. Ao ampliar essa condição (para destravar a
        Sprint, cujo portão de largada exigia um plano que só esta etapa grava),
        criei um efeito colateral que o dono sentiu na pele:

          "veja que estou travado na volta 6, fui pra engenharia de pneus e nao
           consegui retornar a prova."

        O fim de semana dele estava em `Corrida`, com o GP parado na volta 6/56.
        Ao abrir a engenharia, o painel da ETAPA (a tela de corrida) deixava de
        ser renderizado e a Engenharia de Pneus tomava o lugar — sem nenhum
        caminho de volta. A corrida em andamento ficava inacessível.

        A engenharia de pneus é ferramenta de ANTES da largada. Com a corrida em
        andamento, ela tem de aparecer ACIMA da tela ao vivo, e não no lugar
        dela. Correção: quando o fim de semana está numa etapa de corrida, o
        painel de estratégia é um bloco adicional, e a tela da corrida continua
        logo abaixo.
      */}
      {(currentStage === 'Strategy' || estrategiaComoBloco) && (
        <>
          {estrategiaComoBloco && (
            <div className="rounded-xl border border-sky-500/50 bg-sky-500/10 p-3 flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-sky-400 mt-0.5 shrink-0" />
              <div className="min-w-0">
                <p className="text-xs font-bold text-sky-200">
                  Engenharia de Pneus — a corrida continua logo abaixo
                </p>
                <p className="text-[11px] text-sky-100/80">
                  O que você definir aqui vale para as próximas paradas. A corrida em andamento não
                  foi interrompida e está aberta nesta mesma página.
                </p>
              </div>
            </div>
          )}
          <TyreStrategyPanel
            event={event}
            career={career}
            circuit={circuit}
            weekendState={weekendState}
            onPlanDefined={(ev) => setEvent(ev)}
            // O botão "Iniciar corrida" do painel: aqui estava
            // `handleAdvanceFromGrid`, que avança Grid -> Strategy. O painel JÁ
            // está na etapa Strategy, então o botão re-gravava Strategy e parava
            // na mesma tela — a corrida nunca começava. Quem faz Strategy ->
            // Corrida é `handleAdvanceToRace`.
            onAdvanceToRace={handleAdvanceToRace}
          />
        </>
      )}

      {/* Sessão interativa de Classificação Q3 (GP) */}
      {currentStage === 'Q3' && (
        <QualifyingStageSessionPage
          key="Q3"
          stageCode="Q3"
          event={event}
          career={career}
          circuit={circuit}
          initialWeekendState={weekendState}
          onCompleteStage={handleQualifyingStageCompleted}
        />
      )}

      {/* WEEKEND-Q3-LOOP-01: fallback para `Podium`.
          Depois da corrida o fim de semana vai para `Podium`, e nenhum painel
          casava ali: a tela ficava vazia e o jogador não tinha para onde ir.
          Aqui pelo menos existe saída explícita — o resultado oficial. */}
      {currentStage === 'Podium' && (
        <Card className="max-w-2xl mx-auto my-12 bg-slate-900 border border-slate-800">
          <CardContent className="p-8 text-center space-y-4">
            <Trophy className="h-10 w-10 text-amber-400 mx-auto" />
            <h2 className="text-xl font-bold text-white">Fim de semana encerrado</h2>
            <p className="text-sm text-slate-400">
              A corrida foi oficializada. Consulte o resultado homologado.
            </p>
            <Button
              onClick={() => navigate(`/temporada/resultado/${event.id}`)}
              className="font-bold"
            >
              Ver resultado oficial
            </Button>
          </CardContent>
        </Card>
      )}

      {/* Grid Oficial Homologado de Largada do GP */}
      {currentStage === 'Grid' && (
        <OfficialGridPage
          event={event}
          career={career}
          weekendState={weekendState}
          onAdvanceToStrategy={handleAdvanceFromGrid}
        />
      )}

      {/* WEEKEND-HUB-CORRIDA-01: painel próprio do estágio 'Corrida'.
          Antes, esse estágio caía no fallback "Treinos Livres Concluídos", cujo botão
          "Iniciar Classificação — Q1" rebobinava o fim de semana (salvava currentStage='Q1'
          por cima do 'Corrida' já persistido). Aqui o grid já está homologado: a única
          ação é navegar para a corrida live, onde o gate de estratégia cuida do plano
          antes da largada. Nenhum estado é reescrito neste painel. */}
      {currentStage === 'Corrida' && (
        <RaceGridHomologatedPanel
          eventId={event.id}
          trackName={circuit?.nome || event.track_name}
          isSprintWeekend={isSprintWeekend}
        />
      )}

      {/* Tela de Transição Pós-Treinos Livres — SÓ quando TL1/TL2/TL3 terminaram e a
          classificação ainda não começou.

          WEEKEND-Q3-LOOP-01 (26/12/2026) — ESTE FOI O LAÇO QUE O DONO DESCREVEU:

            "depois de concluir o q3, ele voltou ao q1, ja concluído, q2, ja concluído,
             q3, ja concluido, so entao avançando para o grid oficial. e novo looping,
             ir para q1."

          Medido: `'Strategy'` e `'Podium'` FALTAVAM nesta lista de exclusão. Com o
          fim de semana nessas duas etapas, nenhum painel de etapa era renderizado e
          este bloco de TREINOS aparecia no lugar — com o botão "Iniciar
          Classificação — Q1", que chama `handleStartQ1` e grava
          `currentStage = 'Q1'` POR CIMA do estado real.

          O caminho do jogador: Q3 concluída -> o hub ia para `Strategy` (etapa
          correta) -> nenhum painel de estratégia casava ali -> caía no painel de
          treinos -> o único botão era "Iniciar Q1" -> voltava para o Q1. Repetia.

          A etapa seguinte ao Grid é `Strategy`, e é ela que entrega a engenharia de
          pneus e a largada. Nunca mais o painel de treinos pode aparecer depois da
          classificação. */}
      {currentStage !== 'BRIEFING' &&
        currentStage !== 'TL1' &&
        currentStage !== 'TL2' &&
        currentStage !== 'TL3' &&
        currentStage !== 'SQ1' &&
        currentStage !== 'SQ2' &&
        currentStage !== 'SQ3' &&
        currentStage !== 'GridSprint' &&
        currentStage !== 'Sprint' &&
        currentStage !== 'Q1' &&
        currentStage !== 'Q2' &&
        currentStage !== 'Q3' &&
        currentStage !== 'Grid' &&
        currentStage !== 'Strategy' &&
        currentStage !== 'Corrida' &&
        currentStage !== 'Podium' &&
        currentStage !== 'Resultado Sprint' && (
          <div className="max-w-3xl mx-auto my-12 bg-slate-900 border border-slate-800 rounded-xl p-8 text-center space-y-6">
            <div className="h-16 w-16 bg-emerald-950/80 border border-emerald-500/50 rounded-full flex items-center justify-center mx-auto text-emerald-400">
              <Flag className="h-8 w-8" />
            </div>

            <div className="space-y-2">
              <h2 className="text-2xl font-bold text-white">
                {isSprintWeekend
                  ? 'Treino Livre 1 Concluído com Sucesso!'
                  : 'Treinos Livres Concluídos com Sucesso!'}
              </h2>
              <p className="text-sm text-slate-400 max-w-xl mx-auto">
                {isSprintWeekend
                  ? 'O TL1 foi finalizado. Os carros acumularam dados vitais de telemetria. A próxima sessão oficial obrigatória é a Qualificação Sprint (SQ1).'
                  : 'TL1, TL2 e TL3 foram finalizados. Os carros acumularam dados vitais de telemetria e adaptação mecânica. A próxima sessão oficial obrigatória é a Classificação (Q1).'}
              </p>
            </div>

            <div className="bg-slate-950 p-4 rounded-xl border border-slate-800 max-w-md mx-auto text-left text-xs space-y-2">
              <span className="text-slate-400 font-medium block">
                Bônus de Preparação Adquirido:
              </span>
              <div className="flex justify-between">
                <span className="text-slate-300">Carro #1:</span>
                <span className="text-emerald-400 font-mono font-bold">
                  {weekendState.preparationBonus.car1SetupOptimizedPct}% otimizado (
                  {weekendState.preparationBonus.car1QualiPaceDeltaS}s em quali)
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-300">Carro #2:</span>
                <span className="text-emerald-400 font-mono font-bold">
                  {weekendState.preparationBonus.car2SetupOptimizedPct}% otimizado (
                  {weekendState.preparationBonus.car2QualiPaceDeltaS}s em quali)
                </span>
              </div>
            </div>

            <div className="pt-4 flex justify-center gap-3">
              {isSprintWeekend ? (
                <Button
                  size="lg"
                  disabled={isPersistingTransition}
                  className="bg-cyan-600 hover:bg-cyan-500 text-white font-bold px-8 shadow-lg shadow-cyan-900/30"
                  onClick={handleStartSQ1}
                >
                  Iniciar Qualificação Sprint — SQ1
                  <ChevronRight className="h-5 w-5 ml-2" />
                </Button>
              ) : (
                <Button
                  size="lg"
                  disabled={isPersistingTransition}
                  className="bg-purple-600 hover:bg-purple-500 text-white font-bold px-8 shadow-lg shadow-purple-900/30"
                  onClick={handleStartQ1}
                >
                  Iniciar Classificação — Q1
                  <ChevronRight className="h-5 w-5 ml-2" />
                </Button>
              )}
            </div>
          </div>
        )}

      {/* Modal de Simulação de Fim de Semana (WEEKEND-SIM-01) */}
      {season && event && (
        <WeekendSimulationModal
          isOpen={simModalOpen}
          onClose={() => {
            if (!isSimulating) setSimModalOpen(false)
          }}
          onConfirmSimulate={async () => {
            if (!career || !season || !event) return
            try {
              setIsSimulating(true)
              // SIM-WEEKEND-DEADLOCK-01: mesma proteção da tela de Temporada. A simulação
              // roda no navegador; se não terminar, a promessa nunca resolve e o modal
              // fica travado em "Simulando..." sem erro e sem saída.
              const { comTimeout } = await import('@/lib/pbRetry')
              const res = await comTimeout(
                () =>
                  weekendSimulationService.simulateWeekend(career, season, event, {
                    onProgress: (prog) => {
                      setSimProgress(prog)
                    },
                  }),
                180000,
                'A simulação do fim de semana não terminou em 3 minutos. Nada foi oficializado — tente novamente. Se repetir, recarregue a página antes de tentar.',
              )
              setSimSummary(res)
              toast.success(`Fim de semana em ${res.trackName} simulado com sucesso!`)
            } catch (err: unknown) {
              toast.error(
                err instanceof Error ? err.message : 'Falha na simulação do fim de semana',
              )
              setIsSimulating(false)
            } finally {
              setIsSimulating(false)
            }
          }}
          isSimulating={isSimulating}
          progress={simProgress}
          summary={simSummary}
          isPartial={weekendSimulationService.canSimulateEvent(season, event).isPartial}
          roundNumber={event.round}
          trackName={event.track_name}
          onAdvanceToNextRound={() => {
            setSimModalOpen(false)
            navigate('/temporada')
          }}
        />
      )}
    </div>
  )
}
