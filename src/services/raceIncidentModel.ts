/**
 * RACE-CONTROL-01A: Modelo Canônico de Incidentes, Danos e Bandeiras Amarelas
 * APEX GP Manager 2.0
 */

export type IncidentType =
  | 'DRIVER_ERROR'
  | 'SPIN'
  | 'OFF_TRACK'
  | 'TOUCH'
  | 'COLLISION'
  | 'WING_DAMAGE'
  | 'TYRE_PUNCTURE'
  | 'MECHANICAL_FAILURE'
  | 'ELECTRICAL_FAILURE'
  | 'POWER_LOSS'
  | 'DNS_PRE_RACE'

export type IncidentSeverity = 'LIGHT' | 'MODERATE' | 'SEVERE'

export type IncidentComponent =
  | 'FRONT_WING'
  | 'SUSPENSION'
  | 'TYRE'
  | 'ENGINE'
  | 'GEARBOX'
  | 'ELECTRICAL'
  | 'HYDRAULICS'
  | 'BRAKES'
  | 'CHASSIS'
  | 'NONE'

export type IncidentConsequence =
  | 'TIME_LOSS'
  | 'PERFORMANCE_DROP'
  | 'BOX_FOR_REPAIR'
  | 'DNF'
  | 'DNS'

export interface CarDamageState {
  frontWingPct: number // 0 (sem dano) a 100 (destruída)
  suspensionPct: number // 0 (íntegra) a 100 (quebrada)
  powerLossPct: number // 0 a 100
  hasPuncture: boolean
  needsWingReplacement: boolean
}

export interface RaceIncidentRecord {
  id: string
  seed: string
  lap: number
  sector: 1 | 2 | 3
  driverId: string
  driverName: string
  driverShort: string
  teamId: string
  teamName: string
  teamCode: string
  otherDriverId?: string
  otherDriverName?: string
  otherDriverShort?: string
  otherTeamCode?: string
  type: IncidentType
  severity: IncidentSeverity
  component: IncidentComponent
  consequence: IncidentConsequence
  timeLossS: number
  performancePenaltyS: number
  description: string
  sportRestriction: string
  yellowFlagGenerated: boolean
  yellowFlagSector?: 1 | 2 | 3
  yellowFlagDurationLaps: number
  resolvedLap: number
  timestamp: string
}

export interface YellowFlagState {
  id: string
  sector: 1 | 2 | 3
  startLap: number
  endLap: number
  incidentId: string
  driverShort: string
  teamCode: string
  reason: string
  paceDeltaS: number // Penalidade regulamentar em segundos por volta pelo setor sob bandeira amarela
  overtakingRestricted: boolean
}

/**
 * RACE-CONTROL-01B: Estado de Neutralização por Safety Car (SC) ou Virtual Safety Car (VSC)
 */
export type NeutralizationType = 'NONE' | 'VSC' | 'SAFETY_CAR' | 'RED_FLAG'

export type NeutralizationPhase =
  | 'DEPLOYED' // Acionado na volta corrente
  | 'ACTIVE' // Em vigor (deltas ou comboio)
  | 'ENDING' // Aviso de encerramento / SC in this lap
  | 'RESUMED' // Bandeira verde, retomada da corrida
  | 'SUSPENDED' // RACE-CONTROL-01C1: Corrida suspensa sob Bandeira Vermelha

export interface NeutralizationState {
  id: string
  type: NeutralizationType
  phase: NeutralizationPhase
  startLap: number
  endLap: number
  incidentId: string
  incidentSector?: 1 | 2 | 3
  driverShort: string
  teamCode: string
  reason: string
  lapsActive: number
  scBunchingProgress: number // 0 (sem compactação) a 1 (pelotão progressivamente formado)
  pitEntryPenaltyMultiplier: number // Multiplicador de perda no pit lane durante neutralização (ex: 0.65 = parada mais barata)
  overtakingProhibited: boolean
  redFlagDetails?: RedFlagState
}

/**
 * RACE-CONTROL-01C1: Núcleo Canônico de Interrupção por Bandeira Vermelha
 */
export type RedFlagReasonCategory =
  | 'SEVERE_ACCIDENT' // Acidente grave com necessidade de barreira/remoção complexa
  | 'TRACK_BLOCKED' // Pista bloqueada por múltiplos carros ou destroços massivos
  | 'EXTREME_WEATHER' // Condição meteorológica extrema (chuva torrencial/aquaplanagem severa)
  | 'FACILITY_FAILURE' // Falha estrutural de segurança da pista

export interface RollingRestartReceipt {
  resumptionId: string
  redFlagId: string
  lap: number
  resumedAt: string
  eligibleDriversCount: number
  restartOrder: string[] // driverIds ordenados
  safetyCarLeadLaps: number
  greenFlagLap: number
  decisionOrigin?: 'FIA_REGULATORY' | 'PLAYER_FORCED'
  isForcedByPlayer?: boolean
  forcedWeatherCondition?: string
}

/**
 * RACE-CONTROL-01C2B1: Recibo Canônico de Relargada PARADA (Standing Restart)
 */
export interface StandingRestartReceipt {
  resumptionId: string
  redFlagId: string
  lap: number
  resumedAt: string
  eligibleDriversCount: number
  gridOrder: string[] // driverIds ordenados nas posições de largada (P1 a PN)
  formationLapCompleted: boolean
  lightsCountdownSequence: number[] // Ex: [1, 2, 3, 4, 5] (luzes vermelhas acendendo e apagando)
  lightsOutLap: number
  initialReactionDeltasS: Record<string, number> // driverId -> delta inicial de largada/reação
  incidentsAtStartCount: number
  decisionOrigin?: 'FIA_REGULATORY' | 'PLAYER_FORCED'
  isForcedByPlayer?: boolean
  forcedWeatherCondition?: string
}

export type ResumptionReceipt = RollingRestartReceipt | StandingRestartReceipt

/**
 * RACE-CONTROL-01C2C1: Recibo Canônico e Idempotente de Troca de Pneus durante Bandeira Vermelha.
 * Registra a operação por carreira, evento, interrupção e carro.
 * Garante idempotência: sem desconto duplicado, sem restauração de pneus velhos, sem troca pós-relargada.
 */
export interface RedFlagTyreChangeReceipt {
  id: string
  careerId: string
  eventId: string
  redFlagId: string
  driverId: string
  driverShort: string
  teamId: string
  isPlayerTeam: boolean
  lap: number
  timestamp: string
  previousCompound: import('./raceInteractiveModel').TyreCompoundExtended
  previousTyreSetId?: string
  previousWearPct: number
  installedCompound: import('./raceInteractiveModel').TyreCompoundExtended
  installedTyreSetId?: string
  installedWearPct: number
  action: 'MAINTAIN' | 'CHANGE'
  reason: string
}

/**
 * RACE-CONTROL-01C2C2A: Recibo Canônico e Idempotente de Reparos e Substituições
 * de Componentes permitidos durante a interrupção por Bandeira Vermelha.
 * Registra a operação por carreira, evento, interrupção e carro.
 * Garante idempotência: chave única por carreira/evento/interrupção/carro/componente,
 * sem cobrança em duplicidade, sem criação fictícia de peças, sem restauração artificial
 * de motores ou combustível e sem permitir modificações após a relargada.
 */
export type RedFlagInterventionType =
  | 'FRONT_WING_REPLACEMENT' // Substituição de asa dianteira avariada por peça reserva
  | 'COOLING_CLEANING' // Limpeza de radiadores/laterais obstruídas
  | 'MINOR_DEBRIS_CLEARING' // Limpeza de detritos pontuais na carenagem
  | 'REJECTED_PARC_FERME' // Tentativa bloqueada por parque fechado (motor, combustível, suspensão integral)
  | 'REJECTED_OUT_OF_STOCK' // Tentativa bloqueada por falta de peça no inventário
  | 'REJECTED_PROHIBITED' // Operação estritamente proibida pelo regulamento esportivo

export interface RedFlagRepairReceipt {
  id: string
  careerId: string
  eventId: string
  redFlagId: string
  driverId: string
  driverShort: string
  teamId: string
  carIndex: 1 | 2
  isPlayerTeam: boolean
  lap: number
  timestamp: string
  interventionType: RedFlagInterventionType
  componentAffected: IncidentComponent
  status: 'EXECUTED' | 'REJECTED'
  regulatoryRuleRef: string // ex: "FIA Art. 57.4 / Ruleset 2026.1_PROVISIONAL"
  costUsd: number
  penaltyApplied?: {
    type: 'GRID' | 'TIME' | 'PIT_LANE_START'
    value: number
    description: string
  }
  // Estado físico do componente anterior retirado
  previousComponent: {
    id?: string
    name: string
    conditionPct: number
    wearPct: number
    physicalSerial?: string
    isDamaged: boolean
  }
  // Estado físico do componente instalado
  installedComponent?: {
    id?: string
    name: string
    conditionPct: number
    wearPct: number
    physicalSerial?: string
  }
  damageBeforePct: number
  damageAfterPct: number
  rejectionReason?: string
  description: string
}

export interface RedFlagPhysicalWingPart {
  id: string
  teamId: string
  driverId?: string
  serial: string
  conditionPct: number
  isInstalled: boolean
  isAvailable: boolean
}

/**
 * RACE-CONTROL-01C2C3B1: Recibo Canônico de Encerramento Definitivo de Corrida Suspensa.
 * Garante que a decisão oficial de não retomar homologue o resultado uma única vez.
 */
export interface TerminationReceipt {
  receiptId: string
  careerId: string
  seasonId?: string
  eventId: string
  redFlagId: string
  reason: string
  decisionOrigin: 'RACE_CONTROL' | 'PLAYER_FORCED'
  terminatedAt: string
  regulatoryReferenceLap: number
  pointsTier: string
  pointsAwarded: boolean
  homologatedResultId: string
  pointsDistributed: Record<string, number>
  hasHistoricalGap: boolean
  resolvedProvisionally?: boolean
  isOfficialized: boolean
}

/**
 * RACE-CONTROL-01C3B-A: Registro de reavaliação de pista pela Direção de Prova
 * durante a suspensão por Bandeira Vermelha.
 */
export type RedFlagReevaluationVerdict =
  | 'TRACK_STILL_UNSAFE' // Pista ainda insegura
  | 'INCIDENT_RESOLVED_SAFE' // Incidente ou bloqueio físico removido/reparado com pista liberada
  | 'WEATHER_COMPATIBLE_SAFE' // Condições meteorológicas melhoraram e estão compatíveis com a retomada
  | 'RESUMPTION_NOT_AUTHORIZED' // Critérios adicionais de segurança ou regulamento ainda não autorizam a retomada

export interface RedFlagReevaluationRecord {
  id: string
  redFlagId: string
  evaluatedAt: string
  elapsedSuspensionMinutes: number
  verdict: RedFlagReevaluationVerdict
  previousTrackCondition: string
  newTrackCondition: string
  isAuthorizedToResume: boolean
  reason: string
  category: RedFlagReasonCategory
  details: {
    incidentResolved?: boolean
    weatherIntensityPct?: number
    waterDepthMm?: number
    weatherCondition?: string
    barrierRepaired?: boolean
    trackCleared?: boolean
  }
}

export type RedFlagFlowStage =
  | 'RUNNING'
  | 'RED_FLAG'
  | 'RED_FLAG_INTERVENTION'
  | 'RESTART_GRID'
  | 'RESTARTING'
  | 'FINISHED'

export interface RedFlagGridSlot {
  position: number
  driverId: string
  driverShort: string
  driverName: string
  teamCode: string
  teamColor: string
  compound: import('./raceInteractiveModel').TyreCompoundExtended
  tyreWearPct: number
  tyreSetId?: string
  startsFromPitLane?: boolean
  lapDeficit: number
  status: string
  isPlayerTeam: boolean
}

export interface RedFlagState {
  id: string
  lap: number
  officialLap?: number
  stage?: RedFlagFlowStage
  sequence?: number
  redFlagEventId?: string
  suspendedAt: string
  reasonCategory: RedFlagReasonCategory
  reason: string
  incidentId?: string
  incidentIds?: string[]
  trackCondition: string
  carsPreservedCount: number
  leaderDriverId: string
  activeClassificationSnapshot: {
    driverId: string
    position: number
    lap: number
    gapToLeaderS: number
    status: string
    tyreWearPct: number
    fuelLapsRemaining?: number
  }[]
  canonicalRestartGrid?: RedFlagGridSlot[]
  isSuspended: boolean
  resumptionPending: boolean
  resolvedProvisionally?: boolean
  restartExecuted?: boolean
  terminationReceipt?: TerminationReceipt
  restartType?: 'ROLLING' | 'STANDING'
  restartReceipt?: ResumptionReceipt
  isForcedByPlayer?: boolean
  decisionOrigin?: 'FIA_REGULATORY' | 'PLAYER_FORCED'
  physicalObstructionCleared?: boolean
  tyreChangeReceipts?: RedFlagTyreChangeReceipt[]
  pendingTyreDecisions?: Record<
    string,
    {
      driverId: string
      action: 'MAINTAIN' | 'CHANGE'
      targetCompound: import('./raceInteractiveModel').TyreCompoundExtended
      targetTyreSetId?: string
      confirmedAt?: string
    }
  >
  repairReceipts?: RedFlagRepairReceipt[]
  pendingRepairDecisions?: Record<
    string,
    {
      driverId: string
      requestedIntervention: RedFlagInterventionType
      componentAffected: IncidentComponent
      targetPartId?: string
      confirmedAt?: string
    }
  >
  preparedCars?: Record<
    string,
    {
      driverId: string
      confirmed: boolean
      confirmedAt?: string
      tyreChoiceSummary?: string
      repairChoiceSummary?: string
    }
  >
  /** Relógio de suspensão independente (em minutos acumulados) */
  suspensionElapsedMinutes?: number
  /** Histórico canônico de reavaliações da interrupção */
  reevaluationsHistory?: RedFlagReevaluationRecord[]
  /** Última reavaliação realizada pela Direção de Prova */
  lastReevaluation?: RedFlagReevaluationRecord
}
