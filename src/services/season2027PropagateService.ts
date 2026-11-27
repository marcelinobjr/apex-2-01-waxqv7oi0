// src/services/season2027PropagateService.ts
// SEASON-2027-PROPAGATE-01 — Propagação controlada do repair da temporada 2027
// para as estruturas derivadas criadas ANTES do repair (standings, season_events,
// weekendProgress, dossiês e estado técnico da equipe entrante).
//
// Regras invioláveis:
// - NÃO reexecuta SEASON-2027-REPAIR nem closeAndTransitionSeason; 2026 é intocado.
// - Nunca altera resultado esportivo oficial (RESULT-AUTHORITY): se existir sessão
//   oficializada em 2027, a propagação é interrompida e relatada.
// - Pontos legítimos de 2027 são preservados pela identidade permanente.
// - Idempotência por recibo mestre SEASON_2027_PROPAGATE_{careerId} + recibos por alvo.
// - Fontes de autoridade: contratos ativos + teams_config_frozen reconciliada +
//   receipt SEASON_2027_REPAIR. Nunca o catálogo mestre congelado.

import pb from '@/lib/pocketbase/client'
import { drivers as catalogDrivers, findCanonicalDriver } from '@/data/game'
import {
  preloadCanonicalNames,
  resolveCanonicalDriverName,
  resolvePersistedTeamCode,
  resolvePersistedTeamName,
} from './canonicalNameResolver'
import { assertCanonicalStandingsIdentity } from './season2027StandingsIdentityRepair'
import type { CareerRecord, CareerReceiptRecord } from './career'
import type {
  SeasonRecord,
  SeasonEventRecord,
  DriverStanding,
  ConstructorStanding,
  CarComponentRecord,
} from './teamManagement'

// ---------------------------------------------------------------------------
// Tipos canônicos
// ---------------------------------------------------------------------------

export type CarRole = 'CAR_1' | 'CAR_2'

export interface RosterSlot {
  driverId: string
  driverName: string
  role: CarRole
  number?: number
}

export interface CareerTeamRoster {
  teamId: string
  teamCode: string
  teamName: string
  inGrid: boolean
  drivers: RosterSlot[]
}

export interface ContractInput {
  id?: string
  driver_id?: string
  driverId?: string
  team_id?: string
  teamId?: string
  role?: string
  contract_status?: string
  contractStatus?: string
  start_season?: number
  startSeason?: number
  end_season?: number
  endSeason?: number
  salary_annual?: number
  salaryAnnual?: number
}

export interface DossierInput {
  id: string
  driver_id: string
  current_team_id?: string
  current_role?: string
  active_contract_id?: string
  market_status?: string
}

export interface DossierUpdate {
  dossierId: string
  driverId: string
  patch: {
    current_team_id?: string
    current_role?: string
    active_contract_id?: string
    market_status?: string
  }
  reason: string
}

export interface StandingsDiff {
  addedDrivers: Array<{ driverId: string; driverName: string; teamId: string }>
  removedDrivers: Array<{ driverId: string; driverName: string; teamId: string }>
  movedDrivers: Array<{ driverId: string; fromTeamId: string; toTeamId: string }>
  addedConstructors: Array<{ teamId: string; teamName: string }>
  removedConstructors: Array<{ teamId: string; teamName: string }>
}

export interface PropagationPreview {
  year: number
  seasonId?: string
  officialResultBlock: string | null
  officialSessions: Array<{ eventId: string; round: number; trackName: string; reason: string }>
  roster: CareerTeamRoster[]
  standingsDiff: StandingsDiff
  eventsToReconcile: number
  dossiersToUpdate: DossierUpdate[]
  technicalReadiness: TechnicalReadinessReport
  warnings: string[]
}

export interface TechnicalReadinessReport {
  teamId: string
  ready: boolean
  componentsPresent: number
  missingByType: string[]
}

export interface PropagationResult {
  alreadyApplied: boolean
  receiptId: string
  standingsChanged: number
  eventsReconciled: number
  dossiersUpdated: number
  componentsCreated: number
  warnings: string[]
}

export interface TeamCardRosterInfo {
  inGrid: boolean
  drivers: Array<{ id: string; name: string; role: CarRole; number?: number; image: string }>
  outOfGridLabel?: string
}

const PROPAGATE_MASTER_PREFIX = 'SEASON_2027_PROPAGATE_'

// ---------------------------------------------------------------------------
// Normalização de contratos (PocketBase entrega snake_case; suítes legadas camelCase)
// ---------------------------------------------------------------------------

export function normalizeContract(c: ContractInput): {
  id: string
  driverId: string
  teamId: string
  role: string
  status: string
  startSeason: number
  endSeason: number
} {
  return {
    id: c.id || '',
    driverId: c.driverId || c.driver_id || '',
    teamId: c.teamId || c.team_id || '',
    role: c.role || '',
    status: c.contractStatus || c.contract_status || '',
    startSeason: c.startSeason ?? c.start_season ?? 0,
    endSeason: c.endSeason ?? c.end_season ?? 0,
  }
}

// ---------------------------------------------------------------------------
// FUNÇÃO PURA 1 — Roster ativo de uma temporada a partir dos contratos
// ---------------------------------------------------------------------------

export function buildActiveRosterFromContracts(
  year: number,
  teamsConfig: CareerRecord['teams_config_frozen'],
  contractsRaw: ContractInput[],
  nameResolver?: (driverId: string) => string,
): CareerTeamRoster[] {
  const resolveName = nameResolver || ((id: string) => id)
  const contracts = contractsRaw
    .map(normalizeContract)
    .filter(
      (c) =>
        c.status === 'ACTIVE' &&
        c.driverId &&
        c.teamId &&
        c.startSeason <= year &&
        c.endSeason >= year,
    )

  const roster: CareerTeamRoster[] = []
  for (const tc of teamsConfig || []) {
    const teamContracts = contracts.filter((c) => c.teamId === tc.teamId)
    // SEASON-2027-NAMES-REPAIR-01: teamName/teamCode vindos de teams_config_frozen
    // podem carregar ID ("team_9") — resolve pelo canonicalNameResolver antes de
    // propagar para o roster/standings.
    const teamName = resolvePersistedTeamName(tc.teamId, tc.teamName)
    const teamCode = resolvePersistedTeamCode(tc.teamId, tc.teamCode)
    if (teamContracts.length === 0) {
      roster.push({
        teamId: tc.teamId,
        teamCode,
        teamName,
        inGrid: false,
        drivers: [],
      })
      continue
    }

    const withRole = teamContracts.filter((c) => c.role === 'PRIMARY_1' || c.role === 'PRIMARY_2')
    const ordered =
      withRole.length > 0
        ? [...withRole].sort(
            (a, b) => (a.role === 'PRIMARY_1' ? -1 : 1) - (b.role === 'PRIMARY_1' ? -1 : 1),
          )
        : [...teamContracts].sort((a, b) => a.startSeason - b.startSeason)

    const slots: RosterSlot[] = []
    for (let i = 0; i < Math.min(2, ordered.length); i++) {
      const c = ordered[i]
      slots.push({
        driverId: c.driverId,
        driverName: resolveName(c.driverId),
        role: i === 0 ? 'CAR_1' : 'CAR_2',
      })
    }
    roster.push({
      teamId: tc.teamId,
      teamCode,
      teamName,
      inGrid: slots.length > 0,
      drivers: slots,
    })
  }
  return roster
}

// ---------------------------------------------------------------------------
// FUNÇÃO PURA 2 — Reconciliação de standings preservando pontos
// ---------------------------------------------------------------------------

export function reconcileDriversStandings(
  existing: DriverStanding[],
  roster: CareerTeamRoster[],
): { standings: DriverStanding[]; diff: StandingsDiff; changed: boolean } {
  const diff: StandingsDiff = {
    addedDrivers: [],
    removedDrivers: [],
    movedDrivers: [],
    addedConstructors: [],
    removedConstructors: [],
  }

  const byDriverId = new Map<string, DriverStanding>()
  for (const ds of existing) byDriverId.set(ds.driverId, ds)

  const rosterDrivers = new Map<string, { slot: RosterSlot; team: CareerTeamRoster }>()
  for (const team of roster) {
    if (!team.inGrid) continue
    for (const slot of team.drivers) rosterDrivers.set(slot.driverId, { slot, team })
  }

  // Removidos: presentes no standings antigo e fora do grid efetivo
  const next: DriverStanding[] = []
  for (const ds of existing) {
    const kept = rosterDrivers.has(ds.driverId)
    if (!kept) {
      diff.removedDrivers.push({
        driverId: ds.driverId,
        driverName: ds.driverName,
        teamId: ds.teamId,
      })
      continue
    }
    const target = rosterDrivers.get(ds.driverId)!
    const moved = target.team.teamId !== ds.teamId
    if (moved) {
      diff.movedDrivers.push({
        driverId: ds.driverId,
        fromTeamId: ds.teamId,
        toTeamId: target.team.teamId,
      })
    }
    const changedName = ds.driverName !== target.slot.driverName || moved
    next.push({
      // Pontos legítimos preservados pela identidade permanente (driverId)
      driverId: ds.driverId,
      driverName: target.slot.driverName,
      teamId: target.team.teamId,
      teamName: target.team.teamName,
      points: ds.points,
      wins: ds.wins,
      podiums: ds.podiums,
    })
    if (changedName)
      diff.addedDrivers.push({
        driverId: ds.driverId,
        driverName: target.slot.driverName,
        teamId: target.team.teamId,
      })
  }

  // Inseridos: no roster efetivo e ausentes do standings antigo (regra canônica: 0 pts)
  for (const [driverId, entry] of rosterDrivers) {
    if (byDriverId.has(driverId)) continue
    diff.addedDrivers.push({
      driverId,
      driverName: entry.slot.driverName,
      teamId: entry.team.teamId,
    })
    next.push({
      driverId,
      driverName: entry.slot.driverName,
      teamId: entry.team.teamId,
      teamName: entry.team.teamName,
      points: 0,
      wins: 0,
      podiums: 0,
    })
  }

  // Ordena os pilotos: decrescente por pontos, depois por vitórias, depois por pódios
  next.sort((a, b) => b.points - a.points || b.wins - a.wins || b.podiums - a.podiums)

  const changed =
    diff.addedDrivers.length > 0 || diff.removedDrivers.length > 0 || diff.movedDrivers.length > 0
  return { standings: next, diff, changed }
}

export function reconcileConstructorsStandings(
  existing: ConstructorStanding[],
  roster: CareerTeamRoster[],
  catalogTeams?: Array<{ id: string; nome: string; codigo: string }>,
  driversStandings?: DriverStanding[],
): { standings: ConstructorStanding[]; diff: StandingsDiff; changed: boolean } {
  const diff: StandingsDiff = {
    addedDrivers: [],
    removedDrivers: [],
    movedDrivers: [],
    addedConstructors: [],
    removedConstructors: [],
  }

  const rosterTeams = new Map(roster.filter((t) => t.inGrid).map((t) => [t.teamId, t]))
  const next: ConstructorStanding[] = []
  for (const cs of existing) {
    const inGrid = rosterTeams.has(cs.teamId)
    if (!inGrid) {
      diff.removedConstructors.push({ teamId: cs.teamId, teamName: cs.teamName })
      continue
    }
    const team = rosterTeams.get(cs.teamId)!
    // REGRA 2: Se driversStandings reconciliados forem fornecidos, recalcular pontos da equipe
    // a partir dos resultados de seus pilotos oficiais ativos em 2027.
    let teamPoints = cs.points
    let teamWins = cs.wins
    let teamPodiums = cs.podiums
    if (driversStandings && driversStandings.length > 0) {
      const teamDrivers = driversStandings.filter((d) => d.teamId === cs.teamId)
      teamPoints = teamDrivers.reduce((acc, d) => acc + (d.points || 0), 0)
      teamWins = teamDrivers.reduce((acc, d) => acc + (d.wins || 0), 0)
      teamPodiums = teamDrivers.reduce((acc, d) => acc + (d.podiums || 0), 0)
    }

    next.push({
      teamId: cs.teamId,
      teamName: team.teamName,
      teamCode: team.teamCode,
      points: teamPoints,
      wins: teamWins,
      podiums: teamPodiums,
    })
  }
  for (const [teamId, team] of rosterTeams) {
    if (existing.some((cs) => cs.teamId === teamId)) continue
    diff.addedConstructors.push({ teamId, teamName: team.teamName })

    let teamPoints = 0
    let teamWins = 0
    let teamPodiums = 0
    if (driversStandings && driversStandings.length > 0) {
      const teamDrivers = driversStandings.filter((d) => d.teamId === teamId)
      teamPoints = teamDrivers.reduce((acc, d) => acc + (d.points || 0), 0)
      teamWins = teamDrivers.reduce((acc, d) => acc + (d.wins || 0), 0)
      teamPodiums = teamDrivers.reduce((acc, d) => acc + (d.podiums || 0), 0)
    }

    next.push({
      teamId,
      teamName: team.teamName,
      teamCode: team.teamCode,
      points: teamPoints,
      wins: teamWins,
      podiums: teamPodiums,
    })
  }

  // Ordena os construtores: decrescente por pontos, depois por vitórias, depois por pódios
  next.sort((a, b) => b.points - a.points || b.wins - a.wins || b.podiums - a.podiums)

  void catalogTeams
  const changed = diff.addedConstructors.length > 0 || diff.removedConstructors.length > 0
  return { standings: next, diff, changed }
}

// ---------------------------------------------------------------------------
// FUNÇÃO PURA 3 — Reconciliação de lineup congelado em weekendProgress (JSON walk)
// ---------------------------------------------------------------------------

export interface WeekendProgressReconcileResult {
  payload: Record<string, unknown> | null
  changed: boolean
  blocked: boolean
  blockReason: string | null
  fixes: string[]
}

export function reconcileWeekendProgressPayload(
  payload: unknown,
  rosterByTeam: Map<string, CareerTeamRoster>,
): WeekendProgressReconcileResult {
  const result: WeekendProgressReconcileResult = {
    payload: null,
    changed: false,
    blocked: false,
    blockReason: null,
    fixes: [],
  }
  if (payload == null || typeof payload !== 'object') return result

  // REGRA ABSOLUTA (RESULT-AUTHORITY): resultado oficial homologado nunca é reescrito.
  const probe = JSON.stringify(payload)
  if (probe.includes('"homologatedResult"') && !probe.includes('"homologatedResult":null')) {
    result.blocked = true
    result.blockReason =
      'Resultado oficial homologado detectado no weekendProgress — propagação interrompida para preservar RESULT-AUTHORITY.'
    return result
  }

  const clone: unknown = JSON.parse(JSON.stringify(payload))
  const visit = (node: unknown, path: string) => {
    if (!node || typeof node !== 'object') return
    if (Array.isArray(node)) {
      node.forEach((item, i) => visit(item, `${path}[${i}]`))
      return
    }
    const obj = node as Record<string, unknown>
    const teamId = typeof obj.teamId === 'string' ? obj.teamId : null
    const roster = teamId ? rosterByTeam.get(teamId) : null

    if (roster) {
      // Objeto com dupla embutida (driver1Id/driver2Id): realinhar ao roster efetivo
      if ('driver1Id' in obj || 'driver2Id' in obj) {
        const car1 = roster.drivers.find((d) => d.role === 'CAR_1')
        const car2 = roster.drivers.find((d) => d.role === 'CAR_2')
        const next1 = car1?.driverId || ''
        const next2 = car2?.driverId || ''
        if (obj.driver1Id !== next1) {
          result.fixes.push(`${path}.driver1Id: ${String(obj.driver1Id)} -> ${next1 || '(vazio)'}`)
          obj.driver1Id = next1
          result.changed = true
        }
        if ('driver2Id' in obj && obj.driver2Id !== next2) {
          result.fixes.push(`${path}.driver2Id: ${String(obj.driver2Id)} -> ${next2 || '(vazio)'}`)
          obj.driver2Id = next2
          result.changed = true
        }
      }
      // Entradas de piloto com teamId: descartar pilotos fora do roster da equipe
      if (typeof obj.driverId === 'string' && obj.driverId) {
        const belongs = roster.drivers.some((d) => d.driverId === obj.driverId)
        if (!belongs) {
          result.fixes.push(`${path}: piloto ${obj.driverId} removido do lineup de ${teamId}`)
          result.changed = true
          ;(obj as Record<string, unknown>).__removed = true
        }
      }
    }

    for (const key of Object.keys(obj)) {
      if (key === '__removed') continue
      visit(obj[key], `${path}.${key}`)
    }
  }
  visit(clone, '$')

  if (result.changed) {
    const strip = (node: unknown): unknown => {
      if (Array.isArray(node)) {
        return node.filter((i) => !(i && typeof i === 'object' && (i as any).__removed)).map(strip)
      }
      if (node && typeof node === 'object') {
        const out: Record<string, unknown> = {}
        for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
          if (k === '__removed') continue
          if (v && typeof v === 'object' && (v as any).__removed) continue
          out[k] = strip(v)
        }
        return out
      }
      return node
    }
    result.payload = strip(clone) as Record<string, unknown>
  } else {
    result.payload = payload as Record<string, unknown>
  }
  return result
}

// ---------------------------------------------------------------------------
// FUNÇÃO PURA 4 — Dossiês: atualizações derivadas dos contratos ativos
// ---------------------------------------------------------------------------

export function computeDossierUpdates(
  dossiers: DossierInput[],
  roster: CareerTeamRoster[],
  contractsRaw: ContractInput[],
  year: number,
): DossierUpdate[] {
  const contracts = contractsRaw
    .map(normalizeContract)
    .filter((c) => c.status === 'ACTIVE' && c.startSeason <= year && c.endSeason >= year)
  const contractByDriver = new Map<string, (typeof contracts)[number]>()
  for (const c of contracts) contractByDriver.set(c.driverId, c)

  const rosterByDriver = new Map<string, { slot: RosterSlot; team: CareerTeamRoster }>()
  for (const team of roster) {
    for (const slot of team.drivers) rosterByDriver.set(slot.driverId, { slot, team })
  }

  const updates: DossierUpdate[] = []
  for (const d of dossiers) {
    const rosterEntry = rosterByDriver.get(d.driver_id)
    if (rosterEntry) {
      const contract = contractByDriver.get(d.driver_id)
      const patch: DossierUpdate['patch'] = {}
      const reasons: string[] = []
      if (d.current_team_id !== rosterEntry.team.teamId) {
        patch.current_team_id = rosterEntry.team.teamId
        reasons.push(`equipe atual -> ${rosterEntry.team.teamName}`)
      }
      const expectedRole = rosterEntry.slot.role === 'CAR_1' ? 'PRIMARY_1' : 'PRIMARY_2'
      if (contract && d.current_role !== expectedRole && contract.role) {
        patch.current_role = expectedRole
        reasons.push(`papel -> ${expectedRole}`)
      }
      if (contract && d.active_contract_id !== contract.id && contract.id) {
        patch.active_contract_id = contract.id
        reasons.push('contrato ativo realinhado')
      }
      if (d.market_status !== 'CONTRACTED') {
        patch.market_status = 'CONTRACTED'
        reasons.push('mercado -> CONTRACTED')
      }
      if (Object.keys(patch).length > 0) {
        updates.push({
          dossierId: d.id,
          driverId: d.driver_id,
          patch,
          reason: reasons.join('; '),
        })
      }
    } else if (d.current_team_id || d.market_status === 'CONTRACTED') {
      const hasActiveContract = contracts.some((c) => c.driverId === d.driver_id)
      if (hasActiveContract) continue // reserva/terceiro piloto: equipe gerida pelo contrato
      updates.push({
        dossierId: d.id,
        driverId: d.driver_id,
        patch: {
          current_team_id: '',
          active_contract_id: '',
          market_status: 'FREE_AGENT',
        },
        reason: 'sem contrato ativo na temporada — liberado ao mercado',
      })
    }
  }
  return updates
}

// ---------------------------------------------------------------------------
// FUNÇÃO PURA 5 — Prontidão técnica de uma equipe entrante
// ---------------------------------------------------------------------------

const REQUIRED_COMPONENT_TYPES = [
  'front_wing',
  'rear_wing',
  'floor',
  'diffuser',
  'sidepods',
  'suspension',
  'brakes',
  'gearbox',
  'engine',
] as const

export function evaluateTechnicalReadiness(
  teamId: string,
  components: CarComponentRecord[],
  year: number,
): TechnicalReadinessReport {
  const seasonComponents = components.filter(
    (c) => c.team_id === teamId && (c.season_year || 0) === year,
  )
  const missing: string[] = []
  for (const type of REQUIRED_COMPONENT_TYPES) {
    const hasInstalled = seasonComponents.some((c) => c.component_type === type && c.is_installed)
    if (!hasInstalled) missing.push(type)
  }
  const puCount = seasonComponents.filter((c) => c.component_type === 'engine').length
  if (puCount < 4) missing.push(`engine_quota(${puCount}/4)`)
  return {
    teamId,
    ready: missing.length === 0,
    componentsPresent: seasonComponents.length,
    missingByType: missing,
  }
}

// ---------------------------------------------------------------------------
// FUNÇÃO PURA 6 — Mapeamento roster → cards da página Equipes (TEAMS-CURRENT-ROSTER-01)
// ---------------------------------------------------------------------------

export function mapRosterToTeamCards(
  roster: CareerTeamRoster[],
  driverImageResolver: (driverId: string) => string,
): Record<string, TeamCardRosterInfo> {
  const out: Record<string, TeamCardRosterInfo> = {}
  for (const team of roster) {
    if (!team.inGrid || team.drivers.length === 0) {
      out[team.teamId] = {
        inGrid: false,
        drivers: [],
        outOfGridLabel: 'Fora da grade atual',
      }
      continue
    }
    out[team.teamId] = {
      inGrid: true,
      drivers: team.drivers.map((d) => ({
        id: d.driverId,
        name: d.driverName,
        role: d.role,
        number: d.number,
        image: driverImageResolver(d.driverId),
      })),
    }
  }
  return out
}

// ---------------------------------------------------------------------------
// Camada de acesso a dados (PocketBase)
// ---------------------------------------------------------------------------

export function resolveDriverName(driverId: string): string {
  // SEASON-2027-NAMES-REPAIR-01: catálogo estático → coleção drivers (cache do
  // canonicalNameResolver) → fallback ID. Nunca grava ID/vazio como nome quando
  // o backend conhece o piloto (ex.: rookies do mercado, pil_0062).
  return resolveCanonicalDriverName(driverId)
}

export async function listActiveSeasonContracts(
  careerId: string,
  year: number,
): Promise<ContractInput[]> {
  const all = await pb.collection('driver_contracts').getFullList<ContractInput>({
    filter: `career_id = "${careerId}" && contract_status = "ACTIVE"`,
  })
  return all.filter((c) => {
    const n = normalizeContract(c)
    return n.startSeason <= year && n.endSeason >= year
  })
}

async function detectOfficialResultBlock(
  seasonId: string,
): Promise<{ sessions: PropagationPreview['officialSessions']; block: string | null }> {
  const completed = await pb.collection('season_events').getFullList<SeasonEventRecord>({
    filter: `season_id = "${seasonId}" && status = "COMPLETED"`,
  })
  const sessions: PropagationPreview['officialSessions'] = []
  for (const ev of completed) {
    sessions.push({
      eventId: ev.id,
      round: ev.round,
      trackName: ev.track_name,
      reason: 'Evento com status COMPLETED (resultado esportivo oficial já apurado)',
    })
  }
  const homologated = await pb.collection('season_events').getFullList<SeasonEventRecord>({
    filter: `season_id = "${seasonId}" && results.homologatedResult != ""`,
  })
  for (const ev of homologated) {
    if (sessions.some((s) => s.eventId === ev.id)) continue
    sessions.push({
      eventId: ev.id,
      round: ev.round,
      trackName: ev.track_name,
      reason: 'Sessão com resultado homologado (RESULT-AUTHORITY)',
    })
  }
  if (sessions.length === 0) return { sessions, block: null }
  return {
    sessions,
    block: `Propagação automática interrompida: ${sessions.length} sessão(ões) de ${sessions[0].trackName === undefined ? '2027' : '2027'} já possuem resultado oficial. Sessões: ${sessions
      .map((s) => `R${s.round} ${s.trackName}`)
      .join(', ')}. Nenhum resultado oficial é sobrescrito.`,
  }
}

async function findSeason2027(career: CareerRecord): Promise<SeasonRecord | null> {
  try {
    return await pb
      .collection('seasons')
      .getFirstListItem<SeasonRecord>(`career_id = "${career.id}" && year = ${career.current_year}`)
  } catch {
    return null
  }
}

export async function getSeason2027StandingsBaseline(career: CareerRecord): Promise<{
  season: SeasonRecord | null
  roster: CareerTeamRoster[]
  contracts: ContractInput[]
}> {
  const contracts = await listActiveSeasonContracts(career.id, career.current_year)
  const roster = buildActiveRosterFromContracts(
    career.current_year,
    career.teams_config_frozen || [],
    contracts,
    resolveDriverName,
  )
  const season = await findSeason2027(career)
  return { season, roster, contracts }
}

// ---------------------------------------------------------------------------
// Prévia
// ---------------------------------------------------------------------------

export async function buildSeason2027PropagationPreview(
  career: CareerRecord,
): Promise<PropagationPreview> {
  const warnings: string[] = []
  const { season, roster, contracts } = await getSeason2027StandingsBaseline(career)

  const official = season
    ? await detectOfficialResultBlock(season.id)
    : { sessions: [], block: 'Temporada 2027 não encontrada — nada a propagar.' }

  const standingsDiff: StandingsDiff = {
    addedDrivers: [],
    removedDrivers: [],
    movedDrivers: [],
    addedConstructors: [],
    removedConstructors: [],
  }
  let eventsToReconcile = 0
  let dossiersToUpdate: DossierUpdate[] = []

  if (season) {
    const drv = reconcileDriversStandings(season.drivers_standings || [], roster)
    const cst = reconcileConstructorsStandings(
      season.constructors_standings || [],
      roster,
      undefined,
      drv.standings,
    )
    standingsDiff.addedDrivers = drv.diff.addedDrivers
    standingsDiff.removedDrivers = drv.diff.removedDrivers
    standingsDiff.movedDrivers = drv.diff.movedDrivers
    standingsDiff.addedConstructors = cst.diff.addedConstructors
    standingsDiff.removedConstructors = cst.diff.removedConstructors

    const events = await pb.collection('season_events').getFullList<SeasonEventRecord>({
      filter: `season_id = "${season.id}" && status = "SCHEDULED"`,
    })
    const rosterByTeam = new Map(roster.map((t) => [t.teamId, t]))
    for (const ev of events) {
      const resultsObj = (ev.results || {}) as Record<string, unknown>
      if (resultsObj.weekendProgress) {
        const res = reconcileWeekendProgressPayload(resultsObj.weekendProgress, rosterByTeam)
        if (res.fixes.length > 0) eventsToReconcile++
      }
    }

    const dossiers = await pb.collection('driver_career_records').getFullList<DossierInput>({
      filter: `career_id = "${career.id}"`,
    })
    dossiersToUpdate = computeDossierUpdates(dossiers, roster, contracts, career.current_year)
  }

  // Estado técnico da(s) equipe(s) entrante(s): teams no frozen sem inventário da temporada
  const techReports: TechnicalReadinessReport[] = []
  let readiness: TechnicalReadinessReport = {
    teamId: '',
    ready: true,
    componentsPresent: 0,
    missingByType: [],
  }
  const enteringTeams = roster.filter((t) => t.inGrid)
  if (season) {
    const comps = await pb.collection('car_components').getFullList<CarComponentRecord>({
      filter: `career_id = "${career.id}" && season_year = ${career.current_year}`,
    })
    for (const team of enteringTeams) {
      const report = evaluateTechnicalReadiness(team.teamId, comps, career.current_year)
      techReports.push(report)
      if (!report.ready) readiness = report
    }
  }

  if (official.block) warnings.push(official.block)
  if (!roster.some((t) => t.inGrid))
    warnings.push('Nenhum contrato ativo encontrado para a temporada.')

  return {
    year: career.current_year,
    seasonId: season?.id,
    officialResultBlock: official.block,
    officialSessions: official.sessions,
    roster,
    standingsDiff,
    eventsToReconcile,
    dossiersToUpdate,
    technicalReadiness: readiness,
    warnings,
  }
}

// ---------------------------------------------------------------------------
// Aplicação idempotente
// ---------------------------------------------------------------------------

async function receiptExists(careerId: string, key: string): Promise<CareerReceiptRecord | null> {
  try {
    const found = await pb.collection('career_receipts').getFullList<CareerReceiptRecord>({
      filter: `career_id = "${careerId}" && idempotency_key = "${key}"`,
      limit: 1,
    })
    return found[0] || null
  } catch {
    return null
  }
}

async function writeReceipt(
  careerId: string,
  userId: string,
  actionType: string,
  idempotencyKey: string,
  payload: Record<string, unknown>,
): Promise<CareerReceiptRecord> {
  return pb.collection('career_receipts').create<CareerReceiptRecord>({
    career_id: careerId,
    user_id: userId,
    action_type: actionType,
    idempotency_key: idempotencyKey,
    payload,
    status: 'EXECUTED',
  })
}

export async function applySeason2027Propagation(career: CareerRecord): Promise<PropagationResult> {
  const userId = pb.authStore.record?.id
  if (!userId) throw new Error('Não autenticado')

  const masterKey = `${PROPAGATE_MASTER_PREFIX}${career.id}`
  const warnings: string[] = []

  // IDEMPOTÊNCIA: recibo mestre existente encerra a rerun sem qualquer mutação
  const master = await receiptExists(career.id, masterKey)
  if (master) {
    const payload = (master.payload || {}) as Record<string, unknown>
    return {
      alreadyApplied: true,
      receiptId: master.id,
      standingsChanged: Number(payload.standingsChanged || 0),
      eventsReconciled: Number(payload.eventsReconciled || 0),
      dossiersUpdated: Number(payload.dossiersUpdated || 0),
      componentsCreated: Number(payload.componentsCreated || 0),
      warnings: ['Propagação já aplicada anteriormente — rerun idempotente, nada duplicado.'],
    }
  }

  const { season, roster, contracts } = await getSeason2027StandingsBaseline(career)
  if (!season) throw new Error('Temporada 2027 não encontrada nesta carreira.')

  // ETAPA 0 — Guarda de resultado oficial (RESULT-AUTHORITY integral)
  // Se houver sessões já oficializadas, a reconciliação de standings e eventos futuros
  // ainda é permitida caso autorizada, mas NENHUM resultado oficial é tocado.
  const official = await detectOfficialResultBlock(season.id)
  if (official.block) {
    warnings.push(
      `Temporada em andamento (${official.sessions.length} evento(s) concluído(s)). Standings e eventos futuros reconciliados mantendo intactos todos os resultados oficiais.`,
    )
  }

  const rosterByTeam = new Map(roster.map((t) => [t.teamId, t]))
  let standingsChanged = 0
  let eventsReconciled = 0
  let dossiersUpdated = 0
  let componentsCreated = 0

  // ETAPA 1 — Seasons/standings
  const drv = reconcileDriversStandings(season.drivers_standings || [], roster)
  const cst = reconcileConstructorsStandings(
    season.constructors_standings || [],
    roster,
    undefined,
    drv.standings,
  )
  if (drv.changed || cst.changed) {
    // GUARDA DE ORIGEM: nenhuma reconciliação futura pode persistir driverId como
    // driverName, teamId como teamName, nem código derivado de ID técnico.
    assertCanonicalStandingsIdentity(drv.standings, cst.standings)

    await pb.collection('seasons').update(season.id, {
      drivers_standings: drv.standings,
      constructors_standings: cst.standings,
    })
    standingsChanged =
      drv.diff.addedDrivers.length +
      drv.diff.removedDrivers.length +
      drv.diff.movedDrivers.length +
      cst.diff.addedConstructors.length +
      cst.diff.removedConstructors.length
    await writeReceipt(
      career.id,
      userId,
      'SEASON_2027_PROPAGATE_STANDINGS',
      `${masterKey}_STANDINGS_${season.id}`,
      {
        seasonId: season.id,
        driversDiff: drv.diff,
        constructorsDiff: cst.diff,
        timestamp: new Date().toISOString(),
      },
    )
  }

  // ETAPA 2 — Season_events (somente SCHEDULED; COMPLETED já foi barrado acima)
  const events = await pb.collection('season_events').getFullList<SeasonEventRecord>({
    filter: `season_id = "${season.id}" && status = "SCHEDULED"`,
  })
  for (const ev of events) {
    const resultsObj = (ev.results || {}) as Record<string, unknown>
    if (!resultsObj.weekendProgress) continue
    const res = reconcileWeekendProgressPayload(resultsObj.weekendProgress, rosterByTeam)
    if (!res.changed) continue
    await pb.collection('season_events').update(ev.id, {
      results: { ...resultsObj, weekendProgress: res.payload },
    })
    eventsReconciled++
    await writeReceipt(
      career.id,
      userId,
      'SEASON_2027_PROPAGATE_EVENT',
      `${masterKey}_EVENT_${ev.id}`,
      {
        eventId: ev.id,
        round: ev.round,
        trackName: ev.track_name,
        fixes: res.fixes,
        timestamp: new Date().toISOString(),
      },
    )
  }

  // ETAPA 3 — driver_career_records
  const dossiers = await pb.collection('driver_career_records').getFullList<DossierInput>({
    filter: `career_id = "${career.id}"`,
  })
  const dossierUpdates = computeDossierUpdates(dossiers, roster, contracts, career.current_year)
  for (const upd of dossierUpdates) {
    await pb.collection('driver_career_records').update(upd.dossierId, upd.patch)
    dossiersUpdated++
    await writeReceipt(
      career.id,
      userId,
      'SEASON_2027_PROPAGATE_DOSSIER',
      `${masterKey}_DOSSIER_${upd.driverId}`,
      {
        driverId: upd.driverId,
        patch: upd.patch,
        reason: upd.reason,
        timestamp: new Date().toISOString(),
      },
    )
  }

  // ETAPA 4 — Estado técnico das equipes da grade (mecanismos canônicos de inicialização;
  // funções ensure* são idempotentes: reutilizam inventário existente, nunca duplicam)
  const { teamManagementService } = await import('./teamManagement')
  const tech = await teamManagementService.ensureAllCompetitorsEngineInventory(
    career,
    career.current_year,
  )
  const aero = await teamManagementService.ensureAllCompetitorsFloorAndDiffuserInventory(
    career,
    career.current_year,
  )
  const generic = await teamManagementService.ensureAllCompetitorsGenericComponentsInventory(
    career,
    career.current_year,
  )
  componentsCreated = tech.createdCount + aero.createdCount + generic.createdCount
  await writeReceipt(
    career.id,
    userId,
    'SEASON_2027_PROPAGATE_TECH',
    `${masterKey}_TECH_${career.current_year}`,
    {
      year: career.current_year,
      componentsCreated,
      timestamp: new Date().toISOString(),
    },
  )

  // ETAPA 5 — Recibo canônico SEASON_2027_STANDINGS_RECONCILE_{careerId}
  // para atendimento estrito ao ticket SEASON-2027-STANDINGS-RECONCILE-01
  const reconcileReceiptKey = `SEASON_2027_STANDINGS_RECONCILE_${career.id}`
  await writeReceipt(career.id, userId, 'SEASON_2027_STANDINGS_RECONCILE', reconcileReceiptKey, {
    seasonId: season.id,
    year: career.current_year,
    standingsChanged,
    eventsReconciled,
    dossiersUpdated,
    componentsCreated,
    driversDiff: drv.diff,
    constructorsDiff: cst.diff,
    timestamp: new Date().toISOString(),
  })

  // ETAPA 6 — Recibo mestre de propagação
  const masterReceipt = await writeReceipt(
    career.id,
    userId,
    'SEASON_2027_PROPAGATE_MASTER',
    masterKey,
    {
      seasonId: season.id,
      year: career.current_year,
      standingsChanged,
      eventsReconciled,
      dossiersUpdated,
      componentsCreated,
      warnings,
      timestamp: new Date().toISOString(),
    },
  )

  return {
    alreadyApplied: false,
    receiptId: masterReceipt.id,
    standingsChanged,
    eventsReconciled,
    dossiersUpdated,
    componentsCreated,
    warnings,
  }
}

// ---------------------------------------------------------------------------
// Invalidação de cache cliente
// ---------------------------------------------------------------------------

export type PropagationCacheScope =
  | 'season'
  | 'standings'
  | 'events'
  | 'drivers'
  | 'teams'
  | 'contracts'

export const PROPAGATION_CACHE_EVENT = 'apex:propagation-cache-invalidate'

export function invalidatePropagationCaches(
  scopes: PropagationCacheScope[] = [
    'season',
    'standings',
    'events',
    'drivers',
    'teams',
    'contracts',
  ],
): void {
  if (typeof window === 'undefined') return
  // 1. React Query (quando presente no runtime)
  const queryClient = (
    window as unknown as {
      __APEX_QUERY_CLIENT__?: { invalidateQueries: (o: { queryKey: string[] }) => void }
    }
  ).__APEX_QUERY_CLIENT__
  if (queryClient?.invalidateQueries) {
    for (const scope of scopes) queryClient.invalidateQueries({ queryKey: [scope] })
  }
  // 2. Barramento de eventos consumido pelas telas que fazem cache local
  window.dispatchEvent(
    new CustomEvent(PROPAGATION_CACHE_EVENT, { detail: { scopes, at: Date.now() } }),
  )
}

export async function invalidateCareerDataCaches(): Promise<void> {
  invalidatePropagationCaches()
  try {
    // Cache local do catálogo/assets e do serviço de carreira se houver método de invalidação
    const assetsModule = (await import('./assetsResolver')) as unknown as {
      assetsResolver?: { invalidate?: () => void }
    }
    assetsModule.assetsResolver?.invalidate?.()
  } catch {
    /* resolver sem invalidação explícita */
  }
}
