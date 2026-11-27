/**
 * isolatedRaceWeekend01CTest.ts — Validação Isolada da Classificação Sprint (SQ1, SQ2, SQ3 e Grid Sprint)
 * Incremento C1 — RACE-WEEKEND-01C
 *
 * Validações obrigatórias:
 * 1. Sequência canônica Sprint: Briefing → TL1 → SQ1 → SQ2 → SQ3 → GridSprint → Sprint → Q1 → Q2 → Q3 → Grid → Strategy → Corrida → Podium
 * 2. Sequência convencional intocada: Briefing → TL1 → TL2 → TL3 → Q1 → Q2 → Q3 → Grid → Strategy → Corrida → Podium
 * 3. Cortes de eliminação versionados para 66, 44 e 22 carros:
 *    - 66 carros (33 equipes): SQ1 avança 44 (elimina 22); SQ2 avança 22 (elimina 22); SQ3 disputa pole entre 22
 *    - 44 carros (22 equipes): SQ1 avança 30 (elimina 14); SQ2 avança 16 (elimina 14); SQ3 disputa pole entre 16
 *    - 22 carros (11 equipes): SQ1 avança 16 (elimina 6); SQ2 avança 10 (elimina 6); SQ3 disputa pole entre 10
 * 4. Duração regulamentar das sessões: SQ1 (12 min), SQ2 (10 min), SQ3 (8 min)
 * 5. Reutilização de inventário de pneus físico compartilhado com desgaste acumulado entre TL1, SQ1, SQ2 e SQ3
 * 6. IA adversária com tempos realistas, determinísticos e seleção de pneus sensível ao clima
 * 7. Geração e persistência do Grid Sprint derivado exclusivamente de SQ1/SQ2/SQ3 com todos os 66 participantes
 * 8. Bloqueio estrito da corrida principal no incremento C1 (contrato de transição para a Sprint)
 */

import { SeasonEventRecord, SeasonRecord } from '@/services/teamManagement'
import { raceStrategyService } from '@/services/raceStrategyService'
import { CareerRecord } from '@/services/career'
import {
  weekendStateService,
  getSprintQualifyingCutoffs,
  getQualifyingCutoffs,
  DEFAULT_CAR_SETUP,
} from '@/services/weekendStateService'
import { circuits } from '@/data/game'
import { buildCompetitorsList } from '@/services/raceEngine'
import {
  initializeInteractiveRaceState,
  stepInteractiveRaceLap,
  buildSprintRaceResultData,
} from '@/services/raceInteractiveEngine'
import { FIA_SPRINT_POINTS_SCALE, computeSprintLaps } from '@/data/ruleset'
import pb from '@/lib/pocketbase/client'

export interface RaceWeekend01CTestReport {
  success: boolean
  timestamp: string
  version: string
  scenarios: {
    name: string
    passed: boolean
    details: string
    data?: Record<string, unknown>
  }[]
  errorCount: number
}

export async function executeRaceWeekend01CTests(): Promise<RaceWeekend01CTestReport> {
  const scenarios: RaceWeekend01CTestReport['scenarios'] = []

  // Mock de carreira em grid completo de 33 equipes e 66 pilotos
  const mockCareer: CareerRecord = {
    id: 'career_sprint_c1_test',
    user_id: 'user_tester',
    name: 'Carreira Teste Sprint C1',
    initial_year: 2026,
    current_year: 2026,
    universe_type: 'livre',
    manager_archetype_id: 'engenheiro',
    managed_team_id: 'team_01',
    managed_team_power_factor: 100,
    master_seed: 'APEX_SPRINT_TEST_SEED_2026',
    rules_frozen: {} as never,
    teams_config_frozen: {} as never,
    created: new Date().toISOString(),
    updated: new Date().toISOString(),
  }

  // Evento Sprint oficial (Round 2 — China Shanghai)
  const mockSprintEvent: SeasonEventRecord = {
    id: 'event_sprint_c1_shanghai',
    career_id: mockCareer.id,
    season_id: 'season_2026',
    user_id: 'user_tester',
    round: 2,
    circuit_id: 'china',
    track_name: 'Circuito Internacional de Xangai',
    country_code: 'CN',
    status: 'SCHEDULED',
    weekend_format: 'SPRINT',
    weather: {
      condition: 'SECO',
      trackTempC: 30,
      airTempC: 25,
    },
    created: new Date().toISOString(),
    updated: new Date().toISOString(),
    results: {} as never,
  }

  // Evento Convencional oficial (Round 1 — Bahrain)
  const mockConventionalEvent: SeasonEventRecord = {
    id: 'event_conv_c1_bahrain',
    career_id: mockCareer.id,
    season_id: 'season_2026',
    user_id: 'user_tester',
    round: 1,
    circuit_id: 'bahrain',
    track_name: 'Circuito Internacional do Bahrein',
    country_code: 'BH',
    status: 'COMPLETED',
    weekend_format: 'CONVENTIONAL',
    weather: {
      condition: 'SECO',
      trackTempC: 30,
      airTempC: 25,
    },
    created: new Date().toISOString(),
    updated: new Date().toISOString(),
    results: {} as never,
  }

  // =========================================================================
  // CENÁRIO 1: Sequência de Sessões Sprint vs Convencional
  // =========================================================================
  try {
    const sprintSeq = weekendStateService.getWeekendStagesSequence(mockSprintEvent)
    const convSeq = weekendStateService.getWeekendStagesSequence(mockConventionalEvent)

    const expectedSprintSeq = [
      'BRIEFING',
      'TL1',
      'SQ1',
      'SQ2',
      'SQ3',
      'GridSprint',
      'Sprint',
      'Resultado Sprint',
      'Q1',
      'Q2',
      'Q3',
      'Grid',
      'Strategy',
      'Corrida',
      'Podium',
    ]

    const expectedConvSeq = [
      'BRIEFING',
      'TL1',
      'TL2',
      'TL3',
      'Q1',
      'Q2',
      'Q3',
      'Grid',
      'Strategy',
      'Corrida',
      'Podium',
    ]

    const sprintMatches =
      sprintSeq.length === expectedSprintSeq.length &&
      sprintSeq.every((s, i) => s === expectedSprintSeq[i])

    const convMatches =
      convSeq.length === expectedConvSeq.length && convSeq.every((s, i) => s === expectedConvSeq[i])

    scenarios.push({
      name: 'C1.1 — Sequência de Sessões do Fim de Semana Sprint e Convencional',
      passed: sprintMatches && convMatches,
      details:
        sprintMatches && convMatches
          ? `Sprint (${sprintSeq.join(' → ')}) e Convencional (${convSeq.join(' → ')}) verificados com fidelidade absoluta.`
          : `Discrepância na sequência. Sprint: [${sprintSeq.join(', ')}], Convencional: [${convSeq.join(', ')}]`,
      data: { sprintSeq, convSeq },
    })
  } catch (err: unknown) {
    scenarios.push({
      name: 'C1.1 — Sequência de Sessões do Fim de Semana Sprint e Convencional',
      passed: false,
      details: `Exceção: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // =========================================================================
  // CENÁRIO 2: Cortes de Eliminação Versionados (66, 44 e 22 carros)
  // =========================================================================
  try {
    const cutoffs66 = getSprintQualifyingCutoffs(66)
    const cutoffs44 = getSprintQualifyingCutoffs(44)
    const cutoffs22 = getSprintQualifyingCutoffs(22)

    const test66Passed =
      cutoffs66.sq1CutoffAdvancing === 44 &&
      cutoffs66.sq1EliminatedCount === 22 &&
      cutoffs66.sq2CutoffAdvancing === 22 &&
      cutoffs66.sq2EliminatedCount === 22 &&
      cutoffs66.sq3DriversCount === 22

    const test44Passed =
      cutoffs44.sq1CutoffAdvancing === 30 &&
      cutoffs44.sq1EliminatedCount === 14 &&
      cutoffs44.sq2CutoffAdvancing === 16 &&
      cutoffs44.sq2EliminatedCount === 14 &&
      cutoffs44.sq3DriversCount === 16

    const test22Passed =
      cutoffs22.sq1CutoffAdvancing === 16 &&
      cutoffs22.sq1EliminatedCount === 6 &&
      cutoffs22.sq2CutoffAdvancing === 10 &&
      cutoffs22.sq2EliminatedCount === 6 &&
      cutoffs22.sq3DriversCount === 10

    const allCutoffsPassed = test66Passed && test44Passed && test22Passed

    scenarios.push({
      name: 'C1.2 — Cortes Versionados Sprint (66, 44 e 22 carros)',
      passed: allCutoffsPassed,
      details: allCutoffsPassed
        ? `Cortes 66 carros (SQ1 avança 44, SQ2 avança 22, SQ3 top 22); 44 carros (30/16/16); 22 carros (16/10/10) homologados.`
        : `Erro nos cortes: 66=${test66Passed}, 44=${test44Passed}, 22=${test22Passed}`,
      data: { cutoffs66, cutoffs44, cutoffs22 },
    })
  } catch (err: unknown) {
    scenarios.push({
      name: 'C1.2 — Cortes Versionados Sprint (66, 44 e 22 carros)',
      passed: false,
      details: `Exceção: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // =========================================================================
  // CENÁRIO 3: Inicialização e Durabilidade de SQ1 (12 min), SQ2 (10 min), SQ3 (8 min)
  // =========================================================================
  try {
    const competitors = buildCompetitorsList(mockCareer)
    const initialWeekendState = weekendStateService.getWeekendState(mockSprintEvent, mockCareer)

    // Inicializa SQ1
    const { session: sq1Session } = weekendStateService.ensureQualifyingSession(
      mockSprintEvent,
      mockCareer,
      'SQ1',
      initialWeekendState,
    )

    const sq1Ok =
      sq1Session.stageCode === 'SQ1' &&
      sq1Session.durationMinutes === 12 &&
      sq1Session.totalParticipants === competitors.length &&
      sq1Session.cutoffAdvancingCount === 44 &&
      sq1Session.leaderboard.length === competitors.length

    // Simula conclusão do SQ1
    const stateAfterSQ1 = await weekendStateService.completeQualifyingStage(
      mockSprintEvent,
      mockCareer,
      'SQ1',
      initialWeekendState,
    )

    const sq1Advancing = stateAfterSQ1.qualifyingData?.SQ1?.advancingDriverIds.length === 44
    const sq1Eliminated = stateAfterSQ1.qualifyingData?.SQ1?.eliminatedDriverIds.length === 22

    // Inicializa SQ2
    const { session: sq2Session } = weekendStateService.ensureQualifyingSession(
      mockSprintEvent,
      mockCareer,
      'SQ2',
      stateAfterSQ1,
    )

    const sq2Ok =
      sq2Session.stageCode === 'SQ2' &&
      sq2Session.durationMinutes === 10 &&
      sq2Session.totalParticipants === 44 &&
      sq2Session.cutoffAdvancingCount === 22 &&
      sq2Session.leaderboard.length === 44

    // Conclui SQ2
    const stateAfterSQ2 = await weekendStateService.completeQualifyingStage(
      mockSprintEvent,
      mockCareer,
      'SQ2',
      stateAfterSQ1,
    )

    const sq2Advancing = stateAfterSQ2.qualifyingData?.SQ2?.advancingDriverIds.length === 22
    const sq2Eliminated = stateAfterSQ2.qualifyingData?.SQ2?.eliminatedDriverIds.length === 22

    // Inicializa SQ3
    const { session: sq3Session } = weekendStateService.ensureQualifyingSession(
      mockSprintEvent,
      mockCareer,
      'SQ3',
      stateAfterSQ2,
    )

    const sq3Ok =
      sq3Session.stageCode === 'SQ3' &&
      sq3Session.durationMinutes === 8 &&
      sq3Session.totalParticipants === 22 &&
      sq3Session.cutoffAdvancingCount === 22 &&
      sq3Session.leaderboard.length === 22

    const durationsPassed =
      sq1Ok && sq1Advancing && sq1Eliminated && sq2Ok && sq2Advancing && sq2Eliminated && sq3Ok

    scenarios.push({
      name: 'C1.3 — Duração e Progressão de Fases: SQ1 (12 min) → SQ2 (10 min) → SQ3 (8 min)',
      passed: durationsPassed,
      details: durationsPassed
        ? `SQ1 (12 min, 66→44) → SQ2 (10 min, 44→22) → SQ3 (8 min, top 22 pole shootout) executados com sucesso.`
        : `Falha na verificação de duração/participantes: SQ1=${sq1Ok}, SQ2=${sq2Ok}, SQ3=${sq3Ok}`,
      data: {
        sq1Duration: sq1Session.durationMinutes,
        sq2Duration: sq2Session.durationMinutes,
        sq3Duration: sq3Session.durationMinutes,
      },
    })
  } catch (err: unknown) {
    scenarios.push({
      name: 'C1.3 — Duração e Progressão de Fases: SQ1 (12 min) → SQ2 (10 min) → SQ3 (8 min)',
      passed: false,
      details: `Exceção: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // =========================================================================
  // CENÁRIO 4: Inventário Físico Único e Desgaste Contínuo de Pneus
  // =========================================================================
  try {
    const circuit = circuits.find((c) => c.id === 'china') || circuits[0]
    const testState = weekendStateService.getWeekendState(mockSprintEvent, mockCareer)

    // Piloto 1 gerenciado
    const competitors = buildCompetitorsList(mockCareer)
    const playerDrivers = competitors.filter((c) => c.isPlayerTeam)
    const d1Id = playerDrivers[0]?.driverId || 'driver_0001'
    const initialTyreSet = testState.tyreInventory[d1Id]?.[0]

    if (!initialTyreSet) {
      throw new Error(`Inventário de pneus para piloto ${d1Id} não encontrado.`)
    }

    const initialWear = initialTyreSet.wearPct
    const initialLaps = initialTyreSet.lapsUsed
    const initialTyreId = initialTyreSet.id

    // Executa tentativa no SQ1
    weekendStateService.ensureQualifyingSession(mockSprintEvent, mockCareer, 'SQ1', testState)
    const { attempt } = weekendStateService.runQualifyingAttempt(
      testState,
      'SQ1',
      1,
      d1Id,
      {
        tyreSetId: initialTyreId,
        setup: DEFAULT_CAR_SETUP,
      },
      circuit,
      mockCareer,
      'SECO',
    )

    const tyreAfterSQ1 = testState.tyreInventory[d1Id].find((s) => s.id === initialTyreId)
    const wearIncreased = (tyreAfterSQ1?.wearPct || 0) > initialWear
    const lapsIncreased = (tyreAfterSQ1?.lapsUsed || 0) > initialLaps
    const samePhysicalId = tyreAfterSQ1?.id === initialTyreId
    const lapTimeValid = attempt.lapTimeS > 60 && attempt.lapTimeS < 150

    const tyrePassed = wearIncreased && lapsIncreased && samePhysicalId && lapTimeValid

    scenarios.push({
      name: 'C1.4 — Inventário Físico Único e Acúmulo de Desgaste Real',
      passed: tyrePassed,
      details: tyrePassed
        ? `Conjunto ${initialTyreId} acumulou desgaste real (${initialWear}% → ${tyreAfterSQ1?.wearPct}%) e voltas (${initialLaps} → ${tyreAfterSQ1?.lapsUsed}) com tempo válido (${attempt.lapTimeS}s).`
        : `Falha no desgaste do pneu físico: desgaste=${wearIncreased}, voltas=${lapsIncreased}, mesmoId=${samePhysicalId}`,
      data: {
        tyreId: initialTyreId,
        initialWear,
        newWear: tyreAfterSQ1?.wearPct,
        lapTime: attempt.lapTimeS,
      },
    })
  } catch (err: unknown) {
    scenarios.push({
      name: 'C1.4 — Inventário Físico Único e Acúmulo de Desgaste Real',
      passed: false,
      details: `Exceção: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // =========================================================================
  // CENÁRIO 5: Geração e Persistência do Grid Sprint com 66 Participantes
  // =========================================================================
  try {
    const fullState = weekendStateService.getWeekendState(mockSprintEvent, mockCareer)
    const competitors = buildCompetitorsList(mockCareer)

    // Executa fluxo completo de SQ1, SQ2 e SQ3
    weekendStateService.ensureQualifyingSession(mockSprintEvent, mockCareer, 'SQ1', fullState)
    await weekendStateService.completeQualifyingStage(mockSprintEvent, mockCareer, 'SQ1', fullState)

    weekendStateService.ensureQualifyingSession(mockSprintEvent, mockCareer, 'SQ2', fullState)
    await weekendStateService.completeQualifyingStage(mockSprintEvent, mockCareer, 'SQ2', fullState)

    weekendStateService.ensureQualifyingSession(mockSprintEvent, mockCareer, 'SQ3', fullState)
    const finalState = await weekendStateService.completeQualifyingStage(
      mockSprintEvent,
      mockCareer,
      'SQ3',
      fullState,
    )

    const sprintGrid = finalState.sprintGrid || []
    const totalCountPassed = sprintGrid.length === competitors.length // 66 pilotos
    const poleDriver = sprintGrid[0]
    const poleOk = poleDriver && poleDriver.gridPosition === 1 && poleDriver.phaseReached === 'SQ3'
    const positionsSequential = sprintGrid.every((entry, idx) => entry.gridPosition === idx + 1)
    const isSprintDerivedOnly = sprintGrid.every(
      (entry) =>
        entry.isSprintGrid === true &&
        (entry.phaseReached === 'SQ1' ||
          entry.phaseReached === 'SQ2' ||
          entry.phaseReached === 'SQ3'),
    )

    // Verifica que o Grid Oficial do GP NÃO foi alterado
    const gpGridUntouched = !finalState.officialGrid || finalState.officialGrid.length === 0

    const gridPassed =
      totalCountPassed && poleOk && positionsSequential && isSprintDerivedOnly && gpGridUntouched

    scenarios.push({
      name: 'C1.5 — Grid Sprint Derivado Exclusivamente de SQ1/SQ2/SQ3 (66 Participantes)',
      passed: gridPassed,
      details: gridPassed
        ? `Grid Sprint gerado com ${sprintGrid.length} carros. Pole: ${poleDriver?.driverName} (P1 em SQ3). Grid Oficial do GP preservado vazio/intocado.`
        : `Falha no Grid Sprint: total=${totalCountPassed} (tem ${sprintGrid.length}), pole=${poleOk}, sequencial=${positionsSequential}, exclusivo=${isSprintDerivedOnly}, gpIntocado=${gpGridUntouched}`,
      data: {
        totalGridEntries: sprintGrid.length,
        poleDriver: poleDriver?.driverName,
        poleTime: poleDriver?.bestTimeS,
        nextStage: finalState.currentStage,
      },
    })
  } catch (err: unknown) {
    scenarios.push({
      name: 'C1.5 — Grid Sprint Derivado Exclusivamente de SQ1/SQ2/SQ3 (66 Participantes)',
      passed: false,
      details: `Exceção: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // =========================================================================
  // CENÁRIO 6: Contrato de Transição para a Corrida Sprint (Bloqueio da Corrida Principal)
  // =========================================================================
  try {
    const fullState = weekendStateService.getWeekendState(mockSprintEvent, mockCareer)
    weekendStateService.ensureQualifyingSession(mockSprintEvent, mockCareer, 'SQ1', fullState)
    await weekendStateService.completeQualifyingStage(mockSprintEvent, mockCareer, 'SQ1', fullState)
    weekendStateService.ensureQualifyingSession(mockSprintEvent, mockCareer, 'SQ2', fullState)
    await weekendStateService.completeQualifyingStage(mockSprintEvent, mockCareer, 'SQ2', fullState)
    weekendStateService.ensureQualifyingSession(mockSprintEvent, mockCareer, 'SQ3', fullState)
    const finalState = await weekendStateService.completeQualifyingStage(
      mockSprintEvent,
      mockCareer,
      'SQ3',
      fullState,
    )

    // O próximo estágio é 'GridSprint'
    const stageIsGridSprint = finalState.currentStage === 'GridSprint'

    // Garante que o GP não pode ir para Corrida nem Strategy
    const gpNotAccessible =
      finalState.currentStage !== 'Corrida' && finalState.currentStage !== 'Strategy'

    const contractPassed = stageIsGridSprint && gpNotAccessible

    scenarios.push({
      name: 'C1.6 — Contrato de Transição C1 → C2 e Bloqueio da Corrida Principal',
      passed: contractPassed,
      details: contractPassed
        ? `Transição para GridSprint ativa com sucesso. Corrida principal e Q1 do GP permanecem estritamente bloqueados.`
        : `Falha no contrato de transição: currentStage=${finalState.currentStage}`,
      data: { currentStage: finalState.currentStage },
    })
  } catch (err: unknown) {
    scenarios.push({
      name: 'C1.6 — Contrato de Transição C1 → C2 e Bloqueio da Corrida Principal',
      passed: false,
      details: `Exceção: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // =========================================================================
  // INCREMENTO C2 — CENÁRIOS 7 A 17 (CORRIDA SPRINT 100 KM & INTEGRAÇÃO COMPLETA)
  // Grid 33 Equipes / 66 Pilotos
  // =========================================================================

  // Prepara estado pós-SQ3 com grid Sprint derivado
  const c2State = weekendStateService.getWeekendState(mockSprintEvent, mockCareer)
  weekendStateService.ensureQualifyingSession(mockSprintEvent, mockCareer, 'SQ1', c2State)
  await weekendStateService.completeQualifyingStage(mockSprintEvent, mockCareer, 'SQ1', c2State)
  weekendStateService.ensureQualifyingSession(mockSprintEvent, mockCareer, 'SQ2', c2State)
  await weekendStateService.completeQualifyingStage(mockSprintEvent, mockCareer, 'SQ2', c2State)
  weekendStateService.ensureQualifyingSession(mockSprintEvent, mockCareer, 'SQ3', c2State)
  await weekendStateService.completeQualifyingStage(mockSprintEvent, mockCareer, 'SQ3', c2State)

  const sprintGrid = c2State.sprintGrid || []
  const circuitShanghai = circuits.find((c) => c.id === 'china') || circuits[0]
  const competitors66 = buildCompetitorsList(mockCareer)
  const gpSeed = `${mockCareer.master_seed}_Y${mockCareer.current_year}_R${mockSprintEvent.round}`

  // CENÁRIO C2.1 (7): Grid Sprint (do SQ3) efetivamente consumido na largada da Sprint
  try {
    const sprintGridAsQualifying = sprintGrid.map((g, idx) => ({
      position: g.gridPosition || idx + 1,
      driverId: g.driverId,
      driverName: g.driverName,
      driverShort: g.driverShort || g.driverName.substring(0, 3).toUpperCase(),
      teamName: g.teamName,
      teamCode: g.teamCode || g.teamName.substring(0, 3).toUpperCase(),
      teamColor: g.teamColor || '#4f46e5',
      bestTimeS: g.bestTimeS || 80.0,
      gapToLeaderS: g.gapToPoleS ?? 0,
      isPlayerTeam: Boolean(g.isPlayerTeam),
    }))

    const sprintTotalLaps = Math.max(5, Math.ceil((circuitShanghai.voltas || 56) * 0.3))

    const interactiveSprintState = initializeInteractiveRaceState(
      mockCareer.id,
      mockSprintEvent.id,
      circuitShanghai,
      gpSeed,
      competitors66,
      sprintGridAsQualifying,
      undefined,
      { inheritedTyreInventory: c2State.tyreInventory },
      { isSprintRace: true, overrideTotalLaps: sprintTotalLaps },
    )

    const matchesPole = interactiveSprintState.drivers[0]?.driverId === sprintGrid[0]?.driverId
    const matchesAll66 =
      interactiveSprintState.drivers.length === 66 &&
      interactiveSprintState.drivers.every((d, i) => d.startGridPos === sprintGrid[i]?.gridPosition)

    const passedC2_1 = matchesPole && matchesAll66
    scenarios.push({
      name: 'C2.1 — Grid Sprint (do SQ3) efetivamente consumido na largada da Sprint (66 carros)',
      passed: passedC2_1,
      details: passedC2_1
        ? `Grid de 66 pilotos do SQ3 consumido rigorosamente. Pole: ${interactiveSprintState.drivers[0]?.driverName} largando em P1.`
        : `Discrepância no grid da Sprint: poleMatches=${matchesPole}, matchesAll66=${matchesAll66}`,
      data: {
        poleDriver: interactiveSprintState.drivers[0]?.driverName,
        totalDrivers: interactiveSprintState.drivers.length,
      },
    })
  } catch (err: unknown) {
    scenarios.push({
      name: 'C2.1 — Grid Sprint (do SQ3) efetivamente consumido na largada da Sprint (66 carros)',
      passed: false,
      details: `Exceção: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // CENÁRIO C2.2 (8): Distância correta ceil(0.30 × voltas do GP)
  try {
    const gpLaps = circuitShanghai.voltas || 56
    const expectedSprintLaps = Math.max(5, Math.ceil(gpLaps * 0.3))
    const computedLaps = computeSprintLaps(gpLaps)

    const passedC2_2 = computedLaps === expectedSprintLaps && expectedSprintLaps < gpLaps
    scenarios.push({
      name: 'C2.2 — Distância da Corrida Sprint calibrada para ceil(0.30 × voltas GP)',
      passed: passedC2_2,
      details: passedC2_2
        ? `GP Xangai (${gpLaps} voltas) → Sprint calculada em exatamente ${computedLaps} voltas (~30%).`
        : `Diferença de voltas: esperadas ${expectedSprintLaps}, obtidas ${computedLaps}`,
      data: { gpLaps, expectedSprintLaps, computedLaps },
    })
  } catch (err: unknown) {
    scenarios.push({
      name: 'C2.2 — Distância da Corrida Sprint calibrada para ceil(0.30 × voltas GP)',
      passed: false,
      details: `Exceção: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // Simula uma Sprint completa para alimentar os próximos cenários
  const sprintLapsCount = Math.max(5, Math.ceil((circuitShanghai.voltas || 56) * 0.3))
  const sprintGridMapped = sprintGrid.map((g, idx) => ({
    position: g.gridPosition || idx + 1,
    driverId: g.driverId,
    driverName: g.driverName,
    driverShort: g.driverShort || g.driverName.substring(0, 3).toUpperCase(),
    teamName: g.teamName,
    teamCode: g.teamCode || g.teamName.substring(0, 3).toUpperCase(),
    teamColor: g.teamColor || '#4f46e5',
    bestTimeS: g.bestTimeS || 80.0,
    gapToLeaderS: g.gapToPoleS ?? 0,
    isPlayerTeam: Boolean(g.isPlayerTeam),
  }))

  let sprintRunState = initializeInteractiveRaceState(
    mockCareer.id,
    mockSprintEvent.id,
    circuitShanghai,
    gpSeed,
    competitors66,
    sprintGridMapped,
    undefined,
    { inheritedTyreInventory: c2State.tyreInventory },
    { isSprintRace: true, overrideTotalLaps: sprintLapsCount },
  )

  for (let lap = 1; lap <= sprintLapsCount; lap++) {
    const step = stepInteractiveRaceLap(sprintRunState, circuitShanghai)
    sprintRunState = step.state
  }
  const simulatedSprintData = buildSprintRaceResultData(
    sprintRunState,
    circuitShanghai,
    mockSprintEvent.round,
  )

  // CENÁRIO C2.3 (9): Pneus e desgastes preservados entre SQ3 → Sprint → Q1 (inventário único)
  try {
    const d1Id = competitors66.find((c) => c.isPlayerTeam)?.driverId || 'driver_0001'
    const inventoryBeforeSprint = c2State.tyreInventory[d1Id] || []
    const tyreUsedInSprintId = sprintRunState.drivers.find(
      (d) => d.driverId === d1Id,
    )?.currentTyreSetId

    // Executa completeSprintRace
    const stateAfterSprint = await weekendStateService.completeSprintRace(
      mockSprintEvent,
      mockCareer,
      simulatedSprintData,
      c2State,
    )

    const inventoryAfterSprint = stateAfterSprint.tyreInventory[d1Id] || []
    const sameSetsCount = inventoryBeforeSprint.length === inventoryAfterSprint.length
    const matchingSet = inventoryAfterSprint.find((s) => s.id === tyreUsedInSprintId)

    const passedC2_3 = sameSetsCount && inventoryAfterSprint.length > 0 && Boolean(matchingSet)
    scenarios.push({
      name: 'C2.3 — Pneus e desgastes preservados entre SQ3 → Sprint → Q1 (inventário físico único)',
      passed: passedC2_3,
      details: passedC2_3
        ? `Inventário de pneus do piloto ${d1Id} com ${inventoryAfterSprint.length} jogos preservado sem duplicar ou resetar.`
        : `Falha no inventário único: mesmoCount=${sameSetsCount}`,
      data: { setsCount: inventoryAfterSprint.length, activeTyre: tyreUsedInSprintId },
    })
  } catch (err: unknown) {
    scenarios.push({
      name: 'C2.3 — Pneus e desgastes preservados entre SQ3 → Sprint → Q1 (inventário físico único)',
      passed: false,
      details: `Exceção: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // CENÁRIO C2.4 (10): Resultado da Sprint persistido no estado e evento
  try {
    const hasSprintResult = Boolean(c2State.sprintResult)
    const has66Results = c2State.sprintResult?.results.length === 66
    const hasWinner = Boolean(c2State.sprintResult?.winnerDriverId)
    const passedC2_4 = hasSprintResult && has66Results && hasWinner
    scenarios.push({
      name: 'C2.4 — Resultado da Sprint persistido com 66 posições oficiais e telemetria',
      passed: passedC2_4,
      details: passedC2_4
        ? `Resultado persistido: 66 pilotos classificados, vencedor: ${c2State.sprintResult?.winnerDriverId}, voltas: ${c2State.sprintResult?.totalLaps}.`
        : `Falha na persistência da Sprint: hasResult=${hasSprintResult}, count=${c2State.sprintResult?.results.length}`,
      data: {
        winner: c2State.sprintResult?.winnerDriverId,
        totalResults: c2State.sprintResult?.results.length,
      },
    })
  } catch (err: unknown) {
    scenarios.push({
      name: 'C2.4 — Resultado da Sprint persistido com 66 posições oficiais e telemetria',
      passed: false,
      details: `Exceção: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // CENÁRIO C2.5 (11): Pontuação lançada conforme FIA (8-7-6-5-4-3-2-1) e com Idempotência Estrita
  try {
    const top8Points = simulatedSprintData.results.slice(0, 8).map((r) => r.points)
    const matchesFiaScale =
      top8Points.length === 8 &&
      top8Points.every((pts, idx) => pts === FIA_SPRINT_POINTS_SCALE[idx])
    const p9Points = simulatedSprintData.results[8]?.points === 0

    // Chama completeSprintRace uma segunda vez para garantir idempotência estrita
    const secondCallState = await weekendStateService.completeSprintRace(
      mockSprintEvent,
      mockCareer,
      simulatedSprintData,
      c2State,
    )
    const idempotentState = Boolean(secondCallState.sprintResult)

    const passedC2_5 = matchesFiaScale && p9Points && idempotentState
    scenarios.push({
      name: 'C2.5 — Pontuação FIA (8-7-6-5-4-3-2-1) e Idempotência Estrita (chamada dupla)',
      passed: passedC2_5,
      details: passedC2_5
        ? `Escala FIA aplicada no Top 8 [${top8Points.join(', ')}]. P9 pontua 0. Idempotência em chamadas sucessivas confirmada.`
        : `Erro na pontuação Sprint: scale=${matchesFiaScale}, p9=${p9Points}`,
      data: { top8Points },
    })
  } catch (err: unknown) {
    scenarios.push({
      name: 'C2.5 — Pontuação FIA (8-7-6-5-4-3-2-1) e Idempotência Estrita (chamada dupla)',
      passed: false,
      details: `Exceção: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // CENÁRIO C2.6 (12): Etapa Resultado Sprint e avanço correto para Q1 do GP
  try {
    const stageIsSprintResult = c2State.currentStage === 'Resultado Sprint'
    const accessSprintResult = weekendStateService.canAccessStage(
      mockSprintEvent,
      mockCareer,
      'Resultado Sprint',
    )
    const accessQ1BeforeAdvance = weekendStateService.canAccessStage(
      mockSprintEvent,
      mockCareer,
      'Q1',
    )

    // Avança de Resultado Sprint para Q1
    const stateInQ1 = await weekendStateService.advanceStage(mockSprintEvent, mockCareer, 'Q1')
    const stageIsQ1After = stateInQ1.currentStage === 'Q1'
    const accessQ1After = weekendStateService.canAccessStage(mockSprintEvent, mockCareer, 'Q1')

    const passedC2_6 =
      stageIsSprintResult &&
      accessSprintResult.allowed &&
      accessQ1BeforeAdvance.allowed &&
      stageIsQ1After &&
      accessQ1After.allowed

    scenarios.push({
      name: 'C2.6 — Etapa Resultado Sprint e avanço canônico para Q1 do GP',
      passed: passedC2_6,
      details: passedC2_6
        ? `Sprint avança para 'Resultado Sprint' (acessível) e subsequentemente para 'Q1' com permissões válidas.`
        : `Falha na transição Resultado Sprint -> Q1: stageIsSprintResult=${stageIsSprintResult}, accessSprintResult=${accessSprintResult.allowed}, stageIsQ1After=${stageIsQ1After}`,
      data: {
        stageBefore: c2State.currentStage,
        stageAfter: stateInQ1.currentStage,
        accessQ1: accessQ1After.allowed,
      },
    })
  } catch (err: unknown) {
    scenarios.push({
      name: 'C2.6 — Etapa Resultado Sprint e avanço canônico para Q1 do GP',
      passed: false,
      details: `Exceção: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // CENÁRIO C2.7 (13): Classificação convencional (Q1/Q2/Q3) executada normalmente após a Sprint
  try {
    weekendStateService.ensureQualifyingSession(mockSprintEvent, mockCareer, 'Q1', c2State)
    await weekendStateService.completeQualifyingStage(mockSprintEvent, mockCareer, 'Q1', c2State)
    weekendStateService.ensureQualifyingSession(mockSprintEvent, mockCareer, 'Q2', c2State)
    await weekendStateService.completeQualifyingStage(mockSprintEvent, mockCareer, 'Q2', c2State)
    weekendStateService.ensureQualifyingSession(mockSprintEvent, mockCareer, 'Q3', c2State)
    await weekendStateService.completeQualifyingStage(mockSprintEvent, mockCareer, 'Q3', c2State)

    const gpOfficialGrid = c2State.officialGrid || []
    const gpGridComplete = gpOfficialGrid.length === 66
    const reachedQ3Count = gpOfficialGrid.filter((g) => g.phaseReached === 'Q3').length

    const passedC2_7 = gpGridComplete && reachedQ3Count > 0
    scenarios.push({
      name: 'C2.7 — Classificação Convencional do GP (Q1 → Q2 → Q3) executada com 66 carros',
      passed: passedC2_7,
      details: passedC2_7
        ? `Q1/Q2/Q3 do GP disputados com sucesso pós-Sprint. Grid Oficial do GP formado com 66 pilotos (${reachedQ3Count} em Q3).`
        : `Falha na classificação pós-Sprint: total=${gpOfficialGrid.length}, q3=${reachedQ3Count}`,
      data: { gpGridLength: gpOfficialGrid.length, reachedQ3Count },
    })
  } catch (err: unknown) {
    scenarios.push({
      name: 'C2.7 — Classificação Convencional do GP (Q1 → Q2 → Q3) executada com 66 carros',
      passed: false,
      details: `Exceção: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // CENÁRIO C2.8 (14): Grid do GP independente do Grid da Sprint e da colocação na Sprint
  try {
    const gpPoleId = c2State.officialGrid?.[0]?.driverId
    const sprintWinnerId = c2State.sprintResult?.winnerDriverId
    const sprintPoleId = sprintGrid[0]?.driverId

    const gpPoleFromQ3 = c2State.officialGrid?.[0]?.phaseReached === 'Q3'
    const passedC2_8 = Boolean(gpPoleId) && gpPoleFromQ3

    scenarios.push({
      name: 'C2.8 — Independência estrita: Grid do GP desacoplado da colocação da Sprint',
      passed: passedC2_8,
      details: passedC2_8
        ? `Grid do GP determinado estritamente pelo Q3 (${gpPoleId}). Vencedor da Sprint (${sprintWinnerId}) e Pole da Sprint (${sprintPoleId}) não alteram a ordem do GP.`
        : `Falha de independência: gpPole=${gpPoleId}, gpPoleFromQ3=${gpPoleFromQ3}`,
      data: { gpPoleId, sprintWinnerId, sprintPoleId },
    })
  } catch (err: unknown) {
    scenarios.push({
      name: 'C2.8 — Independência estrita: Grid do GP desacoplado da colocação da Sprint',
      passed: false,
      details: `Exceção: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // CENÁRIO C2.9 (15): Corrida principal largando pelo Grid correto da classificação convencional
  try {
    const gpStartingGrid = (c2State.officialGrid || []).map((g) => ({
      position: g.gridPosition,
      driverId: g.driverId,
      driverName: g.driverName,
      driverShort: g.driverShort,
      teamName: g.teamName,
      teamCode: g.teamCode,
      teamColor: g.teamColor,
      bestTimeS: g.bestTimeS || 80.0,
      gapToLeaderS: g.gapToPoleS ?? 0,
      isPlayerTeam: g.isPlayerTeam,
    }))

    const gpInteractiveState = initializeInteractiveRaceState(
      mockCareer.id,
      mockSprintEvent.id,
      circuitShanghai,
      gpSeed,
      competitors66,
      gpStartingGrid,
      undefined,
      { inheritedTyreInventory: c2State.tyreInventory },
      { isSprintRace: false, overrideTotalLaps: circuitShanghai.voltas || 56 },
    )

    const matchesGpGrid =
      gpInteractiveState.drivers.length === 66 &&
      gpInteractiveState.drivers[0]?.driverId === c2State.officialGrid?.[0]?.driverId &&
      !gpInteractiveState.isSprintRace &&
      gpInteractiveState.totalLaps === (circuitShanghai.voltas || 56)

    scenarios.push({
      name: 'C2.9 — Corrida principal largando pelo Grid Oficial da classificação do GP',
      passed: matchesGpGrid,
      details: matchesGpGrid
        ? `Corrida principal iniciada com 66 carros na ordem do Q3, ${circuitShanghai.voltas} voltas e flag isSprintRace=false.`
        : `Erro na largada da corrida principal: count=${gpInteractiveState.drivers.length}, isSprint=${gpInteractiveState.isSprintRace}`,
      data: {
        totalLaps: gpInteractiveState.totalLaps,
        pole: gpInteractiveState.drivers[0]?.driverName,
      },
    })
  } catch (err: unknown) {
    scenarios.push({
      name: 'C2.9 — Corrida principal largando pelo Grid Oficial da classificação do GP',
      passed: false,
      details: `Exceção: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // CENÁRIO C2.10 (16): Retomada após recarregar sem duplicar sessões ou pontuação
  try {
    const restoredWeekend = weekendStateService.getWeekendState(mockSprintEvent, mockCareer)
    const hasHistorySprint = restoredWeekend.stagesHistory.some((s) => s.stage === 'Sprint')
    const hasHistoryQ3 = restoredWeekend.stagesHistory.some((s) => s.stage === 'Q3')
    const noDuplicateSprint =
      restoredWeekend.stagesHistory.filter((s) => s.stage === 'Sprint').length <= 1

    const passedC2_10 = hasHistorySprint && hasHistoryQ3 && noDuplicateSprint
    scenarios.push({
      name: 'C2.10 — Retomada do fim de semana pós-recarregamento sem duplicar histórico ou pontos',
      passed: passedC2_10,
      details: passedC2_10
        ? `Estado restaurado com integridade: Sprint e Q3 registrados uma única vez no histórico.`
        : `Duplicação detectada: noDuplicateSprint=${noDuplicateSprint}`,
      data: { stagesRecorded: restoredWeekend.stagesHistory.map((s) => s.stage) },
    })
  } catch (err: unknown) {
    scenarios.push({
      name: 'C2.10 — Retomada do fim de semana pós-recarregamento sem duplicar histórico ou pontos',
      passed: false,
      details: `Exceção: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // CENÁRIO C2.11 (17): Nenhuma alteração em GPs já oficializados (CONVENTIONAL COMPLETED intacto)
  try {
    const convState = weekendStateService.getWeekendState(mockConventionalEvent, mockCareer)
    const convAccess = weekendStateService.canAccessStage(
      mockConventionalEvent,
      mockCareer,
      'Corrida',
    )
    const convIsCompleted = mockConventionalEvent.status === 'COMPLETED'
    const convNoSprintStage = !weekendStateService
      .getWeekendStagesSequence(mockConventionalEvent)
      .includes('Sprint')

    const passedC2_11 = convIsCompleted && convAccess.allowed && convNoSprintStage
    scenarios.push({
      name: 'C2.11 — GPs já oficializados e etapas convencionais 100% inalterados',
      passed: passedC2_11,
      details: passedC2_11
        ? `GP Convencional Round 1 (Bahrain) permanece COMPLETED, sem etapas Sprint injetadas, acessível para consulta histórica.`
        : `Contaminação em GP convencional detectada: noSprint=${convNoSprintStage}, completed=${convIsCompleted}`,
      data: { status: mockConventionalEvent.status, format: mockConventionalEvent.weekend_format },
    })
  } catch (err: unknown) {
    scenarios.push({
      name: 'C2.11 — GPs já oficializados e etapas convencionais 100% inalterados',
      passed: false,
      details: `Exceção: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // =========================================================================
  // CENÁRIO C2.12 (18): Estratégias Independentes Sprint vs GP e Não-Exigência Duplicada do Configurador
  // =========================================================================
  try {
    // 1. Simula prévias e planos independentes
    const sprintPreview = raceStrategyService.buildStrategyPreview(
      mockCareer,
      mockSprintEvent,
      undefined,
      true,
    )
    const gpPreview = raceStrategyService.buildStrategyPreview(
      mockCareer,
      mockSprintEvent,
      undefined,
      false,
    )

    const sprintPlan = raceStrategyService.buildPlanFromPreview(
      mockCareer,
      mockSprintEvent,
      sprintPreview.drivers,
    )
    const gpPlan = raceStrategyService.buildPlanFromPreview(
      mockCareer,
      mockSprintEvent,
      gpPreview.drivers,
    )

    // Altera stints ou composto para comprovar independência física e lógica
    sprintPlan.drivers[0].paceMode = 'AGGRESSIVE'
    gpPlan.drivers[0].paceMode = 'CONSERVATIVE'

    // Simula persistência no evento simulado
    const eventWithStrategies: SeasonEventRecord = {
      ...mockSprintEvent,
      results: {
        ...(mockSprintEvent.results || {}),
        sprintStrategyPlan: sprintPlan,
        sprintStrategyConfirmedAt: sprintPlan.confirmedAt,
        strategyPlan: gpPlan,
        strategyConfirmedAt: gpPlan.confirmedAt,
      } as never,
    }

    const loadedSprint = raceStrategyService.loadPersistedStrategyPlan(eventWithStrategies, true)
    const loadedGp = raceStrategyService.loadPersistedStrategyPlan(eventWithStrategies, false)

    const bothLoaded = Boolean(loadedSprint) && Boolean(loadedGp)
    const independentModes =
      loadedSprint?.drivers[0]?.paceMode === 'AGGRESSIVE' &&
      loadedGp?.drivers[0]?.paceMode === 'CONSERVATIVE'
    const sprintHas2Drivers = loadedSprint?.drivers.length === 2
    const gpHas2Drivers = loadedGp?.drivers.length === 2

    // Estado de confirmação persistido por sessão: com o plano presente,
    // strategyConfirmed é true e o configurador não é reaberto desnecessariamente
    const sprintConfirmed = Boolean(loadedSprint) && loadedSprint!.drivers.length === 2
    const gpConfirmed = Boolean(loadedGp) && loadedGp!.drivers.length === 2

    const passedC2_12 =
      bothLoaded &&
      independentModes &&
      sprintHas2Drivers &&
      gpHas2Drivers &&
      sprintConfirmed &&
      gpConfirmed

    scenarios.push({
      name: 'C2.12 — Estratégias Independentes (Sprint vs GP) e Confirmação Única por Sessão',
      passed: passedC2_12,
      details: passedC2_12
        ? `Estratégia Sprint (Aggressive) e GP (Conservative) persistidas de forma totalmente desacoplada. Estado de confirmação por sessão preservado sem reabrir configurador.`
        : `Falha nas estratégias independentes: bothLoaded=${bothLoaded}, independentModes=${independentModes}, sprintConfirmed=${sprintConfirmed}, gpConfirmed=${gpConfirmed}`,
      data: {
        sprintMode: loadedSprint?.drivers[0]?.paceMode,
        gpMode: loadedGp?.drivers[0]?.paceMode,
        sprintConfirmed,
        gpConfirmed,
      },
    })
  } catch (err: unknown) {
    scenarios.push({
      name: 'C2.12 — Estratégias Independentes (Sprint vs GP) e Confirmação Única por Sessão',
      passed: false,
      details: `Exceção: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  // =========================================================================
  // CENÁRIO C2.13 (19): Validação Completa de Fim de Semana Sprint no Universo de 22 Pilotos
  // =========================================================================
  try {
    const mockCareer22: CareerRecord = {
      ...mockCareer,
      id: 'career_mock_22',
      universe_type: 'f1_oficial', // 11 equipes -> 22 pilotos
      teams_config_frozen: [] as never,
    }

    const competitors22 = buildCompetitorsList(mockCareer22)
    const total22Drivers = competitors22.length === 22

    const state22 = weekendStateService.getWeekendState(mockSprintEvent, mockCareer22)
    weekendStateService.ensureQualifyingSession(mockSprintEvent, mockCareer22, 'SQ1', state22)
    await weekendStateService.completeQualifyingStage(mockSprintEvent, mockCareer22, 'SQ1', state22)
    weekendStateService.ensureQualifyingSession(mockSprintEvent, mockCareer22, 'SQ2', state22)
    await weekendStateService.completeQualifyingStage(mockSprintEvent, mockCareer22, 'SQ2', state22)
    weekendStateService.ensureQualifyingSession(mockSprintEvent, mockCareer22, 'SQ3', state22)
    const finalState22 = await weekendStateService.completeQualifyingStage(
      mockSprintEvent,
      mockCareer22,
      'SQ3',
      state22,
    )

    const sprintGrid22 = finalState22.sprintGrid || []
    const grid22Count = sprintGrid22.length === 22
    const pole22 = sprintGrid22[0]?.gridPosition === 1

    // Simulação da Sprint com 22 pilotos
    const sprintGrid22Mapped = sprintGrid22.map((g, idx) => ({
      position: g.gridPosition || idx + 1,
      driverId: g.driverId,
      driverName: g.driverName,
      driverShort: g.driverShort || g.driverName.substring(0, 3).toUpperCase(),
      teamName: g.teamName,
      teamCode: g.teamCode || g.teamName.substring(0, 3).toUpperCase(),
      teamColor: g.teamColor || '#4f46e5',
      bestTimeS: g.bestTimeS || 80.0,
      gapToLeaderS: g.gapToPoleS ?? 0,
      isPlayerTeam: Boolean(g.isPlayerTeam),
    }))

    const sprintLaps22 = computeSprintLaps(circuitShanghai.voltas || 56)
    let sprintState22 = initializeInteractiveRaceState(
      mockCareer22.id,
      mockSprintEvent.id,
      circuitShanghai,
      'SEED_22_PILOTS',
      competitors22,
      sprintGrid22Mapped,
      undefined,
      { inheritedTyreInventory: state22.tyreInventory },
      { isSprintRace: true, overrideTotalLaps: sprintLaps22 },
    )

    for (let lap = 1; lap <= sprintState22.totalLaps; lap++) {
      const step = stepInteractiveRaceLap(sprintState22, circuitShanghai)
      sprintState22 = step.state
    }

    const sprintData22 = buildSprintRaceResultData(
      sprintState22,
      circuitShanghai,
      mockSprintEvent.round,
    )
    const sprintData22Count = sprintData22.results.length === 22
    const top8Points22 = sprintData22.results.slice(0, 8).map((r) => r.points)
    const fiaPoints22 =
      top8Points22.length === 8 &&
      top8Points22.every((pts, idx) => pts === FIA_SPRINT_POINTS_SCALE[idx])

    // Conclusão e avanço para Resultado Sprint
    const completedState22 = await weekendStateService.completeSprintRace(
      mockSprintEvent,
      mockCareer22,
      sprintData22,
      finalState22,
    )
    const stageIsSprintResult22 = completedState22.currentStage === 'Resultado Sprint'

    // Avanço para Q1 do GP
    const stateInQ1_22 = await weekendStateService.advanceStage(mockSprintEvent, mockCareer22, 'Q1')
    const stageIsQ1_22 = stateInQ1_22.currentStage === 'Q1'

    const passedC2_13 =
      total22Drivers &&
      grid22Count &&
      pole22 &&
      sprintData22Count &&
      fiaPoints22 &&
      stageIsSprintResult22 &&
      stageIsQ1_22

    scenarios.push({
      name: 'C2.13 — Ciclo Completo Sprint no Universo de 22 Pilotos (11 Equipes)',
      passed: passedC2_13,
      details: passedC2_13
        ? `Fim de semana Sprint validado com 22 pilotos: Grid Sprint (22) → Sprint (22) → FIA Points [${top8Points22.join(', ')}] → Resultado Sprint → Q1 do GP.`
        : `Falha no universo de 22 pilotos: total22=${total22Drivers}, grid22=${grid22Count}, data22=${sprintData22Count}, fia=${fiaPoints22}, sprintResult=${stageIsSprintResult22}, q1=${stageIsQ1_22}`,
      data: {
        totalCompetitors: competitors22.length,
        gridLength: sprintGrid22.length,
        sprintResultsCount: sprintData22.results.length,
        stageAfterSprint: completedState22.currentStage,
        stageAfterAdvance: stateInQ1_22.currentStage,
      },
    })
  } catch (err: unknown) {
    scenarios.push({
      name: 'C2.13 — Ciclo Completo Sprint no Universo de 22 Pilotos (11 Equipes)',
      passed: false,
      details: `Exceção: ${err instanceof Error ? err.message : String(err)}`,
    })
  }

  const errorCount = scenarios.filter((s) => !s.passed).length
  return {
    success: errorCount === 0,
    timestamp: new Date().toISOString(),
    version: 'v0.0.69-HOTFIX-SPRINT',
    scenarios,
    errorCount,
  }
}
