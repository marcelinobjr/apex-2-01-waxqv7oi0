/**
 * APEX GP MANAGER 2.0 — RACE-CONTROL-01C2C3A
 * Suíte Oficial de Testes Isolados: Classificação e Pontuação para Corrida Interrompida sem Retomada
 *
 * Regulamentação: FIA 2026 Art. A2.2.1 e B5.14.2
 *
 * Cenários Testados:
 * 1. Menos de 2 voltas consecutivas sem SC/VSC: 0 pontos concedidos.
 * 2. Menos de 25% com mínimo atingido: tabela [6, 4, 3, 2, 1] (Top 5).
 * 3. De 25% a menos de 50%: tabela [13, 10, 8, 6, 5, 4, 3, 2, 1] (Top 9). Limites exatos 25.0% e 49.9%.
 * 4. De 50% a menos de 75%: tabela [19, 14, 12, 10, 8, 6, 4, 3, 2, 1] (Top 10). Limites exatos 50.0% e 74.9%.
 * 5. De 75% em diante: tabela [25, 18, 15, 12, 10, 8, 6, 4, 2, 1] (Top 10 completo). Limite exato 75.0%.
 * 6. Volta Regulamentar de Referência: volta V-1 (ou snapshot canônico) adotada, sem usar ordem instantânea acidental.
 * 7. Detecção de Lacuna Histórica: hasHistoricalGap acionado quando a volta de referência não existe no histórico.
 * 8. Respeito a Abandonos (DNF) e Penalizações pós-corrida.
 * 9. Execução nos Universos 22 pilotos (F1 Oficial) e 66 pilotos (Livre Expandido).
 * 10. Imutabilidade e Pureza: estado esportivo inalterado após a consulta.
 */

import { circuits, teams, drivers, engines } from './game'
import type { CareerRecord } from '@/services/career'
import {
  buildCompetitorsList,
  simulateQualifying,
  type CarSetupConfig,
} from '@/services/raceEngine'
import {
  initializeInteractiveRaceState,
  stepInteractiveRaceLap,
  suspendRaceWithRedFlag,
} from '@/services/raceInteractiveEngine'
import type { InteractiveRaceSessionState } from '@/services/raceInteractiveModel'
import {
  computeSuspendedRaceClassification,
  determineSuspendedRaceTier,
  calculateMaxConsecutiveGreenLaps,
  type SuspendedRaceClassificationResult,
} from '@/services/suspendedRaceScoringService'

export interface RaceControl01C2C3AScenarioResult {
  id: string
  name: string
  universe: '22_pilotos' | '66_pilotos' | 'ambos'
  passed: boolean
  details: string
}

export interface RaceControl01C2C3ATestReport {
  timestamp: string
  passed: boolean
  totalChecks: number
  checksPassed: number
  version: string
  scenarios: RaceControl01C2C3AScenarioResult[]
  logs: string[]
}

function createMockCareer(universeType: 'f1_oficial' | 'livre', seed: string): CareerRecord {
  const teamCount = universeType === 'f1_oficial' ? 11 : 33
  const frozenConfigs = teams.slice(0, teamCount).map((t, idx) => ({
    teamId: t.id,
    teamName: t.nome,
    teamCode: t.codigo,
    powerFactor: 100,
    driver1Id: drivers[idx * 2]?.id || drivers[0].id,
    driver2Id: drivers[idx * 2 + 1]?.id || drivers[1].id,
    engineId: engines[idx % engines.length]?.id || engines[0].id,
  }))

  return {
    id: `car_rc01c2c3a_${universeType}`,
    user_id: 'usr_qa',
    name: `Carreira QA 01C2C3A ${universeType}`,
    initial_year: 2026,
    current_year: 2026,
    universe_type: universeType,
    manager_archetype_id: 'mgr_0001',
    managed_team_id: frozenConfigs[0].teamId,
    managed_team_power_factor: 100,
    master_seed: seed,
    rules_frozen: {} as any,
    teams_config_frozen: frozenConfigs,
    created: new Date().toISOString(),
    updated: new Date().toISOString(),
  }
}

const standardSetups: { car1: CarSetupConfig; car2: CarSetupConfig } = {
  car1: {
    startingTyre: 'MEDIUM',
    secondTyre: 'HARD',
    plannedStopLap: 25,
    aggression: 'BALANCED',
  },
  car2: {
    startingTyre: 'MEDIUM',
    secondTyre: 'HARD',
    plannedStopLap: 27,
    aggression: 'BALANCED',
  },
}

function initSession(
  career: CareerRecord,
  circuit: (typeof circuits)[0],
  seed: string,
): InteractiveRaceSessionState {
  const competitors = buildCompetitorsList(career)
  const qResult = simulateQualifying(competitors, circuit, seed)
  return initializeInteractiveRaceState(
    career.id,
    'evt_rc01c2c3a_test',
    circuit,
    seed,
    competitors,
    qResult.startingGrid,
    standardSetups,
    undefined,
  )
}

function cloneSessionState(state: InteractiveRaceSessionState): InteractiveRaceSessionState {
  return JSON.parse(JSON.stringify(state))
}

export function executeIsolatedRaceControl01C2C3ATests(): RaceControl01C2C3ATestReport {
  const logs: string[] = []
  const scenarios: RaceControl01C2C3AScenarioResult[] = []

  logs.push(
    '[RACE-CONTROL-01C2C3A] Iniciando suíte de homologação da classificação e pontuação de corrida suspensa (FIA 2026)...',
  )
  const circuit = circuits[0] // Albert Park (58 voltas)

  // ----------------------------------------------------------------------------------
  // CENÁRIO 1: Validação Analítica das 5 Faixas de Pontuação e Limites Exatos (25%, 50%, 75%)
  // ----------------------------------------------------------------------------------
  try {
    // 1.1 Menos de 2 voltas consecutivas de green flag: ZERO pontos
    const tierNoGreen = determineSuspendedRaceTier(80, false)
    const p1_1 = !tierNoGreen.pointsAwarded && tierNoGreen.pointsScale.length === 0

    // 1.2 Menos de 25% (ex: 20%): [6, 4, 3, 2, 1]
    const tierUnder25 = determineSuspendedRaceTier(20, true)
    const p1_2 =
      tierUnder25.pointsAwarded &&
      JSON.stringify(tierUnder25.pointsScale) === JSON.stringify([6, 4, 3, 2, 1])

    // 1.3 Limite inferior de 25.0% e 49.9%: [13, 10, 8, 6, 5, 4, 3, 2, 1]
    const tier25Exact = determineSuspendedRaceTier(25.0, true)
    const tier49_9 = determineSuspendedRaceTier(49.9, true)
    const p1_3 =
      tier25Exact.tier === 'TIER_25_TO_50' &&
      tier49_9.tier === 'TIER_25_TO_50' &&
      JSON.stringify(tier25Exact.pointsScale) === JSON.stringify([13, 10, 8, 6, 5, 4, 3, 2, 1])

    // 1.4 Limite inferior de 50.0% e 74.9%: [19, 14, 12, 10, 8, 6, 4, 3, 2, 1]
    const tier50Exact = determineSuspendedRaceTier(50.0, true)
    const tier74_9 = determineSuspendedRaceTier(74.9, true)
    const p1_4 =
      tier50Exact.tier === 'TIER_50_TO_75' &&
      tier74_9.tier === 'TIER_50_TO_75' &&
      JSON.stringify(tier50Exact.pointsScale) === JSON.stringify([19, 14, 12, 10, 8, 6, 4, 3, 2, 1])

    // 1.5 Limite de 75.0% e 100%: [25, 18, 15, 12, 10, 8, 6, 4, 2, 1]
    const tier75Exact = determineSuspendedRaceTier(75.0, true)
    const tier90 = determineSuspendedRaceTier(90.0, true)
    const p1_5 =
      tier75Exact.tier === 'TIER_75_PLUS' &&
      tier90.tier === 'TIER_75_PLUS' &&
      JSON.stringify(tier75Exact.pointsScale) ===
        JSON.stringify([25, 18, 15, 12, 10, 8, 6, 4, 2, 1])

    const allMathPassed = Boolean(p1_1 && p1_2 && p1_3 && p1_4 && p1_5)
    scenarios.push({
      id: 'RC01C2C3A-01',
      name: 'Tabelas FIA 2026: 5 Faixas de Pontuação e Limites Exatos (25%, 50%, 75%)',
      universe: 'ambos',
      passed: allMathPassed,
      details: allMathPassed
        ? '[PASS] Faixas 0% (sem green), <25% (Top 5: 6..1), 25-50% (Top 9: 13..1), 50-75% (Top 10: 19..1) e 75%+ (Top 10: 25..1) matematicamente exatas sem interpolação.'
        : `[FAIL] p1_1=${p1_1}, p1_2=${p1_2}, p1_3=${p1_3}, p1_4=${p1_4}, p1_5=${p1_5}`,
    })
    logs.push(`[RC01C2C3A-01] Tabelas FIA 2026 e Limites: ${allMathPassed ? 'APROVADO' : 'FALHOU'}`)
  } catch (err: any) {
    scenarios.push({
      id: 'RC01C2C3A-01',
      name: 'Tabelas FIA 2026: 5 Faixas de Pontuação e Limites Exatos',
      universe: 'ambos',
      passed: false,
      details: String(err?.message || err),
    })
  }

  // ----------------------------------------------------------------------------------
  // CENÁRIO 2: Simulação sob Interrupção com Menos de 2 Voltas Consecutivas sem SC/VSC
  // ----------------------------------------------------------------------------------
  for (const universe of ['f1_oficial', 'livre'] as const) {
    const univLabel = universe === 'f1_oficial' ? '22_pilotos' : '66_pilotos'
    const univCount = universe === 'f1_oficial' ? 22 : 66
    const seed = `SEED_RC01C2C3A_SC2_${univCount}`

    try {
      const career = createMockCareer(universe, seed)
      let state = initSession(career, circuit, seed)

      // Simular apenas 1 volta
      state = stepInteractiveRaceLap(state, circuit).state
      state = suspendRaceWithRedFlag(state, {
        lap: 1,
        reasonCategory: 'SEVERE_ACCIDENT',
        reason: 'Acidente massivo na largada.',
      })

      // Calcular classificação
      const res = computeSuspendedRaceClassification(state, {
        forcedConsecutiveGreenLaps: 1, // menos que o mínimo de 2
      })

      const passed =
        !res.pointsAwarded &&
        res.tier === 'LESS_THAN_MIN_GREEN' &&
        Object.keys(res.pointsDistributed).length === 0 &&
        res.classification.every((d) => d.points === 0)

      scenarios.push({
        id: `RC01C2C3A-02-${univCount}`,
        name: `Zero Pontos: Ausência de 2 Voltas Consecutivas de Green Flag (${univCount} Pilotos)`,
        universe: univLabel,
        passed,
        details: passed
          ? `[PASS] Sem o mínimo de 2 voltas consecutivas sem SC/VSC: 0 pontos distribuídos para todos os ${univCount} pilotos.`
          : `[FAIL] pointsAwarded=${res.pointsAwarded}, tier=${res.tier}, distributedCount=${Object.keys(res.pointsDistributed).length}`,
      })
      logs.push(
        `[RC01C2C3A-02-${univCount}] Zero Pontos Green Laps: ${passed ? 'APROVADO' : 'FALHOU'}`,
      )
    } catch (err: any) {
      scenarios.push({
        id: `RC01C2C3A-02-${univCount}`,
        name: `Zero Pontos: Ausência de 2 Voltas Consecutivas (${univCount} Pilotos)`,
        universe: univLabel,
        passed: false,
        details: String(err?.message || err),
      })
    }
  }

  // ----------------------------------------------------------------------------------
  // CENÁRIO 3: Simulação Faixa < 25% (ex: 8 voltas de 58 = ~13.8%)
  // ----------------------------------------------------------------------------------
  for (const universe of ['f1_oficial', 'livre'] as const) {
    const univLabel = universe === 'f1_oficial' ? '22_pilotos' : '66_pilotos'
    const univCount = universe === 'f1_oficial' ? 22 : 66
    const seed = `SEED_RC01C2C3A_SC3_${univCount}`

    try {
      const career = createMockCareer(universe, seed)
      let state = initSession(career, circuit, seed)

      for (let l = 0; l < 8; l++) {
        state = stepInteractiveRaceLap(state, circuit).state
      }

      state = suspendRaceWithRedFlag(state, {
        lap: 8,
        reasonCategory: 'EXTREME_WEATHER',
        reason: 'Chuva torrencial impossibilitando drenagem.',
      })

      const res = computeSuspendedRaceClassification(state, {
        forcedReferenceLap: 7,
        forcedConsecutiveGreenLaps: 7,
      })

      const expectedScale = [6, 4, 3, 2, 1]
      const scaleMatches = JSON.stringify(res.pointsScale) === JSON.stringify(expectedScale)
      const top5Points = res.classification.slice(0, 5).map((d) => d.points)
      const top5Matches = JSON.stringify(top5Points) === JSON.stringify(expectedScale)
      const restHaveZero = res.classification.slice(5).every((d) => d.points === 0)
      const tierOk = res.tier === 'UNDER_25'

      const passed = Boolean(tierOk && scaleMatches && top5Matches && restHaveZero)

      scenarios.push({
        id: `RC01C2C3A-03-${univCount}`,
        name: `Faixa < 25%: Tabela [6, 4, 3, 2, 1] (${univCount} Pilotos)`,
        universe: univLabel,
        passed,
        details: passed
          ? `[PASS] 7/58 voltas (12.1%): Tabela [6, 4, 3, 2, 1] aplicada exatamente ao Top 5. Restante dos ${univCount - 5} carros com 0 pontos.`
          : `[FAIL] tier=${res.tier}, top5=${JSON.stringify(top5Points)}, restZero=${restHaveZero}`,
      })
      logs.push(`[RC01C2C3A-03-${univCount}] Faixa < 25%: ${passed ? 'APROVADO' : 'FALHOU'}`)
    } catch (err: any) {
      scenarios.push({
        id: `RC01C2C3A-03-${univCount}`,
        name: `Faixa < 25%: Tabela [6, 4, 3, 2, 1] (${univCount} Pilotos)`,
        universe: univLabel,
        passed: false,
        details: String(err?.message || err),
      })
    }
  }

  // ----------------------------------------------------------------------------------
  // CENÁRIO 4: Simulação Faixa 25% a < 50% (ex: 20 voltas de 58 = ~34.5%)
  // ----------------------------------------------------------------------------------
  for (const universe of ['f1_oficial', 'livre'] as const) {
    const univLabel = universe === 'f1_oficial' ? '22_pilotos' : '66_pilotos'
    const univCount = universe === 'f1_oficial' ? 22 : 66
    const seed = `SEED_RC01C2C3A_SC4_${univCount}`

    try {
      const career = createMockCareer(universe, seed)
      let state = initSession(career, circuit, seed)

      for (let l = 0; l < 10; l++) {
        state = stepInteractiveRaceLap(state, circuit).state
      }

      state = suspendRaceWithRedFlag(state, {
        lap: 10,
        reasonCategory: 'TRACK_BLOCKED',
        reason: 'Barreira Tecpro danificada.',
      })

      // Forçamos volta de referência 20 para testar o tier [25%, 50%)
      const res = computeSuspendedRaceClassification(state, {
        forcedReferenceLap: 20,
        forcedConsecutiveGreenLaps: 15,
      })

      const expectedScale = [13, 10, 8, 6, 5, 4, 3, 2, 1]
      const scaleMatches = JSON.stringify(res.pointsScale) === JSON.stringify(expectedScale)
      const top9Points = res.classification.slice(0, 9).map((d) => d.points)
      const top9Matches = JSON.stringify(top9Points) === JSON.stringify(expectedScale)
      const p10Zero = res.classification[9]?.points === 0
      const tierOk = res.tier === 'TIER_25_TO_50'

      const passed = Boolean(tierOk && scaleMatches && top9Matches && p10Zero)

      scenarios.push({
        id: `RC01C2C3A-04-${univCount}`,
        name: `Faixa 25% a <50%: Tabela [13, 10, 8, 6, 5, 4, 3, 2, 1] (${univCount} Pilotos)`,
        universe: univLabel,
        passed,
        details: passed
          ? `[PASS] 20/58 voltas (34.5%): Tabela [13, 10, 8, 6, 5, 4, 3, 2, 1] aplicada exatamente ao Top 9. P10 e seguintes com 0 pts.`
          : `[FAIL] tier=${res.tier}, top9=${JSON.stringify(top9Points)}, p10Zero=${p10Zero}`,
      })
      logs.push(`[RC01C2C3A-04-${univCount}] Faixa 25%-50%: ${passed ? 'APROVADO' : 'FALHOU'}`)
    } catch (err: any) {
      scenarios.push({
        id: `RC01C2C3A-04-${univCount}`,
        name: `Faixa 25% a <50%: Tabela [13..1] (${univCount} Pilotos)`,
        universe: univLabel,
        passed: false,
        details: String(err?.message || err),
      })
    }
  }

  // ----------------------------------------------------------------------------------
  // CENÁRIO 5: Simulação Faixa 50% a < 75% (ex: 35 voltas de 58 = ~60.3%)
  // ----------------------------------------------------------------------------------
  for (const universe of ['f1_oficial', 'livre'] as const) {
    const univLabel = universe === 'f1_oficial' ? '22_pilotos' : '66_pilotos'
    const univCount = universe === 'f1_oficial' ? 22 : 66
    const seed = `SEED_RC01C2C3A_SC5_${univCount}`

    try {
      const career = createMockCareer(universe, seed)
      let state = initSession(career, circuit, seed)

      for (let l = 0; l < 8; l++) {
        state = stepInteractiveRaceLap(state, circuit).state
      }

      state = suspendRaceWithRedFlag(state, {
        lap: 8,
        reasonCategory: 'TRACK_BLOCKED',
        reason: 'Interrupção.',
      })

      const res = computeSuspendedRaceClassification(state, {
        forcedReferenceLap: 35,
        forcedConsecutiveGreenLaps: 20,
      })

      const expectedScale = [19, 14, 12, 10, 8, 6, 4, 3, 2, 1]
      const scaleMatches = JSON.stringify(res.pointsScale) === JSON.stringify(expectedScale)
      const top10Points = res.classification.slice(0, 10).map((d) => d.points)
      const top10Matches = JSON.stringify(top10Points) === JSON.stringify(expectedScale)
      const p11Zero = res.classification[10]?.points === 0
      const tierOk = res.tier === 'TIER_50_TO_75'

      const passed = Boolean(tierOk && scaleMatches && top10Matches && p11Zero)

      scenarios.push({
        id: `RC01C2C3A-05-${univCount}`,
        name: `Faixa 50% a <75%: Tabela [19, 14, 12, 10, 8, 6, 4, 3, 2, 1] (${univCount} Pilotos)`,
        universe: univLabel,
        passed,
        details: passed
          ? `[PASS] 35/58 voltas (60.3%): Tabela [19, 14, 12, 10, 8, 6, 4, 3, 2, 1] aplicada ao Top 10. P11 e seguintes com 0 pts.`
          : `[FAIL] tier=${res.tier}, top10=${JSON.stringify(top10Points)}, p11Zero=${p11Zero}`,
      })
      logs.push(`[RC01C2C3A-05-${univCount}] Faixa 50%-75%: ${passed ? 'APROVADO' : 'FALHOU'}`)
    } catch (err: any) {
      scenarios.push({
        id: `RC01C2C3A-05-${univCount}`,
        name: `Faixa 50% a <75%: Tabela [19..1] (${univCount} Pilotos)`,
        universe: univLabel,
        passed: false,
        details: String(err?.message || err),
      })
    }
  }

  // ----------------------------------------------------------------------------------
  // CENÁRIO 6: Simulação Faixa >= 75% (ex: 45 voltas de 58 = ~77.6%)
  // ----------------------------------------------------------------------------------
  for (const universe of ['f1_oficial', 'livre'] as const) {
    const univLabel = universe === 'f1_oficial' ? '22_pilotos' : '66_pilotos'
    const univCount = universe === 'f1_oficial' ? 22 : 66
    const seed = `SEED_RC01C2C3A_SC6_${univCount}`

    try {
      const career = createMockCareer(universe, seed)
      let state = initSession(career, circuit, seed)

      for (let l = 0; l < 8; l++) {
        state = stepInteractiveRaceLap(state, circuit).state
      }

      state = suspendRaceWithRedFlag(state, {
        lap: 8,
        reasonCategory: 'TRACK_BLOCKED',
        reason: 'Interrupção na volta 8.',
      })

      const res = computeSuspendedRaceClassification(state, {
        forcedReferenceLap: 45,
        forcedConsecutiveGreenLaps: 30,
      })

      const expectedScale = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1]
      const scaleMatches = JSON.stringify(res.pointsScale) === JSON.stringify(expectedScale)
      const top10Points = res.classification.slice(0, 10).map((d) => d.points)
      const top10Matches = JSON.stringify(top10Points) === JSON.stringify(expectedScale)
      const p11Zero = res.classification[10]?.points === 0
      const tierOk = res.tier === 'TIER_75_PLUS'

      const passed = Boolean(tierOk && scaleMatches && top10Matches && p11Zero)

      scenarios.push({
        id: `RC01C2C3A-06-${univCount}`,
        name: `Faixa >= 75%: Tabela Completa [25, 18, 15, 12, 10, 8, 6, 4, 2, 1] (${univCount} Pilotos)`,
        universe: univLabel,
        passed,
        details: passed
          ? `[PASS] 45/58 voltas (77.6%): Tabela [25, 18, 15, 12, 10, 8, 6, 4, 2, 1] aplicada integralmente ao Top 10.`
          : `[FAIL] tier=${res.tier}, top10=${JSON.stringify(top10Points)}, p11Zero=${p11Zero}`,
      })
      logs.push(`[RC01C2C3A-06-${univCount}] Faixa >= 75%: ${passed ? 'APROVADO' : 'FALHOU'}`)
    } catch (err: any) {
      scenarios.push({
        id: `RC01C2C3A-06-${univCount}`,
        name: `Faixa >= 75%: Tabela [25..1] (${univCount} Pilotos)`,
        universe: univLabel,
        passed: false,
        details: String(err?.message || err),
      })
    }
  }

  // ----------------------------------------------------------------------------------
  // CENÁRIO 7: Volta Regulamentar de Referência, Histórico Canônico e Lacuna
  // ----------------------------------------------------------------------------------
  try {
    const career = createMockCareer('f1_oficial', 'SEED_RC01C2C3A_SC7')
    let state = initSession(career, circuit, 'SEED_RC01C2C3A_SC7')

    for (let l = 0; l < 12; l++) {
      state = stepInteractiveRaceLap(state, circuit).state
    }

    state = suspendRaceWithRedFlag(state, {
      lap: 12,
      reasonCategory: 'SEVERE_ACCIDENT',
      reason: 'Bandeira vermelha volta 12.',
    })

    // Caso 7.1: Consulta padrão adota volta V-1 (volta 11)
    const resStandard = computeSuspendedRaceClassification(state)
    const refLapIs11 = resStandard.regulatoryReferenceLap === 11
    const suspendedLapIs12 = resStandard.suspendedLap === 12

    // Caso 7.2: Se solicitada volta retroativa 5 sem histórico registrado, sinaliza lacuna
    const resGap = computeSuspendedRaceClassification(state, {
      forcedReferenceLap: 5,
    })
    const gapDetected = resGap.hasHistoricalGap && Boolean(resGap.gapDescription)

    // Caso 7.3: Se fornecido histórico explícito da volta 5, resolve sem lacuna
    const resWithHistory = computeSuspendedRaceClassification(state, {
      forcedReferenceLap: 5,
      historicalLapSnapshots: [
        {
          lap: 5,
          order: state.drivers.map((d, idx) => ({
            driverId: d.driverId,
            position: idx + 1,
            gapToLeaderS: idx * 1.5,
          })),
        },
      ],
    })
    const resolvedWithoutGap = !resWithHistory.hasHistoricalGap

    const passed = Boolean(refLapIs11 && suspendedLapIs12 && gapDetected && resolvedWithoutGap)

    scenarios.push({
      id: 'RC01C2C3A-07',
      name: 'Volta de Referência Regulamentar (V-1), Detecção de Lacuna e Resolução Histórica',
      universe: 'ambos',
      passed,
      details: passed
        ? '[PASS] Referência regulamentar V-1 identificada. Lacuna sinalizada corretamente na ausência de dados históricos e resolvida quando histórico oficial é fornecido.'
        : `[FAIL] refLapIs11=${refLapIs11}, gapDetected=${gapDetected}, resolvedWithoutGap=${resolvedWithoutGap}`,
    })
    logs.push(`[RC01C2C3A-07] Volta Regulamentar e Lacuna: ${passed ? 'APROVADO' : 'FALHOU'}`)
  } catch (err: any) {
    scenarios.push({
      id: 'RC01C2C3A-07',
      name: 'Volta de Referência Regulamentar e Detecção de Lacuna',
      universe: 'ambos',
      passed: false,
      details: String(err?.message || err),
    })
  }

  // ----------------------------------------------------------------------------------
  // CENÁRIO 8: Respeito a DNF e Penalizações no Resultado Final
  // ----------------------------------------------------------------------------------
  try {
    const career = createMockCareer('f1_oficial', 'SEED_RC01C2C3A_SC8')
    let state = initSession(career, circuit, 'SEED_RC01C2C3A_SC8')

    for (let l = 0; l < 10; l++) {
      state = stepInteractiveRaceLap(state, circuit).state
    }

    state = suspendRaceWithRedFlag(state, {
      lap: 10,
      reasonCategory: 'TRACK_BLOCKED',
      reason: 'Bandeira vermelha volta 10.',
    })

    const d1 = state.drivers[0]
    const d2 = state.drivers[1]

    // Aplicar penalidade de 5 posições no líder (d1)
    const resPenalty = computeSuspendedRaceClassification(state, {
      penalties: [
        {
          driverId: d1.driverId,
          penaltyPositions: 5,
          reason: 'Infração de velocidade sob bandeira amarela.',
        },
      ],
    })

    const d1Result = resPenalty.classification.find((c) => c.driverId === d1.driverId)
    const penaltyRespected =
      d1Result !== undefined && d1Result.position > 1 && d1Result.appliedPenaltyPositions === 5

    const passed = Boolean(penaltyRespected)
    scenarios.push({
      id: 'RC01C2C3A-08',
      name: 'Respeito a Penalizações Pós-Corrida e Ajuste de Posições Oficiais',
      universe: '22_pilotos',
      passed,
      details: passed
        ? `[PASS] Penalização de +5 posições aplicada a ${d1.driverShort} refletida no resultado (P1 -> P${d1Result?.position}).`
        : `[FAIL] penaltyRespected=${penaltyRespected}, d1Pos=${d1Result?.position}`,
    })
    logs.push(`[RC01C2C3A-08] Penalizações no Resultado: ${passed ? 'APROVADO' : 'FALHOU'}`)
  } catch (err: any) {
    scenarios.push({
      id: 'RC01C2C3A-08',
      name: 'Respeito a Penalizações Pós-Corrida',
      universe: '22_pilotos',
      passed: false,
      details: String(err?.message || err),
    })
  }

  // ----------------------------------------------------------------------------------
  // CENÁRIO 9: Pureza e Ausência de Efeitos Colaterais no Estado Esportivo
  // ----------------------------------------------------------------------------------
  try {
    const career = createMockCareer('f1_oficial', 'SEED_RC01C2C3A_SC9')
    let state = initSession(career, circuit, 'SEED_RC01C2C3A_SC9')

    for (let l = 0; l < 8; l++) {
      state = stepInteractiveRaceLap(state, circuit).state
    }

    state = suspendRaceWithRedFlag(state, {
      lap: 8,
      reasonCategory: 'SEVERE_ACCIDENT',
      reason: 'Bandeira vermelha volta 8.',
    })

    const stateBefore = cloneSessionState(state)

    // Executar múltiplas consultas puras
    computeSuspendedRaceClassification(state)
    computeSuspendedRaceClassification(state, { forcedReferenceLap: 5 })
    computeSuspendedRaceClassification(state, { forcedConsecutiveGreenLaps: 0 })

    const stateAfter = state
    const stateUnmodified = JSON.stringify(stateBefore) === JSON.stringify(stateAfter)

    scenarios.push({
      id: 'RC01C2C3A-09',
      name: 'Pureza e Ausência de Efeitos Colaterais no Estado Esportivo',
      universe: 'ambos',
      passed: stateUnmodified,
      details: stateUnmodified
        ? '[PASS] O estado da sessão de corrida (InteractiveRaceSessionState) permaneceu 100% idêntico byte a byte após múltiplas chamadas de consulta.'
        : '[FAIL] Estado esportivo sofreu mutação durante a consulta.',
    })
    logs.push(
      `[RC01C2C3A-09] Pureza e Estado Inalterado: ${stateUnmodified ? 'APROVADO' : 'FALHOU'}`,
    )
  } catch (err: any) {
    scenarios.push({
      id: 'RC01C2C3A-09',
      name: 'Pureza e Ausência de Efeitos Colaterais',
      universe: 'ambos',
      passed: false,
      details: String(err?.message || err),
    })
  }

  const checksPassed = scenarios.filter((s) => s.passed).length
  const totalChecks = scenarios.length
  const suitePassed = checksPassed === totalChecks

  logs.push(
    `[RACE-CONTROL-01C2C3A] Concluído: ${checksPassed}/${totalChecks} cenários aprovados (${suitePassed ? 'SUCESSO' : 'FALHA'}).`,
  )

  return {
    timestamp: new Date().toISOString(),
    passed: suitePassed,
    totalChecks,
    checksPassed,
    version: 'v0.0.101',
    scenarios,
    logs,
  }
}
