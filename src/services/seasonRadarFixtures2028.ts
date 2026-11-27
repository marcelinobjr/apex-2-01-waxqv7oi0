/**
 * APEX-SEASON-RADAR-01 — FASE B: FIXTURES DE TESTE determinísticas para o
 * Radar da Temporada (2028).
 *
 * REGRAS INEGOCIÁVEIS:
 *  - NADA aqui lê ou escreve no PocketBase. A carreira real (dz6x70tw5ce3vbr)
 *    NUNCA é tocada — não há import de pb/client neste arquivo.
 *  - Identidades CANÔNICAS do jogo: equipes `team_XXXX` (game.ts) e pilotos
 *    resolvidos por findCanonicalDriver() (driver_XXXX / pil_XXXX). Nenhum nome
 *    ou equipe inventado fora do catálogo canônico.
 *  - Grid 2028 = 11 equipes canônicas × 2 titulares = 22 pilotos (mesmo grid da
 *    regularização da Etapa 4B; Audi = team_0006 é a equipe do jogador, SEM
 *    decisão automática lá — aqui é só fixture visual).
 *  - Determinístico: mesmo seed ⇒ mesmos números (LCCG determinístico do projeto).
 *  - Toda tela consumindo fixture exibe o badge "DADOS DE TESTE".
 */

import { createDeterministicRng, hashString32 } from '@/services/rookieGenerationService'
import { findCanonicalDriver, teams as allTeams } from '@/data/game'
import {
  assessRadarTrend,
  buildRadarSeasonView,
  RADAR_METHODOLOGY_VERSION,
  type RadarDriver,
  type RadarDriverStatus,
  type RadarSeasonMeta,
  type RadarSeasonPreview,
  type RadarSubjectRound,
  type RadarTeam,
  type RadarSeasonView,
} from '@/services/seasonRadarProjection'

export const RADAR_FIXTURE_SEED = 'APEX-SEASON-RADAR-01::2028::v1'
export const RADAR_FIXTURE_YEAR = 2028

const PLAYER_TEAM_ID = 'team_0006' // Audi — equipe canônica do jogador

/** Grid 2028 canônico (11 equipes × 2 titulares) — mesmas identidades da 4B. */
const FIXTURE_GRID_2028: Record<string, [string, string]> = {
  team_0004: ['driver_0001', 'driver_0008'], // Red Bull: Verstappen / Piastri
  team_0002: ['driver_0002', 'driver_0018'], // McLaren: Norris / Bearman
  team_0003: ['driver_0003', 'driver_0004'], // Ferrari: Leclerc / Sainz
  team_0001: ['driver_0005', 'driver_0006'], // Mercedes: Hamilton / Russell
  team_0005: ['driver_0007', 'driver_0026'], // Aston Martin: Pérez / Colapinto
  team_0006: ['driver_0009', 'driver_0010'], // Audi (jogador): Palou / Antonelli
  team_0019: ['driver_0011', 'driver_0012'], // Toyota: Câmara / Bortoleto
  team_0008: ['driver_0013', 'driver_0017'], // Racing Bulls: Hadjar / Lawson
  team_0009: ['driver_0014', 'driver_0015'], // Haas: Ocon / Gasly
  team_0010: ['driver_0016', 'driver_0020'], // Alpine: Tsunoda / Vandoorne
  team_0007: ['driver_0021', 'driver_0022'], // Williams: Sargeant / Bottas
}

export interface RadarFixtureMark {
  isTestFixture: true
  fixtureSeed: string
  fixtureVersion: string
  generatedAtIso: string
}

interface FixtureDriverSeed {
  id: string
  teamId: string
  status: RadarDriverStatus
  previousTeamId?: string
  /** peso 0–1 de força relativa para a projeção determinística. */
  strength: number
}

function fixtureTitleCase(name: string): string {
  return name
}

function driverSeedStrength(id: string, orderInTeam: number): number {
  // Força relativa determinística: decaimento suave pela ordem canônica do ID,
  // com bônus para o titular 1 de cada equipe.
  const n = parseInt(id.replace(/\D/g, ''), 10) || 99
  const base = 1 - Math.min(0.75, (n - 1) * 0.018)
  return Math.max(0.18, Math.min(1, base + (orderInTeam === 0 ? 0.06 : 0)))
}

function buildFixtureDrivers(): FixtureDriverSeed[] {
  const out: FixtureDriverSeed[] = []
  for (const [teamId, pair] of Object.entries(FIXTURE_GRID_2028)) {
    pair.forEach((driverId, idx) => {
      let status: RadarDriverStatus = 'RETAINED'
      if (driverId === 'driver_0010' || driverId === 'driver_0011') status = 'ROOKIE'
      else if (driverId === 'driver_0017') status = 'RETURNING'
      else if (
        driverId === 'driver_0007' ||
        driverId === 'driver_0013' ||
        driverId === 'driver_0021'
      )
        status = 'TRANSFERRED'
      out.push({
        id: driverId,
        teamId,
        status,
        previousTeamId:
          status === 'TRANSFERRED'
            ? teamId === 'team_0005'
              ? 'team_0004'
              : teamId === 'team_0009'
                ? 'team_0010'
                : 'team_0002'
            : undefined,
        strength: driverSeedStrength(driverId, idx),
      })
    })
  }
  return out
}

function teamOf(id: string): { id: string; name: string; short: string; color: string } {
  const t = allTeams.find((x) => x.id === id)
  if (!t) throw new Error(`[RADAR-FIXTURE] equipe canônica ausente no catálogo: ${id}`)
  return { id: t.id, name: t.nome, short: t.codigo, color: t.corPrimaria }
}

/** Rótulo de status (UI) — textos do usuário. */
export const RADAR_STATUS_LABEL: Record<RadarDriverStatus, string> = {
  ROOKIE: 'Estreante',
  RETURNING: 'Retorno',
  TRANSFERRED: 'Mudou de equipe',
  RETAINED: 'Mesma equipe',
}

/** Rounds sprint do calendário aprovado da Academy/F1 (decisão do usuário). */
const SPRINT_ROUNDS = [2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24]
const TOTAL_ROUNDS = 24

/**
 * Gera a fixture completa 2028: meta, preview, equipes, pilotos, séries e a
 * RadarSeasonView pronta para a página. Mesmo seed ⇒ saída idêntica.
 */
export function buildSeasonRadarFixture2028(seasonYearOverride?: number): RadarSeasonView & {
  fixture: RadarFixtureMark
} {
  const year = seasonYearOverride ?? RADAR_FIXTURE_YEAR
  const rng = createDeterministicRng(RADAR_FIXTURE_SEED)

  // Rodadas disputadas: 8 GPs completos (≥3 ⇒ avaliação FINAL no semáforo).
  const roundsCompleted = 8
  const officialRoundsScored = roundsCompleted

  const driversSeeds = buildFixtureDrivers()
  const teamsSeeds = Object.keys(FIXTURE_GRID_2028)

  // ---- Projeção determinística (pré-temporada) ----
  interface Proj {
    driverId: string
    teamId: string
    driverPoints: number[]
    teamPoints: number[]
  }
  const projections = new Map<string, Proj>()
  for (const d of driversSeeds) {
    const rounds: number[] = []
    for (let r = 1; r <= TOTAL_ROUNDS; r++) {
      const base = d.strength * 16.5 * (0.55 + 0.9 * rng.next())
      const sprintBoost = SPRINT_ROUNDS.includes(r) ? base * 0.34 : 0
      rounds.push(Math.round((base + sprintBoost) * 10) / 10)
    }
    projections.set(d.id, {
      driverId: d.id,
      teamId: d.teamId,
      driverPoints: rounds,
      teamPoints: [],
    })
  }
  const teamProjections = new Map<string, number[]>()
  for (const teamId of teamsSeeds) {
    const pts = Array.from({ length: TOTAL_ROUNDS }, (_, i) =>
      driversSeeds
        .filter((d) => d.teamId === teamId)
        .reduce((acc, d) => acc + (projections.get(d.id)?.driverPoints[i] ?? 0), 0),
    )
    teamProjections.set(teamId, pts)
  }

  // ---- Realização por rodada (fixture): fator determinístico por sujeito ----
  const realizationFactor = (subjectId: string): number => {
    const h = hashString32(RADAR_FIXTURE_SEED + '::perf::' + subjectId)
    // 0.55 … 1.45 — histórias distintas: quem supera, quem fica no previsto, quem decepciona
    return 0.55 + ((h % 1000) / 1000) * 0.9
  }

  const teamSeriesMap = new Map<string, RadarSubjectRound[]>()
  const driverSeriesMap = new Map<string, RadarSubjectRound[]>()
  for (const teamId of teamsSeeds) {
    const rounds: RadarSubjectRound[] = []
    for (let r = 1; r <= TOTAL_ROUNDS; r++) {
      const expected = Math.round((teamProjections.get(teamId)?.[r - 1] ?? 0) * 10) / 10
      const disputed = r <= roundsCompleted
      rounds.push({
        round: r,
        expectedPoints: expected,
        actualPoints: disputed ? Math.round(expected * realizationFactor(teamId) * 10) / 10 : null,
      })
    }
    teamSeriesMap.set(teamId, rounds)
  }
  for (const d of driversSeeds) {
    // A chave da série é o ID CANÔNICO resolvido (pil_XXXX) — o mesmo que a
    // UI recebe em radarDrivers, para o join funcionar em buildRadarSeasonView.
    const canonId = findCanonicalDriver(d.id)?.id ?? d.id
    const rounds: RadarSubjectRound[] = []
    for (let r = 1; r <= TOTAL_ROUNDS; r++) {
      const expected = projections.get(d.id)?.driverPoints[r - 1] ?? 0
      const disputed = r <= roundsCompleted
      rounds.push({
        round: r,
        expectedPoints: Math.round(expected * 10) / 10,
        actualPoints: disputed ? Math.round(expected * realizationFactor(canonId) * 10) / 10 : null,
      })
    }
    driverSeriesMap.set(canonId, rounds)
  }

  // ---- Identidades canônicas na UI ----
  const radarTeams: RadarTeam[] = teamsSeeds.map((teamId) => {
    const t = teamOf(teamId)
    const proj = teamProjections.get(teamId) ?? []
    return {
      kind: 'team',
      id: t.id,
      name: t.name,
      short: t.short,
      color: t.color,
      isPlayerTeam: teamId === PLAYER_TEAM_ID,
      initialTeamId: t.id,
      initialTeamName: t.name,
      projectedPosition: 0,
      projectedSeasonPoints: Math.round(proj.reduce((a, b) => a + b, 0)),
    }
  })
  // posição projetada = ranking da projeção de temporada
  ;[...radarTeams]
    .sort((a, b) => b.projectedSeasonPoints - a.projectedSeasonPoints)
    .forEach((t, i) => {
      t.projectedPosition = i + 1
    })

  const radarDrivers: RadarDriver[] = driversSeeds.map((d) => {
    const canon = findCanonicalDriver(d.id)
    if (!canon) throw new Error(`[RADAR-FIXTURE] piloto canônico ausente: ${d.id}`)
    const proj = projections.get(d.id)
    const t = teamOf(d.teamId)
    return {
      kind: 'driver',
      id: canon.id,
      name: fixtureTitleCase(canon.nome),
      short: canon.sigla,
      nationality: canon.pais,
      status: d.status,
      previousTeamName: d.previousTeamId ? teamOf(d.previousTeamId).name : undefined,
      initialTeamId: t.id,
      initialTeamName: t.name,
      projectedPosition: 0,
      projectedSeasonPoints: Math.round((proj?.driverPoints ?? []).reduce((a, b) => a + b, 0)),
    }
  })
  ;[...radarDrivers]
    .sort((a, b) => b.projectedSeasonPoints - a.projectedSeasonPoints)
    .forEach((d, i) => {
      d.projectedPosition = i + 1
    })

  const meta: RadarSeasonMeta = {
    seasonYear: year,
    seasonLabel: `Temporada ${year}`,
    totalRounds: TOTAL_ROUNDS,
    sprintRounds: SPRINT_ROUNDS,
    roundsCompleted,
    officialRoundsScored,
    currentRound: roundsCompleted,
  }

  const preview: RadarSeasonPreview = {
    seasonYear: year,
    totalRounds: TOTAL_ROUNDS,
    sprintEventCount: SPRINT_ROUNDS.length,
    sprintRounds: SPRINT_ROUNDS,
    previousChampions: [
      { year: year - 2, title: 'PILOTOS', subject: 'Campeão da temporada ' + (year - 2) },
      { year: year - 1, title: 'PILOTOS', subject: 'Campeão da temporada ' + (year - 1) },
      { year: year - 1, title: 'CONSTRUTORES', subject: 'Equipe campeã de ' + (year - 1) },
    ],
    titleFavorites: [...radarTeams]
      .sort((a, b) => b.projectedSeasonPoints - a.projectedSeasonPoints)
      .slice(0, 2)
      .map((t) => ({
        kind: 'team' as const,
        name: t.name,
        rationale: `Maior pontuação projetada (${t.projectedSeasonPoints} pts)`,
      })),
    outsiders: [...radarTeams]
      .sort((a, b) => b.projectedSeasonPoints - a.projectedSeasonPoints)
      .slice(4, 6)
      .map((t) => ({
        kind: 'team' as const,
        name: t.name,
        rationale: 'Faixa intermediária alta — potencial de surpresa',
      })),
    transfers: radarDrivers
      .filter((d) => d.status === 'TRANSFERRED')
      .map((d) => ({
        driver: d.name,
        fromTeam: d.previousTeamName ?? '—',
        toTeam: d.initialTeamName,
      })),
    rookies: radarDrivers.filter((d) => d.status === 'ROOKIE').map((d) => d.name),
    returningDrivers: radarDrivers.filter((d) => d.status === 'RETURNING').map((d) => d.name),
    newOrReplacedTeams: [],
    playerTeamExpectation: (() => {
      const t = radarTeams.find((x) => x.id === PLAYER_TEAM_ID)!
      return {
        teamName: t.name,
        projectedPosition: t.projectedPosition,
        projectedPoints: t.projectedSeasonPoints,
        objectiveText:
          t.projectedPosition <= 4
            ? 'Lutar por pódios e vitórias na metade de cima da tabela'
            : t.projectedPosition <= 7
              ? 'Brigar pela zona de pontos em todas as etapas'
              : 'Consolidar evolução e mirar a zona de pontos',
      }
    })(),
    rivalries: [],
  }

  const view = buildRadarSeasonView({
    meta,
    preview,
    playerTeamId: PLAYER_TEAM_ID,
    teams: radarTeams,
    drivers: radarDrivers,
    teamSeries: Array.from(teamSeriesMap.entries()).map(([subjectId, rounds]) => ({
      subjectId,
      rounds,
    })),
    driverSeries: Array.from(driverSeriesMap.entries()).map(([subjectId, rounds]) => ({
      subjectId,
      rounds,
    })),
    isTestFixture: true,
  })

  const playerTeamRow = view.teams.find((t) => t.team.id === PLAYER_TEAM_ID)
  const playerDriverRows = view.drivers.filter((d) => d.driver.initialTeamId === PLAYER_TEAM_ID)
  const posFactor =
    playerTeamRow && playerTeamRow.actualPosition < playerTeamRow.team.projectedPosition
      ? 'acima'
      : 'abaixo'
  view.preview.rivalries = [
    {
      subjects: playerTeamRow
        ? `${playerTeamRow.team.name} vs rivais diretos de projeção`
        : 'Rivais diretos',
      rationale: `Equipe do jogador projetada em ${playerTeamRow?.team.projectedPosition ?? '—'}º — realização ${posFactor} do previsto até a rodada ${meta.currentRound}`,
    },
  ]
  view.preview.playerTeamExpectation.objectiveText =
    playerTeamRow?.assessment.label ?? view.preview.playerTeamExpectation.objectiveText
  void playerDriverRows
  void assessRadarTrend

  return {
    ...view,
    fixture: {
      isTestFixture: true,
      fixtureSeed: RADAR_FIXTURE_SEED,
      fixtureVersion: RADAR_METHODOLOGY_VERSION,
      generatedAtIso: 'FIXED-2028-01-01T00:00:00Z (determinístico)',
    },
  }
}
