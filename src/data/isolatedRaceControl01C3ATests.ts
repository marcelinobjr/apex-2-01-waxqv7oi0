/**
 * APEX GP Manager 2.0 — RACE-CONTROL-01C3B-A
 * Suíte Canônica de Testes: Direção de Prova — Reavaliação e Liberação da Pista sob Bandeira Vermelha
 *
 * 8 Testes Canônicos Mínimos da Especificação:
 * 1. Acidente resolvido: pista pode ser liberada (evidência de transição UNSAFE/DANGEROUS → SAFE sem avançar voltas).
 * 2. Acidente ainda bloqueando pista: relargada impedida.
 * 3. Chuva extrema persistente: pista continua insegura.
 * 4. Melhoria meteorológica efetiva: reavaliação pode liberar a pista.
 * 5. Nenhuma volta ou recurso consumido durante a suspensão (diff estrito do estado esportivo).
 * 6. Save/reload preserva a decisão de reavaliação.
 * 7. Relargada parada continua funcional após liberação.
 * 8. Relargada lançada continua funcional após liberação.
 */

import { circuits, teams, drivers, engines } from '@/data/game'
import {
  buildCompetitorsList,
  simulateQualifying,
  type CarSetupConfig,
} from '@/services/raceEngine'
import {
  initializeInteractiveRaceState,
  suspendRaceWithRedFlag,
  setPlayerRedFlagCarPreparation,
  executeStandingRestartFromRedFlag,
  executeRollingRestartFromRedFlag,
  reevaluateRedFlagTrackSafety,
} from '@/services/raceInteractiveEngine'
import type { CareerRecord } from '@/services/career'
import type {
  InteractiveRaceSessionState,
  TrackWeatherState,
} from '@/services/raceInteractiveModel'
import type { RaceIncidentRecord } from '@/services/raceIncidentModel'

export interface RaceControl01C3AScenarioResult {
  id: string
  name: string
  passed: boolean
  details: string
}

export interface RaceControl01C3ATestReport {
  timestamp: string
  passed: boolean
  totalChecks: number
  checksPassed: number
  version: string
  scenarios: RaceControl01C3AScenarioResult[]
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
    id: `car_rc01c3a_${universeType}`,
    user_id: 'usr_qa',
    name: `Carreira QA 01C3A ${universeType}`,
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
    'evt_rc01c3a_test',
    circuit,
    seed,
    competitors,
    qResult.startingGrid,
    standardSetups,
    undefined,
    { isSprintRace: false },
  )
}

function cloneSessionState(s: InteractiveRaceSessionState): InteractiveRaceSessionState {
  return JSON.parse(JSON.stringify(s))
}

export function executeIsolatedRaceControl01C3ATests(): RaceControl01C3ATestReport {
  const logs: string[] = []
  const scenarios: RaceControl01C3AScenarioResult[] = []

  logs.push(
    '[RACE-CONTROL-01C3B-A] Iniciando suíte de testes de reavaliação e liberação de pista...',
  )
  const circuit = circuits[0] // Albert Park

  // -------------------------------------------------------------
  // CENÁRIO 1: Acidente resolvido: pista pode ser liberada
  // (evidência de transição UNSAFE/DANGEROUS → SAFE sem avançar voltas)
  // -------------------------------------------------------------
  try {
    const career = createMockCareer('f1_oficial', 'SEED_RC01C3A_C1')
    let state = initSession(career, circuit, 'SEED_RC01C3A_C1')
    state.currentSimulatedLap = 12

    const incident: RaceIncidentRecord = {
      id: 'inc_c1_crash',
      seed: state.seed,
      lap: 12,
      sector: 2,
      driverId: state.drivers[2].driverId,
      driverName: state.drivers[2].driverName,
      driverShort: state.drivers[2].driverShort,
      teamId: state.drivers[2].teamId,
      teamName: state.drivers[2].teamName,
      teamCode: state.drivers[2].teamCode,
      type: 'COLLISION',
      severity: 'SEVERE',
      component: 'CHASSIS',
      consequence: 'DNF',
      timeLossS: 0,
      performancePenaltyS: 0,
      description: 'Acidente violento na curva 4 com destruição da barreira.',
      sportRestriction: 'Bandeira Vermelha.',
      yellowFlagGenerated: true,
      yellowFlagDurationLaps: 1,
      resolvedLap: 12,
      timestamp: new Date().toISOString(),
    }
    state.incidentsHistory = [incident]

    // Suspender sob bandeira vermelha
    state = suspendRaceWithRedFlag(state, {
      lap: 12,
      reasonCategory: 'SEVERE_ACCIDENT',
      reason: 'Acidente violento na curva 4 com destruição da barreira.',
      incidentId: incident.id,
      trackCondition: 'UNSAFE',
    })

    const condBefore = state.activeRedFlag?.trackCondition
    const lapBefore = state.currentSimulatedLap

    // Reavaliar indicando que o trabalho foi concluído (ou tempo regulamentar decorrido: advanceSuspensionMinutes: 20)
    const reevalRes = reevaluateRedFlagTrackSafety(state, {
      advanceSuspensionMinutes: 20,
      incidentResolutionOverride: true,
    })

    const condAfter = reevalRes.state.activeRedFlag?.trackCondition
    const lapAfter = reevalRes.state.currentSimulatedLap
    const canResume = reevalRes.canResume
    const verdict = reevalRes.record.verdict

    const passed =
      condBefore === 'UNSAFE' &&
      condAfter === 'SAFE' &&
      lapBefore === lapAfter &&
      canResume === true &&
      verdict === 'INCIDENT_RESOLVED_SAFE'

    scenarios.push({
      id: 'RC01C3A-01',
      name: 'Acidente resolvido: pista pode ser liberada (transição UNSAFE -> SAFE sem avanço de voltas)',
      passed,
      details: passed
        ? `Transição verificada: ${condBefore} -> ${condAfter}. Volta congelada em ${lapAfter}. Veredito: ${verdict}.`
        : `Falha: condBefore=${condBefore}, condAfter=${condAfter}, lapBefore=${lapBefore}, lapAfter=${lapAfter}, canResume=${canResume}`,
    })
    logs.push(`[RC01C3A-01] Acidente resolvido: ${passed ? 'APROVADO' : 'FALHOU'}`)
  } catch (err: any) {
    scenarios.push({
      id: 'RC01C3A-01',
      name: 'Acidente resolvido: pista pode ser liberada',
      passed: false,
      details: String(err?.message || err),
    })
  }

  // -------------------------------------------------------------
  // CENÁRIO 2: Acidente ainda bloqueando pista: relargada impedida
  // -------------------------------------------------------------
  try {
    const career = createMockCareer('f1_oficial', 'SEED_RC01C3A_C2')
    let state = initSession(career, circuit, 'SEED_RC01C3A_C2')
    state.currentSimulatedLap = 8

    state = suspendRaceWithRedFlag(state, {
      lap: 8,
      reasonCategory: 'TRACK_BLOCKED',
      reason: 'Múltiplos carros colididos bloqueando a pista no setor 1.',
      incidentId: 'inc_c2_block',
      trackCondition: 'UNSAFE',
    })

    // Preparar carros humanos para isolar o teste na trava de pista
    const d1 = state.drivers.find((d) => d.isPlayerTeam && d.carIndex === 1)!
    const d2 = state.drivers.find((d) => d.isPlayerTeam && d.carIndex === 2)!
    state = setPlayerRedFlagCarPreparation(state, d1.driverId).state
    state = setPlayerRedFlagCarPreparation(state, d2.driverId).state

    // Reavaliar quando a pista ainda NÃO foi desobstruída (ex: apenas 5 minutos decorridos, sem override)
    const reevalRes = reevaluateRedFlagTrackSafety(state, {
      advanceSuspensionMinutes: 5,
      incidentResolutionOverride: false,
    })

    const standingRestartRes = executeStandingRestartFromRedFlag(reevalRes.state)
    const rollingRestartRes = executeRollingRestartFromRedFlag(reevalRes.state)

    const stillUnsafe = reevalRes.state.activeRedFlag?.trackCondition === 'UNSAFE'
    const cannotResume = reevalRes.canResume === false
    const standingBlocked =
      Boolean(standingRestartRes.error) && standingRestartRes.error.includes('Pista insegura')
    const rollingBlocked =
      Boolean(rollingRestartRes.error) && rollingRestartRes.error.includes('Pista insegura')

    const passed = stillUnsafe && cannotResume && standingBlocked && rollingBlocked
    scenarios.push({
      id: 'RC01C3A-02',
      name: 'Acidente ainda bloqueando pista: relargada impedida',
      passed,
      details: passed
        ? `Bloqueio confirmado: trackCondition=${reevalRes.state.activeRedFlag?.trackCondition}, canResume=${cannotResume}. Relargadas rejeitadas: "${standingRestartRes.error}".`
        : `Falha: stillUnsafe=${stillUnsafe}, cannotResume=${cannotResume}, standingBlocked=${standingBlocked}, rollingBlocked=${rollingBlocked}`,
    })
    logs.push(`[RC01C3A-02] Acidente bloqueando pista: ${passed ? 'APROVADO' : 'FALHOU'}`)
  } catch (err: any) {
    scenarios.push({
      id: 'RC01C3A-02',
      name: 'Acidente ainda bloqueando pista: relargada impedida',
      passed: false,
      details: String(err?.message || err),
    })
  }

  // -------------------------------------------------------------
  // CENÁRIO 3: Chuva extrema persistente: pista continua insegura
  // -------------------------------------------------------------
  try {
    const career = createMockCareer('f1_oficial', 'SEED_RC01C3A_C3')
    let state = initSession(career, circuit, 'SEED_RC01C3A_C3')
    state.currentSimulatedLap = 15

    const extremeWetWeather: TrackWeatherState = {
      condition: 'CHUVA_FORTE',
      rainIntensityPct: 95,
      trackWaterDepthMm: 4.2,
      dryLineFormationPct: 0,
      drainageRate: 0.3,
      airTempC: 18,
      trackTempC: 20,
      sectorGrip: [0.3, 0.3, 0.3],
    }
    state.weatherState = extremeWetWeather

    state = suspendRaceWithRedFlag(state, {
      lap: 15,
      reasonCategory: 'EXTREME_WEATHER',
      reason: 'Chuva torrencial e aquaplanagem crítica.',
      trackCondition: 'DANGEROUS',
    })

    // Reavaliar sob clima persistente extremo (ex: lâmina 4.0mm, chuva 92%)
    const reevalRes = reevaluateRedFlagTrackSafety(state, {
      advanceSuspensionMinutes: 20,
      simulatedWeather: {
        ...extremeWetWeather,
        rainIntensityPct: 92,
        trackWaterDepthMm: 4.0,
      },
    })

    const cond = reevalRes.state.activeRedFlag?.trackCondition
    const canResume = reevalRes.canResume
    const verdict = reevalRes.record.verdict

    const passed = cond === 'UNSAFE' && canResume === false && verdict === 'TRACK_STILL_UNSAFE'
    scenarios.push({
      id: 'RC01C3A-03',
      name: 'Chuva extrema persistente: pista continua insegura',
      passed,
      details: passed
        ? `Condição mantida insegura: ${cond}. canResume=${canResume}. Veredito: ${verdict}. Motivo: "${reevalRes.record.reason}".`
        : `Falha: cond=${cond}, canResume=${canResume}, verdict=${verdict}`,
    })
    logs.push(`[RC01C3A-03] Chuva extrema persistente: ${passed ? 'APROVADO' : 'FALHOU'}`)
  } catch (err: any) {
    scenarios.push({
      id: 'RC01C3A-03',
      name: 'Chuva extrema persistente: pista continua insegura',
      passed: false,
      details: String(err?.message || err),
    })
  }

  // -------------------------------------------------------------
  // CENÁRIO 4: Melhoria meteorológica efetiva: reavaliação pode liberar a pista
  // -------------------------------------------------------------
  try {
    const career = createMockCareer('f1_oficial', 'SEED_RC01C3A_C4')
    let state = initSession(career, circuit, 'SEED_RC01C3A_C4')
    state.currentSimulatedLap = 15

    state = suspendRaceWithRedFlag(state, {
      lap: 15,
      reasonCategory: 'EXTREME_WEATHER',
      reason: 'Chuva torrencial inicial.',
      trackCondition: 'UNSAFE',
    })

    // Reavaliar simulando melhoria do tempo (lâmina d'água caiu para 2.4mm, chuva 45%)
    const improvedWeather: TrackWeatherState = {
      condition: 'CHUVA_MODERADA',
      rainIntensityPct: 45,
      trackWaterDepthMm: 2.4,
      dryLineFormationPct: 15,
      drainageRate: 0.45,
      airTempC: 19,
      trackTempC: 22,
      sectorGrip: [0.65, 0.65, 0.65],
    }

    const reevalRes = reevaluateRedFlagTrackSafety(state, {
      advanceSuspensionMinutes: 25,
      simulatedWeather: improvedWeather,
    })

    const cond = reevalRes.state.activeRedFlag?.trackCondition
    const canResume = reevalRes.canResume
    const verdict = reevalRes.record.verdict

    const passed = cond === 'SAFE' && canResume === true && verdict === 'WEATHER_COMPATIBLE_SAFE'
    scenarios.push({
      id: 'RC01C3A-04',
      name: 'Melhoria meteorológica efetiva: reavaliação pode liberar a pista',
      passed,
      details: passed
        ? `Pista liberada após melhoria climática: ${cond}. canResume=${canResume}. Veredito: ${verdict}.`
        : `Falha: cond=${cond}, canResume=${canResume}, verdict=${verdict}`,
    })
    logs.push(`[RC01C3A-04] Melhoria meteorológica: ${passed ? 'APROVADO' : 'FALHOU'}`)
  } catch (err: any) {
    scenarios.push({
      id: 'RC01C3A-04',
      name: 'Melhoria meteorológica efetiva: reavaliação pode liberar a pista',
      passed: false,
      details: String(err?.message || err),
    })
  }

  // -------------------------------------------------------------
  // CENÁRIO 5: Nenhuma volta ou recurso consumido durante a suspensão (diff estrito do estado esportivo)
  // -------------------------------------------------------------
  try {
    const career = createMockCareer('f1_oficial', 'SEED_RC01C3A_C5')
    let state = initSession(career, circuit, 'SEED_RC01C3A_C5')
    state.currentSimulatedLap = 10

    state = suspendRaceWithRedFlag(state, {
      lap: 10,
      reasonCategory: 'SEVERE_ACCIDENT',
      reason: 'Acidente de alta energia.',
      trackCondition: 'UNSAFE',
    })

    const extractSportingState = (s: InteractiveRaceSessionState) => ({
      currentSimulatedLap: s.currentSimulatedLap,
      isFinished: s.isFinished,
      drivers: s.drivers.map((d) => ({
        id: d.driverId,
        pos: d.currentPosition,
        accumulatedTime: d.totalAccumulatedTimeS,
        tyreWearPct: d.tyreWearPct,
        tyreAgeLaps: d.tyreAgeLaps,
        compound: d.currentCompound,
        status: d.status,
        pitStopsDone: d.pitStopsDone,
        enginePower: d.enginePower,
        engineReliability: d.engineReliability,
        damage: d.damage,
      })),
      fastestLap: s.fastestLap,
      pitStopHistoryLength: s.pitStopHistory.length,
    })

    const sportingBefore = JSON.stringify(extractSportingState(state))

    // Executar múltiplas reavaliações consecutivas
    let current = state
    for (let i = 0; i < 4; i++) {
      const res = reevaluateRedFlagTrackSafety(current, {
        advanceSuspensionMinutes: 5,
        incidentResolutionOverride: i === 3,
      })
      current = res.state
    }

    const sportingAfter = JSON.stringify(extractSportingState(current))
    const isStrictZeroDiff = sportingBefore === sportingAfter

    scenarios.push({
      id: 'RC01C3A-05',
      name: 'Nenhuma volta ou recurso consumido durante a suspensão (diff estrito)',
      passed: isStrictZeroDiff,
      details: isStrictZeroDiff
        ? 'Diff estrito esportivo comprovado: voltas, tempos, posições, desgaste de pneus e motores permaneceram 100% idênticos.'
        : 'Falha: detectada alteração no estado esportivo durante as reavaliações da suspensão.',
    })
    logs.push(`[RC01C3A-05] Diff esportivo nulo: ${isStrictZeroDiff ? 'APROVADO' : 'FALHOU'}`)
  } catch (err: any) {
    scenarios.push({
      id: 'RC01C3A-05',
      name: 'Nenhuma volta ou recurso consumido durante a suspensão',
      passed: false,
      details: String(err?.message || err),
    })
  }

  // -------------------------------------------------------------
  // CENÁRIO 6: Save/reload preserva a decisão de reavaliação
  // -------------------------------------------------------------
  try {
    const career = createMockCareer('f1_oficial', 'SEED_RC01C3A_C6')
    let state = initSession(career, circuit, 'SEED_RC01C3A_C6')
    state.currentSimulatedLap = 7

    state = suspendRaceWithRedFlag(state, {
      lap: 7,
      reasonCategory: 'SEVERE_ACCIDENT',
      reason: 'Acidente teste de serialização.',
      trackCondition: 'UNSAFE',
    })

    // Reavaliar e liberar
    const reevalRes = reevaluateRedFlagTrackSafety(state, {
      advanceSuspensionMinutes: 18,
      incidentResolutionOverride: true,
    })

    // Simular gravação e recarga (serialização/deserialização JSON pura)
    const serialized = JSON.stringify(reevalRes.state)
    const reloadedState: InteractiveRaceSessionState = JSON.parse(serialized)

    const reloadedRf = reloadedState.activeRedFlag
    const passed =
      reloadedRf !== undefined &&
      reloadedRf.trackCondition === 'SAFE' &&
      reloadedRf.suspensionElapsedMinutes === 18 &&
      reloadedRf.reevaluationsHistory?.length === 1 &&
      reloadedRf.lastReevaluation?.verdict === 'INCIDENT_RESOLVED_SAFE' &&
      reloadedRf.lastReevaluation?.isAuthorizedToResume === true

    scenarios.push({
      id: 'RC01C3A-06',
      name: 'Save/reload preserva a decisão de reavaliação e o histórico canônico',
      passed,
      details: passed
        ? `Preservação pós-reload verificada: trackCondition=${reloadedRf?.trackCondition}, elapsed=${reloadedRf?.suspensionElapsedMinutes} min, histórico com ${reloadedRf?.reevaluationsHistory?.length} registro.`
        : `Falha na integridade pós-reload: condition=${reloadedRf?.trackCondition}, history=${reloadedRf?.reevaluationsHistory?.length}`,
    })
    logs.push(`[RC01C3A-06] Save/reload integridade: ${passed ? 'APROVADO' : 'FALHOU'}`)
  } catch (err: any) {
    scenarios.push({
      id: 'RC01C3A-06',
      name: 'Save/reload preserva a decisão de reavaliação',
      passed: false,
      details: String(err?.message || err),
    })
  }

  // -------------------------------------------------------------
  // CENÁRIO 7: Relargada parada continua funcional após liberação
  // -------------------------------------------------------------
  try {
    const career = createMockCareer('f1_oficial', 'SEED_RC01C3A_C7')
    let state = initSession(career, circuit, 'SEED_RC01C3A_C7')
    state.currentSimulatedLap = 14

    state = suspendRaceWithRedFlag(state, {
      lap: 14,
      reasonCategory: 'TRACK_BLOCKED',
      reason: 'Detritos e guincho na pista.',
      trackCondition: 'UNSAFE',
    })

    const d1 = state.drivers.find((d) => d.isPlayerTeam && d.carIndex === 1)!
    const d2 = state.drivers.find((d) => d.isPlayerTeam && d.carIndex === 2)!
    state = setPlayerRedFlagCarPreparation(state, d1.driverId).state
    state = setPlayerRedFlagCarPreparation(state, d2.driverId).state

    // Antes da reavaliação: relargada parada deve falhar por pista insegura
    const standingBefore = executeStandingRestartFromRedFlag(cloneSessionState(state))
    const blockedBefore = Boolean(standingBefore.error?.includes('Pista insegura'))

    // Reavaliar e liberar a pista
    const reevalRes = reevaluateRedFlagTrackSafety(state, {
      advanceSuspensionMinutes: 20,
      incidentResolutionOverride: true,
    })

    // Após a reavaliação: relargada parada é autorizada
    const standingAfter = executeStandingRestartFromRedFlag(reevalRes.state)
    const allowedAfter =
      !standingAfter.error &&
      standingAfter.receipt !== undefined &&
      standingAfter.receipt.resumptionId !== undefined &&
      standingAfter.receipt.gridOrder.length > 0

    const passed = blockedBefore && allowedAfter
    scenarios.push({
      id: 'RC01C3A-07',
      name: 'Relargada parada continua funcional após liberação da Direção de Prova',
      passed,
      details: passed
        ? `Bloqueada antes (${standingBefore.error?.slice(0, 30)}...) e executada com sucesso após liberação (Recibo: ${standingAfter.receipt?.resumptionId}).`
        : `Falha: blockedBefore=${blockedBefore}, allowedAfter=${allowedAfter}, err=${standingAfter.error}`,
    })
    logs.push(`[RC01C3A-07] Relargada parada funcional: ${passed ? 'APROVADO' : 'FALHOU'}`)
  } catch (err: any) {
    scenarios.push({
      id: 'RC01C3A-07',
      name: 'Relargada parada continua funcional após liberação',
      passed: false,
      details: String(err?.message || err),
    })
  }

  // -------------------------------------------------------------
  // CENÁRIO 8: Relargada lançada continua funcional após liberação
  // -------------------------------------------------------------
  try {
    const career = createMockCareer('f1_oficial', 'SEED_RC01C3A_C8')
    let state = initSession(career, circuit, 'SEED_RC01C3A_C8')
    state.currentSimulatedLap = 16

    state = suspendRaceWithRedFlag(state, {
      lap: 16,
      reasonCategory: 'EXTREME_WEATHER',
      reason: 'Chuva torrencial.',
      trackCondition: 'UNSAFE',
    })

    const d1 = state.drivers.find((d) => d.isPlayerTeam && d.carIndex === 1)!
    const d2 = state.drivers.find((d) => d.isPlayerTeam && d.carIndex === 2)!
    state = setPlayerRedFlagCarPreparation(state, d1.driverId).state
    state = setPlayerRedFlagCarPreparation(state, d2.driverId).state

    // Antes da reavaliação: relargada lançada deve falhar por pista insegura
    const rollingBefore = executeRollingRestartFromRedFlag(cloneSessionState(state))
    const blockedBefore = Boolean(rollingBefore.error?.includes('Pista insegura'))

    // Reavaliar e liberar a pista por melhoria climática
    const reevalRes = reevaluateRedFlagTrackSafety(state, {
      advanceSuspensionMinutes: 22,
      simulatedWeather: {
        condition: 'CHUVA_MODERADA',
        rainIntensityPct: 40,
        trackWaterDepthMm: 2.1,
        dryLineFormationPct: 20,
        drainageRate: 0.5,
        airTempC: 20,
        trackTempC: 23,
        sectorGrip: [0.7, 0.7, 0.7],
      },
    })

    // Após a reavaliação: relargada lançada é autorizada
    const rollingAfter = executeRollingRestartFromRedFlag(reevalRes.state)
    const allowedAfter =
      !rollingAfter.error &&
      rollingAfter.receipt !== undefined &&
      rollingAfter.receipt.resumptionId !== undefined &&
      rollingAfter.receipt.restartOrder.length > 0

    const passed = blockedBefore && allowedAfter
    scenarios.push({
      id: 'RC01C3A-08',
      name: 'Relargada lançada continua funcional após liberação da Direção de Prova',
      passed,
      details: passed
        ? `Bloqueada antes (${rollingBefore.error?.slice(0, 30)}...) e executada com sucesso após liberação (Recibo: ${rollingAfter.receipt?.resumptionId}).`
        : `Falha: blockedBefore=${blockedBefore}, allowedAfter=${allowedAfter}, err=${rollingAfter.error}`,
    })
    logs.push(`[RC01C3A-08] Relargada lançada funcional: ${passed ? 'APROVADO' : 'FALHOU'}`)
  } catch (err: any) {
    scenarios.push({
      id: 'RC01C3A-08',
      name: 'Relargada lançada continua funcional após liberação',
      passed: false,
      details: String(err?.message || err),
    })
  }

  const checksPassed = scenarios.filter((s) => s.passed).length
  const totalChecks = scenarios.length
  const passedAll = checksPassed === totalChecks

  return {
    timestamp: new Date().toISOString(),
    passed: passedAll,
    totalChecks,
    checksPassed,
    version: '0.0.106',
    scenarios,
    logs,
  }
}
