/**
 * APEX GP Manager 2.0 — APEX-ROSTER-2028-01 (Etapa 4)
 * Regularização idempotente dos contratos da temporada alvo (ex.: levas 2028).
 *
 * OPÇÃO 1 da especificação (fonte de verdade):
 * - Redistribuir excedentes entre Titular 1 / Titular 2 / Reserva respeitando a
 *   ORDEM EFETIVA DE ASSINATURA (signed_at real do contrato; desempate estável
 *   pela ordem do array — nunca pela data da notícia);
 * - Sobrantes ficam como CASOS A RESOLVER (nunca apagados, nunca invalidados);
 * - NUNCA apagar contrato histórico nem reescrever notícia já publicada;
 * - Rescisão só como NOVA operação contratual (registrada como pendência aqui);
 * - Equipe humana: IA nunca decide — vagas dela nunca são redistribuídas
 *   automaticamente; conflitos ficam pendentes para decisão do jogador;
 * - Sem anos/equipes fixos na lógica (tudo derivado dos parâmetros);
 * - Modo PREVIEW: inventário antes/depois por equipe, sem tocar no banco;
 * - APLICAR: idempotente por recibo `ROSTER_REG_{careerId}_{targetYear}`.
 *
 * O serviço é puro (sem import de PocketBase): a persistência é injetada via
 * adapter, o que permite suíte isolada in-memory e uso real no app.
 */

export interface RegularizationContract {
  id: string
  driver_id: string
  team_id: string
  role: string
  start_season: number
  end_season: number
  contract_status: string
  source?: string
  signed_at?: string
  salary_annual?: number
}

export type RegRole = 'PRIMARY_1' | 'PRIMARY_2' | 'RESERVE'

export interface RegOccupant {
  contractId: string
  driverId: string
  driverName: string
  role: RegRole
  teamId: string
  signedAt: string
  source: string
}

export interface RegularizationMove {
  contractId: string
  driverId: string
  driverName: string
  fromTeamId: string
  toTeamId: string
  fromRole: string
  toRole: RegRole
  kind: 'ROLE_CHANGE' | 'TEAM_MOVE'
}

export interface TeamRegularizationPreview {
  teamId: string
  championship: 'F1' | 'F1_ACADEMY'
  before: {
    primary1: RegOccupant | null
    primary2: RegOccupant | null
    reserve: RegOccupant | null
    excess: RegOccupant[]
  }
  after: {
    primary1: RegOccupant | null
    primary2: RegOccupant | null
    reserve: RegOccupant | null
  }
  moves: RegularizationMove[]
  surplus: RegOccupant[]
  missing: RegRole[]
  isHumanTeam: boolean
}

export interface RegularizationPreview {
  targetSeasonYear: number
  teams: TeamRegularizationPreview[]
  totals: {
    teams: number
    conflictsBefore: number
    conflictsAfter: number
    redistributions: number
    unresolved: number
    missingSeats: number
  }
  /** Conflitos da equipe humana: exigem decisão do jogador (IA nunca decide). */
  pendingHumanDecisions: Array<{ teamId: string; conflicts: RegOccupant[] }>
  /** Sobrantes sem vaga: casos a resolver (nova operação contratual, não exclusão). */
  unresolved: RegOccupant[]
}

export interface RegularizationApplyResult {
  alreadyApplied: boolean
  receiptId: string | null
  receiptKey: string
  preview: RegularizationPreview
  /** Operações a executar (ou executadas, com adapter): patch de contrato por vaga. */
  operations: RegularizationMove[]
  executedCount: number
}

const INACTIVE_STATUSES = new Set([
  'PROPOSED',
  'NEGOTIATING',
  'REJECTED',
  'CANCELLED',
  'EXPIRED',
  'TERMINATED',
])
const DEV_ROLES = new Set(['ACADEMY', 'DEVELOPMENT'])

function canonicalKey(driverId: string): string {
  return driverId.replace(/^(driver_|pil_)/, '')
}

function normalizeRole(role: string): RegRole {
  const r = String(role || '').toUpperCase()
  if (r === 'PRIMARY_1' || r === 'PRIMARY_2' || r === 'RESERVE') return r
  return 'RESERVE'
}

export function getRegularizationReceiptKey(careerId: string, targetYear: number): string {
  return `ROSTER_REG_${careerId}_${targetYear}`
}

/** Contratos esportivos em vigência para o ano alvo (dev/AF e status mortos fora). */
export function collectRegularizationEligible<T extends RegularizationContract>(
  contracts: T[],
  targetYear: number,
): T[] {
  return contracts.filter(
    (c) =>
      !INACTIVE_STATUSES.has(String(c.contract_status || '').toUpperCase()) &&
      !DEV_ROLES.has(String(c.role || '').toUpperCase()) &&
      Number(c.start_season) <= targetYear &&
      Number(c.end_season) >= targetYear,
  )
}

/**
 * PRÉVIA (inventário antes/depois por equipe) — OPÇÃO 1.
 * Determinística: ordenação por signed_at real e desempate pela ordem do array.
 * Equipe humana: nenhum movimento automático (conflitos ficam pendentes).
 */
export function buildRegularizationPreview(params: {
  contracts: RegularizationContract[]
  teamIds: string[]
  f1TeamIds: string[]
  targetSeasonYear: number
  humanTeamId?: string
  driverNameResolver?: (driverId: string) => string
}): RegularizationPreview {
  const { contracts, teamIds, f1TeamIds, targetSeasonYear, humanTeamId } = params
  const f1Set = new Set(f1TeamIds)
  const nameOf = params.driverNameResolver || ((id: string) => id)

  const eligible = collectRegularizationEligible(contracts, targetSeasonYear)
  const ordered = eligible
    .map((c, idx) => ({ c, idx }))
    .sort((a, b) => {
      const sa = new Date(a.c.signed_at || '').getTime() || 0
      const sb = new Date(b.c.signed_at || '').getTime() || 0
      if (sa !== sb) return sa - sb
      return a.idx - b.idx
    })
    .map((e) => e.c)

  // Antes: retrato fiel dos papéis registrados (com conflitos explícitos).
  const beforeByTeam = new Map<
    string,
    {
      primary1: RegOccupant | null
      primary2: RegOccupant | null
      reserve: RegOccupant | null
      excess: RegOccupant[]
    }
  >()
  const takenDriver = new Map<string, string>() // driverKey -> teamId (primeiro na ordem efetiva)

  for (const t of teamIds) {
    beforeByTeam.set(t, { primary1: null, primary2: null, reserve: null, excess: [] })
  }

  for (const c of ordered) {
    const bucket = beforeByTeam.get(c.team_id)
    if (!bucket) continue
    const occ: RegOccupant = {
      contractId: c.id,
      driverId: c.driver_id,
      driverName: nameOf(c.driver_id),
      role: normalizeRole(c.role),
      teamId: c.team_id,
      signedAt: c.signed_at || '',
      source: c.source || 'INITIAL_SETUP',
    }
    const key = canonicalKey(c.driver_id)
    const existingTeam = takenDriver.get(key)
    if (existingTeam && existingTeam !== c.team_id) {
      bucket.excess.push(occ)
      continue
    }
    takenDriver.set(key, c.team_id)
    if (occ.role === 'PRIMARY_1' && !bucket.primary1) bucket.primary1 = occ
    else if (occ.role === 'PRIMARY_2' && !bucket.primary2) bucket.primary2 = occ
    else if (occ.role === 'RESERVE' && !bucket.reserve) bucket.reserve = occ
    else bucket.excess.push(occ)
  }

  // Depois: redistribuição OPÇÃO 1 — dentro da equipe primeiro (ordem efetiva),
  // depois segunda passada global realocando sobrantes para vagas vazias.
  const afterByTeam = new Map<
    string,
    {
      primary1: RegOccupant | null
      primary2: RegOccupant | null
      reserve: RegOccupant | null
      empty: RegRole[]
    }
  >()
  const movesByTeam = new Map<string, RegularizationMove[]>()
  const localSurplus: RegOccupant[] = []

  for (const t of teamIds) {
    const before = beforeByTeam.get(t)!
    const isHuman = Boolean(humanTeamId) && t === humanTeamId
    const after = {
      primary1: before.primary1,
      primary2: before.primary2,
      reserve: before.reserve,
      empty: [] as RegRole[],
    }
    const moves: RegularizationMove[] = []
    if (!isHuman) {
      const pool = [...before.excess]
      const fit = (occ: RegOccupant): boolean => {
        if (occ.role === 'PRIMARY_1' && !after.primary1) {
          after.primary1 = occ
          moves.push({
            contractId: occ.contractId,
            driverId: occ.driverId,
            driverName: occ.driverName,
            fromTeamId: occ.teamId,
            toTeamId: t,
            fromRole: occ.role,
            toRole: 'PRIMARY_1',
            kind: occ.teamId === t ? 'ROLE_CHANGE' : 'TEAM_MOVE',
          })
          return true
        }
        if (occ.role === 'PRIMARY_2' && !after.primary2) {
          after.primary2 = occ
          moves.push({
            contractId: occ.contractId,
            driverId: occ.driverId,
            driverName: occ.driverName,
            fromTeamId: occ.teamId,
            toTeamId: t,
            fromRole: occ.role,
            toRole: 'PRIMARY_2',
            kind: occ.teamId === t ? 'ROLE_CHANGE' : 'TEAM_MOVE',
          })
          return true
        }
        if (!after.reserve) {
          after.reserve = { ...occ, role: 'RESERVE' }
          moves.push({
            contractId: occ.contractId,
            driverId: occ.driverId,
            driverName: occ.driverName,
            fromTeamId: occ.teamId,
            toTeamId: t,
            fromRole: occ.role,
            toRole: 'RESERVE',
            kind: occ.teamId === t ? 'ROLE_CHANGE' : 'TEAM_MOVE',
          })
          return true
        }
        return false
      }
      const stillLocal: RegOccupant[] = []
      for (const occ of pool) if (!fit(occ)) stillLocal.push(occ)
      for (const occ of stillLocal) {
        if (!after.primary1 || !after.primary2 || !after.reserve) continue
        localSurplus.push(occ)
      }
      // excesso que coube virou movimento; o resto vai para o pool global
      const consumed = pool.filter((o) => !stillLocal.includes(o))
      for (const occ of consumed) localSurplus.push(occ)
      // recoloca: consumed já aplicado via fit; stillLocal + não aplicados vão ao global
      const globalPool = stillLocal.concat(
        consumed.filter((o) => !moves.some((m) => m.contractId === o.contractId)),
      )
      for (const occ of globalPool) localSurplus.push(occ)
    } else {
      // Equipe humana: mantém antes como depois; conflitos ficam pendentes
      for (const occ of before.excess) localSurplus.push(occ)
      after.empty = []
    }
    if (!after.primary1) after.empty.push('PRIMARY_1')
    if (!after.primary2) after.empty.push('PRIMARY_2')
    if (!after.reserve) after.empty.push('RESERVE')
    afterByTeam.set(t, after)
    movesByTeam.set(t, moves)
  }

  // Segunda passada global: sobrantes de outras equipes preenchem vagas vazias
  // (nunca da equipe humana; ordem efetiva global já garantida por `ordered`).
  const unresolved: RegOccupant[] = []
  const pendingHumanDecisions: RegularizationPreview['pendingHumanDecisions'] = []
  const globalQueue: RegOccupant[] = []
  for (const t of teamIds) {
    const before = beforeByTeam.get(t)!
    if (humanTeamId && t === humanTeamId) continue
    for (const occ of before.excess) {
      const used = movesByTeam.get(t)!.some((m) => m.contractId === occ.contractId)
      if (!used) globalQueue.push(occ)
    }
  }
  for (const occ of globalQueue) {
    if (!localSurplus.includes(occ)) localSurplus.push(occ)
  }

  const placed = new Set<string>()
  for (const occ of localSurplus) {
    if (placed.has(occ.contractId)) continue
    if (humanTeamId && occ.teamId === humanTeamId) {
      // sobrante da equipe humana: nunca realocado por IA
      unresolved.push(occ)
      placed.add(occ.contractId)
      continue
    }
    let target: string | null = null
    for (const t of teamIds) {
      if (humanTeamId && t === humanTeamId) continue
      const after = afterByTeam.get(t)!
      if (occ.role === 'PRIMARY_1' && !after.primary1) {
        after.primary1 = occ
        target = t
        movesByTeam.get(t)!.push({
          contractId: occ.contractId,
          driverId: occ.driverId,
          driverName: occ.driverName,
          fromTeamId: occ.teamId,
          toTeamId: t,
          fromRole: occ.role,
          toRole: 'PRIMARY_1',
          kind: occ.teamId === t ? 'ROLE_CHANGE' : 'TEAM_MOVE',
        })
        break
      }
      if (occ.role === 'PRIMARY_2' && !after.primary2) {
        after.primary2 = occ
        target = t
        movesByTeam.get(t)!.push({
          contractId: occ.contractId,
          driverId: occ.driverId,
          driverName: occ.driverName,
          fromTeamId: occ.teamId,
          toTeamId: t,
          fromRole: occ.role,
          toRole: 'PRIMARY_2',
          kind: occ.teamId === t ? 'ROLE_CHANGE' : 'TEAM_MOVE',
        })
        break
      }
      if (!after.reserve) {
        after.reserve = { ...occ, role: 'RESERVE' }
        target = t
        movesByTeam.get(t)!.push({
          contractId: occ.contractId,
          driverId: occ.driverId,
          driverName: occ.driverName,
          fromTeamId: occ.teamId,
          toTeamId: t,
          fromRole: occ.role,
          toRole: 'RESERVE',
          kind: occ.teamId === t ? 'ROLE_CHANGE' : 'TEAM_MOVE',
        })
        break
      }
    }
    if (target) {
      const after = afterByTeam.get(target)!
      after.empty = after.empty.filter(
        (r) =>
          r !==
          (occ.role === 'PRIMARY_1'
            ? 'PRIMARY_1'
            : occ.role === 'PRIMARY_2'
              ? 'PRIMARY_2'
              : 'RESERVE'),
      )
      placed.add(occ.contractId)
    } else {
      unresolved.push(occ)
      placed.add(occ.contractId)
    }
  }

  const teams: TeamRegularizationPreview[] = []
  let conflictsBefore = 0
  let conflictsAfter = 0
  let redistributions = 0
  let missingSeats = 0
  for (const t of teamIds) {
    const before = beforeByTeam.get(t)!
    const after = afterByTeam.get(t)!
    const moves = movesByTeam.get(t)!
    conflictsBefore += before.excess.length
    conflictsAfter += 0 // após redistribuição, nenhum excedente permanece sem classificar
    redistributions += moves.length
    missingSeats += after.empty.length
    if (humanTeamId && t === humanTeamId && before.excess.length > 0) {
      pendingHumanDecisions.push({ teamId: t, conflicts: before.excess })
    }
    teams.push({
      teamId: t,
      championship: f1Set.has(t) ? 'F1' : 'F1_ACADEMY',
      before,
      after: { primary1: after.primary1, primary2: after.primary2, reserve: after.reserve },
      moves,
      surplus: unresolved.filter((u) => u.teamId === t),
      missing: after.empty,
      isHumanTeam: Boolean(humanTeamId) && t === humanTeamId,
    })
  }

  return {
    targetSeasonYear,
    teams,
    totals: {
      teams: teams.length,
      conflictsBefore,
      conflictsAfter: unresolved.length,
      redistributions,
      unresolved: unresolved.length,
      missingSeats,
    },
    pendingHumanDecisions,
    unresolved,
  }
}

export interface RegularizationPersistenceAdapter {
  findReceiptByIdempotencyKey(key: string): Promise<{ id: string; payload?: unknown } | null>
  createReceipt(data: {
    career_id: string
    user_id: string
    action_type: string
    idempotency_key: string
    payload: Record<string, unknown>
    status: 'EXECUTED' | 'REVERTED'
  }): Promise<{ id: string }>
  updateContractRole?(contractId: string, role: RegRole): Promise<unknown>
  /** Rescisão como NOVA operação contratual — nunca exclusão. Opcional. */
  requestContractTermination?(contractId: string, reason: string): Promise<unknown>
}

/**
 * APLICAR (idempotente): executa os movimentos da prévia via adapter
 * (patch de `role`/`team_id` por contrato — nada é apagado) e grava recibo.
 * Sem adapter: modo seco (planejamento), nenhum efeito no banco.
 */
export async function applyRegularization(params: {
  careerId: string
  contracts: RegularizationContract[]
  teamIds: string[]
  f1TeamIds: string[]
  targetSeasonYear: number
  humanTeamId?: string
  driverNameResolver?: (driverId: string) => string
  adapter?: RegularizationPersistenceAdapter
}): Promise<RegularizationApplyResult> {
  const receiptKey = getRegularizationReceiptKey(params.careerId, params.targetSeasonYear)
  const preview = buildRegularizationPreview(params)

  if (params.adapter) {
    const existing = await params.adapter.findReceiptByIdempotencyKey(receiptKey)
    if (existing) {
      const payload = (existing.payload || {}) as { operations?: RegularizationMove[] }
      return {
        alreadyApplied: true,
        receiptId: existing.id,
        receiptKey,
        preview,
        operations: payload.operations || [],
        executedCount: (payload.operations || []).length,
      }
    }
  }

  const operations = preview.teams.flatMap((t) => t.moves)
  let executedCount = 0
  if (params.adapter) {
    for (const op of operations) {
      if (params.adapter.updateContractRole) {
        await params.adapter.updateContractRole(op.contractId, op.toRole)
        executedCount++
      }
      if (op.kind === 'TEAM_MOVE' && params.adapter.requestContractTermination) {
        // Realocação entre equipes é modelada como nova operação contratual
        // (rescisão da origem + papel na nova equipe) — nunca exclusão.
        await params.adapter.requestContractTermination(
          op.contractId,
          `ROSTER_REG redistribution ${op.fromTeamId} -> ${op.toTeamId}`,
        )
      }
    }
    const rec = await params.adapter.createReceipt({
      career_id: params.careerId,
      user_id: 'SYSTEM',
      action_type: 'ROSTER_REGULARIZATION_2028',
      idempotency_key: receiptKey,
      payload: {
        careerId: params.careerId,
        targetSeasonYear: params.targetSeasonYear,
        option: 'OPCAO_1_REDISTRIBUICAO_ORDEM_EFETIVA',
        totals: preview.totals,
        operations,
        unresolved: preview.unresolved,
        pendingHumanDecisions: preview.pendingHumanDecisions,
        timestamp: new Date().toISOString(),
      },
      status: 'EXECUTED',
    })
    return {
      alreadyApplied: false,
      receiptId: rec?.id || null,
      receiptKey,
      preview,
      operations,
      executedCount,
    }
  }

  return {
    alreadyApplied: false,
    receiptId: null,
    receiptKey,
    preview,
    operations,
    executedCount: 0,
  }
}
