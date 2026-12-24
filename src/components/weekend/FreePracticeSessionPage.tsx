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
import { assetsResolver } from '@/services/assetsResolver'
import { camberLevelToDegrees } from '@/services/camberPhysicalModel'
import { weekendStateService } from '@/services/weekendStateService'
import type {
  WeekendProgressState,
  PracticeSessionData,
  PracticeStint,
  DriverPracticeFeedback,
  CarMechanicalSetup,
  PracticeProgram,
  WeekendStageCode,
  SeasonEventRecord,
} from '@/services/weekendModel'
import type { CareerRecord } from '@/services/career'
import type { Circuit } from '@/data/game'
import { findCanonicalDriver } from '@/data/game'
import type { PhysicalTyreSet, TyreCompoundExtended } from '@/services/raceInteractiveModel'
import { toast } from 'sonner'

interface FreePracticeSessionPageProps {
  initialWeekendState: WeekendProgressState
  sessionCode: 'TL1' | 'TL2' | 'TL3'
  event: SeasonEventRecord
  career: CareerRecord
  circuit: Circuit
  onCompleteSession: (updatedState: WeekendProgressState) => void
}

const DEFAULT_CAR_SETUP: CarMechanicalSetup = {
  aeroWingAngle: 5,
  rideHeight: 5,
  antiRollStiffness: 5,
  gearRatioBias: 5,
  brakeBias: 50,
  camberAngle: 5,
}

const COMPOUNDS: TyreCompoundExtended[] = ['SOFT', 'MEDIUM', 'HARD', 'INTERMEDIATE', 'WET']

const COMPOUND_LABEL: Record<TyreCompoundExtended, string> = {
  SOFT: 'Soft',
  MEDIUM: 'Medium',
  HARD: 'Hard',
  INTERMEDIATE: 'Inter',
  WET: 'Wet',
}

const PROGRAM_LABEL: Record<PracticeProgram, string> = {
  AERODYNAMICS: 'Avaliação aerodinâmica',
  RACE_PACE: 'Ritmo de corrida',
  QUALIFYING_SIM: 'Simulação de classificação',
  TYRE_TEST: 'Teste de degradação dos pneus',
}

// Cores oficiais dos compostos (padrão Pirelli) — a prancha usa o círculo colorido
const COMPOUND_STYLE: Record<TyreCompoundExtended, { dot: string; ring: string; text: string }> = {
  SOFT: { dot: 'bg-red-500', ring: 'border-red-500', text: 'text-red-400' },
  MEDIUM: { dot: 'bg-yellow-400', ring: 'border-yellow-400', text: 'text-yellow-300' },
  HARD: { dot: 'bg-slate-100', ring: 'border-slate-200', text: 'text-slate-100' },
  INTERMEDIATE: { dot: 'bg-green-500', ring: 'border-green-500', text: 'text-green-400' },
  WET: { dot: 'bg-blue-500', ring: 'border-blue-500', text: 'text-blue-400' },
}

export const FreePracticeSessionPage: React.FC<FreePracticeSessionPageProps> = ({
  initialWeekendState,
  sessionCode,
  event,
  career,
  circuit,
  onCompleteSession,
}) => {
  // O componente é DONO do estado do fim de semana (como no original): nasce do
  // initialWeekendState que o hub passa e evolui aqui dentro. onChangeState e
  // onComplete abaixo são os nomes internos herdados do meu refactor.
  const [weekendState, setWeekendState] = useState<WeekendProgressState>(initialWeekendState)
  const onStateChange = setWeekendState
  const onComplete = () => onCompleteSession(weekendState)
  const managedConfig =
    career.teams_config_frozen?.find((tc) => tc.teamId === career.managed_team_id) ||
    career.teams_config_frozen?.[0]

  // APEX-UX-TL-01: MESMO fallback do weekendStateService.getWeekendState —
  // a config congelada pode não trazer os ids, e o inventário de pneus é
  // gerado sobre driver_0001/driver_0002. Usar '' aqui procurava o estoque
  // numa chave vazia e a tela dizia "sem conjunto" com o estoque cheio.
  const d1Id = managedConfig?.driver1Id || 'driver_0001'
  const d2Id = managedConfig?.driver2Id || 'driver_0002'
  const d1Obj = findCanonicalDriver(d1Id)
  const d2Obj = findCanonicalDriver(d2Id)
  const isReserveAssigned = Boolean(weekendState?.tl1ReserveAssignment)
  const reserveCar = weekendState?.tl1ReserveAssignment?.assignedCar || 1

  // Carro ativo (1 ou 2) — o card do carro é o seletor
  const [activeCar, setActiveCar] = useState<1 | 2>(1)
  const activeDriverId = activeCar === 1 ? d1Id : d2Id

  // Estado local da sessão. O acesso canônico é state.freePracticeData[sessionCode]
  // — NÃO existe getPracticeSessionData. `ensurePracticeSession` garante a sessão
  // (idempotente) e devolve o estado novo; sessionData pode ser undefined na
  // primeira renderização, e a tela tem fallback para esse caso.
  const [sessionData, setSessionData] = useState<PracticeSessionData | undefined>(() => {
    try {
      const ensured = weekendStateService.ensurePracticeSession(
        event,
        career,
        sessionCode,
        weekendState,
      )
      return ensured.session
    } catch {
      return weekendState.freePracticeData[sessionCode]
    }
  })

  useEffect(() => {
    try {
      const ensured = weekendStateService.ensurePracticeSession(
        event,
        career,
        sessionCode,
        weekendState,
      )
      setSessionData(ensured.session)
    } catch {
      setSessionData(weekendState.freePracticeData[sessionCode])
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weekendState, sessionCode])

  // Acertos em edição
  const [car1Setup, setCar1Setup] = useState<CarMechanicalSetup>(
    sessionData?.carSetups?.car1 || { ...DEFAULT_CAR_SETUP },
  )
  const [car2Setup, setCar2Setup] = useState<CarMechanicalSetup>(
    sessionData?.carSetups?.car2 || { ...DEFAULT_CAR_SETUP },
  )
  const activeSetup = activeCar === 1 ? car1Setup : car2Setup
  const setActiveSetup = (newSetup: CarMechanicalSetup) => {
    if (activeCar === 1) setCar1Setup(newSetup)
    else setCar2Setup(newSetup)
  }

  // Pneus e programa do stint
  const driverInventory = weekendState?.tyreInventory?.[activeDriverId] || []
  const [car1TyreSetId, setCar1TyreSetId] = useState<string>('')
  const [car2TyreSetId, setCar2TyreSetId] = useState<string>('')
  const selectedTyreSetId = activeCar === 1 ? car1TyreSetId : car2TyreSetId
  const setSelectedTyreSetId = (id: string) => {
    if (activeCar === 1) setCar1TyreSetId(id)
    else setCar2TyreSetId(id)
  }

  const [car1SelectedCompound, setCar1SelectedCompound] = useState<TyreCompoundExtended>('MEDIUM')
  const [car2SelectedCompound, setCar2SelectedCompound] = useState<TyreCompoundExtended>('MEDIUM')
  const selectedCompound = activeCar === 1 ? car1SelectedCompound : car2SelectedCompound
  const setSelectedCompound = (c: TyreCompoundExtended) => {
    if (activeCar === 1) setCar1SelectedCompound(c)
    else setCar2SelectedCompound(c)
  }

  const [selectedProgram, setSelectedProgram] = useState<PracticeProgram>('AERODYNAMICS')
  const [targetLaps, setTargetLaps] = useState<number>(6)
  const [simSpeed, setSimSpeed] = useState<number>(1)

  // Execução do stint
  const [isRunningStint, setIsRunningStint] = useState(false)
  const [liveLapsProgress, setLiveLapsProgress] = useState(0)
  const [activeRunningStint, setActiveRunningStint] = useState<PracticeStint | null>(null)
  const [stintError, setStintError] = useState<string | null>(null)

  const [isCompleting, setIsCompleting] = useState(false)
  const [completeError, setCompleteError] = useState<string | null>(null)

  const [activeTab, setActiveTab] = useState<'garage' | 'analysis' | 'telemetry' | 'leaderboard'>(
    'garage',
  )

  // Seleciona automaticamente o primeiro jogo de pneu disponível do composto escolhido
  useEffect(() => {
    const doComposto = driverInventory.filter(
      (s) => s.isAvailable && s.compound === selectedCompound,
    )
    if (doComposto.length > 0 && !doComposto.some((s) => s.id === selectedTyreSetId)) {
      setSelectedTyreSetId(doComposto[0].id)
      return
    }
    // Nenhum conjunto deste composto no estoque do piloto: salta para o primeiro
    // composto que exista, para o stint não ficar travado sem opção. A escolha
    // segue sendo do jogador — só evitamos abrir a tela num composto vazio.
    if (doComposto.length === 0) {
      const outro = driverInventory.find((s) => s.isAvailable)
      if (outro && outro.compound !== selectedCompound) setSelectedCompound(outro.compound)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCar, selectedCompound, driverInventory])
  // Feedback do piloto ativo
  const activeCarStints: PracticeStint[] =
    sessionData?.stintsHistory?.[activeCar === 1 ? 'car1' : 'car2'] || []
  // APEX-UX-TL-01: proposta de acerto do piloto (aplicar/dispensar), como no original.
  const [dismissedProposalTimes, setDismissedProposalTimes] = useState<Record<string, string>>({})
  const currentFeedback =
    activeCar === 1 ? sessionData?.feedback?.car1 : sessionData?.feedback?.car2

  const handleApplyDriverProposal = () => {
    const proposal = currentFeedback?.driverSetupProposal
    if (!proposal || !sessionData) return
    setActiveSetup({ ...proposal.setup })
    const carKey = activeCar === 1 ? 'car1' : 'car2'
    const updatedSession: PracticeSessionData = {
      ...sessionData,
      carSetups: { ...sessionData.carSetups, [carKey]: { ...proposal.setup } },
    }
    const updatedState: WeekendProgressState = {
      ...weekendState,
      freePracticeData: { ...weekendState.freePracticeData, [sessionCode]: updatedSession },
    }
    setSessionData(updatedSession)
    setWeekendState(updatedState)
    weekendStateService.saveWeekendState(event.id, updatedState).catch((e) => {
      console.warn('Erro ao salvar acerto sugerido pelo piloto:', e)
    })
    toast.success('Sugestão aplicada', {
      description: `O acerto do Carro #${activeCar} foi atualizado conforme a proposta do piloto.`,
    })
  }

  const handleDismissDriverProposal = () => {
    const proposal = currentFeedback?.driverSetupProposal
    if (!proposal) return
    setDismissedProposalTimes((prev) => ({
      ...prev,
      [`${activeCar}_${proposal.proposedAt}`]: proposal.proposedAt,
    }))
    toast.info('Acerto mantido', {
      description: `O Carro #${activeCar} continua com o acerto atual.`,
    })
  }

  const sessionWeather = event.weather || null
  const weatherCond: 'SECO' | 'CHUVA_LEVE' | 'CHUVA_FORTE' | 'NUBLADO' =
    event.weather?.condition || 'SECO'

  const formatTimeS = (timeS: number | null | undefined) => {
    if (!timeS || timeS <= 0 || Number.isNaN(timeS)) return '—'
    const m = Math.floor(timeS / 60)
    const s = Math.floor(timeS % 60)
    const ms = Math.round((timeS % 1) * 1000)
    return `${m}:${s.toString().padStart(2, '0')}.${ms.toString().padStart(3, '0')}`
  }

  const formatDeltaS = (deltaS: number | null | undefined) => {
    if (deltaS === null || deltaS === undefined) return '—'
    if (deltaS === 0) return 'LÍDER'
    return `+${deltaS.toFixed(3)}s`
  }

  // Ação: salvar o acerto de um carro
  const handleSaveSetup = (targetCar: 1 | 2) => {
    try {
      const setup = targetCar === 1 ? car1Setup : car2Setup
      const updated = weekendStateService.updatePracticeCarSetup(
        weekendState,
        sessionCode,
        targetCar,
        setup,
        circuit,
      )
      onStateChange(updated)
      setSessionData(updated.freePracticeData[sessionCode])
      // Persiste no backend: sem isso o acerto some ao recarregar a página.
      weekendStateService.saveWeekendState(event.id, updated).catch((e) => {
        console.warn('Erro ao gravar o acerto no backend:', e)
      })
      toast.success(`Acerto do Carro #${targetCar} salvo`)
    } catch (err) {
      console.error('Erro ao salvar acerto:', err)
      toast.error('Falha ao salvar o acerto')
    }
  }

  // Ação: lançar stint na pista
  const handleLaunchStint = () => {
    if (!selectedTyreSetId) return
    setIsRunningStint(true)
    setLiveLapsProgress(0)
    setStintError(null)

    try {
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
      onStateChange(updatedState)
      setSessionData(updatedState.freePracticeData[sessionCode])

      let currentLap = 0
      const intervalMs = Math.max(150, 600 / simSpeed)
      const timer = setInterval(() => {
        currentLap++
        setLiveLapsProgress(currentLap)
        if (currentLap >= stint.completedLaps) {
          clearInterval(timer)
          setIsRunningStint(false)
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

  // Ação: avançar ao fim da sessão
  const handleSimulateRestOfSession = async () => {
    setIsCompleting(true)
    setCompleteError(null)
    try {
      let state = { ...weekendState }
      const data = weekendStateService.getPracticeSessionData(state, sessionCode)

      for (const carNum of [1, 2] as const) {
        const stints = carNum === 1 ? data.stintsHistory.car1 : data.stintsHistory.car2
        if (stints.length === 0) {
          const driverId = carNum === 1 ? d1Id : d2Id
          const inventario = state.tyreInventory[driverId] || []
          const jogo =
            inventario.find((s) => s.isAvailable && s.compound === 'MEDIUM') || inventario[0]
          if (jogo) {
            const res = weekendStateService.runPracticeStint(
              state,
              sessionCode,
              carNum,
              driverId,
              {
                tyreSetId: jogo.id,
                targetLaps: 5,
                setup: carNum === 1 ? car1Setup : car2Setup,
                program: 'AERODYNAMICS',
              },
              circuit,
              career,
              weatherCond,
            )
            state = res.updatedState
          }
        }
      }

      onStateChange(state)
      setSessionData(state.freePracticeData[sessionCode])
      await weekendStateService.saveWeekendState(event.id, state)
      toast.success(`${sessionCode} avançada ao fim dos 60 minutos`)
    } catch (err: unknown) {
      console.error('Erro ao avançar sessão:', err)
      setCompleteError(err instanceof Error ? err.message : 'Falha ao avançar a sessão.')
    } finally {
      setIsCompleting(false)
    }
  }

  // Ação: concluir a sessão e avançar. `completePracticeSession` EXISTE e é
  // async (event, career, sessionCode, state) → estado final; ela marca a
  // sessão como concluída e devolve o estado para o hub avançar de etapa.
  const handleCompleteSession = async () => {
    if (isCompleting) return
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
      setCompleteError(err instanceof Error ? err.message : 'Falha ao concluir a sessão.')
    } finally {
      setIsCompleting(false)
    }
  }

  // Fallback: sessão ainda não carregada
  if (!sessionData) {
    return (
      <Card className="bg-slate-900 border-slate-800">
        <CardContent className="py-10 text-center space-y-2">
          <Info className="h-6 w-6 text-cyan-400 mx-auto" />
          <p className="text-sm text-slate-300">
            Os dados da sessão {sessionCode} ainda não chegaram.
          </p>
          <p className="text-xs text-slate-500">
            Recarregue a página do fim de semana para buscar o estado gravado.
          </p>
        </CardContent>
      </Card>
    )
  }

  const mediaDoStint = (stint: PracticeStint): number | null => {
    const voltas = (stint.laps || []).map((l) => l.lapTimeS).filter((v) => v > 0)
    if (!voltas.length) return null
    return voltas.reduce((a, b) => a + b, 0) / voltas.length
  }

  return (
    <div className="space-y-4 max-w-[1700px] mx-auto pb-12 animate-in fade-in duration-300">
      {/* ============================================================
          APEX-UX-TL-01 · 3.1 — CABEÇALHO OPERACIONAL

          Mesmo padrão da Central de Corrida: sessão em destaque, circuito,
          tempo decorrido e barra de progresso, clima, pista/ar, lâmina e linha
          seca, e os dois comandos de sessão. Nada de regra nova: tempo,
          duração, trackPhysicalState e clima continuam vindo do serviço.
          ============================================================ */}
      <div className="rounded-xl border border-slate-700/60 bg-slate-900/80 shadow-lg">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-4 border-b border-slate-800">
          <div className="space-y-1 min-w-0">
            <p className="text-[10px] font-mono uppercase tracking-wider text-cyan-400">
              {event.track_name} • {circuit.pais}
            </p>
            <h1 className="text-xl font-extrabold tracking-tight text-white flex items-center gap-2 flex-wrap">
              <Timer className="h-5 w-5 text-cyan-400" />
              {sessionData.sessionName}
              <span className="text-[10px] font-mono font-black uppercase tracking-wider px-1.5 py-0.5 rounded bg-cyan-500 text-slate-950">
                {sessionCode}
              </span>
              {sessionData.completed && (
                <span className="text-[10px] font-mono font-black uppercase tracking-wider px-1.5 py-0.5 rounded bg-emerald-600 text-white">
                  Concluída
                </span>
              )}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!sessionData.completed ? (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  className="border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700 text-xs"
                  onClick={handleSimulateRestOfSession}
                  disabled={isRunningStint || isCompleting}
                >
                  <FastForward className="h-3.5 w-3.5 mr-1.5 text-amber-400" />
                  Avançar ao fim
                </Button>
                <Button
                  size="sm"
                  className="bg-cyan-600 hover:bg-cyan-500 text-white font-bold text-xs"
                  onClick={handleCompleteSession}
                  disabled={isRunningStint || isCompleting}
                >
                  Concluir {sessionCode}
                  <ChevronRight className="h-3.5 w-3.5 ml-1" />
                </Button>
              </>
            ) : (
              <Button
                size="sm"
                className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs"
                onClick={handleCompleteSession}
                disabled={isCompleting}
              >
                Avançar próxima etapa
                <ChevronRight className="h-3.5 w-3.5 ml-1" />
              </Button>
            )}
          </div>
        </div>

        {/* Tempo decorrido + barra de progresso */}
        <div className="px-4 pt-3">
          <div className="flex items-center justify-between text-[11px] font-mono mb-1">
            <span className="text-slate-400 uppercase tracking-wider">Tempo decorrido</span>
            <span className="text-white font-bold">{sessionData.timeElapsedMinutes} / 60 min</span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-cyan-500 transition-all"
              style={{
                width: `${Math.min(100, Math.round((sessionData.timeElapsedMinutes / 60) * 100))}%`,
              }}
            />
          </div>
        </div>

        {/* Condições em faixa compacta */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-4 py-3 text-[11px] font-mono">
          <span className="flex items-center gap-1.5">
            <CloudRain className="h-3.5 w-3.5 text-cyan-400" />
            <span className="text-slate-400">Clima</span>
            <span
              className={
                weatherCond === 'SECO' ? 'text-emerald-400 font-bold' : 'text-blue-400 font-bold'
              }
            >
              {weatherCond}
            </span>
          </span>
          <span className="text-slate-700">|</span>
          <span className="flex items-center gap-1.5">
            <Thermometer className="h-3.5 w-3.5 text-orange-400" />
            <span className="text-slate-400">Pista</span>
            <span className="text-white font-bold">
              {sessionData.trackPhysicalState?.trackTempC ?? sessionWeather?.trackTempC ?? '—'}°C
            </span>
          </span>
          <span className="text-slate-700">|</span>
          <span className="flex items-center gap-1.5">
            <span className="text-slate-400">Ar</span>
            <span className="text-white font-bold">
              {sessionWeather?.airTempC != null ? `${sessionWeather.airTempC}°C` : '—'}
            </span>
          </span>
          <span className="text-slate-700">|</span>
          <span className="flex items-center gap-1.5">
            <span className="text-slate-400">Lâmina</span>
            <span className="text-cyan-300 font-bold">
              {(sessionData.trackPhysicalState?.trackWaterDepthMm ?? 0).toFixed(2)} mm
            </span>
          </span>
          <span className="text-slate-700">|</span>
          <span className="flex items-center gap-1.5">
            <span className="text-slate-400">Linha seca</span>
            <span className="text-emerald-300 font-bold">
              {Math.round(sessionData.trackPhysicalState?.dryLineFormationPct ?? 100)}%
            </span>
          </span>
        </div>
      </div>

      {/* ============================================================
          APEX-UX-TL-01 · 3.2 — CARDS DOS DOIS CARROS (seletores)

          Os dois carros lado a lado, sempre visíveis, com foto, carro lateral e
          os números da sessão. O card É o seletor: o ativo fica em ciano.
          TUDO vem de dado real: stintsHistory, completedLaps, bestLapS e
          sessionMileageKm. Sem stint, campo ausente vira "—".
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
            .filter((v): v is number => typeof v === 'number' && v > 0)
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

      {/* Conteúdo Principal em Abas */}
      <Tabs
        value={activeTab}
        onValueChange={(val) => setActiveTab(val as typeof activeTab)}
        className="space-y-4"
      >
        <TabsList className="bg-slate-900 border border-slate-800 p-1">
          <TabsTrigger value="garage" className="data-[state=active]:bg-slate-800">
            <Wrench className="h-4 w-4 mr-2 text-cyan-400" />
            Box & Setup
          </TabsTrigger>
          <TabsTrigger value="analysis" className="data-[state=active]:bg-slate-800">
            <Activity className="h-4 w-4 mr-2 text-cyan-400" />
            Análise de Engenharia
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
            Tabela de Tempos ({sessionData.leaderboard.length})
          </TabsTrigger>
        </TabsList>

        {/* ABA 1: BOX & SETUP — três colunas como na prancha */}
        <TabsContent value="garage">
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-3 items-start">
            {/* ---------- COLUNA ESQUERDA: TABELA DE TEMPOS ---------- */}
            <Card className="xl:col-span-3 bg-slate-900/90 border-slate-800">
              <CardHeader className="pb-2 border-b border-slate-800">
                <CardTitle className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-2">
                  <Award className="h-3.5 w-3.5 text-cyan-400" /> Tabela de tempos
                </CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                <div className="max-h-[420px] overflow-y-auto">
                  <table className="w-full text-[11px] font-mono">
                    <thead className="sticky top-0 bg-slate-950 text-slate-500 uppercase text-[9px]">
                      <tr>
                        <th className="text-left px-2 py-1.5">#</th>
                        <th className="text-left px-1 py-1.5">Piloto</th>
                        <th className="text-center px-1 py-1.5">Pneu</th>
                        <th className="text-right px-2 py-1.5">Melhor</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sessionData.leaderboard.map((entry) => {
                        const eDaCasa = entry.driverId === d1Id || entry.driverId === d2Id
                        return (
                          <tr
                            key={entry.driverId}
                            className={
                              eDaCasa
                                ? 'bg-cyan-500/10 border-l-2 border-cyan-500'
                                : 'border-l-2 border-transparent'
                            }
                          >
                            <td className="px-2 py-1 text-slate-500">{entry.position}</td>
                            <td className="px-1 py-1">
                              <span
                                className={
                                  eDaCasa ? 'text-cyan-300 font-bold' : 'text-[10px] text-slate-300'
                                }
                              >
                                {entry.driverShort || entry.driverName}
                              </span>
                            </td>
                            <td className="px-1 py-1 text-center text-slate-400">
                              {entry.bestCompound ? entry.bestCompound.charAt(0) : '—'}
                            </td>
                            <td className="px-2 py-1 text-right text-slate-200">
                              {formatTimeS(entry.bestTimeS)}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
                <p className="text-[9px] text-slate-500 px-2 py-1.5 border-t border-slate-800">
                  Adversários: tempos de referência. Sua equipe em ciano.
                </p>
              </CardContent>
            </Card>

            {/* ---------- ÁREA CENTRAL: ACERTO MECÂNICO ---------- */}
            <Card className="xl:col-span-6 bg-slate-900/90 border-slate-800">
              <CardHeader className="pb-2 border-b border-slate-800">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-2">
                    <Gauge className="h-3.5 w-3.5 text-cyan-400" /> Acerto mecânico • Carro #
                    {activeCar}
                  </CardTitle>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-6 text-[10px] border-cyan-500/50 text-cyan-300 hover:bg-cyan-500/10"
                    onClick={() => handleSaveSetup(activeCar)}
                  >
                    <Save className="h-3 w-3 mr-1" /> Salvar Carro {activeCar}
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="pt-3 space-y-3">
                {/* Vista superior do carro da equipe */}
                <div className="rounded-lg border border-slate-800 bg-slate-950/60 flex items-center justify-center py-2">
                  <img
                    src={assetsResolver.teamTopView(
                      managedConfig?.teamId || career.managed_team_id,
                    )}
                    alt={`Vista superior — ${managedConfig?.teamName || 'carro da equipe'}`}
                    className="h-24 object-contain"
                    onError={(e) => {
                      e.currentTarget.style.display = 'none'
                    }}
                  />
                </div>

                {/* Seis controles de acerto */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2.5">
                  {(
                    [
                      {
                        key: 'aeroWingAngle',
                        label: 'Aerodinâmica (asas)',
                        min: 1,
                        max: 10,
                        step: 1,
                      },
                      { key: 'rideHeight', label: 'Altura do solo', min: 1, max: 10, step: 1 },
                      {
                        key: 'antiRollStiffness',
                        label: 'Rigidez antitorção',
                        min: 1,
                        max: 10,
                        step: 1,
                      },
                      {
                        key: 'gearRatioBias',
                        label: 'Relação de marchas',
                        min: 1,
                        max: 10,
                        step: 1,
                      },
                      {
                        key: 'brakeBias',
                        label: 'Distribuição de freios',
                        min: 50,
                        max: 65,
                        step: 1,
                      },
                      { key: 'camberAngle', label: 'Cambagem', min: 1, max: 10, step: 1 },
                    ] as const
                  ).map((param) => {
                    const valor = Number(
                      (activeSetup as unknown as Record<string, number>)[param.key] ?? param.min,
                    )
                    return (
                      <div key={param.key} className="space-y-1">
                        <div className="flex items-center justify-between text-[10px] font-mono">
                          <span className="text-slate-400">{param.label}</span>
                          <span className="text-cyan-300 font-bold">
                            {param.key === 'brakeBias'
                              ? `${valor}%`
                              : param.key === 'camberAngle'
                                ? `${camberLevelToDegrees(valor).toFixed(2)}°`
                                : `${valor}/10`}
                          </span>
                        </div>
                        <Slider
                          value={[valor]}
                          min={param.min}
                          max={param.max}
                          step={param.step}
                          onValueChange={([v]) =>
                            setActiveSetup({ ...activeSetup, [param.key]: v })
                          }
                          disabled={isRunningStint}
                          className="py-0"
                        />
                      </div>
                    )
                  })}
                </div>

                {/* Sugestão concreta de acerto do piloto — aplicar ou dispensar */}
                {currentFeedback?.driverSetupProposal &&
                  !dismissedProposalTimes[
                    `${activeCar}_${currentFeedback.driverSetupProposal.proposedAt}`
                  ] && (
                    <div className="rounded-lg border border-amber-500/50 bg-amber-950/25 p-2.5 space-y-2">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="text-[10px] font-mono uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
                          <Sparkles className="h-3.5 w-3.5" /> Sugestão do piloto
                          <span className="text-slate-500 normal-case">
                            confiança {currentFeedback.driverSetupProposal.confidencePct}%
                          </span>
                        </span>
                      </div>
                      <p className="text-[10px] font-mono text-slate-300 italic leading-snug">
                        “{currentFeedback.driverSetupProposal.driverComments}”
                      </p>
                      <div className="flex items-center gap-1.5">
                        <Button
                          size="sm"
                          className="h-7 text-[10px] bg-amber-600 hover:bg-amber-500 text-white font-bold"
                          onClick={handleApplyDriverProposal}
                        >
                          <CheckCircle2 className="h-3 w-3 mr-1" /> Aplicar sugestão
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 text-[10px] border-slate-700 text-slate-300"
                          onClick={handleDismissDriverProposal}
                        >
                          Manter meu acerto
                        </Button>
                      </div>
                    </div>
                  )}

                {/* Orientação do piloto: sweet spot, confiança, feedback */}
                <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5 space-y-2">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500">
                    Orientação do piloto
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <div className="flex items-center justify-between text-[10px] font-mono mb-0.5">
                        <span className="text-slate-400">Sweet spot</span>
                        <span className="text-cyan-300 font-bold">
                          {Math.round(
                            (activeCar === 1
                              ? sessionData.feedback.car1
                              : sessionData.feedback.car2
                            )?.setupSweetSpotProgress ?? 0,
                          )}
                          %
                        </span>
                      </div>
                      <Progress
                        value={
                          (activeCar === 1 ? sessionData.feedback.car1 : sessionData.feedback.car2)
                            ?.setupSweetSpotProgress ?? 0
                        }
                        className="h-1.5"
                      />
                    </div>
                    <div>
                      <div className="flex items-center justify-between text-[10px] font-mono mb-0.5">
                        <span className="text-slate-400">Confiança</span>
                        <span className="text-emerald-300 font-bold">
                          {Math.round(
                            (activeCar === 1
                              ? sessionData.feedback.car1
                              : sessionData.feedback.car2
                            )?.driverConfidence ?? 0,
                          )}
                          %
                        </span>
                      </div>
                      <Progress
                        value={
                          (activeCar === 1 ? sessionData.feedback.car1 : sessionData.feedback.car2)
                            ?.driverConfidence ?? 0
                        }
                        className="h-1.5"
                      />
                    </div>
                  </div>
                  {(() => {
                    const fb =
                      activeCar === 1 ? sessionData.feedback.car1 : sessionData.feedback.car2
                    const comentario = fb?.comments?.[fb.comments.length - 1]
                    if (!comentario) return null
                    return (
                      <p className="text-[10px] font-mono text-slate-300 leading-snug border-l-2 border-cyan-500/50 pl-2">
                        {typeof comentario === 'string' ? comentario : String(comentario)}
                      </p>
                    )
                  })()}
                </div>
              </CardContent>
            </Card>

            {/* ---------- COLUNA DIREITA: PRÓXIMO STINT ---------- */}
            <Card className="xl:col-span-3 bg-slate-900/90 border-slate-800">
              <CardHeader className="pb-2 border-b border-slate-800">
                <CardTitle className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-2">
                  <Play className="h-3.5 w-3.5 text-cyan-400" /> Próximo stint • Carro #{activeCar}
                </CardTitle>
              </CardHeader>
              <CardContent className="pt-3 space-y-2.5">
                {/* Composto */}
                <div>
                  <span className="text-[10px] font-mono uppercase text-slate-500 block mb-1">
                    Composto
                  </span>
                  <div className="flex items-center gap-1.5">
                    {COMPOUNDS.map((c) => {
                      const disponivel = driverInventory.some(
                        (s) => s.isAvailable && s.compound === c,
                      )
                      return (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setSelectedCompound(c)}
                          disabled={!disponivel}
                          title={`${COMPOUND_LABEL[c]}${disponivel ? '' : ' — sem jogo disponível'}`}
                          className={`w-8 h-8 rounded-full border-2 text-[10px] font-mono font-black transition-all flex items-center justify-center ${
                            selectedCompound === c
                              ? `${COMPOUND_STYLE[c].ring} scale-110 shadow-lg`
                              : disponivel
                                ? 'border-slate-700 hover:border-slate-500'
                                : 'border-slate-800 opacity-40 cursor-not-allowed'
                          }`}
                        >
                          <span
                            className={`w-3.5 h-3.5 rounded-full ${COMPOUND_STYLE[c].dot} ${
                              disponivel ? '' : 'grayscale'
                            }`}
                          />
                        </button>
                      )
                    })}
                  </div>
                </div>

                {/* Conjuntos físicos */}
                <div>
                  <span className="text-[10px] font-mono uppercase text-slate-500 block mb-1">
                    Conjuntos {COMPOUND_LABEL[selectedCompound]} (físicos)
                  </span>
                  <div className="space-y-1 max-h-28 overflow-y-auto pr-1">
                    {driverInventory
                      .filter((s) => s.compound === selectedCompound)
                      .map((jogo: PhysicalTyreSet) => {
                        const ativo = selectedTyreSetId === jogo.id
                        return (
                          <button
                            key={jogo.id}
                            type="button"
                            disabled={!jogo.isAvailable}
                            onClick={() => setSelectedTyreSetId(jogo.id)}
                            className={`w-full text-left rounded border px-2 py-1 font-mono text-[10px] flex items-center justify-between gap-2 transition-colors ${
                              ativo
                                ? 'border-cyan-500/70 bg-cyan-500/10'
                                : 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
                            } ${!jogo.isAvailable ? 'opacity-40 cursor-not-allowed' : ''}`}
                          >
                            <span className={ativo ? 'text-cyan-300 font-bold' : 'text-slate-300'}>
                              {selectedCompound.charAt(0)}-
                              {String(
                                jogo.setNumber ?? jogo.id.replace(/\D/g, '').slice(-2),
                              ).padStart(2, '0')}
                            </span>
                            <span className="text-slate-500">
                              {jogo.lapsUsed === 0 ? 'Novo' : `${jogo.lapsUsed} voltas`}
                            </span>
                            <span
                              className={
                                (jogo.lifePct ?? 100) > 60
                                  ? 'text-emerald-400'
                                  : (jogo.lifePct ?? 100) > 30
                                    ? 'text-amber-400'
                                    : 'text-red-400'
                              }
                            >
                              {Math.round(jogo.lifePct ?? 100)}% vida
                            </span>
                          </button>
                        )
                      })}
                    {driverInventory.filter((s) => s.compound === selectedCompound).length ===
                      0 && (
                      <p className="text-[10px] font-mono text-slate-500 py-1">
                        Sem conjunto deste composto no estoque.
                      </p>
                    )}
                  </div>
                </div>

                {/* Programa */}
                <div>
                  <span className="text-[10px] font-mono uppercase text-slate-500 block mb-1">
                    Programa
                  </span>
                  <select
                    value={selectedProgram}
                    onChange={(e) => setSelectedProgram(e.target.value as PracticeProgram)}
                    className="w-full bg-slate-950 border border-slate-800 rounded px-2 py-1.5 text-[11px] font-mono text-slate-200"
                  >
                    {(Object.keys(PROGRAM_LABEL) as PracticeProgram[]).map((p) => (
                      <option key={p} value={p}>
                        {PROGRAM_LABEL[p]}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Voltas do stint */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[10px] font-mono uppercase text-slate-500">
                      Voltas do stint
                    </span>
                    <span className="text-[9px] font-mono text-slate-600">(mín. 3 | máx. 12)</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 w-7 p-0 border-slate-700 text-slate-300"
                      onClick={() => setTargetLaps((v) => Math.max(3, v - 1))}
                    >
                      −
                    </Button>
                    <span className="font-mono text-sm font-bold text-white w-8 text-center">
                      {targetLaps}
                    </span>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 w-7 p-0 border-slate-700 text-slate-300"
                      onClick={() => setTargetLaps((v) => Math.min(12, v + 1))}
                    >
                      +
                    </Button>
                  </div>
                </div>

                <Button
                  className="w-full bg-cyan-600 hover:bg-cyan-500 text-white font-bold text-xs h-9"
                  onClick={handleLaunchStint}
                  disabled={isRunningStint || !selectedTyreSetId || sessionData.completed}
                >
                  {isRunningStint ? (
                    <>
                      <Timer className="h-4 w-4 mr-1.5 animate-spin" />
                      {liveLapsProgress}/{activeRunningStint?.completedLaps || targetLaps} voltas
                    </>
                  ) : (
                    <>
                      <Play className="h-4 w-4 mr-1.5 fill-current" /> Iniciar stint
                    </>
                  )}
                </Button>

                {stintError && (
                  <p className="text-[10px] font-mono text-red-400 bg-red-950/50 border border-red-500/40 rounded px-2 py-1">
                    {stintError}
                  </p>
                )}
              </CardContent>
            </Card>
          </div>

          {/* ---------- PAINEL INFERIOR: HISTÓRICO + GRÁFICO ---------- */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 mt-3">
            <Card className="bg-slate-900/90 border-slate-800">
              <CardHeader className="pb-2 border-b border-slate-800">
                <CardTitle className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-2">
                  <Layers className="h-3.5 w-3.5 text-cyan-400" /> Histórico recente • Carro #
                  {activeCar}
                </CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                <div className="max-h-40 overflow-y-auto">
                  <table className="w-full text-[10px] font-mono">
                    <thead className="sticky top-0 bg-slate-950 text-slate-500 uppercase text-[9px]">
                      <tr>
                        <th className="text-left px-2 py-1">Stint</th>
                        <th className="text-left px-1 py-1">Programa</th>
                        <th className="text-center px-1 py-1">Comp.</th>
                        <th className="text-right px-1 py-1">Voltas</th>
                        <th className="text-right px-1 py-1">Melhor</th>
                        <th className="text-right px-2 py-1">Desgaste</th>
                      </tr>
                    </thead>
                    <tbody>
                      {activeCarStints.map((st, idx) => (
                        <tr key={st.id} className="border-t border-slate-800/60">
                          <td className="px-2 py-1 text-slate-500">{idx + 1}</td>
                          <td className="px-1 py-1 text-slate-300 truncate max-w-[120px]">
                            {PROGRAM_LABEL[st.program] || st.program}
                          </td>
                          <td className="px-1 py-1 text-center text-slate-400">
                            {st.compound.charAt(0)}
                          </td>
                          <td className="px-1 py-1 text-right text-slate-300">
                            {st.completedLaps}
                          </td>
                          <td className="px-1 py-1 text-right text-slate-200">
                            {formatTimeS(st.bestLapS)}
                          </td>
                          <td className="px-2 py-1 text-right text-amber-400">
                            {st.tyreWearAtEndPct != null
                              ? `${st.tyreWearAtEndPct.toFixed(1)}%`
                              : '—'}
                          </td>
                        </tr>
                      ))}
                      {activeCarStints.length === 0 && (
                        <tr>
                          <td colSpan={6} className="text-center text-slate-500 py-3">
                            Nenhum stint realizado por este carro.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>

            {/* Gráfico por volta — só dado registrado */}
            <Card className="bg-slate-900/90 border-slate-800">
              <CardHeader className="pb-2 border-b border-slate-800">
                <CardTitle className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-2">
                  <Activity className="h-3.5 w-3.5 text-cyan-400" /> Tempo por volta
                  {activeCarStints.length > 0 && (
                    <span className="text-slate-500 font-normal normal-case">
                      — stint {activeCarStints.length} (
                      {activeCarStints[activeCarStints.length - 1].completedLaps} voltas)
                    </span>
                  )}
                </CardTitle>
              </CardHeader>
              <CardContent className="pt-2">
                {(() => {
                  const ultimo = activeCarStints[activeCarStints.length - 1]
                  const voltas = (ultimo?.laps || [])
                    .map((l, i) => ({ volta: i + 1, tempo: l.lapTimeS }))
                    .filter((l) => l.tempo > 0)
                  if (voltas.length < 2) {
                    return (
                      <p className="text-[11px] font-mono text-slate-500 py-6 text-center">
                        Sem voltas registradas para traçar a evolução.
                      </p>
                    )
                  }
                  const tempos = voltas.map((v) => v.tempo)
                  const min = Math.min(...tempos)
                  const max = Math.max(...tempos)
                  const span = max - min || 1
                  const W = 320
                  const H = 110
                  const pontos = voltas.map((v, i) => {
                    const x = (i / (voltas.length - 1)) * (W - 20) + 10
                    const y = H - 18 - ((v.tempo - min) / span) * (H - 36)
                    return { x, y, ...v }
                  })
                  const linha = pontos.map((p) => `${p.x},${p.y}`).join(' ')
                  const media = tempos.reduce((a, b) => a + b, 0) / tempos.length
                  return (
                    <div className="space-y-1">
                      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-28">
                        <polyline
                          points={linha}
                          fill="none"
                          stroke="rgb(34 211 238)"
                          strokeWidth="1.5"
                        />
                        {pontos.map((p) => (
                          <circle key={p.volta} cx={p.x} cy={p.y} r="2.5" fill="rgb(34 211 238)" />
                        ))}
                      </svg>
                      <div className="flex items-center justify-between text-[10px] font-mono px-1">
                        <span className="text-slate-500">
                          Melhor <strong className="text-cyan-300">{formatTimeS(min)}</strong>
                        </span>
                        <span className="text-slate-500">
                          Média <strong className="text-slate-200">{formatTimeS(media)}</strong>
                        </span>
                        <span className="text-slate-500">
                          Variação{' '}
                          <strong className="text-slate-200">{(max - min).toFixed(3)} s</strong>
                        </span>
                      </div>
                    </div>
                  )
                })()}
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* ABA 2: ANÁLISE DE ENGENHARIA */}
        <TabsContent value="analysis">
          <StintEngineeringAnalysisPanel
            sessionData={sessionData}
            activeCar={activeCar}
            driverName={(activeCar === 1 ? d1Obj?.nome : d2Obj?.nome) || `Carro #${activeCar}`}
            circuit={circuit}
          />
        </TabsContent>

        {/* ABA 3: STINTS & RÁDIO */}
        <TabsContent value="telemetry" className="space-y-3">
          <Card className="bg-slate-900/90 border-slate-800">
            <CardHeader className="pb-2 border-b border-slate-800">
              <CardTitle className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-2">
                <Radio className="h-3.5 w-3.5 text-emerald-400" /> Rádio do Carro #{activeCar}
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-3 space-y-1.5">
              {(() => {
                const fb = activeCar === 1 ? sessionData.feedback.car1 : sessionData.feedback.car2
                const comentarios = fb?.comments || []
                if (!comentarios.length) {
                  return (
                    <p className="text-[11px] font-mono text-slate-500 py-3 text-center">
                      Nenhuma transmissão deste carro nesta sessão.
                    </p>
                  )
                }
                return comentarios.map((c, i) => (
                  <div
                    key={i}
                    className="text-[11px] font-mono rounded px-2.5 py-1.5 bg-slate-950/60 border border-slate-800 text-slate-300"
                  >
                    {typeof c === 'string' ? c : String(c)}
                  </div>
                ))
              })()}
            </CardContent>
          </Card>

          <Card className="bg-slate-900/90 border-slate-800">
            <CardHeader className="pb-2 border-b border-slate-800">
              <CardTitle className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-2">
                <Flame className="h-3.5 w-3.5 text-amber-400" /> Stints do Carro #{activeCar}
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <table className="w-full text-[10px] font-mono">
                <thead className="bg-slate-950 text-slate-500 uppercase text-[9px]">
                  <tr>
                    <th className="text-left px-2 py-1">#</th>
                    <th className="text-left px-1 py-1">Composto</th>
                    <th className="text-left px-1 py-1">Programa</th>
                    <th className="text-right px-1 py-1">Voltas</th>
                    <th className="text-right px-2 py-1">Média</th>
                  </tr>
                </thead>
                <tbody>
                  {activeCarStints.map((st, idx) => (
                    <tr key={st.id} className="border-t border-slate-800/60">
                      <td className="px-2 py-1 text-slate-500">{idx + 1}</td>
                      <td className="px-1 py-1 text-slate-300">{st.compound}</td>
                      <td className="px-1 py-1 text-slate-300">
                        {PROGRAM_LABEL[st.program] || st.program}
                      </td>
                      <td className="px-1 py-1 text-right text-slate-300">{st.completedLaps}</td>
                      <td className="px-2 py-1 text-right text-slate-200">
                        {formatTimeS(mediaDoStint(st))}
                      </td>
                    </tr>
                  ))}
                  {activeCarStints.length === 0 && (
                    <tr>
                      <td colSpan={5} className="text-center text-slate-500 py-3">
                        Nenhum stint realizado.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ABA 4: TABELA DE TEMPOS */}
        <TabsContent value="leaderboard">
          <Card className="bg-slate-900/90 border-slate-800">
            <CardHeader className="pb-2 border-b border-slate-800">
              <CardTitle className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-2">
                <Award className="h-3.5 w-3.5 text-cyan-400" /> Tabela oficial de tempos (
                {sessionData.leaderboard.length} pilotos)
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <table className="w-full text-[11px] font-mono">
                <thead className="bg-slate-950 text-slate-500 uppercase text-[9px]">
                  <tr>
                    <th className="text-left px-3 py-2">#</th>
                    <th className="text-left px-2 py-2">Piloto</th>
                    <th className="text-left px-2 py-2">Equipe</th>
                    <th className="text-center px-2 py-2">Pneu</th>
                    <th className="text-right px-2 py-2">Melhor volta</th>
                    <th className="text-right px-3 py-2">Diferença</th>
                  </tr>
                </thead>
                <tbody>
                  {sessionData.leaderboard.map((entry) => {
                    const eDaCasa = entry.driverId === d1Id || entry.driverId === d2Id
                    return (
                      <tr
                        key={entry.driverId}
                        className={
                          eDaCasa
                            ? 'bg-cyan-500/10 border-l-2 border-cyan-500'
                            : 'border-l-2 border-transparent'
                        }
                      >
                        <td className="px-3 py-1.5 text-slate-500">{entry.position}</td>
                        <td className="px-2 py-1.5">
                          <span className={eDaCasa ? 'text-cyan-300 font-bold' : 'text-slate-300'}>
                            {entry.driverName}
                          </span>
                        </td>
                        <td className="px-2 py-1.5 text-slate-500">{entry.teamName || '—'}</td>
                        <td className="px-2 py-1.5 text-center text-slate-400">
                          {entry.bestCompound ? entry.bestCompound.charAt(0) : '—'}
                        </td>
                        <td className="px-2 py-1.5 text-right text-slate-200">
                          {formatTimeS(entry.bestTimeS)}
                        </td>
                        <td className="px-3 py-1.5 text-right text-slate-500">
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
