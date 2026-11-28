/* APEX-REDESIGN-00C (Etapa C, bloco C4) — LoadingState
 *
 * Estado de carregamento APRESENTACIONAL sobre DsSpinner + DsSkeleton
 * (nada é carregado aqui — a página decide quando mostrar). Duas formas:
 *  - variant='inline' (default): spinner + rótulo em linha (blocos, seções).
 *  - variant='skeleton': presets de skeleton (text|metric|table) como
 *    placeholders de página — a página escolhe o preset pela área.
 * Acessibilidade: role="status" anunciando "Carregando…" a leitores de tela
 * (aria-live="polite"); ícone/skeletons decorativos ficam aria-hidden.
 */
import * as React from 'react'
import { cn } from '@/lib/utils'
import { DsSpinner, DsSkeletonText, DsSkeletonMetric, DsSkeletonTableRows } from './DsSkeleton'

export type LoadingVariant = 'inline' | 'skeleton'
export type SkeletonPreset = 'text' | 'metric' | 'table'

export interface LoadingStateProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: LoadingVariant
  /** Rótulo visível/acessível do carregamento (default: "Carregando…"). */
  label?: React.ReactNode
  /** Preset de skeleton quando variant='skeleton'. */
  preset?: SkeletonPreset
  /** Linhas/itens do preset (passado direto ao skeleton escolhido). */
  lines?: number
  /** Centraliza o conteúdo no bloco pai (default: true no inline). */
  centered?: boolean
}

const DEFAULT_LABEL = 'Carregando…'

export const LoadingState = React.forwardRef<HTMLDivElement, LoadingStateProps>(
  (
    {
      variant = 'inline',
      label = DEFAULT_LABEL,
      preset = 'text',
      lines,
      centered = true,
      className,
      ...props
    },
    ref,
  ) => {
    if (variant === 'skeleton') {
      return (
        <div
          ref={ref}
          role="status"
          aria-live="polite"
          aria-label={typeof label === 'string' ? label : DEFAULT_LABEL}
          className={cn('w-full', className)}
          {...props}
        >
          {preset === 'text' && <DsSkeletonText lines={lines ?? 3} />}
          {preset === 'metric' && <DsSkeletonMetric />}
          {preset === 'table' && <DsSkeletonTableRows rows={lines ?? 5} />}
          <span className="sr-only">{typeof label === 'string' ? label : DEFAULT_LABEL}</span>
        </div>
      )
    }

    return (
      <div
        ref={ref}
        role="status"
        aria-live="polite"
        className={cn(
          'flex w-full items-center justify-center gap-2.5 py-8',
          centered && 'flex-col',
          className,
        )}
        {...props}
      >
        <DsSpinner label={typeof label === 'string' ? label : undefined} />
        <span className="font-display text-sm font-semibold uppercase tracking-[0.12em] text-text-secondary">
          {label}
        </span>
      </div>
    )
  },
)
LoadingState.displayName = 'LoadingState'
