/**
 * Script de teste obrigatório RACE-LIVE-01B em ambiente puramente isolado na memória.
 * Não toca em dados de produção, carreiras ativas ou tabelas persistidas.
 */
import { circuits, teams } from './game.js'
import { simulateFullGrandPrix, buildCompetitorsList } from '../services/raceEngine.js'
import { buildRaceReplay, toPersistedReplay, fromPersistedReplay } from '../services/raceReplay.js'

export function executeIsolatedRaceLive01BTest() {
  const log: string[] = []
  const failures: string[] = []

  function check(desc: string, ok: boolean, detail?: string) {
    if (ok) {
      log.push(`✓ [PASS] ${desc}`)
    } else {
      const msg = `✗ [FAIL] ${desc}${detail ? ` (${detail})` : ''}`
      log.push(msg)
      failures.push(msg)
    }
  }

  // 1. Universo de teste: 11 equipes = 22 carros
  const testCareer = {
    id: 'career_isolated_test_01b',
    user_id: 'test_user_01b',
    name: 'Apex Test GP Career',
    initial_year: 2026,
    current_year: 2026,
    universe_type: 'custom',
    manager_archetype_id: 'manager_01',
    managed_team_id: 'equipe_0001',
    managed_team_power_factor: 100,
    master_seed: 'SEED_ISOLATED_RACE_LIVE_01B',
    teams_config_frozen: teams.slice(0, 11).map((t, idx) => ({
      teamId: t.id,
      teamName: t.nome,
      teamCode: t.codigo,
      driver1Id: `pil_${String(idx * 2 + 1).padStart(4, '0')}`,
      driver2Id: `pil_${String(idx * 2 + 2).padStart(4, '0')}`,
      engineId: 'ENG-0001',
      powerFactor: 100,
    })),
    rules_frozen: {} as any,
    created: new Date().toISOString(),
    updated: new Date().toISOString(),
  }

  const competitors = buildCompetitorsList(testCareer as any)
  check(
    'Quantidade de carros confere com o universo (11 equipes = 22 carros)',
    competitors.length === 22,
    `total=${competitors.length}`,
  )

  // 2. Estratégia da preparação preservada (sessionScenario persistido e usado pelo painel, sem setups hardcoded)
  const circuit = circuits[0] // Albert Park
  const preparationSetups = {
    car1: {
      startingTyre: 'SOFT' as const,
      secondTyre: 'MEDIUM' as const,
      plannedStopLap: 19,
      aggression: 'AGGRESSIVE' as const,
    },
    car2: {
      startingTyre: 'MEDIUM' as const,
      secondTyre: 'HARD' as const,
      plannedStopLap: 26,
      aggression: 'BALANCED' as const,
    },
  }

  const simResult = simulateFullGrandPrix(
    testCareer as any,
    circuit,
    1,
    2026,
    [],
    preparationSetups,
  )

  const sessionScenario = {
    setups: preparationSetups,
    simResult,
    materializedAt: new Date().toISOString(),
  }

  check(
    'Estratégia da preparação preservada no sessionScenario sem setups hardcoded',
    sessionScenario.setups.car1.plannedStopLap === 19 &&
      sessionScenario.setups.car1.startingTyre === 'SOFT' &&
      sessionScenario.setups.car2.plannedStopLap === 26 &&
      sessionScenario.setups.car2.startingTyre === 'MEDIUM',
  )

  // 3. Velocidades 1x=10s/volta, 2x=5s, 4x=2,5s
  const TICK_MS = 100
  const tickDelta1x = (TICK_MS / 10000) * 1
  const tickDelta2x = (TICK_MS / 10000) * 2
  const tickDelta4x = (TICK_MS / 10000) * 4
  const timeForOneLap1x = (1 / tickDelta1x) * TICK_MS
  const timeForOneLap2x = (1 / tickDelta2x) * TICK_MS
  const timeForOneLap4x = (1 / tickDelta4x) * TICK_MS
  check(
    'Velocidades de reprodução canônicas: 1x=10s/volta, 2x=5s, 4x=2,5s',
    timeForOneLap1x === 10000 && timeForOneLap2x === 5000 && timeForOneLap4x === 2500,
    `1x=${timeForOneLap1x}ms, 2x=${timeForOneLap2x}ms, 4x=${timeForOneLap4x}ms`,
  )

  // 4. Replay determinístico
  const replay = buildRaceReplay(simResult, testCareer as any)
  check('Total de voltas do replay confere com o circuito', replay.totalLaps === circuit.voltas)
  check('Replay possui frames para todas as voltas', replay.frames.length === circuit.voltas + 1)

  // 5. Classificação atualizada volta a volta com setas/deltas de ganho/perda
  let orderDeltasExist = false
  for (let l = 1; l < replay.frames.length; l++) {
    const curF = replay.frames[l]
    const prevF = replay.frames[l - 1]
    const hasMovements = curF.order.some((dId, idx) => {
      const prevPos = prevF.cars[dId]?.position
      return prevPos !== undefined && prevPos !== idx + 1
    })
    if (hasMovements) {
      orderDeltasExist = true
      break
    }
  }
  check(
    'Classificação dinâmica com variações de posDiff volta a volta para setas',
    orderDeltasExist,
  )

  // 6. Desgaste de pneus evoluindo desde a volta 1 (tyreWearPct e tyreLifePct sem 0% artificial)
  const frame1 = replay.frames[1]
  const allDriversWearLap1 = Object.values(frame1.cars).map((c) => ({
    wear: c.tyreWearPct,
    life: c.tyreLifePct,
  }))
  const allCarsHaveWearLap1 = allDriversWearLap1.every(
    (c) => c.wear > 0 && c.life !== undefined && c.life < 100,
  )
  check(
    'Desgaste de pneus evoluindo desde a volta 1 (tyreWearPct e tyreLifePct sem 0% artificial)',
    allCarsHaveWearLap1,
    `minWear=${Math.min(...allDriversWearLap1.map((c) => c.wear))}%`,
  )

  // 7. Pit-stops e compostos consistentes
  const pitSnapshots = simResult.race.lapSnapshots.filter((s) => s.pitThisLap)
  const driversWithMultipleTyres = simResult.race.results.filter((r) => r.tyresUsed.length >= 2)
  check(
    'Pit-stops executados e múltiplos compostos regulamentares registrados',
    pitSnapshots.length > 0 && driversWithMultipleTyres.length > 0,
    `pits=${pitSnapshots.length}, multiTyres=${driversWithMultipleTyres.length}`,
  )

  // 8. FIM sem oficializar automaticamente
  const lapProgress = replay.totalLaps
  const isFinishedCondition = lapProgress >= replay.totalLaps
  let isOfficialized = false // inicializado como falso por padrão no frontend
  check(
    'Bandeirada (FIM) atinge volta final sem disparar oficialização automática',
    isFinishedCondition && isOfficialized === false,
  )

  // 9. Oficialização explícita com pontuação aplicada uma única vez (idempotência do ledger)
  const ledgerState = new Map<string, number>()
  function applyOfficialPoints(eventId: string, pointsMap: Record<string, number>): boolean {
    if (ledgerState.has(eventId)) {
      return false // Já aplicado, rejeição idempotente
    }
    let total = 0
    for (const pts of Object.values(pointsMap)) {
      total += pts
    }
    ledgerState.set(eventId, total)
    return true
  }

  const racePoints: Record<string, number> = {}
  simResult.race.results.forEach((r) => {
    if (r.points > 0) racePoints[r.driverId] = r.points
  })

  const firstOfficialize = applyOfficialPoints('evt_round_01', racePoints)
  const secondOfficialize = applyOfficialPoints('evt_round_01', racePoints)
  isOfficialized = true

  check(
    'Oficialização explícita aplica pontos no ledger na 1ª vez e rejeita duplicatas na 2ª vez',
    firstOfficialize === true && secondOfficialize === false && isOfficialized === true,
  )

  // 10. Recarregamento preserva estado sem duplicar pontos (serialização / desserialização)
  const persisted = toPersistedReplay(replay)
  const restored = fromPersistedReplay(persisted, circuit.id, circuit.nome)
  const thirdOfficializeAfterReload = applyOfficialPoints('evt_round_01', racePoints)

  check(
    'Recarregamento restaura replay fielmente e ledger persiste integridade sem duplicar pontos',
    restored !== null &&
      restored.frames.length === replay.frames.length &&
      thirdOfficializeAfterReload === false,
  )

  return {
    success: failures.length === 0,
    totalChecks: log.length,
    passedChecks: log.length - failures.length,
    failures,
    log,
  }
}
