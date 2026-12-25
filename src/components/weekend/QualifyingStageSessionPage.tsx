import React, { useState, useEffect } from 'react'
import { SeasonEventRecord } from '@/services/teamManagement'
import { CareerRecord } from '@/services/career'
import {
  WeekendProgressState,
  QualifyingStageData,
  AnyQualifyingStageCode,
  CarMechanicalSetup,
  QualifyingAttemptLap,
} from '@/services/weekendModel'
import { weekendStateService, DEFAULT_CAR_SETUP } from '@/services/weekendStateService'
import { findCanonicalDriver } from '@/data/game'
import { TYRE_COMPOUND_IMAGES } from '@/components/InteractivePitStopModal'
import { Circuit } from '@/data/game'
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Slider } from '@/components/ui/slider'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { SessionSaveOverlay } from '@/components/weekend/SessionSaveOverlay'
import { SaveStatusIndicator } from '@/components/weekend/SaveStatusIndicator'
import {
  Timer,
  Flag,
  CloudRain,
  Thermometer,
  Wrench,
  Gauge,
  Sparkles,
  Play,
  RotateCcw,
  CheckCircle2,
  ChevronRight,
  FastForward,
  AlertTriangle,
  AlertCircle,
} from 'lucide-react'
import { toast } from 'sonner'

export interface QualifyingStageSessionPageProps {
  stageCode: AnyQualifyingStageCode
  event: SeasonEventRecord
  career: CareerRecord
  circuit: Circuit
  initialWeekendState: WeekendProgressState
  onCompleteStage: (updatedState: WeekendProgressState) => void
}

export const QualifyingStageSessionPage: React.FC<QualifyingStageSessionPageProps> = ({
  stageCode,
  event,
  career,
  circuit,
  initialWeekendState,
  onCompleteStage,
}) => {
  const [weekendState, setWeekendState] = useState<WeekendProgressState>(initialWeekendState)
  const [sessionData, setSessionData] = useState<QualifyingStageData>(() => {
    return weekendStateService.ensureQualifyingSession(
      event,
      career,
      stageCode,
      initialWeekendState,
    ).session
  })

  useEffect(() => {
    setWeekendState(initialWeekendState)
    const { session } = weekendStateService.ensureQualifyingSession(
      event,
      career,
      stageCode,
      initialWeekendState,
    )
    setSessionData(session)
    setCar1Setup(session.carSetups.car1 || { ...DEFAULT_CAR_SETUP })
    setCar2Setup(session.carSetups.car2 || { ...DEFAULT_CAR_SETUP })
  }, [initialWeekendState, event, career, stageCode])

  // Pilotos da equipe gerenciada
  const managedConfig =
    career.teams_config_frozen?.find((tc) => tc.teamId === career.managed_team_id) ||
    career.teams_config_frozen?.[0]
  const d1Id = managedConfig?.driver1Id || 'driver_0001'
  const d2Id = managedConfig?.driver2Id || 'driver_0002'
  const d1Obj = findCanonicalDriver(d1Id)
  const d2Obj = findCanonicalDriver(d2Id)

  // Verifica se nossos pilotos participam desta fase
  const isSprint = stageCode === 'SQ1' || stageCode === 'SQ2' || stageCode === 'SQ3'

  // Elegibilidade por fase. A lista de avanço é gravada com o id do GRID
  // (`pil_0001`), mas o cockpit do jogador chega aqui como `driver_0001`: o
  // `includes` por string devolvia false e os dois carros apareciam como
  // "Eliminado na fase anterior" no Q2, tendo avançado em P2 e P4. Compara pelo
  // id canônico — o mesmo helper que já resolve `driver_0001` -> `pil_0001`.
  const canonId = (id: string | null | undefined): string =>
    !id ? '' : findCanonicalDriver(id)?.id || id
  const avancou = (fase: 'Q1' | 'Q2' | 'SQ1' | 'SQ2', id: string): boolean =>
    (weekendState.qualifyingData?.[fase]?.advancingDriverIds || []).some(
      (x) => x === id || canonId(x) === canonId(id),
    )

  const isCar1Eligible =
    stageCode === 'Q1' ||
    stageCode === 'SQ1' ||
    (stageCode === 'SQ2' && avancou('SQ1', d1Id)) ||
    (stageCode === 'SQ3' && avancou('SQ2', d1Id)) ||
    (stageCode === 'Q2' && avancou('Q1', d1Id)) ||
    (stageCode === 'Q3' && avancou('Q2', d1Id))

  const isCar2Eligible =
    stageCode === 'Q1' ||
    stageCode === 'SQ1' ||
    (stageCode === 'SQ2' && avancou('SQ1', d2Id)) ||
    (stageCode === 'SQ3' && avancou('SQ2', d2Id)) ||
    (stageCode === 'Q2' && avancou('Q1', d2Id)) ||
    (stageCode === 'Q3' && avancou('Q2', d2Id))

  // Carro selecionado no box (1 ou 2)
  const [activeCar, setActiveCar] = useState<1 | 2>(() => {
    if (!isCar1Eligible && isCar2Eligible) return 2
    return 1
  })
  const activeDriverId = activeCar === 1 ? d1Id : d2Id
  const isActiveCarEligible = activeCar === 1 ? isCar1Eligible : isCar2Eligible
  // Acertos mecânicos em edição
  const [car1Setup, setCar1Setup] = useState<CarMechanicalSetup>(
    sessionData.carSetups.car1 || { ...DEFAULT_CAR_SETUP },
  )
  const [car2Setup, setCar2Setup] = useState<CarMechanicalSetup>(
    sessionData.carSetups.car2 || { ...DEFAULT_CAR_SETUP },
  )

  const activeSetup = activeCar === 1 ? car1Setup : car2Setup
  const setActiveSetup = (newSetup: CarMechanicalSetup) => {
    if (activeCar === 1) setCar1Setup(newSetup)
    else setCar2Setup(newSetup)
  }

  // Parâmetros da tentativa cronometrada (Qualifying Run)
  // APEX-UX-QL-01 — JOGO DE PNEU POR CARRO (0.0.725)
  //
  // Antes havia UM `selectedTyreSetId` só: escolher o pneu do carro 1 mexia na
  // seleção do carro 2, e a tentativa do outro carro usava um jogo deduzido por
  // heurística. Agora cada carro tem a sua seleção, como no Treino Livre.
  const [car1TyreSetId, setCar1TyreSetId] = useState<string>('')
  const [car2TyreSetId, setCar2TyreSetId] = useState<string>('')

  const selectedTyreSetId = activeCar === 1 ? car1TyreSetId : car2TyreSetId
  const setSelectedTyreSetId = (id: string) => {
    if (activeCar === 1) setCar1TyreSetId(id)
    else setCar2TyreSetId(id)
  }
  const [isRunningRun, setIsRunningRun] = useState(false)
  const [liveSectorProgress, setLiveSectorProgress] = useState<number>(0)
  const [lastAttemptResult, setLastAttemptResult] = useState<QualifyingAttemptLap | null>(null)
  const [runError, setRunError] = useState<string | null>(null)
  const [isCompleting, setIsCompleting] = useState(false)
  const [isPersistingTransition, setIsPersistingTransition] = useState(false)
  const [transitionErrorMessage, setTransitionErrorMessage] = useState<string | null>(null)

  // Inventário de pneus persistido do piloto ativo
  const driverInventory = weekendState.tyreInventory[activeDriverId] || []
  // Inventário persistido de cada carro (para o envio conjunto dos dois carros)
  const driverInventoryOfCar1 = weekendState.tyreInventory[d1Id] || []
  const driverInventoryOfCar2 = weekendState.tyreInventory[d2Id] || []
  // Cada carro tem jogo de pneu físico selecionável (jogo ativo, se do carro, ou qualquer jogo)
  const hasTyreSetCar1 = driverInventoryOfCar1.length > 0
  const hasTyreSetCar2 = driverInventoryOfCar2.length > 0
  const outroCarValue: 1 | 2 = activeCar === 1 ? 2 : 1
  const outroInventory = outroCarValue === 1 ? driverInventoryOfCar1 : driverInventoryOfCar2

  // Auto-selecionar primeiro jogo com boa condição (preferência por SOFT se disponível)
  // Roda para OS DOIS carros: cada um escolhe dentro do seu próprio inventário.
  useEffect(() => {
    const escolher = (
      inventario: typeof driverInventoryOfCar1,
      atual: string,
      aplicar: (id: string) => void,
    ) => {
      const availableSoft = inventario.find((s) => s.compound === 'SOFT' && s.lifePct > 50)
      const availableAny = inventario.find((s) => s.lifePct > 40) || inventario[0]
      const pick = availableSoft || availableAny
      if (pick && !atual) aplicar(pick.id)
    }
    escolher(driverInventoryOfCar1, car1TyreSetId, setCar1TyreSetId)
    escolher(driverInventoryOfCar2, car2TyreSetId, setCar2TyreSetId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [driverInventoryOfCar1, driverInventoryOfCar2, car1TyreSetId, car2TyreSetId])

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

  // Ação: Lançar tentativa rápida (Flying Lap) — OS DOIS CARROS
  //
  // APEX_21 / R05 — o dono pediu "colocar os dois carros ao mesmo tempo nos TL
  // e nas qualy". O motor NÃO muda: cada carro continua sendo calculado por
  // `runQualifyingAttempt` com a sua própria configuração. O que muda é a
  // chamada — uma ação envia o CARRO 1 e o CARRO 2 na MESMA ida à pista, em
  // vez de uma ida por vez com uma troca de aba no meio. O estado final passa
  // pelo mesmo `saveWeekendState`, então nada de gravação nova.
  //
  // Regra de elegibilidade preservada: no Q2/Q3 só vai para a pista quem
  // avançou da fase anterior.
  const handleLaunchQualiAttempt = (quais: 'ativo' | 'ambos') => {
    if (quais === 'ativo' && (!selectedTyreSetId || !isActiveCarEligible)) return
    setIsRunningRun(true)
    setLiveSectorProgress(0)
    setRunError(null)

    try {
      // Carros que vão à pista nesta ação: um comando manda SÓ o carro do box;
      // outro manda os dois. Cada um leva o SEU jogo de pneu — nunca o do outro.
      const outroCar: 1 | 2 = activeCar === 1 ? 2 : 1
      const outroElegivel = outroCar === 1 ? isCar1Eligible : isCar2Eligible
      const outroSetId = outroCar === 1 ? car1TyreSetId : car2TyreSetId

      const ids: Array<{ car: 1 | 2; setId: string; setup: CarMechanicalSetup }> = []
      if (selectedTyreSetId && isActiveCarEligible) {
        ids.push({ car: activeCar, setId: selectedTyreSetId, setup: activeSetup })
      }
      if (quais === 'ambos' && outroElegivel && outroSetId) {
        ids.push({
          car: outroCar,
          setId: outroSetId,
          setup: outroCar === 1 ? car1Setup : car2Setup,
        })
      }
      if (ids.length === 0) {
        setIsRunningRun(false)
        return
      }

      let estado = weekendState
      const voltas: Array<{ car: 1 | 2; tempo: number; composto: string }> = []
      let primeira: QualifyingAttemptLap | null = null

      for (const item of ids) {
        const driverDoCarro = item.car === 1 ? d1Id : d2Id
        const res = weekendStateService.runQualifyingAttempt(
          estado,
          stageCode,
          item.car,
          driverDoCarro,
          { tyreSetId: item.setId, setup: item.setup },
          circuit,
          career,
          weatherCond,
        )
        estado = res.updatedState
        if (!primeira) primeira = res.attempt
        voltas.push({ car: item.car, tempo: res.attempt.lapTimeS, composto: res.attempt.compound })
      }

      const updatedState = estado
      if (primeira) setLastAttemptResult(primeira)
      setWeekendState(updatedState)
      setSessionData(updatedState.qualifyingData![stageCode]!)

      // Animação progressiva dos setores (Out-Lap -> S1 -> S2 -> S3)
      let step = 0
      const timer = setInterval(() => {
        step++
        setLiveSectorProgress(step)
        if (step >= 3) {
          clearInterval(timer)
          setIsRunningRun(false)
          weekendStateService.saveWeekendState(event.id, updatedState).catch((e) => {
            console.warn(`Erro ao salvar tentativa de ${stageCode} no backend:`, e)
          })
          const resumo = voltas
            .map((v) => `Carro #${v.car}: ${formatTimeS(v.tempo)} (${v.composto})`)
            .join(' · ')
          toast.success(
            voltas.length > 1 ? 'Os dois carros completaram a volta' : 'Volta cronometrada',
            { description: resumo },
          )
        }
      }, 500)
    } catch (err: unknown) {
      console.error(`Erro ao executar tentativa de ${stageCode}:`, err)
      const msg =
        err instanceof Error ? err.message : `Falha ao executar tentativa de ${stageCode}.`
      setRunError(msg)
      setIsRunningRun(false)
    }
  }

  // Ação: Simular resto da sessão (completar pilotos da equipe se elegíveis e finalizar)
  const handleSimulateRestOfQualifying = async () => {
    if (isCompleting || isPersistingTransition) return
    setIsCompleting(true)
    setIsPersistingTransition(true)
    setTransitionErrorMessage(null)
    try {
      let state = { ...weekendState }
      const session = state.qualifyingData?.[stageCode]
      if (!session) return

      // Se Carro 1 é elegível e ainda não registrou tempo, faz 1 tentativa automática
      if (isCar1Eligible && session.attemptsHistory.car1.length === 0) {
        const set1 =
          state.tyreInventory[d1Id]?.find(
            (s) => (s.compound === 'SOFT' || s.compound === 'MEDIUM') && s.lifePct > 40,
          ) || state.tyreInventory[d1Id]?.[0]
        if (set1) {
          const res = weekendStateService.runQualifyingAttempt(
            state,
            stageCode,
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

      // Se Carro 2 é elegível e ainda não registrou tempo, faz 1 tentativa automática
      if (isCar2Eligible && session.attemptsHistory.car2.length === 0) {
        const set2 =
          state.tyreInventory[d2Id]?.find(
            (s) => (s.compound === 'SOFT' || s.compound === 'MEDIUM') && s.lifePct > 40,
          ) || state.tyreInventory[d2Id]?.[0]
        if (set2) {
          const res = weekendStateService.runQualifyingAttempt(
            state,
            stageCode,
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
        stageCode,
        state,
      )
      setWeekendState(finalState)
      setSessionData(finalState.qualifyingData![stageCode]!)
      onCompleteStage(finalState)
      toast.success(`Sessão ${stageCode} finalizada com sucesso!`)
    } catch (err: unknown) {
      console.error(`Erro ao simular resto de ${stageCode}:`, err)
      const sanitized = err instanceof Error ? err.message : `Falha ao concluir ${stageCode}.`
      const userMsg = `Não foi possível salvar o progresso. Tente novamente. (${sanitized})`
      setRunError(userMsg)
      setTransitionErrorMessage(userMsg)
      toast.error(userMsg)
    } finally {
      setIsCompleting(false)
      setIsPersistingTransition(false)
    }
  }

  // Ação: Concluir formalmente a fase
  const handleCompleteStage = async () => {
    if (isCompleting || isPersistingTransition) return
    setIsCompleting(true)
    setIsPersistingTransition(true)
    setTransitionErrorMessage(null)
    try {
      const finalState = await weekendStateService.completeQualifyingStage(
        event,
        career,
        stageCode,
        weekendState,
      )
      onCompleteStage(finalState)
      toast.success(`${stageCode} Concluído! Resultados oficiais homologados.`)
    } catch (err: unknown) {
      console.error(`Erro ao concluir ${stageCode}:`, err)
      const sanitized = err instanceof Error ? err.message : `Falha ao oficializar ${stageCode}.`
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
  //
  // O piloto do jogador aqui vem como `driver_0001` (cockpit do fim de semana),
  // enquanto a entrada no leaderboard usa o id do grid (`pil_0001`). A busca por
  // igualdade de string devolvia undefined e a tela mostrava "Sem tempo aferido"
  // mesmo com a tentativa gravada. Casa pelos três caminhos: id direto, id
  // canônico, e o próprio lançamento em attemptsHistory deste carro.
  const entradaDoCarro = (
    carIdx: 1 | 2,
    driverId: string,
  ): (typeof sessionData.leaderboard)[number] | undefined => {
    const canon = (id: string | null | undefined): string =>
      !id ? '' : findCanonicalDriver(id)?.id || id
    const direto = sessionData.leaderboard.find((e) => e.driverId === driverId)
    if (direto) return direto
    const porCanon = sessionData.leaderboard.find((e) => canon(e.driverId) === canon(driverId))
    if (porCanon) return porCanon
    // Último recurso declarado: o lançamento existe, mas o grid não tem a entrada.
    // Mostra o que foi cronometrado e marca que o piloto não foi reconhecido no
    // grid — nunca "sem tempo" com tempo gravado.
    const historico =
      carIdx === 1 ? sessionData.attemptsHistory?.car1 : sessionData.attemptsHistory?.car2
    const validos = (historico || []).filter((a) => a.isValid !== false)
    if (validos.length > 0) {
      const melhor = Math.min(...validos.map((a) => a.lapTimeS))
      return {
        driverId,
        driverName: findCanonicalDriver(driverId)?.nome || driverId,
        driverShort: '',
        position: validos.length,
        bestTimeS: melhor,
        gapToLeaderS: null,
        attemptsCount: validos.length,
        bestCompound: validos[validos.length - 1]?.compound,
        status: 'NO_BOX',
      } as (typeof sessionData.leaderboard)[number]
    }
    return undefined
  }

  const p1Entry = entradaDoCarro(1, d1Id)
  const p2Entry = entradaDoCarro(2, d2Id)

  // Rótulos dinâmicos da fase e identidade visual
  const isPoleStage = stageCode === 'Q3' || stageCode === 'SQ3'

  const stageBadgeBorder = isSprint
    ? stageCode === 'SQ1'
      ? 'border-cyan-800/40 from-cyan-950/80'
      : stageCode === 'SQ2'
        ? 'border-sky-800/40 from-sky-950/80'
        : 'border-teal-800/40 from-teal-950/80'
    : stageCode === 'Q1'
      ? 'border-purple-800/40 from-purple-950/80'
      : stageCode === 'Q2'
        ? 'border-indigo-800/40 from-indigo-950/80'
        : 'border-amber-800/40 from-amber-950/80'

  const stageButtonClass = isSprint
    ? stageCode === 'SQ1'
      ? 'bg-cyan-600 hover:bg-cyan-500 text-white'
      : stageCode === 'SQ2'
        ? 'bg-sky-600 hover:bg-sky-500 text-white'
        : 'bg-teal-600 hover:bg-teal-500 text-white'
    : stageCode === 'Q1'
      ? 'bg-purple-600 hover:bg-purple-500 text-white'
      : stageCode === 'Q2'
        ? 'bg-indigo-600 hover:bg-indigo-500 text-white'
        : 'bg-amber-600 hover:bg-amber-500 text-slate-950'

  const stageNextName =
    stageCode === 'SQ1'
      ? 'Avançar ao SQ2'
      : stageCode === 'SQ2'
        ? 'Avançar ao SQ3'
        : stageCode === 'SQ3'
          ? 'Ver Grid Sprint'
          : stageCode === 'Q1'
            ? 'Avançar ao Q2'
            : stageCode === 'Q2'
              ? 'Avançar ao Q3'
              : 'Ver Grid Oficial'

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

      {/* Header da Fase */}
      <div
        className={`flex flex-col md:flex-row items-start md:items-center justify-between gap-4 bg-gradient-to-r ${stageBadgeBorder} via-slate-900 to-slate-900 border p-5 rounded-xl shadow-lg`}
      >
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <Badge className={`${stageButtonClass} font-mono font-bold`}>
              {isSprint ? 'QUALIFICAÇÃO SPRINT' : 'CLASSIFICAÇÃO GP'} • {stageCode}
            </Badge>
            <SaveStatusIndicator eventId={event.id} />
            <Badge variant="outline" className="text-slate-300 border-slate-700">
              {event.track_name} • {sessionData.durationMinutes} MINUTOS
            </Badge>
            <Badge className="bg-slate-800 text-slate-300 border-slate-700 font-mono">
              {isPoleStage
                ? `Disputa da Pole ${isSprint ? 'Sprint' : 'Position'}: ${sessionData.totalParticipants} pilotos em pista`
                : `Corte: Top ${sessionData.cutoffAdvancingCount} avançam (${
                    sessionData.totalParticipants - sessionData.cutoffAdvancingCount
                  } eliminados)`}
            </Badge>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-white flex items-center gap-2.5">
            <Timer className="h-6 w-6 text-slate-200" />
            {sessionData.stageName}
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
              <span className="text-lg font-mono font-bold text-white">
                {sessionData.timeElapsedMinutes} / {sessionData.durationMinutes} min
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
                  <FastForward className="h-4 w-4 mr-1.5 text-slate-300" />
                  Avançar ao Fim do {stageCode}
                </Button>
                <Button
                  size="sm"
                  className={`${stageButtonClass} font-bold w-full sm:w-auto`}
                  onClick={handleCompleteStage}
                  disabled={isRunningRun || isCompleting || isPersistingTransition}
                >
                  Concluir {stageCode}
                  <ChevronRight className="h-4 w-4 ml-1.5" />
                </Button>
              </div>
            ) : (
              <Button
                size="lg"
                className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold w-full sm:w-auto"
                onClick={handleCompleteStage}
                disabled={isCompleting || isPersistingTransition}
              >
                {stageNextName}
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
        {/* Carro 1 */}
        <div
          onClick={() => {
            if (isCar1Eligible) setActiveCar(1)
          }}
          className={`p-4 rounded-xl border transition-all ${
            !isCar1Eligible
              ? 'opacity-60 bg-slate-950/50 border-slate-900 cursor-not-allowed'
              : activeCar === 1
                ? 'bg-slate-900/90 border-purple-500 shadow-md cursor-pointer'
                : 'bg-slate-900/60 border-slate-800 hover:border-slate-700 cursor-pointer'
          }`}
        >
          <div className="flex items-center justify-between">
            <div>
              <div className="flex items-center gap-2">
                <Badge className="bg-purple-600 text-white font-bold text-xs">Carro #1</Badge>
                <span className="font-bold text-white text-sm">
                  {d1Obj?.nome || 'Piloto Principal'}
                </span>
                {!isCar1Eligible && (
                  <Badge
                    variant="outline"
                    className="border-red-500/40 text-red-400 bg-red-950/30 text-[10px]"
                  >
                    Eliminado na fase anterior
                  </Badge>
                )}
              </div>
              <p className="text-xs text-slate-400 mt-1">
                Tentativas em {stageCode}: {sessionData.attemptsHistory.car1.length} realizadas
              </p>
            </div>
            <div className="text-right font-mono">
              <span className="text-xs text-slate-400 block">Melhor Tempo</span>
              <span className="text-lg font-bold text-white">
                {formatTimeS(p1Entry?.bestTimeS)}
              </span>
              <div className="mt-1">
                {!isCar1Eligible ? (
                  <Badge variant="outline" className="border-slate-700 text-slate-400">
                    Fora do {stageCode}
                  </Badge>
                ) : p1Entry?.bestTimeS ? (
                  <Badge
                    variant="outline"
                    className={
                      isPoleStage
                        ? 'border-amber-500/40 text-amber-400 bg-amber-950/40'
                        : p1Entry.position <= sessionData.cutoffAdvancingCount
                          ? 'border-emerald-500/40 text-emerald-400 bg-emerald-950/40'
                          : 'border-red-500/40 text-red-400 bg-red-950/40'
                    }
                  >
                    P{p1Entry.position} —{' '}
                    {isPoleStage
                      ? `No Grid ${isSprint ? 'SQ3' : 'Q3'}`
                      : p1Entry.position <= sessionData.cutoffAdvancingCount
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

        {/* Carro 2 */}
        <div
          onClick={() => {
            if (isCar2Eligible) setActiveCar(2)
          }}
          className={`p-4 rounded-xl border transition-all ${
            !isCar2Eligible
              ? 'opacity-60 bg-slate-950/50 border-slate-900 cursor-not-allowed'
              : activeCar === 2
                ? 'bg-slate-900/90 border-purple-500 shadow-md cursor-pointer'
                : 'bg-slate-900/60 border-slate-800 hover:border-slate-700 cursor-pointer'
          }`}
        >
          <div className="flex items-center justify-between">
            <div>
              <div className="flex items-center gap-2">
                <Badge className="bg-purple-700 text-white font-bold text-xs">Carro #2</Badge>
                <span className="font-bold text-white text-sm">
                  {d2Obj?.nome || 'Segundo Piloto'}
                </span>
                {!isCar2Eligible && (
                  <Badge
                    variant="outline"
                    className="border-red-500/40 text-red-400 bg-red-950/30 text-[10px]"
                  >
                    Eliminado na fase anterior
                  </Badge>
                )}
              </div>
              <p className="text-xs text-slate-400 mt-1">
                Tentativas em {stageCode}: {sessionData.attemptsHistory.car2.length} realizadas
              </p>
            </div>
            <div className="text-right font-mono">
              <span className="text-xs text-slate-400 block">Melhor Tempo</span>
              <span className="text-lg font-bold text-white">
                {formatTimeS(p2Entry?.bestTimeS)}
              </span>
              <div className="mt-1">
                {!isCar2Eligible ? (
                  <Badge variant="outline" className="border-slate-700 text-slate-400">
                    Fora do {stageCode}
                  </Badge>
                ) : p2Entry?.bestTimeS ? (
                  <Badge
                    variant="outline"
                    className={
                      isPoleStage
                        ? 'border-amber-500/40 text-amber-400 bg-amber-950/40'
                        : p2Entry.position <= sessionData.cutoffAdvancingCount
                          ? 'border-emerald-500/40 text-emerald-400 bg-emerald-950/40'
                          : 'border-red-500/40 text-red-400 bg-red-950/40'
                    }
                  >
                    P{p2Entry.position} —{' '}
                    {isPoleStage
                      ? `No Grid ${isSprint ? 'SQ3' : 'Q3'}`
                      : p2Entry.position <= sessionData.cutoffAdvancingCount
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

      {/* Tabs Principais: Garagem de Tentativas vs Leaderboard da Sessão */}
      <Tabs defaultValue="attempts" className="space-y-6">
        <TabsList className="bg-slate-900 border border-slate-800 p-1">
          <TabsTrigger
            value="attempts"
            className="gap-2 data-[state=active]:bg-purple-950 data-[state=active]:text-white"
          >
            <Gauge className="h-4 w-4" />
            Garagem de Tentativas (Carro #{activeCar})
          </TabsTrigger>
          <TabsTrigger
            value="leaderboard"
            className="gap-2 data-[state=active]:bg-purple-950 data-[state=active]:text-white"
          >
            <Flag className="h-4 w-4" />
            Classificação em Tempo Real ({sessionData.leaderboard.length} Pilotos)
          </TabsTrigger>
        </TabsList>

        {/* Tab 1: Garagem e Lançamento de Voltas */}
        <TabsContent value="attempts" className="space-y-6">
          {!isActiveCarEligible ? (
            <Card className="bg-slate-900/60 border-slate-800 p-8 text-center">
              <AlertTriangle className="h-10 w-10 text-amber-400 mx-auto mb-3" />
              <h3 className="text-lg font-bold text-white">
                Piloto Não Elegível para o {stageCode}
              </h3>
              <p className="text-sm text-slate-400 max-w-md mx-auto mt-1">
                Este carro foi eliminado na fase anterior da classificação de acordo com o
                regulamento e não pode participar das tentativas do {stageCode}. Selecione o outro
                carro ou acompanhe a tabela na aba &ldquo;Classificação em Tempo Real&rdquo;.
              </p>
            </Card>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Coluna 1 & 2: Painel de Controle de Pista e Setup */}
              <div className="lg:col-span-2 space-y-6">
                {/* Seletor de Pneus Físicos */}
                <Card className="bg-slate-900/80 border-slate-800">
                  <CardHeader className="pb-3 border-b border-slate-800/80">
                    <CardTitle className="text-base font-bold text-white flex items-center justify-between">
                      <span className="flex items-center gap-2">
                        <Sparkles className="h-4 w-4 text-purple-400" />
                        Conjuntos Físicos Disponíveis ({activeCar === 1 ? d1Obj?.nome : d2Obj?.nome}
                        )
                      </span>
                      <span className="text-xs font-mono text-slate-400">
                        Inventário unificado do fim de semana
                      </span>
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="pt-4">
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                      {driverInventory.map((set) => {
                        const isSelected = selectedTyreSetId === set.id
                        const isWorn = set.lifePct < 30
                        return (
                          <div
                            key={set.id}
                            onClick={() => !isWorn && setSelectedTyreSetId(set.id)}
                            className={`p-3 rounded-lg border text-center transition-all cursor-pointer relative ${
                              isSelected
                                ? 'bg-purple-950/60 border-purple-500 ring-2 ring-purple-500/40'
                                : isWorn
                                  ? 'bg-slate-950/40 border-slate-800 opacity-40 cursor-not-allowed'
                                  : 'bg-slate-950/60 border-slate-800 hover:border-slate-700'
                            }`}
                          >
                            <img
                              src={TYRE_COMPOUND_IMAGES[set.compound]}
                              alt={set.compound}
                              className="h-10 w-10 mx-auto object-contain drop-shadow"
                            />
                            <div className="font-bold text-xs text-white mt-1">
                              {set.compound} #{set.setNumber}
                            </div>
                            <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                              Vida: {Math.round(set.lifePct)}%
                            </div>
                            <div className="text-[10px] text-slate-500 font-mono">
                              {set.lapsUsed} voltas rodadas
                            </div>
                            {isSelected && (
                              <div className="absolute top-1.5 right-1.5">
                                <CheckCircle2 className="h-3.5 w-3.5 text-purple-400" />
                              </div>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  </CardContent>
                </Card>

                {/* Ajustes Finos de Setup */}
                <Card className="bg-slate-900/80 border-slate-800">
                  <CardHeader className="pb-3 border-b border-slate-800/80">
                    <CardTitle className="text-base font-bold text-white flex items-center justify-between">
                      <span className="flex items-center gap-2">
                        <Wrench className="h-4 w-4 text-purple-400" />
                        Ajuste Aerodinâmico e Mecânico (Carro #{activeCar})
                      </span>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 text-xs text-slate-400 hover:text-white"
                        onClick={() => setActiveSetup({ ...DEFAULT_CAR_SETUP })}
                      >
                        <RotateCcw className="h-3 w-3 mr-1" />
                        Restaurar Padrão
                      </Button>
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="pt-4 space-y-4 text-xs">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {/* Asa Aerodinâmica */}
                      <div className="space-y-1.5 bg-slate-950/50 p-3 rounded-lg border border-slate-800">
                        <div className="flex justify-between text-slate-300">
                          <span>Asa Aerodinâmica</span>
                          <span className="font-mono font-bold text-purple-400">
                            {activeSetup.aeroWingAngle} / 10
                          </span>
                        </div>
                        <Slider
                          value={[activeSetup.aeroWingAngle]}
                          min={1}
                          max={10}
                          step={1}
                          disabled={isRunningRun}
                          onValueChange={([val]) =>
                            setActiveSetup({ ...activeSetup, aeroWingAngle: val })
                          }
                        />
                      </div>

                      {/* Altura do Solo */}
                      <div className="space-y-1.5 bg-slate-950/50 p-3 rounded-lg border border-slate-800">
                        <div className="flex justify-between text-slate-300">
                          <span>Altura do Solo</span>
                          <span className="font-mono font-bold text-purple-400">
                            {activeSetup.rideHeight} / 10
                          </span>
                        </div>
                        <Slider
                          value={[activeSetup.rideHeight]}
                          min={1}
                          max={10}
                          step={1}
                          disabled={isRunningRun}
                          onValueChange={([val]) =>
                            setActiveSetup({ ...activeSetup, rideHeight: val })
                          }
                        />
                      </div>

                      {/* Barra Antitorção */}
                      <div className="space-y-1.5 bg-slate-950/50 p-3 rounded-lg border border-slate-800">
                        <div className="flex justify-between text-slate-300">
                          <span>Barra Antitorção</span>
                          <span className="font-mono font-bold text-purple-400">
                            {activeSetup.antiRollStiffness} / 10
                          </span>
                        </div>
                        <Slider
                          value={[activeSetup.antiRollStiffness]}
                          min={1}
                          max={10}
                          step={1}
                          disabled={isRunningRun}
                          onValueChange={([val]) =>
                            setActiveSetup({ ...activeSetup, antiRollStiffness: val })
                          }
                        />
                      </div>

                      {/* Relação de Marchas */}
                      <div className="space-y-1.5 bg-slate-950/50 p-3 rounded-lg border border-slate-800">
                        <div className="flex justify-between text-slate-300">
                          <span>Relação de Marchas</span>
                          <span className="font-mono font-bold text-purple-400">
                            {activeSetup.gearRatioBias} / 10
                          </span>
                        </div>
                        <Slider
                          value={[activeSetup.gearRatioBias]}
                          min={1}
                          max={10}
                          step={1}
                          disabled={isRunningRun}
                          onValueChange={([val]) =>
                            setActiveSetup({ ...activeSetup, gearRatioBias: val })
                          }
                        />
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </div>

              {/* Coluna 3: Lançamento de Volta Rápida e Feedback */}
              <div className="space-y-6">
                <Card className="bg-slate-900/90 border-purple-500/30 shadow-lg">
                  <CardHeader className="pb-3 border-b border-slate-800">
                    <CardTitle className="text-base font-bold text-white flex items-center justify-between">
                      <span>Lançar Tentativa ({stageCode})</span>
                      <Badge className="bg-purple-600 text-white font-mono text-xs">
                        Carro #{activeCar}
                      </Badge>
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="pt-4 space-y-4">
                    {/* Botão de Envio de Carro para a Pista */}
                    {/* APEX-UX-QL-01 — UM CARRO OU OS DOIS.
                        Dois comandos explícitos: o do box manda SÓ o carro ativo;
                        o segundo manda os dois elegíveis, cada um com o seu pneu. */}
                    <div className="space-y-2">
                      <Button
                        size="lg"
                        className="w-full bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white font-bold text-sm h-12 shadow-md"
                        onClick={() => handleLaunchQualiAttempt('ativo')}
                        disabled={
                          isRunningRun ||
                          !selectedTyreSetId ||
                          !isActiveCarEligible ||
                          sessionData.timeElapsedMinutes >= sessionData.durationMinutes
                        }
                      >
                        {isRunningRun ? (
                          <>
                            <Timer className="h-5 w-5 mr-2 animate-spin" />
                            Volta em Andamento...
                          </>
                        ) : (
                          <>
                            <Play className="h-5 w-5 mr-2 fill-current" />
                            Enviar Carro #{activeCar} para a Pista
                          </>
                        )}
                      </Button>

                      <Button
                        size="lg"
                        variant="outline"
                        className="w-full border-purple-500/60 bg-purple-950/30 text-purple-100 hover:bg-purple-900/40 font-bold text-sm h-11"
                        onClick={() => handleLaunchQualiAttempt('ambos')}
                        disabled={
                          isRunningRun ||
                          !isCar1Eligible ||
                          !isCar2Eligible ||
                          !car1TyreSetId ||
                          !car2TyreSetId ||
                          sessionData.timeElapsedMinutes >= sessionData.durationMinutes
                        }
                        title="Cada carro usa o jogo de pneu selecionado para ele"
                      >
                        <Play className="h-4 w-4 mr-2 fill-current" />
                        Enviar os dois carros para a Pista
                      </Button>
                    </div>
                    {/* Telemetria de Setores ao Vivo */}
                    {isRunningRun && (
                      <div className="space-y-2 bg-slate-950 p-3.5 rounded-lg border border-purple-500/40">
                        <div className="text-xs font-bold text-purple-300 flex items-center justify-between">
                          <span>Monitoramento de Volta Rápida</span>
                          <span className="font-mono">
                            {liveSectorProgress === 0
                              ? 'Out-Lap'
                              : liveSectorProgress === 1
                                ? 'Setor 1'
                                : liveSectorProgress === 2
                                  ? 'Setor 2'
                                  : 'Setor 3 / Linha'}
                          </span>
                        </div>
                        <div className="grid grid-cols-3 gap-2 text-center text-xs font-mono">
                          <div
                            className={`p-2 rounded border ${
                              liveSectorProgress >= 1
                                ? 'bg-purple-950 border-purple-500 text-purple-200'
                                : 'bg-slate-900 border-slate-800 text-slate-500'
                            }`}
                          >
                            S1:{' '}
                            {liveSectorProgress >= 1
                              ? `${lastAttemptResult?.sector1S.toFixed(3)}s`
                              : '---'}
                          </div>
                          <div
                            className={`p-2 rounded border ${
                              liveSectorProgress >= 2
                                ? 'bg-purple-950 border-purple-500 text-purple-200'
                                : 'bg-slate-900 border-slate-800 text-slate-500'
                            }`}
                          >
                            S2:{' '}
                            {liveSectorProgress >= 2
                              ? `${lastAttemptResult?.sector2S.toFixed(3)}s`
                              : '---'}
                          </div>
                          <div
                            className={`p-2 rounded border ${
                              liveSectorProgress >= 3
                                ? 'bg-purple-950 border-purple-500 text-purple-200'
                                : 'bg-slate-900 border-slate-800 text-slate-500'
                            }`}
                          >
                            S3:{' '}
                            {liveSectorProgress >= 3
                              ? `${lastAttemptResult?.sector3S.toFixed(3)}s`
                              : '---'}
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Último Resultado Aferido */}
                    {lastAttemptResult && !isRunningRun && (
                      <div className="bg-slate-950 p-3.5 rounded-lg border border-slate-800 space-y-2">
                        <div className="flex justify-between items-center text-xs">
                          <span className="text-slate-400">Última Volta ({stageCode}):</span>
                          <span className="font-mono font-bold text-white text-base">
                            {formatTimeS(lastAttemptResult.lapTimeS)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-[11px] font-mono text-slate-400 pt-1 border-t border-slate-800">
                          <span>Pneu: {lastAttemptResult.compound}</span>
                          <span>
                            Desgaste Acumulado: {lastAttemptResult.tyreWearPct.toFixed(1)}%
                          </span>
                        </div>
                      </div>
                    )}
                  </CardContent>
                </Card>
              </div>
            </div>
          )}
        </TabsContent>

        {/* Tab 2: Tabela de Classificação da Fase */}
        <TabsContent value="leaderboard">
          <Card className="bg-slate-900/80 border-slate-800">
            <CardHeader className="pb-3 border-b border-slate-800">
              <CardTitle className="text-base font-bold text-white flex items-center justify-between">
                <span>Tabela de Tempos — {sessionData.stageName}</span>
                <div className="flex items-center gap-3">
                  {!isPoleStage && (
                    <Badge
                      variant="outline"
                      className={
                        isSprint
                          ? 'border-cyan-500/40 text-cyan-300'
                          : 'border-purple-500/40 text-purple-300'
                      }
                    >
                      Zona de Corte: P1 a P{sessionData.cutoffAdvancingCount}
                    </Badge>
                  )}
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
                  {sessionData.leaderboard.map((entry) => {
                    const isManaged = entry.isPlayerTeam
                    const isCutBoundary =
                      !isPoleStage && entry.position === sessionData.cutoffAdvancingCount
                    const isBelowCut =
                      !isPoleStage && entry.position > sessionData.cutoffAdvancingCount

                    return (
                      <React.Fragment key={entry.driverId}>
                        <tr
                          className={
                            isManaged
                              ? isSprint
                                ? 'bg-cyan-950/40 text-white font-semibold'
                                : 'bg-purple-950/40 text-white font-semibold'
                              : isBelowCut
                                ? 'bg-red-950/10 text-slate-400 hover:bg-slate-800/40'
                                : 'hover:bg-slate-800/40 text-slate-200'
                          }
                        >
                          <td className="py-2.5 px-3 font-bold">
                            {entry.position === 1 ? (
                              <span
                                className={
                                  isSprint
                                    ? 'text-cyan-400 font-black'
                                    : 'text-purple-400 font-black'
                                }
                              >
                                1
                              </span>
                            ) : (
                              entry.position
                            )}
                          </td>
                          <td className="py-2.5 px-3 font-sans">
                            <span className="font-bold text-white">
                              {findCanonicalDriver(entry.driverId)?.nome || entry.driverName}
                            </span>
                            {isManaged && (
                              <Badge
                                className={`ml-2 text-[10px] ${
                                  isSprint
                                    ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40'
                                    : 'bg-purple-500/20 text-purple-300 border-purple-500/40'
                                }`}
                              >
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
                          <td
                            className={`py-2.5 px-3 text-right font-bold ${
                              isSprint ? 'text-cyan-300' : 'text-purple-300'
                            }`}
                          >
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
                            ) : isPoleStage ? (
                              <Badge
                                variant="outline"
                                className="text-[9px] border-amber-500/40 text-amber-400 bg-amber-950/20"
                              >
                                {entry.position === 1
                                  ? isSprint
                                    ? 'POLE SPRINT'
                                    : 'POLE POSITION'
                                  : `${stageCode} / P${entry.position}`}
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
                              --- LINHA DE CORTE DO {stageCode} (PILOTOS ABAIXO DESTA LINHA SÃO
                              ELIMINADOS) ---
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
