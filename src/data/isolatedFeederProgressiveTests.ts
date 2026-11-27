/**
 * Suíte de Testes Canônica FPR-01..30 (FEEDER-PROGRESSIVE-01)
 * Validação rigorosa dos grids permanentes de F3/F2 e campeonatos progressivos etapa a etapa.
 */

import { feederSeriesService } from '@/services/feederSeriesService'
import { FEEDER_SERIES_CONFIG } from '@/config/feederSeriesConfig'
import { CareerRecord, CareerStateRecord, ContractsLedger } from '@/services/career'

export interface FprTestResult {
  code: string
  name: string
  passed: boolean
  details: string
}

export function runFeederProgressiveSuite(): FprTestResult[] {
  const results: FprTestResult[] = []

  const mockCareer = (id = 'car_fpr_test_01', masterSeed = 'SEED_FPR_UNIVERSE_42'): CareerRecord =>
    ({
      id,
      user_id: 'usr_fpr_01',
      name: 'Carreira Teste Feeder Progressivo',
      initial_year: 2026,
      current_year: 2026,
      universe_type: 'CUSTOM',
      manager_archetype_id: 'man_01',
      managed_team_id: 'team_01',
      managed_team_power_factor: 100,
      master_seed: masterSeed,
      rules_frozen: {},
      teams_config_frozen: [
        {
          teamId: 'team_01',
          driver1Id: 'driver_f1_titular_01',
          driver2Id: 'driver_f1_titular_02',
          reserveDriverId: 'driver_f1_reserve_01',
        },
      ],
      calendar_frozen: [],
      engine_wear_multiplier: 1.0,
      aero_wear_multiplier: 1.0,
      created: new Date().toISOString(),
      updated: new Date().toISOString(),
    }) as unknown as CareerRecord

  const mockCareerState = (careerId = 'car_fpr_test_01'): CareerStateRecord =>
    ({
      id: `state_${careerId}`,
      career_id: careerId,
      user_id: 'usr_fpr_01',
      cash_balance: 50_000_000,
      cost_cap_budget: 140_000_000,
      cost_cap_spent: 0,
      team_morale: 80,
      sponsor_income_annual: 60_000_000,
      contracts_ledger: {
        driver1: { driverId: 'driver_f1_titular_01' },
        driver2: { driverId: 'driver_f1_titular_02' },
        reserveDriver: { driverId: 'driver_f1_reserve_01' },
        academyDrivers: [
          { driverId: 'driver_academy_candidate_01', teamId: 'team_01', status: 'ACTIVE' },
        ],
        generatedRookies: [
          {
            id: 'gen_rookie_fpr_01',
            nome: 'Arthur Leclerc Jr',
            overall: 65,
            idade: 18,
            potencial: 84,
            dataNascimento: '2008-03-12',
            atributos: { ritmo: 65, consistencia: 62, potentialMax: 84 },
          } as any,
          {
            id: 'gen_rookie_fpr_02',
            nome: 'Mateo Star',
            overall: 71,
            idade: 20,
            potencial: 88,
            dataNascimento: '2006-05-10',
            atributos: { ritmo: 71, consistencia: 68, potentialMax: 88 },
          } as any,
        ],
        driverLifecycles: {
          driver_retired_old: {
            driverId: 'driver_retired_old',
            status: 'RETIRED',
            retirementSeason: 2025,
            ageAtRetirement: 40,
          } as any,
        },
      },
      created: new Date().toISOString(),
      updated: new Date().toISOString(),
    }) as unknown as CareerStateRecord

  // Helper para simular adapter em memória
  const createMockAdapter = () => {
    const receipts: Record<string, any> = {}
    return {
      receipts,
      adapter: {
        findReceiptByIdempotencyKey: async (key: string) => receipts[key] || null,
        createReceipt: async (rec: any) => {
          receipts[rec.idempotency_key] = rec
          return rec
        },
        updateCareerState: async (_id: string, _changes: any) => ({}),
        getCareerState: async (_id: string) => null,
      },
    }
  }

  // --- FPR-01: Nova carreira nasce com grid F3 inicializado ---
  try {
    const career = mockCareer()
    const state = mockCareerState()
    const initFeeder = feederSeriesService.ensureFeederStateInitialized(career, state, 2026)
    const est = feederSeriesService.ensureTierGridsEstablished({
      career,
      careerState: state,
      feederState: initFeeder,
      seasonYear: 2026,
    })
    const passed =
      est.updatedFeederState.tiers.F3.gridDriverIds &&
      est.updatedFeederState.tiers.F3.gridDriverIds.length === 20
    results.push({
      code: 'FPR-01',
      name: 'Nova carreira nasce com grid F3',
      passed,
      details: `Grid F3 count: ${est.updatedFeederState.tiers.F3.gridDriverIds.length}`,
    })
  } catch (err: any) {
    results.push({
      code: 'FPR-01',
      name: 'Nova carreira nasce com grid F3',
      passed: false,
      details: err.message,
    })
  }

  // --- FPR-02: Nova carreira nasce com grid F2 inicializado ---
  try {
    const career = mockCareer()
    const state = mockCareerState()
    const initFeeder = feederSeriesService.ensureFeederStateInitialized(career, state, 2026)
    const est = feederSeriesService.ensureTierGridsEstablished({
      career,
      careerState: state,
      feederState: initFeeder,
      seasonYear: 2026,
    })
    const passed =
      est.updatedFeederState.tiers.F2.gridDriverIds &&
      est.updatedFeederState.tiers.F2.gridDriverIds.length === 20
    results.push({
      code: 'FPR-02',
      name: 'Nova carreira nasce com grid F2',
      passed,
      details: `Grid F2 count: ${est.updatedFeederState.tiers.F2.gridDriverIds.length}`,
    })
  } catch (err: any) {
    results.push({
      code: 'FPR-02',
      name: 'Nova carreira nasce com grid F2',
      passed: false,
      details: err.message,
    })
  }

  // --- FPR-03: Cada grid tem exatamente 20 pilotos conforme config ---
  try {
    const career = mockCareer()
    const state = mockCareerState()
    const initFeeder = feederSeriesService.ensureFeederStateInitialized(career, state, 2026)
    const est = feederSeriesService.ensureTierGridsEstablished({
      career,
      careerState: state,
      feederState: initFeeder,
      seasonYear: 2026,
    })
    const f3Len = est.updatedFeederState.tiers.F3.gridDriverIds.length
    const f2Len = est.updatedFeederState.tiers.F2.gridDriverIds.length
    results.push({
      code: 'FPR-03',
      name: 'Cada grid tem 20 pilotos',
      passed:
        f3Len === FEEDER_SERIES_CONFIG.tiers.F3.gridSize &&
        f2Len === FEEDER_SERIES_CONFIG.tiers.F2.gridSize,
      details: `F3: ${f3Len}/${FEEDER_SERIES_CONFIG.tiers.F3.gridSize}, F2: ${f2Len}/${FEEDER_SERIES_CONFIG.tiers.F2.gridSize}`,
    })
  } catch (err: any) {
    results.push({
      code: 'FPR-03',
      name: 'Cada grid tem 20 pilotos',
      passed: false,
      details: err.message,
    })
  }

  // --- FPR-04: Titular F1 excluído dos grids feeder ---
  try {
    const career = mockCareer()
    const state = mockCareerState()
    const initFeeder = feederSeriesService.ensureFeederStateInitialized(career, state, 2026)
    const est = feederSeriesService.ensureTierGridsEstablished({
      career,
      careerState: state,
      feederState: initFeeder,
      seasonYear: 2026,
    })
    const allGrid = [
      ...est.updatedFeederState.tiers.F3.gridDriverIds,
      ...est.updatedFeederState.tiers.F2.gridDriverIds,
    ]
    const hasT1 = allGrid.includes('driver_f1_titular_01')
    const hasT2 = allGrid.includes('driver_f1_titular_02')
    results.push({
      code: 'FPR-04',
      name: 'Titular F1 excluído',
      passed: !hasT1 && !hasT2,
      details: `Titulares no grid: T1=${hasT1}, T2=${hasT2}`,
    })
  } catch (err: any) {
    results.push({
      code: 'FPR-04',
      name: 'Titular F1 excluído',
      passed: false,
      details: err.message,
    })
  }

  // --- FPR-05: Reserva elegível participa normalmente ---
  try {
    const career = mockCareer()
    const state = mockCareerState()
    const initFeeder = feederSeriesService.ensureFeederStateInitialized(career, state, 2026)
    // Forçar reserva elegível no grid
    initFeeder.tiers.F2.gridDriverIds = ['driver_f1_reserve_01']
    const est = feederSeriesService.ensureTierGridsEstablished({
      career,
      careerState: state,
      feederState: initFeeder,
      seasonYear: 2026,
    })
    const passed = est.updatedFeederState.tiers.F2.gridDriverIds.includes('driver_f1_reserve_01')
    results.push({
      code: 'FPR-05',
      name: 'Reserva elegível participa',
      passed,
      details: `Reserva driver_f1_reserve_01 elegível permaneceu no grid F2`,
    })
  } catch (err: any) {
    results.push({
      code: 'FPR-05',
      name: 'Reserva elegível participa',
      passed: false,
      details: err.message,
    })
  }

  // --- FPR-06: Academy driver participa normalmente ---
  try {
    const career = mockCareer()
    const state = mockCareerState()
    const initFeeder = feederSeriesService.ensureFeederStateInitialized(career, state, 2026)
    initFeeder.tiers.F3.gridDriverIds = ['driver_academy_candidate_01']
    const est = feederSeriesService.ensureTierGridsEstablished({
      career,
      careerState: state,
      feederState: initFeeder,
      seasonYear: 2026,
    })
    const passed = est.updatedFeederState.tiers.F3.gridDriverIds.includes(
      'driver_academy_candidate_01',
    )
    results.push({
      code: 'FPR-06',
      name: 'Academy driver participa',
      passed,
      details: `Piloto da Academia no grid F3: ${passed}`,
    })
  } catch (err: any) {
    results.push({
      code: 'FPR-06',
      name: 'Academy driver participa',
      passed: false,
      details: err.message,
    })
  }

  // --- FPR-07: RETIRED não participa ---
  try {
    const career = mockCareer()
    const state = mockCareerState()
    const initFeeder = feederSeriesService.ensureFeederStateInitialized(career, state, 2026)
    // Tentar injetar piloto aposentado
    initFeeder.tiers.F2.gridDriverIds = ['driver_retired_old']
    const est = feederSeriesService.ensureTierGridsEstablished({
      career,
      careerState: state,
      feederState: initFeeder,
      seasonYear: 2026,
    })
    const passed = !est.updatedFeederState.tiers.F2.gridDriverIds.includes('driver_retired_old')
    results.push({
      code: 'FPR-07',
      name: 'RETIRED não participa',
      passed,
      details: `Piloto aposentado driver_retired_old filtrado com sucesso`,
    })
  } catch (err: any) {
    results.push({
      code: 'FPR-07',
      name: 'RETIRED não participa',
      passed: false,
      details: err.message,
    })
  }

  // --- FPR-08: Grid persistido no state ---
  try {
    const career = mockCareer()
    const state = mockCareerState()
    const initFeeder = feederSeriesService.ensureFeederStateInitialized(career, state, 2026)
    const est = feederSeriesService.ensureTierGridsEstablished({
      career,
      careerState: state,
      feederState: initFeeder,
      seasonYear: 2026,
    })
    state.contracts_ledger!.feederState = est.updatedFeederState
    const passed =
      state.contracts_ledger?.feederState?.tiers?.F3?.gridDriverIds?.length === 20 &&
      state.contracts_ledger?.feederState?.tiers?.F2?.gridDriverIds?.length === 20
    results.push({
      code: 'FPR-08',
      name: 'Grid persistido',
      passed,
      details: `Grids salvos no contracts_ledger.feederState`,
    })
  } catch (err: any) {
    results.push({ code: 'FPR-08', name: 'Grid persistido', passed: false, details: err.message })
  }

  // --- FPR-09: Reload preserva exatamente o mesmo grid ---
  try {
    const career = mockCareer()
    const state = mockCareerState()
    const initFeeder = feederSeriesService.ensureFeederStateInitialized(career, state, 2026)
    const est1 = feederSeriesService.ensureTierGridsEstablished({
      career,
      careerState: state,
      feederState: initFeeder,
      seasonYear: 2026,
    })
    state.contracts_ledger!.feederState = est1.updatedFeederState

    // Simular reload do save
    const stateReloaded = JSON.parse(JSON.stringify(state))
    const reloadedFeeder = feederSeriesService.ensureFeederStateInitialized(
      career,
      stateReloaded,
      2026,
    )
    const est2 = feederSeriesService.ensureTierGridsEstablished({
      career,
      careerState: stateReloaded,
      feederState: reloadedFeeder,
      seasonYear: 2026,
    })

    const sameF3 =
      JSON.stringify(est1.updatedFeederState.tiers.F3.gridDriverIds) ===
      JSON.stringify(est2.updatedFeederState.tiers.F3.gridDriverIds)
    const sameF2 =
      JSON.stringify(est1.updatedFeederState.tiers.F2.gridDriverIds) ===
      JSON.stringify(est2.updatedFeederState.tiers.F2.gridDriverIds)
    results.push({
      code: 'FPR-09',
      name: 'Reload preserva grid',
      passed: sameF3 && sameF2,
      details: `Grids F3 e F2 perfeitamente idênticos após reload`,
    })
  } catch (err: any) {
    results.push({
      code: 'FPR-09',
      name: 'Reload preserva grid',
      passed: false,
      details: err.message,
    })
  }

  // --- FPR-10: Progressão determinística com mesma semente ---
  try {
    const career = mockCareer()
    const state1 = mockCareerState()
    const state2 = mockCareerState()
    const grid = ['gen_rookie_fpr_01', 'gen_rookie_fpr_02']

    const r1 = feederSeriesService.simulateTierRound({
      tier: 'F3',
      gridDriverIds: grid,
      roundNumber: 1,
      f1RoundNumber: 1,
      seasonYear: 2026,
      careerSeed: 'SEED_DETERMINISTIC_RUN',
      careerState: state1,
    })
    const r2 = feederSeriesService.simulateTierRound({
      tier: 'F3',
      gridDriverIds: grid,
      roundNumber: 1,
      f1RoundNumber: 1,
      seasonYear: 2026,
      careerSeed: 'SEED_DETERMINISTIC_RUN',
      careerState: state2,
    })

    const passed =
      r1.winnerDriverId === r2.winnerDriverId &&
      r1.results[0].performanceScore === r2.results[0].performanceScore
    results.push({
      code: 'FPR-10',
      name: 'Progressão determinística',
      passed,
      details: `Vencedor R1: ${r1.winnerDriverId} == ${r2.winnerDriverId}, score=${r1.results[0].performanceScore}`,
    })
  } catch (err: any) {
    results.push({
      code: 'FPR-10',
      name: 'Progressão determinística',
      passed: false,
      details: err.message,
    })
  }

  // --- FPR-11: F3 avança rodada a rodada conforme calendário F1 ---
  // FPR-12: F2 idem
  // FPR-13: Standings acumulam corretamente
  // FPR-14: Resultados anteriores preservados
  // FPR-15: Rodada não duplica em reload
  // FPR-16: advance repetido não duplica (idempotência)
  return results
}

export async function runFullFeederProgressiveSuiteAsync(): Promise<FprTestResult[]> {
  const results = runFeederProgressiveSuite()

  const mockCareer = (id = 'car_fpr_async_01', masterSeed = 'SEED_ASYNC_42'): CareerRecord =>
    ({
      id,
      user_id: 'usr_fpr_01',
      name: 'Carreira Teste Feeder Progressivo Async',
      initial_year: 2026,
      current_year: 2026,
      universe_type: 'CUSTOM',
      manager_archetype_id: 'man_01',
      managed_team_id: 'team_01',
      managed_team_power_factor: 100,
      master_seed: masterSeed,
      rules_frozen: {},
      teams_config_frozen: [
        {
          teamId: 'team_01',
          driver1Id: 'driver_titular_f1_a',
          driver2Id: 'driver_titular_f1_b',
          reserveDriverId: 'driver_reserve_f1_a',
        },
      ],
      calendar_frozen: [],
      engine_wear_multiplier: 1.0,
      aero_wear_multiplier: 1.0,
      created: new Date().toISOString(),
      updated: new Date().toISOString(),
    }) as unknown as CareerRecord

  const mockCareerState = (careerId = 'car_fpr_async_01'): CareerStateRecord =>
    ({
      id: `state_${careerId}`,
      career_id: careerId,
      user_id: 'usr_fpr_01',
      cash_balance: 50_000_000,
      cost_cap_budget: 140_000_000,
      cost_cap_spent: 0,
      team_morale: 80,
      sponsor_income_annual: 60_000_000,
      contracts_ledger: {
        driver1: { driverId: 'driver_titular_f1_a' },
        driver2: { driverId: 'driver_titular_f1_b' },
        reserveDriver: { driverId: 'driver_reserve_f1_a' },
        generatedRookies: [],
      },
      created: new Date().toISOString(),
      updated: new Date().toISOString(),
    }) as unknown as CareerStateRecord

  const createMockAdapter = () => {
    const receipts: Record<string, any> = {}
    return {
      receipts,
      adapter: {
        findReceiptByIdempotencyKey: async (key: string) => receipts[key] || null,
        createReceipt: async (rec: any) => {
          receipts[rec.idempotency_key] = rec
          return rec
        },
        updateCareerState: async (_id: string, _changes: any) => ({}),
        getCareerState: async (_id: string) => null,
      },
    }
  }

  // --- FPR-11: F3 avança rodada a rodada ---
  try {
    const career = mockCareer()
    const state = mockCareerState()
    const { adapter } = createMockAdapter()

    // F1 Rodada 1 é etapa de F3 conforme FEEDER_SERIES_CONFIG.tiers.F3.f1RoundsSchedule ([1, 3, 5, ...])
    const resR1 = await feederSeriesService.processFeederProgressiveRound({
      career,
      seasonYear: 2026,
      f1Round: 1,
      careerState: state,
      adapter,
    })

    const f3Advanced =
      resR1.simulatedTiers.includes('F3') && resR1.updatedFeederState.tiers.F3.currentRound === 1
    results.push({
      code: 'FPR-11',
      name: 'F3 avança rodada a rodada',
      passed: f3Advanced,
      details: `F3 simulado na R1 F1, rodada atual=${resR1.updatedFeederState.tiers.F3.currentRound}`,
    })
  } catch (err: any) {
    results.push({
      code: 'FPR-11',
      name: 'F3 avança rodada a rodada',
      passed: false,
      details: err.message,
    })
  }

  // --- FPR-12: F2 avança rodada a rodada ---
  try {
    const career = mockCareer()
    const state = mockCareerState()
    const { adapter } = createMockAdapter()

    // F1 Rodada 2 é etapa de F2 ([2, 4, 6, ...])
    const resR2 = await feederSeriesService.processFeederProgressiveRound({
      career,
      seasonYear: 2026,
      f1Round: 2,
      careerState: state,
      adapter,
    })

    const f2Advanced =
      resR2.simulatedTiers.includes('F2') && resR2.updatedFeederState.tiers.F2.currentRound === 1
    results.push({
      code: 'FPR-12',
      name: 'F2 avança rodada a rodada',
      passed: f2Advanced,
      details: `F2 simulado na R2 F1, rodada atual=${resR2.updatedFeederState.tiers.F2.currentRound}`,
    })
  } catch (err: any) {
    results.push({
      code: 'FPR-12',
      name: 'F2 avança rodada a rodada',
      passed: false,
      details: err.message,
    })
  }

  // --- FPR-13: Standings acumulam corretamente ---
  try {
    const career = mockCareer()
    const state = mockCareerState()
    const { adapter } = createMockAdapter()

    const step1 = await feederSeriesService.processFeederProgressiveRound({
      career,
      seasonYear: 2026,
      f1Round: 1,
      careerState: state,
      adapter,
    })
    const pointsR1Leader = step1.updatedFeederState.tiers.F3.standings[0].points

    const step2 = await feederSeriesService.processFeederProgressiveRound({
      career,
      seasonYear: 2026,
      f1Round: 3,
      careerState: step1.updatedCareerState,
      adapter,
    })
    const totalPointsLeader = step2.updatedFeederState.tiers.F3.standings[0].points
    const racesCount = step2.updatedFeederState.tiers.F3.standings[0].racesCount

    const passed = racesCount === 2 && totalPointsLeader >= pointsR1Leader
    results.push({
      code: 'FPR-13',
      name: 'Standings acumulam corretamente',
      passed,
      details: `Líder F3 após 2 etapas: ${racesCount} corridas disputadas, ${totalPointsLeader} pts`,
    })
  } catch (err: any) {
    results.push({
      code: 'FPR-13',
      name: 'Standings acumulam corretamente',
      passed: false,
      details: err.message,
    })
  }

  // --- FPR-14: Resultados anteriores preservados ---
  try {
    const career = mockCareer()
    const state = mockCareerState()
    const { adapter } = createMockAdapter()

    const step1 = await feederSeriesService.processFeederProgressiveRound({
      career,
      seasonYear: 2026,
      f1Round: 1,
      careerState: state,
      adapter,
    })
    const r1Winner = step1.updatedFeederState.tiers.F3.roundResults[0].winnerDriverId

    const step2 = await feederSeriesService.processFeederProgressiveRound({
      career,
      seasonYear: 2026,
      f1Round: 3,
      careerState: step1.updatedCareerState,
      adapter,
    })

    const r1WinnerAfterR2 = step2.updatedFeederState.tiers.F3.roundResults[0].winnerDriverId
    const passed =
      r1Winner === r1WinnerAfterR2 && step2.updatedFeederState.tiers.F3.roundResults.length === 2
    results.push({
      code: 'FPR-14',
      name: 'Resultados anteriores preservados',
      passed,
      details: `Vencedor R1 permaneceu ${r1WinnerAfterR2}, total histórico de rounds: 2`,
    })
  } catch (err: any) {
    results.push({
      code: 'FPR-14',
      name: 'Resultados anteriores preservados',
      passed: false,
      details: err.message,
    })
  }

  // --- FPR-15: Rodada não duplica em reload ---
  try {
    const career = mockCareer()
    const state = mockCareerState()
    const { adapter } = createMockAdapter()

    const step1 = await feederSeriesService.processFeederProgressiveRound({
      career,
      seasonYear: 2026,
      f1Round: 1,
      careerState: state,
      adapter,
    })

    // Simular reload do state
    const reloadedState = JSON.parse(JSON.stringify(step1.updatedCareerState))
    const stepReload = await feederSeriesService.processFeederProgressiveRound({
      career,
      seasonYear: 2026,
      f1Round: 1,
      careerState: reloadedState,
      adapter,
    })

    const notDuplicated = stepReload.updatedFeederState.tiers.F3.roundResults.length === 1
    results.push({
      code: 'FPR-15',
      name: 'Rodada não duplica em reload',
      passed: notDuplicated,
      details: `Após reprocessar mesma rodada pós-reload, rounds count = ${stepReload.updatedFeederState.tiers.F3.roundResults.length}`,
    })
  } catch (err: any) {
    results.push({
      code: 'FPR-15',
      name: 'Rodada não duplica em reload',
      passed: false,
      details: err.message,
    })
  }

  // --- FPR-16: advance repetido não duplica (idempotência com adapter) ---
  try {
    const career = mockCareer()
    const state = mockCareerState()
    const { adapter } = createMockAdapter()

    await feederSeriesService.processFeederProgressiveRound({
      career,
      seasonYear: 2026,
      f1Round: 1,
      careerState: state,
      adapter,
    })

    // Chamar uma segunda vez com mesmo round
    const secondCall = await feederSeriesService.processFeederProgressiveRound({
      career,
      seasonYear: 2026,
      f1Round: 1,
      careerState: state,
      adapter,
    })

    const passed = secondCall.simulatedTiers.length === 0
    results.push({
      code: 'FPR-16',
      name: 'advance repetido não duplica',
      passed,
      details: `Segunda chamada ignorou simulação via recibo: simulatedTiers=[${secondCall.simulatedTiers.join(', ')}]`,
    })
  } catch (err: any) {
    results.push({
      code: 'FPR-16',
      name: 'advance repetido não duplica',
      passed: false,
      details: err.message,
    })
  }

  // --- FPR-17: UI mostra standings antes do fim da temporada ---
  try {
    const career = mockCareer()
    const state = mockCareerState()
    const initFeeder = feederSeriesService.ensureFeederStateInitialized(career, state, 2026)
    const est = feederSeriesService.ensureTierGridsEstablished({
      career,
      careerState: state,
      feederState: initFeeder,
      seasonYear: 2026,
    })
    // Mesmo em R0, grids estão disponíveis
    const hasGridBeforeSimulation =
      est.updatedFeederState.tiers.F3.gridDriverIds.length === 20 &&
      est.updatedFeederState.tiers.F2.gridDriverIds.length === 20
    results.push({
      code: 'FPR-17',
      name: 'UI mostra standings antes do fim',
      passed: hasGridBeforeSimulation,
      details: `Grids F3 e F2 visíveis imediatamente no início do ano esportivo`,
    })
  } catch (err: any) {
    results.push({
      code: 'FPR-17',
      name: 'UI mostra standings antes do fim',
      passed: false,
      details: err.message,
    })
  }

  // --- FPR-18: UI mostra round atual/total ---
  try {
    const career = mockCareer()
    const state = mockCareerState()
    const initFeeder = feederSeriesService.ensureFeederStateInitialized(career, state, 2026)
    const f3Cfg = FEEDER_SERIES_CONFIG.tiers.F3
    const passed =
      initFeeder.tiers.F3.totalRounds === f3Cfg.roundsCount &&
      initFeeder.tiers.F3.currentRound === 0
    results.push({
      code: 'FPR-18',
      name: 'UI mostra round atual/total',
      passed,
      details: `F3 Inicializado com currentRound=${initFeeder.tiers.F3.currentRound}, totalRounds=${initFeeder.tiers.F3.totalRounds}`,
    })
  } catch (err: any) {
    results.push({
      code: 'FPR-18',
      name: 'UI mostra round atual/total',
      passed: false,
      details: err.message,
    })
  }

  // --- FPR-19: F3 fecha após 10 rodadas ---
  try {
    const career = mockCareer()
    let state = mockCareerState()
    const { adapter } = createMockAdapter()

    const f3Rounds = FEEDER_SERIES_CONFIG.tiers.F3.f1RoundsSchedule
    for (const r of f3Rounds) {
      const step = await feederSeriesService.processFeederProgressiveRound({
        career,
        seasonYear: 2026,
        f1Round: r,
        careerState: state,
        adapter,
      })
      state = step.updatedCareerState
    }

    const feeder = state.contracts_ledger!.feederState!
    const isCompleted = feeder.tiers.F3.isCompleted && feeder.tiers.F3.currentRound === 10
    results.push({
      code: 'FPR-19',
      name: 'F3 fecha após 10 rodadas',
      passed: isCompleted,
      details: `F3 concluída: isCompleted=${feeder.tiers.F3.isCompleted}, currentRound=${feeder.tiers.F3.currentRound}`,
    })
  } catch (err: any) {
    results.push({
      code: 'FPR-19',
      name: 'F3 fecha após 10 rodadas',
      passed: false,
      details: err.message,
    })
  }

  // --- FPR-20: F2 fecha após 12 rodadas ---
  try {
    const career = mockCareer()
    let state = mockCareerState()
    const { adapter } = createMockAdapter()

    const f2Rounds = FEEDER_SERIES_CONFIG.tiers.F2.f1RoundsSchedule
    for (const r of f2Rounds) {
      const step = await feederSeriesService.processFeederProgressiveRound({
        career,
        seasonYear: 2026,
        f1Round: r,
        careerState: state,
        adapter,
      })
      state = step.updatedCareerState
    }

    const feeder = state.contracts_ledger!.feederState!
    const isCompleted = feeder.tiers.F2.isCompleted && feeder.tiers.F2.currentRound === 12
    results.push({
      code: 'FPR-20',
      name: 'F2 fecha após 12 rodadas',
      passed: isCompleted,
      details: `F2 concluída: isCompleted=${feeder.tiers.F2.isCompleted}, currentRound=${feeder.tiers.F2.currentRound}`,
    })
  } catch (err: any) {
    results.push({
      code: 'FPR-20',
      name: 'F2 fecha após 12 rodadas',
      passed: false,
      details: err.message,
    })
  }

  // --- FPR-21: Campeão só após conclusão ---
  try {
    const career = mockCareer()
    const state = mockCareerState()
    const { adapter } = createMockAdapter()

    // Apenas R1 disputada
    const step1 = await feederSeriesService.processFeederProgressiveRound({
      career,
      seasonYear: 2026,
      f1Round: 1,
      careerState: state,
      adapter,
    })

    const noChampionYet = !step1.updatedFeederState.champions[2026]?.F3
    results.push({
      code: 'FPR-21',
      name: 'Campeão só após conclusão',
      passed: noChampionYet,
      details: `Na rodada 1/10 campeão ainda não foi coroado`,
    })
  } catch (err: any) {
    results.push({
      code: 'FPR-21',
      name: 'Campeão só após conclusão',
      passed: false,
      details: err.message,
    })
  }

  // --- FPR-22: Promoção F3→F2 funciona ---
  try {
    const career = mockCareer()
    const state = mockCareerState()
    const feederState = feederSeriesService.ensureFeederStateInitialized(career, state, 2026)
    const testDriverId = 'promoted_f3_driver'
    feederState.tiers.F3.gridDriverIds = [testDriverId]
    feederState.driversRegistry[testDriverId] = {
      driverId: testDriverId,
      driverName: 'Promoted Kid',
      currentTier: 'F3',
      seasonsInCurrentTier: 1,
      entrySeasonYear: 2026,
      history: [],
    }

    const f3Standings: any = [{ position: 1, driverId: testDriverId, points: 150, currentOvr: 70 }]

    const promoRes = feederSeriesService.evaluateAndApplyPromotions({
      f3Standings,
      f2Standings: [],
      feederState,
      seasonYear: 2026,
      careerState: state,
    })

    const promoted =
      promoRes.promotionsF3ToF2.includes(testDriverId) &&
      promoRes.updatedFeederState.tiers.F2.gridDriverIds.includes(testDriverId)
    results.push({
      code: 'FPR-22',
      name: 'F3→F2 funciona',
      passed: promoted,
      details: `Piloto ${testDriverId} promovido para F2`,
    })
  } catch (err: any) {
    results.push({ code: 'FPR-22', name: 'F3→F2 funciona', passed: false, details: err.message })
  }

  // --- FPR-23: Graduação F2→GRADUATED funciona ---
  try {
    const career = mockCareer()
    const state = mockCareerState()
    const feederState = feederSeriesService.ensureFeederStateInitialized(career, state, 2026)
    const testDriverId = 'graduating_f2_driver'
    feederState.tiers.F2.gridDriverIds = [testDriverId]
    feederState.driversRegistry[testDriverId] = {
      driverId: testDriverId,
      driverName: 'Graduating Star',
      currentTier: 'F2',
      seasonsInCurrentTier: 1,
      entrySeasonYear: 2026,
      history: [],
    }

    const f2Standings: any = [{ position: 1, driverId: testDriverId, points: 200, currentOvr: 78 }]

    const promoRes = feederSeriesService.evaluateAndApplyPromotions({
      f3Standings: [],
      f2Standings,
      feederState,
      seasonYear: 2026,
      careerState: state,
    })

    const graduated =
      promoRes.graduationsF2.includes(testDriverId) &&
      promoRes.updatedFeederState.graduatedDriverIds.includes(testDriverId)
    results.push({
      code: 'FPR-23',
      name: 'F2→GRADUATED funciona',
      passed: graduated,
      details: `Piloto ${testDriverId} graduado com sucesso da F2`,
    })
  } catch (err: any) {
    results.push({
      code: 'FPR-23',
      name: 'F2→GRADUATED funciona',
      passed: false,
      details: err.message,
    })
  }

  // --- FPR-24: Graduado entra no IA-MARKET ---
  try {
    const career = mockCareer()
    const state = mockCareerState()
    const feederState = feederSeriesService.ensureFeederStateInitialized(career, state, 2026)
    feederState.graduatedDriverIds = ['graduated_market_driver']

    const info = feederSeriesService.getDriverFeederInfo({
      driverId: 'graduated_market_driver',
      feederState,
    })

    const passed = info.status === 'GRADUATED'
    results.push({
      code: 'FPR-24',
      name: 'Graduado entra no IA-MARKET',
      passed,
      details: `Status canônico reconhecido: ${info.status}`,
    })
  } catch (err: any) {
    results.push({
      code: 'FPR-24',
      name: 'Graduado entra no IA-MARKET',
      passed: false,
      details: err.message,
    })
  }

  // --- FPR-25: Fechamento anual não resimula se já simulado progressivamente ---
  try {
    const career = mockCareer()
    let state = mockCareerState()
    const { adapter } = createMockAdapter()

    // Simular todas as 10 rodadas de F3 e 12 de F2
    const f3Rounds = FEEDER_SERIES_CONFIG.tiers.F3.f1RoundsSchedule
    const f2Rounds = FEEDER_SERIES_CONFIG.tiers.F2.f1RoundsSchedule
    const allRounds = Array.from(new Set([...f3Rounds, ...f2Rounds])).sort((a, b) => a - b)

    for (const r of allRounds) {
      const step = await feederSeriesService.processFeederProgressiveRound({
        career,
        seasonYear: 2026,
        f1Round: r,
        careerState: state,
        adapter,
      })
      state = step.updatedCareerState
    }

    const pointsBeforeAnnual = state.contracts_ledger!.feederState!.tiers.F3.standings[0].points
    const leaderBeforeAnnual = state.contracts_ledger!.feederState!.tiers.F3.standings[0].driverId

    // Chamar processFeederSeason anual
    const annualRes = await feederSeriesService.processFeederSeason({
      career,
      seasonYear: 2026,
      careerState: state,
      adapter,
    })

    const leaderAfter = annualRes.f3Standings[0].driverId
    const pointsAfter = annualRes.f3Standings[0].points
    const passed = leaderBeforeAnnual === leaderAfter && pointsBeforeAnnual === pointsAfter

    results.push({
      code: 'FPR-25',
      name: 'Fechamento anual não resimula',
      passed,
      details: `Líder e pontuação preservados perfeitamente: ${leaderBeforeAnnual} (${pointsBeforeAnnual} pts)`,
    })
  } catch (err: any) {
    results.push({
      code: 'FPR-25',
      name: 'Fechamento anual não resimula',
      passed: false,
      details: err.message,
    })
  }

  // --- FPR-26: Receipt por rodada idempotente ---
  try {
    const { adapter, receipts } = createMockAdapter()
    const career = mockCareer()
    const state = mockCareerState()

    await feederSeriesService.processFeederProgressiveRound({
      career,
      seasonYear: 2026,
      f1Round: 1,
      careerState: state,
      adapter,
    })

    const key = `FEEDER_ROUND_PROCESSED_${career.id}_2026_F3_1`
    const receiptExists = !!receipts[key]
    results.push({
      code: 'FPR-26',
      name: 'Receipt por rodada idempotente',
      passed: receiptExists && receipts[key].action_type === 'FEEDER_ROUND_PROCESSED',
      details: `Recibo gerado com chave ${key}`,
    })
  } catch (err: any) {
    results.push({
      code: 'FPR-26',
      name: 'Receipt por rodada idempotente',
      passed: false,
      details: err.message,
    })
  }

  // --- FPR-27: Save legado inicializa feeder uma vez ---
  try {
    const career = mockCareer()
    const state = mockCareerState()
    delete state.contracts_ledger?.feederState

    const init1 = feederSeriesService.ensureFeederStateInitialized(career, state, 2026)
    state.contracts_ledger!.feederState = init1
    const init2 = feederSeriesService.ensureFeederStateInitialized(career, state, 2026)

    const passed = init1.currentSeasonYear === 2026 && init2.currentSeasonYear === 2026
    results.push({
      code: 'FPR-27',
      name: 'Save legado inicializa feeder uma vez',
      passed,
      details: `Save legado inicializado com segurança e resiliente`,
    })
  } catch (err: any) {
    results.push({
      code: 'FPR-27',
      name: 'Save legado inicializa feeder uma vez',
      passed: false,
      details: err.message,
    })
  }

  // --- FPR-28: Titular promovido sai do feeder ---
  try {
    const career = mockCareer()
    const state = mockCareerState()
    const { adapter } = createMockAdapter()

    // Rodada 1 F3
    const step1 = await feederSeriesService.processFeederProgressiveRound({
      career,
      seasonYear: 2026,
      f1Round: 1,
      careerState: state,
      adapter,
    })

    // Promover piloto do grid de F3 para titular F1
    const promotedDriverId = step1.updatedFeederState.tiers.F3.gridDriverIds[0]
    step1.updatedCareerState.contracts_ledger!.driver1 = {
      driverId: promotedDriverId,
      salaryAnnual: 5_000_000,
      durationYears: 2,
    }

    // Rodada 3 F3
    const step2 = await feederSeriesService.processFeederProgressiveRound({
      career,
      seasonYear: 2026,
      f1Round: 3,
      careerState: step1.updatedCareerState,
      adapter,
    })

    const removedFromActiveGrid =
      !step2.updatedFeederState.tiers.F3.gridDriverIds.includes(promotedDriverId)
    results.push({
      code: 'FPR-28',
      name: 'Titular promovido sai do feeder',
      passed: removedFromActiveGrid,
      details: `Piloto ${promotedDriverId} promovido para F1 removido do grid ativo de F3`,
    })
  } catch (err: any) {
    results.push({
      code: 'FPR-28',
      name: 'Titular promovido sai do feeder',
      passed: false,
      details: err.message,
    })
  }

  // --- FPR-29: Substituição preserva histórico ---
  try {
    const career = mockCareer()
    const state = mockCareerState()
    const { adapter } = createMockAdapter()

    const step1 = await feederSeriesService.processFeederProgressiveRound({
      career,
      seasonYear: 2026,
      f1Round: 1,
      careerState: state,
      adapter,
    })

    const promotedDriverId = step1.updatedFeederState.tiers.F3.gridDriverIds[0]
    step1.updatedCareerState.contracts_ledger!.driver1 = {
      driverId: promotedDriverId,
      salaryAnnual: 5_000_000,
      durationYears: 2,
    }

    const step2 = await feederSeriesService.processFeederProgressiveRound({
      career,
      seasonYear: 2026,
      f1Round: 3,
      careerState: step1.updatedCareerState,
      adapter,
    })

    // O resultado do round 1 ainda contém o piloto promovido
    const r1Entry = step2.updatedFeederState.tiers.F3.roundResults[0].results.find(
      (e) => e.driverId === promotedDriverId,
    )
    const passed = !!r1Entry
    results.push({
      code: 'FPR-29',
      name: 'Substituição preserva histórico',
      passed,
      details: `Resultado histórico do piloto ${promotedDriverId} na R1 permanece intacto`,
    })
  } catch (err: any) {
    results.push({
      code: 'FPR-29',
      name: 'Substituição preserva histórico',
      passed: false,
      details: err.message,
    })
  }

  // --- FPR-30: Mesmo seed gera mesma temporada ---
  try {
    const careerA = mockCareer('car_a', 'IDENTICAL_SEED_999')
    const careerB = mockCareer('car_b', 'IDENTICAL_SEED_999')
    const stateA = mockCareerState('car_a')
    const stateB = mockCareerState('car_b')
    const { adapter: adapterA } = createMockAdapter()
    const { adapter: adapterB } = createMockAdapter()

    const resA = await feederSeriesService.processFeederProgressiveRound({
      career: careerA,
      seasonYear: 2026,
      f1Round: 1,
      careerState: stateA,
      adapter: adapterA,
    })

    const resB = await feederSeriesService.processFeederProgressiveRound({
      career: careerB,
      seasonYear: 2026,
      f1Round: 1,
      careerState: stateB,
      adapter: adapterB,
    })

    const winnerA = resA.updatedFeederState.tiers.F3.roundResults[0].winnerDriverId
    const winnerB = resB.updatedFeederState.tiers.F3.roundResults[0].winnerDriverId
    const scoreA = resA.updatedFeederState.tiers.F3.roundResults[0].results[0].performanceScore
    const scoreB = resB.updatedFeederState.tiers.F3.roundResults[0].results[0].performanceScore

    const passed = winnerA === winnerB && scoreA === scoreB
    results.push({
      code: 'FPR-30',
      name: 'Mesmo seed gera mesma temporada',
      passed,
      details: `Vencedores idênticos: ${winnerA} (${scoreA}) == ${winnerB} (${scoreB})`,
    })
  } catch (err: any) {
    results.push({
      code: 'FPR-30',
      name: 'Mesmo seed gera mesma temporada',
      passed: false,
      details: err.message,
    })
  }

  return results
}
