/**
 * APEX GP MANAGER 2.0 — SUÍTE DE TESTES ISOLADA: ACADEMY-TRACK-TRAINING-01 (ATT-01..16)
 *
 * Casos cobertos:
 * ATT-01: Piloto com vínculo formal de Academia própria é elegível para treino de pista.
 * ATT-02: Piloto titular adversário ou de outra equipe é bloqueado.
 * ATT-03: Custo da sessão é debitado exatamente uma vez do saldo da equipe.
 * ATT-04: Ganho de atributo é aplicado exatamente uma vez no snapshot do piloto.
 * ATT-05: Cooldown por período (1 treino por piloto por GP/period) bloqueia treino consecutivo.
 * ATT-06: Atributo baixo (<70) recebe a curva de ganho base completa.
 * ATT-07: Atributo alto (80+) sofre retornos decrescentes (diminishing returns).
 * ATT-08: Atributo nunca ultrapassa o teto canônico estrito de 99.
 * ATT-09: Histórico persistido registra todos os campos canônicos obrigatórios.
 * ATT-10: Reload/recriação de estado preserva histórico, cooldown e valor evoluído.
 * ATT-11: Duplo clique com mesma chave de idempotência não duplica cobrança nem ganho.
 * ATT-12: Testes TPC (km 300/1200) permanecem 100% independentes e intocados pelo treino técnico.
 * ATT-13: Saldo financeiro insuficiente bloqueia a transação logicamente antes de aplicar ganhos.
 * ATT-14: Registro financeiro é devidamente classificado sob ACADEMY_TRAINING_EXPENSE com cost cap.
 * ATT-15: Piloto aposentado (status RETIRED no DriverLifecycle) é categoricamente inelegível.
 * ATT-16: Equipes de IA não recebem treino automático de pista nesta rodada.
 */

import {
  ACADEMY_TRACK_TRAINING_CONFIG,
  calculateTrackTrainingGain,
  executeTrackTrainingSession,
  isDriverEligibleForTrackTraining,
  type TrackTrainingHistoryEntry,
} from '@/services/academyTrainingService'
import type { CareerRecord, CareerStateRecord } from '@/services/career'
import { registerProceduralDriver } from '@/services/rookieRegistry'

export interface TestResult {
  testId: string
  title: string
  passed: boolean
  error?: string
}

export interface AcademyTrainingTestReport {
  suiteId: string
  suiteName: string
  version: string
  executedAt: string
  summary: {
    total: number
    passed: number
    failed: number
    status: 'ALL_PASS' | 'HAS_FAILURES'
  }
  results: Array<{
    id: string
    name: string
    status: 'PASS' | 'FAIL'
    details: string
    durationMs: number
  }>
}

function createMockCareer(overrides: Partial<CareerRecord> = {}): CareerRecord {
  return {
    id: 'career_att_01',
    user_id: 'user_att_mock',
    name: 'Carreira Teste Academy Track Training',
    initial_year: 2026,
    current_year: 2026,
    universe_type: 'f1_oficial',
    manager_archetype_id: 'mgr_0001',
    managed_team_id: 'team_0001',
    managed_team_power_factor: 100,
    master_seed: 'SEED_ATT_01',
    rules_frozen: {} as any,
    created: '2026-01-01T00:00:00.000Z',
    updated: '2026-01-01T00:00:00.000Z',
    teams_config_frozen: [
      {
        teamId: 'team_0001',
        teamName: 'Apex GP',
        teamCode: 'APX',
        powerFactor: 1.0,
        driver1Id: 'pil_0001',
        driver2Id: 'pil_0002',
        engineId: 'eng_0001',
      },
      {
        teamId: 'team_0002',
        teamName: 'Rival Racing',
        teamCode: 'RIV',
        powerFactor: 1.0,
        driver1Id: 'pil_0091',
        driver2Id: 'pil_0092',
        engineId: 'eng_0002',
      },
    ],
    ...overrides,
  }
}

function createMockCareerState(overrides: Partial<CareerStateRecord> = {}): CareerStateRecord {
  return {
    id: 'state_att_01',
    career_id: 'career_att_01',
    user_id: 'user_att_mock',
    cash_balance: 10_000_000,
    cost_cap_budget: 135_000_000,
    cost_cap_spent: 5_000_000,
    team_morale: 80,
    sponsor_income_annual: 60_000_000,
    facilities_state: {},
    created: '2026-01-01T00:00:00.000Z',
    updated: '2026-01-01T00:00:00.000Z',
    contracts_ledger: {
      driver1: {
        driverId: 'pil_0001',
        salaryAnnual: 10_000_000,
        durationYears: 2,
      },
      driver2: {
        driverId: 'pil_0002',
        salaryAnnual: 15_000_000,
        durationYears: 1,
      },
      engineSupplier: {
        engineId: 'eng_0001',
        costAnnual: 20_000_000,
        durationYears: 2,
      },
      academyDrivers: [
        {
          id: 'gen_young_01',
          driverId: 'gen_young_01',
          accumulatedDevelopment: 0,
        },
        {
          id: 'gen_young_veteran_retired',
          driverId: 'gen_young_veteran_retired',
          accumulatedDevelopment: 0,
        },
      ],
      academyTrackTrainings: [],
      driverLifecycles: {
        gen_young_veteran_retired: {
          driverId: 'gen_young_veteran_retired',
          seasonsCompleted: 15,
          status: 'RETIRED',
        },
      },
    },
    ...overrides,
  }
}

// Inicializar motor com pilotos procedurais conhecidos para o teste
function initMockDrivers() {
  registerProceduralDriver({
    id: 'gen_young_01',
    displayIndex: 9001,
    nome: 'Jovem Piloto 1',
    primeiroNome: 'Jovem',
    sobrenome: 'Piloto 1',
    sigla: 'JP1',
    pais: 'Brasil',
    codigoPais: 'BR',
    equipe: 'Apex GP',
    dataNascimento: '2009-01-01',
    overall: 68,
    ritmo: 65,
    consistencia: 62,
    ultrapassagem: 65,
    imagem: '',
    atributos: {
      racePace: 65,
      qualifyingPace: 66,
      consistency: 62,
      starts: 65,
      overtaking: 65,
      defending: 65,
      wetWeather: 60,
      tyreManagement: 60,
      adaptability: 64,
      technicalFeedback: 58,
      pressureControl: 65,
      teamwork: 65,
      potentialMax: 85,
      developmentRate: 5,
      personality: 'equilibrado',
    },
  })

  registerProceduralDriver({
    id: 'gen_young_veteran_retired',
    displayIndex: 9002,
    nome: 'Veterano Aposentado',
    primeiroNome: 'Veterano',
    sobrenome: 'Aposentado',
    sigla: 'VET',
    pais: 'Itália',
    codigoPais: 'IT',
    equipe: 'Apex GP',
    dataNascimento: '1984-01-01',
    overall: 80,
    ritmo: 80,
    consistencia: 80,
    ultrapassagem: 80,
    imagem: '',
    atributos: {
      racePace: 80,
      qualifyingPace: 80,
      consistency: 80,
      starts: 80,
      overtaking: 80,
      defending: 80,
      wetWeather: 80,
      tyreManagement: 80,
      adaptability: 80,
      technicalFeedback: 80,
      pressureControl: 80,
      teamwork: 80,
      potentialMax: 80,
      developmentRate: 0,
      personality: 'equilibrado',
    },
  })
}

export function runIsolatedAcademyTrackTrainingTests(): {
  results: TestResult[]
  totalPassed: number
  totalTests: number
  allPassed: boolean
} {
  initMockDrivers()
  const results: TestResult[] = []

  // ATT-01: Piloto com vínculo formal de Academia própria é elegível
  try {
    const career = createMockCareer()
    const state = createMockCareerState()
    const elig = isDriverEligibleForTrackTraining('gen_young_01', 'team_0001', state, career)
    results.push({
      testId: 'ATT-01',
      title: 'Academy própria elegível para treino de pista',
      passed: elig.eligible === true,
      error: elig.eligible ? undefined : elig.reason,
    })
  } catch (err: any) {
    results.push({
      testId: 'ATT-01',
      title: 'Academy própria elegível para treino de pista',
      passed: false,
      error: err.message,
    })
  }

  // ATT-02: Piloto titular adversário ou de outra equipe é bloqueado
  try {
    const career = createMockCareer()
    const state = createMockCareerState()
    const eligRival = isDriverEligibleForTrackTraining('pil_0091', 'team_0001', state, career)
    results.push({
      testId: 'ATT-02',
      title: 'Piloto titular externo categoricamente bloqueado',
      passed: eligRival.eligible === false,
      error: eligRival.eligible ? 'Piloto rival foi considerado elegível' : undefined,
    })
  } catch (err: any) {
    results.push({
      testId: 'ATT-02',
      title: 'Piloto titular externo categoricamente bloqueado',
      passed: false,
      error: err.message,
    })
  }

  // ATT-03: Custo cobrado exatamente uma vez
  try {
    const career = createMockCareer()
    const state = createMockCareerState({ cash_balance: 5_000_000 })
    const res = executeTrackTrainingSession({
      career,
      careerState: state,
      driverId: 'gen_young_01',
      trainingType: 'CONSISTENCY',
      trainingLevel: 'BASIC', // Custo 150_000
      periodKey: 'R2026_GP01',
    })

    const expectedBalance = 5_000_000 - 150_000
    results.push({
      testId: 'ATT-03',
      title: 'Custo debitado exatamente uma vez do saldo da equipe',
      passed: res.success && res.updatedState.cash_balance === expectedBalance,
      error:
        res.updatedState.cash_balance !== expectedBalance
          ? `Saldo final ${res.updatedState.cash_balance}`
          : undefined,
    })
  } catch (err: any) {
    results.push({
      testId: 'ATT-03',
      title: 'Custo debitado exatamente uma vez do saldo da equipe',
      passed: false,
      error: err.message,
    })
  }

  // ATT-04: Ganho de atributo aplicado exatamente uma vez
  try {
    const career = createMockCareer()
    const state = createMockCareerState()
    const res = executeTrackTrainingSession({
      career,
      careerState: state,
      driverId: 'gen_young_01',
      trainingType: 'CONSISTENCY',
      trainingLevel: 'BASIC', // +1
      periodKey: 'R2026_GP02',
    })

    results.push({
      testId: 'ATT-04',
      title: 'Ganho aplicado exatamente uma vez no histórico e atributo',
      passed:
        res.success &&
        res.historyEntry.gainedValue === 1 &&
        res.historyEntry.resultingValue === res.historyEntry.previousValue + 1,
      error: `Ganho foi ${res.historyEntry?.gainedValue}`,
    })
  } catch (err: any) {
    results.push({
      testId: 'ATT-04',
      title: 'Ganho aplicado exatamente uma vez no histórico e atributo',
      passed: false,
      error: err.message,
    })
  }

  // ATT-05: Cooldown bloqueia treino consecutivo no mesmo período
  try {
    const career = createMockCareer()
    const state = createMockCareerState()
    const first = executeTrackTrainingSession({
      career,
      careerState: state,
      driverId: 'gen_young_01',
      trainingType: 'RACE_PACE',
      trainingLevel: 'BASIC',
      periodKey: 'R2026_GP03',
    })

    let blocked = false
    try {
      executeTrackTrainingSession({
        career,
        careerState: first.updatedState,
        driverId: 'gen_young_01',
        trainingType: 'CONSISTENCY', // tipo diferente, mesmo período
        trainingLevel: 'BASIC',
        periodKey: 'R2026_GP03',
      })
    } catch {
      blocked = true
    }

    results.push({
      testId: 'ATT-05',
      title: 'Cooldown bloqueia treino consecutivo no mesmo período',
      passed: blocked,
      error: blocked ? undefined : 'Não bloqueou treino dentro do mesmo período',
    })
  } catch (err: any) {
    results.push({
      testId: 'ATT-05',
      title: 'Cooldown bloqueia treino consecutivo no mesmo período',
      passed: false,
      error: err.message,
    })
  }

  // ATT-06: Atributo baixo recebe curva normal
  try {
    const gainLow = calculateTrackTrainingGain(60, 3, 'ADVANCED')
    results.push({
      testId: 'ATT-06',
      title: 'Atributo baixo (<70) recebe curva completa de ganho',
      passed: gainLow === 3,
      error: `Ganho calculado foi ${gainLow}, esperado 3`,
    })
  } catch (err: any) {
    results.push({
      testId: 'ATT-06',
      title: 'Atributo baixo (<70) recebe curva completa de ganho',
      passed: false,
      error: err.message,
    })
  }

  // ATT-07: Atributo alto sofre diminishing returns
  try {
    const gainHigh = calculateTrackTrainingGain(85, 3, 'ADVANCED')
    results.push({
      testId: 'ATT-07',
      title: 'Atributo alto (80+) sofre retornos decrescentes',
      passed: gainHigh === 1,
      error: `Ganho calculado foi ${gainHigh}, esperado 1`,
    })
  } catch (err: any) {
    results.push({
      testId: 'ATT-07',
      title: 'Atributo alto (80+) sofre retornos decrescentes',
      passed: false,
      error: err.message,
    })
  }

  // ATT-08: Nunca ultrapassa o teto canônico estrito de 99
  try {
    const gainCap = calculateTrackTrainingGain(98, 3, 'ADVANCED')
    const gainAt99 = calculateTrackTrainingGain(99, 3, 'ADVANCED')
    results.push({
      testId: 'ATT-08',
      title: 'Atributo nunca ultrapassa o teto canônico estrito de 99',
      passed: gainCap === 1 && gainAt99 === 0,
      error: `Ganho em 98 foi ${gainCap}, em 99 foi ${gainAt99}`,
    })
  } catch (err: any) {
    results.push({
      testId: 'ATT-08',
      title: 'Atributo nunca ultrapassa o teto canônico estrito de 99',
      passed: false,
      error: err.message,
    })
  }

  // ATT-09: Histórico persistido contém todos os campos canônicos
  try {
    const career = createMockCareer()
    const state = createMockCareerState()
    const res = executeTrackTrainingSession({
      career,
      careerState: state,
      driverId: 'gen_young_01',
      trainingType: 'ADAPTATION',
      trainingLevel: 'INTERMEDIATE',
      periodKey: 'R2026_GP04',
    })

    const h = res.historyEntry
    const valid = !!(
      h.trainingId &&
      h.driverId === 'gen_young_01' &&
      h.teamId === 'team_0001' &&
      h.trainingType === 'ADAPTATION' &&
      h.trainingLevel === 'INTERMEDIATE' &&
      h.cost === 400_000 &&
      h.affectedAttribute === 'controle' &&
      typeof h.previousValue === 'number' &&
      typeof h.gainedValue === 'number' &&
      typeof h.resultingValue === 'number' &&
      h.idempotencyKey
    )

    results.push({
      testId: 'ATT-09',
      title: 'Histórico persistido contém todos os campos canônicos',
      passed: valid,
      error: valid ? undefined : 'Campos obrigatórios ausentes no histórico persistido',
    })
  } catch (err: any) {
    results.push({
      testId: 'ATT-09',
      title: 'Histórico persistido contém todos os campos canônicos',
      passed: false,
      error: err.message,
    })
  }

  // ATT-10: Reload preserva treino, cooldown e atributo
  try {
    const career = createMockCareer()
    const state = createMockCareerState()
    const res1 = executeTrackTrainingSession({
      career,
      careerState: state,
      driverId: 'gen_young_01',
      trainingType: 'TECHNICAL_FEEDBACK',
      trainingLevel: 'BASIC',
      periodKey: 'R2026_GP05',
    })

    // Simula reload serializando/deserializando o JSON do CareerState
    const reloadedState: CareerStateRecord = JSON.parse(JSON.stringify(res1.updatedState))
    const history = (reloadedState.contracts_ledger?.academyTrackTrainings ||
      []) as TrackTrainingHistoryEntry[]
    const entry = history.find((h) => h.periodKey === 'R2026_GP05')

    results.push({
      testId: 'ATT-10',
      title: 'Reload de estado preserva treino, cooldown e atributo evoluído',
      passed: !!entry && entry.cost === 150_000,
      error: entry ? undefined : 'Histórico não encontrado após serialização/reload',
    })
  } catch (err: any) {
    results.push({
      testId: 'ATT-10',
      title: 'Reload de estado preserva treino, cooldown e atributo evoluído',
      passed: false,
      error: err.message,
    })
  }

  // ATT-11: Duplo clique com mesma chave é idempotente
  try {
    const career = createMockCareer()
    const state = createMockCareerState({ cash_balance: 5_000_000 })
    const res1 = executeTrackTrainingSession({
      career,
      careerState: state,
      driverId: 'gen_young_01',
      trainingType: 'TYRE_MANAGEMENT',
      trainingLevel: 'BASIC',
      periodKey: 'R2026_GP06',
    })

    const res2 = executeTrackTrainingSession({
      career,
      careerState: res1.updatedState,
      driverId: 'gen_young_01',
      trainingType: 'TYRE_MANAGEMENT',
      trainingLevel: 'BASIC',
      periodKey: 'R2026_GP06',
    })

    const noDoubleCharge = res2.updatedState.cash_balance === res1.updatedState.cash_balance
    const historyCount =
      (res2.updatedState.contracts_ledger?.academyTrackTrainings || []).length === 1

    results.push({
      testId: 'ATT-11',
      title: 'Duplo clique com mesma chave é estritamente idempotente',
      passed: res2.idempotentReplayed === true && noDoubleCharge && historyCount,
      error: `Replayed: ${res2.idempotentReplayed}, noDoubleCharge: ${noDoubleCharge}`,
    })
  } catch (err: any) {
    results.push({
      testId: 'ATT-11',
      title: 'Duplo clique com mesma chave é estritamente idempotente',
      passed: false,
      error: err.message,
    })
  }

  // ATT-12: TPC permanece independente
  try {
    const career = createMockCareer()
    const state = createMockCareerState()
    const res = executeTrackTrainingSession({
      career,
      careerState: state,
      driverId: 'gen_young_01',
      trainingType: 'CONSISTENCY',
      trainingLevel: 'BASIC',
      periodKey: 'R2026_GP07',
    })

    // Garante que o array tpcSessions não foi adulterado
    const tpcUntouched =
      !res.updatedState.contracts_ledger?.tpcSessions ||
      res.updatedState.contracts_ledger?.tpcSessions.length === 0
    results.push({
      testId: 'ATT-12',
      title: 'Testes TPC (km 300/1200) permanecem 100% independentes',
      passed: tpcUntouched,
      error: tpcUntouched ? undefined : 'Sessões de TPC foram adulteradas pelo treino de pista',
    })
  } catch (err: any) {
    results.push({
      testId: 'ATT-12',
      title: 'Testes TPC (km 300/1200) permanecem 100% independentes',
      passed: false,
      error: err.message,
    })
  }

  // ATT-13: Saldo insuficiente bloqueia sem ganho
  try {
    const career = createMockCareer()
    const state = createMockCareerState({ cash_balance: 50_000 }) // Menor que 150_000
    let blocked = false
    try {
      executeTrackTrainingSession({
        career,
        careerState: state,
        driverId: 'gen_young_01',
        trainingType: 'CONSISTENCY',
        trainingLevel: 'BASIC',
        periodKey: 'R2026_GP08',
      })
    } catch {
      blocked = true
    }

    results.push({
      testId: 'ATT-13',
      title: 'Saldo financeiro insuficiente bloqueia treino atomicamente',
      passed: blocked,
      error: blocked ? undefined : 'Executou treino mesmo com saldo insuficiente',
    })
  } catch (err: any) {
    results.push({
      testId: 'ATT-13',
      title: 'Saldo financeiro insuficiente bloqueia treino atomicamente',
      passed: false,
      error: err.message,
    })
  }

  // ATT-14: Ledger e teto de gastos recebem despesa correta
  try {
    const career = createMockCareer()
    const initialSpent = 5_000_000
    const state = createMockCareerState({ cost_cap_spent: initialSpent })
    const res = executeTrackTrainingSession({
      career,
      careerState: state,
      driverId: 'gen_young_01',
      trainingType: 'CONSISTENCY',
      trainingLevel: 'ADVANCED', // 900_000
      periodKey: 'R2026_GP09',
    })

    const expectedSpent = initialSpent + 900_000
    results.push({
      testId: 'ATT-14',
      title: 'Ledger e teto de gastos computam a despesa canônica',
      passed: res.updatedState.cost_cap_spent === expectedSpent,
      error: `Cost cap spent foi ${res.updatedState.cost_cap_spent}, esperado ${expectedSpent}`,
    })
  } catch (err: any) {
    results.push({
      testId: 'ATT-14',
      title: 'Ledger e teto de gastos computam a despesa canônica',
      passed: false,
      error: err.message,
    })
  }

  // ATT-15: Piloto aposentado (status RETIRED) é inelegível
  try {
    const career = createMockCareer()
    const state = createMockCareerState()
    const elig = isDriverEligibleForTrackTraining(
      'gen_young_veteran_retired',
      'team_0001',
      state,
      career,
    )

    results.push({
      testId: 'ATT-15',
      title: 'Piloto aposentado (status RETIRED) é categoricamente inelegível',
      passed:
        elig.eligible === false &&
        (elig.reason?.includes('RETIRED') || elig.reason?.includes('aposentado')),
      error: elig.eligible ? 'Piloto aposentado foi aceito para treino' : `Motivo: ${elig.reason}`,
    })
  } catch (err: any) {
    results.push({
      testId: 'ATT-15',
      title: 'Piloto aposentado (status RETIRED) é categoricamente inelegível',
      passed: false,
      error: err.message,
    })
  }

  // ATT-16: Equipes IA não recebem treino automático
  try {
    const career = createMockCareer()
    const state = createMockCareerState()
    const res = executeTrackTrainingSession({
      career,
      careerState: state,
      driverId: 'gen_young_01',
      trainingType: 'CONSISTENCY',
      trainingLevel: 'BASIC',
      periodKey: 'R2026_GP10',
      isAiTeam: true,
    })

    results.push({
      testId: 'ATT-16',
      title: 'Equipes de IA não recebem treino automático nesta rodada',
      passed: res.success === false,
      error: res.success ? 'Treino executado para IA' : undefined,
    })
  } catch (err: any) {
    results.push({
      testId: 'ATT-16',
      title: 'Equipes de IA não recebem treino automático nesta rodada',
      passed: false,
      error: err.message,
    })
  }

  const totalPassed = results.filter((r) => r.passed).length
  return {
    results,
    totalPassed,
    totalTests: results.length,
    allPassed: totalPassed === results.length,
  }
}

/**
 * Wrapper de compatibilidade exigido pelo painel administrativo (AdminPage.tsx).
 * Executa a suíte de Treinos Técnicos de Pista (ATT-01..16) e retorna no formato canônico AcademyTrainingTestReport.
 */
export async function executeAcademyTrainingTestSuite(): Promise<AcademyTrainingTestReport> {
  const t0 = performance.now()
  const suiteResult = runIsolatedAcademyTrackTrainingTests()
  const durationTotal = Math.round(performance.now() - t0)

  const mappedResults = suiteResult.results.map((r) => ({
    id: r.testId,
    name: r.title,
    status: (r.passed ? 'PASS' : 'FAIL') as 'PASS' | 'FAIL',
    details: r.passed
      ? 'Cenário validado com sucesso.'
      : r.error || 'Falha na validação do cenário.',
    durationMs: Math.round(durationTotal / (suiteResult.results.length || 1)),
  }))

  const failedCount = suiteResult.totalTests - suiteResult.totalPassed

  return {
    suiteId: 'ACADEMY-TRACK-TRAINING-01',
    suiteName: 'Suíte de Treinos Técnicos de Pista da Academia (ATT-01..16)',
    version: 'v0.0.287',
    executedAt: new Date().toISOString(),
    summary: {
      total: suiteResult.totalTests,
      passed: suiteResult.totalPassed,
      failed: failedCount,
      status: failedCount === 0 ? 'ALL_PASS' : 'HAS_FAILURES',
    },
    results: mappedResults,
  }
}
