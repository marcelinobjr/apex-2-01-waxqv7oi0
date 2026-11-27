/**
 * APEX GP MANAGER 2.0 — DRIVER-LIFECYCLE-01
 * Suíte de Testes Isolados de Elegibilidade e Ciclo de Vida de Pilotos (DL-01 a DL-12)
 */

import {
  driverLifecycleService,
  getDriverHistoricalSeasons,
  type DriverLifecycleRecord,
} from '@/services/driverLifecycleService'
import type { CareerRecord, CareerStateRecord } from '@/services/career'
import type { SeasonRecord } from '@/services/teamManagement'

export interface LifecycleTestScenarioResult {
  scenarioId: string
  name: string
  passed: boolean
  details: string
  diagnostics?: Record<string, unknown>
}

export interface LifecycleTestSuiteReport {
  suiteName: string
  passed: boolean
  totalChecks: number
  checksPassed: number
  scenarios: LifecycleTestScenarioResult[]
}

export function createMockCareer(overrides: Partial<CareerRecord> = {}): CareerRecord {
  return {
    id: 'career_dl_01',
    user_id: 'user_mock',
    name: 'Carreira Teste Lifecycle',
    initial_year: 2026,
    current_year: 2026,
    universe_type: 'f1_oficial',
    manager_archetype_id: 'mgr_0001',
    managed_team_id: 'team_0001',
    managed_team_power_factor: 100,
    master_seed: 'SEED_DL_01',
    rules_frozen: {} as any,
    created: '2026-01-01T00:00:00.000Z',
    updated: '2026-01-01T00:00:00.000Z',
    teams_config_frozen: [
      {
        teamId: 'team_0001',
        teamName: 'Equipe Teste 1',
        teamCode: 'EQ1',
        powerFactor: 1.0,
        driver1Id: 'pil_0002', // Fernando Alonso (veterano > 20 temporadas)
        driver2Id: 'gen_rookie_01', // Rookie (0 temporadas)
        engineId: 'eng_0001',
      },
      {
        teamId: 'team_0002',
        teamName: 'Equipe Teste 2',
        teamCode: 'EQ2',
        powerFactor: 1.0,
        driver1Id: 'pil_0091', // Yuki Tsunoda (5 temporadas)
        driver2Id: 'pil_0094', // Guanyu Zhou (4 temporadas)
        engineId: 'eng_0002',
      },
    ],
    ...overrides,
  }
}

export function createMockSeason(overrides: Partial<SeasonRecord> = {}): SeasonRecord {
  return {
    id: 'season_2026',
    career_id: 'career_dl_01',
    user_id: 'user_mock',
    year: 2026,
    status: 'IN_PROGRESS',
    current_round: 24,
    total_rounds: 24,
    created: '2026-01-01T00:00:00.000Z',
    updated: '2026-11-30T00:00:00.000Z',
    drivers_standings: [
      {
        driverId: 'pil_0002',
        driverName: 'Fernando Alonso',
        teamId: 'team_0001',
        teamName: 'Equipe Teste 1',
        points: 120,
        wins: 0,
        podiums: 2,
      },
      {
        driverId: 'pil_0091',
        driverName: 'Yuki Tsunoda',
        teamId: 'team_0002',
        teamName: 'Equipe Teste 2',
        points: 18,
        wins: 0,
        podiums: 0,
      },
      {
        driverId: 'pil_0094',
        driverName: 'Guanyu Zhou',
        teamId: 'team_0002',
        teamName: 'Equipe Teste 2',
        points: 4,
        wins: 0,
        podiums: 0,
      },
      {
        driverId: 'gen_rookie_01',
        driverName: 'Rookie Test',
        teamId: 'team_0001',
        teamName: 'Equipe Teste 1',
        points: 0,
        wins: 0,
        podiums: 0,
      },
    ],
    constructors_standings: [
      {
        teamId: 'team_0001',
        teamName: 'Equipe Teste 1',
        teamCode: 'EQ1',
        points: 120,
        wins: 0,
        podiums: 2,
      },
      {
        teamId: 'team_0002',
        teamName: 'Equipe Teste 2',
        teamCode: 'EQ2',
        points: 22,
        wins: 0,
        podiums: 0,
      },
    ],
    ...overrides,
  }
}

export function createMockCareerState(
  overrides: Partial<CareerStateRecord> = {},
): CareerStateRecord {
  return {
    id: 'state_dl_01',
    career_id: 'career_dl_01',
    user_id: 'user_mock',
    cash_balance: 50_000_000,
    cost_cap_budget: 135_000_000,
    cost_cap_spent: 0,
    team_morale: 80,
    sponsor_income_annual: 60_000_000,
    facilities_state: {},
    created: '2026-01-01T00:00:00.000Z',
    updated: '2026-01-01T00:00:00.000Z',
    contracts_ledger: {
      driver1: {
        driverId: 'pil_0002',
        salaryAnnual: 20_000_000,
        durationYears: 1,
      },
      driver2: {
        driverId: 'gen_rookie_01',
        salaryAnnual: 1_000_000,
        durationYears: 2,
      },
      engineSupplier: {
        engineId: 'eng_0001',
        costAnnual: 15_000_000,
        durationYears: 2,
      },
      driverLifecycles: {},
      driverVacancies: [],
    },
    ...overrides,
  }
}

export async function runDriverLifecycleSuite(): Promise<LifecycleTestSuiteReport> {
  const scenarios: LifecycleTestScenarioResult[] = []

  // DL-01: Piloto com menos de 5 temporadas NÃO é elegível
  {
    const state = createMockCareerState({
      contracts_ledger: {
        driver1: { driverId: 'pil_0002', salaryAnnual: 20_000_000, durationYears: 1 },
        driver2: { driverId: 'gen_rookie_01', salaryAnnual: 1_000_000, durationYears: 2 },
        engineSupplier: { engineId: 'eng_0001', costAnnual: 15_000_000, durationYears: 2 },
        driverLifecycles: {
          drv_rookie: {
            driverId: 'drv_rookie',
            status: 'ACTIVE',
            seasonsCompleted: 4,
          },
        },
      },
    })
    const elig = driverLifecycleService.isDriverEligibleForRetirement({
      driverId: 'drv_rookie',
      careerState: state,
      isSeasonClosure: true,
    })
    const prob = driverLifecycleService.calculateRetirementProbability({
      driverId: 'drv_rookie',
      seasonsCompleted: 4,
    })
    const passed = !elig.eligible && prob.probability === 0 && elig.seasonsCompleted === 4
    scenarios.push({
      scenarioId: 'DL-01',
      name: 'Piloto com menos de 5 temporadas não é elegível',
      passed,
      details: passed
        ? 'Piloto com 4 temporadas teve elegibilidade rejeitada e probabilidade fixada em 0%.'
        : `Falha: elegível=${elig.eligible}, prob=${prob.probability}`,
      diagnostics: { elig, prob },
    })
  }

  // DL-02: Piloto com exatamente 5 temporadas pode ser avaliado
  {
    const state = createMockCareerState({
      contracts_ledger: {
        driver1: { driverId: 'pil_0002', salaryAnnual: 20_000_000, durationYears: 1 },
        driver2: { driverId: 'gen_rookie_01', salaryAnnual: 1_000_000, durationYears: 2 },
        engineSupplier: { engineId: 'eng_0001', costAnnual: 15_000_000, durationYears: 2 },
        driverLifecycles: {
          drv_five_seasons: {
            driverId: 'drv_five_seasons',
            status: 'ACTIVE',
            seasonsCompleted: 5,
          },
        },
      },
    })
    const elig = driverLifecycleService.isDriverEligibleForRetirement({
      driverId: 'drv_five_seasons',
      careerState: state,
      isSeasonClosure: true,
    })
    const prob = driverLifecycleService.calculateRetirementProbability({
      driverId: 'drv_five_seasons',
      seasonsCompleted: 5,
    })
    const passed = elig.eligible && prob.probability > 0 && elig.seasonsCompleted === 5
    scenarios.push({
      scenarioId: 'DL-02',
      name: 'Piloto com exatamente 5 temporadas pode ser avaliado',
      passed,
      details: passed
        ? `Piloto com 5 temporadas foi considerado elegível (probabilidade calculada: ${(prob.probability * 100).toFixed(1)}%).`
        : `Falha: elegível=${elig.eligible}, prob=${prob.probability}`,
      diagnostics: { elig, prob },
    })
  }

  // DL-03: Idade NÃO força aposentadoria absoluta (sem 'if age >= X then retire')
  {
    // Piloto hipotético de 45 anos com 20 temporadas
    const probVet = driverLifecycleService.calculateRetirementProbability({
      driverId: 'pil_0002', // Fernando Alonso (44-45 anos)
      seasonsCompleted: 22,
      referenceDate: '2026-11-30T00:00:00.000Z',
    })
    // A probabilidade deve ser calibrada e estritamente menor que 1.0 (máx 0.75)
    const passed =
      probVet.probability < 1.0 && probVet.probability <= 0.75 && probVet.probability > 0.1
    scenarios.push({
      scenarioId: 'DL-03',
      name: 'Idade não força aposentadoria absoluta',
      passed,
      details: passed
        ? `Veterano idoso obteve probabilidade ${(probVet.probability * 100).toFixed(1)}% (estritamente < 1.0; sem corte absoluto).`
        : `Falha: probabilidade=${probVet.probability}`,
      diagnostics: { probVet },
    })
  }

  // DL-04: Veterano pode continuar ativo
  {
    const career = createMockCareer()
    const season = createMockSeason()
    const state = createMockCareerState()

    // Testar com sorteio determinístico forçado roll = 0.99 (maior que prob capped em 0.75)
    const decision = driverLifecycleService.evaluateDriverRetirement({
      driverId: 'pil_0002',
      career,
      season,
      careerState: state,
      isSeasonClosure: true,
      deterministicRoll: 0.99,
    })
    const passed = decision.eligible && !decision.decidedToRetire && decision.newStatus === 'ACTIVE'
    scenarios.push({
      scenarioId: 'DL-04',
      name: 'Veterano pode continuar ativo',
      passed,
      details: passed
        ? `Veterano Alonso permaneceu ACTIVE com roll=0.99 > prob ${(decision.probability * 100).toFixed(1)}%.`
        : `Falha: status=${decision.newStatus}, decided=${decision.decidedToRetire}`,
      diagnostics: { decision },
    })
  }

  // DL-05: Decisão ocorre somente no fechamento de temporada
  {
    const state = createMockCareerState({
      contracts_ledger: {
        driver1: { driverId: 'pil_0002', salaryAnnual: 20_000_000, durationYears: 1 },
        driver2: { driverId: 'gen_rookie_01', salaryAnnual: 1_000_000, durationYears: 2 },
        engineSupplier: { engineId: 'eng_0001', costAnnual: 15_000_000, durationYears: 2 },
        driverLifecycles: {
          pil_0002: {
            driverId: 'pil_0002',
            status: 'ACTIVE',
            seasonsCompleted: 21,
          },
        },
      },
    })
    // Tentativa fora do fechamento (durante GP: isSeasonClosure = false)
    const midSeasonElig = driverLifecycleService.isDriverEligibleForRetirement({
      driverId: 'pil_0002',
      careerState: state,
      isSeasonClosure: false,
    })
    // No fechamento
    const closureElig = driverLifecycleService.isDriverEligibleForRetirement({
      driverId: 'pil_0002',
      careerState: state,
      isSeasonClosure: true,
    })
    const passed = !midSeasonElig.eligible && closureElig.eligible
    scenarios.push({
      scenarioId: 'DL-05',
      name: 'Decisão ocorre somente no fechamento de temporada',
      passed,
      details: passed
        ? 'Elegibilidade rejeitada fora do fechamento e aceita no encerramento da temporada.'
        : `Falha: midSeasonElig=${midSeasonElig.eligible}, closureElig=${closureElig.eligible}`,
      diagnostics: { midSeasonElig, closureElig },
    })
  }

  // DL-06: RETIRING mantém piloto ativo até o fim do ano
  {
    const state = createMockCareerState({
      contracts_ledger: {
        driver1: { driverId: 'pil_0002', salaryAnnual: 20_000_000, durationYears: 1 },
        driver2: { driverId: 'gen_rookie_01', salaryAnnual: 1_000_000, durationYears: 2 },
        engineSupplier: { engineId: 'eng_0001', costAnnual: 15_000_000, durationYears: 2 },
        driverLifecycles: {
          pil_retiring: {
            driverId: 'pil_retiring',
            status: 'RETIRING',
            seasonsCompleted: 15,
          },
          pil_retired: {
            driverId: 'pil_retired',
            status: 'RETIRED',
            seasonsCompleted: 18,
          },
        },
      },
    })
    const isActiveRetiring = driverLifecycleService.isDriverActive(state, 'pil_retiring')
    const isActiveRetired = driverLifecycleService.isDriverActive(state, 'pil_retired')
    const passed = isActiveRetiring === true && isActiveRetired === false
    scenarios.push({
      scenarioId: 'DL-06',
      name: 'RETIRING mantém piloto ativo até fim do ano',
      passed,
      details: passed
        ? 'Piloto RETIRING é considerado ativo para correr; apenas RETIRED é bloqueado.'
        : `Falha: retiringActive=${isActiveRetiring}, retiredActive=${isActiveRetired}`,
      diagnostics: { isActiveRetiring, isActiveRetired },
    })
  }

  // DL-07: Rollover transforma RETIRING em RETIRED
  {
    const career = createMockCareer()
    const season = createMockSeason()
    const state = createMockCareerState({
      contracts_ledger: {
        driver1: { driverId: 'pil_0002', salaryAnnual: 20_000_000, durationYears: 1 },
        driver2: { driverId: 'gen_rookie_01', salaryAnnual: 1_000_000, durationYears: 2 },
        engineSupplier: { engineId: 'eng_0001', costAnnual: 15_000_000, durationYears: 2 },
        driverLifecycles: {
          pil_0002: {
            driverId: 'pil_0002',
            status: 'RETIRING',
            seasonsCompleted: 21,
          },
        },
      },
    })
    const rollover = await driverLifecycleService.processRolloverRetirements({
      career,
      targetYear: 2027,
      careerState: state,
      season,
    })
    const retiredRecord = rollover.updatedState.contracts_ledger?.driverLifecycles?.['pil_0002']
    const passed =
      retiredRecord?.status === 'RETIRED' &&
      retiredRecord.retiredAtSeason === 2027 &&
      rollover.newlyRetiredCount === 1
    scenarios.push({
      scenarioId: 'DL-07',
      name: 'Rollover transforma RETIRING em RETIRED',
      passed,
      details: passed
        ? `Rollover converteu status para RETIRED com retiredAtSeason=${retiredRecord?.retiredAtSeason}.`
        : `Falha: status=${retiredRecord?.status}, newlyRetiredCount=${rollover.newlyRetiredCount}`,
      diagnostics: { retiredRecord, rollover },
    })
  }

  // DL-08: Reload preserva status
  {
    const originalRecord: DriverLifecycleRecord = {
      driverId: 'pil_0091',
      status: 'RETIRING',
      seasonsCompleted: 6,
      decisionSeason: 2026,
      lastProbability: 0.12,
    }
    const state = createMockCareerState({
      contracts_ledger: {
        driver1: { driverId: 'pil_0002', salaryAnnual: 20_000_000, durationYears: 1 },
        driver2: { driverId: 'gen_rookie_01', salaryAnnual: 1_000_000, durationYears: 2 },
        engineSupplier: { engineId: 'eng_0001', costAnnual: 15_000_000, durationYears: 2 },
        driverLifecycles: {
          pil_0091: originalRecord,
        },
      },
    })
    // Simulação de serialização JSON e recuperação (save/load)
    const serialized = JSON.stringify(state)
    const reloaded = JSON.parse(serialized) as CareerStateRecord
    const retrieved = driverLifecycleService.getDriverLifecycle(reloaded, 'pil_0091')

    const passed =
      retrieved.status === 'RETIRING' &&
      retrieved.seasonsCompleted === 6 &&
      retrieved.decisionSeason === 2026 &&
      retrieved.lastProbability === 0.12
    scenarios.push({
      scenarioId: 'DL-08',
      name: 'Reload preserva status',
      passed,
      details: passed
        ? 'Estado de lifecycle serializado e recarregado manteve integridade exata dos campos.'
        : `Falha na recuperação de estado após reload.`,
      diagnostics: { retrieved },
    })
  }

  // DL-09: Decisão não duplica
  {
    const career = createMockCareer()
    const season = createMockSeason()
    const state = createMockCareerState()

    // 1ª Avaliação no fim de 2026
    const firstEval = await driverLifecycleService.evaluateSeasonRetirements({
      career,
      season,
      careerState: state,
    })
    // 2ª Avaliação na mesma temporada 2026
    const secondEval = await driverLifecycleService.evaluateSeasonRetirements({
      career,
      season,
      careerState: firstEval.updatedState,
    })
    const passed =
      firstEval.decisions.length > 0 &&
      secondEval.decisions.length === 0 &&
      secondEval.alreadyEvaluated
    scenarios.push({
      scenarioId: 'DL-09',
      name: 'Decisão não duplica na mesma temporada',
      passed,
      details: passed
        ? `Primeira avaliação tomou ${firstEval.decisions.length} decisões; segunda chamada reconheceu que já foi avaliado e não duplicou.`
        : `Falha: first=${firstEval.decisions.length}, second=${secondEval.decisions.length}`,
      diagnostics: {
        firstDecisions: firstEval.decisions.length,
        secondDecisions: secondEval.decisions.length,
      },
    })
  }

  // DL-10: Save antigo não sofre aposentadoria retroativa automática
  {
    // Save antigo com ledger vazio ou ausente
    const oldSaveState = createMockCareerState() as any
    oldSaveState.contracts_ledger = undefined
    const retrievedAlonso = driverLifecycleService.getDriverLifecycle(oldSaveState, 'pil_0002')
    const retrievedHamilton = driverLifecycleService.getDriverLifecycle(oldSaveState, 'pil_0036')
    const retrievedRookie = driverLifecycleService.getDriverLifecycle(oldSaveState, 'gen_rookie_99')

    const passed =
      retrievedAlonso.status === 'ACTIVE' &&
      retrievedAlonso.seasonsCompleted === 21 &&
      retrievedHamilton.status === 'ACTIVE' &&
      retrievedHamilton.seasonsCompleted === 19 &&
      retrievedRookie.status === 'ACTIVE' &&
      retrievedRookie.seasonsCompleted === 0
    scenarios.push({
      scenarioId: 'DL-10',
      name: 'Save antigo não sofre aposentadoria retroativa automática',
      passed,
      details: passed
        ? `Veteranos mantidos ACTIVE com contagem histórica segura (Alonso: ${retrievedAlonso.seasonsCompleted}, Hamilton: ${retrievedHamilton.seasonsCompleted}).`
        : `Falha: Alonso status=${retrievedAlonso.status}, Hamilton status=${retrievedHamilton.status}`,
      diagnostics: { retrievedAlonso, retrievedHamilton, retrievedRookie },
    })
  }

  // DL-11: Contrato não quebra no meio da temporada
  {
    const career = createMockCareer()
    const season = createMockSeason()
    const state = createMockCareerState()

    // Forçar decisão de aposentadoria no piloto 1 (roll = 0.0)
    const decision = driverLifecycleService.evaluateDriverRetirement({
      driverId: 'pil_0002',
      career,
      season,
      careerState: state,
      isSeasonClosure: true,
      deterministicRoll: 0.0,
    })
    // Ao decidir aposentar, status vira RETIRING (não RETIRED), permitindo terminar a temporada
    const passed = decision.decidedToRetire && decision.newStatus === 'RETIRING'
    scenarios.push({
      scenarioId: 'DL-11',
      name: 'Contrato não quebra no meio da temporada',
      passed,
      details: passed
        ? 'Decisão de aposentadoria resultou em RETIRING; piloto completa a temporada sem rescisão abrupta.'
        : `Falha: newStatus=${decision.newStatus}`,
      diagnostics: { decision },
    })
  }

  // DL-12: Nenhuma contratação IA é disparada (apenas flag de vaga / driverVacancies)
  {
    const career = createMockCareer()
    const season = createMockSeason()
    const state = createMockCareerState({
      contracts_ledger: {
        driver1: { driverId: 'pil_0002', salaryAnnual: 20_000_000, durationYears: 1 },
        driver2: { driverId: 'gen_rookie_01', salaryAnnual: 1_000_000, durationYears: 2 },
        engineSupplier: { engineId: 'eng_0001', costAnnual: 15_000_000, durationYears: 2 },
        driverLifecycles: {
          pil_0002: {
            driverId: 'pil_0002',
            status: 'RETIRING',
            seasonsCompleted: 21,
          },
        },
        driverVacancies: [],
      },
    })
    const rollover = await driverLifecycleService.processRolloverRetirements({
      career,
      targetYear: 2027,
      careerState: state,
      season,
    })
    const vacancies = rollover.updatedState.contracts_ledger?.driverVacancies || []
    // Deve registrar exatamente a vaga na equipe do piloto sem criar novo contrato IA
    const team1Vacancy = vacancies.find(
      (v) => v.teamId === 'team_0001' && v.vacatedByDriverId === 'pil_0002',
    )
    const passed =
      vacancies.length === 1 &&
      team1Vacancy !== undefined &&
      team1Vacancy.reason === 'RETIREMENT' &&
      team1Vacancy.seasonYear === 2027
    scenarios.push({
      scenarioId: 'DL-12',
      name: 'Nenhuma contratação IA é disparada, apenas flag de vaga registrado',
      passed,
      details: passed
        ? `Vaga registrada com sucesso em team_0001 (role: ${team1Vacancy?.seatRole}, season: 2027) sem disparo de contratação IA.`
        : `Falha: vagas=${vacancies.length}`,
      diagnostics: { vacancies, rolloverCount: rollover.newlyRetiredCount },
    })
  }

  const checksPassed = scenarios.filter((s) => s.passed).length
  const totalChecks = scenarios.length

  return {
    suiteName: 'DRIVER-LIFECYCLE-01: Elegibilidade e Decisão de Aposentadoria de Pilotos',
    passed: checksPassed === totalChecks,
    totalChecks,
    checksPassed,
    scenarios,
  }
}
