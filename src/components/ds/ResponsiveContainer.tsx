/* APEX-REDESIGN-00C (Etapa C) — ResponsiveContainer
 *
 * Contêiner de página com largura máxima e respiros por breakpoint. Os cinco
 * viewports de teste (1920/1440/768/390/360) NÃO viram dimensões fixas: o
 * componente responde por media queries, como o resto do app.
 * `width` controla a largura máxima: full (sem limite) | wide (72rem) |
 * default (64rem) | narrow (48rem) | prose (42rem, leitura).
 */
import * as React from 'react'
import { cn } from '@/lib/utils'

export interface ResponsiveContainerProps extends React.HTMLAttributes<HTMLDivElement> {
  width?: 'full' | 'wide' | 'default' | 'narrow' | 'prose'
  /** Remove o respiro horizontal (quando a página já controla o padding). */
  disableGutters?: boolean
}

const widths: Record<NonNullable<ResponsiveContainerProps['width']>, string> = {
  full: 'max-w-none',
  wide: 'max-w-[72rem]',
  default: 'max-w-[64rem]',
  narrow: 'max-w-[48rem]',
  prose: 'max-w-[42rem]',
}

export const ResponsiveContainer = React.forwardRef<HTMLDivElement, ResponsiveContainerProps>(
  ({ width = 'default', disableGutters = false, className, ...props }, ref) => (
    <div
      ref={ref}
      className={cn('w-full', widths[width], !disableGutters && 'px-4 md:px-6', className)}
      {...props}
    />
  ),
)
ResponsiveContainer.displayName = 'ResponsiveContainer'
