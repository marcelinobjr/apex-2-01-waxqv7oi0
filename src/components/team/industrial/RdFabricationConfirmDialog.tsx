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
 * APEX 2.01 — E4.2A — CONFIRMAÇÃO COMPACTA DA SOLICITAÇÃO DE FABRICAÇÃO.
 *
 * Diálogo padrão (shadcn Dialog, padrão C3) com identidade Engenharia V2:
 * fundo escuro premium, títulos técnicos em amarelo (--ds-accent), ações em
 * ciano (--ds-primary). Apresenta componente, especificação, quantidade,
 * custos, pontos e previsão — SEMPRE estimativas do motor canônico
 * (industrialPolicy), nunca valores inventados. Nenhum valor é debitado aqui:
 * a ordem nasce em AGUARDANDO_AUTORIZACAO no servidor.
 */

/** Frase exata exigida pela homologação E4.2A. */
export const FABRICATION_CONFIRM_PHRASE =
  'A solicitação será registrada e ficará aguardando autorização financeira. Nenhum valor será debitado nesta etapa.'

export interface RdFabricationConfirmDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  familyLabel: string
  imageUrl: string | null
  specLabel: string
  quantity: number
  unitCost: number
  totalCost: number
  totalPoints: number
  /** Previsão de fabricação quando calculável (sempre marcada como estimativa). */
  forecastText: string | null
  submitting: boolean
  errorMessage: string | null
  onConfirm: () => void
  onBack: () => void
}

export function RdFabricationConfirmDialog({
  open,
  onOpenChange,
  familyLabel,
  imageUrl,
  specLabel,
  quantity,
  unitCost,
  totalCost,
  totalPoints,
  forecastText,
  submitting,
  errorMessage,
  onConfirm,
  onBack,
}: RdFabricationConfirmDialogProps) {
  return (
    <Dialog open={open} onOpenChange={(next) => !submitting && onOpenChange(next)}>
      <DialogContent className="apx2rd-fab-confirm" aria-describedby="apx2rd-fab-confirm-phrase">
        <DialogHeader className="apx2rd-fab-confirm__head">
          <p className="apx2rd-fab-confirm__kicker">Solicitação de fabricação convencional</p>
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
              <dt>Especificação</dt>
              <dd>{specLabel}</dd>
            </div>
            <div>
              <dt>Quantidade solicitada</dt>
              <dd>{quantity}</dd>
            </div>
            <div>
              <dt>Custo unitário estimado</dt>
              <dd>{formatCost(unitCost)}</dd>
            </div>
            <div>
              <dt>Custo total estimado</dt>
              <dd>{formatCost(totalCost)}</dd>
            </div>
            <div>
              <dt>Pontos industriais necessários</dt>
              <dd>{totalPoints}</dd>
            </div>
            <div className="apx2rd-fab-confirm__summary--full">
              <dt>Previsão de fabricação</dt>
              <dd>{forecastText ?? 'Indisponível — estimativa calculada após o registro.'}</dd>
            </div>
          </dl>

          <p className="apx2rd-fab-confirm__phrase" id="apx2rd-fab-confirm-phrase" role="status">
            <ShieldCheck size={15} aria-hidden="true" />
            {FABRICATION_CONFIRM_PHRASE}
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
            disabled={submitting}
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
