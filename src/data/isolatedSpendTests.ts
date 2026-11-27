/**
 * APEX GP Manager 2.0 — isolatedSpendTests.ts
 *
 * Suíte de Testes Isolados de Controle de Gastos com Dívidas Pendentes (FIN-01B2B)
 * Cenários SPEND-01 a SPEND-08:
 * - SPEND-01: Dívida pendente e ausência de caixa livre bloqueiam despesa opcional (P&D / Instalações).
 * - SPEND-02: Obrigações operacionais essenciais preservam seu fluxo autorizado.
 * - SPEND-03: Equipe sem dívida pode investir conforme caixa e cost cap.
 * - SPEND-04: Receita confirmada respeita prioridade de liquidação antes de novo gasto opcional.
 * - SPEND-05: Dívidas antigas preservam a prioridade existente.
 * - SPEND-06: Operação repetida não gera compromisso ou débito duplicado (idempotência).
 * - SPEND-07: Pagamento de dívida e investimento concorrentes não consomem os mesmos recursos (AsyncBarrier).
 * - SPEND-08: Equipes humanas e IA seguem a mesma política, com isolamento entre carreiras.
 */

import type { CareerRecord, CareerStateRecord, FinancialDebtObligation } from '@/services/career'
import {
  authorizeFinancialExpense,
  classifyExpenseCategory,
  EXPENSE_CLASSIFICATIONS,
} from '@/services/financialSpendingService'
import {
  liquidateRookieDebtsWithRevenue,
  LiquidatedRevenueEvent,
  CashProtectionPolicy,
} from '@/services/rookieQuotaDebtLiquidationService'
import { IsolatedSeasonTransitionAdapter } from '@/services/isolatedTransitionPersistenceAdapter'
import { buildLiquidationMockCareer } from './isolatedRookieDebtPaymentTests'
import { AsyncBarrier } from './isolatedFin02B2Tests'

export interface SpendScenarioResult {
  code: string
  title: string
  passed: boolean
  message: string
  details?: Record<string, unknown>
}

export interface SpendTestSuiteReport {
  suiteName: string
  version: string
  timestamp: string
  passed: boolean
  checksPassed: number
  totalChecks: number
  scenarios: SpendScenarioResult[]
  details: {
    spend01: {
      blocked: boolean
      reason?: string
      pendingDebtUsd: number
    }
    spend02: {
      essentialAllowed: boolean
      essentialCostUsd: number
    }
    spend03: {
      investAllowed: boolean
      investCostUsd: number
    }
    spend04: {
      liquidatedAmountUsd: number
      postLiquidationAuthAllowed: boolean
    }
    spend05: {
      oldestDebtPrioritized: boolean
    }
    spend06: {
      idempotenceMaintained: boolean
      totalDebits: number
    }
    spend07: {
      barrierInterleavingsObserved: number
      concurrencyProtected: boolean
      finalCashUsd: number
    }
    spend08: {
      aiPolicyEqual: boolean
      crossCareerIsolation: boolean
    }
  }
}

export async function executeSpendTestSuite(): Promise<SpendTestSuiteReport> {
  const scenarios: SpendScenarioResult[] = []

  // Helper de registro de cenário
  function register(
    code: string,
    title: string,
    passed: boolean,
    message: string,
    details?: Record<string, unknown>,
  ) {
    scenarios.push({ code, title, passed, message, details })
  }

  const ORIGIN_YEAR = 2026
  const CURRENT_YEAR = 2027

  // =========================================================================
  // SPEND-01: Dívida pendente e ausência de caixa livre bloqueiam despesa opcional
  // =========================================================================
  // Equipe com dívida de US$ 150.000, caixa de US$ 200.000 e piso de US$ 100.000.
  // Caixa disponível livre = US$ 100.000 (200k - 100k piso).
  // Tentativa de projeto de P&D (opcional) de US$ 100.000.
  // Como a dívida é US$ 150.000, o superávit após dívida é negativo (-50.000).
  // Resultado obrigatório: BLOQUEADO com mensagem dinâmica indicando a dívida pendente.
  let spend01Details = { blocked: false, reason: '', pendingDebtUsd: 0 }
  {
    const debt: FinancialDebtObligation = {
      id: 'DEBT_SPEND01_2026',
      careerId: 'car_spend01',
      originSeasonYear: ORIGIN_YEAR,
      targetSeasonYear: CURRENT_YEAR,
      teamId: 'team_ferrari',
      teamName: 'Scuderia Ferrari HP',
      category: 'ROOKIE_QUOTA_FINE',
      originalAmountUsd: 150_000,
      paidAmountUsd: 0,
      remainingDebtUsd: 150_000,
      status: 'TRANSFERRED',
      paymentReceiptIds: [],
      countsAgainstCostCap: false,
      idempotencyKey: 'DEBT_SPEND01',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    }

    const { career, careerState } = buildLiquidationMockCareer({
      careerId: 'car_spend01',
      teamId: 'team_ferrari',
      teamName: 'Scuderia Ferrari HP',
      currentYear: CURRENT_YEAR,
      cashBalance: 200_000,
      debts: [debt],
    })

    const policy: CashProtectionPolicy = {
      minimumCashFloorUsd: 100_000,
      protectedOperationalBufferUsd: 0,
    }

    const authRes = authorizeFinancialExpense({
      career,
      careerState,
      cost: 100_000,
      actionType: 'RD_PROJECT_STARTED',
      protectionPolicy: policy,
    })

    const isBlocked = !authRes.allowed && !authRes.debtPriorityPassed
    const hasDynamicMessage = Boolean(
      authRes.reason &&
      authRes.reason.includes('150.000') &&
      authRes.reason.includes('obrigações financeiras pendentes'),
    )

    const passed = isBlocked && hasDynamicMessage
    spend01Details = {
      blocked: isBlocked,
      reason: authRes.reason || '',
      pendingDebtUsd: authRes.pendingDebtUsd,
    }

    register(
      'SPEND-01',
      'Dívida pendente e ausência de caixa livre bloqueiam despesa opcional',
      passed,
      passed
        ? `APROVADO: Despesa de P&D bloqueada com sucesso. Mensagem dinâmica: "${authRes.reason}"`
        : `FALHA: allowed=${authRes.allowed}, debtPriorityPassed=${authRes.debtPriorityPassed}, reason="${authRes.reason}"`,
      { authRes },
    )
  }

  // =========================================================================
  // SPEND-02: Obrigações operacionais essenciais preservam seu fluxo autorizado
  // =========================================================================
  // Mesma equipe com dívida pendente de US$ 150.000 e caixa livre de US$ 100.000.
  // Despesa operacional essencial (ex: taxa mandatória de corrida ou salários contratuais de US$ 80.000).
  // Resultado obrigatório: AUTORIZADO (a equipe não é impedida de correr nem paralisada).
  let spend02Details = { essentialAllowed: false, essentialCostUsd: 0 }
  {
    const debt: FinancialDebtObligation = {
      id: 'DEBT_SPEND02_2026',
      careerId: 'car_spend02',
      originSeasonYear: ORIGIN_YEAR,
      targetSeasonYear: CURRENT_YEAR,
      teamId: 'team_ferrari',
      teamName: 'Scuderia Ferrari HP',
      category: 'ROOKIE_QUOTA_FINE',
      originalAmountUsd: 150_000,
      paidAmountUsd: 0,
      remainingDebtUsd: 150_000,
      status: 'TRANSFERRED',
      paymentReceiptIds: [],
      countsAgainstCostCap: false,
      idempotencyKey: 'DEBT_SPEND02',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    }

    const { career, careerState } = buildLiquidationMockCareer({
      careerId: 'car_spend02',
      teamId: 'team_ferrari',
      teamName: 'Scuderia Ferrari HP',
      currentYear: CURRENT_YEAR,
      cashBalance: 200_000,
      debts: [debt],
    })

    const policy: CashProtectionPolicy = {
      minimumCashFloorUsd: 100_000,
      protectedOperationalBufferUsd: 0,
    }

    const authRes = authorizeFinancialExpense({
      career,
      careerState,
      cost: 80_000,
      actionType: 'RACE_OPERATIONS_EXPENSE',
      protectionPolicy: policy,
    })

    const passed = authRes.allowed && authRes.nature === 'OPERATIONAL_ESSENTIAL'
    spend02Details = {
      essentialAllowed: authRes.allowed,
      essentialCostUsd: 80_000,
    }

    register(
      'SPEND-02',
      'Obrigações operacionais essenciais preservam seu fluxo autorizado',
      passed,
      passed
        ? `APROVADO: Despesa operacional essencial (RACE_OPERATIONS_EXPENSE, US$ 80.000) autorizada normalmente sem bloqueio por dívida.`
        : `FALHA: allowed=${authRes.allowed}, nature=${authRes.nature}, reason="${authRes.reason}"`,
      { authRes },
    )
  }

  // =========================================================================
  // SPEND-03: Equipe sem dívida pode investir conforme caixa e cost cap
  // =========================================================================
  // Equipe com ZERO dívidas pendentes, caixa de US$ 5.000.000 e teto de gastos livre.
  // Projeto opcional de upgrade de instalação de US$ 2.000.000.
  // Resultado obrigatório: AUTORIZADO.
  let spend03Details = { investAllowed: false, investCostUsd: 0 }
  {
    const { career, careerState } = buildLiquidationMockCareer({
      careerId: 'car_spend03',
      teamId: 'team_ferrari',
      teamName: 'Scuderia Ferrari HP',
      currentYear: CURRENT_YEAR,
      cashBalance: 5_000_000,
      debts: [],
    })
    careerState.cost_cap_budget = 135_000_000
    careerState.cost_cap_spent = 50_000_000

    const policy: CashProtectionPolicy = {
      minimumCashFloorUsd: 500_000,
      protectedOperationalBufferUsd: 0,
    }

    const authRes = authorizeFinancialExpense({
      career,
      careerState,
      cost: 2_000_000,
      actionType: 'FACILITY_UPGRADED',
      protectionPolicy: policy,
    })

    const passed = authRes.allowed && authRes.pendingDebtUsd === 0
    spend03Details = {
      investAllowed: authRes.allowed,
      investCostUsd: 2_000_000,
    }

    register(
      'SPEND-03',
      'Equipe sem dívida pode investir conforme caixa e cost cap',
      passed,
      passed
        ? `APROVADO: Equipe sem pendências financeiras realizou upgrade de instalação de US$ 2M com sucesso.`
        : `FALHA: allowed=${authRes.allowed}, reason="${authRes.reason}"`,
      { authRes },
    )
  }

  // =========================================================================
  // SPEND-04: Receita confirmada respeita prioridade de liquidação antes de novo gasto opcional
  // =========================================================================
  // Equipe possui US$ 100.000 de caixa, piso de US$ 100.000 e dívida de US$ 150.000.
  // Caixa livre antes da receita = US$ 0 -> P&D de US$ 50.000 BLOQUEADO.
  // Confirmação de receita de patrocínio de US$ 200.000 -> caixa sobe para US$ 300.000.
  // Liquidação prioritária consome US$ 150.000 e quita a dívida integralmente -> caixa resta US$ 150.000.
  // Caixa livre após liquidação = US$ 50.000 (150k - 100k piso).
  // Agora o gasto de P&D de US$ 50.000 é AUTORIZADO.
  let spend04Details = { liquidatedAmountUsd: 0, postLiquidationAuthAllowed: false }
  {
    const debt: FinancialDebtObligation = {
      id: 'DEBT_SPEND04_2026',
      careerId: 'car_spend04',
      originSeasonYear: ORIGIN_YEAR,
      targetSeasonYear: CURRENT_YEAR,
      teamId: 'team_ferrari',
      teamName: 'Scuderia Ferrari HP',
      category: 'ROOKIE_QUOTA_FINE',
      originalAmountUsd: 150_000,
      paidAmountUsd: 0,
      remainingDebtUsd: 150_000,
      status: 'TRANSFERRED',
      paymentReceiptIds: [],
      countsAgainstCostCap: false,
      idempotencyKey: 'DEBT_SPEND04',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    }

    const { career, careerState } = buildLiquidationMockCareer({
      careerId: 'car_spend04',
      teamId: 'team_ferrari',
      teamName: 'Scuderia Ferrari HP',
      currentYear: CURRENT_YEAR,
      cashBalance: 100_000,
      debts: [debt],
    })

    const policy: CashProtectionPolicy = {
      minimumCashFloorUsd: 100_000,
      protectedOperationalBufferUsd: 0,
    }

    const adapter = new IsolatedSeasonTransitionAdapter('usr_spend04')
    adapter.seedCareer(career)
    adapter.seedCareerState(careerState)
    adapter.setCashProtectionPolicy(policy)

    // 1. Antes da receita: tentativa de investimento é rejeitada
    const authBefore = authorizeFinancialExpense({
      career,
      careerState,
      cost: 50_000,
      actionType: 'RD_PROJECT_STARTED',
      protectionPolicy: policy,
    })

    // 2. Credita receita de patrocínio de US$ 200.000
    await adapter.executeFinancialOperation({
      careerId: career.id,
      idempotencyKey: 'SPONSOR_SPEND04_REV',
      actionType: 'SPONSOR_ANNUAL_INCOME',
      cost: 0,
      income: 200_000,
      countsAgainstCostCap: false,
      description: 'Patrocínio recebido',
    })

    const stateWithRevenue = (await adapter.getCareerState(career.id))!

    // 3. Liquidação automática prioritária via rookieQuotaDebtLiquidationService
    const revEvent: LiquidatedRevenueEvent = {
      eventId: 'SPONSOR_SPEND04_REV',
      actionType: 'SPONSOR_ANNUAL_INCOME',
      amountUsd: 200_000,
      isProjected: false,
    }

    const liqRes = await liquidateRookieDebtsWithRevenue({
      career,
      careerState: stateWithRevenue,
      revenueEvent: revEvent,
      protectionPolicy: policy,
      financialService: {
        executeOperation: async (op: any) => {
          const res = await adapter.executeFinancialOperation(op)
          return {
            state: { cash_balance: res.state.cash_balance },
            receipt: res.receipt,
            idempotentReplayed: res.idempotentReplayed,
          }
        },
        executeFinancialOperation: (op: any) => adapter.executeFinancialOperation(op),
        updateCareerState: (id: string, ch: any) => adapter.updateCareerState(id, ch),
        getCareerState: (id: string) => adapter.getCareerState(id),
      },
    })

    const stateAfterLiq = (await adapter.getCareerState(career.id))!

    // 4. Após liquidação da dívida: autorização de gasto opcional agora é permitida
    const authAfter = authorizeFinancialExpense({
      career,
      careerState: stateAfterLiq,
      cost: 50_000,
      actionType: 'RD_PROJECT_STARTED',
      protectionPolicy: policy,
    })

    const c_beforeBlocked = !authBefore.allowed
    const c_debtFullyPaid =
      liqRes.status === 'FULLY_LIQUIDATED' && liqRes.totalPaidInThisRunUsd === 150_000
    const c_afterAllowed = authAfter.allowed && authAfter.pendingDebtUsd === 0
    const c_cashSufficient = stateAfterLiq.cash_balance === 150_000 // 100k + 200k - 150k

    const passed = c_beforeBlocked && c_debtFullyPaid && c_afterAllowed && c_cashSufficient
    spend04Details = {
      liquidatedAmountUsd: liqRes.totalPaidInThisRunUsd,
      postLiquidationAuthAllowed: authAfter.allowed,
    }

    register(
      'SPEND-04',
      'Receita confirmada respeita prioridade de liquidação antes de novo gasto opcional',
      passed,
      passed
        ? `APROVADO: Dívida de US$ 150.000 liquidada prioritariamente com receita de US$ 200.000. Saldo restante de caixa livre (US$ 50k) liberou investimento opcional subsequente.`
        : `FALHA: beforeBlocked=${c_beforeBlocked}, debtPaid=${c_debtFullyPaid}, afterAllowed=${c_afterAllowed}, cash=${stateAfterLiq.cash_balance}`,
      { authBefore, liqRes, authAfter, stateAfterLiq },
    )
  }

  // =========================================================================
  // SPEND-05: Dívidas antigas preservam a prioridade existente
  // =========================================================================
  // Duas dívidas na fila: Dívida A (origem 2025, residual US$ 100k) e Dívida B (origem 2026, residual US$ 100k).
  // Total de dívidas = US$ 200k.
  // Caixa disponível = US$ 150k (após piso).
  // Tentativa de gasto discricionário: bloqueado porque US$ 150k < US$ 200k.
  // Receita de US$ 100k liquida primeiro a mais antiga (2025).
  let spend05Details = { oldestDebtPrioritized: false }
  {
    const debtA: FinancialDebtObligation = {
      id: 'DEBT_SPEND05_OLD_2025',
      careerId: 'car_spend05',
      originSeasonYear: 2025,
      targetSeasonYear: CURRENT_YEAR,
      teamId: 'team_ferrari',
      teamName: 'Scuderia Ferrari HP',
      category: 'ROOKIE_QUOTA_FINE',
      originalAmountUsd: 100_000,
      paidAmountUsd: 0,
      remainingDebtUsd: 100_000,
      status: 'TRANSFERRED',
      paymentReceiptIds: [],
      countsAgainstCostCap: false,
      idempotencyKey: 'DEBT_SPEND05_OLD',
      createdAt: '2025-12-01T00:00:00.000Z',
      updatedAt: '2025-12-01T00:00:00.000Z',
    }

    const debtB: FinancialDebtObligation = {
      id: 'DEBT_SPEND05_NEW_2026',
      careerId: 'car_spend05',
      originSeasonYear: 2026,
      targetSeasonYear: CURRENT_YEAR,
      teamId: 'team_ferrari',
      teamName: 'Scuderia Ferrari HP',
      category: 'ROOKIE_QUOTA_FINE',
      originalAmountUsd: 100_000,
      paidAmountUsd: 0,
      remainingDebtUsd: 100_000,
      status: 'TRANSFERRED',
      paymentReceiptIds: [],
      countsAgainstCostCap: false,
      idempotencyKey: 'DEBT_SPEND05_NEW',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    }

    const { career, careerState } = buildLiquidationMockCareer({
      careerId: 'car_spend05',
      teamId: 'team_ferrari',
      teamName: 'Scuderia Ferrari HP',
      currentYear: CURRENT_YEAR,
      cashBalance: 250_000, // 250k - 100k piso = 150k livre
      debts: [debtB, debtA], // inseridas fora de ordem propositalmente
    })

    const policy: CashProtectionPolicy = {
      minimumCashFloorUsd: 100_000,
      protectedOperationalBufferUsd: 0,
    }

    const adapter = new IsolatedSeasonTransitionAdapter('usr_spend05')
    adapter.seedCareer(career)
    adapter.seedCareerState(careerState)
    adapter.setCashProtectionPolicy(policy)

    // Liquidação com receita de US$ 100k
    const revEvent: LiquidatedRevenueEvent = {
      eventId: 'REV_SPEND05',
      actionType: 'SPONSOR_ANNUAL_INCOME',
      amountUsd: 100_000,
      isProjected: false,
    }

    const liqRes = await liquidateRookieDebtsWithRevenue({
      career,
      careerState,
      revenueEvent: revEvent,
      protectionPolicy: policy,
      financialService: {
        executeOperation: async (op: any) => {
          const res = await adapter.executeFinancialOperation(op)
          return {
            state: { cash_balance: res.state.cash_balance },
            receipt: res.receipt,
            idempotentReplayed: res.idempotentReplayed,
          }
        },
        executeFinancialOperation: (op: any) => adapter.executeFinancialOperation(op),
        updateCareerState: (id: string, ch: any) => adapter.updateCareerState(id, ch),
        getCareerState: (id: string) => adapter.getCareerState(id),
      },
    })

    const finalState = (await adapter.getCareerState(career.id))!
    const finalDebts = finalState.contracts_ledger?.debts || []
    const updatedDebtA = finalDebts.find((d) => d.id === debtA.id)
    const updatedDebtB = finalDebts.find((d) => d.id === debtB.id)

    // A mais antiga (2025) deve ter sido quitada e a mais nova (2026) preservada intacta
    const c_oldestPaid = updatedDebtA?.remainingDebtUsd === 0 && updatedDebtA?.status === 'PAID'
    const c_newestPreserved = updatedDebtB?.remainingDebtUsd === 100_000

    const passed = Boolean(c_oldestPaid && c_newestPreserved)
    spend05Details = { oldestDebtPrioritized: passed }

    register(
      'SPEND-05',
      'Dívidas antigas preservam a prioridade existente',
      passed,
      passed
        ? `APROVADO: Dívida de 2025 (US$ 100k) liquidada com prioridade sobre a dívida de 2026 (US$ 100k mantida pendente).`
        : `FALHA: oldestPaid=${c_oldestPaid}, newestPreserved=${c_newestPreserved}`,
      { updatedDebtA, updatedDebtB, liqRes },
    )
  }

  // =========================================================================
  // SPEND-06: Operação repetida não gera compromisso ou débito duplicado (idempotência)
  // =========================================================================
  // Executa uma operação financeira autorizada 10 vezes com a mesma chave de idempotência.
  // Resultado obrigatório: exatamente 1 débito no caixa, 1 recibo no ledger, zero efeitos duplicados.
  let spend06Details = { idempotenceMaintained: false, totalDebits: 0 }
  {
    const adapter = new IsolatedSeasonTransitionAdapter('usr_spend06')
    const { career, careerState } = buildLiquidationMockCareer({
      careerId: 'car_spend06',
      teamId: 'team_ferrari',
      teamName: 'Scuderia Ferrari HP',
      currentYear: CURRENT_YEAR,
      cashBalance: 1_000_000,
      debts: [],
    })
    adapter.seedCareer(career)
    adapter.seedCareerState(careerState)

    const IDEMPOTENCY_KEY = 'SPEND06_IDEMP_OPERATION_KEY'
    const results = []

    for (let i = 0; i < 10; i++) {
      const res = await adapter.executeFinancialOperation({
        careerId: career.id,
        idempotencyKey: IDEMPOTENCY_KEY,
        actionType: 'POWER_UNIT_ACQUISITION',
        cost: 200_000,
        countsAgainstCostCap: true,
        description: 'Compra de PU com teste de idempotência',
      })
      results.push(res)
    }

    const finalState = (await adapter.getCareerState(career.id))!
    const allReceipts = adapter.getAllReceipts()
    const opReceipts = allReceipts.filter((r) => r.idempotency_key === IDEMPOTENCY_KEY)

    const c_singleDebit = finalState.cash_balance === 800_000 // 1.000.000 - 200.000
    const c_singleReceipt = opReceipts.length === 1
    const c_replaysAcknowledged = results.filter((r) => r.idempotentReplayed).length === 9

    const passed = c_singleDebit && c_singleReceipt && c_replaysAcknowledged
    spend06Details = {
      idempotenceMaintained: passed,
      totalDebits: 1_000_000 - finalState.cash_balance,
    }

    register(
      'SPEND-06',
      'Operação repetida não gera compromisso ou débito duplicado (idempotência)',
      passed,
      passed
        ? `APROVADO: 10 execuções idênticas resultaram em exatamente 1 débito de US$ 200.000, 1 recibo único e 9 replays confirmados.`
        : `FALHA: singleDebit=${c_singleDebit} (cash=${finalState.cash_balance}), singleReceipt=${c_singleReceipt}, replays=${c_replaysAcknowledged}`,
      { finalCash: finalState.cash_balance, opReceiptsCount: opReceipts.length },
    )
  }

  // =========================================================================
  // SPEND-07: Pagamento de dívida e investimento concorrentes não consomem os mesmos recursos (AsyncBarrier)
  // =========================================================================
  // Caixa livre disponível = US$ 200.000. Dívida = US$ 200.000.
  // Duas operações concorrentes simultâneas:
  // - Op A: Liquidação de dívida de US$ 200.000
  // - Op B: Investimento discricionário de US$ 150.000
  // Ambas suspensas na barreira assíncrona para interleaving real.
  // Resultado obrigatório: Os recursos não podem ser consumidos duas vezes; o caixa nunca fica negativo nem abaixo do piso protegido.
  let spend07Details = {
    barrierInterleavingsObserved: 0,
    concurrencyProtected: false,
    finalCashUsd: 0,
  }
  {
    const debt: FinancialDebtObligation = {
      id: 'DEBT_SPEND07_2026',
      careerId: 'car_spend07',
      originSeasonYear: ORIGIN_YEAR,
      targetSeasonYear: CURRENT_YEAR,
      teamId: 'team_ferrari',
      teamName: 'Scuderia Ferrari HP',
      category: 'ROOKIE_QUOTA_FINE',
      originalAmountUsd: 200_000,
      paidAmountUsd: 0,
      remainingDebtUsd: 200_000,
      status: 'TRANSFERRED',
      paymentReceiptIds: [],
      countsAgainstCostCap: false,
      idempotencyKey: 'DEBT_SPEND07',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    }

    const { career, careerState } = buildLiquidationMockCareer({
      careerId: 'car_spend07',
      teamId: 'team_ferrari',
      teamName: 'Scuderia Ferrari HP',
      currentYear: CURRENT_YEAR,
      cashBalance: 300_000, // 300k - 100k piso = 200k disponível
      debts: [debt],
    })

    const policy: CashProtectionPolicy = {
      minimumCashFloorUsd: 100_000,
      protectedOperationalBufferUsd: 0,
    }

    const adapter = new IsolatedSeasonTransitionAdapter('usr_spend07')
    adapter.seedCareer(career)
    adapter.seedCareerState(careerState)
    adapter.setCashProtectionPolicy(policy)

    const barrier = new AsyncBarrier(2)
    let barrierArrived = 0

    adapter.concurrencyBarrierHook = async () => {
      barrierArrived++
      await barrier.wait()
    }

    const financialServiceHelper = {
      executeOperation: async (op: any) => {
        const res = await adapter.executeFinancialOperation(op)
        return {
          state: { cash_balance: res.state.cash_balance },
          receipt: res.receipt,
          idempotentReplayed: res.idempotentReplayed,
        }
      },
      executeFinancialOperation: (op: any) => adapter.executeFinancialOperation(op),
      updateCareerState: (id: string, ch: any) => adapter.updateCareerState(id, ch),
      getCareerState: (id: string) => adapter.getCareerState(id),
      onConcurrencyBarrier: (pt: any, ctx: any) => adapter.onConcurrencyBarrier(pt, ctx),
    }

    // Executa simultaneamente
    const revEvent: LiquidatedRevenueEvent = {
      eventId: 'REV_SPEND07',
      actionType: 'SPONSOR_ANNUAL_INCOME',
      amountUsd: 200_000,
      isProjected: false,
    }

    const promiseLiq = liquidateRookieDebtsWithRevenue({
      career,
      careerState: structuredClone(careerState),
      revenueEvent: revEvent,
      protectionPolicy: policy,
      financialService: financialServiceHelper,
    })

    const promiseInvest = (async () => {
      await barrier.wait()
      barrierArrived++
      // Revalida estado fresco
      const freshState = (await adapter.getCareerState(career.id))!
      const auth = authorizeFinancialExpense({
        career,
        careerState: freshState,
        cost: 150_000,
        actionType: 'RD_PROJECT_STARTED',
        protectionPolicy: policy,
      })
      if (!auth.allowed) {
        return { allowed: false, reason: auth.reason }
      }
      return await adapter.executeFinancialOperation({
        careerId: career.id,
        idempotencyKey: 'INVEST_SPEND07',
        actionType: 'RD_PROJECT_STARTED',
        cost: 150_000,
        countsAgainstCostCap: true,
      })
    })()

    const [liqRes, investRes] = await Promise.all([promiseLiq, promiseInvest])

    const finalState = (await adapter.getCareerState(career.id))!

    // Invariante: O caixa final não pode ser menor que o piso (US$ 100.000)
    const c_cashFloorPreserved = finalState.cash_balance >= 100_000
    // O investimento não pode ter consumido os mesmos recursos reservados para a dívida
    const c_noDoubleSpend =
      finalState.cash_balance === 100_000 || finalState.cash_balance === 150_000

    const passed = c_cashFloorPreserved && c_noDoubleSpend
    spend07Details = {
      barrierInterleavingsObserved: barrierArrived,
      concurrencyProtected: passed,
      finalCashUsd: finalState.cash_balance,
    }

    register(
      'SPEND-07',
      'Pagamento de dívida e investimento concorrentes não consomem os mesmos recursos (AsyncBarrier)',
      passed,
      passed
        ? `APROVADO: Barreira assíncrona sincronizou as operações; piso de caixa de US$ 100.000 preservado intacto (caixa final = US$ ${finalState.cash_balance.toLocaleString('pt-BR')}); sem double-spending.`
        : `FALHA: floorPreserved=${c_cashFloorPreserved}, noDoubleSpend=${c_noDoubleSpend}, finalCash=${finalState.cash_balance}`,
      { liqRes, investRes, finalCash: finalState.cash_balance },
    )
  }

  // =========================================================================
  // SPEND-08: Equipes humanas e IA seguem a mesma política, com isolamento entre carreiras
  // =========================================================================
  // Compara autorização para equipe do Jogador e equipe IA com os mesmos parâmetros financeiros.
  // Verifica também que dívidas de uma carreira não afetam outra carreira.
  let spend08Details = { aiPolicyEqual: false, crossCareerIsolation: false }
  {
    const debtPlayer: FinancialDebtObligation = {
      id: 'DEBT_SPEND08_PLAYER',
      careerId: 'car_spend08_human',
      originSeasonYear: ORIGIN_YEAR,
      targetSeasonYear: CURRENT_YEAR,
      teamId: 'team_ferrari',
      teamName: 'Scuderia Ferrari HP',
      category: 'ROOKIE_QUOTA_FINE',
      originalAmountUsd: 100_000,
      paidAmountUsd: 0,
      remainingDebtUsd: 100_000,
      status: 'TRANSFERRED',
      paymentReceiptIds: [],
      countsAgainstCostCap: false,
      idempotencyKey: 'DEBT_SPEND08_P',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    }

    const { career: carHuman, careerState: stateHuman } = buildLiquidationMockCareer({
      careerId: 'car_spend08_human',
      teamId: 'team_ferrari',
      teamName: 'Scuderia Ferrari HP',
      currentYear: CURRENT_YEAR,
      cashBalance: 150_000, // piso 100k -> 50k livre < 100k dívida
      debts: [debtPlayer],
    })

    const debtAi: FinancialDebtObligation = {
      id: 'DEBT_SPEND08_AI',
      careerId: 'car_spend08_ai',
      originSeasonYear: ORIGIN_YEAR,
      targetSeasonYear: CURRENT_YEAR,
      teamId: 'team_mercedes',
      teamName: 'Mercedes-AMG PETRONAS',
      category: 'ROOKIE_QUOTA_FINE',
      originalAmountUsd: 100_000,
      paidAmountUsd: 0,
      remainingDebtUsd: 100_000,
      status: 'TRANSFERRED',
      paymentReceiptIds: [],
      countsAgainstCostCap: false,
      idempotencyKey: 'DEBT_SPEND08_AI',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    }

    const { career: carAi, careerState: stateAi } = buildLiquidationMockCareer({
      careerId: 'car_spend08_ai',
      teamId: 'team_mercedes',
      teamName: 'Mercedes-AMG PETRONAS',
      currentYear: CURRENT_YEAR,
      cashBalance: 150_000,
      debts: [debtAi],
    })

    const policy: CashProtectionPolicy = {
      minimumCashFloorUsd: 100_000,
      protectedOperationalBufferUsd: 0,
    }

    // 1. Ambas tentam gasto opcional de US$ 50.000
    const authHuman = authorizeFinancialExpense({
      career: carHuman,
      careerState: stateHuman,
      cost: 50_000,
      actionType: 'RD_PROJECT_STARTED',
      isAiTeam: false,
      protectionPolicy: policy,
    })

    const authAi = authorizeFinancialExpense({
      career: carAi,
      careerState: stateAi,
      cost: 50_000,
      actionType: 'RD_PROJECT_STARTED',
      isAiTeam: true,
      protectionPolicy: policy,
    })

    const c_aiPolicyEqual =
      authHuman.allowed === false &&
      authAi.allowed === false &&
      authHuman.debtPriorityPassed === authAi.debtPriorityPassed

    // 2. Isolamento entre carreiras: Carreira C sem dívidas não pode ser afetada pelas dívidas de A ou B
    const { career: carClean, careerState: stateClean } = buildLiquidationMockCareer({
      careerId: 'car_spend08_clean',
      teamId: 'team_williams',
      teamName: 'Williams Racing',
      currentYear: CURRENT_YEAR,
      cashBalance: 150_000,
      debts: [], // sem dívidas
    })

    const authClean = authorizeFinancialExpense({
      career: carClean,
      careerState: stateClean,
      cost: 50_000,
      actionType: 'RD_PROJECT_STARTED',
      protectionPolicy: policy,
    })

    const c_crossCareerIsolation = authClean.allowed === true && authClean.pendingDebtUsd === 0

    const passed = c_aiPolicyEqual && c_crossCareerIsolation
    spend08Details = {
      aiPolicyEqual: c_aiPolicyEqual,
      crossCareerIsolation: c_crossCareerIsolation,
    }

    register(
      'SPEND-08',
      'Equipes humanas e IA seguem a mesma política, com isolamento entre carreiras',
      passed,
      passed
        ? `APROVADO: Jogador e IA foram igualmente bloqueados pela existência de dívidas; carreira sem dívidas operou livremente sem contaminação cruzada.`
        : `FALHA: aiEqual=${c_aiPolicyEqual}, crossIso=${c_crossCareerIsolation}`,
      { authHuman, authAi, authClean },
    )
  }

  const checksPassed = scenarios.filter((s) => s.passed).length
  const totalChecks = scenarios.length
  const allPassed = checksPassed === totalChecks

  return {
    suiteName: 'FIN-01B2B: Controle de Gastos com Dívidas Pendentes (SPEND-01..08)',
    version: 'v0.0.189',
    timestamp: new Date().toISOString(),
    passed: allPassed,
    checksPassed,
    totalChecks,
    scenarios,
    details: {
      spend01: spend01Details,
      spend02: spend02Details,
      spend03: spend03Details,
      spend04: spend04Details,
      spend05: spend05Details,
      spend06: spend06Details,
      spend07: spend07Details,
      spend08: spend08Details,
    },
  }
}
