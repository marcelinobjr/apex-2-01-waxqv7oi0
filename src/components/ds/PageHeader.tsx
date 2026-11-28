/* APEX-REDESIGN-00C (Etapa C) — PageHeader
 *
 * Cabeçalho de página do Design System. APRESENTACIONAL: recebe dados prontos
 * via props, não consulta PocketBase nem serviços. Usa os tokens/aliases da
 * Etapa B (surface, text-secondary, brand) — nunca hex cru.
 * Contrato preservado com o padrão visual .page-header do main.css
 * (borda esquerda na cor da marca), mas sem acoplar páginas existentes.
 */
import * as React from 'react'
import { cn } from '@/lib/utils'

export interface PageHeaderProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'title'> {
  /** Título principal (h1). Obrigatório e sempre visível. */
  title: React.ReactNode
  /** Texto de apoio abaixo do título (opcional). */
  description?: React.ReactNode
  /** Rótulo curto acima do título (eyebrow/kicker). */
  eyebrow?: React.ReactNode
  /** Conteúdo à direita (ações, badges, filtros). */
  actions?: React.ReactNode
  /** Renderiza como outra tag de título se a hierarquia da página pedir. */
  titleAs?: 'h1' | 'h2' | 'h3'
}

const titleSizes: Record<NonNullable<PageHeaderProps['titleAs']>, string> = {
  h1: 'text-3xl md:text-4xl',
  h2: 'text-2xl md:text-3xl',
  h3: 'text-xl md:text-2xl',
}

export const PageHeader = React.forwardRef<HTMLDivElement, PageHeaderProps>(
  (
    { title, description, eyebrow, actions, titleAs: TitleTag = 'h1', className, ...props },
    ref,
  ) => (
    <div ref={ref} className={cn('border-l-2 border-brand pl-4 md:pl-5', className)} {...props}>
      {eyebrow != null && (
        <p className="font-display text-xs font-semibold uppercase tracking-[0.18em] text-text-secondary">
          {eyebrow}
        </p>
      )}
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <TitleTag
            className={cn(
              'font-display font-bold uppercase leading-tight tracking-wide text-text-body',
              titleSizes[TitleTag],
            )}
          >
            {title}
          </TitleTag>
          {description != null && (
            <p className="mt-1 max-w-2xl text-sm text-text-secondary">{description}</p>
          )}
        </div>
        {actions != null && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
      </div>
    </div>
  ),
)
PageHeader.displayName = 'PageHeader'
