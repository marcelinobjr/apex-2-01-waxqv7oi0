// src/services/commissionerSwapService.ts
// COMMISSIONER-01 — FASE 1 + FASE 2 + FASE 4: serviço de inversão titular/reserva.
//
// PADRÃO DE ESCRITA RESILIENTE (o Batch do PocketBase está DESABILITADO neste
// ambiente — "Batch requests are not allowed" / 403): envio individual sequencial
// com pbRetry (backoff 429) e verificação de efeito já persistido antes de repetir.
// A autorização e o efeito canônico vivem no SERVIDOR (pocketbase/hooks/
// commissioner_swap.js), não no cliente; o cliente não "confia" na UI.
//
// FASE 4: cada operação leva um command_id (== idempotency_key) e recebe recibo
// idempotente em career_receipts (action_type COMMISSIONER_SWAP_PRIMARY_RESERVE).
// Repetição técnica = resposta idempotent_replayed sem reexecutar.
// Duas inversões INTENCIONAIS diferentes = command_id diferentes = ambas executam.

import pb from '@/lib/pocketbase/client'
import { comRetry, statusDoErro } from '@/lib/pbRetry'
import { parseJsonPossivelmenteBytes } from '@/lib/paddockNewsView'
import {
  buildSwapPreview,
  computeSwapScope,
  getActiveContract,
  hasBlockingSeasonEvent,
  normalizeResultsLike,
  validateSwap,
  type SwapContractLike,
  type SwapPreview,
  type SwapRole,
  type SwapScope,
  type SwapStateLike,
  type SwapValidation,
} from '@/services/commissionerSwapCore'

export type CommissionerRole = 'PLAYER' | 'CAREER_COMMISSIONER' | 'SUPERADMIN'

/** Registro de intervenção gravado no ledger (requisito 8). */
export interface CommissionerIntervention {
  id: string
  commandId: string
  actionType: string
  careerId: string
  teamId: string
  actorUserId: string
  actorRole: CommissionerRole
  performedAt: string
  seasonYear: number
  before: Record<string, unknown>
  after: Record<string, unknown>
}

export interface CommissionerSwapResult {
  ok: boolean
  idempotentReplayed?: boolean
  message: string
  receiptId?: string
  commandId?: string
  intervention?: CommissionerIntervention
}

export interface InterventionHistoryItem {
  id: string
  commandId: string
  actionType: string
  teamId: string
  actorRole: CommissionerRole
  performedAt: string
  before: Record<string, unknown>
  after: Record<string, unknown>
}

const ACTION_TYPE = 'COMMISSIONER_SWAP_PRIMARY_RESERVE'
const ROLE_NAME = 'CAREER_COMMISSIONER'

// ---------------------------------------------------------------------------
// FASE 2: capacidade CAREER_COMMISSIONER, vinculada à carreira.
// ---------------------------------------------------------------------------

/**
 * Papel efetivo do usuário logado na carreira.
 *
 * Fontes (nesta ordem):
 *  1. SUPERADMIN no registro users (papel global, migração 0042) — manda sempre.
 *  2. Campo `commissioner` no registro da carreira (migração 0118: user_id da
 *     pessoa autorizada a operar todas as equipes DESTA carreira).
 *  3. PLAYER: dono da carreira, restrito à equipe que controla.
 *
 * Regra da FASE 2: ser Premium/Modo Comissário NUNCA dá acesso a carreira de
 * outro jogador — a capacidade está vinculada à carreira do próprio usuário.
 */
export async function resolveCommissionerRole(career: {
  id: string
  user_id?: string | null
  commissioner?: string | null
}): Promise<CommissionerRole> {
  try {
    const auth = pb.authStore.record as { id?: string; role?: string } | undefined
    if (!auth?.id) return 'PLAYER'
    if (String(auth.role || '').toUpperCase() === 'SUPERADMIN') return 'SUPERADMIN'

    const commissionerId = String((career as { commissioner?: string | null }).commissioner || '')
    if (commissionerId && commissionerId === String(auth.id)) return 'CAREER_COMMISSIONER'

    return 'PLAYER'
  } catch {
    return 'PLAYER'
  }
}

/** Pode operar sobre `teamId`? PLAYER só na equipe controlada (FASE 2). */
export function canOperateOnTeam(
  role: CommissionerRole,
  career: { managed_team_id?: string | null },
  teamId: string,
): boolean {
  if (role === 'CAREER_COMMISSIONER' || role === 'SUPERADMIN') return true
  return teamId === String(career.managed_team_id || '')
}

// ---------------------------------------------------------------------------
// Parse do ledger (bytes → objeto), igual ao padrão contracts_ledger
// ---------------------------------------------------------------------------

type LedgerLike = {
  reserveDriver?: { driverId?: string } | null
  interventions?: unknown[]
  driverProgressions?: Record<string, unknown>
} | null

function parseLedger(raw: unknown): LedgerLike {
  return parseJsonPossivelmenteBytes<Exclude<LedgerLike, null>>(raw) || null
}

// ---------------------------------------------------------------------------
// Execução — chama o hook do servidor (autoridade) e reflete no ledger
// ---------------------------------------------------------------------------

/**
 * Executa a inversão via hook do servidor `POST /backend/v1/commissioner/swap`.
 * O servidor revalida tudo (FASE 2), grava contratos, ledger, intervenção e
 * recibo numa transação, e devolve o estado novo.
 */
export async function executeSwapViaServer(input: {
  careerId: string
  teamId: string
  seasonYear: number
  primaryDriverId: string
  reserveDriverId: string
  commandId: string
}): Promise<CommissionerSwapResult> {
  try {
    const res = await comRetry(
      () =>
        pb.send('/backend/v1/commissioner/swap', {
          method: 'POST',
          body: {
            career_id: input.careerId,
            team_id: input.teamId,
            season_year: input.seasonYear,
            primary_driver_id: input.primaryDriverId,
            reserve_driver_id: input.reserveDriverId,
            command_id: input.commandId,
          },
        }),
      { rotulo: 'commissioner/swap' },
    )
    const body = (res || {}) as {
      success?: boolean
      idempotent_replayed?: boolean
      message?: string
      receipt_id?: string
      intervention?: CommissionerIntervention
    }
    if (!body.success) {
      return { ok: false, message: body.message || 'Operação recusada pelo servidor.' }
    }
    return {
      ok: true,
      idempotentReplayed: body.idempotent_replayed === true,
      message: body.message || 'Inversão registrada.',
      receiptId: body.receipt_id,
      commandId: input.commandId,
      intervention: body.intervention,
    }
  } catch (err) {
    // 401/403/400 sobem direto (falha permanente — não insistir).
    if (statusDoErro(err) === 403) {
      return { ok: false, message: 'Sem permissão para operar nesta equipe/carreira.' }
    }
    if (statusDoErro(err) === 401) {
      return { ok: false, message: 'Sessão expirada. Entre novamente.' }
    }
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Falha de rede ao registrar a inversão.',
    }
  }
}

/**
 * FASE 4 — espelho local do efeito, para o recarregamento persistir o mesmo
 * resultado (requisito: recarregamento com persistência correta). Grava a
 * intervenção + os papéis novos no ledger de career_state.
 * O servidor grava o recibo; o cliente garante a leitura (requisito: falha
 * parcial recuperável — se o espelho falhar, o servidor é a verdade).
 */
export async function reflectSwapLocally(input: {
  careerStateId: string
  careerId: string
  teamId: string
  seasonYear: number
  primaryDriverId: string
  reserveDriverId: string
  roleBefore: { primaryRole: SwapRole; reserveRole: SwapRole }
  roleAfter: { primaryRole: SwapRole; reserveRole: SwapRole }
  commandId: string
  actorRole: CommissionerRole
}): Promise<boolean> {
  try {
    const st = (await comRetry(() => pb.collection('career_state').getOne(input.careerStateId), {
      rotulo: 'commissioner/state-read',
    })) as { contracts_ledger?: unknown }

    const ledger = parseLedger(st.contracts_ledger) || {}
    const interventions = Array.isArray(ledger.interventions) ? ledger.interventions : []

    // Falha parcial: efeito já persistido? (mesma chave de comando)
    const jaRegistrado = interventions.some(
      (x) =>
        x && typeof x === 'object' && (x as { commandId?: string }).commandId === input.commandId,
    )
    if (jaRegistrado) return true

    const entry: CommissionerIntervention = {
      id: 'int_' + input.commandId,
      commandId: input.commandId,
      actionType: ACTION_TYPE,
      careerId: input.careerId,
      teamId: input.teamId,
      actorUserId: String((pb.authStore.record as { id?: string } | undefined)?.id || ''),
      actorRole: input.actorRole,
      performedAt: new Date().toISOString(),
      seasonYear: input.seasonYear,
      before: {
        primaryDriverId: input.primaryDriverId,
        primaryRole: input.roleBefore.primaryRole,
        reserveDriverId: input.reserveDriverId,
        reserveRole: input.roleBefore.reserveRole,
      },
      after: {
        primaryDriverId: input.primaryDriverId,
        primaryRole: input.roleAfter.primaryRole,
        reserveDriverId: input.reserveDriverId,
        reserveRole: input.roleAfter.reserveRole,
      },
    }

    // driverProgressions: papéis novos para as próximas sessões elegíveis.
    const progressions = { ...(ledger.driverProgressions || {}) }
    progressions[input.primaryDriverId] = {
      ...(progressions[input.primaryDriverId] as Record<string, unknown> | undefined),
      role: input.roleAfter.primaryRole,
      season: input.seasonYear,
      updatedAt: entry.performedAt,
      source: 'COMMISSIONER_SWAP',
    }
    progressions[input.reserveDriverId] = {
      ...(progressions[input.reserveDriverId] as Record<string, unknown> | undefined),
      role: input.roleAfter.reserveRole,
      season: input.seasonYear,
      updatedAt: entry.performedAt,
      source: 'COMMISSIONER_SWAP',
    }

    const novoLedger = {
      ...ledger,
      interventions: [entry, ...interventions].slice(0, 200),
      driverProgressions: progressions,
    }

    await comRetry(
      () =>
        pb.collection('career_state').update(input.careerStateId, {
          contracts_ledger: novoLedger,
        }),
      { rotulo: 'commissioner/ledger-write' },
    )
    return true
  } catch (err) {
    console.warn('[COMMISSIONER-01] espelho local da inversão falhou:', err)
    return false
  }
}

// ---------------------------------------------------------------------------
// Leitura (histórico, reservas elegíveis, sessões bloqueadas)
// ---------------------------------------------------------------------------

/** Histórico de intervenções do ledger (mais recente primeiro). */
export function listInterventionsFromState(
  state: { contracts_ledger?: unknown } | null | undefined,
): InterventionHistoryItem[] {
  if (!state) return []
  const ledger = parseLedger(state.contracts_ledger) || {}
  const list = Array.isArray(ledger.interventions) ? ledger.interventions : []
  return list
    .filter(
      (x): x is CommissionerIntervention =>
        !!x && typeof x === 'object' && typeof (x as { commandId?: string }).commandId === 'string',
    )
    .sort((a, b) => String(b.performedAt).localeCompare(String(a.performedAt)))
}

/** Recibos da carreira, para o histórico também mostrar o lado do servidor. */
export async function listCommissionerReceipts(
  careerId: string,
): Promise<
  { id: string; action_type: string; idempotency_key: string; status: string; created: string }[]
> {
  try {
    return (
      await comRetry(
        () =>
          pb.collection('career_receipts').getList(1, 50, {
            filter: `career_id = "${careerId}" && action_type = "${ACTION_TYPE}"`,
            sort: '-created',
          }),
        { rotulo: 'commissioner/receipts' },
      )
    ).items as never
  } catch {
    return []
  }
}

/** Reservas elegíveis da equipe para inverter com um titular específico. */
export function listEligibleReserves(
  contracts: SwapContractLike[],
  teamId: string,
  seasonYear: number,
): SwapContractLike[] {
  return contracts.filter(
    (c) =>
      c.team_id === teamId &&
      String(c.contract_status).toUpperCase() === 'ACTIVE' &&
      Number(c.start_season) <= seasonYear &&
      Number(c.end_season) >= seasonYear &&
      String(c.role).toUpperCase() === 'RESERVE',
  )
}

/**
 * Bloqueio de sessão corrente (requisito 6) — lido de season_events
 * (career_state NÃO tem coluna weekend_state; a checagem antiga era inócuo).
 */
export function isSessionLocked(state: SwapStateLike | null): boolean {
  return hasBlockingSeasonEvent(state?.session_events).blocked
}

/**
 * Recorte dos eventos da temporada corrente para validação/preview (a suíte
 * injeta estes mesmos recortes; a UI passa o que o careerService carregou).
 */
export function toSessionEventCrops(
  events: Array<Record<string, unknown>> | null | undefined,
): SwapStateLike['session_events'] {
  if (!Array.isArray(events)) return []
  // v0.0.785: results cru é PRESERVADO (objeto, string JSON ou bytes) — a
  // normalização fica a cargo de hasBlockingSeasonEvent (commissionerSwapCore),
  // mesma disciplina do hook servidor. Aqui só recortamos os campos usados,
  // já COM TIPOS CONCRETOS (o `unknown` da v0.0.784 quebrava o typecheck
  // TS2322: o recorte precisa caber em SwapStateLike['session_events']).
  return events.map((ev) => {
    const bruto = ev.results
    // results: objeto pronto | string JSON | bytes | null/ausente ⇒ {}.
    // Qualquer outra forma vira null — o core trata null como
    // RESULTS_MALFORMADOS e bloqueia com erro explícito, sem liberar operação.
    const results: Record<string, unknown> | null =
      bruto === null || bruto === undefined ? {} : normalizeResultsLike(bruto)
    // sessions_planned: array pronto | string JSON | bytes ⇒ array tipado.
    const brutoPlanned = ev.sessions_planned
    let sessionsPlanned: Array<{ code?: string; sessionType?: string }> | null = null
    if (Array.isArray(brutoPlanned)) {
      sessionsPlanned = brutoPlanned.map((s) => {
        const o = (s || {}) as Record<string, unknown>
        return {
          code: typeof o.code === 'string' ? o.code : undefined,
          sessionType: typeof o.sessionType === 'string' ? o.sessionType : undefined,
        }
      })
    } else if (brutoPlanned !== null && brutoPlanned !== undefined) {
      const parsed = parseJsonPossivelmenteBytes<Array<Record<string, unknown>>>(brutoPlanned)
      sessionsPlanned = Array.isArray(parsed)
        ? parsed.map((s) => ({
            code: typeof s?.code === 'string' ? s.code : undefined,
            sessionType: typeof s?.sessionType === 'string' ? s.sessionType : undefined,
          }))
        : null
    }
    return {
      id: typeof ev.id === 'string' ? ev.id : '',
      status: typeof ev.status === 'string' ? ev.status : '',
      round: typeof ev.round === 'number' ? ev.round : undefined,
      track_name: typeof ev.track_name === 'string' ? ev.track_name : undefined,
      circuit_id: typeof ev.circuit_id === 'string' ? ev.circuit_id : undefined,
      sessions_planned: sessionsPlanned,
      results,
    }
  })
}

export {
  validateSwap,
  buildSwapPreview,
  computeSwapScope,
  getActiveContract,
  parseJsonPossivelmenteBytes,
}
export type { SwapContractLike, SwapPreview, SwapRole, SwapScope, SwapStateLike, SwapValidation }
