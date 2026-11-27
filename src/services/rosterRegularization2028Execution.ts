/**
 * APEX-ROSTER-2028-01 — ETAPA 4B: execução real da regularização contratual 2028.
 *
 * Motor puro (sem I/O): recebe contratos + um ADAPTER de persistência e executa
 * a regularização com recibo idempotente. Usado pelo hook PocketBase
 * (pocketbase/hooks/roster_regularization_2028.js — espelho JS) e pela suíte
 * isolada (src/data/isolatedRosterReg2028Tests.ts).
 *
 * Regras inegociáveis:
 *  - equipe humana (team_0006 — Audi): NENHUMA decisão automática. Os contratos
 *    entram em humanPending e o jogador decide (Etapa 4C / manual).
 *  - nunca inventa contratação para preencher vaga vazia (Etapa 3).
 *  - recibo único por (careerId, seasonYear) em career_receipts, com status
 *    EXECUTED no fim — retomada após interrupção completa sem duplicar efeitos.
 */

export interface RegContractInput {
  id: string
  driver_id: string
  team_id: string
  role: string
  start_season: number
  end_season: number
  contract_status: string
  signed_at: string
  salary_annual: number
  source: string
  penalty?: number
}

export interface RegAdapter {
  findReceiptByIdempotencyKey(key: string): Promise<{ id: string; payload: unknown } | null>
  createReceipt(data: {
    idempotency_key: string
    payload: unknown
    status: string
  }): Promise<{ id: string }>
  updateContractRole(contractId: string, role: string): Promise<void>
  updateContractTeamAndRole(contractId: string, teamId: string, role: string): Promise<void>
  terminateContract(contractId: string, info: { cost: number; reason: string }): Promise<void>
  publishNews(n: {
    source_key: string
    news_type: string
    headline: string
    body?: string
  }): Promise<void>
  closeReceiptExecuted(receiptId: string, payload: unknown): Promise<void>
}

/** Alias público da suíte / da UI de execução (Etapa 4B). */
export type RosterRegAdapter = RegAdapter

export interface RegMoveProposal {
  kind: 'MOVE'
  contractId: string
  driverId: string
  fromTeamId: string
  toTeamId: string
  toRole: string
  cost: number
  driverName?: string
}

export interface RegTerminateProposal {
  kind: 'TERMINATE'
  contractId: string
  driverId: string
  teamId: string
  cost: number
  reason: string
  driverName?: string
}

export type RegProposal = RegMoveProposal | RegTerminateProposal

export interface RegTeamPlan {
  teamId: string
  isHuman: boolean
  active: RegContractInput[]
  excess: number
  proposals: RegProposal[]
  humanPending: string[]
  costTotal: number
}

export interface RegPlan {
  targetSeasonYear: number
  teams: RegTeamPlan[]
  totals: { redistributions: number; terminations: number; costTotal: number }
}

export interface RegExecutionResult {
  plan: RegPlan
  receiptId: string | null
  alreadyApplied: boolean
  executedMoves: number
  executedTerminations: number
}

export const ROSTER_REG_RECEIPT_TYPE = 'ROSTER_REG_2028'

export function getRosterRegReceiptKey(careerId: string, seasonYear: number): string {
  return `ROSTER_REG_2028:${careerId}:${seasonYear}`
}

/** Custo de movimentação (redistribuição de role) por salário anual. */
export function moveCostFor(salaryAnnual: number): number {
  return Math.round(salaryAnnual * 0.05)
}

/** Custo de rescisão: 30% do que restaria do contrato. */
export function terminationCostFor(c: RegContractInput, seasonYear: number): number {
  const remaining = Math.max(0, (c.end_season ?? seasonYear) - seasonYear + 1)
  const base = remaining * (c.salary_annual ?? 0)
  return Math.round(base * 0.3)
}

/** Ordem canônica de assinatura: mais antigo primeiro (desempate por id). */
function signatureOrder(a: RegContractInput, b: RegContractInput): number {
  const da = a.signed_at ?? ''
  const db = b.signed_at ?? ''
  if (da !== db) return da < db ? -1 : 1
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

const ROLES_TARGET = ['PRIMARY_1', 'PRIMARY_2', 'RESERVE']

function isActive(c: RegContractInput): boolean {
  return c.contract_status !== 'TERMINATED' && c.contract_status !== 'CANCELLED'
}

/**
 * Planeja a regularização (função PURA — nada de escrita).
 */
export function planRosterRegularization(args: {
  contracts: RegContractInput[]
  teamIds: string[]
  targetSeasonYear: number
  humanTeamId: string
  driverNameResolver?: (driverId: string) => string
}): RegPlan {
  const { contracts, teamIds, targetSeasonYear, humanTeamId, driverNameResolver } = args
  const nameOf = driverNameResolver ?? ((id: string) => id)

  const teams: RegTeamPlan[] = []
  let totalMoves = 0
  let totalTerms = 0
  let totalCost = 0

  for (const teamId of teamIds) {
    const active = contracts.filter((c) => c.team_id === teamId && isActive(c))
    const isHuman = teamId === humanTeamId
    const proposals: RegProposal[] = []
    const humanPending: string[] = []

    if (isHuman) {
      // Equipe do jogador: ZERO decisões automáticas.
      for (const c of active) humanPending.push(c.driver_id)
      teams.push({
        teamId,
        isHuman: true,
        active,
        excess: Math.max(0, active.length - ROLES_TARGET.length),
        proposals: [],
        humanPending,
        costTotal: 0,
      })
      continue
    }

    const ordered = [...active].sort(signatureOrder)
    const excess = Math.max(0, ordered.length - ROLES_TARGET.length)

    if (ordered.length > ROLES_TARGET.length) {
      // Excesso: os mais RECENTES saem por rescisão (com custo), os restantes
      // assumem as vagas canônicas 1/2/reserva.
      const toTerminate = ordered.slice(ROLES_TARGET.length)
      const kept = ordered.slice(0, ROLES_TARGET.length)
      for (let i = 0; i < kept.length; i++) {
        const c = kept[i]
        if (c.role !== ROLES_TARGET[i]) {
          proposals.push({
            kind: 'MOVE',
            contractId: c.id,
            driverId: c.driver_id,
            fromTeamId: teamId,
            toTeamId: teamId,
            toRole: ROLES_TARGET[i],
            cost: moveCostFor(c.salary_annual),
            driverName: nameOf(c.driver_id),
          })
        }
      }
      for (const c of toTerminate) {
        proposals.push({
          kind: 'TERMINATE',
          contractId: c.id,
          driverId: c.driver_id,
          teamId,
          cost: terminationCostFor(c, targetSeasonYear),
          reason: 'EXCESS_CONTRACTS_2028',
          driverName: nameOf(c.driver_id),
        })
      }
    } else if (ordered.length <= ROLES_TARGET.length) {
      // Menos ou igual a 3: apenas normaliza roles (1/2/reserva), sem rescisão.
      for (let i = 0; i < ordered.length; i++) {
        const c = ordered[i]
        if (c.role !== ROLES_TARGET[i]) {
          proposals.push({
            kind: 'MOVE',
            contractId: c.id,
            driverId: c.driver_id,
            fromTeamId: teamId,
            toTeamId: teamId,
            toRole: ROLES_TARGET[i],
            cost: moveCostFor(c.salary_annual),
            driverName: nameOf(c.driver_id),
          })
        }
      }
    }

    const costTotal = proposals.reduce((s, p) => s + p.cost, 0)
    totalMoves += proposals.filter((p) => p.kind === 'MOVE').length
    totalTerms += proposals.filter((p) => p.kind === 'TERMINATE').length
    totalCost += costTotal
    teams.push({ teamId, isHuman: false, active, excess, proposals, humanPending: [], costTotal })
  }

  return {
    targetSeasonYear,
    teams,
    totals: { redistributions: totalMoves, terminations: totalTerms, costTotal: totalCost },
  }
}

/**
 * Executa a regularização com recibo idempotente.
 * - Se o recibo (careerId, seasonYear) já existe EXECUTED → nothing-doing.
 * - Se existe RUNNING (interrupção) → retoma: recalc o plano e reaplica
 *   apenas o que falta (as operações são idempotentes por natureza: set role,
 *   set status). Recibo é atualizado ao final.
 */
export async function executeRosterRegularization(args: {
  careerId: string
  userId: string
  seasonYear: number
  contracts: RegContractInput[]
  teamIds: string[]
  humanTeamId: string
  driverNameResolver?: (driverId: string) => string
  adapter: RegAdapter
}): Promise<RegExecutionResult> {
  const {
    careerId,
    userId,
    seasonYear,
    contracts,
    teamIds,
    humanTeamId,
    driverNameResolver,
    adapter,
  } = args
  const plan = planRosterRegularization({
    contracts,
    teamIds,
    targetSeasonYear: seasonYear,
    humanTeamId,
    driverNameResolver,
  })

  const receiptKey = getRosterRegReceiptKey(careerId, seasonYear)
  const existing = await adapter.findReceiptByIdempotencyKey(receiptKey)
  if (existing && (existing as { status?: string }).status === 'EXECUTED') {
    return {
      plan,
      receiptId: existing.id,
      alreadyApplied: true,
      executedMoves: 0,
      executedTerminations: 0,
    }
  }

  // Cria/atualiza o recibo como RUNNING (retomada reutiliza o mesmo registro).
  let receiptId: string
  if (existing) {
    receiptId = existing.id
  } else {
    const created = await adapter.createReceipt({
      idempotency_key: receiptKey,
      payload: { careerId, userId, seasonYear, totals: plan.totals, status: 'RUNNING' },
      status: 'RUNNING',
    })
    receiptId = created.id
  }

  let executedMoves = 0
  let executedTerminations = 0

  for (const team of plan.teams) {
    if (team.isHuman) continue // Audi: nunca automático
    for (const p of team.proposals) {
      if (p.kind === 'MOVE') {
        await adapter.updateContractTeamAndRole(p.contractId, p.toTeamId, p.toRole)
        await adapter.publishNews({
          source_key: `${receiptKey}:MOVE:${p.contractId}`,
          news_type: 'TRANSFER',
          headline: `${p.driverName ?? p.driverId} assume vaga de titular 2028 (${p.toRole.replace('_', ' ')} na equipe ${p.toTeamId})`,
        })
        executedMoves++
      } else {
        await adapter.terminateContract(p.contractId, { cost: p.cost, reason: p.reason })
        await adapter.publishNews({
          source_key: `${receiptKey}:TERM:${p.contractId}`,
          // news_type RESCISSION não existe no schema de paddock_news — o
          // valor canônico de rescisão/dispensa no schema real é TRANSFER.
          news_type: 'TRANSFER',
          headline: `${p.driverName ?? p.driverId} dispensado por excesso de contratos para 2028 (equipe ${p.teamId})`,
        })
        executedTerminations++
      }
    }
  }

  // Fecha o recibo com o estado final — status EXECUTED.
  await adapter.closeReceiptExecuted(receiptId, {
    careerId,
    userId,
    seasonYear,
    totals: plan.totals,
    executed: { moves: executedMoves, terminations: executedTerminations },
    status: 'EXECUTED',
  })

  return {
    plan,
    receiptId,
    alreadyApplied: false,
    executedMoves,
    executedTerminations,
  }
}
