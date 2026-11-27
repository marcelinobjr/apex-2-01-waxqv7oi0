/**
 * src/services/aiSolvencyService.ts
 * APEX GP Manager 2.0 — ECON-AI-SOLVENCY-01
 *
 * Módulo canônico de solvência, carteira real e restrições financeiras para equipes de IA.
 * Reutiliza os mesmos princípios econômicos, regras de prioridade de gastos e ledger de recibos do jogador.
 */

import { CareerRecord, CareerStateRecord, ContractsLedger } from '@/services/career'
import pb from '@/lib/pocketbase/client'

export type AiFinancialStatus =
  | 'HEALTHY'
  | 'WATCH'
  | 'DISTRESSED'
  | 'INSOLVENT'
  | 'RECOVERY'
  | 'FAILED'

export type SpendingPriorityRank =
  | 'PARTICIPATION_FEES' // 1: Custos obrigatórios de participação
  | 'SALARIES' // 2: Salários
  | 'LOGISTICS' // 3: Logística
  | 'MINIMAL_MAINTENANCE' // 4: Manutenção mínima
  | 'RACE_COMPONENTS' // 5: Componentes essenciais para correr (PU, Assoalho)
  | 'DEBT_INTEREST' // 6: Dívida e juros
  | 'DEVELOPMENT' // 7: Desenvolvimento técnico (P&D)
  | 'TPC_ACADEMY' // 8: TPC e Academia de pilotos
  | 'OPTIONAL_EXPENSES' // 9: Gastos opcionais / upgrades discricionários

export interface AiRecoveryState {
  inRecovery: boolean
  enteredAtRound?: number
  enteredAtSeason?: number
  roundsInRecovery: number
  healthyConsecutiveRounds: number
  targetCashBalance: number
  originalDistressReason?: string
  restructuringActionsApplied: string[]
}

export interface AiTeamWallet {
  teamId: string
  careerId: string
  seasonYear: number
  cashBalance: number
  debt: number
  creditLimit: number
  availableCredit: number
  financialStatus: AiFinancialStatus
  lastProcessedPeriod: string
  recoveryState: AiRecoveryState
  insolvencyReceipts: string[]
  emergencyFundingCount: number
  totalEmergencyFundingUsd: number
  discretionarySpendingBlocked: boolean
  underAdministration: boolean
}

export interface AiSolvencyConfig {
  defaultCreditLimitByTier: Record<string, number>
  maxEmergencyFundingsPerSeason: number
  emergencyFundingAmountUsd: number
  watchRunwayMonthsThreshold: number
  distressedCashThresholdUsd: number
  recoveryExitHealthyRoundsRequired: number
}

export const AI_SOLVENCY_CONFIG: AiSolvencyConfig = {
  defaultCreditLimitByTier: {
    TOP_TIER: 35_000_000,
    MIDFIELD_TIER: 22_000_000,
    SMALL_TIER: 14_000_000,
    CRISIS_TIER: 8_000_000,
  },
  maxEmergencyFundingsPerSeason: 2,
  emergencyFundingAmountUsd: 10_000_000,
  watchRunwayMonthsThreshold: 6,
  distressedCashThresholdUsd: 2_000_000,
  recoveryExitHealthyRoundsRequired: 3,
}

export interface ExpenseAuthorizationRequest {
  costUsd: number
  priority: SpendingPriorityRank
  actionType: string
  isEssentialComponent?: boolean
  description?: string
  round?: number
}

export interface ExpenseAuthorizationResult {
  authorized: boolean
  settledViaCredit: boolean
  settledViaEmergencyFunding: boolean
  reason: string
  deductedCashUsd: number
  addedDebtUsd: number
  emergencyFundingUsd: number
  newWallet: AiTeamWallet
}

/**
 * Determina o limite de crédito padrão para uma equipe com base no seu tier ou orçamento
 */
export function getAiTeamCreditLimit(teamId: string, initialCash: number = 30_000_000): number {
  if (initialCash >= 60_000_000) return AI_SOLVENCY_CONFIG.defaultCreditLimitByTier.TOP_TIER
  if (initialCash >= 30_000_000) return AI_SOLVENCY_CONFIG.defaultCreditLimitByTier.MIDFIELD_TIER
  if (initialCash >= 15_000_000) return AI_SOLVENCY_CONFIG.defaultCreditLimitByTier.SMALL_TIER
  return AI_SOLVENCY_CONFIG.defaultCreditLimitByTier.CRISIS_TIER
}

/**
 * Cria uma carteira inicial padrão para uma equipe IA
 */
export function createDefaultAiWallet(params: {
  teamId: string
  careerId: string
  seasonYear: number
  initialCash?: number
}): AiTeamWallet {
  const { teamId, careerId, seasonYear, initialCash = 25_000_000 } = params
  const creditLimit = getAiTeamCreditLimit(teamId, initialCash)

  return {
    teamId,
    careerId,
    seasonYear,
    cashBalance: initialCash,
    debt: 0,
    creditLimit,
    availableCredit: creditLimit,
    financialStatus: 'HEALTHY',
    lastProcessedPeriod: `START_${seasonYear}`,
    recoveryState: {
      inRecovery: false,
      roundsInRecovery: 0,
      healthyConsecutiveRounds: 0,
      targetCashBalance: 5_000_000,
      restructuringActionsApplied: [],
    },
    insolvencyReceipts: [],
    emergencyFundingCount: 0,
    totalEmergencyFundingUsd: 0,
    discretionarySpendingBlocked: false,
    underAdministration: false,
  }
}

/**
 * Avalia e atualiza o estado financeiro da carteira da IA conforme regras canônicas
 */
export function evaluateAiFinancialStatus(
  wallet: AiTeamWallet,
  monthlyBurnEstimated: number = 4_000_000,
): AiFinancialStatus {
  // 1. Falência / Administração confirmada
  if (wallet.underAdministration || wallet.financialStatus === 'FAILED') {
    return 'FAILED'
  }

  // 2. Se a dívida ultrapassar o limite de crédito e caixa negativo sem aporte restante
  const remainingEmergencyFundings =
    AI_SOLVENCY_CONFIG.maxEmergencyFundingsPerSeason - wallet.emergencyFundingCount

  if (
    wallet.cashBalance < -wallet.creditLimit &&
    wallet.debt >= wallet.creditLimit &&
    remainingEmergencyFundings <= 0 &&
    wallet.recoveryState.roundsInRecovery >= 4
  ) {
    return 'FAILED'
  }

  // 3. Em recuperação ativa
  if (wallet.recoveryState.inRecovery) {
    return 'RECOVERY'
  }

  // 4. Inadimplência / Insolvência (caixa negativo e necessitando de crédito/recuperação)
  if (wallet.cashBalance < 0) {
    return 'INSOLVENT'
  }

  // 5. Runway estimado em meses
  const safeBurn = monthlyBurnEstimated > 0 ? monthlyBurnEstimated : 4_000_000
  const runwayMonths = wallet.cashBalance / safeBurn

  // 6. DISTRESSED: caixa muito baixo (< 2M) ou dívida > 60% do limite ou runway < 2 meses
  if (
    wallet.cashBalance < AI_SOLVENCY_CONFIG.distressedCashThresholdUsd ||
    wallet.debt >= wallet.creditLimit * 0.6 ||
    runwayMonths < 2.0
  ) {
    return 'DISTRESSED'
  }

  // 7. WATCH: runway < 6 meses ou dívida > 25% do limite
  if (
    runwayMonths < AI_SOLVENCY_CONFIG.watchRunwayMonthsThreshold ||
    wallet.debt >= wallet.creditLimit * 0.25
  ) {
    return 'WATCH'
  }

  return 'HEALTHY'
}

/**
 * Processa entrada de receita (prêmio, patrocínio, etc.) na carteira da IA
 */
export function creditAiWalletRevenue(
  wallet: AiTeamWallet,
  amountUsd: number,
  receiptId?: string,
): AiTeamWallet {
  if (amountUsd <= 0) return wallet

  let remaining = amountUsd
  let newDebt = wallet.debt

  // Amortização automática de dívida se houver passivo acumulado
  if (newDebt > 0) {
    const payDown = Math.min(newDebt, remaining * 0.5) // destina até 50% da receita para amortizar dívida
    newDebt -= payDown
    remaining -= payDown
  }

  const newCash = wallet.cashBalance + remaining
  const newAvailableCredit = Math.max(0, wallet.creditLimit - newDebt)

  const updated: AiTeamWallet = {
    ...wallet,
    cashBalance: newCash,
    debt: newDebt,
    availableCredit: newAvailableCredit,
  }

  // Se estiver em RECOVERY, contabiliza avanço de recuperação
  if (updated.recoveryState.inRecovery) {
    if (newCash > 0 && newDebt < updated.creditLimit * 0.5) {
      updated.recoveryState.healthyConsecutiveRounds += 1
      if (
        updated.recoveryState.healthyConsecutiveRounds >=
        AI_SOLVENCY_CONFIG.recoveryExitHealthyRoundsRequired
      ) {
        // Sai da recuperação de forma controlada
        updated.recoveryState.inRecovery = false
        updated.recoveryState.healthyConsecutiveRounds = 0
        updated.financialStatus = evaluateAiFinancialStatus(updated)
      }
    }
  } else {
    updated.financialStatus = evaluateAiFinancialStatus(updated)
  }

  if (receiptId && !updated.insolvencyReceipts.includes(receiptId)) {
    updated.insolvencyReceipts = [...updated.insolvencyReceipts, receiptId]
  }

  return updated
}

/**
 * Processa autorização e liquidação de despesa para uma equipe IA
 */
export function authorizeAndDebitAiExpense(
  wallet: AiTeamWallet,
  request: ExpenseAuthorizationRequest,
  careerId: string,
  seasonYear: number,
): ExpenseAuthorizationResult {
  const { costUsd, priority, actionType, isEssentialComponent = false } = request

  // Se custo for zero ou negativo, aprova sem impacto
  if (costUsd <= 0) {
    return {
      authorized: true,
      settledViaCredit: false,
      settledViaEmergencyFunding: false,
      reason: 'Custo zero.',
      deductedCashUsd: 0,
      addedDebtUsd: 0,
      emergencyFundingUsd: 0,
      newWallet: wallet,
    }
  }

  // 1. Equipe sob FAILED / ADMINISTRATION
  if (wallet.underAdministration || wallet.financialStatus === 'FAILED') {
    // Apenas prioridades 1 a 5 (essenciais para correr) são autorizadas
    if (
      priority === 'DEVELOPMENT' ||
      priority === 'TPC_ACADEMY' ||
      priority === 'OPTIONAL_EXPENSES'
    ) {
      return {
        authorized: false,
        settledViaCredit: false,
        settledViaEmergencyFunding: false,
        reason:
          'Equipe sob intervenção/administração controlada. Gastos discricionários estritamente congelados.',
        deductedCashUsd: 0,
        addedDebtUsd: 0,
        emergencyFundingUsd: 0,
        newWallet: wallet,
      }
    }
  }

  // 2. Bloqueio de discricionários em WATCH / DISTRESSED / RECOVERY
  // ACADEMY-CONTRACT-BALANCE-01:
  // - DISTRESSED evita novos contratos caros / expansões
  // - RECOVERY / INSOLVENT / FAILED bloqueiam novas contratações discricionárias
  if (
    (wallet.financialStatus === 'DISTRESSED' ||
      wallet.financialStatus === 'RECOVERY' ||
      wallet.financialStatus === 'INSOLVENT') &&
    (priority === 'TPC_ACADEMY' || priority === 'OPTIONAL_EXPENSES')
  ) {
    // Se for DISTRESSED com custo moderado (< 400k), pode permitir manutenção básica se tiver caixa,
    // mas bloqueia contratos elevados (> 500k) ou quando em RECOVERY/INSOLVENT
    const isHighCost = costUsd > 500_000
    if (
      wallet.financialStatus === 'RECOVERY' ||
      wallet.financialStatus === 'INSOLVENT' ||
      isHighCost
    ) {
      return {
        authorized: false,
        settledViaCredit: false,
        settledViaEmergencyFunding: false,
        reason: `Gastos discricionários [${priority}] bloqueados em estado ${wallet.financialStatus}${isHighCost ? ' (custo elevado)' : ''}.`,
        deductedCashUsd: 0,
        addedDebtUsd: 0,
        emergencyFundingUsd: 0,
        newWallet: wallet,
      }
    }
  }

  // 3. Caso normal: caixa suficiente
  if (wallet.cashBalance >= costUsd) {
    const updatedWallet: AiTeamWallet = {
      ...wallet,
      cashBalance: wallet.cashBalance - costUsd,
    }
    updatedWallet.financialStatus = evaluateAiFinancialStatus(updatedWallet)
    return {
      authorized: true,
      settledViaCredit: false,
      settledViaEmergencyFunding: false,
      reason: 'Liquidado via saldo em caixa disponível.',
      deductedCashUsd: costUsd,
      addedDebtUsd: 0,
      emergencyFundingUsd: 0,
      newWallet: updatedWallet,
    }
  }

  // 4. Caixa insuficiente: tentar linha de crédito
  const cashDeficit = costUsd - Math.max(0, wallet.cashBalance)
  const availableCredit = Math.max(0, wallet.creditLimit - wallet.debt)

  if (availableCredit >= cashDeficit) {
    // Consegue cobrir com crédito
    const deductedCash = Math.max(0, wallet.cashBalance)
    const newDebt = wallet.debt + cashDeficit
    const newAvailable = Math.max(0, wallet.creditLimit - newDebt)

    const updatedWallet: AiTeamWallet = {
      ...wallet,
      cashBalance: 0,
      debt: newDebt,
      availableCredit: newAvailable,
      financialStatus: 'INSOLVENT',
      recoveryState: {
        ...wallet.recoveryState,
        inRecovery: true,
        roundsInRecovery: wallet.recoveryState.roundsInRecovery + 1,
        originalDistressReason: `Déficit de caixa coberto por crédito: US$ ${cashDeficit.toLocaleString('pt-BR')}`,
      },
    }

    updatedWallet.financialStatus = evaluateAiFinancialStatus(updatedWallet)

    return {
      authorized: true,
      settledViaCredit: true,
      settledViaEmergencyFunding: false,
      reason: `Caixa zerado. Saldo coberto via linha de crédito oficial (+US$ ${cashDeficit.toLocaleString('pt-BR')}).`,
      deductedCashUsd: deductedCash,
      addedDebtUsd: cashDeficit,
      emergencyFundingUsd: 0,
      newWallet: updatedWallet,
    }
  }

  // 5. Crédito insuficiente: verificar se é componente essencial para correr (PU, etc.)
  // e se tem direito a Emergency Funding
  if (isEssentialComponent || priority === 'RACE_COMPONENTS' || priority === 'PARTICIPATION_FEES') {
    const remainingEmergency =
      AI_SOLVENCY_CONFIG.maxEmergencyFundingsPerSeason - wallet.emergencyFundingCount

    if (remainingEmergency > 0) {
      const fundingSeq = wallet.emergencyFundingCount + 1
      const fundingReceiptKey = `AI_EMERGENCY_FUNDING_${careerId}_${wallet.teamId}_${seasonYear}_${fundingSeq}`
      const fundingAmount = AI_SOLVENCY_CONFIG.emergencyFundingAmountUsd

      const newFundingCount = wallet.emergencyFundingCount + 1
      const totalFunding = wallet.totalEmergencyFundingUsd + fundingAmount

      // Aplica o aporte de emergência limitado
      const cashAfterAporte = Math.max(0, wallet.cashBalance) + fundingAmount - costUsd
      const updatedWallet: AiTeamWallet = {
        ...wallet,
        cashBalance: cashAfterAporte,
        emergencyFundingCount: newFundingCount,
        totalEmergencyFundingUsd: totalFunding,
        financialStatus: 'RECOVERY',
        recoveryState: {
          ...wallet.recoveryState,
          inRecovery: true,
          roundsInRecovery: wallet.recoveryState.roundsInRecovery + 1,
          originalDistressReason: `Emergency Funding acionado #${fundingSeq} para garantir participação`,
        },
        insolvencyReceipts: [...wallet.insolvencyReceipts, fundingReceiptKey],
      }

      updatedWallet.financialStatus = evaluateAiFinancialStatus(updatedWallet)

      return {
        authorized: true,
        settledViaCredit: false,
        settledViaEmergencyFunding: true,
        reason: `Aporte emergencial limitado acionado (#${fundingSeq}/${AI_SOLVENCY_CONFIG.maxEmergencyFundingsPerSeason}) para viabilizar componente essencial de corrida.`,
        deductedCashUsd: costUsd,
        addedDebtUsd: 0,
        emergencyFundingUsd: fundingAmount,
        newWallet: updatedWallet,
      }
    }
  }

  // 6. Sem crédito e sem aporte: se for componente essencial, força entrada em FAILED / ADMINISTRATION
  if (isEssentialComponent || priority === 'RACE_COMPONENTS' || priority === 'PARTICIPATION_FEES') {
    const updatedWallet: AiTeamWallet = {
      ...wallet,
      financialStatus: 'FAILED',
      underAdministration: true,
      discretionarySpendingBlocked: true,
      recoveryState: {
        ...wallet.recoveryState,
        inRecovery: true,
        roundsInRecovery: wallet.recoveryState.roundsInRecovery + 1,
        originalDistressReason:
          'Insolvência terminal: esgotamento de crédito e aportes regulamentares.',
      },
    }

    return {
      authorized: true, // Ainda autorizado em modo sobrevivência/administração para não quebrar grid
      settledViaCredit: false,
      settledViaEmergencyFunding: false,
      reason:
        'Equipe entrou em FAILED/ADMINISTRATION. Operando em regime estrito de sobrevivência esportiva.',
      deductedCashUsd: 0,
      addedDebtUsd: costUsd,
      emergencyFundingUsd: 0,
      newWallet: updatedWallet,
    }
  }

  // 7. Não essencial e sem recursos: rejeitado
  return {
    authorized: false,
    settledViaCredit: false,
    settledViaEmergencyFunding: false,
    reason: `Insolvência: equipe não possui caixa nem limite de crédito disponível para despesa [${actionType}].`,
    deductedCashUsd: 0,
    addedDebtUsd: 0,
    emergencyFundingUsd: 0,
    newWallet: wallet,
  }
}

/**
 * Serviço canônico de solvência e carteiras da IA
 */
export const aiSolvencyService = {
  /**
   * Obtém a carteira da equipe IA a partir do career_state ou inicializa com segurança
   */
  async getOrCreateAiWallet(params: {
    career: CareerRecord
    careerState: CareerStateRecord
    teamId: string
    initialCash?: number
  }): Promise<{ wallet: AiTeamWallet; wasInitialized: boolean }> {
    const { career, careerState, teamId, initialCash } = params
    const seasonYear = career.current_year || 2026

    const ledger = (careerState.contracts_ledger || {}) as ContractsLedger & {
      aiWallets?: Record<string, AiTeamWallet>
    }

    if (ledger.aiWallets && ledger.aiWallets[teamId]) {
      const existing = ledger.aiWallets[teamId]
      // Compatibilidade de virada de temporada
      if (existing.seasonYear !== seasonYear) {
        existing.seasonYear = seasonYear
        existing.emergencyFundingCount = 0 // reseta cota anual de aporte
        existing.financialStatus = evaluateAiFinancialStatus(existing)
      }
      return { wallet: existing, wasInitialized: false }
    }

    // Inicialização cuidadosa para saves antigos / nova equipe IA
    const newWallet = createDefaultAiWallet({
      teamId,
      careerId: career.id,
      seasonYear,
      initialCash,
    })

    const updatedWallets = {
      ...(ledger.aiWallets || {}),
      [teamId]: newWallet,
    }

    const updatedLedger = {
      ...ledger,
      aiWallets: updatedWallets,
    }

    // Persistir em career_state se tivermos ID
    if (careerState.id && pb.authStore.record?.id) {
      try {
        await pb.collection('career_state').update(careerState.id, {
          contracts_ledger: updatedLedger,
        })
      } catch (err) {
        console.warn('Aviso ao persistir carteira da IA no career_state:', err)
      }
    }

    return { wallet: newWallet, wasInitialized: true }
  },

  /**
   * Salva a carteira atualizada de uma equipe IA no contracts_ledger
   */
  async saveAiWallet(
    careerState: CareerStateRecord,
    wallet: AiTeamWallet,
  ): Promise<CareerStateRecord> {
    const ledger = (careerState.contracts_ledger || {}) as ContractsLedger & {
      aiWallets?: Record<string, AiTeamWallet>
    }

    const updatedWallets = {
      ...(ledger.aiWallets || {}),
      [wallet.teamId]: wallet,
    }

    const updatedLedger = {
      ...ledger,
      aiWallets: updatedWallets,
    }

    const updatedState: CareerStateRecord = {
      ...careerState,
      contracts_ledger: updatedLedger,
    }

    if (careerState.id && pb.authStore.record?.id) {
      try {
        await pb.collection('career_state').update(careerState.id, {
          contracts_ledger: updatedLedger,
        })
      } catch (err) {
        console.warn('Aviso ao persistir carteira IA:', err)
      }
    }

    return updatedState
  },

  /**
   * Processa transição anual de temporada para todas as carteiras IA
   * Se a equipe estiver em FAILED/ADMINISTRATION, executa reestruturação profunda
   */
  processSeasonTransitionForAiWallets(params: {
    wallets: Record<string, AiTeamWallet>
    newSeasonYear: number
  }): Record<string, AiTeamWallet> {
    const { wallets, newSeasonYear } = params
    const result: Record<string, AiTeamWallet> = {}

    for (const [teamId, wallet] of Object.entries(wallets)) {
      if (wallet.underAdministration || wallet.financialStatus === 'FAILED') {
        // Reestruturação profunda na virada de temporada:
        // Aporte de saneamento, corte profundo de dívidas e saída do regime de emergência
        result[teamId] = {
          ...wallet,
          seasonYear: newSeasonYear,
          cashBalance: 10_000_000, // Capital de reconstrução
          debt: Math.round(wallet.debt * 0.3), // Haircut de 70% nas dívidas em reestruturação
          availableCredit: Math.max(0, wallet.creditLimit - Math.round(wallet.debt * 0.3)),
          financialStatus: 'RECOVERY',
          underAdministration: false,
          emergencyFundingCount: 0,
          discretionarySpendingBlocked: true,
          recoveryState: {
            inRecovery: true,
            roundsInRecovery: 0,
            healthyConsecutiveRounds: 0,
            targetCashBalance: 15_000_000,
            restructuringActionsApplied: [
              `RESTRUCTURING_TRANSITION_${newSeasonYear}`,
              'DEBT_HAIRCUT_70_PCT',
              'BUDGET_RECALIBRATION',
            ],
          },
        }
      } else {
        // Equipe normal / em recuperação: reseta contadores de temporada e preserva saldo e dívida
        result[teamId] = {
          ...wallet,
          seasonYear: newSeasonYear,
          emergencyFundingCount: 0,
          financialStatus: evaluateAiFinancialStatus({
            ...wallet,
            seasonYear: newSeasonYear,
          }),
        }
      }
    }

    return result
  },
}
