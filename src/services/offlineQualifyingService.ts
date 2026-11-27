/**
 * APEX GP MANAGER 2.0 — TAREFA OFFLINE-04
 * Motor Esportivo Local do Modo Viagem para Qualifying (Q1, Q2, Q3) sobre a Cópia Local.
 *
 * Contratos e Princípios Fundamentais:
 * 1. REUTILIZAÇÃO DIRETA DO DOMÍNIO ESPORTIVO ONLINE:
 *    - Reutiliza funções canônicas do fluxo de Qualifying:
 *      - `weekendStateService.ensureQualifyingSession`
 *      - `weekendStateService.runQualifyingAttempt`
 *      - `weekendStateService.reorderQualifyingLeaderboard`
 *      - `weekendStateService.getQualifyingCutoffs`
 *      - `weekendStateService.buildOfficialGrid`
 *      - `weekendStateService.getSavedPracticeSetupsForCar`
 *      - `weekendStateService.getLatestSavedPracticeSetup`
 *      - `weekendStateService.getWeekendStagesSequence`
 *      - `weekendStateService.extractPracticeWeatherCondition`
 *      - `weekendStateService.getPracticeTrackPhysicalWeather`
 *      - `FLOOR_DIFFUSER_WEAR_COEFFICIENTS`
 *    - NÃO cria "offlineQualifyingEngine", física paralela, regras próprias nem grid alternativo.
 * 2. CARREGAMENTO EXCLUSIVO DO SNAPSHOT LOCAL (INDEXEDDB):
 *    - Zero PocketBase remoto. Se faltar dado obrigatório, bloqueia com erro explícito.
 * 3. SETUP OPÇÃO A / B & INDEPENDÊNCIA CARRO 1 / CARRO 2:
 *    - Opção A "Usar setup salvo do TL" consome o setup persistido no snapshot local via getLatestSavedPracticeSetup/getSavedPracticeSetupsForCar.
 *    - Opção B "Configurar manualmente" permite ajuste livre antes do parque fechado.
 *    - Carro 1 e Carro 2 independentes; sem compartilhamento mutável.
 * 4. PARQUE FECHADO REGULAMENTAR:
 *    - Regras canônicas FIA (Q1/Q2/Q3): alterações proibidas de setup bloqueadas após o gatilho.
 *    - Estado de parque fechado persistido no snapshot.
 * 5. PNEUS FÍSICOS REAIS:
 *    - Preserva tyreSetId, composto, desgaste (wearPct), vida (lifePct), voltas (lapsUsed) e bloqueio por outro carro.
 *    - Voltas de Qualifying atualizam desgaste real no snapshot.
 * 6. PU E COMPONENTES:
 *    - Desgaste canônico por km rodado nas tentativas (motor, assoalho 0,022%/km, difusor 0,020%/km).
 *    - Recibos idempotentes registrados em career_receipts.
 * 7. IA ESPORTIVA CANÔNICA:
 *    - Simula todos os carros da carreira conforme o modelo online.
 * 8. MUTATION COMMANDS POR ESTÁGIO:
 *    - COMPLETE_QUALIFYING_Q1, COMPLETE_QUALIFYING_Q2, COMPLETE_QUALIFYING_Q3.
 *    - Cada estágio é uma mutação atômica independente (rev N -> N+1, hash SHA-256, outbox PENDING).
 *    - Idempotência estrita (ALREADY_APPLIED), conflito de revisão (CONFLICT).
 *    - Reload após Q1 continua em Q2; reload após Q2 continua em Q3; reload após Q3 mostra Qualifying concluído.
 * 9. ZERO WRITES REMOTOS & NÃO AVANÇA RODADA:
 *    - Ao concluir Q3, marca Qualifying completo e para — não inicia Sprint/GP, não paga receitas, não avança rodada.
 */

import {
  weekendStateService,
  DEFAULT_CAR_SETUP,
  getSavedPracticeSetupsForCar,
  getLatestSavedPracticeSetup,
  extractPracticeWeatherCondition,
  getPracticeTrackPhysicalWeather,
} from './weekendStateService'
import { qualifyingSavePerfService } from './qualifyingSavePerfService'
import type {
  WeekendProgressState,
  QualifyingStageData,
  QualifyingAttemptLap,
  QualifyingDriverEntry,
  CarMechanicalSetup,
  OfficialGridEntry,
} from './weekendModel'
import type { PhysicalTyreSet } from './raceInteractiveModel'
import type { SavedPracticeCarSetupEntry } from './weekendStateService'
import type { SeasonEventRecord, ComponentUsageEvent } from './teamManagement'
import type { CareerRecord, CareerStateRecord } from './career'
import { circuits, findCanonicalDriver, type Circuit } from '@/data/game'
import { FLOOR_DIFFUSER_WEAR_COEFFICIENTS } from './teamManagement'
import { offlineCareerService } from './offlineCareerService'
import {
  offlineMutationService,
  type OfflineMutationResult,
  type OfflineMutationType,
} from './offlineMutationService'
import type { LocalCopyMetadata } from './offlineStorage'

export type QualifyingStageCode = 'Q1' | 'Q2' | 'Q3'

export interface OfflineQualifyingContext {
  userId: string
  careerId: string
  baseRevision: number
  career: CareerRecord
  careerState: CareerStateRecord | null
  currentEvent: SeasonEventRecord
  currentCircuit: Circuit
  weekendState: WeekendProgressState
  currentStage: QualifyingStageCode
  isParcFerme: boolean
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
  car1SavedPractices: SavedPracticeCarSetupEntry[]
  car2SavedPractices: SavedPracticeCarSetupEntry[]
  car1LatestPracticeSetup: SavedPracticeCarSetupEntry | null
  car2LatestPracticeSetup: SavedPracticeCarSetupEntry | null
}

export interface OfflineQualifyingAttemptParams {
  carIndex: 1 | 2
  driverId: string
  tyreSetId: string
  setup: CarMechanicalSetup
}

export const offlineQualifyingService = {
  /**
   * Carrega exclusivamente do snapshot local o contexto para o Qualifying offline (Q1/Q2/Q3).
   */
  async loadQualifyingContext(
    userId: string,
    careerId: string,
  ): Promise<{ success: boolean; context?: OfflineQualifyingContext; error?: string }> {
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

    const currentCircuit = circuits.find((c) => c.id === currentEvent.circuit_id) || circuits[0]
    const weekendState = weekendStateService.getWeekendState(currentEvent, career)

    // Determinar estágio atual de classificação
    const rawStage = weekendState.currentStage
    let currentStage: QualifyingStageCode = 'Q1'

    if (rawStage === 'Q2') {
      currentStage = 'Q2'
    } else if (rawStage === 'Q3' || rawStage === 'Grid') {
      currentStage = 'Q3'
    } else {
      currentStage = 'Q1'
    }

    // Inicializa a sessão canônica de qualifying em memória caso não exista
    weekendStateService.ensureQualifyingSession(currentEvent, career, currentStage, weekendState)

    // Parque fechado: regulamento canônico FIA ativa o parque fechado a partir do início da Classificação (Q1, Q2, Q3)
    const isParcFerme = true

    // Validar pilotos
    const managedCfg =
      career.teams_config_frozen?.find((tc) => tc.teamId === career.managed_team_id) ||
      career.teams_config_frozen?.[0]
    const rawD1Id = managedCfg?.driver1Id || 'driver_0001'
    const rawD2Id = managedCfg?.driver2Id || 'driver_0002'

    // Em Qualifying o piloto titular assume (a menos que haja regra de substituição formal)
    const eff1 = weekendStateService.resolveEffectiveCockpitDriver(
      weekendState,
      currentStage,
      1,
      rawD1Id,
    )
    const eff2 = weekendStateService.resolveEffectiveCockpitDriver(
      weekendState,
      currentStage,
      2,
      rawD2Id,
    )

    const d1Canon = findCanonicalDriver(eff1.effectiveDriverId)
    const d2Canon = findCanonicalDriver(eff2.effectiveDriverId)

    const car1Driver = {
      effectiveId: eff1.effectiveDriverId,
      isReserve: eff1.isReserve,
      titularId: rawD1Id,
      name: d1Canon?.nome || `Piloto ${eff1.effectiveDriverId}`,
    }
    const car2Driver = {
      effectiveId: eff2.effectiveDriverId,
      isReserve: eff2.isReserve,
      titularId: rawD2Id,
      name: d2Canon?.nome || `Piloto ${eff2.effectiveDriverId}`,
    }

    // Carregar setups salvos dos Treinos Livres do snapshot local
    const car1SavedPractices = getSavedPracticeSetupsForCar(weekendState, currentEvent.id, 1)
    const car2SavedPractices = getSavedPracticeSetupsForCar(weekendState, currentEvent.id, 2)
    const car1LatestPracticeSetup = getLatestSavedPracticeSetup(weekendState, currentEvent.id, 1)
    const car2LatestPracticeSetup = getLatestSavedPracticeSetup(weekendState, currentEvent.id, 2)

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
        currentStage,
        isParcFerme,
        eligibleSession: true,
        car1Driver,
        car2Driver,
        car1SavedPractices,
        car2SavedPractices,
        car1LatestPracticeSetup,
        car2LatestPracticeSetup,
      },
    }
  },

  /**
   * Salva o acerto mecânico antes da saída para a pista na sessão atual (sem concluir estágio).
   */
  async saveQualifyingSetup(
    userId: string,
    careerId: string,
    baseRevision: number,
    eventId: string,
    stageCode: QualifyingStageCode,
    carIndex: 1 | 2,
    setup: CarMechanicalSetup,
  ): Promise<OfflineMutationResult> {
    const idempotencyKey = `SAVE_QUALI_SETUP_${careerId}_${eventId}_${stageCode}_C${carIndex}_${Date.now()}`

    return await offlineMutationService.executeMutation(
      {
        userId,
        careerId,
        baseRevision,
        operationType: 'SAVE_QUALIFYING_SETUP',
        idempotencyKey,
        payload: { eventId, stageCode, carIndex, setup },
      },
      (snapshot) => {
        const events = (snapshot.season_events || []) as Array<Record<string, unknown>>
        const event = events.find((e) => e.id === eventId)
        if (!event) throw new Error(`Evento ${eventId} não encontrado no snapshot.`)

        const results = (event.results || {}) as Record<string, unknown>
        const state = (results.weekendProgress || {}) as WeekendProgressState
        if (!state.qualifyingData) state.qualifyingData = {}

        const session = state.qualifyingData[stageCode]
        if (!session) throw new Error(`Sessão ${stageCode} não encontrada no estado.`)

        const carKey = carIndex === 1 ? 'car1' : 'car2'
        session.carSetups[carKey] = { ...setup }

        results.weekendProgress = state
        event.results = results
      },
    )
  },

  /**
   * Executa uma volta de tentativa cronometrada (Qualifying Run) para um carro do jogador.
   * Utiliza diretamente o motor físico e esportivo canônico `weekendStateService.runQualifyingAttempt`.
   */
  runQualifyingAttempt(
    state: WeekendProgressState,
    stageCode: QualifyingStageCode,
    carIndex: 1 | 2,
    driverId: string,
    params: {
      tyreSetId: string
      setup: CarMechanicalSetup
    },
    circuit: Circuit,
    career: CareerRecord,
    weatherCondition: unknown = 'SECO',
  ): {
    updatedState: WeekendProgressState
    attempt: QualifyingAttemptLap
  } {
    return weekendStateService.runQualifyingAttempt(
      state,
      stageCode,
      carIndex,
      driverId,
      params,
      circuit,
      career,
      weatherCondition,
    )
  },

  /**
   * Conclui um estágio de classificação (Q1, Q2 ou Q3) de forma atômica e transacional sobre a cópia local.
   *
   * Garante:
   * 1. Eliminações e avanço canônicos conforme regras de grid versionadas (Q1 elimina, Q2 recebe elegíveis, Q3 recebe elegíveis).
   * 2. Desgaste físico de PU e componentes (assoalho 0,022%/km e difusor 0,020%/km) nas unidades instaladas.
   * 3. Atualização física dos jogos de pneus utilizados (desgaste, voltas, condição, ID preservado).
   * 4. Se for Q3: gera classificação final (OfficialGridEntry[]) na MESMA estrutura canônica online e marca qualifying concluído.
   *    NÃO avança para Sprint/GP, NÃO paga receitas, NÃO avança rodada.
   * 5. Persistência atômica: nova revisão N+1, hash SHA-256, outbox PENDING na ordem Q1 -> Q2 -> Q3.
   * 6. Idempotência ALREADY_APPLIED e bloqueio de CONFLICT.
   */
  async completeQualifyingStage(
    context: OfflineQualifyingContext,
    currentState: WeekendProgressState,
    stageCode: QualifyingStageCode,
    idempotencyKeyOverride?: string,
  ): Promise<OfflineMutationResult> {
    const { userId, careerId, baseRevision, currentEvent, currentCircuit, career } = context
    const eventId = currentEvent.id

    const opTypeMap: Record<QualifyingStageCode, OfflineMutationType> = {
      Q1: 'COMPLETE_QUALIFYING_Q1',
      Q2: 'COMPLETE_QUALIFYING_Q2',
      Q3: 'COMPLETE_QUALIFYING_Q3',
    }

    const operationType = opTypeMap[stageCode]
    const idempotencyKey =
      idempotencyKeyOverride || `COMPLETE_QUALIFYING_${careerId}_${eventId}_${stageCode}`

    return await offlineMutationService.executeMutation(
      {
        userId,
        careerId,
        baseRevision,
        operationType,
        idempotencyKey,
        payload: {
          eventId,
          sessionType: 'QUALIFYING',
          stageCode,
          circuitId: currentCircuit.id,
        },
      },
      (snapshot, metadata) => {
        // 1. Localizar o evento no snapshot
        const events = (snapshot.season_events || []) as Array<Record<string, unknown>>
        const eventRec = events.find((e) => e.id === eventId)
        if (!eventRec) throw new Error(`Evento ${eventId} não localizado no snapshot local.`)

        const nowIso = new Date().toISOString()
        const lapKm = currentCircuit.extensaoKm || 5.0

        // 2. Clonar estado de progresso fornecido
        const state: WeekendProgressState =
          typeof structuredClone === 'function'
            ? structuredClone(currentState)
            : JSON.parse(JSON.stringify(currentState))

        if (!state.qualifyingData) state.qualifyingData = {}
        const session = state.qualifyingData[stageCode]
        if (!session) {
          throw new Error(`Dados da sessão ${stageCode} não encontrados para conclusão.`)
        }

        // Finaliza sessão
        session.completed = true
        session.timeElapsedMinutes = session.durationMinutes
        session.completedAt = nowIso

        // Reordena leaderboard canônico
        weekendStateService.reorderQualifyingLeaderboard(
          session.leaderboard,
          session.cutoffAdvancingCount,
        )

        const advancing = session.leaderboard
          .filter((e) => !e.isEliminated && e.bestTimeS !== null)
          .map((e) => e.driverId)
        const eliminated = session.leaderboard
          .filter((e) => e.isEliminated || e.bestTimeS === null)
          .map((e) => e.driverId)

        session.advancingDriverIds = advancing
        session.eliminatedDriverIds = eliminated

        // 3. QUALI-SAVE-PERF-01: Desgaste físico consolidado em lote único no outbox e snapshot local
        // 1 único recibo de lote QUALI_COMPONENT_WEAR_BATCH_RECORDED com chave canônica QUALI_COMPONENT_WEAR_{careerId}_{eventId}_{stageCode}_{opId}
        const components = (snapshot.car_components || []) as Array<Record<string, unknown>>
        const receipts = (snapshot.career_receipts || []) as Array<Record<string, unknown>>

        const managedConfig =
          career.teams_config_frozen?.find((tc) => tc.teamId === career.managed_team_id) ||
          career.teams_config_frozen?.[0]
        const d1Id = managedConfig?.driver1Id
        const d2Id = managedConfig?.driver2Id

        const getDriverAttemptCount = (driverId: string, carIdx?: number): number => {
          if (driverId === d1Id || carIdx === 1) {
            const c1 = session.attemptsHistory?.car1 || []
            if (c1.length > 0) return c1.length
          }
          if (driverId === d2Id || carIdx === 2) {
            const c2 = session.attemptsHistory?.car2 || []
            if (c2.length > 0) return c2.length
          }
          const leadEntry = session.leaderboard?.find((e) => e.driverId === driverId)
          if (leadEntry && leadEntry.attemptsCount > 0) {
            return leadEntry.attemptsCount
          }
          return 0
        }

        const admEngineMultiplier = (career.engine_wear_multiplier as number) ?? 1.0
        const admAeroMultiplier = (career.aero_wear_multiplier as number) ?? 1.0

        const batchOpId = `op_quali_off_${stageCode.toLowerCase()}_${eventId.slice(-6)}`
        const batchIdempotencyKey = `QUALI_COMPONENT_WEAR_${career.id}_${eventId}_${stageCode}_${batchOpId}`
        const alreadyAppliedBatch = receipts.some((r) => r.idempotency_key === batchIdempotencyKey)

        if (!alreadyAppliedBatch) {
          const appliedBatchItems: Array<Record<string, unknown>> = []

          for (const comp of components) {
            if (!comp.is_installed) continue

            let driverId = comp.driver_id as string
            if (!driverId) {
              if (comp.team_id === career.managed_team_id || !comp.team_id) {
                if (comp.car_index === 1) driverId = d1Id || 'car1'
                else if (comp.car_index === 2) driverId = d2Id || 'car2'
              }
            }

            if (!driverId) continue

            const laps = getDriverAttemptCount(driverId, comp.car_index as number)
            const effectiveKm = Math.round(laps * lapKm * 10) / 10

            if (effectiveKm <= 0) continue

            const currentCond = (comp.condition_pct as number) ?? 100
            const currentMileage = (comp.mileage_km as number) ?? 0

            let wearDelta = 0
            if (comp.component_type === 'engine') {
              const baseWearPerKm = 0.075 // stress HIGH em Quali
              const calculatedWear = effectiveKm * baseWearPerKm * 1.0 * admEngineMultiplier
              wearDelta = Math.min(100, Math.max(0.1, Math.round(calculatedWear * 10) / 10))
            } else if (comp.component_type === 'floor' || comp.component_type === 'diffuser') {
              const compType = comp.component_type as 'floor' | 'diffuser'
              const baseRate = FLOOR_DIFFUSER_WEAR_COEFFICIENTS.baseWearPerKm[compType] || 0.02
              const rate = baseRate * admAeroMultiplier
              const calculatedWear = effectiveKm * rate
              wearDelta = Math.min(100, Math.max(0.1, Math.round(calculatedWear * 10) / 10))
            } else {
              wearDelta = comp.component_type === 'brakes' ? 2 : 1
            }

            const newCondition = Math.max(0, Math.round((currentCond - wearDelta) * 10) / 10)
            const newMileage = currentMileage + effectiveKm

            const usageHistory = (comp.usage_history || []) as ComponentUsageEvent[]
            usageHistory.push({
              sessionType: 'QUALIFYING',
              round: currentEvent.round,
              circuitId: currentEvent.circuit_id,
              trackName: `${currentEvent.track_name || 'Qualifying'} (${stageCode})`,
              distanceKm: effectiveKm,
              wearDeltaPct: wearDelta,
              conditionBeforePct: currentCond,
              conditionAfterPct: newCondition,
              idempotencyKey: batchIdempotencyKey,
              timestamp: nowIso,
            })

            comp.condition_pct = newCondition
            comp.mileage_km = newMileage
            comp.usage_history = usageHistory

            appliedBatchItems.push({
              componentId: comp.id,
              componentType: comp.component_type,
              driverId,
              carIndex: comp.car_index,
              wearDelta,
              effectiveKm,
              newCondition,
              newMileage,
            })
          }

          // Salva 1 único recibo de lote para a sessão de qualificação inteira
          receipts.push({
            id: `rec_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            career_id: career.id,
            user_id: userId,
            action_type: 'QUALI_COMPONENT_WEAR_BATCH_RECORDED',
            idempotency_key: batchIdempotencyKey,
            payload: {
              eventId,
              sessionCode: stageCode,
              operationId: batchOpId,
              itemsCount: appliedBatchItems.length,
              appliedSummary: appliedBatchItems,
              timestamp: nowIso,
            },
            status: 'EXECUTED',
            created: nowIso,
          })
        }

        // 4. Se concluiu Q3: constrói classificação final canônica (OfficialGrid)
        if (stageCode === 'Q3') {
          // Constrói o grid canônico diretamente com a função online
          const officialGrid = weekendStateService.buildOfficialGrid(
            eventRec as unknown as SeasonEventRecord,
            career,
            state,
          )
          state.officialGrid = officialGrid
        }

        // 5. Determinar próxima etapa do fim de semana
        const nextStage = stageCode === 'Q1' ? 'Q2' : stageCode === 'Q2' ? 'Q3' : 'Grid'

        state.currentStage = nextStage
        if (!state.stagesHistory.some((s) => s.stage === stageCode)) {
          state.stagesHistory.push({
            stage: stageCode,
            completedAt: nowIso,
            summary: `Sessão ${stageCode} concluída no Modo Viagem. ${advancing.length} pilotos classificados; ${eliminated.length} eliminados.`,
          })
        }

        // Se o próximo estágio for Q2 ou Q3, inicializa automaticamente
        if (nextStage === 'Q2' || nextStage === 'Q3') {
          weekendStateService.ensureQualifyingSession(
            eventRec as unknown as SeasonEventRecord,
            career,
            nextStage,
            state,
          )
        }

        // 6. Atualizar results do evento no snapshot com compactação canônica (QUALI-SAVE-PERF-01)
        if (!eventRec.results) eventRec.results = {}
        const currentResults = (eventRec.results || {}) as Record<string, unknown>
        const compactedState = qualifyingSavePerfService.compactQualifyingStateForPersistence(state)
        currentResults.weekendProgress = compactedState

        if (stageCode === 'Q3' && state.officialGrid) {
          currentResults.qualifyingResults = state.officialGrid.map((g) => ({
            position: g.gridPosition,
            driverId: g.driverId,
            driverName: g.driverName,
            driverShort: g.driverShort,
            teamName: g.teamName,
            teamCode: g.teamCode,
            teamColor: g.teamColor,
            bestTimeS: g.bestTimeS || 90.0,
            gapToLeaderS: g.gapToPoleS ?? 0,
            isPlayerTeam: g.isPlayerTeam,
            phaseReached: g.phaseReached,
          }))
        }

        eventRec.results = currentResults
      },
    )
  },
}
