/* APEX-REDESIGN-00C (Etapa C, bloco C4) — EmptyState
 *
 * Estado vazio APRESENTACIONAL: a página passa título, descrição e ação
 * prontos; nada é detectado ou buscado aqui. Usável sozinho ou dentro de
 * DsDataTable (prop emptyState). Ícone decorativo (Lucide), texto truncado
 * a uma largura máxima para não estourar em 360px.
 */
import * as React from 'react'
import { Inbox } from 'lucide-react'
import { cn } from '@/lib/utils'
import { DsCard } from './DsCard'

export interface EmptyStateProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'title'> {
  title: React.ReactNode
  description?: React.ReactNode
  /** Ícone decorativo (Lucide); default: Inbox. */
  icon?: React.ComponentType<{ className?: string }>
  /** Ação da página (DsButton, Link…). Fica FORA da lógica do componente. */
  action?: React.ReactNode
  /** 'card' envolve num DsCard; 'bare' renderiza sem caixa (para dentro de cards). */
  surface?: 'card' | 'bare'
}

export const EmptyState = React.forwardRef<HTMLDivElement, EmptyStateProps>(
  (
    { title, description, icon: Icon = Inbox, action, surface = 'card', className, ...props },
    ref,
  ) => {
    const content = (
      <div
        className={cn(
          'flex flex-col items-center justify-center gap-2 px-4 py-10 text-center sm:py-12',
        )}
      >
        {Icon && (
          <span className="mb-1 flex h-12 w-12 items-center justify-center rounded-full bg-row">
            <Icon aria-hidden="true" className="h-5 w-5 text-text-secondary" />
          </span>
        )}
        <p className="font-display text-base font-bold uppercase tracking-wide text-text-body">
          {title}
        </p>
        {description != null && (
          <p className="max-w-sm text-sm text-text-secondary">{description}</p>
        )}
        {action != null && <div className="mt-3">{action}</div>}
      </div>
    )

    if (surface === 'bare') {
      return (
        <div ref={ref} className={cn('w-full', className)} {...props}>
          {content}
        </div>
      )
    }

    return (
      <DsCard ref={ref} className={cn('w-full', className)} {...props}>
        {content}
      </DsCard>
    )
  },
)
EmptyState.displayName = 'EmptyState'
