/* Badge Component primitives - A component that displays a badge - from shadcn/ui (exposes Badge, badgeVariants)
 *
 * LEVA 1 (APEX 2.01): cada variante é um papel do DS, não uma cor solta.
 *   default     = marca (ciano)         secondary = superfície de linha
 *   gold        = ouro (destaque/plano) success   = verde (ativo, ok)
 *   danger      = perigo como TEXTO     destructive = perigo como AÇÃO
 *   info        = informação            special  = beta/fundador/especial
 */
import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'

import { cn } from '@/lib/utils'

const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2',
  {
    variants: {
      variant: {
        default: 'border-transparent bg-primary text-primary-foreground hover:bg-primary/80',
        secondary:
          'border-transparent bg-secondary text-secondary-foreground hover:bg-secondary/80',
        destructive:
          'border-transparent bg-destructive text-destructive-foreground hover:bg-destructive/80',
        outline: 'border-border-strong text-foreground',
        // semânticas do DS — fundo /20 + texto na cor (contraste do texto, não do fundo)
        gold: 'border-gold/40 bg-gold/20 text-gold',
        success: 'border-success/40 bg-success/20 text-success',
        danger: 'border-destructive/40 bg-destructive/20 text-danger-text',
        info: 'border-info/40 bg-info/20 text-info',
        special: 'border-special/40 bg-special/20 text-special',
        brand: 'border-primary/40 bg-primary/20 text-primary',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
)

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>, VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return <div className={cn(badgeVariants({ variant }), className)} {...props} />
}

export { Badge, badgeVariants }
