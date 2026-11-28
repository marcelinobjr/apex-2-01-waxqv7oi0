/* APEX-REDESIGN-00C (Etapa C) — DsFormField
 *
 * Invólucro de campo de formulário: label visível obrigatória, ligação
 * htmlFor/id, texto de ajuda e mensagem de erro acessível (aria-describedby,
 * aria-invalid). Apresentacional — a validação fica com a página.
 * Complementa o shadcn Form: pode envolver qualquer controle nativo ou
 * componente Radix (o consumidor passa o id do controle).
 */
import * as React from 'react'
import { cn } from '@/lib/utils'

export interface DsFormFieldProps extends React.HTMLAttributes<HTMLDivElement> {
  /** id do controle que o label descreve (obrigatório — acessibilidade). */
  htmlFor: string
  label: React.ReactNode
  hideLabel?: boolean
  /** Texto de ajuda exibido sob o controle. */
  hint?: React.ReactNode
  /** Mensagem de erro; quando presente, o campo é marcado inválido. */
  error?: React.ReactNode
  /** Marca visual de campo obrigatório. */
  required?: boolean
  children: React.ReactNode
}

export const DsFormField = React.forwardRef<HTMLDivElement, DsFormFieldProps>(
  (
    { htmlFor, label, hideLabel = false, hint, error, required, children, className, ...props },
    ref,
  ) => {
    const hintId = hint != null ? `${htmlFor}-hint` : undefined
    const errorId = error != null ? `${htmlFor}-error` : undefined
    const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined

    return (
      <div ref={ref} className={cn('flex flex-col gap-1.5', className)} {...props}>
        <label
          htmlFor={htmlFor}
          className={cn(
            'font-display text-xs font-semibold uppercase tracking-[0.12em] text-text-secondary',
            hideLabel && 'sr-only',
          )}
        >
          {label}
          {required && (
            <span aria-hidden="true" className="ml-1 text-destructive">
              *
            </span>
          )}
        </label>
        {React.isValidElement(children)
          ? React.cloneElement(
              children as React.ReactElement<{
                id?: string
                'aria-describedby'?: string
                'aria-invalid'?: boolean
              }>,
              {
                id: (children.props as { id?: string }).id ?? htmlFor,
                'aria-describedby': describedBy,
                'aria-invalid': error != null || undefined,
              },
            )
          : children}
        {hint != null && (
          <p id={hintId} className="text-xs text-text-secondary">
            {hint}
          </p>
        )}
        {error != null && (
          <p id={errorId} role="alert" className="text-xs font-medium text-danger-text">
            {error}
          </p>
        )}
      </div>
    )
  },
)
DsFormField.displayName = 'DsFormField'
