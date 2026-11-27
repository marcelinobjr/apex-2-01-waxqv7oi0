import React from 'react'
import { ListChecks } from 'lucide-react'
import type {
  RaceStrategyPlan,
  InteractiveDriverRuntimeState,
  TyreCompoundExtended,
} from '@/services/raceInteractiveModel'
import { TYRE_COMPOUND_IMAGES } from '@/components/InteractivePitStopModal'
import { compoundShort, COMPOUND_LABEL, type ReplayCompound } from '@/services/raceReplay'

// ===== STRATEGY-EDITOR-01 — Painel "Estratégia em curso" (corrida live) =====
// Somente leitura: exibe o plano confirmado pré-largada (results.strategyPlan),
// o stint atual de cada carro e a próxima janela planejada de parada.
// NÃO altera o plano, NÃO emite comandos — os comandos continuam fluindo pelos
// mecanismos existentes (raceCommandService / decisões do motor), sem duplicação.

const COMPOUND_CHIP: Record<string, string> = {
  SOFT: 'text-red-300 border-red-500/50 bg-red-500/10',
  MEDIUM: 'text-amber-300 border-amber-500/50 bg-amber-500/10',
  HARD: 'text-zinc-300 border-zinc-400/50 bg-zinc-400/10',
  INTERMEDIATE: 'text-emerald-300 border-emerald-500/50 bg-emerald-500/10',
  WET: 'text-blue-300 border-blue-500/50 bg-blue-500/10',
}

interface PlannedStintLike {
  stintIndex: number
  plannedStartLap: number
  compound: TyreCompoundExtended
}

export interface LiveStrategyView {
  onPlan: boolean
  currentIndex: number
  currentCompound: TyreCompoundExtended | null
  completedStops: number
  totalStints: number
  next: {
    stintIndex: number
    compound: TyreCompoundExtended
    plannedStartLap: number
    lapsUntilStop: number
  } | null
  chips: Array<{ stintIndex: number; compound: TyreCompoundExtended; plannedStartLap: number }>
}

/**
 * Deriva a visão live da estratégia de UM carro a partir do plano confirmado e
 * da volta corrente da prova. O stint atual é o último com plannedStartLap <=
 * volta corrente (stint 0 = largada). Cruzamento por driverId — nunca entre carros.
 */
export function computeLiveStrategyView(
  plan: RaceStrategyPlan | undefined | null,
  driverId: string,
  currentLap: number,
): LiveStrategyView | null {
  try {
    if (!plan || !Array.isArray(plan.drivers)) return null
    const drv = plan.drivers.find((d) => d && d.driverId === driverId)
    if (!drv || !Array.isArray(drv.stints) || drv.stints.length === 0) return null

    const stints = (drv.stints as PlannedStintLike[])
      .filter((s) => s && Number.isFinite(s.plannedStartLap))
      .sort((a, b) => a.plannedStartLap - b.plannedStartLap)
    if (stints.length === 0) return null

    const lap = Math.max(1, Math.floor(currentLap || 1))
    let current = stints[0]
    for (const s of stints) {
      if (s.plannedStartLap <= lap) current = s
      else break
    }
    const pending = stints.filter((s) => s.plannedStartLap > lap)
    const nextEntry = pending.length > 0 ? pending[0] : null

    return {
      onPlan: true,
      currentIndex: current.stintIndex,
      currentCompound: current.compound ?? null,
      completedStops: Math.max(0, current.stintIndex),
      totalStints: stints.length,
      next: nextEntry
        ? {
            stintIndex: nextEntry.stintIndex,
            compound: nextEntry.compound,
            plannedStartLap: nextEntry.plannedStartLap,
            lapsUntilStop: Math.max(0, nextEntry.plannedStartLap - lap),
          }
        : null,
      chips: stints.map((s) => ({
        stintIndex: s.stintIndex,
        compound: s.compound,
        plannedStartLap: s.plannedStartLap,
      })),
    }
  } catch {
    return null
  }
}

interface LiveStrategyPanelProps {
  plan: RaceStrategyPlan | undefined | null
  driverId: string
  currentLap: number
  runtime?: InteractiveDriverRuntimeState | null
  compact?: boolean
}

/**
 * Bloco renderizado dentro de cada card de piloto da corrida live.
 * Read-only: mostra compostos por stint (atual destacado) e a próxima janela.
 */
export const LiveStrategyPanel: React.FC<LiveStrategyPanelProps> = ({
  plan,
  driverId,
  currentLap,
  runtime,
  compact,
}) => {
  const view = computeLiveStrategyView(plan, driverId, currentLap)
  if (!view) return null

  // Se um BOX já foi agendado via comando válido, o motor assume — sinalizamos
  // apenas visualmente (sem alterar o plano original).
  const boxAgendado = runtime?.pendingPitStop != null

  return (
    <div className="p-2 rounded-xl bg-black/40 border border-border/30 space-y-1.5">
      <div className="flex items-center justify-between text-muted-foreground border-b border-border/20 pb-1">
        <span className="flex items-center gap-1 font-bold text-foreground text-[10px]">
          <ListChecks className="w-3 h-3 text-primary" /> Estratégia em curso
        </span>
        <span className="font-mono text-[9px]">
          Stint {view.currentIndex + 1}/{view.totalStints}
        </span>
      </div>

      {/* Compostos planejados por stint — chip atual destacado */}
      <div className="flex flex-wrap items-center gap-1 overflow-x-auto">
        {view.chips.map((chip) => {
          const isCurrent = chip.stintIndex === view.currentIndex
          const isPast = chip.stintIndex < view.currentIndex
          const compound = chip.compound as ReplayCompound
          return (
            <span
              key={`${chip.stintIndex}-${chip.compound}-${chip.plannedStartLap}`}
              className={`font-mono text-[9px] px-1.5 py-0.5 rounded border inline-flex items-center gap-1 shrink-0 ${
                isCurrent
                  ? 'ring-1 ring-primary border-primary/70 bg-primary/15 text-foreground font-bold'
                  : isPast
                    ? 'opacity-40 border-border/30 bg-black/20 text-muted-foreground line-through'
                    : COMPOUND_CHIP[chip.compound] || 'border-border/40 bg-black/20'
              }`}
              title={`Stint ${chip.stintIndex + 1} · ${COMPOUND_LABEL[compound] || chip.compound} · a partir da volta ${chip.plannedStartLap}`}
            >
              {TYRE_COMPOUND_IMAGES[chip.compound as TyreCompoundExtended] && (
                <img
                  src={TYRE_COMPOUND_IMAGES[chip.compound as TyreCompoundExtended]}
                  alt={chip.compound}
                  className="w-3 h-3 rounded-full object-cover"
                />
              )}
              S{chip.stintIndex}·{compoundShort(compound) || chip.compound}
            </span>
          )
        })}
      </div>

      <div className="font-mono text-[10px] flex items-center justify-between gap-2">
        <span className="text-muted-foreground shrink-0">Próx. janela</span>
        {view.next ? (
          <span
            className={`font-bold text-right ${boxAgendado ? 'text-blue-400' : 'text-amber-300'}`}
          >
            V{view.next.plannedStartLap} · {view.next.compound}
            {view.next.lapsUntilStop > 0 ? ` (em ${view.next.lapsUntilStop} voltas)` : ' (agora)'}
            {boxAgendado ? ' · box agendado' : ''}
          </span>
        ) : (
          <span className="font-bold text-muted-foreground">Sem mais paradas planejadas</span>
        )}
      </div>

      {!compact && (
        <div className="font-mono text-[9px] text-muted-foreground flex justify-between">
          <span>Paradas planejadas: {view.totalStints - 1}</span>
          <span>Concluídas: {view.completedStops}</span>
        </div>
      )}
    </div>
  )
}
