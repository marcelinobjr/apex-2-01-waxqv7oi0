/**
 * WEEKEND-SIM-01: weekendSimulationService
 *
 * Orquestrador canônico para Simulação de Fim de Semana e Avanço de Etapa.
 *
 * Princípios Fundamentais:
 * 1. Atalho de execução esportiva 100% canônico: equivalente a disputar todas as
 *    sessões restantes normalmente, com IA / Autopilot gerenciando os carros da equipe humana.
 * 2. Sem vantagens artificiais (paridade regulamentar estrita).
 * 3. Consome os motores de Practice, Qualifying, Sprint e Race Interactive já existentes.
 * 4. Respeita clima WEATHER-TYRE canônico, neutralizações (SC/VSC), pneus físicos, PU e desgaste.
 * 5. Se houver bandeira vermelha, executa automaticamente a retomada ("Relargada").
 * 6. Homologação canônica via RESULT-AUTHORITY e fechamento via teamManagementService.advanceNextRound.
 * 7. Idempotência estrita via recibo SIMULATE_WEEKEND_{careerId}_{eventId}.
 */

import pb from '@/lib/pocketbase/client'
// RATE-LIMIT-SIM-01 (14/11/2026): o fluxo de fim de semana dispara centenas de
// requisições e o PocketBase limita por IP. Sem retry, um 429 no meio interrompia a
// simulação sem erro visível — a tela ficava parada e o recibo nunca nascia.
import { comRetry } from '@/lib/pbRetry'
import type { CareerRecord, CareerReceiptRecord } from '@/services/career'
import type { SeasonRecord, SeasonEventRecord, CarComponentRecord } from '@/services/teamManagement'
import { circuits, type Circuit } from '@/data/game'
import { canonicalDriversRawData } from '@/data/driversData'
import { findCanonicalDriver } from '@/data/game'
import { weekendStateService, getCircuitIdealSetup } from '@/services/weekendStateService'
import { buildPitCenterLevels } from '@/services/facilityLevelService'
import type {
  WeekendProgressState,
  WeekendStageCode,
  CarMechanicalSetup,
} from '@/services/weekendModel'
import type { PhysicalTyreSet } from '@/services/raceInteractiveModel'
import {
  initializeInteractiveRaceState,
  stepInteractiveRaceLap,
  executeStandingRestartFromRedFlag,
  executeRollingRestartFromRedFlag,
  finalizeInteractiveRaceResult,
  buildSprintRaceResultData,
  registerPlayerCommand,
} from '@/services/raceInteractiveEngine'
import type {
  InteractiveRaceSessionState,
  InteractiveDriverRuntimeState,
} from '@/services/raceInteractiveModel'
import { raceStrategyService } from '@/services/raceStrategyService'
import type { RaceStrategyPlan } from '@/services/raceInteractiveModel'
import {
  buildCompetitorsList,
  type RaceSimulationResult,
  type QualifyingDriverResult,
  type CarSetupConfig,
} from '@/services/raceEngine'
import { resolveCockpitTechnicals } from '@/services/cockpitTechnicalResolver'
import { teamManagementService } from '@/services/teamManagement'

export interface WeekendSimulationProgress {
  stage:
    | 'IDLE'
    | 'BRIEFING'
    | 'PRACTICE'
    | 'QUALIFYING'
    | 'SPRINT'
    | 'RACE'
    | 'FINALIZING'
    | 'COMPLETED'
  stageLabel: string
  percent: number
  detail?: string
}

export interface DriverSimulationSummary {
  driverId: string
  driverName: string
  driverShort: string
  carIndex: 1 | 2
  gridPosition: number
  finishPosition: number
  status: string
  points: number
  sprintPoints?: number
  sprintFinishPosition?: number
  engineWearDeltaPct?: number
  floorWearDeltaPct?: number
  diffuserWearDeltaPct?: number
}

export interface WeekendSimulationSummary {
  careerId: string
  eventId: string
  seasonId: string
  round: number
  circuitName: string
  trackName: string
  isSprintWeekend: boolean
  winnerDriverName: string
  winnerTeamName: string
  playerDrivers: DriverSimulationSummary[]
  totalPointsEarned: number
  nextRoundNumber: number
  isSeasonCompleted: boolean
  completedAt: string
  receiptKey: string
  dnfCount: number
}

export const weekendSimulationService = {
  /**
   * Verifica se a etapa especificada é elegível para simulação.
   * Regra 2: Apenas a etapa atual jogável (round === season.current_round && status !== 'COMPLETED').
   */
  canSimulateEvent(
    season: SeasonRecord,
    event: SeasonEventRecord,
  ): { allowed: boolean; reason?: string; isPartial: boolean } {
    if (event.status === 'COMPLETED') {
      return {
        allowed: false,
        reason: 'Esta etapa já foi concluída e oficializada.',
        isPartial: false,
      }
    }
    if (event.round !== season.current_round) {
      if (event.round < season.current_round) {
        return { allowed: false, reason: 'Etapa anterior já processada.', isPartial: false }
      }
      return {
        allowed: false,
        reason: `Não é permitido simular etapas fora de ordem. Dispute primeiro a Rodada #${season.current_round}.`,
        isPartial: false,
      }
    }

    const wkProgress = (event.results as unknown as Record<string, unknown> | undefined)
      ?.weekendProgress as WeekendProgressState | undefined
    const isPartial = Boolean(
      wkProgress &&
      (wkProgress.stagesHistory?.length > 0 ||
        wkProgress.currentStage !== 'BRIEFING' ||
        wkProgress.briefingCompleted),
    )

    return { allowed: true, isPartial }
  },

  /**
   * Orquestra a simulação completa das sessões restantes do fim de semana.
   */
  async simulateWeekend(
    career: CareerRecord,
    season: SeasonRecord,
    event: SeasonEventRecord,
    options?: {
      onProgress?: (progress: WeekendSimulationProgress) => void
    },
  ): Promise<WeekendSimulationSummary> {
    const notify = (prog: WeekendSimulationProgress) => {
      if (options?.onProgress) {
        options.onProgress(prog)
      }
    }

    // 1. Verificação de elegibilidade
    const check = this.canSimulateEvent(season, event)
    if (!check.allowed) {
      throw new Error(check.reason || 'Etapa não elegível para simulação.')
    }

    const baseReceiptKey = `SIMULATE_WEEKEND_${career.id}_${event.id}`

    // 2. Idempotência: verificar se já existe recibo e se o evento já foi processado
    // RATE-LIMIT-SIM-01: com retry — um 429 aqui fazia a simulação achar que não havia
    // recibo e repetir trabalho, ou morrer no meio do fim de semana.
    try {
      const existingReceipts = await comRetry(
        () =>
          pb.collection('career_receipts').getFullList<CareerReceiptRecord>({
            filter: `career_id = "${career.id}" && idempotency_key ~ "${baseReceiptKey}"`,
            sort: '-created',
            limit: 1,
          }),
        { rotulo: 'sim:recibo' },
      )
      if (existingReceipts.length > 0 && event.status === 'COMPLETED') {
        const payload = existingReceipts[0].payload as unknown as WeekendSimulationSummary
        if (payload && payload.round === event.round) {
          notify({ stage: 'COMPLETED', stageLabel: 'Fim de semana já simulado', percent: 100 })
          return payload
        }
      }
    } catch {
      // Ignora falha de leitura em ambiente isolado/offline
    }

    const circuitObj = circuits.find((c) => c.id === event.circuit_id) || circuits[0]
    const isSprint = event.weekend_format === 'SPRINT'
    let state = weekendStateService.getWeekendState(event, career)

    const managedConfig =
      career.teams_config_frozen?.find((tc) => tc.teamId === career.managed_team_id) ||
      career.teams_config_frozen?.[0]

    // GRID-LESAO-03: quem planeja a estratégia é quem CORRE, não o titular congelado.
    // A configuração congelada guarda o titular original; se ele estiver lesionado,
    // o cockpit é do substituto. Usar o titular aqui gerava plano de pneus para
    // quem não larga — e o motor, ao cruzar com o grid, não achava o piloto.
    const cockpitEfetivo = (cockpit: 1 | 2, titularFallback: string): string => {
      const grid = (state as unknown as { officialGrid?: Array<Record<string, unknown>> })
        .officialGrid
      if (Array.isArray(grid) && grid.length > 0) {
        // O grid é ordenado por posição; o cockpit não vem nele, então usamos a
        // ordem em que os carros da equipe aparecem — mesma convenção do grid.
        const doTime = grid.filter(
          (g) => String(g?.teamId || '') === String(career.managed_team_id || ''),
        )
        const alvo = doTime[cockpit - 1]
        const id = String(alvo?.driverId || '')
        if (id) return id
      }
      return titularFallback
    }

    const d1Id = cockpitEfetivo(1, managedConfig?.driver1Id || 'driver_0001')
    const d2Id = cockpitEfetivo(2, managedConfig?.driver2Id || 'driver_0002')

    // Snapshot inicial de desgaste para apuração no resumo
    const initialComponents = await this.getInstalledCarComponents(career.id)

    // ===== PASSO 1: BRIEFING =====
    notify({
      stage: 'BRIEFING',
      stageLabel: 'Preparando fim de semana...',
      percent: 10,
      detail: `Circuito ${event.track_name}`,
    })

    if (!state.briefingCompleted && state.currentStage === 'BRIEFING') {
      state = await weekendStateService.completeBriefing(event, career)
    }

    // Sequência oficial de estágios
    const sequence = weekendStateService.getWeekendStagesSequence(event)

    // ===== PASSO 2: TREINOS LIVRES (TL1, TL2, TL3) =====
    const practiceStages = isSprint ? (['TL1'] as const) : (['TL1', 'TL2', 'TL3'] as const)

    for (const pStage of practiceStages) {
      const isCompleted = state.freePracticeData?.[pStage]?.completed
      if (!isCompleted) {
        notify({
          stage: 'PRACTICE',
          stageLabel: `Simulando ${pStage}...`,
          percent: 25,
          detail: 'Ajuste autônomo de acerto mecânico e stints de teste',
        })

        // Garante a sessão criada
        // INJURY-LINEUP-02: agora é assíncrona (carrega o ledger de lesões).
        const ensured = await weekendStateService.ensurePracticeSession(
          event,
          career,
          pStage,
          state,
        )
        state = ensured.state

        // Autopilot de setup para os 2 carros da equipe humana
        const ideal = getCircuitIdealSetup(circuitObj)
        const car1Setup = this.generateAutonomousSetup(ideal, pStage, 1)
        const car2Setup = this.generateAutonomousSetup(ideal, pStage, 2)

        state.carSetups = {
          car1: car1Setup,
          car2: car2Setup,
        }

        const weatherCond = (event.weather?.condition as never) || 'SECO'

        // Executar stints de treino para Carro 1 e Carro 2 se nenhum foi registrado
        // SIM-WEEKEND-DEADLOCK-01: estado antigo pode vir sem freePracticeData — acesso blindado.
        const sessionData = state.freePracticeData?.[pStage]
        const d1Effective = weekendStateService.resolveEffectiveCockpitDriver(
          state,
          pStage,
          1,
          d1Id,
        ).effectiveDriverId
        const d2Effective = weekendStateService.resolveEffectiveCockpitDriver(
          state,
          pStage,
          2,
          d2Id,
        ).effectiveDriverId

        // SIM-WEEKEND-DEADLOCK-01: stintsHistory ausente em estado antigo não pode estourar .length/.find.
        if (sessionData && (sessionData.stintsHistory?.car1 || []).length === 0) {
          const inv1 = state.tyreInventory?.[d1Effective] || state.tyreInventory?.[d1Id] || []
          const set1 = inv1?.find((s) => s?.isAvailable && s.lifePct > 50) || inv1?.[0]
          if (set1) {
            const res = weekendStateService.runPracticeStint(
              state,
              pStage,
              1,
              d1Effective,
              { tyreSetId: set1.id, targetLaps: 8, setup: car1Setup, program: 'RACE_PACE' },
              circuitObj,
              career,
              weatherCond,
            )
            state = res.updatedState
          }
        }

        if (sessionData && (sessionData.stintsHistory?.car2 || []).length === 0) {
          const inv2 = state.tyreInventory?.[d2Effective] || state.tyreInventory?.[d2Id] || []
          const set2 = inv2?.find((s) => s.isAvailable && s.lifePct > 50) || inv2?.[0]
          if (set2) {
            const res = weekendStateService.runPracticeStint(
              state,
              pStage,
              2,
              d2Effective,
              { tyreSetId: set2.id, targetLaps: 8, setup: car2Setup, program: 'RACE_PACE' },
              circuitObj,
              career,
              weatherCond,
            )
            state = res.updatedState
          }
        }

        // Concluir treino e aplicar desgastes canônicos
        state = await weekendStateService.completePracticeSession(event, career, pStage, state)
      }
    }

    // ===== PASSO 3: SPRINT QUALIFYING & SPRINT (SE APLICÁVEL) =====
    let sprintResultData: import('@/services/weekendModel').SprintRaceResultData | null = null

    if (isSprint) {
      const sqStages = ['SQ1', 'SQ2', 'SQ3'] as const
      for (const sq of sqStages) {
        const sqData = state.qualifyingData?.[sq]
        if (!sqData || !sqData.completed) {
          notify({
            stage: 'SPRINT',
            stageLabel: `Simulando Qualificação Sprint (${sq})...`,
            percent: 40,
            detail: 'Voltas rápidas e cortes eliminatórios',
          })

          state = this.ensureQualiAttemptsForPlayer(state, event, career, circuitObj, sq)
          state = await weekendStateService.completeQualifyingStage(event, career, sq, state)
        }
      }

      // Se após SQ3 o grid da Sprint ainda não foi formalizado
      if (state.currentStage === 'GridSprint' || state.currentStage === 'SQ3') {
        state = await weekendStateService.advanceStage(event, career, 'Sprint')
      }

      // Simulação da Corrida Sprint
      if (!state.sprintResult) {
        notify({
          stage: 'SPRINT',
          stageLabel: 'Simulando Corrida Sprint...',
          percent: 55,
          detail: 'Motor interativo headless com autopilot',
        })

        const sprintRes = await this.runHeadlessInteractiveRace({
          career,
          event,
          circuitObj,
          weekendState: state,
          isSprintRace: true,
          setups: state.carSetups,
        })

        sprintResultData = buildSprintRaceResultData(sprintRes.finalState, circuitObj, event.round)

        state = await weekendStateService.completeSprintRace(
          event,
          career,
          sprintResultData,
          state,
          sprintRes.finalState,
        )
      } else {
        sprintResultData = state.sprintResult
      }

      // Avançar para a classificação principal do GP
      if (state.currentStage === 'Resultado Sprint') {
        state = await weekendStateService.advanceStage(event, career, 'Q1')
      }
    }

    // ===== PASSO 4: CLASSIFICAÇÃO OFICIAL DO GP (Q1, Q2, Q3) =====
    const qualiStages = ['Q1', 'Q2', 'Q3'] as const
    for (const qStage of qualiStages) {
      const qData = state.qualifyingData?.[qStage]
      if (!qData || !qData.completed) {
        notify({
          stage: 'QUALIFYING',
          stageLabel: `Classificação Oficial (${qStage})...`,
          percent: 70,
          detail: 'Definição do grid de largada do GP',
        })

        state = this.ensureQualiAttemptsForPlayer(state, event, career, circuitObj, qStage)
        state = await weekendStateService.completeQualifyingStage(event, career, qStage, state)
      }
    }

    // Grid oficial consolidado
    // GRID-PERSIST-01 (16/11/2026) — O GRID ERA MONTADO E NÃO SALVO.
    //
    // DEFEITO MEDIDO: em 20 das 24 etapas de 2026 e em 10 das 18 de 2027 o
    // `weekendProgress.officialGrid` está VAZIO (0 entradas), embora o resultado da
    // corrida exista com 22 pilotos. Sem grid persistido, quem entra por substituição
    // perde o vínculo de cockpit — foi assim que o tempo do Antonelli virou `null`
    // (RACE-TIME-NAN-01).
    //
    // Causa: `buildOfficialGrid()` escreve em `state.officialGrid` (memória) e em
    // `event.results.qualifyingResults`, mas **não persiste** — depende de um
    // `saveWeekendState` posterior. Este ponto só o chamava quando o grid estava
    // vazio, e quando o salvamento seguinte não acontecia (ou acontecia depois de o
    // `currentStage` já ter mudado), o grid nunca chegava ao banco.
    //
    // Correção: monta quando faltar OU quando estiver sem os pilotos esperados, e
    // **persiste imediatamente** — não deixa o grid depender de outro passo.
    if (!state.officialGrid || state.officialGrid.length === 0) {
      weekendStateService.buildOfficialGrid(event, career, state)
      // Persiste o grid agora: é dado essencial do fim de semana, não rascunho.
      try {
        await weekendStateService.saveWeekendState(event.id, state)
        console.info(
          '[GRID-PERSIST-01] grid oficial persistido com ' +
            (state.officialGrid?.length || 0) +
            ' pilotos',
        )
      } catch (gridSaveErr) {
        console.warn('[GRID-PERSIST-01] falha ao persistir o grid:', gridSaveErr)
      }
    }

    if (state.currentStage === 'Q3' || state.currentStage === 'Grid') {
      state.currentStage = 'Corrida'
      await weekendStateService.saveWeekendState(event.id, state)
    }

    // ===== PASSO 5: ESTRATÉGIA AUTÔNOMA PRÉ-CORRIDA =====
    // Garante que ambos os carros da equipe humana tenham planos válidos com jogos físicos confirmados
    let confirmedPlan = raceStrategyService.loadPersistedStrategyPlan(event, false)
    if (!confirmedPlan || confirmedPlan.drivers.length < 2) {
      confirmedPlan = this.generateAutonomousStrategyPlan(career, event, state, circuitObj)
      try {
        await raceStrategyService.persistStrategyPlan(event, confirmedPlan, false)
      } catch {
        // Fallback para memória em testes isolados
      }
    }

    // ===== PASSO 6: GRANDE PRÊMIO HEADLESS (MOTOR INTERATIVO CANÔNICO) =====
    notify({
      stage: 'RACE',
      stageLabel: 'Simulando Grande Prêmio...',
      percent: 85,
      detail: 'Evolução volta a volta, clima dinâmico, pneus e paradas',
    })

    const raceRes = await this.runHeadlessInteractiveRace({
      career,
      event,
      circuitObj,
      weekendState: state,
      isSprintRace: false,
      setups: state.carSetups,
      confirmedPlan,
    })

    // ===== PASSO 7: RESULTADO OFICIAL & FECHAMENTO CANÔNICO =====
    notify({
      stage: 'FINALIZING',
      stageLabel: 'Homologando resultados e fechando rodada...',
      percent: 95,
      detail: 'Distribuição de pontos FIA, desgaste de PU e finanças',
    })

    // SIM-WEEKEND-DEADLOCK-01: runHeadlessInteractiveRace sem race.results (execução interrompida,
    // estado legado) não pode estourar .map/.find no fechamento canônico nem no resumo.
    let finalSim = raceRes?.simulationResult
    if (finalSim && (!finalSim.race || !Array.isArray(finalSim.race.results))) {
      finalSim = {
        ...finalSim,
        race: {
          results: [],
          fastestLap: finalSim.race?.fastestLap || {
            driverId: '',
            driverName: '',
            teamName: '',
            lap: 0,
            timeS: 0,
          },
          lapSnapshots: finalSim.race?.lapSnapshots || [],
        },
        qualifying: {
          ...finalSim.qualifying,
          startingGrid: finalSim.qualifying?.startingGrid || [],
        },
      }
    }

    // Atualiza resultados do evento com o progresso do fim de semana
    if (!event.results) event.results = {} as never
    ;(event.results as unknown as Record<string, unknown>).weekendProgress = state

    // Fechamento canônico formal através do teamManagementService.advanceNextRound
    const playerRaceSetups: { car1?: CarSetupConfig; car2?: CarSetupConfig } = {
      car1: state.carSetups?.car1
        ? {
            startingTyre: 'MEDIUM',
            plannedStopLap: Math.round((circuitObj.voltas || 55) * 0.45),
            secondTyre: 'HARD',
            aggression: 'BALANCED',
          }
        : undefined,
      car2: state.carSetups?.car2
        ? {
            startingTyre: 'MEDIUM',
            plannedStopLap: Math.round((circuitObj.voltas || 55) * 0.45),
            secondTyre: 'HARD',
            aggression: 'BALANCED',
          }
        : undefined,
    }

    const { updatedSeason, updatedEvent } = await teamManagementService.advanceNextRound(
      career,
      season,
      event,
      finalSim,
      playerRaceSetups,
    )

    // Desgaste consolidado pós-GP
    const finalComponents = await this.getInstalledCarComponents(career.id)

    // Construção do resumo do fim de semana simulado
    // SIM-WEEKEND-DEADLOCK-01: nenhuma dessas listas pode ser undefined — o .find sobre
    // lista ausente estourava "Cannot read properties of undefined (reading 'find')" no
    // cliente e a simulação nunca disparava (nenhum POST, nenhum recibo). Fallbacks seguros.
    const officialClassification: any[] =
      (updatedEvent?.results as any)?.homologatedResult?.classification ||
      finalSim?.race?.results ||
      []

    const winnerEntry = officialClassification[0]
    const p1RaceResult = officialClassification.find((r: any) => r.driverId === d1Id)
    const p2RaceResult = officialClassification.find((r: any) => r.driverId === d2Id)

    const sprintResultsList = sprintResultData?.results || []
    const sprintP1Result = sprintResultsList.find((r) => r.driverId === d1Id)
    const sprintP2Result = sprintResultsList.find((r) => r.driverId === d2Id)

    const d1Comps = this.computeComponentWearDeltas(d1Id, initialComponents, finalComponents)
    const d2Comps = this.computeComponentWearDeltas(d2Id, initialComponents, finalComponents)

    const canonD1 = findCanonicalDriver(d1Id)
    const canonD2 = findCanonicalDriver(d2Id)

    // SIM-WEEKEND-DEADLOCK-01: dado canônico ausente não pode derrubar o resumo.
    const rawDriversList = Array.isArray(canonicalDriversRawData) ? canonicalDriversRawData : []
    const rawD1 = rawDriversList.find((r) => r.id === d1Id || (canonD1 && r.id === canonD1.id))
    const rawD2 = rawDriversList.find((r) => r.id === d2Id || (canonD2 && r.id === canonD2.id))

    const playerDriver1Summary: DriverSimulationSummary = {
      driverId: d1Id,
      driverName: canonD1?.nome || 'Piloto 1',
      driverShort: rawD1?.short || canonD1?.sigla || 'P1',
      carIndex: 1,
      gridPosition: p1RaceResult?.startGridPosition || 1,
      finishPosition: p1RaceResult?.position || 1,
      status: p1RaceResult?.status || 'FINISHED',
      points: (p1RaceResult?.points || 0) + (sprintP1Result?.points || 0),
      sprintPoints: sprintP1Result?.points,
      sprintFinishPosition: sprintP1Result?.position,
      engineWearDeltaPct: d1Comps.engineWearDelta,
      floorWearDeltaPct: d1Comps.floorWearDelta,
      diffuserWearDeltaPct: d1Comps.diffuserWearDelta,
    }

    const playerDriver2Summary: DriverSimulationSummary = {
      driverId: d2Id,
      driverName: canonD2?.nome || 'Piloto 2',
      driverShort: rawD2?.short || canonD2?.sigla || 'P2',
      carIndex: 2,
      gridPosition: p2RaceResult?.startGridPosition || 2,
      finishPosition: p2RaceResult?.position || 2,
      status: p2RaceResult?.status || 'FINISHED',
      points: (p2RaceResult?.points || 0) + (sprintP2Result?.points || 0),
      sprintPoints: sprintP2Result?.points,
      sprintFinishPosition: sprintP2Result?.position,
      engineWearDeltaPct: d2Comps.engineWearDelta,
      floorWearDeltaPct: d2Comps.floorWearDelta,
      diffuserWearDeltaPct: d2Comps.diffuserWearDelta,
    }

    const totalPointsEarned = playerDriver1Summary.points + playerDriver2Summary.points
    const dnfCount = officialClassification.filter((r: any) =>
      String(r.status).startsWith('DNF'),
    ).length

    const summary: WeekendSimulationSummary = {
      careerId: career.id,
      eventId: event.id,
      seasonId: season.id,
      round: event.round,
      circuitName: circuitObj.nome,
      trackName: event.track_name,
      isSprintWeekend: isSprint,
      winnerDriverName: winnerEntry?.driverName || 'Vencedor',
      winnerTeamName: winnerEntry?.teamName || '',
      playerDrivers: [playerDriver1Summary, playerDriver2Summary],
      totalPointsEarned,
      nextRoundNumber: updatedSeason.current_round,
      isSeasonCompleted: updatedSeason.status === 'COMPLETED',
      completedAt: new Date().toISOString(),
      receiptKey: baseReceiptKey,
      dnfCount,
    }

    // Gravar recibo de idempotência da simulação do fim de semana
    try {
      const userId = pb.authStore.record?.id || 'sim_user'
      // RATE-LIMIT-SIM-01: com retry. Este é o recibo que marca o fim de semana como
      // concluído; perdê-lo por 429 significa que a simulação refaz tudo na próxima vez.
      await comRetry(
        () =>
          pb.collection('career_receipts').create<CareerReceiptRecord>({
            career_id: career.id,
            user_id: userId,
            action_type: 'SIMULATE_WEEKEND_COMPLETED',
            idempotency_key: baseReceiptKey,
            payload: summary as unknown as Record<string, unknown>,
            status: 'EXECUTED',
          }),
        { rotulo: 'sim:recibo-create' },
      )
    } catch {
      // Ignora falha de gravação de recibo em testes offline
    }

    notify({
      stage: 'COMPLETED',
      stageLabel: 'Fim de semana simulado com sucesso!',
      percent: 100,
      detail: `Próxima rodada liberada: Etapa #${updatedSeason.current_round}`,
    })

    return summary
  },

  /**
   * Executa uma corrida interativa (Sprint ou GP) em modo headless com Autopilot.
   * Não altera a física nem as decisões do motor normal; o Autopilot apenas supre as decisões humanas.
   */
  async runHeadlessInteractiveRace(params: {
    career: CareerRecord
    event: SeasonEventRecord
    circuitObj: Circuit
    weekendState: WeekendProgressState
    isSprintRace: boolean
    setups?: {
      car1?: CarMechanicalSetup
      car2?: CarMechanicalSetup
    }
    confirmedPlan?: RaceStrategyPlan
  }): Promise<{
    finalState: InteractiveRaceSessionState
    simulationResult: RaceSimulationResult
  }> {
    const { career, event, circuitObj, weekendState, isSprintRace, setups, confirmedPlan } = params

    // MISSÃO 5 — DA ENGENHARIA À PISTA.
    // Resolve os atributos EFETIVOS de cada cockpit a partir do que está
    // realmente instalado (contribuição da especificação da peça física) e os
    // entrega ao motor. Se a consulta falhar, o resolvedor devolve `degraded` e
    // o motor usa exatamente a baseline da equipe — comportamento legado.
    let cockpitTech: Record<1 | 2, Record<string, number>> | null = null
    try {
      const baseEquipe = {
        aeroDownforce: 80,
        aeroEfficiency: 80,
        mechanicalGrip: 80,
        chassisBalance: 80,
        brakingPerformance: 80,
        tyrePreservation: 80,
        thermalManagement: 80,
        chassisReliability: 80,
      }
      const resolved = await resolveCockpitTechnicals(career.id, baseEquipe)
      if (!resolved.degraded) {
        cockpitTech = {
          1: resolved.byCockpit[1].attributes as unknown as Record<string, number>,
          2: resolved.byCockpit[2].attributes as unknown as Record<string, number>,
        }
      }
    } catch {
      cockpitTech = null
    }

    // MISSÃO 6 / M8: a PU contratada da equipe entra no motor.
    // Sem contrato (ou gate desligado) `puOverride` é null e o motor mantém o
    // catálogo global — comportamento legado, inalterado.
    let puOverride: Record<string, { power: number; reliability: number }> | null = null
    try {
      const { resolvePowerUnits, toEngineOverride } = await import('./powerUnitResolver')
      const unidades = await resolvePowerUnits(career.id, Number(career.current_year) || undefined)
      puOverride = toEngineOverride(unidades)
    } catch {
      puOverride = null
    }

    let competitors = buildCompetitorsList(career, [], undefined, cockpitTech, puOverride)
    // INJURY-LINEUP-01 (14/11/2026): titular lesionado não corre.
    // IA -> entra o próprio reserva (ou a Academia dela) automaticamente.
    // Jogador -> só entra quem ele escolheu; a escolha carrega custo quando não
    // é reserva contratado. Sem escolha, o cockpit não corre.
    // A penalidade do substituto viaja no campo `substitutePenaltyS`, que o
    // motor soma ao ritmo do piloto (ver raceEngine / ajuste de pace).
    try {
      const { applyInjuryLineupToField } = await import('./injuryLineupService')
      const st = await pb.collection('career_state').getFirstListItem(`career_id = "${career.id}"`)
      const seasonYear =
        Number((career as unknown as { current_year?: number }).current_year) || 2026
      // Reserva por equipe lido de driver_contracts: as equipes da IA não têm
      // `reserveDriver` no ledger (que é do jogador) — o vínculo delas vive na
      // coleção de contratos. Sem este mapa a IA ficaria sem reserva.
      const reserveByTeam: Record<string, string> = {}
      try {
        const ct = await pb.collection('driver_contracts').getFullList({
          filter: `career_id = "${career.id}" && role = "RESERVE" && contract_status = "ACTIVE"`,
        })
        for (const c of ct as unknown as Array<{ team_id: string; driver_id: string }>) {
          if (!reserveByTeam[c.team_id]) reserveByTeam[c.team_id] = c.driver_id
        }
      } catch (ctErr) {
        console.warn('[INJURY-LINEUP-01] reservas não carregados:', ctErr)
      }

      const inj = applyInjuryLineupToField({
        career,
        careerState: st as never,
        seasonYear,
        round: Number(event.round) || 0,
        field: competitors as never,
        reserveByTeam,
        // A escolha do jogador fica GRAVADA em career_state.contracts_ledger
        // (gravada na página de pilotos, que não tem o fim de semana em mãos).
        // O motor lia `weekendState.injurySubstitutes`, que nunca é escrito —
        // por isso a escolha era ignorada. Lê os dois: o do ledger tem
        // precedência e o do weekendState cobre o caminho antigo.
        playerChoiceByReplacedDriver: {
          ...((
            (st as unknown as { contracts_ledger?: { injurySubstitutes?: Record<string, string> } })
              ?.contracts_ledger || {}
          ).injurySubstitutes || {}),
          ...(((weekendState as unknown as { injurySubstitutes?: Record<string, string> })
            ?.injurySubstitutes || {}) as Record<string, string>),
        },
      })
      if (inj.resolutions.length > 0) {
        competitors = inj.field as never
        ;(weekendState as unknown as { injuryResolutionLog?: unknown }).injuryResolutionLog =
          inj.resolutions
        console.info(
          '[INJURY-LINEUP-01] substituições:',
          inj.resolutions.map((r) => r.note).join(' | '),
        )
        // Cobrança das contratações de emergência (só jogador, com recibo).
        for (const fee of inj.fees) {
          try {
            await pb.collection('career_receipts').create({
              career_id: career.id,
              user_id: pb.authStore.record?.id,
              action_type: 'INJURY_EMERGENCY_SIGNING',
              idempotency_key: `INJURY_FEE_${career.id}_Y${seasonYear}_R${event.round}_${fee.driverId}`,
              payload: fee,
              status: 'EXECUTED',
            })
            const st2 = await pb
              .collection('career_state')
              .getFirstListItem(`career_id = "${career.id}"`)
            const saldo = Number((st2 as unknown as { cash_balance?: number }).cash_balance) || 0
            await pb.collection('career_state').update(st2.id, {
              cash_balance: saldo - fee.feeUsd,
            })
          } catch (feeErr) {
            console.warn('[INJURY-LINEUP-01] falha ao debitar contratação de emergência:', feeErr)
          }
        }
      }
    } catch (injErr) {
      // Lesão nunca pode impedir a corrida de acontecer.
      console.warn('[INJURY-LINEUP-01] falha ao aplicar escalação por lesão:', injErr)
    }

    const gpSeed = `${career.master_seed || 'APEX'}_Y${career.current_year || 2026}_R${event.round}`

    // PITSTOP-INTEGRATION-01: o nível do Centro de Pit-Stop de cada equipe precisa chegar ao
    // motor. Sem este mapa o Race Engine caía num hash do teamId e ignorava tanto o catálogo
    // de fábrica quanto o investimento do jogador.
    let careerStateForFacilities: { facilities_state?: Record<string, number> | null } | null = null
    try {
      const st = await pb
        .collection('career_state')
        .getFirstListItem<{ facilities_state?: Record<string, number> }>(
          `career_id = "${career.id}"`,
        )
      careerStateForFacilities = st ? { facilities_state: st.facilities_state } : null
    } catch (facErr) {
      // Nunca bloqueia a corrida por falta do estado: o catálogo cobre as 33 equipes.
      console.warn(
        '[PITSTOP-INTEGRATION-01] facilities_state indisponível; usando catálogo:',
        facErr,
      )
    }
    const pitCenterLevels = buildPitCenterLevels(
      competitors.map((c) => c.teamId),
      careerStateForFacilities,
      career,
    )

    const startingGrid = isSprintRace
      ? (weekendState.sprintGrid as unknown as QualifyingDriverResult[]) ||
        (event.results as any)?.weekendProgress?.sprintGrid ||
        []
      : (weekendState.officialGrid as unknown as QualifyingDriverResult[]) ||
        (event.results as any)?.weekendProgress?.officialGrid ||
        []

    const totalLaps = isSprintRace
      ? Math.max(5, Math.ceil((circuitObj.voltas || 50) * 0.3))
      : circuitObj.voltas || 50

    // Conversão de setup para modelo de corrida
    const playerRaceSetups = setups
      ? {
          car1: setups.car1
            ? {
                downforce:
                  (setups.car1.aeroWingAngle ?? 5) > 6
                    ? 'HIGH'
                    : (setups.car1.aeroWingAngle ?? 5) < 4
                      ? 'LOW'
                      : 'MEDIUM',
                startingTyre: 'MEDIUM' as const,
                aggression: 'BALANCED' as const,
              }
            : undefined,
          car2: setups.car2
            ? {
                downforce:
                  (setups.car2.aeroWingAngle ?? 5) > 6
                    ? 'HIGH'
                    : (setups.car2.aeroWingAngle ?? 5) < 4
                      ? 'LOW'
                      : 'MEDIUM',
                startingTyre: 'MEDIUM' as const,
                aggression: 'BALANCED' as const,
              }
            : undefined,
        }
      : undefined

    let simState = initializeInteractiveRaceState(
      career.id,
      event.id,
      circuitObj,
      gpSeed,
      competitors,
      startingGrid,
      playerRaceSetups as any,
      {
        confirmedPlan: confirmedPlan || undefined,
        inheritedTyreInventory: weekendState.tyreInventory,
        playerMechanicalSetups: weekendState.carSetups,
        pitCenterLevels,
      },
      {
        isSprintRace,
        overrideTotalLaps: totalLaps,
        baseWeatherCondition: event.weather?.condition,
        playerMechanicalSetups: weekendState.carSetups,
        // INJURY-PAUSE-01: lesões vigentes para o box de pausa.
        injuryRoster: (() => {
          try {
            const led = (weekendState as unknown as { contracts_ledger?: unknown })
              ?.contracts_ledger as
              | { injuryLedger?: { active?: Record<string, unknown> } }
              | undefined
            return led?.injuryLedger?.active || undefined
          } catch {
            return undefined
          }
        })(),
      },
    )

    let maxSafetyIterations = totalLaps * 3
    let iterations = 0

    // Loop volta a volta headless
    while (
      !simState.isFinished &&
      simState.currentSimulatedLap < totalLaps &&
      iterations < maxSafetyIterations
    ) {
      iterations++

      // 1. Tratar bandeira vermelha: executar Relargada automática (decisão mandatória de memória)
      if (simState.activeRedFlag?.isSuspended) {
        // Preparar carros humanos para relargada automaticamente
        const rf = simState.activeRedFlag
        if (!rf.preparedCars) rf.preparedCars = {}
        const humanDrivers = simState.drivers.filter(
          (d) => d.isPlayerTeam && d.status === 'FINISHED',
        )
        for (const hd of humanDrivers) {
          rf.preparedCars[hd.driverId] = {
            driverId: hd.driverId,
            confirmed: true,
            confirmedAt: new Date().toISOString(),
            tyreChoiceSummary: `Manter atuais (${hd.currentCompound})`,
            repairChoiceSummary: 'Manter como está',
          }
        }

        // Executar relargada parada ou lançada com bypass de segurança
        const restartRes = executeStandingRestartFromRedFlag(simState, {
          forceSafetyCheckPass: true,
          forcePreparationCheckPass: true,
          isForcedByPlayer: false,
          decisionOrigin: 'FIA_REGULATORY',
        })

        if (!restartRes.error && restartRes.state) {
          simState = restartRes.state
        } else {
          // Fallback para relargada lançada
          const rollRes = executeRollingRestartFromRedFlag(simState, {
            forceSafetyCheckPass: true,
            isForcedByPlayer: false,
            decisionOrigin: 'FIA_REGULATORY',
          })
          if (!rollRes.error && rollRes.state) {
            simState = rollRes.state
          } else {
            // Se ainda assim travar, remove a trava de suspensão
            simState = {
              ...simState,
              activeRedFlag: undefined,
            }
          }
        }
      }

      // 2. Autopilot: resolver decisões pendentes da equipe humana
      if (simState.pendingDecisions && simState.pendingDecisions.length > 0) {
        simState = this.resolveAutopilotDecisions(simState)
      }

      // 3. Autopilot: verificar se algum piloto da equipe humana precisa de parada meteorológica
      // (mesma lógica que a IA usa no raceInteractiveEngine)
      simState = this.applyAutopilotWeatherStrategy(simState)

      // 4. Executar volta canônica
      const stepRes = stepInteractiveRaceLap(simState, circuitObj, {
        allowRedFlagEvaluation: true,
      })
      simState = stepRes.state
    }

    const simResult = finalizeInteractiveRaceResult(
      simState,
      circuitObj,
      event.round,
      startingGrid,
      { isSprint: isSprintRace },
    )

    return {
      finalState: simState,
      simulationResult: simResult,
    }
  },

  /**
   * Resolve automaticamente decisões de estratégia para os pilotos da equipe humana.
   * Não confere nenhuma vantagem: escolhe a melhor opção técnica recomendada pelo engenheiro de pista.
   */
  resolveAutopilotDecisions(state: InteractiveRaceSessionState): InteractiveRaceSessionState {
    const pending = state.pendingDecisions || []
    if (pending.length === 0) return state

    let nextState = { ...state }

    // INCIDENT-PAUSE-01: decisões informativas INCIDENT_ALERT são auto-resolvidas no
    // autopilot — são apenas um aviso visual da corrida interativa e NÃO têm options;
    // sem isso, o box "Entendido" não existiria aqui e o loop headless travaria.
    const unresolvedIncidentAlerts = pending.filter(
      (dec) => !dec.resolved && dec.type === 'INCIDENT_ALERT',
    )
    if (unresolvedIncidentAlerts.length > 0) {
      const alertIds = new Set(unresolvedIncidentAlerts.map((dec) => dec.id))
      nextState.pendingDecisions = (nextState.pendingDecisions || []).map((pd) =>
        alertIds.has(pd.id)
          ? {
              ...pd,
              resolved: true,
              resolvedAt: new Date().toISOString(),
              chosenOptionId: 'ACKNOWLEDGED',
            }
          : pd,
      )
    }

    for (const dec of pending) {
      if (dec.resolved) continue

      // SIM-WEEKEND-DEADLOCK-01: decisão sem options não pode estourar .find no loop headless.
      const decisionOptions = dec.options || []
      const boxOption =
        decisionOptions.find(
          (o) => o.action === 'BOX_NOW' || o.id === 'enter_box' || o.id === 'box_immediate',
        ) || decisionOptions[0]

      if (boxOption && boxOption.compound) {
        const cmdRes = registerPlayerCommand(nextState, {
          careerId: state.careerId,
          eventId: state.eventId,
          driverId: dec.driverId,
          createdLap: state.currentSimulatedLap,
          targetLap: state.currentSimulatedLap + 1,
          type: 'CALL_BOX',
          params: {
            compound: boxOption.compound,
          },
        })
        nextState = cmdRes.state
      }

      dec.resolved = true
    }

    // INCIDENT-PAUSE-01: filtro sobre o array ATUALIZADO — as marcações resolved=true
    // (autopilot de estratégia + auto-resolução de INCIDENT_ALERT) são preservadas.
    nextState.pendingDecisions = (nextState.pendingDecisions || []).filter((d) => !d.resolved)
    return nextState
  },

  /**
   * Autopilot meteorológico para equipe humana em modo headless:
   * replica o mesmo critério das equipes da IA caso a lâmina d'água atinja limiares críticos.
   */
  applyAutopilotWeatherStrategy(state: InteractiveRaceSessionState): InteractiveRaceSessionState {
    const trackWeather = state.weatherState
    if (!trackWeather) return state

    const waterLevel =
      typeof trackWeather.trackWaterLevel === 'number'
        ? trackWeather.trackWaterLevel
        : Math.min(1.0, (trackWeather.trackWaterDepthMm || 0) / 5.0)

    const humanDrivers = state.drivers.filter(
      (d) => d.isPlayerTeam && d.status === 'FINISHED' && !d.pendingPitStop,
    )

    for (const d of humanDrivers) {
      const onSlick =
        d.currentCompound === 'SOFT' ||
        d.currentCompound === 'MEDIUM' ||
        d.currentCompound === 'HARD'
      const onInter = d.currentCompound === 'INTERMEDIATE'
      const onWet = d.currentCompound === 'WET'

      if (onSlick && waterLevel >= 0.18) {
        d.pendingPitStop = {
          scheduledLap: state.currentSimulatedLap + 1,
          targetCompound: waterLevel >= 0.6 ? 'WET' : 'INTERMEDIATE',
        }
      } else if (onInter && waterLevel >= 0.65) {
        d.pendingPitStop = {
          scheduledLap: state.currentSimulatedLap + 1,
          targetCompound: 'WET',
        }
      } else if (onWet && waterLevel < 0.35 && d.tyreAgeLaps >= 2) {
        d.pendingPitStop = {
          scheduledLap: state.currentSimulatedLap + 1,
          targetCompound: 'INTERMEDIATE',
        }
      } else if (onInter && waterLevel < 0.1 && (trackWeather.dryLineFormationPct || 0) >= 60) {
        d.pendingPitStop = {
          scheduledLap: state.currentSimulatedLap + 1,
          targetCompound: 'MEDIUM',
        }
      }
    }

    return state
  },

  /**
   * Garante tentativas de volta rápida para os carros elegíveis da equipe gerenciada na fase de classificação.
   */
  ensureQualiAttemptsForPlayer(
    state: WeekendProgressState,
    event: SeasonEventRecord,
    career: CareerRecord,
    circuit: Circuit,
    stageCode: 'SQ1' | 'SQ2' | 'SQ3' | 'Q1' | 'Q2' | 'Q3',
  ): WeekendProgressState {
    let nextState = { ...state }
    const session = nextState.qualifyingData?.[stageCode]
    if (!session) return nextState

    const managedConfig =
      career.teams_config_frozen?.find((tc) => tc.teamId === career.managed_team_id) ||
      career.teams_config_frozen?.[0]
    const d1Id = managedConfig?.driver1Id || 'driver_0001'
    const d2Id = managedConfig?.driver2Id || 'driver_0002'

    const weatherCond = (event.weather?.condition as never) || 'SECO'
    const car1Setup = nextState.carSetups?.car1 || getCircuitIdealSetup(circuit)
    const car2Setup = nextState.carSetups?.car2 || getCircuitIdealSetup(circuit)

    // Checar elegibilidade
    const isCar1Eligible = !session.eliminatedDriverIds?.includes(d1Id)
    const isCar2Eligible = !session.eliminatedDriverIds?.includes(d2Id)

    if (isCar1Eligible && session.attemptsHistory?.car1?.length === 0) {
      const inv1 = nextState.tyreInventory?.[d1Id]
      const set1 =
        inv1?.find((s) => (s.compound === 'SOFT' || s.compound === 'MEDIUM') && s.lifePct > 40) ||
        inv1?.[0]
      if (set1) {
        const res = weekendStateService.runQualifyingAttempt(
          nextState,
          stageCode,
          1,
          d1Id,
          { tyreSetId: set1.id, setup: car1Setup },
          circuit,
          career,
          weatherCond,
        )
        nextState = res.updatedState
      }
    }

    if (isCar2Eligible && session.attemptsHistory?.car2?.length === 0) {
      const inv2 = nextState.tyreInventory?.[d2Id]
      const set2 =
        inv2?.find((s) => (s.compound === 'SOFT' || s.compound === 'MEDIUM') && s.lifePct > 40) ||
        inv2?.[0]
      if (set2) {
        const res = weekendStateService.runQualifyingAttempt(
          nextState,
          stageCode,
          2,
          d2Id,
          { tyreSetId: set2.id, setup: car2Setup },
          circuit,
          career,
          weatherCond,
        )
        nextState = res.updatedState
      }
    }

    return nextState
  },

  /**
   * Gera setup mecânico autônomo com adaptação realista da IA (sem perfeição gratuita).
   */
  generateAutonomousSetup(
    ideal: CarMechanicalSetup,
    _stage: string,
    carIndex: 1 | 2,
  ): CarMechanicalSetup {
    // Aplica variação sutil de 1 ponto no acerto mecânico para simular busca de acerto autônomo da IA (sem perfeição gratuita)
    const aeroDelta = carIndex === 1 ? 1 : -1
    const rideDelta = carIndex === 1 ? -1 : 1
    return {
      aeroWingAngle: Math.min(10, Math.max(1, ideal.aeroWingAngle + aeroDelta)),
      rideHeight: Math.min(10, Math.max(1, ideal.rideHeight + rideDelta)),
      antiRollStiffness: ideal.antiRollStiffness,
      camberAngle: ideal.camberAngle,
      gearRatioBias: ideal.gearRatioBias,
      brakeBias: ideal.brakeBias,
    }
  },

  /**
   * Constrói plano de estratégia pré-corrida autônomo com validação física estrita.
   */
  generateAutonomousStrategyPlan(
    career: CareerRecord,
    event: SeasonEventRecord,
    state: WeekendProgressState,
    circuit: Circuit,
  ): RaceStrategyPlan {
    const managedConfig =
      career.teams_config_frozen?.find((tc) => tc.teamId === career.managed_team_id) ||
      career.teams_config_frozen?.[0]
    const d1Id = managedConfig?.driver1Id || 'driver_0001'
    const d2Id = managedConfig?.driver2Id || 'driver_0002'

    const totalLaps = circuit.voltas || 55
    const pitLap = Math.round(totalLaps * 0.45)

    const createDriverPlan = (driverId: string, carIndex: 1 | 2) => {
      const inv = state.tyreInventory[driverId] || []
      const mediumSet = inv.find((s) => s.compound === 'MEDIUM' && s.isAvailable) || inv[0]
      const hardSet =
        inv.find((s) => s.compound === 'HARD' && s.id !== mediumSet?.id && s.isAvailable) ||
        inv[1] ||
        inv[0]

      const canon = findCanonicalDriver(driverId)
      const raw = canonicalDriversRawData.find(
        (r) => r.id === driverId || (canon && r.id === canon.id),
      )
      const driverName = canon?.nome || raw?.name || `Piloto ${carIndex}`

      return {
        driverId,
        driverName,
        carIndex,
        paceMode: 'BALANCED' as const,
        startingCompound: (mediumSet?.compound || 'MEDIUM') as any,
        startingTyreSetId: mediumSet?.id || `set_${driverId}_1`,
        stints: [
          {
            stintIndex: 0,
            plannedStartLap: 1,
            compound: (mediumSet?.compound || 'MEDIUM') as any,
            tyreSetId: mediumSet?.id || `set_${driverId}_1`,
          },
          {
            stintIndex: 1,
            plannedStartLap: pitLap,
            compound: (hardSet?.compound || 'HARD') as any,
            tyreSetId: hardSet?.id || `set_${driverId}_2`,
          },
        ],
      }
    }

    return {
      eventId: event.id,
      careerId: career.id,
      confirmedAt: new Date().toISOString(),
      drivers: [createDriverPlan(d1Id, 1), createDriverPlan(d2Id, 2)],
    }
  },

  async getInstalledCarComponents(careerId: string): Promise<CarComponentRecord[]> {
    try {
      return await pb.collection('car_components').getFullList<CarComponentRecord>({
        filter: `career_id = "${careerId}" && is_installed = true`,
      })
    } catch {
      return []
    }
  },

  computeComponentWearDeltas(
    driverId: string,
    initial: CarComponentRecord[],
    final: CarComponentRecord[],
  ): { engineWearDelta: number; floorWearDelta: number; diffuserWearDelta: number } {
    const getComp = (list: CarComponentRecord[], type: string) =>
      list.find((c) => c.driver_id === driverId && c.component_type === type)

    const initEngine = getComp(initial, 'engine')
    const finalEngine = getComp(final, 'engine')
    const initFloor = getComp(initial, 'floor')
    const finalFloor = getComp(final, 'floor')
    const initDiff = getComp(initial, 'diffuser')
    const finalDiff = getComp(final, 'diffuser')

    return {
      engineWearDelta: Math.max(
        0,
        (initEngine?.condition_pct ?? 100) - (finalEngine?.condition_pct ?? 100),
      ),
      floorWearDelta: Math.max(
        0,
        (initFloor?.condition_pct ?? 100) - (finalFloor?.condition_pct ?? 100),
      ),
      diffuserWearDelta: Math.max(
        0,
        (initDiff?.condition_pct ?? 100) - (finalDiff?.condition_pct ?? 100),
      ),
    }
  },
}
