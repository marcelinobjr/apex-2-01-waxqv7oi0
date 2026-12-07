import { useEffect, useMemo, useState } from 'react'
import { FilterX } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { formatCost, SPECIFICATION_FAMILY_LABELS } from '@/components/team/rdProjectsViews'
import { RdNewFabricationPanel } from '@/components/team/industrial/RdNewFabricationPanel'
import {
  INDUSTRIAL_COMPONENT_TYPES,
  computeIndustrialCapacity,
  getFabricationPoints,
} from '@/services/industrialPolicy'
import {
  INDUSTRIAL_ORDER_STATUS_LABELS,
  INDUSTRIAL_OPERATION_TYPE_LABELS,
} from '@/components/team/industrial/industrialLabels'
import type { ChassisComponentCostKey } from '@/config/economyComponentCosts'
import type { RdFabricationPanelProps } from './rdProjectsViewsTypes'

/**
 * APEX 2.01 — E4.1B — aba Fabricação (fila + filtros + painel de nova
 * fabricação + indicadores complementares).
 *
 * Os filtros afetam APENAS a exibição da fila: nunca alteram prioridade real,
 * autorizações nem os indicadores consolidados (que sempre consideram o
 * conjunto completo de ordens).
 */

const STATUS_FILTER_VALUES = [
  'all',
  'AGUARDANDO_AUTORIZACAO',
  'NA_FILA',
  'EM_EXECUCAO',
  'CONCLUIDA',
  'CANCELADA',
] as const
type StatusFilter = (typeof STATUS_FILTER_VALUES)[number]

const OPERATION_FILTER_VALUES = ['all', 'FABRICACAO', 'REVISAO', 'EMERGENCIAL'] as const
type OperationFilter = (typeof OPERATION_FILTER_VALUES)[number]

type FamilyFilter = 'all' | ChassisComponentCostKey

export default function RdFabricationPanel(props: RdFabricationPanelProps) {
  return <RdFabricationPanelInner {...props} />
}

function RdFabricationPanelInner({
  careerId,
  gateDisabled,
  orders,
  ordersLoading,
  ordersError,
  ordersRetry,
  capacity,
}: RdFabricationPanelProps) {
  const [familyFilter, setFamilyFilter] = useState<FamilyFilter>('all')
  const [operationFilter, setOperationFilter] = useState<OperationFilter>('all')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')

  // --- Indicadores consolidados (SEMPRE o conjunto completo de ordens) ---
  const consolidated = useMemo(() => {
    const authorized = orders.filter((o) => o.authorized !== false)
    const queuePoints = authorized.reduce(
      (sum, o) => sum + getFabricationPoints(o.component_type as ChassisComponentCostKey),
      0,
    )
    const committed = authorized.reduce(
      (sum, o) => sum + getFabricationPoints(o.component_type as ChassisComponentCostKey),
      0,
    )
    return { queuePoints, committed }
  }, [orders])

  const projectedCapacity = useMemo(() => {
    if (gateDisabled || capacity === null) return null
    return computeIndustrialCapacity({ capacity })
  }, [gateDisabled, capacity])

  // Próximo ciclo: o que a fila AUTORIZADA já compromete do ciclo seguinte.
  const nextCycleCommitted = Math.min(consolidated.committed, projectedCapacity ?? 0)
  const nextCycleIdle = Math.max(0, (projectedCapacity ?? 0) - nextCycleCommitted)

  // --- Filtros (apenas exibição) ---
  const visibleOrders = useMemo(() => {
    return orders.filter((o) => {
      if (familyFilter !== 'all' && (o.component_type as string) !== familyFilter) return false
      if (operationFilter !== 'all' && o.operation_type !== operationFilter) return false
      if (statusFilter !== 'all' && o.status !== statusFilter) return false
      for (const w of [o.status === 'EM_EXECUCAO' ? o.activeWorkout : null]) void w
      return true
    })
  }, [orders, familyFilter, operationFilter, statusFilter])

  // Pontos pendentes considerando a fila EXIBIDA (estimativa do painel).
  const visiblePendingPoints = useMemo(
    () =>
      visibleOrders
        .filter((o) => o.status === 'NA_FILA' && o.authorized !== false)
        .reduce((sum, o) => sum + getFabricationPoints(o.component_type as ChassisCapacityKey), 0),
    [visibleOrders],
  )

  const hasActiveFilter =
    familyFilter !== 'all' || operationFilter !== 'all' || statusFilter !== 'all'

  const clearFilters = () => {
    setFamilyFilter('all')
    setOperationFilter('all')
    setStatusFilter('all')
  }

  return (
    <div className="apx2rd-fab">
      {/* --- Indicadores (existentes + complementares) --- */}
      <section aria-label="Indicadores industriais" className="apx2rd-fab__indicators">
        {cards}
      </section>

      {/* --- Filtros da fila --- */}
      <section aria-label="Filtros da fila" className="apx2rd-fab__filters">
        <div className="apx2rd-fab__filter-field">
          <Label htmlFor="apx2rd-fab-filter-family">Família</Label>
          <Select value={familyFilter} onValueChange={(v) => setFamilyFilter(v as FamilyFilter)}>
            <SelectTrigger id="apx2rd-fab-filter-family" className="apx2rd-fab__filter-trigger">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todas as famílias</SelectItem>
              {INDUSTRIAL_COMPONENT_TYPES.map((key) => (
                <SelectItem key={key} value={key}>
                  {SPECIFICATION_FAMILY_LABELS[key]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="apx2rd-fab__filter-field">
          <Label htmlFor="apx2rd-fab-filter-operation">Tipo de operação</Label>
          <Select
            value={operationFilter}
            onValueChange={(v) => setOperationFilter(v as OperationFilter)}
          >
            <SelectTrigger id="apx2rd-fab-filter-operation" className="apx2rd-fab__filter-trigger">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos</SelectItem>
              {(
                Object.keys(INDUSTRIAL_OPERATION_TYPE_LABELS) as Array<
                  keyof typeof INDUSTRIAL_OPERATION_TYPE_LABELS
                >
              ).map((key) => (
                <SelectItem key={key} value={key}>
                  {INDUSTRIAL_OPERATION_TYPE_LABELS[key]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="apx2fr-fab__filter-field">
          <Label htmlFor="apx2rd-fab-filter-status">Status</Label>
          <Select value={statusFilter} onValueChange={(v) => setStatusFilter(v as StatusFilter)}>
            <SelectTrigger id="apx2rd-fab-filter-status" className="apx2rd-fab__filter-row">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos</SelectItem>
              {(
                Object.keys(INDUSTRIAL_ORDER_STATUS_LABELS) as Array<
                  keyof typeof INDUSTRIAL_ORDER_STATUS_LABELS
                >
              ).map((key) => (
                <SelectItem key={key} value={key}>
                  {INDUSTRIAL_ORDER_STATUS_LABELS[key]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="apx2rd-fab__filter-actions">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="apx2rd-fab__filter-clear"
            disabled={!hasActiveFilter}
            onClick={clearFilters}
          >
            <FilterX className="h-4 w-4" aria-hidden="true" />
            Limpar filtros
          </Button>
          <span className="apx2rd-fab__filter-count" role="status">
            {visibleOrders.length} de {orders.length} ordens
          </span>
        </div>
      </section>

      {/* --- Fila (esquerda) + painel de nova fabricação (direita) --- */}
      <div className="apx2rd-fab__workbench">
        <section aria-label="Fila de produção" className="apx2rd-fab__queue">
          {ordersLoading && <p className="apx2rd-fab__note">Consultando fila de produção…</p>}
          {!ordersLoading && ordersError && (
            <div className="apx2rd-state apx2rd-state--error" role="alert">
              <p className="apx2rd-state__title">Fila indisponível</p>
              <p className="apx2rd-state__text">{ordersError}</p>
              {ordersRetry && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="apx2rd-state__retry"
                  onClick={ordersRetry}
                >
                  Tentar novamente
                </Button>
              )}
            </div>
          )}
          {!ordersLoading && !ordersError && visibleOrders.length === 0 && (
            <div className="apx2rd-state apx2rd-state--empty" role="status">
              <p className="apx2rd-state__title">
                {hasActiveFilter ? 'Nenhuma ordem atende aos filtros' : 'Nenhuma ordem na fila'}
              </p>
              <p className="apx2rd-state__text">
                {hasActiveFilter
                  ? 'Ajuste ou limpe os filtros para ver outras ordens.'
                  : 'A fila de produção desta equipe está vazia nesta temporada.'}
              </p>
            </div>
          )}
          {visibleOrders.map((order) => (
            <QueueOrderCard key={order.id} order={order} />
          ))}
        </section>

        <RdNewFabricationPanel
          careerId={careerId}
          teamId={null}
          seasonYear={null}
          projectedCapacity={projectedCapacity}
          queuePendingPoints={visiblePendingPoints}
          gateDisabled={gateDisabled}
          careerState={null}
        />
        {cards === undefined ? null : null}
      </div>
    </div>
  )
}

function QueueOrderCard({ order }: { order: RdFabricationOrder }) {
  return (
    <article className="apx2rd-fab__queue-card">
      <header>
        <span className="apx2rd-fab__queue-family">
          {SPECIFICATION_FAMILY_LABELS[order.component_type as ChassisComponentCostKey] ??
            order.component_type}
        </span>
        <span
          className={`apx2rd-fab__queue-status apx2rd-fab__queue-status--${order.status.toLowerCase()}`}
        >
          {INDUSTRIAL_ORDER_STATUS_LABELS[order.status] ?? order.status}
        </span>
      </header>
      <dl className="apx2rd-fab__queue-metrics">
        <div>
          <dt>Operação</dt>
          <dd>{INDUSTRIAL_OPERATION_TYPE_LABELS[order.operation_type] ?? order.operation_type}</dd>
        </div>
        <div>
          <dt>Quantidade</dt>
          <dd>{order.quantity}</dd>
        </div>
        <div>
          <dt>Pontos</dt>
          <dd>{getFabricationPoints(order.component_type as ChassisComponentCostKey)}</dd>
        </div>
      </dl>
    </article>
  )
}
