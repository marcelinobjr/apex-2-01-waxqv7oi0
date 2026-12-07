import { Loader2, ShieldCheck, TriangleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { formatCost } from '@/components/team/rdProjectsViews'

/**
 * APEX 2.01 — E4.2B — DIÁLOGO DE CANCELAMENTO (duas variantes de texto).
 *
 * Mesmo padrão visual dos diálogos E4.2A/E4.2B (classes apx2rd-fab-cancel no
 * CSS da Engenharia V2). NENHUM estorno acontece aqui — o cancelamento é
 * executado pelo endpoint canônico do servidor (POST industrial-orders/cancel
 * via cancelIndustrialOrderViaServer), que é a autoridade final sobre
 * elegibilidade, valores e recibos.
 *
 * Variantes (exatamente duas, definidas pelo estado persistido da ordem):
 * - A — AGUARDANDO_AUTORIZACAO (não autorizada): "Nenhum valor foi debitado.
 *   O cancelamento não gera movimentação financeira."
 * - B — NA_FILA/autorizada, produção não iniciada: "O cancelamento desta
 *   fabricação realizará o estorno integral do valor pago, desde que a
 *   produção ainda não tenha sido iniciada." — com valor original autorizado e
 *   estorno esperado SOMENTE quando comprovados pelo registro persistido.
 * Sem cancelamento parcial: a ordem é cancelada integralmente ou nada ocorre.
 */

/** Frase exata da variante A (não autorizada — nada pago). */
export const FABRICATION_CANCEL_PHRASE_UNPAID =
  'Nenhum valor foi debitado. O cancelamento não gera movimentação financeira.'

/** Frase exata da variante B (autorizada, produção não iniciada — estorno integral). */
export const FABRICATION_CANCEL_PHRASE_REFUND =
  'O cancelamento desta fabricação realizará o estorno integral do valor pago, desde que a produção ainda não tenha sido iniciada.'

export interface RdFabricationCancelDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  familyLabel: string
  specLabel: string
  quantity: number
  /** Variante A: ordem não autorizada (nada pago). Variante B: autorizada, produção não iniciada. */
  unpaid: boolean
  /** Valor original autorizado — exibido APENAS quando comprovado pelo registro persistido. */
  totalCost: number | null
  submitting: boolean
  errorMessage: string | null
  onConfirm: () => void
  onBack: () => void
}

export function RdFabricationCancelDialog({
  open,
  onOpenChange,
  familyLabel,
  specLabel,
  quantity,
  unpaid,
  totalCost,
  submitting,
  errorMessage,
  onConfirm,
  onBack,
}: RdFabricationCancelDialogProps) {
  return (
    <Dialog open={open} onOpenChange={(next) => !submitting && onOpenChange(next)}>
      <DialogContent className="apx2rd-fab-cancel" aria-describedby="apx2rd-fab-cancel-phrase">
        <DialogHeader className="apx2rd-fab-cancel__head">
          <p className="apx2rd-fab-cancel__kicker">
            {unpaid ? 'Cancelar solicitação de fabricação' : 'Cancelar fabricação'}
          </p>
          <DialogTitle className="apx2rd-fab-cancel__title">{familyLabel}</DialogTitle>
          <DialogDescription className="apx2rd-fab-cancel__sub">
            {unpaid
              ? 'A solicitação ainda não foi autorizada financeiramente.'
              : 'A fabricação foi autorizada, mas a produção ainda não foi iniciada.'}
          </DialogDescription>
        </DialogHeader>

        <div className="apx2rd-fab-cancel__body">
          <dl className="apx2rd-fab-cancel__summary">
            <div>
              <dt>Família</dt>
              <dd>{familyLabel}</dd>
            </div>
            <div>
              <dt>Especificação</dt>
              <dd>{specLabel || '—'}</dd>
            </div>
            <div>
              <dt>Quantidade</dt>
              <dd>{quantity}</dd>
            </div>
            {unpaid ? (
              <div>
                <dt>Valor pago</dt>
                <dd>Nenhum — ordem não autorizada.</dd>
              </div>
            ) : (
              <div>
                <dt>Valor original autorizado</dt>
                <dd>
                  {totalCost !== null && totalCost > 0
                    ? formatCost(totalCost)
                    : 'confirmado pelo servidor'}
                </dd>
              </div>
            )}
            {!unpaid && (
              <div>
                <dt>Estorno esperado</dt>
                <dd>
                  {totalCost !== null && totalCost > 0
                    ? formatCost(totalCost)
                    : 'integral — confirmado pelo servidor'}
                </dd>
              </div>
            )}
          </dl>

          <p className="apx2rd-fab-cancel__phrase" id="apx2rd-fab-cancel-phrase" role="status">
            <ShieldCheck size={15} aria-hidden="true" />
            {unpaid ? FABRICATION_CANCEL_PHRASE_UNPAID : FABRICATION_CANCEL_PHRASE_REFUND}
          </p>

          {errorMessage && (
            <p className="apx2rd-fab-cancel__error" role="alert">
              <TriangleAlert size={15} aria-hidden="true" />
              {errorMessage}
            </p>
          )}
        </div>

        <DialogFooter className="apx2rd-fab-cancel__footer">
          <Button
            type="button"
            variant="outline"
            className="apx2rd-fab-cancel__btn-back"
            disabled={submitting}
            onClick={onBack}
          >
            Voltar
          </Button>
          <Button
            type="button"
            className="apx2rd-fab-cancel__btn-confirm"
            disabled={submitting}
            onClick={onConfirm}
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {submitting ? 'Cancelando fabricação…' : 'Confirmar cancelamento'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export default RdFabricationCancelDialog
