/**
 * APEX GP Manager 2.0 — TRACK-01 (28/12/2026)
 *
 * A TELA DA SUPERFÍCIE DA PISTA — item 16 da missão.
 *
 * PEDIDO DO DONO:
 *   "temos que inserir o emborrachamento da pista, aumentando a aderência até
 *    110% ou diminuindo no caso de pista fria ou chuva."
 *
 * Este componente é AUTOSSUFICIENTE: recebe o `weekendProgress` do evento (o
 * mesmo objeto que a página de pneus já tem em mãos) e mostra a leitura. Sem
 * tocar no `tyrePageService` nem em mais nenhum serviço.
 *
 * O que mostra e por quê:
 * - **Aderência** em índice relativo — o número que pode passar de 100% com
 *   borracha. É o "até 110%" do pedido, sem inventar unidade.
 * - **Emborrachamento**, **sujeira** e **resíduos** em %, porque são o que
 *   explica POR QUE a aderência está onde está.
 * - **Por setor**, porque o miolo do traçado emborracha antes das retas.
 * - **Tendência** — evoluindo / estável / perdendo —, a informação que decide
 *   entre sair cedo ou tarde na classificação.
 */

import { useMemo } from 'react'
import { Gauge, Droplets, Wind, CircleDot, TrendingUp, TrendingDown, Minus } from 'lucide-react'
import {
  gripLabel,
  surfaceTrendLabel,
  type SurfaceTrend,
  type CircuitSurfaceType,
} from '@/services/trackSurfaceConfig'
import {
  readSurface,
  ensureTrackSurface,
  type TrackSurfaceState,
} from '@/services/trackSurfaceService'

export interface TrackSurfaceCardProps {
  /** `results.weekendProgress` do evento. Pode vir vazio (fim de semana novo). */
  weekendProgress?: unknown
  /** Circuito do evento, para a condição inicial quando ainda não há estado. */
  circuitId?: string | null
  circuitType?: string | null
  circuitName?: string | null
  /** Sessão atual, para o título (TL1, Q1…). */
  sessionCode?: string | null
  /** Temperatura de solo conhecida, se a página tiver. */
  trackTempC?: number | null
}

function toneForGrip(grip: number): string {
  if (grip >= 1.04) return 'text-emerald-300 border-emerald-500/50 bg-emerald-500/10'
  if (grip >= 0.99) return 'text-amber-200 border-amber-500/40 bg-amber-500/10'
  return 'text-red-300 border-red-500/50 bg-red-500/10'
}

function TrendIcon({ trend }: { trend: SurfaceTrend }) {
  if (trend === 'SUBINDO') return <TrendingUp className="h-3 w-3" />
  if (trend === 'CAINDO') return <TrendingDown className="h-3 w-3" />
  return <Minus className="h-3 w-3" />
}

function Barra({
  rotulo,
  valorPct,
  cor,
  icone,
  dica,
}: {
  rotulo: string
  valorPct: number
  cor: string
  icone?: React.ReactNode
  dica?: string
}) {
  const v = Math.max(0, Math.min(100, Math.round(valorPct)))
  return (
    <div title={dica}>
      <div className="mb-0.5 flex items-center justify-between gap-1 text-[9.5px] font-mono">
        <span className="flex items-center gap-1 truncate text-muted-foreground">
          {icone}
          {rotulo}
        </span>
        <span className="shrink-0 font-bold text-foreground">{v}%</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-black/50">
        <div className={`h-full rounded-full ${cor}`} style={{ width: `${v}%` }} />
      </div>
    </div>
  )
}

export function TrackSurfaceCard({
  weekendProgress,
  circuitId,
  circuitType,
  circuitName,
  sessionCode,
  trackTempC,
}: TrackSurfaceCardProps) {
  const { leitura, criado } = useMemo(() => {
    const wp = (weekendProgress || {}) as { trackSurface?: TrackSurfaceState }
    const { state, created } = ensureTrackSurface(wp.trackSurface, {
      circuitId: String(circuitId || ''),
      circuitType: (circuitType || 'Permanente') as CircuitSurfaceType,
      trackTempC: trackTempC ?? 30,
    })
    const temp =
      typeof trackTempC === 'number' && Number.isFinite(trackTempC)
        ? trackTempC
        : state.lastTrackTempC
    const anterior = state.history.length > 0 ? state.history[state.history.length - 1].grip : null
    return {
      leitura: readSurface(state, { trackTempC: temp, previousGrip: anterior }),
      criado: created,
    }
  }, [weekendProgress, circuitId, circuitType, trackTempC])

  if (!leitura) return null

  return (
    <div className="rounded-xl border border-border/50 bg-card/40 p-3">
      <div className="mb-2 flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">
            <Gauge className="mr-1 inline h-3 w-3" /> Superfície da pista
            {sessionCode ? <span className="ml-1 opacity-70">· {sessionCode}</span> : null}
          </p>
          {circuitName && (
            <p className="truncate text-[10.5px] text-muted-foreground/80">{circuitName}</p>
          )}
        </div>
        <div
          className={`shrink-0 rounded-lg border px-2 py-1 text-right ${toneForGrip(leitura.grip)}`}
        >
          <p className="text-[9px] font-black uppercase tracking-wider opacity-80">Aderência</p>
          <p className="font-mono text-base font-black leading-none">{leitura.gripPct}%</p>
          <p className="text-[9px] font-bold">{gripLabel(leitura.grip)}</p>
        </div>
      </div>

      <div className="mb-2 flex items-center gap-1.5 text-[10px] font-bold">
        <TrendIcon trend={leitura.trend} />
        <span
          className={
            leitura.trend === 'SUBINDO'
              ? 'text-emerald-300'
              : leitura.trend === 'CAINDO'
                ? 'text-red-300'
                : 'text-muted-foreground'
          }
        >
          {surfaceTrendLabel(leitura.trend)}
        </span>
        {criado && (
          <span className="ml-auto text-[9px] font-normal text-muted-foreground">
            evolução começa agora
          </span>
        )}
      </div>

      <div className="space-y-1.5">
        <Barra
          rotulo="Emborrachamento"
          valorPct={leitura.rubberPct}
          cor="bg-emerald-400"
          icone={<CircleDot className="h-2.5 w-2.5" />}
          dica="Borracha depositada no traçado ideal. Alta = mais aderência no seco."
        />
        <Barra
          rotulo="Sujeira"
          valorPct={leitura.dirtPct}
          cor="bg-amber-400"
          icone={<Wind className="h-2.5 w-2.5" />}
          dica="Poeira e detritos. Cai conforme os carros limpam a linha."
        />
        <Barra
          rotulo="Resíduos fora da linha"
          valorPct={leitura.marblesPct}
          cor="bg-slate-400"
          icone={<Droplets className="h-2.5 w-2.5" />}
          dica="Borracha solta fora do traçado: atrapalha ultrapassar e contamina o pneu."
        />
      </div>

      <div className="mt-2 border-t border-border/30 pt-1.5">
        <p className="mb-1 text-[9px] font-black uppercase tracking-wider text-muted-foreground">
          Por setor
        </p>
        <div className="grid grid-cols-3 gap-1">
          {leitura.bySector.map((s, i) => (
            <div key={i} className="rounded-md border border-border/40 bg-black/25 px-1.5 py-1">
              <p className="text-[9px] font-bold text-muted-foreground">S{i + 1}</p>
              <p className="font-mono text-[11px] font-black leading-none text-foreground">
                {Math.round(s.grip * 100)}%
              </p>
              <p className="text-[8.5px] text-muted-foreground">
                borra {s.rubberPct}% · suj {s.dirtPct}%
              </p>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

export default TrackSurfaceCard
