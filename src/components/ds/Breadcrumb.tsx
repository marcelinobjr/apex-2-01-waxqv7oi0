/* APEX-REDESIGN-00C (Etapa C) — Breadcrumb
 *
 * Trilha de navegação apresentacional. `items` é dado externo (rotas já
 * resolvidas pela página); o último item é o local atual (não é link).
 * O item intermediário pode ser um href real ou um onClick — quem decide
 * é a página; o componente nunca roteia sozinho.
 */
import * as React from 'react'
import { ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'

export interface BreadcrumbItem {
  label: React.ReactNode
  /** href de link real; ausente = item não navegável (texto). */
  href?: string
  /** Alternativa a href (ex.: navegação programática). Ignorado se href vier. */
  onClick?: () => void
}

export interface BreadcrumbProps extends React.HTMLAttributes<HTMLElement> {
  items: BreadcrumbItem[]
  /** Rótulo para leitores de tela descrevendo a trilha. */
  ariaLabel?: string
}

export const Breadcrumb = React.forwardRef<HTMLElement, BreadcrumbProps>(
  ({ items, ariaLabel = 'Trilha de navegação', className, ...props }, ref) => (
    <nav ref={ref} aria-label={ariaLabel} className={className} {...props}>
      <ol className="flex flex-wrap items-center gap-1 text-xs">
        {items.map((item, index) => {
          const isLast = index === items.length - 1
          return (
            <li key={index} className="flex min-w-0 items-center gap-1">
              {index > 0 && (
                <ChevronRight aria-hidden="true" className="h-3 w-3 shrink-0 text-text-secondary" />
              )}
              {isLast ? (
                <span
                  aria-current="page"
                  className="truncate font-display font-semibold uppercase tracking-wide text-text-body"
                >
                  {item.label}
                </span>
              ) : item.href ? (
                <a
                  href={item.href}
                  className="truncate text-text-secondary underline-offset-4 hover:text-brand hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                >
                  {item.label}
                </a>
              ) : item.onClick ? (
                <button
                  type="button"
                  onClick={item.onClick}
                  className="truncate text-text-secondary underline-offset-4 hover:text-brand hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                >
                  {item.label}
                </button>
              ) : (
                <span className="truncate text-text-secondary">{item.label}</span>
              )}
            </li>
          )
        })}
      </ol>
    </nav>
  ),
)
Breadcrumb.displayName = 'Breadcrumb'
