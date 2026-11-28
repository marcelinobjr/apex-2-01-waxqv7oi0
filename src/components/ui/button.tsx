/* Button Component primitives - A component that displays a button - from shadcn/ui (exposes Button, buttonVariants)
 *
 * LEVA 1 (APEX 2.01): variantes pintadas SÓ por token do DS (src/main.css).
 * Nenhuma família Tailwind crua (emerald/rose/amber/slate/zinc) aqui.
 * Variantes antigas mantidas intactas para não quebrar quem já usa.
 */
import * as React from 'react'
import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'

import { cn } from '@/lib/utils'

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium ring-offset-background transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        // marca (ciano) — texto escuro por contraste (10,42:1)
        default: 'bg-primary text-primary-foreground hover:bg-primary/90',
        // perigo como AÇÃO (fundo vermelho, texto escuro 4,72:1)
        destructive: 'bg-destructive text-destructive-foreground hover:bg-destructive/90',
        // perigo como TEXTO — nunca fundo vermelho com texto branco
        danger:
          'border border-destructive/60 bg-destructive/10 text-danger-text hover:bg-destructive/20 hover:text-danger-text',
        outline:
          'border border-border-strong bg-transparent text-foreground hover:bg-accent hover:text-accent-foreground',
        secondary: 'bg-secondary text-secondary-foreground hover:bg-secondary/80',
        ghost: 'text-foreground hover:bg-accent hover:text-accent-foreground',
        link: 'text-primary underline-offset-4 hover:underline',
        // semânticas do DS
        success: 'bg-success text-primary-foreground hover:bg-success/90',
        gold: 'bg-gold text-primary-foreground hover:bg-gold/90',
        info: 'bg-info text-primary-foreground hover:bg-info/90',
        special: 'bg-special text-primary-foreground hover:bg-special/90',
      },
      size: {
        default: 'h-10 px-4 py-2',
        sm: 'h-9 rounded-md px-3',
        lg: 'h-11 rounded-md px-8',
        icon: 'h-10 w-10',
        // alvos de toque do celular (390px): mínimo 44px
        touch: 'h-11 px-4 py-2 text-base',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
)

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button'
    return (
      <Comp className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props} />
    )
  },
)
Button.displayName = 'Button'

export { Button, buttonVariants }
