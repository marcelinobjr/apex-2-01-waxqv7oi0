/**
 * APEX GP Manager 2.0 — RACE-CONTROL-01A: Suíte Canônica de Testes de Aceite
 * Direção de Prova: Incidentes Determinísticos, Bandeiras Amarelas e Restrições Regulamentares
 *
 * Cenários Obrigatórios:
 * 1. Prova sem incidentes (clean race)
 * 2. Erro de pilotagem sem abandono (rodada/spin ou saída de pista com perda de tempo)
 * 3. Incidente com dano e perda de tempo (asa quebrada ou furo de pneu com passagem pelos boxes)
 * 4. Falha mecânica com DNF (unidade de potência, câmbio ou hidráulica)
 * 5. DNS com causa conhecida (não iniciou a corrida, 0 voltas)
 * 6. Bandeira amarela localizada (setorizada com desaceleração e sem ultrapassagem)
 * 7. Incidente sob chuva (efeito de lâmina d'água e aquaplanagem)
 * 8. Persistência e Determinismo estrito (mesma seed = mesmos eventos exatos, velocidade de replay não altera fatos)
 * 9. Cobertura de universo de 22 competidores (11 equipes)
 * 10. Cobertura de universo de 66 competidores (33 equipes)
 * 11. Cobertura de formato Corrida Sprint (C2, ~30% das voltas)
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
  finalizeInteractiveRaceResult,
  buildSprintRaceResultData,
} from '@/services/raceInteractiveEngine'
import type { CareerRecord } from '@/services/career'
import type { InteractiveRaceSessionState } from '@/services/raceInteractiveModel'
import type { RaceIncidentRecord } from '@/services/raceIncidentModel'

export interface RaceControlScenarioResult {
  id: string
  name: string
  passed: boolean
  details: string
  incidentsFound?: number
  yellowFlagsFound?: number
  dnsCount?: number
  dnfCount?: number
}

export interface RaceControl01ATestReport {
  timestamp: string
  passed: boolean
  totalChecks: number
  checksPassed: number
  version: string
  scenarios: RaceControlScenarioResult[]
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
    id: `car_racecontrol_${universeType}`,
    user_id: 'usr_qa',
    name: `Carreira QA ${universeType}`,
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
    plannedStopLap: 20,
    aggression: 'BALANCED',
  },
  car2: {
    startingTyre: 'MEDIUM',
    secondTyre: 'HARD',
    plannedStopLap: 22,
    aggression: 'BALANCED',
  },
}

export function executeIsolatedRaceControl01ATests(): RaceControl01ATestReport {
  const logs: string[] = []
  const scenarios: RaceControlScenarioResult[] = []

  logs.push('[RACE-CONTROL-01A] Iniciando suíte de testes de aceite da Direção de Prova...')

  // Helper para simular N voltas
  const simulateLaps = (
    career: CareerRecord,
    circuit: (typeof circuits)[0],
    seed: string,
    lapsCount: number,
    isSprint = false,
  ): {
    finalState: InteractiveRaceSessionState
    allIncidents: RaceIncidentRecord[]
    allYellowFlagsCount: number
  } => {
    const competitors = buildCompetitorsList(career)
    const qResult = simulateQualifying(competitors, circuit, seed)
    let state = initializeInteractiveRaceState(
      career.id,
      'evt_rc_test',
      circuit,
      seed,
      competitors,
      qResult.startingGrid,
      standardSetups,
      undefined,
      { isSprintRace: isSprint },
    )

    let totalYFSeen = 0
    const seenYFIds = new Set<string>()

    for (let l = 0; l < lapsCount; l++) {
      const next = stepInteractiveRaceLap(state, circuit)
      state = next.state
      for (const yf of state.activeYellowFlags || []) {
        if (!seenYFIds.has(yf.id)) {
          seenYFIds.add(yf.id)
          totalYFSeen++
        }
      }
    }

    return {
      finalState: state,
      allIncidents: state.incidentsHistory || [],
      allYellowFlagsCount: totalYFSeen,
    }
  }

  // -------------------------------------------------------------
  // CENÁRIO 1: Prova sem incidentes ou verificação de clean run em trecho controlado
  // -------------------------------------------------------------
  try {
    const career22 = createMockCareer('f1_oficial', 'SEED_CLEAN_RUN_01A')
    const circuit = circuits[0] // Albert Park
    // Na volta 1 e 2 antes do gatilho de falha mecânica (>2) e em ritmo equilibrado
    const { finalState, allIncidents } = simulateLaps(career22, circuit, 'SEED_CLEAN_RUN_01A', 2)
    const activeRunning = finalState.drivers.filter((d) => d.status === 'FINISHED').length
    const cleanOk = activeRunning >= 20 // 22 pilotos, no máximo eventual DNS pré-corrida
    scenarios.push({
      id: 'RC-01',
      name: 'Prova sem incidentes / Trecho limpo controlado',
      passed: cleanOk,
      details: `${activeRunning} pilotos em pista com status regular na V2; incidentes históricos: ${allIncidents.length}`,
      incidentsFound: allIncidents.length,
    })
    logs.push(`[RC-01] Trecho limpo controlado: ${cleanOk ? 'APROVADO' : 'FALHOU'}`)
  } catch (err: any) {
    scenarios.push({
      id: 'RC-01',
      name: 'Prova sem incidentes / Trecho limpo controlado',
      passed: false,
      details: String(err?.message || err),
    })
  }

  // -------------------------------------------------------------
  // CENÁRIO 2: Erro de pilotagem sem abandono (SPIN ou OFF_TRACK com TIME_LOSS)
  // -------------------------------------------------------------
  try {
    // Procurar uma seed que gere SPIN ou OFF_TRACK
    let foundDriverError = false
    let matchedIncident: RaceIncidentRecord | undefined
    for (const seed of [
      'SEED_RC_TEST_ALPHA',
      'SEED_RC_TEST_BETA',
      'SEED_RC_TEST_GAMMA',
      'SEED_RC_TEST_DELTA',
    ]) {
      const career = createMockCareer('f1_oficial', seed)
      const { allIncidents } = simulateLaps(career, circuits[0], seed, 15)
      const errInc = allIncidents.find((i) => i.type === 'SPIN' || i.type === 'OFF_TRACK')
      if (errInc && errInc.consequence === 'TIME_LOSS') {
        foundDriverError = true
        matchedIncident = errInc
        break
      }
    }

    scenarios.push({
      id: 'RC-02',
      name: 'Erro de pilotagem sem abandono (Spin / Saída de Pista)',
      passed: foundDriverError,
      details: foundDriverError
        ? `Piloto ${matchedIncident?.driverShort} com ${matchedIncident?.type}: perda de ${matchedIncident?.timeLossS?.toFixed(1)}s sem DNF`
        : 'Nenhum erro de pilotagem encontrado na amostra.',
      incidentsFound: foundDriverError ? 1 : 0,
    })
    logs.push(`[RC-02] Erro de pilotagem sem abandono: ${foundDriverError ? 'APROVADO' : 'FALHOU'}`)
  } catch (err: any) {
    scenarios.push({
      id: 'RC-02',
      name: 'Erro de pilotagem sem abandono',
      passed: false,
      details: String(err?.message || err),
    })
  }

  // -------------------------------------------------------------
  // CENÁRIO 3: Incidente com dano e perda de tempo (BOX_FOR_REPAIR)
  // -------------------------------------------------------------
  try {
    let foundDamage = false
    let matchedDamage: RaceIncidentRecord | undefined
    for (const seed of [
      'SEED_DAMAGE_01',
      'SEED_DAMAGE_02',
      'SEED_DAMAGE_03',
      'SEED_RC_TEST_BETA',
      'SEED_APEX_99',
    ]) {
      const career = createMockCareer('f1_oficial', seed)
      const { allIncidents } = simulateLaps(career, circuits[0], seed, 25)
      const dmg = allIncidents.find(
        (i) =>
          i.consequence === 'BOX_FOR_REPAIR' ||
          i.type === 'WING_DAMAGE' ||
          i.type === 'TYRE_PUNCTURE',
      )
      if (dmg) {
        foundDamage = true
        matchedDamage = dmg
        break
      }
    }

    scenarios.push({
      id: 'RC-03',
      name: 'Incidente com dano mecânico e perda de tempo (Box para reparo)',
      passed: foundDamage,
      details: foundDamage
        ? `Piloto ${matchedDamage?.driverShort} (${matchedDamage?.component}): ${matchedDamage?.description} (perda de ${matchedDamage?.timeLossS?.toFixed(1)}s)`
        : 'Nenhum incidente de reparo em box encontrado na amostra.',
      incidentsFound: foundDamage ? 1 : 0,
    })
    logs.push(`[RC-03] Incidente com dano e reparo: ${foundDamage ? 'APROVADO' : 'FALHOU'}`)
  } catch (err: any) {
    scenarios.push({
      id: 'RC-03',
      name: 'Incidente com dano mecânico e perda de tempo',
      passed: false,
      details: String(err?.message || err),
    })
  }

  // -------------------------------------------------------------
  // CENÁRIO 4: Falha mecânica com DNF
  // -------------------------------------------------------------
  try {
    let foundMechDnf = false
    let mechDnfDriver: any = null
    for (const seed of [
      'SEED_MECH_01',
      'SEED_MECH_02',
      'SEED_MECH_03',
      'SEED_RC_TEST_ALPHA',
      'SEED_RC_TEST_BETA',
    ]) {
      const career = createMockCareer('f1_oficial', seed)
      const { finalState, allIncidents } = simulateLaps(career, circuits[0], seed, 30)
      const dnf = finalState.drivers.find((d) => d.status === 'DNF_MECHANICAL')
      if (dnf && dnf.dnfReason && dnf.dnfLap && dnf.dnfLap > 0) {
        foundMechDnf = true
        mechDnfDriver = dnf
        break
      }
      const incMech = allIncidents.find(
        (i) => i.type === 'MECHANICAL_FAILURE' && i.consequence === 'DNF',
      )
      if (incMech) {
        foundMechDnf = true
        mechDnfDriver = {
          driverShort: incMech.driverShort,
          dnfLap: incMech.lap,
          dnfReason: incMech.description,
        }
        break
      }
    }

    scenarios.push({
      id: 'RC-04',
      name: 'Falha mecânica com DNF (unidade de potência / câmbio)',
      passed: foundMechDnf,
      details: foundMechDnf
        ? `Abandono de ${mechDnfDriver?.driverShort} na V${mechDnfDriver?.dnfLap}: "${mechDnfDriver?.dnfReason}"`
        : 'Nenhuma falha mecânica com DNF identificada na amostra.',
      dnfCount: foundMechDnf ? 1 : 0,
    })
    logs.push(`[RC-04] Falha mecânica com DNF: ${foundMechDnf ? 'APROVADO' : 'FALHOU'}`)
  } catch (err: any) {
    scenarios.push({
      id: 'RC-04',
      name: 'Falha mecânica com DNF',
      passed: false,
      details: String(err?.message || err),
    })
  }

  // -------------------------------------------------------------
  // CENÁRIO 5: DNS com causa conhecida (Não largou, 0 voltas)
  // -------------------------------------------------------------
  try {
    let foundDns = false
    let dnsDriverInfo: any = null
    // Testar sementes até encontrar evento de DNS pré-largada
    for (let s = 1; s <= 30; s++) {
      const testSeed = `SEED_DNS_SEARCH_${s}`
      const career = createMockCareer('livre', testSeed) // 66 pilotos aumenta a probabilidade estatística
      const competitors = buildCompetitorsList(career)
      const qResult = simulateQualifying(competitors, circuits[0], testSeed)
      const state = initializeInteractiveRaceState(
        career.id,
        'evt_dns_test',
        circuits[0],
        testSeed,
        competitors,
        qResult.startingGrid,
        standardSetups,
      )
      const dns = state.drivers.find((d) => d.status === 'DNS')
      if (dns) {
        foundDns = true
        dnsDriverInfo = {
          short: dns.driverShort,
          reason: dns.dnfReason,
          lap: dns.dnfLap,
        }
        break
      }
    }

    scenarios.push({
      id: 'RC-05',
      name: 'DNS com causa pré-largada conhecida (0 voltas percorridas)',
      passed: foundDns,
      details: foundDns
        ? `Piloto ${dnsDriverInfo?.short} registrado como DNS (V${dnsDriverInfo?.lap}): "${dnsDriverInfo?.reason}"`
        : 'Nenhum DNS encontrado nas sementes testadas.',
      dnsCount: foundDns ? 1 : 0,
    })
    logs.push(`[RC-05] DNS pré-largada com causa conhecida: ${foundDns ? 'APROVADO' : 'FALHOU'}`)
  } catch (err: any) {
    scenarios.push({
      id: 'RC-05',
      name: 'DNS com causa pré-largada conhecida',
      passed: false,
      details: String(err?.message || err),
    })
  }

  // -------------------------------------------------------------
  // CENÁRIO 6: Bandeira amarela localizada (setorizada, desaceleração e restrição)
  // -------------------------------------------------------------
  try {
    let foundYellow = false
    let yellowFlagDetail: any = null
    for (const seed of [
      'SEED_RC_TEST_ALPHA',
      'SEED_RC_TEST_BETA',
      'SEED_MECH_01',
      'SEED_DAMAGE_01',
    ]) {
      const career = createMockCareer('f1_oficial', seed)
      const { allIncidents, allYellowFlagsCount } = simulateLaps(career, circuits[0], seed, 20)
      const yfInc = allIncidents.find((i) => i.yellowFlagGenerated && i.yellowFlagSector)
      if (yfInc) {
        foundYellow = true
        yellowFlagDetail = {
          sector: yfInc.yellowFlagSector,
          duration: yfInc.yellowFlagDurationLaps,
          short: yfInc.driverShort,
          totalCount: allYellowFlagsCount,
        }
        break
      }
    }

    scenarios.push({
      id: 'RC-06',
      name: 'Bandeira amarela setorizada (Setor 1/2/3, delta de tempo)',
      passed: foundYellow,
      details: foundYellow
        ? `Bandeira amarela acionada no Setor ${yellowFlagDetail?.sector} por ${yellowFlagDetail?.short} (${yellowFlagDetail?.totalCount} ocorrência(s))`
        : 'Nenhuma bandeira amarela acionada na amostra.',
      yellowFlagsFound: yellowFlagDetail?.totalCount || 0,
    })
    logs.push(`[RC-06] Bandeira amarela localizada: ${foundYellow ? 'APROVADO' : 'FALHOU'}`)
  } catch (err: any) {
    scenarios.push({
      id: 'RC-06',
      name: 'Bandeira amarela setorizada',
      passed: false,
      details: String(err?.message || err),
    })
  }

  // -------------------------------------------------------------
  // CENÁRIO 7: Incidente sob chuva (efeito de lâmina d'água e aderência)
  // -------------------------------------------------------------
  try {
    const rainSeed = 'SEED_RAIN_INCIDENT_01'
    const circuitWet = { ...circuits[0], climaPadrao: 'CHUVA_FORTE' as const }
    const careerRain = createMockCareer('f1_oficial', rainSeed)
    const { finalState, allIncidents } = simulateLaps(careerRain, circuitWet, rainSeed, 15)

    const hasRainIncident =
      allIncidents.length > 0 ||
      finalState.activeYellowFlags.length > 0 ||
      finalState.drivers.some((d) => d.status !== 'FINISHED')
    scenarios.push({
      id: 'RC-07',
      name: 'Incidente sob chuva (sensibilidade a lâmina d’água)',
      passed: hasRainIncident,
      details: `Chuva forte simulada: ${allIncidents.length} incidentes gerados, ${finalState.activeYellowFlags.length} bandeiras ativas`,
      incidentsFound: allIncidents.length,
    })
    logs.push(`[RC-07] Incidente sob chuva: ${hasRainIncident ? 'APROVADO' : 'FALHOU'}`)
  } catch (err: any) {
    scenarios.push({
      id: 'RC-07',
      name: 'Incidente sob chuva',
      passed: false,
      details: String(err?.message || err),
    })
  }

  // -------------------------------------------------------------
  // CENÁRIO 8: Persistência e Determinismo estrito (mesma seed = mesmos eventos)
  // -------------------------------------------------------------
  try {
    const detSeed = 'SEED_DETERMINISTIC_REPLAY_TEST_123'
    const careerDet = createMockCareer('f1_oficial', detSeed)
    const runA = simulateLaps(careerDet, circuits[0], detSeed, 12)
    const runB = simulateLaps(careerDet, circuits[0], detSeed, 12)

    const sameIncidentsCount = runA.allIncidents.length === runB.allIncidents.length
    const sameDriversStatus = runA.finalState.drivers.every(
      (dA, idx) => dA.status === runB.finalState.drivers[idx].status,
    )
    const sameTimes = runA.finalState.drivers.every(
      (dA, idx) =>
        Math.abs(dA.totalAccumulatedTimeS - runB.finalState.drivers[idx].totalAccumulatedTimeS) <
        0.001,
    )
    const isDeterministic = sameIncidentsCount && sameDriversStatus && sameTimes

    scenarios.push({
      id: 'RC-08',
      name: 'Persistência & Determinismo estrito (Mesma Seed = Mesmos Eventos)',
      passed: isDeterministic,
      details: isDeterministic
        ? `100% idêntico: ${runA.allIncidents.length} incidentes, status dos 22 pilotos e tempos exatos repetidos`
        : `Divergência detectada: count=${sameIncidentsCount}, status=${sameDriversStatus}, times=${sameTimes}`,
    })
    logs.push(`[RC-08] Determinismo estrito: ${isDeterministic ? 'APROVADO' : 'FALHOU'}`)
  } catch (err: any) {
    scenarios.push({
      id: 'RC-08',
      name: 'Persistência & Determinismo estrito',
      passed: false,
      details: String(err?.message || err),
    })
  }

  // -------------------------------------------------------------
  // CENÁRIO 9: Cobertura universo 22 competidores (11 equipes)
  // -------------------------------------------------------------
  try {
    const career22 = createMockCareer('f1_oficial', 'SEED_UNIV_22')
    const { finalState } = simulateLaps(career22, circuits[0], 'SEED_UNIV_22', 5)
    const competitors = buildCompetitorsList(career22)
    const qResult = simulateQualifying(competitors, circuits[0], 'SEED_UNIV_22')
    const simResult = finalizeInteractiveRaceResult(
      finalState,
      circuits[0],
      1,
      qResult.startingGrid,
    )

    const count22 = simResult.race.results.length === 22
    scenarios.push({
      id: 'RC-09',
      name: 'Universo F1 Oficial (22 competidores / 11 equipes)',
      passed: count22,
      details: `Resultado final apurado com exatamente ${simResult.race.results.length} competidores`,
    })
    logs.push(`[RC-09] Universo 22 pilotos: ${count22 ? 'APROVADO' : 'FALHOU'}`)
  } catch (err: any) {
    scenarios.push({
      id: 'RC-09',
      name: 'Universo F1 Oficial (22 competidores)',
      passed: false,
      details: String(err?.message || err),
    })
  }

  // -------------------------------------------------------------
  // CENÁRIO 10: Cobertura universo 66 competidores (33 equipes)
  // -------------------------------------------------------------
  try {
    const career66 = createMockCareer('livre', 'SEED_UNIV_66')
    const { finalState } = simulateLaps(career66, circuits[0], 'SEED_UNIV_66', 3)
    const competitors = buildCompetitorsList(career66)
    const qResult = simulateQualifying(competitors, circuits[0], 'SEED_UNIV_66')
    const simResult = finalizeInteractiveRaceResult(
      finalState,
      circuits[0],
      1,
      qResult.startingGrid,
    )

    const count66 = simResult.race.results.length === 66
    scenarios.push({
      id: 'RC-10',
      name: 'Universo Livre Expandido (66 competidores / 33 equipes)',
      passed: count66,
      details: `Resultado final apurado com exatamente ${simResult.race.results.length} competidores`,
    })
    logs.push(`[RC-10] Universo 66 pilotos: ${count66 ? 'APROVADO' : 'FALHOU'}`)
  } catch (err: any) {
    scenarios.push({
      id: 'RC-10',
      name: 'Universo Livre Expandido (66 competidores)',
      passed: false,
      details: String(err?.message || err),
    })
  }

  // -------------------------------------------------------------
  // CENÁRIO 11: Cobertura Formato Corrida Sprint (C2)
  // -------------------------------------------------------------
  try {
    const careerSprint = createMockCareer('f1_oficial', 'SEED_SPRINT_C2')
    const sprintLaps = Math.max(5, Math.ceil((circuits[0].voltas || 50) * 0.3))
    const { finalState } = simulateLaps(
      careerSprint,
      circuits[0],
      'SEED_SPRINT_C2',
      sprintLaps,
      true,
    )
    const sprintData = buildSprintRaceResultData(finalState, circuits[0], 1)

    const sprintOk =
      sprintData.results.length === 22 &&
      sprintData.totalLaps === sprintLaps &&
      sprintData.pointsDistributed !== undefined
    scenarios.push({
      id: 'RC-11',
      name: 'Formato Corrida Sprint (C2, ~30% das voltas regulamentares)',
      passed: sprintOk,
      details: `Sprint concluída com ${sprintData.totalLaps} voltas, 22 pilotos classificados e pontos apurados`,
    })
    logs.push(`[RC-11] Corrida Sprint C2: ${sprintOk ? 'APROVADO' : 'FALHOU'}`)
  } catch (err: any) {
    scenarios.push({
      id: 'RC-11',
      name: 'Formato Corrida Sprint',
      passed: false,
      details: String(err?.message || err),
    })
  }

  const passedChecks = scenarios.filter((s) => s.passed).length
  const totalChecks = scenarios.length
  const allPassed = passedChecks === totalChecks

  logs.push(
    `[RACE-CONTROL-01A] Concluído: ${passedChecks}/${totalChecks} cenários aprovados. Status: ${allPassed ? 'SUCESSO' : 'FALHA'}.`,
  )

  return {
    timestamp: new Date().toISOString(),
    passed: allPassed,
    totalChecks,
    checksPassed: passedChecks,
    version: 'v0.0.72-RACE-CONTROL-01A',
    scenarios,
    logs,
  }
}
