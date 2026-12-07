import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Loader2, Lock, RefreshCw } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { cn } from '@/lib/utils'
import {
  formatCost,
  SPECIFICATION_FAMILY_LABELS,
  technicalImageUrl,
} from '@/components/team/rdProjectsViews'
import { INDUSTRIAL_COMPONENT_TYPES, computeIndustrialCapacity } from '@/services/industrialPolicy'
import { resolveTeamFacilityLevel } from '@/services/facilityLevelService'
import { careerService, type CareerRecord, type CareerStateRecord } from '@/services/career'
import { INDUSTRIAL_PERSISTENCE_DISABLED_MESSAGE } from '@/services/industrialStates'
import {
  IndustrialPersistenceError,
  fetchIndustrialActivation,
  listIndustrialCycleReceipts,
  listIndustrialOrders,
  translateIndustrialPersistenceError,
  type IndustrialActivationState,
  type IndustrialOrderRecord,
} from '@/services/industrialPersistence'
import {
  INDUSTRIAL_OPERATION_LABELS,
  INDUSTRIAL_ORDER_STATE_LABELS,
  industrialOrderStateTone,
  isQueueState,
} from '@/components/team/industrial/industrialLabels'

/**
 * APEX 2.01 — E4.1A — INTERFACE INDUSTRIAL (parte 1: indicadores + fila).
 *
 * Substitui o conteúdo provisório da aba Fabricação (/equipe/projetos) pelos
 * indicadores industriais e pela fila de produção REAL da equipe (pág. 7 do
 * documento visual aprovado). Sem ações operacionais, sem filtros e sem painel
 * de nova fabricação (E4.1B). Nenhum dado fictício: o que não existe no
 * serviço aparece como indisponível (—).
 *
 * A página irmã (TeamProjectsPage) entrega apenas `careerId` — o escopo
 * (teamId/seasonYear) é derivado AQUI da própria carreira, pela via canônica
 * (careerService.getCareerById + getCareerState), nunca inventado.
 */

type PanelPhase = 'loading' | 'error' | 'ready'

interface RdFabricationPanelProps {
  careerId: string
}

const TONE_BADGE_CLASSES: Record<string, string> = {
  'is-success': 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
  'is-info': 'bg-cyan-500/15 text-cyan-300 border-cyan-500/40',
  'is-neutral': 'bg-slate-500/15 text-slate-300 border-slate-500/40',
  'is-warning': 'bg-amber-500/15 text-amber-300 border-amber-500/40',
  'is-danger': 'bg-red-500/15 text-red-300 border-red-500/40',
}

function IndicatorCard({
  label,
  value,
  hint,
  valueClass,
}: {
  label: string
  value: string
  hint?: string
  valueClass?: string
}) {
  return (
    <Card>
      <CardContent className="space-y-1 p-3">
        <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
          {label}
        </p>
        <p className={cn('text-2xl font-semibold tabular-nums', valueClass)}>{value}</p>
        {hint && <p className="text-[11px] leading-snug text-muted-foreground">{hint}</p>}
      </CardContent>
    </Card>
  )
}

function OrderRow({ order, position }: { order: IndustrialOrderRecord; position: number }) {
  const familyLabel = SPECIFICATION_FAMILY_LABELS[order.component_type] ?? order.component_type
  const isIndustrialFamily = (INDUSTRIAL_COMPONENT_TYPES as readonly string[]).includes(
    order.component_type,
  )
  const imageUrl = isIndustrialFamily ? technicalImageUrl(order.component_type) : null
  const stateLabel = INDUSTRIAL_ORDER_STATE_LABELS[order.state] ?? order.state
  const stateTone = industrialOrderStateTone(order.state)
  const operationLabel = INDUSTRIAL_OPERATION_LABELS[order.operation] ?? order.operation
  const progressPct =
    order.points_required > 0
      ? Math.min(100, Math.round((order.points_consumed / order.points_required) * 100))
      : order.state === 'CONCLUIDA'
        ? 100
        : 0

  return (
    <article className="flex flex-col gap-3 rounded-md border border-border bg-card p-3 md:flex-row md:items-center">
      <div className="flex items-center gap-3 md:w-36 md:flex-col md:items-start">
        <span
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-cyan-500/40 bg-cyan-500/10 text-xs font-semibold text-cyan-300"
          title={`Prioridade ${order.queue_priority}`}
        >
          {position}
        </span>
        {imageUrl ? (
          <img
            src={imageUrl}
            alt={`Imagem técnica — ${familyLabel}`}
            width={112}
            height={80}
            loading="lazy"
            className="h-20 w-32 rounded object-contain object-center"
          />
        ) : (
          <div
            className="flex h-20 w-32 items-center justify-center rounded border border-border bg-muted text-[10px] text-muted-foreground"
            aria-hidden="true"
          >
            sem imagem técnica
          </div>
        )}
      </div>
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <h4 className="text-sm font-semibold text-amber-300">{familyLabel}</h4>
          <span className="text-xs text-muted-foreground">{operationLabel}</span>
          <Badge variant="outline" className={cn('text-[11px]', TONE_BADGE_CLASSES[stateTone])}>
            {stateLabel}
          </Badge>
        </div>
        <p className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <span>
            Versão:{' '}
            <span className="text-foreground">
              {order.specification_id ? `#${order.specification_id.slice(0, 8)}` : '—'}
            </span>
          </span>
          <span>
            Unidades:{' '}
            <span className="text-foreground tabular-nums">
              {order.quantity_completed}/{order.quantity_requested}
            </span>
          </span>
          <span>
            Custo:{' '}
            <span className="text-foreground tabular-nums">
              {order.total_cost_authorized > 0 ? formatCost(order.total_cost_authorized) : '—'}
            </span>
          </span>
          <span>
            Pontos:{' '}
            <span className="text-foreground tabular-nums">
              {order.points_consumed}/{order.points_required}
            </span>
          </span>
        </p>
        <Progress value={progressPct} aria-label={`Progresso da ordem ${familyLabel}`} />
      </div>
    </article>
  )
}

export function RdFabricationPanel({ careerId }: RdFabricationPanelProps) {
  const [phase, setPhase] = useState<PanelPhase>('loading')
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [activation, setActivation] = useState<IndustrialActivationState | null>(null)
  const [orders, setOrders] = useState<IndustrialOrderRecord[] | null>(null)
  const [historicalCapacity, setHistoricalCapacity] = useState<number | null>(null)
  const [careerScope, setCareerScope] = useState<{
    career: CareerRecord | null
    careerState: CareerStateRecord | null
  } | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  const load = useCallback(async () => {
    setPhase('loading')
    setErrorMessage(null)
    try {
      const act = await fetchIndustrialActivation()
      setActivation(act)

      if (!act.enabled) {
        // Gate desativado: a tela permanece visível para avaliação visual, mas
        // nenhuma consulta é feita — indicadores e fila ficam indisponíveis (—).
        setOrders(null)
        setHistoricalCapacity(null)
        setCareerScope(null)
        setPhase('ready')
        return
      }

      // Escopo canônico da carreira (dono validado pelo serviço).
      let career: CareerRecord | null = null
      let careerState: CareerStateRecord | null = null
      try {
        career = await careerService.getCareerById(careerId)
        careerState = await careerService.getCareerState(careerId)
      } catch {
        career = null
        careerState = null
      }
      setCareerScope({ career, careerState })

      const teamId = career?.managed_team_id
      const seasonYear = career?.current_year

      if (!career || !teamId || typeof seasonYear !== 'number') {
        // Escopo incompleto: indicadores de fila ficam indisponíveis (—).
        setOrders(null)
        setHistoricalCapacity(null)
      } else {
        const [rows, receipts] = await Promise.all([
          listIndustrialOrders({
            careerId,
            teamId,
            seasonYear,
            sort: 'queue_priority,-created',
          }),
          listIndustrialCycleReceipts({ careerId, teamId, seasonYear }).catch(() => null),
        ])
        setOrders(rows)
        setHistoricalCapacity(receipts && receipts.length > 0 ? receipts[0].capacity_points : null)
      }
      setPhase('ready')
    } catch (err) {
      setErrorMessage(
        err instanceof IndustrialPersistenceError
          ? err.message
          : translateIndustrialPersistenceError(err),
      )
      setPhase('error')
    }
  }, [careerId])

  useEffect(() => {
    void load()
  }, [load, reloadKey])

  const teamId = careerScope?.career?.managed_team_id ?? null
  const projectedCapacity = useMemo(() => {
    if (!teamId) return null
    return computeIndustrialCapacity({
      teamId,
      careerState: careerScope?.careerState ?? null,
      career: careerScope?.career ? { managed_team_id: careerScope.career.managed_team_id } : null,
    })
  }, [teamId, careerScope])

  const capacityHint = useMemo(() => {
    if (!teamId) return 'Prevista: 2 + fábrica + estrutura · Equipe não identificada'
    const factory = resolveTeamFacilityLevel(
      teamId,
      'factory',
      careerScope?.careerState ?? null,
      careerScope?.career ?? null,
    )
    const industrial = resolveTeamFacilityLevel(
      teamId,
      'industrialStructure',
      careerScope?.careerState ?? null,
      careerScope?.career ?? null,
    )
    const historical =
      historicalCapacity !== null ? ` · Histórica (último ciclo): ${historicalCapacity}` : ''
    return `Fábrica ${factory} + Estrutura Industrial ${industrial} + 2${historical}`
  }, [teamId, careerScope, historicalCapacity])

  const queueOrders = useMemo(() => (orders ?? []).filter((o) => isQueueState(o.state)), [orders])
  const pendingPoints = useMemo(() => {
    if (!orders) return null
    return queueOrders.reduce(
      (acc, o) => acc + Math.max(0, o.points_required - o.points_consumed),
      0,
    )
  }, [orders, queueOrders])
  const waitingCount = orders ? queueOrders.filter((o) => o.state !== 'EM_EXECUCAO').length : null
  const runningCount = orders ? queueOrders.filter((o) => o.state === 'EM_EXECUCAO').length : null
  const closedCount = orders
    ? orders.filter((o) => o.state === 'CONCLUIDA' || o.state === 'CANCELADA').length
    : 0

  const gateDisabled = activation !== null && !activation.enabled

  if (phase === 'loading') {
    return (
      <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground" role="status">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        Carregando dados industriais da equipe…
      </div>
    )
  }

  if (phase === 'error') {
    return (
      <div className="space-y-3 rounded-md border border-red-500/40 bg-red-500/10 p-4" role="alert">
        <p className="flex items-center gap-2 text-sm font-semibold text-red-300">
          <AlertTriangle className="h-4 w-4" aria-hidden="true" />
          Falha de comunicação com o servidor industrial
        </p>
        <p className="text-sm text-red-200/90">{errorMessage}</p>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => setReloadKey((k) => k + 1)}
        >
          <RefreshCw className="mr-2 h-3.5 w-3.5" aria-hidden="true" />
          Tentar novamente
        </Button>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <header className="space-y-1">
        <h3 className="text-lg font-semibold text-amber-300">Centro industrial</h3>
        <p className="text-sm text-muted-foreground">
          Capacidade produtiva e fila de ordens reais da equipe. Nenhuma ação operacional nesta
          etapa — a fila é somente leitura.
        </p>
      </header>

      {gateDisabled && (
        <div
          className="rounded-md border border-amber-500/40 bg-amber-500/10 p-4"
          role="status"
          aria-live="polite"
        >
          <p className="flex items-center gap-2 text-sm font-semibold text-amber-300">
            <Lock className="h-4 w-4" aria-hidden="true" />
            Sistema industrial desativado
          </p>
          <p className="mt-1 text-xs text-amber-200/90">
            {activation?.reason || INDUSTRIAL_PERSISTENCE_DISABLED_MESSAGE}
          </p>
        </div>
      )}

      <section aria-label="Indicadores industriais" className="space-y-2">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <IndicatorCard
            label="Capacidade por GP"
            value={gateDisabled || projectedCapacity === null ? '—' : String(projectedCapacity)}
            hint={gateDisabled ? 'Indisponível com o sistema desativado' : capacityHint}
            valueClass="text-cyan-300"
          />
          <IndicatorCard
            label="Pontos industriais pendentes"
            value={pendingPoints !== null ? String(pendingPoints) : '—'}
            hint={
              pendingPoints !== null
                ? 'Soma dos pontos restantes das ordens ativas'
                : 'Fila não consultável'
            }
            valueClass="text-amber-300"
          />
          <IndicatorCard
            label="Ordens em fila"
            value={waitingCount !== null ? String(waitingCount) : '—'}
            hint={
              waitingCount !== null ? 'Aguardando autorização ou na fila' : 'Fila não consultável'
            }
            valueClass="text-slate-200"
          />
          <IndicatorCard
            label="Ordens em execução"
            value={runningCount !== null ? String(runningCount) : '—'}
            hint={
              runningCount !== null ? 'Consumindo capacidade neste ciclo' : 'Fila não consultável'
            }
            valueClass="text-emerald-300"
          />
        </div>
      </section>

      <section aria-label="Fila de produção" className="space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h4 className="text-sm font-semibold uppercase tracking-wide text-amber-300">
            Fila de produção
          </h4>
          {closedCount > 0 && (
            <p className="text-[11px] text-muted-foreground">
              {closedCount} ordem(ens) concluída(s)/cancelada(s) nesta temporada
            </p>
          )}
        </div>

        {gateDisabled ? (
          <p className="rounded-md border border-border bg-card p-4 text-sm text-muted-foreground">
            Fila indisponível — o sistema industrial está desativado para esta instalação.
          </p>
        ) : orders === null ? (
          <p className="rounded-md border border-border bg-card p-4 text-sm text-muted-foreground">
            Dados industriais indisponíveis para esta carreira — equipe ou temporada não
            identificadas.
          </p>
        ) : queueOrders.length === 0 ? (
          <p className="rounded-md border border-border bg-card p-4 text-sm text-muted-foreground">
            Fila industrial vazia — nenhuma ordem de fabricação ou revisão ativa para esta
            temporada.
          </p>
        ) : (
          <div className="space-y-2">
            {queueOrders.map((order, index) => (
              <OrderRow key={order.id} order={order} position={index + 1} />
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
