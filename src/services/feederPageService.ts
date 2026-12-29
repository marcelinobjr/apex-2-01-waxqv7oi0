/**
 * src/services/feederPageService.ts
 * APEX GP Manager 2.0 — CATEGORIAS-BASE-UI-02A
 * Serviço EXCLUSIVAMENTE DE LEITURA para a seção "Categorias de Base"
 * (Visão Geral + subpáginas F2 e F3).
 *
 * Regras obrigatórias desta delegação:
 * - Monta os dados das páginas a partir do estado PERSISTIDO
 *   (career_state.contracts_ledger.feederState / academyState);
 * - NUNCA recalcula, reprocessa ou simula resultados ao abrir a página;
 * - NUNCA grava no banco (nenhum PocketBase neste arquivo);
 * - NUNCA inventa valores: o que não está persistido vem como null/[] com flags
 *   explícitas (hasData, hasGrid, hasResults, teamStandingsAvailable...);
 * - Nenhum número de calendário fixado: F2/F3 vêm de FEEDER_SERIES_CONFIG
 *   (f1RoundsSchedule) e a Academy vem do f1RoundsSchedule EFETIVO da temporada,
 *   recebido por parâmetro pelo chamador (fonte: ACADEMY_SERIES_CONFIG).
 */
import { FEEDER_SERIES_CONFIG, type FeederTier } from '@/config/feederSeriesConfig'
export { FEEDER_SERIES_CONFIG, type FeederTier } from '@/config/feederSeriesConfig'
import type {
  FeederSeriesState,
  FeederRoundResult,
  FeederRoundResultEntry,
} from '@/services/feederSeriesService'
import { getAcademyPageData, type AcademySeriesState } from '@/services/academySeriesService'

// ---------------------------------------------------------------------------
// Tipos de leitura — Visão Geral
// ---------------------------------------------------------------------------

export type BaseCategoryId = 'F3' | 'F2' | 'ACADEMY'

export interface BaseCategoryProgress {
  id: BaseCategoryId
  label: string
  /** null = não navegável nesta fase (Academy entra na 2B) */
  href: string | null
  comingSoon: boolean
  /** existe estado persistido para a temporada atual */
  available: boolean
  seasonYear: number | null
  completedRounds: number
  scheduledRounds: number
  nextRounds: Array<{ roundNumber: number; f1RoundNumber: number }>
  driverLeader: { driverId: string; driverName: string; points: number } | null
  teamLeader: { teamId: string; teamName: string; points: number } | null
  driverChampion: { driverId: string; driverName: string; points: number } | null
  isCompleted: boolean
  lastResults: Array<{
    roundNumber: number
    f1RoundNumber: number | null
    winnerDriverName: string | null
    winnerDriverId: string | null
  }>
  /** null = rodada da F1 não informada / categoria sem configuração */
  racesOnSelectedF1Round: boolean | null
}

export interface BaseCategoriesOverviewData {
  seasonYear: number | null
  selectedF1Round: number | null
  categories: BaseCategoryProgress[]
  categoriesWithoutRaceThisRound: BaseCategoryId[]
}

// ---------------------------------------------------------------------------
// Tipos de leitura — Subpágina de categoria (F2/F3)
// ---------------------------------------------------------------------------

export interface FeederCategoryCalendarEntry {
  roundNumber: number
  f1RoundNumber: number
  completed: boolean
  winnerDriverName: string | null
  winnerDriverId: string | null
}

export interface FeederCategoryStandingRow {
  position: number
  driverId: string
  driverName: string
  points: number
  wins: number
  podiums: number
  racesCount: number
  promotedTo?: string
}

export interface FeederRoundClassification {
  roundNumber: number
  f1RoundNumber: number
  entries: FeederRoundResultEntry[]
}

export interface FeederHistorySeasonRow {
  seasonYear: number
  driverChampion: { driverId: string; driverName: string; points: number } | null
  /** reconstruído EXCLUSIVAMENTE de historyByDriver (persistido) */
  topDrivers: FeederCategoryStandingRow[]
}

export interface FeederCategoryPageData {
  tier: FeederTier
  label: string
  seasonYear: number | null
  hasData: boolean
  hasGrid: boolean
  hasResults: boolean
  isCompleted: boolean
  availableSeasons: number[]
  selectedSeason: number | null
  completedRounds: number
  scheduledRounds: number
  calendar: FeederCategoryCalendarEntry[]
  standings: FeederCategoryStandingRow[]
  /** F2/F3 não persistem campeonato de equipes — sempre false aqui */
  teamStandingsAvailable: boolean
  /** classificações completas por etapa (somente temporada atual persistida) */
  roundClassifications: FeederRoundClassification[]
  historySeasons: FeederHistorySeasonRow[]
  driverChampion: { driverId: string; driverName: string; points: number } | null
}

// ---------------------------------------------------------------------------
// Estado Academy em forma estrutural mínima (evita dependência de runtime)
// ---------------------------------------------------------------------------

export interface AcademyRoundRecordLike {
  roundNumber: number
  f1RoundNumber?: number
  winnerDriverId?: string
  winnerDriverName?: string
  podiumDriverIds?: string[]
}

export interface AcademyStateLike {
  currentSeasonYear?: number
  processedSeasons?: number[]
  seasons?: Record<
    string,
    {
      seasonYear: number
      driverStandings?: Array<{
        position: number
        driverId: string
        driverName: string
        points: number
      }>
      teamStandings?: Array<{ position: number; teamId: string; teamName: string; points: number }>
      rounds?: AcademyRoundRecordLike[]
      isCompleted?: boolean
      driverChampion?: { driverId?: string; driverName: string; points: number }
    }
  >
}

// ---------------------------------------------------------------------------
// Helpers internos (puros, somente leitura)
// ---------------------------------------------------------------------------

function emptyCategoryPage(tier: FeederTier): FeederCategoryPageData {
  return {
    tier,
    label: FEEDER_SERIES_CONFIG.tiers[tier].name,
    seasonYear: null,
    hasData: false,
    hasGrid: false,
    hasResults: false,
    isCompleted: false,
    availableSeasons: [],
    selectedSeason: null,
    completedRounds: 0,
    scheduledRounds: FEEDER_SERIES_CONFIG.tiers[tier].f1RoundsSchedule.length,
    calendar: [],
    standings: [],
    teamStandingsAvailable: false,
    roundClassifications: [],
    historySeasons: [],
    driverChampion: null,
  }
}

function toStandingRow(item: {
  position: number
  driverId: string
  driverName: string
  points: number
  wins: number
  podiums: number
  racesCount?: number
  promotedTo?: string
}): FeederCategoryStandingRow {
  return {
    position: item.position,
    driverId: item.driverId,
    driverName: item.driverName,
    points: item.points,
    wins: item.wins,
    podiums: item.podiums,
    racesCount: item.racesCount ?? 0,
    promotedTo: item.promotedTo,
  }
}

function sortStandings(standings: FeederCategoryStandingRow[]): FeederCategoryStandingRow[] {
  return [...standings].sort(
    (a, b) =>
      a.position - b.position || b.points - a.points || a.driverName.localeCompare(b.driverName),
  )
}

/**
 * Reconstrói a classificação de uma temporada passada EXCLUSIVAMENTE do
 * historyByDriver persistido — sem recalcular nada.
 */
function buildHistoryLeaders(
  feederState: FeederSeriesState,
  tier: FeederTier,
  year: number,
): FeederCategoryStandingRow[] {
  const rows: FeederCategoryStandingRow[] = []
  const historyMap = feederState.historyByDriver || {}
  const driversRegistry = feederState.driversRegistry || {}

  for (const [driverId, historyList] of Object.entries(historyMap)) {
    if (!Array.isArray(historyList)) continue
    const h = historyList.find((x) => x.seasonYear === year && x.tier === tier)
    if (!h) continue
    const driverName = driversRegistry[driverId]?.driverName || driverId
    rows.push(
      toStandingRow({
        position: h.position,
        driverId,
        driverName,
        points: h.points,
        wins: h.wins,
        podiums: h.podiums,
        promotedTo: h.promotedTo,
      }),
    )
  }
  return sortStandings(rows)
}

// ---------------------------------------------------------------------------
// Subpágina de categoria (F2/F3) — somente leitura
// ---------------------------------------------------------------------------

export function getFeederPageData(
  feederState: FeederSeriesState | null | undefined,
  tier: FeederTier,
  options?: { seasonYear?: number | null },
): FeederCategoryPageData {
  const tierCfg = FEEDER_SERIES_CONFIG.tiers[tier]
  const schedule = tierCfg.f1RoundsSchedule

  if (!feederState) return emptyCategoryPage(tier)

  const currentYear = feederState.currentSeasonYear ?? null
  const processed = [...(feederState.processedSeasons || [])].sort((a, b) => b - a)
  const availableSeasons = Array.from(
    new Set<number>([...processed, ...(currentYear != null ? [currentYear] : [])]),
  ).sort((a, b) => b - a)

  const requested = options?.seasonYear ?? null
  const selectedSeason =
    requested != null && availableSeasons.includes(requested)
      ? requested
      : (currentYear ?? availableSeasons[0] ?? null)

  if (selectedSeason == null) {
    const empty = emptyCategoryPage(tier)
    empty.availableSeasons = availableSeasons
    return empty
  }

  const isCurrent = selectedSeason === currentYear
  const tierState = feederState.tiers?.[tier]
  const championFor = (year: number) => feederState.champions?.[year]?.[tier] ?? null

  // ---- Temporada atual: dados vivos do tierState -------------------------
  if (isCurrent && tierState) {
    const roundResults = tierState.roundResults || []
    const standings = sortStandings((tierState.standings || []).map(toStandingRow))
    // FEEDER-ROUNDS-COUNT-01 (12/11/2026): `roundResults` acumula as etapas de TODAS as
    // temporadas. Contar a lista inteira fazia o F3 exibir 11 etapas de 10 — e o calendário
    // marcava como "completada" toda etapa cujo número fosse menor que esse total, inclusive
    // as que ainda não foram disputadas. Além de errado, isso escondia o avanço real.
    const rodadasDoAno = roundResults.filter((r) => r.seasonYear === selectedSeason)
    const completedFromResults = rodadasDoAno.length
    const completedRounds = Math.max(tierState.currentRound || 0, completedFromResults)

    const calendar: FeederCategoryCalendarEntry[] = schedule.map((f1Round, idx) => {
      // Busca a etapa da TEMPORADA CORRENTE, não uma homônima de ano anterior.
      const rr = rodadasDoAno.find((r) => r.roundNumber === idx + 1)
      return {
        roundNumber: idx + 1,
        f1RoundNumber: f1Round,
        completed: Boolean(rr),
        winnerDriverName: rr?.winnerDriverName ?? null,
        winnerDriverId: rr?.winnerDriverId ?? null,
      }
    })

    // FEEDER-CLASSIFICATIONS-SEASON-01 (12/11/2026): aqui a lista saía de `roundResults`
    // INTEIRO, que guarda 2026 e 2027 juntos. A tela "Resultados Detalhados por Etapa" mostrava
    // as etapas de 2026 misturadas com as de 2027 (Etapa #10, #9...) mesmo com a temporada
    // selecionada em 2027 — exatamente o "etapas completadas com pilotos antigos" relatado.
    // Só a temporada selecionada entra.
    const roundClassifications: FeederRoundClassification[] = [...rodadasDoAno]
      .sort((a, b) => b.roundNumber - a.roundNumber)
      .map((r: FeederRoundResult) => ({
        roundNumber: r.roundNumber,
        f1RoundNumber: r.f1RoundNumber,
        entries: r.results || [],
      }))

    const persistedChampion = championFor(selectedSeason)
    const driverChampion =
      persistedChampion ??
      (tierState.isCompleted && standings[0]
        ? {
            driverId: standings[0].driverId,
            driverName: standings[0].driverName,
            points: standings[0].points,
          }
        : null)

    const historySeasons = getFeederHistorySeasons(feederState, tier, selectedSeason)

    return {
      tier,
      label: tierCfg.name,
      seasonYear: selectedSeason,
      hasData: true,
      hasGrid: (tierState.gridDriverIds || []).length > 0 || standings.length > 0,
      hasResults: completedFromResults > 0,
      isCompleted: Boolean(tierState.isCompleted),
      availableSeasons,
      selectedSeason,
      completedRounds,
      scheduledRounds: schedule.length,
      calendar,
      standings,
      teamStandingsAvailable: false,
      roundClassifications,
      historySeasons,
      driverChampion,
    }
  }

  // ---- Temporada histórica: champions + historyByDriver persistidos ------
  if (isCurrent && !tierState) {
    // Temporada corrente sem tier materializado ainda (carreira nova): vazio honesto
    return {
      ...emptyCategoryPage(tier),
      seasonYear: selectedSeason,
      availableSeasons,
      selectedSeason,
      hasData: false,
    }
  }

  const champion = championFor(selectedSeason)
  const topDrivers = buildHistoryLeaders(feederState, tier, selectedSeason)
  const historySeasons = getFeederHistorySeasons(feederState, tier, selectedSeason)

  return {
    tier,
    label: tierCfg.name,
    seasonYear: selectedSeason,
    hasData: Boolean(champion) || topDrivers.length > 0,
    hasGrid: topDrivers.length > 0,
    hasResults: Boolean(champion),
    isCompleted: Boolean(champion),
    availableSeasons,
    selectedSeason,
    completedRounds: champion ? schedule.length : 0,
    scheduledRounds: schedule.length,
    calendar: schedule.map((f1Round, idx) => ({
      roundNumber: idx + 1,
      f1RoundNumber: f1Round,
      completed: Boolean(champion),
      winnerDriverName: null,
      winnerDriverId: null,
    })),
    standings: topDrivers,
    teamStandingsAvailable: false,
    roundClassifications: [],
    historySeasons,
    driverChampion: champion,
  }
}

/** Temporadas anteriores concluídas (persistidas em champions/historyByDriver). */
export function getFeederHistorySeasons(
  feederState: FeederSeriesState | null | undefined,
  tier: FeederTier,
  excludeSeasonYear?: number | null,
): FeederHistorySeasonRow[] {
  if (!feederState) return []
  const years = new Set<number>([
    ...(feederState.processedSeasons || []),
    ...Object.keys(feederState.champions || {}).map(Number),
  ])
  return Array.from(years)
    .filter((y) => excludeSeasonYear == null || y !== excludeSeasonYear)
    .sort((a, b) => b - a)
    .map((y) => ({
      seasonYear: y,
      driverChampion: feederState.champions?.[y]?.[tier] ?? null,
      topDrivers: buildHistoryLeaders(feederState, tier, y),
    }))
}

// ---------------------------------------------------------------------------
// Visão Geral — somente leitura
// ---------------------------------------------------------------------------

function buildFeederProgress(
  tier: FeederTier,
  feederState: FeederSeriesState | null | undefined,
  seasonYear: number | null,
): BaseCategoryProgress {
  const tierCfg = FEEDER_SERIES_CONFIG.tiers[tier]
  const schedule = tierCfg.f1RoundsSchedule
  const base: BaseCategoryProgress = {
    id: tier,
    label: tierCfg.name,
    href: `/categorias-base/${tier.toLowerCase()}`,
    comingSoon: false,
    available: false,
    seasonYear,
    completedRounds: 0,
    scheduledRounds: schedule.length,
    nextRounds: [],
    driverLeader: null,
    teamLeader: null,
    driverChampion: null,
    isCompleted: false,
    lastResults: [],
    racesOnSelectedF1Round: null,
  }

  if (!feederState || seasonYear == null || seasonYear !== feederState.currentSeasonYear) {
    return base
  }

  const tierState = feederState.tiers?.[tier]
  if (!tierState) return base

  const standings = sortStandings((tierState.standings || []).map(toStandingRow))
  // FEEDER-ROUNDS-COUNT-01 (12/11/2026): `roundResults` acumula etapas de TODAS as temporadas
  // (2026 e 2027 na mesma lista), então usar `roundResults.length` inflava a contagem — o F3
  // aparecia com 11 etapas concluídas de 10, ou seja "temporada completa" no meio do ano.
  // A contagem correta é só a da temporada atual.
  const roundResults = tierState.roundResults || []
  const rodadasDoAno = roundResults.filter((r) => r.seasonYear === seasonYear)
  const completedRounds = Math.max(tierState.currentRound || 0, rodadasDoAno.length)
  const leader = standings[0] ?? null
  const champion = tierState.isCompleted
    ? (feederState.champions?.[seasonYear]?.[tier] ?? null)
    : null

  return {
    ...base,
    available:
      (tierState.gridDriverIds || []).length > 0 || standings.length > 0 || roundResults.length > 0,
    completedRounds,
    nextRounds: schedule
      .slice(completedRounds)
      .map((f1Round, idx) => ({ roundNumber: completedRounds + idx + 1, f1RoundNumber: f1Round })),
    driverLeader: leader
      ? { driverId: leader.driverId, driverName: leader.driverName, points: leader.points }
      : null,
    driverChampion: champion,
    isCompleted: Boolean(tierState.isCompleted),
    lastResults: [...roundResults]
      .sort((a, b) => b.roundNumber - a.roundNumber)
      .slice(0, 3)
      .map((r) => ({
        roundNumber: r.roundNumber,
        f1RoundNumber: r.f1RoundNumber,
        winnerDriverName: r.winnerDriverName ?? null,
        winnerDriverId: r.winnerDriverId ?? null,
      })),
  }
}

function buildAcademyProgress(
  academyState: AcademyStateLike | null | undefined,
  seasonYear: number | null,
  schedule: number[],
): BaseCategoryProgress {
  const base: BaseCategoryProgress = {
    id: 'ACADEMY',
    label: 'F1 Academy',
    href: '/categorias-base/academy',
    comingSoon: false,
    available: false,
    seasonYear,
    completedRounds: 0,
    scheduledRounds: schedule.length,
    nextRounds: [],
    driverLeader: null,
    teamLeader: null,
    driverChampion: null,
    isCompleted: false,
    lastResults: [],
    racesOnSelectedF1Round: null,
  }

  if (!academyState) return base

  const targetYear =
    (seasonYear != null && academyState.seasons?.[String(seasonYear)] && seasonYear) ||
    academyState.currentSeasonYear ||
    (academyState.processedSeasons || []).slice().sort((a, b) => b - a)[0] ||
    null

  if (targetYear == null) return base

  const record = academyState.seasons?.[String(targetYear)]
  if (!record) return base

  const driverStandings = [...(record.driverStandings || [])].sort(
    (a, b) => a.position - b.position,
  )
  const teamStandings = [...(record.teamStandings || [])].sort((a, b) => a.position - b.position)
  const completedRounds = (record.rounds || []).length
  const leader = driverStandings[0] ?? null
  const lastResults = (record.rounds || [])
    .slice(-3)
    .reverse()
    .map((r: AcademyRoundRecordLike) => ({
      roundNumber: r.roundNumber,
      f1RoundNumber: r.f1RoundNumber ?? null,
      winnerDriverName: r.winnerDriverName ?? null,
      winnerDriverId: r.winnerDriverId ?? null,
    }))

  return {
    ...base,
    available: true,
    seasonYear: targetYear,
    completedRounds,
    nextRounds: schedule
      .slice(completedRounds)
      .map((f1Round, idx) => ({ roundNumber: completedRounds + idx + 1, f1RoundNumber: f1Round })),
    driverLeader: leader
      ? { driverId: leader.driverId, driverName: leader.driverName, points: leader.points }
      : null,
    teamLeader: teamStandings[0]
      ? {
          teamId: teamStandings[0].teamId,
          teamName: teamStandings[0].teamName,
          points: teamStandings[0].points,
        }
      : null,
    driverChampion: record.driverChampion
      ? {
          driverId: record.driverChampion.driverId || '',
          driverName: record.driverChampion.driverName,
          points: record.driverChampion.points,
        }
      : null,
    isCompleted: Boolean(record.isCompleted) || Boolean(record.driverChampion),
    lastResults,
  }
}

/**
 * Monta a Visão Geral da seção Categorias de Base a partir do estado persistido.
 * `academyF1RoundsSchedule`: calendário EFETIVO da Academy da temporada
 * (fonte canônica: ACADEMY_SERIES_CONFIG.f1RoundsSchedule no chamador).
 */
export function getBaseCategoriesOverview(params: {
  feederState?: FeederSeriesState | null
  academyState?: AcademyStateLike | null
  academyF1RoundsSchedule?: number[]
  selectedF1Round?: number | null
}): BaseCategoriesOverviewData {
  const { feederState, academyState } = params
  const academySchedule = [...(params.academyF1RoundsSchedule || [])].sort((a, b) => a - b)

  const seasonYear = feederState?.currentSeasonYear ?? academyState?.currentSeasonYear ?? null

  // CHALLENGER-MERGE-02 (28/12/2026) — A ACADEMY ENTRA SÓ SE HOUVER ESTADO.
  //
  // O dono tirou a categoria das Categorias de Base: "pode remover a f1 academy
  // da categoria de base e renomeá-la para challenger e deixar na página
  // challenger". Como ela agora é a APEX Challenger e vive em /challenger, esta
  // visão não a lista — o chamador passa `academyState = null`.
  //
  // A construção continua existindo porque as suítes de teste desta tela e o
  // histórico a usam quando o estado é informado; sem estado, nada é montado.
  const categories: BaseCategoryProgress[] = [
    buildFeederProgress('F3', feederState, seasonYear),
    buildFeederProgress('F2', feederState, seasonYear),
    ...(academyState ? [buildAcademyProgress(academyState, seasonYear, academySchedule)] : []),
  ]

  // Rodada F1 padrão: a próxima etapa agendada mais próxima entre as categorias
  let defaultRound: number | null = null
  for (const c of categories) {
    const next = c.nextRounds[0]?.f1RoundNumber
    if (next != null && (defaultRound == null || next < defaultRound)) defaultRound = next
  }
  const selectedF1Round = params.selectedF1Round != null ? params.selectedF1Round : defaultRound

  if (selectedF1Round != null) {
    for (const c of categories) {
      const schedule =
        c.id === 'ACADEMY'
          ? academySchedule
          : FEEDER_SERIES_CONFIG.tiers[c.id as FeederTier].f1RoundsSchedule
      c.racesOnSelectedF1Round = schedule.includes(selectedF1Round)
    }
  }

  const categoriesWithoutRaceThisRound =
    selectedF1Round == null
      ? []
      : categories.filter((c) => c.racesOnSelectedF1Round === false).map((c) => c.id)

  return { seasonYear, selectedF1Round, categories, categoriesWithoutRaceThisRound }
}

// ---------------------------------------------------------------------------
// Adaptador da F1 Academy para a interface de categoria de base
// ---------------------------------------------------------------------------

export interface AcademyCategoryPageDataAdapter {
  tier: 'academy'
  tierName: string
  label: string
  status: 'IN_PROGRESS' | 'COMPLETED' | 'NOT_STARTED' | 'UNAVAILABLE'
  hasData: boolean
  scheduledRounds: number
  completedRounds: number
  selectedSeason: number | null
  availableSeasons: number[]
  calendar: Array<{
    roundNumber: number
    f1RoundNumber: number
    completed: boolean
    winnerDriverName?: string
  }>
  drivers: Array<{
    driverId: string
    driverName: string
    teamId: string
    teamName: string
    position: number
    points: number
    wins: number
    podiums: number
  }>
  teams: Array<{
    teamId: string
    teamName: string
    teamCode: string
    country: string
    primaryColor: string
    secondaryColor: string
    position: number
    points: number
    wins: number
    podiums: number
  }>
  historySeasons: Array<{
    seasonYear: number
    driverChampion?: { driverName: string; points: number }
    teamChampion?: { teamName: string; points: number }
  }>
  driverChampion: { driverName: string; points: number } | null
}

export function getAcademyCategoryPageData(
  academyState: AcademySeriesState | null | undefined,
  requestedSeason?: number | null,
): AcademyCategoryPageDataAdapter {
  const pageData = getAcademyPageData(academyState, requestedSeason)
  return {
    tier: 'academy',
    tierName: 'F1 Academy',
    label: pageData.label,
    status: pageData.status,
    hasData: pageData.hasData,
    scheduledRounds: pageData.scheduledRounds,
    completedRounds: pageData.completedRounds,
    selectedSeason: pageData.selectedSeason,
    availableSeasons: pageData.availableSeasons,
    calendar: pageData.calendar,
    drivers: pageData.drivers,
    teams: pageData.teams,
    historySeasons: pageData.historySeasons,
    driverChampion: pageData.highlights.driverChampion ?? null,
  }
}

// ---------------------------------------------------------------------------
// Adaptação canônica para a Visão Geral
// ---------------------------------------------------------------------------

export interface FeederOverviewCategorySummary {
  tier: 'f2' | 'f3' | 'academy'
  tierLabel: string
  label: string
  href: string
  link: string
  completedRounds: number
  scheduledRounds: number
  driverLeader: { driverId: string; driverName: string; points: number; wins?: number } | null
  teamLeader: { teamId: string; teamName: string; points: number } | null
  isCompleted: boolean
  champion: { driverId: string; driverName: string; points: number } | null
  nextF1Round: number | null
  racesThisF1Round: boolean
}

export interface FeederOverviewData {
  seasonYear: number | null
  selectedSeason: number | null
  availableSeasons: number[]
  hasData: boolean
  currentF1Round: number | null
  categories: FeederOverviewCategorySummary[]
  recentResults: Array<{
    tier: 'f2' | 'f3' | 'academy'
    tierLabel: string
    categoryLabel: string
    roundNumber: number
    f1RoundNumber: number | null
    winnerDriverName: string | null
    winnerTeamName?: string | null
  }>
  nextEvents: Array<{
    tier: 'f2' | 'f3' | 'academy'
    tierLabel: string
    categoryLabel: string
    roundNumber: number
    f1RoundNumber: number
  }>
}

/**
 * Monta os dados consolidados para a página FeederOverviewPage e suítes de teste.
 * É puramente de leitura e determinística sobre os estados informados.
 */
export function getFeederOverviewData(
  feederState?: FeederSeriesState | null,
  academyState?: unknown | null,
  options?: { currentF1Round?: number | null; academySchedule?: number[] },
): FeederOverviewData {
  const acadSched = options?.academySchedule || [2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24]
  const currentF1Round = options?.currentF1Round ?? 1

  // Normaliza academyStateLike
  const anyAcad = academyState as any
  const normalizedAcad: AcademyStateLike | null = anyAcad
    ? {
        currentSeasonYear: anyAcad.currentSeasonYear ?? anyAcad.currentSeason?.seasonYear,
        processedSeasons: anyAcad.processedSeasons || [],
        seasons:
          anyAcad.seasons ||
          (anyAcad.currentSeason
            ? {
                [String(anyAcad.currentSeason.seasonYear)]: {
                  seasonYear: anyAcad.currentSeason.seasonYear,
                  driverStandings: anyAcad.currentSeason.driverStandings,
                  teamStandings: anyAcad.currentSeason.teamStandings,
                  rounds: anyAcad.currentSeason.rounds,
                  isCompleted: anyAcad.currentSeason.isCompleted,
                  driverChampion: anyAcad.currentSeason.driverChampion,
                },
              }
            : undefined),
      }
    : null

  const rawOverview = getBaseCategoriesOverview({
    feederState,
    academyState: normalizedAcad,
    academyF1RoundsSchedule: acadSched,
    selectedF1Round: currentF1Round,
  })

  const categories: FeederOverviewCategorySummary[] = rawOverview.categories.map((c) => {
    const tier = c.id === 'F2' ? 'f2' : c.id === 'F3' ? 'f3' : 'academy'
    const link = `/categorias-base/${tier}`
    return {
      tier,
      tierLabel: c.label,
      label: c.label,
      href: link,
      link,
      completedRounds: c.completedRounds,
      scheduledRounds: c.scheduledRounds,
      driverLeader: c.driverLeader ? { ...c.driverLeader } : null,
      teamLeader: c.teamLeader,
      isCompleted: c.isCompleted,
      champion: c.driverChampion,
      nextF1Round: c.nextRounds[0]?.f1RoundNumber ?? null,
      racesThisF1Round: Boolean(c.racesOnSelectedF1Round),
    }
  })

  const recentResults: FeederOverviewData['recentResults'] = []
  const nextEvents: FeederOverviewData['nextEvents'] = []

  const availableSeasonsSet = new Set<number>()
  if (feederState?.currentSeasonYear) availableSeasonsSet.add(feederState.currentSeasonYear)
  if (feederState?.processedSeasons) {
    feederState.processedSeasons.forEach((y) => availableSeasonsSet.add(y))
  }
  if (normalizedAcad?.currentSeasonYear) availableSeasonsSet.add(normalizedAcad.currentSeasonYear)
  if (normalizedAcad?.processedSeasons) {
    normalizedAcad.processedSeasons.forEach((y) => availableSeasonsSet.add(y))
  }
  if (normalizedAcad?.seasons) {
    Object.keys(normalizedAcad.seasons).forEach((y) => {
      const n = Number(y)
      if (Number.isFinite(n)) availableSeasonsSet.add(n)
    })
  }
  const availableSeasons = Array.from(availableSeasonsSet).sort((a, b) => b - a)

  for (const c of rawOverview.categories) {
    const tier = c.id === 'F2' ? 'f2' : c.id === 'F3' ? 'f3' : 'academy'
    for (const r of c.lastResults) {
      recentResults.push({
        tier,
        tierLabel: c.label,
        categoryLabel: c.label,
        roundNumber: r.roundNumber,
        f1RoundNumber: r.f1RoundNumber,
        winnerDriverName: r.winnerDriverName,
        winnerTeamName: null,
      })
    }
    for (const nr of c.nextRounds.slice(0, 2)) {
      nextEvents.push({
        tier,
        tierLabel: c.label,
        categoryLabel: c.label,
        roundNumber: nr.roundNumber,
        f1RoundNumber: nr.f1RoundNumber,
      })
    }
  }

  nextEvents.sort((a, b) => a.f1RoundNumber - b.f1RoundNumber)

  const hasData =
    categories.some((c) => c.completedRounds > 0 || c.driverLeader != null) ||
    recentResults.length > 0

  return {
    seasonYear: rawOverview.seasonYear,
    selectedSeason: rawOverview.seasonYear,
    availableSeasons,
    hasData,
    currentF1Round,
    categories,
    recentResults,
    nextEvents,
  }
}
