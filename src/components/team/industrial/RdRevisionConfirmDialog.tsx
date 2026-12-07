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
import type { RevisionQuote } from '@/services/componentRevisionPolicy'

/**
 * APEX 2.01 — E4.3A — CONFIRMAÇÃO DA SOLICITAÇÃO DE REVISÃO.
 *
 * Reutiliza EXATAMENTE as classes do diálogo de fabricação da E4.2B
 * (apx2rd-fab-confirm) — a E4.3A §3 pede a mesma identidade visual dos
 * diálogos financeiros, não um desenho novo. Nenhum valor é debitado aqui:
 * a ordem nasce em AGUARDANDO_AUTORIZACAO no servidor.
 */

/** Frase exigida pela E4.3A §5. */
export const REVISION_CONFIRM_PHRASE =
  'A solicitação de revisão ficará aguardando autorização financeira. Nenhum valor será debitado nesta etapa.'

export interface RdRevisionConfirmDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  familyLabel: string
  imageUrl: string | null
  serial: string
  specLabel: string
  /** Números calculados pelo motor canônico (industrialPolicy). */
  quote: RevisionQuote | null
  /** Motivo quando a política pura recusou a unidade. */
  blockReason: string | null
  forecastText: string | null
  submitting: boolean
  errorMessage: string | null
  onConfirm: () => void
  onBack: () => void
}

export function RdRevisionConfirmDialog({
  open,
  onOpenChange,
  familyLabel,
  imageUrl,
  serial,
  specLabel,
  quote,
  blockReason,
  forecastText,
  submitting,
  errorMessage,
  onConfirm,
  onBack,
}: RdRevisionConfirmDialogProps) {
  // Sem orçamento não há o que confirmar: o botão só habilita com quote real.
  const canConfirm = !!quote && !blockReason && !submitting

  return (
    <Dialog open={open} onOpenChange={(next) => !submitting && onOpenChange(next)}>
      <DialogContent className="apx2rd-fab-confirm" aria-describedby="apx2rd-rev-confirm-phrase">
        <DialogHeader className="apx2rd-fab-confirm__head">
          <p className="apx2rd-fab-confirm__kicker">Solicitação de revisão de componente</p>
          <DialogTitle className="apx2rd-fab-confirm__title">{familyLabel}</DialogTitle>
          <DialogDescription className="apx2rd-fab-confirm__sub">
            Confirme os dados antes de registrar a ordem no servidor.
          </DialogDescription>
        </DialogHeader>

        <div className="apx2rd-fab-confirm__body">
          <div className="apx2rd-fab-confirm__media">
            {imageUrl ? (
              <img
                src={imageUrl}
                alt={`Imagem técnica — ${familyLabel}`}
                width={480}
                height={270}
                loading="lazy"
              />
            ) : (
              <span aria-hidden="true">sem imagem técnica</span>
            )}
          </div>

          <dl className="apx2rd-fab-confirm__summary">
            <div>
              <dt>Componente</dt>
              <dd>{familyLabel}</dd>
            </div>
            <div>
              <dt>Número de série</dt>
              <dd>{serial || 'Sem número de série'}</dd>
            </div>
            <div>
              <dt>Especificação</dt>
              <dd>{specLabel}</dd>
            </div>
            <div>
              <dt>Integridade atual</dt>
              <dd>{quote ? `${quote.integrityBefore}%` : '—'}</dd>
            </div>
            <div>
              <dt>Integridade após revisão</dt>
              <dd>{quote ? `${quote.integrityAfter}%` : '—'}</dd>
            </div>
            <div>
              <dt>Quilometragem acumulada</dt>
              <dd>{quote ? `${quote.mileageKm.toLocaleString('pt-BR')} km` : '—'}</dd>
            </div>
            <div>
              <dt>Custo de uma unidade nova</dt>
              <dd>{quote ? formatCost(quote.unitFabricationCost) : '—'}</dd>
            </div>
            <div>
              <dt>Custo estimado da revisão</dt>
              <dd>{quote ? formatCost(quote.revisionCost) : '—'}</dd>
            </div>
            <div>
              <dt>Economia sobre a fabricação</dt>
              <dd>{quote ? `${formatCost(quote.savings)} (${quote.savingsPct}%)` : '—'}</dd>
            </div>
            <div>
              <dt>Pontos industriais necessários</dt>
              <dd>{quote ? quote.industrialPoints : '—'}</dd>
            </div>
            <div className="apx2rd-fab-confirm__summary--full">
              <dt>Previsão de conclusão</dt>
              <dd>{forecastText ?? 'Indisponível — depende da fila industrial do ciclo.'}</dd>
            </div>
          </dl>

          {blockReason && (
            <p className="apx2rd-fab-confirm__error" role="alert">
              <TriangleAlert size={15} aria-hidden="true" />
              {blockReason}
            </p>
          )}

          <p className="apx2rd-fab-confirm__phrase" id="apx2rd-rev-confirm-phrase" role="status">
            <ShieldCheck size={15} aria-hidden="true" />
            {REVISION_CONFIRM_PHRASE}
          </p>

          {errorMessage && (
            <p className="apx2rd-fab-confirm__error" role="alert">
              <TriangleAlert size={15} aria-hidden="true" />
              {errorMessage}
            </p>
          )}
        </div>

        <DialogFooter className="apx2rd-fab-confirm__footer">
          <Button
            type="button"
            variant="outline"
            className="apx2rd-fab-confirm__btn-back"
            disabled={submitting}
            onClick={onBack}
          >
            Voltar
          </Button>
          <Button
            type="button"
            className="apx2rd-fab-confirm__btn-confirm"
            disabled={!canConfirm}
            onClick={onConfirm}
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {submitting ? 'Registrando solicitação…' : 'Confirmar solicitação'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
