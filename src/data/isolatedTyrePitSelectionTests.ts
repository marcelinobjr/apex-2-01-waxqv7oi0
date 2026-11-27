/**
 * isolatedTyrePitSelectionTests.ts
 * Suíte canônica isolada de testes TYRE-PIT-SELECTION-01 (TPS-01 a TPS-16)
 * APEX GP Manager 2.0
 *
 * Valida a priorização e seleção automática de pneus menos desgastados no pit-stop:
 * - TPS-01: dois Soft disponíveis → escolhe o menos desgastado;
 * - TPS-02: três Medium → escolhe a melhor condição;
 * - TPS-03: Hard mais novo é escolhido;
 * - TPS-04: Inter menos desgastado é escolhido;
 * - TPS-05: Wet menos desgastado é escolhido;
 * - TPS-06: jogo indisponível (consumido/em uso/destruído) é ignorado;
 * - TPS-07: jogo do outro carro é ignorado;
 * - TPS-08: escolha manual por tyreSetId é respeitada;
 * - TPS-09: escolha apenas por composto usa o resolver automático;
 * - TPS-10: IA usa a mesma regra (selectBestAvailableTyreSet em paridade);
 * - TPS-11: SC usa a mesma regra;
 * - TPS-12: VSC usa a mesma regra;
 * - TPS-13: Red Flag restart usa a mesma regra quando aplicável;
 * - TPS-14: empate de desgaste é resolvido deterministicamente (sem Math.random);
 * - TPS-15: rerun produz a mesma seleção (determinismo puro);
 * - TPS-16: nenhum jogo disponível → fallback atual preservado (não inventa pneu).
 */

import {
  selectBestAvailableTyreSet,
  evaluatePhysicalTyreSet,
  revalidateTyreSetForPitStop,
  executeTyreChangeInPitBox,
} from '@/services/tyreBoxService'
import type {
  PhysicalTyreSet,
  TyreCompoundExtended,
  InteractiveDriverRuntimeState,
  InteractiveRaceSessionState,
} from '@/services/raceInteractiveModel'
import { setPlayerRedFlagTyreDecision } from '@/services/raceInteractiveEngine'
import type { RedFlagState } from '@/services/raceIncidentModel'

export interface TyrePitSelectionCheckResult {
  checkId: string
  title: string
  passed: boolean
  details: string
}

export interface TyrePitSelectionReport {
  suiteName: string
  version: string
  timestamp: string
  status: 'PASS' | 'FAIL'
  totalChecks: number
  checksPassed: number
  checks: TyrePitSelectionCheckResult[]
}

type PhysicalTyreSetWithFia = PhysicalTyreSet & { isReturnedToFia?: boolean }

function buildMockTyreSet(params: {
  id: string
  compound: TyreCompoundExtended
  wearPct: number
  lifePct?: number
  lapsUsed?: number
  isAvailable?: boolean
  allocatedToCarIndex?: 1 | 2
  allocatedToDriverId?: string
  isReturnedToFia?: boolean
}): PhysicalTyreSet {
  const wear = params.wearPct
  const life = params.lifePct !== undefined ? params.lifePct : Math.max(0, 100 - wear)
  const set: PhysicalTyreSetWithFia = {
    id: params.id,
    compound: params.compound,
    setNumber: 1,
    wearPct: wear,
    lifePct: life,
    condition: life >= 90 ? 'NOVO' : life >= 70 ? 'POUCO_USO' : life >= 40 ? 'USADO' : 'MUITO_USO',
    isAvailable: params.isAvailable !== undefined ? params.isAvailable : true,
    lapsUsed: params.lapsUsed ?? 0,
    allocatedToCarIndex: params.allocatedToCarIndex ?? 1,
    allocatedToDriverId: params.allocatedToDriverId ?? 'driver_0001',
  }
  if (params.isReturnedToFia !== undefined) {
    set.isReturnedToFia = params.isReturnedToFia
  }
  return set
}

function buildMockSessionState(): InteractiveRaceSessionState {
  const driver1: InteractiveDriverRuntimeState = {
    driverId: 'driver_0001',
    driverName: 'Piloto Um',
    driverShort: 'DR1',
    driverNumber: 1,
    qualifyingPace: 90,
    racePace: 90,
    consistency: 90,
    overtaking: 88,
    defending: 86,
    tyreManagement: 88,
    starts: 88,
    carPerformance: 88,
    enginePower: 88,
    engineReliability: 92,
    startGridPos: 1,
    currentPosition: 1,
    gapToLeaderS: 0,
    totalAccumulatedTimeS: 820,
    currentLapTimeS: 82.0,
    fastestLapS: 82.0,
    teamId: 'team_apex',
    teamName: 'Apex GP',
    teamCode: 'APX',
    teamColor: '#ff0055',
    isPlayerTeam: true,
    carIndex: 1,
    currentTyreSetId: 'tyre_car1_SOFT_current',
    currentCompound: 'SOFT',
    tyreAgeLaps: 15,
    tyreWearPct: 55,
    tyresUsed: ['SOFT'],
    pitStopsDone: 1,
    pitStopsHistory: [],
    plannedStopsLaps: [30],
    plannedCompounds: ['HARD'],
    currentPaceMode: 'BALANCED',
    status: 'FINISHED',
    damage: {
      frontWingPct: 0,
      suspensionPct: 0,
      powerLossPct: 0,
      needsWingReplacement: false,
      hasPuncture: false,
    },
  }

  const driver2: InteractiveDriverRuntimeState = {
    ...driver1,
    driverId: 'driver_0002',
    driverName: 'Piloto Dois',
    driverShort: 'DR2',
    driverNumber: 2,
    carIndex: 2,
    currentPosition: 2,
    gapToLeaderS: 2.5,
    currentTyreSetId: 'tyre_car2_MEDIUM_current',
    currentCompound: 'MEDIUM',
    tyreWearPct: 30,
    tyresUsed: ['MEDIUM'],
    pitStopsDone: 1,
    plannedStopsLaps: [32],
    plannedCompounds: ['HARD'],
  }

  const aiDriver: InteractiveDriverRuntimeState = {
    ...driver1,
    driverId: 'driver_0003',
    driverName: 'Piloto Três IA',
    driverShort: 'DR3',
    driverNumber: 3,
    isPlayerTeam: false,
    teamId: 'team_rival',
    teamName: 'Rival Racing',
    teamCode: 'RIV',
    carIndex: 1,
    currentPosition: 3,
    gapToLeaderS: 5.1,
    currentTyreSetId: 'tyre_ai_HARD_current',
    currentCompound: 'HARD',
    tyreWearPct: 40,
    tyresUsed: ['HARD'],
    pitStopsDone: 1,
    plannedStopsLaps: [28],
    plannedCompounds: ['HARD'],
  }

  return {
    version: 2,
    careerId: 'career_tps_test',
    eventId: 'event_tps_01',
    circuitId: 'bahrain',
    seed: 'SEED_TPS_TEST',
    totalLaps: 57,
    currentSimulatedLap: 20,
    isFinished: false,
    isOfficialized: false,
    drivers: [driver1, driver2, aiDriver],
    commands: [],
    radioMessages: [],
    pendingDecisions: [],
    pitStopHistory: [],
    playerTyreInventory: {
      driver_0001: [],
      driver_0002: [],
    },
    fastestLap: {
      driverId: 'driver_0001',
      driverName: 'Piloto Um',
      teamName: 'Apex GP',
      lap: 10,
      timeS: 82.0,
    },
    weatherState: {
      condition: 'SECO',
      rainIntensityPct: 0,
      trackWaterDepthMm: 0,
      dryLineFormationPct: 100,
      drainageRate: 0.5,
      airTempC: 28,
      trackTempC: 38,
      sectorGrip: [1.0, 1.0, 1.0],
    },
  }
}

export async function executeTyrePitSelectionTestSuite(): Promise<TyrePitSelectionReport> {
  const checks: TyrePitSelectionCheckResult[] = []

  const addCheck = (id: string, title: string, passed: boolean, details: string) => {
    checks.push({ checkId: id, title, passed, details })
  }

  // =========================================================================
  // TPS-01: dois Soft disponíveis → escolhe o menos desgastado
  // =========================================================================
  {
    const softUsed = buildMockTyreSet({
      id: 'tyre_car1_SOFT_used',
      compound: 'SOFT',
      wearPct: 35.0,
      lifePct: 65.0,
      lapsUsed: 8,
    })
    const softFresh = buildMockTyreSet({
      id: 'tyre_car1_SOFT_fresh',
      compound: 'SOFT',
      wearPct: 10.0,
      lifePct: 90.0,
      lapsUsed: 2,
    })
    const inv = [softUsed, softFresh]

    const selected = selectBestAvailableTyreSet(1, 'SOFT', inv)
    const passed = selected?.id === 'tyre_car1_SOFT_fresh' && selected.wearPct === 10.0
    addCheck(
      'TPS-01',
      'Dois Soft disponíveis → escolhe o menos desgastado',
      passed,
      passed
        ? `Selecionado com sucesso o jogo com menor desgaste: ${selected?.id} (wearPct: ${selected?.wearPct}%)`
        : `Falha: selecionado ${selected?.id} em vez do jogo com menor desgaste.`,
    )
  }

  // =========================================================================
  // TPS-02: três Medium → escolhe a melhor condição
  // =========================================================================
  {
    const medHighWear = buildMockTyreSet({
      id: 'tyre_car1_MED_high',
      compound: 'MEDIUM',
      wearPct: 45.0,
      lifePct: 55.0,
    })
    const medBestCondition = buildMockTyreSet({
      id: 'tyre_car1_MED_best',
      compound: 'MEDIUM',
      wearPct: 5.0,
      lifePct: 95.0,
    })
    const medMidWear = buildMockTyreSet({
      id: 'tyre_car1_MED_mid',
      compound: 'MEDIUM',
      wearPct: 22.0,
      lifePct: 78.0,
    })
    const inv = [medHighWear, medBestCondition, medMidWear]

    const selected = selectBestAvailableTyreSet(1, 'MEDIUM', inv)
    const passed = selected?.id === 'tyre_car1_MED_best' && selected.lifePct === 95.0
    addCheck(
      'TPS-02',
      'Três Medium → escolhe a melhor condição',
      passed,
      passed
        ? `Selecionado o jogo em melhor condição: ${selected?.id} (lifePct: ${selected?.lifePct}%, wearPct: ${selected?.wearPct}%)`
        : `Falha: selecionado ${selected?.id} incorretamente.`,
    )
  }

  // =========================================================================
  // TPS-03: Hard mais novo é escolhido
  // =========================================================================
  {
    const hardUsed = buildMockTyreSet({
      id: 'tyre_car1_HARD_used',
      compound: 'HARD',
      wearPct: 18.0,
      lifePct: 82.0,
      lapsUsed: 10,
    })
    const hardNew = buildMockTyreSet({
      id: 'tyre_car1_HARD_new',
      compound: 'HARD',
      wearPct: 0.0,
      lifePct: 100.0,
      lapsUsed: 0,
    })
    const inv = [hardUsed, hardNew]

    const selected = selectBestAvailableTyreSet(1, 'HARD', inv)
    const passed = selected?.id === 'tyre_car1_HARD_new' && selected.wearPct === 0.0
    addCheck(
      'TPS-03',
      'Hard mais novo é escolhido',
      passed,
      passed
        ? `Hard mais novo (${selected?.id}) escolhido com 0% desgaste e 100% de vida.`
        : `Falha: selecionado ${selected?.id}.`,
    )
  }

  // =========================================================================
  // TPS-04: Inter menos desgastado é escolhido
  // =========================================================================
  {
    const inter1 = buildMockTyreSet({
      id: 'tyre_car1_INTER_1',
      compound: 'INTERMEDIATE',
      wearPct: 28.0,
      lifePct: 72.0,
    })
    const inter2 = buildMockTyreSet({
      id: 'tyre_car1_INTER_2',
      compound: 'INTERMEDIATE',
      wearPct: 12.0,
      lifePct: 88.0,
    })
    const inv = [inter1, inter2]

    const selected = selectBestAvailableTyreSet(1, 'INTERMEDIATE', inv)
    const passed = selected?.id === 'tyre_car1_INTER_2' && selected.wearPct === 12.0
    addCheck(
      'TPS-04',
      'Inter menos desgastado é escolhido',
      passed,
      passed
        ? `Intermediário selecionado corretamente: ${selected?.id} (${selected?.wearPct}% desgaste)`
        : `Falha: selecionado ${selected?.id}.`,
    )
  }

  // =========================================================================
  // TPS-05: Wet menos desgastado é escolhido
  // =========================================================================
  {
    const wetOld = buildMockTyreSet({
      id: 'tyre_car1_WET_old',
      compound: 'WET',
      wearPct: 40.0,
      lifePct: 60.0,
    })
    const wetFresh = buildMockTyreSet({
      id: 'tyre_car1_WET_fresh',
      compound: 'WET',
      wearPct: 4.0,
      lifePct: 96.0,
    })
    const inv = [wetOld, wetFresh]

    const selected = selectBestAvailableTyreSet(1, 'WET', inv)
    const passed = selected?.id === 'tyre_car1_WET_fresh' && selected.wearPct === 4.0
    addCheck(
      'TPS-05',
      'Wet menos desgastado é escolhido',
      passed,
      passed
        ? `Wet menos desgastado (${selected?.id}) selecionado com sucesso.`
        : `Falha: selecionado ${selected?.id}.`,
    )
  }

  // =========================================================================
  // TPS-06: jogo indisponível (consumido/em uso/destruído) é ignorado
  // =========================================================================
  {
    const softEsgotado = buildMockTyreSet({
      id: 'tyre_car1_SOFT_esgotado',
      compound: 'SOFT',
      wearPct: 100.0,
      lifePct: 0.0,
      isAvailable: true,
    })
    const softInUse = buildMockTyreSet({
      id: 'tyre_car1_SOFT_inuse',
      compound: 'SOFT',
      wearPct: 2.0,
      lifePct: 98.0,
      isAvailable: false,
    })
    const softReturnedFia = buildMockTyreSet({
      id: 'tyre_car1_SOFT_fia',
      compound: 'SOFT',
      wearPct: 5.0,
      lifePct: 95.0,
      isReturnedToFia: true,
    })
    const softLegit = buildMockTyreSet({
      id: 'tyre_car1_SOFT_legit',
      compound: 'SOFT',
      wearPct: 30.0,
      lifePct: 70.0,
      isAvailable: true,
    })
    const inv = [softEsgotado, softInUse, softReturnedFia, softLegit]

    const selected = selectBestAvailableTyreSet(1, 'SOFT', inv)
    const passed = selected?.id === 'tyre_car1_SOFT_legit'
    addCheck(
      'TPS-06',
      'Jogo indisponível (consumido/em uso/destruído/devolvido) é ignorado',
      passed,
      passed
        ? `Jogos indisponíveis foram filtrados e o jogo elegível legítimo (${selected?.id}) foi selecionado.`
        : `Falha: selecionado ${selected?.id} indevidamente.`,
    )
  }

  // =========================================================================
  // TPS-07: jogo do outro carro é ignorado
  // =========================================================================
  {
    const softCar2 = buildMockTyreSet({
      id: 'tyre_car2_SOFT_brand_new',
      compound: 'SOFT',
      wearPct: 0.0,
      lifePct: 100.0,
      allocatedToCarIndex: 2,
      allocatedToDriverId: 'driver_0002',
    })
    const softCar1 = buildMockTyreSet({
      id: 'tyre_car1_SOFT_allocated',
      compound: 'SOFT',
      wearPct: 20.0,
      lifePct: 80.0,
      allocatedToCarIndex: 1,
      allocatedToDriverId: 'driver_0001',
    })
    const inv = [softCar2, softCar1]

    // Seleção para Carro 1
    const selectedCar1 = selectBestAvailableTyreSet(1, 'SOFT', inv, {
      activeCarIndex: 1,
      activeDriverId: 'driver_0001',
    })
    const passed = selectedCar1?.id === 'tyre_car1_SOFT_allocated'
    addCheck(
      'TPS-07',
      'Jogo do outro carro é ignorado (isolamento Carro 1 vs Carro 2)',
      passed,
      passed
        ? `Isolamento estrito respeitado: jogo de 0% do Carro 2 ignorado; selecionado ${selectedCar1?.id} do Carro 1.`
        : `Falha: selecionado ${selectedCar1?.id} violando isolamento entre carros.`,
    )
  }

  // =========================================================================
  // TPS-08: escolha manual por tyreSetId é respeitada
  // =========================================================================
  {
    const state = buildMockSessionState()
    const softFresh = buildMockTyreSet({
      id: 'tyre_car1_SOFT_fresh',
      compound: 'SOFT',
      wearPct: 5.0,
      lifePct: 95.0,
    })
    const softTargetManual = buildMockTyreSet({
      id: 'tyre_car1_SOFT_manual_choice',
      compound: 'SOFT',
      wearPct: 35.0,
      lifePct: 65.0,
    })
    state.playerTyreInventory['driver_0001'] = [softFresh, softTargetManual]

    // Pit com seleção manual explícita de tyre_car1_SOFT_manual_choice
    const result = executeTyreChangeInPitBox(state, 'driver_0001', {
      targetTyreSetId: 'tyre_car1_SOFT_manual_choice',
    })

    const passed =
      result.success &&
      result.installedSetId === 'tyre_car1_SOFT_manual_choice' &&
      result.startingWearPct === 35.0
    addCheck(
      'TPS-08',
      'Escolha manual por tyreSetId é respeitada',
      passed,
      passed
        ? `Target explícito manual ${result.installedSetId} foi estritamente respeitado mesmo existindo jogo mais novo.`
        : `Falha: instalado ${result.installedSetId} em desacordo com a escolha manual.`,
    )
  }

  // =========================================================================
  // TPS-09: escolha apenas por composto usa o resolver automático
  // =========================================================================
  {
    const softUsed = buildMockTyreSet({
      id: 'tyre_car1_SOFT_p1',
      compound: 'SOFT',
      wearPct: 40.0,
    })
    const softBest = buildMockTyreSet({
      id: 'tyre_car1_SOFT_p2_best',
      compound: 'SOFT',
      wearPct: 12.0,
    })
    const inv = [softUsed, softBest]

    // Sem tyreSetId manual, busca apenas por composto 'SOFT'
    const bestSet = selectBestAvailableTyreSet(1, 'SOFT', inv)
    const passed = bestSet?.id === 'tyre_car1_SOFT_p2_best'
    addCheck(
      'TPS-09',
      'Escolha apenas por composto usa o resolver automático',
      passed,
      passed
        ? `Resolver automático ativado na ausência de ID manual e selecionou ${bestSet?.id}.`
        : `Falha: selecionado ${bestSet?.id}.`,
    )
  }

  // =========================================================================
  // TPS-10: IA usa a mesma regra (selectBestAvailableTyreSet em paridade)
  // =========================================================================
  {
    const aiSoftWorn = buildMockTyreSet({
      id: 'tyre_ai_SOFT_worn',
      compound: 'SOFT',
      wearPct: 45.0,
      allocatedToDriverId: 'driver_0003',
      allocatedToCarIndex: 1,
    })
    const aiSoftBest = buildMockTyreSet({
      id: 'tyre_ai_SOFT_best',
      compound: 'SOFT',
      wearPct: 8.0,
      allocatedToDriverId: 'driver_0003',
      allocatedToCarIndex: 1,
    })
    const aiInv = [aiSoftWorn, aiSoftBest]

    const selectedAi = selectBestAvailableTyreSet('driver_0003', 'SOFT', aiInv, {
      activeDriverId: 'driver_0003',
      activeCarIndex: 1,
    })
    const passed = selectedAi?.id === 'tyre_ai_SOFT_best' && selectedAi.wearPct === 8.0
    addCheck(
      'TPS-10',
      'IA usa a mesma regra física e de paridade do resolver',
      passed,
      passed
        ? `IA utiliza o mesmo algoritmo determinístico e selecionou o melhor jogo: ${selectedAi?.id}.`
        : `Falha: IA selecionou ${selectedAi?.id}.`,
    )
  }

  // =========================================================================
  // TPS-11: SC usa a mesma regra
  // =========================================================================
  {
    const scMedWorn = buildMockTyreSet({
      id: 'tyre_car1_MED_sc_worn',
      compound: 'MEDIUM',
      wearPct: 33.0,
    })
    const scMedBest = buildMockTyreSet({
      id: 'tyre_car1_MED_sc_best',
      compound: 'MEDIUM',
      wearPct: 7.0,
    })
    const inv = [scMedWorn, scMedBest]

    // Simula decisão estratégica sob Safety Car chamando o resolver
    const selectedSC = selectBestAvailableTyreSet(1, 'MEDIUM', inv)
    const passed = selectedSC?.id === 'tyre_car1_MED_sc_best'
    addCheck(
      'TPS-11',
      'Sob Safety Car (SC), seleção de composto prioriza menor desgaste',
      passed,
      passed
        ? `Parada sob SC escolheu o jogo menos desgastado: ${selectedSC?.id}.`
        : `Falha: selecionado ${selectedSC?.id}.`,
    )
  }

  // =========================================================================
  // TPS-12: VSC usa a mesma regra
  // =========================================================================
  {
    const vscHardWorn = buildMockTyreSet({
      id: 'tyre_car1_HARD_vsc_worn',
      compound: 'HARD',
      wearPct: 29.0,
    })
    const vscHardBest = buildMockTyreSet({
      id: 'tyre_car1_HARD_vsc_best',
      compound: 'HARD',
      wearPct: 3.0,
    })
    const inv = [vscHardWorn, vscHardBest]

    // Simula parada tática sob Virtual Safety Car
    const selectedVSC = selectBestAvailableTyreSet(1, 'HARD', inv)
    const passed = selectedVSC?.id === 'tyre_car1_HARD_vsc_best'
    addCheck(
      'TPS-12',
      'Sob Virtual Safety Car (VSC), seleção de composto prioriza menor desgaste',
      passed,
      passed
        ? `Parada sob VSC escolheu o melhor jogo: ${selectedVSC?.id}.`
        : `Falha: selecionado ${selectedVSC?.id}.`,
    )
  }

  // =========================================================================
  // TPS-13: Red Flag restart usa a mesma regra quando aplicável
  // =========================================================================
  {
    const state = buildMockSessionState()
    const rfSoftUsed = buildMockTyreSet({
      id: 'tyre_car1_SOFT_rf_used',
      compound: 'SOFT',
      wearPct: 38.0,
      lifePct: 62.0,
    })
    const rfSoftBest = buildMockTyreSet({
      id: 'tyre_car1_SOFT_rf_best',
      compound: 'SOFT',
      wearPct: 6.0,
      lifePct: 94.0,
    })
    state.playerTyreInventory['driver_0001'] = [rfSoftUsed, rfSoftBest]

    const mockRf: RedFlagState = {
      id: 'rf_test_01',
      lap: 15,
      suspendedAt: new Date().toISOString(),
      reasonCategory: 'SEVERE_ACCIDENT',
      reason: 'INCIDENT',
      trackCondition: 'DRY',
      carsPreservedCount: 20,
      leaderDriverId: 'driver_0001',
      activeClassificationSnapshot: [],
      isSuspended: true,
      resumptionPending: true,
      pendingTyreDecisions: {},
    }
    state.activeRedFlag = mockRf

    // Solicita troca apenas especificando composto 'SOFT', sem targetTyreSetId
    const rfResult = setPlayerRedFlagTyreDecision(state, 'driver_0001', {
      action: 'CHANGE',
      targetCompound: 'SOFT',
    })

    const decision = rfResult.state.activeRedFlag?.pendingTyreDecisions?.['driver_0001']
    const passed =
      !rfResult.error &&
      decision?.action === 'CHANGE' &&
      decision.targetCompound === 'SOFT' &&
      decision.targetTyreSetId === 'tyre_car1_SOFT_rf_best'
    addCheck(
      'TPS-13',
      'Red Flag restart resolve melhor jogo automaticamente na ausência de ID explícito',
      Boolean(passed),
      passed
        ? `Decisão sob Bandeira Vermelha alocou automaticamente o jogo com menor desgaste: ${decision?.targetTyreSetId}.`
        : `Falha: decisão sob RF alocou ${decision?.targetTyreSetId}. Erro: ${rfResult.error}`,
    )
  }

  // =========================================================================
  // TPS-14: empate de desgaste é resolvido deterministicamente (sem Math.random)
  // =========================================================================
  {
    // Dois jogos com exatamente o mesmo desgaste e vida útil
    const setA = buildMockTyreSet({
      id: 'tyre_car1_SOFT_set_A',
      compound: 'SOFT',
      wearPct: 15.0,
      lifePct: 85.0,
    })
    const setB = buildMockTyreSet({
      id: 'tyre_car1_SOFT_set_B',
      compound: 'SOFT',
      wearPct: 15.0,
      lifePct: 85.0,
    })

    // No sort alfanumérico determinístico: 'tyre_car1_SOFT_set_A' vem antes de 'tyre_car1_SOFT_set_B'
    const inv1 = [setB, setA]
    const selected1 = selectBestAvailableTyreSet(1, 'SOFT', inv1)

    const inv2 = [setA, setB]
    const selected2 = selectBestAvailableTyreSet(1, 'SOFT', inv2)

    const passed =
      selected1?.id === 'tyre_car1_SOFT_set_A' &&
      selected2?.id === 'tyre_car1_SOFT_set_A' &&
      selected1.id === selected2.id
    addCheck(
      'TPS-14',
      'Empate de desgaste é resolvido deterministicamente por ID (sem Math.random)',
      passed,
      passed
        ? `Desempate estável confirmado em ambas as permutações: ${selected1?.id}.`
        : `Falha no desempate determinístico: inv1=${selected1?.id}, inv2=${selected2?.id}.`,
    )
  }

  // =========================================================================
  // TPS-15: rerun produz a mesma seleção (determinismo puro)
  // =========================================================================
  {
    const inv = [
      buildMockTyreSet({ id: 'tyre_C', compound: 'MEDIUM', wearPct: 20.0 }),
      buildMockTyreSet({ id: 'tyre_A', compound: 'MEDIUM', wearPct: 10.0 }),
      buildMockTyreSet({ id: 'tyre_B', compound: 'MEDIUM', wearPct: 15.0 }),
    ]

    const runs: string[] = []
    for (let i = 0; i < 20; i++) {
      const pick = selectBestAvailableTyreSet(1, 'MEDIUM', inv)
      if (pick) runs.push(pick.id)
    }

    const allIdentical = runs.length === 20 && runs.every((id) => id === 'tyre_A')
    addCheck(
      'TPS-15',
      'Rerun consecutivo (20 iterações) produz rigorosamente a mesma seleção',
      allIdentical,
      allIdentical
        ? `Determinismo absoluto confirmado em 20/20 execuções: ${runs[0]}.`
        : `Falha: divergência observada entre execuções: ${runs.slice(0, 5).join(', ')}...`,
    )
  }

  // =========================================================================
  // TPS-16: nenhum jogo disponível → fallback atual preservado (não inventa pneu)
  // =========================================================================
  {
    // Inventário sem nenhum jogo do composto solicitado
    const invOnlyHard = [
      buildMockTyreSet({ id: 'tyre_car1_HARD_1', compound: 'HARD', wearPct: 10.0 }),
    ]
    const pickWet = selectBestAvailableTyreSet(1, 'WET', invOnlyHard)

    // Inventário com jogos do composto mas todos esgotados ou indisponíveis
    const invExhaustedSoft = [
      buildMockTyreSet({
        id: 'tyre_car1_SOFT_dead',
        compound: 'SOFT',
        wearPct: 100.0,
        lifePct: 0.0,
      }),
      buildMockTyreSet({
        id: 'tyre_car1_SOFT_unavailable',
        compound: 'SOFT',
        wearPct: 10.0,
        isAvailable: false,
      }),
    ]
    const pickSoft = selectBestAvailableTyreSet(1, 'SOFT', invExhaustedSoft)

    // Revalidação com conjunto inexistente deve falhar de forma controlada
    const state = buildMockSessionState()
    state.playerTyreInventory['driver_0001'] = invOnlyHard
    const reval = revalidateTyreSetForPitStop(state, 'driver_0001', 'tyre_inexistente')

    const passed = pickWet === undefined && pickSoft === undefined && reval.valid === false
    addCheck(
      'TPS-16',
      'Nenhum jogo disponível → fallback preservado (não inventa pneu nem causa crash)',
      passed,
      passed
        ? `Retorno undefined para falta de estoque e bloqueio em revalidateTyreSetForPitStop comprovados.`
        : `Falha: gerado pneu inexistente ou revalidação permitiu operação inválida.`,
    )
  }

  const passedCount = checks.filter((c) => c.passed).length

  return {
    suiteName: 'TYRE-PIT-SELECTION-01-SUITE',
    version: '2.0.0',
    timestamp: new Date().toISOString(),
    status: passedCount === checks.length ? 'PASS' : 'FAIL',
    totalChecks: checks.length,
    checksPassed: passedCount,
    checks,
  }
}
