/**
 * APEX GP Manager 2.0 — Sessão Interativa de Classificação Q1 (RACE-WEEKEND-01B1)
 *
 * Funcionalidades completas de Q1:
 * - Seleção entre os dois carros da equipe gerenciada
 * - Escolha de pneus físicos do inventário com desgaste acumulado do fim de semana
 * - Ajuste fino de acerto mecânico (Asa, Altura, Barra antitorção, Câmbio, Freio)
 * - Envio do carro à pista para voltas lançadas (Flying Laps)
 * - Cronometragem de setores (S1, S2, S3), melhor volta e posição
 * - Tabela de tempos oficial com todos os participantes (22, 44 ou 66 pilotos)
 * - Linha de corte visual identificando classificados e eliminados de acordo com as regras do universo
 * - Cronômetro de 18 minutos com controle de tempo restante
 * - Conclusão formal de Q1 registrando classificados e preparando transição para Q2
 */

import React, { useState, useEffect } from 'react'
import { circuits, type Circuit, findCanonicalDriver } from '@/data/game'
import type { CareerRecord } from '@/services/career'
import type { SeasonEventRecord } from '@/services/teamManagement'
import {
  weekendStateService,
  DEFAULT_CAR_SETUP,
  getSavedPracticeSetupsForCar,
  getLatestSavedPracticeSetup,
  type SavedPracticeCarSetupEntry,
} from '@/services/weekendStateService'
import type {
  WeekendProgressState,
  CarMechanicalSetup,
  QualifyingStageData,
  QualifyingAttemptLap,
} from '@/services/weekendModel'
import { TYRE_COMPOUND_IMAGES } from '@/components/InteractivePitStopModal'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from '@/components/ui/card'
import { Slider } from '@/components/ui/slider'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import {
  Timer,
  Flag,
  Gauge,
  Wrench,
  Radio,
  Award,
  ChevronRight,
  Play,
  Flame,
  CloudRain,
  Thermometer,
  Wind,
  FastForward,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  RotateCcw,
  Sliders,
  History,
  Lock,
  AlertCircle,
} from 'lucide-react'
import { toast } from 'sonner'
import { SessionSaveOverlay } from '@/components/weekend/SessionSaveOverlay'
import { SaveStatusIndicator } from '@/components/weekend/SaveStatusIndicator'

interface QualifyingQ1SessionPageProps {
  event: SeasonEventRecord
  career: CareerRecord
  circuit: Circuit
  initialWeekendState: WeekendProgressState
  onCompleteStage: (updatedState: WeekendProgressState) => void
}

export const QualifyingQ1SessionPage: React.FC<QualifyingQ1SessionPageProps> = ({
  event,
  career,
  circuit,
  initialWeekendState,
  onCompleteStage,
}) => {
  const [weekendState, setWeekendState] = useState<WeekendProgressState>(initialWeekendState)
  const [sessionData, setSessionData] = useState<QualifyingStageData>(() => {
    return weekendStateService.ensureQualifyingSession(event, career, 'Q1', initialWeekendState)
      .session
  })

  // Modos de origem de acerto por carro (Carro 1 e Carro 2 estritamente independentes)
  const [car1SetupOrigin, setCar1SetupOrigin] = useState<'PRACTICE_SAVED' | 'MANUAL'>(
    'PRACTICE_SAVED',
  )
  const [car2SetupOrigin, setCar2SetupOrigin] = useState<'PRACTICE_SAVED' | 'MANUAL'>(
    'PRACTICE_SAVED',
  )
  const [car1SelectedSession, setCar1SelectedSession] = useState<'TL1' | 'TL2' | 'TL3' | null>(null)
  const [car2SelectedSession, setCar2SelectedSession] = useState<'TL1' | 'TL2' | 'TL3' | null>(null)

  // Pilotos da equipe gerenciada
  const managedConfig =
    career.teams_config_frozen?.find((tc) => tc.teamId === career.managed_team_id) ||
    career.teams_config_frozen?.[0]
  const d1Id = managedConfig?.driver1Id || 'driver_0001'
  const d2Id = managedConfig?.driver2Id || 'driver_0002'
  const d1Obj = findCanonicalDriver(d1Id)
  const d2Obj = findCanonicalDriver(d2Id)

  // Carro selecionado no box (1 ou 2)
  const [activeCar, setActiveCar] = useState<1 | 2>(1)
  const activeDriverId = activeCar === 1 ? d1Id : d2Id

  // Clone profundo auxiliar seguro
  const cloneSetup = (setup: CarMechanicalSetup): CarMechanicalSetup => {
    if (typeof structuredClone === 'function') {
      return structuredClone(setup)
    }
    return JSON.parse(JSON.stringify(setup))
  }

  // Acertos mecânicos em edição
  const [car1Setup, setCar1Setup] = useState<CarMechanicalSetup>(() => {
    return cloneSetup(sessionData.carSetups.car1 || DEFAULT_CAR_SETUP)
  })
  const [car2Setup, setCar2Setup] = useState<CarMechanicalSetup>(() => {
    return cloneSetup(sessionData.carSetups.car2 || DEFAULT_CAR_SETUP)
  })

  // Ao montar ou mudar initialWeekendState, pré-seleciona o setup de treino mais recente caso exista
  useEffect(() => {
    setWeekendState(initialWeekendState)
    const { session } = weekendStateService.ensureQualifyingSession(
      event,
      career,
      'Q1',
      initialWeekendState,
    )
    setSessionData(session)

    // Pré-seleção do Carro 1
    const latestC1 = getLatestSavedPracticeSetup(initialWeekendState, event.id, 1)
    if (latestC1) {
      setCar1SetupOrigin('PRACTICE_SAVED')
      setCar1SelectedSession(latestC1.sessionCode)
      setCar1Setup(cloneSetup(latestC1.setup))
      // Propaga ao objeto canônico da sessão
      session.carSetups.car1 = cloneSetup(latestC1.setup)
    } else {
      setCar1SetupOrigin('MANUAL')
      setCar1Setup(cloneSetup(session.carSetups.car1 || DEFAULT_CAR_SETUP))
    }

    // Pré-seleção do Carro 2
    const latestC2 = getLatestSavedPracticeSetup(initialWeekendState, event.id, 2)
    if (latestC2) {
      setCar2SetupOrigin('PRACTICE_SAVED')
      setCar2SelectedSession(latestC2.sessionCode)
      setCar2Setup(cloneSetup(latestC2.setup))
      // Propaga ao objeto canônico da sessão
      session.carSetups.car2 = cloneSetup(latestC2.setup)
    } else {
      setCar2SetupOrigin('MANUAL')
      setCar2Setup(cloneSetup(session.carSetups.car2 || DEFAULT_CAR_SETUP))
    }
  }, [initialWeekendState, event, career])

  const activeSetup = activeCar === 1 ? car1Setup : car2Setup
  const activeSetupOrigin = activeCar === 1 ? car1SetupOrigin : car2SetupOrigin
  const activeSelectedSession = activeCar === 1 ? car1SelectedSession : car2SelectedSession

  // Sincroniza alteração de setup individual com o estado local e o contexto da sessão
  const setActiveSetup = (newSetup: CarMechanicalSetup) => {
    const cloned = cloneSetup(newSetup)
    if (activeCar === 1) {
      setCar1Setup(cloned)
      if (sessionData.carSetups) {
        sessionData.carSetups.car1 = cloneSetup(cloned)
      }
    } else {
      setCar2Setup(cloned)
      if (sessionData.carSetups) {
        sessionData.carSetups.car2 = cloneSetup(cloned)
      }
    }
  }

  // Lista de treinos salvos para o carro ativo no fim de semana atual
  const activeSavedPractices = getSavedPracticeSetupsForCar(weekendState, event.id, activeCar)

  // Ação: Selecionar treino específico salvo para o carro ativo
  const handleApplyPracticeSetup = (entry: SavedPracticeCarSetupEntry) => {
    const cloned = cloneSetup(entry.setup)
    if (activeCar === 1) {
      setCar1SetupOrigin('PRACTICE_SAVED')
      setCar1SelectedSession(entry.sessionCode)
      setCar1Setup(cloned)
      if (sessionData.carSetups) {
        sessionData.carSetups.car1 = cloneSetup(cloned)
      }
    } else {
      setCar2SetupOrigin('PRACTICE_SAVED')
      setCar2SelectedSession(entry.sessionCode)
      setCar2Setup(cloned)
      if (sessionData.carSetups) {
        sessionData.carSetups.car2 = cloneSetup(cloned)
      }
    }
    toast.success(`Setup do ${entry.sessionCode} aplicado ao Carro #${activeCar}`, {
      description: `Asa ${cloned.aeroWingAngle} | Altura ${cloned.rideHeight} | Barra ${cloned.antiRollStiffness} | Câmbio ${cloned.gearRatioBias}`,
    })
  }

  const handleSwitchToManual = () => {
    if (activeCar === 1) {
      setCar1SetupOrigin('MANUAL')
    } else {
      setCar2SetupOrigin('MANUAL')
    }
  }

  // Parâmetros da tentativa cronometrada (Qualifying Run)
  const [selectedTyreSetId, setSelectedTyreSetId] = useState<string>('')
  const [isRunningRun, setIsRunningRun] = useState(false)
  const [liveSectorProgress, setLiveSectorProgress] = useState<number>(0) // 0: out-lap, 1: S1, 2: S2, 3: S3/finish
  const [lastAttemptResult, setLastAttemptResult] = useState<QualifyingAttemptLap | null>(null)
  const [runError, setRunError] = useState<string | null>(null)
  const [isCompleting, setIsCompleting] = useState(false)
  const [isPersistingTransition, setIsPersistingTransition] = useState(false)
  const [transitionErrorMessage, setTransitionErrorMessage] = useState<string | null>(null)

  // Inventário de pneus persistido do piloto ativo
  const driverInventory = weekendState.tyreInventory[activeDriverId] || []

  // Auto-selecionar primeiro jogo com boa condição (preferência por SOFT se disponível)
  useEffect(() => {
    const availableSoft = driverInventory.find((s) => s.compound === 'SOFT' && s.lifePct > 50)
    const availableAny = driverInventory.find((s) => s.lifePct > 40)
    const pick = availableSoft || availableAny
    if (pick && !selectedTyreSetId) {
      setSelectedTyreSetId(pick.id)
    }
  }, [activeCar, driverInventory, selectedTyreSetId])

  // Meteorologia da sessão
  const sessionWeather = event.weather || null
  const weatherCond = (event.weather?.condition || 'SECO') as
    | 'SECO'
    | 'CHUVA_LEVE'
    | 'CHUVA_FORTE'
    | 'NUBLADO'

  // Formatação de tempos
  const formatTimeS = (timeS: number | null | undefined) => {
    if (!timeS || timeS <= 0 || isNaN(timeS)) return '--:--.---'
    const m = Math.floor(timeS / 60)
    const s = Math.floor(timeS % 60)
    const ms = Math.round((timeS % 1) * 1000)
    return `${m}:${s.toString().padStart(2, '0')}.${ms.toString().padStart(3, '0')}`
  }

  const formatDeltaS = (deltaS: number | null | undefined) => {
    if (deltaS === null || deltaS === undefined) return '-'
    if (deltaS === 0) return 'LÍDER'
    return `+${deltaS.toFixed(3)}s`
  }

  // Ação: Lançar tentativa rápida (Flying Lap)
  const handleLaunchQualiAttempt = () => {
    if (!selectedTyreSetId) return
    setIsRunningRun(true)
    setLiveSectorProgress(0)
    setRunError(null)

    try {
      const { updatedState, attempt } = weekendStateService.runQualifyingAttempt(
        weekendState,
        'Q1',
        activeCar,
        activeDriverId,
        {
          tyreSetId: selectedTyreSetId,
          setup: activeSetup,
        },
        circuit,
        career,
        weatherCond,
      )

      setLastAttemptResult(attempt)
      setWeekendState(updatedState)
      setSessionData(updatedState.qualifyingData!.Q1!)

      // Animação progressiva dos setores (Out-Lap -> S1 -> S2 -> S3)
      let step = 0
      const timer = setInterval(() => {
        step++
        setLiveSectorProgress(step)
        if (step >= 3) {
          clearInterval(timer)
          setIsRunningRun(false)
          // Salva no backend
          weekendStateService.saveWeekendState(event.id, updatedState).catch((e) => {
            console.warn('Erro ao salvar tentativa de qualificação no backend:', e)
          })
          toast.success(`Volta cronometrada: ${formatTimeS(attempt.lapTimeS)}`, {
            description: `Carro #${activeCar} registrou sua tentativa com pneus ${attempt.compound}.`,
          })
        }
      }, 500)
    } catch (err: unknown) {
      console.error('Erro ao executar tentativa de Q1:', err)
      const msg =
        err instanceof Error ? err.message : 'Falha ao executar tentativa de qualificação.'
      setRunError(msg)
      setIsRunningRun(false)
    }
  }

  // Ação: Simular resto da sessão (avançar tempo até 18 min)
  const handleSimulateRestOfQualifying = async () => {
    if (isCompleting || isPersistingTransition) return
    setIsCompleting(true)
    setIsPersistingTransition(true)
    setTransitionErrorMessage(null)
    try {
      let state = { ...weekendState }
      const q1 = state.qualifyingData?.Q1
      if (!q1) return

      // Se Carro 1 ainda não registrou tempo, faz 1 tentativa automática
      if (q1.attemptsHistory.car1.length === 0) {
        const set1 =
          state.tyreInventory[d1Id]?.find(
            (s) => (s.compound === 'SOFT' || s.compound === 'MEDIUM') && s.lifePct > 40,
          ) || state.tyreInventory[d1Id]?.[0]
        if (set1) {
          const res = weekendStateService.runQualifyingAttempt(
            state,
            'Q1',
            1,
            d1Id,
            { tyreSetId: set1.id, setup: car1Setup },
            circuit,
            career,
            weatherCond,
          )
          state = res.updatedState
        }
      }

      // Se Carro 2 ainda não registrou tempo, faz 1 tentativa automática
      if (q1.attemptsHistory.car2.length === 0) {
        const set2 =
          state.tyreInventory[d2Id]?.find(
            (s) => (s.compound === 'SOFT' || s.compound === 'MEDIUM') && s.lifePct > 40,
          ) || state.tyreInventory[d2Id]?.[0]
        if (set2) {
          const res = weekendStateService.runQualifyingAttempt(
            state,
            'Q1',
            2,
            d2Id,
            { tyreSetId: set2.id, setup: car2Setup },
            circuit,
            career,
            weatherCond,
          )
          state = res.updatedState
        }
      }

      const finalState = await weekendStateService.completeQualifyingStage(
        event,
        career,
        'Q1',
        state,
      )
      setWeekendState(finalState)
      setSessionData(finalState.qualifyingData!.Q1!)
      onCompleteStage(finalState)
      toast.success('Sessão Q1 finalizada com sucesso!')
    } catch (err: unknown) {
      console.error('Erro ao simular resto do Q1:', err)
      const sanitized = err instanceof Error ? err.message : 'Falha ao concluir Q1.'
      const userMsg = `Não foi possível salvar o progresso. Tente novamente. (${sanitized})`
      setRunError(userMsg)
      setTransitionErrorMessage(userMsg)
      toast.error(userMsg)
    } finally {
      setIsCompleting(false)
      setIsPersistingTransition(false)
    }
  }

  // Ação: Concluir formalmente Q1
  const handleCompleteQ1 = async () => {
    if (isCompleting || isPersistingTransition) return
    setIsCompleting(true)
    setIsPersistingTransition(true)
    setTransitionErrorMessage(null)
    try {
      const finalState = await weekendStateService.completeQualifyingStage(
        event,
        career,
        'Q1',
        weekendState,
      )
      onCompleteStage(finalState)
      toast.success('Q1 Concluído! Resultados oficiais homologados.')
    } catch (err: unknown) {
      console.error('Erro ao concluir Q1:', err)
      const sanitized = err instanceof Error ? err.message : 'Falha ao oficializar Q1.'
      const userMsg = `Não foi possível salvar o progresso. Tente novamente. (${sanitized})`
      setRunError(userMsg)
      setTransitionErrorMessage(userMsg)
      toast.error(userMsg)
    } finally {
      setIsCompleting(false)
      setIsPersistingTransition(false)
    }
  }

  // Status dos dois carros da equipe gerenciada
  const p1Entry = sessionData.leaderboard.find((e) => e.driverId === d1Id)
  const p2Entry = sessionData.leaderboard.find((e) => e.driverId === d2Id)

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12 animate-in fade-in duration-300 relative">
      <SessionSaveOverlay isSaving={isPersistingTransition} message="Salvando progresso..." />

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

      {/* Header do Q1 */}
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 bg-gradient-to-r from-purple-950/80 via-slate-900 to-slate-900 border border-purple-800/40 p-5 rounded-xl shadow-lg">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <Badge className="bg-purple-600 text-white font-mono font-bold">
              CLASSIFICAÇÃO • Q1
            </Badge>
            <SaveStatusIndicator eventId={event.id} />
            <Badge variant="outline" className="text-slate-300 border-slate-700">
              {event.track_name} • 18 MINUTOS
            </Badge>
            <Badge className="bg-slate-800 text-purple-300 border-purple-500/30 font-mono">
              Corte: Top {sessionData.cutoffAdvancingCount} avançam (
              {sessionData.totalParticipants - sessionData.cutoffAdvancingCount} eliminados)
            </Badge>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-white flex items-center gap-2.5">
            <Timer className="h-6 w-6 text-purple-400" />
            Classificação GP — Primeira Sessão (Q1)
          </h1>
        </div>

        {/* Meteorologia */}
        <div className="flex flex-wrap items-center gap-2 sm:gap-3 bg-slate-950/70 border border-slate-800 px-3.5 py-2 rounded-lg text-xs">
          <div className="flex items-center gap-1.5">
            <CloudRain className="h-4 w-4 text-cyan-400 shrink-0" />
            <span className="text-slate-400 font-medium">Clima:</span>
            <Badge
              variant="outline"
              className={
                weatherCond === 'SECO'
                  ? 'border-emerald-500/40 text-emerald-400 bg-emerald-950/40 font-mono text-[11px]'
                  : 'border-blue-500/40 text-blue-400 bg-blue-950/40 font-mono text-[11px]'
              }
            >
              {weatherCond}
            </Badge>
          </div>
          <div className="h-4 w-px bg-slate-800 hidden sm:block" />
          <div className="flex items-center gap-1.5 text-slate-300">
            <Thermometer className="h-3.5 w-3.5 text-orange-400 shrink-0" />
            <span className="text-slate-400">Pista:</span>
            <span className="font-mono font-bold text-white">
              {sessionWeather?.trackTempC != null ? `${sessionWeather.trackTempC}°C` : '32°C'}
            </span>
          </div>
        </div>

        {/* Cronômetro e Conclusão */}
        {/* MOBILE-RACELIVE-01: em telas estreitas o bloco de cronômetro empilha em
            coluna única e ocupa toda a largura — o card "Tempo da Sessão" deixa de
            sobrepor o conteúdo abaixo e os botões cabem inteiros. Desktop idêntico. */}
        <div className="flex flex-col items-end sm:items-end gap-2 w-full sm:w-auto">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 sm:gap-3 w-full sm:w-auto">
            {/* MOBILE-RACELIVE-01: card de tempo ocupa a largura no celular sem
                comprimir/sobrepor vizinhos */}
            <div className="bg-slate-950 px-4 py-2 rounded-lg border border-slate-800 text-right w-full sm:w-auto box-border">
              <span className="text-xs text-slate-400 block">Tempo da Sessão</span>
              <span className="text-lg font-mono font-bold text-purple-400">
                {sessionData.timeElapsedMinutes} / 18 min
              </span>
            </div>

            {!sessionData.completed ? (
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
                <Button
                  variant="outline"
                  size="sm"
                  className="border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700 w-full sm:w-auto"
                  onClick={handleSimulateRestOfQualifying}
                  disabled={isRunningRun || isCompleting || isPersistingTransition}
                >
                  <FastForward className="h-4 w-4 mr-1.5 text-purple-400" />
                  Avançar ao Fim do Q1
                </Button>
                <Button
                  size="sm"
                  className="bg-purple-600 hover:bg-purple-500 text-white font-bold w-full sm:w-auto"
                  onClick={handleCompleteQ1}
                  disabled={isRunningRun || isCompleting || isPersistingTransition}
                >
                  Concluir Q1
                  <ChevronRight className="h-4 w-4 ml-1.5" />
                </Button>
              </div>
            ) : (
              <Button
                size="lg"
                className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold w-full sm:w-auto"
                onClick={handleCompleteQ1}
                disabled={isCompleting || isPersistingTransition}
              >
                Oficializar e Avançar
                <ChevronRight className="h-5 w-5 ml-1.5" />
              </Button>
            )}
          </div>
          {runError && (
            <div className="text-xs text-red-400 font-mono bg-red-950/60 border border-red-500/40 px-3 py-1 rounded max-w-full break-words">
              {runError}
            </div>
          )}
        </div>
      </div>

      {/* Resumo Rápido dos Nossos Pilotos */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div
          onClick={() => setActiveCar(1)}
          className={`p-4 rounded-xl border cursor-pointer transition-all ${
            activeCar === 1
              ? 'bg-purple-950/40 border-purple-500 shadow-md'
              : 'bg-slate-900/60 border-slate-800 hover:border-slate-700'
          }`}
        >
          <div className="flex items-center justify-between">
            <div>
              <div className="flex items-center gap-2">
                <Badge className="bg-purple-600 text-white font-bold text-xs">Carro #1</Badge>
                <span className="font-bold text-white text-sm">
                  {d1Obj?.nome || 'Piloto Principal'}
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-1">
                Tentativas: {sessionData.attemptsHistory.car1.length} realizadas
              </p>
            </div>
            <div className="text-right font-mono">
              <span className="text-xs text-slate-400 block">Melhor Tempo</span>
              <span className="text-lg font-bold text-white">
                {formatTimeS(p1Entry?.bestTimeS)}
              </span>
              <div className="mt-1">
                {p1Entry?.bestTimeS ? (
                  <Badge
                    variant="outline"
                    className={
                      p1Entry.position <= sessionData.cutoffAdvancingCount
                        ? 'border-emerald-500/40 text-emerald-400 bg-emerald-950/40'
                        : 'border-red-500/40 text-red-400 bg-red-950/40'
                    }
                  >
                    P{p1Entry.position} —{' '}
                    {p1Entry.position <= sessionData.cutoffAdvancingCount
                      ? 'Dentro do corte'
                      : 'Na zona de eliminação'}
                  </Badge>
                ) : (
                  <Badge variant="outline" className="border-amber-500/40 text-amber-400">
                    Sem tempo aferido
                  </Badge>
                )}
              </div>
            </div>
          </div>
        </div>

        <div
          onClick={() => setActiveCar(2)}
          className={`p-4 rounded-xl border cursor-pointer transition-all ${
            activeCar === 2
              ? 'bg-purple-950/40 border-purple-500 shadow-md'
              : 'bg-slate-900/60 border-slate-800 hover:border-slate-700'
          }`}
        >
          <div className="flex items-center justify-between">
            <div>
              <div className="flex items-center gap-2">
                <Badge className="bg-purple-600 text-white font-bold text-xs">Carro #2</Badge>
                <span className="font-bold text-white text-sm">
                  {d2Obj?.nome || 'Segundo Piloto'}
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-1">
                Tentativas: {sessionData.attemptsHistory.car2.length} realizadas
              </p>
            </div>
            <div className="text-right font-mono">
              <span className="text-xs text-slate-400 block">Melhor Tempo</span>
              <span className="text-lg font-bold text-white">
                {formatTimeS(p2Entry?.bestTimeS)}
              </span>
              <div className="mt-1">
                {p2Entry?.bestTimeS ? (
                  <Badge
                    variant="outline"
                    className={
                      p2Entry.position <= sessionData.cutoffAdvancingCount
                        ? 'border-emerald-500/40 text-emerald-400 bg-emerald-950/40'
                        : 'border-red-500/40 text-red-400 bg-red-950/40'
                    }
                  >
                    P{p2Entry.position} —{' '}
                    {p2Entry.position <= sessionData.cutoffAdvancingCount
                      ? 'Dentro do corte'
                      : 'Na zona de eliminação'}
                  </Badge>
                ) : (
                  <Badge variant="outline" className="border-amber-500/40 text-amber-400">
                    Sem tempo aferido
                  </Badge>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Abas: Box & Pista / Telemetria das Tentativas / Leaderboard Oficial */}
      <Tabs defaultValue="garage" className="space-y-6">
        <TabsList className="bg-slate-900 border border-slate-800 p-1">
          <TabsTrigger value="garage" className="data-[state=active]:bg-slate-800">
            <Wrench className="h-4 w-4 mr-2 text-purple-400" />
            Box Carro #{activeCar} (Pneus & Tentativas)
          </TabsTrigger>
          <TabsTrigger value="telemetry" className="data-[state=active]:bg-slate-800">
            <Radio className="h-4 w-4 mr-2 text-emerald-400" />
            Telemetria de Voltas Rápidas
          </TabsTrigger>
          <TabsTrigger value="leaderboard" className="data-[state=active]:bg-slate-800">
            <Award className="h-4 w-4 mr-2 text-cyan-400" />
            Classificação Q1 ({sessionData.leaderboard.length} pilotos)
          </TabsTrigger>
        </TabsList>

        {/* ABA 1: BOX & TENTATIVA */}
        <TabsContent value="garage" className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Acerto mecânico rápido e Seletor de Origem */}
            <Card className="lg:col-span-2 bg-slate-900/80 border-slate-800">
              <CardHeader className="pb-3 border-b border-slate-800">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <CardTitle className="text-base font-bold text-white flex items-center gap-2">
                    <Gauge className="h-5 w-5 text-purple-400" />
                    Acerto Mecânico para Volta Rápida — Carro #{activeCar}
                  </CardTitle>
                  <div className="flex items-center gap-2">
                    <Badge
                      variant="outline"
                      className="text-xs text-purple-400 border-purple-500/30"
                    >
                      Bônus Treino:{' '}
                      {activeCar === 1
                        ? weekendState.preparationBonus.car1QualiPaceDeltaS
                        : weekendState.preparationBonus.car2QualiPaceDeltaS}
                      s
                    </Badge>
                  </div>
                </div>
                <CardDescription className="text-xs text-slate-400 mt-1">
                  Selecione a origem do acerto mecânico para o Carro #{activeCar}. Escolhas dos
                  carros 1 e 2 são 100% independentes.
                </CardDescription>

                {/* PAINEL: Origem do setup (QUALI-SETUP-01) */}
                <div className="mt-4 p-3.5 bg-slate-950/80 rounded-lg border border-purple-900/40 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Sliders className="h-4 w-4 text-purple-400" />
                      <span className="text-xs font-semibold text-slate-200">
                        Origem do Setup (Carro #{activeCar}):
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant={activeSetupOrigin === 'PRACTICE_SAVED' ? 'default' : 'outline'}
                        className={`text-xs h-7 px-3 ${
                          activeSetupOrigin === 'PRACTICE_SAVED'
                            ? 'bg-purple-600 hover:bg-purple-500 text-white font-semibold'
                            : 'border-slate-700 text-slate-300 hover:bg-slate-800'
                        }`}
                        onClick={() => {
                          if (activeSavedPractices.length > 0) {
                            const latest = activeSavedPractices[activeSavedPractices.length - 1]
                            handleApplyPracticeSetup(latest)
                          } else {
                            if (activeCar === 1) setCar1SetupOrigin('PRACTICE_SAVED')
                            else setCar2SetupOrigin('PRACTICE_SAVED')
                          }
                        }}
                        disabled={isRunningRun}
                      >
                        <History className="h-3.5 w-3.5 mr-1.5" />
                        Usar setup salvo do TL
                      </Button>

                      <Button
                        type="button"
                        size="sm"
                        variant={activeSetupOrigin === 'MANUAL' ? 'default' : 'outline'}
                        className={`text-xs h-7 px-3 ${
                          activeSetupOrigin === 'MANUAL'
                            ? 'bg-purple-600 hover:bg-purple-500 text-white font-semibold'
                            : 'border-slate-700 text-slate-300 hover:bg-slate-800'
                        }`}
                        onClick={handleSwitchToManual}
                        disabled={isRunningRun}
                      >
                        <Wrench className="h-3.5 w-3.5 mr-1.5" />
                        Configurar manualmente
                      </Button>
                    </div>
                  </div>

                  {/* Estado da Origem: Treino Salvo vs Manual vs Ausência */}
                  {activeSetupOrigin === 'PRACTICE_SAVED' ? (
                    activeSavedPractices.length > 0 ? (
                      <div className="space-y-2 pt-1 border-t border-slate-800/80">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-2">
                            <Badge className="bg-purple-950/80 text-purple-300 border-purple-700/50">
                              Setup do{' '}
                              {activeSelectedSession ||
                                activeSavedPractices[activeSavedPractices.length - 1]
                                  .sessionCode}{' '}
                              — Carro {activeCar}
                            </Badge>
                            <span className="text-[11px] text-slate-400">
                              Pré-selecionado:{' '}
                              {activeSelectedSession ||
                                activeSavedPractices[activeSavedPractices.length - 1].sessionCode}
                            </span>
                          </div>

                          {/* Se houver mais de uma sessão com setup salvo para este carro */}
                          {activeSavedPractices.length > 1 && (
                            <div className="flex items-center gap-1.5">
                              <span className="text-[11px] text-slate-400">Trocar sessão:</span>
                              {activeSavedPractices.map((entry) => (
                                <Button
                                  key={entry.sessionCode}
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  className={`h-6 px-2 text-[11px] ${
                                    (activeSelectedSession ||
                                      activeSavedPractices[activeSavedPractices.length - 1]
                                        .sessionCode) === entry.sessionCode
                                      ? 'bg-purple-600/30 text-purple-300 font-bold border border-purple-500/40'
                                      : 'text-slate-400 hover:text-white hover:bg-slate-800'
                                  }`}
                                  onClick={() => handleApplyPracticeSetup(entry)}
                                  disabled={isRunningRun}
                                >
                                  {entry.sessionCode}
                                </Button>
                              ))}
                            </div>
                          )}
                        </div>

                        {/* Resumo dos parâmetros do setup salvo aplicado */}
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono bg-slate-900/60 p-2 rounded border border-slate-800">
                          <div className="text-slate-300">
                            Asa:{' '}
                            <span className="font-bold text-purple-300">
                              {activeSetup.aeroWingAngle}/10
                            </span>
                          </div>
                          <div className="text-slate-300">
                            Solo:{' '}
                            <span className="font-bold text-purple-300">
                              {activeSetup.rideHeight}/10
                            </span>
                          </div>
                          <div className="text-slate-300">
                            Barra:{' '}
                            <span className="font-bold text-purple-300">
                              {activeSetup.antiRollStiffness}/10
                            </span>
                          </div>
                          <div className="text-slate-300">
                            Câmbio:{' '}
                            <span className="font-bold text-purple-300">
                              {activeSetup.gearRatioBias}/10
                            </span>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="pt-2 border-t border-slate-800/80 flex items-center gap-2 text-xs text-amber-400/90 font-medium">
                        <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
                        <span>
                          Nenhum setup de treino salvo para este carro neste fim de semana.
                        </span>
                      </div>
                    )
                  ) : (
                    <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between text-xs text-slate-400">
                      <span>
                        Modo manual ativo: use os sliders abaixo para ajustar o setup do Carro #
                        {activeCar}.
                      </span>
                      <Badge
                        variant="outline"
                        className="text-[10px] border-slate-700 text-slate-300"
                      >
                        Manual Carro #{activeCar}
                      </Badge>
                    </div>
                  )}
                </div>
              </CardHeader>

              <CardContent className="pt-6 space-y-5">
                {/* Sliders compactos */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-1.5 p-3 rounded-lg bg-slate-950/60 border border-slate-800">
                    <div className="flex justify-between text-xs">
                      <span className="text-slate-300">Asa Aerodinâmica</span>
                      <span className="font-mono text-purple-400 font-bold">
                        Nível {activeSetup.aeroWingAngle} / 10
                      </span>
                    </div>
                    <Slider
                      value={[activeSetup.aeroWingAngle]}
                      min={1}
                      max={10}
                      step={1}
                      onValueChange={([val]) =>
                        setActiveSetup({ ...activeSetup, aeroWingAngle: val })
                      }
                      disabled={isRunningRun}
                    />
                  </div>

                  <div className="space-y-1.5 p-3 rounded-lg bg-slate-950/60 border border-slate-800">
                    <div className="flex justify-between text-xs">
                      <span className="text-slate-300">Altura do Solo</span>
                      <span className="font-mono text-purple-400 font-bold">
                        Nível {activeSetup.rideHeight} / 10
                      </span>
                    </div>
                    <Slider
                      value={[activeSetup.rideHeight]}
                      min={1}
                      max={10}
                      step={1}
                      onValueChange={([val]) => setActiveSetup({ ...activeSetup, rideHeight: val })}
                      disabled={isRunningRun}
                    />
                  </div>

                  <div className="space-y-1.5 p-3 rounded-lg bg-slate-950/60 border border-slate-800">
                    <div className="flex justify-between text-xs">
                      <span className="text-slate-300">Barra Antitorção</span>
                      <span className="font-mono text-purple-400 font-bold">
                        Nível {activeSetup.antiRollStiffness} / 10
                      </span>
                    </div>
                    <Slider
                      value={[activeSetup.antiRollStiffness]}
                      min={1}
                      max={10}
                      step={1}
                      onValueChange={([val]) =>
                        setActiveSetup({ ...activeSetup, antiRollStiffness: val })
                      }
                      disabled={isRunningRun}
                    />
                  </div>

                  <div className="space-y-1.5 p-3 rounded-lg bg-slate-950/60 border border-slate-800">
                    <div className="flex justify-between text-xs">
                      <span className="text-slate-300">Relação de Marchas</span>
                      <span className="font-mono text-purple-400 font-bold">
                        Nível {activeSetup.gearRatioBias} / 10
                      </span>
                    </div>
                    <Slider
                      value={[activeSetup.gearRatioBias]}
                      min={1}
                      max={10}
                      step={1}
                      onValueChange={([val]) =>
                        setActiveSetup({ ...activeSetup, gearRatioBias: val })
                      }
                      disabled={isRunningRun}
                    />
                  </div>
                </div>

                {/* Banner de preparação adquirida */}
                <div className="p-3 bg-purple-950/30 border border-purple-800/40 rounded-lg text-xs flex items-center justify-between">
                  <span className="text-slate-300">
                    Adaptação acumulada nos treinos:{' '}
                    <strong>
                      {activeCar === 1
                        ? weekendState.preparationBonus.car1SetupOptimizedPct
                        : weekendState.preparationBonus.car2SetupOptimizedPct}
                      %
                    </strong>
                  </span>
                  <span className="text-emerald-400 font-mono font-bold">
                    Delta quali:{' '}
                    {activeCar === 1
                      ? weekendState.preparationBonus.car1QualiPaceDeltaS
                      : weekendState.preparationBonus.car2QualiPaceDeltaS}
                    s
                  </span>
                </div>
              </CardContent>
            </Card>

            {/* Pneus Físicos e Lançamento de Tentativa */}
            <div className="space-y-6">
              {/* Inventário */}
              <Card className="bg-slate-900/80 border-slate-800">
                <CardHeader className="pb-3 border-b border-slate-800">
                  <CardTitle className="text-sm font-bold text-white flex items-center justify-between">
                    <span>Inventário de Pneus (Carro #{activeCar})</span>
                    <Badge variant="secondary" className="text-[10px]">
                      {driverInventory.length} JOGOS
                    </Badge>
                  </CardTitle>
                  <CardDescription className="text-xs text-slate-400">
                    O inventário preserva o desgaste real de TL1, TL2 e TL3.
                  </CardDescription>
                </CardHeader>

                <CardContent className="pt-4 max-h-56 overflow-y-auto space-y-2">
                  {driverInventory.map((set) => {
                    const isSelected = selectedTyreSetId === set.id
                    return (
                      <div
                        key={set.id}
                        onClick={() => !isRunningRun && setSelectedTyreSetId(set.id)}
                        className={`flex items-center justify-between p-2.5 rounded-lg border text-xs cursor-pointer transition-all ${
                          isSelected
                            ? 'bg-purple-950/60 border-purple-500 text-white shadow-sm'
                            : 'bg-slate-950/50 border-slate-800 text-slate-300 hover:border-slate-700'
                        }`}
                      >
                        <div className="flex items-center gap-2.5">
                          <img
                            src={TYRE_COMPOUND_IMAGES[set.compound]}
                            alt={set.compound}
                            className="h-6 w-6 object-contain"
                          />
                          <div>
                            <span className="font-bold">{set.compound}</span>
                            <span className="text-slate-500 text-[10px] ml-1.5 font-mono">
                              #{set.id.slice(-4)} • {set.lapsUsed}v
                            </span>
                          </div>
                        </div>

                        <div className="text-right">
                          <span
                            className={`font-mono font-bold ${
                              set.lifePct > 70
                                ? 'text-emerald-400'
                                : set.lifePct > 40
                                  ? 'text-amber-400'
                                  : 'text-red-400'
                            }`}
                          >
                            {set.lifePct.toFixed(0)}% vida
                          </span>
                        </div>
                      </div>
                    )
                  })}
                </CardContent>
              </Card>

              {/* Lançamento de Volta Rápida */}
              <Card className="bg-slate-900/80 border-slate-800">
                <CardHeader className="pb-3 border-b border-slate-800">
                  <CardTitle className="text-sm font-bold text-white flex items-center gap-2">
                    <Play className="h-4 w-4 text-purple-400" />
                    Enviar Carro para Volta Rápida
                  </CardTitle>
                </CardHeader>

                <CardContent className="pt-4 space-y-4">
                  {isRunningRun ? (
                    <div className="space-y-3 py-2 text-center">
                      <div className="flex items-center justify-center gap-2 text-purple-400 font-mono text-sm font-bold">
                        <Flame className="h-5 w-5 animate-pulse" />
                        {liveSectorProgress === 0
                          ? 'Saindo dos boxes (Out-Lap)...'
                          : liveSectorProgress === 1
                            ? 'Setor 1 cronometrado...'
                            : liveSectorProgress === 2
                              ? 'Setor 2 cronometrado...'
                              : 'Fechando a volta rápida!'}
                      </div>
                      <div className="grid grid-cols-3 gap-2 text-xs font-mono">
                        <div
                          className={`p-2 rounded border ${liveSectorProgress >= 1 ? 'border-purple-500 bg-purple-950/40 text-purple-300' : 'border-slate-800 text-slate-500'}`}
                        >
                          S1
                        </div>
                        <div
                          className={`p-2 rounded border ${liveSectorProgress >= 2 ? 'border-purple-500 bg-purple-950/40 text-purple-300' : 'border-slate-800 text-slate-500'}`}
                        >
                          S2
                        </div>
                        <div
                          className={`p-2 rounded border ${liveSectorProgress >= 3 ? 'border-purple-500 bg-purple-950/40 text-purple-300' : 'border-slate-800 text-slate-500'}`}
                        >
                          S3
                        </div>
                      </div>
                    </div>
                  ) : (
                    <Button
                      className="w-full bg-purple-600 hover:bg-purple-500 text-white font-bold py-2.5 text-xs shadow-md"
                      onClick={handleLaunchQualiAttempt}
                      disabled={isRunningRun || !selectedTyreSetId || sessionData.completed}
                    >
                      Autorizar Tentativa de Classificação
                    </Button>
                  )}
                </CardContent>
              </Card>
            </div>
          </div>
        </TabsContent>

        {/* ABA 2: TELEMETRIA */}
        <TabsContent value="telemetry" className="space-y-6">
          <Card className="bg-slate-900/80 border-slate-800">
            <CardHeader className="pb-3 border-b border-slate-800">
              <CardTitle className="text-base font-bold text-white flex items-center justify-between">
                <span>Histórico de Tentativas de Volta Rápida — Carro #{activeCar}</span>
                <Badge variant="outline" className="text-xs">
                  {
                    (activeCar === 1
                      ? sessionData.attemptsHistory.car1
                      : sessionData.attemptsHistory.car2
                    ).length
                  }{' '}
                  voltas
                </Badge>
              </CardTitle>
            </CardHeader>

            <CardContent className="pt-6 space-y-4">
              {(activeCar === 1
                ? sessionData.attemptsHistory.car1
                : sessionData.attemptsHistory.car2
              ).length === 0 ? (
                <div className="text-center py-12 text-slate-500 space-y-2">
                  <Timer className="h-10 w-10 mx-auto text-slate-600 animate-pulse" />
                  <p className="text-sm">
                    Nenhuma tentativa cronometrada realizada ainda para o Carro #{activeCar}.
                  </p>
                  <p className="text-xs">
                    Selecione o composto de pneus e autorize a saída do box para registrar sua
                    volta.
                  </p>
                </div>
              ) : (
                (activeCar === 1
                  ? sessionData.attemptsHistory.car1
                  : sessionData.attemptsHistory.car2
                ).map((att) => (
                  <div
                    key={att.attemptNumber}
                    className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Badge className="bg-purple-900/60 text-purple-300">
                          Tentativa #{att.attemptNumber}
                        </Badge>
                        <span className="text-xs text-slate-400 font-mono">
                          Pneu: {att.compound} • Desgaste: {att.tyreWearPct.toFixed(1)}%
                        </span>
                      </div>
                      <div className="text-right">
                        <span className="text-xs text-slate-400 block">Tempo da Volta</span>
                        <span className="text-base font-mono font-bold text-purple-400">
                          {formatTimeS(att.lapTimeS)}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2 font-mono text-xs text-center pt-2">
                      <div className="p-2 rounded bg-slate-900 border border-slate-800">
                        <span className="text-[10px] text-slate-500 block">Setor 1</span>
                        <span className="font-bold text-slate-200">{att.sector1S.toFixed(3)}s</span>
                      </div>
                      <div className="p-2 rounded bg-slate-900 border border-slate-800">
                        <span className="text-[10px] text-slate-500 block">Setor 2</span>
                        <span className="font-bold text-slate-200">{att.sector2S.toFixed(3)}s</span>
                      </div>
                      <div className="p-2 rounded bg-slate-900 border border-slate-800">
                        <span className="text-[10px] text-slate-500 block">Setor 3</span>
                        <span className="font-bold text-slate-200">{att.sector3S.toFixed(3)}s</span>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* ABA 3: LEADERBOARD OFICIAL */}
        <TabsContent value="leaderboard">
          <Card className="bg-slate-900/80 border-slate-800">
            <CardHeader className="pb-3 border-b border-slate-800">
              <CardTitle className="text-base font-bold text-white flex items-center justify-between">
                <span>Tabela Oficial de Tempos — Classificação Q1</span>
                <div className="flex items-center gap-3">
                  <Badge variant="outline" className="border-purple-500/40 text-purple-300">
                    Zona de Corte: P1 a P{sessionData.cutoffAdvancingCount}
                  </Badge>
                  <span className="text-xs font-mono text-slate-400">
                    {sessionData.leaderboard.length} pilotos participantes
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
                    <th className="py-2.5 px-3 text-center">TENTATIVAS</th>
                    <th className="py-2.5 px-3 text-right">MELHOR TEMPO</th>
                    <th className="py-2.5 px-3 text-right">DIFERENÇA</th>
                    <th className="py-2.5 px-3 text-center">STATUS</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 font-mono">
                  {sessionData.leaderboard.map((entry, idx) => {
                    const isManaged = entry.isPlayerTeam
                    const isCutBoundary = entry.position === sessionData.cutoffAdvancingCount
                    const isBelowCut = entry.position > sessionData.cutoffAdvancingCount

                    return (
                      <React.Fragment key={entry.driverId}>
                        <tr
                          className={
                            isManaged
                              ? 'bg-purple-950/40 text-white font-semibold'
                              : isBelowCut
                                ? 'bg-red-950/10 text-slate-400 hover:bg-slate-800/40'
                                : 'hover:bg-slate-800/40 text-slate-200'
                          }
                        >
                          <td className="py-2.5 px-3 font-bold">
                            {entry.position === 1 ? (
                              <span className="text-purple-400 font-black">1</span>
                            ) : (
                              entry.position
                            )}
                          </td>
                          <td className="py-2.5 px-3 font-sans">
                            <span className="font-bold text-white">
                              {findCanonicalDriver(entry.driverId)?.nome || entry.driverName}
                            </span>
                            {isManaged && (
                              <Badge className="ml-2 text-[10px] bg-purple-500/20 text-purple-300 border-purple-500/40">
                                SUA EQUIPE
                              </Badge>
                            )}
                          </td>
                          <td className="py-2.5 px-3 font-sans text-slate-400">{entry.teamName}</td>
                          <td className="py-2.5 px-3 text-center">
                            {entry.bestCompound ? (
                              <Badge variant="outline" className="text-[10px] border-slate-700">
                                {entry.bestCompound}
                              </Badge>
                            ) : (
                              '-'
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-center text-slate-400">
                            {entry.attemptsCount}
                          </td>
                          <td className="py-2.5 px-3 text-right text-purple-300 font-bold">
                            {formatTimeS(entry.bestTimeS)}
                          </td>
                          <td className="py-2.5 px-3 text-right text-slate-400">
                            {formatDeltaS(entry.gapToLeaderS)}
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            {entry.bestTimeS === null ? (
                              <Badge
                                variant="outline"
                                className="text-[9px] border-amber-500/40 text-amber-400"
                              >
                                SEM TEMPO
                              </Badge>
                            ) : isBelowCut ? (
                              <Badge
                                variant="outline"
                                className="text-[9px] border-red-500/40 text-red-400 bg-red-950/20"
                              >
                                ELIMINADO
                              </Badge>
                            ) : (
                              <Badge
                                variant="outline"
                                className="text-[9px] border-emerald-500/40 text-emerald-400 bg-emerald-950/20"
                              >
                                CLASSIFICADO
                              </Badge>
                            )}
                          </td>
                        </tr>

                        {/* Linha separadora visual do corte regulamentar */}
                        {isCutBoundary && (
                          <tr className="bg-red-500/20 border-y-2 border-red-500/60 font-sans">
                            <td
                              colSpan={8}
                              className="py-1.5 px-3 text-center text-[11px] font-bold text-red-400 uppercase tracking-wider"
                            >
                              --- LINHA DE CORTE DO Q1 (PILOTOS ABAIXO DESTA LINHA SÃO ELIMINADOS)
                              ---
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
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
