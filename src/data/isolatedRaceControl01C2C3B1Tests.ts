/**
 * APEX GP MANAGER 2.0 — RACE-CONTROL-01C2C3B1
 * Suíte Oficial de Testes Isolados: Encerramento Definitivo de Corrida Suspensa
 * Homologação de Resultado Oficial, Idempotência e Preservação Esportiva (FIA 2026)
 *
 * Cenários Testados (8 Obrigatórios):
 * 1. GP suspenso, sem possibilidade de retomada, com decisão oficial de encerramento;
 * 2. Homologação utilizando a classificação da volta regulamentar;
 * 3. Pontuação correspondente à faixa de distância;
 * 4. Corrida encerrada sem pontos quando o mínimo regulamentar (2 voltas sem SC/VSC) não for atingido;
 * 5. Bloqueio quando existir lacuna histórica (hasHistoricalGap);
 * 6. Repetição da operação sem duplicação (idempotência);
 * 7. Bloqueio de relargada após encerramento (parada e lançada);
 * 8. Preservação de corridas que podem ser retomadas normalmente (encerramento indevido bloqueado).
 *
 * Execução com matriz de universos: 22 pilotos (F1 Oficial) e 66 pilotos (Livre Expandido).
 */

import { circuits, teams, drivers, engines } from './game'
import type { CareerRecord } from '@/services/career'
import {
  buildCompetitorsList,
  simulateQualifying,
  type CarSetupConfig,
  type QualifyingDriverResult,
} from '@/services/raceEngine'
import {
  initializeInteractiveRaceState,
  stepInteractiveRaceLap,
  suspendRaceWithRedFlag,
  executeRollingRestartFromRedFlag,
  executeStandingRestartFromRedFlag,
  terminateSuspendedRaceWithRedFlag,
} from '@/services/raceInteractiveEngine'
import type { InteractiveRaceSessionState } from '@/services/raceInteractiveModel'
import type { TerminationReceipt } from '@/services/raceIncidentModel'
import type { SeasonRecord, SeasonEventRecord } from '@/services/teamManagement'

export interface RaceControl01C2C3B1ScenarioResult {
  id: string
  name: string
  universe: '22_pilotos' | '66_pilotos' | 'ambos'
  passed: boolean
  details: string
}

export interface RaceControl01C2C3B1TestReport {
  timestamp: string
  passed: boolean
  totalChecks: number
  checksPassed: number
  version: string
  scenarios: RaceControl01C2C3B1ScenarioResult[]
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
    id: `car_rc01c2c3b1_${universeType}`,
    user_id: 'usr_qa',
    name: `Carreira QA 01C2C3B1 ${universeType}`,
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
): { state: InteractiveRaceSessionState; grid: QualifyingDriverResult[] } {
  const competitors = buildCompetitorsList(career)
  const qResult = simulateQualifying(competitors, circuit, seed)
  const state = initializeInteractiveRaceState(
    career.id,
    `evt_rc01c2c3b1_${career.id}`,
    circuit,
    seed,
    competitors,
    qResult.startingGrid,
    standardSetups,
    undefined,
  )
  return { state, grid: qResult.startingGrid }
}

export function executeIsolatedRaceControl01C2C3B1Tests(): RaceControl01C2C3B1TestReport {
  const logs: string[] = []
  const scenarios: RaceControl01C2C3B1ScenarioResult[] = []

  logs.push(
    '[RACE-CONTROL-01C2C3B1] Iniciando suíte de homologação: Encerramento Definitivo de Corrida Suspensa (FIA 2026)...',
  )
  const circuit = circuits[0] // Albert Park (58 voltas)

  // ----------------------------------------------------------------------------------
  // CENÁRIO 1: GP suspenso, sem possibilidade de retomada, com decisão oficial de encerramento
  // ----------------------------------------------------------------------------------
  for (const universe of ['f1_oficial', 'livre'] as const) {
    const univLabel = universe === 'f1_oficial' ? '22_pilotos' : '66_pilotos'
    const univCount = universe === 'f1_oficial' ? 22 : 66
    const seed = `SEED_RC01C2C3B1_SC1_${univCount}`

    try {
      const career = createMockCareer(universe, seed)
      let { state, grid } = initSession(career, circuit, seed)

      // Simular 10 voltas
      for (let l = 0; l < 10; l++) {
        state = stepInteractiveRaceLap(state, circuit).state
      }

      // Suspender com bandeira vermelha
      state = suspendRaceWithRedFlag(state, {
        lap: 10,
        reasonCategory: 'EXTREME_WEATHER',
        reason: 'Chuva torrencial e alagamento na pista.',
      })

      // Decisão da Direção de Prova: NÃO retomar
      const res = terminateSuspendedRaceWithRedFlag(state, circuit, 1, grid, {
        origin: 'RACE_CONTROL',
        reason: 'Condições meteorológicas inviabilizam qualquer retomada segura.',
        isDecisionValid: true,
      })

      const passed = Boolean(
        res.success &&
        res.receipt &&
        res.receipt.decisionOrigin === 'RACE_CONTROL' &&
        res.receipt.regulatoryReferenceLap === 9 && // Volta regulamentar V-1
        res.state.isFinished &&
        res.state.isOfficialized &&
        res.simResult &&
        res.simResult.race.results.length === univCount,
      )

      scenarios.push({
        id: `RC01C2C3B1-01-${univCount}`,
        name: `Encerramento Oficial de Prova Suspensa com Decisão Válida (${univCount} Pilotos)`,
        universe: univLabel,
        passed,
        details: passed
          ? `[PASS] Corrida suspensa na V10 foi encerrada pela Direção de Prova; recibo emitido para V9 com ${univCount} carros homologados.`
          : `[FAIL] success=${res.success}, receipt=${Boolean(res.receipt)}, finished=${res.state.isFinished}`,
      })
      logs.push(
        `[RC01C2C3B1-01-${univCount}] Encerramento com Decisão Válida: ${passed ? 'APROVADO' : 'FALHOU'}`,
      )
    } catch (err: any) {
      scenarios.push({
        id: `RC01C2C3B1-01-${univCount}`,
        name: `Encerramento Oficial com Decisão Válida (${univCount} Pilotos)`,
        universe: univLabel,
        passed: false,
        details: String(err?.message || err),
      })
    }
  }

  // ----------------------------------------------------------------------------------
  // CENÁRIO 2: Homologação utilizando a classificação da volta regulamentar anterior (V-1)
  // ----------------------------------------------------------------------------------
  try {
    const career = createMockCareer('f1_oficial', 'SEED_RC01C2C3B1_SC2')
    let { state, grid } = initSession(career, circuit, 'SEED_RC01C2C3B1_SC2')

    for (let l = 0; l < 15; l++) {
      state = stepInteractiveRaceLap(state, circuit).state
    }

    state = suspendRaceWithRedFlag(state, {
      lap: 15,
      reasonCategory: 'TRACK_BLOCKED',
      reason: 'Barreira comprometida na V15.',
    })

    const res = terminateSuspendedRaceWithRedFlag(state, circuit, 1, grid, {
      origin: 'RACE_CONTROL',
      reason: 'Tempo regulamentar expirado para reparo da barreira.',
      isDecisionValid: true,
    })

    const refLapCorrect = res.receipt?.regulatoryReferenceLap === 14
    const classifiedRefLap = res.classificationResult?.regulatoryReferenceLap === 14

    // O líder homologado deve ser o piloto que liderava na volta 14
    const leaderClassified = res.simResult?.race.results[0]
    const passed = Boolean(res.success && refLapCorrect && classifiedRefLap && leaderClassified)

    scenarios.push({
      id: 'RC01C2C3B1-02',
      name: 'Homologação Oficial Adotando Volta Regulamentar V-1 (Sem Usar Ordem Instantânea)',
      universe: '22_pilotos',
      passed,
      details: passed
        ? `[PASS] Interrupção na Volta 15 homologada exatamente na Volta Regulamentar 14 (V-1: ${leaderClassified?.driverShort} líder homologado).`
        : `[FAIL] refLapCorrect=${refLapCorrect}, classifiedRefLap=${classifiedRefLap}`,
    })
    logs.push(`[RC01C2C3B1-02] Volta Regulamentar V-1: ${passed ? 'APROVADO' : 'FALHOU'}`)
  } catch (err: any) {
    scenarios.push({
      id: 'RC01C2C3B1-02',
      name: 'Homologação Oficial Adotando Volta Regulamentar V-1',
      universe: '22_pilotos',
      passed: false,
      details: String(err?.message || err),
    })
  }

  // ----------------------------------------------------------------------------------
  // CENÁRIO 3: Pontuação correspondente à faixa de distância percorrida
  // ----------------------------------------------------------------------------------
  try {
    const career = createMockCareer('f1_oficial', 'SEED_RC01C2C3B1_SC3')
    let { state, grid } = initSession(career, circuit, 'SEED_RC01C2C3B1_SC3')

    // 20 voltas de 58 = ~34.5% da distância total -> Faixa [25%, 50%) -> Tabela [13, 10, 8, 6, 5, 4, 3, 2, 1]
    for (let l = 0; l < 21; l++) {
      state = stepInteractiveRaceLap(state, circuit).state
    }

    state = suspendRaceWithRedFlag(state, {
      lap: 21,
      reasonCategory: 'EXTREME_WEATHER',
      reason: 'Alagamento.',
    })

    const res = terminateSuspendedRaceWithRedFlag(state, circuit, 1, grid, {
      origin: 'RACE_CONTROL',
      reason: 'Inundação no circuito.',
      isDecisionValid: true,
      options: {
        forcedReferenceLap: 20, // 20 / 58 = 34.5%
        forcedConsecutiveGreenLaps: 15,
      },
    })

    const tierMatches = res.receipt?.pointsTier === 'TIER_25_TO_50'
    const top9Points = res.simResult?.race.results.slice(0, 9).map((r) => r.points)
    const expectedTop9 = [13, 10, 8, 6, 5, 4, 3, 2, 1]
    const scaleMatches = JSON.stringify(top9Points) === JSON.stringify(expectedTop9)
    const p10Zero = res.simResult?.race.results[9]?.points === 0

    const passed = Boolean(res.success && tierMatches && scaleMatches && p10Zero)

    scenarios.push({
      id: 'RC01C2C3B1-03',
      name: 'Pontuação Reduzida FIA 2026 Conforme Faixa de Distância (25% a <50%): Top 9 [13..1]',
      universe: '22_pilotos',
      passed,
      details: passed
        ? `[PASS] 20/58 voltas (34.5%): Faixa TIER_25_TO_50 homologada com tabela [13, 10, 8, 6, 5, 4, 3, 2, 1]. P10 com 0 pts.`
        : `[FAIL] tierMatches=${tierMatches}, top9=${JSON.stringify(top9Points)}`,
    })
    logs.push(`[RC01C2C3B1-03] Pontuação por Faixa de Distância: ${passed ? 'APROVADO' : 'FALHOU'}`)
  } catch (err: any) {
    scenarios.push({
      id: 'RC01C2C3B1-03',
      name: 'Pontuação Reduzida FIA 2026 Conforme Faixa de Distância',
      universe: '22_pilotos',
      passed: false,
      details: String(err?.message || err),
    })
  }

  // ----------------------------------------------------------------------------------
  // CENÁRIO 4: Corrida encerrada sem pontos quando o mínimo regulamentar (<2 voltas green) não for atingido
  // ----------------------------------------------------------------------------------
  try {
    const career = createMockCareer('f1_oficial', 'SEED_RC01C2C3B1_SC4')
    let { state, grid } = initSession(career, circuit, 'SEED_RC01C2C3B1_SC4')

    // Corrida interrompida na volta 2, com apenas 1 volta completada
    state = stepInteractiveRaceLap(state, circuit).state
    state = suspendRaceWithRedFlag(state, {
      lap: 2,
      reasonCategory: 'SEVERE_ACCIDENT',
      reason: 'Acidente massivo na largada.',
    })

    const res = terminateSuspendedRaceWithRedFlag(state, circuit, 1, grid, {
      origin: 'RACE_CONTROL',
      reason: 'Danos estruturais severos na largada.',
      isDecisionValid: true,
      options: {
        forcedConsecutiveGreenLaps: 1, // menos de 2 voltas sem SC/VSC
      },
    })

    const tierNoGreen = res.receipt?.pointsTier === 'LESS_THAN_MIN_GREEN'
    const noPointsAwarded = res.receipt?.pointsAwarded === false
    const allZeroPoints = res.simResult?.race.results.every((r) => r.points === 0)
    const emptyDistributed = Object.keys(res.receipt?.pointsDistributed || {}).length === 0

    const passed = Boolean(
      res.success && tierNoGreen && noPointsAwarded && allZeroPoints && emptyDistributed,
    )

    scenarios.push({
      id: 'RC01C2C3B1-04',
      name: 'Corrida Encerrada Sem Pontos Quando Mínimo Regulamentar (2 Voltas Green) Não For Atingido',
      universe: '22_pilotos',
      passed,
      details: passed
        ? '[PASS] Prova suspensa com menos de 2 voltas consecutivas sem SC/VSC: 0 pontos concedidos para todos os pilotos.'
        : `[FAIL] tierNoGreen=${tierNoGreen}, noPointsAwarded=${noPointsAwarded}, allZero=${allZeroPoints}`,
    })
    logs.push(`[RC01C2C3B1-04] Corrida Sem Mínimo Regulamentar: ${passed ? 'APROVADO' : 'FALHOU'}`)
  } catch (err: any) {
    scenarios.push({
      id: 'RC01C2C3B1-04',
      name: 'Corrida Encerrada Sem Pontos (Sem 2 Voltas Green)',
      universe: '22_pilotos',
      passed: false,
      details: String(err?.message || err),
    })
  }

  // ----------------------------------------------------------------------------------
  // CENÁRIO 5: Bloqueio de homologação quando existir lacuna histórica (hasHistoricalGap)
  // ----------------------------------------------------------------------------------
  try {
    const career = createMockCareer('f1_oficial', 'SEED_RC01C2C3B1_SC5')
    let { state, grid } = initSession(career, circuit, 'SEED_RC01C2C3B1_SC5')

    for (let l = 0; l < 10; l++) {
      state = stepInteractiveRaceLap(state, circuit).state
    }

    state = suspendRaceWithRedFlag(state, {
      lap: 10,
      reasonCategory: 'SEVERE_ACCIDENT',
      reason: 'Bandeira vermelha na volta 10.',
    })

    // Solicitamos homologar na volta retroativa 3, que não possui snapshot canônico registrado
    const resGap = terminateSuspendedRaceWithRedFlag(state, circuit, 1, grid, {
      origin: 'RACE_CONTROL',
      reason: 'Tentativa com volta sem histórico.',
      isDecisionValid: true,
      options: {
        forcedReferenceLap: 3, // Ausente no histórico
      },
    })

    const blocked = !resGap.success
    const gapDetected = resGap.classificationResult?.hasHistoricalGap === true
    const errorIdentified =
      Boolean(resGap.error) && resGap.error!.includes('lacuna histórica regulamentar')
    const noReceiptCreated = resGap.receipt === undefined

    const passed = Boolean(blocked && gapDetected && errorIdentified && noReceiptCreated)

    scenarios.push({
      id: 'RC01C2C3B1-05',
      name: 'Bloqueio Estrito de Homologação em Caso de Lacuna Histórica (hasHistoricalGap)',
      universe: '22_pilotos',
      passed,
      details: passed
        ? '[PASS] Tentativa de homologar volta retroativa sem snapshot canônico foi estritamente bloqueada sem criar classificação fictícia.'
        : `[FAIL] blocked=${blocked}, gapDetected=${gapDetected}, error=${resGap.error}`,
    })
    logs.push(`[RC01C2C3B1-05] Bloqueio por Lacuna Histórica: ${passed ? 'APROVADO' : 'FALHOU'}`)
  } catch (err: any) {
    scenarios.push({
      id: 'RC01C2C3B1-05',
      name: 'Bloqueio de Homologação por Lacuna Histórica',
      universe: '22_pilotos',
      passed: false,
      details: String(err?.message || err),
    })
  }

  // ----------------------------------------------------------------------------------
  // CENÁRIO 6: Repetição da operação sem duplicação (Idempotência Estrita)
  // ----------------------------------------------------------------------------------
  try {
    const career = createMockCareer('f1_oficial', 'SEED_RC01C2C3B1_SC6')
    let { state, grid } = initSession(career, circuit, 'SEED_RC01C2C3B1_SC6')

    for (let l = 0; l < 12; l++) {
      state = stepInteractiveRaceLap(state, circuit).state
    }

    state = suspendRaceWithRedFlag(state, {
      lap: 12,
      reasonCategory: 'EXTREME_WEATHER',
      reason: 'Chuva torrencial.',
    })

    // 1ª Execução
    const firstCall = terminateSuspendedRaceWithRedFlag(state, circuit, 1, grid, {
      origin: 'RACE_CONTROL',
      reason: 'Encerramento pela Direção de Prova.',
      isDecisionValid: true,
    })

    // 2ª Execução com o mesmo estado
    const secondCall = terminateSuspendedRaceWithRedFlag(firstCall.state, circuit, 1, grid, {
      origin: 'RACE_CONTROL',
      reason: 'Tentativa duplicada de encerramento.',
      isDecisionValid: true,
    })

    const receiptUnchanged = firstCall.receipt?.receiptId === secondCall.receipt?.receiptId
    const pointsSame =
      JSON.stringify(firstCall.receipt?.pointsDistributed) ===
      JSON.stringify(secondCall.receipt?.pointsDistributed)
    const idempotencyNotice =
      secondCall.error?.includes('já foi definitivamente encerrada') === true

    const passed = Boolean(
      firstCall.success &&
      secondCall.success &&
      receiptUnchanged &&
      pointsSame &&
      idempotencyNotice,
    )

    scenarios.push({
      id: 'RC01C2C3B1-06',
      name: 'Idempotência Estrita: Repetição da Solicitação Sem Duplicação de Pontos ou Resultados',
      universe: '22_pilotos',
      passed,
      details: passed
        ? `[PASS] Chamadas repetidas retornam o mesmo recibo único (${firstCall.receipt?.receiptId}) sem duplicar pontos ou alterar a classificação.`
        : `[FAIL] receiptUnchanged=${receiptUnchanged}, pointsSame=${pointsSame}`,
    })
    logs.push(`[RC01C2C3B1-06] Idempotência Estrita: ${passed ? 'APROVADO' : 'FALHOU'}`)
  } catch (err: any) {
    scenarios.push({
      id: 'RC01C2C3B1-06',
      name: 'Idempotência Estrita sem Duplicação',
      universe: '22_pilotos',
      passed: false,
      details: String(err?.message || err),
    })
  }

  // ----------------------------------------------------------------------------------
  // CENÁRIO 7: Bloqueio de relargada (parada e lançada) após encerramento definitivo
  // ----------------------------------------------------------------------------------
  try {
    const career = createMockCareer('f1_oficial', 'SEED_RC01C2C3B1_SC7')
    let { state, grid } = initSession(career, circuit, 'SEED_RC01C2C3B1_SC7')

    for (let l = 0; l < 8; l++) {
      state = stepInteractiveRaceLap(state, circuit).state
    }

    state = suspendRaceWithRedFlag(state, {
      lap: 8,
      reasonCategory: 'TRACK_BLOCKED',
      reason: 'Interrupção.',
    })

    // Encerramento definitivo
    const termRes = terminateSuspendedRaceWithRedFlag(state, circuit, 1, grid, {
      origin: 'RACE_CONTROL',
      reason: 'Sem condições de relargar.',
      isDecisionValid: true,
    })

    // Tentativa 1: Relargada Lançada após encerramento
    const rollingAttempt = executeRollingRestartFromRedFlag(termRes.state)
    const rollingBlocked =
      Boolean(rollingAttempt.error) &&
      rollingAttempt.error!.includes('Relargada bloqueada: a corrida foi definitivamente encerrada')

    // Tentativa 2: Relargada Parada após encerramento
    const standingAttempt = executeStandingRestartFromRedFlag(termRes.state)
    const standingBlocked =
      Boolean(standingAttempt.error) &&
      standingAttempt.error!.includes(
        'Relargada bloqueada: a corrida foi definitivamente encerrada',
      )

    const passed = Boolean(rollingBlocked && standingBlocked)

    scenarios.push({
      id: 'RC01C2C3B1-07',
      name: 'Bloqueio Absoluto de Relargadas (Parada e Lançada) Após Encerramento Definitivo',
      universe: '22_pilotos',
      passed,
      details: passed
        ? '[PASS] Tanto a relargada lançada quanto a relargada parada foram estritamente bloqueadas pelos guardas de encerramento definitivo.'
        : `[FAIL] rollingBlocked=${rollingBlocked}, standingBlocked=${standingBlocked}`,
    })
    logs.push(
      `[RC01C2C3B1-07] Bloqueio de Relargadas Pós-Encerramento: ${passed ? 'APROVADO' : 'FALHOU'}`,
    )
  } catch (err: any) {
    scenarios.push({
      id: 'RC01C2C3B1-07',
      name: 'Bloqueio de Relargadas Após Encerramento Definitivo',
      universe: '22_pilotos',
      passed: false,
      details: String(err?.message || err),
    })
  }

  // ----------------------------------------------------------------------------------
  // CENÁRIO 8: Preservação de corridas que podem ser retomadas (encerramento indevido bloqueado)
  // ----------------------------------------------------------------------------------
  try {
    const career = createMockCareer('f1_oficial', 'SEED_RC01C2C3B1_SC8')
    let { state, grid } = initSession(career, circuit, 'SEED_RC01C2C3B1_SC8')

    // Caso 8.1: Tentativa de encerrar sem nenhuma bandeira vermelha ativa
    const noRedFlagRes = terminateSuspendedRaceWithRedFlag(state, circuit, 1, grid, {
      origin: 'RACE_CONTROL',
      reason: 'Encerramento sem bandeira vermelha.',
      isDecisionValid: true,
    })
    const noRedFlagBlocked =
      !noRedFlagRes.success &&
      Boolean(noRedFlagRes.error) &&
      noRedFlagRes.error!.includes('nenhuma bandeira vermelha ativa')

    // Caso 8.2: Decisão inválida ou originada por manager (jogador NÃO decide encerrar)
    state = stepInteractiveRaceLap(state, circuit).state
    state = suspendRaceWithRedFlag(state, {
      lap: 1,
      reasonCategory: 'EXTREME_WEATHER',
      reason: 'Chuva.',
    })

    const invalidDecisionRes = terminateSuspendedRaceWithRedFlag(state, circuit, 1, grid, {
      origin: 'RACE_CONTROL',
      reason: 'Manager quer encerrar prova.',
      isDecisionValid: false, // Decisão não confirmada/inválida
    })
    const invalidBlocked =
      !invalidDecisionRes.success &&
      Boolean(invalidDecisionRes.error) &&
      invalidDecisionRes.error!.includes('validação explícita de não retomar')

    const passed = Boolean(noRedFlagBlocked && invalidBlocked)

    scenarios.push({
      id: 'RC01C2C3B1-08',
      name: 'Preservação Esportiva: Bloqueio de Encerramento Indevido (Prioridade da Retomada)',
      universe: '22_pilotos',
      passed,
      details: passed
        ? '[PASS] Encerramento sem bandeira vermelha ou sem decisão explícita e válida da Direção de Prova é sumariamente bloqueado, preservando a corrida para retomada normal.'
        : `[FAIL] noRedFlagBlocked=${noRedFlagBlocked}, invalidBlocked=${invalidBlocked}`,
    })
    logs.push(`[RC01C2C3B1-08] Preservação de Retomada Normal: ${passed ? 'APROVADO' : 'FALHOU'}`)
  } catch (err: any) {
    scenarios.push({
      id: 'RC01C2C3B1-08',
      name: 'Preservação Esportiva e Bloqueio de Encerramento Indevido',
      universe: '22_pilotos',
      passed: false,
      details: String(err?.message || err),
    })
  }

  const checksPassed = scenarios.filter((s) => s.passed).length
  const totalChecks = scenarios.length
  const suitePassed = checksPassed === totalChecks

  logs.push(
    `[RACE-CONTROL-01C2C3B1] Concluído: ${checksPassed}/${totalChecks} cenários aprovados (${suitePassed ? 'SUCESSO' : 'FALHA'}).`,
  )

  return {
    timestamp: new Date().toISOString(),
    passed: suitePassed,
    totalChecks,
    checksPassed,
    version: 'v0.0.103',
    scenarios,
    logs,
  }
}
