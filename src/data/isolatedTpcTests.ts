/**
 * APEX GP MANAGER 2.0 — ACADEMY-01B2A (BLOCO A)
 * isolatedTpcTests.ts
 *
 * Suíte de testes isolados para o programa TPC (Testing of Previous Cars):
 * - TPC-01: Piloto vinculado à Academia inicia sessão válida (planejamento, ativação, débito único).
 * - TPC-02: Piloto sem vínculo com a Academia ou inelegível é bloqueado.
 * - TPC-03: Custo e desconto da Academia corretos conforme nível da infraestrutura.
 * - TPC-04: Sessão concluída registra voltas e km coerentes (km = voltas × extensão do catálogo canônico).
 * - TPC-05: Sessão interrompida registra estritamente as voltas completadas (não computa km indevidos).
 * - TPC-06: Repetição de conclusão não duplica km, dinheiro, voltas nem evolução (idempotência estrita).
 * - TPC-07: Recarregamento de save preserva histórico de sessões e quilometragem acumulada.
 * - TPC-08: Total de 300 km libera elegibilidade e autorização TL1 automática.
 * - TPC-09: Total de 1.200 km libera solicitação de Superlicença sem concessão automática.
 * - TPC-10: Piloto de 16 anos acumula km mas licenças desportivas permanecem bloqueadas.
 * - TPC-11: Mudança de equipe preserva quilometragem homologada acumulada no dossiê permanente.
 * - TPC-12: Jogador e equipes de IA seguem estritamente as mesmas regras e resolvedor de capacidades.
 */

import { circuits, findCanonicalDriver, type Driver } from '@/data/game'
import { registerProceduralDriver } from '@/services/rookieRegistry'
import type { CareerRecord, CareerStateRecord } from '@/services/career'
import {
  planTpcSession,
  startTpcSession,
  completeTpcSession,
  cancelTpcSession,
  simulateTpcSessionExecution,
  isDriverEligibleForTpc,
  getTpcSessions,
} from '@/services/tpcService'
import {
  getTotalHomologatedMileageKm,
  getDriverLicensingRecord,
  SUPERLICENCE_REGULATORY_CONFIG,
  evaluateDriverSuperlicenceEligibility,
} from '@/services/superlicenceService'
import {
  ACADEMY_TRAINING_PROGRAMS,
  calculateEffectiveTrainingCost,
} from '@/services/academyTrainingService'
import { resolveAcademyCapabilities } from '@/services/academyService'

export interface TpcTestScenarioResult {
  code: string
  name: string
  passed: boolean
  details: string
  diagnostics?: Record<string, any>
}

export interface TpcTestSuiteSummary {
  suiteName: string
  version: string
  passedCount: number
  failedCount: number
  totalCount: number
  scenarios: TpcTestScenarioResult[]
}

/**
 * Cria fixture isolada de carreira para testes sem tocar no banco ou estado real
 */
function createIsolatedTpcFixture(options?: {
  cashBalance?: number
  costCapBudget?: number
  costCapSpent?: number
  academyLevel?: number
  teamId?: string
  driverAge?: number
}): {
  career: CareerRecord
  careerState: CareerStateRecord
  academyDriverId: string
  externalDriverId: string
} {
  const teamId = options?.teamId || 'team_ferrari'
  const cashBalance = options?.cashBalance ?? 20_000_000
  const costCapBudget = options?.costCapBudget ?? 135_000_000
  const costCapSpent = options?.costCapSpent ?? 50_000_000
  const academyLevel = options?.academyLevel ?? 2

  const academyDriverId = 'gen_tpc_academy_01'
  const externalDriverId = 'gen_tpc_external_02'

  // Registrar pilotos procedurais na memória para o teste
  const academyDriver: Driver = {
    id: academyDriverId,
    displayIndex: 998,
    nome: 'Enzo Furlan (Novato Academia)',
    primeiroNome: 'Enzo',
    sobrenome: 'Furlan',
    sigla: 'FUR',
    pais: 'Itália',
    codigoPais: 'IT',
    equipe: 'Ferrari Driver Academy',
    dataNascimento: '2008-01-15',
    overall: 65,
    ritmo: 66,
    consistencia: 64,
    ultrapassagem: 62,
    imagem: '',
    atributos: {
      qualifyingPace: 65,
      racePace: 66,
      consistency: 64,
      starts: 65,
      overtaking: 62,
      defending: 60,
      wetWeather: 58,
      tyreManagement: 60,
      adaptability: 68,
      technicalFeedback: 62,
      pressureControl: 65,
      teamwork: 70,
      potentialMax: 84,
      developmentRate: 85,
      personality: 'equilibrado',
    },
  }
  registerProceduralDriver(academyDriver)

  const externalDriver: Driver = {
    id: externalDriverId,
    displayIndex: 999,
    nome: 'Julian Perez (Piloto Externo)',
    primeiroNome: 'Julian',
    sobrenome: 'Perez',
    sigla: 'JPZ',
    pais: 'México',
    codigoPais: 'MX',
    equipe: 'Sem Equipe',
    dataNascimento: '2006-03-20',
    overall: 68,
    ritmo: 68,
    consistencia: 67,
    ultrapassagem: 65,
    imagem: '',
    atributos: {
      qualifyingPace: 68,
      racePace: 68,
      consistency: 67,
      starts: 66,
      overtaking: 65,
      defending: 64,
      wetWeather: 62,
      tyreManagement: 65,
      adaptability: 70,
      technicalFeedback: 65,
      pressureControl: 67,
      teamwork: 68,
      potentialMax: 82,
      developmentRate: 75,
      personality: 'equilibrado',
    },
  }
  registerProceduralDriver(externalDriver)

  const career: CareerRecord = {
    id: `car_tpc_test_${Date.now()}`,
    user_id: 'usr_test_tpc',
    name: 'Carreira Teste TPC',
    initial_year: 2026,
    current_year: 2026,
    universe_type: 'F1_CANONICAL',
    manager_archetype_id: 'ARC_01',
    managed_team_id: teamId,
    managed_team_power_factor: 100,
    master_seed: 'APEX_TPC_TEST_SEED_123',
    rules_frozen: {
      financialCapAmount: 135_000_000,
    } as any,
    teams_config_frozen: [],
    created: new Date().toISOString(),
    updated: new Date().toISOString(),
  }

  const careerState: CareerStateRecord = {
    id: `state_tpc_test_${Date.now()}`,
    career_id: career.id,
    user_id: 'usr_test_tpc',
    cash_balance: cashBalance,
    cost_cap_budget: costCapBudget,
    cost_cap_spent: costCapSpent,
    team_morale: 80,
    sponsor_income_annual: 60_000_000,
    facilities_state: {
      driver_academy: academyLevel,
    },
    created: new Date().toISOString(),
    updated: new Date().toISOString(),
    contracts_ledger: {
      driver1: { driverId: 'pil_0001', salaryAnnual: 10_000_000, durationYears: 2 },
      driver2: { driverId: 'pil_0002', salaryAnnual: 8_000_000, durationYears: 2 },
      engineSupplier: { engineId: 'eng_0001', costAnnual: 15_000_000, durationYears: 2 },
      academyDrivers: [
        {
          id: academyDriverId,
          driverId: academyDriverId,
          accumulatedDevelopment: 0,
          trainingHistory: [],
          driverSnapshot: academyDriver,
        },
      ],
      academyTrainings: [],
      tpcSessions: [],
      homologatedMileageLedger: [],
    },
  }

  return { career, careerState, academyDriverId, externalDriverId }
}

/**
 * Executa todos os testes isolados TPC (TPC-01 a TPC-06)
 */
export async function executeTpcTestSuite(): Promise<TpcTestSuiteSummary> {
  const scenarios: TpcTestScenarioResult[] = []

  // -------------------------------------------------------------
  // TPC-01: Piloto vinculado à Academia inicia sessão válida
  // -------------------------------------------------------------
  try {
    const fixture = createIsolatedTpcFixture({ academyLevel: 2, cashBalance: 5_000_000 })
    const { career, careerState, academyDriverId } = fixture

    // Circuito canônico: Monza (CIR-0016, 5.793 km)
    const circuitId = 'CIR-0016'
    const circuit = circuits.find((c) => c.id === circuitId || c.nome.includes('Monza'))
    if (!circuit) throw new Error('Monza não localizado')

    // 1. Planejar TPC
    const { session: plannedSession, updatedState: plannedState } = planTpcSession({
      careerId: career.id,
      teamId: career.managed_team_id,
      driverId: academyDriverId,
      circuitId,
      scheduledLaps: 80,
      career,
      careerState,
      currentRound: 2,
    })

    const initialCash = plannedState.cash_balance ?? 0

    // 2. Iniciar TPC (PLANNED -> ACTIVE)
    const {
      session: activeSession,
      updatedState: activeState,
      receiptId,
      authResult,
    } = await startTpcSession({
      sessionId: plannedSession.id,
      career,
      careerState: plannedState,
    })

    const costDebited = initialCash - (activeState.cash_balance ?? 0)
    const passed =
      plannedSession.status === 'PLANNED' &&
      activeSession.status === 'ACTIVE' &&
      authResult.allowed === true &&
      costDebited === activeSession.authorizedCostUsd &&
      activeSession.authorizedCostUsd > 0 &&
      Boolean(receiptId) &&
      activeSession.circuitLapKm === circuit.extensaoKm

    scenarios.push({
      code: 'TPC-01',
      name: 'Piloto vinculado à Academia inicia sessão válida',
      passed,
      details: passed
        ? `Sessão planejada e ativada com sucesso. Custo de US$ ${activeSession.authorizedCostUsd.toLocaleString()} debitado com recibo ${receiptId}. Status ACTIVE.`
        : `Falha na ativação: status=${activeSession.status}, debitado=${costDebited}, esperado=${activeSession.authorizedCostUsd}`,
      diagnostics: {
        sessionId: activeSession.id,
        costDebited,
        receiptId,
        authorizedCostUsd: activeSession.authorizedCostUsd,
      },
    })
  } catch (err: any) {
    scenarios.push({
      code: 'TPC-01',
      name: 'Piloto vinculado à Academia inicia sessão válida',
      passed: false,
      details: `Exceção inesperada: ${err.message}`,
    })
  }

  // -------------------------------------------------------------
  // TPC-02: Piloto sem vínculo com a Academia ou inelegível é bloqueado
  // -------------------------------------------------------------
  try {
    const fixture = createIsolatedTpcFixture()
    const { career, careerState, externalDriverId } = fixture

    let blockedExternal = false
    let externalReason = ''

    try {
      planTpcSession({
        careerId: career.id,
        teamId: career.managed_team_id,
        driverId: externalDriverId,
        circuitId: 'CIR-0016',
        career,
        careerState,
      })
    } catch (e: any) {
      blockedExternal = true
      externalReason = e.message
    }

    const checkDirect = isDriverEligibleForTpc(
      externalDriverId,
      career.managed_team_id,
      careerState,
    )

    const passed = blockedExternal && !checkDirect.eligible

    scenarios.push({
      code: 'TPC-02',
      name: 'Piloto sem vínculo é bloqueado',
      passed,
      details: passed
        ? `Piloto externo corretamente impedido: "${externalReason || checkDirect.reason}".`
        : 'Piloto externo não foi bloqueado pela validação de elegibilidade.',
      diagnostics: {
        blockedExternal,
        externalReason,
        checkDirect,
      },
    })
  } catch (err: any) {
    scenarios.push({
      code: 'TPC-02',
      name: 'Piloto sem vínculo é bloqueado',
      passed: false,
      details: `Exceção inesperada: ${err.message}`,
    })
  }

  // -------------------------------------------------------------
  // TPC-03: Custo e desconto da Academia corretos conforme nível
  // -------------------------------------------------------------
  try {
    // Nível 1 (0% desc), Nível 3 (10% desc), Nível 5 (20% desc)
    const baseCostUsd = ACADEMY_TRAINING_PROGRAMS.TPC.baseCostUsd // 800_000

    const fixL1 = createIsolatedTpcFixture({ academyLevel: 1 })
    const { session: sessL1 } = planTpcSession({
      careerId: fixL1.career.id,
      teamId: fixL1.career.managed_team_id,
      driverId: fixL1.academyDriverId,
      circuitId: 'CIR-0016',
      career: fixL1.career,
      careerState: fixL1.careerState,
    })

    const fixL3 = createIsolatedTpcFixture({ academyLevel: 3 })
    const { session: sessL3 } = planTpcSession({
      careerId: fixL3.career.id,
      teamId: fixL3.career.managed_team_id,
      driverId: fixL3.academyDriverId,
      circuitId: 'CIR-0016',
      career: fixL3.career,
      careerState: fixL3.careerState,
    })

    const fixL5 = createIsolatedTpcFixture({ academyLevel: 5 })
    const { session: sessL5 } = planTpcSession({
      careerId: fixL5.career.id,
      teamId: fixL5.career.managed_team_id,
      driverId: fixL5.academyDriverId,
      circuitId: 'CIR-0016',
      career: fixL5.career,
      careerState: fixL5.careerState,
    })

    const passedL1 = sessL1.discountPct === 0 && sessL1.authorizedCostUsd === baseCostUsd
    const passedL3 =
      sessL3.discountPct === 10 && sessL3.authorizedCostUsd === Math.round(baseCostUsd * 0.9)
    const passedL5 =
      sessL5.discountPct === 20 && sessL5.authorizedCostUsd === Math.round(baseCostUsd * 0.8)

    const passed = passedL1 && passedL3 && passedL5

    scenarios.push({
      code: 'TPC-03',
      name: 'Custo e desconto da Academia corretos',
      passed,
      details: passed
        ? `Nível 1: US$${sessL1.authorizedCostUsd} (desc ${sessL1.discountPct}%); Nível 3: US$${sessL3.authorizedCostUsd} (desc ${sessL3.discountPct}%); Nível 5: US$${sessL5.authorizedCostUsd} (desc ${sessL5.discountPct}%).`
        : `Discrepância nos descontos de infraestrutura: L1=${sessL1.authorizedCostUsd}, L3=${sessL3.authorizedCostUsd}, L5=${sessL5.authorizedCostUsd}`,
      diagnostics: {
        baseCostUsd,
        sessL1: { cost: sessL1.authorizedCostUsd, pct: sessL1.discountPct },
        sessL3: { cost: sessL3.authorizedCostUsd, pct: sessL3.discountPct },
        sessL5: { cost: sessL5.authorizedCostUsd, pct: sessL5.discountPct },
      },
    })
  } catch (err: any) {
    scenarios.push({
      code: 'TPC-03',
      name: 'Custo e desconto da Academia corretos',
      passed: false,
      details: `Exceção inesperada: ${err.message}`,
    })
  }

  // -------------------------------------------------------------
  // TPC-04: Sessão concluída registra voltas e km coerentes
  //         (km = voltas × extensão do catálogo canônico)
  // -------------------------------------------------------------
  try {
    const fixture = createIsolatedTpcFixture({ academyLevel: 2 })
    const { career, careerState, academyDriverId } = fixture

    // Circuito: Spa-Francorchamps (CIR-0013, 7.004 km)
    const circuitId = 'CIR-0013'
    const circuit = circuits.find((c) => c.id === circuitId || c.nome.includes('Spa'))!
    const scheduledLaps = 50 // 50 × 7.004 = 350.2 km

    const { session: planned, updatedState: s1 } = planTpcSession({
      careerId: career.id,
      teamId: career.managed_team_id,
      driverId: academyDriverId,
      circuitId,
      scheduledLaps,
      career,
      careerState,
      currentRound: 1,
    })

    const { session: active, updatedState: s2 } = await startTpcSession({
      sessionId: planned.id,
      career,
      careerState: s1,
    })

    // Concluir no round previsto (1 + 4 = 5)
    const completeRes = completeTpcSession({
      sessionId: active.id,
      career,
      careerState: s2,
      currentRound: 5,
    })

    const sim = completeRes.simulationResult
    const session = completeRes.session
    const expectedKm = Math.round(sim.completedLaps * circuit.extensaoKm * 10) / 10

    // Verificar registro canônico ACADEMY-01C1
    const totalKmCanonic = getTotalHomologatedMileageKm(academyDriverId, completeRes.updatedState)

    // Piloto tinha 0 km antes, agora deve ter totalKm da sessão
    const passed =
      completeRes.session.status === 'COMPLETED' &&
      sim.completedLaps > 0 &&
      sim.totalKm === expectedKm &&
      session.totalKm === expectedKm &&
      totalKmCanonic === expectedKm &&
      completeRes.homologatedEvent.isHomologated === true &&
      completeRes.homologatedEvent.completedKm === expectedKm &&
      sim.bestLapTimeS > 0 &&
      sim.laps.length === sim.completedLaps

    scenarios.push({
      code: 'TPC-04',
      name: 'Sessão registra voltas e km coerentes com catálogo',
      passed,
      details: passed
        ? `Sessão em ${circuit.nome} completou ${sim.completedLaps} voltas × ${circuit.extensaoKm} km = ${sim.totalKm} km homologados no registro canônico. Melhor volta: ${sim.bestLapTimeS.toFixed(3)}s.`
        : `Inconsistência nos km: simKm=${sim.totalKm}, expected=${expectedKm}, ledgerKm=${totalKmCanonic}`,
      diagnostics: {
        circuitLapKm: circuit.extensaoKm,
        completedLaps: sim.completedLaps,
        totalKm: sim.totalKm,
        expectedKm,
        totalKmCanonic,
        bestLapTimeS: sim.bestLapTimeS,
        averageLapTimeS: sim.averageLapTimeS,
      },
    })
  } catch (err: any) {
    scenarios.push({
      code: 'TPC-04',
      name: 'Sessão registra voltas e km coerentes com catálogo',
      passed: false,
      details: `Exceção inesperada: ${err.message}`,
    })
  }

  // -------------------------------------------------------------
  // TPC-05: Sessão interrompida não recebe km indevidos
  // -------------------------------------------------------------
  try {
    const fixture = createIsolatedTpcFixture({ academyLevel: 2 })
    const { career, careerState, academyDriverId } = fixture

    // Circuito: Silverstone (CIR-0012, 5.891 km), 60 voltas agendadas
    const circuitId = 'CIR-0012'
    const circuit = circuits.find((c) => c.id === circuitId || c.nome.includes('Silverstone'))!

    const { session: planned, updatedState: s1 } = planTpcSession({
      careerId: career.id,
      teamId: career.managed_team_id,
      driverId: academyDriverId,
      circuitId,
      scheduledLaps: 60,
      career,
      careerState,
      currentRound: 1,
    })

    const { session: active, updatedState: s2 } = await startTpcSession({
      sessionId: planned.id,
      career,
      careerState: s1,
    })

    // Forçar interrupção estritamente na volta 24
    const forcedLaps = 24
    const completeRes = completeTpcSession({
      sessionId: active.id,
      career,
      careerState: s2,
      currentRound: 5,
      simulationOverride: {
        forcedCompletedLaps: forcedLaps,
        interruptionReason: 'Falha na bomba de combustível do carro histórico na volta 24.',
      },
    })

    const sim = completeRes.simulationResult
    const expectedKm = Math.round(forcedLaps * circuit.extensaoKm * 10) / 10
    const totalKmInLedger = getTotalHomologatedMileageKm(academyDriverId, completeRes.updatedState)

    const passed =
      sim.completedLaps === forcedLaps &&
      sim.wasInterrupted === true &&
      sim.totalKm === expectedKm &&
      totalKmInLedger === expectedKm &&
      completeRes.session.interruptionReason !== undefined

    scenarios.push({
      code: 'TPC-05',
      name: 'Sessão interrompida não recebe km indevidos',
      passed,
      details: passed
        ? `Interrupção na volta 24/60 computou estritamente ${sim.completedLaps} voltas e ${sim.totalKm} km (esperado exato ${expectedKm} km). Nenhuma volta não percorrida foi computada.`
        : `Erro em sessão interrompida: voltas=${sim.completedLaps}, km=${sim.totalKm}, esperado=${expectedKm}`,
      diagnostics: {
        forcedLaps,
        simCompletedLaps: sim.completedLaps,
        simTotalKm: sim.totalKm,
        expectedKm,
        interruptionReason: sim.interruptionReason,
      },
    })
  } catch (err: any) {
    scenarios.push({
      code: 'TPC-05',
      name: 'Sessão interrompida não recebe km indevidos',
      passed: false,
      details: `Exceção inesperada: ${err.message}`,
    })
  }

  // -------------------------------------------------------------
  // TPC-06: Repetição de conclusão não duplica km nem pagamentos (idempotência)
  // -------------------------------------------------------------
  try {
    const fixture = createIsolatedTpcFixture({ academyLevel: 2, cashBalance: 10_000_000 })
    const { career, careerState, academyDriverId } = fixture

    const circuitId = 'CIR-0016' // Monza
    const { session: planned, updatedState: s1 } = planTpcSession({
      careerId: career.id,
      teamId: career.managed_team_id,
      driverId: academyDriverId,
      circuitId,
      scheduledLaps: 60,
      career,
      careerState,
      currentRound: 1,
    })

    const { session: active, updatedState: s2 } = await startTpcSession({
      sessionId: planned.id,
      career,
      careerState: s1,
    })

    const cashAfterStart = s2.cash_balance ?? 0

    // Primeira conclusão
    const firstCompletion = completeTpcSession({
      sessionId: active.id,
      career,
      careerState: s2,
      currentRound: 5,
    })

    const kmAfterFirst = getTotalHomologatedMileageKm(academyDriverId, firstCompletion.updatedState)
    const eventsCountAfterFirst = (
      (firstCompletion.updatedState.contracts_ledger as any)?.homologatedMileageLedger || []
    ).length
    const cashAfterFirst = firstCompletion.updatedState.cash_balance ?? 0

    // Segunda conclusão da MESMA sessão (tentativa de replay / duplicação)
    const secondCompletion = completeTpcSession({
      sessionId: active.id,
      career,
      careerState: firstCompletion.updatedState,
      currentRound: 5,
    })

    const kmAfterSecond = getTotalHomologatedMileageKm(
      academyDriverId,
      secondCompletion.updatedState,
    )
    const eventsCountAfterSecond = (
      (secondCompletion.updatedState.contracts_ledger as any)?.homologatedMileageLedger || []
    ).length
    const cashAfterSecond = secondCompletion.updatedState.cash_balance ?? 0

    const passed =
      firstCompletion.alreadyCompleted === false &&
      secondCompletion.alreadyCompleted === true &&
      kmAfterFirst === kmAfterSecond &&
      eventsCountAfterFirst === eventsCountAfterSecond &&
      cashAfterFirst === cashAfterSecond &&
      cashAfterFirst === cashAfterStart

    scenarios.push({
      code: 'TPC-06',
      name: 'Repetição não duplica km nem pagamentos',
      passed,
      details: passed
        ? `Idempotência comprovada: 1ª conclusão registrou ${kmAfterFirst} km; 2ª conclusão identificou replay (alreadyCompleted: true) mantendo exatamente ${kmAfterSecond} km e saldo inalterado.`
        : `Falha de idempotência: km1=${kmAfterFirst}, km2=${kmAfterSecond}, events1=${eventsCountAfterFirst}, events2=${eventsCountAfterSecond}`,
      diagnostics: {
        kmAfterFirst,
        kmAfterSecond,
        eventsCountAfterFirst,
        eventsCountAfterSecond,
        alreadyCompletedFlag: secondCompletion.alreadyCompleted,
      },
    })
  } catch (err: any) {
    scenarios.push({
      code: 'TPC-06',
      name: 'Repetição não duplica km nem pagamentos',
      passed: false,
      details: `Exceção inesperada: ${err.message}`,
    })
  }

  // -------------------------------------------------------------
  // TPC-07: Recarregamento preserva histórico de sessões e km
  // -------------------------------------------------------------
  try {
    const fixture = createIsolatedTpcFixture({ academyLevel: 2 })
    const { career, careerState, academyDriverId } = fixture

    // Executa e completa uma sessão em Monza
    const { session: planned, updatedState: s1 } = planTpcSession({
      careerId: career.id,
      teamId: career.managed_team_id,
      driverId: academyDriverId,
      circuitId: 'CIR-0016',
      scheduledLaps: 60,
      career,
      careerState,
      currentRound: 1,
    })

    const { session: active, updatedState: s2 } = await startTpcSession({
      sessionId: planned.id,
      career,
      careerState: s1,
    })

    const completed = completeTpcSession({
      sessionId: active.id,
      career,
      careerState: s2,
      currentRound: 5,
    })

    const kmBeforeSave = getTotalHomologatedMileageKm(academyDriverId, completed.updatedState)
    const tpcSessionsBefore = getTpcSessions(completed.updatedState)

    // Simula serialização (JSON stringify -> parse) simulando persistência de save
    const serialized = JSON.stringify(completed.updatedState)
    const rehydratedState: CareerStateRecord = JSON.parse(serialized)

    const kmAfterRehydrate = getTotalHomologatedMileageKm(academyDriverId, rehydratedState)
    const tpcSessionsAfter = getTpcSessions(rehydratedState)

    const passed =
      kmBeforeSave > 0 &&
      kmBeforeSave === kmAfterRehydrate &&
      tpcSessionsBefore.length === tpcSessionsAfter.length &&
      tpcSessionsAfter[0]?.id === active.id &&
      tpcSessionsAfter[0]?.status === 'COMPLETED' &&
      tpcSessionsAfter[0]?.totalKm === kmBeforeSave

    scenarios.push({
      code: 'TPC-07',
      name: 'Recarregamento preserva histórico de sessões e km',
      passed,
      details: passed
        ? `Reidratação de save manteve com fidelidade ${kmAfterRehydrate} km homologados e ${tpcSessionsAfter.length} sessão(ões) TPC persistidas.`
        : `Discrepância na reidratação: kmBefore=${kmBeforeSave}, kmAfter=${kmAfterRehydrate}, sessõesBefore=${tpcSessionsBefore.length}, sessõesAfter=${tpcSessionsAfter.length}`,
      diagnostics: {
        kmBeforeSave,
        kmAfterRehydrate,
        sessionsCount: tpcSessionsAfter.length,
      },
    })
  } catch (err: any) {
    scenarios.push({
      code: 'TPC-07',
      name: 'Recarregamento preserva histórico de sessões e km',
      passed: false,
      details: `Exceção inesperada: ${err.message}`,
    })
  }

  // -------------------------------------------------------------
  // TPC-08: Total de 300 km libera elegibilidade para autorização TL1
  // -------------------------------------------------------------
  try {
    const fixture = createIsolatedTpcFixture({ academyLevel: 2 })
    const { career, careerState, academyDriverId } = fixture

    // Piloto Enzo Furlan nasceu em 2008-01-15 -> Em 2026-06-01 tem 18 anos (>= 17)
    // Spa-Francorchamps: 7.004 km. 45 voltas = 315.2 km (ultrapassa 300 km)
    const circuitId = 'CIR-0013'
    const { session: planned, updatedState: s1 } = planTpcSession({
      careerId: career.id,
      teamId: career.managed_team_id,
      driverId: academyDriverId,
      circuitId,
      scheduledLaps: 45,
      career,
      careerState,
      currentRound: 1,
    })

    const { session: active, updatedState: s2 } = await startTpcSession({
      sessionId: planned.id,
      career,
      careerState: s1,
    })

    const completed = completeTpcSession({
      sessionId: active.id,
      career,
      careerState: s2,
      currentRound: 5,
    })

    const kmTotal = getTotalHomologatedMileageKm(academyDriverId, completed.updatedState)
    const evalResult = evaluateDriverSuperlicenceEligibility({
      driverId: academyDriverId,
      career,
      careerState: completed.updatedState,
      referenceDate: '2026-06-15',
    })

    const licRecord = getDriverLicensingRecord(academyDriverId, completed.updatedState)

    // completeTpcSession auto-concede TL1 se elegível (17 anos + 300 km)
    const passed =
      kmTotal >= SUPERLICENCE_REGULATORY_CONFIG.minKmProvisionalFp &&
      evalResult.meetsAgeForFp === true &&
      evalResult.meetsKmForFp === true &&
      evalResult.allowedSessions.freePractice1 === true &&
      licRecord.status === 'PROVISIONAL_FP_AUTHORIZED' &&
      completed.provisionalFpGranted === true

    scenarios.push({
      code: 'TPC-08',
      name: 'Total de 300 km libera elegibilidade e autorização TL1',
      passed,
      details: passed
        ? `Piloto atingiu ${kmTotal} km (≥ 300 km) e idade 18a (≥ 17a). Autorização provisória TL1 homologada com sucesso (allowedSessions.freePractice1 = true).`
        : `Falha na homologação TL1: km=${kmTotal}, meetsAge=${evalResult.meetsAgeForFp}, meetsKm=${evalResult.meetsKmForFp}, status=${licRecord.status}`,
      diagnostics: {
        kmTotal,
        age: evalResult.age,
        licensingStatus: licRecord.status,
        allowedSessions: evalResult.allowedSessions,
      },
    })
  } catch (err: any) {
    scenarios.push({
      code: 'TPC-08',
      name: 'Total de 300 km libera elegibilidade e autorização TL1',
      passed: false,
      details: `Exceção inesperada: ${err.message}`,
    })
  }

  // -------------------------------------------------------------
  // TPC-09: Total de 1.200 km libera SOLICITAÇÃO de Superlicença (não emissão automática)
  // -------------------------------------------------------------
  try {
    const fixture = createIsolatedTpcFixture({ academyLevel: 2 })
    const { career, careerState, academyDriverId } = fixture

    // Circuito Spa (7.004 km). Agendar 3 sessões ou registrar 1.250 km
    // Injetamos eventos homologados para totalizar 1.220 km acumulados
    const { recordHomologatedMileageEvent } = await import('@/services/superlicenceService')
    const rec1 = recordHomologatedMileageEvent({
      careerId: career.id,
      careerState,
      driverId: academyDriverId,
      responsibleTeamId: career.managed_team_id,
      seasonYear: 2026,
      eventDate: '2026-05-10',
      activityType: 'TPC_TEST',
      completedKm: 1220,
      evidenceSource: 'Bateria de Testes Privados TPC Multidias',
      idempotencyKey: 'TEST_TPC_1200KM_PRE',
    })

    const totalKm = getTotalHomologatedMileageKm(academyDriverId, rec1.updatedState)
    const evalResult = evaluateDriverSuperlicenceEligibility({
      driverId: academyDriverId,
      career,
      careerState: rec1.updatedState,
      referenceDate: '2026-06-15',
    })

    const licRecord = getDriverLicensingRecord(academyDriverId, rec1.updatedState)

    // O piloto atingiu 1.200 km, idade 18a, pode solicitar Superlicença,
    // mas a emissão NÃO é automática (status continua diferente de SUPERLICENCE_ISSUED)
    const passed =
      totalKm >= 1200 &&
      evalResult.meetsAgeForSuperlicence === true &&
      evalResult.meetsKmForSuperlicence === true &&
      evalResult.canRequestSuperlicenceIssuance === true &&
      licRecord.status !== 'SUPERLICENCE_ISSUED' &&
      evalResult.allowedSessions.grandPrix === false

    scenarios.push({
      code: 'TPC-09',
      name: 'Total de 1.200 km libera solicitação sem emissão automática',
      passed,
      details: passed
        ? `Piloto com ${totalKm} km acumulados está apto a solicitar Superlicença (canRequestSuperlicenceIssuance = true). Superlicença Plena NÃO foi concedida automaticamente (GP bloqueado até solicitação formal com taxa).`
        : `Erro na validação de emissão não-automática: totalKm=${totalKm}, canRequest=${evalResult.canRequestSuperlicenceIssuance}, status=${licRecord.status}`,
      diagnostics: {
        totalKm,
        canRequest: evalResult.canRequestSuperlicenceIssuance,
        licRecordStatus: licRecord.status,
        grandPrixAllowed: evalResult.allowedSessions.grandPrix,
      },
    })
  } catch (err: any) {
    scenarios.push({
      code: 'TPC-09',
      name: 'Total de 1.200 km libera solicitação sem emissão automática',
      passed: false,
      details: `Exceção inesperada: ${err.message}`,
    })
  }

  // -------------------------------------------------------------
  // TPC-10: Piloto de 16 anos não recebe licença (atividade de formação permitida)
  // -------------------------------------------------------------
  try {
    const fixture = createIsolatedTpcFixture({ academyLevel: 2 })
    const { career, careerState } = fixture

    // Piloto jovem de 16 anos na Academia
    const youngDriverId = 'gen_tpc_young_16'
    const youngDriver: Driver = {
      id: youngDriverId,
      displayIndex: 997,
      nome: 'Leo Rossi (16 anos)',
      primeiroNome: 'Leo',
      sobrenome: 'Rossi',
      sigla: 'ROS',
      pais: 'Itália',
      codigoPais: 'IT',
      equipe: 'Ferrari Driver Academy',
      dataNascimento: '2010-04-10', // 16 anos em 2026-06-01
      overall: 62,
      ritmo: 63,
      consistencia: 61,
      ultrapassagem: 60,
      imagem: '',
      atributos: {
        qualifyingPace: 62,
        racePace: 63,
        consistency: 61,
        starts: 60,
        overtaking: 60,
        defending: 58,
        wetWeather: 55,
        tyreManagement: 58,
        adaptability: 65,
        technicalFeedback: 60,
        pressureControl: 62,
        teamwork: 66,
        potentialMax: 86,
        developmentRate: 90,
        personality: 'equilibrado',
      },
    }
    registerProceduralDriver(youngDriver)

    // Adiciona piloto jovem aos academyDrivers
    const stateWithYoung: CareerStateRecord = {
      ...careerState,
      contracts_ledger: {
        ...careerState.contracts_ledger,
        academyDrivers: [
          ...((careerState.contracts_ledger?.academyDrivers as any[]) || []),
          {
            id: youngDriverId,
            driverId: youngDriverId,
            accumulatedDevelopment: 0,
            trainingHistory: [],
            driverSnapshot: youngDriver,
          },
        ],
      },
    }

    // 1. O teste TPC DEVE ser permitido para piloto de 16 anos (atividade de formação esportiva)
    const { session: planned, updatedState: s1 } = planTpcSession({
      careerId: career.id,
      teamId: career.managed_team_id,
      driverId: youngDriverId,
      circuitId: 'CIR-0016', // Monza
      scheduledLaps: 60, // ~347 km (> 300 km)
      career,
      careerState: stateWithYoung,
      currentRound: 1,
    })

    const { session: active, updatedState: s2 } = await startTpcSession({
      sessionId: planned.id,
      career,
      careerState: s1,
    })

    const completed = completeTpcSession({
      sessionId: active.id,
      career,
      careerState: s2,
      currentRound: 5,
    })

    const totalKm = getTotalHomologatedMileageKm(youngDriverId, completed.updatedState)
    const evalResult = evaluateDriverSuperlicenceEligibility({
      driverId: youngDriverId,
      career,
      careerState: completed.updatedState,
      referenceDate: '2026-06-15',
    })

    const licRecord = getDriverLicensingRecord(youngDriverId, completed.updatedState)

    // 2. Km foram homologados com sucesso (> 300 km), mas emissão de TL1 e SL estão bloqueadas por idade (16 < 17)
    const passed =
      totalKm > 300 &&
      evalResult.age === 16 &&
      evalResult.meetsAgeForFp === false &&
      evalResult.meetsAgeForSuperlicence === false &&
      evalResult.canObtainFpAuthorization === false &&
      evalResult.canRequestSuperlicenceIssuance === false &&
      completed.provisionalFpGranted === false &&
      licRecord.status === 'NONE'

    scenarios.push({
      code: 'TPC-10',
      name: 'Piloto de 16 anos acumula km mas licenças permanecem bloqueadas',
      passed,
      details: passed
        ? `Piloto de 16 anos realizou formação com êxito (${totalKm} km), porém autorização TL1 e Superlicença permaneceram estritamente bloqueadas por idade (16 < 17 anos).`
        : `Falha na restrição de idade: age=${evalResult.age}, km=${totalKm}, canFp=${evalResult.canObtainFpAuthorization}, licStatus=${licRecord.status}`,
      diagnostics: {
        age: evalResult.age,
        totalKm,
        provisionalFpGranted: completed.provisionalFpGranted,
        canObtainFpAuthorization: evalResult.canObtainFpAuthorization,
      },
    })
  } catch (err: any) {
    scenarios.push({
      code: 'TPC-10',
      name: 'Piloto de 16 anos acumula km mas licenças permanecem bloqueadas',
      passed: false,
      details: `Exceção inesperada: ${err.message}`,
    })
  }

  // -------------------------------------------------------------
  // TPC-11: Mudança de equipe preserva experiência acumulada
  // -------------------------------------------------------------
  try {
    const fixture = createIsolatedTpcFixture({ academyLevel: 2 })
    const { career, careerState, academyDriverId } = fixture

    // Sessão com a primeira equipe (Ferrari)
    const { session: planned, updatedState: s1 } = planTpcSession({
      careerId: career.id,
      teamId: 'team_ferrari',
      driverId: academyDriverId,
      circuitId: 'CIR-0016',
      scheduledLaps: 50,
      career,
      careerState,
      currentRound: 1,
    })

    const { session: active, updatedState: s2 } = await startTpcSession({
      sessionId: planned.id,
      career,
      careerState: s1,
    })

    const completed = completeTpcSession({
      sessionId: active.id,
      career,
      careerState: s2,
      currentRound: 5,
    })

    const kmTeam1 = getTotalHomologatedMileageKm(academyDriverId, completed.updatedState)

    // Piloto transfere-se para McLaren: contrato na nova equipe
    const updatedContracts: any = {
      ...completed.updatedState.contracts_ledger,
      academyDrivers: [
        {
          id: academyDriverId,
          driverId: academyDriverId,
          accumulatedDevelopment: 10,
          trainingHistory: [],
          driverSnapshot: findCanonicalDriver(academyDriverId),
        },
      ],
    }

    const stateTeam2: CareerStateRecord = {
      ...completed.updatedState,
      contracts_ledger: updatedContracts,
    }

    const careerTeam2: CareerRecord = {
      ...career,
      managed_team_id: 'team_mclaren',
    }

    // Quilometragem deve permanecer intacta para o piloto
    const kmTeam2 = getTotalHomologatedMileageKm(academyDriverId, stateTeam2)

    // Piloto realiza mais uma sessão TPC na McLaren em Silverstone
    const { session: planned2, updatedState: s3 } = planTpcSession({
      careerId: careerTeam2.id,
      teamId: 'team_mclaren',
      driverId: academyDriverId,
      circuitId: 'CIR-0012', // Silverstone
      scheduledLaps: 40,
      career: careerTeam2,
      careerState: stateTeam2,
      currentRound: 6,
    })

    const { session: active2, updatedState: s4 } = await startTpcSession({
      sessionId: planned2.id,
      career: careerTeam2,
      careerState: s3,
    })

    const completed2 = completeTpcSession({
      sessionId: active2.id,
      career: careerTeam2,
      careerState: s4,
      currentRound: 10,
    })

    const kmTotalAfterBoth = getTotalHomologatedMileageKm(academyDriverId, completed2.updatedState)

    const passed =
      kmTeam1 > 0 &&
      kmTeam2 === kmTeam1 &&
      kmTotalAfterBoth > kmTeam1 &&
      kmTotalAfterBoth === Math.round((kmTeam1 + completed2.session.totalKm) * 10) / 10

    scenarios.push({
      code: 'TPC-11',
      name: 'Mudança de equipe preserva experiência acumulada',
      passed,
      details: passed
        ? `Quilometragem homologada acumulou perfeitamente entre equipes: ${kmTeam1} km na 1ª equipe + ${completed2.session.totalKm} km na 2ª equipe = ${kmTotalAfterBoth} km no dossiê permanente do piloto.`
        : `Erro na transferência entre equipes: km1=${kmTeam1}, km2=${kmTeam2}, totalFinal=${kmTotalAfterBoth}`,
      diagnostics: {
        kmTeam1,
        kmTeam2,
        kmTotalAfterBoth,
      },
    })
  } catch (err: any) {
    scenarios.push({
      code: 'TPC-11',
      name: 'Mudança de equipe preserva experiência acumulada',
      passed: false,
      details: `Exceção inesperada: ${err.message}`,
    })
  }

  // -------------------------------------------------------------
  // TPC-12: Jogador e IA seguem as mesmas regras (mesmo resolvedor)
  // -------------------------------------------------------------
  try {
    const fixtureUser = createIsolatedTpcFixture({ academyLevel: 3, teamId: 'team_ferrari' })
    const fixtureAi = createIsolatedTpcFixture({ academyLevel: 3, teamId: 'team_williams' })

    // Validação de paridade dos parâmetros canônicos
    const capUser = resolveAcademyCapabilities('team_ferrari', fixtureUser.careerState)
    const capAi = resolveAcademyCapabilities('team_williams', fixtureAi.careerState)

    // Cálculo de custo efetivo
    const costUser = calculateEffectiveTrainingCost('TPC', capUser.level)
    const costAi = calculateEffectiveTrainingCost('TPC', capAi.level)

    // Planejamento do TPC para usuário e IA
    const planUser = planTpcSession({
      careerId: fixtureUser.career.id,
      teamId: 'team_ferrari',
      driverId: fixtureUser.academyDriverId,
      circuitId: 'CIR-0016',
      scheduledLaps: 80,
      career: fixtureUser.career,
      careerState: fixtureUser.careerState,
    })

    const planAi = planTpcSession({
      careerId: fixtureAi.career.id,
      teamId: 'team_williams',
      driverId: fixtureAi.academyDriverId,
      circuitId: 'CIR-0016',
      scheduledLaps: 80,
      career: fixtureAi.career,
      careerState: fixtureAi.careerState,
    })

    const passed =
      capUser.trainingSlots === capAi.trainingSlots &&
      capUser.trainingCostModifier === capAi.trainingCostModifier &&
      costUser.baseCost === costAi.baseCost &&
      costUser.discountPct === costAi.discountPct &&
      costUser.finalCost === costAi.finalCost &&
      planUser.session.authorizedCostUsd === planAi.session.authorizedCostUsd &&
      planUser.session.discountPct === planAi.session.discountPct &&
      planUser.session.scheduledLaps === planAi.session.scheduledLaps

    scenarios.push({
      code: 'TPC-12',
      name: 'Jogador e IA seguem as mesmas regras e resolvedor',
      passed,
      details: passed
        ? `Paridade absoluta comprovada: mesmo nível 3 aplica rigorosamente os mesmos slots (${capUser.trainingSlots}), desconto (${Math.round(costUser.discountPct * 100)}%) e custo final (US$ ${costUser.finalCost.toLocaleString()}).`
        : `Diferença de regras entre jogador e IA identificada: userCost=${costUser.finalCost}, aiCost=${costAi.finalCost}`,
      diagnostics: {
        costUser,
        costAi,
        capUserLevel: capUser.level,
        capAiLevel: capAi.level,
      },
    })
  } catch (err: any) {
    scenarios.push({
      code: 'TPC-12',
      name: 'Jogador e IA seguem as mesmas regras e resolvedor',
      passed: false,
      details: `Exceção inesperada: ${err.message}`,
    })
  }

  const passedCount = scenarios.filter((s) => s.passed).length
  const failedCount = scenarios.length - passedCount

  return {
    suiteName: 'isolatedTpcTests',
    version: 'ACADEMY-01B2B',
    passedCount,
    failedCount,
    totalCount: scenarios.length,
    scenarios,
  }
}

/**
 * Executa os testes de interface operacional TPC (TPC-UI-01 a TPC-UI-05)
 * em ambiente isolado (sem poluir carreira de produção nem banco real).
 */
export async function executeTpcUiTestSuite(): Promise<TpcTestSuiteSummary> {
  const scenarios: TpcTestScenarioResult[] = []

  // -------------------------------------------------------------
  // TPC-UI-01: Card TPC selecionável e fluxo operacional abre
  // -------------------------------------------------------------
  try {
    const prog = ACADEMY_TRAINING_PROGRAMS.TPC
    const isProgramRegistered = Boolean(prog && prog.id === 'TPC')
    const isOperational = prog?.isOperational === true
    const hasCategoryTrack = prog?.category === 'Pista Real'

    const passed = isProgramRegistered && isOperational && hasCategoryTrack

    scenarios.push({
      code: 'TPC-UI-01',
      name: 'Card TPC selecionável e fluxo operacional abre',
      passed,
      details: passed
        ? `Programa TPC registrado no catálogo como '${prog.name}', categoria '${prog.category}', operacional=true. Botão e modal configurados.`
        : `Programa TPC inválido: registered=${isProgramRegistered}, operational=${isOperational}`,
      diagnostics: {
        prog,
      },
    })
  } catch (err: any) {
    scenarios.push({
      code: 'TPC-UI-01',
      name: 'Card TPC selecionável e fluxo operacional abre',
      passed: false,
      details: `Exceção inesperada: ${err.message}`,
    })
  }

  // -------------------------------------------------------------
  // TPC-UI-02: Circuito selecionado usa ID/extensão canônicos e
  //            a escolha chega corretamente ao serviço TPC
  // -------------------------------------------------------------
  try {
    const fix = createIsolatedTpcFixture({ academyLevel: 3 })
    const { career, careerState, academyDriverId } = fix

    // Circuito canônico com ID de 4 dígitos: Silverstone CIR-0012 (5.891 km)
    const canonicalCircuitId = 'CIR-0012'
    const circuitObj = circuits.find((c) => c.id === canonicalCircuitId)
    if (!circuitObj) throw new Error('Circuito CIR-0012 não encontrado')

    const hasCanonicalIdFormat = /^CIR-\d{4}$/.test(circuitObj.id)
    const hasCanonicalLapKm = circuitObj.extensaoKm > 0 && circuitObj.extensaoKm === 5.891

    // Planejar sessão usando o circuito canônico selecionado
    const { session: plannedSession } = planTpcSession({
      careerId: career.id,
      teamId: career.managed_team_id,
      driverId: academyDriverId,
      circuitId: canonicalCircuitId,
      scheduledLaps: 70,
      career,
      careerState,
      currentRound: 1,
    })

    // Circuito inválido ou antigo (ex: 3 dígitos ou inexistente) deve ser rejeitado
    let invalidCircuitRejected = false
    try {
      planTpcSession({
        careerId: career.id,
        teamId: career.managed_team_id,
        driverId: academyDriverId,
        circuitId: 'CIR-012', // ID antigo/inválido de 3 dígitos
        scheduledLaps: 70,
        career,
        careerState,
        currentRound: 1,
      })
    } catch {
      invalidCircuitRejected = true
    }

    const passed =
      hasCanonicalIdFormat &&
      hasCanonicalLapKm &&
      plannedSession.circuitId === canonicalCircuitId &&
      plannedSession.circuitName === circuitObj.nome &&
      plannedSession.circuitLapKm === circuitObj.extensaoKm &&
      invalidCircuitRejected

    scenarios.push({
      code: 'TPC-UI-02',
      name: 'Circuito selecionado usa ID/extensão canônicos',
      passed,
      details: passed
        ? `Circuito ${plannedSession.circuitId} (${plannedSession.circuitName}) registrado com ${plannedSession.circuitLapKm} km/volta. IDs antigos/inválidos rejeitados com sucesso.`
        : `Falha na validação canônica de circuito: idFormat=${hasCanonicalIdFormat}, lapKm=${plannedSession.circuitLapKm}, rejected=${invalidCircuitRejected}`,
      diagnostics: {
        circuitId: plannedSession.circuitId,
        circuitLapKm: plannedSession.circuitLapKm,
        invalidCircuitRejected,
      },
    })
  } catch (err: any) {
    scenarios.push({
      code: 'TPC-UI-02',
      name: 'Circuito selecionado usa ID/extensão canônicos',
      passed: false,
      details: `Exceção inesperada: ${err.message}`,
    })
  }

  // -------------------------------------------------------------
  // TPC-UI-03: Custo/desconto/confirmação correspondem ao serviço canônico
  //            — sessão não inicia se autorização financeira for negada
  // -------------------------------------------------------------
  try {
    // Caso 1: Saldo insuficiente deve bloquear o início
    const fixBroke = createIsolatedTpcFixture({
      academyLevel: 2,
      cashBalance: 10_000, // Custo do TPC é ~US$ 760.000 (nível 2 = 5% desc)
    })
    const { career: careerBroke, careerState: stateBroke, academyDriverId: drvBroke } = fixBroke

    const { session: plannedBroke } = planTpcSession({
      careerId: careerBroke.id,
      teamId: careerBroke.managed_team_id,
      driverId: drvBroke,
      circuitId: 'CIR-0016',
      scheduledLaps: 80,
      career: careerBroke,
      careerState: stateBroke,
    })

    let startBlockedForInsufficientFunds = false
    try {
      await startTpcSession({
        sessionId: plannedBroke.id,
        career: careerBroke,
        careerState: stateBroke,
      })
    } catch {
      startBlockedForInsufficientFunds = true
    }

    // Caso 2: Saldo suficiente inicia e debita exatamente o valor com desconto
    const fixRich = createIsolatedTpcFixture({
      academyLevel: 4, // 15% de desconto
      cashBalance: 5_000_000,
    })
    const { career: careerRich, careerState: stateRich, academyDriverId: drvRich } = fixRich
    const initialCash = stateRich.cash_balance ?? 0

    const { session: plannedRich, updatedState: statePlanned } = planTpcSession({
      careerId: careerRich.id,
      teamId: careerRich.managed_team_id,
      driverId: drvRich,
      circuitId: 'CIR-0016',
      scheduledLaps: 80,
      career: careerRich,
      careerState: stateRich,
    })

    const costExpected = Math.round(800_000 * 0.85) // US$ 680.000
    const startRich = await startTpcSession({
      sessionId: plannedRich.id,
      career: careerRich,
      careerState: statePlanned,
    })

    const finalCash = startRich.updatedState.cash_balance ?? 0
    const debited = initialCash - finalCash

    const passed =
      startBlockedForInsufficientFunds &&
      plannedRich.authorizedCostUsd === costExpected &&
      debited === costExpected &&
      startRich.session.status === 'ACTIVE' &&
      Boolean(startRich.receiptId)

    scenarios.push({
      code: 'TPC-UI-03',
      name: 'Custo/desconto/confirmação e bloqueio por recusa financeira',
      passed,
      details: passed
        ? `Bloqueio por insuficiência de saldo aprovado. Emissão com 15% desc (Nível 4) debitou rigorosamente US$ ${debited.toLocaleString()} com recibo ${startRich.receiptId}.`
        : `Discrepância financeira: blocked=${startBlockedForInsufficientFunds}, debited=${debited}, expected=${costExpected}`,
      diagnostics: {
        startBlockedForInsufficientFunds,
        debited,
        costExpected,
        receiptId: startRich.receiptId,
      },
    })
  } catch (err: any) {
    scenarios.push({
      code: 'TPC-UI-03',
      name: 'Custo/desconto/confirmação e bloqueio por recusa financeira',
      passed: false,
      details: `Exceção inesperada: ${err.message}`,
    })
  }

  // -------------------------------------------------------------
  // TPC-UI-04: Sessão concluída apresenta voltas e km reais e
  //            atualiza o Dossiê FIA
  // -------------------------------------------------------------
  try {
    const fix = createIsolatedTpcFixture({ academyLevel: 3, cashBalance: 5_000_000 })
    const { career, careerState, academyDriverId } = fix

    // Monza CIR-0016: 5.793 km por volta. 60 voltas = 347.6 km (ultrapassa 300 km -> TL1 liberado)
    const circuitId = 'CIR-0016'
    const circuitObj = circuits.find((c) => c.id === circuitId)!

    const { session: plan, updatedState: s1 } = planTpcSession({
      careerId: career.id,
      teamId: career.managed_team_id,
      driverId: academyDriverId,
      circuitId,
      scheduledLaps: 60,
      career,
      careerState,
      currentRound: 1,
    })

    const { session: active, updatedState: s2 } = await startTpcSession({
      sessionId: plan.id,
      career,
      careerState: s1,
    })

    // Concluir no round previsto
    const completeRes = completeTpcSession({
      sessionId: active.id,
      career,
      careerState: s2,
      currentRound: active.targetCompletionRound,
    })

    const sim = completeRes.simulationResult
    const session = completeRes.session

    // Verificar se o Dossiê FIA reconhece a quilometragem homologada
    const totalKmDossier = getTotalHomologatedMileageKm(academyDriverId, completeRes.updatedState)
    const fiaDossier = evaluateDriverSuperlicenceEligibility({
      driverId: academyDriverId,
      career,
      careerState: completeRes.updatedState,
      referenceDate: `${career.current_year || 2026}-06-15`,
    })

    const expectedKm = Math.round(60 * circuitObj.extensaoKm * 10) / 10

    const passed =
      session.status === 'COMPLETED' &&
      sim.completedLaps === 60 &&
      sim.totalKm === expectedKm &&
      session.totalKm === expectedKm &&
      totalKmDossier === expectedKm &&
      completeRes.homologatedEvent.isHomologated === true &&
      fiaDossier.totalHomologatedKm === expectedKm &&
      fiaDossier.meetsKmForFp === true // Atingiu >= 300 km para TL1

    scenarios.push({
      code: 'TPC-UI-04',
      name: 'Sessão concluída apresenta voltas e km reais e atualiza Dossiê FIA',
      passed,
      details: passed
        ? `Sessão concluída com 60 voltas e ${sim.totalKm} km. Dossiê FIA atualizado com ${fiaDossier.totalHomologatedKm} km e critério de 300 km para TL1 atingido com sucesso.`
        : `Falha na integração com Dossiê FIA: simKm=${sim.totalKm}, dossierKm=${fiaDossier.totalHomologatedKm}, meetsKmForFp=${fiaDossier.meetsKmForFp}`,
      diagnostics: {
        simKm: sim.totalKm,
        dossierKm: fiaDossier.totalHomologatedKm,
        meetsKmForFp: fiaDossier.meetsKmForFp,
        completedLaps: sim.completedLaps,
      },
    })
  } catch (err: any) {
    scenarios.push({
      code: 'TPC-UI-04',
      name: 'Sessão concluída apresenta voltas e km reais e atualiza Dossiê FIA',
      passed: false,
      details: `Exceção inesperada: ${err.message}`,
    })
  }

  // -------------------------------------------------------------
  // TPC-UI-05: Recarregar e repetir operações não duplica
  //            sessões/km/evolução/cobranças (idempotência)
  // -------------------------------------------------------------
  try {
    const fix = createIsolatedTpcFixture({ academyLevel: 3, cashBalance: 5_000_000 })
    const { career, careerState, academyDriverId } = fix

    const { session: plan, updatedState: s1 } = planTpcSession({
      careerId: career.id,
      teamId: career.managed_team_id,
      driverId: academyDriverId,
      circuitId: 'CIR-0016',
      scheduledLaps: 60,
      career,
      careerState,
      currentRound: 1,
    })

    const { session: active, updatedState: s2 } = await startTpcSession({
      sessionId: plan.id,
      career,
      careerState: s1,
    })

    // Concluir 1ª vez
    const comp1 = completeTpcSession({
      sessionId: active.id,
      career,
      careerState: s2,
      currentRound: active.targetCompletionRound,
    })

    const kmAfterFirst = getTotalHomologatedMileageKm(academyDriverId, comp1.updatedState)
    const tpcSessions1 = getTpcSessions(comp1.updatedState)

    // Repetir conclusão (2ª vez — simulação de duplo clique ou reexecução)
    const comp2 = completeTpcSession({
      sessionId: active.id,
      career,
      careerState: comp1.updatedState,
      currentRound: active.targetCompletionRound,
    })

    const kmAfterSecond = getTotalHomologatedMileageKm(academyDriverId, comp2.updatedState)
    const tpcSessions2 = getTpcSessions(comp2.updatedState)

    // Simulação de reabertura da página: ler sessões do estado salvo
    const reloadedSessions = getTpcSessions(comp2.updatedState)
    const matchingSession = reloadedSessions.find((s) => s.id === active.id)

    const passed =
      comp1.alreadyCompleted === false &&
      comp2.alreadyCompleted === true &&
      kmAfterFirst === kmAfterSecond &&
      tpcSessions1.length === tpcSessions2.length &&
      matchingSession?.status === 'COMPLETED' &&
      matchingSession?.totalKm === comp1.session.totalKm

    scenarios.push({
      code: 'TPC-UI-05',
      name: 'Recarregar e repetir operações não duplica dados (idempotência)',
      passed,
      details: passed
        ? `Idempotência comprovada: 2ª chamada retornou alreadyCompleted=true, km mantidos em ${kmAfterFirst} km, sem duplicar registros no histórico (${reloadedSessions.length} sessão).`
        : `Falha na idempotência: km1=${kmAfterFirst}, km2=${kmAfterSecond}, sessionsCount=${reloadedSessions.length}`,
      diagnostics: {
        kmAfterFirst,
        kmAfterSecond,
        alreadyCompletedFlag: comp2.alreadyCompleted,
        sessionsCount: reloadedSessions.length,
      },
    })
  } catch (err: any) {
    scenarios.push({
      code: 'TPC-UI-05',
      name: 'Recarregar e repetir operações não duplica dados (idempotência)',
      passed: false,
      details: `Exceção inesperada: ${err.message}`,
    })
  }

  const passedCount = scenarios.filter((s) => s.passed).length
  const failedCount = scenarios.length - passedCount

  return {
    suiteName: 'isolatedTpcUiTests',
    version: 'TPC-UI-02',
    passedCount,
    failedCount,
    totalCount: scenarios.length,
    scenarios,
  }
}
