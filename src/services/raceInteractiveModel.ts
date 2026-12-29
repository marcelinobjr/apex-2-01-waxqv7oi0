/**
 * APEX GP Manager 2.0 — Interactive Commands & Dynamic Execution Model (RACE-LIVE-02A)
 *
 * Especificação:
 * - Processamento incremental e determinístico da corrida volta a volta.
 * - Suporta comandos interativos do jogador durante a prova:
 *   1. Chamar piloto para boxes (próxima passagem ou volta específica, composto novo selecionado, cancelar se pendente).
 *   2. Gerenciamento de ritmo: POUCO_DESGASTE ('CONSERVATIVE'), EQUILIBRADO ('BALANCED'), MODO_ATAQUE ('AGGRESSIVE').
 * - Preserva rigorosamente o determinismo: mesma seed + mesmo estado inicial + mesmos comandos = exatamente o mesmo resultado.
 * - Registra rádio de equipe responsivo com confirmações, rejeições e status de execução.
 * - Imutabilidade: comandos aplicados em volta V influenciam unicamente voltas >= V.
 */

import type { TyreCompound } from './raceEngine'
import type { TrackSurfaceState } from './trackSurfaceDynamics'

export type TyreCompoundExtended = 'SOFT' | 'MEDIUM' | 'HARD' | 'INTERMEDIATE' | 'WET'

export interface PhysicalTyreSet {
  id: string
  compound: TyreCompoundExtended
  setNumber?: number
  wearPct: number
  lifePct?: number
  condition?: 'NOVO' | 'POUCO_USO' | 'USADO' | 'MUITO_USO'
  isNew?: boolean
  isAvailable: boolean
  allocatedToDriverId?: string
  allocatedToCarIndex?: 1 | 2
  lapsUsed: number
}

/** TYRE-WEAR-LEDGER-01 — um stint completo (largada → troca ou bandeirada). */
export interface StintLedgerEntry {
  compound: TyreCompoundExtended
  tyreSetId?: string
  startLap: number
  endLap: number
  laps: number
  wearAtEndPct: number
  /** Como o stint terminou: troca normal, abandono ou bandeirada. */
  endedBy: 'PIT' | 'DNF' | 'BANDEIRADA'
}

export interface PitStopRecord {
  id: string
  lap: number
  driverId: string
  driverShort: string
  teamId: string
  previousCompound: TyreCompoundExtended
  /** TYRE-WEAR-LEDGER-01: desgaste EXATO (%) do pneu que saiu, no momento da troca. */
  previousWearPct?: number
  /** TYRE-WEAR-LEDGER-01: voltas rodadas naquele stint. */
  previousStintLaps?: number
  /** TYRE-WEAR-LEDGER-01: id do jogo físico que saiu (auditoria do estoque). */
  previousTyreSetId?: string
  installedCompound: TyreCompoundExtended
  tyreSetId?: string
  crewTimeS: number // Tempo da troca de pneus (variável por nível do Centro de Pit-Stop)
  pitLaneLossS: number // Perda no pit lane
  waitingTimeS?: number // Tempo de espera (double stack / tráfego nos boxes)
  serviceError?: 'WHEEL_STUCK' | 'SLOW_STOP' | 'UNSAFE_RELEASE' | null
  totalLossS: number // Perda total (crew + espera + pit lane)
  isDoubleStack: boolean
  timestamp: string
}

export type DecisionOrigin =
  | 'RADIO_ORDER'
  | 'PLANNED_STOP'
  | 'DRIVER_REQUEST'
  | 'WEATHER_FORECAST'
  | 'SAFETY_CAR_WINDOW'

// ===== RACE-STRATEGY-01: Estratégia pré-corrida canônica =====
export interface StrategyStintPlan {
  stintIndex: number
  plannedStartLap: number // Stint 0 = largada (volta 1); stints seguintes = volta planejada da parada
  plannedLaps?: number
  paceMode?: PaceMode
  compound: TyreCompoundExtended
  tyreSetId?: string // Conjunto físico escolhido do inventário real
}

export interface DriverRaceStrategyPlan {
  driverId: string
  driverName?: string
  carIndex: 1 | 2
  paceMode: PaceMode
  startingCompound?: TyreCompoundExtended
  startingTyreSetId?: string
  totalStints?: number
  stints: StrategyStintPlan[]
}

export interface RaceStrategyPlan {
  careerId: string
  eventId: string
  confirmedAt: string
  drivers: DriverRaceStrategyPlan[]
}

/**
 * RACE-STRATEGY-01 — Função canônica de compostos disponíveis no inventário físico
 * do piloto. Única fonte de verdade para o motor interativo, modais e telas de
 * estratégia: evita duplicações e dependências circulares (o modelo não importa
 * o motor; o motor importa o modelo).
 */
export function computeAvailableCompounds(
  state: Pick<InteractiveRaceSessionState, 'playerTyreInventory'> | undefined,
  driverId: string,
): TyreCompoundExtended[] {
  if (!state?.playerTyreInventory) return []
  const inv = state.playerTyreInventory[driverId] || []
  const seen = new Set<TyreCompoundExtended>()
  for (const s of inv) {
    if (s.isAvailable) seen.add(s.compound)
  }
  return Array.from(seen)
}

export interface PendingPlayerDecision {
  id: string
  type:
    | 'PIT_STOP_COMPOUND'
    | 'TECHNICAL_ISSUE'
    | 'WEATHER_CHANGE'
    | 'TYRE_PUNCTURE'
    | 'PLANNED_PIT'
    | 'SPONTANEOUS_PIT_REQUEST'
    | 'NEUTRALIZATION_PIT_OPPORTUNITY'
    | 'INCIDENT_ALERT'
  origin: DecisionOrigin
  neutralizationType?: import('./raceIncidentModel').NeutralizationType
  driverId: string
  driverName: string
  driverShort: string
  carIndex: 1 | 2
  lap: number
  title: string
  description: string
  reason?: string // Ex: 'Desgaste elevado (>75%)', 'Chuva aumentando na pista', 'Perda repentina de aderência'
  currentPosition?: number
  gapToLeaderS?: number
  currentCompound?: TyreCompoundExtended
  currentWearPct?: number
  suggestedCompound?: TyreCompoundExtended
  availableCompounds?: TyreCompoundExtended[]
  options?: Array<{
    id: string
    label: string
    description?: string
    compound?: TyreCompoundExtended
    tyreSetId?: string
    action: 'BOX_NOW' | 'DELAY_ONE_LAP' | 'CANCEL_OR_REJECT' | 'CHANGE_STRATEGY'
  }>
  /**
   * PLAYER-TYRE-CHOICE-02 (25/12/2026) — O JOGADOR ESCOLHE O PNEU DA PARADA.
   *
   * Antes, o composto da parada vinha SEMPRE do plano pré-corrida (d.c.plannedCompounds[0]
   * ou a sugestão calculada). Em pista que mudou de condição, o painel oferecia
   * um único composto — o errado — e o jogador não tinha como pedir outro.
   *
   * Agora a decisão carrega a LISTA de compostos realmente disponíveis no
   * inventário físico do piloto (`chooseCompoundList`), com o sugerido destacado,
   * e o painel deixa escolher. `suggestedCompound` segue existindo como a
   * recomendação padrão (retrocompatível com todo o resto do motor).
   */
  chooseCompoundList?: TyreCompoundExtended[]
  resolved: boolean
  resolvedAt?: string
  chosenOptionId?: string
  // INJURY-PAUSE-01: linha de estado do piloto em acidente (ileso/lesionado).
  // Forma estruturada produzida pelo motor (raceInteractiveEngine.injuryLineFor)
  // a partir do injuryRoster injetado; string mantida para compatibilidade.
  injuryLine?:
    | string
    | {
        driverId: string
        severity: string
        label: string
        body: string
        returnsAtRound: number
        returnsAtSeason?: number
      }
}

export interface TrackWeatherState {
  condition: 'SECO' | 'CHUVA_LEVE' | 'CHUVA_MODERADA' | 'CHUVA_FORTE'
  rainIntensityPct: number // 0 a 100%
  trackWaterDepthMm: number // 0 a 10mm de água na pista
  /** WEATHER-TYRE-02: Nível normalizado de água acumulada na pista 0.0 -> 1.0 */
  trackWaterLevel?: number // 0.00-0.05 seco; 0.05-0.20 úmido; 0.20-0.45 molhado leve; 0.45-0.70 molhado; 0.70-1.00 muita água / risco aquaplanagem
  /** WEATHER-TYRE-02: Estado canônico de precipitação */
  precipitationState?: 'DRY' | 'DRIZZLE' | 'LIGHT_RAIN' | 'MODERATE_RAIN' | 'HEAVY_RAIN'
  /** WEATHER-TYRE-02: Condição descritiva da pista */
  trackWaterCondition?: 'SECA' | 'UMIDA' | 'MOLHADA_LEVE' | 'MOLHADA' | 'MUITO_MOLHADA'
  dryLineFormationPct: number // 0 a 100% de trilho seco
  drainageRate: number // capacidade de escoamento do asfalto (mm/volta)
  airTempC: number
  trackTempC: number
  sectorGrip: [number, number, number] // Grip de 0.0 (alargado/gelo) a 1.0 (seco emborrachado)
  weatherTrend?:
    | 'STABLE'
    | 'RAIN_APPROACHING'
    | 'RAIN_INTENSIFYING'
    | 'RAIN_EASING'
    | 'TRACK_DRYING'
  forecastRadar?: {
    expectedRainInLaps: number | null // null se não há chuva prevista
    expectedRainPeakIntensityPct: number
    dryingEstimatedLaps: number | null
    uncertaintyPct: number // margem de erro da previsão (ex: 15% a 25%)
    forecastMessage: string
  }
  /** WEATHER-TYRE-01: Rastreamento do último estado de alerta emitido para evitar spam no rádio */
  lastNotifiedWeatherPhase?:
    | 'DRY'
    | 'RAIN_APPROACHING'
    | 'RAIN_STARTED'
    | 'INTERMEDIATE_WINDOW'
    | 'WET_WINDOW'
    | 'RAIN_STOPPED'
    | 'DRY_LINE_SLICK_WINDOW'
}

/**
 * WEATHER-TYRE-01: Tabela canônica de multiplicadores de desgaste por composto e condição de pista.
 * Centraliza os valores de desgaste para evitar inconsistências entre motor, UI e testes.
 */
export const CANONICAL_WEATHER_TYRE_WEAR_CONFIG = {
  // Pneus de Chuva Extrema (WET)
  WET: {
    HEAVY_WATER_WEAR: 0.8, // w >= 2.5mm: condição ideal
    MODERATE_WATER_WEAR: 1.3, // 1.0 <= w < 2.5mm: piso intermediário
    DAMP_WATER_WEAR: 2.3, // 0.4 <= w < 1.0mm: pista secando (superaquecimento)
    DRY_TRACK_WEAR: 3.0, // w < 0.4mm: pista seca (desgaste muito elevado)
  },
  // Intermediários (INTERMEDIATE)
  INTERMEDIATE: {
    TOO_WET_WEAR: 1.3, // w >= 2.8mm: água excessiva
    GOLDEN_WINDOW_WEAR: 1.0, // 0.6 <= w < 2.8mm: janela ideal
    NEAR_DRY_WEAR: 1.6, // 0.2 <= w < 0.6mm: pista quase seca
    DRY_TRACK_WEAR: 2.5, // w < 0.2mm: pista seca (desgaste elevado)
  },
  // Slicks (SOFT, MEDIUM, HARD)
  SLICK: {
    TORRENTIAL_WEAR: 2.8, // w >= 2.5mm: delúvio (risco altíssimo, desgaste moderado a alto)
    WET_TRACK_WEAR: 2.1, // 1.2 <= w < 2.5mm: pista molhada
    DAMP_TRACK_WEAR: 1.5, // 0.4 <= w < 1.2mm: pista úmida
    DRY_TRACK_WEAR: 1.0, // w < 0.4mm: condição nominal de piso seco
  },
} as const

export type PaceMode = 'CONSERVATIVE' | 'BALANCED' | 'AGGRESSIVE'

export type CommandType =
  | 'CALL_BOX'
  | 'CANCEL_BOX'
  | 'SET_PACE'
  | 'RESOLVE_DECISION'
  /**
   * TEAM-ORDERS-01 (25/12/2026) — ORDEM DE EQUIPE PELO RÁDIO.
   *
   * O jogador pede que o companheiro deixe o outro carro passar. Não é uma
   * ordem que sempre se cumpre: o piloto decide na hora, a partir do que está
   * sentindo naquele momento (posição, desgaste, se está mais rápido) e do
   * quanto ele tolera obedecer. Pode cumprir, cumprir reclamando ou RECUSAR.
   *
   * Recusa é aceitável pela regra do dono (25/12/2026): «pode desobedecer na
   * pista». Quando recusa, o carro não troca de posição — e o jogador fica
   * sabendo pelo rádio, não pela classificação.
   */
  | 'TEAM_ORDER'
  /**
   * FRONT-WING-ADJUST-01 (25/12/2026) — AJUSTE DE ASA DIANTEIRA NA PARADA.
   *
   * A FIA 2026 (Apêndice B2, item 2.1) permite UMA única intervenção de acerto
   * durante a corrida: a posição dos perfis da asa dianteira, usando as mesmas
   * peças. Suspensão, altura, barras e cambagem estão proibidas sob parc fermé.
   *
   * O comando muda o `frontWingFlap` do carro e passa a valer da próxima parada
   * em diante — nunca retroativamente. Aplicar no box custa 1,5s de serviço.
   */
  | 'SET_FRONT_WING'

export type CommandStatus = 'PENDING' | 'EXECUTED' | 'REJECTED' | 'CANCELLED'

export interface DriverCommand {
  id: string
  careerId: string
  eventId: string
  driverId: string
  driverName?: string
  driverShort?: string
  type: CommandType
  targetLap: number // Volta em que a ordem foi expedida / deve surtir efeito
  createdLap: number
  status: CommandStatus
  rejectionReason?: string
  params: {
    compound?: TyreCompound | TyreCompoundExtended
    paceMode?: PaceMode
    tyreSetId?: string
    decisionId?: string
    decisionOptionId?: string
    /** TEAM-ORDERS-01: piloto que deve CEDER a posição (quem recebe a ordem). */
    yieldDriverId?: string
    /** TEAM-ORDERS-01: piloto que deve PASSAR (o beneficiado pela ordem). */
    benefitDriverId?: string
    /**
     * FRONT-WING-ADJUST-01: novo grau de flap da asa dianteira (1 a 10).
     * 1 = pouquíssima carga (velocidade máxima); 10 = muita carga (curva).
     */
    frontWingFlap?: number
  }
  timestamp: string
}

export interface LiveRadioMessage {
  id: string
  lap: number
  channel: 'team' | 'driver1' | 'driver2' | 'race_control'
  driverId?: string
  speaker: 'ENGINEER' | 'DRIVER' | 'SYSTEM'
  text: string
  severity: 'info' | 'warn' | 'success' | 'error'
  timestamp: string
}

export interface InteractiveDriverRuntimeState {
  driverId: string
  driverName: string
  driverShort: string
  driverNumber: number
  teamId: string
  teamName: string
  teamCode: string
  teamColor: string
  isPlayerTeam: boolean
  carIndex?: 1 | 2
  // Atributos de performance
  qualifyingPace: number
  racePace: number
  consistency: number
  overtaking: number
  defending: number
  tyreManagement: number
  starts: number
  carPerformance: number
  enginePower: number
  engineReliability: number
  // Estado dinâmico da corrida
  startGridPos: number
  currentPosition: number
  currentCompound: TyreCompoundExtended
  tyresUsed: TyreCompoundExtended[]
  currentTyreSetId?: string
  tyreAgeLaps: number
  tyreWearPct: number
  pitStopsDone: number
  pitStopsHistory: PitStopRecord[]
  /** TYRE-WEAR-LEDGER-01: um registro por stint rodado, para auditar a corrida
   *  depois da bandeirada (composto, jogo físico, voltas e desgaste final). */
  stintLedger?: StintLedgerEntry[]
  /**
   * TEAM-ORDERS-01 (25/12/2026) — RÁDIO DE MÃO DUPLA E ORDEM DE EQUIPE.
   *
   * `weekendResentment` é o descontentamento do piloto NESTA CORRIDA (0 a 100).
   * Nasce de ordem de equipe que ele cumpriu a contragosto, de ordem que ele
   * recusou e de batida; morre com o fim de semana. Não toca na moral de
   * temporada (`driverMoraleService`), que decide renovação de contrato.
   *
   * `frontWingFlap` guarda o grau de asa que o carro VAI usar da próxima
   * parada em diante. É o único acerto permitido em corrida pela FIA 2026
   * (Apêndice B2, 2.1). Ausente = usa o grau do setup do fim de semana.
   */
  weekendResentment?: number
  frontWingFlap?: number
  /** Grau de asa efetivamente em uso (aplicado no box, vale daí em diante). */
  activeFrontWingFlap?: number
  /**
   * Grau de asa IDEAL para o circuito, calculado na abertura da sessão.
   * Guardado no piloto para o rádio do ajuste não precisar do objeto `circuit`
   * dentro de `registerPlayerCommand`, que não o recebe.
   */
  frontWingIdeal?: number
  pendingPitStop?: {
    scheduledLap: number
    targetCompound: TyreCompoundExtended
    targetTyreSetId?: string
    commandId?: string
  }
  isServingPitStop?: boolean
  currentServingPitStop?: PitStopRecord
  plannedStopsLaps: number[]
  plannedCompounds: TyreCompoundExtended[]
  currentPaceMode: PaceMode
  lastSpontaneousRequestLap?: number // RACE-STRATEGY-01: cooldown da solicitação espontânea de parada
  totalAccumulatedTimeS: number
  currentLapTimeS: number
  previousLapTimeS?: number
  fastestLapS: number
  gapToLeaderS: number
  weatherState?: TrackWeatherState // Condição da pista percebida neste momento
  status: 'FINISHED' | 'DNF_MECHANICAL' | 'DNF_COLLISION' | 'DNS'
  dnfReason?: string
  dnfLap?: number
  damage?: import('./raceIncidentModel').CarDamageState
  // CAR-COMPONENTS-01C3A: Desgaste e penalidade dos componentes aerodinâmicos instalados (início da sessão)
  // PU-CONDITION-RACE-01: Condição mecânica efetiva da unidade de potência instalada
  // (valor de LARGADA — retrato do início, não é reescrito durante a prova).
  installedPuConditionPct?: number
  installedPuComponentId?: string
  /**
   * PU-WEAR-LIVE-01 (28/12/2026): condição da PU que ANDA com a corrida.
   *
   * Nasce igual a `installedPuConditionPct` e é decrementada a cada volta com a
   * MESMA fórmula do motor batch (`extensaoKm * 0.012`). Antes, o painel ao vivo
   * só lia a condição: um motor de 68,6% terminava a prova em 68,6%, enquanto a
   * simulação batch cobrava o desgaste. Duas provas iguais gastavam diferente.
   */
  currentPuConditionPct?: number
  installedFloorWearPct?: number
  installedDiffuserWearPct?: number
  aeroWearPenaltyS?: number
  /**
   * FREIO-WEAR-PERF-01 (27/12/2026): condição do freio instalado (100 = novo) e a
   * perda por volta que ela causa. Antes o freio só existia no risco de falha e
   * não pesava no tempo — o carro freava igual com a peça em 17%.
   */
  installedBrakeConditionPct?: number
  brakeWearPenaltyS?: number
  // SETUP-CAMBER-01E2A1: Cambagem no desempenho de GP e Sprint
  camberLevel?: number
  camberNetLapDeltaS?: number
  // CHASSIS-BREAKDOWN-01: risco mecânico por volta das peças genéricas instaladas
  // (gearbox, brakes, suspension, front_wing, rear_wing, sidepods) + o componente
  // crítico que quebra quando o risco dispara. Mesmo modelo do batch (raceEngine).
  genericComponentsRiskPerLap?: number
  criticalGenericComponent?: string
  // CAR-CONDITION-LIVE-04: condição do carro (média das peças instaladas) que o
  // painel lê. Nasce no início da sessão; sessões antigas recebem o valor por
  // backfill a cada volta (preenchimento tipado, sem cast no motor).
  componentConditionPct?: number
  // PISTA-VIVA-01: estado da superfície da pista calculado para este piloto na
  // última volta processada (escrito pelo motor, lido por getLiveTrackSurface).
  __trackSurface?: TrackSurfaceState
}

export interface InteractiveRaceSessionState {
  version: 2
  careerId: string
  eventId: string
  circuitId: string
  seed: string
  totalLaps: number
  currentSimulatedLap: number // Quantas voltas já foram calculadas
  drivers: InteractiveDriverRuntimeState[]
  commands: DriverCommand[]
  radioMessages: LiveRadioMessage[]
  playerTyreInventory: Record<string, PhysicalTyreSet[]> // driverId -> sets
  spareWingsInventory?: Record<string, import('./raceIncidentModel').RedFlagPhysicalWingPart[]> // teamId ou driverId -> peças de asa sobressalentes
  rulesetFrozen?: import('@/data/ruleset').FrozenRulesSnapshot // snapshot regulamentar da sessão
  pendingDecisions: PendingPlayerDecision[]
  weatherState?: TrackWeatherState
  // PISTA-VIVA-01: superfície da pista da última volta processada, para a tela.
  trackSurface?: TrackSurfaceState
  // INJURY-PAUSE-01: roster de lesões vigentes injetado pelo chamador (o motor
  // não fala com o banco) — driverId -> registro de lesão do injuryService.
  injuryRoster?: Record<string, unknown>
  /**
   * RACE-PROCEDURE-01 (25/12/2026): pilotos que entraram nos boxes antes da
   * volta de apresentação e por isso largam do pit lane, atrás de todo o grid.
   * Guardado no estado para a tela e o relatório poderem auditar a decisão
   * depois da largada — não é dado temporário de UI.
   */
  pitLaneStarters?: string[]
  isSprintRace?: boolean // Indica se esta sessão interativa é a Corrida Sprint
  strategyPlan?: RaceStrategyPlan // Estratégia confirmada pré-corrida (estado inicial canônico)
  pitCenterLevels?: Record<string, number> // teamId -> nível do Centro de Pit-Stop (1..5)
  pitStopHistory: PitStopRecord[]
  activeYellowFlags?: import('./raceIncidentModel').YellowFlagState[]
  activeNeutralization?: import('./raceIncidentModel').NeutralizationState
  neutralizationsHistory?: import('./raceIncidentModel').NeutralizationState[]
  activeRedFlag?: import('./raceIncidentModel').RedFlagState
  redFlagsHistory?: import('./raceIncidentModel').RedFlagState[]
  resumptionReceipts?: import('./raceIncidentModel').ResumptionReceipt[]
  lastForcedRestartAtLap?: number // APEX-RACE-RED-01: Volta em que ocorreu retomada forçada
  forcedRestartActive?: boolean // APEX-RACE-RED-01: Flag ativa indicando retomada sob condições adversas
  forcedRestartWeatherCondition?: string // APEX-RACE-RED-01: Condição climática nominal no momento da retomada forçada
  redFlagTyreReceipts?: import('./raceIncidentModel').RedFlagTyreChangeReceipt[]
  redFlagRepairReceipts?: import('./raceIncidentModel').RedFlagRepairReceipt[]
  terminationReceipt?: import('./raceIncidentModel').TerminationReceipt
  incidentsHistory?: import('./raceIncidentModel').RaceIncidentRecord[]
  fastestLap: {
    driverId: string
    driverName: string
    teamName: string
    lap: number
    timeS: number
  }
  isFinished: boolean
  isOfficialized: boolean
  lapClassificationHistory?: Array<{
    lap: number
    order: Array<{
      driverId: string
      position: number
      gapToLeaderS: number
      totalAccumulatedTimeS: number
      lapsCompleted: number
      status: string
    }>
  }>
}
