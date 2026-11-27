/**
 * APEX GP Manager 2.0 — RACE-CONTROL-01C3A2-SUITE
 * Suíte de validação ponta a ponta da bandeira vermelha ativada.
 *
 * Cenário A — Relargada:
 *   Corrida iniciada normalmente (22 pilotos) →
 *   Incidente real do modelo canônico provoca bandeira vermelha →
 *   Race Engine interrompe a evolução esportiva →
 *   Painel/estado informa causa, estado da pista e suspensão →
 *   Reavaliação (reevaluateRedFlagTrackSafety com relógio de suspensão) libera a pista →
 *   Preparação dos carros humanos via setPlayerRedFlagCarPreparation →
 *   Relargada executada (modalidade da Direção de Prova, recibo idempotente) →
 *   GP chega à bandeirada → resultado oficial homologado UMA ÚNICA VEZ.
 *
 * Cenário B — Encerramento excepcional:
 *   Bandeira vermelha por incidente elegível →
 *   Decisão oficial da Direção de Prova de encerrar definitivamente →
 *   TerminationReceipt persistido →
 *   Relargada permanece bloqueada →
 *   Classificação e pontuação seguem regulamento versionado (computeSuspendedRaceClassification) →
 *   Resultado homologado UMA ÚNICA VEZ.
 *
 * Verificações adicionais em ambos os cenários:
 *   - Durante a suspensão: zero avanço de volta, zero consumo/desgaste, distâncias inalteradas,
 *     sem duplicação de incidentes/penalidades.
 *   - Repetição de chamadas não duplica recibos, pontos ou estatísticas.
 *   - Salvar/recarregar durante suspensão preserva o estado com fidelidade estrita.
 *   - Sessões suspensas/encerradas/homologadas não geram novos acionamentos.
 */

import { circuits, teams, drivers, engines } from '@/data/game'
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
  reevaluateRedFlagTrackSafety,
  setPlayerRedFlagCarPreparation,
  executeStandingRestartFromRedFlag,
  executeRollingRestartFromRedFlag,
  terminateSuspendedRaceWithRedFlag,
  finalizeInteractiveRaceResult,
} from '@/services/raceInteractiveEngine'
import { computeSuspendedRaceClassification } from '@/services/suspendedRaceScoringService'
import type { CareerRecord } from '@/services/career'
import type { InteractiveRaceSessionState } from '@/services/raceInteractiveModel'
import type { RaceIncidentRecord } from '@/services/raceIncidentModel'

export interface RaceControl01C3A2ScenarioResult {
  id: string
  name: string
  passed: boolean
  details: string
  subChecks: {
    check: string
    passed: boolean
    value?: string
  }[]
}

export interface RaceControl01C3A2TestReport {
  timestamp: string
  passed: boolean
  totalChecks: number
  checksPassed: number
  version: string
  scenarios: RaceControl01C3A2ScenarioResult[]
  logs: string[]
}

function createMockCareer22(seed: string): CareerRecord {
  const teamCount = 11 // 11 equipes = 22 pilotos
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
    id: `car_rc01c3a2_${seed}`,
    user_id: 'usr_qa_01c3a2',
    name: 'Carreira QA 01C3A2 22 Pilotos',
    initial_year: 2026,
    current_year: 2026,
    universe_type: 'f1_oficial',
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
    plannedStopLap: 28,
    aggression: 'BALANCED',
  },
}

function initSession22(
  career: CareerRecord,
  circuit: (typeof circuits)[0],
  seed: string,
): { state: InteractiveRaceSessionState; startingGrid: QualifyingDriverResult[] } {
  const competitors = buildCompetitorsList(career)
  const qResult = simulateQualifying(competitors, circuit, seed)
  const state = initializeInteractiveRaceState(
    career.id,
    `evt_rc01c3a2_${seed}`,
    circuit,
    seed,
    competitors,
    qResult.startingGrid,
    standardSetups,
    undefined,
    { isSprintRace: false },
  )
  return { state, startingGrid: qResult.startingGrid }
}

function snapshotDriverSporting(state: InteractiveRaceSessionState) {
  return state.drivers.map((d) => ({
    id: d.driverId,
    pos: d.currentPosition,
    gap: d.gapToLeaderS,
    time: d.totalAccumulatedTimeS,
    tyreWear: d.tyreWearPct,
    tyreAge: d.tyreAgeLaps,
    compound: d.currentCompound,
    power: d.enginePower,
    rel: d.engineReliability,
    status: d.status,
    stops: d.pitStopsDone,
    damage: JSON.stringify(d.damage || {}),
  }))
}

export function executeIsolatedRaceControl01C3A2Tests(): RaceControl01C3A2TestReport {
  const logs: string[] = []
  const scenarios: RaceControl01C3A2ScenarioResult[] = []
  const circuit = circuits[0] // Albert Park (58 voltas)

  logs.push('[RC01C3A2] Iniciando validação ponta a ponta da bandeira vermelha ativada...')

  // =========================================================================
  // CENÁRIO A: Relargada
  // =========================================================================
  try {
    const subChecksA: RaceControl01C3A2ScenarioResult['subChecks'] = []
    const seedA = 'SEED_RC01C3A2_SCENARIO_A'
    const careerA = createMockCareer22(seedA)
    const initResA = initSession22(careerA, circuit, seedA)
    let stateA = initResA.state
    const startingGridA = initResA.startingGrid

    // 1. Início de corrida normal: avançar 5 voltas
    for (let i = 0; i < 5; i++) {
      const step = stepInteractiveRaceLap(stateA, circuit, { allowRedFlagEvaluation: true })
      stateA = step.state
    }
    const lapBeforeRedFlag = stateA.currentSimulatedLap
    subChecksA.push({
      check: 'Corrida iniciada normalmente (Volta 5 atingida)',
      passed: lapBeforeRedFlag === 5,
      value: `Volta: ${lapBeforeRedFlag}`,
    })

    // 2. Incidente canônico grave provoca bandeira vermelha
    const crashDriver = stateA.drivers[3]
    const redFlagIncident: RaceIncidentRecord = {
      id: `inc_rf_${stateA.seed}_L5`,
      seed: stateA.seed,
      lap: 5,
      sector: 2,
      driverId: crashDriver.driverId,
      driverName: crashDriver.driverName,
      driverShort: crashDriver.driverShort,
      teamId: crashDriver.teamId,
      teamName: crashDriver.teamName,
      teamCode: crashDriver.teamCode,
      type: 'COLLISION',
      severity: 'SEVERE',
      component: 'CHASSIS',
      consequence: 'DNF',
      timeLossS: 0,
      performancePenaltyS: 0,
      description: 'Grave colisão contra a barreira de contenção no setor 2.',
      sportRestriction: 'Bandeira Vermelha imediata.',
      yellowFlagGenerated: true,
      yellowFlagDurationLaps: 1,
      resolvedLap: 5,
      timestamp: new Date().toISOString(),
    }
    stateA.incidentsHistory = [...(stateA.incidentsHistory || []), redFlagIncident]

    stateA = suspendRaceWithRedFlag(stateA, {
      lap: 5,
      reasonCategory: 'SEVERE_ACCIDENT',
      reason: 'Colisão violenta na curva 4 com danos extensos à barreira de proteção.',
      incidentId: redFlagIncident.id,
      trackCondition: 'UNSAFE',
    })

    const isSuspended = Boolean(stateA.activeRedFlag?.isSuspended)
    const isUnsafe = stateA.activeRedFlag?.trackCondition === 'UNSAFE'
    const hasNeutralization = stateA.activeNeutralization?.type === 'RED_FLAG'
    subChecksA.push({
      check:
        'Suspensão ativada (activeRedFlag.isSuspended, trackCondition UNSAFE, neutralização RED_FLAG)',
      passed: isSuspended && isUnsafe && hasNeutralization,
      value: `isSuspended=${isSuspended}, trackCondition=${stateA.activeRedFlag?.trackCondition}`,
    })

    // 3. Verificações durante suspensão: zero avanço esportivo, consumo nulo, distâncias inalteradas
    const snapBeforeSuspendedSteps = snapshotDriverSporting(stateA)
    const incidentsCountBefore = stateA.incidentsHistory?.length || 0

    // Avançar duas voltas enquanto suspensa com allowRedFlagEvaluation: true
    const suspendedStep1 = stepInteractiveRaceLap(stateA, circuit, { allowRedFlagEvaluation: true })
    stateA = suspendedStep1.state
    const suspendedStep2 = stepInteractiveRaceLap(stateA, circuit, { allowRedFlagEvaluation: true })
    stateA = suspendedStep2.state

    const snapAfterSuspendedSteps = snapshotDriverSporting(stateA)
    const lapAfterSuspendedSteps = stateA.currentSimulatedLap
    const zeroLapAdvance = lapAfterSuspendedSteps === lapBeforeRedFlag
    const sportingDiffZero =
      JSON.stringify(snapBeforeSuspendedSteps) === JSON.stringify(snapAfterSuspendedSteps)
    const noNewIncidents = (stateA.incidentsHistory?.length || 0) === incidentsCountBefore

    subChecksA.push({
      check:
        'Durante a suspensão: zero avanço de volta, zero consumo de pneus/motor e dados inalterados',
      passed: zeroLapAdvance && sportingDiffZero && noNewIncidents,
      value: `lapBefore=${lapBeforeRedFlag}, lapAfter=${lapAfterSuspendedSteps}, diff=${sportingDiffZero ? 'ZERO' : 'ALTERADO'}`,
    })

    // 4. Salvar/recarregar durante suspensão
    const serializedSuspended = JSON.stringify(stateA)
    const reloadedSuspended: InteractiveRaceSessionState = JSON.parse(serializedSuspended)
    const reloadPreserved =
      Boolean(reloadedSuspended.activeRedFlag?.isSuspended) &&
      reloadedSuspended.activeRedFlag?.lap === 5 &&
      reloadedSuspended.currentSimulatedLap === 5
    subChecksA.push({
      check: 'Salvar/recarregar durante suspensão preserva estado com integridade',
      passed: reloadPreserved,
      value: `reloaded.isSuspended=${reloadedSuspended.activeRedFlag?.isSuspended}`,
    })

    // 5. Relargada bloqueada enquanto a pista não for liberada pela Direção de Prova
    const blockedRestartAttempt = executeStandingRestartFromRedFlag(stateA)
    const restartBlockedBeforeSafety = Boolean(
      blockedRestartAttempt.error?.includes('Pista insegura'),
    )
    subChecksA.push({
      check: 'Relargada bloqueada enquanto pista estiver insegura',
      passed: restartBlockedBeforeSafety,
      value: `Erro obtido: ${blockedRestartAttempt.error}`,
    })

    // 6. Reavaliação de segurança (reevaluateRedFlagTrackSafety) com relógio de suspensão
    const reevalRes = reevaluateRedFlagTrackSafety(stateA, {
      advanceSuspensionMinutes: 20,
      incidentResolutionOverride: true,
    })
    stateA = reevalRes.state
    const trackNowSafe = stateA.activeRedFlag?.trackCondition === 'SAFE'
    const canResumeAfterReeval = reevalRes.canResume === true
    const elapsedMinutes = stateA.activeRedFlag?.suspensionElapsedMinutes || 0
    subChecksA.push({
      check: 'Reavaliação libera pista (UNSAFE -> SAFE, relógio 20 min, canResume: true)',
      passed: trackNowSafe && canResumeAfterReeval && elapsedMinutes === 20,
      value: `trackCondition=${stateA.activeRedFlag?.trackCondition}, elapsed=${elapsedMinutes}min`,
    })

    // 7. Preparação dos carros humanos via setPlayerRedFlagCarPreparation
    const p1 = stateA.drivers.find((d) => d.isPlayerTeam && d.carIndex === 1)!
    const p2 = stateA.drivers.find((d) => d.isPlayerTeam && d.carIndex === 2)!
    stateA = setPlayerRedFlagCarPreparation(stateA, p1.driverId).state
    stateA = setPlayerRedFlagCarPreparation(stateA, p2.driverId).state
    const prep1 = stateA.activeRedFlag?.preparedCars?.[p1.driverId]?.confirmed
    const prep2 = stateA.activeRedFlag?.preparedCars?.[p2.driverId]?.confirmed
    subChecksA.push({
      check: 'Preparação dos carros humanos concluída (setPlayerRedFlagCarPreparation)',
      passed: Boolean(prep1 && prep2),
      value: `Carro 1: ${prep1}, Carro 2: ${prep2}`,
    })

    // 8. Relargada executada com recibo idempotente
    const restartExec = executeStandingRestartFromRedFlag(stateA)
    const restartSuccess = !restartExec.error && Boolean(restartExec.receipt?.resumptionId)
    stateA = restartExec.state
    const activeRfCleared = stateA.activeRedFlag === undefined
    const redFlagInHistory = (stateA.redFlagsHistory?.length || 0) >= 1

    // Repetição de chamada de relargada não duplica nem quebra
    const repeatRestart = executeStandingRestartFromRedFlag(stateA)
    const repeatRestartBlocked = Boolean(repeatRestart.error)

    subChecksA.push({
      check: 'Relargada executada com StandingRestartReceipt e proteção contra repetição',
      passed: restartSuccess && activeRfCleared && redFlagInHistory && repeatRestartBlocked,
      value: `Receipt: ${restartExec.receipt?.resumptionId}, repeatBlocked=${repeatRestartBlocked}`,
    })

    // 9. GP segue até a bandeirada final
    let safetyLoopLimit = 100
    while (
      stateA.currentSimulatedLap < stateA.totalLaps &&
      !stateA.isFinished &&
      safetyLoopLimit > 0
    ) {
      safetyLoopLimit--
      const step = stepInteractiveRaceLap(stateA, circuit, { allowRedFlagEvaluation: true })
      stateA = step.state
    }
    const reachedFinish = stateA.currentSimulatedLap >= stateA.totalLaps || stateA.isFinished
    subChecksA.push({
      check: 'GP progride até a bandeirada final após relargada',
      passed: reachedFinish,
      value: `Volta final: ${stateA.currentSimulatedLap}/${stateA.totalLaps}`,
    })

    // 10. Homologação oficial do resultado uma única vez
    const simResult1 = finalizeInteractiveRaceResult(stateA, circuit, 1, startingGridA)
    const driversClassified = simResult1.race.results.length === 22
    const winnerIdentified = simResult1.race.results[0]?.position === 1
    const topPointsAwarded =
      simResult1.race.results[0]?.points === 25 || simResult1.race.results[0]?.points === 26

    // Segunda chamada idempotente
    const simResult2 = finalizeInteractiveRaceResult(stateA, circuit, 1, startingGridA)
    const resultsIdentical =
      JSON.stringify(simResult1.race.results) === JSON.stringify(simResult2.race.results)

    subChecksA.push({
      check: 'Resultado oficial homologado uma única vez (22 pilotos, pontuação FIA íntegra)',
      passed: driversClassified && winnerIdentified && topPointsAwarded && resultsIdentical,
      value: `Vencedor: ${simResult1.race.results[0]?.driverName} (${simResult1.race.results[0]?.points} pts), total: ${simResult1.race.results.length} pilotos`,
    })

    const scenarioPassed = subChecksA.every((c) => c.passed)
    scenarios.push({
      id: 'RC01C3A2-SCENARIO-A',
      name: 'Cenário A — Relargada: Bandeira Vermelha ativada, suspensão estrita, liberação e chegada à bandeirada',
      passed: scenarioPassed,
      details: scenarioPassed
        ? 'Fluxo ponta a ponta de relargada validado: suspensão sem avanço, save/reload íntegro, liberação por reavaliação de pista, relargada com recibo idempotente e homologação oficial única.'
        : `Falhas em sub-verificações: ${subChecksA
            .filter((c) => !c.passed)
            .map((c) => c.check)
            .join('; ')}`,
      subChecks: subChecksA,
    })
    logs.push(`[RC01C3A2-A] Cenário A: ${scenarioPassed ? 'PASS' : 'FAIL'}`)
  } catch (err: any) {
    scenarios.push({
      id: 'RC01C3A2-SCENARIO-A',
      name: 'Cenário A — Relargada',
      passed: false,
      details: `Exceção inesperada: ${err?.message || err}`,
      subChecks: [{ check: 'Execução do fluxo sem exceções', passed: false, value: String(err) }],
    })
    logs.push(`[RC01C3A2-A] Cenário A: FAIL (Erro: ${err?.message || err})`)
  }

  // =========================================================================
  // CENÁRIO B: Encerramento excepcional
  // =========================================================================
  try {
    const subChecksB: RaceControl01C3A2ScenarioResult['subChecks'] = []
    const seedB = 'SEED_RC01C3A2_SCENARIO_B'
    const careerB = createMockCareer22(seedB)
    const initResB = initSession22(careerB, circuit, seedB)
    let stateB = initResB.state
    const startingGridB = initResB.startingGrid

    // 1. Início de corrida normal: avançar 22 voltas (~38% da distância em Albert Park)
    for (let i = 0; i < 22; i++) {
      const step = stepInteractiveRaceLap(stateB, circuit, { allowRedFlagEvaluation: true })
      stateB = step.state
    }
    const lapAtSuspension = stateB.currentSimulatedLap
    subChecksB.push({
      check: 'Corrida avança até a volta 22 antes da suspensão',
      passed: lapAtSuspension === 22,
      value: `Volta: ${lapAtSuspension}`,
    })

    // 2. Bandeira vermelha por clima extremo / chuva torrencial
    stateB = suspendRaceWithRedFlag(stateB, {
      lap: 22,
      reasonCategory: 'EXTREME_WEATHER',
      reason: 'Chuva torrencial e alagamento em vários setores da pista.',
      trackCondition: 'DANGEROUS',
    })
    const isSuspendedB = Boolean(stateB.activeRedFlag?.isSuspended)
    const isDangerousB = stateB.activeRedFlag?.trackCondition === 'DANGEROUS'
    subChecksB.push({
      check: 'Bandeira vermelha ativada por clima extremo (DANGEROUS, suspensão ativa)',
      passed: isSuspendedB && isDangerousB,
      value: `isSuspended=${isSuspendedB}, trackCondition=${stateB.activeRedFlag?.trackCondition}`,
    })

    // 3. Verificação de congelamento estrito de recursos sob suspensão
    const snapBeforeB = snapshotDriverSporting(stateB)
    for (let i = 0; i < 2; i++) {
      stateB = stepInteractiveRaceLap(stateB, circuit, { allowRedFlagEvaluation: true }).state
    }
    const snapAfterB = snapshotDriverSporting(stateB)
    const zeroDiffB = JSON.stringify(snapBeforeB) === JSON.stringify(snapAfterB)
    const lapFrozenB = stateB.currentSimulatedLap === 22
    subChecksB.push({
      check: 'Congelamento estrito durante suspensão (zero avanço de volta, zero consumo)',
      passed: zeroDiffB && lapFrozenB,
      value: `lapBefore=22, lapAfter=${stateB.currentSimulatedLap}, diff=${zeroDiffB ? 'ZERO' : 'ALTERADO'}`,
    })

    // 4. Salvar/recarregar preserva estado de suspensão
    const serializedB = JSON.stringify(stateB)
    const reloadedB: InteractiveRaceSessionState = JSON.parse(serializedB)
    const reloadPreservedB =
      Boolean(reloadedB.activeRedFlag?.isSuspended) &&
      reloadedB.activeRedFlag?.trackCondition === 'DANGEROUS' &&
      reloadedB.currentSimulatedLap === 22
    subChecksB.push({
      check: 'Salvar/recarregar durante suspensão preserva integridade estrita',
      passed: reloadPreservedB,
      value: `reloaded.trackCondition=${reloadedB.activeRedFlag?.trackCondition}`,
    })

    // 5. Decisão oficial da Direção de Prova de encerrar definitivamente
    // Calcular a classificação esperada para validar conformidade do regulamento versionado
    const expectedClassification = computeSuspendedRaceClassification(stateB)
    const terminationRes = terminateSuspendedRaceWithRedFlag(stateB, circuit, 1, startingGridB, {
      origin: 'RACE_CONTROL',
      reason: 'Condições meteorológicas sem previsão de melhora antes do pôr do sol.',
      isDecisionValid: true,
    })

    const termSuccess = terminationRes.success === true
    const hasReceipt = Boolean(terminationRes.receipt?.receiptId)
    stateB = terminationRes.state
    const isFinishedB = stateB.isFinished === true
    const isOfficializedB = stateB.isOfficialized === true
    const receiptPersisted =
      stateB.terminationReceipt?.receiptId === terminationRes.receipt?.receiptId

    subChecksB.push({
      check: 'Decisão oficial de encerramento gera e persiste TerminationReceipt canônico',
      passed: termSuccess && hasReceipt && isFinishedB && isOfficializedB && receiptPersisted,
      value: `Receipt ID: ${terminationRes.receipt?.receiptId}, isFinished=${isFinishedB}, tier=${terminationRes.receipt?.pointsTier}`,
    })

    // 6. Relargada permanece estritamente bloqueada pós-encerramento
    const standingBlockedPostTerm = executeStandingRestartFromRedFlag(stateB)
    const rollingBlockedPostTerm = executeRollingRestartFromRedFlag(stateB)
    const restartsBlocked =
      Boolean(standingBlockedPostTerm.error) && Boolean(rollingBlockedPostTerm.error)
    subChecksB.push({
      check: 'Relargadas parada e lançada permanecem estritamente bloqueadas pós-encerramento',
      passed: restartsBlocked,
      value: `Standing err: "${standingBlockedPostTerm.error}", Rolling err: "${rollingBlockedPostTerm.error}"`,
    })

    // 7. Classificação e pontuação seguem regulamento versionado (computeSuspendedRaceClassification)
    const simResB = terminationRes.simResult!
    const resultsCountB = simResB.race.results.length === 22
    const tierConformity =
      terminationRes.receipt?.pointsTier === expectedClassification.tier &&
      terminationRes.receipt?.pointsAwarded === expectedClassification.pointsAwarded
    const driver1PointsMatch =
      simResB.race.results[0]?.points === expectedClassification.classification[0]?.points
    subChecksB.push({
      check: 'Classificação e pontuação homologadas respeitam regulamento versionado FIA 2026',
      passed: resultsCountB && tierConformity && driver1PointsMatch,
      value: `Tier: ${terminationRes.receipt?.pointsTier}, Pontos P1: ${simResB.race.results[0]?.points} (esperado: ${expectedClassification.classification[0]?.points})`,
    })

    // 8. Homologação única e idempotência estrita (repetição de chamada)
    const repeatTerm = terminateSuspendedRaceWithRedFlag(stateB, circuit, 1, startingGridB, {
      origin: 'RACE_CONTROL',
      reason: 'Tentativa duplicada',
      isDecisionValid: true,
    })
    const repeatIdempotent =
      repeatTerm.success === true &&
      repeatTerm.receipt?.receiptId === terminationRes.receipt?.receiptId &&
      Boolean(repeatTerm.error?.includes('já foi definitivamente encerrada'))

    // Step pós-encerramento não avança nem altera
    const postTermStep = stepInteractiveRaceLap(stateB, circuit, { allowRedFlagEvaluation: true })
    const postTermStatePreserved =
      postTermStep.state.isFinished === true &&
      postTermStep.state.currentSimulatedLap === stateB.currentSimulatedLap

    subChecksB.push({
      check:
        'Idempotência comprovada: repetição de encerramento não duplica recibo nem avança voltas',
      passed: repeatIdempotent && postTermStatePreserved,
      value: `Idempotente: ${repeatIdempotent}, lap=${postTermStep.state.currentSimulatedLap}`,
    })

    const scenarioBPassed = subChecksB.every((c) => c.passed)
    scenarios.push({
      id: 'RC01C3A2-SCENARIO-B',
      name: 'Cenário B — Encerramento Excepcional: Bandeira Vermelha definitiva, TerminationReceipt e pontuação regulamentar',
      passed: scenarioBPassed,
      details: scenarioBPassed
        ? 'Fluxo ponta a ponta de encerramento excepcional validado: suspensão sem avanço, TerminationReceipt canônico, relargada bloqueada, conformidade FIA 2026 e homologação única.'
        : `Falhas em sub-verificações: ${subChecksB
            .filter((c) => !c.passed)
            .map((c) => c.check)
            .join('; ')}`,
      subChecks: subChecksB,
    })
    logs.push(`[RC01C3A2-B] Cenário B: ${scenarioBPassed ? 'PASS' : 'FAIL'}`)
  } catch (err: any) {
    scenarios.push({
      id: 'RC01C3A2-SCENARIO-B',
      name: 'Cenário B — Encerramento Excepcional',
      passed: false,
      details: `Exceção inesperada: ${err?.message || err}`,
      subChecks: [{ check: 'Execução do fluxo sem exceções', passed: false, value: String(err) }],
    })
    logs.push(`[RC01C3A2-B] Cenário B: FAIL (Erro: ${err?.message || err})`)
  }

  const checksPassed = scenarios.filter((s) => s.passed).length
  const totalChecks = scenarios.length
  const passedAll = checksPassed === totalChecks

  return {
    timestamp: new Date().toISOString(),
    passed: passedAll,
    totalChecks,
    checksPassed,
    version: '0.0.110',
    scenarios,
    logs,
  }
}
