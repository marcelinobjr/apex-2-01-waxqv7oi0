/**
 * APEX GP MANAGER 2.0 — TYRE-SYNC-01
 * Suíte de Testes Automatizados Isolados de Sincronização de Inventário de Pneus Sprint -> Classificação
 * (TSYNC-01 a TSYNC-04)
 *
 * TSYNC-01: Desgaste preservado: Medium #1 inicia Sprint a 100%, termina a 41%; após completeSprintRace,
 *           weekendProgress.tyreInventory tem 41% (mesmo valor exato).
 * TSYNC-02: Dois carros: C1 Soft #2 = 52% e C2 Medium #1 = 67% chegam à Classificação corretamente
 *           associados aos carros certos (chaves canônicas dos pilotos).
 * TSYNC-03: Idempotência: chamar completeSprintRace 10x; após a 1ª chamada, condição, voltas, histórico
 *           e quantidade de jogos permanecem rigorosamente inalterados.
 * TSYNC-04: Identidade física: o mesmo tyreSetId usado na Sprint aparece na etapa seguinte;
 *           nenhum clone ou ID novo criado.
 */

import { weekendStateService } from '@/services/weekendStateService'
import type {
  InteractiveDriverRuntimeState,
  InteractiveRaceSessionState,
  PhysicalTyreSet,
} from '@/services/raceInteractiveModel'
import type { SeasonEventRecord } from '@/services/teamManagement'
import type { CareerRecord } from '@/services/career'
import type { SprintRaceResultData } from '@/services/weekendModel'
import { findCanonicalDriver } from '@/data/game'

export interface TyreSyncScenarioResult {
  scenarioId: string
  scenarioName: string
  passed: boolean
  details: string
  metrics?: Record<string, unknown>
}

export interface TyreSyncTestSuiteReport {
  suiteName: string
  version: string
  timestamp: string
  passed: boolean
  checksPassed: number
  totalChecks: number
  scenarios: TyreSyncScenarioResult[]
  logs: string[]
}

function createMockEvent(eventId = 'event_sync_test'): SeasonEventRecord {
  return {
    id: eventId,
    season_id: 'season_sync_2026',
    career_id: 'career_sync_test',
    round: 4,
    circuit_id: 'shanghai',
    track_name: 'Circuito Internacional de Xangai',
    weekend_format: 'SPRINT',
    status: 'SCHEDULED',
    weather: { condition: 'SECO', airTempC: 22, trackTempC: 32 },
    results: {},
  } as unknown as SeasonEventRecord
}

function createMockCareer(careerId = 'career_sync_test'): CareerRecord {
  return {
    id: careerId,
    user_id: 'user_sync_test',
    team_name: 'Apex GP',
    managed_team_id: 'team_apex',
    current_year: 2026,
    master_seed: 'TYRE_SYNC_TEST_SEED',
    teams_config_frozen: [
      {
        teamId: 'team_apex',
        driver1Id: 'driver_0001',
        driver2Id: 'driver_0002',
      },
    ],
    rules_frozen: {
      rulesetVersion: '2026_FIA_STANDARD',
    },
  } as unknown as CareerRecord
}

function createMockSprintResult(
  driver1Id = 'driver_0001',
  driver2Id = 'driver_0002',
): SprintRaceResultData {
  return {
    round: 4,
    circuitId: 'shanghai',
    trackName: 'Circuito Internacional de Xangai',
    totalLaps: 19,
    completedAt: new Date().toISOString(),
    winnerDriverId: driver1Id,
    pointsDistributed: {
      [driver1Id]: 8,
      [driver2Id]: 7,
    },
    fastestLap: {
      driverId: driver1Id,
      driverName: 'Piloto Um',
      teamName: 'Apex GP',
      lap: 12,
      timeS: 82.0,
    },
    results: [
      {
        position: 1,
        driverId: driver1Id,
        driverName: 'Piloto Um',
        driverShort: 'DR1',
        teamId: 'team_apex',
        teamName: 'Apex GP',
        teamCode: 'APX',
        teamColor: '#ff0055',
        isPlayerTeam: true,
        startGridPosition: 1,
        gridDelta: 0,
        totalTimeS: 1800,
        gapToWinnerS: 0,
        status: 'FINISHED',
        points: 8,
        fastestLapS: 82.0,
        pitStopsCount: 0,
        tyresUsed: ['MEDIUM'],
      },
      {
        position: 2,
        driverId: driver2Id,
        driverName: 'Piloto Dois',
        driverShort: 'DR2',
        teamId: 'team_apex',
        teamName: 'Apex GP',
        teamCode: 'APX',
        teamColor: '#ff0055',
        isPlayerTeam: true,
        startGridPosition: 2,
        gridDelta: 0,
        totalTimeS: 1802.5,
        gapToWinnerS: 2.5,
        status: 'FINISHED',
        points: 7,
        fastestLapS: 82.5,
        pitStopsCount: 0,
        tyresUsed: ['MEDIUM'],
      },
    ],
  }
}

function createMockInteractiveState(opts?: {
  d1Tyres?: PhysicalTyreSet[]
  d2Tyres?: PhysicalTyreSet[]
}): InteractiveRaceSessionState {
  const d1Id = 'driver_0001'
  const d2Id = 'driver_0002'

  const driver1: InteractiveDriverRuntimeState = {
    driverId: d1Id,
    driverName: 'Piloto Um',
    driverShort: 'DR1',
    driverNumber: 1,
    qualifyingPace: 90,
    overtaking: 88,
    defending: 86,
    carPerformance: 88,
    enginePower: 88,
    engineReliability: 92,
    startGridPos: 1,
    totalAccumulatedTimeS: 1800,
    currentLapTimeS: 82.0,
    fastestLapS: 82.0,
    teamId: 'team_apex',
    teamName: 'Apex GP',
    teamCode: 'APX',
    teamColor: '#ff0055',
    carIndex: 1,
    isPlayerTeam: true,
    currentPosition: 1,
    gapToLeaderS: 0,
    currentCompound: 'MEDIUM',
    currentTyreSetId: 'tyre_d1_MEDIUM_1',
    tyreAgeLaps: 19,
    tyreWearPct: 59,
    currentPaceMode: 'BALANCED',
    pitStopsDone: 0,
    plannedStopsLaps: [],
    plannedCompounds: [],
    status: 'FINISHED',
    pitStopsHistory: [],
    tyresUsed: ['MEDIUM'],
    consistency: 90,
    starts: 88,
    racePace: 90,
    tyreManagement: 85,
    damage: {
      frontWingPct: 0,
      suspensionPct: 0,
      powerLossPct: 0,
      needsWingReplacement: false,
      hasPuncture: false,
    },
  }

  const driver2: InteractiveDriverRuntimeState = {
    driverId: d2Id,
    driverName: 'Piloto Dois',
    driverShort: 'DR2',
    driverNumber: 2,
    qualifyingPace: 85,
    overtaking: 82,
    defending: 84,
    carPerformance: 85,
    enginePower: 85,
    engineReliability: 90,
    startGridPos: 2,
    totalAccumulatedTimeS: 1802.5,
    currentLapTimeS: 82.5,
    fastestLapS: 82.5,
    teamId: 'team_apex',
    teamName: 'Apex GP',
    teamCode: 'APX',
    teamColor: '#ff0055',
    carIndex: 2,
    isPlayerTeam: true,
    currentPosition: 2,
    gapToLeaderS: 2.5,
    currentCompound: 'MEDIUM',
    currentTyreSetId: 'tyre_d2_MEDIUM_1',
    tyreAgeLaps: 19,
    tyreWearPct: 33,
    currentPaceMode: 'BALANCED',
    pitStopsDone: 0,
    plannedStopsLaps: [],
    plannedCompounds: [],
    status: 'FINISHED',
    pitStopsHistory: [],
    tyresUsed: ['MEDIUM'],
    consistency: 85,
    starts: 82,
    racePace: 88,
    tyreManagement: 80,
    damage: {
      frontWingPct: 0,
      suspensionPct: 0,
      powerLossPct: 0,
      needsWingReplacement: false,
      hasPuncture: false,
    },
  }

  const defaultD1Tyres: PhysicalTyreSet[] = opts?.d1Tyres || [
    {
      id: 'tyre_d1_MEDIUM_1',
      compound: 'MEDIUM',
      setNumber: 1,
      lifePct: 41,
      wearPct: 59,
      condition: 'USADO',
      isAvailable: true,
      lapsUsed: 19,
      allocatedToDriverId: d1Id,
      allocatedToCarIndex: 1,
    },
    {
      id: 'tyre_d1_SOFT_1',
      compound: 'SOFT',
      setNumber: 1,
      lifePct: 100,
      wearPct: 0,
      condition: 'NOVO',
      isAvailable: true,
      lapsUsed: 0,
      allocatedToDriverId: d1Id,
      allocatedToCarIndex: 1,
    },
  ]

  const defaultD2Tyres: PhysicalTyreSet[] = opts?.d2Tyres || [
    {
      id: 'tyre_d2_MEDIUM_1',
      compound: 'MEDIUM',
      setNumber: 1,
      lifePct: 67,
      wearPct: 33,
      condition: 'POUCO_USO',
      isAvailable: true,
      lapsUsed: 19,
      allocatedToDriverId: d2Id,
      allocatedToCarIndex: 2,
    },
  ]

  return {
    version: 2,
    careerId: 'career_sync_test',
    eventId: 'event_sync_test',
    circuitId: 'shanghai',
    seed: 'TYRE_SYNC_SEED',
    totalLaps: 19,
    currentSimulatedLap: 19,
    isFinished: true,
    isOfficialized: false,
    pitStopHistory: [],
    drivers: [driver1, driver2],
    commands: [],
    radioMessages: [],
    pendingDecisions: [],
    playerTyreInventory: {
      [d1Id]: defaultD1Tyres,
      [d2Id]: defaultD2Tyres,
    },
    fastestLap: {
      driverId: d1Id,
      driverName: 'Piloto Um',
      teamName: 'Apex GP',
      lap: 12,
      timeS: 82.0,
    },
  }
}

export async function executeTyreSyncTestSuite(): Promise<TyreSyncTestSuiteReport> {
  const logs: string[] = [
    '🏁 INICIANDO BATERIA DETERMINÍSTICA: TYRE-SYNC-01 (TSYNC-01 a TSYNC-04)',
    'Objetivo: Validar propagação do desgaste físico de pneus da Sprint para a Classificação (Q1) via completeSprintRace.',
  ]

  const scenarios: TyreSyncScenarioResult[] = []

  // =========================================================================
  // TSYNC-01: Desgaste preservado: Medium #1 inicia Sprint a 100%, termina a 41%;
  //           após completeSprintRace, weekendProgress.tyreInventory tem 41%.
  // =========================================================================
  try {
    const event = createMockEvent('event_tsync_01')
    const career = createMockCareer('career_tsync_01')
    const sprintResultData = createMockSprintResult('driver_0001', 'driver_0002')

    // Estado inicial de weekendState: Medium #1 a 100%
    const existingState = weekendStateService.getWeekendState(event, career)
    const canonicalD1 = findCanonicalDriver('driver_0001')?.id || 'driver_0001'

    existingState.tyreInventory[canonicalD1] = [
      {
        id: 'tyre_phys_d1_m1',
        compound: 'MEDIUM',
        setNumber: 1,
        lifePct: 100,
        wearPct: 0,
        condition: 'NOVO',
        isAvailable: true,
        lapsUsed: 0,
        allocatedToDriverId: canonicalD1,
        allocatedToCarIndex: 1,
      },
    ]

    // Estado interativo da Sprint: piloto terminou com o jogo a 41% de vida (59% desgaste, 19 voltas)
    const finalInteractiveState = createMockInteractiveState({
      d1Tyres: [
        {
          id: 'tyre_phys_d1_m1',
          compound: 'MEDIUM',
          setNumber: 1,
          lifePct: 41,
          wearPct: 59,
          condition: 'USADO',
          isAvailable: true,
          lapsUsed: 19,
          allocatedToDriverId: canonicalD1,
          allocatedToCarIndex: 1,
        },
      ],
    })

    const updatedState = await weekendStateService.completeSprintRace(
      event,
      career,
      sprintResultData,
      existingState,
      finalInteractiveState,
    )

    const savedInventory = updatedState.tyreInventory[canonicalD1]
    const mediumSet = savedInventory?.find((s) => s.id === 'tyre_phys_d1_m1')

    const passed =
      Boolean(mediumSet) &&
      mediumSet?.lifePct === 41 &&
      mediumSet?.wearPct === 59 &&
      mediumSet?.lapsUsed === 19 &&
      mediumSet?.condition === 'USADO'

    scenarios.push({
      scenarioId: 'TSYNC-01',
      scenarioName: 'Desgaste da Sprint preservado integralmente para a Classificação (Q1)',
      passed,
      details: passed
        ? `PASS: Medium #1 finalizou a Sprint a 41% e weekendProgress.tyreInventory preserva exatamente 41% (59% desgaste, 19 voltas).`
        : `FAIL: Divergência no desgaste preservado: lifePct=${mediumSet?.lifePct}, wearPct=${mediumSet?.wearPct}`,
      metrics: {
        lifePct: mediumSet?.lifePct,
        wearPct: mediumSet?.wearPct,
        lapsUsed: mediumSet?.lapsUsed,
        condition: mediumSet?.condition,
      },
    })
  } catch (err) {
    scenarios.push({
      scenarioId: 'TSYNC-01',
      scenarioName: 'Desgaste da Sprint preservado integralmente para a Classificação (Q1)',
      passed: false,
      details: `FAIL com exceção: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // =========================================================================
  // TSYNC-02: Dois carros: C1 Soft #2 = 52% e C2 Medium #1 = 67% chegam à Classificação
  //           corretamente associados aos carros certos (chaves canônicas).
  // =========================================================================
  try {
    const event = createMockEvent('event_tsync_02')
    const career = createMockCareer('career_tsync_02')
    const sprintResultData = createMockSprintResult('driver_0001', 'driver_0002')
    const existingState = weekendStateService.getWeekendState(event, career)

    const canonicalD1 = findCanonicalDriver('driver_0001')?.id || 'driver_0001'
    const canonicalD2 = findCanonicalDriver('driver_0002')?.id || 'driver_0002'

    const d1Tyres: PhysicalTyreSet[] = [
      {
        id: 'tyre_c1_soft_2',
        compound: 'SOFT',
        setNumber: 2,
        lifePct: 52,
        wearPct: 48,
        condition: 'USADO',
        isAvailable: true,
        lapsUsed: 14,
        allocatedToDriverId: canonicalD1,
        allocatedToCarIndex: 1,
      },
    ]

    const d2Tyres: PhysicalTyreSet[] = [
      {
        id: 'tyre_c2_medium_1',
        compound: 'MEDIUM',
        setNumber: 1,
        lifePct: 67,
        wearPct: 33,
        condition: 'POUCO_USO',
        isAvailable: true,
        lapsUsed: 19,
        allocatedToDriverId: canonicalD2,
        allocatedToCarIndex: 2,
      },
    ]

    const finalInteractiveState = createMockInteractiveState({ d1Tyres, d2Tyres })

    const updatedState = await weekendStateService.completeSprintRace(
      event,
      career,
      sprintResultData,
      existingState,
      finalInteractiveState,
    )

    const inv1 = updatedState.tyreInventory[canonicalD1]
    const inv2 = updatedState.tyreInventory[canonicalD2]

    const c1Set = inv1?.find((s) => s.id === 'tyre_c1_soft_2')
    const c2Set = inv2?.find((s) => s.id === 'tyre_c2_medium_1')

    const passed =
      Boolean(c1Set) &&
      Boolean(c2Set) &&
      c1Set?.lifePct === 52 &&
      c1Set?.allocatedToCarIndex === 1 &&
      c2Set?.lifePct === 67 &&
      c2Set?.allocatedToCarIndex === 2

    scenarios.push({
      scenarioId: 'TSYNC-02',
      scenarioName: 'Dois carros associados individualmente às chaves canônicas corretas',
      passed,
      details: passed
        ? `PASS: C1 Soft #2 = 52% e C2 Medium #1 = 67% sincronizados sem contaminação cruzada sob as chaves canônicas ${canonicalD1} e ${canonicalD2}.`
        : `FAIL: Divergência nos dois carros: c1=${c1Set?.lifePct}%, c2=${c2Set?.lifePct}%`,
      metrics: {
        canonicalD1,
        canonicalD2,
        c1LifePct: c1Set?.lifePct,
        c2LifePct: c2Set?.lifePct,
      },
    })
  } catch (err) {
    scenarios.push({
      scenarioId: 'TSYNC-02',
      scenarioName: 'Dois carros associados individualmente às chaves canônicas corretas',
      passed: false,
      details: `FAIL com exceção: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // =========================================================================
  // TSYNC-03: Idempotência: chamar completeSprintRace 10x; após a 1ª, condição/voltas/
  //           histórico/quantidade de jogos inalterados.
  // =========================================================================
  try {
    const event = createMockEvent('event_tsync_03')
    const career = createMockCareer('career_tsync_03')
    const sprintResultData = createMockSprintResult('driver_0001', 'driver_0002')
    let state = weekendStateService.getWeekendState(event, career)

    const canonicalD1 = findCanonicalDriver('driver_0001')?.id || 'driver_0001'
    const finalInteractiveState = createMockInteractiveState({
      d1Tyres: [
        {
          id: 'tyre_idempotent_1',
          compound: 'HARD',
          setNumber: 1,
          lifePct: 73,
          wearPct: 27,
          condition: 'POUCO_USO',
          isAvailable: true,
          lapsUsed: 19,
          allocatedToDriverId: canonicalD1,
          allocatedToCarIndex: 1,
        },
      ],
    })

    // 1ª execução
    state = await weekendStateService.completeSprintRace(
      event,
      career,
      sprintResultData,
      state,
      finalInteractiveState,
    )

    const baselineJson = JSON.stringify(state.tyreInventory)

    // Chamar mais 9 vezes
    let allMatches = true
    for (let i = 2; i <= 10; i++) {
      state = await weekendStateService.completeSprintRace(
        event,
        career,
        sprintResultData,
        state,
        finalInteractiveState,
      )
      const currentJson = JSON.stringify(state.tyreInventory)
      if (currentJson !== baselineJson) {
        allMatches = false
        break
      }
    }

    const passed = allMatches

    scenarios.push({
      scenarioId: 'TSYNC-03',
      scenarioName: 'Idempotência estrita: 10 execuções produzem estado idêntico',
      passed,
      details: passed
        ? 'PASS: 10 chamadas consecutivas a completeSprintRace produziram exatamente a mesma representação JSON do tyreInventory (mesma vida, voltas, quantidade e atributos).'
        : 'FAIL: O inventário sofreu alteração ou desgaste adicional durante execuções repetidas.',
      metrics: {
        totalCalls: 10,
        idempotent: passed,
      },
    })
  } catch (err) {
    scenarios.push({
      scenarioId: 'TSYNC-03',
      scenarioName: 'Idempotência estrita: 10 execuções produzem estado idêntico',
      passed: false,
      details: `FAIL com exceção: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // =========================================================================
  // TSYNC-04: Identidade física: o mesmo tyreSetId usado na Sprint aparece na etapa seguinte;
  //           nenhum clone/ID novo criado.
  // =========================================================================
  try {
    const event = createMockEvent('event_tsync_04')
    const career = createMockCareer('career_tsync_04')
    const sprintResultData = createMockSprintResult('driver_0001', 'driver_0002')
    const existingState = weekendStateService.getWeekendState(event, career)

    const canonicalD1 = findCanonicalDriver('driver_0001')?.id || 'driver_0001'
    const originalTyreSetId = 'tyre_PHYSICAL_UNIQUE_UUID_999'

    const d1Tyres: PhysicalTyreSet[] = [
      {
        id: originalTyreSetId,
        compound: 'SOFT',
        setNumber: 1,
        lifePct: 41,
        wearPct: 59,
        condition: 'USADO',
        isAvailable: true,
        lapsUsed: 19,
        allocatedToDriverId: canonicalD1,
        allocatedToCarIndex: 1,
      },
    ]

    const finalInteractiveState = createMockInteractiveState({ d1Tyres })

    const updatedState = await weekendStateService.completeSprintRace(
      event,
      career,
      sprintResultData,
      existingState,
      finalInteractiveState,
    )

    const savedInventory = updatedState.tyreInventory[canonicalD1] || []
    const matchingSet = savedInventory.find((s) => s.id === originalTyreSetId)

    // Não deve haver conjuntos clonados ou IDs anômalos gerados
    const noClones = savedInventory.filter((s) => s.id === originalTyreSetId).length === 1
    const passed = Boolean(matchingSet) && noClones && savedInventory.length === 1

    scenarios.push({
      scenarioId: 'TSYNC-04',
      scenarioName: 'Identidade física preservada (mesmo tyreSetId, sem clones)',
      passed,
      details: passed
        ? `PASS: Conjunto físico com ID ${originalTyreSetId} persiste com identidade única e íntegra (sem duplicações ou regeneração de ID).`
        : `FAIL: Conjunto físico não localizado ou clonado: totalEncontrado=${savedInventory.length}`,
      metrics: {
        originalTyreSetId,
        foundId: matchingSet?.id,
        totalSetsForDriver: savedInventory.length,
      },
    })
  } catch (err) {
    scenarios.push({
      scenarioId: 'TSYNC-04',
      scenarioName: 'Identidade física preservada (mesmo tyreSetId, sem clones)',
      passed: false,
      details: `FAIL com exceção: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  const checksPassed = scenarios.filter((s) => s.passed).length
  const totalChecks = scenarios.length
  const passed = checksPassed === totalChecks

  return {
    suiteName: 'TYRE-SYNC-01: Sincronização de Pneus Sprint -> Classificação (Q1)',
    version: '0.0.245',
    timestamp: new Date().toISOString(),
    passed,
    checksPassed,
    totalChecks,
    scenarios,
    logs,
  }
}
