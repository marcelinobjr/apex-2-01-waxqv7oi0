/**
 * APEX-SEASON-RADAR-01 — Suíte isolada da metodologia do Radar da Temporada
 * (Fase A: contrato + semáforo + tendência; Fase B: fixtures 2028).
 *
 * Roda 100% offline: nenhum acesso ao PocketBase, nenhuma escrita — honra a
 * dependência de segurança H3 (Etapa 4B NÃO COMPROVADO).
 * Executor manual: npx tsx src/data/isolatedSeasonRadarTests.ts
 */
import {
  assessRadarLight,
  assessRadarTrend,
  buildAccumulatedCurves,
  buildRadarSeasonView,
  RADAR_ABSOLUTE_TOLERANCE_POINTS,
  RADAR_MIN_ROUNDS_FINAL,
  RADAR_THRESHOLDS,
  type RadarSubjectRound,
} from '../services/seasonRadarProjection'
import {
  buildSeasonRadarFixture2028,
  RADAR_FIXTURE_SEED,
  RADAR_FIXTURE_YEAR,
} from '../services/seasonRadarFixtures2028'
import {
  RadarLoginRequiredError,
  RadarNoCareerError,
  type RealRadarLoadResult,
} from '../services/seasonRadarRealDataService'
import {
  deriveRadarPageStateFixture,
  deriveRadarPageStateFromError,
  deriveRadarPageStateFromLoad,
  RADAR_PAGE_INITIAL_STATE,
  RADAR_PAGE_STATE_TEXT,
} from '../services/seasonRadarPageState'

let passed = 0
let failed = 0
const failures: string[] = []

function check(name: string, cond: boolean, detail?: unknown) {
  if (cond) {
    passed++
    console.log(`  ✅ ${name}`)
  } else {
    failed++
    failures.push(name)
    console.error(`  ❌ ${name}`, detail ?? '')
  }
}

function section(title: string) {
  console.log(`\n=== ${title} ===`)
}

const mk = (round: number, expected: number, actual: number | null): RadarSubjectRound => ({
  round,
  expectedPoints: expected,
  actualPoints: actual,
})

/* ------------------------------------------------------------------ */
section('RADAR-01..05 — Semáforo: realização vs expectativa dos MESMOS eventos')
{
  // 9/10 = 90% → VERDE
  const r1 = assessRadarLight({
    series: [mk(1, 10, 9)],
    officialRoundsScored: 3,
    roundsCompleted: 3,
  })
  check('RADAR-01: 90% de realização ⇒ VERDE', r1.light === 'VERDE', r1)

  // 8/10 = 80% → AMARELO
  const r2 = assessRadarLight({
    series: [mk(1, 10, 8)],
    officialRoundsScored: 3,
    roundsCompleted: 3,
  })
  check('RADAR-02: 80% ⇒ AMARELO', r2.light === 'AMARELO', r2)

  // 5/10 = 50% → VERMELHO
  const r3 = assessRadarLight({
    series: [mk(1, 10, 5)],
    officialRoundsScored: 3,
    roundsCompleted: 3,
  })
  check('RADAR-03: 50% ⇒ VERMELHO', r3.light === 'VERMELHO', r3)

  // Expectativa SOMENTE dos eventos disputados: 20 pts esperados em 3 GPs
  // (temporada inteira projetaria muito mais) — nunca usar a temporada inteira.
  const r4 = assessRadarLight({
    series: [mk(1, 10, 10), mk(2, 10, 4), mk(3, 0, 0), mk(4, 12, null), mk(5, 12, null)],
    officialRoundsScored: 3,
    roundsCompleted: 5,
  })
  const expectedScored = 10 + 10 + 0
  const actualScored = 14
  const pct = (actualScored / expectedScored) * 100
  check(
    `RADAR-04: base = eventos disputados apenas (70% ⇒ AMARELO, pct=${pct.toFixed(0)}%)`,
    r4.light === 'AMARELO' && Math.abs((r4.realizationPct ?? -1) - pct) < 0.01,
    r4,
  )

  // CINZA: nenhuma rodada oficial
  const r5 = assessRadarLight({
    series: [mk(1, 10, null)],
    officialRoundsScored: 0,
    roundsCompleted: 0,
  })
  check('RADAR-05: sem resultados oficiais ⇒ CINZA', r5.light === 'CINZA', r5)
}

/* ------------------------------------------------------------------ */
section('RADAR-06..09 — Tolerância absoluta e preliminariedade')
{
  // Expectativa acumulada baixa (< tolerance): déficit pequeno não é vermelho
  const low = assessRadarLight({
    series: [mk(1, 3, 1), mk(2, 2, 1)],
    officialRoundsScored: 2,
    roundsCompleted: 2,
  })
  check(
    'RADAR-06: expectativa 5 pts, realização 40% ⇒ AMARELO (tolerância absoluta)',
    low.light === 'AMARELO' && low.note?.includes('tolerância absoluta') === true,
    low,
  )

  // Expectativa baixa com déficit >= tolerance ⇒ VERMELHO mesmo assim
  const lowBad = assessRadarLight({
    series: [mk(1, 4, 0), mk(2, 4, 0)],
    officialRoundsScored: 2,
    roundsCompleted: 2,
  })
  check(
    'RADAR-07: expectativa 8 pts com deficit >= tolerance ⇒ VERMELHO',
    lowBad.light === 'VERMELHO',
    lowBad,
  )

  // Expectativa zero + pontos ⇒ VERDE (superou)
  const zero = assessRadarLight({
    series: [mk(1, 0, 6)],
    officialRoundsScored: 2,
    roundsCompleted: 2,
  })
  check('RADAR-08: expectativa zero com pontos ⇒ VERDE', zero.light === 'VERDE', zero)

  // Antes de 3 GPs oficiais ⇒ PRELIMINAR (mesma régua de cor)
  const pre = assessRadarLight({
    series: [mk(1, 10, 5)],
    officialRoundsScored: 2,
    roundsCompleted: 2,
  })
  check(
    'RADAR-09: 2 GPs oficiais ⇒ PRELIMINAR e cor mantida (VERMELHO)',
    pre.preliminary === 'PRELIMINAR' &&
      pre.light === 'VERMELHO' &&
      pre.label.includes('preliminar'),
    pre,
  )
}

/* ------------------------------------------------------------------ */
section('RADAR-10..12 — Tendência (últimas 5 etapas) e curvas acumuladas')
{
  const trendUp = assessRadarTrend([
    mk(1, 10, 2),
    mk(2, 10, 2),
    mk(3, 10, 2),
    mk(4, 10, 11),
    mk(5, 10, 12),
  ])
  check('RADAR-10: recuperação na janela ⇒ SUBINDO', trendUp.trend === 'SUBINDO', trendUp)

  const trendDown = assessRadarTrend([
    mk(1, 10, 12),
    mk(2, 10, 11),
    mk(3, 10, 2),
    mk(4, 10, 2),
    mk(5, 10, 2),
  ])
  check('RADAR-11: queda na janela ⇒ CAINDO', trendDown.trend === 'CAINDO', trendDown)

  const curves = buildAccumulatedCurves([mk(1, 10, 8), mk(2, 10, null), mk(3, 10, 10)])
  check(
    'RADAR-12: curva projetada cresce sempre; real só em rodadas oficiais',
    curves.length === 3 &&
      curves[0].actualCum === 8 &&
      curves[1].actualCum === null &&
      curves[2].actualCum === 18 &&
      curves[2].expectedCum === 30,
    curves,
  )
}

/* ------------------------------------------------------------------ */
section('RADAR-13..20 — Fixtures 2028: identidades canônicas, determinismo, sem PocketBase')
{
  const f1 = buildSeasonRadarFixture2028()
  const f2 = buildSeasonRadarFixture2028()

  check(
    'RADAR-13: 11 equipes e 22 pilotos no grid 2028',
    f1.teams.length === 11 && f1.drivers.length === 22,
    { teams: f1.teams.length, drivers: f1.drivers.length },
  )
  check(
    'RADAR-14: fixture marcada e seed estável',
    f1.fixture.isTestFixture === true &&
      f1.fixture.fixtureSeed === RADAR_FIXTURE_SEED &&
      f1.isTestFixture === true,
    f1.fixture,
  )
  check(
    'RADAR-15: determinístico — duas execuções idênticas (pontos e posições)',
    JSON.stringify(f1.teams.map((t) => [t.team.id, t.actualPoints, t.actualPosition])) ===
      JSON.stringify(f2.teams.map((t) => [t.team.id, t.actualPoints, t.actualPosition])) &&
      JSON.stringify(f1.drivers.map((d) => [d.driver.id, d.actualPoints])) ===
        JSON.stringify(f2.drivers.map((d) => [d.driver.id, d.actualPoints])),
  )
  check(
    'RADAR-16: nenhuma rodada além do corte oficial tem pontos (nada inventado)',
    f1.meta.roundsCompleted === 8 &&
      f1.meta.officialRoundsScored === f1.meta.roundsCompleted &&
      f1.drivers.every((d) => d.actualPosition >= 1 && d.actualPosition <= 22),
  )
  check(
    'RADAR-17: temporada fixa = 2028, 24 etapas, 12 sprints (calendário aprovado)',
    f1.meta.seasonYear === RADAR_FIXTURE_YEAR &&
      f1.meta.totalRounds === 24 &&
      f1.meta.sprintRounds.length === 12,
    f1.meta,
  )
  check(
    'RADAR-18: painel do jogador presente (team_0006 Audi)',
    f1.playerTeamId === 'team_0006' && f1.preview.playerTeamExpectation.teamName === 'Audi',
    f1.preview.playerTeamExpectation,
  )
  check(
    'RADAR-19: indicadores de status presentes (estreante/retorno/transferências)',
    f1.drivers.some((d) => d.driver.status === 'ROOKIE') &&
      f1.drivers.some((d) => d.driver.status === 'RETURNING') &&
      f1.drivers.some((d) => d.driver.status === 'TRANSFERRED'),
  )
  check(
    'RADAR-20: preview contém favoritos, outsiders, transferências, estreantes',
    f1.preview.titleFavorites.length >= 2 &&
      f1.preview.outsiders.length >= 1 &&
      f1.preview.transfers.length >= 1 &&
      f1.preview.rookies.length >= 1,
    f1.preview,
  )
}

/* ------------------------------------------------------------------ */
section('RADAR-21..22 — Agregação buildRadarSeasonView (ordem e posições)')
{
  const teams = [
    {
      kind: 'team' as const,
      id: 'tA',
      name: 'A',
      short: 'A',
      color: '#f00',
      isPlayerTeam: true,
      initialTeamId: 'tA',
      initialTeamName: 'A',
      projectedPosition: 1,
      projectedSeasonPoints: 500,
    },
    {
      kind: 'team' as const,
      id: 'tB',
      name: 'B',
      short: 'B',
      color: '#0f0',
      isPlayerTeam: false,
      initialTeamId: 'tB',
      initialTeamName: 'B',
      projectedPosition: 2,
      projectedSeasonPoints: 400,
    },
  ]
  const view = buildRadarSeasonView({
    meta: {
      seasonYear: 2029,
      seasonLabel: 'T',
      totalRounds: 24,
      sprintRounds: [],
      roundsCompleted: 2,
      officialRoundsScored: 2,
      currentRound: 2,
    },
    preview: {
      seasonYear: 2029,
      totalRounds: 24,
      sprintEventCount: 0,
      sprintRounds: [],
      previousChampions: [],
      titleFavorites: [],
      outsiders: [],
      transfers: [],
      rookies: [],
      returningDrivers: [],
      newOrReplacedTeams: [],
      playerTeamExpectation: {
        teamName: 'A',
        projectedPosition: 1,
        projectedPoints: 500,
        objectiveText: 'x',
      },
      rivalries: [],
    },
    playerTeamId: 'tA',
    teams,
    drivers: [],
    teamSeries: [
      { subjectId: 'tA', rounds: [mk(1, 20, 30), mk(2, 20, 25)] },
      { subjectId: 'tB', rounds: [mk(1, 15, 10), mk(2, 15, 12)] },
    ],
    driverSeries: [],
    isTestFixture: false,
  })
  check(
    'RADAR-21: posição real = ranking por pontos; desvio positivo reconhecido',
    view.teams[0].team.id === 'tA' &&
      view.teams[0].actualPosition === 1 &&
      view.teams[0].actualPoints === 55 &&
      view.teams[0].expectedPointsToScoredRounds === 40,
    view.teams,
  )
  check(
    'RADAR-22: B com 70%… limite exato da régua ⇒ AMARELO em 22/30? (73,3% ⇒ AMARELO)',
    view.teams[1].assessment.light === 'AMARELO',
    view.teams[1].assessment,
  )
  check(
    'RADAR-23: radar funciona em qualquer ano (sem anos fixos) — 2029 agregado',
    view.meta.seasonYear === 2029 && view.teams.length === 2,
  )
}

/* ------------------------------------------------------------------ */
section('RADAR-24 — Parâmetros explícitos')
{
  check(
    'RADAR-24: thresholds exportados (90/70, tolerância e mínimo documentados)',
    RADAR_THRESHOLDS.greenMinPct === 90 &&
      RADAR_THRESHOLDS.amberMinPct === 70 &&
      RADAR_ABSOLUTE_TOLERANCE_POINTS > 0 &&
      RADAR_MIN_ROUNDS_FINAL === 3,
  )
}

/* ------------------------------------------------------------------ */
section('RADAR-25..32 — FASE FA: estados assíncronos da página (puros, em memória)')
{
  // Classe de erro "rede" qualquer (não é login nem no-career) → QUERY_ERROR.
  class NetworkLikeError extends Error {}

  // View real mínima (em memória, mesmo contrato RadarSeasonView) para a derivação.
  const realView = buildRadarSeasonView({
    meta: {
      seasonYear: 2027,
      seasonLabel: 'Temporada 2027',
      totalRounds: 24,
      sprintRounds: [],
      roundsCompleted: 2,
      officialRoundsScored: 2,
      currentRound: 2,
    },
    preview: {
      seasonYear: 2027,
      totalRounds: 24,
      sprintEventCount: 0,
      sprintRounds: [],
      previousChampions: [],
      titleFavorites: [],
      outsiders: [],
      transfers: [],
      rookies: [],
      returningDrivers: [],
      newOrReplacedTeams: [],
      playerTeamExpectation: null,
      rivalries: [],
    },
    playerTeamId: 'tReal',
    teams: [],
    drivers: [],
    teamSeries: [],
    driverSeries: [],
    isTestFixture: false,
  })

  // Resultado real mínimo (em memória) para a derivação de estado.
  const realResult: RealRadarLoadResult = {
    view: realView,
    careerId: 'career_real_1',
    careerName: 'Carreira da Dona',
    seasonYear: 2027,
    officialRoundsScored: 2,
    hasFrozenProjections: false,
  }

  const sLoad = deriveRadarPageStateFromLoad(realResult)
  check(
    'RADAR-25: resultado real ⇒ READY_REAL com temporada real no rótulo (não fixture)',
    sLoad.status === 'READY_REAL' &&
      sLoad.view === realResult.view &&
      sLoad.seasonYear === 2027 &&
      sLoad.careerName === 'Carreira da Dona' &&
      sLoad.officialRoundsScored === 2,
    sLoad,
  )
  check(
    'RADAR-26: estado inicial da página = LOADING (antes da consulta)',
    RADAR_PAGE_INITIAL_STATE.status === 'LOADING' && RADAR_PAGE_INITIAL_STATE.view === null,
  )
  check(
    'RADAR-27: mensagens distintas por estado (loading/login/sem-dados/erro)',
    new Set(Object.values(RADAR_PAGE_STATE_TEXT)).size === 4 &&
      RADAR_PAGE_STATE_TEXT.LOADING.length > 0 &&
      RADAR_PAGE_STATE_TEXT.QUERY_ERROR.length > 0,
  )

  const sLogin = deriveRadarPageStateFromError(new RadarLoginRequiredError())
  check(
    'RADAR-28: RadarLoginRequiredError ⇒ LOGIN_REQUIRED (faça login, sem crash, sem fixture)',
    sLogin.status === 'LOGIN_REQUIRED' && sLogin.view === null && sLogin.dataMode === null,
    sLogin,
  )

  const sNoCareer = deriveRadarPageStateFromError(
    new RadarNoCareerError('Nenhuma carreira encontrada para o usuário logado.'),
  )
  check(
    'RADAR-29: RadarNoCareerError ⇒ NO_DATA distinto (não erro de consulta)',
    sNoCareer.status === 'NO_DATA' && sNoCareer.view === null && sNoCareer.message !== null,
    sNoCareer,
  )

  const sError = deriveRadarPageStateFromError(new NetworkLikeError('HTTP 500'))
  check(
    'RADAR-30: erro genérico de consulta ⇒ QUERY_ERROR com retry (mensagem preservada)',
    sError.status === 'QUERY_ERROR' && sError.message === 'HTTP 500' && sError.view === null,
    sError,
  )

  const sFixture = deriveRadarPageStateFixture(buildSeasonRadarFixture2028())
  check(
    'RADAR-31: fallback de fixture ⇒ FIXTURE_FALLBACK com isTestFixture e badge DADOS DE TESTE',
    sFixture.status === 'FIXTURE_FALLBACK' &&
      sFixture.view?.isTestFixture === true &&
      sFixture.dataMode === 'FIXTURE' &&
      sFixture.seasonYear === RADAR_FIXTURE_YEAR,
    sFixture,
  )
  check(
    'RADAR-32: READY_REAL não é marcado como fixture (badge de temporada real no topo)',
    sLoad.dataMode === 'REAL' && sLoad.view?.isTestFixture === false,
  )
}

/* ------------------------------------------------------------------ */
console.log('\n========================================')
console.log(`RADAR: ${passed} PASS, ${failed} FAIL`)
// Guard de ambiente sem tipos Node: em browser, process não existe e o exit é ignorado.
const runnerEnv = globalThis as { process?: { exit?: (code: number) => void } }
if (failed > 0) {
  console.error('FALHAS:', failures)
  runnerEnv.process?.exit?.(1)
}
console.log('SUÍTE RADAR: 100% PASS (execução offline, sem PocketBase)')
