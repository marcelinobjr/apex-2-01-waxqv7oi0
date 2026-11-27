import React, { useState } from 'react'
import {
  Wrench,
  Gauge,
  Play,
  RotateCcw,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Shield,
  Layers,
  ChevronRight,
  Sparkles,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Slider } from '@/components/ui/slider'
import { SessionSaveOverlay } from '@/components/weekend/SessionSaveOverlay'
import { toast } from '@/hooks/use-toast'
import type { OfflinePracticeContext } from '@/services/offlinePracticeService'
import { offlinePracticeService } from '@/services/offlinePracticeService'
import {
  weekendStateService,
  extractPracticeWeatherCondition,
} from '@/services/weekendStateService'
import type { CarMechanicalSetup, PracticeStint } from '@/services/weekendModel'
import type { TyreCompoundExtended } from '@/services/raceInteractiveModel'

interface OfflinePracticeModalProps {
  context: OfflinePracticeContext
  onClose: () => void
  onSessionCompleted: () => void
}

export const OfflinePracticeModal: React.FC<OfflinePracticeModalProps> = ({
  context,
  onClose,
  onSessionCompleted,
}) => {
  const {
    currentEvent,
    currentCircuit,
    car1Driver,
    car2Driver,
    weekendState: initialState,
  } = context

  const [state, setState] = useState(initialState)
  const session = state.freePracticeData?.TL1

  const [activeCar, setActiveCar] = useState<1 | 2>(1)
  const activeDriver = activeCar === 1 ? car1Driver : car2Driver

  // Setup de cada carro
  const [car1Setup, setCar1Setup] = useState<CarMechanicalSetup>(
    session?.carSetups?.car1 || {
      aeroWingAngle: 5,
      rideHeight: 5,
      antiRollStiffness: 5,
      camberAngle: 5,
      gearRatioBias: 5,
      brakeBias: 56,
    },
  )

  const [car2Setup, setCar2Setup] = useState<CarMechanicalSetup>(
    session?.carSetups?.car2 || {
      aeroWingAngle: 5,
      rideHeight: 5,
      antiRollStiffness: 5,
      camberAngle: 5,
      gearRatioBias: 5,
      brakeBias: 56,
    },
  )

  const activeSetup = activeCar === 1 ? car1Setup : car2Setup
  const setActiveSetup = (s: CarMechanicalSetup) => {
    if (activeCar === 1) setCar1Setup(s)
    else setCar2Setup(s)
  }

  // Pneus e Stints
  const driverInventory = state.tyreInventory?.[activeDriver.effectiveId] || []
  const availableTyres = driverInventory.filter((t) => t.isAvailable !== false && t.lifePct > 0)
  const [selectedTyreId, setSelectedTyreId] = useState<string>(availableTyres[0]?.id || '')
  const [targetLaps, setTargetLaps] = useState<number>(6)
  const [program, setProgram] = useState<
    'AERODYNAMICS' | 'RACE_PACE' | 'QUALIFYING_SIM' | 'TYRE_TEST'
  >('RACE_PACE')

  // Feedback do piloto ativo
  const currentFeedback = activeCar === 1 ? session?.feedback?.car1 : session?.feedback?.car2
  const activeStints =
    activeCar === 1 ? session?.stintsHistory?.car1 || [] : session?.stintsHistory?.car2 || []

  // Estados de simulação e persistência
  const [isRunningStint, setIsRunningStint] = useState(false)
  const [isPersistingTransition, setIsPersistingTransition] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  // Salvar acerto do carro ativo localmente no snapshot (OFFLINE-03 Requisito 16)
  const handleSaveSetupLocally = async () => {
    setIsPersistingTransition(true)
    setErrorMsg(null)
    try {
      const res = await offlinePracticeService.savePracticeSetup(
        context.userId,
        context.careerId,
        context.baseRevision,
        currentEvent.id,
        activeCar,
        activeSetup,
        currentCircuit,
      )

      if (res.status === 'SUCCESS') {
        toast({
          title: 'Acerto Salvo Localmente',
          description: `Acerto mecânico do Carro #${activeCar} persistido no snapshot local.`,
        })
      } else if (res.status === 'CONFLICT') {
        setErrorMsg(
          'Conflito de revisão ao salvar acerto: a cópia local foi alterada externamente.',
        )
      } else {
        setErrorMsg(res.error || 'Falha ao salvar acerto mecânico.')
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err))
    } finally {
      setIsPersistingTransition(false)
    }
  }

  // Lançar stint com o carro ativo usando motor canônico weekendStateService.runPracticeStint
  const handleRunStint = () => {
    if (!selectedTyreId) {
      toast({
        title: 'Selecione um jogo de pneus',
        description: 'É necessário escolher um conjunto do inventário físico para sair à pista.',
        variant: 'destructive',
      })
      return
    }

    setIsRunningStint(true)
    setErrorMsg(null)

    try {
      const weatherCond = extractPracticeWeatherCondition(currentEvent.weather)
      const { updatedState } = weekendStateService.runPracticeStint(
        state,
        'TL1',
        activeCar,
        activeDriver.effectiveId,
        {
          tyreSetId: selectedTyreId,
          targetLaps,
          setup: activeSetup,
          program,
        },
        currentCircuit,
        context.career,
        weatherCond,
      )

      setState(updatedState)
      toast({
        title: `Stint Concluído (Carro #${activeCar})`,
        description: `${targetLaps} voltas executadas na simulação física local.`,
      })
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err))
    } finally {
      setIsRunningStint(false)
    }
  }

  // Concluir a sessão TL1 no Modo Viagem
  const handleCompleteSession = async () => {
    setIsPersistingTransition(true)
    setErrorMsg(null)

    try {
      // Se não fez nenhum stint, simula volta de instalação para garantir dados mínimos
      let finalState = { ...state }
      const weatherCond = extractPracticeWeatherCondition(currentEvent.weather)

      if ((finalState.freePracticeData?.TL1?.stintsHistory?.car1?.length || 0) === 0) {
        const tyre1 = finalState.tyreInventory?.[car1Driver.effectiveId]?.find(
          (t) => t.lifePct > 30,
        )
        if (tyre1) {
          const r1 = weekendStateService.runPracticeStint(
            finalState,
            'TL1',
            1,
            car1Driver.effectiveId,
            { tyreSetId: tyre1.id, targetLaps: 5, setup: car1Setup, program: 'RACE_PACE' },
            currentCircuit,
            context.career,
            weatherCond,
          )
          finalState = r1.updatedState
        }
      }

      if ((finalState.freePracticeData?.TL1?.stintsHistory?.car2?.length || 0) === 0) {
        const tyre2 = finalState.tyreInventory?.[car2Driver.effectiveId]?.find(
          (t) => t.lifePct > 30,
        )
        if (tyre2) {
          const r2 = weekendStateService.runPracticeStint(
            finalState,
            'TL1',
            2,
            car2Driver.effectiveId,
            { tyreSetId: tyre2.id, targetLaps: 5, setup: car2Setup, program: 'RACE_PACE' },
            currentCircuit,
            context.career,
            weatherCond,
          )
          finalState = r2.updatedState
        }
      }

      // Executa mutação atômica canônica OFFLINE-03
      const mutResult = await offlinePracticeService.completePracticeSession(context, finalState)

      if (mutResult.status === 'SUCCESS' || mutResult.status === 'ALREADY_APPLIED') {
        toast({
          title: 'Treino Livre 1 Concluído',
          description: `Sessão gravada no armazenamento local (Rev #${mutResult.resultingRevision}).`,
        })
        onSessionCompleted()
      } else if (mutResult.status === 'CONFLICT') {
        setErrorMsg('Conflito de revisão: a cópia local foi atualizada durante a execução.')
      } else {
        setErrorMsg(mutResult.error || 'Falha ao persistir conclusão do Treino Livre.')
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err))
    } finally {
      setIsPersistingTransition(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 md:p-6 overflow-y-auto">
      <SessionSaveOverlay
        isSaving={isPersistingTransition}
        message="Salvando progresso no armazenamento local..."
      />

      <div className="bg-card border border-border/60 rounded-2xl max-w-5xl w-full max-h-[92vh] flex flex-col shadow-2xl overflow-hidden text-foreground">
        {/* Header do Modo Viagem */}
        <div className="px-6 py-4 border-b border-border/40 bg-muted/20 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center text-cyan-400">
              <Wrench className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <Badge
                  variant="outline"
                  className="bg-cyan-500/10 text-cyan-400 border-cyan-500/30 text-[10px] font-mono gap-1"
                >
                  <Shield className="w-3 h-3" /> MODO VIAGEM
                </Badge>
                <Badge variant="outline" className="text-[10px] font-mono">
                  Etapa {currentEvent.round}: {currentEvent.track_name} · TL1
                </Badge>
              </div>
              <h2 className="text-lg font-bold text-foreground mt-0.5">
                Treino Livre 1 (FP1) — Sessão Offline
              </h2>
            </div>
          </div>

          <div className="text-right hidden sm:block">
            <span className="text-xs font-mono text-cyan-400 block">
              Salva somente neste dispositivo
            </span>
            <span className="text-[10px] font-mono text-muted-foreground">
              Zero writes remotos · Outbox PENDING
            </span>
          </div>
        </div>

        {/* Banner Informativo Obrigatório */}
        <div className="px-6 py-2 bg-cyan-950/30 border-b border-cyan-500/20 text-cyan-200 text-xs flex items-center justify-between">
          <span>
            Esta sessão utiliza o motor esportivo oficial com física offline e persistência atômica
            no IndexedDB.
          </span>
          <span className="font-mono text-[11px] text-cyan-400">Rev #{context.baseRevision}</span>
        </div>

        {errorMsg && (
          <div className="m-4 p-3 rounded-xl bg-destructive/10 border border-destructive/30 text-destructive text-xs flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Corpo: Garagem e Configuração do TL1 */}
        <div className="p-6 flex-1 overflow-y-auto space-y-6">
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
                <span className="text-muted-foreground text-[10px]">
                  ({car1Driver.name} {car1Driver.isReserve ? '· RESERVA' : ''})
                </span>
              </Button>
              <Button
                variant={activeCar === 2 ? 'default' : 'outline'}
                size="sm"
                onClick={() => setActiveCar(2)}
                className="font-mono text-xs gap-2"
              >
                <span>Carro #2</span>
                <span className="text-muted-foreground text-[10px]">
                  ({car2Driver.name} {car2Driver.isReserve ? '· RESERVA' : ''})
                </span>
              </Button>
            </div>

            <Button
              variant="outline"
              size="sm"
              onClick={handleSaveSetupLocally}
              disabled={isPersistingTransition}
              className="text-xs font-mono gap-1.5"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-cyan-400" />
              Salvar Setup Carro #{activeCar}
            </Button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Bloco Esquerda: Ajuste Mecânico do Carro */}
            <Card className="border-border/40 bg-card/40">
              <CardHeader className="pb-3">
                <CardTitle className="text-sm font-bold flex items-center justify-between">
                  <span className="flex items-center gap-2">
                    <Gauge className="w-4 h-4 text-primary" />
                    Acerto Mecânico — Carro #{activeCar}
                  </span>
                  {activeDriver.isReserve && (
                    <Badge
                      variant="outline"
                      className="text-[10px] font-mono text-cyan-400 border-cyan-500/30"
                    >
                      Piloto Reserva
                    </Badge>
                  )}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 text-xs">
                {/* Asa / Downforce */}
                <div className="space-y-1.5">
                  <div className="flex justify-between font-mono">
                    <span className="text-muted-foreground">Ângulo de Asa (Aero):</span>
                    <strong className="text-foreground">{activeSetup.aeroWingAngle} / 10</strong>
                  </div>
                  <Slider
                    min={1}
                    max={10}
                    step={1}
                    value={[activeSetup.aeroWingAngle]}
                    onValueChange={([v]) => setActiveSetup({ ...activeSetup, aeroWingAngle: v })}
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
                  />
                </div>

                {/* Barra Estabilizadora */}
                <div className="space-y-1.5">
                  <div className="flex justify-between font-mono">
                    <span className="text-muted-foreground">Rigidez da Barra Estabilizadora:</span>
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
                  />
                </div>

                {/* Cambagem */}
                <div className="space-y-1.5">
                  <div className="flex justify-between font-mono">
                    <span className="text-muted-foreground">Ângulo de Cambagem:</span>
                    <strong className="text-foreground">{activeSetup.camberAngle} / 10</strong>
                  </div>
                  <Slider
                    min={1}
                    max={10}
                    step={1}
                    value={[activeSetup.camberAngle]}
                    onValueChange={([v]) => setActiveSetup({ ...activeSetup, camberAngle: v })}
                  />
                </div>

                {/* Relação de Marchas */}
                <div className="space-y-1.5">
                  <div className="flex justify-between font-mono">
                    <span className="text-muted-foreground">Relação de Marchas:</span>
                    <strong className="text-foreground">{activeSetup.gearRatioBias} / 10</strong>
                  </div>
                  <Slider
                    min={1}
                    max={10}
                    step={1}
                    value={[activeSetup.gearRatioBias]}
                    onValueChange={([v]) => setActiveSetup({ ...activeSetup, gearRatioBias: v })}
                  />
                </div>

                {/* Balanço de Freio */}
                <div className="space-y-1.5">
                  <div className="flex justify-between font-mono">
                    <span className="text-muted-foreground">Balanço de Freio Dianteiro:</span>
                    <strong className="text-foreground">{activeSetup.brakeBias}%</strong>
                  </div>
                  <Slider
                    min={50}
                    max={65}
                    step={1}
                    value={[activeSetup.brakeBias]}
                    onValueChange={([v]) => setActiveSetup({ ...activeSetup, brakeBias: v })}
                  />
                </div>
              </CardContent>
            </Card>

            {/* Bloco Direita: Planejamento de Stint e Execução */}
            <div className="space-y-6">
              <Card className="border-border/40 bg-card/40">
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm font-bold flex items-center justify-between">
                    <span className="flex items-center gap-2">
                      <Layers className="w-4 h-4 text-cyan-400" />
                      Inventário Físico & Programa do Stint
                    </span>
                    <span className="text-xs font-mono text-muted-foreground">
                      {activeDriver.name}
                    </span>
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4 text-xs">
                  {/* Seleção do Jogo Físico de Pneus */}
                  <div className="space-y-1.5">
                    <label className="text-muted-foreground font-mono">Jogo Físico de Pneus:</label>
                    <select
                      value={selectedTyreId}
                      onChange={(e) => setSelectedTyreId(e.target.value)}
                      className="w-full bg-background border border-border/50 rounded-lg p-2 font-mono text-xs text-foreground focus:outline-none focus:border-cyan-500"
                    >
                      {availableTyres.length === 0 ? (
                        <option value="">Nenhum jogo disponível</option>
                      ) : (
                        availableTyres.map((t) => (
                          <option key={t.id} value={t.id}>
                            #{t.setNumber} · {t.compound} · {t.condition} ({t.lifePct}% vida ·{' '}
                            {t.lapsUsed} voltas)
                          </option>
                        ))
                      )}
                    </select>
                  </div>

                  {/* Voltas Alvo e Programa */}
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label className="text-muted-foreground font-mono">Voltas Alvo:</label>
                      <select
                        value={targetLaps}
                        onChange={(e) => setTargetLaps(Number(e.target.value))}
                        className="w-full bg-background border border-border/50 rounded-lg p-2 font-mono text-xs text-foreground"
                      >
                        <option value={4}>4 voltas (Check rápido)</option>
                        <option value={6}>6 voltas (Padrão)</option>
                        <option value={8}>8 voltas (Stint longo)</option>
                        <option value={10}>10 voltas (Simulação)</option>
                      </select>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-muted-foreground font-mono">Programa de Treino:</label>
                      <select
                        value={program}
                        onChange={(e) => setProgram(e.target.value as any)}
                        className="w-full bg-background border border-border/50 rounded-lg p-2 font-mono text-xs text-foreground"
                      >
                        <option value="AERODYNAMICS">Aerodinâmica</option>
                        <option value="RACE_PACE">Ritmo de Corrida</option>
                        <option value="QUALIFYING_SIM">Simulação de Quali</option>
                        <option value="TYRE_TEST">Teste de Degradação</option>
                      </select>
                    </div>
                  </div>

                  {/* Botão de Lançar Stint */}
                  <Button
                    onClick={handleRunStint}
                    disabled={isRunningStint || !selectedTyreId}
                    className="w-full gap-2 font-mono text-xs"
                    size="sm"
                  >
                    <Play className="w-3.5 h-3.5" />
                    {isRunningStint
                      ? 'Executando voltas...'
                      : 'Enviar Carro à Pista (Stint Físico)'}
                  </Button>

                  {/* Feedback Atual do Piloto */}
                  {currentFeedback && (
                    <div className="p-3 rounded-xl bg-black/40 border border-border/40 space-y-1.5 mt-3">
                      <div className="flex items-center justify-between text-[11px] font-mono">
                        <span className="text-muted-foreground">Balanço do Piloto:</span>
                        <strong className="text-cyan-400">{currentFeedback.balanceScore}%</strong>
                      </div>
                      <p className="text-[11px] text-muted-foreground italic">
                        "{currentFeedback.comments || 'Carro em conformidade inicial de setup.'}"
                      </p>
                      <p className="text-[10px] text-cyan-300 font-mono">
                        Recomendação:{' '}
                        {currentFeedback.recommendedAdjustment || 'Ajustar asas conforme feedback.'}
                      </p>
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* Histórico de Stints do Carro Ativo */}
              <div className="p-4 rounded-xl bg-black/30 border border-border/40 space-y-2">
                <span className="text-xs font-mono font-bold text-foreground block">
                  Stints Executados no Carro #{activeCar} ({activeStints.length}):
                </span>
                {activeStints.length === 0 ? (
                  <p className="text-[11px] font-mono text-muted-foreground">
                    Nenhum stint registrado ainda nesta sessão.
                  </p>
                ) : (
                  <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                    {activeStints.map((st, i) => (
                      <div
                        key={st.id || i}
                        className="p-2 rounded bg-muted/20 border border-border/30 flex items-center justify-between text-[11px] font-mono"
                      >
                        <div>
                          <strong>Stint #{i + 1}</strong> · {st.compound} · {st.completedLaps}{' '}
                          voltas
                          {st.isReserveDriver && (
                            <span className="text-cyan-400 ml-1.5">(Reserva)</span>
                          )}
                        </div>
                        <div className="text-right">
                          <span className="text-cyan-400">
                            {st.bestLapS ? `${st.bestLapS}s` : '—'}
                          </span>
                          <span className="text-muted-foreground text-[10px] block">
                            Pneu final: {st.tyreWearAtEndPct}% desgaste
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Rodapé com Conclusão do TL1 */}
        <div className="px-6 py-4 border-t border-border/40 bg-muted/20 flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="text-xs font-mono text-muted-foreground text-center sm:text-left">
            <span>
              Ao concluir, o progresso físico será salvo exclusivamente no IndexedDB local.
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
              Fechar sem Concluir
            </Button>
            <Button
              onClick={handleCompleteSession}
              disabled={isPersistingTransition}
              className="bg-cyan-600 hover:bg-cyan-500 text-white font-mono text-xs gap-1.5"
              size="sm"
            >
              <CheckCircle2 className="w-4 h-4" />
              Concluir Treino Livre 1
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}
export default OfflinePracticeModal
