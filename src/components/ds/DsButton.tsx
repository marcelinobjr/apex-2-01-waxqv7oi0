/* APEX-REDESIGN-00C (Etapa C) — DsButton / DsIconButton
 *
 * Botões do Design System, montados SOBRE o Button shadcn (não substitui —
 * adoção progressiva). Contrato da Etapa B preservado:
 *   alturas de controle 28px (sm) | 36px (md) | 44px (lg, alvo de toque);
 *   variantes: primary, secondary, tertiary (ghost), outline, destructive,
 *   success e link — todas por token/alias, sem hex cru.
 * `loading` desabilita o botão, mostra spinner e anuncia "carregando" a
 * leitores de tela; `disabled` real via prop nativa.
 */
import * as React from 'react'
import { Loader2 } from 'lucide-react'
import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

const dsButtonVariants = cva(
  'inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded-md font-display font-semibold uppercase tracking-wide transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        primary: 'bg-brand text-primary-foreground hover:bg-brand/90',
        secondary: 'border border-border-strong bg-surface text-text-body hover:bg-row',
        tertiary: 'text-text-secondary hover:bg-row hover:text-text-body',
        outline: 'border border-border-strong bg-transparent text-brand hover:bg-brand/10',
        destructive: 'bg-destructive text-destructive-foreground hover:bg-destructive/90',
        success: 'bg-success text-primary-foreground hover:bg-success/90',
        link: 'text-brand underline-offset-4 hover:underline',
      },
      size: {
        sm: 'h-7 gap-1.5 px-2.5 text-xs [&_svg]:size-3.5',
        md: 'h-9 px-4 text-sm [&_svg]:size-4',
        lg: 'h-11 px-5 text-sm [&_svg]:size-4',
        'icon-sm': 'h-7 w-7 [&_svg]:size-3.5',
        icon: 'h-9 w-9 [&_svg]:size-4',
        'icon-lg': 'h-11 w-11 [&_svg]:size-4',
      },
    },
    defaultVariants: { variant: 'primary', size: 'md' },
  },
)

export interface DsButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof dsButtonVariants> {
  asChild?: boolean
  /** Mostra spinner, desabilita e anuncia estado a leitores de tela. */
  loading?: boolean
}

export const DsButton = React.forwardRef<HTMLButtonElement, DsButtonProps>(
  (
    { className, variant, size, asChild = false, loading = false, disabled, children, ...props },
    ref,
  ) => {
    const Comp = asChild ? Slot : 'button'
    return (
      <Comp
        ref={ref}
        data-loading={loading || undefined}
        aria-busy={loading || undefined}
        disabled={disabled || loading}
        aria-disabled={disabled || loading || undefined}
        className={cn(dsButtonVariants({ variant, size }), className)}
        {...props}
      >
        {loading && (
          <Loader2 aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
        )}
        {children}
      </Comp>
    )
  },
)
DsButton.displayName = 'DsButton'

export interface DsIconButtonProps extends Omit<DsButtonProps, 'children' | 'asChild'> {
  /** Rótulo acessível OBRIGATÓRIO (botão só com ícone). */
  'aria-label': string
}

export const DsIconButton = React.forwardRef<HTMLButtonElement, DsIconButtonProps>(
  ({ className, variant = 'tertiary', size = 'icon', ...props }, ref) => (
    <DsButton
      ref={ref}
      variant={variant}
      size={size}
      className={cn('px-0', className)}
      {...props}
    />
  ),
)
DsIconButton.displayName = 'DsIconButton'
