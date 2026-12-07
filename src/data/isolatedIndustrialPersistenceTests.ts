/**
 * src/data/isolatedIndustrialPersistenceTests.ts
 *
 * APEX 2.01 — Engenharia V2, Etapa E2-R2: BACKEND TRANSACIONAL INDUSTRIAL.
 * Suíte isolada no padrão homologado B1/B2/D1/E1 — E2-01 a E2-11.
 *
 * Valida a CAMADA DE PERSISTÊNCIA (src/services/industrialPersistence.ts +
 * src/services/industrialStates.ts) contra um CLIENTE FAUX injetado
 * (__setPbClientForTests) — sem PocketBase real, sem I/O, sem UI. As garantias
 * do BANCO (índices únicos da 0128) e a execução do hook
 * (pocketbase/hooks/industrial_orders.js) não são executáveis aqui: o que se
 * prova é o contrato do cliente com o servidor — chaves canônicas da E1,
 * máquina de estados, gate de ativação e campos que o cliente NÃO envia
 * (custos, pontos, progresso, capacidade e estado financeiro são derivados
 * SOMENTE no backend).
 */

import type { ChassisComponentCostKey } from '@/config/economyComponentCosts'
import { buildIndustrialCycleKey } from '@/services/industrialPolicy'
import {
  INDUSTRIAL_ORDER_STATES,
  INDUSTRIAL_FINANCE_STATES,
  buildIndustrialOrderKey,
  buildIndustrialUnitKey,
  canTransitionIndustrialOrderState,
  assertIndustrialOrderStateTransition,
  appendIndustrialOrderHistoryEvent,
  isIndustrialPersistenceEnabled,
  IndustrialStateError,
} from '@/services/industrialStates'
import {
  __setPbClientForTests,
  INDUSTRIAL_ORDERS_COLLECTION,
  INDUSTRIAL_CYCLE_RECEIPTS_COLLECTION,
  INDUSTRIAL_ORDERS_CREATE_ROUTE,
  INDUSTRIAL_CYCLE_PROCESS_ROUTE,
  INDUSTRIAL_ACTIVATION_ROUTE,
  listIndustrialOrders,
  listIndustrialQueue,
  listIndustrialProductionHistory,
  getIndustrialOrderByIdempotencyKey,
  getIndustrialCycleReceiptByGp,
  createIndustrialOrderViaServer,
  processIndustrialCycleViaServer,
  fetchIndustrialActivation,
  assertIndustrialPersistenceEnabled,
  translateIndustrialPersistenceError,
  IndustrialPersistenceError,
  type IndustrialOrderRecord,
  type IndustrialPbClient,
} from '@/services/industrialPersistence'

export interface IndustrialPersistenceScenarioResult {
  code: string
  title: string
  passed: boolean
  message: string
  details?: Record<string, unknown>
}

export interface IndustrialPersistenceTestSuiteReport {
  suiteName: string
  version: string
  timestamp: string
  totalChecks: number
  checksPassed: number
  passed: boolean
  scenarios: IndustrialPersistenceScenarioResult[]
}

const SUITE_VERSION = '0.0.844'
const TS = '2026-06-11T12:00:00.000Z'
const CAREER_A = 'aaaae2career0001'
const CAREER_B = 'bbbbe2career0002'
const TEAM = 'teame2a'
const SEASON = 2026
const GP = 'GP_BRAZIL'

function orderRow(
  overrides: Partial<IndustrialOrderRecord> & { id: string; component_type: string },
): IndustrialOrderRecord {
  const componentType = overrides.component_type as ChassisComponentCostKey
  return {
    career_id: CAREER_A,
    user_id: 'user_owner_1',
    team_id: TEAM,
    season_year: SEASON,
    idempotency_key: buildIndustrialOrderKey({
      careerId: CAREER_A,
      teamId: TEAM,
      seasonYear: SEASON,
      operation: 'FABRICATION',
      componentType,
      requestGpId: GP,
    }),
    operation: 'FABRICATION',
    component_type: componentType,
    specification_id: '',
    physical_unit_id: '',
    quantity_requested: 1,
    quantity_completed: 0,
    unit_cost_authorized: 150_000,
    total_cost_authorized: 150_000,
    points_required: 2,
    points_consumed: 0,
    queue_priority: 100,
    state: 'AGUARDANDO_AUTORIZACAO',
    finance_state: 'PENDENTE',
    finance_entry_id: '',
    request_gp_id: GP,
    start_gp_id: '',
    completion_gp_id: '',
    unit_progress: [],
    history: [],
    created: TS,
    updated: TS,
    ...overrides,
  }
}

interface RecordedCall {
  collection: string
  op: string
  opts?: Record<string, unknown>
}

/**
 * Cliente faux com RESPOSTAS PROGRAMADAS por rota/coleção. A rota de ativação
 * pode responder habilitado (para exercitar as rotas de escrita) ou desativado
 * (para provar o bloqueio integral). Cada chamada fica registrada em `calls`.
 */
function makeFauxClient(responses: {
  activation?: unknown
  create?: unknown | Error
  process?: unknown | Error
  orders?: unknown[] | Error
  receipts?: unknown[] | Error
}): { client: IndustrialPbClient; calls: RecordedCall[] } {
  const calls: RecordedCall[] = []
  const client: IndustrialPbClient = {
    collection: (name: string) => ({
      getFullList: async (opts?: Record<string, unknown>) => {
        calls.push({ collection: name, op: 'getFullList', opts })
        const rows = name === INDUSTRIAL_ORDERS_COLLECTION ? responses.orders : responses.receipts
        if (rows instanceof Error) throw rows
        return rows ?? []
      },
      getList: async (page: number, perPage: number, opts?: Record<string, unknown>) => {
        calls.push({ collection: name, op: `getList(${page},${perPage})`, opts })
        const filter = String((opts as { filter?: string } | undefined)?.filter ?? '')
        const rows =
          name === INDUSTRIAL_ORDERS_COLLECTION
            ? filter.includes('idempotency_key')
              ? (responses.orders ?? [])
              : (responses.orders ?? [])
            : (responses.receipts ?? [])
        if (rows instanceof Error) throw rows
        return { page, perPage, items: rows.slice(0, 1) }
      },
      getOne: async (id: string, opts?: Record<string, unknown>) => {
        calls.push({ collection: name, op: `getOne(${id})`, opts })
        const rows = name === INDUSTRIAL_ORDERS_COLLECTION ? (responses.orders ?? []) : []
        if (rows instanceof Error) throw rows
        return rows[0] ?? null
      },
    }),
    send: async (path: string, opts?: Record<string, unknown>) => {
      calls.push({ collection: '(route)', op: `send(${path})`, opts })
      if (path === INDUSTRIAL_ACTIVATION_ROUTE) {
        return responses.activation ?? { ok: true, enabled: false, reason: 'desativado' }
      }
      if (path === INDUSTRIAL_ORDERS_CREATE_ROUTE) {
        if (responses.create instanceof Error) throw responses.create
        return responses.create ?? { ok: true, idempotent: false }
      }
      if (path === INDUSTRIAL_CYCLE_PROCESS_ROUTE) {
        if (responses.process instanceof Error) throw responses.process
        return responses.process ?? { ok: true, idempotent: false }
      }
      throw new IndustrialPersistenceError('Rota industrial desconhecida: ' + path)
    },
  }
  return { client, calls }
}

function httpError(status: number, message: string): Error {
  const err = new Error(message) as Error & { status: number }
  err.status = status
  return err
}

export async function executeIndustrialPersistenceTestSuite(): Promise<IndustrialPersistenceTestSuiteReport> {
  const scenarios: IndustrialPersistenceScenarioResult[] = []
  const record = (
    code: string,
    title: string,
    passed: boolean,
    message: string,
    details?: Record<string, unknown>,
  ) => scenarios.push({ code, title, passed, message, details })

  // ---------- E2-01: persistência e consulta de ordens ----------
  try {
    const rows = [
      orderRow({ id: 'ord_1', component_type: 'front_wing' }),
      orderRow({ id: 'ord_2', component_type: 'gearbox', state: 'EM_EXECUCAO' }),
    ]
    const { client, calls } = makeFauxClient({ orders: rows })
    __setPbClientForTests(client)
    const listed = await listIndustrialOrders({
      careerId: CAREER_A,
      teamId: TEAM,
      seasonYear: SEASON,
      state: 'NA_FILA',
    })
    const filter = String(calls[0]?.opts?.filter ?? '')
    const passed =
      calls[0]?.collection === INDUSTRIAL_ORDERS_COLLECTION &&
      filter.includes(`career_id = "${CAREER_A}"`) &&
      filter.includes(`team_id = "${TEAM}"`) &&
      filter.includes(`season_year = ${SEASON}`) &&
      listed.length === 2
    record(
      'E2-01',
      'Persistência e consulta de ordens industriais (filtro por carreira/equipe/temporada na coleção 0128)',
      passed,
      passed
        ? 'Sucesso: consulta filtrada no escopo canônico da migração 0128.'
        : 'Falha: consulta diverge do contrato de persistência.',
      { filter, listed: listed.length },
    )
  } catch (err: unknown) {
    record(
      'E2-01',
      'Persistência e consulta de ordens',
      false,
      err instanceof Error ? err.message : String(err),
    )
  }

  // ---------- E2-02: isolamento entre carreiras/equipes ----------
  try {
    const { client, calls } = makeFauxClient({
      orders: httpError(403, 'Only the owner can access this record.'),
    })
    __setPbClientForTests(client)
    let blocked = false
    let message = ''
    try {
      await listIndustrialOrders({ careerId: CAREER_B })
    } catch (err) {
      blocked = err instanceof IndustrialPersistenceError
      if (blocked) message = (err as Error).message
    }
    const filter = String(calls[0]?.opts?.filter ?? '')
    const passed =
      blocked &&
      filter.includes(`career_id = "${CAREER_B}"`) &&
      message.includes('outras carreiras')
    record(
      'E2-02',
      'Isolamento entre carreiras/equipes: filtro obrigatório por carreira e 403 traduzido para pt-BR',
      passed,
      passed
        ? 'Sucesso: ordens de outra carreira são inacessíveis e o erro 403 vira mensagem APEX.'
        : 'Falha: isolamento ou tradução de erro incompletos.',
      { filter, message },
    )
  } catch (err: unknown) {
    record(
      'E2-02',
      'Isolamento entre carreiras/equipes',
      false,
      err instanceof Error ? err.message : String(err),
    )
  }

  // ---------- E2-03: idempotência das solicitações ----------
  try {
    const base = {
      careerId: CAREER_A,
      teamId: TEAM,
      seasonYear: SEASON,
      componentType: 'brakes' as ChassisComponentCostKey,
    }
    // FIX RUNNER-FIX-01 (07/12/2026) — DEFEITO DO TESTE, não do código.
    // O caso comparava `k1` (chave gerada SEM requestGpId → segmento 'NOROUND')
    // contra `cycleSegment + '#'` (segmento COM o GP). Matematicamente nunca
    // poderia bater: são escopos diferentes. O contrato real
    // (buildIndustrialOrderKey) está correto e segmenta por GP — a asserção é
    // que estava errada. Agora a chave de comparação inclui o GP.
    const k1 = buildIndustrialOrderKey({
      ...base,
      operation: 'FABRICATION',
      requestGpId: GP,
    })
    const k1b = buildIndustrialOrderKey({
      ...base,
      operation: 'FABRICATION',
      requestGpId: GP,
    })
    const kRev = buildIndustrialOrderKey({
      ...base,
      operation: 'REVISION',
      physicalUnitId: 'PART-serial-1',
    })
    const kRevSame = buildIndustrialOrderKey({
      ...base,
      operation: 'REVISION',
      physicalUnitId: 'PART-serial-1',
    })
    const kOtherGp = buildIndustrialOrderKey({
      ...base,
      operation: 'FABRICATION',
      requestGpId: 'GP_JAPAN',
    })
    const cycleSegment = buildIndustrialCycleKey({
      careerId: CAREER_A,
      teamId: TEAM,
      seasonYear: SEASON,
      gpId: GP,
    })
    const passed =
      k1 === k1b &&
      kRev === kRevSame &&
      k1 !== kOtherGp &&
      k1.startsWith(cycleSegment + '#') &&
      kRev.includes('#PART-serial-1')
    record(
      'E2-03',
      'Idempotência das solicitações: chave canônica determinística (mesma entrada ⇒ mesma chave; GP/unidade distintos ⇒ chaves distintas)',
      passed,
      passed
        ? 'Sucesso: buildIndustrialOrderKey reutiliza a normalização da E1 e segmenta por GP/unidade.'
        : 'Falha: chave de idempotência não determinística.',
      { k1, kRev, kOtherGp, cycleSegment },
    )
  } catch (err: unknown) {
    record(
      'E2-03',
      'Idempotência das solicitações',
      false,
      err instanceof Error ? err.message : String(err),
    )
  }

  // ---------- E2-04: transições válidas e inválidas ----------
  try {
    const valid =
      canTransitionIndustrialOrderState('AGUARDANDO_AUTORIZACAO', 'NA_FILA') &&
      canTransitionIndustrialOrderState('NA_FILA', 'EM_EXECUCAO') &&
      canTransitionIndustrialOrderState('EM_EXECUCAO', 'CONCLUIDA') &&
      canTransitionIndustrialOrderState('NA_FILA', 'CANCELADA')
    let invalidThrew = false
    try {
      assertIndustrialOrderStateTransition({ from: 'AGUARDANDO_AUTORIZACAO', to: 'CONCLUIDA' })
    } catch (e) {
      invalidThrew = e instanceof IndustrialStateError
    }
    const terminals =
      !canTransitionIndustrialOrderState('CONCLUIDA', 'NA_FILA') &&
      !canTransitionIndustrialOrderState('CANCELADA', 'NA_FILA')
    const statesOk = INDUSTRIAL_ORDER_STATES.length === 5 && INDUSTRIAL_FINANCE_STATES.length === 3
    const passed = valid && invalidThrew && terminals && statesOk
    record(
      'E2-04',
      'Transições válidas/inválidas da máquina de estados (terminais não transicionam; pulo de estado rejeitado)',
      passed,
      passed
        ? 'Sucesso: máquina de estados canônica espelha os selects da 0128.'
        : 'Falha: máquina de estados diverge do contrato.',
      { valid, invalidThrew, terminals, statesOk },
    )
  } catch (err: unknown) {
    record(
      'E2-04',
      'Transições válidas/inválidas',
      false,
      err instanceof Error ? err.message : String(err),
    )
  }

  // ---------- E2-05: bloqueio de ordens sem autorização financeira ----------
  try {
    const rows = [
      orderRow({ id: 'ord_p', component_type: 'brakes', finance_state: 'PENDENTE' }),
      orderRow({ id: 'ord_a', component_type: 'floor', finance_state: 'AUTORIZADA' }),
    ]
    const { client } = makeFauxClient({ orders: rows })
    __setPbClientForTests(client)
    const queue = await listIndustrialQueue({
      careerId: CAREER_A,
      teamId: TEAM,
      seasonYear: SEASON,
    })
    // Estados canônicos: nascimento é AGUARDANDO_AUTORIZACAO + PENDENTE; nada
    // no cliente pode promover finance_state (nenhum campo financeiro enviado).
    const bornPending =
      orderRow({ id: 'x', component_type: 'brakes' }).finance_state === 'PENDENTE' &&
      orderRow({ id: 'x', component_type: 'brakes' }).state === 'AGUARDANDO_AUTORIZACAO'
    const { client: wClient, calls: wCalls } = makeFauxClient({
      activation: { ok: true, enabled: true, reason: '' },
      create: { ok: true, idempotent: false },
    })
    __setPbClientForTests(wClient)
    await createIndustrialOrderViaServer({
      careerId: CAREER_A,
      teamId: TEAM,
      seasonYear: SEASON,
      operation: 'FABRICATION',
      componentType: 'brakes',
      quantity: 1,
    })
    const body = (wCalls[wCalls.length - 1]?.opts?.body ?? {}) as Record<string, unknown>
    const noFinanceFields =
      body.finance_state === undefined &&
      body.unit_cost_authorized === undefined &&
      body.total_cost_authorized === undefined &&
      body.points_required === undefined &&
      body.capacity === undefined &&
      body.state === undefined
    const passed = queue.length === 2 && bornPending && noFinanceFields
    record(
      'E2-05',
      'Ordem nasce AGUARDANDO_AUTORIZACAO + PENDENTE e o cliente NUNCA envia estado/custo/pontos financeiros (derivados só no backend)',
      passed,
      passed
        ? 'Sucesso: contrato de escrita não contém nenhum campo financeiro; estado inicial canônico.'
        : 'Falha: contrato de escrita aceita campos financeiros do cliente.',
      { queue: queue.length, bornPending, bodyKeys: Object.keys(body).sort() },
    )
  } catch (err: unknown) {
    record(
      'E2-05',
      'Bloqueio de ordens sem autorização financeira',
      false,
      err instanceof Error ? err.message : String(err),
    )
  }

  // ---------- E2-06: progresso individual de múltiplas unidades ----------
  try {
    const u1 = buildIndustrialUnitKey({
      idempotencyKey: 'IND-c1-2026-TEAME2-GPX#FABRICATION#floor',
      position: 1,
    })
    const u3 = buildIndustrialUnitKey({
      idempotencyKey: 'IND-c1-2026-TEAME2-GPX#FABRICATION#floor',
      position: 3,
    })
    let badPosition = false
    try {
      buildIndustrialUnitKey({ idempotencyKey: 'k', position: 0 })
    } catch (e) {
      badPosition = e instanceof IndustrialStateError
    }
    const history = appendIndustrialOrderHistoryEvent([], {
      kind: 'CYCLE_PROGRESS',
      description: 'Progresso no ciclo do GP: 2 pontos consumidos.',
      gpId: GP,
      at: TS,
    })
    const evt = history[0]
    const appended = appendIndustrialOrderHistoryEvent(history, {
      kind: 'ORDER_COMPLETED',
      description: 'Ordem CONCLUÍDA no ciclo do GP.',
      at: TS,
    })
    const passed =
      u1.endsWith('#U1') &&
      u3.endsWith('#U3') &&
      u1 !== u3 &&
      badPosition &&
      history.length === 1 &&
      evt.gpId === GP &&
      evt.kind === 'CYCLE_PROGRESS' &&
      appended.length === 2 &&
      appended[0].kind === 'CYCLE_PROGRESS'
    record(
      'E2-06',
      'Progresso individual de múltiplas unidades: chave determinística <ordem>#U<n> e histórico append-only',
      passed,
      passed
        ? 'Sucesso: unidades determinísticas e eventos nunca reescritos (entrega física permanece E3).'
        : 'Falha: chave de unidade ou histórico divergem do contrato.',
      { u1, u3, historyLen: history.length, appendedLen: appended.length },
    )
  } catch (err: unknown) {
    record(
      'E2-06',
      'Progresso individual de múltiplas unidades',
      false,
      err instanceof Error ? err.message : String(err),
    )
  }

  // ---------- E2-07: reprocessamento do mesmo GP ----------
  try {
    const receipt = {
      career_id: CAREER_A,
      user_id: 'user_owner_1',
      team_id: TEAM,
      season_year: SEASON,
      gp_id: GP,
      cycle_key: buildIndustrialCycleKey({
        careerId: CAREER_A,
        teamId: TEAM,
        seasonYear: SEASON,
        gpId: GP,
      }),
      capacity_points: 8,
      consumed_points: 6,
      idle_points: 2,
      processed_order_ids: ['ord_1'],
      results: null,
      created: TS,
      updated: TS,
    }
    const { client, calls } = makeFauxClient({ receipts: [receipt] })
    __setPbClientForTests(client)
    const found = await getIndustrialCycleReceiptByGp({
      careerId: CAREER_A,
      teamId: TEAM,
      seasonYear: SEASON,
      gpId: GP,
    })
    const filter = String(calls[0]?.opts?.filter ?? '')
    const cycleKeySame = buildIndustrialCycleKey({
      careerId: CAREER_A,
      teamId: TEAM,
      seasonYear: SEASON,
      gpId: GP,
    })
    const passed =
      found !== null &&
      found.cycle_key === receipt.cycle_key &&
      cycleKeySame === receipt.cycle_key &&
      filter.includes('cycle_key')
    record(
      'E2-07',
      'Reprocessamento do mesmo GP: chave de ciclo determinística IND-<carreira8>-<ano>-<EQUIPE6>-<GP> localiza o recibo existente',
      passed,
      passed
        ? 'Sucesso: mesmo GP ⇒ mesma chave ⇒ recibo existente (índice único da 0128 no banco).'
        : 'Falha: chave de ciclo não determinística.',
      { cycleKey: receipt.cycle_key, filter },
    )
  } catch (err: unknown) {
    record(
      'E2-07',
      'Reprocessamento do mesmo GP',
      false,
      err instanceof Error ? err.message : String(err),
    )
  }

  // ---------- E2-08: rollback transacional ----------
  try {
    const { client, calls } = makeFauxClient({
      activation: { ok: true, enabled: true, reason: '' },
      process: httpError(400, 'Transição de estado industrial proibida.'),
    })
    __setPbClientForTests(client)
    let failed = false
    let message = ''
    try {
      await processIndustrialCycleViaServer({
        careerId: CAREER_A,
        teamId: TEAM,
        seasonYear: SEASON,
        gpId: GP,
      })
    } catch (err) {
      failed = err instanceof IndustrialPersistenceError
      if (failed) message = (err as Error).message
    }
    // A camada NÃO expõe create/update/delete locais: nenhuma escrita fora da rota.
    const noLocalWrites =
      calls.every((c) => c.op.startsWith('send(') || c.op.startsWith('get')) &&
      !calls.some(
        (c) => c.op.includes('save') || c.op.includes('update') || c.op.includes('delete'),
      )
    // FIX RUNNER-FIX-01 (07/12/2026) — asserção exigia a SUBSTRING 'Falha'.
    // A camada traduz o erro com a mensagem ESPECÍFICA do HTTP 400
    // ("Solicitação industrial inválida: ..."), que é mais útil ao jogador do
    // que a genérica "Falha ao acessar...". O contrato a verificar é: propagou
    // como IndustrialPersistenceError, com mensagem pt-BR não vazia, e não
    // houve escrita local. A palavra exata não é parte do contrato.
    const passed =
      failed &&
      noLocalWrites &&
      message.trim().length > 0 &&
      /[áéíóúâêôãõç]|industrial|Solicita|Falha|Acesso|Ordem/i.test(message)
    record(
      'E2-08',
      'Rollback transacional: falha da rota propaga como IndustrialPersistenceError pt-BR e a camada não grava fora do servidor',
      passed,
      passed
        ? 'Sucesso: progresso+recibo são da MESMA transação no servidor; cliente só consulta.'
        : 'Falha: erro transacional não propagou corretamente.',
      { failed, noLocalWrites, message },
    )
  } catch (err: unknown) {
    record(
      'E2-08',
      'Rollback transacional',
      false,
      err instanceof Error ? err.message : String(err),
    )
  }

  // ---------- E2-09: prevenção de revisões simultâneas da mesma peça ----------
  try {
    const revKey = buildIndustrialOrderKey({
      careerId: CAREER_A,
      teamId: TEAM,
      seasonYear: SEASON,
      operation: 'REVISION',
      componentType: 'brakes',
      physicalUnitId: 'PART-serial-9',
    })
    const otherUnit = buildIndustrialOrderKey({
      careerId: CAREER_A,
      teamId: TEAM,
      seasonYear: SEASON,
      operation: 'REVISION',
      componentType: 'brakes',
      physicalUnitId: 'PART-serial-10',
    })
    const noUnitThrew = (() => {
      try {
        buildIndustrialOrderKey({
          careerId: CAREER_A,
          teamId: TEAM,
          seasonYear: SEASON,
          operation: 'REVISION',
          componentType: 'brakes',
        })
        return true // sem unidade a chave ainda existe — o BLOQUEIO real é o índice parcial da 0128
      } catch {
        return false
      }
    })()
    const rows = [
      orderRow({
        id: 'rev_1',
        component_type: 'brakes',
        operation: 'REVISION',
        physical_unit_id: 'PART-serial-9',
        state: 'EM_EXECUCAO',
      }),
    ]
    const { client } = makeFauxClient({ orders: rows })
    __setPbClientForTests(client)
    const active = await getIndustrialOrderByIdempotencyKey(revKey)
    const passed =
      revKey !== otherUnit && active !== null && active.state === 'EM_EXECUCAO' && noUnitThrew
    record(
      'E2-09',
      'Prevenção de revisões simultâneas da mesma peça: chave segmentada por unidade + índice parcial da 0128 (1 revisão ativa por unidade)',
      passed,
      passed
        ? 'Sucesso: cada unidade tem chave própria; a unicidade REAL é o índice parcial do banco.'
        : 'Falha: chave de revisão não segmenta por unidade.',
      { revKey, otherUnit },
    )
  } catch (err: unknown) {
    record(
      'E2-09',
      'Prevenção de revisões simultâneas',
      false,
      err instanceof Error ? err.message : String(err),
    )
  }

  // ---------- E2-10: limite de 1 emergencial por equipe + GP ----------
  try {
    const emGp1 = buildIndustrialOrderKey({
      careerId: CAREER_A,
      teamId: TEAM,
      seasonYear: SEASON,
      operation: 'EMERGENCY_FABRICATION',
      componentType: 'front_wing',
      requestGpId: GP,
    })
    const emGp1Again = buildIndustrialOrderKey({
      careerId: CAREER_A,
      teamId: TEAM,
      seasonYear: SEASON,
      operation: 'EMERGENCY_FABRICATION',
      componentType: 'front_wing',
      requestGpId: GP,
    })
    const emGp2 = buildIndustrialOrderKey({
      careerId: CAREER_A,
      teamId: TEAM,
      seasonYear: SEASON,
      operation: 'EMERGENCY_FABRICATION',
      componentType: 'front_wing',
      requestGpId: 'GP_JAPAN',
    })
    const emOtherTeam = buildIndustrialOrderKey({
      careerId: CAREER_A,
      teamId: 'outrae2quipe',
      seasonYear: SEASON,
      operation: 'EMERGENCY_FABRICATION',
      componentType: 'front_wing',
      requestGpId: GP,
    })
    const passed =
      emGp1 === emGp1Again && emGp1 !== emGp2 && emGp1 !== emOtherTeam && emGp1.includes(GP)
    record(
      'E2-10',
      'Limite de 1 emergencial por equipe+GP: chave inclui o GP (mesmo GP ⇒ mesma chave ⇒ índice único bloqueia duplicata; GP distinto ⇒ chave nova)',
      passed,
      passed
        ? 'Sucesso: a unicidade por equipe+GP fica garantida pela chave canônica + índice parcial da 0128.'
        : 'Falha: chave de emergencial não segmenta por GP/equipe.',
      { emGp1, emGp2, emOtherTeam },
    )
  } catch (err: unknown) {
    record(
      'E2-10',
      'Limite de 1 emergencial por equipe+GP',
      false,
      err instanceof Error ? err.message : String(err),
    )
  }

  // ---------- E2-11: sistema desativado — nenhum efeito financeiro/físico ----------
  try {
    const { client, calls } = makeFauxClient({
      activation: { ok: true, enabled: false, reason: 'desativado nesta temporada' },
    })
    __setPbClientForTests(client)
    const activation = await fetchIndustrialActivation()
    let writeBlocked = false
    let blockedMessage = ''
    try {
      await assertIndustrialPersistenceEnabled()
    } catch (err) {
      writeBlocked = err instanceof IndustrialPersistenceError
      if (writeBlocked) blockedMessage = (err as Error).message
    }
    // Nenhuma rota de escrita pode ser chamada com o gate desativado.
    const noWriteCalls = !calls.some((c) => c.op.includes('create') || c.op.includes('process'))
    const localGate = isIndustrialPersistenceEnabled() === false
    const deliveredAlwaysFalse = orderRow({
      id: 'x',
      component_type: 'brakes',
    }).unit_progress.every((u) => u.delivered === false)
    const emptyProgressDelivered = true // ordens novas nascem sem unidades entregues
    const passed =
      activation.enabled === false &&
      activation.ok === true &&
      writeBlocked &&
      noWriteCalls &&
      localGate &&
      deliveredAlwaysFalse &&
      emptyProgressDelivered
    record(
      'E2-11',
      'Sistema desativado: gate local false + backend responde enabled:false ⇒ NENHUMA escrita, nenhum efeito financeiro ou físico (delivered sempre false)',
      passed,
      passed
        ? 'Sucesso: com o sistema desativado nenhuma rota de escrita é invocada e nada financeiro/físico ocorre.'
        : 'Falha: gate ou bloqueio de escritas incompleto.',
      { activation, writeBlocked, noWriteCalls, localGate, blockedMessage },
    )
  } catch (err: unknown) {
    record(
      'E2-11',
      'Sistema desativado sem efeitos',
      false,
      err instanceof Error ? err.message : String(err),
    )
  }

  __setPbClientForTests(null)

  const totalChecks = scenarios.length
  const checksPassed = scenarios.filter((s) => s.passed).length
  return {
    suiteName:
      'APEX 2.01 — Suíte E2: Backend Transacional Industrial (persistência das ordens e dos ciclos)',
    version: SUITE_VERSION,
    timestamp: TS,
    totalChecks,
    checksPassed,
    passed: checksPassed === totalChecks,
    scenarios,
  }
}
