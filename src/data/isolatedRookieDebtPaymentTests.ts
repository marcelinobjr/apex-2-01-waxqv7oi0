/**
 * isolatedRookieDebtPaymentTests.ts — ROOKIE-FP-QUOTA-FIN-01B2A
 *
 * Suíte de Testes Canônica e Isolada para Liquidação de Dívidas com Receitas Futuras:
 * Cenários PAY-01 a PAY-08 + Regressão Obrigatória DEBT-01 a DEBT-06.
 */

import type {
  CareerRecord,
  CareerStateRecord,
  CareerReceiptRecord,
  FinancialDebtObligation,
} from '@/services/career'
import {
  liquidateRookieDebtsWithRevenue,
  calculateEffectiveAvailableCash,
  LiquidatedRevenueEvent,
  CashProtectionPolicy,
  DebtLiquidationSummaryResult,
} from '@/services/rookieQuotaDebtLiquidationService'
import {
  executeRookieDebtTestSuite,
  RookieDebtAcceptanceReport,
} from '@/data/isolatedRookieDebtTests'

export interface RookieDebtPaymentScenarioResult {
  scenarioId: string
  scenarioName: string
  passed: boolean
  details: string
  metrics?: Record<string, unknown>
}

export interface RookieDebtPaymentAcceptanceReport {
  suiteName: string
  version: string
  timestamp: string
  passed: boolean
  checksPassed: number
  totalChecks: number
  scenarios: RookieDebtPaymentScenarioResult[]
  samplePaymentResult?: {
    careerId: string
    scenarioId: string
    revenueAmountUsd: number
    paymentAmountUsd: number
    debtRemainingUsd: number
    cashFinalUsd: number
    status: string
  }
  debtRegressionReport?: RookieDebtAcceptanceReport
}

/**
 * Simulador estrito do sistema financeiro canônico para liquidação de dívidas
 */
export class StrictDebtLiquidationFinancialSystem {
  cashBalance: number
  costCapSpent: number
  costCapBudget: number
  receipts: CareerReceiptRecord[] = []

  constructor(initialCash: number, initialCapSpent = 0, capBudget = 135_000_000) {
    this.cashBalance = initialCash
    this.costCapSpent = initialCapSpent
    this.costCapBudget = capBudget
  }

  async executeOperation(params: {
    careerId: string
    idempotencyKey: string
    actionType: string
    cost: number
    income: number
    countsAgainstCostCap?: boolean
    description?: string
    metadata?: Record<string, unknown>
  }): Promise<{
    state: { cash_balance: number }
    receipt: CareerReceiptRecord
    idempotentReplayed: boolean
  }> {
    const existing = this.receipts.find((r) => r.idempotency_key === params.idempotencyKey)
    if (existing) {
      return {
        state: { cash_balance: this.cashBalance },
        receipt: existing,
        idempotentReplayed: true,
      }
    }

    if (params.cost > this.cashBalance) {
      throw new Error(`INV-05: Saldo de caixa insuficiente (${this.cashBalance} < ${params.cost})`)
    }

    this.cashBalance = this.cashBalance - (params.cost || 0) + (params.income || 0)
    if (params.countsAgainstCostCap) {
      this.costCapSpent += params.cost || 0
    }

    const receipt: CareerReceiptRecord = {
      id: `rcpt_pay_${params.idempotencyKey}`,
      career_id: params.careerId,
      user_id: 'user_qa_debt_pay',
      action_type: params.actionType,
      idempotency_key: params.idempotencyKey,
      status: 'EXECUTED',
      payload: {
        cost: params.cost,
        income: params.income,
        newCash: this.cashBalance,
        countsAgainstCostCap: params.countsAgainstCostCap,
        metadata: params.metadata,
      },
      created: new Date().toISOString(),
      updated: new Date().toISOString(),
    }
    this.receipts.push(receipt)

    return {
      state: { cash_balance: this.cashBalance },
      receipt,
      idempotentReplayed: false,
    }
  }
}

/**
 * Constrói uma fixture isolada de carreira para testes de liquidação
 */
export function buildLiquidationMockCareer(params: {
  careerId: string
  teamId?: string
  teamName?: string
  currentYear?: number
  cashBalance: number
  reservedCash?: number
  debts?: FinancialDebtObligation[]
}): { career: CareerRecord; careerState: CareerStateRecord } {
  const teamId = params.teamId || 'team_11'
  const teamName = params.teamName || 'Scuderia Ferrari HP'
  const currentYear = params.currentYear || 2027

  const career: CareerRecord = {
    id: params.careerId,
    user_id: 'user_qa_debt_pay',
    name: `Carreira Liquidação ${params.careerId}`,
    initial_year: 2026,
    current_year: currentYear,
    universe_type: '22',
    manager_archetype_id: 'arch_01',
    managed_team_id: teamId,
    managed_team_power_factor: 100,
    master_seed: 'SEED_LIQ_01',
    rules_frozen: {
      rulesetVersion: '2026.1',
      financialCapAmount: 135_000_000,
      financialCapStrict: true,
      scoringSystem: 'FIA_2026',
      pointsForFastestLap: true,
      engineFreeze: false,
      freeToPlayDoesNotAlterPhysics: true,
      minWeightKg: 798,
      rookieMaxAge: 22,
      rookieFpFineUsd: 100_000,
    },
    teams_config_frozen: [
      {
        teamId,
        teamName,
        teamCode: 'FER',
        powerFactor: 100,
        driver1Id: 'driver_0001',
        driver2Id: 'driver_0002',
        engineId: 'eng_01',
      },
    ],
  }

  const careerState: CareerStateRecord = {
    id: `state_${params.careerId}`,
    career_id: params.careerId,
    user_id: 'user_qa_debt_pay',
    cash_balance: params.cashBalance,
    cost_cap_budget: 135_000_000,
    cost_cap_spent: 0,
    reserved_cash: params.reservedCash || 0,
    reserved_cost_cap: 0,
    team_morale: 80,
    sponsor_income_annual: 70_000_000,
    contracts_ledger: {
      driver1: { driverId: 'driver_0001', salaryAnnual: 10_000_000, durationYears: 1 },
      driver2: { driverId: 'driver_0002', salaryAnnual: 8_000_000, durationYears: 1 },
      engineSupplier: { engineId: 'eng_01', costAnnual: 15_000_000, durationYears: 1 },
      debts: params.debts ? [...params.debts] : [],
    },
    facilities_state: {},
    created: new Date().toISOString(),
    updated: new Date().toISOString(),
  }

  return { career, careerState }
}

/**
 * Executa a suíte de testes PAY-01 a PAY-08 e roda a regressão DEBT-01 a DEBT-06
 */
export async function executeRookieDebtPaymentTestSuite(): Promise<RookieDebtPaymentAcceptanceReport> {
  const scenarios: RookieDebtPaymentScenarioResult[] = []
  let checksPassed = 0
  let totalChecks = 0

  const register = (
    id: string,
    name: string,
    passed: boolean,
    details: string,
    metrics?: Record<string, unknown>,
  ) => {
    totalChecks++
    if (passed) checksPassed++
    scenarios.push({
      scenarioId: id,
      scenarioName: name,
      passed,
      details,
      metrics,
    })
  }

  let samplePaymentResult: RookieDebtPaymentAcceptanceReport['samplePaymentResult']

  // =========================================================================
  // PAY-01: Exemplo Obrigatório da Seção 5 (Liquidação Parcial)
  // Caixa existente: US$ 100.000
  // Dívida de novatos: US$ 400.000
  // Nova receita liquidada: US$ 250.000 (caixa total após recebimento = US$ 350.000)
  // Proteção: caixa protegido de US$ 100.000 (minimumFloorUsd = 100.000)
  // Disponibilidade efetiva: US$ 250.000
  // Resultado esperado:
  // - Pagamento da dívida: US$ 250.000
  // - Dívida restante: US$ 150.000
  // - Caixa final: US$ 100.000
  // - Status: PARTIALLY_PAID
  // =========================================================================
  {
    const initialDebt: FinancialDebtObligation = {
      id: 'DEBT_ROOKIE_2026_FER',
      careerId: 'PAY_01',
      originSeasonYear: 2026,
      targetSeasonYear: 2027,
      teamId: 'team_11',
      teamName: 'Scuderia Ferrari HP',
      category: 'ROOKIE_QUOTA_FINE',
      originalAmountUsd: 400_000,
      paidAmountUsd: 0,
      remainingDebtUsd: 400_000,
      status: 'TRANSFERRED',
      countsAgainstCostCap: false,
      idempotencyKey: 'ROOKIE_QUOTA_FINE_PAY_01_2026_team_11',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    }

    // Caixa existente US$ 100.000 + Nova receita liquidada US$ 250.000 = US$ 350.000
    const startingCash = 100_000
    const revenueAmount = 250_000
    const postRevenueCash = startingCash + revenueAmount // 350_000

    const { career, careerState } = buildLiquidationMockCareer({
      careerId: 'PAY_01',
      cashBalance: postRevenueCash,
      debts: [initialDebt],
    })

    const finSys = new StrictDebtLiquidationFinancialSystem(postRevenueCash)
    const revenueEvent: LiquidatedRevenueEvent = {
      eventId: 'REV_SPONSOR_Q1_2027',
      actionType: 'SPONSOR_PAYMENT_LIQUIDATED',
      amountUsd: revenueAmount,
      isProjected: false,
      description: 'Receita liquidada de patrocínio Q1 2027',
    }

    // Configura proteção de caixa existente de US$ 100.000 para que exatamente US$ 250.000 fiquem livres
    const protectionPolicy: CashProtectionPolicy = {
      minimumCashFloorUsd: 100_000,
    }

    const result = await liquidateRookieDebtsWithRevenue({
      career,
      careerState,
      revenueEvent,
      protectionPolicy,
      financialService: finSys,
    })

    const debtInLedger = careerState.contracts_ledger?.debts?.[0]
    const c1_paymentExact = result.totalPaidInThisRunUsd === 250_000
    const c2_remainingExact =
      result.totalDebtAmountAfterUsd === 150_000 && debtInLedger?.remainingDebtUsd === 150_000
    const c3_finalCashExact =
      result.finalCashBalanceUsd === 100_000 && finSys.cashBalance === 100_000
    const c4_statusPartiallyPaid =
      debtInLedger?.status === 'PARTIALLY_PAID' && result.status === 'PARTIALLY_LIQUIDATED'
    const c5_singleReceiptCreated =
      finSys.receipts.length === 1 &&
      finSys.receipts[0].action_type === 'ROOKIE_QUOTA_FINE_DEBT_PAYMENT'
    const c6_originYearPreserved = debtInLedger?.originSeasonYear === 2026

    const passed =
      c1_paymentExact &&
      c2_remainingExact &&
      c3_finalCashExact &&
      c4_statusPartiallyPaid &&
      c5_singleReceiptCreated &&
      c6_originYearPreserved

    samplePaymentResult = {
      careerId: career.id,
      scenarioId: 'PAY-01',
      revenueAmountUsd: revenueAmount,
      paymentAmountUsd: result.totalPaidInThisRunUsd,
      debtRemainingUsd: result.totalDebtAmountAfterUsd,
      cashFinalUsd: result.finalCashBalanceUsd,
      status: debtInLedger?.status || 'UNKNOWN',
    }

    register(
      'PAY-01',
      'Exemplo obrigatório: receita US$ 250k liquidada, dívida US$ 400k, proteção US$ 100k -> Pagamento US$ 250k, restante US$ 150k, caixa US$ 100k, PARTIALLY_PAID',
      passed,
      passed
        ? `APROVADO: Pagamento parcial de US$ ${result.totalPaidInThisRunUsd.toLocaleString('pt-BR')}. Dívida restante: US$ ${result.totalDebtAmountAfterUsd.toLocaleString('pt-BR')}. Caixa final preservado: US$ ${result.finalCashBalanceUsd.toLocaleString('pt-BR')}. Status: PARTIALLY_PAID. Recibo emitido sem consumir cost cap.`
        : `REPROVADO: c1_pay=${c1_paymentExact}, c2_rem=${c2_remainingExact}, c3_cash=${c3_finalCashExact}, c4_status=${c4_statusPartiallyPaid}, c5_rcpt=${c5_singleReceiptCreated}, c6_year=${c6_originYearPreserved}`,
      {
        paid: result.totalPaidInThisRunUsd,
        remaining: result.totalDebtAmountAfterUsd,
        cashFinal: result.finalCashBalanceUsd,
        status: debtInLedger?.status,
        receiptsCount: finSys.receipts.length,
      },
    )
  }

  // =========================================================================
  // PAY-02: Liquidação Integral (Receita suficiente para quitar)
  // Dívida: US$ 300.000
  // Receita liquidada: US$ 500.000
  // Caixa anterior: US$ 50.000
  // Disponível após receita: US$ 550.000
  // Resultado:
  // - Debitar exatamente US$ 300.000
  // - Dívida restante: US$ 0
  // - Status: PAID (a obrigação quitada NÃO é apagada do ledger)
  // - Caixa final: US$ 250.000
  // - Histórico e comprovantes preservados integralmente
  // =========================================================================
  {
    const initialDebt: FinancialDebtObligation = {
      id: 'DEBT_ROOKIE_2026_PAY02',
      careerId: 'PAY_02',
      originSeasonYear: 2026,
      targetSeasonYear: 2027,
      teamId: 'team_11',
      teamName: 'Scuderia Ferrari HP',
      category: 'ROOKIE_QUOTA_FINE',
      originalAmountUsd: 300_000,
      paidAmountUsd: 0,
      remainingDebtUsd: 300_000,
      status: 'TRANSFERRED',
      countsAgainstCostCap: false,
      idempotencyKey: 'ROOKIE_QUOTA_FINE_PAY_02_2026_team_11',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    }

    const startingCash = 50_000
    const revenueAmount = 500_000
    const postRevenueCash = startingCash + revenueAmount // 550_000

    const { career, careerState } = buildLiquidationMockCareer({
      careerId: 'PAY_02',
      cashBalance: postRevenueCash,
      debts: [initialDebt],
    })

    const finSys = new StrictDebtLiquidationFinancialSystem(postRevenueCash)
    const revenueEvent: LiquidatedRevenueEvent = {
      eventId: 'REV_PRIZE_MONEY_2027_01',
      actionType: 'FIA_PRIZE_MONEY_LIQUIDATED',
      amountUsd: revenueAmount,
      isProjected: false,
      description: 'Premiação FIA oficial liquidada',
    }

    const result = await liquidateRookieDebtsWithRevenue({
      career,
      careerState,
      revenueEvent,
      financialService: finSys,
    })

    const debtsInLedger = careerState.contracts_ledger?.debts || []
    const debtInLedger = debtsInLedger[0]

    const c1_paymentExact = result.totalPaidInThisRunUsd === 300_000
    const c2_remainingZero =
      result.totalDebtAmountAfterUsd === 0 && debtInLedger?.remainingDebtUsd === 0
    const c3_statusPaid = debtInLedger?.status === 'PAID' && result.status === 'FULLY_LIQUIDATED'
    const c4_obligationPreservedNotDeleted = debtsInLedger.length === 1 && Boolean(debtInLedger)
    const c5_finalCashExact =
      result.finalCashBalanceUsd === 250_000 && finSys.cashBalance === 250_000
    const c6_historyPreserved =
      debtInLedger?.originalAmountUsd === 300_000 &&
      debtInLedger?.paidAmountUsd === 300_000 &&
      (debtInLedger?.paymentReceiptIds?.length || 0) >= 1

    const passed =
      c1_paymentExact &&
      c2_remainingZero &&
      c3_statusPaid &&
      c4_obligationPreservedNotDeleted &&
      c5_finalCashExact &&
      c6_historyPreserved

    register(
      'PAY-02',
      'Liquidação integral: receita US$ 500k suficiente -> Dívida zerada (US$ 0), status PAID, obrigação não apagada, caixa US$ 250k',
      passed,
      passed
        ? `APROVADO: Débito de exatamente US$ ${result.totalPaidInThisRunUsd.toLocaleString('pt-BR')}. Dívida restante zerada (US$ 0). Status marcado como PAID. Obrigação mantida no ledger com histórico completo de pagamentos e recibos canônicos. Caixa final: US$ ${result.finalCashBalanceUsd.toLocaleString('pt-BR')}.`
        : `REPROVADO: c1_pay=${c1_paymentExact}, c2_zero=${c2_remainingZero}, c3_status=${c3_statusPaid}, c4_notDeleted=${c4_obligationPreservedNotDeleted}, c5_cash=${c5_finalCashExact}, c6_hist=${c6_historyPreserved}`,
      {
        paid: result.totalPaidInThisRunUsd,
        remaining: result.totalDebtAmountAfterUsd,
        cashFinal: result.finalCashBalanceUsd,
        status: debtInLedger?.status,
        debtsInLedgerCount: debtsInLedger.length,
      },
    )
  }

  // =========================================================================
  // PAY-03: Receita Prevista Não Recebida (isProjected: true)
  // Regra 4: Somente receitas efetivamente recebidas e contabilizadas disponibilizam recursos.
  // Receitas previstas não podem liquidar dívidas.
  // Resultado:
  // - Nenhum pagamento realizado
  // - Nenhum débito em caixa
  // - Dívida mantida integralmente
  // - Status da obrigação inalterado
  // =========================================================================
  {
    const initialDebt: FinancialDebtObligation = {
      id: 'DEBT_ROOKIE_2026_PAY03',
      careerId: 'PAY_03',
      originSeasonYear: 2026,
      targetSeasonYear: 2027,
      teamId: 'team_11',
      teamName: 'Scuderia Ferrari HP',
      category: 'ROOKIE_QUOTA_FINE',
      originalAmountUsd: 400_000,
      paidAmountUsd: 0,
      remainingDebtUsd: 400_000,
      status: 'TRANSFERRED',
      countsAgainstCostCap: false,
      idempotencyKey: 'ROOKIE_QUOTA_FINE_PAY_03_2026_team_11',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    }

    const startingCash = 200_000
    const { career, careerState } = buildLiquidationMockCareer({
      careerId: 'PAY_03',
      cashBalance: startingCash,
      debts: [initialDebt],
    })

    const finSys = new StrictDebtLiquidationFinancialSystem(startingCash)
    const projectedRevenueEvent: LiquidatedRevenueEvent = {
      eventId: 'REV_ESTIMATED_END_SEASON_PRIZE',
      actionType: 'PROJECTED_PRIZE_MONEY',
      amountUsd: 1_000_000,
      isProjected: true, // PREVISTA / PROJETADA
      description: 'Estimativa de premiação de construtores ao fim do campeonato',
    }

    const result = await liquidateRookieDebtsWithRevenue({
      career,
      careerState,
      revenueEvent: projectedRevenueEvent,
      financialService: finSys,
    })

    const debtInLedger = careerState.contracts_ledger?.debts?.[0]
    const c1_zeroPaid = result.totalPaidInThisRunUsd === 0
    const c2_debtUnchanged =
      result.totalDebtAmountAfterUsd === 400_000 && debtInLedger?.remainingDebtUsd === 400_000
    const c3_cashUnchanged =
      result.finalCashBalanceUsd === startingCash && finSys.cashBalance === startingCash
    const c4_noReceipts = finSys.receipts.length === 0
    const c5_statusSkipped = result.status === 'REVENUE_PROJECTED_SKIPPED'
    const c6_debtStatusIntact = debtInLedger?.status === 'TRANSFERRED'

    const passed =
      c1_zeroPaid &&
      c2_debtUnchanged &&
      c3_cashUnchanged &&
      c4_noReceipts &&
      c5_statusSkipped &&
      c6_debtStatusIntact

    register(
      'PAY-03',
      'Receita prevista (isProjected: true) -> Nenhum pagamento, dívida e caixa inalterados',
      passed,
      passed
        ? `APROVADO: Receita prevista de US$ 1.000.000 foi corretamente ignorada. Zero pagamentos. Dívida mantida em US$ ${debtInLedger?.remainingDebtUsd.toLocaleString('pt-BR')}. Caixa inalterado em US$ ${result.finalCashBalanceUsd.toLocaleString('pt-BR')}. Nenhum débito executado.`
        : `REPROVADO: c1_zeroPaid=${c1_zeroPaid}, c2_debt=${c2_debtUnchanged}, c3_cash=${c3_cashUnchanged}, c4_noRcpt=${c4_noReceipts}, c5_skip=${c5_statusSkipped}, c6_status=${c6_debtStatusIntact}`,
      {
        totalPaid: result.totalPaidInThisRunUsd,
        remainingDebt: result.totalDebtAmountAfterUsd,
        receiptsCount: finSys.receipts.length,
        status: result.status,
      },
    )
  }

  // =========================================================================
  // PAY-04: Caixa sem Disponibilidade Livre (Reservas protegidas e piso mínimo)
  // Caixa total: US$ 300.000
  // Reservas comprometidas (reserved_cash): US$ 200.000
  // Piso mínimo configurado: US$ 100.000
  // Disponibilidade livre efetiva: US$ 300k - (200k + 100k) = US$ 0
  // Nova receita liquidada: US$ 0 (ou receita já alocada a reservas)
  // Resultado:
  // - Nenhum pagamento de dívida
  // - Caixa e reservas preservados integralmente
  // - Saldo devedor permanece intacto
  // =========================================================================
  {
    const initialDebt: FinancialDebtObligation = {
      id: 'DEBT_ROOKIE_2026_PAY04',
      careerId: 'PAY_04',
      originSeasonYear: 2026,
      targetSeasonYear: 2027,
      teamId: 'team_11',
      teamName: 'Scuderia Ferrari HP',
      category: 'ROOKIE_QUOTA_FINE',
      originalAmountUsd: 400_000,
      paidAmountUsd: 0,
      remainingDebtUsd: 400_000,
      status: 'TRANSFERRED',
      countsAgainstCostCap: false,
      idempotencyKey: 'ROOKIE_QUOTA_FINE_PAY_04_2026_team_11',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    }

    const startingCash = 300_000
    const reservedCash = 200_000
    const { career, careerState } = buildLiquidationMockCareer({
      careerId: 'PAY_04',
      cashBalance: startingCash,
      reservedCash,
      debts: [initialDebt],
    })

    const finSys = new StrictDebtLiquidationFinancialSystem(startingCash)
    const revenueEvent: LiquidatedRevenueEvent = {
      eventId: 'REV_SMALL_COMMERCIAL',
      actionType: 'COMMERCIAL_ACTIVITY_LIQUIDATED',
      amountUsd: 50_000,
      isProjected: false,
      description: 'Receita comercial menor liquidada',
    }

    const protectionPolicy: CashProtectionPolicy = {
      minimumCashFloorUsd: 100_000,
      protectedOperationalBufferUsd: 0,
    }

    // Calcula a disponibilidade antes
    const availability = calculateEffectiveAvailableCash({
      cashBalance: startingCash,
      reservedCash,
      protectionPolicy,
    })

    const result = await liquidateRookieDebtsWithRevenue({
      career,
      careerState,
      revenueEvent,
      protectionPolicy,
      financialService: finSys,
    })

    const debtInLedger = careerState.contracts_ledger?.debts?.[0]
    const c1_zeroAvailable = availability.effectiveAvailableCash === 0
    const c2_zeroPaid = result.totalPaidInThisRunUsd === 0
    const c3_debtIntact =
      result.totalDebtAmountAfterUsd === 400_000 && debtInLedger?.remainingDebtUsd === 400_000
    const c4_cashPreserved =
      result.finalCashBalanceUsd === startingCash && finSys.cashBalance === startingCash
    const c5_reservedCashPreserved = careerState.reserved_cash === 200_000
    const c6_noReceipts = finSys.receipts.length === 0
    const c7_statusNoFunds = result.status === 'NO_AVAILABLE_FUNDS'

    const passed =
      c1_zeroAvailable &&
      c2_zeroPaid &&
      c3_debtIntact &&
      c4_cashPreserved &&
      c5_reservedCashPreserved &&
      c6_noReceipts &&
      c7_statusNoFunds

    register(
      'PAY-04',
      'Caixa sem disponibilidade livre (reservas e piso mínimo protegidos) -> Dívida preservada, nenhum débito',
      passed,
      passed
        ? `APROVADO: Disponibilidade livre aferida em US$ 0 (Caixa: US$ 300k, Reservas: US$ 200k, Piso Mínimo: US$ 100k). Dívida de US$ 400.000 preservada. Zero débitos em caixa. Proteções de caixa e reservas integralmente respeitadas.`
        : `REPROVADO: c1_avail=${c1_zeroAvailable}, c2_zeroPaid=${c2_zeroPaid}, c3_debt=${c3_debtIntact}, c4_cash=${c4_cashPreserved}, c5_res=${c5_reservedCashPreserved}, c6_noRcpt=${c6_noReceipts}, c7_status=${c7_statusNoFunds}`,
      {
        effectiveAvailableCash: availability.effectiveAvailableCash,
        totalPaid: result.totalPaidInThisRunUsd,
        remainingDebt: result.totalDebtAmountAfterUsd,
        cashFinal: result.finalCashBalanceUsd,
        status: result.status,
      },
    )
  }

  // =========================================================================
  // PAY-05: Idempotência Estrita — Mesmo evento de receita reprocessado 10 vezes
  // Regra de Idempotência:
  // - O mesmo evento financeiro processado dez vezes consecutivas gera pagamento ÚNICO
  // - As 9 chamadas subsequentes são identificadas como já processadas (idempotentReplayed)
  // - O saldo em caixa e a dívida são debitados exatamente uma única vez
  // =========================================================================
  {
    const initialDebt: FinancialDebtObligation = {
      id: 'DEBT_ROOKIE_2026_PAY05',
      careerId: 'PAY_05',
      originSeasonYear: 2026,
      targetSeasonYear: 2027,
      teamId: 'team_11',
      teamName: 'Scuderia Ferrari HP',
      category: 'ROOKIE_QUOTA_FINE',
      originalAmountUsd: 400_000,
      paidAmountUsd: 0,
      remainingDebtUsd: 400_000,
      status: 'TRANSFERRED',
      countsAgainstCostCap: false,
      idempotencyKey: 'ROOKIE_QUOTA_FINE_PAY_05_2026_team_11',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    }

    const startingCash = 500_000
    const { career, careerState } = buildLiquidationMockCareer({
      careerId: 'PAY_05',
      cashBalance: startingCash,
      debts: [initialDebt],
    })

    const finSys = new StrictDebtLiquidationFinancialSystem(startingCash)
    const revenueEvent: LiquidatedRevenueEvent = {
      eventId: 'REV_ANNUAL_SPONSOR_2027_STRICT',
      actionType: 'SPONSOR_PAYMENT_LIQUIDATED',
      amountUsd: 250_000,
      isProjected: false,
      description: 'Patrocínio recebido',
    }

    const runs: DebtLiquidationSummaryResult[] = []
    for (let i = 1; i <= 10; i++) {
      const res = await liquidateRookieDebtsWithRevenue({
        career,
        careerState,
        revenueEvent,
        financialService: finSys,
      })
      runs.push(res)
    }

    const firstRun = runs[0]
    const subsequentRuns = runs.slice(1)
    const debtInLedger = careerState.contracts_ledger?.debts?.[0]

    const c1_firstRunPaid = firstRun.totalPaidInThisRunUsd === 400_000
    const c2_singleReceiptInFinSys = finSys.receipts.length === 1
    const c3_cashDebitedOnlyOnce =
      finSys.cashBalance === 100_000 && careerState.cash_balance === 100_000
    const c4_subsequentZeroPaid = subsequentRuns.every((r) => r.totalPaidInThisRunUsd === 0)
    const c5_subsequentMarkedReplayed = subsequentRuns.every(
      (r) => r.status === 'ALREADY_PROCESSED' || r.processedDebts.every((p) => p.alreadyProcessed),
    )
    const c6_debtZeroOnce =
      debtInLedger?.remainingDebtUsd === 0 && debtInLedger?.paidAmountUsd === 400_000

    const passed =
      c1_firstRunPaid &&
      c2_singleReceiptInFinSys &&
      c3_cashDebitedOnlyOnce &&
      c4_subsequentZeroPaid &&
      c5_subsequentMarkedReplayed &&
      c6_debtZeroOnce

    register(
      'PAY-05',
      'Idempotência estrita: mesmo evento reprocessado 10 vezes gera pagamento único, caixa e dívida intactos',
      passed,
      passed
        ? `APROVADO: 10 execuções repetidas da mesma receita geraram exatamente 1 recibo financeiro (receipts.length=1). Caixa debitado 1 única vez para US$ ${finSys.cashBalance.toLocaleString('pt-BR')}. As 9 repetições retornaram alreadyProcessed=true com 0 novos débitos.`
        : `REPROVADO: c1_first=${c1_firstRunPaid}, c2_rcpt=${c2_singleReceiptInFinSys}, c3_cash=${c3_cashDebitedOnlyOnce}, c4_subPaidZero=${c4_subsequentZeroPaid}, c5_replay=${c5_subsequentMarkedReplayed}, c6_debt=${c6_debtZeroOnce}`,
      {
        receiptsCount: finSys.receipts.length,
        finalCash: finSys.cashBalance,
        remainingDebt: debtInLedger?.remainingDebtUsd,
      },
    )
  }

  // =========================================================================
  // PAY-06: Recarregamento após Pagamento Parcial
  // Simula persistência no contracts_ledger e recarregamento da carreira:
  // - Após pagamento parcial (US$ 250k de US$ 400k), salva no estado
  // - Recarrega do JSON (simulate reload)
  // - Valida que caixa, saldo devedor restante (US$ 150k), status e histórico
  //   permanecem estritamente preservados
  // =========================================================================
  {
    const initialDebt: FinancialDebtObligation = {
      id: 'DEBT_ROOKIE_2026_PAY06',
      careerId: 'PAY_06',
      originSeasonYear: 2026,
      targetSeasonYear: 2027,
      teamId: 'team_11',
      teamName: 'Scuderia Ferrari HP',
      category: 'ROOKIE_QUOTA_FINE',
      originalAmountUsd: 400_000,
      paidAmountUsd: 0,
      remainingDebtUsd: 400_000,
      status: 'TRANSFERRED',
      countsAgainstCostCap: false,
      idempotencyKey: 'ROOKIE_QUOTA_FINE_PAY_06_2026_team_11',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    }

    const startingCash = 350_000
    const { career, careerState } = buildLiquidationMockCareer({
      careerId: 'PAY_06',
      cashBalance: startingCash,
      debts: [initialDebt],
    })

    const finSys = new StrictDebtLiquidationFinancialSystem(startingCash)
    const revenueEvent: LiquidatedRevenueEvent = {
      eventId: 'REV_PAY_06_PARTIAL',
      actionType: 'SPONSOR_PAYMENT_LIQUIDATED',
      amountUsd: 250_000,
      isProjected: false,
    }

    await liquidateRookieDebtsWithRevenue({
      career,
      careerState,
      revenueEvent,
      protectionPolicy: { minimumCashFloorUsd: 100_000 },
      financialService: finSys,
    })

    // Simula ciclo real de serialização JSON e recarregamento
    const serialized = JSON.stringify(careerState)
    const reloadedState = JSON.parse(serialized) as CareerStateRecord

    const reloadedDebts = reloadedState.contracts_ledger?.debts || []
    const reloadedDebt = reloadedDebts[0]

    const c1_debtPersisted = reloadedDebts.length === 1 && Boolean(reloadedDebt)
    const c2_remainingPreserved = reloadedDebt?.remainingDebtUsd === 150_000
    const c3_paidPreserved = reloadedDebt?.paidAmountUsd === 250_000
    const c4_statusPreserved = reloadedDebt?.status === 'PARTIALLY_PAID'
    const c5_cashPreserved = reloadedState.cash_balance === 100_000
    const c6_originSeasonPreserved = reloadedDebt?.originSeasonYear === 2026
    const c7_receiptsLinked = (reloadedDebt?.paymentReceiptIds?.length || 0) >= 1

    const passed =
      c1_debtPersisted &&
      c2_remainingPreserved &&
      c3_paidPreserved &&
      c4_statusPreserved &&
      c5_cashPreserved &&
      c6_originSeasonPreserved &&
      c7_receiptsLinked

    register(
      'PAY-06',
      'Recarregamento após pagamento parcial: caixa, saldo devedor restante (US$ 150k) e recibos preservados',
      passed,
      passed
        ? `APROVADO: Recarregamento do contracts_ledger confirmou dívida restante de US$ ${reloadedDebt?.remainingDebtUsd.toLocaleString('pt-BR')}, pago de US$ ${reloadedDebt?.paidAmountUsd.toLocaleString('pt-BR')}, status PARTIALLY_PAID e caixa em US$ ${reloadedState.cash_balance.toLocaleString('pt-BR')}. Identificador e recibos intactos.`
        : `REPROVADO: c1_pers=${c1_debtPersisted}, c2_rem=${c2_remainingPreserved}, c3_paid=${c3_paidPreserved}, c4_status=${c4_statusPreserved}, c5_cash=${c5_cashPreserved}, c6_year=${c6_originSeasonPreserved}, c7_rcpts=${c7_receiptsLinked}`,
      {
        reloadedRemaining: reloadedDebt?.remainingDebtUsd,
        reloadedPaid: reloadedDebt?.paidAmountUsd,
        reloadedCash: reloadedState.cash_balance,
        status: reloadedDebt?.status,
      },
    )
  }

  // =========================================================================
  // PAY-07: Isolamento Entre Equipes com Dívidas
  // Duas equipes com dívidas:
  // - Equipe Alpha recebe receita liquidada e paga sua dívida
  // - Equipe Beta não recebe receita (ou pertence a outra equipe)
  // - Nenhuma contaminação ou débito cruzado entre equipes
  // =========================================================================
  {
    const debtAlpha: FinancialDebtObligation = {
      id: 'DEBT_ALPHA_2026',
      careerId: 'PAY_07_ALPHA',
      originSeasonYear: 2026,
      targetSeasonYear: 2027,
      teamId: 'team_alpha',
      teamName: 'Alpha Racing Team',
      category: 'ROOKIE_QUOTA_FINE',
      originalAmountUsd: 400_000,
      paidAmountUsd: 0,
      remainingDebtUsd: 400_000,
      status: 'TRANSFERRED',
      countsAgainstCostCap: false,
      idempotencyKey: 'ROOKIE_QUOTA_FINE_ALPHA_2026',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    }

    const debtBeta: FinancialDebtObligation = {
      id: 'DEBT_BETA_2026',
      careerId: 'PAY_07_BETA',
      originSeasonYear: 2026,
      targetSeasonYear: 2027,
      teamId: 'team_beta',
      teamName: 'Beta Motorsport',
      category: 'ROOKIE_QUOTA_FINE',
      originalAmountUsd: 300_000,
      paidAmountUsd: 0,
      remainingDebtUsd: 300_000,
      status: 'TRANSFERRED',
      countsAgainstCostCap: false,
      idempotencyKey: 'ROOKIE_QUOTA_FINE_BETA_2026',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    }

    const { career: careerAlpha, careerState: stateAlpha } = buildLiquidationMockCareer({
      careerId: 'PAY_07_ALPHA',
      teamId: 'team_alpha',
      teamName: 'Alpha Racing Team',
      cashBalance: 500_000,
      debts: [debtAlpha],
    })

    const { career: careerBeta, careerState: stateBeta } = buildLiquidationMockCareer({
      careerId: 'PAY_07_BETA',
      teamId: 'team_beta',
      teamName: 'Beta Motorsport',
      cashBalance: 500_000,
      debts: [debtBeta],
    })

    const finSysAlpha = new StrictDebtLiquidationFinancialSystem(500_000)
    const finSysBeta = new StrictDebtLiquidationFinancialSystem(500_000)

    const revenueEventAlpha: LiquidatedRevenueEvent = {
      eventId: 'REV_ALPHA_PRIZE_2027',
      actionType: 'FIA_PRIZE_MONEY_LIQUIDATED',
      amountUsd: 400_000,
      isProjected: false,
    }

    // Executa liquidação somente para Alpha
    await liquidateRookieDebtsWithRevenue({
      career: careerAlpha,
      careerState: stateAlpha,
      revenueEvent: revenueEventAlpha,
      teamId: 'team_alpha',
      financialService: finSysAlpha,
    })

    const debtInAlpha = stateAlpha.contracts_ledger?.debts?.[0]
    const debtInBeta = stateBeta.contracts_ledger?.debts?.[0]

    const c1_alphaPaidInFull = debtInAlpha?.remainingDebtUsd === 0 && debtInAlpha?.status === 'PAID'
    const c2_alphaCashDebited =
      finSysAlpha.cashBalance === 100_000 && stateAlpha.cash_balance === 100_000
    const c3_betaUntouched =
      debtInBeta?.remainingDebtUsd === 300_000 && debtInBeta?.status === 'TRANSFERRED'
    const c4_betaCashUntouched =
      finSysBeta.cashBalance === 500_000 && stateBeta.cash_balance === 500_000
    const c5_betaNoReceipts = finSysBeta.receipts.length === 0

    const passed =
      c1_alphaPaidInFull &&
      c2_alphaCashDebited &&
      c3_betaUntouched &&
      c4_betaCashUntouched &&
      c5_betaNoReceipts

    register(
      'PAY-07',
      'Isolamento entre equipes: liquidação de Alpha não causa débito ou alteração na dívida de Beta',
      passed,
      passed
        ? `APROVADO: Equipe Alpha liquidou sua dívida integralmente (US$ 400k, caixa final US$ 100k, status PAID). Equipe Beta permaneceu 100% inalterada (dívida US$ 300k, caixa US$ 500k, zero recibos emitidos). Nenhuma interferência cruzada.`
        : `REPROVADO: c1_alphaPaid=${c1_alphaPaidInFull}, c2_alphaCash=${c2_alphaCashDebited}, c3_betaDebt=${c3_betaUntouched}, c4_betaCash=${c4_betaCashUntouched}, c5_betaNoRcpt=${c5_betaNoReceipts}`,
      {
        alphaRemaining: debtInAlpha?.remainingDebtUsd,
        betaRemaining: debtInBeta?.remainingDebtUsd,
        alphaCash: finSysAlpha.cashBalance,
        betaCash: finSysBeta.cashBalance,
      },
    )
  }

  // =========================================================================
  // PAY-08: Pagamento de Obrigação Excluída do Cost Cap
  // Regra 8: A liquidação não representa nova multa ou despesa elegível no cost cap.
  // - O pagamento de dívida deduz o saldo em caixa (cash_balance)
  // - O teto de gastos (cost_cap_spent) permanece ESTRITAMENTE inalterado (delta = US$ 0)
  // =========================================================================
  {
    const initialDebt: FinancialDebtObligation = {
      id: 'DEBT_ROOKIE_2026_PAY08',
      careerId: 'PAY_08',
      originSeasonYear: 2026,
      targetSeasonYear: 2027,
      teamId: 'team_11',
      teamName: 'Scuderia Ferrari HP',
      category: 'ROOKIE_QUOTA_FINE',
      originalAmountUsd: 400_000,
      paidAmountUsd: 0,
      remainingDebtUsd: 400_000,
      status: 'TRANSFERRED',
      countsAgainstCostCap: false,
      idempotencyKey: 'ROOKIE_QUOTA_FINE_PAY_08_2026_team_11',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    }

    const startingCash = 500_000
    const startingCostCapSpent = 45_000_000
    const { career, careerState } = buildLiquidationMockCareer({
      careerId: 'PAY_08',
      cashBalance: startingCash,
      debts: [initialDebt],
    })
    careerState.cost_cap_spent = startingCostCapSpent

    const finSys = new StrictDebtLiquidationFinancialSystem(startingCash, startingCostCapSpent)
    const revenueEvent: LiquidatedRevenueEvent = {
      eventId: 'REV_PAY_08_CAP_TEST',
      actionType: 'SPONSOR_PAYMENT_LIQUIDATED',
      amountUsd: 400_000,
      isProjected: false,
    }

    await liquidateRookieDebtsWithRevenue({
      career,
      careerState,
      revenueEvent,
      financialService: finSys,
    })

    const receipt = finSys.receipts[0]
    const c1_cashDebited = finSys.cashBalance === 100_000 && careerState.cash_balance === 100_000
    const c2_capSpentUnchanged =
      finSys.costCapSpent === startingCostCapSpent &&
      careerState.cost_cap_spent === startingCostCapSpent
    const c3_receiptCapFlagFalse = receipt?.payload?.countsAgainstCostCap === false
    const c4_debtPaidInFull = careerState.contracts_ledger?.debts?.[0]?.status === 'PAID'

    const passed =
      c1_cashDebited && c2_capSpentUnchanged && c3_receiptCapFlagFalse && c4_debtPaidInFull

    register(
      'PAY-08',
      'Isenção do teto regulamentar: liquidação de dívida deduz caixa mas mantém teto de gastos inalterado (delta cost cap = US$ 0)',
      passed,
      passed
        ? `APROVADO: Pagamento de US$ 400.000 deduziu o caixa de US$ 500k para US$ 100k, mantendo o gasto acumulado no teto regulamentar idêntico em US$ ${(startingCostCapSpent / 1_000_000).toFixed(1)}M (countsAgainstCostCap=false no recibo).`
        : `REPROVADO: c1_cashDebited=${c1_cashDebited}, c2_capUnchanged=${c2_capSpentUnchanged}, c3_receiptCapFalse=${c3_receiptCapFlagFalse}, c4_debtPaid=${c4_debtPaidInFull}`,
      {
        initialCapSpent: startingCostCapSpent,
        finalCapSpent: finSys.costCapSpent,
        receiptCountsAgainstCostCap: receipt?.payload?.countsAgainstCostCap,
      },
    )
  }

  // =========================================================================
  // CENÁRIO FINB-01 (FIN-02B1): Falha na Fronteira de Liquidação e Recuperação
  // =========================================================================
  const finb01Suite = await (await import('./isolatedFin02B1Tests')).executeFin02B1TestSuite()
  for (const scn of finb01Suite.scenarios) {
    register(scn.code, scn.title, scn.passed, scn.message, scn.details)
  }

  // =========================================================================
  // CENÁRIOS CONC-01 a CONC-04 (FIN-02B2): Concorrência e Proteção Simultânea
  // =========================================================================
  const finb02Suite = await (await import('./isolatedFin02B2Tests')).executeFin02B2TestSuite()
  for (const scn of finb02Suite.scenarios) {
    register(scn.code, scn.title, scn.passed, scn.message, scn.details)
  }

  // =========================================================================
  // REGRESSÕES OBRIGATÓRIAS: DEBT-01 a DEBT-06
  // =========================================================================
  const debtRegressionReport = await executeRookieDebtTestSuite()

  const allPayPassed = scenarios.every((s) => s.passed)
  const allDebtPassed = debtRegressionReport.passed

  return {
    suiteName: 'ROOKIE-FP-QUOTA-FIN-01B2A-QA (Liquidação de Dívidas com Receitas Futuras)',
    version: 'v0.0.169',
    timestamp: new Date().toISOString(),
    passed: allPayPassed && allDebtPassed,
    checksPassed,
    totalChecks,
    scenarios,
    samplePaymentResult,
    debtRegressionReport,
  }
}
