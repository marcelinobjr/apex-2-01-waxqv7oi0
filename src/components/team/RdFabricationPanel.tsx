import { useCallback, useEffect, useMemo, useState } from 'react'
import { FilterX } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Progress } from '@/components/ui/progress'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { formatCost, SPECIFICATION_FAMILY_LABELS } from '@/components/team/rdProjectsViews'
import { RdNewFabricationPanel } from '@/components/team/industrial/RdNewFabricationPanel'
import { RdFabricationConfirmDialog } from '@/components/team/industrial/RdFabricationConfirmDialog'
import { INDUSTRIAL_COMPONENT_TYPES, computeIndustrialCapacity } from '@/services/industrialPolicy'
import {
  createIndustrialOrderViaServer,
  fetchIndustrialActivation,
  getIndustrialOrderByIdempotencyKey,
  listIndustrialOrders,
  translateIndustrialPersistenceError,
  type IndustrialOrderRecord,
} from '@/services/industrialPersistence'
import {
  buildIndustrialOrderKey,
  INDUSTRIAL_PERSISTENCE_DISABLED_MESSAGE,
} from '@/services/industrialStates'
import type { RdFabricationRequestDraft } from '@/components/team/industrial/RdNewFabricationPanel'
import {
  INDUSTRIAL_ORDER_STATE_LABELS,
  INDUSTRIAL_OPERATION_LABELS,
  industrialOrderStateTone,
  toOrderState,
  type IndustrialQueueRowView,
} from '@/components/team/industrial/industrialLabels'
import type { ChassisComponentCostKey } from '@/config/economyComponentCosts'
import { careerService, type CareerRecord, type CareerStateRecord } from '@/services/career'

/**
 * APEX 2.01 — E4.1B — aba Fabricação (indicadores + fila + filtros + painel
 * lateral de nova fabricação).
 *
 * Contratos (E4.1A, v0.0.219): o painel deriva teamId/seasonYear internamente
 * via careerService.getCareerById/getCareerState — a página passa só careerId.
 * Os filtros afetam APENAS a exibição da fila: nunca alteram prioridade real,
 * autorizações nem os indicadores consolidados (que consideram sempre o
 * conjunto completo de ordens).
 */

export interface RdFabricationPanelProps {
  careerId: string
}

const OPERATION_FILTER_VALUES = ['FABRICATION', 'REVISION', 'EMERGENCY_FABRICATION'] as const
type OperationFilter = 'all' | (typeof OPERATION_FILTER_VALUES)[number]

const STATE_FILTER_VALUES = [
  'AGUARDANDO_AUTORIZACAO',
  'NA_FILA',
  'EM_EXECUCAO',
  'CONCLUIDA',
  'CANCELADA',
] as const
type StateFilter = 'all' | (typeof STATE_FILTER_VALUES)[number]

type FamilyFilter = 'all' | ChassisComponentCostKey

type ScreenState =
  | { kind: 'loading' }
  | { kind: 'disabled' }
  | { kind: 'ready' }
  | { kind: 'unavailable'; message: string }
  | { kind: 'error'; message: string }

export function RdFabricationPanel({ careerId }: RdFabricationPanelProps) {
  const [career, setCareer] = useState<CareerRecord | null>(null)
  const [careerState, setCareerState] = useState<CareerStateRecord | null>(null)
  const [orders, setOrders] = useState<IndustrialOrderRecord[] | null>(null)
  const [screen, setScreen] = useState<ScreenState>({ kind: 'loading' })

  const [familyFilter, setFamilyFilter] = useState<FamilyFilter>('all')
  const [operationFilter, setOperationFilter] = useState<OperationFilter>('all')
  const [stateFilter, setStateFilter] = useState<StateFilter>('all')

  // --- E4.2A — fluxo de solicitação (confirmação → serviço canônico) ---
  const [confirmDraft, setConfirmDraft] = useState<RdFabricationRequestDraft | null>(null)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)

  const load = useCallback(
    async (silent: boolean) => {
      if (!silent) setScreen({ kind: 'loading' })
      try {
        const [careerRow, stateRow, activation] = await Promise.all([
          careerService.getCareerById(careerId),
          careerService.getCareerState(careerId).catch(() => null),
          fetchIndustrialActivation(),
        ])
        setCareer(careerRow)
        setCareerState(stateRow)

        if (!activation?.enabled) {
          // Gate desativado (constante local + rota do backend): interface
          // visível, consultas de fila bloqueadas — sem dados fictícios.
          setOrders(null)
          setScreen({ kind: 'disabled' })
          return
        }

        const rows = await listIndustrialOrders({
          careerId,
          teamId: careerRow?.managed_team_id || undefined,
          seasonYear: careerRow?.current_year || undefined,
        })
        setOrders(rows)
        setScreen({ kind: 'ready' })
      } catch (err) {
        setOrders(null)
        setScreen({
          kind: 'error',
          message: translateIndustrialPersistenceError(err),
        })
      }
    },
    [careerId],
  )

  useEffect(() => {
    void load(false)
  }, [load])

  const teamId = career?.managed_team_id ?? ''
  const seasonYear = career?.current_year ?? 0

  // --- Indicadores consolidados (SEMPRE o conjunto completo de ordens) ---
  const indicators = useMemo(() => {
    if (screen.kind !== 'ready' || !orders || !teamId) {
      return {
        capacity: null,
        committedPoints: null,
        idlePoints: null,
        queueCount: null,
        runningCount: null,
      }
    }
    const capacity = computeIndustrialCapacity({ teamId, careerState })
    const queueOrders = orders.filter(
      (o) =>
        o.state === 'AGUARDANDO_AUTORIZACAO' || o.state === 'NA_FILA' || o.state === 'EM_EXECUCAO',
    )
    // Elegíveis ao próximo ciclo: autorizadas financeiramente e ainda na fila.
    const eligible = queueOrders.filter((o) => o.finance_state === 'AUTORIZADA')
    const pendingPoints = eligible.reduce(
      (sum, o) => sum + Math.max(0, (o.points_required ?? 0) - (o.points_consumed ?? 0)),
      0,
    )
    const committed = Math.min(pendingPoints, capacity)
    return {
      capacity,
      committedPoints: committed,
      idlePoints: Math.max(0, capacity - committed),
      queueCount: queueOrders.length,
      runningCount: orders.filter((o) => o.state === 'EM_EXECUCAO').length,
    }
  }, [orders, screen.kind, teamId, careerState])

  // --- Linhas de fila (apresentação) ---
  const queueRows: IndustrialQueueRowView[] = useMemo(() => {
    if (!orders) return []
    return orders.map((o) => {
      const familyKey = (o.component_type ?? null) as ChassisComponentCostKey | null
      const state = toOrderState(o.state) ?? 'NA_FILA'
      const required = o.points_required ?? 0
      const consumed = o.points_consumed ?? 0
      return {
        id: o.id,
        priority: o.queue_priority ?? 0,
        familyKey,
        familyLabel: familyKey ? (SPECIFICATION_FAMILY_LABELS[familyKey] ?? familyKey) : '—',
        imageUrl: '',
        versionLabel: o.specification_id || '—',
        operation: o.operation,
        operationLabel: INDUSTRIAL_OPERATION_LABELS[o.operation] ?? o.operation,
        quantityRequested: Math.max(1, o.quantity_requested ?? 1),
        quantityDelivered: o.quantity_completed ?? 0,
        totalCost:
          typeof o.total_cost_authorized === 'number' && o.total_cost_authorized > 0
            ? o.total_cost_authorized
            : null,
        pointsRequired: required,
        pointsConsumed: consumed,
        progressPct: required > 0 ? Math.min(100, Math.round((consumed / required) * 100)) : 0,
        forecastText: '',
        state,
        stateLabel: INDUSTRIAL_ORDER_STATE_LABELS[state] ?? o.state,
        stateTone: industrialOrderStateTone(state),
      }
    })
  }, [orders])

  // --- Filtros (apenas exibição — nunca prioridade real) ---
  const visibleRows = useMemo(() => {
    return queueRows.filter((row) => {
      if (familyFilter !== 'all' && row.familyKey !== familyFilter) return false
      if (operationFilter !== 'all' && row.operation !== operationFilter) return false
      if (stateFilter !== 'all' && row.state !== stateFilter) return false
      return true
    })
  }, [queueRows, familyFilter, operationFilter, stateFilter])

  const hasActiveFilter =
    familyFilter !== 'all' || operationFilter !== 'all' || stateFilter !== 'all'

  const clearFilters = () => {
    setFamilyFilter('all')
    setOperationFilter('all')
    setStateFilter('all')
  }

  // --- E4.2A — Solicitação de fabricação convencional --------------------------
  // Regras: servidor é a autoridade definitiva; nada é debitado/consumido
  // nesta etapa (ordem nasce em AGUARDANDO_AUTORIZACAO); a interface só
  // atualiza com dados persistidos retornados do servidor — nunca com ordens
  // fictícias/otimistas. Idempotência canônica: MESMA entrada (carreira,
  // equipe, temporada, FABRICATION, família, GP) ⇒ MESMA chave — duplo clique
  // e reenvio devolvem a MESMA ordem do servidor (índice UNIQUE do banco).

  const handleRequestSubmit = useCallback((draft: RdFabricationRequestDraft) => {
    setSubmitError(null)
    setConfirmDraft(draft)
    setConfirmOpen(true)
  }, [])

  const handleConfirmCancel = useCallback(() => {
    if (submitting) return
    setConfirmOpen(false)
    setConfirmDraft(null)
    setSubmitError(null)
  }, [submitting])

  const handleConfirmSubmit = useCallback(async () => {
    const draft = confirmDraft
    if (!draft || submitting) return

    setSubmitting(true)
    setSubmitError(null)
    try {
      const result = await createIndustrialOrderViaServer({
        careerId: draft.careerId,
        teamId: draft.teamId,
        seasonYear: draft.seasonYear,
        operation: 'FABRICATION',
        componentType: draft.family,
        specificationId: draft.specId,
        quantity: draft.quantity,
      })

      if (!result?.ok || !result.order) {
        // Resposta SEM ordem criada: nada foi persistido — trata como falha.
        setSubmitError(
          result?.noopReason
            ? `Solicitação não registrada pelo servidor: ${result.noopReason}.`
            : 'Solicitação não registrada pelo servidor. Tente novamente.',
        )
        return
      }

      // Sucesso (inclusive idempotente): a fila é revalidada EXCLUSIVAMENTE
      // com o estado persistido no servidor — a interface nunca insere a
      // ordem localmente antes da resposta.
      setConfirmOpen(false)
      setConfirmDraft(null)
      toast.success(
        result.idempotent
          ? 'Solicitação já registrada anteriormente — fila atualizada com o estado do servidor.'
          : 'Solicitação registrada — aguardando autorização financeira.',
      )
      await load(true)
    } catch (err) {
      // Falha: dados selecionados preservados; mensagem pt-BR (APEX-I18N-ERRORS).
      const baseMessage =
        err instanceof Error && err.message
          ? err.message
          : 'Falha ao registrar a solicitação de fabricação. Tente novamente.'
      // Timeout/resposta inconclusiva: consulta o estado PERSISTIDO pela
      // chave canônica antes de permitir nova tentativa.
      // Chave canônica idêntica à do servidor (buildIndustrialOrderKey) —
      // buildIndustrialOrderKey lança apenas com entrada inválida, o que
      // já teria falhado no createIndustrialOrderViaServer acima.
      const persistedKey = buildIndustrialOrderKey({
        careerId: draft.careerId,
        teamId: draft.teamId,
        seasonYear: draft.seasonYear,
        operation: 'FABRICATION',
        componentType: draft.family,
      })
      const persisted = await getIndustrialOrderByIdempotencyKey(persistedKey).catch(() => null)
      if (persisted) {
        setConfirmOpen(false)
        setConfirmDraft(null)
        toast.info(
          'Não foi possível confirmar a resposta, mas a solicitação já consta no servidor — fila atualizada com o estado persistido.',
        )
        await load(true)
        return
      }
      setSubmitError(baseMessage)
      toast.error(baseMessage)
    } finally {
      setSubmitting(false)
    }
  }, [confirmDraft, submitting, load])

  return (
    <div className="apx2rd-fab">
      {/* --- Indicadores (com gates off: "—" sem inventar valores) --- */}
      <section aria-label="Indicadores industriais" className="apx2rd-fab__indicators">
        <div className="apx2rd-fab__kpi">
          <dt>Capacidade prevista (próximo ciclo)</dt>
          <dd>{indicators.capacity !== null ? String(indicators.capacity) : '—'}</dd>
        </div>
        <div className="apx2rd-fab__kpi">
          <dt>Capacidade comprometida (próximo ciclo)</dt>
          <dd>{indicators.committedPoints !== null ? String(indicators.committedPoints) : '—'}</dd>
        </div>
        <div className="apx2rd-fab__kpi">
          <dt>Capacidade ociosa (próximo ciclo)</dt>
          <dd>{indicators.idlePoints !== null ? String(indicators.idlePoints) : '—'}</dd>
        </div>
        <div className="apx2rd-fab__kpi">
          <dt>Ordens na fila</dt>
          <dd>{indicators.queueCount !== null ? String(indicators.queueCount) : '—'}</dd>
        </div>
        <div className="apx2rd-fab__kpi">
          <dt>Ordens em execução</dt>
          <dd>{indicators.runningCount !== null ? String(indicators.runningCount) : '—'}</dd>
        </div>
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
              {OPERATION_FILTER_VALUES.map((key) => (
                <SelectItem key={key} value={key}>
                  {INDUSTRIAL_OPERATION_LABELS[key]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="apx2rd-fab__filter-field">
          <Label htmlFor="apx2rd-fab-filter-state">Status</Label>
          <Select value={stateFilter} onValueChange={(v) => setStateFilter(v as StateFilter)}>
            <SelectTrigger id="apx2rd-fab-filter-state" className="apx2rd-fab__filter-trigger">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos</SelectItem>
              {STATE_FILTER_VALUES.map((key) => (
                <SelectItem key={key} value={key}>
                  {INDUSTRIAL_ORDER_STATE_LABELS[key]}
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
            {visibleRows.length} de {queueRows.length} ordens
          </span>
        </div>
      </section>

      {/* --- Fila (esquerda) + painel de nova fabricação (direita) --- */}
      <div className="apx2rd-fab__workbench">
        <section aria-label="Fila de produção" className="apx2rd-fab__queue">
          {screen.kind === 'loading' && (
            <p className="apx2rd-fab__note">Consultando fila de produção…</p>
          )}

          {screen.kind === 'disabled' && (
            <div className="apx2rd-state apx2rd-state--disabled" role="status">
              <p className="apx2rd-state__title">Sistema industrial desativado</p>
              <p className="apx2rd-state__text">
                {INDUSTRIAL_PERSISTENCE_DISABLED_MESSAGE} Consultas bloqueadas pelo backend — nenhum
                dado fictício é exibido.
              </p>
            </div>
          )}

          {screen.kind === 'unavailable' && (
            <div className="apx2rd-state apx2rd-state--disabled" role="status">
              <p className="apx2rd-state__title">Fila temporariamente indisponível</p>
              <p className="apx2rd-state__text">
                {'message' in screen ? screen.message : INDUSTRIAL_PERSISTENCE_DISABLED_MESSAGE}
              </p>
            </div>
          )}

          {screen.kind === 'error' && (
            <div className="apx2rd-state apx2rd-state--error" role="alert">
              <p className="apx2rd-state__title">Fila indisponível</p>
              <p className="apx2rd-state__text">{screen.message}</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="apx2rd-state__retry"
                onClick={() => void load(false)}
              >
                Tentar novamente
              </Button>
            </div>
          )}

          {screen.kind === 'ready' && visibleRows.length === 0 && (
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

          {screen.kind === 'ready' &&
            visibleRows.map((row) => <QueueOrderCard key={row.id} row={row} />)}
        </section>

        <RdNewFabricationPanel
          careerId={careerId}
          teamId={teamId || null}
          seasonYear={seasonYear > 0 ? seasonYear : null}
          projectedCapacity={indicators.capacity}
          queuePendingPoints={indicators.committedPoints}
          gateDisabled={screen.kind === 'disabled' || screen.kind === 'loading'}
          careerState={careerState}
          onRequestSubmit={handleRequestSubmit}
        />
      </div>

      <RdFabricationConfirmDialog
        open={confirmOpen}
        onOpenChange={(open) => {
          if (!open) handleConfirmCancel()
        }}
        familyLabel={confirmDraft?.familyLabel ?? ''}
        imageUrl={confirmDraft?.imageUrl ?? null}
        specLabel={confirmDraft ? `${confirmDraft.specVersionLabel} — liberada` : ''}
        quantity={confirmDraft?.quantity ?? 0}
        unitCost={confirmDraft?.unitCost ?? 0}
        totalCost={confirmDraft?.totalCost ?? 0}
        totalPoints={confirmDraft?.totalPoints ?? 0}
        forecastText={confirmDraft?.forecastText ?? null}
        submitting={submitting}
        errorMessage={submitError}
        onConfirm={() => void handleConfirmSubmit()}
        onBack={handleConfirmCancel}
      />
    </div>
  )
}

function QueueOrderCard({ row }: { row: IndustrialQueueRowView }) {
  return (
    <article className="apx2rd-fab__queue-card">
      <header className="apx2rd-fab__queue-head">
        <span className="apx2rd-fab__queue-family">{row.familyLabel}</span>
        <span className={`apx2rd-fab__queue-status ${row.stateTone}`}>{row.stateLabel}</span>
      </header>
      <dl className="apx2rd-fab__queue-metrics">
        <div>
          <dt>Operação</dt>
          <dd>{row.operationLabel}</dd>
        </div>
        <div>
          <dt>Quantidade</dt>
          <dd>
            {row.quantityDelivered}/{row.quantityRequested}
          </dd>
        </div>
        <div>
          <dt>Pontos</dt>
          <dd>
            {row.pointsConsumed}/{row.pointsRequired}
          </dd>
        </div>
        <div>
          <dt>Custo autorizado</dt>
          <dd>{row.totalCost !== null ? formatCost(row.totalCost) : '—'}</dd>
        </div>
        <div>
          <dt>Prioridade</dt>
          <dd>{row.priority}</dd>
        </div>
      </dl>
      <Progress value={row.progressPct} aria-label={`Progresso da ordem ${row.id}`} />
    </article>
  )
}

export default RdFabricationPanel
