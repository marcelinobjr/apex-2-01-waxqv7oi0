import { useMemo } from 'react'
import { History, Info, Loader2, ShieldOff } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Progress } from '@/components/ui/progress'
import { formatCost } from '@/components/team/rdProjectsViews'
import {
  INDUSTRIAL_OPERATION_LABELS,
  type IndustrialOrderHistoryEventView,
  type IndustrialOrderState,
} from '@/components/team/industrial/industrialLabels'

/**
 * APEX 2.01 — E4.2B — DIÁLOGO DE DETALHES DA ORDEM INDUSTRIAL.
 *
 * Apresenta os dados PERSISTIDOS da ordem (nunca estimativas apresentadas como
 * confirmadas): identificação, quantidades, pontos, custo autorizado, motivo do
 * cancelamento (quando disponível) e histórico append-only. Os botões operacionais
 * ficam na fila (QueueOrderCard) — este diálogo é somente leitura e oferece o
 * botão de cancelamento de atalho quando o chamador decide que ele se aplica.
 */

export interface RdFabricationOrderDetailsDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  order: {
    state: IndustrialOrderState
    stateLabel: string
    operation: string
    operationLabel: string
    familyLabel: string
    specLabel: string
    quantityRequested: number
    quantityDelivered: number
    totalCost: number | null
    pointsRequired: number
    pointsConsumed: number
    progressPct: number
    cancelReason: string | null
    history: IndustrialOrderHistoryEventView[]
    updated: string | null
  } | null
  /** Cancelamento rápido disponível para esta ordem (NA_FILA elegível). */
  canCancel: boolean
  onQuickCancel: (() => void) | null
}

export function RdFabricationOrderDetailsDialog({
  open,
  onOpenChange,
  order,
  canCancel,
  onQuickCancel,
}: RdFabricationOrderDetailsDialogProps) {
  const historyEvents = useMemo(() => order?.history ?? [], [order])
  if (!order) return null

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="apx2rd-fab-details" aria-describedby="apx2rd-fab-details-sub">
        <DialogHeader className="apx2rd-fab-details__head">
          <p className="apx2rd-fab-details__kicker">Detalhes da ordem industrial</p>
          <DialogTitle className="apx2rd-fab-details__title">{order.familyLabel}</DialogTitle>
          <DialogDescription className="apx2rd-fab-details__sub" id="apx2rd-fab-details-sub">
            Dados persistidos no servidor — estado {order.stateLabel.toLowerCase()}.
          </DialogDescription>
        </DialogHeader>

        <div className="apx2rd-fab-details__body">
          <dl className="apx2rd-fab-details__summary">
            <div>
              <dt>Família</dt>
              <dd>{order.familyLabel}</dd>
            </div>
            <div>
              <dt>Especificação</dt>
              <dd>{order.specLabel || '—'}</dd>
            </div>
            <div>
              <dt>Operação</dt>
              <dd>{order.operationLabel}</dd>
            </div>
            <div>
              <dt>Estado</dt>
              <dd>{order.stateLabel}</dd>
            </div>
            <div>
              <dt>Quantidade solicitada</dt>
              <dd>{order.quantityRequested}</dd>
            </div>
            <div>
              <dt>Unidades entregues</dt>
              <dd>{order.quantityDelivered}</dd>
            </div>
            <div>
              <dt>Custo autorizado</dt>
              <dd>
                {order.totalCost !== null && order.totalCost > 0
                  ? formatCost(order.totalCost)
                  : '—'}
              </dd>
            </div>
            <div>
              <dt>Pontos industriais</dt>
              <dd>
                {order.pointsConsumed}/{order.pointsRequired}
              </dd>
            </div>
          </dl>

          <div className="apx2rd-fab-details__progress">
            <Progress value={order.progressPct} aria-label="Progresso da ordem" />
            <span aria-hidden="true">{order.progressPct}%</span>
          </div>

          {order.cancelReason && (
            <p className="apx2rd-fab-details__reason" role="status">
              <ShieldOff size={15} aria-hidden="true" />
              <span>
                <strong>Motivo do cancelamento:</strong> {order.cancelReason}
              </span>
            </p>
          )}

          {order.state === 'EM_EXECUCAO' && (
            <p className="apx2rd-fab-details__note" role="status">
              <Info size={15} aria-hidden="true" />
              Ordem em execução — o progresso avança pelos ciclos produtivos do servidor.
            </p>
          )}

          <div className="apx2rd-fab-details__history">
            <p className="apx2rd-fab-details__history-title">
              <History size={14} aria-hidden="true" />
              Histórico da ordem
            </p>
            {historyEvents.length === 0 ? (
              <p className="apx2rd-fab-details__history-empty">
                Nenhum evento registrado até o momento.
              </p>
            ) : (
              <ul className="apx2rd-fab-details__history-list">
                {historyEvents.map((event, index) => (
                  <li key={`${event.at}-${index}`}>
                    <span className="apx2rd-fab-details__history-kind">{event.kind}</span>
                    <span className="apx2rd-fab-details__history-desc">{event.description}</span>
                    <time className="apx2rd-fab-details__history-at">
                      {formatHistoryDate(event.at)}
                    </time>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {order.updated && (
            <p className="apx2rd-fab-details__updated">
              Última atualização do servidor: {formatHistoryDate(order.updated)}
            </p>
          )}
        </div>

        <DialogFooter className="apx2rd-fab-details__footer">
          {canCancel && onQuickCancel && (
            <Button
              type="button"
              className="apx2rd-fab-details__btn-cancel"
              onClick={onQuickCancel}
            >
              Cancelar fabricação
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            className="apx2rd-fab-details__btn-close"
            onClick={() => onOpenChange(false)}
          >
            Fechar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function formatHistoryDate(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
}

export default RdFabricationOrderDetailsDialog
