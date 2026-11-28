/* APEX-REDESIGN-00C (Etapa C, bloco C4) — DsModal
 *
 * Modal do Design System montado SOBRE o Dialog do Radix/shadcn (não
 * substitui). Padrões do DS:
 *  - Cabeçalho com título obrigatório + descrição opcional e botão fechar
 *    (acessível — o primitivo traz sr-only "Close", aqui replicado pt-BR via
 *    prop do conteúdo padrão).
 *  - Mobile: painel ocupa a largura com margem lateral e altura limitada em
 *    dvh (nunca 100vh — barra do navegador), corpo com rolagem interna.
 *  - Desktop: centralizado, max-w configurável por `size`.
 *  - Rodapé opcional para ações (slot puro da página).
 * Conteúdo, dados e ações são sempre filhos do consumidor.
 */
import * as React from 'react'
import { X } from 'lucide-react'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { cn } from '@/lib/utils'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { DsIconButton } from './DsButton'

export type DsModalSize = 'sm' | 'md' | 'lg' | 'xl' | 'full'

const sizeClass: Record<DsModalSize, string> = {
  sm: 'max-w-sm',
  md: 'max-w-lg',
  lg: 'max-w-2xl',
  xl: 'max-w-4xl',
  full: 'max-w-[calc(100dvw-2rem)] sm:max-w-[min(96rem,calc(100dvw-4rem))]',
}

export interface DsModalProps {
  /** Controlado: aberto/fechado pela página (ou use <DsModalTrigger>). */
  open?: boolean
  onOpenChange?: (open: boolean) => void
  /** Título obrigatório (h2 dentro do DialogTitle do Radix). */
  title: React.ReactNode
  description?: React.ReactNode
  /** Rótulo acessível do botão fechar (default: "Fechar"). */
  closeLabel?: string
  size?: DsModalSize
  /** Esconde o botão fechar do canto (ex.: diálogo com etapa obrigatória). */
  hideClose?: boolean
  /** Rodapé de ações (slot puro — a página monta os botões). */
  footer?: React.ReactNode
  children: React.ReactNode
  className?: string
}

export const DsModal = ({
  open,
  onOpenChange,
  title,
  description,
  closeLabel = 'Fechar',
  size = 'md',
  hideClose = false,
  footer,
  children,
  className,
}: DsModalProps) => (
  <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent
      className={cn(
        // Mobile: margens laterais, altura limitada por dvh, rolagem interna;
        // Desktop: mantém centralização do primitivo, arredondado.
        'inset-x-4 top-[max(1rem,calc(50dvh-45dvh))] bottom-auto flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] translate-x-0 translate-y-0 flex-col rounded-lg p-0 sm:inset-x-[50%] sm:top-[50%] sm:w-full sm:max-h-[85dvh] sm:-translate-x-1/2 sm:-translate-y-1/2',
        'gap-0',
        sizeClass[size],
        className,
      )}
    >
      <DialogHeader
        className={cn(
          'shrink-0 flex-row items-start justify-between gap-3 border-b border-border/60 px-4 py-3 text-left sm:px-5 sm:py-4',
        )}
      >
        <div className="min-w-0">
          <DialogTitle className="font-display text-base font-bold uppercase tracking-wide sm:text-lg">
            {title}
          </DialogTitle>
          {description != null && (
            <DialogDescription className="mt-0.5 text-sm text-text-secondary">
              {description}
            </DialogDescription>
          )}
        </div>
        {!hideClose && (
          <DialogPrimitive.Close
            aria-label={closeLabel}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-text-secondary transition-colors hover:bg-row hover:text-text-body focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          >
            <X aria-hidden="true" className="h-4 w-4" />
          </DialogPrimitive.Close>
        )}
      </DialogHeader>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">{children}</div>
      {footer != null && (
        <DialogFooter className="shrink-0 flex-col gap-2 border-t border-border/60 px-4 py-3 sm:px-5">
          {footer}
        </DialogFooter>
      )}
    </DialogContent>
  </Dialog>
)

DsModal.displayName = 'DsModal'

/** Gatilho opcional para uso não controlado (<DsModal><DsModalTrigger/></DsModal>). */
export const DsModalTrigger = DialogPrimitive.Trigger
export const DsModalClose = DialogPrimitive.Close
