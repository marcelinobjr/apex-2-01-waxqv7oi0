/* APEX-REDESIGN-00C (Etapa C) — ContextSidebar
 *
 * Barra de contexto apresentacional: recebe seções/itens prontos via props.
 * SEM consultas próprias ao PocketBase, SEM serviços de negócio, SEM rotas —
 * a página mapeia os dados e trata seleção. Opcionalmente renderiza como
 * drawer embutido (usar < 1024px) ou fixa (>= 1024px), via prop `mode`
 * (o default 'static' não esconde nada: quem controla o breakpoint é a página).
 */
import * as React from 'react'
import { cn } from '@/lib/utils'

export interface ContextSidebarItem {
  id: string
  label: React.ReactNode
  /** Conteúdo secundário curto (contagem, valor). */
  meta?: React.ReactNode
  disabled?: boolean
}

export interface ContextSidebarSection {
  id: string
  title?: React.ReactNode
  items: ContextSidebarItem[]
}

export interface ContextSidebarProps {
  sections: ContextSidebarSection[]
  /** id do item ativo (controlado). */
  activeId?: string
  onSelect?: (id: string) => void
  /** 'static' renderiza sempre; 'drawer' embrulha num painel rolável com rótulo. */
  mode?: 'static' | 'drawer'
  /** Rótulo acessível quando mode='drawer'. */
  drawerLabel?: React.ReactNode
  className?: string
}

export const ContextSidebar = React.forwardRef<HTMLElement, ContextSidebarProps>(
  ({ sections, activeId, onSelect, mode = 'static', drawerLabel, className }, ref) => {
    const list = (
      <nav
        ref={ref}
        aria-label={typeof drawerLabel === 'string' ? drawerLabel : 'Contexto'}
        className={cn('flex flex-col gap-5', className)}
      >
        {sections.map((section) => (
          <div key={section.id}>
            {section.title != null && (
              <p className="mb-1.5 px-2 font-display text-[11px] font-semibold uppercase tracking-[0.16em] text-text-secondary">
                {section.title}
              </p>
            )}
            <ul className="flex flex-col gap-0.5">
              {section.items.map((item) => {
                const active = item.id === activeId
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      disabled={item.disabled}
                      aria-current={active ? 'true' : undefined}
                      onClick={() => !item.disabled && onSelect?.(item.id)}
                      data-active={active}
                      className={cn(
                        'flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors',
                        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
                        'disabled:pointer-events-none disabled:opacity-50',
                        active
                          ? 'bg-brand/15 font-semibold text-brand'
                          : 'text-text-secondary hover:bg-row hover:text-text-body',
                      )}
                    >
                      <span className="min-w-0 truncate">{item.label}</span>
                      {item.meta != null && (
                        <span className="shrink-0 font-display text-xs font-semibold tabular-nums text-text-secondary">
                          {item.meta}
                        </span>
                      )}
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>
        ))}
      </nav>
    )

    if (mode === 'static') return list

    return (
      <div className="rounded-lg border border-border bg-surface p-3">
        {drawerLabel != null && (
          <p className="mb-3 font-display text-xs font-bold uppercase tracking-[0.16em] text-text-body">
            {drawerLabel}
          </p>
        )}
        {list}
      </div>
    )
  },
)
ContextSidebar.displayName = 'ContextSidebar'
