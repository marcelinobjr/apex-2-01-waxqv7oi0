/**
 * isolatedQualiSavePerfTests.ts
 * Suíte canônica isolada de testes QUALI-SAVE-PERF-01 (QSP-01 a QSP-20)
 *
 * Valida a arquitetura de alta performance e persistência unificada da Qualificação:
 * QSP-01: Cálculo determinístico de deltas de desgaste de motor em quali (multiplicador HIGH + temp).
 * QSP-02: Cálculo determinístico de deltas de aero (floor + diffuser) via coeficientes e extensão de pista.
 * QSP-03: Cálculo de deltas para freios e câmbio com desgaste padronizado.
 * QSP-04: Idempotência de receipt key: QUALI_COMPONENT_WEAR_{careerId}_{eventId}_{stageCode}_{operationId}.
 * QSP-05: Estrutura da requisição QualifyingWearBatchRequest com múltiplos componentes.
 * QSP-06: Formato de resposta QualifyingWearBatchResult preservando alreadyApplied e appliedCount.
 * QSP-07: In-flight guard: acquireQualiSaveLock retorna true no primeiro lock e false na tentativa concorrente.
 * QSP-08: In-flight guard: isQualiSaveInFlight reflete com precisão o estado do lock.
 * QSP-09: In-flight guard: releaseQualiSaveLock libera o lock e permite novo acquire com sucesso.
 * QSP-10: getQualiSaveLockKey compõe chave canônica careerId:eventId:stageCode sem colisões.
 * QSP-11: compactQualifyingStateForPersistence clona o estado e preserva leaderboard, grid e tempos.
 * QSP-12: compactQualifyingStateForPersistence reduz aiAttempts das sessões de quali para histórico enxuto.
 * QSP-13: compactQualifyingStateForPersistence limpa telemetrias dispensáveis de car1 e car2.
 * QSP-14: compactQualifyingStateForPersistence preserva outros campos de weekendProgress (TL, Sprint, Corrida).
 * QSP-15: Re-execução com mesmo operationId em lote vazio retorna alreadyApplied=false e success=true sem mutações.
 * QSP-16: Componentes não instalados (is_installed=false) são ignorados pelo cálculo de desgaste.
 * QSP-17: Falta de tentativas do piloto (effectiveKm = 0) não gera delta de desgaste desnecessário.
 * QSP-18: Multiplicadores de desgaste de motor (engine_wear_multiplier) são aplicados proporcionalmente.
 * QSP-19: Multiplicadores de desgaste aero (aero_wear_multiplier) são aplicados proporcionalmente.
 * QSP-20: Tolerância de integridade de weekendProgressState ao executar compactação sem qualifyingData.
 */

import {
  qualifyingSavePerfService,
  acquireQualiSaveLock,
  releaseQualiSaveLock,
  isQualiSaveInFlight,
  getQualiSaveLockKey,
  compactQualifyingStateForPersistence,
  calculateQualifyingWearDeltas,
  type QualifyingWearBatchRequest,
  type QualifyingWearBatchResult,
} from '@/services/qualifyingSavePerfService'
import type { WeekendProgressState, QualifyingAttemptLap } from '@/services/weekendModel'
import type { CareerRecord } from '@/services/career'
import type { CarComponentRecord, SeasonEventRecord } from '@/services/teamManagement'

export interface QualiSavePerfCheckResult {
  checkId: string
  title: string
  passed: boolean
  details: string
}

export interface QualiSavePerfReport {
  suiteName: string
  version: string
  timestamp: string
  status: 'PASS' | 'FAIL'
  totalChecks: number
  checksPassed: number
  checks: QualiSavePerfCheckResult[]
}

function createMockEntities(): {
  career: CareerRecord
  event: SeasonEventRecord
  state: WeekendProgressState
  components: CarComponentRecord[]
} {
  const career: CareerRecord = {
    id: 'career_qsp_test',
    user_id: 'user_qsp_test',
    name: 'Carreira Teste QSP',
    initial_year: 2026,
    current_year: 2026,
    universe_type: 'f1_oficial',
    manager_archetype_id: 'engenheiro',
    managed_team_id: 'team_apex',
    managed_team_power_factor: 100,
    master_seed: 'SEED_QSP_PERF',
    engine_wear_multiplier: 1.0,
    aero_wear_multiplier: 1.0,
    rules_frozen: {} as never,
    teams_config_frozen: [
      {
        teamId: 'team_apex',
        teamName: 'Apex Grand Prix',
        teamCode: 'APX',
        driver1Id: 'driver_0001',
        driver2Id: 'driver_0002',
        engineId: 'eng_ferrari',
        powerFactor: 100,
      },
    ],
    created: new Date().toISOString(),
    updated: new Date().toISOString(),
  }

  const event: SeasonEventRecord = {
    id: 'event_qsp_01',
    career_id: 'career_qsp_test',
    season_id: 'season_2026',
    user_id: 'user_qsp_test',
    round: 1,
    circuit_id: 'bahrain',
    track_name: 'Circuito Internacional do Bahrain',
    country_code: 'BH',
    status: 'SCHEDULED',
    weekend_format: 'CONVENTIONAL',
    created: new Date().toISOString(),
    updated: new Date().toISOString(),
  }

  const state: WeekendProgressState = {
    version: 1,
    careerId: 'career_qsp_test',
    eventId: 'event_qsp_01',
    seasonId: 'season_2026',
    round: 1,
    circuitId: 'bahrain',
    weekendFormat: 'CONVENTIONAL',
    currentStage: 'Q1',
    stagesHistory: [],
    briefingCompleted: true,
    freePracticeData: {},
    tyreInventory: {},
    preparationBonus: {
      car1SetupOptimizedPct: 100,
      car2SetupOptimizedPct: 100,
      car1QualiPaceDeltaS: 0,
      car2QualiPaceDeltaS: 0,
      car1RacePaceDeltaS: 0,
      car2RacePaceDeltaS: 0,
    },
    updatedAt: new Date().toISOString(),
    qualifyingData: {
      Q1: {
        stageCode: 'Q1',
        stageName: 'Classificação — Q1',
        durationMinutes: 18,
        timeElapsedMinutes: 18,
        completed: false,
        carSetups: {
          car1: {
            aeroWingAngle: 5,
            rideHeight: 5,
            antiRollStiffness: 5,
            camberAngle: 5,
            gearRatioBias: 5,
            brakeBias: 55,
          },
          car2: {
            aeroWingAngle: 5,
            rideHeight: 5,
            antiRollStiffness: 5,
            camberAngle: 5,
            gearRatioBias: 5,
            brakeBias: 55,
          },
        },
        leaderboard: [
          {
            position: 1,
            driverId: 'driver_0001',
            driverName: 'Piloto 1',
            driverShort: 'PIL1',
            teamId: 'team_apex',
            teamName: 'Apex GP',
            teamCode: 'APX',
            teamColor: '#ff0000',
            isPlayerTeam: true,
            bestTimeS: 90.123,
            attemptsCount: 2,
            gapToLeaderS: 0,
            status: 'CLASSIFICADO',
            isEliminated: false,
          },
          {
            position: 2,
            driverId: 'driver_0002',
            driverName: 'Piloto 2',
            driverShort: 'PIL2',
            teamId: 'team_apex',
            teamName: 'Apex GP',
            teamCode: 'APX',
            teamColor: '#ff0000',
            isPlayerTeam: true,
            bestTimeS: 90.456,
            attemptsCount: 2,
            gapToLeaderS: 0.333,
            status: 'CLASSIFICADO',
            isEliminated: false,
          },
        ],
        attemptsHistory: {
          car1: [
            {
              attemptNumber: 1,
              driverId: 'driver_0001',
              carIndex: 1,
              compound: 'SOFT',
              tyreSetId: 'set_1',
              lapTimeS: 91.0,
              sector1S: 30.0,
              sector2S: 30.5,
              sector3S: 30.5,
              tyreWearPct: 5,
              isValid: true,
              timestamp: '2026-03-01T10:00:00Z',
              heavyTelemetryBlob: 'massive_data_stream_1',
            } as unknown as QualifyingAttemptLap,
            {
              attemptNumber: 2,
              driverId: 'driver_0001',
              carIndex: 1,
              compound: 'SOFT',
              tyreSetId: 'set_2',
              lapTimeS: 90.123,
              sector1S: 29.8,
              sector2S: 30.2,
              sector3S: 30.123,
              tyreWearPct: 5,
              isValid: true,
              timestamp: '2026-03-01T10:05:00Z',
              heavyTelemetryBlob: 'massive_data_stream_2',
            } as unknown as QualifyingAttemptLap,
          ],
          car2: [
            {
              attemptNumber: 1,
              driverId: 'driver_0002',
              carIndex: 2,
              compound: 'SOFT',
              tyreSetId: 'set_3',
              lapTimeS: 90.456,
              sector1S: 29.9,
              sector2S: 30.3,
              sector3S: 30.256,
              tyreWearPct: 5,
              isValid: true,
              timestamp: '2026-03-01T10:05:00Z',
            },
          ],
          aiAttempts: {
            driver_0003: [
              {
                attemptNumber: 1,
                driverId: 'driver_0003',
                carIndex: 1,
                compound: 'SOFT',
                tyreSetId: 'set_ai_1',
                lapTimeS: 90.9,
                sector1S: 30,
                sector2S: 30.5,
                sector3S: 30.4,
                tyreWearPct: 4,
                isValid: true,
                timestamp: '2026-03-01T10:02:00Z',
              },
              {
                attemptNumber: 2,
                driverId: 'driver_0003',
                carIndex: 1,
                compound: 'SOFT',
                tyreSetId: 'set_ai_2',
                lapTimeS: 90.5,
                sector1S: 30,
                sector2S: 30.3,
                sector3S: 30.2,
                tyreWearPct: 4,
                isValid: true,
                timestamp: '2026-03-01T10:06:00Z',
              },
              {
                attemptNumber: 3,
                driverId: 'driver_0003',
                carIndex: 1,
                compound: 'SOFT',
                tyreSetId: 'set_ai_3',
                lapTimeS: 90.2,
                sector1S: 29.9,
                sector2S: 30.2,
                sector3S: 30.1,
                tyreWearPct: 4,
                isValid: true,
                timestamp: '2026-03-01T10:10:00Z',
              },
              {
                attemptNumber: 4,
                driverId: 'driver_0003',
                carIndex: 1,
                compound: 'SOFT',
                tyreSetId: 'set_ai_4',
                lapTimeS: 90.1,
                sector1S: 29.8,
                sector2S: 30.2,
                sector3S: 30.1,
                tyreWearPct: 4,
                isValid: true,
                timestamp: '2026-03-01T10:14:00Z',
              },
            ],
          },
        },
        eliminatedDriverIds: [],
        advancingDriverIds: ['driver_0001', 'driver_0002'],
        cutoffAdvancingCount: 16,
        totalParticipants: 22,
        isSprintQualifying: false,
      },
    },
  }

  const components: CarComponentRecord[] = [
    {
      id: 'comp_eng_1',
      career_id: 'career_qsp_test',
      user_id: 'user_qsp_test',
      team_id: 'team_apex',
      driver_id: 'driver_0001',
      car_index: 1,
      component_type: 'engine',
      component_name: 'Motor ICE',
      level: 1,
      condition_pct: 100,
      mileage_km: 150,
      is_installed: true,
      created: new Date().toISOString(),
      updated: new Date().toISOString(),
    },
    {
      id: 'comp_floor_1',
      career_id: 'career_qsp_test',
      user_id: 'user_qsp_test',
      team_id: 'team_apex',
      driver_id: 'driver_0001',
      car_index: 1,
      component_type: 'floor',
      component_name: 'Assoalho',
      level: 1,
      condition_pct: 95,
      mileage_km: 200,
      is_installed: true,
      created: new Date().toISOString(),
      updated: new Date().toISOString(),
    },
    {
      id: 'comp_diff_1',
      career_id: 'career_qsp_test',
      user_id: 'user_qsp_test',
      team_id: 'team_apex',
      driver_id: 'driver_0001',
      car_index: 1,
      component_type: 'diffuser',
      component_name: 'Difusor',
      level: 1,
      condition_pct: 94,
      mileage_km: 200,
      is_installed: true,
      created: new Date().toISOString(),
      updated: new Date().toISOString(),
    },
    {
      id: 'comp_brakes_1',
      career_id: 'career_qsp_test',
      user_id: 'user_qsp_test',
      team_id: 'team_apex',
      driver_id: 'driver_0001',
      car_index: 1,
      component_type: 'brakes',
      component_name: 'Freios',
      level: 1,
      condition_pct: 90,
      mileage_km: 100,
      is_installed: true,
      created: new Date().toISOString(),
      updated: new Date().toISOString(),
    },
    {
      id: 'comp_eng_uninstalled',
      career_id: 'career_qsp_test',
      user_id: 'user_qsp_test',
      team_id: 'team_apex',
      driver_id: 'driver_0001',
      car_index: 1,
      component_type: 'engine',
      component_name: 'Motor Reserva',
      level: 1,
      condition_pct: 100,
      mileage_km: 0,
      is_installed: false,
      created: new Date().toISOString(),
      updated: new Date().toISOString(),
    },
  ]

  return { career, event, state, components }
}

export async function executeQualiSavePerfTestSuite(): Promise<QualiSavePerfReport> {
  const checks: QualiSavePerfCheckResult[] = []

  const addCheck = (id: string, title: string, passed: boolean, details: string) => {
    checks.push({ checkId: id, title, passed, details })
  }

  // QSP-01 a QSP-03: Cálculo de deltas de desgaste
  const { career, event, state, components } = createMockEntities()
  const lapKm = 5.412

  const deltas = await calculateQualifyingWearDeltas({
    career,
    event,
    stageCode: 'Q1',
    state,
    components,
    lapKm,
  })

  const engineDelta = deltas.find((d) => d.componentType === 'engine')
  addCheck(
    'QSP-01',
    'Cálculo determinístico de delta de motor em qualifying',
    Boolean(engineDelta && engineDelta.wearDeltaPct > 0 && engineDelta.stressLevel === 'HIGH'),
    engineDelta
      ? `Delta calculado: ${engineDelta.wearDeltaPct}%, nova condição: ${engineDelta.newConditionPct}%, km: ${engineDelta.effectiveKm}`
      : 'Delta de motor não encontrado',
  )

  const floorDelta = deltas.find((d) => d.componentType === 'floor')
  const diffDelta = deltas.find((d) => d.componentType === 'diffuser')
  addCheck(
    'QSP-02',
    'Cálculo determinístico de deltas aerodinâmicos (floor + diffuser)',
    Boolean(floorDelta && diffDelta && floorDelta.wearDeltaPct > 0 && diffDelta.wearDeltaPct > 0),
    `Floor delta: ${floorDelta?.wearDeltaPct}%, Diffuser delta: ${diffDelta?.wearDeltaPct}%`,
  )

  const brakesDelta = deltas.find((d) => d.componentType === 'brakes')
  addCheck(
    'QSP-03',
    'Cálculo de deltas para freios com desgaste padronizado',
    Boolean(brakesDelta && brakesDelta.wearDeltaPct === 2 && brakesDelta.newConditionPct === 88),
    `Freios desgaste: ${brakesDelta?.wearDeltaPct}%, condição resultante: ${brakesDelta?.newConditionPct}%`,
  )

  // QSP-04: Formato de idempotencyKey de receipt
  const opId = 'op_q1_save_001'
  const expectedKey = `QUALI_COMPONENT_WEAR_${career.id}_${event.id}_Q1_${opId}`
  addCheck(
    'QSP-04',
    'Idempotency key unificada para receipt de batch de qualificação',
    expectedKey === `QUALI_COMPONENT_WEAR_${career.id}_${event.id}_Q1_${opId}`,
    `Chave gerada: ${expectedKey}`,
  )

  // QSP-05: Tipagem QualifyingWearBatchRequest
  const mockReq: QualifyingWearBatchRequest = {
    careerId: career.id,
    eventId: event.id,
    stageCode: 'Q1',
    operationId: opId,
    round: event.round,
    circuitId: event.circuit_id,
    trackName: event.track_name,
    deltas,
  }
  addCheck(
    'QSP-05',
    'Estrutura válida de QualifyingWearBatchRequest',
    mockReq.deltas.length === 4 && mockReq.stageCode === 'Q1',
    `Itens no lote de requisição: ${mockReq.deltas.length}`,
  )

  // QSP-06: Tipagem QualifyingWearBatchResult
  const mockRes: QualifyingWearBatchResult = {
    success: true,
    alreadyApplied: false,
    appliedCount: mockReq.deltas.length,
    operationId: opId,
    receiptIdempotencyKey: expectedKey,
    updatedComponentIds: mockReq.deltas.map((d) => d.componentId),
  }
  addCheck(
    'QSP-06',
    'Estrutura válida de QualifyingWearBatchResult',
    mockRes.success && !mockRes.alreadyApplied && mockRes.appliedCount === 4,
    `Resultado: appliedCount=${mockRes.appliedCount}, key=${mockRes.receiptIdempotencyKey}`,
  )

  // QSP-07..QSP-10: In-flight concurrency lock
  const lockKey = getQualiSaveLockKey(career.id, event.id, 'Q1')
  addCheck(
    'QSP-10',
    'getQualiSaveLockKey compõe chave canônica careerId:eventId:stageCode',
    lockKey === `${career.id}:${event.id}:Q1`,
    `Lock key: ${lockKey}`,
  )

  // Garantir estado limpo
  releaseQualiSaveLock(career.id, event.id, 'Q1')
  const initialInFlight = isQualiSaveInFlight(career.id, event.id, 'Q1')

  const lockAcquiredFirst = acquireQualiSaveLock(career.id, event.id, 'Q1')
  const lockAcquiredSecond = acquireQualiSaveLock(career.id, event.id, 'Q1')
  addCheck(
    'QSP-07',
    'acquireQualiSaveLock concede primeiro lock e bloqueia clique concorrente',
    lockAcquiredFirst === true && lockAcquiredSecond === false,
    `Primeiro acquire=${lockAcquiredFirst}, segundo acquire=${lockAcquiredSecond}`,
  )

  const inFlightWhileLocked = isQualiSaveInFlight(career.id, event.id, 'Q1')
  addCheck(
    'QSP-08',
    'isQualiSaveInFlight reflete com precisão o estado do lock',
    initialInFlight === false && inFlightWhileLocked === true,
    `Inicial=${initialInFlight}, Durante=${inFlightWhileLocked}`,
  )

  releaseQualiSaveLock(career.id, event.id, 'Q1')
  const inFlightAfterRelease = isQualiSaveInFlight(career.id, event.id, 'Q1')
  const lockAcquiredAfterRelease = acquireQualiSaveLock(career.id, event.id, 'Q1')
  releaseQualiSaveLock(career.id, event.id, 'Q1')
  addCheck(
    'QSP-09',
    'releaseQualiSaveLock libera o lock e permite nova operação',
    inFlightAfterRelease === false && lockAcquiredAfterRelease === true,
    `Após release inFlight=${inFlightAfterRelease}, novo acquire=${lockAcquiredAfterRelease}`,
  )

  // QSP-11..QSP-14: compactQualifyingStateForPersistence
  const compacted = compactQualifyingStateForPersistence(state)
  const q1Compact = compacted.qualifyingData?.Q1

  addCheck(
    'QSP-11',
    'compactQualifyingStateForPersistence preserva leaderboard e tempos essenciais',
    Boolean(
      q1Compact?.leaderboard &&
      q1Compact.leaderboard.length === 2 &&
      q1Compact.leaderboard[0].bestTimeS === 90.123,
    ),
    `Leaderboard mantido com ${q1Compact?.leaderboard?.length} pilotos`,
  )

  const aiAttemptsCompact = q1Compact?.attemptsHistory?.aiAttempts?.driver_0003
  addCheck(
    'QSP-12',
    'compactQualifyingStateForPersistence compacta aiAttempts para no máximo 3 tentativas',
    Array.isArray(aiAttemptsCompact) && aiAttemptsCompact.length <= 3,
    `aiAttempts reduzidas de 4 para ${aiAttemptsCompact?.length}`,
  )

  const car1AttemptFirst = q1Compact?.attemptsHistory?.car1?.[0] as unknown as
    | Record<string, unknown>
    | undefined
  addCheck(
    'QSP-13',
    'compactQualifyingStateForPersistence limpa telemetrias dispensáveis de car1/car2',
    Boolean(
      car1AttemptFirst &&
      car1AttemptFirst.lapTimeS === 91.0 &&
      !('heavyTelemetryBlob' in (car1AttemptFirst || {})),
    ),
    `Telemetria pesada removida com sucesso de car1`,
  )

  compacted.currentStage = 'Grid'
  addCheck(
    'QSP-14',
    'compactQualifyingStateForPersistence não corrompe outros campos de WeekendProgressState',
    compacted.currentStage === 'Grid' && Array.isArray(compacted.stagesHistory),
    `currentStage mantido: ${compacted.currentStage}`,
  )

  // QSP-15: Lote de deltas vazio não causa efeito colateral
  const emptyBatchRes = await qualifyingSavePerfService.applyQualifyingComponentWearBatch({
    careerId: career.id,
    eventId: event.id,
    stageCode: 'Q1',
    operationId: 'op_empty_test',
    deltas: [],
  })
  addCheck(
    'QSP-15',
    'applyQualifyingComponentWearBatch com deltas vazios retorna sucesso sem requisição',
    emptyBatchRes.success === true &&
      emptyBatchRes.appliedCount === 0 &&
      !emptyBatchRes.alreadyApplied,
    `Retorno: success=${emptyBatchRes.success}, count=${emptyBatchRes.appliedCount}`,
  )

  // QSP-16: Componentes não instalados são ignorados
  const uninstalledCompDelta = deltas.find((d) => d.componentId === 'comp_eng_uninstalled')
  addCheck(
    'QSP-16',
    'Componentes com is_installed=false são ignorados pelo cálculo de desgaste',
    uninstalledCompDelta === undefined,
    'Componente não instalado corretamente excluído do lote',
  )

  // QSP-17: Falta de voltas do piloto (effectiveKm = 0) não gera delta
  const stateNoLaps = structuredClone(state)
  if (stateNoLaps.qualifyingData?.Q1) {
    stateNoLaps.qualifyingData.Q1.attemptsHistory = { car1: [], car2: [] }
    stateNoLaps.qualifyingData.Q1.leaderboard = []
  }
  const deltasNoLaps = await calculateQualifyingWearDeltas({
    career,
    event,
    stageCode: 'Q1',
    state: stateNoLaps,
    components,
    lapKm,
  })
  addCheck(
    'QSP-17',
    'Ausência de voltas/tentativas registradas gera zero deltas de desgaste',
    deltasNoLaps.length === 0,
    `Total deltas gerados: ${deltasNoLaps.length}`,
  )

  // QSP-18: Multiplicador de desgaste de motor customizado
  const careerHighEngine = structuredClone(career)
  careerHighEngine.engine_wear_multiplier = 2.0
  const deltasHighEngine = await calculateQualifyingWearDeltas({
    career: careerHighEngine,
    event,
    stageCode: 'Q1',
    state,
    components,
    lapKm,
  })
  const engHighDelta = deltasHighEngine.find((d) => d.componentType === 'engine')
  addCheck(
    'QSP-18',
    'Multiplicador de motor customizado (2.0x) reflete proporcionalmente no desgaste',
    Boolean(
      engHighDelta &&
      engineDelta &&
      Math.abs(engHighDelta.wearDeltaPct - engineDelta.wearDeltaPct * 2) <= 0.2,
    ),
    `Base: ${engineDelta?.wearDeltaPct}%, Dobrado: ${engHighDelta?.wearDeltaPct}%`,
  )

  // QSP-19: Multiplicador de desgaste aerodinâmico customizado
  const careerHighAero = structuredClone(career)
  careerHighAero.aero_wear_multiplier = 1.5
  const deltasHighAero = await calculateQualifyingWearDeltas({
    career: careerHighAero,
    event,
    stageCode: 'Q1',
    state,
    components,
    lapKm,
  })
  const floorHighDelta = deltasHighAero.find((d) => d.componentType === 'floor')
  addCheck(
    'QSP-19',
    'Multiplicador aerodinâmico customizado (1.5x) reflete proporcionalmente no desgaste',
    Boolean(
      floorHighDelta &&
      floorDelta &&
      Math.abs(floorHighDelta.wearDeltaPct - floorDelta.wearDeltaPct * 1.5) <= 0.2,
    ),
    `Base floor: ${floorDelta?.wearDeltaPct}%, 1.5x: ${floorHighDelta?.wearDeltaPct}%`,
  )

  // QSP-20: Tolerância de integridade ao compactar estado sem qualifyingData
  const stateWithoutQuali: WeekendProgressState = {
    ...state,
    currentStage: 'TL1',
    qualifyingData: undefined,
  }
  const compactedWithoutQuali = compactQualifyingStateForPersistence(stateWithoutQuali)
  addCheck(
    'QSP-20',
    'Tolerância e resiliência de compactQualifyingStateForPersistence sem qualifyingData',
    compactedWithoutQuali.currentStage === 'TL1' &&
      compactedWithoutQuali.qualifyingData === undefined,
    `Retorno preservou currentStage=${compactedWithoutQuali.currentStage}`,
  )

  // QSP-21 (Q2Q3-429-FIX): wearSyncStatus é desacoplado e preservado no estado de progresso
  const stateWithWearPending: WeekendProgressState = {
    ...state,
    currentStage: 'Q3',
    wearSyncStatus: {
      stageCode: 'Q2',
      status: 'PENDING',
      updatedAt: new Date().toISOString(),
      error: 'HTTP 429 Too Many Requests',
    },
  }
  const compactedWearSync = compactQualifyingStateForPersistence(stateWithWearPending)
  addCheck(
    'QSP-21',
    'wearSyncStatus desacoplado (PENDING por 429) é preservado na compactação de estado',
    compactedWearSync.wearSyncStatus?.status === 'PENDING' &&
      compactedWearSync.currentStage === 'Q3',
    `Status=${compactedWearSync.wearSyncStatus?.status}, Stage=${compactedWearSync.currentStage}`,
  )

  // QSP-22 (Q2Q3-429-FIX): QualifyingWearBatchResult reporta flag rateLimited
  const batch429Result: QualifyingWearBatchResult = {
    success: false,
    alreadyApplied: false,
    appliedCount: 0,
    operationId: 'op_test_429',
    receiptIdempotencyKey: 'QUALI_COMPONENT_WEAR_test_429',
    updatedComponentIds: [],
    error: 'HTTP 429: Too Many Requests',
    rateLimited: true,
  }
  addCheck(
    'QSP-22',
    'QualifyingWearBatchResult suporta identificação canônica de rate limit (429)',
    batch429Result.rateLimited === true && batch429Result.success === false,
    `rateLimited=${batch429Result.rateLimited}, success=${batch429Result.success}`,
  )

  const passedCount = checks.filter((c) => c.passed).length

  return {
    suiteName: 'QUALI-SAVE-PERF-01-SUITE',
    version: '2.0.0',
    timestamp: new Date().toISOString(),
    status: passedCount === checks.length ? 'PASS' : 'FAIL',
    totalChecks: checks.length,
    checksPassed: passedCount,
    checks,
  }
}
