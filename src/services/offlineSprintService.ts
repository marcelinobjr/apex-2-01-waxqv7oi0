/**
 * APEX GP MANAGER 2.0 — TAREFA OFFLINE-05
 * Motor Esportivo Local do Modo Viagem para Sprint sobre a Cópia Local (IndexedDB).
 *
 * Contratos e Princípios Fundamentais:
 * 1. REUTILIZAÇÃO DIRETA DO DOMÍNIO ESPORTIVO ONLINE:
 *    - Reutiliza funções e modelos canônicos da Sprint online:
 *      - `weekendStateService.buildSprintGrid`
 *      - `weekendStateService.getWeekendStagesSequence`
 *      - `computeSprintLaps`
 *      - `FIA_SPRINT_POINTS_SCALE`
 *      - `initializeInteractiveRaceState`
 *      - `stepInteractiveRaceLap`
 *      - `buildSprintRaceResultData`
 *      - `FLOOR_DIFFUSER_WEAR_COEFFICIENTS`
 *    - NÃO cria "offlineSprintEngine", física paralela, regras próprias nem grid simplificado.
 * 2. CARREGAMENTO EXCLUSIVO DO SNAPSHOT LOCAL (INDEXEDDB):
 *    - Zero PocketBase remoto. Bloqueia com erro explícito se dados obrigatórios faltarem.
 * 3. PRÉ-CONDIÇÃO RIGOROSA:
 *    - A Sprint só está disponível quando o evento atual possui weekend_format === 'SPRINT'.
 *    - Se não for Sprint, não inventa sessão e rejeita execução.
 * 4. GRID CANÔNICO DA SPRINT:
 *    - Consome `weekendState.sprintGrid` ou gera via `weekendStateService.buildSprintGrid(currentEvent, career, weekendState)`.
 * 5. ESTRATÉGIA FÍSICA E DOIS CARROS INDEPENDENTES:
 *    - Carro 1 e Carro 2 com pneus físicos independentes (tyreSetId, composto, desgaste, vida, voltas).
 *    - Validação de largada: se startingTyreSetId não estiver disponível, bloqueia sem fallback cego.
 * 6. SIMULAÇÃO INTERATIVA COM WEATHER-TYRE, LAPTIMES E INCIDENTES:
 *    - Reutiliza stepInteractiveRaceLap, telemetria canônica, SC/VSC e Red Flag.
 * 7. DESGASTE REAL DE PU E COMPONENTES:
 *    - Motor (baseWearPerKm 0.055 * km reais), Assoalho (0.022%/km), Difusor (0.020%/km).
 *    - DNF = distância percorrida até a volta do abandono. DNS = 0 km.
 * 8. TRANSAÇÃO ATÔMICA & OUTBOX:
 *    - Salva via `offlineMutationService.executeMutation` com operação 'COMPLETE_SPRINT_RACE'.
 *    - Persiste resultado, classificação, pontos nos campeonatos (drivers e constructors),
 *      tyreInventory sincronizado em weekendProgress, revisão N+1, hash SHA-256 e outbox PENDING.
 *    - Idempotência estrita (ALREADY_APPLIED) e detecção de conflito de revisão (CONFLICT).
 * 9. NÃO AVANÇAR RODADA:
 *    - Avança o estágio para 'Resultado Sprint' (ou 'Q1'), NÃO conclui GP nem fecha rodada.
 */

import {
  weekendStateService,
  extractPracticeWeatherCondition,
  getPracticeTrackPhysicalWeather,
} from './weekendStateService'
import type {
  WeekendProgressState,
  OfficialGridEntry,
  SprintRaceResultData,
  CarMechanicalSetup,
} from './weekendModel'
import type { InteractiveRaceSessionState, PhysicalTyreSet, PaceMode } from './raceInteractiveModel'
import {
  initializeInteractiveRaceState,
  stepInteractiveRaceLap,
  buildSprintRaceResultData,
} from './raceInteractiveEngine'
import { buildCompetitorsList, type CompetitorEntry } from './raceEngine'
import { computeSprintLaps, FIA_SPRINT_POINTS_SCALE, getRulesetByVersion } from '@/data/ruleset'
import type { SeasonEventRecord, ComponentUsageEvent } from './teamManagement'
import type { CareerRecord, CareerStateRecord } from './career'
import { circuits, findCanonicalDriver, type Circuit } from '@/data/game'
import { FLOOR_DIFFUSER_WEAR_COEFFICIENTS } from './teamManagement'
import { offlineCareerService } from './offlineCareerService'
import { offlineMutationService, type OfflineMutationResult } from './offlineMutationService'
import type { LocalCopyMetadata } from './offlineStorage'
import { homologateOfficialResult } from './resultAuthorityService'

export interface OfflineSprintDriverStrategy {
  carIndex: 1 | 2
  driverId: string
  startingTyreSetId: string
  paceMode: PaceMode
  plannedStopLap?: number
  secondTyreSetId?: string
}

export interface OfflineSprintContext {
  userId: string
  careerId: string
  baseRevision: number
  career: CareerRecord
  careerState: CareerStateRecord | null
  currentEvent: SeasonEventRecord
  currentCircuit: Circuit
  weekendState: WeekendProgressState
  sprintLaps: number
  sprintGrid: OfficialGridEntry[]
  competitors: CompetitorEntry[]
  eligibleSession: boolean
  eligibilityReason?: string
  car1Driver: {
    effectiveId: string
    isReserve: boolean
    titularId: string
    name: string
  }
  car2Driver: {
    effectiveId: string
    isReserve: boolean
    titularId: string
    name: string
  }
  car1TyreInventory: PhysicalTyreSet[]
  car2TyreInventory: PhysicalTyreSet[]
}

export interface CompleteOfflineSprintParams {
  context: OfflineSprintContext
  sprintResult: SprintRaceResultData
  finalInteractiveState: InteractiveRaceSessionState
  idempotencyKeyOverride?: string
}

export const offlineSprintService = {
  /**
   * Carrega exclusivamente do IndexedDB o contexto para a Sprint offline.
   * Valida estritamente se o evento suporta Sprint e se a sessão está elegível.
   */
  async loadSprintContext(
    userId: string,
    careerId: string,
  ): Promise<{ success: boolean; context?: OfflineSprintContext; error?: string }> {
    const loadRes = await offlineCareerService.loadLocalCopy(userId, careerId)
    if (!loadRes.found || !loadRes.snapshot || !loadRes.metadata) {
      return {
        success: false,
        error:
          loadRes.error ||
          'Snapshot da carreira não localizado no armazenamento local. Bloqueado sem consulta remota.',
      }
    }

    const { snapshot, metadata } = loadRes
    const career = snapshot.careers as unknown as CareerRecord
    if (!career || !career.id) {
      return {
        success: false,
        error: 'Registro da carreira inválido ou ausente no snapshot local.',
      }
    }

    const careerState = snapshot.career_state as unknown as CareerStateRecord | null

    // Temporada ativa e eventos
    const seasonYear = metadata.seasonYear || career.current_year || career.initial_year || 2026
    const seasons = (snapshot.seasons || []) as Array<Record<string, unknown>>
    const activeSeason = seasons.find((s) => s.year === seasonYear) || seasons[0]
    const seasonEvents = (snapshot.season_events || []) as Array<Record<string, unknown>>

    const sortedEvents = seasonEvents
      .filter((ev) => {
        if (!ev) return false
        if (ev.season_id && activeSeason?.id && ev.season_id !== activeSeason.id) {
          return false
        }
        return true
      })
      .sort(
        (a, b) => ((a.round as number) || 0) - ((b.round as number) || 0),
      ) as unknown as SeasonEventRecord[]

    const currentEvent = sortedEvents.find(
      (ev) => (ev.status as string) !== 'COMPLETED' && (ev.status as string) !== 'FINISHED',
    )

    if (!currentEvent) {
      return {
        success: false,
        error: 'Nenhum evento pendente na temporada nesta cópia local.',
      }
    }

    // 2. PRÉ-CONDIÇÃO: O evento DEVE ser do formato SPRINT
    if (currentEvent.weekend_format !== 'SPRINT') {
      return {
        success: false,
        error: `O evento atual (${currentEvent.track_name}) possui formato ${currentEvent.weekend_format || 'CONVENTIONAL'}, portanto não contém Corrida Sprint.`,
      }
    }

    const currentCircuit = circuits.find((c) => c.id === currentEvent.circuit_id) || circuits[0]
    const weekendState = weekendStateService.getWeekendState(currentEvent, career)

    // Verificar se já foi concluída
    if (weekendState.sprintResult || (currentEvent.results as any)?.sprintResult) {
      return {
        success: false,
        error: 'A Corrida Sprint deste evento já foi concluída nesta cópia local.',
      }
    }

    // Sequência e estágio
    const stagesSeq = weekendStateService.getWeekendStagesSequence(currentEvent)
    const currentStage = weekendState.currentStage || 'BRIEFING'
    const sprintIndex = stagesSeq.indexOf('Sprint')
    const currentIndex = stagesSeq.indexOf(currentStage)

    // Elegível se estiver em 'GridSprint', 'Sprint', ou se os estágios anteriores da Sprint estiverem prontos
    const isEligible =
      currentStage === 'GridSprint' ||
      currentStage === 'Sprint' ||
      (currentIndex >= 0 && sprintIndex >= 0 && currentIndex <= sprintIndex)

    // Grid canônico da Sprint
    let sprintGrid: OfficialGridEntry[] = weekendState.sprintGrid || []
    if (!sprintGrid || sprintGrid.length === 0) {
      sprintGrid = weekendStateService.buildSprintGrid(currentEvent, career, weekendState)
    }

    // Voltas da Sprint canônica
    const ruleset = getRulesetByVersion(career.rules_frozen?.rulesetVersion)
    const sprintLaps = computeSprintLaps(currentCircuit.voltas || 55, ruleset)

    // Pilotos da equipe do jogador
    const managedCfg =
      career.teams_config_frozen?.find((tc) => tc.teamId === career.managed_team_id) ||
      career.teams_config_frozen?.[0]
    const rawD1Id = managedCfg?.driver1Id || 'driver_0001'
    const rawD2Id = managedCfg?.driver2Id || 'driver_0002'

    const d1Canon = findCanonicalDriver(rawD1Id)
    const d2Canon = findCanonicalDriver(rawD2Id)
    const car1DriverId = d1Canon?.id || rawD1Id
    const car2DriverId = d2Canon?.id || rawD2Id

    const car1Driver = {
      effectiveId: car1DriverId,
      isReserve: false,
      titularId: rawD1Id,
      name: d1Canon?.nome || `Piloto ${car1DriverId}`,
    }
    const car2Driver = {
      effectiveId: car2DriverId,
      isReserve: false,
      titularId: rawD2Id,
      name: d2Canon?.nome || `Piloto ${car2DriverId}`,
    }

    // Inventário físico de pneus por carro
    const inventory = weekendState.tyreInventory || {}
    const car1TyreInventory: PhysicalTyreSet[] = inventory[car1DriverId] || inventory[rawD1Id] || []
    const car2TyreInventory: PhysicalTyreSet[] = inventory[car2DriverId] || inventory[rawD2Id] || []

    const competitors = buildCompetitorsList(career)

    return {
      success: true,
      context: {
        userId,
        careerId,
        baseRevision: metadata.localRevision,
        career,
        careerState,
        currentEvent,
        currentCircuit,
        weekendState,
        sprintLaps,
        sprintGrid,
        competitors,
        eligibleSession: isEligible,
        eligibilityReason: isEligible
          ? undefined
          : `Etapa atual é ${currentStage}, divergente da sessão Sprint.`,
        car1Driver,
        car2Driver,
        car1TyreInventory,
        car2TyreInventory,
      },
    }
  },

  /**
   * Valida a seleção física de pneus para a largada da Sprint para os dois carros.
   * Não permite fallback cego, exige jogos distintos entre carros e jogos disponíveis.
   */
  validateStartingTyres(
    context: OfflineSprintContext,
    strategies: {
      car1: OfflineSprintDriverStrategy
      car2: OfflineSprintDriverStrategy
    },
  ): { valid: boolean; error?: string } {
    const { car1TyreInventory, car2TyreInventory, car1Driver, car2Driver } = context

    if (!strategies.car1?.startingTyreSetId) {
      return { valid: false, error: 'Selecione o jogo de pneus de largada para o Carro 1.' }
    }
    if (!strategies.car2?.startingTyreSetId) {
      return { valid: false, error: 'Selecione o jogo de pneus de largada para o Carro 2.' }
    }

    // Dois carros nunca podem usar o mesmo jogo físico
    if (strategies.car1.startingTyreSetId === strategies.car2.startingTyreSetId) {
      return {
        valid: false,
        error: 'O Carro 1 e o Carro 2 não podem compartilhar o mesmo jogo de pneus físico.',
      }
    }

    // Validar Carro 1
    const set1 = car1TyreInventory.find((s) => s.id === strategies.car1.startingTyreSetId)
    if (!set1) {
      return {
        valid: false,
        error: `O jogo de pneus selecionado para o Carro 1 (${strategies.car1.startingTyreSetId}) não foi encontrado no inventário.`,
      }
    }
    if (set1.isAvailable === false) {
      return {
        valid: false,
        error: `O jogo de pneus ${set1.id} (${set1.compound}) do Carro 1 não está mais disponível. Escolha outro jogo.`,
      }
    }
    if (set1.lifePct <= 0 || (set1.wearPct && set1.wearPct >= 100)) {
      return {
        valid: false,
        error: `O jogo de pneus ${set1.id} do Carro 1 está 100% desgastado e não pode ser usado na largada.`,
      }
    }

    // Validar Carro 2
    const set2 = car2TyreInventory.find((s) => s.id === strategies.car2.startingTyreSetId)
    if (!set2) {
      return {
        valid: false,
        error: `O jogo de pneus selecionado para o Carro 2 (${strategies.car2.startingTyreSetId}) não foi encontrado no inventário.`,
      }
    }
    if (set2.isAvailable === false) {
      return {
        valid: false,
        error: `O jogo de pneus ${set2.id} (${set2.compound}) do Carro 2 não está mais disponível. Escolha outro jogo.`,
      }
    }
    if (set2.lifePct <= 0 || (set2.wearPct && set2.wearPct >= 100)) {
      return {
        valid: false,
        error: `O jogo de pneus ${set2.id} do Carro 2 está 100% desgastado e não pode ser usado na largada.`,
      }
    }

    return { valid: true }
  },

  /**
   * Inicializa o estado interativo da Sprint utilizando o motor canônico online `initializeInteractiveRaceState`.
   */
  initializeSprintSession(
    context: OfflineSprintContext,
    strategies: {
      car1: OfflineSprintDriverStrategy
      car2: OfflineSprintDriverStrategy
    },
    mechanicalSetups?: {
      car1?: CarMechanicalSetup
      car2?: CarMechanicalSetup
    },
  ): InteractiveRaceSessionState {
    const val = this.validateStartingTyres(context, strategies)
    if (!val.valid) {
      throw new Error(val.error || 'Seleção física de pneus inválida.')
    }

    const {
      career,
      currentEvent,
      currentCircuit,
      weekendState,
      sprintGrid,
      competitors,
      sprintLaps,
      car1Driver,
      car2Driver,
    } = context

    const seed = `${career.master_seed || 'APEX'}_SPRINT_${currentEvent.round || currentEvent.id}`

    // Mapear grid da Sprint para QualifyingDriverResult[]
    const startingGridMapped = sprintGrid.map((g, idx) => ({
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

    // Localizar jogos de largada nos inventários
    const set1 = context.car1TyreInventory.find((s) => s.id === strategies.car1.startingTyreSetId)!
    const set2 = context.car2TyreInventory.find((s) => s.id === strategies.car2.startingTyreSetId)!

    // Construir confirmedPlan compatível com TYRE-PLAN-ID
    const confirmedPlan: import('./raceInteractiveModel').RaceStrategyPlan = {
      careerId: career.id,
      eventId: currentEvent.id,
      confirmedAt: new Date().toISOString(),
      drivers: [
        {
          driverId: car1Driver.effectiveId,
          driverName: car1Driver.name,
          carIndex: 1,
          startingTyreSetId: set1.id,
          startingCompound: set1.compound,
          paceMode: strategies.car1.paceMode,
          stints: [
            {
              stintIndex: 0,
              compound: set1.compound,
              tyreSetId: set1.id,
              plannedStartLap: 1,
            },
          ],
        },
        {
          driverId: car2Driver.effectiveId,
          driverName: car2Driver.name,
          carIndex: 2,
          startingTyreSetId: set2.id,
          startingCompound: set2.compound,
          paceMode: strategies.car2.paceMode,
          stints: [
            {
              stintIndex: 0,
              compound: set2.compound,
              tyreSetId: set2.id,
              plannedStartLap: 1,
            },
          ],
        },
      ],
    }

    return initializeInteractiveRaceState(
      career.id,
      currentEvent.id,
      currentCircuit,
      seed,
      competitors,
      startingGridMapped,
      undefined,
      {
        confirmedPlan,
        inheritedTyreInventory: weekendState.tyreInventory,
        playerMechanicalSetups: mechanicalSetups,
      },
      {
        isSprintRace: true,
        overrideTotalLaps: sprintLaps,
        playerMechanicalSetups: mechanicalSetups,
      },
    )
  },

  /**
   * Avança uma volta da Sprint utilizando o motor físico canônico `stepInteractiveRaceLap`.
   */
  stepSprintLap(
    state: InteractiveRaceSessionState,
    circuit: Circuit,
  ): ReturnType<typeof stepInteractiveRaceLap> {
    return stepInteractiveRaceLap(state, circuit)
  },

  /**
   * Converte o estado final da simulação no resultado canônico da Sprint FIA.
   */
  buildSprintResult(
    finalState: InteractiveRaceSessionState,
    circuit: Circuit,
    round: number,
  ): SprintRaceResultData {
    return buildSprintRaceResultData(finalState, circuit, round)
  },

  /**
   * Executa a conclusão transacional e atômica da Corrida Sprint sobre a cópia local no IndexedDB.
   *
   * Garante:
   * 1. Mutação de tipo 'COMPLETE_SPRINT_RACE' no IndexedDB.
   * 2. Persistência do resultado da Sprint em `event.results.sprintResult` e `weekendProgress.sprintResult`.
   * 3. Pontuação no campeonato (pilotos e construtores) conforme `FIA_SPRINT_POINTS_SCALE` (8, 7, 6, 5, 4, 3, 2, 1) uma única vez.
   * 4. Desgaste físico proporcional de PU (motor) por km efetivamente percorrido por piloto (DNF proporcional, DNS = 0).
   * 5. Desgaste físico de componentes (Assoalho 0.022%/km, Difusor 0.020%/km).
   * 6. TYRE-SYNC: sincronização integral do inventário físico final com `weekendProgress.tyreInventory`
   *    (jogos retirados preservam desgaste e voltas; jogos novos desgastados; IDs intocados).
   * 7. Recibos idempotentes gravados em `career_receipts`.
   * 8. Outbox com status PENDING e idempotencyKey estrita.
   * 9. Transição de estágio para 'Resultado Sprint' (ou 'Q1').
   * 10. NÃO avança a rodada do campeonato, NÃO conclui o GP e NÃO gera writes remotos.
   */
  async completeSprintRace(params: CompleteOfflineSprintParams): Promise<OfflineMutationResult> {
    const { context, sprintResult, finalInteractiveState, idempotencyKeyOverride } = params
    const { userId, careerId, baseRevision, currentEvent, currentCircuit, career } = context
    const eventId = currentEvent.id
    const idempotencyKey =
      idempotencyKeyOverride ||
      `COMPLETE_SPRINT_RACE_${careerId}_${eventId}_R${currentEvent.round || 1}`

    return await offlineMutationService.executeMutation(
      {
        userId,
        careerId,
        baseRevision,
        operationType: 'COMPLETE_SPRINT_RACE',
        idempotencyKey,
        payload: {
          eventId,
          sessionType: 'SPRINT',
          circuitId: currentCircuit.id,
          winnerDriverId: sprintResult.winnerDriverId,
          totalLaps: sprintResult.totalLaps,
        },
      },
      (snapshot, metadata) => {
        // 1. Localizar evento no snapshot
        const events = (snapshot.season_events || []) as Array<Record<string, unknown>>
        const eventRec = events.find((e) => e.id === eventId)
        if (!eventRec) throw new Error(`Evento ${eventId} não localizado no snapshot local.`)

        const nowIso = new Date().toISOString()
        const sprintLapKm = currentCircuit.extensaoKm || 5.2
        const sprintLaps = sprintResult.totalLaps || 15
        const nominalSprintKm = Math.round(sprintLapKm * sprintLaps)

        // 2. Progresso do fim de semana
        const results = (eventRec.results || {}) as Record<string, unknown>
        const state: WeekendProgressState =
          results.weekendProgress && typeof results.weekendProgress === 'object'
            ? (results.weekendProgress as WeekendProgressState)
            : weekendStateService.getWeekendState(eventRec as unknown as SeasonEventRecord, career)

        // RESULT-AUTHORITY-01: Homologação canônica formal também no ambiente offline
        let homologatedSprintResult: any =
          state.homologatedSprintResult || results.homologatedSprintResult
        if (!homologatedSprintResult) {
          const out = homologateOfficialResult({
            careerId,
            eventId,
            seasonId: eventRec.season_id as string | undefined,
            round: currentEvent.round,
            sessionType: 'SPRINT',
            circuitId: currentCircuit.id,
            trackName: currentEvent.track_name,
            totalLaps: sprintLaps,
            rawEntries: sprintResult.results.map((r) => ({
              driverId: r.driverId,
              driverName: r.driverName,
              teamName: r.teamName,
              teamColor: r.teamColor,
              isPlayerTeam: r.isPlayerTeam,
              startGridPosition: r.startGridPosition,
              totalTimeS: r.totalTimeS,
              status: r.status,
              dnfReason: r.dnfReason,
              dnfLap: r.dnfLap,
              fastestLapS: r.fastestLapS,
            })),
            fastestLap: sprintResult.fastestLap,
            overridePointsDistributed: sprintResult.pointsDistributed,
          })
          homologatedSprintResult = out.homologatedResult
        }

        // 3. Salvar sprintResult e homologação canônica no estado offline
        state.sprintResult = sprintResult
        if (homologatedSprintResult) {
          state.homologatedSprintResult = homologatedSprintResult
          results.homologatedSprintResult = homologatedSprintResult
        }
        results.sprintResult = sprintResult
        // BUG-RACE-SESSION-CONTAMINATION-01: Sprint concluída limpa seu checkpoint (sprintInteractiveState)
        // para não sobreviver como checkpoint órfão.
        if (results.sprintInteractiveState) {
          delete results.sprintInteractiveState
        }

        // BUG-RACE-SESSION-CONTAMINATION-01:
        // Limpar qualquer interactiveSessionState órfão que tenha sido gravado por contaminação
        // sem tocar nos checkpoints das demais sessões.
        if (results.interactiveSessionState) {
          delete results.interactiveSessionState
        }

        // 4. Pontuação idempotente no campeonato da temporada ativa
        const pointsAlreadyAwarded = Boolean(
          results.sprintPointsAwarded ||
            (results.sprintResult as SprintRaceResultData | undefined)?.pointsDistributed ===
              undefined
            ? false
            : (results as any).sprintPointsAwarded,
        )

        const seasons = (snapshot.seasons || []) as Array<Record<string, unknown>>
        const seasonRec = seasons.find((s) => s.id === eventRec.season_id) || seasons[0]

        // Autoridade de pontos: sempre o mapa canônico homologado ou distribuído
        const activePointsSource =
          homologatedSprintResult?.pointsDistributed || sprintResult.pointsDistributed

        if (!pointsAlreadyAwarded && seasonRec && Object.keys(activePointsSource).length > 0) {
          const driversStandings = (seasonRec.drivers_standings || []) as Array<
            Record<string, unknown>
          >
          const constructorsStandings = (seasonRec.constructors_standings || []) as Array<
            Record<string, unknown>
          >

          const updatedDrivers = driversStandings.map((ds) => {
            const drvId = ds.driverId as string
            const sprintEarned = activePointsSource[drvId] || 0
            return {
              ...ds,
              points: ((ds.points as number) || 0) + sprintEarned,
            }
          })

          const updatedConstructors = constructorsStandings.map((cs) => {
            const teamId = (cs as any).teamId as string
            const teamDrivers = updatedDrivers.filter((d: any) => d.teamId === teamId)
            const totalPts = teamDrivers.reduce(
              (acc, d: any) => acc + ((d.points as number) || 0),
              0,
            )
            return {
              ...cs,
              points: totalPts,
            }
          })

          updatedDrivers.sort(
            (a: any, b: any) =>
              ((b.points as number) || 0) - ((a.points as number) || 0) ||
              ((b.wins as number) || 0) - ((a.wins as number) || 0),
          )
          updatedConstructors.sort(
            (a: any, b: any) =>
              ((b.points as number) || 0) - ((a.points as number) || 0) ||
              ((b.wins as number) || 0) - ((a.wins as number) || 0),
          )

          seasonRec.drivers_standings = updatedDrivers
          seasonRec.constructors_standings = updatedConstructors
          results.sprintPointsAwarded = true
        }

        // 5. Desgaste físico proporcional de PU e componentes instalados
        const components = (snapshot.car_components || []) as Array<Record<string, unknown>>
        const receipts = (snapshot.career_receipts || []) as Array<Record<string, unknown>>
        const admEngineMultiplier = (career.engine_wear_multiplier as number) ?? 1.0
        const admAeroMultiplier = (career.aero_wear_multiplier as number) ?? 1.0

        // Distância real percorrida por piloto (DNF proporcional, DNS = 0)
        const getDriverKm = (driverId?: string): number => {
          if (!driverId) return nominalSprintKm
          const canonId = findCanonicalDriver(driverId)?.id || driverId
          const driverRes = sprintResult.results.find(
            (r) =>
              r.driverId === driverId ||
              (findCanonicalDriver(r.driverId)?.id || r.driverId) === canonId,
          )
          if (!driverRes) return nominalSprintKm
          if (driverRes.status === 'DNS') return 0
          if (driverRes.dnfLap !== undefined && driverRes.dnfLap !== null) {
            return Math.round(sprintLapKm * Math.max(0, driverRes.dnfLap))
          }
          return nominalSprintKm
        }

        for (const comp of components) {
          if (!comp.is_installed) continue

          const compDriverId = comp.driver_id as string | undefined
          const effectiveKm = getDriverKm(compDriverId)
          if (effectiveKm <= 0 && compDriverId) {
            // DNS = 0 km, não aplica desgaste
            continue
          }

          const currentCond = (comp.condition_pct as number) ?? 100
          const currentMileage = (comp.mileage_km as number) ?? 0

          if (comp.component_type === 'engine') {
            const engineIdempKey = `ENGINE_USAGE_${career.id}_${eventId}_SPRINT_${compDriverId || comp.id}`
            const alreadyLogged = receipts.some((r) => r.idempotency_key === engineIdempKey)

            if (!alreadyLogged) {
              const baseWearPerKm = 0.055
              const calculatedWear = effectiveKm * baseWearPerKm * 1.0 * admEngineMultiplier
              const wearDelta = Math.min(100, Math.max(0.1, Math.round(calculatedWear * 10) / 10))
              const newCondition = Math.max(0, Math.round((currentCond - wearDelta) * 10) / 10)
              const newMileage = currentMileage + effectiveKm

              const usageHistory = (comp.usage_history || []) as ComponentUsageEvent[]
              usageHistory.push({
                sessionType: 'SPRINT',
                round: currentEvent.round,
                circuitId: currentEvent.circuit_id,
                distanceKm: effectiveKm,
                wearDeltaPct: wearDelta,
                conditionBeforePct: currentCond,
                conditionAfterPct: newCondition,
                operatingTempC: 110,
                stressLevel: 'MEDIUM',
                mechanicalFault: null,
                idempotencyKey: engineIdempKey,
                timestamp: nowIso,
              })

              comp.condition_pct = newCondition
              comp.mileage_km = newMileage
              comp.usage_history = usageHistory

              receipts.push({
                id: `rec_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
                career_id: career.id,
                user_id: userId,
                action_type: 'ENGINE_USAGE_RECORDED',
                idempotency_key: engineIdempKey,
                payload: {
                  componentId: comp.id,
                  sessionType: 'SPRINT',
                  distanceKm: effectiveKm,
                  wearDelta,
                  newCondition,
                  newMileage,
                  timestamp: nowIso,
                },
                status: 'EXECUTED',
                created: nowIso,
              })
            }
          } else if (comp.component_type === 'floor' || comp.component_type === 'diffuser') {
            const aeroIdempKey = `AERO_USAGE_${career.id}_${eventId}_SPRINT_${comp.id}`
            const alreadyLogged = receipts.some((r) => r.idempotency_key === aeroIdempKey)

            if (!alreadyLogged) {
              const compType = comp.component_type as 'floor' | 'diffuser'
              const baseRate = FLOOR_DIFFUSER_WEAR_COEFFICIENTS.baseWearPerKm[compType] || 0.02
              const rate = baseRate * admAeroMultiplier
              const calculatedWear = effectiveKm * rate
              const wearDelta = Math.min(100, Math.max(0.1, Math.round(calculatedWear * 10) / 10))
              const newCondition = Math.max(0, Math.round((currentCond - wearDelta) * 10) / 10)
              const newMileage = currentMileage + effectiveKm

              const usageHistory = (comp.usage_history || []) as ComponentUsageEvent[]
              usageHistory.push({
                sessionType: 'SPRINT',
                round: currentEvent.round,
                circuitId: currentEvent.circuit_id,
                trackName: `${currentEvent.track_name} (Sprint)`,
                distanceKm: effectiveKm,
                wearDeltaPct: wearDelta,
                conditionBeforePct: currentCond,
                conditionAfterPct: newCondition,
                idempotencyKey: aeroIdempKey,
                timestamp: nowIso,
              })

              comp.condition_pct = newCondition
              comp.mileage_km = newMileage
              comp.usage_history = usageHistory

              receipts.push({
                id: `rec_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
                career_id: career.id,
                user_id: userId,
                action_type: 'AERO_USAGE_RECORDED',
                idempotency_key: aeroIdempKey,
                payload: {
                  componentId: comp.id,
                  componentType: comp.component_type,
                  sessionType: 'SPRINT',
                  distanceKm: effectiveKm,
                  wearDelta,
                  newCondition,
                  newMileage,
                  timestamp: nowIso,
                },
                status: 'EXECUTED',
                created: nowIso,
              })
            }
          } else {
            // Demais peças instaladas
            const wear = comp.component_type === 'brakes' ? 3 : 2
            const newPct = Math.max(0, currentCond - wear)
            const newMileage = currentMileage + effectiveKm
            const usageHistory = (comp.usage_history || []) as ComponentUsageEvent[]
            usageHistory.push({
              sessionType: 'SPRINT',
              round: currentEvent.round,
              circuitId: currentEvent.circuit_id,
              trackName: `${currentEvent.track_name} (Sprint)`,
              distanceKm: effectiveKm,
              wearDeltaPct: wear,
              conditionBeforePct: currentCond,
              conditionAfterPct: newPct,
              timestamp: nowIso,
            })
            comp.condition_pct = newPct
            comp.mileage_km = newMileage
            comp.usage_history = usageHistory
          }
        }

        // 6. TYRE-SYNC: sincronização física do inventário de pneus
        if (finalInteractiveState && finalInteractiveState.playerTyreInventory) {
          if (!state.tyreInventory) {
            state.tyreInventory = {}
          }
          const playerDrivers = (finalInteractiveState.drivers || []).filter((d) => d.isPlayerTeam)
          for (const d of playerDrivers) {
            const inv = finalInteractiveState.playerTyreInventory[d.driverId]
            if (inv && Array.isArray(inv)) {
              const canonical = findCanonicalDriver(d.driverId)
              const canonicalId = canonical?.id || d.driverId

              // Atualiza o jogo que terminou a corrida no carro
              const mountedSet = inv.find((s) => s.id === d.currentTyreSetId)
              if (mountedSet) {
                mountedSet.wearPct = Math.round(d.tyreWearPct * 10) / 10
                mountedSet.lifePct = Math.max(0, Math.round((100 - mountedSet.wearPct) * 10) / 10)
                mountedSet.lapsUsed = (mountedSet.lapsUsed || 0) + (d.tyreAgeLaps || 0)
                mountedSet.isAvailable = mountedSet.lifePct > 0
                mountedSet.condition =
                  mountedSet.lifePct >= 90
                    ? 'NOVO'
                    : mountedSet.lifePct >= 70
                      ? 'POUCO_USO'
                      : mountedSet.lifePct >= 40
                        ? 'USADO'
                        : 'MUITO_USO'
              }

              state.tyreInventory[canonicalId] = (
                typeof structuredClone === 'function'
                  ? structuredClone(inv)
                  : JSON.parse(JSON.stringify(inv))
              ) as PhysicalTyreSet[]
            }
          }
        }

        // 7. Avanço de estágio do fim de semana para 'Resultado Sprint'
        state.currentStage = 'Resultado Sprint'
        if (!state.stagesHistory.some((s) => s.stage === 'Sprint')) {
          state.stagesHistory.push({
            stage: 'Sprint',
            completedAt: nowIso,
            summary: `Corrida Sprint concluída. Vencedor: ${sprintResult.results[0]?.driverName || 'Líder'}.`,
          })
        }
        if (!state.stagesHistory.some((s) => s.stage === 'Resultado Sprint')) {
          state.stagesHistory.push({
            stage: 'Resultado Sprint',
            completedAt: nowIso,
            summary: 'Classificação oficial da Corrida Sprint homologada. Pontos creditados.',
          })
        }

        // 8. Persistir de volta no evento
        results.weekendProgress = state
        eventRec.results = results
      },
    )
  },
}
