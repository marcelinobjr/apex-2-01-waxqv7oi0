// src/data/isolatedTpcReserveTests.ts
// APEX GP Manager 2.0 — Suíte Isolada Determinística TPC-RESERVE-01-B2 (TPC-R01 a TPC-R10)
// Validação de elegibilidade e fluxo canônico de testes privados TPC para Piloto Reserva.
// Fixtures sintéticas em memória, sem chamadas de rede ou PocketBase.

import { circuits, findCanonicalDriver, type Driver } from '@/data/game'
import { registerProceduralDriver } from '@/services/rookieRegistry'
import type { CareerRecord, CareerStateRecord } from '@/services/career'
import type { DriverContractRecord } from '@/services/driverMarketService'
import {
  isDriverEligibleForPrivateTesting,
  isDriverEligibleForTpc,
  planTpcSession,
  startTpcSession,
  completeTpcSession,
  getTpcSessions,
} from '@/services/tpcService'
import { isDriverEligibleForAcademyTraining } from '@/services/academyTrainingService'
import {
  getTotalHomologatedMileageKm,
  evaluateDriverSuperlicenceEligibility,
  getDriverLicensingRecord,
} from '@/services/superlicenceService'

export interface TpcReserveScenarioResult {
  scenarioId: string
  scenarioName: string
  passed: boolean
  details: string
  metrics?: Record<string, unknown>
}

export interface TpcReserveTestSuiteReport {
  suiteName: string
  version: string
  timestamp: string
  passed: boolean
  checksPassed: number
  totalChecks: number
  scenarios: TpcReserveScenarioResult[]
  logs: string[]
}

/**
 * Cria fixture sintética isolada em memória para os testes de TPC do Piloto Reserva
 */
function createSyntheticTpcReserveFixture(options?: {
  teamId?: string
  seasonYear?: number
  cashBalance?: number
  reserveDriverId?: string
  academyDriverId?: string
  otherTeamId?: string
}): {
  career: CareerRecord
  careerState: CareerStateRecord
  teamId: string
  otherTeamId: string
  seasonYear: number
  reserveDriverId: string
  academyDriverId: string
  freeAgentDriverId: string
  createReserveContract: (opts?: Partial<DriverContractRecord>) => DriverContractRecord
} {
  const teamId = options?.teamId || 'team_ferrari'
  const otherTeamId = options?.otherTeamId || 'team_mercedes'
  const seasonYear = options?.seasonYear || 2026
  const cashBalance = options?.cashBalance ?? 25_000_000
  const reserveDriverId = options?.reserveDriverId || 'gen_tpc_rsv_01'
  const academyDriverId = options?.academyDriverId || 'gen_tpc_aca_01'
  const freeAgentDriverId = 'gen_tpc_free_01'

  // Registrar piloto reserva sintético (idade 19 anos em 2026-06-01)
  const reserveDriver: Driver = {
    id: reserveDriverId,
    displayIndex: 991,
    nome: 'Arthur Leclerc (Reserva)',
    primeiroNome: 'Arthur',
    sobrenome: 'Leclerc',
    sigla: 'ALC',
    pais: 'Mônaco',
    codigoPais: 'MC',
    equipe: 'Scuderia Ferrari',
    dataNascimento: '2007-03-10',
    overall: 72,
    ritmo: 73,
    consistencia: 71,
    ultrapassagem: 70,
    imagem: '',
    atributos: {
      qualifyingPace: 73,
      racePace: 72,
      consistency: 71,
      starts: 70,
      overtaking: 70,
      defending: 68,
      wetWeather: 66,
      tyreManagement: 70,
      adaptability: 74,
      technicalFeedback: 72,
      pressureControl: 70,
      teamwork: 75,
      potentialMax: 85,
      developmentRate: 80,
      personality: 'equilibrado',
    },
  }
  registerProceduralDriver(reserveDriver)

  // Registrar piloto da academia sintético (idade 18 anos)
  const academyDriver: Driver = {
    id: academyDriverId,
    displayIndex: 992,
    nome: 'Oliver Bearman (Academia)',
    primeiroNome: 'Oliver',
    sobrenome: 'Bearman',
    sigla: 'OBE',
    pais: 'Reino Unido',
    codigoPais: 'GB',
    equipe: 'Ferrari Driver Academy',
    dataNascimento: '2008-05-08',
    overall: 70,
    ritmo: 71,
    consistencia: 69,
    ultrapassagem: 72,
    imagem: '',
    atributos: {
      qualifyingPace: 71,
      racePace: 70,
      consistency: 69,
      starts: 72,
      overtaking: 72,
      defending: 68,
      wetWeather: 68,
      tyreManagement: 68,
      adaptability: 76,
      technicalFeedback: 70,
      pressureControl: 72,
      teamwork: 74,
      potentialMax: 88,
      developmentRate: 85,
      personality: 'agressivo',
    },
  }
  registerProceduralDriver(academyDriver)

  // Registrar piloto free agent sintético
  const freeAgentDriver: Driver = {
    id: freeAgentDriverId,
    displayIndex: 993,
    nome: 'Felipe Drugovich (Sem Contrato)',
    primeiroNome: 'Felipe',
    sobrenome: 'Drugovich',
    sigla: 'FDR',
    pais: 'Brasil',
    codigoPais: 'BR',
    equipe: 'Sem Equipe',
    dataNascimento: '2000-05-23',
    overall: 75,
    ritmo: 75,
    consistencia: 74,
    ultrapassagem: 73,
    imagem: '',
    atributos: {
      qualifyingPace: 75,
      racePace: 75,
      consistency: 74,
      starts: 73,
      overtaking: 73,
      defending: 72,
      wetWeather: 70,
      tyreManagement: 73,
      adaptability: 77,
      technicalFeedback: 75,
      pressureControl: 73,
      teamwork: 76,
      potentialMax: 82,
      developmentRate: 70,
      personality: 'analitico',
    },
  }
  registerProceduralDriver(freeAgentDriver)

  const career: CareerRecord = {
    id: `car_tpc_rsv_${Date.now()}`,
    user_id: 'usr_tpc_reserve_test',
    name: 'Carreira Teste TPC Reserva',
    initial_year: seasonYear,
    current_year: seasonYear,
    universe_type: 'F1_CANONICAL',
    manager_archetype_id: 'ARC_01',
    managed_team_id: teamId,
    managed_team_power_factor: 100,
    master_seed: 'APEX_TPC_RESERVE_SEED_2026',
    rules_frozen: {
      financialCapAmount: 135_000_000,
    } as any,
    teams_config_frozen: [],
    created: new Date().toISOString(),
    updated: new Date().toISOString(),
  }

  const careerState: CareerStateRecord = {
    id: `state_tpc_rsv_${Date.now()}`,
    career_id: career.id,
    user_id: 'usr_tpc_reserve_test',
    cash_balance: cashBalance,
    cost_cap_budget: 135_000_000,
    cost_cap_spent: 40_000_000,
    team_morale: 85,
    sponsor_income_annual: 70_000_000,
    facilities_state: {
      driver_academy: 3,
    },
    created: new Date().toISOString(),
    updated: new Date().toISOString(),
    contracts_ledger: {
      driver1: { driverId: 'pil_0001', salaryAnnual: 12_000_000, durationYears: 2 },
      driver2: { driverId: 'pil_0002', salaryAnnual: 10_000_000, durationYears: 2 },
      reserveDriver: { driverId: reserveDriverId, salaryAnnual: 2_000_000, durationYears: 1 },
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

  const createReserveContract = (opts?: Partial<DriverContractRecord>): DriverContractRecord => ({
    id: `cnt_rsv_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    career_id: career.id,
    user_id: career.user_id,
    driver_id: reserveDriverId,
    team_id: teamId,
    role: 'RESERVE',
    start_season: seasonYear,
    end_season: seasonYear,
    salary_annual: 2_000_000,
    contract_status: 'ACTIVE',
    source: 'PLAYER_SIGNING',
    signed_at: new Date().toISOString(),
    created: new Date().toISOString(),
    updated: new Date().toISOString(),
    ...opts,
  })

  return {
    career,
    careerState,
    teamId,
    otherTeamId,
    seasonYear,
    reserveDriverId,
    academyDriverId,
    freeAgentDriverId,
    createReserveContract,
  }
}

/**
 * Executa a suíte de testes TPC-R01 a TPC-R10
 */
export async function executeTpcReserveTestSuite(): Promise<TpcReserveTestSuiteReport> {
  const logs: string[] = [
    '🏎️ INICIANDO SUÍTE TPC-RESERVE-01-B2: Elegibilidade e Fluxo Canônico TPC para Piloto Reserva (TPC-R01 a TPC-R10)',
    'Regulamento FIA TPC: aceita Academia (≤22 anos) e Reserva ativo da própria equipe.',
  ]

  const scenarios: TpcReserveScenarioResult[] = []

  // Monza (CIR-0016, 5.793 km) ou primeiro circuito do catálogo
  const monza =
    circuits.find((c) => c.id === 'CIR-0016' || c.nome.includes('Monza')) || circuits[0]!
  // Spa-Francorchamps (CIR-0013, 7.004 km)
  const spa =
    circuits.find((c) => c.id === 'CIR-0013' || c.nome.includes('Spa')) ||
    circuits[1] ||
    circuits[0]!

  // =========================================================================
  // TPC-R01: Contrato ativo RESERVE da própria equipe → eligible = true, category = 'RESERVE'
  // =========================================================================
  try {
    const fixture = createSyntheticTpcReserveFixture()
    const { career, careerState, teamId, reserveDriverId, createReserveContract } = fixture

    const reserveContract = createReserveContract()
    const eligibility = isDriverEligibleForPrivateTesting(reserveDriverId, teamId, careerState, {
      career,
      contracts: [reserveContract],
    })

    const passed = eligibility.eligible === true && eligibility.category === 'RESERVE'

    scenarios.push({
      scenarioId: 'TPC-R01',
      scenarioName:
        'Contrato ativo RESERVE da própria equipe → eligible = true, category = RESERVE',
      passed,
      details: passed
        ? `PASS: Piloto reserva elegível com category='${eligibility.category}'.`
        : `FAIL: Inelegível ou categoria incorreta: eligible=${eligibility.eligible}, category=${eligibility.category}, reason=${eligibility.reason}`,
      metrics: { eligible: eligibility.eligible, category: eligibility.category },
    })
  } catch (err: any) {
    scenarios.push({
      scenarioId: 'TPC-R01',
      scenarioName: 'Contrato ativo RESERVE da própria equipe',
      passed: false,
      details: `CRASH: ${err?.message || String(err)}`,
    })
  }

  // =========================================================================
  // TPC-R02: Reserva com contrato de OUTRA equipe → rejected
  // =========================================================================
  try {
    const fixture = createSyntheticTpcReserveFixture()
    const { career, careerState, teamId, otherTeamId, reserveDriverId, createReserveContract } =
      fixture

    const otherTeamContract = createReserveContract({
      team_id: otherTeamId,
      role: 'RESERVE',
      contract_status: 'ACTIVE',
    })

    const eligibility = isDriverEligibleForPrivateTesting(reserveDriverId, teamId, careerState, {
      career,
      contracts: [otherTeamContract],
    })

    const passed = eligibility.eligible === false

    scenarios.push({
      scenarioId: 'TPC-R02',
      scenarioName: 'Reserva com contrato de OUTRA equipe → rejected',
      passed,
      details: passed
        ? `PASS: Rejeitado corretamente com motivo: "${eligibility.reason}".`
        : `FAIL: Piloto de outra equipe foi considerado elegível: eligible=${eligibility.eligible}`,
      metrics: { eligible: eligibility.eligible, reason: eligibility.reason },
    })
  } catch (err: any) {
    scenarios.push({
      scenarioId: 'TPC-R02',
      scenarioName: 'Reserva com contrato de OUTRA equipe',
      passed: false,
      details: `CRASH: ${err?.message || String(err)}`,
    })
  }

  // =========================================================================
  // TPC-R03: Free agent (sem contrato) → rejected
  // =========================================================================
  try {
    const fixture = createSyntheticTpcReserveFixture()
    const { career, careerState, teamId, freeAgentDriverId } = fixture

    const eligibility = isDriverEligibleForPrivateTesting(freeAgentDriverId, teamId, careerState, {
      career,
      contracts: [],
    })

    const passed = eligibility.eligible === false

    scenarios.push({
      scenarioId: 'TPC-R03',
      scenarioName: 'Free agent (sem contrato) → rejected',
      passed,
      details: passed
        ? `PASS: Agente livre rejeitado: "${eligibility.reason}".`
        : `FAIL: Agente livre aceito indevidamente: eligible=${eligibility.eligible}`,
      metrics: { eligible: eligibility.eligible, reason: eligibility.reason },
    })
  } catch (err: any) {
    scenarios.push({
      scenarioId: 'TPC-R03',
      scenarioName: 'Free agent (sem contrato)',
      passed: false,
      details: `CRASH: ${err?.message || String(err)}`,
    })
  }

  // =========================================================================
  // TPC-R04: Contrato RESERVE expirado (contract_status = 'EXPIRED' e/ou fora de vigência) → rejected
  // =========================================================================
  try {
    const fixture = createSyntheticTpcReserveFixture({ seasonYear: 2026 })
    const { career, careerState, teamId, reserveDriverId, createReserveContract } = fixture

    // Caso A: status EXPIRED
    const expiredStatusContract = createReserveContract({
      contract_status: 'EXPIRED',
      start_season: 2026,
      end_season: 2026,
    })
    const eligExpired = isDriverEligibleForPrivateTesting(reserveDriverId, teamId, careerState, {
      career,
      contracts: [expiredStatusContract],
      seasonYear: 2026,
    })

    // Caso B: fora de vigência temporal (temporada 2026, contrato era de 2024-2025)
    const outOfSeasonContract = createReserveContract({
      contract_status: 'ACTIVE',
      start_season: 2024,
      end_season: 2025,
    })
    const eligOutOfSeason = isDriverEligibleForPrivateTesting(
      reserveDriverId,
      teamId,
      careerState,
      {
        career,
        contracts: [outOfSeasonContract],
        seasonYear: 2026,
      },
    )

    const passed = eligExpired.eligible === false && eligOutOfSeason.eligible === false

    scenarios.push({
      scenarioId: 'TPC-R04',
      scenarioName: 'Contrato RESERVE expirado ou fora de vigência → rejected',
      passed,
      details: passed
        ? `PASS: Ambos os casos expirados foram rejeitados: ExpiredStatus="${eligExpired.reason}", OutOfSeason="${eligOutOfSeason.reason}".`
        : `FAIL: Algum contrato expirado foi aceito: eligExpired=${eligExpired.eligible}, eligOutOfSeason=${eligOutOfSeason.eligible}`,
      metrics: {
        expiredStatusEligible: eligExpired.eligible,
        outOfSeasonEligible: eligOutOfSeason.eligible,
      },
    })
  } catch (err: any) {
    scenarios.push({
      scenarioId: 'TPC-R04',
      scenarioName: 'Contrato RESERVE expirado ou fora de vigência',
      passed: false,
      details: `CRASH: ${err?.message || String(err)}`,
    })
  }

  // =========================================================================
  // TPC-R05: Piloto da Academia com vínculo ativo → eligible = true, category = 'ACADEMY'
  // =========================================================================
  try {
    const fixture = createSyntheticTpcReserveFixture()
    const { career, careerState, teamId, academyDriverId } = fixture

    // Vínculo canônico na Academia através de contracts_ledger.academyDrivers
    const eligibility = isDriverEligibleForPrivateTesting(academyDriverId, teamId, careerState, {
      career,
      referenceDate: '2026-06-01',
    })

    const passed = eligibility.eligible === true && eligibility.category === 'ACADEMY'

    scenarios.push({
      scenarioId: 'TPC-R05',
      scenarioName:
        'Piloto da Academia com vínculo ativo → eligible = true, category = ACADEMY (regra inalterada)',
      passed,
      details: passed
        ? `PASS: Piloto da Academia aprovado com category='${eligibility.category}'.`
        : `FAIL: Inelegível ou categoria incorreta: eligible=${eligibility.eligible}, category=${eligibility.category}, reason=${eligibility.reason}`,
      metrics: { eligible: eligibility.eligible, category: eligibility.category },
    })
  } catch (err: any) {
    scenarios.push({
      scenarioId: 'TPC-R05',
      scenarioName: 'Piloto da Academia com vínculo ativo',
      passed: false,
      details: `CRASH: ${err?.message || String(err)}`,
    })
  }

  // =========================================================================
  // TPC-R06: Reserva elegível processa TPC pelo fluxo canônico → confirmar que NENHUM academy_contract é criado
  // =========================================================================
  try {
    const fixture = createSyntheticTpcReserveFixture()
    const { career, careerState, teamId, reserveDriverId, createReserveContract } = fixture
    const contracts = [createReserveContract()]

    // Estado inicial de academyDrivers
    const initialAcademyDriversCount = careerState.contracts_ledger?.academyDrivers?.length || 0

    // 1. Planejar TPC para o Reserva
    const { session: plannedSession, updatedState: plannedState } = planTpcSession({
      careerId: career.id,
      teamId,
      driverId: reserveDriverId,
      circuitId: monza.id,
      scheduledLaps: 60,
      career,
      careerState,
      currentRound: 1,
      contracts,
    })

    // 2. Iniciar TPC
    const { session: activeSession, updatedState: activeState } = await startTpcSession({
      sessionId: plannedSession.id,
      career,
      careerState: plannedState,
    })

    // 3. Concluir TPC
    const completeRes = completeTpcSession({
      sessionId: activeSession.id,
      career,
      careerState: activeState,
      currentRound: 5,
    })

    const finalAcademyDrivers = completeRes.updatedState.contracts_ledger?.academyDrivers || []
    const reserveInAcademyDrivers = finalAcademyDrivers.some(
      (d: any) => (d.driverId || d.id) === reserveDriverId,
    )
    const academyDriversCountUnchanged = finalAcademyDrivers.length === initialAcademyDriversCount

    const passed =
      completeRes.session.status === 'COMPLETED' &&
      !reserveInAcademyDrivers &&
      academyDriversCountUnchanged

    scenarios.push({
      scenarioId: 'TPC-R06',
      scenarioName:
        'Reserva elegível processa TPC pelo fluxo canônico → NENHUM academy_contract criado',
      passed,
      details: passed
        ? `PASS: TPC concluído sem adicionar o reserva em academyDrivers (count=${finalAcademyDrivers.length}, reserveInAcademyDrivers=${reserveInAcademyDrivers}).`
        : `FAIL: Piloto reserva foi indevidamente inserido na academia: reserveInAcademyDrivers=${reserveInAcademyDrivers}, counts=${initialAcademyDriversCount}->${finalAcademyDrivers.length}`,
      metrics: {
        sessionStatus: completeRes.session.status,
        reserveInAcademyDrivers,
        finalAcademyDriversCount: finalAcademyDrivers.length,
      },
    })
  } catch (err: any) {
    scenarios.push({
      scenarioId: 'TPC-R06',
      scenarioName: 'Reserva elegível processa TPC pelo fluxo canônico',
      passed: false,
      details: `CRASH: ${err?.message || String(err)}`,
    })
  }

  // =========================================================================
  // TPC-R07: km do TPC lançados no ledger homologado correto do piloto RESERVE
  // =========================================================================
  try {
    const fixture = createSyntheticTpcReserveFixture()
    const { career, careerState, teamId, reserveDriverId, createReserveContract } = fixture
    const contracts = [createReserveContract()]

    // 40 voltas em Monza (40 × 5.793 = 231.7 km)
    const scheduledLaps = 40
    const { session: planned, updatedState: s1 } = planTpcSession({
      careerId: career.id,
      teamId,
      driverId: reserveDriverId,
      circuitId: monza.id,
      scheduledLaps,
      career,
      careerState,
      currentRound: 1,
      contracts,
    })

    const { session: active, updatedState: s2 } = await startTpcSession({
      sessionId: planned.id,
      career,
      careerState: s1,
    })

    const completeRes = completeTpcSession({
      sessionId: active.id,
      career,
      careerState: s2,
      currentRound: 5,
    })

    const sim = completeRes.simulationResult
    const expectedKm = Math.round(sim.completedLaps * monza.extensaoKm * 10) / 10
    const reserveKmInLedger = getTotalHomologatedMileageKm(
      reserveDriverId,
      completeRes.updatedState,
    )

    const mileageLedger =
      (completeRes.updatedState.contracts_ledger as any)?.homologatedMileageLedger || []
    const reserveEvents = mileageLedger.filter((e: any) => e.driverId === reserveDriverId)

    const passed =
      reserveKmInLedger === expectedKm &&
      reserveKmInLedger > 0 &&
      reserveEvents.length === 1 &&
      reserveEvents[0].activityType === 'TPC_TEST' &&
      reserveEvents[0].isHomologated === true

    scenarios.push({
      scenarioId: 'TPC-R07',
      scenarioName: 'km do TPC lançados no ledger homologado correto do piloto RESERVE',
      passed,
      details: passed
        ? `PASS: Homologados exatamente ${reserveKmInLedger} km para o piloto reserva no homologatedMileageLedger (1 evento TPC_TEST).`
        : `FAIL: Quilometragem não computada corretamente: ledgerKm=${reserveKmInLedger}, expectedKm=${expectedKm}, eventsCount=${reserveEvents.length}`,
      metrics: { reserveKmInLedger, expectedKm, eventsCount: reserveEvents.length },
    })
  } catch (err: any) {
    scenarios.push({
      scenarioId: 'TPC-R07',
      scenarioName: 'km do TPC lançados no ledger homologado',
      passed: false,
      details: `CRASH: ${err?.message || String(err)}`,
    })
  }

  // =========================================================================
  // TPC-R08: Piloto começa com 0 km; após acumular ≥300 km via TPC, regra canônica libera TL1 sem flag manual
  // =========================================================================
  try {
    const fixture = createSyntheticTpcReserveFixture()
    const { career, careerState, teamId, reserveDriverId, createReserveContract } = fixture
    const contracts = [createReserveContract()]

    // Quilometragem inicial = 0 km
    const initialKm = getTotalHomologatedMileageKm(reserveDriverId, careerState)

    // Circuito de Spa: 7.004 km. 45 voltas = 315.2 km (>= 300 km)
    const scheduledLaps = 45
    const { session: planned, updatedState: s1 } = planTpcSession({
      careerId: career.id,
      teamId,
      driverId: reserveDriverId,
      circuitId: spa.id,
      scheduledLaps,
      career,
      careerState,
      currentRound: 1,
      contracts,
    })

    const { session: active, updatedState: s2 } = await startTpcSession({
      sessionId: planned.id,
      career,
      careerState: s1,
    })

    const completeRes = completeTpcSession({
      sessionId: active.id,
      career,
      careerState: s2,
      currentRound: 5,
    })

    const totalKmAfter = getTotalHomologatedMileageKm(reserveDriverId, completeRes.updatedState)
    const evalPost = evaluateDriverSuperlicenceEligibility({
      driverId: reserveDriverId,
      career,
      careerState: completeRes.updatedState,
      referenceDate: '2026-06-15',
    })
    const licRecord = getDriverLicensingRecord(reserveDriverId, completeRes.updatedState)

    const passed =
      initialKm === 0 &&
      totalKmAfter >= 300 &&
      completeRes.provisionalFpGranted === true &&
      evalPost.allowedSessions.freePractice1 === true &&
      licRecord.status === 'PROVISIONAL_FP_AUTHORIZED'

    scenarios.push({
      scenarioId: 'TPC-R08',
      scenarioName:
        'Piloto começa com 0 km; após acumular ≥300 km via TPC, regra canônica libera TL1',
      passed,
      details: passed
        ? `PASS: Piloto evoluiu de 0 km para ${totalKmAfter} km e obteve autorização provisória TL1 automaticamente (allowedSessions.freePractice1=true, status=${licRecord.status}).`
        : `FAIL: TL1 não foi liberado aos 300 km: initialKm=${initialKm}, totalKm=${totalKmAfter}, provisionalFpGranted=${completeRes.provisionalFpGranted}, fp1Allowed=${evalPost.allowedSessions.freePractice1}, status=${licRecord.status}`,
      metrics: {
        initialKm,
        totalKmAfter,
        provisionalFpGranted: completeRes.provisionalFpGranted,
        allowedSessions: evalPost.allowedSessions,
        licRecordStatus: licRecord.status,
      },
    })
  } catch (err: any) {
    scenarios.push({
      scenarioId: 'TPC-R08',
      scenarioName: 'Piloto começa com 0 km; após acumular ≥300 km via TPC, libera TL1',
      passed: false,
      details: `CRASH: ${err?.message || String(err)}`,
    })
  }

  // =========================================================================
  // TPC-R09: Reprocessar o mesmo TPC → km e custo contabilizados uma só vez (idempotência)
  // =========================================================================
  try {
    const fixture = createSyntheticTpcReserveFixture({ cashBalance: 20_000_000 })
    const { career, careerState, teamId, reserveDriverId, createReserveContract } = fixture
    const contracts = [createReserveContract()]

    const { session: planned, updatedState: s1 } = planTpcSession({
      careerId: career.id,
      teamId,
      driverId: reserveDriverId,
      circuitId: monza.id,
      scheduledLaps: 50,
      career,
      careerState,
      currentRound: 1,
      contracts,
    })

    const { session: active, updatedState: s2 } = await startTpcSession({
      sessionId: planned.id,
      career,
      careerState: s1,
    })

    const cashAfterStart = s2.cash_balance ?? 0

    // 1ª conclusão
    const firstCompletion = completeTpcSession({
      sessionId: active.id,
      career,
      careerState: s2,
      currentRound: 5,
    })

    const kmFirst = getTotalHomologatedMileageKm(reserveDriverId, firstCompletion.updatedState)
    const eventsFirst = (
      (firstCompletion.updatedState.contracts_ledger as any)?.homologatedMileageLedger || []
    ).length
    const cashFirst = firstCompletion.updatedState.cash_balance ?? 0

    // 2ª conclusão da mesma sessão (replay / duplicação acidental)
    const secondCompletion = completeTpcSession({
      sessionId: active.id,
      career,
      careerState: firstCompletion.updatedState,
      currentRound: 5,
    })

    const kmSecond = getTotalHomologatedMileageKm(reserveDriverId, secondCompletion.updatedState)
    const eventsSecond = (
      (secondCompletion.updatedState.contracts_ledger as any)?.homologatedMileageLedger || []
    ).length
    const cashSecond = secondCompletion.updatedState.cash_balance ?? 0

    const passed =
      firstCompletion.alreadyCompleted === false &&
      secondCompletion.alreadyCompleted === true &&
      kmFirst === kmSecond &&
      eventsFirst === eventsSecond &&
      cashFirst === cashSecond &&
      cashFirst === cashAfterStart

    scenarios.push({
      scenarioId: 'TPC-R09',
      scenarioName: 'Reprocessar o mesmo TPC → km e custo contabilizados uma só vez (idempotência)',
      passed,
      details: passed
        ? `PASS: Idempotência garantida. 1ª execução registrou ${kmFirst} km; 2ª marcou alreadyCompleted=true mantendo exatamente ${kmSecond} km e saldo US$ ${cashSecond.toLocaleString()}.`
        : `FAIL: Replay alterou estado: km1=${kmFirst}, km2=${kmSecond}, events1=${eventsFirst}, events2=${eventsSecond}, cash1=${cashFirst}, cash2=${cashSecond}`,
      metrics: {
        kmFirst,
        kmSecond,
        eventsFirst,
        eventsSecond,
        alreadyCompleted: secondCompletion.alreadyCompleted,
      },
    })
  } catch (err: any) {
    scenarios.push({
      scenarioId: 'TPC-R09',
      scenarioName: 'Reprocessar o mesmo TPC (idempotência)',
      passed: false,
      details: `CRASH: ${err?.message || String(err)}`,
    })
  }

  // =========================================================================
  // TPC-R10: Reserva fora da Academia: TPC permitido, mas isDriverEligibleForAcademyTraining continua rejeitando
  // (Simulador Dinâmico, Preparação Física & Mental, Treinos Técnicos, Categorias de Base bloqueados)
  // =========================================================================
  try {
    const fixture = createSyntheticTpcReserveFixture()
    const { career, careerState, teamId, reserveDriverId, createReserveContract } = fixture
    const contracts = [createReserveContract()]

    // 1. TPC deve ser PERMITIDO para o Reserva
    const tpcEligibility = isDriverEligibleForPrivateTesting(reserveDriverId, teamId, careerState, {
      career,
      contracts,
    })

    // 2. isDriverEligibleForAcademyTraining DEVE REJEITAR o Reserva fora da Academia
    const academyEligibility = isDriverEligibleForAcademyTraining(
      reserveDriverId,
      teamId,
      careerState,
    )

    const passed =
      tpcEligibility.eligible === true &&
      tpcEligibility.category === 'RESERVE' &&
      academyEligibility.eligible === false

    scenarios.push({
      scenarioId: 'TPC-R10',
      scenarioName:
        'Reserva fora da Academia: TPC permitido, mas isDriverEligibleForAcademyTraining continua rejeitando',
      passed,
      details: passed
        ? `PASS: Piloto reserva é elegível para TPC (category=RESERVE), mas rigorosamente barrado em treinos exclusivos de Academia: "${academyEligibility.reason}".`
        : `FAIL: Inconsistência nos filtros de elegibilidade: tpcEligible=${tpcEligibility.eligible}, tpcCat=${tpcEligibility.category}, academyEligible=${academyEligibility.eligible}`,
      metrics: {
        tpcEligible: tpcEligibility.eligible,
        tpcCategory: tpcEligibility.category,
        academyEligible: academyEligibility.eligible,
        academyReason: academyEligibility.reason,
      },
    })
  } catch (err: any) {
    scenarios.push({
      scenarioId: 'TPC-R10',
      scenarioName: 'Reserva fora da Academia (bloqueio de treinos exclusivos)',
      passed: false,
      details: `CRASH: ${err?.message || String(err)}`,
    })
  }

  const checksPassed = scenarios.filter((s) => s.passed).length
  const totalChecks = scenarios.length
  const passed = checksPassed === totalChecks

  logs.push(
    `📊 RELATÓRIO FINAL DA SUÍTE TPC-RESERVE-01-B2: ${checksPassed}/${totalChecks} aprovados. Status geral: ${
      passed ? 'PASS' : 'FAIL'
    }`,
  )

  return {
    suiteName: 'TPC-RESERVE-01-B2 — Elegibilidade e Fluxo de TPC para Piloto Reserva',
    version: '0.0.249',
    timestamp: new Date().toISOString(),
    passed,
    checksPassed,
    totalChecks,
    scenarios,
    logs,
  }
}
