/**
 * APEX GP Manager 2.0 — Tela Reutilizável de Treino Livre (TL1, TL2, TL3)
 *
 * Funcionalidades completas do Incremento A (RACE-WEEKEND-01A):
 * - Seleção de pilotos e conjuntos físicos de pneus (estoque NÃO reinicia entre sessões)
 * - Configuração de acerto mecânico dos dois carros (asa dianteira/traseira, altura, barra estabilizadora, marchas, freios)
 * - Envio dos pilotos à pista com programas de treinamento (AERODYNAMICS, RACE_PACE, QUALI_SIM, TYRE_TEST)
 * - Monitoramento em tempo real dos tempos de volta, setores (S1, S2, S3), deltas e degradação
 * - Recolhimento aos boxes, rádio com feedback dos pilotos sobre o equilíbrio
 * - Controles de velocidade de simulação (1x, 2x, 4x, Avançar direto ao fim dos 60 min)
 * - Tabela completa de tempos oficial da sessão (leaderboard de todas as 22 equipes / 44 pilotos)
 * - Conclusão canônica da sessão e avanço sequencial para a próxima etapa (TL1 -> TL2 -> TL3 -> Incremento B)
 * - Fallback seguro quando o dado da sessão ainda não carregou (SIM-WEEKEND-DEADLOCK-01):
 *   a página renderiza o box com acerto padrão em vez de quebrar com
 *   "Cannot read properties of undefined (reading 'carSetups')".
 */

import React, { useState, useEffect } from 'react'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Slider } from '@/components/ui/slider'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Progress } from '@/components/ui/progress'
import { Separator } from '@/components/ui/separator'
import {
  Wrench,
  Gauge,
  Play,
  FastForward,
  CheckCircle2,
  ChevronRight,
  Radio,
  Save,
  Timer,
  AlertTriangle,
  Flame,
  Award,
  Layers,
  Sparkles,
  Info,
  CloudRain,
  Thermometer,
  Wind,
  Disc,
  Activity,
} from 'lucide-react'
import { StintEngineeringAnalysisPanel } from '@/components/weekend/StintEngineeringAnalysisPanel'
import { type Circuit, findCanonicalDriver } from '@/data/game'
import type { DriverPracticeFeedback } from '@/services/weekendModel'
import type { SeasonEventRecord } from '@/services/teamManagement'
import type { CareerRecord } from '@/services/career'
import {
  weekendStateService,
  DEFAULT_CAR_SETUP,
  getCircuitIdealSetup,
} from '@/services/weekendStateService'
import { resolveManagedTeamCockpitsFromContracts } from '@/services/weekendGridReconciliation'
import { camberLevelToDegrees } from '@/services/camberPhysicalModel'
import type {
  WeekendProgressState,
  FreePracticeSessionData,
  CarMechanicalSetup,
  PracticeStint,
} from '@/services/weekendModel'
import type { PhysicalTyreSet, TyreCompoundExtended } from '@/services/raceInteractiveModel'
import { toast } from 'sonner'
import { TYRE_COMPOUND_IMAGES } from '@/components/InteractivePitStopModal'

interface FreePracticeSessionPageProps {
  sessionCode: 'TL1' | 'TL2' | 'TL3'
  event: SeasonEventRecord
  career: CareerRecord
  circuit: Circuit
  initialWeekendState: WeekendProgressState
  onCompleteSession: (updatedState: WeekendProgressState) => void
}

export const FreePracticeSessionPage: React.FC<FreePracticeSessionPageProps> = ({
  sessionCode,
  event,
  career,
  circuit,
  initialWeekendState,
  onCompleteSession,
}) => {
  const [weekendState, setWeekendState] = useState<WeekendProgressState>(initialWeekendState)
  // SIM-WEEKEND-DEADLOCK-01: ensurePracticeSession é síncrono e idempotente; a sessão nasce
  // sempre com carSetups/feedback/stints, então inicializamos direto no useState. Se o dado
  // de treino ainda não existir no estado, sessionData fica undefined e a página renderiza
  // um placeholder seguro (early-return) em vez de quebrar com "reading 'carSetups'".
  const [sessionData, setSessionData] = useState<FreePracticeSessionData | undefined>(() => {
    const ensured = weekendStateService.ensurePracticeSession(
      event,
      career,
      sessionCode,
      initialWeekendState,
    )
    return ensured.session
  })

  // Hidrata o ledger async (INJURY-LINEUP-02) fora do caminho de render, sem bloquear a UI
  useEffect(() => {
    weekendStateService
      .hydratePracticeLedger(event, career, weekendState)
      .catch((err) => console.warn('Aviso: ledger de contratos indisponível:', err))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [event.id, career.id])

  // Pilotos da equipe gerenciada
  const managedConfig =
    career.teams_config_frozen?.find((tc) => tc.teamId === career.managed_team_id) ||
    career.teams_config_frozen?.[0]

  // COMMISSIONER-SWAP-BACKFILL-GAP-01: `teams_config_frozen` é RETRATO CONGELADO —
  // não acompanha o swap do Comissário (que só mexe em driver_contracts + grids
  // futuros gravados). A identidade VIGENTE de cada cockpit vem dos contratos
  // driver_contracts ACTIVE da carreira (PRIMARY_1/PRIMARY_2). Resolução async em
  // useEffect; até resolver, usa o congelado (nunca derruba a tela).
  const [contractCockpits, setContractCockpits] = useState<{
    driver1Id?: string
    driver2Id?: string
  }>({})
  useEffect(() => {
    let alive = true
    resolveManagedTeamCockpitsFromContracts(career)
      .then((c) => {
        if (alive) setContractCockpits(c)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [career.id, career.current_year, career.managed_team_id])

  const rawD1Id = contractCockpits.driver1Id || managedConfig?.driver1Id || 'driver_0001'
  const rawD2Id = contractCockpits.driver2Id || managedConfig?.driver2Id || 'driver_0002'

  // Identificação do piloto reserva ativo no TL1 (RESERVE-TL1-01A)
  const isTl1Session = sessionCode === 'TL1'
  const tl1Assignment = weekendState.tl1ReserveAssignment
  const isReserveAssigned =
    isTl1Session &&
    Boolean(tl1Assignment?.selected) &&
    tl1Assignment?.assignedCar != null &&
    Boolean(tl1Assignment?.reserveDriverId)

  const reserveCar = isReserveAssigned ? tl1Assignment?.assignedCar : null
  const reserveDriverId = isReserveAssigned ? tl1Assignment?.reserveDriverId : null
  const reserveDriverObj = reserveDriverId ? findCanonicalDriver(reserveDriverId) : null

  // Identidade efetiva por cockpit na sessão TL1 via serviço centralizado
  const effCar1 = weekendStateService.resolveEffectiveCockpitDriver(
    weekendState,
    sessionCode,
    1,
    rawD1Id,
  )
  const effCar2 = weekendStateService.resolveEffectiveCockpitDriver(
    weekendState,
    sessionCode,
    2,
    rawD2Id,
  )
  const d1Id = effCar1.effectiveDriverId
  const d2Id = effCar2.effectiveDriverId

  const d1Obj = findCanonicalDriver(d1Id)
  const d2Obj = findCanonicalDriver(d2Id)

  // Titulares originais da equipe para referência de crachá
  const primary1Obj = findCanonicalDriver(rawD1Id)
  const primary2Obj = findCanonicalDriver(rawD2Id)

  // Carro selecionado no box (Carro 1 ou Carro 2)
  const [activeCar, setActiveCar] = useState<1 | 2>(1)
  const activeDriverId = activeCar === 1 ? d1Id : d2Id
  const [activeTab, setActiveTab] = useState<'garage' | 'analysis' | 'telemetry' | 'leaderboard'>(
    'garage',
  )

  // Estado do acerto do carro em edição no box (independente por carro)
  const [car1Setup, setCar1Setup] = useState<CarMechanicalSetup>({ ...DEFAULT_CAR_SETUP })
  const [car2Setup, setCar2Setup] = useState<CarMechanicalSetup>({ ...DEFAULT_CAR_SETUP })

  // Feedback individual por carro
  const car1Feedback: DriverPracticeFeedback | undefined = sessionData?.feedback?.car1
  const car2Feedback: DriverPracticeFeedback | undefined = sessionData?.feedback?.car2

  const activeSetup = activeCar === 1 ? car1Setup : car2Setup
  const setActiveSetup = (newSetup: CarMechanicalSetup) => {
    if (activeCar === 1) setCar1Setup(newSetup)
    else setCar2Setup(newSetup)
  }

  // Estado para salvar individualmente o acerto de cada carro
  const [isSavingSetupCar1, setIsSavingSetupCar1] = useState(false)
  const [isSavingSetupCar2, setIsSavingSetupCar2] = useState(false)

  const handleSaveCarSetup = async (targetCar: 1 | 2) => {
    const isCar1 = targetCar === 1
    if (isCar1) setIsSavingSetupCar1(true)
    else setIsSavingSetupCar2(true)

    try {
      const setupToSave = isCar1 ? car1Setup : car2Setup
      const updatedState = weekendStateService.updatePracticeCarSetup(
        weekendState,
        sessionCode,
        targetCar,
        setupToSave,
        circuit,
      )

      setWeekendState(updatedState)
      setSessionData(updatedState.freePracticeData[sessionCode] || sessionData)

      await weekendStateService.saveWeekendState(event.id, updatedState)
      toast.success(`Acerto do Carro #${targetCar} salvo com sucesso!`, {
        description: `Configurações mecânicas persistidas para as próximas saídas de pista.`,
      })
    } catch (err) {
      console.error(`Erro ao salvar acerto do Carro #${targetCar}:`, err)
      toast.error(`Falha ao salvar acerto do Carro #${targetCar}`)
    } finally {
      if (isCar1) setIsSavingSetupCar1(false)
      else setIsSavingSetupCar2(false)
    }
  }

  // Estado para controle de rejeição temporária da proposta pelo usuário na tela
  const [dismissedProposalTimes, setDismissedProposalTimes] = useState<Record<string, string>>({})

  const handleApplyDriverProposal = () => {
    if (!sessionData || !currentFeedback) return
    const proposal = currentFeedback.driverSetupProposal
    if (!proposal) return
    setActiveSetup({ ...proposal.setup })
    // Atualiza também nos dados da sessão para persistência
    const carKey = activeCar === 1 ? 'car1' : 'car2'
    const updatedSession: FreePracticeSessionData = {
      ...sessionData,
      carSetups: {
        ...sessionData.carSetups,
        [carKey]: { ...proposal.setup },
      },
    }
    const updatedState: WeekendProgressState = {
      ...weekendState,
      freePracticeData: {
        ...weekendState.freePracticeData,
        [sessionCode]: updatedSession,
      },
    }
    setSessionData(updatedSession)
    setWeekendState(updatedState)
    weekendStateService.saveWeekendState(event.id, updatedState).catch((e) => {
      console.warn('Erro ao salvar acerto sugerido pelo piloto:', e)
    })
    toast.success('Sugestão aplicada com sucesso!', {
      description: `O acerto mecânico do Carro #${activeCar} foi atualizado conforme a proposta do piloto.`,
    })
  }

  const handleDismissDriverProposal = () => {
    if (!currentFeedback) return
    const proposal = currentFeedback.driverSetupProposal
    if (!proposal) return
    setDismissedProposalTimes((prev) => ({
      ...prev,
      [`${activeCar}_${proposal.proposedAt}`]: proposal.proposedAt,
    }))
    toast.info('Acerto mantido', {
      description: `A proposta do piloto foi descartada. O Carro #${activeCar} continuará com o acerto atual.`,
    })
  }

  // Parâmetros do stint a ser lançado (seleção independente para Carro 1 e Carro 2)
  const [car1TyreSetId, setCar1TyreSetId] = useState<string>('')
  const [car2TyreSetId, setCar2TyreSetId] = useState<string>('')
  const [car1SelectedCompound, setCar1SelectedCompound] = useState<TyreCompoundExtended>('SOFT')
  const [car2SelectedCompound, setCar2SelectedCompound] = useState<TyreCompoundExtended>('SOFT')

  const selectedTyreSetId = activeCar === 1 ? car1TyreSetId : car2TyreSetId
  const setSelectedTyreSetId = (id: string) => {
    if (activeCar === 1) setCar1TyreSetId(id)
    else setCar2TyreSetId(id)
  }

  const selectedCompound = activeCar === 1 ? car1SelectedCompound : car2SelectedCompound
  const setSelectedCompound = (compound: TyreCompoundExtended) => {
    if (activeCar === 1) setCar1SelectedCompound(compound)
    else setCar2SelectedCompound(compound)
  }

  const [targetLaps, setTargetLaps] = useState<number>(6)
  const [selectedProgram, setSelectedProgram] = useState<
    'AERODYNAMICS' | 'RACE_PACE' | 'QUALIFYING_SIM' | 'TYRE_TEST'
  >('AERODYNAMICS')

  // Controle de simulação / envio à pista
  const [isRunningStint, setIsRunningStint] = useState(false)
  const [simSpeed, setSimSpeed] = useState<1 | 2 | 4>(1)
  const [activeRunningStint, setActiveRunningStint] = useState<PracticeStint | null>(null)
  const [liveLapsProgress, setLiveLapsProgress] = useState<number>(0)
  const [isCompleting, setIsCompleting] = useState(false)

  // Inventário de pneus do piloto ativo
  const driverInventory = weekendState.tyreInventory[activeDriverId] || []

  // Auto-selecionar conjunto do composto ativo ao trocar de carro ou composto
  useEffect(() => {
    const setsOfCompound = driverInventory.filter((s) => s.compound === selectedCompound)
    const currentSelectedValid = setsOfCompound.some(
      (s) => s.id === selectedTyreSetId && s.isAvailable !== false && s.lifePct > 0,
    )

    if (!currentSelectedValid) {
      // Prioriza conjunto com melhor vida restante
      const bestAvailable = setsOfCompound
        .filter((s) => s.isAvailable !== false && s.lifePct > 0)
        .sort((a, b) => b.lifePct - a.lifePct)[0]

      if (bestAvailable) {
        setSelectedTyreSetId(bestAvailable.id)
      } else {
        // Se este composto não tiver conjunto disponível, busca em qualquer composto disponível
        const anyAvailable = driverInventory
          .filter((s) => s.isAvailable !== false && s.lifePct > 0)
          .sort((a, b) => b.lifePct - a.lifePct)[0]
        if (anyAvailable) {
          setSelectedCompound(anyAvailable.compound)
          setSelectedTyreSetId(anyAvailable.id)
        } else {
          setSelectedTyreSetId('')
        }
      }
    }
  }, [activeCar, selectedCompound, driverInventory])

  // Feedback do piloto ativo (fallback neutro caso o feedback ainda não exista na sessão)
  const currentFeedback: DriverPracticeFeedback = (activeCar === 1
    ? car1Feedback
    : car2Feedback) || {
    balanceScore: 0,
    driverConfidence: 0,
    setupSweetSpotProgress: 0,
    comments: [],
  }
  const activeCarStints: PracticeStint[] =
    sessionData?.stintsHistory?.[activeCar === 1 ? 'car1' : 'car2'] || []

  // Meteorologia da sessão
  const sessionWeather = event.weather || null
  const weatherCond: 'SECO' | 'CHUVA_LEVE' | 'CHUVA_FORTE' | 'NUBLADO' =
    event.weather?.condition || 'SECO'

  const [stintError, setStintError] = useState<string | null>(null)

  // Ação: Lançar Stint na pista
  const handleLaunchStint = () => {
    if (!selectedTyreSetId) return
    setIsRunningStint(true)
    setLiveLapsProgress(0)
    setStintError(null)

    try {
      // Executa o cálculo físico real
      const { updatedState, stint } = weekendStateService.runPracticeStint(
        weekendState,
        sessionCode,
        activeCar,
        activeDriverId,
        {
          tyreSetId: selectedTyreSetId,
          targetLaps,
          setup: activeSetup,
          program: selectedProgram,
        },
        circuit,
        career,
        weatherCond,
      )

      setActiveRunningStint(stint)
      setWeekendState(updatedState)
      setSessionData(updatedState.freePracticeData[sessionCode] || sessionData)

      // Simula visualmente o progresso das voltas na interface
      let currentLap = 0
      const intervalMs = Math.max(150, 600 / simSpeed)
      const timer = setInterval(() => {
        currentLap++
        setLiveLapsProgress(currentLap)
        if (currentLap >= stint.completedLaps) {
          clearInterval(timer)
          setIsRunningStint(false)
          // Salva persistido no backend
          weekendStateService.saveWeekendState(event.id, updatedState).catch((e) => {
            console.warn('Erro ao salvar progresso do stint no backend:', e)
          })
        }
      }, intervalMs)
    } catch (err: unknown) {
      console.error('Erro ao executar stint de treino:', err)
      const msg = err instanceof Error ? err.message : 'Falha ao executar o stint de treino.'
      setStintError(msg)
      setIsRunningStint(false)
    }
  }

  const [completeError, setCompleteError] = useState<string | null>(null)

  // Ação: Avançar tempo da sessão direto ao final (60 minutos completos)
  const handleSimulateRestOfSession = async () => {
    setIsCompleting(true)
    setCompleteError(null)
    try {
      // Se não fez nenhum stint com um dos carros, faz um stint simulado rápido com setup atual
      let state = { ...weekendState }
      const weatherCond = (event.weather?.condition as never) || 'SECO'

      if ((sessionData?.stintsHistory?.car1?.length ?? 0) === 0) {
        const set1 = state.tyreInventory[d1Id]?.find((s) => s.lifePct > 50)
        if (set1) {
          const res = weekendStateService.runPracticeStint(
            state,
            sessionCode,
            1,
            d1Id,
            { tyreSetId: set1.id, targetLaps: 8, setup: car1Setup, program: 'RACE_PACE' },
            circuit,
            career,
            weatherCond,
          )
          state = res.updatedState
        }
      }

      if ((sessionData?.stintsHistory?.car2?.length ?? 0) === 0) {
        const set2 = state.tyreInventory[d2Id]?.find((s) => s.lifePct > 50)
        if (set2) {
          const res = weekendStateService.runPracticeStint(
            state,
            sessionCode,
            2,
            d2Id,
            { tyreSetId: set2.id, targetLaps: 8, setup: car2Setup, program: 'RACE_PACE' },
            circuit,
            career,
            weatherCond,
          )
          state = res.updatedState
        }
      }

      const finalState = await weekendStateService.completePracticeSession(
        event,
        career,
        sessionCode,
        state,
      )
      setWeekendState(finalState)
      setSessionData(finalState.freePracticeData[sessionCode] || sessionData)
      onCompleteSession(finalState)
    } catch (err: unknown) {
      console.error('Erro ao simular resto da sessão:', err)
      const msg = err instanceof Error ? err.message : 'Falha ao concluir a sessão.'
      setCompleteError(msg)
    } finally {
      setIsCompleting(false)
    }
  }

  // Ação: Concluir sessão e avançar para a próxima etapa da sequência
  const handleCompleteSession = async () => {
    setIsCompleting(true)
    setCompleteError(null)
    try {
      const finalState = await weekendStateService.completePracticeSession(
        event,
        career,
        sessionCode,
        weekendState,
      )
      onCompleteSession(finalState)
    } catch (err: unknown) {
      console.error('Erro ao concluir sessão:', err)
      const msg = err instanceof Error ? err.message : 'Falha ao concluir a sessão.'
      setCompleteError(msg)
    } finally {
      setIsCompleting(false)
    }
  }

  // Formatação de tempos
  const formatTimeS = (timeS: number) => {
    if (!timeS || timeS <= 0 || isNaN(timeS)) return '--:--.---'
    const m = Math.floor(timeS / 60)
    const s = Math.floor(timeS % 60)
    const ms = Math.round((timeS % 1) * 1000)
    return `${m}:${s.toString().padStart(2, '0')}.${ms.toString().padStart(3, '0')}`
  }

  const formatDeltaS = (deltaS: number) => {
    if (deltaS === 0) return 'LÍDER'
    return `+${deltaS.toFixed(3)}s`
  }

  // SIM-WEEKEND-DEADLOCK-01: enquanto ensurePracticeSession (async) não resolve, renderiza
  // um placeholder em vez de quebrar com "Cannot read properties of undefined".
  if (!sessionData) {
    return (
      <div className="max-w-7xl mx-auto pb-12 animate-in fade-in duration-300 space-y-4">
        <Card className="bg-slate-900/60 border-slate-700/60">
          <CardContent className="py-10 flex flex-col items-center justify-center gap-3 text-center">
            <Activity className="h-8 w-8 text-amber-400 animate-pulse" />
            <p className="text-sm font-semibold text-slate-200">
              Preparando{' '}
              {sessionCode === 'TL1'
                ? 'Treino Livre 1'
                : sessionCode === 'TL2'
                  ? 'Treino Livre 2'
                  : 'Treino Livre 3'}
              …
            </p>
            <p className="text-xs text-slate-400">
              Carregando dados da sessão para {event.track_name || circuit.nome || circuit.cidade}.
            </p>
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12 animate-in fade-in duration-300">
      {/* Barra de Status do Treino Livre */}
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 border border-slate-700/60 p-5 rounded-xl shadow-lg">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Badge className="bg-amber-500/20 text-amber-400 border-amber-500/40 font-mono">
              {sessionCode} • 60 MIN
            </Badge>
            <Badge variant="outline" className="text-slate-300 border-slate-700">
              {event.track_name} • {circuit.cidade}
            </Badge>
            {sessionData.completed && (
              <Badge className="bg-emerald-950 text-emerald-400 border-emerald-600">
                SESSÃO CONCLUÍDA
              </Badge>
            )}
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-white flex items-center gap-2.5">
            <Timer className="h-6 w-6 text-amber-400" />
            {sessionData.sessionName}
          </h1>
        </div>

        {/* Painel Compacto de Condições Climáticas da Sessão */}
        <div className="flex flex-wrap items-center gap-2 sm:gap-3 bg-slate-950/70 border border-slate-800/80 px-3.5 py-2 rounded-lg text-xs">
          <div className="flex items-center gap-1.5">
            <CloudRain className="h-4 w-4 text-cyan-400 shrink-0" />
            <span className="text-slate-400 font-medium">Clima:</span>
            <Badge
              variant="outline"
              className={
                weatherCond === 'SECO'
                  ? 'border-emerald-500/40 text-emerald-400 bg-emerald-950/40 font-mono text-[11px]'
                  : weatherCond === 'CHUVA_LEVE' || weatherCond === 'CHUVA_FORTE'
                    ? 'border-blue-500/40 text-blue-400 bg-blue-950/40 font-mono text-[11px]'
                    : 'border-slate-500/40 text-slate-300 bg-slate-800/40 font-mono text-[11px]'
              }
            >
              {weatherCond}
            </Badge>
          </div>

          <div className="h-4 w-px bg-slate-800 hidden sm:block" />

          <div className="flex items-center gap-1.5 text-slate-300">
            <Thermometer className="h-3.5 w-3.5 text-orange-400 shrink-0" />
            <span className="text-slate-400">Ar:</span>
            <span className="font-mono font-bold text-white">
              {sessionWeather?.airTempC != null ? `${sessionWeather.airTempC}°C` : 'Não disponível'}
            </span>
          </div>

          <div className="h-4 w-px bg-slate-800 hidden sm:block" />

          <div className="flex items-center gap-1.5 text-slate-300">
            <Gauge className="h-3.5 w-3.5 text-amber-400 shrink-0" />
            <span className="text-slate-400">Pista:</span>
            <span className="font-mono font-bold text-white">
              {sessionData.trackPhysicalState?.trackTempC != null
                ? `${sessionData.trackPhysicalState.trackTempC}°C`
                : sessionWeather?.trackTempC != null
                  ? `${sessionWeather.trackTempC}°C`
                  : 'Não disponível'}
            </span>
          </div>

          {/* TL-RAIN-FIX-01C1: Indicador de Lâmina d'água física (mm) */}
          <div className="h-4 w-px bg-slate-800 hidden sm:block" />
          <div className="flex items-center gap-1.5 text-slate-300">
            <span className="text-slate-400">Lâmina:</span>
            <span className="font-mono font-bold text-cyan-400">
              {(sessionData.trackPhysicalState?.trackWaterDepthMm ?? 0).toFixed(2)} mm
            </span>
          </div>

          {/* TL-RAIN-FIX-01C1: Indicador de Formação de Linha Seca (%) */}
          <div className="h-4 w-px bg-slate-800 hidden sm:block" />
          <div className="flex items-center gap-1.5 text-slate-300">
            <span className="text-slate-400">Linha Seca:</span>
            <span className="font-mono font-bold text-emerald-400">
              {Math.round(sessionData.trackPhysicalState?.dryLineFormationPct ?? 100)}%
            </span>
          </div>

          {Boolean((sessionWeather as Record<string, unknown> | null)?.rainProbability != null) && (
            <>
              <div className="h-4 w-px bg-slate-800 hidden sm:block" />
              <div className="flex items-center gap-1.5 text-slate-300">
                <span className="text-slate-400">Prob. Chuva:</span>
                <span className="font-mono font-bold text-cyan-400">
                  {String((sessionWeather as Record<string, unknown>).rainProbability)}%
                </span>
              </div>
            </>
          )}

          {Boolean((sessionWeather as Record<string, unknown> | null)?.windSpeedKmh != null) && (
            <>
              <div className="h-4 w-px bg-slate-800 hidden sm:block" />
              <div className="flex items-center gap-1.5 text-slate-300">
                <Wind className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                <span className="font-mono font-semibold text-slate-200">
                  {String((sessionWeather as Record<string, unknown>).windSpeedKmh)} km/h
                </span>
              </div>
            </>
          )}
        </div>

        {/* Controles de Tempo & Conclusão */}
        <div className="flex flex-col items-end gap-2">
          <div className="flex items-center gap-3">
            <div className="bg-slate-950 px-4 py-2 rounded-lg border border-slate-800 text-right">
              <span className="text-xs text-slate-400 block">Tempo Decorrido</span>
              <span className="text-lg font-mono font-bold text-white">
                {sessionData.timeElapsedMinutes} / 60 min
              </span>
            </div>

            {!sessionData.completed ? (
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  className="border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700"
                  onClick={handleSimulateRestOfSession}
                  disabled={isRunningStint || isCompleting}
                >
                  <FastForward className="h-4 w-4 mr-1.5 text-amber-400" />
                  Avançar ao Fim (60 min)
                </Button>

                <Button
                  size="sm"
                  className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold"
                  onClick={handleCompleteSession}
                  disabled={isRunningStint || isCompleting}
                >
                  Concluir {sessionCode}
                  <ChevronRight className="h-4 w-4 ml-1.5" />
                </Button>
              </div>
            ) : (
              <Button
                size="lg"
                className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold"
                onClick={handleCompleteSession}
                disabled={isCompleting}
              >
                Avançar Próxima Etapa
                <ChevronRight className="h-5 w-5 ml-1.5" />
              </Button>
            )}
          </div>
          {completeError && (
            <div className="text-xs text-red-400 font-mono bg-red-950/60 border border-red-500/40 px-3 py-1 rounded">
              {completeError}
            </div>
          )}
        </div>
      </div>

      {/* ============================================================
          APEX-UX-TL-01 · 3.2 — CARDS DOS DOIS CARROS (seletores)

          A prancha coloca os dois carros lado a lado, sempre visíveis, com
          foto, carro lateral e os números da sessão. O card É o seletor: o
          carro ativo fica destacado em ciano.

          TUDO vem de dado real: stints de `sessionData.stintsHistory`,
          voltas de `completedLaps`, melhor volta de `bestLapS` e km de
          `sessionMileageKm`. Sem stint feito, campo ausente vira "—".
          ============================================================ */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {([1, 2] as const).map((carNum) => {
          const stints =
            carNum === 1 ? sessionData.stintsHistory.car1 : sessionData.stintsHistory.car2
          const driverId = carNum === 1 ? d1Id : d2Id
          const driverObj = carNum === 1 ? d1Obj : d2Obj
          const km =
            carNum === 1 ? sessionData.sessionMileageKm.car1 : sessionData.sessionMileageKm.car2
          const voltas = stints.reduce((t, s) => t + (s.completedLaps || 0), 0)
          const melhores = stints
            .map((s) => s.bestLapS)
            .filter((v) => typeof v === 'number' && v > 0) as number[]
          const best = melhores.length ? Math.min(...melhores) : null
          const eAtivo = activeCar === carNum
          const temReserva = isReserveAssigned && reserveCar === carNum

          return (
            <button
              key={carNum}
              type="button"
              onClick={() => setActiveCar(carNum)}
              aria-pressed={eAtivo}
              className={`text-left rounded-xl border p-3 transition-all flex gap-3 items-center ${
                eAtivo
                  ? 'bg-cyan-950/40 border-cyan-500/70 ring-1 ring-cyan-500/40'
                  : 'bg-slate-900/60 border-slate-800 hover:border-slate-700'
              }`}
            >
              <img
                src={assetsResolver.driver(driverId)}
                alt={driverObj?.nome || `Piloto ${carNum}`}
                className="w-14 h-14 rounded-lg object-cover border border-slate-700 bg-slate-950 shrink-0"
                onError={(e) => {
                  e.currentTarget.src = assetsResolver.driver('')
                }}
              />

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span
                    className={`text-[10px] font-mono font-black uppercase tracking-wider px-1.5 py-0.5 rounded ${
                      eAtivo ? 'bg-cyan-500 text-slate-950' : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    Carro #{carNum}
                  </span>
                  <span className="text-sm font-bold text-white truncate">
                    {driverObj?.nome || `Piloto ${carNum}`}
                  </span>
                  {temReserva && (
                    <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-300 border border-indigo-400/50">
                      Reserva
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-4 gap-1.5 mt-1.5 font-mono text-[10px]">
                  <div>
                    <span className="text-slate-500 block uppercase text-[9px]">Stints</span>
                    <span className="text-slate-200 font-bold">{stints.length}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block uppercase text-[9px]">Voltas</span>
                    <span className="text-slate-200 font-bold">{voltas}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block uppercase text-[9px]">Melhor</span>
                    <span className={`font-bold ${best ? 'text-cyan-300' : 'text-slate-500'}`}>
                      {best ? formatTimeS(best) : '—'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block uppercase text-[9px]">Km</span>
                    <span className="text-slate-200 font-bold">{km ?? 0}</span>
                  </div>
                </div>
              </div>

              <img
                src={assetsResolver.teamCar(managedConfig?.teamId || career.managed_team_id)}
                alt={`Carro da equipe ${managedConfig?.teamName || ''}`}
                className="w-24 h-14 object-contain opacity-90 shrink-0 hidden sm:block"
                onError={(e) => {
                  e.currentTarget.style.display = 'none'
                }}
              />
            </button>
          )
        })}
      </div>

      {/* Seletor de Carro (Carro 1 / Carro 2) com crachá de Reserva no TL1 */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-900/60 p-2.5 rounded-xl border border-slate-800">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant={activeCar === 1 ? 'default' : 'ghost'}
            className={activeCar === 1 ? 'bg-amber-600 text-white font-bold' : 'text-slate-400'}
            onClick={() => setActiveCar(1)}
          >
            Carro #1 ({d1Obj?.nome || (managedConfig?.driver1Id ? 'Piloto 1' : 'Principal')})
            {isReserveAssigned && reserveCar === 1 && (
              <Badge className="ml-2 text-[10px] bg-indigo-500/20 text-indigo-300 border-indigo-400/50 uppercase tracking-wider font-bold">
                Piloto Reserva (TL1)
              </Badge>
            )}
            {sessionData.stintsHistory.car1.length > 0 && (
              <Badge variant="outline" className="ml-2 text-xs border-amber-300">
                {sessionData.stintsHistory.car1.length} stints
              </Badge>
            )}
          </Button>

          <Button
            variant={activeCar === 2 ? 'default' : 'ghost'}
            className={activeCar === 2 ? 'bg-amber-600 text-white font-bold' : 'text-slate-400'}
            onClick={() => setActiveCar(2)}
          >
            Carro #2 ({d2Obj?.nome || (managedConfig?.driver2Id ? 'Piloto 2' : 'Secundário')})
            {isReserveAssigned && reserveCar === 2 && (
              <Badge className="ml-2 text-[10px] bg-indigo-500/20 text-indigo-300 border-indigo-400/50 uppercase tracking-wider font-bold">
                Piloto Reserva (TL1)
              </Badge>
            )}
            {sessionData.stintsHistory.car2.length > 0 && (
              <Badge variant="outline" className="ml-2 text-xs border-amber-300">
                {sessionData.stintsHistory.car2.length} stints
              </Badge>
            )}
          </Button>
        </div>

        <div className="text-xs text-slate-400 pr-3 font-mono">
          Km rodados na sessão: Carro 1 ({sessionData.sessionMileageKm.car1} km) • Carro 2 (
          {sessionData.sessionMileageKm.car2} km)
        </div>
      </div>

      {/* Conteúdo Principal em Abas: Box & Configuração / Análise da Engenharia / Stints & Telemetria / Tabela Oficial */}
      <Tabs
        value={activeTab}
        onValueChange={(val) => setActiveTab(val as typeof activeTab)}
        className="space-y-6"
      >
        <TabsList className="bg-slate-900 border border-slate-800 p-1">
          <TabsTrigger value="garage" className="data-[state=active]:bg-slate-800">
            <Wrench className="h-4 w-4 mr-2 text-amber-400" />
            Box do Carro #{activeCar} (Acerto & Pneus)
          </TabsTrigger>
          <TabsTrigger value="analysis" className="data-[state=active]:bg-slate-800">
            <Activity className="h-4 w-4 mr-2 text-cyan-400" />
            Análise da Engenharia (Carro #{activeCar})
            {activeCarStints.length > 0 && (
              <Badge
                variant="outline"
                className="ml-2 text-[10px] border-cyan-400/50 text-cyan-300"
              >
                {activeCarStints.length}
              </Badge>
            )}
          </TabsTrigger>
          <TabsTrigger value="telemetry" className="data-[state=active]:bg-slate-800">
            <Radio className="h-4 w-4 mr-2 text-emerald-400" />
            Stints & Rádio
          </TabsTrigger>
          <TabsTrigger value="leaderboard" className="data-[state=active]:bg-slate-800">
            <Award className="h-4 w-4 mr-2 text-cyan-400" />
            Tabela de Tempos Oficial ({sessionData.leaderboard.length} pilotos)
          </TabsTrigger>
        </TabsList>

        {/* ABA 1: BOX DO CARRO (Configuração de Acerto e Seleção de Pneus) */}
        <TabsContent value="garage" className="space-y-6">
          {/* SEÇÃO PRINCIPAL: ACERTO DO CARRO (CARRO 1 — SETUP e CARRO 2 — SETUP) */}
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800 pb-3">
              <div>
                <h2 className="text-lg font-bold text-white flex items-center gap-2">
                  <Gauge className="h-5 w-5 text-amber-400" />
                  ACERTO DO CARRO (SETUP MECÂNICO)
                </h2>
                <p className="text-xs text-slate-400">
                  Configure individualmente os parâmetros mecânicos dos dois carros para os stints
                  de treino.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant="outline" className="text-xs border-slate-700 text-slate-300">
                  Independência Estrita Carro 1 & Carro 2
                </Badge>
              </div>
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
              {/* CARRO 1 — SETUP */}
              <Card
                className={`border transition-all ${activeCar === 1 ? 'bg-slate-900/90 border-amber-500/60 ring-1 ring-amber-500/30' : 'bg-slate-900/60 border-slate-800'}`}
              >
                <CardHeader className="pb-3 border-b border-slate-800">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <Badge className="bg-amber-500/20 text-amber-400 border-amber-500/40 font-mono">
                          CARRO 1 — SETUP
                        </Badge>
                        {isReserveAssigned && reserveCar === 1 ? (
                          <Badge className="bg-indigo-500/20 text-indigo-300 border-indigo-400/50 uppercase tracking-wider text-[10px] font-bold">
                            Piloto Reserva (TL1)
                          </Badge>
                        ) : null}
                        <span className="text-sm font-bold text-white">
                          {d1Obj?.nome
                            ? d1Obj.nome
                            : isReserveAssigned && reserveCar === 1
                              ? 'Piloto Reserva'
                              : 'Piloto Titular 1'}
                        </span>
                      </div>
                      {isReserveAssigned && reserveCar === 1 && primary1Obj && (
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          Substituindo titular:{' '}
                          <span className="text-slate-300 font-medium">{primary1Obj.nome}</span>{' '}
                          (apenas no TL1)
                        </div>
                      )}
                      <div className="text-xs text-slate-400 mt-1 flex items-center gap-2">
                        <span>
                          Adaptação:{' '}
                          <strong className="text-amber-300 font-mono">
                            {car1Feedback.balanceScore}%
                          </strong>
                        </span>
                        <span>•</span>
                        <span>
                          Confiança:{' '}
                          <strong className="text-emerald-400 font-mono">
                            {car1Feedback.driverConfidence}%
                          </strong>
                        </span>
                        <span>•</span>
                        <span>
                          Stints:{' '}
                          <strong className="text-white font-mono">
                            {sessionData.stintsHistory.car1.length}
                          </strong>
                        </span>
                      </div>
                    </div>
                    <Button
                      size="sm"
                      onClick={() => handleSaveCarSetup(1)}
                      disabled={isRunningStint || isSavingSetupCar1}
                      className="bg-amber-600 hover:bg-amber-500 text-white font-bold text-xs shadow-md"
                    >
                      <Save className="h-3.5 w-3.5 mr-1" />
                      {isSavingSetupCar1 ? 'Salvando...' : 'Salvar Carro 1'}
                    </Button>
                  </div>
                </CardHeader>

                <CardContent className="pt-4 space-y-4">
                  {/* Asa Carro 1 */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-300">
                        Aerodinâmica (Asas Diant./Tras.)
                      </span>
                      <span className="font-mono text-amber-400 font-bold">
                        Nível {car1Setup.aeroWingAngle} / 10
                      </span>
                    </div>
                    <Slider
                      value={[car1Setup.aeroWingAngle]}
                      min={1}
                      max={10}
                      step={1}
                      onValueChange={([val]) =>
                        setCar1Setup((prev) => ({ ...prev, aeroWingAngle: val }))
                      }
                      disabled={isRunningStint}
                    />
                    <div className="flex justify-between text-[10px] text-slate-500">
                      <span>1: Vel. Reta</span>
                      <span className="text-amber-400/80">Efeito Real no Desempenho</span>
                      <span>10: Pressão Curvas</span>
                    </div>
                  </div>

                  {/* Altura Carro 1 */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-300">
                        Suspensão (Altura do Solo / Ride Height)
                      </span>
                      <span className="font-mono text-amber-400 font-bold">
                        Nível {car1Setup.rideHeight} / 10
                      </span>
                    </div>
                    <Slider
                      value={[car1Setup.rideHeight]}
                      min={1}
                      max={10}
                      step={1}
                      onValueChange={([val]) =>
                        setCar1Setup((prev) => ({ ...prev, rideHeight: val }))
                      }
                      disabled={isRunningStint}
                    />
                    <div className="flex justify-between text-[10px] text-slate-500">
                      <span>1: Efeito Solo Baixo</span>
                      <span className="text-amber-400/80">Efeito Real no Desempenho</span>
                      <span>10: Zebras Onduladas</span>
                    </div>
                  </div>

                  {/* Barra Antitorção Carro 1 */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-300">
                        Suspensão (Rigidez Antitorção / ARB)
                      </span>
                      <span className="font-mono text-amber-400 font-bold">
                        Nível {car1Setup.antiRollStiffness} / 10
                      </span>
                    </div>
                    <Slider
                      value={[car1Setup.antiRollStiffness]}
                      min={1}
                      max={10}
                      step={1}
                      onValueChange={([val]) =>
                        setCar1Setup((prev) => ({ ...prev, antiRollStiffness: val }))
                      }
                      disabled={isRunningStint}
                    />
                    <div className="flex justify-between text-[10px] text-slate-500">
                      <span>1: Macia (Tração)</span>
                      <span className="text-amber-400/80">Efeito Real no Desempenho</span>
                      <span>10: Rígida (Agilidade)</span>
                    </div>
                  </div>

                  {/* Marchas Carro 1 */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-300">
                        Câmbio (Relação de Marchas)
                      </span>
                      <span className="font-mono text-amber-400 font-bold">
                        Nível {car1Setup.gearRatioBias} / 10
                      </span>
                    </div>
                    <Slider
                      value={[car1Setup.gearRatioBias]}
                      min={1}
                      max={10}
                      step={1}
                      onValueChange={([val]) =>
                        setCar1Setup((prev) => ({ ...prev, gearRatioBias: val }))
                      }
                      disabled={isRunningStint}
                    />
                    <div className="flex justify-between text-[10px] text-slate-500">
                      <span>1: Curtas (Aceleração)</span>
                      <span className="text-amber-400/80">Efeito Real no Desempenho</span>
                      <span>10: Longas (Velocidade Máxima)</span>
                    </div>
                  </div>

                  {/* Freio Carro 1 */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-300">
                        Distribuição de Freios (Dianteira)
                      </span>
                      <span className="font-mono text-amber-400 font-bold">
                        {car1Setup.brakeBias}%
                      </span>
                    </div>
                    <Slider
                      value={[car1Setup.brakeBias]}
                      min={50}
                      max={65}
                      step={1}
                      onValueChange={([val]) =>
                        setCar1Setup((prev) => ({ ...prev, brakeBias: val }))
                      }
                      disabled={isRunningStint}
                    />
                    <div className="flex justify-between text-[10px] text-slate-500">
                      <span>50%: Neutro</span>
                      <span className="text-amber-400/80">Efeito Real no Desempenho</span>
                      <span>65%: Dianteiro Forte</span>
                    </div>
                  </div>

                  {/* Cambagem Carro 1 */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-300">
                        Geometria de Suspensão (Cambagem)
                      </span>
                      <span className="font-mono text-amber-400 font-bold">
                        Nível {car1Setup.camberAngle ?? 5} (
                        {camberLevelToDegrees(car1Setup.camberAngle ?? 5)
                          .toFixed(2)
                          .replace('.', ',')}
                        °)
                      </span>
                    </div>
                    <Slider
                      value={[car1Setup.camberAngle ?? 5]}
                      min={1}
                      max={10}
                      step={1}
                      onValueChange={([val]) =>
                        setCar1Setup((prev) => ({ ...prev, camberAngle: val }))
                      }
                      disabled={isRunningStint}
                    />
                    <div className="flex justify-between text-[10px] text-slate-500">
                      <span>1: Contato Longitudinal</span>
                      <span className="text-amber-400/80">Aderência Lateral × Área Contato</span>
                      <span>10: Apoio em Curva</span>
                    </div>
                  </div>
                </CardContent>
              </Card>

              {/* CARRO 2 — SETUP */}
              <Card
                className={`border transition-all ${activeCar === 2 ? 'bg-slate-900/90 border-amber-500/60 ring-1 ring-amber-500/30' : 'bg-slate-900/60 border-slate-800'}`}
              >
                <CardHeader className="pb-3 border-b border-slate-800">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <Badge className="bg-amber-500/20 text-amber-400 border-amber-500/40 font-mono">
                          CARRO 2 — SETUP
                        </Badge>
                        {isReserveAssigned && reserveCar === 2 ? (
                          <Badge className="bg-indigo-500/20 text-indigo-300 border-indigo-400/50 uppercase tracking-wider text-[10px] font-bold">
                            Piloto Reserva (TL1)
                          </Badge>
                        ) : null}
                        <span className="text-sm font-bold text-white">
                          {d2Obj?.nome
                            ? d2Obj.nome
                            : isReserveAssigned && reserveCar === 2
                              ? 'Piloto Reserva'
                              : 'Piloto Titular 2'}
                        </span>
                      </div>
                      {isReserveAssigned && reserveCar === 2 && primary2Obj && (
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          Substituindo titular:{' '}
                          <span className="text-slate-300 font-medium">{primary2Obj.nome}</span>{' '}
                          (apenas no TL1)
                        </div>
                      )}
                      <div className="text-xs text-slate-400 mt-1 flex items-center gap-2">
                        <span>
                          Adaptação:{' '}
                          <strong className="text-amber-300 font-mono">
                            {car2Feedback.balanceScore}%
                          </strong>
                        </span>
                        <span>•</span>
                        <span>
                          Confiança:{' '}
                          <strong className="text-emerald-400 font-mono">
                            {car2Feedback.driverConfidence}%
                          </strong>
                        </span>
                        <span>•</span>
                        <span>
                          Stints:{' '}
                          <strong className="text-white font-mono">
                            {sessionData.stintsHistory.car2.length}
                          </strong>
                        </span>
                      </div>
                    </div>
                    <Button
                      size="sm"
                      onClick={() => handleSaveCarSetup(2)}
                      disabled={isRunningStint || isSavingSetupCar2}
                      className="bg-amber-600 hover:bg-amber-500 text-white font-bold text-xs shadow-md"
                    >
                      <Save className="h-3.5 w-3.5 mr-1" />
                      {isSavingSetupCar2 ? 'Salvando...' : 'Salvar Carro 2'}
                    </Button>
                  </div>
                </CardHeader>

                <CardContent className="pt-4 space-y-4">
                  {/* Asa Carro 2 */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-300">
                        Aerodinâmica (Asas Diant./Tras.)
                      </span>
                      <span className="font-mono text-amber-400 font-bold">
                        Nível {car2Setup.aeroWingAngle} / 10
                      </span>
                    </div>
                    <Slider
                      value={[car2Setup.aeroWingAngle]}
                      min={1}
                      max={10}
                      step={1}
                      onValueChange={([val]) =>
                        setCar2Setup((prev) => ({ ...prev, aeroWingAngle: val }))
                      }
                      disabled={isRunningStint}
                    />
                    <div className="flex justify-between text-[10px] text-slate-500">
                      <span>1: Vel. Reta</span>
                      <span className="text-amber-400/80">Efeito Real no Desempenho</span>
                      <span>10: Pressão Curvas</span>
                    </div>
                  </div>

                  {/* Altura Carro 2 */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-300">
                        Suspensão (Altura do Solo / Ride Height)
                      </span>
                      <span className="font-mono text-amber-400 font-bold">
                        Nível {car2Setup.rideHeight} / 10
                      </span>
                    </div>
                    <Slider
                      value={[car2Setup.rideHeight]}
                      min={1}
                      max={10}
                      step={1}
                      onValueChange={([val]) =>
                        setCar2Setup((prev) => ({ ...prev, rideHeight: val }))
                      }
                      disabled={isRunningStint}
                    />
                    <div className="flex justify-between text-[10px] text-slate-500">
                      <span>1: Efeito Solo Baixo</span>
                      <span className="text-amber-400/80">Efeito Real no Desempenho</span>
                      <span>10: Zebras Onduladas</span>
                    </div>
                  </div>

                  {/* Barra Antitorção Carro 2 */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-300">
                        Suspensão (Rigidez Antitorção / ARB)
                      </span>
                      <span className="font-mono text-amber-400 font-bold">
                        Nível {car2Setup.antiRollStiffness} / 10
                      </span>
                    </div>
                    <Slider
                      value={[car2Setup.antiRollStiffness]}
                      min={1}
                      max={10}
                      step={1}
                      onValueChange={([val]) =>
                        setCar2Setup((prev) => ({ ...prev, antiRollStiffness: val }))
                      }
                      disabled={isRunningStint}
                    />
                    <div className="flex justify-between text-[10px] text-slate-500">
                      <span>1: Macia (Tração)</span>
                      <span className="text-amber-400/80">Efeito Real no Desempenho</span>
                      <span>10: Agilidade</span>
                    </div>
                  </div>

                  {/* Marchas Carro 2 */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-300">
                        Câmbio (Relação de Marchas)
                      </span>
                      <span className="font-mono text-amber-400 font-bold">
                        Nível {car2Setup.gearRatioBias} / 10
                      </span>
                    </div>
                    <Slider
                      value={[car2Setup.gearRatioBias]}
                      min={1}
                      max={10}
                      step={1}
                      onValueChange={([val]) =>
                        setCar2Setup((prev) => ({ ...prev, gearRatioBias: val }))
                      }
                      disabled={isRunningStint}
                    />
                    <div className="flex justify-between text-[10px] text-slate-500">
                      <span>1: Curtas (Aceleração)</span>
                      <span className="text-amber-400/80">Efeito Real no Desempenho</span>
                      <span>10: Longas (Velocidade Máxima)</span>
                    </div>
                  </div>

                  {/* Freio Carro 2 */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-300">
                        Distribuição de Freios (Dianteira)
                      </span>
                      <span className="font-mono text-amber-400 font-bold">
                        {car2Setup.brakeBias}%
                      </span>
                    </div>
                    <Slider
                      value={[car2Setup.brakeBias]}
                      min={50}
                      max={65}
                      step={1}
                      onValueChange={([val]) =>
                        setCar2Setup((prev) => ({ ...prev, brakeBias: val }))
                      }
                      disabled={isRunningStint}
                    />
                    <div className="flex justify-between text-[10px] text-slate-500">
                      <span>50%: Neutro</span>
                      <span className="text-amber-400/80">Efeito Real no Desempenho</span>
                      <span>65%: Dianteiro Forte</span>
                    </div>
                  </div>

                  {/* Cambagem Carro 2 */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-300">
                        Geometria de Suspensão (Cambagem)
                      </span>
                      <span className="font-mono text-amber-400 font-bold">
                        Nível {car2Setup.camberAngle ?? 5} (
                        {camberLevelToDegrees(car2Setup.camberAngle ?? 5)
                          .toFixed(2)
                          .replace('.', ',')}
                        °)
                      </span>
                    </div>
                    <Slider
                      value={[car2Setup.camberAngle ?? 5]}
                      min={1}
                      max={10}
                      step={1}
                      onValueChange={([val]) =>
                        setCar2Setup((prev) => ({ ...prev, camberAngle: val }))
                      }
                      disabled={isRunningStint}
                    />
                    <div className="flex justify-between text-[10px] text-slate-500">
                      <span>1: Contato Longitudinal</span>
                      <span className="text-amber-400/80">Aderência Lateral × Área Contato</span>
                      <span>10: Apoio em Curva</span>
                    </div>
                  </div>
                </CardContent>
              </Card>
            </div>
          </div>

          {/* ÁREA DE OPERAÇÃO DO BOX DO CARRO SELECIONADO & PREPARAÇÃO DE STINT */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 pt-2">
            {/* Coluna 1 & 2: Proposta do Piloto & Resumo Comparativo */}
            <Card className="lg:col-span-2 bg-slate-900/80 border-slate-800">
              <CardHeader className="pb-3 border-b border-slate-800">
                <CardTitle className="text-base font-bold text-white flex items-center justify-between">
                  <span className="flex items-center gap-2">
                    <Gauge className="h-5 w-5 text-amber-400" />
                    Orientação do Piloto & Comparativo de Stints — Carro #{activeCar}
                  </span>
                  <Badge variant="outline" className="text-xs text-amber-400 border-amber-500/30">
                    Adaptação Atual: {currentFeedback.balanceScore}%
                  </Badge>
                </CardTitle>
                <CardDescription className="text-xs text-slate-400">
                  Acompanhe as propostas dinâmicas de telemetria do piloto e o histórico comparativo
                  dos acertos utilizados nos stints anteriores.
                </CardDescription>
              </CardHeader>

              <CardContent className="pt-6 space-y-6">
                {/* Proposta Concreta de Acerto do Piloto / Engenheiro */}
                {currentFeedback.driverSetupProposal &&
                  !dismissedProposalTimes[
                    `${activeCar}_${currentFeedback.driverSetupProposal.proposedAt}`
                  ] && (
                    <div className="p-4 bg-gradient-to-r from-amber-950/40 via-amber-900/20 to-slate-950 border border-amber-500/50 rounded-xl space-y-3.5 shadow-md">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-2">
                          <div className="p-1.5 rounded-lg bg-amber-500/20 text-amber-400">
                            <Sparkles className="h-5 w-5" />
                          </div>
                          <div>
                            <h4 className="text-sm font-bold text-white flex items-center gap-2">
                              Sugestão de Acerto do Piloto — Carro #{activeCar}
                              <Badge
                                variant="outline"
                                className="text-[10px] text-amber-400 border-amber-500/40"
                              >
                                Confiança: {currentFeedback.driverSetupProposal.confidencePct}%
                              </Badge>
                            </h4>
                            <p className="text-xs text-slate-300 italic mt-0.5">
                              "{currentFeedback.driverSetupProposal.driverComments}"
                            </p>
                          </div>
                        </div>
                      </div>

                      {/* Parâmetros Concretos da Proposta */}
                      <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 pt-1 text-center font-mono text-xs">
                        <div className="p-2 rounded bg-slate-950/80 border border-slate-800">
                          <span className="text-[10px] text-slate-400 block font-sans">Asa</span>
                          <span className="text-amber-400 font-bold">
                            Nível {currentFeedback.driverSetupProposal.setup.aeroWingAngle}
                          </span>
                          <span className="text-[9px] text-slate-500 block">
                            (atual: {activeSetup.aeroWingAngle})
                          </span>
                        </div>
                        <div className="p-2 rounded bg-slate-950/80 border border-slate-800">
                          <span className="text-[10px] text-slate-400 block font-sans">Altura</span>
                          <span className="text-amber-400 font-bold">
                            Nível {currentFeedback.driverSetupProposal.setup.rideHeight}
                          </span>
                          <span className="text-[9px] text-slate-500 block">
                            (atual: {activeSetup.rideHeight})
                          </span>
                        </div>
                        <div className="p-2 rounded bg-slate-950/80 border border-slate-800">
                          <span className="text-[10px] text-slate-400 block font-sans">
                            Barra Antitorção
                          </span>
                          <span className="text-amber-400 font-bold">
                            Nível {currentFeedback.driverSetupProposal.setup.antiRollStiffness}
                          </span>
                          <span className="text-[9px] text-slate-500 block">
                            (atual: {activeSetup.antiRollStiffness})
                          </span>
                        </div>
                        <div className="p-2 rounded bg-slate-950/80 border border-slate-800">
                          <span className="text-[10px] text-slate-400 block font-sans">
                            Marchas
                          </span>
                          <span className="text-amber-400 font-bold">
                            Nível {currentFeedback.driverSetupProposal.setup.gearRatioBias}
                          </span>
                          <span className="text-[9px] text-slate-500 block">
                            (atual: {activeSetup.gearRatioBias})
                          </span>
                        </div>
                        <div className="p-2 rounded bg-slate-950/80 border border-slate-800">
                          <span className="text-[10px] text-slate-400 block font-sans">
                            Freio Diant.
                          </span>
                          <span className="text-amber-400 font-bold">
                            {currentFeedback.driverSetupProposal.setup.brakeBias}%
                          </span>
                          <span className="text-[9px] text-slate-500 block">
                            (atual: {activeSetup.brakeBias}%)
                          </span>
                        </div>
                        <div className="p-2 rounded bg-slate-950/80 border border-slate-800">
                          <span className="text-[10px] text-slate-400 block font-sans">
                            Cambagem
                          </span>
                          <span className="text-amber-400 font-bold">
                            Nível {currentFeedback.driverSetupProposal.setup.camberAngle ?? 5}
                          </span>
                          <span className="text-[9px] text-slate-500 block">
                            (
                            {camberLevelToDegrees(
                              currentFeedback.driverSetupProposal.setup.camberAngle ?? 5,
                            )
                              .toFixed(2)
                              .replace('.', ',')}
                            °)
                          </span>
                        </div>
                      </div>

                      {/* Botões: Aplicar sugestão do piloto e Manter meu acerto */}
                      <div className="flex flex-wrap items-center justify-end gap-2 pt-1 border-t border-amber-500/20">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={handleDismissDriverProposal}
                          disabled={isRunningStint}
                          className="text-xs text-slate-300 hover:text-white hover:bg-slate-800/80"
                        >
                          Manter meu acerto
                        </Button>
                        <Button
                          size="sm"
                          onClick={handleApplyDriverProposal}
                          disabled={isRunningStint}
                          className="text-xs bg-amber-600 hover:bg-amber-500 text-white font-bold shadow"
                        >
                          <Sparkles className="h-3.5 w-3.5 mr-1.5" />
                          Aplicar sugestão ao Carro #{activeCar}
                        </Button>
                      </div>
                    </div>
                  )}

                {/* Tabela de Comparação de Acertos dos Stints Anteriores deste Carro */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-mono uppercase text-slate-400 block font-semibold">
                      Comparativo de Acertos Anteriores vs. Atual (Carro #{activeCar})
                    </span>
                    <span className="text-[11px] text-slate-500 font-mono">
                      {activeCarStints.length} stints registrados
                    </span>
                  </div>

                  {activeCarStints.length === 0 ? (
                    <div className="p-4 rounded-lg bg-slate-950/60 border border-slate-800 text-center text-xs text-slate-500">
                      Nenhum stint realizado ainda com o Carro #{activeCar}. Os dados comparativos
                      de acerto e ritmo aparecerão aqui após cada saída à pista.
                    </div>
                  ) : (
                    <div className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-950/60">
                      <table className="w-full text-xs text-left">
                        <thead>
                          <tr className="border-b border-slate-800 text-slate-400 font-mono text-[11px]">
                            <th className="py-2 px-2.5">Stint</th>
                            <th className="py-2 px-2.5">Pneu</th>
                            <th className="py-2 px-2 text-center">Asa</th>
                            <th className="py-2 px-2 text-center">Solo</th>
                            <th className="py-2 px-2 text-center">ARB</th>
                            <th className="py-2 px-2 text-center">Câmbio</th>
                            <th className="py-2 px-2 text-center">Freio</th>
                            <th className="py-2 px-2 text-center">Cambagem</th>
                            <th className="py-2 px-2.5 text-right">Melhor Volta</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/60 font-mono">
                          {activeCarStints.map((st, idx) => (
                            <tr key={st.id} className="hover:bg-slate-900/50">
                              <td className="py-2 px-2.5 font-bold text-slate-300">
                                #{idx + 1} ({st.completedLaps}v)
                              </td>
                              <td className="py-2 px-2.5">
                                <Badge
                                  variant="outline"
                                  className="text-[10px] px-1 py-0 h-4 border-slate-700"
                                >
                                  {st.compound}
                                </Badge>
                              </td>
                              <td className="py-2 px-2 text-center text-amber-300">
                                {st.setup.aeroWingAngle}
                              </td>
                              <td className="py-2 px-2 text-center text-amber-300">
                                {st.setup.rideHeight}
                              </td>
                              <td className="py-2 px-2 text-center text-amber-300">
                                {st.setup.antiRollStiffness}
                              </td>
                              <td className="py-2 px-2 text-center text-amber-300">
                                {st.setup.gearRatioBias}
                              </td>
                              <td className="py-2 px-2 text-center text-amber-300">
                                {st.setup.brakeBias}%
                              </td>
                              <td className="py-2 px-2 text-center text-amber-300">
                                N{st.setup.camberAngle ?? 5} (
                                {camberLevelToDegrees(st.setup.camberAngle ?? 5)
                                  .toFixed(2)
                                  .replace('.', ',')}
                                °)
                              </td>
                              <td className="py-2 px-2.5 text-right text-emerald-400 font-bold">
                                {formatTimeS(st.bestLapS || 0)}
                              </td>
                            </tr>
                          ))}
                          {/* Linha do Setup Atual */}
                          <tr className="bg-amber-950/20 text-white font-semibold">
                            <td className="py-2 px-2.5 text-amber-400">Atual (Próx.)</td>
                            <td className="py-2 px-2.5 text-slate-400">{selectedCompound}</td>
                            <td className="py-2 px-2 text-center text-amber-400 font-bold">
                              {activeSetup.aeroWingAngle}
                            </td>
                            <td className="py-2 px-2 text-center text-amber-400 font-bold">
                              {activeSetup.rideHeight}
                            </td>
                            <td className="py-2 px-2 text-center text-amber-400 font-bold">
                              {activeSetup.antiRollStiffness}
                            </td>
                            <td className="py-2 px-2 text-center text-amber-400 font-bold">
                              {activeSetup.gearRatioBias}
                            </td>
                            <td className="py-2 px-2 text-center text-amber-400 font-bold">
                              {activeSetup.brakeBias}%
                            </td>
                            <td className="py-2 px-2 text-center text-amber-400 font-bold">
                              N{activeSetup.camberAngle ?? 5} (
                              {camberLevelToDegrees(activeSetup.camberAngle ?? 5)
                                .toFixed(2)
                                .replace('.', ',')}
                              °)
                            </td>
                            <td className="py-2 px-2.5 text-right text-slate-400 italic">
                              A executar
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {/* Resumo de Eficácia Técnica */}
                <div className="p-3 rounded-lg bg-slate-950 border border-slate-800/80 text-xs text-slate-400 flex items-start gap-2.5">
                  <Info className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-semibold text-slate-200">
                      Impacto Real no Desempenho:
                    </span>{' '}
                    Os 6 parâmetros de acerto mecânico (Asa, Altura, Rigidez Antitorção, Câmbio,
                    Distribuição de Freios e Cambagem) influenciam diretamente o delta de tempo de
                    volta do treino (até 0.800s por volta em relação ao ponto ideal do circuito) e
                    alimentam a preparação técnica do carro para Classificação e Corrida.
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Coluna 3: Inventário Físico de Pneus & Lançador de Stint */}
            <div className="space-y-6">
              {/* Painel de Seleção e Gerenciamento de Pneus no TL1 (TL1-PNEUS-SETUP-01A) */}
              <Card className="bg-slate-900/80 border-slate-800">
                <CardHeader className="pb-3 border-b border-slate-800">
                  <CardTitle className="text-sm font-bold text-white flex items-center justify-between">
                    <span className="flex items-center gap-2">
                      <Disc className="h-4 w-4 text-amber-400" />
                      Pneus do Carro #{activeCar} (
                      {activeCar === 1
                        ? d1Obj?.sobrenome || 'Piloto 1'
                        : d2Obj?.sobrenome || 'Piloto 2'}
                      )
                    </span>
                    <Badge variant="secondary" className="text-[10px]">
                      {
                        driverInventory.filter((s) => s.isAvailable !== false && s.lifePct > 0)
                          .length
                      }{' '}
                      / {driverInventory.length} DISPONÍVEIS
                    </Badge>
                  </CardTitle>
                  <CardDescription className="text-xs text-slate-400">
                    Selecione o composto e o conjunto físico específico para o stint deste carro.
                  </CardDescription>
                </CardHeader>

                <CardContent className="pt-4 space-y-4">
                  {/* Seletor de Composto (Soft, Medium, Hard, Intermediate, Wet) */}
                  <div className="space-y-2">
                    <label className="text-xs font-mono uppercase text-slate-400 block font-semibold">
                      1. Composto Selecionado
                    </label>
                    <div className="grid grid-cols-5 gap-1.5">
                      {(
                        [
                          {
                            id: 'SOFT',
                            label: 'SOFT',
                            color: 'border-red-500 bg-red-950/30 text-red-400',
                            active: 'border-red-500 bg-red-600/20 text-white ring-1 ring-red-500',
                          },
                          {
                            id: 'MEDIUM',
                            label: 'MED',
                            color: 'border-amber-500 bg-amber-950/30 text-amber-400',
                            active:
                              'border-amber-500 bg-amber-600/20 text-white ring-1 ring-amber-500',
                          },
                          {
                            id: 'HARD',
                            label: 'HARD',
                            color: 'border-slate-400 bg-slate-900 text-slate-200',
                            active: 'border-white bg-slate-700/50 text-white ring-1 ring-white',
                          },
                          {
                            id: 'INTERMEDIATE',
                            label: 'INT',
                            color: 'border-emerald-500 bg-emerald-950/30 text-emerald-400',
                            active:
                              'border-emerald-500 bg-emerald-600/20 text-white ring-1 ring-emerald-500',
                          },
                          {
                            id: 'WET',
                            label: 'WET',
                            color: 'border-blue-500 bg-blue-950/30 text-blue-400',
                            active:
                              'border-blue-500 bg-blue-600/20 text-white ring-1 ring-blue-500',
                          },
                        ] as const
                      ).map((comp) => {
                        const isChosen = selectedCompound === comp.id
                        const countAvail = driverInventory.filter(
                          (s) => s.compound === comp.id && s.isAvailable !== false && s.lifePct > 0,
                        ).length

                        return (
                          <button
                            key={comp.id}
                            type="button"
                            disabled={isRunningStint}
                            onClick={() => setSelectedCompound(comp.id)}
                            className={`flex flex-col items-center justify-center p-1.5 rounded-lg border text-center transition-all ${
                              isChosen ? comp.active : `${comp.color} opacity-75 hover:opacity-100`
                            }`}
                          >
                            <img
                              src={TYRE_COMPOUND_IMAGES[comp.id]}
                              alt={comp.id}
                              className="h-6 w-6 object-contain mb-1"
                            />
                            <span className="text-[10px] font-bold font-mono">{comp.label}</span>
                            <span className="text-[9px] text-slate-400 font-mono">
                              {countAvail} jgs
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  </div>

                  {/* Conjuntos Físicos Disponíveis daquele Composto */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-mono uppercase text-slate-400 block font-semibold">
                        2. Conjunto Físico ({selectedCompound})
                      </label>
                      <span className="text-[10px] text-slate-400 font-mono">
                        Clique para escolher
                      </span>
                    </div>

                    <div className="space-y-1.5 max-h-52 overflow-y-auto pr-0.5">
                      {driverInventory
                        .filter((s) => s.compound === selectedCompound)
                        .map((set) => {
                          const isSelected = selectedTyreSetId === set.id
                          const isAvail = set.isAvailable !== false && set.lifePct > 0

                          // Cor da vida útil
                          const lifeColor =
                            set.lifePct >= 80
                              ? 'text-emerald-400'
                              : set.lifePct >= 50
                                ? 'text-amber-400'
                                : 'text-red-400'

                          return (
                            <div
                              key={set.id}
                              onClick={() => {
                                if (!isRunningStint && isAvail) {
                                  setSelectedTyreSetId(set.id)
                                }
                              }}
                              className={`flex items-center justify-between p-2.5 rounded-lg border text-xs transition-all ${
                                isSelected
                                  ? 'bg-amber-950/50 border-amber-500 text-white shadow ring-1 ring-amber-500/50 cursor-pointer'
                                  : isAvail
                                    ? 'bg-slate-950/50 border-slate-800 text-slate-300 hover:border-slate-700 cursor-pointer'
                                    : 'bg-slate-950/30 border-slate-900/60 text-slate-500 opacity-50 cursor-not-allowed'
                              }`}
                            >
                              <div className="flex items-center gap-2.5">
                                <div className="flex items-center justify-center w-5 h-5 rounded-full bg-slate-900 border border-slate-700 text-[10px] font-mono font-bold text-white">
                                  {set.setNumber}
                                </div>
                                <div>
                                  <div className="flex items-center gap-1.5">
                                    <span className="font-bold text-white">
                                      Conjunto #{set.id.slice(-4)}
                                    </span>
                                    <Badge
                                      variant="outline"
                                      className={`text-[9px] px-1 py-0 h-4 ${
                                        set.condition === 'NOVO'
                                          ? 'border-emerald-500/40 text-emerald-400'
                                          : set.condition === 'POUCO_USO'
                                            ? 'border-amber-500/40 text-amber-400'
                                            : set.condition === 'USADO'
                                              ? 'border-orange-500/40 text-orange-400'
                                              : 'border-red-500/40 text-red-400'
                                      }`}
                                    >
                                      {set.condition}
                                    </Badge>
                                  </div>
                                  <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                                    {set.lapsUsed} voltas acumuladas • {set.wearPct.toFixed(1)}%
                                    desgaste
                                  </div>
                                </div>
                              </div>

                              <div className="text-right">
                                <span className={`font-mono font-bold ${lifeColor}`}>
                                  {set.lifePct.toFixed(0)}% vida
                                </span>
                                {!isAvail && (
                                  <span className="block text-[9px] text-red-400 font-bold uppercase">
                                    Indisponível
                                  </span>
                                )}
                              </div>
                            </div>
                          )
                        })}

                      {driverInventory.filter((s) => s.compound === selectedCompound).length ===
                        0 && (
                        <div className="p-3 text-center text-xs text-slate-500 bg-slate-950/40 border border-slate-800 rounded-lg">
                          Nenhum conjunto de {selectedCompound} no inventário deste carro.
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Resumo Físico do Conjunto Ativo & Condição da Pista */}
                  {selectedTyreSetId && (
                    <div className="p-3 bg-slate-950 border border-slate-800 rounded-lg text-xs space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-slate-400 font-mono text-[11px]">
                          Conjunto Selecionado p/ Stint:
                        </span>
                        <span className="font-mono font-bold text-amber-400">
                          {selectedCompound} #{selectedTyreSetId.slice(-4)}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-2 text-[11px] font-mono border-t border-slate-800/80 pt-2">
                        <div className="text-slate-400">
                          Lâmina d'água:{' '}
                          <span className="text-cyan-400 font-bold">
                            {(sessionData.trackPhysicalState?.trackWaterDepthMm ?? 0).toFixed(2)} mm
                          </span>
                        </div>
                        <div className="text-slate-400 text-right">
                          Linha Seca:{' '}
                          <span className="text-emerald-400 font-bold">
                            {Math.round(sessionData.trackPhysicalState?.dryLineFormationPct ?? 100)}
                            %
                          </span>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Programa de Treino & Voltas */}
                  <div className="space-y-3 pt-1 border-t border-slate-800">
                    <div className="space-y-1.5">
                      <label className="text-xs text-slate-400 font-medium">
                        Programa de Engenharia
                      </label>
                      <select
                        value={selectedProgram}
                        onChange={(e) => setSelectedProgram(e.target.value as never)}
                        disabled={isRunningStint}
                        className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2 text-xs text-white focus:outline-none focus:border-amber-500"
                      >
                        <option value="AERODYNAMICS">Avaliação Aerodinâmica (Sweet Spot)</option>
                        <option value="RACE_PACE">Ritmo de Corrida (Tanque Cheio)</option>
                        <option value="QUALIFYING_SIM">
                          Simulação de Qualificação (Volta Rápida)
                        </option>
                        <option value="TYRE_TEST">Teste de Degradação de Pneus</option>
                      </select>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex justify-between text-xs">
                        <span className="text-slate-400">Voltas do Stint</span>
                        <span className="font-mono text-white font-bold">{targetLaps} voltas</span>
                      </div>
                      <Slider
                        value={[targetLaps]}
                        min={3}
                        max={12}
                        step={1}
                        onValueChange={([val]) => setTargetLaps(val)}
                        disabled={isRunningStint}
                      />
                    </div>
                  </div>

                  {stintError && (
                    <div className="p-2.5 bg-red-950/60 border border-red-500/50 rounded-lg text-xs text-red-300">
                      {stintError}
                    </div>
                  )}

                  {/* Botão de Confirmação do Conjunto e Início do Stint */}
                  <Button
                    className="w-full bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-2.5 text-xs shadow-md"
                    onClick={handleLaunchStint}
                    disabled={isRunningStint || !selectedTyreSetId || sessionData.completed}
                  >
                    {isRunningStint ? (
                      <span className="flex items-center gap-2">
                        <Flame className="h-4 w-4 text-amber-400 animate-spin" />
                        Carro #{activeCar} na pista (Volta {liveLapsProgress}/{targetLaps})...
                      </span>
                    ) : (
                      `Confirmar Conjunto e Iniciar Stint (Carro #${activeCar})`
                    )}
                  </Button>
                </CardContent>
              </Card>
            </div>
          </div>
        </TabsContent>

        {/* ABA: ANÁLISE DA ENGENHARIA APÓS OS STINTS (TL1-PNEUS-SETUP-01B2A) */}
        <TabsContent value="analysis" className="space-y-6">
          <StintEngineeringAnalysisPanel
            sessionData={sessionData}
            activeCar={activeCar}
            driverName={
              activeCar === 1
                ? d1Obj?.nome
                  ? d1Obj.nome
                  : 'Piloto 1'
                : d2Obj?.nome
                  ? d2Obj.nome
                  : 'Piloto 2'
            }
            circuit={circuit}
            onNavigateToSetup={() => setActiveTab('garage')}
          />
        </TabsContent>

        {/* ABA 2: STINTS & FEEDBACK DO PILOTO */}
        <TabsContent value="telemetry" className="space-y-6">
          {/* Se houver stints concluídos, exibe também o resumo de Análise da Engenharia no topo dos stints */}
          {activeCarStints.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                  <Activity className="h-4 w-4 text-cyan-400" />
                  Painel de Engenharia Recente — Carro #{activeCar}
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setActiveTab('analysis')}
                  className="text-xs text-cyan-400 hover:text-cyan-300 hover:bg-slate-800 h-7"
                >
                  Abrir Relatório Completo
                  <ChevronRight className="h-3.5 w-3.5 ml-1" />
                </Button>
              </div>
              <StintEngineeringAnalysisPanel
                sessionData={sessionData}
                activeCar={activeCar}
                driverName={
                  activeCar === 1
                    ? d1Obj?.nome
                      ? d1Obj.nome
                      : 'Piloto 1'
                    : d2Obj?.nome
                      ? d2Obj.nome
                      : 'Piloto 2'
                }
                circuit={circuit}
                onNavigateToSetup={() => setActiveTab('garage')}
              />
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Feedback de Engenharia / Rádio */}
            <Card className="bg-slate-900/80 border-slate-800">
              <CardHeader className="pb-3 border-b border-slate-800">
                <CardTitle className="text-base font-bold text-white flex items-center gap-2">
                  <Radio className="h-5 w-5 text-emerald-400" />
                  Rádio & Feedback — Carro #{activeCar}
                </CardTitle>
              </CardHeader>

              <CardContent className="pt-6 space-y-5">
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-400">Progresso do Acerto (Sweet Spot)</span>
                    <span className="font-mono text-emerald-400 font-bold">
                      {currentFeedback.setupSweetSpotProgress}%
                    </span>
                  </div>
                  <Progress
                    value={currentFeedback.setupSweetSpotProgress}
                    className="h-2 bg-slate-800"
                  />
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-400">Confiança do Piloto com o Carro</span>
                    <span className="font-mono text-amber-400 font-bold">
                      {currentFeedback.driverConfidence}%
                    </span>
                  </div>
                  <Progress value={currentFeedback.driverConfidence} className="h-2 bg-slate-800" />
                </div>

                <Separator className="bg-slate-800" />

                {/* Mensagens de rádio */}
                <div className="space-y-2.5">
                  <span className="text-xs font-semibold text-slate-300 block">
                    Comentários do Piloto:
                  </span>
                  {currentFeedback.comments.map((comm, idx) => (
                    <div
                      key={idx}
                      className="p-3 bg-slate-950/70 border border-slate-800 rounded-lg text-xs text-slate-300 italic"
                    >
                      "{comm}"
                    </div>
                  ))}

                  {currentFeedback.driverSetupProposal && (
                    <div className="p-3 bg-gradient-to-r from-amber-950/40 to-slate-900 border border-amber-800/50 rounded-lg text-xs text-amber-200 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-white flex items-center gap-1.5">
                          <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                          Proposta Concreta do Piloto
                        </span>
                        <Badge
                          variant="outline"
                          className="text-[10px] text-amber-400 border-amber-500/40"
                        >
                          {currentFeedback.driverSetupProposal.confidencePct}% confiança
                        </Badge>
                      </div>
                      <p className="italic text-slate-300">
                        "{currentFeedback.driverSetupProposal.driverComments}"
                      </p>
                      <div className="grid grid-cols-6 gap-1 font-mono text-[11px] text-center pt-1">
                        <div className="p-1 rounded bg-slate-950/80 border border-slate-800">
                          <div className="text-[9px] text-slate-400 font-sans">Asa</div>
                          <div className="font-bold text-amber-300">
                            {currentFeedback.driverSetupProposal.setup.aeroWingAngle}
                          </div>
                        </div>
                        <div className="p-1 rounded bg-slate-950/80 border border-slate-800">
                          <div className="text-[9px] text-slate-400 font-sans">Solo</div>
                          <div className="font-bold text-amber-300">
                            {currentFeedback.driverSetupProposal.setup.rideHeight}
                          </div>
                        </div>
                        <div className="p-1 rounded bg-slate-950/80 border border-slate-800">
                          <div className="text-[9px] text-slate-400 font-sans">Barra</div>
                          <div className="font-bold text-amber-300">
                            {currentFeedback.driverSetupProposal.setup.antiRollStiffness}
                          </div>
                        </div>
                        <div className="p-1 rounded bg-slate-950/80 border border-slate-800">
                          <div className="text-[9px] text-slate-400 font-sans">Câmbio</div>
                          <div className="font-bold text-amber-300">
                            {currentFeedback.driverSetupProposal.setup.gearRatioBias}
                          </div>
                        </div>
                        <div className="p-1 rounded bg-slate-950/80 border border-slate-800">
                          <div className="text-[9px] text-slate-400 font-sans">Freio</div>
                          <div className="font-bold text-amber-300">
                            {currentFeedback.driverSetupProposal.setup.brakeBias}%
                          </div>
                        </div>
                        <div className="p-1 rounded bg-slate-950/80 border border-slate-800">
                          <div className="text-[9px] text-slate-400 font-sans">Camb.</div>
                          <div className="font-bold text-amber-300">
                            {currentFeedback.driverSetupProposal.setup.camberAngle ?? 5}
                          </div>
                        </div>
                      </div>
                      <div className="flex justify-end gap-2 pt-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={handleDismissDriverProposal}
                          disabled={isRunningStint}
                          className="text-xs text-slate-400 hover:text-white"
                        >
                          Manter meu acerto
                        </Button>
                        <Button
                          size="sm"
                          onClick={handleApplyDriverProposal}
                          disabled={isRunningStint}
                          className="text-xs bg-amber-600 hover:bg-amber-500 text-white font-bold"
                        >
                          Aplicar sugestão do piloto
                        </Button>
                      </div>
                    </div>
                  )}

                  {currentFeedback.recommendedAdjustment &&
                    !currentFeedback.driverSetupProposal && (
                      <div className="p-3 bg-amber-950/30 border border-amber-800/40 rounded-lg text-xs text-amber-300 flex items-start gap-2">
                        <Sparkles className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
                        <span>
                          <strong>Recomendação dos Engenheiros:</strong>{' '}
                          {currentFeedback.recommendedAdjustment}
                        </span>
                      </div>
                    )}
                </div>
              </CardContent>
            </Card>

            {/* Histórico de Stints Executados */}
            <Card className="lg:col-span-2 bg-slate-900/80 border-slate-800">
              <CardHeader className="pb-3 border-b border-slate-800">
                <CardTitle className="text-base font-bold text-white flex items-center justify-between">
                  <span>Stints Executados — Carro #{activeCar}</span>
                  <Badge variant="outline" className="text-xs">
                    {activeCar === 1
                      ? sessionData.stintsHistory.car1.length
                      : sessionData.stintsHistory.car2.length}{' '}
                    stints
                  </Badge>
                </CardTitle>
              </CardHeader>

              <CardContent className="pt-6 space-y-4">
                {(activeCar === 1 ? sessionData.stintsHistory.car1 : sessionData.stintsHistory.car2)
                  .length === 0 ? (
                  <div className="text-center py-12 text-slate-500 space-y-2">
                    <Timer className="h-10 w-10 mx-auto text-slate-600 animate-pulse" />
                    <p className="text-sm">
                      Nenhum stint executado ainda nesta sessão para o Carro #{activeCar}.
                    </p>
                    <p className="text-xs">
                      Vá para a aba do Box, configure o acerto e envie o piloto à pista.
                    </p>
                  </div>
                ) : (
                  (activeCar === 1
                    ? sessionData.stintsHistory.car1
                    : sessionData.stintsHistory.car2
                  ).map((stint, sIdx) => (
                    <div
                      key={stint.id}
                      className="bg-slate-950/60 border border-slate-800 rounded-xl p-4 space-y-3"
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <Badge className="bg-slate-800 text-slate-200">Stint #{sIdx + 1}</Badge>
                          <Badge variant="outline" className="border-amber-500/40 text-amber-400">
                            {stint.program}
                          </Badge>
                          {/* RESERVE-TL1-01B1: Snapshot registra o piloto efetivo (reserva no TL1) */}
                          {(() => {
                            const stintDriver = findCanonicalDriver(stint.driverId)
                            const stintName = stintDriver
                              ? stintDriver.nome
                              : stint.driverName || stint.driverId
                            return (
                              <span className="text-xs text-slate-300 font-mono flex items-center gap-1.5">
                                {stintName}
                                {stint.isReserveDriver && (
                                  <Badge className="text-[9px] bg-indigo-500/20 text-indigo-300 border-indigo-400/50 uppercase tracking-wider font-bold">
                                    Reserva (TL1)
                                  </Badge>
                                )}
                              </span>
                            )
                          })()}
                          <span className="text-xs text-slate-400 font-mono">
                            {stint.compound} • {stint.completedLaps} voltas
                          </span>
                        </div>
                        <div className="text-right">
                          <span className="text-xs text-slate-400 block">Melhor Volta</span>
                          <span className="text-sm font-mono font-bold text-emerald-400">
                            {formatTimeS(stint.bestLapS || 0)}
                          </span>
                        </div>
                      </div>

                      {/* Tabela de voltas do stint */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-2 pt-2">
                        {stint.laps.map((lap) => (
                          <div
                            key={lap.lapNumber}
                            className={`p-2 rounded text-center font-mono text-xs border ${
                              lap.lapTimeS === stint.bestLapS
                                ? 'bg-emerald-950/40 border-emerald-500 text-emerald-300'
                                : 'bg-slate-900 border-slate-800 text-slate-300'
                            }`}
                          >
                            <span className="text-[10px] text-slate-500 block">
                              V{lap.lapNumber}
                            </span>
                            <span className="font-bold">{formatTimeS(lap.lapTimeS)}</span>
                            <span className="text-[10px] text-slate-400 block mt-0.5">
                              {lap.tyreWearPct.toFixed(0)}% desg.
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* ABA 3: TABELA DE TEMPOS OFICIAL (LEADERBOARD) */}
        <TabsContent value="leaderboard">
          <Card className="bg-slate-900/80 border-slate-800">
            <CardHeader className="pb-3 border-b border-slate-800">
              <CardTitle className="text-base font-bold text-white flex items-center justify-between">
                <span>Classificação dos Treinos Livres — {sessionData.sessionName}</span>
                <div className="flex items-center gap-3">
                  <span className="text-[11px] font-sans text-slate-400 bg-slate-800/80 px-2 py-0.5 rounded border border-slate-700/60">
                    Adversários: tempos de referência de treino
                  </span>
                  <span className="text-xs font-mono text-slate-400">
                    Total de {sessionData.leaderboard.length} pilotos na pista
                  </span>
                </div>
              </CardTitle>
            </CardHeader>

            <CardContent className="pt-4 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400">
                    <th className="py-2.5 px-3">POS</th>
                    <th className="py-2.5 px-3">PILOTO</th>
                    <th className="py-2.5 px-3">EQUIPE</th>
                    <th className="py-2.5 px-3 text-center">PNEU</th>
                    <th className="py-2.5 px-3 text-center">STATUS / VOLTAS</th>
                    <th className="py-2.5 px-3 text-right">MELHOR VOLTA</th>
                    <th className="py-2.5 px-3 text-right">DIFERENÇA</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 font-mono">
                  {sessionData.leaderboard.map((entry) => {
                    const isManaged = entry.isPlayerTeam
                    const isRef = entry.isSyntheticReference
                    return (
                      <tr
                        key={entry.driverId}
                        className={
                          isManaged
                            ? 'bg-amber-950/30 text-white font-semibold'
                            : 'hover:bg-slate-800/40 text-slate-300'
                        }
                      >
                        <td className="py-2.5 px-3 font-bold text-slate-400">
                          {entry.position === 1 ? (
                            <span className="text-amber-400 font-black">1</span>
                          ) : (
                            entry.position
                          )}
                        </td>
                        <td className="py-2.5 px-3 font-sans">
                          {(() => {
                            const entryDriverId = entry.driverId
                            // No TL1, se a entrada corresponder ao cockpit substituído da equipe gerenciada, exibir reserva
                            const isReplacedDriver1 =
                              isReserveAssigned &&
                              reserveCar === 1 &&
                              (entryDriverId === rawD1Id || entryDriverId === reserveDriverId)
                            const isReplacedDriver2 =
                              isReserveAssigned &&
                              reserveCar === 2 &&
                              (entryDriverId === rawD2Id || entryDriverId === reserveDriverId)
                            const isCarReservedInLeaderboard =
                              isReplacedDriver1 || isReplacedDriver2
                            const displayDriver =
                              isCarReservedInLeaderboard && reserveDriverObj
                                ? reserveDriverObj
                                : findCanonicalDriver(entryDriverId) || null
                            const displayName = displayDriver
                              ? displayDriver.nome
                              : entry.driverName

                            return (
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-bold text-white">{displayName}</span>
                                {isCarReservedInLeaderboard && (
                                  <Badge className="text-[9px] bg-indigo-500/20 text-indigo-300 border-indigo-400/50 uppercase tracking-wider font-bold">
                                    Reserva (TL1)
                                  </Badge>
                                )}
                                {isManaged ? (
                                  <Badge className="text-[10px] bg-amber-500/20 text-amber-300 border-amber-500/40">
                                    SUA EQUIPE
                                  </Badge>
                                ) : isRef ? (
                                  <Badge
                                    variant="outline"
                                    className="text-[9px] text-slate-400 border-slate-700/60 bg-slate-800/40"
                                  >
                                    REFERÊNCIA
                                  </Badge>
                                ) : null}
                              </div>
                            )
                          })()}
                        </td>
                        <td className="py-2.5 px-3 font-sans text-slate-400">{entry.teamName}</td>
                        <td className="py-2.5 px-3 text-center">
                          <Badge variant="outline" className="text-[10px] border-slate-700">
                            {entry.bestCompound}
                          </Badge>
                        </td>
                        <td className="py-2.5 px-3 text-center text-slate-400">
                          {isRef ? (
                            <span title="Tempo de referência do treino (sem consumo de stint)">
                              {entry.lapsCount} v (ref)
                            </span>
                          ) : (
                            <span>{entry.lapsCount} v</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right text-emerald-400 font-bold">
                          {formatTimeS(entry.bestTimeS)}
                        </td>
                        <td className="py-2.5 px-3 text-right text-slate-400">
                          {formatDeltaS(entry.gapToLeaderS)}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  )
}
