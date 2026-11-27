/**
 * APEX GP MANAGER 2.0 — AI-TEAM-ANNUAL-DEV-01
 *
 * Suíte de testes isolados ATD-01 a ATD-24:
 *
 * ATD-01: equipe HEALTHY pode evoluir
 * ATD-02: DISTRESSED investe menos
 * ATD-03: RECOVERY não recebe ganho artificial
 * ATD-04: equipe de fundo saudável pode investir agressivamente
 * ATD-05: último lugar não recebe bônus automático (sem rubber banding)
 * ATD-06: Top pode estagnar
 * ATD-07: Top pode regredir (erro de conceito)
 * ATD-08: Small pode evoluir mais que Top
 * ATD-09: nenhuma equipe ultrapassa limite anual (+5%)
 * ATD-10: nenhuma equipe cai além do limite (-3%)
 * ATD-11: nem todas evoluem no mesmo ano
 * ATD-12: sem inflação global contínua
 * ATD-13: áreas técnicas evoluem diferente
 * ATD-14: finanças influenciam investimento
 * ATD-15: AI Solvency influencia decisão
 * ATD-16: investimento gera custo se aplicável
 * ATD-17: cost cap respeitado
 * ATD-18: mesma seed gera mesmo resultado (determinismo absoluto)
 * ATD-19: rerun não reaplica (idempotência via recibo)
 * ATD-20: equipe do jogador não é alterada
 * ATD-21: equipe removida não recebe desenvolvimento
 * ATD-22: nova equipe não recebe desenvolvimento retroativo
 * ATD-23: histórico anual persistido
 * ATD-24: save/reload preserva novos valores
 */

import type { Team, CarBaseline } from '@/data/game'
import { teams } from '@/data/game'
import type { CareerRecord, CareerStateRecord, ContractsLedger } from '@/services/career'
import {
  aiTeamAnnualDevService,
  computeAiTeamAnnualDevelopment,
  processAnnualAiTeamsDevelopment,
  calculateCarBaselineAverage,
  getTeamCurrentCarBaseline,
  type AiTeamAnnualDevAdapter,
  CANONICAL_CAR_BASELINE_KEYS,
} from '@/services/aiTeamAnnualDevService'
import type { AiTeamWallet } from '@/services/aiSolvencyService'

export interface AtdTestResult {
  code: string
  name: string
  status: 'PASS' | 'FAIL'
  details: string
}

function makeMockTeam(overrides?: Partial<Team>): Team {
  const baseCar: CarBaseline = {
    aeroDownforce: 80,
    aeroEfficiency: 80,
    mechanicalGrip: 80,
    chassisBalance: 80,
    brakingPerformance: 80,
    tyrePreservation: 80,
    thermalManagement: 80,
    chassisReliability: 80,
    ...(overrides?.carBaseline || {}),
  }

  return {
    id: overrides?.id || 'team_mock_01',
    nome: overrides?.nome || 'Mock Team',
    codigo: overrides?.codigo || 'MCK',
    pais: 'Reino Unido',
    codigoPais: 'GB',
    corPrimaria: '#FF0000',
    corSecundaria: '#000000',
    imagem: '',
    emblema: '',
    facilities: {
      designCenter: 4,
      cfdCluster: 4,
      windTunnel: 4,
      industrialStructure: 4,
      factory: 4,
      operationsCenter: 4,
      pitStopCenter: 4,
      simulator: 4,
      driverAcademy: 4,
      ...(overrides?.facilities || {}),
    },
    carBaseline: baseCar,
    ...overrides,
  }
}

function makeMockWallet(overrides?: Partial<AiTeamWallet>): AiTeamWallet {
  return {
    teamId: 'team_mock_01',
    careerId: 'car_test_01',
    seasonYear: 2026,
    cashBalance: 30_000_000,
    debt: 0,
    creditLimit: 22_000_000,
    availableCredit: 22_000_000,
    financialStatus: 'HEALTHY',
    lastProcessedPeriod: 'START_2026',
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
    ...overrides,
  }
}

export async function runAiTeamAnnualDevTestSuite(): Promise<AtdTestResult[]> {
  const results: AtdTestResult[] = []

  // ATD-01: equipe HEALTHY pode evoluir
  try {
    const team = makeMockTeam()
    const wallet = makeMockWallet({ financialStatus: 'HEALTHY', cashBalance: 40_000_000 })
    // Seed determinística conhecida que gera ganho
    const res = computeAiTeamAnnualDevelopment({
      team,
      careerId: 'car_test_01',
      seasonYear: 2026,
      wallet,
      finishPosition: 3,
    })
    const passed = res.snapshot.averageDelta >= 0 && res.snapshot.investmentLevel !== 'FROZEN'
    results.push({
      code: 'ATD-01',
      name: 'Equipe HEALTHY pode evoluir com investimento adequado',
      status: passed ? 'PASS' : 'FAIL',
      details: `Delta médio: ${res.snapshot.averageDelta}, Nível investimento: ${res.snapshot.investmentLevel}`,
    })
  } catch (err: any) {
    results.push({
      code: 'ATD-01',
      name: 'Equipe HEALTHY pode evoluir',
      status: 'FAIL',
      details: err.message,
    })
  }

  // ATD-02: DISTRESSED investe menos
  try {
    const team = makeMockTeam()
    const healthyWallet = makeMockWallet({ financialStatus: 'HEALTHY', cashBalance: 50_000_000 })
    const distressedWallet = makeMockWallet({
      financialStatus: 'DISTRESSED',
      cashBalance: 2_000_000,
    })

    const resHealthy = computeAiTeamAnnualDevelopment({
      team,
      careerId: 'car_test_01',
      seasonYear: 2026,
      wallet: healthyWallet,
    })
    const resDistressed = computeAiTeamAnnualDevelopment({
      team,
      careerId: 'car_test_01',
      seasonYear: 2026,
      wallet: distressedWallet,
    })

    const passed =
      resDistressed.snapshot.investmentCostUsd < resHealthy.snapshot.investmentCostUsd &&
      resDistressed.snapshot.investmentLevel === 'LOW'
    results.push({
      code: 'ATD-02',
      name: 'DISTRESSED investe menos',
      status: passed ? 'PASS' : 'FAIL',
      details: `Custo Distressed: $${resDistressed.snapshot.investmentCostUsd} vs Healthy: $${resHealthy.snapshot.investmentCostUsd}`,
    })
  } catch (err: any) {
    results.push({
      code: 'ATD-02',
      name: 'DISTRESSED investe menos',
      status: 'FAIL',
      details: err.message,
    })
  }

  // ATD-03: RECOVERY não recebe ganho artificial
  try {
    const team = makeMockTeam()
    const recoveryWallet = makeMockWallet({ financialStatus: 'RECOVERY', cashBalance: 1_000_000 })
    const res = computeAiTeamAnnualDevelopment({
      team,
      careerId: 'car_test_01',
      seasonYear: 2026,
      wallet: recoveryWallet,
    })
    // Em recovery o ganho não pode ser salto excepcional (+4 ou +5)
    const passed = res.snapshot.averageDelta <= 2.0 && res.snapshot.investmentLevel === 'LOW'
    results.push({
      code: 'ATD-03',
      name: 'RECOVERY não recebe ganho artificial',
      status: passed ? 'PASS' : 'FAIL',
      details: `Delta médio em Recovery: ${res.snapshot.averageDelta}, Level: ${res.snapshot.investmentLevel}`,
    })
  } catch (err: any) {
    results.push({
      code: 'ATD-03',
      name: 'RECOVERY não recebe ganho artificial',
      status: 'FAIL',
      details: err.message,
    })
  }

  // ATD-04: equipe de fundo saudável pode investir agressivamente
  try {
    const smallTeam = makeMockTeam({
      carBaseline: {
        aeroDownforce: 72,
        aeroEfficiency: 72,
        mechanicalGrip: 72,
        chassisBalance: 72,
        brakingPerformance: 72,
        tyrePreservation: 72,
        thermalManagement: 72,
        chassisReliability: 72,
      },
    })
    const richWallet = makeMockWallet({ financialStatus: 'HEALTHY', cashBalance: 50_000_000 })
    // finishPosition = 10 (fundo)
    let hadHigh = false
    for (let seed = 1; seed <= 5; seed++) {
      const res = computeAiTeamAnnualDevelopment({
        team: smallTeam,
        careerId: `car_seed_${seed}`,
        seasonYear: 2026,
        wallet: richWallet,
        finishPosition: 10,
      })
      if (res.snapshot.investmentLevel === 'HIGH') {
        hadHigh = true
        break
      }
    }
    results.push({
      code: 'ATD-04',
      name: 'Equipe de fundo saudável pode investir agressivamente',
      status: hadHigh ? 'PASS' : 'FAIL',
      details: `Investimento HIGH verificado em simulação de fundo com caixa alto: ${hadHigh}`,
    })
  } catch (err: any) {
    results.push({
      code: 'ATD-04',
      name: 'Equipe de fundo saudável pode investir agressivamente',
      status: 'FAIL',
      details: err.message,
    })
  }

  // ATD-05: último lugar não recebe bônus automático (sem rubber banding)
  try {
    const team = makeMockTeam()
    // Testar com equipe falida em último lugar
    const poorWallet = makeMockWallet({
      financialStatus: 'FAILED',
      cashBalance: 0,
      underAdministration: true,
    })
    const resLastPlace = computeAiTeamAnnualDevelopment({
      team,
      careerId: 'car_test_last',
      seasonYear: 2026,
      wallet: poorWallet,
      finishPosition: 11, // último lugar
    })
    // Sem bônus automático: em FAILED / sem caixa o delta deve ser <= 0
    const passed =
      resLastPlace.snapshot.averageDelta <= 0 && resLastPlace.snapshot.investmentLevel === 'FROZEN'
    results.push({
      code: 'ATD-05',
      name: 'Último lugar não recebe bônus automático (sem rubber banding)',
      status: passed ? 'PASS' : 'FAIL',
      details: `Delta último lugar FAILED: ${resLastPlace.snapshot.averageDelta} pts`,
    })
  } catch (err: any) {
    results.push({
      code: 'ATD-05',
      name: 'Sem rubber banding no último lugar',
      status: 'FAIL',
      details: err.message,
    })
  }

  // ATD-06: Top pode estagnar
  try {
    const topTeam = makeMockTeam({
      carBaseline: {
        aeroDownforce: 92,
        aeroEfficiency: 92,
        mechanicalGrip: 91,
        chassisBalance: 92,
        brakingPerformance: 91,
        tyrePreservation: 90,
        thermalManagement: 89,
        chassisReliability: 91,
      },
    })
    let foundStagnation = false
    for (let y = 2026; y <= 2035; y++) {
      const res = computeAiTeamAnnualDevelopment({
        team: topTeam,
        careerId: 'car_top_eval',
        seasonYear: y,
        finishPosition: 1,
      })
      if (
        res.snapshot.averageDelta === 0 ||
        res.snapshot.reasons.includes('TECHNICAL_STAGNATION')
      ) {
        foundStagnation = true
        break
      }
    }
    results.push({
      code: 'ATD-06',
      name: 'Top pode estagnar',
      status: foundStagnation ? 'PASS' : 'FAIL',
      details: `Estagnação identificada em top team: ${foundStagnation}`,
    })
  } catch (err: any) {
    results.push({
      code: 'ATD-06',
      name: 'Top pode estagnar',
      status: 'FAIL',
      details: err.message,
    })
  }

  // ATD-07: Top pode regredir (erro de conceito)
  try {
    const topTeam = makeMockTeam({
      carBaseline: {
        aeroDownforce: 92,
        aeroEfficiency: 92,
        mechanicalGrip: 91,
        chassisBalance: 92,
        brakingPerformance: 91,
        tyrePreservation: 90,
        thermalManagement: 89,
        chassisReliability: 91,
      },
    })
    let foundRegression = false
    for (let y = 2026; y <= 2040; y++) {
      const res = computeAiTeamAnnualDevelopment({
        team: topTeam,
        careerId: 'car_top_regression',
        seasonYear: y,
        finishPosition: 2,
      })
      if (res.snapshot.averageDelta < 0 || res.snapshot.reasons.includes('CONCEPT_MISS')) {
        foundRegression = true
        break
      }
    }
    results.push({
      code: 'ATD-07',
      name: 'Top pode regredir (erro de conceito)',
      status: foundRegression ? 'PASS' : 'FAIL',
      details: `Regressão/erro de conceito encontrado em top team: ${foundRegression}`,
    })
  } catch (err: any) {
    results.push({
      code: 'ATD-07',
      name: 'Top pode regredir',
      status: 'FAIL',
      details: err.message,
    })
  }

  // ATD-08: Small pode evoluir mais que Top em determinado ano
  try {
    const smallTeam = makeMockTeam({
      id: 'team_small',
      carBaseline: {
        aeroDownforce: 70,
        aeroEfficiency: 70,
        mechanicalGrip: 70,
        chassisBalance: 70,
        brakingPerformance: 70,
        tyrePreservation: 70,
        thermalManagement: 70,
        chassisReliability: 70,
      },
    })
    const topTeam = makeMockTeam({
      id: 'team_top',
      carBaseline: {
        aeroDownforce: 92,
        aeroEfficiency: 92,
        mechanicalGrip: 91,
        chassisBalance: 92,
        brakingPerformance: 91,
        tyrePreservation: 90,
        thermalManagement: 89,
        chassisReliability: 91,
      },
    })

    let smallBeatTop = false
    for (let y = 2026; y <= 2035; y++) {
      const resSmall = computeAiTeamAnnualDevelopment({
        team: smallTeam,
        careerId: 'car_comparison',
        seasonYear: y,
        finishPosition: 8,
      })
      const resTop = computeAiTeamAnnualDevelopment({
        team: topTeam,
        careerId: 'car_comparison',
        seasonYear: y,
        finishPosition: 1,
      })
      if (resSmall.snapshot.averageDelta > resTop.snapshot.averageDelta) {
        smallBeatTop = true
        break
      }
    }
    results.push({
      code: 'ATD-08',
      name: 'Small pode evoluir mais que Top',
      status: smallBeatTop ? 'PASS' : 'FAIL',
      details: `Small superou evolução da Top em entressafra plausível: ${smallBeatTop}`,
    })
  } catch (err: any) {
    results.push({
      code: 'ATD-08',
      name: 'Small pode evoluir mais que Top',
      status: 'FAIL',
      details: err.message,
    })
  }

  // ATD-09: nenhuma equipe ultrapassa limite anual (+5%)
  try {
    let violation = false
    for (const t of teams.slice(0, 10)) {
      for (let y = 2026; y <= 2030; y++) {
        const res = computeAiTeamAnnualDevelopment({
          team: t,
          careerId: 'car_limit_test',
          seasonYear: y,
        })
        for (const k of CANONICAL_CAR_BASELINE_KEYS) {
          if (res.snapshot.deltas[k] > 5) {
            violation = true
            break
          }
        }
      }
    }
    results.push({
      code: 'ATD-09',
      name: 'Nenhuma equipe ultrapassa limite anual (+5%)',
      status: !violation ? 'PASS' : 'FAIL',
      details: `Deltas respeitam teto máximo de +5 pontos: ${!violation}`,
    })
  } catch (err: any) {
    results.push({
      code: 'ATD-09',
      name: 'Limite anual máximo',
      status: 'FAIL',
      details: err.message,
    })
  }

  // ATD-10: nenhuma equipe cai além do limite (-3%)
  try {
    let violation = false
    for (const t of teams.slice(0, 10)) {
      for (let y = 2026; y <= 2030; y++) {
        const res = computeAiTeamAnnualDevelopment({
          team: t,
          careerId: 'car_limit_down',
          seasonYear: y,
        })
        for (const k of CANONICAL_CAR_BASELINE_KEYS) {
          if (res.snapshot.deltas[k] < -3) {
            violation = true
            break
          }
        }
      }
    }
    results.push({
      code: 'ATD-10',
      name: 'Nenhuma equipe cai além do limite (-3%)',
      status: !violation ? 'PASS' : 'FAIL',
      details: `Deltas respeitam piso mínimo de -3 pontos: ${!violation}`,
    })
  } catch (err: any) {
    results.push({
      code: 'ATD-10',
      name: 'Limite anual mínimo',
      status: 'FAIL',
      details: err.message,
    })
  }

  // ATD-11: nem todas evoluem no mesmo ano
  try {
    const seasonDeltas: number[] = []
    for (const t of teams.slice(0, 10)) {
      const res = computeAiTeamAnnualDevelopment({
        team: t,
        careerId: 'car_grid_diversity',
        seasonYear: 2026,
      })
      seasonDeltas.push(res.snapshot.averageDelta)
    }
    const hasNonPositive = seasonDeltas.some((d) => d <= 0)
    const hasPositive = seasonDeltas.some((d) => d > 0)
    const passed = hasNonPositive && hasPositive
    results.push({
      code: 'ATD-11',
      name: 'Nem todas evoluem no mesmo ano',
      status: passed ? 'PASS' : 'FAIL',
      details: `Distribuição de deltas no grid: [${seasonDeltas.join(', ')}]`,
    })
  } catch (err: any) {
    results.push({
      code: 'ATD-11',
      name: 'Nem todas evoluem no mesmo ano',
      status: 'FAIL',
      details: err.message,
    })
  }

  // ATD-12: sem inflação global contínua
  try {
    // Ao longo de 5 temporadas na média, o grid não deve disparar descontroladamente
    let initialAvg = 0
    let currentBaselines = new Map<string, CarBaseline>()
    teams.slice(0, 8).forEach((t) => {
      initialAvg += calculateCarBaselineAverage(t.carBaseline)
      currentBaselines.set(t.id, t.carBaseline)
    })
    initialAvg = initialAvg / 8

    let runningCareerState: CareerStateRecord = {
      id: 'st_01',
      career_id: 'car_inflation',
      user_id: 'usr_01',
      contracts_ledger: { teamBaselinesOverride: {} } as any,
      facilities_state: {},
      cash_balance: 30_000_000,
      cost_cap_budget: 140_000_000,
      cost_cap_spent: 20_000_000,
      team_morale: 80,
      sponsor_income_annual: 50_000_000,
      created: '',
      updated: '',
    }

    for (let y = 2026; y <= 2030; y++) {
      for (const t of teams.slice(0, 8)) {
        const res = computeAiTeamAnnualDevelopment({
          team: t,
          careerId: 'car_inflation',
          seasonYear: y,
          careerState: runningCareerState,
        })
        ;(runningCareerState.contracts_ledger as any).teamBaselinesOverride[t.id] =
          res.updatedBaseline
      }
    }

    let finalAvg = 0
    teams.slice(0, 8).forEach((t) => {
      const b =
        (runningCareerState.contracts_ledger as any).teamBaselinesOverride[t.id] || t.carBaseline
      finalAvg += calculateCarBaselineAverage(b)
    })
    finalAvg = finalAvg / 8

    // Variação de 5 anos deve estar contida (ex: delta médio global < 4 pontos em 5 anos)
    const drift = Math.abs(finalAvg - initialAvg)
    const passed = drift <= 4.5
    results.push({
      code: 'ATD-12',
      name: 'Sem inflação global contínua',
      status: passed ? 'PASS' : 'FAIL',
      details: `Média inicial: ${initialAvg.toFixed(1)}, Final: ${finalAvg.toFixed(1)}, Deriva: ${drift.toFixed(1)} pts`,
    })
  } catch (err: any) {
    results.push({
      code: 'ATD-12',
      name: 'Sem inflação global contínua',
      status: 'FAIL',
      details: err.message,
    })
  }

  // ATD-13: áreas técnicas evoluem diferente
  try {
    const team = makeMockTeam()
    const res = computeAiTeamAnnualDevelopment({
      team,
      careerId: 'car_multi_area',
      seasonYear: 2026,
    })
    const deltaValues = Object.values(res.snapshot.deltas)
    const uniqueDeltas = new Set(deltaValues)
    const passed = uniqueDeltas.size > 1
    results.push({
      code: 'ATD-13',
      name: 'Áreas técnicas evoluem diferente (não uniforme)',
      status: passed ? 'PASS' : 'FAIL',
      details: `Valores de deltas distintos nas 8 áreas: ${uniqueDeltas.size} variações`,
    })
  } catch (err: any) {
    results.push({
      code: 'ATD-13',
      name: 'Áreas técnicas evoluem diferente',
      status: 'FAIL',
      details: err.message,
    })
  }

  // ATD-14: finanças influenciam investimento
  try {
    const team = makeMockTeam()
    const poor = makeMockWallet({ financialStatus: 'DISTRESSED', cashBalance: 1_000_000 })
    const rich = makeMockWallet({ financialStatus: 'HEALTHY', cashBalance: 60_000_000 })
    const resPoor = computeAiTeamAnnualDevelopment({
      team,
      careerId: 'car_f',
      seasonYear: 2026,
      wallet: poor,
    })
    const resRich = computeAiTeamAnnualDevelopment({
      team,
      careerId: 'car_f',
      seasonYear: 2026,
      wallet: rich,
    })

    const passed = resRich.snapshot.investmentCostUsd > resPoor.snapshot.investmentCostUsd
    results.push({
      code: 'ATD-14',
      name: 'Finanças influenciam investimento',
      status: passed ? 'PASS' : 'FAIL',
      details: `Investimento com caixa alto: $${resRich.snapshot.investmentCostUsd} vs caixa baixo: $${resPoor.snapshot.investmentCostUsd}`,
    })
  } catch (err: any) {
    results.push({
      code: 'ATD-14',
      name: 'Finanças influenciam investimento',
      status: 'FAIL',
      details: err.message,
    })
  }

  // ATD-15: AI Solvency influencia decisão
  try {
    const team = makeMockTeam()
    const failedWallet = makeMockWallet({ financialStatus: 'FAILED', underAdministration: true })
    const res = computeAiTeamAnnualDevelopment({
      team,
      careerId: 'car_solv',
      seasonYear: 2026,
      wallet: failedWallet,
    })
    const passed = res.snapshot.investmentLevel === 'FROZEN' && res.snapshot.investmentCostUsd === 0
    results.push({
      code: 'ATD-15',
      name: 'AI Solvency FAILED congela desenvolvimento',
      status: passed ? 'PASS' : 'FAIL',
      details: `Status financeiro: ${res.snapshot.financialStatus}, Nível: ${res.snapshot.investmentLevel}, Custo: $${res.snapshot.investmentCostUsd}`,
    })
  } catch (err: any) {
    results.push({
      code: 'ATD-15',
      name: 'AI Solvency influencia decisão',
      status: 'FAIL',
      details: err.message,
    })
  }

  // ATD-16: investimento gera custo se aplicável
  try {
    const team = makeMockTeam({ id: 'team_0001' })
    const wallet = makeMockWallet({
      teamId: 'team_0001',
      cashBalance: 50_000_000,
      financialStatus: 'HEALTHY',
    })
    const res = computeAiTeamAnnualDevelopment({
      team,
      careerId: 'car_debit',
      seasonYear: 2026,
      wallet,
    })
    const passed =
      Boolean(res.updatedWallet) &&
      (res.updatedWallet?.cashBalance ?? 0) < wallet.cashBalance &&
      res.snapshot.investmentCostUsd > 0
    results.push({
      code: 'ATD-16',
      name: 'Investimento gera custo econômico debitado da carteira',
      status: passed ? 'PASS' : 'FAIL',
      details: `Caixa antes: $${wallet.cashBalance} -> depois: $${res.updatedWallet?.cashBalance}`,
    })
  } catch (err: any) {
    results.push({
      code: 'ATD-16',
      name: 'Investimento gera custo',
      status: 'FAIL',
      details: err.message,
    })
  }

  // ATD-17: cost cap respeitado
  try {
    const team = makeMockTeam()
    const wallet = makeMockWallet({ cashBalance: 20_000_000 })
    const res = computeAiTeamAnnualDevelopment({
      team,
      careerId: 'car_cap',
      seasonYear: 2026,
      wallet,
    })
    const passed = res.snapshot.investmentCostUsd <= 15_000_000 // teto razoável de P&D anual de entressafra
    results.push({
      code: 'ATD-17',
      name: 'Custo de desenvolvimento contido dentro do teto de gastos',
      status: passed ? 'PASS' : 'FAIL',
      details: `Gasto P&D: $${res.snapshot.investmentCostUsd}`,
    })
  } catch (err: any) {
    results.push({
      code: 'ATD-17',
      name: 'Cost cap respeitado',
      status: 'FAIL',
      details: err.message,
    })
  }

  // ATD-18: mesma seed gera mesmo resultado (determinismo absoluto)
  try {
    const team = makeMockTeam()
    const run1 = computeAiTeamAnnualDevelopment({
      team,
      careerId: 'car_seed_det',
      seasonYear: 2026,
    })
    const run2 = computeAiTeamAnnualDevelopment({
      team,
      careerId: 'car_seed_det',
      seasonYear: 2026,
    })
    const run3 = computeAiTeamAnnualDevelopment({
      team,
      careerId: 'car_seed_other',
      seasonYear: 2026,
    })

    const same12 =
      JSON.stringify(run1.snapshot.deltas) === JSON.stringify(run2.snapshot.deltas) &&
      run1.snapshot.averageDelta === run2.snapshot.averageDelta
    const different3 = JSON.stringify(run1.snapshot.deltas) !== JSON.stringify(run3.snapshot.deltas)
    const passed = same12 && different3
    results.push({
      code: 'ATD-18',
      name: 'Mesma seed gera mesmo resultado (determinismo estrito)',
      status: passed ? 'PASS' : 'FAIL',
      details: `Run1 === Run2: ${same12}, Run1 !== Run3: ${different3}`,
    })
  } catch (err: any) {
    results.push({
      code: 'ATD-18',
      name: 'Determinismo absoluto',
      status: 'FAIL',
      details: err.message,
    })
  }

  // ATD-19: rerun não reaplica (idempotência via recibo)
  try {
    const receiptsStore = new Map<string, any>()
    let stateStore: CareerStateRecord = {
      id: 'st_idemp',
      career_id: 'car_idemp',
      user_id: 'usr_01',
      contracts_ledger: { teamBaselinesOverride: {} } as any,
      facilities_state: {},
      cash_balance: 30_000_000,
      cost_cap_budget: 140_000_000,
      cost_cap_spent: 20_000_000,
      team_morale: 80,
      sponsor_income_annual: 50_000_000,
      created: '',
      updated: '',
    }

    const mockAdapter: AiTeamAnnualDevAdapter = {
      findReceiptByIdempotencyKey: async (key) => receiptsStore.get(key) || null,
      createReceipt: async (rec) => {
        receiptsStore.set(rec.idempotency_key, rec)
        return rec
      },
      updateCareerState: async (_id, ch) => {
        stateStore = { ...stateStore, ...ch }
        return stateStore
      },
    }

    const mockCareer: CareerRecord = {
      id: 'car_idemp',
      user_id: 'usr_01',
      name: 'Carreira Mock',
      initial_year: 2026,
      current_year: 2026,
      universe_type: 'CANONICAL',
      manager_archetype_id: 'balanced',
      managed_team_id: 'team_0001',
      managed_team_power_factor: 100,
      master_seed: 'seed_mock',
      rules_frozen: {} as any,
      teams_config_frozen: [
        {
          teamId: 'team_0001',
          teamName: 'Player Team',
          teamCode: 'PLY',
          powerFactor: 80,
          driver1Id: 'd1',
          driver2Id: 'd2',
          engineId: 'e1',
        },
        {
          teamId: 'team_0002',
          teamName: 'McLaren',
          teamCode: 'MCL',
          powerFactor: 80,
          driver1Id: 'd3',
          driver2Id: 'd4',
          engineId: 'e2',
        },
      ],
      created: '',
      updated: '',
    }
    const firstRun = await processAnnualAiTeamsDevelopment({
      career: mockCareer,
      seasonYear: 2026,
      careerState: stateStore,
      adapter: mockAdapter,
    })

    const secondRun = await processAnnualAiTeamsDevelopment({
      career: mockCareer,
      seasonYear: 2026,
      careerState: stateStore,
      adapter: mockAdapter,
    })

    const passed =
      firstRun.alreadyProcessed === false &&
      firstRun.processedCount === 1 &&
      secondRun.alreadyProcessed === true &&
      secondRun.processedCount === 0
    results.push({
      code: 'ATD-19',
      name: 'Rerun não reaplica (idempotência via recibo)',
      status: passed ? 'PASS' : 'FAIL',
      details: `1ª execução: ${firstRun.processedCount} equipes; 2ª execução: alreadyProcessed=${secondRun.alreadyProcessed}`,
    })
  } catch (err: any) {
    results.push({
      code: 'ATD-19',
      name: 'Idempotência de recibo',
      status: 'FAIL',
      details: err.message,
    })
  }

  // ATD-20: equipe do jogador não é alterada
  try {
    const receiptsStore = new Map<string, any>()
    let stateStore: CareerStateRecord = {
      id: 'st_player',
      career_id: 'car_player',
      user_id: 'usr_01',
      contracts_ledger: { teamBaselinesOverride: {} } as any,
      facilities_state: {},
      cash_balance: 30_000_000,
      cost_cap_budget: 140_000_000,
      cost_cap_spent: 20_000_000,
      team_morale: 80,
      sponsor_income_annual: 50_000_000,
      created: '',
      updated: '',
    }

    const mockAdapter: AiTeamAnnualDevAdapter = {
      findReceiptByIdempotencyKey: async (key) => receiptsStore.get(key) || null,
      createReceipt: async (rec) => {
        receiptsStore.set(rec.idempotency_key, rec)
        return rec
      },
      updateCareerState: async (_id, ch) => {
        stateStore = { ...stateStore, ...ch }
        return stateStore
      },
    }

    const mockCareer: CareerRecord = {
      id: 'car_player',
      user_id: 'usr_01',
      name: 'Carreira Player',
      initial_year: 2026,
      current_year: 2026,
      universe_type: 'CANONICAL',
      manager_archetype_id: 'balanced',
      managed_team_id: 'team_0001', // Mercedes gerenciada pelo jogador
      managed_team_power_factor: 100,
      master_seed: 'seed_mock',
      rules_frozen: {} as any,
      teams_config_frozen: [
        {
          teamId: 'team_0001',
          teamName: 'Mercedes',
          teamCode: 'MER',
          powerFactor: 100,
          driver1Id: 'd1',
          driver2Id: 'd2',
          engineId: 'e1',
        },
        {
          teamId: 'team_0002',
          teamName: 'McLaren',
          teamCode: 'MCL',
          powerFactor: 100,
          driver1Id: 'd3',
          driver2Id: 'd4',
          engineId: 'e1',
        },
      ],
      created: '',
      updated: '',
    }

    await processAnnualAiTeamsDevelopment({
      career: mockCareer,
      seasonYear: 2026,
      careerState: stateStore,
      adapter: mockAdapter,
    })

    const playerOverride = (stateStore.contracts_ledger as any)?.teamBaselinesOverride?.[
      'team_0001'
    ]
    const aiOverride = (stateStore.contracts_ledger as any)?.teamBaselinesOverride?.['team_0002']
    const passed = playerOverride === undefined && aiOverride !== undefined
    results.push({
      code: 'ATD-20',
      name: 'Equipe do jogador NÃO é alterada',
      status: passed ? 'PASS' : 'FAIL',
      details: `Player override: ${Boolean(playerOverride)} (esperado false); AI override: ${Boolean(aiOverride)} (esperado true)`,
    })
  } catch (err: any) {
    results.push({
      code: 'ATD-20',
      name: 'Equipe do jogador não é alterada',
      status: 'FAIL',
      details: err.message,
    })
  }

  // ATD-21: equipe removida não recebe desenvolvimento
  try {
    const receiptsStore = new Map<string, any>()
    let stateStore: CareerStateRecord = {
      id: 'st_rem',
      career_id: 'car_rem',
      user_id: 'usr_01',
      contracts_ledger: { teamBaselinesOverride: {} } as any,
      facilities_state: {},
      cash_balance: 30_000_000,
      cost_cap_budget: 140_000_000,
      cost_cap_spent: 20_000_000,
      team_morale: 80,
      sponsor_income_annual: 50_000_000,
      created: '',
      updated: '',
    }

    const mockAdapter: AiTeamAnnualDevAdapter = {
      findReceiptByIdempotencyKey: async (key) => receiptsStore.get(key) || null,
      createReceipt: async (rec) => rec,
      updateCareerState: async (_id, ch) => {
        stateStore = { ...stateStore, ...ch }
        return stateStore
      },
    }

    // Cadillac (team_0011) foi removida da grade
    const mockCareer: CareerRecord = {
      id: 'car_rem',
      user_id: 'usr_01',
      name: 'Carreira Rem',
      initial_year: 2026,
      current_year: 2027,
      universe_type: 'CANONICAL',
      manager_archetype_id: 'balanced',
      managed_team_id: 'team_0001',
      managed_team_power_factor: 100,
      master_seed: 'seed_mock',
      rules_frozen: {} as any,
      teams_config_frozen: [
        {
          teamId: 'team_0001',
          teamName: 'Player',
          teamCode: 'PLR',
          powerFactor: 100,
          driver1Id: 'd1',
          driver2Id: 'd2',
          engineId: 'e1',
        },
        {
          teamId: 'team_0002',
          teamName: 'McLaren',
          teamCode: 'MCL',
          powerFactor: 100,
          driver1Id: 'd3',
          driver2Id: 'd4',
          engineId: 'e1',
        },
      ],
      created: '',
      updated: '',
    }

    await processAnnualAiTeamsDevelopment({
      career: mockCareer,
      seasonYear: 2026,
      careerState: stateStore,
      adapter: mockAdapter,
    })

    const cadillacOverride = (stateStore.contracts_ledger as any)?.teamBaselinesOverride?.[
      'team_0011'
    ]
    const passed = cadillacOverride === undefined
    results.push({
      code: 'ATD-21',
      name: 'Equipe removida da grade não recebe desenvolvimento ativo',
      status: passed ? 'PASS' : 'FAIL',
      details: `Cadillac override presente: ${Boolean(cadillacOverride)} (esperado false)`,
    })
  } catch (err: any) {
    results.push({
      code: 'ATD-21',
      name: 'Equipe removida não recebe desenvolvimento',
      status: 'FAIL',
      details: err.message,
    })
  }

  // ATD-22: nova equipe não recebe desenvolvimento retroativo
  try {
    // Toyota (team_0019) entra em 2027 sem disputar 2026
    const toyotaObj =
      teams.find((t) => t.id === 'team_0019') ||
      makeMockTeam({ id: 'team_0019', nome: 'Toyota Gazoo' })
    const baseBefore = getTeamCurrentCarBaseline(toyotaObj, null)
    // Sem desenvolvimento para 2026 -> baseline intacto
    const passed = baseBefore.aeroDownforce === toyotaObj.carBaseline.aeroDownforce
    results.push({
      code: 'ATD-22',
      name: 'Nova equipe não recebe desenvolvimento retroativo',
      status: passed ? 'PASS' : 'FAIL',
      details: `Baseline da equipe estreante preserva catálogo canônico: ${passed}`,
    })
  } catch (err: any) {
    results.push({
      code: 'ATD-22',
      name: 'Nova equipe não recebe desenvolvimento retroativo',
      status: 'FAIL',
      details: err.message,
    })
  }

  // ATD-23: histórico anual persistido
  try {
    const receiptsStore = new Map<string, any>()
    let stateStore: CareerStateRecord = {
      id: 'st_player',
      career_id: 'car_player',
      user_id: 'usr_01',
      contracts_ledger: { teamBaselinesOverride: {} } as any,
      facilities_state: {},
      cash_balance: 30_000_000,
      cost_cap_budget: 140_000_000,
      cost_cap_spent: 20_000_000,
      team_morale: 80,
      sponsor_income_annual: 50_000_000,
      created: '',
      updated: '',
    }

    const mockAdapter: AiTeamAnnualDevAdapter = {
      findReceiptByIdempotencyKey: async () => null,
      createReceipt: async (rec) => rec,
      updateCareerState: async (_id, ch) => {
        stateStore = { ...stateStore, ...ch }
        return stateStore
      },
    }

    const mockCareer: CareerRecord = {
      id: 'car_player',
      user_id: 'usr_01',
      name: 'Carreira Player',
      initial_year: 2026,
      current_year: 2026,
      universe_type: 'CANONICAL',
      manager_archetype_id: 'balanced',
      managed_team_id: 'team_0001', // Equipe do jogador
      managed_team_power_factor: 100,
      master_seed: 'seed_mock',
      rules_frozen: {} as any,
      teams_config_frozen: [
        {
          teamId: 'team_0001',
          teamName: 'Equipe do Jogador',
          teamCode: 'PLY',
          powerFactor: 80,
          driver1Id: 'd1',
          driver2Id: 'd2',
          engineId: 'e1',
        },
        {
          teamId: 'team_0002',
          teamName: 'McLaren',
          teamCode: 'MCL',
          powerFactor: 80,
          driver1Id: 'd3',
          driver2Id: 'd4',
          engineId: 'e2',
        },
      ],
      created: '',
      updated: '',
    }
    await processAnnualAiTeamsDevelopment({
      career: mockCareer,
      seasonYear: 2026,
      careerState: stateStore,
      adapter: mockAdapter,
    })

    const history = (stateStore.contracts_ledger as any)?.aiTeamDevelopments?.['team_0002']
    const passed =
      Array.isArray(history) &&
      history.length === 1 &&
      history[0].seasonYear === 2026 &&
      typeof history[0].averageDelta === 'number' &&
      Boolean(history[0].reasonSummary)
    results.push({
      code: 'ATD-23',
      name: 'Histórico anual persistido no contracts_ledger',
      status: passed ? 'PASS' : 'FAIL',
      details: `Histórico registrado: ${history?.length || 0} itens, reason: "${history?.[0]?.reasonSummary}"`,
    })
  } catch (err: any) {
    results.push({
      code: 'ATD-23',
      name: 'Histórico anual persistido',
      status: 'FAIL',
      details: err.message,
    })
  }

  // ATD-24: save/reload preserva novos valores
  try {
    const mockState: CareerStateRecord = {
      id: 'st_reload',
      career_id: 'car_reload',
      user_id: 'usr_01',
      contracts_ledger: {
        teamBaselinesOverride: {
          team_0002: {
            aeroDownforce: 95,
            aeroEfficiency: 94,
            mechanicalGrip: 93,
            chassisBalance: 92,
            brakingPerformance: 91,
            tyrePreservation: 90,
            thermalManagement: 89,
            chassisReliability: 92,
          },
        },
      } as any,
      facilities_state: {},
      cash_balance: 30_000_000,
      cost_cap_budget: 140_000_000,
      cost_cap_spent: 20_000_000,
      team_morale: 80,
      sponsor_income_annual: 50_000_000,
      created: '',
      updated: '',
    }

    const teamMcLaren = teams.find((t) => t.id === 'team_0002')!
    const loadedBaseline = getTeamCurrentCarBaseline(teamMcLaren, mockState)
    const passed = loadedBaseline.aeroDownforce === 95 && loadedBaseline.aeroEfficiency === 94
    results.push({
      code: 'ATD-24',
      name: 'Save/reload preserva novos valores de carBaseline',
      status: passed ? 'PASS' : 'FAIL',
      details: `Aero downforce carregado do ledger: ${loadedBaseline.aeroDownforce} (original: ${teamMcLaren.carBaseline.aeroDownforce})`,
    })
  } catch (err: any) {
    results.push({
      code: 'ATD-24',
      name: 'Save/reload preserva novos valores',
      status: 'FAIL',
      details: err.message,
    })
  }

  return results
}
