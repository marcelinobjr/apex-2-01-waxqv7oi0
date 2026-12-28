/**
 * APEX GP Manager 2.0 — Weekend State & Free Practice Model (RACE-WEEKEND-01A)
 *
 * Contratos e tipos para o Incremento A:
 * - Navegação sequencial do fim de semana de corrida (Briefing -> TL1 -> TL2 -> TL3 -> ... -> Corrida)
 * - Estado persistido da sessão atual e histórico de sessões concluídas
 * - Sessão de Treino Livre (TL1/TL2/TL3): stints, voltas, setups dos 2 carros, desgaste de pneus e componentes
 * - Influência do feedback de treino (adaptação ao acerto, confiança do piloto, bônus de preparação)
 */

import type { SessionContractMeta, WeekendFormatType } from '@/services/calendarService'
import type {
  TyreCompoundExtended,
  PhysicalTyreSet,
  TrackWeatherState,
} from '@/services/raceInteractiveModel'

export type WeekendStageCode =
  | 'BRIEFING'
  | 'TL1'
  | 'TL2'
  | 'TL3'
  | 'SQ1'
  | 'SQ2'
  | 'SQ3'
  | 'GridSprint'
  | 'Sprint'
  | 'Resultado Sprint'
  | 'Q1'
  | 'Q2'
  | 'Q3'
  | 'Grid'
  | 'Strategy'
  | 'Corrida'
  | 'Podium'

export interface CarMechanicalSetup {
  aeroWingAngle: number // 1 a 10 (carga aerodinâmica dianteira/traseira)
  rideHeight: number // 1 a 10 (altura do solo)
  antiRollStiffness: number // 1 a 10 (rigidez de barras)
  camberAngle: number // 1 a 10 (cambagem)
  gearRatioBias: number // 1 a 10 (1 = aceleração curta, 10 = velocidade máxima longa)
  brakeBias: number // 50 a 65 (balanço de freio dianteiro %)
}

export interface DriverSetupProposal {
  setup: CarMechanicalSetup
  driverComments: string
  confidencePct: number
  proposedAt: string
}

export interface DriverPracticeFeedback {
  balanceScore: number // 0 a 100% de adequação ao circuito
  driverConfidence: number // 0 a 100%
  setupSweetSpotProgress: number // 0 a 100% (quanto do acerto ideal foi decifrado)
  comments: string[]
  recommendedAdjustment?: string
  driverSetupProposal?: DriverSetupProposal
}

export interface PracticeLapTime {
  lapNumber: number
  driverId: string
  carIndex: 1 | 2
  compound: TyreCompoundExtended
  tyreSetId?: string
  lapTimeS: number
  sector1S: number
  sector2S: number
  sector3S: number
  tyreWearPct: number
  isOutLap?: boolean
  isInLap?: boolean
  timestamp: string
}

export interface PracticeStint {
  id: string
  driverId: string
  driverName?: string
  driverShort?: string
  isReserveDriver?: boolean
  carIndex: 1 | 2
  tyreSetId: string
  compound: TyreCompoundExtended
  targetLaps: number
  completedLaps: number
  setup: CarMechanicalSetup
  program: 'AERODYNAMICS' | 'RACE_PACE' | 'QUALIFYING_SIM' | 'TYRE_TEST'
  laps: PracticeLapTime[]
  averagePaceS?: number
  bestLapS?: number
  tyreWearAtEndPct?: number
}

export interface PracticeLeaderboardEntry {
  position: number
  driverId: string
  driverName: string
  driverShort: string
  teamId: string
  teamName: string
  teamCode: string
  teamColor: string
  isPlayerTeam: boolean
  /**
   * Melhor volta da sessão. `null` = ainda não girou.
   *
   * PRACTICE-NO-TIME-01/PRACTICE-TIME-RECORD-01 (26–27/12/2026): antes era
   * `number`, e o carro do jogador nascia com o tempo sintético da IA — um
   * número na tabela significa "o carro andou", e ele não tinha ido à pista.
   * Igual ao que a classificação já faz certo (`QualifyingDriverEntry`), quem
   * não girou é `null` e a tela mostra "sem volta".
   */
  bestTimeS: number | null
  /** Diferença para o líder. `null` = sem volta, não 0 (0 vira "LÍDER" na tela). */
  gapToLeaderS: number | null
  lapsCount: number
  bestCompound: TyreCompoundExtended
  isSyntheticReference?: boolean
}

export interface FreePracticeSessionData {
  sessionCode: 'TL1' | 'TL2' | 'TL3'
  sessionName: string
  durationMinutes: number
  timeElapsedMinutes: number
  completed: boolean
  completedAt?: string
  // Estado e dados de pista dos dois carros gerenciados
  carSetups: {
    car1: CarMechanicalSetup
    car2: CarMechanicalSetup
  }
  feedback: {
    car1: DriverPracticeFeedback
    car2: DriverPracticeFeedback
  }
  stintsHistory: {
    car1: PracticeStint[]
    car2: PracticeStint[]
  }
  // Tabela de tempos de todos os pilotos na sessão
  leaderboard: PracticeLeaderboardEntry[]
  // Quilometragem e desgaste mecânico acumulados
  sessionMileageKm: {
    car1: number
    car2: number
  }
  // TL-RAIN-FIX-01C1: Estado físico canônico da pista nos treinos livres
  trackPhysicalState?: TrackWeatherState
}

export interface Tl1ReserveDriverAssignment {
  selected: boolean
  assignedCar: 1 | 2 | null
  reserveDriverId: string
  replacedDriverId: string
  sessionCode: 'TL1'
  selectedAt: string
}

export interface WeekendProgressState {
  version: 1
  careerId: string
  eventId: string
  seasonId: string
  round: number
  circuitId: string
  weekendFormat: WeekendFormatType
  currentStage: WeekendStageCode
  stagesHistory: Array<{
    stage: WeekendStageCode
    completedAt: string
    summary?: string
  }>
  briefingCompleted: boolean
  wearSyncStatus?: {
    stageCode?: AnyQualifyingStageCode | string
    status: 'SYNCED' | 'PENDING' | 'FAILED'
    updatedAt: string
    error?: string
    operationId?: string
  }
  // Q3-PERF-01: status da gestão autônoma de PUs da IA, desacoplada da transição Q3->Grid
  // (recibo idempotente AI_ENGINE_MGMT_{carreira}_{evento}_{rodada}; SYNCED | PENDING | FAILED)
  engineMgmtSyncStatus?: {
    status: 'SYNCED' | 'PENDING' | 'FAILED'
    updatedAt: string
    operationId?: string
    error?: string
    penaltiesApplied?: number
  }
  freePracticeData: {
    TL1?: FreePracticeSessionData
    TL2?: FreePracticeSessionData
    TL3?: FreePracticeSessionData
  }
  // RESERVE-TL1-01A: Escolha do manager para utilização do piloto reserva no TL1
  tl1ReserveAssignment?: Tl1ReserveDriverAssignment
  // Inventário físico unificado de pneus que NÃO reinicia entre as sessões do mesmo fim de semana
  tyreInventory: Record<string, PhysicalTyreSet[]> // driverId -> PhysicalTyreSet[]
  /**
   * TRACK-01 (27/12/2026): SUPERFÍCIE DA PISTA AO LONGO DO FIM DE SEMANA.
   *
   * Emborrachamento, sujeira, resíduos e aderência efetiva, por setor. Persiste
   * entre TL1 → TL2 → TL3 → classificação → corrida: é o único ponto que guarda
   * a "memória" da pista, e o motor está em `trackSurfaceService`.
   *
   * OPCIONAL de propósito: carreira salva antes deste sistema não tem o campo e
   * nasce com a condição inicial do circuito (`ensureTrackSurface`).
   */
  trackSurface?: import('@/services/trackSurfaceService').TrackSurfaceState
  // Dados de Classificação (RACE-WEEKEND-01B1/01B2: Q1, Q2, Q3 funcionais e Grid Oficial)
  qualifyingData?: {
    Q1?: QualifyingStageData
    Q2?: QualifyingStageData
    Q3?: QualifyingStageData
    SQ1?: QualifyingStageData
    SQ2?: QualifyingStageData
    SQ3?: QualifyingStageData
  }
  // Grid Oficial da Sprint após SQ3 (exclusivo da Sprint)
  sprintGrid?: OfficialGridEntry[]
  // Resultado oficial e classificação da Corrida Sprint (Incremento C2)
  sprintResult?: SprintRaceResultData
  // RESULT-AUTHORITY-01: Resultado canônico homologado da Sprint
  homologatedSprintResult?: import('@/services/resultAuthorityService').OfficialHomologatedResult
  // Grid Oficial final homologado com todos os participantes após Q3
  officialGrid?: OfficialGridEntry[]
  // RESULT-AUTHORITY-01: Resultado canônico homologado do GP Principal
  homologatedRaceResult?: import('@/services/resultAuthorityService').OfficialHomologatedResult
  // Setups mecânicos consolidados para o fim de semana (Carro 1 e Carro 2)
  carSetups?: {
    car1?: CarMechanicalSetup
    car2?: CarMechanicalSetup
  }
  /**
   * SIMULATOR-INTEGRATION-01: horas de Simulador alocadas para ESTE GP.
   * Vive no evento, não em career_state, porque morre junto com o fim de semana.
   */
  simulatorState?: {
    level: number
    hoursBudget: number
    hoursUsed: number
    costUsd: number
    sessions: Array<{
      id: string
      driverId: string
      training: string
      hours: number
      fidelityPct: number
      paceGainS: number
      appliedAt: string
    }>
    feedbackAccuracyByDriver: Record<string, number>
    paceGainByDriver: Record<string, number>
    /** Recibo de idempotência: o treino é aplicado uma única vez por GP. */
    appliedReceiptKey?: string
    appliedAt?: string
  }
  // Bônus cumulativo conquistado para Qualificação e Corrida (preparação)
  preparationBonus: {
    car1SetupOptimizedPct: number
    car2SetupOptimizedPct: number
    car1QualiPaceDeltaS: number
    car2QualiPaceDeltaS: number
    car1RacePaceDeltaS: number
    car2RacePaceDeltaS: number
  }
  updatedAt: string
}

export interface QualifyingAttemptLap {
  attemptNumber: number
  driverId: string
  carIndex: 1 | 2
  compound: TyreCompoundExtended
  tyreSetId: string
  lapTimeS: number
  sector1S: number
  sector2S: number
  sector3S: number
  tyreWearPct: number
  isValid: boolean
  invalidReason?: string
  timestamp: string
}

export interface QualifyingDriverEntry {
  position: number
  driverId: string
  driverName: string
  driverShort: string
  teamId: string
  teamName: string
  teamCode: string
  teamColor: string
  isPlayerTeam: boolean
  bestTimeS: number | null
  gapToLeaderS: number | null
  attemptsCount: number
  bestCompound?: TyreCompoundExtended
  status: 'NA_PISTA' | 'NO_BOX' | 'CLASSIFICADO' | 'ELIMINADO'
  isEliminated?: boolean
  cutPosition?: number
}

export interface QualifyingCutoffRule {
  totalDrivers: number
  q1CutoffAdvancing: number // Ex: 16 (para 22 carros), 30 (para 44 carros), 44 (para 66 carros)
  q1EliminatedCount: number // Ex: 6 (22), 14 (44), 22 (66)
  q2CutoffAdvancing: number // Ex: 10 (22), 16 (44), 22 (66)
  q2EliminatedCount: number // Ex: 6 (22), 14 (44), 22 (66)
  q3DriversCount: number // Top 10 (22), Top 16 (44), Top 22 (66)
}

export interface SprintQualifyingCutoffRule {
  totalDrivers: number
  sq1CutoffAdvancing: number // Ex: 16 (22 carros), 30 (44 carros), 44 (66 carros)
  sq1EliminatedCount: number // Ex: 6 (22), 14 (44), 22 (66)
  sq2CutoffAdvancing: number // Ex: 10 (22), 16 (44), 22 (66)
  sq2EliminatedCount: number // Ex: 6 (22), 14 (44), 22 (66)
  sq3DriversCount: number // Top 10 (22), Top 16 (44), Top 22 (66)
}

export type AnyQualifyingStageCode = 'Q1' | 'Q2' | 'Q3' | 'SQ1' | 'SQ2' | 'SQ3'

export interface QualifyingStageData {
  stageCode: AnyQualifyingStageCode
  stageName: string
  durationMinutes: number
  timeElapsedMinutes: number
  completed: boolean
  completedAt?: string
  carSetups: {
    car1: CarMechanicalSetup
    car2: CarMechanicalSetup
  }
  attemptsHistory: {
    car1: QualifyingAttemptLap[]
    car2: QualifyingAttemptLap[]
    aiAttempts?: Record<string, QualifyingAttemptLap[]>
    driverAttempts?: Record<string, QualifyingAttemptLap[]>
    [key: string]: any
  }
  leaderboard: QualifyingDriverEntry[]
  eliminatedDriverIds: string[]
  advancingDriverIds: string[]
  cutoffAdvancingCount: number
  totalParticipants: number
  isSprintQualifying?: boolean
}

export interface SprintDriverResult {
  position: number
  driverId: string
  driverName: string
  driverShort: string
  teamId: string
  teamName: string
  teamCode: string
  teamColor: string
  isPlayerTeam: boolean
  startGridPosition: number
  gridDelta: number
  totalTimeS: number
  gapToWinnerS: number
  status: 'FINISHED' | 'DNF_MECHANICAL' | 'DNF_COLLISION' | 'DNS'
  dnfReason?: string
  dnfLap?: number
  points: number
  fastestLapS: number
  hasFastestLapBonus?: boolean
  pitStopsCount: number
  tyresUsed: TyreCompoundExtended[]
}

export interface SprintRaceResultData {
  round: number
  circuitId: string
  trackName: string
  totalLaps: number
  completedAt: string
  winnerDriverId: string
  pointsDistributed: Record<string, number>
  results: SprintDriverResult[]
  fastestLap: {
    driverId: string
    driverName: string
    teamName: string
    lap: number
    timeS: number
  }
}

export interface OfficialGridEntry {
  gridPosition: number
  finalPosition: number
  driverId: string
  driverName: string
  driverShort: string
  driverNumber?: number
  driverCountryCode?: string
  teamId: string
  teamName: string
  teamCode: string
  teamColor: string
  isPlayerTeam: boolean
  /** GRID-RESERVE-CARRO-01: cockpit herdado da escalação da etapa (1|2), opcional. */
  carIndex?: number
  phaseReached: 'Q1' | 'Q2' | 'Q3' | 'SQ1' | 'SQ2' | 'SQ3'
  q1TimeS: number | null
  q2TimeS: number | null
  q3TimeS: number | null
  bestTimeS: number | null
  gapToPoleS: number | null
  status: 'CLASSIFICADO' | 'SEM_TEMPO' | 'DESCLASSIFICADO' | 'PENALIZADO'
  penaltyPositions?: number
  penaltyReason?: string
  bestCompound?: TyreCompoundExtended
  isSprintGrid?: boolean
}
