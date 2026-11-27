/**
 * APEX GP MANAGER 2.0 — TAREFA OFFLINE-04
 * Modal Interativo de Classificação (Qualifying Q1/Q2/Q3) no Modo Viagem.
 *
 * Contratos e Garantias:
 * 1. MODO VIAGEM visível e destacado: "Esta sessão será salva somente neste dispositivo".
 * 2. SESSION-SAVE-UX: Overlay "Salvando progresso...", botões desabilitados, bloqueio contra duplo clique,
 *    avanço de estágio ocorre exclusivamente após a transação IndexedDB ser confirmada.
 * 3. SETUP:
 *    - Opção A "Usar setup salvo do TL" (lê do snapshot local do TL1/TL2/TL3).
 *    - Opção B "Configurar manualmente" (permite ajuste fino antes do parque fechado).
 *    - Carro 1 e Carro 2 com acertos 100% independentes.
 * 4. PARQUE FECHADO:
 *    - Parque fechado canônico ativo; persistido no snapshot; reload não reabre configurações bloqueadas.
 * 5. PNEUS FÍSICOS REAIS:
 *    - Preserva tyreSetId, composto, desgaste, voltas e indisponibilidade.
 * 6. REQUISITO REGULAMENTAR FIA:
 *    - Q1 elimina os pilotos corretos conforme modelo online.
 *    - Q2 recebe apenas classificados de Q1.
 *    - Q3 recebe apenas classificados de Q2 e produz a classificação final na mesma estrutura canônica.
 * 7. ZERO WRITES REMOTOS:
 *    - 100% local no IndexedDB via offlineQualifyingService.
 */

import React, { useState, useEffect } from 'react'
import {
  offlineQualifyingService,
  type OfflineQualifyingContext,
  type QualifyingStageCode,
} from '@/services/offlineQualifyingService'
import type {
  WeekendProgressState,
  CarMechanicalSetup,
  QualifyingAttemptLap,
  QualifyingDriverEntry,
} from '@/services/weekendModel'
import type { PhysicalTyreSet } from '@/services/raceInteractiveModel'
import { TYRE_COMPOUND_IMAGES } from '@/components/InteractivePitStopModal'
import { SessionSaveOverlay } from './SessionSaveOverlay'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Slider } from '@/components/ui/slider'
import {
  Shield,
  Gauge,
  Play,
  CheckCircle2,
  AlertTriangle,
  History,
  Wrench,
  Clock,
  Layers,
  ChevronRight,
  Trophy,
} from 'lucide-react'
import { toast } from '@/hooks/use-toast'

interface OfflineQualifyingModalProps {
  context: OfflineQualifyingContext
  onClose: () => void
  onSessionCompleted: () => Promise<void> | void
}

export const OfflineQualifyingModal: React.FC<OfflineQualifyingModalProps> = ({
  context,
  onClose,
  onSessionCompleted,
}) => {
  const {
    career,
    currentEvent,
    currentCircuit,
    car1Driver,
    car2Driver,
    car1SavedPractices,
    car2SavedPractices,
    car1LatestPracticeSetup,
    car2LatestPracticeSetup,
  } = context

  // Estado mutável em memória da sessão durante a execução
  const [weekendState, setWeekendState] = useState<WeekendProgressState>(context.weekendState)
  const [stageCode, setStageCode] = useState<QualifyingStageCode>(context.currentStage)
  const [activeCar, setActiveCar] = useState<1 | 2>(1)

  // Origem do Setup: Treino Salvo vs Manual (independente por carro)
  const [car1SetupOrigin, setCar1SetupOrigin] = useState<'PRACTICE_SAVED' | 'MANUAL'>(
    car1LatestPracticeSetup ? 'PRACTICE_SAVED' : 'MANUAL',
  )
  const [car2SetupOrigin, setCar2SetupOrigin] = useState<'PRACTICE_SAVED' | 'MANUAL'>(
    car2LatestPracticeSetup ? 'PRACTICE_SAVED' : 'MANUAL',
  )

  // Acertos mecânicos independentes
  const [car1Setup, setCar1Setup] = useState<CarMechanicalSetup>(() => {
    if (car1LatestPracticeSetup) return { ...car1LatestPracticeSetup.setup }
    const initialQ1 = weekendState.qualifyingData?.[stageCode]?.carSetups?.car1
    if (initialQ1) return { ...initialQ1 }
    return {
      aeroWingAngle: 5,
      rideHeight: 5,
      antiRollStiffness: 5,
      camberAngle: 5,
      gearRatioBias: 5,
      brakeBias: 55,
    }
  })

  const [car2Setup, setCar2Setup] = useState<CarMechanicalSetup>(() => {
    if (car2LatestPracticeSetup) return { ...car2LatestPracticeSetup.setup }
    const initialQ1 = weekendState.qualifyingData?.[stageCode]?.carSetups?.car2
    if (initialQ1) return { ...initialQ1 }
    return {
      aeroWingAngle: 5,
      rideHeight: 5,
      antiRollStiffness: 5,
      camberAngle: 5,
      gearRatioBias: 5,
      brakeBias: 55,
    }
  })

  // Jogo de pneus selecionado para a tentativa
  const [selectedTyreIdCar1, setSelectedTyreIdCar1] = useState<string>('')
  const [selectedTyreIdCar2, setSelectedTyreIdCar2] = useState<string>('')

  // Estados de controle e bloqueio (SESSION-SAVE-UX)
  const [isRunningAttempt, setIsRunningAttempt] = useState(false)
  const [isPersistingTransition, setIsPersistingTransition] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [activeTab, setActiveTab] = useState<'setup' | 'leaderboard' | 'finalGrid'>('setup')

  const activeDriver = activeCar === 1 ? car1Driver : car2Driver
  const activeSetup = activeCar === 1 ? car1Setup : car2Setup
  const setActiveSetup = (setup: CarMechanicalSetup) => {
    if (activeCar === 1) setCar1Setup({ ...setup })
    else setCar2Setup({ ...setup })
  }
  const activeSetupOrigin = activeCar === 1 ? car1SetupOrigin : car2SetupOrigin
  const activeSavedPractices = activeCar === 1 ? car1SavedPractices : car2SavedPractices

  const sessionData = weekendState.qualifyingData?.[stageCode]
  const attemptsHistory =
    activeCar === 1
      ? sessionData?.attemptsHistory?.car1 || []
      : sessionData?.attemptsHistory?.car2 || []

  // Pneus físicos do piloto ativo
  const playerInventory: PhysicalTyreSet[] =
    weekendState.tyreInventory?.[activeDriver.effectiveId] || []
  const availableTyres = playerInventory.filter(
    (t) => t.isAvailable !== false && t.lifePct > 0 && !t.allocatedToCarIndex,
  )

  // Auto-seleção de pneu disponível
  useEffect(() => {
    if (activeCar === 1) {
      if (!selectedTyreIdCar1 && availableTyres.length > 0) {
        // Preferência por SOFT
        const soft = availableTyres.find((t) => t.compound === 'SOFT')
        setSelectedTyreIdCar1(soft?.id || availableTyres[0].id)
      }
    } else {
      if (!selectedTyreIdCar2 && availableTyres.length > 0) {
        const soft = availableTyres.find((t) => t.compound === 'SOFT')
        setSelectedTyreIdCar2(soft?.id || availableTyres[0].id)
      }
    }
  }, [activeCar, availableTyres, selectedTyreIdCar1, selectedTyreIdCar2])

  // Lançar tentativa de volta rápida
  const handleLaunchAttempt = () => {
    if (isRunningAttempt || isPersistingTransition) return
    setErrorMsg(null)

    const selectedTyreId = activeCar === 1 ? selectedTyreIdCar1 : selectedTyreIdCar2
    if (!selectedTyreId) {
      setErrorMsg('Selecione um jogo de pneus físico disponível antes de ir à pista.')
      return
    }

    try {
      setIsRunningAttempt(true)
      const { updatedState, attempt } = offlineQualifyingService.runQualifyingAttempt(
        weekendState,
        stageCode,
        activeCar,
        activeDriver.effectiveId,
        {
          tyreSetId: selectedTyreId,
          setup: activeSetup,
        },
        currentCircuit,
        career,
        currentEvent.weather || 'SECO',
      )

      setWeekendState(updatedState)
      toast({
        title: `Tentativa Registrada — Carro #${activeCar}`,
        description: `Tempo: ${attempt.lapTimeS.toFixed(3)}s (${attempt.compound} · Setores: ${attempt.sector1S}s / ${attempt.sector2S}s / ${attempt.sector3S}s)`,
      })
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Falha ao registrar volta rápida.')
    } finally {
      setIsRunningAttempt(false)
    }
  }

  // Concluir estágio de classificação (Q1, Q2 ou Q3)
  const handleCompleteStage = async () => {
    if (isPersistingTransition || isRunningAttempt) return
    setErrorMsg(null)
    setIsPersistingTransition(true)

    try {
      const res = await offlineQualifyingService.completeQualifyingStage(
        context,
        weekendState,
        stageCode,
      )

      if (res.status === 'CONFLICT') {
        setErrorMsg(res.error || 'Conflito de revisão detectado no armazenamento local.')
        setIsPersistingTransition(false)
        return
      }

      if (res.status === 'FAILED') {
        setErrorMsg(res.error || 'Falha ao gravar estágio de classificação no IndexedDB.')
        setIsPersistingTransition(false)
        return
      }

      // Sucesso ou ALREADY_APPLIED
      toast({
        title: `Estágio ${stageCode} Concluído com Sucesso!`,
        description: `Revisão local avançada para #${res.resultingRevision}. Salvo apenas neste dispositivo.`,
      })

      // Se concluiu Q1, transiciona para Q2
      if (stageCode === 'Q1') {
        setStageCode('Q2')
        context.baseRevision = res.resultingRevision
        const refreshed = await offlineQualifyingService.loadQualifyingContext(
          context.userId,
          context.careerId,
        )
        if (refreshed.success && refreshed.context) {
          setWeekendState(refreshed.context.weekendState)
        }
      } else if (stageCode === 'Q2') {
        setStageCode('Q3')
        context.baseRevision = res.resultingRevision
        const refreshed = await offlineQualifyingService.loadQualifyingContext(
          context.userId,
          context.careerId,
        )
        if (refreshed.success && refreshed.context) {
          setWeekendState(refreshed.context.weekendState)
        }
      } else if (stageCode === 'Q3') {
        // Concluiu Qualifying completo
        setActiveTab('finalGrid')
        const refreshed = await offlineQualifyingService.loadQualifyingContext(
          context.userId,
          context.careerId,
        )
        if (refreshed.success && refreshed.context) {
          setWeekendState(refreshed.context.weekendState)
        }
        await onSessionCompleted()
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao concluir estágio de classificação.')
    } finally {
      setIsPersistingTransition(false)
    }
  }

  const selectedTyreId = activeCar === 1 ? selectedTyreIdCar1 : selectedTyreIdCar2
  const setSelectedTyreId = (id: string) => {
    if (activeCar === 1) setSelectedTyreIdCar1(id)
    else setSelectedTyreIdCar2(id)
  }

  const isQ3Finished =
    stageCode === 'Q3' &&
    Boolean(weekendState.qualifyingData?.Q3?.completed || weekendState.officialGrid)

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 md:p-6 overflow-y-auto">
      <SessionSaveOverlay
        isSaving={isPersistingTransition}
        message="Salvando progresso da Classificação no armazenamento local..."
      />

      <div className="bg-card border border-border/60 rounded-2xl max-w-5xl w-full max-h-[94vh] flex flex-col shadow-2xl overflow-hidden text-foreground">
        {/* Header do Modo Viagem */}
        <div className="px-6 py-4 border-b border-border/40 bg-muted/20 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-purple-500/10 border border-purple-500/30 flex items-center justify-center text-purple-400">
              <Trophy className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <Badge
                  variant="outline"
                  className="bg-purple-500/10 text-purple-400 border-purple-500/30 text-[10px] font-mono gap-1"
                >
                  <Shield className="w-3 h-3" /> MODO VIAGEM
                </Badge>
                <Badge variant="outline" className="text-[10px] font-mono">
                  Etapa {currentEvent.round}: {currentEvent.track_name} · {stageCode}
                </Badge>
                <Badge
                  variant="outline"
                  className="bg-amber-500/10 text-amber-400 border-amber-500/30 text-[10px] font-mono"
                >
                  PARQUE FECHADO ATIVO
                </Badge>
              </div>
              <h2 className="text-lg font-bold text-foreground mt-0.5">
                Classificação Oficial ({stageCode}) — Modo Offline
              </h2>
            </div>
          </div>

          <div className="text-right hidden sm:block">
            <span className="text-xs font-mono text-purple-400 block">
              Salva somente neste dispositivo
            </span>
            <span className="text-[10px] font-mono text-muted-foreground">
              Zero writes remotos · Outbox PENDING
            </span>
          </div>
        </div>

        {/* Banner Informativo Obrigatório */}
        <div className="px-6 py-2 bg-purple-950/30 border-b border-purple-500/20 text-purple-200 text-xs flex items-center justify-between">
          <span>
            Esta sessão utiliza o motor canônico de Qualifying com regras oficiais FIA de corte e
            eliminações (Q1 ➔ Q2 ➔ Q3).
          </span>
          <span className="font-mono text-[11px] text-purple-400">Rev #{context.baseRevision}</span>
        </div>

        {errorMsg && (
          <div className="m-4 p-3 rounded-xl bg-destructive/10 border border-destructive/30 text-destructive text-xs flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Abas Superiores: Garagem & Tentativas vs Tabela de Tempos vs Grid Final */}
        <div className="px-6 pt-3 border-b border-border/40 flex items-center gap-3 text-xs font-mono">
          <button
            onClick={() => setActiveTab('setup')}
            className={`pb-2 border-b-2 font-bold transition-all ${
              activeTab === 'setup'
                ? 'border-purple-500 text-purple-400'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            Garagem & Tentativas ({stageCode})
          </button>
          <button
            onClick={() => setActiveTab('leaderboard')}
            className={`pb-2 border-b-2 font-bold transition-all ${
              activeTab === 'leaderboard'
                ? 'border-purple-500 text-purple-400'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            Tabela de Tempos & Cortes ({sessionData?.leaderboard?.length || 0})
          </button>
          {weekendState.officialGrid && (
            <button
              onClick={() => setActiveTab('finalGrid')}
              className={`pb-2 border-b-2 font-bold transition-all ${
                activeTab === 'finalGrid'
                  ? 'border-purple-500 text-purple-400'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              Classificação Final do Qualifying (Grid)
            </button>
          )}
        </div>

        {/* Corpo do Modal */}
        <div className="p-6 flex-1 overflow-y-auto space-y-6">
          {activeTab === 'setup' && (
            <>
              {/* Seletor de Carro */}
              <div className="flex items-center justify-between border-b border-border/40 pb-4">
                <div className="flex items-center gap-2">
                  <Button
                    variant={activeCar === 1 ? 'default' : 'outline'}
                    size="sm"
                    onClick={() => setActiveCar(1)}
                    className="font-mono text-xs gap-2"
                  >
                    <span>Carro #1</span>
                    <span className="text-muted-foreground text-[10px]">({car1Driver.name})</span>
                  </Button>
                  <Button
                    variant={activeCar === 2 ? 'default' : 'outline'}
                    size="sm"
                    onClick={() => setActiveCar(2)}
                    className="font-mono text-xs gap-2"
                  >
                    <span>Carro #2</span>
                    <span className="text-muted-foreground text-[10px]">({car2Driver.name})</span>
                  </Button>
                </div>

                {/* Opção A: Usar setup salvo do TL / Opção B: Configurar Manualmente */}
                <div className="flex items-center gap-2">
                  <Button
                    variant={activeSetupOrigin === 'PRACTICE_SAVED' ? 'default' : 'outline'}
                    size="sm"
                    onClick={() => {
                      if (activeCar === 1) {
                        setCar1SetupOrigin('PRACTICE_SAVED')
                        if (car1LatestPracticeSetup) {
                          setCar1Setup({ ...car1LatestPracticeSetup.setup })
                        }
                      } else {
                        setCar2SetupOrigin('PRACTICE_SAVED')
                        if (car2LatestPracticeSetup) {
                          setCar2Setup({ ...car2LatestPracticeSetup.setup })
                        }
                      }
                      toast({
                        title: 'Setup do Treino Aplicado',
                        description: `Acerto mecânico salvo no TL carregado para o Carro #${activeCar}.`,
                      })
                    }}
                    className="text-xs font-mono gap-1.5"
                  >
                    <History className="w-3.5 h-3.5" />
                    Usar Setup Salvo do TL
                  </Button>
                  <Button
                    variant={activeSetupOrigin === 'MANUAL' ? 'default' : 'outline'}
                    size="sm"
                    onClick={() => {
                      if (activeCar === 1) setCar1SetupOrigin('MANUAL')
                      else setCar2SetupOrigin('MANUAL')
                    }}
                    className="text-xs font-mono gap-1.5"
                  >
                    <Wrench className="w-3.5 h-3.5" />
                    Configurar Manualmente
                  </Button>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Bloco Esquerda: Acerto Mecânico do Carro */}
                <Card className="border-border/40 bg-card/40">
                  <CardHeader className="pb-3">
                    <CardTitle className="text-sm font-bold flex items-center justify-between">
                      <span className="flex items-center gap-2">
                        <Gauge className="w-4 h-4 text-purple-400" />
                        Acerto Mecânico — Carro #{activeCar} ({activeDriver.name})
                      </span>
                      <Badge
                        variant="outline"
                        className="text-[10px] font-mono text-purple-400 border-purple-500/30"
                      >
                        {activeSetupOrigin === 'PRACTICE_SAVED' ? 'Origem: TL' : 'Origem: Manual'}
                      </Badge>
                    </CardTitle>
                    <CardDescription className="text-xs font-mono">
                      Sob Parque Fechado, o setup é fixado na saída do box para a volta rápida.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4 text-xs">
                    {/* Asa */}
                    <div className="space-y-1.5">
                      <div className="flex justify-between font-mono">
                        <span className="text-muted-foreground">Ângulo de Asa (Aero):</span>
                        <strong className="text-foreground">
                          {activeSetup.aeroWingAngle} / 10
                        </strong>
                      </div>
                      <Slider
                        min={1}
                        max={10}
                        step={1}
                        value={[activeSetup.aeroWingAngle]}
                        onValueChange={([v]) =>
                          setActiveSetup({ ...activeSetup, aeroWingAngle: v })
                        }
                        disabled={isRunningAttempt}
                      />
                    </div>

                    {/* Altura de Rodagem */}
                    <div className="space-y-1.5">
                      <div className="flex justify-between font-mono">
                        <span className="text-muted-foreground">Altura de Rodagem:</span>
                        <strong className="text-foreground">{activeSetup.rideHeight} / 10</strong>
                      </div>
                      <Slider
                        min={1}
                        max={10}
                        step={1}
                        value={[activeSetup.rideHeight]}
                        onValueChange={([v]) => setActiveSetup({ ...activeSetup, rideHeight: v })}
                        disabled={isRunningAttempt}
                      />
                    </div>

                    {/* Barra Estabilizadora */}
                    <div className="space-y-1.5">
                      <div className="flex justify-between font-mono">
                        <span className="text-muted-foreground">Barra Antitorção:</span>
                        <strong className="text-foreground">
                          {activeSetup.antiRollStiffness} / 10
                        </strong>
                      </div>
                      <Slider
                        min={1}
                        max={10}
                        step={1}
                        value={[activeSetup.antiRollStiffness]}
                        onValueChange={([v]) =>
                          setActiveSetup({ ...activeSetup, antiRollStiffness: v })
                        }
                        disabled={isRunningAttempt}
                      />
                    </div>

                    {/* Relação de Marchas */}
                    <div className="space-y-1.5">
                      <div className="flex justify-between font-mono">
                        <span className="text-muted-foreground">Relação de Marchas:</span>
                        <strong className="text-foreground">
                          {activeSetup.gearRatioBias} / 10
                        </strong>
                      </div>
                      <Slider
                        min={1}
                        max={10}
                        step={1}
                        value={[activeSetup.gearRatioBias]}
                        onValueChange={([v]) =>
                          setActiveSetup({ ...activeSetup, gearRatioBias: v })
                        }
                        disabled={isRunningAttempt}
                      />
                    </div>

                    {/* Balanço de Freio */}
                    <div className="space-y-1.5">
                      <div className="flex justify-between font-mono">
                        <span className="text-muted-foreground">Balanço de Freio:</span>
                        <strong className="text-foreground">{activeSetup.brakeBias}%</strong>
                      </div>
                      <Slider
                        min={50}
                        max={65}
                        step={1}
                        value={[activeSetup.brakeBias]}
                        onValueChange={([v]) => setActiveSetup({ ...activeSetup, brakeBias: v })}
                        disabled={isRunningAttempt}
                      />
                    </div>
                  </CardContent>
                </Card>

                {/* Bloco Direita: Inventário de Pneus & Lançamento de Volta Rápida */}
                <div className="space-y-6">
                  <Card className="border-border/40 bg-card/40">
                    <CardHeader className="pb-3">
                      <CardTitle className="text-sm font-bold flex items-center justify-between">
                        <span className="flex items-center gap-2">
                          <Layers className="w-4 h-4 text-purple-400" />
                          Inventário Físico de Pneus
                        </span>
                        <span className="text-xs font-mono text-muted-foreground">
                          {activeDriver.name}
                        </span>
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-4 text-xs">
                      <div className="space-y-1.5">
                        <label className="text-muted-foreground font-mono">
                          Jogo Físico para a Tentativa ({stageCode}):
                        </label>
                        <select
                          value={selectedTyreId}
                          onChange={(e) => setSelectedTyreId(e.target.value)}
                          className="w-full bg-background border border-border/50 rounded-lg p-2 font-mono text-xs text-foreground focus:outline-none focus:border-purple-500"
                        >
                          {availableTyres.length === 0 ? (
                            <option value="">Nenhum jogo disponível</option>
                          ) : (
                            availableTyres.map((t) => (
                              <option key={t.id} value={t.id}>
                                #{t.setNumber} · {t.compound} ({t.lifePct}% vida · {t.lapsUsed}{' '}
                                voltas)
                              </option>
                            ))
                          )}
                        </select>
                      </div>

                      <Button
                        onClick={handleLaunchAttempt}
                        disabled={isRunningAttempt || !selectedTyreId || isPersistingTransition}
                        className="w-full gap-2 font-mono text-xs bg-purple-600 hover:bg-purple-500 text-white"
                        size="sm"
                      >
                        <Play className="w-3.5 h-3.5" />
                        {isRunningAttempt
                          ? 'Realizando volta rápida...'
                          : `Lançar Carro #${activeCar} para Volta Rápida (${stageCode})`}
                      </Button>
                    </CardContent>
                  </Card>

                  {/* Histórico de Tentativas do Carro Ativo */}
                  <div className="p-4 rounded-xl bg-black/30 border border-border/40 space-y-2">
                    <span className="text-xs font-mono font-bold text-foreground block">
                      Tentativas Realizadas — Carro #{activeCar} ({attemptsHistory.length}):
                    </span>
                    {attemptsHistory.length === 0 ? (
                      <p className="text-[11px] font-mono text-muted-foreground">
                        Nenhuma volta cronometrada realizada em {stageCode}.
                      </p>
                    ) : (
                      <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                        {attemptsHistory.map((att, i) => (
                          <div
                            key={att.timestamp || i}
                            className="p-2 rounded bg-muted/20 border border-border/30 flex items-center justify-between text-[11px] font-mono"
                          >
                            <div>
                              <strong>Volta #{att.attemptNumber}</strong> · {att.compound}
                              <span className="text-muted-foreground text-[10px] ml-2">
                                (S1: {att.sector1S}s | S2: {att.sector2S}s | S3: {att.sector3S}s)
                              </span>
                            </div>
                            <div className="text-right">
                              <span className="text-purple-400 font-bold">
                                {att.lapTimeS.toFixed(3)}s
                              </span>
                              <span className="text-muted-foreground text-[10px] block">
                                Pneu: {att.tyreWearPct}% desg.
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </>
          )}

          {activeTab === 'leaderboard' && sessionData && (
            <div className="space-y-4">
              <div className="flex items-center justify-between text-xs font-mono text-muted-foreground">
                <span>
                  Pilotos Elegíveis na Fase: <strong>{sessionData.totalParticipants}</strong>
                </span>
                <span>
                  Linha de Corte: Avançam os <strong>{sessionData.cutoffAdvancingCount}</strong>{' '}
                  primeiros
                </span>
              </div>

              <div className="border border-border/40 rounded-xl overflow-hidden bg-card/30">
                <table className="w-full text-xs font-mono">
                  <thead className="bg-muted/30 border-b border-border/40 text-muted-foreground text-left">
                    <tr>
                      <th className="p-2.5">Pos</th>
                      <th className="p-2.5">Piloto</th>
                      <th className="p-2.5">Equipe</th>
                      <th className="p-2.5">Melhor Tempo</th>
                      <th className="p-2.5">Gap</th>
                      <th className="p-2.5">Tentativas</th>
                      <th className="p-2.5">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sessionData.leaderboard.map((entry, idx) => {
                      const isCutLine = idx + 1 === sessionData.cutoffAdvancingCount
                      return (
                        <React.Fragment key={entry.driverId}>
                          <tr
                            className={`border-b border-border/20 ${
                              entry.isPlayerTeam ? 'bg-purple-950/20 font-bold' : ''
                            } ${entry.isEliminated ? 'text-muted-foreground/60' : ''}`}
                          >
                            <td className="p-2.5">{entry.position}</td>
                            <td className="p-2.5 flex items-center gap-1.5">
                              {entry.driverName}
                              {entry.isPlayerTeam && (
                                <Badge
                                  variant="outline"
                                  className="text-[9px] bg-purple-500/10 text-purple-400 border-purple-500/30"
                                >
                                  SEU CARRO
                                </Badge>
                              )}
                            </td>
                            <td className="p-2.5">{entry.teamName}</td>
                            <td className="p-2.5 text-purple-400 font-bold">
                              {entry.bestTimeS ? `${entry.bestTimeS.toFixed(3)}s` : 'Sem tempo'}
                            </td>
                            <td className="p-2.5 text-muted-foreground">
                              {entry.gapToLeaderS !== null
                                ? `+${entry.gapToLeaderS.toFixed(3)}s`
                                : '—'}
                            </td>
                            <td className="p-2.5">{entry.attemptsCount}</td>
                            <td className="p-2.5">
                              {entry.isEliminated ? (
                                <span className="text-rose-400 font-bold text-[10px]">
                                  ELIMINADO
                                </span>
                              ) : (
                                <span className="text-emerald-400 font-bold text-[10px]">
                                  CLASSIFICA
                                </span>
                              )}
                            </td>
                          </tr>
                          {isCutLine && (
                            <tr className="bg-rose-950/40 border-y-2 border-rose-500/50">
                              <td
                                colSpan={7}
                                className="py-1 px-2.5 text-[10px] text-rose-300 font-bold uppercase tracking-wider text-center"
                              >
                                — Linha de Corte de Eliminação ({stageCode}) —
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeTab === 'finalGrid' && weekendState.officialGrid && (
            <div className="space-y-4">
              <div className="p-3 rounded-xl bg-purple-950/30 border border-purple-500/30 text-xs font-mono text-purple-200 flex items-center justify-between">
                <span>Grid Oficial de Largada Homologado após Q1, Q2 e Q3.</span>
                <span className="text-emerald-400 font-bold">QUALIFYING OFFLINE CONCLUÍDO</span>
              </div>

              <div className="border border-border/40 rounded-xl overflow-hidden bg-card/30 max-h-96 overflow-y-auto">
                <table className="w-full text-xs font-mono">
                  <thead className="bg-muted/30 border-b border-border/40 text-muted-foreground text-left">
                    <tr>
                      <th className="p-2.5">Grid</th>
                      <th className="p-2.5">Piloto</th>
                      <th className="p-2.5">Equipe</th>
                      <th className="p-2.5">Fase</th>
                      <th className="p-2.5">Q1</th>
                      <th className="p-2.5">Q2</th>
                      <th className="p-2.5">Q3</th>
                      <th className="p-2.5">Melhor</th>
                    </tr>
                  </thead>
                  <tbody>
                    {weekendState.officialGrid.map((entry) => (
                      <tr
                        key={entry.driverId}
                        className={`border-b border-border/20 ${
                          entry.isPlayerTeam ? 'bg-purple-950/20 font-bold' : ''
                        }`}
                      >
                        <td className="p-2.5 font-bold">P{entry.gridPosition}</td>
                        <td className="p-2.5">{entry.driverName}</td>
                        <td className="p-2.5">{entry.teamName}</td>
                        <td className="p-2.5 text-purple-400">{entry.phaseReached}</td>
                        <td className="p-2.5 text-muted-foreground">
                          {entry.q1TimeS ? `${entry.q1TimeS.toFixed(3)}s` : '—'}
                        </td>
                        <td className="p-2.5 text-muted-foreground">
                          {entry.q2TimeS ? `${entry.q2TimeS.toFixed(3)}s` : '—'}
                        </td>
                        <td className="p-2.5 text-muted-foreground">
                          {entry.q3TimeS ? `${entry.q3TimeS.toFixed(3)}s` : '—'}
                        </td>
                        <td className="p-2.5 text-emerald-400 font-bold">
                          {entry.bestTimeS ? `${entry.bestTimeS.toFixed(3)}s` : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Rodapé com Avanço e Conclusão Atômica */}
        <div className="px-6 py-4 border-t border-border/40 bg-muted/20 flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="text-xs font-mono text-muted-foreground text-center sm:text-left">
            <span>
              Ao avançar, o progresso será salvo exclusivamente no IndexedDB local com revisão N+1.
            </span>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
            <Button
              variant="outline"
              size="sm"
              onClick={onClose}
              disabled={isPersistingTransition}
              className="font-mono text-xs"
            >
              Fechar
            </Button>

            {!isQ3Finished && (
              <Button
                onClick={handleCompleteStage}
                disabled={isPersistingTransition || isRunningAttempt}
                className="bg-purple-600 hover:bg-purple-500 text-white font-mono text-xs gap-1.5"
                size="sm"
              >
                <CheckCircle2 className="w-4 h-4" />
                {stageCode === 'Q1'
                  ? 'Concluir Q1 e Avançar para Q2'
                  : stageCode === 'Q2'
                    ? 'Concluir Q2 e Avançar para Q3'
                    : 'Concluir Q3 e Homologar Grid Oficial'}
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
export default OfflineQualifyingModal
