/**
 * isolatedTyreStartBugTests.ts
 * Suíte de testes isolados para TYRE-START-BUG-01 (TSB-01 a TSB-12).
 *
 * Cobertura de cenários:
 * TSB-01: Carro 1 HARD confirmado larga HARD (não MEDIUM)
 * TSB-02: Carro 2 HARD confirmado larga HARD (não MEDIUM)
 * TSB-03: HARD/HARD usa dois jogos físicos independentes
 * TSB-04: HARD/SOFT preserva decisão individual por carro
 * TSB-05: Setup default da página (SOFT/MEDIUM) não sobrescreve plano confirmado
 * TSB-06: startingTyreSetId resolve no piloto canônico correto
 * TSB-07: Jogo do Carro 1 não pode ser usado pelo Carro 2 (isolamento estrito)
 * TSB-08: Jogo indisponível bloqueia largada com exceção descritiva
 * TSB-09: Erro de validação não cai em MEDIUM default
 * TSB-10: Mensagem de revisão é exibida exatamente
 * TSB-11: Reload/restauração não altera composto inicial
 * TSB-12: Inventário não duplica consumo nem desgaste na inicialização
 */

import { initializeInteractiveRaceState as initInteractiveStateOriginal } from '../services/raceInteractiveEngine'
import type {
  DriverRaceStrategyPlan,
  PhysicalTyreSet,
  RaceStrategyPlan,
} from '../services/raceInteractiveModel'
import { Circuit, circuits } from './game'

export type StrategyPlanRecord =
  | RaceStrategyPlan
  | {
      eventId: string
      careerId?: string
      confirmedAt?: string
      updatedAt?: string
      drivers: DriverRaceStrategyPlan[]
      [key: string]: unknown
    }

export interface StartingGridEntry {
  driverId: string
  driverName: string
  driverShort: string
  teamId?: string
  teamName: string
  position: number
  carIndex?: 1 | 2
  isPlayerTeam: boolean
  [key: string]: unknown
}

const initializeInteractiveRaceState = (
  careerId: string,
  eventId: string,
  circuit: Circuit,
  seed: string | number,
  competitors: any[],
  startingGrid: any[],
  playerSetups?: any,
  strategy?: any,
  options?: any,
) => {
  const effectiveCompetitors = competitors && competitors.length > 0 ? competitors : startingGrid
  return initInteractiveStateOriginal(
    careerId,
    eventId,
    circuit,
    String(seed),
    effectiveCompetitors,
    startingGrid,
    playerSetups,
    strategy,
    options,
  )
}

export interface ScenarioResult {
  scenarioId: string
  scenarioName: string
  passed: boolean
  details: string
  metrics?: Record<string, unknown>
}

export interface TyreStartBugTestReport {
  suiteName: string
  version: string
  timestamp: string
  totalChecks: number
  checksPassed: number
  passed: boolean
  scenarios: ScenarioResult[]
}

const mockCircuit: Circuit =
  circuits.find((c) => c.id === 'circuit_monza' || c.nome.includes('Monza')) || circuits[0]!

function makeMockGrid(): StartingGridEntry[] {
  return [
    {
      driverId: 'driver_verstappen',
      driverName: 'Max Verstappen',
      driverShort: 'VER',
      teamId: 'team_redbull',
      teamName: 'Red Bull Racing',
      position: 1,
      isPlayerTeam: false,
    },
    {
      driverId: 'driver_hulkenberg',
      driverName: 'Nico Hülkenberg',
      driverShort: 'HUL',
      teamId: 'team_audi',
      teamName: 'Audi F1 Team',
      position: 2,
      carIndex: 1,
      isPlayerTeam: true,
    },
    {
      driverId: 'driver_bortoleto',
      driverName: 'Gabriel Bortoleto',
      driverShort: 'BOR',
      teamId: 'team_audi',
      teamName: 'Audi F1 Team',
      position: 3,
      carIndex: 2,
      isPlayerTeam: true,
    },
  ]
}

function makeMockInventory(): Record<string, PhysicalTyreSet[]> {
  return {
    driver_hulkenberg: [
      {
        id: 'tyre_set_hul_h1',
        compound: 'HARD',
        isNew: true,
        wearPct: 0,
        lapsUsed: 0,
        isAvailable: true,
        allocatedToDriverId: 'driver_hulkenberg',
        allocatedToCarIndex: 1,
      },
      {
        id: 'tyre_set_hul_m1',
        compound: 'MEDIUM',
        isNew: true,
        wearPct: 0,
        lapsUsed: 0,
        isAvailable: true,
        allocatedToDriverId: 'driver_hulkenberg',
        allocatedToCarIndex: 1,
      },
      {
        id: 'tyre_set_hul_s1',
        compound: 'SOFT',
        isNew: true,
        wearPct: 0,
        lapsUsed: 0,
        isAvailable: true,
        allocatedToDriverId: 'driver_hulkenberg',
        allocatedToCarIndex: 1,
      },
    ],
    driver_bortoleto: [
      {
        id: 'tyre_set_bor_h1',
        compound: 'HARD',
        isNew: true,
        wearPct: 0,
        lapsUsed: 0,
        isAvailable: true,
        allocatedToDriverId: 'driver_bortoleto',
        allocatedToCarIndex: 2,
      },
      {
        id: 'tyre_set_bor_m1',
        compound: 'MEDIUM',
        isNew: true,
        wearPct: 0,
        lapsUsed: 0,
        isAvailable: true,
        allocatedToDriverId: 'driver_bortoleto',
        allocatedToCarIndex: 2,
      },
      {
        id: 'tyre_set_bor_s1',
        compound: 'SOFT',
        isNew: true,
        wearPct: 0,
        lapsUsed: 0,
        isAvailable: true,
        allocatedToDriverId: 'driver_bortoleto',
        allocatedToCarIndex: 2,
      },
    ],
  }
}

export function executeTyreStartBugTestSuite(): TyreStartBugTestReport {
  const scenarios: ScenarioResult[] = []

  const defaultPageSetups = {
    car1: {
      startingTyre: 'SOFT' as const,
      secondTyre: 'MEDIUM' as const,
      plannedStopLap: 15,
      aggression: 'BALANCED' as const,
    },
    car2: {
      startingTyre: 'MEDIUM' as const,
      secondTyre: 'HARD' as const,
      plannedStopLap: 22,
      aggression: 'BALANCED' as const,
    },
  }

  // TSB-01: Carro 1 HARD confirmado larga HARD
  try {
    const inv = makeMockInventory()
    const planHul: DriverRaceStrategyPlan = {
      driverId: 'driver_hulkenberg',
      carIndex: 1,
      paceMode: 'BALANCED',
      startingCompound: 'HARD',
      startingTyreSetId: 'tyre_set_hul_h1',
      totalStints: 2,
      stints: [
        {
          stintIndex: 0,
          compound: 'HARD',
          plannedStartLap: 0,
          plannedLaps: 25,
          paceMode: 'BALANCED',
          tyreSetId: 'tyre_set_hul_h1',
        },
        {
          stintIndex: 1,
          compound: 'MEDIUM',
          plannedStartLap: 25,
          plannedLaps: 28,
          paceMode: 'BALANCED',
          tyreSetId: 'tyre_set_hul_m1',
        },
      ],
    }
    const planBor: DriverRaceStrategyPlan = {
      driverId: 'driver_bortoleto',
      carIndex: 2,
      paceMode: 'BALANCED',
      startingCompound: 'HARD',
      startingTyreSetId: 'tyre_set_bor_h1',
      totalStints: 2,
      stints: [
        {
          stintIndex: 0,
          compound: 'HARD',
          plannedStartLap: 0,
          plannedLaps: 25,
          paceMode: 'BALANCED',
          tyreSetId: 'tyre_set_bor_h1',
        },
        {
          stintIndex: 1,
          compound: 'MEDIUM',
          plannedStartLap: 25,
          plannedLaps: 28,
          paceMode: 'BALANCED',
          tyreSetId: 'tyre_set_bor_m1',
        },
      ],
    }
    const confirmedPlan: StrategyPlanRecord = {
      eventId: 'event_01',
      updatedAt: new Date().toISOString(),
      drivers: [planHul, planBor],
    }

    const state = initializeInteractiveRaceState(
      'car_01',
      'event_01',
      mockCircuit,
      123,
      [],
      makeMockGrid(),
      defaultPageSetups,
      {
        confirmedPlan,
        inheritedTyreInventory: inv,
      },
    )

    const c1 = state.drivers.find((d) => d.driverId === 'driver_hulkenberg')
    const pass = c1?.currentCompound === 'HARD' && c1?.currentTyreSetId === 'tyre_set_hul_h1'
    scenarios.push({
      scenarioId: 'TSB-01',
      scenarioName: 'Carro 1 com plano HARD confirmado larga rigorosamente com HARD',
      passed: Boolean(pass),
      details: pass
        ? `Carro 1 largou com ${c1?.currentCompound} e jogo ${c1?.currentTyreSetId}.`
        : `FALHA: esperado HARD, obtido ${c1?.currentCompound}.`,
      metrics: { compound: c1?.currentCompound, setId: c1?.currentTyreSetId },
    })
  } catch (err) {
    scenarios.push({
      scenarioId: 'TSB-01',
      scenarioName: 'Carro 1 com plano HARD confirmado larga rigorosamente com HARD',
      passed: false,
      details: `Exceção inesperada: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // TSB-02: Carro 2 HARD confirmado larga HARD
  try {
    const inv = makeMockInventory()
    const planHul: DriverRaceStrategyPlan = {
      driverId: 'driver_hulkenberg',
      carIndex: 1,
      paceMode: 'BALANCED',
      startingCompound: 'HARD',
      startingTyreSetId: 'tyre_set_hul_h1',
      totalStints: 1,
      stints: [
        {
          stintIndex: 0,
          compound: 'HARD',
          plannedStartLap: 0,
          plannedLaps: 53,
          paceMode: 'BALANCED',
          tyreSetId: 'tyre_set_hul_h1',
        },
      ],
    }
    const planBor: DriverRaceStrategyPlan = {
      driverId: 'driver_bortoleto',
      carIndex: 2,
      paceMode: 'BALANCED',
      startingCompound: 'HARD',
      startingTyreSetId: 'tyre_set_bor_h1',
      totalStints: 1,
      stints: [
        {
          stintIndex: 0,
          compound: 'HARD',
          plannedStartLap: 0,
          plannedLaps: 53,
          paceMode: 'BALANCED',
          tyreSetId: 'tyre_set_bor_h1',
        },
      ],
    }
    const confirmedPlan: StrategyPlanRecord = {
      eventId: 'event_01',
      updatedAt: new Date().toISOString(),
      drivers: [planHul, planBor],
    }

    const state = initializeInteractiveRaceState(
      'car_01',
      'event_01',
      mockCircuit,
      123,
      [],
      makeMockGrid(),
      defaultPageSetups,
      {
        confirmedPlan,
        inheritedTyreInventory: inv,
      },
    )

    const c2 = state.drivers.find((d) => d.driverId === 'driver_bortoleto')
    const pass = c2?.currentCompound === 'HARD' && c2?.currentTyreSetId === 'tyre_set_bor_h1'
    scenarios.push({
      scenarioId: 'TSB-02',
      scenarioName:
        'Carro 2 com plano HARD confirmado larga rigorosamente com HARD (não MEDIUM default)',
      passed: Boolean(pass),
      details: pass
        ? `Carro 2 largou com ${c2?.currentCompound} e jogo ${c2?.currentTyreSetId}.`
        : `FALHA: esperado HARD, obtido ${c2?.currentCompound}.`,
      metrics: { compound: c2?.currentCompound, setId: c2?.currentTyreSetId },
    })
  } catch (err) {
    scenarios.push({
      scenarioId: 'TSB-02',
      scenarioName: 'Carro 2 com plano HARD confirmado larga rigorosamente com HARD',
      passed: false,
      details: `Exceção inesperada: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // TSB-03: HARD/HARD usa dois jogos físicos independentes
  try {
    const inv = makeMockInventory()
    const confirmedPlan: StrategyPlanRecord = {
      eventId: 'event_01',
      updatedAt: new Date().toISOString(),
      drivers: [
        {
          driverId: 'driver_hulkenberg',
          carIndex: 1,
          paceMode: 'BALANCED',
          startingCompound: 'HARD',
          startingTyreSetId: 'tyre_set_hul_h1',
          totalStints: 1,
          stints: [
            {
              stintIndex: 0,
              compound: 'HARD',
              plannedStartLap: 0,
              plannedLaps: 53,
              paceMode: 'BALANCED',
              tyreSetId: 'tyre_set_hul_h1',
            },
          ],
        },
        {
          driverId: 'driver_bortoleto',
          carIndex: 2,
          paceMode: 'BALANCED',
          startingCompound: 'HARD',
          startingTyreSetId: 'tyre_set_bor_h1',
          totalStints: 1,
          stints: [
            {
              stintIndex: 0,
              compound: 'HARD',
              plannedStartLap: 0,
              plannedLaps: 53,
              paceMode: 'BALANCED',
              tyreSetId: 'tyre_set_bor_h1',
            },
          ],
        },
      ],
    }

    const state = initializeInteractiveRaceState(
      'car_01',
      'event_01',
      mockCircuit,
      123,
      [],
      makeMockGrid(),
      defaultPageSetups,
      {
        confirmedPlan,
        inheritedTyreInventory: inv,
      },
    )

    const c1 = state.drivers.find((d) => d.driverId === 'driver_hulkenberg')
    const c2 = state.drivers.find((d) => d.driverId === 'driver_bortoleto')

    const pass =
      c1?.currentTyreSetId === 'tyre_set_hul_h1' &&
      c2?.currentTyreSetId === 'tyre_set_bor_h1' &&
      (c1?.currentTyreSetId as string) !== (c2?.currentTyreSetId as string)
    scenarios.push({
      scenarioId: 'TSB-03',
      scenarioName: 'Estratégia HARD/HARD utiliza dois conjuntos físicos independentes',
      passed: Boolean(pass),
      details: pass
        ? `Jogos físicos independentes: Carro 1=${c1?.currentTyreSetId}, Carro 2=${c2?.currentTyreSetId}.`
        : `FALHA: conjuntos colidiram ou não foram aplicados.`,
      metrics: { c1Set: c1?.currentTyreSetId, c2Set: c2?.currentTyreSetId },
    })
  } catch (err) {
    scenarios.push({
      scenarioId: 'TSB-03',
      scenarioName: 'Estratégia HARD/HARD utiliza dois conjuntos físicos independentes',
      passed: false,
      details: `Exceção inesperada: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // TSB-04: HARD/SOFT preserva decisão individual por carro
  try {
    const inv = makeMockInventory()
    const confirmedPlan: StrategyPlanRecord = {
      eventId: 'event_01',
      updatedAt: new Date().toISOString(),
      drivers: [
        {
          driverId: 'driver_hulkenberg',
          carIndex: 1,
          paceMode: 'BALANCED',
          startingCompound: 'HARD',
          startingTyreSetId: 'tyre_set_hul_h1',
          totalStints: 1,
          stints: [
            {
              stintIndex: 0,
              compound: 'HARD',
              plannedStartLap: 0,
              plannedLaps: 53,
              paceMode: 'BALANCED',
              tyreSetId: 'tyre_set_hul_h1',
            },
          ],
        },
        {
          driverId: 'driver_bortoleto',
          carIndex: 2,
          paceMode: 'BALANCED',
          startingCompound: 'SOFT',
          startingTyreSetId: 'tyre_set_bor_s1',
          totalStints: 1,
          stints: [
            {
              stintIndex: 0,
              compound: 'SOFT',
              plannedStartLap: 0,
              plannedLaps: 53,
              paceMode: 'BALANCED',
              tyreSetId: 'tyre_set_bor_s1',
            },
          ],
        },
      ],
    }

    const state = initializeInteractiveRaceState(
      'car_01',
      'event_01',
      mockCircuit,
      123,
      [],
      makeMockGrid(),
      defaultPageSetups,
      {
        confirmedPlan,
        inheritedTyreInventory: inv,
      },
    )

    const c1 = state.drivers.find((d) => d.driverId === 'driver_hulkenberg')
    const c2 = state.drivers.find((d) => d.driverId === 'driver_bortoleto')

    const pass = c1?.currentCompound === 'HARD' && c2?.currentCompound === 'SOFT'
    scenarios.push({
      scenarioId: 'TSB-04',
      scenarioName: 'Estratégia HARD/SOFT preserva compostos individuais de cada carro',
      passed: Boolean(pass),
      details: pass
        ? `Carro 1=${c1?.currentCompound}, Carro 2=${c2?.currentCompound}.`
        : `FALHA: esperado HARD e SOFT, obtido ${c1?.currentCompound} e ${c2?.currentCompound}.`,
      metrics: { c1Compound: c1?.currentCompound, c2Compound: c2?.currentCompound },
    })
  } catch (err) {
    scenarios.push({
      scenarioId: 'TSB-04',
      scenarioName: 'Estratégia HARD/SOFT preserva compostos individuais de cada carro',
      passed: false,
      details: `Exceção inesperada: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // TSB-05: Setup default da página não sobrescreve plano confirmado
  try {
    const inv = makeMockInventory()
    const oppositePageSetups = {
      car1: {
        startingTyre: 'SOFT' as const,
        secondTyre: 'MEDIUM' as const,
        plannedStopLap: 15,
        aggression: 'BALANCED' as const,
      },
      car2: {
        startingTyre: 'MEDIUM' as const,
        secondTyre: 'HARD' as const,
        plannedStopLap: 22,
        aggression: 'BALANCED' as const,
      },
    }

    const confirmedPlan: StrategyPlanRecord = {
      eventId: 'event_01',
      updatedAt: new Date().toISOString(),
      drivers: [
        {
          driverId: 'driver_hulkenberg',
          carIndex: 1,
          paceMode: 'BALANCED',
          startingCompound: 'HARD',
          startingTyreSetId: 'tyre_set_hul_h1',
          totalStints: 1,
          stints: [
            {
              stintIndex: 0,
              compound: 'HARD',
              plannedStartLap: 0,
              plannedLaps: 53,
              paceMode: 'BALANCED',
              tyreSetId: 'tyre_set_hul_h1',
            },
          ],
        },
        {
          driverId: 'driver_bortoleto',
          carIndex: 2,
          paceMode: 'BALANCED',
          startingCompound: 'HARD',
          startingTyreSetId: 'tyre_set_bor_h1',
          totalStints: 1,
          stints: [
            {
              stintIndex: 0,
              compound: 'HARD',
              plannedStartLap: 0,
              plannedLaps: 53,
              paceMode: 'BALANCED',
              tyreSetId: 'tyre_set_bor_h1',
            },
          ],
        },
      ],
    }

    const state = initializeInteractiveRaceState(
      'car_01',
      'event_01',
      mockCircuit,
      123,
      [],
      makeMockGrid(),
      oppositePageSetups,
      {
        confirmedPlan,
        inheritedTyreInventory: inv,
      },
    )

    const c1 = state.drivers.find((d) => d.driverId === 'driver_hulkenberg')
    const c2 = state.drivers.find((d) => d.driverId === 'driver_bortoleto')

    const pass = c1?.currentCompound === 'HARD' && c2?.currentCompound === 'HARD'
    scenarios.push({
      scenarioId: 'TSB-05',
      scenarioName:
        'Setup default da página (SOFT/MEDIUM) não sobrescreve plano confirmado HARD/HARD',
      passed: Boolean(pass),
      details: pass
        ? `Ambos os carros largaram com HARD apesar do default da página ser SOFT/MEDIUM.`
        : `FALHA: default sobrescreveu o plano confirmado.`,
      metrics: { c1: c1?.currentCompound, c2: c2?.currentCompound },
    })
  } catch (err) {
    scenarios.push({
      scenarioId: 'TSB-05',
      scenarioName: 'Setup default da página não sobrescreve plano confirmado',
      passed: false,
      details: `Exceção inesperada: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // TSB-06: startingTyreSetId resolve no piloto canônico correto
  try {
    const inv = makeMockInventory()
    const confirmedPlan: StrategyPlanRecord = {
      eventId: 'event_01',
      updatedAt: new Date().toISOString(),
      drivers: [
        {
          // Testando com alias legado pil_hulkenberg que canoniza para driver_hulkenberg
          driverId: 'pil_hulkenberg',
          carIndex: 1,
          paceMode: 'BALANCED',
          startingCompound: 'HARD',
          startingTyreSetId: 'tyre_set_hul_h1',
          totalStints: 1,
          stints: [
            {
              stintIndex: 0,
              compound: 'HARD',
              plannedStartLap: 0,
              plannedLaps: 53,
              paceMode: 'BALANCED',
              tyreSetId: 'tyre_set_hul_h1',
            },
          ],
        },
        {
          driverId: 'driver_bortoleto',
          carIndex: 2,
          paceMode: 'BALANCED',
          startingCompound: 'HARD',
          startingTyreSetId: 'tyre_set_bor_h1',
          totalStints: 1,
          stints: [
            {
              stintIndex: 0,
              compound: 'HARD',
              plannedStartLap: 0,
              plannedLaps: 53,
              paceMode: 'BALANCED',
              tyreSetId: 'tyre_set_bor_h1',
            },
          ],
        },
      ],
    }

    const state = initializeInteractiveRaceState(
      'car_01',
      'event_01',
      mockCircuit,
      123,
      [],
      makeMockGrid(),
      defaultPageSetups,
      {
        confirmedPlan,
        inheritedTyreInventory: inv,
      },
    )

    const c1 = state.drivers.find((d) => d.driverId === 'driver_hulkenberg')
    const pass = c1?.currentCompound === 'HARD' && c1?.currentTyreSetId === 'tyre_set_hul_h1'
    scenarios.push({
      scenarioId: 'TSB-06',
      scenarioName: 'startingTyreSetId resolve no piloto canônico correto (findCanonicalDriver)',
      passed: Boolean(pass),
      details: pass
        ? `Piloto legado pil_hulkenberg casado com driver_hulkenberg; jogo ${c1?.currentTyreSetId}.`
        : `FALHA: resolução canônica falhou.`,
    })
  } catch (err) {
    scenarios.push({
      scenarioId: 'TSB-06',
      scenarioName: 'startingTyreSetId resolve no piloto canônico correto',
      passed: false,
      details: `Exceção inesperada: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // TSB-07: Jogo do Carro 1 não pode ser usado pelo Carro 2
  try {
    const inv = makeMockInventory()
    const crossCarPlan: StrategyPlanRecord = {
      eventId: 'event_01',
      updatedAt: new Date().toISOString(),
      drivers: [
        {
          driverId: 'driver_hulkenberg',
          carIndex: 1,
          paceMode: 'BALANCED',
          startingCompound: 'HARD',
          startingTyreSetId: 'tyre_set_hul_h1',
          totalStints: 1,
          stints: [
            {
              stintIndex: 0,
              compound: 'HARD',
              plannedStartLap: 0,
              plannedLaps: 53,
              paceMode: 'BALANCED',
              tyreSetId: 'tyre_set_hul_h1',
            },
          ],
        },
        {
          driverId: 'driver_bortoleto',
          carIndex: 2,
          paceMode: 'BALANCED',
          startingCompound: 'HARD',
          // TENTATIVA DE USAR O JOGO DO CARRO 1 NO CARRO 2
          startingTyreSetId: 'tyre_set_hul_h1',
          totalStints: 1,
          stints: [
            {
              stintIndex: 0,
              compound: 'HARD',
              plannedStartLap: 0,
              plannedLaps: 53,
              paceMode: 'BALANCED',
              tyreSetId: 'tyre_set_hul_h1',
            },
          ],
        },
      ],
    }

    let threw = false
    let errMsg = ''
    try {
      initializeInteractiveRaceState(
        'car_01',
        'event_01',
        mockCircuit,
        123,
        [],
        makeMockGrid(),
        defaultPageSetups,
        {
          confirmedPlan: crossCarPlan,
          inheritedTyreInventory: inv,
        },
      )
    } catch (e) {
      threw = true
      errMsg = e instanceof Error ? e.message : String(e)
    }

    scenarios.push({
      scenarioId: 'TSB-07',
      scenarioName:
        'Jogo alocado ao Carro 1 não pode ser usado pelo Carro 2 (isolamento por carro)',
      passed: threw && errMsg.includes('não está mais disponível'),
      details: threw
        ? `Bloqueado com sucesso: "${errMsg}".`
        : 'FALHA: o motor permitiu cruzar o jogo do Carro 1 para o Carro 2.',
    })
  } catch (err) {
    scenarios.push({
      scenarioId: 'TSB-07',
      scenarioName: 'Jogo do Carro 1 não pode ser usado pelo Carro 2',
      passed: false,
      details: `Exceção inesperada: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // TSB-08: Jogo indisponível bloqueia largada com exceção descritiva
  try {
    const inv = makeMockInventory()
    // Marca o jogo como indisponível
    inv.driver_hulkenberg[0].isAvailable = false

    const plan: StrategyPlanRecord = {
      eventId: 'event_01',
      updatedAt: new Date().toISOString(),
      drivers: [
        {
          driverId: 'driver_hulkenberg',
          carIndex: 1,
          paceMode: 'BALANCED',
          startingCompound: 'HARD',
          startingTyreSetId: 'tyre_set_hul_h1',
          totalStints: 1,
          stints: [
            {
              stintIndex: 0,
              compound: 'HARD',
              plannedStartLap: 0,
              plannedLaps: 53,
              paceMode: 'BALANCED',
              tyreSetId: 'tyre_set_hul_h1',
            },
          ],
        },
        {
          driverId: 'driver_bortoleto',
          carIndex: 2,
          paceMode: 'BALANCED',
          startingCompound: 'HARD',
          startingTyreSetId: 'tyre_set_bor_h1',
          totalStints: 1,
          stints: [
            {
              stintIndex: 0,
              compound: 'HARD',
              plannedStartLap: 0,
              plannedLaps: 53,
              paceMode: 'BALANCED',
              tyreSetId: 'tyre_set_bor_h1',
            },
          ],
        },
      ],
    }

    let threw = false
    let errMsg = ''
    try {
      initializeInteractiveRaceState(
        'car_01',
        'event_01',
        mockCircuit,
        123,
        [],
        makeMockGrid(),
        defaultPageSetups,
        {
          confirmedPlan: plan,
          inheritedTyreInventory: inv,
        },
      )
    } catch (e) {
      threw = true
      errMsg = e instanceof Error ? e.message : String(e)
    }

    scenarios.push({
      scenarioId: 'TSB-08',
      scenarioName: 'Jogo de pneu indisponível bloqueia largada lançando erro de validação',
      passed: threw,
      details: threw
        ? `Lançou erro de validação: "${errMsg}".`
        : 'FALHA: largou mesmo com jogo indisponível.',
    })
  } catch (err) {
    scenarios.push({
      scenarioId: 'TSB-08',
      scenarioName: 'Jogo de pneu indisponível bloqueia largada',
      passed: false,
      details: `Exceção inesperada: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // TSB-09: Erro de validação não cai em MEDIUM default
  try {
    const inv = makeMockInventory()
    delete (inv as Record<string, unknown>).driver_hulkenberg

    const plan: StrategyPlanRecord = {
      eventId: 'event_01',
      updatedAt: new Date().toISOString(),
      drivers: [
        {
          driverId: 'driver_hulkenberg',
          carIndex: 1,
          paceMode: 'BALANCED',
          startingCompound: 'HARD',
          startingTyreSetId: 'tyre_set_hul_h1',
          totalStints: 1,
          stints: [
            {
              stintIndex: 0,
              compound: 'HARD',
              plannedStartLap: 0,
              plannedLaps: 53,
              paceMode: 'BALANCED',
              tyreSetId: 'tyre_set_hul_h1',
            },
          ],
        },
        {
          driverId: 'driver_bortoleto',
          carIndex: 2,
          paceMode: 'BALANCED',
          startingCompound: 'HARD',
          startingTyreSetId: 'tyre_set_bor_h1',
          totalStints: 1,
          stints: [
            {
              stintIndex: 0,
              compound: 'HARD',
              plannedStartLap: 0,
              plannedLaps: 53,
              paceMode: 'BALANCED',
              tyreSetId: 'tyre_set_bor_h1',
            },
          ],
        },
      ],
    }

    let threw = false
    try {
      initializeInteractiveRaceState(
        'car_01',
        'event_01',
        mockCircuit,
        123,
        [],
        makeMockGrid(),
        defaultPageSetups,
        {
          confirmedPlan: plan,
          inheritedTyreInventory: inv,
        },
      )
    } catch {
      threw = true
    }

    scenarios.push({
      scenarioId: 'TSB-09',
      scenarioName: 'Erro de validação física rejeita inicialização silenciosa com MEDIUM default',
      passed: threw,
      details: threw
        ? 'A inicialização com plano inválido foi rejeitada estritamente sem fallback.'
        : 'FALHA: o motor permitiu inicializar sem os jogos físicos do plano.',
    })
  } catch (err) {
    scenarios.push({
      scenarioId: 'TSB-09',
      scenarioName: 'Erro de validação não cai em MEDIUM default',
      passed: false,
      details: `Exceção inesperada: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // TSB-10: Mensagem de revisão é exibida exatamente
  try {
    const inv = makeMockInventory()
    inv.driver_hulkenberg[0].isAvailable = false

    const plan: StrategyPlanRecord = {
      eventId: 'event_01',
      updatedAt: new Date().toISOString(),
      drivers: [
        {
          driverId: 'driver_hulkenberg',
          carIndex: 1,
          paceMode: 'BALANCED',
          startingCompound: 'HARD',
          startingTyreSetId: 'tyre_set_hul_h1',
          totalStints: 1,
          stints: [
            {
              stintIndex: 0,
              compound: 'HARD',
              plannedStartLap: 0,
              plannedLaps: 53,
              paceMode: 'BALANCED',
              tyreSetId: 'tyre_set_hul_h1',
            },
          ],
        },
        {
          driverId: 'driver_bortoleto',
          carIndex: 2,
          paceMode: 'BALANCED',
          startingCompound: 'HARD',
          startingTyreSetId: 'tyre_set_bor_h1',
          totalStints: 1,
          stints: [
            {
              stintIndex: 0,
              compound: 'HARD',
              plannedStartLap: 0,
              plannedLaps: 53,
              paceMode: 'BALANCED',
              tyreSetId: 'tyre_set_bor_h1',
            },
          ],
        },
      ],
    }

    let exactMessageMatched = false
    const expectedExactMessage =
      'O jogo de pneus selecionado para a largada não está mais disponível. Revise a estratégia antes de iniciar a corrida.'

    try {
      initializeInteractiveRaceState(
        'car_01',
        'event_01',
        mockCircuit,
        123,
        [],
        makeMockGrid(),
        defaultPageSetups,
        {
          confirmedPlan: plan,
          inheritedTyreInventory: inv,
        },
      )
    } catch (e) {
      if (e instanceof Error && e.message === expectedExactMessage) {
        exactMessageMatched = true
      }
    }

    scenarios.push({
      scenarioId: 'TSB-10',
      scenarioName: 'Mensagem exata de revisão é disparada na falha de validação física',
      passed: exactMessageMatched,
      details: exactMessageMatched
        ? `Mensagem exata confirmada: "${expectedExactMessage}".`
        : `FALHA: mensagem não bateu com a redação exigida.`,
    })
  } catch (err) {
    scenarios.push({
      scenarioId: 'TSB-10',
      scenarioName: 'Mensagem de revisão é exibida exatamente',
      passed: false,
      details: `Exceção inesperada: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // TSB-11: Reload/restauração não altera composto inicial
  try {
    const inv = makeMockInventory()
    const confirmedPlan: StrategyPlanRecord = {
      eventId: 'event_01',
      updatedAt: new Date().toISOString(),
      drivers: [
        {
          driverId: 'driver_hulkenberg',
          carIndex: 1,
          paceMode: 'BALANCED',
          startingCompound: 'HARD',
          startingTyreSetId: 'tyre_set_hul_h1',
          totalStints: 1,
          stints: [
            {
              stintIndex: 0,
              compound: 'HARD',
              plannedStartLap: 0,
              plannedLaps: 53,
              paceMode: 'BALANCED',
              tyreSetId: 'tyre_set_hul_h1',
            },
          ],
        },
        {
          driverId: 'driver_bortoleto',
          carIndex: 2,
          paceMode: 'BALANCED',
          startingCompound: 'HARD',
          startingTyreSetId: 'tyre_set_bor_h1',
          totalStints: 1,
          stints: [
            {
              stintIndex: 0,
              compound: 'HARD',
              plannedStartLap: 0,
              plannedLaps: 53,
              paceMode: 'BALANCED',
              tyreSetId: 'tyre_set_bor_h1',
            },
          ],
        },
      ],
    }

    // Inicialização 1
    const state1 = initializeInteractiveRaceState(
      'car_01',
      'event_01',
      mockCircuit,
      123,
      [],
      makeMockGrid(),
      defaultPageSetups,
      {
        confirmedPlan,
        inheritedTyreInventory: inv,
      },
    )

    // Simula checkpoint e reload
    const c1First = state1.drivers.find((d) => d.driverId === 'driver_hulkenberg')
    const c2First = state1.drivers.find((d) => d.driverId === 'driver_bortoleto')

    // Reinicialização com os mesmos dados (reload da sessão)
    const invReload = makeMockInventory()
    const stateReload = initializeInteractiveRaceState(
      'car_01',
      'event_01',
      mockCircuit,
      123,
      [],
      makeMockGrid(),
      defaultPageSetups,
      {
        confirmedPlan,
        inheritedTyreInventory: invReload,
      },
    )

    const c1Reload = stateReload.drivers.find((d) => d.driverId === 'driver_hulkenberg')
    const c2Reload = stateReload.drivers.find((d) => d.driverId === 'driver_bortoleto')

    const pass =
      c1First?.currentCompound === 'HARD' &&
      c2First?.currentCompound === 'HARD' &&
      c1Reload?.currentCompound === 'HARD' &&
      c2Reload?.currentCompound === 'HARD' &&
      c1Reload?.currentTyreSetId === 'tyre_set_hul_h1' &&
      c2Reload?.currentTyreSetId === 'tyre_set_bor_h1'

    scenarios.push({
      scenarioId: 'TSB-11',
      scenarioName:
        'Reload/restauração da sessão preserva rigorosamente startingTyreSetId e composto HARD',
      passed: Boolean(pass),
      details: pass
        ? 'Ambos os carros mantiveram HARD e os mesmos tyreSetIds após reload.'
        : 'FALHA: composto ou tyreSetId divergiu após reload.',
    })
  } catch (err) {
    scenarios.push({
      scenarioId: 'TSB-11',
      scenarioName: 'Reload/restauração não altera composto inicial',
      passed: false,
      details: `Exceção inesperada: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // TSB-12: Inventário não duplica consumo nem desgaste
  try {
    const inv = makeMockInventory()
    const initialWear = 5 // jogo com 5% de desgaste prévio (ex: usado no Q2)
    inv.driver_hulkenberg[0].wearPct = initialWear

    const confirmedPlan: StrategyPlanRecord = {
      eventId: 'event_01',
      updatedAt: new Date().toISOString(),
      drivers: [
        {
          driverId: 'driver_hulkenberg',
          carIndex: 1,
          paceMode: 'BALANCED',
          startingCompound: 'HARD',
          startingTyreSetId: 'tyre_set_hul_h1',
          totalStints: 1,
          stints: [
            {
              stintIndex: 0,
              compound: 'HARD',
              plannedStartLap: 0,
              plannedLaps: 53,
              paceMode: 'BALANCED',
              tyreSetId: 'tyre_set_hul_h1',
            },
          ],
        },
        {
          driverId: 'driver_bortoleto',
          carIndex: 2,
          paceMode: 'BALANCED',
          startingCompound: 'HARD',
          startingTyreSetId: 'tyre_set_bor_h1',
          totalStints: 1,
          stints: [
            {
              stintIndex: 0,
              compound: 'HARD',
              plannedStartLap: 0,
              plannedLaps: 53,
              paceMode: 'BALANCED',
              tyreSetId: 'tyre_set_bor_h1',
            },
          ],
        },
      ],
    }

    const state = initializeInteractiveRaceState(
      'car_01',
      'event_01',
      mockCircuit,
      123,
      [],
      makeMockGrid(),
      defaultPageSetups,
      {
        confirmedPlan,
        inheritedTyreInventory: inv,
      },
    )

    const c1 = state.drivers.find((d) => d.driverId === 'driver_hulkenberg')
    const pass =
      c1?.tyreWearPct === initialWear && c1?.tyresUsed.length === 1 && c1?.tyresUsed[0] === 'HARD'

    scenarios.push({
      scenarioId: 'TSB-12',
      scenarioName: 'Inventário não duplica consumo nem desgaste na inicialização',
      passed: Boolean(pass),
      details: pass
        ? `Desgaste inicial preservado: ${c1?.tyreWearPct}% e tyresUsed=[${c1?.tyresUsed.join(', ')}].`
        : `FALHA: desgaste alterado ou tyresUsed duplicado: wear=${c1?.tyreWearPct}, tyresUsed=${c1?.tyresUsed}.`,
      metrics: { tyreWearPct: c1?.tyreWearPct, tyresUsed: c1?.tyresUsed },
    })
  } catch (err) {
    scenarios.push({
      scenarioId: 'TSB-12',
      scenarioName: 'Inventário não duplica consumo nem desgaste',
      passed: false,
      details: `Exceção inesperada: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  const checksPassed = scenarios.filter((s) => s.passed).length
  return {
    suiteName: 'TYRE-START-BUG-01 Test Suite (TSB-01 a TSB-12)',
    version: '1.0.0',
    timestamp: new Date().toISOString(),
    totalChecks: scenarios.length,
    checksPassed,
    passed: checksPassed === scenarios.length,
    scenarios,
  }
}
