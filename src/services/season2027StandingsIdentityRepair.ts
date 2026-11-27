// src/services/season2027StandingsIdentityRepair.ts
// SEASON-2027-STANDINGS-IDENTITY-REPAIR-V2 — Reconstrução INTEGRAL de linhas
// malformadas de drivers_standings/constructors_standings e guarda de origem.
//
// Regras do ticket:
// - Detecta: nome vazio, nome == ID, nome ID-like (pil_/team_/drv_/driver_),
//   teamCode derivado de teamId ("team_0019" → "TEA"), vínculo incompatível
//   com contrato ativo da temporada.
// - Resolução: driverId válido → driver_contracts ativos → teams_config_frozen
//   → coleções drivers/teams → catálogo estático. Nunca inventa identidade.
// - Reconstrói a LINHA INTEIRA com identidade canônica e copia APENAS os dados
//   esportivos legítimos (pontos, vitórias, pódios). Ordenação pela regra
//   existente (pontos desc, vitórias desc, pódios desc) — sem desempate novo.
// - Linha irrecuperável → UNRESOLVED_IDENTITY no preview; blocked=true impede
//   aplicação automática silenciosa.
// - Regra vale para a temporada corrente e seguintes (2028+), não é limitada a 2027.

import { drivers as catalogDrivers, teams as catalogTeams, findCanonicalDriver } from '@/data/game'
import type { CareerRecord } from './career'
import type { DriverStanding, ConstructorStanding } from './teamManagement'

// SIR2 — Fontes canônicas opcionais do catálogo estático (team_0019 → Toyota/TOY etc.)
function catalogTeamFor(teamId: string): CanonicalTeamIdentity | null {
  const t = catalogTeams.find((x) => x.id === teamId)
  if (!t?.nome) return null
  return {
    teamId,
    name: t.nome,
    code: (t as unknown as { codigo?: string }).codigo || '',
    source: 'catalog',
  }
}

export type { DriverStanding, ConstructorStanding }

export const IDENTITY_ID_LIKE_RE = /^(?:team|pil|drv|driver)_?\d+$/i

export function isMissingOrIdLikeIdentityName(value: unknown): boolean {
  const s = String(value ?? '').trim()
  return !s || IDENTITY_ID_LIKE_RE.test(s)
}

/** Código derivado de ID ("team_0019" → "TEA"), vazio ou ID-like é inválido. */
export function isDerivedTeamCode(teamName: unknown, teamCode: unknown): boolean {
  const code = String(teamCode ?? '').trim()
  const name = String(teamName ?? '').trim()
  if (!code) return true
  if (IDENTITY_ID_LIKE_RE.test(code)) return true
  if (isMissingOrIdLikeIdentityName(name)) {
    const stem = name
      .replace(/[_\s-]/g, '')
      .slice(0, 3)
      .toUpperCase()
    if (stem && stem === code.toUpperCase()) return true
  }
  return false
}

// ---------------------------------------------------------------------------
// Fontes canônicas (injetáveis — núcleo puro, testável sem PocketBase)
// ---------------------------------------------------------------------------

export interface CanonicalTeamIdentity {
  teamId: string
  name: string
  code: string
  source: string
}

export interface IdentityContractInput {
  driverId: string
  teamId: string
  role: string
  status: string
  startSeason: number
  endSeason: number
}

export interface IdentitySources {
  year: number
  /** driverId → display_name canônico (coleção drivers + catálogo). */
  driverNames: Record<string, string>
  /** teamId → identidade canônica (coleção teams + catálogo + frozen). */
  teams: Record<string, CanonicalTeamIdentity>
  contracts: IdentityContractInput[]
}

export interface DriverIdentity {
  driverName: string
  teamId: string
  teamName: string
  teamCode: string
}

export function resolveCanonicalTeam(
  teamId: string,
  sources: IdentitySources,
): CanonicalTeamIdentity | null {
  if (!teamId) return null
  return sources.teams[teamId] || null
}

function canonicalDriverName(driverId: string, sources: IdentitySources): string {
  const fromSource = (sources.driverNames[driverId] || '').trim()
  if (fromSource && !IDENTITY_ID_LIKE_RE.test(fromSource)) return fromSource
  // Catálogo estático como última fonte de nome (nunca inventa)
  try {
    const canon = findCanonicalDriver(driverId)
    const nome = (canon as unknown as { nome?: string } | undefined)?.nome
    if (nome) return nome
  } catch {
    /* catálogo indisponível */
  }
  const cat = catalogDrivers.find((d) => d.id === driverId)?.nome
  return cat || ''
}

/** Contrato ativo PRIMARY_1/PRIMARY_2 do piloto na temporada (PRIMARY_1 tem prioridade). */
export function activePrimaryContract(
  driverId: string,
  sources: IdentitySources,
): IdentityContractInput | null {
  const active = sources.contracts.filter(
    (c) =>
      c.driverId === driverId &&
      c.status === 'ACTIVE' &&
      (c.role === 'PRIMARY_1' || c.role === 'PRIMARY_2') &&
      (c.startSeason || 0) <= sources.year &&
      (c.endSeason === 0 || c.endSeason >= sources.year),
  )
  if (active.length === 0) return null
  return active.find((c) => c.role === 'PRIMARY_1') || active[0]
}

/**
 * Identidade completa do piloto: nome canônico + vínculo de equipe canônico
 * (contrato ativo → vínculo atual da linha). Retorna null quando irresolvível.
 */
export function buildDriverIdentity(
  driverId: string,
  currentTeamId: string,
  sources: IdentitySources,
): DriverIdentity | null {
  const driverName = canonicalDriverName(driverId, sources)
  if (!driverName) return null
  const contract = activePrimaryContract(driverId, sources)
  const teamId = contract?.teamId || currentTeamId
  const team = resolveCanonicalTeam(teamId, sources)
  if (!team) return null
  return { driverName, teamId: team.teamId, teamName: team.name, teamCode: team.code }
}

// ---------------------------------------------------------------------------
// Plano de repair (puro)
// ---------------------------------------------------------------------------

export interface DriverRepairCandidate {
  driverId: string
  currentName: string
  resolvedName: string
  currentTeamId: string
  resolvedTeamId: string
  resolvedTeamName: string
  resolvedTeamCode: string
  points: number
  wins: number
  podiums: number
  problems: string[]
}

export interface TeamRepairCandidate {
  teamId: string
  currentName: string
  currentCode: string
  resolvedName: string
  resolvedCode: string
  points: number
  wins: number
  podiums: number
  problems: string[]
}

export interface UnresolvedIdentity {
  kind: 'driver' | 'team'
  id: string
  currentName: string
  reason: string
}

export interface IdentityRepairPlan {
  year: number
  driversToRebuild: DriverRepairCandidate[]
  teamsToRebuild: TeamRepairCandidate[]
  unresolved: UnresolvedIdentity[]
  driversStandings: DriverStanding[]
  constructorsStandings: ConstructorStanding[]
  blocked: boolean
}

export function buildIdentityRepairPlan(input: {
  year: number
  driversStandings: DriverStanding[]
  constructorsStandings: ConstructorStanding[]
  sources: IdentitySources
}): IdentityRepairPlan {
  const sources: IdentitySources = { ...input.sources, year: input.year }
  const unresolved: UnresolvedIdentity[] = []
  const driversToRebuild: DriverRepairCandidate[] = []
  const teamsToRebuild: TeamRepairCandidate[] = []
  let blocked = false

  const outDrivers: DriverStanding[] = []
  for (const ds of input.driversStandings || []) {
    const driverId = String(ds.driverId || '').trim()
    const currentTeamId = String(ds.teamId || '').trim()
    const problems: string[] = []
    if (isMissingOrIdLikeIdentityName(ds.driverName)) problems.push('DRIVER_NAME_MALFORMED')
    if (isMissingOrIdLikeIdentityName(ds.teamName)) problems.push('DRIVER_TEAM_NAME_MALFORMED')
    const contract = activePrimaryContract(driverId, sources)
    if (contract && currentTeamId && contract.teamId !== currentTeamId)
      problems.push('TEAM_BINDING_MISMATCH')

    if (!driverId) {
      const pts = Number(ds.points || 0)
      if (pts === 0) {
        // DESBLOQUEIO V2: linha fantasma sem driverId e com 0 pontos é irrecuperável
        // e é descartada com auditoria. Não bloqueia o repair.
        unresolved.push({
          kind: 'driver',
          id: '(sem driverId)',
          currentName: String(ds.driverName || ''),
          reason: 'DISCARDED_ZERO_POINTS_GHOST',
        })
        continue
      }
      // Se tiver pontos > 0, continua bloqueando (não descartar dado esportivo legítimo)
      unresolved.push({
        kind: 'driver',
        id: '(sem driverId)',
        currentName: String(ds.driverName || ''),
        reason: 'DRIVER_ID_MISSING_WITH_POINTS',
      })
      blocked = true
      outDrivers.push(ds)
      continue
    }

    if (problems.length === 0) {
      outDrivers.push(ds)
      continue
    }

    const identity = buildDriverIdentity(driverId, currentTeamId, sources)
    if (!identity) {
      const nameUnresolved = !canonicalDriverName(driverId, sources)
      const reason = nameUnresolved
        ? 'DRIVER_NAME_UNRESOLVED'
        : `TEAM_IDENTITY_UNRESOLVED:${contract?.teamId || currentTeamId}`
      unresolved.push({
        kind: 'driver',
        id: driverId,
        currentName: String(ds.driverName || ''),
        reason,
      })
      blocked = true // NÃO aplicar silenciosamente; linha fica intacta
      outDrivers.push(ds)
      continue
    }

    driversToRebuild.push({
      driverId,
      currentName: String(ds.driverName || ''),
      resolvedName: identity.driverName,
      currentTeamId,
      resolvedTeamId: identity.teamId,
      resolvedTeamName: identity.teamName,
      resolvedTeamCode: identity.teamCode,
      points: ds.points || 0,
      wins: ds.wins || 0,
      podiums: ds.podiums || 0,
      problems,
    })
    outDrivers.push({
      driverId,
      driverName: identity.driverName,
      teamId: identity.teamId,
      teamName: identity.teamName,
      points: ds.points || 0,
      wins: ds.wins || 0,
      podiums: ds.podiums || 0,
    })
  }

  const outConstructors: ConstructorStanding[] = []
  for (const cs of input.constructorsStandings || []) {
    const teamId = String(cs.teamId || '').trim()
    const problems: string[] = []
    if (isMissingOrIdLikeIdentityName(cs.teamName)) problems.push('TEAM_NAME_MALFORMED')
    if (isDerivedTeamCode(cs.teamName, cs.teamCode)) problems.push('TEAM_CODE_DERIVED_OR_INVALID')

    if (!teamId) {
      const pts = Number(cs.points || 0)
      if (pts === 0) {
        unresolved.push({
          kind: 'team',
          id: '(sem teamId)',
          currentName: String(cs.teamName || ''),
          reason: 'DISCARDED_ZERO_POINTS_GHOST',
        })
        continue
      }
      unresolved.push({
        kind: 'team',
        id: '(sem teamId)',
        currentName: String(cs.teamName || ''),
        reason: 'TEAM_ID_MISSING_WITH_POINTS',
      })
      blocked = true
      outConstructors.push(cs)
      continue
    }

    if (problems.length === 0) {
      outConstructors.push(cs)
      continue
    }

    const team = resolveCanonicalTeam(teamId, sources)
    if (!team) {
      unresolved.push({
        kind: 'team',
        id: teamId,
        currentName: String(cs.teamName || ''),
        reason: 'TEAM_IDENTITY_UNRESOLVED',
      })
      blocked = true
      outConstructors.push(cs)
      continue
    }

    teamsToRebuild.push({
      teamId,
      currentName: String(cs.teamName || ''),
      currentCode: String(cs.teamCode || ''),
      resolvedName: team.name,
      resolvedCode: team.code,
      points: cs.points || 0,
      wins: cs.wins || 0,
      podiums: cs.podiums || 0,
      problems,
    })
    outConstructors.push({
      teamId,
      teamName: team.name,
      teamCode: team.code,
      points: cs.points || 0,
      wins: cs.wins || 0,
      podiums: cs.podiums || 0,
    })
  }

  // Ordenação pela regra existente de standings (sem desempate novo)
  const byRule = (a: { points: number; wins: number; podiums: number }, b: typeof a) =>
    b.points - a.points || b.wins - a.wins || b.podiums - a.podiums
  outDrivers.sort(byRule)
  outConstructors.sort(byRule)

  return {
    year: input.year,
    driversToRebuild,
    teamsToRebuild,
    unresolved,
    driversStandings: outDrivers,
    constructorsStandings: outConstructors,
    blocked,
  }
}

// ---------------------------------------------------------------------------
// GUARDA DE ORIGEM (usada também por season2027PropagateService antes de persistir)
// ---------------------------------------------------------------------------

export function assertCanonicalStandingsIdentity(
  drivers: DriverStanding[],
  constructors: ConstructorStanding[],
): void {
  const problems: string[] = []
  for (const ds of drivers || []) {
    const name = String(ds.driverName || '').trim()
    if (!name || name === ds.driverId || IDENTITY_ID_LIKE_RE.test(name))
      problems.push(`piloto ${ds.driverId}: driverName inválido ("${name}")`)
    const tname = String(ds.teamName || '').trim()
    if (!tname || tname === ds.teamId || IDENTITY_ID_LIKE_RE.test(tname))
      problems.push(`piloto ${ds.driverId}: teamName inválido ("${tname}")`)
    if (!String(ds.driverId || '').trim()) problems.push('piloto sem driverId')
  }
  for (const cs of constructors || []) {
    const tname = String(cs.teamName || '').trim()
    if (!tname || tname === cs.teamId || IDENTITY_ID_LIKE_RE.test(tname))
      problems.push(`construtor ${cs.teamId}: teamName inválido ("${tname}")`)
    if (isDerivedTeamCode(tname, cs.teamCode))
      problems.push(`construtor ${cs.teamId}: teamCode derivado de ID ("${cs.teamCode}")`)
    if (!String(cs.teamId || '').trim()) problems.push('construtor sem teamId')
  }
  if (problems.length > 0)
    throw new Error(`CANONICAL_IDENTITY_RESOLUTION_FAILED: ${problems.join('; ')}`)
}

// ---------------------------------------------------------------------------
// Camada de acesso a dados (carregamento das fontes canônicas)
// ---------------------------------------------------------------------------

async function loadIdentitySources(career: CareerRecord): Promise<IdentitySources> {
  const pb = (await import('@/lib/pocketbase/client')).default
  const year = career.current_year

  const [driverRows, teamRows, contractRows] = await Promise.all([
    pb.collection('drivers').getFullList<{ driver_id: string; display_name: string }>({}),
    pb.collection('teams').getFullList<{ team_id: string; display_name: string; code: string }>({}),
    pb.collection('driver_contracts').getFullList<{
      driver_id?: string
      driverId?: string
      team_id?: string
      teamId?: string
      role?: string
      contract_status?: string
      start_season?: number
      end_season?: number
    }>({ filter: `career_id = "${career.id}" && contract_status = "ACTIVE"` }),
  ])

  const driverNames: Record<string, string> = {}
  for (const r of driverRows) {
    const n = String(r.display_name || '').trim()
    if (r.driver_id && n && !IDENTITY_ID_LIKE_RE.test(n)) driverNames[r.driver_id] = n
  }
  for (const d of catalogDrivers) {
    if (d.id && d.nome && !driverNames[d.id]) driverNames[d.id] = d.nome
  }

  const teams: Record<string, CanonicalTeamIdentity> = {}
  for (const r of teamRows) {
    const n = String(r.display_name || '').trim()
    if (r.team_id && n && !IDENTITY_ID_LIKE_RE.test(n))
      teams[r.team_id] = {
        teamId: r.team_id,
        name: n,
        code: String(r.code || '').trim(),
        source: 'collection',
      }
  }
  for (const t of catalogTeams) {
    if (t.id && !teams[t.id])
      teams[t.id] = { teamId: t.id, name: t.nome, code: t.codigo || '', source: 'catalog' }
  }
  for (const f of career.teams_config_frozen || []) {
    if (f.teamId && !teams[f.teamId] && !isMissingOrIdLikeIdentityName(f.teamName))
      teams[f.teamId] = {
        teamId: f.teamId,
        name: f.teamName.trim(),
        code: isDerivedTeamCode(f.teamName, f.teamCode) ? '' : f.teamCode.trim(),
        source: 'frozen',
      }
  }

  const contracts: IdentityContractInput[] = contractRows.map((c) => ({
    driverId: String(c.driverId || c.driver_id || ''),
    teamId: String(c.teamId || c.team_id || ''),
    role: String(c.role || ''),
    status: String(c.contract_status || 'ACTIVE'),
    startSeason: Number(c.start_season || 0),
    endSeason: Number(c.end_season || 0),
  }))

  return { year, driverNames, teams, contracts }
}

// ---------------------------------------------------------------------------
// Preview / Apply (recibo SEASON_2027_STANDINGS_IDENTITY_REPAIR_V2_{careerId})
// ---------------------------------------------------------------------------

export const IDENTITY_REPAIR_RECEIPT_PREFIX = 'SEASON_2027_STANDINGS_IDENTITY_REPAIR_V2_'

export interface StandingsIdentityRepairPreview extends IdentityRepairPlan {
  seasonId?: string
  alreadyApplied: boolean
  receiptKey: string
}

async function findSeason(career: CareerRecord): Promise<{
  id: string
  drivers_standings: DriverStanding[]
  constructors_standings: ConstructorStanding[]
} | null> {
  const pb = (await import('@/lib/pocketbase/client')).default
  try {
    return await pb
      .collection('seasons')
      .getFirstListItem(`career_id = "${career.id}" && year = ${career.current_year}`)
  } catch {
    return null
  }
}

export async function buildStandingsIdentityRepairPreview(
  career: CareerRecord,
): Promise<StandingsIdentityRepairPreview> {
  const receiptKey = `${IDENTITY_REPAIR_RECEIPT_PREFIX}${career.id}`
  const pb = (await import('@/lib/pocketbase/client')).default
  let alreadyApplied = false
  try {
    const found = await pb.collection('career_receipts').getFullList({
      filter: `career_id = "${career.id}" && idempotency_key = "${receiptKey}"`,
      limit: 1,
    })
    alreadyApplied = found.length > 0
  } catch {
    alreadyApplied = false
  }

  const season = await findSeason(career)
  if (!season)
    return {
      year: career.current_year,
      driversToRebuild: [],
      teamsToRebuild: [],
      unresolved: [],
      driversStandings: [],
      constructorsStandings: [],
      blocked: false,
      alreadyApplied,
      receiptKey,
    }

  const sources = await loadIdentitySources(career)
  const plan = buildIdentityRepairPlan({
    year: career.current_year,
    driversStandings: season.drivers_standings || [],
    constructorsStandings: season.constructors_standings || [],
    sources,
  })
  return { ...plan, seasonId: season.id, alreadyApplied, receiptKey }
}

export interface StandingsIdentityRepairResult {
  alreadyApplied: boolean
  receiptId: string
  receiptKey: string
  driversRebuilt: number
  teamsRebuilt: number
  identities: Array<{ id: string; from: string; to: string; pointsPreserved: number }>
  unresolved: UnresolvedIdentity[]
  validationReread: 'SKIPPED' | 'OK'
}

function invalidateSeasonCaches(): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(
    new CustomEvent('apex:propagation-cache-invalidate', {
      detail: { scopes: ['season', 'standings'], at: Date.now() },
    }),
  )
}

export async function applyStandingsIdentityRepair(
  career: CareerRecord,
): Promise<StandingsIdentityRepairResult> {
  const pb = (await import('@/lib/pocketbase/client')).default
  const receiptKey = `${IDENTITY_REPAIR_RECEIPT_PREFIX}${career.id}`

  const existing = await pb.collection('career_receipts').getFullList({
    filter: `career_id = "${career.id}" && idempotency_key = "${receiptKey}"`,
    limit: 1,
  })
  if (existing.length > 0)
    return {
      alreadyApplied: true,
      receiptId: existing[0].id,
      receiptKey,
      driversRebuilt: 0,
      teamsRebuilt: 0,
      identities: [],
      unresolved: [],
      validationReread: 'SKIPPED',
    }

  const preview = await buildStandingsIdentityRepairPreview(career)
  const blockingUnresolved = preview.unresolved.filter((u) => !u.reason.startsWith('DISCARDED_'))
  if (preview.blocked || blockingUnresolved.length > 0)
    throw new Error(
      `UNRESOLVED_IDENTITY: ${blockingUnresolved
        .map((u) => `${u.kind}:${u.id} (${u.reason})`)
        .join('; ')} — aplicação bloqueada; corrija as fontes canônicas antes de reaplicar.`,
    )
  if (!preview.seasonId) throw new Error('Temporada corrente não encontrada nesta carreira.')

  const userId = pb.authStore.record?.id || career.user_id
  const identities: StandingsIdentityRepairResult['identities'] = []
  for (const d of preview.driversToRebuild)
    identities.push({
      id: d.driverId,
      from: d.currentName || '(vazio)',
      to: `${d.resolvedName} · ${d.resolvedTeamName}`,
      pointsPreserved: d.points,
    })
  for (const t of preview.teamsToRebuild)
    identities.push({
      id: t.teamId,
      from: `${t.currentName}/${t.currentCode}`,
      to: `${t.resolvedName}/${t.resolvedCode}`,
      pointsPreserved: t.points,
    })

  let receiptId = ''
  if (preview.driversToRebuild.length === 0 && preview.teamsToRebuild.length === 0) {
    // Nada a reconstruir — recibo marca a execução (rerun idempotente)
    const rec = await pb.collection('career_receipts').create({
      career_id: career.id,
      user_id: userId,
      action_type: 'SEASON_2027_STANDINGS_IDENTITY_REPAIR_V2',
      idempotency_key: receiptKey,
      payload: {
        seasonId: preview.seasonId,
        year: career.current_year,
        driversRebuilt: 0,
        teamsRebuilt: 0,
        identities: [],
        timestamp: new Date().toISOString(),
      },
      status: 'EXECUTED',
    })
    receiptId = rec.id
    return {
      alreadyApplied: false,
      receiptId,
      receiptKey,
      driversRebuilt: 0,
      teamsRebuilt: 0,
      identities: [],
      unresolved: [],
      validationReread: 'SKIPPED',
    }
  }

  await pb.collection('seasons').update(preview.seasonId, {
    drivers_standings: preview.driversStandings,
    constructors_standings: preview.constructorsStandings,
  })

  // RELER do banco e validar — nenhuma linha malformada pode sobrar
  const reread = await findSeason(career)
  if (!reread) throw new Error('Falha ao reler a temporada após o repair.')
  const sources = await loadIdentitySources(career)
  const check = buildIdentityRepairPlan({
    year: career.current_year,
    driversStandings: reread.drivers_standings || [],
    constructorsStandings: reread.constructors_standings || [],
    sources,
  })
  if (check.driversToRebuild.length > 0 || check.teamsToRebuild.length > 0)
    throw new Error(
      'IDENTITY_REPAIR_VALIDATION_FAILED: standings relidos ainda contêm linhas malformadas.',
    )
  assertCanonicalStandingsIdentity(check.driversStandings, check.constructorsStandings)

  const rec = await pb.collection('career_receipts').create({
    career_id: career.id,
    user_id: userId,
    action_type: 'SEASON_2027_STANDINGS_IDENTITY_REPAIR_V2',
    idempotency_key: receiptKey,
    payload: {
      seasonId: preview.seasonId,
      year: career.current_year,
      driversRebuilt: preview.driversToRebuild.length,
      teamsRebuilt: preview.teamsToRebuild.length,
      identities,
      timestamp: new Date().toISOString(),
    },
    status: 'EXECUTED',
  })
  receiptId = rec.id

  invalidateSeasonCaches()
  return {
    alreadyApplied: false,
    receiptId,
    receiptKey,
    driversRebuilt: preview.driversToRebuild.length,
    teamsRebuilt: preview.teamsToRebuild.length,
    identities,
    unresolved: [],
    validationReread: 'OK',
  }
}
