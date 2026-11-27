/**
 * APEX GP Manager 2.0 — Estratégia de Corrida pré-largada (RACE-STRATEGY-01)
 *
 * Interface rica e funcional em que o jogador define, ANTES da largada, para cada piloto
 * da equipe gerenciada:
 * - Cinco compostos disponíveis (SOFT, MEDIUM, HARD, INTERMEDIATE, WET) na largada e em cada stint
 * - Controle dinâmico "Quantidade de paradas planejadas: 1/2/3" gerando 2/3/4 stints
 * - Sincronização obrigatória e bidirecional: O PNEU DE LARGADA É O PNEU DO STINT 1 (mesmo composto e conjunto)
 * - Identificação e seleção de conjuntos físicos reais do inventário (NOVO, POUCO_USO, USADO)
 * - Linha do tempo visual da estratégia por carro com cores distintas por composto e voltas reais (ex.: V1–18 -> PIT -> V19–39 -> PIT -> V40–58)
 * - Durabilidade estimada em voltas com base na abrasividade do circuito, clima/água e desgaste do motor
 * - Advertência em caso de stint planejado que exceda a vida útil recomendada do conjunto
 * - Previsão climática por janelas determinísticas
 */

import React, { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Progress } from '@/components/ui/progress'
import {
  Wrench,
  CloudRain,
  CloudSun,
  Gauge,
  CheckCircle2,
  Flag,
  Disc3,
  ChevronRight,
  AlertTriangle,
  ArrowRight,
  Sparkles,
} from 'lucide-react'
import type { CarSetupConfig } from '@/services/raceEngine'
import type {
  DriverStrategyPreview,
  RaceStrategyPreview,
  StintPreviewEntry,
} from '@/services/raceStrategyService'
import { STRATEGY_IMAGE_FOR } from '@/services/raceStrategyService'
import type {
  TyreCompoundExtended,
  PaceMode,
  PhysicalTyreSet,
} from '@/services/raceInteractiveModel'

export const ALL_COMPOUNDS: TyreCompoundExtended[] = [
  'SOFT',
  'MEDIUM',
  'HARD',
  'INTERMEDIATE',
  'WET',
]

export const COMPOUND_PT: Record<TyreCompoundExtended, string> = {
  SOFT: 'Macio',
  MEDIUM: 'Médio',
  HARD: 'Duro',
  INTERMEDIATE: 'Intermediário',
  WET: 'Chuva',
}

export const COMPOUND_ACCENT: Record<TyreCompoundExtended, string> = {
  SOFT: 'text-red-400 border-red-500/50 bg-red-500/10',
  MEDIUM: 'text-amber-400 border-amber-500/50 bg-amber-500/10',
  HARD: 'text-zinc-200 border-zinc-400/50 bg-zinc-400/10',
  INTERMEDIATE: 'text-emerald-400 border-emerald-500/50 bg-emerald-500/10',
  WET: 'text-blue-400 border-blue-500/50 bg-blue-500/10',
}

export const COMPOUND_BAR_COLOR: Record<TyreCompoundExtended, string> = {
  SOFT: '#ef4444',
  MEDIUM: '#facc15',
  HARD: '#f4f4f5',
  INTERMEDIATE: '#22c55e',
  WET: '#3b82f6',
}

export const PACE_LABEL: Record<PaceMode, string> = {
  CONSERVATIVE: 'Poupar Pneus',
  BALANCED: 'Equilibrado',
  AGGRESSIVE: 'Modo Ataque',
}

/**
 * Estimativa de vida útil e taxa de desgaste em voltas, alinhada com as fórmulas do motor:
 * Base: SOFT: 4.5% / volta (15-20 voltas); MEDIUM: 2.8% / volta (25-33 voltas); HARD: 1.8% / volta (40-52 voltas);
 * INTERMEDIATE: 3.2% / volta; WET: 2.5% / volta.
 * Fator de pista molhada se a lâmina d'água estiver em desacordo:
 * slick no molhado perde aderência drástica; pneu de chuva no seco superaquece e desgasta 3x.
 */
export function estimateTyreStintStats(
  compound: TyreCompoundExtended,
  currentWearPct: number = 0,
  waterDepthMm: number = 0,
  paceMode: PaceMode = 'BALANCED',
): {
  wearPerLapPct: number
  maxRecommendedLaps: number
  minRecommendedLaps: number
  weatherWarning?: string
} {
  let baseWear = 2.8
  if (compound === 'SOFT') baseWear = 4.5
  else if (compound === 'MEDIUM') baseWear = 2.8
  else if (compound === 'HARD') baseWear = 1.8
  else if (compound === 'INTERMEDIATE') baseWear = 3.2
  else if (compound === 'WET') baseWear = 2.5

  // Ritmo
  const paceFactor = paceMode === 'AGGRESSIVE' ? 1.25 : paceMode === 'CONSERVATIVE' ? 0.85 : 1.0

  // Clima
  let weatherWarning: string | undefined = undefined
  let weatherMultiplier = 1.0
  const isSlick = compound === 'SOFT' || compound === 'MEDIUM' || compound === 'HARD'

  if (isSlick && waterDepthMm >= 1.0) {
    weatherMultiplier = 1.6
    weatherWarning = 'Risco extremo de aquaplanagem e baixa aderência (pista molhada com slicks).'
  } else if (!isSlick && waterDepthMm < 0.3) {
    weatherMultiplier = 2.4
    weatherWarning = 'Asfalto seco: superaquecimento e desgaste severo para intermediários/chuva.'
  }

  const effectiveWearPerLap = baseWear * paceFactor * weatherMultiplier
  const remainingUsablePct = Math.max(5, 80 - currentWearPct) // degradação crítica após 80%
  const maxRecommendedLaps = Math.max(1, Math.floor(remainingUsablePct / effectiveWearPerLap))
  const minRecommendedLaps = Math.max(
    1,
    Math.floor((remainingUsablePct * 0.75) / effectiveWearPerLap),
  )

  return {
    wearPerLapPct: Math.round(effectiveWearPerLap * 10) / 10,
    maxRecommendedLaps,
    minRecommendedLaps,
    weatherWarning,
  }
}

export interface RaceStrategyConfiguratorProps {
  preview: RaceStrategyPreview
  driver1: DriverStrategyPreview
  driver2: DriverStrategyPreview
  onChange: (carIndex: 1 | 2, patch: Partial<CarSetupConfig>) => void
  onChangeStintLap: (carIndex: 1 | 2, stintIndex: number, plannedStartLap: number) => void
  onChangeStintSet: (carIndex: 1 | 2, stintIndex: number, tyreSetId: string | undefined) => void
  onChangeStintCompound: (
    carIndex: 1 | 2,
    stintIndex: number,
    compound: TyreCompoundExtended,
  ) => void
  onChangePlannedStops: (carIndex: 1 | 2, stopsCount: 1 | 2 | 3) => void
  onSelectStartingSet?: (carIndex: 1 | 2, tyreSetId: string) => void
  onConfirm: () => void
  confirming: boolean
}

export const TyreIcon: React.FC<{ compound: TyreCompoundExtended; size?: number }> = ({
  compound,
  size = 40,
}) => {
  const src = STRATEGY_IMAGE_FOR(compound)
  const accent = COMPOUND_BAR_COLOR[compound] || '#facc15'
  return (
    <div
      className="relative rounded-full bg-slate-900 border-2 overflow-hidden shrink-0 flex items-center justify-center shadow-sm"
      style={{ width: size, height: size, borderColor: accent }}
    >
      {src ? (
        <img src={src} alt={compound} className="w-full h-full object-cover" />
      ) : (
        <span className="text-[10px] font-bold text-white">{compound.substring(0, 1)}</span>
      )}
    </div>
  )
}

/**
 * Linha do tempo visual da estratégia completa do carro (Requisito 6)
 */
export const StrategyTimeline: React.FC<{
  totalLaps: number
  stints: StintPreviewEntry[]
}> = ({ totalLaps, stints }) => {
  return (
    <div className="space-y-1.5 p-3 rounded-lg border border-border/40 bg-black/40">
      <div className="flex items-center justify-between text-[11px] font-mono">
        <span className="font-bold uppercase text-muted-foreground flex items-center gap-1.5">
          <Flag className="w-3.5 h-3.5 text-primary" /> Linha do Tempo da Estratégia
        </span>
        <span className="text-zinc-400 font-bold">{totalLaps} Voltas</span>
      </div>

      {/* Barra segmentada por voltas proporcionais */}
      <div className="h-6 w-full flex rounded-md overflow-hidden border border-border/50 bg-black/50">
        {stints.map((st, idx) => {
          const startLap = st.stintIndex === 0 ? 1 : st.plannedStartLap
          const endLap =
            st.endLap ?? (idx < stints.length - 1 ? stints[idx + 1].plannedStartLap : totalLaps)
          const stintLength = Math.max(1, endLap - startLap + 1)
          const pct = (stintLength / totalLaps) * 100

          return (
            <div
              key={st.stintIndex}
              style={{
                width: `${pct}%`,
                backgroundColor: COMPOUND_BAR_COLOR[st.compound],
              }}
              className="h-full flex items-center justify-center relative border-r border-black/40 text-[10px] font-mono font-black text-black px-1 select-none transition-all"
              title={`Stint ${st.stintIndex + 1}: ${COMPOUND_PT[st.compound]} (V${startLap}–${endLap})`}
            >
              <span className="truncate">
                {COMPOUND_PT[st.compound].substring(0, 3)} ({stintLength}v)
              </span>
            </div>
          )
        })}
      </div>

      {/* Rótulos dos stints com intervalos */}
      <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono pt-1 text-muted-foreground">
        {stints.map((st, idx) => {
          const startLap = st.stintIndex === 0 ? 1 : st.plannedStartLap
          const endLap =
            st.endLap ?? (idx < stints.length - 1 ? stints[idx + 1].plannedStartLap : totalLaps)
          return (
            <React.Fragment key={st.stintIndex}>
              <span className="font-bold text-foreground">
                <span style={{ color: COMPOUND_BAR_COLOR[st.compound] }}>
                  {COMPOUND_PT[st.compound]}
                </span>{' '}
                (V{startLap}–{endLap})
              </span>
              {idx < stints.length - 1 && (
                <span className="text-amber-400 flex items-center gap-0.5 font-bold">
                  <ArrowRight className="w-3 h-3" /> PIT
                </span>
              )}
            </React.Fragment>
          )
        })}
      </div>
    </div>
  )
}

/**
 * Seletor de Stint individual (Requisitos 1, 2, 3 e 5)
 */
const StintCard: React.FC<{
  stint: StintPreviewEntry
  isFirstStint: boolean
  isLastStint: boolean
  totalLaps: number
  allStints: StintPreviewEntry[]
  inventory: PhysicalTyreSet[]
  waterDepthMm: number
  paceMode: PaceMode
  onChangeCompound: (compound: TyreCompoundExtended) => void
  onChangeLap: (lap: number) => void
  onChangeSet: (tyreSetId: string | undefined) => void
}> = ({
  stint,
  isFirstStint,
  isLastStint,
  totalLaps,
  allStints,
  inventory,
  waterDepthMm,
  paceMode,
  onChangeCompound,
  onChangeLap,
  onChangeSet,
}) => {
  // Voltas do stint
  const startLap = isFirstStint ? 1 : stint.plannedStartLap
  const endLap = stint.endLap ?? totalLaps
  const stintLaps = Math.max(1, endLap - startLap + 1)

  // Conjunto físico atual
  const chosenSet = inventory.find((s) => s.id === stint.tyreSetId)
  const currentWearPct = chosenSet?.wearPct ?? 0

  // Estatísticas e estimativas de durabilidade
  const stats = useMemo(
    () => estimateTyreStintStats(stint.compound, currentWearPct, waterDepthMm, paceMode),
    [stint.compound, currentWearPct, waterDepthMm, paceMode],
  )

  const projectedFinalWear = Math.min(
    100,
    Math.round(currentWearPct + stintLaps * stats.wearPerLapPct),
  )
  const isExcessiveWear = stintLaps > stats.maxRecommendedLaps || projectedFinalWear >= 80

  // Conjuntos físicos do composto selecionado
  const setsForCompound = useMemo(
    () => inventory.filter((s) => s.compound === stint.compound),
    [inventory, stint.compound],
  )

  // Outros conjuntos já reservados por outros stints deste piloto
  const reservedByOtherStints = useMemo(() => {
    const ids = new Set<string>()
    for (const s of allStints) {
      if (s.stintIndex !== stint.stintIndex && s.tyreSetId) {
        ids.add(s.tyreSetId)
      }
    }
    return ids
  }, [allStints, stint.stintIndex])

  // Limites do slider de parada
  const minSliderLap =
    stint.stintIndex === 1 ? 5 : (allStints[stint.stintIndex - 1]?.plannedStartLap || 5) + 3
  const maxSliderLap = isLastStint
    ? totalLaps - 2
    : (allStints[stint.stintIndex + 1]?.plannedStartLap || totalLaps) - 3

  return (
    <div className="rounded-xl border border-border/40 bg-black/40 p-3.5 space-y-3">
      {/* Cabeçalho do Stint */}
      <div className="flex items-center justify-between gap-2 border-b border-border/30 pb-2">
        <div className="flex items-center gap-2.5">
          <TyreIcon compound={stint.compound} size={36} />
          <div>
            <div className="flex items-center gap-2">
              <span
                className={`text-[11px] font-bold px-2 py-0.5 rounded border ${COMPOUND_ACCENT[stint.compound]}`}
              >
                Stint {stint.stintIndex + 1} {isFirstStint ? '· Pneu de Largada' : ''}
              </span>
              <span className="text-xs font-mono font-bold text-foreground">
                V{startLap} – V{endLap} ({stintLaps} voltas)
              </span>
            </div>
            <span className="text-[10px] text-muted-foreground font-mono block mt-0.5">
              {isFirstStint
                ? `Largada na V1 — parada prevista ao fim da volta ${endLap}`
                : isLastStint
                  ? `Parada de instalação na volta ${startLap} — término na bandeirada (V${endLap})`
                  : `Parada de instalação na volta ${startLap} — parada seguinte ao fim da volta ${endLap}`}
            </span>
          </div>
        </div>
        <div className="text-right font-mono text-[10px]">
          <span className="text-muted-foreground block">Desgaste previsto</span>
          <span
            className={`font-bold text-xs ${isExcessiveWear ? 'text-red-400' : 'text-emerald-400'}`}
          >
            ~{projectedFinalWear}%
          </span>
        </div>
      </div>

      {/* 1. Escolha dos 5 Compostos (Requisito 1) */}
      <div>
        <div className="flex items-center justify-between mb-1.5">
          <span className="text-[10px] font-mono text-muted-foreground uppercase font-bold">
            Composto do Stint {stint.stintIndex + 1}
          </span>
          <span className="text-[10px] font-mono text-muted-foreground">
            {setsForCompound.filter((s) => !reservedByOtherStints.has(s.id)).length} conjuntos
            disponíveis
          </span>
        </div>
        <div className="grid grid-cols-5 gap-1.5">
          {ALL_COMPOUNDS.map((comp) => {
            const isSelected = stint.compound === comp
            const availableCount = inventory.filter(
              (s) => s.compound === comp && !reservedByOtherStints.has(s.id),
            ).length

            return (
              <button
                key={comp}
                type="button"
                onClick={() => onChangeCompound(comp)}
                className={`py-1.5 px-1 rounded border font-mono text-[10px] font-bold transition-all flex flex-col items-center gap-1 ${
                  isSelected
                    ? `${COMPOUND_ACCENT[comp]} ring-2 ring-primary/60 font-black`
                    : availableCount === 0
                      ? 'border-border/30 bg-black/20 text-muted-foreground/40 hover:border-border/60'
                      : 'border-border/40 bg-black/30 text-muted-foreground hover:text-foreground'
                }`}
              >
                <TyreIcon compound={comp} size={18} />
                <span className="truncate">{COMPOUND_PT[comp]}</span>
                <span className="text-[9px] opacity-75">{availableCount} disp.</span>
              </button>
            )
          })}
        </div>
      </div>

      {/* 2. Seleção do Conjunto Físico (Requisitos 3 e 4) */}
      <div>
        <span className="text-[10px] font-mono text-muted-foreground uppercase font-bold block mb-1">
          Conjunto Físico do Inventário ({COMPOUND_PT[stint.compound]})
        </span>
        <div className="flex flex-wrap gap-1.5">
          {setsForCompound.map((s) => {
            const isSelected = stint.tyreSetId === s.id
            const isReservedOther = reservedByOtherStints.has(s.id)

            return (
              <button
                key={s.id}
                type="button"
                disabled={isReservedOther}
                onClick={() => onChangeSet(s.id)}
                className={`px-2.5 py-1.5 rounded border text-[10px] font-mono font-bold transition-all flex items-center gap-1.5 ${
                  isSelected
                    ? 'border-amber-400 bg-amber-400/20 text-amber-300 ring-2 ring-amber-400/60'
                    : isReservedOther
                      ? 'border-border/20 bg-black/20 text-muted-foreground/40 cursor-not-allowed opacity-50'
                      : 'border-border/40 bg-black/30 text-muted-foreground hover:text-foreground hover:border-border/80'
                }`}
              >
                {s.condition === 'NOVO' && <Sparkles className="w-3 h-3 text-emerald-400" />}
                <span>
                  #{s.setNumber} · {s.lifePct}% vida · {s.condition}
                </span>
                {isReservedOther && (
                  <span className="text-[9px] text-red-400 font-normal">(outro stint)</span>
                )}
              </button>
            )
          })}
          {setsForCompound.length === 0 && (
            <span className="text-[10px] text-red-400 font-mono py-1">
              Não há conjuntos {COMPOUND_PT[stint.compound].toLowerCase()}s disponíveis para este
              piloto.
            </span>
          )}
        </div>
      </div>

      {/* 3. Ajuste manual da volta da parada (quando não for stint inicial) */}
      {!isFirstStint && (
        <div className="p-2.5 rounded-lg bg-black/30 border border-border/30 space-y-1.5">
          <div className="flex justify-between text-[10px] font-mono text-muted-foreground">
            <span>Volta da parada de entrada nos boxes:</span>
            <span className="font-bold text-foreground text-xs">V{stint.plannedStartLap}</span>
          </div>
          <input
            type="range"
            min={Math.max(5, minSliderLap)}
            max={Math.max(minSliderLap + 1, maxSliderLap)}
            value={stint.plannedStartLap}
            onChange={(e) => onChangeLap(Number(e.target.value))}
            className="w-full accent-primary cursor-pointer"
          />
          <div className="flex justify-between text-[9px] font-mono text-muted-foreground">
            <span>Mín: V{Math.max(5, minSliderLap)}</span>
            <span>Máx: V{Math.max(minSliderLap + 1, maxSliderLap)}</span>
          </div>
        </div>
      )}

      {/* 4. Durabilidade Estimada e Alertas de Desgaste (Requisito 5) */}
      <div className="p-2.5 rounded-lg bg-black/20 border border-border/20 text-[10px] font-mono space-y-1 text-muted-foreground">
        <div className="flex items-center justify-between">
          <span>Vida estimada do conjunto:</span>
          <span className="font-bold text-foreground">
            {stats.minRecommendedLaps}–{stats.maxRecommendedLaps} voltas
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span>Stint planejado:</span>
          <span className="font-bold text-foreground">{stintLaps} voltas</span>
        </div>
        <div className="flex items-center justify-between">
          <span>Taxa estimada de consumo:</span>
          <span>~{stats.wearPerLapPct}% / volta</span>
        </div>

        {isExcessiveWear && (
          <div className="flex items-center gap-1.5 text-amber-400 font-bold bg-amber-500/10 border border-amber-500/30 p-1.5 rounded mt-1.5">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>
              Atenção: stint planejado ({stintLaps}v) próximo ou superior à durabilidade recomendada
              ({stats.maxRecommendedLaps}v). Risco de perda acentuada de aderência ao final do
              stint.
            </span>
          </div>
        )}

        {stats.weatherWarning && (
          <div className="flex items-center gap-1.5 text-blue-300 font-bold bg-blue-500/10 border border-blue-500/30 p-1.5 rounded mt-1">
            <CloudRain className="w-3.5 h-3.5 shrink-0" />
            <span>{stats.weatherWarning}</span>
          </div>
        )}
      </div>
    </div>
  )
}

/**
 * Cartão de Estratégia de cada Piloto (Carro 1 / Carro 2)
 */
const DriverStrategyCard: React.FC<{
  driver: DriverStrategyPreview
  totalLaps: number
  waterDepthMm: number
  otherDriverCurrentStartingSetId?: string
  onChange: (patch: Partial<CarSetupConfig>) => void
  onChangeStintLap: (stintIndex: number, plannedStartLap: number) => void
  onChangeStintSet: (stintIndex: number, tyreSetId: string | undefined) => void
  onChangeStintCompound: (stintIndex: number, compound: TyreCompoundExtended) => void
  onChangePlannedStops: (stopsCount: 1 | 2 | 3) => void
  onSelectStartingSet?: (tyreSetId: string) => void
}> = ({
  driver,
  totalLaps,
  waterDepthMm,
  otherDriverCurrentStartingSetId,
  onChange,
  onChangeStintLap,
  onChangeStintSet,
  onChangeStintCompound,
  onChangePlannedStops,
  onSelectStartingSet,
}) => {
  const currentPlannedStops = Math.max(1, Math.min(3, driver.stints.length - 1)) as 1 | 2 | 3

  const availableByCompound = useMemo(() => {
    const map: Record<string, number> = {}
    for (const s of driver.inventory) {
      if (s.isAvailable) map[s.compound] = (map[s.compound] || 0) + 1
    }
    return map
  }, [driver.inventory])

  return (
    <div className="rounded-xl border border-border/50 bg-card/40 p-4 space-y-4">
      {/* Cabeçalho do Carro */}
      <div className="flex items-center justify-between border-b border-border/30 pb-2.5">
        <div>
          <span className="text-[10px] font-mono font-bold text-primary uppercase">
            Carro #{driver.carIndex}
          </span>
          <h4 className="font-bold text-base text-foreground">{driver.driverName}</h4>
        </div>
        <div className="text-right font-mono text-[10px] text-muted-foreground">
          <span>Grid: {driver.gridPosition}º</span>
          <span className="block font-bold text-primary">
            {driver.stints.length} Stints · {currentPlannedStops} Parada(s)
          </span>
        </div>
      </div>

      {/* Linha do Tempo Visual do Piloto (Requisito 6) */}
      <StrategyTimeline totalLaps={totalLaps} stints={driver.stints} />

      {/* Controle de Quantidade de Paradas Planejadas: 1/2/3 (Requisito 2) */}
      <div className="p-3 rounded-lg border border-border/40 bg-black/30 space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-mono uppercase font-bold text-muted-foreground">
            Quantidade de paradas planejadas
          </span>
          <span className="text-[10px] font-mono text-muted-foreground font-bold">
            Gera {currentPlannedStops + 1} Stints
          </span>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {([1, 2, 3] as const).map((stops) => (
            <button
              key={stops}
              type="button"
              onClick={() => onChangePlannedStops(stops)}
              className={`py-2 rounded-lg border text-xs font-mono font-bold transition-all ${
                currentPlannedStops === stops
                  ? 'border-primary bg-primary/20 text-primary ring-2 ring-primary/60 font-black'
                  : 'border-border/40 bg-black/40 text-muted-foreground hover:text-foreground hover:border-border/80'
              }`}
            >
              {stops} Parada{stops > 1 ? 's' : ''} ({stops + 1} Stints)
            </button>
          ))}
        </div>
      </div>

      {/* STARTING-TYRE-ID-01: Seletor Canônico de Pneu Inicial Físico (Requisitos 1, 2 e 3) */}
      <div className="p-3.5 rounded-xl border border-primary/40 bg-primary/5 space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-xs font-mono font-bold text-foreground">
            <Sparkles className="w-4 h-4 text-primary" />
            <span>Pneu de Largada (Seleção Física Canônica)</span>
          </div>
          {driver.startingTyreSetId ? (
            <Badge
              variant="outline"
              className="text-[10px] font-mono border-emerald-500/50 text-emerald-400 bg-emerald-500/10"
            >
              Jogo Selecionado
            </Badge>
          ) : (
            <Badge
              variant="outline"
              className="text-[10px] font-mono border-red-500/50 text-red-400 bg-red-500/10 animate-pulse"
            >
              Seleção Obrigatória
            </Badge>
          )}
        </div>

        <p className="text-[11px] font-mono text-muted-foreground">
          Escolha o jogo físico que iniciará a prova. A condição (%) reflete o estado real
          persistido no inventário.
        </p>

        {/* Lista de TODOS os jogos físicos elegíveis daquele carro */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
          {driver.inventory.map((tyreSet) => {
            const isSelected = driver.startingTyreSetId === tyreSet.id
            const isAllocatedOtherCar =
              tyreSet.allocatedToCarIndex && tyreSet.allocatedToCarIndex !== driver.carIndex
            const isUsedByOtherCarStart =
              Boolean(otherDriverCurrentStartingSetId) &&
              otherDriverCurrentStartingSetId === tyreSet.id
            const isExhausted = tyreSet.lifePct <= 0 || tyreSet.wearPct >= 100
            const isEligible = !isAllocatedOtherCar && !isUsedByOtherCarStart && !isExhausted

            return (
              <button
                key={tyreSet.id}
                type="button"
                disabled={!isEligible}
                onClick={() => {
                  if (onSelectStartingSet) {
                    onSelectStartingSet(tyreSet.id)
                  } else {
                    onChangeStintSet(0, tyreSet.id)
                  }
                }}
                className={`p-2.5 rounded-lg border text-left font-mono transition-all flex flex-col gap-1.5 ${
                  isSelected
                    ? 'border-amber-400 bg-amber-400/20 text-amber-200 ring-2 ring-amber-400/70 shadow-md'
                    : !isEligible
                      ? 'border-border/20 bg-black/20 text-muted-foreground/40 cursor-not-allowed opacity-50'
                      : 'border-border/40 bg-black/40 text-muted-foreground hover:text-foreground hover:border-border/80'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <TyreIcon compound={tyreSet.compound} size={22} />
                    <span className="font-bold text-xs text-foreground truncate">
                      {COMPOUND_PT[tyreSet.compound]} — Jogo #{tyreSet.setNumber}
                    </span>
                  </div>
                  <span
                    className={`text-xs font-black shrink-0 ${
                      tyreSet.lifePct >= 90
                        ? 'text-emerald-400'
                        : tyreSet.lifePct >= 60
                          ? 'text-amber-400'
                          : 'text-red-400'
                    }`}
                  >
                    {tyreSet.lifePct}%
                  </span>
                </div>

                <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                  <span>{tyreSet.condition}</span>
                  {tyreSet.lapsUsed !== undefined && <span>{tyreSet.lapsUsed} voltas</span>}
                </div>

                {isAllocatedOtherCar && (
                  <span className="text-[9px] text-red-400 font-bold">
                    Alocado ao Carro #{tyreSet.allocatedToCarIndex}
                  </span>
                )}
                {isUsedByOtherCarStart && (
                  <span className="text-[9px] text-red-400 font-bold">
                    Selecionado no outro carro
                  </span>
                )}
                {isExhausted && (
                  <span className="text-[9px] text-red-400 font-bold">
                    Vida esgotada (100% desgaste)
                  </span>
                )}
              </button>
            )
          })}
        </div>

        {!driver.startingTyreSetId && (
          <div className="flex items-center gap-2 p-2 rounded bg-amber-500/10 border border-amber-500/30 text-amber-300 text-[11px] font-mono">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>Escolha o jogo de pneus que será utilizado na largada.</span>
          </div>
        )}
      </div>

      {/* Postura Inicial de Ritmo */}
      <div>
        <span className="text-[10px] font-mono text-muted-foreground uppercase font-bold block mb-1">
          Postura inicial de ritmo
        </span>
        <div className="grid grid-cols-3 gap-1.5">
          {(['CONSERVATIVE', 'BALANCED', 'AGGRESSIVE'] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => onChange({ aggression: mode })}
              className={`py-1.5 rounded-lg border text-[11px] font-bold transition-all ${
                driver.paceMode === mode
                  ? 'bg-primary/20 text-primary border-primary ring-2 ring-primary/60'
                  : 'bg-black/30 border-border/40 text-muted-foreground hover:text-foreground'
              }`}
            >
              {PACE_LABEL[mode]}
            </button>
          ))}
        </div>
      </div>

      {/* Configuração dos Stints Planejados (Requisitos 1, 2, 3, 4 e 5) */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-mono text-muted-foreground uppercase font-bold">
            Stints planejados ({driver.stints.length})
          </span>
          <span className="text-[10px] font-mono text-muted-foreground">
            Pneu de largada = Stint 1
          </span>
        </div>

        {driver.stints.map((stint, idx) => (
          <StintCard
            key={stint.stintIndex}
            stint={stint}
            isFirstStint={idx === 0}
            isLastStint={idx === driver.stints.length - 1}
            totalLaps={totalLaps}
            allStints={driver.stints}
            inventory={driver.inventory}
            waterDepthMm={waterDepthMm}
            paceMode={driver.paceMode}
            onChangeCompound={(c) => onChangeStintCompound(stint.stintIndex, c)}
            onChangeLap={(lap) => onChangeStintLap(stint.stintIndex, lap)}
            onChangeSet={(setId) => onChangeStintSet(stint.stintIndex, setId)}
          />
        ))}
      </div>

      {/* Inventário Físico Completo */}
      <details className="rounded-lg border border-border/30 bg-black/20 p-2">
        <summary className="text-[10px] font-mono text-muted-foreground cursor-pointer uppercase flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-bold">
            <Disc3 className="w-3.5 h-3.5 text-primary" /> Inventário físico completo (
            {driver.inventory.length} conjuntos)
          </span>
          <span className="text-[9px] text-muted-foreground">Ver todos os pneus</span>
        </summary>
        <div className="grid grid-cols-2 gap-1.5 mt-2">
          {driver.inventory.map((s) => (
            <div
              key={s.id}
              className="flex items-center gap-1.5 text-[10px] font-mono rounded bg-black/30 border border-border/20 px-2 py-1.5"
            >
              <TyreIcon compound={s.compound} size={16} />
              <span className="truncate">
                {COMPOUND_PT[s.compound]} #{s.setNumber}
              </span>
              <div className="flex-1 min-w-6">
                <Progress value={100 - s.wearPct} className="h-1.5" />
              </div>
              <span
                className={s.isAvailable ? 'text-emerald-400 font-bold' : 'text-zinc-500'}
                title={s.isAvailable ? 'Disponível' : 'Em uso'}
              >
                {s.lifePct}% {s.condition === 'NOVO' ? 'NOVO' : ''}
              </span>
            </div>
          ))}
        </div>
      </details>

      {/* Resumo de Disponibilidade por Composto */}
      <div className="flex flex-wrap gap-1.5 text-[10px] font-mono">
        {ALL_COMPOUNDS.map((c) => (
          <Badge key={c} variant="outline" className={`text-[9px] font-mono ${COMPOUND_ACCENT[c]}`}>
            {COMPOUND_PT[c]}: {availableByCompound[c] || 0} disp.
          </Badge>
        ))}
      </div>
    </div>
  )
}

/**
 * STRATEGY-COMPARE-01 (22/11/2026) — OS DOIS CARROS NA MESMA LINHA DO TEMPO.
 *
 * PEDIDO DO DONO: "vamos tirar os dois box de estratégia de corrida e fazer da
 * forma 2" — a referência é o F1 2025, que mostra as estratégias dos dois carros
 * empilhadas no MESMO gráfico de voltas.
 *
 * O DEFEITO ANTERIOR: o configurador renderizava dois `DriverStrategyCard`
 * completos em sequência (Carro 1, depois Carro 2). O jogador configurava o
 * primeiro, confirmava, e a MESMA tela aparecia de novo para o segundo — parecia
 * que nada tinha sido salvo e a tarefa não terminava.
 *
 * A SOLUÇÃO: uma linha do tempo única, com uma faixa por carro, alinhada pela
 * mesma escala de voltas. As paradas aparecem como marcas verticais, então dá
 * para VER se os dois carros param nas mesmas voltas ou em voltas diferentes.
 * A edição continua carro a carro, em abas — quem quer mudar mexe num de cada
 * vez, mas a leitura é sempre comparativa.
 */
/**
 * STRATEGY-F1LOOK-01 (22/11/2026) — MODELO DO F1 2025 (pedido do dono, com foto).
 *
 * A referência: o editor de estratégia do jogo oficial mostra
 *   - um GRÁFICO grande ocupando a área principal, com uma faixa de composto por
 *     volta (não uma barra fina), a janela de parada sombreada e a marca do pit;
 *   - os dois carros empilhados na MESMA escala, para comparar de relance;
 *   - dados de apoio em cartões abaixo: desgaste, declínio de desempenho, janela.
 *
 * O que existia aqui era uma barra de 28 px de altura por carro — legível, mas
 * pobre: não dava para ver onde a parada cai dentro da janela nem comparar o
 * desgaste entre os dois.
 *
 * Este componente é a versão visual: altura maior, eixo de voltas graduado,
 * banda da janela de parada e legenda por composto.
 */
export const StrategyComparison: React.FC<{
  totalLaps: number
  driver1: DriverStrategyPreview
  driver2: DriverStrategyPreview | null
}> = ({ totalLaps, driver1, driver2 }) => {
  // Faixa de altura maior (F1 2025): a barra fina não deixava ver a janela.
  const ALTURA_FAIXA = 34
  const faixas = [driver1, driver2].filter(Boolean) as DriverStrategyPreview[]

  // Voltas de parada de cada carro (para marcar no eixo).
  const paradasDe = (d: DriverStrategyPreview): number[] =>
    d.stints.slice(1).map((st) => st.plannedStartLap)

  const todasParadas = Array.from(new Set(faixas.flatMap(paradasDe))).sort((a, b) => a - b)

  return (
    <div className="rounded-xl border border-border/50 bg-card/40 p-4 space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-mono font-bold uppercase text-muted-foreground flex items-center gap-1.5">
          <Flag className="w-3.5 h-3.5 text-primary" />
          Comparação de Estratégia — os dois carros
        </span>
        <span className="text-[11px] font-mono text-zinc-400 font-bold">{totalLaps} voltas</span>
      </div>

      <div className="space-y-2">
        {faixas.map((d) => {
          const paradas = paradasDe(d)
          return (
            <div key={`cmp-${d.carIndex}`} className="space-y-1">
              <div className="flex items-center justify-between text-[10px] font-mono">
                <span className="font-bold text-foreground">
                  <span className="text-primary">Carro #{d.carIndex}</span> · {d.driverName}
                </span>
                <span className="text-muted-foreground">
                  {d.stints.length} stints · {Math.max(0, d.stints.length - 1)} parada(s)
                </span>
              </div>

              {/* Faixa proporcional por voltas, com janela de parada sombreada */}
              <div
                className="relative w-full flex rounded-md overflow-hidden border border-border/50 bg-black/50"
                style={{ height: ALTURA_FAIXA }}
              >
                {/*
                  JANELA DE PARADA: o F1 2025 sombreia a faixa de voltas em que a
                  parada é viável. Aqui a janela é derivada do próprio plano:
                  ±8% das voltas em torno da parada planejada, nunca menor que 2
                  voltas. Fica ATRÁS dos stints (z-0) para não esconder o composto.
                */}
                {paradas.map((lap, i) => {
                  const margem = Math.max(2, Math.round(totalLaps * 0.08))
                  const ini = Math.max(1, lap - margem)
                  const fim = Math.min(totalLaps, lap + margem)
                  return (
                    <div
                      key={`${d.carIndex}-janela-${i}`}
                      className="absolute top-0 bottom-0 bg-white/12 pointer-events-none"
                      style={{
                        left: `${(ini / totalLaps) * 100}%`,
                        width: `${((fim - ini) / totalLaps) * 100}%`,
                      }}
                    />
                  )
                })}
                {d.stints.map((st, idx) => {
                  const startLap = idx === 0 ? 1 : st.plannedStartLap
                  const endLap =
                    st.endLap ??
                    (idx < d.stints.length - 1 ? d.stints[idx + 1].plannedStartLap : totalLaps)
                  const stintLength = Math.max(1, endLap - startLap + 1)
                  const pct = (stintLength / totalLaps) * 100
                  return (
                    <div
                      key={`${d.carIndex}-st-${st.stintIndex}`}
                      style={{
                        width: `${pct}%`,
                        backgroundColor: COMPOUND_BAR_COLOR[st.compound],
                      }}
                      className="relative z-10 h-full flex flex-col items-center justify-center border-r border-black/40 text-black select-none"
                      title={`${COMPOUND_PT[st.compound]} · V${startLap}-${endLap}`}
                    >
                      <span className="text-[11px] font-mono font-black leading-none">
                        {COMPOUND_PT[st.compound].substring(0, 3).toUpperCase()}
                      </span>
                      <span className="text-[9px] font-mono font-bold leading-tight opacity-80">
                        {stintLength}v
                      </span>
                    </div>
                  )
                })}
                {/* Marcas verticais das paradas */}
                {paradas.map((lap, i) => (
                  <div
                    key={`${d.carIndex}-pit-${i}`}
                    className="absolute top-0 bottom-0 w-0.5 bg-white/80 pointer-events-none"
                    style={{ left: `${Math.min(100, (lap / totalLaps) * 100)}%` }}
                    title={`Parada na volta ${lap}`}
                  />
                ))}
              </div>
            </div>
          )
        })}
      </div>

      {/* Régua de voltas e lista de paradas */}
      <div className="pt-1 border-t border-border/30 flex items-center justify-between text-[10px] font-mono text-muted-foreground">
        <span>V1</span>
        {todasParadas.length > 0 ? (
          <span className="text-amber-400 font-bold">
            Paradas nas voltas: {todasParadas.join(' · ')}
          </span>
        ) : (
          <span className="text-emerald-400">Sem paradas planejadas</span>
        )}
        <span>V{totalLaps}</span>
      </div>

      {/*
        CARTÕES DE APOIO (F1 2025): o jogo oficial mostra, sob o gráfico, desgaste
        estimado, declínio de desempenho e janela de parada. Aqui as mesmas três
        leituras são derivadas do plano — nenhum número é inventado: desgaste usa
        as mesmas taxas do motor (`COMPOUND_WEAR_RATE`), janela usa a mesma margem
        sombreada acima.
      */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
        {faixas.map((d) => {
          const ultimo = d.stints[d.stints.length - 1]
          const inicio = ultimo?.plannedStartLap || 1
          const voltasUltimo = Math.max(1, totalLaps - inicio + 1)
          // Mesmas taxas do motor interativo (COMPOUND_WEAR_RATE)
          const taxa: Record<string, number> = {
            SOFT: 4.5,
            MEDIUM: 2.8,
            HARD: 1.8,
            INTERMEDIATE: 3.2,
            WET: 2.5,
          }
          const desgaste = Math.min(
            100,
            Math.round(voltasUltimo * (taxa[ultimo?.compound || 'MEDIUM'] || 2.8)),
          )
          const janela = Math.max(2, Math.round(totalLaps * 0.08))
          return (
            <div
              key={`apoio-${d.carIndex}`}
              className="rounded-lg border border-border/40 bg-black/30 p-2.5 space-y-1"
            >
              <p className="text-[10px] font-mono font-bold text-primary">
                Carro #{d.carIndex} · {d.driverName.split(' ').slice(-1)[0]}
              </p>
              <div className="flex items-center justify-between text-[10px] font-mono">
                <span className="text-muted-foreground">Desgaste final</span>
                <span
                  className={
                    desgaste > 85
                      ? 'text-rose-400 font-bold'
                      : desgaste > 65
                        ? 'text-amber-400 font-bold'
                        : 'text-emerald-400 font-bold'
                  }
                >
                  {desgaste}%
                </span>
              </div>
              <div className="flex items-center justify-between text-[10px] font-mono">
                <span className="text-muted-foreground">Janela de parada</span>
                <span className="text-foreground font-bold">±{janela} voltas</span>
              </div>
              <div className="flex items-center justify-between text-[10px] font-mono">
                <span className="text-muted-foreground">Último stint</span>
                <span className="text-foreground font-bold">{voltasUltimo} voltas</span>
              </div>
            </div>
          )
        })}
      </div>

      {/* Legenda dos compostos */}
      <div className="flex flex-wrap items-center gap-3 pt-1 text-[10px] font-mono text-muted-foreground">
        {Array.from(new Set(faixas.flatMap((d) => d.stints.map((s) => s.compound)))).map((c) => (
          <span key={`leg-${c}`} className="flex items-center gap-1">
            <span
              className="inline-block w-3 h-3 rounded-sm border border-black/40"
              style={{ backgroundColor: COMPOUND_BAR_COLOR[c] }}
            />
            {COMPOUND_PT[c]}
          </span>
        ))}
        <span className="flex items-center gap-1">
          <span className="inline-block w-3 h-3 rounded-sm bg-white/20 border border-white/30" />
          Janela de parada
        </span>
      </div>
    </div>
  )
}

/**
 * STRATEGY-TYREPANEL-01 (22/11/2026) — PAINEL DE PNEUS DA COLUNA DIREITA.
 *
 * REFERÊNCIA: no Editor de Estratégia do F1 2025, a terceira coluna é dedicada ao
 * estado dos pneus — quais jogos existem, quais estão gastos, quais são elegíveis
 * e qual foi escolhido para a largada.
 *
 * ANTES: essa informação vivia DENTRO do `DriverStrategyCard`, espremida entre o
 * seletor de paradas e a postura de ritmo. Em página inteira, isso obrigava o
 * jogador a rolar o cartão até o meio para conferir o pneu de largada — e a
 * escolha obrigatória (que bloqueia a largada) ficava visualmente escondida.
 *
 * AGORA: painel próprio, sempre visível na coluna da direita no desktop. Resume a
 * situação no topo (escolhido / obrigatório) e lista os jogos com vida e estado.
 *
 * NADA de regra nova: lê `driver.inventory` e `driver.startingTyreSetId`, as
 * mesmas fontes que o cartão usa. Só muda ONDE aparece.
 */
export const TyreStatePanel: React.FC<{
  driver: DriverStrategyPreview
  otherDriverCurrentStartingSetId?: string
  onSelectStartingSet?: (tyreSetId: string) => void
}> = ({ driver, otherDriverCurrentStartingSetId, onSelectStartingSet }) => {
  const escolhido = driver.startingTyreSetId
  const disponiveis = driver.inventory.filter(
    (s) => s.isAvailable && s.lifePct > 0 && s.wearPct < 100,
  )
  const obrigatorios = disponiveis.filter((s) =>
    ['SOFT', 'MEDIUM', 'HARD'].includes(String(s.compound)),
  ).length
  const molhados = disponiveis.filter((s) =>
    ['INTERMEDIATE', 'WET'].includes(String(s.compound)),
  ).length

  return (
    <div className="space-y-3 rounded-xl border border-border/50 bg-card/40 p-3.5">
      <div className="flex items-center justify-between">
        <span className="text-[10px] font-mono font-bold uppercase text-muted-foreground flex items-center gap-1.5">
          <Disc3 className="w-3.5 h-3.5 text-primary" />
          Pneus · Carro #{driver.carIndex}
        </span>
        {escolhido ? (
          <Badge
            variant="outline"
            className="text-[9px] font-mono border-emerald-500/50 text-emerald-400 bg-emerald-500/10"
          >
            Largada definida
          </Badge>
        ) : (
          <Badge
            variant="outline"
            className="text-[9px] font-mono border-red-500/50 text-red-400 bg-red-500/10 animate-pulse"
          >
            Obrigatório
          </Badge>
        )}
      </div>

      {/* Resumo por tipo */}
      <div className="grid grid-cols-3 gap-1.5 text-center font-mono">
        <div className="rounded-md border border-border/40 bg-black/30 py-1.5">
          <p className="text-[15px] font-black text-foreground leading-none">
            {disponiveis.length}
          </p>
          <p className="text-[9px] text-muted-foreground mt-0.5">disponíveis</p>
        </div>
        <div className="rounded-md border border-border/40 bg-black/30 py-1.5">
          <p className="text-[15px] font-black text-foreground leading-none">{obrigatorios}</p>
          <p className="text-[9px] text-muted-foreground mt-0.5">secos</p>
        </div>
        <div className="rounded-md border border-border/40 bg-black/30 py-1.5">
          <p className="text-[15px] font-black text-foreground leading-none">{molhados}</p>
          <p className="text-[9px] text-muted-foreground mt-0.5">chuva</p>
        </div>
      </div>

      {/* Lista dos jogos */}
      <div className="space-y-1.5 max-h-[320px] overflow-y-auto pr-1">
        {driver.inventory.length === 0 && (
          <p className="text-[11px] font-mono text-muted-foreground py-3 text-center">
            Nenhum jogo no inventário deste carro.
          </p>
        )}
        {driver.inventory.map((s) => {
          const isSelected = escolhido === s.id
          const outraCarro =
            Boolean(s.allocatedToCarIndex) && s.allocatedToCarIndex !== driver.carIndex
          const usadoPeloOutro =
            Boolean(otherDriverCurrentStartingSetId) && otherDriverCurrentStartingSetId === s.id
          const esgotado = s.lifePct <= 0 || s.wearPct >= 100
          const elegivel = !outraCarro && !usadoPeloOutro && !esgotado
          const cor = COMPOUND_BAR_COLOR[s.compound] || '#facc15'

          return (
            <button
              key={`tp-${s.id}`}
              type="button"
              disabled={!elegivel}
              onClick={() => {
                if (!elegivel) return
                onSelectStartingSet?.(s.id)
              }}
              className={`w-full flex items-center gap-2 rounded-md border px-2 py-1.5 text-left transition-colors ${
                isSelected
                  ? 'border-primary bg-primary/15 ring-1 ring-primary/50'
                  : elegivel
                    ? 'border-border/40 bg-black/30 hover:border-border/80'
                    : 'border-border/20 bg-black/20 opacity-45 cursor-not-allowed'
              }`}
            >
              <span
                className="w-2.5 h-2.5 rounded-sm shrink-0 border border-black/40"
                style={{ backgroundColor: cor }}
              />
              <span className="font-mono text-[10px] font-bold text-foreground shrink-0">
                {COMPOUND_PT[s.compound].substring(0, 3).toUpperCase()} #{s.setNumber}
              </span>
              <span className="ml-auto font-mono text-[10px] text-muted-foreground shrink-0">
                {Math.round(s.lifePct)}% vida
              </span>
              {outraCarro && (
                <span className="text-[8px] font-mono text-amber-400 shrink-0">outro carro</span>
              )}
              {usadoPeloOutro && (
                <span className="text-[8px] font-mono text-amber-400 shrink-0">na largada</span>
              )}
            </button>
          )
        })}
      </div>

      {!escolhido && (
        <div className="flex items-start gap-2 p-2 rounded bg-amber-500/10 border border-amber-500/30 text-amber-300 text-[10px] font-mono">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>Escolha o jogo de largada. Sem isso a corrida não larga.</span>
        </div>
      )}
    </div>
  )
}

export const RaceStrategyConfigurator: React.FC<RaceStrategyConfiguratorProps> = ({
  preview,
  driver1,
  driver2,
  onChange,
  onChangeStintLap,
  onChangeStintSet,
  onChangeStintCompound,
  onChangePlannedStops,
  onSelectStartingSet,
  onConfirm,
  confirming,
}) => {
  const isRainRisk = preview.weather.expectedRainLaps > 0
  const estimatedWaterDepth = isRainRisk ? (preview.weather.rainIntensityPct / 100) * 2.5 : 0
  // STRATEGY-DEDUPE-01: só existe um segundo cartão se houver um segundo piloto distinto.
  const isSameDriver = !driver2 || driver2.driverId === driver1.driverId

  // STRATEGY-COMPARE-01: qual carro está sendo editado nas abas.
  const [abaAtiva, setAbaAtiva] = useState<1 | 2>(1)
  // Se o segundo carro não existir (mesmo piloto), a aba 2 nunca é usada.
  const carroEmEdicao = isSameDriver ? 1 : abaAtiva

  // STRATEGY-FIA-BANNER-01: checagens regulatórias mostradas antes da confirmação.
  // Espelham exatamente o que bloqueia a largada em RaceLivePage — nenhuma regra nova.
  const checagens = useMemo(() => {
    const carros = [driver1, driver2].filter(Boolean) as DriverStrategyPreview[]
    const comLargada = carros.every((c) => Boolean(c.startingTyreSetId || c.stints?.[0]?.tyreSetId))
    const comSeco = carros.every((c) =>
      (c.inventory || []).some(
        (s) =>
          ['SOFT', 'MEDIUM', 'HARD'].includes(String(s.compound)) &&
          s.isAvailable &&
          s.lifePct > 0 &&
          s.wearPct < 100,
      ),
    )
    let jogosDistintos = true
    if (carros.length === 2) {
      const a = carros[0].startingTyreSetId || carros[0].stints?.[0]?.tyreSetId
      const b = carros[1].startingTyreSetId || carros[1].stints?.[0]?.tyreSetId
      jogosDistintos = !a || !b || a !== b
    }
    return [
      { rotulo: 'Pneu de largada nos dois carros', ok: comLargada },
      { rotulo: 'Jogo seco disponível', ok: comSeco },
      { rotulo: 'Jogos distintos entre os carros', ok: jogosDistintos },
    ]
  }, [driver1, driver2])

  const pendencias = checagens.filter((c) => !c.ok)

  return (
    <div className="space-y-4">
      {/* 1. Previsão Climática Integrada (Requisito 7) */}
      <div className="rounded-xl border border-border/50 bg-card/40 p-4 flex items-center gap-4">
        <div
          className={`w-12 h-12 rounded-xl flex items-center justify-center shrink-0 ${
            isRainRisk
              ? 'bg-blue-500/20 border border-blue-500/40 text-blue-300'
              : 'bg-amber-500/20 border border-amber-500/40 text-amber-300'
          }`}
        >
          {isRainRisk ? <CloudRain className="w-6 h-6" /> : <CloudSun className="w-6 h-6" />}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-mono uppercase text-muted-foreground font-bold block">
              Previsão climática · {preview.circuitName} · {preview.totalLaps} voltas
            </span>
            <Badge
              variant="outline"
              className="text-[9px] font-mono border-primary/40 bg-primary/10"
            >
              {preview.weather.conditionLabel}
            </Badge>
          </div>
          <p className="text-sm font-bold text-foreground mt-0.5">
            Ar {preview.weather.airTempC}°C · Pista {preview.weather.trackTempC}°C
          </p>
          <p className="text-[11px] text-muted-foreground font-mono mt-0.5">
            {isRainRisk
              ? `Risco de precipitação em ${preview.weather.expectedRainLaps} de 4 janelas da prova (intensidade estimada ${preview.weather.rainIntensityPct}%). Pneus Intermediários e de Chuva extrema estão liberados na largada e em todos os stints.`
              : 'Pista seca prevista em todas as janelas monitoradas. Compostos slicks recomendados.'}
          </p>
        </div>
        <Gauge className="w-5 h-5 text-muted-foreground shrink-0 hidden sm:block" />
      </div>

      {/*
        STRATEGY-F1LAYOUT-01 (22/11/2026) — LAYOUT DO EDITOR DO F1 2025.

        PEDIDO: "quero uma pagina inteira como te mandei a foto" — e a foto mostra
        TRÊS COLUNAS:
           esquerda: os cartões de estratégia (por carro), empilhados;
           centro:   o gráfico grande, com os dois carros na mesma escala de voltas;
           direita:  o estado dos pneus (jogos disponíveis, obrigatórios, escolha).

        Antes o conteúdo era uma coluna só: gráfico, abas, cartão de edição, botão —
        tudo empilhado. Em página inteira isso desperdiça a largura do desktop e
        obriga rolagem longa no celular.

        COMO (sem reescrever os componentes): grade responsiva.
          - mobile  (<1024 px): uma coluna, ordem gráfico → abas → cartão;
          - desktop (≥1024 px): 3 colunas, com o gráfico no centro em `order`
            próprio, para que a leitura seja idêntica à do F1.

        Os cartões existentes (`DriverStrategyCard`) são reutilizados — o layout muda
        o arranjo, não o conteúdo nem as regras de pneu.
      */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)_minmax(0,0.85fr)] gap-4">
        {/* CENTRO: gráfico comparativo dos dois carros (vem primeiro no mobile) */}
        <div className="space-y-3 order-1 lg:order-2">
          <StrategyComparison
            totalLaps={preview.totalLaps}
            driver1={driver1}
            driver2={isSameDriver ? null : driver2}
          />

          {!isSameDriver && (
            <div className="flex items-center gap-1 p-1 rounded-lg border border-border/50 bg-black/30 w-full">
              {([1, 2] as const).map((n) => {
                const d = n === 1 ? driver1 : driver2
                const ativo = carroEmEdicao === n
                return (
                  <button
                    key={`aba-${n}`}
                    type="button"
                    onClick={() => setAbaAtiva(n)}
                    className={`flex-1 px-3 py-1.5 rounded-md text-[11px] font-mono font-bold transition-colors ${
                      ativo
                        ? 'bg-primary/20 text-primary border border-primary/40'
                        : 'text-muted-foreground hover:text-foreground hover:bg-white/5 border border-transparent'
                    }`}
                  >
                    Carro #{n} · {d.driverName.split(' ').slice(-1)[0]}
                  </button>
                )
              })}
            </div>
          )}
        </div>

        {/* ESQUERDA: cartão do carro em edição */}
        <div className="order-2 lg:order-1">
          {carroEmEdicao === 1 ? (
            <DriverStrategyCard
              driver={driver1}
              totalLaps={preview.totalLaps}
              waterDepthMm={estimatedWaterDepth}
              otherDriverCurrentStartingSetId={driver2.startingTyreSetId}
              onChange={(patch) => onChange(1, patch)}
              onChangeStintLap={(i, lap) => onChangeStintLap(1, i, lap)}
              onChangeStintSet={(i, setId) => onChangeStintSet(1, i, setId)}
              onChangeStintCompound={(i, c) => onChangeStintCompound(1, i, c)}
              onChangePlannedStops={(stops) => onChangePlannedStops(1, stops)}
              onSelectStartingSet={(setId) =>
                onSelectStartingSet ? onSelectStartingSet(1, setId) : onChangeStintSet(1, 0, setId)
              }
            />
          ) : (
            <DriverStrategyCard
              driver={driver2}
              totalLaps={preview.totalLaps}
              waterDepthMm={estimatedWaterDepth}
              otherDriverCurrentStartingSetId={driver1.startingTyreSetId}
              onChange={(patch) => onChange(2, patch)}
              onChangeStintLap={(i, lap) => onChangeStintLap(2, i, lap)}
              onChangeStintSet={(i, setId) => onChangeStintSet(2, i, setId)}
              onChangeStintCompound={(i, c) => onChangeStintCompound(2, i, c)}
              onChangePlannedStops={(stops) => onChangePlannedStops(2, stops)}
              onSelectStartingSet={(setId) =>
                onSelectStartingSet ? onSelectStartingSet(2, setId) : onChangeStintSet(2, 0, setId)
              }
            />
          )}
        </div>

        {/* DIREITA: painel de pneus do carro em edição (STRATEGY-TYREPANEL-01) */}
        <div className="order-3 lg:order-3">
          <TyreStatePanel
            driver={carroEmEdicao === 1 ? driver1 : driver2}
            otherDriverCurrentStartingSetId={
              carroEmEdicao === 1 ? driver2?.startingTyreSetId : driver1?.startingTyreSetId
            }
            onSelectStartingSet={(setId) =>
              onSelectStartingSet
                ? onSelectStartingSet(carroEmEdicao, setId)
                : onChangeStintSet(carroEmEdicao, 0, setId)
            }
          />
        </div>
      </div>

      {/*
        STRATEGY-FIA-BANNER-01 (22/11/2026) — BARRA DE VALIDAÇÃO REGULATÓRIA.

        O Editor do F1 2025 fecha com uma faixa de validação: o jogo diz, em uma
        linha, se a estratégia está dentro das regras (compostos obrigatórios
        disponíveis, pneu de largada escolhido nos dois carros) antes de liberar a
        confirmação. Sem isso, o jogador só descobre o que faltava ao tentar largar.

        AQUI as três checagens são as MESMAS que já bloqueiam a largada — não crio
        regra nova:
          1. cada carro tem jogo de largada escolhido;
          2. cada carro tem pelo menos um jogo seco disponível;
          3. os dois carros usam jogos físicos DIFERENTES na largada (o mesmo jogo
             não pode estar em dois carros ao mesmo tempo).
      */}
      <div
        className={`rounded-xl border p-3 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4 ${
          pendencias.length === 0
            ? 'border-emerald-500/40 bg-emerald-500/10'
            : 'border-amber-500/50 bg-amber-500/10'
        }`}
      >
        <div className="flex items-center gap-2 shrink-0">
          {pendencias.length === 0 ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-amber-400" />
          )}
          <span
            className={`text-[11px] font-mono font-bold uppercase ${
              pendencias.length === 0 ? 'text-emerald-400' : 'text-amber-300'
            }`}
          >
            {pendencias.length === 0 ? 'Estratégia válida' : 'Validação'}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] font-mono">
          {checagens.map((c) => (
            <span key={c.rotulo} className={c.ok ? 'text-emerald-400' : 'text-amber-300 font-bold'}>
              {c.ok ? '✓' : '✕'} {c.rotulo}
            </span>
          ))}
        </div>
      </div>

      {/* 3. Ações e Confirmação */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-3 border-t border-border/40">
        <div className="flex items-center gap-2 text-[11px] font-mono text-muted-foreground">
          <Wrench className="w-4 h-4 text-amber-400 shrink-0" />
          <span>
            A estratégia confirmada é o plano inicial: o pneu de largada é o do Stint 1. Durante a
            corrida, cada parada exigirá sua autorização via rádio.
          </span>
        </div>
        <Button
          onClick={onConfirm}
          disabled={confirming}
          className="font-bold bg-primary hover:bg-primary/90 text-primary-foreground gap-2 px-6 w-full sm:w-auto shrink-0"
        >
          {confirming ? (
            'Confirmando...'
          ) : (
            <>
              <CheckCircle2 className="w-4 h-4" /> Confirmar Estratégia e Largar
              <ChevronRight className="w-4 h-4" />
            </>
          )}
        </Button>
      </div>
    </div>
  )
}

export const STRATEGY_SUMMARY_BADGE = (
  <Badge variant="outline" className="text-[10px] font-mono border-primary/40 bg-primary/10">
    <Flag className="w-3 h-3 mr-1" /> Estratégia definida
  </Badge>
)
