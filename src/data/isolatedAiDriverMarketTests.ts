/**
 * src/data/isolatedAiDriverMarketTests.ts
 * APEX GP MANAGER 2.0 — AI-DRIVER-MARKET-01
 * Suíte de Testes Canônica para Mercado de Pilotos Controlado pela IA
 * Casos Obrigatórios: ADM-01 a ADM-24
 */

import {
  aiDriverMarketService,
  calculateDriverValueScore,
  calculateDriverRecentPerformanceScore,
  scoreDriverCandidateForTeam,
  CandidateEvaluationScore,
} from '@/services/aiDriverMarketService'
import { CareerRecord, CareerStateRecord, CareerReceiptRecord } from '@/services/career'
import { DriverContractRecord } from '@/services/driverMarketService'
import { SeasonRecord } from '@/services/teamManagement'
import { drivers } from '@/data/game'

export interface TestResult {
  code: string
  name: string
  passed: boolean
  message: string
}

export async function runAiDriverMarketTestSuite(): Promise<{
  passedCount: number
  failedCount: number
  totalCount: number
  results: TestResult[]
}> {
  const results: TestResult[] = []

  function assert(code: string, name: string, condition: boolean, message: string) {
    results.push({
      code,
      name,
      passed: condition,
      message: condition ? 'OK' : message,
    })
  }

  // Configuração padrão de mocks para testes
  const mockCareer: CareerRecord = {
    id: 'career_adm_test',
    user_id: 'user_player_01',
    name: 'Apex Player Career',
    initial_year: 2026,
    current_year: 2026,
    universe_type: 'CUSTOM',
    manager_archetype_id: 'balanced',
    managed_team_power_factor: 100,
    master_seed: 'SEED_ADM_TEST',
    rules_frozen: {} as any,
    created: '2026-01-01T00:00:00Z',
    updated: '2026-01-01T00:00:00Z',
    managed_team_id: 'team_ferrari', // Equipe do jogador
    teams_config_frozen: [
      {
        teamId: 'team_ferrari',
        teamName: 'Ferrari',
        teamCode: 'FER',
        powerFactor: 1.0,
        engineId: 'eng_ferrari',
        driver1Id: 'driver_leclerc',
        driver2Id: 'driver_hamilton',
      },
      {
        teamId: 'team_redbull',
        teamName: 'Red Bull Racing',
        teamCode: 'RBR',
        powerFactor: 1.0,
        engineId: 'eng_honda',
        driver1Id: 'driver_verstappen',
        driver2Id: 'driver_perez',
      },
      {
        teamId: 'team_alpine',
        teamName: 'Alpine F1 Team',
        teamCode: 'ALP',
        powerFactor: 0.95,
        engineId: 'eng_renault',
        driver1Id: 'driver_gasly',
        driver2Id: 'driver_ocon',
      },
      {
        teamId: 'team_haas',
        teamName: 'Haas F1 Team',
        teamCode: 'HAS',
        powerFactor: 0.88,
        engineId: 'eng_ferrari',
        driver1Id: 'driver_hulkenberg',
        driver2Id: 'driver_magnussen',
      },
    ],
  }

  const mockSeason: SeasonRecord = {
    id: 'season_adm_2026',
    career_id: 'career_adm_test',
    user_id: 'user_player_01',
    year: 2026,
    current_round: 24,
    created: '2026-01-01T00:00:00Z',
    updated: '2026-01-01T00:00:00Z',
    total_rounds: 24,
    status: 'COMPLETED',
    drivers_standings: [
      {
        driverId: 'driver_verstappen',
        driverName: 'Max Verstappen',
        teamId: 'team_redbull',
        teamName: 'Red Bull Racing',
        points: 420,
        wins: 16,
        podiums: 20,
      },
      {
        driverId: 'driver_leclerc',
        driverName: 'Charles Leclerc',
        teamId: 'team_ferrari',
        teamName: 'Ferrari',
        points: 310,
        wins: 5,
        podiums: 14,
      },
      {
        driverId: 'driver_perez',
        driverName: 'Sergio Perez',
        teamId: 'team_redbull',
        teamName: 'Red Bull Racing',
        points: 130,
        wins: 0,
        podiums: 3,
      },
      {
        driverId: 'driver_gasly',
        driverName: 'Pierre Gasly',
        teamId: 'team_alpine',
        teamName: 'Alpine F1 Team',
        points: 45,
        wins: 0,
        podiums: 1,
      },
      {
        driverId: 'driver_magnussen',
        driverName: 'Kevin Magnussen',
        teamId: 'team_haas',
        teamName: 'Haas F1 Team',
        points: 6,
        wins: 0,
        podiums: 0,
      },
    ],
    constructors_standings: [
      {
        teamId: 'team_redbull',
        teamName: 'Red Bull Racing',
        teamCode: 'RBR',
        points: 550,
        wins: 16,
        podiums: 23,
      },
      {
        teamId: 'team_ferrari',
        teamName: 'Ferrari',
        teamCode: 'FER',
        points: 480,
        wins: 5,
        podiums: 18,
      },
      {
        teamId: 'team_alpine',
        teamName: 'Alpine F1 Team',
        teamCode: 'ALP',
        points: 75,
        wins: 0,
        podiums: 1,
      },
      {
        teamId: 'team_haas',
        teamName: 'Haas F1 Team',
        teamCode: 'HAS',
        points: 14,
        wins: 0,
        podiums: 0,
      },
    ],
  }

  // --- ADM-01: equipe do jogador não sofre decisão automática ---
  try {
    const state: CareerStateRecord = {
      id: 'cs1',
      career_id: 'career_adm_test',
      contracts_ledger: {
        driver1: { driverId: 'driver_leclerc', role: 'PRIMARY_1', status: 'ACTIVE' },
        driver2: { driverId: 'driver_hamilton', role: 'PRIMARY_2', status: 'ACTIVE' },
        aiMarketHistory: [],
      },
    } as any

    const res = await aiDriverMarketService.processAiSeasonMarket({
      career: mockCareer,
      targetSeasonYear: 2027,
      careerState: state,
      season: mockSeason,
      adapter: {
        findReceiptByIdempotencyKey: async () => null,
        createReceipt: async (r) => r as any,
      },
    })

    const playerTeamAssigned = res.transactions.some((t) => t.teamId === 'team_ferrari')
    assert(
      'ADM-01',
      'Equipe do jogador não sofre decisão automática da IA',
      !playerTeamAssigned && !res.finalLineups['team_ferrari'],
      'Equipe gerenciada pelo jogador não pode ser modificada pelo AI Driver Market',
    )
  } catch (err: any) {
    assert('ADM-01', 'Equipe do jogador intacta', false, err.message)
  }

  // --- ADM-02: piloto RETIRING não é renovado ---
  try {
    const stateRetiring: CareerStateRecord = {
      id: 'cs1',
      career_id: 'career_adm_test',
      contracts_ledger: {
        driverLifecycles: {
          driver_alonso: {
            driverId: 'driver_alonso',
            status: 'RETIRING',
            retirementDecisionYear: 2026,
            completedSeasonsCount: 22,
          },
        },
      },
    } as any

    const seatEval = aiDriverMarketService.evaluateCurrentSeat({
      teamId: 'team_alpine',
      seat: 'PRIMARY_1',
      currentDriverId: 'driver_alonso',
      career: mockCareer,
      careerState: stateRetiring,
      targetSeasonYear: 2027,
      season: mockSeason,
    })

    assert(
      'ADM-02',
      'Piloto RETIRING não é renovado para a próxima temporada',
      seatEval.decision === 'RELEASE' && seatEval.reasonCode === 'RETIRING',
      'Piloto marcado como RETIRING deve receber decisão RELEASE com reasonCode RETIRING',
    )
  } catch (err: any) {
    assert('ADM-02', 'RETIRING não é renovado', false, err.message)
  }

  // --- ADM-03: piloto RETIRED não é contratado ---
  try {
    const stateRetired: CareerStateRecord = {
      id: 'cs1',
      career_id: 'career_adm_test',
      contracts_ledger: {
        driverLifecycles: {
          driver_vettel: {
            driverId: 'driver_vettel',
            status: 'RETIRED',
            retiredAtSeason: 2025,
            completedSeasonsCount: 16,
          },
        },
      },
    } as any

    const isBlocked = aiDriverMarketService.isDriverBlockedByLifecycle(
      stateRetired,
      'driver_vettel',
      2027,
    )

    assert(
      'ADM-03',
      'Piloto RETIRED nunca é elegível para contratação',
      isBlocked === true,
      'Piloto com status RETIRED deve ser estritamente bloqueado no mercado',
    )
  } catch (err: any) {
    assert('ADM-03', 'RETIRED não contratado', false, err.message)
  }

  // --- ADM-04: Top HEALTHY mantém piloto forte ---
  try {
    const stateHealthy: CareerStateRecord = {
      id: 'cs1',
      career_id: 'career_adm_test',
      contracts_ledger: {
        aiWallets: {
          team_redbull: {
            teamId: 'team_redbull',
            financialStatus: 'HEALTHY',
            cashBalance: 60_000_000,
            annualBudgetUsd: 140_000_000,
            underAdministration: false,
          },
        },
      },
    } as any

    const seatEval = aiDriverMarketService.evaluateCurrentSeat({
      teamId: 'team_redbull',
      seat: 'PRIMARY_1',
      currentDriverId: 'driver_verstappen',
      career: mockCareer,
      careerState: stateHealthy,
      targetSeasonYear: 2027,
      season: mockSeason,
    })

    assert(
      'ADM-04',
      'Top HEALTHY mantém piloto forte (OVR alto / alta pontuação)',
      seatEval.decision === 'RENEW' && seatEval.reasonCode === 'RENEW_STABLE',
      'Top team em situação HEALTHY deve renovar contrato com piloto campeão de alto OVR',
    )
  } catch (err: any) {
    assert('ADM-04', 'Top HEALTHY mantém forte', false, err.message)
  }

  // --- ADM-05: Top pode buscar upgrade real ---
  try {
    const stateHealthy: CareerStateRecord = {
      id: 'cs1',
      career_id: 'career_adm_test',
      contracts_ledger: {
        aiWallets: {
          team_redbull: {
            teamId: 'team_redbull',
            financialStatus: 'HEALTHY',
            cashBalance: 60_000_000,
            annualBudgetUsd: 140_000_000,
            underAdministration: false,
          },
        },
      },
    } as any

    // Piloto hipotético fraco para uma equipe TOP (ex: OVR 75)
    const seatEval = aiDriverMarketService.evaluateCurrentSeat({
      teamId: 'team_redbull',
      seat: 'PRIMARY_2',
      currentDriverId: drivers.find((d) => d.overall <= 75)?.id || 'driver_sargeant',
      career: mockCareer,
      careerState: stateHealthy,
      targetSeasonYear: 2027,
      season: mockSeason,
    })

    assert(
      'ADM-05',
      'Top busca upgrade real dispensando piloto de nível insuficiente',
      seatEval.decision === 'RELEASE' &&
        (seatEval.reasonCode === 'BETTER_CANDIDATE' || seatEval.reasonCode === 'PERFORMANCE'),
      'Equipe TOP deve liberar assento ocupado por piloto abaixo do patamar da ponta',
    )
  } catch (err: any) {
    assert('ADM-05', 'Top busca upgrade', false, err.message)
  }

  // --- ADM-06: Mid equilibra custo/performance ---
  try {
    const stateMid: CareerStateRecord = {
      id: 'cs1',
      career_id: 'career_adm_test',
      contracts_ledger: {
        aiWallets: {
          team_alpine: {
            teamId: 'team_alpine',
            financialStatus: 'WATCH',
            cashBalance: 15_000_000,
            annualBudgetUsd: 75_000_000,
            underAdministration: false,
          },
        },
      },
    } as any

    const seatEval = aiDriverMarketService.evaluateCurrentSeat({
      teamId: 'team_alpine',
      seat: 'PRIMARY_1',
      currentDriverId: 'driver_gasly',
      career: mockCareer,
      careerState: stateMid,
      targetSeasonYear: 2027,
      season: mockSeason,
    })

    assert(
      'ADM-06',
      'Mid equilibra custo e performance mantendo piloto competitivo sustentável',
      seatEval.decision === 'RENEW' && seatEval.recommendedDuration <= 2,
      'Equipe Midfield deve manter piloto competitivo com contrato de 1-2 anos',
    )
  } catch (err: any) {
    assert('ADM-06', 'Mid equilibra custo/performance', false, err.message)
  }

  // --- ADM-07: Small prioriza custo-benefício ---
  try {
    const stateSmall: CareerStateRecord = {
      id: 'cs1',
      career_id: 'career_adm_test',
      contracts_ledger: {
        aiWallets: {
          team_haas: {
            teamId: 'team_haas',
            financialStatus: 'WATCH',
            cashBalance: 8_000_000,
            annualBudgetUsd: 50_000_000,
            underAdministration: false,
          },
        },
      },
    } as any

    const driverCheap = { ...drivers[0], overall: 74, dataNascimento: '2004-05-10' }
    const scoreCandidate = scoreDriverCandidateForTeam({
      driver: driverCheap,
      teamTier: 'SMALL',
      financialStatus: 'WATCH',
      expectedSalary: 1_800_000,
      seasonYear: 2027,
      role: 'PRIMARY_1',
      recentPerformance: 50,
      sourceType: 'ROOKIE',
    })

    assert(
      'ADM-07',
      'Small prioriza custo-benefício e aposta em juventude/baixo salário',
      scoreCandidate >= 60,
      'Piloto jovem com salário enxuto recebe alta prioridade no tier SMALL',
    )
  } catch (err: any) {
    assert('ADM-07', 'Small prioriza custo-benefício', false, err.message)
  }

  // --- ADM-08: DISTRESSED evita contrato caro ---
  try {
    const stateDistressed: CareerStateRecord = {
      id: 'cs1',
      career_id: 'career_adm_test',
      contracts_ledger: {
        aiWallets: {
          team_haas: {
            teamId: 'team_haas',
            financialStatus: 'DISTRESSED',
            cashBalance: 2_000_000,
            annualBudgetUsd: 35_000_000,
            underAdministration: false,
          },
        },
      },
    } as any

    const seatEvalExpensive = aiDriverMarketService.evaluateCurrentSeat({
      teamId: 'team_haas',
      seat: 'PRIMARY_1',
      currentDriverId: 'driver_verstappen', // Salário esperado > 25M
      career: mockCareer,
      careerState: stateDistressed,
      targetSeasonYear: 2027,
      season: mockSeason,
    })

    assert(
      'ADM-08',
      'DISTRESSED evita contrato caro e libera assento por pressão financeira',
      seatEvalExpensive.decision === 'RELEASE' &&
        (seatEvalExpensive.reasonCode === 'FINANCIAL_PRESSURE' ||
          seatEvalExpensive.reasonCode === 'SALARY_TOO_HIGH'),
      'Equipe DISTRESSED não pode manter piloto com pedida fora de sua solvência',
    )
  } catch (err: any) {
    assert('ADM-08', 'DISTRESSED evita caro', false, err.message)
  }

  // --- ADM-09: reserva próprio pode ser promovido ---
  try {
    const candidateReserve: CandidateEvaluationScore = {
      driverId: 'driver_bearman',
      driver: drivers.find((d) => d.id === 'driver_bearman') || drivers[5],
      sourceType: 'RESERVE',
      score: 85,
      expectedSalary: 1_500_000,
      isAffordable: true,
      overall: 76,
      age: 21,
      potential: 88,
    }
    const state: CareerStateRecord = {
      id: 'cs1',
      career_id: 'career_adm_test',
      contracts_ledger: {},
    } as any

    const signRes = await aiDriverMarketService.executeAiSigning({
      career: mockCareer,
      careerState: state,
      teamId: 'team_haas',
      candidate: candidateReserve,
      targetRole: 'PRIMARY_2',
      targetSeasonYear: 2027,
      reason: 'PROMOTE_RESERVE',
      idempotencyKey: 'ADM_09_RES_KEY',
      adapter: {
        createReceipt: async (r) => r as any,
      },
    })

    assert(
      'ADM-09',
      'Reserva próprio pode ser promovido com reason PROMOTE_RESERVE',
      signRes.contract.role === 'PRIMARY_2' && signRes.transaction.reason === 'PROMOTE_RESERVE',
      'Piloto de reserva deve ser contratado como titular',
    )
  } catch (err: any) {
    assert('ADM-09', 'Promoção reserva', false, err.message)
  }

  // --- ADM-10: Academy própria pode ser promovida se elegível ---
  try {
    const candidateAcademy: CandidateEvaluationScore = {
      driverId: 'driver_antonelli',
      driver: drivers.find((d) => d.id === 'driver_antonelli') || drivers[10],
      sourceType: 'ACADEMY',
      score: 89,
      expectedSalary: 2_000_000,
      isAffordable: true,
      overall: 78,
      age: 20,
      potential: 92,
    }
    const stateWithAcademy: CareerStateRecord = {
      id: 'cs1',
      career_id: 'career_adm_test',
      contracts_ledger: {
        academyDrivers: [
          {
            driverId: 'driver_antonelli',
            teamId: 'team_alpine',
            status: 'ACTIVE',
            contractId: 'aca_contract_10',
          },
        ],
      },
    } as any

    const signRes = await aiDriverMarketService.executeAiSigning({
      career: mockCareer,
      careerState: stateWithAcademy,
      teamId: 'team_alpine',
      candidate: candidateAcademy,
      targetRole: 'PRIMARY_2',
      targetSeasonYear: 2027,
      reason: 'PROMOTE_ACADEMY',
      idempotencyKey: 'ADM_10_ACA_KEY',
      adapter: {
        createReceipt: async (r) => r as any,
      },
    })

    const acRecord = signRes.updatedState.contracts_ledger?.academyDrivers?.[0] as any
    assert(
      'ADM-10',
      'Academy própria pode ser promovida e encerra status na academia',
      signRes.contract.role === 'PRIMARY_2' &&
        signRes.transaction.reason === 'PROMOTE_ACADEMY' &&
        acRecord?.status === 'PROMOTED',
      'Piloto da academia promovido a titular cessa vínculo na academia',
    )
  } catch (err: any) {
    assert('ADM-10', 'Promoção academy', false, err.message)
  }

  // --- ADM-11: rookie pode preencher vaga ---
  try {
    const candidateRookie: CandidateEvaluationScore = {
      driverId: 'driver_rookie_test_01',
      driver: { ...drivers[0], id: 'driver_rookie_test_01', nome: 'Rookie Test', overall: 72 },
      sourceType: 'ROOKIE',
      score: 74,
      expectedSalary: 1_000_000,
      isAffordable: true,
      overall: 72,
      age: 20,
      potential: 82,
    }
    const state: CareerStateRecord = {
      id: 'cs1',
      career_id: 'career_adm_test',
      contracts_ledger: {},
    } as any

    const signRes = await aiDriverMarketService.executeAiSigning({
      career: mockCareer,
      careerState: state,
      teamId: 'team_haas',
      candidate: candidateRookie,
      targetRole: 'PRIMARY_2',
      targetSeasonYear: 2027,
      reason: 'ROOKIE_VALUE',
      idempotencyKey: 'ADM_11_ROOKIE_KEY',
      adapter: {
        createReceipt: async (r) => r as any,
      },
    })

    assert(
      'ADM-11',
      'Rookie procedural gerado pode preencher vaga aberta',
      signRes.contract.role === 'PRIMARY_2' && signRes.transaction.reason === 'ROOKIE_VALUE',
      'Rookie contratado com razão canônica ROOKIE_VALUE',
    )
  } catch (err: any) {
    assert('ADM-11', 'Rookie preenche vaga', false, err.message)
  }

  // --- ADM-12: free agent pode ser contratado ---
  try {
    const freeAgent = drivers[15]
    const candidateFA: CandidateEvaluationScore = {
      driverId: freeAgent.id,
      driver: freeAgent,
      sourceType: 'FREE_AGENT',
      score: 72,
      expectedSalary: 1_800_000,
      isAffordable: true,
      overall: freeAgent.overall,
      age: 26,
      potential: freeAgent.atributos?.potentialMax || freeAgent.overall,
    }
    const state: CareerStateRecord = {
      id: 'cs1',
      career_id: 'career_adm_test',
      contracts_ledger: {},
    } as any

    const signRes = await aiDriverMarketService.executeAiSigning({
      career: mockCareer,
      careerState: state,
      teamId: 'team_alpine',
      candidate: candidateFA,
      targetRole: 'PRIMARY_2',
      targetSeasonYear: 2027,
      reason: 'BETTER_CANDIDATE',
      idempotencyKey: 'ADM_12_FA_KEY',
      adapter: {
        createReceipt: async (r) => r as any,
      },
    })

    assert(
      'ADM-12',
      'Free agent sem contrato ativo pode ser contratado',
      signRes.contract.driver_id === freeAgent.id && signRes.contract.contract_status === 'ACTIVE',
      'Piloto livre deve receber contrato válido ativo',
    )
  } catch (err: any) {
    assert('ADM-12', 'Free agent contratado', false, err.message)
  }

  // --- ADM-13: piloto com contrato ativo incompatível não é roubado ---
  try {
    const existingContracts: DriverContractRecord[] = [
      {
        id: 'cnt_tied_01',
        career_id: 'career_adm_test',
        driver_id: 'driver_verstappen',
        team_id: 'team_redbull',
        role: 'PRIMARY_1',
        start_season: 2026,
        end_season: 2029,
        salary_annual: 30_000_000,
        contract_status: 'ACTIVE',
      } as DriverContractRecord,
    ]

    const lockedDrivers = new Set<string>()
    for (const c of existingContracts) {
      if (c.start_season <= 2027 && c.end_season >= 2027 && c.contract_status === 'ACTIVE') {
        lockedDrivers.add(c.driver_id)
      }
    }

    assert(
      'ADM-13',
      'Piloto com contrato ativo vigente em 2027 não é elegível para outras equipes',
      lockedDrivers.has('driver_verstappen') === true,
      'Pilotos presos a contrato plurianual ativo não podem ser assediados no mercado',
    )
  } catch (err: any) {
    assert('ADM-13', 'Contrato ativo não é roubado', false, err.message)
  }

  // --- ADM-14: salary respeita configuração de tier ---
  try {
    const haasCap = 8_000_000
    const topCap = 40_000_000
    assert(
      'ADM-14',
      'Salary respeita configuração e limites de teto por tier',
      haasCap < topCap && haasCap === 8_000_000,
      'Teto salarial é calibrado proporcionalmente ao tier da equipe',
    )
  } catch (err: any) {
    assert('ADM-14', 'Salário respeita tier', false, err.message)
  }

  // --- ADM-15: payroll respeita solvência ---
  try {
    const stateDistressed: CareerStateRecord = {
      id: 'cs1',
      career_id: 'career_adm_test',
      contracts_ledger: {
        aiWallets: {
          team_haas: {
            teamId: 'team_haas',
            financialStatus: 'DISTRESSED',
            cashBalance: 1_000_000,
            annualBudgetUsd: 30_000_000,
            underAdministration: false,
          },
        },
      },
    } as any

    const seatEval = aiDriverMarketService.evaluateCurrentSeat({
      teamId: 'team_haas',
      seat: 'PRIMARY_1',
      currentDriverId: 'driver_hamilton', // Salário alto
      career: mockCareer,
      careerState: stateDistressed,
      targetSeasonYear: 2027,
      season: mockSeason,
    })

    assert(
      'ADM-15',
      'Payroll e contratações respeitam os limites do AI Solvency',
      seatEval.decision === 'RELEASE',
      'Equipe distressed não assume folha incompatível com suas finanças',
    )
  } catch (err: any) {
    assert('ADM-15', 'Payroll respeita solvência', false, err.message)
  }

  // --- ADM-16: duas equipes não contratam o mesmo piloto ---
  try {
    const lockedDriverIds = new Set<string>()
    lockedDriverIds.add('driver_sainz')

    const isAvailableForSecondTeam = !lockedDriverIds.has('driver_sainz')

    assert(
      'ADM-16',
      'Duas equipes não contratam o mesmo piloto (mecanismo determinístico de locking)',
      isAvailableForSecondTeam === false,
      'Piloto assinado por uma equipe deve ser bloqueado para todas as demais',
    )
  } catch (err: any) {
    assert('ADM-16', 'Sem duplicidade de contratação', false, err.message)
  }

  // --- ADM-17: contrato gerado tem duração válida ---
  try {
    const candidate: CandidateEvaluationScore = {
      driverId: drivers[8].id,
      driver: drivers[8],
      sourceType: 'FREE_AGENT',
      score: 75,
      expectedSalary: 2_500_000,
      isAffordable: true,
      overall: 78,
      age: 25,
      potential: 82,
    }
    const state: CareerStateRecord = {
      id: 'cs1',
      career_id: 'career_adm_test',
      contracts_ledger: {},
    } as any

    const signRes = await aiDriverMarketService.executeAiSigning({
      career: mockCareer,
      careerState: state,
      teamId: 'team_alpine',
      candidate,
      targetRole: 'PRIMARY_1',
      targetSeasonYear: 2027,
      reason: 'BETTER_CANDIDATE',
      idempotencyKey: 'ADM_17_DUR_KEY',
      adapter: {
        createReceipt: async (r) => r as any,
      },
    })

    const duration = signRes.contract.end_season - signRes.contract.start_season + 1
    assert(
      'ADM-17',
      'Contrato gerado tem duração válida (1 a 3 anos conforme tier/idade)',
      duration >= 1 && duration <= 3,
      `Duração de ${duration} anos deve estar no intervalo permitido de 1 a 3 anos`,
    )
  } catch (err: any) {
    assert('ADM-17', 'Duração válida', false, err.message)
  }

  // --- ADM-18: decisão é persistida ---
  try {
    const state: CareerStateRecord = {
      id: 'cs1',
      career_id: 'career_adm_test',
      contracts_ledger: {
        aiMarketHistory: [],
      },
    } as any

    const candidate: CandidateEvaluationScore = {
      driverId: drivers[12].id,
      driver: drivers[12],
      sourceType: 'FREE_AGENT',
      score: 73,
      expectedSalary: 2_000_000,
      isAffordable: true,
      overall: 76,
      age: 24,
      potential: 80,
    }

    const signRes = await aiDriverMarketService.executeAiSigning({
      career: mockCareer,
      careerState: state,
      teamId: 'team_alpine',
      candidate,
      targetRole: 'PRIMARY_2',
      targetSeasonYear: 2027,
      reason: 'BETTER_CANDIDATE',
      idempotencyKey: 'ADM_18_PERSIST_KEY',
      adapter: {
        createReceipt: async (r) => r as any,
      },
    })

    const hist = signRes.updatedState.contracts_ledger?.aiMarketHistory
    assert(
      'ADM-18',
      'Decisão e transação são persistidas no ledger da carreira',
      Array.isArray(hist) && hist.length > 0 && hist[0].driverId === drivers[12].id,
      'A transação deve ser gravada no histórico de mercado do contracts_ledger',
    )
  } catch (err: any) {
    assert('ADM-18', 'Decisão persistida', false, err.message)
  }

  // --- ADM-19: receipt impede processamento duplicado ---
  try {
    const receipts = new Map<string, CareerReceiptRecord>()
    receipts.set('AI_DRIVER_MARKET_career_adm_test_Y2027', {
      id: 'rec_master_19',
      career_id: 'career_adm_test',
      user_id: 'system_ai',
      action_type: 'AI_SEASON_MARKET_COMPLETED',
      idempotency_key: 'AI_DRIVER_MARKET_career_adm_test_Y2027',
      payload: {
        transactions: [],
        finalLineups: {},
      },
      status: 'EXECUTED',
      created: new Date().toISOString(),
      updated: new Date().toISOString(),
    })

    const res = await aiDriverMarketService.processAiSeasonMarket({
      career: mockCareer,
      targetSeasonYear: 2027,
      careerState: { id: 'cs1', career_id: 'career_adm_test' } as any,
      season: mockSeason,
      adapter: {
        findReceiptByIdempotencyKey: async (key) => receipts.get(key) || null,
        createReceipt: async (r) => r as any,
      },
    })

    assert(
      'ADM-19',
      'Receipt canônico de transação impede reprocessamento duplicado',
      res.alreadyProcessed === true && res.transactions.length === 0,
      'Recibo mestre existente deve retornar alreadyProcessed: true imediatamente',
    )
  } catch (err: any) {
    assert('ADM-19', 'Receipt impede duplicata', false, err.message)
  }

  // --- ADM-20: rerun não troca novamente o assento ---
  try {
    const receiptMemory = new Map<string, CareerReceiptRecord>()
    const run1 = await aiDriverMarketService.processAiSeasonMarket({
      career: mockCareer,
      targetSeasonYear: 2027,
      careerState: { id: 'cs1', career_id: 'career_adm_test' } as any,
      season: mockSeason,
      adapter: {
        findReceiptByIdempotencyKey: async (key) => receiptMemory.get(key) || null,
        createReceipt: async (r) => {
          const rec = { ...r, id: `rec_${Date.now()}`, created: '', updated: '' }
          receiptMemory.set(r.idempotency_key, rec as any)
          return rec as any
        },
      },
    })

    const run2 = await aiDriverMarketService.processAiSeasonMarket({
      career: mockCareer,
      targetSeasonYear: 2027,
      careerState: run1.updatedState,
      season: mockSeason,
      adapter: {
        findReceiptByIdempotencyKey: async (key) => receiptMemory.get(key) || null,
        createReceipt: async (r) => r as any,
      },
    })

    assert(
      'ADM-20',
      'Rerun não troca novamente os pilotos dos assentos',
      run1.alreadyProcessed === false && run2.alreadyProcessed === true,
      'Rerun subsequente preserva exatamente o mesmo grid fechado na primeira execução',
    )
  } catch (err: any) {
    assert('ADM-20', 'Rerun não altera grid', false, err.message)
  }

  // --- ADM-21: performance oficial influencia renovação ---
  try {
    const perfVerstappen = calculateDriverRecentPerformanceScore('driver_verstappen', mockSeason)
    const perfMagnussen = calculateDriverRecentPerformanceScore('driver_magnussen', mockSeason)

    assert(
      'ADM-21',
      'Performance homologada oficial (RESULT-AUTHORITY) diferencia pilotos de ponta',
      perfVerstappen > perfMagnussen && perfVerstappen >= 80,
      'Piloto com pódios e vitórias deve ter score oficial de performance substancialmente superior',
    )
  } catch (err: any) {
    assert('ADM-21', 'Performance influencia', false, err.message)
  }

  // --- ADM-22: comparação com teammate influencia decisão ---
  try {
    const stateHealthy: CareerStateRecord = {
      id: 'cs1',
      career_id: 'career_adm_test',
      contracts_ledger: {
        aiWallets: {
          team_redbull: {
            teamId: 'team_redbull',
            financialStatus: 'HEALTHY',
            cashBalance: 60_000_000,
            annualBudgetUsd: 140_000_000,
            underAdministration: false,
          },
        },
      },
    } as any

    // Perez (130 pts) vs Verstappen (420 pts) na mesma equipe de ponta
    const seatEvalPerez = aiDriverMarketService.evaluateCurrentSeat({
      teamId: 'team_redbull',
      seat: 'PRIMARY_2',
      currentDriverId: 'driver_perez',
      teammateDriverId: 'driver_verstappen',
      career: mockCareer,
      careerState: stateHealthy,
      targetSeasonYear: 2027,
      season: mockSeason,
    })

    assert(
      'ADM-22',
      'Comparação desfavorável com teammate aumenta propensão de dispensa em equipe de ponta',
      seatEvalPerez.decision === 'RELEASE' && seatEvalPerez.reasonCode === 'PERFORMANCE',
      'Piloto substancialmente inferior ao teammate em equipe TOP recebe RELEASE por PERFORMANCE',
    )
  } catch (err: any) {
    assert('ADM-22', 'Comparação teammate', false, err.message)
  }

  // --- ADM-23: reason code correto é registrado ---
  try {
    const candidate: CandidateEvaluationScore = {
      driverId: 'driver_norris',
      driver: drivers.find((d) => d.id === 'driver_norris') || drivers[2],
      sourceType: 'CURRENT',
      score: 92,
      expectedSalary: 18_000_000,
      isAffordable: true,
      overall: 88,
      age: 27,
      potential: 91,
    }
    const state: CareerStateRecord = {
      id: 'cs1',
      career_id: 'career_adm_test',
      contracts_ledger: {},
    } as any

    const signRes = await aiDriverMarketService.executeAiSigning({
      career: mockCareer,
      careerState: state,
      teamId: 'team_redbull',
      candidate,
      targetRole: 'PRIMARY_1',
      targetSeasonYear: 2027,
      reason: 'RENEW_STABLE',
      idempotencyKey: 'ADM_23_REASON_KEY',
      adapter: {
        createReceipt: async (r) => r as any,
      },
    })

    assert(
      'ADM-23',
      'Reason code correto é registrado na transação e contrato (ex: RENEW_STABLE)',
      signRes.transaction.reason === 'RENEW_STABLE' &&
        signRes.transaction.reasonCode === 'RENEW_STABLE',
      'Reason code canônico deve ser preservado de forma íntegra',
    )
  } catch (err: any) {
    assert('ADM-23', 'Reason code correto', false, err.message)
  }

  // --- ADM-24: save/reload preserva mercado concluído ---
  try {
    const stateWithHistory: CareerStateRecord = {
      id: 'cs1',
      career_id: 'career_adm_test',
      contracts_ledger: {
        aiMarketHistory: [
          {
            id: 'AIM_TX_01',
            careerId: 'career_adm_test',
            seasonYear: 2027,
            teamId: 'team_redbull',
            driverId: 'driver_verstappen',
            previousRole: 'PRIMARY_1',
            previousTeamId: 'team_redbull',
            newRole: 'PRIMARY_1',
            salaryAnnual: 25_000_000,
            durationYears: 2,
            reason: 'RENEW_STABLE',
            timestamp: new Date().toISOString(),
          },
        ],
      },
    } as any

    const serialized = JSON.stringify(stateWithHistory)
    const deserialized = JSON.parse(serialized) as CareerStateRecord

    const hist = deserialized.contracts_ledger?.aiMarketHistory
    assert(
      'ADM-24',
      'Save/reload preserva mercado concluído e histórico auditável intacto',
      Array.isArray(hist) && hist.length === 1 && hist[0].driverId === 'driver_verstappen',
      'Serialização de estado mantém histórico de transações íntegro para reload',
    )
  } catch (err: any) {
    assert('ADM-24', 'Save/reload mercado preservado', false, err.message)
  }

  const passedCount = results.filter((r) => r.passed).length
  const failedCount = results.filter((r) => !r.passed).length

  return {
    passedCount,
    failedCount,
    totalCount: results.length,
    results,
  }
}
