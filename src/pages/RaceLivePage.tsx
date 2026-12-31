import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import pb from '@/lib/pocketbase/client'
import {
  Play,
  Pause,
  FastForward,
  SkipForward,
  Trophy,
  Radio,
  Wrench,
  Flag,
  Gauge,
  Thermometer,
  CloudRain,
  Droplets,
  Timer,
  RefreshCw,
  ChevronLeft,
  Lock,
  AlertTriangle,
  AlertCircle,
  Zap,
  Shield,
  RotateCcw,
  CheckCircle2,
  XCircle,
  Compass,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Progress } from '@/components/ui/progress'
import { toast } from 'sonner'
import { circuits, drivers, findCanonicalDriver, type Circuit } from '@/data/game'
import { getDefaultRuleset } from '@/data/ruleset'
import { assets } from '@/lib/assets'
import { assetsResolver } from '@/services/assetsResolver'
import { teamManagementService } from '@/services/teamManagement'
import type { CarComponentRecord } from '@/services/teamManagement'
import { CircuitLiveMap } from '@/components/CircuitLiveMap'
// DYN-01 (31/12/2026): a posição de cada carro passa a vir do TEMPO DO MOTOR.
// Antes, visualLapProgress avançava 1/20000 por ms de TELA — uma volta levava
// sempre 20 s, qualquer que fosse o tempo real dela, e todos os carros andavam
// na MESMA taxa (o espaçamento da largada congelava). Ver raceTrackPosition.ts.
import {
  RelogioDaCorrida,
  acumularTempos,
  montarEstados,
  type TemposPorCarro,
} from '@/services/raceTrackPosition'
import {
  buildRaceReplay,
  fromPersistedReplay,
  toPersistedReplay,
  compoundShort,
  COMPOUND_LABEL,
  formatRaceLapTime,
  formatRaceGap,
  type RaceReplayData,
  type ReplayLapFrame,
  type ReplayCarFrame,
  type ReplayCompound,
} from '@/services/raceReplay'
// DYN-00B.2a — relógios reais + gap inicial do grid no diagnóstico (só leitura).
import {
  coletarCicloSeAtivo,
  definirDiagnostico,
  diagnosticoAtivo,
  estadoDaPorta,
  registrarGridInicial,
  registrarTemposDoMotor,
  type OrigemGapInicial,
} from '@/services/diagnosticoMovimentacao'
// DYN-00B.2c: o painel existente montado na página. Oculto por padrão.
import { DiagnosticoMovimentacaoPanel } from '@/components/race/DiagnosticoMovimentacaoPanel'
import {
  buildCompetitorsList,
  simulateQualifying,
  type RaceSimulationResult,
  type CarSetupConfig,
  type TyreCompound,
} from '@/services/raceEngine'
import {
  weekendStateService,
  extractPracticeWeatherCondition,
} from '@/services/weekendStateService'
import {
  initializeInteractiveRaceState,
  stepInteractiveRaceLap,
  registerPlayerCommand,
  setPlayerRedFlagTyreDecision,
  setPlayerRedFlagRepairDecision,
  setPlayerRedFlagCarPreparation,
  executeStandingRestartFromRedFlag,
  executeRollingRestartFromRedFlag,
  generateCurrentReplayFrame,
  finalizeInteractiveRaceResult,
  buildSprintRaceResultData,
  reevaluateRedFlagTrackSafety,
  transitionRedFlagFlowStage,
  terminateSuspendedRaceWithRedFlag,
  consequenceLabel,
  reconcileSessionStateOnLoad,
} from '@/services/raceInteractiveEngine'
import { getBlockingDecision } from '@/services/raceDecisionReconciliation'
import { mapWaterLevelToCondition } from '@/services/weatherTyreService'
import { buildPitCenterLevels } from '@/services/facilityLevelService'
import type {
  InteractiveRaceSessionState,
  InteractiveDriverRuntimeState,
  DriverCommand,
  PaceMode,
  TyreCompoundExtended,
  PitStopRecord,
  PendingPlayerDecision,
  RaceStrategyPlan,
  PhysicalTyreSet,
} from '@/services/raceInteractiveModel'
import type { IncidentSeverity } from '@/services/raceIncidentModel'
import type { IncidentConsequence } from '@/services/raceIncidentModel'
import type { RaceIncidentRecord } from '@/services/raceIncidentModel'
import { raceCommandService } from '@/services/raceCommandService'
import {
  raceStrategyService,
  raceStrategyService as strategyService,
  type RaceStrategyPreview,
  type DriverStrategyPreview,
  type StintPreviewEntry,
} from '@/services/raceStrategyService'
import { RaceStrategyConfigurator } from '@/components/RaceStrategyConfigurator'
import { StrategyEditorPanel } from '@/components/weekend/StrategyEditorPanel'
import { applyEntryToPreview as strategyApplyEntryToPreview } from '@/services/strategyEditorService'
import { InteractivePitStopModal, TYRE_COMPOUND_IMAGES } from '@/components/InteractivePitStopModal'
import { LiveStrategyPanel } from '@/components/race/LiveStrategyPanel'
import { StartLightsPanel } from '@/components/race/StartLightsPanel'
// RACE-LIVE-START-FIX-01 (27/12/2026) — O SEMÁFORO QUEBRAVA A PÁGINA INTEIRA.
//
// DEFEITO MEDIDO em produção: `/temporada/corrida-live/:eventId` caía no
// `RaceLiveErrorBoundary` com **"buildStartSequence is not defined"** (erro real,
// lido no "Detalhes técnicos" em 27/12 18:53 e reproduzido por mim).
//
// CAUSA: a página chama `buildStartSequence(seed)` para montar o cronograma do
// semáforo, mas só importava o **tipo** `FormationLapState` deste serviço —
// `import type { FormaçãoLapState } from ...`. Em tempo de execução a função não
// existe, e como a chamada está no corpo do componente (num `useMemo`), o throw
// derrubava o render de TODA a corrida ao vivo. Não era o semáforo: era a
// corrida inteira.
//
// Correção: import de valor ao lado do tipo. O `import type` separado continua
// para o tipo, porque `verbatimModuleSyntax` exige a distinção.
import { buildStartSequence } from '@/services/raceStartProcedureService'
import type { FormationLapState } from '@/services/raceStartProcedureService'
import { SessionSaveOverlay } from '@/components/weekend/SessionSaveOverlay'
import { RaceGridView, type RaceGridSlot } from '@/components/weekend/RaceGridView'
import { resolveDriverTeamStatus } from '@/services/lineupResolver'
import type { RedFlagGridSlot } from '@/services/raceIncidentModel'
import { mapRestartGridToRaceGridSlots } from '@/services/gridVisualAdapter'
import { formatLapTimeDisplay, formatLapDeltaDisplay } from '@/services/lapTimeFormat'
import type { CareerRecord } from '@/services/career'
import type { SeasonEventRecord, SeasonRecord } from '@/services/teamManagement'

// INCIDENT-PAUSE-01: rótulos canônicos de gravidade para o box de alerta de incidente
const INCIDENT_SEVERITY_LABEL: Record<IncidentSeverity, string> = {
  LIGHT: 'Leve',
  MODERATE: 'Moderada',
  SEVERE: 'Grave',
}

// INCIDENT-PAUSE-01: extrai o registro de incidente (piloto, volta, setor, gravidade,
// consequência) referenciado por uma decisão INCIDENT_ALERT (id determinístico
// dec_incident_alert_<incidentId>), com fallback para o título/descrição da decisão.
function incidentFromDecision(
  decision: PendingPlayerDecision,
  incidentsHistory?: RaceIncidentRecord[],
): RaceIncidentRecord | null {
  if (!decision.id.startsWith('dec_incident_alert_')) return null
  const incidentId = decision.id.slice('dec_incident_alert_'.length)
  return (incidentsHistory || []).find((inc) => inc.id === incidentId) || null
}

type Speed = 1 | 2 | 4

interface RaceLivePageProps {
  career: CareerRecord
  event: SeasonEventRecord
  simResult: RaceSimulationResult
  setups: { car1: CarSetupConfig; car2: CarSetupConfig }
  onOfficialize: (finalSim?: RaceSimulationResult) => Promise<void>
  officializing: boolean
  onEventRefresh?: (event: SeasonEventRecord) => void
  isSprintRace?: boolean
  /**
   * WIRE-COMPONENTS-01: peças de `car_components` da carreira. Obrigatório para a
   * corrida ao vivo — sem elas `buildCompetitorsList` não acha a peça instalada e a
   * condição da PU cai para 0, que é DNF na largada por `isEngineCriticallyBroken`.
   */
  components?: CarComponentRecord[] | null
  onSprintCompleted?: (
    sprintResult: import('@/services/weekendModel').SprintRaceResultData,
    finalInteractiveState?: InteractiveRaceSessionState,
  ) => Promise<void>
}

const TYRE_COLORS: Record<ReplayCompound, string> = {
  SOFT: 'text-red-400 border-red-500/50 bg-red-500/10',
  MEDIUM: 'text-amber-400 border-amber-500/50 bg-amber-500/10',
  HARD: 'text-zinc-300 border-zinc-400/50 bg-zinc-400/10',
  INTERMEDIATE: 'text-emerald-400 border-emerald-500/50 bg-emerald-500/10',
  WET: 'text-blue-400 border-blue-500/50 bg-blue-500/10',
}

const STATUS_LABEL: Record<ReplayCarFrame['status'], string> = {
  RUNNING: 'Em pista',
  PIT: 'Nos boxes',
  DNF: 'Abandonou',
  FINISHED: 'Chegou',
  DNS: 'Não largou',
}

interface StandaloneRaceLiveWrapperProps {}

export const StandaloneRaceLivePage: React.FC<StandaloneRaceLiveWrapperProps> = () => {
  const { eventId } = useParams<{ eventId: string }>()
  const navigate = useNavigate()
  const [loading, setLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [career, setCareer] = useState<CareerRecord | null>(null)
  const [event, setEvent] = useState<SeasonEventRecord | null>(null)
  const [simResult, setSimResult] = useState<RaceSimulationResult | null>(null)
  /**
   * WIRE-COMPONENTS-01 (28/12/2026) — A CORRIDA AO VIVO PRECISA DAS PEÇAS REAIS.
   *
   * DEFEITO MEDIDO na Sprint de Miami (R6): os 22 carros abandonaram na volta 1
   * com "falha crítica na unidade de potência". O motivo estava no estado gravado:
   * `installedPuConditionPct = 0` em todos os 22, enquanto o banco tinha os motores
   * instalados em 68,6% / 74,9% / 80,5%...
   *
   * Causa: `buildCompetitorsList(career)` era chamado SEM o segundo argumento. Sem
   * `managedComponents`, a função não acha a peça instalada e a condição fica 0 —
   * que, pelo limiar canônico (`isEngineCriticallyBroken: <= 2%`), é DNF garantido
   * na largada.
   *
   * O `comps` já era lido aqui (efeito de load), mas morria dentro do `useEffect`:
   * servia só a `simulateFullGrandPrix`. Promovido a estado, agora chega também ao
   * painel ao vivo. `null` = ainda não carregado; a lista de competidores só é
   * montada quando ele existe, para nunca correr com peça desconhecida.
   */
  const [components, setComponents] = useState<CarComponentRecord[] | null>(null)
  const [officializing, setOfficializing] = useState(false)
  const [setups, setSetups] = useState<{ car1: CarSetupConfig; car2: CarSetupConfig }>({
    car1: {
      startingTyre: 'SOFT',
      secondTyre: 'MEDIUM',
      plannedStopLap: 15,
      aggression: 'BALANCED',
    },
    car2: {
      startingTyre: 'MEDIUM',
      secondTyre: 'HARD',
      plannedStopLap: 22,
      aggression: 'BALANCED',
    },
  })

  useEffect(() => {
    let isMounted = true
    const loadStandalone = async () => {
      if (!eventId) {
        if (isMounted) {
          setErrorMsg('ID do evento não informado.')
          setLoading(false)
        }
        return
      }
      try {
        setLoading(true)
        setErrorMsg(null)
        const ev = await pb.collection('season_events').getOne<SeasonEventRecord>(eventId)
        if (!isMounted) return
        setEvent(ev)
        const cr = await pb.collection('careers').getOne<CareerRecord>(ev.career_id)
        if (!isMounted) return
        setCareer(cr)

        // RACE-WEEKEND-01A (Gating P0): Se o evento não estiver finalizado, validar se pode acessar a corrida
        if (ev.status !== 'COMPLETED') {
          const gating = weekendStateService.canAccessStage(ev, cr, 'Corrida')
          if (!gating.allowed) {
            toast.error(gating.reason || 'Sessões anteriores do fim de semana pendentes.')
            navigate(`/temporada/fim-de-semana/${ev.id}`, { replace: true })
            return
          }
        }

        const circuitFound = circuits.find((c) => c.id === ev.circuit_id) || circuits[0]

        // PÁGINA LENTA (28/12/2026) — O ESCOPO DESTA LEITURA É A CARREIRA INTEIRA, DE PROPÓSITO.
        //
        // Medido no banco: `car_components` da carreira tem **308 registros**; a
        // equipe gerenciada tem **28**; os 2 carros dela, **18**.
        //
        // Eu tentei escopar por equipe para acelerar e RECUEI ao ler o consumidor:
        // `comps` vai inteiro para `simulateFullGrandPrix`, que monta os 22 carros.
        // Filtrar por `managed_team_id` deixaria os 21 adversários SEM componentes —
        // trocaria lentidão por corrida errada.
        //
        // A lentidão real não é este volume (308 registros ≈ 55 ms por página no
        // servidor); é a soma de leituras repetidas. Registrado para a próxima rodada.
        const comps = await teamManagementService.getCarComponents(cr.id)

        // WIRE-COMPONENTS-01: promovido a estado para chegar também à corrida ao vivo.
        if (isMounted) setComponents(comps)

        // Caso 0: Cenário canônico já materializado na preparação
        if (ev.results?.sessionScenario?.setups && ev.results?.sessionScenario?.simResult) {
          setSetups(ev.results.sessionScenario.setups)
          if (isMounted) setSimResult(ev.results.sessionScenario.simResult)
        } else if (
          // Caso 1: Evento COMPLETED que possui raceResults no formato estendido
          ev.status === 'COMPLETED' &&
          ev.results?.raceResults &&
          ev.results.raceResults.length > 0
        ) {
          const mappedGrid = (ev.results.qualifyingResults || []).map((q) => ({
            position: q.position,
            driverId: q.driverId,
            driverName: q.driverName,
            driverShort: q.driverName.substring(0, 3).toUpperCase(),
            teamName: q.teamName,
            teamCode: q.teamName.substring(0, 3).toUpperCase(),
            teamColor: '#4f46e5',
            bestTimeS: q.bestTimeS,
            gapToLeaderS: q.gapToLeaderS,
            isPlayerTeam: false,
          }))

          const pseudoSim: RaceSimulationResult = {
            circuit: circuitFound,
            round: ev.round,
            totalLaps: circuitFound.voltas || 50,
            qualifying: {
              q1Results: mappedGrid,
              q2Results: mappedGrid,
              q3Results: mappedGrid,
              startingGrid: mappedGrid,
            },
            race: {
              results: ev.results.raceResults.map((r) => {
                const isManaged =
                  cr.teams_config_frozen?.some(
                    (tc) =>
                      tc.teamId === cr.managed_team_id &&
                      (tc.driver1Id === r.driverId || tc.driver2Id === r.driverId),
                  ) || false
                return {
                  position: r.position,
                  driverId: r.driverId,
                  driverName: r.driverName,
                  driverShort: r.driverName.substring(0, 3).toUpperCase(),
                  teamId: 'team_gen',
                  teamName: r.teamName,
                  teamCode: r.teamName.substring(0, 3).toUpperCase(),
                  teamColor: isManaged ? '#e10600' : '#4f46e5',
                  isPlayerTeam: isManaged,
                  totalTimeS: r.totalTimeS,
                  gapToWinnerS: r.gapToWinnerS,
                  fastestLapS: 85,
                  status: r.status as any,
                  points: r.points,
                  pitStopsCount: r.pitStopsCount || 1,
                  tyresUsed: ['SOFT', 'MEDIUM'],
                  startGridPosition: r.position,
                  gridDelta: 0,
                  hasFastestLapBonus: ev.results?.fastestLapDriverId === r.driverId,
                }
              }),
              fastestLap: ev.results.fastestLapDetails || {
                driverId: ev.results.fastestLapDriverId || '',
                driverName: 'Piloto',
                teamName: '',
                timeS: 85,
                lap: 10,
              },
              lapSnapshots: [],
            },
          }
          if (isMounted) setSimResult(pseudoSim)
        } else {
          // Caso 2: Evento SCHEDULED ou evento COMPLETED sem cenário materializado
          const totalLaps = circuitFound.voltas || 50
          const canonicalSetups: { car1: CarSetupConfig; car2: CarSetupConfig } = {
            car1: {
              startingTyre: 'SOFT',
              secondTyre: 'MEDIUM',
              plannedStopLap: Math.max(10, Math.floor(totalLaps * 0.35)),
              aggression: 'BALANCED',
            },
            car2: {
              startingTyre: 'MEDIUM',
              secondTyre: 'HARD',
              plannedStopLap: Math.max(12, Math.floor(totalLaps * 0.45)),
              aggression: 'BALANCED',
            },
          }
          setSetups(canonicalSetups)

          // RACE-WEEKEND-01B2: Se houver Grid Oficial homologado na classificação, utiliza-o rigorosamente!
          const weekendProgress = (ev.results as unknown as Record<string, unknown> | undefined)
            ?.weekendProgress as { officialGrid?: any[] } | undefined
          const officialGridEntries =
            weekendProgress?.officialGrid || (ev.results?.qualifyingResults as any[])

          let officialStartingGrid: any[] | undefined = undefined
          if (officialGridEntries && officialGridEntries.length > 0) {
            officialStartingGrid = officialGridEntries.map((g: any, idx: number) => ({
              position: g.gridPosition || g.position || idx + 1,
              driverId: g.driverId,
              driverName: g.driverName,
              driverShort: g.driverShort || g.driverName.substring(0, 3).toUpperCase(),
              teamName: g.teamName,
              teamCode: g.teamCode || g.teamName.substring(0, 3).toUpperCase(),
              teamColor: g.teamColor || '#4f46e5',
              bestTimeS: g.bestTimeS || 80.0,
              gapToLeaderS: g.gapToPoleS ?? g.gapToLeaderS ?? 0,
              isPlayerTeam: Boolean(g.isPlayerTeam),
              phaseReached: g.phaseReached || 'Q3',
            }))
          }

          const { simulateFullGrandPrix } = await import('@/services/raceEngine')
          const generatedSim = simulateFullGrandPrix(
            cr,
            circuitFound,
            ev.round,
            cr.current_year || 2026,
            comps,
            canonicalSetups,
            officialStartingGrid,
          )
          if (isMounted) setSimResult(generatedSim)
        }
      } catch (err: unknown) {
        console.error('Erro ao carregar dados da corrida live:', err)
        const msg = err instanceof Error ? err.message : 'Falha ao carregar painel da corrida.'
        if (isMounted) {
          setErrorMsg(msg)
          toast.error('Não foi possível carregar a corrida.')
        }
      } finally {
        if (isMounted) setLoading(false)
      }
    }
    loadStandalone()
    return () => {
      isMounted = false
    }
  }, [eventId])

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-3">
        <RefreshCw className="w-8 h-8 animate-spin text-primary" />
        <p className="text-muted-foreground font-mono text-sm">Carregando painel da corrida...</p>
      </div>
    )
  }

  if (errorMsg || !event || !career || !simResult) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4 p-6 text-center max-w-md mx-auto">
        <div className="w-12 h-12 rounded-full bg-red-500/20 border border-red-500/40 flex items-center justify-center text-red-400">
          <AlertTriangle className="w-6 h-6" />
        </div>
        <h2 className="text-lg font-bold">Erro ao abrir painel da corrida</h2>
        <p className="text-muted-foreground font-mono text-xs">
          {errorMsg || 'Dados do evento ou simulação não puderam ser carregados.'}
        </p>
        <div className="flex items-center gap-2 pt-2">
          {(event || eventId) && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigate(`/temporada/fim-de-semana/${event?.id || eventId}`)}
              className="gap-1 font-bold"
            >
              <RotateCcw className="w-4 h-4" /> Voltar ao Fim de Semana
            </Button>
          )}
          {event && event.status === 'COMPLETED' && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigate(`/temporada/resultado/${event.id}`)}
              className="gap-1 font-bold"
            >
              <Trophy className="w-4 h-4 text-amber-400" /> Ver Resultado Oficial
            </Button>
          )}
          <Button
            size="sm"
            onClick={() => navigate('/temporada')}
            className="font-bold bg-primary text-primary-foreground"
          >
            Voltar à Temporada
          </Button>
        </div>
      </div>
    )
  }

  // Oficialização quando acionada no painel Standalone (se o evento ainda estiver SCHEDULED)
  const handleOfficializeFromLive = async (finalSim?: RaceSimulationResult) => {
    if (event.status === 'COMPLETED') {
      navigate(`/temporada/resultado/${event.id}`)
      return
    }
    try {
      setOfficializing(true)
      const season = await pb.collection('seasons').getOne<SeasonRecord>(event.season_id)
      await teamManagementService.advanceNextRound(
        career,
        season,
        event,
        finalSim || simResult,
        setups,
      )
      toast.success(`GP Oficial #${event.round} oficializado com sucesso!`)
      // PÓS-PROVA-01 (28/12/2026) — TERMINOU A PROVA, VOLTA PARA A CENTRAL.
      //
      // PEDIDO DO DONO: "sempre que terminamos uma prova o jogo tem que voltar
      // para central".
      //
      // Antes ia para `/temporada/resultado/:id`, que é a classificação oficial:
      // o jogador terminava o GP e caía numa tabela de tempos, sem o que fazer
      // em seguida. A Central é o lugar que responde "o que aconteceu e qual é a
      // próxima ação", e é para lá que o fluxo volta agora.
      navigate('/central-carreira', { replace: true })
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Falha na oficialização.'
      toast.error(msg)
    } finally {
      setOfficializing(false)
    }
  }

  // WIRE-COMPONENTS-01: sem as peças a corrida não pode montar.
  //
  // `competitorsBase` sai vazio enquanto `components` é null (de propósito, para
  // nunca correr com peça desconhecida). Montar o painel nesse instante faria o
  // motor cruzar grid e competidores sem par. Segura até as peças chegarem.
  if (components === null) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-3">
        <RefreshCw className="w-8 h-8 animate-spin text-primary" />
        <p className="text-muted-foreground font-mono text-sm">Carregando peças do carro...</p>
      </div>
    )
  }

  return (
    <RaceLivePage
      career={career}
      event={event}
      simResult={simResult}
      setups={setups}
      onOfficialize={handleOfficializeFromLive}
      officializing={officializing}
      onEventRefresh={setEvent}
      components={components}
    />
  )
}

/**
 * INJURY-LINEUP-06 (15/11/2026)
 *
 * Alinha a lista de competidores com o grid de largada efetivamente gravado.
 *
 * POR QUE EXISTE: a lista de competidores sai de `buildCompetitorsList(career)` — que lê
 * a configuração CONGELADA da carreira e por isso sempre traz o titular original. O grid,
 * porém, é montado depois da escalação e pode trazer um substituto (reserva, Academia,
 * escolha do jogador). Quando os dois divergem, o motor de corrida cruza as listas por
 * `driverId`, não encontra o piloto do grid e estoura em `undefined.isPlayerTeam`.
 *
 * Medido no caso real (R14/2027): grid com `pil_0003`, lista com `pil_0017`.
 *
 * REGRA: o GRID manda — é ele que representa quem vai largar.
 *   - piloto do grid ausente da lista -> entra, herdando equipe e atributos do cockpit
 *     que ele ocupa (o titular que ele substituiu);
 *   - piloto da lista ausente do grid -> sai (não larga).
 */
function reconciliarCompetidoresComGrid<T extends { driverId?: string; teamId?: string }>(
  base: T[],
  grid: Array<{ driverId?: string; teamId?: string }> | undefined | null,
  career: unknown,
): T[] {
  if (!Array.isArray(grid) || grid.length === 0) return base

  const idsNoGrid = new Set(grid.map((g) => String(g?.driverId || '')).filter(Boolean))
  const idsNaLista = new Set(base.map((c) => String(c?.driverId || '')).filter(Boolean))

  // 1. Mantém quem está no grid.
  const saida: T[] = base.filter((c) => idsNoGrid.has(String(c?.driverId || '')))

  // 2. Quem está no grid e falta na lista: entra herdando o cockpit do titular substituído.
  const congelados =
    ((career as { teams_config_frozen?: Array<Record<string, unknown>> } | null)
      ?.teams_config_frozen as Array<Record<string, unknown>>) || []

  for (const g of grid) {
    const driverId = String(g?.driverId || '')
    if (!driverId || idsNaLista.has(driverId)) continue

    const teamId = String(g?.teamId || '')
    // Descobre qual cockpit (1 ou 2) da equipe este piloto ocupou no grid.
    const doTime = grid.filter((x) => String(x?.teamId || '') === teamId)
    const cockpit = Math.max(1, doTime.findIndex((x) => String(x?.driverId || '') === driverId) + 1)

    // O titular daquele cockpit é quem ele substituiu.
    const cfg = congelados.find((t) => String(t?.teamId || '') === teamId)
    const titularId = cockpit === 1 ? String(cfg?.driver1Id || '') : String(cfg?.driver2Id || '')

    // Modelo de entrada: o competidor do titular, ajustado para o substituto.
    const modelo = base.find(
      (c) => String(c?.driverId || '') === titularId && String(c?.teamId || '') === teamId,
    ) as Record<string, unknown> | undefined
    const modeloEquipe = base.find((c) => String(c?.teamId || '') === teamId) as
      | Record<string, unknown>
      | undefined
    const referencia = modelo || modeloEquipe

    const gAny = g as Record<string, unknown>
    saida.push({
      ...((referencia || {}) as T),
      driverId,
      driverName: String(gAny.driverName || driverId),
      driverShort: String(gAny.driverShort || ''),
      teamId,
      teamName: String(gAny.teamName || (referencia as { teamName?: string })?.teamName || ''),
      teamCode: String(gAny.teamCode || (referencia as { teamCode?: string })?.teamCode || ''),
      isPlayerTeam:
        gAny.isPlayerTeam !== undefined
          ? Boolean(gAny.isPlayerTeam)
          : Boolean((referencia as { isPlayerTeam?: boolean })?.isPlayerTeam),
      isSubstitute: true,
      replacedDriverId: titularId,
    } as T)
  }

  return saida
}

export const RaceLivePage: React.FC<RaceLivePageProps> = ({
  career,
  event,
  simResult,
  setups,
  onOfficialize,
  officializing,
  onEventRefresh,
  isSprintRace = false,
  onSprintCompleted,
  components,
}) => {
  const navigate = useNavigate()
  // RACE-STRATEGY-01: cópia local do evento, atualizada após a persistência do plano
  const [liveEvent, setLiveEvent] = useState<SeasonEventRecord>(event)
  const circuitObj: Circuit = circuits.find((c) => c.id === event.circuit_id) || circuits[0]
  // Incremento C2: Na Sprint, voltas = ceil(0.30 * voltas do GP)
  const totalLaps = isSprintRace
    ? Math.max(5, Math.ceil((circuitObj.voltas || 50) * 0.3))
    : circuitObj.voltas || 50
  const gpSeed = `${career.master_seed || 'APEX'}_Y${career.current_year || 2026}_R${event.round}`

  // === Competidores e Grid ===
  // INJURY-LINEUP-06 (15/11/2026) — O PAINEL DA CORRIDA NÃO PODE USAR A LISTA CRUA.
  //
  // ERRO MEDIDO: "Cannot read properties of undefined (reading 'isPlayerTeam')" ao abrir
  // o painel da R14. O `officialGrid` daquele evento tinha o reserva (`pil_0003`, que
  // assumiu a vaga da titular lesionada), enquanto esta lista saía de
  // `buildCompetitorsList(career)` CRU, ainda com `pil_0017`. O motor cruza as duas por
  // `driverId`: para o piloto do grid ele não achava competidor, ficava com `undefined`
  // e quebrava ao ler `.isPlayerTeam`.
  //
  // Medido no banco antes da correção:
  //   grid -> pil_0003 ; competitors -> pil_0017  (um órfão de cada lado)
  //
  // A lista passa a ser reconciliada com o grid: quem está no grid e não está na lista
  // entra, herdando equipe/atributos do cockpit que ocupou. Assim o motor sempre cruza
  // duas listas que conversam, independentemente de quem foi escalado.
  // Lista BASE (sem reconciliação): o `startingGrid` precisa dela no fallback de
  // `simulateQualifying`, e a reconciliação precisa do grid. Ordem: base -> grid -> final.
  // WIRE-COMPONENTS-01 (28/12/2026) — A LISTA AO VIVO PASSA A LEVAR AS PEÇAS.
  //
  // Antes: `buildCompetitorsList(career)` sem `managedComponents`. Sem a lista de
  // peças, a função não encontra o motor instalado e `installedPuConditionPct` fica
  // 0 — e pelo limiar canônico (`isEngineCriticallyBroken: <= 2%`) isso é abandono
  // na volta 1. Foi o que apagou a Sprint de Miami (22 de 22 DNF na largada) com os
  // motores reais em 68,6% / 74,9% / 80,5% no banco.
  //
  // Sem `components` (ainda carregando), a lista sai vazia de propósito: é melhor
  // não montar o painel do que montar com peça desconhecida.
  const competitorsBase = useMemo(
    () => (components && components.length > 0 ? buildCompetitorsList(career, components) : []),
    [career, components],
  )

  const startingGrid = useMemo(() => {
    // Incremento C2: Para Sprint, utilizar estritamente o sprintGrid persistido do SQ3
    const wkProgress = (event.results as unknown as Record<string, unknown> | undefined)
      ?.weekendProgress as { officialGrid?: any[]; sprintGrid?: any[] } | undefined

    if (isSprintRace && wkProgress?.sprintGrid && wkProgress.sprintGrid.length > 0) {
      return wkProgress.sprintGrid.map((g: any, idx: number) => ({
        position: g.gridPosition || g.position || idx + 1,
        driverId: g.driverId,
        driverName: g.driverName,
        driverShort: g.driverShort || g.driverName.substring(0, 3).toUpperCase(),
        teamName: g.teamName,
        teamCode: g.teamCode || g.teamName.substring(0, 3).toUpperCase(),
        teamColor: g.teamColor || '#4f46e5',
        bestTimeS: g.bestTimeS || 80.0,
        gapToLeaderS: g.gapToPoleS ?? g.gapToLeaderS ?? 0,
        isPlayerTeam: Boolean(g.isPlayerTeam),
        phaseReached: g.phaseReached || 'SQ3',
      }))
    }

    // Prioridade 1: Grid vindo do simResult
    if (simResult.qualifying?.startingGrid && simResult.qualifying.startingGrid.length > 0) {
      return simResult.qualifying.startingGrid
    }
    // Prioridade 2: Grid persistido em weekendProgress.officialGrid ou qualifyingResults
    const officialGrid = wkProgress?.officialGrid || (event.results?.qualifyingResults as any[])
    if (officialGrid && officialGrid.length > 0) {
      return officialGrid.map((g: any, idx: number) => ({
        position: g.gridPosition || g.position || idx + 1,
        driverId: g.driverId,
        driverName: g.driverName,
        driverShort: g.driverShort || g.driverName.substring(0, 3).toUpperCase(),
        teamName: g.teamName,
        teamCode: g.teamCode || g.teamName.substring(0, 3).toUpperCase(),
        teamColor: g.teamColor || '#4f46e5',
        bestTimeS: g.bestTimeS || 80.0,
        gapToLeaderS: g.gapToPoleS ?? g.gapToLeaderS ?? 0,
        isPlayerTeam: Boolean(g.isPlayerTeam),
        phaseReached: g.phaseReached || 'Q3',
      }))
    }
    // Fallback: simula a classificação a partir da lista base.
    return simulateQualifying(competitorsBase, circuitObj, gpSeed).startingGrid
  }, [isSprintRace, simResult, event.results, competitorsBase, circuitObj, gpSeed])

  /**
   * DYN-00B.2a — GAP INICIAL DO GRID (registro no diagnóstico).
   *
   * FONTE REAL: `startingGrid[].gapToLeaderS` — o mesmo campo que a tela já usa
   * para exibir o gap. Ele vem de `gapToPoleS ?? gapToLeaderS` do grid
   * homologado (oficial, sprint ou simulado, conforme a origem acima).
   *
   * REGRA DO ZERO: piloto na pole tem gap 0 LEGÍTIMO. Quando o campo não existe
   * ou não é número, o valor é `null` (INDISPONÍVEL) — nunca 0, para não
   * transformar dado ausente em "largou na pole".
   *
   * NÃO altera nada: não mexe no grid, no cálculo das posições nem no acumulado
   * do motor. O gap inicial continua FORA do cálculo (H1), como antes.
   */
  useEffect(() => {
    if (!diagnosticoAtivo()) return
    const origem: OrigemGapInicial = isSprintRace
      ? 'GRID_SPRINT'
      : simResult.qualifying?.startingGrid && simResult.qualifying.startingGrid.length > 0
        ? 'GRID_OFICIAL'
        : 'GRID_SIMULADO'
    registrarGridInicial(
      (startingGrid || []).map((g) => {
        const bruto = (g as unknown as { gapToLeaderS?: number | null }).gapToLeaderS
        return {
          driverId: g.driverId,
          posicaoLargada: Number(g.position) || 0,
          gapInicialGridS:
            bruto === null || bruto === undefined || !Number.isFinite(Number(bruto))
              ? null
              : Number(bruto),
          origem,
        }
      }),
      origem,
    )
  }, [startingGrid, isSprintRace, simResult])

  // INJURY-LINEUP-06: agora que existe o grid, reconcilia a lista de competidores com ele.
  // Quem está no grid e não está na lista (o reserva que assumiu) entra; quem está na lista
  // e não correu (a titular lesionada) sai. Sem isto o motor cruza duas listas
  // inconsistentes e quebra com "Cannot read properties of undefined (reading 'isPlayerTeam')".
  const competitors = useMemo(
    () => reconciliarCompetidoresComGrid(competitorsBase, startingGrid, career),
    [competitorsBase, startingGrid, career],
  )

  // INJURY-PAUSE-01: roster de lesões vigentes (career_state.contracts_ledger.injuryLedger),
  // carregado uma vez e exposto via ref para o initializer do estado interativo.
  // RACE-LIVE-TDZ-01 (v0.0.792): a ref DEVE ser declarada ANTES do useState abaixo — o
  // initializer roda na 1ª renderização e acessa injuryRosterRef (linha do injuryRoster);
  // declarada depois, isso lança ReferenceError (TDZ) "capturado" pelo try/catch de baixo,
  // degradando silenciosamente o roster de lesões da largada.
  const injuryRosterRef = useRef<Record<string, unknown> | null>(null)

  // BUG-WEATHER-DNF-LOCK: resultado da reconciliação aplicada no initializer
  // (carregamento/retomada do checkpoint). Preenchido pelo initializer; consumido
  // pelo efeito de montagem que persiste o estado reconciliado — nunca durante o render.
  // SESSION-PERSIST-01 (25/12/2026) — A CORRIDA PASSA A SOBREVIVER.
  //
  // DEFEITO MEDIDO na rodada 2 (Xangai, Sprint): o motor sabe LER
  // `interactiveSessionState`/`sprintInteractiveState` e o cliente
  // (`raceCommandService.saveInteractiveSessionState`) existia — mas NINGUÉM
  // CHAMAVA. O estado da corrida vivia só em memória: sair da tela apagava
  // tudo, e ordens de equipe nunca chegavam ao save.
  const persistTimer = useRef<number | null>(null)
  const interactiveStateRef = useRef<InteractiveRaceSessionState | null>(null)

  const loadReconcileRef = useRef<{ changed: boolean } | null>(null)

  // === Estado interativo incremental (RACE-LIVE-02A / RACE-STRATEGY-01 / BUG-RACE-SESSION-CONTAMINATION-01) ===

  const [interactiveState, setInteractiveState] = useState<InteractiveRaceSessionState>(() => {
    // BUG-RACE-SESSION-CONTAMINATION-01:
    // Ao restaurar, validar coerência estrita do estado com a sessão atual:
    // 1. Para Sprint: restaurar apenas se for checkpoint válido de Sprint
    // 2. Para GP: NUNCA restaurar checkpoints que pertençam a Sprint ou cujo totalLaps seja incompatível.
    // Estado incoerente -> ignorar e inicializar limpo do grid/estratégia.
    const wkResults = event.results as unknown as Record<string, unknown> | undefined

    if (isSprintRace && wkResults?.sprintInteractiveState) {
      const sprintCandidate = wkResults.sprintInteractiveState as InteractiveRaceSessionState
      const isCoherent =
        sprintCandidate &&
        typeof sprintCandidate === 'object' &&
        (sprintCandidate.isSprintRace === true ||
          (sprintCandidate.totalLaps !== undefined &&
            Math.abs(sprintCandidate.totalLaps - totalLaps) <= 2))
      if (isCoherent) {
        // BUG-WEATHER-DNF-LOCK: reconcilia decisões órfãs/de piloto DNF e cancela
        // pit programado de abandono ao retomar o checkpoint. Idempotente.
        const reconciledSprint = reconcileSessionStateOnLoad(sprintCandidate)
        loadReconcileRef.current = { changed: reconciledSprint !== sprintCandidate }
        return reconciledSprint
      }
      console.warn(
        '[CONTAMINATION-GUARD] sprintInteractiveState incoerente com a Sprint atual. Ignorando checkpoint.',
      )
    }

    if (!isSprintRace && event.results?.interactiveSessionState) {
      const candidate = event.results.interactiveSessionState as InteractiveRaceSessionState
      // Validação de coerência:
      // O estado NÃO pode ser de Sprint (candidate.isSprintRace === true)
      // E candidate.totalLaps deve ser coerente com totalLaps da corrida principal
      const isSprintCheckpoint =
        candidate.isSprintRace === true ||
        (candidate.totalLaps !== undefined && candidate.totalLaps < totalLaps * 0.6)
      const lapsMismatch =
        candidate.totalLaps !== undefined && Math.abs(candidate.totalLaps - totalLaps) > 2

      if (!isSprintCheckpoint && !lapsMismatch) {
        // BUG-WEATHER-DNF-LOCK: reconciliação canônica no carregamento/retomada
        // (decisão climática vinculada a piloto DNF sai encerrada; pit de abandono
        // cancelado). Idempotente por desenho — ver raceDecisionReconciliation.
        const reconciledGp = reconcileSessionStateOnLoad(candidate)
        loadReconcileRef.current = { changed: reconciledGp !== candidate }
        return reconciledGp
      }
      console.warn(
        '[CONTAMINATION-GUARD] interactiveSessionState pertence à outra sessão ou possui totalLaps incoerente ' +
          `(${candidate.totalLaps} vs ${totalLaps}, isSprint: ${Boolean(candidate.isSprintRace)}). Inicializando corrida do zero a partir do grid!`,
      )
    }
    // RACE-STRATEGY-01: consumir EXATAMENTE a estratégia pré-corrida confirmada e persistida
    const confirmedPlan = raceStrategyService.loadPersistedStrategyPlan(event, isSprintRace)
    // Herda tyreInventory e carSetups persistidos do fim de semana (weekendProgress), se houver
    const weekendProgress = (event.results as unknown as Record<string, unknown> | undefined)
      ?.weekendProgress as
      | {
          tyreInventory?: Record<string, PhysicalTyreSet[]>
          carSetups?: {
            car1?: import('@/services/weekendModel').CarMechanicalSetup
            car2?: import('@/services/weekendModel').CarMechanicalSetup
          }
        }
      | undefined
    const inheritedTyreInventory = weekendProgress?.tyreInventory
    const playerMechanicalSetups = weekendProgress?.carSetups

    const baseWeatherCondition = extractPracticeWeatherCondition(event.weather)

    try {
      return initializeInteractiveRaceState(
        career.id,
        event.id,
        circuitObj,
        gpSeed,
        competitors,
        startingGrid,
        setups,
        {
          confirmedPlan: confirmedPlan || undefined,
          inheritedTyreInventory,
          playerMechanicalSetups,
        },
        {
          isSprintRace,
          overrideTotalLaps: totalLaps,
          baseWeatherCondition,
          playerMechanicalSetups,
          // INJURY-PAUSE-01: lesões vigentes vindas do career_state (carregadas
          // no efeito abaixo); enquanto não chega, corrida segue sem roster.
          injuryRoster: injuryRosterRef.current || undefined,
        },
      )
    } catch (initErr) {
      // TYRE-START-BUG-01: remover fallback silencioso.
      // Se há confirmedPlan válido e a validação do jogo físico falhar,
      // NUNCA aplicar compostos default (SOFT/MEDIUM) silenciosamente.
      // Inicializar estado seguro sem plano para não quebrar o ciclo de renderização,
      // mas bloquear totalmente o início/avanço da corrida via tyrePlanBlockReason.
      console.warn('Erro ao inicializar estado da corrida com plano de pneus:', initErr)
      return initializeInteractiveRaceState(
        career.id,
        event.id,
        circuitObj,
        gpSeed,
        competitors,
        startingGrid,
        setups,
        {
          inheritedTyreInventory,
          playerMechanicalSetups,
        },
        {
          isSprintRace,
          overrideTotalLaps: totalLaps,
          baseWeatherCondition,
          playerMechanicalSetups,
        },
      )
    }
  })

  // BUG-WEATHER-DNF-LOCK: persiste UMA vez, fora do render, o estado reconciliado
  // da retomada — sem isso a decisão inválida de piloto DNF sobreviveria no banco
  // até o próximo checkpoint automático. Idempotente: reabrir a página não gera
  // novas mensagens de rádio (reconciliar um estado já reconciliado é no-op).
  //
  // SESSION-PERSIST-01 (25/12/2026): antes este efeito saía na PRIMEIRA linha
  // quando `loadReconcileRef.current?.changed` era falso — ou seja, salvava
  // apenas quando a reconciliação de retomada alterava algo. Na prática o
  // checkpoint quase nunca era gravado: medi na rodada 2 (Xangai, Sprint) que
  // `sprintInteractiveState` continuava ausente no banco com a corrida aberta
  // na tela. Agora TODO avanço de estado grava, com debounce de 1,5s.
  useEffect(() => {
    loadReconcileRef.current = { changed: false }
    if (!interactiveState || typeof interactiveState.currentSimulatedLap !== 'number') return

    if (persistTimer.current) window.clearTimeout(persistTimer.current)
    persistTimer.current = window.setTimeout(() => {
      raceCommandService
        .saveInteractiveSessionState(
          career.id,
          liveEvent.id,
          interactiveState,
          isSprintRace ? 'SPRINT' : 'RACE',
        )
        .catch((e) => console.warn('[SESSION-PERSIST-01] falha ao gravar checkpoint:', e))
    }, 1500)

    return () => {
      if (persistTimer.current) window.clearTimeout(persistTimer.current)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [interactiveState])

  // PITSTOP-INTEGRATION-01: o nível do Centro de Pit-Stop de cada equipe precisa chegar ao
  // motor. Carrega o facilities_state uma vez e injeta no estado da corrida; enquanto não
  // chega, a corrida usa o catálogo canônico de fábrica (nunca um hash inventado).
  const [pitCenterLevelsResolved, setPitCenterLevelsResolved] = useState<Record<
    string,
    number
  > | null>(null)
  useEffect(() => {
    let cancelled = false
    void (async () => {
      let facilitiesState: Record<string, number> | null = null
      try {
        const st = await pb.collection('career_state').getFirstListItem<{
          facilities_state?: Record<string, number>
          contracts_ledger?: { injuryLedger?: { active?: Record<string, unknown> } }
        }>(`career_id = "${career.id}"`)
        facilitiesState = st?.facilities_state ?? null
        injuryRosterRef.current =
          (st?.contracts_ledger as { injuryLedger?: { active?: Record<string, unknown> } })
            ?.injuryLedger?.active || null
      } catch (facErr) {
        console.warn(
          '[PITSTOP-INTEGRATION-01] career_state indisponível; usando catálogo de fábrica:',
          facErr,
        )
      }
      if (cancelled) return
      const map = buildPitCenterLevels(
        competitors.map((c) => c.teamId),
        { facilities_state: facilitiesState },
        career,
      )
      setPitCenterLevelsResolved(map)
      setInteractiveState((prev) =>
        prev?.pitCenterLevels ? prev : { ...prev, pitCenterLevels: map },
      )
    })()
    return () => {
      cancelled = true
    }
  }, [career, competitors])

  // TYRE-START-BUG-01: Estado explícito de bloqueio quando a validação do jogo físico falhar
  const [tyrePlanBlockReason, setTyrePlanBlockReason] = useState<string | null>(() => {
    const plan = raceStrategyService.loadPersistedStrategyPlan(event, isSprintRace)
    if (!plan || plan.drivers.length !== 2) return null

    const physicalValidation = raceStrategyService.validateStrategyPhysicalSelection(plan)
    if (!physicalValidation.valid) {
      return (
        physicalValidation.message ||
        'O jogo de pneus selecionado para a largada não está mais disponível. Revise a estratégia antes de iniciar a corrida.'
      )
    }

    const wkResults = event.results as unknown as Record<string, unknown> | undefined
    const weekendProgress = wkResults?.weekendProgress as
      | { tyreInventory?: Record<string, PhysicalTyreSet[]> }
      | undefined
    const inv = weekendProgress?.tyreInventory

    if (inv) {
      for (const d of plan.drivers) {
        const canonicalId = findCanonicalDriver(d.driverId)?.id || d.driverId
        const driverInv = inv[d.driverId] || inv[canonicalId]
        const startingSetId = d.startingTyreSetId || d.stints[0]?.tyreSetId
        if (!startingSetId) {
          return 'O jogo de pneus selecionado para a largada não está mais disponível. Revise a estratégia antes de iniciar a corrida.'
        }
        if (driverInv && Array.isArray(driverInv)) {
          const setInInv = driverInv.find((s) => s.id === startingSetId)
          if (!setInInv || setInInv.isAvailable === false) {
            return 'O jogo de pneus selecionado para a largada não está mais disponível. Revise a estratégia antes de iniciar a corrida.'
          }
          if (
            d.carIndex &&
            setInInv.allocatedToCarIndex &&
            setInInv.allocatedToCarIndex !== d.carIndex
          ) {
            return 'O jogo de pneus selecionado para a largada não está mais disponível. Revise a estratégia antes de iniciar a corrida.'
          }
        } else {
          return 'O jogo de pneus selecionado para a largada não está mais disponível. Revise a estratégia antes de iniciar a corrida.'
        }
      }
    }

    return null
  })

  // Lista histórica de frames gerados incrementalmente
  const [lapFrames, setLapFrames] = useState<ReplayLapFrame[]>(() => {
    const f0 = generateCurrentReplayFrame(interactiveState, 0, circuitObj, [
      'Grid oficial em formação',
    ])
    return [f0]
  })

  // Controles de reprodução visual
  const [playing, setPlaying] = useState(false)

  // RACE-PROCEDURE-01 (25/12/2026): estado da volta de apresentação e da escolha
  // de ir aos boxes antes dela. Vive na tela porque é decisão do jogador, não do
  // motor — o motor só recebe `pitLaneStarters` na inicialização da sessão.
  const [startFormation, setStartFormation] = useState<FormationLapState>({
    formationLapStarted: false,
    pitted: false,
    action: 'NONE',
  })
  const [speed, setSpeed] = useState<Speed>(1)
  const [visualLapProgress, setVisualLapProgress] = useState<number>(
    interactiveState.currentSimulatedLap,
  )
  const [elapsedS, setElapsedS] = useState(0)
  const [confirmFinishOpen, setConfirmFinishOpen] = useState(false)
  const [officialized, setOfficialized] = useState(false)

  // RACE-CONTROL-01C2C2B1: Confirmação de substituição de asa dianteira sob bandeira vermelha
  const [pendingWingRepairDriverId, setPendingWingRepairDriverId] = useState<string | null>(null)

  // APEX-RACE-RED-01: Modais de confirmação obrigatória para Forçar Retomada e Interromper Prova
  const [confirmForceRestartOpen, setConfirmForceRestartOpen] = useState(false)
  const [confirmTerminateOpen, setConfirmTerminateOpen] = useState(false)

  // Modal de comandos do piloto
  const [selectedDriverId, setSelectedDriverId] = useState<string | null>(null)
  const [commandBoxCompound, setCommandBoxCompound] = useState<TyreCompound>('HARD')

  // Pit-Stop Interativo & Modal do Jogador
  const [activePitStopDriverId, setActivePitStopDriverId] = useState<string | null>(null)
  /**
   * TYRE-PICK-JOGO-01: jogo físico escolhido pelo jogador no painel de decisão.
   * `null` = automático (o sistema pega o de menor desgaste).
   */
  const [jogoSelecionadoId, setJogoSelecionadoId] = useState<string | null>(null)

  /** A decisão pendente é de parada (pode trocar pneu)? */
  const decisaoDeParada = (d: PendingPlayerDecision | null | undefined): boolean => {
    if (!d) return false
    return (d.options ?? []).some((o) => o.action === 'BOX_NOW' || o.action === 'DELAY_ONE_LAP')
  }

  /**
   * Jogos físicos disponíveis do composto que a decisão sugere, com número e desgaste.
   * Fonte: inventário real do piloto desta decisão (não o do painel genérico).
   */
  // RACE-STRATEGY-01: decisão pendente do jogador (bloqueia avanço até resolução)
  // Declarada antes de jogosDoPit, que a consome (evita TDZ na 1ª renderização).
  const [activeDecisionId, setActiveDecisionId] = useState<string | null>(null)

  const jogosDoPit = useMemo(() => {
    const d = activeDecisionId
      ? interactiveState.pendingDecisions.find((pd) => pd.id === activeDecisionId)
      : null
    if (!d)
      return [] as Array<{ setId: string; compound: string; setNumber: number; wearPct: number }>
    // PLAYER-TYRE-CHOICE-02: quando o motor já informou os compostos
    // disponíveis (chooseCompoundList), o painel NÃO filtra por um único
    // composto — mostra todos os jogos do estoque para o jogador escolher.
    const composto =
      d.chooseCompoundList && d.chooseCompoundList.length > 0
        ? undefined
        : d.suggestedCompound || d.options?.find((o) => o.compound)?.compound
    const inv = interactiveState.playerTyreInventory[d.driverId] || []
    const proprio = interactiveState.drivers.find((x) => x.driverId === d.driverId)
    const outro = interactiveState.drivers.find(
      (x) => x.isPlayerTeam && x.driverId !== d.driverId,
    )?.currentTyreSetId
    return inv
      .filter(
        (s) =>
          s.isAvailable !== false &&
          (s.lifePct ?? 100) > 0 &&
          (s.wearPct ?? 0) < 100 &&
          (!composto || s.compound === composto) &&
          s.id !== outro &&
          s.id !== proprio?.currentTyreSetId &&
          (!s.allocatedToCarIndex ||
            !proprio?.carIndex ||
            s.allocatedToCarIndex === proprio.carIndex),
      )
      .sort((a, b) => (a.wearPct ?? 0) - (b.wearPct ?? 0))
      .map((s, i) => ({
        setId: s.id,
        compound: s.compound,
        setNumber: s.setNumber ?? i + 1,
        wearPct: s.wearPct ?? 0,
      }))
  }, [activeDecisionId, interactiveState])
  const [currentServingPitRecord, setCurrentServingPitRecord] = useState<PitStopRecord | null>(null)

  // SESSION-SAVE-UX-01-B2B: Persistência protegida
  const [isPersistingTransition, setIsPersistingTransition] = useState(false)
  const [transitionErrorMessage, setTransitionErrorMessage] = useState<string | null>(null)

  // RACE-STRATEGY-01: planejador de estratégia pré-corrida
  const [strategyDialogOpen, setStrategyDialogOpen] = useState(false)
  const [strategyConfirming, setStrategyConfirming] = useState(false)
  const [strategyPreview, setStrategyPreview] = useState<RaceStrategyPreview | null>(null)
  const [strategyDraft, setStrategyDraft] = useState<DriverStrategyPreview[] | null>(null)
  // STRATEGY-EDITOR-01: aba ativa no gate de largada (clássico | editor) + tick de re-render
  const [strategyGateTab, setStrategyGateTab] = useState<'classic' | 'editor'>('classic')
  const [strategyDialogTick, setStrategyDialogTick] = useState(0)
  // Bloqueio vindo do editor: seleção com conjunto indisponível (estoque físico) para algum carro
  const [strategyGateBlocked, setStrategyGateBlocked] = useState(false)
  // STRATEGY-EDITOR-01: plano confirmado para o painel "Estratégia em curso" (read-only).
  // Semente: plano canônico persistido no evento (results.strategyPlan / sprintStrategyPlan);
  // handleStrategyConfirm atualiza em memória ao confirmar nova estratégia.
  const [liveStrategyPlan, setLiveStrategyPlan] = useState<RaceStrategyPlan | null>(() =>
    raceStrategyService.loadPersistedStrategyPlan(event, isSprintRace),
  )

  // ===== RACE-STRATEGY-01 / TYRE-PLAN-ID-01: Estratégia pré-largada obrigatória =====
  // A largada só é liberada com um RaceStrategyPlan válido confirmado para os DOIS
  // pilotos da equipe gerenciada e com jogos físicos válidos no inventário atual.
  const strategyConfirmed = useMemo(() => {
    // STRATEGY-SAFE-VALIDATE-01 (22/11/2026) — ESTA VALIDAÇÃO DERRUBAVA A PÁGINA.
    //
    // DEFEITO: o dono ficava preso em "Erro no painel da corrida ao vivo" e não
    // conseguia avançar. A causa é que TODA esta validação roda dentro de um
    // `useMemo` de RENDER: qualquer exceção aqui derruba a árvore inteira do React
    // e o `RaceLiveErrorBoundary` mostra "O painel não pôde ser exibido".
    //
    // Os pontos frágeis eram:
    //   1. `plan.drivers.length !== 2` — se `plan` vier sem `drivers`, quebra.
    //   2. `d.stints[0].tyreSetId` — se `stints` estiver vazio, quebra.
    //   3. `findCanonicalDriver(...)?.id` — já é seguro, mas o resultado pode ser
    //      undefined e `inv[undefined]` não existe: itens do inventário ficavam
    //      inalcançáveis, a validação dizia "não confirmado" e o jogador não
    //      conseguia largar.
    //
    // CORREÇÃO: cada leitura é defensiva (Array.isArray, optional chaining, try),
    // e a função NUNCA lança. Quando falta dado, retorna `false` — que é o
    // comportamento correto (não confirmado), sem matar a tela.
    try {
      const plan = raceStrategyService.loadPersistedStrategyPlan(liveEvent, isSprintRace)
      if (!plan || !Array.isArray(plan.drivers) || plan.drivers.length !== 2) return false

      const physicalValidation = raceStrategyService.validateStrategyPhysicalSelection(plan)
      if (!physicalValidation?.valid) return false

      const wkResults = liveEvent?.results as unknown as Record<string, unknown> | undefined
      const weekendProgress = wkResults?.weekendProgress as
        | { tyreInventory?: Record<string, PhysicalTyreSet[]> }
        | undefined
      const inv = weekendProgress?.tyreInventory

      if (inv && typeof inv === 'object') {
        for (const d of plan.drivers) {
          if (!d || !d.driverId) return false
          const canonicalId = findCanonicalDriver(d.driverId)?.id || d.driverId
          const driverInv = inv[d.driverId] || inv[canonicalId]
          if (!driverInv || !Array.isArray(driverInv)) continue
          const stints = Array.isArray(d.stints) ? d.stints : []
          const startingSetId = d.startingTyreSetId || stints[0]?.tyreSetId
          if (!startingSetId) return false
          const setInInv = driverInv.find((s) => s && s.id === startingSetId)
          if (!setInInv || setInInv.isAvailable === false) return false
        }
      }

      return true
    } catch (err) {
      // Nunca deixa uma exceção de validação derrubar o painel da corrida.
      // eslint-disable-next-line no-console
      console.warn('[RaceLive] validação de estratégia falhou (tratada):', err)
      return false
    }
  }, [liveEvent, isSprintRace])

  const strategyPlan = useMemo(
    () => raceStrategyService.loadPersistedStrategyPlan(liveEvent, isSprintRace),
    [liveEvent, isSprintRace],
  )

  const buildAndOpenStrategy = useCallback(() => {
    // STRATEGY-BUILD-SAFE-01 (22/11/2026) — CONSTRUIR A PRÉVIA NÃO PODE DERRUBAR A TELA.
    //
    // Esta função é chamada por um `useEffect` quando falta estratégia confirmada.
    // Se `buildStrategyPreview` lança (inventário incompleto, piloto sem contrato,
    // pneu de largada ausente), a exceção sobe pelo efeito e o React desmonta a
    // árvore — o jogador vê "Erro no painel da corrida ao vivo" e NÃO CONSEGUE
    // AVANÇAR. Era exatamente o sintoma relatado.
    //
    // Agora a construção falha de forma contida: registra no console, e a tela
    // segue mostrando o botão "Configurar Estratégia" para o jogador tentar —
    // em vez de o painel inteiro desaparecer.
    let preview: RaceStrategyPreview
    try {
      preview = strategyService.buildStrategyPreview(career, liveEvent, setups, isSprintRace)
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn('[RaceLive] não foi possível montar a prévia de estratégia:', err)
      // Telemetria: o erro precisa chegar ao servidor, não só ao console do celular.
      try {
        // O fetch relativo caía na origem do frontend (*.goskip.app), que não faz
        // proxy para o backend. pb.send resolve contra a URL absoluta do PocketBase.
        pb.send('/backend/v1/telemetry/client-error', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            origem: 'buildAndOpenStrategy',
            mensagem: err instanceof Error ? err.message : String(err),
            pilha: err instanceof Error ? String(err.stack || '').slice(0, 2000) : '',
            pagina: window.location.pathname + window.location.search,
            largura: window.innerWidth,
            altura: window.innerHeight,
            quando: new Date().toISOString(),
          }),
        }).catch(() => {})
      } catch {
        /* telemetria nunca quebra nada */
      }
      return
    }
    setStrategyPreview(preview)
    const existingPlan = strategyService.loadPersistedStrategyPlan(liveEvent, isSprintRace)
    if (existingPlan) {
      // Reconcilia o plano já confirmado com a prévia atual (inventário/clima)
      const merged = preview.drivers.map((drv) => {
        const confirmed = existingPlan.drivers.find((p) => p.driverId === drv.driverId)
        if (!confirmed) return drv
        const stints = drv.stints.map((stint) => {
          const confirmedStint = confirmed.stints.find((s) => s.stintIndex === stint.stintIndex)
          return confirmedStint
            ? {
                ...stint,
                plannedStartLap: confirmedStint.plannedStartLap,
                compound: confirmedStint.compound,
                tyreSetId: confirmedStint.tyreSetId,
              }
            : stint
        })
        return { ...drv, paceMode: confirmed.paceMode, stints }
      })
      setStrategyPreview({ ...preview, drivers: merged })
      setStrategyDraft(merged)
    } else {
      setStrategyDraft(preview.drivers)
    }
    setStrategyDialogOpen(true)
  }, [career, liveEvent, setups])

  // TYRE-START-BUG-01: Revalidação contínua do plano persistido para gerenciar tyrePlanBlockReason
  useEffect(() => {
    // STRATEGY-SAFE-VALIDATE-02 (22/11/2026): mesmo tratamento defensivo do
    // `strategyConfirmed`. `plan.drivers` pode vir ausente num plano antigo ou
    // gravado por versão anterior; sem a guarda, o `.length` quebrava o efeito.
    let plan: ReturnType<typeof raceStrategyService.loadPersistedStrategyPlan> = null
    try {
      plan = raceStrategyService.loadPersistedStrategyPlan(liveEvent, isSprintRace)
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn('[RaceLive] plano de estratégia ilegível:', err)
      setTyrePlanBlockReason(null)
      return
    }
    if (!plan || !Array.isArray(plan.drivers) || plan.drivers.length !== 2) {
      setTyrePlanBlockReason(null)
      return
    }

    const physicalValidation = raceStrategyService.validateStrategyPhysicalSelection(plan)
    if (!physicalValidation?.valid) {
      setTyrePlanBlockReason(
        physicalValidation.message ||
          'O jogo de pneus selecionado para a largada não está mais disponível. Revise a estratégia antes de iniciar a corrida.',
      )
      return
    }

    const wkResults = liveEvent.results as unknown as Record<string, unknown> | undefined
    const weekendProgress = wkResults?.weekendProgress as
      | { tyreInventory?: Record<string, PhysicalTyreSet[]> }
      | undefined
    const inv = weekendProgress?.tyreInventory

    if (inv) {
      for (const d of plan.drivers) {
        const canonicalId = findCanonicalDriver(d.driverId)?.id || d.driverId
        const driverInv = inv[d.driverId] || inv[canonicalId]
        const startingSetId = d.startingTyreSetId || d.stints[0]?.tyreSetId
        if (!startingSetId) {
          setTyrePlanBlockReason(
            'O jogo de pneus selecionado para a largada não está mais disponível. Revise a estratégia antes de iniciar a corrida.',
          )
          return
        }
        if (driverInv && Array.isArray(driverInv)) {
          const setInInv = driverInv.find((s) => s.id === startingSetId)
          if (!setInInv || setInInv.isAvailable === false) {
            setTyrePlanBlockReason(
              'O jogo de pneus selecionado para a largada não está mais disponível. Revise a estratégia antes de iniciar a corrida.',
            )
            return
          }
          if (
            d.carIndex &&
            setInInv.allocatedToCarIndex &&
            setInInv.allocatedToCarIndex !== d.carIndex
          ) {
            setTyrePlanBlockReason(
              'O jogo de pneus selecionado para a largada não está mais disponível. Revise a estratégia antes de iniciar a corrida.',
            )
            return
          }
        } else {
          setTyrePlanBlockReason(
            'O jogo de pneus selecionado para a largada não está mais disponível. Revise a estratégia antes de iniciar a corrida.',
          )
          return
        }
      }
    }

    // Se passou em todas as verificações físicas, limpar qualquer bloqueio de pneus
    setTyrePlanBlockReason(null)
  }, [liveEvent, isSprintRace])

  // APEX-UX-PNEUS-STRAT-01 (24/12/2026) — A ESTRATÉGIA NÃO ABRE MAIS AQUI.
  //
  // Decisão do dono: "quero que isto seja definido na engenharia dos pneus. tem
  // que aparecer antes da corrida e definir as paradas com a engenharia dos
  // pneus." A definição das paradas mora na etapa Strategy do fim de semana
  // (WeekendHubPage → TyreStrategyPanel), ANTES da largada.
  //
  // Este evento continua existindo para UM caso: quando o jogador chega na
  // corrida sem plano (ou com o jogo de pneus da largada inválido), a tela NÃO
  // abre editor nenhum — ela mostra o aviso e o caminho de volta à engenharia
  // de pneus, logo abaixo. Assim não há duas telas de estratégia concorrentes.
  useEffect(() => {
    // sem auto-open: a corrida não abre mais o editor de estratégia
  }, [])

  // ===== RACE-STRATEGY-01: alterações do configurador =====
  const handleStrategyChange = useCallback((carIndex: 1 | 2, patch: Partial<CarSetupConfig>) => {
    setStrategyDraft((prev) => {
      if (!prev) return prev
      return prev.map((drv) => {
        if (drv.carIndex !== carIndex) return drv
        const next: DriverStrategyPreview = { ...drv }
        if (patch.startingTyre) {
          const comp = patch.startingTyre as TyreCompoundExtended
          next.startingCompound = comp
          // Escolher conjunto físico preferencialmente NÃO reservado por outros stints
          const otherReserved = new Set(
            next.stints.filter((s) => s.stintIndex > 0 && s.tyreSetId).map((s) => s.tyreSetId!),
          )
          const startSet =
            drv.inventory.find((s) => s.compound === comp && !otherReserved.has(s.id)) ||
            drv.inventory.find((s) => s.compound === comp)
          next.startingTyreSetId = startSet?.id
          next.startingTyreSetLifePct = startSet?.lifePct
          // Regra obrigatória: PNEU DE LARGADA É O PNEU DO STINT 1 (mesmo composto e conjunto)
          next.stints = next.stints.map((s) =>
            s.stintIndex === 0
              ? {
                  ...s,
                  compound: comp,
                  tyreSetId: startSet?.id,
                  tyreSetLabel: startSet ? `Conjunto ${startSet.setNumber}` : undefined,
                  lifePct: startSet?.lifePct,
                  condition: startSet?.condition,
                }
              : s,
          )
        }
        if (patch.aggression) next.paceMode = patch.aggression
        return next
      })
    })
  }, [])

  // Alteração de composto por stint: atualiza imediatamente; se for Stint 1, atualiza também a largada!
  const handleStrategyStintCompound = useCallback(
    (carIndex: 1 | 2, stintIndex: number, compound: TyreCompoundExtended) => {
      setStrategyDraft((prev) => {
        if (!prev) return prev
        return prev.map((drv) => {
          if (drv.carIndex !== carIndex) return drv
          const next: DriverStrategyPreview = { ...drv }
          const otherReserved = new Set(
            next.stints
              .filter((s) => s.stintIndex !== stintIndex && s.tyreSetId)
              .map((s) => s.tyreSetId!),
          )
          const setCandidate =
            drv.inventory.find((s) => s.compound === compound && !otherReserved.has(s.id)) ||
            drv.inventory.find((s) => s.compound === compound)

          next.stints = next.stints.map((s) =>
            s.stintIndex === stintIndex
              ? {
                  ...s,
                  compound,
                  tyreSetId: setCandidate?.id,
                  tyreSetLabel: setCandidate ? `Conjunto ${setCandidate.setNumber}` : undefined,
                  lifePct: setCandidate?.lifePct,
                  condition: setCandidate?.condition,
                }
              : s,
          )

          // Regra P0: Stint 1 <-> Largada sincronizados nos dois sentidos
          if (stintIndex === 0) {
            next.startingCompound = compound
            next.startingTyreSetId = setCandidate?.id
            next.startingTyreSetLifePct = setCandidate?.lifePct
          }

          return next
        })
      })
    },
    [],
  )

  // Alteração de volta de parada
  const handleStrategyStintLap = useCallback(
    (carIndex: 1 | 2, stintIndex: number, plannedStartLap: number) => {
      setStrategyDraft((prev) => {
        if (!prev) return prev
        return prev.map((drv) => {
          if (drv.carIndex !== carIndex) return drv
          const updatedStints = drv.stints.map((s) =>
            s.stintIndex === stintIndex ? { ...s, plannedStartLap } : s,
          )
          // Recalcular endLap de todos os stints ordenadamente
          for (let i = 0; i < updatedStints.length; i++) {
            if (i < updatedStints.length - 1) {
              updatedStints[i].endLap = updatedStints[i + 1].plannedStartLap
            } else {
              updatedStints[i].endLap = totalLaps
            }
          }
          return { ...drv, stints: updatedStints }
        })
      })
    },
    [totalLaps],
  )

  // Alteração de conjunto físico por stint: se for Stint 1, sincroniza o conjunto da largada
  const handleStrategyStintSet = useCallback(
    (carIndex: 1 | 2, stintIndex: number, tyreSetId: string | undefined) => {
      setStrategyDraft((prev) => {
        if (!prev) return prev
        return prev.map((drv) => {
          if (drv.carIndex !== carIndex) return drv
          const foundSet = drv.inventory.find((s) => s.id === tyreSetId)
          const updatedStints = drv.stints.map((s) =>
            s.stintIndex === stintIndex
              ? {
                  ...s,
                  tyreSetId,
                  compound: foundSet ? foundSet.compound : s.compound,
                  tyreSetLabel: foundSet ? `Conjunto ${foundSet.setNumber}` : undefined,
                  lifePct: foundSet?.lifePct,
                  condition: foundSet?.condition,
                }
              : s,
          )
          const next: DriverStrategyPreview = { ...drv, stints: updatedStints }
          if (stintIndex === 0) {
            next.startingTyreSetId = tyreSetId
            next.startingTyreSetLifePct = foundSet?.lifePct
            if (foundSet) next.startingCompound = foundSet.compound
          }
          return next
        })
      })
    },
    [],
  )

  // STARTING-TYRE-ID-01: Seleção direta do jogo físico de largada
  const handleSelectStartingSet = useCallback(
    (carIndex: 1 | 2, tyreSetId: string) => {
      handleStrategyStintSet(carIndex, 0, tyreSetId)
    },
    [handleStrategyStintSet],
  )

  // Mudança da quantidade de paradas planejadas (1/2/3 gerando 2/3/4 stints)
  const handleStrategyPlannedStops = useCallback(
    (carIndex: 1 | 2, stopsCount: 1 | 2 | 3) => {
      setStrategyDraft((prev) => {
        if (!prev) return prev
        return prev.map((drv) => {
          if (drv.carIndex !== carIndex) return drv
          const currentCount = drv.stints.length - 1
          if (currentCount === stopsCount) return drv

          // Redimensionamento uniforme e ordenado das voltas
          // 1 parada: stop em totalLaps * 0.45
          // 2 paradas: stops em totalLaps * 0.35 e totalLaps * 0.68
          // 3 paradas: stops em totalLaps * 0.25, totalLaps * 0.50 e totalLaps * 0.75
          const newStopLaps: number[] =
            stopsCount === 1
              ? [Math.max(5, Math.floor(totalLaps * 0.45))]
              : stopsCount === 2
                ? [
                    Math.max(5, Math.floor(totalLaps * 0.35)),
                    Math.max(10, Math.floor(totalLaps * 0.68)),
                  ]
                : [
                    Math.max(5, Math.floor(totalLaps * 0.25)),
                    Math.max(10, Math.floor(totalLaps * 0.5)),
                    Math.max(15, Math.floor(totalLaps * 0.75)),
                  ]

          const existingStints = drv.stints
          const newStints: StintPreviewEntry[] = []

          // Stint 0 (Largada) preservado integralmente
          const s0 = existingStints[0]
          newStints.push({
            ...s0,
            stintIndex: 0,
            plannedStartLap: 1,
            endLap: newStopLaps[0],
          })

          const reservedIds = new Set<string>()
          if (s0.tyreSetId) reservedIds.add(s0.tyreSetId)

          // Stints intermediários e final
          for (let sIdx = 1; sIdx <= stopsCount; sIdx++) {
            const startLap = newStopLaps[sIdx - 1]
            const endLap = sIdx < stopsCount ? newStopLaps[sIdx] : totalLaps
            const oldStint = existingStints[sIdx]

            let compound: TyreCompoundExtended = oldStint?.compound || 'HARD'
            if (!oldStint) {
              compound = sIdx === 1 ? 'HARD' : sIdx === 2 ? 'MEDIUM' : 'SOFT'
            }

            let chosenSet = oldStint?.tyreSetId
              ? drv.inventory.find((s) => s.id === oldStint.tyreSetId && !reservedIds.has(s.id))
              : undefined

            if (!chosenSet) {
              chosenSet =
                drv.inventory.find((s) => s.compound === compound && !reservedIds.has(s.id)) ||
                drv.inventory.find((s) => !reservedIds.has(s.id)) ||
                drv.inventory[0]
            }

            if (chosenSet) {
              compound = chosenSet.compound
              reservedIds.add(chosenSet.id)
            }

            newStints.push({
              stintIndex: sIdx,
              plannedStartLap: startLap,
              endLap,
              compound,
              tyreSetId: chosenSet?.id,
              tyreSetLabel: chosenSet ? `Conjunto ${chosenSet.setNumber}` : undefined,
              lifePct: chosenSet?.lifePct,
              condition: chosenSet?.condition,
            })
          }

          return {
            ...drv,
            plannedStops: stopsCount,
            stints: newStints,
          }
        })
      })
    },
    [totalLaps],
  )

  // ===== RACE-STRATEGY-01: confirmação e persistência do plano canônico =====
  // APEX-UX-PNEUS-STRAT-01 — leva o jogador de volta à etapa que define as
  // paradas, no fim de semana do evento. É o único caminho quando falta plano.
  const goToTyreEngineering = useCallback(() => {
    // WEEKEND-STRATEGY-DEEPLINK-01 (25/12/2026) — ESTE BOTÃO NÃO FAZIA NADA.
    //
    // Ele navegava para `/temporada/fim-de-semana/{id}` — exatamente a URL em que
    // o jogador JÁ ESTAVA. O painel de Engenharia de Pneus só renderiza quando
    // `currentStage === 'Strategy'`, e o clique não pedia etapa nenhuma: a URL
    // não mudava e a tela ficava idêntica.
    //
    // PIOR: na Sprint isso é um IMPASSE DE ORDEM, não um botão quebrado. A
    // sequência canônica do fim de semana Sprint é
    //   SQ3 -> GridSprint -> Sprint -> Resultado -> Q1 -> Q2 -> Q3 -> Grid -> Strategy -> Corrida
    // ou seja, `Strategy` vem DEPOIS da Sprint — e é o único lugar que grava
    // `results.sprintStrategyPlan`. O portão da Sprint exige justamente esse
    // plano para largar. Sem um atalho, o portão é impossível de satisfazer.
    //
    // Agora o botão pede a etapa explicitamente; o hub lê `?etapa=Strategy` e
    // renderiza o painel mesmo com o fim de semana parado em outra etapa.
    navigate(`/temporada/fim-de-semana/${liveEvent.id}?etapa=Strategy`)
  }, [navigate, liveEvent.id])

  const handleStrategyConfirm = useCallback(async () => {
    if (isPersistingTransition || strategyConfirming) return
    if (!strategyPreview || !strategyDraft) return
    if (strategyDraft.length !== 2) {
      toast.error('Configure e confirme a estratégia dos DOIS pilotos antes de largar.')
      return
    }

    // Validação de integridade: conjuntos físicos definidos para todos os stints
    for (const d of strategyDraft) {
      const missing = d.stints.find((s) => !s.tyreSetId)
      if (missing) {
        toast.error(
          `Selecione um conjunto físico para o Stint ${missing.stintIndex + 1} do Carro #${d.carIndex} (${d.driverName}).`,
        )
        return
      }

      // Validação de duplicação: mesmo conjunto em mais de um stint do mesmo piloto
      const usedIds = new Set<string>()
      for (const s of d.stints) {
        if (s.tyreSetId) {
          if (usedIds.has(s.tyreSetId)) {
            toast.error(
              `O Carro #${d.carIndex} possui o mesmo conjunto físico reservado para mais de um stint. Escolha conjuntos distintos.`,
            )
            return
          }
          usedIds.add(s.tyreSetId)
        }
      }

      // Validação cronológica de voltas
      for (let i = 1; i < d.stints.length; i++) {
        const prevLap = d.stints[i - 1].plannedStartLap
        const curLap = d.stints[i].plannedStartLap
        if (curLap <= prevLap || curLap >= totalLaps) {
          toast.error(
            `A ordem de voltas das paradas do Carro #${d.carIndex} é inválida (volta ${curLap} incompatível com ${prevLap}).`,
          )
          return
        }
      }
    }

    setStrategyConfirming(true)
    setIsPersistingTransition(true)
    setTransitionErrorMessage(null)
    try {
      const plan = strategyService.buildPlanFromPreview(career, liveEvent, strategyDraft)
      // Persistência canônica no evento (results.strategyPlan ou results.sprintStrategyPlan)
      if (isSprintRace) {
        const ok = await raceStrategyService.persistStrategyPlan(liveEvent, plan, true)
        if (!ok) throw new Error('Falha ao persistir o plano de estratégia da Sprint no evento.')
      } else {
        const persisted = await raceCommandService.persistStrategyPlan(
          career.id,
          liveEvent.id,
          plan,
        )
        if (!persisted) {
          const ok = await raceStrategyService.persistStrategyPlan(liveEvent, plan, false)
          if (!ok) throw new Error('Falha ao persistir o plano de estratégia no evento.')
        }
      }

      toast.success('Estratégia confirmada com sucesso para os dois pilotos. Largada liberada!')
      setStrategyDialogOpen(false)
      setStrategyPreview(null)
      setStrategyDraft(null)
      setTyrePlanBlockReason(null)
      // STRATEGY-EDITOR-01: alimenta o painel "Estratégia em curso" com o plano confirmado
      setLiveStrategyPlan(plan)

      // Recarrega o evento local para que o plano canônico alimente o Race Engine
      const refreshed = await pb.collection('season_events').getOne<SeasonEventRecord>(liveEvent.id)
      setLiveEvent(refreshed)
      onEventRefresh?.(refreshed)

      // TYRE-START-BUG-01: Ao confirmar estratégia válida no dialog, reinicializar o estado com o novo plano
      try {
        const wkResults = refreshed.results as unknown as Record<string, unknown> | undefined
        const refreshedWeekendProgress = wkResults?.weekendProgress as
          | {
              tyreInventory?: Record<string, PhysicalTyreSet[]>
              carSetups?: {
                car1?: import('@/services/weekendModel').CarMechanicalSetup
                car2?: import('@/services/weekendModel').CarMechanicalSetup
              }
            }
          | undefined
        const refreshedTyreInventory = refreshedWeekendProgress?.tyreInventory
        const refreshedMechanicalSetups = refreshedWeekendProgress?.carSetups
        const baseWeatherCondition = extractPracticeWeatherCondition(refreshed.weather)

        const reinitializedState = initializeInteractiveRaceState(
          career.id,
          refreshed.id,
          circuitObj,
          gpSeed,
          competitors,
          startingGrid,
          setups,
          {
            confirmedPlan: plan,
            inheritedTyreInventory: refreshedTyreInventory,
            playerMechanicalSetups: refreshedMechanicalSetups,
            pitCenterLevels: pitCenterLevelsResolved ?? undefined,
          },
          {
            isSprintRace,
            overrideTotalLaps: totalLaps,
            baseWeatherCondition,
            playerMechanicalSetups: refreshedMechanicalSetups,
          },
        )
        setInteractiveState(reinitializedState)
        setLapFrames([
          generateCurrentReplayFrame(reinitializedState, 0, circuitObj, [
            'Grid oficial em formação',
          ]),
        ])
      } catch (reinitErr) {
        console.warn('Erro ao reinicializar estado da corrida com a nova estratégia:', reinitErr)
        setTyrePlanBlockReason(
          'O jogo de pneus selecionado para a largada não está mais disponível. Revise a estratégia antes de iniciar a corrida.',
        )
      }
    } catch (err) {
      const sanitized = err instanceof Error ? err.message : 'Falha ao confirmar a estratégia.'
      const userMsg = `Não foi possível salvar o progresso. Tente novamente. (${sanitized})`
      setTransitionErrorMessage(userMsg)
      toast.error(userMsg)
    } finally {
      setStrategyConfirming(false)
      setIsPersistingTransition(false)
    }
  }, [
    isPersistingTransition,
    strategyConfirming,
    strategyPreview,
    strategyDraft,
    career,
    liveEvent,
    totalLaps,
    isSprintRace,
    onEventRefresh,
  ])

  // ===== RACE-STRATEGY-01: modais restritos à equipe humana =====
  // Gating canônico por managed_team_id da carreira.
  // A equipe do jogador é determinada pelo managed_team_id (nunca nomes/IDs fixos
  // como Audi, Hülkenberg ou Bortoleto) — fonte única de verdade do vínculo
  // piloto→equipe gerenciada, derivada de teams_config_frozen + managed_team_id.
  const humanDriverIds = useMemo(() => {
    const managedConfigF = career.teams_config_frozen?.find(
      (tc) => tc.teamId === career.managed_team_id,
    )
    const ids: Array<{ id: string; carIndex: 1 | 2 }> = []
    if (managedConfigF?.driver1Id) ids.push({ id: managedConfigF.driver1Id, carIndex: 1 })
    if (managedConfigF?.driver2Id) ids.push({ id: managedConfigF.driver2Id, carIndex: 2 })
    return ids
  }, [career])

  // isHumanTeamDriver: helper de gating — true apenas para os dois pilotos da
  // equipe gerenciada, resolvidos exclusivamente pelo managed_team_id acima.
  const isHumanTeamDriver = useCallback(
    (driverId: string | undefined | null): boolean =>
      Boolean(driverId) && humanDriverIds.some((h) => h.id === driverId),
    [humanDriverIds],
  )

  // RACE-STRATEGY-01: qualquer decisão pendente (PLANNED_PIT, SPONTANEOUS_PIT_REQUEST ou
  // ordem direta em andamento) dos pilotos da equipe gerenciada abre o painel de decisão.
  // O gating é o mesmo do modal de pit-stop: managed_team_id / isHumanTeamDriver.
  // BUG-WEATHER-DNF-LOCK (item 4): o bloqueio usa o predicado canônico
  // getBlockingDecision — só decisão pendente de piloto ATIVO (status FINISHED)
  // bloqueia Play/velocidades/FIM/Oficializar. Decisão de piloto DNF/órfã não
  // bloqueia (ela já sai encerrada pela reconciliação no carregamento e ao fim
  // de cada volta). Mesma semântica de "piloto ativo" do motor e dos handlers.
  const blockingDecision = useMemo(() => getBlockingDecision(interactiveState), [interactiveState])
  const hasBlockingDecision = Boolean(
    blockingDecision && isHumanTeamDriver(blockingDecision.driverId),
  )
  const activeDecision = hasBlockingDecision ? blockingDecision : null

  // RACE-STRATEGY-01 ETAPA 4: controle do diálogo de decisão pendente
  // Regra canônica: decisão pendente da equipe gerenciada TEM SEMPRE um box visível.
  // - Ao surgir (nova ou restaurada de checkpoint), abre automaticamente.
  // - Fechar por X registra em dismissedDecisionsRef (o banner de bloqueio permanece
  //   e reabre o painel) e troca de decisão reabre imediatamente.
  const dismissedDecisionsRef = useRef<Set<string>>(new Set())
  useEffect(() => {
    if (!activeDecision) return
    if (activeDecisionId !== activeDecision.id) {
      if (!dismissedDecisionsRef.current.has(activeDecision.id)) {
        setActiveDecisionId(activeDecision.id)
      } else if (activeDecisionId !== null) {
        // decisão anterior foi resolvida e surgiu outra já descartada: mantém fechada
        setActiveDecisionId(null)
      }
    }
  }, [activeDecision, activeDecisionId])

  // Velocidade canônica: 1x = 20s reais por volta, 2x = 10s, 4x = 5s
  // Com TICK_MS = 100ms: 1 volta completa a 1x = 20.000ms = 200 ticks
  const TICK_MS = 100
  const timerRef = useRef<number | null>(null)

  // BUG-WEATHER-DNF-LOCK (item 1): corrida encerrada no MOTOR ou por TODOS os
  // pilotos da prova concluídos/abandonados. Uma decisão climática pendente de
  // piloto DNF (restaurada de checkpoint antigo) NÃO impede a bandeirada:
  // o motor nunca zera isFinished com decisão pendente — nem pode: um DNF
  // de qualquer piloto da prova já implica a conclusão natural da corrida.
  const allDriversDone =
    interactiveState.drivers.length > 0 &&
    interactiveState.drivers.every((d) => d.status === 'FINISHED' || d.dnfLap !== undefined)
  const isFinished =
    interactiveState.isFinished ||
    (visualLapProgress >= totalLaps && (allDriversDone || !hasBlockingDecision))

  // RACE-CONTROL-01C2C3B2A1: Recibo canônico de encerramento definitivo (direto do estado ou da bandeira vermelha)
  const terminationReceipt =
    interactiveState.terminationReceipt ||
    interactiveState.activeRedFlag?.terminationReceipt ||
    interactiveState.redFlagsHistory?.find((rf) => rf.terminationReceipt)?.terminationReceipt ||
    ((liveEvent.results as unknown as Record<string, unknown> | undefined)?.terminationReceipt as
      | import('@/services/raceIncidentModel').TerminationReceipt
      | undefined)

  // Frame atual para renderização da telemetria e classificação
  const currentFrame = useMemo<ReplayLapFrame>(() => {
    const tFrame = performance.now()
    const idx = Math.min(Math.floor(visualLapProgress), lapFrames.length - 1)
    const frameAtual = lapFrames[idx] || lapFrames[lapFrames.length - 1] || lapFrames[0]
    tempoSelecaoFrameRef.current = performance.now() - tFrame
    return frameAtual
  }, [visualLapProgress, lapFrames])

  const prevFrame = useMemo<ReplayLapFrame | null>(() => {
    const idx = Math.min(Math.floor(visualLapProgress), lapFrames.length - 1)
    if (idx <= 0) return null
    return lapFrames[idx - 1] || null
  }, [visualLapProgress, lapFrames])

  /**
   * DYN-01 — O RELÓGIO DO MOTOR.
   *
   * Conta SEGUNDOS DO MOTOR, não de tela. `tempoMotorS` existe só para disparar
   * re-render: a posição de cada carro é derivada dele por `montarEstados`, com o
   * tempo de volta REAL de cada um. O fator 1x/2x/4x multiplica a mesma grandeza
   * para todos, então muda a duração do show — nunca a diferença entre os carros,
   * a ordem ou o resultado.
   */
  const relogioMotorRef = useRef<RelogioDaCorrida | null>(null)
  if (!relogioMotorRef.current) relogioMotorRef.current = new RelogioDaCorrida({ fator: 1 })
  const [tempoMotorS, setTempoMotorS] = useState(0)

  // DYN-00B.2a — MEDIÇÕES REAIS DA CADEIA. Nenhum relógio novo: os existentes,
  // cronometrados. Cada uma custa uma leitura de `performance.now()`.
  //   tempoSelecaoFrameMs    — escolher o frame esportivo (lapFrames[idx]).
  //   tempoCalculoPosicoesMs — montar as posições (montarEstados).
  //   tempoExibicaoMs        — do avanço do relógio até este quadro ser pintado.
  const tempoSelecaoFrameRef = useRef(0)
  const tempoCalculoPosicoesRef = useRef(0)
  const ultimoAvancoDoMotorMsRef = useRef(0)
  const [tempoExibicaoMs, setTempoExibicaoMs] = useState(0)

  /**
   * DYN-01 — TEMPOS DE VOLTA DO MOTOR, acumulados uma vez por corrida.
   *
   * Fonte: `lapFrames` (`lapTimeS` real de cada carro, volta a volta).
   */
  const temposDoMotor = useMemo<TemposPorCarro>(() => acumularTempos(lapFrames), [lapFrames])

  /**
   * DYN-01 — tempo médio de volta do grid, tirado dos TEMPOS DO MOTOR.
   * Serve só para saber quantas voltas o relógio já consumiu. Sem nenhum tempo
   * disponível, cai na referência do circuito — nunca em zero (que dividiria).
   */
  const lapTimeMedioS = useMemo(() => {
    const todos: number[] = []
    for (const id of Object.keys(temposDoMotor.voltas)) {
      for (const t of temposDoMotor.voltas[id]) if (t > 0) todos.push(t)
    }
    if (!todos.length) return circuitObj?.tempoVoltaRefS || 80
    return todos.reduce((a, b) => a + b, 0) / todos.length
  }, [temposDoMotor, circuitObj?.tempoVoltaRefS])

  /**
   * DYN-01 — O ESTADO DOS CARROS no instante do MOTOR.
   *
   * `currentFrame` decide o que é ESPORTIVO (posição, composto, desgaste,
   * status). `tempoMotorS` decide apenas ONDE cada carro está dentro da sua
   * volta. Cada um anda na própria velocidade — é esta a correção.
   */
  const estadosNaPista = useMemo(() => {
    if (!currentFrame) return []
    const tPos = performance.now()
    const estados = montarEstados(currentFrame, temposDoMotor, tempoMotorS, {
      comprimentoM: (circuitObj?.extensaoKm || 4.309) * 1000,
      voltaReferenciaS: circuitObj?.tempoVoltaRefS || 80,
    })
    tempoCalculoPosicoesRef.current = performance.now() - tPos
    return estados
  }, [currentFrame, temposDoMotor, tempoMotorS, circuitObj?.extensaoKm, circuitObj?.tempoVoltaRefS])

  /**
   * DYN-01 — LOOP DE REPRODUÇÃO NO RELÓGIO DO MOTOR.
   *
   * A cada quadro avança o relógio em segundos do MOTOR (nunca de tela) e força
   * o re-render. É o único lugar que mexe no tempo da visualização: 1x, 2x e 4x
   * mudam só a taxa, jamais a relação entre os carros.
   */
  useEffect(() => {
    const relogio = relogioMotorRef.current
    if (!relogio) return
    let vivo = true
    let anterior = performance.now()
    const passo = (agora: number) => {
      if (!vivo) return
      const dtReal = (agora - anterior) / 1000
      anterior = agora
      const passos = relogio.avancar(dtReal, 0.05)
      ultimoAvancoDoMotorMsRef.current = performance.now()
      if (passos.length > 0) setTempoMotorS(relogio.tempoS)
      requestAnimationFrame(passo)
    }
    const id = requestAnimationFrame(passo)
    return () => {
      vivo = false
      cancelAnimationFrame(id)
    }
  }, [])

  // STRATEGY-EDITOR-01: aplicação da entrada do editor ao strategyDraft (fonte única de
  // verdade compartilhada com o configurador clássico). Aplica no carro indicado pela
  // entrada (entry.carIndex) e registra o bloqueio de estoque físico vindo da validação.
  const handleEditorApply = useCallback((updatedPreview: DriverStrategyPreview[]) => {
    setStrategyDialogTick((t) => t + 1)
    setStrategyDraft(updatedPreview)
  }, [])

  const handleEditorBlocked = useCallback((blocked: boolean) => {
    setStrategyGateBlocked(blocked)
  }, [])

  // Pilotos da equipe humana
  const managedConfig = career.teams_config_frozen?.find(
    (tc) => tc.teamId === career.managed_team_id,
  )
  const playerD1Id =
    managedConfig?.driver1Id || startingGrid.find((g) => g.isPlayerTeam)?.driverId || ''
  const playerD2Id =
    managedConfig?.driver2Id || startingGrid.filter((g) => g.isPlayerTeam)[1]?.driverId || ''

  const playerD1 = drivers.find((d) => d.id === playerD1Id)
  const playerD2 = drivers.find((d) => d.id === playerD2Id)

  // -------------------------------------------------------------------------
  // RACE-START-VISUAL-01 (27/12/2026) — ESTADO DA LARGADA, PARA A TELA.
  //
  // O cronograma do semáforo é DETERMINÍSTICO pela seed da corrida
  // (`buildStartSequence`), então a mesma corrida produz sempre o mesmo show —
  // requisito para pausa, recarga e replay. O relógio (`startClockMs`) só avança
  // enquanto a corrida não largou, e é ele que decide a fase:
  //   GRID      volta 0 e relógio ainda no começo
  //   FORMATION passou o tempo do grid, carros em volta de apresentação
  //   LIGHTS    os 5 pares acendendo / apagando
  //   RACING    volta >= 1 (a corrida de fato começou)
  //
  // O painel só ocupa a tela em GRID/FORMATION/LIGHTS: em RACING ele sai, e a
  // corrida fica com o espaço inteiro.
  // -------------------------------------------------------------------------
  const [startClockMs, setStartClockMs] = useState(0)

  const largada = useMemo(() => {
    const seed = `${String(career?.master_seed || 'APEX')}_R${String(liveEvent?.round ?? 1)}_START`
    return buildStartSequence(seed)
  }, [career?.master_seed, liveEvent?.round])

  // Duração da volta de apresentação: 2,5 s de grid parado + 3 s de volta,
  // e então o semáforo começa. O total é somado ao cronograma do semáforo.
  const FORMATION_GRID_MS = 2500
  const FORMATION_LAP_MS = 3000
  const LARGADA_TOTAL_MS = FORMATION_GRID_MS + FORMATION_LAP_MS + largada.totalMs

  const largadaAtiva =
    !isFinished &&
    interactiveState.currentSimulatedLap === 0 &&
    visualLapProgress < 1 &&
    startClockMs < LARGADA_TOTAL_MS + 1200

  const faseDaLargada: 'GRID' | 'FORMATION' | 'LIGHTS' | 'RACING' = useMemo(() => {
    if (interactiveState.currentSimulatedLap >= 1 || visualLapProgress >= 1) return 'RACING'
    if (startClockMs < FORMATION_GRID_MS) return 'GRID'
    if (startClockMs < FORMATION_GRID_MS + FORMATION_LAP_MS) return 'FORMATION'
    return 'LIGHTS'
  }, [interactiveState.currentSimulatedLap, visualLapProgress, startClockMs])

  // O instante do semáforo é relativo ao fim da volta de apresentação.
  const startClockDoSemaforo = Math.max(0, startClockMs - (FORMATION_GRID_MS + FORMATION_LAP_MS))

  // Grid do jogador, para desenhar "os carros param nas posições iniciais".
  const gridDeLargadaDoJogador = useMemo(() => {
    const lista: Array<{ driverShort: string; posicao: number; cor?: string }> = []
    for (const dId of [playerD1Id, playerD2Id]) {
      if (!dId) continue
      const g = startingGrid.find((x) => x.driverId === dId)
      const meta = drivers.find((d) => d.id === dId)
      if (!g) continue
      lista.push({
        driverShort:
          (g as unknown as { driverShort?: string }).driverShort ||
          meta?.nome?.split(' ').slice(-1)[0] ||
          '—',
        posicao: Number(g.position) || 0,
        cor: (g as unknown as { teamColor?: string }).teamColor,
      })
    }
    return lista
  }, [playerD1Id, playerD2Id, startingGrid])

  // Relógio do show da largada: anima em passos de ~50 ms enquanto há o que
  // mostrar e para quando a corrida começa. Usar estado aqui é de propósito —
  // o painel precisa de re-render para as luzes acenderem.
  useEffect(() => {
    if (!largadaAtiva) return
    if (faseDaLargada === 'RACING') return
    let vivo = true
    let anterior = performance.now()
    let acumulado = startClockMs
    const passo = () => {
      if (!vivo) return
      const agora = performance.now()
      acumulado += agora - anterior
      anterior = agora
      setStartClockMs(acumulado)
      if (acumulado < LARGADA_TOTAL_MS + 1200) {
        requestAnimationFrame(passo)
      }
    }
    const id = requestAnimationFrame(passo)
    return () => {
      vivo = false
      cancelAnimationFrame(id)
    }
    // startClockMs entra só na primeira execução; incluí-lo refaria o laço a
    // cada passo e o relógio aceleraria indefinidamente.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [largadaAtiva, faseDaLargada, LARGADA_TOTAL_MS])

  // DriverStrategyPreview dos dois pilotos da equipe humana para o configurador
  const strategyDriver1 = useMemo(() => {
    if (!strategyDraft || strategyDraft.length === 0) return null
    return (
      strategyDraft.find((d) => d.driverId === playerD1Id) ||
      strategyDraft.find((d) => d.carIndex === 1) ||
      strategyDraft[0] ||
      null
    )
  }, [strategyDraft, playerD1Id])

  const strategyDriver2 = useMemo(() => {
    if (!strategyDraft || strategyDraft.length < 2) return null
    return (
      strategyDraft.find((d) => d.driverId === playerD2Id) ||
      strategyDraft.find((d) => d.carIndex === 2) ||
      strategyDraft[1] ||
      null
    )
  }, [strategyDraft, playerD2Id])

  // DriverRuntime do piloto selecionado
  const selectedRuntimeDriver = useMemo(() => {
    if (!selectedDriverId) return null
    return interactiveState.drivers.find((d) => d.driverId === selectedDriverId) || null
  }, [selectedDriverId, interactiveState.drivers])

  // Função para avançar 1 volta na simulação incremental
  const stepOneLap = useCallback(() => {
    setInteractiveState((prevState) => {
      if (prevState.currentSimulatedLap >= totalLaps) {
        return { ...prevState, isFinished: true }
      }
      // BANDEIRA VERMELHA: Bloqueio estrito de avanço esportivo se a sessão estiver suspensa
      if (prevState.activeRedFlag?.isSuspended) {
        setPlaying(false)
        return prevState
      }
      // RACE-STRATEGY-01 ETAPA 4 + BUG-WEATHER-DNF-LOCK: decisão pendente VÁLIDA
      // (piloto ativo) bloqueia o avanço do motor; decisão de piloto DNF não.
      if (getBlockingDecision(prevState)) {
        setPlaying(false)
        return prevState
      }
      // RACE-CONTROL-01C3A2: Avaliação canônica de bandeira vermelha habilitada na corrida ao vivo
      const { state: nextState, lapFrame } = stepInteractiveRaceLap(prevState, circuitObj, {
        allowRedFlagEvaluation: true,
      })
      if (nextState.activeRedFlag?.isSuspended) {
        setPlaying(false)
      }
      setLapFrames((frames) => [...frames, lapFrame])

      // RACE-STRATEGY-01: o modal interativo de pit-stop abre SOMENTE para os dois
      // pilotos da equipe gerenciada (managed_team_id). Paradas de adversários são
      // executadas pela IA e aparecem apenas na classificação/eventos públicos.
      const playerPittingDriver = nextState.drivers.find(
        (d) => d.isServingPitStop && d.currentServingPitStop && isHumanTeamDriver(d.driverId),
      )

      if (playerPittingDriver) {
        // Pausar automaticamente a reprodução para a experiência do Pit-Stop
        setPlaying(false)
        // PITSTOP-UI-03 (12/11/2026): a condição anterior era impossível de ser verdadeira.
        // O laço acima seleciona justamente `d.isServingPitStop && d.currentServingPitStop`,
        // e a checagem exigia `!currentServingPitStop` — resultado: o modal NUNCA abria numa
        // parada servida. Com isso sumiram a imagem do pit-lane e o cronômetro com o tempo
        // real da parada, que é o coração da experiência do box.
        //
        // Agora o modal SEMPRE abre para o piloto da equipe gerenciada. Quando a parada já
        // foi servida, ele recebe o `pitStopRecord` e mostra a cena do box (background
        // fotográfico + cronômetro + tempo real da equipe). Quando o piloto ainda está a
        // caminho e precisa escolher o composto, recebe o painel de escolha — os dois casos
        // convivem no mesmo componente.
        setActivePitStopDriverId(playerPittingDriver.driverId)
        setCurrentServingPitRecord(playerPittingDriver.currentServingPitStop || null)
      }

      // RACE-STRATEGY-01 ETAPA 4 + BUG-WEATHER-DNF-LOCK: decisão pendente válida
      // (piloto ativo) pausa a corrida e grava checkpoint imediato.
      if (getBlockingDecision(nextState)) {
        setPlaying(false)
        raceCommandService
          .saveInteractiveSessionState(
            career.id,
            liveEvent.id,
            nextState,
            isSprintRace ? 'SPRINT' : 'RACE',
          )
          .catch(() => {})
      }

      // Persistir checkpoint assincronamente a cada 5 voltas ou no fim
      if (nextState.currentSimulatedLap % 5 === 0 || nextState.isFinished) {
        raceCommandService
          .saveInteractiveSessionState(
            career.id,
            liveEvent.id,
            nextState,
            isSprintRace ? 'SPRINT' : 'RACE',
          )
          .catch(() => {})
      }
      return nextState
    })
  }, [circuitObj, totalLaps, career.id, liveEvent.id, isHumanTeamDriver])

  // Loop de reprodução proporcional:
  // 1x = 20s por volta (20.000 ms), 2x = 10s (10.000 ms), 4x = 5s (5.000 ms)
  useEffect(() => {
    if (!playing || isFinished || interactiveState.activeRedFlag?.isSuspended) return

    timerRef.current = window.setInterval(() => {
      setVisualLapProgress((prevProg) => {
        // A 1x, leva 20s (20000ms) para 1 volta
        const lapDelta = (TICK_MS / 20000) * speed
        const nextProg = prevProg + lapDelta

        // Se o progresso visual alcançou o limite da simulação calculada até agora, calcular mais uma volta!
        if (
          nextProg > interactiveState.currentSimulatedLap &&
          interactiveState.currentSimulatedLap < totalLaps
        ) {
          stepOneLap()
        }

        if (nextProg >= totalLaps) {
          return totalLaps
        }
        return nextProg
      })

      const refLap = circuitObj.tempoVoltaRefS || 80
      setElapsedS((e) => e + refLap * ((TICK_MS / 20000) * speed))
    }, TICK_MS)

    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current)
    }
  }, [
    playing,
    isFinished,
    speed,
    interactiveState.currentSimulatedLap,
    totalLaps,
    circuitObj.tempoVoltaRefS,
    stepOneLap,
  ])

  /**
   * DYN-00B.2a — FIM DA LATÊNCIA DE EXIBIÇÃO.
   *
   * `ultimoAvancoDoMotorMsRef` é marcado no laço do motor; a distância até ESTE
   * efeito é o tempo que o quadro levou do relógio até ser pintado. Mede, não
   * interfere: nenhum estado esportivo é escrito.
   */
  useEffect(() => {
    const inicio = ultimoAvancoDoMotorMsRef.current
    if (inicio <= 0) return
    setTempoExibicaoMs(performance.now() - inicio)
  }, [tempoMotorS])

  /**
   * DYN-00B.2b — ALIMENTA O DIAGNÓSTICO com os relógios REAIS da corrida.
   *
   * Desligado (padrão), `coletarCicloSeAtivo` custa UMA comparação booleana e
   * retorna: nenhum cálculo, nenhuma escrita. Ligado, apenas lê.
   */
  useEffect(() => {
    if (!diagnosticoAtivo()) return
    const cicloInicio = performance.now()
    // DYN-00B.2b: a seleção do frame é por ÍNDICE DE VOLTA (Math.floor do
    // progresso), não por tempo. O equivalente em segundos do motor é uma
    // CONVERSÃO declarada — não uma medição nova, e não um relógio paralelo.
    const lapEsportivo = Math.floor(visualLapProgress)
    coletarCicloSeAtivo({
      tempoMotorS,
      visualLapProgress,
      provaEstimadaPeloRelogioS: elapsedS,
      tempoSimuladoDaSelecaoFrameS: lapEsportivo * Math.max(1, lapTimeMedioS),
      lapDoFrameEsportivo: lapEsportivo,
      velocidadeReproducao: speed,
      playing,
      voltasDoMotor: tempoMotorS / Math.max(1, lapTimeMedioS),
      voltaAtual: visualLapProgress,
      voltasTotais: totalLaps,
      tempoCalculoFrameMs: tempoSelecaoFrameRef.current,
      tempoCalculoPosicoesMs: tempoCalculoPosicoesRef.current,
      latenciaExibicaoMs: tempoExibicaoMs,
      tempoCicloMs: performance.now() - cicloInicio,
    })
  }, [
    tempoMotorS,
    visualLapProgress,
    elapsedS,
    currentFrame,
    speed,
    playing,
    lapTimeMedioS,
    totalLaps,
    tempoExibicaoMs,
  ])

  /**
   * DYN-00B.2b — REGISTRA A TABELA DE TEMPOS DO MOTOR.

   *
   * É a MESMA tabela que posiciona os carros (`acumularTempos(lapFrames)`),
   * guardada por referência. O diagnóstico a lê com `posicaoEm` para reportar o
   * tempo individual de cada piloto — não existe segundo cálculo de posição.
   */
  useEffect(() => {
    if (!diagnosticoAtivo()) return
    registrarTemposDoMotor(temposDoMotor)
  }, [temposDoMotor])

  /**
   * DYN-00B.2c — TECLA F10: liga/desliga o painel, SEM rebuild.
   *
   * Só existe quando a porta de build está aberta (dev/preview), e o serviço
   * `definirDiagnostico` recusa por conta própria fora desses ambientes. O
   * listener é removido no desmonte — sem registro duplicado ao navegar.
   * NÃO inicia captura: apenas torna o painel visível.
   */
  useEffect(() => {
    if (!estadoDaPorta().disponivel) return
    const aoTeclar = (ev: KeyboardEvent) => {
      if (ev.key !== 'F10') return
      ev.preventDefault()
      definirDiagnostico(!diagnosticoAtivo(), 'CONSOLE')
    }
    window.addEventListener('keydown', aoTeclar)
    return () => window.removeEventListener('keydown', aoTeclar)
  }, [])

  // Bandeirada: pausa a reprodução quando concluir
  useEffect(() => {
    if (isFinished && playing) {
      setPlaying(false)
      toast.success(
        'Bandeirada! Chegada concluída. Ordens cumpridas e resultado final pronto para oficialização.',
      )
    }
  }, [isFinished, playing])

  // RACE-STRATEGY-01 ETAPA 4 / REDFLAG-RESTART-01: pausa imediata de animação se houver decisão ou suspensão
  useEffect(() => {
    if ((hasBlockingDecision || interactiveState.activeRedFlag?.isSuspended) && playing) {
      setPlaying(false)
    }
  }, [hasBlockingDecision, interactiveState.activeRedFlag?.isSuspended, playing])

  // Contexto enriquecido da decisão pendente (carro, pista, rivais e estratégia planejada)
  const decisionRuntime = useMemo(
    () =>
      activeDecision
        ? interactiveState.drivers.find((d) => d.driverId === activeDecision.driverId) || null
        : null,
    [activeDecision, interactiveState.drivers],
  )

  const decisionStrategy = useMemo(
    () =>
      activeDecision
        ? strategyPlan?.drivers.find((p) => p.driverId === activeDecision.driverId) || null
        : null,
    [activeDecision, strategyPlan],
  )

  const decisionRivals = useMemo(() => {
    if (!activeDecision) return null
    const idx = currentFrame.order.indexOf(activeDecision.driverId)
    if (idx < 0) return null
    const aheadId = currentFrame.order[idx - 1]
    const behindId = currentFrame.order[idx + 1]
    const ahead = aheadId ? currentFrame.cars[aheadId] : undefined
    const behind = behindId ? currentFrame.cars[behindId] : undefined
    return { ahead, behind }
  }, [activeDecision, currentFrame])

  // Rádio de equipe responsivo + Canal Direção de Prova (RACE-CONTROL-01A)
  const [radioChannel, setRadioChannel] = useState<'team' | 'race_control' | 'driver1' | 'driver2'>(
    'team',
  )
  // RACE-STRATEGY-01 / RACE-CONTROL-01A: rádio da equipe humana + mensagens da Direção de Prova
  const radioMessages = useMemo(() => {
    const human = new Set(humanDriverIds.map((h) => h.id))
    return interactiveState.radioMessages
      .filter(
        (m) =>
          !m.driverId ||
          human.has(m.driverId) ||
          m.channel === 'race_control' ||
          m.speaker.includes('DIREÇÃO') ||
          m.speaker.includes('Direção'),
      )
      .filter((m) => m.lap <= Math.ceil(visualLapProgress))
  }, [interactiveState.radioMessages, visualLapProgress, humanDriverIds])

  const channelMessages = radioMessages.filter((m) => {
    if (radioChannel === 'race_control') {
      return (
        m.channel === 'race_control' ||
        m.speaker.includes('DIREÇÃO') ||
        m.speaker.includes('Direção')
      )
    }
    return m.channel === radioChannel
  })

  // Classificação ao vivo
  const liveOrder = useMemo(() => {
    const rows = currentFrame.order
      .map((dId) => {
        const car = currentFrame.cars[dId]
        const drv = drivers.find((d) => d.id === dId)
        const runtime = interactiveState.drivers.find((d) => d.driverId === dId)
        if (!car || !drv || !runtime) return null

        const prevPos = prevFrame?.cars[dId]?.position ?? runtime.startGridPos
        const posDiff = prevPos - car.position

        // Adaptador compatível com CircuitLiveMap (res)
        const resAdapter = {
          position: car.position,
          driverId: runtime.driverId,
          driverName: runtime.driverName,
          driverShort: runtime.driverShort,
          teamId: runtime.teamId,
          teamName: runtime.teamName,
          teamCode: runtime.teamCode,
          teamColor: runtime.teamColor,
          isPlayerTeam: runtime.isPlayerTeam,
          startGridPosition: runtime.startGridPos,
          gridDelta: runtime.startGridPos - car.position,
          totalTimeS: runtime.totalAccumulatedTimeS,
          gapToWinnerS: runtime.gapToLeaderS,
          status: runtime.status,
          points: 0,
          fastestLapS: runtime.fastestLapS,
          hasFastestLapBonus: false,
          pitStopsCount: runtime.pitStopsDone,
          tyresUsed: runtime.tyresUsed,
          dnfLap: runtime.dnfLap,
        }

        return { car, drv, runtime, posDiff, res: resAdapter }
      })
      .filter(Boolean) as Array<{
      car: ReplayCarFrame
      drv: (typeof drivers)[number]
      runtime: (typeof interactiveState.drivers)[number]
      posDiff: number
      res: import('@/services/raceEngine').RaceDriverResult
    }>
    return rows
  }, [currentFrame, prevFrame, interactiveState.drivers])
  // DNFs
  const dnfSoFar = useMemo(() => {
    return interactiveState.drivers.filter(
      (d) => d.status !== 'FINISHED' && (d.dnfLap || 0) <= Math.ceil(visualLapProgress),
    )
  }, [interactiveState.drivers, visualLapProgress])

  /**
   * RACE-LIVE-COUNT-01 (28/12/2026) — O CONTADOR DE CARROS DIZIA 23.
   *
   * MBJ viu "23 carros" numa classificação que tem 22 pilotos. Medido no banco:
   * `officialGrid`, `qualifyingData.Q1.leaderboard` e `freePracticeData.TL3`
   * têm exatamente 22 — o grid está certo.
   *
   * A causa é a SOMA na tela: `liveOrder.length + dnfSoFar.length`. `liveOrder`
   * não filtra quem abandonou (o carro segue no frame até sair da pista), e
   * `dnfSoFar` lista esse mesmo piloto. Quem quebrou era contado DUAS VEZES.
   *
   * Agora o total é a UNIÃO dos dois conjuntos por `driverId`: quem aparece nas
   * duas listas conta uma vez só.
   */
  const totalCarrosNaClassificacao = useMemo(() => {
    const ids = new Set<string>()
    for (const row of liveOrder) {
      const id = row.runtime?.driverId || row.res?.driverId
      if (id) ids.add(id)
    }
    for (const d of dnfSoFar) {
      if (d.driverId) ids.add(d.driverId)
    }
    return ids.size
  }, [liveOrder, dnfSoFar])

  // ==========================================
  // DISPARAR COMANDOS DO JOGADOR
  const handleCallBox = async (driverId: string, compound: TyreCompound) => {
    const curLap = interactiveState.currentSimulatedLap
    const targetLap = curLap + 1

    // Enviar ao servidor e registrar localmente
    const registered = registerPlayerCommand(interactiveState, {
      careerId: career.id,
      eventId: event.id,
      driverId,
      type: 'CALL_BOX',
      createdLap: curLap,
      targetLap,
      params: { compound },
    })

    setInteractiveState(registered.state)
    toast.success(
      `Ordem enviada: box agendado na volta ${targetLap} com pneus ${COMPOUND_LABEL[compound]}.`,
    )

    // Notificar servidor assincronamente
    raceCommandService
      .sendCommand(career.id, liveEvent.id, driverId, 'CALL_BOX', curLap, targetLap, { compound })
      .catch((e) => console.warn('Erro ao sincronizar comando no servidor:', e))
  }

  const handleCancelBox = async (driverId: string) => {
    const curLap = interactiveState.currentSimulatedLap
    const registered = registerPlayerCommand(interactiveState, {
      careerId: career.id,
      eventId: event.id,
      driverId,
      type: 'CANCEL_BOX',
      createdLap: curLap,
      targetLap: curLap,
      params: {},
    })

    if (registered.error) {
      toast.error(registered.error)
      return
    }

    setInteractiveState(registered.state)
    toast.info('Solicitação de box cancelada. O piloto continuará na pista.')

    raceCommandService
      .sendCommand(career.id, liveEvent.id, driverId, 'CANCEL_BOX', curLap, curLap, {})
      .catch((e) => console.warn('Erro ao sincronizar cancelamento no servidor:', e))
  }

  const handleSetPace = async (driverId: string, paceMode: PaceMode) => {
    const curLap = interactiveState.currentSimulatedLap
    const registered = registerPlayerCommand(interactiveState, {
      careerId: career.id,
      eventId: event.id,
      driverId,
      type: 'SET_PACE',
      createdLap: curLap,
      targetLap: curLap,
      params: { paceMode },
    })

    setInteractiveState(registered.state)
    const label =
      paceMode === 'AGGRESSIVE'
        ? 'Modo Ataque'
        : paceMode === 'CONSERVATIVE'
          ? 'Poupar Pneus'
          : 'Equilibrado'
    toast.success(`Postura alterada para: ${label}.`)

    raceCommandService
      .sendCommand(career.id, liveEvent.id, driverId, 'SET_PACE', curLap, curLap, { paceMode })
      .catch((e) => console.warn('Erro ao sincronizar ritmo no servidor:', e))
  }

  // TEAM-ORDERS-01 (25/12/2026): ordem de equipe pelo rádio. O piloto que cede
  // DECIDE — pode cumprir, resmungar ou recusar. A resposta chega pelo rádio.
  const handleTeamOrder = async (yieldDriverId: string, benefitDriverId: string) => {
    const curLap = interactiveState.currentSimulatedLap
    const registered = registerPlayerCommand(interactiveState, {
      careerId: career.id,
      eventId: event.id,
      driverId: yieldDriverId,
      type: 'TEAM_ORDER',
      createdLap: curLap,
      targetLap: curLap,
      params: { yieldDriverId, benefitDriverId },
    })
    setInteractiveState(registered.state)
    if (registered.error) toast.error(registered.error)
    else toast.info('Ordem enviada pelo rádio. O piloto vai responder.')
  }

  // FRONT-WING-ADJUST-01 (25/12/2026): único acerto permitido em corrida pela FIA
  // 2026 (Apêndice B2, 2.1). Vale da próxima parada em diante.
  const handleSetFrontWing = async (driverId: string, flap: number) => {
    const curLap = interactiveState.currentSimulatedLap
    const registered = registerPlayerCommand(interactiveState, {
      careerId: career.id,
      eventId: event.id,
      driverId,
      type: 'SET_FRONT_WING',
      createdLap: curLap,
      targetLap: curLap,
      params: { frontWingFlap: flap },
    })
    setInteractiveState(registered.state)
    if (registered.error) toast.error(registered.error)
    else toast.success(`Asa dianteira para ${flap} na próxima parada.`)
  }
  const handleResolveDecision = useCallback(
    (decision: PendingPlayerDecision, optionId: string, tyreSetId?: string | null) => {
      const option = decision.options?.find((o) => o.id === optionId)
      if (!option) return
      const curLap = interactiveState.currentSimulatedLap
      // TYRE-PICK-JOGO-01: o jogo escolhido no painel vai junto (se houver).
      const jogo = tyreSetId || undefined
      const registered = registerPlayerCommand(interactiveState, {
        careerId: career.id,
        eventId: liveEvent.id,
        driverId: decision.driverId,
        type: 'RESOLVE_DECISION',
        createdLap: curLap,
        targetLap: curLap + 1,
        params: { decisionId: decision.id, decisionOptionId: optionId, tyreSetId: jogo },
      })
      if (registered.error) {
        toast.error(registered.error)
        return
      }
      setInteractiveState(registered.state)
      dismissedDecisionsRef.current.add(decision.id)
      setActiveDecisionId(null)
      const label =
        option.action === 'BOX_NOW'
          ? 'Entrada nos boxes confirmada para a próxima passagem.'
          : option.action === 'DELAY_ONE_LAP'
            ? 'Parada adiada em uma volta. O piloto continua na pista.'
            : 'Piloto permanece na pista com o composto atual.'
      toast.success(label)

      // Recibo canônico/idempotência no servidor via /race/command
      raceCommandService
        .sendCommand(
          career.id,
          liveEvent.id,
          decision.driverId,
          'RESOLVE_DECISION',
          curLap,
          curLap + 1,
          { decisionId: decision.id, decisionOptionId: optionId, tyreSetId: jogo },
        )
        .catch((e) => console.warn('Erro ao sincronizar resolução no servidor:', e))
      // Limpa a escolha para a próxima decisão
      setJogoSelecionadoId(null)

      // A decisão resolvida (e a parada agendada) precisa sobreviver ao recarregamento
      raceCommandService
        .saveInteractiveSessionState(
          career.id,
          liveEvent.id,
          registered.state,
          isSprintRace ? 'SPRINT' : 'RACE',
        )
        .catch(() => {})
    },
    [interactiveState, career.id, liveEvent.id],
  )

  // INCIDENT-PAUSE-01: dados do incidente referenciado pela decisão INCIDENT_ALERT ativa
  const activeIncident = useMemo(
    () =>
      activeDecision
        ? incidentFromDecision(activeDecision, interactiveState.incidentsHistory)
        : null,
    [activeDecision, interactiveState.incidentsHistory],
  )
  // INCIDENT-PAUSE-01: botão único "Entendido" fecha o box de alerta e retoma a corrida.
  // A resolução é feita DIRETAMENTE no estado local da página (a decisão INCIDENT_ALERT
  // é informativa e não tem options; o registerPlayerCommand rejeita resoluções sem opção).
  const handleAcknowledgeIncident = useCallback(
    (decision: PendingPlayerDecision) => {
      const resolvedState: InteractiveRaceSessionState = {
        ...interactiveState,
        pendingDecisions: interactiveState.pendingDecisions.map((pd) =>
          pd.id === decision.id && !pd.resolved
            ? {
                ...pd,
                resolved: true,
                resolvedAt: new Date().toISOString(),
                chosenOptionId: 'ACKNOWLEDGED',
              }
            : pd,
        ),
      }
      setInteractiveState(resolvedState)
      dismissedDecisionsRef.current.add(decision.id)
      setActiveDecisionId(null)
      toast.info('Alerta de incidente confirmado. A corrida retoma o ritmo normal.')

      // Persistir o estado resolvido para sobreviver ao recarregamento (idempotente no reload)
      raceCommandService
        .saveInteractiveSessionState(
          career.id,
          liveEvent.id,
          resolvedState,
          isSprintRace ? 'SPRINT' : 'RACE',
        )
        .catch(() => {})
    },
    [interactiveState, career.id, liveEvent.id, isSprintRace],
  )

  // INCIDENT-PAUSE-01: rótulos derivados do incidente ativo (gravidade e consequência)
  const incidentSeverityLabel = activeIncident
    ? INCIDENT_SEVERITY_LABEL[activeIncident.severity as IncidentSeverity]
    : null
  const incidentConsequenceLabel = activeIncident
    ? consequenceLabel(activeIncident.consequence as IncidentConsequence)
    : null
  const incidentOtherParty = activeIncident?.otherDriverShort
    ? `Envolvido: ${activeIncident.otherDriverShort}`
    : null
  const incidentSportRestriction = activeIncident?.sportRestriction || null
  const incidentTimeLossS =
    activeIncident && activeIncident.timeLossS > 0 ? activeIncident.timeLossS : null
  const incidentPerformancePenaltyS =
    activeIncident && activeIncident.performancePenaltyS > 0
      ? activeIncident.performancePenaltyS
      : null

  // Avançar tudo até o fim (simular todas as voltas restantes)
  const handleJumpToEnd = () => {
    setConfirmFinishOpen(false)
    setPlaying(false)

    // BUG-WEATHER-DNF-LOCK (item 4): o avanço oculto até o fim é bloqueado apenas por
    // decisão pendente VÁLIDA (piloto ativo) — o mesmo predicado canônico do gating
    // dos controles. Decisão de piloto DNF/órfã não trava (ela é reconciliada e sai
    // encerrada sem ação; preserva FIM/Oficializar nas demais condições de Play).
    if (getBlockingDecision(interactiveState)) {
      toast.error('Resolva a decisão de box pendente antes de avançar até o fim da corrida.')
      return
    }

    // RF-RELEASE-FIX / JAPAN-GP-FIX-01:
    // Se a corrida já estiver em Bandeira Vermelha suspensa, "ir para o fim da corrida" não pode travar silenciosamente.
    // Primeiro tenta consultar a Direção de Prova até cumprir o tempo regulamentar e liberar a pista,
    // ou avisa o jogador com clareza.
    if (interactiveState.activeRedFlag?.isSuspended) {
      let candidateState = interactiveState
      // Avança o relógio de suspensão se a pista ainda estiver insegura (até 25 min regulamentares)
      for (let attempt = 0; attempt < 5; attempt++) {
        if (!candidateState.activeRedFlag?.isSuspended) break
        if (candidateState.activeRedFlag.trackCondition === 'SAFE') break
        const safetyCheck = reevaluateRedFlagTrackSafety(candidateState, {
          advanceSuspensionMinutes: 5,
        })
        if (!safetyCheck.error) {
          candidateState = safetyCheck.state
        }
      }

      setInteractiveState(candidateState)
      raceCommandService
        .saveInteractiveSessionState(
          career.id,
          liveEvent.id,
          candidateState,
          isSprintRace ? 'SPRINT' : 'RACE',
        )
        .catch(() => {})

      if (candidateState.activeRedFlag?.trackCondition !== 'SAFE') {
        toast.warning(
          'Corrida sob Bandeira Vermelha: a Direção de Prova ainda mantém a pista sob reparos. Aguarde a liberação ou confirme as preparações de relargada.',
        )
        return
      }
    }

    let cur = interactiveState
    const newFrames = [...lapFrames]
    let playerPitHit: InteractiveDriverRuntimeState | null = null

    while (cur.currentSimulatedLap < totalLaps) {
      // Interrupção imediata sob Bandeira Vermelha: previne repetição de voltas com sessão suspensa
      if (cur.activeRedFlag?.isSuspended) {
        break
      }

      // RACE-CONTROL-01C3A2: Avaliação canônica de bandeira vermelha habilitada no avanço rápido
      const { state: next, lapFrame } = stepInteractiveRaceLap(cur, circuitObj, {
        allowRedFlagEvaluation: true,
      })
      newFrames.push(lapFrame)
      cur = next

      // BUG-WEATHER-DNF-LOCK (item 4): nova decisão pendente VÁLIDA (piloto ativo)
      // interrompe o avanço sem ocultar voltas; decisão de piloto DNF não interrompe.
      if (getBlockingDecision(next)) {
        break
      }

      const pitting = next.drivers.find(
        (d) => d.isServingPitStop && d.currentServingPitStop && isHumanTeamDriver(d.driverId),
      )
      if (pitting) {
        playerPitHit = pitting
        break
      }

      // Se a volta resultou em suspensão por Bandeira Vermelha, interrompe o loop imediatamente
      if (next.activeRedFlag?.isSuspended) {
        break
      }
    }

    setInteractiveState(cur)
    setLapFrames(newFrames)
    setVisualLapProgress(cur.currentSimulatedLap)

    if (playerPitHit) {
      setActivePitStopDriverId(playerPitHit.driverId)
      setCurrentServingPitRecord(playerPitHit.currentServingPitStop || null)
      toast.warning('Avanço interrompido: parada nos boxes do seu piloto em andamento!')
    } else if (cur.activeRedFlag?.isSuspended) {
      toast.warning(
        `Avanço interrompido por Bandeira Vermelha na Volta ${cur.currentSimulatedLap}.`,
      )
    } else {
      toast.info('Simulação calculada até a bandeirada (volta final).')
    }

    // Checkpoint imediato após o avanço acelerado
    raceCommandService
      .saveInteractiveSessionState(career.id, liveEvent.id, cur, isSprintRace ? 'SPRINT' : 'RACE')
      .catch(() => {})
  }

  // Handlers do Pit-Stop Modal Interativo
  const activePitDriver = useMemo(() => {
    if (!activePitStopDriverId) return null
    return interactiveState.drivers.find((d) => d.driverId === activePitStopDriverId) || null
  }, [activePitStopDriverId, interactiveState.drivers])

  const handleConfirmPitStopModalChoice = (compound: TyreCompoundExtended, tyreSetId?: string) => {
    if (!activePitDriver) return
    const curLap = interactiveState.currentSimulatedLap

    // TYRE-BOX-01: Revalidação estrita pré-instalação
    const isKeepingCurrent = tyreSetId === 'KEEP_CURRENT'
    const inv = interactiveState.playerTyreInventory[activePitDriver.driverId] || []
    const chosenSet = isKeepingCurrent ? null : inv.find((s) => s.id === tyreSetId)

    if (!isKeepingCurrent && tyreSetId && chosenSet) {
      if (!chosenSet.isAvailable || chosenSet.lifePct <= 0 || chosenSet.wearPct >= 100) {
        toast.error(`Troca cancelada: o conjunto selecionado (${chosenSet.id}) não está elegível!`)
        return
      }
    }

    // Registrar comando de troca com o conjunto específico
    const registered = registerPlayerCommand(interactiveState, {
      careerId: career.id,
      eventId: event.id,
      driverId: activePitDriver.driverId,
      type: 'CALL_BOX',
      createdLap: curLap,
      targetLap: curLap + 1,
      params: {
        compound,
        tyreSetId,
      },
    })

    setInteractiveState(registered.state)
    if (isKeepingCurrent) {
      toast.info(
        `Parada confirmada para o Carro #${activePitDriver.carIndex}: mantendo os pneus atuais.`,
      )
    } else {
      const setLabel = chosenSet
        ? ` (Jogo #${chosenSet.setNumber} — ${chosenSet.lifePct}% vida)`
        : ''
      toast.success(`Conjunto de pneus ${compound}${setLabel} confirmado para a parada do box!`)
    }
    setActivePitStopDriverId(null)
    setCurrentServingPitRecord(null)
  }

  const handleContinueAfterPitStop = () => {
    setActivePitStopDriverId(null)
    setCurrentServingPitRecord(null)
    setPlaying(true)
  }

  // RACE-CONTROL-01C3A1: Validação dos pré-requisitos para relargada
  const redFlagRestartValidation = useMemo(() => {
    const rf = interactiveState.activeRedFlag
    if (!rf || !rf.isSuspended) {
      return { allowed: false, reason: 'Nenhuma bandeira vermelha ativa ou suspensa.' }
    }
    if (rf.terminationReceipt || Boolean(interactiveState.terminationReceipt)) {
      return { allowed: false, reason: 'Corrida definitivamente encerrada pela Direção de Prova.' }
    }
    if (rf.restartExecuted) {
      return { allowed: false, reason: 'Relargada já executada pela Direção de Prova.' }
    }
    if (rf.trackCondition === 'UNSAFE' || rf.trackCondition === 'DANGEROUS') {
      return {
        allowed: false,
        reason: `Pista insegura (${rf.trackCondition}). Aguardando liberação.`,
      }
    }

    const eligibleHumanDrivers = interactiveState.drivers.filter(
      (d) => d.isPlayerTeam && d.status === 'FINISHED',
    )
    const preparedMap = rf.preparedCars || {}
    const pendingCar = eligibleHumanDrivers.find((d) => !preparedMap[d.driverId]?.confirmed)
    if (pendingCar) {
      const carLabel = pendingCar.carIndex || pendingCar.driverShort || pendingCar.driverId
      return {
        allowed: false,
        reason: `Carro #${carLabel} com preparação pendente de confirmação.`,
      }
    }

    return { allowed: true, reason: null }
  }, [
    interactiveState.activeRedFlag,
    interactiveState.terminationReceipt,
    interactiveState.drivers,
  ])

  // RACE-CONTROL-01C3B-B1: Handler para consultar novo comunicado da Direção de Prova
  const handleConsultarNovoComunicado = async () => {
    if (terminationReceipt) {
      toast.info(
        'Corrida definitivamente encerrada pela Direção de Prova. Reavaliações bloqueadas.',
      )
      return
    }
    const res = reevaluateRedFlagTrackSafety(interactiveState, { advanceSuspensionMinutes: 5 })
    if (res.error) {
      toast.error(res.error)
      return
    }
    setInteractiveState(res.state)
    await raceCommandService
      .saveInteractiveSessionState(
        career.id,
        liveEvent.id,
        res.state,
        isSprintRace ? 'SPRINT' : 'RACE',
      )
      .catch(() => {})
    if (res.canResume) {
      toast.success('Direção de Prova: Pista liberada para relargada!')
    } else {
      toast.info(
        `Direção de Prova: Pista permanece insegura (${res.record.elapsedSuspensionMinutes} min).`,
      )
    }
  }

  // RACE-CONTROL-01C3A1 / REDFLAG-RESTART-01: Handler para acionar a relargada com proteção de persistência e duplo clique
  const executarRelargadaDirecaoProva = async () => {
    if (isPersistingTransition) return
    const rf = interactiveState.activeRedFlag
    if (!rf || !rf.isSuspended) {
      toast.error('Nenhuma bandeira vermelha ativa ou suspensa para relargada.')
      return
    }

    if (rf.trackCondition === 'UNSAFE' || rf.trackCondition === 'DANGEROUS') {
      toast.error(
        `Pista insegura (${rf.trackCondition}): relargada não autorizada pelo Controle de Prova.`,
      )
      return
    }

    const eligibleHumanDrivers = interactiveState.drivers.filter(
      (d) => d.isPlayerTeam && d.status === 'FINISHED',
    )
    const preparedMap = rf.preparedCars || {}
    const pendingCar = eligibleHumanDrivers.find((d) => !preparedMap[d.driverId]?.confirmed)
    if (pendingCar) {
      const carLabel = pendingCar.carIndex || pendingCar.driverShort || pendingCar.driverId
      toast.error(`Carro #${carLabel} com preparação pendente para relargada.`)
      return
    }

    if (
      rf.restartExecuted ||
      rf.terminationReceipt ||
      Boolean(interactiveState.terminationReceipt)
    ) {
      toast.error('Relargada não pode ser executada (já executada ou corrida encerrada).')
      return
    }

    setIsPersistingTransition(true)
    setTransitionErrorMessage(null)

    try {
      if (rf.stage !== 'RESTART_GRID') {
        // ETAPA 1: Transição para RESTART_GRID (buildCanonicalRestartGrid preenche canonicalRestartGrid automaticamente)
        const gridState = transitionRedFlagFlowStage(interactiveState, 'RESTART_GRID')
        setInteractiveState(gridState)
        await raceCommandService
          .saveInteractiveSessionState(
            career.id,
            liveEvent.id,
            gridState,
            isSprintRace ? 'SPRINT' : 'RACE',
          )
          .catch(() => {})
        toast.success('Grid de relargada homologado pela Direção de Prova.')
      } else {
        // ETAPA 2: Acionamento do botão RELARGAR (RESTARTING -> RUNNING)
        const restartingState = transitionRedFlagFlowStage(interactiveState, 'RESTARTING')

        const res =
          rf.restartType === 'STANDING'
            ? executeStandingRestartFromRedFlag(restartingState)
            : executeRollingRestartFromRedFlag(restartingState)

        if (res.error) {
          toast.error(res.error)
          return
        }

        setInteractiveState(res.state)
        await raceCommandService
          .saveInteractiveSessionState(
            career.id,
            liveEvent.id,
            res.state,
            isSprintRace ? 'SPRINT' : 'RACE',
          )
          .catch(() => {})

        const modeLabel =
          rf.restartType === 'STANDING' ? 'PARADA (Standing Restart)' : 'LANÇADA (Rolling Restart)'
        toast.success(`Relargada ${modeLabel} executada com sucesso pela Direção de Prova!`)
      }
    } catch (err: unknown) {
      console.error('Erro na relargada:', err)
      const sanitized = err instanceof Error ? err.message : 'Falha na relargada.'
      setTransitionErrorMessage(`Erro ao relargar corrida: ${sanitized}`)
      toast.error(`Erro ao relargar corrida: ${sanitized}`)
    } finally {
      setIsPersistingTransition(false)
    }
  }

  // APEX-RACE-RED-01: Forçar Retomada sob Bandeira Vermelha Suspensa (origem PLAYER_FORCED)
  const executarForcarRetomada = async () => {
    if (isPersistingTransition) return
    const rf = interactiveState.activeRedFlag
    if (!rf || !rf.isSuspended) {
      toast.error('Nenhuma bandeira vermelha ativa ou suspensa para retomada forçada.')
      return
    }

    if (rf.physicalObstructionCleared === false) {
      toast.error(
        'A pista ainda está fisicamente bloqueada por destroços, veículo de resgate ou intervenção. A prova não pode ser retomada até a desobstrução.',
      )
      return
    }

    if (
      rf.restartExecuted ||
      rf.terminationReceipt ||
      Boolean(interactiveState.terminationReceipt)
    ) {
      toast.error('Retomada não pode ser executada (já executada ou corrida encerrada).')
      return
    }

    setIsPersistingTransition(true)
    setTransitionErrorMessage(null)

    try {
      const targetStage = rf.stage === 'RESTART_GRID' ? 'RESTART_GRID' : 'RESTART_GRID'
      let currentState = interactiveState
      if (rf.stage !== 'RESTART_GRID') {
        currentState = transitionRedFlagFlowStage(currentState, 'RESTART_GRID')
      }
      const restartingState = transitionRedFlagFlowStage(currentState, 'RESTARTING')

      const restartOptions = {
        forceSafetyCheckPass: true,
        isForcedByPlayer: true,
        decisionOrigin: 'PLAYER_FORCED' as const,
      }

      const res =
        rf.restartType === 'STANDING'
          ? executeStandingRestartFromRedFlag(restartingState, restartOptions)
          : executeRollingRestartFromRedFlag(restartingState, restartOptions)

      if (res.error) {
        toast.error(res.error)
        return
      }

      setInteractiveState(res.state)
      await raceCommandService
        .saveInteractiveSessionState(
          career.id,
          liveEvent.id,
          res.state,
          isSprintRace ? 'SPRINT' : 'RACE',
        )
        .catch(() => {})

      const modeLabel =
        rf.restartType === 'STANDING' ? 'PARADA (Standing Restart)' : 'LANÇADA (Rolling Restart)'
      toast.warning(
        `Retomada ${modeLabel} FORÇADA pelo jogador! Condições de risco climáticas ativas na pista.`,
      )
      setConfirmForceRestartOpen(false)
    } catch (err: unknown) {
      console.error('Erro ao forçar retomada:', err)
      const sanitized = err instanceof Error ? err.message : 'Falha na retomada forçada.'
      setTransitionErrorMessage(`Erro ao forçar retomada: ${sanitized}`)
      toast.error(`Erro ao forçar retomada: ${sanitized}`)
    } finally {
      setIsPersistingTransition(false)
    }
  }

  // APEX-RACE-RED-01: Interromper Prova Definitivamente sob Bandeira Vermelha Suspensa (origem PLAYER_FORCED)
  const executarInterromperProva = async () => {
    if (isPersistingTransition) return
    const rf = interactiveState.activeRedFlag
    if (!rf || !rf.isSuspended) {
      toast.error('Nenhuma bandeira vermelha suspensa para encerramento definitivo.')
      return
    }

    if (
      rf.restartExecuted ||
      rf.terminationReceipt ||
      Boolean(interactiveState.terminationReceipt)
    ) {
      toast.error('A corrida já possui decisão definitiva ou relargada executada.')
      return
    }

    setIsPersistingTransition(true)
    setTransitionErrorMessage(null)

    try {
      // RF-TERM-SNAPSHOT-01: Mapear os lapFrames da UI para snapshots históricos canônicos
      const historicalLapSnapshots = (lapFrames || [])
        .filter((frame) => frame.lap > 0)
        .map((frame) => ({
          lap: frame.lap,
          order: frame.order.map((driverId) => {
            const car = frame.cars[driverId]
            return {
              driverId,
              position: car?.position ?? 1,
              gapToLeaderS: car?.gapToLeaderS ?? 0,
              totalAccumulatedTimeS: 0,
              status:
                car?.status === 'DNF'
                  ? 'DNF_MECHANICAL'
                  : car?.status === 'DNS'
                    ? 'DNS'
                    : 'FINISHED',
              lapsCompleted: frame.lap,
            }
          }),
        }))

      const res = terminateSuspendedRaceWithRedFlag(
        interactiveState,
        circuitObj,
        liveEvent.round,
        startingGrid,
        {
          origin: 'PLAYER_FORCED',
          reason: 'Interrupção definitiva solicitada pelo jogador sob bandeira vermelha.',
          isDecisionValid: true,
          options: {
            historicalLapSnapshots:
              historicalLapSnapshots.length > 0 ? historicalLapSnapshots : undefined,
          },
        },
      )

      if (res.error) {
        toast.error(res.error)
        return
      }

      setInteractiveState(res.state)
      await raceCommandService
        .saveInteractiveSessionState(
          career.id,
          liveEvent.id,
          res.state,
          isSprintRace ? 'SPRINT' : 'RACE',
        )
        .catch(() => {})

      toast.success(
        `Prova encerrada definitivamente pelo jogador. Classificação fixada na volta ${res.receipt?.regulatoryReferenceLap ?? 'regulamentar'}.`,
      )
      setConfirmTerminateOpen(false)
    } catch (err: unknown) {
      console.error('Erro ao encerrar prova definitivamente:', err)
      const sanitized = err instanceof Error ? err.message : 'Falha no encerramento da prova.'
      setTransitionErrorMessage(`Erro ao encerrar prova: ${sanitized}`)
      toast.error(`Erro ao encerrar prova: ${sanitized}`)
    } finally {
      setIsPersistingTransition(false)
    }
  }

  // Oficialização / Conclusão de Sprint ou GP
  const handleManualOfficialize = async () => {
    if (isPersistingTransition || officialized || officializing) return

    // BUG-RACE-SESSION-CONTAMINATION-01: Prova real obrigatória antes da oficialização
    // A oficialização de uma sessão só é permitida se houver prova real corrida na sessão atual:
    // Pelo menos 1 volta simulada OU interactiveState indicando conclusão da sessão correspondente.
    // NUNCA homologar a partir de estado nulo ou de outra sessão.
    const isProvaRealValida =
      interactiveState &&
      (interactiveState.currentSimulatedLap > 0 || interactiveState.isFinished) &&
      (isSprintRace
        ? interactiveState.isSprintRace === true ||
          (interactiveState.totalLaps !== undefined && interactiveState.totalLaps < totalLaps * 0.8)
        : !interactiveState.isSprintRace &&
          (interactiveState.totalLaps === undefined ||
            interactiveState.totalLaps >= totalLaps * 0.8))

    if (!isProvaRealValida) {
      const msg = isSprintRace
        ? 'Não é possível oficializar a Sprint sem que nenhuma volta tenha sido disputada nesta sessão.'
        : 'Não é possível oficializar o GP sem que nenhuma volta tenha sido disputada nesta sessão principal.'
      toast.error(msg)
      setTransitionErrorMessage(msg)
      return
    }

    setIsPersistingTransition(true)
    setTransitionErrorMessage(null)
    try {
      if (isSprintRace && onSprintCompleted) {
        const sprintData = buildSprintRaceResultData(interactiveState, circuitObj, event.round)
        await onSprintCompleted(sprintData, interactiveState)
        setOfficialized(true)
        toast.success(
          'Corrida Sprint concluída e oficializada com sucesso! Pontos e desgastes computados.',
        )
        return
      }

      // Gerar simResult definitivo a partir dos comandos efetivamente executados
      const finalSimResult = finalizeInteractiveRaceResult(
        interactiveState,
        circuitObj,
        event.round,
        startingGrid,
      )

      await onOfficialize(finalSimResult)

      // REL-01 (26/12/2026) — GATILHOS DE RELACIONAMENTO APÓS O GP.
      //
      // POR QUE AQUI E NÃO NO HOOK: o backend NÃO consegue ler o campo JSON
      // `results` deste PocketBase (medido: `get`, `getRaw` e `getString` devolvem
      // null ou o JSON explodido em array de caracteres). Mas AQUI o resultado
      // está em memória, recém-gerado — é a fonte mais confiável que existe.
      //
      // Enviamos `raceResults` e `incidentsHistory` no corpo. O hook deriva
      // hierarquia, disputa de título e incidentes de pista, com idempotência por
      // `event_key` (rodar de novo não aplica duas vezes).
      //
      // Não bloqueia nem atrasa o fechamento: é disparo único, com `.catch`
      // silencioso. Se falhar, o GP continua oficializado — relação é
      // consequência, não pré-requisito.
      try {
        const raceResultsPayload =
          (finalSimResult as unknown as { raceResults?: unknown[] })?.raceResults || []
        const incidentsPayload =
          (finalSimResult as unknown as { incidentsHistory?: unknown[] })?.incidentsHistory || []
        if (raceResultsPayload.length > 0) {
          void pb
            .send('/backend/v1/relations/process-gp', {
              method: 'POST',
              body: {
                career_id: career.id,
                event_id: liveEvent.id,
                results_payload: {
                  raceResults: raceResultsPayload,
                  incidentsHistory: incidentsPayload,
                },
              },
            })
            .catch(() => {
              /* relação é consequência: nunca derruba a oficialização */
            })
        }
      } catch {
        /* nunca bloqueia o fechamento */
      }

      // REL-01: REPERCUSSÃO NARRATIVA (T22).
      //
      // Escreve em `paddock_news` — a MESMA coleção que o `news_sync.js` usa,
      // com o MESMO padrão de `source_key` único (career_id, source_key). Isso
      // resolve dois requisitos da spec de uma vez:
      //   - "não gerar notícias repetidas a cada refresh/volta/abertura"
      //     → o índice único rejeita a segunda;
      //   - "vincular cada mensagem a um evento identificável"
      //     → a chave carrega temporada, rodada e o par.
      //
      // Só publica quando há FATO: relação interna que ficou em tensão ou pior.
      // Não inventa manchete para relação neutra, nem declaração entre aspas de
      // piloto real — o texto é narrativo da simulação, como a spec exige.
      try {
        void pb
          .send('/backend/v1/relations/publish-news', {
            method: 'POST',
            body: {
              career_id: career.id,
              event_id: liveEvent.id,
              season_year: career.current_year || 0,
              round: event.round,
              // O catálogo de nomes não existe no banco: quem tem é a tela.
              team_name:
                career.teams_config_frozen?.find((tc) => tc.teamId === career.managed_team_id)
                  ?.teamName || undefined,
              driver_names: (() => {
                const mapa: Record<string, string> = {}
                try {
                  for (const d of interactiveState?.drivers || []) {
                    if (d?.driverId && d?.driverName) mapa[d.driverId] = d.driverName
                  }
                } catch {
                  /* segue vazio */
                }
                return mapa
              })(),
            },
          })
          .catch(() => {
            /* repercussão é acessória: nunca derruba a oficialização */
          })
      } catch {
        /* nunca bloqueia o fechamento */
      }

      setOfficialized(true)
      toast.success('Resultado oficializado com sucesso! Consequências esportivas gravadas.')

      // PODIO-AUTO-01 (29/12/2026) — O PÓDIO NÃO APARECIA.
      //
      // PEDIDO DO DONO: "quando finalizo a corrida principal, após oficializar o
      // resultado não está aparecendo a página do pódio".
      //
      // MEDIDO: a oficialização terminava num toast e PARAVA ALI. A tela do pódio
      // existe (OfficialResultPage) e o caminho até ela também é gravado: o pai
      // (`onOfficialize` → handleOfficializeFromLive) já faz o
      // `navigate('/temporada/resultado/<id>')`. Só que aqui, no ponto de sucesso,
      // a corrida morria na tela ao vivo com o botão já desabilitado — e, com a
      // rota faltando no build publicado, quem clicava em "Ver Resultado Oficial"
      // caía em 404 (corrigido em App.tsx, mesmo pacote).
      //
      // O que muda aqui: a corrida oficializada ENTREGA o jogador ao pódio, como
      // ele pediu. O Sprint continua na esteira (o pai cuida do avanço para Q1),
      // por isso só o GP principal navega daqui.
      setOfficialized(true)
      toast.success('Resultado oficializado com sucesso! Consequências esportivas gravadas.')
      if (!isSprintRace) {
        // `event.id` é o id real do season_event em produção (não o do shard):
        // é o mesmo valor que o pai usa na rota.
        window.setTimeout(() => {
          navigate(`/temporada/resultado/${event.id}`)
        }, 900)
      }
    } catch (err: unknown) {
      console.error('Erro ao oficializar corrida:', err)
      const sanitized = err instanceof Error ? err.message : 'Falha na persistência.'
      const userMsg = `Não foi possível salvar o progresso. Tente novamente. (${sanitized})`
      setTransitionErrorMessage(userMsg)
      toast.error(userMsg)
    } finally {
      setIsPersistingTransition(false)
    }
  }

  const rawWeather = interactiveState.weatherState ||
    (liveEvent.weather as unknown as typeof interactiveState.weatherState) || {
      condition: 'SECO',
      airTempC: 24,
      trackTempC: 34,
      trackWaterLevel: 0,
      trackWaterDepthMm: 0,
      dryLineFormationPct: 100,
      precipitationState: 'DRY',
      trackWaterCondition: 'SECA',
    }

  const derivedWaterLevel =
    typeof rawWeather.trackWaterLevel === 'number'
      ? rawWeather.trackWaterLevel
      : typeof rawWeather.trackWaterDepthMm === 'number'
        ? Math.min(1.0, rawWeather.trackWaterDepthMm / 5.0)
        : 0

  const weather = {
    ...rawWeather,
    trackWaterLevel: derivedWaterLevel,
    trackWaterCondition: mapWaterLevelToCondition(derivedWaterLevel),
  }

  // PISTA-VIVA-01 (28/12/2026) — A PISTA NA TELA.
  //
  // O dono pediu a variação de "emborrachamento, sujeira e resíduos de forma
  // dinâmica". O motor calcula a superfície a cada volta e a guarda no estado da
  // sessão (`trackSurface`); aqui ela é lida para o jogador VER o efeito:
  // de pista verde/suja nas primeiras voltas até emborrachada com resíduo alto
  // no fim. Sem esta linha, o modelo existiria só nos números.
  const pistaDaVolta = (
    interactiveState as unknown as {
      trackSurface?: {
        rubberIn: number
        dirt: number
        marbles: number
        paceDeltaS: number
        label: string
      }
    }
  ).trackSurface

  return (
    <div className="min-h-[calc(100vh-4rem)] bg-background text-foreground relative">
      <SessionSaveOverlay isSaving={isPersistingTransition} message="Salvando progresso..." />

      {transitionErrorMessage && (
        <div className="max-w-7xl mx-auto my-2 px-4">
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
        </div>
      )}

      {/* Cabeçalho da corrida.
          RACE-MOBILE-STACK-01 (27/12/2026) — MEDIDO no Chromium a 390×844:
          este cabeçalho tinha `sticky top-0` e 148 px de altura, e o dock do
          celular `sticky top-[57px]`. Resultado: o dock (que começa em 57 px)
          caía 91 px DENTRO do cabeçalho, e o cabeçalho ainda cobria parte da
          classificação. Era a sobreposição que o dono viu no vídeo.

          A correção: no celular este cabeçalho NÃO fica sticky (ele rola para
          fora depois do primeiro gesto, o que é o comportamento esperado numa
          tela pequena). No desktop ele continua sticky como sempre foi. O dock
          do celular passa a ancorar logo abaixo da navbar fixa (64 px), sem
          nada embaixo dele. */}
      <div className="border-b border-border/40 bg-black/40 backdrop-blur lg:sticky lg:top-0 z-20">
        <div className="mx-auto max-w-[1700px] px-4 py-3 flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link to="/temporada">
              <Button variant="ghost" size="sm" className="gap-1">
                <ChevronLeft className="w-4 h-4" /> Temporada
              </Button>
            </Link>
            <div>
              <span
                className={`text-[10px] font-mono uppercase font-bold tracking-wider ${isSprintRace ? 'text-cyan-400' : 'text-primary'}`}
              >
                {isSprintRace
                  ? `SPRINT #${String(liveEvent.round).padStart(2, '0')} · ${circuitObj.pais} · CORRIDA SPRINT 100 KM`
                  : `GP #${String(liveEvent.round).padStart(2, '0')} · ${circuitObj.pais} · RACE-LIVE INTERATIVO`}
              </span>
              <h1 className="text-xl font-extrabold tracking-tight leading-tight flex items-center gap-2">
                {circuitObj.nome}
                {isSprintRace && (
                  <Badge className="bg-cyan-500 text-slate-950 font-black text-[10px] uppercase tracking-wider">
                    Sprint Race
                  </Badge>
                )}
              </h1>
            </div>
          </div>
          <div className="flex items-center gap-2 font-mono text-xs">
            <Badge
              variant="outline"
              className={
                isSprintRace
                  ? 'border-cyan-500/40 bg-cyan-500/10 text-cyan-300 font-bold'
                  : 'border-primary/40 bg-primary/10 text-primary font-bold'
              }
            >
              Volta {Math.min(Math.ceil(visualLapProgress), totalLaps)}/{totalLaps}
            </Badge>
            <Badge variant="outline" className="border-border/50">
              {formatRaceLapTime(circuitObj.tempoVoltaRefS || 80)} ref
            </Badge>

            {/* APEX-UX-RACE-01 · A: estado da sessão, bandeira, pista e clima
                no cabeçalho operacional. Tudo derivado do estado real da
                simulação — nenhum indicador é pintado sem lastro nos dados. */}
            <Badge
              variant="outline"
              className={`font-bold ${
                isFinished
                  ? 'border-slate-500/50 bg-slate-500/10 text-slate-300'
                  : playing
                    ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-300'
                    : 'border-amber-500/50 bg-amber-500/10 text-amber-300'
              }`}
            >
              {isFinished ? 'ENCERRADA' : playing ? 'CORRIDA AO VIVO' : 'PAUSADA'}
            </Badge>

            {(() => {
              const neutral = interactiveState.activeNeutralization
              const temAmarela = interactiveState.activeYellowFlags.length > 0
              const tipo = neutral && neutral.type !== 'NONE' ? neutral.type : null
              const bandeira = isFinished
                ? { texto: 'BANDEIRADA', cor: 'border-slate-400/60 bg-slate-400/15 text-slate-200' }
                : tipo === 'RED_FLAG'
                  ? {
                      texto: 'BANDEIRA VERMELHA',
                      cor: 'border-red-500/70 bg-red-600/25 text-red-200',
                    }
                  : tipo === 'SAFETY_CAR'
                    ? {
                        texto: 'SAFETY CAR',
                        cor: 'border-orange-500/70 bg-orange-500/20 text-orange-200',
                      }
                    : tipo === 'VSC'
                      ? { texto: 'VSC', cor: 'border-amber-400/70 bg-amber-400/20 text-amber-200' }
                      : temAmarela
                        ? {
                            texto: 'BANDEIRA AMARELA',
                            cor: 'border-yellow-400/70 bg-yellow-400/20 text-yellow-200',
                          }
                        : {
                            texto: 'BANDEIRA VERDE',
                            cor: 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300',
                          }
              return (
                <Badge variant="outline" className={`font-bold ${bandeira.cor}`}>
                  <Flag className="w-3 h-3 mr-1" /> {bandeira.texto}
                </Badge>
              )
            })()}

            <span className="text-[10px] text-muted-foreground hidden sm:inline">
              Pista <strong className="text-foreground">{weather.trackTempC}°C</strong> · Ar{' '}
              <strong className="text-foreground">{weather.airTempC}°C</strong> ·{' '}
              {weather.trackWaterCondition === 'MUITO_MOLHADA' || weather.trackWaterLevel >= 0.7
                ? 'Muito molhada'
                : weather.trackWaterCondition === 'MOLHADA' || weather.trackWaterLevel >= 0.45
                  ? 'Molhada'
                  : weather.trackWaterCondition === 'MOLHADA_LEVE' || weather.trackWaterLevel >= 0.2
                    ? 'Molhada leve'
                    : weather.trackWaterCondition === 'UMIDA' || weather.trackWaterLevel >= 0.05
                      ? 'Úmida'
                      : 'Seca'}
            </span>

            {/* PISTA-VIVA-01: o estado da superfície, ao lado do clima. É a linha
                que responde "e a pista como está?" durante a corrida. */}
            {pistaDaVolta && (
              <span className="text-[10px] text-muted-foreground hidden md:inline">
                · <strong className="text-foreground">{pistaDaVolta.label}</strong>
                <span className="font-mono ml-1.5">
                  borracha {Math.round(pistaDaVolta.rubberIn * 100)}% · sujeira{' '}
                  {Math.round(pistaDaVolta.dirt * 100)}% · resíduo{' '}
                  {Math.round(pistaDaVolta.marbles * 100)}%
                  {pistaDaVolta.paceDeltaS !== 0 && (
                    <span
                      className={
                        pistaDaVolta.paceDeltaS < 0 ? 'text-emerald-400' : 'text-amber-400'
                      }
                    >
                      {' '}
                      ({pistaDaVolta.paceDeltaS > 0 ? '+' : ''}
                      {pistaDaVolta.paceDeltaS.toFixed(2)}s)
                    </span>
                  )}
                </span>
              </span>
            )}
          </div>
        </div>
      </div>

      {/* ------------------------------------------------------------------
          RACE-MOBILE-DOCK-01 (27/12/2026) — BARRA FIXA DO CELULAR.

          PEDIDO DO DONO: "durante a corrida, quando visto pelo celular, não quero
          sobreposições, fixa os itens e eu rolo a tela, deixando sempre visível:
          volta x de y, posição piloto 1 e 2, play 2×, 4× e pause."

          O PROBLEMA MEDIDO: no celular a página empilha as três colunas; os
          controles de Play/velocidade ficavam no MEIO do conteúdo, uns dois mil
          pixels abaixo do topo, e o cabeçalho rolava para fora junto com a volta.
          Para pausar era preciso rolar muito; para saber a posição, rolar de
          volta. Nada era fixo.

          A SOLUÇÃO: uma barra única, sticky logo abaixo do cabeçalho, que aparece
          SÓ no celular (lg:hidden) e carrega as quatro informações pedidas, na
          ordem em que ele pediu. O painel original de controles continua existindo
          e é o que aparece no desktop (por isso ele ganhou `hidden lg:block`).

          SEM SOBREPOSIÇÃO: a barra é sticky dentro do fluxo, não `fixed`. Ela
          ocupa a própria altura no layout, então nenhum conteúdo fica embaixo
          dela — que é exatamente a queixa de "sobreposições".
          ------------------------------------------------------------------ */}
      <div className="lg:hidden sticky top-[56px] z-30 border-b border-border/50 bg-black/85 backdrop-blur-md">
        <div className="px-3 py-2 flex flex-col gap-2 font-mono">
          {/* Linha 1: VOLTA + os dois pilotos */}
          <div className="flex items-center gap-2 justify-between">
            <span
              className={`shrink-0 text-[11px] font-black uppercase tracking-wider px-2 py-1 rounded border ${
                isSprintRace
                  ? 'border-cyan-500/40 bg-cyan-500/10 text-cyan-300'
                  : 'border-primary/40 bg-primary/10 text-primary'
              }`}
            >
              V{Math.min(Math.ceil(visualLapProgress), totalLaps)}/{totalLaps}
            </span>
            <div className="flex items-center gap-1.5 min-w-0">
              {[playerD1Id, playerD2Id].map((dId, idx) => {
                if (!dId) return null
                const drvRuntime = interactiveState.drivers.find((x) => x.driverId === dId)
                const drvMeta = idx === 0 ? playerD1 : playerD2
                const apelido =
                  drvRuntime?.driverShort || drvMeta?.nome?.split(' ').slice(-1)[0] || `C${idx + 1}`
                const pos = drvRuntime?.currentPosition
                const vivo = drvRuntime?.status === 'FINISHED' || drvRuntime?.status === undefined
                return (
                  <button
                    key={dId}
                    onClick={() => setSelectedDriverId(dId)}
                    className={`flex items-center gap-1 px-1.5 py-1 rounded border text-[11px] font-bold transition-colors ${
                      selectedDriverId === dId
                        ? 'border-primary bg-primary/15 text-primary'
                        : 'border-border/50 bg-black/40 text-foreground/90'
                    } ${vivo ? '' : 'opacity-50 line-through'}`}
                    title={drvMeta?.nome || apelido}
                  >
                    <span className="truncate max-w-[52px]">{apelido}</span>
                    <span className="text-[10px] text-muted-foreground">
                      {vivo ? `${pos ?? '—'}º` : 'DNF'}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>

          {/* Linha 2: PLAY 2x 4x PAUSE */}
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => {
                if (tyrePlanBlockReason) {
                  toast.error(
                    'O jogo de pneus selecionado para a largada não está mais disponível. Revise a estratégia antes de iniciar a corrida.',
                  )
                  buildAndOpenStrategy()
                  return
                }
                if (!strategyConfirmed && interactiveState.currentSimulatedLap === 0) {
                  const plan = raceStrategyService.loadPersistedStrategyPlan(
                    liveEvent,
                    isSprintRace,
                  )
                  toast.error(
                    !plan
                      ? isSprintRace
                        ? 'Confirme a estratégia dos dois pilotos antes de iniciar a Sprint.'
                        : 'Confirme a estratégia dos dois pilotos antes de iniciar o GP.'
                      : 'O jogo de pneus selecionado não está mais disponível. Escolha outro jogo antes de iniciar.',
                  )
                  buildAndOpenStrategy()
                  return
                }
                setPlaying((p) => !p)
              }}
              disabled={
                Boolean(tyrePlanBlockReason) ||
                (!strategyConfirmed && interactiveState.currentSimulatedLap === 0) ||
                isFinished ||
                hasBlockingDecision ||
                Boolean(terminationReceipt)
              }
              className={`flex-1 flex items-center justify-center gap-1.5 h-9 rounded-lg border font-black text-xs transition-colors ${
                playing
                  ? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
                  : 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
              } ${Boolean(tyrePlanBlockReason) || isFinished || hasBlockingDecision || Boolean(terminationReceipt) ? 'opacity-40' : ''}`}
            >
              {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
              {playing ? 'PAUSE' : 'PLAY'}
            </button>
            {([2, 4] as Speed[]).map((s) => (
              <button
                key={s}
                onClick={() => setSpeed(s)}
                disabled={
                  Boolean(tyrePlanBlockReason) ||
                  (!strategyConfirmed && interactiveState.currentSimulatedLap === 0) ||
                  isFinished ||
                  hasBlockingDecision ||
                  Boolean(terminationReceipt)
                }
                className={`h-9 w-12 rounded-lg border text-xs font-black transition-colors ${
                  speed === s
                    ? isSprintRace
                      ? 'border-cyan-500 bg-cyan-600 text-white'
                      : 'border-primary bg-primary text-primary-foreground'
                    : 'border-border/50 bg-black/40 text-muted-foreground'
                } ${Boolean(tyrePlanBlockReason) || isFinished || hasBlockingDecision || Boolean(terminationReceipt) ? 'opacity-40' : ''}`}
              >
                {s}×
              </button>
            ))}
            {/* Linha 3 (RACE-MOBILE-ACTIONS-01, 27/12/2026): FIM e OFICIALIZAR.

              DEFEITO MEDIDO no Chromium a 390×844: o painel de controles que tem
              PLAY/FIM/Oficializar carrega a classe `hidden lg:block` — ele NÃO
              EXISTE no celular (largura 0, medido). O dock mobile novo só tinha
              PLAY/2×/4×, então no celular era literalmente IMPOSSÍVEL avançar
              até o fim ou oficializar o GP: os botões estavam fora da tela, não
              desabilitados. Foi isso que o dono viu no vídeo — "não tem botão".

              Aqui os dois entram na barra, com as MESMAS travas do desktop e o
              motivo escrito quando estão inativos, para não voltar a parecer
              que o botão não existe. */}
            <button
              type="button"
              onClick={() => setConfirmFinishOpen(true)}
              disabled={
                Boolean(tyrePlanBlockReason) ||
                !strategyConfirmed ||
                isFinished ||
                hasBlockingDecision ||
                Boolean(terminationReceipt)
              }
              title={
                tyrePlanBlockReason
                  ? 'O jogo de pneus da largada não está mais disponível. Revise a estratégia.'
                  : terminationReceipt
                    ? 'Corrida encerrada definitivamente'
                    : !strategyConfirmed
                      ? 'Confirme a estratégia dos dois pilotos antes de iniciar'
                      : isFinished
                        ? 'A corrida já terminou'
                        : hasBlockingDecision
                          ? 'Resolva a decisão pendente do piloto primeiro'
                          : 'Avança a simulação até a volta final'
              }
              className={`h-9 shrink-0 px-2 rounded-lg border text-[11px] font-black transition-colors ${
                Boolean(tyrePlanBlockReason) ||
                !strategyConfirmed ||
                isFinished ||
                hasBlockingDecision ||
                Boolean(terminationReceipt)
                  ? 'border-border/40 bg-black/30 text-muted-foreground/50'
                  : 'border-amber-500/60 bg-amber-500/10 text-amber-300'
              }`}
            >
              FIM
            </button>
            <button
              type="button"
              onClick={handleManualOfficialize}
              disabled={
                !isFinished ||
                officialized ||
                officializing ||
                isPersistingTransition ||
                Boolean(terminationReceipt) ||
                (interactiveState.currentSimulatedLap <= 0 && !interactiveState.isFinished) ||
                (isSprintRace
                  ? interactiveState.isSprintRace === false
                  : interactiveState.isSprintRace === true)
              }
              title={
                !isFinished
                  ? 'Só é possível oficializar depois da bandeirada — use FIM para chegar lá'
                  : officialized || terminationReceipt
                    ? 'Já oficializado nesta sessão'
                    : 'Fecha a prova e credita os pontos na classificação'
              }
              className={`h-9 shrink-0 px-2 rounded-lg border text-[11px] font-black transition-colors ${
                officialized || terminationReceipt
                  ? 'border-slate-500/50 bg-slate-500/10 text-slate-300'
                  : isFinished
                    ? 'border-emerald-500/70 bg-emerald-500/15 text-emerald-300'
                    : 'border-border/40 bg-black/30 text-muted-foreground/50'
              }`}
            >
              {officializing || isPersistingTransition
                ? 'Oficializando…'
                : officialized || terminationReceipt
                  ? isSprintRace
                    ? 'Sprint Oficial.'
                    : 'GP Oficializado'
                  : isSprintRace
                    ? 'Oficializar Sprint'
                    : 'Oficializar GP'}
            </button>
          </div>
        </div>
      </div>

      {/* Layout de 3 colunas canônico */}
      <div className="max-w-[1700px] mx-auto px-4 py-4 grid grid-cols-1 lg:grid-cols-[380px_minmax(0,1fr)_440px] gap-4 items-start">
        {/* ==== COLUNA ESQUERDA: Classificação Completa ==== */}
        <div className="order-2 lg:order-none rounded-2xl border border-border/50 bg-card/40 backdrop-blur overflow-hidden flex flex-col lg:h-[calc(100vh-8.5rem)] lg:sticky lg:top-16 shadow-lg">
          <div className="px-4 py-3 border-b border-border/40 flex items-center justify-between shrink-0 bg-black/20">
            <h3 className="font-bold text-sm flex items-center gap-2">
              <Trophy className="w-4 h-4 text-amber-400" /> Classificação ao Vivo
            </h3>
            <span className="font-mono text-[10px] text-muted-foreground">
              {totalCarrosNaClassificacao} carros · V
              {Math.min(Math.ceil(visualLapProgress), totalLaps)}/{totalLaps}
            </span>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-border/20 pr-1">
            {liveOrder.map(({ car, drv, runtime, posDiff }) => {
              const isPlayer = runtime.isPlayerTeam
              return (
                <button
                  key={car.driverId}
                  onClick={() => setSelectedDriverId(car.driverId)}
                  className={`w-full text-left px-3 py-2 flex items-center gap-2 text-xs font-mono transition-colors ${
                    isPlayer
                      ? 'bg-primary/15 border-l-4 border-primary font-bold'
                      : 'hover:bg-card/70'
                  }`}
                >
                  <span
                    className={`w-6 text-center font-black ${
                      car.position === 1 ? 'text-amber-400' : 'text-muted-foreground'
                    }`}
                  >
                    {car.position}º
                  </span>

                  <span className="w-4 text-[11px] text-center shrink-0">
                    {posDiff > 0 ? (
                      <span
                        className="text-emerald-400 font-extrabold"
                        title={`Ganhou ${posDiff} pos`}
                      >
                        ▲
                      </span>
                    ) : posDiff < 0 ? (
                      <span
                        className="text-red-400 font-extrabold"
                        title={`Perdeu ${Math.abs(posDiff)} pos`}
                      >
                        ▼
                      </span>
                    ) : (
                      <span className="text-muted-foreground/40 font-mono">—</span>
                    )}
                  </span>

                  <span
                    className="w-1.5 h-7 rounded-full shrink-0"
                    style={{ backgroundColor: runtime.teamColor }}
                    title={runtime.teamName}
                  />

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1">
                      <span className="text-muted-foreground font-semibold">
                        {runtime.driverShort}
                      </span>
                      <span
                        className={`truncate text-xs ${isPlayer ? 'text-primary font-bold' : ''}`}
                      >
                        {drv.nome}
                      </span>
                      {isPlayer && <span className="text-[10px] text-primary">★</span>}
                    </div>
                    <span className="text-[10px] text-muted-foreground block truncate">
                      {runtime.teamName}
                    </span>
                  </div>

                  <span
                    className={`text-[10px] font-bold px-1.5 py-0.5 rounded border shrink-0 flex items-center gap-1 ${TYRE_COLORS[car.compound]}`}
                  >
                    {TYRE_COMPOUND_IMAGES[car.compound as TyreCompoundExtended] && (
                      <img
                        src={TYRE_COMPOUND_IMAGES[car.compound as TyreCompoundExtended]}
                        alt={car.compound}
                        className="w-3.5 h-3.5 rounded-full object-cover border border-white/20"
                      />
                    )}
                    {compoundShort(car.compound)}
                  </span>

                  <div className="text-right shrink-0 w-16">
                    <div className="text-[11px] font-bold">
                      {car.status === 'PIT' ? (
                        <span className="text-blue-400">PIT</span>
                      ) : car.status === 'DNF' ? (
                        <span className="text-red-400">DNF</span>
                      ) : (
                        formatRaceGap(car.gapToLeaderS)
                      )}
                    </div>
                    <span className="text-[9px] text-muted-foreground block">
                      {Math.round(car.tyreWearPct)}% dsg
                    </span>
                  </div>

                  {/* APEX-UX-RACE-01 · B: paradas na classificação ao vivo.
                      `pitStopsDone` é do estado interativo real; BOX quando há
                      parada agendada para este carro. */}
                  <div className="text-right shrink-0 w-14" title="Paradas realizadas neste GP">
                    <span
                      className={`text-[10px] font-bold block ${
                        runtime.pendingPitStop ? 'text-blue-400 animate-pulse' : ''
                      }`}
                    >
                      {runtime.pendingPitStop
                        ? 'BOX'
                        : runtime.pitStopsDone === 1
                          ? '1 parada'
                          : `${runtime.pitStopsDone} paradas`}
                    </span>
                  </div>
                </button>
              )
            })}

            {dnfSoFar.map((d) => (
              <div
                key={d.driverId}
                className="px-3 py-2 flex items-center gap-2 text-xs font-mono bg-red-500/5 border-l-4 border-red-500/40 opacity-75"
              >
                <span className="w-6 text-center font-black text-red-400">DNF</span>
                <span className="w-4 text-center text-red-400 text-[10px]">✕</span>
                <span
                  className="w-1.5 h-7 rounded-full shrink-0"
                  style={{ backgroundColor: d.teamColor }}
                />
                <div className="flex-1 truncate">
                  <span className="text-muted-foreground mr-1">{d.driverShort}</span>
                  <span>{d.driverName}</span>
                </div>
                <span className="text-[10px] text-red-400">Volta {d.dnfLap || '?'}</span>
              </div>
            ))}
          </div>
        </div>

        {/* ==== COLUNA CENTRAL: Traçado SVG e Controles ==== */}
        <div className="order-1 lg:order-none space-y-4 min-w-0">
          <div className="rounded-2xl border border-border/50 bg-card/40 p-4 backdrop-blur relative overflow-hidden shadow-lg">
            <div className="flex items-center justify-between mb-2">
              <h3 className="font-bold text-sm flex items-center gap-2">
                <Flag className="w-4 h-4 text-primary" /> Traçado Canônico: {circuitObj.nome}
              </h3>
              <div className="flex items-center gap-2 font-mono text-[10px] text-muted-foreground">
                <span className="w-2 h-2 rounded-full inline-block bg-primary" /> Sua equipe
                <span className="w-2 h-2 rounded-full inline-block bg-emerald-400" /> Boxes
                <span className="w-2 h-2 rounded-full inline-block bg-amber-400" /> Chegada
              </div>
            </div>

            <CircuitLiveMap
              circuitObj={circuitObj}
              liveOrder={liveOrder}
              currentLap={visualLapProgress}
              totalLaps={totalLaps}
              referenceLapTimeS={circuitObj.tempoVoltaRefS || 80}
              isFinished={isFinished}
              isRedFlagFrozen={Boolean(interactiveState.activeRedFlag?.isSuspended)}
              selectedDriverId={selectedDriverId}
              onSelectDriver={(dId) => setSelectedDriverId(dId)}
              activeYellowFlags={interactiveState.activeYellowFlags}
              activeNeutralization={interactiveState.activeNeutralization}
              estadosNaPista={estadosNaPista}
            />
          </div>

          {/* BANNER DE ALERTA: ESTRATÉGIA PRÉ-LARGADA OBRIGATÓRIA (Sprint ou GP)
              RACE-PROCEDURE-02 (25/12/2026): SÓ ANTES DA LARGADA.
              Relato do dono: "veja que estou travado na volta 6, fui pra engenharia
              de pneus e nao consegui retornar a prova. nao deveria ter que ir para
              engenharia de pneus neste caso."
              A corrida já estava em andamento (volta 6/56), o `strategyConfirmed`
              deu falso — o plano do GP nunca tinha sido definido — e o banner
              mandava o jogador de volta para a Engenharia de Pneus, que é uma tela
              do fim de semana: sair dela significava abandonar a corrida em curso.
              Depois da largada não há mais "estratégia pré-largada" a confirmar;
              o que existe é corrida, e o jogador tem de poder continuar nela. */}
          {!strategyConfirmed &&
            !tyrePlanBlockReason &&
            interactiveState.currentSimulatedLap === 0 &&
            !interactiveState.isFinished && (
              <div className="rounded-2xl border border-amber-500/60 bg-amber-500/10 p-3.5 flex items-center justify-between gap-3 shadow-lg">
                <div className="flex items-center gap-2.5 min-w-0">
                  <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-amber-300">
                      Estratégia Pré-Largada Obrigatória
                    </p>
                    <p className="text-[11px] font-mono text-amber-200/80 truncate">
                      {isSprintRace
                        ? 'Confirme a estratégia dos dois pilotos antes de iniciar a Sprint.'
                        : 'Confirme a estratégia dos dois pilotos antes de iniciar o GP.'}
                    </p>
                  </div>
                </div>
                <Button
                  size="sm"
                  onClick={goToTyreEngineering}
                  className="shrink-0 bg-amber-500 hover:bg-amber-600 text-black font-bold text-xs h-8"
                >
                  Ir para a Engenharia de Pneus
                </Button>
              </div>
            )}

          {/* TYRE-START-BUG-01: BLOQUEIO EXPLÍCITO DE JOGO FÍSICO DE LARGADA */}
          {tyrePlanBlockReason && (
            <div
              data-testid="tyre-plan-block-banner"
              className="rounded-2xl border-2 border-red-500/80 bg-red-950/70 p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-xl backdrop-blur animate-in fade-in duration-200"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="p-2 rounded-xl bg-red-500/20 text-red-400 shrink-0 border border-red-500/40">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div className="min-w-0 space-y-0.5">
                  <p className="text-xs font-extrabold uppercase tracking-wide text-red-300">
                    Bloqueio de Largada · Pneus Indisponíveis
                  </p>
                  <p className="text-xs font-medium text-red-100/90 leading-snug">
                    O jogo de pneus selecionado para a largada não está mais disponível. Revise a
                    estratégia antes de iniciar a corrida.
                  </p>
                </div>
              </div>
              <Button
                size="sm"
                onClick={goToTyreEngineering}
                className="shrink-0 bg-red-500 hover:bg-red-600 text-white font-bold text-xs h-8 shadow-md"
              >
                Ir para a Engenharia de Pneus
              </Button>
            </div>
          )}

          {/* RACE-PROCEDURE-01 (25/12/2026) — PROCEDIMENTO DE LARGADA.
              O semáforo, a volta de apresentação e a escolha dos boxes só fazem
              sentido ANTES da primeira volta. Depois disso, some: reaparecer numa
              corrida em andamento confundiria e poderia reexecutar a largada. */}
          {interactiveState.currentSimulatedLap === 0 && !interactiveState.isFinished && (
            <StartLightsPanel
              seed={String(interactiveState.seed || liveEvent.id)}
              qualifyingPosition={
                interactiveState.drivers.find((d) => d.isPlayerTeam && d.carIndex === 1)
                  ?.startGridPos || 1
              }
              driverShort={
                interactiveState.drivers.find((d) => d.isPlayerTeam && d.carIndex === 1)
                  ?.driverShort || 'PIL'
              }
              formation={startFormation}
              pitLaneCount={startFormation.pitted ? 1 : 0}
              gridSize={interactiveState.drivers.length || 22}
              onLightsOut={() => {
                setStartFormation((f) => ({ ...f, formationLapStarted: true }))
                setPlaying(true)
              }}
              onPitForSetup={(action) => {
                const piloto = interactiveState.drivers.find(
                  (d) => d.isPlayerTeam && d.carIndex === 1,
                )
                setStartFormation((f) => ({ ...f, pitted: true, action }))
                toast.success(
                  `Boxes: ${action === 'FRONT_WING' ? 'asa ajustada' : action === 'TYRES' ? 'pneus trocados' : 'dano reparado'}. ` +
                    `${piloto?.driverShort || 'Seu carro'} larga por último, do pit lane.`,
                )
              }}
              onStartFormationLap={() =>
                setStartFormation((f) => ({ ...f, formationLapStarted: true }))
              }
            />
          )}

          {/* CONTROLES PLAY | PAUSE | VELOCIDADE | FIM */}
          <div className="hidden lg:block rounded-2xl border border-border/50 bg-card/40 p-3.5 backdrop-blur shadow-md">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant={playing ? 'secondary' : 'default'}
                  onClick={() => {
                    if (tyrePlanBlockReason) {
                      toast.error(
                        'O jogo de pneus selecionado para a largada não está mais disponível. Revise a estratégia antes de iniciar a corrida.',
                      )
                      buildAndOpenStrategy()
                      return
                    }
                    if (!strategyConfirmed) {
                      const plan = raceStrategyService.loadPersistedStrategyPlan(
                        liveEvent,
                        isSprintRace,
                      )
                      let errorMsg = isSprintRace
                        ? 'Confirme a estratégia dos dois pilotos antes de iniciar a Sprint.'
                        : 'Confirme a estratégia dos dois pilotos antes de iniciar o GP.'
                      if (plan) {
                        const physVal = raceStrategyService.validateStrategyPhysicalSelection(plan)
                        if (!physVal.valid && physVal.message) {
                          errorMsg = physVal.message
                        } else {
                          errorMsg =
                            'O jogo de pneus selecionado não está mais disponível. Escolha outro jogo antes de iniciar.'
                        }
                      }
                      toast.error(errorMsg)
                      // STRATEGY-STUCK-LOADING-01 (25/12/2026) — O PAINEL ABRIA VAZIO.
                      //
                      // DEFEITO MEDIDO (print do dono): o diálogo mostrava para
                      // sempre "Carregando previsão estratégica dos pilotos...".
                      //
                      // CAUSA: aqui só se abria o diálogo (`setStrategyDialogOpen`),
                      // sem montar `strategyPreview`/`strategyDraft`. O corpo do
                      // diálogo só renderiza o editor quando
                      // `strategyDriver1 && strategyDriver2 && strategyPreview` são
                      // verdadeiros — e `strategyDriver1/2` derivam JUSTAMENTE de
                      // `strategyDraft`. Sem ninguém semear a prévia, as três
                      // condições ficavam falsas e caía no texto de carregamento.
                      // Como o `buildAndOpenStrategy` é quem monta a prévia, a
                      // saída é chamar a função de verdade em vez de abrir a caixa.
                      buildAndOpenStrategy()
                      return
                    }
                    setPlaying((p) => !p)
                  }}
                  disabled={
                    Boolean(tyrePlanBlockReason) ||
                    // RACE-PROCEDURE-02 (25/12/2026): o plano pré-largada só pode
                    // barrar antes da largada. Com a corrida em andamento, exigi-lo
                    // travava o jogador dentro da prova (relato da volta 6) — e
                    // levar a exigência a sério empurrava para a Engenharia de
                    // Pneus, que abandonava a corrida em curso.
                    (!strategyConfirmed && interactiveState.currentSimulatedLap === 0) ||
                    isFinished ||
                    hasBlockingDecision ||
                    Boolean(terminationReceipt)
                  }
                  className="font-bold gap-1.5 min-w-[96px]"
                >
                  {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                  {playing ? 'Pausar' : 'Play'}
                </Button>
                <div className="flex items-center rounded-lg border border-border/50 overflow-hidden bg-black/30">
                  {([1, 2, 4] as Speed[]).map((s) => (
                    <button
                      key={s}
                      onClick={() => setSpeed(s)}
                      disabled={
                        Boolean(tyrePlanBlockReason) ||
                        // RACE-PROCEDURE-02: mesmo critério do Play — o plano
                        // pré-largada só barra antes da largada.
                        (!strategyConfirmed && interactiveState.currentSimulatedLap === 0) ||
                        isFinished ||
                        hasBlockingDecision ||
                        Boolean(terminationReceipt)
                      }
                      title={
                        tyrePlanBlockReason
                          ? 'O jogo de pneus selecionado para a largada não está mais disponível. Revise a estratégia antes de iniciar a corrida.'
                          : terminationReceipt
                            ? 'Corrida encerrada definitivamente'
                            : !strategyConfirmed
                              ? isSprintRace
                                ? 'Confirme a estratégia dos dois pilotos antes de iniciar a Sprint'
                                : 'Confirme a estratégia dos dois pilotos antes de iniciar o GP'
                              : undefined
                      }
                      className={`px-3 py-1.5 text-xs font-mono font-bold transition-colors ${
                        speed === s
                          ? isSprintRace
                            ? 'bg-cyan-600 text-white'
                            : 'bg-primary text-primary-foreground'
                          : 'bg-transparent text-muted-foreground hover:text-foreground'
                      } ${Boolean(tyrePlanBlockReason) || !strategyConfirmed || isFinished || hasBlockingDecision || Boolean(terminationReceipt) ? 'opacity-50 cursor-not-allowed' : ''}`}
                    >
                      {s}x
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={
                    Boolean(tyrePlanBlockReason) ||
                    !strategyConfirmed ||
                    isFinished ||
                    hasBlockingDecision ||
                    Boolean(terminationReceipt)
                  }
                  onClick={() => setConfirmFinishOpen(true)}
                  className="font-bold gap-1.5 border-amber-500/50 text-amber-400 hover:bg-amber-500/10"
                  title={
                    tyrePlanBlockReason
                      ? 'O jogo de pneus selecionado para a largada não está mais disponível. Revise a estratégia antes de iniciar a corrida.'
                      : terminationReceipt
                        ? 'Corrida encerrada definitivamente'
                        : !strategyConfirmed
                          ? isSprintRace
                            ? 'Confirme a estratégia dos dois pilotos antes de iniciar a Sprint'
                            : 'Confirme a estratégia dos dois pilotos antes de iniciar o GP'
                          : 'Avança a simulação determinística até a volta final'
                  }
                >
                  <SkipForward className="w-4 h-4" /> FIM
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={
                    !isFinished ||
                    officialized ||
                    officializing ||
                    isPersistingTransition ||
                    Boolean(terminationReceipt) ||
                    // BUG-RACE-SESSION-CONTAMINATION-01: Prova real obrigatória
                    (interactiveState.currentSimulatedLap <= 0 && !interactiveState.isFinished) ||
                    (isSprintRace
                      ? interactiveState.isSprintRace === false
                      : interactiveState.isSprintRace === true)
                  }
                  onClick={handleManualOfficialize}
                  className="font-bold gap-1.5 border-emerald-500/50 text-emerald-400 hover:bg-emerald-500/10"
                >
                  <Flag className="w-4 h-4" />{' '}
                  {officializing || isPersistingTransition
                    ? 'Oficializando...'
                    : terminationReceipt || officialized
                      ? isSprintRace
                        ? 'Sprint Oficializada'
                        : 'GP Oficializado'
                      : isSprintRace
                        ? 'Oficializar Sprint'
                        : 'Oficializar GP'}
                </Button>{' '}
              </div>
            </div>

            <div className="mt-2.5 pt-2 border-t border-border/30 flex items-center justify-between text-[11px] font-mono text-muted-foreground">
              <span>Velocidade 1x = 20s reais por volta · 2x = 10s · 4x = 5s</span>
              <span>
                Tempo decorrido:{' '}
                <strong className="text-foreground">{formatRaceLapTime(elapsedS)}</strong>
              </span>
            </div>
          </div>

          {/* RACE-STRATEGY-01 ETAPA 4: aviso de decisão pendente */}
          {hasBlockingDecision && activeDecision && (
            <button
              type="button"
              onClick={() => {
                dismissedDecisionsRef.current.delete(activeDecision.id)
                setActiveDecisionId(activeDecision.id)
              }}
              className="w-full rounded-2xl border border-amber-500/50 bg-amber-500/10 p-3 flex items-center gap-3 text-left hover:bg-amber-500/20 transition-colors"
            >
              <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold text-amber-300">
                  DECISÃO PENDENTE · {activeDecision.title}
                </p>
                <p className="text-[11px] font-mono text-muted-foreground truncate">
                  {activeDecision.description}
                </p>
              </div>
              <span className="text-[10px] font-mono font-bold text-amber-300 shrink-0">
                ABRIR PAINEL
              </span>
            </button>
          )}

          {/* TELEMETRIA E CONDIÇÕES */}
          <div className="rounded-2xl border border-border/50 bg-card/40 p-4 backdrop-blur space-y-3 shadow-md">
            <h3 className="font-bold text-sm flex items-center gap-2">
              <Gauge className="w-4 h-4 text-primary" /> Condições da Pista & Telemetria
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 font-mono text-xs">
              <div className="rounded-lg bg-black/40 border border-border/30 p-2 text-center">
                <CloudRain className="w-3.5 h-3.5 mx-auto text-blue-300 mb-1" />
                <span className="text-[9px] text-muted-foreground block uppercase">
                  Precipitação
                </span>
                <span className="text-[11px] font-bold">
                  {weather.precipitationState === 'HEAVY_RAIN' ||
                  weather.condition === 'CHUVA_FORTE'
                    ? 'Chuva forte'
                    : weather.precipitationState === 'MODERATE_RAIN' ||
                        weather.condition === 'CHUVA_MODERADA'
                      ? 'Chuva moderada'
                      : weather.precipitationState === 'LIGHT_RAIN' ||
                          weather.condition === 'CHUVA_LEVE'
                        ? 'Chuva fraca'
                        : weather.precipitationState === 'DRIZZLE'
                          ? 'Garoa'
                          : 'Seco'}
                </span>
              </div>
              <div className="rounded-lg bg-black/40 border border-border/30 p-2 text-center">
                <Droplets className="w-3.5 h-3.5 mx-auto text-cyan-300 mb-1" />
                <span className="text-[9px] text-muted-foreground block uppercase">
                  Condição Pista
                </span>
                <span className="text-[11px] font-bold">
                  {weather.trackWaterCondition === 'MUITO_MOLHADA' ||
                  (weather.trackWaterLevel !== undefined && weather.trackWaterLevel >= 0.7)
                    ? 'Muito molhada'
                    : weather.trackWaterCondition === 'MOLHADA' ||
                        (weather.trackWaterLevel !== undefined && weather.trackWaterLevel >= 0.45)
                      ? 'Molhada'
                      : weather.trackWaterCondition === 'MOLHADA_LEVE' ||
                          (weather.trackWaterLevel !== undefined && weather.trackWaterLevel >= 0.2)
                        ? 'Molhada leve'
                        : weather.trackWaterCondition === 'UMIDA' ||
                            (weather.trackWaterLevel !== undefined &&
                              weather.trackWaterLevel >= 0.05)
                          ? 'Úmida'
                          : 'Seca'}
                </span>
              </div>
              <div className="rounded-lg bg-black/40 border border-border/30 p-2 text-center">
                <Thermometer className="w-3.5 h-3.5 mx-auto text-orange-300 mb-1" />
                <span className="text-[9px] text-muted-foreground block uppercase">Ar / Pista</span>
                <span className="text-[11px] font-bold">
                  {weather.airTempC}° / {weather.trackTempC}°C
                </span>
              </div>
              <div className="rounded-lg bg-black/40 border border-border/30 p-2 text-center">
                <Gauge className="w-3.5 h-3.5 mx-auto text-primary mb-1" />
                <span className="text-[9px] text-muted-foreground block uppercase">
                  Água / Linha Seca
                </span>
                <span className="text-[11px] font-bold text-cyan-200">
                  {weather.trackWaterDepthMm.toFixed(1)}mm · {weather.dryLineFormationPct}%
                </span>
              </div>
              <div className="rounded-lg bg-black/40 border border-border/30 p-2 text-center col-span-2 sm:col-span-1">
                <Trophy className="w-3.5 h-3.5 mx-auto text-amber-300 mb-1" />
                <span className="text-[9px] text-muted-foreground block uppercase">
                  Melhor Volta
                </span>
                <span className="text-[11px] font-bold text-purple-300">
                  {interactiveState.fastestLap.driverId
                    ? formatRaceLapTime(interactiveState.fastestLap.timeS)
                    : '—'}
                </span>
              </div>
            </div>

            {/* RACE-CONTROL-01C2C3B2A1: Comunicado Oficial da Direção de Prova quando a corrida foi definitivamente encerrada sob Bandeira Vermelha */}
            {terminationReceipt && (
              <div className="rounded-xl border-2 border-red-600 bg-red-950/90 text-white font-mono p-4 space-y-3 shadow-xl">
                <div className="space-y-1 border-b border-red-500/40 pb-2.5">
                  <div className="flex items-center gap-2 text-red-400 font-black tracking-wide text-xs uppercase">
                    <Flag className="w-4 h-4 fill-red-500 text-red-500 shrink-0" />
                    <span>BANDEIRA VERMELHA — CORRIDA ENCERRADA</span>
                  </div>
                  <h4 className="text-sm font-extrabold uppercase tracking-wider text-white">
                    COMUNICADO DA DIREÇÃO DE PROVA
                  </h4>
                </div>

                <div className="text-xs space-y-2 text-red-100/90">
                  <div className="p-2.5 rounded-lg bg-black/40 border border-red-500/30 space-y-1">
                    <span className="text-[10px] uppercase text-red-300 font-bold block">
                      Motivo Oficial do Encerramento
                    </span>
                    <p className="font-semibold text-white">
                      {terminationReceipt.reason ||
                        'Condições adversas na pista inviabilizam a retomada.'}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                    <div className="p-2 rounded bg-black/30 border border-red-500/20">
                      <span className="text-[10px] text-red-300 block">
                        Volta Regulamentar (Classificação):
                      </span>
                      <strong className="text-white">
                        Volta {terminationReceipt.regulatoryReferenceLap}
                      </strong>
                    </div>
                    <div className="p-2 rounded bg-black/30 border border-red-500/20">
                      <span className="text-[10px] text-red-300 block">
                        Faixa de Pontuação Aplicada:
                      </span>
                      <strong className="text-amber-300">
                        {terminationReceipt.pointsTier === 'TIER_75_PLUS'
                          ? 'Integral (≥ 75% da distância)'
                          : terminationReceipt.pointsTier === 'TIER_50_TO_75'
                            ? '50% a < 75% da distância (Top 10 FIA)'
                            : terminationReceipt.pointsTier === 'TIER_25_TO_50'
                              ? '25% a < 50% da distância (Top 9 FIA)'
                              : terminationReceipt.pointsTier === 'UNDER_25'
                                ? 'Menos de 25% da distância (Top 5 FIA)'
                                : terminationReceipt.pointsTier === 'LESS_THAN_MIN_GREEN' ||
                                    !terminationReceipt.pointsAwarded
                                  ? 'Sem pontos concedidos (< 2 voltas em bandeira verde)'
                                  : terminationReceipt.pointsTier}
                      </strong>
                    </div>
                  </div>

                  <div className="p-2 rounded bg-red-900/30 border border-red-500/30 text-[11px] text-red-200">
                    A corrida foi encerrada e não será retomada.
                  </div>
                </div>

                <div className="pt-2 border-t border-red-500/30 flex items-center justify-between gap-2">
                  <span className="text-[10px] text-red-300 truncate">
                    {circuitObj.nome} · GP #{String(liveEvent.round).padStart(2, '0')}
                  </span>
                  <Button
                    size="sm"
                    onClick={() =>
                      navigate(
                        isSprintRace
                          ? `/temporada/resultado/${liveEvent.id}?mode=sprint`
                          : `/temporada/resultado/${liveEvent.id}`,
                      )
                    }
                    className="font-bold bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs px-3 h-8 shrink-0 gap-1.5 shadow-md"
                  >
                    <Trophy className="w-3.5 h-3.5" /> VER RESULTADO OFICIAL
                  </Button>
                </div>
              </div>
            )}

            {/* Banner de Neutralização (Bandeira Vermelha, SC / VSC) e Bandeiras Amarelas no Painel de Telemetria */}
            {!terminationReceipt &&
              interactiveState.activeNeutralization &&
              interactiveState.activeNeutralization.type !== 'NONE' && (
                <div className="space-y-2">
                  <div
                    className={`flex items-center gap-2 ${
                      interactiveState.activeNeutralization.type === 'RED_FLAG'
                        ? 'bg-red-600 border-red-700 text-white'
                        : interactiveState.activeNeutralization.type === 'SAFETY_CAR'
                          ? 'bg-orange-500 border-orange-600 text-slate-950'
                          : 'bg-amber-400 border-amber-500 text-slate-950'
                    } font-black font-mono text-xs px-3 py-2 rounded-lg border-2 shadow-md animate-pulse`}
                  >
                    <Flag
                      className={`w-4 h-4 shrink-0 ${interactiveState.activeNeutralization.type === 'RED_FLAG' ? 'fill-white text-white' : 'fill-slate-950 text-slate-950'}`}
                    />
                    <div className="min-w-0 flex-1">
                      <span className="uppercase block">
                        {interactiveState.activeNeutralization.type === 'RED_FLAG'
                          ? 'BANDEIRA VERMELHA — SESSÃO SUSPENSA'
                          : interactiveState.activeNeutralization.type === 'SAFETY_CAR'
                            ? `SAFETY CAR NA PISTA ${interactiveState.activeNeutralization.phase === 'ENDING' ? '(SC IN THIS LAP)' : ''}`
                            : `VIRTUAL SAFETY CAR (VSC) ${interactiveState.activeNeutralization.phase === 'ENDING' ? '(TERMINANDO)' : ''}`}
                      </span>
                      <span
                        className={`text-[10px] block truncate ${interactiveState.activeNeutralization.type === 'RED_FLAG' ? 'text-red-100 font-normal' : 'text-slate-800 font-medium'}`}
                      >
                        {interactiveState.activeNeutralization.reason}
                      </span>
                    </div>
                  </div>

                  {/* RACE-CONTROL-01C2C1: Painel de Decisão de Pneus sob Bandeira Vermelha */}
                  {interactiveState.activeRedFlag?.isSuspended && (
                    <div className="p-3 rounded-xl border border-red-500/50 bg-red-950/40 text-foreground font-mono space-y-3">
                      <div className="flex items-center justify-between border-b border-red-500/30 pb-2">
                        <span className="text-xs font-bold text-red-300 flex items-center gap-1.5">
                          <Wrench className="w-3.5 h-3.5" /> PNEUS NA BANDEIRA VERMELHA (Art. 57)
                        </span>
                        <span className="text-[10px] text-muted-foreground">
                          Decisão independente por carro
                        </span>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                        {[playerD1Id, playerD2Id].map((driverId, idx) => {
                          if (!driverId) return null
                          const drv = interactiveState.drivers.find((d) => d.driverId === driverId)
                          if (!drv) return null
                          const inventory = interactiveState.playerTyreInventory[driverId] || []
                          const currentPending =
                            interactiveState.activeRedFlag?.pendingTyreDecisions?.[driverId]
                          const selectedAction = currentPending?.action || 'MAINTAIN'
                          const selectedCompound =
                            currentPending?.targetCompound || drv.currentCompound
                          const availableCompounds = Array.from(
                            new Set(inventory.filter((s) => s.isAvailable).map((s) => s.compound)),
                          )

                          return (
                            <div
                              key={driverId}
                              className="p-2.5 rounded-lg border border-border/40 bg-black/40 space-y-2 text-[11px]"
                            >
                              <div className="flex items-center justify-between">
                                <span className="font-bold text-white truncate">
                                  #{idx + 1} {drv.driverShort} ({drv.driverName.split(' ')[0]})
                                </span>
                                <span className="text-[10px] text-muted-foreground">
                                  Atual: {drv.currentCompound} ({Math.round(drv.tyreWearPct)}% dsg)
                                </span>
                              </div>

                              <div className="flex items-center gap-1.5">
                                <Button
                                  size="sm"
                                  variant={selectedAction === 'MAINTAIN' ? 'default' : 'outline'}
                                  onClick={() => {
                                    const res = setPlayerRedFlagTyreDecision(
                                      interactiveState,
                                      driverId,
                                      { action: 'MAINTAIN' },
                                    )
                                    if (res.error) toast.error(res.error)
                                    else {
                                      setInteractiveState(res.state)
                                      toast.success(`${drv.driverShort}: Manter pneus atuais`)
                                    }
                                  }}
                                  className="h-6 text-[10px] flex-1 px-1 font-bold"
                                >
                                  Manter ({drv.currentCompound})
                                </Button>
                              </div>

                              <div className="space-y-1">
                                <span className="text-[9px] text-muted-foreground block uppercase">
                                  Ou trocar por jogo do estoque:
                                </span>
                                <div className="grid grid-cols-5 gap-1">
                                  {(
                                    [
                                      'SOFT',
                                      'MEDIUM',
                                      'HARD',
                                      'INTERMEDIATE',
                                      'WET',
                                    ] as TyreCompoundExtended[]
                                  ).map((comp) => {
                                    const hasAvailable =
                                      availableCompounds.includes(comp) ||
                                      comp === drv.currentCompound
                                    const isChosen =
                                      selectedAction === 'CHANGE' && selectedCompound === comp

                                    return (
                                      <button
                                        key={comp}
                                        type="button"
                                        disabled={!hasAvailable}
                                        onClick={() => {
                                          const bestSet = inventory
                                            .filter((s) => s.compound === comp && s.isAvailable)
                                            .sort((a, b) => b.lifePct - a.lifePct)[0]
                                          const res = setPlayerRedFlagTyreDecision(
                                            interactiveState,
                                            driverId,
                                            {
                                              action: 'CHANGE',
                                              targetCompound: comp,
                                              targetTyreSetId: bestSet?.id,
                                            },
                                          )
                                          if (res.error) toast.error(res.error)
                                          else {
                                            setInteractiveState(res.state)
                                            toast.success(
                                              `${drv.driverShort}: Troca para ${comp} selecionada`,
                                            )
                                          }
                                        }}
                                        className={`py-1 text-[10px] font-bold rounded border transition-colors ${
                                          isChosen
                                            ? 'bg-amber-500 text-slate-950 border-amber-400'
                                            : hasAvailable
                                              ? 'bg-black/60 text-slate-200 hover:border-slate-500 border-border/40'
                                              : 'bg-black/20 text-muted-foreground/30 border-transparent cursor-not-allowed'
                                        }`}
                                      >
                                        {compoundShort(comp)}
                                      </button>
                                    )
                                  })}
                                </div>
                              </div>

                              <div className="text-[10px] text-emerald-400 font-mono pt-1 border-t border-border/20 flex items-center justify-between">
                                <span>Decisão Confirmada:</span>
                                <span className="font-bold">
                                  {selectedAction === 'CHANGE'
                                    ? `TROCAR → ${selectedCompound}`
                                    : `MANTER (${drv.currentCompound})`}
                                </span>
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  )}

                  {/* RACE-CONTROL-01C2C2B1: REPAROS DURANTE A BANDEIRA VERMELHA */}
                  {interactiveState.activeRedFlag?.isSuspended && (
                    <div className="p-3 rounded-xl border border-amber-500/50 bg-amber-950/30 text-foreground font-mono space-y-3">
                      <div className="flex items-center justify-between border-b border-amber-500/30 pb-2">
                        <span className="text-xs font-bold text-amber-300 flex items-center gap-1.5">
                          <Wrench className="w-3.5 h-3.5" /> REPAROS DURANTE A BANDEIRA VERMELHA
                          (Art. 57.4)
                        </span>
                        <span className="text-[10px] text-muted-foreground">
                          Decisão independente · Asa Dianteira Sobressalente
                        </span>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                        {[playerD1Id, playerD2Id].map((driverId, idx) => {
                          if (!driverId) return null
                          const drv = interactiveState.drivers.find((d) => d.driverId === driverId)
                          if (!drv) return null

                          const teamKey = drv.teamId || 'TEAM_PLAYER'
                          const teamWings = interactiveState.spareWingsInventory?.[teamKey] ?? [
                            {
                              id: `wing_${teamKey}_sp1`,
                              teamId: teamKey,
                              driverId: drv.driverId,
                              serial: `FW-${teamKey}-01`,
                              conditionPct: 100,
                              isInstalled: false,
                              isAvailable: true,
                            },
                            {
                              id: `wing_${teamKey}_sp2`,
                              teamId: teamKey,
                              driverId: drv.driverId,
                              serial: `FW-${teamKey}-02`,
                              conditionPct: 100,
                              isInstalled: false,
                              isAvailable: true,
                            },
                          ]
                          const availableSpares = teamWings.filter(
                            (p) =>
                              p.isAvailable &&
                              (!p.driverId || p.driverId === driverId) &&
                              p.conditionPct >= 90,
                          )
                          const sparesCount = availableSpares.length

                          // Custo sem hardcode (lido do ruleset snapshot ou default)
                          const activeRuleset =
                            interactiveState.rulesetFrozen || getDefaultRuleset()
                          const repairCost = activeRuleset.redFlagFrontWingRepairCostUsd ?? 150_000

                          // Dano real da asa dianteira no estado da sessão (frontWingPct: 0 íntegra a 100 destruída)
                          const wingDamagePct = drv.damage?.frontWingPct ?? 0
                          const wingHealthPct = Math.max(0, 100 - wingDamagePct)
                          const hasWingDamage = wingDamagePct > 0

                          // Decisão pendente registrada para a relargada
                          const currentPendingRepair =
                            interactiveState.activeRedFlag?.pendingRepairDecisions?.[driverId]
                          const isReplacementPending =
                            currentPendingRepair?.requestedIntervention === 'FRONT_WING_REPLACEMENT'

                          // Recibo já emitido nesta bandeira vermelha
                          const existingReceipt = (
                            interactiveState.redFlagRepairReceipts || []
                          ).find(
                            (r) =>
                              r.redFlagId === interactiveState.activeRedFlag?.id &&
                              r.driverId === driverId &&
                              r.interventionType === 'FRONT_WING_REPLACEMENT',
                          )

                          // Bloqueio após início da relargada
                          const isLocked = Boolean(interactiveState.activeRedFlag?.restartExecuted)
                          const isFinishedOrActive = drv.status === 'FINISHED'
                          const canReplace =
                            !isLocked &&
                            !existingReceipt &&
                            hasWingDamage &&
                            sparesCount > 0 &&
                            isFinishedOrActive

                          // Motivo explícito de bloqueio para o usuário (nunca cinza mudo)
                          let disabledReason: string | null = null
                          if (isLocked) {
                            disabledReason = 'relargada iniciada'
                          } else if (existingReceipt) {
                            disabledReason = 'substituição já agendada'
                          } else if (!isFinishedOrActive) {
                            disabledReason = 'carro fora da prova'
                          } else if (!hasWingDamage) {
                            disabledReason = 'sem dano'
                          } else if (sparesCount <= 0) {
                            disabledReason = 'sem asa sobressalente'
                          }

                          return (
                            <div
                              key={driverId}
                              className="p-2.5 rounded-lg border border-border/40 bg-black/40 space-y-2 text-[11px]"
                            >
                              <div className="flex items-center justify-between">
                                <span className="font-bold text-white truncate">
                                  #{idx + 1} {drv.driverShort} ({drv.driverName.split(' ')[0]})
                                </span>
                                <span className="text-[10px] text-muted-foreground">
                                  Asas sobressalentes:{' '}
                                  <strong
                                    className={
                                      sparesCount > 0 ? 'text-emerald-400' : 'text-red-400'
                                    }
                                  >
                                    {sparesCount} disp.
                                  </strong>
                                </span>
                              </div>

                              {/* Dano real e Custo */}
                              <div className="p-2 rounded bg-black/60 border border-border/30 space-y-1">
                                <div className="flex items-center justify-between">
                                  <span className="text-muted-foreground">
                                    Dano da Asa Dianteira:
                                  </span>
                                  <span
                                    className={`font-bold ${
                                      wingDamagePct > 0 ? 'text-red-400' : 'text-emerald-400'
                                    }`}
                                  >
                                    {wingDamagePct > 0
                                      ? `${Math.round(wingDamagePct)}% de Dano (Saúde ${Math.round(wingHealthPct)}%)`
                                      : 'Sem dano (100% íntegra)'}
                                  </span>
                                </div>
                                <div className="flex items-center justify-between text-[10px]">
                                  <span className="text-muted-foreground">Custo Regulamentar:</span>
                                  <span className="font-bold text-amber-300">
                                    ${repairCost.toLocaleString('pt-BR')} USD
                                  </span>
                                </div>
                                {drv.damage?.needsWingReplacement ? (
                                  <div className="text-[9px] text-red-300/80">
                                    Aviso da telemetria: substituição recomendada para evitar perda
                                    de ritmo.
                                  </div>
                                ) : null}
                              </div>

                              {/* Botões de Decisão */}
                              <div className="grid grid-cols-2 gap-1.5 pt-1">
                                <Button
                                  size="sm"
                                  variant={
                                    !isReplacementPending && !existingReceipt
                                      ? 'default'
                                      : 'outline'
                                  }
                                  disabled={isLocked || !!existingReceipt}
                                  onClick={() => {
                                    const res = setPlayerRedFlagRepairDecision(
                                      interactiveState,
                                      driverId,
                                      {
                                        interventionType: 'NONE' as any,
                                        componentAffected: 'FRONT_WING',
                                      },
                                    )
                                    if (res.error) toast.error(res.error)
                                    else {
                                      setInteractiveState(res.state)
                                      toast.success(`${drv.driverShort}: Manter asa como está`)
                                    }
                                  }}
                                  className="h-7 text-[10px] font-bold px-1"
                                >
                                  MANTER COMO ESTÁ
                                </Button>

                                <Button
                                  size="sm"
                                  variant={isReplacementPending ? 'default' : 'outline'}
                                  disabled={!canReplace && !isReplacementPending}
                                  title={
                                    !canReplace && !isReplacementPending && disabledReason
                                      ? `Indisponível: ${disabledReason}`
                                      : undefined
                                  }
                                  onClick={() => {
                                    if (isReplacementPending) {
                                      toast.info(
                                        `${drv.driverShort}: Substituição já registrada para a relargada.`,
                                      )
                                      return
                                    }
                                    setPendingWingRepairDriverId(driverId)
                                  }}
                                  className={`h-7 text-[10px] font-bold px-1 gap-1 ${
                                    isReplacementPending
                                      ? 'bg-amber-500 text-slate-950 border-amber-400 hover:bg-amber-400'
                                      : canReplace
                                        ? 'border-amber-500/60 text-amber-300 hover:bg-amber-500/20'
                                        : 'opacity-50 cursor-not-allowed'
                                  }`}
                                >
                                  <Wrench className="w-3 h-3 shrink-0" />
                                  SUBSTITUIR ASA DIANTEIRA
                                </Button>
                              </div>
                              {!canReplace && !isReplacementPending && disabledReason && (
                                <div className="text-[9px] text-amber-400/90 font-mono bg-amber-950/40 px-2 py-0.5 rounded border border-amber-500/20 text-center">
                                  Bloqueio: {disabledReason}
                                </div>
                              )}

                              {/* Status / Recibo / Decisão */}
                              <div className="text-[10px] font-mono pt-1 border-t border-border/20 flex items-center justify-between">
                                <span className="text-muted-foreground">Decisão de Reparo:</span>
                                {existingReceipt ? (
                                  <span className="font-bold text-emerald-400 flex items-center gap-1">
                                    <CheckCircle2 className="w-3 h-3" /> RECIBO APLICADO (#
                                    {existingReceipt.installedComponent?.physicalSerial ||
                                      existingReceipt.installedComponent?.name ||
                                      'CONCLUÍDO'}
                                    )
                                  </span>
                                ) : isReplacementPending ? (
                                  <span className="font-bold text-amber-300 flex items-center gap-1">
                                    <AlertTriangle className="w-3 h-3" /> AGENDADO P/ RELARGADA
                                  </span>
                                ) : (
                                  <span className="font-bold text-slate-400">MANTER COMO ESTÁ</span>
                                )}
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  )}

                  {/* RACE-CONTROL-01C3B-B1 / RACE-CONTROL-01C3B-B2: CARD DIREÇÃO DE PROVA — SITUAÇÃO DA PISTA */}
                  {interactiveState.activeRedFlag?.isSuspended && (
                    <div
                      className={`p-3 rounded-xl border text-foreground font-mono space-y-3 ${
                        terminationReceipt
                          ? 'border-red-600/70 bg-red-950/40'
                          : 'border-blue-500/50 bg-blue-950/30'
                      }`}
                    >
                      <div
                        className={`flex items-center justify-between border-b pb-2 ${
                          terminationReceipt ? 'border-red-500/30' : 'border-blue-500/30'
                        }`}
                      >
                        <span
                          className={`text-xs font-bold flex items-center gap-1.5 ${
                            terminationReceipt ? 'text-red-300' : 'text-blue-300'
                          }`}
                        >
                          <Flag
                            className={`w-3.5 h-3.5 ${
                              terminationReceipt ? 'text-red-400 fill-red-400' : 'text-blue-400'
                            }`}
                          />{' '}
                          DIREÇÃO DE PROVA — SITUAÇÃO DA PISTA
                        </span>
                        {terminationReceipt ? (
                          <Badge
                            variant="outline"
                            className="border-red-500/70 bg-red-500/20 text-red-200 font-bold text-[10px] uppercase"
                          >
                            ENCERRADA DEFINITIVAMENTE
                          </Badge>
                        ) : (
                          <Badge
                            variant="outline"
                            className={
                              interactiveState.activeRedFlag.trackCondition === 'SAFE'
                                ? 'border-emerald-500/60 bg-emerald-500/20 text-emerald-300 font-bold text-[10px]'
                                : interactiveState.activeRedFlag.trackCondition === 'DANGEROUS'
                                  ? 'border-amber-500/60 bg-amber-500/20 text-amber-300 font-bold text-[10px]'
                                  : 'border-red-500/60 bg-red-500/20 text-red-300 font-bold text-[10px]'
                            }
                          >
                            CONDIÇÃO: {interactiveState.activeRedFlag.trackCondition}
                          </Badge>
                        )}
                      </div>

                      {/* RACE-CONTROL-01C3B-B2: Comunicado destacado de encerramento definitivo no card */}
                      {terminationReceipt ? (
                        <div className="p-3 rounded-lg bg-red-950/80 border border-red-500/50 space-y-2">
                          <div className="flex items-center gap-2 text-red-300 font-black text-xs uppercase tracking-wider">
                            <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
                            <span>CORRIDA ENCERRADA PELA DIREÇÃO DE PROVA</span>
                          </div>
                          <div className="space-y-1 text-[11px]">
                            <div>
                              <span className="text-[10px] uppercase text-red-300/80 block font-bold">
                                Motivo Canônico do Encerramento
                              </span>
                              <p className="font-semibold text-white">
                                {terminationReceipt.reason ||
                                  interactiveState.activeRedFlag.reason ||
                                  'Condições adversas inviabilizam a retomada em segurança.'}
                              </p>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1 text-[10px] text-red-200">
                              <div>
                                <span className="text-red-300/70 block">
                                  Tempo Total de Suspensão:
                                </span>
                                <strong className="text-amber-300">
                                  {interactiveState.activeRedFlag.suspensionElapsedMinutes || 0} min
                                  decorridos
                                </strong>
                              </div>
                              <div>
                                <span className="text-red-300/70 block">Volta de Homologação:</span>
                                <strong className="text-white">
                                  Volta {terminationReceipt.regulatoryReferenceLap} (FIA Art. 59)
                                </strong>
                              </div>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-[11px] bg-black/40 p-2.5 rounded-lg border border-border/20">
                          <div>
                            <span className="text-muted-foreground block text-[10px]">
                              MOTIVO DA INTERRUPÇÃO
                            </span>
                            <span className="font-bold text-slate-200 block truncate">
                              {interactiveState.activeRedFlag.reasonCategory}
                            </span>
                            <span className="text-[10px] text-slate-400 block mt-0.5 line-clamp-2">
                              {interactiveState.activeRedFlag.reason}
                            </span>
                          </div>
                          <div>
                            <span className="text-muted-foreground block text-[10px]">
                              TEMPO DE SUSPENSÃO
                            </span>
                            <span className="font-bold text-amber-300 block">
                              {interactiveState.activeRedFlag.suspensionElapsedMinutes || 0} min
                              decorridos
                            </span>
                            <span className="text-[10px] text-muted-foreground block mt-0.5">
                              Relógio próprio sob bandeira vermelha
                            </span>
                          </div>
                        </div>
                      )}

                      {!terminationReceipt && (
                        <div className="p-2.5 rounded-lg bg-black/50 border border-border/30 space-y-1 text-[11px]">
                          <div className="flex items-center justify-between">
                            <span className="text-muted-foreground text-[10px]">
                              ÚLTIMA DECISÃO DOS COMISSÁRIOS
                            </span>
                            {interactiveState.activeRedFlag.lastReevaluation?.verdict && (
                              <Badge
                                variant="outline"
                                className="text-[9px] py-0 px-1 border-border/50"
                              >
                                {interactiveState.activeRedFlag.lastReevaluation.verdict}
                              </Badge>
                            )}
                          </div>
                          <p className="text-slate-300 text-[11px] leading-relaxed">
                            {interactiveState.activeRedFlag.lastReevaluation?.reason ||
                              'Aguardando primeira reavaliação oficial da Direção de Prova.'}
                          </p>
                        </div>
                      )}

                      <div
                        className={`flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2 pt-1 border-t ${
                          terminationReceipt ? 'border-red-500/30' : 'border-blue-500/20'
                        }`}
                      >
                        <div className="text-[10px] text-muted-foreground flex items-center gap-1.5">
                          <span className="font-semibold text-slate-300">Status da Relargada:</span>
                          {terminationReceipt ? (
                            <span className="text-red-400 font-bold flex items-center gap-1">
                              <AlertTriangle className="w-3 h-3 text-red-400" /> Cancelada
                              definitivamente (sessão finalizada)
                            </span>
                          ) : redFlagRestartValidation.allowed ? (
                            <span className="text-emerald-400 font-bold flex items-center gap-1">
                              <CheckCircle2 className="w-3 h-3" /> Autorizada pela Direção de Prova
                            </span>
                          ) : (
                            <span className="text-amber-300 font-medium">
                              Bloqueada (
                              {redFlagRestartValidation.reason || 'Pré-requisitos pendentes'})
                            </span>
                          )}
                        </div>

                        {/* APEX-RACE-RED-01: Mensagem de bloqueio físico */}
                        {interactiveState.activeRedFlag?.physicalObstructionCleared === false && (
                          <div className="p-2.5 rounded-lg bg-red-950/80 border border-red-500/60 text-red-200 text-[11px] flex items-start gap-2 w-full">
                            <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                            <span>
                              A pista ainda está fisicamente bloqueada por destroços, veículo de
                              resgate ou intervenção. A prova não pode ser retomada até a
                              desobstrução.
                            </span>
                          </div>
                        )}

                        {terminationReceipt ? (
                          <Button
                            size="sm"
                            onClick={() =>
                              navigate(
                                isSprintRace
                                  ? `/temporada/resultado/${liveEvent.id}?mode=sprint`
                                  : `/temporada/resultado/${liveEvent.id}`,
                              )
                            }
                            className="h-7 text-[10px] font-bold px-3 bg-amber-500 hover:bg-amber-400 text-slate-950 shrink-0 gap-1.5 shadow-md"
                          >
                            <Trophy className="w-3 h-3 text-slate-950" />
                            VER RESULTADO OFICIAL
                          </Button>
                        ) : (
                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={handleConsultarNovoComunicado}
                              className="h-7 text-[10px] font-bold px-3 border-blue-500/60 text-blue-300 hover:bg-blue-500/20 gap-1.5"
                            >
                              <Radio className="w-3 h-3 text-blue-400" />
                              AGUARDAR NOVO COMUNICADO (+5 min)
                            </Button>
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={async () => {
                                // Forçar consulta até o tempo regulamentar mínimo (15 min) para liberar a pista se cumprido
                                const curMinutes =
                                  interactiveState.activeRedFlag?.suspensionElapsedMinutes || 0
                                const minutesNeeded = Math.max(5, 15 - curMinutes)
                                const res = reevaluateRedFlagTrackSafety(interactiveState, {
                                  advanceSuspensionMinutes: minutesNeeded,
                                })
                                if (res.error) {
                                  toast.error(res.error)
                                  return
                                }
                                setInteractiveState(res.state)
                                await raceCommandService
                                  .saveInteractiveSessionState(
                                    career.id,
                                    liveEvent.id,
                                    res.state,
                                    isSprintRace ? 'SPRINT' : 'RACE',
                                  )
                                  .catch(() => {})
                                if (res.canResume) {
                                  toast.success(
                                    `Tempo regulamentar atingido (${res.record.elapsedSuspensionMinutes} min): Pista liberada!`,
                                  )
                                } else {
                                  toast.info(
                                    `Trabalho de pista avançado para ${res.record.elapsedSuspensionMinutes} min.`,
                                  )
                                }
                              }}
                              className="h-7 text-[10px] font-bold px-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-600 gap-1"
                            >
                              AGUARDAR TEMPO REGULAMENTAR (15 min)
                            </Button>
                            {/* APEX-RACE-RED-01: Botão FORÇAR RETOMADA âmbar/laranja */}
                            <Button
                              size="sm"
                              type="button"
                              disabled={
                                isPersistingTransition ||
                                interactiveState.activeRedFlag?.physicalObstructionCleared === false
                              }
                              onClick={() => {
                                if (
                                  interactiveState.activeRedFlag?.physicalObstructionCleared ===
                                  false
                                ) {
                                  toast.error(
                                    'A pista ainda está fisicamente bloqueada por destroços, veículo de resgate ou intervenção. A prova não pode ser retomada até a desobstrução.',
                                  )
                                  return
                                }
                                setConfirmForceRestartOpen(true)
                              }}
                              className="h-7 text-[10px] font-bold px-3 bg-amber-600 hover:bg-amber-500 text-black border-none gap-1 shadow-md disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                              <AlertTriangle className="w-3 h-3 text-black shrink-0" />
                              FORÇAR RETOMADA
                            </Button>
                            {/* APEX-RACE-RED-01: Botão INTERROMPER PROVA vermelho */}
                            <Button
                              size="sm"
                              type="button"
                              disabled={isPersistingTransition}
                              onClick={() => setConfirmTerminateOpen(true)}
                              className="h-7 text-[10px] font-bold px-3 bg-red-600 hover:bg-red-500 text-white border-none gap-1 shadow-md disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                              <XCircle className="w-3 h-3 text-white shrink-0" />
                              INTERROMPER PROVA
                            </Button>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* RACE-CONTROL-01C2C2B2A: SEÇÃO PREPARAÇÃO PARA RELARGADA */}
                  {!terminationReceipt && interactiveState.activeRedFlag?.isSuspended && (
                    <div className="pt-2 border-t border-red-500/30 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold font-mono uppercase text-emerald-300 flex items-center gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5" /> PREPARAÇÃO PARA RELARGADA
                        </span>
                        <span className="text-[10px] font-mono text-muted-foreground">
                          Confirmação Individual por Carro
                        </span>
                      </div>

                      <div className="space-y-2">
                        {[
                          { id: playerD1Id, label: 'Carro 1', drvMeta: playerD1 },
                          { id: playerD2Id, label: 'Carro 2', drvMeta: playerD2 },
                        ].map(({ id: driverId, label, drvMeta }) => {
                          if (!driverId) return null
                          const drv = interactiveState.drivers.find((d) => d.driverId === driverId)
                          if (!drv) return null

                          // Carros com abandono definitivo (DNF / DNS) não aparecem como pendentes e não necessitam de confirmação
                          if (drv.status !== 'FINISHED') {
                            return null
                          }

                          const activeRf = interactiveState.activeRedFlag
                          const isLocked = Boolean(activeRf?.restartExecuted)
                          const isPrepared = Boolean(activeRf?.preparedCars?.[driverId]?.confirmed)
                          const confirmedAt = activeRf?.preparedCars?.[driverId]?.confirmedAt

                          // Decisão de pneus
                          const tyreDecision = activeRf?.pendingTyreDecisions?.[driverId]
                          const tyreSummaryText =
                            tyreDecision?.action === 'CHANGE'
                              ? `Troca para ${tyreDecision.targetCompound}`
                              : `Manter atuais (${drv.currentCompound})`

                          // Decisão de reparo
                          const existingRepairReceipt = (
                            interactiveState.redFlagRepairReceipts || []
                          ).find((r) => r.redFlagId === activeRf?.id && r.driverId === driverId)
                          const repairDecision = activeRf?.pendingRepairDecisions?.[driverId]
                          const isReplacementPending =
                            repairDecision?.requestedIntervention === 'FRONT_WING_REPLACEMENT'

                          const repairSummaryText = existingRepairReceipt
                            ? `Reparo aplicado (#${existingRepairReceipt.installedComponent?.physicalSerial || 'Concluído'})`
                            : isReplacementPending
                              ? 'Substituição de asa dianteira agendada'
                              : 'Manter como está'

                          // Condição atual do carro
                          const wingWear = drv.damage?.frontWingPct ?? 0
                          const powerLoss = drv.damage?.powerLossPct ?? 0
                          const currentTyreWear = Math.round(drv.tyreWearPct)
                          const conditionSummary =
                            wingWear > 0 || powerLoss > 0
                              ? `Asa: ${wingWear}% dano · Potência: -${powerLoss}% · Pneu: ${currentTyreWear}% dsg`
                              : `Chassi nominal · Pneu: ${currentTyreWear}% dsg`

                          return (
                            <div
                              key={`prep_${driverId}`}
                              className={`p-3 rounded-lg border font-mono text-xs space-y-2 transition-colors ${
                                isPrepared
                                  ? 'bg-emerald-950/20 border-emerald-500/40 text-emerald-100'
                                  : 'bg-black/30 border-amber-500/30 text-slate-200'
                              }`}
                            >
                              <div className="flex items-center justify-between">
                                <div className="flex items-center gap-2">
                                  <span className="font-bold text-white">
                                    {drv.driverShort} ({drvMeta?.nome || drv.driverName})
                                  </span>
                                  <Badge
                                    variant="outline"
                                    className="text-[10px] py-0 px-1.5 border-border/50 text-muted-foreground"
                                  >
                                    {label}
                                  </Badge>
                                </div>
                                <div>
                                  {isPrepared ? (
                                    <Badge className="bg-emerald-500/20 text-emerald-300 border-emerald-500/50 text-[10px] font-bold">
                                      CARRO PREPARADO
                                    </Badge>
                                  ) : (
                                    <Badge
                                      variant="outline"
                                      className="border-amber-400 text-amber-300 bg-amber-500/10 text-[10px] font-bold"
                                    >
                                      PENDENTE
                                    </Badge>
                                  )}
                                </div>
                              </div>

                              <div className="grid grid-cols-1 md:grid-cols-3 gap-1.5 text-[11px] bg-black/40 p-2 rounded border border-border/20">
                                <div>
                                  <span className="text-muted-foreground block text-[10px]">
                                    PNEUS SELECIONADOS
                                  </span>
                                  <span className="font-bold text-slate-200 truncate block">
                                    {tyreSummaryText}
                                  </span>
                                </div>
                                <div>
                                  <span className="text-muted-foreground block text-[10px]">
                                    DECISÃO DE REPARO
                                  </span>
                                  <span className="font-bold text-slate-200 truncate block">
                                    {repairSummaryText}
                                  </span>
                                </div>
                                <div>
                                  <span className="text-muted-foreground block text-[10px]">
                                    CONDIÇÃO ATUAL
                                  </span>
                                  <span className="font-bold text-slate-300 truncate block">
                                    {conditionSummary}
                                  </span>
                                </div>
                              </div>

                              <div className="flex items-center justify-between pt-1">
                                <div className="text-[10px] text-muted-foreground">
                                  {isPrepared ? (
                                    <span className="text-emerald-400 flex items-center gap-1">
                                      <CheckCircle2 className="w-3 h-3 shrink-0" />
                                      Preparação confirmada
                                      {confirmedAt
                                        ? ` em ${new Date(confirmedAt).toLocaleTimeString('pt-BR')}`
                                        : ''}
                                    </span>
                                  ) : isLocked ? (
                                    <span className="text-red-400">Relargada em andamento</span>
                                  ) : (
                                    <span>Aguardando confirmação do manager</span>
                                  )}
                                </div>

                                {isPrepared ? (
                                  <div className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-400">
                                    <CheckCircle2 className="w-4 h-4" /> CARRO PREPARADO
                                  </div>
                                ) : (
                                  <Button
                                    size="sm"
                                    disabled={isLocked}
                                    title={isLocked ? 'Relargada já iniciada' : undefined}
                                    onClick={async () => {
                                      const res = setPlayerRedFlagCarPreparation(
                                        interactiveState,
                                        driverId,
                                        {
                                          tyreChoiceSummary: tyreSummaryText,
                                          repairChoiceSummary: repairSummaryText,
                                        },
                                      )
                                      if (res.error) {
                                        toast.error(res.error)
                                      } else {
                                        setInteractiveState(res.state)
                                        // Persistência imediata no mesmo snapshot canônico
                                        await raceCommandService
                                          .saveInteractiveSessionState(
                                            career.id,
                                            liveEvent.id,
                                            res.state,
                                            isSprintRace ? 'SPRINT' : 'RACE',
                                          )
                                          .catch(() => {})
                                        toast.success(
                                          `Carro de ${drv.driverShort} preparado e confirmado para a relargada.`,
                                        )
                                      }
                                    }}
                                    className="h-7 text-[10px] font-bold px-3 bg-emerald-600 hover:bg-emerald-500 text-white gap-1"
                                  >
                                    <CheckCircle2 className="w-3.5 h-3.5" /> CONFIRMAR PREPARAÇÃO
                                  </Button>
                                )}
                              </div>
                            </div>
                          )
                        })}
                      </div>

                      {/* RACE-CONTROL-01C3A1: Botão de Execução da Relargada ou RaceGridView */}
                      {interactiveState.activeRedFlag.stage === 'RESTART_GRID' ? (
                        <div className="pt-3 border-t border-red-500/30 space-y-3">
                          <RaceGridView
                            slots={mapRestartGridToRaceGridSlots(
                              interactiveState.activeRedFlag.canonicalRestartGrid || [],
                              interactiveState.drivers,
                              career,
                            )}
                            mode="RESTART_GRID"
                            title={`Grid de Relargada · ${interactiveState.activeRedFlag.restartType === 'STANDING' ? 'Largada Parada' : 'Largada Lançada'}`}
                            subtitle={`Volta ${interactiveState.activeRedFlag.lap} · Pista: ${interactiveState.activeRedFlag.trackCondition || 'SAFE'} · Clima: ${weather.condition}`}
                            actionLabel="RELARGAR"
                            onAction={executarRelargadaDirecaoProva}
                            actionDisabled={!redFlagRestartValidation.allowed}
                            actionLoading={isPersistingTransition}
                          />
                        </div>
                      ) : (
                        <div className="pt-3 border-t border-red-500/30 space-y-2">
                          <Button
                            size="sm"
                            disabled={!redFlagRestartValidation.allowed || isPersistingTransition}
                            onClick={executarRelargadaDirecaoProva}
                            className={`w-full font-bold font-mono text-xs py-2.5 h-auto transition-colors gap-2 ${
                              redFlagRestartValidation.allowed && !isPersistingTransition
                                ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg shadow-emerald-950/40'
                                : 'bg-zinc-800 text-zinc-400 opacity-60 cursor-not-allowed border border-border/40'
                            }`}
                          >
                            <Flag className="w-4 h-4 shrink-0" />
                            <span>
                              AVANÇAR PARA O GRID DE RELARGADA (modalidade:{' '}
                              {interactiveState.activeRedFlag?.restartType === 'STANDING'
                                ? 'PARADA'
                                : 'LANÇADA'}
                              )
                            </span>
                          </Button>

                          {!redFlagRestartValidation.allowed && (
                            <div className="text-[11px] font-mono text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded p-2 flex items-center gap-2">
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-400" />
                              <span>Pré-requisito pendente: {redFlagRestartValidation.reason}</span>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

            {(!interactiveState.activeNeutralization ||
              interactiveState.activeNeutralization.type === 'NONE') &&
              interactiveState.activeYellowFlags.length > 0 && (
                <div className="space-y-1 pt-1">
                  {interactiveState.activeYellowFlags.map((yf) => (
                    <div
                      key={yf.id}
                      className="flex items-center gap-2 bg-yellow-400 text-slate-950 font-black font-mono text-xs px-2.5 py-1.5 rounded-lg border-2 border-yellow-500 shadow-sm animate-pulse"
                    >
                      <Flag className="w-4 h-4 fill-slate-950 text-slate-950 shrink-0" />
                      <span>BANDEIRA AMARELA — SETOR {yf.sector}</span>
                      <span className="text-[10px] font-semibold text-slate-800 truncate">
                        ({yf.driverShort} · {yf.reason})
                      </span>
                    </div>
                  ))}
                </div>
              )}

            {currentFrame.events.length > 0 && (
              <div className="space-y-1 pt-1">
                {currentFrame.events.map((ev, i) => (
                  <div
                    key={i}
                    className="text-[11px] font-mono text-blue-300 bg-blue-500/10 rounded px-2.5 py-1.5 border border-blue-500/20"
                  >
                    {ev}
                  </div>
                ))}
              </div>
            )}

            {/* Histórico recente de incidentes e intervenções da Direção de Prova */}
            {interactiveState.incidentsHistory && interactiveState.incidentsHistory.length > 0 && (
              <div className="pt-2 border-t border-border/30 space-y-1">
                <span className="text-[10px] font-mono uppercase font-bold text-muted-foreground block">
                  Direção de Prova · Incidentes ({interactiveState.incidentsHistory.length})
                </span>
                <div className="max-h-24 overflow-y-auto space-y-1 text-[10px] font-mono">
                  {interactiveState.incidentsHistory
                    .slice(-4)
                    .reverse()
                    .map((inc) => (
                      <div
                        key={inc.id}
                        className={`px-2 py-1 rounded border flex items-center justify-between gap-1.5 ${
                          inc.consequence === 'DNF' || inc.consequence === 'DNS'
                            ? 'bg-red-500/10 border-red-500/30 text-red-300'
                            : inc.yellowFlagGenerated
                              ? 'bg-yellow-500/10 border-yellow-500/30 text-yellow-300'
                              : 'bg-black/30 border-border/30 text-muted-foreground'
                        }`}
                      >
                        <span>
                          V{inc.lap} · {inc.driverShort} ({inc.driverName}): {inc.description}
                        </span>
                        <span className="font-bold shrink-0">{inc.consequence}</span>
                      </div>
                    ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* ==== COLUNA DIREITA: Cards dos 2 Pilotos e Rádio ==== */}
        <div className="space-y-4 min-w-0">
          {/* CARDS DOS PILOTOS DA EQUIPE (clicáveis para ordens reais) */}
          {[playerD1Id, playerD2Id].map((driverId, idx) => {
            if (!driverId) return null
            const drv = idx === 0 ? playerD1 : playerD2
            const runtime = interactiveState.drivers.find((d) => d.driverId === driverId)
            const car = currentFrame.cars[driverId]
            if (!drv || !runtime) return null
            // TYRE-WEAR-NAN-01 (28/12/2026) — "NaN% dsg (NaN% vida)" no painel.
            //
            // `i?.tyreWearPct ?? r.tyreWearPct` NÃO protege contra NaN: o `??` só cai
            // no lado direito quando o esquerdo é null/undefined. Quando o frame do
            // replay não tem o carro deste piloto, `car.tyreWearPct` é `undefined` e
            // o `??` funciona; mas se QUALQUER um dos dois lados chega NaN (número
            // inválido no estado salvo), o NaN passa e `Math.round(NaN)` imprime NaN.
            //
            // A regra passa a ser: só aceita número finito. Sem leitura confiável, o
            // painel diz "sem leitura" em vez de inventar 0 — porque 0% de desgaste
            // significa pneu novo, e afirmar isso sem saber é o mesmo erro do
            // `?? 100` na PU.
            const wearDoFrame = car?.tyreWearPct
            const wearDoMotor = runtime.tyreWearPct
            const wear = Number.isFinite(wearDoFrame)
              ? (wearDoFrame as number)
              : Number.isFinite(wearDoMotor)
                ? (wearDoMotor as number)
                : null

            return (
              <div
                key={driverId}
                onClick={() => setSelectedDriverId(driverId)}
                className={`w-full text-left rounded-2xl border p-4 backdrop-blur space-y-3 transition-all cursor-pointer hover:ring-2 hover:ring-primary ${
                  selectedDriverId === driverId
                    ? 'ring-2 ring-primary border-primary bg-primary/10'
                    : 'border-primary/50 bg-primary/5'
                }`}
              >
                <div className="flex items-center gap-3">
                  <img
                    src={assetsResolver.driver(driverId)}
                    alt={drv.nome}
                    className="w-12 h-12 rounded-full border border-border/60 object-cover bg-black/40"
                    onError={(e) => {
                      e.currentTarget.src = assetsResolver.driver('')
                    }}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-sm truncate">{drv.nome}</p>
                    <p className="text-[10px] font-mono text-muted-foreground">
                      Carro #{idx + 1} · #{runtime.driverShort} · {runtime.teamCode}
                    </p>
                  </div>
                  <div className="text-right font-mono">
                    <span className="text-lg font-extrabold">
                      {car?.position ?? runtime.currentPosition}º
                    </span>
                    <span className="text-[10px] text-muted-foreground block">
                      {car ? formatRaceGap(car.gapToLeaderS) : '—'}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 font-mono text-[10px]">
                  <div>
                    <span className="text-muted-foreground block">Pneu Atual</span>
                    <span
                      className={`font-bold px-1.5 py-0.5 rounded border text-[10px] inline-flex items-center gap-1.5 ${TYRE_COLORS[(car?.compound || runtime.currentCompound) as ReplayCompound]}`}
                    >
                      {TYRE_COMPOUND_IMAGES[
                        (car?.compound || runtime.currentCompound) as TyreCompoundExtended
                      ] && (
                        <img
                          src={
                            TYRE_COMPOUND_IMAGES[
                              (car?.compound || runtime.currentCompound) as TyreCompoundExtended
                            ]
                          }
                          alt={car?.compound || runtime.currentCompound}
                          className="w-4 h-4 rounded-full object-cover border border-white/30"
                        />
                      )}
                      {COMPOUND_LABEL[(car?.compound || runtime.currentCompound) as ReplayCompound]}{' '}
                      ({compoundShort((car?.compound || runtime.currentCompound) as ReplayCompound)}
                      )
                    </span>
                  </div>
                  <div>
                    <span className="text-muted-foreground block">Desgaste / Vida</span>
                    {wear === null ? (
                      <span className="font-bold text-amber-400">sem leitura</span>
                    ) : (
                      <>
                        <Progress value={wear} className="h-1.5 mt-1" />
                        <span className="font-bold">
                          {Math.round(wear)}% dsg ({Math.max(0, 100 - Math.round(wear))}% vida)
                        </span>
                      </>
                    )}
                  </div>
                </div>

                {/* APEX-UX-RACE-01 · D: condição do carro a partir do dano
                    REAL registrado pelo modelo de incidentes. Sem dano
                    registrado, não há número a exibir — mostramos "Íntegro". */}
                {/* CAR-CONDITION-LIVE-01 (28/12/2026) — O "100%" ERA MENTIRA.
                    O painel só olhava dano de ACIDENTE: com o carro sem batida ele
                    dizia "Íntegro" para sempre, mesmo com o motor a 60%, o freio a
                    15% e o pneu no arame. Agora a condição é a média ponderada das
                    peças INSTALADAS (motor pesa mais que difusor), e o dano de
                    acidente desconta por cima — as duas coisas somam no mesmo carro. */}
                {(() => {
                  const dmg = (runtime as unknown as { damage?: Record<string, number> }).damage
                  const runtimeBruto = runtime as unknown as {
                    __componentConditionPct?: number
                    componentConditionPct?: number
                  }
                  // Ordem: o campo que o motor grava no estado da sessão, e depois o
                  // que vem direto do competidor. Antes da correção nenhum dos dois
                  // existia e a tela caía no "Íntegro" para sempre.
                  // CAR-CONDITION-LIVE-05 (28/12/2026) — O NÚMERO NÃO PODE ESPERAR
                  // A PRÓXIMA VOLTA.
                  //
                  // `componentConditionPct` é gravado quando uma volta roda. Com a
                  // corrida parada (bandeira vermelha, safety car), nenhuma volta
                  // passa e o painel ficaria em 100% até a relargada — medido na
                  // volta 22 de Mônaco.
                  //
                  // Rede de segurança aqui na tela: se o campo não veio, a condição
                  // é montada com as leituras de peça que o PRÓPRIO runtime já tem
                  // (PU, freio, assoalho, difusor). É pior em cobertura que a média
                  // completa, mas é um número real do carro, nunca 100% inventado.
                  const condPecas = (() => {
                    const direto =
                      runtimeBruto.componentConditionPct ?? runtimeBruto.__componentConditionPct
                    if (typeof direto === 'number') return direto
                    const rt = runtime as unknown as {
                      installedPuConditionPct?: number
                      installedBrakeConditionPct?: number
                      installedFloorWearPct?: number
                      installedDiffuserWearPct?: number
                    }
                    const partes: Array<{ v?: number; p: number }> = [
                      { v: rt.installedPuConditionPct, p: 3 },
                      { v: rt.installedBrakeConditionPct, p: 2 },
                      {
                        v:
                          typeof rt.installedFloorWearPct === 'number'
                            ? 100 - rt.installedFloorWearPct
                            : undefined,
                        p: 1,
                      },
                      {
                        v:
                          typeof rt.installedDiffuserWearPct === 'number'
                            ? 100 - rt.installedDiffuserWearPct
                            : undefined,
                        p: 0.8,
                      },
                    ]
                    let soma = 0
                    let pesos = 0
                    for (const x of partes) {
                      if (typeof x.v !== 'number' || !Number.isFinite(x.v)) continue
                      soma += Math.max(0, Math.min(100, x.v)) * x.p
                      pesos += x.p
                    }
                    return pesos > 0 ? Math.round((soma / pesos) * 10) / 10 : undefined
                  })()
                  const danoAcidente = dmg
                    ? Math.max(
                        Number(dmg.frontWingPct) || 0,
                        Number(dmg.suspensionPct) || 0,
                        Number(dmg.powerLossPct) || 0,
                      )
                    : 0

                  if (!dmg && (condPecas === undefined || condPecas === null)) {
                    // Sem nenhuma origem de dado, não inventamos número.
                    return (
                      <div className="p-2 rounded-xl bg-black/40 border border-border/30 font-mono text-[10px] flex items-center justify-between">
                        <span className="text-muted-foreground flex items-center gap-1">
                          <Wrench className="w-3 h-3" /> Condição do carro
                        </span>
                        <span className="font-bold text-muted-foreground">sem leitura</span>
                      </div>
                    )
                  }
                  // As duas fontes no MESMO carro: peça desgastada e peça amassada.
                  // O pior caso manda (min), para não punir duas vezes a mesma peça
                  // quando a asa aparece no desgaste E no dano de batida.
                  const cond = Math.max(
                    0,
                    Math.min(
                      condPecas === undefined || condPecas === null ? 100 : condPecas,
                      100 - danoAcidente,
                    ),
                  )
                  const furo = Boolean(dmg?.hasPuncture)
                  return (
                    <div className="p-2 rounded-xl bg-black/40 border border-border/30 font-mono text-[10px] space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="text-muted-foreground flex items-center gap-1">
                          <Wrench className="w-3 h-3" /> Condição do carro
                        </span>
                        <span
                          className={`font-bold ${cond >= 90 ? 'text-emerald-400' : cond >= 70 ? 'text-amber-400' : 'text-red-400'}`}
                        >
                          {Math.round(cond)}%
                        </span>
                      </div>
                      <Progress value={cond} className="h-1" />
                      {(furo || dmg?.needsWingReplacement) && (
                        <div className="flex gap-1.5 pt-0.5">
                          {furo && (
                            <span className="px-1.5 py-0.5 rounded bg-red-500/20 border border-red-500/40 text-red-300 text-[9px] font-bold">
                              FURO
                            </span>
                          )}
                          {dmg?.needsWingReplacement && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-amber-300 text-[9px] font-bold">
                              ASA DANIFICADA
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  )
                })()}

                {/* RACE-LAPTIME-01: Bloco compacto de tempos de volta dos pilotos da equipe */}
                <div className="p-2 rounded-xl bg-black/40 border border-border/30 font-mono text-[10px] space-y-1">
                  <div className="flex items-center justify-between text-muted-foreground border-b border-border/20 pb-1">
                    <span className="flex items-center gap-1 font-bold text-foreground">
                      <Timer className="w-3 h-3 text-primary" /> Tempos de Volta
                    </span>
                    <span>Volta {Math.ceil(visualLapProgress)}</span>
                  </div>
                  <div className="grid grid-cols-3 gap-1 pt-0.5 text-center">
                    <div className="rounded bg-black/30 p-1 border border-border/20">
                      <span className="text-[9px] text-muted-foreground block uppercase">
                        Última
                      </span>
                      <span className="font-bold text-slate-100">
                        {formatLapTimeDisplay(runtime.currentLapTimeS)}
                      </span>
                      {/* LAPTIME-TYRE-CONTEXT-01: a volta mostrada é a do pneu que
                          está no carro agora — o composto vai junto para o número
                          ter significado. */}
                      <span className="text-[8px] text-muted-foreground block">
                        {compoundShort(runtime.currentCompound as ReplayCompound)}
                      </span>
                    </div>
                    <div className="rounded bg-black/30 p-1 border border-border/20">
                      <span className="text-[9px] text-muted-foreground block uppercase">
                        Melhor
                      </span>
                      <span className="font-bold text-purple-300">
                        {formatLapTimeDisplay(runtime.fastestLapS)}
                      </span>
                      {/* LAPTIME-TYRE-CONTEXT-01: a MELHOR é da corrida, não do pneu
                          atual. Depois de uma parada ela pode ter sido feita num jogo
                          que já saiu do carro — e antes a tela não dizia isso. */}
                      <span className="text-[8px] text-muted-foreground block">
                        {runtime.tyreAgeLaps === 0 && runtime.fastestLapS > 0
                          ? 'de outro jogo'
                          : compoundShort(runtime.currentCompound as ReplayCompound)}
                      </span>
                    </div>
                    <div className="rounded bg-black/30 p-1 border border-border/20">
                      <span className="text-[9px] text-muted-foreground block uppercase">
                        Delta
                      </span>
                      {(() => {
                        const deltaText = formatLapDeltaDisplay(
                          runtime.currentLapTimeS,
                          runtime.previousLapTimeS,
                        )
                        const isNegative = deltaText.startsWith('-')
                        const isPositive = deltaText.startsWith('+') && deltaText !== '+0.000'
                        return (
                          <span
                            className={`font-bold ${
                              isNegative
                                ? 'text-emerald-400'
                                : isPositive
                                  ? 'text-red-400'
                                  : 'text-muted-foreground'
                            }`}
                          >
                            {deltaText}
                          </span>
                        )
                      })()}
                    </div>
                  </div>
                </div>

                {/* STRATEGY-EDITOR-01: Painel "Estratégia em curso" (read-only) */}
                <LiveStrategyPanel
                  plan={liveStrategyPlan}
                  driverId={driverId}
                  currentLap={Math.ceil(visualLapProgress)}
                  runtime={runtime}
                />

                <div className="font-mono text-[10px] space-y-0.5">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Postura Atual</span>{' '}
                    <span
                      className={`font-bold ${
                        runtime.currentPaceMode === 'AGGRESSIVE'
                          ? 'text-red-400'
                          : runtime.currentPaceMode === 'CONSERVATIVE'
                            ? 'text-emerald-400'
                            : 'text-amber-400'
                      }`}
                    >
                      {runtime.currentPaceMode === 'AGGRESSIVE'
                        ? 'Modo Ataque'
                        : runtime.currentPaceMode === 'CONSERVATIVE'
                          ? 'Poupar Pneus'
                          : 'Equilibrado'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Status do Box</span>
                    <span className="font-bold">
                      {runtime.pendingPitStop ? (
                        <span className="text-blue-400 animate-pulse font-extrabold">
                          BOX AGENDADO V{runtime.pendingPitStop.scheduledLap} (
                          {runtime.pendingPitStop.targetCompound})
                        </span>
                      ) : (
                        `Paradas: ${runtime.pitStopsDone}`
                      )}
                    </span>
                  </div>
                </div>

                {/* BOTÕES RÁPIDOS DE COMANDO NO PRÓPRIO CARD */}
                <div
                  className="pt-2 border-t border-border/30 grid grid-cols-3 gap-1.5"
                  onClick={(e) => e.stopPropagation()}
                >
                  <Button
                    size="sm"
                    variant={runtime.currentPaceMode === 'CONSERVATIVE' ? 'default' : 'outline'}
                    onClick={() => handleSetPace(driverId, 'CONSERVATIVE')}
                    className="h-7 text-[10px] font-mono px-1 gap-1"
                  >
                    <Shield className="w-3 h-3 text-emerald-400" /> Poupar
                  </Button>
                  <Button
                    size="sm"
                    variant={runtime.currentPaceMode === 'BALANCED' ? 'default' : 'outline'}
                    onClick={() => handleSetPace(driverId, 'BALANCED')}
                    className="h-7 text-[10px] font-mono px-1 gap-1"
                  >
                    <RotateCcw className="w-3 h-3 text-amber-400" /> Normal
                  </Button>
                  <Button
                    size="sm"
                    variant={runtime.currentPaceMode === 'AGGRESSIVE' ? 'default' : 'outline'}
                    onClick={() => handleSetPace(driverId, 'AGGRESSIVE')}
                    className="h-7 text-[10px] font-mono px-1 gap-1"
                  >
                    <Zap className="w-3 h-3 text-red-400" /> Ataque
                  </Button>
                </div>

                {/* TEAM-ORDERS-01 / FRONT-WING-ADJUST-01 (25/12/2026) */}
                <div
                  className="pt-1.5 grid grid-cols-2 gap-1.5"
                  onClick={(e) => e.stopPropagation()}
                >
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 text-[10px] font-mono px-1 gap-1"
                    onClick={() => {
                      const outro = interactiveState.drivers.find(
                        (x) =>
                          x.teamId === runtime.teamId &&
                          x.driverId !== runtime.driverId &&
                          x.status === 'FINISHED',
                      )
                      if (!outro) {
                        toast.error('Companheiro fora da prova: não há ordem possível.')
                        return
                      }
                      // TEAM-ORDERS-01: quem está NA FRENTE é que cede a posição para o
                      // companheiro que vem atrás. O botão manda o carro deste card ceder
                      // para o outro, e o motor só aceita se quem cede está à frente.
                      const frente =
                        runtime.currentPosition < outro.currentPosition ? runtime : outro
                      const atras = frente === runtime ? outro : runtime
                      handleTeamOrder(frente.driverId, atras.driverId)
                    }}
                  >
                    <Radio className="w-3 h-3 text-amber-400" /> Ordem
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 text-[10px] font-mono px-1 gap-1"
                    onClick={() => {
                      const atual = runtime.activeFrontWingFlap ?? 5
                      const novo = atual >= 10 ? 1 : atual + 1
                      handleSetFrontWing(runtime.driverId, novo)
                    }}
                  >
                    <Wrench className="w-3 h-3 text-blue-400" /> Asa{' '}
                    {runtime.activeFrontWingFlap ?? 5}
                  </Button>
                </div>
              </div>
            )
          })}

          {/* RÁDIO DA EQUIPE */}
          <div className="rounded-2xl border border-border/50 bg-card/40 backdrop-blur overflow-hidden">
            <div className="px-4 py-3 border-b border-border/40 flex items-center gap-2">
              <Radio className="w-4 h-4 text-primary" />
              <h3 className="font-bold text-sm">Rádio de Corrida Interativo</h3>
            </div>
            <div className="flex border-b border-border/40">
              {[
                { key: 'team' as const, label: 'Equipe' },
                { key: 'race_control' as const, label: 'Direção' },
                { key: 'driver1' as const, label: playerD1?.sigla || 'Piloto 1' },
                { key: 'driver2' as const, label: playerD2?.sigla || 'Piloto 2' },
              ].map((ch) => (
                <button
                  key={ch.key}
                  onClick={() => setRadioChannel(ch.key)}
                  className={`flex-1 px-3 py-2 text-[11px] font-mono font-bold transition-colors ${
                    radioChannel === ch.key
                      ? 'bg-primary/20 text-primary border-b-2 border-primary'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {ch.label}
                </button>
              ))}
            </div>
            <div className="p-3 space-y-2 max-h-[220px] overflow-y-auto">
              {channelMessages.length === 0 && (
                <p className="text-[11px] font-mono text-muted-foreground text-center py-4">
                  Sem transmissões neste canal até a volta {Math.ceil(visualLapProgress)}.
                </p>
              )}
              {channelMessages.map((m, i) => (
                <div
                  key={i}
                  className={`text-[11px] font-mono rounded-lg px-3 py-2 border ${
                    m.severity === 'warn'
                      ? 'bg-red-500/10 border-red-500/30 text-red-300'
                      : m.severity === 'success'
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                        : 'bg-black/40 border-border/30 text-foreground'
                  }`}
                >
                  <span className="text-[9px] text-muted-foreground block mb-0.5">
                    VOLTA {m.lap} · {m.speaker}
                  </span>
                  {m.text}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* APEX-UX-RACE-01 · E: BARRA DE ESTRATÉGIA DURANTE A CORRIDA.
          Reorgaização dos comandos operacionais que JÁ existiam nos cards e no
          box do piloto. Nada aqui cria regra nova: seleção de piloto, ritmo,
          composto da próxima parada e pedido de box usam os mesmos handlers
          (setSelectedDriverId, handleSetPace, setCommandBoxCompound,
          handleCallBox, handleCancelBox) e o mesmo plano vindo da Engenharia
          de Pneus (liveStrategyPlan). O planejamento PRÉ-corrida continua
          exclusivo da Engenharia de Pneus — aqui só o que muda na prova. */}
      {!isFinished && strategyConfirmed && !tyrePlanBlockReason && (
        <div className="max-w-[1700px] mx-auto px-4 pb-4">
          <div className="rounded-2xl border border-border/50 bg-card/40 backdrop-blur p-3">
            <div className="flex flex-wrap items-center gap-3">
              {/* Seleção do piloto */}
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] font-mono uppercase text-muted-foreground">
                  Piloto
                </span>
                {[playerD1Id, playerD2Id].map((dId) => {
                  if (!dId) return null
                  const rt = interactiveState.drivers.find((d) => d.driverId === dId)
                  if (!rt) return null
                  const ativo = selectedDriverId === dId
                  return (
                    <button
                      key={dId}
                      type="button"
                      onClick={() => setSelectedDriverId(dId)}
                      className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-mono font-bold transition-colors ${
                        ativo
                          ? 'bg-primary text-primary-foreground border-primary'
                          : 'bg-black/30 border-border/50 text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {rt.driverShort}
                    </button>
                  )
                })}
              </div>

              {selectedRuntimeDriver && (
                <>
                  {/* Ritmo */}
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] font-mono uppercase text-muted-foreground">
                      Ritmo
                    </span>
                    {(
                      [
                        ['CONSERVATIVE', 'Poupar', 'text-emerald-400'],
                        ['BALANCED', 'Equilibrado', 'text-amber-400'],
                        ['AGGRESSIVE', 'Ataque', 'text-red-400'],
                      ] as const
                    ).map(([modo, rotulo]) => (
                      <button
                        key={modo}
                        type="button"
                        onClick={() => handleSetPace(selectedRuntimeDriver.driverId, modo)}
                        className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-mono transition-colors ${
                          selectedRuntimeDriver.currentPaceMode === modo
                            ? 'bg-primary text-primary-foreground border-primary font-bold'
                            : 'bg-black/30 border-border/50 text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {rotulo}
                      </button>
                    ))}
                  </div>

                  {/* Composto da próxima parada */}
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] font-mono uppercase text-muted-foreground">
                      Próximo jogo
                    </span>
                    {(['SOFT', 'MEDIUM', 'HARD', 'INTERMEDIATE', 'WET'] as TyreCompound[]).map(
                      (c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setCommandBoxCompound(c)}
                          title={COMPOUND_LABEL[c]}
                          className={`w-8 h-8 rounded-lg border text-[10px] font-mono font-bold transition-colors ${
                            commandBoxCompound === c
                              ? 'border-primary bg-primary/20 text-foreground'
                              : 'border-border/50 bg-black/30 text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          {compoundShort(c as ReplayCompound)}
                        </button>
                      ),
                    )}
                  </div>

                  {/* Janela estratégica (vem do plano da Engenharia de Pneus) */}
                  {liveStrategyPlan && (
                    <div className="flex items-center gap-1.5 font-mono text-[10px]">
                      <span className="uppercase text-muted-foreground">Janela</span>
                      <span className="px-2 py-1 rounded border border-border/50 bg-black/30 font-bold">
                        {(() => {
                          const planoDrivers = Array.isArray(
                            (liveStrategyPlan as { drivers?: unknown }).drivers,
                          )
                            ? ((liveStrategyPlan as { drivers?: Array<{ stints?: unknown }> })
                                .drivers ?? [])
                            : []
                          const primeiroComStints = planoDrivers.find(
                            (d) => Array.isArray(d.stints) && d.stints.length > 1,
                          )
                          const janela = primeiroComStints?.stints?.[1]?.plannedStartLap
                          return janela ? `V${janela}` : '—'
                        })()}
                      </span>
                    </div>
                  )}

                  {/* Pedido de box */}
                  <div className="flex items-center gap-1.5 ml-auto">
                    {selectedRuntimeDriver.pendingPitStop ? (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleCancelBox(selectedRuntimeDriver.driverId)}
                        className="h-8 text-[11px] font-mono border-red-500/50 text-red-300 hover:bg-red-500/10"
                      >
                        Cancelar box
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        onClick={() =>
                          handleCallBox(selectedRuntimeDriver.driverId, commandBoxCompound)
                        }
                        className="h-8 text-[11px] font-bold gap-1.5"
                      >
                        <Wrench className="w-3.5 h-3.5" /> Solicitar pit stop
                      </Button>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* PAINEL MODAL DE COMANDOS REAIS DO PILOTO SELECIONADO */}
      {/* PIT-DECISION-NATIVE-02 (24/11/2026): MESMO BUG e MESMO FIX do
          STRATEGY-GATE-NATIVE-01 (v0.0.819) e PIT-DECISION-NATIVE-01 (v0.0.820).
          Este box era um <Dialog> (Radix via Portal); no celular (~390px, app em
          iframe no preview Skip) o Portal fixava o conteúdo nas coordenadas do
          viewport da janela TOP-LEVEL, FORA da área visível do iframe — tocando
          num piloto da classificação a usuária via só o fundo escuro, sem
          conteúdo nem interação.
          FIX: nada de Portal/Radix. Camada fixa NATIVA renderizada na própria
          árvore do RaceLivePage, com style inline determinístico (inset:0,
          zIndex 9999) — NÃO classes Tailwind de override, que não corrigem o
          sistema de coordenadas do Portal. Fundo opaco, rolagem vertical
          própria e cabeçalho fixo com botão Fechar: se a camada existe, o
          conteúdo está visível por construção. Todo o conteúdo (ordens de box,
          gestão de ritmo, histórico de ordens) e handlers (handleCallBox,
          handleCancelBox, handleSetPace, setCommandBoxCompound) permanecem
          exatamente os mesmos. */}
      {/* PIT-DECISION-NATIVE-03 (24/11/2026) — o dono homologou a ABERTURA, mas
              "não consigo sair desta tela... antes clicava num X no canto direito
              superior": com conteúdo mais alto que a viewport, o controle de sair
              ficava fora da tela. PEDIDO LITERAL: "redimensionar, permitir rolagem
              e um botão de ok". Padrão da camada (todas as 7):
              a) wrapper h-full flex flex-col — nunca min-h-full (o sticky do
                 cabeçalho dentro de um container que cresce além da viewport é
                 empurrado pela própria rolagem do wrapper);
              b) cabeçalho "Fechar" SEMPRE visível (shrink-0, sem rolar);
              c) área central flex-1 min-h-0 overflow-y-auto — o conteúdo rola, o
                 cabeçalho não se move (Histórico de Ordens alcançável);
              d) botão OK/Fechar também no FIM do conteúdo, mesmo handler do
                 cabeçalho. Fechar o box do piloto = só voltar à corrida. */}
      {!!selectedDriverId && (
        <div
          data-testid="driver-box-layer"
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            zIndex: 9999,
            backgroundColor: '#070A0F',
          }}
        >
          {/* Camada h-full flex column: o cabeçalho fica shrink-0 (não rola) e o
              conteúdo rola na área central — nunca rolar a camada inteira. */}
          <div className="h-full flex flex-col min-w-[320px]">
            <div
              className="sticky top-0 z-10 shrink-0 flex items-center gap-2 px-3 py-2 border-b border-border/60 bg-[#070A0F]"
              style={{ paddingTop: 'max(0.5rem, env(safe-area-inset-top))' }}
            >
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setSelectedDriverId(null)}
                className="shrink-0 h-8 gap-1 text-[11px] font-mono"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                Fechar
              </Button>
              <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground truncate">
                Corrida <span className="text-primary">›</span> Box do piloto
              </span>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto px-3 pb-6 pt-3 w-full max-w-md mx-auto">
              <div className="text-lg flex items-center gap-2">
                {selectedRuntimeDriver && (
                  <>
                    <img
                      src={assetsResolver.driver(selectedRuntimeDriver.driverId)}
                      alt={selectedRuntimeDriver.driverName}
                      className="w-9 h-9 rounded-full object-cover border border-primary/40"
                      onError={(e) => {
                        e.currentTarget.src = assetsResolver.driver('')
                      }}
                    />
                    <div>
                      <span>{selectedRuntimeDriver.driverName}</span>
                      <span className="text-xs text-muted-foreground block font-mono font-normal">
                        Carro #{selectedRuntimeDriver.carIndex || 1} ·{' '}
                        {selectedRuntimeDriver.teamName}
                      </span>
                    </div>
                  </>
                )}
              </div>
              <p className="font-mono text-xs mt-0.5">
                Posição atual: {selectedRuntimeDriver?.currentPosition}º · Gap:{' '}
                {formatRaceGap(selectedRuntimeDriver?.gapToLeaderS || 0)} · Pneu:{' '}
                {selectedRuntimeDriver?.currentCompound} (
                {Math.round(selectedRuntimeDriver?.tyreWearPct || 0)}% desgaste)
              </p>

              {selectedRuntimeDriver && (
                <div className="space-y-4 font-mono text-xs pt-1">
                  {/* COMANDOS DE PIT-STOP (apenas para pilotos da equipe gerenciada) */}
                  {isHumanTeamDriver(selectedRuntimeDriver.driverId) ? (
                    <div className="rounded-xl border border-primary/30 bg-primary/5 p-3 space-y-3">
                      {' '}
                      <div className="flex items-center justify-between">
                        <span className="font-bold flex items-center gap-1.5 text-primary text-xs">
                          <Wrench className="w-4 h-4" /> Chamar para os Boxes
                        </span>
                        {selectedRuntimeDriver.pendingPitStop ? (
                          <Badge
                            variant="outline"
                            className="text-blue-400 border-blue-400/40 bg-blue-500/10"
                          >
                            Pendente: V{selectedRuntimeDriver.pendingPitStop.scheduledLap}
                          </Badge>
                        ) : (
                          <span className="text-[10px] text-muted-foreground">
                            Próxima passagem
                          </span>
                        )}
                      </div>
                      {selectedRuntimeDriver.pendingPitStop ? (
                        <div className="space-y-2">
                          <p className="text-[11px] text-muted-foreground">
                            Pit-stop agendado para a volta{' '}
                            {selectedRuntimeDriver.pendingPitStop.scheduledLap} com pneus{' '}
                            <strong>
                              {COMPOUND_LABEL[selectedRuntimeDriver.pendingPitStop.targetCompound]}
                            </strong>
                            .
                          </p>
                          <Button
                            variant="destructive"
                            size="sm"
                            className="w-full text-xs font-bold"
                            onClick={() => handleCancelBox(selectedRuntimeDriver.driverId)}
                          >
                            <XCircle className="w-4 h-4 mr-1.5" /> Cancelar Parada nos Boxes
                          </Button>
                        </div>
                      ) : (
                        <div className="space-y-2">
                          <div className="flex items-center gap-2">
                            <span className="text-[11px] text-muted-foreground shrink-0">
                              Composto novo:
                            </span>
                            <div className="grid grid-cols-5 gap-1.5 flex-1">
                              {(
                                ['SOFT', 'MEDIUM', 'HARD', 'INTERMEDIATE', 'WET'] as TyreCompound[]
                              ).map((c) => (
                                <button
                                  key={c}
                                  onClick={() => setCommandBoxCompound(c)}
                                  className={`py-1 rounded text-xs font-bold border transition-colors ${
                                    commandBoxCompound === c
                                      ? 'bg-primary text-primary-foreground border-primary'
                                      : 'bg-black/30 text-muted-foreground hover:text-foreground border-border/40'
                                  }`}
                                >
                                  {compoundShort(c)}
                                </button>
                              ))}
                            </div>
                          </div>
                          <Button
                            size="sm"
                            className="w-full text-xs font-bold bg-primary text-primary-foreground"
                            onClick={() =>
                              handleCallBox(selectedRuntimeDriver.driverId, commandBoxCompound)
                            }
                          >
                            <Wrench className="w-4 h-4 mr-1.5" /> Confirmar Box na Volta{' '}
                            {interactiveState.currentSimulatedLap + 1}
                          </Button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="p-3 rounded-lg bg-black/40 border border-border/30 text-muted-foreground text-xs">
                      Piloto adversário: ordens de equipe restritas à sua própria escuderia.
                    </div>
                  )}

                  {/* GESTÃO DE RITMO */}
                  {isHumanTeamDriver(selectedRuntimeDriver.driverId) && (
                    <div className="rounded-xl border border-border/40 bg-card/50 p-3 space-y-2">
                      <span className="font-bold flex items-center gap-1.5 text-xs">
                        <Gauge className="w-4 h-4 text-amber-400" /> Gerenciamento de Ritmo
                      </span>
                      <div className="grid grid-cols-3 gap-1.5">
                        <Button
                          size="sm"
                          variant={
                            selectedRuntimeDriver.currentPaceMode === 'CONSERVATIVE'
                              ? 'default'
                              : 'outline'
                          }
                          onClick={() =>
                            handleSetPace(selectedRuntimeDriver.driverId, 'CONSERVATIVE')
                          }
                          className="text-xs flex-col h-auto py-2"
                        >
                          <Shield className="w-4 h-4 text-emerald-400 mb-0.5" />
                          <span>Poupar Pneus</span>
                          <span className="text-[9px] text-muted-foreground font-normal">
                            -25% desgaste
                          </span>
                        </Button>
                        <Button
                          size="sm"
                          variant={
                            selectedRuntimeDriver.currentPaceMode === 'BALANCED'
                              ? 'default'
                              : 'outline'
                          }
                          onClick={() => handleSetPace(selectedRuntimeDriver.driverId, 'BALANCED')}
                          className="text-xs flex-col h-auto py-2"
                        >
                          <RotateCcw className="w-4 h-4 text-amber-400 mb-0.5" />
                          <span>Equilibrado</span>
                          <span className="text-[9px] text-muted-foreground font-normal">
                            Compromisso
                          </span>
                        </Button>
                        <Button
                          size="sm"
                          variant={
                            selectedRuntimeDriver.currentPaceMode === 'AGGRESSIVE'
                              ? 'default'
                              : 'outline'
                          }
                          onClick={() =>
                            handleSetPace(selectedRuntimeDriver.driverId, 'AGGRESSIVE')
                          }
                          className="text-xs flex-col h-auto py-2"
                        >
                          <Zap className="w-4 h-4 text-red-400 mb-0.5" />
                          <span>Modo Ataque</span>
                          <span className="text-[9px] text-muted-foreground font-normal">
                            +ritmo, +desgaste
                          </span>
                        </Button>
                      </div>
                    </div>
                  )}

                  {/* HISTÓRICO DE ORDENS EXPEDIDAS */}
                  <div className="rounded-xl border border-border/30 bg-black/30 p-3 space-y-2">
                    <span className="font-bold text-xs block text-muted-foreground">
                      Histórico de Ordens
                    </span>
                    <div className="max-h-28 overflow-y-auto space-y-1 text-[10px]">
                      {interactiveState.commands.filter(
                        (c) => c.driverId === selectedRuntimeDriver.driverId,
                      ).length === 0 ? (
                        <p className="text-muted-foreground text-center py-2">
                          Nenhum comando emitido ainda.
                        </p>
                      ) : (
                        interactiveState.commands
                          .filter((c) => c.driverId === selectedRuntimeDriver.driverId)
                          .map((cmd) => (
                            <div
                              key={cmd.id}
                              className="flex items-center justify-between p-1.5 rounded bg-black/40 border border-border/20"
                            >
                              <span>
                                V{cmd.createdLap} → V{cmd.targetLap}: {cmd.type}
                              </span>
                              <Badge
                                variant="outline"
                                className={`text-[9px] ${
                                  cmd.status === 'EXECUTED'
                                    ? 'text-emerald-400 border-emerald-400/30'
                                    : cmd.status === 'REJECTED'
                                      ? 'text-red-400 border-red-400/30'
                                      : 'text-amber-400 border-amber-400/30'
                                }`}
                              >
                                {cmd.status}
                              </Badge>
                            </div>
                          ))
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* PIT-DECISION-NATIVE-03: botão OK/Fechar no FIM do conteúdo — pedido
                  literal do dono ("um botão de ok"). Mesmo handler do Fechar do
                  cabeçalho; sair do box NÃO tem efeito esportivo (não resolve
                  parada, não muda ritmo — só volta à corrida). */}
              <Button
                type="button"
                variant="outline"
                onClick={() => setSelectedDriverId(null)}
                className="w-full mt-4 gap-2 font-bold"
              >
                <CheckCircle2 className="w-4 h-4" /> OK — Voltar à corrida
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* RACE-CONTROL-01C2C2B1: MODAL DE CONFIRMAÇÃO DE SUBSTITUIÇÃO DE ASA DIANTEIRA */}
      {/* PIT-DECISION-NATIVE-02: mesmo padrão nativo do box do piloto — sem
          Dialog/Radix/Portal (tela escura no iframe do preview mobile). Style
          inline determinístico (inset:0, zIndex 9999), fundo opaco, cabeçalho
          fixo com Fechar. Handler setPlayerRedFlagRepairDecision e custo
          regulamentar intocados. */}
      {!!pendingWingRepairDriverId && (
        <div
          data-testid="wing-repair-layer"
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            zIndex: 9999,
            backgroundColor: '#070A0F',
          }}
        >
          {/* PIT-DECISION-NATIVE-03: mesma estrutura do box do piloto — camada NÃO
              rola; quem rola é a área central (flex-1 min-h-0 overflow-y-auto).
              O cabeçalho Fechar fica shrink-0 e jamais sai da tela. */}
          <div className="h-full flex flex-col min-w-[320px]">
            <div
              className="sticky top-0 z-10 flex items-center gap-2 px-3 py-2 border-b border-border/60 bg-[#070A0F]/95 backdrop-blur"
              style={{ paddingTop: 'max(0.5rem, env(safe-area-inset-top))' }}
            >
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setPendingWingRepairDriverId(null)}
                className="shrink-0 h-8 gap-1 text-[11px] font-mono"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                Fechar
              </Button>
              <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground truncate">
                Corrida <span className="text-primary">›</span> Bandeira vermelha › Asa dianteira
              </span>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto px-3 pb-6 pt-3 w-full max-w-md mx-auto font-mono">
              {(() => {
                if (!pendingWingRepairDriverId) return null
                const drv = interactiveState.drivers.find(
                  (d) => d.driverId === pendingWingRepairDriverId,
                )
                if (!drv) return null

                const teamKey = drv.teamId || 'TEAM_PLAYER'
                const teamWings = interactiveState.spareWingsInventory?.[teamKey] ?? []
                const targetSpare = teamWings.find(
                  (p) =>
                    p.isAvailable &&
                    (!p.driverId || p.driverId === drv.driverId) &&
                    p.conditionPct >= 90,
                )

                const activeRuleset = interactiveState.rulesetFrozen || getDefaultRuleset()
                const costUsd = activeRuleset.redFlagFrontWingRepairCostUsd ?? 150_000
                const currentDamagePct = drv.damage?.frontWingPct ?? 0

                return (
                  <>
                    <div
                      role="heading"
                      aria-level={2}
                      className="flex items-center gap-2 text-base font-bold text-amber-400"
                    >
                      <Wrench className="w-5 h-5" /> Confirmar Substituição de Asa Dianteira
                    </div>
                    <p className="font-mono text-xs text-muted-foreground">
                      Regulamento Esportivo FIA · Art. 57.4 (Bandeira Vermelha)
                    </p>

                    <div className="space-y-3 text-xs pt-1">
                      <div className="p-3 rounded-lg bg-black/50 border border-border/40 space-y-1.5">
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">Monoposto:</span>
                          <span className="font-bold text-white">
                            {drv.driverShort} ({drv.driverName}) · #{drv.carIndex ?? 1}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">Dano Atual da Asa:</span>
                          <span className="font-bold text-red-400">
                            {Math.round(currentDamagePct)}% de Dano (Saúde{' '}
                            {Math.round(100 - currentDamagePct)}%)
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">Peça Sobressalente:</span>
                          <span className="font-bold text-emerald-400">
                            {targetSpare?.serial || 'Asa Dianteira Reserva Padrão'} (100% nova)
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">Custo Regulamentar:</span>
                          <span className="font-bold text-amber-300">
                            ${costUsd.toLocaleString('pt-BR')} USD
                          </span>
                        </div>
                      </div>

                      <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-200/90 space-y-1">
                        <span className="font-bold flex items-center gap-1 text-amber-300">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> Consequências da
                          Decisão:
                        </span>
                        <ul className="list-disc list-inside space-y-0.5 text-[10px] text-muted-foreground pl-1">
                          <li>
                            A asa avariada será retirada e preservada com{' '}
                            {Math.round(currentDamagePct)}% de dano.
                          </li>
                          <li>A asa nova será instalada com integridade total (100% de saúde).</li>
                          <li>A perda de ritmo aerodinâmico será eliminada na relargada.</li>
                          <li>
                            1 unidade será descontada do inventário de sobressalentes da equipe.
                          </li>
                          <li>
                            A intervenção será executada antes da relargada via recibo canônico
                            idempotente.
                          </li>
                        </ul>
                      </div>

                      <div className="flex justify-end gap-2 pt-2">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setPendingWingRepairDriverId(null)}
                          className="font-bold"
                        >
                          Cancelar
                        </Button>
                        <Button
                          size="sm"
                          onClick={() => {
                            const res = setPlayerRedFlagRepairDecision(
                              interactiveState,
                              drv.driverId,
                              {
                                interventionType: 'FRONT_WING_REPLACEMENT',
                                componentAffected: 'FRONT_WING',
                                targetPartId: targetSpare?.id,
                              },
                            )
                            if (res.error) {
                              toast.error(res.error)
                            } else {
                              setInteractiveState(res.state)
                              toast.success(
                                `${drv.driverShort}: Substituição da asa dianteira confirmada para a relargada!`,
                              )
                            }
                            setPendingWingRepairDriverId(null)
                          }}
                          className="bg-amber-600 hover:bg-amber-700 text-white font-bold gap-1"
                        >
                          <Wrench className="w-3.5 h-3.5" /> Confirmar Troca ($
                          {(costUsd / 1000).toFixed(0)}k)
                        </Button>
                      </div>
                    </div>
                  </>
                )
              })()}
            </div>
          </div>
        </div>
      )}

      {/* CONFIRMAÇÃO FIM */}
      {/* PIT-DECISION-NATIVE-02: mesmo padrão nativo — sem Dialog/Radix/Portal.
          Style inline determinístico (inset:0, zIndex 9999), fundo opaco,
          cabeçalho fixo com Fechar; handleJumpToEnd intocado. */}
      {confirmFinishOpen && (
        <div
          data-testid="jump-to-end-layer"
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            zIndex: 9999,
            backgroundColor: '#070A0F',
          }}
        >
          {/* PIT-DECISION-NATIVE-03: mesma estrutura — rolagem só na área central. */}
          <div className="h-full flex flex-col min-w-[320px]">
            <div
              className="sticky top-0 z-10 flex items-center gap-2 px-3 py-2 border-b border-border/60 bg-[#070A0F]/95 backdrop-blur"
              style={{ paddingTop: 'max(0.5rem, env(safe-area-inset-top))' }}
            >
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setConfirmFinishOpen(false)}
                className="shrink-0 h-8 gap-1 text-[11px] font-mono"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                Fechar
              </Button>
              <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground truncate">
                Corrida <span className="text-primary">›</span> Avanço até o fim
              </span>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto px-3 pb-6 pt-3 w-full max-w-md mx-auto font-mono">
              <div className="flex items-center gap-2" role="heading" aria-level={2}>
                <AlertTriangle className="w-5 h-5 text-amber-400" />
                <h2 className="text-base font-bold text-amber-400">
                  Avançar até o fim da corrida?
                </h2>
              </div>
              <p className="font-mono text-xs text-muted-foreground pt-2 leading-relaxed">
                A simulação computará todas as voltas restantes até a bandeirada (volta {totalLaps}
                ), aplicando as ordens vigentes com consequências reais.
              </p>
              <div className="flex flex-col sm:flex-row justify-end gap-2 pt-4 mt-4 border-t border-border/40">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setConfirmFinishOpen(false)}
                  className="font-semibold"
                >
                  Continuar acompanhando
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={handleJumpToEnd}
                  className="bg-amber-600 hover:bg-amber-700 text-white font-bold"
                >
                  <FastForward className="w-4 h-4 mr-1" /> Ir para o FIM (Bandeirada)
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* RACE-STRATEGY-01 ETAPA 4: DIÁLOGO DE DECISÃO PENDENTE (bloqueia o avanço) */}
      {/* PIT-DECISION-NATIVE-01 (23/11/2026): MESMO BUG e MESMO FIX do
          STRATEGY-GATE-NATIVE-01 (v0.0.819). Este box era um <Dialog> (Radix via
          Portal); no celular (~390px, app em iframe no preview Skip) o Portal
          fixava o conteúdo nas coordenadas do viewport da janela TOP-LEVEL, FORA
          da área visível do iframe — a usuária via só o backdrop escuro sobre a
          corrida, sem conteúdo nem interação ("a tela fica preta e não dá pra
          ver nem fazer nada").
          FIX: nada de Portal/Radix. Camada fixa NATIVA renderizada na própria
          árvore do RaceLivePage, com style inline determinístico (inset:0,
          zIndex 9999) — NÃO classes Tailwind de override, que não corrigem o
          sistema de coordenadas do Portal (lição da v0.0.817). Fundo opaco,
          rolagem vertical própria e cabeçalho fixo com botão Fechar: se a
          camada existe, o conteúdo está visível por construção. Handlers,
          textos, badges e botões dos dois ramos (INCIDENT_ALERT e decisão de
          box) permanecem exatamente os mesmos; InteractivePitStopModal intocado. */}
      {activeDecision && activeDecisionId === activeDecision.id && (
        <div
          data-testid="pit-decision-layer"
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            zIndex: 9999,
            backgroundColor: '#070A0F',
          }}
        >
          {/* PIT-DECISION-NATIVE-03: mesma estrutura — rolagem só na área central. */}
          <div className="h-full flex flex-col min-w-[320px]">
            <div
              className="sticky top-0 z-10 flex items-center gap-2 px-3 py-2 border-b border-border/60 bg-[#070A0F]/95 backdrop-blur"
              style={{ paddingTop: 'max(0.5rem, env(safe-area-inset-top))' }}
            >
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  // INCIDENT-PAUSE-01: o box de alerta só fecha de verdade quando o
                  // jogador confirma ("Entendido"); o X apenas o esconde (banner reaparece).
                  if (activeDecision.type === 'INCIDENT_ALERT') {
                    handleAcknowledgeIncident(activeDecision)
                  } else {
                    dismissedDecisionsRef.current.add(activeDecision.id)
                    setActiveDecisionId(null)
                  }
                }}
                className="shrink-0 h-8 gap-1 text-[11px] font-mono"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                Fechar
              </Button>
              <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground truncate">
                Corrida <span className="text-primary">›</span>{' '}
                {activeDecision.type === 'INCIDENT_ALERT'
                  ? 'Aviso de incidente'
                  : 'Decisão pendente'}
              </span>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto px-3 pb-6 pt-3 w-full max-w-lg mx-auto">
              {activeDecision.type === 'INCIDENT_ALERT' && (
                <>
                  <div
                    className="flex items-center gap-2"
                    role="heading"
                    aria-level={2}
                    data-testid="pit-decision-title"
                  >
                    <AlertTriangle className="w-5 h-5 text-amber-400" />
                    <h2 className="flex items-center gap-2 text-base font-semibold">
                      {activeIncident
                        ? `${activeIncident.driverName} · Volta ${activeIncident.lap} · Setor ${activeIncident.sector}`
                        : activeDecision.title}
                    </h2>
                  </div>
                  <p className="font-mono text-xs text-muted-foreground mt-1">
                    Incidente com piloto da sua equipe durante a sessão.
                  </p>

                  <div className="space-y-3 font-mono text-xs">
                    <div className="rounded-lg bg-black/40 border border-amber-500/30 p-2 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[9px] text-muted-foreground uppercase">
                          Gravidade
                        </span>
                        <span
                          className={`text-[11px] font-bold px-1.5 py-0.5 rounded border ${
                            activeIncident?.severity === 'SEVERE'
                              ? 'text-red-400 border-red-500/50 bg-red-500/10'
                              : activeIncident?.severity === 'MODERATE'
                                ? 'text-amber-400 border-amber-500/50 bg-amber-500/10'
                                : 'text-zinc-300 border-zinc-400/50 bg-zinc-400/10'
                          }`}
                        >
                          {incidentSeverityLabel ?? 'Avaliando'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-[9px] text-muted-foreground uppercase">
                          Consequência
                        </span>
                        <span className="text-[11px] font-bold text-amber-300">
                          {incidentConsequenceLabel ?? activeDecision.reason ?? 'Em avaliação'}
                        </span>
                      </div>
                      {incidentTimeLossS !== null && (
                        <div className="flex items-center justify-between">
                          <span className="text-[9px] text-muted-foreground uppercase">
                            Perda de tempo
                          </span>
                          <span className="text-[11px]">{incidentTimeLossS.toFixed(1)}s</span>
                        </div>
                      )}
                      {incidentPerformancePenaltyS !== null && (
                        <div className="flex items-center justify-between">
                          <span className="text-[9px] text-muted-foreground uppercase">
                            Penalidade de rendimento
                          </span>
                          <span className="text-[11px]">
                            {incidentPerformancePenaltyS.toFixed(1)}s/volta
                          </span>
                        </div>
                      )}
                      {incidentOtherParty && (
                        <div className="text-[10px] text-muted-foreground">
                          {incidentOtherParty}
                        </div>
                      )}
                      {incidentSportRestriction && (
                        <div className="text-[10px] text-muted-foreground">
                          {incidentSportRestriction}
                        </div>
                      )}
                    </div>

                    <p className="text-[11px] text-muted-foreground font-sans">
                      {activeDecision.description}
                    </p>

                    <Button
                      size="sm"
                      onClick={() => handleAcknowledgeIncident(activeDecision)}
                      className="w-full bg-amber-600 hover:bg-amber-700 text-white font-bold"
                    >
                      <CheckCircle2 className="w-4 h-4 mr-1.5" /> Entendido
                    </Button>
                  </div>
                </>
              )}

              {activeDecision.type !== 'INCIDENT_ALERT' && (
                <>
                  <div
                    className="flex items-center gap-2"
                    role="heading"
                    aria-level={2}
                    data-testid="pit-decision-title"
                  >
                    <AlertTriangle className="w-5 h-5 text-amber-400" />
                    <h2 className="flex items-center gap-2 text-base font-semibold">
                      {activeDecision.title}
                    </h2>
                  </div>
                  <p className="font-mono text-xs text-muted-foreground mt-1">
                    {activeDecision.description}
                  </p>

                  <div className="space-y-3 font-mono text-xs">
                    {/* Condição do carro e dos pneus dos dois pilotos da equipe */}
                    <div className="space-y-2">
                      <span className="text-[9px] text-muted-foreground uppercase block">
                        Estado dos monopostos da equipe
                      </span>
                      <div className="grid grid-cols-2 gap-2">
                        {interactiveState.drivers
                          .filter((d) => isHumanTeamDriver(d.driverId))
                          .map((d) => (
                            <div
                              key={d.driverId}
                              className={`rounded-lg bg-black/40 border p-2 ${
                                d.driverId === activeDecision.driverId
                                  ? 'border-primary/60 bg-primary/5'
                                  : 'border-border/30'
                              }`}
                            >
                              <div className="flex items-center justify-between text-[11px] font-bold">
                                <span>
                                  {d.carIndex === 1 ? 'Carro 1' : 'Carro 2'} · {d.driverShort}
                                </span>
                                <span className="text-muted-foreground text-[10px]">
                                  P{d.currentPosition}
                                </span>
                              </div>
                              <div className="text-[10px] mt-1">
                                Pneu{' '}
                                <span className="font-bold">
                                  {COMPOUND_LABEL[d.currentCompound as ReplayCompound]}
                                </span>{' '}
                                · {Math.round(d.tyreWearPct)}% desgaste ({d.tyreAgeLaps} voltas)
                              </div>
                            </div>
                          ))}
                      </div>
                    </div>

                    {/* Condição da pista e radar meteorológico */}
                    <div className="rounded-lg bg-black/40 border border-border/30 p-2">
                      <span className="text-[9px] text-muted-foreground uppercase block">
                        Condições da pista & Radar Meteorológico
                      </span>
                      <span className="font-bold text-xs">
                        {interactiveState.weatherState
                          ? `${interactiveState.weatherState.condition} · ${interactiveState.weatherState.trackWaterDepthMm.toFixed(2)}mm de água · Chuva ${Math.round(interactiveState.weatherState.rainIntensityPct)}%`
                          : 'Monitoramento indisponível'}
                      </span>
                      {interactiveState.weatherState && (
                        <div className="text-[10px] text-muted-foreground space-y-0.5 mt-1">
                          <div>
                            Linha seca:{' '}
                            {Math.round(interactiveState.weatherState.dryLineFormationPct)}% ·
                            Drenagem: {interactiveState.weatherState.drainageRate.toFixed(2)}{' '}
                            mm/volta · Pista {Math.round(interactiveState.weatherState.trackTempC)}
                            °C · Ar {Math.round(interactiveState.weatherState.airTempC)}°C
                          </div>
                          {interactiveState.weatherState.forecastRadar?.forecastMessage && (
                            <div className="text-amber-300 font-sans italic text-[11px] pt-0.5">
                              📡 {interactiveState.weatherState.forecastRadar.forecastMessage}
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Posição e gaps para os adversários */}
                    <div className="rounded-lg bg-black/40 border border-border/30 p-2">
                      <span className="text-[9px] text-muted-foreground uppercase block">
                        Posição em pista
                      </span>
                      <span className="font-bold">
                        {activeDecision.currentPosition ?? decisionRuntime?.currentPosition ?? '—'}º
                        · Gap do líder{' '}
                        {formatRaceGap(
                          activeDecision.gapToLeaderS ?? decisionRuntime?.gapToLeaderS ?? 0,
                        )}
                      </span>
                      {decisionRivals && (
                        <span className="text-[10px] text-muted-foreground block">
                          {decisionRivals.ahead
                            ? `À frente: P${decisionRivals.ahead.position} (+${(decisionRivals.ahead.gapToLeaderS - (activeDecision.gapToLeaderS ?? 0)).toFixed(1)}s)`
                            : 'Líder da corrida'}
                          {decisionRivals.behind
                            ? ` · Atrás: P${decisionRivals.behind.position} (-${((activeDecision.gapToLeaderS ?? 0) - decisionRivals.behind.gapToLeaderS).toFixed(1)}s)`
                            : ''}
                        </span>
                      )}
                    </div>

                    {/* Estratégia planejada (plano pré-corrida confirmado) */}
                    {decisionStrategy && (
                      <div className="rounded-lg bg-black/40 border border-border/30 p-2">
                        <span className="text-[9px] text-muted-foreground uppercase block">
                          Estratégia planejada
                        </span>
                        <div className="flex flex-wrap gap-1.5 mt-1">
                          {decisionStrategy.stints.map((s) => (
                            <span
                              key={s.stintIndex}
                              className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${TYRE_COLORS[s.compound as ReplayCompound]}`}
                            >
                              {s.stintIndex === 0 ? 'Largada' : `Stint ${s.stintIndex}`} · V
                              {s.plannedStartLap} · {compoundShort(s.compound as ReplayCompound)}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Compostos disponíveis no inventário físico */}
                    {activeDecision.availableCompounds &&
                      activeDecision.availableCompounds.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[10px] text-muted-foreground uppercase">
                            Disponíveis no inventário:
                          </span>
                          {activeDecision.availableCompounds.map((c) => (
                            <span
                              key={c}
                              className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${TYRE_COLORS[c as ReplayCompound]}`}
                            >
                              {compoundShort(c as ReplayCompound)}
                            </span>
                          ))}
                        </div>
                      )}

                    {/* TYRE-PICK-JOGO-01 (16/11/2026) — ESCOLHER O JOGO, NÃO SÓ O COMPOSTO.
                    O dono: «não consigo escolher entre os pneus do mesmo tipo, para ver
                    o desgaste». Antes, o painel oferecia "ENTRAR NOS BOXES (SOFT)" e o
                    motor decidia sozinho qual dos jogos SOFT usar. Agora os jogos do
                    composto aparecem aqui com número e desgaste, e o escolhido é
                    enviado em `params.tyreSetId`. */}
                    {decisaoDeParada(activeDecision) && jogosDoPit.length > 0 && (
                      <div className="rounded-lg border border-border/40 bg-black/30 p-2 space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-mono uppercase text-muted-foreground">
                            Jogos de pneu do carro {activeDecision.carIndex}
                          </span>
                          <span className="text-[10px] font-mono text-emerald-400">
                            {jogoSelecionadoId ? 'escolhido' : 'automático (menos gasto)'}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                          {jogosDoPit.map((j) => {
                            const ativo = jogoSelecionadoId === j.setId
                            const desgaste = Math.max(0, Math.round(j.wearPct))
                            const cor =
                              desgaste <= 10
                                ? 'border-emerald-500/60 bg-emerald-500/10'
                                : desgaste <= 40
                                  ? 'border-amber-500/60 bg-amber-500/10'
                                  : 'border-rose-500/60 bg-rose-500/10'
                            return (
                              <button
                                key={j.setId}
                                type="button"
                                onClick={() => setJogoSelecionadoId(ativo ? null : j.setId)}
                                className={`rounded-md border p-1.5 text-left transition-all ${
                                  ativo
                                    ? `${cor} ring-2 ring-primary/60`
                                    : 'border-slate-800 bg-slate-900/70'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-1">
                                  <span className="text-[10px] font-bold text-slate-200">
                                    {compoundShort(j.compound as ReplayCompound)} #{j.setNumber}
                                  </span>
                                  <span className="text-[10px] font-mono font-black text-white">
                                    {desgaste}%
                                  </span>
                                </div>
                                <div className="w-full h-1 rounded-full bg-slate-800 overflow-hidden mt-1">
                                  <div
                                    className={`h-full ${
                                      desgaste <= 10
                                        ? 'bg-emerald-500'
                                        : desgaste <= 40
                                          ? 'bg-amber-400'
                                          : 'bg-rose-500'
                                    }`}
                                    style={{ width: `${Math.max(4, 100 - desgaste)}%` }}
                                  />
                                </div>
                              </button>
                            )
                          })}
                        </div>
                        {jogoSelecionadoId && (
                          <p className="text-[10px] font-mono text-muted-foreground">
                            Vai montar o jogo escolhido. Sem seleção, o sistema usa o menos gasto.
                          </p>
                        )}
                      </div>
                    )}

                    {/* Opções canônicas: ENTRAR NOS BOXES / ADIAR / ALTERAR ESTRATÉGIA */}
                    <div className="grid gap-2 pt-1">
                      {(activeDecision.options ?? []).length > 0 ? (
                        activeDecision.options!.map((opt) => (
                          <Button
                            key={opt.id}
                            size="sm"
                            variant={opt.action === 'BOX_NOW' ? 'default' : 'outline'}
                            onClick={() =>
                              handleResolveDecision(activeDecision, opt.id, jogoSelecionadoId)
                            }
                            className={`w-full text-xs font-bold gap-1.5 ${
                              opt.action === 'BOX_NOW'
                                ? 'bg-primary text-primary-foreground'
                                : opt.action === 'CANCEL_OR_REJECT'
                                  ? 'border-red-500/50 text-red-400 hover:bg-red-500/10'
                                  : ''
                            }`}
                          >
                            {opt.action === 'BOX_NOW' ? (
                              <Wrench className="w-4 h-4" />
                            ) : opt.action === 'DELAY_ONE_LAP' ? (
                              <Timer className="w-4 h-4" />
                            ) : (
                              <XCircle className="w-4 h-4" />
                            )}
                            {opt.label}
                            {opt.compound
                              ? ` (${compoundShort(opt.compound as ReplayCompound)})`
                              : ''}
                          </Button>
                        ))
                      ) : (
                        /* INCIDENT-PAUSE-01: decisão informativa (ex.: INCIDENT_ALERT) sem options:
                       resolução canônica direta no estado local, botão único "Entendido". */
                        <Button
                          size="sm"
                          onClick={() => handleAcknowledgeIncident(activeDecision)}
                          className="w-full bg-amber-600 hover:bg-amber-700 text-white font-bold"
                        >
                          <CheckCircle2 className="w-4 h-4 mr-1.5" /> Entendido
                        </Button>
                      )}
                    </div>
                    {activeDecision.reason && (
                      <p className="text-[10px] text-muted-foreground font-mono">
                        Motivo: {activeDecision.reason}
                      </p>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL INTERATIVO DE PIT-STOP CANÔNICO */}
      {/* RACE-STRATEGY-01: restrito aos dois pilotos da equipe gerenciada (managed_team_id). */}
      {activePitDriver && isHumanTeamDriver(activePitDriver.driverId) && (
        <InteractivePitStopModal
          isOpen={!!activePitDriver}
          driver={activePitDriver}
          teamName={activePitDriver.teamName}
          currentLap={Math.min(Math.ceil(visualLapProgress), totalLaps)}
          availableInventory={interactiveState.playerTyreInventory[activePitDriver.driverId] || []}
          pitStopRecord={currentServingPitRecord}
          otherDriverCurrentSetId={
            interactiveState.drivers.find(
              (d) => d.isPlayerTeam && d.driverId !== activePitDriver.driverId,
            )?.currentTyreSetId
          }
          onConfirmChoice={handleConfirmPitStopModalChoice}
          onContinueRace={handleContinueAfterPitStop}
        />
      )}

      {/* NAVEGAÇÃO PARA O RESULTADO OFICIAL */}
      {isFinished && officialized && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-30">
          <Button
            size="lg"
            onClick={() =>
              navigate(
                isSprintRace
                  ? `/temporada/resultado/${event.id}?mode=sprint`
                  : `/temporada/resultado/${event.id}`,
              )
            }
            className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold shadow-2xl shadow-emerald-600/30 gap-2"
          >
            <Trophy className="w-5 h-5" /> Ver Resultado Oficial
          </Button>
        </div>
      )}

      {/* APEX-RACE-RED-01: MODAL DE CONFIRMAÇÃO OBRIGATÓRIA - FORÇAR RETOMADA */}
      {/* PIT-DECISION-NATIVE-01: mesmo padrão nativo do gate/decisão de box —
          NADA de Dialog/Radix/Portal (tela escura no iframe do preview mobile).
          Style inline determinístico, fundo opaco, cabeçalho fixo com fechar. */}
      {confirmForceRestartOpen && (
        <div
          data-testid="force-restart-layer"
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            zIndex: 9999,
            backgroundColor: '#070A0F',
          }}
        >
          {/* PIT-DECISION-NATIVE-03: mesma estrutura — rolagem só na área central. */}
          <div className="h-full flex flex-col min-w-[320px]">
            <div
              className="sticky top-0 z-10 flex items-center gap-2 px-3 py-2 border-b border-border/60 bg-[#070A0F]/95 backdrop-blur"
              style={{ paddingTop: 'max(0.5rem, env(safe-area-inset-top))' }}
            >
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setConfirmForceRestartOpen(false)}
                className="shrink-0 h-8 gap-1 text-[11px] font-mono"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                Fechar
              </Button>
              <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground truncate">
                Corrida <span className="text-primary">›</span> Bandeira vermelha
              </span>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto px-3 pb-6 pt-3 w-full max-w-md mx-auto font-mono">
              <div
                className="flex items-center gap-2"
                role="heading"
                aria-level={2}
                data-testid="force-restart-title"
              >
                <AlertTriangle className="w-5 h-5 text-amber-400" />
                <h2 className="text-base font-bold text-amber-400">Forçar Retomada da Corrida</h2>
              </div>
              <p className="text-xs text-foreground/90 pt-2 leading-relaxed">
                A pista ainda está em condições perigosas. A retomada forçada ignora a avaliação de
                segurança da pista. Chuva intensa, aquaplanagem, rodadas, colisões e novos abandonos
                podem ocorrer imediatamente.
              </p>
              <div className="flex items-center justify-end gap-2 pt-4 mt-4 border-t border-border/40">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isPersistingTransition}
                  onClick={() => setConfirmForceRestartOpen(false)}
                  className="text-xs font-semibold"
                >
                  Cancelar
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={isPersistingTransition}
                  onClick={executarForcarRetomada}
                  className="bg-amber-600 hover:bg-amber-500 text-black font-bold text-xs"
                >
                  Forçar retomada
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* APEX-RACE-RED-01: MODAL DE CONFIRMAÇÃO OBRIGATÓRIA - INTERROMPER PROVA */}
      {/* PIT-DECISION-NATIVE-01: mesmo padrão nativo — sem Dialog/Radix/Portal. */}
      {confirmTerminateOpen && (
        <div
          data-testid="terminate-race-layer"
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            zIndex: 9999,
            backgroundColor: '#070A0F',
          }}
        >
          {/* PIT-DECISION-NATIVE-03: mesma estrutura — rolagem só na área central. */}
          <div className="h-full flex flex-col min-w-[320px]">
            <div
              className="sticky top-0 z-10 flex items-center gap-2 px-3 py-2 border-b border-border/60 bg-[#070A0F]/95 backdrop-blur"
              style={{ paddingTop: 'max(0.5rem, env(safe-area-inset-top))' }}
            >
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setConfirmTerminateOpen(false)}
                className="shrink-0 h-8 gap-1 text-[11px] font-mono"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                Fechar
              </Button>
              <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground truncate">
                Corrida <span className="text-primary">›</span> Interrupção de prova
              </span>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto px-3 pb-6 pt-3 w-full max-w-md mx-auto font-mono">
              <div
                className="flex items-center gap-2"
                role="heading"
                aria-level={2}
                data-testid="terminate-race-title"
              >
                <XCircle className="w-5 h-5 text-red-400" />
                <h2 className="text-base font-bold text-red-400">
                  Interromper Prova Definitivamente
                </h2>
              </div>
              <p className="text-xs text-foreground/90 pt-2 leading-relaxed">
                Esta decisão encerrará definitivamente a corrida. A classificação será fixada pela
                volta de referência regulamentar e os pontos serão distribuídos conforme o critério
                de corrida suspensa já implementado.
              </p>
              <div className="flex items-center justify-end gap-2 pt-4 mt-4 border-t border-border/40">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isPersistingTransition}
                  onClick={() => setConfirmTerminateOpen(false)}
                  className="text-xs font-semibold"
                >
                  Voltar
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={isPersistingTransition}
                  onClick={executarInterromperProva}
                  className="bg-red-600 hover:bg-red-500 text-white font-bold text-xs"
                >
                  Interromper prova
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ACHADO 2 RACE-STRATEGY-01: CONFIGURAÇÃO ESTRATÉGICA PRÉ-LARGADA OBRIGATÓRIA */}
      {/* STRATEGY-EDITOR-01: o editor de estratégia entra como ABA ao lado do configurador
          clássico — mesma fonte de verdade (strategyDraft/results.strategyPlan), sem nova
          persistência. Desktop: abas lado a lado; mobile ~390px: alternância por carro. */}
      {/*
        STRATEGY-GATE-NATIVE-01 (23/11/2026) — CAUSA-RAIZ P0 (tela escura sem conteúdo):

        O gate era um <Dialog> (Radix via Portal). No preview mobile o Skip embute a
        aplicação num IFRAME; o Portal do Radix fixa o conteúdo em position:fixed em
        coordenadas do VIEWPORT da janela TOP-LEVEL, não do iframe. Em ~390px o
        DialogContent (mesmo com STRATEGY_GATE_DIALOG_CLASSES v0.0.817) cai FORA da área
        visível do iframe — só o backdrop (renderizado dentro do DOM do iframe) aparece.
        A usuária via exatamente isso: página escurecida, zero conteúdo do editor.
        A v0.0.817 não resolveu porque !important corrige a ordem de classes CSS, não o
        sistema de coordenadas do Portal.

        FIX: nada de Portal/Radix aqui. Camada fixa posicionada por style inline
        (inset:0, z-index 9999) — relativa ao viewport do IFRAME, onde a página vive —
        com rolagem própria, cabeçalho fixo e abas. Sem backdrop nenhum: se a camada
        existe, o editor está visível por construção. Mesma fonte de verdade
        (strategyDraft/results.strategyPlan) e mesmo canAccessStage() de sempre.
      */}
      {strategyDialogOpen && (
        <div
          data-testid="strategy-gate-layer"
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            zIndex: 9999,
            backgroundColor: '#070A0F',
          }}
        >
          {/* PIT-DECISION-NATIVE-03: mesma estrutura — rolagem só na área central. */}
          <div className="h-full flex flex-col min-w-[320px]">
            <div
              className="sticky top-0 z-10 flex items-center gap-2 px-3 py-2 border-b border-border/60 bg-[#070A0F]/95 backdrop-blur"
              style={{ paddingTop: 'max(0.5rem, env(safe-area-inset-top))' }}
            >
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setStrategyDialogOpen(false)}
                className="shrink-0 h-8 gap-1 text-[11px] font-mono"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                Voltar
              </Button>
              <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground truncate">
                Corrida <span className="text-primary">›</span> Editor de Estratégia
              </span>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto px-3 pb-6 pt-3 w-full">
              <h2 className="text-lg font-bold flex items-center gap-2">
                <Compass className="w-5 h-5 text-primary" />
                Editor de Estratégia
              </h2>
              <p className="font-mono text-xs text-muted-foreground mt-1 mb-3">
                Defina os stints, voltas de pit e jogos de pneus para os dois pilotos da equipe.
                Esta previsão guia os alertas e janelas de box durante a corrida.
              </p>

              <div className="flex gap-1.5 mb-3">
                <button
                  type="button"
                  onClick={() => setStrategyGateTab('classic')}
                  className={`flex-1 rounded-lg border px-3 py-2 text-xs font-bold transition-colors ${
                    strategyGateTab === 'classic'
                      ? 'border-primary bg-primary/10 text-primary'
                      : 'border-border/50 bg-card/40 text-muted-foreground'
                  }`}
                >
                  Configurador clássico
                </button>
                <button
                  type="button"
                  onClick={() => setStrategyGateTab('editor')}
                  className={`flex-1 rounded-lg border px-3 py-2 text-xs font-bold transition-colors ${
                    strategyGateTab === 'editor'
                      ? 'border-primary bg-primary/10 text-primary'
                      : 'border-border/50 bg-card/40 text-muted-foreground'
                  }`}
                >
                  Editor A/B/C + personalizadas
                </button>
              </div>

              {strategyDriver1 && strategyDriver2 && strategyPreview ? (
                strategyGateTab === 'classic' ? (
                  <RaceStrategyConfigurator
                    preview={strategyPreview}
                    driver1={strategyDriver1}
                    driver2={strategyDriver2}
                    onChange={handleStrategyChange}
                    onChangeStintLap={handleStrategyStintLap}
                    onChangeStintSet={handleStrategyStintSet}
                    onChangeStintCompound={handleStrategyStintCompound}
                    onChangePlannedStops={handleStrategyPlannedStops}
                    onSelectStartingSet={handleSelectStartingSet}
                    onConfirm={handleStrategyConfirm}
                    confirming={strategyConfirming || isPersistingTransition}
                  />
                ) : (
                  <div className="space-y-3">
                    <StrategyEditorPanel
                      preview={strategyPreview}
                      event={liveEvent}
                      isSprint={isSprintRace}
                      draft={strategyDraft ?? strategyPreview.drivers}
                      onApply={handleEditorApply}
                      onBlockedChange={handleEditorBlocked}
                    />
                    <div className="flex justify-end">
                      <Button
                        className="w-full sm:w-auto font-bold gap-2"
                        disabled={
                          strategyConfirming || isPersistingTransition || strategyGateBlocked
                        }
                        onClick={handleStrategyConfirm}
                      >
                        {strategyConfirming || isPersistingTransition
                          ? 'Salvando…'
                          : 'Confirmar estratégia e liberar largada'}
                      </Button>
                    </div>
                  </div>
                )
              ) : (
                <div className="py-8 text-center text-sm font-mono text-muted-foreground">
                  Carregando previsão estratégica dos pilotos...
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* DYN-00B.2c — PAINEL DE DIAGNÓSTICO DA MOVIMENTAÇÃO.
          Componente existente, montado aqui sem alterar o layout: ele é
          `fixed` e retorna `null` quando a porta está desligada, então não
          ocupa espaço nem intercepta cliques na corrida. Abrir NÃO inicia
          captura. */}
      <DiagnosticoMovimentacaoPanel />
    </div>
  )
}
