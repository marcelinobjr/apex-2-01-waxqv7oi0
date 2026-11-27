/**
 * src/services/commercialRevenueService.ts
 *
 * Serviço canônico de processamento de receitas comerciais complementares (REC-05).
 * - Distribuído entre MERCHANDISING, HOSPITALITY, LICENSING, COMMERCIAL_EVENTS
 * - Frequência: Por GP (Merchandising e Hospitality), Mensal (Licensing), Sazonal (Commercial Events)
 * - Idempotência estrita: COMMERCIAL_REVENUE_{category}_{careerId}_{period}_{teamId}
 * - Paridade absoluta IA / Jogador: a IA recebe a mesma regra via carteira aiSolvencyService.
 */

import pb from '@/lib/pocketbase/client'
import type { CareerRecord, CareerStateRecord, ContractsLedger } from '@/services/career'
import { careerService } from '@/services/career'
import {
  COMMERCIAL_REVENUE_CONFIG,
  CommercialTierId,
  CommercialRevenueCategory,
  resolveCommercialTier,
  getCommercialTierConfig,
} from '@/config/commercialRevenueConfig'
import type { OtherRevenueEntry, FinancialAdapter } from '@/services/sponsorRevenueService'
import { getDefaultFinancialAdapter } from '@/services/sponsorRevenueService'
import { creditAiWalletRevenue } from '@/services/aiSolvencyService'

export interface CommercialRevenueProcessResult {
  careerId: string
  teamId: string
  category: CommercialRevenueCategory
  amountUsd: number
  idempotencyKey: string
  idempotentReplayed: boolean
  receipt?: any
}

export interface CommercialBatchResult {
  careerId: string
  teamId: string
  totalIncomeUsd: number
  items: CommercialRevenueProcessResult[]
}

/**
 * Processa uma única transação comercial com garantia de idempotência.
 */
export async function recordCommercialRevenueItem(params: {
  career: CareerRecord
  teamId: string
  category: CommercialRevenueCategory
  amountUsd: number
  periodKey: string // ex: "R1", "MONTH_3", "MID_SEASON"
  seasonYear: number
  description: string
  adapter?: FinancialAdapter
}): Promise<CommercialRevenueProcessResult> {
  const { career, teamId, category, amountUsd, periodKey, seasonYear, description } = params
  const adapter = params.adapter || getDefaultFinancialAdapter()

  const idempotencyKey = `COMMERCIAL_REVENUE_${category}_${career.id}_${periodKey}_${teamId}`
  const actionType = `REVENUE_${category}`

  const res = await adapter.executeFinancialOperation({
    careerId: career.id,
    idempotencyKey,
    actionType,
    cost: 0,
    income: amountUsd,
    countsAgainstCostCap: false,
    description: `${description} (+US$ ${amountUsd.toLocaleString('pt-BR')})`,
    metadata: {
      teamId,
      seasonYear,
      category,
      periodKey,
      commercialTierCategory: category,
      source: 'COMMERCIAL_REVENUE_REC05',
    },
  })

  // Se não foi replay e temos acesso ao career_state, registrar em otherRevenues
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
            source: 'COMMERCIAL_OPERATIONS',
            description,
            amountUsd,
            date: new Date().toISOString(),
            careerId: career.id,
            seasonYear,
            teamId,
            category: category as any,
            isRecurring: true,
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
      console.warn('Aviso ao registrar receita comercial no contracts_ledger:', e)
    }
  }

  return {
    careerId: career.id,
    teamId,
    category,
    amountUsd,
    idempotencyKey,
    idempotentReplayed: res.idempotentReplayed,
    receipt: res.receipt,
  }
}

/**
 * Processa as receitas comerciais vinculadas a um GP (Merchandising e Hospitality por evento).
 * Executado ao avançar/concluir cada corrida.
 */
export async function processRaceCommercialRevenues(params: {
  career: CareerRecord
  teamId: string
  round: number
  eventId: string
  seasonYear: number
  teamPosition?: number
  annualBudget?: number
  roundsCount?: number
  performanceBonusRatio?: number // leve modulação por performance esportiva recente (ex: 0.9 a 1.1)
  adapter?: FinancialAdapter
}): Promise<CommercialBatchResult> {
  const {
    career,
    teamId,
    round,
    seasonYear,
    teamPosition,
    annualBudget,
    roundsCount = 24,
    performanceBonusRatio = 1.0,
    adapter,
  } = params

  const tier = resolveCommercialTier({ teamId, position: teamPosition, annualBudget })
  const cfg = getCommercialTierConfig(tier)

  const items: CommercialRevenueProcessResult[] = []
  let totalIncomeUsd = 0

  // Filtrar categorias que pagam por corrida (PER_RACE)
  const perRaceAllocations = cfg.allocations.filter((a) => a.frequency === 'PER_RACE')

  // Modulação suave (A6: parte da receita pode escalar levemente por performance, sem enriquecimento exponencial)
  const boundedRatio = Math.max(0.9, Math.min(1.15, performanceBonusRatio))

  for (const alloc of perRaceAllocations) {
    const basePerRace = Math.round(alloc.annualAmountUsd / roundsCount)
    const modulatedAmount = Math.round(basePerRace * boundedRatio)

    const periodKey = `R${round}`
    const result = await recordCommercialRevenueItem({
      career,
      teamId,
      category: alloc.category,
      amountUsd: modulatedAmount,
      periodKey,
      seasonYear,
      description: `${alloc.label} — GP Etapa ${round}`,
      adapter,
    })

    items.push(result)
    if (!result.idempotentReplayed) {
      totalIncomeUsd += modulatedAmount
    }
  }

  return {
    careerId: career.id,
    teamId,
    totalIncomeUsd,
    items,
  }
}

/**
 * Processa as receitas comerciais mensais (Licenciamento).
 * Idempotente por mês do ano (ex: "MONTH_3_2026").
 */
export async function processMonthlyCommercialRevenues(params: {
  career: CareerRecord
  teamId: string
  month: number
  year: number
  teamPosition?: number
  annualBudget?: number
  adapter?: FinancialAdapter
}): Promise<CommercialBatchResult> {
  const { career, teamId, month, year, teamPosition, annualBudget, adapter } = params

  const tier = resolveCommercialTier({ teamId, position: teamPosition, annualBudget })
  const cfg = getCommercialTierConfig(tier)

  const items: CommercialRevenueProcessResult[] = []
  let totalIncomeUsd = 0

  const monthlyAllocations = cfg.allocations.filter((a) => a.frequency === 'MONTHLY')

  for (const alloc of monthlyAllocations) {
    const monthlyAmount = Math.round(alloc.annualAmountUsd / 12)
    const periodKey = `MONTH_${month}_${year}`

    const result = await recordCommercialRevenueItem({
      career,
      teamId,
      category: alloc.category,
      amountUsd: monthlyAmount,
      periodKey,
      seasonYear: year,
      description: `${alloc.label} — Mês ${month}/${year}`,
      adapter,
    })

    items.push(result)
    if (!result.idempotentReplayed) {
      totalIncomeUsd += monthlyAmount
    }
  }

  return {
    careerId: career.id,
    teamId,
    totalIncomeUsd,
    items,
  }
}

/**
 * Processa as receitas comerciais sazonais (Commercial Events / Feiras e ativações).
 * Idempotente por temporada ou semestre (ex: "MID_SEASON_2026").
 */
export async function processMidSeasonCommercialRevenues(params: {
  career: CareerRecord
  teamId: string
  year: number
  teamPosition?: number
  annualBudget?: number
  adapter?: FinancialAdapter
}): Promise<CommercialBatchResult> {
  const { career, teamId, year, teamPosition, annualBudget, adapter } = params

  const tier = resolveCommercialTier({ teamId, position: teamPosition, annualBudget })
  const cfg = getCommercialTierConfig(tier)

  const items: CommercialRevenueProcessResult[] = []
  let totalIncomeUsd = 0

  const midSeasonAllocations = cfg.allocations.filter((a) => a.frequency === 'MID_SEASON')

  for (const alloc of midSeasonAllocations) {
    const periodKey = `MID_SEASON_${year}`

    const result = await recordCommercialRevenueItem({
      career,
      teamId,
      category: alloc.category,
      amountUsd: alloc.annualAmountUsd,
      periodKey,
      seasonYear: year,
      description: `${alloc.label} — Ativação Especial de Meio de Temporada ${year}`,
      adapter,
    })

    items.push(result)
    if (!result.idempotentReplayed) {
      totalIncomeUsd += alloc.annualAmountUsd
    }
  }

  return {
    careerId: career.id,
    teamId,
    totalIncomeUsd,
    items,
  }
}

/**
 * Processa receitas comerciais para as equipes de IA no avanço do GP (A7: Paridade Plena).
 * Credita diretamente na carteira real da IA via aiSolvencyService.creditAiWalletRevenue.
 */
export async function processAiTeamsCommercialRevenues(params: {
  career: CareerRecord
  careerState: CareerStateRecord
  round: number
  seasonYear: number
  roundsCount?: number
}): Promise<{
  updatedState: CareerStateRecord
  totalCreditedUsd: number
  teamsProcessedCount: number
}> {
  const { career, careerState, round, seasonYear, roundsCount = 24 } = params

  const ledger = (careerState.contracts_ledger || {}) as ContractsLedger & {
    aiWallets?: Record<string, import('@/services/aiSolvencyService').AiTeamWallet>
  }
  const wallets = { ...(ledger.aiWallets || {}) }

  let totalCreditedUsd = 0
  let teamsProcessedCount = 0

  const teamsConfigs = career.teams_config_frozen || []

  for (const tc of teamsConfigs) {
    if (tc.teamId === career.managed_team_id) continue // Jogador já processado separadamente

    const wallet = wallets[tc.teamId]
    if (!wallet) continue

    const initialCash = wallet.cashBalance
    const tier = resolveCommercialTier({ teamId: tc.teamId, annualBudget: initialCash })
    const cfg = getCommercialTierConfig(tier)

    // Crédito por GP (PER_RACE)
    const perRaceTotal = cfg.allocations
      .filter((a) => a.frequency === 'PER_RACE')
      .reduce((sum, a) => sum + Math.round(a.annualAmountUsd / roundsCount), 0)

    const receiptId = `COMMERCIAL_REVENUE_AI_${career.id}_R${round}_${tc.teamId}`
    if (!wallet.insolvencyReceipts.includes(receiptId)) {
      wallets[tc.teamId] = creditAiWalletRevenue(wallet, perRaceTotal, receiptId)
      totalCreditedUsd += perRaceTotal
      teamsProcessedCount++
    }
  }

  const updatedState: CareerStateRecord = {
    ...careerState,
    contracts_ledger: {
      ...ledger,
      aiWallets: wallets,
    },
  }

  if (careerState.id && pb.authStore.record?.id) {
    try {
      await pb.collection('career_state').update(careerState.id, {
        contracts_ledger: updatedState.contracts_ledger,
      })
    } catch (e) {
      console.warn('Aviso ao atualizar carteiras IA com receitas comerciais:', e)
    }
  }

  return {
    updatedState,
    totalCreditedUsd,
    teamsProcessedCount,
  }
}
