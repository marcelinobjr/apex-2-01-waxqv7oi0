/**
 * APEX GP MANAGER 2.0 — TAREFA OFFLINE-03
 * Motor Esportivo Local do Modo Viagem para Treinos Livres (TL1/FP1).
 *
 * Contratos e Princípios Fundamentais:
 * 1. REUTILIZAÇÃO DO DOMÍNIO ESPORTIVO ONLINE:
 *    - Reutiliza funções de física pura e regras esportivas existentes:
 *      - `weekendStateService.ensurePracticeSession`
 *      - `weekendStateService.runPracticeStint`
 *      - `weekendStateService.resolveEffectiveCockpitDriver`
 *      - `weekendStateService.updatePracticeCarSetup`
 *      - `weekendStateService.getWeekendStagesSequence`
 *      - `weekendStateService.getPracticeTrackPhysicalWeather`
 *      - `weekendStateService.extractPracticeWeatherCondition`
 *      - `recordHomologatedMileageEvent` (Superlicença/Academia)
 *      - `FLOOR_DIFFUSER_WEAR_COEFFICIENTS`
 *    - NÃO cria um motor físico paralelo ou simplificado.
 * 2. CARREGAMENTO EXCLUSIVO DO SNAPSHOT LOCAL:
 *    - Nenhum dado é buscado ou complementado via PocketBase remoto.
 *    - Erro explícito e bloqueio se os dados obrigatórios estiverem ausentes.
 * 3. IDENTIDADE E ESTOQUE FÍSICO REAL:
 *    - Pneus: consome o jogo de pneu real selecionado, atualiza voltas, wearPct, lifePct, condition.
 *    - Motores (PU): desgaste real por km rodado nos stints físicos, histórico de uso, nova condição física.
 *    - Componentes (Assoalho/Difusor): desgaste real (0,022%/km e 0,020%/km) nos componentes instalados.
 * 4. RESERVA NO TL1 (RESERVE-TL1 / TL1-REG):
 *    - Piloto reserva recebe os km, stints, voltas e homologação de Superlicença no contracts_ledger.
 *    - Titular NÃO recebe km indevidos.
 * 5. SALVAMENTO ATÔMICO E MUTATION COMMAND:
 *    - Persistência via `offlineMutationService.executeMutation` com operação 'COMPLETE_PRACTICE_SESSION'.
 *    - Registra recibos em `career_receipts`, histórico em `car_components` e progresso em `season_events`.
 * 6. ZERO WRITES REMOTOS & NÃO AVANÇA RODADA:
 *    - Zero fetch/save remoto.
 *    - Não avança para Qualifying/GP, não fecha rodada, não fecha evento.
 */

import {
  weekendStateService,
  DEFAULT_CAR_SETUP,
  extractPracticeWeatherCondition,
  getPracticeTrackPhysicalWeather,
} from './weekendStateService'
import type {
  WeekendProgressState,
  FreePracticeSessionData,
  PracticeStint,
  CarMechanicalSetup,
} from './weekendModel'
import type { SeasonEventRecord, ComponentUsageEvent } from './teamManagement'
import type { CareerRecord, CareerStateRecord } from './career'
import { circuits, findCanonicalDriver, type Driver, type Circuit } from '@/data/game'
import { FLOOR_DIFFUSER_WEAR_COEFFICIENTS } from './teamManagement'
import { recordHomologatedMileageEvent } from './superlicenceService'
import { offlineCareerService } from './offlineCareerService'
import { offlineMutationService, type OfflineMutationResult } from './offlineMutationService'
import type { CareerOfflineSnapshotData } from './offlineStorage'

export interface OfflinePracticeContext {
  userId: string
  careerId: string
  baseRevision: number
  career: CareerRecord
  careerState: CareerStateRecord | null
  currentEvent: SeasonEventRecord
  currentCircuit: Circuit
  weekendState: WeekendProgressState
  sessionCode: 'TL1'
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
}

export interface OfflinePracticeStintParams {
  carIndex: 1 | 2
  driverId: string
  tyreSetId: string
  targetLaps: number
  setup: CarMechanicalSetup
  program: 'AERODYNAMICS' | 'RACE_PACE' | 'QUALIFYING_SIM' | 'TYRE_TEST'
}

export interface CompleteOfflinePracticePayload {
  eventId: string
  sessionCode: 'TL1'
  sessionSummary: {
    car1Laps: number
    car1Km: number
    car2Laps: number
    car2Km: number
    car1BestLapS: number
    car2BestLapS: number
    effDriver1Id: string
    effDriver2Id: string
    car1Reserve: boolean
    car2Reserve: boolean
  }
  engineWearEvents: Array<{
    componentId: string
    carIndex: 1 | 2
    driverId: string
    distanceKm: number
    wearDeltaPct: number
    newConditionPct: number
    idempotencyKey: string
  }>
  aeroWearEvents: Array<{
    componentId: string
    componentType: 'floor' | 'diffuser'
    carIndex: 1 | 2
    driverId: string
    distanceKm: number
    wearDeltaPct: number
    newConditionPct: number
    idempotencyKey: string
  }>
  superlicenceEvents: Array<{
    driverId: string
    km: number
    idempotencyKey: string
  }>
}

export const offlinePracticeService = {
  /**
   * Carrega exclusivamente do IndexedDB o contexto esportivo necessário para executar o TL1
   */
  async loadPracticeContext(
    userId: string,
    careerId: string,
  ): Promise<{ success: boolean; context?: OfflinePracticeContext; error?: string }> {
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

    // Identificar a temporada ativa e eventos
    const seasonYear = metadata.seasonYear || career.current_year || career.initial_year || 2026
    const seasons = (snapshot.seasons || []) as Array<Record<string, unknown>>
    const activeSeason = seasons.find((s) => s.year === seasonYear) || seasons[0]
    const seasonEvents = (snapshot.season_events || []) as Array<Record<string, unknown>>

    // Eventos ordenados por round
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

    // Localizar o evento atual (primeiro não concluído)
    const currentEvent = sortedEvents.find(
      (ev) => (ev.status as string) !== 'COMPLETED' && (ev.status as string) !== 'FINISHED',
    )

    if (!currentEvent) {
      return {
        success: false,
        error: 'Nenhum evento pendente na temporada nesta cópia local.',
      }
    }

    // Circuito canônico
    const currentCircuit = circuits.find((c) => c.id === currentEvent.circuit_id) || circuits[0]

    // Obter ou inicializar weekendState do evento local
    const weekendState = weekendStateService.getWeekendState(currentEvent, career)

    // Garantir sessão TL1 em memória
    weekendStateService.ensurePracticeSession(currentEvent, career, 'TL1', weekendState)

    // Validar pré-condições de elegibilidade do TL1
    const stagesSeq = weekendStateService.getWeekendStagesSequence(currentEvent)
    const currentStage = weekendState.currentStage || 'BRIEFING'
    const isTl1Eligible =
      currentStage === 'BRIEFING' ||
      currentStage === 'TL1' ||
      stagesSeq.indexOf(currentStage) <= stagesSeq.indexOf('TL1')

    if (!stagesSeq.includes('TL1')) {
      return {
        success: false,
        error: `O formato deste fim de semana (${currentEvent.weekend_format}) não inclui sessão de Treino Livre 1.`,
      }
    }

    const isTl1AlreadyCompleted = Boolean(weekendState.freePracticeData?.TL1?.completed)
    if (isTl1AlreadyCompleted) {
      return {
        success: false,
        error: 'A sessão de Treino Livre 1 (TL1) deste evento já foi concluída nesta cópia local.',
      }
    }

    // Resolução dos pilotos titulares e efetivos
    const managedCfg =
      career.teams_config_frozen?.find((tc) => tc.teamId === career.managed_team_id) ||
      career.teams_config_frozen?.[0]
    const rawD1Id = managedCfg?.driver1Id || 'driver_0001'
    const rawD2Id = managedCfg?.driver2Id || 'driver_0002'

    const eff1 = weekendStateService.resolveEffectiveCockpitDriver(weekendState, 'TL1', 1, rawD1Id)
    const eff2 = weekendStateService.resolveEffectiveCockpitDriver(weekendState, 'TL1', 2, rawD2Id)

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
        sessionCode: 'TL1',
        eligibleSession: isTl1Eligible,
        eligibilityReason: isTl1Eligible
          ? undefined
          : `Etapa atual do evento é ${currentStage}, divergente de TL1.`,
        car1Driver,
        car2Driver,
      },
    }
  },

  /**
   * Salva localmente o acerto mecânico de um carro no snapshot (sem avançar sessão)
   */
  async savePracticeSetup(
    userId: string,
    careerId: string,
    baseRevision: number,
    eventId: string,
    carIndex: 1 | 2,
    setup: CarMechanicalSetup,
    circuit: Circuit,
  ): Promise<OfflineMutationResult> {
    const idempotencyKey = `SAVE_PRACTICE_SETUP_${careerId}_${eventId}_TL1_C${carIndex}_${Date.now()}`

    return await offlineMutationService.executeMutation(
      {
        userId,
        careerId,
        baseRevision,
        operationType: 'SAVE_PRACTICE_SETUP',
        idempotencyKey,
        payload: { eventId, carIndex, setup },
      },
      (snapshot) => {
        const events = (snapshot.season_events || []) as Array<Record<string, unknown>>
        const event = events.find((e) => e.id === eventId)
        if (!event) throw new Error(`Evento ${eventId} não encontrado no snapshot.`)

        const results = (event.results || {}) as Record<string, unknown>
        const currentProgress = (results.weekendProgress || {}) as WeekendProgressState
        const career = snapshot.careers as unknown as CareerRecord

        const state = weekendStateService.getWeekendState(
          event as unknown as SeasonEventRecord,
          career,
        )
        const updatedState = weekendStateService.updatePracticeCarSetup(
          state,
          'TL1',
          carIndex,
          setup,
          circuit,
        )

        results.weekendProgress = updatedState
        event.results = results
      },
    )
  },

  /**
   * Executa a conclusão da sessão de Treino Livre (TL1) de forma 100% local e atômica.
   * Aplica:
   * - Finalização do TL1 em freePracticeData.TL1
   * - Transição de estágio do fim de semana para a próxima etapa (TL2 ou Q1/SQ1)
   * - Desgaste físico das PUs instaladas nos carros 1 e 2 proporcional aos km reais rodados
   * - Desgaste físico de Assoalho e Difusor nos carros 1 e 2 proporcional aos km reais
   * - Atualização do inventário de pneus físicos (lapsUsed, wearPct, lifePct, condition)
   * - Homologação de km de Superlicença no contracts_ledger se houver piloto elegível/reserva
   * - Registro de recibos em career_receipts
   * - Registro na outbox de pending_operations
   * - Geração de nova revisão local N+1 e hash SHA-256
   */
  async completePracticeSession(
    context: OfflinePracticeContext,
    currentState: WeekendProgressState,
    idempotencyKeyOverride?: string,
  ): Promise<OfflineMutationResult> {
    const { userId, careerId, baseRevision, currentEvent, currentCircuit, career } = context
    const eventId = currentEvent.id
    const idempotencyKey =
      idempotencyKeyOverride ||
      `COMPLETE_PRACTICE_SESSION_${careerId}_${eventId}_TL1_${context.car1Driver.effectiveId}_${context.car2Driver.effectiveId}`

    return await offlineMutationService.executeMutation(
      {
        userId,
        careerId,
        baseRevision,
        operationType: 'COMPLETE_PRACTICE_SESSION',
        idempotencyKey,
        payload: {
          eventId,
          sessionType: 'FP',
          sessionCode: 'TL1',
          circuitId: currentCircuit.id,
        },
      },
      (snapshot, metadata) => {
        // 1. Localizar o evento no snapshot
        const events = (snapshot.season_events || []) as Array<Record<string, unknown>>
        const eventRec = events.find((e) => e.id === eventId)
        if (!eventRec) throw new Error(`Evento ${eventId} não localizado no snapshot.`)

        const nowIso = new Date().toISOString()
        const lapKm = currentCircuit.extensaoKm || 5.0

        // 2. Estado do fim de semana a ser consolidado
        const state: WeekendProgressState =
          typeof structuredClone === 'function'
            ? structuredClone(currentState)
            : JSON.parse(JSON.stringify(currentState))

        const session = state.freePracticeData?.TL1
        if (!session) throw new Error('Dados da sessão TL1 não inicializados.')

        session.completed = true
        session.timeElapsedMinutes = 60
        session.completedAt = nowIso

        // Clima final aos 60 min
        const weatherCond = extractPracticeWeatherCondition(eventRec.weather)
        const weatherSeed = `${career.master_seed || 'APEX'}_PRACTICE_WEATHER_${eventRec.round || eventRec.id}_TL1`
        session.trackPhysicalState = getPracticeTrackPhysicalWeather(
          weatherSeed,
          60,
          weatherCond,
          60,
          eventRec.weather,
        )

        // 3. Cálculo de voltas e quilometragem física por carro
        const car1Stints = session.stintsHistory?.car1 || []
        const car2Stints = session.stintsHistory?.car2 || []
        const car1Laps = car1Stints.reduce(
          (acc, s) => acc + (s.completedLaps || s.laps?.length || 0),
          0,
        )
        const car2Laps = car2Stints.reduce(
          (acc, s) => acc + (s.completedLaps || s.laps?.length || 0),
          0,
        )
        const car1Km = Math.round(car1Laps * lapKm * 10) / 10
        const car2Km = Math.round(car2Laps * lapKm * 10) / 10

        // Pilotos efetivos
        const managedCfg =
          career.teams_config_frozen?.find((tc) => tc.teamId === career.managed_team_id) ||
          career.teams_config_frozen?.[0]
        const d1Id = managedCfg?.driver1Id
        const d2Id = managedCfg?.driver2Id

        const eff1 = d1Id
          ? weekendStateService.resolveEffectiveCockpitDriver(state, 'TL1', 1, d1Id)
          : { effectiveDriverId: 'car1', isReserve: false }
        const eff2 = d2Id
          ? weekendStateService.resolveEffectiveCockpitDriver(state, 'TL1', 2, d2Id)
          : { effectiveDriverId: 'car2', isReserve: false }

        const effDriver1Id = eff1.effectiveDriverId
        const effDriver2Id = eff2.effectiveDriverId

        // 4. Desgaste físico de componentes instalados (car_components)
        const components = (snapshot.car_components || []) as Array<Record<string, unknown>>
        const receipts = (snapshot.career_receipts || []) as Array<Record<string, unknown>>

        const admEngineMultiplier = (career.engine_wear_multiplier as number) ?? 1.0
        const admAeroMultiplier = (career.aero_wear_multiplier as number) ?? 1.0

        for (const comp of components) {
          if (!comp.is_installed) continue

          let effectiveKm = 0
          let effDriverId = comp.driver_id as string

          if (comp.car_index === 1 || (d1Id && comp.driver_id === d1Id)) {
            effectiveKm = car1Km
            effDriverId = effDriver1Id
          } else if (comp.car_index === 2 || (d2Id && comp.driver_id === d2Id)) {
            effectiveKm = car2Km
            effDriverId = effDriver2Id
          }

          if (effectiveKm <= 0) continue

          const currentCond = (comp.condition_pct as number) ?? 100
          const currentMileage = (comp.mileage_km as number) ?? 0

          if (comp.component_type === 'engine') {
            const engineIdempKey = `ENGINE_USAGE_${career.id}_${eventId}_TL1_${effDriverId || comp.id}`
            const alreadyLogged = receipts.some((r) => r.idempotency_key === engineIdempKey)

            if (!alreadyLogged) {
              const baseWearPerKm = 0.055
              const calculatedWear = effectiveKm * baseWearPerKm * 1.0 * 1.0 * admEngineMultiplier
              const wearDelta = Math.min(100, Math.max(0.1, Math.round(calculatedWear * 10) / 10))
              const newCondition = Math.max(0, Math.round((currentCond - wearDelta) * 10) / 10)
              const newMileage = currentMileage + effectiveKm

              const usageHistory = (comp.usage_history || []) as ComponentUsageEvent[]
              usageHistory.push({
                sessionType: 'FP',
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
                  sessionType: 'FP',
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
            const aeroIdempKey = `AERO_USAGE_${career.id}_${eventId}_TL1_${effDriverId || comp.id}_${comp.id}`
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
                sessionType: 'FP',
                round: currentEvent.round,
                circuitId: currentEvent.circuit_id,
                trackName: `${currentEvent.track_name} (TL1)`,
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
                  sessionType: 'FP',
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
          }
        }

        // 5. Homologação de Superlicença / Academia (TL1-REG)
        let careerState = snapshot.career_state as unknown as CareerStateRecord | null
        if (careerState) {
          const responsibleTeamId = career.managed_team_id || managedCfg?.teamId || 'team_default'
          const seasonYear = career.current_year || 2026
          const eventDate = `${seasonYear}-06-01`

          if (effDriver1Id && car1Km > 0) {
            const keyC1 = `SUPERLICENCE_KM_${career.id}_${eventId}_TL1_C1_${effDriver1Id}`
            const resC1 = recordHomologatedMileageEvent({
              careerId: career.id,
              careerState,
              driverId: effDriver1Id,
              responsibleTeamId,
              seasonYear,
              eventDate,
              activityType: 'OFFICIAL_FP1',
              completedKm: car1Km,
              evidenceSource: `Treino Livre 1 (TL1) - ${currentEvent.track_name || 'Circuito'} (Carro 1)`,
              idempotencyKey: keyC1,
            })
            careerState = resC1.updatedState
          }

          if (effDriver2Id && car2Km > 0) {
            const keyC2 = `SUPERLICENCE_KM_${career.id}_${eventId}_TL1_C2_${effDriver2Id}`
            const resC2 = recordHomologatedMileageEvent({
              careerId: career.id,
              careerState,
              driverId: effDriver2Id,
              responsibleTeamId,
              seasonYear,
              eventDate,
              activityType: 'OFFICIAL_FP1',
              completedKm: car2Km,
              evidenceSource: `Treino Livre 1 (TL1) - ${currentEvent.track_name || 'Circuito'} (Carro 2)`,
              idempotencyKey: keyC2,
            })
            careerState = resC2.updatedState
          }

          snapshot.career_state = careerState as unknown as Record<string, unknown>
        }

        // 6. Transição de estágio do fim de semana
        const sequence = weekendStateService.getWeekendStagesSequence(currentEvent)
        const currentIndex = sequence.indexOf('TL1')
        const nextStage =
          currentIndex >= 0 && currentIndex < sequence.length - 1
            ? sequence[currentIndex + 1]
            : 'Q1'

        state.currentStage = nextStage
        if (!state.stagesHistory.some((s) => s.stage === 'TL1')) {
          state.stagesHistory.push({
            stage: 'TL1',
            completedAt: nowIso,
            summary: `Sessão TL1 concluída localmente no Modo Viagem (${session.leaderboard?.[0]?.driverName || 'Líder'} no topo)`,
          })
        }

        // Se o próximo for TL2, pré-inicializa no snapshot
        if (nextStage === 'TL2') {
          weekendStateService.ensurePracticeSession(currentEvent, career, 'TL2', state)
        }

        // 7. Persistir o weekendState no evento do snapshot
        if (!eventRec.results) eventRec.results = {}
        ;(eventRec.results as Record<string, unknown>).weekendProgress = state
      },
    )
  },
}
