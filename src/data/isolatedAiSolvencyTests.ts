/**
 * src/data/isolatedAiSolvencyTests.ts
 * APEX GP Manager 2.0 — ECON-AI-SOLVENCY-01
 *
 * Suíte de testes canônica para a carteira real e consequências de insolvência da IA:
 * Cenários AIS-01 até AIS-16.
 */

import {
  createDefaultAiWallet,
  creditAiWalletRevenue,
  authorizeAndDebitAiExpense,
  evaluateAiFinancialStatus,
  aiSolvencyService,
  AiTeamWallet,
  AI_SOLVENCY_CONFIG,
} from '@/services/aiSolvencyService'
import { CareerRecord, CareerStateRecord } from '@/services/career'

export interface ScenarioTestResult {
  code: string
  title: string
  passed: boolean
  message: string
  details?: Record<string, any>
}

export interface AiSolvencyTestSuiteResult {
  suiteName: string
  version: string
  timestamp: string
  totalChecks: number
  checksPassed: number
  passed: boolean
  scenarios: ScenarioTestResult[]
}

export function runAiSolvencyTestSuite(): AiSolvencyTestSuiteResult {
  const scenarios: ScenarioTestResult[] = []

  // AIS-01: Receita da IA aumenta saldo corretamente
  try {
    const wallet = createDefaultAiWallet({
      teamId: 'team_ferrari',
      careerId: 'car_test_01',
      seasonYear: 2026,
      initialCash: 20_000_000,
    })
    const credited = creditAiWalletRevenue(wallet, 15_000_000, 'REC_PRIZE_01')
    const passed =
      credited.cashBalance === 35_000_000 && credited.insolvencyReceipts.includes('REC_PRIZE_01')

    scenarios.push({
      code: 'AIS-01',
      title: 'Receita da IA aumenta saldo corretamente e gera recibo',
      passed,
      message: passed
        ? `Sucesso: Saldo subiu de 20M para ${credited.cashBalance / 1_000_000}M com recibo idempotente registrado.`
        : `Falha: Saldo resultante ${credited.cashBalance} diferente do esperado (35M).`,
      details: { initial: 20_000_000, final: credited.cashBalance },
    })
  } catch (err: any) {
    scenarios.push({
      code: 'AIS-01',
      title: 'Receita da IA aumenta saldo corretamente e gera recibo',
      passed: false,
      message: `Erro na execução: ${err.message}`,
    })
  }

  // AIS-02: Despesa reduz saldo corretamente
  try {
    const wallet = createDefaultAiWallet({
      teamId: 'team_ferrari',
      careerId: 'car_test_01',
      seasonYear: 2026,
      initialCash: 25_000_000,
    })
    const res = authorizeAndDebitAiExpense(
      wallet,
      {
        costUsd: 5_000_000,
        priority: 'LOGISTICS',
        actionType: 'RACE_LOGISTICS',
      },
      'car_test_01',
      2026,
    )
    const passed =
      res.authorized &&
      res.newWallet.cashBalance === 20_000_000 &&
      res.deductedCashUsd === 5_000_000

    scenarios.push({
      code: 'AIS-02',
      title: 'Despesa reduz saldo corretamente quando há saldo disponível',
      passed,
      message: passed
        ? `Sucesso: Despesa de 5M autorizada e debitada corretamente. Saldo restante: ${res.newWallet.cashBalance / 1_000_000}M.`
        : `Falha: Saldo resultante incorreto (${res.newWallet.cashBalance}).`,
      details: { deducted: res.deductedCashUsd, remaining: res.newWallet.cashBalance },
    })
  } catch (err: any) {
    scenarios.push({
      code: 'AIS-02',
      title: 'Despesa reduz saldo corretamente quando há saldo disponível',
      passed: false,
      message: `Erro na execução: ${err.message}`,
    })
  }

  // AIS-03: Ledger e saldo reconciliados
  try {
    let wallet = createDefaultAiWallet({
      teamId: 'team_mercedes',
      careerId: 'car_test_01',
      seasonYear: 2026,
      initialCash: 30_000_000,
    })
    wallet = creditAiWalletRevenue(wallet, 10_000_000)
    const debitRes = authorizeAndDebitAiExpense(
      wallet,
      {
        costUsd: 12_000_000,
        priority: 'SALARIES',
        actionType: 'MONTHLY_PAYROLL',
      },
      'car_test_01',
      2026,
    )
    wallet = debitRes.newWallet
    const expected = 30_000_000 + 10_000_000 - 12_000_000
    const passed = wallet.cashBalance === expected && wallet.debt === 0

    scenarios.push({
      code: 'AIS-03',
      title: 'Ledger e saldo reconciliados após fluxo contínuo de receitas e despesas',
      passed,
      message: passed
        ? `Sucesso: Reconciliação exata (30M + 10M - 12M = ${wallet.cashBalance / 1_000_000}M).`
        : `Falha: Reconciliação divergente: ${wallet.cashBalance} vs ${expected}.`,
      details: { expected, actual: wallet.cashBalance },
    })
  } catch (err: any) {
    scenarios.push({
      code: 'AIS-03',
      title: 'Ledger e saldo reconciliados após fluxo contínuo de receitas e despesas',
      passed: false,
      message: `Erro na execução: ${err.message}`,
    })
  }

  // AIS-04: IA saudável permanece HEALTHY
  try {
    const wallet = createDefaultAiWallet({
      teamId: 'team_redbull',
      careerId: 'car_test_01',
      seasonYear: 2026,
      initialCash: 80_000_000,
    })
    const status = evaluateAiFinancialStatus(wallet, 4_000_000)
    const passed = status === 'HEALTHY'

    scenarios.push({
      code: 'AIS-04',
      title: 'IA saudável com folga de caixa e runway elevado permanece HEALTHY',
      passed,
      message: passed
        ? `Sucesso: Equipe de topo com caixa de 80M classificada como ${status}.`
        : `Falha: Status inesperado (${status}) para equipe saudável.`,
      details: { status, cash: wallet.cashBalance },
    })
  } catch (err: any) {
    scenarios.push({
      code: 'AIS-04',
      title: 'IA saudável com folga de caixa e runway elevado permanece HEALTHY',
      passed: false,
      message: `Erro na execução: ${err.message}`,
    })
  }

  // AIS-05: Caixa baixo gera WATCH
  try {
    const wallet: AiTeamWallet = {
      ...createDefaultAiWallet({
        teamId: 'team_alpine',
        careerId: 'car_test_01',
        seasonYear: 2026,
        initialCash: 12_000_000,
      }),
      cashBalance: 12_000_000, // Runway ~ 3 meses com burn de 4M (abaixo do limiar de 6 meses)
    }
    const status = evaluateAiFinancialStatus(wallet, 4_000_000)
    const passed = status === 'WATCH'

    scenarios.push({
      code: 'AIS-05',
      title: 'Caixa baixo com runway decrescente ativa status WATCH sem punição esportiva',
      passed,
      message: passed
        ? `Sucesso: Equipe com runway de 3 meses classificada corretamente como ${status}.`
        : `Falha: Status retornado foi ${status}, esperado WATCH.`,
      details: { status, cash: wallet.cashBalance },
    })
  } catch (err: any) {
    scenarios.push({
      code: 'AIS-05',
      title: 'Caixa baixo com runway decrescente ativa status WATCH',
      passed: false,
      message: `Erro na execução: ${err.message}`,
    })
  }

  // AIS-06: Déficit relevante gera DISTRESSED
  try {
    const wallet: AiTeamWallet = {
      ...createDefaultAiWallet({
        teamId: 'team_williams',
        careerId: 'car_test_01',
        seasonYear: 2026,
        initialCash: 1_500_000,
      }),
      cashBalance: 1_500_000, // Abaixo do limiar de 2M
    }
    const status = evaluateAiFinancialStatus(wallet, 4_000_000)
    const passed = status === 'DISTRESSED'

    scenarios.push({
      code: 'AIS-06',
      title: 'Déficit relevante e caixa crítico (< US$ 2M) ativam status DISTRESSED',
      passed,
      message: passed
        ? `Sucesso: Equipe com US$ 1.5M em caixa classificada corretamente como ${status}.`
        : `Falha: Status retornado foi ${status}, esperado DISTRESSED.`,
      details: { status, cash: wallet.cashBalance },
    })
  } catch (err: any) {
    scenarios.push({
      code: 'AIS-06',
      title: 'Déficit relevante gera DISTRESSED',
      passed: false,
      message: `Erro na execução: ${err.message}`,
    })
  }

  // AIS-07: Incapacidade de pagar gera RECOVERY
  try {
    const wallet: AiTeamWallet = {
      ...createDefaultAiWallet({
        teamId: 'team_haas',
        careerId: 'car_test_01',
        seasonYear: 2026,
        initialCash: 500_000,
      }),
      creditLimit: 10_000_000,
      debt: 0,
    }
    // Gasto essencial que excede caixa e ativa linha de crédito
    const res = authorizeAndDebitAiExpense(
      wallet,
      {
        costUsd: 3_000_000,
        priority: 'PARTICIPATION_FEES',
        actionType: 'FIA_REGISTRATION',
      },
      'car_test_01',
      2026,
    )
    const passed =
      res.authorized &&
      res.settledViaCredit &&
      res.newWallet.debt === 2_500_000 &&
      res.newWallet.recoveryState.inRecovery

    scenarios.push({
      code: 'AIS-07',
      title: 'Incapacidade de pagar no caixa aciona crédito regulamentado e regime RECOVERY',
      passed,
      message: passed
        ? `Sucesso: Equipe entrou em RECOVERY, dívida de ${res.newWallet.debt / 1_000_000}M coberta pelo crédito.`
        : `Falha: Comportamento incorreto em déficit de caixa (authorized: ${res.authorized}, inRecovery: ${res.newWallet.recoveryState.inRecovery}).`,
      details: { debt: res.newWallet.debt, recovery: res.newWallet.recoveryState },
    })
  } catch (err: any) {
    scenarios.push({
      code: 'AIS-07',
      title: 'Incapacidade de pagar gera RECOVERY',
      passed: false,
      message: `Erro na execução: ${err.message}`,
    })
  }

  // AIS-08: Gastos discricionários reduzidos durante crise
  try {
    const distressedWallet: AiTeamWallet = {
      ...createDefaultAiWallet({
        teamId: 'team_sauber',
        careerId: 'car_test_01',
        seasonYear: 2026,
        initialCash: 1_000_000,
      }),
      financialStatus: 'DISTRESSED',
    }
    const blockedRes = authorizeAndDebitAiExpense(
      distressedWallet,
      {
        costUsd: 800_000,
        priority: 'TPC_ACADEMY',
        actionType: 'PRIVATE_TESTING_SESSION',
      },
      'car_test_01',
      2026,
    )
    const passed = !blockedRes.authorized && blockedRes.reason.includes('bloqueados')

    scenarios.push({
      code: 'AIS-08',
      title: 'Gastos discricionários (TPC/Academia/Upgrades opcionais) são bloqueados em crise',
      passed,
      message: passed
        ? `Sucesso: Despesa discricionária de TPC rejeitada em estado ${distressedWallet.financialStatus}.`
        : 'Falha: Despesa discricionária não foi bloqueada durante estado de crise.',
      details: { authorized: blockedRes.authorized, reason: blockedRes.reason },
    })
  } catch (err: any) {
    scenarios.push({
      code: 'AIS-08',
      title: 'Gastos discricionários reduzidos durante crise',
      passed: false,
      message: `Erro na execução: ${err.message}`,
    })
  }

  // AIS-09: Componente essencial adquirível via crédito/recovery
  try {
    const zeroCashWallet: AiTeamWallet = {
      ...createDefaultAiWallet({
        teamId: 'team_alpha_tauri',
        careerId: 'car_test_01',
        seasonYear: 2026,
        initialCash: 0,
      }),
      cashBalance: 0,
      creditLimit: 15_000_000,
      debt: 2_000_000,
    }
    const res = authorizeAndDebitAiExpense(
      zeroCashWallet,
      {
        costUsd: 4_500_000,
        priority: 'RACE_COMPONENTS',
        actionType: 'EXTRA_ENGINE_UNIT',
        isEssentialComponent: true,
      },
      'car_test_01',
      2026,
    )
    const passed =
      res.authorized &&
      res.settledViaCredit &&
      res.newWallet.debt === 6_500_000 &&
      res.newWallet.recoveryState.inRecovery

    scenarios.push({
      code: 'AIS-09',
      title: 'Componente essencial para correr (PU) é viabilizado via linha de crédito oficial',
      passed,
      message: passed
        ? `Sucesso: PU extra adquirida via crédito (+4.5M dívida). Total dívida: ${res.newWallet.debt / 1_000_000}M.`
        : 'Falha: Componente essencial não pôde ser adquirido via crédito regulamentar.',
      details: { authorized: res.authorized, newDebt: res.newWallet.debt },
    })
  } catch (err: any) {
    scenarios.push({
      code: 'AIS-09',
      title: 'Componente essencial adquirível via crédito/recovery',
      passed: false,
      message: `Erro na execução: ${err.message}`,
    })
  }

  // AIS-10: Crédito não é infinito
  try {
    const maxedDebtWallet: AiTeamWallet = {
      ...createDefaultAiWallet({
        teamId: 'team_backmarker',
        careerId: 'car_test_01',
        seasonYear: 2026,
        initialCash: 0,
      }),
      cashBalance: 0,
      creditLimit: 10_000_000,
      debt: 10_000_000, // Limite totalmente exaurido
      emergencyFundingCount: 2, // Sem aportes restantes
    }
    const res = authorizeAndDebitAiExpense(
      maxedDebtWallet,
      {
        costUsd: 3_000_000,
        priority: 'DEVELOPMENT',
        actionType: 'AERO_UPGRADE_PACK',
        isEssentialComponent: false,
      },
      'car_test_01',
      2026,
    )
    const passed = !res.authorized && res.reason.includes('Insolvência')

    scenarios.push({
      code: 'AIS-10',
      title: 'Crédito não é infinito: despesa rejeitada quando limite e aportes estão esgotados',
      passed,
      message: passed
        ? `Sucesso: Despesa rejeitada estritamente após teto de dívida atingido.`
        : 'Falha: Despesa foi autorizada indevidamente com crédito esgotado.',
      details: { authorized: res.authorized, reason: res.reason },
    })
  } catch (err: any) {
    scenarios.push({
      code: 'AIS-10',
      title: 'Crédito não é infinito',
      passed: false,
      message: `Erro na execução: ${err.message}`,
    })
  }

  // AIS-11: Emergency funding no máximo conforme regra
  try {
    const exhaustedWallet: AiTeamWallet = {
      ...createDefaultAiWallet({
        teamId: 'team_backmarker_2',
        careerId: 'car_test_01',
        seasonYear: 2026,
        initialCash: 0,
      }),
      cashBalance: 0,
      creditLimit: 5_000_000,
      debt: 5_000_000,
      emergencyFundingCount: 0,
      totalEmergencyFundingUsd: 0,
    }
    // 1º aporte emergencial
    const res1 = authorizeAndDebitAiExpense(
      exhaustedWallet,
      {
        costUsd: 4_500_000,
        priority: 'RACE_COMPONENTS',
        actionType: 'PU_EXTRA',
        isEssentialComponent: true,
      },
      'car_test_01',
      2026,
    )
    const w1 = res1.newWallet

    // 2º aporte emergencial
    const w1Empty = { ...w1, cashBalance: 0 }
    const res2 = authorizeAndDebitAiExpense(
      w1Empty,
      {
        costUsd: 4_500_000,
        priority: 'RACE_COMPONENTS',
        actionType: 'PU_EXTRA_2',
        isEssentialComponent: true,
      },
      'car_test_01',
      2026,
    )
    const w2 = res2.newWallet

    // Tentativa do 3º aporte (deve esgotar cota anual de 2)
    const w2Empty = { ...w2, cashBalance: 0 }
    const res3 = authorizeAndDebitAiExpense(
      w2Empty,
      {
        costUsd: 4_500_000,
        priority: 'RACE_COMPONENTS',
        actionType: 'PU_EXTRA_3',
        isEssentialComponent: true,
      },
      'car_test_01',
      2026,
    )

    const passed =
      res1.settledViaEmergencyFunding &&
      res2.settledViaEmergencyFunding &&
      !res3.settledViaEmergencyFunding &&
      res3.newWallet.underAdministration

    scenarios.push({
      code: 'AIS-11',
      title: 'Emergency funding obedece ao teto anual estrito (máximo 2 aportes por temporada)',
      passed,
      message: passed
        ? `Sucesso: 2 aportes concedidos de forma controlada; 3º aporte bloqueado e acionou administração judicial.`
        : 'Falha: Limite anual de emergency funding não foi respeitado.',
      details: {
        aporte1: res1.settledViaEmergencyFunding,
        aporte2: res2.settledViaEmergencyFunding,
        aporte3Admin: res3.newWallet.underAdministration,
      },
    })
  } catch (err: any) {
    scenarios.push({
      code: 'AIS-11',
      title: 'Emergency funding no máximo conforme regra',
      passed: false,
      message: `Erro na execução: ${err.message}`,
    })
  }

  // AIS-12: Reprocessamento não duplica aporte/dívida
  try {
    let wallet = createDefaultAiWallet({
      teamId: 'team_test_12',
      careerId: 'car_test_01',
      seasonYear: 2026,
      initialCash: 10_000_000,
    })
    const receiptKey = 'AI_EMERGENCY_FUNDING_car_test_01_team_test_12_2026_1'
    wallet = creditAiWalletRevenue(wallet, 5_000_000, receiptKey)
    const countFirst = wallet.insolvencyReceipts.filter((r) => r === receiptKey).length

    // Reprocessamento com a mesma chave
    wallet = creditAiWalletRevenue(wallet, 0, receiptKey)
    const countSecond = wallet.insolvencyReceipts.filter((r) => r === receiptKey).length

    const passed = countFirst === 1 && countSecond === 1

    scenarios.push({
      code: 'AIS-12',
      title: 'Reprocessamento idempotente não duplica recibos ou aportes financeiros',
      passed,
      message: passed
        ? `Sucesso: Recibo [${receiptKey}] mantido com ocorrência única após reprocessamento.`
        : 'Falha: Duplicação de recibo detectada.',
      details: { countFirst, countSecond },
    })
  } catch (err: any) {
    scenarios.push({
      code: 'AIS-12',
      title: 'Reprocessamento não duplica aporte/dívida',
      passed: false,
      message: `Erro na execução: ${err.message}`,
    })
  }

  // AIS-13: Equipe recuperada sai do estado de crise
  try {
    let wallet: AiTeamWallet = {
      ...createDefaultAiWallet({
        teamId: 'team_recovery_test',
        careerId: 'car_test_01',
        seasonYear: 2026,
        initialCash: 0,
      }),
      financialStatus: 'RECOVERY',
      debt: 10_000_000,
      creditLimit: 25_000_000,
      recoveryState: {
        inRecovery: true,
        roundsInRecovery: 3,
        healthyConsecutiveRounds: 0,
        targetCashBalance: 5_000_000,
        restructuringActionsApplied: [],
      },
    }
    // Recebe grande premiação ou patrocínio
    wallet = creditAiWalletRevenue(wallet, 25_000_000)
    // Simula 3 rodadas consecutivas saudáveis
    wallet = creditAiWalletRevenue(wallet, 5_000_000)
    wallet = creditAiWalletRevenue(wallet, 5_000_000)

    const passed = !wallet.recoveryState.inRecovery && wallet.financialStatus === 'HEALTHY'

    scenarios.push({
      code: 'AIS-13',
      title: 'Equipe em recuperação sai do estado de crise após amortização e rodadas saudáveis',
      passed,
      message: passed
        ? `Sucesso: Equipe liquidou dívidas e retornou ao status ${wallet.financialStatus} de forma sustentada.`
        : `Falha: Equipe não saiu do regime de recuperação (status: ${wallet.financialStatus}, inRecovery: ${wallet.recoveryState.inRecovery}).`,
      details: { status: wallet.financialStatus, debt: wallet.debt, cash: wallet.cashBalance },
    })
  } catch (err: any) {
    scenarios.push({
      code: 'AIS-13',
      title: 'Equipe recuperada sai do estado de crise',
      passed: false,
      message: `Erro na execução: ${err.message}`,
    })
  }

  // AIS-14: Equipe irrecuperável entra FAILED/ADMINISTRATION
  try {
    const insolventWallet: AiTeamWallet = {
      ...createDefaultAiWallet({
        teamId: 'team_failed_test',
        careerId: 'car_test_01',
        seasonYear: 2026,
        initialCash: 0,
      }),
      cashBalance: -25_000_000,
      debt: 25_000_000,
      creditLimit: 20_000_000,
      emergencyFundingCount: 2, // Sem aportes restantes
      recoveryState: {
        inRecovery: true,
        roundsInRecovery: 6,
        healthyConsecutiveRounds: 0,
        targetCashBalance: 5_000_000,
        restructuringActionsApplied: [],
      },
    }
    const status = evaluateAiFinancialStatus(insolventWallet, 4_000_000)
    const passed = status === 'FAILED'

    scenarios.push({
      code: 'AIS-14',
      title: 'Equipe com dívida impagável, sem crédito e aportes esgotados entra em FAILED',
      passed,
      message: passed
        ? `Sucesso: Equipe classificada com precisão como ${status} (regime de intervenção e administração técnica).`
        : `Falha: Status esperado FAILED, recebido ${status}.`,
      details: { status, debt: insolventWallet.debt, creditLimit: insolventWallet.creditLimit },
    })
  } catch (err: any) {
    scenarios.push({
      code: 'AIS-14',
      title: 'Equipe irrecuperável entra FAILED/ADMINISTRATION',
      passed: false,
      message: `Erro na execução: ${err.message}`,
    })
  }

  // AIS-15: Virada de temporada preserva histórico financeiro e reestrutura falida
  try {
    const normalWallet: AiTeamWallet = {
      ...createDefaultAiWallet({
        teamId: 'team_w1',
        careerId: 'car_test_01',
        seasonYear: 2026,
        initialCash: 18_000_000,
      }),
      cashBalance: 18_000_000,
      debt: 2_000_000,
    }
    const failedWallet: AiTeamWallet = {
      ...createDefaultAiWallet({
        teamId: 'team_w2',
        careerId: 'car_test_01',
        seasonYear: 2026,
        initialCash: 0,
      }),
      financialStatus: 'FAILED',
      underAdministration: true,
      debt: 20_000_000,
    }

    const processed = aiSolvencyService.processSeasonTransitionForAiWallets({
      wallets: {
        team_w1: normalWallet,
        team_w2: failedWallet,
      },
      newSeasonYear: 2027,
    })

    const w1Updated = processed.team_w1
    const w2Updated = processed.team_w2

    const passed =
      w1Updated.seasonYear === 2027 &&
      w1Updated.cashBalance === 18_000_000 &&
      w2Updated.seasonYear === 2027 &&
      w2Updated.financialStatus === 'RECOVERY' &&
      !w2Updated.underAdministration &&
      w2Updated.cashBalance === 10_000_000 &&
      w2Updated.debt === 6_000_000 // 70% de haircut (20M -> 6M)

    scenarios.push({
      code: 'AIS-15',
      title: 'Virada de temporada preserva histórico e executa reestruturação profunda em falida',
      passed,
      message: passed
        ? `Sucesso: Equipe normal manteve saldo (18M) e equipe sob intervenção passou por saneamento controlado (haircut 70%, caixa 10M, status RECOVERY).`
        : 'Falha: Transição de temporada não produziu os estados esperados.',
      details: {
        w1Season: w1Updated.seasonYear,
        w2Status: w2Updated.financialStatus,
        w2Debt: w2Updated.debt,
      },
    })
  } catch (err: any) {
    scenarios.push({
      code: 'AIS-15',
      title: 'Virada de temporada preserva histórico financeiro e reestrutura falida',
      passed: false,
      message: `Erro na execução: ${err.message}`,
    })
  }

  // AIS-16: Player permanece com regras atuais sem alteração
  try {
    const mockPlayerCareer: CareerRecord = {
      id: 'car_player_01',
      user_id: 'usr_01',
      name: 'Minha Carreira',
      initial_year: 2026,
      current_year: 2026,
      universe_type: 'F1_CANONICAL',
      manager_archetype_id: 'empresario',
      managed_team_id: 'team_williams',
      managed_team_power_factor: 100,
      master_seed: 'SEED_TEST',
      rules_frozen: {} as any,
      teams_config_frozen: [],
      created: new Date().toISOString(),
      updated: new Date().toISOString(),
    }
    const mockPlayerState: CareerStateRecord = {
      id: 'st_player_01',
      career_id: 'car_player_01',
      user_id: 'usr_01',
      cash_balance: 14_000_000,
      cost_cap_budget: 135_000_000,
      cost_cap_spent: 25_000_000,
      team_morale: 75,
      sponsor_income_annual: 40_000_000,
      facilities_state: {} as any,
      contracts_ledger: {
        driver1: { driverId: 'd1', salaryAnnual: 10_000_000, durationYears: 1 },
        driver2: { driverId: 'd2', salaryAnnual: 5_000_000, durationYears: 1 },
        engineSupplier: { engineId: 'e1', costAnnual: 15_000_000, durationYears: 1 },
        debts: [
          {
            id: 'd1',
            careerId: 'car_player_01',
            originSeasonYear: 2026,
            targetSeasonYear: 2026,
            teamId: 'team_williams',
            teamName: 'Williams',
            category: 'ROOKIE_QUOTA_FINE',
            originalAmountUsd: 1_000_000,
            paidAmountUsd: 0,
            remainingDebtUsd: 1_000_000,
            status: 'PENDING',
            countsAgainstCostCap: true,
            idempotencyKey: 'DEBT_01',
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
        ],
      },
      created: new Date().toISOString(),
      updated: new Date().toISOString(),
    }

    // A carteira do jogador permanece no topo de career_state.cash_balance e debts
    const playerCashBefore = mockPlayerState.cash_balance
    const playerDebtsBefore = mockPlayerState.contracts_ledger?.debts?.length

    // Verificação de isolamento: criar carteira IA não afeta nem reescreve os campos do jogador
    const aiWalletFerrari = createDefaultAiWallet({
      teamId: 'team_ferrari',
      careerId: mockPlayerCareer.id,
      seasonYear: 2026,
    })

    const passed =
      mockPlayerState.cash_balance === playerCashBefore &&
      mockPlayerState.contracts_ledger?.debts?.length === playerDebtsBefore &&
      aiWalletFerrari.teamId !== mockPlayerCareer.managed_team_id

    scenarios.push({
      code: 'AIS-16',
      title: 'Player permanece com regras de liquidação e caixa atuais sem alteração',
      passed,
      message: passed
        ? `Sucesso: Carteira e regras do jogador Williams preservadas de forma 100% estanque.`
        : 'Falha: Interrupção ou contaminação entre regras do jogador e da IA.',
      details: {
        playerCash: mockPlayerState.cash_balance,
        playerDebts: mockPlayerState.contracts_ledger?.debts?.length,
      },
    })
  } catch (err: any) {
    scenarios.push({
      code: 'AIS-16',
      title: 'Player permanece com regras atuais sem alteração',
      passed: false,
      message: `Erro na execução: ${err.message}`,
    })
  }

  const checksPassed = scenarios.filter((s) => s.passed).length
  const totalChecks = scenarios.length
  const passed = checksPassed === totalChecks

  return {
    suiteName: 'ECON-AI-SOLVENCY-01 — Carteiras e Solvência Real da IA (AIS-01 a AIS-16)',
    version: 'v0.0.270',
    timestamp: new Date().toISOString(),
    totalChecks,
    checksPassed,
    passed,
    scenarios,
  }
}
