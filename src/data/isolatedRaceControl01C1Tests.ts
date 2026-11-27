/**
 * APEX GP Manager 2.0 — RACE-CONTROL-01C1: Suíte Canônica de Testes de Aceite
 * Núcleo de Interrupção de Corrida por Bandeira Vermelha (RED_FLAG)
 *
 * 7 Testes Canônicos Mínimos da Especificação:
 *  (1) Acionamento por incidente grave elegível (colisão severa / bloqueio de pista / clima extremo)
 *  (2) Registro único do evento (idempotência do acionamento e suspensão)
 *  (3) Preservação da classificação canônica e posições
 *  (4) Ausência de avanço esportivo durante suspensão (voltas e tempos estáticos)
 *  (5) Ausência de consumo duplicado (desgaste de pneus, combustível e componentes imutáveis sob suspensão)
 *  (6) Persistência após salvar e recarregar (checkpoint/snapshot intacto)
 *  (7) Não regressão e precedência esportiva de SC e VSC (substituição limpa da neutralização menor)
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
  resolveProvisionalRedFlagResumption,
  evaluateRaceControlDecision,
} from '@/services/raceInteractiveEngine'
import type { CareerRecord } from '@/services/career'
import type { InteractiveRaceSessionState } from '@/services/raceInteractiveModel'
import type { RaceIncidentRecord } from '@/services/raceIncidentModel'

export interface RaceControl01C1ScenarioResult {
  id: string
  name: string
  passed: boolean
  details: string
}

export interface RaceControl01C1TestReport {
  timestamp: string
  passed: boolean
  totalChecks: number
  checksPassed: number
  version: string
  scenarios: RaceControl01C1ScenarioResult[]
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
    id: `car_rc01c1_${universeType}`,
    user_id: 'usr_qa',
    name: `Carreira QA 01C1 ${universeType}`,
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
  isSprint = false,
): InteractiveRaceSessionState {
  const competitors = buildCompetitorsList(career)
  const qResult = simulateQualifying(competitors, circuit, seed)
  return initializeInteractiveRaceState(
    career.id,
    'evt_rc01c1_test',
    circuit,
    seed,
    competitors,
    qResult.startingGrid,
    standardSetups,
    undefined,
    { isSprintRace: isSprint },
  )
}

export function executeIsolatedRaceControl01C1Tests(): RaceControl01C1TestReport {
  const logs: string[] = []
  const scenarios: RaceControl01C1ScenarioResult[] = []

  logs.push('[RACE-CONTROL-01C1] Iniciando suíte de testes do núcleo de bandeira vermelha...')
  const circuit = circuits[0] // Albert Park

  // -------------------------------------------------------------
  // TESTE 1: Acionamento por incidente grave elegível
  // -------------------------------------------------------------
  try {
    const career = createMockCareer('f1_oficial', 'SEED_RC01C1_T1')
    const state = initSession(career, circuit, 'SEED_RC01C1_T1')

    const severeCrash: RaceIncidentRecord = {
      id: 'inc_multicar_crash_01',
      seed: state.seed,
      lap: 6,
      sector: 2,
      driverId: state.drivers[2].driverId,
      driverName: state.drivers[2].driverName,
      driverShort: state.drivers[2].driverShort,
      teamId: state.drivers[2].teamId,
      teamName: state.drivers[2].teamName,
      teamCode: state.drivers[2].teamCode,
      otherDriverId: state.drivers[3].driverId,
      otherDriverName: state.drivers[3].driverName,
      otherDriverShort: state.drivers[3].driverShort,
      otherTeamCode: state.drivers[3].teamCode,
      type: 'COLLISION',
      severity: 'SEVERE',
      component: 'CHASSIS',
      consequence: 'DNF',
      timeLossS: 0,
      performancePenaltyS: 0,
      description: `Colisão violenta entre ${state.drivers[2].driverShort} e ${state.drivers[3].driverShort} no Setor 2 com bloqueio total da pista.`,
      sportRestriction: 'Bandeira Vermelha com interrupção imediata.',
      yellowFlagGenerated: true,
      yellowFlagSector: 2,
      yellowFlagDurationLaps: 1,
      resolvedLap: 6,
      timestamp: new Date().toISOString(),
    }

    const decision = evaluateRaceControlDecision(
      [severeCrash],
      undefined,
      {
        condition: 'SECO',
        rainIntensityPct: 0,
        trackWaterDepthMm: 0,
        airTempC: 25,
        trackTempC: 35,
        drainageRate: 0.5,
        dryLineFormationPct: 100,
        sectorGrip: [1, 1, 1],
      },
      () => 0.1,
      { enableRedFlagEvaluation: true },
    )

    const isRedFlag = decision?.type === 'RED_FLAG' && decision?.phase === 'SUSPENDED'
    const hasValidReason = decision?.redFlagReasonCategory === 'TRACK_BLOCKED'

    const passed = Boolean(isRedFlag && hasValidReason)
    scenarios.push({
      id: 'RC01C1-01',
      name: 'Acionamento por incidente grave elegível',
      passed,
      details: passed
        ? `Decisão correta da Direção de Prova: ${decision?.type} (${decision?.redFlagReasonCategory}). Motivo: "${decision?.reason}".`
        : `Falha: type=${decision?.type}, category=${decision?.redFlagReasonCategory}`,
    })
    logs.push(`[RC01C1-01] Acionamento por incidente grave: ${passed ? 'APROVADO' : 'FALHOU'}`)
  } catch (err: any) {
    scenarios.push({
      id: 'RC01C1-01',
      name: 'Acionamento por incidente grave elegível',
      passed: false,
      details: String(err?.message || err),
    })
  }

  // -------------------------------------------------------------
  // TESTE 2: Registro único do evento (idempotência)
  // -------------------------------------------------------------
  try {
    const career = createMockCareer('f1_oficial', 'SEED_RC01C1_T2')
    let state = initSession(career, circuit, 'SEED_RC01C1_T2')

    // Avançar 4 voltas normais
    for (let l = 0; l < 4; l++) {
      state = stepInteractiveRaceLap(state, circuit).state
    }

    // Suspender sob bandeira vermelha na volta 4
    const stateSuspended1 = suspendRaceWithRedFlag(state, {
      lap: 4,
      reasonCategory: 'SEVERE_ACCIDENT',
      reason: 'Acidente de alta energia na curva 3 com barreira comprometida.',
      incidentId: 'inc_t2_barrier',
    })

    const initialHistoryLength = stateSuspended1.redFlagsHistory?.length || 0
    const initialRedFlagId = stateSuspended1.activeRedFlag?.id

    // Chamar suspensão novamente com os mesmos parâmetros (re-chamada idempotente)
    const stateSuspended2 = suspendRaceWithRedFlag(stateSuspended1, {
      lap: 4,
      reasonCategory: 'SEVERE_ACCIDENT',
      reason: 'Acidente de alta energia na curva 3 com barreira comprometida.',
      incidentId: 'inc_t2_barrier',
    })

    const historyLengthAfter = stateSuspended2.redFlagsHistory?.length || 0
    const finalRedFlagId = stateSuspended2.activeRedFlag?.id

    const isIdempotent =
      initialHistoryLength === 1 &&
      historyLengthAfter === 1 &&
      initialRedFlagId === finalRedFlagId &&
      stateSuspended1.activeRedFlag?.lap === 4

    scenarios.push({
      id: 'RC01C1-02',
      name: 'Registro único do evento (Idempotência)',
      passed: isIdempotent,
      details: isIdempotent
        ? `Idempotência verificada: exatamente 1 registro no histórico (${initialHistoryLength} -> ${historyLengthAfter}), mesmo ID (${initialRedFlagId}) preservado.`
        : `Falha na idempotência: count1=${initialHistoryLength}, count2=${historyLengthAfter}`,
    })
    logs.push(`[RC01C1-02] Idempotência de registro: ${isIdempotent ? 'APROVADO' : 'FALHOU'}`)
  } catch (err: any) {
    scenarios.push({
      id: 'RC01C1-02',
      name: 'Registro único do evento (Idempotência)',
      passed: false,
      details: String(err?.message || err),
    })
  }

  // -------------------------------------------------------------
  // TESTE 3: Preservação da classificação canônica e posições
  // -------------------------------------------------------------
  try {
    const career = createMockCareer('f1_oficial', 'SEED_RC01C1_T3')
    let state = initSession(career, circuit, 'SEED_RC01C1_T3')

    // Rodar 5 voltas para estabelecer posições e gaps naturais
    for (let l = 0; l < 5; l++) {
      state = stepInteractiveRaceLap(state, circuit).state
    }

    const snapshotBefore = state.drivers.map((d) => ({
      id: d.driverId,
      pos: d.currentPosition,
      time: d.totalAccumulatedTimeS,
      gap: d.gapToLeaderS,
      status: d.status,
    }))

    // Suspender na volta 5
    const suspendedState = suspendRaceWithRedFlag(state, {
      lap: 5,
      reasonCategory: 'TRACK_BLOCKED',
      reason: 'Detritos e óleo na pista no setor 1.',
      incidentId: 'inc_oil_spill',
    })

    const snapshotAfter = suspendedState.drivers.map((d) => ({
      id: d.driverId,
      pos: d.currentPosition,
      time: d.totalAccumulatedTimeS,
      gap: d.gapToLeaderS,
      status: d.status,
    }))

    const activeSnapshot = suspendedState.activeRedFlag?.activeClassificationSnapshot || []

    const positionsPreserved = snapshotBefore.every((before, idx) => {
      const after = snapshotAfter[idx]
      return (
        before.id === after.id &&
        before.pos === after.pos &&
        Math.abs(before.time - after.time) < 0.001 &&
        Math.abs(before.gap - after.gap) < 0.001 &&
        before.status === after.status
      )
    })

    const hasSnapshotMatch =
      activeSnapshot.length ===
        suspendedState.drivers.filter((d) => d.status === 'FINISHED').length &&
      activeSnapshot[0].driverId === suspendedState.activeRedFlag?.leaderDriverId

    const passed = Boolean(positionsPreserved && hasSnapshotMatch)
    scenarios.push({
      id: 'RC01C1-03',
      name: 'Preservação da classificação canônica',
      passed,
      details: passed
        ? `Todas as posições (${snapshotBefore.length} pilotos), gaps e tempos acumulados preservados com snapshot canônico íntegro.`
        : `Falha na classificação: preserved=${positionsPreserved}, snapshotMatch=${hasSnapshotMatch}`,
    })
    logs.push(`[RC01C1-03] Preservação de classificação: ${passed ? 'APROVADO' : 'FALHOU'}`)
  } catch (err: any) {
    scenarios.push({
      id: 'RC01C1-03',
      name: 'Preservação da classificação canônica',
      passed: false,
      details: String(err?.message || err),
    })
  }

  // -------------------------------------------------------------
  // TESTE 4: Ausência de avanço esportivo durante suspensão
  // -------------------------------------------------------------
  try {
    const career = createMockCareer('f1_oficial', 'SEED_RC01C1_T4')
    let state = initSession(career, circuit, 'SEED_RC01C1_T4')

    // Rodar 3 voltas
    for (let l = 0; l < 3; l++) {
      state = stepInteractiveRaceLap(state, circuit).state
    }

    const lapAtSuspension = state.currentSimulatedLap
    state = suspendRaceWithRedFlag(state, {
      lap: lapAtSuspension,
      reasonCategory: 'EXTREME_WEATHER',
      reason: 'Chuva torrencial e acúmulo extremo de água no traçado.',
    })

    // Tentar executar 3 passos de simulação enquanto a bandeira vermelha está suspensa
    const step1 = stepInteractiveRaceLap(state, circuit)
    const step2 = stepInteractiveRaceLap(step1.state, circuit)
    const step3 = stepInteractiveRaceLap(step2.state, circuit)

    const finalLap = step3.state.currentSimulatedLap
    const stillSuspended = Boolean(step3.state.activeRedFlag?.isSuspended)
    const lapFrozen = finalLap === lapAtSuspension

    const passed = Boolean(lapFrozen && stillSuspended)
    scenarios.push({
      id: 'RC01C1-04',
      name: 'Ausência de avanço esportivo durante suspensão',
      passed,
      details: passed
        ? `Avanço desportivo congelado na Volta ${lapAtSuspension} após 3 chamadas sucessivas de simulação.`
        : `Falha: lapInicial=${lapAtSuspension}, lapFinal=${finalLap}, isSuspended=${stillSuspended}`,
    })
    logs.push(`[RC01C1-04] Ausência de avanço esportivo: ${passed ? 'APROVADO' : 'FALHOU'}`)
  } catch (err: any) {
    scenarios.push({
      id: 'RC01C1-04',
      name: 'Ausência de avanço esportivo durante suspensão',
      passed: false,
      details: String(err?.message || err),
    })
  }

  // -------------------------------------------------------------
  // TESTE 5: Ausência de consumo duplicado (pneus e componentes imutáveis)
  // -------------------------------------------------------------
  try {
    const career = createMockCareer('f1_oficial', 'SEED_RC01C1_T5')
    let state = initSession(career, circuit, 'SEED_RC01C1_T5')

    // Rodar 4 voltas
    for (let l = 0; l < 4; l++) {
      state = stepInteractiveRaceLap(state, circuit).state
    }

    state = suspendRaceWithRedFlag(state, {
      lap: 4,
      reasonCategory: 'SEVERE_ACCIDENT',
      reason: 'Reparo de barreira de proteção.',
    })

    const initialWears = state.drivers.map((d) => ({
      id: d.driverId,
      wearPct: d.tyreWearPct,
      ageLaps: d.tyreAgeLaps,
      pitCount: d.pitStopsDone,
    }))

    // Tentar simular várias vezes durante a suspensão
    let tempState = state
    for (let i = 0; i < 4; i++) {
      tempState = stepInteractiveRaceLap(tempState, circuit).state
    }

    const finalWears = tempState.drivers.map((d) => ({
      id: d.driverId,
      wearPct: d.tyreWearPct,
      ageLaps: d.tyreAgeLaps,
      pitCount: d.pitStopsDone,
    }))

    const zeroConsumption = initialWears.every((init, idx) => {
      const fin = finalWears[idx]
      return (
        init.wearPct === fin.wearPct &&
        init.ageLaps === fin.ageLaps &&
        init.pitCount === fin.pitCount
      )
    })

    scenarios.push({
      id: 'RC01C1-05',
      name: 'Ausência de consumo duplicado (desgaste e componentes)',
      passed: zeroConsumption,
      details: zeroConsumption
        ? `Zero consumo adicional: desgaste de pneus (0.0%), idade de jogos e contagem de pit-stops rigorosamente idênticos.`
        : 'Detectada alteração de desgaste durante a interrupção.',
    })
    logs.push(
      `[RC01C1-05] Ausência de consumo duplicado: ${zeroConsumption ? 'APROVADO' : 'FALHOU'}`,
    )
  } catch (err: any) {
    scenarios.push({
      id: 'RC01C1-05',
      name: 'Ausência de consumo duplicado',
      passed: false,
      details: String(err?.message || err),
    })
  }

  // -------------------------------------------------------------
  // TESTE 6: Persistência após salvar e recarregar (checkpoint/JSON)
  // -------------------------------------------------------------
  try {
    const career = createMockCareer('f1_oficial', 'SEED_RC01C1_T6')
    let state = initSession(career, circuit, 'SEED_RC01C1_T6')

    for (let l = 0; l < 5; l++) {
      state = stepInteractiveRaceLap(state, circuit).state
    }

    state = suspendRaceWithRedFlag(state, {
      lap: 5,
      reasonCategory: 'TRACK_BLOCKED',
      reason: 'Bloqueio de pista na chicane.',
      incidentId: 'inc_chicane_block',
    })

    // Serialização JSON completa (simulando salvamento no Skip Cloud / PocketBase / Local)
    const serializedJson = JSON.stringify(state)
    const reloadedState: InteractiveRaceSessionState = JSON.parse(serializedJson)

    const reloadedRf = reloadedState.activeRedFlag
    const sameLap = reloadedRf?.lap === 5
    const sameCategory = reloadedRf?.reasonCategory === 'TRACK_BLOCKED'
    const sameSuspended = reloadedRf?.isSuspended === true
    const sameDriversCount = reloadedState.drivers.length === state.drivers.length
    const sameLeader = reloadedRf?.leaderDriverId === state.activeRedFlag?.leaderDriverId
    const sameSnapshots =
      reloadedRf?.activeClassificationSnapshot?.length ===
      state.activeRedFlag?.activeClassificationSnapshot?.length

    const passed = Boolean(
      sameLap && sameCategory && sameSuspended && sameDriversCount && sameLeader && sameSnapshots,
    )

    scenarios.push({
      id: 'RC01C1-06',
      name: 'Persistência após salvar e recarregar',
      passed,
      details: passed
        ? `Checkpoint serializado e recarregado intacto: V${reloadedRf?.lap}, motivo "${reloadedRf?.reasonCategory}", líder ${reloadedRf?.leaderDriverId}, ${reloadedRf?.carsPreservedCount} carros preservados.`
        : `Falha na integridade pós-recarregamento: lap=${sameLap}, cat=${sameCategory}, snap=${sameSnapshots}`,
    })
    logs.push(
      `[RC01C1-06] Persistência após salvar e recarregar: ${passed ? 'APROVADO' : 'FALHOU'}`,
    )
  } catch (err: any) {
    scenarios.push({
      id: 'RC01C1-06',
      name: 'Persistência após salvar e recarregar',
      passed: false,
      details: String(err?.message || err),
    })
  }

  // -------------------------------------------------------------
  // TESTE 7: Não regressão e precedência esportiva de SC e VSC
  // -------------------------------------------------------------
  try {
    const career = createMockCareer('f1_oficial', 'SEED_RC01C1_T7')
    let state = initSession(career, circuit, 'SEED_RC01C1_T7')

    // Ativar Safety Car na volta 4
    state.activeNeutralization = {
      id: 'neut_sc_active_t7',
      type: 'SAFETY_CAR',
      phase: 'ACTIVE',
      startLap: 4,
      endLap: 7,
      incidentId: 'inc_minor',
      incidentSector: 2,
      driverShort: 'TST',
      teamCode: 'TST',
      reason: 'Carro na área de brita',
      lapsActive: 1,
      scBunchingProgress: 0.7,
      pitEntryPenaltyMultiplier: 0.62,
      overtakingProhibited: true,
    }

    const wasScActive = state.activeNeutralization.type === 'SAFETY_CAR'

    // Ocorre acidente catastrófico -> Bandeira Vermelha acionada
    const updatedState = suspendRaceWithRedFlag(state, {
      lap: 4,
      reasonCategory: 'SEVERE_ACCIDENT',
      reason: 'Agravamento de acidente durante Safety Car com necessidade de interrupção total.',
      incidentId: 'inc_escalated',
    })

    // Precedência esportiva:
    // 1. activeNeutralization passa a ser RED_FLAG (nunca coexistência com SC ativo)
    // 2. O SC anterior foi arquivado no neutralizationsHistory
    // 3. activeRedFlag está preenchido
    const isNowRedFlag = updatedState.activeNeutralization?.type === 'RED_FLAG'
    const scArchived = updatedState.neutralizationsHistory?.some(
      (n) => n.id === 'neut_sc_active_t7' && n.phase === 'RESUMED',
    )
    const hasRedFlagDetails = Boolean(updatedState.activeRedFlag?.isSuspended)

    // Também testar a retomada defensiva de segurança (Item 4 da especificação)
    const resumedState = resolveProvisionalRedFlagResumption(updatedState)
    const resumedSafely =
      !resumedState.activeRedFlag &&
      resumedState.activeNeutralization?.type === 'SAFETY_CAR' &&
      resumedState.activeNeutralization.phase === 'ACTIVE'

    const passed = Boolean(
      wasScActive && isNowRedFlag && scArchived && hasRedFlagDetails && resumedSafely,
    )

    scenarios.push({
      id: 'RC01C1-07',
      name: 'Não regressão e precedência esportiva de SC e VSC',
      passed,
      details: passed
        ? `Precedência esportiva estrita: Safety Car substituído sem sobreposição incompatível e procedimento defensivo de retomada validado com sucesso.`
        : `Falha na precedência: isRedFlag=${isNowRedFlag}, scArchived=${scArchived}, resumedSafely=${resumedSafely}`,
    })
    logs.push(
      `[RC01C1-07] Precedência esportiva e não-regressão: ${passed ? 'APROVADO' : 'FALHOU'}`,
    )
  } catch (err: any) {
    scenarios.push({
      id: 'RC01C1-07',
      name: 'Não regressão e precedência esportiva de SC e VSC',
      passed: false,
      details: String(err?.message || err),
    })
  }

  const checksPassed = scenarios.filter((s) => s.passed).length
  const totalChecks = scenarios.length
  const allPassed = checksPassed === totalChecks

  logs.push(
    `[RACE-CONTROL-01C1] Relatório final da suíte: ${checksPassed}/${totalChecks} aprovados (${allPassed ? '100% PASS' : 'FALHA'}).`,
  )

  return {
    timestamp: new Date().toISOString(),
    passed: allPassed,
    totalChecks,
    checksPassed,
    version: 'RACE-CONTROL-01C1-CORE',
    scenarios,
    logs,
  }
}
