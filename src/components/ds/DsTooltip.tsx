/* APEX-REDESIGN-00C (Etapa C) — Tooltip
 *
 * Tooltip APRESENTACIONAL sobre o Radix Tooltip já instalado, com cores do
 * DS (popover/surface-raised, texto secundário). Reexporta o Provider para
 * composição: a página envolve a árvore uma vez e usa <DsTooltip> nos pontos.
 */
import * as React from 'react'
import * as TooltipPrimitive from '@radix-ui/react-tooltip'
import { cn } from '@/lib/utils'

export const DsTooltipProvider = TooltipPrimitive.Provider
export const DsTooltipTrigger = TooltipPrimitive.Trigger

export interface DsTooltipProps {
  /** Conteúdo do balão — texto curto (a página já traduziu). */
  content: React.ReactNode
  children: React.ReactNode
  /** Lado de abertura. */
  side?: 'top' | 'right' | 'bottom' | 'left'
  /** delayDuration do provider local (ms). */
  openDelay?: number
}

export const DsTooltip = ({ content, children, side = 'top', openDelay = 200 }: DsTooltipProps) => (
  <TooltipPrimitive.Root delayDuration={openDelay}>
    <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        side={side}
        sideOffset={6}
        collisionPadding={8}
        className={cn(
          'z-50 max-w-[16rem] rounded-md border border-border bg-surface-raised px-2.5 py-1.5 text-xs text-text-body shadow-md',
          'animate-in fade-in-0 zoom-in-95 motion-reduce:animate-none',
        )}
      >
        {content}
      </TooltipPrimitive.Content>
    </TooltipPrimitive.Portal>
  </TooltipPrimitive.Root>
)
