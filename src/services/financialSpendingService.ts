/**
 * financialSpendingService.ts — APEX GP Manager 2.0 (FIN-01B2B)
 *
 * Serviço canônico de autorização e controle de gastos com dívidas pendentes.
 *
 * Regra central:
 * Uma equipe não pode ignorar dívidas vencidas para realizar novos investimentos opcionais,
 * mas também não pode ficar impossibilitada de participar do campeonato.
 * Consequências reais nas decisões de investimento, sem bloqueio indiscriminado.
 *
 * Utiliza EXCLUSIVAMENTE estruturas financeiras e de dívida canônicas existentes:
 * - FinancialDebtObligation em contracts_ledger.debts
 * - calculateEffectiveAvailableCash (respeitando reservas e piso protegido)
 * - validateFinancialOperation (teto regulamentar de gastos / cost cap)
 * - Paridade estrita Jogador x IA (sem vantagens ocultas ou recursos mágicos)
 */

import type { CareerRecord, CareerStateRecord, FinancialDebtObligation } from '@/services/career'
import {
  calculateEffectiveAvailableCash,
  type CashProtectionPolicy,
} from '@/services/rookieQuotaDebtLiquidationService'
import { validateFinancialOperation, type FinancialCheckResult } from '@/data/ruleset'

export type ExpenseNature = 'OPERATIONAL_ESSENTIAL' | 'DISCRETIONARY' | 'AMBIGUOUS'

export interface ExpenseClassification {
  nature: ExpenseNature
  actionType: string
  label: string
  description: string
  requiresUserConfirmation?: boolean
}

/**
 * Classificação canônica das despesas financeiras existentes no APEX GP Manager 2.0.
 *
 * - Operacionais essenciais: obrigações contratuais existentes, participação nas corridas,
 *   operações obrigatórias, reparos indispensáveis à continuidade esportiva.
 * - Discricionárias: novos projetos opcionais de P&D, upgrades de instalações, contratações facultativas,
 *   investimentos extraordinários e aquisições extras não essenciais.
 * - Ambíguas: registradas explicitamente para não alterar arbitrariamente regras existentes
 *   (ex.: substituição de componente de emergência vs troca preventiva).
 */
export const EXPENSE_CLASSIFICATIONS: Record<string, ExpenseClassification> = {
  // Discricionárias (P&D, Instalações, Bônus opcionais, PU extra)
  RD_PROJECT_STARTED: {
    nature: 'DISCRETIONARY',
    actionType: 'RD_PROJECT_STARTED',
    label: 'Projeto de P&D',
    description: 'Novo projeto de Pesquisa & Desenvolvimento opcional para melhoria do carro.',
  },
  RD_PROPOSE: {
    nature: 'DISCRETIONARY',
    actionType: 'RD_PROPOSE',
    label: 'Proposta de P&D',
    description: 'Reserva orçamentária para proposta de projeto de P&D.',
  },
  FACILITY_UPGRADED: {
    nature: 'DISCRETIONARY',
    actionType: 'FACILITY_UPGRADED',
    label: 'Upgrade de Instalação',
    description: 'Melhoria de infraestrutura não essencial da sede da equipe.',
  },
  FACILITY_UPGRADE_RESERVE: {
    nature: 'DISCRETIONARY',
    actionType: 'FACILITY_UPGRADE_RESERVE',
    label: 'Reserva de Instalação',
    description: 'Reserva de recursos para obra de ampliação de instalações.',
  },
  POWER_UNIT_ACQUISITION: {
    nature: 'DISCRETIONARY',
    actionType: 'POWER_UNIT_ACQUISITION',
    label: 'Aquisição de PU Extra',
    description: 'Compra de nova unidade de potência além do pool inicial regulamentar.',
  },
  EXTRA_POWER_UNIT: {
    nature: 'DISCRETIONARY',
    actionType: 'EXTRA_POWER_UNIT',
    label: 'Power Unit Adicional (Art. 28.3)',
    description:
      'Aquisição e taxa financeira de Unidade de Potência física adicional além da cota.',
  },
  CAR_COMPONENT_REPLACEMENT: {
    nature: 'OPERATIONAL_ESSENTIAL',
    actionType: 'CAR_COMPONENT_REPLACEMENT',
    label: 'Substituição de Componente Físico (Assoalho / Difusor)',
    description:
      'Taxa operacional de fabricação/instalação de novo conjunto físico de assoalho ou difusor.',
  },
  SIGNING_BONUS_PAID: {
    nature: 'DISCRETIONARY',
    actionType: 'SIGNING_BONUS_PAID',
    label: 'Bônus de Assinatura de Piloto',
    description: 'Pagamento facultativo de bônus imediato na contratação de novos pilotos.',
  },
  ACADEMY_TRAINING_EXPENSE: {
    nature: 'DISCRETIONARY',
    actionType: 'ACADEMY_TRAINING_EXPENSE',
    label: 'Treinamento de Piloto da Academia',
    description:
      'Investimento em programa de formação técnica ou física de jovem piloto da Academia.',
  },
  SUPERLICENCE_ISSUANCE_FEE: {
    nature: 'DISCRETIONARY',
    actionType: 'SUPERLICENCE_ISSUANCE_FEE',
    label: 'Taxa Regulamentar de Superlicença FIA',
    description:
      'Taxa regulamentar mandatória para emissão e habilitação definitiva de Superlicença FIA de piloto elegível.',
  },

  // Operacionais Essenciais (Participação esportiva, contratos e manutenção básica)
  DRIVER_CONTRACT_SALARY: {
    nature: 'OPERATIONAL_ESSENTIAL',
    actionType: 'DRIVER_CONTRACT_SALARY',
    label: 'Salário de Pilotos Titulares',
    description: 'Obrigação contratual indispensável para manutenção da dupla de pilotos.',
  },
  ENGINE_SUPPLIER_ANNUAL: {
    nature: 'OPERATIONAL_ESSENTIAL',
    actionType: 'ENGINE_SUPPLIER_ANNUAL',
    label: 'Fornecimento de Motores',
    description: 'Contrato essencial de fornecimento de unidades motrizes para a temporada.',
  },
  RACE_OPERATIONS_EXPENSE: {
    nature: 'OPERATIONAL_ESSENTIAL',
    actionType: 'RACE_OPERATIONS_EXPENSE',
    label: 'Operações de Corrida',
    description: 'Logística, combustível, pneus e taxas mandatórias de inscrição em GP.',
  },
  TEAM_OPERATIONS: {
    nature: 'OPERATIONAL_ESSENTIAL',
    actionType: 'TEAM_OPERATIONS',
    label: 'Operações da Equipe',
    description: 'Custos estruturais de administração, estrutura técnica, TI e energia (REC-04).',
  },
  RACE_LOGISTICS: {
    nature: 'OPERATIONAL_ESSENTIAL',
    actionType: 'RACE_LOGISTICS',
    label: 'Logística de Corrida',
    description: 'Transporte, viagens, montagem, freight e paddock por evento oficial (REC-04).',
  },
  FACILITY_MAINTENANCE: {
    nature: 'OPERATIONAL_ESSENTIAL',
    actionType: 'FACILITY_MAINTENANCE',
    label: 'Manutenção de Instalações',
    description: 'Manutenção predial e estrutural da sede da equipe (REC-04).',
  },
  RND_OPERATIONS: {
    nature: 'OPERATIONAL_ESSENTIAL',
    actionType: 'RND_OPERATIONS',
    label: 'Operação Estrutural de P&D',
    description: 'Custo contínuo de manutenção da engenharia e laboratórios de P&D (REC-04).',
  },

  // Ambíguas / Contextuais
  COMPONENT_REPAIR: {
    nature: 'AMBIGUOUS',
    actionType: 'COMPONENT_REPAIR',
    label: 'Revisão / Reparo Mecânico',
    description:
      'Manutenção de peças mecânicas: indispensável à continuidade esportiva se o componente estiver crítico, ou discricionário se for melhoria puramente preventiva.',
    requiresUserConfirmation: true,
  },
  DRIVER_CONTRACT_RENEWAL: {
    nature: 'AMBIGUOUS',
    actionType: 'DRIVER_CONTRACT_RENEWAL',
    label: 'Renovação Contratual',
    description:
      'Pode representar manutenção obrigatória do quadro de pilotos ou investimento facultativo em reajuste salarial.',
    requiresUserConfirmation: true,
  },
}

/**
 * Consulta a classificação de uma ação financeira.
 * Se não mapeada explicitamente, despesas de P&D/instalações/bônus assumem discricionário,
 * enquanto despesas de corrida/salários assumem essenciais.
 */
export function classifyExpenseCategory(actionType: string): ExpenseClassification {
  const direct = EXPENSE_CLASSIFICATIONS[actionType]
  if (direct) return direct

  const normalized = actionType.toUpperCase()
  if (
    normalized.includes('RD_') ||
    normalized.includes('FACILITY') ||
    normalized.includes('BONUS') ||
    normalized.includes('UPGRADE') ||
    normalized.includes('INVESTMENT') ||
    normalized.includes('SUPERLICENCE')
  ) {
    return {
      nature: 'DISCRETIONARY',
      actionType,
      label: 'Investimento Opcional',
      description: 'Despesa facultativa/discricionária sujeita à prioridade de dívidas.',
    }
  }

  if (
    normalized.includes('SALARY') ||
    normalized.includes('ENGINE_SUPPLIER') ||
    normalized.includes('ENTRY_FEE') ||
    normalized.includes('LOGISTICS')
  ) {
    return {
      nature: 'OPERATIONAL_ESSENTIAL',
      actionType,
      label: 'Operação Essencial',
      description: 'Obrigação operacional essencial para continuidade esportiva.',
    }
  }

  // Desconhecido ou ambíguo
  return {
    nature: 'AMBIGUOUS',
    actionType,
    label: 'Despesa Não Classificada',
    description: 'Classificação financeira ambígua.',
    requiresUserConfirmation: true,
  }
}

export interface FinancialAuthorizationParams {
  career: CareerRecord
  careerState: CareerStateRecord
  cost: number
  actionType: string
  teamId?: string
  isAiTeam?: boolean
  protectionPolicy?: CashProtectionPolicy
  countsAgainstCostCap?: boolean
  costCapStrict?: boolean
  /**
   * Forçar natureza explícita para categorias ambíguas (ex: reparo de emergência indispensável)
   */
  explicitNature?: ExpenseNature
}

export interface FinancialAuthorizationResult {
  allowed: boolean
  nature: ExpenseNature
  actionType: string
  reason?: string
  cost: number
  currentCash: number
  pendingDebtUsd: number
  committedReservesUsd: number
  cashFloorUsd: number
  operationalProtectionUsd: number
  effectiveAvailableCashUsd: number
  surplusAfterDebtUsd: number
  costCapCheck: FinancialCheckResult['costCapCheck']
  cashPassed: boolean
  costCapPassed: boolean
  debtPriorityPassed: boolean
  isAiTeam: boolean
  pendingDebtsCount: number
}

/**
 * Ponto canônico de autorização de despesas (FIN-01B2B).
 *
 * Regras:
 * 1. Consulta o saldo de dívidas pendentes da equipe no contracts_ledger.debts.
 * 2. Consulta caixa efetivamente disponível, reservas e piso protegido.
 * 3. Se houver dívidas vencidas e a despesa for discricionária:
 *    - Os recursos disponíveis devem ser prioritariamente destinados à quitação das dívidas.
 *    - A despesa só é autorizada se o caixa livre restante APÓS provisionar as dívidas for suficiente.
 *    - Bloqueio com mensagem dinâmica informativa.
 * 4. Despesas operacionais essenciais:
 *    - Não sofrem bloqueio adicional por dívida pendente (a equipe não é impedida de correr).
 *    - Mantêm apenas as restrições normais de caixa disponível e cost cap.
 * 5. Equipes da IA e do Jogador passam rigorosamente pelas mesmas regras.
 */
export function authorizeFinancialExpense(
  params: FinancialAuthorizationParams,
): FinancialAuthorizationResult {
  const {
    career,
    careerState,
    cost,
    actionType,
    isAiTeam = false,
    protectionPolicy,
    countsAgainstCostCap = true,
    costCapStrict = true,
    explicitNature,
  } = params

  const targetTeamId = params.teamId || career.managed_team_id

  // 1. Identificar a natureza da despesa
  const classification = classifyExpenseCategory(actionType)
  const nature: ExpenseNature = explicitNature || classification.nature

  // 2. Consultar dívidas pendentes da equipe
  const allDebts: FinancialDebtObligation[] = careerState.contracts_ledger?.debts || []
  const teamPendingDebts = allDebts.filter((d) => {
    const isTargetTeam = d.teamId === targetTeamId || !d.teamId
    const remaining =
      d.remainingDebtUsd ?? Math.max(0, d.originalAmountUsd - (d.paidAmountUsd || 0))
    const isNotPaid = d.status !== 'PAID' && d.status !== 'SETTLED'
    return isTargetTeam && remaining > 0 && isNotPaid
  })

  const pendingDebtUsd = teamPendingDebts.reduce((sum, d) => {
    const rem = d.remainingDebtUsd ?? Math.max(0, d.originalAmountUsd - (d.paidAmountUsd || 0))
    return sum + rem
  }, 0)

  // 3. Consultar disponibilidade de caixa, reservas e piso protegido
  const currentCash = careerState.cash_balance ?? 0
  const reservedCash = careerState.reserved_cash ?? 0

  const { effectiveAvailableCash, committedReserves, operationalProtection, cashFloor } =
    calculateEffectiveAvailableCash({
      cashBalance: currentCash,
      reservedCash,
      protectionPolicy,
    })

  // 4. Verificação de teto regulamentar (Cost Cap)
  const frozenBudget = Number(career.rules_frozen?.financialCapAmount || 135_000_000)
  const costCapBudget = Number(careerState.cost_cap_budget || frozenBudget)
  const costCapSpent = Number(careerState.cost_cap_spent || 0)
  const reservedCostCap = Number(careerState.reserved_cost_cap || 0)

  const costCapCheck = validateFinancialOperation({
    cost,
    currentCash,
    costCapSpent,
    costCapBudget,
    costCapStrict,
    reservedCash,
    reservedCostCap,
    countsAgainstCostCap,
  }).costCapCheck

  const costCapPassed = costCapCheck.passed

  // 5. Verificação de caixa básico
  const cashPassed = effectiveAvailableCash >= cost

  // 6. Verificação de prioridade de dívidas para despesas discricionárias
  let debtPriorityPassed = true
  let surplusAfterDebtUsd = effectiveAvailableCash - pendingDebtUsd
  let reason: string | undefined

  if (nature === 'DISCRETIONARY' && pendingDebtUsd > 0) {
    // Para realizar uma nova despesa discricionária, o caixa livre deve suportar
    // a liquidação prioritária das dívidas vencidas mais o novo gasto.
    surplusAfterDebtUsd = effectiveAvailableCash - pendingDebtUsd
    debtPriorityPassed = surplusAfterDebtUsd >= cost

    if (!debtPriorityPassed) {
      const debtFormatted = pendingDebtUsd.toLocaleString('pt-BR')
      const cashFormatted = effectiveAvailableCash.toLocaleString('pt-BR')
      const costFormatted = cost.toLocaleString('pt-BR')
      reason = `Investimento não autorizado. A equipe possui US$ ${debtFormatted} em obrigações financeiras pendentes e não dispõe de caixa livre suficiente para esta operação (custo: US$ ${costFormatted}, disponível livre: US$ ${cashFormatted}).`
    }
  } else if (!cashPassed) {
    const costFormatted = (cost / 1_000_000).toFixed(2)
    const availFormatted = (effectiveAvailableCash / 1_000_000).toFixed(2)
    reason = `Saldo em caixa insuficiente: requer US$ ${costFormatted}M, disponível US$ ${availFormatted}M.`
  } else if (!costCapPassed) {
    reason = `Bloqueio de Teto de Gastos (INV-04): a operação totalizaria US$ ${(
      costCapCheck.projectedSpent / 1_000_000
    ).toFixed(2)}M, excedendo o teto anual de US$ ${(costCapBudget / 1_000_000).toFixed(0)}M.`
  }

  const allowed = cashPassed && costCapPassed && debtPriorityPassed

  return {
    allowed,
    nature,
    actionType,
    reason,
    cost,
    currentCash,
    pendingDebtUsd,
    committedReservesUsd: committedReserves,
    cashFloorUsd: cashFloor,
    operationalProtectionUsd: operationalProtection,
    effectiveAvailableCashUsd: effectiveAvailableCash,
    surplusAfterDebtUsd,
    costCapCheck,
    cashPassed,
    costCapPassed,
    debtPriorityPassed,
    isAiTeam,
    pendingDebtsCount: teamPendingDebts.length,
  }
}
