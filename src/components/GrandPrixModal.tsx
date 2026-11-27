import React, { useState } from 'react'
import {
  Trophy,
  Flag,
  Wrench,
  Gauge,
  Timer,
  CheckCircle2,
  AlertTriangle,
  Play,
  RotateCcw,
  Sparkles,
  Flame,
  Layers,
  ChevronRight,
  Shield,
  Zap,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog'
import {
  formatLapTime,
  type CarSetupConfig,
  type RaceSimulationResult,
  type TyreCompound,
} from '@/services/raceEngine'
import type { CareerRecord } from '@/services/career'
import type { SeasonRecord, SeasonEventRecord, CarComponentRecord } from '@/services/teamManagement'
import { useNavigate } from 'react-router-dom'
import { circuits, drivers, type Circuit } from '@/data/game'
import { RaceLivePage } from '@/pages/RaceLivePage'
import pb from '@/lib/pocketbase/client'

interface GrandPrixModalProps {
  isOpen: boolean
  onClose: () => void
  career: CareerRecord
  season: SeasonRecord
  event: SeasonEventRecord
  components: CarComponentRecord[]
  onOfficialize: (
    simResult: RaceSimulationResult,
    setups: { car1: CarSetupConfig; car2: CarSetupConfig },
  ) => Promise<void>
}

export const GrandPrixModal: React.FC<GrandPrixModalProps> = ({
  isOpen,
  onClose,
  career,
  season,
  event,
  components,
  onOfficialize,
}) => {
  const navigate = useNavigate()
  // Passos: 'PREPARATION' -> 'QUALIFYING' -> 'RACE' -> 'PODIUM'
  const [phase, setPhase] = useState<'PREPARATION' | 'QUALIFYING' | 'RACE' | 'PODIUM'>(
    'PREPARATION',
  )
  const [simulating, setSimulating] = useState(false)
  const [officializing, setOfficializing] = useState(false)
  const [simResult, setSimResult] = useState<RaceSimulationResult | null>(null)
  // RACE-STRATEGY-01: espelho local do evento, atualizado após a persistência do plano de estratégia
  const [liveEvent, setLiveEvent] = useState<SeasonEventRecord>(event)

  // Configuração tática do jogador para Carro 1 e Carro 2
  const [car1Setup, setCar1Setup] = useState<CarSetupConfig>({
    startingTyre: 'MEDIUM',
    plannedStopLap: 22,
    secondTyre: 'HARD',
    aggression: 'BALANCED',
  })
  const [car2Setup, setCar2Setup] = useState<CarSetupConfig>({
    startingTyre: 'SOFT',
    plannedStopLap: 16,
    secondTyre: 'HARD',
    aggression: 'BALANCED',
  })

  const circuitObj: Circuit = circuits.find((c) => c.id === event.circuit_id) || circuits[0]

  // Encontrar nomes dos pilotos da equipe do jogador
  const managedConfig = career.teams_config_frozen?.find(
    (tc) => tc.teamId === career.managed_team_id,
  )
  const d1Obj = drivers.find((d) => d.id === managedConfig?.driver1Id)
  const d2Obj = drivers.find((d) => d.id === managedConfig?.driver2Id)
  const car1DriverName = d1Obj?.nome || managedConfig?.driver1Id || 'Piloto 1'
  const car2DriverName = d2Obj?.nome || managedConfig?.driver2Id || 'Piloto 2'

  // Componentes instalados
  const car1Engine = components.find(
    (c) => c.car_index === 1 && c.component_type === 'engine' && c.is_installed,
  )
  const car2Engine = components.find(
    (c) => c.car_index === 2 && c.component_type === 'engine' && c.is_installed,
  )

  // Executa Classificação e Corrida no Race Engine e materializa cenário canônico
  const handleStartGrandPrix = async () => {
    try {
      setSimulating(true)
      const { simulateFullGrandPrix } = await import('@/services/raceEngine')
      const playerSetups = {
        car1: car1Setup,
        car2: car2Setup,
      }
      const result = simulateFullGrandPrix(
        career,
        circuitObj,
        event.round,
        season.year,
        components,
        playerSetups,
      )
      setSimResult(result)

      // Materializar e persistir o cenário canônico único no season_events
      try {
        const scenarioPayload = {
          ...(event.results || {
            raceWinnerDriverId: '',
            fastestLapDriverId: '',
            podiumDriverIds: [],
            pointsDistributed: {},
          }),
          sessionScenario: {
            setups: playerSetups,
            simResult: result,
            materializedAt: new Date().toISOString(),
          },
        }
        await pb.collection('season_events').update(event.id, {
          results: scenarioPayload,
        })
      } catch (saveErr) {
        console.warn('Não foi possível gravar sessionScenario no evento:', saveErr)
      }

      setPhase('QUALIFYING')
    } catch (err) {
      console.error('Falha ao simular GP:', err)
    } finally {
      setSimulating(false)
    }
  }

  // Oficializa resultado no backend PocketBase
  const handleConfirmOfficialResults = async () => {
    if (!simResult) return
    try {
      setOfficializing(true)
      await onOfficialize(simResult, { car1: car1Setup, car2: car2Setup })
      onClose()
    } catch (err) {
      console.error('Erro na oficialização:', err)
    } finally {
      setOfficializing(false)
    }
  }

  const tyreBadge = (compound: TyreCompound) => {
    const colors = {
      SOFT: 'bg-red-500/20 text-red-400 border-red-500/40',
      MEDIUM: 'bg-amber-500/20 text-amber-400 border-amber-500/40',
      HARD: 'bg-zinc-200/20 text-zinc-200 border-zinc-200/40',
    }
    const labels = {
      SOFT: 'Macio (Soft)',
      MEDIUM: 'Médio (Medium)',
      HARD: 'Duro (Hard)',
    }
    return (
      <span
        className={`px-2 py-0.5 rounded text-[11px] font-mono border font-bold ${colors[compound]}`}
      >
        {labels[compound]}
      </span>
    )
  }

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-4xl max-h-[92vh] overflow-y-auto bg-card border-border/60 text-foreground p-6 shadow-2xl">
        <DialogHeader className="border-b border-border/40 pb-4">
          <div className="flex items-center justify-between">
            <div>
              <span className="text-xs font-mono uppercase text-primary font-bold tracking-wider">
                RODADA {String(event.round).padStart(2, '0')} · {circuitObj.pais}
              </span>
              <DialogTitle className="text-2xl font-extrabold flex items-center gap-2 mt-1">
                <Flag className="w-5 h-5 text-primary" /> {circuitObj.nome}
              </DialogTitle>
              <DialogDescription className="text-xs font-mono text-muted-foreground mt-0.5">
                Extensão: {circuitObj.extensaoKm} km · {circuitObj.voltas} Voltas · Perda de Pit: ~
                {circuitObj.perdaPitStopS}s
              </DialogDescription>
            </div>
            <div className="flex items-center gap-2">
              <Badge
                variant="outline"
                className="font-mono text-xs border-primary/40 bg-primary/10"
              >
                Fase: {phase}
              </Badge>
            </div>
          </div>
        </DialogHeader>

        {/* FASE 1: PREPARAÇÃO DOS CARROS E ESTRATÉGIA */}
        {phase === 'PREPARATION' && (
          <div className="space-y-6 pt-2">
            <div className="bg-primary/5 border border-primary/20 rounded-xl p-4 flex items-start gap-3">
              <Wrench className="w-5 h-5 text-primary shrink-0 mt-0.5" />
              <div className="text-xs text-muted-foreground space-y-1">
                <p className="font-bold text-foreground">
                  Preparação Técnica & Regras Regulamentares da Corrida
                </p>
                <p>
                  Defina o pneu de largada, volta prevista para o pit stop obrigatório e composto
                  subsequente. Conforme o regulamento esportivo, ao menos 2 compostos distintos
                  devem ser utilizados durante a corrida.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Carro 1 */}
              <div className="p-5 rounded-xl border border-border/50 bg-black/40 space-y-4">
                <div className="flex items-center justify-between border-b border-border/30 pb-3">
                  <div>
                    <span className="text-xs font-mono font-bold text-primary">CARRO #1</span>
                    <h4 className="font-bold text-base text-foreground">{car1DriverName}</h4>
                  </div>
                  <div className="text-right text-[11px] font-mono text-muted-foreground">
                    <span>Motor: {car1Engine?.condition_pct ?? 100}% cond</span>
                  </div>
                </div>

                <div className="space-y-3 text-xs">
                  <div>
                    <label className="text-muted-foreground block mb-1">Pneu de Largada:</label>
                    <div className="grid grid-cols-3 gap-2">
                      {(['SOFT', 'MEDIUM', 'HARD'] as const).map((comp) => (
                        <button
                          key={comp}
                          type="button"
                          onClick={() => setCar1Setup((s) => ({ ...s, startingTyre: comp }))}
                          className={`py-1.5 px-2 rounded border font-mono font-bold text-xs transition-all ${
                            car1Setup.startingTyre === comp
                              ? 'bg-primary text-primary-foreground border-primary'
                              : 'bg-card/40 border-border/40 text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          {comp}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="flex justify-between text-muted-foreground mb-1">
                      <span>Parada Obrigatória:</span>
                      <span className="font-mono font-bold text-foreground">
                        Volta {car1Setup.plannedStopLap} de {circuitObj.voltas} · Desgaste estimado:{' '}
                        {Math.min(
                          100,
                          Math.round(
                            car1Setup.plannedStopLap *
                              (car1Setup.startingTyre === 'SOFT'
                                ? 4.5
                                : car1Setup.startingTyre === 'MEDIUM'
                                  ? 2.8
                                  : 1.8),
                          ),
                        )}
                        % (vida útil:{' '}
                        {Math.max(
                          0,
                          100 -
                            Math.min(
                              100,
                              Math.round(
                                car1Setup.plannedStopLap *
                                  (car1Setup.startingTyre === 'SOFT'
                                    ? 4.5
                                    : car1Setup.startingTyre === 'MEDIUM'
                                      ? 2.8
                                      : 1.8),
                              ),
                            ),
                        )}
                        %)
                      </span>
                    </div>
                    <input
                      type="range"
                      min={10}
                      max={Math.max(15, circuitObj.voltas - 5)}
                      value={car1Setup.plannedStopLap}
                      onChange={(e) =>
                        setCar1Setup((s) => ({ ...s, plannedStopLap: Number(e.target.value) }))
                      }
                      className="w-full accent-primary"
                    />
                  </div>

                  <div>
                    <label className="text-muted-foreground block mb-1">
                      Segundo Pneu (Após Pit):
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      {(['SOFT', 'MEDIUM', 'HARD'] as const).map((comp) => (
                        <button
                          key={comp}
                          type="button"
                          onClick={() => setCar1Setup((s) => ({ ...s, secondTyre: comp }))}
                          className={`py-1.5 px-2 rounded border font-mono font-bold text-xs transition-all ${
                            car1Setup.secondTyre === comp
                              ? 'bg-primary text-primary-foreground border-primary'
                              : 'bg-card/40 border-border/40 text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          {comp}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="text-muted-foreground block mb-1">Postura do Piloto:</label>
                    <div className="grid grid-cols-3 gap-2">
                      {(['CONSERVATIVE', 'BALANCED', 'AGGRESSIVE'] as const).map((aggr) => (
                        <button
                          key={aggr}
                          type="button"
                          onClick={() => setCar1Setup((s) => ({ ...s, aggression: aggr }))}
                          className={`py-1 rounded border text-[11px] font-bold transition-all ${
                            car1Setup.aggression === aggr
                              ? 'bg-primary/20 text-primary border-primary'
                              : 'bg-card/40 border-border/40 text-muted-foreground'
                          }`}
                        >
                          {aggr === 'CONSERVATIVE'
                            ? 'Conservador'
                            : aggr === 'BALANCED'
                              ? 'Equilibrado'
                              : 'Agressivo'}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {/* Carro 2 */}
              <div className="p-5 rounded-xl border border-border/50 bg-black/40 space-y-4">
                <div className="flex items-center justify-between border-b border-border/30 pb-3">
                  <div>
                    <span className="text-xs font-mono font-bold text-primary">CARRO #2</span>
                    <h4 className="font-bold text-base text-foreground">{car2DriverName}</h4>
                  </div>
                  <div className="text-right text-[11px] font-mono text-muted-foreground">
                    <span>Motor: {car2Engine?.condition_pct ?? 100}% cond</span>
                  </div>
                </div>

                <div className="space-y-3 text-xs">
                  <div>
                    <label className="text-muted-foreground block mb-1">Pneu de Largada:</label>
                    <div className="grid grid-cols-3 gap-2">
                      {(['SOFT', 'MEDIUM', 'HARD'] as const).map((comp) => (
                        <button
                          key={comp}
                          type="button"
                          onClick={() => setCar2Setup((s) => ({ ...s, startingTyre: comp }))}
                          className={`py-1.5 px-2 rounded border font-mono font-bold text-xs transition-all ${
                            car2Setup.startingTyre === comp
                              ? 'bg-primary text-primary-foreground border-primary'
                              : 'bg-card/40 border-border/40 text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          {comp}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="flex justify-between text-muted-foreground mb-1">
                      <span>Parada Obrigatória:</span>
                      <span className="font-mono font-bold text-foreground">
                        Volta {car2Setup.plannedStopLap} de {circuitObj.voltas} · Desgaste estimado:{' '}
                        {Math.min(
                          100,
                          Math.round(
                            car2Setup.plannedStopLap *
                              (car2Setup.startingTyre === 'SOFT'
                                ? 4.5
                                : car2Setup.startingTyre === 'MEDIUM'
                                  ? 2.8
                                  : 1.8),
                          ),
                        )}
                        % (vida útil:{' '}
                        {Math.max(
                          0,
                          100 -
                            Math.min(
                              100,
                              Math.round(
                                car2Setup.plannedStopLap *
                                  (car2Setup.startingTyre === 'SOFT'
                                    ? 4.5
                                    : car2Setup.startingTyre === 'MEDIUM'
                                      ? 2.8
                                      : 1.8),
                              ),
                            ),
                        )}
                        %)
                      </span>
                    </div>
                    <input
                      type="range"
                      min={10}
                      max={Math.max(15, circuitObj.voltas - 5)}
                      value={car2Setup.plannedStopLap}
                      onChange={(e) =>
                        setCar2Setup((s) => ({ ...s, plannedStopLap: Number(e.target.value) }))
                      }
                      className="w-full accent-primary"
                    />
                  </div>

                  <div>
                    <label className="text-muted-foreground block mb-1">
                      Segundo Pneu (Após Pit):
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      {(['SOFT', 'MEDIUM', 'HARD'] as const).map((comp) => (
                        <button
                          key={comp}
                          type="button"
                          onClick={() => setCar2Setup((s) => ({ ...s, secondTyre: comp }))}
                          className={`py-1.5 px-2 rounded border font-mono font-bold text-xs transition-all ${
                            car2Setup.secondTyre === comp
                              ? 'bg-primary text-primary-foreground border-primary'
                              : 'bg-card/40 border-border/40 text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          {comp}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="text-muted-foreground block mb-1">Postura do Piloto:</label>
                    <div className="grid grid-cols-3 gap-2">
                      {(['CONSERVATIVE', 'BALANCED', 'AGGRESSIVE'] as const).map((aggr) => (
                        <button
                          key={aggr}
                          type="button"
                          onClick={() => setCar2Setup((s) => ({ ...s, aggression: aggr }))}
                          className={`py-1 rounded border text-[11px] font-bold transition-all ${
                            car2Setup.aggression === aggr
                              ? 'bg-primary/20 text-primary border-primary'
                              : 'bg-card/40 border-border/40 text-muted-foreground'
                          }`}
                        >
                          {aggr === 'CONSERVATIVE'
                            ? 'Conservador'
                            : aggr === 'BALANCED'
                              ? 'Equilibrado'
                              : 'Agressivo'}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-4 border-t border-border/40">
              <Button variant="outline" onClick={onClose} disabled={simulating}>
                Cancelar
              </Button>
              <Button
                onClick={handleStartGrandPrix}
                disabled={simulating}
                className="font-bold bg-primary hover:bg-primary/90 text-primary-foreground shadow-lg shadow-primary/20"
              >
                <Play className="w-4 h-4 mr-2" />
                {simulating
                  ? 'Simulando Sessões...'
                  : 'Iniciar Fim de Semana (Qualificação & Corrida)'}
              </Button>
            </div>
          </div>
        )}

        {/* FASE 2: RESULTADOS DA CLASSIFICAÇÃO (Q1, Q2, Q3) */}
        {phase === 'QUALIFYING' && simResult && (
          <div className="space-y-6 pt-2 animate-in fade-in">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 border-b border-border/30 pb-3">
              <div>
                <h3 className="font-bold text-lg flex items-center gap-2">
                  <Timer className="w-5 h-5 text-primary" /> Grid de Largada Oficial (Q1, Q2, Q3)
                </h3>
                <p className="text-xs text-muted-foreground">
                  Pole Position:{' '}
                  <strong className="text-foreground">
                    {simResult.qualifying.startingGrid[0]?.driverName} (
                    {simResult.qualifying.startingGrid[0]?.teamName})
                  </strong>{' '}
                  — {formatLapTime(simResult.qualifying.startingGrid[0]?.bestTimeS)}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  onClick={() => {
                    onClose()
                    navigate(`/temporada/corrida-live/${event.id}`)
                  }}
                  className="font-bold border-primary/50 text-primary hover:bg-primary/10 gap-1.5"
                >
                  <Flag className="w-4 h-4" /> Abrir no Painel Completo
                </Button>
                <Button
                  onClick={() => setPhase('RACE')}
                  className="font-bold bg-primary hover:bg-primary/90 text-primary-foreground shadow-lg shadow-primary/20 gap-1.5"
                >
                  <Flag className="w-4 h-4" /> Acompanhar Corrida ao Vivo{' '}
                  <ChevronRight className="w-4 h-4" />
                </Button>
              </div>
            </div>

            <div className="max-h-[480px] overflow-y-auto pr-2 space-y-2">
              {simResult.qualifying.startingGrid.map((q) => {
                const isPole = q.position === 1
                return (
                  <div
                    key={q.driverId}
                    className={`p-3 rounded-xl border flex items-center justify-between text-xs font-mono ${
                      q.isPlayerTeam
                        ? 'border-primary bg-primary/20 font-bold'
                        : isPole
                          ? 'border-amber-500/60 bg-amber-500/10'
                          : 'border-border/30 bg-black/40'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <span
                        className={`w-6 text-center font-black ${
                          isPole ? 'text-amber-400 font-extrabold text-sm' : 'text-muted-foreground'
                        }`}
                      >
                        {q.position}º
                      </span>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-bold text-foreground">{q.driverName}</span>
                          {q.isPlayerTeam && (
                            <Badge className="text-[10px] py-0 px-1.5 bg-primary text-primary-foreground">
                              Sua Equipe
                            </Badge>
                          )}
                          {isPole && (
                            <Badge className="text-[10px] py-0 px-1.5 bg-amber-500 text-black font-extrabold">
                              POLE POSITION
                            </Badge>
                          )}
                        </div>
                        <span className="text-[11px] text-muted-foreground">
                          {q.teamName} ({q.teamCode})
                        </span>
                      </div>
                    </div>

                    <div className="text-right">
                      <span className="text-sm font-extrabold text-foreground block">
                        {formatLapTime(q.bestTimeS)}
                      </span>
                      <span className="text-[10px] text-muted-foreground">
                        {q.position === 1 ? 'LÍDER' : `+${q.gapToLeaderS.toFixed(3)}s`}
                      </span>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {/* FASE 3: PAINEL DA CORRIDA (RACE-LIVE-01) */}
        {phase === 'RACE' && simResult && (
          <div className="pt-2 animate-in fade-in">
            <RaceLivePage
              career={career}
              event={liveEvent}
              simResult={simResult}
              setups={{ car1: car1Setup, car2: car2Setup }}
              onOfficialize={async () => {
                await handleConfirmOfficialResults()
                if (event?.id) {
                  onClose()
                  navigate(`/temporada/resultado/${event.id}`)
                }
              }}
              officializing={officializing}
              onEventRefresh={setLiveEvent}
            />
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
