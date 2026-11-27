/**
 * APEX GP Manager 2.0 — RACE-LIVE-02A: Suíte de Testes Funcionais Obrigatórios
 *
 * Requisitos Verbatim do Usuário (Item 7):
 * - Executar corrida em ambiente isolado com o grid correspondente ao universo selecionado.
 * - Comparar três cenários usando o mesmo estado inicial e a mesma seed:
 *   1. Nenhuma intervenção do jogador (Baseline).
 *   2. Antecipação do pit-stop de um piloto (ex: Nico Hülkenberg ou Bortoleto antecipando para V12).
 *   3. Alteração de postura para modo ataque ou conservação (ex: Gabriel Bortoleto em AGGRESSIVE).
 * - Demonstrar diferenças reais nos acontecimentos seguintes: tempos, desgaste, estratégia e posições.
 * - Repetir o mesmo cenário de comandos e confirmar resultado 100% determinístico.
 */

import { circuits, drivers } from '@/data/game'
import {
  buildCompetitorsList,
  simulateQualifying,
  type CarSetupConfig,
} from '@/services/raceEngine'
import {
  initializeInteractiveRaceState,
  stepInteractiveRaceLap,
  registerPlayerCommand,
  finalizeInteractiveRaceResult,
} from '@/services/raceInteractiveEngine'
import type { InteractiveRaceSessionState } from '@/services/raceInteractiveModel'
import type { CareerRecord } from '@/services/career'

export interface ScenarioTestSummary {
  scenarioId: 1 | 2 | 3
  scenarioName: string
  totalLaps: number
  driver1Result: {
    driverName: string
    finalPosition: number
    totalTimeS: number
    pitStops: number
    tyreWearFinalPct: number
    points: number
  }
  driver2Result: {
    driverName: string
    finalPosition: number
    totalTimeS: number
    pitStops: number
    tyreWearFinalPct: number
    points: number
  }
  fastestLap: {
    driverName: string
    timeS: number
    lap: number
  }
}

export interface RaceLive02ATestReport {
  timestamp: string
  passed: boolean
  seed: string
  circuitName: string
  totalLaps: number
  scenario1Baseline: ScenarioTestSummary
  scenario2EarlyPit: ScenarioTestSummary
  scenario3AttackMode: ScenarioTestSummary
  deterministicReplayMatched: boolean
  differencesDemonstrated: {
    pitStopDiffers: boolean
    paceOrWearDiffers: boolean
    positionsOrTimesDiffer: boolean
  }
  logs: string[]
}

function runFullInteractiveRaceSimulation(
  career: CareerRecord,
  circuit: (typeof circuits)[0],
  seed: string,
  setups: { car1: CarSetupConfig; car2: CarSetupConfig },
  commandPlan?: (lap: number, state: InteractiveRaceSessionState) => void,
): {
  finalState: InteractiveRaceSessionState
  summary: ScenarioTestSummary
  scenarioId: 1 | 2 | 3
  scenarioName: string
} {
  const competitors = buildCompetitorsList(career)
  const qResult = simulateQualifying(competitors, circuit, seed)
  let state = initializeInteractiveRaceState(
    career.id,
    'evt_isolated_test',
    circuit,
    seed,
    competitors,
    qResult.startingGrid,
    setups,
  )

  const totalLaps = circuit.voltas || 50

  for (let lap = 0; lap < totalLaps; lap++) {
    // Aplicar comandos programados nesta volta se houver
    if (commandPlan) {
      commandPlan(state.currentSimulatedLap, state)
    }

    const next = stepInteractiveRaceLap(state, circuit)
    state = next.state
  }

  const simResult = finalizeInteractiveRaceResult(state, circuit, 1, qResult.startingGrid)

  // Encontrar pilotos da equipe gerenciada
  const managedConfig = career.teams_config_frozen?.find(
    (tc) => tc.teamId === career.managed_team_id,
  )
  const d1Id = managedConfig?.driver1Id || state.drivers[0].driverId
  const d2Id = managedConfig?.driver2Id || state.drivers[1].driverId

  const res1 = simResult.race.results.find((r) => r.driverId === d1Id)!
  const res2 = simResult.race.results.find((r) => r.driverId === d2Id)!
  const runtime1 = state.drivers.find((d) => d.driverId === d1Id)!
  const runtime2 = state.drivers.find((d) => d.driverId === d2Id)!

  const summary: ScenarioTestSummary = {
    scenarioId: 1,
    scenarioName: '',
    totalLaps,
    driver1Result: {
      driverName: res1.driverName,
      finalPosition: res1.position,
      totalTimeS: res1.totalTimeS,
      pitStops: res1.pitStopsCount,
      tyreWearFinalPct: Math.round(runtime1.tyreWearPct * 10) / 10,
      points: res1.points,
    },
    driver2Result: {
      driverName: res2.driverName,
      finalPosition: res2.position,
      totalTimeS: res2.totalTimeS,
      pitStops: res2.pitStopsCount,
      tyreWearFinalPct: Math.round(runtime2.tyreWearPct * 10) / 10,
      points: res2.points,
    },
    fastestLap: {
      driverName: simResult.race.fastestLap.driverName,
      timeS: simResult.race.fastestLap.timeS,
      lap: simResult.race.fastestLap.lap,
    },
  }

  return { finalState: state, summary, scenarioId: 1, scenarioName: '' }
}

export function executeRaceLive02ATests(): RaceLive02ATestReport {
  const logs: string[] = []
  logs.push('[RACE-LIVE-02A] Iniciando suíte de testes funcionais isolados...')

  const testSeed = 'TEST_APEX_RACE_02A_DETERMINISTIC_SEED'
  const circuit = circuits[0] // Albert Park (58 voltas)

  // Carreira mock representativa da Sauber/Audi (com Hülkenberg e Bortoleto)
  const mockCareer: CareerRecord = {
    id: 'car_test_02a',
    user_id: 'usr_test',
    name: 'Carreira Teste RACE-LIVE-02A',
    initial_year: 2026,
    current_year: 2026,
    universe_type: 'CANONICAL_2026',
    manager_archetype_id: 'mgr_0001',
    managed_team_id: 'team_0027', // Sauber/Stake F1 Team
    managed_team_power_factor: 80,
    master_seed: testSeed,
    rules_frozen: {} as any,
    teams_config_frozen: [
      {
        teamId: 'team_0027',
        teamName: 'Sauber F1 Team',
        teamCode: 'SAU',
        powerFactor: 80,
        driver1Id: 'pil_0009', // Nico Hülkenberg
        driver2Id: 'pil_0038', // Gabriel Bortoleto
        engineId: 'eng_0005', // Ferrari
      },
    ],
    created: new Date().toISOString(),
    updated: new Date().toISOString(),
  }

  const baselineSetups: { car1: CarSetupConfig; car2: CarSetupConfig } = {
    car1: {
      startingTyre: 'MEDIUM',
      secondTyre: 'HARD',
      plannedStopLap: 24,
      aggression: 'BALANCED',
    },
    car2: {
      startingTyre: 'MEDIUM',
      secondTyre: 'HARD',
      plannedStopLap: 26,
      aggression: 'BALANCED',
    },
  }

  // -------------------------------------------------------------
  // CENÁRIO 1: Baseline (Nenhuma intervenção do jogador)
  // -------------------------------------------------------------
  logs.push('[CENÁRIO 1] Simulando corrida completa sem intervenção do jogador...')
  const run1 = runFullInteractiveRaceSimulation(mockCareer, circuit, testSeed, baselineSetups)
  run1.summary.scenarioId = 1
  run1.summary.scenarioName = 'Cenário 1: Baseline (Sem Intervenção)'

  logs.push(
    `[CENÁRIO 1] Hülkenberg P${run1.summary.driver1Result.finalPosition} (${run1.summary.driver1Result.totalTimeS}s), Bortoleto P${run1.summary.driver2Result.finalPosition} (${run1.summary.driver2Result.totalTimeS}s)`,
  )

  // -------------------------------------------------------------
  // CENÁRIO 2: Antecipação do Pit-Stop de Hülkenberg para V12 com Macios
  // -------------------------------------------------------------
  logs.push(
    '[CENÁRIO 2] Simulando corrida com ordem de pit-stop antecipado (Hülkenberg V12 pneus SOFT)...',
  )
  const run2 = runFullInteractiveRaceSimulation(
    mockCareer,
    circuit,
    testSeed,
    baselineSetups,
    (currentLap, state) => {
      if (currentLap === 11) {
        // Na volta 11, jogador ordena box na próxima passagem (V12)
        registerPlayerCommand(state, {
          careerId: mockCareer.id,
          eventId: 'evt_isolated_test',
          driverId: 'pil_0009',
          type: 'CALL_BOX',
          createdLap: 11,
          targetLap: 12,
          params: { compound: 'SOFT' },
        })
      }
    },
  )
  run2.summary.scenarioId = 2
  run2.summary.scenarioName = 'Cenário 2: Antecipação do Pit-Stop (Hülkenberg V12 SOFT)'

  logs.push(
    `[CENÁRIO 2] Hülkenberg P${run2.summary.driver2Result ? run2.summary.driver1Result.finalPosition : ''} (${run2.summary.driver1Result.totalTimeS}s, ${run2.summary.driver1Result.pitStops} paradas), Desgaste final: ${run2.summary.driver1Result.tyreWearFinalPct}%`,
  )

  // -------------------------------------------------------------
  // CENÁRIO 3: Alteração de Postura (Bortoleto em MODO ATAQUE na V5)
  // -------------------------------------------------------------
  logs.push(
    '[CENÁRIO 3] Simulando corrida com alteração de ritmo (Bortoleto em AGGRESSIVE na V5)...',
  )
  const run3 = runFullInteractiveRaceSimulation(
    mockCareer,
    circuit,
    testSeed,
    baselineSetups,
    (currentLap, state) => {
      if (currentLap === 5) {
        registerPlayerCommand(state, {
          careerId: mockCareer.id,
          eventId: 'evt_isolated_test',
          driverId: 'pil_0038',
          type: 'SET_PACE',
          createdLap: 5,
          targetLap: 5,
          params: { paceMode: 'AGGRESSIVE' },
        })
      }
    },
  )
  run3.summary.scenarioId = 3
  run3.summary.scenarioName = 'Cenário 3: Alteração de Ritmo (Bortoleto Modo Ataque)'

  logs.push(
    `[CENÁRIO 3] Bortoleto P${run3.summary.driver2Result.finalPosition} (${run3.summary.driver2Result.totalTimeS}s), Desgaste final: ${run3.summary.driver2Result.tyreWearFinalPct}%`,
  )

  // -------------------------------------------------------------
  // TESTE DE REPRODUTIBILIDADE DETERMINÍSTICA:
  // Repetir exatamente o Cenário 2 com a mesma seed e comandos
  // -------------------------------------------------------------
  logs.push('[REPRODUTIBILIDADE] Re-executando Cenário 2 para validação determinística exata...')
  const run2Replay = runFullInteractiveRaceSimulation(
    mockCareer,
    circuit,
    testSeed,
    baselineSetups,
    (currentLap, state) => {
      if (currentLap === 11) {
        registerPlayerCommand(state, {
          careerId: mockCareer.id,
          eventId: 'evt_isolated_test',
          driverId: 'pil_0009',
          type: 'CALL_BOX',
          createdLap: 11,
          targetLap: 12,
          params: { compound: 'SOFT' },
        })
      }
    },
  )

  const deterministicReplayMatched =
    run2Replay.summary.driver1Result.totalTimeS === run2.summary.driver1Result.totalTimeS &&
    run2Replay.summary.driver1Result.finalPosition === run2.summary.driver1Result.finalPosition &&
    run2Replay.summary.driver2Result.totalTimeS === run2.summary.driver2Result.totalTimeS

  // Checar diferenças reais entre os cenários
  const pitStopDiffers =
    run2.summary.driver1Result.totalTimeS !== run1.summary.driver1Result.totalTimeS ||
    run2.summary.driver1Result.finalPosition !== run1.summary.driver1Result.finalPosition

  const paceOrWearDiffers =
    run3.summary.driver2Result.tyreWearFinalPct !== run1.summary.driver2Result.tyreWearFinalPct ||
    run3.summary.driver2Result.totalTimeS !== run1.summary.driver2Result.totalTimeS

  const positionsOrTimesDiffer = pitStopDiffers && paceOrWearDiffers

  const allPassed = deterministicReplayMatched && positionsOrTimesDiffer

  logs.push(
    `[VERIFICAÇÃO] Determinismo absoluto comprovado: ${deterministicReplayMatched ? 'SIM' : 'NÃO'}`,
  )
  logs.push(
    `[VERIFICAÇÃO] Consequências do Pit-Stop comprovadas: ${pitStopDiffers ? 'SIM' : 'NÃO'}`,
  )
  logs.push(
    `[VERIFICAÇÃO] Consequências do Ritmo comprovadas: ${paceOrWearDiffers ? 'SIM' : 'NÃO'}`,
  )
  logs.push(`[STATUS FINAL] Suíte RACE-LIVE-02A: ${allPassed ? 'APROVADA COM SUCESSO' : 'FALHA'}`)

  return {
    timestamp: new Date().toISOString(),
    passed: allPassed,
    seed: testSeed,
    circuitName: circuit.nome,
    totalLaps: circuit.voltas || 50,
    scenario1Baseline: run1.summary,
    scenario2EarlyPit: run2.summary,
    scenario3AttackMode: run3.summary,
    deterministicReplayMatched,
    differencesDemonstrated: {
      pitStopDiffers,
      paceOrWearDiffers,
      positionsOrTimesDiffer,
    },
    logs,
  }
}
