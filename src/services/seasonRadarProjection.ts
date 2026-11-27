/**
 * APEX-SEASON-RADAR-01 — FASE A: CONTRATO DE PROJEÇÃO (tipos + metodologia).
 *
 * DEPENDÊNCIA DE SEGURANÇA (H3 Etapa 4B = NÃO COMPROVADO):
 * este módulo é PURO — nenhuma leitura do PocketBase, nenhuma escrita,
 * nenhuma migração. As fontes REAIS futuras (Fase C) serão:
 *   - `seasons` (drivers_standings / constructors_standings JSON),
 *   - `season_events` (artefatos oficiais homologados — ver
 *     seasonStandingsAccumulator.aggregateSeasonStandingsFromOfficialArtifacts),
 *   - `career_receipts`, `driver_contracts`, `official_calendars`.
 * O contrato abaixo tipa o snapshot congelado de previsões que a Fase C vai
 * gravar em coleção própria IMUTÁVEL com versão de metodologia — nada aqui
 * pressupõe escrita hoje.
 *
 * METODOLOGIA DO SEMÁFORO (definida pelo usuário; parâmetros iniciais,
 * não regras definitivas):
 *   realização% = pontos oficiais acumulados ÷ pontos ESPERADOS para os
 *   MESMOS eventos disputados (nunca a temporada inteira).
 *   VERDE    ≥ 90% de realização
 *   AMARELO  ≥ 70% e < 90%
 *   VERMELHO < 70%
 *   CINZA    sem resultados oficiais suficientes (0 eventos oficiais pontuáveis)
 *   - Expectativa acumulada baixa/zero recebe TOLERÂNCIA ABSOLUTA: se a
 *     expectativa esperada até a rodada é < ABSOLUTE_TOLERANCE_POINTS, o
 *     semáforo não cai para vermelho por pequena defasagem (o sujeito pode ter
 *     projetado 4 pts em 3 GPs — perder 2 não é decepção estatística).
 *   - Rodadas ANTES de MIN_ROUNDS_FOR_FINAL GPs completos = avaliação
 *     PRELIMINAR (o texto acompanha o semáforo; a cor usa a mesma régua).
 *   - O semáforo NUNCA é calculado pela posição no campeonato — só por pontos.
 */

/** Versão da metodologia — vai no snapshot congelado da Fase C. */
export const RADAR_METHODOLOGY_VERSION = 'RADAR-METHOD-1.0'

/** Parâmetros iniciais do semáforo (explícitos, não regras definitivas). */
export const RADAR_THRESHOLDS = {
  greenMinPct: 90,
  amberMinPct: 70,
} as const

/**
 * Tolerância absoluta (em pontos) para expectativa acumulada baixa/zero:
 * abaixo disso o semáforo não pune com vermelho.
 */
export const RADAR_ABSOLUTE_TOLERANCE_POINTS = 8

/** Mínimo de GPs oficiais pontuáveis para a avaliação deixar de ser preliminar. */
export const RADAR_MIN_ROUNDS_FINAL = 3

export type RadarTrafficLight = 'VERDE' | 'AMARELO' | 'VERMELHO' | 'CINZA'

export type RadarPreliminary = 'PRELIMINAR' | 'FINAL'

export interface RadarLightAssessment {
  light: RadarTrafficLight
  preliminary: RadarPreliminary
  /** realização% (0–999+). null quando indeterminado (CINZA). */
  realizationPct: number | null
  /** texto de acessibilidade, ex.: "Verde — 94% de realização (preliminar)" */
  label: string
  /** motivo técnico curto (ex.: "tolerância absoluta aplicada"). */
  note?: string
}

export interface RadarSubjectRound {
  round: number
  /** pontos ESPERADOS projetados para esta rodada específica. */
  expectedPoints: number
  /** pontos oficiais homologados desta rodada (null = rodada ainda não disputada). */
  actualPoints: number | null
}

export interface RadarSubjectBase {
  id: string
  name: string
  /** equipe no início da temporada (contrato congelado). */
  initialTeamId: string
  initialTeamName: string
  /** posição projetada no grid antes da primeira corrida. */
  projectedPosition: number
  /** pontos totais projetados para a temporada inteira. */
  projectedSeasonPoints: number
}

/** Estado de um piloto visível no radar (indicadores da spec, item C). */
export type RadarDriverStatus =
  | 'ROOKIE' // estreante
  | 'RETURNING' // retorno
  | 'TRANSFERRED' // mudou de equipe
  | 'RETAINED' // mesma equipe

export interface RadarDriver extends RadarSubjectBase {
  kind: 'driver'
  short: string
  nationality: string
  status: RadarDriverStatus
  previousTeamName?: string
}

export interface RadarTeam extends RadarSubjectBase {
  kind: 'team'
  short: string
  color: string
  isPlayerTeam: boolean
}

/** Linha por rodada: o radar NUNCA recalcula por render — consome série pronta. */
export interface RadarSubjectSeries {
  subjectId: string
  rounds: RadarSubjectRound[]
}

/* ------------------------------------------------------------------ */
/* Núcleo de cálculo (puro, determinístico, testável)                  */
/* ------------------------------------------------------------------ */

function computeRealizationPct(
  actualTotal: number,
  expectedTotal: number,
): { pct: number | null; note?: string } {
  if (expectedTotal <= 0) {
    // Expectativa zero/ausente: sem base percentual — tolerância absoluta decide.
    return actualTotal > 0
      ? { pct: null, note: 'expectativa acumulada zero — tolerância absoluta aplicada' }
      : { pct: null, note: 'sem expectativa e sem pontos' }
  }
  const pct = (actualTotal / expectedTotal) * 100
  if (expectedTotal < RADAR_ABSOLUTE_TOLERANCE_POINTS) {
    return { pct, note: 'expectativa acumulada baixa — tolerância absoluta aplicada' }
  }
  return { pct }
}

/**
 * Avalia o semáforo de UM sujeito (piloto ou equipe) numa rodada.
 * `officialRoundsScored` = nº de GPs com resultado oficial homologado pontuável.
 */
export function assessRadarLight(input: {
  series: RadarSubjectRound[]
  officialRoundsScored: number
  /** rodadas já disputadas da temporada (para contexto preliminar). */
  roundsCompleted: number
}): RadarLightAssessment {
  const preliminary = input.officialRoundsScored < RADAR_MIN_ROUNDS_FINAL ? 'PRELIMINAR' : 'FINAL'

  const scored = input.series.filter((r) => r.actualPoints !== null)
  if (input.officialRoundsScored <= 0 || scored.length === 0) {
    return {
      light: 'CINZA',
      preliminary,
      realizationPct: null,
      label: 'Cinza — sem resultados oficiais suficientes',
      note: 'nenhuma rodada oficial pontuável',
    }
  }

  // Pontos ESPERADOS apenas para os eventos DISPUTADOS (never a temporada inteira).
  const expectedToScored = scored.reduce((acc, r) => acc + Math.max(0, r.expectedPoints), 0)
  const actualTotal = scored.reduce((acc, r) => acc + (r.actualPoints ?? 0), 0)

  const { pct, note } = computeRealizationPct(actualTotal, expectedToScored)

  // Tolerância absoluta: com expectativa baixa/zero, pequenos déficits não
  // são vermelho — só rebaixam para amarelo quando há pontos e a régua
  // percentual não é estatisticamente significativa.
  if (pct === null) {
    // Expectativa zero. Se pontuou algo, superou a expectativa → VERDE.
    const anyPoints = actualTotal > 0
    return {
      light: anyPoints ? 'VERDE' : 'CINZA',
      preliminary,
      realizationPct: null,
      label: anyPoints
        ? 'Verde — superou expectativa acumulada zero'
        : 'Cinza — sem resultados oficiais suficientes',
      note,
    }
  }

  if (expectedToScored < RADAR_ABSOLUTE_TOLERANCE_POINTS) {
    // Expectativa baixa: percentual é instável; exige déficit absoluto grande
    // para vermelho (≥ tolerance points de perda), amarelo em déficit leve.
    const deficit = expectedToScored - actualTotal
    if (deficit <= 0) {
      return {
        light: 'VERDE',
        preliminary,
        realizationPct: pct,
        label: `Verde — ${Math.round(pct)}% de realização (preliminar)`
          .replace('(preliminar)', preliminary === 'PRELIMINAR' ? '(preliminar)' : '')
          .trim(),
        note,
      }
    }
    const light: RadarTrafficLight =
      deficit >= RADAR_ABSOLUTE_TOLERANCE_POINTS ? 'VERMELHO' : 'AMARELO'
    return {
      light,
      preliminary,
      realizationPct: pct,
      label: `${light.charAt(0)}${light.slice(1).toLowerCase()} — ${Math.round(pct)}% de realização${
        preliminary === 'PRELIMINAR' ? ' (preliminar)' : ''
      }`,
      note,
    }
  }

  let light: RadarTrafficLight
  if (pct >= RADAR_THRESHOLDS.greenMinPct) light = 'VERDE'
  else if (pct >= RADAR_THRESHOLDS.amberMinPct) light = 'AMARELO'
  else light = 'VERMELHO'

  return {
    light,
    preliminary,
    realizationPct: pct,
    label: `${light.charAt(0)}${light.slice(1).toLowerCase()} — ${Math.round(pct)}% de realização${
      preliminary === 'PRELIMINAR' ? ' (preliminar)' : ''
    }`,
    note,
  }
}

/**
 * Tendência das últimas N rodadas (spec: "últimas 5 etapas"): sinal da
 * diferença entre realização média das últimas N/2 rodadas disputadas vs as
 * N/2 anteriores. 'SUBINDO' | 'ESTAVEL' | 'CAINDO' | 'SEM_DADOS'.
 */
export const RADAR_TREND_WINDOW = 5

export function assessRadarTrend(series: RadarSubjectRound[]): {
  trend: 'SUBINDO' | 'ESTAVEL' | 'CAINDO' | 'SEM_DADOS'
  realizationByRound: Array<{ round: number; pct: number | null }>
} {
  const realized = series.filter((r) => r.actualPoints !== null)
  const realizationByRound = realized.map((r) => ({
    round: r.round,
    pct: r.expectedPoints > 0 ? ((r.actualPoints ?? 0) / r.expectedPoints) * 100 : null,
  }))
  if (realized.length < 2) return { trend: 'SEM_DADOS', realizationByRound }

  const half = Math.max(1, Math.floor(RADAR_TREND_WINDOW / 2))
  const recent = realizationByRound.slice(-half)
  const before = realizationByRound.slice(-RADAR_TREND_WINDOW, -half)

  const avg = (arr: typeof realizationByRound) => {
    const valid = arr.filter((x) => x.pct !== null) as Array<{ round: number; pct: number }>
    if (valid.length === 0) return null
    return valid.reduce((a, b) => a + b.pct, 0) / valid.length
  }

  const a = avg(before)
  const b = avg(recent)
  if (a === null || b === null) return { trend: 'SEM_DADOS', realizationByRound }

  // banda de estabilidade: ±15 p.p. entre as duas metades da janela
  if (b - a > 15) return { trend: 'SUBINDO', realizationByRound }
  if (a - b > 15) return { trend: 'CAINDO', realizationByRound }
  return { trend: 'ESTAVEL', realizationByRound }
}

/* ------------------------------------------------------------------ */
/* Agregação por temporada (o que a página consome)                    */
/* ------------------------------------------------------------------ */

export interface RadarSeasonMeta {
  seasonYear: number
  seasonLabel: string
  totalRounds: number
  sprintRounds: number[]
  roundsCompleted: number
  officialRoundsScored: number
  /** rodada usada como corte do radar (default: última com resultado oficial). */
  currentRound: number
}

export interface RadarSeasonPreview {
  seasonYear: number
  totalRounds: number
  sprintEventCount: number
  sprintRounds: number[]
  previousChampions: Array<{ year: number; title: 'PILOTOS' | 'CONSTRUTORES'; subject: string }>
  titleFavorites: Array<{ kind: 'driver' | 'team'; name: string; rationale: string }>
  outsiders: Array<{ kind: 'driver' | 'team'; name: string; rationale: string }>
  transfers: Array<{ driver: string; fromTeam: string; toTeam: string }>
  rookies: string[]
  returningDrivers: string[]
  newOrReplacedTeams: Array<{ name: string; note: string }>
  playerTeamExpectation: {
    teamName: string
    projectedPosition: number
    projectedPoints: number
    objectiveText: string
  }
  rivalries: Array<{ subjects: string; rationale: string }>
}

export interface RadarSeasonView {
  meta: RadarSeasonMeta
  isTestFixture: boolean
  preview: RadarSeasonPreview
  playerTeamId: string
  teams: Array<{
    team: RadarTeam
    assessment: RadarLightAssessment
    trend: ReturnType<typeof assessRadarTrend>['trend']
    actualPosition: number
    actualPoints: number
    expectedPointsToScoredRounds: number
    /** série pronta por rodada (a página NUNCA recalcula). */
    series: RadarSubjectRound[]
  }>
  drivers: Array<{
    driver: RadarDriver
    assessment: RadarLightAssessment
    trend: ReturnType<typeof assessRadarTrend>['trend']
    projectedPositionNow: number
    actualPosition: number
    actualPoints: number
    expectedPointsToScoredRounds: number
    series: RadarSubjectRound[]
  }>
}

/**
 * Monta a visão do radar a partir de projeções + resultados por rodada.
 * PURO e determinístico: a página chama UMA vez (useMemo / load), nunca por render.
 */
export function buildRadarSeasonView(input: {
  meta: RadarSeasonMeta
  preview: RadarSeasonPreview
  playerTeamId: string
  teams: RadarTeam[]
  drivers: RadarDriver[]
  teamSeries: RadarSubjectSeries[]
  driverSeries: RadarSubjectSeries[]
  isTestFixture: boolean
}): RadarSeasonView {
  const seriesById = (list: RadarSubjectSeries[]) => {
    const m = new Map<string, RadarSubjectSeries>()
    for (const s of list) m.set(s.subjectId, s)
    return m
  }
  const tSeries = seriesById(input.teamSeries)
  const dSeries = seriesById(input.driverSeries)

  const teamRows = input.teams
    .map((team) => {
      const s = tSeries.get(team.id)
      const series = s ? s.rounds : []
      const scored = series.filter((r) => r.actualPoints !== null)
      const actualPoints = scored.reduce((a, r) => a + (r.actualPoints ?? 0), 0)
      const expected = scored.reduce((a, r) => a + Math.max(0, r.expectedPoints), 0)
      return {
        team,
        assessment: assessRadarLight({
          series,
          officialRoundsScored: input.meta.officialRoundsScored,
          roundsCompleted: input.meta.roundsCompleted,
        }),
        trend: assessRadarTrend(series).trend,
        actualPosition: 0,
        actualPoints,
        expectedPointsToScoredRounds: expected,
        series,
      }
    })
    .sort((a, b) => b.actualPoints - a.actualPoints)

  // posição real = ranking por pontos oficiais acumulados (desempate: projeção)
  teamRows.forEach((row, i) => {
    row.actualPosition = i + 1
  })

  const driverRows = input.drivers
    .map((driver) => {
      const s = dSeries.get(driver.id)
      const series = s ? s.rounds : []
      const scored = series.filter((r) => r.actualPoints !== null)
      const actualPoints = scored.reduce((a, r) => a + (r.actualPoints ?? 0), 0)
      const expected = scored.reduce((a, r) => a + Math.max(0, r.expectedPoints), 0)
      return {
        driver,
        assessment: assessRadarLight({
          series,
          officialRoundsScored: input.meta.officialRoundsScored,
          roundsCompleted: input.meta.roundsCompleted,
        }),
        trend: assessRadarTrend(series).trend,
        projectedPositionNow: driver.projectedPosition,
        actualPosition: 0,
        actualPoints,
        expectedPointsToScoredRounds: expected,
        series,
      }
    })
    .sort((a, b) => b.actualPoints - a.actualPoints)

  driverRows.forEach((row, i) => {
    row.actualPosition = i + 1
  })

  return {
    meta: input.meta,
    isTestFixture: input.isTestFixture,
    preview: input.preview,
    playerTeamId: input.playerTeamId,
    teams: teamRows,
    drivers: driverRows,
  }
}

/**
 * Séries acumuladas (projeção vs real) para o gráfico da área D.
 * Uma entrada por rodada disputada: acumulado esperado e acumulado real.
 */
export function buildAccumulatedCurves(
  series: RadarSubjectRound[],
): Array<{ round: number; expectedCum: number; actualCum: number | null }> {
  let exp = 0
  let act: number | null = null
  const out: Array<{ round: number; expectedCum: number; actualCum: number | null }> = []
  for (const r of [...series].sort((a, b) => a.round - b.round)) {
    exp += Math.max(0, r.expectedPoints)
    if (r.actualPoints !== null) {
      act = (act ?? 0) + r.actualPoints
    }
    out.push({ round: r.round, expectedCum: exp, actualCum: r.actualPoints !== null ? act : null })
  }
  return out
}
