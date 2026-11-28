/* APEX-REDESIGN-00C (Etapa C, bloco C4) — ConfirmationDialog
 *
 * Diálogo de confirmação montado SOBRE o AlertDialog shadcn/Radix (não
 * substitui o primitivo). Padrões do DS:
 *  - Papéis de tom: danger (ação destrutiva), primary (confirmação neutra).
 *  - Rótulos pt-BR padrão ("Confirmar"/"Cancelar") sobrescrevíveis.
 *  - Mobile: botões empilhados em tela cheia de toque (flex-col-reverse).
 *  - Foco inicial no botão de CANCELAR (Radix AlertDialog) — destruição só
 *    acontece após confirmação explícita via onConfirm (que é da página).
 *  - loading: desabilita ambos os botões e anuncia progresso.
 * O componente NÃO executa a ação — apenas chama onConfirm/onOpenChange.
 */
import * as React from 'react'
import { Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { DsButton } from './DsButton'

export type ConfirmationTone = 'danger' | 'primary'

export interface ConfirmationDialogProps {
  /** Controlado: aberto/fechado pela página. */
  open: boolean
  onOpenChange: (open: boolean) => void
  title: React.ReactNode
  description?: React.ReactNode
  /** Rótulo do botão de confirmação (default: "Confirmar"). */
  confirmLabel?: React.ReactNode
  /** Rótulo do botão de cancelar (default: "Cancelar"). */
  cancelLabel?: React.ReactNode
  tone?: ConfirmationTone
  /** Estado de ocupado: desabilita ações e anuncia a leitores de tela. */
  loading?: boolean
  /** Chamado APENAS no clique de confirmação; nunca automático. */
  onConfirm?: () => void
  className?: string
}

export const ConfirmationDialog = ({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = 'Confirmar',
  cancelLabel = 'Cancelar',
  tone = 'primary',
  loading = false,
  onConfirm,
  className,
}: ConfirmationDialogProps) => (
  <AlertDialog open={open} onOpenChange={onOpenChange}>
    <AlertDialogContent
      className={cn('max-w-md gap-4 p-5 sm:p-6', className)}
      aria-busy={loading || undefined}
    >
      <AlertDialogHeader>
        <AlertDialogTitle className="font-display text-lg font-bold uppercase tracking-wide">
          {title}
        </AlertDialogTitle>
        {description != null && (
          <AlertDialogDescription className="text-sm text-text-secondary">
            {description}
          </AlertDialogDescription>
        )}
      </AlertDialogHeader>
      <AlertDialogFooter className="gap-2">
        <DsButton
          variant="secondary"
          size="lg"
          className="mt-2 sm:mt-0 sm:flex-1 md:flex-none"
          disabled={loading}
          onClick={() => onOpenChange(false)}
        >
          {cancelLabel}
        </DsButton>
        <DsButton
          variant={tone === 'danger' ? 'destructive' : 'primary'}
          size="lg"
          className="sm:flex-1 md:flex-none"
          loading={loading}
          onClick={onConfirm}
        >
          {loading && (
            <Loader2 aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
          )}
          {confirmLabel}
        </DsButton>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
)

ConfirmationDialog.displayName = 'ConfirmationDialog'
