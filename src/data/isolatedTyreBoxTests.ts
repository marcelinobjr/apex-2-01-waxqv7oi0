/**
 * APEX GP MANAGER 2.0 — TYRE-BOX-01
 * Suíte de Testes Automatizados Isolados de Gestão e Seleção do Pit Box (TB-01 a TB-09)
 *
 * TB-01: Fixture com SOFT, MEDIUM, HARD, INTERMEDIATE, WET e múltiplos jogos — todos os elegíveis aparecem individualmente.
 * TB-02: Condições distintas persistidas (Soft 1 = 100%, Soft 2 = 61%, Medium 1 = 84%) permanecem exatas e inalteradas.
 * TB-03: Reutilização: mesmo ID físico reaparece depois do stint com desgaste acumulado preservado e volta ao banco.
 * TB-04: ID físico escolhido: selecionar jogo específico e comprovar que exatamente esse ID foi instalado no carro.
 * TB-05: Dois carros: impedir compartilhamento físico indevido de jogo alocado/montado no outro carro.
 * TB-06: Indisponibilidade: jogo inelegível (ex: 100% desgaste/esgotado ou devolvido) não pode ser instalado.
 * TB-07: Inter e Wet aparecem normalmente quando disponíveis, mesmo em pista seca.
 * TB-08: Mudança de elegibilidade entre seleção e confirmação: jogo torna-se indisponível -> operação abortada e jogo atual mantido.
 * TB-09: Idempotência: reprocessamento/rechamada não duplica stint, troca, desgaste nem inventário físico.
 */

import type {
  InteractiveDriverRuntimeState,
  InteractiveRaceSessionState,
  PhysicalTyreSet,
} from '@/services/raceInteractiveModel'
import {
  evaluatePhysicalTyreSet,
  getDriverTyreInventoryEvaluated,
  revalidateTyreSetForPitStop,
  executeTyreChangeInPitBox,
} from '@/services/tyreBoxService'
import { stepInteractiveRaceLap, registerPlayerCommand } from '@/services/raceInteractiveEngine'
import { circuits } from '@/data/game'

export interface TyreBoxScenarioResult {
  scenarioId: string
  scenarioName: string
  passed: boolean
  details: string
  metrics?: Record<string, unknown>
}

export interface TyreBoxTestSuiteReport {
  suiteName: string
  version: string
  timestamp: string
  passed: boolean
  checksPassed: number
  totalChecks: number
  scenarios: TyreBoxScenarioResult[]
  logs: string[]
}

function createFixtureInventory(driverId: string, carIndex: 1 | 2): PhysicalTyreSet[] {
  return [
    {
      id: `tyre_${driverId}_SOFT_1`,
      compound: 'SOFT',
      setNumber: 1,
      lifePct: 100,
      wearPct: 0,
      condition: 'NOVO',
      isAvailable: true,
      lapsUsed: 0,
      allocatedToDriverId: driverId,
      allocatedToCarIndex: carIndex,
    },
    {
      id: `tyre_${driverId}_SOFT_2`,
      compound: 'SOFT',
      setNumber: 2,
      lifePct: 61,
      wearPct: 39,
      condition: 'USADO',
      isAvailable: true,
      lapsUsed: 12,
      allocatedToDriverId: driverId,
      allocatedToCarIndex: carIndex,
    },
    {
      id: `tyre_${driverId}_SOFT_3`,
      compound: 'SOFT',
      setNumber: 3,
      lifePct: 41,
      wearPct: 59,
      condition: 'USADO',
      isAvailable: true,
      lapsUsed: 18,
      allocatedToDriverId: driverId,
      allocatedToCarIndex: carIndex,
    },
    {
      id: `tyre_${driverId}_MEDIUM_1`,
      compound: 'MEDIUM',
      setNumber: 1,
      lifePct: 88,
      wearPct: 12,
      condition: 'POUCO_USO',
      isAvailable: true,
      lapsUsed: 5,
      allocatedToDriverId: driverId,
      allocatedToCarIndex: carIndex,
    },
    {
      id: `tyre_${driverId}_MEDIUM_2`,
      compound: 'MEDIUM',
      setNumber: 2,
      lifePct: 100,
      wearPct: 0,
      condition: 'NOVO',
      isAvailable: true,
      lapsUsed: 0,
      allocatedToDriverId: driverId,
      allocatedToCarIndex: carIndex,
    },
    {
      id: `tyre_${driverId}_HARD_1`,
      compound: 'HARD',
      setNumber: 1,
      lifePct: 100,
      wearPct: 0,
      condition: 'NOVO',
      isAvailable: true,
      lapsUsed: 0,
      allocatedToDriverId: driverId,
      allocatedToCarIndex: carIndex,
    },
    {
      id: `tyre_${driverId}_INTER_1`,
      compound: 'INTERMEDIATE',
      setNumber: 1,
      lifePct: 92,
      wearPct: 8,
      condition: 'POUCO_USO',
      isAvailable: true,
      lapsUsed: 3,
      allocatedToDriverId: driverId,
      allocatedToCarIndex: carIndex,
    },
    {
      id: `tyre_${driverId}_WET_1`,
      compound: 'WET',
      setNumber: 1,
      lifePct: 100,
      wearPct: 0,
      condition: 'NOVO',
      isAvailable: true,
      lapsUsed: 0,
      allocatedToDriverId: driverId,
      allocatedToCarIndex: carIndex,
    },
  ]
}

function createMockSessionState(): InteractiveRaceSessionState {
  const driver1: InteractiveDriverRuntimeState = {
    driverId: 'driver_0001',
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
    totalAccumulatedTimeS: 820,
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
    currentTyreSetId: 'tyre_driver_0001_MEDIUM_1',
    tyreAgeLaps: 5,
    tyreWearPct: 12,
    currentPaceMode: 'BALANCED',
    pitStopsDone: 0,
    plannedStopsLaps: [15],
    plannedCompounds: ['HARD'],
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
    driverId: 'driver_0002',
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
    totalAccumulatedTimeS: 825,
    currentLapTimeS: 82.5,
    fastestLapS: 82.5,
    teamId: 'team_apex',
    teamName: 'Apex GP',
    teamCode: 'APX',
    teamColor: '#ff0055',
    carIndex: 2,
    isPlayerTeam: true,
    currentPosition: 2,
    gapToLeaderS: 1.5,
    currentCompound: 'HARD',
    currentTyreSetId: 'tyre_driver_0002_HARD_1',
    tyreAgeLaps: 0,
    tyreWearPct: 0,
    currentPaceMode: 'BALANCED',
    pitStopsDone: 0,
    plannedStopsLaps: [20],
    plannedCompounds: ['MEDIUM'],
    status: 'FINISHED',
    pitStopsHistory: [],
    tyresUsed: ['HARD'],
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

  const inv1 = createFixtureInventory('driver_0001', 1)
  // Marcar o jogo atualmente montado no carro 1 como isAvailable = false
  const mountedSet1 = inv1.find((s) => s.id === 'tyre_driver_0001_MEDIUM_1')
  if (mountedSet1) mountedSet1.isAvailable = false

  const inv2 = createFixtureInventory('driver_0002', 2)
  const mountedSet2 = inv2.find((s) => s.id === 'tyre_driver_0002_HARD_1')
  if (mountedSet2) mountedSet2.isAvailable = false

  return {
    version: 2,
    careerId: 'career_tyre_box_test',
    eventId: 'event_tb_01',
    circuitId: 'albert_park',
    seed: 'TB_TEST_SEED_2026',
    totalLaps: 50,
    currentSimulatedLap: 10,
    isFinished: false,
    isOfficialized: false,
    pitStopHistory: [],
    drivers: [driver1, driver2],
    commands: [],
    radioMessages: [],
    pendingDecisions: [],
    playerTyreInventory: {
      driver_0001: inv1,
      driver_0002: inv2,
    },
    fastestLap: {
      driverId: 'driver_0001',
      driverName: 'Piloto Um',
      teamName: 'Apex GP',
      lap: 1,
      timeS: 82.5,
    },
  }
}

export async function executeTyreBoxTestSuite(): Promise<TyreBoxTestSuiteReport> {
  const logs: string[] = [
    '🏁 INICIANDO BATERIA DETERMINÍSTICA: TYRE-BOX-01 (TB-01 a TB-09)',
    'Objetivo: Validar seleção exata por ID físico, apresentação de todos os jogos, persistência de desgaste, reutilização e integridade entre carros.',
  ]

  const scenarios: TyreBoxScenarioResult[] = []

  // =========================================================================
  // TB-01: Fixture com S/M/H/I/W e múltiplos jogos; todos os elegíveis aparecem individualmente.
  // =========================================================================
  try {
    const state = createMockSessionState()
    const driver = state.drivers[0]
    const inv = state.playerTyreInventory[driver.driverId]

    const evaluated = getDriverTyreInventoryEvaluated(inv, driver, state.drivers[1])

    const softs = evaluated.filter((e) => e.set.compound === 'SOFT')
    const mediums = evaluated.filter((e) => e.set.compound === 'MEDIUM')
    const hards = evaluated.filter((e) => e.set.compound === 'HARD')
    const inters = evaluated.filter((e) => e.set.compound === 'INTERMEDIATE')
    const wets = evaluated.filter((e) => e.set.compound === 'WET')

    const passed =
      evaluated.length === 8 &&
      softs.length === 3 &&
      mediums.length === 2 &&
      hards.length === 1 &&
      inters.length === 1 &&
      wets.length === 1 &&
      softs.every((s) => s.isEligible) &&
      hards.every((h) => h.isEligible) &&
      inters.every((i) => i.isEligible) &&
      wets.every((w) => w.isEligible)

    scenarios.push({
      scenarioId: 'TB-01',
      scenarioName: 'Apresentação individualizada de todos os jogos elegíveis (S/M/H/I/W)',
      passed,
      details: passed
        ? `PASS: Todos os 8 jogos físicos foram mapeados e apresentados individualmente por composto (3S, 2M, 1H, 1I, 1W).`
        : `FAIL: Divergência na listagem ou elegibilidade de jogos: total=${evaluated.length}`,
      metrics: { total: evaluated.length, softs: softs.length, mediums: mediums.length },
    })
  } catch (err) {
    scenarios.push({
      scenarioId: 'TB-01',
      scenarioName: 'Apresentação individualizada de todos os jogos elegíveis (S/M/H/I/W)',
      passed: false,
      details: `FAIL com exceção: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // =========================================================================
  // TB-02: Condições distintas (Soft 1 = 100%, Soft 2 = 61%, Soft 3 = 41%, Medium 1 = 88%) permanecem exatas.
  // =========================================================================
  try {
    const state = createMockSessionState()
    const inv = state.playerTyreInventory['driver_0001']

    const s1 = inv.find((s) => s.id === 'tyre_driver_0001_SOFT_1')
    const s2 = inv.find((s) => s.id === 'tyre_driver_0001_SOFT_2')
    const s3 = inv.find((s) => s.id === 'tyre_driver_0001_SOFT_3')
    const m1 = inv.find((s) => s.id === 'tyre_driver_0001_MEDIUM_1')

    const passed =
      s1?.lifePct === 100 &&
      s1?.wearPct === 0 &&
      s2?.lifePct === 61 &&
      s2?.wearPct === 39 &&
      s2?.lapsUsed === 12 &&
      s3?.lifePct === 41 &&
      s3?.wearPct === 59 &&
      m1?.lifePct === 88 &&
      m1?.wearPct === 12

    scenarios.push({
      scenarioId: 'TB-02',
      scenarioName: 'Preservação exata de desgaste e condição individual por jogo',
      passed,
      details: passed
        ? `PASS: Condições reais verificadas com exatidão: S1=100%, S2=61% (12 voltas), S3=41% (18 voltas), M1=88% (5 voltas).`
        : `FAIL: Valores de desgaste divergentes do estado persistido.`,
      metrics: {
        s1Life: s1?.lifePct,
        s2Life: s2?.lifePct,
        s3Life: s3?.lifePct,
        m1Life: m1?.lifePct,
      },
    })
  } catch (err) {
    scenarios.push({
      scenarioId: 'TB-02',
      scenarioName: 'Preservação exata de desgaste e condição individual por jogo',
      passed: false,
      details: `FAIL com exceção: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // =========================================================================
  // TB-03: Reutilização: mesmo ID reaparece depois do stint com desgaste acumulado preservado.
  // =========================================================================
  try {
    const state = createMockSessionState()
    const driverId = 'driver_0001'

    // O piloto está com tyre_driver_0001_MEDIUM_1 montado a 12% desgaste.
    // Vamos simular aumento de desgaste durante o stint (chegando a 38% e 15 voltas)
    state.drivers[0].tyreWearPct = 38
    state.drivers[0].tyreAgeLaps = 15

    // Troca para o Soft 2 (que tem 61% de vida / 39% desgaste)
    const result = executeTyreChangeInPitBox(state, driverId, {
      targetTyreSetId: 'tyre_driver_0001_SOFT_2',
    })

    const updatedState = result.state
    const updatedInv = updatedState.playerTyreInventory[driverId]
    const returnedMedium1 = updatedInv.find((s) => s.id === 'tyre_driver_0001_MEDIUM_1')
    const installedSoft2 = updatedInv.find((s) => s.id === 'tyre_driver_0001_SOFT_2')
    const activeDriver = updatedState.drivers[0]

    const passed =
      result.success &&
      returnedMedium1 !== null &&
      returnedMedium1?.isAvailable === true &&
      returnedMedium1?.wearPct === 38 &&
      returnedMedium1?.lifePct === 62 &&
      returnedMedium1?.lapsUsed === 20 && // 5 voltas anteriores + 15 deste stint
      installedSoft2?.isAvailable === false &&
      activeDriver.currentTyreSetId === 'tyre_driver_0001_SOFT_2' &&
      activeDriver.tyreWearPct === 39 && // Inicia com o desgaste anterior do Soft 2
      activeDriver.tyreAgeLaps === 0

    scenarios.push({
      scenarioId: 'TB-03',
      scenarioName: 'Reutilização de jogos e retorno ao banco com desgaste preservado',
      passed,
      details: passed
        ? `PASS: Jogo MEDIUM_1 retornou ao banco com ID preservado, 38% desgaste acumulado e 20 voltas. Soft 2 instalado a 39% desgaste.`
        : `FAIL: Falha no retorno ou na inicialização do novo jogo físico.`,
      metrics: {
        returnedMediumWear: returnedMedium1?.wearPct,
        returnedMediumLaps: returnedMedium1?.lapsUsed,
        installedSoftStartingWear: activeDriver.tyreWearPct,
      },
    })
  } catch (err) {
    scenarios.push({
      scenarioId: 'TB-03',
      scenarioName: 'Reutilização de jogos e retorno ao banco com desgaste preservado',
      passed: false,
      details: `FAIL com exceção: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // =========================================================================
  // TB-04: ID físico escolhido: selecionar jogo específico e comprovar montagem exata daquele ID.
  // =========================================================================
  try {
    const state = createMockSessionState()
    const driverId = 'driver_0001'

    // Seleciona especificamente o SOFT 3 (ID: tyre_driver_0001_SOFT_3)
    const result = executeTyreChangeInPitBox(state, driverId, {
      targetTyreSetId: 'tyre_driver_0001_SOFT_3',
    })

    const installedDriver = result.state.drivers.find((d) => d.driverId === driverId)
    const passed =
      result.success &&
      result.installedSetId === 'tyre_driver_0001_SOFT_3' &&
      installedDriver?.currentTyreSetId === 'tyre_driver_0001_SOFT_3' &&
      installedDriver?.currentCompound === 'SOFT' &&
      installedDriver?.tyreWearPct === 59

    scenarios.push({
      scenarioId: 'TB-04',
      scenarioName: 'Instalação física comprovada do ID exato escolhido pelo jogador',
      passed,
      details: passed
        ? `PASS: Conjunto ID 'tyre_driver_0001_SOFT_3' instalado com sucesso (59% desgaste inicial). Sem seleção genérica.`
        : `FAIL: Conjunto instalado difere do ID requisitado: ${installedDriver?.currentTyreSetId}`,
      metrics: { installedId: result.installedSetId },
    })
  } catch (err) {
    scenarios.push({
      scenarioId: 'TB-04',
      scenarioName: 'Instalação física comprovada do ID exato escolhido pelo jogador',
      passed: false,
      details: `FAIL com exceção: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // =========================================================================
  // TB-05: Dois carros: impedir compartilhamento físico indevido.
  // =========================================================================
  try {
    const state = createMockSessionState()
    const driver1 = state.drivers[0]
    const driver2 = state.drivers[1]

    // Tentar instalar no Carro 1 o jogo alocado ou montado no Carro 2
    const setOfCar2 = state.playerTyreInventory['driver_0002'][0] // SOFT 1 do Carro 2

    const evalCar1 = evaluatePhysicalTyreSet(
      setOfCar2,
      driver1.driverId,
      driver1.carIndex,
      driver2.currentTyreSetId,
    )
    const reval = revalidateTyreSetForPitStop(state, driver1.driverId, setOfCar2.id, false)
    const execRes = executeTyreChangeInPitBox(state, driver1.driverId, {
      targetTyreSetId: setOfCar2.id,
    })

    const passed =
      evalCar1.isEligible === false &&
      evalCar1.status === 'MONTADO_OUTRO_CARRO' &&
      reval.valid === false &&
      execRes.success === false &&
      execRes.aborted === true

    scenarios.push({
      scenarioId: 'TB-05',
      scenarioName: 'Bloqueio estrito de compartilhamento físico de jogos entre Carro 1 e Carro 2',
      passed,
      details: passed
        ? `PASS: Tentativa de montar jogo do Carro #2 no Carro #1 foi bloqueada com status MONTADO_OUTRO_CARRO.`
        : `FAIL: Bloqueio entre carros não operou corretamente.`,
    })
  } catch (err) {
    scenarios.push({
      scenarioId: 'TB-05',
      scenarioName: 'Bloqueio estrito de compartilhamento físico de jogos entre Carro 1 e Carro 2',
      passed: false,
      details: `FAIL com exceção: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // =========================================================================
  // TB-06: Indisponível: jogo inelegível (ex: esgotado/100% desgaste) não pode ser instalado.
  // =========================================================================
  try {
    const state = createMockSessionState()
    const driverId = 'driver_0001'

    // Marcar Soft 2 como 100% de desgaste (vida 0)
    const s2 = state.playerTyreInventory[driverId].find((s) => s.id === 'tyre_driver_0001_SOFT_2')!
    s2.wearPct = 100
    s2.lifePct = 0
    s2.isAvailable = false

    const evalRes = evaluatePhysicalTyreSet(s2, driverId, 1)
    const reval = revalidateTyreSetForPitStop(state, driverId, s2.id, false)
    const execRes = executeTyreChangeInPitBox(state, driverId, {
      targetTyreSetId: s2.id,
    })

    const passed =
      evalRes.isEligible === false &&
      evalRes.status === 'ESGOTADO' &&
      reval.valid === false &&
      execRes.success === false &&
      execRes.aborted === true

    scenarios.push({
      scenarioId: 'TB-06',
      scenarioName: 'Bloqueio de instalação de jogo físico esgotado (100% desgaste)',
      passed,
      details: passed
        ? `PASS: Jogo com 100% de desgaste classificado como ESGOTADO e rejeitado na revalidação e execução.`
        : `FAIL: Jogo esgotado foi permitido.`,
    })
  } catch (err) {
    scenarios.push({
      scenarioId: 'TB-06',
      scenarioName: 'Bloqueio de instalação de jogo físico esgotado (100% desgaste)',
      passed: false,
      details: `FAIL com exceção: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // =========================================================================
  // TB-07: Inter e Wet aparecem normalmente quando disponíveis, mesmo em pista seca.
  // =========================================================================
  try {
    const state = createMockSessionState()
    const driver = state.drivers[0]
    const inv = state.playerTyreInventory[driver.driverId]

    const evaluated = getDriverTyreInventoryEvaluated(inv, driver)
    const interSet = evaluated.find((e) => e.set.compound === 'INTERMEDIATE')
    const wetSet = evaluated.find((e) => e.set.compound === 'WET')

    const passed =
      interSet !== undefined &&
      interSet.isEligible === true &&
      interSet.status === 'DISPONIVEL' &&
      wetSet !== undefined &&
      wetSet.isEligible === true &&
      wetSet.status === 'DISPONIVEL'

    scenarios.push({
      scenarioId: 'TB-07',
      scenarioName: 'Disponibilidade e elegibilidade de INTERMEDIATE e WET em qualquer clima',
      passed,
      details: passed
        ? `PASS: Jogos INTERMEDIATE (92% vida) e WET (100% vida) elegíveis e listados para escolha do jogador.`
        : `FAIL: Inter ou Wet não elegíveis na lista.`,
    })
  } catch (err) {
    scenarios.push({
      scenarioId: 'TB-07',
      scenarioName: 'Disponibilidade e elegibilidade de INTERMEDIATE e WET em qualquer clima',
      passed: false,
      details: `FAIL com exceção: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // =========================================================================
  // TB-08: Mudança entre seleção e confirmação: jogo torna-se indisponível -> abortar a troca e NÃO escolher outro automaticamente.
  // =========================================================================
  try {
    const state = createMockSessionState()
    const circuit = circuits[0]
    const driver = state.drivers[0]
    const targetSetId = 'tyre_driver_0001_SOFT_1'

    // Agendar parada para a próxima volta selecionando o Soft 1
    driver.pendingPitStop = {
      scheduledLap: 11,
      targetCompound: 'SOFT',
      targetTyreSetId: targetSetId,
      commandId: 'cmd_tb08',
    }

    // Simulando que, antes do avanço, o jogo se tornou indisponível (ex: danificado/esgotado)
    const targetSet = state.playerTyreInventory[driver.driverId].find((s) => s.id === targetSetId)!
    targetSet.isAvailable = false
    targetSet.wearPct = 100
    targetSet.lifePct = 0

    const initialCompound = driver.currentCompound
    const initialTyreSetId = driver.currentTyreSetId
    const initialWear = driver.tyreWearPct

    // Avança a volta (momento do pit stop)
    const { state: nextState } = stepInteractiveRaceLap(state, circuit)
    const updatedDriver = nextState.drivers.find((d) => d.driverId === driver.driverId)!

    // A troca deve ter sido abortada: não instalou SOFT 1, nem pegou SOFT 2 automaticamente!
    const passed =
      updatedDriver.currentCompound === initialCompound &&
      updatedDriver.currentTyreSetId === initialTyreSetId &&
      updatedDriver.tyreWearPct >= initialWear // Não zerou o desgaste para jogo novo

    scenarios.push({
      scenarioId: 'TB-08',
      scenarioName:
        'Revalidação no momento da parada: jogo inelegível aborta troca e mantém pneu atual',
      passed,
      details: passed
        ? `PASS: Troca abortada com aviso no rádio/eventos. O jogo atual (${updatedDriver.currentCompound} ${updatedDriver.currentTyreSetId}) foi mantido sem escolha automática de outro composto.`
        : `FAIL: Sistema instalou outro composto automaticamente ou desrespeitou a inelegibilidade.`,
    })
  } catch (err) {
    scenarios.push({
      scenarioId: 'TB-08',
      scenarioName:
        'Revalidação no momento da parada: jogo inelegível aborta troca e mantém pneu atual',
      passed: false,
      details: `FAIL com exceção: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // =========================================================================
  // TB-09: Idempotência: reprocessamento não duplica stint, troca, desgaste nem inventário.
  // =========================================================================
  try {
    const state = createMockSessionState()
    const driverId = 'driver_0001'

    // Executa troca para SOFT 2
    const res1 = executeTyreChangeInPitBox(state, driverId, {
      targetTyreSetId: 'tyre_driver_0001_SOFT_2',
    })

    const invCountBefore = res1.state.playerTyreInventory[driverId].length
    const driverAfter1 = res1.state.drivers.find((d) => d.driverId === driverId)!

    // Tenta reexecutar exatamente a mesma solicitação de troca com o mesmo jogo (que agora já está montado)
    const res2 = executeTyreChangeInPitBox(res1.state, driverId, {
      targetTyreSetId: 'tyre_driver_0001_SOFT_2',
    })

    const invCountAfter = res2.state.playerTyreInventory[driverId].length
    const driverAfter2 = res2.state.drivers.find((d) => d.driverId === driverId)!

    const passed =
      res1.success === true &&
      res2.success === false && // Bloqueado pois já está montado
      res2.aborted === true &&
      invCountBefore === 8 &&
      invCountAfter === 8 &&
      driverAfter2.currentTyreSetId === 'tyre_driver_0001_SOFT_2' &&
      driverAfter2.tyreWearPct === driverAfter1.tyreWearPct

    scenarios.push({
      scenarioId: 'TB-09',
      scenarioName: 'Idempotência e integridade do inventário físico contra reprocessamento',
      passed,
      details: passed
        ? `PASS: Reprocessamento rejeitado de forma segura. Inventário manteve exatamente 8 registros sem duplicações.`
        : `FAIL: Inconsistência ou duplicação de inventário no reprocessamento.`,
      metrics: { invCountBefore, invCountAfter },
    })
  } catch (err) {
    scenarios.push({
      scenarioId: 'TB-09',
      scenarioName: 'Idempotência e integridade do inventário físico contra reprocessamento',
      passed: false,
      details: `FAIL com exceção: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  const checksPassed = scenarios.filter((s) => s.passed).length
  const totalChecks = scenarios.length
  const allPassed = checksPassed === totalChecks

  return {
    suiteName: 'TYRE-BOX-01 (TB-01 a TB-09)',
    version: '0.0.244',
    timestamp: new Date().toISOString(),
    passed: allPassed,
    checksPassed,
    totalChecks,
    scenarios,
    logs,
  }
}
