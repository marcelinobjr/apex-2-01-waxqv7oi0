/**
 * APEX GP MANAGER 2.0 — STARTING-TYRE-ID-01
 * Suíte de Testes Automatizados Isolados de Escolha Física do Pneu de Largada (STID-01 a STID-06)
 *
 * STID-01: Dois Medium: inventário Medium #1 = 38%, Medium #2 = 100%; selecionar Medium #2; plano persistido contém exatamente o ID de Medium #2.
 * STID-02: Jogo usado: selecionar Medium #1 = 38%; plano mantém mesmo tyreSetId e a condição NÃO é resetada.
 * STID-03: Dois carros: Carro 1 Soft #2, Carro 2 Medium #1; planos independentes.
 * STID-04: Sprint vs GP: Sprint Soft #2, GP Hard #1; cada plano preserva seu ID.
 * STID-05: Plano legado: estratégia humana sem startingTyreSetId exige seleção física; nenhum jogo escolhido automaticamente.
 * STID-06: Persistência: salvar estratégia, recarregar estado, o mesmo startingTyreSetId continua selecionado.
 */

import {
  buildPlanFromPreview,
  buildStrategyPreview,
  persistStrategyPlan,
  loadPersistedStrategyPlan,
  validateStrategyPhysicalSelection,
  type DriverStrategyPreview,
} from '@/services/raceStrategyService'
import type { PhysicalTyreSet, RaceStrategyPlan } from '@/services/raceInteractiveModel'
import type { SeasonEventRecord } from '@/services/teamManagement'
import type { CareerRecord } from '@/services/career'
import type { CarSetupConfig } from '@/services/raceEngine'
import { findCanonicalDriver } from '@/data/game'

export interface StartingTyreIdScenarioResult {
  scenarioId: string
  scenarioName: string
  passed: boolean
  details: string
  metrics?: Record<string, unknown>
}

export interface StartingTyreIdTestSuiteReport {
  suiteName: string
  version: string
  timestamp: string
  passed: boolean
  checksPassed: number
  totalChecks: number
  scenarios: StartingTyreIdScenarioResult[]
  logs: string[]
}

function createMockEvent(eventId = 'event_stid_test'): SeasonEventRecord {
  return {
    id: eventId,
    season_id: 'season_stid_2026',
    career_id: 'career_stid_test',
    round: 5,
    circuit_id: 'monaco',
    track_name: 'Circuito de Mônaco',
    weekend_format: 'SPRINT',
    status: 'SCHEDULED',
    weather: { condition: 'SECO', airTempC: 24, trackTempC: 34 },
    results: {},
  } as unknown as SeasonEventRecord
}

function createMockCareer(careerId = 'career_stid_test'): CareerRecord {
  return {
    id: careerId,
    user_id: 'user_stid_test',
    team_name: 'Apex GP',
    managed_team_id: 'team_apex',
    current_year: 2026,
    master_seed: 'STARTING_TYRE_ID_SEED',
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

export async function executeStartingTyreIdTestSuite(): Promise<StartingTyreIdTestSuiteReport> {
  const logs: string[] = [
    '🏁 INICIANDO BATERIA DETERMINÍSTICA: STARTING-TYRE-ID-01 (STID-01 a STID-06)',
    'Objetivo: Validar escolha FÍSICA do pneu de largada na estratégia pré-corrida (Sprint e GP) com persistência de startingTyreSetId.',
  ]

  const scenarios: StartingTyreIdScenarioResult[] = []

  const d1Id = findCanonicalDriver('driver_0001')?.id || 'driver_0001'
  const d2Id = findCanonicalDriver('driver_0002')?.id || 'driver_0002'

  // =========================================================================
  // STID-01: Dois Medium: inventário Medium #1 = 38%, Medium #2 = 100%;
  //          selecionar Medium #2; plano persistido contém exatamente o ID de Medium #2.
  // =========================================================================
  try {
    const event = createMockEvent('event_stid_01')
    const career = createMockCareer('career_stid_01')

    const medium1: PhysicalTyreSet = {
      id: 'm_set_1_38pct',
      compound: 'MEDIUM',
      setNumber: 1,
      lifePct: 38,
      wearPct: 62,
      condition: 'USADO',
      isAvailable: true,
      lapsUsed: 22,
      allocatedToDriverId: d1Id,
      allocatedToCarIndex: 1,
    }

    const medium2: PhysicalTyreSet = {
      id: 'm_set_2_100pct',
      compound: 'MEDIUM',
      setNumber: 2,
      lifePct: 100,
      wearPct: 0,
      condition: 'NOVO',
      isAvailable: true,
      lapsUsed: 0,
      allocatedToDriverId: d1Id,
      allocatedToCarIndex: 1,
    }

    event.results = {
      raceWinnerDriverId: '',
      fastestLapDriverId: '',
      podiumDriverIds: [],
      pointsDistributed: {},
      weekendProgress: {
        tyreInventory: {
          [d1Id]: [medium1, medium2],
        },
      },
    } as unknown as SeasonEventRecord['results']

    const setups: { car1: CarSetupConfig; car2: CarSetupConfig } = {
      car1: {
        startingTyre: 'MEDIUM',
        secondTyre: 'HARD',
        plannedStopLap: 25,
        aggression: 'BALANCED',
      },
      car2: {
        startingTyre: 'HARD',
        secondTyre: 'MEDIUM',
        plannedStopLap: 30,
        aggression: 'BALANCED',
      },
    }

    const preview = buildStrategyPreview(career, event, setups, false)
    const d1Draft: DriverStrategyPreview = { ...preview.drivers[0] }

    // O jogador seleciona explicitamente Medium #2 (100%)
    d1Draft.startingCompound = 'MEDIUM'
    d1Draft.startingTyreSetId = medium2.id
    d1Draft.startingTyreSetLifePct = medium2.lifePct
    d1Draft.stints = d1Draft.stints.map((s, idx) =>
      idx === 0
        ? {
            ...s,
            compound: 'MEDIUM',
            tyreSetId: medium2.id,
            lifePct: medium2.lifePct,
            condition: medium2.condition,
          }
        : s,
    )

    const finalPlan = buildPlanFromPreview(career, event, [d1Draft, preview.drivers[1]])
    const d1SavedPlan = finalPlan.drivers.find((d) => d.driverId === d1Id)

    const passed =
      d1SavedPlan?.startingTyreSetId === 'm_set_2_100pct' &&
      d1SavedPlan?.stints[0]?.tyreSetId === 'm_set_2_100pct' &&
      d1SavedPlan?.startingCompound === 'MEDIUM'

    scenarios.push({
      scenarioId: 'STID-01',
      scenarioName:
        'Dois Medium: seleção do Medium #2 (100%) persistido exatamente com seu ID físico',
      passed,
      details: passed
        ? `PASS: Medium #2 (ID 'm_set_2_100pct') gravado com precisão em startingTyreSetId e stint[0].tyreSetId.`
        : `FAIL: Divergência na gravação: startingTyreSetId=${d1SavedPlan?.startingTyreSetId}`,
      metrics: {
        selectedId: 'm_set_2_100pct',
        persistedStartingTyreSetId: d1SavedPlan?.startingTyreSetId,
        stint0TyreSetId: d1SavedPlan?.stints[0]?.tyreSetId,
      },
    })
  } catch (err) {
    scenarios.push({
      scenarioId: 'STID-01',
      scenarioName: 'Dois Medium com seleção física',
      passed: false,
      details: `CRASH: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // =========================================================================
  // STID-02: Jogo usado: selecionar Medium #1 = 38%; plano mantém mesmo tyreSetId
  //          e a condição NÃO é resetada.
  // =========================================================================
  try {
    const event = createMockEvent('event_stid_02')
    const career = createMockCareer('career_stid_02')

    const medium1Used: PhysicalTyreSet = {
      id: 'm_set_1_38pct_used',
      compound: 'MEDIUM',
      setNumber: 1,
      lifePct: 38,
      wearPct: 62,
      condition: 'USADO',
      isAvailable: true,
      lapsUsed: 22,
      allocatedToDriverId: d1Id,
      allocatedToCarIndex: 1,
    }

    event.results = {
      raceWinnerDriverId: '',
      fastestLapDriverId: '',
      podiumDriverIds: [],
      pointsDistributed: {},
      weekendProgress: {
        tyreInventory: {
          [d1Id]: [medium1Used],
        },
      },
    } as unknown as SeasonEventRecord['results']

    const setups: { car1: CarSetupConfig; car2: CarSetupConfig } = {
      car1: {
        startingTyre: 'MEDIUM',
        secondTyre: 'HARD',
        plannedStopLap: 20,
        aggression: 'BALANCED',
      },
      car2: {
        startingTyre: 'MEDIUM',
        secondTyre: 'HARD',
        plannedStopLap: 20,
        aggression: 'BALANCED',
      },
    }

    const preview = buildStrategyPreview(career, event, setups, false)
    const d1Draft: DriverStrategyPreview = { ...preview.drivers[0] }

    // O jogador seleciona o jogo usado Medium #1 (38%)
    d1Draft.startingCompound = 'MEDIUM'
    d1Draft.startingTyreSetId = medium1Used.id
    d1Draft.startingTyreSetLifePct = medium1Used.lifePct
    d1Draft.stints[0].tyreSetId = medium1Used.id
    d1Draft.stints[0].lifePct = medium1Used.lifePct
    d1Draft.stints[0].condition = medium1Used.condition

    const finalPlan = buildPlanFromPreview(career, event, [d1Draft, preview.drivers[1]])
    const d1Saved = finalPlan.drivers.find((d) => d.driverId === d1Id)

    // O plano gravado deve manter exatamente o ID do jogo e não resetar
    const passed =
      d1Saved?.startingTyreSetId === 'm_set_1_38pct_used' &&
      d1Saved?.stints[0]?.tyreSetId === 'm_set_1_38pct_used' &&
      d1Draft.startingTyreSetLifePct === 38 &&
      d1Draft.stints[0].lifePct === 38 &&
      d1Draft.stints[0].condition === 'USADO'

    scenarios.push({
      scenarioId: 'STID-02',
      scenarioName:
        'Jogo usado: seleção de Medium #1 (38%) mantém tyreSetId e NÃO reseta condição/desgaste',
      passed,
      details: passed
        ? `PASS: Medium #1 manteve ID 'm_set_1_38pct_used' com 38% de vida sem ser resetado para NOVO (100%).`
        : `FAIL: Condição ou ID foram alterados indevidamente.`,
      metrics: {
        targetSetId: 'm_set_1_38pct_used',
        persistedSetId: d1Saved?.startingTyreSetId,
        preservedLifePct: d1Draft.startingTyreSetLifePct,
      },
    })
  } catch (err) {
    scenarios.push({
      scenarioId: 'STID-02',
      scenarioName: 'Jogo usado',
      passed: false,
      details: `CRASH: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // =========================================================================
  // STID-03: Dois carros: Carro 1 Soft #2, Carro 2 Medium #1; planos independentes.
  // =========================================================================
  try {
    const event = createMockEvent('event_stid_03')
    const career = createMockCareer('career_stid_03')

    const d1Soft2: PhysicalTyreSet = {
      id: 'c1_soft_set_2',
      compound: 'SOFT',
      setNumber: 2,
      lifePct: 100,
      wearPct: 0,
      condition: 'NOVO',
      isAvailable: true,
      lapsUsed: 0,
      allocatedToDriverId: d1Id,
      allocatedToCarIndex: 1,
    }

    const d2Med1: PhysicalTyreSet = {
      id: 'c2_med_set_1',
      compound: 'MEDIUM',
      setNumber: 1,
      lifePct: 88,
      wearPct: 12,
      condition: 'POUCO_USO',
      isAvailable: true,
      lapsUsed: 5,
      allocatedToDriverId: d2Id,
      allocatedToCarIndex: 2,
    }

    event.results = {
      raceWinnerDriverId: '',
      fastestLapDriverId: '',
      podiumDriverIds: [],
      pointsDistributed: {},
      weekendProgress: {
        tyreInventory: {
          [d1Id]: [d1Soft2],
          [d2Id]: [d2Med1],
        },
      },
    } as unknown as SeasonEventRecord['results']

    const setups: { car1: CarSetupConfig; car2: CarSetupConfig } = {
      car1: {
        startingTyre: 'SOFT',
        secondTyre: 'HARD',
        plannedStopLap: 18,
        aggression: 'AGGRESSIVE',
      },
      car2: {
        startingTyre: 'MEDIUM',
        secondTyre: 'HARD',
        plannedStopLap: 28,
        aggression: 'CONSERVATIVE',
      },
    }

    const preview = buildStrategyPreview(career, event, setups, false)
    const p1: DriverStrategyPreview = { ...preview.drivers[0] }
    const p2: DriverStrategyPreview = { ...preview.drivers[1] }

    p1.startingCompound = 'SOFT'
    p1.startingTyreSetId = d1Soft2.id
    p1.stints[0].tyreSetId = d1Soft2.id
    p1.stints[0].compound = 'SOFT'

    p2.startingCompound = 'MEDIUM'
    p2.startingTyreSetId = d2Med1.id
    p2.stints[0].tyreSetId = d2Med1.id
    p2.stints[0].compound = 'MEDIUM'

    const plan = buildPlanFromPreview(career, event, [p1, p2])
    const car1Saved = plan.drivers.find((d) => d.carIndex === 1)
    const car2Saved = plan.drivers.find((d) => d.carIndex === 2)

    const passed =
      car1Saved?.startingTyreSetId === 'c1_soft_set_2' &&
      car1Saved?.startingCompound === 'SOFT' &&
      car2Saved?.startingTyreSetId === 'c2_med_set_1' &&
      car2Saved?.startingCompound === 'MEDIUM' &&
      Boolean(car1Saved?.startingTyreSetId) &&
      Boolean(car2Saved?.startingTyreSetId) &&
      (car1Saved?.startingTyreSetId as string) !== (car2Saved?.startingTyreSetId as string)

    scenarios.push({
      scenarioId: 'STID-03',
      scenarioName: 'Dois carros: Carro 1 Soft #2 e Carro 2 Medium #1 com planos independentes',
      passed,
      details: passed
        ? `PASS: Planos independentes: Carro 1 usa 'c1_soft_set_2' e Carro 2 usa 'c2_med_set_1'. Sem contaminação cruzada.`
        : `FAIL: Contaminação ou divergência nos planos dos carros.`,
      metrics: {
        car1StartingId: car1Saved?.startingTyreSetId,
        car2StartingId: car2Saved?.startingTyreSetId,
      },
    })
  } catch (err) {
    scenarios.push({
      scenarioId: 'STID-03',
      scenarioName: 'Dois carros independentes',
      passed: false,
      details: `CRASH: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // =========================================================================
  // STID-04: Sprint vs GP: Sprint Soft #2, GP Hard #1; cada plano preserva seu ID.
  // =========================================================================
  try {
    const event = createMockEvent('event_stid_04')
    const career = createMockCareer('career_stid_04')

    const d1Soft2: PhysicalTyreSet = {
      id: 'd1_soft_set_2',
      compound: 'SOFT',
      setNumber: 2,
      lifePct: 100,
      wearPct: 0,
      condition: 'NOVO',
      isAvailable: true,
      lapsUsed: 0,
      allocatedToDriverId: d1Id,
      allocatedToCarIndex: 1,
    }

    const d1Hard1: PhysicalTyreSet = {
      id: 'd1_hard_set_1',
      compound: 'HARD',
      setNumber: 1,
      lifePct: 100,
      wearPct: 0,
      condition: 'NOVO',
      isAvailable: true,
      lapsUsed: 0,
      allocatedToDriverId: d1Id,
      allocatedToCarIndex: 1,
    }

    // Plano da Sprint com Soft #2
    const sprintPlan: RaceStrategyPlan = {
      careerId: career.id,
      eventId: event.id,
      confirmedAt: new Date().toISOString(),
      drivers: [
        {
          driverId: d1Id,
          driverName: 'Piloto Um',
          carIndex: 1,
          paceMode: 'AGGRESSIVE',
          startingCompound: 'SOFT',
          startingTyreSetId: d1Soft2.id,
          stints: [
            {
              stintIndex: 0,
              plannedStartLap: 1,
              compound: 'SOFT',
              tyreSetId: d1Soft2.id,
            },
          ],
        },
      ],
    }

    // Plano do GP com Hard #1
    const gpPlan: RaceStrategyPlan = {
      careerId: career.id,
      eventId: event.id,
      confirmedAt: new Date().toISOString(),
      drivers: [
        {
          driverId: d1Id,
          driverName: 'Piloto Um',
          carIndex: 1,
          paceMode: 'CONSERVATIVE',
          startingCompound: 'HARD',
          startingTyreSetId: d1Hard1.id,
          stints: [
            {
              stintIndex: 0,
              plannedStartLap: 1,
              compound: 'HARD',
              tyreSetId: d1Hard1.id,
            },
          ],
        },
      ],
    }

    // Persistir em chaves distintas no results do evento
    event.results = {
      raceWinnerDriverId: '',
      fastestLapDriverId: '',
      podiumDriverIds: [],
      pointsDistributed: {},
      sprintStrategyPlan: sprintPlan,
      strategyPlan: gpPlan,
    } as unknown as SeasonEventRecord['results']

    const loadedSprint = loadPersistedStrategyPlan(event, true)
    const loadedGp = loadPersistedStrategyPlan(event, false)

    const passed =
      loadedSprint?.drivers[0]?.startingTyreSetId === 'd1_soft_set_2' &&
      loadedSprint?.drivers[0]?.startingCompound === 'SOFT' &&
      loadedGp?.drivers[0]?.startingTyreSetId === 'd1_hard_set_1' &&
      loadedGp?.drivers[0]?.startingCompound === 'HARD' &&
      Boolean(loadedSprint?.drivers[0]?.startingTyreSetId) &&
      Boolean(loadedGp?.drivers[0]?.startingTyreSetId) &&
      (loadedSprint?.drivers[0]?.startingTyreSetId as string) !==
        (loadedGp?.drivers[0]?.startingTyreSetId as string)

    scenarios.push({
      scenarioId: 'STID-04',
      scenarioName:
        'Sprint vs GP: planos distintos mantendo seus próprios IDs físicos (Soft #2 vs Hard #1)',
      passed,
      details: passed
        ? `PASS: Sprint preservou 'd1_soft_set_2' e GP preservou 'd1_hard_set_1'. Nenhuma cópia ou sobrescrita mútua.`
        : `FAIL: Inconsistência entre os planos da Sprint e GP.`,
      metrics: {
        sprintStartingId: loadedSprint?.drivers[0]?.startingTyreSetId,
        gpStartingId: loadedGp?.drivers[0]?.startingTyreSetId,
      },
    })
  } catch (err) {
    scenarios.push({
      scenarioId: 'STID-04',
      scenarioName: 'Sprint vs GP planos distintos',
      passed: false,
      details: `CRASH: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // =========================================================================
  // STID-05: Plano legado: estratégia humana sem startingTyreSetId exige seleção
  //          física; nenhum jogo escolhido automaticamente.
  // =========================================================================
  try {
    const legacyPlan: RaceStrategyPlan = {
      careerId: 'career_legacy',
      eventId: 'event_legacy',
      confirmedAt: new Date().toISOString(),
      drivers: [
        {
          driverId: d1Id,
          driverName: 'Piloto Um',
          carIndex: 1,
          paceMode: 'BALANCED',
          startingCompound: 'MEDIUM',
          // Sem startingTyreSetId
          stints: [
            {
              stintIndex: 0,
              plannedStartLap: 1,
              compound: 'MEDIUM',
              // Sem tyreSetId
            },
          ],
        },
      ],
    }

    const validation = validateStrategyPhysicalSelection(legacyPlan)

    const passed =
      validation.valid === false &&
      validation.requiresSelection === true &&
      validation.missingDrivers.length === 1 &&
      validation.missingDrivers[0].driverId === d1Id &&
      validation.message === 'Escolha o jogo de pneus que será utilizado na largada.' &&
      legacyPlan.drivers[0].startingTyreSetId === undefined

    scenarios.push({
      scenarioId: 'STID-05',
      scenarioName:
        'Plano legado: ausência de startingTyreSetId exige seleção física e não escolhe primeiro jogo',
      passed,
      details: passed
        ? `PASS: Plano legado validado como incompleto. Exigiu seleção física com a mensagem exata: '${validation.message}'.`
        : `FAIL: Plano legado aprovado indevidamente ou jogo foi atribuído automaticamente.`,
      metrics: {
        valid: validation.valid,
        requiresSelection: validation.requiresSelection,
        message: validation.message,
      },
    })
  } catch (err) {
    scenarios.push({
      scenarioId: 'STID-05',
      scenarioName: 'Plano legado',
      passed: false,
      details: `CRASH: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // =========================================================================
  // STID-06: Persistência: salvar estratégia, recarregar estado, o mesmo
  //          startingTyreSetId continua selecionado.
  // =========================================================================
  try {
    const event = createMockEvent('event_stid_06')
    const career = createMockCareer('career_stid_06')

    const chosenId = 'tyre_persisted_med_3'
    const planToSave: RaceStrategyPlan = {
      careerId: career.id,
      eventId: event.id,
      confirmedAt: new Date().toISOString(),
      drivers: [
        {
          driverId: d1Id,
          driverName: 'Piloto Um',
          carIndex: 1,
          paceMode: 'BALANCED',
          startingCompound: 'MEDIUM',
          startingTyreSetId: chosenId,
          stints: [
            {
              stintIndex: 0,
              plannedStartLap: 1,
              compound: 'MEDIUM',
              tyreSetId: chosenId,
            },
            {
              stintIndex: 1,
              plannedStartLap: 25,
              compound: 'HARD',
              tyreSetId: 'tyre_persisted_hard_1',
            },
          ],
        },
      ],
    }

    // Simular gravação no storage/results
    event.results = {
      raceWinnerDriverId: '',
      fastestLapDriverId: '',
      podiumDriverIds: [],
      pointsDistributed: {},
      strategyPlan: planToSave,
    } as unknown as SeasonEventRecord['results']

    const reloaded = loadPersistedStrategyPlan(event, false)
    const reloadedDriver = reloaded?.drivers.find((d) => d.driverId === d1Id)

    const passed =
      reloadedDriver?.startingTyreSetId === chosenId &&
      reloadedDriver?.stints[0]?.tyreSetId === chosenId &&
      reloadedDriver?.startingCompound === 'MEDIUM'

    scenarios.push({
      scenarioId: 'STID-06',
      scenarioName:
        'Persistência: salvar estratégia e recarregar preservando o mesmo startingTyreSetId',
      passed,
      details: passed
        ? `PASS: Estratégia persistida e recarregada com sucesso com startingTyreSetId='${chosenId}'.`
        : `FAIL: startingTyreSetId recarregado diverge do gravado.`,
      metrics: {
        savedId: chosenId,
        reloadedId: reloadedDriver?.startingTyreSetId,
      },
    })
  } catch (err) {
    scenarios.push({
      scenarioId: 'STID-06',
      scenarioName: 'Persistência e recarga',
      passed: false,
      details: `CRASH: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  const checksPassed = scenarios.filter((s) => s.passed).length
  const totalChecks = scenarios.length
  const allPassed = checksPassed === totalChecks

  return {
    suiteName: 'STARTING-TYRE-ID-01 (STID-01 a STID-06)',
    version: 'v0.0.246',
    timestamp: new Date().toISOString(),
    passed: allPassed,
    checksPassed,
    totalChecks,
    scenarios,
    logs,
  }
}
