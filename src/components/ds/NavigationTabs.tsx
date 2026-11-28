/* APEX-REDESIGN-00C (Etapa C) — NavigationTabs
 *
 * Abas de navegação dentro de uma página. APRESENTACIONAL: recebe a lista de
 * abas e a aba ativa via props; dispara `onValueChange`. NÃO usa useLocation
 * nem reescreve a URL — a página decide (Link, router ou estado local).
 * Papel ARIA correto (tablist/tab) + navegação por setas (WAI-ARIA).
 */
import * as React from 'react'
import { cn } from '@/lib/utils'

export interface NavigationTabItem {
  value: string
  label: React.ReactNode
  /** Conteúdo opcional ao lado do rótulo (badge de contagem). */
  badge?: React.ReactNode
  disabled?: boolean
}

export interface NavigationTabsProps {
  items: NavigationTabItem[]
  value: string
  onValueChange: (value: string) => void
  /** Variação visual: underline (padrão) ou pílula. */
  variant?: 'underline' | 'pill'
  'aria-label'?: string
  className?: string
}

export const NavigationTabs = React.forwardRef<HTMLDivElement, NavigationTabsProps>(
  (
    {
      items,
      value,
      onValueChange,
      variant = 'underline',
      className,
      'aria-label': ariaLabel = 'Seções da página',
    },
    ref,
  ) => {
    const listRef = React.useRef<HTMLDivElement>(null)

    // Navegação por setas: foco move, seleção acompanha (padrão WAI-ARIA tabs).
    const handleKeyDown = (event: React.KeyboardEvent) => {
      const enabled = items.filter((item) => !item.disabled)
      const currentIndex = enabled.findIndex((item) => item.value === value)
      if (currentIndex === -1) return
      let nextIndex: number | null = null
      if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % enabled.length
      if (event.key === 'ArrowLeft')
        nextIndex = (currentIndex - 1 + enabled.length) % enabled.length
      if (event.key === 'Home') nextIndex = 0
      if (event.key === 'End') nextIndex = enabled.length - 1
      if (nextIndex === null) return
      event.preventDefault()
      const nextValue = enabled[nextIndex].value
      onValueChange(nextValue)
      const buttons = listRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')
      buttons?.[items.findIndex((item) => item.value === nextValue)]?.focus()
    }

    const base =
      variant === 'underline'
        ? 'rounded-none border-transparent px-3 pb-2.5 pt-2 text-text-secondary hover:text-text-body data-[active=true]:border-brand data-[active=true]:text-brand'
        : 'rounded-full px-3 py-1.5 text-text-secondary hover:bg-row data-[active=true]:bg-brand data-[active=true]:text-primary-foreground'

    return (
      <div
        ref={ref}
        role="tablist"
        aria-label={ariaLabel}
        onKeyDown={handleKeyDown}
        className={cn('w-full overflow-x-auto', className)}
      >
        <div className="flex min-w-max items-center gap-1 border-b border-border">
          {items.map((item) => {
            const active = item.value === value
            return (
              <button
                key={item.value}
                type="button"
                role="tab"
                aria-selected={active}
                aria-controls={`ds-tab-panel-${item.value}`}
                tabIndex={active ? 0 : -1}
                disabled={item.disabled}
                data-active={active}
                onClick={() => !item.disabled && onValueChange(item.value)}
                className={cn(
                  'inline-flex items-center gap-1.5 whitespace-nowrap border-b-2 font-display text-sm font-semibold uppercase tracking-wide transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50',
                  base,
                )}
              >
                {item.label}
                {item.badge != null && item.badge}
              </button>
            )
          })}
        </div>
      </div>
    )
  },
)
NavigationTabs.displayName = 'NavigationTabs'
