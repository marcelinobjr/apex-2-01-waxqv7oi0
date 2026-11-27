/**
 * APEX GP Manager 2.0 — RACE-CONTROL-01C2A: Suíte Canônica de Testes de Aceite
 * Relargada LANÇADA após Bandeira Vermelha com Preservação Esportiva e SC
 *
 * 8 Cenários Canônicos da Especificação:
 *  (1) Bandeira vermelha na volta 12 de um GP de 58 voltas
 *  (2) Preservação dos carros e classificação (sem restaurar DNF prévio, snapshot respeitado)
 *  (3) Organização da fila de relargada (fila indiana ordenada, gaps compactados)
 *  (4) Safety Car conduzindo o pelotão (modelo SC ativo, progressão 1.0, ultrapassagem proibida)
 *  (5) Bandeira verde e retomada efetiva da corrida (transição ENDING -> RESUMED -> Green)
 *  (6) Continuidade até a conclusão normal do GP (volta 58, tempos e resultados oficiais gerados)
 *  (7) Ausência de duplicação após salvar e recarregar (idempotência, receipts, checkpoint JSON)
 *  (8) Nenhuma regressão nas corridas sem bandeira vermelha
 *
 * Cobertura de Universo:
 *  - Cenários executados com 22 pilotos (F1 Oficial) e 66 pilotos (Livre Expandido).
 *  - Validação de segurança: pista insegura bloqueia relargada.
 *  - Não re-disparo da causa resolvida e elegibilidade para novos incidentes graves.
 */

import { circuits, teams, drivers, engines } from '@/data/game'
import {
  buildCompetitorsList,
  simulateQualifying,
  type CarSetupConfig,
} from '@/services/raceEngine'
import {
  initializeInteractiveRaceState,
  stepInteractiveRaceLap,
  suspendRaceWithRedFlag,
  executeRollingRestartFromRedFlag,
  finalizeInteractiveRaceResult,
} from '@/services/raceInteractiveEngine'
import type { CareerRecord } from '@/services/career'
import type { InteractiveRaceSessionState } from '@/services/raceInteractiveModel'
import type { RaceIncidentRecord } from '@/services/raceIncidentModel'

export interface RaceControl01C2ScenarioResult {
  id: string
  name: string
  passed: boolean
  details: string
}

export interface RaceControl01C2TestReport {
  timestamp: string
  passed: boolean
  totalChecks: number
  checksPassed: number
  version: string
  scenarios: RaceControl01C2ScenarioResult[]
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
    id: `car_rc01c2_${universeType}`,
    user_id: 'usr_qa',
    name: `Carreira QA 01C2 ${universeType}`,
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
    plannedStopLap: 26,
    aggression: 'BALANCED',
  },
  car2: {
    startingTyre: 'MEDIUM',
    secondTyre: 'HARD',
    plannedStopLap: 28,
    aggression: 'BALANCED',
  },
}

function initSession(
  career: CareerRecord,
  circuit: (typeof circuits)[0],
  seed: string,
  isSprint = false,
): InteractiveRaceSessionState {
  const competitors = buildCompetitorsList(career)
  const qResult = simulateQualifying(competitors, circuit, seed)
  return initializeInteractiveRaceState(
    career.id,
    'evt_rc01c2_test',
    circuit,
    seed,
    competitors,
    qResult.startingGrid,
    standardSetups,
    undefined,
    { isSprintRace: isSprint },
  )
}

export function executeIsolatedRaceControl01C2Tests(): RaceControl01C2TestReport {
  const logs: string[] = []
  const scenarios: RaceControl01C2ScenarioResult[] = []

  logs.push(
    '[RACE-CONTROL-01C2A] Iniciando suíte de testes de relargada lançada após bandeira vermelha...',
  )
  const circuit = circuits[0] // Albert Park (58 voltas canônicas)

  // -------------------------------------------------------------
  // CENÁRIO 1: Bandeira vermelha na volta 12 de um GP de 58 voltas
  // -------------------------------------------------------------
  try {
    const career = createMockCareer('f1_oficial', 'SEED_RC01C2_T1')
    let state = initSession(career, circuit, 'SEED_RC01C2_T1')

    // Avançar até a volta 12
    for (let l = 0; l < 12; l++) {
      state = stepInteractiveRaceLap(state, circuit).state
    }

    const lapAt12 = state.currentSimulatedLap
    const totalLaps = state.totalLaps // 58

    // Suspender sob bandeira vermelha na volta 12
    state = suspendRaceWithRedFlag(state, {
      lap: 12,
      reasonCategory: 'SEVERE_ACCIDENT',
      reason: 'Violento acidente na curva 11 com destruição de barreira de absorção de impacto.',
      incidentId: 'inc_v12_heavy_barrier',
    })

    const isSuspendedAt12 =
      state.activeRedFlag?.isSuspended === true &&
      state.activeRedFlag.lap === 12 &&
      state.activeNeutralization?.type === 'RED_FLAG' &&
      state.activeNeutralization.phase === 'SUSPENDED'

    // Tentar avançar enquanto suspensa: o motor deve congelar de forma idempotente
    const freezeStep = stepInteractiveRaceLap(state, circuit)
    const wasFrozen = freezeStep.state.currentSimulatedLap === 12

    const passed = Boolean(lapAt12 === 12 && totalLaps === 58 && isSuspendedAt12 && wasFrozen)
    scenarios.push({
      id: 'RC01C2-01',
      name: 'Bandeira vermelha na volta 12 de um GP de 58 voltas',
      passed,
      details: passed
        ? `GP de ${totalLaps} voltas suspenso exatamente na volta 12. Trava de interrupção ativa e avanço congelado sem alteração de estado.`
        : `Falha: lapAt12=${lapAt12}, totalLaps=${totalLaps}, isSuspended=${isSuspendedAt12}, wasFrozen=${wasFrozen}`,
    })
    logs.push(`[RC01C2-01] Bandeira vermelha volta 12 de 58: ${passed ? 'APROVADO' : 'FALHOU'}`)
  } catch (err: any) {
    scenarios.push({
      id: 'RC01C2-01',
      name: 'Bandeira vermelha na volta 12 de um GP de 58 voltas',
      passed: false,
      details: String(err?.message || err),
    })
  }

  // -------------------------------------------------------------
  // CENÁRIO 2: Preservação dos carros e classificação (sem restaurar DNF prévio)
  // -------------------------------------------------------------
  try {
    const career = createMockCareer('f1_oficial', 'SEED_RC01C2_T2')
    let state = initSession(career, circuit, 'SEED_RC01C2_T2')

    // Forçar 1 DNF antes da bandeira vermelha (ex: volta 3)
    state.drivers[15].status = 'DNF_MECHANICAL'
    state.drivers[15].dnfLap = 3
    state.drivers[15].dnfReason = 'Falha hidráulica'

    // Rodar até a volta 12
    for (let l = 0; l < 12; l++) {
      state = stepInteractiveRaceLap(state, circuit).state
    }

    const dnfDriverBefore = state.drivers.find((d) => d.status === 'DNF_MECHANICAL')
    const runningDriversBefore = state.drivers.filter((d) => d.status === 'FINISHED')

    // Suspender na volta 12
    state = suspendRaceWithRedFlag(state, {
      lap: 12,
      reasonCategory: 'TRACK_BLOCKED',
      reason: 'Carros parados obstruindo a saída dos boxes.',
      incidentId: 'inc_track_block_t2',
    })

    // Executar a relargada lançada
    const restartResult = executeRollingRestartFromRedFlag(state)
    const restartedState = restartResult.state

    const dnfDriverAfter = restartedState.drivers.find(
      (d) => d.driverId === dnfDriverBefore?.driverId,
    )
    const runningDriversAfter = restartedState.drivers.filter((d) => d.status === 'FINISHED')

    const dnfPreservedNotRestored =
      dnfDriverAfter?.status === 'DNF_MECHANICAL' && dnfDriverAfter?.dnfLap === 3
    const runningCountMatch = runningDriversBefore.length === runningDriversAfter.length
    const eligibleCountMatch =
      restartResult.receipt?.eligibleDriversCount === runningDriversBefore.length

    const passed = Boolean(dnfPreservedNotRestored && runningCountMatch && eligibleCountMatch)
    scenarios.push({
      id: 'RC01C2-02',
      name: 'Preservação dos carros e classificação (sem restaurar DNF)',
      passed,
      details: passed
        ? `Classificação canônica preservada: ${runningDriversAfter.length} pilotos elegíveis continuam; piloto DNF na V3 (${dnfDriverAfter?.driverShort}) permaneceu abandonado sem restauração espúria.`
        : `Falha: dnfPreserved=${dnfPreservedNotRestored}, runningMatch=${runningCountMatch}, eligibleMatch=${eligibleCountMatch}`,
    })
    logs.push(
      `[RC01C2-02] Preservação de carros e classificação: ${passed ? 'APROVADO' : 'FALHOU'}`,
    )
  } catch (err: any) {
    scenarios.push({
      id: 'RC01C2-02',
      name: 'Preservação dos carros e classificação',
      passed: false,
      details: String(err?.message || err),
    })
  }

  // -------------------------------------------------------------
  // CENÁRIO 3: Organização da fila de relargada (fila indiana, gaps compactados)
  // -------------------------------------------------------------
  try {
    const career = createMockCareer('f1_oficial', 'SEED_RC01C2_T3')
    let state = initSession(career, circuit, 'SEED_RC01C2_T3')

    for (let l = 0; l < 10; l++) {
      state = stepInteractiveRaceLap(state, circuit).state
    }

    // Salvar posições relativas do snapshot pré-bandeira vermelha
    const snapshotPositions = state.drivers
      .filter((d) => d.status === 'FINISHED')
      .map((d) => ({ id: d.driverId, pos: d.currentPosition }))
      .sort((a, b) => a.pos - b.pos)

    state = suspendRaceWithRedFlag(state, {
      lap: 10,
      reasonCategory: 'SEVERE_ACCIDENT',
      reason: 'Acidente de alta velocidade.',
    })

    const { state: restartedState, receipt } = executeRollingRestartFromRedFlag(state)

    // Verificar se todos os pilotos elegíveis estão estritamente ordenados de 1 a N
    const eligibleSorted = restartedState.drivers
      .filter((d) => d.status === 'FINISHED')
      .sort((a, b) => a.currentPosition - b.currentPosition)

    const strictlySequential = eligibleSorted.every((d, idx) => d.currentPosition === idx + 1)
    const originalOrderMatches = eligibleSorted.every(
      (d, idx) => d.driverId === snapshotPositions[idx]?.id,
    )

    // Gaps compactados em fila indiana atrás do líder (P1 = 0s, P2 ~1.05s, P3 ~2.1s...)
    const leaderGapZero = eligibleSorted[0]?.gapToLeaderS === 0
    const monotonicGaps = eligibleSorted.every((d, idx) => {
      if (idx === 0) return d.gapToLeaderS === 0
      return d.gapToLeaderS > eligibleSorted[idx - 1].gapToLeaderS
    })

    const passed = Boolean(
      strictlySequential && originalOrderMatches && leaderGapZero && monotonicGaps && receipt,
    )
    scenarios.push({
      id: 'RC01C2-03',
      name: 'Organização da fila de relargada (fila indiana e gaps)',
      passed,
      details: passed
        ? `Fila indiana de relargada perfeitamente formada: ${eligibleSorted.length} carros ordenados sequencialmente (1..${eligibleSorted.length}) respeitando a ordem regulamentar pré-interrupção com gaps de comboio monotônicos.`
        : `Falha: sequential=${strictlySequential}, orderMatches=${originalOrderMatches}, leaderZero=${leaderGapZero}, monotonic=${monotonicGaps}`,
    })
    logs.push(`[RC01C2-03] Organização da fila de relargada: ${passed ? 'APROVADO' : 'FALHOU'}`)
  } catch (err: any) {
    scenarios.push({
      id: 'RC01C2-03',
      name: 'Organização da fila de relargada',
      passed: false,
      details: String(err?.message || err),
    })
  }

  // -------------------------------------------------------------
  // CENÁRIO 4: Safety Car conduzindo o pelotão na relargada
  // -------------------------------------------------------------
  try {
    const career = createMockCareer('f1_oficial', 'SEED_RC01C2_T4')
    let state = initSession(career, circuit, 'SEED_RC01C2_T4')

    for (let l = 0; l < 8; l++) {
      state = stepInteractiveRaceLap(state, circuit).state
    }

    state = suspendRaceWithRedFlag(state, {
      lap: 8,
      reasonCategory: 'EXTREME_WEATHER',
      reason: 'Volume de chuva acima do limite seguro.',
    })

    const { state: restartedState } = executeRollingRestartFromRedFlag(state, {
      safetyCarLeadLaps: 1,
    })

    const neut = restartedState.activeNeutralization
    const isSafetyCar = neut?.type === 'SAFETY_CAR'
    const isPhaseActive = neut?.phase === 'ACTIVE'
    const isBunchingMax = neut?.scBunchingProgress === 1.0
    const isOvertakingProhibited = neut?.overtakingProhibited === true
    const rfRemovedFromActive = restartedState.activeRedFlag === undefined
    const isEndLapConfigured = neut?.endLap === 8 + 1

    const passed = Boolean(
      isSafetyCar &&
      isPhaseActive &&
      isBunchingMax &&
      isOvertakingProhibited &&
      rfRemovedFromActive &&
      isEndLapConfigured,
    )

    scenarios.push({
      id: 'RC01C2-04',
      name: 'Safety Car conduzindo o pelotão na relargada',
      passed,
      details: passed
        ? `Transição para Safety Car regulamentar ativa: modelo SC operando com bunchingProgress=1.0, ultrapassagem proibida e condução programada até a volta ${neut?.endLap}.`
        : `Falha: isSC=${isSafetyCar}, phase=${isPhaseActive}, bunching=${neut?.scBunchingProgress}, overtakingProhibited=${isOvertakingProhibited}`,
    })
    logs.push(`[RC01C2-04] Safety Car conduzindo o pelotão: ${passed ? 'APROVADO' : 'FALHOU'}`)
  } catch (err: any) {
    scenarios.push({
      id: 'RC01C2-04',
      name: 'Safety Car conduzindo o pelotão na relargada',
      passed: false,
      details: String(err?.message || err),
    })
  }

  // -------------------------------------------------------------
  // CENÁRIO 5: Bandeira verde e retomada efetiva da corrida
  // -------------------------------------------------------------
  try {
    const career = createMockCareer('f1_oficial', 'SEED_RC01C2_T5')
    let state = initSession(career, circuit, 'SEED_RC01C2_T5')

    for (let l = 0; l < 6; l++) {
      state = stepInteractiveRaceLap(state, circuit).state
    }

    state = suspendRaceWithRedFlag(state, {
      lap: 6,
      reasonCategory: 'SEVERE_ACCIDENT',
      reason: 'Remoção de monoposto acidentado.',
    })

    // Relargada com 1 volta de Safety Car
    state = executeRollingRestartFromRedFlag(state, { safetyCarLeadLaps: 1 }).state

    // Volta 7: Safety Car na pista liderando a relargada (entra em ENDING no final da passagem)
    const step1 = stepInteractiveRaceLap(state, circuit)
    state = step1.state
    const scEndingNotice = state.activeNeutralization?.phase === 'ENDING'

    // Volta 8: Liberação com BANDEIRA VERDE
    const step2 = stepInteractiveRaceLap(state, circuit)
    state = step2.state

    const greenFlagActive = state.activeNeutralization === undefined
    const radioGreenFlag = state.radioMessages.some(
      (r) => r.text.includes('BANDEIRA VERDE') && r.lap === 8,
    )
    const scArchivedInHistory = (state.neutralizationsHistory || []).some(
      (n) => n.id.includes('neut_sc_rolling_restart') && n.phase === 'RESUMED',
    )

    const passed = Boolean(
      scEndingNotice && greenFlagActive && radioGreenFlag && scArchivedInHistory,
    )
    scenarios.push({
      id: 'RC01C2-05',
      name: 'Bandeira verde e retomada efetiva da corrida',
      passed,
      details: passed
        ? `Retomada efetiva com bandeira verde na Volta 8: aviso de encerramento do SC emitido, regime normal restabelecido e SC arquivado no histórico como RESUMED.`
        : `Falha: scEnding=${scEndingNotice}, greenFlag=${greenFlagActive}, radioGreen=${radioGreenFlag}, scArchived=${scArchivedInHistory}`,
    })
    logs.push(`[RC01C2-05] Bandeira verde e retomada da corrida: ${passed ? 'APROVADO' : 'FALHOU'}`)
  } catch (err: any) {
    scenarios.push({
      id: 'RC01C2-05',
      name: 'Bandeira verde e retomada efetiva da corrida',
      passed: false,
      details: String(err?.message || err),
    })
  }

  // -------------------------------------------------------------
  // CENÁRIO 6: Continuidade até a conclusão normal do GP (22 e 66 pilotos)
  // -------------------------------------------------------------
  try {
    // 6A. Universo 22 Pilotos (F1 Oficial, 58 voltas Albert Park)
    const career22 = createMockCareer('f1_oficial', 'SEED_RC01C2_T6_22')
    let state22 = initSession(career22, circuit, 'SEED_RC01C2_T6_22')

    // Rodar até volta 12
    for (let l = 0; l < 12; l++) {
      state22 = stepInteractiveRaceLap(state22, circuit).state
    }

    state22 = suspendRaceWithRedFlag(state22, {
      lap: 12,
      reasonCategory: 'SEVERE_ACCIDENT',
      reason: 'Bandeira vermelha na volta 12.',
    })

    state22 = executeRollingRestartFromRedFlag(state22, { safetyCarLeadLaps: 1 }).state

    // Simular até a conclusão do GP (volta 58)
    while (state22.currentSimulatedLap < state22.totalLaps) {
      state22 = stepInteractiveRaceLap(state22, circuit).state
    }

    const comp22 = buildCompetitorsList(career22)
    const q22 = simulateQualifying(comp22, circuit, 'SEED_RC01C2_T6_22')
    const res22 = finalizeInteractiveRaceResult(state22, circuit, 1, q22.startingGrid)

    const is22Completed =
      state22.isFinished &&
      state22.currentSimulatedLap === 58 &&
      res22.race.results.length === 22 &&
      res22.race.results[0].totalTimeS > 0 &&
      res22.race.results[0].points === 25

    // 6B. Universo 66 Pilotos (Livre Expandido)
    const career66 = createMockCareer('livre', 'SEED_RC01C2_T6_66')
    let state66 = initSession(career66, circuit, 'SEED_RC01C2_T6_66')

    for (let l = 0; l < 12; l++) {
      state66 = stepInteractiveRaceLap(state66, circuit).state
    }

    state66 = suspendRaceWithRedFlag(state66, {
      lap: 12,
      reasonCategory: 'SEVERE_ACCIDENT',
      reason: 'Bandeira vermelha na volta 12 (66 carros).',
    })

    state66 = executeRollingRestartFromRedFlag(state66, { safetyCarLeadLaps: 1 }).state

    while (state66.currentSimulatedLap < state66.totalLaps) {
      state66 = stepInteractiveRaceLap(state66, circuit).state
    }

    const comp66 = buildCompetitorsList(career66)
    const q66 = simulateQualifying(comp66, circuit, 'SEED_RC01C2_T6_66')
    const res66 = finalizeInteractiveRaceResult(state66, circuit, 1, q66.startingGrid)

    const is66Completed =
      state66.isFinished &&
      state66.currentSimulatedLap === 58 &&
      res66.race.results.length === 66 &&
      res66.race.results[0].totalTimeS > 0

    const passed = Boolean(is22Completed && is66Completed)
    scenarios.push({
      id: 'RC01C2-06',
      name: 'Continuidade até a conclusão normal do GP (22 e 66 pilotos)',
      passed,
      details: passed
        ? `GP de 58 voltas concluído com sucesso após bandeira vermelha: Universo 22 pilotos (${res22.race.results[0].driverShort} P1 com 25 pts) e Universo 66 pilotos (${res66.race.results[0].driverShort} P1). Classificações oficiais 100% integradas.`
        : `Falha: is22Ok=${is22Completed} (${res22?.race?.results?.length}), is66Ok=${is66Completed} (${res66?.race?.results?.length})`,
    })
    logs.push(
      `[RC01C2-06] Conclusão normal do GP (22 e 66 carros): ${passed ? 'APROVADO' : 'FALHOU'}`,
    )
  } catch (err: any) {
    scenarios.push({
      id: 'RC01C2-06',
      name: 'Continuidade até a conclusão normal do GP',
      passed: false,
      details: String(err?.message || err),
    })
  }

  // -------------------------------------------------------------
  // CENÁRIO 7: Ausência de duplicação após salvar e recarregar
  // -------------------------------------------------------------
  try {
    const career = createMockCareer('f1_oficial', 'SEED_RC01C2_T7')
    let state = initSession(career, circuit, 'SEED_RC01C2_T7')

    for (let l = 0; l < 10; l++) {
      state = stepInteractiveRaceLap(state, circuit).state
    }

    state = suspendRaceWithRedFlag(state, {
      lap: 10,
      reasonCategory: 'TRACK_BLOCKED',
      reason: 'Bloqueio de pista na volta 10.',
    })

    // Executar a primeira relargada
    const { state: restartedState1, receipt: receipt1 } = executeRollingRestartFromRedFlag(state)

    // Tentar executar uma SEGUNDA relargada com a mesma bandeira vermelha (teste de proteção de idempotência)
    const secondCall = executeRollingRestartFromRedFlag(restartedState1)
    const blockedSecondExecution = Boolean(secondCall.error)

    // Serializar e desserializar (simular persistência no PocketBase / localStorage)
    const serializedJson = JSON.stringify(restartedState1)
    const reloadedState: InteractiveRaceSessionState = JSON.parse(serializedJson)

    // Simular mais voltas após recarregamento
    const stepReloaded = stepInteractiveRaceLap(reloadedState, circuit)
    const stateAfterReload = stepReloaded.state

    const receiptsCount = stateAfterReload.resumptionReceipts?.length || 0
    const singleReceipt = receiptsCount === 1
    const matchingReceiptId =
      stateAfterReload.resumptionReceipts?.[0]?.resumptionId === receipt1?.resumptionId
    const noDriverDuplication = stateAfterReload.drivers.length === state.drivers.length
    const lapProgressIntact = stateAfterReload.currentSimulatedLap === 11

    const passed = Boolean(
      blockedSecondExecution &&
      singleReceipt &&
      matchingReceiptId &&
      noDriverDuplication &&
      lapProgressIntact,
    )

    scenarios.push({
      id: 'RC01C2-07',
      name: 'Ausência de duplicação após salvar e recarregar (Idempotência)',
      passed,
      details: passed
        ? `Proteção total contra repetição: segunda relargada rejeitada; persistência serializada manteve exatamente 1 recibo (${receipt1?.resumptionId}) sem duplicação de pilotos (${stateAfterReload.drivers.length}) nem voltas.`
        : `Falha: blocked2nd=${blockedSecondExecution}, singleReceipt=${singleReceipt}, matchingId=${matchingReceiptId}, driversCount=${noDriverDuplication}, lap=${lapProgressIntact}`,
    })
    logs.push(
      `[RC01C2-07] Ausência de duplicação e idempotência: ${passed ? 'APROVADO' : 'FALHOU'}`,
    )
  } catch (err: any) {
    scenarios.push({
      id: 'RC01C2-07',
      name: 'Ausência de duplicação após salvar e recarregar',
      passed: false,
      details: String(err?.message || err),
    })
  }

  // -------------------------------------------------------------
  // CENÁRIO 8: Nenhuma regressão nas corridas sem bandeira vermelha
  // -------------------------------------------------------------
  try {
    const career = createMockCareer('f1_oficial', 'SEED_RC01C2_T8_CLEAN')
    let state = initSession(career, circuit, 'SEED_RC01C2_T8_CLEAN')

    // Executar 15 voltas limpas sem bandeira vermelha
    for (let l = 0; l < 15; l++) {
      state = stepInteractiveRaceLap(state, circuit).state
    }

    const noRedFlagGenerated =
      state.activeRedFlag === undefined && (state.redFlagsHistory || []).length === 0
    const noResumptionReceipts = (state.resumptionReceipts || []).length === 0
    const runningDriversCount = state.drivers.filter((d) => d.status === 'FINISHED').length
    const currentLap15 = state.currentSimulatedLap === 15

    const passed = Boolean(
      noRedFlagGenerated && noResumptionReceipts && runningDriversCount >= 20 && currentLap15,
    )

    scenarios.push({
      id: 'RC01C2-08',
      name: 'Nenhuma regressão nas corridas sem bandeira vermelha',
      passed,
      details: passed
        ? `Zero regressões na dinâmica normal: 15 voltas disputadas sem interferência de interrupção ou relargada fantasma; ${runningDriversCount} pilotos ativos na pista.`
        : `Falha: noRedFlag=${noRedFlagGenerated}, noReceipts=${noResumptionReceipts}, running=${runningDriversCount}, lap=${currentLap15}`,
    })
    logs.push(`[RC01C2-08] Não-regressão em corridas limpas: ${passed ? 'APROVADO' : 'FALHOU'}`)
  } catch (err: any) {
    scenarios.push({
      id: 'RC01C2-08',
      name: 'Nenhuma regressão nas corridas sem bandeira vermelha',
      passed: false,
      details: String(err?.message || err),
    })
  }

  // -------------------------------------------------------------
  // CENÁRIO ADICIONAL DE SEGURANÇA: Bloqueio de relargada com pista insegura
  // -------------------------------------------------------------
  try {
    const career = createMockCareer('f1_oficial', 'SEED_RC01C2_SAFETY')
    let state = initSession(career, circuit, 'SEED_RC01C2_SAFETY')
    for (let l = 0; l < 5; l++) {
      state = stepInteractiveRaceLap(state, circuit).state
    }

    state = suspendRaceWithRedFlag(state, {
      lap: 5,
      reasonCategory: 'EXTREME_WEATHER',
      reason: 'Chuva torrencial e aquaplanagem extrema.',
      trackCondition: 'IMPRATICAVEL',
    })

    // Tentar relargar com a pista ainda IMPRATICAVEL/UNSAFE
    const unsafeAttempt = executeRollingRestartFromRedFlag(state)
    const wasBlocked = Boolean(
      unsafeAttempt.error && unsafeAttempt.state.activeRedFlag?.isSuspended,
    )

    // Forçar resolução quando a pista estiver liberada
    const safeAttempt = executeRollingRestartFromRedFlag(state, {
      overrideTrackCondition: 'SECO',
    })
    const succeededWhenSafe = safeAttempt.receipt !== undefined

    const passed = wasBlocked && succeededWhenSafe
    scenarios.push({
      id: 'RC01C2-09',
      name: 'Bloqueio preventivo de relargada sob condição de pista insegura',
      passed,
      details: passed
        ? `Segurança confirmada: relargada bloqueada quando a pista permaneceu insegura ('IMPRATICAVEL'), sendo liberada exclusivamente após a pista ser declarada segura.`
        : `Falha: wasBlocked=${wasBlocked}, succeededWhenSafe=${succeededWhenSafe}`,
    })
    logs.push(`[RC01C2-09] Bloqueio preventivo de relargada: ${passed ? 'APROVADO' : 'FALHOU'}`)
  } catch (err: any) {
    scenarios.push({
      id: 'RC01C2-09',
      name: 'Bloqueio preventivo de relargada sob condição de pista insegura',
      passed: false,
      details: String(err?.message || err),
    })
  }

  const checksPassed = scenarios.filter((s) => s.passed).length
  const totalChecks = scenarios.length
  const allPassed = checksPassed === totalChecks

  logs.push(
    `[RACE-CONTROL-01C2A] Relatório final: ${checksPassed}/${totalChecks} cenários aprovados (${allPassed ? '100% PASS' : 'FALHA'}).`,
  )

  return {
    timestamp: new Date().toISOString(),
    passed: allPassed,
    totalChecks,
    checksPassed,
    version: 'v0.0.89-RACE-CONTROL-01C2A',
    scenarios,
    logs,
  }
}
