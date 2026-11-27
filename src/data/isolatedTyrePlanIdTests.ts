/**
 * APEX GP MANAGER 2.0 — TYRE-PLAN-ID-01
 * Suíte de Testes Automatizados Isolados de Validação Final do Jogo Físico de Largada (TPID-01 a TPID-09)
 *
 * TPID-01: jogador seleciona Medium #2 → motor inicializa exatamente Medium #2.
 * TPID-02: plano aponta para jogo inexistente → corrida não inicia, nenhum fallback.
 * TPID-03: jogo ficou indisponível antes da largada → bloquear início e pedir nova seleção.
 * TPID-04: plano usa alias (pil_XXXX) / inventário canônico (driver_XXXX) → resolver corretamente e montar o jogo selecionado.
 * TPID-05: IDs distintos de dois carros permanecem nos carros corretos (sem troca cruzada).
 * TPID-06: plano Sprint e plano GP com jogos diferentes → cada sessão usa apenas seu próprio ID.
 * TPID-07: jogo escolhido a 38% vida (62% desgaste) → largada a 62% desgaste (condição física persistida no inventário).
 * TPID-08: plano humano sem startingTyreSetId → bloquear e exigir seleção física.
 * TPID-09: estratégia automática da IA continua funcionando sem modal e sem bloqueio.
 */

import { initializeInteractiveRaceState } from '@/services/raceInteractiveEngine'
import type { PhysicalTyreSet, RaceStrategyPlan } from '@/services/raceInteractiveModel'
import type { CompetitorEntry, QualifyingDriverResult } from '@/services/raceEngine'
import { circuits, findCanonicalDriver } from '@/data/game'

export interface TyrePlanIdScenarioResult {
  scenarioId: string
  scenarioName: string
  passed: boolean
  details: string
  metrics?: Record<string, unknown>
}

export interface TyrePlanIdTestSuiteReport {
  suiteName: string
  version: string
  timestamp: string
  passed: boolean
  checksPassed: number
  totalChecks: number
  scenarios: TyrePlanIdScenarioResult[]
  logs: string[]
}

const mockCircuit = circuits[0]!

function createCompetitors(d1Id: string, d2Id: string): CompetitorEntry[] {
  return [
    {
      driverId: d1Id,
      driverName: 'Piloto Um',
      driverShort: 'P01',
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
      driverName: 'Piloto Dois',
      driverShort: 'P02',
      driverNumber: 2,
      teamId: 'team_apex',
      teamName: 'Apex GP',
      teamCode: 'APX',
      teamColor: '#FF0000',
      engineId: 'eng_01',
      engineName: 'Apex Power',
      isPlayerTeam: true,
      carIndex: 2,
      qualifyingPace: 82,
      racePace: 82,
      consistency: 82,
      overtaking: 82,
      defending: 82,
      tyreManagement: 82,
      starts: 82,
      carPerformance: 82,
      enginePower: 82,
      engineReliability: 95,
      aeroDownforce: 82,
      installedFloorWearPct: 0,
      installedDiffuserWearPct: 0,
      aeroWearPenaltyS: 0,
    },
    {
      driverId: 'ai_driver_01',
      driverName: 'Max Rival',
      driverShort: 'RIV',
      driverNumber: 3,
      teamId: 'team_rival',
      teamName: 'Rival Racing',
      teamCode: 'RIV',
      teamColor: '#0000FF',
      engineId: 'eng_02',
      engineName: 'Rival Power',
      isPlayerTeam: false,
      carIndex: 1,
      qualifyingPace: 90,
      racePace: 90,
      consistency: 90,
      overtaking: 90,
      defending: 90,
      tyreManagement: 90,
      starts: 90,
      carPerformance: 90,
      enginePower: 90,
      engineReliability: 98,
      aeroDownforce: 90,
      installedFloorWearPct: 0,
      installedDiffuserWearPct: 0,
      aeroWearPenaltyS: 0,
    },
  ]
}

function createStartingGrid(d1Id: string, d2Id: string): QualifyingDriverResult[] {
  return [
    {
      driverId: d1Id,
      driverName: 'Piloto Um',
      driverShort: 'P01',
      teamName: 'Apex GP',
      teamCode: 'APX',
      teamColor: '#FF0000',
      isPlayerTeam: true,
      position: 1,
      bestTimeS: 74.0,
      gapToLeaderS: 0,
      q1TimeS: 74.0,
    },
    {
      driverId: d2Id,
      driverName: 'Piloto Dois',
      driverShort: 'P02',
      teamName: 'Apex GP',
      teamCode: 'APX',
      teamColor: '#FF0000',
      isPlayerTeam: true,
      position: 2,
      bestTimeS: 74.2,
      gapToLeaderS: 0.2,
      q1TimeS: 74.2,
    },
    {
      driverId: 'ai_driver_01',
      driverName: 'Max Rival',
      driverShort: 'RIV',
      teamName: 'Rival Racing',
      teamCode: 'RIV',
      teamColor: '#0000FF',
      isPlayerTeam: false,
      position: 3,
      bestTimeS: 74.3,
      gapToLeaderS: 0.3,
      q1TimeS: 74.3,
    },
  ]
}

export async function executeTyrePlanIdTestSuite(): Promise<TyrePlanIdTestSuiteReport> {
  const logs: string[] = [
    '🏁 INICIANDO BATERIA DETERMINÍSTICA: TYRE-PLAN-ID-01 (TPID-01 a TPID-09)',
    'Objetivo: Validar que o motor da Sprint/GP usa EXATAMENTE o startingTyreSetId do jogador, sem fallback silencioso, com canonicalização e condição real.',
  ]

  const scenarios: TyrePlanIdScenarioResult[] = []

  const d1Canon = findCanonicalDriver('driver_0001')?.id || 'driver_0001'
  const d2Canon = findCanonicalDriver('driver_0002')?.id || 'driver_0002'

  // =========================================================================
  // TPID-01: jogador seleciona Medium #2 → motor inicializa exatamente Medium #2
  // =========================================================================
  try {
    const med1: PhysicalTyreSet = {
      id: 'set_med_01',
      compound: 'MEDIUM',
      setNumber: 1,
      wearPct: 40,
      lifePct: 60,
      condition: 'USADO',
      isAvailable: true,
      allocatedToDriverId: d1Canon,
      allocatedToCarIndex: 1,
      lapsUsed: 15,
    }
    const med2: PhysicalTyreSet = {
      id: 'set_med_02',
      compound: 'MEDIUM',
      setNumber: 2,
      wearPct: 0,
      lifePct: 100,
      condition: 'NOVO',
      isAvailable: true,
      allocatedToDriverId: d1Canon,
      allocatedToCarIndex: 1,
      lapsUsed: 0,
    }

    const confirmedPlan: RaceStrategyPlan = {
      eventId: 'evt_01',
      careerId: 'car_01',
      confirmedAt: new Date().toISOString(),
      drivers: [
        {
          driverId: d1Canon,
          driverName: 'Piloto Um',
          carIndex: 1,
          startingCompound: 'MEDIUM',
          startingTyreSetId: 'set_med_02',
          paceMode: 'BALANCED',
          stints: [
            {
              stintIndex: 0,
              compound: 'MEDIUM',
              tyreSetId: 'set_med_02',
              plannedStartLap: 1,
            },
            {
              stintIndex: 1,
              compound: 'HARD',
              tyreSetId: 'set_hard_01',
              plannedStartLap: 26,
            },
          ],
        },
      ],
    }

    const state = initializeInteractiveRaceState(
      'car_01',
      'evt_01',
      mockCircuit,
      'SEED_TPID_01',
      createCompetitors(d1Canon, d2Canon),
      createStartingGrid(d1Canon, d2Canon),
      undefined,
      {
        confirmedPlan,
        inheritedTyreInventory: {
          [d1Canon]: [med1, med2],
        },
      },
    )

    const p1 = state.drivers.find((d) => d.driverId === d1Canon)
    const passed = p1?.currentTyreSetId === 'set_med_02' && p1?.currentCompound === 'MEDIUM'

    scenarios.push({
      scenarioId: 'TPID-01',
      scenarioName: 'Jogador seleciona Medium #2 → motor inicializa exatamente Medium #2',
      passed,
      details: passed
        ? `PASS: P1 inicializado exatamente com currentTyreSetId='${p1?.currentTyreSetId}'`
        : `FAIL: P1 inicializado com ID incorreto: '${p1?.currentTyreSetId}'`,
      metrics: {
        expectedId: 'set_med_02',
        actualId: p1?.currentTyreSetId,
      },
    })
  } catch (err) {
    scenarios.push({
      scenarioId: 'TPID-01',
      scenarioName: 'Jogador seleciona Medium #2',
      passed: false,
      details: `CRASH: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // =========================================================================
  // TPID-02: plano aponta para jogo inexistente → corrida não inicia, nenhum fallback
  // =========================================================================
  try {
    const med1: PhysicalTyreSet = {
      id: 'set_med_01',
      compound: 'MEDIUM',
      setNumber: 1,
      wearPct: 0,
      lifePct: 100,
      condition: 'NOVO',
      isAvailable: true,
      allocatedToDriverId: d1Canon,
      allocatedToCarIndex: 1,
      lapsUsed: 0,
    }

    const confirmedPlan: RaceStrategyPlan = {
      eventId: 'evt_02',
      careerId: 'car_02',
      confirmedAt: new Date().toISOString(),
      drivers: [
        {
          driverId: d1Canon,
          driverName: 'Piloto Um',
          carIndex: 1,
          startingCompound: 'MEDIUM',
          startingTyreSetId: 'set_med_INEXISTENTE',
          paceMode: 'BALANCED',
          stints: [
            {
              stintIndex: 0,
              compound: 'MEDIUM',
              tyreSetId: 'set_med_INEXISTENTE',
              plannedStartLap: 1,
            },
          ],
        },
      ],
    }

    let blocked = false
    let thrownMessage = ''
    try {
      initializeInteractiveRaceState(
        'car_02',
        'evt_02',
        mockCircuit,
        'SEED_TPID_02',
        createCompetitors(d1Canon, d2Canon),
        createStartingGrid(d1Canon, d2Canon),
        undefined,
        {
          confirmedPlan,
          inheritedTyreInventory: {
            [d1Canon]: [med1],
          },
        },
      )
    } catch (e) {
      blocked = true
      thrownMessage = e instanceof Error ? e.message : String(e)
    }

    const expectedMsg =
      'O jogo de pneus selecionado não está mais disponível. Escolha outro jogo antes de iniciar.'
    const passed = blocked && thrownMessage.includes(expectedMsg)

    scenarios.push({
      scenarioId: 'TPID-02',
      scenarioName: 'Plano aponta para jogo inexistente → bloqueio total sem fallback cego',
      passed,
      details: passed
        ? `PASS: Início bloqueado corretamente com mensagem: "${thrownMessage}"`
        : `FAIL: Motor não bloqueou ou mensagem incorreta: blocked=${blocked}, msg="${thrownMessage}"`,
      metrics: { blocked, thrownMessage },
    })
  } catch (err) {
    scenarios.push({
      scenarioId: 'TPID-02',
      scenarioName: 'Plano aponta para jogo inexistente',
      passed: false,
      details: `CRASH: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // =========================================================================
  // TPID-03: jogo ficou indisponível antes da largada → bloquear início e pedir nova seleção
  // =========================================================================
  try {
    const medUnavailable: PhysicalTyreSet = {
      id: 'set_med_spent',
      compound: 'MEDIUM',
      setNumber: 1,
      wearPct: 100,
      lifePct: 0,
      condition: 'MUITO_USO',
      isAvailable: false, // Jogo indisponível / devolvido
      allocatedToDriverId: d1Canon,
      allocatedToCarIndex: 1,
      lapsUsed: 35,
    }

    const confirmedPlan: RaceStrategyPlan = {
      eventId: 'evt_03',
      careerId: 'car_03',
      confirmedAt: new Date().toISOString(),
      drivers: [
        {
          driverId: d1Canon,
          driverName: 'Piloto Um',
          carIndex: 1,
          startingCompound: 'MEDIUM',
          startingTyreSetId: 'set_med_spent',
          paceMode: 'BALANCED',
          stints: [
            {
              stintIndex: 0,
              compound: 'MEDIUM',
              tyreSetId: 'set_med_spent',
              plannedStartLap: 1,
            },
          ],
        },
      ],
    }

    let blocked = false
    let thrownMessage = ''
    try {
      initializeInteractiveRaceState(
        'car_03',
        'evt_03',
        mockCircuit,
        'SEED_TPID_03',
        createCompetitors(d1Canon, d2Canon),
        createStartingGrid(d1Canon, d2Canon),
        undefined,
        {
          confirmedPlan,
          inheritedTyreInventory: {
            [d1Canon]: [medUnavailable],
          },
        },
      )
    } catch (e) {
      blocked = true
      thrownMessage = e instanceof Error ? e.message : String(e)
    }

    const expectedMsg =
      'O jogo de pneus selecionado não está mais disponível. Escolha outro jogo antes de iniciar.'
    const passed = blocked && thrownMessage.includes(expectedMsg)

    scenarios.push({
      scenarioId: 'TPID-03',
      scenarioName: 'Jogo ficou indisponível antes da largada → bloqueio e pedido de nova seleção',
      passed,
      details: passed
        ? `PASS: Início bloqueado para jogo isAvailable=false com mensagem oficial.`
        : `FAIL: Não bloqueou: blocked=${blocked}, msg="${thrownMessage}"`,
      metrics: { blocked, thrownMessage },
    })
  } catch (err) {
    scenarios.push({
      scenarioId: 'TPID-03',
      scenarioName: 'Jogo ficou indisponível',
      passed: false,
      details: `CRASH: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // =========================================================================
  // TPID-04: plano usa alias (pil_XXXX) / inventário canônico (driver_XXXX)
  //          → resolver corretamente e montar o jogo selecionado
  // =========================================================================
  try {
    const aliasD1 = 'pil_0001' // alias legado
    const hardSet: PhysicalTyreSet = {
      id: 'set_hard_canon_01',
      compound: 'HARD',
      setNumber: 1,
      wearPct: 0,
      lifePct: 100,
      condition: 'NOVO',
      isAvailable: true,
      allocatedToDriverId: d1Canon, // inventário indexado com ID canônico
      allocatedToCarIndex: 1,
      lapsUsed: 0,
    }

    const confirmedPlan: RaceStrategyPlan = {
      eventId: 'evt_04',
      careerId: 'car_04',
      confirmedAt: new Date().toISOString(),
      drivers: [
        {
          driverId: aliasD1, // plano gravado com pil_0001
          driverName: 'Piloto Um',
          carIndex: 1,
          startingCompound: 'HARD',
          startingTyreSetId: 'set_hard_canon_01',
          paceMode: 'BALANCED',
          stints: [
            {
              stintIndex: 0,
              compound: 'HARD',
              tyreSetId: 'set_hard_canon_01',
              plannedStartLap: 1,
            },
          ],
        },
      ],
    }

    const state = initializeInteractiveRaceState(
      'car_04',
      'evt_04',
      mockCircuit,
      'SEED_TPID_04',
      createCompetitors(d1Canon, d2Canon),
      createStartingGrid(d1Canon, d2Canon),
      undefined,
      {
        confirmedPlan,
        inheritedTyreInventory: {
          [d1Canon]: [hardSet], // inventário salvo na chave canônica
        },
      },
    )

    const p1 = state.drivers.find((d) => d.carIndex === 1)
    const passed = p1?.currentTyreSetId === 'set_hard_canon_01' && p1?.currentCompound === 'HARD'

    scenarios.push({
      scenarioId: 'TPID-04',
      scenarioName:
        'Plano com alias pil_XXXX e inventário driver_XXXX → resolução canônica correta',
      passed,
      details: passed
        ? `PASS: Alias pil_0001 casou com inventário em driver_0001 e instalou 'set_hard_canon_01'.`
        : `FAIL: Falha de matching canônico: currentTyreSetId=${p1?.currentTyreSetId}`,
      metrics: {
        aliasDriverId: aliasD1,
        canonicalDriverId: d1Canon,
        installedTyreSetId: p1?.currentTyreSetId,
      },
    })
  } catch (err) {
    scenarios.push({
      scenarioId: 'TPID-04',
      scenarioName: 'Resolução canônica alias/canônico',
      passed: false,
      details: `CRASH: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // =========================================================================
  // TPID-05: IDs distintos de dois carros permanecem nos carros corretos (sem troca)
  // =========================================================================
  try {
    const c1Med2: PhysicalTyreSet = {
      id: 'c1_medium_2',
      compound: 'MEDIUM',
      setNumber: 2,
      wearPct: 0,
      lifePct: 100,
      condition: 'NOVO',
      isAvailable: true,
      allocatedToDriverId: d1Canon,
      allocatedToCarIndex: 1,
      lapsUsed: 0,
    }

    const c2Soft1: PhysicalTyreSet = {
      id: 'c2_soft_1',
      compound: 'SOFT',
      setNumber: 1,
      wearPct: 0,
      lifePct: 100,
      condition: 'NOVO',
      isAvailable: true,
      allocatedToDriverId: d2Canon,
      allocatedToCarIndex: 2,
      lapsUsed: 0,
    }

    const confirmedPlan: RaceStrategyPlan = {
      eventId: 'evt_05',
      careerId: 'car_05',
      confirmedAt: new Date().toISOString(),
      drivers: [
        {
          driverId: d1Canon,
          driverName: 'Piloto Um',
          carIndex: 1,
          startingCompound: 'MEDIUM',
          startingTyreSetId: 'c1_medium_2',
          paceMode: 'BALANCED',
          stints: [
            {
              stintIndex: 0,
              compound: 'MEDIUM',
              tyreSetId: 'c1_medium_2',
              plannedStartLap: 1,
            },
          ],
        },
        {
          driverId: d2Canon,
          driverName: 'Piloto Dois',
          carIndex: 2,
          startingCompound: 'SOFT',
          startingTyreSetId: 'c2_soft_1',
          paceMode: 'AGGRESSIVE',
          stints: [
            {
              stintIndex: 0,
              compound: 'SOFT',
              tyreSetId: 'c2_soft_1',
              plannedStartLap: 1,
            },
          ],
        },
      ],
    }

    const state = initializeInteractiveRaceState(
      'car_05',
      'evt_05',
      mockCircuit,
      'SEED_TPID_05',
      createCompetitors(d1Canon, d2Canon),
      createStartingGrid(d1Canon, d2Canon),
      undefined,
      {
        confirmedPlan,
        inheritedTyreInventory: {
          [d1Canon]: [c1Med2],
          [d2Canon]: [c2Soft1],
        },
      },
    )

    const p1 = state.drivers.find((d) => d.carIndex === 1)
    const p2 = state.drivers.find((d) => d.carIndex === 2)

    const passed =
      p1?.currentTyreSetId === 'c1_medium_2' &&
      p1?.currentCompound === 'MEDIUM' &&
      p2?.currentTyreSetId === 'c2_soft_1' &&
      p2?.currentCompound === 'SOFT'

    scenarios.push({
      scenarioId: 'TPID-05',
      scenarioName: 'Dois carros: C1=Medium #2 e C2=Soft #1 preservados sem contaminação cruzada',
      passed,
      details: passed
        ? `PASS: C1 tem 'c1_medium_2' e C2 tem 'c2_soft_1'. Independência total dos carros.`
        : `FAIL: Contaminação entre carros: C1=${p1?.currentTyreSetId}, C2=${p2?.currentTyreSetId}`,
      metrics: {
        car1Installed: p1?.currentTyreSetId,
        car2Installed: p2?.currentTyreSetId,
      },
    })
  } catch (err) {
    scenarios.push({
      scenarioId: 'TPID-05',
      scenarioName: 'Dois carros independentes',
      passed: false,
      details: `CRASH: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // =========================================================================
  // TPID-06: plano Sprint e plano GP com jogos diferentes → cada sessão usa apenas seu próprio ID
  // =========================================================================
  try {
    const sprintSoftSet: PhysicalTyreSet = {
      id: 'set_sprint_soft_01',
      compound: 'SOFT',
      setNumber: 1,
      wearPct: 0,
      lifePct: 100,
      condition: 'NOVO',
      isAvailable: true,
      allocatedToDriverId: d1Canon,
      allocatedToCarIndex: 1,
      lapsUsed: 0,
    }
    const gpHardSet: PhysicalTyreSet = {
      id: 'set_gp_hard_01',
      compound: 'HARD',
      setNumber: 1,
      wearPct: 0,
      lifePct: 100,
      condition: 'NOVO',
      isAvailable: true,
      allocatedToDriverId: d1Canon,
      allocatedToCarIndex: 1,
      lapsUsed: 0,
    }

    const sprintPlan: RaceStrategyPlan = {
      eventId: 'evt_06',
      careerId: 'car_06',
      confirmedAt: new Date().toISOString(),
      drivers: [
        {
          driverId: d1Canon,
          driverName: 'Piloto Um',
          carIndex: 1,
          startingCompound: 'SOFT',
          startingTyreSetId: 'set_sprint_soft_01',
          paceMode: 'AGGRESSIVE',
          stints: [
            {
              stintIndex: 0,
              compound: 'SOFT',
              tyreSetId: 'set_sprint_soft_01',
              plannedStartLap: 1,
            },
          ],
        },
      ],
    }

    const gpPlan: RaceStrategyPlan = {
      eventId: 'evt_06',
      careerId: 'car_06',
      confirmedAt: new Date().toISOString(),
      drivers: [
        {
          driverId: d1Canon,
          driverName: 'Piloto Um',
          carIndex: 1,
          startingCompound: 'HARD',
          startingTyreSetId: 'set_gp_hard_01',
          paceMode: 'CONSERVATIVE',
          stints: [
            {
              stintIndex: 0,
              compound: 'HARD',
              tyreSetId: 'set_gp_hard_01',
              plannedStartLap: 1,
            },
          ],
        },
      ],
    }

    // Inicializar Sprint com sprintPlan
    const sprintState = initializeInteractiveRaceState(
      'car_06',
      'evt_06',
      mockCircuit,
      'SEED_TPID_06_SPRINT',
      createCompetitors(d1Canon, d2Canon),
      createStartingGrid(d1Canon, d2Canon),
      undefined,
      {
        confirmedPlan: sprintPlan,
        inheritedTyreInventory: {
          [d1Canon]: [sprintSoftSet, gpHardSet],
        },
      },
      { isSprintRace: true },
    )

    // Inicializar GP com gpPlan
    const gpState = initializeInteractiveRaceState(
      'car_06',
      'evt_06',
      mockCircuit,
      'SEED_TPID_06_GP',
      createCompetitors(d1Canon, d2Canon),
      createStartingGrid(d1Canon, d2Canon),
      undefined,
      {
        confirmedPlan: gpPlan,
        inheritedTyreInventory: {
          [d1Canon]: [sprintSoftSet, gpHardSet],
        },
      },
      { isSprintRace: false },
    )

    const sprintP1 = sprintState.drivers.find((d) => d.carIndex === 1)
    const gpP1 = gpState.drivers.find((d) => d.carIndex === 1)

    const passed =
      sprintP1?.currentTyreSetId === 'set_sprint_soft_01' &&
      sprintP1?.currentCompound === 'SOFT' &&
      gpP1?.currentTyreSetId === 'set_gp_hard_01' &&
      gpP1?.currentCompound === 'HARD'

    scenarios.push({
      scenarioId: 'TPID-06',
      scenarioName: 'Sprint e GP usam estritamente seus próprios planos sem cruzar jogos',
      passed,
      details: passed
        ? `PASS: Sprint usou 'set_sprint_soft_01' e GP usou 'set_gp_hard_01'. Isolamento perfeito.`
        : `FAIL: Divergência entre Sprint e GP: sprintId=${sprintP1?.currentTyreSetId}, gpId=${gpP1?.currentTyreSetId}`,
      metrics: {
        sprintInstalledId: sprintP1?.currentTyreSetId,
        gpInstalledId: gpP1?.currentTyreSetId,
      },
    })
  } catch (err) {
    scenarios.push({
      scenarioId: 'TPID-06',
      scenarioName: 'Sprint vs GP',
      passed: false,
      details: `CRASH: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // =========================================================================
  // TPID-07: jogo escolhido a 38% vida (62% desgaste) → largada a 62% desgaste
  // =========================================================================
  try {
    const medUsed38: PhysicalTyreSet = {
      id: 'set_med_38_pct',
      compound: 'MEDIUM',
      setNumber: 1,
      wearPct: 62,
      lifePct: 38,
      condition: 'USADO',
      isAvailable: true,
      allocatedToDriverId: d1Canon,
      allocatedToCarIndex: 1,
      lapsUsed: 20,
    }

    const confirmedPlan: RaceStrategyPlan = {
      eventId: 'evt_07',
      careerId: 'car_07',
      confirmedAt: new Date().toISOString(),
      drivers: [
        {
          driverId: d1Canon,
          driverName: 'Piloto Um',
          carIndex: 1,
          startingCompound: 'MEDIUM',
          startingTyreSetId: 'set_med_38_pct',
          paceMode: 'BALANCED',
          stints: [
            {
              stintIndex: 0,
              compound: 'MEDIUM',
              tyreSetId: 'set_med_38_pct',
              plannedStartLap: 1,
            },
          ],
        },
      ],
    }

    const state = initializeInteractiveRaceState(
      'car_07',
      'evt_07',
      mockCircuit,
      'SEED_TPID_07',
      createCompetitors(d1Canon, d2Canon),
      createStartingGrid(d1Canon, d2Canon),
      undefined,
      {
        confirmedPlan,
        inheritedTyreInventory: {
          [d1Canon]: [medUsed38],
        },
      },
    )

    const p1 = state.drivers.find((d) => d.carIndex === 1)
    const passed = p1?.currentTyreSetId === 'set_med_38_pct' && p1?.tyreWearPct === 62

    scenarios.push({
      scenarioId: 'TPID-07',
      scenarioName: 'Jogo escolhido a 38% vida (62% desgaste) → estado inicial da corrida = 62%',
      passed,
      details: passed
        ? `PASS: tyreWearPct inicializado exatamente em ${p1?.tyreWearPct}% a partir do inventário persistido.`
        : `FAIL: Desgaste incorreto na largada: ${p1?.tyreWearPct}% (esperado: 62%)`,
      metrics: {
        expectedWearPct: 62,
        actualWearPct: p1?.tyreWearPct,
      },
    })
  } catch (err) {
    scenarios.push({
      scenarioId: 'TPID-07',
      scenarioName: 'Condição real do pneu',
      passed: false,
      details: `CRASH: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // =========================================================================
  // TPID-08: plano humano sem startingTyreSetId → bloquear e exigir seleção física
  // =========================================================================
  try {
    const med1: PhysicalTyreSet = {
      id: 'set_med_legacy_01',
      compound: 'MEDIUM',
      setNumber: 1,
      wearPct: 0,
      lifePct: 100,
      condition: 'NOVO',
      isAvailable: true,
      allocatedToDriverId: d1Canon,
      allocatedToCarIndex: 1,
      lapsUsed: 0,
    }

    const legacyPlan: RaceStrategyPlan = {
      eventId: 'evt_08',
      careerId: 'car_08',
      confirmedAt: new Date().toISOString(),
      drivers: [
        {
          driverId: d1Canon,
          driverName: 'Piloto Um',
          carIndex: 1,
          startingCompound: 'MEDIUM',
          paceMode: 'BALANCED',
          stints: [
            {
              stintIndex: 0,
              compound: 'MEDIUM',
              plannedStartLap: 1,
            },
          ],
        },
      ],
    }

    let blocked = false
    let thrownMessage = ''
    try {
      initializeInteractiveRaceState(
        'car_08',
        'evt_08',
        mockCircuit,
        'SEED_TPID_08',
        createCompetitors(d1Canon, d2Canon),
        createStartingGrid(d1Canon, d2Canon),
        undefined,
        {
          confirmedPlan: legacyPlan,
          inheritedTyreInventory: {
            [d1Canon]: [med1],
          },
        },
      )
    } catch (e) {
      blocked = true
      thrownMessage = e instanceof Error ? e.message : String(e)
    }

    const expectedMsg = 'Escolha o jogo de pneus que será utilizado na largada.'
    const passed = blocked && thrownMessage.includes(expectedMsg)

    scenarios.push({
      scenarioId: 'TPID-08',
      scenarioName: 'Plano humano sem startingTyreSetId → bloqueio com mensagem oficial',
      passed,
      details: passed
        ? `PASS: Início bloqueado e seleção física exigida com: "${thrownMessage}"`
        : `FAIL: Não bloqueou plano legado sem ID: blocked=${blocked}, msg="${thrownMessage}"`,
      metrics: { blocked, thrownMessage },
    })
  } catch (err) {
    scenarios.push({
      scenarioId: 'TPID-08',
      scenarioName: 'Plano sem ID físico',
      passed: false,
      details: `CRASH: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // =========================================================================
  // TPID-09: estratégia automática da IA continua funcionando sem modal
  // =========================================================================
  try {
    // Inicializar sessão sem confirmedPlan (simulação IA / modo automático)
    const aiState = initializeInteractiveRaceState(
      'car_09',
      'evt_09',
      mockCircuit,
      'SEED_TPID_09',
      createCompetitors(d1Canon, d2Canon),
      createStartingGrid(d1Canon, d2Canon),
      undefined,
      undefined, // sem confirmedPlan
    )

    const aiDriver = aiState.drivers.find((d) => !d.isPlayerTeam)
    const passed =
      Boolean(aiState) &&
      aiState.drivers.length === 3 &&
      Boolean(aiDriver?.currentCompound) &&
      aiDriver?.status === 'FINISHED'

    scenarios.push({
      scenarioId: 'TPID-09',
      scenarioName: 'Estratégia automática da IA continua operando normalmente sem bloqueio',
      passed,
      details: passed
        ? `PASS: IA alocada com composto '${aiDriver?.currentCompound}', sessão pronta.`
        : `FAIL: IA falhou na inicialização automática`,
      metrics: {
        aiCompound: aiDriver?.currentCompound,
        totalDrivers: aiState.drivers.length,
      },
    })
  } catch (err) {
    scenarios.push({
      scenarioId: 'TPID-09',
      scenarioName: 'Estratégia IA automática',
      passed: false,
      details: `CRASH: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // =========================================================================
  // TPID-10: Plano MEDIUM confirmado pelo jogador → largada em MEDIUM garantida sem sorteio
  // =========================================================================
  try {
    const medSet: PhysicalTyreSet = {
      id: 'set_med_bortoleto',
      compound: 'MEDIUM',
      setNumber: 1,
      wearPct: 0,
      lifePct: 100,
      condition: 'NOVO',
      isAvailable: true,
      allocatedToDriverId: d1Canon,
      allocatedToCarIndex: 1,
      lapsUsed: 0,
    }

    const confirmedPlan: RaceStrategyPlan = {
      eventId: 'evt_10',
      careerId: 'car_10',
      confirmedAt: new Date().toISOString(),
      drivers: [
        {
          driverId: d1Canon,
          driverName: 'Piloto Um',
          carIndex: 1,
          startingCompound: 'MEDIUM',
          startingTyreSetId: 'set_med_bortoleto',
          paceMode: 'BALANCED',
          stints: [
            {
              stintIndex: 0,
              compound: 'MEDIUM',
              tyreSetId: 'set_med_bortoleto',
              plannedStartLap: 1,
            },
          ],
        },
      ],
    }

    // Mesmo com seed desfavorável e posição no Top 5 (onde antes havia sorteio SOFT/MEDIUM)
    const state = initializeInteractiveRaceState(
      'car_10',
      'evt_10',
      mockCircuit,
      'SEED_TPID_10_BORT_LAW',
      createCompetitors(d1Canon, d2Canon),
      createStartingGrid(d1Canon, d2Canon),
      undefined,
      {
        confirmedPlan,
        inheritedTyreInventory: {
          [d1Canon]: [medSet],
        },
      },
    )

    const p1 = state.drivers.find((d) => d.driverId === d1Canon)
    const passed =
      p1?.currentCompound === 'MEDIUM' &&
      p1?.currentTyreSetId === 'set_med_bortoleto' &&
      p1?.tyresUsed.includes('MEDIUM') &&
      !p1?.tyresUsed.includes('SOFT')

    scenarios.push({
      scenarioId: 'TPID-10',
      scenarioName:
        'Plano MEDIUM confirmado → largada MEDIUM garantida sem cair em sorteio SOFT/MEDIUM',
      passed,
      details: passed
        ? `PASS: P1 largou exatamente com composto '${p1?.currentCompound}' e conjunto '${p1?.currentTyreSetId}'`
        : `FAIL: P1 largou com composto inesperado: '${p1?.currentCompound}'`,
      metrics: {
        compound: p1?.currentCompound,
        tyreSetId: p1?.currentTyreSetId,
        tyresUsed: p1?.tyresUsed,
      },
    })
  } catch (err) {
    scenarios.push({
      scenarioId: 'TPID-10',
      scenarioName: 'Plano MEDIUM confirmado → largada MEDIUM garantida',
      passed: false,
      details: `CRASH: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // =========================================================================
  // TPID-11: Plano sem casamento com o piloto do jogador → bloqueio explícito (sem sorteio)
  // =========================================================================
  try {
    const medSet: PhysicalTyreSet = {
      id: 'set_med_orphan',
      compound: 'MEDIUM',
      setNumber: 1,
      wearPct: 0,
      lifePct: 100,
      condition: 'NOVO',
      isAvailable: true,
      allocatedToDriverId: 'driver_outro_desconhecido',
      allocatedToCarIndex: 1,
      lapsUsed: 0,
    }

    // Plano confirmado existe, mas aponta para outro piloto que não casa nem por driverId nem por carIndex
    const unmatchablePlan: RaceStrategyPlan = {
      eventId: 'evt_11',
      careerId: 'car_11',
      confirmedAt: new Date().toISOString(),
      drivers: [
        {
          carIndex: 99 as any,
          driverId: 'pil_ghost_9999',
          driverName: 'Piloto Fantasma',
          startingCompound: 'MEDIUM',
          startingTyreSetId: 'set_med_orphan',
          paceMode: 'BALANCED',
          stints: [
            {
              stintIndex: 0,
              compound: 'MEDIUM',
              tyreSetId: 'set_med_orphan',
              plannedStartLap: 1,
            },
          ],
        },
      ],
    }

    let blocked = false
    let thrownMessage = ''
    try {
      initializeInteractiveRaceState(
        'car_11',
        'evt_11',
        mockCircuit,
        'SEED_TPID_11_UNMATCHED',
        createCompetitors(d1Canon, d2Canon),
        createStartingGrid(d1Canon, d2Canon),
        undefined,
        {
          confirmedPlan: unmatchablePlan,
          inheritedTyreInventory: {
            [d1Canon]: [medSet],
          },
        },
      )
    } catch (e) {
      blocked = true
      thrownMessage = e instanceof Error ? e.message : String(e)
    }

    const passed =
      blocked &&
      (thrownMessage.includes('Plano de estratégia não encontrado') ||
        thrownMessage.includes('Escolha o jogo de pneus'))

    scenarios.push({
      scenarioId: 'TPID-11',
      scenarioName:
        'Plano sem casamento canônico com piloto do jogador → bloqueio da largada, nunca sorteio',
      passed,
      details: passed
        ? `PASS: Largada bloqueada com sucesso: "${thrownMessage}"`
        : `FAIL: Não bloqueou largada de piloto sem matching (blocked=${blocked}, msg="${thrownMessage}")`,
      metrics: { blocked, thrownMessage },
    })
  } catch (err) {
    scenarios.push({
      scenarioId: 'TPID-11',
      scenarioName: 'Plano sem casamento canônico → bloqueio',
      passed: false,
      details: `CRASH: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  const checksPassed = scenarios.filter((s) => s.passed).length
  const totalChecks = scenarios.length
  const allPassed = checksPassed === totalChecks

  logs.push(`Final da bateria: ${checksPassed}/${totalChecks} cenários aprovados.`)

  return {
    suiteName: 'TYRE-PLAN-ID-01: Validação Final do Jogo Físico de Largada',
    version: 'v0.0.285',
    timestamp: new Date().toISOString(),
    passed: allPassed,
    checksPassed,
    totalChecks,
    scenarios,
    logs,
  }
}
