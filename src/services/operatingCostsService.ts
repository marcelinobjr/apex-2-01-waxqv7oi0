/**
 * src/services/operatingCostsService.ts
 *
 * Serviço canônico de apuração e liquidação de custos operacionais estruturais recorrentes (REC-04 / ECON-BALANCE-01-D).
 *
 * REGRAS CANÔNICAS (ECON-BALANCE-01-D):
 * 1. TEAM_OPERATIONS: Operação administrativa, estrutura técnica, TI, energia, despesas gerais (mensal, não salarial).
 * 2. RACE_LOGISTICS: Transporte, viagens, montagem, freight, paddock, deslocamento por evento oficial do calendário.
 *    Sprint dentro do mesmo evento é UM único evento logístico (não cobra TL/Quali/Sprint/GP como viagens separadas).
 * 3. FACILITY_MAINTENANCE: Manutenção predial, infraestrutura e instalações da sede (mensal).
 * 4. RND_OPERATIONS: Custo estrutural contínuo de engenharia e laboratórios de P&D (mensal, independente de peças individuais).
 *
 * IDEMPOTÊNCIA:
 * - TEAM_OPS_{careerId}_{teamId}_{year}_{month}
 * - FACILITY_MAINT_{careerId}_{teamId}_{year}_{month}
 * - RND_OPS_{careerId}_{teamId}_{year}_{month}
 * - RACE_LOGISTICS_{careerId}_{teamId}_{eventId}
 *
 * PARIDADE COM A IA:
 * - Equipes controladas pela IA sofrem os mesmos custos por tier.
 * - Registradas no ledger financeiro / recibos com as mesmas chaves canônicas.
 *
 * SAVES:
 * - Sem retrocobrança: apenas próximos meses/eventos/fechamentos. Histórico financeiro intacto.
 */

import type { CareerRecord, CareerStateRecord, CareerReceiptRecord } from '@/services/career'
import {
  type OperatingCostTierId,
  OPERATING_COST_ACTION_TYPES,
  getOperatingCostTierConfig,
  resolveOperatingCostTier,
} from '@/config/operatingCostsConfig'
import pb from '@/lib/pocketbase/client'

export interface OperatingCostTransaction {
  idempotencyKey: string
  actionType: string
  amountUsd: number
  description: string
  idempotentReplayed: boolean
  teamId: string
  category: 'TEAM_OPERATIONS' | 'FACILITY_MAINTENANCE' | 'RND_OPERATIONS' | 'RACE_LOGISTICS'
}

export interface OperatingCostProcessingResult {
  careerId: string
  teamId: string
  tierId: OperatingCostTierId
  totalExpensesUsd: number
  transactions: OperatingCostTransaction[]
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
    receipt: CareerReceiptRecord
    idempotentReplayed: boolean
  }>
  getCareerState?: (careerId: string) => Promise<CareerStateRecord | null>
  updateCareerState?: (
    careerId: string,
    changes: Partial<CareerStateRecord>,
  ) => Promise<CareerStateRecord | null>
}

const MONTH_NAMES_PT = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
]

/**
 * Adaptador padrão para o backend PocketBase
 */
function getDefaultFinancialAdapter(): FinancialAdapter {
  return {
    async executeFinancialOperation(params) {
      const { careerService } = await import('@/services/career')
      return careerService.executeFinancialOperation(params)
    },
    async getCareerState(careerId: string) {
      const { careerService } = await import('@/services/career')
      return careerService.getCareerState(careerId)
    },
    async updateCareerState(careerId: string, changes: Partial<CareerStateRecord>) {
      const { careerService } = await import('@/services/career')
      return careerService.updateCareerState(careerId, changes)
    },
  }
}

/**
 * Processa as despesas operacionais mensais estruturais (TEAM_OPERATIONS, FACILITY_MAINTENANCE, RND_OPERATIONS).
 * Idempotente por careerId + teamId + year + month.
 */
export async function processMonthlyStructuralCosts(params: {
  career: CareerRecord
  careerState: CareerStateRecord
  teamId: string
  month: number
  year: number
  tierId?: OperatingCostTierId
  adapter?: FinancialAdapter
}): Promise<OperatingCostProcessingResult> {
  const { career, teamId, month, year } = params
  const adapter = params.adapter || getDefaultFinancialAdapter()

  const resolvedTier =
    params.tierId ||
    resolveOperatingCostTier({
      teamId,
      annualBudget: params.careerState?.cost_cap_budget,
    })

  const tierConfig = getOperatingCostTierConfig(resolvedTier)
  const monthName = MONTH_NAMES_PT[month - 1] || `Mês ${month}`

  const transactions: OperatingCostTransaction[] = []
  let totalExpensesUsd = 0

  // 1. TEAM_OPERATIONS
  if (tierConfig.monthlyTeamOperations > 0) {
    const key = `TEAM_OPS_${career.id}_${teamId}_${year}_${month}`
    const desc = `Operações da equipe — ${monthName}`

    const res = await adapter.executeFinancialOperation({
      careerId: career.id,
      idempotencyKey: key,
      actionType: OPERATING_COST_ACTION_TYPES.TEAM_OPERATIONS,
      cost: tierConfig.monthlyTeamOperations,
      income: 0,
      countsAgainstCostCap: true,
      description: desc,
      metadata: {
        teamId,
        month,
        year,
        category: 'TEAM_OPERATIONS',
        tier: resolvedTier,
      },
    })

    if (!res.idempotentReplayed) {
      totalExpensesUsd += tierConfig.monthlyTeamOperations
    }

    transactions.push({
      idempotencyKey: key,
      actionType: OPERATING_COST_ACTION_TYPES.TEAM_OPERATIONS,
      amountUsd: tierConfig.monthlyTeamOperations,
      description: desc,
      idempotentReplayed: res.idempotentReplayed,
      teamId,
      category: 'TEAM_OPERATIONS',
    })
  }

  // 2. FACILITY_MAINTENANCE
  if (tierConfig.monthlyFacilityMaintenance > 0) {
    const key = `FACILITY_MAINT_${career.id}_${teamId}_${year}_${month}`
    const desc = `Manutenção de instalações — ${monthName}`

    const res = await adapter.executeFinancialOperation({
      careerId: career.id,
      idempotencyKey: key,
      actionType: OPERATING_COST_ACTION_TYPES.FACILITY_MAINTENANCE,
      cost: tierConfig.monthlyFacilityMaintenance,
      income: 0,
      countsAgainstCostCap: true,
      description: desc,
      metadata: {
        teamId,
        month,
        year,
        category: 'FACILITY_MAINTENANCE',
        tier: resolvedTier,
      },
    })

    if (!res.idempotentReplayed) {
      totalExpensesUsd += tierConfig.monthlyFacilityMaintenance
    }

    transactions.push({
      idempotencyKey: key,
      actionType: OPERATING_COST_ACTION_TYPES.FACILITY_MAINTENANCE,
      amountUsd: tierConfig.monthlyFacilityMaintenance,
      description: desc,
      idempotentReplayed: res.idempotentReplayed,
      teamId,
      category: 'FACILITY_MAINTENANCE',
    })
  }

  // 3. RND_OPERATIONS
  if (tierConfig.monthlyRndOperations > 0) {
    const key = `RND_OPS_${career.id}_${teamId}_${year}_${month}`
    const desc = `Operação de P&D — ${monthName}`

    const res = await adapter.executeFinancialOperation({
      careerId: career.id,
      idempotencyKey: key,
      actionType: OPERATING_COST_ACTION_TYPES.RND_OPERATIONS,
      cost: tierConfig.monthlyRndOperations,
      income: 0,
      countsAgainstCostCap: true,
      description: desc,
      metadata: {
        teamId,
        month,
        year,
        category: 'RND_OPERATIONS',
        tier: resolvedTier,
      },
    })

    if (!res.idempotentReplayed) {
      totalExpensesUsd += tierConfig.monthlyRndOperations
    }

    transactions.push({
      idempotencyKey: key,
      actionType: OPERATING_COST_ACTION_TYPES.RND_OPERATIONS,
      amountUsd: tierConfig.monthlyRndOperations,
      description: desc,
      idempotentReplayed: res.idempotentReplayed,
      teamId,
      category: 'RND_OPERATIONS',
    })
  }

  return {
    careerId: career.id,
    teamId,
    tierId: resolvedTier,
    totalExpensesUsd,
    transactions,
  }
}

/**
 * Processa a despesa de logística de evento oficial de corrida (RACE_LOGISTICS).
 * Sprint no mesmo evento é UM ÚNICO evento logístico (não duplica viagem/freight).
 * Idempotente por careerId + teamId + eventId.
 */
export async function processEventRaceLogistics(params: {
  career: CareerRecord
  careerState: CareerStateRecord
  teamId: string
  eventId: string
  round: number
  eventName?: string
  tierId?: OperatingCostTierId
  adapter?: FinancialAdapter
}): Promise<OperatingCostProcessingResult> {
  const { career, teamId, eventId, round, eventName } = params
  const adapter = params.adapter || getDefaultFinancialAdapter()

  const resolvedTier =
    params.tierId ||
    resolveOperatingCostTier({
      teamId,
      annualBudget: params.careerState?.cost_cap_budget,
    })

  const tierConfig = getOperatingCostTierConfig(resolvedTier)
  const labelEvent = eventName || `Etapa #${round}`
  const key = `RACE_LOGISTICS_${career.id}_${teamId}_${eventId}`
  const desc = `Logística — ${labelEvent}`

  const transactions: OperatingCostTransaction[] = []
  let totalExpensesUsd = 0

  if (tierConfig.raceLogisticsPerEvent > 0) {
    const res = await adapter.executeFinancialOperation({
      careerId: career.id,
      idempotencyKey: key,
      actionType: OPERATING_COST_ACTION_TYPES.RACE_LOGISTICS,
      cost: tierConfig.raceLogisticsPerEvent,
      income: 0,
      countsAgainstCostCap: true,
      description: desc,
      metadata: {
        teamId,
        eventId,
        round,
        category: 'RACE_LOGISTICS',
        tier: resolvedTier,
      },
    })

    if (!res.idempotentReplayed) {
      totalExpensesUsd += tierConfig.raceLogisticsPerEvent
    }

    transactions.push({
      idempotencyKey: key,
      actionType: OPERATING_COST_ACTION_TYPES.RACE_LOGISTICS,
      amountUsd: tierConfig.raceLogisticsPerEvent,
      description: desc,
      idempotentReplayed: res.idempotentReplayed,
      teamId,
      category: 'RACE_LOGISTICS',
    })
  }

  return {
    careerId: career.id,
    teamId,
    tierId: resolvedTier,
    totalExpensesUsd,
    transactions,
  }
}

/**
 * Registra custos estruturais para equipes controladas pela IA (paridade estrita).
 * Gera recibo e transação correspondente no mesmo formato do jogador.
 */
export async function recordAiOperatingCosts(params: {
  career: CareerRecord
  teamId: string
  tierId: OperatingCostTierId
  category: 'TEAM_OPERATIONS' | 'FACILITY_MAINTENANCE' | 'RND_OPERATIONS' | 'RACE_LOGISTICS'
  referenceKey: string // month ou eventId
  year?: number
  costUsd: number
  description: string
  adapter?: FinancialAdapter
}): Promise<{
  idempotencyKey: string
  actionType: string
  costUsd: number
  idempotentReplayed: boolean
}> {
  const {
    career,
    teamId,
    tierId,
    category,
    referenceKey,
    year = 2026,
    costUsd,
    description,
  } = params
  const adapter = params.adapter || getDefaultFinancialAdapter()

  let idempotencyKey: string
  if (category === 'RACE_LOGISTICS') {
    idempotencyKey = `RACE_LOGISTICS_${career.id}_${teamId}_${referenceKey}`
  } else if (category === 'TEAM_OPERATIONS') {
    idempotencyKey = `TEAM_OPS_${career.id}_${teamId}_${year}_${referenceKey}`
  } else if (category === 'FACILITY_MAINTENANCE') {
    idempotencyKey = `FACILITY_MAINT_${career.id}_${teamId}_${year}_${referenceKey}`
  } else {
    idempotencyKey = `RND_OPS_${career.id}_${teamId}_${year}_${referenceKey}`
  }

  const res = await adapter.executeFinancialOperation({
    careerId: career.id,
    idempotencyKey,
    actionType: category,
    cost: costUsd,
    income: 0,
    countsAgainstCostCap: true,
    description,
    metadata: {
      teamId,
      tier: tierId,
      isAiTeam: true,
      category,
      referenceKey,
    },
  })

  return {
    idempotencyKey,
    actionType: category,
    costUsd,
    idempotentReplayed: res.idempotentReplayed,
  }
}
