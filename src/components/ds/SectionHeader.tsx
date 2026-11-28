/* APEX-REDESIGN-00C (Etapa C) — SectionHeader
 *
 * Título de seção dentro de uma página (mais leve que PageHeader).
 * Apresentacional: só recebe props. Rótulo opcional à direita
 * (contagem, estado) e slot de ação.
 */
import * as React from 'react'
import { cn } from '@/lib/utils'

export interface SectionHeaderProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'title'> {
  title: React.ReactNode
  description?: React.ReactNode
  /** Rótulo à direita do título (ex.: contagem "12 itens"). */
  meta?: React.ReactNode
  /** Ações da seção (botões, filtros compactos). */
  actions?: React.ReactNode
  headingAs?: 'h2' | 'h3' | 'h4'
}

export const SectionHeader = React.forwardRef<HTMLDivElement, SectionHeaderProps>(
  ({ title, description, meta, actions, headingAs: Tag = 'h3', className, ...props }, ref) => (
    <div
      ref={ref}
      className={cn('mb-4 flex items-start justify-between gap-4', className)}
      {...props}
    >
      <div className="min-w-0">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <Tag className="font-display text-lg font-bold uppercase tracking-wide text-text-body">
            {title}
          </Tag>
          {meta != null && (
            <span className="font-display text-xs font-semibold uppercase tracking-[0.14em] text-text-secondary">
              {meta}
            </span>
          )}
        </div>
        {description != null && (
          <p className="mt-0.5 max-w-xl text-sm text-text-secondary">{description}</p>
        )}
      </div>
      {actions != null && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  ),
)
SectionHeader.displayName = 'SectionHeader'
