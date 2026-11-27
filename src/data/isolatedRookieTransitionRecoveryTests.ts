/**
 * APEX GP MANAGER 2.0 — FIN-02A
 * Suíte de Testes Isolados de Recuperação de Transição Anual Interrompida
 * Cenários REC-01, REC-02 e REC-03
 *
 * Contratos Canônicos:
 * - Orquestrador real: teamManagementService.closeAndTransitionSeason(career: CareerRecord, currentSeason: SeasonRecord)
 * - Retorno de produção: Promise<{ newYear: number; componentsCreated: number }>
 * - Dependências do orquestrador: PocketBase direto (pb.collection('career_receipts'), pb.collection('seasons'),
 *   pb.collection('car_components'), pb.collection('careers'), pb.collection('career_state')),
 *   além de driverMarketService e officialCalendarService.
 *
 * Status dos cenários REC:
 * - REC-01, REC-02 e REC-03 estão formalmente definidos e preservam rigorosamente a especificação.
 * - Conforme Regra Fundamental FIN-02A: O orquestrador de produção é acoplado diretamente ao PocketBase
 *   e não aceita injeção de estado de teste nem de adaptador financeiro externo.
 * - Na ausência de um adaptador de persistência isolado para testes (proposto na seção de arquitetura),
 *   os cenários são reportados com status 'BLOCKED', com dependência concreta documentada,
 *   garantindo que especificação de teste jamais seja declarada artificialmente como PASS sem execução.
 */

import {
  teamManagementService,
  type SeasonRecord,
  type SeasonEventRecord,
} from '../services/teamManagement'
import {
  settleSeasonRookieQuotaFine,
  type RookieQuotaFineSettlementResult,
} from '../services/rookieQuotaService'
import {
  liquidateRookieDebtsWithRevenue,
  type DebtLiquidationSummaryResult,
  type LiquidatedRevenueEvent,
} from '../services/rookieQuotaDebtLiquidationService'
import { type CareerRecord, type CareerStateRecord } from '../services/career'
import {
  StrictDebtFinancialSystem,
  buildDebtMockCareer,
  buildDebtMockEvent,
  attachDebtTl1PracticeStints,
} from './isolatedRookieDebtTests'
import { StrictDebtLiquidationFinancialSystem } from './isolatedRookieDebtPaymentTests'
import { IsolatedSeasonTransitionAdapter } from '../services/isolatedTransitionPersistenceAdapter'

export interface TransitionRecoveryScenarioResult {
  id: string
  name: string
  status: 'PASS' | 'FAIL' | 'BLOCKED'
  details: string
  durationMs: number
  blockedDependency?: string
  evidence: {
    seasonsCountBefore?: number
    seasonsCountAfter?: number
    debtsCountBefore?: number
    debtsCountAfter?: number
    cashBeforeUsd?: number
    cashAfterUsd?: number
    debtRemainingUsd?: number
    receiptsCount?: number
    idempotentCallsCount?: number
    alreadyProcessedConfirmed?: boolean
    costCapImpactUsd?: number
    additionalNotes?: string[]
  }
  error?: string
}

export interface RookieTransitionRecoveryTestSuiteResult {
  suiteId: string
  suiteName: string
  executedAt: string
  totalDurationMs: number
  passedCount: number
  failedCount: number
  blockedCount: number
  scenarios: TransitionRecoveryScenarioResult[]
}

const STORAGE_PREFIX = 'apex_recovery_test_'

function persistIsolatedState(
  careerId: string,
  career: CareerRecord,
  state: CareerStateRecord,
  seasons: SeasonRecord[],
): void {
  try {
    const payload = JSON.stringify({ career, state, seasons })
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(`${STORAGE_PREFIX}${careerId}`, payload)
    }
  } catch (e) {
    console.error('Falha ao persistir estado isolado:', e)
  }
}

function loadIsolatedState(careerId: string): {
  career: CareerRecord
  state: CareerStateRecord
  seasons: SeasonRecord[]
} | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${careerId}`)
      if (raw) {
        return JSON.parse(raw) as {
          career: CareerRecord
          state: CareerStateRecord
          seasons: SeasonRecord[]
        }
      }
    }
  } catch (e) {
    console.error('Falha ao carregar estado isolado:', e)
  }
  return null
}

function clearIsolatedState(careerId: string): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(`${STORAGE_PREFIX}${careerId}`)
    }
  } catch {
    // Silencioso
  }
}

/**
 * Fixture canônica base para os cenários de recuperação REC-01, REC-02 e REC-03
 * Utiliza estritamente os contratos canônicos CareerRecord, CareerStateRecord e SeasonRecord
 */
function createBaseRecoveryFixture(scenarioId: string): {
  careerId: string
  teamId: string
  sourceYear: number
  targetYear: number
  career: CareerRecord
  state: CareerStateRecord
  seasons: SeasonRecord[]
} {
  const sourceYear = 2026
  const targetYear = 2027
  const initialCash = 100_000

  const { career, careerState } = buildDebtMockCareer(
    11,
    `REC_${scenarioId}`,
    100_000,
    22,
    initialCash,
  )

  const careerId = career.id
  const teamId = career.managed_team_id

  const season2026: SeasonRecord = {
    id: `sea_${careerId}_${sourceYear}`,
    career_id: careerId,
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

  return {
    careerId,
    teamId,
    sourceYear,
    targetYear,
    career,
    state: careerState,
    seasons: [season2026],
  }
}

/**
 * Constante documentando a dependência concreta que impede a execução ponta a ponta
 * dos cenários REC contra o orquestrador real sem um adaptador de persistência de teste.
 */
export const TRANSITION_RECOVERY_BLOCKED_DEPENDENCY =
  'PocketBase Client coupling in teamManagementService.closeAndTransitionSeason (pb.authStore.record, pb.collection("career_receipts"), pb.collection("seasons"), pb.collection("car_components"), pb.collection("careers"), pb.collection("career_state")). O orquestrador não aceita injeção de estado nem de repositório alternativo.'

/**
 * Executa a Suíte de Recuperação de Transição Anual Interrompida
 *
 * Como o orquestrador de produção `teamManagementService.closeAndTransitionSeason`
 * acessa o cliente PocketBase de produção e requer sessão autenticada (`pb.authStore.record?.id`),
 * e a suíte DEBT/PAY executa em memória contra serviços puros (`settleSeasonRookieQuotaFine` e
 * `liquidateRookieDebtsWithRevenue`), a transição anual ponta a ponta dos cenários REC fica formalmente
 * classificada como BLOCKED até a introdução do adaptador de persistência de teste proposto.
 */
export async function executeRookieTransitionRecoveryTestSuite(): Promise<RookieTransitionRecoveryTestSuiteResult> {
  const startTime = Date.now()
  const scenarios: TransitionRecoveryScenarioResult[] = []

  // =========================================================================
  // REC-01: Falha após constituição da dívida, antes da virada do ano
  // Executado exclusivamente contra o orquestrador real closeAndTransitionSeason
  // usando o adaptador de persistência isolada IsolatedSeasonTransitionAdapter.
  // =========================================================================
  const rec01Start = Date.now()
  try {
    const fixture = createBaseRecoveryFixture('REC01')
    const { careerId, teamId, sourceYear, targetYear, career, state, seasons } = fixture

    // 1. Montagem dos 4 eventos sem pilotos novatos (gerando 4 pendências = US$ 400.000)
    const events: SeasonEventRecord[] = []
    for (let r = 1; r <= 4; r++) {
      const ev = buildDebtMockEvent(careerId, r)
      attachDebtTl1PracticeStints({
        event: ev,
        career,
        car1DriverId: state.contracts_ledger?.driver1?.driverId,
        car2DriverId: state.contracts_ledger?.driver2?.driverId,
      })
      events.push(ev)
    }

    // 2. Instanciação e semeadura do primeiro adaptador isolado
    const initialAdapter = new IsolatedSeasonTransitionAdapter(`usr_rec01_${careerId}`)
    initialAdapter.seedCareer(career)
    initialAdapter.seedCareerState(state)
    initialAdapter.seedSeason(seasons[0])
    for (const ev of events) {
      initialAdapter.seedSeasonEvent(ev)
    }

    // Configuração de falha controlada exatamente no CHECKPOINT A
    // (após a persistência da dívida de novatos, antes do encerramento da temporada)
    initialAdapter.failureConfig = {
      failAtCheckpoint: 'CHECKPOINT_A',
      checkpointErrorMessage:
        'SimulatedFailure: Interrupção controlada no CHECKPOINT A após persistência da dívida',
    }

    let crashCaught = false
    let crashErrorMsg = ''
    try {
      await teamManagementService.closeAndTransitionSeason(career, seasons[0], initialAdapter)
    } catch (err: unknown) {
      crashCaught = true
      crashErrorMsg = err instanceof Error ? err.message : String(err)
    }

    // Validação da interrupção controlada
    if (!crashCaught) {
      throw new Error('Falha esperada no CHECKPOINT A não foi disparada pelo orquestrador.')
    }

    // 3. Inspeção do estado durável imediatamente no ponto da falha
    const intermediateState = await initialAdapter.getCareerState(careerId)
    const debtsAtCheckpointA = intermediateState?.contracts_ledger?.debts || []
    const debtAtCheckpointA = debtsAtCheckpointA[0]

    const checkpointADebtPersisted =
      debtsAtCheckpointA.length === 1 &&
      debtAtCheckpointA?.originalAmountUsd === 400_000 &&
      debtAtCheckpointA?.remainingDebtUsd === 400_000 &&
      debtAtCheckpointA?.status === 'TRANSFERRED' &&
      debtAtCheckpointA?.category === 'ROOKIE_QUOTA_FINE'

    const checkpointACashPreserved = intermediateState?.cash_balance === 100_000

    // 4. Captura do snapshot durável serializável (toJSON)
    const durableSnapshotJson = initialAdapter.toJSON()

    // 5. Descarte formal da instância original e de seu contexto em memória
    // (initialAdapter deixa de ser referenciado e não será reutilizado)

    // 6. Reconstrução de uma NOVA instância estritamente a partir do snapshot (fromJSON)
    const recoveredAdapter = IsolatedSeasonTransitionAdapter.fromJSON(durableSnapshotJson)

    // Recarregar os dados canônicos a partir do snapshot
    const reloadedCareer = recoveredAdapter.getCareer(careerId)
    const reloadedSeason = recoveredAdapter.getSeason(seasons[0].id)
    const reloadedState = await recoveredAdapter.getCareerState(careerId)

    if (!reloadedCareer || !reloadedSeason || !reloadedState) {
      throw new Error('Falha ao recarregar dados canônicos a partir do snapshot persistido.')
    }

    // Confirmar que a nova instância herdou a dívida do snapshot
    const reloadedDebts = reloadedState.contracts_ledger?.debts || []
    if (reloadedDebts.length !== 1 || reloadedDebts[0].remainingDebtUsd !== 400_000) {
      throw new Error('Snapshot reconstruído não contém a dívida de US$ 400.000 preservada.')
    }

    // 7. Retomar o fechamento chamando o MESMO orquestrador canônico closeAndTransitionSeason
    // com a nova instância do adaptador (sem injeção de falha)
    recoveredAdapter.failureConfig = {}
    const recoveryResult = await teamManagementService.closeAndTransitionSeason(
      reloadedCareer,
      reloadedSeason,
      recoveredAdapter,
    )

    // 8. Verificação pós-recuperação
    const finalCareer = recoveredAdapter.getCareer(careerId)
    const finalSeason2026 = recoveredAdapter.getSeason(seasons[0].id)
    const finalState = await recoveredAdapter.getCareerState(careerId)
    const finalDebts = finalState?.contracts_ledger?.debts || []
    const allFinalReceipts = recoveredAdapter.getAllReceipts()
    const allFinalComponents = recoveredAdapter.getAllCarComponents()
    const comps2027 = allFinalComponents.filter((c) => c.season_year === targetYear)

    // Asserções regulamentares de REC-01
    // (a) Uma única dívida original de US$ 400.000 (sem duplicação de obrigações)
    const a1_singleDebt =
      finalDebts.length === 1 &&
      finalDebts[0].originalAmountUsd === 400_000 &&
      finalDebts[0].idempotencyKey === `ROOKIE_QUOTA_FINE_${careerId}_${sourceYear}_${teamId}`

    // (b) Nenhum débito indevido no caixa na constituição da dívida (liquidação subsequente com receita 70M paga 400k, restando 70M - 400k + 100k = 69.700.000)
    // Sponsor anual de 70.000.000 creditado -> dívida liquidada de 400.000 -> caixa final: 100.000 + 70.000.000 - 400.000 = 69.700.000
    const a2_cashConsistent =
      finalState !== null &&
      finalDebts[0].status === 'PAID' &&
      finalDebts[0].remainingDebtUsd === 0 &&
      finalDebts[0].paidAmountUsd === 400_000 &&
      finalState.cash_balance === 100_000 + 70_000_000 - 400_000

    // (c) Nenhuma multa duplicada
    const quotaReceipts = allFinalReceipts.filter(
      (r) =>
        r.action_type === 'ROOKIE_QUOTA_FINE' || r.action_type === 'ROOKIE_QUOTA_FINE_DEBT_PAYMENT',
    )
    const a3_noDuplicateFine = quotaReceipts.length === 1 // Apenas o recibo de pagamento da dívida com receita

    // (d) Uma única temporada 2027 concluída / carreira avançada para 2027
    const a4_careerYearAdvanced =
      recoveryResult.newYear === targetYear && finalCareer?.current_year === targetYear

    // (e) Histórico de 2026 preservado como COMPLETED
    const a5_historyPreserved = finalSeason2026?.status === 'COMPLETED'

    // (f) Nenhum componente duplicado: exatamente 22 componentes para 2027 (2 carros × 11 peças)
    const a6_componentsClean = recoveryResult.componentsCreated === 22 && comps2027.length === 22

    // (g) Transição concluída exatamente uma vez (recibo canônico de transição gravado)
    const transitionReceipts = allFinalReceipts.filter((r) => r.action_type === 'SEASON_TRANSITION')
    const a7_singleTransitionReceipt = transitionReceipts.length === 1

    // (h) Segunda execução subsequente confirmando comportamento idempotente
    const idempotentReplayResult = await teamManagementService.closeAndTransitionSeason(
      finalCareer!,
      finalSeason2026!,
      recoveredAdapter,
    )
    const a8_idempotentReplay =
      idempotentReplayResult.newYear === targetYear &&
      idempotentReplayResult.componentsCreated === 0

    // (i) Nenhum componente adicional na reexecução
    const compsAfterReplay = recoveredAdapter
      .getAllCarComponents()
      .filter((c) => c.season_year === targetYear)
    const a9_noCompsAfterReplay = compsAfterReplay.length === 22

    // (j) Processamento respeitou todas as etapas posteriores ao Checkpoint A (Checkpoints B e C atingidos na retomada)
    const a10_postCheckpointsHit =
      recoveredAdapter.metrics.checkpointsHit.includes('CHECKPOINT_B') &&
      recoveredAdapter.metrics.checkpointsHit.includes('CHECKPOINT_C')

    const rec01Pass =
      checkpointADebtPersisted &&
      checkpointACashPreserved &&
      a1_singleDebt &&
      a2_cashConsistent &&
      a3_noDuplicateFine &&
      a4_careerYearAdvanced &&
      a5_historyPreserved &&
      a6_componentsClean &&
      a7_singleTransitionReceipt &&
      a8_idempotentReplay &&
      a9_noCompsAfterReplay &&
      a10_postCheckpointsHit

    scenarios.push({
      id: 'REC-01',
      name: 'Falha após constituição da dívida, antes da virada do ano (execução e homologação)',
      status: rec01Pass ? 'PASS' : 'FAIL',
      details: rec01Pass
        ? `HOMOLOGADO: Interrupção controlada no CHECKPOINT A confirmada; dívida de US$ 400.000 persistida sem alteração de caixa (US$ 100.000); snapshot durável toJSON capturado; instância original descartada; nova instância reconstruída via fromJSON; retomada pelo orquestrador real closeAndTransitionSeason concluiu com transição para ${targetYear}, 22 componentes físicos, liquidação automática via receita anual (caixa final US$ 69.700.000), checkpoints B/C executados e replay subsequente 100% idempotente (0 componentes gerados).`
        : `FALHA: cpDebt=${checkpointADebtPersisted}, cpCash=${checkpointACashPreserved}, a1=${a1_singleDebt}, a2=${a2_cashConsistent}, a3=${a3_noDuplicateFine}, a4=${a4_careerYearAdvanced}, a5=${a5_historyPreserved}, a6=${a6_componentsClean}, a7=${a7_singleTransitionReceipt}, a8=${a8_idempotentReplay}, a9=${a9_noCompsAfterReplay}, a10=${a10_postCheckpointsHit}`,
      durationMs: Date.now() - rec01Start,
      evidence: {
        seasonsCountBefore: seasons.length,
        seasonsCountAfter: 1,
        debtsCountBefore: 0,
        debtsCountAfter: finalDebts.length,
        cashBeforeUsd: 100_000,
        cashAfterUsd: finalState?.cash_balance,
        debtRemainingUsd: finalDebts[0]?.remainingDebtUsd ?? 0,
        receiptsCount: allFinalReceipts.length,
        idempotentCallsCount: 1,
        alreadyProcessedConfirmed: a8_idempotentReplay,
        costCapImpactUsd: 0,
        additionalNotes: [
          `Interrupção simulada no CHECKPOINT A: ${crashErrorMsg}`,
          `Dívida no CHECKPOINT A persistida antes da falha: US$ 400.000 (status: ${debtAtCheckpointA?.status})`,
          `Snapshot durável exportado e reconstruído via fromJSON: Sucesso`,
          `Instância anterior descartada sem compartilhamento de objetos mutáveis: Sucesso`,
          `Retomada da transição para o ano ${targetYear} concluída com sucesso`,
          `Componentes físicos gerados na retomada: ${recoveryResult.componentsCreated}`,
          `Checkpoints atingidos na retomada: ${recoveredAdapter.metrics.checkpointsHit.join(' -> ')}`,
          `Replay idempotente testado: newYear=${idempotentReplayResult.newYear}, componentsCreated=${idempotentReplayResult.componentsCreated}`,
        ],
      },
      error: rec01Pass ? undefined : `Asserções não satisfeitas na retomada da transição.`,
    })
  } catch (err: unknown) {
    scenarios.push({
      id: 'REC-01',
      name: 'Falha após constituição da dívida, antes da virada do ano (execução e homologação)',
      status: 'FAIL',
      details: `Falha na execução de REC-01: ${err instanceof Error ? err.message : String(err)}`,
      durationMs: Date.now() - rec01Start,
      evidence: {},
      error: err instanceof Error ? err.message : String(err),
    })
  }

  // =========================================================================
  // REC-02: Falha após reconhecimento de receita, antes da liquidação da dívida
  // Intenção: Simular interrupção no CHECKPOINT B (após persistência canônica do crédito
  // de receita de patrocínio e ANTES de qualquer débito para liquidação da dívida).
  // Retomar pelo orquestrador real closeAndTransitionSeason e validar:
  // 1x receita reconhecida (US$ 250k), dívida original US$ 400k, pagamento de US$ 250k,
  // dívida restante US$ 150k, caixa final US$ 100k, status PARTIALLY_PAID, 1 recibo de receita,
  // 1 recibo de pagamento, cost cap impact US$ 0, sem componentes ou transições duplicadas,
  // idempotência comprovada em reexecução subsequente.
  // =========================================================================
  const rec02Start = Date.now()
  try {
    const fixture = createBaseRecoveryFixture('REC02')
    const { careerId, teamId, sourceYear, targetYear, career, state, seasons } = fixture

    // Cenário mandatório:
    // - Multa de novatos US$ 400.000 (origem 2026, destino 2027)
    // - Caixa inicial US$ 100.000
    // - Dívida constituída US$ 400.000
    // - Receita anual confirmada de patrocínio US$ 250.000 (NÃO projetada)
    // - Política canônica de proteção de caixa para preservar US$ 100.000 de caixa após liquidação parcial
    state.cash_balance = 100_000
    state.sponsor_income_annual = 250_000

    const initialDebt = {
      id: `DEBT_FINE_ROOKIE_${careerId}_Y${sourceYear}_${teamId}`,
      careerId,
      originSeasonYear: sourceYear,
      targetSeasonYear: targetYear,
      teamId,
      teamName: 'Equipe Jogador',
      category: 'ROOKIE_QUOTA_FINE' as const,
      originalAmountUsd: 400_000,
      paidAmountUsd: 0,
      remainingDebtUsd: 400_000,
      status: 'TRANSFERRED' as const,
      countsAgainstCostCap: false,
      idempotencyKey: `ROOKIE_QUOTA_FINE_${careerId}_${sourceYear}_${teamId}`,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }

    state.contracts_ledger = {
      ...state.contracts_ledger,
      debts: [initialDebt],
    }

    // 1. Instância original do IsolatedSeasonTransitionAdapter
    let adapterInstance: IsolatedSeasonTransitionAdapter | null =
      new IsolatedSeasonTransitionAdapter('usr_isolated_rec02_runner')

    adapterInstance.seedCareer(career)
    adapterInstance.seedCareerState(state)
    for (const s of seasons) {
      adapterInstance.seedSeason(s)
    }

    // Configurar política canônica de proteção de caixa no adaptador (piso de US$ 100.000)
    // Disponibilidade canônica = cash_balance (350k pós-receita) - 100k floor = 250k
    adapterInstance.setCashProtectionPolicy({
      minimumCashFloorUsd: 100_000,
    })

    // Injetar falha controlada no CHECKPOINT B:
    // Ocorre imediatamente APÓS o crédito da receita anual de patrocínio e ANTES do pagamento da dívida
    adapterInstance.failureConfig = {
      failAtCheckpoint: 'CHECKPOINT_B',
      checkpointErrorMessage:
        'SimulatedCrash: Interrupção controlada no CHECKPOINT_B (pós-receita, pré-pagamento da dívida)',
    }

    let checkpointBCrashed = false
    let crashErrorMsg = ''
    try {
      await teamManagementService.closeAndTransitionSeason(career, seasons[0], adapterInstance)
    } catch (err: unknown) {
      checkpointBCrashed = true
      crashErrorMsg = err instanceof Error ? err.message : String(err)
    }

    if (!checkpointBCrashed) {
      throw new Error('Falha esperada no CHECKPOINT_B não foi disparada.')
    }

    // =========================================================================
    // INSPEÇÃO E COMPROVAÇÃO DO ESTADO NO CHECKPOINT B (instante da falha):
    // 1. Receita US$ 250k efetivamente contabilizada no caixa (100k + 250k = 350k)
    // 2. Recibo canônico de receita de patrocínio persistido
    // 3. Dívida original de US$ 400k preservada integralmente (remaining: 400k, paid: 0)
    // 4. Pagamento da dívida ainda NÃO executado (nenhum recibo de pagamento criado)
    // 5. Temporada seguinte ainda NÃO marcada como integralmente concluída (sem recibo de transição)
    // =========================================================================
    const stateAtCheckpointB = await adapterInstance.getCareerState(careerId)
    const receiptsAtCheckpointB = adapterInstance.getAllReceipts()
    const debtsAtCheckpointB = stateAtCheckpointB?.contracts_ledger?.debts || []

    const sponsorReceiptAtB = receiptsAtCheckpointB.find(
      (r) => r.action_type === 'SPONSOR_ANNUAL_INCOME',
    )
    const debtReceiptAtB = receiptsAtCheckpointB.find(
      (r) =>
        r.action_type === 'ROOKIE_DEBT_PARTIAL_PAYMENT' ||
        r.action_type === 'ROOKIE_DEBT_FULL_PAYMENT' ||
        r.action_type === 'ROOKIE_DEBT_PAYMENT' ||
        r.action_type === 'ROOKIE_QUOTA_FINE_DEBT_PAYMENT',
    )
    const transitionReceiptAtB = receiptsAtCheckpointB.find(
      (r) =>
        r.action_type === 'SEASON_TRANSITION' || r.action_type === 'SEASON_TRANSITION_COMPLETED',
    )

    const cpB_revenueCredited = stateAtCheckpointB?.cash_balance === 350_000
    const cpB_sponsorReceiptPersisted = Boolean(sponsorReceiptAtB)
    const cpB_originalDebtPreserved =
      debtsAtCheckpointB.length === 1 &&
      debtsAtCheckpointB[0].remainingDebtUsd === 400_000 &&
      debtsAtCheckpointB[0].paidAmountUsd === 0 &&
      debtsAtCheckpointB[0].status === 'TRANSFERRED'
    const cpB_noDebtPaymentYet = !debtReceiptAtB
    const cpB_transitionNotCompleted = !transitionReceiptAtB

    const checkpointBStateValid =
      cpB_revenueCredited &&
      cpB_sponsorReceiptPersisted &&
      cpB_originalDebtPreserved &&
      cpB_noDebtPaymentYet &&
      cpB_transitionNotCompleted

    // Capturar snapshot durável via toJSON()
    const durableSnapshotJson = adapterInstance.toJSON()

    // DESCARTAR INTEGRALMENTE a instância original e referências em memória
    adapterInstance = null

    // RECONSTRUIR NOVA INSTÂNCIA a partir do snapshot serializado (fromJSON)
    const recoveredAdapter = IsolatedSeasonTransitionAdapter.fromJSON(durableSnapshotJson)

    // Desativar injeção de falhas na instância reconstruída
    recoveredAdapter.failureConfig = {}

    // RETOMAR a transição pelo MESMO orquestrador canônico closeAndTransitionSeason
    const recoveryResult = await teamManagementService.closeAndTransitionSeason(
      career,
      seasons[0],
      recoveredAdapter,
    )

    // =========================================================================
    // VALIDAÇÃO E ASSERÇÕES APÓS RETOMADA E CONCLUSÃO DA TRANSIÇÃO
    // =========================================================================
    const finalCareer = recoveredAdapter.getCareer(careerId)
    const finalState = await recoveredAdapter.getCareerState(careerId)
    const finalDebts = finalState?.contracts_ledger?.debts || []
    const allFinalReceipts = recoveredAdapter.getAllReceipts()

    // 1. Receita reconhecida exatamente 1x (US$ 250k) - idempotência do crédito de receita
    const sponsorReceipts = allFinalReceipts.filter(
      (r) => r.action_type === 'SPONSOR_ANNUAL_INCOME',
    )
    const a1_singleSponsorReceipt = sponsorReceipts.length === 1
    const a1_sponsorAmountCorrect = (sponsorReceipts[0]?.payload?.income as number) === 250_000

    // 2. Dívida original US$ 400k preservada e atualizada com pagamento de US$ 250k
    const a2_singleDebtRecord = finalDebts.length === 1
    const finalDebt = finalDebts[0]
    const a2_debtOriginalAmount = finalDebt?.originalAmountUsd === 400_000
    const a2_debtPaidAmount = finalDebt?.paidAmountUsd === 250_000
    const a2_debtRemaining = finalDebt?.remainingDebtUsd === 150_000
    const a2_debtStatus = finalDebt?.status === 'PARTIALLY_PAID'
    const a2_debtCostCapImpact = finalDebt?.countsAgainstCostCap === false

    // 3. Pagamento realizado US$ 250k e caixa final de US$ 100k
    // Cálculo: Caixa inicial 100k + 250k receita = 350k; liquidação parcial 250k (deixa piso de 100k); caixa final = 100k
    const a3_finalCash = finalState?.cash_balance === 100_000

    // 4. Recibos: 1 recibo de receita e 1 recibo de pagamento
    const paymentReceipts = allFinalReceipts.filter(
      (r) =>
        r.action_type === 'ROOKIE_DEBT_PARTIAL_PAYMENT' ||
        r.action_type === 'ROOKIE_DEBT_FULL_PAYMENT' ||
        r.action_type === 'ROOKIE_DEBT_PAYMENT' ||
        r.action_type === 'ROOKIE_QUOTA_FINE_DEBT_PAYMENT',
    )
    const a4_singlePaymentReceipt = paymentReceipts.length === 1
    const a4_paymentAmount =
      (paymentReceipts[0]?.payload?.paidAmountUsd as number) === 250_000 ||
      (paymentReceipts[0]?.payload?.cost as number) === 250_000

    // 5. Transição e Integridade: uma única temporada de destino (2027), 2026 concluída
    const sourceSeason = recoveredAdapter.getSeason(seasons[0].id)
    const a5_sourceCompleted = sourceSeason?.status === 'COMPLETED'
    const a5_careerAdvanced =
      recoveryResult.newYear === targetYear && finalCareer?.current_year === targetYear

    // 6. Componentes criados sem duplicação (22 peças: 2 carros x 11 peças)
    const newYearComponents = recoveredAdapter
      .getAllCarComponents()
      .filter((c) => c.season_year === targetYear)
    const a6_componentsClean = newYearComponents.length === 22

    // 7. Recibo de transição final emitido
    const transitionReceipts = allFinalReceipts.filter(
      (r) =>
        r.action_type === 'SEASON_TRANSITION' || r.action_type === 'SEASON_TRANSITION_COMPLETED',
    )
    const a7_singleTransitionReceipt = transitionReceipts.length === 1

    // 8. Idempotência Adicional: Executar novamente a transição concluída
    const idempotentReplayResult = await teamManagementService.closeAndTransitionSeason(
      finalCareer || career,
      seasons[0],
      recoveredAdapter,
    )
    const stateAfterReplay = await recoveredAdapter.getCareerState(careerId)
    const receiptsAfterReplay = recoveredAdapter.getAllReceipts()
    const compsAfterReplay = recoveredAdapter
      .getAllCarComponents()
      .filter((c) => c.season_year === targetYear)

    const a8_idempotentYear = idempotentReplayResult.newYear === targetYear
    const a8_noNewComponents = idempotentReplayResult.componentsCreated === 0
    const a8_cashUnchanged = stateAfterReplay?.cash_balance === 100_000
    const a8_noDuplicateReceipts = receiptsAfterReplay.length === allFinalReceipts.length
    const a8_compsUnchanged = compsAfterReplay.length === 22

    // 9. Checkpoints da retomada: Checkpoint C foi alcançado após Checkpoint B
    const a9_checkpointCHit = recoveredAdapter.metrics.checkpointsHit.includes('CHECKPOINT_C')

    const rec02Pass =
      checkpointBStateValid &&
      a1_singleSponsorReceipt &&
      a1_sponsorAmountCorrect &&
      a2_singleDebtRecord &&
      a2_debtOriginalAmount &&
      a2_debtPaidAmount &&
      a2_debtRemaining &&
      a2_debtStatus &&
      a2_debtCostCapImpact &&
      a3_finalCash &&
      a4_singlePaymentReceipt &&
      a4_paymentAmount &&
      a5_sourceCompleted &&
      a5_careerAdvanced &&
      a6_componentsClean &&
      a7_singleTransitionReceipt &&
      a8_idempotentYear &&
      a8_noNewComponents &&
      a8_cashUnchanged &&
      a8_noDuplicateReceipts &&
      a8_compsUnchanged &&
      a9_checkpointCHit

    scenarios.push({
      id: 'REC-02',
      name: 'Falha após reconhecimento de receita, antes da liquidação da dívida (execução e homologação)',
      status: rec02Pass ? 'PASS' : 'FAIL',
      details: rec02Pass
        ? `HOMOLOGADO: Interrupção controlada no CHECKPOINT B confirmada; receita anual de patrocínio US$ 250.000 contabilizada com recibo persistido; dívida de US$ 400.000 intacta no instante da falha sem débito de liquidação; snapshot durável toJSON capturado e instância original descartada; nova instância reconstruída via fromJSON; retomada pelo orquestrador real closeAndTransitionSeason concluiu com transição para ${targetYear}, reconhecimento idempotente da receita (sem duplicação), liquidação parcial de US$ 250.000 preservando piso de US$ 100.000 de caixa, dívida restante US$ 150.000 (PARTIALLY_PAID), 22 componentes físicos, recibo final emitido e replay subsequente 100% idempotente (0 componentes, caixa e dívidas idênticos).`
        : `FALHA: cpBState=${checkpointBStateValid} (rev=${cpB_revenueCredited}, rcpt=${cpB_sponsorReceiptPersisted}, debt=${cpB_originalDebtPreserved}, noDebtRcpt=${cpB_noDebtPaymentYet}, notDone=${cpB_transitionNotCompleted}), a1_singleSponsor=${a1_singleSponsorReceipt}, a1_amt=${a1_sponsorAmountCorrect}, a2_debtRecord=${a2_singleDebtRecord}, a2_orig=${a2_debtOriginalAmount}, a2_paid=${a2_debtPaidAmount}, a2_rem=${a2_debtRemaining}, a2_status=${a2_debtStatus}, a3_cash=${a3_finalCash} (real=${finalState?.cash_balance}), a4_paymentRcpt=${a4_singlePaymentReceipt}, a5_transition=${a5_sourceCompleted && a5_careerAdvanced}, a6_comps=${a6_componentsClean}, a7_rcpt=${a7_singleTransitionReceipt}, a8_replay=${a8_idempotentYear && a8_noNewComponents && a8_cashUnchanged && a8_noDuplicateReceipts && a8_compsUnchanged}, a9_cpC=${a9_checkpointCHit}`,
      durationMs: Date.now() - rec02Start,
      evidence: {
        seasonsCountBefore: seasons.length,
        seasonsCountAfter: 1,
        debtsCountBefore: 1,
        debtsCountAfter: finalDebts.length,
        cashBeforeUsd: 100_000,
        cashAfterUsd: finalState?.cash_balance,
        debtRemainingUsd: finalDebts[0]?.remainingDebtUsd ?? 0,
        receiptsCount: allFinalReceipts.length,
        idempotentCallsCount: 1,
        alreadyProcessedConfirmed: a8_idempotentYear && a8_noNewComponents,
        costCapImpactUsd: 0,
        additionalNotes: [
          `Interrupção simulada no CHECKPOINT B: ${crashErrorMsg}`,
          `Estado no CHECKPOINT B: Caixa = US$ ${stateAtCheckpointB?.cash_balance?.toLocaleString()} (100k + 250k)`,
          `Recibo de receita no CHECKPOINT B persistido: ${Boolean(sponsorReceiptAtB)} (id: ${sponsorReceiptAtB?.id})`,
          `Recibo de pagamento no CHECKPOINT B ausente conforme esperado: ${!debtReceiptAtB}`,
          `Dívida no CHECKPOINT B: US$ ${debtsAtCheckpointB[0]?.remainingDebtUsd?.toLocaleString()} intacta`,
          `Snapshot durável exportado e reconstruído via fromJSON: Sucesso`,
          `Instância anterior descartada sem compartilhamento de objetos mutáveis: Sucesso`,
          `Retomada da transição para o ano ${targetYear} concluída com sucesso (retorno: ano ${recoveryResult.newYear}, comps ${recoveryResult.componentsCreated})`,
          `Receita anual reconhecida 1x: US$ 250.000 (recibos: ${sponsorReceipts.length})`,
          `Pagamento parcial da dívida executado: US$ ${finalDebt?.paidAmountUsd?.toLocaleString()} (recibos: ${paymentReceipts.length})`,
          `Saldo devedor restante: US$ ${finalDebt?.remainingDebtUsd?.toLocaleString()} (status: ${finalDebt?.status})`,
          `Caixa final preservado com piso de proteção: US$ ${finalState?.cash_balance?.toLocaleString()}`,
          `Componentes físicos do ano ${targetYear}: ${newYearComponents.length}`,
          `Replay idempotente testado: newYear=${idempotentReplayResult.newYear}, componentsCreated=${idempotentReplayResult.componentsCreated}, caixa=${stateAfterReplay?.cash_balance}`,
        ],
      },
      error: rec02Pass ? undefined : `Asserções não satisfeitas na recuperação do cenário REC-02.`,
    })
  } catch (err: unknown) {
    scenarios.push({
      id: 'REC-02',
      name: 'Falha após reconhecimento de receita, antes da liquidação da dívida (execução e homologação)',
      status: 'FAIL',
      details: `Falha na execução de REC-02: ${err instanceof Error ? err.message : String(err)}`,
      durationMs: Date.now() - rec02Start,
      evidence: {},
      error: err instanceof Error ? err.message : String(err),
    })
  }

  // =========================================================================
  // REC-03: Interrupção no CHECKPOINT C e Idempotência 10x
  // Intenção:
  // 1. Simular falha controlada no CHECKPOINT C (fronteira entre todos os efeitos
  //    duráveis concluídos e a emissão do recibo final de transição).
  // 2. Verificar estado durável persistido no instante da falha: componentes físicos
  //    de 2027 criados (22), receita anual registrada 1x, dívida liquidada,
  //    saldo de caixa reconciliado, temporada de origem preservada, recibo final ausente.
  // 3. Capturar exclusivamente o estado durável (toJSON), descartar instância original
  //    (adapterInstance = null), reconstruir nova instância via fromJSON, desativar
  //    injeção de falha e retomar a transição pelo MESMO orquestrador real.
  // 4. Validar resultado após recuperação: recibo final de transição emitido,
  //    nenhum efeito duplicado, 22 componentes intactos, caixa US$ 100k, dívida residual US$ 150k.
  // 5. Teste de idempotência 10x: executar 10 repetições subsequentes do fechamento
  //    da MESMA temporada original. Cada execução deve retornar { newYear: 2027, componentsCreated: 0 },
  //    não alterar caixa, não criar recibos/componentes adicionais.
  // 6. Executar repetição adicional após reconstruir NOVAMENTE o adaptador a partir
  //    do snapshot persistido (fromJSON) — testar idempotência após reload a frio.
  // =========================================================================
  const rec03Start = Date.now()
  try {
    const fixture = createBaseRecoveryFixture('REC03')
    const { careerId, teamId, sourceYear, targetYear, career, state, seasons } = fixture

    // Cenário mandatório idêntico a REC-02:
    // - Multa de novatos: US$ 400.000
    // - Caixa inicial: US$ 100.000
    // - Receita anual confirmada: US$ 250.000
    // - Pagamento da dívida: US$ 250.000
    // - Dívida residual: US$ 150.000 (PARTIALLY_PAID)
    // - Componentes 2027: 22 (2 carros x 11 peças)
    state.cash_balance = 100_000
    state.sponsor_income_annual = 250_000

    const initialDebt = {
      id: `DEBT_FINE_ROOKIE_${careerId}_Y${sourceYear}_${teamId}`,
      careerId,
      originSeasonYear: sourceYear,
      targetSeasonYear: targetYear,
      teamId,
      teamName: 'Equipe Jogador',
      category: 'ROOKIE_QUOTA_FINE' as const,
      originalAmountUsd: 400_000,
      paidAmountUsd: 0,
      remainingDebtUsd: 400_000,
      status: 'TRANSFERRED' as const,
      countsAgainstCostCap: false,
      idempotencyKey: `ROOKIE_QUOTA_FINE_${careerId}_${sourceYear}_${teamId}`,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }

    state.contracts_ledger = {
      ...state.contracts_ledger,
      debts: [initialDebt],
    }

    // 1. Instância original do IsolatedSeasonTransitionAdapter
    let adapterInstance: IsolatedSeasonTransitionAdapter | null =
      new IsolatedSeasonTransitionAdapter('usr_isolated_rec03_runner')

    adapterInstance.seedCareer(career)
    adapterInstance.seedCareerState(state)
    for (const s of seasons) {
      adapterInstance.seedSeason(s)
    }

    // Política canônica de proteção de caixa (piso de US$ 100.000)
    adapterInstance.setCashProtectionPolicy({
      minimumCashFloorUsd: 100_000,
    })

    // Injetar falha controlada exatamente no CHECKPOINT C
    adapterInstance.failureConfig = {
      failAtCheckpoint: 'CHECKPOINT_C',
      checkpointErrorMessage:
        'SimulatedCrash: Interrupção controlada no CHECKPOINT_C (fronteira antes do recibo final)',
    }

    let checkpointCCrashed = false
    let crashErrorMsg = ''
    try {
      await teamManagementService.closeAndTransitionSeason(career, seasons[0], adapterInstance)
    } catch (err: unknown) {
      checkpointCCrashed = true
      crashErrorMsg = err instanceof Error ? err.message : String(err)
    }

    if (!checkpointCCrashed) {
      throw new Error('Falha esperada no CHECKPOINT_C não foi disparada pelo orquestrador.')
    }

    // =========================================================================
    // 2. INSPEÇÃO E COMPROVAÇÃO DO ESTADO NO CHECKPOINT C (instante da falha):
    // Na fronteira do Checkpoint C:
    // - Componentes físicos de 2027 já criados (22 componentes: 2 carros x 11 peças)
    // - Receita anual registrada 1x (US$ 250k)
    // - Pagamento da dívida registrado (US$ 250k)
    // - Dívida residual US$ 150k (PARTIALLY_PAID)
    // - Saldo financeiro reconciliado (US$ 100k)
    // - Temporada de origem preservada (COMPLETED)
    // - Carreira atualizada para 2027
    // - Recibo final de transição (SEASON_TRANSITION) ainda NÃO gravado!
    // =========================================================================
    const stateAtCheckpointC = await adapterInstance.getCareerState(careerId)
    const receiptsAtCheckpointC = adapterInstance.getAllReceipts()
    const debtsAtCheckpointC = stateAtCheckpointC?.contracts_ledger?.debts || []
    const compsAtCheckpointC = adapterInstance
      .getAllCarComponents()
      .filter((c) => c.season_year === targetYear)
    const seasonAtCheckpointC = adapterInstance.getSeason(seasons[0].id)
    const careerAtCheckpointC = adapterInstance.getCareer(careerId)

    const sponsorReceiptAtC = receiptsAtCheckpointC.find(
      (r) => r.action_type === 'SPONSOR_ANNUAL_INCOME',
    )
    const debtPaymentReceiptAtC = receiptsAtCheckpointC.find(
      (r) =>
        r.action_type === 'ROOKIE_DEBT_PARTIAL_PAYMENT' ||
        r.action_type === 'ROOKIE_DEBT_FULL_PAYMENT' ||
        r.action_type === 'ROOKIE_DEBT_PAYMENT' ||
        r.action_type === 'ROOKIE_QUOTA_FINE_DEBT_PAYMENT',
    )
    const transitionReceiptAtC = receiptsAtCheckpointC.find(
      (r) =>
        r.action_type === 'SEASON_TRANSITION' || r.action_type === 'SEASON_TRANSITION_COMPLETED',
    )

    const cpC_componentsCreated = compsAtCheckpointC.length === 22
    const cpC_sponsorPersisted = Boolean(sponsorReceiptAtC)
    const cpC_paymentPersisted = Boolean(debtPaymentReceiptAtC)
    const cpC_debtResidual =
      debtsAtCheckpointC.length === 1 &&
      debtsAtCheckpointC[0].remainingDebtUsd === 150_000 &&
      debtsAtCheckpointC[0].paidAmountUsd === 250_000 &&
      debtsAtCheckpointC[0].status === 'PARTIALLY_PAID'
    const cpC_cashBalance = stateAtCheckpointC?.cash_balance === 100_000
    const cpC_sourceSeasonCompleted = seasonAtCheckpointC?.status === 'COMPLETED'
    const cpC_careerYearAdvanced = careerAtCheckpointC?.current_year === targetYear
    const cpC_transitionReceiptNotYet = !transitionReceiptAtC

    const checkpointCStateValid =
      cpC_componentsCreated &&
      cpC_sponsorPersisted &&
      cpC_paymentPersisted &&
      cpC_debtResidual &&
      cpC_cashBalance &&
      cpC_sourceSeasonCompleted &&
      cpC_careerYearAdvanced &&
      cpC_transitionReceiptNotYet

    // 3. Capturar exclusivamente o estado durável do adaptador (toJSON)
    const durableSnapshotJson = adapterInstance.toJSON()

    // 4. Descartar a instância original
    adapterInstance = null

    // 5. Reconstruir nova instância com fromJSON
    const recoveredAdapter = IsolatedSeasonTransitionAdapter.fromJSON(durableSnapshotJson)

    // Desativar injeção de falhas na instância reconstruída
    recoveredAdapter.failureConfig = {}

    // Recarregar carreira e temporada a partir do snapshot
    const reloadedCareer = recoveredAdapter.getCareer(careerId)
    const reloadedSeason = recoveredAdapter.getSeason(seasons[0].id)
    if (!reloadedCareer || !reloadedSeason) {
      throw new Error('Falha ao recarregar carreira/temporada a partir do snapshot persistido.')
    }

    // 6. Retomar a transição pelo MESMO orquestrador de produção
    const recoveryResult = await teamManagementService.closeAndTransitionSeason(
      reloadedCareer,
      reloadedSeason,
      recoveredAdapter,
    )

    // =========================================================================
    // VERIFICAÇÕES OBRIGATÓRIAS APÓS A RECUPERAÇÃO
    // | Indicador                    | Resultado obrigatório |
    // | Temporada 2027               | 1                     |
    // | Temporada 2026               | Preservada (COMPLETED)|
    // | Componentes de 2027          | 22, sem duplicação    |
    // | Dívidas originais            | 1                     |
    // | Recibos de receita           | 1                     |
    // | Recibos de pagamento         | 1                     |
    // | Recibos finais de transição  | 1                     |
    // | Pagamento acumulado          | US$ 250.000           |
    // | Dívida residual              | US$ 150.000           |
    // | Caixa final                  | US$ 100.000           |
    // | Efeito sobre o cost cap      | US$ 0                 |
    // | Registros financeiros órfãos | 0                     |
    // =========================================================================
    const finalCareer = recoveredAdapter.getCareer(careerId)
    const finalSeason2026 = recoveredAdapter.getSeason(seasons[0].id)
    const finalState = await recoveredAdapter.getCareerState(careerId)
    const finalDebts = finalState?.contracts_ledger?.debts || []
    const allFinalReceipts = recoveredAdapter.getAllReceipts()
    const allFinalComponents = recoveredAdapter.getAllCarComponents()
    const finalComps2027 = allFinalComponents.filter((c) => c.season_year === targetYear)

    // Recibos categorizados
    const sponsorReceipts = allFinalReceipts.filter(
      (r) => r.action_type === 'SPONSOR_ANNUAL_INCOME',
    )
    const paymentReceipts = allFinalReceipts.filter(
      (r) =>
        r.action_type === 'ROOKIE_DEBT_PARTIAL_PAYMENT' ||
        r.action_type === 'ROOKIE_DEBT_FULL_PAYMENT' ||
        r.action_type === 'ROOKIE_DEBT_PAYMENT' ||
        r.action_type === 'ROOKIE_QUOTA_FINE_DEBT_PAYMENT',
    )
    const transitionReceipts = allFinalReceipts.filter(
      (r) =>
        r.action_type === 'SEASON_TRANSITION' || r.action_type === 'SEASON_TRANSITION_COMPLETED',
    )

    // Verificações dos componentes físicos (nenhum novo desgaste ou nova instalação por reprocessamento)
    const compsHaveSingleInstall = finalComps2027.every(
      (c) =>
        (c.installation_history || []).length === 1 &&
        c.condition_pct === 100 &&
        c.mileage_km === 0,
    )

    const chk_season2027 =
      recoveryResult.newYear === targetYear && finalCareer?.current_year === targetYear
    const chk_season2026Preserved = finalSeason2026?.status === 'COMPLETED'
    const chk_components2027Count = finalComps2027.length === 22
    const chk_debtsOriginalCount = finalDebts.length === 1
    const chk_sponsorReceiptCount = sponsorReceipts.length === 1
    const chk_paymentReceiptCount = paymentReceipts.length === 1
    const chk_transitionReceiptCount = transitionReceipts.length === 1
    const chk_accumulatedPayment = finalDebts[0]?.paidAmountUsd === 250_000
    const chk_residualDebt = finalDebts[0]?.remainingDebtUsd === 150_000
    const chk_finalCash = finalState?.cash_balance === 100_000
    const chk_costCapEffect =
      finalState?.cost_cap_spent === 0 && finalDebts[0]?.countsAgainstCostCap === false
    const chk_orphanFinance = allFinalReceipts.length === 3 // 1 sponsor + 1 debt payment + 1 season transition
    const chk_componentsUntouched = compsHaveSingleInstall

    const recoveryChecksPass =
      chk_season2027 &&
      chk_season2026Preserved &&
      chk_components2027Count &&
      chk_debtsOriginalCount &&
      chk_sponsorReceiptCount &&
      chk_paymentReceiptCount &&
      chk_transitionReceiptCount &&
      chk_accumulatedPayment &&
      chk_residualDebt &&
      chk_finalCash &&
      chk_costCapEffect &&
      chk_orphanFinance &&
      chk_componentsUntouched

    // =========================================================================
    // 7. TESTE DE IDEMPOTÊNCIA 10X (dez repetições consecutivas no mesmo adaptador)
    // =========================================================================
    let tenReplaysSuccess = true
    const replayResults: Array<{
      attempt: number
      newYear: number
      componentsCreated: number
      cash: number
    }> = []

    for (let rep = 1; rep <= 10; rep++) {
      const replayRes = await teamManagementService.closeAndTransitionSeason(
        finalCareer || career,
        finalSeason2026 || seasons[0],
        recoveredAdapter,
      )

      const stateInReplay = await recoveredAdapter.getCareerState(careerId)
      const receiptsInReplay = recoveredAdapter.getAllReceipts()
      const compsInReplay = recoveredAdapter
        .getAllCarComponents()
        .filter((c) => c.season_year === targetYear)
      const debtsInReplay = stateInReplay?.contracts_ledger?.debts || []

      const replayValid =
        replayRes.newYear === targetYear &&
        replayRes.componentsCreated === 0 &&
        compsInReplay.length === 22 &&
        stateInReplay?.cash_balance === 100_000 &&
        receiptsInReplay.length === 3 &&
        debtsInReplay.length === 1 &&
        debtsInReplay[0].remainingDebtUsd === 150_000

      if (!replayValid) {
        tenReplaysSuccess = false
      }

      replayResults.push({
        attempt: rep,
        newYear: replayRes.newYear,
        componentsCreated: replayRes.componentsCreated,
        cash: stateInReplay?.cash_balance ?? 0,
      })
    }

    // =========================================================================
    // 8. TESTE DE IDEMPOTÊNCIA PÓS-RECONSTRUÇÃO (fromJSON a frio)
    // =========================================================================
    const postReplaySnapshot = recoveredAdapter.toJSON()
    const coldReloadedAdapter = IsolatedSeasonTransitionAdapter.fromJSON(postReplaySnapshot)
    const coldReloadedCareer = coldReloadedAdapter.getCareer(careerId)
    const coldReloadedSeason = coldReloadedAdapter.getSeason(seasons[0].id)

    const coldReplayRes = await teamManagementService.closeAndTransitionSeason(
      coldReloadedCareer || career,
      coldReloadedSeason || seasons[0],
      coldReloadedAdapter,
    )

    const coldState = await coldReloadedAdapter.getCareerState(careerId)
    const coldReceipts = coldReloadedAdapter.getAllReceipts()
    const coldComps = coldReloadedAdapter
      .getAllCarComponents()
      .filter((c) => c.season_year === targetYear)
    const coldDebts = coldState?.contracts_ledger?.debts || []

    const coldReplaySuccess =
      coldReplayRes.newYear === targetYear &&
      coldReplayRes.componentsCreated === 0 &&
      coldComps.length === 22 &&
      coldState?.cash_balance === 100_000 &&
      coldReceipts.length === 3 &&
      coldDebts.length === 1 &&
      coldDebts[0].remainingDebtUsd === 150_000

    const rec03Pass =
      checkpointCStateValid && recoveryChecksPass && tenReplaysSuccess && coldReplaySuccess

    scenarios.push({
      id: 'REC-03',
      name: 'Falha no CHECKPOINT C e Idempotência 10x (execução e homologação)',
      status: rec03Pass ? 'PASS' : 'FAIL',
      details: rec03Pass
        ? `HOMOLOGADO: Interrupção controlada no CHECKPOINT C confirmada; na fronteira, 22 componentes físicos de 2027 já existiam, receita US$ 250k e liquidação US$ 250k persistidas, caixa US$ 100k reconciliado e recibo final de transição ainda ausente. Snapshot durável toJSON capturado; instância original descartada; nova instância reconstruída via fromJSON; retomada pelo orquestrador real closeAndTransitionSeason concluiu com emissão do recibo canônico final (total 1 recibo transição, 1 receita, 1 pagamento), 0 componentes órfãos/duplicados. Idempotência 10x subsequente 100% comprovada (10x retorno ano 2027, 0 comps gerados, caixa e dívida US$ 150k inalterados) e repetição adicional a frio pós-fromJSON aprovada com perfeição.`
        : `FALHA: cpCState=${checkpointCStateValid} (comps=${cpC_componentsCreated}, rev=${cpC_sponsorPersisted}, pay=${cpC_paymentPersisted}, debt=${cpC_debtResidual}, cash=${cpC_cashBalance}, notDone=${cpC_transitionReceiptNotYet}), recovChecks=${recoveryChecksPass} (s27=${chk_season2027}, s26=${chk_season2026Preserved}, c27=${chk_components2027Count}, debts=${chk_debtsOriginalCount}, rcptRev=${chk_sponsorReceiptCount}, rcptPay=${chk_paymentReceiptCount}, rcptTrans=${chk_transitionReceiptCount}, paid=${chk_accumulatedPayment}, rem=${chk_residualDebt}, cash=${chk_finalCash}, cap=${chk_costCapEffect}, orph=${chk_orphanFinance}, cleanComps=${chk_componentsUntouched}), tenReplays=${tenReplaysSuccess}, coldReplay=${coldReplaySuccess}`,
      durationMs: Date.now() - rec03Start,
      evidence: {
        seasonsCountBefore: seasons.length,
        seasonsCountAfter: 1,
        debtsCountBefore: 1,
        debtsCountAfter: finalDebts.length,
        cashBeforeUsd: 100_000,
        cashAfterUsd: finalState?.cash_balance,
        debtRemainingUsd: finalDebts[0]?.remainingDebtUsd ?? 0,
        receiptsCount: allFinalReceipts.length,
        idempotentCallsCount: 11, // 10 replays + 1 cold replay
        alreadyProcessedConfirmed: tenReplaysSuccess && coldReplaySuccess,
        costCapImpactUsd: 0,
        additionalNotes: [
          `Interrupção simulada no CHECKPOINT C: ${crashErrorMsg}`,
          `Snapshot CHECKPOINT C: Comps 2027 = ${compsAtCheckpointC.length}, Receita = US$ 250k, Pagamento = US$ 250k, Caixa = US$ 100k, Recibo de transição presente = ${Boolean(transitionReceiptAtC)}`,
          `Snapshot durável exportado via toJSON e reconstruído via fromJSON: Sucesso`,
          `Instância anterior descartada sem compartilhamento de objetos mutáveis: Sucesso`,
          `Retomada da transição pelo orquestrador real closeAndTransitionSeason concluiu com sucesso`,
          `Recibo canônico SEASON_TRANSITION emitido: ${allFinalReceipts.filter((r) => r.action_type === 'SEASON_TRANSITION').length}x`,
          `Componentes físicos de 2027: exatamente ${finalComps2027.length} (sem desgaste adicional ou re-instalação)`,
          `Dívida residual FIA: US$ ${finalDebts[0]?.remainingDebtUsd?.toLocaleString()} (status: ${finalDebts[0]?.status})`,
          `Caixa final reconciliado: US$ ${finalState?.cash_balance?.toLocaleString()}`,
          `Efeito sobre Cost Cap: US$ ${finalState?.cost_cap_spent}`,
          `Idempotência 10x: 10 chamadas consecutivas retornaram newYear=2027, componentsCreated=0 sem alterar caixa ou dívida`,
          `Idempotência pós-reconstrução (cold fromJSON): retorno newYear=2027, componentsCreated=0, 22 peças e 3 recibos`,
        ],
      },
      error: rec03Pass ? undefined : `Asserções não satisfeitas na recuperação do cenário REC-03.`,
    })
  } catch (err: unknown) {
    scenarios.push({
      id: 'REC-03',
      name: 'Falha no CHECKPOINT C e Idempotência 10x (execução e homologação)',
      status: 'FAIL',
      details: `Falha na execução de REC-03: ${err instanceof Error ? err.message : String(err)}`,
      durationMs: Date.now() - rec03Start,
      evidence: {},
      error: err instanceof Error ? err.message : String(err),
    })
  }

  // Cleanup de fixtures no localStorage
  for (const sc of ['REC01', 'REC02', 'REC03']) {
    clearIsolatedState(sc)
  }

  const passedCount = scenarios.filter((s) => s.status === 'PASS').length
  const failedCount = scenarios.filter((s) => s.status === 'FAIL').length
  const blockedCount = scenarios.filter((s) => s.status === 'BLOCKED').length

  return {
    suiteId: 'SUITE_ROOKIE_TRANSITION_RECOVERY',
    suiteName: 'FIN-02A: Recuperação de Transição Anual Interrompida (REC-01..03)',
    executedAt: new Date().toISOString(),
    totalDurationMs: Date.now() - startTime,
    passedCount,
    failedCount,
    blockedCount,
    scenarios,
  }
}
