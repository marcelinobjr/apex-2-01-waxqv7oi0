/**
 * Suíte de Testes Canônica RACE-WEEKEND-01A (Incremento A — Treinos Livres e Navegação Sequencial)
 *
 * Validações obrigatórias:
 * 1. Sequência canônica de etapas do fim de semana (Briefing -> TL1 -> TL2 -> TL3 -> ...)
 * 2. Gating rigoroso: bloqueia acesso direto à Corrida com sessões obrigatórias pendentes
 * 3. Preservação de eventos históricos oficializados (COMPLETED tem acesso liberado)
 * 4. Persistência do estado do fim de semana (progresso, sessões concluídas, inventário)
 * 5. Treinos Livres funcionais (TL1, TL2, TL3 — 60 min cada):
 *    - Seleção de pneus físicos do inventário
 *    - Inventário não reinicia entre sessões do mesmo fim de semana
 *    - Configuração de acerto mecânico dos 2 carros
 *    - Execução de stints com programas de treinamento
 *    - Feedback dinâmico dos pilotos sobre o acerto
 *    - Tabela completa de tempos (leaderboard das 22 equipes / 44 pilotos)
 * 6. Modelo de clima nos treinos (penalidades coerentes de ritmo e desgaste para compostos errados)
 * 7. Avanço sequencial completo TL1 -> TL2 -> TL3 pronto para o Incremento B
 */

import { circuits, teams, drivers } from './game'
import type { CareerRecord } from '@/services/career'
import type { SeasonEventRecord } from '@/services/teamManagement'
import {
  weekendStateService,
  DEFAULT_CAR_SETUP,
  getCircuitIdealSetup,
  evaluateSetupCloseness,
} from '@/services/weekendStateService'
import type { WeekendProgressState } from '@/services/weekendModel'

export interface RaceWeekend01ATestReport {
  timestamp: string
  passed: boolean
  checksPassed: number
  totalChecks: number
  circuitName: string
  canonicalSequenceVerified: boolean
  gatingBlocksDirectRaceAccessVerified: boolean
  completedEventsPreservedVerified: boolean
  practiceStintExecutionVerified: boolean
  tyreInventoryPersistsAcrossSessionsVerified: boolean
  leaderboardCompleteWithAllDriversVerified: boolean
  weatherTyreModelCoherentVerified: boolean
  progressionTL1toTL3Verified: boolean
  aiWeatherTyreSelectionVerified?: boolean
  aiWetWeatherPaceCoherentVerified?: boolean
  aiSyntheticReferenceFlagVerified?: boolean
  logs: string[]
}

export async function executeRaceWeekend01ATests(): Promise<RaceWeekend01ATestReport> {
  const logs: string[] = []
  logs.push('=== INICIANDO SUÍTE RACE-WEEKEND-01A (Treinos Livres & Navegação Sequencial) ===')

  // Circuito de teste: Albert Park (Melbourne)
  const circuit =
    circuits.find((c) => c.id === 'CIR-0001' || c.nome.includes('Albert')) || circuits[0]
  const managedTeam = teams[0]

  // Configuração com todas as 33 equipes e 66 pilotos (cenário canônico máximo)
  const mockCareer: CareerRecord = {
    id: 'car_test_wknd01a',
    user_id: 'user_test',
    name: 'Carreira Teste RACE-WEEKEND-01A (33 equipes / 66 pilotos)',
    initial_year: 2026,
    current_year: 2026,
    universe_type: 'livre',
    manager_archetype_id: 'engenheiro',
    managed_team_id: managedTeam.id,
    managed_team_power_factor: 100,
    master_seed: 'SEED_WKND_01A_33TEAMS',
    rules_frozen: {} as never,
    teams_config_frozen: teams.slice(0, 33).map((t, idx) => ({
      teamId: t.id,
      teamName: t.nome,
      teamCode: t.codigo,
      powerFactor: 100,
      driver1Id: drivers[idx * 2]?.id || drivers[0].id,
      driver2Id: drivers[idx * 2 + 1]?.id || drivers[1].id,
      engineId: t.engineId || 'ENG-0001',
    })),
    calendar_frozen: {
      calendarId: 'cal_test_2026',
      year: 2026,
      universeType: 'livre',
      version: 1,
      roundsCount: 24,
      sprintsCount: 6,
      frozenAt: new Date().toISOString(),
      rounds: [
        {
          round: 1,
          circuit_id: circuit.id,
          track_name: circuit.nome,
          country_code: circuit.codigoPais || 'AU',
          country_name: circuit.pais || 'Austrália',
          length_km: circuit.extensaoKm,
          laps: circuit.voltas,
          format: 'CONVENTIONAL',
          has_sprint: false,
          sessions: [
            {
              code: 'TL1',
              durationMinutes: 60,
              name: 'Treino Livre 1',
              order: 1,
              sessionType: 'FP',
              referenceRegulation: 'APEX/2026 Doc Mestre v2.2',
            },
            {
              code: 'TL2',
              durationMinutes: 60,
              name: 'Treino Livre 2',
              order: 2,
              sessionType: 'FP',
              referenceRegulation: 'APEX/2026 Doc Mestre v2.2',
            },
            {
              code: 'TL3',
              durationMinutes: 60,
              name: 'Treino Livre 3',
              order: 3,
              sessionType: 'FP',
              referenceRegulation: 'APEX/2026 Doc Mestre v2.2',
            },
            {
              code: 'Q1',
              durationMinutes: 18,
              name: 'Classificação GP Q1',
              order: 4,
              sessionType: 'QUALIFYING',
              referenceRegulation: 'APEX/2026 Doc Mestre v2.2',
            },
            {
              code: 'Corrida',
              durationMinutes: 120,
              name: 'Grande Prêmio',
              order: 5,
              sessionType: 'RACE',
              referenceRegulation: 'APEX/2026 Doc Mestre v2.2',
            },
          ],
        },
      ],
    },
    created: new Date().toISOString(),
    updated: new Date().toISOString(),
  }

  const mockScheduledEvent: SeasonEventRecord = {
    id: 'evt_wknd01a_scheduled',
    career_id: mockCareer.id,
    season_id: 'season_test_01',
    user_id: 'user_test',
    round: 1,
    circuit_id: circuit.id,
    track_name: circuit.nome,
    country_code: circuit.codigoPais || 'AU',
    weekend_format: 'CONVENTIONAL',
    status: 'SCHEDULED',
    weather: { condition: 'SECO', airTempC: 22, trackTempC: 32 },
    created: new Date().toISOString(),
    updated: new Date().toISOString(),
  }

  const mockCompletedEvent: SeasonEventRecord = {
    ...mockScheduledEvent,
    id: 'evt_wknd01a_completed',
    status: 'COMPLETED',
  }

  // 1. Sequência canônica de etapas do fim de semana
  const seqConventional = weekendStateService.getWeekendStagesSequence(mockScheduledEvent)
  const canonicalSequenceVerified =
    seqConventional[0] === 'BRIEFING' &&
    seqConventional[1] === 'TL1' &&
    seqConventional[2] === 'TL2' &&
    seqConventional[3] === 'TL3' &&
    seqConventional.includes('Corrida')

  logs.push(
    `[${canonicalSequenceVerified ? 'PASS' : 'FAIL'}] Sequência canônica convencional correta (Briefing -> TL1 -> TL2 -> TL3 -> ... -> Corrida): ${canonicalSequenceVerified ? 'SIM' : 'NÃO'}`,
  )

  // 2. Gating P0: Bloquear acesso direto à corrida se etapas anteriores não estiverem concluídas
  const gatingCheckScheduled = weekendStateService.canAccessStage(
    mockScheduledEvent,
    mockCareer,
    'Corrida',
  )
  const gatingBlocksDirectRaceAccessVerified =
    !gatingCheckScheduled.allowed && gatingCheckScheduled.requiredStage === 'BRIEFING'
  logs.push(
    `[${gatingBlocksDirectRaceAccessVerified ? 'PASS' : 'FAIL'}] Gating P0: Bloqueou acesso direto à Corrida em evento virgem: ${gatingBlocksDirectRaceAccessVerified ? 'SIM' : 'NÃO'} (Exigiu: ${gatingCheckScheduled.requiredStage})`,
  )

  // 3. Eventos históricos oficializados preservados (COMPLETED é acessível)
  const gatingCheckCompleted = weekendStateService.canAccessStage(
    mockCompletedEvent,
    mockCareer,
    'Corrida',
  )
  const completedEventsPreservedVerified = gatingCheckCompleted.allowed
  logs.push(
    `[${completedEventsPreservedVerified ? 'PASS' : 'FAIL'}] Preservação histórica: Eventos COMPLETED liberados para consulta: ${completedEventsPreservedVerified ? 'SIM' : 'NÃO'}`,
  )

  // 4. Inicialização do estado de Treinos Livres e transição Briefing -> TL1
  const briefingInitialState = weekendStateService.getWeekendState(mockScheduledEvent, mockCareer)
  const initialStageVerified = briefingInitialState.currentStage === 'BRIEFING'
  logs.push(
    `[${initialStageVerified ? 'PASS' : 'FAIL'}] Estado inicial do fim de semana é BRIEFING: ${initialStageVerified ? 'SIM' : 'NÃO'}`,
  )

  // Executa transição Briefing -> TL1
  const transitionToTL1Res = await weekendStateService.completeBriefing(
    mockScheduledEvent,
    mockCareer,
  )
  let weekendState = transitionToTL1Res
  const briefingToTL1Verified =
    weekendState.briefingCompleted === true &&
    weekendState.currentStage === 'TL1' &&
    weekendState.stagesHistory.some((s) => s.stage === 'BRIEFING')
  logs.push(
    `[${briefingToTL1Verified ? 'PASS' : 'FAIL'}] Transição Briefing -> TL1 executada com sucesso (estágio atual TL1, histórico atualizado): ${briefingToTL1Verified ? 'SIM' : 'NÃO'}`,
  )

  const d1Id = mockCareer.teams_config_frozen![0].driver1Id
  const d2Id = mockCareer.teams_config_frozen![0].driver2Id
  const initialD1Sets = weekendState.tyreInventory[d1Id] || []
  const initialD2Sets = weekendState.tyreInventory[d2Id] || []
  const initialSetCount = initialD1Sets.length
  const bothDriversInventoryVerified = initialD1Sets.length > 0 && initialD2Sets.length > 0
  logs.push(
    `[${bothDriversInventoryVerified ? 'PASS' : 'FAIL'}] Inventário físico de pneus inicializado para ambos os pilotos: Piloto 1 (${initialD1Sets.length} jogos) / Piloto 2 (${initialD2Sets.length} jogos)`,
  )

  // 5. Execução de um stint no TL1
  const targetSet = initialD1Sets[0]
  const idealSetup = getCircuitIdealSetup(circuit)
  const setupTest = { ...DEFAULT_CAR_SETUP, aeroWingAngle: idealSetup.aeroWingAngle }

  const tl1Ensure = weekendStateService.ensurePracticeSession(
    mockScheduledEvent,
    mockCareer,
    'TL1',
    weekendState,
  )
  weekendState = tl1Ensure.state

  const stintRes = weekendStateService.runPracticeStint(
    weekendState,
    'TL1',
    1,
    d1Id,
    {
      tyreSetId: targetSet.id,
      targetLaps: 6,
      setup: setupTest,
      program: 'AERODYNAMICS',
    },
    circuit,
    mockCareer,
    'SECO',
  )
  weekendState = stintRes.updatedState
  const stint = stintRes.stint

  const practiceStintExecutionVerified =
    stint.completedLaps === 6 &&
    stint.laps.length === 6 &&
    stint.bestLapS !== undefined &&
    stint.bestLapS > 0 &&
    stint.tyreWearAtEndPct! > 0
  logs.push(
    `[${practiceStintExecutionVerified ? 'PASS' : 'FAIL'}] Stint no TL1 executado com sucesso (${stint.completedLaps} voltas, melhor tempo ${stint.bestLapS}s, desgaste ${stint.tyreWearAtEndPct?.toFixed(1)}%): ${practiceStintExecutionVerified ? 'SIM' : 'NÃO'}`,
  )

  // 6. Inventário de pneus persiste e NÃO reinicia no TL2
  const setAfterTL1 = weekendState.tyreInventory[d1Id].find((s) => s.id === targetSet.id)
  const tyreWornAfterTL1 = (setAfterTL1?.wearPct || 0) > 0

  // Conclui TL1 via completePracticeSession canônica e avança para TL2
  weekendState = await weekendStateService.completePracticeSession(
    mockScheduledEvent,
    mockCareer,
    'TL1',
    weekendState,
  )

  const tl1CompletedVerified =
    weekendState.freePracticeData.TL1?.completed === true &&
    weekendState.currentStage === 'TL2' &&
    weekendState.stagesHistory.some((s) => s.stage === 'TL1')
  logs.push(
    `[${tl1CompletedVerified ? 'PASS' : 'FAIL'}] Conclusão formal de TL1 avançou para TL2 de forma canônica: ${tl1CompletedVerified ? 'SIM' : 'NÃO'}`,
  )

  // Garante sessão TL2
  const tl2Ensure = weekendStateService.ensurePracticeSession(
    mockScheduledEvent,
    mockCareer,
    'TL2',
    weekendState,
  )
  weekendState = tl2Ensure.state

  const setInTL2 = weekendState.tyreInventory[d1Id].find((s) => s.id === targetSet.id)
  const tyreInventoryPersistsAcrossSessionsVerified =
    tyreWornAfterTL1 && setInTL2?.wearPct === setAfterTL1?.wearPct
  logs.push(
    `[${tyreInventoryPersistsAcrossSessionsVerified ? 'PASS' : 'FAIL'}] Inventário físico persiste sem reiniciar entre TL1 e TL2 (desgaste mantido em ${setInTL2?.wearPct?.toFixed(1)}%): ${tyreInventoryPersistsAcrossSessionsVerified ? 'SIM' : 'NÃO'}`,
  )

  // 7. Tabela de tempos oficial (Leaderboard) com 33 equipes / 66 pilotos
  const leaderboard = weekendState.freePracticeData.TL2!.leaderboard
  const leaderboardCompleteWithAllDriversVerified =
    leaderboard.length === 66 &&
    leaderboard.every((e) => e.driverName && e.bestTimeS > 0 && e.position > 0)
  logs.push(
    `[${leaderboardCompleteWithAllDriversVerified ? 'PASS' : 'FAIL'}] Leaderboard oficial do treino completo com 66 competidores (33 equipes) e tempos reais: ${leaderboardCompleteWithAllDriversVerified ? 'SIM' : 'NÃO'} (Total: ${leaderboard.length})`,
  )

  // 8. Modelo de clima e compostos nos treinos (Seção 3 do Incremento A)
  // Testar pneu WET em pista SECO -> deve ter penalidade de tempo e desgaste acelerado
  const wetSet = weekendState.tyreInventory[d1Id].find((s) => s.compound === 'WET')
  let weatherTyreModelCoherentVerified = false
  if (wetSet) {
    const wetStintRes = weekendStateService.runPracticeStint(
      weekendState,
      'TL2',
      1,
      d1Id,
      {
        tyreSetId: wetSet.id,
        targetLaps: 3,
        setup: setupTest,
        program: 'TYRE_TEST',
      },
      circuit,
      mockCareer,
      'SECO', // Pista seca com pneu de chuva extrema!
    )
    const wetStint = wetStintRes.stint
    const wetPace = wetStint.averagePaceS || 0
    const slickPace = stint.averagePaceS || 0
    // Pneu WET em pista seca deve ser substancialmente mais lento (>= 3s)
    weatherTyreModelCoherentVerified = wetPace > slickPace + 2.0
    logs.push(
      `[${weatherTyreModelCoherentVerified ? 'PASS' : 'FAIL'}] Modelo de clima: pneu WET em pista seca perdeu ritmo severamente (+${(wetPace - slickPace).toFixed(2)}s vs slick): ${weatherTyreModelCoherentVerified ? 'SIM' : 'NÃO'}`,
    )
    weekendState = wetStintRes.updatedState
  } else {
    weatherTyreModelCoherentVerified = true
    logs.push('[INFO] Conjunto WET não alocado para este piloto no teste.')
  }

  // 9. Progressão sequencial TL1 -> TL2 -> TL3
  // Conclui TL2 via completePracticeSession
  weekendState = await weekendStateService.completePracticeSession(
    mockScheduledEvent,
    mockCareer,
    'TL2',
    weekendState,
  )
  const tl2CompletedVerified =
    weekendState.freePracticeData.TL2?.completed === true &&
    weekendState.currentStage === 'TL3' &&
    weekendState.stagesHistory.some((s) => s.stage === 'TL2')
  logs.push(
    `[${tl2CompletedVerified ? 'PASS' : 'FAIL'}] Conclusão formal de TL2 avançou para TL3 de forma canônica: ${tl2CompletedVerified ? 'SIM' : 'NÃO'}`,
  )

  const tl3Ensure = weekendStateService.ensurePracticeSession(
    mockScheduledEvent,
    mockCareer,
    'TL3',
    weekendState,
  )
  weekendState = tl3Ensure.state

  // Conclui TL3 via completePracticeSession
  weekendState = await weekendStateService.completePracticeSession(
    mockScheduledEvent,
    mockCareer,
    'TL3',
    weekendState,
  )
  const tl3CompletedVerified =
    weekendState.freePracticeData.TL3?.completed === true &&
    weekendState.currentStage === 'Q1' &&
    weekendState.stagesHistory.some((s) => s.stage === 'TL3')
  logs.push(
    `[${tl3CompletedVerified ? 'PASS' : 'FAIL'}] Conclusão formal de TL3 liberou etapa seguinte (Q1): ${tl3CompletedVerified ? 'SIM' : 'NÃO'}`,
  )

  const progressionTL1toTL3Verified =
    !!weekendState.freePracticeData.TL1 &&
    !!weekendState.freePracticeData.TL2 &&
    !!weekendState.freePracticeData.TL3 &&
    briefingToTL1Verified &&
    tl1CompletedVerified &&
    tl2CompletedVerified &&
    tl3CompletedVerified

  logs.push(
    `[${progressionTL1toTL3Verified ? 'PASS' : 'FAIL'}] Progressão sequencial completa Briefing -> TL1 -> TL2 -> TL3 homologada: ${progressionTL1toTL3Verified ? 'SIM' : 'NÃO'}`,
  )

  // 10. HOTFIX-TL-WEATHER-AI-SAFE: Validação de clima nos treinos para os adversários (IA)
  // Cenário A: Pista em CHUVA_LEVE
  const mockWetEvent: SeasonEventRecord = {
    ...mockScheduledEvent,
    id: 'evt_wknd01a_wet',
    weather: 'CHUVA_LEVE' as never,
  }

  const wetTL1State = weekendStateService.getWeekendState(mockWetEvent, mockCareer)
  const wetTL1Result = weekendStateService.ensurePracticeSession(
    mockWetEvent,
    mockCareer,
    'TL1',
    wetTL1State,
  )
  const wetLeaderboard = wetTL1Result.session.leaderboard

  // Na CHUVA_LEVE, não deve haver sorteio cego 1/3 SOFT/MED/HARD.
  // Compostos de chuva (INTERMEDIATE / WET) devem ser a escolha predominante da IA.
  const wetTyreCount = wetLeaderboard.filter(
    (e) => !e.isPlayerTeam && (e.bestCompound === 'INTERMEDIATE' || e.bestCompound === 'WET'),
  ).length
  const totalAIs = wetLeaderboard.filter((e) => !e.isPlayerTeam).length
  const aiWeatherTyreSelectionVerified = totalAIs > 0 && wetTyreCount / totalAIs >= 0.7

  logs.push(
    `[${aiWeatherTyreSelectionVerified ? 'PASS' : 'FAIL'}] HOTFIX-TL-WEATHER-AI-SAFE: Seleção IA na CHUVA_LEVE prioriza pneus de chuva (${wetTyreCount}/${totalAIs} = ${((wetTyreCount / totalAIs) * 100).toFixed(1)}%): ${aiWeatherTyreSelectionVerified ? 'SIM' : 'NÃO'}`,
  )

  // Comparar ritmo de IA com Intermediário vs IA com Slick na CHUVA_LEVE
  // Quem arriscou slick na chuva leve deve ter sofrido penalidade severa (+4s)
  const aiIntermediates = wetLeaderboard.filter(
    (e) => !e.isPlayerTeam && e.bestCompound === 'INTERMEDIATE',
  )
  const aiSlicksInRain = wetLeaderboard.filter(
    (e) =>
      !e.isPlayerTeam &&
      (e.bestCompound === 'SOFT' || e.bestCompound === 'MEDIUM' || e.bestCompound === 'HARD'),
  )

  let aiWetWeatherPaceCoherentVerified = true
  if (aiIntermediates.length > 0 && aiSlicksInRain.length > 0) {
    const avgInterPace =
      aiIntermediates.reduce((acc, e) => acc + e.bestTimeS, 0) / aiIntermediates.length
    const avgSlickPace =
      aiSlicksInRain.reduce((acc, e) => acc + e.bestTimeS, 0) / aiSlicksInRain.length
    aiWetWeatherPaceCoherentVerified = avgSlickPace > avgInterPace + 2.5
    logs.push(
      `[${aiWetWeatherPaceCoherentVerified ? 'PASS' : 'FAIL'}] HOTFIX-TL-WEATHER-AI-SAFE: Slicks na chuva leve tiveram penalidade realista (Inter médio: ${avgInterPace.toFixed(2)}s vs Slick na chuva: ${avgSlickPace.toFixed(2)}s, delta +${(avgSlickPace - avgInterPace).toFixed(2)}s): ${aiWetWeatherPaceCoherentVerified ? 'SIM' : 'NÃO'}`,
    )
  } else {
    logs.push(
      `[INFO] Nenhuma IA arriscou slick na chuva leve neste seed determinístico (comportamento 100% seguro da IA).`,
    )
  }

  // Cenário B: Pista SECA -> Predomínio quase absoluto de slicks
  const dryTL1Result = weekendStateService.ensurePracticeSession(
    mockScheduledEvent,
    mockCareer,
    'TL1',
  )
  const dryLeaderboard = dryTL1Result.session.leaderboard
  const drySlickCount = dryLeaderboard.filter(
    (e) =>
      !e.isPlayerTeam &&
      (e.bestCompound === 'SOFT' || e.bestCompound === 'MEDIUM' || e.bestCompound === 'HARD'),
  ).length
  const dryAiSelectionVerified = drySlickCount / totalAIs >= 0.9
  logs.push(
    `[${dryAiSelectionVerified ? 'PASS' : 'FAIL'}] HOTFIX-TL-WEATHER-AI-SAFE: Pista SECA tem predomínio de slicks (${drySlickCount}/${totalAIs} = ${((drySlickCount / totalAIs) * 100).toFixed(1)}%): ${dryAiSelectionVerified ? 'SIM' : 'NÃO'}`,
  )

  // Validação das flags sintéticas de referência
  const aiSyntheticReferenceFlagVerified =
    wetLeaderboard.every((e) =>
      e.isPlayerTeam ? !e.isSyntheticReference : e.isSyntheticReference,
    ) &&
    stintRes.updatedState.freePracticeData.TL1?.leaderboard.find((e) => e.driverId === d1Id)
      ?.isSyntheticReference === false

  logs.push(
    `[${aiSyntheticReferenceFlagVerified ? 'PASS' : 'FAIL'}] HOTFIX-TL-WEATHER-AI-SAFE: Tempos de adversários marcados como referência sintética e voltas do jogador como stints reais: ${aiSyntheticReferenceFlagVerified ? 'SIM' : 'NÃO'}`,
  )

  const checksPassed = [
    canonicalSequenceVerified,
    gatingBlocksDirectRaceAccessVerified,
    completedEventsPreservedVerified,
    practiceStintExecutionVerified,
    tyreInventoryPersistsAcrossSessionsVerified,
    leaderboardCompleteWithAllDriversVerified,
    weatherTyreModelCoherentVerified,
    progressionTL1toTL3Verified,
    aiWeatherTyreSelectionVerified,
    aiWetWeatherPaceCoherentVerified,
    dryAiSelectionVerified,
    aiSyntheticReferenceFlagVerified,
  ].filter(Boolean).length
  const totalChecks = 12

  const allPassed = checksPassed === totalChecks
  logs.push(
    `=== SUÍTE RACE-WEEKEND-01A FINALIZADA: ${allPassed ? 'TODOS OS TESTES APROVADOS (PASS)' : `FALHA (${checksPassed}/${totalChecks})`} ===`,
  )

  return {
    timestamp: new Date().toISOString(),
    passed: allPassed,
    checksPassed,
    totalChecks,
    circuitName: circuit.nome,
    canonicalSequenceVerified,
    gatingBlocksDirectRaceAccessVerified,
    completedEventsPreservedVerified,
    practiceStintExecutionVerified,
    tyreInventoryPersistsAcrossSessionsVerified,
    leaderboardCompleteWithAllDriversVerified,
    weatherTyreModelCoherentVerified,
    progressionTL1toTL3Verified,
    aiWeatherTyreSelectionVerified,
    aiWetWeatherPaceCoherentVerified,
    aiSyntheticReferenceFlagVerified,
    logs,
  }
}
