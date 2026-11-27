/**
 * APEX-SEASON-RADAR-01 — FASE C: suíte isolada da PROJEÇÃO DE PRÉ-TEMPORADA.
 *
 * Roda 100% offline: nenhum acesso ao PocketBase, nenhuma escrita, nenhuma
 * migração — a projeção é função pura de seasonRadarPhaseC.buildPhaseCProjection.
 * Executor manual: npx tsx src/data/isolatedSeasonRadarPhaseCTests.ts
 *   ou: node scripts/run_season_radar_phase_c_suite.mjs
 *
 * Padrão das suítes anteriores (isolada, runner .mjs em scripts/, package.json
 * intocado — ele é protegido).
 */
import {
  buildPhaseCProjection,
  type PhaseCDriverInput,
  type PhaseCTeamInput,
} from '../services/seasonRadarPhaseC'
import { assessRadarLight, type RadarSubjectRound } from '../services/seasonRadarProjection'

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

/** Nenhum id interno pode aparecer como NOME exibido (decisão permanente). */
const PADRAO_ID = /^(pil_|driver_|gen_|team_)[a-z0-9_-]*$/i

const SPRINT_ROUNDS = [2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24]

function entradaPadrao(): { teams: PhaseCTeamInput[]; drivers: PhaseCDriverInput[] } {
  const teams: PhaseCTeamInput[] = [
    {
      teamId: 'team_0006',
      teamName: 'Audi',
      carStrength: 88,
      driverIds: ['driver_0001', 'driver_0002'],
    },
    {
      teamId: 'team_0001',
      teamName: 'Red Falcon',
      carStrength: 84,
      driverIds: ['driver_0003', 'driver_0004'],
    },
    {
      teamId: 'team_0002',
      teamName: 'Silver Star',
      carStrength: 78,
      driverIds: ['driver_0005', 'driver_0006'],
    },
    {
      teamId: 'team_0003',
      teamName: 'Paddock Racing',
      carStrength: 70,
      driverIds: ['driver_0007', 'driver_0008'],
    },
  ]
  const drivers: PhaseCDriverInput[] = [
    { driverId: 'driver_0001', driverName: 'Gabriel Bortoleto', teamId: 'team_0006', overall: 92 },
    { driverId: 'driver_0002', driverName: 'Kimi Antonelli', teamId: 'team_0006', overall: 88 },
    {
      driverId: 'driver_0003',
      driverName: 'Liam Lawson',
      teamId: 'team_0001',
      overall: 85,
      previousTeamId: 'team_0002',
    },
    { driverId: 'driver_0004', driverName: 'Oscar Piastri', teamId: 'team_0001', overall: 87 },
    { driverId: 'driver_0005', driverName: 'Isack Hadjar', teamId: 'team_0002', overall: 83 },
    {
      driverId: 'driver_0006',
      driverName: 'Frederik Vesti',
      teamId: 'team_0002',
      overall: 81,
      isReturning: true,
    },
    { driverId: 'driver_0007', driverName: 'Rafael Câmara', teamId: 'team_0003', overall: 79 },
    {
      driverId: 'driver_0008',
      driverName: 'Arvid Lindblad',
      teamId: 'team_0003',
      overall: 78,
      isRookie: true,
    },
  ]
  return { teams, drivers }
}

/* ------------------------------------------------------------------ */
section('RADAR-C-01..04 — Determinismo, escala de pontos e integridade das séries')
{
  const { teams, drivers } = entradaPadrao()
  const a = buildPhaseCProjection({
    seasonYear: 2028,
    totalRounds: 24,
    sprintRounds: SPRINT_ROUNDS,
    teams,
    drivers,
    playerTeamId: 'team_0006',
  })
  const b = buildPhaseCProjection({
    seasonYear: 2028,
    totalRounds: 24,
    sprintRounds: SPRINT_ROUNDS,
    teams,
    drivers,
    playerTeamId: 'team_0006',
  })

  const forma = (f: ReturnType<typeof buildPhaseCProjection>) =>
    JSON.stringify({
      teams: f.teams.map((t) => [t.id, t.projectedPosition, t.projectedSeasonPoints]),
      drivers: f.drivers.map((d) => [d.id, d.projectedPosition, d.projectedSeasonPoints]),
      driverSeries: f.driverSeries.map((s) => [s.subjectId, s.rounds.map((r) => r.expectedPoints)]),
      teamSeries: f.teamSeries.map((s) => [s.subjectId, s.rounds.map((r) => r.expectedPoints)]),
    })
  check(
    'RADAR-C-01: determinístico — duas execuções idênticas (pontos, posições e séries)',
    forma(a) === forma(b),
  )

  // 24 rodadas × 102 pts + 12 sprints × 34 pts = 2844 pontos na temporada.
  const totalDistribuido = a.teams.reduce((s, t) => s + t.projectedSeasonPoints, 0)
  check(
    `RADAR-C-02: soma projetada das equipes calibrada nos pontos da temporada (2844 ±12; veio ${totalDistribuido})`,
    Math.abs(totalDistribuido - 2844) <= 12,
    totalDistribuido,
  )

  const somaEquipeOk = a.teamSeries.every((s) => {
    const t = a.teams.find((x) => x.id === s.subjectId)
    if (!t) return false
    const soma = s.rounds.reduce((acc, r) => acc + r.expectedPoints, 0)
    return soma === t.projectedSeasonPoints
  })
  check(
    'RADAR-C-03: série por rodada da equipe fecha exatamente no total projetado (acumulação, sem perda de fração)',
    somaEquipeOk,
  )

  const somaPilotoOk = a.driverSeries.every((s) => {
    const d = a.drivers.find((x) => x.id === s.subjectId)
    if (!d) return false
    const soma = s.rounds.reduce((acc, r) => acc + r.expectedPoints, 0)
    return soma === d.projectedSeasonPoints
  })
  check('RADAR-C-04: série por rodada do piloto fecha exatamente no total projetado', somaPilotoOk)
}

/* ------------------------------------------------------------------ */
section('RADAR-C-05..07 — Pontos inteiros, peso de sprint e metodologia explícita')
{
  const { teams, drivers } = entradaPadrao()
  const f = buildPhaseCProjection({
    seasonYear: 2028,
    totalRounds: 24,
    sprintRounds: SPRINT_ROUNDS,
    teams,
    drivers,
    playerTeamId: 'team_0006',
  })

  const todosInteiros =
    f.teamSeries.every((s) => s.rounds.every((r) => Number.isInteger(r.expectedPoints))) &&
    f.driverSeries.every((s) => s.rounds.every((r) => Number.isInteger(r.expectedPoints))) &&
    f.teams.every((t) => Number.isInteger(t.projectedSeasonPoints)) &&
    f.drivers.every((d) => Number.isInteger(d.projectedSeasonPoints))
  check(
    'RADAR-C-05: nenhum ponto quebrado — projeção toda em pontos inteiros (decisão do dono)',
    todosInteiros,
  )

  const somaSprint = f.teamSeries[0].rounds
    .filter((r) => SPRINT_ROUNDS.includes(r.round))
    .reduce((s, r) => s + r.expectedPoints, 0)
  const somaNormal = f.teamSeries[0].rounds
    .filter((r) => !SPRINT_ROUNDS.includes(r.round))
    .reduce((s, r) => s + r.expectedPoints, 0)
  check(
    'RADAR-C-06: rodadas de sprint distribuem mais expectativa que as comuns (peso 4/3)',
    somaSprint / SPRINT_ROUNDS.length > somaNormal / (24 - SPRINT_ROUNDS.length),
    { somaSprint, somaNormal },
  )

  check(
    'RADAR-C-07: metodologia explícita na tela e diagnóstico consistente',
    f.methodology.includes('RADAR-PHASE-C-1.0') &&
      f.diagnostics.teamsConsidered === 4 &&
      f.diagnostics.driversConsidered === 8 &&
      f.diagnostics.totalRounds === 24,
    f.diagnostics,
  )
}

/* ------------------------------------------------------------------ */
section('RADAR-C-08..10 — SEMPRE O NOME, nunca o id interno (decisão permanente)')
{
  const { teams, drivers } = entradaPadrao()
  const f = buildPhaseCProjection({
    seasonYear: 2028,
    totalRounds: 24,
    sprintRounds: SPRINT_ROUNDS,
    teams,
    drivers,
    playerTeamId: 'team_0006',
  })

  const nomesExibidos = [
    ...f.preview.titleFavorites.map((x) => x.name),
    ...f.preview.outsiders.map((x) => x.name),
    ...f.preview.transfers.flatMap((t) => [t.driver, t.fromTeam, t.toTeam]),
    ...f.preview.rookies,
    ...f.preview.returningDrivers,
    f.preview.playerTeamExpectation.teamName,
    ...f.drivers.map((d) => d.name),
    ...f.teams.map((t) => t.name),
  ]
  check(
    'RADAR-C-08: nenhum id interno (pil_/driver_/gen_/team_) aparece como nome exibido',
    nomesExibidos.every((n) => !PADRAO_ID.test(n)),
    nomesExibidos.filter((n) => PADRAO_ID.test(n)),
  )

  check(
    'RADAR-C-09: favoritos de pilotos usam o NOME do catálogo (ex.: Gabriel Bortoleto)',
    f.preview.titleFavorites.some((x) => x.kind === 'driver' && x.name === 'Gabriel Bortoleto'),
    f.preview.titleFavorites,
  )

  check(
    'RADAR-C-10: transferência exibe nome do piloto e das equipes (Silver Star → Red Falcon)',
    f.preview.transfers.some(
      (t) =>
        t.driver === 'Liam Lawson' && t.fromTeam === 'Silver Star' && t.toTeam === 'Red Falcon',
    ),
    f.preview.transfers,
  )
}

/* ------------------------------------------------------------------ */
section('RADAR-C-11..13 — Preview editorial: favoritos, outsiders, estreantes, retornos')
{
  const { teams, drivers } = entradaPadrao()
  const f = buildPhaseCProjection({
    seasonYear: 2028,
    totalRounds: 24,
    sprintRounds: SPRINT_ROUNDS,
    teams,
    drivers,
    playerTeamId: 'team_0006',
  })

  check(
    'RADAR-C-11: favoritos (3 equipes + 3 pilotos) e outsiders (4º–6º) presentes',
    f.preview.titleFavorites.filter((x) => x.kind === 'team').length === 3 &&
      f.preview.titleFavorites.filter((x) => x.kind === 'driver').length === 3 &&
      f.preview.outsiders.length === 3 &&
      f.preview.outsiders.every((o) => o.rationale.length > 0),
    { fav: f.preview.titleFavorites.length, out: f.preview.outsiders.length },
  )

  check(
    'RADAR-C-12: estreantes e retornos nomeados e status refletido nos pilotos',
    f.preview.rookies.includes('Arvid Lindblad') &&
      f.preview.returningDrivers.includes('Frederik Vesti') &&
      f.drivers.find((d) => d.id === 'driver_0008')?.status === 'ROOKIE' &&
      f.drivers.find((d) => d.id === 'driver_0006')?.status === 'RETURNING' &&
      f.drivers.find((d) => d.id === 'driver_0003')?.status === 'TRANSFERRED' &&
      f.drivers.find((d) => d.id === 'driver_0001')?.status === 'RETAINED',
  )

  check(
    'RADAR-C-13: expectativa da equipe do jogador coerente com o ranking projetado',
    f.preview.playerTeamExpectation.teamName === 'Audi' &&
      f.preview.playerTeamExpectation.projectedPosition >= 1 &&
      f.preview.playerTeamExpectation.projectedPosition <= 4 &&
      f.preview.playerTeamExpectation.projectedPoints ===
        f.teams.find((t) => t.id === 'team_0006')?.projectedSeasonPoints &&
      f.preview.playerTeamExpectation.objectiveText.includes('Objetivo da temporada'),
    f.preview.playerTeamExpectation,
  )
}

/* ------------------------------------------------------------------ */
section('RADAR-C-14..15 — Semáforo consome a projeção da Fase C (projeção vs real)')
{
  const { teams, drivers } = entradaPadrao()
  const f = buildPhaseCProjection({
    seasonYear: 2028,
    totalRounds: 24,
    sprintRounds: SPRINT_ROUNDS,
    teams,
    drivers,
    playerTeamId: 'team_0006',
  })

  const serieTop = f.driverSeries.find((s) => s.subjectId === 'driver_0001') ?? {
    subjectId: 'driver_0001',
    rounds: [] as RadarSubjectRound[],
  }
  const jogaveis = serieTop.rounds.filter((r) => r.expectedPoints > 0).slice(0, 5)

  // Realização integral (100%) nas 5 primeiras rodadas ⇒ VERDE.
  const verde = assessRadarLight({
    series: jogaveis.map((r) => ({ ...r, actualPoints: r.expectedPoints })),
    officialRoundsScored: 8,
    roundsCompleted: 8,
  })
  check(
    'RADAR-C-14: expectativa da Fase C cumprida (100% de realização) ⇒ VERDE',
    verde.light === 'VERDE' && verde.preliminary === 'FINAL',
    verde,
  )

  // Zero pontos com expectativa acumulada alta ⇒ VERMELHO.
  const vermelho = assessRadarLight({
    series: jogaveis.map((r) => ({ ...r, actualPoints: 0 })),
    officialRoundsScored: 8,
    roundsCompleted: 8,
  })
  const esperadoAcumulado = jogaveis.reduce((s, r) => s + r.expectedPoints, 0)
  check(
    `RADAR-C-15: expectativa ${esperadoAcumulado} pts com 0 realizados ⇒ VERMELHO (sem tolerância absoluta)`,
    vermelho.light === 'VERMELHO' && esperadoAcumulado >= 8,
    { vermelho, esperadoAcumulado },
  )
}

/* ------------------------------------------------------------------ */
console.log('\n========================================')
console.log(`RADAR-FASE-C: ${passed} PASS, ${failed} FAIL`)
// Guard de ambiente sem tipos Node: em browser, process não existe e o exit é ignorado.
const runnerEnv = globalThis as { process?: { exit?: (code: number) => void } }
if (failed > 0) {
  console.error('FALHAS:', failures)
  runnerEnv.process?.exit?.(1)
}
console.log('SUÍTE RADAR FASE C: 100% PASS (execução offline, sem PocketBase)')
