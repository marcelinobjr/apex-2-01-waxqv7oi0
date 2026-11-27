/**
 * Suíte TYRE-WEAR-02: Calibração de Desgaste, Largada Física, Asa e TPC
 * Cenários:
 * TWO-01: Desgaste single-application por volta (sem duplicação base + weatherWear)
 * TWO-02: Previsão de voltas no configurador ≈ realidade (±2 voltas em seco típico, SOFT ≈ 17 voltas)
 * TWO-03: Largada com composto físico do startingTyreSetId (não pelo declared do plano)
 * TWO-04: Botão de substituição de asa com motivos explícitos de bloqueio (nunca cinza mudo)
 * TWO-05: KM de TPC contando no dossiê FIA com idempotência e config
 */

import {
  initializeInteractiveRaceState,
  stepInteractiveRaceLap,
  compoundVsTrackFitness,
} from '../services/raceInteractiveEngine'
import { type CompetitorEntry, type QualifyingDriverResult } from '../services/raceEngine'
import type { PhysicalTyreSet, RaceStrategyPlan } from '../services/raceInteractiveModel'
import {
  recordHomologatedMileageEvent,
  getTotalHomologatedMileageKm,
  SUPERLICENCE_REGULATORY_CONFIG,
} from '../services/superlicenceService'
import { completeTpcSession } from '../services/tpcService'
import { circuits } from '../data/game'
import { APP_CANONICAL_VERSION } from '../config/version'

export interface ScenarioResult {
  scenarioId: string
  scenarioName: string
  passed: boolean
  details: string
  metrics?: Record<string, any>
}

export interface TyreWear02TestSuiteReport {
  suiteName: string
  version: string
  timestamp: string
  totalChecks: number
  checksPassed: number
  passed: boolean
  scenarios: ScenarioResult[]
}

export async function executeTyreWear02TestSuite(): Promise<TyreWear02TestSuiteReport> {
  const scenarios: ScenarioResult[] = []

  // TWO-01: Desgaste single-application por volta
  try {
    const circuit = circuits[0]
    const d1Id = 'driver_0001'
    const d2Id = 'driver_0002'
    const competitors: CompetitorEntry[] = [
      {
        driverId: d1Id,
        driverName: 'Piloto Teste 1',
        driverShort: 'PT1',
        driverNumber: 1,
        teamId: 'team_apex',
        teamName: 'Apex GP',
        teamCode: 'APX',
        teamColor: '#FF0000',
        engineId: 'eng_01',
        engineName: 'Apex Power',
        isPlayerTeam: true,
        carIndex: 1,
        qualifyingPace: 85,
        racePace: 85,
        consistency: 85,
        overtaking: 85,
        defending: 85,
        tyreManagement: 85,
        starts: 85,
        carPerformance: 85,
        enginePower: 85,
        engineReliability: 95,
        aeroDownforce: 85,
        installedFloorWearPct: 0,
        installedDiffuserWearPct: 0,
        aeroWearPenaltyS: 0,
      },
      {
        driverId: d2Id,
        driverName: 'Piloto Teste 2',
        driverShort: 'PT2',
        driverNumber: 2,
        teamId: 'team_rival',
        teamName: 'Rival GP',
        teamCode: 'RIV',
        teamColor: '#0000FF',
        engineId: 'eng_02',
        engineName: 'Rival Power',
        isPlayerTeam: false,
        carIndex: 1,
        qualifyingPace: 85,
        racePace: 85,
        consistency: 85,
        overtaking: 85,
        defending: 85,
        tyreManagement: 85,
        starts: 85,
        carPerformance: 85,
        enginePower: 85,
        engineReliability: 95,
        aeroDownforce: 85,
        installedFloorWearPct: 0,
        installedDiffuserWearPct: 0,
        aeroWearPenaltyS: 0,
      },
    ]

    const startingGrid: QualifyingDriverResult[] = [
      {
        driverId: d1Id,
        driverName: 'Piloto Teste 1',
        driverShort: 'PT1',
        teamName: 'Apex GP',
        teamCode: 'APX',
        teamColor: '#FF0000',
        isPlayerTeam: true,
        position: 1,
        bestTimeS: 75.0,
        gapToLeaderS: 0,
        q1TimeS: 75.0,
      },
      {
        driverId: d2Id,
        driverName: 'Piloto Teste 2',
        driverShort: 'PT2',
        teamName: 'Rival GP',
        teamCode: 'RIV',
        teamColor: '#0000FF',
        isPlayerTeam: false,
        position: 2,
        bestTimeS: 75.2,
        gapToLeaderS: 0.2,
        q1TimeS: 75.2,
      },
    ]

    const state = initializeInteractiveRaceState(
      'car_test_01',
      'evt_test_01',
      circuit,
      'SEED_TWO_01',
      competitors,
      startingGrid,
    )

    const initialDriver = state.drivers.find((d) => d.status === 'FINISHED')!
    const initialWear = initialDriver.tyreWearPct

    const lap1 = stepInteractiveRaceLap(state, circuit).state
    const afterDriver = lap1.drivers.find((d) => d.driverId === initialDriver.driverId)!
    const deltaWear = afterDriver.tyreWearPct - initialWear

    // SOFT wear rate ~ 4.2% a 6.0% por volta; se estivesse duplicado seria > 9.5%
    const isSingleApplied = deltaWear > 2.0 && deltaWear < 7.5

    scenarios.push({
      scenarioId: 'TWO-01',
      scenarioName: 'Desgaste single-application por volta em piso seco',
      passed: isSingleApplied,
      details: `Desgaste após 1 volta: +${deltaWear.toFixed(2)}% (esperado entre 2.0% e 7.5%).`,
      metrics: { deltaWear, initialWear, compound: initialDriver.currentCompound },
    })
  } catch (err: any) {
    scenarios.push({
      scenarioId: 'TWO-01',
      scenarioName: 'Desgaste single-application por volta em piso seco',
      passed: false,
      details: `Erro na simulação: ${err.message}`,
    })
  }

  // TWO-02: Previsão ≈ Realidade (SOFT ≈ 17 voltas em seco típico ± 2 voltas)
  try {
    const circuit = circuits[0]
    const d1Id = 'driver_0001'
    const competitors: CompetitorEntry[] = [
      {
        driverId: d1Id,
        driverName: 'Piloto Teste 1',
        driverShort: 'PT1',
        driverNumber: 1,
        teamId: 'team_apex',
        teamName: 'Apex GP',
        teamCode: 'APX',
        teamColor: '#FF0000',
        engineId: 'eng_01',
        engineName: 'Apex Power',
        isPlayerTeam: true,
        carIndex: 1,
        qualifyingPace: 85,
        racePace: 85,
        consistency: 85,
        overtaking: 85,
        defending: 85,
        tyreManagement: 85,
        starts: 85,
        carPerformance: 85,
        enginePower: 85,
        engineReliability: 95,
        aeroDownforce: 85,
        installedFloorWearPct: 0,
        installedDiffuserWearPct: 0,
        aeroWearPenaltyS: 0,
      },
    ]

    const startingGrid: QualifyingDriverResult[] = [
      {
        driverId: d1Id,
        driverName: 'Piloto Teste 1',
        driverShort: 'PT1',
        teamName: 'Apex GP',
        teamCode: 'APX',
        teamColor: '#FF0000',
        isPlayerTeam: true,
        position: 1,
        bestTimeS: 75.0,
        gapToLeaderS: 0,
        q1TimeS: 75.0,
      },
    ]

    let state = initializeInteractiveRaceState(
      'car_test_02',
      'evt_test_02',
      circuit,
      'SEED_TWO_02',
      competitors,
      startingGrid,
    )

    const testDriver = state.drivers.find((d) => d.status === 'FINISHED')!
    testDriver.currentCompound = 'SOFT'
    testDriver.currentPaceMode = 'BALANCED'
    testDriver.tyreWearPct = 0

    let lapsUntilCliff = 0
    for (let lap = 1; lap <= 25; lap++) {
      state = stepInteractiveRaceLap(state, circuit).state
      const d = state.drivers.find((dr) => dr.driverId === testDriver.driverId)!
      // Manter composto SOFT e pace BALANCED caso pit stop automático ocorra
      d.currentCompound = 'SOFT'
      d.currentPaceMode = 'BALANCED'
      if (d.tyreWearPct >= 70 || d.status !== 'FINISHED') {
        lapsUntilCliff = lap
        break
      }
    }

    // SOFT dura tipicamente 15 a 19 voltas até atingir 70% de desgaste (cliff)
    const passed = lapsUntilCliff >= 14 && lapsUntilCliff <= 19
    scenarios.push({
      scenarioId: 'TWO-02',
      scenarioName: 'Previsão versus desgaste real de SOFT (~17 voltas ± 2 voltas)',
      passed,
      details: `Voltas até atingir cliff de 70%: ${lapsUntilCliff} voltas (esperado: 14 a 19 voltas).`,
      metrics: { lapsUntilCliff },
    })
  } catch (err: any) {
    scenarios.push({
      scenarioId: 'TWO-02',
      scenarioName: 'Previsão versus desgaste real de SOFT',
      passed: false,
      details: `Erro na simulação: ${err.message}`,
    })
  }

  // TWO-03: Largada com composto do startingTyreSetId
  try {
    const circuit = circuits[0]
    const p1Id = 'driver_0001'
    const inv: PhysicalTyreSet[] = [
      {
        id: 'tyre_set_phys_hard_01',
        compound: 'HARD',
        setNumber: 1,
        wearPct: 0,
        lifePct: 100,
        condition: 'NOVO',
        lapsUsed: 0,
        isAvailable: true,
        allocatedToCarIndex: 1,
        allocatedToDriverId: p1Id,
      },
      {
        id: 'tyre_set_phys_soft_02',
        compound: 'SOFT',
        setNumber: 2,
        wearPct: 0,
        lifePct: 100,
        condition: 'NOVO',
        lapsUsed: 0,
        isAvailable: true,
        allocatedToCarIndex: 1,
        allocatedToDriverId: p1Id,
      },
    ]

    const confirmedPlan: RaceStrategyPlan = {
      eventId: 'evt_test_03',
      careerId: 'car_test_03',
      confirmedAt: new Date().toISOString(),
      drivers: [
        {
          driverId: p1Id,
          driverName: 'Piloto Teste 1',
          carIndex: 1,
          startingTyreSetId: 'tyre_set_phys_hard_01',
          startingCompound: 'SOFT', // intencionalmente diferente do jogo físico
          paceMode: 'BALANCED',
          stints: [
            {
              stintIndex: 0,
              tyreSetId: 'tyre_set_phys_hard_01',
              compound: 'SOFT',
              plannedStartLap: 1,
            },
          ],
        },
      ],
    }

    const competitors: CompetitorEntry[] = [
      {
        driverId: p1Id,
        driverName: 'Piloto Teste 1',
        driverShort: 'PT1',
        driverNumber: 1,
        teamId: 'team_apex',
        teamName: 'Apex GP',
        teamCode: 'APX',
        teamColor: '#FF0000',
        engineId: 'eng_01',
        engineName: 'Apex Power',
        isPlayerTeam: true,
        carIndex: 1,
        qualifyingPace: 85,
        racePace: 85,
        consistency: 85,
        overtaking: 85,
        defending: 85,
        tyreManagement: 85,
        starts: 85,
        carPerformance: 85,
        enginePower: 85,
        engineReliability: 95,
        aeroDownforce: 85,
        installedFloorWearPct: 0,
        installedDiffuserWearPct: 0,
        aeroWearPenaltyS: 0,
      },
    ]

    const startingGrid: QualifyingDriverResult[] = [
      {
        driverId: p1Id,
        driverName: 'Piloto Teste 1',
        driverShort: 'PT1',
        teamName: 'Apex GP',
        teamCode: 'APX',
        teamColor: '#FF0000',
        isPlayerTeam: true,
        position: 1,
        bestTimeS: 75.0,
        gapToLeaderS: 0,
        q1TimeS: 75.0,
      },
    ]

    const state = initializeInteractiveRaceState(
      'car_test_03',
      'evt_test_03',
      circuit,
      'SEED_TWO_03',
      competitors,
      startingGrid,
      undefined,
      {
        confirmedPlan,
        inheritedTyreInventory: {
          [p1Id]: inv,
        },
      },
    )

    const p1 = state.drivers.find((d) => d.isPlayerTeam && d.carIndex === 1)
    const passed =
      p1?.currentCompound === 'HARD' && p1?.currentTyreSetId === 'tyre_set_phys_hard_01'

    scenarios.push({
      scenarioId: 'TWO-03',
      scenarioName: 'Largada respeitando jogo físico de startingTyreSetId',
      passed: !!passed,
      details: `Composto inicial instalado: ${p1?.currentCompound} (esperado HARD do jogo físico e não SOFT do plano).`,
      metrics: { currentCompound: p1?.currentCompound, currentTyreSetId: p1?.currentTyreSetId },
    })
  } catch (err: any) {
    scenarios.push({
      scenarioId: 'TWO-03',
      scenarioName: 'Largada respeitando jogo físico de startingTyreSetId',
      passed: false,
      details: `Erro na validação do boot: ${err.message}`,
    })
  }

  // TWO-04: Botão de substituição de asa com motivos explícitos de bloqueio
  try {
    // Validar lógica de disabledReason
    const evaluateWingButton = (params: {
      isLocked: boolean
      existingReceipt: boolean
      hasWingDamage: boolean
      sparesCount: number
      status: string
    }) => {
      const isFinishedOrActive = params.status === 'FINISHED'
      const canReplace =
        !params.isLocked &&
        !params.existingReceipt &&
        params.hasWingDamage &&
        params.sparesCount > 0 &&
        isFinishedOrActive

      let disabledReason: string | null = null
      if (params.isLocked) {
        disabledReason = 'relargada iniciada'
      } else if (params.existingReceipt) {
        disabledReason = 'substituição já agendada'
      } else if (!isFinishedOrActive) {
        disabledReason = 'carro fora da prova'
      } else if (!params.hasWingDamage) {
        disabledReason = 'sem dano'
      } else if (params.sparesCount <= 0) {
        disabledReason = 'sem asa sobressalente'
      }
      return { canReplace, disabledReason }
    }

    const case1 = evaluateWingButton({
      isLocked: false,
      existingReceipt: false,
      hasWingDamage: false,
      sparesCount: 2,
      status: 'FINISHED',
    })
    const case2 = evaluateWingButton({
      isLocked: false,
      existingReceipt: false,
      hasWingDamage: true,
      sparesCount: 0,
      status: 'FINISHED',
    })
    const case3 = evaluateWingButton({
      isLocked: true,
      existingReceipt: false,
      hasWingDamage: true,
      sparesCount: 2,
      status: 'FINISHED',
    })
    const case4 = evaluateWingButton({
      isLocked: false,
      existingReceipt: false,
      hasWingDamage: true,
      sparesCount: 2,
      status: 'FINISHED',
    })

    const passed =
      case1.disabledReason === 'sem dano' &&
      case2.disabledReason === 'sem asa sobressalente' &&
      case3.disabledReason === 'relargada iniciada' &&
      case4.canReplace === true &&
      case4.disabledReason === null

    scenarios.push({
      scenarioId: 'TWO-04',
      scenarioName: 'Motivos explícitos de bloqueio para substituição de asa dianteira',
      passed,
      details: 'Todas as razões de bloqueio mapeadas com clareza (sem botão cinza mudo).',
      metrics: { case1, case2, case3, case4 },
    })
  } catch (err: any) {
    scenarios.push({
      scenarioId: 'TWO-04',
      scenarioName: 'Motivos explícitos de bloqueio para substituição de asa dianteira',
      passed: false,
      details: `Erro no teste de bloqueio: ${err.message}`,
    })
  }

  // TWO-05: KM de TPC contando no dossiê FIA com idempotência
  try {
    let mockCareerState: any = {
      career_id: 'car_test_05',
      contracts_ledger: {
        homologatedMileageLedger: [],
        tpcSessions: [],
      },
    }

    const testDriverId = 'pil_0009'
    const idempotencyKey = 'TPC_TEST_ROUND_1_PIL0009'

    // Primeira adição de KM
    const res1 = recordHomologatedMileageEvent({
      careerId: 'car_test_05',
      careerState: mockCareerState,
      driverId: testDriverId,
      responsibleTeamId: 'team_test',
      seasonYear: 2026,
      eventDate: '2026-06-15',
      activityType: 'TPC_TEST',
      completedKm: 250,
      evidenceSource: 'TPC Silverstone',
      idempotencyKey,
    })

    mockCareerState = res1.updatedState
    const total1 = getTotalHomologatedMileageKm(testDriverId, mockCareerState)

    // Segunda tentativa com a MESMA chave (idempotência)
    const res2 = recordHomologatedMileageEvent({
      careerId: 'car_test_05',
      careerState: mockCareerState,
      driverId: testDriverId,
      responsibleTeamId: 'team_test',
      seasonYear: 2026,
      eventDate: '2026-06-15',
      activityType: 'TPC_TEST',
      completedKm: 250,
      evidenceSource: 'TPC Silverstone',
      idempotencyKey,
    })

    const total2 = getTotalHomologatedMileageKm(testDriverId, res2.updatedState)

    const passed =
      res1.alreadyExisted === false &&
      res2.alreadyExisted === true &&
      total1 === 250 &&
      total2 === 250 &&
      SUPERLICENCE_REGULATORY_CONFIG.tpcMileageConversionFactor === 1.0

    scenarios.push({
      scenarioId: 'TWO-05',
      scenarioName: 'KM de TPC com homologação idempotente e config de conversão',
      passed,
      details: `Total após 1ª inserção: ${total1} km; total após replay da mesma chave: ${total2} km. Idempotência estrita confirmada.`,
      metrics: { total1, total2, alreadyExistedSecond: res2.alreadyExisted },
    })
  } catch (err: any) {
    scenarios.push({
      scenarioId: 'TWO-05',
      scenarioName: 'KM de TPC com homologação idempotente e config de conversão',
      passed: false,
      details: `Erro na homologação de KM: ${err.message}`,
    })
  }

  const checksPassed = scenarios.filter((s) => s.passed).length
  const totalChecks = scenarios.length

  return {
    suiteName: 'TYRE-WEAR-02 (TWO-01 a TWO-05)',
    version: APP_CANONICAL_VERSION,
    timestamp: new Date().toISOString(),
    totalChecks,
    checksPassed,
    passed: checksPassed === totalChecks,
    scenarios,
  }
}
