/**
 * sponsorRevenueService.ts — APEX GP Manager 2.0 (FIN-SPONSOR-01)
 *
 * Serviço canônico de patrocínios e outras receitas rastreáveis.
 *
 * Diretrizes:
 * - Toda receita gera um evento financeiro rastreável no ledger existente (career_receipts),
 *   nunca saldo direto ou "mágico" fora dele.
 * - Idempotência estrita: reprocessar resultado/corrida/fechamento/página/reload NÃO paga de novo.
 *   Chaves canônicas:
 *     - Fixo: "SPONSOR_PAYMENT_{careerId}_{contractId}_{periodOrEvent}"
 *     - Bônus: "SPONSOR_BONUS_{careerId}_{contractId}_{eventId}_{bonusType}"
 *     - Outras receitas: "OTHER_REVENUE_{careerId}_{teamId}_{referenceId}"
 * - Categorias canônicas de outras receitas:
 *   MERCHANDISING, HOSPITALITY, LICENSING, COMMERCIAL_EVENTS, OWNER_INVESTMENT,
 *   TECHNICAL_REVENUE, OTHER_INCOME.
 * - Frequência de pagamento: 'PER_RACE' | 'MONTHLY' | 'PER_SEASON'.
 * - Momento de pagamento:
 *   - PER_RACE e Bônus esportivos: após resultado oficial/finalizado do GP.
 *   - MONTHLY: no fechamento mensal / período mensal.
 *   - PER_SEASON: no gatilho de temporada.
 * - Contrato ativo na vigência: equipe A não credita equipe B, contratos expirados ou futuros não pagam.
 */

import type { CareerRecord, CareerStateRecord, ContractsLedger } from '@/services/career'
import { careerService } from '@/services/career'
import pb from '@/lib/pocketbase/client'
import {
  SPONSORSHIP_ECONOMY_CONFIG,
  resolveSponsorshipTier,
  getSponsorshipTierConfig,
  type SponsorshipTierId,
} from '@/config/sponsorshipEconomyConfig'

export {
  SPONSORSHIP_ECONOMY_CONFIG,
  resolveSponsorshipTier,
  getSponsorshipTierConfig,
  type SponsorshipTierId,
}

export type SponsorContractType = 'MAIN' | 'SECONDARY'
export type PaymentFrequency = 'PER_RACE' | 'MONTHLY' | 'PER_SEASON'
export type SponsorContractStatus = 'ACTIVE' | 'EXPIRED' | 'PENDING' | 'TERMINATED'

export type PerformanceBonusType =
  | 'POINTS'
  | 'Q3'
  | 'TOP_10'
  | 'PODIUM'
  | 'VICTORY'
  | 'POLE_POSITION'
  | 'CHAMPIONSHIP_MIN_POS'

export interface PerformanceBonusObjective {
  type: PerformanceBonusType
  description: string
  rewardUsd: number
  targetValue?: number // ex: targetValue=5 para CHAMPIONSHIP_MIN_POS <= 5
}

export interface SponsorContract {
  id: string
  sponsorName: string
  type: SponsorContractType
  team_id: string
  career_id: string
  season_year: number
  startRound?: number
  endRound?: number
  startMonth?: number
  endMonth?: number
  status: SponsorContractStatus
  fixedPaymentUsd: number
  paymentFrequency: PaymentFrequency
  objectives?: string[]
  bonuses?: PerformanceBonusObjective[]
  /**
   * SPONSOR-SLOTS-01 (28/12/2026) — LUGAR DO PATROCÍNIO.
   *
   * Cada contrato ocupa UM lugar: `title` para o principal, ou um dos 24 ids de
   * `sponsorSlotsConfig`. Ausente em contratos antigos (criados antes dos slots),
   * que continuam válidos e são tratados como já alocados sem lugar definido.
   */
  slot?: string
  /** Valor anual contratado — o pagamento por período é derivado dele. */
  annualValueUsd?: number
}

export type OtherRevenueCategory =
  | 'MERCHANDISING'
  | 'HOSPITALITY'
  | 'LICENSING'
  | 'COMMERCIAL_EVENTS'
  | 'OWNER_INVESTMENT'
  | 'TECHNICAL_REVENUE'
  | 'OTHER_INCOME'
  | 'PRIZE_MONEY'

export interface OtherRevenueEntry {
  id?: string
  source: string
  description: string
  amountUsd: number
  date: string
  careerId: string
  seasonYear: number
  teamId: string
  category: OtherRevenueCategory
  isRecurring: boolean
  referenceId: string // idempotency reference
}

export interface RaceOutcomeForBonus {
  eventId: string
  round: number
  teamId: string
  driverResults: Array<{
    driverId: string
    teamId?: string
    position: number
    status: string
    points: number
  }>
  qualifyingResults?: Array<{
    driverId: string
    teamId?: string
    position: number
  }>
  poleDriverId?: string
  seasonFinalPosition?: number
}

export interface FinancialAdapter {
  executeFinancialOperation: (params: {
    careerId: string
    idempotencyKey: string
    actionType: string
    cost?: number
    income?: number
    countsAgainstCostCap?: boolean
    description?: string
    metadata?: Record<string, unknown>
  }) => Promise<{
    state: CareerStateRecord
    receipt: any
    idempotentReplayed: boolean
  }>
  findReceiptByIdempotencyKey?: (key: string) => Promise<any | null>
  getCareerState?: (careerId: string) => Promise<CareerStateRecord | null>
  updateCareerState?: (careerId: string, changes: Partial<CareerStateRecord>) => Promise<any>
}

/**
 * Cria o adapter padrão utilizando careerService e PocketBase
 */
export function getDefaultFinancialAdapter(): FinancialAdapter {
  return {
    executeFinancialOperation: (params) => careerService.executeFinancialOperation(params),
    findReceiptByIdempotencyKey: async (key: string) => {
      try {
        const userId = pb.authStore.record?.id
        const userFilter = userId ? ` && user_id = "${userId}"` : ''
        return await pb
          .collection('career_receipts')
          .getFirstListItem(`idempotency_key = "${key}"${userFilter}`)
      } catch {
        return null
      }
    },
    getCareerState: (careerId) => careerService.getCareerState(careerId),
    updateCareerState: (careerId, changes) => careerService.updateCareerState(careerId, changes),
  }
}

/**
 * Utilitário para obter ou inicializar os contratos de patrocínio no contracts_ledger
 */
export function getTeamSponsorContracts(
  careerState: CareerStateRecord,
  teamId: string,
): SponsorContract[] {
  const ledger = careerState.contracts_ledger as
    | (ContractsLedger & { sponsorContracts?: SponsorContract[] })
    | undefined
  const all = ledger?.sponsorContracts || []
  return all.filter((c) => c.team_id === teamId)
}

/**
 * Inicializa contratos padrão caso ainda não existam no contracts_ledger da equipe gerenciada
 */
export function buildDefaultTeamSponsors(params: {
  careerId: string
  teamId: string
  seasonYear: number
  annualBudgetExpected?: number
  tierId?: SponsorshipTierId
  teamPosition?: number
  roundsCount?: number
}): SponsorContract[] {
  const {
    careerId,
    teamId,
    seasonYear,
    annualBudgetExpected,
    tierId: explicitTier,
    teamPosition,
    roundsCount = 24,
  } = params

  // Resolução canônica de tier centralizada (REC-03)
  const tier =
    explicitTier ||
    resolveSponsorshipTier({
      teamId,
      position: teamPosition,
      annualBudget: annualBudgetExpected,
    })

  const tierConfig = getSponsorshipTierConfig(tier)
  const bonusCfg = SPONSORSHIP_ECONOMY_CONFIG.bonuses

  // Valores anuais canônicos do tier
  const mainAnnual = tierConfig.mainSponsorAnnualRange.baseline
  const sec1Annual = tierConfig.secondary1AnnualRange.baseline
  const sec2Annual = tierConfig.secondary2AnnualRange.baseline

  // 1 contrato principal (pagamento por corrida e bônus esportivos)
  // 2 contratos secundários (um por corrida, outro mensal)
  const mainContract: SponsorContract = {
    id: `SPON_MAIN_${careerId}_${teamId}_${seasonYear}`,
    sponsorName: 'Apex Telecom Global',
    type: 'MAIN',
    team_id: teamId,
    career_id: careerId,
    season_year: seasonYear,
    startRound: 1,
    endRound: roundsCount,
    startMonth: 1,
    endMonth: 12,
    status: 'ACTIVE',
    fixedPaymentUsd: Math.round(mainAnnual / roundsCount),
    paymentFrequency: 'PER_RACE',
    objectives: ['Pontuar regularmente', 'Atingir Q3', 'Lutar por Pódios'],
    bonuses: [
      { type: 'POINTS', description: 'Marcar pontos no GP', rewardUsd: bonusCfg.pointsRewardUsd },
      { type: 'Q3', description: 'Chegar ao Q3 na classificação', rewardUsd: bonusCfg.q3RewardUsd },
      {
        type: 'TOP_10',
        description: 'Terminar corrida no Top 10',
        rewardUsd: bonusCfg.top10RewardUsd,
      },
      {
        type: 'PODIUM',
        description: 'Pódio no GP (P1, P2 ou P3)',
        rewardUsd: bonusCfg.podiumRewardUsd,
      },
      { type: 'VICTORY', description: 'Vitória no GP', rewardUsd: bonusCfg.victoryRewardUsd },
      { type: 'POLE_POSITION', description: 'Pole Position', rewardUsd: bonusCfg.poleRewardUsd },
    ],
  }

  const secondaryContract1: SponsorContract = {
    id: `SPON_SEC1_${careerId}_${teamId}_${seasonYear}`,
    sponsorName: 'Chronos Swiss Watches',
    type: 'SECONDARY',
    team_id: teamId,
    career_id: careerId,
    season_year: seasonYear,
    startRound: 1,
    endRound: roundsCount,
    status: 'ACTIVE',
    fixedPaymentUsd: Math.round(sec1Annual / roundsCount),
    paymentFrequency: 'PER_RACE',
    objectives: ['Visibilidade em corrida'],
    bonuses: [
      {
        type: 'TOP_10',
        description: 'Top 10 no GP',
        rewardUsd: Math.round(bonusCfg.top10RewardUsd * 0.67),
      },
    ],
  }

  const secondaryContract2: SponsorContract = {
    id: `SPON_SEC2_${careerId}_${teamId}_${seasonYear}`,
    sponsorName: 'Quantum Cloud Technologies',
    type: 'SECONDARY',
    team_id: teamId,
    career_id: careerId,
    season_year: seasonYear,
    startMonth: 1,
    endMonth: 12,
    status: 'ACTIVE',
    fixedPaymentUsd: Math.round(sec2Annual / 12),
    paymentFrequency: 'MONTHLY',
    objectives: ['Parceria tecnológica e dados'],
    bonuses: [],
  }

  return [mainContract, secondaryContract1, secondaryContract2]
}

/**
 * Renova ou gera novos contratos de patrocínio para a próxima temporada (REC-03).
 * Preserva integralmente contratos históricos ou de temporadas anteriores, aplicando
 * a nova escala econômica centralizada SPONSORSHIP_ECONOMY_CONFIG aos contratos do novo ano.
 * Idempotente por temporada e equipe.
 */
export function renewTeamSponsorsForSeason(params: {
  careerId: string
  teamId: string
  targetSeasonYear: number
  previousContracts?: SponsorContract[]
  teamPosition?: number
  tierId?: SponsorshipTierId
  annualBudgetExpected?: number
  roundsCount?: number
}): SponsorContract[] {
  const {
    careerId,
    teamId,
    targetSeasonYear,
    previousContracts = [],
    teamPosition,
    tierId,
    annualBudgetExpected,
    roundsCount = 24,
  } = params

  // Se já existem contratos gerados para a temporada alvo, preserva-os (idempotência)
  const existingForSeason = previousContracts.filter(
    (c) => c.team_id === teamId && c.season_year === targetSeasonYear,
  )
  if (existingForSeason.length > 0) {
    return existingForSeason
  }

  // Gera novos contratos da temporada na nova escala regulamentar
  return buildDefaultTeamSponsors({
    careerId,
    teamId,
    seasonYear: targetSeasonYear,
    teamPosition,
    tierId,
    annualBudgetExpected,
    roundsCount,
  })
}

/**
 * Tabela canônica de premiação FIA por posição no Campeonato de Construtores (REC-01).
 * P1: US$ 140M, P2: 120M, P3: 100M, P4: 90M, P5: 80M, P6: 70M, P7: 60M, P8: 50M, P9: 40M, P10: 30M.
 * Para posições além da P10 (> 10): US$ 25M fixo.
 */
export const FIA_PRIZE_MONEY_TABLE: Record<number, number> = {
  1: 140_000_000,
  2: 120_000_000,
  3: 100_000_000,
  4: 90_000_000,
  5: 80_000_000,
  6: 70_000_000,
  7: 60_000_000,
  8: 50_000_000,
  9: 40_000_000,
  10: 30_000_000,
}

export const FIA_PRIZE_MONEY_DEFAULT_BEYOND_P10 = 25_000_000

/**
 * Retorna o valor canônico da premiação FIA em USD para uma dada posição de construtores.
 */
export function getFiaPrizeMoneyForPosition(position: number): number {
  if (position <= 0) return 0
  return FIA_PRIZE_MONEY_TABLE[position] ?? FIA_PRIZE_MONEY_DEFAULT_BEYOND_P10
}

export interface FiaPrizeMoneyResult {
  careerId: string
  teamId: string
  seasonYear: number
  position: number
  prizeAmountUsd: number
  idempotencyKey: string
  idempotentReplayed: boolean
  receipt: any
}

/**
 * Processa e liquida o prêmio da FIA para a equipe gerenciada com base na posição final de construtores.
 * Idempotente: recibo único "FIA_PRIZE_SEASON_{seasonYear}_{teamId}".
 * Categoria: "PRIZE_MONEY" / actionType: "FIA_PRIZE_MONEY_PAYMENT".
 */
export async function processFiaPrizeMoney(params: {
  career: CareerRecord
  teamId: string
  seasonYear: number
  position: number
  adapter?: FinancialAdapter
}): Promise<FiaPrizeMoneyResult> {
  const { career, teamId, seasonYear, position } = params
  const adapter = params.adapter || getDefaultFinancialAdapter()

  const prizeAmountUsd = getFiaPrizeMoneyForPosition(position)
  const idempotencyKey = `FIA_PRIZE_SEASON_${seasonYear}_${career.id}_${teamId}`
  const actionType = 'FIA_PRIZE_MONEY_PAYMENT'
  const description = `Premiação Oficial FIA — P${position} Campeonato de Construtores ${seasonYear} (+US$ ${prizeAmountUsd.toLocaleString('pt-BR')})`

  const res = await adapter.executeFinancialOperation({
    careerId: career.id,
    idempotencyKey,
    actionType,
    cost: 0,
    income: prizeAmountUsd,
    countsAgainstCostCap: false,
    description,
    metadata: {
      teamId,
      seasonYear,
      position,
      prizeAmountUsd,
      category: 'PRIZE_MONEY',
      source: 'FIA_CONSTRUCTORS_CHAMPIONSHIP',
    },
  })

  // Registra no histórico de otherRevenues se não foi replay
  if (!res.idempotentReplayed && adapter.getCareerState && adapter.updateCareerState) {
    try {
      const currentState = await adapter.getCareerState(career.id)
      if (currentState) {
        const ledger = (currentState.contracts_ledger || {}) as ContractsLedger & {
          otherRevenues?: OtherRevenueEntry[]
        }
        const existingList = ledger.otherRevenues || []
        const alreadyInList = existingList.some((r) => r.referenceId === idempotencyKey)
        if (!alreadyInList) {
          const entry: OtherRevenueEntry = {
            id: idempotencyKey,
            source: 'FIA',
            description,
            amountUsd: prizeAmountUsd,
            date: new Date().toISOString(),
            careerId: career.id,
            seasonYear,
            teamId,
            category: 'PRIZE_MONEY',
            isRecurring: false,
            referenceId: idempotencyKey,
          }
          const updatedLedger = {
            ...ledger,
            otherRevenues: [...existingList, entry],
          }
          await adapter.updateCareerState(currentState.id || career.id, {
            contracts_ledger: updatedLedger,
          })
        }
      }
    } catch (e) {
      console.warn('Aviso ao persistir premiação FIA no contracts_ledger:', e)
    }
  }

  return {
    careerId: career.id,
    teamId,
    seasonYear,
    position,
    prizeAmountUsd,
    idempotencyKey,
    idempotentReplayed: res.idempotentReplayed,
    receipt: res.receipt,
  }
}

/**
 * Garante que os contratos de patrocínio existam no contracts_ledger
 */
export function ensureSponsorContractsInLedger(
  careerState: CareerStateRecord,
  teamId: string,
  seasonYear: number,
): { updatedState: CareerStateRecord; contracts: SponsorContract[] } {
  const currentLedger = (careerState.contracts_ledger || {}) as ContractsLedger & {
    sponsorContracts?: SponsorContract[]
    otherRevenues?: OtherRevenueEntry[]
  }

  if (currentLedger.sponsorContracts && currentLedger.sponsorContracts.length > 0) {
    const teamContracts = currentLedger.sponsorContracts.filter((c) => c.team_id === teamId)
    if (teamContracts.length > 0) {
      return { updatedState: careerState, contracts: teamContracts }
    }
  }

  const defaults = buildDefaultTeamSponsors({
    careerId: careerState.career_id,
    teamId,
    seasonYear,
    annualBudgetExpected: careerState.sponsor_income_annual || 75_000_000,
  })

  const newContracts = [...(currentLedger.sponsorContracts || []), ...defaults]
  const updatedLedger = {
    ...currentLedger,
    sponsorContracts: newContracts,
  }

  const updatedState: CareerStateRecord = {
    ...careerState,
    contracts_ledger: updatedLedger,
  }

  return { updatedState, contracts: defaults }
}

/**
 * Verifica se um contrato está ativo e vigente para o evento ou rodada
 */
export function isContractActiveForRound(contract: SponsorContract, round: number): boolean {
  if (contract.status !== 'ACTIVE') return false
  if (contract.startRound !== undefined && round < contract.startRound) return false
  if (contract.endRound !== undefined && round > contract.endRound) return false
  return true
}

/**
 * Verifica se um contrato está ativo e vigente para um determinado mês
 */
export function isContractActiveForMonth(contract: SponsorContract, month: number): boolean {
  if (contract.status !== 'ACTIVE') return false
  if (contract.startMonth !== undefined && month < contract.startMonth) return false
  if (contract.endMonth !== undefined && month > contract.endMonth) return false
  return true
}

/**
 * Verifica se um contrato está ativo e vigente para a temporada
 */
export function isContractActiveForSeason(contract: SponsorContract, seasonYear: number): boolean {
  if (contract.status !== 'ACTIVE') return false
  if (contract.season_year !== seasonYear) return false
  return true
}

export interface SponsorProcessingResult {
  careerId: string
  teamId: string
  totalIncomeUsd: number
  transactions: Array<{
    idempotencyKey: string
    actionType: string
    amountUsd: number
    description: string
    idempotentReplayed: boolean
    contractId?: string
    bonusType?: string
  }>
}

/**
 * Processa pagamentos por corrida e bônus de desempenho oficiais após o término de um GP.
 * Idempotente: reprocessar o mesmo resultado 10 vezes não gera pagamento duplicado.
 */
export async function processRaceSponsorRevenues(params: {
  career: CareerRecord
  careerState: CareerStateRecord
  teamId: string
  round: number
  eventId: string
  raceOutcome: RaceOutcomeForBonus
  adapter?: FinancialAdapter
}): Promise<SponsorProcessingResult> {
  const { career, careerState, teamId, round, eventId, raceOutcome } = params
  const adapter = params.adapter || getDefaultFinancialAdapter()

  const { contracts } = ensureSponsorContractsInLedger(
    careerState,
    teamId,
    raceOutcome.round ? career.current_year || 2026 : 2026,
  )

  const transactions: SponsorProcessingResult['transactions'] = []
  let totalIncomeUsd = 0

  // Filtrar apenas contratos pertencentes a esta equipe
  const eligibleContracts = contracts.filter(
    (c) => c.team_id === teamId && isContractActiveForRound(c, round),
  )

  for (const contract of eligibleContracts) {
    // 1. Pagamento fixo por corrida (somente se frequency === 'PER_RACE')
    if (contract.paymentFrequency === 'PER_RACE' && contract.fixedPaymentUsd > 0) {
      const fixedKey = `SPONSOR_PAYMENT_${career.id}_${contract.id}_R${round}`
      const fixedDesc = `${
        contract.type === 'MAIN' ? 'Patrocínio principal' : 'Patrocinador secundário'
      } — pagamento GP Rodada ${round} (+US$ ${contract.fixedPaymentUsd.toLocaleString('pt-BR')})`

      const res = await adapter.executeFinancialOperation({
        careerId: career.id,
        idempotencyKey: fixedKey,
        actionType: 'SPONSOR_RACE_PAYMENT',
        cost: 0,
        income: contract.fixedPaymentUsd,
        countsAgainstCostCap: false,
        description: fixedDesc,
        metadata: {
          contractId: contract.id,
          sponsorName: contract.sponsorName,
          type: contract.type,
          teamId,
          round,
          eventId,
          paymentType: 'FIXED_PER_RACE',
        },
      })

      if (!res.idempotentReplayed) {
        totalIncomeUsd += contract.fixedPaymentUsd
      }

      transactions.push({
        idempotencyKey: fixedKey,
        actionType: 'SPONSOR_RACE_PAYMENT',
        amountUsd: contract.fixedPaymentUsd,
        description: fixedDesc,
        idempotentReplayed: res.idempotentReplayed,
        contractId: contract.id,
      })
    }

    // 2. Bônus por desempenho
    if (contract.bonuses && contract.bonuses.length > 0) {
      const teamDrivers = raceOutcome.driverResults.filter(
        (d) => d.teamId === teamId || !d.teamId, // Se não tiver teamId, checar se é da equipe
      )

      for (const bonus of contract.bonuses) {
        const achieved = evaluateBonusAchievement({
          bonusType: bonus.type,
          targetValue: bonus.targetValue,
          raceOutcome,
          teamId,
        })

        if (achieved) {
          const bonusKey = `SPONSOR_BONUS_${career.id}_${contract.id}_${eventId}_${bonus.type}`
          const bonusDesc = `Bônus patrocinador — ${bonus.description} (+US$ ${bonus.rewardUsd.toLocaleString('pt-BR')})`

          const bonusRes = await adapter.executeFinancialOperation({
            careerId: career.id,
            idempotencyKey: bonusKey,
            actionType: 'SPONSOR_BONUS_PAYMENT',
            cost: 0,
            income: bonus.rewardUsd,
            countsAgainstCostCap: false,
            description: bonusDesc,
            metadata: {
              contractId: contract.id,
              sponsorName: contract.sponsorName,
              teamId,
              round,
              eventId,
              bonusType: bonus.type,
            },
          })

          if (!bonusRes.idempotentReplayed) {
            totalIncomeUsd += bonus.rewardUsd
          }

          transactions.push({
            idempotencyKey: bonusKey,
            actionType: 'SPONSOR_BONUS_PAYMENT',
            amountUsd: bonus.rewardUsd,
            description: bonusDesc,
            idempotentReplayed: bonusRes.idempotentReplayed,
            contractId: contract.id,
            bonusType: bonus.type,
          })
        }
      }
    }
  }

  return {
    careerId: career.id,
    teamId,
    totalIncomeUsd,
    transactions,
  }
}

/**
 * Avalia se o bônus esportivo foi conquistado pela equipe no evento
 */
export function evaluateBonusAchievement(params: {
  bonusType: PerformanceBonusType
  targetValue?: number
  raceOutcome: RaceOutcomeForBonus
  teamId: string
}): boolean {
  const { bonusType, targetValue, raceOutcome, teamId } = params

  // Pilotos da equipe no resultado da corrida
  const teamRaceEntries = raceOutcome.driverResults.filter((r) => r.teamId === teamId)
  // Pilotos da equipe no qualifying
  const teamQualiEntries = (raceOutcome.qualifyingResults || []).filter((q) => q.teamId === teamId)

  switch (bonusType) {
    case 'POINTS': {
      // Pelo menos um piloto marcou pontos
      return teamRaceEntries.some((r) => r.points > 0)
    }
    case 'TOP_10': {
      // Pelo menos um piloto terminou entre os 10 primeiros
      return teamRaceEntries.some(
        (r) => r.position > 0 && r.position <= 10 && r.status === 'FINISHED',
      )
    }
    case 'PODIUM': {
      // Pelo menos um piloto no pódio (P1, P2 ou P3)
      return teamRaceEntries.some(
        (r) => r.position >= 1 && r.position <= 3 && r.status === 'FINISHED',
      )
    }
    case 'VICTORY': {
      // Pelo menos um piloto em P1
      return teamRaceEntries.some((r) => r.position === 1 && r.status === 'FINISHED')
    }
    case 'Q3': {
      // Pelo menos um piloto alcançou o Top 10 da classificação (Q3)
      return teamQualiEntries.some((q) => q.position >= 1 && q.position <= 10)
    }
    case 'POLE_POSITION': {
      // Pole position obtida por piloto da equipe
      if (raceOutcome.poleDriverId) {
        return teamQualiEntries.some((q) => q.driverId === raceOutcome.poleDriverId)
      }
      return teamQualiEntries.some((q) => q.position === 1)
    }
    case 'CHAMPIONSHIP_MIN_POS': {
      if (raceOutcome.seasonFinalPosition !== undefined && targetValue !== undefined) {
        return raceOutcome.seasonFinalPosition <= targetValue
      }
      return false
    }
    default:
      return false
  }
}

/**
 * Processa pagamento mensal de contratos com frequência MONTHLY.
 * Idempotente: "SPONSOR_PAYMENT_{careerId}_{contractId}_M{month}_{year}"
 */
export async function processMonthlySponsorPayments(params: {
  career: CareerRecord
  careerState: CareerStateRecord
  teamId: string
  month: number
  year: number
  adapter?: FinancialAdapter
}): Promise<SponsorProcessingResult> {
  const { career, careerState, teamId, month, year } = params
  const adapter = params.adapter || getDefaultFinancialAdapter()

  const { contracts } = ensureSponsorContractsInLedger(careerState, teamId, year)
  const transactions: SponsorProcessingResult['transactions'] = []
  let totalIncomeUsd = 0

  const monthlyContracts = contracts.filter(
    (c) =>
      c.team_id === teamId &&
      c.paymentFrequency === 'MONTHLY' &&
      isContractActiveForMonth(c, month),
  )

  for (const contract of monthlyContracts) {
    if (contract.fixedPaymentUsd <= 0) continue

    const monthKey = `SPONSOR_PAYMENT_${career.id}_${contract.id}_M${month}_Y${year}`
    const desc = `${
      contract.type === 'MAIN' ? 'Patrocínio principal' : 'Patrocinador secundário'
    } — mensalidade Mês ${month}/${year} (+US$ ${contract.fixedPaymentUsd.toLocaleString('pt-BR')})`

    const res = await adapter.executeFinancialOperation({
      careerId: career.id,
      idempotencyKey: monthKey,
      actionType: 'SPONSOR_MONTHLY_PAYMENT',
      cost: 0,
      income: contract.fixedPaymentUsd,
      countsAgainstCostCap: false,
      description: desc,
      metadata: {
        contractId: contract.id,
        sponsorName: contract.sponsorName,
        teamId,
        month,
        year,
        paymentType: 'MONTHLY',
      },
    })

    if (!res.idempotentReplayed) {
      totalIncomeUsd += contract.fixedPaymentUsd
    }

    transactions.push({
      idempotencyKey: monthKey,
      actionType: 'SPONSOR_MONTHLY_PAYMENT',
      amountUsd: contract.fixedPaymentUsd,
      description: desc,
      idempotentReplayed: res.idempotentReplayed,
      contractId: contract.id,
    })
  }

  return {
    careerId: career.id,
    teamId,
    totalIncomeUsd,
    transactions,
  }
}

/**
 * Processa pagamento por temporada de contratos com frequência PER_SEASON.
 * Idempotente: "SPONSOR_PAYMENT_{careerId}_{contractId}_SEASON_{year}"
 */
export async function processSeasonSponsorPayment(params: {
  career: CareerRecord
  careerState: CareerStateRecord
  teamId: string
  seasonYear: number
  adapter?: FinancialAdapter
}): Promise<SponsorProcessingResult> {
  const { career, careerState, teamId, seasonYear } = params
  const adapter = params.adapter || getDefaultFinancialAdapter()

  const { contracts } = ensureSponsorContractsInLedger(careerState, teamId, seasonYear)
  const transactions: SponsorProcessingResult['transactions'] = []
  let totalIncomeUsd = 0

  const seasonContracts = contracts.filter(
    (c) =>
      c.team_id === teamId &&
      c.paymentFrequency === 'PER_SEASON' &&
      isContractActiveForSeason(c, seasonYear),
  )

  for (const contract of seasonContracts) {
    if (contract.fixedPaymentUsd <= 0) continue

    const seasonKey = `SPONSOR_PAYMENT_${career.id}_${contract.id}_SEASON_${seasonYear}`
    const desc = `${
      contract.type === 'MAIN' ? 'Patrocínio principal' : 'Patrocinador secundário'
    } — pagamento de temporada ${seasonYear} (+US$ ${contract.fixedPaymentUsd.toLocaleString('pt-BR')})`

    const res = await adapter.executeFinancialOperation({
      careerId: career.id,
      idempotencyKey: seasonKey,
      actionType: 'SPONSOR_SEASON_PAYMENT',
      cost: 0,
      income: contract.fixedPaymentUsd,
      countsAgainstCostCap: false,
      description: desc,
      metadata: {
        contractId: contract.id,
        sponsorName: contract.sponsorName,
        teamId,
        seasonYear,
        paymentType: 'PER_SEASON',
      },
    })

    if (!res.idempotentReplayed) {
      totalIncomeUsd += contract.fixedPaymentUsd
    }

    transactions.push({
      idempotencyKey: seasonKey,
      actionType: 'SPONSOR_SEASON_PAYMENT',
      amountUsd: contract.fixedPaymentUsd,
      description: desc,
      idempotentReplayed: res.idempotentReplayed,
      contractId: contract.id,
    })
  }

  return {
    careerId: career.id,
    teamId,
    totalIncomeUsd,
    transactions,
  }
}

/**
 * Registra outra receita rastreável no ledger financeiro existente.
 * Categorias canônicas:
 * MERCHANDISING, HOSPITALITY, LICENSING, COMMERCIAL_EVENTS, OWNER_INVESTMENT,
 * TECHNICAL_REVENUE, OTHER_INCOME.
 *
 * Idempotente: "OTHER_REVENUE_{careerId}_{teamId}_{referenceId}"
 */
export async function recordOtherRevenue(params: {
  career: CareerRecord
  entry: OtherRevenueEntry
  adapter?: FinancialAdapter
}): Promise<{
  state: CareerStateRecord
  receipt: any
  idempotentReplayed: boolean
}> {
  const { career, entry } = params
  const adapter = params.adapter || getDefaultFinancialAdapter()

  const idempotencyKey = `OTHER_REVENUE_${career.id}_${entry.teamId}_${entry.referenceId}`
  const actionType = `REVENUE_${entry.category}`

  const desc = `${entry.category} — ${entry.description} (+US$ ${entry.amountUsd.toLocaleString('pt-BR')})`

  const res = await adapter.executeFinancialOperation({
    careerId: career.id,
    idempotencyKey,
    actionType,
    cost: 0,
    income: entry.amountUsd,
    countsAgainstCostCap: false,
    description: desc,
    metadata: {
      source: entry.source,
      category: entry.category,
      isRecurring: entry.isRecurring,
      seasonYear: entry.seasonYear,
      teamId: entry.teamId,
      date: entry.date,
      referenceId: entry.referenceId,
    },
  })

  // Persistir a receita na lista de otherRevenues do contracts_ledger para histórico detalhado
  if (!res.idempotentReplayed && adapter.getCareerState && adapter.updateCareerState) {
    try {
      const currentState = await adapter.getCareerState(career.id)
      if (currentState) {
        const ledger = (currentState.contracts_ledger || {}) as ContractsLedger & {
          otherRevenues?: OtherRevenueEntry[]
        }
        const existingList = ledger.otherRevenues || []
        const alreadyInList = existingList.some((r) => r.referenceId === entry.referenceId)
        if (!alreadyInList) {
          const updatedLedger = {
            ...ledger,
            otherRevenues: [...existingList, { ...entry, id: idempotencyKey }],
          }
          await adapter.updateCareerState(currentState.id || career.id, {
            contracts_ledger: updatedLedger,
          })
        }
      }
    } catch (e) {
      console.warn('Aviso ao persistir otherRevenue no contracts_ledger:', e)
    }
  }

  return res
}
