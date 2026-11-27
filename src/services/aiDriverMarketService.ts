/**
 * src/services/aiDriverMarketService.ts
 * APEX GP MANAGER 2.0 — IA-MARKET-01
 * Mercado de Pilotos Controlado pela IA (Serviço Canônico)
 *
 * Responsabilidades:
 * 1. Identificar necessidades e vagas abertas (Primary 1 e Primary 2) por equipe IA.
 * 2. Avaliar renovações de pilotos atuais no rollover com base em OVR, idade, potencial,
 *    desempenho recente (OfficialResult), pedida salarial e solvência.
 * 3. Preencher vagas abertas priorizando a ordem canônica:
 *    a) Renovação do piloto atual
 *    b) Promoção de piloto de reserva próprio
 *    c) Promoção de piloto da Academy própria (com encerramento idempotente do custeio de Academy)
 *    d) Contratação de Rookies procedurais gerados
 *    e) Contratação de Free Agents ativos e elegíveis
 * 4. Respeitar tetos e modulação salarial por tier (TOP, MIDFIELD, SMALL, CRISIS, RECOVERY)
 *    e solvência estrita (aiSolvencyService / HEALTHY, WATCH, DISTRESSED, INSOLVENT, RECOVERY, FAILED).
 * 5. Bloquear estritamente aposentados (RETIRED) e em aposentadoria no novo ano (RETIRING).
 * 6. Locking determinístico para evitar que o mesmo piloto assine por duas equipes.
 * 7. Garantir que cada equipe termine o rollover com 2 titulares válidos (Driver 1 e Driver 2).
 * 8. Idempotência absoluta através de recibos canônicos e chaves determinísticas.
 * 9. Registrar histórico canônico das transações com reason codes oficiais.
 */

import { Driver, drivers, findCanonicalDriver } from '@/data/game'
import {
  CareerRecord,
  CareerStateRecord,
  CareerReceiptRecord,
  ContractsLedger,
  careerService,
} from '@/services/career'
import {
  DriverContractRecord,
  driverMarketService,
  ContractRole,
} from '@/services/driverMarketService'
import { driverLifecycleService } from '@/services/driverLifecycleService'
import {
  resolveTeamSalaryTier,
  getTeamSalaryTierConfig,
  TeamSalaryTierId,
} from '@/config/teamSalaryMarketConfig'
import { calculateDriverMarketExpectation } from '@/services/driverNegotiationEngine'
import { aiSolvencyService, AiTeamWallet, AiFinancialStatus } from '@/services/aiSolvencyService'
import { rookieGenerationService } from '@/services/rookieGenerationService'
import { SeasonRecord } from '@/services/teamManagement'
import pb from '@/lib/pocketbase/client'

export type AiMarketReasonCode =
  | 'PERFORMANCE'
  | 'SALARY_TOO_HIGH'
  | 'RETIRING'
  | 'FINANCIAL_PRESSURE'
  | 'BETTER_CANDIDATE'
  | 'PROMOTE_RESERVE'
  | 'PROMOTE_ACADEMY'
  | 'ROOKIE_VALUE'
  | 'RENEW_STABLE'
  // Compatibilidade com códigos legados
  | 'RENEWAL'
  | 'RETIREMENT_REPLACEMENT'
  | 'CONTRACT_EXPIRED'
  | 'RESERVE_PROMOTION'
  | 'ACADEMY_PROMOTION'
  | 'ROOKIE_SIGNING'
  | 'FREE_AGENT_SIGNING'

export type SeatEvaluationDecision = 'RENEW' | 'RELEASE' | 'VACANT' | 'SIGN_NEW_DRIVER'

export interface SeatEvaluationResult {
  teamId: string
  seat: 'PRIMARY_1' | 'PRIMARY_2'
  currentDriverId?: string
  decision: SeatEvaluationDecision
  reasonCode: AiMarketReasonCode
  reasonDetails: string
  expectedSalary: number
  recommendedDuration: number
  performanceScore: number
  teammateComparisonDiff?: number
}

export interface AiMarketTransactionRecord {
  id: string
  careerId: string
  seasonYear: number
  teamId: string
  driverId: string
  previousRole: ContractRole | 'ACADEMY' | 'FREE_AGENT' | 'NONE'
  previousTeamId: string | null
  newRole: ContractRole
  salaryAnnual: number
  durationYears: number
  reason: AiMarketReasonCode
  reasonCode?: AiMarketReasonCode
  seat?: 'PRIMARY_1' | 'PRIMARY_2'
  previousDriverId?: string | null
  timestamp: string
}

export interface CandidateEvaluationScore {
  driverId: string
  driver: Driver
  sourceType: 'RESERVE' | 'ACADEMY' | 'ROOKIE' | 'FREE_AGENT' | 'CURRENT' | 'FEEDER_GRADUATE'
  score: number
  expectedSalary: number
  isAffordable: boolean
  overall: number
  age: number
  potential: number
}
export interface ProcessAiMarketParams {
  career: CareerRecord
  targetSeasonYear: number
  careerState: CareerStateRecord
  season?: SeasonRecord
  existingContracts?: DriverContractRecord[]
  adapter?: {
    findReceiptByIdempotencyKey?: (key: string) => Promise<CareerReceiptRecord | null>
    createReceipt?: (receipt: {
      career_id: string
      user_id: string
      action_type: string
      idempotency_key: string
      payload: Record<string, unknown>
      status: 'EXECUTED' | 'REVERTED'
    }) => Promise<CareerReceiptRecord>
    updateCareerState?: (
      careerStateId: string,
      changes: Partial<CareerStateRecord>,
    ) => Promise<CareerStateRecord>
    getCareerState?: (careerId: string) => Promise<CareerStateRecord | null>
  }
}

export interface ProcessAiMarketResult {
  careerId: string
  targetSeasonYear: number
  alreadyProcessed: boolean
  transactions: AiMarketTransactionRecord[]
  updatedState: CareerStateRecord
  finalLineups: Record<string, { driver1Id: string; driver2Id: string }>
}

/**
 * Utilitário de cálculo de idade do piloto
 */
export function getDriverAge(driver: Driver, seasonYear: number): number {
  if (driver.dataNascimento) {
    const birthYear = parseInt(driver.dataNascimento.split('-')[0], 10)
    if (!isNaN(birthYear)) {
      return Math.max(17, seasonYear - birthYear)
    }
  }
  return 25
}

/**
 * Calcula a pontuação agregada de performance recente utilizando estritamente a fonte canônica
 * OfficialResult ou Drivers Standings da temporada encerrada (RESULT-AUTHORITY).
 */
export function calculateDriverRecentPerformanceScore(
  driverId: string,
  season?: SeasonRecord,
): number {
  if (!season?.drivers_standings || season.drivers_standings.length === 0) {
    return 50 // Base neutra caso não haja temporada anterior
  }

  const canon = findCanonicalDriver(driverId)
  const canonId = canon?.id || driverId
  const altId = canonId.startsWith('driver_')
    ? canonId.replace('driver_', 'pil_')
    : canonId.replace('pil_', 'driver_')

  const standing = season.drivers_standings.find(
    (ds) => ds.driverId === canonId || ds.driverId === altId || ds.driverId === driverId,
  )

  if (!standing) {
    return 35 // Piloto sem participação na temporada encerrada
  }

  // Pontos e pódios ponderados
  const points = standing.points || 0
  const wins = standing.wins || 0
  const podiums = standing.podiums || 0

  const pointsScore = Math.min(60, points * 0.25)
  const winsBonus = Math.min(25, wins * 5)
  const podiumsBonus = Math.min(15, podiums * 2.5)

  return Math.min(100, Math.round(pointsScore + winsBonus + podiumsBonus + 20))
}

/**
 * Calcula o score canônico de valor do piloto (driverValueScore)
 * ajustado pela necessidade, orçamento e perfil da equipe.
 */
export function calculateDriverValueScore(params: {
  driver: Driver
  teamTier: TeamSalaryTierId
  financialStatus: AiFinancialStatus
  expectedSalary: number
  seasonYear: number
  role: ContractRole
  recentPerformance: number
  sourceType: 'CURRENT' | 'RESERVE' | 'ACADEMY' | 'ROOKIE' | 'FREE_AGENT' | 'FEEDER_GRADUATE'
}): number {
  const {
    driver,
    teamTier,
    financialStatus,
    expectedSalary,
    seasonYear,
    recentPerformance,
    sourceType,
  } = params

  const age = getDriverAge(driver, seasonYear)
  const overall = driver.overall || 70
  const potential = driver.atributos?.potentialMax || overall

  // 1. Componentes Base
  // OVR normalizado de 0 a 100
  const ovrWeight = teamTier === 'TOP' ? 0.5 : teamTier === 'MIDFIELD' ? 0.4 : 0.25
  const perfWeight = teamTier === 'TOP' ? 0.3 : teamTier === 'MIDFIELD' ? 0.2 : 0.1
  const potWeight = teamTier === 'TOP' ? 0.05 : teamTier === 'MIDFIELD' ? 0.15 : 0.3
  const costWeight = teamTier === 'TOP' ? 0.15 : teamTier === 'MIDFIELD' ? 0.25 : 0.35

  // 2. Pontuação de Custo-Benefício (Value for Money)
  const tierCfg = getTeamSalaryTierConfig(teamTier)
  const cap = tierCfg.maxRecommendedSeatSalary || 10_000_000
  // Custo relativo em relação ao teto do tier (menor salário = maior pontuação)
  const costRatio = Math.min(2.0, expectedSalary / Math.max(1, cap))
  const costScore = Math.max(0, 100 - costRatio * 50)

  // 3. Fator de Juventude / Idade
  let ageScore = 70
  if (age >= 21 && age <= 28) ageScore = 95
  else if (age < 21) ageScore = 85
  else if (age <= 34) ageScore = 75
  else ageScore = Math.max(20, 75 - (age - 34) * 10)

  // Se a equipe está em crise, custo pesa muito mais
  let crisisPenalty = 0
  if (
    financialStatus === 'DISTRESSED' ||
    financialStatus === 'RECOVERY' ||
    financialStatus === 'FAILED' ||
    teamTier === 'CRISIS' ||
    teamTier === 'RECOVERY'
  ) {
    if (expectedSalary > tierCfg.maxRecommendedSeatSalary) {
      crisisPenalty = 80 // Penalidade severa para salários fora da solvência
    }
  }

  // Bônus de continuidade para manter estabilidade se for piloto atual ou prata da casa
  let loyaltyBonus = 0
  if (sourceType === 'CURRENT') loyaltyBonus = 8
  else if (sourceType === 'RESERVE') loyaltyBonus = 5
  else if (sourceType === 'ACADEMY') loyaltyBonus = 4

  const baseScore =
    overall * ovrWeight +
    recentPerformance * perfWeight +
    potential * potWeight +
    costScore * costWeight +
    ageScore * 0.1 +
    loyaltyBonus -
    crisisPenalty

  return Math.round(Math.max(0, baseScore) * 10) / 10
}

/**
 * Função canônica solicitada pelo ticket (AI-DRIVER-MARKET-01):
 * Pontua um candidato a piloto para uma equipe de forma simples, auditável e balanceada.
 */
export function scoreDriverCandidateForTeam(params: {
  driver: Driver
  teamTier: TeamSalaryTierId
  financialStatus: AiFinancialStatus
  expectedSalary: number
  seasonYear: number
  role: ContractRole
  recentPerformance?: number
  sourceType: 'CURRENT' | 'RESERVE' | 'ACADEMY' | 'ROOKIE' | 'FREE_AGENT' | 'FEEDER_GRADUATE'
  season?: SeasonRecord
}): number {
  const {
    driver,
    teamTier,
    financialStatus,
    expectedSalary,
    seasonYear,
    role,
    sourceType,
    season,
  } = params

  const recentPerf =
    params.recentPerformance ?? calculateDriverRecentPerformanceScore(driver.id, season)

  return calculateDriverValueScore({
    driver,
    teamTier,
    financialStatus,
    expectedSalary,
    seasonYear,
    role,
    recentPerformance: recentPerf,
    sourceType,
  })
}

/**
 * Duração de contrato adaptada ao momento de carreira do piloto
 */
export function calculateContractDurationYears(age: number, overall: number): number {
  if (age >= 35) return 1
  if (age >= 32) return 1
  if (age < 23) return 2
  if (overall >= 84) return 3
  return 2
}

export const aiDriverMarketService = {
  /**
   * Verifica se o piloto está estritamente bloqueado para novos contratos:
   * 1. Aposentado formalmente (RETIRED)
   * 2. Em vias de aposentadoria no rollover (RETIRING)
   */
  isDriverBlockedByLifecycle(
    careerState: CareerStateRecord | null,
    driverId: string,
    targetSeasonYear?: number,
  ): boolean {
    if (!careerState?.contracts_ledger?.driverLifecycles) return false
    const lifecycles = careerState.contracts_ledger.driverLifecycles
    const canon = findCanonicalDriver(driverId)
    const canonId = canon?.id || driverId
    const altId = canonId.startsWith('driver_')
      ? canonId.replace('driver_', 'pil_')
      : canonId.replace('pil_', 'driver_')

    const lc = lifecycles[canonId] || lifecycles[altId] || lifecycles[driverId]
    if (!lc) return false

    // Piloto RETIRED não pode renovar nem ser contratado
    if (lc.status === 'RETIRED') {
      return true
    }

    // Piloto RETIRING encerra carreira ao fim da temporada e NÃO recebe novo contrato para a próxima
    if (lc.status === 'RETIRING') {
      return true
    }

    if (lc.retiredAtSeason && targetSeasonYear && lc.retiredAtSeason <= targetSeasonYear) {
      return true
    }

    return false
  },

  /**
   * Avalia a situação completa de um assento (Seat 1 ou Seat 2) de uma equipe IA:
   * decide se deve MANTER/RENOVAR ou DISPENSAR/LIBERAR.
   * Integra:
   * - Status de aposentadoria (RETIRING / RETIRED)
   * - Performance recente homologada (RESULT-AUTHORITY)
   * - Comparação relativa com o companheiro de equipe (teammate comparison)
   * - Solvência e faixa salarial do tier
   */
  evaluateCurrentSeat(params: {
    teamId: string
    seat: 'PRIMARY_1' | 'PRIMARY_2'
    currentDriverId?: string
    teammateDriverId?: string
    career: CareerRecord
    careerState: CareerStateRecord
    targetSeasonYear: number
    season?: SeasonRecord
  }): SeatEvaluationResult {
    const {
      teamId,
      seat,
      currentDriverId,
      teammateDriverId,
      careerState,
      targetSeasonYear,
      season,
    } = params

    // Se o assento já não possui piloto
    if (!currentDriverId) {
      return {
        teamId,
        seat,
        decision: 'VACANT',
        reasonCode: 'BETTER_CANDIDATE',
        reasonDetails: 'Assento vago.',
        expectedSalary: 0,
        recommendedDuration: 1,
        performanceScore: 0,
      }
    }

    // 1. Piloto RETIRING ou RETIRED
    if (this.isDriverBlockedByLifecycle(careerState, currentDriverId, targetSeasonYear)) {
      return {
        teamId,
        seat,
        currentDriverId,
        decision: 'RELEASE',
        reasonCode: 'RETIRING',
        reasonDetails:
          'Piloto em processo de aposentadoria ou formalmente aposentado (RETIRING/RETIRED).',
        expectedSalary: 0,
        recommendedDuration: 0,
        performanceScore: 0,
      }
    }

    const driver = findCanonicalDriver(currentDriverId)
    if (!driver) {
      return {
        teamId,
        seat,
        currentDriverId,
        decision: 'RELEASE',
        reasonCode: 'PERFORMANCE',
        reasonDetails: 'Piloto não localizado no catálogo canônico.',
        expectedSalary: 0,
        recommendedDuration: 0,
        performanceScore: 0,
      }
    }

    const wallet = careerState.contracts_ledger?.aiWallets?.[teamId]
    const finStatus = wallet?.financialStatus || 'HEALTHY'
    const teamTier = resolveTeamSalaryTier({
      teamId,
      financialStatus: finStatus,
      underAdministration: wallet?.underAdministration,
    })
    const tierCfg = getTeamSalaryTierConfig(teamTier)

    const expectations = calculateDriverMarketExpectation(driver, seat, {
      teamTierId: teamTier,
      teamFinancialStatus: finStatus,
      teamUnderAdministration: wallet?.underAdministration,
    })

    const expectedSalary = expectations.expectedSalary
    const age = getDriverAge(driver, targetSeasonYear)
    const recentPerf = calculateDriverRecentPerformanceScore(driver.id, season)

    // Comparação relativa com o companheiro de equipe (se houver dados)
    let teammateScore = 50
    let diffWithTeammate = 0
    if (teammateDriverId) {
      teammateScore = calculateDriverRecentPerformanceScore(teammateDriverId, season)
      diffWithTeammate = recentPerf - teammateScore
    }

    // Duração recomendada por tier e solvência:
    // HEALTHY/TOP: 1-3 anos; MID: 1-2 anos; SMALL: 1-2 anos; DISTRESSED/RECOVERY: 1 ano
    let recommendedDuration = 1
    if (
      finStatus === 'DISTRESSED' ||
      finStatus === 'RECOVERY' ||
      finStatus === 'FAILED' ||
      teamTier === 'CRISIS' ||
      teamTier === 'RECOVERY'
    ) {
      recommendedDuration = 1
    } else if (teamTier === 'TOP' && finStatus === 'HEALTHY') {
      recommendedDuration = age >= 34 ? 1 : driver.overall >= 84 ? 3 : 2
    } else if (teamTier === 'MIDFIELD') {
      recommendedDuration = age >= 33 ? 1 : 2
    } else {
      recommendedDuration =
        age >= 32 ? 1 : Math.min(2, calculateContractDurationYears(age, driver.overall))
    }

    // 2. Pressão Financeira e Salário Muito Alto (Solvência e Cap)
    if (
      (finStatus === 'DISTRESSED' || finStatus === 'RECOVERY' || finStatus === 'FAILED') &&
      expectedSalary > tierCfg.maxRecommendedSeatSalary
    ) {
      return {
        teamId,
        seat,
        currentDriverId,
        decision: 'RELEASE',
        reasonCode: 'FINANCIAL_PRESSURE',
        reasonDetails: `Salário pedido (US$ ${expectedSalary.toLocaleString('pt-BR')}) excede o limite sustentável de solvência da equipe (${finStatus}).`,
        expectedSalary,
        recommendedDuration: 0,
        performanceScore: recentPerf,
        teammateComparisonDiff: diffWithTeammate,
      }
    }

    if (expectedSalary > tierCfg.maxRecommendedSeatSalary * 1.35) {
      return {
        teamId,
        seat,
        currentDriverId,
        decision: 'RELEASE',
        reasonCode: 'SALARY_TOO_HIGH',
        reasonDetails: `Salário de US$ ${expectedSalary.toLocaleString('pt-BR')} excede o teto recomendado de ${teamTier}.`,
        expectedSalary,
        recommendedDuration: 0,
        performanceScore: recentPerf,
        teammateComparisonDiff: diffWithTeammate,
      }
    }

    // 3. Critérios por Tier
    // TOP Tier: prioriza alta performance e dispensa pilotos com baixa pontuação ou muito inferiores ao teammate
    if (teamTier === 'TOP') {
      // Se for substancialmente inferior ao teammate (ex: 15+ pontos a menos em performance ou teammate campeão e este muito abaixo) e OVR não for de elite
      if (teammateDriverId && diffWithTeammate <= -15 && driver.overall < 84) {
        return {
          teamId,
          seat,
          currentDriverId,
          decision: 'RELEASE',
          reasonCode: 'PERFORMANCE',
          reasonDetails:
            'Desempenho substancialmente inferior ao companheiro de equipe em equipe de ponta.',
          expectedSalary,
          recommendedDuration: 0,
          performanceScore: recentPerf,
          teammateComparisonDiff: diffWithTeammate,
        }
      }

      // Se OVR for forte (>= 82) e performance consistente (ou sem dados de corrida)
      if (driver.overall >= 82) {
        return {
          teamId,
          seat,
          currentDriverId,
          decision: 'RENEW',
          reasonCode: 'RENEW_STABLE',
          reasonDetails: 'Equipe de ponta mantém piloto forte e de elite.',
          expectedSalary,
          recommendedDuration,
          performanceScore: recentPerf,
          teammateComparisonDiff: diffWithTeammate,
        }
      }

      // Se OVR for baixo para TOP (< 78) ou performance recente for fraca
      if (driver.overall < 78 || (recentPerf < 45 && driver.overall < 82)) {
        return {
          teamId,
          seat,
          currentDriverId,
          decision: 'RELEASE',
          reasonCode: 'BETTER_CANDIDATE',
          reasonDetails:
            'Equipe de ponta busca upgrade real no mercado para elevar o nível da vaga.',
          expectedSalary,
          recommendedDuration: 0,
          performanceScore: recentPerf,
          teammateComparisonDiff: diffWithTeammate,
        }
      }

      if (driver.overall >= 80 || recentPerf >= 55) {
        return {
          teamId,
          seat,
          currentDriverId,
          decision: 'RENEW',
          reasonCode: 'RENEW_STABLE',
          reasonDetails: 'Equipe de ponta mantém piloto forte e competitivo.',
          expectedSalary,
          recommendedDuration,
          performanceScore: recentPerf,
          teammateComparisonDiff: diffWithTeammate,
        }
      }
    }

    // MIDFIELD Tier: equilibra performance e custo
    if (teamTier === 'MIDFIELD') {
      if (teammateDriverId && diffWithTeammate <= -25 && driver.overall < 76) {
        return {
          teamId,
          seat,
          currentDriverId,
          decision: 'RELEASE',
          reasonCode: 'PERFORMANCE',
          reasonDetails:
            'Diferencial de rendimento muito expressivo em relação ao companheiro de equipe.',
          expectedSalary,
          recommendedDuration: 0,
          performanceScore: recentPerf,
          teammateComparisonDiff: diffWithTeammate,
        }
      }

      if (driver.overall >= 74 && expectedSalary <= tierCfg.maxRecommendedSeatSalary * 1.1) {
        return {
          teamId,
          seat,
          currentDriverId,
          decision: 'RENEW',
          reasonCode: 'RENEW_STABLE',
          reasonDetails:
            'Equipe do pelotão intermediário renova piloto competitivo dentro do orçamento.',
          expectedSalary,
          recommendedDuration,
          performanceScore: recentPerf,
          teammateComparisonDiff: diffWithTeammate,
        }
      }
    }

    // SMALL / CRISIS / RECOVERY Tier: prioriza custo-benefício, juventude e sustentabilidade
    if (teamTier === 'SMALL' || teamTier === 'CRISIS' || teamTier === 'RECOVERY') {
      if (expectedSalary > tierCfg.maxRecommendedSeatSalary) {
        return {
          teamId,
          seat,
          currentDriverId,
          decision: 'RELEASE',
          reasonCode: 'SALARY_TOO_HIGH',
          reasonDetails: 'Custo contratual fora do patamar financeiro da equipe.',
          expectedSalary,
          recommendedDuration: 0,
          performanceScore: recentPerf,
          teammateComparisonDiff: diffWithTeammate,
        }
      }

      if (driver.overall >= 68 || age <= 25) {
        return {
          teamId,
          seat,
          currentDriverId,
          decision: 'RENEW',
          reasonCode: 'RENEW_STABLE',
          reasonDetails: 'Custo-benefício e sustentabilidade orçamentária para equipe modesta.',
          expectedSalary,
          recommendedDuration: 1,
          performanceScore: recentPerf,
          teammateComparisonDiff: diffWithTeammate,
        }
      }
    }

    // Decisão padrão
    if (driver.overall >= 74) {
      return {
        teamId,
        seat,
        currentDriverId,
        decision: 'RENEW',
        reasonCode: 'RENEW_STABLE',
        reasonDetails: 'Piloto renovado por estabilidade desportiva.',
        expectedSalary,
        recommendedDuration,
        performanceScore: recentPerf,
        teammateComparisonDiff: diffWithTeammate,
      }
    }

    return {
      teamId,
      seat,
      currentDriverId,
      decision: 'RELEASE',
      reasonCode: 'BETTER_CANDIDATE',
      reasonDetails:
        'IA decidiu liberar o assento em busca de candidatos com melhor custo-benefício ou potencial.',
      expectedSalary,
      recommendedDuration: 0,
      performanceScore: recentPerf,
      teammateComparisonDiff: diffWithTeammate,
    }
  },

  /**
   * Avalia se uma equipe IA deve renovar o contrato com seu piloto atual cujo contrato está expirando.
   * Utiliza evaluateCurrentSeat internamente para total consistência e reutilização de regras.
   */
  evaluateDriverRenewal(params: {
    teamId: string
    driverId: string
    role: ContractRole
    career: CareerRecord
    careerState: CareerStateRecord
    targetSeasonYear: number
    season?: SeasonRecord
    teammateDriverId?: string
  }): {
    shouldRenew: boolean
    salaryAnnual: number
    durationYears: number
    reason: string
    reasonCode: AiMarketReasonCode
  } {
    const seatRole: 'PRIMARY_1' | 'PRIMARY_2' =
      params.role === 'PRIMARY_1' ? 'PRIMARY_1' : 'PRIMARY_2'

    const seatEval = this.evaluateCurrentSeat({
      teamId: params.teamId,
      seat: seatRole,
      currentDriverId: params.driverId,
      teammateDriverId: params.teammateDriverId,
      career: params.career,
      careerState: params.careerState,
      targetSeasonYear: params.targetSeasonYear,
      season: params.season,
    })

    return {
      shouldRenew: seatEval.decision === 'RENEW',
      salaryAnnual: seatEval.expectedSalary,
      durationYears: seatEval.recommendedDuration,
      reason: seatEval.reasonDetails,
      reasonCode: seatEval.reasonCode,
    }
  },

  /**
   * Monta o pool canônico de candidatos elegíveis para preenchimento de vaga
   * Ordem de prioridade canônica:
   * 1. Reserva próprio ativo
   * 2. Piloto da Academy própria
   * 3. Rookies procedurais disponíveis
   * 4. Free agents / pilotos sem contrato
   */
  async buildCandidatePool(params: {
    teamId: string
    targetRole: ContractRole
    career: CareerRecord
    careerState: CareerStateRecord
    targetSeasonYear: number
    contracts: DriverContractRecord[]
    lockedDriverIds: Set<string>
    season?: SeasonRecord
  }): Promise<CandidateEvaluationScore[]> {
    const {
      teamId,
      targetRole,
      career,
      careerState,
      targetSeasonYear,
      contracts,
      lockedDriverIds,
      season,
    } = params

    const wallet = careerState.contracts_ledger?.aiWallets?.[teamId]
    const finStatus = wallet?.financialStatus || 'HEALTHY'
    const teamTier = resolveTeamSalaryTier({
      teamId,
      financialStatus: finStatus,
      underAdministration: wallet?.underAdministration,
    })
    const tierCfg = getTeamSalaryTierConfig(teamTier)

    const candidates: CandidateEvaluationScore[] = []

    // Conjunto de pilotos já vinculados a contratos válidos para a nova temporada
    const committedDrivers = new Set<string>()
    for (const c of contracts) {
      if (
        (c.contract_status === 'ACTIVE' || c.contract_status === 'FUTURE') &&
        c.start_season <= targetSeasonYear &&
        c.end_season >= targetSeasonYear
      ) {
        const cCanon = findCanonicalDriver(c.driver_id)
        committedDrivers.add(c.driver_id)
        if (cCanon?.id) committedDrivers.add(cCanon.id)
      }
    }

    // 1. Reserva próprio da equipe
    const teamReserveContract = contracts.find(
      (c) =>
        c.team_id === teamId &&
        c.role === 'RESERVE' &&
        (c.contract_status === 'ACTIVE' || c.contract_status === 'FUTURE'),
    )
    if (teamReserveContract) {
      const resDriver = findCanonicalDriver(teamReserveContract.driver_id)
      if (
        resDriver &&
        !lockedDriverIds.has(resDriver.id) &&
        !this.isDriverBlockedByLifecycle(careerState, resDriver.id, targetSeasonYear)
      ) {
        const exp = calculateDriverMarketExpectation(resDriver, targetRole, {
          teamTierId: teamTier,
          teamFinancialStatus: finStatus,
          teamUnderAdministration: wallet?.underAdministration,
        })
        const score = calculateDriverValueScore({
          driver: resDriver,
          teamTier,
          financialStatus: finStatus,
          expectedSalary: exp.expectedSalary,
          seasonYear: targetSeasonYear,
          role: targetRole,
          recentPerformance: calculateDriverRecentPerformanceScore(resDriver.id, season),
          sourceType: 'RESERVE',
        })
        candidates.push({
          driverId: resDriver.id,
          driver: resDriver,
          sourceType: 'RESERVE',
          score,
          expectedSalary: exp.expectedSalary,
          isAffordable: exp.expectedSalary <= tierCfg.maxRecommendedSeatSalary * 1.25,
          overall: resDriver.overall,
          age: getDriverAge(resDriver, targetSeasonYear),
          potential: resDriver.atributos?.potentialMax || resDriver.overall,
        })
      }
    }

    // 2. Pilotos da Academy própria
    const academyList = careerState.contracts_ledger?.academyDrivers || []
    for (const ac of academyList as Array<{
      driverId?: string
      id?: string
      teamId?: string
      status?: string
    }>) {
      const acTeam = ac.teamId || teamId
      if (acTeam === teamId && (ac.status === 'ACTIVE' || ac.status === undefined)) {
        const acId = ac.driverId || ac.id
        if (acId) {
          const acDriver = findCanonicalDriver(acId)
          if (
            acDriver &&
            !lockedDriverIds.has(acDriver.id) &&
            !committedDrivers.has(acDriver.id) &&
            !this.isDriverBlockedByLifecycle(careerState, acDriver.id, targetSeasonYear)
          ) {
            const exp = calculateDriverMarketExpectation(acDriver, targetRole, {
              teamTierId: teamTier,
              teamFinancialStatus: finStatus,
              teamUnderAdministration: wallet?.underAdministration,
            })
            const score = calculateDriverValueScore({
              driver: acDriver,
              teamTier,
              financialStatus: finStatus,
              expectedSalary: exp.expectedSalary,
              seasonYear: targetSeasonYear,
              role: targetRole,
              recentPerformance: calculateDriverRecentPerformanceScore(acDriver.id, season),
              sourceType: 'ACADEMY',
            })
            candidates.push({
              driverId: acDriver.id,
              driver: acDriver,
              sourceType: 'ACADEMY',
              score,
              expectedSalary: exp.expectedSalary,
              isAffordable: exp.expectedSalary <= tierCfg.maxRecommendedSeatSalary * 1.25,
              overall: acDriver.overall,
              age: getDriverAge(acDriver, targetSeasonYear),
              potential: acDriver.atributos?.potentialMax || acDriver.overall,
            })
          }
        }
      }
    }

    // 2b. Graduados da Categoria de Base (F2 Feeder Graduates) — CATEGORIAS-BASE-01
    const feederState = careerState.contracts_ledger?.feederState
    const graduatedIds = feederState?.graduatedDriverIds || []
    for (const gradId of graduatedIds) {
      if (
        !lockedDriverIds.has(gradId) &&
        !committedDrivers.has(gradId) &&
        !this.isDriverBlockedByLifecycle(careerState, gradId, targetSeasonYear)
      ) {
        const gradDriver =
          findCanonicalDriver(gradId) ||
          (careerState.contracts_ledger?.generatedRookies?.find((r) => r.id === gradId) as
            | Driver
            | undefined)
        if (gradDriver) {
          const exp = calculateDriverMarketExpectation(gradDriver, targetRole, {
            teamTierId: teamTier,
            teamFinancialStatus: finStatus,
            teamUnderAdministration: wallet?.underAdministration,
          })
          const score = calculateDriverValueScore({
            driver: gradDriver,
            teamTier,
            financialStatus: finStatus,
            expectedSalary: exp.expectedSalary,
            seasonYear: targetSeasonYear,
            role: targetRole,
            recentPerformance: 55, // Graduado de F2 tem avaliação de performance competitiva comprovada
            sourceType: 'FEEDER_GRADUATE',
          })
          candidates.push({
            driverId: gradDriver.id,
            driver: gradDriver,
            sourceType: 'FEEDER_GRADUATE',
            score: score + 5, // Bônus competitivo por graduação formal em feeder series
            expectedSalary: exp.expectedSalary,
            isAffordable: exp.expectedSalary <= tierCfg.maxRecommendedSeatSalary * 1.15,
            overall: gradDriver.overall,
            age: getDriverAge(gradDriver, targetSeasonYear),
            potential:
              (gradDriver as any).potencial ||
              gradDriver.atributos?.potentialMax ||
              gradDriver.overall,
          })
        }
      }
    }

    // 3. Rookies procedurais disponíveis no estado da carreira ou no registro em memória (ROOKIE-GEN / rookieRegistry)
    let generatedRookies = careerState.contracts_ledger?.generatedRookies || []
    if (generatedRookies.length === 0) {
      try {
        const { getAllRegisteredProceduralDrivers } = await import('@/services/rookieRegistry')
        const genPool = getAllRegisteredProceduralDrivers()
        if (genPool && genPool.length > 0) {
          generatedRookies = genPool as any
        }
      } catch {
        /* fallback silencioso */
      }
    }
    for (const rookie of generatedRookies) {
      if (
        !lockedDriverIds.has(rookie.id) &&
        !committedDrivers.has(rookie.id) &&
        !this.isDriverBlockedByLifecycle(careerState, rookie.id, targetSeasonYear)
      ) {
        const exp = calculateDriverMarketExpectation(rookie as Driver, targetRole, {
          teamTierId: teamTier,
          teamFinancialStatus: finStatus,
          teamUnderAdministration: wallet?.underAdministration,
        })
        const score = calculateDriverValueScore({
          driver: rookie as Driver,
          teamTier,
          financialStatus: finStatus,
          expectedSalary: exp.expectedSalary,
          seasonYear: targetSeasonYear,
          role: targetRole,
          recentPerformance: 30, // Rookie sem histórico recente de corrida
          sourceType: 'ROOKIE',
        })
        candidates.push({
          driverId: rookie.id,
          driver: rookie as Driver,
          sourceType: 'ROOKIE',
          score,
          expectedSalary: exp.expectedSalary,
          isAffordable: exp.expectedSalary <= tierCfg.maxRecommendedSeatSalary,
          overall: rookie.overall,
          age: getDriverAge(rookie as Driver, targetSeasonYear),
          potential:
            (rookie as any).potencial || (rookie as any).atributos?.potentialMax || rookie.overall,
        })
      }
    }

    // 4. Free Agents do catálogo de 188 pilotos
    for (const d of drivers) {
      const canon = findCanonicalDriver(d.id)
      const canonId = canon?.id || d.id
      const altId = canonId.startsWith('driver_')
        ? canonId.replace('driver_', 'pil_')
        : canonId.replace('pil_', 'driver_')
      if (
        !lockedDriverIds.has(canonId) &&
        !lockedDriverIds.has(altId) &&
        !lockedDriverIds.has(d.id) &&
        !committedDrivers.has(canonId) &&
        !committedDrivers.has(altId) &&
        !committedDrivers.has(d.id) &&
        !this.isDriverBlockedByLifecycle(careerState, canonId, targetSeasonYear)
      ) {
        const exp = calculateDriverMarketExpectation(d, targetRole, {
          teamTierId: teamTier,
          teamFinancialStatus: finStatus,
          teamUnderAdministration: wallet?.underAdministration,
        })
        const score = calculateDriverValueScore({
          driver: d,
          teamTier,
          financialStatus: finStatus,
          expectedSalary: exp.expectedSalary,
          seasonYear: targetSeasonYear,
          role: targetRole,
          recentPerformance: calculateDriverRecentPerformanceScore(d.id, season),
          sourceType: 'FREE_AGENT',
        })
        candidates.push({
          driverId: canonId,
          driver: d,
          sourceType: 'FREE_AGENT',
          score,
          expectedSalary: exp.expectedSalary,
          isAffordable: exp.expectedSalary <= tierCfg.maxRecommendedSeatSalary,
          overall: d.overall,
          age: getDriverAge(d, targetSeasonYear),
          potential: d.atributos?.potentialMax || d.overall,
        })
      }
    }

    return candidates
  },

  /**
   * Executa a contratação/promoção de um piloto para equipe de IA com garantia de:
   * 1. Persistência de contrato
   * 2. Encerramento/transformação de vínculo de Academy se promovido (cessando cobrança)
   * 3. Sem duplicação de contrato em promoção de reserva
   * 4. Idempotência via recibo canônico
   * 5. Registro de histórico com reason code
   */
  async executeAiSigning(params: {
    career: CareerRecord
    careerState: CareerStateRecord
    teamId: string
    candidate: CandidateEvaluationScore
    targetRole: ContractRole
    targetSeasonYear: number
    reason: AiMarketReasonCode
    idempotencyKey: string
    adapter?: ProcessAiMarketParams['adapter']
  }): Promise<{
    contract: DriverContractRecord
    transaction: AiMarketTransactionRecord
    updatedState: CareerStateRecord
  }> {
    const {
      career,
      careerState,
      teamId,
      candidate,
      targetRole,
      targetSeasonYear,
      reason,
      idempotencyKey,
      adapter,
    } = params

    const driverId = candidate.driverId
    const salary = candidate.expectedSalary
    // Respeitar regras de duração do ticket (Regra 26):
    // HEALTHY/TOP: 1–3 anos conforme piloto. MID: 1–2 anos. SMALL: 1–2 anos. DISTRESSED/RECOVERY: preferir 1 ano.
    let duration = 1
    const finStatus =
      careerState.contracts_ledger?.aiWallets?.[teamId]?.financialStatus || 'HEALTHY'
    const teamTier = resolveTeamSalaryTier({ teamId, financialStatus: finStatus })
    if (
      finStatus === 'DISTRESSED' ||
      finStatus === 'RECOVERY' ||
      finStatus === 'FAILED' ||
      teamTier === 'CRISIS' ||
      teamTier === 'RECOVERY'
    ) {
      duration = 1
    } else if (teamTier === 'TOP' && finStatus === 'HEALTHY') {
      duration = candidate.age >= 34 ? 1 : candidate.overall >= 84 ? 3 : 2
    } else if (teamTier === 'MIDFIELD') {
      duration = candidate.age >= 33 ? 1 : 2
    } else {
      duration =
        candidate.age >= 32
          ? 1
          : Math.min(2, calculateContractDurationYears(candidate.age, candidate.overall))
    }
    const endSeason = targetSeasonYear + duration - 1

    let workingState = structuredClone(careerState)
    if (!workingState.contracts_ledger) {
      workingState.contracts_ledger = {} as ContractsLedger
    }

    // 1. Se for promoção da Academy: encerrar vínculo da Academy com PROMOTED
    // para parar a cobrança periódica de Academy imediatamente (ACB-10/AIM-18)
    if (candidate.sourceType === 'ACADEMY') {
      const academyList = (workingState.contracts_ledger.academyDrivers || []) as Array<{
        driverId?: string
        id?: string
        teamId?: string
        status?: string
        contractId?: string
        destination?: string
        promotedAt?: string
        promotionRole?: string
      }>
      const acIndex = academyList.findIndex(
        (ac) =>
          (ac.driverId === driverId || ac.id === driverId) && (ac.teamId === teamId || !ac.teamId),
      )
      if (acIndex >= 0) {
        const currentAc = academyList[acIndex]
        academyList[acIndex] = {
          ...currentAc,
          status: 'PROMOTED',
          destination: targetRole === 'PRIMARY_1' ? 'DRIVER_1' : 'DRIVER_2',
          promotedAt: new Date().toISOString(),
          promotionRole: targetRole,
        }
        workingState.contracts_ledger.academyDrivers = academyList as any

        // Sincronizar na coleção se estiver autenticado
        if (currentAc.contractId && pb.authStore.isValid) {
          try {
            await pb.collection('academy_contracts').update(currentAc.contractId, {
              status: 'PROMOTED',
              notes: `Promovido a titular pela IA na temporada ${targetSeasonYear}`,
            })
          } catch {
            /* ignore fallback */
          }
        }
      }
    }

    // 2. Se for promoção de piloto reserva: desativar vínculo anterior de reserva
    // para não duplicar contratos da equipe (RSVI-01..16/AIM-19)
    if (candidate.sourceType === 'RESERVE') {
      if (pb.authStore.isValid) {
        try {
          const existingContracts = await driverMarketService.listContracts(career.id)
          const reserveContract = existingContracts.find(
            (c) =>
              c.team_id === teamId &&
              c.driver_id === driverId &&
              c.role === 'RESERVE' &&
              c.contract_status === 'ACTIVE',
          )
          if (reserveContract) {
            await pb.collection('driver_contracts').update(reserveContract.id, {
              contract_status: 'TERMINATED',
              termination_reason: 'PROMOTED_TO_PRIMARY',
            })
          }
        } catch {
          /* fallback silencioso */
        }
      }
    }

    // 3. Criar novo contrato titular no driver_contracts
    let contract: DriverContractRecord
    if (pb.authStore.isValid) {
      try {
        contract = await driverMarketService.createContractRecordDirectly({
          career_id: career.id,
          user_id: pb.authStore.record?.id || career.user_id || 'system_ai',
          driver_id: driverId,
          team_id: teamId,
          role: targetRole,
          start_season: targetSeasonYear,
          end_season: endSeason,
          salary_annual: salary,
          signing_bonus: 0,
          buyout_clause: Math.round(salary * 0.5),
          contract_status: 'ACTIVE',
          source: 'AI_TRANSFER',
          signed_at: new Date().toISOString(),
        })
      } catch {
        contract = {
          id: `cnt_ai_${teamId}_${driverId}_${targetSeasonYear}`,
          career_id: career.id,
          user_id: career.user_id || 'system_ai',
          driver_id: driverId,
          team_id: teamId,
          role: targetRole,
          start_season: targetSeasonYear,
          end_season: endSeason,
          salary_annual: salary,
          signing_bonus: 0,
          buyout_clause: Math.round(salary * 0.5),
          contract_status: 'ACTIVE',
          source: 'AI_TRANSFER',
          signed_at: new Date().toISOString(),
          created: new Date().toISOString(),
          updated: new Date().toISOString(),
        } as DriverContractRecord
      }
    } else {
      contract = {
        id: `cnt_ai_${teamId}_${driverId}_${targetSeasonYear}`,
        career_id: career.id,
        user_id: career.user_id || 'system_ai',
        driver_id: driverId,
        team_id: teamId,
        role: targetRole,
        start_season: targetSeasonYear,
        end_season: endSeason,
        salary_annual: salary,
        signing_bonus: 0,
        buyout_clause: Math.round(salary * 0.5),
        contract_status: 'ACTIVE',
        source: 'AI_TRANSFER',
        signed_at: new Date().toISOString(),
        created: new Date().toISOString(),
        updated: new Date().toISOString(),
      } as DriverContractRecord
    }

    // 4. Gravar recibo de idempotência
    const receiptData = {
      career_id: career.id,
      user_id: pb.authStore.record?.id || career.user_id || 'system_ai',
      action_type: 'AI_DRIVER_SIGNING',
      idempotency_key: idempotencyKey,
      payload: {
        teamId,
        seat: targetRole === 'PRIMARY_1' ? 'PRIMARY_1' : 'PRIMARY_2',
        driverId,
        role: targetRole,
        salaryAnnual: salary,
        durationYears: duration,
        startSeason: targetSeasonYear,
        reason,
        reasonCode: reason,
        sourceType: candidate.sourceType,
        contractId: contract.id,
        timestamp: new Date().toISOString(),
      },
      status: 'EXECUTED' as const,
    }

    if (adapter?.createReceipt) {
      await adapter.createReceipt(receiptData)
    } else if (pb.authStore.isValid) {
      try {
        await pb.collection('career_receipts').create<CareerReceiptRecord>(receiptData)
      } catch {
        /* fallback silencioso */
      }
    }

    // 5. Histórico canônico de transação
    const transaction: AiMarketTransactionRecord = {
      id: `AIM_TX_${career.id}_${teamId}_${driverId}_${targetSeasonYear}`,
      careerId: career.id,
      seasonYear: targetSeasonYear,
      teamId,
      driverId,
      previousRole:
        candidate.sourceType === 'RESERVE'
          ? 'RESERVE'
          : candidate.sourceType === 'ACADEMY'
            ? 'ACADEMY'
            : candidate.sourceType === 'CURRENT'
              ? targetRole
              : 'FREE_AGENT',
      previousTeamId:
        candidate.sourceType === 'RESERVE' ||
        candidate.sourceType === 'ACADEMY' ||
        candidate.sourceType === 'CURRENT'
          ? teamId
          : null,
      newRole: targetRole,
      salaryAnnual: salary,
      durationYears: duration,
      reason,
      reasonCode: reason,
      seat: targetRole === 'PRIMARY_1' ? 'PRIMARY_1' : 'PRIMARY_2',
      timestamp: new Date().toISOString(),
    }

    if (!workingState.contracts_ledger.aiMarketHistory) {
      workingState.contracts_ledger.aiMarketHistory = []
    }
    workingState.contracts_ledger.aiMarketHistory.push(transaction)

    // Sincronizar salários no AI Solvency ledger para manter saúde financeira alinhada
    if (!workingState.contracts_ledger.aiWallets) {
      workingState.contracts_ledger.aiWallets = {}
    }
    const currentWallet = workingState.contracts_ledger.aiWallets[teamId] as any
    if (currentWallet) {
      currentWallet.currentPayroll = (currentWallet.currentPayroll || 0) + salary
    }

    return {
      contract,
      transaction,
      updatedState: workingState,
    }
  },

  /**
   * PONTO CENTRAL DE ENTRADA: Executa o Mercado de Pilotos da IA no fechamento de temporada.
   * Totalmente idempotente via chave canônica `AI_DRIVER_MARKET_{careerId}_{targetSeasonYear}`.
   */
  async processAiSeasonMarket(params: ProcessAiMarketParams): Promise<ProcessAiMarketResult> {
    const { career, targetSeasonYear, careerState, season, adapter } = params
    const idempotencyMasterKey = `AI_DRIVER_MARKET_${career.id}_Y${targetSeasonYear}`

    // 1. Verificação canônica de idempotência
    let existingMasterReceipt: CareerReceiptRecord | null = null
    if (adapter?.findReceiptByIdempotencyKey) {
      existingMasterReceipt = await adapter.findReceiptByIdempotencyKey(idempotencyMasterKey)
    } else {
      try {
        const recs = await pb.collection('career_receipts').getFullList<CareerReceiptRecord>({
          filter: `career_id = "${career.id}" && idempotency_key = "${idempotencyMasterKey}"`,
        })
        existingMasterReceipt = recs[0] || null
      } catch {
        existingMasterReceipt = null
      }
    }

    if (existingMasterReceipt && existingMasterReceipt.status === 'EXECUTED') {
      const payload = existingMasterReceipt.payload as any
      return {
        careerId: career.id,
        targetSeasonYear,
        alreadyProcessed: true,
        transactions: payload?.transactions || careerState.contracts_ledger?.aiMarketHistory || [],
        updatedState: careerState,
        finalLineups: payload?.finalLineups || {},
      }
    }

    let workingState = structuredClone(careerState)
    if (!workingState.contracts_ledger) {
      workingState.contracts_ledger = {} as ContractsLedger
    }
    if (!workingState.contracts_ledger.aiMarketHistory) {
      workingState.contracts_ledger.aiMarketHistory = []
    }

    const executedTransactions: AiMarketTransactionRecord[] = []
    const lockedDriverIds = new Set<string>()

    // Carregar contratos existentes
    let contracts: DriverContractRecord[] = params.existingContracts || []
    if (contracts.length === 0 && pb.authStore.isValid) {
      try {
        contracts = await driverMarketService.listContracts(career.id)
      } catch {
        contracts = []
      }
    }

    // Jogador: bloquear pilotos da equipe gerenciada para a IA não assinar (Regra 34)
    if (career.managed_team_id) {
      const pD1 = workingState.contracts_ledger.driver1?.driverId
      const pD2 = workingState.contracts_ledger.driver2?.driverId
      if (pD1) {
        lockedDriverIds.add(pD1)
        const c1 = findCanonicalDriver(pD1)
        if (c1?.id) lockedDriverIds.add(c1.id)
      }
      if (pD2) {
        lockedDriverIds.add(pD2)
        const c2 = findCanonicalDriver(pD2)
        if (c2?.id) lockedDriverIds.add(c2.id)
      }

      // Adicionar também quaisquer pilotos com contrato ativo na equipe do jogador
      for (const c of contracts) {
        if (
          c.team_id === career.managed_team_id &&
          (c.contract_status === 'ACTIVE' || c.contract_status === 'FUTURE')
        ) {
          lockedDriverIds.add(c.driver_id)
          const cCanon = findCanonicalDriver(c.driver_id)
          if (cCanon?.id) lockedDriverIds.add(cCanon.id)
        }
      }
    }

    // Lista de equipes IA participantes do grid congelado
    const frozenConfigs = career.teams_config_frozen || []
    const aiTeams = frozenConfigs.filter((tc) => tc.teamId !== career.managed_team_id)

    // Ordenação determinística de processamento por pontuação/posição anterior para evitar viés fixo
    const sortedAiTeams = [...aiTeams].sort((a, b) => {
      // Prioridade reversa: equipes com pior classificação ou menor orçamento escolhem em ordem estável
      const standingA = season?.constructors_standings?.find((cs) => cs.teamId === a.teamId)
      const standingB = season?.constructors_standings?.find((cs) => cs.teamId === b.teamId)
      const ptsA = standingA?.points ?? 0
      const ptsB = standingB?.points ?? 0
      // Ordenação decrescente de pontos (equipes de ponta escolhem primeiro)
      return ptsB - ptsA
    })

    const finalLineups: Record<string, { driver1Id: string; driver2Id: string }> = {}

    // FASE 1: Avaliar contratos existentes e renovações para cada equipe IA
    for (const team of sortedAiTeams) {
      const teamId = team.teamId

      // Contratos da equipe para a nova temporada
      const teamActiveContracts = contracts.filter(
        (c) =>
          c.team_id === teamId &&
          (c.contract_status === 'ACTIVE' || c.contract_status === 'FUTURE') &&
          c.start_season <= targetSeasonYear &&
          c.end_season >= targetSeasonYear,
      )

      let d1 = teamActiveContracts.find((c) => c.role === 'PRIMARY_1')
      let d2 = teamActiveContracts.find((c) => c.role === 'PRIMARY_2')

      // Se não tiver contrato ativo para a nova temporada, verificar se o contrato anterior expirou
      const expiringContracts = contracts.filter(
        (c) =>
          c.team_id === teamId &&
          c.contract_status === 'ACTIVE' &&
          c.end_season === targetSeasonYear - 1,
      )

      // Checagem de recibo prévio de assento para garantir idempotência estrita (item 32)
      const seat1ReceiptKey = `AI_DRIVER_MARKET_${targetSeasonYear}_${teamId}_PRIMARY_1`
      const seat2ReceiptKey = `AI_DRIVER_MARKET_${targetSeasonYear}_${teamId}_PRIMARY_2`

      let prevSeat1Receipt: CareerReceiptRecord | null = null
      let prevSeat2Receipt: CareerReceiptRecord | null = null
      if (adapter?.findReceiptByIdempotencyKey) {
        prevSeat1Receipt = await adapter.findReceiptByIdempotencyKey(seat1ReceiptKey)
        prevSeat2Receipt = await adapter.findReceiptByIdempotencyKey(seat2ReceiptKey)
      }

      // Avaliação para vaga 1
      if (prevSeat1Receipt && prevSeat1Receipt.status === 'EXECUTED') {
        const rPayload = prevSeat1Receipt.payload as any
        if (rPayload?.driverId) {
          lockedDriverIds.add(rPayload.driverId)
          if (!d1) {
            d1 = {
              id: rPayload.contractId || `cnt_${teamId}_d1`,
              driver_id: rPayload.driverId,
              team_id: teamId,
              role: 'PRIMARY_1',
              start_season: targetSeasonYear,
              end_season: targetSeasonYear + (rPayload.durationYears || 1) - 1,
              salary_annual: rPayload.salaryAnnual || 1_000_000,
              contract_status: 'ACTIVE',
            } as DriverContractRecord
          }
        }
      } else if (!d1) {
        const previousD1 = expiringContracts.find((c) => c.role === 'PRIMARY_1')
        const teammateId =
          expiringContracts.find((c) => c.role === 'PRIMARY_2')?.driver_id || d2?.driver_id
        if (
          previousD1 &&
          !this.isDriverBlockedByLifecycle(workingState, previousD1.driver_id, targetSeasonYear)
        ) {
          const evalRenewal = this.evaluateDriverRenewal({
            teamId,
            driverId: previousD1.driver_id,
            role: 'PRIMARY_1',
            career,
            careerState: workingState,
            targetSeasonYear,
            season,
            teammateDriverId: teammateId,
          })

          if (evalRenewal.shouldRenew && !lockedDriverIds.has(previousD1.driver_id)) {
            const candidate: CandidateEvaluationScore = {
              driverId: previousD1.driver_id,
              driver: findCanonicalDriver(previousD1.driver_id)!,
              sourceType: 'CURRENT',
              score: 100,
              expectedSalary: evalRenewal.salaryAnnual,
              isAffordable: true,
              overall: findCanonicalDriver(previousD1.driver_id)?.overall || 75,
              age: getDriverAge(findCanonicalDriver(previousD1.driver_id)!, targetSeasonYear),
              potential: findCanonicalDriver(previousD1.driver_id)?.atributos?.potentialMax || 75,
            }

            const signRes = await this.executeAiSigning({
              career,
              careerState: workingState,
              teamId,
              candidate,
              targetRole: 'PRIMARY_1',
              targetSeasonYear,
              reason: evalRenewal.reasonCode || 'RENEW_STABLE',
              idempotencyKey: seat1ReceiptKey,
              adapter,
            })
            d1 = signRes.contract
            executedTransactions.push(signRes.transaction)
            workingState = signRes.updatedState
            lockedDriverIds.add(previousD1.driver_id)
          }
        }
      } else {
        lockedDriverIds.add(d1.driver_id)
      }

      // Avaliação para vaga 2
      if (prevSeat2Receipt && prevSeat2Receipt.status === 'EXECUTED') {
        const rPayload = prevSeat2Receipt.payload as any
        if (rPayload?.driverId) {
          lockedDriverIds.add(rPayload.driverId)
          if (!d2) {
            d2 = {
              id: rPayload.contractId || `cnt_${teamId}_d2`,
              driver_id: rPayload.driverId,
              team_id: teamId,
              role: 'PRIMARY_2',
              start_season: targetSeasonYear,
              end_season: targetSeasonYear + (rPayload.durationYears || 1) - 1,
              salary_annual: rPayload.salaryAnnual || 1_000_000,
              contract_status: 'ACTIVE',
            } as DriverContractRecord
          }
        }
      } else if (!d2) {
        const previousD2 = expiringContracts.find((c) => c.role === 'PRIMARY_2')
        const teammateId =
          d1?.driver_id || expiringContracts.find((c) => c.role === 'PRIMARY_1')?.driver_id
        if (
          previousD2 &&
          !this.isDriverBlockedByLifecycle(workingState, previousD2.driver_id, targetSeasonYear)
        ) {
          const evalRenewal = this.evaluateDriverRenewal({
            teamId,
            driverId: previousD2.driver_id,
            role: 'PRIMARY_2',
            career,
            careerState: workingState,
            targetSeasonYear,
            season,
            teammateDriverId: teammateId,
          })

          if (evalRenewal.shouldRenew && !lockedDriverIds.has(previousD2.driver_id)) {
            const candidate: CandidateEvaluationScore = {
              driverId: previousD2.driver_id,
              driver: findCanonicalDriver(previousD2.driver_id)!,
              sourceType: 'CURRENT',
              score: 100,
              expectedSalary: evalRenewal.salaryAnnual,
              isAffordable: true,
              overall: findCanonicalDriver(previousD2.driver_id)?.overall || 75,
              age: getDriverAge(findCanonicalDriver(previousD2.driver_id)!, targetSeasonYear),
              potential: findCanonicalDriver(previousD2.driver_id)?.atributos?.potentialMax || 75,
            }

            const signRes = await this.executeAiSigning({
              career,
              careerState: workingState,
              teamId,
              candidate,
              targetRole: 'PRIMARY_2',
              targetSeasonYear,
              reason: evalRenewal.reasonCode || 'RENEW_STABLE',
              idempotencyKey: seat2ReceiptKey,
              adapter,
            })
            d2 = signRes.contract
            executedTransactions.push(signRes.transaction)
            workingState = signRes.updatedState
            lockedDriverIds.add(previousD2.driver_id)
          }
        }
      } else {
        lockedDriverIds.add(d2.driver_id)
      }
    }

    // FASE 2: Preenchimento de Vagas Abertas (Aposentadorias, Saídas e Vagas Herdadas)
    for (const team of sortedAiTeams) {
      const teamId = team.teamId

      const currentTeamContracts = contracts.filter(
        (c) =>
          c.team_id === teamId &&
          (c.contract_status === 'ACTIVE' || c.contract_status === 'FUTURE') &&
          c.start_season <= targetSeasonYear &&
          c.end_season >= targetSeasonYear,
      )

      // Verificar se os contratos atuais não pertencem a pilotos aposentados
      let validD1 = currentTeamContracts.find(
        (c) =>
          c.role === 'PRIMARY_1' &&
          !this.isDriverBlockedByLifecycle(workingState, c.driver_id, targetSeasonYear),
      )
      let validD2 = currentTeamContracts.find(
        (c) =>
          c.role === 'PRIMARY_2' &&
          !this.isDriverBlockedByLifecycle(workingState, c.driver_id, targetSeasonYear),
      )

      const seat1Key = `AI_DRIVER_MARKET_${targetSeasonYear}_${teamId}_PRIMARY_1`
      const seat2Key = `AI_DRIVER_MARKET_${targetSeasonYear}_${teamId}_PRIMARY_2`

      // Se a equipe não tem D1 válido: buscar substituto no mercado
      if (!validD1) {
        let prevReceiptD1: CareerReceiptRecord | null = null
        if (adapter?.findReceiptByIdempotencyKey) {
          prevReceiptD1 = await adapter.findReceiptByIdempotencyKey(seat1Key)
        }
        if (prevReceiptD1 && prevReceiptD1.status === 'EXECUTED') {
          const rP = prevReceiptD1.payload as any
          if (rP?.driverId) {
            lockedDriverIds.add(rP.driverId)
            validD1 = {
              id: rP.contractId || `cnt_${teamId}_d1`,
              driver_id: rP.driverId,
              team_id: teamId,
              role: 'PRIMARY_1',
              start_season: targetSeasonYear,
              end_season: targetSeasonYear + (rP.durationYears || 1) - 1,
              salary_annual: rP.salaryAnnual || 1_000_000,
              contract_status: 'ACTIVE',
            } as DriverContractRecord
          }
        } else {
          const pool = await this.buildCandidatePool({
            teamId,
            targetRole: 'PRIMARY_1',
            career,
            careerState: workingState,
            targetSeasonYear,
            contracts,
            lockedDriverIds,
            season,
          })

          // Ordenar candidatos por score decrescente
          pool.sort((a, b) => b.score - a.score)

          // Filtrar acessíveis primeiro
          let viable = pool.filter((c) => c.isAffordable)
          if (viable.length === 0) {
            // Fallback: se nenhum atende ao teto estrito, escolhe a opção mais barata
            viable = [...pool].sort((a, b) => a.expectedSalary - b.expectedSalary)
          }

          const chosen = viable[0]
          if (chosen) {
            let reasonCode: AiMarketReasonCode = 'BETTER_CANDIDATE'
            if (chosen.sourceType === 'RESERVE') reasonCode = 'PROMOTE_RESERVE'
            else if (chosen.sourceType === 'ACADEMY') reasonCode = 'PROMOTE_ACADEMY'
            else if (chosen.sourceType === 'ROOKIE') reasonCode = 'ROOKIE_VALUE'
            else if (chosen.sourceType === 'FEEDER_GRADUATE') reasonCode = 'BETTER_CANDIDATE'

            const signRes = await this.executeAiSigning({
              career,
              careerState: workingState,
              teamId,
              candidate: chosen,
              targetRole: 'PRIMARY_1',
              targetSeasonYear,
              reason: reasonCode,
              idempotencyKey: seat1Key,
              adapter,
            })
            validD1 = signRes.contract
            executedTransactions.push(signRes.transaction)
            workingState = signRes.updatedState
            lockedDriverIds.add(chosen.driverId)
          }
        }
      }

      // Se a equipe não tem D2 válido: buscar substituto no mercado
      if (!validD2) {
        let prevReceiptD2: CareerReceiptRecord | null = null
        if (adapter?.findReceiptByIdempotencyKey) {
          prevReceiptD2 = await adapter.findReceiptByIdempotencyKey(seat2Key)
        }
        if (prevReceiptD2 && prevReceiptD2.status === 'EXECUTED') {
          const rP = prevReceiptD2.payload as any
          if (rP?.driverId) {
            lockedDriverIds.add(rP.driverId)
            validD2 = {
              id: rP.contractId || `cnt_${teamId}_d2`,
              driver_id: rP.driverId,
              team_id: teamId,
              role: 'PRIMARY_2',
              start_season: targetSeasonYear,
              end_season: targetSeasonYear + (rP.durationYears || 1) - 1,
              salary_annual: rP.salaryAnnual || 1_000_000,
              contract_status: 'ACTIVE',
            } as DriverContractRecord
          }
        } else {
          const pool = await this.buildCandidatePool({
            teamId,
            targetRole: 'PRIMARY_2',
            career,
            careerState: workingState,
            targetSeasonYear,
            contracts,
            lockedDriverIds,
            season,
          })

          // Ordenar candidatos por score decrescente
          pool.sort((a, b) => b.score - a.score)

          let viable = pool.filter((c) => c.isAffordable)
          if (viable.length === 0) {
            viable = [...pool].sort((a, b) => a.expectedSalary - b.expectedSalary)
          }

          const chosen = viable[0]
          if (chosen) {
            let reasonCode: AiMarketReasonCode = 'BETTER_CANDIDATE'
            if (chosen.sourceType === 'RESERVE') reasonCode = 'PROMOTE_RESERVE'
            else if (chosen.sourceType === 'ACADEMY') reasonCode = 'PROMOTE_ACADEMY'
            else if (chosen.sourceType === 'ROOKIE') reasonCode = 'ROOKIE_VALUE'

            const signRes = await this.executeAiSigning({
              career,
              careerState: workingState,
              teamId,
              candidate: chosen,
              targetRole: 'PRIMARY_2',
              targetSeasonYear,
              reason: reasonCode,
              idempotencyKey: seat2Key,
              adapter,
            })
            validD2 = signRes.contract
            executedTransactions.push(signRes.transaction)
            workingState = signRes.updatedState
            lockedDriverIds.add(chosen.driverId)
          }
        }
      } // Fallback regulamentar: nunca deixar assento vazio silenciosamente
      if (!validD1 || !validD2) {
        // Encontrar qualquer piloto livre no catálogo não aposentado e não travado
        const remainingDrivers = drivers.filter(
          (d) =>
            !lockedDriverIds.has(d.id) &&
            !this.isDriverBlockedByLifecycle(workingState, d.id, targetSeasonYear),
        )
        remainingDrivers.sort((a, b) => a.overall - b.overall)

        if (!validD1 && remainingDrivers.length > 0) {
          const emergencyD1 = remainingDrivers.shift()!
          const candidate: CandidateEvaluationScore = {
            driverId: emergencyD1.id,
            driver: emergencyD1,
            sourceType: 'FREE_AGENT',
            score: 50,
            expectedSalary: 1_000_000,
            isAffordable: true,
            overall: emergencyD1.overall,
            age: 22,
            potential: emergencyD1.overall,
          }
          const signRes = await this.executeAiSigning({
            career,
            careerState: workingState,
            teamId,
            candidate,
            targetRole: 'PRIMARY_1',
            targetSeasonYear,
            reason: 'BETTER_CANDIDATE',
            idempotencyKey: `EMERGENCY_D1_${career.id}_${teamId}_${emergencyD1.id}_${targetSeasonYear}`,
            adapter,
          })
          validD1 = signRes.contract
          executedTransactions.push(signRes.transaction)
          workingState = signRes.updatedState
          lockedDriverIds.add(emergencyD1.id)
        }

        if (!validD2 && remainingDrivers.length > 0) {
          const emergencyD2 = remainingDrivers.shift()!
          const candidate: CandidateEvaluationScore = {
            driverId: emergencyD2.id,
            driver: emergencyD2,
            sourceType: 'FREE_AGENT',
            score: 50,
            expectedSalary: 1_000_000,
            isAffordable: true,
            overall: emergencyD2.overall,
            age: 22,
            potential: emergencyD2.overall,
          }
          const signRes = await this.executeAiSigning({
            career,
            careerState: workingState,
            teamId,
            candidate,
            targetRole: 'PRIMARY_2',
            targetSeasonYear,
            reason: 'BETTER_CANDIDATE',
            idempotencyKey: `EMERGENCY_D2_${career.id}_${teamId}_${emergencyD2.id}_${targetSeasonYear}`,
            adapter,
          })
          validD2 = signRes.contract
          executedTransactions.push(signRes.transaction)
          workingState = signRes.updatedState
          lockedDriverIds.add(emergencyD2.id)
        }
      }

      finalLineups[teamId] = {
        driver1Id: validD1?.driver_id || team.driver1Id,
        driver2Id: validD2?.driver_id || team.driver2Id,
      }
    }

    // Gravar recibo canônico mestre de mercado de pilotos da IA
    const masterReceiptPayload = {
      careerId: career.id,
      targetSeasonYear,
      transactions: executedTransactions,
      finalLineups,
      processedAt: new Date().toISOString(),
    }

    if (adapter?.createReceipt) {
      await adapter.createReceipt({
        career_id: career.id,
        user_id: pb.authStore.record?.id || career.user_id || 'system_ai',
        action_type: 'AI_SEASON_MARKET_COMPLETED',
        idempotency_key: idempotencyMasterKey,
        payload: masterReceiptPayload,
        status: 'EXECUTED',
      })
    } else {
      try {
        await pb.collection('career_receipts').create<CareerReceiptRecord>({
          career_id: career.id,
          user_id: pb.authStore.record?.id || career.user_id || 'system_ai',
          action_type: 'AI_SEASON_MARKET_COMPLETED',
          idempotency_key: idempotencyMasterKey,
          payload: masterReceiptPayload,
          status: 'EXECUTED',
        })
      } catch {
        /* fallback silencioso */
      }
    }

    // Persistir estado final de career_state se houver ID
    if (adapter?.updateCareerState && workingState.id) {
      await adapter.updateCareerState(workingState.id, {
        contracts_ledger: workingState.contracts_ledger,
      })
    } else if (workingState.id && pb.authStore.isValid) {
      try {
        await careerService.updateCareerState(career.id, {
          contracts_ledger: workingState.contracts_ledger,
        })
      } catch {
        /* fallback */
      }
    }

    return {
      careerId: career.id,
      targetSeasonYear,
      alreadyProcessed: false,
      transactions: executedTransactions,
      updatedState: workingState,
      finalLineups,
    }
  },
}
