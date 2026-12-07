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
  authorizeKicker,
  authorizePhrase,
  authorizeSubmittingLabel,
  isRevisionOperation,
} from '@/components/team/industrial/industrialOperationLabels'

/**
 * APEX 2.01 — E4.2B + E4.3A-R1 — DIÁLOGO DE AUTORIZAÇÃO FINANCEIRA.
 *
 * Mesmo padrão visual do RdFabricationConfirmDialog (E4.2A, classes
 * apx2rd-fab-confirm + apêndice apx2rd-fab-auth no CSS da Engenharia V2):
 * fundo escuro premium, títulos técnicos em amarelo (--ds-accent), ações em
 * ciano (--ds-primary). NENHUM débito acontece aqui — a autorização é executada
 * pelo endpoint canônico do servidor (POST industrial-orders/authorize via
 * authorizeIndustrialOrderViaServer), que é a autoridade final sobre saldo,
 * teto, custos e transição de estado.
 *
 * Regra E4.2B: valores financeiros (saldo disponível, impacto no teto) e a
 * frase de impacto são apresentados SOMENTE quando comprovados pelos serviços
 * existentes — estimativas ficam sempre rotuladas como estimativa, nunca como
 * valores confirmados pelo servidor.
 *
 * E4.3A-R1: o diálogo passou a reconhecer a operação REVISION. Kicker, frase de
 * impacto e rótulo do botão vêm de industrialOperationLabels; a fabricação
 * convencional mantém EXATAMENTE as frases homologadas na E4.2B. Para revisão,
 * o diálogo também mostra a unidade física (série e integridade) — exigido na
 * §1 da E4.3A-R1 — somente quando esses dados existem no registro.
 */

/** Frase EXATA obrigatória da homologação E4.2B (fabricação). */
export const FABRICATION_AUTHORIZE_PHRASE =
  'A autorização financeira realizará o pagamento integral da fabricação e incluirá a ordem na fila de produção industrial.'

export interface RdFabricationAuthorizeDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  familyLabel: string
  imageUrl: string | null
  specLabel: string
  quantity: number
  /**
   * E4.3A-R1: operação da ordem. 'REVISION' troca rótulos e a frase de impacto.
   * Ausente = fabricação convencional (comportamento da E4.2B preservado).
   */
  operation?: string
  /** E4.3A-R1: número de série da unidade física, quando a ordem é revisão. */
  unitSerial?: string | null
  /** E4.3A-R1: integridade atual da unidade, quando comprovada pelo registro. */
  unitIntegrityPct?: number | null
  /** Custo unitário da ordem (do registro persistido quando disponível). */
  unitCost: number | null
  /** Custo total autorizado da ordem (do registro persistido quando disponível). */
  totalCost: number | null
  /** Pontos industriais necessários (do registro persistido). */
  totalPoints: number
  /** Previsão estimada — sempre rotulada como estimativa. */
  forecastText: string | null
  /** Saldo efetivo disponível (calculateEffectiveAvailableCash) — null = não comprovado. */
  effectiveCash: number | null
  /** true quando effectiveCash veio do careerState real (nunca valor fictício). */
  cashConfirmed: boolean
  /** Impacto no teto orçamentário — apresentado SOMENTE quando comprovado. */
  costCapText: string | null
  submitting: boolean
  errorMessage: string | null
  onConfirm: () => void
  onBack: () => void
}

export function RdFabricationAuthorizeDialog({
  open,
  onOpenChange,
  familyLabel,
  imageUrl,
  specLabel,
  quantity,
  operation,
  unitSerial,
  unitIntegrityPct,
  unitCost,
  totalCost,
  totalPoints,
  forecastText,
  effectiveCash,
  cashConfirmed,
  costCapText,
  submitting,
  errorMessage,
  onConfirm,
  onBack,
}: RdFabricationAuthorizeDialogProps) {
  const revisao = isRevisionOperation(operation)

  return (
    <Dialog open={open} onOpenChange={(next) => !submitting && onOpenChange(next)}>
      <DialogContent className="apx2rd-fab-auth" aria-describedby="apx2rd-fab-auth-phrase">
        <DialogHeader className="apx2rd-fab-auth__head">
          <p className="apx2rd-fab-auth__kicker">{authorizeKicker(operation)}</p>
          <DialogTitle className="apx2rd-fab-auth__title">{familyLabel}</DialogTitle>
          <DialogDescription className="apx2rd-fab-auth__sub">
            Revise os dados antes de autorizar o pagamento integral no servidor.
          </DialogDescription>
        </DialogHeader>

        <div className="apx2rd-fab-auth__body">
          <div className="apx2rd-fab-auth__media">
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

          <dl className="apx2rd-fab-auth__summary">
            <div>
              <dt>{revisao ? 'Família revisada' : 'Família'}</dt>
              <dd>{familyLabel}</dd>
            </div>
            {/* E4.3A-R1 §1: identificação da unidade física na revisão. */}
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
            {revisao ? (
              <div>
                <dt>Integridade atual</dt>
                <dd>
                  {typeof unitIntegrityPct === 'number' && Number.isFinite(unitIntegrityPct)
                    ? `${unitIntegrityPct}%`
                    : 'não comprovada'}
                </dd>
              </div>
            ) : (
              <div>
                <dt>Quantidade</dt>
                <dd>{quantity}</dd>
              </div>
            )}
            <div>
              <dt>{revisao ? 'Custo autorizado da revisão' : 'Custo unitário'}</dt>
              <dd>
                {unitCost !== null && unitCost > 0
                  ? formatCost(unitCost)
                  : 'confirmado pelo servidor'}
              </dd>
            </div>
            <div>
              <dt>Custo total</dt>
              <dd>
                {totalCost !== null && totalCost > 0
                  ? formatCost(totalCost)
                  : 'confirmado pelo servidor'}
              </dd>
            </div>
            <div>
              <dt>Pontos industriais necessários</dt>
              <dd>{totalPoints > 0 ? String(totalPoints) : 'confirmados pelo servidor'}</dd>
            </div>
            <div>
              <dt>Saldo efetivo disponível</dt>
              <dd>
                {cashConfirmed && effectiveCash !== null
                  ? formatCost(effectiveCash)
                  : 'não comprovado'}
              </dd>
            </div>
            <div>
              <dt>Impacto no teto orçamentário</dt>
              <dd>{costCapText ?? 'confirmado pelo servidor na autorização'}</dd>
            </div>
            <div className="apx2rd-fab-auth__summary--full">
              <dt>{revisao ? 'Previsão de conclusão' : 'Previsão de produção'}</dt>
              <dd>
                {forecastText ??
                  'Indisponível — estimativa calculada pelo servidor após a autorização.'}
              </dd>
            </div>
          </dl>

          <p className="apx2rd-fab-auth__phrase" id="apx2rd-fab-auth-phrase" role="status">
            <ShieldCheck size={15} aria-hidden="true" />
            {authorizePhrase(operation)}
          </p>

          {errorMessage && (
            <p className="apx2rd-fab-auth__error" role="alert">
              <TriangleAlert size={15} aria-hidden="true" />
              {errorMessage}
            </p>
          )}
        </div>

        <DialogFooter className="apx2rd-fab-auth__footer">
          <Button
            type="button"
            variant="outline"
            className="apx2rd-fab-auth__btn-back"
            disabled={submitting}
            onClick={onBack}
          >
            Voltar
          </Button>
          <Button
            type="button"
            className="apx2rd-fab-auth__btn-confirm"
            disabled={submitting}
            onClick={onConfirm}
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {submitting ? authorizeSubmittingLabel(operation) : 'Confirmar autorização'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export default RdFabricationAuthorizeDialog
