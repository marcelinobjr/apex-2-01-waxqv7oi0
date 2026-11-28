/* APEX-REDESIGN-00C (Etapa C) — StatusBadge
 *
 * Badge de estado semântico montado sobre o Badge shadcn (não substitui).
 * Mapeia um `status` conceitual para a variante certa — as páginas passam o
 * rótulo pronto; o componente NÃO interpreta regra de negócio.
 */
import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'

const statusBadgeVariants = cva('', {
  variants: {
    status: {
      // verde — ok, ativo, confirmado
      success: '',
      // vermelho — erro, reprovado, cancelado
      danger: '',
      // ouro — atenção, pendente, em análise
      warning: '',
      // ciano — em andamento, informativo
      info: '',
      // roxo — especial/beta
      special: '',
      // cinza — inativo, rascunho, encerrado
      neutral: '',
    },
  },
  defaultVariants: { status: 'neutral' },
})

const statusToBadgeVariant = {
  success: 'success',
  danger: 'danger',
  warning: 'gold',
  info: 'info',
  special: 'special',
  neutral: 'outline',
} as const

export type StatusBadgeStatus = keyof typeof statusToBadgeVariant

export interface StatusBadgeProps
  extends
    Omit<React.HTMLAttributes<HTMLDivElement>, 'children'>,
    VariantProps<typeof statusBadgeVariants> {
  /* (Badge shadcn não encaminha ref — wrapper não a usa) */
  /** Rótulo pronto do estado (a página traduz/formata). */
  children: React.ReactNode
  /** Ponto colorido antes do rótulo (default: ligado). */
  dot?: boolean
}

export const StatusBadge = React.forwardRef<HTMLDivElement, StatusBadgeProps>(
  ({ status = 'neutral', children, dot = true, className, ...props }, _ref) => (
    <Badge
      variant={statusToBadgeVariant[status ?? 'neutral']}
      className={cn('px-2 py-0.5', statusBadgeVariants({ status }), className)}
      {...props}
    >
      {dot && (
        <span
          aria-hidden="true"
          className={cn(
            'h-1.5 w-1.5 rounded-full',
            status === 'success' && 'bg-success',
            status === 'danger' && 'bg-destructive',
            status === 'warning' && 'bg-gold',
            status === 'info' && 'bg-info',
            status === 'special' && 'bg-special',
            status === 'neutral' && 'bg-border-strong',
          )}
        />
      )}
      {children}
    </Badge>
  ),
)
StatusBadge.displayName = 'StatusBadge'
