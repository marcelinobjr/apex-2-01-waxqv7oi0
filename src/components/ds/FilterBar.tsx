/* APEX-REDESIGN-00C (Etapa C) — FilterBar
 *
 * Barra de filtros apresentacional: chips controlados + slots para campos
 * (busca, selects). NÃO filtra nada — devolve o id do chip acionado.
 * Mobile: os chips rolam horizontalmente (sem quebrar a página).
 */
import * as React from 'react'
import { cn } from '@/lib/utils'

export interface FilterChip {
  id: string
  label: React.ReactNode
  /** Contagem opcional exibida após o rótulo. */
  count?: number
  disabled?: boolean
}

export interface FilterBarProps extends React.HTMLAttributes<HTMLDivElement> {
  chips?: FilterChip[]
  /** id do chip ativo (single-select) — undefined = nenhum. */
  activeChipId?: string
  onChipSelect?: (id: string) => void
  /** "Todos" tem valor especial só se a página passar um chip com esse papel. */
  children?: React.ReactNode
  /** Rótulo acessível do grupo de chips. */
  ariaLabel?: string
}

export const FilterBar = React.forwardRef<HTMLDivElement, FilterBarProps>(
  (
    {
      chips = [],
      activeChipId,
      onChipSelect,
      children,
      ariaLabel = 'Filtros',
      className,
      ...props
    },
    ref,
  ) => (
    <div
      ref={ref}
      role="group"
      aria-label={ariaLabel}
      className={cn(
        'flex flex-wrap items-center gap-3 rounded-md border border-border bg-surface/80 p-2.5',
        className,
      )}
      {...props}
    >
      {chips.length > 0 && (
        <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto py-0.5">
          {chips.map((chip) => {
            const active = chip.id === activeChipId
            return (
              <button
                key={chip.id}
                type="button"
                disabled={chip.disabled}
                aria-pressed={active}
                onClick={() => !chip.disabled && onChipSelect?.(chip.id)}
                className={cn(
                  'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1 font-display text-xs font-semibold uppercase tracking-wide transition-colors',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
                  'disabled:pointer-events-none disabled:opacity-50',
                  active
                    ? 'border-brand bg-brand text-primary-foreground'
                    : 'border-border text-text-secondary hover:border-border-strong hover:text-text-body',
                )}
              >
                {chip.label}
                {typeof chip.count === 'number' && (
                  <span
                    className={cn(
                      'tabular-nums',
                      active ? 'text-primary-foreground/90' : 'text-text-secondary',
                    )}
                  >
                    {chip.count}
                  </span>
                )}
              </button>
            )
          })}
        </div>
      )}
      {children != null && <div className="flex shrink-0 items-center gap-2">{children}</div>}
    </div>
  ),
)
FilterBar.displayName = 'FilterBar'
