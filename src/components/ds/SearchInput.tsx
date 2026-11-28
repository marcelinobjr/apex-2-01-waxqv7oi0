/* APEX-REDESIGN-00C (Etapa C) — SearchInput
 *
 * Campo de busca com ícone e botão de limpar. APRESENTACIONAL: valor e
 * onChange vêm da página. Label externo é responsabilidade da página
 * (aria-label embutido cobre o caso de toolbar compacta).
 */
import * as React from 'react'
import { Search, X } from 'lucide-react'
import { cn } from '@/lib/utils'

export interface SearchInputProps extends Omit<
  React.InputHTMLAttributes<HTMLInputElement>,
  'type'
> {
  /** Rótulo acessível quando o campo não tem <label> externo. */
  'aria-label': string
  value: string
  onValueChange: (value: string) => void
  /** Rótulo do botão de limpar (default: "Limpar busca"). */
  clearLabel?: string
}

export const SearchInput = React.forwardRef<HTMLInputElement, SearchInputProps>(
  (
    {
      'aria-label': ariaLabel,
      value,
      onValueChange,
      clearLabel = 'Limpar busca',
      className,
      ...props
    },
    ref,
  ) => {
    const inputRef = React.useRef<HTMLInputElement>(null)
    React.useImperativeHandle(ref, () => inputRef.current as HTMLInputElement)
    const canClear = value.length > 0

    return (
      <div className={cn('relative w-full min-w-0', className)}>
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-secondary"
        />
        <input
          ref={inputRef}
          type="search"
          role="searchbox"
          aria-label={ariaLabel}
          value={value}
          onChange={(event) => onValueChange(event.target.value)}
          className={cn(
            'h-9 w-full rounded-md border border-input bg-background pl-9 pr-9 text-sm text-text-body placeholder:text-text-secondary/70',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
            'aria-invalid:border-destructive',
          )}
          {...props}
        />
        {canClear && (
          <button
            type="button"
            aria-label={clearLabel}
            onClick={() => {
              onValueChange('')
              inputRef.current?.focus()
            }}
            className="absolute right-2 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-full text-text-secondary hover:bg-row hover:text-text-body focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X aria-hidden="true" className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    )
  },
)
SearchInput.displayName = 'SearchInput'
