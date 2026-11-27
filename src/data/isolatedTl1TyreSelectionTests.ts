/**
 * APEX GP MANAGER 2.0 — TL1-PNEUS-SETUP-01A
 * Suíte de testes automatizados isolados de seleção e gerenciamento de pneus no TL1
 *
 * Validações:
 * 1. Seleção independente por carro (Carro 1 e Carro 2 com pneus e compostos distintos);
 * 2. Consumo do conjunto correto (apenas o conjunto selecionado sofre desgaste e acumula voltas);
 * 3. Retorno de pneus usados ao inventário com preservação de desgaste, voltas e condição (NOVO, POUCO_USO, USADO, MUITO_USO);
 * 4. Bloqueio de conjuntos indisponíveis (isAvailable === false ou lifePct === 0);
 * 5. Bloqueio de uso simultâneo do mesmo conjunto pelos dois carros (allocatedToCarIndex);
 * 6. Persistência após recarregamento (sem criar pneus gratuitos nem restaurar desgaste);
 * 7. Comportamento coerente em pista seca e molhada com preservação de compoundVsTrackFitness da v0.0.141.
 */

import { weekendStateService, DEFAULT_CAR_SETUP } from '@/services/weekendStateService'
import type { WeekendProgressState } from '@/services/weekendModel'
import type { CareerRecord } from '@/services/career'
import type { SeasonEventRecord } from '@/services/teamManagement'
import { circuits } from '@/data/game'
import { generateInitialTyreInventory } from '@/services/raceInteractiveEngine'

export interface Tl1TyreSelectionScenarioResult {
  scenarioId: number
  name: string
  passed: boolean
  details: string
}

export interface Tl1TyreSelectionTestSuiteReport {
  version: string
  timestamp: string
  passed: boolean
  passedCount: number
  totalCount: number
  scenarios: Tl1TyreSelectionScenarioResult[]
  logs: string[]
}

export function executeTl1TyreSelectionTestSuite(): Tl1TyreSelectionTestSuiteReport {
  const logs: string[] = [
    '🏁 INICIANDO BATERIA DETERMINÍSTICA: TL1-PNEUS-SETUP-01A',
    'Objetivo: Garantir que o manager possa escolher e utilizar conjuntos físicos de pneus nos stints do TL1 separadamente para Carro 1 e Carro 2.',
  ]

  const scenarios: Tl1TyreSelectionScenarioResult[] = []

  const mockCareer: CareerRecord = {
    id: 'career_tl1_pneus_test',
    user_id: 'user_test',
    name: 'Carreira Teste Pneus TL1',
    initial_year: 2026,
    current_year: 2026,
    universe_type: 'f1_oficial',
    manager_archetype_id: 'engenheiro',
    managed_team_id: 'apex_gp',
    managed_team_power_factor: 100,
    master_seed: 'SEED_TL1_PNEUS_TEST',
    rules_frozen: { rulesetVersion: '2026.1_PROVISIONAL' } as never,
    teams_config_frozen: [
      {
        teamId: 'apex_gp',
        teamName: 'Apex Grand Prix',
        teamCode: 'APX',
        driver1Id: 'driver_0001',
        driver2Id: 'driver_0002',
        engineId: 'eng_ferrari',
        powerFactor: 100,
      },
    ],
    created: new Date().toISOString(),
    updated: new Date().toISOString(),
  }

  const mockCircuit = circuits[0]

  const mockEvent: SeasonEventRecord = {
    id: 'event_tl1_pneus_01',
    career_id: 'career_tl1_pneus_test',
    season_id: 'season_2026',
    user_id: 'user_test',
    round: 1,
    circuit_id: mockCircuit.id,
    track_name: mockCircuit.nome,
    country_code: mockCircuit.codigoPais || 'BR',
    status: 'SCHEDULED',
    weekend_format: 'CONVENTIONAL',
    weather: {
      condition: 'SECO',
      airTempC: 24,
      trackTempC: 32,
    },
    results: {} as never,
    created: new Date().toISOString(),
    updated: new Date().toISOString(),
  }

  // 1. Cenário 1: Seleção independente por carro
  try {
    const state1 = weekendStateService.getWeekendState(mockEvent, mockCareer)
    weekendStateService.ensurePracticeSession(mockEvent, mockCareer, 'TL1', state1)

    const c1Set = state1.tyreInventory['driver_0001'].find((s) => s.compound === 'SOFT')!
    const c2Set = state1.tyreInventory['driver_0002'].find((s) => s.compound === 'HARD')!

    const resCar1 = weekendStateService.runPracticeStint(
      state1,
      'TL1',
      1,
      'driver_0001',
      {
        tyreSetId: c1Set.id,
        targetLaps: 3,
        setup: DEFAULT_CAR_SETUP,
        program: 'TYRE_TEST',
      },
      mockCircuit,
      mockCareer,
      'SECO',
    )

    const resCar2 = weekendStateService.runPracticeStint(
      resCar1.updatedState,
      'TL1',
      2,
      'driver_0002',
      {
        tyreSetId: c2Set.id,
        targetLaps: 4,
        setup: DEFAULT_CAR_SETUP,
        program: 'RACE_PACE',
      },
      mockCircuit,
      mockCareer,
      'SECO',
    )

    const passed1 =
      resCar1.stint.compound === 'SOFT' &&
      resCar2.stint.compound === 'HARD' &&
      resCar1.stint.tyreSetId === c1Set.id &&
      resCar2.stint.tyreSetId === c2Set.id &&
      resCar1.stint.carIndex === 1 &&
      resCar2.stint.carIndex === 2

    scenarios.push({
      scenarioId: 1,
      name: 'Seleção independente por carro',
      passed: passed1,
      details: passed1
        ? `PASS: Carro 1 utilizou SOFT (#${c1Set.id.slice(-4)}) e Carro 2 utilizou HARD (#${c2Set.id.slice(-4)}) de forma 100% isolada e independente.`
        : 'FAIL: Carro 1 e Carro 2 não processaram compostos/conjuntos independentes.',
    })
  } catch (err) {
    scenarios.push({
      scenarioId: 1,
      name: 'Seleção independente por carro',
      passed: false,
      details: `FAIL com exceção: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // 2. Cenário 2: Consumo estrito do conjunto correto
  try {
    const state2 = weekendStateService.getWeekendState(mockEvent, mockCareer)
    weekendStateService.ensurePracticeSession(mockEvent, mockCareer, 'TL1', state2)

    const selectedSet = state2.tyreInventory['driver_0001'][0]
    const otherSet = state2.tyreInventory['driver_0001'][1]

    const initialOtherWear = otherSet.wearPct
    const initialOtherLaps = otherSet.lapsUsed

    const { stint } = weekendStateService.runPracticeStint(
      state2,
      'TL1',
      1,
      'driver_0001',
      {
        tyreSetId: selectedSet.id,
        targetLaps: 5,
        setup: DEFAULT_CAR_SETUP,
        program: 'TYRE_TEST',
      },
      mockCircuit,
      mockCareer,
      'SECO',
    )

    const passed2 =
      selectedSet.wearPct > 0 &&
      selectedSet.lapsUsed === 5 &&
      stint.completedLaps === 5 &&
      otherSet.wearPct === initialOtherWear &&
      otherSet.lapsUsed === initialOtherLaps

    scenarios.push({
      scenarioId: 2,
      name: 'Consumo do conjunto correto',
      passed: passed2,
      details: passed2
        ? `PASS: Apenas o conjunto #${selectedSet.id.slice(-4)} sofreu desgaste (${selectedSet.wearPct}%) e acumulou voltas (${selectedSet.lapsUsed}). O conjunto #${otherSet.id.slice(-4)} permaneceu intocado (0% desgaste / 0 voltas).`
        : 'FAIL: Desgaste afetou outros conjuntos ou não consumiu o conjunto selecionado.',
    })
  } catch (err) {
    scenarios.push({
      scenarioId: 2,
      name: 'Consumo do conjunto correto',
      passed: false,
      details: `FAIL com exceção: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // 3. Cenário 3: Retorno de pneus usados ao inventário e preservação de condição
  try {
    const state3 = weekendStateService.getWeekendState(mockEvent, mockCareer)
    weekendStateService.ensurePracticeSession(mockEvent, mockCareer, 'TL1', state3)

    const softSet = state3.tyreInventory['driver_0001'].find((s) => s.compound === 'SOFT')!

    // 1º Stint com 3 voltas
    weekendStateService.runPracticeStint(
      state3,
      'TL1',
      1,
      'driver_0001',
      {
        tyreSetId: softSet.id,
        targetLaps: 3,
        setup: DEFAULT_CAR_SETUP,
        program: 'TYRE_TEST',
      },
      mockCircuit,
      mockCareer,
      'SECO',
    )

    const wearAfterStint1 = softSet.wearPct
    const lapsAfterStint1 = softSet.lapsUsed
    const condAfterStint1 = softSet.condition

    // 2º Stint com o MESMO conjunto para verificar acumulação
    weekendStateService.runPracticeStint(
      state3,
      'TL1',
      1,
      'driver_0001',
      {
        tyreSetId: softSet.id,
        targetLaps: 3,
        setup: DEFAULT_CAR_SETUP,
        program: 'TYRE_TEST',
      },
      mockCircuit,
      mockCareer,
      'SECO',
    )

    const passed3 =
      softSet.wearPct > wearAfterStint1 &&
      softSet.lapsUsed === lapsAfterStint1 + 3 &&
      softSet.condition !== 'NOVO' &&
      softSet.lifePct === 100 - softSet.wearPct

    scenarios.push({
      scenarioId: 3,
      name: 'Retorno de pneus usados ao inventário',
      passed: passed3,
      details: passed3
        ? `PASS: Pneus retornaram ao inventário preservando histórico acumulado. Stint 1: ${wearAfterStint1}% desg (${condAfterStint1}) -> Stint 2: ${softSet.wearPct}% desg (${softSet.condition}), ${softSet.lapsUsed} voltas totais.`
        : 'FAIL: Condição não acumulada ou revertida.',
    })
  } catch (err) {
    scenarios.push({
      scenarioId: 3,
      name: 'Retorno de pneus usados ao inventário',
      passed: false,
      details: `FAIL com exceção: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // 4. Cenário 4: Bloqueio de conjuntos indisponíveis (isAvailable === false ou lifePct === 0)
  try {
    const state4 = weekendStateService.getWeekendState(mockEvent, mockCareer)
    weekendStateService.ensurePracticeSession(mockEvent, mockCareer, 'TL1', state4)

    const unavailableSet = state4.tyreInventory['driver_0001'][2]
    unavailableSet.isAvailable = false

    let blockedUnavailable = false
    try {
      weekendStateService.runPracticeStint(
        state4,
        'TL1',
        1,
        'driver_0001',
        {
          tyreSetId: unavailableSet.id,
          targetLaps: 3,
          setup: DEFAULT_CAR_SETUP,
          program: 'TYRE_TEST',
        },
        mockCircuit,
        mockCareer,
        'SECO',
      )
    } catch {
      blockedUnavailable = true
    }

    const deadSet = state4.tyreInventory['driver_0001'][3]
    deadSet.wearPct = 100
    deadSet.lifePct = 0

    let blockedDead = false
    try {
      weekendStateService.runPracticeStint(
        state4,
        'TL1',
        1,
        'driver_0001',
        {
          tyreSetId: deadSet.id,
          targetLaps: 3,
          setup: DEFAULT_CAR_SETUP,
          program: 'TYRE_TEST',
        },
        mockCircuit,
        mockCareer,
        'SECO',
      )
    } catch {
      blockedDead = true
    }

    const passed4 = blockedUnavailable && blockedDead

    scenarios.push({
      scenarioId: 4,
      name: 'Bloqueio de conjuntos indisponíveis',
      passed: passed4,
      details: passed4
        ? `PASS: Conjunto com isAvailable=false foi bloqueado com sucesso (${blockedUnavailable}), e conjunto com 0% de vida útil também foi bloqueado (${blockedDead}).`
        : 'FAIL: Conjuntos indisponíveis não foram bloqueados pelo serviço.',
    })
  } catch (err) {
    scenarios.push({
      scenarioId: 4,
      name: 'Bloqueio de conjuntos indisponíveis',
      passed: false,
      details: `FAIL com exceção: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // 5. Cenário 5: Bloqueio de uso simultâneo do mesmo conjunto pelos dois carros
  try {
    const state5 = weekendStateService.getWeekendState(mockEvent, mockCareer)
    weekendStateService.ensurePracticeSession(mockEvent, mockCareer, 'TL1', state5)

    const sharedCandidate = state5.tyreInventory['driver_0001'][0]
    // Carro 1 roda com este conjunto
    weekendStateService.runPracticeStint(
      state5,
      'TL1',
      1,
      'driver_0001',
      {
        tyreSetId: sharedCandidate.id,
        targetLaps: 2,
        setup: DEFAULT_CAR_SETUP,
        program: 'TYRE_TEST',
      },
      mockCircuit,
      mockCareer,
      'SECO',
    )

    // Tentar executar no Carro 2 com este conjunto alocado ao Carro 1
    let blockedCrossCar = false
    // Adiciona o conjunto no inventário do piloto 2 para tentar uso indevido
    state5.tyreInventory['driver_0002'].push(sharedCandidate)

    try {
      weekendStateService.runPracticeStint(
        state5,
        'TL1',
        2,
        'driver_0002',
        {
          tyreSetId: sharedCandidate.id,
          targetLaps: 2,
          setup: DEFAULT_CAR_SETUP,
          program: 'TYRE_TEST',
        },
        mockCircuit,
        mockCareer,
        'SECO',
      )
    } catch {
      blockedCrossCar = true
    }

    const passed5 = blockedCrossCar && sharedCandidate.allocatedToCarIndex === 1

    scenarios.push({
      scenarioId: 5,
      name: 'Bloqueio de uso simultâneo/cruzado entre carros',
      passed: passed5,
      details: passed5
        ? `PASS: O Carro 2 foi impedido de utilizar o conjunto alocado ao Carro 1 (allocatedToCarIndex = 1).`
        : 'FAIL: O conjunto pôde ser compartilhado ou utilizado por outro carro.',
    })
  } catch (err) {
    scenarios.push({
      scenarioId: 5,
      name: 'Bloqueio de uso simultâneo/cruzado entre carros',
      passed: false,
      details: `FAIL com exceção: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // 6. Cenário 6: Persistência após recarregamento sem restaurar desgaste nem criar pneus extras
  try {
    const state6 = weekendStateService.getWeekendState(mockEvent, mockCareer)
    weekendStateService.ensurePracticeSession(mockEvent, mockCareer, 'TL1', state6)

    const initialTotalSetsD1 = state6.tyreInventory['driver_0001'].length
    const initialTotalSetsD2 = state6.tyreInventory['driver_0002'].length

    const testSet = state6.tyreInventory['driver_0001'][0]
    weekendStateService.runPracticeStint(
      state6,
      'TL1',
      1,
      'driver_0001',
      {
        tyreSetId: testSet.id,
        targetLaps: 4,
        setup: DEFAULT_CAR_SETUP,
        program: 'TYRE_TEST',
      },
      mockCircuit,
      mockCareer,
      'SECO',
    )

    const wearBeforeReload = testSet.wearPct
    const lapsBeforeReload = testSet.lapsUsed

    // Simula reload profundo (JSON serialize/deserialize)
    const reloadedState: WeekendProgressState = JSON.parse(JSON.stringify(state6))
    const reloadedEvent: SeasonEventRecord = {
      ...mockEvent,
      results: {
        weekendProgress: reloadedState,
      } as never,
    }

    // Chama getWeekendState e ensurePracticeSession na instância recarregada
    const recoveredState = weekendStateService.getWeekendState(reloadedEvent, mockCareer)
    const recoveredSet = recoveredState.tyreInventory['driver_0001'].find(
      (s) => s.id === testSet.id,
    )!

    const passed6 =
      recoveredSet.wearPct === wearBeforeReload &&
      recoveredSet.lapsUsed === lapsBeforeReload &&
      recoveredState.tyreInventory['driver_0001'].length === initialTotalSetsD1 &&
      recoveredState.tyreInventory['driver_0002'].length === initialTotalSetsD2

    scenarios.push({
      scenarioId: 6,
      name: 'Persistência após recarregamento',
      passed: passed6,
      details: passed6
        ? `PASS: Desgaste (${recoveredSet.wearPct}%) e voltas (${recoveredSet.lapsUsed}) intactos após recarga. Contagem de conjuntos permaneceu estritamente constante (D1: ${initialTotalSetsD1}, D2: ${initialTotalSetsD2}) sem criar pneus gratuitos.`
        : 'FAIL: Desgaste foi restaurado ou quantidade de pneus foi alterada na recarga.',
    })
  } catch (err) {
    scenarios.push({
      scenarioId: 6,
      name: 'Persistência após recarregamento',
      passed: false,
      details: `FAIL com exceção: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // 7. Cenário 7: Comportamento coerente em pista seca e molhada com compoundVsTrackFitness preservado
  try {
    const wetEvent: SeasonEventRecord = {
      ...mockEvent,
      id: 'event_wet_test',
      weather: {
        condition: 'CHUVA_FORTE',
        airTempC: 18,
        trackTempC: 20,
      },
    }

    const stateWet = weekendStateService.getWeekendState(wetEvent, mockCareer)
    const { session: wetSession } = weekendStateService.ensurePracticeSession(
      wetEvent,
      mockCareer,
      'TL1',
      stateWet,
    )

    // Força lâmina d'água de 2.8mm para testar penalização física
    if (wetSession.trackPhysicalState) {
      wetSession.trackPhysicalState.trackWaterDepthMm = 2.8
      wetSession.trackPhysicalState.dryLineFormationPct = 0
    }

    const wetSet = stateWet.tyreInventory['driver_0001'].find((s) => s.compound === 'WET')!
    const softSet = stateWet.tyreInventory['driver_0001'].find((s) => s.compound === 'SOFT')!

    const resWet = weekendStateService.runPracticeStint(
      stateWet,
      'TL1',
      1,
      'driver_0001',
      {
        tyreSetId: wetSet.id,
        targetLaps: 3,
        setup: DEFAULT_CAR_SETUP,
        program: 'TYRE_TEST',
      },
      mockCircuit,
      mockCareer,
      wetEvent.weather,
    )

    // Reseta estado para paridade
    if (wetSession.trackPhysicalState) {
      wetSession.trackPhysicalState.trackWaterDepthMm = 2.8
      wetSession.trackPhysicalState.dryLineFormationPct = 0
    }

    const resSoft = weekendStateService.runPracticeStint(
      stateWet,
      'TL1',
      1,
      'driver_0001',
      {
        tyreSetId: softSet.id,
        targetLaps: 3,
        setup: DEFAULT_CAR_SETUP,
        program: 'TYRE_TEST',
      },
      mockCircuit,
      mockCareer,
      wetEvent.weather,
    )

    // Na chuva forte (2.8mm), SOFT deve ser substancialmente mais lento que WET (~9.5s) e sofrer maior desgaste
    const timeDelta = resSoft.stint.bestLapS - resWet.stint.bestLapS
    const passed7 =
      timeDelta >= 8.0 && resSoft.stint.tyreWearAtEndPct > resWet.stint.tyreWearAtEndPct

    scenarios.push({
      scenarioId: 7,
      name: 'Física da chuva e fitness de composto preservados',
      passed: passed7,
      details: passed7
        ? `PASS: WET atingiu ${resWet.stint.bestLapS}s vs SOFT com ${resSoft.stint.bestLapS}s (delta de +${timeDelta.toFixed(2)}s na chuva pesada de 2.80mm). Degradação do SOFT foi de ${resSoft.stint.tyreWearAtEndPct}% vs ${resWet.stint.tyreWearAtEndPct}% do WET.`
        : `FAIL: Fitness ou penalização física da chuva não bateu: delta = ${timeDelta}s.`,
    })
  } catch (err) {
    scenarios.push({
      scenarioId: 7,
      name: 'Física da chuva e fitness de composto preservados',
      passed: false,
      details: `FAIL com exceção: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  const passedCount = scenarios.filter((s) => s.passed).length
  const totalCount = scenarios.length
  const allPassed = passedCount === totalCount

  logs.push(
    `Resultado da Suíte TL1-PNEUS-SETUP-01A: ${passedCount}/${totalCount} cenários aprovados.`,
  )
  scenarios.forEach((s) => {
    logs.push(`- Cenário ${s.scenarioId} [${s.passed ? 'PASS' : 'FAIL'}]: ${s.details}`)
  })

  return {
    version: 'TL1-PNEUS-SETUP-01A-v0.0.141',
    timestamp: new Date().toISOString(),
    passed: allPassed,
    passedCount,
    totalCount,
    scenarios,
    logs,
  }
}
