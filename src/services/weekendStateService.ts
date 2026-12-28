/**
 * APEX GP Manager 2.0 — Weekend State Service (RACE-WEEKEND-01A)
 *
 * Gerencia a progressão canônica do fim de semana de corrida:
 * - Sequência rigorosa dos contratos congelados (Briefing -> TL1 -> TL2 -> TL3 ...)
 * - Gating de acesso: bloqueia pular para a corrida sem concluir etapas obrigatórias
 * - Persistência do estado do fim de semana em season_events.results.weekendProgress
 * - Inventário físico de pneus persistente ao longo do fim de semana (não reinicia entre TL1 e TL2/TL3)
 * - Simulação e execução de treinos livres com modelos reais de piloto, carro, motor, pneus e clima
 */

import pb from '@/lib/pocketbase/client'
// RATE-LIMIT-SIM-01: o PocketBase limita requisições por IP e o fluxo de fim de semana
// dispara centenas em sequência. Sem retry, um 429 derrubava o recibo em silêncio.
import { comRetry } from '@/lib/pbRetry'
import { circuits, type Circuit, findCanonicalDriver } from '@/data/game'
import { createRNG, buildCompetitorsList, type CompetitorEntry } from '@/services/raceEngine'
import { canonicalDriversRawData } from '@/data/driversData'
import {
  calculateAeroComponentLapPenalty,
  getCircuitAeroSensitivity,
  getTeamAeroFactor,
} from '@/services/aeroWearPerformanceService'
import {
  generateInitialTyreInventory,
  computeTrackWeatherForLap,
  compoundVsTrackFitness,
} from '@/services/raceInteractiveEngine'
import {
  calculateCamberPhysicalEffects,
  getCircuitCamberCharacteristics,
} from '@/services/camberPhysicalModel'
import type { CareerRecord, CareerStateRecord, CareerReceiptRecord } from '@/services/career'
import {
  teamManagementService,
  runAiEngineManagementAfterQ3,
  type SeasonEventRecord,
  type SeasonRecord,
  type CarComponentRecord,
  type ComponentUsageEvent,
} from '@/services/teamManagement'
import { computeSprintLaps, FIA_SPRINT_POINTS_SCALE, getRulesetByVersion } from '@/data/ruleset'
import {
  evaluateDriverSuperlicenceEligibility,
  recordHomologatedMileageEvent,
} from '@/services/superlicenceService'
import { careerService } from '@/services/career'
import { autoAllocateSimulatorHours, computeSimulatorAllocation } from '@/services/simulatorService'
import { qualifyingSavePerfService } from '@/services/qualifyingSavePerfService'
import {
  applyCarPass,
  applyIdleStep,
  ensureTrackSurface,
  freezeReferenceGrip,
  gripPaceDeltaS,
  readSurface,
  recordHistory,
  type TrackSurfaceState,
} from '@/services/trackSurfaceService'
import { canonicalDriversRawData as __canonicalRaw } from '@/data/driversData'
import { weekendLineupService, type RoundLineup } from '@/services/weekendLineupService'
import { reconcileWeekendGridWithContracts } from './weekendGridReconciliation'
import type {
  WeekendProgressState,
  WeekendStageCode,
  Tl1ReserveDriverAssignment,
  CarMechanicalSetup,
  FreePracticeSessionData,
  PracticeStint,
  PracticeLeaderboardEntry,
  PracticeLapTime,
  DriverPracticeFeedback,
  DriverSetupProposal,
  QualifyingAttemptLap,
  QualifyingDriverEntry,
  QualifyingCutoffRule,
  SprintQualifyingCutoffRule,
  AnyQualifyingStageCode,
  QualifyingStageData,
  OfficialGridEntry,
  SprintRaceResultData,
  SprintDriverResult,
} from './weekendModel'
import type {
  TyreCompoundExtended,
  PhysicalTyreSet,
  TrackWeatherState,
  InteractiveRaceSessionState,
} from '@/services/raceInteractiveModel'

export type PracticeWeatherCondition = 'SECO' | 'CHUVA_LEVE' | 'CHUVA_FORTE' | 'NUBLADO'

/**
 * Normaliza qualquer formato de payload meteorológico de evento (objeto canônico ou string legada)
 * para a condição meteorológica canônica (PracticeWeatherCondition string).
 * Nunca trata silenciosamente uma condição desconhecida como pista seca:
 * lança erro se um valor inválido for fornecido.
 */
export function extractPracticeWeatherCondition(weather: unknown): PracticeWeatherCondition {
  let conditionStr: string | undefined

  if (typeof weather === 'string') {
    conditionStr = weather.trim().toUpperCase()
  } else if (weather && typeof weather === 'object') {
    const obj = weather as { condition?: unknown }
    if (typeof obj.condition === 'string') {
      conditionStr = obj.condition.trim().toUpperCase()
    }
  }

  if (!conditionStr) {
    // Se weather for nulo/indefinido/vazio, o padrão de sessão não informada é 'SECO'
    if (weather === undefined || weather === null || weather === '') {
      return 'SECO'
    }
    throw new Error(
      `[weekendStateService] Formato de clima inválido ou desconhecido: ${JSON.stringify(weather)}`,
    )
  }

  const validConditions: PracticeWeatherCondition[] = [
    'SECO',
    'CHUVA_LEVE',
    'CHUVA_FORTE',
    'NUBLADO',
  ]

  if (validConditions.includes(conditionStr as PracticeWeatherCondition)) {
    return conditionStr as PracticeWeatherCondition
  }

  throw new Error(
    `[weekendStateService] Condição meteorológica não reconhecida: "${conditionStr}". Condições válidas: ${validConditions.join(', ')}`,
  )
}

export const DEFAULT_CAR_SETUP: CarMechanicalSetup = {
  aeroWingAngle: 5,
  rideHeight: 5,
  antiRollStiffness: 5,
  camberAngle: 5,
  gearRatioBias: 5,
  brakeBias: 56,
}

/**
 * TL-RAIN-FIX-01C1: Adaptador canônico do modelo físico meteorológico para os Treinos Livres (TL1/TL2/TL3).
 * Reutiliza a física contínua do Race Engine (evolução de lâmina d'água, drenagem, evaporação e trilho seco)
 * mapeada para os 60 minutos de duração da sessão de treino livre.
 *
 * Garante paridade física total:
 * - trackWaterDepthMm: lâmina d'água contínua em mm acumulada/drenada conforme intensidade e drenagem.
 * - dryLineFormationPct: formação percentual gradual de trilho seco (0-100%).
 * - Evolução determinística baseada na seed da sessão e no tempo decorrido (minuto 0 a 60).
 */
export function getPracticeTrackPhysicalWeather(
  seed: string,
  minute: number,
  weatherCondition: PracticeWeatherCondition | unknown = 'SECO',
  durationMinutes = 60,
  eventWeather?: unknown,
): TrackWeatherState {
  const normCondition = extractPracticeWeatherCondition(weatherCondition)
  const weatherFn = computeTrackWeatherForLap(seed, durationMinutes, normCondition)
  const step = Math.max(1, Math.min(durationMinutes, Math.round(minute || 1)))
  const baseState = weatherFn(step)
  const state: TrackWeatherState = { ...baseState }

  // Se o evento possuir temperaturas reais informadas no payload do clima, calibra suavemente
  if (eventWeather && typeof eventWeather === 'object') {
    const ew = eventWeather as { airTempC?: unknown; trackTempC?: unknown }
    if (typeof ew.airTempC === 'number' && Number.isFinite(ew.airTempC)) {
      const deltaAir = baseState.airTempC - 24
      state.airTempC = Math.round((ew.airTempC + deltaAir) * 10) / 10
    }
    if (typeof ew.trackTempC === 'number' && Number.isFinite(ew.trackTempC)) {
      const defaultTrackBase = baseState.trackWaterDepthMm > 0 ? 28 : 35
      const deltaTrack = baseState.trackTempC - defaultTrackBase
      state.trackTempC = Math.round((ew.trackTempC + deltaTrack) * 10) / 10
    }
  }

  return state
}

/**
 * Modelo canônico e compartilhado de interação clima × composto para os Treinos Livres.
 * Reutilizado tanto na simulação de stint humano (runPracticeStint)
 * quanto na geração e atualização de referências dos adversários (ensurePracticeSession).
 */
export function computePracticeWeatherTyrePenalty(
  weatherCondition: PracticeWeatherCondition | unknown = 'SECO',
  compound: TyreCompoundExtended,
  trackPhysicalState?: TrackWeatherState,
): { weatherPenaltyS: number; weatherWearFactor: number } {
  // Se dispuser do estado físico da pista (trackWaterLevel / trackWaterDepthMm),
  // a penalidade e desgaste vêm EXCLUSIVAMENTE de compoundVsTrackFitness (canônico)
  if (
    trackPhysicalState &&
    (typeof trackPhysicalState.trackWaterLevel === 'number' ||
      typeof trackPhysicalState.trackWaterDepthMm === 'number')
  ) {
    const fitness = compoundVsTrackFitness(compound, trackPhysicalState)
    return {
      weatherPenaltyS: fitness.paceDeltaS,
      weatherWearFactor: fitness.wearMultiplier,
    }
  }

  // Se weatherCondition for ele próprio um objeto de estado físico
  if (
    weatherCondition &&
    typeof weatherCondition === 'object' &&
    ('trackWaterLevel' in weatherCondition || 'trackWaterDepthMm' in weatherCondition)
  ) {
    const fitness = compoundVsTrackFitness(compound, weatherCondition as TrackWeatherState)
    return {
      weatherPenaltyS: fitness.paceDeltaS,
      weatherWearFactor: fitness.wearMultiplier,
    }
  }

  const normalizedWeather = extractPracticeWeatherCondition(weatherCondition)
  const isWetTrack = normalizedWeather === 'CHUVA_FORTE' || normalizedWeather === 'CHUVA_LEVE'
  const isSlick = compound === 'SOFT' || compound === 'MEDIUM' || compound === 'HARD'
  const isWetTyre = compound === 'INTERMEDIATE' || compound === 'WET'

  let weatherPenaltyS = 0
  let weatherWearFactor = 1.0

  if (!isWetTrack && isWetTyre) {
    // Pneu de chuva em pista seca: perda severa de ritmo e superaquecimento/desgaste acelerado
    weatherPenaltyS = compound === 'WET' ? 4.5 : 2.8
    weatherWearFactor = 2.4
  } else if (isWetTrack && isSlick) {
    // Slick em pista molhada: perda crítica de aderência
    weatherPenaltyS = normalizedWeather === 'CHUVA_FORTE' ? 8.5 : 4.0
    weatherWearFactor = 1.8
  } else if (normalizedWeather === 'CHUVA_FORTE' && compound === 'INTERMEDIATE') {
    // Intermediário em chuva forte (excesso de lâmina d'água vs WET)
    weatherPenaltyS = 1.5
    weatherWearFactor = 1.3
  } else if (normalizedWeather === 'CHUVA_LEVE' && compound === 'WET') {
    // Pneu WET em chuva leve (pesado, superaquecimento relativo vs Intermediário)
    weatherPenaltyS = 1.2
    weatherWearFactor = 1.4
  }

  return { weatherPenaltyS, weatherWearFactor }
}

/**
 * Seleciona o composto de pneu da IA para a sessão de treino livre de forma determinística
 * e sensível ao clima, aderência e variabilidade de perfil de equipe, permitindo
 * escolhas estratégicas distintas e até táticas de risco (ex: arriscar slick na chuva leve).
 */
export function selectAIPracticeCompound(
  weatherCondition: PracticeWeatherCondition | unknown,
  rng: () => number,
  availableCompounds?: TyreCompoundExtended[],
  trackPhysicalState?: TrackWeatherState,
): TyreCompoundExtended {
  // Normalização canônica do clima para compatibilidade
  const normalizedWeather = extractPracticeWeatherCondition(weatherCondition)
  const roll = rng()

  // Se o estado físico canônico da pista for fornecido (TL-RAIN-FIX-01C2C),
  // a escolha é governada dinamicamente pelo compoundVsTrackFitness canônico.
  if (trackPhysicalState && typeof trackPhysicalState.trackWaterDepthMm === 'number') {
    const wetFitness = compoundVsTrackFitness('WET', trackPhysicalState)
    const interFitness = compoundVsTrackFitness('INTERMEDIATE', trackPhysicalState)
    const slickFitness = compoundVsTrackFitness('SOFT', trackPhysicalState)

    // Avaliação da perda de aderência estimada (paceDeltaS)
    const dWet = wetFitness.paceDeltaS
    const dInter = interFitness.paceDeltaS
    const dSlick = slickFitness.paceDeltaS

    // Identifica os menores deltas de ritmo
    const minDelta = Math.min(dWet, dInter, dSlick)

    // Subconjunto de slicks ordenados por preferência de ritmo em treino livre
    const slickCandidates: TyreCompoundExtended[] =
      roll < 0.65
        ? ['SOFT', 'MEDIUM', 'HARD']
        : roll < 0.9
          ? ['MEDIUM', 'SOFT', 'HARD']
          : ['HARD', 'MEDIUM', 'SOFT']

    let preferred: TyreCompoundExtended

    if (dWet === minDelta && dInter > minDelta + 1.0) {
      // Chuva extrema / pista severamente alagada (ex: >= 2.80 mm / 0% linha seca)
      // WET é o composto ideal. IA mantém pequena diversidade determinística (15% aposta em Inter)
      preferred = roll < 0.85 ? 'WET' : 'INTERMEDIATE'
    } else if (dInter === minDelta && dWet > minDelta + 0.8 && dSlick > minDelta + 1.0) {
      // Pista intermediária/molhada clara (ex: 1.95 mm / 12% linha seca)
      // INTERMEDIATE é o composto ideal. Pequena dispersão determinística
      if (roll < 0.8) {
        preferred = 'INTERMEDIATE'
      } else if (roll < 0.93) {
        preferred = 'WET'
      } else {
        preferred = slickCandidates[0]
      }
    } else if (dInter === minDelta && dSlick <= minDelta + 2.5) {
      // Pista em transição com trilho seco secando (ex: 0.85 mm / 48% linha seca)
      // Inter ainda competitivo (0.0s), mas Slick ganha tração com trilho (ex: +2.08s)
      if (roll < 0.7) {
        preferred = 'INTERMEDIATE'
      } else if (roll < 0.9) {
        preferred = slickCandidates[0]
      } else {
        preferred = 'WET'
      }
    } else if (dSlick === minDelta && dInter > minDelta + 1.5) {
      // Pista quase seca (ex: 0.20 mm / 85% linha seca) ou seca (0.00 mm / 100%)
      // Slicks são ideais (0.0s). Rara verificação com intermediários
      if (roll < 0.96) {
        preferred = slickCandidates[0]
      } else {
        preferred = 'INTERMEDIATE'
      }
    } else if (dSlick === minDelta) {
      // Pista seca
      preferred = slickCandidates[0]
    } else {
      // Empate ou transição equilibrada: seleciona o menor delta
      if (minDelta === dWet) preferred = 'WET'
      else if (minDelta === dInter) preferred = 'INTERMEDIATE'
      else preferred = slickCandidates[0]
    }

    // Respeito ao inventário físico disponível
    if (availableCompounds && availableCompounds.length > 0) {
      if (availableCompounds.includes(preferred)) {
        return preferred
      }

      // Se o preferido não está no estoque, ranqueia todos os compostos disponíveis pelo compoundVsTrackFitness
      const rankedAvailable = [...availableCompounds].sort((a, b) => {
        const fitA = compoundVsTrackFitness(a, trackPhysicalState).paceDeltaS
        const fitB = compoundVsTrackFitness(b, trackPhysicalState).paceDeltaS
        return fitA - fitB
      })

      return rankedAvailable[0]
    }

    return preferred
  }

  // Fallback baseado no rótulo meteorológico (se trackPhysicalState não for fornecido)
  let preferred: TyreCompoundExtended
  switch (normalizedWeather) {
    case 'CHUVA_FORTE': {
      // Pista severamente alagada: 85% WET, 15% INTERMEDIATE
      preferred = roll < 0.85 ? 'WET' : 'INTERMEDIATE'
      break
    }
    case 'CHUVA_LEVE': {
      // Pista úmida/intermediária
      if (roll < 0.72) {
        preferred = 'INTERMEDIATE'
      } else if (roll < 0.86) {
        preferred = 'WET'
      } else {
        preferred = roll < 0.93 ? 'SOFT' : 'MEDIUM'
      }
      break
    }
    case 'NUBLADO':
    case 'SECO': {
      // Pista seca: 98% slicks, 2% tático raro
      if (roll < 0.48) preferred = 'SOFT'
      else if (roll < 0.86) preferred = 'MEDIUM'
      else if (roll < 0.98) preferred = 'HARD'
      else preferred = 'INTERMEDIATE'
      break
    }
  }

  // Se uma lista de compostos disponíveis/em estoque físico for informada:
  if (availableCompounds && availableCompounds.length > 0) {
    if (availableCompounds.includes(preferred)) {
      return preferred
    }

    const hasWet = availableCompounds.includes('WET')
    const hasInter = availableCompounds.includes('INTERMEDIATE')
    const availableSlicks = availableCompounds.filter(
      (c) => c === 'SOFT' || c === 'MEDIUM' || c === 'HARD',
    )

    if (normalizedWeather === 'CHUVA_FORTE') {
      if (hasWet) return 'WET'
      if (hasInter) return 'INTERMEDIATE'
      return availableSlicks[0] || availableCompounds[0]
    }

    if (normalizedWeather === 'CHUVA_LEVE') {
      if (hasInter) return 'INTERMEDIATE'
      if (hasWet) return 'WET'
      return availableSlicks[0] || availableCompounds[0]
    }

    // Pista seca (SECO / NUBLADO):
    const slickPriorityOrder: TyreCompoundExtended[] = ['SOFT', 'MEDIUM', 'HARD']
    for (const s of slickPriorityOrder) {
      if (availableCompounds.includes(s)) return s
    }
    if (hasInter) return 'INTERMEDIATE'
    if (hasWet) return 'WET'
    return availableCompounds[0]
  }

  return preferred
}

/**
 * Calcula o acerto ideal ("sweet spot") de um circuito com base em suas características
 */
export interface SavedPracticeCarSetupEntry {
  sessionCode: 'TL1' | 'TL2' | 'TL3'
  setup: CarMechanicalSetup
  savedAt: string
}

/**
 * Retorna lista de setups salvos de treinos livres (TL1, TL2, TL3) para um carro específico (1 ou 2)
 * lendo freePracticeData do evento/carreira atuais.
 * NUNCA mistura carro 1 com carro 2, nem outro GP/evento.
 */
export function getSavedPracticeSetupsForCar(
  state: WeekendProgressState | null | undefined,
  eventKey: string | null | undefined,
  carIndex: 1 | 2,
): SavedPracticeCarSetupEntry[] {
  if (!state || !state.freePracticeData) return []
  // Se eventKey fornecida, confere se corresponde ao state (por eventId ou round)
  if (eventKey && state.eventId && state.eventId !== eventKey && String(state.round) !== eventKey) {
    return []
  }

  const carKey = carIndex === 1 ? 'car1' : 'car2'
  const sessions: Array<'TL1' | 'TL2' | 'TL3'> = ['TL1', 'TL2', 'TL3']
  const results: SavedPracticeCarSetupEntry[] = []

  for (const sessionCode of sessions) {
    const sessionData = state.freePracticeData[sessionCode]
    if (sessionData && sessionData.carSetups && sessionData.carSetups[carKey]) {
      const rawSetup = sessionData.carSetups[carKey]
      // Valida se possui parâmetros mínimos de CarMechanicalSetup
      if (
        typeof rawSetup.aeroWingAngle === 'number' &&
        typeof rawSetup.rideHeight === 'number' &&
        typeof rawSetup.antiRollStiffness === 'number' &&
        typeof rawSetup.gearRatioBias === 'number'
      ) {
        // Clonagem profunda com fallback seguro
        const clonedSetup: CarMechanicalSetup =
          typeof structuredClone === 'function'
            ? structuredClone(rawSetup)
            : JSON.parse(JSON.stringify(rawSetup))

        // FreePracticeSessionData possui completedAt ou derivamos do updatedAt do state
        const derivedSavedAt = sessionData.completedAt || state.updatedAt || ''
        results.push({
          sessionCode,
          setup: clonedSetup,
          savedAt: derivedSavedAt,
        })
      }
    }
  }

  return results
}

/**
 * Retorna o setup salvo mais recente de treinos livres para o carro (prioridade TL3 > TL2 > TL1),
 * ou null se nenhum estiver gravado.
 */
export function getLatestSavedPracticeSetup(
  state: WeekendProgressState | null | undefined,
  eventKey: string | null | undefined,
  carIndex: 1 | 2,
): SavedPracticeCarSetupEntry | null {
  const savedList = getSavedPracticeSetupsForCar(state, eventKey, carIndex)
  if (savedList.length === 0) return null

  // Ordem de preferência estrita: TL3 > TL2 > TL1
  const priority: Record<'TL1' | 'TL2' | 'TL3', number> = { TL3: 3, TL2: 2, TL1: 1 }
  const sorted = [...savedList].sort(
    (a, b) => (priority[b.sessionCode] || 0) - (priority[a.sessionCode] || 0),
  )
  return sorted[0] || null
}

export function getCircuitIdealSetup(circuit: Circuit): CarMechanicalSetup {
  const isStreet =
    circuit.tipo?.toLowerCase().includes('urban') || circuit.tipo?.toLowerCase().includes('rua')
  const isHighDownforce = isStreet || circuit.tempoVoltaRefS > 85

  let aero = 5
  if (isHighDownforce) aero = 8
  else if (circuit.tempoVoltaRefS < 75) aero = 3 // tipo Monza / Red Bull Ring

  let gear = 5
  if (circuit.tempoVoltaRefS < 75)
    gear = 8 // retas longas
  else if (isStreet) gear = 3

  let antiRoll = 5
  if (circuit.perdaPitStopS > 22) antiRoll = 7
  else antiRoll = 5

  let height = 5
  if (isStreet)
    height = 7 // asfalto ondulado, zebras
  else height = 4

  // SETUP-CAMBER-01A: Determinação da cambagem ótima sensível às demandas físicas do circuito
  const camberChar = getCircuitCamberCharacteristics(circuit)
  const idealCamber = Math.round(camberChar.optimalCamberLevel)

  return {
    aeroWingAngle: aero,
    rideHeight: height,
    antiRollStiffness: antiRoll,
    camberAngle: idealCamber,
    gearRatioBias: gear,
    brakeBias: circuit.perdaPitStopS > 21 ? 58 : 55,
  }
}

/**
 * Avalia a proximidade de um acerto com o sweet spot ideal do circuito
 */
/**
 * Gera uma sugestão concreta de acerto mecânico (CarMechanicalSetup) calculada pelo
 * piloto e engenheiro na direção do ideal do circuito, com precisão limitada
 * pela habilidade e experiência do piloto (não revela o sweet spot exato).
 */
export function generateDriverSetupProposal(
  current: CarMechanicalSetup,
  ideal: CarMechanicalSetup,
  driverSkill: number, // 0-100 (ex: racePace, tyreManagement ou média de atributos)
  driverExperience: number, // 0-100
  driverName?: string,
  /**
   * SIMULATOR-INTEGRATION-01: bônus de precisão vindo das horas de Simulador.
   * A fidelidade do simulador melhora a qualidade do feedback do piloto — e o ganho de
   * pace continua vindo de um único lugar (`preparationBonus`), sem dupla contagem.
   * Padrão 0: nenhum simulador usado, comportamento idêntico ao anterior.
   */
  simulatorAccuracyBonus = 0,
): DriverSetupProposal {
  // Precisão combinada: pilotos mais experientes/habilidosos aproximam mais do ideal
  // Ex: habilidade 85 + exp 80 -> accuracy ~ 0.75 a 0.85; piloto novato 65/50 -> accuracy ~ 0.40 a 0.55
  const normSkill = Math.max(40, Math.min(99, driverSkill))
  const normExp = Math.max(30, Math.min(99, driverExperience))
  const baseAccuracy = (normSkill * 0.6 + normExp * 0.4) / 100 // 0.36 a 0.99
  // O bônus do simulador é somado aqui e limitado ao mesmo intervalo do motor.
  const effectiveAccuracy = Math.max(0.36, Math.min(0.99, baseAccuracy + simulatorAccuracyBonus))

  // Passo de ajuste em direção ao ideal com ruído/imperfeição inversamente proporcional à acurácia
  const stepTowards = (
    currVal: number,
    idealVal: number,
    minVal: number,
    maxVal: number,
    damping = 0.6,
  ): number => {
    const delta = idealVal - currVal
    if (Math.abs(delta) === 0) return currVal
    // Quanto maior a acurácia, maior a fração corrigida e menor o erro
    const progress =
      Math.sign(delta) * Math.max(1, Math.round(Math.abs(delta) * effectiveAccuracy * damping))
    let proposed = currVal + progress
    // Piloto menos experiente pode errar por +/- 1 ocasionalmente quando longe do ideal
    if (effectiveAccuracy < 0.7 && Math.abs(delta) > 2) {
      const wobble = normSkill % 2 === 0 ? 1 : -1
      proposed += wobble
    }
    return Math.max(minVal, Math.min(maxVal, proposed))
  }

  const proposedAero = stepTowards(current.aeroWingAngle, ideal.aeroWingAngle, 1, 10, 0.7)
  const proposedRide = stepTowards(current.rideHeight, ideal.rideHeight, 1, 10, 0.65)
  const proposedAntiRoll = stepTowards(
    current.antiRollStiffness,
    ideal.antiRollStiffness,
    1,
    10,
    0.65,
  )
  const proposedGear = stepTowards(current.gearRatioBias, ideal.gearRatioBias, 1, 10, 0.7)

  // Balanço de freio (50 a 65)
  const brakeDelta = ideal.brakeBias - current.brakeBias
  const brakeStep =
    Math.abs(brakeDelta) <= 1
      ? 0
      : Math.sign(brakeDelta) *
        Math.max(1, Math.round(Math.abs(brakeDelta) * effectiveAccuracy * 0.6))
  const proposedBrake = Math.max(50, Math.min(65, current.brakeBias + brakeStep))

  const proposedSetup: CarMechanicalSetup = {
    aeroWingAngle: proposedAero,
    rideHeight: proposedRide,
    antiRollStiffness: proposedAntiRoll,
    camberAngle: current.camberAngle || 5,
    gearRatioBias: proposedGear,
    brakeBias: proposedBrake,
  }

  // Comentários do piloto sobre a proposta
  const closeness = evaluateSetupCloseness(proposedSetup, ideal)
  const pilotLabel = driverName ? driverName.split(' ')[0] : 'Piloto'

  let comment = `${pilotLabel}: "Com base nos dados de telemetria, sugiro ajustar a asa para ${proposedAero}, solo em ${proposedRide} e câmbio em ${proposedGear} para melhorar nosso equilíbrio."`
  if (closeness.scorePct >= 85) {
    comment = `${pilotLabel}: "Sinto o carro muito próximo da janela ideal. Se aplicarmos asa ${proposedAero} e câmbio ${proposedGear}, teremos excelente estabilidade nas curvas e boa velocidade final."`
  } else if (closeness.scorePct < 65) {
    comment = `${pilotLabel}: "Ainda estamos refinando o acerto. Minha sugestão preliminar é puxar a asa para ${proposedAero} e altura para ${proposedRide} para buscar mais confiança."`
  }

  return {
    setup: proposedSetup,
    driverComments: comment,
    confidencePct: Math.round(effectiveAccuracy * 100),
    proposedAt: new Date().toISOString(),
  }
}

export function evaluateSetupCloseness(
  current: CarMechanicalSetup,
  ideal: CarMechanicalSetup,
): { scorePct: number; comments: string[]; recommendedAdjustment?: string } {
  const aeroDiff = Math.abs(current.aeroWingAngle - ideal.aeroWingAngle)
  const heightDiff = Math.abs(current.rideHeight - ideal.rideHeight)
  const antiRollDiff = Math.abs(current.antiRollStiffness - ideal.antiRollStiffness)
  const gearDiff = Math.abs(current.gearRatioBias - ideal.gearRatioBias)
  const brakeDiff = Math.abs(current.brakeBias - ideal.brakeBias)

  const totalDiff =
    aeroDiff * 3 + heightDiff * 2 + antiRollDiff * 2 + gearDiff * 2.5 + brakeDiff * 1.5
  // totalDiff máximo aprox: 9*3 + 9*2 + 9*2 + 9*2.5 + 15*1.5 = 27 + 18 + 18 + 22.5 + 22.5 = 108
  const scorePct = Math.max(20, Math.min(100, Math.round(100 - (totalDiff / 85) * 80)))

  const comments: string[] = []
  let recommendedAdjustment: string | undefined

  if (aeroDiff > 2) {
    if (current.aeroWingAngle < ideal.aeroWingAngle) {
      comments.push('Falta pressão aerodinâmica nas curvas rápidas (muito dianteiro/solto).')
      recommendedAdjustment = 'Aumentar ângulo de asa'
    } else {
      comments.push('Arrasto excessivo em retas, velocidade final comprometida.')
      recommendedAdjustment = 'Diminuir ângulo de asa'
    }
  }

  if (gearDiff > 2) {
    if (current.gearRatioBias < ideal.gearRatioBias) {
      comments.push('Marchas muito curtas: atingindo limitador antes do ponto de frenagem.')
      if (!recommendedAdjustment) recommendedAdjustment = 'Alongar relação de marchas'
    } else {
      comments.push('Falta retomada nas saídas de curva lenta.')
      if (!recommendedAdjustment) recommendedAdjustment = 'Encurtar relação de marchas'
    }
  }

  if (heightDiff > 2) {
    if (current.rideHeight < ideal.rideHeight) {
      comments.push('Carro quicando nas ondulações/zebras (muito baixo).')
      if (!recommendedAdjustment) recommendedAdjustment = 'Subir altura do solo'
    } else {
      comments.push('Centro de gravidade alto, resposta lenta na transição de peso.')
      if (!recommendedAdjustment) recommendedAdjustment = 'Baixar altura do solo'
    }
  }

  if (comments.length === 0) {
    comments.push('O equilíbrio do carro está excelente, acerto muito próximo do ideal!')
  }

  return { scorePct, comments, recommendedAdjustment }
}

/**
 * Retorna as regras versionadas de corte de classificação para cada tamanho de grid (22, 44 ou 66 carros).
 * Regras versionadas APEX/2026:
 * - 22 carros (11 equipes): Q1 avançam 16 (eliminados 6), Q2 avançam 10 (eliminados 6), Q3 10 carros.
 * - 44 carros (22 equipes): Q1 avançam 30 (eliminados 14), Q2 avançam 16 (eliminados 14), Q3 16 carros.
 *   (Alternativamente: Q1 avançam 32, eliminam 12; ou avançam 28, eliminam 16).
 *   Definição versionada simétrica:
 *   - 22 carros: Q1 avança 16 (elimina 6), Q2 avança 10 (elimina 6), Q3 disputa 10.
 *   - 44 carros: Q1 avança 30 (elimina 14), Q2 avança 16 (elimina 14), Q3 disputa 16.
 *   - 66 carros: Q1 avança 44 (elimina 22), Q2 avança 22 (elimina 22), Q3 disputa 22.
 */
export function getQualifyingCutoffs(totalDrivers: number): QualifyingCutoffRule {
  if (totalDrivers >= 55) {
    // Grid 66 carros (33 equipes)
    return {
      totalDrivers,
      q1CutoffAdvancing: 44,
      q1EliminatedCount: totalDrivers - 44, // 22
      q2CutoffAdvancing: 22,
      q2EliminatedCount: 22,
      q3DriversCount: 22,
    }
  }
  if (totalDrivers >= 33) {
    // Grid 44 carros (22 equipes)
    return {
      totalDrivers,
      q1CutoffAdvancing: 30,
      q1EliminatedCount: totalDrivers - 30, // 14
      q2CutoffAdvancing: 16,
      q2EliminatedCount: 14,
      q3DriversCount: 16,
    }
  }
  // Grid padrão 22 carros (11 equipes) ou menor
  const q1Cut = Math.min(16, Math.max(10, totalDrivers - 6))
  return {
    totalDrivers,
    q1CutoffAdvancing: q1Cut,
    q1EliminatedCount: totalDrivers - q1Cut,
    q2CutoffAdvancing: Math.min(10, q1Cut),
    q2EliminatedCount: q1Cut - Math.min(10, q1Cut),
    q3DriversCount: Math.min(10, q1Cut),
  }
}

/**
 * Retorna as regras versionadas de corte para a Classificação Sprint (Sprint Shootout: SQ1, SQ2, SQ3)
 * Regulamento APEX/2026:
 * - 66 carros (33 equipes): SQ1 (12 min) avança 44 (elimina 22); SQ2 (10 min) avança 22 (elimina 22); SQ3 (8 min) disputa Pole Sprint entre 22.
 * - 44 carros (22 equipes): SQ1 (12 min) avança 30 (elimina 14); SQ2 (10 min) avança 16 (elimina 14); SQ3 (8 min) disputa Pole Sprint entre 16.
 * - 22 carros (11 equipes): SQ1 (12 min) avança 16 (elimina 6); SQ2 (10 min) avança 10 (elimina 6); SQ3 (8 min) disputa Pole Sprint entre 10.
 */
export function getSprintQualifyingCutoffs(totalDrivers: number): SprintQualifyingCutoffRule {
  if (totalDrivers >= 55) {
    // Grid 66 carros (33 equipes)
    return {
      totalDrivers,
      sq1CutoffAdvancing: 44,
      sq1EliminatedCount: totalDrivers - 44, // 22
      sq2CutoffAdvancing: 22,
      sq2EliminatedCount: 22,
      sq3DriversCount: 22,
    }
  }
  if (totalDrivers >= 33) {
    // Grid 44 carros (22 equipes)
    return {
      totalDrivers,
      sq1CutoffAdvancing: 30,
      sq1EliminatedCount: totalDrivers - 30, // 14
      sq2CutoffAdvancing: 16,
      sq2EliminatedCount: 14,
      sq3DriversCount: 16,
    }
  }
  // Grid 22 carros (11 equipes)
  const sq1Cut = Math.min(16, Math.max(10, totalDrivers - 6))
  return {
    totalDrivers,
    sq1CutoffAdvancing: sq1Cut,
    sq1EliminatedCount: totalDrivers - sq1Cut,
    sq2CutoffAdvancing: Math.min(10, sq1Cut),
    sq2EliminatedCount: sq1Cut - Math.min(10, sq1Cut),
    sq3DriversCount: Math.min(10, sq1Cut),
  }
}

export const weekendStateService = {
  /**
   * Atualiza e persiste individualmente o acerto mecânico de um carro na sessão de treino livre.
   * Garante independência estrita entre Carro 1 e Carro 2 e recalcula o feedback/adaptação.
   */
  updatePracticeCarSetup(
    state: WeekendProgressState,
    sessionCode: 'TL1' | 'TL2' | 'TL3',
    carIndex: 1 | 2,
    setup: CarMechanicalSetup,
    circuit: Circuit,
  ): WeekendProgressState {
    const session = state.freePracticeData[sessionCode]
    if (!session) throw new Error(`Sessão ${sessionCode} não inicializada.`)

    const carKey = carIndex === 1 ? 'car1' : 'car2'
    const ideal = getCircuitIdealSetup(circuit)
    const fb = evaluateSetupCloseness(setup, ideal)

    session.carSetups[carKey] = { ...setup }

    const currentSweetSpot = session.feedback[carKey]?.setupSweetSpotProgress ?? 25
    session.feedback[carKey] = {
      ...session.feedback[carKey],
      balanceScore: fb.scorePct,
      driverConfidence: Math.min(
        100,
        Math.round(fb.scorePct * 0.9 + (currentSweetSpot / 100) * 10),
      ),
      comments: fb.comments,
      recommendedAdjustment: fb.recommendedAdjustment,
    }

    // Atualiza bônus cumulativo de preparação
    const car1FB = session.feedback.car1
    const car2FB = session.feedback.car2
    state.preparationBonus = {
      car1SetupOptimizedPct: car1FB.balanceScore,
      car2SetupOptimizedPct: car2FB.balanceScore,
      car1QualiPaceDeltaS: Math.round(((car1FB.balanceScore - 50) / 50) * -0.25 * 1000) / 1000,
      car2QualiPaceDeltaS: Math.round(((car2FB.balanceScore - 50) / 50) * -0.25 * 1000) / 1000,
      car1RacePaceDeltaS: Math.round(((car1FB.balanceScore - 50) / 50) * -0.2 * 1000) / 1000,
      car2RacePaceDeltaS: Math.round(((car2FB.balanceScore - 50) / 50) * -0.2 * 1000) / 1000,
    }

    return state
  },

  /**
   * Verifica se uma sessão específica está prevista no calendário congelado da carreira (calendar_frozen)
   */
  isSessionAvailableInCalendar(
    event: SeasonEventRecord,
    career: CareerRecord,
    sessionCode: WeekendStageCode,
  ): { available: boolean; reason?: string } {
    // 1. Validação estrita no calendário congelado da carreira se existir
    if (career.calendar_frozen?.rounds && Array.isArray(career.calendar_frozen.rounds)) {
      const roundConfig = career.calendar_frozen.rounds.find((r) => r.round === event.round)
      if (roundConfig) {
        if (
          roundConfig.sessions &&
          Array.isArray(roundConfig.sessions) &&
          roundConfig.sessions.length > 0
        ) {
          const hasSession = roundConfig.sessions.some((s) => s.code === sessionCode)
          if (!hasSession) {
            return {
              available: false,
              reason: `A sessão ${sessionCode} não está prevista na etapa ${event.round} (${roundConfig.track_name}) pelo calendário congelado da carreira.`,
            }
          }
          return { available: true }
        }
      }
    }

    // 2. Validação nas sessões planejadas do evento
    if (
      event.sessions_planned &&
      Array.isArray(event.sessions_planned) &&
      event.sessions_planned.length > 0
    ) {
      const hasPlanned = event.sessions_planned.some((s) => s.code === sessionCode)
      if (!hasPlanned) {
        return {
          available: false,
          reason: `A sessão ${sessionCode} não está listada nas sessões planejadas para este GP.`,
        }
      }
      return { available: true }
    }

    // 3. Validação padrão pela sequência do formato do evento
    const seq = this.getWeekendStagesSequence(event)
    if (!seq.includes(sessionCode)) {
      return {
        available: false,
        reason: `A sessão ${sessionCode} não é válida para o formato ${event.weekend_format || 'CONVENTIONAL'}.`,
      }
    }

    return { available: true }
  },

  /**
   * Inicializa ou carrega a sessão de Classificação (Q1, e futuramente Q2/Q3).
   * - Gera grid completo com 22, 44 ou 66 competidores.
   * - Adversários registram voltas efetivamente simuladas baseadas em piloto, carro, motor,
   *   clima da sessão, pneus e semente determinística (NÃO usa tempos sintéticos de treino livre!).
   * - Carros do jogador iniciam sem tempo cronometrado até realizarem suas tentativas.
   */
  /**
   * INJURY-LINEUP-04 (14/11/2026) — paridade de lesão na QUALIFICAÇÃO.
   *
   * O dono reportou o piloto lesionado na classificação da etapa seguinte.
   * MEDIDO no banco (R14 de 2027): TL2 e TL3 já estavam corretos (sem a
   * lesionada, com o reserva), mas Q1 e Q2 ainda a listavam. Ou seja: a
   * substituição por lesão valia no treino e na corrida, e NÃO na classificação
   * — `ensureQualifyingSession` monta o grid por `buildCompetitorsList` cru.
   *
   * Este helper troca o cockpit lesionado pelo substituto resolvido pelo time
   * (reserva -> Academia -> nada), preservando equipe/carro/motor, e recebe a
   * penalidade de ritmo do substituto.
   */
  /** Ano vigente da carreira (fonte única para a janela de lesão). */
  currentSeasonYear(career: CareerRecord): number {
    return Number((career as unknown as { current_year?: number }).current_year) || 2026
  },

  /**
   * O piloto está fora desta etapa por lesão?
   * Regra única usada pela escalação, pelo reparo de sessão e pela dedupe do
   * grid — evita que cada caminho invente a sua própria comparação.
   */
  isDriverOutForRound(
    state: WeekendProgressState,
    driverId: string | undefined,
    seasonYear: number,
    round: number,
  ): boolean {
    if (!driverId) return false
    const ledger = ((state as any).contracts_ledger || {}) as Record<string, any>
    const active = (ledger.injuryLedger?.active || {}) as Record<string, any>
    const inj = active[driverId]
    if (!inj) return false
    const retSeason = Number(inj.returnsAtSeason) || 0
    const retRound = Number(inj.returnsAtRound) || 0
    return !(seasonYear > retSeason || (seasonYear === retSeason && round >= retRound))
  },

  /**
   * WEEKEND-LINEUP-01 (15/11/2026): a escalação passou a ter UMA fonte —
   * `weekendLineupService`. Este método virou casca fina: monta o lineup do
   * fim de semana e aplica à lista de competidores. Não decide mais nada.
   */
  lineupForRound(
    career: CareerRecord,
    state: WeekendProgressState,
    event: SeasonEventRecord,
  ): RoundLineup {
    return weekendLineupService.buildRoundLineup({
      career,
      careerState: { contracts_ledger: (state as any).contracts_ledger as Record<string, unknown> },
      seasonYear: this.currentSeasonYear(career),
      round: Number(event.round) || 0,
      reserveByTeam: (state as any).reserveByTeam as Record<string, string> | undefined,
    })
  },

  applyInjuryToQualifyingCompetitors(
    competitors: CompetitorEntry[],
    state: WeekendProgressState,
    career: CareerRecord,
    event: SeasonEventRecord,
  ): CompetitorEntry[] {
    const ledger = (state as any).contracts_ledger
    if (!ledger) return competitors
    // Delega à fonte única: quem decide quem corre é o weekendLineupService.
    const lineup = this.lineupForRound(career, state, event)
    return weekendLineupService.applyToCompetitors(competitors, lineup)
  },

  /** @deprecated substituído por weekendLineupService.buildRoundLineup. */
  applyInjuryToQualifyingCompetitorsLegacy(
    competitors: CompetitorEntry[],
    state: WeekendProgressState,
    career: CareerRecord,
    event: SeasonEventRecord,
  ): CompetitorEntry[] {
    const ledger = (state as any).contracts_ledger
    if (!ledger) return competitors
    const ano = Number((career as unknown as { current_year?: number }).current_year) || 2026
    const rodada = Number(event.round) || 0
    return competitors.map((comp) => {
      const rep = this.resolveInjuryReplacement(
        state,
        comp.teamId,
        comp.driverId,
        ano,
        rodada,
        Boolean(comp.isPlayerTeam),
      )
      if (!rep.substituteDriverId) return comp
      const canon = findCanonicalDriver(rep.substituteDriverId)
      const rawSub = __canonicalRaw.find(
        (r) => r.id === rep.substituteDriverId || (canon && r.id === canon.id),
      )
      const nome = canon?.nome || rep.substituteDriverId
      return {
        ...comp,
        driverId: rep.substituteDriverId,
        driverName: nome,
        driverShort: canon?.sigla || nome.slice(0, 3).toUpperCase(),
        racePace: rawSub ? rawSub.attrs[1] : canon?.ritmo || comp.racePace,
        qualifyingPace: rawSub ? rawSub.attrs[0] : canon?.ritmo || comp.qualifyingPace,
        consistency: rawSub ? rawSub.attrs[2] : comp.consistency,
        isSubstitute: true,
        replacedDriverId: comp.driverId,
        substitutePenaltyS: rep.penaltyS,
      } as CompetitorEntry
    })
  },

  ensureQualifyingSession(
    event: SeasonEventRecord,
    career: CareerRecord,
    stageCode: AnyQualifyingStageCode,
    existingState?: WeekendProgressState,
  ): { state: WeekendProgressState; session: QualifyingStageData } {
    const state = existingState || this.getWeekendState(event, career)
    if (!state.qualifyingData) {
      state.qualifyingData = {}
    }

    let session = state.qualifyingData[stageCode]

    // INJURY-LINEUP-04: REPARO de classificação JÁ GRAVADA. A etapa do dono
    // estava em Q2 com a piloto lesionada listada; o rebuild só ocorre quando a
    // sessão não existe, então sem isto a correção não alcançaria etapa em
    // andamento. Não reescreve tempo já registrado: só tira o lesionado e põe o
    // substituto na lista.
    if (session && Array.isArray(session.leaderboard) && (state as any).contracts_ledger) {
      const reparado = this.applyInjuryToQualifyingCompetitors(
        session.leaderboard as unknown as CompetitorEntry[],
        state,
        career,
        event,
      )
      const mudou = reparado.some(
        (c, i) =>
          c.driverId !== (session!.leaderboard[i] as unknown as { driverId: string }).driverId,
      )
      if (mudou) {
        session = {
          ...session,
          leaderboard: reparado as unknown as typeof session.leaderboard,
        }
        state.qualifyingData[stageCode] = session
        console.info('[INJURY-LINEUP-04] classificação ' + stageCode + ' corrigida por lesão')
      }
    }

    if (!session) {
      const circuit = circuits.find((c) => c.id === event.circuit_id) || circuits[0]
      // INJURY-LINEUP-04: aplica a lesão antes de montar a classificação. Sem
      // isto o piloto lesionado aparecia no Q1/Q2 enquanto o TL já estava certo.
      const competitors = this.applyInjuryToQualifyingCompetitors(
        buildCompetitorsList(career),
        state,
        career,
        event,
      )
      const totalDrivers = competitors.length
      const isSprint = stageCode === 'SQ1' || stageCode === 'SQ2' || stageCode === 'SQ3'
      const cutoffs = isSprint
        ? getSprintQualifyingCutoffs(totalDrivers)
        : getQualifyingCutoffs(totalDrivers)

      // Determinar participantes elegíveis para a fase atual
      let eligibleCompetitors = competitors
      let cutoffAdvancingCount = isSprint
        ? (cutoffs as SprintQualifyingCutoffRule).sq1CutoffAdvancing
        : (cutoffs as QualifyingCutoffRule).q1CutoffAdvancing
      let stageDuration = 18
      let stageName = 'Classificação — Q1'

      if (stageCode === 'SQ1') {
        stageDuration = 12
        stageName = 'Qualificação Sprint — SQ1'
        cutoffAdvancingCount = (cutoffs as SprintQualifyingCutoffRule).sq1CutoffAdvancing
      } else if (stageCode === 'SQ2') {
        stageDuration = 10
        stageName = 'Qualificação Sprint — SQ2'
        cutoffAdvancingCount = (cutoffs as SprintQualifyingCutoffRule).sq2CutoffAdvancing
        // Participam apenas os classificados de SQ1
        const sq1Advancing = state.qualifyingData.SQ1?.advancingDriverIds || []
        if (sq1Advancing.length > 0) {
          eligibleCompetitors = competitors.filter((c) => sq1Advancing.includes(c.driverId))
        } else {
          eligibleCompetitors = competitors.slice(
            0,
            (cutoffs as SprintQualifyingCutoffRule).sq1CutoffAdvancing,
          )
        }
      } else if (stageCode === 'SQ3') {
        stageDuration = 8
        stageName = 'Qualificação Sprint — SQ3'
        cutoffAdvancingCount = (cutoffs as SprintQualifyingCutoffRule).sq3DriversCount
        // Participam apenas os classificados de SQ2
        const sq2Advancing = state.qualifyingData.SQ2?.advancingDriverIds || []
        if (sq2Advancing.length > 0) {
          eligibleCompetitors = competitors.filter((c) => sq2Advancing.includes(c.driverId))
        } else {
          eligibleCompetitors = competitors.slice(
            0,
            (cutoffs as SprintQualifyingCutoffRule).sq2CutoffAdvancing,
          )
        }
      } else if (stageCode === 'Q2') {
        stageDuration = 15
        stageName = 'Classificação — Q2'
        cutoffAdvancingCount = (cutoffs as QualifyingCutoffRule).q2CutoffAdvancing
        // Participam apenas os classificados de Q1
        const q1Advancing = state.qualifyingData.Q1?.advancingDriverIds || []
        if (q1Advancing.length > 0) {
          eligibleCompetitors = competitors.filter((c) => q1Advancing.includes(c.driverId))
        } else {
          eligibleCompetitors = competitors.slice(
            0,
            (cutoffs as QualifyingCutoffRule).q1CutoffAdvancing,
          )
        }
      } else if (stageCode === 'Q3') {
        stageDuration = 13 // 13 minutos conforme regulamento versionado
        stageName = 'Classificação — Q3'
        cutoffAdvancingCount = (cutoffs as QualifyingCutoffRule).q3DriversCount
        // Participam apenas os classificados de Q2
        const q2Advancing = state.qualifyingData.Q2?.advancingDriverIds || []
        if (q2Advancing.length > 0) {
          eligibleCompetitors = competitors.filter((c) => q2Advancing.includes(c.driverId))
        } else {
          eligibleCompetitors = competitors.slice(
            0,
            (cutoffs as QualifyingCutoffRule).q2CutoffAdvancing,
          )
        }
      }

      // Identifica setups da fase anterior ou treinos livres
      const previousQuali =
        stageCode === 'SQ3'
          ? state.qualifyingData.SQ2
          : stageCode === 'SQ2'
            ? state.qualifyingData.SQ1
            : stageCode === 'Q3'
              ? state.qualifyingData.Q2
              : stageCode === 'Q2'
                ? state.qualifyingData.Q1
                : undefined

      const lastPractice =
        state.freePracticeData.TL3 || state.freePracticeData.TL2 || state.freePracticeData.TL1
      const initialCar1Setup = previousQuali?.carSetups.car1 ||
        lastPractice?.carSetups.car1 || { ...DEFAULT_CAR_SETUP }
      const initialCar2Setup = previousQuali?.carSetups.car2 ||
        lastPractice?.carSetups.car2 || { ...DEFAULT_CAR_SETUP }

      // Meteorologia da sessão de classificação
      const sessionWeather = extractPracticeWeatherCondition(event.weather)
      const seed = `${career.master_seed || 'APEX'}_${stageCode}_${event.round}`
      const rng = createRNG(seed)
      const baseLap = circuit.tempoVoltaRefS || 80.0

      // SETUP-CAMBER-01E1: Estado físico de pista para cálculo da cambagem e física contínua
      const weatherSeed = `${career.master_seed || 'APEX'}_QUALI_WEATHER_${event.round || event.id}_${stageCode}`
      const sessionTrackPhysicalState = getPracticeTrackPhysicalWeather(
        weatherSeed,
        0,
        sessionWeather,
        stageDuration,
        event.weather,
      )

      // TRACK-01 (27/12/2026) — O BÔNUS FIXO POR FASE MORREU AQUI.
      //
      // O que existia:
      //   stageGripBonus = Q1 ? 0.08 : Q2 ? 0.22 : 0.38   (segundos)
      // e era SUBTRAÍDO do tempo de TODOS os 22 carros. Consequência medida: o
      // desconto era idêntico para todo mundo, então a classificação ficava
      // NEUTRA — não havia estratégia nenhuma entre sair cedo e sair tarde.
      //
      // Agora o bônus é zero na largada e a evolução entra POR ÚLTIMO, carro a
      // carro, conforme as passagens registradas abaixo. Quem sai cedo com pista
      // crua não ganha; quem sai depois ganha o que a pista realmente evoluiu.
      const stageGripBonus = 0

      // Mapa para registrar as tentativas físicas das IAs na origem canônica
      const generatedAiAttempts: Record<string, QualifyingAttemptLap[]> = {}

      // TRACK-01: superfície da pista para ESTA fase.
      // `surfaceParaAuditar` é o acumulador que recebe, abaixo, a passagem de
      // cada um dos 22 carros, na ordem de saída. `surfaceAcumuladaRef` devolve
      // o resultado para o fim do método gravar no estado.
      const surfaceParaAuditar = this.getTrackSurface(
        event,
        career,
        state,
        stageCode,
        sessionTrackPhysicalState.trackTempC,
      )
      const surfaceAcumuladaRef = { value: surfaceParaAuditar }
      const circuitoExtensaoKm = circuito.extensaoKm || 5.0

      // Simulação real das voltas de classificação dos adversários elegíveis
      const initialLeaderboard: QualifyingDriverEntry[] = eligibleCompetitors.map((comp) => {
        if (comp.isPlayerTeam) {
          // Pilotos gerenciados começam no box, sem tempo aferido até a tentativa na pista
          return {
            position: 0,
            driverId: comp.driverId,
            driverName: comp.driverName,
            driverShort: comp.driverShort,
            teamId: comp.teamId,
            teamName: comp.teamName,
            teamCode: comp.teamCode,
            teamColor: comp.teamColor,
            isPlayerTeam: true,
            bestTimeS: null,
            gapToLeaderS: null,
            attemptsCount: 0,
            status: 'NO_BOX',
            isEliminated: false,
          }
        }

        // Simulação efetiva da IA
        const overallQuali =
          comp.carPerformance * 0.45 + comp.enginePower * 0.3 + comp.qualifyingPace * 0.25
        const paceDelta = (85 - overallQuali) * 0.045
        const varianceScale = (105 - comp.consistency) * 0.005
        const variance = (rng() - 0.5) * varianceScale

        // Escolha de pneu pela IA sensível ao clima
        const aiDriverInventory = state.tyreInventory?.[comp.driverId]
        const availableCompounds: TyreCompoundExtended[] | undefined = aiDriverInventory
          ? Array.from(
              new Set(aiDriverInventory.filter((s) => s.isAvailable).map((s) => s.compound)),
            )
          : undefined
        const aiCompound = selectAIPracticeCompound(
          sessionWeather,
          rng,
          availableCompounds,
          sessionTrackPhysicalState,
        )
        const weatherPenaltyS = compoundVsTrackFitness(
          aiCompound,
          sessionTrackPhysicalState,
        ).paceDeltaS

        // Composto SOFT é mais veloz em volta rápida
        const compoundDelta =
          aiCompound === 'SOFT'
            ? -0.38
            : aiCompound === 'MEDIUM'
              ? 0.0
              : aiCompound === 'HARD'
                ? 0.45
                : 0.0

        // AERO-QUALI-PERFORMANCE-01: Penalidade de assoalho e difusor instalados para IA
        const aeroPenaltyS = calculateAeroComponentLapPenalty(
          comp.installedFloorWearPct ?? 0,
          comp.installedDiffuserWearPct ?? 0,
          getCircuitAeroSensitivity(circuit),
          getTeamAeroFactor(comp.aeroDownforce || 80),
        )

        // SETUP-CAMBER-01E1: Efeito físico canônico da cambagem para a IA na classificação (paridade esportiva)
        const idealSetup = getCircuitIdealSetup(circuit)
        const aiCamberOffset = (rng() - 0.5) * 1.5
        const aiCamberLevel = Math.max(
          1,
          Math.min(10, Math.round(idealSetup.camberAngle + aiCamberOffset)),
        )
        const camberPhysical = calculateCamberPhysicalEffects({
          camberAngle: aiCamberLevel,
          circuit,
          compound: aiCompound,
          trackState: sessionTrackPhysicalState,
        })
        const camberPenaltyS = camberPhysical.netLapTimeDeltaS

        const time =
          Math.round(
            (baseLap +
              paceDelta +
              compoundDelta +
              weatherPenaltyS +
              camberPenaltyS +
              variance +
              aeroPenaltyS -
              stageGripBonus) *
              1000,
          ) / 1000

        const attemptsNum = rng() > 0.4 ? 2 : 1
        const driverCarIdx = comp.carIndex || 1

        // QUALLI-AI-PHYSICAL-LAPS-01A: Registrar cada tentativa física efetivamente simulada no modelo canônico
        const laps: QualifyingAttemptLap[] = []
        for (let att = 1; att <= attemptsNum; att++) {
          const attLapTime =
            att === 1 ? time : Math.round((time + (rng() - 0.48) * 0.25) * 1000) / 1000
          const s1 = Math.round((attLapTime * 0.32 + (rng() - 0.5) * 0.08) * 1000) / 1000
          const s2 = Math.round((attLapTime * 0.38 + (rng() - 0.5) * 0.08) * 1000) / 1000
          const s3 = Math.round((attLapTime - s1 - s2) * 1000) / 1000

          laps.push({
            attemptNumber: att,
            driverId: comp.driverId,
            carIndex: driverCarIdx,
            compound: aiCompound,
            tyreSetId: `AI_TYRE_${comp.driverId}_${stageCode}_${att}`,
            lapTimeS: attLapTime,
            sector1S: s1,
            sector2S: s2,
            sector3S: s3,
            tyreWearPct: Math.round((aiCompound === 'SOFT' ? 9.5 : 6.0) * att * 10) / 10,
            isValid: true,
            timestamp: new Date().toISOString(),
          })
        }
        generatedAiAttempts[comp.driverId] = laps

        // TRACK-01: a passagem deste carro é registrada AGORA, na ordem do map,
        // e o delta de aderência da pista (relativo à referência da sessão) é
        // somado ao tempo dele. Assim o 10º carro a sair herda o emborrachamento
        // que os 9 anteriores deixaram, e a classificação deixa de ser neutra.
        let superficieDoCarro = surfaceAcumuladaRef.value
        {
          const compostoIA = (laps[0]?.compound || 'MEDIUM') as string
          const desgasteIA = laps[laps.length - 1]?.tyreWearPct ?? 0
          const voltasIA = Math.max(3, laps.length + 1)
          for (let v = 0; v < voltasIA; v++) {
            superficieDoCarro = this.registerCarPass(
              superficieDoCarro,
              {
                compound: compostoIA,
                distanceKm: circuitoExtensaoKm,
                offLineFraction: 0.1,
                trackTempC: sessionTrackPhysicalState.trackTempC,
                trackWaterLevel: sessionTrackPhysicalState.trackWaterLevel ?? 0,
                rainIntensityPct: sessionTrackPhysicalState.rainIntensityPct ?? 0,
                slip: 0.07,
                tyreWearPct: desgasteIA,
              },
              circuito.tipo,
            )
          }
          surfaceAcumuladaRef.value = superficieDoCarro
        }
        // Delta de tempo da pista para ESTE carro (positivo = pista pior).
        const deltaPistaIA = gripPaceDeltaS(superficieDoCarro, sessionTrackPhysicalState.trackTempC)
        const lapsComPista = laps.map((l) => ({
          ...l,
          lapTimeS: Math.round((l.lapTimeS + deltaPistaIA) * 1000) / 1000,
        }))
        generatedAiAttempts[comp.driverId] = lapsComPista

        // Melhor tempo entre as tentativas geradas
        const bestRecordedTime = Math.min(...lapsComPista.map((l) => l.lapTimeS))

        return {
          position: 0,
          driverId: comp.driverId,
          driverName: comp.driverName,
          driverShort: comp.driverShort,
          teamId: comp.teamId,
          teamName: comp.teamName,
          teamCode: comp.teamCode,
          teamColor: comp.teamColor,
          isPlayerTeam: false,
          bestTimeS: bestRecordedTime,
          gapToLeaderS: null,
          attemptsCount: attemptsNum,
          bestCompound: aiCompound,
          status: 'NO_BOX',
          isEliminated: false,
        }
      })

      // Ordena leaderboard da fase
      this.reorderQualifyingLeaderboard(initialLeaderboard, cutoffAdvancingCount)

      session = {
        stageCode,
        stageName,
        durationMinutes: stageDuration,
        timeElapsedMinutes: 0,
        completed: false,
        carSetups: {
          car1: initialCar1Setup,
          car2: initialCar2Setup,
        },
        attemptsHistory: {
          car1: [],
          car2: [],
          aiAttempts: generatedAiAttempts,
          driverAttempts: generatedAiAttempts,
          ...generatedAiAttempts,
        },
        leaderboard: initialLeaderboard,
        eliminatedDriverIds: [],
        advancingDriverIds: [],
        cutoffAdvancingCount,
        totalParticipants: eligibleCompetitors.length,
        isSprintQualifying: isSprint,
      }

      state.qualifyingData[stageCode] = session

      // TRACK-01 (27/12/2026) — GRAVA A SUPERFÍCIE DA PISTA.
      //
      // `surfaceAcumuladaRef.value` é a pista DEPOIS de os 22 carros passarem
      // nesta fase. Persistir aqui é o que faz a evolução atravessar
      // TL1 → TL2 → TL3 → Q1 → Q2 → Q3 → corrida: a próxima sessão começa com
      // este estado, e não com a condição inicial do circuito.
      state.trackSurface = this.snapshotTrackSurface(
        surfaceAcumuladaRef.value,
        stageCode,
        sessionTrackPhysicalState.trackTempC,
        session.durationMinutes,
      )
    }

    return { state, session }
  },

  /**
   * Reordena a tabela de tempos de classificação e aplica marcação de corte
   */
  reorderQualifyingLeaderboard(
    leaderboard: QualifyingDriverEntry[],
    cutoffAdvancing: number,
  ): void {
    // Ordena: pilotos com tempo aferido primeiro (tempo crescente); pilotos sem tempo por último
    leaderboard.sort((a, b) => {
      if (a.bestTimeS !== null && b.bestTimeS !== null) {
        return a.bestTimeS - b.bestTimeS
      }
      if (a.bestTimeS !== null) return -1
      if (b.bestTimeS !== null) return 1
      return 0
    })

    const leaderTime = leaderboard[0]?.bestTimeS ?? null

    leaderboard.forEach((entry, idx) => {
      entry.position = idx + 1
      entry.gapToLeaderS =
        entry.bestTimeS !== null && leaderTime !== null
          ? Math.round((entry.bestTimeS - leaderTime) * 1000) / 1000
          : null
      entry.isEliminated = entry.position > cutoffAdvancing
      entry.cutPosition = cutoffAdvancing
    })
  },

  /**
   * Executa uma tentativa cronometrada (Qualifying Run / Flying Lap) para um carro do jogador
   */
  runQualifyingAttempt(
    state: WeekendProgressState,
    stageCode: AnyQualifyingStageCode,
    carIndex: 1 | 2,
    driverId: string,
    params: {
      tyreSetId: string
      setup: CarMechanicalSetup
    },
    circuit: Circuit,
    career: CareerRecord,
    weatherCondition: PracticeWeatherCondition | unknown = 'SECO',
  ): {
    updatedState: WeekendProgressState
    attempt: QualifyingAttemptLap
  } {
    const session = state.qualifyingData?.[stageCode]
    if (!session) throw new Error(`Sessão ${stageCode} não inicializada.`)

    const driverInventory = state.tyreInventory[driverId] || []
    const tyreSet = driverInventory.find((s) => s.id === params.tyreSetId)
    if (!tyreSet) throw new Error(`Conjunto de pneus ${params.tyreSetId} não encontrado.`)

    // TL1-PNEUS-SETUP-01A: Validações de integridade física e disponibilidade
    if (tyreSet.isAvailable === false) {
      throw new Error(
        `O conjunto de pneus selecionado (#${tyreSet.id.slice(-4)}) está indisponível para uso.`,
      )
    }
    if (tyreSet.lifePct <= 0) {
      throw new Error(
        `O conjunto de pneus selecionado (#${tyreSet.id.slice(-4)}) está 100% desgastado e não pode ir à pista.`,
      )
    }

    // Regra: Não permitir que o mesmo conjunto seja utilizado simultaneamente pelos dois carros
    // Verifica se o outro carro da equipe já está com este conjunto em uso ou se pertence a outro carro
    if (tyreSet.allocatedToCarIndex && tyreSet.allocatedToCarIndex !== carIndex) {
      throw new Error(
        `O conjunto de pneus #${tyreSet.id.slice(-4)} está alocado ao Carro #${tyreSet.allocatedToCarIndex} e não pode ser utilizado pelo Carro #${carIndex}.`,
      )
    }

    const competitors = buildCompetitorsList(career)
    const comp = competitors.find((c) => c.driverId === driverId) || competitors[0]
    const ideal = getCircuitIdealSetup(circuit)
    const fb = evaluateSetupCloseness(params.setup, ideal)

    const seed = `${career.master_seed || 'APEX'}_${stageCode}_RUN_${state.round}_C${carIndex}_${Date.now()}`
    const rng = createRNG(seed)
    const baseLap = circuit.tempoVoltaRefS || 80.0

    const normalizedWeather = extractPracticeWeatherCondition(weatherCondition)

    // SETUP-CAMBER-01E1: Efeito físico canônico da pista no Qualifying (calculado antes de pneus/cambagem)
    const weatherSeed = `${career.master_seed || 'APEX'}_QUALI_WEATHER_${state.round || state.eventId}_${stageCode}`
    const sessionTrackPhysicalState = getPracticeTrackPhysicalWeather(
      weatherSeed,
      session.timeElapsedMinutes || 0,
      normalizedWeather,
      session.durationMinutes || 18,
      weatherCondition,
    )

    // Modelo compartilhado clima × pneu via compoundVsTrackFitness
    const weatherFitness = compoundVsTrackFitness(tyreSet.compound, sessionTrackPhysicalState)
    const weatherPenaltyS = weatherFitness.paceDeltaS
    const weatherWearFactor = weatherFitness.wearMultiplier

    // Bônus do composto em volta rápida (Qualifying Flying Lap)
    const compoundPaceBonus =
      tyreSet.compound === 'SOFT'
        ? -0.38
        : tyreSet.compound === 'MEDIUM'
          ? 0.0
          : tyreSet.compound === 'HARD'
            ? 0.45
            : 0.0

    // Degradação e vida do pneu
    // Pneu novo com alta vida gera aderência máxima; pneu já desgastado perde ritmo
    const tyreWearPenalty = tyreSet.lifePct < 85 ? ((85 - tyreSet.lifePct) / 100) * 0.4 : 0

    // Bônus de acerto mecânico decifrado nos treinos e proximidade do sweet spot
    const setupDelta = ((100 - fb.scorePct) / 100) * 0.7

    // Bônus de preparação acumulado nos treinos livres (preparationBonus)
    const prepBonusPace =
      carIndex === 1
        ? state.preparationBonus.car1QualiPaceDeltaS
        : state.preparationBonus.car2QualiPaceDeltaS

    // Desempenho do piloto e carro
    const overallQuali =
      comp.carPerformance * 0.45 + comp.enginePower * 0.3 + comp.qualifyingPace * 0.25
    const paceDelta = (85 - overallQuali) * 0.045
    const varianceScale = (105 - comp.consistency) * 0.004
    const variance = (rng() - 0.5) * varianceScale

    // TRACK-01 (27/12/2026) — A PISTA AGORA É ESTADO, NÃO ENFEITE.
    //
    // O que estava aqui:
    //   stageGripBase = Q1 ? 0.08 : Q2 ? 0.22 : 0.38
    //   trackEvolution = min(0.2, minuto/duração*0.15) + stageGripBase
    //   finalLap = ... - trackEvolution          (até 0,57 s)
    //
    // Três defeitos medidos: (1) a pista "evoluía" sem nenhum carro andar — o
    // bônus vinha do NOME da fase, e entrar na Q3 dava 0,30 s de graça; (2) TODO
    // carro recebia o mesmo bônus, então a classificação ficava neutra e não
    // havia estratégia nenhuma; (3) nunca resetava entre TL1/TL2/TL3.
    //
    // Agora o desconto vem da superfície de verdade: emborrachamento acumulado
    // pelos carros que andaram, lavado pela chuva e descontado contra a
    // referência da sessão (`gripPaceDeltaS`). Quem sai cedo com pista crua
    // perde; quem sai tarde ganha o que a pista evoluiu.
    const surfaceState = this.getTrackSurface(event, career, state, stageCode)
    const trackEvolution = gripPaceDeltaS(surfaceState, sessionTrackPhysicalState.trackTempC)
    // AERO-QUALI-PERFORMANCE-01: Penalidade de assoalho e difusor instalados para o carro do jogador
    const aeroPenaltyS = calculateAeroComponentLapPenalty(
      comp.installedFloorWearPct ?? 0,
      comp.installedDiffuserWearPct ?? 0,
      getCircuitAeroSensitivity(circuit),
      getTeamAeroFactor(comp.aeroDownforce || 80),
    )

    // SETUP-CAMBER-01E1: Efeito físico canônico da cambagem do jogador na classificação
    const camberPhysical = calculateCamberPhysicalEffects({
      camberAngle: params.setup.camberAngle,
      circuit,
      compound: tyreSet.compound,
      trackState: sessionTrackPhysicalState,
    })
    const camberPenaltyS = camberPhysical.netLapTimeDeltaS

    const finalLapTime =
      baseLap +
      paceDelta +
      compoundPaceBonus +
      setupDelta +
      camberPenaltyS +
      prepBonusPace +
      tyreWearPenalty +
      weatherPenaltyS +
      aeroPenaltyS +
      variance -
      trackEvolution

    const roundedLap = Math.round(finalLapTime * 1000) / 1000
    const s1 = Math.round((roundedLap * 0.32 + (rng() - 0.5) * 0.08) * 1000) / 1000
    const s2 = Math.round((roundedLap * 0.38 + (rng() - 0.5) * 0.08) * 1000) / 1000
    const s3 = Math.round((roundedLap - s1 - s2) * 1000) / 1000

    // Desgaste do pneu por volta de quali (in-lap + flying-lap + out-lap = aprox 3 voltas físicas)
    const wearAdded =
      Math.round((tyreSet.compound === 'SOFT' ? 9.5 : 6.0) * weatherWearFactor * 10) / 10
    const newWear = Math.min(100, Math.round((tyreSet.wearPct + wearAdded) * 10) / 10)

    // Atualiza o conjunto físico persistente
    tyreSet.wearPct = newWear
    tyreSet.lifePct = Math.max(0, 100 - newWear)
    tyreSet.lapsUsed += 3
    tyreSet.condition =
      tyreSet.lifePct >= 90
        ? 'NOVO'
        : tyreSet.lifePct >= 70
          ? 'POUCO_USO'
          : tyreSet.lifePct >= 40
            ? 'USADO'
            : 'MUITO_USO'

    const carKey = carIndex === 1 ? 'car1' : 'car2'
    const attemptNumber = session.attemptsHistory[carKey].length + 1

    const attempt: QualifyingAttemptLap = {
      attemptNumber,
      driverId,
      carIndex,
      compound: tyreSet.compound,
      tyreSetId: tyreSet.id,
      lapTimeS: roundedLap,
      sector1S: s1,
      sector2S: s2,
      sector3S: s3,
      tyreWearPct: newWear,
      isValid: true,
      timestamp: new Date().toISOString(),
    }

    session.attemptsHistory[carKey].push(attempt)
    session.carSetups[carKey] = { ...params.setup }

    // Tempo decorrido na sessão aumenta (cada tentativa consome ~3-4 minutos de sessão)
    const consumedMinutes = session.durationMinutes <= 8 ? 3 : 4
    session.timeElapsedMinutes = Math.min(
      session.durationMinutes,
      session.timeElapsedMinutes + consumedMinutes,
    )

    // Atualiza entrada do piloto no leaderboard
    //
    // O piloto do jogador chega aqui como `driver_0001` (o cockpit do fim de
    // semana), mas o leaderboard é montado com os ids do grid (`pil_0001`).
    // A comparação direta de string nunca casava: a tentativa era gravada em
    // attemptsHistory, o pneu era consumido, e a tela seguia dizendo "Sem tempo
    // aferido", porque o tempo nunca entrava na entrada do piloto.
    // Compara pelo id canônico — a mesma normalização que a montagem do grid usa.
    const canon = (id: string | null | undefined): string => {
      if (!id) return ''
      return findCanonicalDriver(id)?.id || id
    }
    const leaderEntry = session.leaderboard.find(
      (e) => e.driverId === driverId || canon(e.driverId) === canon(driverId),
    )
    if (leaderEntry) {
      leaderEntry.attemptsCount++
      leaderEntry.bestCompound = tyreSet.compound
      leaderEntry.status = 'NO_BOX'
      if (leaderEntry.bestTimeS === null || roundedLap < leaderEntry.bestTimeS) {
        leaderEntry.bestTimeS = roundedLap
      }
    }

    // Reordena leaderboard com os novos tempos
    this.reorderQualifyingLeaderboard(session.leaderboard, session.cutoffAdvancingCount)

    return {
      updatedState: state,
      attempt,
    }
  },

  /**
   * Conclui a sessão de Q1 (e futuramente Q2/Q3):
   * - Identifica oficialmente classificados e eliminados de acordo com os cortes versionados.
   * - Persiste tempos oficiais no estado.
   * - Deixa preparado o contrato de transição para a próxima sessão (Q2).
   * - Mantém a Corrida bloqueada até a conclusão regulamentar da classificação completa.
   */
  async completeQualifyingStage(
    event: SeasonEventRecord,
    career: CareerRecord,
    stageCode: AnyQualifyingStageCode,
    existingState?: WeekendProgressState,
  ): Promise<WeekendProgressState> {
    const state = existingState || this.getWeekendState(event, career)
    const session = state.qualifyingData?.[stageCode]
    if (!session) throw new Error(`Sessão ${stageCode} não encontrada para conclusão.`)

    // Garante que ambos os carros da equipe gerenciada tenham registrado ao menos uma tentativa
    // Se o jogador avançou sem enviar o carro, o regulamento atribui volta sem tempo (No Time - DNQ/Eliminado)
    session.completed = true
    session.timeElapsedMinutes = session.durationMinutes
    session.completedAt = new Date().toISOString()

    // Reordena leaderboard final
    this.reorderQualifyingLeaderboard(session.leaderboard, session.cutoffAdvancingCount)

    const advancing = session.leaderboard
      .filter((e) => !e.isEliminated && e.bestTimeS !== null)
      .map((e) => e.driverId)
    const eliminated = session.leaderboard
      .filter((e) => e.isEliminated || e.bestTimeS === null)
      .map((e) => e.driverId)

    session.advancingDriverIds = advancing
    session.eliminatedDriverIds = eliminated

    // Se concluiu SQ3, monta o Grid da Sprint derivado exclusivamente de SQ1/SQ2/SQ3
    if (stageCode === 'SQ3') {
      this.buildSprintGrid(event, career, state)
    }

    // Se concluiu Q3, monta o Grid Oficial definitivo do GP aplicando as penalidades
    // regulamentares FIA já persistidas (receipts event.results.penaltyReceipts).
    //
    // Q3-PERF-01: a gestão autônoma de PUs das equipes da IA (processAiTeamsEngineManagement)
    // NÃO bloqueia mais a transição Q3->Grid. Ela é executada DEPOIS da consolidação e
    // persistência do grid (runAiEngineManagementAfterQ3), com recibo idempotente
    // AI_ENGINE_MGMT_{careerId}_{eventId}_{round} — reprocessável sem duplicar efeitos.
    // O RESULTADO esportivo é preservado: penalidades incorridas já constam em
    // event.results.penaltyReceipts ANTES do buildOfficialGrid, pois cada troca de PU
    // registra o recibo FIA_REGULATORY_PENALTY_INCURRED canonicamente em career_receipts
    // (mesma fonte consultada pelo buildOfficialGrid). Se a gestão falhar, fica registrada
    // em engineMgmtSyncStatus (PENDING/FAILED) para reprocesso no reingresso — sem repetir
    // desgaste nem trocas (idempotência por recibo em substituteEngineUnit/allocateExtraEngineUnit).
    if (stageCode === 'Q3') {
      // GRID-PERSIST-01: aqui o grid era montado em memória e só chegava ao banco se
      // um salvamento posterior acontecesse. Persistimos o estado logo depois da
      // montagem — o grid é dado essencial, e sua ausência quebra a escalação de
      // substitutos em qualquer etapa seguinte.
      this.buildOfficialGrid(event, career, state)
    }

    // QUALI-SAVE-PERF-01 / Q2Q3-429-FIX:
    // Persistência otimizada de desgaste via lote atômico unificado (applyQualifyingComponentWearBatch)
    // 1 única transação backend com receipt único QUALI_COMPONENT_WEAR_BATCH_RECORDED.
    // Idempotência estrita: QUALI_COMPONENT_WEAR_{careerId}_{eventId}_{stageCode}_{operationId}.
    // Desacoplamento arquitetural: a transição de estágio (ex: Q2 -> Q3) NUNCA é abortada caso a persistência
    // de desgaste enfrente rate limit (HTTP 429) ou instabilidade de rede transitória.
    // O estado registra wearSyncStatus ('SYNCED' | 'PENDING' | 'FAILED') para auditoria e retry idempotente.
    const batchOpId = `op_quali_${stageCode.toLowerCase()}_${event.id.slice(-6)}`
    try {
      const circuitObj = circuits.find((c) => c.id === event.circuit_id) || circuits[0]
      const lapKm = circuitObj.extensaoKm || 5.0

      const comps = await pb.collection('car_components').getFullList<CarComponentRecord>({
        filter: `career_id = "${career.id}" && is_installed = true`,
      })

      const deltas = await qualifyingSavePerfService.calculateQualifyingWearDeltas({
        career,
        event,
        stageCode: stageCode as AnyQualifyingStageCode,
        state,
        components: comps,
        lapKm,
      })

      if (deltas.length > 0) {
        const batchRes = await qualifyingSavePerfService.applyQualifyingComponentWearBatch({
          careerId: career.id,
          eventId: event.id,
          stageCode: stageCode as AnyQualifyingStageCode,
          operationId: batchOpId,
          round: event.round,
          circuitId: event.circuit_id,
          trackName: event.track_name,
          deltas,
        })

        if (!batchRes.success) {
          console.warn(
            `[weekendStateService] Aviso: batch de desgaste em ${stageCode} retornou falha (${batchRes.error || 'desconhecida'}), desacoplando transição para não travar avanço:`,
            batchRes.error,
          )
          state.wearSyncStatus = {
            stageCode,
            status: batchRes.rateLimited ? 'PENDING' : 'FAILED',
            updatedAt: new Date().toISOString(),
            error: batchRes.error,
            operationId: batchOpId,
          }
        } else {
          state.wearSyncStatus = {
            stageCode,
            status: 'SYNCED',
            updatedAt: new Date().toISOString(),
            operationId: batchOpId,
          }
        }
      } else {
        state.wearSyncStatus = {
          stageCode,
          status: 'SYNCED',
          updatedAt: new Date().toISOString(),
          operationId: batchOpId,
        }
      }
    } catch (err: unknown) {
      console.warn(
        `[weekendStateService] Exceção capturada ao processar desgaste em ${stageCode}; desacoplando para consolidar avanço da fase com wearSyncStatus=PENDING:`,
        err,
      )
      const errorMsg = err instanceof Error ? err.message : String(err)
      state.wearSyncStatus = {
        stageCode,
        status: 'PENDING',
        updatedAt: new Date().toISOString(),
        error: errorMsg,
        operationId: batchOpId,
      }
    }

    // Determina próxima etapa
    const sequence = this.getWeekendStagesSequence(event)
    const currentIdx = sequence.indexOf(stageCode)
    const nextStage =
      currentIdx >= 0 && currentIdx < sequence.length - 1
        ? sequence[currentIdx + 1]
        : stageCode === 'SQ3'
          ? 'GridSprint'
          : stageCode === 'SQ2'
            ? 'SQ3'
            : stageCode === 'SQ1'
              ? 'SQ2'
              : stageCode === 'Q3'
                ? 'Grid'
                : stageCode === 'Q2'
                  ? 'Q3'
                  : 'Q2'

    // ORDEM CORRETA DO FIM DE SEMANA (definida pelo dono):
    //
    //   classificação homologada -> ENGENHARIA DE PNEUS (definição) -> grid -> corrida
    //
    // Antes a sequência era Grid -> Strategy -> Corrida. O resultado era um laço
    // fechado: a Q3 levava ao Grid, o Grid levava à Estratégia, e a corrida tinha um
    // gate de "Estratégia Pré-Largada Obrigatória" cujo botão devolvia ao fim de
    // semana. O jogador não saía do ciclo.
    //
    // Agora a Q3 continua montando o grid oficial (o dado precisa existir para a
    // engenharia e para a corrida), mas a PRÓXIMA TELA é a engenharia de pneus.
    // O grid é o dado; a ordem de apresentação é esta abaixo.
    const proximaEtapaDeApresentacao =
      stageCode === 'Q3' ? ('Strategy' as WeekendStageCode) : nextStage

    state.currentStage = proximaEtapaDeApresentacao
    if (!state.stagesHistory.some((s) => s.stage === stageCode)) {
      state.stagesHistory.push({
        stage: stageCode,
        completedAt: new Date().toISOString(),
        summary: `Sessão ${stageCode} concluída. ${advancing.length} pilotos classificados para a próxima fase; ${eliminated.length} eliminados.`,
      })
    }

    // Q3-PERF-01: marco relevante de sessão para o rastreador de uso (gravação forçada).
    try {
      const { recordSessionSaveTrigger } = await import('@/services/userPlaySessionTracker')
      recordSessionSaveTrigger(true)
    } catch {
      /* rastreador indisponível — não bloqueia transição */
    }

    // Q3-PERF-01: reprocesso idempotente da gestão de PUs da IA quando a execução
    // anterior ficou pendente/falha (engineMgmtSyncStatus PENDING/FAILED) ou quando
    // a execução pós-grid do Q3 anterior não chegou a registrar recibo EXECUTED.
    // NUNCA bloqueia a transição: qualquer exceção é convertida em status e seguida adiante.
    try {
      const needsEngineMgmtReprocess =
        stageCode !== 'Q3' &&
        (!state.engineMgmtSyncStatus || state.engineMgmtSyncStatus.status !== 'SYNCED')
      if (stageCode === 'Q3') {
        // Execução pós-grid, não bloqueante: o grid já foi consolidado acima.
        const mgmtRes = await runAiEngineManagementAfterQ3({ career, seasonEvent: event })
        state.engineMgmtSyncStatus = {
          status: mgmtRes.executed || mgmtRes.reason === 'ALREADY_EXECUTED' ? 'SYNCED' : 'PENDING',
          updatedAt: new Date().toISOString(),
          operationId: `AI_ENGINE_MGMT_${career.id}_${event.id}_R${event.round ?? 1}`,
          error: mgmtRes.error,
          penaltiesApplied: mgmtRes.penaltiesIncurred,
        }
      } else if (needsEngineMgmtReprocess) {
        const mgmtRes = await runAiEngineManagementAfterQ3({ career, seasonEvent: event })
        if (mgmtRes.executed || mgmtRes.reason === 'ALREADY_EXECUTED') {
          state.engineMgmtSyncStatus = {
            status: 'SYNCED',
            updatedAt: new Date().toISOString(),
            operationId: `AI_ENGINE_MGMT_${career.id}_${event.id}_R${event.round ?? 1}`,
            error: undefined,
            penaltiesApplied: mgmtRes.penaltiesIncurred,
          }
        }
      }
    } catch (mgmtErr: unknown) {
      const mgmtErrMsg = mgmtErr instanceof Error ? mgmtErr.message : String(mgmtErr)
      console.warn(
        '[Q3-PERF-01] Gestão de motores da IA pós-Q3 não bloqueia transição; registrado em engineMgmtSyncStatus:',
        mgmtErrMsg,
      )
      state.engineMgmtSyncStatus = {
        status: 'FAILED',
        updatedAt: new Date().toISOString(),
        operationId: `AI_ENGINE_MGMT_${career.id}_${event.id}_R${event.round ?? 1}`,
        error: mgmtErrMsg,
      }
    }

    // Se o próximo estágio for outra fase de classificação, garante inicialização automática
    if (nextStage === 'SQ2' || nextStage === 'SQ3' || nextStage === 'Q2' || nextStage === 'Q3') {
      this.ensureQualifyingSession(event, career, nextStage, state)
    }

    // QUALI-SAVE-PERF-01: Compactação canônica do payload antes de persistir em season_events
    const stateToPersist = qualifyingSavePerfService.compactQualifyingStateForPersistence(state)

    // Salva no season_events
    if (!event.results) event.results = {} as never
    ;(event.results as unknown as Record<string, unknown>).weekendProgress = stateToPersist

    return await this.saveWeekendState(event.id, stateToPersist)
  },

  /**
   * Constrói e persiste o Grid Oficial da SPRINT derivado EXCLUSIVAMENTE de SQ1, SQ2 e SQ3
   * (NUNCA do grid da corrida principal ou do Q1/Q2/Q3 do GP).
   * Regras esportivas FIA/APEX Sprint:
   * 1. Pilotos do SQ3 ocupam as posições 1 até N_SQ3 (ordenados pelo tempo do SQ3).
   * 2. Pilotos eliminados no SQ2 ocupam as posições subsequentes (ordenados pelo tempo do SQ2).
   * 3. Pilotos eliminados no SQ1 ocupam as posições finais (ordenados pelo tempo do SQ1).
   * 4. Pilotos sem tempo em cada fase ficam no fim do respectivo grupo.
   * 5. Persiste em state.sprintGrid e em event.results.sprintGrid.
   */
  /**
   * Reconstrói e repara deterministicamente as sessões Q1, Q2 e Q3 caso tenham sido inicializadas
   * ou persistidas com menos participantes do que o regulamento da carreira prevê (ex: 4 em vez de 66/44/22).
   * - Preserva rigorosamente os pilotos humanos existentes e seus tempos cronometrados já registrados (inclusive Pole).
   * - Recompõe o grid completo dos adversários da IA de forma determinística usando a semente canônica.
   * - Preserva inventário de pneus, desgaste e acertos.
   */
  repairQualifyingSessions(
    event: SeasonEventRecord,
    career: CareerRecord,
    state: WeekendProgressState,
  ): void {
    if (!state.qualifyingData) {
      state.qualifyingData = {}
    }

    // INJURY-LINEUP-05: a reparação também tem de respeitar a lesão, senão ela
    // repõe no Q1 o titular que o fix anterior acabou de tirar — foi assim que a
    // McLaren ficou com três carros no grid (Kaylee no Q1, Antonelli no Q2).
    const competitors = this.applyInjuryToQualifyingCompetitors(
      buildCompetitorsList(career),
      state,
      career,
      event,
    )
    const totalDrivers = competitors.length
    if (totalDrivers === 0) return

    // INJURY-LINEUP-05: normaliza as sessões JÁ GRAVADAS para que todas listem
    // o mesmo piloto por cockpit. Sem isto, Q1 (titular lesionado) e Q2
    // (substituto) divergem e a consolidação do grid duplica a equipe.
    if ((state as any).contracts_ledger) {
      for (const fase of ['SQ1', 'SQ2', 'SQ3', 'Q1', 'Q2', 'Q3'] as const) {
        const sessao = (state.qualifyingData as any)?.[fase]
        if (!sessao || !Array.isArray(sessao.leaderboard)) continue
        const corrigido = this.applyInjuryToQualifyingCompetitors(
          sessao.leaderboard as unknown as CompetitorEntry[],
          state,
          career,
          event,
        )
        const mudou = corrigido.some(
          (c, i) => c.driverId !== (sessao.leaderboard[i] as any)?.driverId,
        )
        if (mudou) {
          ;(state.qualifyingData as any)[fase] = {
            ...sessao,
            leaderboard: corrigido as unknown as typeof sessao.leaderboard,
          }
          console.info('[INJURY-LINEUP-05] sessão ' + fase + ' alinhada por lesão')
        }
      }
    }

    const cutoffs = getQualifyingCutoffs(totalDrivers)
    const circuit = circuits.find((c) => c.id === event.circuit_id) || circuits[0]
    const baseLap = circuit.tempoVoltaRefS || 80.0
    const sessionWeather = extractPracticeWeatherCondition(event.weather)

    const toCanonical = (id: string | null | undefined): string => {
      if (!id) return ''
      return findCanonicalDriver(id)?.id || id
    }

    // Helper para gerar simulação de um piloto de IA específico em uma fase com voltas físicas canônicas
    const simulateAIDriverLap = (
      comp: CompetitorEntry,
      stageCode: 'Q1' | 'Q2' | 'Q3',
      rng: () => number,
    ): {
      time: number
      compound: TyreCompoundExtended
      attempts: number
      laps: QualifyingAttemptLap[]
    } => {
      // TRACK-01: mesmo critério — sem bônus fixo por fase.
      const stageGripBonus = 0
      const overallQuali =
        comp.carPerformance * 0.45 + comp.enginePower * 0.3 + comp.qualifyingPace * 0.25
      const paceDelta = (85 - overallQuali) * 0.045
      const varianceScale = (105 - comp.consistency) * 0.005
      const variance = (rng() - 0.5) * varianceScale
      // SETUP-CAMBER-01E1: Efeito físico canônico da cambagem no reparo determinístico da IA
      const repairWeatherSeed = `${career.master_seed || 'APEX'}_QUALI_WEATHER_${event.round || event.id}_${stageCode}`
      const sessionTrackPhysicalState = getPracticeTrackPhysicalWeather(
        repairWeatherSeed,
        0,
        sessionWeather,
        18,
        event.weather,
      )

      const aiDriverInventory = state.tyreInventory?.[comp.driverId]
      const availableCompounds: TyreCompoundExtended[] | undefined = aiDriverInventory
        ? Array.from(new Set(aiDriverInventory.filter((s) => s.isAvailable).map((s) => s.compound)))
        : undefined
      const aiCompound = selectAIPracticeCompound(
        sessionWeather,
        rng,
        availableCompounds,
        sessionTrackPhysicalState,
      )
      const weatherPenaltyS = compoundVsTrackFitness(
        aiCompound,
        sessionTrackPhysicalState,
      ).paceDeltaS
      const compoundDelta =
        aiCompound === 'SOFT'
          ? -0.38
          : aiCompound === 'MEDIUM'
            ? 0.0
            : aiCompound === 'HARD'
              ? 0.45
              : 0.0

      // AERO-QUALI-PERFORMANCE-01: Penalidade de assoalho e difusor instalados para IA no reparo
      const aeroPenaltyS = calculateAeroComponentLapPenalty(
        comp.installedFloorWearPct ?? 0,
        comp.installedDiffuserWearPct ?? 0,
        getCircuitAeroSensitivity(circuit),
        getTeamAeroFactor(comp.aeroDownforce || 80),
      )
      const idealSetup = getCircuitIdealSetup(circuit)
      const aiCamberOffset = (rng() - 0.5) * 1.5
      const aiCamberLevel = Math.max(
        1,
        Math.min(10, Math.round(idealSetup.camberAngle + aiCamberOffset)),
      )
      const camberPhysical = calculateCamberPhysicalEffects({
        camberAngle: aiCamberLevel,
        circuit,
        compound: aiCompound,
        trackState: sessionTrackPhysicalState,
      })
      const camberPenaltyS = camberPhysical.netLapTimeDeltaS

      // TRACK-01 (27/12/2026) — MESMO CRITÉRIO NA REGENERAÇÃO DA CLASSIFICAÇÃO.
      //
      // Este é o caminho que RECONSTRÓI os tempos de uma fase já existente (Q2,
      // Q3 e o reparo de Q1). Sem o delta aqui, a pista evoluiria num caminho e o
      // tempo viria do outro, e a evolução nunca chegaria na tela.
      let superficieDoCarroQ = this.getTrackSurface(
        event,
        career,
        state,
        stageCode,
        sessionTrackPhysicalState.trackTempC,
      )
      {
        const voltasQ = 3
        for (let v = 0; v < voltasQ; v++) {
          superficieDoCarroQ = this.registerCarPass(
            superficieDoCarroQ,
            {
              compound: aiCompound,
              distanceKm: circuit.extensaoKm || 5.0,
              offLineFraction: 0.1,
              trackTempC: sessionTrackPhysicalState.trackTempC,
              trackWaterLevel: sessionTrackPhysicalState.trackWaterLevel ?? 0,
              rainIntensityPct: sessionTrackPhysicalState.rainIntensityPct ?? 0,
              slip: 0.07,
              tyreWearPct: 20,
            },
            circuit.tipo,
          )
        }
      }
      const deltaPistaQ = gripPaceDeltaS(superficieDoCarroQ, sessionTrackPhysicalState.trackTempC)

      const time =
        Math.round(
          (baseLap +
            paceDelta +
            compoundDelta +
            weatherPenaltyS +
            camberPenaltyS +
            variance +
            aeroPenaltyS -
            stageGripBonus +
            deltaPistaQ) *
            1000,
        ) / 1000

      const attempts = rng() > 0.4 ? 2 : 1
      const driverCarIdx = comp.carIndex || 1
      const laps: QualifyingAttemptLap[] = []

      for (let att = 1; att <= attempts; att++) {
        const attLapTime =
          att === 1 ? time : Math.round((time + (rng() - 0.48) * 0.25) * 1000) / 1000
        const s1 = Math.round((attLapTime * 0.32 + (rng() - 0.5) * 0.08) * 1000) / 1000
        const s2 = Math.round((attLapTime * 0.38 + (rng() - 0.5) * 0.08) * 1000) / 1000
        const s3 = Math.round((attLapTime - s1 - s2) * 1000) / 1000

        laps.push({
          attemptNumber: att,
          driverId: comp.driverId,
          carIndex: driverCarIdx,
          compound: aiCompound,
          tyreSetId: `AI_TYRE_${comp.driverId}_${stageCode}_${att}`,
          lapTimeS: attLapTime,
          sector1S: s1,
          sector2S: s2,
          sector3S: s3,
          tyreWearPct: Math.round((aiCompound === 'SOFT' ? 9.5 : 6.0) * att * 10) / 10,
          isValid: true,
          timestamp: new Date().toISOString(),
        })
      }

      const bestTime = Math.min(...laps.map((l) => l.lapTimeS))

      return {
        time: bestTime,
        compound: aiCompound,
        attempts,
        laps,
      }
    }

    // --- REPARO DE Q1 ---
    let q1 = state.qualifyingData.Q1
    if (q1 && q1.leaderboard && q1.leaderboard.length < totalDrivers) {
      const q1Seed = `${career.master_seed || 'APEX'}_Q1_${event.round}`
      const rngQ1 = createRNG(q1Seed)

      // Preservar entradas existentes por id canônico
      const existingQ1ByCanon = new Map<string, QualifyingDriverEntry>()
      q1.leaderboard.forEach((e) => existingQ1ByCanon.set(toCanonical(e.driverId), e))

      if (!q1.attemptsHistory) {
        q1.attemptsHistory = { car1: [], car2: [] }
      }
      if (!q1.attemptsHistory.aiAttempts) {
        q1.attemptsHistory.aiAttempts = {}
      }

      const rebuiltQ1Leaderboard: QualifyingDriverEntry[] = competitors.map((comp) => {
        const canonId = toCanonical(comp.driverId)
        const existingEntry = existingQ1ByCanon.get(canonId)
        if (existingEntry) {
          return {
            ...existingEntry,
            driverId: comp.driverId,
            driverName: comp.driverName,
            driverShort: comp.driverShort,
            teamId: comp.teamId,
            teamName: comp.teamName,
            teamCode: comp.teamCode,
            teamColor: comp.teamColor,
            isPlayerTeam: comp.isPlayerTeam,
          }
        }

        if (comp.isPlayerTeam) {
          return {
            position: 0,
            driverId: comp.driverId,
            driverName: comp.driverName,
            driverShort: comp.driverShort,
            teamId: comp.teamId,
            teamName: comp.teamName,
            teamCode: comp.teamCode,
            teamColor: comp.teamColor,
            isPlayerTeam: true,
            bestTimeS: null,
            gapToLeaderS: null,
            attemptsCount: 0,
            status: 'NO_BOX',
            isEliminated: false,
          }
        }

        const sim = simulateAIDriverLap(comp, 'Q1', rngQ1)
        q1.attemptsHistory.aiAttempts![comp.driverId] = sim.laps
        q1.attemptsHistory[comp.driverId] = sim.laps

        return {
          position: 0,
          driverId: comp.driverId,
          driverName: comp.driverName,
          driverShort: comp.driverShort,
          teamId: comp.teamId,
          teamName: comp.teamName,
          teamCode: comp.teamCode,
          teamColor: comp.teamColor,
          isPlayerTeam: false,
          bestTimeS: sim.time,
          gapToLeaderS: null,
          attemptsCount: sim.attempts,
          bestCompound: sim.compound,
          status: 'NO_BOX',
          isEliminated: false,
        }
      })

      this.reorderQualifyingLeaderboard(rebuiltQ1Leaderboard, cutoffs.q1CutoffAdvancing)
      q1.leaderboard = rebuiltQ1Leaderboard
      q1.totalParticipants = rebuiltQ1Leaderboard.length
      q1.cutoffAdvancingCount = cutoffs.q1CutoffAdvancing
      q1.advancingDriverIds = rebuiltQ1Leaderboard
        .filter((e) => !e.isEliminated && e.bestTimeS !== null)
        .map((e) => e.driverId)
      q1.eliminatedDriverIds = rebuiltQ1Leaderboard
        .filter((e) => e.isEliminated || e.bestTimeS === null)
        .map((e) => e.driverId)
    }

    // --- REPARO DE Q2 ---
    let q2 = state.qualifyingData.Q2
    const targetQ2Participants = cutoffs.q1CutoffAdvancing // ex: 44 no grid 66
    if (q2 && q2.leaderboard && q2.leaderboard.length < targetQ2Participants) {
      const q2Seed = `${career.master_seed || 'APEX'}_Q2_${event.round}`
      const rngQ2 = createRNG(q2Seed)

      const existingQ2ByCanon = new Map<string, QualifyingDriverEntry>()
      q2.leaderboard.forEach((e) => existingQ2ByCanon.set(toCanonical(e.driverId), e))

      if (!q2.attemptsHistory) {
        q2.attemptsHistory = { car1: [], car2: [] }
      }
      if (!q2.attemptsHistory.aiAttempts) {
        q2.attemptsHistory.aiAttempts = {}
      }

      // Os elegíveis de Q2 vêm dos classificados de Q1
      const q1AdvancingIds = (state.qualifyingData.Q1?.advancingDriverIds || []).map((id) =>
        toCanonical(id),
      )
      let eligibleForQ2 = competitors.filter((c) =>
        q1AdvancingIds.includes(toCanonical(c.driverId)),
      )
      if (eligibleForQ2.length < targetQ2Participants) {
        // Se Q1 ainda não tinha classificados suficientes, completa com os primeiros competidores
        const presentIds = new Set(eligibleForQ2.map((c) => toCanonical(c.driverId)))
        for (const c of competitors) {
          if (!presentIds.has(toCanonical(c.driverId))) {
            eligibleForQ2.push(c)
            presentIds.add(toCanonical(c.driverId))
            if (eligibleForQ2.length >= targetQ2Participants) break
          }
        }
      }

      const rebuiltQ2Leaderboard: QualifyingDriverEntry[] = eligibleForQ2.map((comp) => {
        const canonId = toCanonical(comp.driverId)
        const existingEntry = existingQ2ByCanon.get(canonId)
        if (existingEntry) {
          return {
            ...existingEntry,
            driverId: comp.driverId,
            driverName: comp.driverName,
            driverShort: comp.driverShort,
            teamId: comp.teamId,
            teamName: comp.teamName,
            teamCode: comp.teamCode,
            teamColor: comp.teamColor,
            isPlayerTeam: comp.isPlayerTeam,
          }
        }

        if (comp.isPlayerTeam) {
          return {
            position: 0,
            driverId: comp.driverId,
            driverName: comp.driverName,
            driverShort: comp.driverShort,
            teamId: comp.teamId,
            teamName: comp.teamName,
            teamCode: comp.teamCode,
            teamColor: comp.teamColor,
            isPlayerTeam: true,
            bestTimeS: null,
            gapToLeaderS: null,
            attemptsCount: 0,
            status: 'NO_BOX',
            isEliminated: false,
          }
        }

        const sim = simulateAIDriverLap(comp, 'Q2', rngQ2)
        q2.attemptsHistory.aiAttempts![comp.driverId] = sim.laps
        q2.attemptsHistory[comp.driverId] = sim.laps

        return {
          position: 0,
          driverId: comp.driverId,
          driverName: comp.driverName,
          driverShort: comp.driverShort,
          teamId: comp.teamId,
          teamName: comp.teamName,
          teamCode: comp.teamCode,
          teamColor: comp.teamColor,
          isPlayerTeam: false,
          bestTimeS: sim.time,
          gapToLeaderS: null,
          attemptsCount: sim.attempts,
          bestCompound: sim.compound,
          status: 'NO_BOX',
          isEliminated: false,
        }
      })

      this.reorderQualifyingLeaderboard(rebuiltQ2Leaderboard, cutoffs.q2CutoffAdvancing)
      q2.leaderboard = rebuiltQ2Leaderboard
      q2.totalParticipants = rebuiltQ2Leaderboard.length
      q2.cutoffAdvancingCount = cutoffs.q2CutoffAdvancing
      q2.advancingDriverIds = rebuiltQ2Leaderboard
        .filter((e) => !e.isEliminated && e.bestTimeS !== null)
        .map((e) => e.driverId)
      q2.eliminatedDriverIds = rebuiltQ2Leaderboard
        .filter((e) => e.isEliminated || e.bestTimeS === null)
        .map((e) => e.driverId)
    }

    // --- REPARO DE Q3 ---
    let q3 = state.qualifyingData.Q3
    const targetQ3Participants = cutoffs.q3DriversCount // ex: 22 no grid 66
    if (q3 && q3.leaderboard && q3.leaderboard.length < targetQ3Participants) {
      const q3Seed = `${career.master_seed || 'APEX'}_Q3_${event.round}`
      const rngQ3 = createRNG(q3Seed)

      const existingQ3ByCanon = new Map<string, QualifyingDriverEntry>()
      q3.leaderboard.forEach((e) => existingQ3ByCanon.set(toCanonical(e.driverId), e))

      if (!q3.attemptsHistory) {
        q3.attemptsHistory = { car1: [], car2: [] }
      }
      if (!q3.attemptsHistory.aiAttempts) {
        q3.attemptsHistory.aiAttempts = {}
      }

      // Os participantes de Q3 vêm dos classificados de Q2
      const q2AdvancingIds = (state.qualifyingData.Q2?.advancingDriverIds || []).map((id) =>
        toCanonical(id),
      )
      let eligibleForQ3 = competitors.filter((c) =>
        q2AdvancingIds.includes(toCanonical(c.driverId)),
      )
      if (eligibleForQ3.length < targetQ3Participants) {
        // Se faltar competidores, preserva os existentes de Q3 primeiro
        const presentIds = new Set(eligibleForQ3.map((c) => toCanonical(c.driverId)))
        // Inclui quem já estava em Q3
        q3.leaderboard.forEach((e) => {
          const comp = competitors.find((c) => toCanonical(c.driverId) === toCanonical(e.driverId))
          if (comp && !presentIds.has(toCanonical(comp.driverId))) {
            eligibleForQ3.push(comp)
            presentIds.add(toCanonical(comp.driverId))
          }
        })
        // Completa até targetQ3Participants
        for (const c of competitors) {
          if (!presentIds.has(toCanonical(c.driverId))) {
            eligibleForQ3.push(c)
            presentIds.add(toCanonical(c.driverId))
            if (eligibleForQ3.length >= targetQ3Participants) break
          }
        }
      }

      const rebuiltQ3Leaderboard: QualifyingDriverEntry[] = eligibleForQ3.map((comp) => {
        const canonId = toCanonical(comp.driverId)
        const existingEntry = existingQ3ByCanon.get(canonId)
        if (existingEntry) {
          return {
            ...existingEntry,
            driverId: comp.driverId,
            driverName: comp.driverName,
            driverShort: comp.driverShort,
            teamId: comp.teamId,
            teamName: comp.teamName,
            teamCode: comp.teamCode,
            teamColor: comp.teamColor,
            isPlayerTeam: comp.isPlayerTeam,
          }
        }

        if (comp.isPlayerTeam) {
          return {
            position: 0,
            driverId: comp.driverId,
            driverName: comp.driverName,
            driverShort: comp.driverShort,
            teamId: comp.teamId,
            teamName: comp.teamName,
            teamCode: comp.teamCode,
            teamColor: comp.teamColor,
            isPlayerTeam: true,
            bestTimeS: null,
            gapToLeaderS: null,
            attemptsCount: 0,
            status: 'NO_BOX',
            isEliminated: false,
          }
        }

        const sim = simulateAIDriverLap(comp, 'Q3', rngQ3)
        q3.attemptsHistory.aiAttempts![comp.driverId] = sim.laps
        q3.attemptsHistory[comp.driverId] = sim.laps

        return {
          position: 0,
          driverId: comp.driverId,
          driverName: comp.driverName,
          driverShort: comp.driverShort,
          teamId: comp.teamId,
          teamName: comp.teamName,
          teamCode: comp.teamCode,
          teamColor: comp.teamColor,
          isPlayerTeam: false,
          bestTimeS: sim.time,
          gapToLeaderS: null,
          attemptsCount: sim.attempts,
          bestCompound: sim.compound,
          status: 'NO_BOX',
          isEliminated: false,
        }
      })

      this.reorderQualifyingLeaderboard(rebuiltQ3Leaderboard, cutoffs.q3DriversCount)
      q3.leaderboard = rebuiltQ3Leaderboard
      q3.totalParticipants = rebuiltQ3Leaderboard.length
      q3.cutoffAdvancingCount = cutoffs.q3DriversCount
      q3.advancingDriverIds = rebuiltQ3Leaderboard
        .filter((e) => !e.isEliminated && e.bestTimeS !== null)
        .map((e) => e.driverId)
      q3.eliminatedDriverIds = rebuiltQ3Leaderboard
        .filter((e) => e.isEliminated || e.bestTimeS === null)
        .map((e) => e.driverId)
    }
  },

  buildSprintGrid(
    event: SeasonEventRecord,
    career: CareerRecord,
    state: WeekendProgressState,
  ): OfficialGridEntry[] {
    const competitors = buildCompetitorsList(career)
    const sq1 = state.qualifyingData?.SQ1
    const sq2 = state.qualifyingData?.SQ2
    const sq3 = state.qualifyingData?.SQ3

    const toCanonical = (id: string | null | undefined): string => {
      if (!id) return ''
      return findCanonicalDriver(id)?.id || id
    }

    const sq1Map = new Map<string, QualifyingDriverEntry>()
    const sq2Map = new Map<string, QualifyingDriverEntry>()
    const sq3Map = new Map<string, QualifyingDriverEntry>()

    sq1?.leaderboard.forEach((e) => sq1Map.set(toCanonical(e.driverId), e))
    sq2?.leaderboard.forEach((e) => sq2Map.set(toCanonical(e.driverId), e))
    sq3?.leaderboard.forEach((e) => sq3Map.set(toCanonical(e.driverId), e))

    // 1. Pilotos do SQ3
    const sq3List = sq3 ? [...sq3.leaderboard] : []
    sq3List.sort((a, b) => {
      if (a.bestTimeS !== null && b.bestTimeS !== null) return a.bestTimeS - b.bestTimeS
      if (a.bestTimeS !== null) return -1
      if (b.bestTimeS !== null) return 1
      return 0
    })

    // 2. Pilotos eliminados no SQ2
    const sq2List = sq2 ? sq2.leaderboard.filter((e) => !sq3Map.has(toCanonical(e.driverId))) : []
    sq2List.sort((a, b) => {
      if (a.bestTimeS !== null && b.bestTimeS !== null) return a.bestTimeS - b.bestTimeS
      if (a.bestTimeS !== null) return -1
      if (b.bestTimeS !== null) return 1
      return 0
    })

    // 3. Pilotos eliminados no SQ1
    const sq1List = sq1
      ? sq1.leaderboard.filter(
          (e) => !sq2Map.has(toCanonical(e.driverId)) && !sq3Map.has(toCanonical(e.driverId)),
        )
      : []
    sq1List.sort((a, b) => {
      if (a.bestTimeS !== null && b.bestTimeS !== null) return a.bestTimeS - b.bestTimeS
      if (a.bestTimeS !== null) return -1
      if (b.bestTimeS !== null) return 1
      return 0
    })

    const poleTime = sq3List[0]?.bestTimeS ?? sq2List[0]?.bestTimeS ?? sq1List[0]?.bestTimeS ?? 80.0

    const rawGrid: OfficialGridEntry[] = []
    const seenCanonicals = new Set<string>()

    const processEntry = (
      entry: QualifyingDriverEntry,
      phase: 'SQ1' | 'SQ2' | 'SQ3',
    ): OfficialGridEntry => {
      const canonId = toCanonical(entry.driverId)
      const comp = competitors.find((c) => toCanonical(c.driverId) === canonId)
      const sq1E = sq1Map.get(canonId)
      const sq2E = sq2Map.get(canonId)
      const sq3E = sq3Map.get(canonId)

      const bestTime =
        phase === 'SQ3'
          ? (sq3E?.bestTimeS ?? sq2E?.bestTimeS ?? sq1E?.bestTimeS ?? null)
          : phase === 'SQ2'
            ? (sq2E?.bestTimeS ?? sq1E?.bestTimeS ?? null)
            : (sq1E?.bestTimeS ?? null)

      const gap =
        bestTime !== null && poleTime !== null
          ? Math.round((bestTime - poleTime) * 1000) / 1000
          : null

      return {
        gridPosition: 0,
        finalPosition: 0,
        driverId: comp?.driverId || entry.driverId,
        driverName: comp?.driverName || entry.driverName,
        driverShort: comp?.driverShort || entry.driverShort,
        driverNumber: comp?.driverNumber,
        teamId: comp?.teamId || entry.teamId,
        teamName: comp?.teamName || entry.teamName,
        teamCode: comp?.teamCode || entry.teamCode,
        teamColor: comp?.teamColor || entry.teamColor,
        isPlayerTeam: comp?.isPlayerTeam ?? entry.isPlayerTeam,
        phaseReached: phase,
        q1TimeS: sq1E?.bestTimeS ?? null,
        q2TimeS: sq2E?.bestTimeS ?? null,
        q3TimeS: sq3E?.bestTimeS ?? null,
        bestTimeS: bestTime,
        gapToPoleS: gap,
        status: bestTime !== null ? 'CLASSIFICADO' : 'SEM_TEMPO',
        bestCompound: entry.bestCompound,
        isSprintGrid: true,
      }
    }

    sq3List.forEach((e) => {
      const cid = toCanonical(e.driverId)
      if (!seenCanonicals.has(cid)) {
        seenCanonicals.add(cid)
        rawGrid.push(processEntry(e, 'SQ3'))
      }
    })
    sq2List.forEach((e) => {
      const cid = toCanonical(e.driverId)
      if (!seenCanonicals.has(cid)) {
        seenCanonicals.add(cid)
        rawGrid.push(processEntry(e, 'SQ2'))
      }
    })
    sq1List.forEach((e) => {
      const cid = toCanonical(e.driverId)
      if (!seenCanonicals.has(cid)) {
        seenCanonicals.add(cid)
        rawGrid.push(processEntry(e, 'SQ1'))
      }
    })

    // Preenche competidores faltantes (defensivo para garantir todos os competidores da carreira)
    // GRID-LESAO-01 (15/11/2026) — NUNCA COMPLETAR O GRID COM QUEM ESTÁ FORA.
    //
    // DEFEITO MEDIDO: o grid de Zandvoort (R15/2027) saiu com **23 carros** — a
    // McLaren apareceu com TRÊS: Norris (P2), Antonelli (P13, o substituto que
    // assumiu o cockpit) e Kaylee Countryman (P23, lesionada, `SEM_TEMPO`).
    //
    // Causa: este laço "defensivo" repõe TODO competidor que não apareceu na
    // classificação, para garantir grid cheio. Como `buildCompetitorsList` lê a
    // configuração congelada da carreira, ele traz a titular lesionada — e ela
    // voltava por aqui, como um carro extra, depois de já ter sido substituída.
    //
    // Correção: quem está lesionado nesta etapa NÃO completa o grid. O cockpit
    // dele já está ocupado pelo substituto, que veio pela classificação.
    const ledgerGrid = (state as unknown as { contracts_ledger?: unknown }).contracts_ledger as
      | {
          injuryLedger?: {
            active?: Record<string, { returnsAtSeason?: number; returnsAtRound?: number }>
          }
        }
      | undefined

    const anoGrid = Number((career as unknown as { current_year?: number }).current_year) || 2027
    const rodadaGrid = Number(event.round) || 0

    const foraNestaEtapa = (driverId: string): boolean => {
      if (!driverId || !ledgerGrid) return false
      const ativo = ledgerGrid.injuryLedger?.active || {}
      const lesao = ativo[driverId]
      if (!lesao) return false
      const retT = Number(lesao.returnsAtSeason) || 0
      const retR = Number(lesao.returnsAtRound) || 0
      if (!retT) return false
      // Apto a partir da etapa de retorno, inclusive.
      return !(anoGrid > retT || (anoGrid === retT && rodadaGrid >= retR))
    }

    competitors.forEach((c) => {
      const cid = toCanonical(c.driverId)
      if (!seenCanonicals.has(cid)) {
        // Lesionado não corre: não entra nem como reserva de vaga.
        if (foraNestaEtapa(c.driverId) || foraNestaEtapa(cid)) return
        seenCanonicals.add(cid)
        rawGrid.push({
          gridPosition: 0,
          finalPosition: 0,
          driverId: c.driverId,
          driverName: c.driverName,
          driverShort: c.driverShort,
          driverNumber: c.driverNumber,
          teamId: c.teamId,
          teamName: c.teamName,
          teamCode: c.teamCode,
          teamColor: c.teamColor,
          isPlayerTeam: c.isPlayerTeam,
          phaseReached: 'SQ1',
          q1TimeS: null,
          q2TimeS: null,
          q3TimeS: null,
          bestTimeS: null,
          gapToPoleS: null,
          status: 'SEM_TEMPO',
          isSprintGrid: true,
        })
      }
    })

    // WEEKEND-LINEUP-01: um carro por cockpit, pela regra única.
    const lineupSprint = this.lineupForRound(career, state, event)
    const rawGridLimpo = weekendLineupService.dedupeByCockpit(rawGrid, lineupSprint)

    rawGridLimpo.forEach((entry, idx) => {
      entry.gridPosition = idx + 1
      entry.finalPosition = idx + 1
    })

    state.sprintGrid = rawGridLimpo

    // Persistir em event.results.sprintGrid
    if (!event.results) event.results = {} as never
    const currentResults = (event.results || {}) as Record<string, unknown>
    currentResults.sprintGrid = rawGridLimpo

    return rawGridLimpo
  },

  /**
   * Constrói e persiste o Grid Oficial de largada definitivo combinando Q1, Q2 e Q3
   * Regras esportivas FIA/APEX:
   * 1. Pilotos do Q3 ocupam as posições 1 até N_Q3 (ordenados pelo tempo do Q3).
   * 2. Pilotos eliminados no Q2 ocupam as posições subsequentes (ordenados pelo tempo do Q2).
   * 3. Pilotos eliminados no Q1 ocupam as posições finais (ordenados pelo tempo do Q1).
   * 4. Pilotos sem tempo em cada fase ficam no fim do respectivo grupo.
   * 5. Persiste em state.officialGrid e em event.results.qualifyingResults.
   */
  buildOfficialGrid(
    event: SeasonEventRecord,
    career: CareerRecord,
    state: WeekendProgressState,
  ): OfficialGridEntry[] {
    // Garante que as sessões Q1/Q2/Q3 estejam com todos os participantes esperados antes de consolidar
    this.repairQualifyingSessions(event, career, state)

    // GRID-LESAO-02 (15/11/2026) — helper de lesão compartilhado com o grid da
    // sprint (buildSprintGrid): quem está lesionado nesta etapa não disputa
    // cockpit. Mesma assinatura/lógica do helper de buildSprintGrid.
    const ledgerInjury = (state as unknown as { contracts_ledger?: unknown }).contracts_ledger as
      | {
          injuryLedger?: {
            active?: Record<string, { returnsAtSeason?: number; returnsAtRound?: number }>
          }
        }
      | undefined
    const anoOficial = Number((career as unknown as { current_year?: number }).current_year) || 2027
    const rodadaOficial = Number(event.round) || 0
    const foraDaEtapaOficial = (driverId: string): boolean => {
      if (!driverId || !ledgerInjury) return false
      const ativo = ledgerInjury.injuryLedger?.active || {}
      const lesao = ativo[driverId]
      if (!lesao) return false
      const retT = Number(lesao.returnsAtSeason) || 0
      const retR = Number(lesao.returnsAtRound) || 0
      if (!retT) return false
      // Apto a partir da etapa de retorno, inclusive.
      return !(anoOficial > retT || (anoOficial === retT && rodadaOficial >= retR))
    }

    const competitors = buildCompetitorsList(career)
    const q1 = state.qualifyingData?.Q1
    const q2 = state.qualifyingData?.Q2
    const q3 = state.qualifyingData?.Q3

    const toCanonical = (id: string | null | undefined): string => {
      if (!id) return ''
      return findCanonicalDriver(id)?.id || id
    }

    // Mapeamentos rápidos de tempos por piloto usando ID CANÔNICO
    const q1Map = new Map<string, QualifyingDriverEntry>()
    const q2Map = new Map<string, QualifyingDriverEntry>()
    const q3Map = new Map<string, QualifyingDriverEntry>()

    q1?.leaderboard.forEach((e) => q1Map.set(toCanonical(e.driverId), e))
    q2?.leaderboard.forEach((e) => q2Map.set(toCanonical(e.driverId), e))
    q3?.leaderboard.forEach((e) => q3Map.set(toCanonical(e.driverId), e))

    // 1. Pilotos de Q3
    const q3List = q3 ? [...q3.leaderboard] : []
    q3List.sort((a, b) => {
      if (a.bestTimeS !== null && b.bestTimeS !== null) return a.bestTimeS - b.bestTimeS
      if (a.bestTimeS !== null) return -1
      if (b.bestTimeS !== null) return 1
      return 0
    })

    // 2. Pilotos eliminados no Q2 (participaram do Q2 mas não estão no Q3)
    const q2List = q2 ? q2.leaderboard.filter((e) => !q3Map.has(toCanonical(e.driverId))) : []
    q2List.sort((a, b) => {
      if (a.bestTimeS !== null && b.bestTimeS !== null) return a.bestTimeS - b.bestTimeS
      if (a.bestTimeS !== null) return -1
      if (b.bestTimeS !== null) return 1
      return 0
    })

    // 3. Pilotos eliminados no Q1 (participaram do Q1 mas não avançaram para Q2 nem Q3)
    const q1List = q1
      ? q1.leaderboard.filter(
          (e) => !q2Map.has(toCanonical(e.driverId)) && !q3Map.has(toCanonical(e.driverId)),
        )
      : []
    q1List.sort((a, b) => {
      if (a.bestTimeS !== null && b.bestTimeS !== null) return a.bestTimeS - b.bestTimeS
      if (a.bestTimeS !== null) return -1
      if (b.bestTimeS !== null) return 1
      return 0
    })

    const poleTime = q3List[0]?.bestTimeS ?? q2List[0]?.bestTimeS ?? q1List[0]?.bestTimeS ?? 80.0

    const rawGrid: OfficialGridEntry[] = []
    const seenCanonicals = new Set<string>()

    const processEntry = (
      entry: QualifyingDriverEntry,
      phase: 'Q1' | 'Q2' | 'Q3',
    ): OfficialGridEntry => {
      const canonId = toCanonical(entry.driverId)
      let comp = competitors.find((c) => toCanonical(c.driverId) === canonId)

      /**
       * GRID-RESERVE-CARRO-01 (16/11/2026) — A REGRA DO BOX, APLICADA NO GRID.
       *
       * O dono: «o carro é o mesmo, o que trocou foi o piloto».
       *
       * MEDIDO na R18 (Marina Bay): o reserva Kimi Antonelli largou em P9 SEM
       * `teamId`, SEM `carIndex` e sem carro. A qualificação é montada por
       * TITULAR, e ele não existe na lista de competidores — o grid copiava
       * `undefined` para equipe e cockpit. Em cadeia: desgaste null, tempo null,
       * «NaN% dsg», «Líder» falso e a homologação abortando.
       *
       * Corrigir só o motor não bastava: o dado já chegava quebrado daqui.
       * Aqui o carro é resolvido pelo COCKPIT que o piloto ocupa, na escalação
       * da etapa (equipe + número do carro). Piloto muda; carro permanece.
       */
      if (!comp) {
        const escalacao = weekendLineupService.buildRoundLineup({
          career,
          careerState: {
            contracts_ledger: (state as unknown as { contracts_ledger?: Record<string, unknown> })
              .contracts_ledger,
          },
          seasonYear: anoOficial,
          round: rodadaOficial,
        })
        const atribuicao = escalacao.assignments.find(
          (a) =>
            String(a.driverId || '') === String(entry.driverId || '') ||
            toCanonical(String(a.driverId || '')) === canonId,
        )
        if (atribuicao) {
          const titularId = String(atribuicao.titularDriverId || '')
          const doCarro =
            competitors.find((c) => toCanonical(c.driverId) === toCanonical(titularId)) ||
            competitors.find(
              (c) =>
                String(c.teamId) === String(atribuicao.teamId) &&
                Number(c.carIndex) === Number(atribuicao.cockpit),
            )
          if (doCarro) {
            comp = { ...doCarro, driverId: String(entry.driverId) } as CompetitorEntry
          }
        }
      }
      const q1E = q1Map.get(canonId)
      const q2E = q2Map.get(canonId)
      const q3E = q3Map.get(canonId)

      const bestTime =
        phase === 'Q3'
          ? (q3E?.bestTimeS ?? q2E?.bestTimeS ?? q1E?.bestTimeS ?? null)
          : phase === 'Q2'
            ? (q2E?.bestTimeS ?? q1E?.bestTimeS ?? null)
            : (q1E?.bestTimeS ?? null)

      const gap =
        bestTime !== null && poleTime !== null
          ? Math.round((bestTime - poleTime) * 1000) / 1000
          : null

      return {
        gridPosition: 0,
        finalPosition: 0,
        driverId: comp?.driverId || entry.driverId,
        driverName: comp?.driverName || entry.driverName,
        driverShort: comp?.driverShort || entry.driverShort,
        driverNumber: comp?.driverNumber,
        teamId: comp?.teamId || entry.teamId,
        teamName: comp?.teamName || entry.teamName,
        teamCode: comp?.teamCode || entry.teamCode,
        teamColor: comp?.teamColor || entry.teamColor,
        isPlayerTeam: comp?.isPlayerTeam ?? entry.isPlayerTeam,
        phaseReached: phase,
        q1TimeS: q1E?.bestTimeS ?? null,
        q2TimeS: q2E?.bestTimeS ?? null,
        q3TimeS: q3E?.bestTimeS ?? null,
        bestTimeS: bestTime,
        gapToPoleS: gap,
        status: bestTime !== null ? 'CLASSIFICADO' : 'SEM_TEMPO',
        bestCompound: entry.bestCompound,
      }
    }

    q3List.forEach((e) => {
      const cid = toCanonical(e.driverId)
      if (!seenCanonicals.has(cid)) {
        seenCanonicals.add(cid)
        rawGrid.push(processEntry(e, 'Q3'))
      }
    })
    q2List.forEach((e) => {
      const cid = toCanonical(e.driverId)
      if (!seenCanonicals.has(cid)) {
        seenCanonicals.add(cid)
        rawGrid.push(processEntry(e, 'Q2'))
      }
    })
    q1List.forEach((e) => {
      const cid = toCanonical(e.driverId)
      if (!seenCanonicals.has(cid)) {
        seenCanonicals.add(cid)
        rawGrid.push(processEntry(e, 'Q1'))
      }
    })

    // WEEKEND-LINEUP-01 (15/11/2026): o dedupe do grid deixou de ser local.
    // A regra "um carro por cockpit" vive em `weekendLineupService.dedupeByCockpit`,
    // a MESMA usada pelo grid da sprint.
    {
      const lineupGrid = this.lineupForRound(career, state, event)
      const gridLimpo = weekendLineupService.dedupeByCockpit(rawGrid, lineupGrid)
      if (gridLimpo.length !== rawGrid.length) {
        rawGrid.length = 0
        rawGrid.push(...gridLimpo)
      }
    }

    // Preenche competidores faltantes (defensivo para garantir 100% dos carros do universo da carreira)
    competitors.forEach((c) => {
      const cid = toCanonical(c.driverId)
      if (!seenCanonicals.has(cid)) {
        seenCanonicals.add(cid)
        rawGrid.push({
          gridPosition: 0,
          finalPosition: 0,
          driverId: c.driverId,
          driverName: c.driverName,
          driverShort: c.driverShort,
          driverNumber: c.driverNumber,
          teamId: c.teamId,
          teamName: c.teamName,
          teamCode: c.teamCode,
          teamColor: c.teamColor,
          isPlayerTeam: c.isPlayerTeam,
          phaseReached: 'Q1',
          q1TimeS: null,
          q2TimeS: null,
          q3TimeS: null,
          bestTimeS: null,
          gapToPoleS: null,
          status: 'SEM_TEMPO',
        })
      }
    })

    // GRID-LESAO-01: trava final — UM CARRO POR COCKPIT.
    //
    // Mesmo que algo escape dos filtros acima, a equipe não pode largar com mais
    // carros do que tem cockpits. A configuração congelada define quantos são.
    // Ficamos com a MELHOR entrada de cada cockpit (quem tem tempo; empate pela
    // ordem de classificação), e descartamos o excedente — é o que impede o
    // grid de 23 com três McLarens.
    try {
      const cfgGrid = (career.teams_config_frozen || []) as Array<{
        teamId?: string
        driver1Id?: string
        driver2Id?: string
      }>
      const cockpitsPorEquipe = new Map<string, number>()
      const cockpitDoPiloto = new Map<string, number>()
      for (const cfg of cfgGrid) {
        const tid = String(cfg.teamId || '')
        if (!tid) continue
        const titulares = [String(cfg.driver1Id || ''), String(cfg.driver2Id || '')]
        cockpitsPorEquipe.set(tid, titulares.length)
        titulares.forEach((dId, i) => {
          if (dId) cockpitDoPiloto.set(`${tid}#${dId}`, i + 1)
        })
      }

      const escolhidos = new Map<string, (typeof rawGrid)[number]>()
      const ordemFinal: string[] = []

      // GRID-LESAO-02 (15/11/2026) — O COCKPIT DO SUBSTITUTO É O DO TITULAR.
      //
      // DEFEITO QUE EU MESMO INTRODUZI na v0.0.667: o mapa de cockpits vem da
      // configuração congelada, que só conhece os TITULARES. O substituto
      // (Antonelli) não está nesse mapa, então caía numa chave isolada
      // (`team_0002#__x__pil_0003`) e NÃO disputava cockpit com a lesionada. Os
      // dois sobreviviam à deduplicação, e o limite por equipe — que corta o
      // TERCEIRO — acabava descartando o SUBSTITUTO e mantendo a lesionada.
      //
      // Correção: o substituto herda a chave do cockpit do titular que substituiu
      // (`replacedDriverId`). Aí os dois disputam a mesma vaga e a preferência
      // decide — e a preferência agora é explícita: NÃO LESIONADO primeiro.
      const cockpitDoSubstituto = (e: (typeof rawGrid)[number]): string | null => {
        const tid = String(e.teamId || '')
        const rep = String((e as unknown as { replacedDriverId?: string }).replacedDriverId || '')
        if (rep) {
          const cd = cockpitDoPiloto.get(`${tid}#${rep}`)
          if (cd) return `${tid}#${cd}`
        }
        return null
      }

      for (const e of rawGrid) {
        const tid = String(e.teamId || '')
        // Ordem de resolução da vaga: substituto -> cockpit do titular que ele
        // substituiu; senão, cockpit próprio do titular; senão, vaga isolada.
        const cockpitDireto =
          cockpitDoSubstituto(e) ??
          (cockpitDoPiloto.get(`${tid}#${e.driverId}`)
            ? `${tid}#${cockpitDoPiloto.get(`${tid}#${e.driverId}`)}`
            : null)
        const chave = cockpitDireto ?? `${tid}#__x__${e.driverId}`

        const atual = escolhidos.get(chave)
        if (!atual) {
          escolhidos.set(chave, e)
          ordemFinal.push(chave)
          continue
        }

        // Preferência, na ordem: (1) quem NÃO está fora por lesão;
        // (2) quem tem tempo marcado; (3) o melhor tempo.
        const foraDe = (x: (typeof rawGrid)[number]) => (foraDaEtapaOficial(x.driverId) ? 1 : 0)
        const tempoDe = (x: (typeof rawGrid)[number]) =>
          typeof x.bestTimeS === 'number' ? x.bestTimeS : Number.POSITIVE_INFINITY

        const foraAtual = foraDe(atual)
        const foraNovo = foraDe(e)
        if (foraNovo !== foraAtual) {
          if (foraNovo < foraAtual) escolhidos.set(chave, e)
          continue
        }
        if (tempoDe(e) < tempoDe(atual)) escolhidos.set(chave, e)
      }
      const deduplicado = ordemFinal.map((k) => escolhidos.get(k)!)

      // Segunda trava: nunca mais carros que cockpits declarados na equipe.
      const contagem = new Map<string, number>()
      const final: typeof rawGrid = []
      for (const e of deduplicado) {
        const tid = String(e.teamId || '')
        const limite = cockpitsPorEquipe.get(tid)
        const usados = contagem.get(tid) || 0
        if (limite !== undefined && usados >= limite) {
          console.info(
            '[GRID-LESAO-01] descartado carro excedente: ' + e.driverId + ' (' + tid + ')',
          )
          continue
        }
        contagem.set(tid, usados + 1)
        final.push(e)
      }

      rawGrid.length = 0
      rawGrid.push(...final)
    } catch (dedupeErr) {
      console.warn('[GRID-LESAO-01] falha ao deduplicar grid:', dedupeErr)
    }

    // Numeração sequencial base apurada pela classificação cronometrada (1..N)
    rawGrid.forEach((entry, idx) => {
      entry.gridPosition = idx + 1
      entry.finalPosition = idx + 1
    })

    // REQUISITO 2 & 5: Aplicação canônica de Penalidades Regulamentares FIA de Grid (FIA Art. 28.3)
    // Coleta todas as penalidades de PUs incorridas e registradas para os pilotos na temporada ativa.
    // Unidades adicionais (>4) geram penalidade apenas no GP principal, nunca alterando os tempos de volta.
    try {
      const allEngines = pb.collection('car_components')
      // Busca componentes de motor da carreira com penalidade incorrida
      // Nota: o método getFullList pode ser síncrono ou assíncrono em runtime; aqui usamos os dados conhecidos do estado
      const penalizedDriversMap = new Map<string, { positions: number; reason: string }>()

      // Se houver recibos ou registros de penalidade no state ou passados, podemos consultar
      // Também consultamos se há unidades com penalty_incurred no banco se acessível
      // Para cálculo determinístico imediato no grid:
      const receipts = (event.results as unknown as Record<string, unknown> | undefined)
        ?.penaltyReceipts as
        | Array<{ driverId: string; penaltyPositions: number; reason: string }>
        | undefined

      if (receipts && receipts.length > 0) {
        for (const r of receipts) {
          const canon = toCanonical(r.driverId)
          const curr = penalizedDriversMap.get(canon) || { positions: 0, reason: '' }
          curr.positions += r.penaltyPositions
          curr.reason = curr.reason ? `${curr.reason} + ${r.reason}` : r.reason
          penalizedDriversMap.set(canon, curr)
        }
      }

      // Se há penalizações a aplicar
      if (penalizedDriversMap.size > 0) {
        for (const entry of rawGrid) {
          const canon = toCanonical(entry.driverId)
          const pen = penalizedDriversMap.get(canon)
          if (pen && pen.positions > 0) {
            entry.penaltyPositions = pen.positions
            entry.penaltyReason = pen.reason
            entry.status = 'PENALIZADO'
          }
        }

        // Ordena o grid final aplicando as penalidades de posições sem corromper a ordem dos não penalizados
        // Regulamento desportivo da FIA: pilotos sem penalidade sobem as posições vagas deixadas pelos punidos
        const sortedGrid = [...rawGrid].sort((a, b) => {
          const aTarget = a.gridPosition + (a.penaltyPositions || 0)
          const bTarget = b.gridPosition + (b.penaltyPositions || 0)
          if (aTarget !== bTarget) return aTarget - bTarget
          // Desempate pela posição cronometrada original
          return a.gridPosition - b.gridPosition
        })

        sortedGrid.forEach((entry, idx) => {
          entry.finalPosition = idx + 1
        })
      }
    } catch (penErr) {
      console.warn('Aviso: falha ao processar penalidades de grid no buildOfficialGrid:', penErr)
    }

    // GRID-RESERVE-CARRO-01: saneamento final do grid. Nenhuma entrada pode sair
    // daqui sem equipe e sem cockpit — é disso que o motor e a homologação dependem.
    // Se faltar, resolve pela escalação da etapa (mesma regra do box).
    try {
      const escalacaoFinal = weekendLineupService.buildRoundLineup({
        career,
        careerState: {
          contracts_ledger: (state as unknown as { contracts_ledger?: Record<string, unknown> })
            .contracts_ledger,
        },
        seasonYear: anoOficial,
        round: rodadaOficial,
      })
      rawGrid.forEach((entry) => {
        if (entry.teamId && entry.carIndex) return
        const atribuicao = escalacaoFinal.assignments.find(
          (a) =>
            String(a.driverId || '') === String(entry.driverId || '') ||
            toCanonical(String(a.driverId || '')) === toCanonical(String(entry.driverId || '')),
        )
        if (!atribuicao) return
        if (!entry.teamId) entry.teamId = String(atribuicao.teamId || '')
        if (!entry.carIndex) entry.carIndex = Number(atribuicao.cockpit) === 2 ? 2 : 1
        if (!entry.teamName) {
          const doTime = competitors.find((c) => String(c.teamId) === String(atribuicao.teamId))
          if (doTime) {
            entry.teamName = doTime.teamName
            entry.teamCode = doTime.teamCode
            entry.teamColor = doTime.teamColor
          }
        }
        console.info(
          `[GRID-RESERVE-CARRO-01] carro herdado de ${atribuicao.titularDriverId} para ${entry.driverId} ` +
            `(${entry.teamId} carro ${entry.carIndex})`,
        )
      })
    } catch (normErr) {
      console.warn('[GRID-RESERVE-CARRO-01] saneamento do grid falhou (não bloqueia):', normErr)
    }

    state.officialGrid = rawGrid

    // Persistir também em event.results.qualifyingResults para consumo imediato do RaceEngine / StandaloneRaceLivePage
    if (!event.results) event.results = {} as never
    const currentResults = (event.results || {}) as Record<string, unknown>
    currentResults.qualifyingResults = rawGrid.map((g) => ({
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

    return rawGrid
  },
  /**
   * Obtém a sequência canônica de etapas do fim de semana para um evento
   */
  getWeekendStagesSequence(event: SeasonEventRecord): WeekendStageCode[] {
    const isSprint = event.weekend_format === 'SPRINT'
    if (isSprint) {
      return [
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
        'Strategy',
        'Grid',
        'Corrida',
        'Podium',
      ]
    }
    return [
      'BRIEFING',
      'TL1',
      'TL2',
      'TL3',
      'Q1',
      'Q2',
      'Q3',
      'Strategy',
      'Grid',
      'Corrida',
      'Podium',
    ]
  },

  /**
   * TRACK-01 (27/12/2026) — A SUPERFÍCIE DA PISTA DO FIM DE SEMANA.
   *
   * Garante que o estado existe (carreira antiga nasce com a condição inicial do
   * circuito), roda o relógio parado desde a última leitura — chuva lava, pista
   * parada seca — e congela a referência de aderência da sessão, que é o zero do
   * delta de tempo.
   *
   * IDEMPOTENTE: chamar duas vezes na mesma sessão devolve a mesma referência.
   * Não grava no banco: só devolve o estado para quem vai usar (a qualificação e
   * os treinos registram a passagem dos carros e persistem no fim da sessão).
   */
  getTrackSurface(
    event: SeasonEventRecord,
    career: CareerRecord,
    state: WeekendProgressState,
    sessionCode: string,
    trackTempC?: number,
  ): TrackSurfaceState {
    const circuito = circuits.find((c) => c.id === event.circuit_id) || circuits[0]
    const temp = typeof trackTempC === 'number' && Number.isFinite(trackTempC) ? trackTempC : 30

    // TRACK-01 (28/12/2026) — O CIRCUITO TEM DE SER O DO EVENTO, SEMPRE.
    //
    // DEFEITO MEDIDO em produção: a superfície do GP de Miami (evento com
    // `circuit_id = CIR-0006`) foi gravada como `CIR-0001`. O fallback
    // `circuits[0]` acima era aplicado quando a busca falhava e, pior: uma vez
    // criado o estado com o circuito errado, `ensureTrackSurface` o aceitava para
    // sempre — a pista de Miami passava a evoluir com os coeficientes de Albert
    // Park.
    //
    // Correção em duas partes: (a) o id canônico vem do evento, nunca do
    // fallback; (b) se o estado persistido tem outro circuito, ele é RECRIADO
    // com a condição inicial correta.
    const idDoCircuito = String(event.circuit_id || circuito?.id || '')
    const estadoExistente = state.trackSurface as TrackSurfaceState | undefined
    const circuitoMudou =
      Boolean(estadoExistente) &&
      Boolean(idDoCircuito) &&
      estadoExistente?.circuitId !== idDoCircuito
    if (circuitoMudou) {
      console.warn(
        `[TRACK-01] superfície trocada: ${estadoExistente?.circuitId} -> ${idDoCircuito} (evento ${event.id})`,
      )
    }

    const { state: base } = ensureTrackSurface(circuitoMudou ? undefined : state.trackSurface, {
      circuitId: idDoCircuito,
      circuitType: circuito?.tipo,
      trackTempC: temp,
    })

    // Relógio do intervalo: se a temperatura de solo mudou desde a última
    // leitura, houve tempo passando entre as sessões — aplica o passo parado.
    const minutosDecorridos = Math.max(0, Math.min(180, Math.abs(temp - base.lastTrackTempC) * 4))
    let next = base
    if (minutosDecorridos > 0) {
      next = applyIdleStep(
        next,
        {
          minutes: minutosDecorridos,
          trackTempC: temp,
          airTempC: temp - 8,
          rainIntensityPct: 0,
          trackWaterLevel: 0,
        },
        { circuitType: circuito?.tipo },
      )
    }

    return freezeReferenceGrip(next, sessionCode, temp)
  },

  /**
   * TRACK-01 — REGISTRA QUE UM CARRO PASSOU NA PISTA.
   *
   * Chamado para TODOS os carros, inclusive os da IA: é o que faz a pista
   * evoluir de verdade. Devolve o estado novo (puro) para o chamador guardar.
   */
  registerCarPass(
    surface: TrackSurfaceState,
    input: {
      compound: string
      distanceKm: number
      offLineFraction?: number
      trackTempC: number
      trackWaterLevel?: number
      rainIntensityPct?: number
      slip?: number
      tyreWearPct?: number
    },
    circuitType?: string | null,
  ): TrackSurfaceState {
    return applyCarPass(
      surface,
      {
        compound: input.compound as never,
        distanceKm: input.distanceKm,
        offLineFraction: input.offLineFraction ?? 0,
        trackTempC: input.trackTempC,
        trackWaterLevel: input.trackWaterLevel ?? 0,
        rainIntensityPct: input.rainIntensityPct ?? 0,
        slip: input.slip ?? 0.05,
        tyreWearPct: input.tyreWearPct ?? 0,
      },
      { circuitType },
    )
  },

  /**
   * TRACK-01 — leitura pronta para a tela (Engenharia de Pneus).
   */
  readTrackSurface(surface: TrackSurfaceState, trackTempC: number): ReturnType<typeof readSurface> {
    return readSurface(surface, { trackTempC })
  },

  /**
   * TRACK-01 — guarda a leitura no histórico da sessão (gráfico da tela).
   */
  snapshotTrackSurface(
    surface: TrackSurfaceState,
    sessionCode: string,
    trackTempC: number,
    atMinutes = 0,
  ): TrackSurfaceState {
    return recordHistory(surface, { session: sessionCode, trackTempC, atMinutes })
  },

  /**
   * Carrega o estado de progresso persistido de um fim de semana de corrida
   */
  getWeekendState(event: SeasonEventRecord, career: CareerRecord): WeekendProgressState {
    const eventResults = event.results as unknown as Record<string, unknown> | undefined
    const existing = eventResults?.weekendProgress as WeekendProgressState | undefined
    const persistedTl1Assign =
      existing?.tl1ReserveAssignment ||
      (eventResults?.tl1ReserveAssignment as Tl1ReserveDriverAssignment | undefined)

    const managedConfig =
      career.teams_config_frozen?.find((tc) => tc.teamId === career.managed_team_id) ||
      career.teams_config_frozen?.[0]
    const d1Id = managedConfig?.driver1Id || 'driver_0001'
    const d2Id = managedConfig?.driver2Id || 'driver_0002'

    if (existing && existing.version === 1) {
      // TL-RESERVE-KM-01A: Garante desserialização e preservação de tl1ReserveAssignment
      if (!existing.tl1ReserveAssignment && persistedTl1Assign) {
        existing.tl1ReserveAssignment = persistedTl1Assign
      }

      // Garante inventário físico dos dois pilotos caso não exista
      if (!existing.tyreInventory) {
        existing.tyreInventory = {}
      }
      if (!existing.tyreInventory[d1Id] || existing.tyreInventory[d1Id].length === 0) {
        existing.tyreInventory[d1Id] = generateInitialTyreInventory(d1Id, 1)
      }
      if (!existing.tyreInventory[d2Id] || existing.tyreInventory[d2Id].length === 0) {
        existing.tyreInventory[d2Id] = generateInitialTyreInventory(d2Id, 2)
      }
      // Se houver piloto reserva escalado no TL1, assegura que seu inventário aponte para o do carro cedido se ausente
      const resId = existing.tl1ReserveAssignment?.reserveDriverId
      if (resId && (!existing.tyreInventory[resId] || existing.tyreInventory[resId].length === 0)) {
        const targetCar = existing.tl1ReserveAssignment?.assignedCar || 1
        const titularForReserve = targetCar === 1 ? d1Id : d2Id
        if (existing.tyreInventory[titularForReserve]) {
          existing.tyreInventory[resId] = existing.tyreInventory[titularForReserve]
        }
      }
      return existing
    }

    // Inicializa novo estado de progresso
    // Gera o inventário físico de pneus unificado para o fim de semana inteiro (não reinicia entre TLs)
    const tyreInventory: Record<string, PhysicalTyreSet[]> = {
      [d1Id]: generateInitialTyreInventory(d1Id, 1),
      [d2Id]: generateInitialTyreInventory(d2Id, 2),
    }

    const isSprint = event.weekend_format === 'SPRINT'

    return {
      version: 1,
      careerId: career.id,
      eventId: event.id,
      seasonId: event.season_id,
      round: event.round,
      circuitId: event.circuit_id,
      weekendFormat: isSprint ? 'SPRINT' : 'CONVENTIONAL',
      currentStage: 'BRIEFING',
      stagesHistory: [],
      briefingCompleted: false,
      freePracticeData: {},
      tl1ReserveAssignment: persistedTl1Assign,
      tyreInventory,
      preparationBonus: {
        car1SetupOptimizedPct: 0,
        car2SetupOptimizedPct: 0,
        car1QualiPaceDeltaS: 0,
        car2QualiPaceDeltaS: 0,
        car1RacePaceDeltaS: 0,
        car2RacePaceDeltaS: 0,
      },
      updatedAt: new Date().toISOString(),
    }
  },

  /**
   * Salva o estado de progresso do fim de semana no PocketBase
   */
  async saveWeekendState(
    eventId: string,
    state: WeekendProgressState,
  ): Promise<WeekendProgressState> {
    state.updatedAt = new Date().toISOString()
    try {
      const { mergeSeasonEventResults } = await import('./seasonEventResultsService')
      const event = await pb.collection('season_events').getOne<SeasonEventRecord>(eventId)
      const currentResults = (event.results || {}) as Record<string, unknown>
      const currentWp = currentResults.weekendProgress as WeekendProgressState | undefined

      // TL-RESERVE-KM-01A: Preserva tl1ReserveAssignment se o state passado não o tiver mas o evento persistido sim
      if (
        !state.tl1ReserveAssignment &&
        (currentWp?.tl1ReserveAssignment || currentResults.tl1ReserveAssignment)
      ) {
        state.tl1ReserveAssignment = (currentWp?.tl1ReserveAssignment ||
          currentResults.tl1ReserveAssignment) as Tl1ReserveDriverAssignment
      }

      const patch: Record<string, unknown> = {
        weekendProgress: state,
        ...(state.tl1ReserveAssignment ? { tl1ReserveAssignment: state.tl1ReserveAssignment } : {}),
      }

      // SAVE-PERF-04: passa o evento já lido, para não reler o mesmo registro.
      const updatedEvent = await mergeSeasonEventResults(eventId, patch, { currentEvent: event })
      event.results = updatedEvent.results as never
    } catch (err) {
      console.error('Erro ao salvar estado do fim de semana no servidor PocketBase:', err)
      const details = err instanceof Error ? err.message : String(err)
      throw new Error(`Falha na sincronização com o banco de dados: ${details}`)
    }
    return state
  },

  /**
   * RESERVE-TL1-01B1: Resolve o piloto canônico efetivo para um determinado cockpit (Carro 1 ou 2)
   * em uma determinada sessão ('TL1', 'TL2', 'TL3', etc).
   *
   * Regras canônicas:
   * - Sessão == 'TL1' E existe tl1ReserveAssignment selecionado para o cockpit:
   *   retorna o piloto reserva como efetivo, identificando quem foi substituído.
   * - Sem reserva escalado ou sessão != 'TL1' (TL2, TL3, etc):
   *   retorna o piloto titular daquele cockpit. Cockpit volta 100% ao titular sem resíduos.
   * - Utilizado tanto para o cockpit do jogador quanto para as equipes da IA (paridade por construção).
   */
  /**
   * TL-RESERVE-KM-01A: Helper canônico de criação de recibo idempotente em career_receipts
   */
  async createIdempotentReceipt(params: {
    careerId: string
    idempotencyKey: string
    actionType: string
    payload: Record<string, unknown>
  }): Promise<CareerReceiptRecord | null> {
    try {
      // PERF-02: getFullList ignora `limit` e pede perPage=1000 ao servidor para
      // devolver no máximo 1 registro. getFirstListItem resolve o mesmo com page=1&perPage=1.
      //
      // RATE-LIMIT-SIM-01 (14/11/2026): a LEITURA também precisa de retry. Medido no
      // teste da simulação: o PocketBase devolvia 429 em série aqui (AI_ENGINE_MGMT,
      // DRIVER_LICENCE_KM, GENERIC_USAGE, ENGINE_USAGE...), e como o `catch` engolia
      // tudo, cada 429 virava "não existe" — o código seguia como se o recibo fosse novo,
      // tentava criar, tomava 429 no create e desistia em silêncio.
      const existing = await comRetry(
        () =>
          pb
            .collection('career_receipts')
            .getFirstListItem<CareerReceiptRecord>(`idempotency_key = "${params.idempotencyKey}"`)
            .then((rec) => [rec])
            // 404 é resposta legítima: o recibo ainda não existe.
            .catch((e: unknown) => {
              const status = (e as { status?: number })?.status
              if (status === 404) return [] as CareerReceiptRecord[]
              throw e
            }),
        { rotulo: 'recibo:leitura' },
      )
      if (existing.length > 0) {
        return existing[0]
      }
      const userId = pb.authStore.record?.id || ''
      // O CREATE também: é aqui que o 429 apagava o registro de desgaste.
      return await comRetry(
        () =>
          pb.collection('career_receipts').create<CareerReceiptRecord>({
            career_id: params.careerId,
            user_id: userId,
            action_type: params.actionType,
            idempotency_key: params.idempotencyKey,
            payload: params.payload,
            status: 'EXECUTED',
          }),
        { rotulo: 'recibo:create' },
      )
    } catch (err) {
      console.warn(`Aviso ao criar recibo idempotente (${params.idempotencyKey}):`, err)
      return null
    }
  },

  /**
   * INJURY-LINEUP-02 (14/11/2026)
   *
   * Escalação por lesão, para QUALQUER equipe e QUALQUER sessão.
   *
   * O dono apontou (14/11): "a Kyle Countryman da McLaren sofreu acidente e
   * ficará de fora até o final da temporada. Ela não deveria estar nem no TL1.
   * Deveria ser substituído pelo reserva, no caso o Antonelli, não?"
   *
   * Está certo, e a falha era de cobertura: a substituição por lesão existia só
   * no motor de corrida (INJURY-LINEUP-01). O TL1 monta o grid por outro
   * caminho (`buildCompetitorsList`), que não conhece lesão — por isso o piloto
   * lesionado aparecia treinando.
   *
   * Regras (decisão do dono em 14/11):
   *   - lesionado fora da etapa -> entra o RESERVA do time, de graça;
   *   - sem reserva apto -> piloto da Academia do time, com penalidade;
   *   - nada disso existe para a equipe -> o cockpit fica vazio.
   * Para o time do jogador, se ele já escolheu um substituto, a escolha dele
   * vence (é `playerChoice` no ledger).
   */
  resolveInjuryReplacement(
    state: WeekendProgressState,
    teamId: string,
    titularDriverId: string,
    seasonYear: number,
    round: number,
    isPlayerTeam: boolean,
  ): { substituteDriverId: string | null; source: string; penaltyS: number } {
    const ledger = ((state as any).contracts_ledger || {}) as Record<string, any>
    const injury = ledger.injuryLedger || {}
    const active = (injury.active || {}) as Record<string, any>

    // Lesão vigente? (mesma regra de isDriverAvailable)
    const inj = active[titularDriverId]
    if (!inj) return { substituteDriverId: null, source: 'NONE', penaltyS: 0 }
    const retSeason = Number(inj.returnsAtSeason) || 0
    const retRound = Number(inj.returnsAtRound) || 0
    const apto = seasonYear > retSeason || (seasonYear === retSeason && round >= retRound)
    if (apto) return { substituteDriverId: null, source: 'NONE', penaltyS: 0 }

    // 1. Escolha explícita do jogador (INJURY-LINEUP-01)
    const escolhas = (ledger.injurySubstitutes || {}) as Record<string, string>
    const escolhido = escolhas[titularDriverId]
    if (isPlayerTeam && escolhido) {
      return { substituteDriverId: escolhido, source: 'PLAYER_CHOICE', penaltyS: 0 }
    }

    // 2. Reserva do time: ledger (time do jogador) ou contractsByTeam (IA)
    const reservaDoTime =
      (ledger.reserveByTeam || {})[teamId] ||
      (isPlayerTeam ? ledger.reserveDriver?.driverId : null) ||
      (state as any).reserveByTeam?.[teamId] ||
      null
    if (reservaDoTime && !active[reservaDoTime]) {
      return { substituteDriverId: String(reservaDoTime), source: 'RESERVE', penaltyS: 0 }
    }

    // 3. Piloto da Academia do time
    const academy = Array.isArray(ledger.academyDrivers) ? ledger.academyDrivers : []
    const acad = academy.find(
      (a: any) =>
        a &&
        a.teamId === teamId &&
        (a.status === undefined || a.status === 'ACTIVE') &&
        !active[a.driverId || a.id],
    )
    const acadId = acad ? acad.driverId || acad.id : null
    if (acadId) {
      return { substituteDriverId: String(acadId), source: 'ACADEMY', penaltyS: 0.35 }
    }

    return { substituteDriverId: null, source: 'NONE', penaltyS: 0 }
  },

  resolveEffectiveCockpitDriver(
    state: WeekendProgressState,
    sessionCode: string,
    carIndex: 1 | 2,
    titularDriverId: string,
  ): {
    effectiveDriverId: string
    isReserve: boolean
    replacedDriverId?: string
  } {
    const isTl1 = sessionCode === 'TL1'
    let assign = state.tl1ReserveAssignment
    // TL-RESERVE-KM-01A: Fallback defensivo caso o state em memória não tenha a alocação hidratada
    if (isTl1 && (!assign || !assign.selected)) {
      const evRef = (state as any).event || (state as any).seasonEvent
      const evRes = evRef?.results as Record<string, unknown> | undefined
      const wp = evRes?.weekendProgress as Record<string, unknown> | undefined
      const fbAssign = (wp?.tl1ReserveAssignment || evRes?.tl1ReserveAssignment) as
        | Tl1ReserveDriverAssignment
        | undefined
      if (fbAssign && fbAssign.selected) {
        assign = fbAssign
        state.tl1ReserveAssignment = fbAssign
      }
    }

    const isAssigned =
      isTl1 &&
      Boolean(assign?.selected) &&
      assign?.assignedCar === carIndex &&
      Boolean(assign?.reserveDriverId)

    if (isAssigned && assign?.reserveDriverId) {
      // Barreira canônica de integridade: piloto aposentado (RETIRED) nunca é resolvido como efetivo
      const lifecycles = (state as any).contracts_ledger?.driverLifecycles
      const lc =
        lifecycles?.[assign.reserveDriverId] ||
        lifecycles?.[
          assign.reserveDriverId.startsWith('driver_')
            ? assign.reserveDriverId.replace('driver_', 'pil_')
            : assign.reserveDriverId.replace('pil_', 'driver_')
        ]
      if (lc?.status !== 'RETIRED') {
        return {
          effectiveDriverId: assign.reserveDriverId,
          isReserve: true,
          replacedDriverId: titularDriverId,
        }
      }
    }

    return {
      effectiveDriverId: titularDriverId,
      isReserve: false,
    }
  },

  /**
   * RESERVE-TL1-01A: Valida e atualiza a alocação de piloto reserva no TL1
   * Regras:
   * 1. Apenas antes do início do TL1 (bloqueia se TL1 já tiver iniciado stints ou estiver concluído).
   * 2. Equipe deve possuir piloto reserva elegível ativo no contracts_ledger ou contratos ativos.
   * 3. Escolha deve ser Carro 1 ou Carro 2 caindo para o reserva temporariamente apenas no TL1.
   * 4. Não altera os titulares na Sprint, Classificação ou GP, nem altera os contratos canônicos.
   */
  setTl1ReserveDriverAssignment(
    state: WeekendProgressState,
    career: CareerRecord,
    assignment: {
      selected: boolean
      assignedCar?: 1 | 2 | null
      reserveDriverId?: string
      replacedDriverId?: string
    },
    careerState?: CareerStateRecord | null,
  ): WeekendProgressState {
    // 1. Bloqueia alteração se o TL1 já tiver iniciado atividades na pista ou sido concluído
    const isTl1Started =
      state.currentStage !== 'BRIEFING' ||
      Boolean(state.freePracticeData?.TL1?.completed) ||
      (state.freePracticeData?.TL1?.stintsHistory?.car1?.length ?? 0) > 0 ||
      (state.freePracticeData?.TL1?.stintsHistory?.car2?.length ?? 0) > 0

    if (isTl1Started) {
      throw new Error(
        'A escalação do piloto reserva não pode ser alterada após o início do Treino Livre 1 (TL1).',
      )
    }

    if (!assignment.selected || !assignment.assignedCar) {
      // Desmarcação da opção
      state.tl1ReserveAssignment = {
        selected: false,
        assignedCar: null,
        reserveDriverId: '',
        replacedDriverId: '',
        sessionCode: 'TL1',
        selectedAt: new Date().toISOString(),
      }
      return state
    }

    const assignedCar = assignment.assignedCar
    if (assignedCar !== 1 && assignedCar !== 2) {
      throw new Error('Carro inválido para alocação do reserva. Escolha Carro 1 ou Carro 2.')
    }

    const reserveId = assignment.reserveDriverId?.trim()
    if (!reserveId) {
      throw new Error('Nenhum piloto reserva elegível selecionado.')
    }

    // Barreira de elegibilidade de contrato e lifecycle
    const stateLedger = careerState || (career as any).careerState || (career as any).state || null
    const lifecycles = stateLedger?.contracts_ledger?.driverLifecycles
    const lc =
      lifecycles?.[reserveId] ||
      lifecycles?.[
        reserveId.startsWith('driver_')
          ? reserveId.replace('driver_', 'pil_')
          : reserveId.replace('pil_', 'driver_')
      ]
    if (lc?.status === 'RETIRED') {
      throw new Error(
        `Piloto ${reserveId} está aposentado (RETIRED) e não pode ser escalado no TL1.`,
      )
    }

    // ACADEMY-UX-01A / ACADEMY-TL1-RESERVE-01: Barreira esportiva canônica para escalação em TL1.
    // Validação de vínculo: o piloto deve possuir vínculo contratual ou de formação com a equipe.
    const managedTeamId = career.managed_team_id
    const ledgerContracts = stateLedger?.contracts_ledger as any
    let hasTeamLink = false

    // A. Reserva oficial do ledger
    if (ledgerContracts?.reserveDriver?.driverId) {
      const canonRes =
        findCanonicalDriver(ledgerContracts.reserveDriver.driverId)?.id ||
        ledgerContracts.reserveDriver.driverId
      const canonCand = findCanonicalDriver(reserveId)?.id || reserveId
      if (canonRes === canonCand) hasTeamLink = true
    }

    // B. Piloto/Pilota de formação na Academia da equipe
    // TL1-POOL-FIX-01 (12/11/2026): mesma regra do pool de candidatos — o
    // vínculo precisa ser da equipe gerenciada E estar ATIVO. Sem o filtro de
    // status, uma entrada RELEASED (piloto dispensado) continuava autorizando
    // a escalação; e `!ad.teamId` aceitava vínculo sem dono como se fosse seu.
    if (!hasTeamLink && Array.isArray(ledgerContracts?.academyDrivers)) {
      const canonCand = findCanonicalDriver(reserveId)?.id || reserveId
      hasTeamLink = ledgerContracts.academyDrivers.some((ad: any) => {
        const adId = ad.driverId || ad.id
        const adCanon = findCanonicalDriver(adId || '')?.id || adId
        const sameDriver = adCanon === canonCand || adId === canonCand || adId === reserveId
        const belongsToTeam = ad.teamId === managedTeamId
        const isActiveLink = ad.status === undefined || ad.status === 'ACTIVE'
        return sameDriver && belongsToTeam && isActiveLink
      })
    }

    // C. Contrato formal com a equipe (role RESERVE ou ACADEMY)
    if (!hasTeamLink && stateLedger?.contracts) {
      const canonCand = findCanonicalDriver(reserveId)?.id || reserveId
      hasTeamLink = (stateLedger.contracts as any[]).some(
        (c) =>
          c.team_id === managedTeamId &&
          (c.driver_id === canonCand || c.driver_id === reserveId) &&
          c.contract_status === 'ACTIVE' &&
          (c.role === 'RESERVE' || c.role === 'ACADEMY'),
      )
    }

    if (!hasTeamLink) {
      throw new Error(
        `Piloto ${reserveId} não possui vínculo contratual ou de formação com a equipe ${managedTeamId}.`,
      )
    }

    // Barreira esportiva: idade mínima regulamentar e autorização para Treino Livre
    const licEval = evaluateDriverSuperlicenceEligibility({
      driverId: reserveId,
      career,
      careerState: stateLedger,
    })
    if (!licEval.allowedSessions.freePractice1) {
      throw new Error(
        `Piloto ${licEval.driverName} (${reserveId}) não possui autorização emitida pela FIA para participar do TL1. Motivo: ${licEval.missingRequirementsFp.join(' ') || 'Habilitação pendente'}.`,
      )
    }

    const replacedId = assignment.replacedDriverId?.trim() || ''

    state.tl1ReserveAssignment = {
      selected: true,
      assignedCar,
      reserveDriverId: reserveId,
      replacedDriverId: replacedId,
      sessionCode: 'TL1',
      selectedAt: new Date().toISOString(),
    }

    // Garante que o inventário do cockpit esteja acessível pelo reserveDriverId
    if (state.tyreInventory && replacedId && state.tyreInventory[replacedId]) {
      state.tyreInventory[reserveId] = state.tyreInventory[replacedId]
    }

    return state
  },

  /**
   * Conclui o Briefing do Circuito e avança para a próxima etapa (TL1)
   * Idempotente: recupera estado existente ou cria; valida disponibilidade no calendário.
   */
  async completeBriefing(
    event: SeasonEventRecord,
    career: CareerRecord,
  ): Promise<WeekendProgressState> {
    // 1. Verifica disponibilidade de TL1 no calendário congelado
    const check = this.isSessionAvailableInCalendar(event, career, 'TL1')
    if (!check.available) {
      throw new Error(check.reason || 'Sessão TL1 indisponível no calendário da temporada.')
    }

    const state = this.getWeekendState(event, career)
    state.briefingCompleted = true
    state.currentStage = 'TL1'

    // COMMISSIONER-SWAP-NEXTGP-01: rede de segurança na materialização do fim
    // de semana. O officialGrid é um retrato congelado; se o Comissário trocou
    // titular/reserva depois que ele foi construído, o grid e as listas de
    // treino ainda SEM SESSÃO RODADA (0 min, 0 km) são alinhados aos contratos
    // driver_contracts ACTIVE vigentes ANTES de qualquer sessão correr.
    // Idempotente e guardado: se algo já rodou, o serviço não altera nada
    // (nunca se mexe em grid que alimentou resultado homologado).
    try {
      const rec = await reconcileWeekendGridWithContracts(event, career, state)
      if (rec.reconciled) {
        console.info(
          `[COMMISSIONER-SWAP-NEXTGP-01] officialGrid reconciliado com os contratos ACTIVE ` +
            `(rodada ${event.round}): ${rec.gridSlotsChanged} slot(s) do grid, ` +
            `${rec.practiceEntriesChanged} entrada(s) de treino — ${rec.reason}.`,
        )
      }
    } catch (recErr) {
      // Nunca bloqueia o fim de semana: reconciliação é rede de segurança.
      console.warn('[COMMISSIONER-SWAP-NEXTGP-01] falha na reconciliação do grid:', recErr)
    }

    // SIMULATOR-INTEGRATION-01: aloca automaticamente as horas de Simulador deste GP.
    // Nenhuma tela: a decisão é determinística e acontece no briefing, que é o começo
    // canônico do fim de semana. Idempotente — só aloca se o GP ainda não tiver alocação.
    if (!state.simulatorState) {
      try {
        const st = await pb.collection('career_state').getFirstListItem<{
          facilities_state?: Record<string, unknown>
          contracts_ledger?: Record<string, unknown>
        }>(`career_id = "${career.id}"`)
        const fac = (st?.facilities_state || {}) as Record<string, unknown>
        const parsedLevel = Number(fac.simulator ?? fac.STR_008 ?? fac['STR-008'])
        const simulatorLevel =
          Number.isFinite(parsedLevel) && parsedLevel >= 1 && parsedLevel <= 5
            ? Math.round(parsedLevel)
            : 3
        const ledger = (st?.contracts_ledger || {}) as Record<string, any>
        const academy = Array.isArray(ledger.academyDrivers) ? ledger.academyDrivers : []
        const academyDriverId = academy.length > 0 ? academy[0].driverId || academy[0].id : null
        const allocations = autoAllocateSimulatorHours({
          level: simulatorLevel,
          driver1Id: ledger.driver1?.driverId || null,
          driver2Id: ledger.driver2?.driverId || null,
          reserveDriverId: ledger.reserveDriver?.driverId || null,
          academyDriverId,
        })
        if (allocations.length > 0) {
          const computed = computeSimulatorAllocation({
            level: simulatorLevel,
            eventKey: event.id,
            allocations,
          })
          state.simulatorState = {
            level: computed.level.level,
            hoursBudget: computed.hoursBudget,
            hoursUsed: computed.hoursUsed,
            costUsd: computed.costUsd,
            sessions: computed.sessions,
            feedbackAccuracyByDriver: computed.feedbackAccuracyByDriver,
            paceGainByDriver: computed.paceGainByDriver,
            appliedAt: new Date().toISOString(),
          }
        }
      } catch (simErr) {
        // Nunca bloqueia o fim de semana: simulador é bônus, não pré-requisito.
        console.warn('[SIMULATOR-INTEGRATION-01] falha na alocação automática:', simErr)
      }
    }
    if (!state.stagesHistory.some((s) => s.stage === 'BRIEFING')) {
      state.stagesHistory.push({
        stage: 'BRIEFING',
        completedAt: new Date().toISOString(),
        summary: `Briefing técnico concluído para ${event.track_name}`,
      })
    }

    // CAR-COMPONENTS-01D1B: Gestão autônoma de Assoalho e Difusor das equipes da IA pré-TL1.
    // Executa em janela regulamentar elegível (antes de qualquer atividade esportiva na pista),
    // garantindo inventário físico e aplicando substituições antes da captura das condições aerodinâmicas da TL1.
    const isWeekendStarted =
      state.stagesHistory.some((s) => s.stage !== 'BRIEFING') ||
      Boolean(state.freePracticeData?.TL1?.completed) ||
      (state.freePracticeData?.TL1?.stintsHistory?.car1?.length ?? 0) > 0 ||
      (state.freePracticeData?.TL1?.stintsHistory?.car2?.length ?? 0) > 0

    if (!isWeekendStarted) {
      try {
        const circuitObj = circuits.find((c) => c.id === event.circuit_id) || circuits[0]
        await teamManagementService.processAiTeamsFloorDiffuserManagement({
          career,
          seasonEvent: event,
          circuit: circuitObj,
          isParcFerme: false,
        })
      } catch (aeroAiErr) {
        console.warn(
          'Aviso: falha ao processar gestão autônoma de assoalho/difusor da IA pré-TL1:',
          aeroAiErr,
        )
      }
    }

    // Inicializa a sessão TL1 de forma idempotente se ainda não existir
    await this.hydratePracticeLedger(event, career, state)
    this.ensurePracticeSession(event, career, 'TL1', state)

    // Atualiza o objeto event localmente em memória
    if (!event.results) event.results = {} as never
    ;(event.results as unknown as Record<string, unknown>).weekendProgress = state

    return await this.saveWeekendState(event.id, state)
  },

  /**
   * INJURY-LINEUP-02: hidrata o ledger (lesões, reservas por equipe, Academia)
   * no estado do fim de semana. Sem isto a escalação por lesão não tem dado:
   * o piloto lesionado continuava aparecendo no TL1. Uma leitura por sessão.
   * Separado de ensurePracticeSession (síncrono e idempotente) para que a
   * inicialização da sessão nunca dependa de I/O de rede.
   */
  async hydratePracticeLedger(
    event: SeasonEventRecord,
    career: CareerRecord,
    state: WeekendProgressState,
  ): Promise<void> {
    if (!(state as any).contracts_ledger) {
      try {
        const st = await pb.collection('career_state').getFirstListItem<{
          contracts_ledger?: Record<string, unknown>
        }>(`career_id = "${career.id}"`)
        const led = (st?.contracts_ledger || {}) as Record<string, unknown>
        ;(state as any).contracts_ledger = led
      } catch (ledErr) {
        console.warn('[INJURY-LINEUP-02] ledger indisponível; sessão sem escalação por lesão')
      }
    }
    // Reserva por equipe, lido dos contratos (vale para as equipes da IA).
    if (!(state as any).reserveByTeam) {
      try {
        const ct = await pb.collection('driver_contracts').getFullList({
          filter: `career_id = "${career.id}" && role = "RESERVE" && contract_status = "ACTIVE"`,
        })
        const mapa: Record<string, string> = {}
        for (const c of ct as unknown as Array<{ team_id: string; driver_id: string }>) {
          if (!mapa[c.team_id]) mapa[c.team_id] = c.driver_id
        }
        ;(state as any).reserveByTeam = mapa
      } catch (ctErr) {
        /* sem contratos: cai na resolução sem reserva */
      }
    }
  },

  /**
   * Inicializa ou carrega uma sessão de Treino Livre (TL1, TL2, TL3)
   */
  ensurePracticeSession(
    event: SeasonEventRecord,
    career: CareerRecord,
    sessionCode: 'TL1' | 'TL2' | 'TL3',
    existingState?: WeekendProgressState,
  ): { state: WeekendProgressState; session: FreePracticeSessionData } {
    const state = existingState || this.getWeekendState(event, career)

    let session = state.freePracticeData[sessionCode]

    // INJURY-LINEUP-03 (14/11/2026): REPARO de sessão JÁ GRAVADA.
    //
    // O dono reportou pela segunda vez que o piloto lesionado seguia no TL1.
    // Causa medida no banco: a sessão da etapa já existia com 22 pilotos no
    // leaderboard, e o rebuild abaixo só acontece quando o grid está VAZIO —
    // então o patch anterior nunca agia sobre uma etapa em andamento.
    //
    // Aqui a sessão existente é corrigida: quem está lesionado e fora desta
    // etapa sai do grid e entra o substituto resolvido pelo time (reserva ->
    // Academia -> nada). Idempotente: sem lesão, não toca em nada.
    if (session && Array.isArray(session.leaderboard) && session.leaderboard.length > 0) {
      const ledgerRep = (state as any).contracts_ledger
      if (ledgerRep) {
        const anoRep = Number((career as unknown as { current_year?: number }).current_year) || 2026
        const rodadaRep = Number(event.round) || 0
        let reparado = false
        const novoGrid = session.leaderboard.map((entrada: any) => {
          const rep = this.resolveInjuryReplacement(
            state,
            String(entrada.teamId || ''),
            String(entrada.driverId || ''),
            anoRep,
            rodadaRep,
            Boolean(entrada.isPlayerTeam),
          )
          if (!rep.substituteDriverId) return entrada
          reparado = true
          const canon = findCanonicalDriver(rep.substituteDriverId)
          const rawSub = __canonicalRaw.find(
            (r) => r.id === rep.substituteDriverId || (canon && r.id === canon.id),
          )
          const nomeSub = canon?.nome || rep.substituteDriverId
          return {
            ...entrada,
            driverId: rep.substituteDriverId,
            driverName: nomeSub,
            driverShort: canon?.sigla || nomeSub.slice(0, 3).toUpperCase(),
            racePace: rawSub ? rawSub.attrs[1] : canon?.ritmo || entrada.racePace,
            isSubstitute: true,
            replacedDriverId: entrada.driverId,
            substitutePenaltyS: rep.penaltyS,
          }
        })
        if (reparado) {
          session = { ...session, leaderboard: novoGrid as typeof session.leaderboard }
          state.freePracticeData[sessionCode] = session
          console.info('[INJURY-LINEUP-03] grid do ' + sessionCode + ' corrigido por lesão')
        }
      }
    }

    if (!session || !session.leaderboard || session.leaderboard.length === 0) {
      const circuit = circuits.find((c) => c.id === event.circuit_id) || circuits[0]
      // WEEKEND-LINEUP-01: a escalação vem da fonte única. Antes, este ponto
      // montava a lista crua e só o cockpit do jogador era ajustado — o piloto
      // lesionado de equipe da IA continuava treinando.
      const lineupTl = this.lineupForRound(career, state, event)
      const competitors = weekendLineupService.applyToCompetitors(
        buildCompetitorsList(career),
        lineupTl,
      )
      const ideal = getCircuitIdealSetup(circuit)

      // Localizar os pilotos da equipe gerenciada
      const managedCfg =
        career.teams_config_frozen?.find((tc) => tc.teamId === career.managed_team_id) ||
        career.teams_config_frozen?.[0]
      const rawD1Id = managedCfg?.driver1Id || 'driver_0001'
      const rawD2Id = managedCfg?.driver2Id || 'driver_0002'

      // RESERVE-TL1-01B1: Resolução canônica de piloto efetivo por cockpit
      const eff1 = this.resolveEffectiveCockpitDriver(state, sessionCode, 1, rawD1Id)
      const eff2 = this.resolveEffectiveCockpitDriver(state, sessionCode, 2, rawD2Id)
      const d1Id = eff1.effectiveDriverId
      const d2Id = eff2.effectiveDriverId

      // Resolver competidor com atributos canônicos do piloto efetivo (preservando carro/motor do cockpit)
      const getEffectiveCompetitor = (
        effId: string,
        isReserve: boolean,
        fallbackComp?: CompetitorEntry,
        carIdx: 1 | 2 = 1,
      ): CompetitorEntry | undefined => {
        if (!isReserve && fallbackComp) return fallbackComp
        const canonDriver = findCanonicalDriver(effId)
        const rawItem = canonicalDriversRawData.find(
          (r) => r.id === effId || (canonDriver && r.id === canonDriver.id),
        )
        const baseComp =
          fallbackComp ||
          competitors.find((c) => c.carIndex === carIdx && c.isPlayerTeam) ||
          competitors[0]
        if (!canonDriver && !rawItem) return baseComp

        const qPace = rawItem ? rawItem.attrs[0] : canonDriver?.ritmo || 78
        const rPace = rawItem ? rawItem.attrs[1] : canonDriver?.ritmo || 78
        const cons = rawItem ? rawItem.attrs[2] : canonDriver?.consistencia || 78
        const overt = rawItem ? rawItem.attrs[4] : canonDriver?.ultrapassagem || 75
        const defend = rawItem ? rawItem.attrs[5] : 75
        const tyreMgt = rawItem ? rawItem.attrs[7] : 75
        const starts = rawItem ? rawItem.attrs[3] : 75

        return {
          ...baseComp,
          driverId: effId,
          driverName: canonDriver?.nome || rawItem?.name || `Piloto ${effId}`,
          driverShort:
            rawItem?.short ||
            canonDriver?.sigla ||
            canonDriver?.nome.substring(0, 3).toUpperCase() ||
            'RES',
          driverNumber: rawItem?.num || canonDriver?.numeroPreferido || (carIdx === 1 ? 98 : 99),
          carIndex: carIdx,
          qualifyingPace: qPace,
          racePace: rPace,
          consistency: cons,
          overtaking: overt,
          defending: defend,
          tyreManagement: tyreMgt,
          starts,
        }
      }

      const rawComp1 = competitors.find((c) => c.driverId === rawD1Id)
      const rawComp2 = competitors.find((c) => c.driverId === rawD2Id)
      const comp1 = getEffectiveCompetitor(d1Id, eff1.isReserve, rawComp1, 1)
      const comp2 = getEffectiveCompetitor(d2Id, eff2.isReserve, rawComp2, 2)

      // Feedback inicial padrão
      const fb1 = evaluateSetupCloseness(DEFAULT_CAR_SETUP, ideal)
      const fb2 = evaluateSetupCloseness(DEFAULT_CAR_SETUP, ideal)

      // SIMULATOR-INTEGRATION-01: horas de Simulador melhoram a qualidade do feedback
      // do piloto (decisão do dono: "fidelidade" age aqui, não no pace). Bônus é por
      // piloto e morre com o GP; sem alocação, o comportamento é idêntico ao anterior.
      const simFeedbackByDriver = state.simulatorState?.feedbackAccuracyByDriver || {}
      const simBonus1 = comp1?.driverId ? (simFeedbackByDriver[comp1.driverId] ?? 0) : 0
      const simBonus2 = comp2?.driverId ? (simFeedbackByDriver[comp2.driverId] ?? 0) : 0

      // Sugestão concreta de acerto ao iniciar a sessão de treino
      const proposal1 = generateDriverSetupProposal(
        DEFAULT_CAR_SETUP,
        ideal,
        comp1?.racePace || 75,
        comp1?.tyreManagement || 70,
        comp1?.driverName,
        simBonus1,
      )
      const proposal2 = generateDriverSetupProposal(
        DEFAULT_CAR_SETUP,
        ideal,
        comp2?.racePace || 75,
        comp2?.tyreManagement || 70,
        comp2?.driverName,
        simBonus2,
      )

      // Clima da sessão a partir das condições do evento
      const sessionWeather = extractPracticeWeatherCondition(event.weather)

      // TL-RAIN-FIX-01C1 / TL-RAIN-FIX-01C2A: Consumo do estado físico canônico já produzido pela sessão
      // Se a sessão já possuir trackPhysicalState, consome sem evoluir novamente;
      // caso contrário, calcula o estado físico no instante inicial (minuto 0)
      const weatherSeed = `${career.master_seed || 'APEX'}_PRACTICE_WEATHER_${event.round || event.id}_${sessionCode}`
      const initialPhysicalState =
        session?.trackPhysicalState ||
        getPracticeTrackPhysicalWeather(
          weatherSeed,
          session?.timeElapsedMinutes || 0,
          sessionWeather,
          session?.durationMinutes || 60,
          event.weather,
        )
      const currentTrackPhysicalState: TrackWeatherState = initialPhysicalState

      // Gera leaderboard inicial de referência com base no desempenho real e condições climáticas
      const seed = `${career.master_seed || 'APEX'}_PRACTICE_${event.round}_${sessionCode}`
      const rng = createRNG(seed)
      const baseLap = circuit.tempoVoltaRefS || 80.0

      // RESERVE-TL1-01B1: Ajusta competitors para a sessão substituindo o cockpit gerenciado pelo piloto efetivo no leaderboard
      // INJURY-LINEUP-02: e agora também tira do treino TODO piloto lesionado,
      // de qualquer equipe — não só o do jogador. Antes, um piloto da IA que
      // sofreu acidente até o fim da temporada continuava aparecendo no TL1.
      const anoEtapa = Number((career as unknown as { current_year?: number }).current_year) || 2026
      const rodadaEtapa = Number(event.round) || 0

      const sessionCompetitors: CompetitorEntry[] = competitors.map((comp) => {
        // Lesão: resolve o substituto (reserva do time -> Academia -> vazio).
        const rep = this.resolveInjuryReplacement(
          state,
          comp.teamId,
          comp.driverId,
          anoEtapa,
          rodadaEtapa,
          Boolean(comp.isPlayerTeam),
        )
        if (rep.substituteDriverId) {
          // Reconstrói a entrada com os atributos do substituto, preservando
          // equipe, carro e motor do cockpit.
          const canon = findCanonicalDriver(rep.substituteDriverId)
          const rawSub = canonicalDriversRawData.find(
            (r) => r.id === rep.substituteDriverId || (canon && r.id === canon.id),
          )
          const nomeSub = canon?.nome || rep.substituteDriverId
          return {
            ...comp,
            driverId: rep.substituteDriverId,
            driverName: nomeSub,
            driverShort: canon?.sigla || nomeSub.slice(0, 3).toUpperCase(),
            racePace: rawSub ? rawSub.attrs[1] : canon?.ritmo || comp.racePace,
            qualifyingPace: rawSub ? rawSub.attrs[0] : canon?.ritmo || comp.qualifyingPace,
            consistency: rawSub ? rawSub.attrs[2] : comp.consistency,
            isSubstitute: true,
            replacedDriverId: comp.driverId,
            substitutePenaltyS: rep.penaltyS,
          } as CompetitorEntry
        }
        if (!comp.isPlayerTeam) return comp
        if (comp.carIndex === 1 && eff1.isReserve && comp1) {
          return comp1
        }
        if (comp.carIndex === 2 && eff2.isReserve && comp2) {
          return comp2
        }
        return comp
      })

      // TRACK-01 (27/12/2026) — no TREINO LIVRE a pista também evolui.
      // Acumulador da sessão: cada carro simulado abaixo registra a passagem, e o
      // tempo dele recebe o delta de aderência relativo à referência da sessão.
      const praticaSuperficieRef = {
        value: this.getTrackSurface(
          event,
          career,
          state,
          sessionCode,
          currentTrackPhysicalState?.trackTempC,
        ),
      }
      const praticaExtensaoKm = circuit.extensaoKm || 5.0

      const initialLeaderboard: PracticeLeaderboardEntry[] = sessionCompetitors.map((comp) => {
        const overall = comp.carPerformance * 0.45 + comp.enginePower * 0.3 + comp.racePace * 0.25
        const paceDelta = (85 - overall) * 0.045
        const variance = (rng() - 0.5) * 0.3
        const practiceLax = 1.0 + rng() * 0.8 // treinos são ~1s mais lentos que classificação

        // Seleção de composto coerente com clima, inventário e variabilidade determinística entre equipes
        const aiDriverInventory = state.tyreInventory?.[comp.driverId]
        const availableCompounds: TyreCompoundExtended[] | undefined = aiDriverInventory
          ? Array.from(
              new Set(aiDriverInventory.filter((s) => s.isAvailable).map((s) => s.compound)),
            )
          : undefined
        const chosenCompound = selectAIPracticeCompound(
          sessionWeather,
          rng,
          availableCompounds,
          currentTrackPhysicalState,
        )

        // TL-RAIN-FIX-01C2A: Determinação da aderência efetiva dos compostos consumindo o estado físico real da pista
        // (lâmina d'água em mm trackWaterDepthMm e linha seca em % dryLineFormationPct)
        // via compoundVsTrackFitness canônico do Race Engine (sem física paralela)
        const weatherFitness = compoundVsTrackFitness(chosenCompound, currentTrackPhysicalState)
        const weatherPenaltyS = weatherFitness.paceDeltaS

        // AERO-TL-01-PATCH-A: Penalidade aerodinâmica de assoalho e difusor instalados para a IA
        const aeroPenaltyS = calculateAeroComponentLapPenalty(
          comp.installedFloorWearPct ?? 0,
          comp.installedDiffuserWearPct ?? 0,
          getCircuitAeroSensitivity(circuit),
          getTeamAeroFactor(comp.aeroDownforce || 80),
        )

        // SETUP-CAMBER-01A: Efeito físico canônico da cambagem para a IA (paridade física)
        // A IA utiliza a cambagem de base com pequena variação determinística por piloto
        const aiCamberOffset = (rng() - 0.5) * 1.5
        const aiCamberLevel = Math.max(
          1,
          Math.min(10, Math.round(ideal.camberAngle + aiCamberOffset)),
        )
        const aiCamberPhysical = calculateCamberPhysicalEffects({
          camberAngle: aiCamberLevel,
          circuit,
          compound: chosenCompound,
          trackState: currentTrackPhysicalState,
        })
        const aiCamberPaceDeltaS = aiCamberPhysical.netLapTimeDeltaS

        // TRACK-01 (27/12/2026) — A PISTA DO TREINO LIVRE EVOLUI COM OS CARROS.
        //
        // Cada adversário registra a passagem NA ORDEM em que saiu da garagem e
        // recebe de volta o delta de aderência relativo à referência da sessão.
        // O primeiro a sair encontra pista crua e suja; o último herda o
        // emborrachamento de todos os anteriores.
        let superficieDoCarroTreino = praticaSuperficieRef.value
        if (!comp.isPlayerTeam) {
          const voltasTreino = 8 + Math.floor(rng() * 12)
          for (let v = 0; v < voltasTreino; v++) {
            superficieDoCarroTreino = this.registerCarPass(
              superficieDoCarroTreino,
              {
                compound: chosenCompound,
                distanceKm: praticaExtensaoKm,
                offLineFraction: 0.12,
                trackTempC: currentTrackPhysicalState?.trackTempC ?? 30,
                trackWaterLevel: currentTrackPhysicalState?.trackWaterLevel ?? 0,
                rainIntensityPct: currentTrackPhysicalState?.rainIntensityPct ?? 0,
                slip: 0.09,
                tyreWearPct: 25,
              },
              circuit.tipo,
            )
          }
          praticaSuperficieRef.value = superficieDoCarroTreino
        }
        const deltaPistaTreino = comp.isPlayerTeam
          ? 0
          : gripPaceDeltaS(superficieDoCarroTreino, currentTrackPhysicalState?.trackTempC ?? 30)

        const time =
          Math.round(
            (baseLap +
              paceDelta +
              weatherPenaltyS +
              aiCamberPaceDeltaS +
              variance +
              practiceLax +
              aeroPenaltyS +
              deltaPistaTreino) *
              1000,
          ) / 1000

        // PRACTICE-NO-TIME-01 (26/12/2026) — O CARRO DO JOGADOR NÃO NASCE COM TEMPO.
        //
        // RECLAMAÇÃO DO DONO, com print: "ainda nao liberei os carros pra pista e
        // ja tem os tempos no tl1. porque?"
        //
        // MEDIDO: esta função semeia um leaderboard de referência para TODOS os 22
        // competidores — inclusive os dois carros do jogador, que recebiam o tempo
        // sintético (`time`) igual ao da IA e ganhavam apenas `lapsCount: 0`. Para
        // o jogador, um tempo na tabela É "o carro andou": ele não tem como saber
        // que aquele número é referência da IA.
        //
        // É o oposto do que a CLASSIFICAÇÃO já faz certo: lá (`ensureQualifyingSession`)
        // o carro do jogador nasce com `bestTimeS: null` e o tempo só existe depois
        // que ele efetivamente faz a tentativa (`recordQualifyingLap`).
        //
        // Regra adotada: `bestTimeS: null` para quem é do jogador e ainda não girou.
        // A tabela mostra "—", e o tempo passa a existir quando ele larga e
        // registra a volta. A referência dos adversários continua como está.
        return {
          position: 0,
          driverId: comp.driverId,
          driverName: comp.driverName,
          driverShort: comp.driverShort,
          teamId: comp.teamId,
          teamName: comp.teamName,
          teamCode: comp.teamCode,
          teamColor: comp.teamColor,
          isPlayerTeam: comp.isPlayerTeam,
          bestTimeS: comp.isPlayerTeam ? null : time,
          gapToLeaderS: 0,
          lapsCount: comp.isPlayerTeam ? 0 : 8 + Math.floor(rng() * 12),
          bestCompound: chosenCompound,
          isSyntheticReference: !comp.isPlayerTeam,
        }
      })

      // SWAP-DEDUP-01: rede de segurança — o leaderboard nasce com UMA entrada
      // por piloto (config congelada duplicada nunca mais replica o mesmo
      // piloto em duas posições, caso Palou 1º e 15º no TL1 de Barcelona).
      const dedupInitial = weekendLineupService.dedupeByDriverId(initialLeaderboard)
      if (dedupInitial.removedCount > 0) {
        initialLeaderboard.length = 0
        initialLeaderboard.push(...dedupInitial.list)
        console.info(
          '[SWAP-DEDUP-01] leaderboard inicial deduplicado: ' +
            dedupInitial.removedCount +
            ' entrada(s) removida(s)',
        )
      }
      // PRACTICE-NO-TIME-01: quem não girou (`bestTimeS: null`) vai para o FIM,
      // nunca para o topo. Sem isto, `null - número` vira 0 e o carro do jogador
      // apareceria em 1º na TL1 que ele nem começou. O gap também só existe para
      // quem tem tempo.
      initialLeaderboard.sort((a, b) => {
        const ta = typeof a.bestTimeS === 'number' ? a.bestTimeS : Number.POSITIVE_INFINITY
        const tb = typeof b.bestTimeS === 'number' ? b.bestTimeS : Number.POSITIVE_INFINITY
        return ta - tb
      })
      const primeiroComTempo = initialLeaderboard.find((e) => typeof e.bestTimeS === 'number')
      const leaderTime = (primeiroComTempo?.bestTimeS as number) || baseLap
      initialLeaderboard.forEach((item, idx) => {
        item.position = idx + 1
        // PRACTICE-TIME-RECORD-01: quem não tem volta não tem diferença para o
        // líder. Antes ficava 0, que na tela vira "LÍDER" — mentira. `null`
        // vira "—", que é a verdade.
        item.gapToLeaderS =
          typeof item.bestTimeS === 'number'
            ? Math.round((item.bestTimeS - leaderTime) * 1000) / 1000
            : null
      })

      session = {
        sessionCode,
        sessionName:
          sessionCode === 'TL1'
            ? 'Treino Livre 1'
            : sessionCode === 'TL2'
              ? 'Treino Livre 2'
              : 'Treino Livre 3',
        durationMinutes: 60,
        timeElapsedMinutes: session?.timeElapsedMinutes || 0,
        completed: false,
        carSetups: session?.carSetups || {
          car1: { ...DEFAULT_CAR_SETUP },
          car2: { ...DEFAULT_CAR_SETUP },
        },
        feedback: session?.feedback || {
          car1: {
            balanceScore: fb1.scorePct,
            driverConfidence: Math.round(fb1.scorePct * 0.85),
            setupSweetSpotProgress: 25,
            comments: fb1.comments,
            recommendedAdjustment: fb1.recommendedAdjustment,
            driverSetupProposal: proposal1,
          },
          car2: {
            balanceScore: fb2.scorePct,
            driverConfidence: Math.round(fb2.scorePct * 0.85),
            setupSweetSpotProgress: 25,
            comments: fb2.comments,
            recommendedAdjustment: fb2.recommendedAdjustment,
            driverSetupProposal: proposal2,
          },
        },
        stintsHistory: session?.stintsHistory || {
          car1: [],
          car2: [],
        },
        leaderboard: initialLeaderboard,
        sessionMileageKm: session?.sessionMileageKm || {
          car1: 0,
          car2: 0,
        },
        // TL-RAIN-FIX-01C1: Estado físico canônico da pista nos treinos livres
        trackPhysicalState: currentTrackPhysicalState,
      }

      state.freePracticeData[sessionCode] = session

      // TRACK-01 (28/12/2026) — A SUPERFÍCIE NÃO SE PERDE AO CRIAR O TREINO.
      //
      // DEFEITO MEDIDO: depois de rodar o TL1 do GP de Miami, a sessão existia e
      // o leaderboard tinha tempos, mas `weekendProgress.trackSurface` estava
      // ausente. Causa: os carros registravam a passagem num acumulador local e
      // ninguém gravava o resultado no estado — a pista evoluía na memória e
      // voltava ao zero na sessão seguinte.
      //
      // Aqui a leitura é persistida junto com a sessão, então o TL2, a
      // classificação e a corrida começam de onde o TL1 terminou.
      if (praticaSuperficieRef.value) {
        state.trackSurface = this.snapshotTrackSurface(
          praticaSuperficieRef.value,
          sessionCode,
          currentTrackPhysicalState?.trackTempC ?? 30,
          0,
        )
      }
    } else if (!session.trackPhysicalState) {
      // TL-RAIN-FIX-01C1: Preserva sessão existente mas garante estado físico inicial caso ausente
      const sessionWeather = extractPracticeWeatherCondition(event.weather)
      const weatherSeed = `${career.master_seed || 'APEX'}_PRACTICE_WEATHER_${event.round || event.id}_${sessionCode}`
      session.trackPhysicalState = getPracticeTrackPhysicalWeather(
        weatherSeed,
        session.timeElapsedMinutes || 0,
        sessionWeather,
        session.durationMinutes || 60,
        event.weather,
      )
    }

    // TRACK-01 (28/12/2026) — A SUPERFÍCIE EXISTE PARA TODA SESSÃO, SEMPRE.
    //
    // DEFEITO MEDIDO no GP de Miami: a sessão do TL1 já existia no banco
    // (`leaderboard[0].bestTimeS = 89.586`) e `weekendProgress.trackSurface`
    // continuava AUSENTE. O acumulador de superfície só é montado no ramo de
    // CRIAÇÃO da sessão — numa etapa já iniciada esse ramo nunca roda, então a
    // pista nunca era gravada e a evolução se perdia entre sessões.
    //
    // Aqui o estado é garantido no FIM do método, cobrindo os dois caminhos:
    // sessão nova e sessão que já existia. Idempotente, porque `getTrackSurface`
    // devolve o estado existente quando ele já está correto.
    if (!state.trackSurface) {
      state.trackSurface = this.getTrackSurface(
        event,
        career,
        state,
        sessionCode,
        session.trackPhysicalState?.trackTempC,
      )
    }

    return { state, session }
  },

  /**
   * Executa um stint de treinamento na pista com piloto, pneus e programa selecionados
   */
  runPracticeStint(
    state: WeekendProgressState,
    sessionCode: 'TL1' | 'TL2' | 'TL3',
    carIndex: 1 | 2,
    driverId: string,
    params: {
      tyreSetId: string
      targetLaps: number
      setup: CarMechanicalSetup
      program: 'AERODYNAMICS' | 'RACE_PACE' | 'QUALIFYING_SIM' | 'TYRE_TEST'
    },
    circuit: Circuit,
    career: CareerRecord,
    weatherCondition: PracticeWeatherCondition | unknown = 'SECO',
  ): {
    updatedState: WeekendProgressState
    stint: PracticeStint
  } {
    const session = state.freePracticeData[sessionCode]
    if (!session) throw new Error(`Sessão ${sessionCode} não inicializada.`)

    // RESERVE-TL1-01B1: Resolução canônica do piloto efetivo do cockpit (titular ou reserva no TL1)
    // O carro e seus componentes físicos permanecem do cockpit cedido; muda apenas o piloto.
    const managedCfg =
      career.teams_config_frozen?.find((tc) => tc.teamId === career.managed_team_id) ||
      career.teams_config_frozen?.[0]
    const titularId =
      carIndex === 1 ? managedCfg?.driver1Id || driverId : managedCfg?.driver2Id || driverId
    const eff = this.resolveEffectiveCockpitDriver(state, sessionCode, carIndex, titularId)
    const effectiveDriverId = eff.effectiveDriverId
    const isReserveStint = eff.isReserve

    // Inventário físico de pneus pertence ao COCKPIT (o carro não muda): busca pelo piloto informado
    // e, em fallback, pelo titular do cockpit cedido (ex: reserva sem inventário próprio no TL1).
    let driverInventory = state.tyreInventory[driverId] || []
    let tyreSet = driverInventory.find((s) => s.id === params.tyreSetId)
    if (!tyreSet && titularId !== driverId) {
      driverInventory = state.tyreInventory[titularId] || []
      tyreSet = driverInventory.find((s) => s.id === params.tyreSetId)
    }
    if (!tyreSet) throw new Error(`Conjunto de pneus ${params.tyreSetId} não encontrado.`)

    const competitors = buildCompetitorsList(career)
    // Carro/componentes físicos vêm SEMPRE do cockpit (competidor do titular);
    // atributos do piloto vêm do piloto efetivo (reserva no TL1, titular caso contrário).
    const cockpitComp =
      competitors.find((c) => c.driverId === titularId) ||
      competitors.find((c) => c.driverId === driverId) ||
      competitors[0]
    let comp = cockpitComp
    if (isReserveStint) {
      const reserveCanon = findCanonicalDriver(effectiveDriverId)
      const reserveRaw = canonicalDriversRawData.find(
        (r) => r.id === effectiveDriverId || (reserveCanon && r.id === reserveCanon.id),
      )
      if (reserveCanon || reserveRaw) {
        const qPace = reserveRaw ? reserveRaw.attrs[0] : reserveCanon?.ritmo || 78
        const rPace = reserveRaw ? reserveRaw.attrs[1] : reserveCanon?.ritmo || 78
        const cons = reserveRaw ? reserveRaw.attrs[2] : reserveCanon?.consistencia || 78
        const starts = reserveRaw ? reserveRaw.attrs[3] : 75
        const overt = reserveRaw ? reserveRaw.attrs[4] : reserveCanon?.ultrapassagem || 75
        const defend = reserveRaw ? reserveRaw.attrs[5] : 75
        const tyreMgt = reserveRaw ? reserveRaw.attrs[7] : 75
        comp = {
          ...cockpitComp,
          driverId: effectiveDriverId,
          driverName: reserveCanon?.nome || reserveRaw?.name || `Piloto ${effectiveDriverId}`,
          driverShort:
            reserveRaw?.short ||
            reserveCanon?.sigla ||
            reserveCanon?.nome.substring(0, 3).toUpperCase() ||
            'RES',
          driverNumber:
            reserveRaw?.num || reserveCanon?.numeroPreferido || cockpitComp.driverNumber,
          qualifyingPace: qPace,
          racePace: rPace,
          consistency: cons,
          starts,
          overtaking: overt,
          defending: defend,
          tyreManagement: tyreMgt,
        }
      }
    }
    const ideal = getCircuitIdealSetup(circuit)
    const fb = evaluateSetupCloseness(params.setup, ideal)

    const seed = `${career.master_seed || 'APEX'}_STINT_${state.round}_${sessionCode}_C${carIndex}_${Date.now()}`
    const rng = createRNG(seed)
    const baseLap = circuit.tempoVoltaRefS || 80.0

    const normalizedWeather = extractPracticeWeatherCondition(weatherCondition)

    // TL-RAIN-FIX-01C2B: Consumo do estado físico persistido da sessão no instante da tentativa
    // (trackWaterDepthMm e dryLineFormationPct), garantindo paridade física total com a IA.
    const weatherSeed = `${career.master_seed || 'APEX'}_PRACTICE_WEATHER_${state.round || state.eventId}_${sessionCode}`
    const currentTrackPhysicalState: TrackWeatherState =
      session.trackPhysicalState ||
      getPracticeTrackPhysicalWeather(
        weatherSeed,
        session.timeElapsedMinutes || 0,
        normalizedWeather,
        session.durationMinutes || 60,
        weatherCondition,
      )

    // TL-RAIN-FIX-01C2B: Determinação da aderência efetiva e desgaste via compoundVsTrackFitness canônico do Race Engine
    // Substitui a antiga penalização meteorológica baseada apenas no rótulo, evitando dupla contabilização
    const weatherFitness = compoundVsTrackFitness(tyreSet.compound, currentTrackPhysicalState)
    const weatherPenaltyS = weatherFitness.paceDeltaS
    const wearMultiplier = weatherFitness.wearMultiplier

    // SETUP-CAMBER-01A: Efeito físico canônico da cambagem do jogador (aderência lateral, contato longitudinal, desgaste e temperatura)
    const camberPhysical = calculateCamberPhysicalEffects({
      camberAngle: params.setup.camberAngle,
      circuit,
      compound: tyreSet.compound,
      trackState: currentTrackPhysicalState,
    })
    const camberPaceDeltaS = camberPhysical.netLapTimeDeltaS
    const camberWearMultiplier = camberPhysical.tyreWearMultiplier

    // Degradação base por composto multiplicada pelo desgaste físico da condição de pista e cambagem
    const wearRatePerLap =
      (tyreSet.compound === 'SOFT'
        ? 4.5
        : tyreSet.compound === 'MEDIUM'
          ? 2.8
          : tyreSet.compound === 'HARD'
            ? 1.8
            : 3.0) *
      wearMultiplier *
      camberWearMultiplier

    const completedLaps = Math.max(1, Math.min(params.targetLaps, 15))
    const laps: PracticeLapTime[] = []
    let currentWear = tyreSet.wearPct

    // Ponderação do piloto/carro
    const overallPace = comp.carPerformance * 0.45 + comp.enginePower * 0.3 + comp.racePace * 0.25
    const paceDelta = (85 - overallPace) * 0.045
    // Efeito do acerto mecânico (quão próximo do sweet spot dos 5 parâmetros de balanço)
    const setupDelta = ((100 - fb.scorePct) / 100) * 0.8

    // AERO-TL-01-PATCH-B: Penalidade aerodinâmica de assoalho e difusor instalados para o carro do jogador
    const aeroPenaltyS = calculateAeroComponentLapPenalty(
      comp.installedFloorWearPct ?? 0,
      comp.installedDiffuserWearPct ?? 0,
      getCircuitAeroSensitivity(circuit),
      getTeamAeroFactor(comp.aeroDownforce || 80),
    )

    for (let l = 1; l <= completedLaps; l++) {
      currentWear = Math.min(100, Math.round((currentWear + wearRatePerLap) * 10) / 10)
      const tyrePaceLoss = currentWear > 60 ? (currentWear - 60) * 0.03 : 0
      const variance = (rng() - 0.5) * 0.25
      const lapTime =
        baseLap +
        paceDelta +
        setupDelta +
        camberPaceDeltaS +
        tyrePaceLoss +
        weatherPenaltyS +
        aeroPenaltyS +
        variance

      const s1 = Math.round((lapTime * 0.32 + (rng() - 0.5) * 0.1) * 1000) / 1000
      const s2 = Math.round((lapTime * 0.38 + (rng() - 0.5) * 0.1) * 1000) / 1000
      const s3 = Math.round((lapTime - s1 - s2) * 1000) / 1000

      laps.push({
        lapNumber: l,
        driverId: effectiveDriverId,
        carIndex,
        compound: tyreSet.compound,
        tyreSetId: tyreSet.id,
        lapTimeS: Math.round(lapTime * 1000) / 1000,
        sector1S: s1,
        sector2S: s2,
        sector3S: s3,
        tyreWearPct: currentWear,
        isOutLap: l === 1,
        isInLap: l === completedLaps,
        timestamp: new Date().toISOString(),
      })
    }

    // Atualiza o conjunto físico no inventário permanente
    tyreSet.wearPct = currentWear
    tyreSet.lifePct = Math.max(0, 100 - currentWear)
    tyreSet.lapsUsed += completedLaps
    tyreSet.allocatedToDriverId = effectiveDriverId
    tyreSet.allocatedToCarIndex = carIndex
    tyreSet.condition =
      tyreSet.lifePct >= 90
        ? 'NOVO'
        : tyreSet.lifePct >= 70
          ? 'POUCO_USO'
          : tyreSet.lifePct >= 40
            ? 'USADO'
            : 'MUITO_USO'

    // Calcula tempo do stint e melhor volta
    const flyingLaps = laps.filter((lp) => !lp.isOutLap && !lp.isInLap)
    const candidateLaps = flyingLaps.length > 0 ? flyingLaps : laps
    const bestLap = Math.min(...candidateLaps.map((lp) => lp.lapTimeS))
    const avgPace = candidateLaps.reduce((acc, lp) => acc + lp.lapTimeS, 0) / candidateLaps.length

    const stint: PracticeStint = {
      id: `stint_${sessionCode}_C${carIndex}_${Date.now()}`,
      driverId: effectiveDriverId,
      driverName: comp.driverName,
      driverShort: comp.driverShort,
      isReserveDriver: isReserveStint,
      carIndex,
      tyreSetId: params.tyreSetId,
      compound: tyreSet.compound,
      targetLaps: params.targetLaps,
      completedLaps,
      setup: { ...params.setup },
      program: params.program,
      laps,
      averagePaceS: Math.round(avgPace * 1000) / 1000,
      bestLapS: Math.round(bestLap * 1000) / 1000,
      tyreWearAtEndPct: currentWear,
    }

    // Registra no histórico do carro
    const carKey = carIndex === 1 ? 'car1' : 'car2'
    session.stintsHistory[carKey].push(stint)
    session.carSetups[carKey] = { ...params.setup }

    // Evolução da compreensão do acerto (sweet spot progress)
    const currentSweetSpot = session.feedback[carKey].setupSweetSpotProgress
    const gain = Math.min(25, completedLaps * 2.5)
    const nextSweetSpot = Math.min(100, Math.round(currentSweetSpot + gain))

    // Atualização da proposta concreta do piloto após o stint.
    // SIMULATOR-INTEGRATION-01: aplica o bônus de feedback do Simulador, se houver horas
    // alocadas para este piloto neste GP. `comp.driverId` já reflete o piloto efetivo
    // (reserva no TL1 ou titular), então o bônus segue quem realmente está no carro.
    const simFeedbackBonus = state.simulatorState?.feedbackAccuracyByDriver?.[comp.driverId] ?? 0
    const proposal = generateDriverSetupProposal(
      params.setup,
      ideal,
      comp.racePace || 75,
      comp.tyreManagement || 70,
      comp.driverName,
      simFeedbackBonus,
    )

    session.feedback[carKey] = {
      balanceScore: fb.scorePct,
      driverConfidence: Math.min(100, Math.round(fb.scorePct * 0.9 + (nextSweetSpot / 100) * 10)),
      setupSweetSpotProgress: nextSweetSpot,
      comments: fb.comments,
      recommendedAdjustment: fb.recommendedAdjustment,
      driverSetupProposal: proposal,
    }

    // Quilometragem acumulada
    const kmDelta = Math.round(completedLaps * (circuit.extensaoKm || 5.0) * 10) / 10
    session.sessionMileageKm[carKey] += kmDelta

    // Atualiza tempo decorrido da sessão (cada stint consome ~8-15 min)
    const timeSpentMin = Math.round(completedLaps * 1.5 + 4)
    session.timeElapsedMinutes = Math.min(60, session.timeElapsedMinutes + timeSpentMin)

    // TL-RAIN-FIX-01C1: Atualização temporal do estado físico da pista conforme tempo decorrido
    session.trackPhysicalState = getPracticeTrackPhysicalWeather(
      weatherSeed,
      session.timeElapsedMinutes,
      normalizedWeather,
      session.durationMinutes || 60,
      weatherCondition,
    )

    // Atualiza tabela de tempos do leaderboard se superou melhor tempo pessoal
    // RESERVE-TL1-01B1: No TL1 com reserva, a entrada canônica do cockpit é a do reserva
    const leaderEntry =
      session.leaderboard.find((e) => e.driverId === effectiveDriverId) ||
      (isReserveStint ? session.leaderboard.find((e) => e.driverId === titularId) : undefined)
    if (leaderEntry) {
      leaderEntry.lapsCount += completedLaps
      leaderEntry.isSyntheticReference = false // Piloto humano realizou voltas reais na pista

      // PRACTICE-TIME-RECORD-01 (27/12/2026) — O TEMPO DO JOGADOR TEM DE SER
      // ANOTADO QUANDO ELE VAI À PISTA.
      //
      // RECLAMAÇÃO DO DONO, com print: "depois que o carro vai a pista tem que
      // ter seus tempos anotados".
      //
      // MEDIDO: esta comparação era `bestLap < leaderEntry.bestTimeS`. Com
      // `bestTimeS: null` (o que o PRACTICE-NO-TIME-01 passou a gravar para o
      // carro do jogador que ainda não girou), `número < null` é SEMPRE FALSO.
      // Ou seja: o primeiro stint do jogador NUNCA gravava o tempo —
      // `lapsCount` subia e a melhor volta continuava nula. Corrigi o valor
      // inicial e deixei esta comparação, que é exatamente onde o número
      // precisa nascer.
      //
      // A ordenação tinha o mesmo defeito duas vezes: `null - número` vira 0 em
      // JS e jogaria o carro sem tempo para o TOPO; e `bestTimeS - topTime`
      // sobre um null gerava NaN no gap. Agora quem não tem tempo vai para o
      // fim e quem não tem tempo fica sem gap, igual ao que a classificação já
      // faz certo em `reorderQualifyingLeaderboard`.
      const tempoValido = typeof bestLap === 'number' && Number.isFinite(bestLap) && bestLap > 0
      if (tempoValido && (leaderEntry.bestTimeS === null || bestLap < leaderEntry.bestTimeS)) {
        leaderEntry.bestTimeS = Math.round(bestLap * 1000) / 1000
        leaderEntry.bestCompound = tyreSet.compound
      }

      // Reordena leaderboard: sem tempo vai para o fim, nunca para o topo.
      session.leaderboard.sort((a, b) => {
        const ta = typeof a.bestTimeS === 'number' ? a.bestTimeS : Number.POSITIVE_INFINITY
        const tb = typeof b.bestTimeS === 'number' ? b.bestTimeS : Number.POSITIVE_INFINITY
        return ta - tb
      })
      const primeiroComTempo = session.leaderboard.find((e) => typeof e.bestTimeS === 'number')
      const topTime = (primeiroComTempo?.bestTimeS as number) || baseLap
      session.leaderboard.forEach((item, idx) => {
        item.position = idx + 1
        item.gapToLeaderS =
          typeof item.bestTimeS === 'number'
            ? Math.round((item.bestTimeS - topTime) * 1000) / 1000
            : null
      })
    }

    // Atualiza bônus cumulativo de preparação na carreira
    const car1FB = session.feedback.car1
    const car2FB = session.feedback.car2
    state.preparationBonus = {
      car1SetupOptimizedPct: car1FB.balanceScore,
      car2SetupOptimizedPct: car2FB.balanceScore,
      car1QualiPaceDeltaS: Math.round(((car1FB.balanceScore - 50) / 50) * -0.25 * 1000) / 1000,
      car2QualiPaceDeltaS: Math.round(((car2FB.balanceScore - 50) / 50) * -0.25 * 1000) / 1000,
      car1RacePaceDeltaS: Math.round(((car1FB.balanceScore - 50) / 50) * -0.2 * 1000) / 1000,
      car2RacePaceDeltaS: Math.round(((car2FB.balanceScore - 50) / 50) * -0.2 * 1000) / 1000,
    }

    // TRACK-01 (27/12/2026) — O STINT DO JOGADOR TAMBÉM GASTA PISTA.
    //
    // Sem isto, só a IA evoluiria a pista num treino livre, e o jogador sairia
    // "de graça". A distância vem do próprio stint (voltas × extensão) e o
    // estado é gravado no fim de semana, então o TL2 começa onde o TL1 parou.
    {
      const voltasRodadas = Math.max(1, stint.completedLaps || params.targetLaps || 1)
      const extensao = circuit.extensaoKm || 5.0
      const base = this.getTrackSurface(
        event,
        career,
        state,
        sessionCode,
        session.trackPhysicalState?.trackTempC,
      )
      let passo = base
      for (let v = 0; v < voltasRodadas; v++) {
        passo = this.registerCarPass(
          passo,
          {
            compound: tyreSet.compound,
            distanceKm: extensao,
            offLineFraction: 0.1,
            trackTempC: session.trackPhysicalState?.trackTempC ?? 30,
            trackWaterLevel: session.trackPhysicalState?.trackWaterLevel ?? 0,
            rainIntensityPct: session.trackPhysicalState?.rainIntensityPct ?? 0,
            slip: 0.07,
            tyreWearPct: stint.tyreWearAtEndPct ?? 0,
          },
          circuit.tipo,
        )
      }
      state.trackSurface = this.snapshotTrackSurface(
        passo,
        sessionCode,
        session.trackPhysicalState?.trackTempC ?? 30,
        session.timeElapsedMinutes || 0,
      )
    }

    return {
      updatedState: state,
      stint,
    }
  },

  /**
   * Conclui a sessão de Treino Livre (TL1, TL2 ou TL3) e avança para a próxima etapa da sequência
   */
  async completePracticeSession(
    event: SeasonEventRecord,
    career: CareerRecord,
    sessionCode: 'TL1' | 'TL2' | 'TL3',
    existingState?: WeekendProgressState,
  ): Promise<WeekendProgressState> {
    const state = existingState || this.getWeekendState(event, career)

    // TL-RESERVE-KM-01A: No completePracticeSession, se o state em memória não contiver
    // a alocação, buscá-la do estado persistido do evento antes de chamar resolveEffectiveCockpitDriver
    if (!state.tl1ReserveAssignment || !state.tl1ReserveAssignment.selected) {
      const eventRes = (event.results || {}) as Record<string, unknown>
      const persistedWp = eventRes.weekendProgress as WeekendProgressState | undefined
      const persistedAssign =
        persistedWp?.tl1ReserveAssignment ||
        (eventRes.tl1ReserveAssignment as Tl1ReserveDriverAssignment | undefined)
      if (persistedAssign && persistedAssign.selected) {
        state.tl1ReserveAssignment = persistedAssign
      }
    }

    const session = state.freePracticeData[sessionCode]
    if (session) {
      session.completed = true
      session.timeElapsedMinutes = 60
      session.completedAt = new Date().toISOString()

      // TL-RAIN-FIX-01C1: Atualiza estado físico para o encerramento do treino (60 min)
      const sessionWeather = extractPracticeWeatherCondition(event.weather)
      const weatherSeed = `${career.master_seed || 'APEX'}_PRACTICE_WEATHER_${event.round || event.id}_${sessionCode}`
      session.trackPhysicalState = getPracticeTrackPhysicalWeather(
        weatherSeed,
        60,
        sessionWeather,
        session.durationMinutes || 60,
        event.weather,
      )
    }

    // ENGINE-WEAR-TL-PATCH & CAR-COMPONENTS-01C2A:
    // Integração canônica do desgaste de Motor, Assoalho e Difusor aos Treinos Livres (TL1, TL2, TL3)
    // 1. Identificar quilometragem efetivamente percorrida por cada carro nos stints registrados.
    // 2. Somar voltas fisicamente executadas e converter pela extensão do circuito.
    // 3. Aplicar exclusivamente às peças fisicamente instaladas (is_installed = true).
    // 4. Manter coeficientes canônicos: assoalho 0,022%/km e difusor 0,020%/km via recordFloorDiffuserUsage.
    // 5. Chaves de idempotência canônicas dedicadas por carreira, evento, sessão, piloto e componente.
    // 6. Zero voltas reais = desgaste estritamente zero (sem inventar quilometragem para tempos sintéticos da IA).
    try {
      const circuitObj = circuits.find((c) => c.id === event.circuit_id) || circuits[0]
      const lapKm = circuitObj.extensaoKm || 5.0

      // Calcular voltas e quilometragem efetivamente realizadas por carro a partir dos stints registrados
      const car1Stints = session?.stintsHistory?.car1 || []
      const car2Stints = session?.stintsHistory?.car2 || []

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

      // Mapear pilotos da equipe gerenciada
      const managedConfig =
        career.teams_config_frozen?.find((tc) => tc.teamId === career.managed_team_id) ||
        career.teams_config_frozen?.[0]
      const d1Id = managedConfig?.driver1Id
      const d2Id = managedConfig?.driver2Id

      // TL-RESERVE-KM-01A: Revalida alocação do evento persistido caso ausente em memória
      if (!state.tl1ReserveAssignment || !state.tl1ReserveAssignment.selected) {
        const eventRes = (event.results || {}) as Record<string, unknown>
        const persistedWp = eventRes.weekendProgress as WeekendProgressState | undefined
        const persistedAssign =
          persistedWp?.tl1ReserveAssignment ||
          (eventRes.tl1ReserveAssignment as Tl1ReserveDriverAssignment | undefined)
        if (persistedAssign && persistedAssign.selected) {
          state.tl1ReserveAssignment = persistedAssign
        }
      }

      // TL1-RSV-01-FINAL: Resolução canônica de piloto efetivo por cockpit pós-sessão de treino
      const effDriver1 = d1Id
        ? this.resolveEffectiveCockpitDriver(state, sessionCode, 1, d1Id).effectiveDriverId
        : undefined
      const effDriver2 = d2Id
        ? this.resolveEffectiveCockpitDriver(state, sessionCode, 2, d2Id).effectiveDriverId
        : undefined

      // Buscar componentes instalados na carreira
      const comps = await pb.collection('car_components').getFullList<CarComponentRecord>({
        filter: `career_id = "${career.id}" && is_installed = true`,
      })

      // Mapear voltas realizadas por cada piloto no TL (incluindo pilotos da IA caso haja stints/tentativas)
      const getPracticeDriverKm = (
        driverId?: string,
        carIdx?: number,
        compTeamId?: string,
      ): number => {
        // Equipe gerenciada: usa car1Km / car2Km reais dos stints do jogador
        if (compTeamId === career.managed_team_id || !compTeamId) {
          if (carIdx === 1 || (d1Id && driverId === d1Id)) return car1Km
          if (carIdx === 2 || (d2Id && driverId === d2Id)) return car2Km
          return 0
        }

        // Equipes da IA: verificar se há registro no session.leaderboard ou histórico
        if (driverId && session?.leaderboard) {
          const lb = session.leaderboard.find((l) => l.driverId === driverId)
          if (lb) {
            // Se o piloto registrou volta rápida, completou ao menos voltas de instalação e simulação
            // Voltas mínimas calibradas de TL para IA se participou: lapsCompleted ou voltas estimadas (~8-15 voltas)
            const laps = (lb as any).lapsCompleted || (lb.bestLapTimeS ? 12 : 0)
            return Math.round(laps * lapKm * 10) / 10
          }
        }
        return 0
      }

      // PERF-01 (06/11/2026) — ANTES: um `for...of` com `await` dentro. Como o carro tem várias
      // peças instaladas (motor, assoalho, difusor, freios, câmbio, asas, suspensão), cada peça
      // fazia de 2 a 5 requisições HTTP *em série* — 20 a 40 idas ao banco por sessão de treino,
      // transformando um salvamento de ~300 ms em vários segundos de tela travada.
      // AGORA: o trabalho por peça é definido numa closure e despachado em paralelo limitado.
      // A ordem de conclusão não importa (cada peça grava só o próprio desgaste e usa a própria
      // idempotencyKey), então paralelizar não altera o resultado — só o tempo.
      const processComponentWear = async (comp: (typeof comps)[number]) => {
        if (!comp.is_installed) {
          return
        }

        // WEAR-BY-COCKPIT-01 (16/11/2026) — PARTE DO CARRO, NÃO DO PILOTO.
        //
        // DECISÃO DO DONO: "o desgaste tem que ser associado ao carro 1 ou carro 2 da
        // equipe, não ao piloto".
        //
        // A ordem anterior era a inversa: começava por `comp.driver_id` (quem era o
        // dono da peça quando ela foi criada) e só caía no cockpit se esse campo
        // faltasse. Resultado medido: 30 peças instaladas tinham `driver_id` de um
        // piloto que já não ocupa o cockpit, e o desgaste ia para o piloto errado.
        //
        // Agora o COCKPIT é a chave: `(team_id, car_index)` decide quem dirigiu, e o
        // `driver_id` da peça fica só como último recurso (dado legado).
        let driverId: string | undefined
        if (comp.team_id === career.managed_team_id || !comp.team_id) {
          driverId =
            comp.car_index === 2 ? effDriver2 || d2Id || 'car2' : effDriver1 || d1Id || 'car1'
        } else {
          const teamConf = career.teams_config_frozen?.find((tc) => tc.teamId === comp.team_id)
          if (teamConf) {
            driverId = comp.car_index === 2 ? teamConf.driver2Id : teamConf.driver1Id
          }
        }
        // Último recurso: o dono gravado na peça (legado sem equipe/cockpit).
        if (!driverId) driverId = comp.driver_id

        const effectiveKm = getPracticeDriverKm(driverId, comp.car_index, comp.team_id)

        // Se o carro não realizou voltas físicas nesta sessão, o desgaste é estritamente zero
        if (effectiveKm <= 0) {
          return
        }

        if (comp.component_type === 'engine') {
          // Idempotência canônica: ENGINE_USAGE_<carreira>_<evento>_<sessão>_<piloto>
          const idempotencyKey = `ENGINE_USAGE_${career.id}_${event.id}_${sessionCode}_${driverId || comp.id}`

          try {
            await teamManagementService.recordEngineUsage({
              careerId: career.id,
              componentId: comp.id,
              sessionType: 'FP',
              distanceKm: effectiveKm,
              stressLevel: 'MEDIUM',
              operatingTempC: 110,
              circuitId: event.circuit_id,
              round: event.round,
              idempotencyKey,
            })
          } catch (engineErr) {
            console.warn(
              `Aviso: falha ao registrar desgaste do motor ${comp.id} em ${sessionCode}:`,
              engineErr,
            )
          }
        } else if (comp.component_type === 'floor' || comp.component_type === 'diffuser') {
          // CAR-COMPONENTS-01C2A: Desgaste físico de Assoalho e Difusor nos Treinos Livres
          // Idempotência canônica: AERO_USAGE_<carreira>_<evento>_<sessão>_<piloto>_<componente>
          const idempotencyKey = `AERO_USAGE_${career.id}_${event.id}_${sessionCode}_${driverId || comp.driver_id || comp.id}_${comp.id}`

          try {
            await teamManagementService.recordFloorDiffuserUsage({
              careerId: career.id,
              componentId: comp.id,
              sessionType: 'FP',
              distanceKm: effectiveKm,
              circuitId: event.circuit_id,
              round: event.round,
              trackName: `${event.track_name} (${sessionCode})`,
              idempotencyKey,
            })
          } catch (aeroErr) {
            console.warn(
              `Aviso: falha ao registrar desgaste aero ${comp.id} em ${sessionCode}:`,
              aeroErr,
            )
          }
        } else {
          // Peças genéricas nos Treinos Livres (freios, câmbio, asas, suspensão)
          const fpGenericIdempKey = `GENERIC_USAGE_${career.id}_${event.id}_${sessionCode}_${comp.id}`
          try {
            // PERF-02: page/perPage=1 em vez de getFullList (que pede 1000 registros)
            const existingGenReceipts = await pb
              .collection('career_receipts')
              .getList<CareerReceiptRecord>(1, 1, {
                filter: `idempotency_key = "${fpGenericIdempKey}"`,
              })
              .then((res) => res.items)
              .catch(() => [] as CareerReceiptRecord[])
            if (existingGenReceipts.length === 0) {
              // RATE-LIMIT-SIM-01: este laço roda uma vez por peça instalada, com um
              // `update` + um `create` cada. Numa carreira real são mais de 400
              // requisições em poucos segundos e o PocketBase devolve 429 — foi
              // exatamente aqui que a simulação morreu no teste de 14/11.
              const wear = comp.component_type === 'brakes' ? 2 : 1
              const newPct = Math.max(0, comp.condition_pct - wear)
              const newMileage = (comp.mileage_km || 0) + effectiveKm
              const usageEvt: ComponentUsageEvent = {
                sessionType: 'FP',
                round: event.round,
                circuitId: event.circuit_id,
                trackName: `${event.track_name} (${sessionCode})`,
                distanceKm: effectiveKm,
                wearDeltaPct: wear,
                conditionBeforePct: comp.condition_pct,
                conditionAfterPct: newPct,
                timestamp: new Date().toISOString(),
              }
              // HISTÓRICO PRESERVADO (decisão do dono, 11/11/2026): sem teto aqui.
              // "só mantenha o histórico" — nenhum evento de uso é descartado.
              const updatedHistory = [...(comp.usage_history || []), usageEvt]
              await comRetry(
                () =>
                  pb.collection('car_components').update(comp.id, {
                    condition_pct: newPct,
                    mileage_km: newMileage,
                    usage_history: updatedHistory,
                  }),
                { rotulo: 'desgaste:update' },
              )
              const userId = pb.authStore.record?.id || ''
              await comRetry(
                () =>
                  pb.collection('career_receipts').create<CareerReceiptRecord>({
                    career_id: career.id,
                    user_id: userId,
                    action_type: 'COMPONENT_USAGE_RECORDED',
                    idempotency_key: fpGenericIdempKey,
                    payload: {
                      componentId: comp.id,
                      componentType: comp.component_type,
                      sessionType: 'FP',
                      sessionCode,
                      distanceKm: effectiveKm,
                      wearDelta: wear,
                      conditionBefore: comp.condition_pct,
                      conditionAfter: newPct,
                    },
                    status: 'EXECUTED',
                  }),
                { rotulo: 'desgaste:recibo' },
              )
            }
          } catch (genErr) {
            console.warn(
              `Aviso: falha ao registrar desgaste genérico ${comp.id} em ${sessionCode}:`,
              genErr,
            )
          }
        }
      }

      // PERF-01: executa as peças em paralelo com concorrência limitada.
      // Limite de 6 evita saturar conexões do navegador (o Chrome abre ~6 por host) sem
      // serializar desnecessariamente. Falhas individuais já são tratadas dentro da closure.
      const WEAR_CONCURRENCY = 6
      for (let i = 0; i < comps.length; i += WEAR_CONCURRENCY) {
        await Promise.all(comps.slice(i, i + WEAR_CONCURRENCY).map(processComponentWear))
      }
    } catch (err) {
      console.warn(`Aviso: falha ao processar desgaste em ${sessionCode}:`, err)
    }

    // DRIVER-LICENCE-02A: Registro canônico de km reais de Treinos Livres (TL1, TL2, TL3) no ledger de superlicença.
    // Reaproveita o mecanismo de homologação com 100% de fator sobre a distância efetivamente percorrida pelo piloto.
    // Recibo idempotente com chave `DRIVER_LICENCE_KM_{careerId}_{eventId}_{session}_{driverId}`.
    // Fechamento repetido, save/reload ou recuperação de sessão não duplicam km.
    if (sessionCode === 'TL1' || sessionCode === 'TL2' || sessionCode === 'TL3') {
      try {
        const circuitObj = circuits.find((c) => c.id === event.circuit_id) || circuits[0]
        const lapKm = circuitObj.extensaoKm || 5.0
        const car1Stints = session?.stintsHistory?.car1 || []
        const car2Stints = session?.stintsHistory?.car2 || []
        const car1Laps = car1Stints.reduce(
          (acc, s) => acc + (s.completedLaps || s.laps?.length || 0),
          0,
        )
        const car2Laps = car2Stints.reduce(
          (acc, s) => acc + (s.completedLaps || s.laps?.length || 0),
          0,
        )
        const sessionCar1Km = Math.round(car1Laps * lapKm * 10) / 10
        const sessionCar2Km = Math.round(car2Laps * lapKm * 10) / 10

        const managedCfg =
          career.teams_config_frozen?.find((tc) => tc.teamId === career.managed_team_id) ||
          career.teams_config_frozen?.[0]
        const mD1Id = managedCfg?.driver1Id
        const mD2Id = managedCfg?.driver2Id

        // TL-RESERVE-KM-01A: Garante alocação do reserva antes de resolver o piloto efetivo para o ledger
        if (!state.tl1ReserveAssignment || !state.tl1ReserveAssignment.selected) {
          const eventRes = (event.results || {}) as Record<string, unknown>
          const persistedWp = eventRes.weekendProgress as WeekendProgressState | undefined
          const persistedAssign =
            persistedWp?.tl1ReserveAssignment ||
            (eventRes.tl1ReserveAssignment as Tl1ReserveDriverAssignment | undefined)
          if (persistedAssign && persistedAssign.selected) {
            state.tl1ReserveAssignment = persistedAssign
          }
        }

        const sessionEffDriver1 = mD1Id
          ? this.resolveEffectiveCockpitDriver(state, sessionCode, 1, mD1Id).effectiveDriverId
          : undefined
        const sessionEffDriver2 = mD2Id
          ? this.resolveEffectiveCockpitDriver(state, sessionCode, 2, mD2Id).effectiveDriverId
          : undefined

        let careerState: CareerStateRecord | null =
          (career as any).careerState || (career as any).state || null
        if (!careerState) {
          try {
            careerState = await careerService.getCareerState(career.id)
          } catch {
            careerState = null
          }
        }

        if (careerState) {
          const responsibleTeamId = career.managed_team_id || managedCfg?.teamId || 'team_default'
          const seasonYear = career.current_year || 2026
          const eventDate = `${seasonYear}-06-01`
          const activityType =
            sessionCode === 'TL1'
              ? 'OFFICIAL_FP1'
              : sessionCode === 'TL2'
                ? 'OFFICIAL_FP2'
                : 'OFFICIAL_FP3'

          // Carro 1: piloto efetivo e km real no TL
          if (sessionEffDriver1 && sessionCar1Km > 0) {
            const idempotencyKeyC1 = `DRIVER_LICENCE_KM_${career.id}_${event.id}_${sessionCode}_${sessionEffDriver1}`
            const legacyKeyC1 = `SUPERLICENCE_KM_${career.id}_${event.id}_${sessionCode}_C1_${sessionEffDriver1}`
            const existingMileage: any[] =
              (careerState.contracts_ledger as any)?.homologatedMileageLedger || []
            let alreadyLoggedC1 = existingMileage.some(
              (e) => e.idempotencyKey === idempotencyKeyC1 || e.idempotencyKey === legacyKeyC1,
            )

            // TL-RESERVE-KM-01A: Verificação cruzada na coleção career_receipts para idempotência estrita
            if (!alreadyLoggedC1) {
              try {
                // PERF-02: page/perPage=1 em vez de getFullList (que pede 1000 registros)
                const existingRecs = await pb
                  .collection('career_receipts')
                  .getList<CareerReceiptRecord>(1, 1, {
                    filter: `idempotency_key = "${idempotencyKeyC1}"`,
                  })
                  .then((res) => res.items)
                  .catch(() => [] as CareerReceiptRecord[])
                if (existingRecs.length > 0) {
                  alreadyLoggedC1 = true
                }
              } catch {
                // Em ambiente offline/mock sem backend, segue com checagem do ledger
              }
            }

            if (!alreadyLoggedC1) {
              const resC1 = recordHomologatedMileageEvent({
                careerId: career.id,
                careerState,
                driverId: sessionEffDriver1,
                responsibleTeamId,
                seasonYear,
                eventDate,
                activityType,
                completedKm: sessionCar1Km,
                evidenceSource: `Treino Livre (${sessionCode}) - ${event.track_name || 'Circuito'} (Carro 1)`,
                idempotencyKey: idempotencyKeyC1,
              })
              careerState = resC1.updatedState

              // TL-RESERVE-KM-01A: Criar recibo idempotente na coleção career_receipts
              if (!resC1.alreadyExisted) {
                await this.createIdempotentReceipt({
                  careerId: career.id,
                  idempotencyKey: idempotencyKeyC1,
                  actionType: 'DRIVER_LICENCE_KM_RECORDED',
                  payload: {
                    driverId: sessionEffDriver1,
                    sessionCode,
                    eventId: event.id,
                    completedKm: sessionCar1Km,
                    carIndex: 1,
                  },
                })
              }
            }
          }

          // Carro 2: piloto efetivo e km real no TL
          if (sessionEffDriver2 && sessionCar2Km > 0) {
            const idempotencyKeyC2 = `DRIVER_LICENCE_KM_${career.id}_${event.id}_${sessionCode}_${sessionEffDriver2}`
            const legacyKeyC2 = `SUPERLICENCE_KM_${career.id}_${event.id}_${sessionCode}_C2_${sessionEffDriver2}`
            const existingMileage: any[] =
              (careerState.contracts_ledger as any)?.homologatedMileageLedger || []
            let alreadyLoggedC2 = existingMileage.some(
              (e) => e.idempotencyKey === idempotencyKeyC2 || e.idempotencyKey === legacyKeyC2,
            )

            // TL-RESERVE-KM-01A: Verificação cruzada na coleção career_receipts para idempotência estrita
            if (!alreadyLoggedC2) {
              try {
                // PERF-02: page/perPage=1 em vez de getFullList (que pede 1000 registros)
                const existingRecs = await pb
                  .collection('career_receipts')
                  .getList<CareerReceiptRecord>(1, 1, {
                    filter: `idempotency_key = "${idempotencyKeyC2}"`,
                  })
                  .then((res) => res.items)
                  .catch(() => [] as CareerReceiptRecord[])
                if (existingRecs.length > 0) {
                  alreadyLoggedC2 = true
                }
              } catch {
                // Em ambiente offline/mock sem backend, segue com checagem do ledger
              }
            }

            if (!alreadyLoggedC2) {
              const resC2 = recordHomologatedMileageEvent({
                careerId: career.id,
                careerState,
                driverId: sessionEffDriver2,
                responsibleTeamId,
                seasonYear,
                eventDate,
                activityType,
                completedKm: sessionCar2Km,
                evidenceSource: `Treino Livre (${sessionCode}) - ${event.track_name || 'Circuito'} (Carro 2)`,
                idempotencyKey: idempotencyKeyC2,
              })
              careerState = resC2.updatedState

              // TL-RESERVE-KM-01A: Criar recibo idempotente na coleção career_receipts
              if (!resC2.alreadyExisted) {
                await this.createIdempotentReceipt({
                  careerId: career.id,
                  idempotencyKey: idempotencyKeyC2,
                  actionType: 'DRIVER_LICENCE_KM_RECORDED',
                  payload: {
                    driverId: sessionEffDriver2,
                    sessionCode,
                    eventId: event.id,
                    completedKm: sessionCar2Km,
                    carIndex: 2,
                  },
                })
              }
            }
          }

          if ((career as any).careerState) {
            ;(career as any).careerState = careerState
          }
          if ((career as any).state) {
            ;(career as any).state = careerState
          }

          // TL-RESERVE-KM-01A: Tratamento de erro com log detalhado e sinalização de falha
          try {
            await careerService.updateCareerState(career.id, {
              contracts_ledger: careerState.contracts_ledger,
            })
          } catch (persistErr) {
            console.error(
              `Erro ao persistir homologatedMileageLedger via updateCareerState [careerId=${career.id}, eventId=${event.id}, driver1=${sessionEffDriver1 || 'none'}, driver2=${sessionEffDriver2 || 'none'}, kmC1=${sessionCar1Km}, kmC2=${sessionCar2Km}]:`,
              persistErr,
            )
            // Sinaliza a falha no estado sem quebrar o fechamento da sessão
            ;(state as any).driverLicenceMileagePersistFailed = true
            if (session) {
              ;(session as any).driverLicenceMileagePersistFailed = true
            }
          }
        }
      } catch (regErr) {
        console.warn(`Aviso: falha ao registrar km de Superlicença no ${sessionCode}:`, regErr)
      }
    }

    // Determina a próxima etapa da sequência canônica do calendário
    const sequence = this.getWeekendStagesSequence(event)
    const currentIndex = sequence.indexOf(sessionCode)
    const nextStage =
      currentIndex >= 0 && currentIndex < sequence.length - 1 ? sequence[currentIndex + 1] : 'Q1'

    state.currentStage = nextStage
    if (!state.stagesHistory.some((s) => s.stage === sessionCode)) {
      state.stagesHistory.push({
        stage: sessionCode,
        completedAt: new Date().toISOString(),
        summary: `Sessão ${sessionCode} concluída com sucesso (${session?.leaderboard[0]?.driverName || 'Líder'} no topo)`,
      })
    }

    // Se o próximo estágio for outro treino livre (ex: TL2 ou TL3), já garante a sessão inicializada
    if (nextStage === 'TL2' || nextStage === 'TL3') {
      await this.hydratePracticeLedger(event, career, state)
      this.ensurePracticeSession(event, career, nextStage, state)
    } else if (
      nextStage === 'SQ1' ||
      nextStage === 'SQ2' ||
      nextStage === 'SQ3' ||
      nextStage === 'Q1' ||
      nextStage === 'Q2' ||
      nextStage === 'Q3'
    ) {
      // Se for SQ1, SQ2, SQ3, Q1, Q2 ou Q3, inicializa a sessão correspondente
      this.ensureQualifyingSession(event, career, nextStage, state)
    }

    // Atualiza o objeto event localmente em memória
    if (!event.results) event.results = {} as never
    ;(event.results as unknown as Record<string, unknown>).weekendProgress = state

    return await this.saveWeekendState(event.id, state)
  },

  /**
   * Valida se a etapa atual ou rota solicitada é permitida (Gating P0)
   * Impede pular diretamente para a corrida se houver sessões anteriores pendentes
   */
  canAccessStage(
    event: SeasonEventRecord,
    career: CareerRecord,
    targetStage: WeekendStageCode,
  ): { allowed: boolean; reason?: string; requiredStage?: WeekendStageCode } {
    // Eventos já oficializados (COMPLETED) são acessíveis para consulta histórica
    if (event.status === 'COMPLETED') {
      return { allowed: true }
    }

    const state = this.getWeekendState(event, career)

    // Gating específico para Corrida: permite transição direta de Grid/Strategy com grid homologado
    if (targetStage === 'Corrida') {
      const currentStage = state.currentStage
      const hasGrid = Boolean(state.officialGrid && state.officialGrid.length > 0)
      if (
        (currentStage === 'Corrida' || currentStage === 'Strategy' || currentStage === 'Grid') &&
        hasGrid
      ) {
        return { allowed: true }
      }
    }

    const sequence = this.getWeekendStagesSequence(event)

    const targetIdx = sequence.indexOf(targetStage)
    const currentIdx = sequence.indexOf(state.currentStage)

    if (targetIdx < 0) {
      return { allowed: false, reason: `Etapa ${targetStage} não pertence a este fim de semana.` }
    }

    // Se tentar acessar uma etapa posterior à atual sem concluir as intermediárias
    if (targetIdx > currentIdx) {
      const pendingStage = sequence[currentIdx]
      return {
        allowed: false,
        requiredStage: pendingStage,
        reason: `Acesso bloqueado: a sessão ${pendingStage} deve ser disputada antes de prosseguir para ${targetStage}.`,
      }
    }

    return { allowed: true }
  },

  /**
   * Avança explicitamente o estágio do fim de semana persistindo o estado (Hotfix Route Strategy)
   */
  async advanceStage(
    event: SeasonEventRecord,
    career: CareerRecord,
    targetStage: WeekendStageCode,
  ): Promise<WeekendProgressState> {
    const state = this.getWeekendState(event, career)
    const prevStage = state.currentStage
    state.currentStage = targetStage

    if (!state.stagesHistory.some((s) => s.stage === prevStage)) {
      state.stagesHistory.push({
        stage: prevStage,
        completedAt: new Date().toISOString(),
        summary: `Etapa ${prevStage} concluída. Transição para ${targetStage}.`,
      })
    }

    if (!event.results) event.results = {} as never
    ;(event.results as unknown as Record<string, unknown>).weekendProgress = state

    return await this.saveWeekendState(event.id, state)
  },

  /**
   * Finaliza e oficializa a Corrida Sprint com idempotência rigorosa (Incremento C2).
   * Regras esportivas FIA / APEX GP 2026:
   * 1. Consome o resultado apurado da Sprint (SprintRaceResultData).
   * 2. Persiste o resultado em state.sprintResult e event.results.sprintResult.
   * 3. Pontua os 8 primeiros colocados (Top 8: 8, 7, 6, 5, 4, 3, 2, 1) conforme FIA_SPRINT_POINTS_SCALE.
   * 4. Idempotência estrita: se a Sprint desta rodada já distribuiu pontos (verificado via chave
   *    sprintPointsAwarded em season_events ou career_receipts), NÃO pontua novamente.
   * 5. Desgasta os componentes instalados na proporção da distância percorrida pela Sprint.
   * 6. Preserva o inventário de pneus (tyreInventory) para as sessões subsequentes.
   * 7. Avança a sequência para Q1 do GP principal (desbloqueando Q1/Q2/Q3 do GP).
   * 8. A posição de chegada da Sprint NUNCA altera o grid da corrida principal.
   */
  async completeSprintRace(
    event: SeasonEventRecord,
    career: CareerRecord,
    sprintResultData: SprintRaceResultData,
    existingState?: WeekendProgressState,
    finalInteractiveState?: InteractiveRaceSessionState,
  ): Promise<WeekendProgressState> {
    const state = existingState || this.getWeekendState(event, career)
    const circuitObj = circuits.find((c) => c.id === event.circuit_id) || circuits[0]
    const ruleset = getRulesetByVersion(career.rules_frozen?.rulesetVersion)

    // RESULT-AUTHORITY-01: Homologação canônica formal da Sprint
    const { homologateOfficialResult } = await import('./resultAuthorityService')
    const existingHomologated =
      state.homologatedSprintResult ||
      ((event.results as any)?.homologatedSprintResult as
        | import('./resultAuthorityService').OfficialHomologatedResult
        | undefined)

    const sprintLapsCount = computeSprintLaps(circuitObj.voltas || 55, ruleset)

    const { homologatedResult } = homologateOfficialResult({
      careerId: career.id,
      eventId: event.id,
      seasonId: event.season_id,
      round: event.round,
      sessionType: 'SPRINT',
      circuitId: event.circuit_id,
      trackName: event.track_name,
      totalLaps: sprintLapsCount,
      rawEntries: sprintResultData.results.map((r) => ({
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
      fastestLap: sprintResultData.fastestLap,
      existingResult: existingHomologated,
      overridePointsDistributed: sprintResultData.pointsDistributed,
    })

    // 1. Armazena o resultado da Sprint no estado (incluindo autoridade homologada imutável)
    state.sprintResult = sprintResultData
    state.homologatedSprintResult = homologatedResult

    // 2. Pontuação idempotente no campeonato derivada exclusivamente do resultado oficial homologado
    const eventResults = (event.results || {}) as Record<string, unknown>
    const pointsAlreadyAwarded = Boolean(
      eventResults.sprintPointsAwarded ||
      (eventResults.sprintResult as SprintRaceResultData | undefined)?.pointsDistributed ||
      (eventResults.homologatedSprintResult as any)?.status === 'HOMOLOGATED',
    )

    const officialSprintPoints = homologatedResult.pointsDistributed

    if (!pointsAlreadyAwarded && Object.keys(officialSprintPoints).length > 0) {
      try {
        const season = await pb.collection('seasons').getOne<SeasonRecord>(event.season_id)
        if (season && season.drivers_standings) {
          // STANDINGS-ACCUM-01: Recalcular canonicamente incorporando a Sprint oficial
          try {
            const { rebuildSeasonStandingsFromOfficialResults } =
              await import('./seasonStandingsAccumulator')
            const rebuilt = await rebuildSeasonStandingsFromOfficialResults(career.id, season, {
              trustedEventIds: [event.id],
            })
            if (rebuilt.unresolvedIdentities.length === 0 && rebuilt.driversStandings.length > 0) {
              await pb.collection('seasons').update(season.id, {
                drivers_standings: rebuilt.driversStandings,
                constructors_standings: rebuilt.constructorsStandings,
              })
            } else {
              // Fallback se houver unresolved
              const updatedDrivers = season.drivers_standings.map((ds) => {
                const sprintEarned = officialSprintPoints[ds.driverId] || 0
                return {
                  ...ds,
                  points: ds.points + sprintEarned,
                }
              })
              const updatedConstructors = (season.constructors_standings || []).map((cs) => {
                const teamDrivers = updatedDrivers.filter((d) => d.teamId === cs.teamId)
                const totalPts = teamDrivers.reduce((acc, d) => acc + d.points, 0)
                return {
                  ...cs,
                  points: totalPts,
                }
              })
              updatedDrivers.sort((a, b) => b.points - a.points || b.wins - a.wins)
              updatedConstructors.sort((a, b) => b.points - a.points || b.wins - a.wins)
              await pb.collection('seasons').update(season.id, {
                drivers_standings: updatedDrivers,
                constructors_standings: updatedConstructors,
              })
            }
          } catch {
            const updatedDrivers = season.drivers_standings.map((ds) => {
              const sprintEarned = officialSprintPoints[ds.driverId] || 0
              return {
                ...ds,
                points: ds.points + sprintEarned,
              }
            })
            const updatedConstructors = (season.constructors_standings || []).map((cs) => {
              const teamDrivers = updatedDrivers.filter((d) => d.teamId === cs.teamId)
              const totalPts = teamDrivers.reduce((acc, d) => acc + d.points, 0)
              return {
                ...cs,
                points: totalPts,
              }
            })
            updatedDrivers.sort((a, b) => b.points - a.points || b.wins - a.wins)
            updatedConstructors.sort((a, b) => b.points - a.points || b.wins - a.wins)
            await pb.collection('seasons').update(season.id, {
              drivers_standings: updatedDrivers,
              constructors_standings: updatedConstructors,
            })
          }
        }
      } catch (err) {
        console.warn(
          'Aviso: falha ao atualizar tabela de pontos da Sprint no banco (PocketBase):',
          err,
        )
      }
    }

    // 3. Desgaste proporcional de peças instaladas na Sprint (~30% da corrida principal)
    try {
      const sprintLaps = computeSprintLaps(circuitObj.voltas || 55, ruleset)
      const sprintLapKm = circuitObj.extensaoKm || 5.2
      const nominalSprintKm = Math.round(sprintLapKm * sprintLaps)
      const comps = await pb.collection('car_components').getFullList<CarComponentRecord>({
        filter: `career_id = "${career.id}" && is_installed = true`,
      })

      // Mapear quilometragem efetivamente percorrida por cada piloto na Sprint
      // Se o piloto sofreu DNF antes do fim, a quilometragem é proporcional às voltas completadas
      // WEAR-SUBSTITUTE-01 (16/11/2026) — O DESGASTE TEM DE SEGUIR QUEM DIRIGIU.
      //
      // DEFEITO MEDIDO: as peças do cockpit 2 da McLaren estão gravadas com
      // `driver_id = pil_0017` (Kaylee, a titular lesionada). Quem EFETIVAMENTE corre
      // desde a R14 é o substituto `pil_0003` (Kimi). Esta função procurava o resultado
      // pelo dono da peça, não achava — e caía em `nominalSprintKm`, aplicando a
      // distância cheia ignorando DNF/DNS de quem realmente pilotou.
      //
      // WEAR-BY-COCKPIT-01 (16/11/2026) — A DISTÂNCIA É DO COCKPIT, NÃO DO PILOTO.
      //
      // DECISÃO DO DONO: "o desgaste tem que ser associado ao carro 1 ou carro 2 da
      // equipe, não ao piloto". Peça física pertence ao chassi; piloto muda (lesão,
      // substituição, troca de dupla) e o carro continua o mesmo.
      //
      // A atribuição anterior — mesmo a versão que resolvia "o piloto do cockpit" —
      // ainda partia do PILOTO para chegar ao carro. Isso é o inverso do modelo
      // correto: o cockpit é a chave, e o piloto é só quem o ocupou nesta sessão.
      //
      // Como fica: identifica-se o cockpit por `(team_id, car_index)`, descobre-se
      // quem o ocupou pela ORDEM dos carros da equipe no resultado, e a distância
      // vem das voltas DESSE ocupante. O consumo é creditado à peça — que é do
      // cockpit e não muda de dono.
      const kmDoCockpit = (comp: CarComponentRecord): number => {
        const resultados = (sprintResultData.results || []) as Array<{
          driverId: string
          teamId?: string
        }>

        // 1. Candidatos da equipe dona da peça, na ordem em que aparecem.
        const doTime = resultados.filter(
          (r) => String(r.teamId || '') === String(comp.team_id || ''),
        )

        // 2. Quem ocupou ESTE cockpit. `car_index` 1/2 mapeia para 1º/2º carro.
        const idx = comp.car_index === 2 ? 1 : 0
        let ocupante: string | undefined = doTime[idx]?.driverId

        // 3. Se a ordem não bastar (equipe com um carro só, ou resultado incompleto),
        //    procura quem tem volta registrada entre os candidatos da equipe.
        if (!ocupante) {
          const comVolta = doTime.find((r) => {
            const res = sprintResultData.results.find((x) => x.driverId === r.driverId)
            return Boolean(res) && res?.status !== 'DNS'
          })
          ocupante = comVolta?.driverId
        }

        // 4. Último recurso: o próprio `driver_id` da peça (dado legado).
        return getDriverKm(ocupante || comp.driver_id)
      }

      const getDriverKm = (driverId?: string): number => {
        if (!driverId) return nominalSprintKm
        const driverRes = sprintResultData.results.find((r) => r.driverId === driverId)
        if (!driverRes) return nominalSprintKm
        if (driverRes.status === 'DNS') return 0
        if (driverRes.dnfLap !== undefined && driverRes.dnfLap !== null) {
          return Math.round(sprintLapKm * Math.max(0, driverRes.dnfLap))
        }
        return nominalSprintKm
      }

      // SAVE-PERF-05 (16/11/2026) — O LAÇO QUE FAZIA A TELA DIZER "SALVANDO...".
      //
      // DEFEITO MEDIDO: este `for` processa as peças INSTALADAS da carreira uma a
      // uma, com `await` em cada chamada de gravação. Hoje são **253 peças**, e cada
      // round-trip custa ~28 ms medidos → **~7 s só neste laço**, serial. Somando os
      // outros blocos de desgaste (motor, assoalho, difusor, peças genéricas), o
      // fechamento do fim de semana passa de dez segundos e o overlay "Salvando
      // progresso..." fica na tela.
      //
      // Correção: processa em lotes com concorrência limitada — o MESMO padrão já
      // usado neste arquivo (WEAR_CONCURRENCY = 6, respeitando o limite de conexões
      // por host do navegador). Falha individual continua isolada no try/catch de
      // cada peça, então um erro não derruba as demais.
      //
      // A ORDEM NÃO IMPORTA AQUI: cada peça é independente e tem sua própria chave
      // de idempotência — não há leitura de uma peça dependendo da escrita da anterior.
      const SPRINT_WEAR_CONCURRENCY = 6
      for (let i = 0; i < comps.length; i += SPRINT_WEAR_CONCURRENCY) {
        await Promise.all(
          comps.slice(i, i + SPRINT_WEAR_CONCURRENCY).map(async (comp) => {
            if (comp.is_installed) {
              const effectiveKm = kmDoCockpit(comp)

              if (comp.component_type === 'engine') {
                // Chamada canônica ao recordEngineUsage para a unidade física instalada
                // Idempotência canônica da sessão Sprint por carreira, evento e componente
                const idempotencyKey = `ENGINE_USAGE_${career.id}_${event.id}_SPRINT_${comp.id}`
                try {
                  await teamManagementService.recordEngineUsage({
                    careerId: career.id,
                    componentId: comp.id,
                    sessionType: 'SPRINT',
                    distanceKm: effectiveKm,
                    stressLevel: 'MEDIUM',
                    operatingTempC: 110,
                    circuitId: event.circuit_id,
                    round: event.round,
                    idempotencyKey,
                  })
                } catch (engineErr) {
                  console.warn(
                    `Aviso: falha ao registrar desgaste do motor ${comp.id} na Sprint:`,
                    engineErr,
                  )
                }
              } else if (comp.component_type === 'floor' || comp.component_type === 'diffuser') {
                // CAR-COMPONENTS-01C1: Assoalho e Difusor têm cálculo canônico por km e idempotência dedicada
                const idempotencyKey = `AERO_USAGE_${career.id}_${event.id}_SPRINT_${comp.id}`
                try {
                  await teamManagementService.recordFloorDiffuserUsage({
                    careerId: career.id,
                    componentId: comp.id,
                    sessionType: 'SPRINT',
                    distanceKm: effectiveKm,
                    circuitId: event.circuit_id,
                    round: event.round,
                    trackName: `${event.track_name} (Sprint)`,
                    idempotencyKey,
                  })
                } catch (aeroErr) {
                  console.warn(
                    `Aviso: falha ao registrar desgaste aero ${comp.id} na Sprint:`,
                    aeroErr,
                  )
                }
              } else {
                // Demais peças genéricas (freios, suspensão, câmbio, asas...) com idempotência por recibo
                const sprintGenericIdempKey = `GENERIC_USAGE_${career.id}_${event.id}_SPRINT_${comp.id}`
                try {
                  // PERF-02: page/perPage=1 em vez de getFullList (que pede 1000 registros por peça)
                  const existingGenReceipts = await pb
                    .collection('career_receipts')
                    .getList<CareerReceiptRecord>(1, 1, {
                      filter: `idempotency_key = "${sprintGenericIdempKey}"`,
                    })
                    .then((res) => res.items)
                    .catch(() => [] as CareerReceiptRecord[])
                  if (existingGenReceipts.length === 0) {
                    const wear = comp.component_type === 'brakes' ? 3 : 2
                    const newPct = Math.max(0, comp.condition_pct - wear)
                    const newMileage = (comp.mileage_km || 0) + effectiveKm
                    const usageEvt: ComponentUsageEvent = {
                      sessionType: 'SPRINT',
                      round: event.round,
                      circuitId: event.circuit_id,
                      trackName: `${event.track_name} (Sprint)`,
                      distanceKm: effectiveKm,
                      wearDeltaPct: wear,
                      conditionBeforePct: comp.condition_pct,
                      conditionAfterPct: newPct,
                      timestamp: new Date().toISOString(),
                    }
                    // HISTÓRICO PRESERVADO (decisão do dono, 11/11/2026): sem teto.
                    const updatedHistory = [...(comp.usage_history || []), usageEvt]
                    await pb.collection('car_components').update(comp.id, {
                      condition_pct: newPct,
                      mileage_km: newMileage,
                      usage_history: updatedHistory,
                    })
                    const userId = pb.authStore.record?.id || ''
                    await pb.collection('career_receipts').create<CareerReceiptRecord>({
                      career_id: career.id,
                      user_id: userId,
                      action_type: 'COMPONENT_USAGE_RECORDED',
                      idempotency_key: sprintGenericIdempKey,
                      payload: {
                        componentId: comp.id,
                        componentType: comp.component_type,
                        sessionType: 'SPRINT',
                        distanceKm: effectiveKm,
                        wearDelta: wear,
                        conditionBefore: comp.condition_pct,
                        conditionAfter: newPct,
                      },
                      status: 'EXECUTED',
                    })
                  }
                } catch (genErr) {
                  console.warn(
                    `Aviso: falha ao registrar desgaste genérico ${comp.id} na Sprint:`,
                    genErr,
                  )
                }
              }
            }
          }),
        )
      }
    } catch (err) {
      console.warn('Aviso: falha ao atualizar desgaste de componentes da Sprint no banco:', err)
    }

    // 4. Registrar estágio no histórico e avançar para 'Resultado Sprint'
    state.currentStage = 'Resultado Sprint'
    if (!state.stagesHistory.some((s) => s.stage === 'Sprint')) {
      state.stagesHistory.push({
        stage: 'Sprint',
        completedAt: new Date().toISOString(),
        summary: `Corrida Sprint concluída. Vencedor: ${sprintResultData.results[0]?.driverName || 'Líder'}.`,
      })
    }
    if (!state.stagesHistory.some((s) => s.stage === 'Resultado Sprint')) {
      state.stagesHistory.push({
        stage: 'Resultado Sprint',
        completedAt: new Date().toISOString(),
        summary: 'Classificação oficial da Corrida Sprint homologada. Q1 do GP liberado.',
      })
    }

    // 5. Inicializar sessão Q1 de forma contínua
    this.ensureQualifyingSession(event, career, 'Q1', state)

    // 6. Sincronizar o inventário de pneus (tyreInventory) com o estado interativo final da Sprint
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
          state.tyreInventory[canonicalId] = structuredClone(inv)
        }
      }
    }

    // 7. Atualizar event.results
    if (!event.results) event.results = {} as never
    const currentResults = (event.results || {}) as Record<string, unknown>
    currentResults.weekendProgress = state
    currentResults.sprintResult = sprintResultData
    currentResults.homologatedSprintResult = homologatedResult
    // BUG-RACE-SESSION-CONTAMINATION-01: Sprint concluída limpa seu checkpoint ativo (sprintInteractiveState)
    // para não deixar checkpoint órfão após a conclusão formal.
    if (currentResults.sprintInteractiveState) {
      delete currentResults.sprintInteractiveState
    }
    currentResults.sprintPointsAwarded = true

    // BUG-RACE-SESSION-CONTAMINATION-01: Limpar qualquer checkpoint órfão de interactiveSessionState da corrida principal
    // se estiver presente por contaminação anterior, preservando o estado da Sprint.
    if (currentResults.interactiveSessionState) {
      delete currentResults.interactiveSessionState
    }

    // Persistir atualização no evento
    try {
      await pb.collection('season_events').update(event.id, {
        results: currentResults,
      })
    } catch (saveErr) {
      console.warn('Aviso: falha ao sincronizar limpeza de checkpoints no evento:', saveErr)
    }

    return await this.saveWeekendState(event.id, state)
  },
}
