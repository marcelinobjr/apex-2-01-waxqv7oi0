/**
 * src/services/academySeriesService.ts
 * APEX GP Manager 2.0 — ACADEMY-SERIES-01
 * Categoria "Fórmula Academy" — série permanente abaixo da F1 (pirâmide: F3 → F2 → ACADEMY → F1).
 *
 * Princípios (seguem o padrão homologado do feederSeriesService — CATEGORIAS-BASE-01):
 * 1. Simulação anual AGREGADA e DETERMINÍSTICA (seed derivada de careerId + season + 'academy').
 *    Nunca Math.random() solto.
 * 2. Idempotência estrita por temporada via recibo canônico `ACADEMY_SEASON_SIM_{careerId}_{season}`.
 * 3. Equipes reais do catálogo (teamsRaw/teams em src/data/game.ts) que NÃO estão na F1.
 *    Nunca a mesma equipe em F1 e Academy simultaneamente. Nenhuma equipe inventada.
 * 4. SPEC ENGINE padronizado: sem contratos de PU, sem fornecedor próprio, sem desgaste de PU.
 *    Diferenças competitivas vêm de pilotos + modelo simplificado de carro (aero/chassis/
 *    mechanical/teamEfficiency) + solvência — variância moderada, sem domínio permanente.
 * 5. Pilotos do universo compartilhado: F2, rookies, jovens do catálogo. Pool existente antes
 *    de qualquer geração (ACD-10). Validação global: piloto não pode ser titular F1 + Academy.
 * 6. Desenvolvimento anual é responsabilidade exclusiva do DRIVER-ANNUAL-PROGRESSION-01 —
 *    este serviço NÃO aplica evolução de atributos (sem dupla evolução). Ele apenas registra
 *    a participação na temporada (starts) para o usageFactor da progressão.
 * 7. Nada de dados internos expostos: seed, carModel, ratings ocultos, potentialMax,
 *    developmentRate nunca saem nos DTOs da UI.
 */

import { teams, drivers, findCanonicalDriver } from '@/data/game'
import type { CareerRecord, CareerStateRecord, ContractsLedger } from '@/services/career'
import { resolveCanonicalDriverName, preloadCanonicalNames } from '@/services/canonicalNameResolver'
import {
  calculateDriverOverall,
  getDriverCurrentAttributes,
} from '@/services/driverProgressionService'
import { getRegisteredProceduralDriver, registerProceduralDrivers } from '@/services/rookieRegistry'
import { generateRookieClass } from '@/services/rookieGenerationService'
import type { GeneratedDriverCandidate } from '@/types/rookieGeneration'

// ---------------------------------------------------------------------------
// Configuração canônica
// ---------------------------------------------------------------------------

export const ACADEMY_SERIES_CONFIG = {
  seriesType: 'ACADEMY' as const,
  // CHALLENGER-MERGE-01 (28/12/2026): a categoria é a APEX Challenger.
  //
  // O dono foi direto: "esta f1 academy na verdade é a mesma coisa que a
  // challenge, logo, pode remover a f1 academy da categoria de base e renomeá-la
  // para challenger e deixar na página challenger". O `seriesType` continua
  // 'ACADEMY' de propósito — é a CHAVE dos dados já gravados em
  // `contracts_ledger.academyState` (22 equipes, 44 pilotos, 3 rodadas na
  // carreira atual). Mudar a chave perderia o campeonato em andamento; o que
  // muda para o jogador é o NOME.
  label: 'APEX Challenger',
  totalRounds: 12,
  // APEX-ROSTER-2028-01 (Etapa 2): limite fixo de 8 equipes removido. A Academy
  // inclui DINAMICAMENTE todas as equipes do catálogo que não participam da F1
  // naquela temporada (sem listas fixas de nomes nem anos fixos).
  minTeams: 6,
  maxTeams: 32,
  titularesPerTeam: 2,
  reservePerTeam: 1,
  pointsSystem: [25, 18, 15, 12, 10, 8, 6, 4, 2, 1],
  specEngineId: 'ACADEMY_SPEC_ENGINE',
  dnfChancePerRound: 0.06,
  carVarianceWindow: 0.16,
  driverVarianceWindow: 0.12,
  /**
   * Calendário padrão das rodadas da Academy vinculado às etapas da F1.
   * Total de 12 rodadas distribuídas de forma realista pelo calendário da F1 (24 GPs).
   * Não fixa permanentemente a um ano específico; pode ser sobreposto/configurado por carreira.
   */
  f1RoundsSchedule: [2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24] as number[],
}

// ---------------------------------------------------------------------------
// Tipos canônicos
// ---------------------------------------------------------------------------

export type AcademySolvencyTier = 'STRONG' | 'MEDIUM' | 'LIMITED'
export type AcademyDriverSource = 'F2' | 'F3' | 'ROOKIE' | 'ACADEMY_FORMATION' | 'CATALOG'

export interface AcademyCarModel {
  aero: number
  chassis: number
  mechanical: number
  teamEfficiency: number
  engineSpec: string
}

export interface AcademyTeamSeasonEntry {
  teamId: string
  teamName: string
  teamCode: string
  country: string
  countryCode: string
  primaryColor: string
  secondaryColor: string
  logoUrl?: string
  driver1Id: string
  driver2Id: string
  reserveDriverId?: string
  solvencyTier: AcademySolvencyTier
  engineSpec: string
}

export interface AcademyDriverStanding {
  position: number
  driverId: string
  driverName: string
  teamId: string
  teamName: string
  points: number
  wins: number
  podiums: number
  poles: number
  dnfs: number
  racesCount: number
  seasonYear: number
}

export interface AcademyTeamStanding {
  position: number
  teamId: string
  teamName: string
  points: number
  wins: number
  podiums: number
  seasonYear: number
}

export interface AcademyRoundResult {
  roundNumber: number
  f1RoundNumber?: number
  winnerDriverId: string
  winnerDriverName: string
  podiumDriverIds: string[]
}

export interface AcademyDriverSeasonRecord {
  seasonYear: number
  category: 'ACADEMY'
  teamId: string
  teamName: string
  position: number
  points: number
  wins: number
  podiums: number
  wasRaceDriver: boolean
  wasReserve: boolean
}

export interface AcademyDriverRegistryEntry {
  driverId: string
  driverName: string
  seasons: AcademyDriverSeasonRecord[]
  lastSeasonYear: number
  lastSeasonStarts: number
}

export interface AcademyMarketMove {
  seasonYear: number
  driverId: string
  driverName: string
  toTeamId: string
  origin: AcademyDriverSource | 'RETURNING'
  type: 'IN'
}

export interface AcademySeasonRecord {
  seasonYear: number
  label: string
  teams: AcademyTeamSeasonEntry[]
  driverStandings: AcademyDriverStanding[]
  teamStandings: AcademyTeamStanding[]
  rounds: AcademyRoundResult[]
  driverChampion?: { driverId: string; driverName: string; points: number }
  teamChampion?: { teamId: string; teamName: string; points: number }
  marketMoves: AcademyMarketMove[]
  completedAt: string
  isCompleted?: boolean
  currentRound?: number
}

export interface AcademySeriesState {
  currentSeasonYear: number
  seasons: Record<string, AcademySeasonRecord>
  driversRegistry: Record<string, AcademyDriverRegistryEntry>
  processedSeasons: number[]
  processedRounds?: string[]
}

export interface ProcessAcademySeasonResult {
  careerId: string
  seasonYear: number
  alreadyProcessed: boolean
  created: boolean
  reason?: 'NO_TEAMS_AVAILABLE' | 'ALREADY_PROCESSED'
  season?: AcademySeasonRecord
  updatedCareerState: CareerStateRecord
}

export interface AcademyPersistenceAdapter {
  findReceiptByIdempotencyKey(key: string): Promise<{ id: string; payload?: unknown } | null>
  createReceipt(data: {
    career_id: string
    user_id: string
    action_type: string
    idempotency_key: string
    payload: Record<string, unknown>
    status: 'EXECUTED' | 'REVERTED'
  }): Promise<{ id: string; payload?: unknown }>
  updateCareerState(id: string, changes: Partial<CareerStateRecord>): Promise<unknown>
  getCareerState(id: string): Promise<CareerStateRecord | null>
}

// ---------------------------------------------------------------------------
// PRNG determinístico (mulberry32 — mesmo padrão do feeder/progression)
// ---------------------------------------------------------------------------

function createSeededRandom(seedStr: string): () => number {
  let h = 0
  for (let i = 0; i < seedStr.length; i++) {
    h = (Math.imul(31, h) + seedStr.charCodeAt(i)) | 0
  }
  let a = h >>> 0
  return function () {
    let t = (a += 0x6d2b79f5)
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function hash01(seedStr: string): number {
  const rand = createSeededRandom(seedStr)
  return rand()
}

// ---------------------------------------------------------------------------
// Equipes: candidatas reais do catálogo, fora da F1
// ---------------------------------------------------------------------------

export interface AcademyCandidateTeam {
  teamId: string
  teamName: string
  teamCode: string
  country: string
  countryCode: string
  primaryColor: string
  secondaryColor: string
  logoUrl?: string
}

/**
 * Seleciona equipes reais do catálogo para a Academy:
 * (a) existem no catálogo; (b) NÃO ativas na F1; (c) identidade válida (nome/código/país/cor).
 * Determinística: ordenada por teamId. Nunca inventa equipe.
 */
export function selectAcademyTeams(params: {
  activeF1TeamIds: string[]
  limit?: number
}): AcademyCandidateTeam[] {
  const activeSet = new Set(params.activeF1TeamIds)
  // Dinâmico: sem teto fixo — todas as equipes elegíveis (fora da F1) entram.
  const limit = params.limit ?? teams.length

  return teams
    .filter((t) => {
      if (activeSet.has(t.id)) return false
      if (!t.nome || !t.codigo || !t.pais || !t.corPrimaria) return false
      return true
    })
    .map((t) => ({
      teamId: t.id,
      teamName: t.nome,
      teamCode: t.codigo,
      country: t.pais,
      countryCode: t.codigoPais || '',
      primaryColor: t.corPrimaria,
      secondaryColor: t.corSecundaria || '#1a1a2e',
      logoUrl: t.emblema,
    }))
    .sort((a, b) => a.teamId.localeCompare(b.teamId))
    .slice(0, limit)
}

// ---------------------------------------------------------------------------
// Carro simplificado + spec engine (sem PU próprio)
// ---------------------------------------------------------------------------

/**
 * Modelo de carro simplificado da Academy. Motor é SPEC: idêntico para todas as equipes.
 * Variância moderada com regressão à média — sem domínio permanente entre temporadas.
 */
export function buildAcademyCarModel(
  careerId: string,
  seasonYear: number,
  teamId: string,
): AcademyCarModel {
  const window = ACADEMY_SERIES_CONFIG.carVarianceWindow
  const draw = (axis: string) =>
    1 + (hash01(`${careerId}_${seasonYear}_academy_car_${teamId}_${axis}`) - 0.5) * window
  return {
    aero: Number(draw('aero').toFixed(4)),
    chassis: Number(draw('chassis').toFixed(4)),
    mechanical: Number(draw('mechanical').toFixed(4)),
    teamEfficiency: Number(draw('teamEfficiency').toFixed(4)),
    engineSpec: ACADEMY_SERIES_CONFIG.specEngineId,
  }
}

export function academyCarPerformanceFactor(model: AcademyCarModel): number {
  return (
    model.aero * 0.3 + model.chassis * 0.25 + model.mechanical * 0.2 + model.teamEfficiency * 0.25
  )
}

// ---------------------------------------------------------------------------
// Solvência simplificada (mesma ideia conceitual do aiSolvencyService, escopo Academy)
// ---------------------------------------------------------------------------

export function resolveAcademySolvencyTier(
  careerId: string,
  seasonYear: number,
  teamId: string,
): AcademySolvencyTier {
  const roll = hash01(`${careerId}_${seasonYear}_academy_solvency_${teamId}`)
  if (roll >= 0.66) return 'STRONG'
  if (roll >= 0.33) return 'MEDIUM'
  return 'LIMITED'
}

const SOLVENCY_RANK: Record<AcademySolvencyTier, number> = { STRONG: 0, MEDIUM: 1, LIMITED: 2 }

// ---------------------------------------------------------------------------
// Pool de pilotos (universo compartilhado — pool existente antes de geração)
// ---------------------------------------------------------------------------

interface PoolEntry {
  driverId: string
  driverName: string
  overall: number
  source: AcademyDriverSource
}

function resolveDriverName(driverId: string, ledger: ContractsLedger): string {
  // SEASON-2027-NAMES-REPAIR-01: delega ao resolutor canônico central
  // (catálogo estático → coleção drivers display_name → fallback local).
  const canonical = resolveCanonicalDriverName(driverId)
  if (canonical && canonical !== driverId) return canonical
  const gen = (ledger.generatedRookies || []).find(
    (r: any) => (r.id || r.driverId) === driverId,
  ) as any
  if (gen) return gen.nome || gen.name || driverId
  return driverId
}

function resolveDriverOverall(
  driverId: string,
  ledger: ContractsLedger,
  careerState: CareerStateRecord | null,
): number | null {
  const canon = findCanonicalDriver(driverId)
  if (canon) return calculateDriverOverall(getDriverCurrentAttributes(canon, careerState))
  const proc = getRegisteredProceduralDriver(driverId) as any
  if (proc?.atributos) return calculateDriverOverall(proc.atributos)
  const gen = (ledger.generatedRookies || []).find(
    (r: any) => (r.id || r.driverId) === driverId,
  ) as any
  if (gen) {
    if (gen.atributos) return calculateDriverOverall(gen.atributos)
    if (typeof gen.overall === 'number') return gen.overall
  }
  const ac = (ledger.academyDrivers || []).find(
    (a: any) => (a.driverId || a.id) === driverId,
  ) as any
  if (ac?.driverSnapshot?.atributos) return calculateDriverOverall(ac.driverSnapshot.atributos)
  return null
}

function collectF1OccupiedDriverIds(career: CareerRecord, ledger: ContractsLedger): Set<string> {
  const occupied = new Set<string>()
  if (Array.isArray(career.teams_config_frozen)) {
    for (const t of career.teams_config_frozen as any[]) {
      if (t?.driver1Id) occupied.add(t.driver1Id)
      if (t?.driver2Id) occupied.add(t.driver2Id)
    }
  }
  if (ledger.driver1?.driverId) occupied.add(ledger.driver1.driverId)
  if (ledger.driver2?.driverId) occupied.add(ledger.driver2.driverId)
  if (ledger.reserveDriver?.driverId) occupied.add(ledger.reserveDriver.driverId)
  return occupied
}

/**
 * Constrói o pool de candidatos da Academy a partir do universo compartilhado.
 * Ordem de prioridade: F2 → F3 → rookies gerados → formação (academyDrivers) → jovens do catálogo.
 * NUNCA gera pilotos novos (ACD-10): o pool existente é sempre usado antes.
 */
export function buildAcademyDriverPool(params: {
  career: CareerRecord
  careerState: CareerStateRecord | null
  seasonYear: number
}): PoolEntry[] {
  const { career, careerState, seasonYear } = params
  const ledger = (careerState?.contracts_ledger || {}) as ContractsLedger
  const feeder = ledger.feederState
  const occupied = collectF1OccupiedDriverIds(career, ledger)
  const byId = new Map<string, PoolEntry>()

  const push = (driverId: string, source: AcademyDriverSource) => {
    if (!driverId || occupied.has(driverId) || byId.has(driverId)) return
    const overall = resolveDriverOverall(driverId, ledger, careerState)
    if (overall == null) return
    byId.set(driverId, {
      driverId,
      driverName: resolveDriverName(driverId, ledger),
      overall,
      source,
    })
  }

  // 1. Grid da F2 (feed prioritário da pirâmide)
  for (const id of feeder?.tiers?.F2?.gridDriverIds || []) push(id, 'F2')
  // 2. Grid da F3
  for (const id of feeder?.tiers?.F3?.gridDriverIds || []) push(id, 'F3')
  // 3. Rookies procedurais persistidos
  for (const r of (ledger.generatedRookies || []) as any[]) push(r?.id || r?.driverId, 'ROOKIE')
  // 4. Vínculos de formação da equipe
  for (const a of (ledger.academyDrivers || []) as any[])
    push(a?.driverId || a?.id, 'ACADEMY_FORMATION')
  return Array.from(byId.values()).sort(
    (a, b) => b.overall - a.overall || a.driverId.localeCompare(b.driverId),
  )
}

/**
 * Complementa o pool com jovens do catálogo estático (sem inventar pilotos) quando necessário.
 */
export function complementPoolWithCatalogYouths(params: {
  career: CareerRecord
  careerState: CareerStateRecord | null
  seasonYear: number
  pool: PoolEntry[]
  minimumNeeded: number
}): PoolEntry[] {
  if (params.pool.length >= params.minimumNeeded) return params.pool
  const ledger = (params.careerState?.contracts_ledger || {}) as ContractsLedger
  const occupied = collectF1OccupiedDriverIds(params.career, ledger)
  const present = new Set(params.pool.map((p) => p.driverId))
  const extra: PoolEntry[] = []
  for (const d of drivers) {
    if (occupied.has(d.id) || present.has(d.id)) continue
    const birth = d.dataNascimento ? Number(String(d.dataNascimento).slice(0, 4)) : NaN
    const age = Number.isFinite(birth) ? params.seasonYear - birth : 99
    if (age > 23) continue
    const overall = calculateDriverOverall(getDriverCurrentAttributes(d, params.careerState))
    extra.push({ driverId: d.id, driverName: d.nome, overall, source: 'CATALOG' })
  }
  extra.sort((a, b) => b.overall - a.overall || a.driverId.localeCompare(b.driverId))
  return [...params.pool, ...extra]
}

// ---------------------------------------------------------------------------
// APEX-ROSTER-2028-01 (correção ADG-15): idempotência do registro de novatos
// ---------------------------------------------------------------------------
// Causa-raiz do ADG-15: a gravação dos novatos gerados no `rookiesLedger`
// (contracts_ledger.generatedRookies) deduplicava apenas por `x.id` — ignorando
// registros legados cuja identidade vive em `driverId` — e não possuía controle
// idempotente por EVENTO de geração (careerId + seasonYear). Reprocessos podiam
// gravar a mesma safra duas vezes (19 → 38, mesmos 19 pilotos).
//
// Estratégia (reutiliza o padrão canônico de recibos idempotentes do projeto,
// cf. annualRookieBatches / career_receipts): lote persistido no próprio ledger
// com chave estável `ACADEMY_ROOKIES_{careerId}_{seasonYear}`, deduplicação por
// identidade canônica (id || driverId) NA ESCRITA e auto-cura para retomada
// após interrupção. Nenhum registro legítimo é removido.

export interface AcademyRookieBatchRecord {
  careerId: string
  seasonYear: number
  eventKey: string
  rookies: GeneratedDriverCandidate[]
  registeredAt: string
}

/** Chave estável do evento de geração de novatos da Academy. */
export function getAcademyRookieEventKey(careerId: string, seasonYear: number): string {
  return `ACADEMY_ROOKIES_${careerId}_${seasonYear}`
}

/** Identidade canônica de um registro de novato no ledger (id ou driverId legado). */
function rookieIdentityOf(r: any): string {
  return String(r?.id || r?.driverId || '')
}

/**
 * Retomada após interrupção: se o lote canônico do evento já existe no ledger,
 * completa APENAS os registros do lote que faltam (mesmos ids, mesmos registros,
 * byte a byte) ANTES de montar pool/grid — para a nova tentativa não gerar
 * registros divergentes do evento original. Retorna quantos foram completados.
 */
export function selfHealAcademyRookiesFromBatch(params: {
  ledger: ContractsLedger
  careerId: string
  seasonYear: number
}): number {
  const { careerId, seasonYear } = params
  const ledger = params.ledger as any
  const batches: AcademyRookieBatchRecord[] = Array.isArray(ledger.academyRookieBatches)
    ? ledger.academyRookieBatches
    : []
  const batch = batches.find((b) => b?.eventKey === getAcademyRookieEventKey(careerId, seasonYear))
  if (!batch || !Array.isArray(batch.rookies) || batch.rookies.length === 0) return 0
  const existingIds = new Set<string>(
    ((ledger.generatedRookies || []) as any[]).map((r) => rookieIdentityOf(r)).filter(Boolean),
  )
  const missing = batch.rookies.filter((r) => r?.id && !existingIds.has(r.id))
  if (missing.length === 0) return 0
  ledger.generatedRookies = [...(ledger.generatedRookies || []), ...missing]
  return missing.length
}

/**
 * Concilia os novatos gerados para o evento (careerId, seasonYear) no ledger,
 * de forma IDEMPOTENTE e persistente:
 * - deduplica por identidade canônica (id || driverId) contra o ledger inteiro;
 * - grava o lote canônico `academyRookieBatches[{eventKey}]` no próprio ledger;
 * - se o lote já existe, aceita somente registros pertencentes ao lote (mesmos
 *   ids) que estejam faltando — um mesmo evento produz apenas um registro
 *   efetivo; nunca apaga registros legítimos.
 */
export function reconcileAcademyRookies(params: {
  ledger: ContractsLedger
  careerId: string
  seasonYear: number
  generated: GeneratedDriverCandidate[]
}): { added: GeneratedDriverCandidate[]; batch: AcademyRookieBatchRecord } {
  const { careerId, seasonYear, generated } = params
  const ledger = params.ledger as any
  const eventKey = getAcademyRookieEventKey(careerId, seasonYear)
  const batches: AcademyRookieBatchRecord[] = Array.isArray(ledger.academyRookieBatches)
    ? ledger.academyRookieBatches
    : []
  const existingIds = new Set<string>(
    ((ledger.generatedRookies || []) as any[]).map((r) => rookieIdentityOf(r)).filter(Boolean),
  )

  const existingBatch = batches.find((b) => b?.eventKey === eventKey) || null
  const toAdd: GeneratedDriverCandidate[] = existingBatch
    ? (generated as any[]).filter(
        (r) => r?.id && !existingIds.has(r.id) && existingBatch.rookies.some((b) => b?.id === r.id),
      )
    : (generated as any[]).filter((r) => r?.id && !existingIds.has(r.id))

  if (toAdd.length > 0) {
    ledger.generatedRookies = [...(ledger.generatedRookies || []), ...toAdd]
    for (const r of toAdd) existingIds.add(r.id)
  }

  const batch: AcademyRookieBatchRecord = existingBatch
    ? {
        ...existingBatch,
        rookies: [
          ...existingBatch.rookies.filter((b) => !toAdd.some((a) => a.id === b?.id)),
          ...toAdd,
        ],
      }
    : {
        careerId,
        seasonYear,
        eventKey,
        rookies: [...toAdd],
        registeredAt: new Date().toISOString(),
      }

  ledger.academyRookieBatches = existingBatch
    ? batches.map((b) => (b?.eventKey === eventKey ? batch : b))
    : [...batches, batch]

  return { added: toAdd, batch }
}

// ---------------------------------------------------------------------------
// Grid, mercado e roster
// ---------------------------------------------------------------------------

export function buildAcademyGrid(params: {
  careerId: string
  seasonYear: number
  candidateTeams: AcademyCandidateTeam[]
  pool: PoolEntry[]
  previousSeason: AcademySeasonRecord | null
}): {
  teams: AcademyTeamSeasonEntry[]
  marketMoves: AcademyMarketMove[]
  returningIds: Set<string>
  generatedRookies: GeneratedDriverCandidate[]
} {
  const { careerId, seasonYear, candidateTeams, pool, previousSeason } = params

  // APEX-ROSTER-2028-01 (Etapa 2): se o pool existente não cobre 2 titulares + 1
  // reserva por equipe, gera novatos determinísticos (ROOKIE-GEN-01A), preservando
  // IDs únicos. São retornados em `generatedRookies` para o chamador persistir
  // no ledger da carreira. Retratos genéricos NÃO são tratados como pilotos
  // previamente cadastrados — são pilotos procedurais novos.
  const needed = candidateTeams.length * 3
  let workingPool = pool
  const generatedRookies: GeneratedDriverCandidate[] = []
  if (workingPool.length < needed && candidateTeams.length > 0) {
    const existingIds = new Set(workingPool.map((p) => p.driverId))
    const classResult = generateRookieClass({
      careerSeed: careerId,
      seasonYear,
      requestedCount: needed - workingPool.length,
    })
    for (const r of classResult.candidates) {
      if (existingIds.has(r.id)) continue
      existingIds.add(r.id)
      generatedRookies.push(r)
      workingPool = [
        ...workingPool,
        {
          driverId: r.id,
          driverName: (r as any).nome || (r as any).name || r.id,
          overall: (r as any).overall ?? 68,
          source: 'ROOKIE' as AcademyDriverSource,
        },
      ]
    }
    if (generatedRookies.length > 0) registerProceduralDrivers(generatedRookies)
  }

  // Mercado simplificado: solvência define a ordem de contratação (ACD-12)
  const teamsWithBudget = candidateTeams
    .map((t) => ({
      ...t,
      solvencyTier: resolveAcademySolvencyTier(careerId, seasonYear, t.teamId),
    }))
    .sort(
      (a, b) =>
        SOLVENCY_RANK[a.solvencyTier] - SOLVENCY_RANK[b.solvencyTier] ||
        a.teamId.localeCompare(b.teamId),
    )

  // Candidatos: melhores primeiro; pilotos da temporada anterior têm direito de retorno
  const returningIds = new Set<string>()
  if (previousSeason) {
    for (const t of previousSeason.teams) {
      returningIds.add(t.driver1Id)
      returningIds.add(t.driver2Id)
      if (t.reserveDriverId) returningIds.add(t.reserveDriverId)
    }
  }

  const returning = workingPool
    .filter((p) => returningIds.has(p.driverId))
    .sort((a, b) => b.overall - a.overall || a.driverId.localeCompare(b.driverId))
  const newcomers = workingPool
    .filter((p) => !returningIds.has(p.driverId))
    .sort((a, b) => b.overall - a.overall || a.driverId.localeCompare(b.driverId))

  const candidates = [...returning, ...newcomers]
  const available = [...candidates]
  const taken = new Set<string>()
  const take = (): PoolEntry | null => {
    while (available.length > 0) {
      const next = available.shift() as PoolEntry
      if (!taken.has(next.driverId)) {
        taken.add(next.driverId)
        return next
      }
    }
    return null
  }

  const marketMoves: AcademyMarketMove[] = []
  const rosterTeams: AcademyTeamSeasonEntry[] = []

  for (const t of teamsWithBudget) {
    const d1 = take()
    const d2 = take()
    if (!d1 || !d2) break // pool insuficiente: não inflar o grid
    const reserve = take()
    const originOf = (p: PoolEntry): AcademyMarketMove['origin'] =>
      returningIds.has(p.driverId) ? 'RETURNING' : p.source
    for (const p of [d1, d2, ...(reserve ? [reserve] : [])]) {
      marketMoves.push({
        seasonYear,
        driverId: p.driverId,
        driverName: p.driverName,
        toTeamId: t.teamId,
        origin: originOf(p),
        type: 'IN',
      })
    }
    rosterTeams.push({
      teamId: t.teamId,
      teamName: t.teamName,
      teamCode: t.teamCode,
      country: t.country,
      countryCode: t.countryCode,
      primaryColor: t.primaryColor,
      secondaryColor: t.secondaryColor,
      logoUrl: t.logoUrl,
      driver1Id: d1.driverId,
      driver2Id: d2.driverId,
      reserveDriverId: reserve?.driverId,
      solvencyTier: t.solvencyTier,
      engineSpec: ACADEMY_SERIES_CONFIG.specEngineId,
    })
  }

  return { teams: rosterTeams, marketMoves, returningIds, generatedRookies }
}

// ---------------------------------------------------------------------------
// Simulação agregada da temporada
// ---------------------------------------------------------------------------

interface DriverAgg {
  driverId: string
  driverName: string
  teamId: string
  teamName: string
  points: number
  wins: number
  podiums: number
  poles: number
  dnfs: number
  racesCount: number
}

export interface AcademyRoundSimResult {
  roundNumber: number
  f1RoundNumber?: number
  winnerDriverId: string
  winnerDriverName: string
  podiumDriverIds: string[]
  finishers: Array<{
    driverId: string
    driverName: string
    teamId: string
    teamName: string
    position: number
    points: number
    dnf: boolean
    pole: boolean
  }>
}

/**
 * Simula uma única rodada da Academy com seed determinística.
 * Idêntica em regras à simulação agregada, mas executável etapa a etapa.
 */
export function simulateSingleAcademyRound(params: {
  careerId: string
  seasonYear: number
  roundNumber: number
  f1RoundNumber?: number
  grid: AcademyTeamSeasonEntry[]
  pool?: PoolEntry[]
}): AcademyRoundSimResult {
  const { careerId, seasonYear, roundNumber, f1RoundNumber, grid, pool = [] } = params
  const overallById = new Map(pool.map((p) => [p.driverId, p.overall]))
  const nameById = new Map(pool.map((p) => [p.driverId, p.driverName]))
  const carByTeam = new Map<string, AcademyCarModel>()
  for (const t of grid) {
    carByTeam.set(t.teamId, buildAcademyCarModel(careerId, seasonYear, t.teamId))
  }

  const raceRand = createSeededRandom(`${careerId}_${seasonYear}_academy_round_${roundNumber}`)
  const qualiRand = createSeededRandom(`${careerId}_${seasonYear}_academy_quali_${roundNumber}`)

  interface Line {
    driverId: string
    driverName: string
    teamId: string
    teamName: string
    score: number
    qualiScore: number
    dnf: boolean
  }
  const lines: Line[] = []

  for (const team of grid) {
    const carFactor = academyCarPerformanceFactor(carByTeam.get(team.teamId) as AcademyCarModel)
    for (const driverId of [team.driver1Id, team.driver2Id]) {
      const driverName =
        nameById.get(driverId) || resolveDriverName(driverId, {} as ContractsLedger)
      const base = overallById.get(driverId) ?? 68
      const score =
        base *
        carFactor *
        (1 -
          ACADEMY_SERIES_CONFIG.driverVarianceWindow / 2 +
          raceRand() * ACADEMY_SERIES_CONFIG.driverVarianceWindow)
      const qualiScore =
        base *
        carFactor *
        (1 -
          ACADEMY_SERIES_CONFIG.driverVarianceWindow / 2 +
          qualiRand() * ACADEMY_SERIES_CONFIG.driverVarianceWindow)
      const dnf = raceRand() < ACADEMY_SERIES_CONFIG.dnfChancePerRound
      lines.push({
        driverId,
        driverName,
        teamId: team.teamId,
        teamName: team.teamName,
        score,
        qualiScore,
        dnf,
      })
    }
  }

  // Pole
  const qualiOrder = [...lines].sort((a, b) => b.qualiScore - a.qualiScore)
  const poleDriverId = qualiOrder[0]?.driverId || ''

  // Corrida
  const points = ACADEMY_SERIES_CONFIG.pointsSystem
  const finishers = lines.filter((l) => !l.dnf).sort((a, b) => b.score - a.score)
  const dnfDrivers = lines.filter((l) => l.dnf)

  const finishedResults = finishers.map((line, idx) => ({
    driverId: line.driverId,
    driverName: line.driverName,
    teamId: line.teamId,
    teamName: line.teamName,
    position: idx + 1,
    points: idx < points.length ? points[idx] : 0,
    dnf: false,
    pole: line.driverId === poleDriverId,
  }))

  const dnfResults = dnfDrivers.map((line, idx) => ({
    driverId: line.driverId,
    driverName: line.driverName,
    teamId: line.teamId,
    teamName: line.teamName,
    position: finishers.length + idx + 1,
    points: 0,
    dnf: true,
    pole: line.driverId === poleDriverId,
  }))

  const allFinishers = [...finishedResults, ...dnfResults]

  return {
    roundNumber,
    f1RoundNumber,
    winnerDriverId: finishers[0]?.driverId || '',
    winnerDriverName: finishers[0]?.driverName || '',
    podiumDriverIds: finishers.slice(0, 3).map((l) => l.driverId),
    finishers: allFinishers,
  }
}

/**
 * Recalcula as classificações de pilotos e equipes a partir das rodadas disputadas até agora.
 * Determinístico: desempate por pontos desc, vitórias desc e driverId/teamId.
 */
export function recalculateAcademyStandings(params: {
  grid: AcademyTeamSeasonEntry[]
  rounds: AcademyRoundSimResult[]
  seasonYear: number
}): {
  driverStandings: AcademyDriverStanding[]
  teamStandings: AcademyTeamStanding[]
} {
  const { grid, rounds, seasonYear } = params
  const aggs = new Map<string, DriverAgg>()

  for (const team of grid) {
    for (const driverId of [team.driver1Id, team.driver2Id]) {
      aggs.set(driverId, {
        driverId,
        driverName: driverId,
        teamId: team.teamId,
        teamName: team.teamName,
        points: 0,
        wins: 0,
        podiums: 0,
        poles: 0,
        dnfs: 0,
        racesCount: 0,
      })
    }
  }

  for (const r of rounds) {
    for (const f of r.finishers) {
      let agg = aggs.get(f.driverId)
      if (!agg) {
        agg = {
          driverId: f.driverId,
          driverName: f.driverName,
          teamId: f.teamId,
          teamName: f.teamName,
          points: 0,
          wins: 0,
          podiums: 0,
          poles: 0,
          dnfs: 0,
          racesCount: 0,
        }
        aggs.set(f.driverId, agg)
      }
      agg.driverName = f.driverName
      agg.racesCount += 1
      agg.points += f.points
      if (f.position === 1 && !f.dnf) agg.wins += 1
      if (f.position <= 3 && !f.dnf) agg.podiums += 1
      if (f.pole) agg.poles += 1
      if (f.dnf) agg.dnfs += 1
    }
  }

  const driverStandings: AcademyDriverStanding[] = Array.from(aggs.values())
    .sort((a, b) => b.points - a.points || b.wins - a.wins || a.driverId.localeCompare(b.driverId))
    .map((agg, idx) => ({
      position: idx + 1,
      driverId: agg.driverId,
      driverName: agg.driverName,
      teamId: agg.teamId,
      teamName: agg.teamName,
      points: agg.points,
      wins: agg.wins,
      podiums: agg.podiums,
      poles: agg.poles,
      dnfs: agg.dnfs,
      racesCount: agg.racesCount,
      seasonYear,
    }))

  const teamAgg = new Map<
    string,
    { teamId: string; teamName: string; points: number; wins: number; podiums: number }
  >()
  for (const t of grid) {
    teamAgg.set(t.teamId, {
      teamId: t.teamId,
      teamName: t.teamName,
      points: 0,
      wins: 0,
      podiums: 0,
    })
  }
  for (const agg of aggs.values()) {
    const team = teamAgg.get(agg.teamId)
    if (team) {
      team.points += agg.points
      team.wins += agg.wins
      team.podiums += agg.podiums
    }
  }
  const teamStandings: AcademyTeamStanding[] = Array.from(teamAgg.values())
    .sort((a, b) => b.points - a.points || b.wins - a.wins || a.teamId.localeCompare(b.teamId))
    .map((t, idx) => ({ position: idx + 1, ...t, seasonYear }))

  return { driverStandings, teamStandings }
}

export function simulateAcademySeasonRounds(params: {
  careerId: string
  seasonYear: number
  grid: AcademyTeamSeasonEntry[]
  pool: PoolEntry[]
}): {
  driverStandings: AcademyDriverStanding[]
  teamStandings: AcademyTeamStanding[]
  rounds: AcademyRoundResult[]
} {
  const { careerId, seasonYear, grid, pool } = params
  const simRounds: AcademyRoundSimResult[] = []

  for (let round = 1; round <= ACADEMY_SERIES_CONFIG.totalRounds; round++) {
    const sim = simulateSingleAcademyRound({
      careerId,
      seasonYear,
      roundNumber: round,
      grid,
      pool,
    })
    simRounds.push(sim)
  }

  const { driverStandings, teamStandings } = recalculateAcademyStandings({
    grid,
    rounds: simRounds,
    seasonYear,
  })

  const rounds: AcademyRoundResult[] = simRounds.map((r) => ({
    roundNumber: r.roundNumber,
    f1RoundNumber: r.f1RoundNumber,
    winnerDriverId: r.winnerDriverId,
    winnerDriverName: r.winnerDriverName,
    podiumDriverIds: r.podiumDriverIds,
  }))

  return { driverStandings, teamStandings, rounds }
}

// ---------------------------------------------------------------------------
// Processamento canônico da temporada Academy (idempotente)
// ---------------------------------------------------------------------------

function getAcademyReceiptKey(careerId: string, seasonYear: number): string {
  return `ACADEMY_SEASON_SIM_${careerId}_${seasonYear}`
}

export function buildAcademySeasonRecord(params: {
  careerId: string
  seasonYear: number
  career: CareerRecord
  careerState: CareerStateRecord | null
  previousSeason: AcademySeasonRecord | null
}): AcademySeasonRecord | null {
  const { careerId, seasonYear, career, careerState, previousSeason } = params
  const ledger = (careerState?.contracts_ledger || {}) as ContractsLedger

  // APEX-ROSTER-2028-01 (correção ADG-15): retomada idempotente — completa o
  // ledger a partir do lote canônico antes de montar o pool/grid.
  selfHealAcademyRookiesFromBatch({ ledger, careerId, seasonYear })

  const activeF1TeamIds = new Set<string>([career.managed_team_id])
  for (const t of (career.teams_config_frozen || []) as any[]) {
    if (t?.teamId) activeF1TeamIds.add(t.teamId)
  }

  const candidateTeams = selectAcademyTeams({ activeF1TeamIds: Array.from(activeF1TeamIds) })
  if (candidateTeams.length < 2) return null

  const basePool = buildAcademyDriverPool({ career, careerState, seasonYear })
  const needed =
    candidateTeams.length *
    (ACADEMY_SERIES_CONFIG.titularesPerTeam + ACADEMY_SERIES_CONFIG.reservePerTeam)
  const pool = complementPoolWithCatalogYouths({
    career,
    careerState,
    seasonYear,
    pool: basePool,
    minimumNeeded: needed,
  })

  const {
    teams: grid,
    marketMoves,
    generatedRookies,
  } = buildAcademyGrid({
    careerId,
    seasonYear,
    candidateTeams,
    pool,
    previousSeason,
  })
  if (grid.length < 2) return null

  // APEX-ROSTER-2028-01 (Etapa 2 / correção ADG-15): persistir novatos gerados
  // dinamicamente via controle idempotente canônico (lote ACADEMY_ROOKIES_... por
  // careerId+seasonYear; dedupe por identidade id||driverId; nunca duplica).
  if (generatedRookies.length > 0) {
    reconcileAcademyRookies({ ledger, careerId, seasonYear, generated: generatedRookies })
  }

  const { driverStandings, teamStandings, rounds } = simulateAcademySeasonRounds({
    careerId,
    seasonYear,
    grid,
    pool,
  })

  return {
    seasonYear,
    label: `${ACADEMY_SERIES_CONFIG.label} ${seasonYear}`,
    teams: grid,
    driverStandings,
    teamStandings,
    rounds,
    driverChampion: driverStandings[0]
      ? {
          driverId: driverStandings[0].driverId,
          driverName: driverStandings[0].driverName,
          points: driverStandings[0].points,
        }
      : undefined,
    teamChampion: teamStandings[0]
      ? {
          teamId: teamStandings[0].teamId,
          teamName: teamStandings[0].teamName,
          points: teamStandings[0].points,
        }
      : undefined,
    marketMoves,
    completedAt: new Date().toISOString(),
  }
}

function mergeAcademyState(
  prev: AcademySeriesState | undefined,
  season: AcademySeasonRecord,
): AcademySeriesState {
  const state: AcademySeriesState = prev
    ? {
        currentSeasonYear: season.seasonYear,
        seasons: { ...prev.seasons, [String(season.seasonYear)]: season },
        driversRegistry: { ...prev.driversRegistry },
        // Estados legados (persistidos antes do campo existir) podem não ter
        // processedSeasons — valor padrão iterável em vez de crashar.
        processedSeasons: Array.from(
          new Set([...(prev.processedSeasons || []), season.seasonYear]),
        ).sort((a, b) => a - b),
      }
    : {
        currentSeasonYear: season.seasonYear,
        seasons: { [String(season.seasonYear)]: season },
        driversRegistry: {},
        processedSeasons: [season.seasonYear],
      }

  // Histórico do piloto: temporada, categoria, equipe, posição, pontos (ACD-21)
  for (const team of season.teams) {
    const roster: Array<{ id: string; race: boolean }> = [
      { id: team.driver1Id, race: true },
      { id: team.driver2Id, race: true },
      ...(team.reserveDriverId ? [{ id: team.reserveDriverId, race: false }] : []),
    ]
    for (const item of roster) {
      const standing = season.driverStandings.find((s) => s.driverId === item.id)
      const entry: AcademyDriverRegistryEntry = state.driversRegistry[item.id] || {
        driverId: item.id,
        driverName: standing?.driverName || item.id,
        seasons: [],
        lastSeasonYear: season.seasonYear,
        lastSeasonStarts: 0,
      }
      entry.driverName = standing?.driverName || entry.driverName
      if (!entry.seasons.some((s) => s.seasonYear === season.seasonYear)) {
        entry.seasons.push({
          seasonYear: season.seasonYear,
          category: 'ACADEMY',
          teamId: team.teamId,
          teamName: team.teamName,
          position: standing?.position || 0,
          points: standing?.points || 0,
          wins: standing?.wins || 0,
          podiums: standing?.podiums || 0,
          wasRaceDriver: item.race,
          wasReserve: !item.race,
        })
      }
      entry.lastSeasonYear = season.seasonYear
      entry.lastSeasonStarts = standing?.racesCount || 0
      state.driversRegistry[item.id] = entry
    }
  }

  return state
}

export const academySeriesService = {
  getReceiptKey: getAcademyReceiptKey,

  /**
   * Garante a inicialização da temporada da Academy para a carreira informada.
   * Cria o grid e as equipes da temporada sem simular corridas antecipadas.
   * Idempotente via recibo ACADEMY_SEASON_INITIALIZED_{careerId}_{seasonYear}.
   */
  async ensureAcademySeasonInitialized(params: {
    career: CareerRecord
    careerState: CareerStateRecord
    seasonYear: number
    adapter?: AcademyPersistenceAdapter
  }): Promise<{
    season: AcademySeasonRecord | null
    updatedCareerState: CareerStateRecord
    receiptCreated: boolean
  }> {
    const { career, careerState, seasonYear, adapter } = params
    const idempotencyKey = `ACADEMY_SEASON_INITIALIZED_${career.id}_${seasonYear}`

    const ledger = (careerState?.contracts_ledger || {}) as ContractsLedger
    const currentAcademy = ledger.academyState
    const currentSeason = currentAcademy?.seasons?.[String(seasonYear)]

    if (currentSeason && currentSeason.teams && currentSeason.teams.length >= 2) {
      return {
        season: currentSeason,
        updatedCareerState: careerState,
        receiptCreated: false,
      }
    }

    // APEX-ROSTER-2028-01 (correção ADG-15): retomada após interrupção — completa
    // o ledger a partir do lote canônico ANTES de montar pool/grid, para a nova
    // tentativa não gerar registros divergentes do evento original.
    selfHealAcademyRookiesFromBatch({ ledger, careerId: career.id, seasonYear })

    let existingReceipt: unknown = null
    if (adapter?.findReceiptByIdempotencyKey) {
      existingReceipt = await adapter.findReceiptByIdempotencyKey(idempotencyKey)
    }

    const previousSeason = currentAcademy?.seasons?.[String(seasonYear - 1)] || null

    const activeF1TeamIds = new Set<string>([career.managed_team_id])
    for (const t of (career.teams_config_frozen || []) as any[]) {
      if (t?.teamId) activeF1TeamIds.add(t.teamId)
    }

    const candidateTeams = selectAcademyTeams({ activeF1TeamIds: Array.from(activeF1TeamIds) })
    if (candidateTeams.length < 2) {
      return {
        season: null,
        updatedCareerState: careerState,
        receiptCreated: false,
      }
    }

    const basePool = buildAcademyDriverPool({ career, careerState, seasonYear })
    const needed =
      candidateTeams.length *
      (ACADEMY_SERIES_CONFIG.titularesPerTeam + ACADEMY_SERIES_CONFIG.reservePerTeam)
    const pool = complementPoolWithCatalogYouths({
      career,
      careerState,
      seasonYear,
      pool: basePool,
      minimumNeeded: needed,
    })

    const {
      teams: grid,
      marketMoves,
      generatedRookies,
    } = buildAcademyGrid({
      careerId: career.id,
      seasonYear,
      candidateTeams,
      pool,
      previousSeason,
    })

    if (grid.length < 2) {
      return {
        season: null,
        updatedCareerState: careerState,
        receiptCreated: false,
      }
    }

    const initialStandings = recalculateAcademyStandings({
      grid,
      rounds: [],
      seasonYear,
    })

    const initializedSeason: AcademySeasonRecord = {
      seasonYear,
      label: `${ACADEMY_SERIES_CONFIG.label} ${seasonYear}`,
      teams: grid,
      driverStandings: initialStandings.driverStandings,
      teamStandings: initialStandings.teamStandings,
      rounds: [],
      marketMoves,
      completedAt: '',
      isCompleted: false,
      currentRound: 0,
    }

    const updatedState = mergeAcademyState(currentAcademy, initializedSeason)
    // APEX-ROSTER-2028-01 (correção ADG-15): registro idempotente dos novatos
    // gerados — lote canônico por (careerId, seasonYear), dedupe por identidade
    // canônica (id || driverId) NA ESCRITA; reprocesso não duplica o ledger.
    if (generatedRookies.length > 0) {
      reconcileAcademyRookies({
        ledger,
        careerId: career.id,
        seasonYear,
        generated: generatedRookies,
      })
    }
    const nextLedger: ContractsLedger = {
      ...ledger,
      academyState: updatedState,
    }
    const updatedCareerState: CareerStateRecord = {
      ...careerState,
      contracts_ledger: nextLedger,
    }

    if (adapter?.updateCareerState && careerState.id) {
      await adapter.updateCareerState(careerState.id, { contracts_ledger: nextLedger })
    }

    let receiptCreated = false
    if (!existingReceipt && adapter?.createReceipt) {
      await adapter.createReceipt({
        career_id: career.id,
        user_id: career.user_id,
        action_type: 'ACADEMY_SEASON_INITIALIZED',
        idempotency_key: idempotencyKey,
        payload: {
          seasonYear,
          teamsCount: grid.length,
          driversCount: initialStandings.driverStandings.length,
          initializedAt: new Date().toISOString(),
        },
        status: 'EXECUTED',
      })
      receiptCreated = true
    }

    return {
      season: initializedSeason,
      updatedCareerState,
      receiptCreated,
    }
  },

  /**
   * PONTO CENTRAL PROGRESSIVO DA ACADEMY:
   * Processa o avanço de uma etapa da F1 para a Fórmula Academy.
   * Verifica se a etapa F1 atual está agendada no f1RoundsSchedule.
   * Realiza catch-up de etapas elegíveis anteriores não processadas.
   * Idempotente por recibo canônico `ACADEMY_ROUND_PROCESSED_{careerId}_{seasonYear}_{roundNumber}`.
   */
  async processAcademyProgressiveRound(params: {
    career: CareerRecord
    seasonYear: number
    f1Round: number
    careerState: CareerStateRecord
    adapter?: AcademyPersistenceAdapter
  }): Promise<{
    simulatedRounds: number[]
    updatedCareerState: CareerStateRecord
  }> {
    const { career, seasonYear, f1Round, careerState, adapter } = params
    const simulatedRounds: number[] = []

    // 0. Se a temporada já tem recibo anual ACADEMY_SEASON_SIM legado, respeitar integralmente
    const seasonReceiptKey = getAcademyReceiptKey(career.id, seasonYear)
    if (adapter?.findReceiptByIdempotencyKey) {
      const seasonRec = await adapter.findReceiptByIdempotencyKey(seasonReceiptKey)
      if (seasonRec) {
        return { simulatedRounds: [], updatedCareerState: careerState }
      }
    }

    const schedule = ACADEMY_SERIES_CONFIG.f1RoundsSchedule || []

    // Identificar todas as rodadas da Academy elegíveis até a f1Round atual (catch-up seguro)
    const eligibleRounds: Array<{ academyRound: number; f1RoundScheduled: number }> = []
    for (let idx = 0; idx < schedule.length; idx++) {
      const scheduledF1 = schedule[idx]
      if (scheduledF1 <= f1Round) {
        eligibleRounds.push({ academyRound: idx + 1, f1RoundScheduled: scheduledF1 })
      }
    }

    if (eligibleRounds.length === 0) {
      return { simulatedRounds: [], updatedCareerState: careerState }
    }

    // 1. Inicializar grid e equipes caso necessário
    const initRes = await this.ensureAcademySeasonInitialized({
      career,
      careerState,
      seasonYear,
      adapter,
    })

    let workingCareerState = initRes.updatedCareerState
    let workingLedger = (workingCareerState.contracts_ledger || {}) as ContractsLedger
    let workingAcademy = workingLedger.academyState as AcademySeriesState
    let seasonRecord = workingAcademy.seasons[String(seasonYear)]

    if (!seasonRecord || !seasonRecord.teams || seasonRecord.teams.length < 2) {
      return { simulatedRounds: [], updatedCareerState: workingCareerState }
    }

    // Monta pool para consulta de overall e nomes caso disponível
    const basePool = buildAcademyDriverPool({ career, careerState: workingCareerState, seasonYear })
    const needed =
      seasonRecord.teams.length *
      (ACADEMY_SERIES_CONFIG.titularesPerTeam + ACADEMY_SERIES_CONFIG.reservePerTeam)
    const pool = complementPoolWithCatalogYouths({
      career,
      careerState: workingCareerState,
      seasonYear,
      pool: basePool,
      minimumNeeded: needed,
    })

    // Converter rodadas já existentes em AcademyRoundSimResult para acumulação
    const completedSimRounds: AcademyRoundSimResult[] = []
    const existingRoundsByNumber = new Map<number, AcademyRoundResult>()
    for (const r of seasonRecord.rounds || []) {
      existingRoundsByNumber.set(r.roundNumber, r)
    }

    for (const item of eligibleRounds) {
      const { academyRound, f1RoundScheduled } = item
      const idempotencyKey = `ACADEMY_ROUND_PROCESSED_${career.id}_${seasonYear}_${academyRound}`
      const roundKey = `${seasonYear}_ACADEMY_${academyRound}`

      // Verificar idempotência no estado em memória
      const alreadyInState =
        workingAcademy.processedRounds?.includes(roundKey) ||
        existingRoundsByNumber.has(academyRound)

      // Verificar recibo no backend
      let existingReceipt: unknown = null
      if (adapter?.findReceiptByIdempotencyKey) {
        existingReceipt = await adapter.findReceiptByIdempotencyKey(idempotencyKey)
      }

      if (alreadyInState || existingReceipt) {
        if (!workingAcademy.processedRounds) workingAcademy.processedRounds = []
        if (!workingAcademy.processedRounds.includes(roundKey)) {
          workingAcademy.processedRounds.push(roundKey)
        }
        continue
      }

      // Simular a rodada
      const sim = simulateSingleAcademyRound({
        careerId: career.id,
        seasonYear,
        roundNumber: academyRound,
        f1RoundNumber: f1RoundScheduled,
        grid: seasonRecord.teams,
        pool,
      })

      completedSimRounds.push(sim)
      existingRoundsByNumber.set(academyRound, {
        roundNumber: sim.roundNumber,
        f1RoundNumber: sim.f1RoundNumber,
        winnerDriverId: sim.winnerDriverId,
        winnerDriverName: sim.winnerDriverName,
        podiumDriverIds: sim.podiumDriverIds,
      })

      // Gravar recibo canônico
      if (adapter?.createReceipt) {
        await adapter.createReceipt({
          career_id: career.id,
          user_id: career.user_id,
          action_type: 'ACADEMY_ROUND_PROCESSED',
          idempotency_key: idempotencyKey,
          payload: {
            careerId: career.id,
            seasonYear,
            roundNumber: academyRound,
            f1Round: f1RoundScheduled,
            winnerDriverId: sim.winnerDriverId,
            winnerDriverName: sim.winnerDriverName,
            processedAt: new Date().toISOString(),
          },
          status: 'EXECUTED',
        })
      }

      if (!workingAcademy.processedRounds) workingAcademy.processedRounds = []
      if (!workingAcademy.processedRounds.includes(roundKey)) {
        workingAcademy.processedRounds.push(roundKey)
      }

      simulatedRounds.push(academyRound)
    }

    if (simulatedRounds.length === 0) {
      return { simulatedRounds: [], updatedCareerState: workingCareerState }
    }

    // Atualizar seasonRecord com todas as rodadas
    // Se havia rodadas anteriores simuladas, recriamos simulação para recalcular standings
    const allRoundsSim: AcademyRoundSimResult[] = []
    const totalSimulatedCount = existingRoundsByNumber.size
    for (let r = 1; r <= totalSimulatedCount; r++) {
      if (existingRoundsByNumber.has(r)) {
        const foundCompleted = completedSimRounds.find((c) => c.roundNumber === r)
        if (foundCompleted) {
          allRoundsSim.push(foundCompleted)
        } else {
          // Re-executa determinístico para extrair os finishers da rodada existente
          const reSim = simulateSingleAcademyRound({
            careerId: career.id,
            seasonYear,
            roundNumber: r,
            grid: seasonRecord.teams,
            pool,
          })
          allRoundsSim.push(reSim)
        }
      }
    }

    const { driverStandings, teamStandings } = recalculateAcademyStandings({
      grid: seasonRecord.teams,
      rounds: allRoundsSim,
      seasonYear,
    })

    const roundsSummary: AcademyRoundResult[] = allRoundsSim.map((r) => ({
      roundNumber: r.roundNumber,
      f1RoundNumber: r.f1RoundNumber,
      winnerDriverId: r.winnerDriverId,
      winnerDriverName: r.winnerDriverName,
      podiumDriverIds: r.podiumDriverIds,
    }))

    const isCompleted = roundsSummary.length >= ACADEMY_SERIES_CONFIG.totalRounds
    const updatedSeason: AcademySeasonRecord = {
      ...seasonRecord,
      driverStandings,
      teamStandings,
      rounds: roundsSummary,
      currentRound: roundsSummary.length,
      isCompleted,
      driverChampion:
        isCompleted && driverStandings[0]
          ? {
              driverId: driverStandings[0].driverId,
              driverName: driverStandings[0].driverName,
              points: driverStandings[0].points,
            }
          : undefined,
      teamChampion:
        isCompleted && teamStandings[0]
          ? {
              teamId: teamStandings[0].teamId,
              teamName: teamStandings[0].teamName,
              points: teamStandings[0].points,
            }
          : undefined,
      completedAt: isCompleted ? new Date().toISOString() : seasonRecord.completedAt,
    }

    workingAcademy = mergeAcademyState(workingAcademy, updatedSeason)
    workingLedger = {
      ...workingLedger,
      academyState: workingAcademy,
    }
    workingCareerState = {
      ...workingCareerState,
      contracts_ledger: workingLedger,
    }

    if (adapter?.updateCareerState && workingCareerState.id) {
      await adapter.updateCareerState(workingCareerState.id, {
        contracts_ledger: workingLedger,
      })
    }

    return {
      simulatedRounds,
      updatedCareerState: workingCareerState,
    }
  },

  /**
   * Processa (simula) a temporada Academy do ano informado. Idempotente por recibo canônico.
   * Adequado para: se a temporada já possui rodadas disputadas no modelo progressivo,
   * completa EXCLUSIVAMENTE as etapas pendentes (fallback da virada de ano),
   * preservando integralmente os resultados e pontos das etapas já concluídas!
   * NÃO aplica evolução de atributos — isso é responsabilidade exclusiva do
   * DRIVER-ANNUAL-PROGRESSION-01 (sem dupla evolução).
   */
  async processAcademySeason(params: {
    career: CareerRecord
    seasonYear: number
    careerState: CareerStateRecord | null
    adapter: AcademyPersistenceAdapter
  }): Promise<ProcessAcademySeasonResult> {
    const { career, seasonYear, careerState, adapter } = params
    const receiptKey = getAcademyReceiptKey(career.id, seasonYear)
    const safeState: CareerStateRecord =
      careerState || ({ id: '', career_id: career.id } as unknown as CareerStateRecord)

    // SEASON-2027-NAMES-REPAIR-01: pré-aquece o resolutor canônico de nomes
    try {
      const ledger0 = (careerState?.contracts_ledger || {}) as ContractsLedger
      const candidateIds: string[] = [
        ...((ledger0.generatedRookies || []) as any[]).map((r: any) => r?.id || r?.driverId),
        ...((ledger0.academyDrivers || []) as any[]).map((a: any) => a?.driverId || a?.id),
        ...((ledger0.feederState as any)?.tiers?.F2?.gridDriverIds || []),
        ...((ledger0.feederState as any)?.tiers?.F3?.gridDriverIds || []),
      ].filter(Boolean)
      await preloadCanonicalNames({ driverIds: candidateIds })
    } catch {
      /* resolução segue com catálogo estático/fallback */
    }

    const existing = await adapter.findReceiptByIdempotencyKey(receiptKey)
    if (existing) {
      const persistedSeason =
        (careerState?.contracts_ledger as any)?.academyState?.seasons?.[String(seasonYear)] || null
      return {
        careerId: career.id,
        seasonYear,
        alreadyProcessed: true,
        created: Boolean(persistedSeason),
        reason: 'ALREADY_PROCESSED',
        season: persistedSeason || undefined,
        updatedCareerState: safeState,
      }
    }

    const prevLedger = (careerState?.contracts_ledger || {}) as ContractsLedger
    const prevAcademy = prevLedger.academyState
    const existingSeason = prevAcademy?.seasons?.[String(seasonYear)]

    let finalSeason: AcademySeasonRecord | null = null

    // Caso já existam rodadas progressivas iniciadas nesta temporada:
    // Completa EXCLUSIVAMENTE as rodadas pendentes até totalRounds!
    if (existingSeason && existingSeason.teams && existingSeason.teams.length >= 2) {
      const currentRounds = existingSeason.rounds || []
      const completedCount = currentRounds.length

      if (completedCount >= ACADEMY_SERIES_CONFIG.totalRounds) {
        finalSeason = {
          ...existingSeason,
          isCompleted: true,
          completedAt: existingSeason.completedAt || new Date().toISOString(),
        }
      } else {
        // Simular apenas as rodadas faltantes
        const basePool = buildAcademyDriverPool({ career, careerState, seasonYear })
        const needed =
          existingSeason.teams.length *
          (ACADEMY_SERIES_CONFIG.titularesPerTeam + ACADEMY_SERIES_CONFIG.reservePerTeam)
        const pool = complementPoolWithCatalogYouths({
          career,
          careerState,
          seasonYear,
          pool: basePool,
          minimumNeeded: needed,
        })

        const allSimRounds: AcademyRoundSimResult[] = []
        // Reconstitui simulações das rodadas já existentes (determinístico)
        for (let r = 1; r <= completedCount; r++) {
          allSimRounds.push(
            simulateSingleAcademyRound({
              careerId: career.id,
              seasonYear,
              roundNumber: r,
              grid: existingSeason.teams,
              pool,
            }),
          )
        }
        // Simula as rodadas pendentes
        for (let r = completedCount + 1; r <= ACADEMY_SERIES_CONFIG.totalRounds; r++) {
          allSimRounds.push(
            simulateSingleAcademyRound({
              careerId: career.id,
              seasonYear,
              roundNumber: r,
              grid: existingSeason.teams,
              pool,
            }),
          )
        }

        const { driverStandings, teamStandings } = recalculateAcademyStandings({
          grid: existingSeason.teams,
          rounds: allSimRounds,
          seasonYear,
        })

        const rounds: AcademyRoundResult[] = allSimRounds.map((r) => ({
          roundNumber: r.roundNumber,
          f1RoundNumber: r.f1RoundNumber,
          winnerDriverId: r.winnerDriverId,
          winnerDriverName: r.winnerDriverName,
          podiumDriverIds: r.podiumDriverIds,
        }))

        finalSeason = {
          ...existingSeason,
          driverStandings,
          teamStandings,
          rounds,
          currentRound: rounds.length,
          isCompleted: true,
          driverChampion: driverStandings[0]
            ? {
                driverId: driverStandings[0].driverId,
                driverName: driverStandings[0].driverName,
                points: driverStandings[0].points,
              }
            : undefined,
          teamChampion: teamStandings[0]
            ? {
                teamId: teamStandings[0].teamId,
                teamName: teamStandings[0].teamName,
                points: teamStandings[0].points,
              }
            : undefined,
          completedAt: new Date().toISOString(),
        }
      }
    } else {
      // Caso não existisse estado prévio, constrói do zero (comportamento original)
      const previousSeason = prevAcademy?.seasons?.[String(seasonYear - 1)] || null
      finalSeason = buildAcademySeasonRecord({
        careerId: career.id,
        seasonYear,
        career,
        careerState,
        previousSeason,
      })
    }

    if (!finalSeason) {
      return {
        careerId: career.id,
        seasonYear,
        alreadyProcessed: false,
        created: false,
        reason: 'NO_TEAMS_AVAILABLE',
        updatedCareerState: safeState,
      }
    }

    const nextLedger: ContractsLedger = {
      ...prevLedger,
      academyState: mergeAcademyState(prevAcademy, finalSeason),
    }
    const updatedCareerState: CareerStateRecord = {
      ...(careerState || safeState),
      contracts_ledger: nextLedger,
    }

    await adapter.updateCareerState((careerState || safeState).id, { contracts_ledger: nextLedger })

    // Recibo canônico anual — payload apenas com dados públicos (sem seed/carModel/variâncias)
    await adapter.createReceipt({
      career_id: career.id,
      user_id: career.user_id,
      action_type: 'ACADEMY_SEASON_SIM',
      idempotency_key: receiptKey,
      payload: {
        seasonYear,
        teamsCount: finalSeason.teams.length,
        driversCount: finalSeason.driverStandings.length,
        rounds: finalSeason.rounds.length,
        driverChampionId: finalSeason.driverChampion?.driverId || null,
        teamChampionId: finalSeason.teamChampion?.teamId || null,
        completedAt: finalSeason.completedAt,
      },
      status: 'EXECUTED',
    })

    return {
      careerId: career.id,
      seasonYear,
      alreadyProcessed: false,
      created: true,
      season: finalSeason,
      updatedCareerState,
    }
  },
}

// ---------------------------------------------------------------------------
// DTOs públicos da página /academy (sem dados internos)
// ---------------------------------------------------------------------------

export interface AcademyPageTeamRow {
  teamId: string
  teamName: string
  teamCode: string
  country: string
  countryCode: string
  primaryColor: string
  secondaryColor: string
  logoUrl?: string
  position: number
  points: number
  wins: number
  podiums: number
}

export interface AcademyPageDriverRow {
  driverId: string
  driverName: string
  teamId: string
  teamName: string
  position: number
  points: number
  wins: number
  podiums: number
}

export interface AcademyPageHighlights {
  lastCompletedSeason: number | null
  reigningChampion: { driverName: string; seasonYear: number } | null
  currentLeader: { driverName: string; points: number } | null
  mostWins: { driverName: string; wins: number } | null
  topRookie: { driverName: string; position: number } | null
  driverChampion?: { driverName: string; points: number }
  teamChampion?: { teamName: string; points: number }
}

export interface AcademyPageData {
  hasData: boolean
  availableSeasons: number[]
  selectedSeason: number | null
  label: string
  status: 'IN_PROGRESS' | 'COMPLETED' | 'NOT_STARTED' | 'UNAVAILABLE'
  scheduledRounds: number
  completedRounds: number
  f1RoundsSchedule: number[]
  calendar: Array<{
    roundNumber: number
    f1RoundNumber: number
    completed: boolean
    winnerDriverName?: string
  }>
  historySeasons: Array<{
    seasonYear: number
    driverChampion?: { driverName: string; points: number }
    teamChampion?: { teamName: string; points: number }
  }>
  teams: AcademyPageTeamRow[]
  drivers: AcademyPageDriverRow[]
  highlights: AcademyPageHighlights
}

/**
 * Monta os dados públicos da página /academy. Nunca expõe seed, carModel, overall bruto
 * de simulação ou parâmetros internos de balanceamento.
 */
export function getAcademyPageData(
  academyState: AcademySeriesState | null | undefined,
  requestedSeason?: number | null,
): AcademyPageData {
  const configSchedule = ACADEMY_SERIES_CONFIG.f1RoundsSchedule || []
  const totalRounds = ACADEMY_SERIES_CONFIG.totalRounds || configSchedule.length || 12

  if (!academyState) {
    const calendar = configSchedule.map((f1Round, idx) => ({
      roundNumber: idx + 1,
      f1RoundNumber: f1Round,
      completed: false,
    }))
    return {
      hasData: false,
      availableSeasons: [],
      selectedSeason: null,
      label: ACADEMY_SERIES_CONFIG.label,
      status: 'UNAVAILABLE',
      scheduledRounds: totalRounds,
      completedRounds: 0,
      f1RoundsSchedule: configSchedule,
      calendar,
      historySeasons: [],
      teams: [],
      drivers: [],
      highlights: {
        lastCompletedSeason: null,
        reigningChampion: null,
        currentLeader: null,
        mostWins: null,
        topRookie: null,
      },
    }
  }

  // Coleta todas as temporadas conhecidas (processedSeasons + keys de seasons + currentSeasonYear)
  const seasonsKeys = Object.keys(academyState.seasons || {})
    .map(Number)
    .filter((n) => Number.isFinite(n))
  const seasonsSet = new Set<number>([...(academyState.processedSeasons || []), ...seasonsKeys])
  if (academyState.currentSeasonYear) {
    seasonsSet.add(academyState.currentSeasonYear)
  }
  const availableSeasons = Array.from(seasonsSet).sort((a, b) => b - a)

  if (availableSeasons.length === 0) {
    const calendar = configSchedule.map((f1Round, idx) => ({
      roundNumber: idx + 1,
      f1RoundNumber: f1Round,
      completed: false,
    }))
    return {
      hasData: false,
      availableSeasons: [],
      selectedSeason: null,
      label: ACADEMY_SERIES_CONFIG.label,
      status: 'NOT_STARTED',
      scheduledRounds: totalRounds,
      completedRounds: 0,
      f1RoundsSchedule: configSchedule,
      calendar,
      historySeasons: [],
      teams: [],
      drivers: [],
      highlights: {
        lastCompletedSeason: null,
        reigningChampion: null,
        currentLeader: null,
        mostWins: null,
        topRookie: null,
      },
    }
  }

  const selectedSeason =
    requestedSeason && academyState.seasons[String(requestedSeason)]
      ? requestedSeason
      : availableSeasons[0]
  const season = academyState.seasons[String(selectedSeason)]

  // Montar histórico de temporadas conhecidas
  const historySeasons = availableSeasons.map((year) => {
    const s = academyState.seasons[String(year)]
    return {
      seasonYear: year,
      driverChampion: s?.driverChampion
        ? { driverName: s.driverChampion.driverName, points: s.driverChampion.points }
        : undefined,
      teamChampion: s?.teamChampion
        ? { teamName: s.teamChampion.teamName, points: s.teamChampion.points }
        : undefined,
    }
  })

  // Se para o ano selecionado não houver season estruturada ainda
  if (!season) {
    const calendar = configSchedule.map((f1Round, idx) => ({
      roundNumber: idx + 1,
      f1RoundNumber: f1Round,
      completed: false,
    }))
    return {
      hasData: false,
      availableSeasons,
      selectedSeason,
      label: ACADEMY_SERIES_CONFIG.label,
      status: 'NOT_STARTED',
      scheduledRounds: totalRounds,
      completedRounds: 0,
      f1RoundsSchedule: configSchedule,
      calendar,
      historySeasons,
      teams: [],
      drivers: [],
      highlights: {
        lastCompletedSeason: academyState.processedSeasons?.[0] ?? null,
        reigningChampion: null,
        currentLeader: null,
        mostWins: null,
        topRookie: null,
      },
    }
  }

  // Calendário efetivo da temporada selecionada
  const completedRounds = (season.rounds || []).length
  const calendar = configSchedule.map((f1Round, idx) => {
    const roundNumber = idx + 1
    const roundRec = (season.rounds || []).find((r) => r.roundNumber === roundNumber)
    return {
      roundNumber,
      f1RoundNumber: f1Round,
      completed: Boolean(roundRec),
      winnerDriverName: roundRec?.winnerDriverName,
    }
  })

  const isCompleted =
    Boolean(season.isCompleted) ||
    Boolean(season.driverChampion) ||
    (completedRounds >= totalRounds && totalRounds > 0)
  const status: 'IN_PROGRESS' | 'COMPLETED' | 'NOT_STARTED' | 'UNAVAILABLE' =
    completedRounds === 0 && !isCompleted
      ? 'NOT_STARTED'
      : isCompleted
        ? 'COMPLETED'
        : 'IN_PROGRESS'

  const teamsRows: AcademyPageTeamRow[] = season.teamStandings.map((t) => {
    const info = season.teams.find((x) => x.teamId === t.teamId)
    return {
      teamId: t.teamId,
      teamName: t.teamName,
      teamCode: info?.teamCode || t.teamId,
      country: info?.country || '',
      countryCode: info?.countryCode || '',
      primaryColor: info?.primaryColor || '#e10600',
      secondaryColor: info?.secondaryColor || '#1a1a2e',
      logoUrl: info?.logoUrl,
      position: t.position,
      points: t.points,
      wins: t.wins,
      podiums: t.podiums,
    }
  })

  const driversRows: AcademyPageDriverRow[] = season.driverStandings.map((d) => ({
    driverId: d.driverId,
    driverName: d.driverName,
    teamId: d.teamId,
    teamName: d.teamName,
    position: d.position,
    points: d.points,
    wins: d.wins,
    podiums: d.podiums,
  }))

  const previousSeasonYear = availableSeasons.find((y) => y < (selectedSeason as number)) || null
  const previousSeason = previousSeasonYear
    ? academyState.seasons[String(previousSeasonYear)]
    : null
  const mostWinsDriver = [...driversRows].sort((a, b) => b.wins - a.wins)[0]
  // Guard: driversRegistry pode estar ausente em estados legados/dessincronizados
  // (ex.: pós-reconciliação do ledger). Sem o guard, driversRegistry[driverId]
  // derruba a página com "Cannot read properties of undefined". Entradas não
  // resolvíveis não são candidatas a destaque de novato, mas seguem listadas
  // normalmente em driversRows (a listagem principal da página).
  const driversRegistry = academyState.driversRegistry || {}
  const topRookieDriver = [...driversRows]
    .filter((d) => {
      const entry = driversRegistry[d.driverId]
      return (
        entry &&
        Array.isArray(entry.seasons) &&
        entry.seasons.filter((s) => s.wasRaceDriver).length === 1
      )
    })
    .sort((a, b) => a.position - b.position)[0]

  return {
    hasData: true,
    availableSeasons,
    selectedSeason,
    label: season.label,
    status,
    scheduledRounds: totalRounds,
    completedRounds,
    f1RoundsSchedule: configSchedule,
    calendar,
    historySeasons,
    teams: teamsRows,
    drivers: driversRows,
    highlights: {
      lastCompletedSeason: availableSeasons[0],
      reigningChampion: previousSeason?.driverChampion
        ? {
            driverName: previousSeason.driverChampion.driverName,
            seasonYear: previousSeason.seasonYear,
          }
        : null,
      currentLeader: driversRows[0]
        ? { driverName: driversRows[0].driverName, points: driversRows[0].points }
        : null,
      mostWins:
        mostWinsDriver && mostWinsDriver.wins > 0
          ? { driverName: mostWinsDriver.driverName, wins: mostWinsDriver.wins }
          : null,
      topRookie: topRookieDriver
        ? { driverName: topRookieDriver.driverName, position: topRookieDriver.position }
        : null,
      driverChampion: season.driverChampion
        ? { driverName: season.driverChampion.driverName, points: season.driverChampion.points }
        : undefined,
      teamChampion: season.teamChampion
        ? { teamName: season.teamChampion.teamName, points: season.teamChampion.points }
        : undefined,
    },
  }
}

export interface AcademyTeamProfileData {
  teamId: string
  teamName: string
  teamCode: string
  country: string
  primaryColor: string
  secondaryColor: string
  logoUrl?: string
  seasonYear: number
  position: number
  points: number
  solvencySummary: 'Solvência sólida' | 'Solvência equilibrada' | 'Solvência limitada' | ''
  roster: Array<{
    driverId: string
    driverName: string
    role: 'Titular' | 'Reserva'
    points: number
    position: number
  }>
  history: Array<{ seasonYear: number; position: number; points: number }>
  driversAcademyHistory: Record<string, AcademyDriverSeasonRecord[]>
}

export function getAcademyTeamProfile(
  academyState: AcademySeriesState | null | undefined,
  seasonYear: number,
  teamId: string,
): AcademyTeamProfileData | null {
  if (!academyState) return null
  const season = academyState.seasons[String(seasonYear)]
  if (!season) return null
  const team = season.teams.find((t) => t.teamId === teamId)
  const standing = season.teamStandings.find((t) => t.teamId === teamId)
  if (!team || !standing) return null

  const roster = [
    { id: team.driver1Id, role: 'Titular' as const },
    { id: team.driver2Id, role: 'Titular' as const },
    ...(team.reserveDriverId ? [{ id: team.reserveDriverId, role: 'Reserva' as const }] : []),
  ].map((r) => {
    const st = season.driverStandings.find((d) => d.driverId === r.id)
    return {
      driverId: r.id,
      driverName: st?.driverName || r.id,
      role: r.role,
      points: st?.points || 0,
      position: st?.position || 0,
    }
  })

  // Guarda de estado legado: processedSeasons pode faltar em carreiras antigas.
  const history = (academyState.processedSeasons || [])
    .slice()
    .sort((a, b) => a - b)
    .map((y) => academyState.seasons[String(y)])
    .filter((s) => s.teamStandings.some((t) => t.teamId === teamId))
    .map((s) => {
      const st = s.teamStandings.find((t) => t.teamId === teamId) as AcademyTeamStanding
      return { seasonYear: s.seasonYear, position: st.position, points: st.points }
    })

  // Guard: driversRegistry/entrada do piloto podem não existir (estado legado);
  // mantém o piloto no perfil com histórico vazio em vez de crashar.
  const profileDriversRegistry = academyState.driversRegistry || {}
  const driversAcademyHistory: Record<string, AcademyDriverSeasonRecord[]> = {}
  for (const r of roster) {
    driversAcademyHistory[r.driverId] = profileDriversRegistry[r.driverId]?.seasons || []
  }

  const solvencyMap: Record<AcademySolvencyTier, AcademyTeamProfileData['solvencySummary']> = {
    STRONG: 'Solvência sólida',
    MEDIUM: 'Solvência equilibrada',
    LIMITED: 'Solvência limitada',
  }

  return {
    teamId: team.teamId,
    teamName: team.teamName,
    teamCode: team.teamCode,
    country: team.country,
    primaryColor: team.primaryColor,
    secondaryColor: team.secondaryColor,
    logoUrl: team.logoUrl,
    seasonYear,
    position: standing.position,
    points: standing.points,
    solvencySummary: solvencyMap[team.solvencyTier] || '',
    roster,
    history,
    driversAcademyHistory,
  }
}
