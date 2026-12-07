/**
 * src/services/industrialPersistence.ts
 *
 * APEX 2.01 — Engenharia V2, Etapa E2: PERSISTÊNCIA DAS ORDENS INDUSTRIAIS
 * E DOS CICLOS PRODUTIVOS (infraestrutura — nada de interface nesta rodada).
 *
 * Camada compacta sobre as coleções canônicas `industrial_orders` e
 * `industrial_cycle_receipts` (migração 0128). REUTILIZA o motor canônico da
 * E1 (src/services/industrialPolicy.ts) — não cria um segundo motor industrial:
 * - Chave de idempotência da ordem: buildIndustrialOrderKey (mesma normalização
 *   de buildIndustrialCycleKey da E1).
 * - Chave de ciclo do GP: buildIndustrialCycleKey (E1).
 * - Estados canônicos: INDUSTRIAL_ORDER_STATES / FINANCE_STATES (E2).
 *
 * Regras desta rodada:
 * - A coleção tem create/update/delete NULOS no cliente: toda escrita acontece
 *   SOMENTE pelas rotas autorizadas do backend (pb_hooks), que derivam custos,
 *   pontos, capacidade, progresso e estados das configurações canônicas da E1.
 * - Consultas: o dono da carreira vê só as ordens/recibos da própria carreira
 *   (regras de API da coleção — user_id = @request.auth.id).
 * - O consumidor (futuras etapas) passa careerState/carreira; a capacidade é
 *   sempre calculada por computeIndustrialCapacity (E1) — nunca informada.
 * - NADA é criado em car_components, nenhum lançamento financeiro é gravado,
 *   nenhuma entrega física ocorre (delivered permanece false) — isso é a E3.
 * - Escritas indisponíveis ao jogador enquanto a nova engenharia estiver
 *   desativada (gate industrial_orders_activation + constante local).
 */

import type { ChassisComponentCostKey } from '@/config/economyComponentCosts'
import { buildIndustrialCycleKey } from '@/services/industrialPolicy'
import {
  INDUSTRIAL_ORDER_STATES,
  INDUSTRIAL_FINANCE_STATES,
  buildIndustrialOrderKey,
  INDUSTRIAL_PERSISTENCE_DISABLED_MESSAGE,
  isIndustrialPersistenceEnabled,
} from '@/services/industrialStates'

/** Coleção canônica das ordens industriais (migração 0128). */
export const INDUSTRIAL_ORDERS_COLLECTION = 'industrial_orders'
/** Coleção canônica dos recibos de ciclo produtivo (migração 0128). */
export const INDUSTRIAL_CYCLE_RECEIPTS_COLLECTION = 'industrial_cycle_receipts'

/** Rota autorizada do servidor para registro idempotente de ordens. */
export const INDUSTRIAL_ORDERS_CREATE_ROUTE = '/backend/v1/engineering/industrial-orders/create'
/** Rota autorizada do servidor para o ciclo produtivo transacional. */
export const INDUSTRIAL_CYCLE_PROCESS_ROUTE =
  '/backend/v1/engineering/industrial-orders/process-cycle'
/** Rota de estado da ativação (gate). */
export const INDUSTRIAL_ACTIVATION_ROUTE = '/backend/v1/engineering/industrial-orders/activation'
/** Rota autorizada do servidor para cancelamento + estorno transacional (E3-A2). */
export const INDUSTRIAL_ORDERS_CANCEL_ROUTE = '/backend/v1/engineering/industrial-orders/cancel'
/** Rota autorizada do servidor para autorização financeira transacional (E3-A1). */
export const INDUSTRIAL_ORDERS_AUTHORIZE_ROUTE =
  '/backend/v1/engineering/industrial-orders/authorize'

/** Estados operacionais canônicos (migração 0128, seção 3 da E2). */
export { INDUSTRIAL_ORDER_STATES, INDUSTRIAL_FINANCE_STATES }
export type IndustrialOrderState = (typeof INDUSTRIAL_ORDER_STATES)[number]
export type IndustrialFinanceState = (typeof INDUSTRIAL_FINANCE_STATES)[number]

/** Registro bruto de industrial_orders (snake_case do banco). */
export interface IndustrialOrderRecord {
  id: string
  career_id: string
  user_id: string
  team_id: string
  season_year: number
  idempotency_key: string
  operation: 'FABRICATION' | 'REVISION' | 'EMERGENCY_FABRICATION'
  component_type: ChassisComponentCostKey
  specification_id: string
  physical_unit_id: string
  quantity_requested: number
  quantity_completed: number
  unit_cost_authorized: number
  total_cost_authorized: number
  points_required: number
  points_consumed: number
  queue_priority: number
  state: IndustrialOrderState
  finance_state: IndustrialFinanceState
  finance_entry_id: string
  request_gp_id: string
  start_gp_id: string
  completion_gp_id: string
  unit_progress: IndustrialUnitProgress[] | null
  history: IndustrialOrderHistoryEvent[] | null
  created: string
  updated: string
  expand?: Record<string, unknown>
}

/**
 * Progresso individual por unidade de FABRICAÇÃO. O identificador da unidade é
 * DETERMINÍSTICO (ordem + posição): a futura E3 usará `unitKey` para criar a
 * unidade física UMA ÚNICA vez (nunca duplicada por reprocessamento).
 */
export interface IndustrialUnitProgress {
  /** Identificador determinístico de conclusão: `<idempotency_key>#U<n>`. */
  unitKey: string
  /** Posição da unidade na ordem (1-based). */
  position: number
  pointsRequired: number
  pointsDone: number
  /** Trabalho industrial CONCLUÍDO (pontos completos) — distinto de entrega. */
  workCompleted: boolean
  /** Entrega física EFETIVA — SEMPRE false na E2 (é a E3). */
  delivered: boolean
}

/** Evento do histórico append-only da ordem. */
export interface IndustrialOrderHistoryEvent {
  at: string
  kind: string
  description: string
  gpId?: string
}

/** Registro bruto de industrial_cycle_receipts (snake_case do banco). */
export interface IndustrialCycleReceiptRecord {
  id: string
  career_id: string
  user_id: string
  team_id: string
  season_year: number
  gp_id: string
  cycle_key: string
  capacity_points: number
  consumed_points: number
  idle_points: number
  processed_order_ids: string[] | null
  results: unknown | null
  created: string
  updated: string
  expand?: Record<string, unknown>
}

/** Superfície mínima do cliente PocketBase usada por esta camada (injeção em suítes). */
export interface IndustrialPbClient {
  collection: (name: string) => {
    getFullList: (opts?: Record<string, unknown>) => Promise<unknown[]>
    getList: (page: number, perPage: number, opts?: Record<string, unknown>) => Promise<unknown>
    getOne: (id: string, opts?: Record<string, unknown>) => Promise<unknown>
  }
  send: (path: string, opts?: Record<string, unknown>) => Promise<unknown>
}

let pbOverride: IndustrialPbClient | null = null

/** Apenas para suítes isoladas (padrão B1/B2/D1/E1): injeta um cliente falso, sem I/O real. */
export function __setPbClientForTests(client: IndustrialPbClient | null): void {
  pbOverride = client
}

async function getClient(): Promise<IndustrialPbClient> {
  if (pbOverride) return pbOverride
  const mod = await import('@/lib/pocketbase/client')
  return mod.default as unknown as IndustrialPbClient
}

/** Traduz erros do PocketBase para pt-BR com terminologia APEX (nunca erro cru). */
export function translateIndustrialPersistenceError(err: unknown): string {
  const anyErr = err as { status?: number; message?: string; response?: { message?: string } }
  const status = anyErr?.status
  if (status === 404) return 'Ordem industrial não encontrada nesta carreira.'
  if (status === 403)
    return 'Acesso negado: ordens industriais de outras carreiras não podem ser consultadas.'
  if (status === 400)
    return 'Solicitação industrial inválida: verifique carreira, equipe, temporada, família e operação.'
  const raw = anyErr?.response?.message || anyErr?.message
  return raw
    ? 'Falha ao acessar as ordens industriais: ' + raw
    : 'Falha ao acessar as ordens industriais. Tente novamente.'
}

function escapeFilter(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
}

// ---------------------------------------------------------------------------
// Gate de ativação (E2: escritas INDISPONÍVEIS ao jogador enquanto desativada)
// ---------------------------------------------------------------------------

export interface IndustrialActivationState {
  ok: boolean
  enabled: boolean
  reason: string
}

/** Consulta o estado de ativação do novo modelo de engenharia (fonte: backend). */
export async function fetchIndustrialActivation(): Promise<IndustrialActivationState> {
  const client = await getClient()
  try {
    return (await client.send(INDUSTRIAL_ACTIVATION_ROUTE, {
      method: 'GET',
    })) as IndustrialActivationState
  } catch (err) {
    // Falha de rede/rota: conservador — considera desativado.
    return { ok: false, enabled: false, reason: INDUSTRIAL_PERSISTENCE_DISABLED_MESSAGE }
  }
}

/** Garante que a nova engenharia está ativa antes de QUALQUER escrita. */
export async function assertIndustrialPersistenceEnabled(): Promise<void> {
  const activation = await fetchIndustrialActivation()
  if (!activation?.enabled) {
    throw new IndustrialPersistenceError(
      activation?.reason || INDUSTRIAL_PERSISTENCE_DISABLED_MESSAGE,
    )
  }
}

// ---------------------------------------------------------------------------
// Consultas (leitura — regras de API da coleção isolam por dono)
// ---------------------------------------------------------------------------

/** Lista ordens por escopo (carreira obrigatória; equipe/temporada/estado opcionais). */
export async function listIndustrialOrders(params: {
  careerId: string
  teamId?: string
  seasonYear?: number
  state?: IndustrialOrderState
  sort?: string
}): Promise<IndustrialOrderRecord[]> {
  const client = await getClient()
  const filters: string[] = [`career_id = "${escapeFilter(params.careerId)}"`]
  if (params.teamId) filters.push(`team_id = "${escapeFilter(params.teamId)}"`)
  if (typeof params.seasonYear === 'number') filters.push(`season_year = ${params.seasonYear}`)
  if (params.state) filters.push(`state = "${escapeFilter(params.state)}"`)
  try {
    return (await client.collection(INDUSTRIAL_ORDERS_COLLECTION).getFullList({
      filter: filters.join(' && '),
      sort: params.sort ?? 'queue_priority,-created',
    })) as IndustrialOrderRecord[]
  } catch (err) {
    throw new IndustrialPersistenceError(translateIndustrialPersistenceError(err))
  }
}

/** Lista a FILA industrial: ordens não concluídas/canceladas, em ordem de prioridade. */
export async function listIndustrialQueue(params: {
  careerId: string
  teamId: string
  seasonYear: number
}): Promise<IndustrialOrderRecord[]> {
  const rows = await listIndustrialOrders({
    careerId: params.careerId,
    teamId: params.teamId,
    seasonYear: params.seasonYear,
    sort: 'queue_priority,-created',
  })
  return rows.filter(
    (r) =>
      r.state === 'AGUARDANDO_AUTORIZACAO' || r.state === 'NA_FILA' || r.state === 'EM_EXECUCAO',
  )
}

/** Consulta UMA ordem pelo id do registro (dono garantido pela regra de API). */
export async function getIndustrialOrderById(
  recordId: string,
): Promise<IndustrialOrderRecord | null> {
  const client = await getClient()
  try {
    return (await client
      .collection(INDUSTRIAL_ORDERS_COLLECTION)
      .getOne(recordId)) as IndustrialOrderRecord
  } catch (err) {
    const anyErr = err as { status?: number }
    if (anyErr?.status === 404) return null
    throw new IndustrialPersistenceError(translateIndustrialPersistenceError(err))
  }
}

/** Consulta UMA ordem pela chave de idempotência (o cliente só vê as suas). */
export async function getIndustrialOrderByIdempotencyKey(
  idempotencyKey: string,
): Promise<IndustrialOrderRecord | null> {
  const client = await getClient()
  try {
    const rows = (await client.collection(INDUSTRIAL_ORDERS_COLLECTION).getList(1, 1, {
      filter: `idempotency_key = "${escapeFilter(idempotencyKey)}"`,
    })) as { items: IndustrialOrderRecord[] }
    return rows.items[0] ?? null
  } catch (err) {
    throw new IndustrialPersistenceError(translateIndustrialPersistenceError(err))
  }
}

/** Histórico de produção: ordens concluídas do escopo (mais recentes primeiro). */
export async function listIndustrialProductionHistory(params: {
  careerId: string
  teamId?: string
  seasonYear?: number
}): Promise<IndustrialOrderRecord[]> {
  const rows = await listIndustrialOrders({
    careerId: params.careerId,
    teamId: params.teamId,
    seasonYear: params.seasonYear,
    sort: '-updated',
  })
  return rows.filter((r) => r.state === 'CONCLUIDA' || r.state === 'CANCELADA')
}

/** Lista os recibos de ciclos produtivos por escopo (mais recentes primeiro). */
export async function listIndustrialCycleReceipts(params: {
  careerId: string
  teamId?: string
  seasonYear?: number
  sort?: string
}): Promise<IndustrialCycleReceiptRecord[]> {
  const client = await getClient()
  const filters: string[] = [`career_id = "${escapeFilter(params.careerId)}"`]
  if (params.teamId) filters.push(`team_id = "${escapeFilter(params.teamId)}"`)
  if (typeof params.seasonYear === 'number') filters.push(`season_year = ${params.seasonYear}`)
  try {
    return (await client.collection(INDUSTRIAL_CYCLE_RECEIPTS_COLLECTION).getFullList({
      filter: filters.join(' && '),
      sort: params.sort ?? '-created',
    })) as IndustrialCycleReceiptRecord[]
  } catch (err) {
    throw new IndustrialPersistenceError(translateIndustrialPersistenceError(err))
  }
}

/** Consulta o recibo de UM GP (idempotência: recibo existente é devolvido intacto). */
export async function getIndustrialCycleReceiptByGp(params: {
  careerId: string
  teamId: string
  seasonYear: number
  gpId: string
}): Promise<IndustrialCycleReceiptRecord | null> {
  const client = await getClient()
  const cycleKey = buildIndustrialCycleKey({
    careerId: params.careerId,
    teamId: params.teamId,
    seasonYear: params.seasonYear,
    gpId: params.gpId,
  })
  try {
    const rows = (await client.collection(INDUSTRIAL_CYCLE_RECEIPTS_COLLECTION).getList(1, 1, {
      filter: `career_id = "${escapeFilter(params.careerId)}" && cycle_key = "${escapeFilter(cycleKey)}"`,
    })) as { items: IndustrialCycleReceiptRecord[] }
    return rows.items[0] ?? null
  } catch (err) {
    throw new IndustrialPersistenceError(translateIndustrialPersistenceError(err))
  }
}

// ---------------------------------------------------------------------------
// Escritas — SOMENTE via rotas autorizadas do servidor (nunca via API pública)
// ---------------------------------------------------------------------------

export interface CreateIndustrialOrderServerResult {
  ok: boolean
  idempotent: boolean
  noopReason?: string
  order?: {
    id: string
    idempotencyKey: string
    state: IndustrialOrderState
    financeState: IndustrialFinanceState
    unitCostAuthorized: number
    totalCostAuthorized: number
    pointsRequired: number
    unitProgress: IndustrialUnitProgress[]
  }
}

/**
 * Registra uma ordem industrial de forma IDEMPOTENTE via rota autorizada do
 * SERVIDOR (createRule é nulo — o cliente nunca grava direto). Custos, pontos,
 * estados e progresso por unidade são derivados NO BACKEND das configurações
 * canônicas da E1; a unicidade da chave é garantida pelo banco mesmo sob
 * requisições concorrentes.
 */
export async function createIndustrialOrderViaServer(params: {
  careerId: string
  teamId: string
  seasonYear: number
  operation: 'FABRICATION' | 'REVISION' | 'EMERGENCY_FABRICATION'
  componentType: ChassisComponentCostKey
  specificationId?: string
  physicalUnitId?: string
  quantity: number
  integrityPct?: number
  queuePriority?: number
  requestGpId?: string
}): Promise<CreateIndustrialOrderServerResult> {
  await assertIndustrialPersistenceEnabled()
  const client = await getClient()
  const idempotencyKey = buildIndustrialOrderKey({
    careerId: params.careerId,
    teamId: params.teamId,
    seasonYear: params.seasonYear,
    operation: params.operation,
    componentType: params.componentType,
    physicalUnitId: params.physicalUnitId,
    requestGpId: params.requestGpId,
  })
  try {
    return (await client.send(INDUSTRIAL_ORDERS_CREATE_ROUTE, {
      method: 'POST',
      body: {
        career_id: params.careerId,
        team_id: params.teamId,
        season_year: params.seasonYear,
        operation: params.operation,
        component_type: params.componentType,
        specification_id: params.specificationId,
        physical_unit_id: params.physicalUnitId,
        quantity: params.quantity,
        integrity_pct: params.integrityPct,
        queue_priority: params.queuePriority,
        request_gp_id: params.requestGpId,
      },
    })) as CreateIndustrialOrderServerResult
  } catch (err) {
    throw new IndustrialPersistenceError(translateIndustrialPersistenceError(err))
  }
}

export interface ProcessIndustrialCycleServerResult {
  ok: boolean
  idempotent: boolean
  noopReason?: string
  receipt?: {
    id: string
    cycleKey: string
    capacityPoints: number
    consumedPoints: number
    idlePoints: number
    processedOrderIds: string[]
  }
  orders?: Array<{
    id: string
    state: IndustrialOrderState
    pointsConsumed: number
    pointsRequired: number
    completedUnits: number
  }>
}

/**
 * Processa o CICLO PRODUTIVO de um GP de forma TRANSACIONAL via rota
 * autorizada do SERVIDOR: progresso das ordens + recibo são gravados na MESMA
 * transação — se a transação falhar, nenhum progresso parcial inconsistente
 * permanece. Reprocessar o MESMO GP devolve o recibo existente SEM conceder
 * capacidade nova (idempotência garantida pelo índice único do banco).
 * O cliente NÃO informa capacidade, progresso nem custos — todos derivados
 * no backend das configurações canônicas da E1.
 */
export async function processIndustrialCycleViaServer(params: {
  careerId: string
  teamId: string
  seasonYear: number
  gpId: string
}): Promise<ProcessIndustrialCycleServerResult> {
  await assertIndustrialPersistenceEnabled()
  const client = await getClient()
  const cycleKey = buildIndustrialCycleKey({
    careerId: params.careerId,
    teamId: params.teamId,
    seasonYear: params.seasonYear,
    gpId: params.gpId,
  })
  try {
    return (await client.send(INDUSTRIAL_CYCLE_PROCESS_ROUTE, {
      method: 'POST',
      body: {
        career_id: params.careerId,
        team_id: params.teamId,
        season_year: params.seasonYear,
        gp_id: params.gpId,
      } as Record<string, unknown>,
    })) as ProcessIndustrialCycleServerResult
  } catch (err) {
    throw new IndustrialPersistenceError(translateIndustrialPersistenceError(err))
  }
}

/**
 * Cancela uma ordem industrial ANTES DO INÍCIO via rota autorizada do SERVIDOR
 * (E3-A2): bloqueio pós-início, estorno integral do valor EFETIVAMENTE pago
 * (lido do recibo original FIN#<chave>), recibo compensatório EST#<chave>,
 * recomposição de caixa e teto orçamentário e estado CANCELADA — tudo em UMA
 * transação do PocketBase. O cliente NUNCA envia custos, valores de estorno ou
 * estados financeiros: o servidor decide tudo a partir do ledger canônico.
 * Reprocessar a mesma solicitação devolve o resultado original (idempotência
 * pela chave EST# e pelo índice único do ledger).
 */
export interface CancelIndustrialOrderServerResult {
  ok: boolean
  disabled?: boolean
  idempotent: boolean
  cancelled: boolean
  refunded?: boolean
  refundedAmount?: number
  reason?: string
  order?: {
    id: string
    idempotencyKey: string
    state: IndustrialOrderState
    financeState: IndustrialFinanceState
    totalCostAuthorized: number
    pointsConsumed: number
    quantityCompleted: number
    financeEntryId: string
  }
  refundReceipt?: {
    id: string
    idempotencyKey: string
    actionType: string
    status: string
  } | null
  state?: {
    cashBalance: number
    costCapSpent: number
    costCapBudget: number
    reservedCash: number
    reservedCostCap: number
  }
  message?: string
}

/**
 * Autoriza financeiramente uma ordem industrial convencional via rota
 * autorizada do SERVIDOR (E3-A1): validação do saldo (INV-05) e do teto
 * (INV-04) com reservas, débito INTEGRAL no ledger canônico career_receipts
 * (recibo FIN#<chave>), consumo de cash_balance/cost_cap_spent e transição
 * AGUARDANDO_AUTORIZACAO → NA_FILA — tudo em UMA transação do PocketBase.
 * O cliente NUNCA informa custo, estado financeiro ou pontos: qualquer valor
 * enviado nessas circunstâncias é IGNORADO — tudo é derivado no backend.
 * Reprocessar a MESMA solicitação devolve a ordem/recibo ORIGINAIS
 * (idempotência pela chave FIN# e pelo índice único idx_ind_order_idem).
 */
export interface AuthorizeIndustrialOrderServerResult {
  ok: boolean
  disabled?: boolean
  idempotent: boolean
  authorized: boolean
  reason?: string
  order?: {
    id: string
    idempotencyKey: string
    state: IndustrialOrderState
    financeState: IndustrialFinanceState
    unitCostAuthorized: number
    totalCostAuthorized: number
    pointsRequired: number
    financeEntryId: string
  }
  receipt?: {
    id: string
    idempotencyKey: string
    actionType: string
    status: string
  } | null
  state?: {
    cashBalance: number
    costCapSpent: number
    costCapBudget: number
    reservedCash: number
    reservedCostCap: number
  }
  message?: string
}

export async function authorizeIndustrialOrderViaServer(params: {
  careerId: string
  teamId: string
  seasonYear: number
  orderId?: string
  operation?: 'FABRICATION' | 'REVISION' | 'EMERGENCY_FABRICATION'
  componentType?: ChassisComponentCostKey
  specificationId?: string
  physicalUnitId?: string
  requestGpId?: string
  quantity?: number
  queuePriority?: number
}): Promise<AuthorizeIndustrialOrderServerResult> {
  await assertIndustrialPersistenceEnabled()
  const client = await getClient()
  try {
    return (await client.send(INDUSTRIAL_ORDERS_AUTHORIZE_ROUTE, {
      method: 'POST',
      body: {
        career_id: params.careerId,
        team_id: params.teamId,
        season_year: params.seasonYear,
        order_id: params.orderId,
        operation: params.operation,
        component_type: params.componentType,
        specification_id: params.specificationId,
        physical_unit_id: params.physicalUnitId,
        request_gp_id: params.requestGpId,
        quantity: params.quantity,
        queue_priority: params.queuePriority,
      },
    })) as AuthorizeIndustrialOrderServerResult
  } catch (err) {
    throw new IndustrialPersistenceError(translateIndustrialPersistenceError(err))
  }
}

export async function cancelIndustrialOrderViaServer(params: {
  careerId: string
  teamId: string
  seasonYear: number
  orderId?: string
  operation?: 'FABRICATION' | 'REVISION' | 'EMERGENCY_FABRICATION'
  componentType?: ChassisComponentCostKey
  physicalUnitId?: string
  requestGpId?: string
}): Promise<CancelIndustrialOrderServerResult> {
  const client = await getClient()
  try {
    return (await client.send(INDUSTRIAL_ORDERS_CANCEL_ROUTE, {
      method: 'POST',
      body: {
        career_id: params.careerId,
        team_id: params.teamId,
        season_year: params.seasonYear,
        order_id: params.orderId,
        operation: params.operation,
        component_type: params.componentType,
        physical_unit_id: params.physicalUnitId,
        request_gp_id: params.requestGpId,
      },
    })) as CancelIndustrialOrderServerResult
  } catch (err) {
    throw new IndustrialPersistenceError(translateIndustrialPersistenceError(err))
  }
}

/** Rota autorizada do servidor para fabricação emergencial (E3-B2-A). */
export const INDUSTRIAL_ORDERS_EMERGENCY_ROUTE =
  '/backend/v1/engineering/industrial-orders/emergency'

/** Ordem industrial devolvida pela rota emergencial (camelCase do DTO do servidor). */
export interface EmergencyIndustrialOrderDto {
  id: string
  idempotencyKey: string
  state: IndustrialOrderState
  financeState: IndustrialFinanceState
  operation: string
  componentType: ChassisComponentCostKey
  specificationId: string
  unitCostAuthorized: number
  totalCostAuthorized: number
  quantityCompleted: number
  financeEntryId: string
  requestGpId: string
  unitProgress: IndustrialUnitProgress[] | null
}

/** Recibo financeiro canônico (career_receipts) devolvido pela rota emergencial. */
export interface EmergencyReceiptDto {
  id: string
  idempotencyKey: string
  actionType: string
  status: string
  payload: Record<string, unknown> | null
}

/** Unidade física entregue (car_components) devolvida pela rota emergencial. */
export interface EmergencyUnitDto {
  id: string
  physicalSerial: string
  componentType: ChassisComponentCostKey
  specificationId: string
  conditionPct: number
  mileageKm: number
  status: string
  isInstalled: boolean
  deliveryKey: string
  industrialOrderId: string
  industrialOrderKey: string
}

/** Estado financeiro da carreira devolvido pela rota emergencial (pós-operação). */
export interface EmergencyCareerStateDto {
  cashBalance: number
  costCapSpent: number
  costCapBudget: number
  reservedCash: number
  reservedCostCap: number
}

/** Resposta EFETIVA da rota POST /backend/v1/engineering/industrial-orders/emergency. */
export interface EmergencyFabricationServerResult {
  ok: boolean
  /** Gate INDUSTRIAL_ORDERS_ENABLED=false: a rota responde explicitamente sem efeito. */
  disabled?: boolean
  /** Reprocessamento da MESMA solicitação: ordem/recibo/unidade ORIGINAIS devolvidos. */
  idempotent?: boolean
  authorized: boolean
  delivered: boolean
  reason?: string
  order?: EmergencyIndustrialOrderDto
  receipt?: EmergencyReceiptDto
  unit?: EmergencyUnitDto
  state?: EmergencyCareerStateDto
  message?: string
}

/**
 * Solicita uma FABRICAÇÃO EMERGENCIAL via rota autorizada exclusiva do
 * SERVIDOR (E3-B2-A): autorização + entrega física imediata em UMA transação.
 * NUNCA usa as rotas convencionais create/authorize. O cliente envia
 * exclusivamente o escopo canônico (career_id, team_id, season_year,
 * component_type, specification_id, request_gp_id) — custo (150% do
 * convencional), quantidade (= 1), pontos (= 0), estados e chaves de
 * idempotência são derivados NO BACKEND das configurações canônicas.
 * Idempotência canônica preservada: a chave IND-...#EMERGENCY_FABRICATION#<família>
 * é construída pelo servidor; reprocessar a MESMA solicitação devolve os
 * originais sem segundo débito. Reprocessar com parâmetros diferentes é
 * rejeitado.
 */
export async function requestEmergencyFabrication(params: {
  careerId: string
  teamId: string
  seasonYear: number
  componentType: ChassisComponentCostKey
  specificationId: string
  requestGpId: string
}): Promise<EmergencyFabricationServerResult> {
  await assertIndustrialPersistenceEnabled()
  const client = await getClient()
  try {
    return (await client.send(INDUSTRIAL_ORDERS_EMERGENCY_ROUTE, {
      method: 'POST',
      body: {
        career_id: params.careerId,
        team_id: params.teamId,
        season_year: params.seasonYear,
        component_type: params.componentType,
        specification_id: params.specificationId,
        request_gp_id: params.requestGpId,
      },
    })) as EmergencyFabricationServerResult
  } catch (err) {
    throw new IndustrialPersistenceError(translateIndustrialPersistenceError(err))
  }
}

/** Erro canônico da camada de persistência (mensagens pt-BR, terminologia APEX). */
export class IndustrialPersistenceError extends Error {}
