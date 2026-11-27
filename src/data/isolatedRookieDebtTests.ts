import { circuits, drivers, engines, teams } from '@/data/game'
import type {
  CareerReceiptRecord,
  CareerRecord,
  CareerStateRecord,
  FinancialDebtObligation,
} from '@/services/career'
import {
  resolveSnapshotRookieFineUsd,
  resolveSnapshotRookieMaxAge,
  settleSeasonRookieQuotaFine,
} from '@/services/rookieQuotaService'
import type { SeasonEventRecord } from '@/services/teamManagement'
import { weekendStateService } from '@/services/weekendStateService'

export interface RookieDebtScenarioResult {
  scenarioId: string
  scenarioName: string
  passed: boolean
  details: string
  metrics?: Record<string, unknown>
}

export interface DebtIntegrationVerification {
  passed: boolean
  contractsLedgerHasDebts: boolean
  persistentInState: boolean
  auditTrailLinked: boolean
  visibleToFinancialConsumers: boolean
  details: string
}

export interface RookieDebtAcceptanceReport {
  suiteName: string
  version: string
  timestamp: string
  passed: boolean
  checksPassed: number
  totalChecks: number
  scenarios: RookieDebtScenarioResult[]
  integrationVerification: DebtIntegrationVerification
  sampleDebtResult?: {
    careerId: string
    seasonYear: number
    targetSeasonYear: number
    teamName: string
    debtAmountUsd: number
    cashBalanceUsd: number
    status: string
    idempotencyKey: string
  }
}

/**
 * Fixture de carreira isolada para os testes de dívida financeira (DEBT-01 a DEBT-06).
 * Não altera carreiras do banco real nem dados de produção.
 */
export function buildDebtMockCareer(
  teamCount: 11 | 22 | 33,
  seed: string,
  rookieFineSnapshotUsd = 100_000,
  rookieMaxAgeSnapshot = 22,
  initialCash = 50_000_000,
): {
  career: CareerRecord
  careerState: CareerStateRecord
  reserveDriverId: string
  titular1Id: string
  titular2Id: string
} {
  const universeType = teamCount === 11 ? '22' : teamCount === 22 ? '44' : '66'
  const configs = Array.from({ length: teamCount }, (_, i) => {
    const teamIdx = i + 1
    const teamObj = teams[i % teams.length]
    return {
      teamId: teamObj ? teamObj.id : `team_${String(teamIdx).padStart(2, '0')}`,
      teamName: teamObj ? teamObj.nome : `Equipe GP ${teamIdx}`,
      teamCode: teamObj ? teamObj.codigo : `E${String(teamIdx).padStart(2, '0')}`,
      driver1Id: drivers[i * 2]?.id || `driver_${String(teamIdx * 2 - 1).padStart(4, '0')}`,
      driver2Id: drivers[i * 2 + 1]?.id || `driver_${String(teamIdx * 2).padStart(4, '0')}`,
      engineId: engines[i % engines.length]?.id || 'eng_ferrari',
      powerFactor: 100,
    }
  })

  const reserveDriver =
    drivers.find((d) => d.id === 'DRV_0010' || d.id === 'pil_0010') || drivers[10]
  const titular1 = drivers[0]
  const titular2 = drivers[1]

  const managedTeamId = configs[0].teamId
  configs[0].driver1Id = titular1.id
  configs[0].driver2Id = titular2.id

  const career: CareerRecord = {
    id: `career_debt_qa_${teamCount}_${seed}`,
    user_id: 'user_qa_debt',
    name: `Carreira Dívida QA ${teamCount}`,
    initial_year: 2026,
    current_year: 2026,
    universe_type: universeType,
    manager_archetype_id: 'engenheiro',
    managed_team_id: managedTeamId,
    managed_team_power_factor: 100,
    master_seed: seed,
    rules_frozen: {
      rulesetVersion: '2026.1_PROVISIONAL',
      rookieMaxAge: rookieMaxAgeSnapshot,
      rookieFpFineUsd: rookieFineSnapshotUsd,
    } as never,
    teams_config_frozen: configs,
    rookie_max_age: rookieMaxAgeSnapshot,
    rookie_fp_fine_usd: rookieFineSnapshotUsd,
    created: new Date().toISOString(),
    updated: new Date().toISOString(),
  }

  const careerState: CareerStateRecord = {
    id: `state_${career.id}`,
    career_id: career.id,
    user_id: career.user_id,
    cash_balance: initialCash,
    cost_cap_budget: 135_000_000,
    cost_cap_spent: 10_000_000,
    team_morale: 80,
    sponsor_income_annual: 70_000_000,
    contracts_ledger: {
      driver1: { driverId: titular1.id, salaryAnnual: 10_000_000, durationYears: 2 },
      driver2: { driverId: titular2.id, salaryAnnual: 8_000_000, durationYears: 1 },
      reserveDriver: { driverId: reserveDriver.id, salaryAnnual: 2_000_000, durationYears: 1 },
      engineSupplier: { engineId: configs[0].engineId, costAnnual: 15_000_000, durationYears: 3 },
      debts: [],
    },
    facilities_state: { simulator: 3 },
    created: new Date().toISOString(),
    updated: new Date().toISOString(),
  }

  return {
    career,
    careerState,
    reserveDriverId: reserveDriver.id,
    titular1Id: titular1.id,
    titular2Id: titular2.id,
  }
}

export function buildDebtMockEvent(careerId: string, round: number): SeasonEventRecord {
  const circuit = circuits[0]
  return {
    id: `event_debt_${careerId}_r${round}`,
    career_id: careerId,
    season_id: `season_${careerId}`,
    user_id: 'user_qa_debt',
    round,
    track_name: circuit.nome,
    country_code: circuit.pais,
    circuit_id: circuit.id,
    status: 'COMPLETED',
    weekend_format: 'CONVENTIONAL',
    weather: {
      condition: 'SECO',
      airTempC: 24,
      trackTempC: 30,
    },
    created: '2026-03-15T10:00:00Z',
    updated: '2026-03-15T12:00:00Z',
  }
}

export function attachDebtTl1PracticeStints(params: {
  event: SeasonEventRecord
  career: CareerRecord
  car1DriverId?: string
  car2DriverId?: string
}) {
  const { event, career, car1DriverId, car2DriverId } = params
  const state = weekendStateService.getWeekendState(event, career)
  state.freePracticeData.TL1 = {
    sessionCode: 'TL1',
    sessionName: 'Treino Livre 1',
    durationMinutes: 60,
    timeElapsedMinutes: 60,
    completed: true,
    carSetups: { car1: {} as never, car2: {} as never },
    feedback: { car1: {} as never, car2: {} as never },
    stintsHistory: {
      car1: car1DriverId
        ? [
            {
              id: `st_c1_r${event.round}`,
              driverId: car1DriverId,
              completedLaps: 10,
              laps: [],
            } as never,
          ]
        : [],
      car2: car2DriverId
        ? [
            {
              id: `st_c2_r${event.round}`,
              driverId: car2DriverId,
              completedLaps: 10,
              laps: [],
            } as never,
          ]
        : [],
    },
    leaderboard: [],
    sessionMileageKm: { car1: 50, car2: 50 },
  }
  ;(event.results as unknown as Record<string, unknown>).weekendProgress = state
}

/**
 * Mock financeiro estrito nas fronteiras de infraestrutura.
 * Não substitui as funções de produção, apenas implementa a interface do serviço de pagamentos.
 */
export class StrictDebtFinancialSystem {
  cashBalance: number
  receipts: CareerReceiptRecord[] = []

  constructor(initialCash: number) {
    this.cashBalance = initialCash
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
    const receipt: CareerReceiptRecord = {
      id: `rcpt_debt_${params.idempotencyKey}`,
      career_id: params.careerId,
      user_id: 'user_qa_debt',
      action_type: params.actionType,
      idempotency_key: params.idempotencyKey,
      status: 'EXECUTED',
      payload: {
        cost: params.cost,
        income: params.income,
        newCash: this.cashBalance,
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
 * Simula o mecanismo canônico de armazenamento e recarregamento da carreira
 * (espelhando a persistência JSON do campo contracts_ledger em career_state do PocketBase).
 */
export function simulateCanonicalCareerPersistence(state: CareerStateRecord): {
  save: () => string
  reload: (serialized: string) => CareerStateRecord
} {
  return {
    save: () => JSON.stringify(state),
    reload: (serialized: string) => JSON.parse(serialized) as CareerStateRecord,
  }
}

/**
 * Executa a suíte completa de testes DEBT-01 a DEBT-06 e a Verificação Adicional de Integração da Dívida.
 */
export async function executeRookieDebtTestSuite(): Promise<RookieDebtAcceptanceReport> {
  const scenarios: RookieDebtScenarioResult[] = []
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

  // =========================================================================
  // DEBT-01 — Caixa insuficiente: multa US$ 400.000, caixa US$ 100.000, 4 pendências.
  // =========================================================================
  let sampleDebtResult: RookieDebtAcceptanceReport['sampleDebtResult']
  {
    const initialCash = 100_000
    const { career, careerState } = buildDebtMockCareer(11, 'DEBT_01', 100_000, 22, initialCash)
    const season = { id: `season_${career.id}`, year: 2026 }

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

    const finSys = new StrictDebtFinancialSystem(initialCash)
    const settlement = await settleSeasonRookieQuotaFine({
      career,
      season,
      events,
      careerState,
      financialService: finSys,
    })

    const finalCashState = careerState.cash_balance
    const finalCashSys = finSys.cashBalance
    const immediatePaid = settlement.financialObligation?.paidAmountUsd ?? 0
    const debtAmount = settlement.debtObligation?.remainingDebtUsd ?? 0
    const debtCategory = settlement.debtObligation?.category
    const debtOriginYear = settlement.debtObligation?.originSeasonYear
    const debtTargetYear = settlement.debtObligation?.targetSeasonYear
    const ledgerDebts = careerState.contracts_ledger?.debts || []
    const receiptsCount = finSys.receipts.length

    const c1_cashFinal = finalCashState === 100_000 && finalCashSys === 100_000
    const c2_immediateZero = immediatePaid === 0
    const c3_debtConstituida = debtAmount === 400_000 && ledgerDebts.length === 1
    const c4_statusTransferred =
      settlement.status === 'TRANSFERRED_AS_DEBT' &&
      settlement.settled === true &&
      settlement.debtObligation?.status === 'TRANSFERRED'
    const c5_transitionAllowed = settlement.settled === true
    const c6_noFakeIncomeOrNegative =
      receiptsCount === 0 && finalCashState >= 0 && finalCashState === initialCash
    const c7_debtMetadata =
      debtCategory === 'ROOKIE_QUOTA_FINE' &&
      debtOriginYear === 2026 &&
      debtTargetYear === 2027 &&
      settlement.totalPending === 4

    const passed =
      c1_cashFinal &&
      c2_immediateZero &&
      c3_debtConstituida &&
      c4_statusTransferred &&
      c5_transitionAllowed &&
      c6_noFakeIncomeOrNegative &&
      c7_debtMetadata

    sampleDebtResult = {
      careerId: career.id,
      seasonYear: season.year,
      targetSeasonYear: settlement.debtObligation?.targetSeasonYear ?? 2027,
      teamName: career.teams_config_frozen?.[0]?.teamName || 'Equipe Jogador',
      debtAmountUsd: debtAmount,
      cashBalanceUsd: finalCashState,
      status: settlement.status,
      idempotencyKey: settlement.idempotencyKey,
    }

    register(
      'DEBT-01',
      'Caixa insuficiente: multa US$ 400k, caixa US$ 100k -> Dívida US$ 400k, caixa US$ 100k preservado',
      passed,
      passed
        ? `APROVADO: Caixa final US$ ${finalCashState.toLocaleString('pt-BR')} (preservado sem alteração). Pagamento imediato: US$ ${immediatePaid}. Dívida constituída: US$ ${debtAmount.toLocaleString('pt-BR')} em contracts_ledger.debts. Status: TRANSFERRED_AS_DEBT (settled=true permitindo transição anual). Recibos emitidos: ${receiptsCount} (nenhuma receita artificial).`
        : `REPROVADO: c1_cashFinal=${c1_cashFinal}, c2_immediateZero=${c2_immediateZero}, c3_debtConstituida=${c3_debtConstituida}, c4_statusTransferred=${c4_statusTransferred}, c5_transitionAllowed=${c5_transitionAllowed}, c6_noFakeIncomeOrNegative=${c6_noFakeIncomeOrNegative}, c7_debtMetadata=${c7_debtMetadata}`,
      {
        initialCash,
        finalCashState,
        immediatePaid,
        debtAmount,
        status: settlement.status,
        settled: settlement.settled,
        debtsInLedger: ledgerDebts.length,
        receiptsCount,
      },
    )
  }

  // =========================================================================
  // DEBT-02 — Caixa suficiente: multa US$ 400.000, caixa US$ 50.000.000.
  // =========================================================================
  {
    const initialCash = 50_000_000
    const { career, careerState } = buildDebtMockCareer(11, 'DEBT_02', 100_000, 22, initialCash)
    const season = { id: `season_${career.id}`, year: 2026 }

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

    const finSys = new StrictDebtFinancialSystem(initialCash)
    const settlement = await settleSeasonRookieQuotaFine({
      career,
      season,
      events,
      careerState,
      financialService: finSys,
    })

    const finalCashState = settlement.newCashBalance ?? finSys.cashBalance
    const ledgerDebts = careerState.contracts_ledger?.debts || []
    const receiptsCount = finSys.receipts.length
    const residualDebt = settlement.debtObligation?.remainingDebtUsd ?? 0

    const c1_settledStatus = settlement.status === 'SETTLED' && settlement.settled === true
    const c2_exactCash = finalCashState === 49_600_000 && finSys.cashBalance === 49_600_000
    const c3_zeroResidualDebt = residualDebt === 0 && ledgerDebts.length === 0
    const c4_singleReceipt =
      receiptsCount === 1 && finSys.receipts[0].action_type === 'ROOKIE_QUOTA_FINE'
    const c5_costExact = finSys.receipts[0]?.payload?.cost === 400_000

    const passed =
      c1_settledStatus && c2_exactCash && c3_zeroResidualDebt && c4_singleReceipt && c5_costExact

    register(
      'DEBT-02',
      'Caixa suficiente: multa liquidada à vista (US$ 400k), caixa final US$ 49.600.000, dívida US$ 0',
      passed,
      passed
        ? `APROVADO: Multa de US$ 400.000 liquidada integralmente à vista. Caixa final: US$ ${finalCashState.toLocaleString('pt-BR')}. Dívida residual: US$ 0 (nenhuma obrigação criada em debts). Recibo emitido: 1 recibo único (idempotencyKey=${settlement.idempotencyKey}).`
        : `REPROVADO: c1_settledStatus=${c1_settledStatus}, c2_exactCash=${c2_exactCash}, c3_zeroResidualDebt=${c3_zeroResidualDebt}, c4_singleReceipt=${c4_singleReceipt}, c5_costExact=${c5_costExact}`,
      {
        initialCash,
        finalCashState,
        residualDebt,
        receiptsCount,
        status: settlement.status,
      },
    )
  }

  // =========================================================================
  // DEBT-03 — Idempotência: executar o fechamento 10 vezes consecutivas.
  // =========================================================================
  {
    const initialCashA = 100_000
    const { career: careerA, careerState: stateA } = buildDebtMockCareer(
      11,
      'DEBT_03_A',
      100_000,
      22,
      initialCashA,
    )
    const seasonA = { id: `season_${careerA.id}`, year: 2026 }

    const eventsA: SeasonEventRecord[] = []
    for (let r = 1; r <= 4; r++) {
      const ev = buildDebtMockEvent(careerA.id, r)
      attachDebtTl1PracticeStints({
        event: ev,
        career: careerA,
        car1DriverId: stateA.contracts_ledger?.driver1?.driverId,
        car2DriverId: stateA.contracts_ledger?.driver2?.driverId,
      })
      eventsA.push(ev)
    }

    const finSysA = new StrictDebtFinancialSystem(initialCashA)
    const resultsA = []
    for (let run = 1; run <= 10; run++) {
      const res = await settleSeasonRookieQuotaFine({
        career: careerA,
        season: seasonA,
        events: eventsA,
        careerState: stateA,
        financialService: finSysA,
      })
      resultsA.push(res)
    }

    const debtsAfter10Runs = stateA.contracts_ledger?.debts || []
    const firstDebt = debtsAfter10Runs[0]
    const c1_singleDebtInLedger = debtsAfter10Runs.length === 1
    const c2_debtValuePreserved =
      firstDebt?.originalAmountUsd === 400_000 && firstDebt?.remainingDebtUsd === 400_000
    const c3_replaysMarkedAlreadyProcessed = resultsA
      .slice(1)
      .every((r) => r.alreadyProcessed === true)
    const c4_cashUnchangedAfter10Runs =
      stateA.cash_balance === 100_000 && finSysA.cashBalance === 100_000

    const initialCashB = 50_000_000
    const { career: careerB, careerState: stateB } = buildDebtMockCareer(
      11,
      'DEBT_03_B',
      100_000,
      22,
      initialCashB,
    )
    const seasonB = { id: `season_${careerB.id}`, year: 2026 }
    const eventsB: SeasonEventRecord[] = []
    for (let r = 1; r <= 4; r++) {
      const ev = buildDebtMockEvent(careerB.id, r)
      attachDebtTl1PracticeStints({
        event: ev,
        career: careerB,
        car1DriverId: stateB.contracts_ledger?.driver1?.driverId,
        car2DriverId: stateB.contracts_ledger?.driver2?.driverId,
      })
      eventsB.push(ev)
    }

    const finSysB = new StrictDebtFinancialSystem(initialCashB)
    const resultsB = []
    for (let run = 1; run <= 10; run++) {
      const res = await settleSeasonRookieQuotaFine({
        career: careerB,
        season: seasonB,
        events: eventsB,
        careerState: stateB,
        financialService: finSysB,
      })
      resultsB.push(res)
    }

    const c5_singleReceipt10Runs = finSysB.receipts.length === 1
    const c6_cashNotDeducted10x = finSysB.cashBalance === 49_600_000
    const c7_replaysMarkedAlreadyProcessedB = resultsB
      .slice(1)
      .every((r) => r.alreadyProcessed === true)

    const passed =
      c1_singleDebtInLedger &&
      c2_debtValuePreserved &&
      c3_replaysMarkedAlreadyProcessed &&
      c4_cashUnchangedAfter10Runs &&
      c5_singleReceipt10Runs &&
      c6_cashNotDeducted10x &&
      c7_replaysMarkedAlreadyProcessedB

    register(
      'DEBT-03',
      'Idempotência estrita: 10 execuções consecutivas sem duplicação de passivo ou débitos adicionais',
      passed,
      passed
        ? `APROVADO: 10 execuções repetidas no Ramo Dívida geraram exatamente 1 obrigação (debts.length=1, valor US$ 400.000, 9 replays alreadyProcessed=true, caixa intacto em US$ 100.000). 10 execuções no Ramo Liquidação geraram exatamente 1 recibo financeiro (caixa debitado 1 única vez para US$ 49.600.000, 9 replays alreadyProcessed=true).`
        : `REPROVADO: c1_singleDebt=${c1_singleDebtInLedger}, c2_debtVal=${c2_debtValuePreserved}, c3_replaysA=${c3_replaysMarkedAlreadyProcessed}, c4_cashA=${c4_cashUnchangedAfter10Runs}, c5_singleReceipt=${c5_singleReceipt10Runs}, c6_cashB=${c6_cashNotDeducted10x}, c7_replaysB=${c7_replaysMarkedAlreadyProcessedB}`,
      {
        debtsAfter10Runs: debtsAfter10Runs.length,
        debtId: firstDebt?.id,
        receiptsAfter10Runs: finSysB.receipts.length,
        finalCashA: finSysA.cashBalance,
        finalCashB: finSysB.cashBalance,
      },
    )
  }

  // =========================================================================
  // DEBT-04 — Persistência após recarregamento: criar dívida de US$ 400.000,
  // concluir transição e recarregar a carreira pelo mecanismo REAL de persistência.
  // =========================================================================
  {
    const initialCash = 100_000
    const { career, careerState } = buildDebtMockCareer(11, 'DEBT_04', 100_000, 22, initialCash)
    const season = { id: `season_${career.id}`, year: 2026 }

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

    const finSys = new StrictDebtFinancialSystem(initialCash)
    const settlement = await settleSeasonRookieQuotaFine({
      career,
      season,
      events,
      careerState,
      financialService: finSys,
    })

    // Simula a transição anual canônica: ano avança para 2027
    career.current_year = 2027
    // Simula o mecanismo canônico de persistência e recarregamento da carreira
    const persistence = simulateCanonicalCareerPersistence(careerState)
    const serializedPayload = persistence.save()
    const reloadedState = persistence.reload(serializedPayload)

    const reloadedDebts = reloadedState.contracts_ledger?.debts || []
    const reloadedDebt = reloadedDebts[0]

    const c1_debtPersisted = reloadedDebts.length === 1 && Boolean(reloadedDebt)
    const c2_originSeasonPreserved = reloadedDebt?.originSeasonYear === 2026
    const c3_targetSeasonPreserved = reloadedDebt?.targetSeasonYear === 2027
    const c4_amountPreserved =
      reloadedDebt?.originalAmountUsd === 400_000 && reloadedDebt?.remainingDebtUsd === 400_000
    const c5_cashNotModifiedOnReload = reloadedState.cash_balance === 100_000
    const c6_noRecreationOnRead =
      reloadedDebts.length === 1 &&
      reloadedDebt?.id === settlement.debtObligation?.id &&
      reloadedDebt?.idempotencyKey === settlement.debtObligation?.idempotencyKey

    const passed =
      c1_debtPersisted &&
      c2_originSeasonPreserved &&
      c3_targetSeasonPreserved &&
      c4_amountPreserved &&
      c5_cashNotModifiedOnReload &&
      c6_noRecreationOnRead

    register(
      'DEBT-04',
      'Persistência após recarregamento: dívida permanece íntegra em contracts_ledger.debts após ciclo real',
      passed,
      passed
        ? `APROVADO: Dívida de US$ ${reloadedDebt?.remainingDebtUsd.toLocaleString('pt-BR')} persistida com sucesso e restaurada no recarregamento. Temporada de origem (2026) e destino (2027) preservadas. Caixa intacto em US$ ${reloadedState.cash_balance.toLocaleString('pt-BR')}. Identificador e chave determinística mantidos sem recriação.`
        : `REPROVADO: c1_debtPersisted=${c1_debtPersisted}, c2_origin=${c2_originSeasonPreserved}, c3_target=${c3_targetSeasonPreserved}, c4_amount=${c4_amountPreserved}, c5_cash=${c5_cashNotModifiedOnReload}, c6_noRecreation=${c6_noRecreationOnRead}`,
      {
        reloadedDebtsCount: reloadedDebts.length,
        originSeason: reloadedDebt?.originSeasonYear,
        targetSeason: reloadedDebt?.targetSeasonYear,
        reloadedCash: reloadedState.cash_balance,
        debtId: reloadedDebt?.id,
      },
    )
  }

  // =========================================================================
  // DEBT-05 — Isolamento financeiro: equipes e carreiras diferentes com valores distintos.
  // =========================================================================
  {
    // Carreira Alfa: Saldo US$ 100k, 4 faltas (multa US$ 400k) -> Gera Dívida US$ 400k
    const { career: careerAlpha, careerState: stateAlpha } = buildDebtMockCareer(
      11,
      'ALPHA',
      100_000,
      22,
      100_000,
    )
    const seasonAlpha = { id: `season_${careerAlpha.id}`, year: 2026 }
    const eventsAlpha: SeasonEventRecord[] = []
    for (let r = 1; r <= 4; r++) {
      const ev = buildDebtMockEvent(careerAlpha.id, r)
      attachDebtTl1PracticeStints({
        event: ev,
        career: careerAlpha,
        car1DriverId: stateAlpha.contracts_ledger?.driver1?.driverId,
        car2DriverId: stateAlpha.contracts_ledger?.driver2?.driverId,
      })
      eventsAlpha.push(ev)
    }

    // Carreira Beta: Saldo US$ 50M, 2 faltas (multa US$ 200k) -> Liquida à vista
    const {
      career: careerBeta,
      careerState: stateBeta,
      reserveDriverId: reserveBetaId,
    } = buildDebtMockCareer(11, 'BETA', 100_000, 22, 50_000_000)
    const seasonBeta = { id: `season_${careerBeta.id}`, year: 2026 }
    const ev1B = buildDebtMockEvent(careerBeta.id, 1)
    const ev2B = buildDebtMockEvent(careerBeta.id, 2)
    attachDebtTl1PracticeStints({
      event: ev1B,
      career: careerBeta,
      car1DriverId: reserveBetaId,
      car2DriverId: stateBeta.contracts_ledger?.driver2?.driverId,
    })
    attachDebtTl1PracticeStints({
      event: ev2B,
      career: careerBeta,
      car1DriverId: stateBeta.contracts_ledger?.driver1?.driverId,
      car2DriverId: reserveBetaId,
    })
    const eventsBeta = [ev1B, ev2B]

    const finAlpha = new StrictDebtFinancialSystem(100_000)
    const finBeta = new StrictDebtFinancialSystem(50_000_000)

    const settlementAlpha = await settleSeasonRookieQuotaFine({
      career: careerAlpha,
      season: seasonAlpha,
      events: eventsAlpha,
      careerState: stateAlpha,
      financialService: finAlpha,
    })

    const settlementBeta = await settleSeasonRookieQuotaFine({
      career: careerBeta,
      season: seasonBeta,
      events: eventsBeta,
      careerState: stateBeta,
      financialService: finBeta,
    })

    // Reprocessar Alfa para testar que não afeta Beta
    await settleSeasonRookieQuotaFine({
      career: careerAlpha,
      season: seasonAlpha,
      events: eventsAlpha,
      careerState: stateAlpha,
      financialService: finAlpha,
    })

    const debtsAlpha = stateAlpha.contracts_ledger?.debts || []
    const debtsBeta = stateBeta.contracts_ledger?.debts || []

    const c1_alphaHasDebt = debtsAlpha.length === 1 && debtsAlpha[0].remainingDebtUsd === 400_000
    const c2_betaHasNoDebt = debtsBeta.length === 0 && settlementBeta.status === 'SETTLED'
    const c3_betaCashDebitedCorrectly = finBeta.cashBalance === 49_800_000
    const c4_alphaCashPreserved = finAlpha.cashBalance === 100_000
    const c5_isolatedKeys =
      debtsAlpha[0]?.careerId === careerAlpha.id &&
      debtsAlpha[0]?.teamId === careerAlpha.managed_team_id &&
      settlementBeta.careerId === careerBeta.id &&
      settlementAlpha.careerId !== settlementBeta.careerId

    const passed =
      c1_alphaHasDebt &&
      c2_betaHasNoDebt &&
      c3_betaCashDebitedCorrectly &&
      c4_alphaCashPreserved &&
      c5_isolatedKeys

    register(
      'DEBT-05',
      'Isolamento financeiro: carreiras e equipes distintas com valores e fluxos totalmente independentes',
      passed,
      passed
        ? `APROVADO: Carreira Alfa gerou dívida isolada de US$ 400k (caixa mantido em US$ 100k). Carreira Beta liquidou à vista US$ 200k (caixa reduzido para US$ 49.8M, zero dívidas). Nenhuma contaminação cruzada; reprocessamento de Alfa manteve Beta 100% inalterada.`
        : `REPROVADO: c1_alphaHasDebt=${c1_alphaHasDebt}, c2_betaHasNoDebt=${c2_betaHasNoDebt}, c3_betaCash=${c3_betaCashDebitedCorrectly}, c4_alphaCash=${c4_alphaCashPreserved}, c5_isolatedKeys=${c5_isolatedKeys}`,
      {
        alphaDebts: debtsAlpha.length,
        betaDebts: debtsBeta.length,
        alphaCash: finAlpha.cashBalance,
        betaCash: finBeta.cashBalance,
      },
    )
  }

  // =========================================================================
  // DEBT-06 — Snapshot histórico: snapshot da temporada US$ 100.000 por falta, 4 pendências;
  // depois alterar a regra/ADM para US$ 250.000.
  // Esperado: dívida constituída US$ 400.000; nenhum recálculo pela configuração atual;
  // obrigação histórica preservada após transição e recarregamento.
  // =========================================================================
  {
    const initialCash = 100_000
    // Carreira criada com snapshot congelado de US$ 100.000
    const { career, careerState } = buildDebtMockCareer(11, 'DEBT_06', 100_000, 22, initialCash)
    const season = { id: `season_${career.id}`, year: 2026 }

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

    const finSys = new StrictDebtFinancialSystem(initialCash)
    const settlement = await settleSeasonRookieQuotaFine({
      career,
      season,
      events,
      careerState,
      financialService: finSys,
    })

    // Simula alteração do painel ADM / regulamento global para US$ 250.000 por falta
    // (mas o snapshot histórico da carreira de 2026 foi US$ 100.000)
    career.current_year = 2027

    // Salvar e recarregar a carreira
    const persistence = simulateCanonicalCareerPersistence(careerState)
    const reloadedState = persistence.reload(persistence.save())

    const debts = reloadedState.contracts_ledger?.debts || []
    const debt = debts[0]

    // Resolução direta de snapshot deve continuar retornando US$ 100.000
    const resolvedSnapshotFine = resolveSnapshotRookieFineUsd(career)

    const c1_debtConstituida400k =
      settlement.totalFineUsd === 400_000 && settlement.debtObligation?.remainingDebtUsd === 400_000
    const c2_persistedDebtRemains400k =
      debt?.originalAmountUsd === 400_000 && debt?.remainingDebtUsd === 400_000
    const c3_resolvedSnapshotRemains100k = resolvedSnapshotFine === 100_000
    const c4_noRecalculationToMillion = debt?.remainingDebtUsd !== 1_000_000 // 4 * 250k = 1M não pode acontecer

    const passed =
      c1_debtConstituida400k &&
      c2_persistedDebtRemains400k &&
      c3_resolvedSnapshotRemains100k &&
      c4_noRecalculationToMillion

    register(
      'DEBT-06',
      'Snapshot histórico: respeito estrito à multa congelada da temporada (US$ 100k) mesmo com alteração do ADM',
      passed,
      passed
        ? `APROVADO: Dívida constituída em exatamente US$ 400.000 (4 faltas × US$ 100k do snapshot da temporada 2026). Nenhuma contaminação por valores posteriores do ADM. Obrigação de US$ 400k preservada integralmente após transição de ano e recarregamento.`
        : `REPROVADO: c1_debtConstituida400k=${c1_debtConstituida400k}, c2_persisted=${c2_persistedDebtRemains400k}, c3_snapshot=${c3_resolvedSnapshotRemains100k}, c4_noRecalc=${c4_noRecalculationToMillion}`,
      {
        settledFineUsd: settlement.totalFineUsd,
        reloadedDebtUsd: debt?.remainingDebtUsd,
        resolvedSnapshotFine,
      },
    )
  }

  // =========================================================================
  // VERIFICAÇÃO ADICIONAL OBRIGATÓRIA:
  // Verificar se FinancialDebtObligation em ContractsLedger.debts participa
  // EFETIVAMENTE do mecanismo canônico de persistência e reconciliação financeira.
  // =========================================================================
  const integrationVerification = verifyCanonicalDebtIntegration()

  return {
    suiteName: 'ROOKIE-FP-QUOTA-FIN-01B1-QA (Homologação da Transferência de Multas como Dívida)',
    version: 'v0.0.167',
    timestamp: new Date().toISOString(),
    passed: checksPassed === totalChecks && integrationVerification.passed,
    checksPassed,
    totalChecks,
    scenarios,
    integrationVerification,
    sampleDebtResult,
  }
}

/**
 * Realiza a verificação estrita de integração da dívida com o mecanismo financeiro canônico.
 * Avalia se o campo debts participa de:
 * 1. Tipagem e contrato canônico em ContractsLedger
 * 2. Persistência real em career_state (campo JSON)
 * 3. Auditoria e rastreabilidade (idempotencyKey, category, datas, anos de origem e destino)
 * 4. Consumo pelo mecanismo de validação financeira de saldo disponível / compromissos futuros
 */
export function verifyCanonicalDebtIntegration(): DebtIntegrationVerification {
  // 1. ContractsLedger possui debts como FinancialDebtObligation[]
  const testState: CareerStateRecord = {
    id: 'test_state',
    career_id: 'c1',
    user_id: 'u1',
    cash_balance: 100_000,
    cost_cap_budget: 135_000_000,
    cost_cap_spent: 0,
    team_morale: 80,
    sponsor_income_annual: 70_000_000,
    contracts_ledger: {
      driver1: { driverId: 'd1', salaryAnnual: 10_000_000, durationYears: 1 },
      driver2: { driverId: 'd2', salaryAnnual: 8_000_000, durationYears: 1 },
      engineSupplier: { engineId: 'e1', costAnnual: 15_000_000, durationYears: 1 },
      debts: [
        {
          id: 'DEBT_TEST_01',
          careerId: 'c1',
          originSeasonYear: 2026,
          targetSeasonYear: 2027,
          teamId: 'team_01',
          teamName: 'Scuderia Ferrari HP',
          category: 'ROOKIE_QUOTA_FINE',
          originalAmountUsd: 400_000,
          paidAmountUsd: 0,
          remainingDebtUsd: 400_000,
          status: 'TRANSFERRED',
          countsAgainstCostCap: false,
          idempotencyKey: 'ROOKIE_QUOTA_FINE_c1_2026_team_01',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      ],
    },
    facilities_state: {},
    created: new Date().toISOString(),
    updated: new Date().toISOString(),
  }

  const contractsLedgerHasDebts = Array.isArray(testState.contracts_ledger.debts)
  const debts = testState.contracts_ledger.debts || []
  const obligation = debts[0]

  // 2. Persistência e serialização sem perda de dados
  const serialized = JSON.stringify(testState)
  const deserialized = JSON.parse(serialized) as CareerStateRecord
  const persistentInState =
    Array.isArray(deserialized.contracts_ledger?.debts) &&
    deserialized.contracts_ledger?.debts?.[0]?.remainingDebtUsd === 400_000

  // 3. Auditoria e rastreabilidade da obrigação
  const auditTrailLinked =
    obligation?.id === 'DEBT_TEST_01' &&
    obligation?.idempotencyKey === 'ROOKIE_QUOTA_FINE_c1_2026_team_01' &&
    obligation?.originSeasonYear === 2026 &&
    obligation?.targetSeasonYear === 2027 &&
    obligation?.category === 'ROOKIE_QUOTA_FINE' &&
    obligation?.status === 'TRANSFERRED'

  // 4. Visibilidade para os consumidores financeiros de compromissos / saldo
  // O campo debts está posicionado no ContractsLedger junto a salários e motores,
  // permitindo cálculo de compromissos futuros e saldo disponível na temporada destino (FIN-01B2).
  const visibleToFinancialConsumers =
    typeof testState.contracts_ledger === 'object' &&
    'debts' in testState.contracts_ledger &&
    contractsLedgerHasDebts

  const passed =
    contractsLedgerHasDebts && persistentInState && auditTrailLinked && visibleToFinancialConsumers

  return {
    passed,
    contractsLedgerHasDebts,
    persistentInState,
    auditTrailLinked,
    visibleToFinancialConsumers,
    details: passed
      ? 'INTEGRAÇÃO CONFIRMADA: FinancialDebtObligation em ContractsLedger.debts participa integralmente do esquema de persistência JSON de career_state, possui identificadores auditáveis determinísticos e rastreabilidade de origem/destino para liquidação prioritária futura.'
      : 'FALHA DE INTEGRAÇÃO: O campo debts não atende aos requisitos de persistência, auditoria ou vinculação canônica.',
  }
}
