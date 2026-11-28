/* APEX-REDESIGN-00C (Etapa C) — MetricCard / StatCard
 *
 * Cartões de métrica APRESENTACIONAIS: exibem o valor recebido via props
 * (string/number já formatados pela página) — nenhum cálculo aqui.
 * MetricCard: valor grande + rótulo + variação opcional (delta com direção).
 * StatCard: compacto, rótulo em cima e valor display.
 * Números tabulares (font-variant-numeric: tabular-nums) por padrão.
 */
import * as React from 'react'
import { TrendingDown, TrendingUp, Minus } from 'lucide-react'
import { cn } from '@/lib/utils'
import { DsCard } from './DsCard'

export interface MetricCardProps extends React.HTMLAttributes<HTMLDivElement> {
  label: React.ReactNode
  /** Valor JÁ FORMATADO (texto ou número); renderizado como está. */
  value: React.ReactNode
  /** Valor secundário (ex.: anterior, meta) em texto menor. */
  subValue?: React.ReactNode
  /** Variação opcional: sinal define o ícone; a cor é decidida pelo tom. */
  delta?: {
    value: React.ReactNode
    direction: 'up' | 'down' | 'flat'
    tone?: 'positive' | 'negative' | 'neutral'
  }
  /** Ícone decorativo (Lucide). */
  icon?: React.ComponentType<{ className?: string }>
  /** Cor semântica do valor (tokens). */
  valueTone?: 'default' | 'positive' | 'negative' | 'warning' | 'info' | 'special'
}

const toneClass: Record<NonNullable<MetricCardProps['valueTone']>, string> = {
  default: 'text-text-body',
  positive: 'text-success',
  negative: 'text-danger-text',
  warning: 'text-gold',
  info: 'text-info',
  special: 'text-special',
}

const deltaToneClass: Record<'positive' | 'negative' | 'neutral', string> = {
  positive: 'text-success',
  negative: 'text-danger-text',
  neutral: 'text-text-secondary',
}

export const MetricCard = React.forwardRef<HTMLDivElement, MetricCardProps>(
  (
    { label, value, subValue, delta, icon: Icon, valueTone = 'default', className, ...props },
    ref,
  ) => (
    <DsCard ref={ref} className={cn('p-4', className)} {...props}>
      <div className="flex items-start justify-between gap-3">
        <p className="font-display text-xs font-semibold uppercase tracking-[0.14em] text-text-secondary">
          {label}
        </p>
        {Icon && <Icon className="h-4 w-4 shrink-0 text-text-secondary" aria-hidden="true" />}
      </div>
      <p
        className={cn(
          'mt-2 font-display text-3xl font-bold leading-none tabular-nums',
          toneClass[valueTone],
        )}
      >
        {value}
      </p>
      {(subValue != null || delta != null) && (
        <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs">
          {delta != null && (
            <span
              className={cn(
                'inline-flex items-center gap-1 font-semibold tabular-nums',
                deltaToneClass[delta.tone ?? 'neutral'],
              )}
            >
              {delta.direction === 'up' && (
                <TrendingUp aria-hidden="true" className="h-3.5 w-3.5" />
              )}
              {delta.direction === 'down' && (
                <TrendingDown aria-hidden="true" className="h-3.5 w-3.5" />
              )}
              {delta.direction === 'flat' && <Minus aria-hidden="true" className="h-3.5 w-3.5" />}
              {delta.value}
            </span>
          )}
          {subValue != null && <span className="text-text-secondary">{subValue}</span>}
        </div>
      )}
    </DsCard>
  ),
)
MetricCard.displayName = 'MetricCard'

export interface StatCardProps extends React.HTMLAttributes<HTMLDivElement> {
  label: React.ReactNode
  value: React.ReactNode
  /** Cor semântica do valor (mesma paleta do MetricCard). */
  valueTone?: NonNullable<MetricCardProps['valueTone']>
  icon?: React.ComponentType<{ className?: string }>
}

export const StatCard = React.forwardRef<HTMLDivElement, StatCardProps>(
  ({ label, value, valueTone = 'default', icon: Icon, className, ...props }, ref) => (
    <DsCard ref={ref} className={cn('flex items-center gap-3 p-3', className)} {...props}>
      {Icon && (
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-row">
          <Icon className="h-4 w-4 text-text-secondary" aria-hidden="true" />
        </span>
      )}
      <div className="min-w-0">
        <p className="truncate font-display text-[11px] font-semibold uppercase tracking-[0.14em] text-text-secondary">
          {label}
        </p>
        <p
          className={cn(
            'font-display text-xl font-bold leading-tight tabular-nums',
            toneClass[valueTone],
          )}
        >
          {value}
        </p>
      </div>
    </DsCard>
  ),
)
StatCard.displayName = 'StatCard'
