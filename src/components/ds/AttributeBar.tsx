/* APEX-REDESIGN-00C (Etapa C) — DsProgressBar / AttributeBar
 *
 * Barras APRESENTACIONAIS: percentual/value chegam prontos, nada é calculado.
 * DsProgressBar: barra de progresso genérica (0–100), com rótulo opcional e
 * papel ARIA correto (progressbar com aria-valuenow).
 * AttributeBar: barra de atributo (0–100) compacta para cards técnicos,
 * com rótulo + valor numérico opcional à direita e tom semântico.
 */
import * as React from 'react'
import { cn } from '@/lib/utils'

export type BarTone = 'brand' | 'positive' | 'warning' | 'negative' | 'info' | 'special' | 'neutral'

const trackFill: Record<BarTone, string> = {
  brand: 'bg-brand',
  positive: 'bg-success',
  warning: 'bg-gold',
  negative: 'bg-destructive',
  info: 'bg-info',
  special: 'bg-special',
  neutral: 'bg-border-strong',
}

/** Clamp defensivo de exibição (0–100); não é regra de negócio. */
const clampPercent = (value: number) => Math.min(100, Math.max(0, value))

export interface DsProgressBarProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Percentual 0–100 (a página calcula e formata). */
  value: number
  /** Rótulo acima da barra. */
  label?: React.ReactNode
  /** Texto à direita do rótulo (ex.: "72%"). Renderizado como está. */
  displayValue?: React.ReactNode
  tone?: BarTone
  size?: 'sm' | 'md'
  /** Esconde a barra de leitores de tela quando é meramente decorativa. */
  ariaLabel?: string
}

export const DsProgressBar = React.forwardRef<HTMLDivElement, DsProgressBarProps>(
  (
    { value, label, displayValue, tone = 'brand', size = 'md', ariaLabel, className, ...props },
    ref,
  ) => {
    const clamped = clampPercent(value)
    return (
      <div ref={ref} className={cn('w-full', className)} {...props}>
        {(label != null || displayValue != null) && (
          <div className="mb-1 flex items-baseline justify-between gap-2">
            {label != null && (
              <span className="truncate font-display text-xs font-semibold uppercase tracking-[0.12em] text-text-secondary">
                {label}
              </span>
            )}
            {displayValue != null && (
              <span className="shrink-0 font-display text-xs font-bold tabular-nums text-text-body">
                {displayValue}
              </span>
            )}
          </div>
        )}
        <div
          role="progressbar"
          aria-label={ariaLabel}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={clamped}
          className={cn(
            'w-full overflow-hidden rounded-full bg-row',
            size === 'sm' ? 'h-1.5' : 'h-2.5',
          )}
        >
          <div
            className={cn(
              'h-full rounded-full transition-[width] motion-reduce:transition-none',
              trackFill[tone],
            )}
            style={{ width: `${clamped}%` }}
          />
        </div>
      </div>
    )
  },
)
DsProgressBar.displayName = 'DsProgressBar'

export interface AttributeBarProps {
  label: React.ReactNode
  /** 0–100. */
  value: number
  /** Número exibido à direita; default: o próprio valor. */
  displayValue?: React.ReactNode
  tone?: BarTone
  className?: string
}

export const AttributeBar = React.forwardRef<HTMLDivElement, AttributeBarProps>(
  ({ label, value, displayValue, tone = 'brand', className }, ref) => (
    <div ref={ref} className={cn('flex items-center gap-2', className)}>
      <span className="w-24 shrink-0 truncate font-display text-xs font-semibold uppercase tracking-wide text-text-secondary">
        {label}
      </span>
      <div
        role="meter"
        aria-label={typeof label === 'string' ? label : 'Atributo'}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={clampPercent(value)}
        className="h-1.5 flex-1 overflow-hidden rounded-full bg-row"
      >
        <div
          className={cn('h-full rounded-full', trackFill[tone])}
          style={{ width: `${clampPercent(value)}%` }}
        />
      </div>
      <span className="w-9 shrink-0 text-right font-display text-xs font-bold tabular-nums text-text-body">
        {displayValue ?? value}
      </span>
    </div>
  ),
)
AttributeBar.displayName = 'AttributeBar'
