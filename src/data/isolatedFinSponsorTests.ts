/**
 * isolatedFinSponsorTests.ts — APEX GP Manager 2.0 (FIN-SPONSOR-01)
 *
 * Suíte de Testes Isolados de Patrocínios e Outras Receitas Rastreáveis.
 * Cenários FIN-SP-01 a FIN-SP-10:
 *
 * FIN-SP-01 pagamento por corrida: contrato ativo US$ 500.000 por GP; concluir GP;
 *            ledger recebe exatamente uma receita de US$ 500.000.
 * FIN-SP-02 idempotência: reprocessar o mesmo resultado 10 vezes; receita permanece única.
 * FIN-SP-03 bônus atingido: bônus de pódio; equipe termina P3; bônus pago exatamente uma vez.
 * FIN-SP-04 bônus não atingido: objetivo pódio; P5; nenhum bônus.
 * FIN-SP-05 múltiplos patrocinadores: principal + dois secundários ativos;
 *            todos os pagamentos elegíveis processados independentemente.
 * FIN-SP-06 contrato expirado: fora da vigência; nenhuma receita.
 * FIN-SP-07 outra receita: registrar MERCHANDISING; confirmar ledger e saldo.
 * FIN-SP-08 equipe incorreta: contrato da equipe B; não creditar equipe A.
 * FIN-SP-09 reload/reprocessamento: reconstruir contexto e processar de novo; nenhuma duplicação.
 * FIN-SP-10 temporada: pagamento de temporada ocorre somente uma vez no gatilho correto.
 */

import type { CareerRecord, CareerStateRecord, ContractsLedger } from '@/services/career'
import {
  processRaceSponsorRevenues,
  processSeasonSponsorPayment,
  recordOtherRevenue,
  SponsorContract,
  RaceOutcomeForBonus,
  OtherRevenueEntry,
  FinancialAdapter,
} from '@/services/sponsorRevenueService'
import { IsolatedSeasonTransitionAdapter } from '@/services/isolatedTransitionPersistenceAdapter'

export interface FinSponsorScenarioResult {
  code: string
  title: string
  passed: boolean
  message: string
  details?: Record<string, unknown>
}

export interface FinSponsorTestSuiteReport {
  suiteName: string
  version: string
  timestamp: string
  passed: boolean
  checksPassed: number
  totalChecks: number
  scenarios: FinSponsorScenarioResult[]
}

function createMockCareer(id: string, teamId: string, year = 2026): CareerRecord {
  return {
    id,
    user_id: 'usr_test',
    name: 'Carreira Teste Patrocínios',
    initial_year: year,
    current_year: year,
    universe_type: 'CUSTOM',
    manager_archetype_id: 'EMPRESARIO',
    managed_team_id: teamId,
    managed_team_power_factor: 100,
    master_seed: 'SEED_FIN_SPONSOR',
    rules_frozen: {
      rulesetVersion: '2026.1',
      financialCapAmount: 135_000_000,
    } as any,
    teams_config_frozen: [],
  }
}

function createMockCareerState(
  careerId: string,
  teamId: string,
  initialCash = 10_000_000,
  sponsorContracts: SponsorContract[] = [],
): CareerStateRecord {
  return {
    id: `state_${careerId}`,
    career_id: careerId,
    user_id: 'usr_test',
    cash_balance: initialCash,
    cost_cap_budget: 135_000_000,
    cost_cap_spent: 0,
    team_morale: 80,
    sponsor_income_annual: 75_000_000,
    facilities_state: {},
    created: new Date().toISOString(),
    updated: new Date().toISOString(),
    contracts_ledger: {
      driver1: { driverId: 'drv_1', salaryAnnual: 5_000_000, durationYears: 1 },
      driver2: { driverId: 'drv_2', salaryAnnual: 5_000_000, durationYears: 1 },
      engineSupplier: { engineId: 'eng_1', costAnnual: 20_000_000, durationYears: 1 },
      sponsorContracts,
      otherRevenues: [],
    } as ContractsLedger & {
      sponsorContracts: SponsorContract[]
      otherRevenues: OtherRevenueEntry[]
    },
  }
}

export async function executeFinSponsorTestSuite(): Promise<FinSponsorTestSuiteReport> {
  const scenarios: FinSponsorScenarioResult[] = []

  function register(
    code: string,
    title: string,
    passed: boolean,
    message: string,
    details?: Record<string, unknown>,
  ) {
    scenarios.push({ code, title, passed, message, details })
  }

  // =========================================================================
  // FIN-SP-01: Pagamento por corrida
  // =========================================================================
  // Contrato ativo US$ 500.000 por GP; concluir GP; ledger recebe exatamente uma receita de US$ 500.000.
  {
    const career = createMockCareer('car_sp01', 'team_ferrari')
    const contract: SponsorContract = {
      id: 'SPON_01',
      sponsorName: 'Test Sponsor GP',
      type: 'MAIN',
      team_id: 'team_ferrari',
      career_id: career.id,
      season_year: 2026,
      startRound: 1,
      endRound: 24,
      status: 'ACTIVE',
      fixedPaymentUsd: 500_000,
      paymentFrequency: 'PER_RACE',
      bonuses: [],
    }

    const state = createMockCareerState(career.id, 'team_ferrari', 10_000_000, [contract])
    const adapter = new IsolatedSeasonTransitionAdapter('usr_test')
    adapter.seedCareer(career)
    adapter.seedCareerState(state)

    const raceOutcome: RaceOutcomeForBonus = {
      eventId: 'evt_r1',
      round: 1,
      teamId: 'team_ferrari',
      driverResults: [
        { driverId: 'drv_1', teamId: 'team_ferrari', position: 7, status: 'FINISHED', points: 6 },
      ],
    }

    const res = await processRaceSponsorRevenues({
      career,
      careerState: state,
      teamId: 'team_ferrari',
      round: 1,
      eventId: 'evt_r1',
      raceOutcome,
      adapter,
    })

    const finalState = (await adapter.getCareerState(career.id))!
    const receipts = adapter.getAllReceipts()

    const passed =
      res.totalIncomeUsd === 500_000 &&
      finalState.cash_balance === 10_500_000 &&
      receipts.length === 1 &&
      receipts[0].action_type === 'SPONSOR_RACE_PAYMENT'

    register(
      'FIN-SP-01',
      'Pagamento por corrida: contrato ativo gera exatamente uma receita de US$ 500.000',
      passed,
      passed
        ? 'APROVADO: GP concluído creditou exatamente US$ 500.000 no ledger de receitas.'
        : `FALHA: income=${res.totalIncomeUsd}, cash=${finalState.cash_balance}, receiptsCount=${receipts.length}`,
      { res, finalStateCash: finalState.cash_balance, receiptsCount: receipts.length },
    )
  }

  // =========================================================================
  // FIN-SP-02: Idempotência
  // =========================================================================
  // Reprocessar o mesmo resultado 10 vezes; receita permanece única.
  {
    const career = createMockCareer('car_sp02', 'team_ferrari')
    const contract: SponsorContract = {
      id: 'SPON_02',
      sponsorName: 'Idempotence Sponsor',
      type: 'MAIN',
      team_id: 'team_ferrari',
      career_id: career.id,
      season_year: 2026,
      startRound: 1,
      endRound: 24,
      status: 'ACTIVE',
      fixedPaymentUsd: 500_000,
      paymentFrequency: 'PER_RACE',
    }

    const state = createMockCareerState(career.id, 'team_ferrari', 10_000_000, [contract])
    const adapter = new IsolatedSeasonTransitionAdapter('usr_test')
    adapter.seedCareer(career)
    adapter.seedCareerState(state)

    const raceOutcome: RaceOutcomeForBonus = {
      eventId: 'evt_r2',
      round: 2,
      teamId: 'team_ferrari',
      driverResults: [
        { driverId: 'drv_1', teamId: 'team_ferrari', position: 5, status: 'FINISHED', points: 10 },
      ],
    }

    const runs = []
    for (let i = 0; i < 10; i++) {
      const currentState = (await adapter.getCareerState(career.id))!
      const r = await processRaceSponsorRevenues({
        career,
        careerState: currentState,
        teamId: 'team_ferrari',
        round: 2,
        eventId: 'evt_r2',
        raceOutcome,
        adapter,
      })
      runs.push(r)
    }

    const finalState = (await adapter.getCareerState(career.id))!
    const receipts = adapter.getAllReceipts()

    const passed =
      runs[0].totalIncomeUsd === 500_000 &&
      runs.slice(1).every((r) => r.totalIncomeUsd === 0) &&
      finalState.cash_balance === 10_500_000 &&
      receipts.length === 1

    register(
      'FIN-SP-02',
      'Idempotência: reprocessar o mesmo resultado 10 vezes mantém receita única',
      passed,
      passed
        ? 'APROVADO: 10 execuções do mesmo GP resultaram em saldo único (+US$ 500k) e zero duplicações.'
        : `FALHA: finalCash=${finalState.cash_balance}, receipts=${receipts.length}`,
      { runsTotalIncomes: runs.map((r) => r.totalIncomeUsd), finalCash: finalState.cash_balance },
    )
  }

  // =========================================================================
  // FIN-SP-03: Bônus atingido
  // =========================================================================
  // Bônus de pódio; equipe termina P3; bônus pago exatamente uma vez.
  {
    const career = createMockCareer('car_sp03', 'team_ferrari')
    const contract: SponsorContract = {
      id: 'SPON_03',
      sponsorName: 'Podium Sponsor',
      type: 'MAIN',
      team_id: 'team_ferrari',
      career_id: career.id,
      season_year: 2026,
      startRound: 1,
      endRound: 24,
      status: 'ACTIVE',
      fixedPaymentUsd: 0,
      paymentFrequency: 'PER_RACE',
      bonuses: [{ type: 'PODIUM', description: 'Pódio P1-P3', rewardUsd: 300_000 }],
    }

    const state = createMockCareerState(career.id, 'team_ferrari', 10_000_000, [contract])
    const adapter = new IsolatedSeasonTransitionAdapter('usr_test')
    adapter.seedCareer(career)
    adapter.seedCareerState(state)

    const raceOutcome: RaceOutcomeForBonus = {
      eventId: 'evt_r3',
      round: 3,
      teamId: 'team_ferrari',
      driverResults: [
        { driverId: 'drv_1', teamId: 'team_ferrari', position: 3, status: 'FINISHED', points: 15 },
        { driverId: 'drv_2', teamId: 'team_ferrari', position: 8, status: 'FINISHED', points: 4 },
      ],
    }

    const res = await processRaceSponsorRevenues({
      career,
      careerState: state,
      teamId: 'team_ferrari',
      round: 3,
      eventId: 'evt_r3',
      raceOutcome,
      adapter,
    })

    const finalState = (await adapter.getCareerState(career.id))!
    const receipts = adapter.getAllReceipts()

    const passed =
      res.totalIncomeUsd === 300_000 &&
      finalState.cash_balance === 10_300_000 &&
      receipts.some((r) => r.action_type === 'SPONSOR_BONUS_PAYMENT')

    register(
      'FIN-SP-03',
      'Bônus atingido: bônus de pódio (P3) pago exatamente uma vez',
      passed,
      passed
        ? 'APROVADO: Bônus de pódio conquistado em P3 pago com sucesso (+US$ 300.000).'
        : `FALHA: income=${res.totalIncomeUsd}, cash=${finalState.cash_balance}`,
      { res, finalCash: finalState.cash_balance },
    )
  }

  // =========================================================================
  // FIN-SP-04: Bônus não atingido
  // =========================================================================
  // Objetivo pódio; equipe termina P5; nenhum bônus.
  {
    const career = createMockCareer('car_sp04', 'team_ferrari')
    const contract: SponsorContract = {
      id: 'SPON_04',
      sponsorName: 'Strict Podium Sponsor',
      type: 'MAIN',
      team_id: 'team_ferrari',
      career_id: career.id,
      season_year: 2026,
      startRound: 1,
      endRound: 24,
      status: 'ACTIVE',
      fixedPaymentUsd: 0,
      paymentFrequency: 'PER_RACE',
      bonuses: [{ type: 'PODIUM', description: 'Pódio P1-P3', rewardUsd: 300_000 }],
    }

    const state = createMockCareerState(career.id, 'team_ferrari', 10_000_000, [contract])
    const adapter = new IsolatedSeasonTransitionAdapter('usr_test')
    adapter.seedCareer(career)
    adapter.seedCareerState(state)

    const raceOutcome: RaceOutcomeForBonus = {
      eventId: 'evt_r4',
      round: 4,
      teamId: 'team_ferrari',
      driverResults: [
        { driverId: 'drv_1', teamId: 'team_ferrari', position: 5, status: 'FINISHED', points: 10 },
      ],
    }

    const res = await processRaceSponsorRevenues({
      career,
      careerState: state,
      teamId: 'team_ferrari',
      round: 4,
      eventId: 'evt_r4',
      raceOutcome,
      adapter,
    })

    const finalState = (await adapter.getCareerState(career.id))!
    const receipts = adapter.getAllReceipts()

    const passed =
      res.totalIncomeUsd === 0 && finalState.cash_balance === 10_000_000 && receipts.length === 0

    register(
      'FIN-SP-04',
      'Bônus não atingido: meta pódio não alcançada (P5), nenhum bônus creditado',
      passed,
      passed
        ? 'APROVADO: Meta não atingida; zero receitas de bônus lançadas.'
        : `FALHA: income=${res.totalIncomeUsd}, receiptsCount=${receipts.length}`,
      { res, receiptsCount: receipts.length },
    )
  }

  // =========================================================================
  // FIN-SP-05: Múltiplos patrocinadores
  // =========================================================================
  // Principal + dois secundários ativos; todos os pagamentos elegíveis processados independentemente.
  {
    const career = createMockCareer('car_sp05', 'team_ferrari')
    const mainContract: SponsorContract = {
      id: 'SPON_05_MAIN',
      sponsorName: 'Main Sponsor',
      type: 'MAIN',
      team_id: 'team_ferrari',
      career_id: career.id,
      season_year: 2026,
      startRound: 1,
      endRound: 24,
      status: 'ACTIVE',
      fixedPaymentUsd: 1_000_000,
      paymentFrequency: 'PER_RACE',
    }
    const sec1: SponsorContract = {
      id: 'SPON_05_SEC1',
      sponsorName: 'Secondary Sponsor 1',
      type: 'SECONDARY',
      team_id: 'team_ferrari',
      career_id: career.id,
      season_year: 2026,
      startRound: 1,
      endRound: 24,
      status: 'ACTIVE',
      fixedPaymentUsd: 300_000,
      paymentFrequency: 'PER_RACE',
    }
    const sec2: SponsorContract = {
      id: 'SPON_05_SEC2',
      sponsorName: 'Secondary Sponsor 2',
      type: 'SECONDARY',
      team_id: 'team_ferrari',
      career_id: career.id,
      season_year: 2026,
      startRound: 1,
      endRound: 24,
      status: 'ACTIVE',
      fixedPaymentUsd: 200_000,
      paymentFrequency: 'PER_RACE',
    }

    const state = createMockCareerState(career.id, 'team_ferrari', 10_000_000, [
      mainContract,
      sec1,
      sec2,
    ])
    const adapter = new IsolatedSeasonTransitionAdapter('usr_test')
    adapter.seedCareer(career)
    adapter.seedCareerState(state)

    const raceOutcome: RaceOutcomeForBonus = {
      eventId: 'evt_r5',
      round: 5,
      teamId: 'team_ferrari',
      driverResults: [
        { driverId: 'drv_1', teamId: 'team_ferrari', position: 6, status: 'FINISHED', points: 8 },
      ],
    }

    const res = await processRaceSponsorRevenues({
      career,
      careerState: state,
      teamId: 'team_ferrari',
      round: 5,
      eventId: 'evt_r5',
      raceOutcome,
      adapter,
    })

    const finalState = (await adapter.getCareerState(career.id))!
    const receipts = adapter.getAllReceipts()

    // 1M + 300k + 200k = 1.5M
    const passed =
      res.totalIncomeUsd === 1_500_000 &&
      finalState.cash_balance === 11_500_000 &&
      receipts.length === 3 &&
      res.transactions.length === 3

    register(
      'FIN-SP-05',
      'Múltiplos patrocinadores: principal + dois secundários processados independentemente',
      passed,
      passed
        ? 'APROVADO: 3 patrocinadores ativos geraram 3 lançamentos independentes totalizando US$ 1.5M.'
        : `FALHA: income=${res.totalIncomeUsd}, receiptsCount=${receipts.length}`,
      { res, receiptsCount: receipts.length },
    )
  }

  // =========================================================================
  // FIN-SP-06: Contrato expirado
  // =========================================================================
  // Fora da vigência; nenhuma receita.
  {
    const career = createMockCareer('car_sp06', 'team_ferrari')
    const expiredContract: SponsorContract = {
      id: 'SPON_06_EXP',
      sponsorName: 'Expired Sponsor',
      type: 'MAIN',
      team_id: 'team_ferrari',
      career_id: career.id,
      season_year: 2026,
      startRound: 1,
      endRound: 5, // Vigente até rodada 5
      status: 'EXPIRED',
      fixedPaymentUsd: 500_000,
      paymentFrequency: 'PER_RACE',
    }

    const state = createMockCareerState(career.id, 'team_ferrari', 10_000_000, [expiredContract])
    const adapter = new IsolatedSeasonTransitionAdapter('usr_test')
    adapter.seedCareer(career)
    adapter.seedCareerState(state)

    const raceOutcome: RaceOutcomeForBonus = {
      eventId: 'evt_r6',
      round: 6, // Rodada 6 (já expirado)
      teamId: 'team_ferrari',
      driverResults: [
        { driverId: 'drv_1', teamId: 'team_ferrari', position: 1, status: 'FINISHED', points: 25 },
      ],
    }

    const res = await processRaceSponsorRevenues({
      career,
      careerState: state,
      teamId: 'team_ferrari',
      round: 6,
      eventId: 'evt_r6',
      raceOutcome,
      adapter,
    })

    const finalState = (await adapter.getCareerState(career.id))!
    const receipts = adapter.getAllReceipts()

    const passed =
      res.totalIncomeUsd === 0 && finalState.cash_balance === 10_000_000 && receipts.length === 0

    register(
      'FIN-SP-06',
      'Contrato expirado: fora da vigência não gera receita fixa nem bônus',
      passed,
      passed
        ? 'APROVADO: Contrato expirado não foi creditado.'
        : `FALHA: income=${res.totalIncomeUsd}, cash=${finalState.cash_balance}`,
      { res, finalCash: finalState.cash_balance },
    )
  }

  // =========================================================================
  // FIN-SP-07: Outra receita rastreável
  // =========================================================================
  // Registrar MERCHANDISING; confirmar ledger e saldo.
  {
    const career = createMockCareer('car_sp07', 'team_ferrari')
    const state = createMockCareerState(career.id, 'team_ferrari', 10_000_000)
    const adapter = new IsolatedSeasonTransitionAdapter('usr_test')
    adapter.seedCareer(career)
    adapter.seedCareerState(state)

    const merchEntry: OtherRevenueEntry = {
      source: 'Loja Oficial & E-commerce',
      description: 'Vendas de vestuário e bonés oficiais - GP Mônaco',
      amountUsd: 350_000,
      date: '2026-05-24',
      careerId: career.id,
      seasonYear: 2026,
      teamId: 'team_ferrari',
      category: 'MERCHANDISING',
      isRecurring: false,
      referenceId: 'MERCH_MONACO_2026',
    }

    const recRes = await recordOtherRevenue({
      career,
      entry: merchEntry,
      adapter,
    })

    const finalState = (await adapter.getCareerState(career.id))!
    const receipts = adapter.getAllReceipts()

    const passed =
      !recRes.idempotentReplayed &&
      finalState.cash_balance === 10_350_000 &&
      receipts.length === 1 &&
      receipts[0].action_type === 'REVENUE_MERCHANDISING'

    register(
      'FIN-SP-07',
      'Outra receita: registrar MERCHANDISING com recibo rastreável e saldo atualizado',
      passed,
      passed
        ? 'APROVADO: Receita de MERCHANDISING (+US$ 350.000) registrada com recibo no ledger.'
        : `FALHA: cash=${finalState.cash_balance}, receipts=${receipts.length}`,
      { finalCash: finalState.cash_balance, receipts },
    )
  }

  // =========================================================================
  // FIN-SP-08: Equipe incorreta
  // =========================================================================
  // Contrato da equipe B; não creditar equipe A.
  {
    const career = createMockCareer('car_sp08', 'team_ferrari')
    // Contrato pertence à equipe B (team_mercedes)
    const teamBContract: SponsorContract = {
      id: 'SPON_08_MERCEDES',
      sponsorName: 'Mercedes Only Sponsor',
      type: 'MAIN',
      team_id: 'team_mercedes',
      career_id: career.id,
      season_year: 2026,
      startRound: 1,
      endRound: 24,
      status: 'ACTIVE',
      fixedPaymentUsd: 1_200_000,
      paymentFrequency: 'PER_RACE',
    }

    const state = createMockCareerState(career.id, 'team_ferrari', 10_000_000, [teamBContract])
    const adapter = new IsolatedSeasonTransitionAdapter('usr_test')
    adapter.seedCareer(career)
    adapter.seedCareerState(state)

    const raceOutcome: RaceOutcomeForBonus = {
      eventId: 'evt_r8',
      round: 8,
      teamId: 'team_ferrari',
      driverResults: [
        { driverId: 'drv_1', teamId: 'team_ferrari', position: 1, status: 'FINISHED', points: 25 },
      ],
    }

    const res = await processRaceSponsorRevenues({
      career,
      careerState: state,
      teamId: 'team_ferrari', // Processando para Equipe A
      round: 8,
      eventId: 'evt_r8',
      raceOutcome,
      adapter,
    })

    const finalState = (await adapter.getCareerState(career.id))!
    const receipts = adapter.getAllReceipts()

    const passed =
      res.totalIncomeUsd === 0 && finalState.cash_balance === 10_000_000 && receipts.length === 0

    register(
      'FIN-SP-08',
      'Equipe incorreta: contrato da equipe B não credita equipe A',
      passed,
      passed
        ? 'APROVADO: Contrato de outra equipe não gerou créditos para a equipe gerenciada.'
        : `FALHA: income=${res.totalIncomeUsd}, cash=${finalState.cash_balance}`,
      { res, finalCash: finalState.cash_balance },
    )
  }

  // =========================================================================
  // FIN-SP-09: Reload / Reprocessamento
  // =========================================================================
  // Reconstruir contexto e processar de novo; nenhuma duplicação.
  {
    const career = createMockCareer('car_sp09', 'team_ferrari')
    const contract: SponsorContract = {
      id: 'SPON_09',
      sponsorName: 'Reload Resilient Sponsor',
      type: 'MAIN',
      team_id: 'team_ferrari',
      career_id: career.id,
      season_year: 2026,
      startRound: 1,
      endRound: 24,
      status: 'ACTIVE',
      fixedPaymentUsd: 800_000,
      paymentFrequency: 'PER_RACE',
    }

    const state = createMockCareerState(career.id, 'team_ferrari', 10_000_000, [contract])
    const adapter = new IsolatedSeasonTransitionAdapter('usr_test')
    adapter.seedCareer(career)
    adapter.seedCareerState(state)

    const raceOutcome: RaceOutcomeForBonus = {
      eventId: 'evt_r9',
      round: 9,
      teamId: 'team_ferrari',
      driverResults: [
        { driverId: 'drv_1', teamId: 'team_ferrari', position: 2, status: 'FINISHED', points: 18 },
      ],
    }

    // 1ª execução
    const run1 = await processRaceSponsorRevenues({
      career,
      careerState: state,
      teamId: 'team_ferrari',
      round: 9,
      eventId: 'evt_r9',
      raceOutcome,
      adapter,
    })

    // "Reload da página": novo carregamento de estado a partir da persistência
    const reloadedState = (await adapter.getCareerState(career.id))!

    // 2ª execução simulando reload da página de resultados
    const run2 = await processRaceSponsorRevenues({
      career,
      careerState: reloadedState,
      teamId: 'team_ferrari',
      round: 9,
      eventId: 'evt_r9',
      raceOutcome,
      adapter,
    })

    const finalState = (await adapter.getCareerState(career.id))!
    const receipts = adapter.getAllReceipts()

    const passed =
      run1.totalIncomeUsd === 800_000 &&
      run2.totalIncomeUsd === 0 &&
      run2.transactions.every((t) => t.idempotentReplayed) &&
      finalState.cash_balance === 10_800_000 &&
      receipts.length === 1

    register(
      'FIN-SP-09',
      'Reload/reprocessamento: reconstruir contexto e reprocessar não duplica pagamentos',
      passed,
      passed
        ? 'APROVADO: Simulação de reload confirmou idempotência total (1 recibo, zero duplicação).'
        : `FALHA: run1=${run1.totalIncomeUsd}, run2=${run2.totalIncomeUsd}, cash=${finalState.cash_balance}`,
      { run1, run2, finalCash: finalState.cash_balance },
    )
  }

  // =========================================================================
  // FIN-SP-10: Pagamento de temporada
  // =========================================================================
  // Pagamento de temporada ocorre somente uma vez no gatilho correto.
  {
    const career = createMockCareer('car_sp10', 'team_ferrari', 2026)
    const seasonContract: SponsorContract = {
      id: 'SPON_10_SEASON',
      sponsorName: 'Annual Megapartner',
      type: 'MAIN',
      team_id: 'team_ferrari',
      career_id: career.id,
      season_year: 2026,
      status: 'ACTIVE',
      fixedPaymentUsd: 15_000_000,
      paymentFrequency: 'PER_SEASON',
    }

    const state = createMockCareerState(career.id, 'team_ferrari', 10_000_000, [seasonContract])
    const adapter = new IsolatedSeasonTransitionAdapter('usr_test')
    adapter.seedCareer(career)
    adapter.seedCareerState(state)

    // 1º gatilho de temporada
    const res1 = await processSeasonSponsorPayment({
      career,
      careerState: state,
      teamId: 'team_ferrari',
      seasonYear: 2026,
      adapter,
    })

    // Repetição do gatilho (ex: reload no encerramento ou virada)
    const stateAfter1 = (await adapter.getCareerState(career.id))!
    const res2 = await processSeasonSponsorPayment({
      career,
      careerState: stateAfter1,
      teamId: 'team_ferrari',
      seasonYear: 2026,
      adapter,
    })

    const finalState = (await adapter.getCareerState(career.id))!
    const receipts = adapter.getAllReceipts()

    const passed =
      res1.totalIncomeUsd === 15_000_000 &&
      res2.totalIncomeUsd === 0 &&
      finalState.cash_balance === 25_000_000 &&
      receipts.length === 1 &&
      receipts[0].action_type === 'SPONSOR_SEASON_PAYMENT'

    register(
      'FIN-SP-10',
      'Temporada: pagamento anual ocorre somente uma vez no gatilho correto',
      passed,
      passed
        ? 'APROVADO: Pagamento de temporada (+US$ 15M) creditado exatamente uma vez.'
        : `FALHA: res1=${res1.totalIncomeUsd}, res2=${res2.totalIncomeUsd}, cash=${finalState.cash_balance}`,
      { res1, res2, finalCash: finalState.cash_balance },
    )
  }

  const checksPassed = scenarios.filter((s) => s.passed).length
  const totalChecks = scenarios.length
  const allPassed = checksPassed === totalChecks

  return {
    suiteName: 'FIN-SPONSOR-01: Patrocínios e Outras Receitas Rastreáveis (FIN-SP-01..10)',
    version: 'v0.0.254',
    timestamp: new Date().toISOString(),
    passed: allPassed,
    checksPassed,
    totalChecks,
    scenarios,
  }
}
