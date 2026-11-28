/* APEX-REDESIGN-00C (Etapa C) — DsCard
 *
 * Cartão base do Design System, montado sobre o Card shadcn (não substitui).
 * Superfícies por token: surface (padrão) ou surface-raised (elevado).
 * O conteúdo é sempre filho do consumidor — o card não calcula nada.
 */
import * as React from 'react'
import { cn } from '@/lib/utils'

export interface DsCardProps extends React.HTMLAttributes<HTMLDivElement> {
  /** 'surface' (padrão) ou 'raised' (superfície elevada). */
  elevation?: 'surface' | 'raised'
  /** Destaque opcional na borda superior (cor da marca). */
  accentTop?: boolean
  /** Conteúdo interativo clicável fica FORA (página coloca botão/link dentro). */
  interactive?: boolean
}

export const DsCard = React.forwardRef<HTMLDivElement, DsCardProps>(
  ({ elevation = 'surface', accentTop = false, interactive = false, className, ...props }, ref) => (
    <div
      ref={ref}
      className={cn(
        'rounded-lg border border-border text-text-body',
        elevation === 'surface' ? 'bg-surface' : 'bg-surface-raised',
        accentTop && 'border-t-2 border-t-brand',
        interactive && 'transition-colors hover:border-border-strong',
        className,
      )}
      {...props}
    />
  ),
)
DsCard.displayName = 'DsCard'

export interface DsCardHeaderProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'title'> {
  title: React.ReactNode
  description?: React.ReactNode
  /** Slot à direita do título (badge, ações). */
  actions?: React.ReactNode
}

export const DsCardHeader = React.forwardRef<HTMLDivElement, DsCardHeaderProps>(
  ({ title, description, actions, className, ...props }, ref) => (
    <div
      ref={ref}
      className={cn(
        'flex items-start justify-between gap-3 border-b border-border/60 px-4 py-3',
        className,
      )}
      {...props}
    >
      <div className="min-w-0">
        <h3 className="font-display text-sm font-bold uppercase tracking-wide text-text-body">
          {title}
        </h3>
        {description != null && <p className="mt-0.5 text-xs text-text-secondary">{description}</p>}
      </div>
      {actions != null && <div className="flex shrink-0 items-center gap-1.5">{actions}</div>}
    </div>
  ),
)
DsCardHeader.displayName = 'DsCardHeader'

export const DsCardBody = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div ref={ref} className={cn('px-4 py-3', className)} {...props} />
  ),
)
DsCardBody.displayName = 'DsCardBody'

export const DsCardFooter = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div ref={ref} className={cn('border-t border-border/60 px-4 py-3', className)} {...props} />
  ),
)
DsCardFooter.displayName = 'DsCardFooter'
