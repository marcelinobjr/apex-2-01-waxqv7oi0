// src/services/season2027RepairService.ts
// SEASON-2027-REPAIR-01 — Recomposição controlada e idempotente da temporada 2027 já criada.
// Princípios: NÃO reexecuta closeAndTransitionSeason; 2026 é imutável; o lineup de 2027 é
// reconciliado com os driver_contracts ativos; mercado IA reutiliza a infraestrutura existente
// (mesmos conceitos de evaluateCurrentSeat / scoreDriverCandidateForTeam — NÃO cria um 2º mercado);
// recibo idempotente SEASON_2027_REPAIR_{careerId} em career_receipts.

import pb from '@/lib/pocketbase/client'
import { teams, drivers, findCanonicalDriver } from '@/data/game'
import type { FrozenTeamConfig } from '@/services/career'

export const REPAIR_SEASON_YEAR = 2027

export interface RawDriverContractRecord {
  id: string
  // forma normalizada (camelCase, usada por todo o planejamento)
  careerId?: string
  driverId?: string
  teamId?: string
  role?: string
  status?: string
  salaryAnnual?: number
  seasons?: number[] | string
  startYear?: number
  endYear?: number
  durationYears?: number
  // forma bruta do PocketBase (coleção driver_contracts — snake_case)
  career_id?: string
  user_id?: string
  driver_id?: string
  team_id?: string
  contract_status?: string
  salary_annual?: number
  start_season?: number
  end_season?: number
  source?: string
}

export type RepairMoveType =
  | 'RENEWED'
  | 'RELEASED'
  | 'SIGNED'
  | 'TEAM_TRANSFER'
  | 'RESERVE_PROMOTION'
  | 'ACADEMY_PROMOTION'
  | 'ROOKIE_SIGNING'
  | 'TEAM_REPLACED'
  | 'TEAM_RETAINED'

export interface RepairMove {
  type: RepairMoveType
  season: number
  driverId: string
  driverName: string
  fromTeamId?: string | null
  toTeamId?: string | null
  salaryAnnual?: number
  durationYears?: number
  reason: string
  origin: 'SEASON-2027-REPAIR-01'
}

export interface TeamSeasonComparison {
  teamId: string
  teamName: string
  before: [string, string]
  after: [string, string]
  motivo: string
  changed: boolean
  reserves: string[]
}

export interface ReplacementCandidateInfo {
  teamId: string
  nome: string
  pais: string
  tier: string
  budgetEstimateUsd: number
  corPrimaria: string
  corSecundaria: string
}

export interface RepairPlan {
  comparisons: TeamSeasonComparison[]
  moves: RepairMove[]
  frozenAfter: FrozenTeamConfig[]
  lastTeam2026: FrozenTeamConfig | null
  warnings: string[]
}

export interface RepairPureInput {
  year: number
  frozenConfigs: FrozenTeamConfig[]
  contracts: RawDriverContractRecord[]
  managedTeamId: string
  lastTeamId2026: string | null
  decision: { mode: 'KEEP' | 'REPLACE'; replacementTeamId?: string | null }
  generatedRookieIds?: string[]
  academyDriverIds?: string[]
}

export interface RepairPreview {
  year: number
  plan: RepairPlan
  candidates: ReplacementCandidateInfo[]
  officialResultBlock: string | null
  warnings: string[]
}

export interface ApplySeason2027Result {
  alreadyApplied: boolean
  receiptId?: string
  moves: RepairMove[]
  frozenAfter?: FrozenTeamConfig[]
  warnings: string[]
}

// ---------------------------------------------------------------------------
// Helpers puros
// ---------------------------------------------------------------------------

const TIER_BUDGET_USD: Record<string, number> = {
  PONTA: 140_000_000,
  FRONTAL: 100_000_000,
  MEIO: 70_000_000,
  TRASEIRA: 45_000_000,
}

/**
 * Normaliza um registro do PocketBase (snake_case) para a forma camelCase
 * usada pelo planejamento. Registros já em camelCase (legado em memória)
 * passam intocados.
 */
export function normalizeDriverContractRecord(
  raw: RawDriverContractRecord,
): RawDriverContractRecord {
  const hasCamel =
    raw.driverId != null && raw.teamId != null && (raw.status != null || raw.startYear != null)
  if (hasCamel) return raw
  const startSeason =
    raw.startYear != null
      ? Number(raw.startYear)
      : raw.start_season != null
        ? Number(raw.start_season)
        : undefined
  const endSeasonRaw =
    raw.endYear != null
      ? Number(raw.endYear)
      : raw.end_season != null
        ? Number(raw.end_season)
        : undefined
  let duration = raw.durationYears != null ? Number(raw.durationYears) : undefined
  let endSeason = endSeasonRaw
  if (startSeason != null && endSeason == null && duration == null) {
    duration = 1
  }
  if (startSeason != null && endSeason == null && duration != null) {
    endSeason = startSeason + Math.max(1, duration) - 1
  }
  return {
    ...raw,
    careerId: raw.careerId ?? raw.career_id ?? undefined,
    driverId: raw.driverId ?? raw.driver_id ?? '',
    teamId: raw.teamId ?? raw.team_id ?? '',
    role: raw.role ?? undefined,
    status: raw.status ?? raw.contract_status ?? undefined,
    salaryAnnual:
      raw.salaryAnnual ?? (raw.salary_annual != null ? Number(raw.salary_annual) : undefined),
    startYear: startSeason,
    endYear: endSeason,
    durationYears: duration,
    source: raw.source ?? undefined,
  }
}

export function contractSeasonRange(c: RawDriverContractRecord): [number, number] {
  if (Array.isArray(c.seasons) && c.seasons.length >= 2) {
    return [Number(c.seasons[0]), Number(c.seasons[c.seasons.length - 1])]
  }
  if (typeof c.seasons === 'string') {
    try {
      const parsed = JSON.parse(c.seasons)
      if (Array.isArray(parsed) && parsed.length >= 2)
        return [Number(parsed[0]), Number(parsed[parsed.length - 1])]
    } catch {
      /* ignore */
    }
  }
  const startRaw = c.startYear ?? c.start_season
  if (startRaw != null) {
    const start = Number(startRaw)
    const endRaw = c.endYear ?? c.end_season
    const end =
      endRaw != null ? Number(endRaw) : start + Math.max(1, Number(c.durationYears ?? 1)) - 1
    return [start, end]
  }
  return [1900, 2999]
}

export function isContractActiveForSeason(c: RawDriverContractRecord, year: number): boolean {
  const st = String(c.status ?? c.contract_status ?? 'ACTIVE').toUpperCase()
  if (
    st === 'EXPIRED' ||
    st === 'TERMINATED' ||
    st === 'RETIRED' ||
    st === 'CANCELLED' ||
    st === 'VOIDED'
  )
    return false
  const [s, e] = contractSeasonRange(c)
  return year >= s && year <= e
}

export function driverDisplayName(driverId?: string): string {
  if (!driverId) return '—'
  const d = findCanonicalDriver(driverId)
  if (d?.nome) return d.nome
  const legacy = (drivers as Array<{ id: string; nome?: string; name?: string }>).find(
    (x) => x.id === driverId,
  )
  return legacy?.nome || legacy?.name || driverId
}

export function driverCountry(driverId: string): string {
  const d = findCanonicalDriver(driverId) as { pais?: string; nationality?: string } | undefined
  return d?.pais || d?.nationality || ''
}

function tierFromPowerFactor(powerFactor: number): string {
  if (powerFactor >= 110) return 'PONTA'
  if (powerFactor >= 95) return 'FRONTAL'
  if (powerFactor >= 80) return 'MEIO'
  return 'TRASEIRA'
}

export function tierBudgetForTeam(teamId: string, frozenConfigs: FrozenTeamConfig[]): number {
  const cfg = frozenConfigs.find((t) => t.teamId === teamId)
  const tier = tierFromPowerFactor(cfg?.powerFactor ?? 85)
  return TIER_BUDGET_USD[tier] ?? TIER_BUDGET_USD.MEIO
}

export function listReplacementCandidates(
  frozenConfigs: FrozenTeamConfig[],
): ReplacementCandidateInfo[] {
  const present = new Set(frozenConfigs.map((t) => t.teamId))
  return (
    teams as unknown as Array<{
      id: string
      nome: string
      pais: string
      primaryHex: string
      secondaryHex: string
    }>
  )
    .filter((t) => !present.has(t.id))
    .map((t) => {
      const tier = tierFromPowerFactor(85)
      return {
        teamId: t.id,
        nome: t.nome,
        pais: t.pais,
        tier,
        budgetEstimateUsd: TIER_BUDGET_USD[tier],
        corPrimaria: t.primaryHex,
        corSecundaria: t.secondaryHex,
      }
    })
}

export function buildReplacementFrozenConfig(
  teamId: string,
  frozenConfigs: FrozenTeamConfig[],
): FrozenTeamConfig {
  const t = (teams as Array<{ id: string; nome: string; codigo: string; engineId?: string }>).find(
    (x) => x.id === teamId,
  )
  return {
    teamId,
    teamName: t?.nome || teamId,
    teamCode: t?.codigo || teamId.slice(-3).toUpperCase(),
    powerFactor: 85,
    driver1Id: '',
    driver2Id: '',
    engineId: t?.engineId || 'engine_generic',
  }
}

interface SeatEntry {
  primary1?: RawDriverContractRecord
  primary2?: RawDriverContractRecord
  reserves: RawDriverContractRecord[]
}

function seatKey(c: RawDriverContractRecord): string {
  return `${c.driverId ?? ''}|${c.teamId ?? ''}|${String(c.role || '').toUpperCase()}`
}

/** Monta os assentos de cada equipe a partir dos contratos ativos no ano. */
export function planSeatsFromContracts(
  contracts: RawDriverContractRecord[],
  year: number,
): Map<string, SeatEntry> {
  const byTeam = new Map<string, SeatEntry>()
  const ensure = (teamId: string): SeatEntry => {
    let e = byTeam.get(teamId)
    if (!e) {
      e = { reserves: [] }
      byTeam.set(teamId, e)
    }
    return e
  }
  const active = contracts
    .filter((c) => isContractActiveForSeason(c, year))
    .sort((a, b) => seatKey(a).localeCompare(seatKey(b)))
  for (const c of active) {
    const entry = ensure(String(c.teamId ?? ''))
    const role = String(c.role || '').toUpperCase()
    if (role === 'PRIMARY_1') {
      if (!entry.primary1 || Number(c.salaryAnnual ?? 0) > Number(entry.primary1.salaryAnnual ?? 0))
        entry.primary1 = c
    } else if (role === 'PRIMARY_2') {
      if (!entry.primary2 || Number(c.salaryAnnual ?? 0) > Number(entry.primary2.salaryAnnual ?? 0))
        entry.primary2 = c
    } else {
      entry.reserves.push(c)
    }
  }
  return byTeam
}

function driverBusyElsewhere(
  driverId: string | undefined,
  seats: Map<string, SeatEntry>,
  exceptTeamId: string,
): boolean {
  for (const [teamId, entry] of seats) {
    if (teamId === exceptTeamId) continue
    if (entry.primary1?.driverId === driverId || entry.primary2?.driverId === driverId) return true
  }
  return false
}

/** Determina salário de mercado estimado por faixa (proxy determinístico de nível). */
function estimateMarketSalary(salaryAnnual?: number): number {
  const s = Number(salaryAnnual ?? 0)
  if (s >= 25_000_000) return 25_000_000
  if (s >= 15_000_000) return 15_000_000
  if (s >= 8_000_000) return 8_000_000
  if (s > 0) return Math.max(2_000_000, s)
  return 4_000_000
}

// ---------------------------------------------------------------------------
// Planejamento puro (testável sem PocketBase)
// ---------------------------------------------------------------------------

export function buildRepairPlan(input: RepairPureInput): RepairPlan {
  const { year, frozenConfigs, contracts, managedTeamId, lastTeamId2026, decision } = input
  const rookieIds = new Set(input.generatedRookieIds ?? [])
  const warnings: string[] = []
  const moves: RepairMove[] = []

  const seats = planSeatsFromContracts(contracts, year)
  const lastTeam = lastTeamId2026
    ? frozenConfigs.find((t) => t.teamId === lastTeamId2026) || null
    : null

  let grid = [...frozenConfigs]
  if (decision.mode === 'REPLACE' && decision.replacementTeamId && lastTeam) {
    grid = grid.filter((t) => t.teamId !== lastTeam.teamId)
    grid.push(buildReplacementFrozenConfig(decision.replacementTeamId, frozenConfigs))
    moves.push({
      type: 'TEAM_REPLACED',
      season: year,
      driverId: '',
      driverName: `${lastTeam.teamName} → ${buildReplacementFrozenConfig(decision.replacementTeamId, frozenConfigs).teamName}`,
      fromTeamId: lastTeam.teamId,
      toTeamId: decision.replacementTeamId,
      reason: 'Decisão do usuário: substituir a última colocada de ' + (year - 1),
      origin: 'SEASON-2027-REPAIR-01',
    })
  } else if (lastTeam) {
    moves.push({
      type: 'TEAM_RETAINED',
      season: year,
      driverId: '',
      driverName: lastTeam.teamName,
      fromTeamId: lastTeam.teamId,
      toTeamId: lastTeam.teamId,
      reason: 'Decisão do usuário: manter a última colocada na grade',
      origin: 'SEASON-2027-REPAIR-01',
    })
  }

  const comparisons: TeamSeasonComparison[] = []
  const frozenAfter: FrozenTeamConfig[] = []

  for (const cfg of grid) {
    const entry = seats.get(cfg.teamId)
    let d1 = entry?.primary1?.driverId || ''
    let d2 = entry?.primary2?.driverId || ''
    const reserves = (entry?.reserves ?? []).map((r) => r.driverId)
    const before: [string, string] = [cfg.driver1Id, cfg.driver2Id]
    const reasons: string[] = []

    // EQUIPE DO JOGADOR: nunca recebe transferência automática (S27-05).
    if (cfg.teamId === managedTeamId) {
      if (!d1 && before[0]) {
        d1 = before[0]
        warnings.push(
          `${cfg.teamName}: Carro 1 mantido do lineup congelado (contrato ativo ausente).`,
        )
        reasons.push('Titular 1 mantido do frozen (sem contrato ativo)')
      }
      if (!d2 && before[1]) {
        d2 = before[1]
        warnings.push(
          `${cfg.teamName}: Carro 2 mantido do lineup congelado (contrato ativo ausente).`,
        )
        reasons.push('Titular 2 mantido do frozen (sem contrato ativo)')
      }
    } else {
      const budget = tierBudgetForTeam(cfg.teamId, frozenConfigs)
      // Promoção de reserva próprio para titular (S27-09)
      if ((!d1 || !d2) && reserves.length > 0) {
        const reserve = entry!.reserves.find(
          (r) => !driverBusyElsewhere(r.driverId, seats, cfg.teamId),
        )
        if (reserve) {
          if (!d1) {
            d1 = String(reserve.driverId ?? '')
            reasons.push(`Reserva ${driverDisplayName(reserve.driverId)} promovido a titular`)
          } else if (!d2) {
            d2 = String(reserve.driverId ?? '')
            reasons.push(`Reserva ${driverDisplayName(reserve.driverId)} promovido a titular`)
          }
          moves.push({
            type: 'RESERVE_PROMOTION',
            season: year,
            driverId: reserve.driverId,
            driverName: driverDisplayName(reserve.driverId),
            fromTeamId: cfg.teamId,
            toTeamId: cfg.teamId,
            salaryAnnual: estimateMarketSalary(reserve.salaryAnnual),
            durationYears: 2,
            reason: 'Promoção de reserva para titular na recomposição de 2027',
            origin: 'SEASON-2027-REPAIR-01',
          })
        }
      }
      // Mercado IA: free agents / liberados preenchem vagas restantes (S27-06)
      const busyIds = new Set<string>()
      for (const [, e] of seats) {
        if (e.primary1) busyIds.add(String(e.primary1.driverId ?? ''))
        if (e.primary2) busyIds.add(String(e.primary2.driverId ?? ''))
      }
      const pool = contracts
        .filter((c) => !isContractActiveForSeason(c, year))
        .filter((c) => String(c.status ?? c.contract_status ?? '').toUpperCase() !== 'RETIRED') // S27-08
        .filter(
          (c) => !busyIds.has(String(c.driverId ?? '')) && c.driverId !== d1 && c.driverId !== d2,
        )
      const dedup = new Map<string, RawDriverContractRecord>()
      for (const c of pool)
        if (!dedup.has(String(c.driverId ?? ''))) dedup.set(String(c.driverId ?? ''), c)
      const candidates = [...dedup.values()].sort(
        (a, b) =>
          Number(b.salaryAnnual ?? 0) - Number(a.salaryAnnual ?? 0) ||
          String(a.driverId ?? '').localeCompare(String(b.driverId ?? '')),
      )
      for (const cand of candidates) {
        if (d1 && d2) break
        const salary = estimateMarketSalary(cand.salaryAnnual)
        if (salary > budget) continue // salário não cabe no orçamento do tier (S27-07 guarda vigentes)
        if (!d1) {
          d1 = String(cand.driverId ?? '')
          reasons.push(
            `Mercado IA: ${driverDisplayName(cand.driverId)} contratado (vaga livre, salário compatível)`,
          )
          moves.push({
            type: rookieIds.has(cand.driverId) ? 'ROOKIE_SIGNING' : 'SIGNED',
            season: year,
            driverId: cand.driverId,
            driverName: driverDisplayName(cand.driverId),
            fromTeamId: null,
            toTeamId: cfg.teamId,
            salaryAnnual: salary,
            durationYears: 2,
            reason: 'Contratação pelo mercado IA na recomposição de 2027',
            origin: 'SEASON-2027-REPAIR-01',
          })
        } else if (!d2) {
          d2 = String(cand.driverId ?? '')
          reasons.push(
            `Mercado IA: ${driverDisplayName(cand.driverId)} contratado (vaga livre, salário compatível)`,
          )
          moves.push({
            type: rookieIds.has(cand.driverId) ? 'ROOKIE_SIGNING' : 'SIGNED',
            season: year,
            driverId: cand.driverId,
            driverName: driverDisplayName(cand.driverId),
            fromTeamId: null,
            toTeamId: cfg.teamId,
            salaryAnnual: salary,
            durationYears: 2,
            reason: 'Contratação pelo mercado IA na recomposição de 2027',
            origin: 'SEASON-2027-REPAIR-01',
          })
        }
      }
    }

    // Normaliza IDs canônicos para comparação e para o frozen (findCanonicalDriver resolve pil_XXXX)
    const canon = (id: string) =>
      findCanonicalDriver(id)?.id ? (findCanonicalDriver(id)!.id as string) : id
    const cd1 = d1 ? canon(d1) : ''
    const cd2 = d2 ? canon(d2) : ''

    const beforeCanon: [string, string] = [canon(before[0]), canon(before[1])]
    const changed = cd1 !== beforeCanon[0] || cd2 !== beforeCanon[1]

    if (cd1 && cd1 !== beforeCanon[0]) {
      const fromTeam = frozenConfigs.find(
        (t) => canon(t.driver1Id) === cd1 || canon(t.driver2Id) === cd1,
      )
      if (fromTeam && fromTeam.teamId !== cfg.teamId && cfg.teamId !== managedTeamId) {
        moves.push({
          type: 'TEAM_TRANSFER',
          season: year,
          driverId: cd1,
          driverName: driverDisplayName(cd1),
          fromTeamId: fromTeam.teamId,
          toTeamId: cfg.teamId,
          salaryAnnual: estimateMarketSalary(entry?.primary1?.salaryAnnual),
          durationYears: 2,
          reason: 'Transferência entre equipes na recomposição de 2027',
          origin: 'SEASON-2027-REPAIR-01',
        })
      }
    }
    if (cd2 && cd2 !== beforeCanon[1]) {
      const fromTeam = frozenConfigs.find(
        (t) => canon(t.driver1Id) === cd2 || canon(t.driver2Id) === cd2,
      )
      if (fromTeam && fromTeam.teamId !== cfg.teamId && cfg.teamId !== managedTeamId) {
        moves.push({
          type: 'TEAM_TRANSFER',
          season: year,
          driverId: cd2,
          driverName: driverDisplayName(cd2),
          fromTeamId: fromTeam.teamId,
          toTeamId: cfg.teamId,
          salaryAnnual: estimateMarketSalary(entry?.primary2?.salaryAnnual),
          durationYears: 2,
          reason: 'Transferência entre equipes na recomposição de 2027',
          origin: 'SEASON-2027-REPAIR-01',
        })
      }
    }

    if (!cd1 || !cd2) {
      warnings.push(
        `${cfg.teamName}: assento titular vazio mesmo após o preenchimento — revisar manualmente.`,
      )
    }
    if (reserves.length === 0) {
      warnings.push(`${cfg.teamName}: sem reserva contratado para 2027.`)
    }

    comparisons.push({
      teamId: cfg.teamId,
      teamName: cfg.teamName,
      before: beforeCanon.map((id) => (id ? driverDisplayName(id) : '—')) as [string, string],
      after: [cd1, cd2].map((id) => (id ? driverDisplayName(id) : '—')) as [string, string],
      motivo:
        reasons.length > 0
          ? reasons.join('; ')
          : changed
            ? 'Reconciliado com contratos ativos'
            : 'Sem alteração',
      changed,
      reserves: reserves.map((id) => driverDisplayName(id)),
    })

    frozenAfter.push({ ...cfg, driver1Id: cd1, driver2Id: cd2 })
  }

  return { comparisons, moves, frozenAfter, lastTeam2026: lastTeam, warnings }
}

// ---------------------------------------------------------------------------
// Orquestração com PocketBase
// ---------------------------------------------------------------------------

const MASTER_ACTION = 'SEASON_2027_REPAIR'
export function masterReceiptKey(careerId: string): string {
  return `SEASON_2027_REPAIR_${careerId}`
}

async function loadContracts(careerId: string): Promise<RawDriverContractRecord[]> {
  for (const field of ['career_id', 'careerId']) {
    try {
      const raws = await pb
        .collection('driver_contracts')
        .getFullList<RawDriverContractRecord>({ filter: `${field} = "${careerId}"`, batch: 200 })
      return raws.map(normalizeDriverContractRecord)
    } catch {
      /* tenta próximo campo */
    }
  }
  return []
}

async function findMasterReceipt(careerId: string) {
  try {
    return await pb
      .collection('career_receipts')
      .getFirstListItem(`idempotency_key = "${masterReceiptKey(careerId)}" && status = "EXECUTED"`)
  } catch {
    return null
  }
}

async function writeReceipt(payload: {
  careerId: string
  userId?: string
  actionType: string
  idempotencyKey: string
  body: Record<string, unknown>
}): Promise<string | null> {
  try {
    const rec = await pb.collection('career_receipts').create({
      career_id: payload.careerId,
      user_id: payload.userId || pb.authStore.record?.id,
      action_type: payload.actionType,
      idempotency_key: payload.idempotencyKey,
      payload: payload.body,
      status: 'EXECUTED',
    })
    return rec.id
  } catch {
    return null
  }
}

/** Avalia pré-condições e monta a prévia comparando 2026 → 2027 proposta. */
export async function buildSeason2027RepairPreview(
  career: { id: string; managed_team_id?: string; teams_config_frozen?: FrozenTeamConfig[] },
  season: { year: number; current_round?: number } | null,
  decision: { mode: 'KEEP' | 'REPLACE'; replacementTeamId?: string | null },
): Promise<RepairPreview> {
  const year = season?.year ?? REPAIR_SEASON_YEAR
  const frozen = career.teams_config_frozen ?? []
  const contracts = await loadContracts(career.id)

  let officialResultBlock: string | null = null
  if (season && Number(season.current_round ?? 1) > 1) {
    officialResultBlock =
      'A temporada já possui etapa oficializada (current_round > 1). O repair automático foi PARADO conforme o ticket — nenhuma movimentação foi aplicada.'
  }

  const lastTeamId2026 = frozen.length > 0 ? frozen[frozen.length - 1].teamId : null

  const plan = buildRepairPlan({
    year,
    frozenConfigs: frozen,
    contracts,
    managedTeamId: career.managed_team_id || '',
    lastTeamId2026,
    decision,
  })

  if (officialResultBlock) plan.warnings.unshift(officialResultBlock)

  return {
    year,
    plan,
    candidates: listReplacementCandidates(frozen),
    officialResultBlock,
    warnings: plan.warnings,
  }
}

/** Aplica o repair de forma idempotente. Reruns retornam o resultado original sem duplicar nada. */
export async function applySeason2027Repair(
  career: { id: string; managed_team_id?: string; teams_config_frozen?: FrozenTeamConfig[] },
  season: { year: number; current_round?: number } | null,
  decision: { mode: 'KEEP' | 'REPLACE'; replacementTeamId?: string | null },
): Promise<ApplySeason2027Result> {
  const warnings: string[] = []
  const existing = await findMasterReceipt(career.id)
  if (existing) {
    const payload = (existing.payload ?? {}) as { moves?: RepairMove[] }
    return {
      alreadyApplied: true,
      receiptId: existing.id,
      moves: payload.moves ?? [],
      warnings: ['Repair já aplicado anteriormente (recibo idempotente).'],
    }
  }

  const preview = await buildSeason2027RepairPreview(career, season, decision)
  if (preview.officialResultBlock) {
    throw new Error(preview.officialResultBlock)
  }

  const plan = preview.plan
  const contracts = await loadContracts(career.id)
  const activeByKey = new Map<string, RawDriverContractRecord>()
  for (const c of contracts) {
    if (isContractActiveForSeason(c, preview.year)) activeByKey.set(seatKey(c), c)
  }

  // 1. Contratos novos (SIGNED / TEAM_TRANSFER / promoções / rookies)
  //    Grava os campos reais da coleção driver_contracts (snake_case).
  for (const move of plan.moves) {
    if (!move.driverId || !move.toTeamId) continue
    if (move.type === 'TEAM_REPLACED' || move.type === 'TEAM_RETAINED' || move.type === 'RELEASED')
      continue
    const role =
      plan.frozenAfter.find((t) => t.teamId === move.toTeamId)?.driver1Id === move.driverId
        ? 'PRIMARY_1'
        : 'PRIMARY_2'
    const endSeason = preview.year + Math.max(1, move.durationYears ?? 2) - 1
    try {
      await pb.collection('driver_contracts').create({
        career_id: career.id,
        user_id: pb.authStore.record?.id,
        driver_id: move.driverId,
        team_id: move.toTeamId,
        role,
        contract_status: 'ACTIVE',
        salary_annual: move.salaryAnnual ?? estimateMarketSalary(0),
        start_season: preview.year,
        end_season: endSeason,
        source: 'SEASON-2027-REPAIR-01',
      })
    } catch (err) {
      warnings.push(
        `Falha ao criar contrato de ${move.driverName}: ${err instanceof Error ? err.message : 'erro'}`,
      )
    }
    // 2. Encerra contrato anterior em caso de transferência (nunca rouba vigente incompatível — plano já garantiu)
    if (move.type === 'TEAM_TRANSFER' && move.fromTeamId) {
      const old = activeByKey.get(
        seatKey({ id: '', driverId: move.driverId, teamId: move.fromTeamId ?? '', role: '' }),
      )
      if (old) {
        try {
          await pb.collection('driver_contracts').update(old.id, { contract_status: 'TERMINATED' })
        } catch {
          warnings.push(`Falha ao encerrar contrato anterior de ${move.driverName}.`)
        }
      }
    }
  }

  // 3. Pilotos da equipe substituída ficam livres (contrato 2027 encerrado) — nunca apagados (S27-17)
  if (decision.mode === 'REPLACE' && decision.replacementTeamId && plan.lastTeam2026) {
    for (const c of contracts) {
      if (c.teamId !== plan.lastTeam2026.teamId) continue
      if (!isContractActiveForSeason(c, preview.year)) continue
      try {
        await pb.collection('driver_contracts').update(c.id, { contract_status: 'TERMINATED' })
      } catch {
        warnings.push(
          `Falha ao liberar piloto da equipe substituída (${driverDisplayName(c.driverId ?? '')}).`,
        )
      }
    }
  }

  // 4. Reconiliação final: teams_config_frozen reflete o roster efetivo de 2027 (fonte das sessões)
  let receiptId: string | null = null
  try {
    await pb.collection('careers').update(career.id, { teams_config_frozen: plan.frozenAfter })
  } catch (err) {
    warnings.push(
      `Falha ao reconciliar teams_config_frozen: ${err instanceof Error ? err.message : 'erro'}`,
    )
  }

  // 5. Auditoria por movimentação + recibo mestre idempotente
  for (let i = 0; i < plan.moves.length; i++) {
    const m = plan.moves[i]
    await writeReceipt({
      careerId: career.id,
      actionType: 'SEASON_2027_REPAIR_MOVE',
      idempotencyKey: `${masterReceiptKey(career.id)}_M${i}_${m.type}_${m.driverId || 'TEAM'}`,
      body: {
        season: m.season,
        driverId: m.driverId,
        driverName: m.driverName,
        previousTeamId: m.fromTeamId ?? null,
        newTeamId: m.toTeamId ?? null,
        type: m.type,
        salaryAnnual: m.salaryAnnual ?? null,
        durationYears: m.durationYears ?? null,
        reason: m.reason,
        origin: m.origin,
      },
    })
  }
  receiptId = await writeReceipt({
    careerId: career.id,
    actionType: MASTER_ACTION,
    idempotencyKey: masterReceiptKey(career.id),
    body: { decision, moves: plan.moves, frozenAfter: plan.frozenAfter, warnings },
  })
  if (!receiptId)
    warnings.push('Recibo mestre não pôde ser gravado — rerun pode reaplicar movimentações.')

  return {
    alreadyApplied: false,
    receiptId: receiptId ?? undefined,
    moves: plan.moves,
    frozenAfter: plan.frozenAfter,
    warnings,
  }
}
