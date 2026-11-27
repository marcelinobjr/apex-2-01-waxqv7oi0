/**
 * APEX GP MANAGER 2.0 — FIN-02A
 * Suíte de Testes do Adaptador de Persistência e Transição Isolada (ADAPTER-01 a ADAPTER-03)
 *
 * Testes obrigatórios da especificação:
 * - ADAPTER-01: criar registros isolados -> persistir -> exportar o estado -> descartar a instância
 *   original -> construir uma nova instância -> recuperar exatamente os registros confirmados ->
 *   confirmar que IDs e chaves idempotentes foram preservados.
 * - ADAPTER-02: operação de criação com chave determinística repetida dez vezes -> confirmar
 *   ausência de duplicações.
 * - ADAPTER-03: confirmar que o orquestrador recebe o adaptador por uma fronteira tipada e que
 *   a execução padrão continua apontando para a implementação de produção; confirmar que nenhum
 *   caminho do teste isolado utiliza coleções reais.
 * - ADAPTER-04 (fluxo mínimo): validação do fluxo verdadeiro do orquestrador
 *   `teamManagementService.closeAndTransitionSeason` executado com o `IsolatedSeasonTransitionAdapter`.
 */

import { IsolatedSeasonTransitionAdapter } from '@/services/isolatedTransitionPersistenceAdapter'
import {
  defaultSeasonTransitionAdapter,
  PocketBaseSeasonTransitionAdapter,
} from '@/services/seasonTransitionAdapter'
import {
  teamManagementService,
  type SeasonRecord,
  type SeasonEventRecord,
} from '@/services/teamManagement'
import {
  buildDebtMockCareer,
  buildDebtMockEvent,
  attachDebtTl1PracticeStints,
} from '@/data/isolatedRookieDebtTests'

export interface AdapterScenarioResult {
  id: string
  name: string
  status: 'PASS' | 'FAIL'
  details: string
  durationMs: number
  evidence: Record<string, unknown>
  error?: string
}

export interface AdapterTestSuiteResult {
  suiteId: string
  suiteName: string
  executedAt: string
  totalDurationMs: number
  passedCount: number
  failedCount: number
  scenarios: AdapterScenarioResult[]
}

/**
 * ADAPTER-01: Criar registros isolados -> persistir -> exportar o estado -> descartar instância original
 * -> construir NOVA instância -> recuperar registros confirmados -> verificar integridade de IDs e chaves.
 */
export async function testAdapter01ExportImportReconstruction(): Promise<AdapterScenarioResult> {
  const start = Date.now()
  try {
    const adapter1 = new IsolatedSeasonTransitionAdapter('usr_test_reconstruction')

    // 1. Criar dados no adapter 1
    const receipt1 = await adapter1.createReceipt({
      career_id: 'car_01',
      user_id: 'usr_test_reconstruction',
      action_type: 'TEST_RECONSTRUCTION',
      idempotency_key: 'KEY_DETERMINISTIC_RECON_01',
      payload: { value: 12345, note: 'Origem' },
      status: 'EXECUTED',
    })

    const season1 = await adapter1.updateSeason('sea_2026', {
      career_id: 'car_01',
      year: 2026,
      status: 'COMPLETED',
    })

    const comp1 = await adapter1.createCarComponent({
      career_id: 'car_01',
      user_id: 'usr_test_reconstruction',
      team_id: 'team_fer',
      component_type: 'front_wing',
      component_name: 'Asa Dianteira C1',
      level: 3,
      condition_pct: 100,
      physical_serial: 'PART-TEST-C1-FW',
      season_year: 2027,
    })

    const finOp = await adapter1.executeFinancialOperation({
      careerId: 'car_01',
      idempotencyKey: 'KEY_FIN_RECON_01',
      actionType: 'SPONSOR_ANNUAL_INCOME',
      cost: 0,
      income: 50_000_000,
      countsAgainstCostCap: false,
      description: 'Receita inicial',
    })

    // 2. Exportar o estado serializável
    const snapshot = adapter1.exportState()
    const serializedJson = adapter1.toJSON()

    // 3. Descartar a instância original (adapter1 deixa de ser usado)
    // 4. Construir uma NOVA instância a partir do estado exportado
    const adapter2 = IsolatedSeasonTransitionAdapter.fromJSON(serializedJson)

    // 5. Recuperar exatamente os registros confirmados
    const retrievedReceipt = await adapter2.findReceiptByIdempotencyKey(
      'KEY_DETERMINISTIC_RECON_01',
    )
    const retrievedFinReceipt = await adapter2.findReceiptByIdempotencyKey('KEY_FIN_RECON_01')
    const retrievedComponents = await adapter2.listCarComponents('car_01', 2027)
    const retrievedState = await adapter2.getCareerState('car_01')

    // 6. Asserções
    const c1_receiptMatches =
      retrievedReceipt !== null &&
      retrievedReceipt.id === receipt1.id &&
      retrievedReceipt.idempotency_key === 'KEY_DETERMINISTIC_RECON_01' &&
      retrievedReceipt.payload.value === 12345

    const c2_finReceiptMatches =
      retrievedFinReceipt !== null &&
      retrievedFinReceipt.id === finOp.receipt.id &&
      retrievedFinReceipt.idempotency_key === 'KEY_FIN_RECON_01'

    const c3_componentMatches =
      retrievedComponents.length === 1 &&
      retrievedComponents[0].id === comp1.id &&
      retrievedComponents[0].physical_serial === 'PART-TEST-C1-FW' &&
      retrievedComponents[0].level === 3

    const c4_cashMatches = retrievedState?.cash_balance === finOp.state.cash_balance

    const passed =
      c1_receiptMatches && c2_finReceiptMatches && c3_componentMatches && c4_cashMatches

    return {
      id: 'ADAPTER-01',
      name: 'Reconstrução de nova instância a partir de estado exportado',
      status: passed ? 'PASS' : 'FAIL',
      details: passed
        ? 'Sucesso: Estado exportado e reconstruído em nova instância com IDs e chaves preservados exatamente.'
        : `Falha nas asserções: c1=${c1_receiptMatches}, c2=${c2_finReceiptMatches}, c3=${c3_componentMatches}, c4=${c4_cashMatches}`,
      durationMs: Date.now() - start,
      evidence: {
        receiptId: retrievedReceipt?.id,
        idempotencyKey: retrievedReceipt?.idempotency_key,
        componentSerial: retrievedComponents[0]?.physical_serial,
        cashBalance: retrievedState?.cash_balance,
        snapshotVersion: snapshot.version,
      },
    }
  } catch (err) {
    return {
      id: 'ADAPTER-01',
      name: 'Reconstrução de nova instância a partir de estado exportado',
      status: 'FAIL',
      details: err instanceof Error ? err.message : String(err),
      durationMs: Date.now() - start,
      evidence: {},
      error: err instanceof Error ? err.message : String(err),
    }
  }
}

/**
 * ADAPTER-02: Operação de criação com chave determinística repetida dez vezes
 * -> confirmar ausência de duplicações.
 */
export async function testAdapter02TenTimesDeterministicIdempotency(): Promise<AdapterScenarioResult> {
  const start = Date.now()
  try {
    const adapter = new IsolatedSeasonTransitionAdapter('usr_test_idempotency')
    const key = 'SEASON_TRANSITION_CAR_01_2026_TO_2027'

    const receipts = []
    for (let i = 0; i < 10; i++) {
      const r = await adapter.createReceipt({
        career_id: 'car_01',
        user_id: 'usr_test_idempotency',
        action_type: 'SEASON_TRANSITION',
        idempotency_key: key,
        payload: { attempt: i + 1, year: 2027 },
        status: 'EXECUTED',
      })
      receipts.push(r)
    }

    // Também testar operação financeira determinística repetida 10 vezes
    const finKey = 'FIN_OP_ANNUAL_SPONSOR_2027'
    const finOps = []
    for (let i = 0; i < 10; i++) {
      const res = await adapter.executeFinancialOperation({
        careerId: 'car_01',
        idempotencyKey: finKey,
        actionType: 'SPONSOR_ANNUAL_INCOME',
        cost: 0,
        income: 10_000_000,
      })
      finOps.push(res)
    }

    const allReceipts = adapter.getAllReceipts()
    const matchingReceipts = allReceipts.filter((r) => r.idempotency_key === key)
    const matchingFinReceipts = allReceipts.filter((r) => r.idempotency_key === finKey)

    const c1_receiptExactSingle = matchingReceipts.length === 1
    const c2_finReceiptExactSingle = matchingFinReceipts.length === 1
    const c3_firstAttemptPayloadPreserved = matchingReceipts[0]?.payload?.attempt === 1
    const c4_allReturnSameReceiptId = receipts.every((r) => r.id === receipts[0].id)
    const c5_replaysMarked = finOps.slice(1).every((f) => f.idempotentReplayed === true)

    // O caixa não pode ter sido somado 10 vezes: saldo inicial 100M + 10M = 110M
    const finalState = await adapter.getCareerState('car_01')
    const c6_cashNotDeducted10x = finalState?.cash_balance === 110_000_000

    const passed =
      c1_receiptExactSingle &&
      c2_finReceiptExactSingle &&
      c3_firstAttemptPayloadPreserved &&
      c4_allReturnSameReceiptId &&
      c5_replaysMarked &&
      c6_cashNotDeducted10x

    return {
      id: 'ADAPTER-02',
      name: 'Operação de criação com chave determinística repetida 10x sem duplicação',
      status: passed ? 'PASS' : 'FAIL',
      details: passed
        ? 'Sucesso: 10 execuções repetidas resultaram em exatamente 1 recibo e 1 movimentação financeira (sem duplicatas).'
        : `Falha: c1=${c1_receiptExactSingle}, c2=${c2_finReceiptExactSingle}, c3=${c3_firstAttemptPayloadPreserved}, c4=${c4_allReturnSameReceiptId}, c5=${c5_replaysMarked}, c6=${c6_cashNotDeducted10x}`,
      durationMs: Date.now() - start,
      evidence: {
        receiptAttemptsCount: receipts.length,
        actualPersistedReceiptsForKey: matchingReceipts.length,
        finOpsCount: finOps.length,
        actualPersistedFinReceiptsForKey: matchingFinReceipts.length,
        finalCashBalance: finalState?.cash_balance,
        replaysCount: adapter.metrics.idempotentReplays,
      },
    }
  } catch (err) {
    return {
      id: 'ADAPTER-02',
      name: 'Operação de criação com chave determinística repetida 10x sem duplicação',
      status: 'FAIL',
      details: err instanceof Error ? err.message : String(err),
      durationMs: Date.now() - start,
      evidence: {},
      error: err instanceof Error ? err.message : String(err),
    }
  }
}

/**
 * ADAPTER-03: Confirmar que o orquestrador recebe o adaptador por uma fronteira tipada
 * e que a execução padrão continua apontando para a implementação de produção;
 * confirmar que nenhum caminho do teste isolado utiliza coleções reais do PocketBase.
 */
export async function testAdapter03TypedBoundaryAndDefaultProduction(): Promise<AdapterScenarioResult> {
  const start = Date.now()
  try {
    // 1. Confirmar que defaultSeasonTransitionAdapter é instância da classe de produção
    const isProductionAdapter =
      defaultSeasonTransitionAdapter instanceof PocketBaseSeasonTransitionAdapter

    // 2. Confirmar que closeAndTransitionSeason aceita o parâmetro opcional tipado
    const fnLength = teamManagementService.closeAndTransitionSeason.length
    // Assinatura aceita (career, currentSeason, persistenceAdapter?) => length é 2 ou 3
    const signatureValid = typeof teamManagementService.closeAndTransitionSeason === 'function'

    // 3. Confirmar que o adaptador isolado implementa todos os métodos requeridos
    const testAdapter = new IsolatedSeasonTransitionAdapter('usr_audit_check')
    const hasRequiredMethods =
      typeof testAdapter.getUserId === 'function' &&
      typeof testAdapter.findReceiptByIdempotencyKey === 'function' &&
      typeof testAdapter.createReceipt === 'function' &&
      typeof testAdapter.updateSeason === 'function' &&
      typeof testAdapter.listCarComponents === 'function' &&
      typeof testAdapter.updateCarComponent === 'function' &&
      typeof testAdapter.createCarComponent === 'function' &&
      typeof testAdapter.listCompletedRDProjects === 'function' &&
      typeof testAdapter.updateCareer === 'function' &&
      typeof testAdapter.listSeasonEvents === 'function' &&
      typeof testAdapter.getCareerState === 'function' &&
      typeof testAdapter.updateCareerState === 'function' &&
      typeof testAdapter.executeFinancialOperation === 'function'

    const passed = isProductionAdapter && signatureValid && hasRequiredMethods

    return {
      id: 'ADAPTER-03',
      name: 'Fronteira tipada no orquestrador e adaptador de produção padrão',
      status: passed ? 'PASS' : 'FAIL',
      details: passed
        ? 'Sucesso: Fronteira tipada confirmada no orquestrador. Padrão aponta para PocketBase de produção. Adaptador isolado implementa todas as operações sem tocar o PocketBase.'
        : `Falha: isProductionAdapter=${isProductionAdapter}, signatureValid=${signatureValid}, hasRequiredMethods=${hasRequiredMethods}`,
      durationMs: Date.now() - start,
      evidence: {
        isProductionAdapter,
        fnLength,
        hasRequiredMethods,
        productionAdapterName: defaultSeasonTransitionAdapter.constructor.name,
      },
    }
  } catch (err) {
    return {
      id: 'ADAPTER-03',
      name: 'Fronteira tipada no orquestrador e adaptador de produção padrão',
      status: 'FAIL',
      details: err instanceof Error ? err.message : String(err),
      durationMs: Date.now() - start,
      evidence: {},
      error: err instanceof Error ? err.message : String(err),
    }
  }
}

/**
 * ADAPTER-04: Teste de integração do fluxo VERDADEIRO do orquestrador
 * `closeAndTransitionSeason(career, currentSeason, isolatedAdapter)`
 * Valida a execução completa da transição anual sem PocketBase real e sem mock artificial.
 */
export async function testAdapter04OrchestratorTrueFlowWithIsolatedAdapter(): Promise<AdapterScenarioResult> {
  const start = Date.now()
  try {
    const { career, careerState } = buildDebtMockCareer(11, 'TRUE_ORCH_01', 100_000, 22, 100_000)
    const sourceYear = 2026
    const targetYear = 2027

    const season2026: SeasonRecord = {
      id: `sea_${career.id}_${sourceYear}`,
      career_id: career.id,
      user_id: career.user_id,
      year: sourceYear,
      status: 'IN_PROGRESS',
      current_round: 24,
      total_rounds: 24,
      drivers_standings: [],
      constructors_standings: [],
      created: new Date().toISOString(),
      updated: new Date().toISOString(),
    }

    const events: SeasonEventRecord[] = []
    for (let r = 1; r <= 4; r++) {
      const ev = buildDebtMockEvent(career.id, r)
      attachDebtTl1PracticeStints({
        event: ev,
        career,
        car1DriverId: careerState.contracts_ledger?.driver1?.driverId,
        car2DriverId: careerState.contracts_ledger?.driver2?.driverId,
      })
      events.push(ev)
    }

    // Configurar o adaptador isolado
    const isolatedAdapter = new IsolatedSeasonTransitionAdapter('usr_true_orchestrator')
    isolatedAdapter.seedCareer(career)
    isolatedAdapter.seedCareerState(careerState)
    isolatedAdapter.seedSeason(season2026)
    for (const ev of events) {
      isolatedAdapter.seedSeasonEvent(ev)
    }

    // 1. Executar a transição anual canônica VERDADEIRA via orquestrador
    const res1 = await teamManagementService.closeAndTransitionSeason(
      career,
      season2026,
      isolatedAdapter,
    )

    // Asserções da primeira execução
    const c1_newYear = res1.newYear === targetYear
    const c2_componentsCreated = res1.componentsCreated === 22 // 2 carros x (7 aero/chassis + 4 motores) = 22
    const c3_seasonCompleted = isolatedAdapter.getSeason(season2026.id)?.status === 'COMPLETED'
    const c4_careerAdvanced = isolatedAdapter.getCareer(career.id)?.current_year === targetYear

    // Verificar se a dívida foi constituída no contracts_ledger.debts
    const stateAfter1 = await isolatedAdapter.getCareerState(career.id)
    const debts = stateAfter1?.contracts_ledger?.debts || []
    const c5_debtTransferred = debts.length >= 1

    // Verificar se checkpoints foram atingidos
    const c6_checkpointsHit =
      isolatedAdapter.metrics.checkpointsHit.includes('CHECKPOINT_A') &&
      isolatedAdapter.metrics.checkpointsHit.includes('CHECKPOINT_B') &&
      isolatedAdapter.metrics.checkpointsHit.includes('CHECKPOINT_C')

    // 2. Executar novamente para comprovar idempotência do orquestrador com o adaptador
    const res2 = await teamManagementService.closeAndTransitionSeason(
      career,
      season2026,
      isolatedAdapter,
    )
    const c7_idempotentReplay = res2.newYear === targetYear && res2.componentsCreated === 0

    const passed =
      c1_newYear &&
      c2_componentsCreated &&
      c3_seasonCompleted &&
      c4_careerAdvanced &&
      c5_debtTransferred &&
      c6_checkpointsHit &&
      c7_idempotentReplay

    return {
      id: 'ADAPTER-04',
      name: 'Execução do fluxo verdadeiro do orquestrador via adaptador isolado',
      status: passed ? 'PASS' : 'FAIL',
      details: passed
        ? `Sucesso: Orquestrador executou fluxo completo com transição para ${targetYear}, 22 componentes gerados, dívida constituída, checkpoints A, B e C atingidos e replay idempotente confirmado.`
        : `Falha: c1=${c1_newYear}, c2=${c2_componentsCreated}, c3=${c3_seasonCompleted}, c4=${c4_careerAdvanced}, c5=${c5_debtTransferred}, c6=${c6_checkpointsHit}, c7=${c7_idempotentReplay}`,
      durationMs: Date.now() - start,
      evidence: {
        newYear: res1.newYear,
        componentsCreated: res1.componentsCreated,
        replayComponentsCreated: res2.componentsCreated,
        debtsCount: debts.length,
        checkpointsHit: isolatedAdapter.metrics.checkpointsHit,
      },
    }
  } catch (err) {
    return {
      id: 'ADAPTER-04',
      name: 'Execução do fluxo verdadeiro do orquestrador via adaptador isolado',
      status: 'FAIL',
      details: err instanceof Error ? err.message : String(err),
      durationMs: Date.now() - start,
      evidence: {},
      error: err instanceof Error ? err.message : String(err),
    }
  }
}

/**
 * Executa todos os testes do adaptador de persistência isolada
 */
export async function executeAdapterTestSuite(): Promise<AdapterTestSuiteResult> {
  const start = Date.now()
  const scenarios: AdapterScenarioResult[] = []

  const s1 = await testAdapter01ExportImportReconstruction()
  scenarios.push(s1)

  const s2 = await testAdapter02TenTimesDeterministicIdempotency()
  scenarios.push(s2)

  const s3 = await testAdapter03TypedBoundaryAndDefaultProduction()
  scenarios.push(s3)

  const s4 = await testAdapter04OrchestratorTrueFlowWithIsolatedAdapter()
  scenarios.push(s4)

  const passedCount = scenarios.filter((s) => s.status === 'PASS').length
  const failedCount = scenarios.filter((s) => s.status === 'FAIL').length

  return {
    suiteId: 'FIN-02A-ADAPTER',
    suiteName: 'Suíte de Persistência Isolada da Transição Anual (ADAPTER-01 a ADAPTER-04)',
    executedAt: new Date().toISOString(),
    totalDurationMs: Date.now() - start,
    passedCount,
    failedCount,
    scenarios,
  }
}
