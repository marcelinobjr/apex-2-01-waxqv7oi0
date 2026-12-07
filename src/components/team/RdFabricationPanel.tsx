import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Banknote,
  CircleDollarSign,
  Factory,
  Gauge,
  Layers,
  Loader2,
  Lock,
  RefreshCw,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { formatCost } from '@/components/team/rdProjectsViews'
import { RdNewFabricationPanel } from '@/components/team/industrial/RdNewFabricationPanel'
import { RdFabricationConfirmDialog } from '@/components/team/industrial/RdFabricationConfirmDialog'
import { RdFabricationAuthorizeDialog } from '@/components/team/industrial/RdFabricationAuthorizeDialog'
import { RdFabricationCancelDialog } from '@/components/team/industrial/RdFabricationCancelDialog'
import { RdFabricationOrderDetailsDialog } from '@/components/team/industrial/RdFabricationOrderDetailsDialog'
import { RdEmergencyFabricationConfirmDialog } from '@/components/team/industrial/RdEmergencyFabricationConfirmDialog'
import type { RdEmergencySelection } from '@/components/team/industrial/RdNewFabricationPanel'
import {
  buildEmergencyWindowFacts,
  deriveEmergencyGpId,
  pickCurrentEvent,
} from '@/services/emergencyFabricationContext'
import type { EmergencyWindowFacts } from '@/services/emergencyFabricationAvailability'
import {
  EMERGENCY_SUCCESS_REFRESH_FAILED_MESSAGE,
  indeterminateResolution,
  resolveEmergencyGpLimit,
} from '@/services/emergencyFabricationGuard'
import {
  buildEmergencyIdempotencyKey,
  RECONCILE_ABSENT_MESSAGE,
  RECONCILE_CONCLUDED_MESSAGE,
  RECONCILE_INDETERMINATE_MESSAGE,
  reconcileEmergencyFabrication,
} from '@/services/emergencyReconciliation'
import {
  authorizeActionLabel,
  cancelAuthorizedKicker,
  cancelUnpaidKicker,
  stateLabelForOperation,
  toOperationKind,
} from '@/components/team/industrial/industrialOperationLabels'
import {
  INDUSTRIAL_ORDER_STATE_LABELS,
  buildOperationLabel,
  toOrderState,
  type IndustrialOrderHistoryEventView,
  type IndustrialOrderState,
} from '@/components/team/industrial/industrialLabels'
import {
  INDUSTRIAL_LOAD_FAILED_MESSAGE,
  INDUSTRIAL_PERSISTENCE_DISABLED_MESSAGE,
  INDUSTRIAL_SYNC_FAILED_MESSAGE,
  isIndustrialPersistenceEnabled,
} from '@/services/industrialStates'
import {
  authorizeIndustrialOrderViaServer,
  cancelIndustrialOrderViaServer,
  createIndustrialOrderViaServer,
  getIndustrialOrderByIdempotencyKey,
  listIndustrialOrders,
  requestEmergencyFabrication,
} from '@/services/industrialPersistence'
import type { RdFabricationRequestDraft } from '@/components/team/industrial/RdNewFabricationPanel'
import { buildIndustrialOrderKey } from '@/services/industrialStates'
import { calculateEffectiveAvailableCash } from '@/services/rookieQuotaDebtLiquidationService'
import { careerService, type CareerStateRecord } from '@/services/career'
import type { ChassisComponentCostKey } from '@/config/economyComponentCosts'
import { INDUSTRIAL_COMPONENT_TYPES } from '@/services/industrialPolicy'
import type { IndustrialOrderRecord } from '@/services/industrialPersistence'

/**
 * APEX 2.01 — E4.2B + E4.3A-R1 — AUTORIZAÇÃO FINANCEIRA E CANCELAMENTO.
 *
 * Ações por estado nos cards da fila (QueueOrderCard) sobre a base E4.1B/E4.2A.
 * O fluxo financeiro usa EXCLUSIVAMENTE os endpoints canônicos do servidor
 * (authorizeIndustrialOrderViaServer / cancelIndustrialOrderViaServer):
 * débito integral, estorno integral, recomposição de teto, recibos,
 * idempotência e atomicidade são SEMPRE do servidor. Nenhum lançamento
 * financeiro no frontend; nenhum consumo de capacidade na autorização; nenhuma
 * unidade produzida antecipadamente.
 *
 * Fluxo E4.2A: o painel lateral (RdNewFabricationPanel) envia o rascunho pelo
 * onRequestSubmit; a tela-mãe abre o RdFabricationConfirmDialog e registra a
 * ordem EXCLUSIVAMENTE via createIndustrialOrderViaServer (idempotência pela
 * chave canônica buildIndustrialOrderKey — mesma entrada ⇒ mesma ordem;
 * resposta inconclusiva reconsulta o estado persistido e nunca gera nova
 * chave; nenhuma inserção otimista na fila).
 *
 * Proteção contra duplicidade: um único guard (busyAction) processa criação,
 * autorização E cancelamento — nunca simultâneos; todas as ações ficam
 * desabilitadas durante o processamento; a resposta inconclusiva reconsulta o
 * estado persistido pela chave canônica buildIndustrialOrderKey (identidade da
 * operação original preservada, nenhuma nova chave gerada, nova tentativa
 * incompatível bloqueada). Sucesso financeiro só é declarado com confirmação do
 * servidor; saldo exibido apenas quando comprovado
 * (calculateEffectiveAvailableCash sobre o careerState real — nunca saldo bruto
 * ou fictício).
 *
 * E4.3A-R1 — o bloqueio que esta rodada removeu: confirmAuthorize e
 * confirmCancel enviavam `operation: 'FABRICATION'` FIXO. O servidor procura a
 * ordem pela operação informada; com 'FABRICATION' ele nunca encontrava uma
 * ordem de REVISION e recusava — a revisão ficava presa em
 * AGUARDANDO_AUTORIZACAO para sempre, e ninguém conseguia cancelá-la. Agora a
 * operação vem da ORDEM persistida, e a unidade física vai junto.
 *
 * GATES — com INDUSTRIAL_ORDERS_ENABLED / RD_SPECIFICATIONS_ENABLED = false a
 * interface permanece visível, TODAS as ações operacionais ficam
 * DESABILITADAS, nenhuma chamada de autorização/cancelamento parte do cliente
 * e nenhum débito/estorno pode ocorrer.
 */

/* ====================== FORMA DA ORDEM NA INTERFACE ====================== */

/** Ordem industrial na forma de apresentação (campos tolerantes, pt-BR). */
export interface IndustrialOrderView {
  id: string
  idempotencyKey: string
  state: IndustrialOrderState
  operation: string
  family: string
  familyLabel: string
  specLabel: string
  quantityRequested: number
  quantityDelivered: number
  unitCost: number | null
  totalCost: number | null
  pointsRequired: number
  pointsConsumed: number
  requestGpId: string
  /**
   * E4-RF — ESCOPO PERSISTIDO DA ORDEM.
   *
   * O limite emergencial é por EQUIPE e GP, e o guard agora avalia o escopo
   * explicitamente (não mais por fila pré-filtrada). Para isso a view precisa
   * carregar o escopo que vem de industrial_orders. Vazio quando o registro não
   * trouxer o campo — e aí o guard devolve INDETERMINADO, nunca "livre".
   */
  careerId: string
  teamId: string
  seasonYear: number | null
  /** E4.3A-R1: unidade física (revisão). Vazio quando não houver no registro. */
  physicalUnitId: string
  cancelReason: string | null
  history: IndustrialOrderHistoryEventView[]
  updated: string | null
}

/** Converte o registro persistido (snake_case) para a forma de exibição. */
export function industrialOrderToUi(order: Record<string, unknown>): IndustrialOrderView {
  const state = toOrderState(order.state)
  const history = Array.isArray(order.history)
    ? (order.history as IndustrialOrderHistoryEventView[])
    : []
  const numberAt = (key: string): number | null => {
    const value = order[key]
    return typeof value === 'number' && Number.isFinite(value) ? value : null
  }
  const stringAt = (key: string): string => {
    const value = order[key]
    return typeof value === 'string' ? value : ''
  }
  return {
    id: String(order.id ?? ''),
    idempotencyKey: stringAt('idempotency_key'),
    state: state ?? 'NA_FILA',
    operation: stringAt('operation') || 'FABRICATION',
    family: stringAt('component_type'),
    familyLabel: stringAt('component_label') || stringAt('component_type') || 'Família',
    specLabel: stringAt('specification_label') || stringAt('specification_id'),
    quantityRequested: numberAt('quantity_requested') ?? 0,
    quantityDelivered: numberAt('quantity_completed') ?? 0,
    unitCost: numberAt('unit_cost_authorized'),
    totalCost: numberAt('total_cost_authorized'),
    pointsRequired: numberAt('points_required') ?? 0,
    pointsConsumed: numberAt('points_consumed') ?? 0,
    requestGpId: stringAt('request_gp_id'),
    careerId: stringAt('career_id'),
    teamId: stringAt('team_id'),
    seasonYear: numberAt('season_year'),
    physicalUnitId: stringAt('physical_unit_id'),
    cancelReason:
      (typeof order.cancel_reason === 'string' && order.cancel_reason) ||
      history.find((event) => event.kind === 'ORDER_CANCELLED')?.description ||
      null,
    history,
    updated: typeof order.updated === 'string' ? order.updated : null,
  }
}

/* ====================== PROTEÇÃO CONTRA DUPLICIDADE ====================== */

const INCONCLUSIVE_SERVER_MESSAGE =
  'Resposta inconclusiva do servidor. A identidade da operação original foi preservada — ' +
  'o estado persistido da ordem foi reconsultado pela chave canônica e uma nova tentativa ' +
  'incompatível permanece bloqueada até a confirmação do servidor.'

/** Operação em curso — criar, autorizar e cancelar nunca simultâneos. */
export type BusyAction = 'create' | 'authorize' | 'cancel' | 'emergency' | null

/* ============================== COMPONENTE ============================== */

export interface RdFabricationPanelProps {
  careerId: string
}

export function RdFabricationPanel({ careerId }: RdFabricationPanelProps) {
  const gateEnabled = isIndustrialPersistenceEnabled()
  const gateDisabled = !gateEnabled

  const [loading, setLoading] = useState(!gateDisabled)
  const [orders, setOrders] = useState<IndustrialOrderView[]>([])
  const [loadError, setLoadError] = useState<string | null>(null)
  /**
   * E4.3B.2c.4 — ERRO DE SINCRONIZAÇÃO, SEPARADO DO ERRO DE CARGA.
   *
   * Antes, QUALQUER falha em `load` caía no mesmo `catch` e exibia
   * "O novo modelo de ordens industriais ainda não está ativo nesta temporada"
   * — que é a mensagem do GATE, não de rede. Um jogador com os gates ABERTOS
   * via uma mensagem sugerindo funcionalidade desativada quando o problema era
   * conexão. Agora:
   *   - `loadError` → falha que impede saber se existe fila (bloqueia tudo);
   *   - `syncError` → falha ao APENAS atualizar uma fila já conhecida (mostra
   *                   faixa de aviso e MANTÉM os dados na tela).
   */
  const [syncError, setSyncError] = useState<string | null>(null)
  const [careerState, setCareerState] = useState<CareerStateRecord | null>(null)
  const [teamId, setTeamId] = useState<string | null>(null)
  const [seasonYear, setSeasonYear] = useState<number | null>(null)

  // E4.2B — processamento exclusivo: um guard para autorizar E cancelar.
  const [busyAction, setBusyAction] = useState<BusyAction>(null)
  const [flowError, setFlowError] = useState<string | null>(null)
  const [inconclusive, setInconclusive] = useState(false)

  const [authorizeOrder, setAuthorizeOrder] = useState<IndustrialOrderView | null>(null)
  const [cancelOrder, setCancelOrder] = useState<IndustrialOrderView | null>(null)
  const [detailsOrder, setDetailsOrder] = useState<IndustrialOrderView | null>(null)

  // E4.3B.2a — seleção da fabricação emergencial para o diálogo de revisão.
  // Estado apenas VISUAL: nenhuma chamada operacional nesta etapa.
  const [emergencySelection, setEmergencySelection] = useState<RdEmergencySelection | null>(null)
  /** GP corrente derivado do calendário (R<n>) — exigido pelo servidor. */
  const [emergencyGpId, setEmergencyGpId] = useState<string | null>(null)
  /**
   * E4.3B.2c.2 — janela operacional derivada do MESMO evento que originou o
   * GP. Antes ficava `window={null}` no diálogo, o que forçava a condição de
   * janela para "a verificar" em toda operação e impedia o custo ser afirmado.
   */
  const [emergencyWindow, setEmergencyWindow] = useState<EmergencyWindowFacts | null>(null)
  /** Resultado da confirmação enviado ao diálogo (sucesso ou recusa). */
  const [emergencyFeedback, setEmergencyFeedback] = useState<string | null>(null)
  /**
   * E4.3B.2c.3 — CHAVE DE IDEMPOTÊNCIA PRESERVADA.
   * Quando uma tentativa termina em resultado desconhecido, guardamos a chave
   * usada. A próxima tentativa REUSA a MESMA chave: se a transação anterior
   * comitou, o servidor devolve os registros originais (idempotent: true) em
   * vez de debitar de novo. Com uma chave nova, o servidor trataria como
   * operação nova e o segundo débito aconteceria.
   */
  const [preservedKey, setPreservedKey] = useState<string | null>(null)
  /** Escopo da chave preservada — trocar de GP/família invalida o reuso. */
  const [preservedScope, setPreservedScope] = useState<string | null>(null)
  /**
   * Resultado INDETERMINADO ainda não resolvido: enquanto true, a confirmação
   * fica bloqueada. Só sai por reconciliação que prove CONCLUIDA ou AUSENTE.
   */
  const [indeterminate, setIndeterminate] = useState(false)

  // Filtros de exibição (E4.1B) — afetam apenas a apresentação.
  const [stateFilter, setStateFilter] = useState<'ALL' | IndustrialOrderState>('ALL')
  const [operationFilter, setOperationFilter] = useState<string>('ALL')

  /** Carga/revalidação da fila — preserva os filtros selecionados. */
  const load = useCallback(
    async (preserveFilters = true) => {
      if (gateDisabled) return
      setLoading(true)
      setLoadError(null)
      try {
        // A temporada da carreira vem de career.current_year (CareerStateRecord
        // não possui season_year) — fonte canônica da E4.1B.
        const [career, state] = await Promise.all([
          careerService.getCareerById(careerId),
          careerService.getCareerState(careerId),
        ])
        const nextTeamId = career?.managed_team_id ?? null
        const nextSeasonYear =
          typeof career?.current_year === 'number' && career.current_year > 0
            ? career.current_year
            : null
        setTeamId(nextTeamId)
        setSeasonYear(nextSeasonYear)
        if (!nextTeamId || typeof nextSeasonYear !== 'number') {
          setOrders([])
          setLoadError('Equipe ou temporada da carreira não identificadas.')
          return
        }
        setCareerState(state)

        // E4.3B.2b — GP corrente para o request_gp_id. O servidor deriva o GP
        // efetivo do evento corrente (status != COMPLETED) e RECUSA qualquer
        // outro; aqui só reproduzimos a mesma leitura para o cliente pedir o
        // certo. Se nada for derivável, o id fica nulo e a ação não habilita.
        try {
          const pbMod = await import('@/lib/pocketbase/client')
          const events = await pbMod.default.collection('season_events').getFullList({
            filter: `career_id = "${careerId}"`,
            sort: 'round',
          })
          const corrente = pickCurrentEvent({
            events: events as unknown as Array<{
              round: number
              status: string
              results?: unknown
            }>,
            currentRound: null,
          })
          setEmergencyGpId(deriveEmergencyGpId(corrente))
          setEmergencyWindow(buildEmergencyWindowFacts({ event: corrente }))
        } catch {
          setEmergencyGpId(null)
          setEmergencyWindow(null)
        }

        // Fila completa do escopo (ativas + concluídas/canceladas para
        // detalhes/histórico) — consulta de leitura isolada por dono.
        const rows = await listIndustrialOrders({
          careerId,
          teamId: nextTeamId,
          seasonYear: nextSeasonYear,
        })
        setOrders(rows.map((row) => industrialOrderToUi(row as unknown as Record<string, unknown>)))
        setSyncError(null)
      } catch {
        // E4.3B.2c.4 — DISTINGUIR CARGA DE RE-SINCRONIZAÇÃO.
        // Com uma fila já em tela, a falha é de SINCRONIZAÇÃO: mantemos os
        // dados e avisamos. Sem nada em tela, a falha impede trabalhar e aí
        // `loadError` bloqueia. A mensagem do GATE só aparece com o gate
        // desligado — antes ela era exibida para QUALQUER falha, inclusive
        // de rede, sugerindo funcionalidade desativada ao jogador.
        if (orders.length > 0) {
          setSyncError(INDUSTRIAL_SYNC_FAILED_MESSAGE)
        } else {
          setOrders([])
          setLoadError(
            gateDisabled ? INDUSTRIAL_PERSISTENCE_DISABLED_MESSAGE : INDUSTRIAL_LOAD_FAILED_MESSAGE,
          )
        }
      } finally {
        setLoading(false)
      }
      void preserveFilters
    },
    [careerId, gateDisabled, orders.length],
  )

  const loadRef = useRef(load)
  useEffect(() => {
    loadRef.current = load
  })
  useEffect(() => {
    void loadRef.current(false)
  }, [careerId])

  // E4.3B.2c.4 — SINCRONIZAÇÃO ENTRE ABAS.
  //
  // O guard da 2c.2 já bloqueia corretamente porque deriva do estado PERSISTIDO,
  // mas a TELA não se atualizava sozinha: uma aba podia mostrar "disponível"
  // enquanto outra já tinha consumido o limite, até alguém recarregar. Aqui a
  // fila é reconsultada quando a aba volta a ficar visível. O bloqueio em si
  // nunca depende disso — é o servidor que decide — apenas a exibição.
  useEffect(() => {
    if (gateDisabled) return
    if (typeof document === 'undefined') return

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void loadRef.current(true)
      }
    }
    document.addEventListener('visibilitychange', onVisibilityChange)

    // Foco na janela cobre o caso de alternar entre duas janelas do navegador
    // (visibilitychange não dispara entre janelas lado a lado).
    window.addEventListener('focus', onVisibilityChange)

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange)
      window.removeEventListener('focus', onVisibilityChange)
    }
  }, [gateDisabled])

  // Disponibilidade financeira SOMENTE quando comprovada pelo careerState real.
  const effectiveCash = useMemo(() => {
    if (!careerState) return null
    return calculateEffectiveAvailableCash({
      cashBalance: careerState.cash_balance,
      reservedCash: careerState.reserved_cash ?? 0,
    }).effectiveAvailableCash
  }, [careerState])

  /** Impacto no teto orçamentário — SOMENTE quando comprovado pelo careerState real. */
  const costCapTextFor = useCallback(
    (totalCost: number | null): string | null => {
      if (!careerState || totalCost === null || totalCost <= 0) return null
      const availableCap =
        careerState.cost_cap_budget -
        careerState.cost_cap_spent -
        (careerState.reserved_cost_cap ?? 0)
      if (totalCost <= availableCap) {
        return (
          `Dentro do teto (disponível ${formatCost(Math.max(availableCap, 0))}) — ` +
          `após a autorização restaria ${formatCost(Math.max(availableCap - totalCost, 0))}.`
        )
      }
      return (
        `Excede o teto orçamentário disponível (${formatCost(Math.max(availableCap, 0))}) — ` +
        'o servidor recusará a autorização.'
      )
    },
    [careerState],
  )

  /* --------------------- revalidação pós-operação --------------------- */

  const revalidateAfterOperation = useCallback(
    async (order: IndustrialOrderView) => {
      // Resposta inconclusiva: consulta o estado persistido pela chave canônica
      // da PRÓPRIA ordem (identidade preservada, nenhuma nova chave gerada).
      if (order.idempotencyKey) {
        try {
          await getIndustrialOrderByIdempotencyKeySafe(order.idempotencyKey)
        } catch {
          // Reconsulta falhou: a recarga da fila decide o que é exibido.
        }
      }
      await load(true)
    },
    [load],
  )

  /* ------------------------- ações por estado ------------------------- */

  const openAuthorize = (order: IndustrialOrderView) => {
    if (gateDisabled || busyAction) return
    setFlowError(null)
    setInconclusive(false)
    setAuthorizeOrder(order)
  }

  const openCancel = (order: IndustrialOrderView) => {
    if (gateDisabled || busyAction) return
    setFlowError(null)
    setInconclusive(false)
    setCancelOrder(order)
  }

  const confirmAuthorize = useCallback(
    async (order: IndustrialOrderView) => {
      if (gateDisabled || busyAction || !teamId || typeof seasonYear !== 'number') return
      setBusyAction('authorize')
      setFlowError(null)
      setInconclusive(false)
      setAuthorizeOrder(null)
      try {
        // E4.3A-R1: a operação vem da ORDEM persistida. Fixar FABRICATION aqui
        // fazia o servidor procurar uma ordem de fabricação que não existe e
        // recusar toda revisão — era o bloqueio real da §2.
        const result = await authorizeIndustrialOrderViaServer({
          careerId,
          teamId,
          seasonYear,
          orderId: order.id,
          operation: toOperationKind(order.operation),
          componentType: toComponentType(order.family),
          physicalUnitId: order.physicalUnitId || undefined,
          requestGpId: order.requestGpId || undefined,
        })
        if (!result.authorized) {
          // Inconclusivo ou recusado: estado persistido reconsultado.
          setInconclusive(!result.ok)
          if (result.reason && result.ok) {
            setFlowError(result.reason)
          }
        }
        await revalidateAfterOperation(order)
      } catch (error) {
        setFlowError(buildFlowErrorMessage(error))
        await revalidateAfterOperation(order)
      } finally {
        setBusyAction(null)
      }
    },
    [careerId, gateDisabled, busyAction, teamId, seasonYear, revalidateAfterOperation],
  )

  const confirmCancel = useCallback(
    async (order: IndustrialOrderView) => {
      if (gateDisabled || busyAction || !teamId || typeof seasonYear !== 'number') return
      setBusyAction('cancel')
      setFlowError(null)
      setInconclusive(false)
      setCancelOrder(null)
      try {
        // E4.3A-R1: mesma correção do lado da autorização — a operação é a da
        // ordem. Sem isso o cancelamento de uma revisão era recusado pelo
        // servidor por divergência de operação.
        const result = await cancelIndustrialOrderViaServer({
          careerId,
          teamId,
          seasonYear,
          orderId: order.id,
          operation: toOperationKind(order.operation),
          componentType: toComponentType(order.family),
          physicalUnitId: order.physicalUnitId || undefined,
          requestGpId: order.requestGpId || undefined,
        })
        if (!result.cancelled) {
          setInconclusive(!result.ok)
          if (result.reason && result.ok) {
            setFlowError(result.reason)
          }
        }
        await revalidateAfterOperation(order)
      } catch (error) {
        setFlowError(refusalFromError(error))
        await revalidateAfterOperation(order)
      } finally {
        setBusyAction(null)
      }
    },
    [careerId, gateDisabled, busyAction, teamId, seasonYear, revalidateAfterOperation],
  )

  /* -------------- E4.3B.2b — fabricação emergencial -------------- */

  /**
   * Confirma a fabricação emergencial pelo endpoint canônico.
   *
   * REGRAS DO CONTRATO REAL (industrial_orders_emergency.js):
   * - SUCESSO é `ok === true`. O servidor responde HTTP 200 também quando
   *   recusa (gate desativado, limite do GP já usado, reserva elegível…),
   *   portanto 200 NÃO é sucesso.
   * - `idempotent: true` = a MESMA solicitação já havia sido processada e os
   *   originais foram devolvidos: não é erro nem segundo débito.
   * - Recusa traz `reason` em pt-BR; `message` só existe no sucesso.
   *
   * Nenhum efeito financeiro ou de estoque aqui: débito, recibo, unidade
   * física e consumo do limite acontecem DENTRO da transação do servidor.
   */
  const confirmEmergency = useCallback(async () => {
    if (gateDisabled || busyAction || !emergencySelection || !teamId || !seasonYear) return
    if (!emergencyGpId) {
      setFlowError('GP corrente não identificado no calendário — fabricação emergencial bloqueada.')
      return
    }

    setBusyAction('emergency')
    setFlowError(null)
    setEmergencyFeedback(null)
    setInconclusive(false)

    // E4.3B.2c.3: com o estado INDETERMINADO (timeout não reconciliado), nem
    // entra na chamada. A liberação depende de reconciliar o estado persistido.
    if (indeterminate) {
      setFlowError(RECONCILE_INDETERMINATE_MESSAGE)
      return
    }

    // ===================================================================
    // E4.3B.2c.3 — CHAVE DE IDEMPOTÊNCIA PRESERVADA.
    //
    // A chave NÃO é enviada: o servidor a deriva do escopo
    // (career/team/season/GP/família) e ela é uma FUNÇÃO PURA desse escopo.
    // Isso é o que torna a preservação possível — e é mais forte que guardar
    // um id: como o escopo não muda entre tentativas, o servidor deriva
    // SEMPRE a mesma chave, e uma repetição após timeout cai no `idempotent:
    // true` em vez de debitar de novo.
    //
    // O que fazemos aqui é registrar a chave ANTES da chamada, para que ela
    // seja conhecida mesmo se a resposta nunca chegar, e possamos mostrá-la
    // ao jogador. Trocar de GP ou de família muda o escopo e, portanto, a
    // chave — o que é correto: são operações diferentes.
    // ===================================================================
    const scope = `${emergencyGpId}::${emergencySelection.family}`
    const currentKey = buildEmergencyIdempotencyKey({
      careerId,
      teamId,
      seasonYear,
      componentType: emergencySelection.family,
      requestGpId: emergencyGpId,
    })

    // Registra ANTES da requisição: se a resposta nunca chegar, a chave já é
    // conhecida e a reconciliação a usará.
    setPreservedKey(currentKey)
    setPreservedScope(scope)

    setBusyAction('emergency')
    setFlowError(null)
    setEmergencyFeedback(null)
    setInconclusive(false)
    try {
      const result = await requestEmergencyFabrication({
        careerId,
        teamId,
        seasonYear,
        componentType: emergencySelection.family,
        specificationId: emergencySelection.specId,
        requestGpId: emergencyGpId,
      })

      if (result.ok === true) {
        const serial = result.unit?.physicalSerial ?? ''
        setEmergencyFeedback(
          result.idempotent
            ? `Operação já havia sido processada — recibo e unidade originais preservados${
                serial ? ` (${serial})` : ''
              }. Nenhum segundo débito.`
            : `Fabricação emergencial confirmada e entregue${
                serial ? ` — unidade ${serial}` : ''
              }. Débito, recibo, estoque e limite foram aplicados pelo servidor.`,
        )
        // CORREÇÃO (E4.3B.2c.2) — SUCESSO × FALHA DE REFRESH.
        // Antes, `await load(true)` ficava dentro do try: se o refresh falhasse
        // por rede, o catch externo engolia um SUCESSO já debitado e exibia
        // "não foi possível confirmar o resultado — recarregue antes de nova
        // tentativa". Numa operação que move dinheiro, isso convidava o jogador
        // a repetir o que já tinha acontecido. Agora o refresco é ISOLADO: a
        // operação deu certo, o servidor é a autoridade, e a mensagem manda
        // recarregar a VISUALIZAÇÃO — nunca repetir.
        try {
          await load(true)
        } catch (_refreshError) {
          setEmergencyFeedback(EMERGENCY_SUCCESS_REFRESH_FAILED_MESSAGE)
        }
      } else {
        setEmergencyFeedback(null)
        setFlowError(
          result.reason ||
            (result.disabled
              ? 'A fabricação emergencial está desativada nesta temporada.'
              : 'O servidor recusou a fabricação emergencial.'),
        )
        await load(true)
      }
    } catch (_error) {
      // Resultado DESCONHECIDO (timeout/rede). Não afirmamos sucesso nem
      // recusa: o estado persistido decide. A fila é recarregada e a ordem
      // emergencial (se gravada) aparece na chave canônica do servidor.
      // ===================================================================
      // E4.3B.2c.3 — RESULTADO DESCONHECIDO: RECONCILIAR, NUNCA ADIVINHAR.
      //
      // Timeout/queda de rede NÃO diz se a transação comitou. A resposta é
      // consultar o estado persistido com a chave DETERMINÍSTICA reconstruída
      // — a mesma que o servidor usaria — e só então concluir:
      //   CONCLUIDA     → a ordem existe: não repetir, só recarregar;
      //   AUSENTE       → provado que não existe: a chave fica preservada, e
      //                   repetir com ELA é seguro (idempotência do servidor);
      //   INDETERMINADO → não foi possível ler: trava até conseguir ler.
      // Um "não encontrei" imediato nunca é tratado como ausência.
      // ===================================================================
      setInconclusive(true)

      const reconcile = await reconcileEmergencyFabrication({
        careerId,
        teamId,
        seasonYear,
        componentType: emergencySelection.family,
        requestGpId: emergencyGpId,
      })

      if (reconcile.outcome === 'CONCLUIDA') {
        setIndeterminate(false)
        setPreservedKey(null)
        setPreservedScope(null)
        setEmergencyFeedback(RECONCILE_CONCLUDED_MESSAGE)
        try {
          await load(true)
        } catch (_refreshError) {
          setEmergencyFeedback(EMERGENCY_SUCCESS_REFRESH_FAILED_MESSAGE)
        }
      } else if (reconcile.outcome === 'AUSENTE') {
        // Provado ausente: a MESMA chave fica guardada para a próxima tentativa.
        setIndeterminate(false)
        setPreservedKey(reconcile.idempotencyKey)
        setPreservedScope(scope)
        setFlowError(`${RECONCILE_ABSENT_MESSAGE}\n\nChave preservada: ${reconcile.idempotencyKey}`)
        try {
          await load(true)
        } catch (_refreshError) {
          // A ausência já está provada; falhar o refresh não muda o veredito.
        }
      } else {
        // Não foi possível provar nada: mantém travado.
        setIndeterminate(true)
        setPreservedKey(reconcile.idempotencyKey)
        setPreservedScope(scope)
        setFlowError(
          `${RECONCILE_INDETERMINATE_MESSAGE}\n\nChave preservada: ${reconcile.idempotencyKey}`,
        )
      }
    } finally {
      setBusyAction(null)
    }
  }, [
    careerId,
    teamId,
    seasonYear,
    emergencyGpId,
    emergencySelection,
    gateDisabled,
    busyAction,
    indeterminate,
    preservedKey,
    preservedScope,
    load,
  ])

  /* --------------------------- derivados --------------------------- */

  /**
   * E4.3B.2c.2 — DISPONIBILIDADE EMERGENCIAL DERIVADA DO ESTADO PERSISTIDO.
   *
   * Fonte: `orders`, a fila carregada de `industrial_orders` — não estado de
   * sessão. Por isso o bloqueio sobrevive ao recarregamento da página (a fila
   * é reconsultada no load), é o MESMO em qualquer aba (todas derivam da mesma
   * coleção) e não depende de `useState` que morre ao desmontar.
   *
   * `null` quando a fila não foi consultável (gate desligado ou erro de load):
   * ausência de leitura NÃO é prova de disponibilidade — a interface mostra
   * "disponibilidade não confirmada" e a confirmação fica bloqueada.
   *
   * A autoridade final contra concorrência entre abas continua sendo a
   * transação do servidor (índice único + revalidação no hook emergencial).
   */
  /**
   * E4-RF — LIMITE EMERGENCIAL COM ESCOPO EXPLÍCITO E TRI-ESTADO.
   *
   * Antes: `isEmergencyUsedInGpFromOrders(orders, emergencyGpId)` — comparava
   * só operação + GP + estado e dependia de a fila já vir recortada por equipe.
   * Agora o escopo (carreira, equipe, temporada, GP) entra no contrato e o
   * resultado é 'LIVRE' | 'CONSUMIDO' | 'INDETERMINADO'.
   *
   * Mapeamento para a prop do diálogo (boolean | null):
   *   CONSUMIDO     ⇒ true
   *   LIVRE         ⇒ false
   *   INDETERMINADO ⇒ null   (bloqueia: `canConfirm` exige === false)
   *
   * Gate desligado e erro de carga continuam ⇒ null: ausência de leitura NÃO é
   * prova de disponibilidade.
   */
  const emergencyLimit = useMemo(() => {
    if (gateDisabled) {
      return indeterminateResolution('Operações industriais desabilitadas.')
    }
    if (loadError) {
      return indeterminateResolution('A fila industrial não pôde ser lida.')
    }
    if (!emergencyGpId) {
      return indeterminateResolution('GP operacional não identificado.')
    }
    return resolveEmergencyGpLimit({
      orders,
      scope: {
        careerId,
        teamId: teamId ?? '',
        seasonYear: seasonYear ?? 0,
        gpId: emergencyGpId,
      },
    })
  }, [gateDisabled, loadError, emergencyGpId, orders, careerId, teamId, seasonYear])

  const emergencyUsedThisGp =
    emergencyLimit.verdict === 'CONSUMIDO'
      ? true
      : emergencyLimit.verdict === 'LIVRE'
        ? false
        : null

  /**
   * Parque fechado. Não existe fonte canônica própria de `isParcFerme`
   * implementada no painel (a que existe está nas suítes isoladas), então
   * usamos a ÚNICA evidência real disponível aqui: resultado já homologado.
   * A duplicação com a janela é intencional — o servidor também revalida os
   * dois estados.
   */
  const parcFerme = emergencyWindow?.resultHomologated === true

  // Indicadores consolidados consideram SEMPRE o conjunto completo de ordens —
  // os filtros afetam apenas a exibição da fila.
  const consolidated = useMemo(() => {
    return {
      awaitingAuthorization: orders.filter((o) => o.state === 'AGUARDANDO_AUTORIZACAO').length,
      inQueue: orders.filter((o) => o.state === 'NA_FILA').length,
      executing: orders.filter((o) => o.state === 'EM_EXECUCAO').length,
      deliveredUnits: orders.reduce((sum, o) => sum + o.quantityDelivered, 0),
      cancelled: orders.filter((o) => o.state === 'CANCELADA').length,
    }
  }, [orders])

  const visibleOrders = useMemo(
    () =>
      orders
        .filter((o) => (stateFilter === 'ALL' ? true : o.state === stateFilter))
        .filter((o) => (operationFilter === 'ALL' ? true : o.operation === operationFilter)),
    [orders, stateFilter, operationFilter],
  )

  /* ----------------------------- render ----------------------------- */

  if (gateDisabled) {
    return (
      <div className="apx2rd-fab" role="region" aria-label="Painel de fabricação industrial">
        <div className="apx2rd-fab__gate" role="status">
          <Lock size={18} aria-hidden="true" />
          <p>
            Operações industriais desabilitadas — a Engenharia V2 não está ativada. A fila e as
            ações de autorização/cancelamento permanecem indisponíveis e nenhuma chamada é feita ao
            servidor.
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="apx2rd-fab" role="region" aria-label="Painel de fabricação industrial">
      <div className="apx2rd-fab__metrics" role="list" aria-label="Indicadores da fabricação">
        <MetricTile icon={Factory} label="Na fila" value={consolidated.inQueue} tone="accent" />
        <MetricTile icon={Gauge} label="Em execução" value={consolidated.executing} tone="info" />
        <MetricTile
          icon={CircleDollarSign}
          label="Aguardando autorização"
          value={consolidated.awaitingAuthorization}
          tone="warn"
        />
        <MetricTile
          icon={Layers}
          label="Unidades entregues"
          value={consolidated.deliveredUnits}
          tone="positive"
        />
        <MetricTile
          icon={Banknote}
          label="Canceladas"
          value={consolidated.cancelled}
          tone="danger"
        />
      </div>

      {(flowError || inconclusive) && (
        <p className="apx2rd-fab__flow-error" role="alert">
          {flowError ?? INCONCLUSIVE_SERVER_MESSAGE}
        </p>
      )}

      <div className="apx2rd-fab__workbench">
        <section aria-label="Fila de produção industrial" className="apx2rd-fab__queue">
          <header className="apx2rd-fab__queue-head">
            <h3 className="apx2rd-fab__queue-title">Fila de produção industrial</h3>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void load(true)}
              disabled={loading || busyAction !== null}
            >
              {loading ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
              )}
              Atualizar fila
            </Button>
          </header>

          {/* Filtros (E4.1B) — preservados após toda revalidação. */}
          <div className="apx2rd-fab__filters">
            <label className="apx2rd-fab__filter">
              <span>Estado</span>
              <select
                aria-label="Filtrar por estado da ordem"
                value={stateFilter}
                onChange={(e) => setStateFilter(e.target.value as typeof stateFilter)}
              >
                <option value="ALL">Todos os estados</option>
                {(Object.keys(INDUSTRIAL_ORDER_STATE_LABELS) as IndustrialOrderState[]).map(
                  (state) => (
                    <option key={state} value={state}>
                      {INDUSTRIAL_ORDER_STATE_LABELS[state]}
                    </option>
                  ),
                )}
              </select>
            </label>
            <label className="apx2rd-fab__filter">
              <span>Operação</span>
              <select
                aria-label="Filtrar por operação"
                value={operationFilter}
                onChange={(e) => setOperationFilter(e.target.value)}
              >
                <option value="ALL">Todas as operações</option>
                <option value="FABRICATION">Fabricação</option>
                <option value="REVISION">Revisão</option>
                <option value="EMERGENCY_FABRICATION">Fabricação emergencial</option>
              </select>
            </label>
          </div>

          {syncError && (
            <p className="apx2rd-fab__sync-warning" role="alert">
              {syncError}
            </p>
          )}

          {loading && orders.length === 0 ? (
            <p className="apx2rd-fab__empty" role="status">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              Consultando fila de produção no servidor…
            </p>
          ) : !loading && loadError ? (
            <p className="apx2rd-fab__empty" role="alert">
              {loadError}
            </p>
          ) : !loading && visibleOrders.length === 0 ? (
            <p className="apx2rd-fab__empty" role="status">
              Nenhuma ordem corresponde aos filtros selecionados.
            </p>
          ) : (
            <ul className="apx2rd-fab__list" role="list">
              {visibleOrders.map((order) => (
                <li key={order.id}>
                  <QueueOrderCard
                    order={order}
                    gateDisabled={gateDisabled}
                    busyAction={busyAction}
                    onAuthorize={() => openAuthorize(order)}
                    onCancel={() => openCancel(order)}
                    onDetails={() => setDetailsOrder(order)}
                  />
                </li>
              ))}
            </ul>
          )}
        </section>

        <RdNewFabricationPanel
          careerId={careerId}
          teamId={teamId}
          seasonYear={seasonYear}
          projectedCapacity={null}
          queuePendingPoints={null}
          gateDisabled={gateDisabled}
          careerState={careerState}
          onRequestEmergency={(selection) => {
            if (gateDisabled || busyAction) return
            setFlowError(null)
            setEmergencySelection(selection)
          }}
          industrialQueue={gateDisabled ? null : orders}
          emergencyWindow={emergencyWindow}
          parcFerme={parcFerme}
        />
      </div>

      {/* E4.2B — diálogos modais (autorização, cancelamento, detalhes). */}
      <RdFabricationAuthorizeDialog
        open={authorizeOrder !== null}
        onOpenChange={(open) => {
          if (!open) setAuthorizeOrder(null)
        }}
        familyLabel={authorizeOrder?.familyLabel ?? ''}
        imageUrl={null}
        specLabel={authorizeOrder?.specLabel ?? ''}
        quantity={authorizeOrder?.quantityRequested ?? 0}
        operation={authorizeOrder?.operation}
        unitSerial={authorizeOrder?.physicalUnitId ?? null}
        unitIntegrityPct={null}
        unitCost={authorizeOrder?.unitCost ?? null}
        totalCost={authorizeOrder?.totalCost ?? null}
        totalPoints={authorizeOrder?.pointsRequired ?? 0}
        forecastText={null}
        effectiveCash={effectiveCash}
        cashConfirmed={careerState !== null && effectiveCash !== null}
        costCapText={authorizeOrder ? costCapTextFor(authorizeOrder.totalCost) : null}
        submitting={busyAction === 'authorize'}
        errorMessage={flowError}
        onConfirm={() => authorizeOrder && void confirmAuthorize(authorizeOrder)}
        onBack={() => setAuthorizeOrder(null)}
      />

      <RdFabricationCancelDialog
        open={cancelOrder !== null}
        onOpenChange={(open) => {
          if (!open) setCancelOrder(null)
        }}
        familyLabel={cancelOrder?.familyLabel ?? ''}
        specLabel={cancelOrder?.specLabel ?? ''}
        quantity={cancelOrder?.quantityRequested ?? 0}
        operation={cancelOrder?.operation}
        unitSerial={cancelOrder?.physicalUnitId ?? null}
        unpaid={cancelOrder?.state === 'AGUARDANDO_AUTORIZACAO'}
        totalCost={cancelOrder?.totalCost ?? null}
        submitting={busyAction === 'cancel'}
        errorMessage={flowError}
        onConfirm={() => cancelOrder && void confirmCancel(cancelOrder)}
        onBack={() => setCancelOrder(null)}
      />

      <RdFabricationOrderDetailsDialog
        open={detailsOrder !== null}
        onOpenChange={(open) => {
          if (!open) setDetailsOrder(null)
        }}
        order={
          detailsOrder
            ? {
                state: detailsOrder.state,
                stateLabel: stateLabelForOperation(detailsOrder.state, detailsOrder.operation),
                operation: detailsOrder.operation,
                operationLabel: buildOperationLabel(detailsOrder.operation),
                familyLabel: detailsOrder.familyLabel,
                specLabel: detailsOrder.specLabel,
                quantityRequested: detailsOrder.quantityRequested,
                quantityDelivered: detailsOrder.quantityDelivered,
                totalCost: detailsOrder.totalCost,
                pointsRequired: detailsOrder.pointsRequired,
                pointsConsumed: detailsOrder.pointsConsumed,
                progressPct: buildProgressPct(detailsOrder),
                cancelReason: detailsOrder.cancelReason,
                history: detailsOrder.history,
                updated: detailsOrder.updated,
              }
            : null
        }
        canCancel={detailsOrder ? isCancelEligible(detailsOrder) : false}
        onQuickCancel={
          detailsOrder
            ? () => {
                const target = detailsOrder
                setDetailsOrder(null)
                openCancel(target)
              }
            : null
        }
      />

      {/* E4.3B.2a — revisão da fabricação emergencial (somente visual). */}
      {emergencySelection && (
        <RdEmergencyFabricationConfirmDialog
          open
          onOpenChange={(open) => {
            if (!open) setEmergencySelection(null)
          }}
          family={emergencySelection.family}
          specLabel={emergencySelection.specVersionLabel}
          careerStateCash={
            careerState
              ? {
                  cashBalance: careerState.cash_balance,
                  reservedCash: careerState.reserved_cash ?? 0,
                  costCapBudget: careerState.cost_cap_budget,
                  costCapSpent: careerState.cost_cap_spent,
                  reservedCostCap: careerState.reserved_cost_cap ?? 0,
                }
              : null
          }
          hasEligibleReserve={emergencySelection.hasEligibleReserve}
          queue={gateDisabled ? null : orders}
          window={emergencyWindow}
          parcFerme={parcFerme}
          submitting={busyAction === 'emergency'}
          errorMessage={emergencyFeedback ?? flowError}
          canConfirm={Boolean(
            !gateDisabled && emergencyGpId && emergencyUsedThisGp === false && !indeterminate,
          )}
          emergencyUsedThisGp={emergencyUsedThisGp}
          queueLoading={loading}
          resultIndeterminate={indeterminate}
          preservedIdempotencyKey={preservedKey}
          onConfirm={() => void confirmEmergency()}
          onCancel={() => {
            if (busyAction === 'emergency') return
            setEmergencySelection(null)
            setEmergencyFeedback(null)
            setFlowError(null)
          }}
        />
      )}
    </div>
  )
}

/* ====================== HELPERS DE CONSULTA ====================== */

/**
 * Reduz o tipo de componente arbitrário do registro à família homologada
 * (guarda de tipo sem `any`/`as never` — indefinido quando fora da lista).
 */
function toComponentType(family: string): ChassisComponentCostKey | undefined {
  return (INDUSTRIAL_COMPONENT_TYPES as readonly string[]).includes(family)
    ? (family as ChassisComponentCostKey)
    : undefined
}

/** Consulta tolerante pela chave de idempotência (nulo quando ausente). */
async function getIndustrialOrderByIdempotencyKeySafe(
  idempotencyKey: string,
): Promise<IndustrialOrderRecord | null> {
  return getIndustrialOrderByIdempotencyKey(idempotencyKey)
}

/* ====================== CARD DA FILA (E4.2B) ====================== */

function isCancelEligible(order: IndustrialOrderView): boolean {
  // Pré-condições locais de cancelamento em NA_FILA: nenhum ponto industrial
  // consumido, nenhuma unidade entregue e sem histórico de início de produção.
  // O servidor é a autoridade final e confirma (ou recusa) na chamada.
  return Boolean(
    order.state === 'NA_FILA' &&
    order.pointsConsumed === 0 &&
    order.quantityDelivered === 0 &&
    !historyHasProductionStart(order.history),
  )
}

function historyHasProductionStart(history: IndustrialOrderHistoryEventView[]): boolean {
  return history.some((event) =>
    ['PRODUCTION_STARTED', 'UNIT_DELIVERED', 'MAINTENANCE_STARTED'].includes(event.kind),
  )
}

function buildProgressPct(order: IndustrialOrderView): number {
  if (order.state === 'CONCLUIDA') return 100
  if (order.pointsRequired <= 0) return 0
  const pct = Math.round((order.pointsConsumed / order.pointsRequired) * 100)
  return Math.min(100, Math.max(0, pct))
}

function stateBadgeClass(state: IndustrialOrderState): string {
  switch (state) {
    case 'AGUARDANDO_AUTORIZACAO':
      return 'apx2rd-fab__badge apx2rd-fab__badge--warn'
    case 'NA_FILA':
      return 'apx2rd-fab__badge apx2rd-fab__badge--accent'
    case 'EM_EXECUCAO':
      return 'apx2rd-fab__badge apx2rd-fab__badge--info'
    case 'CONCLUIDA':
      return 'apx2rd-fab__badge apx2rd-fab__badge--positive'
    case 'CANCELADA':
      return 'apx2rd-fab__badge apx2rd-fab__badge--danger'
    default:
      return 'apx2rd-fab__badge'
  }
}

interface QueueOrderCardProps {
  order: IndustrialOrderView
  gateDisabled: boolean
  busyAction: BusyAction
  onAuthorize: () => void
  onCancel: () => void
  onDetails: () => void
}

export function QueueOrderCard({
  order,
  gateDisabled,
  busyAction,
  onAuthorize,
  onCancel,
  onDetails,
}: QueueOrderCardProps) {
  const awaiting = order.state === 'AGUARDANDO_AUTORIZACAO'
  const cancelEligible = isCancelEligible(order)
  // Proteção contra duplicidade: qualquer operação em curso desabilita TODAS as
  // ações; a operação oposta nunca é habilitada durante o processamento.
  const actionsDisabled = gateDisabled || busyAction !== null

  return (
    <Card className="apx2rd-fab__card">
      <CardContent className="apx2rd-fab__card-body">
        <header className="apx2rd-fab__card-head">
          <div>
            <p className="apx2rd-fab__card-family">{order.familyLabel}</p>
            <p className="apx2rd-fab__card-sub">
              {buildOperationLabel(order.operation)} ·{' '}
              {order.specLabel || 'especificação não informada'}
            </p>
          </div>
          <Badge className={stateBadgeClass(order.state)}>
            {/* E4.3A-R1 §1: o estado é o mesmo estado canônico; a palavra muda
                com a operação ("Revisão em execução", "Revisão concluída").
                A fabricação mantém o rótulo homologado na E4.2B. */}
            {stateLabelForOperation(order.state, order.operation)}
          </Badge>
        </header>

        <dl className="apx2rd-fab__card-metrics">
          <div>
            <dt>Qtd.</dt>
            <dd>
              {order.quantityDelivered}/{order.quantityRequested}
            </dd>
          </div>
          <div>
            <dt>Pontos</dt>
            <dd>
              {order.pointsConsumed}/{order.pointsRequired}
            </dd>
          </div>
          <div>
            <dt>Custo</dt>
            <dd>
              {order.totalCost !== null && order.totalCost > 0 ? formatCost(order.totalCost) : '—'}
            </dd>
          </div>
        </dl>

        {order.state === 'CANCELADA' && order.cancelReason && (
          <p className="apx2rd-fab__card-reason" role="status">
            Motivo do cancelamento: {order.cancelReason}
          </p>
        )}

        <footer className="apx2rd-fab-actions">
          {awaiting && (
            <>
              <Button
                type="button"
                size="sm"
                className="apx2rd-fab-actions__btn apx2rd-fab-actions__btn--authorize"
                disabled={actionsDisabled}
                onClick={onAuthorize}
              >
                {/* E4.3A-R1 §1: rótulo por operação — "Autorizar revisão" para
                    revisão; a fabricação mantém "Autorizar fabricação". */}
                {authorizeActionLabel(order.operation)}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="apx2rd-fab-actions__btn apx2rd-fab-actions__btn--cancel-request"
                disabled={actionsDisabled}
                onClick={onCancel}
              >
                {cancelUnpaidKicker(order.operation)}
              </Button>
            </>
          )}

          {cancelEligible && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="apx2rd-fab-actions__btn apx2rd-fab-actions__btn--cancel"
              disabled={actionsDisabled}
              onClick={onCancel}
            >
              {cancelAuthorizedKicker(order.operation)}
            </Button>
          )}

          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="apx2rd-fab-actions__btn apx2rd-fab-actions__btn--details"
            disabled={actionsDisabled}
            onClick={onDetails}
            aria-label={`Detalhes da ordem de ${order.familyLabel}`}
          >
            Detalhes
          </Button>
        </footer>
      </CardContent>
    </Card>
  )
}

/* ====================== BLOCOS DE APOIO ====================== */

const METRIC_TONE_CLASS: Record<string, string> = {
  accent: 'apx2rd-fab__metric--accent',
  info: 'apx2rd-fab__metric--info',
  warn: 'apx2rd-fab__metric--warn',
  positive: 'apx2rd-fab__metric--positive',
  danger: 'apx2rd-fab__metric--danger',
}

function MetricTile({
  icon: Icon,
  label,
  value,
  tone,
}: {
  icon: typeof Factory
  label: string
  value: number
  tone: keyof typeof METRIC_TONE_CLASS
}) {
  return (
    <div
      role="listitem"
      className={`apx2rd-fab__metric ${METRIC_TONE_CLASS[tone] ?? ''}`}
      aria-label={`${label}: ${value}`}
    >
      <Icon size={16} aria-hidden="true" />
      <span className="apx2rd-fab__metric-value">{value}</span>
      <span className="apx2rd-fab__metric-label">{label}</span>
    </div>
  )
}

function buildFlowErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message
  return 'Não foi possível concluir a operação no servidor. Tente novamente.'
}

function refusalFromError(error: unknown): string {
  return buildFlowErrorMessage(error)
}

export default RdFabricationPanel
