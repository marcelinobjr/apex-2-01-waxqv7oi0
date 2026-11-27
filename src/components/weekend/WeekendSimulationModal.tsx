import React from 'react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import {
  FastForward,
  CheckCircle,
  AlertTriangle,
  Trophy,
  Gauge,
  Flame,
  ArrowRight,
  Loader2,
  ShieldAlert,
} from 'lucide-react'
import type {
  WeekendSimulationProgress,
  WeekendSimulationSummary,
} from '@/services/weekendSimulationService'

interface WeekendSimulationModalProps {
  isOpen: boolean
  onClose: () => void
  onConfirmSimulate: () => void
  isSimulating: boolean
  progress: WeekendSimulationProgress | null
  summary: WeekendSimulationSummary | null
  isPartial: boolean
  roundNumber: number
  trackName: string
  onAdvanceToNextRound?: () => void
}

export const WeekendSimulationModal: React.FC<WeekendSimulationModalProps> = ({
  isOpen,
  onClose,
  onConfirmSimulate,
  isSimulating,
  progress,
  summary,
  isPartial,
  roundNumber,
  trackName,
  onAdvanceToNextRound,
}) => {
  // Se já concluiu e temos resumo
  if (summary) {
    return (
      <Dialog open={isOpen} onOpenChange={(open) => !open && !isSimulating && onClose()}>
        <DialogContent className="max-w-2xl bg-slate-900 border-slate-700 text-slate-100">
          <DialogHeader>
            <div className="flex items-center gap-2 text-emerald-400 mb-1">
              <CheckCircle className="w-6 h-6" />
              <span className="text-xs uppercase tracking-wider font-bold">
                Fim de Semana Simulado
              </span>
            </div>
            <DialogTitle className="text-2xl font-bold flex items-center justify-between">
              <span>{summary.trackName}</span>
              <span className="text-sm font-normal text-slate-400">Rodada #{summary.round}</span>
            </DialogTitle>
            <DialogDescription className="text-slate-300">
              Todas as sessões foram simuladas pelo motor esportivo canônico. Resultados, pontos e
              desgaste foram homologados com sucesso.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-3">
            {/* Vencedor */}
            <div className="bg-slate-800/80 border border-slate-750 p-3 rounded-lg flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-amber-500/20 text-amber-400 flex items-center justify-center font-bold">
                  <Trophy className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-xs text-slate-400 uppercase font-semibold">
                    Vencedor do Grande Prêmio
                  </div>
                  <div className="font-bold text-slate-100">{summary.winnerDriverName}</div>
                  <div className="text-xs text-slate-400">{summary.winnerTeamName}</div>
                </div>
              </div>
              <div className="text-right">
                <div className="text-xs text-slate-400">Pontos da Equipe</div>
                <div className="text-xl font-black text-emerald-400">
                  +{summary.totalPointsEarned} pts
                </div>
              </div>
            </div>

            {/* Pilotos da Equipe */}
            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-400 uppercase">Seus Pilotos</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {summary.playerDrivers.map((p) => {
                  const isDnf = String(p.status).startsWith('DNF')
                  return (
                    <div
                      key={p.driverId}
                      className="bg-slate-800/60 border border-slate-700/60 rounded-lg p-3 space-y-2"
                    >
                      <div className="flex items-center justify-between">
                        <div>
                          <div className="font-bold text-slate-200">
                            {p.driverShort}{' '}
                            <span className="text-xs text-slate-400">({p.driverName})</span>
                          </div>
                          <div className="text-xs text-slate-400">Carro #{p.carIndex}</div>
                        </div>
                        <div className="text-right">
                          <span
                            className={`text-sm font-black px-2 py-0.5 rounded ${
                              isDnf
                                ? 'bg-rose-500/20 text-rose-400'
                                : p.finishPosition <= 3
                                  ? 'bg-amber-500/20 text-amber-300'
                                  : p.finishPosition <= 10
                                    ? 'bg-emerald-500/20 text-emerald-300'
                                    : 'bg-slate-700 text-slate-300'
                            }`}
                          >
                            {isDnf ? p.status : `P${p.finishPosition}`}
                          </span>
                          <div className="text-xs text-emerald-400 font-semibold mt-0.5">
                            +{p.points} pts
                          </div>
                        </div>
                      </div>

                      <div className="text-xs text-slate-400 pt-1 border-t border-slate-750 flex items-center justify-between">
                        <span>Largou: P{p.gridPosition}</span>
                        {summary.isSprintWeekend && p.sprintFinishPosition && (
                          <span>Sprint: P{p.sprintFinishPosition}</span>
                        )}
                      </div>

                      {/* Desgaste aproximado */}
                      <div className="grid grid-cols-3 gap-1 pt-1 text-[11px] text-slate-400">
                        <div className="bg-slate-900/60 p-1 rounded text-center">
                          <div className="text-[10px] text-slate-500">PU</div>
                          <div className="font-semibold text-slate-300">
                            {p.engineWearDeltaPct ? `-${p.engineWearDeltaPct.toFixed(1)}%` : 'Ok'}
                          </div>
                        </div>
                        <div className="bg-slate-900/60 p-1 rounded text-center">
                          <div className="text-[10px] text-slate-500">Assoalho</div>
                          <div className="font-semibold text-slate-300">
                            {p.floorWearDeltaPct ? `-${p.floorWearDeltaPct.toFixed(1)}%` : 'Ok'}
                          </div>
                        </div>
                        <div className="bg-slate-900/60 p-1 rounded text-center">
                          <div className="text-[10px] text-slate-500">Difusor</div>
                          <div className="font-semibold text-slate-300">
                            {p.diffuserWearDeltaPct
                              ? `-${p.diffuserWearDeltaPct.toFixed(1)}%`
                              : 'Ok'}
                          </div>
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          </div>

          <DialogFooter className="flex sm:justify-between items-center gap-2 border-t border-slate-800 pt-3">
            <div className="text-xs text-slate-400">
              {summary.isSeasonCompleted
                ? 'Temporada concluída com sucesso!'
                : `Próxima rodada liberada: Etapa #${summary.nextRoundNumber}`}
            </div>
            <Button
              onClick={() => {
                onClose()
                if (onAdvanceToNextRound) onAdvanceToNextRound()
              }}
              className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold gap-2"
            >
              <span>Ir para a próxima etapa</span>
              <ArrowRight className="w-4 h-4" />
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    )
  }

  // Se estiver simulando (Progresso)
  if (isSimulating) {
    return (
      <Dialog open={isOpen} onOpenChange={() => {}}>
        <DialogContent className="max-w-md bg-slate-900 border-slate-700 text-slate-100">
          <DialogHeader>
            <div className="flex items-center gap-2 text-sky-400 mb-1">
              <Loader2 className="w-5 h-5 animate-spin" />
              <span className="text-xs uppercase tracking-wider font-bold">
                Simulando Fim de Semana
              </span>
            </div>
            <DialogTitle className="text-xl font-bold">{trackName}</DialogTitle>
            <DialogDescription className="text-slate-400">
              O motor canônico está processando as sessões restantes com IA e condições oficiais.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <div className="flex justify-between text-xs font-semibold">
                <span className="text-slate-300">{progress?.stageLabel || 'Processando...'}</span>
                <span className="text-sky-400">{progress?.percent ?? 0}%</span>
              </div>
              <Progress value={progress?.percent ?? 5} className="h-2 bg-slate-800" />
            </div>

            {progress?.detail && (
              <div className="bg-slate-800/60 p-2.5 rounded text-xs text-slate-400 border border-slate-750 flex items-center gap-2">
                <Gauge className="w-4 h-4 text-sky-400 shrink-0" />
                <span>{progress.detail}</span>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    )
  }

  // Modal de Confirmação Inicial (Regra 3)
  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-lg bg-slate-900 border-slate-700 text-slate-100">
        <DialogHeader>
          <div className="flex items-center gap-2 text-amber-400 mb-1">
            <FastForward className="w-5 h-5" />
            <span className="text-xs uppercase tracking-wider font-bold">
              {isPartial ? 'Simular restante do fim de semana' : 'Simular fim de semana'}
            </span>
          </div>
          <DialogTitle className="text-xl font-bold">
            Simular {isPartial ? 'restante de' : 'todo o fim de semana em'} {trackName}?
          </DialogTitle>
          <DialogDescription className="text-slate-300 pt-2 text-sm leading-relaxed">
            Todas as sessões restantes desta etapa serão simuladas automaticamente. O jogo assumirá
            as decisões de setup, pneus e estratégia dos seus dois carros. Resultados, pontos,
            desgaste e demais consequências serão definitivos.
          </DialogDescription>
        </DialogHeader>

        <div className="bg-slate-800/60 border border-slate-700/60 rounded-lg p-3 space-y-2 text-xs text-slate-300 my-2">
          <div className="flex items-center gap-2 text-slate-200 font-semibold">
            <ShieldAlert className="w-4 h-4 text-amber-400" />
            <span>Condições Regulamentares Oficiais</span>
          </div>
          <ul className="list-disc list-inside space-y-1 text-slate-400 pl-1">
            <li>Motor canônico oficial com paridade esportiva estrita (sem vantagens ou bônus).</li>
            <li>
              Clima dinâmico (WEATHER-TYRE), Safety Car, bandeiras vermelhas e desgaste real de PU.
            </li>
            <li>Idempotente: o fim de semana avança canonicamente para a próxima rodada.</li>
          </ul>
        </div>

        <DialogFooter className="flex sm:justify-end gap-2 pt-2">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            className="border-slate-700 text-slate-300 hover:bg-slate-800"
          >
            Cancelar
          </Button>
          <Button
            type="button"
            onClick={onConfirmSimulate}
            className="bg-amber-600 hover:bg-amber-500 text-white font-bold gap-2"
          >
            <FastForward className="w-4 h-4" />
            <span>{isPartial ? 'Simular restante do fim de semana' : 'Simular fim de semana'}</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
