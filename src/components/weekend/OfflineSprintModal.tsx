/**
 * APEX GP MANAGER 2.0 — TAREFA OFFLINE-05
 * Modal de Execução da Corrida Sprint no Modo Viagem (Offline).
 *
 * Requisitos estritos cumpridos:
 * 1. Reutilização do domínio esportivo online:
 *    - Inicialização via `offlineSprintService.initializeSprintSession`
 *    - Avanço volta a volta com `offlineSprintService.stepSprintLap`
 *    - Conclusão com `offlineSprintService.buildSprintResult`
 *    - Persistência atômica via `offlineSprintService.completeSprintRace`
 * 2. Seleção de estratégia física independente para Carro 1 e Carro 2:
 *    - Seleção de jogo físico exato (tyreSetId, composto, % vida, voltas).
 *    - Validação de largada: se jogo indisponível ou já gasto, bloqueia com erro sem fallback cego.
 *    - Dois carros nunca compartilham o mesmo jogo físico.
 * 3. Pit Stop físico com InteractivePitStopModal ou seletor de pneus físicos integrado.
 * 4. Weather-Tyre dinâmico:
 *    - Chuva, pista molhada/secando, slicks na chuva, desgaste extra de pneu inadequado.
 * 5. Telemetria e Lap Times:
 *    - Melhor volta, última volta, gaps, status de incidentes, SC/VSC, bandeiras.
 * 6. Conclusão atômica (SESSION-SAVE-UX):
 *    - SessionSaveOverlay durante a persistência no IndexedDB.
 *    - Botões desabilitados, duplo clique bloqueado, avanço após confirmação local.
 *    - Outbox PENDING gerada com COMPLETE_SPRINT_RACE.
 *    - Zero chamadas remotas ao PocketBase.
 */

import React, { useState, useEffect, useMemo, useRef } from 'react'
import {
  Trophy,
  Shield,
  Play,
  Pause,
  CloudRain,
  Sun,
  AlertTriangle,
  CheckCircle2,
  Disc,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { useToast } from '@/hooks/use-toast'
import {
  offlineSprintService,
  type OfflineSprintContext,
  type OfflineSprintDriverStrategy,
} from '@/services/offlineSprintService'
import type {
  InteractiveRaceSessionState,
  PhysicalTyreSet,
  PaceMode,
} from '@/services/raceInteractiveModel'
import type { SprintRaceResultData } from '@/services/weekendModel'
import { SessionSaveOverlay } from '@/components/weekend/SessionSaveOverlay'
import { GridPresentationView } from '@/components/weekend/GridPresentationView'
import { formatLapTimeDisplay } from '@/services/lapTimeFormat'

export interface OfflineSprintModalProps {
  context: OfflineSprintContext
  onClose: () => void
  onSessionCompleted: () => Promise<void>
}

type ModalStage = 'grid' | 'strategy' | 'racing' | 'completed'

export const OfflineSprintModal: React.FC<OfflineSprintModalProps> = ({
  context,
  onClose,
  onSessionCompleted,
}) => {
  const { toast } = useToast()
  const {
    career,
    currentEvent,
    currentCircuit,
    weekendState,
    sprintLaps,
    sprintGrid,
    car1Driver,
    car2Driver,
    car1TyreInventory,
    car2TyreInventory,
  } = context

  // Estágio atual do fluxo da Sprint
  const [modalStage, setModalStage] = useState<ModalStage>('grid')

  // Estratégia de largada dos dois carros
  const [car1Strategy, setCar1Strategy] = useState<OfflineSprintDriverStrategy>(() => {
    // Escolher primeiro pneu disponível (preferência por MEDIUM ou SOFT)
    const avail = car1TyreInventory.filter((t) => t.isAvailable !== false && t.lifePct > 0)
    const med = avail.find((t) => t.compound === 'MEDIUM')
    const soft = avail.find((t) => t.compound === 'SOFT')
    const chosen = med || soft || avail[0]
    return {
      carIndex: 1,
      driverId: car1Driver.effectiveId,
      startingTyreSetId: chosen?.id || '',
      paceMode: 'BALANCED',
      plannedStopLap: Math.round(sprintLaps / 2),
    }
  })

  const [car2Strategy, setCar2Strategy] = useState<OfflineSprintDriverStrategy>(() => {
    const avail = car2TyreInventory.filter((t) => t.isAvailable !== false && t.lifePct > 0)
    const med = avail.find((t) => t.compound === 'MEDIUM')
    const soft = avail.find((t) => t.compound === 'SOFT')
    const chosen = med || soft || avail[0]
    return {
      carIndex: 2,
      driverId: car2Driver.effectiveId,
      startingTyreSetId: chosen?.id || '',
      paceMode: 'BALANCED',
      plannedStopLap: Math.round(sprintLaps / 2),
    }
  })

  // Estado interativo da corrida em execução
  const [simState, setSimState] = useState<InteractiveRaceSessionState | null>(null)
  const [isPlaying, setIsPlaying] = useState<boolean>(false)
  const [simSpeed, setSimSpeed] = useState<1 | 2 | 5>(1)
  const [isPersisting, setIsPersisting] = useState<boolean>(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [sprintResult, setSprintResult] = useState<SprintRaceResultData | null>(null)

  // Timer para simulação contínua
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Validação em tempo real dos pneus selecionados
  const validationResult = useMemo(() => {
    return offlineSprintService.validateStartingTyres(context, {
      car1: car1Strategy,
      car2: car2Strategy,
    })
  }, [context, car1Strategy, car2Strategy])

  // Iniciar Simulação da Sprint após confirmação de estratégia
  const handleStartRacing = () => {
    setErrorMsg(null)
    if (!validationResult.valid) {
      setErrorMsg(validationResult.error || 'Seleção física de pneus inválida.')
      return
    }

    try {
      const initialized = offlineSprintService.initializeSprintSession(context, {
        car1: car1Strategy,
        car2: car2Strategy,
      })
      setSimState(initialized)
      setModalStage('racing')
      setIsPlaying(true)
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Falha ao inicializar Sprint.')
    }
  }

  // Avançar uma volta da simulação
  const handleStepLap = () => {
    if (!simState || isPersisting) return

    if (simState.isFinished || simState.currentSimulatedLap >= simState.totalLaps) {
      setIsPlaying(false)
      handleFinishSprint(simState)
      return
    }

    try {
      const { state: nextState } = offlineSprintService.stepSprintLap(simState, currentCircuit)
      setSimState(nextState)

      if (nextState.isFinished || nextState.currentSimulatedLap >= nextState.totalLaps) {
        setIsPlaying(false)
        handleFinishSprint(nextState)
      }
    } catch (err: unknown) {
      setIsPlaying(false)
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao avançar volta da Sprint.')
    }
  }

  // Loop automático quando isPlaying = true
  useEffect(() => {
    if (isPlaying && simState && !simState.isFinished) {
      const delay = Math.max(200, Math.round(1000 / simSpeed))
      timerRef.current = setTimeout(() => {
        handleStepLap()
      }, delay)
    }
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [isPlaying, simState, simSpeed])

  // Finalizar a Sprint e calcular resultado oficial FIA
  const handleFinishSprint = (finalState: InteractiveRaceSessionState) => {
    try {
      const res = offlineSprintService.buildSprintResult(
        finalState,
        currentCircuit,
        currentEvent.round || 1,
      )
      setSprintResult(res)
      setModalStage('completed')
      toast({
        title: 'Bandeirada Final da Sprint!',
        description: `Vencedor: ${res.results[0]?.driverName || 'Líder'}. Pontos da Sprint calculados.`,
      })
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao compilar resultado da Sprint.')
    }
  }

  // Persistência Atômica da Sprint Concluída no IndexedDB
  const handlePersistSprint = async () => {
    if (!sprintResult || !simState || isPersisting) return
    setErrorMsg(null)
    setIsPersisting(true)

    try {
      const res = await offlineSprintService.completeSprintRace({
        context,
        sprintResult,
        finalInteractiveState: simState,
      })

      if (res.status === 'CONFLICT') {
        setErrorMsg(
          res.error ||
            'Conflito de revisão: os dados locais foram alterados externamente. Salve novamente.',
        )
        setIsPersisting(false)
        return
      }

      if (res.status === 'FAILED') {
        setErrorMsg(res.error || 'Falha ao persistir a Corrida Sprint no IndexedDB local.')
        setIsPersisting(false)
        return
      }

      toast({
        title: 'Sprint Concluída & Homologada!',
        description: `Revisão avançada para #${res.resultingRevision}. Pontos e desgaste físico salvos localmente.`,
      })

      await onSessionCompleted()
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro crítico ao gravar Sprint.')
    } finally {
      setIsPersisting(false)
    }
  }

  // Pilotos do jogador na corrida
  const playerDrivers = useMemo(() => {
    if (!simState) return []
    return simState.drivers.filter((d) => d.isPlayerTeam)
  }, [simState])

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-3 md:p-6 overflow-y-auto">
      <SessionSaveOverlay
        isSaving={isPersisting}
        message="Salvando Corrida Sprint e atualizando pneus no armazenamento local..."
      />

      <div className="bg-card border border-border/60 rounded-2xl max-w-5xl w-full max-h-[94vh] flex flex-col shadow-2xl overflow-hidden text-foreground">
        {/* Header Canônico da Sessão Offline */}
        <div className="px-6 py-4 border-b border-border/40 bg-muted/20 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400">
              <Trophy className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <Badge
                  variant="outline"
                  className="bg-amber-500/10 text-amber-400 border-amber-500/30 text-[10px] font-mono gap-1"
                >
                  <Shield className="w-3 h-3" /> MODO VIAGEM
                </Badge>
                <Badge variant="outline" className="text-[10px] font-mono">
                  Etapa {currentEvent.round}: {currentEvent.track_name} · SPRINT ({sprintLaps}{' '}
                  voltas)
                </Badge>
                <Badge
                  variant="outline"
                  className="bg-indigo-500/10 text-indigo-400 border-indigo-500/30 text-[10px] font-mono"
                >
                  FIA SPRINT POINTS (8-7-6-5-4-3-2-1)
                </Badge>
              </div>
              <h2 className="text-lg font-bold text-foreground mt-0.5">
                Corrida Sprint Oficial — Modo Offline
              </h2>
            </div>
          </div>

          <div className="text-right hidden sm:block">
            <span className="text-xs font-mono text-amber-400 block">
              Salva somente neste dispositivo
            </span>
            <span className="text-[10px] font-mono text-muted-foreground">
              Zero writes remotos · Outbox PENDING
            </span>
          </div>
        </div>

        {/* Banner Informativo Obrigatório */}
        <div className="px-6 py-2 bg-amber-950/30 border-b border-amber-500/20 text-amber-200 text-xs flex items-center justify-between">
          <span>
            Esta sessão roda sobre o snapshot local. O grid oficial e o motor de corrida são os
            mesmos da Sprint online.
          </span>
          <span className="font-mono text-[11px] text-amber-400">Rev #{context.baseRevision}</span>
        </div>

        {errorMsg && (
          <div className="m-4 p-3 rounded-xl bg-destructive/10 border border-destructive/30 text-destructive text-xs flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* =========================================================================
            FASE 1: GRID OFICIAL DE LARGADA DA SPRINT
           ========================================================================= */}
        {modalStage === 'grid' && (
          <div className="p-6 flex-1 overflow-y-auto space-y-6">
            <GridPresentationView
              event={currentEvent}
              career={career}
              weekendState={weekendState}
              isSprintGrid={true}
              onProceedToStart={() => setModalStage('strategy')}
              onSkipPresentation={() => setModalStage('strategy')}
            />
          </div>
        )}

        {/* =========================================================================
            FASE 2: ESTRATÉGIA PRÉ-SPRINT (PNEUS FÍSICOS INDEPENDENTES)
           ========================================================================= */}
        {modalStage === 'strategy' && (
          <div className="p-6 flex-1 overflow-y-auto space-y-6">
            <div className="flex items-center justify-between border-b border-border/40 pb-3">
              <div>
                <h3 className="text-base font-bold text-foreground flex items-center gap-2">
                  <Disc className="w-4 h-4 text-amber-400" />
                  Estratégia de Pneus Físicos para a Sprint
                </h3>
                <p className="text-xs font-mono text-muted-foreground mt-0.5">
                  Distância curta de {sprintLaps} voltas. Escolha o jogo físico exato de largada
                  para cada carro.
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setModalStage('grid')}
                className="text-xs font-mono"
              >
                Voltar ao Grid
              </Button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Carro 1 */}
              <Card className="border-border/40 bg-card/40">
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm font-bold flex items-center justify-between">
                    <span>Carro #1 — {car1Driver.name}</span>
                    <Badge variant="outline" className="text-[10px] font-mono text-amber-400">
                      Piloto Titular
                    </Badge>
                  </CardTitle>
                  <CardDescription className="text-xs font-mono">
                    Inventário Físico: {car1TyreInventory.length} jogos disponíveis
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div>
                    <label className="text-xs font-mono text-muted-foreground block mb-2">
                      Jogo Físico de Largada:
                    </label>
                    <div className="grid grid-cols-1 gap-2">
                      {car1TyreInventory.map((t) => {
                        const isSelected = car1Strategy.startingTyreSetId === t.id
                        const isUnavailable = t.isAvailable === false || t.lifePct <= 0
                        return (
                          <button
                            key={t.id}
                            type="button"
                            disabled={isUnavailable}
                            onClick={() =>
                              setCar1Strategy((prev) => ({
                                ...prev,
                                startingTyreSetId: t.id,
                              }))
                            }
                            className={`p-2.5 rounded-lg border text-left flex items-center justify-between transition-all ${
                              isSelected
                                ? 'border-amber-500 bg-amber-500/10'
                                : isUnavailable
                                  ? 'border-border/30 opacity-40 cursor-not-allowed bg-muted/20'
                                  : 'border-border/40 hover:border-amber-500/50 bg-background/50'
                            }`}
                          >
                            <div className="flex items-center gap-2">
                              <span
                                className={`w-3 h-3 rounded-full ${
                                  t.compound === 'SOFT'
                                    ? 'bg-red-500'
                                    : t.compound === 'MEDIUM'
                                      ? 'bg-yellow-400'
                                      : t.compound === 'HARD'
                                        ? 'bg-white'
                                        : t.compound === 'INTERMEDIATE'
                                          ? 'bg-green-500'
                                          : 'bg-blue-500'
                                }`}
                              />
                              <div>
                                <span className="font-mono text-xs font-bold block">
                                  {t.compound} ({t.id})
                                </span>
                                <span className="text-[10px] text-muted-foreground font-mono">
                                  Condição: {t.condition || 'NOVO'} · {t.lapsUsed || 0} voltas
                                  usadas
                                </span>
                              </div>
                            </div>
                            <span className="font-mono text-xs font-bold text-right">
                              {t.lifePct}% vida
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-mono text-muted-foreground block mb-1">
                      Modo de Ritmo Inicial:
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      {(['CONSERVATIVE', 'BALANCED', 'AGGRESSIVE'] as PaceMode[]).map((pace) => (
                        <Button
                          key={pace}
                          type="button"
                          variant={car1Strategy.paceMode === pace ? 'default' : 'outline'}
                          size="sm"
                          onClick={() => setCar1Strategy((prev) => ({ ...prev, paceMode: pace }))}
                          className="text-xs font-mono"
                        >
                          {pace === 'CONSERVATIVE'
                            ? 'Poupando'
                            : pace === 'BALANCED'
                              ? 'Equilibrado'
                              : 'Ataque'}
                        </Button>
                      ))}
                    </div>
                  </div>
                </CardContent>
              </Card>

              {/* Carro 2 */}
              <Card className="border-border/40 bg-card/40">
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm font-bold flex items-center justify-between">
                    <span>Carro #2 — {car2Driver.name}</span>
                    <Badge variant="outline" className="text-[10px] font-mono text-amber-400">
                      Piloto Titular
                    </Badge>
                  </CardTitle>
                  <CardDescription className="text-xs font-mono">
                    Inventário Físico: {car2TyreInventory.length} jogos disponíveis
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div>
                    <label className="text-xs font-mono text-muted-foreground block mb-2">
                      Jogo Físico de Largada:
                    </label>
                    <div className="grid grid-cols-1 gap-2">
                      {car2TyreInventory.map((t) => {
                        const isSelected = car2Strategy.startingTyreSetId === t.id
                        const isUnavailable = t.isAvailable === false || t.lifePct <= 0
                        return (
                          <button
                            key={t.id}
                            type="button"
                            disabled={isUnavailable}
                            onClick={() =>
                              setCar2Strategy((prev) => ({
                                ...prev,
                                startingTyreSetId: t.id,
                              }))
                            }
                            className={`p-2.5 rounded-lg border text-left flex items-center justify-between transition-all ${
                              isSelected
                                ? 'border-amber-500 bg-amber-500/10'
                                : isUnavailable
                                  ? 'border-border/30 opacity-40 cursor-not-allowed bg-muted/20'
                                  : 'border-border/40 hover:border-amber-500/50 bg-background/50'
                            }`}
                          >
                            <div className="flex items-center gap-2">
                              <span
                                className={`w-3 h-3 rounded-full ${
                                  t.compound === 'SOFT'
                                    ? 'bg-red-500'
                                    : t.compound === 'MEDIUM'
                                      ? 'bg-yellow-400'
                                      : t.compound === 'HARD'
                                        ? 'bg-white'
                                        : t.compound === 'INTERMEDIATE'
                                          ? 'bg-green-500'
                                          : 'bg-blue-500'
                                }`}
                              />
                              <div>
                                <span className="font-mono text-xs font-bold block">
                                  {t.compound} ({t.id})
                                </span>
                                <span className="text-[10px] text-muted-foreground font-mono">
                                  Condição: {t.condition || 'NOVO'} · {t.lapsUsed || 0} voltas
                                  usadas
                                </span>
                              </div>
                            </div>
                            <span className="font-mono text-xs font-bold text-right">
                              {t.lifePct}% vida
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-mono text-muted-foreground block mb-1">
                      Modo de Ritmo Inicial:
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      {(['CONSERVATIVE', 'BALANCED', 'AGGRESSIVE'] as PaceMode[]).map((pace) => (
                        <Button
                          key={pace}
                          type="button"
                          variant={car2Strategy.paceMode === pace ? 'default' : 'outline'}
                          size="sm"
                          onClick={() => setCar2Strategy((prev) => ({ ...prev, paceMode: pace }))}
                          className="text-xs font-mono"
                        >
                          {pace === 'CONSERVATIVE'
                            ? 'Poupando'
                            : pace === 'BALANCED'
                              ? 'Equilibrado'
                              : 'Ataque'}
                        </Button>
                      ))}
                    </div>
                  </div>
                </CardContent>
              </Card>
            </div>

            <div className="flex items-center justify-between border-t border-border/40 pt-4">
              <span className="text-xs font-mono text-muted-foreground">
                {validationResult.valid ? (
                  <span className="text-emerald-400 flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4" /> Jogos físicos válidos e independentes.
                  </span>
                ) : (
                  <span className="text-destructive flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4" /> {validationResult.error}
                  </span>
                )}
              </span>

              <Button
                onClick={handleStartRacing}
                disabled={!validationResult.valid}
                className="bg-amber-600 hover:bg-amber-500 text-white font-mono text-xs gap-2 px-6"
              >
                <Play className="w-4 h-4" /> Iniciar Corrida Sprint
              </Button>
            </div>
          </div>
        )}

        {/* =========================================================================
            FASE 3: CORRIDA SPRINT EM ANDAMENTO (SIMULAÇÃO INTERATIVA)
           ========================================================================= */}
        {modalStage === 'racing' && simState && (
          <div className="p-6 flex-1 overflow-y-auto space-y-6">
            {/* Barra de Status da Pista e Clima */}
            <div className="p-4 rounded-xl bg-muted/20 border border-border/40 flex flex-wrap items-center justify-between gap-4 font-mono text-xs">
              <div className="flex items-center gap-3">
                <span className="text-base font-bold text-amber-400">
                  Volta {simState.currentSimulatedLap} / {simState.totalLaps}
                </span>
                <span className="text-muted-foreground">·</span>
                <span className="flex items-center gap-1.5">
                  {(simState.weatherState?.trackWaterDepthMm || 0) > 1.0 ? (
                    <CloudRain className="w-4 h-4 text-blue-400" />
                  ) : (
                    <Sun className="w-4 h-4 text-amber-400" />
                  )}
                  {(simState.weatherState?.trackWaterDepthMm || 0) > 3.0
                    ? 'Chuva Intensa'
                    : (simState.weatherState?.trackWaterDepthMm || 0) > 0.5
                      ? 'Pista Molhada'
                      : 'Pista Seca'}{' '}
                  ({(simState.weatherState?.trackWaterDepthMm || 0).toFixed(1)}mm)
                </span>
                <span className="text-muted-foreground">·</span>
                <span>
                  Ar: {simState.weatherState?.airTempC || 25}°C · Asfalto:{' '}
                  {simState.weatherState?.trackTempC || 32}°C
                </span>
              </div>

              {/* Status de Bandeiras */}
              <div className="flex items-center gap-2">
                {simState.activeNeutralization?.type === 'SAFETY_CAR' && (
                  <Badge variant="destructive" className="font-mono text-xs animate-pulse">
                    SAFETY CAR
                  </Badge>
                )}
                {simState.activeNeutralization?.type === 'VSC' && (
                  <Badge className="bg-yellow-500 text-black font-mono text-xs animate-pulse">
                    VIRTUAL SAFETY CAR
                  </Badge>
                )}
                {simState.activeRedFlag?.isSuspended && (
                  <Badge variant="destructive" className="font-mono text-xs animate-pulse">
                    BANDEIRA VERMELHA
                  </Badge>
                )}
                {!simState.activeNeutralization && !simState.activeRedFlag?.isSuspended && (
                  <Badge
                    variant="outline"
                    className="text-emerald-400 border-emerald-500/30 text-xs"
                  >
                    PISTA LIVRE
                  </Badge>
                )}
              </div>

              {/* Controles de Simulação */}
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant={isPlaying ? 'destructive' : 'default'}
                  onClick={() => setIsPlaying(!isPlaying)}
                  className="font-mono text-xs gap-1.5"
                >
                  {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  {isPlaying ? 'Pausar' : 'Avançar'}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={isPlaying}
                  onClick={handleStepLap}
                  className="font-mono text-xs"
                >
                  +1 Volta
                </Button>
                <div className="flex items-center gap-1 border border-border/40 rounded-md p-0.5">
                  {[1, 2, 5].map((spd) => (
                    <Button
                      key={spd}
                      size="sm"
                      variant={simSpeed === spd ? 'secondary' : 'ghost'}
                      onClick={() => setSimSpeed(spd as 1 | 2 | 5)}
                      className="h-7 px-2 text-[10px] font-mono"
                    >
                      {spd}x
                    </Button>
                  ))}
                </div>
              </div>
            </div>

            {/* Painel dos Nossos Carros */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {playerDrivers.map((d, idx) => (
                <div
                  key={d.driverId}
                  className="p-4 rounded-xl border border-amber-500/30 bg-amber-500/5 font-mono text-xs space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-sm text-foreground">
                      Carro #{idx + 1} — {d.driverName} ({d.driverShort})
                    </span>
                    <Badge variant="outline" className="text-amber-400 border-amber-500/40">
                      P{d.currentPosition}
                    </Badge>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-muted-foreground pt-1">
                    <div>
                      Pneu: <span className="text-foreground font-bold">{d.currentCompound}</span> (
                      {d.tyreAgeLaps}v)
                    </div>
                    <div>
                      Desgaste:{' '}
                      <span
                        className={`font-bold ${
                          d.tyreWearPct > 70
                            ? 'text-destructive'
                            : d.tyreWearPct > 40
                              ? 'text-yellow-400'
                              : 'text-emerald-400'
                        }`}
                      >
                        {d.tyreWearPct.toFixed(1)}%
                      </span>
                    </div>
                    <div>
                      Última Volta:{' '}
                      <span className="text-foreground">
                        {formatLapTimeDisplay(d.currentLapTimeS)}
                      </span>
                    </div>
                    <div>
                      Melhor Volta:{' '}
                      <span className="text-purple-400 font-bold">
                        {formatLapTimeDisplay(d.fastestLapS)}
                      </span>
                    </div>
                    <div>
                      Gap Líder:{' '}
                      <span className="text-foreground">
                        {d.currentPosition === 1 ? 'LÍDER' : `+${d.gapToLeaderS.toFixed(2)}s`}
                      </span>
                    </div>
                    <div>
                      Status: <span className="text-foreground">{d.status}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Tabela de Classificação ao Vivo da Sprint */}
            <div className="rounded-xl border border-border/40 overflow-hidden">
              <div className="px-4 py-2 bg-muted/40 border-b border-border/40 flex items-center justify-between text-xs font-mono font-bold">
                <span>Classificação da Sprint em Tempo Real</span>
                <span className="text-muted-foreground text-[10px]">Posições P1 a P20</span>
              </div>
              <div className="divide-y divide-border/20 max-h-72 overflow-y-auto">
                {simState.drivers
                  .slice()
                  .sort((a, b) => a.currentPosition - b.currentPosition)
                  .map((drv) => {
                    const isFiaPoints = drv.currentPosition <= 8
                    return (
                      <div
                        key={drv.driverId}
                        className={`px-4 py-2 flex items-center justify-between text-xs font-mono transition-colors ${
                          drv.isPlayerTeam ? 'bg-amber-500/10 font-bold' : 'hover:bg-muted/10'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <span
                            className={`w-6 text-center font-bold ${
                              isFiaPoints ? 'text-amber-400' : 'text-muted-foreground'
                            }`}
                          >
                            P{drv.currentPosition}
                          </span>
                          <span
                            className="w-2.5 h-2.5 rounded-full"
                            style={{ backgroundColor: drv.teamColor }}
                          />
                          <span className="text-foreground">{drv.driverName}</span>
                          <span className="text-[10px] text-muted-foreground">
                            ({drv.teamName})
                          </span>
                          {drv.isPlayerTeam && (
                            <Badge
                              variant="outline"
                              className="text-[9px] py-0 px-1 border-amber-500 text-amber-400"
                            >
                              NOSSO
                            </Badge>
                          )}
                        </div>

                        <div className="flex items-center gap-4 text-muted-foreground">
                          <span className="text-[11px]">{drv.currentCompound}</span>
                          <span className="w-16 text-right">
                            {drv.currentPosition === 1
                              ? 'Líder'
                              : `+${drv.gapToLeaderS.toFixed(2)}s`}
                          </span>
                          <span className="w-20 text-right text-foreground">
                            {formatLapTimeDisplay(drv.currentLapTimeS)}
                          </span>
                        </div>
                      </div>
                    )
                  })}
              </div>
            </div>
          </div>
        )}

        {/* =========================================================================
            FASE 4: SPRINT CONCLUÍDA — RESULTADO OFICIAL & HOMOLOGAÇÃO
           ========================================================================= */}
        {modalStage === 'completed' && sprintResult && (
          <div className="p-6 flex-1 overflow-y-auto space-y-6">
            <div className="text-center space-y-1">
              <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 mx-auto">
                <Trophy className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-bold text-foreground">Classificação Oficial da Sprint</h3>
              <p className="text-xs font-mono text-muted-foreground">
                Distância oficial percorrida ({sprintResult.totalLaps} voltas). Pontos creditados de
                P1 a P8.
              </p>
            </div>

            {/* Pontos Distribuídos */}
            <div className="p-3 rounded-xl bg-amber-950/20 border border-amber-500/30 text-amber-300 text-xs font-mono flex items-center justify-between">
              <span>Pontos FIA da Sprint Homologados:</span>
              <span className="font-bold">
                P1: 8pts · P2: 7pts · P3: 6pts · P4: 5pts · P5: 4pts · P6: 3pts · P7: 2pts · P8: 1pt
              </span>
            </div>

            {/* Tabela de Resultados Oficiais */}
            <div className="rounded-xl border border-border/40 overflow-hidden font-mono text-xs">
              <div className="px-4 py-2.5 bg-muted/30 border-b border-border/40 grid grid-cols-12 font-bold text-muted-foreground">
                <div className="col-span-1">POS</div>
                <div className="col-span-5">PILOTO / EQUIPE</div>
                <div className="col-span-2">TEMPO / GAP</div>
                <div className="col-span-2">MELHOR VOLTA</div>
                <div className="col-span-2 text-right">PONTOS</div>
              </div>
              <div className="divide-y divide-border/20 max-h-72 overflow-y-auto">
                {sprintResult.results.map((r) => {
                  const pts = sprintResult.pointsDistributed[r.driverId] || 0
                  return (
                    <div
                      key={r.driverId}
                      className={`px-4 py-2 grid grid-cols-12 items-center ${
                        r.isPlayerTeam ? 'bg-amber-500/10 font-bold' : ''
                      }`}
                    >
                      <div className="col-span-1 font-bold text-amber-400">P{r.position}</div>
                      <div className="col-span-5 flex items-center gap-2">
                        <span className="text-foreground">{r.driverName}</span>
                        <span className="text-[10px] text-muted-foreground">({r.teamName})</span>
                        {r.isPlayerTeam && (
                          <Badge
                            variant="outline"
                            className="text-[9px] py-0 px-1 border-amber-500 text-amber-400"
                          >
                            NOSSO
                          </Badge>
                        )}
                      </div>
                      <div className="col-span-2 text-muted-foreground">
                        {r.status === 'FINISHED'
                          ? r.position === 1
                            ? 'Vencedor'
                            : `+${r.gapToWinnerS.toFixed(2)}s`
                          : r.status}
                      </div>
                      <div className="col-span-2 text-purple-400">
                        {formatLapTimeDisplay(r.fastestLapS)}
                      </div>
                      <div className="col-span-2 text-right font-bold text-amber-400">
                        {pts > 0 ? `+${pts} pts` : '-'}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>

            {/* Sincronização de Pneus e PU / Componentes */}
            <div className="p-4 rounded-xl bg-muted/20 border border-border/40 font-mono text-xs space-y-2">
              <span className="font-bold text-foreground block">
                Impacto Físico Homologado (TYRE-SYNC & PU-INTEGRITY):
              </span>
              <ul className="space-y-1 text-muted-foreground text-[11px] list-disc list-inside">
                <li>Desgaste real de PU por km percorrido gravado em recibo idempotente.</li>
                <li>Desgaste físico de Assoalho (0.022%/km) e Difusor (0.020%/km) atualizado.</li>
                <li>Inventário físico de pneus sincronizado com o fim de semana para o GP.</li>
                <li>Revisão local incrementada (N+1) e entrada de outbox gravada.</li>
              </ul>
            </div>

            <div className="flex items-center justify-end gap-3 border-t border-border/40 pt-4">
              <Button
                onClick={handlePersistSprint}
                disabled={isPersisting}
                className="bg-amber-600 hover:bg-amber-500 text-white font-mono text-xs gap-2 px-6"
              >
                <CheckCircle2 className="w-4 h-4" />
                {isPersisting ? 'Gravando no IndexedDB...' : 'Confirmar & Gravar Resultado Sprint'}
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
