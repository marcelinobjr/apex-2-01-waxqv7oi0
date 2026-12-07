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
import {
  cancelAuthorizedKicker,
  cancelAuthorizedSubtitle,
  cancelRefundPhrase,
  cancelSubmittingLabel,
  cancelUnpaidKicker,
  cancelUnpaidSubtitle,
  isRevisionOperation,
} from '@/components/team/industrial/industrialOperationLabels'

/**
 * APEX 2.01 — E4.2B + E4.3A-R1 — DIÁLOGO DE CANCELAMENTO.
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
 * - B — NA_FILA/autorizada, execução não iniciada: estorno integral, com valor
 *   autorizado e estorno esperado SOMENTE quando comprovados pelo registro.
 *
 * E4.3A-R1: os rótulos passaram a distinguir REVISION de fabricação
 * ("Cancelar solicitação de revisão", "Cancelar revisão"). As frases da
 * fabricação permanecem exatamente as homologadas na E4.2B; a revisão ganhou a
 * sua própria frase de estorno, com a mesma promessa de integralidade.
 * Sem cancelamento parcial: a ordem é cancelada integralmente ou nada ocorre.
 */

/** Frase exata da variante A (não autorizada — nada pago). Serve às duas operações. */
export const FABRICATION_CANCEL_PHRASE_UNPAID =
  'Nenhum valor foi debitado. O cancelamento não gera movimentação financeira.'

/** Frase exata da variante B da fabricação (preservada da E4.2B). */
export const FABRICATION_CANCEL_PHRASE_REFUND =
  'O cancelamento desta fabricação realizará o estorno integral do valor pago, desde que a produção ainda não tenha sido iniciada.'

export interface RdFabricationCancelDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  familyLabel: string
  specLabel: string
  quantity: number
  /** Variante A: ordem não autorizada (nada pago). Variante B: autorizada, não iniciada. */
  unpaid: boolean
  /** Valor original autorizado — exibido APENAS quando comprovado pelo registro. */
  totalCost: number | null
  /**
   * E4.3A-R1: operação da ordem. 'REVISION' troca rótulos e a frase de estorno.
   * Ausente = fabricação convencional (comportamento da E4.2B preservado).
   */
  operation?: string
  /** E4.3A-R1: número de série da unidade física, quando a ordem é revisão. */
  unitSerial?: string | null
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
  operation,
  unitSerial,
  submitting,
  errorMessage,
  onConfirm,
  onBack,
}: RdFabricationCancelDialogProps) {
  const revisao = isRevisionOperation(operation)

  return (
    <Dialog open={open} onOpenChange={(next) => !submitting && onOpenChange(next)}>
      <DialogContent className="apx2rd-fab-cancel" aria-describedby="apx2rd-fab-cancel-phrase">
        <DialogHeader className="apx2rd-fab-cancel__head">
          <p className="apx2rd-fab-cancel__kicker">
            {unpaid ? cancelUnpaidKicker(operation) : cancelAuthorizedKicker(operation)}
          </p>
          <DialogTitle className="apx2rd-fab-cancel__title">{familyLabel}</DialogTitle>
          <DialogDescription className="apx2rd-fab-cancel__sub">
            {unpaid ? cancelUnpaidSubtitle(operation) : cancelAuthorizedSubtitle(operation)}
          </DialogDescription>
        </DialogHeader>

        <div className="apx2rd-fab-cancel__body">
          <dl className="apx2rd-fab-cancel__summary">
            <div>
              <dt>{revisao ? 'Família revisada' : 'Família'}</dt>
              <dd>{familyLabel}</dd>
            </div>
            {/* E4.3A-R1: identificação da unidade física — o que está sendo
                devolvido ao estoque, não uma unidade anônima. */}
            {revisao && (
              <div>
                <dt>Número de série</dt>
                <dd>{unitSerial || 'não registrado'}</dd>
              </div>
            )}
            <div>
              <dt>Especificação</dt>
              <dd>{specLabel || '—'}</dd>
            </div>
            {!revisao && (
              <div>
                <dt>Quantidade</dt>
                <dd>{quantity}</dd>
              </div>
            )}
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
            {unpaid ? FABRICATION_CANCEL_PHRASE_UNPAID : cancelRefundPhrase(operation)}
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
            {submitting ? cancelSubmittingLabel(operation) : 'Confirmar cancelamento'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export default RdFabricationCancelDialog
