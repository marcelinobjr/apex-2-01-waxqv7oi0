/* APEX-REDESIGN-00C (Etapa C, bloco C4) — DsDrawer
 *
 * Gaveta do Design System montada SOBRE o Drawer (vaul) do shadcn (não
 * substitui). Padrões do DS:
 *  - Mobile-first: desliza de baixo, altura limitada em dvh com rolagem
 *    interna (nunca 100vh); alça de arraste do primitivo preservada.
 *  - Cabeçalho com título obrigatório + descrição opcional + fechar.
 *  - Uso em desktop quando a página declara `side='right'` (painel lateral
 *    de contexto) — mesma API, direção diferente.
 * Conteúdo, dados e ações são sempre filhos do consumidor.
 */
import * as React from 'react'
import { X } from 'lucide-react'
import { Drawer as DrawerPrimitive } from 'vaul'
import { cn } from '@/lib/utils'
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from '@/components/ui/drawer'

export type DsDrawerSide = 'bottom' | 'right'

export interface DsDrawerProps {
  /** Controlado: aberto/fechado pela página (ou use <DsDrawerTrigger>). */
  open?: boolean
  onOpenChange?: (open: boolean) => void
  /** Título obrigatório (visível). */
  title: React.ReactNode
  description?: React.ReactNode
  /** Rótulo acessível do botão fechar (default: "Fechar"). */
  closeLabel?: string
  /** Direção de abertura: bottom (default, mobile) | right (painel lateral). */
  side?: DsDrawerSide
  /** Altura máxima da gaveta bottom, em classe Tailwind (default 85dvh). */
  maxHeightClass?: string
  /** Rodapé de ações (slot puro — a página monta os botões). */
  footer?: React.ReactNode
  children: React.ReactNode
  className?: string
}

export const DsDrawer = ({
  open,
  onOpenChange,
  title,
  description,
  closeLabel = 'Fechar',
  side = 'bottom',
  maxHeightClass = 'max-h-[85dvh]',
  footer,
  children,
  className,
}: DsDrawerProps) => (
  <Drawer open={open} onOpenChange={onOpenChange} repositionInputs={false}>
    <DrawerContent
      className={cn(
        side === 'bottom'
          ? cn('inset-x-0 mx-auto w-full max-w-lg rounded-t-lg', maxHeightClass)
          : 'inset-y-0 right-0 left-auto h-dvh w-[min(24rem,calc(100dvw-3rem))] max-w-none translate-y-0 rounded-none border-l data-[vaul-drawer-direction=right]:translate-x-0',
        'flex flex-col gap-0 overflow-hidden',
        className,
      )}
    >
      <DrawerHeader className="shrink-0 flex-row items-start justify-between gap-3 border-b border-border/60 px-4 py-3 text-left sm:px-5 sm:py-4">
        <div className="min-w-0">
          <DrawerTitle className="font-display text-base font-bold uppercase tracking-wide sm:text-lg">
            {title}
          </DrawerTitle>
          {description != null && (
            <DrawerDescription className="mt-0.5 text-sm text-text-secondary">
              {description}
            </DrawerDescription>
          )}
        </div>
        <DrawerPrimitive.Close
          aria-label={closeLabel}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-text-secondary transition-colors hover:bg-row hover:text-text-body focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        >
          <X aria-hidden="true" className="h-4 w-4" />
        </DrawerPrimitive.Close>
      </DrawerHeader>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">{children}</div>
      {footer != null && (
        <div className="shrink-0 border-t border-border/60 px-4 py-3 sm:px-5">{footer}</div>
      )}
    </DrawerContent>
  </Drawer>
)

DsDrawer.displayName = 'DsDrawer'

/** Gatilho opcional para uso não controlado (<DsDrawer><DsDrawerTrigger/></DsDrawer>). */
export const DsDrawerTrigger = DrawerPrimitive.Trigger
export const DsDrawerClose = DrawerPrimitive.Close
