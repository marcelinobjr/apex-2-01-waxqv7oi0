/**
 * APEX GP Manager 2.0 — Interactive Step Simulator (RACE-LIVE-02A)
 *
 * Motor determinístico passo a passo para execução da corrida com comandos interativos.
 * - Suporta avançar volta a volta ou simulação completa.
 * - Idêntico matematicamente ao ENGINE-06 quando nenhum comando é fornecido.
 * - Respeita bônus/penalidades dinâmicas dependendo dos atributos do piloto, carro e composto.
 * - Trata parada dupla simultânea da mesma equipe (double-stack penalty se entrarem na mesma volta).
 */

import { createRNG } from './raceEngine'
import {
  computeDriverPoints,
  LEGACY_FIA_2026_SCORING_POLICY,
  type ScoringPolicy,
} from './scoringPolicyService'
// RACE-START-01 (fase 2 do APEX-RACE-03): modelo de largada extraído da relargada.
import { simulateRaceStart } from './raceStartService'
// RACE-OVERTAKE-01 (fase 3 do APEX-RACE-03): disputa de posição como evento.
import { resolveOvertakes, circuitOvertakeProfile } from './overtakeService'
import { computeAvailableCompounds } from './raceInteractiveModel'
import type {
  CompetitorEntry,
  QualifyingDriverResult,
  CarSetupConfig,
  TyreCompound,
  RaceDriverResult,
  RaceSimulationResult,
} from './raceEngine'
// SEM-LEITURA-NAO-E-DNF: condição de PU quando não existe leitura da peça (valor, não tipo).
import { CONDICAO_PU_NAO_AUDITADA } from './raceEngine'
import { type Circuit, findCanonicalDriver } from '@/data/game'
import {
  catalogFacilityLevel,
  doubleStackDelayForLevel,
  NEUTRAL_FACILITY_LEVEL,
} from './facilityLevelService'
import { getDefaultRuleset } from '@/data/ruleset'
import {
  computeSuspendedRaceClassification,
  type SuspendedRaceDriverResult,
  type SuspendedRaceClassificationResult,
  type ComputeSuspendedRaceOptions,
} from './suspendedRaceScoringService'
import {
  CANONICAL_WEATHER_TYRE_WEAR_CONFIG,
  type DriverCommand,
  type InteractiveDriverRuntimeState,
  type InteractiveRaceSessionState,
  type LiveRadioMessage,
  type PaceMode,
  type PhysicalTyreSet,
  type PitStopRecord,
  type PendingPlayerDecision,
  type RaceStrategyPlan,
  type TrackWeatherState,
  type TyreCompoundExtended,
} from './raceInteractiveModel'
import {
  computeSessionWeatherSimulation,
  evaluateTyreWeatherCompatibility,
  getCircuitRainProbability,
  mapIntensityToPrecipitationState,
  mapWaterLevelToCondition,
} from './weatherTyreService'
import type { ReplayLapFrame, ReplayCarFrame, ReplayCompound, ReplaySector } from './raceReplay'
import type {
  CarDamageState,
  RaceIncidentRecord,
  YellowFlagState,
  NeutralizationState,
  NeutralizationType,
  NeutralizationPhase,
  IncidentType,
  IncidentSeverity,
  IncidentComponent,
  IncidentConsequence,
} from './raceIncidentModel'
import {
  calculateAeroComponentLapPenalty,
  getCircuitAeroSensitivity,
  getTeamAeroFactor,
} from './aeroWearPerformanceService'
// FREIO-WEAR-PERF-01 (27/12/2026): freio desgastado custa tempo de volta.
import { brakeWearLapPenaltyForCircuit } from '@/config/brakeWearConfig'
import {
  getLiveTrackSurface,
  computeTrackSurface,
  type TrackSurfaceState,
} from './trackSurfaceDynamics'
import { brakingIntensityDoCircuito } from './raceEngine'
import {
  camberPhysicalModel,
  camberDegreesToLevel,
  calculateCamberPhysicalEffects,
  getCircuitCamberCharacteristics,
} from './camberPhysicalModel'
import { getCircuitIdealSetup } from './weekendStateService'
import { selectBestAvailableTyreSet } from './tyreBoxService'
// BUG-WEATHER-DNF-LOCK (item 4): reconciliação canônica de decisões órfãs/inválidas.
import {
  applyDecisionReconciliation,
  computeDecisionReconciliation,
} from './raceDecisionReconciliation'
import type { CarMechanicalSetup } from './weekendModel'
import {
  decideTeamOrder,
  frontWingLapDeltaS,
  frontWingDriverFeedback,
  FRONT_WING_ADJUST_SERVICE_S,
  idealFrontWingFlap,
} from './teamOrdersService'
import { directBattleRiskMultiplier, relationStateOf } from './driverRelationService'
import {
  calculateEngineFailureRiskPerLap,
  calculateEffectiveEnginePower,
  calculateEffectiveEngineReliability,
  getGenericComponentFailureDescription,
  isEngineCriticallyBroken,
} from '@/config/engineConditionConfig'

/**
 * BUG-WEATHER-DNF-LOCK (item 2e): helper canônico de reconciliação ao
 * CARREGAR/RETOMAR uma corrida salva. Chamado pela UI no initializer do estado
 * interativo antes de usar o checkpoint restaurado. Idempotente.
 */
export function reconcileSessionStateOnLoad(
  state: InteractiveRaceSessionState,
): InteractiveRaceSessionState {
  return applyDecisionReconciliation(state)
}

// Constantes idênticas ao raceEngine para garantir consistência perfeita
export const COMPOUND_SPEED_DELTA: Record<TyreCompoundExtended, number> = {
  SOFT: -0.75,
  MEDIUM: 0.0,
  HARD: 0.65,
  INTERMEDIATE: 1.2,
  WET: 2.8,
}

export const COMPOUND_WEAR_RATE: Record<TyreCompoundExtended, number> = {
  SOFT: 4.5,
  MEDIUM: 2.8,
  HARD: 1.8,
  INTERMEDIATE: 3.2,
  WET: 2.5,
}

/**
 * RACE-CONTROL-01B: Avaliação da Direção de Prova sobre incidentes ocorridos na volta.
 * Avalia de forma determinística:
 * - Localização e gravidade do incidente
 * - Obstrução e risco na pista (remoção de carro / detritos)
 * - Condições climáticas (chuva, aderência)
 * - Se já existe neutralização ativa (SC prevalece sobre VSC; sem duplicação)
 */
export function evaluateRaceControlDecision(
  incidents: RaceIncidentRecord[],
  activeNeutralization: NeutralizationState | undefined,
  weather: TrackWeatherState,
  rng: () => number,
  options?: {
    enableRedFlagEvaluation?: boolean
  },
): {
  type: NeutralizationType
  phase: NeutralizationPhase
  durationLaps: number
  reason: string
  paceDeltaS: number
  pitMultiplier: number
  incident: RaceIncidentRecord
  redFlagReasonCategory?: import('./raceIncidentModel').RedFlagReasonCategory
} | null {
  if (incidents.length === 0) return null

  // Ordenar incidentes pelo mais grave
  const sorted = [...incidents].sort((a, b) => {
    const sevRank = { SEVERE: 3, MODERATE: 2, LIGHT: 1 }
    return (sevRank[b.severity] || 0) - (sevRank[a.severity] || 0)
  })

  const inc = sorted[0]
  if (!inc) return null

  const isWet = weather.trackWaterDepthMm > 0.8 || weather.rainIntensityPct > 30
  const isExtremeWet = weather.trackWaterDepthMm >= 3.2 || weather.rainIntensityPct >= 90

  // RACE-CONTROL-01C1: Avaliação canônica de Bandeira Vermelha
  // Acionada apenas sob causa real identificável:
  // 1. Colisão severa entre múltiplos carros / carro destruído bloqueando traçado
  // 2. Condição meteorológica extrema (lâmina d'água crítica com risco inaceitável)
  if (options?.enableRedFlagEvaluation) {
    const isMultipleCarsCrash =
      Boolean(inc.otherDriverId) && inc.severity === 'SEVERE' && inc.type === 'COLLISION'
    const isSevereBlock =
      inc.severity === 'SEVERE' &&
      (inc.component === 'CHASSIS' || inc.component === 'SUSPENSION' || isMultipleCarsCrash)

    if (isExtremeWet) {
      return {
        type: 'RED_FLAG',
        phase: 'SUSPENDED',
        durationLaps: 0,
        reason: `Bandeira Vermelha: Condição meteorológica extrema (lâmina d'água ${weather.trackWaterDepthMm.toFixed(1)}mm, chuva ${weather.rainIntensityPct.toFixed(0)}%). Pista impraticável por aquaplanagem severa.`,
        paceDeltaS: 0,
        pitMultiplier: 0,
        incident: inc,
        redFlagReasonCategory: 'EXTREME_WEATHER',
      }
    }

    if (isMultipleCarsCrash || (isSevereBlock && rng() < 0.35)) {
      const reasonCategory: import('./raceIncidentModel').RedFlagReasonCategory =
        isMultipleCarsCrash ? 'TRACK_BLOCKED' : 'SEVERE_ACCIDENT'
      return {
        type: 'RED_FLAG',
        phase: 'SUSPENDED',
        durationLaps: 0,
        reason: isMultipleCarsCrash
          ? `Bandeira Vermelha: Grave colisão entre ${inc.driverShort} (${inc.teamCode}) e ${inc.otherDriverShort || 'outro monoposto'} no Setor ${inc.sector}. Pista bloqueada com detritos e barreira danificada.`
          : `Bandeira Vermelha: Acidente violento de ${inc.driverShort} (${inc.teamCode}) no Setor ${inc.sector}. Reparo obrigatório de barreira de proteção na pista.`,
        paceDeltaS: 0,
        pitMultiplier: 0,
        incident: inc,
        redFlagReasonCategory: reasonCategory,
      }
    }
  }

  // 1. INCIDENTES GRAVES (SEVERE ou COLLISION com abandono)
  if (inc.severity === 'SEVERE' || inc.type === 'COLLISION') {
    // Se há colisão entre carros, carro na brita em alta velocidade ou pista molhada: Safety Car
    const needsSC =
      isWet ||
      inc.type === 'COLLISION' ||
      (activeNeutralization && activeNeutralization.type === 'VSC') ||
      rng() < 0.65
    if (needsSC) {
      return {
        type: 'SAFETY_CAR',
        phase: 'DEPLOYED',
        durationLaps: 3, // Duração suficiente para agrupamento progressivo e remoção
        reason: `Acidente de ${inc.driverShort} (${inc.teamCode}) no Setor ${inc.sector}. Carro danificado e necessidade de resgate na pista.`,
        paceDeltaS: 9.5, // Ritmo do Safety Car real
        pitMultiplier: 0.62, // Perda de pit lane reduzida sob SC (~38% ganho relativo)
        incident: inc,
      }
    } else {
      // VSC se for falha mecânica com carro em área de escape ampla
      return {
        type: 'VSC',
        phase: 'DEPLOYED',
        durationLaps: 2,
        reason: `Carro de ${inc.driverShort} (${inc.teamCode}) imobilizado no Setor ${inc.sector}. Remoção com comissários sob Virtual Safety Car.`,
        paceDeltaS: 4.8, // Delta VSC
        pitMultiplier: 0.7, // Redução de pit lane sob VSC (~30% ganho relativo)
        incident: inc,
      }
    }
  }

  // 2. INCIDENTES MODERADOS (furo de pneu com detritos, danos de asa espalhados)
  if (inc.severity === 'MODERATE' && (inc.type === 'WING_DAMAGE' || inc.type === 'TOUCH')) {
    // Detritos na pista podem requerer VSC para varredura rápida
    const vscRoll = rng()
    if (vscRoll < 0.35 || isWet) {
      return {
        type: 'VSC',
        phase: 'DEPLOYED',
        durationLaps: 1,
        reason: `Detritos na pista no Setor ${inc.sector} após incidente de ${inc.driverShort}. Regime de Virtual Safety Car para limpeza rápida.`,
        paceDeltaS: 4.8,
        pitMultiplier: 0.7,
        incident: inc,
      }
    }
  }

  return null
}

/**
 * Determina o nível de proficiência do box de uma equipe (1..5).
 *
 * PITSTOP-INTEGRATION-01: a fonte de verdade é `facilityLevelService` — catálogo canônico
 * de fábrica (`src/data/game.ts`) com precedência do `career_state` para a equipe do
 * jogador. O hash FNV do teamId que existia aqui produzia níveis falsos (Red Bull corria
 * com nível 2 tendo 5; Mercedes com 2 tendo 4) e ignorava o investimento do jogador.
 * O hash fica apenas como último recurso, para um teamId que não exista no catálogo.
 */
function resolvePitCenterLevel(teamId: string, pitCenterLevels?: Record<string, number>): number {
  const explicit = pitCenterLevels?.[teamId]
  if (typeof explicit === 'number' && explicit >= 1 && explicit <= 5) return explicit
  const catalog = catalogFacilityLevel(teamId, 'pitStopCenter')
  if (catalog !== null) return catalog
  // Último recurso: equipe fora do catálogo. Mantém o nível neutro, nunca um extremo.
  return NEUTRAL_FACILITY_LEVEL
}

/**
 * WEATHER-DYNAMIC-01A: Evolução física determinística das condições meteorológicas.
 * Modela:
 * - Intensidade da chuva determinística por volta (início, aumento, redução e fim).
 * - Acúmulo de água progressivo na pista (mm).
 * - Drenagem física + evaporação conforme temperatura da pista e circulação de carros.
 * - Formação gradual de trilho seco (dry line).
 * - Temperaturas ambiente e da pista com resfriamento pela chuva e aquecimento sob sol.
 * - Aderência por setor dependente de água e formação de linha seca.
 * - Radar com previsão com incerteza calculada (não infalível).
 */
/**
 * Adaptador de compatibilidade: converte o SimulationLapWeatherState da simulação
 * canônica em TrackWeatherState para os sistemas que esperam o contrato detalhado.
 */
export function adaptSimulationLapWeatherToTrackWeather(
  sim: import('./weatherTyreService').SimulationLapWeatherState,
): TrackWeatherState {
  const currentWaterLevel = sim.trackWaterLevel
  const currentWaterMm = sim.trackWaterDepthMm
  const rainIntensity = sim.precipitationIntensityPct
  const dryLinePct = sim.dryLineFormationPct

  let condition: TrackWeatherState['condition'] = 'SECO'
  if (rainIntensity >= 65 || currentWaterLevel >= 0.6) {
    condition = 'CHUVA_FORTE'
  } else if (rainIntensity >= 35 || currentWaterLevel >= 0.24) {
    condition = 'CHUVA_MODERADA'
  } else if (rainIntensity >= 10 || currentWaterLevel >= 0.06) {
    condition = 'CHUVA_LEVE'
  }

  const dryLineBonus = (dryLinePct / 100) * 0.18
  const s1Grip =
    Math.round(Math.max(0.18, Math.min(1.0, 1.0 - currentWaterMm * 0.12 + dryLineBonus)) * 100) /
    100
  const s2Grip =
    Math.round(Math.max(0.18, Math.min(1.0, 1.0 - currentWaterMm * 0.1 + dryLineBonus)) * 100) / 100
  const s3Grip =
    Math.round(Math.max(0.18, Math.min(1.0, 1.0 - currentWaterMm * 0.14 + dryLineBonus)) * 100) /
    100

  let weatherTrend: TrackWeatherState['weatherTrend'] = 'STABLE'
  if (rainIntensity >= 10) {
    weatherTrend = 'RAIN_INTENSIFYING'
  } else if (currentWaterMm > 0.4) {
    weatherTrend = 'TRACK_DRYING'
  }

  return {
    condition,
    rainIntensityPct: rainIntensity,
    trackWaterDepthMm: currentWaterMm,
    trackWaterLevel: currentWaterLevel,
    precipitationState: sim.precipitationState,
    trackWaterCondition: mapWaterLevelToCondition(currentWaterLevel),
    dryLineFormationPct: dryLinePct,
    drainageRate: sim.drainageRate,
    airTempC: sim.airTempC,
    trackTempC: sim.trackTempC,
    sectorGrip: [s1Grip, s2Grip, s3Grip],
    weatherTrend,
  }
}

export function computeTrackWeatherForLap(
  seed: string,
  totalLaps: number,
  baseCondition: 'SECO' | 'NUBLADO' | 'CHUVA_LEVE' | 'CHUVA_MODERADA' | 'CHUVA_FORTE',
): (lap: number) => TrackWeatherState {
  const rng = createRNG(`WEATHER_DYNAMIC_${seed}`)

  // Gerar curva determinística de chuva com transições suaves e realistas
  // Roteiro baseado em ondas meteorológicas
  const weatherPatternRoll = rng()
  const rainWaveCount = weatherPatternRoll < 0.35 ? 1 : weatherPatternRoll < 0.75 ? 2 : 1
  const rainStartLap =
    baseCondition === 'SECO' || baseCondition === 'NUBLADO'
      ? weatherPatternRoll > 0.4
        ? Math.max(4, Math.floor(totalLaps * (0.2 + rng() * 0.4)))
        : 9999 // permanece seca se a probabilidade do padrão não disparar
      : 1

  const rainDurationLaps =
    rainStartLap <= totalLaps ? Math.max(8, Math.floor(totalLaps * (0.25 + rng() * 0.4))) : 0

  const peakRainIntensity =
    baseCondition === 'CHUVA_FORTE'
      ? 85 + rng() * 15
      : baseCondition === 'CHUVA_MODERADA'
        ? 55 + rng() * 20
        : baseCondition === 'CHUVA_LEVE'
          ? 30 + rng() * 20
          : 40 + rng() * 45 // chuva que surge na prova pode ser moderada ou forte

  // WEATHER-TYRE-01: Inércia meteorológica.
  // Evitar oscilações caóticas (chuva <-> seco a cada 1-2 voltas).
  // Transições passam por faixas vizinhas com duração mínima por fase (~4-6 voltas)
  // e rampa de aceleração/decaimento suave e determinística.
  const rawIntensityCurve: number[] = []
  for (let l = 1; l <= totalLaps; l++) {
    let intensity = 0
    if (l >= rainStartLap && l <= rainStartLap + rainDurationLaps) {
      const progress = (l - rainStartLap) / Math.max(1, rainDurationLaps)
      // Perfil em sino suave com rampa de subida e cauda
      const bell = Math.sin(progress * Math.PI)
      const noise = (rng() - 0.5) * 4 // ruído suave contido
      intensity = Math.max(0, Math.min(100, bell * peakRainIntensity + noise))
    } else if (baseCondition.startsWith('CHUVA') && l < rainStartLap) {
      intensity =
        baseCondition === 'CHUVA_FORTE' ? 80 : baseCondition === 'CHUVA_MODERADA' ? 50 : 25
    }
    rawIntensityCurve.push(intensity)
  }

  // Filtro de inércia e continuidade por fase meteorológica:
  // Limita taxa máxima de variação por volta (máx 12% a 15% por volta para garantir
  // transição contínua através de faixas vizinhas seco -> leve -> moderada -> forte)
  const maxIntensityDeltaPerLap = 15.0
  const rainIntensityCurve: number[] = []
  let smoothedIntensity = rawIntensityCurve[0] || 0
  rainIntensityCurve.push(Math.round(smoothedIntensity * 10) / 10)

  for (let l = 1; l < totalLaps; l++) {
    const target = rawIntensityCurve[l] || 0
    const diff = target - smoothedIntensity
    if (Math.abs(diff) > maxIntensityDeltaPerLap) {
      smoothedIntensity += Math.sign(diff) * maxIntensityDeltaPerLap
    } else {
      smoothedIntensity = target
    }
    rainIntensityCurve.push(Math.round(Math.max(0, Math.min(100, smoothedIntensity)) * 10) / 10)
  }

  // WEATHER-TYRE-02: Simular física do asfalto volta a volta de forma determinística cumulativa
  // com estados canônicos de trackWaterLevel (0.0 -> 1.0) e secagem gradual coerente
  const simulatedTrackStates: TrackWeatherState[] = []
  let currentWaterLevel =
    baseCondition === 'CHUVA_FORTE'
      ? 0.7
      : baseCondition === 'CHUVA_MODERADA'
        ? 0.36
        : baseCondition === 'CHUVA_LEVE'
          ? 0.16
          : 0.0
  let airTemp = 24
  let trackTemp = currentWaterLevel > 0.05 ? 28 : 35

  const baselineDrainageRate = 0.07 // capacidade normalizada de escoamento do asfalto
  const carTrafficDryingEffect = 0.024 // dispersão causada pelo tráfego de monopostos

  for (let l = 1; l <= totalLaps; l++) {
    const rainIntensity = rainIntensityCurve[l - 1] || 0
    const rainWaterInput = (rainIntensity / 100) * 0.19 // aporte de água por volta na chuva

    // Evaporação impulsionada pela temperatura da pista
    const evaporation = (trackTemp / 40) * 0.016
    const totalDryingPower = baselineDrainageRate + carTrafficDryingEffect + evaporation

    if (rainIntensity > 5) {
      // Chovendo: água sobe até teto físico máximo de 1.0 (7.0mm)
      currentWaterLevel = Math.min(
        1.0,
        currentWaterLevel + rainWaterInput - baselineDrainageRate * 0.5,
      )
      // Resfriamento progressivo do asfalto e ar
      trackTemp = Math.max(20, trackTemp - 0.4)
      airTemp = Math.max(18, airTemp - 0.15)
    } else {
      // Sem chuva: água diminui progressivamente conforme drenagem e circulação dos carros
      currentWaterLevel = Math.max(0.0, currentWaterLevel - totalDryingPower)
      // Reaquecimento gradual sob radiação solar
      trackTemp = Math.min(36, trackTemp + (currentWaterLevel < 0.06 ? 0.6 : 0.2))
      airTemp = Math.min(26, airTemp + 0.1)
    }

    currentWaterLevel = Math.round(currentWaterLevel * 1000) / 1000
    const currentWaterMm = Math.round(currentWaterLevel * 5.0 * 100) / 100
    trackTemp = Math.round(trackTemp * 10) / 10
    airTemp = Math.round(airTemp * 10) / 10

    // Formação da linha seca (dry line): surge quando a água cai abaixo de 0.28 (1.4mm)
    let dryLinePct = 0
    if (currentWaterLevel <= 0.01) {
      dryLinePct = 100
    } else if (currentWaterLevel < 0.28 && rainIntensity < 15) {
      const dryingProgress = Math.max(0, 1 - currentWaterLevel / 0.28)
      dryLinePct = Math.round(Math.min(100, dryingProgress * 100) * 10) / 10
    } else {
      dryLinePct =
        Math.round(Math.max(0, Math.min(25, 25 * (1 - currentWaterLevel / 0.6))) * 10) / 10
    }

    // Condição nominal
    let condition: TrackWeatherState['condition'] = 'SECO'
    if (rainIntensity >= 65 || currentWaterLevel >= 0.6) {
      condition = 'CHUVA_FORTE'
    } else if (rainIntensity >= 35 || currentWaterLevel >= 0.24) {
      condition = 'CHUVA_MODERADA'
    } else if (rainIntensity >= 10 || currentWaterLevel >= 0.06) {
      condition = 'CHUVA_LEVE'
    }

    // Aderência por setor: trilho seco recupera aderência mesmo com água nas laterais
    const dryLineBonus = (dryLinePct / 100) * 0.18
    const s1Grip =
      Math.round(Math.max(0.18, Math.min(1.0, 1.0 - currentWaterMm * 0.12 + dryLineBonus)) * 100) /
      100
    const s2Grip =
      Math.round(Math.max(0.18, Math.min(1.0, 1.0 - currentWaterMm * 0.1 + dryLineBonus)) * 100) /
      100
    const s3Grip =
      Math.round(Math.max(0.18, Math.min(1.0, 1.0 - currentWaterMm * 0.14 + dryLineBonus)) * 100) /
      100

    // Tendência meteorológica para os próximos 3 a 5 giros
    const nextRainAvg =
      rainIntensityCurve.slice(l, Math.min(totalLaps, l + 4)).reduce((acc, v) => acc + v, 0) /
      Math.max(1, Math.min(totalLaps, l + 4) - l)

    let weatherTrend: TrackWeatherState['weatherTrend'] = 'STABLE'
    if (rainIntensity < 10 && nextRainAvg >= 25) {
      weatherTrend = 'RAIN_APPROACHING'
    } else if (rainIntensity >= 10 && nextRainAvg > rainIntensity + 15) {
      weatherTrend = 'RAIN_INTENSIFYING'
    } else if (rainIntensity >= 25 && nextRainAvg < rainIntensity - 15) {
      weatherTrend = 'RAIN_EASING'
    } else if (rainIntensity < 10 && currentWaterMm > 0.4) {
      weatherTrend = 'TRACK_DRYING'
    }

    // Radar meteorológico com margem de incerteza (15% a 25%)
    let expectedRainInLaps: number | null = null
    let expectedRainPeakIntensityPct = 0
    for (let fLap = l + 1; fLap <= Math.min(totalLaps, l + 15); fLap++) {
      if (rainIntensityCurve[fLap - 1] >= 20) {
        expectedRainInLaps = fLap - l
        expectedRainPeakIntensityPct = rainIntensityCurve[fLap - 1]
        break
      }
    }

    let dryingEstimatedLaps: number | null = null
    if (rainIntensity < 10 && currentWaterMm > 0.3) {
      dryingEstimatedLaps = Math.max(1, Math.ceil(currentWaterMm / totalDryingPower))
    }

    const uncertaintyPct = 20
    let forecastMessage = 'Condições estáveis sem alterações relevantes nas próximas voltas.'
    if (expectedRainInLaps !== null && rainIntensity < 10) {
      forecastMessage = `Radar indica precipitação em aproximadamente ${expectedRainInLaps} voltas (margem ±2 voltas).`
    } else if (weatherTrend === 'RAIN_INTENSIFYING') {
      forecastMessage =
        'Chuva se intensificando nos próximos minutos. Condições de pista devem piorar.'
    } else if (weatherTrend === 'RAIN_EASING') {
      forecastMessage = 'Chuva diminuindo. Escoamento e dispersão devem começar em breve.'
    } else if (weatherTrend === 'TRACK_DRYING') {
      forecastMessage = `Chuva cessou. Pista em processo de secagem (${currentWaterMm.toFixed(1)}mm restantes). Linha seca se formando.`
    }

    simulatedTrackStates.push({
      condition,
      rainIntensityPct: rainIntensity,
      trackWaterDepthMm: currentWaterMm,
      trackWaterLevel: currentWaterLevel,
      precipitationState: mapIntensityToPrecipitationState(rainIntensity),
      trackWaterCondition: mapWaterLevelToCondition(currentWaterLevel),
      dryLineFormationPct: dryLinePct,
      drainageRate: Math.round(totalDryingPower * 100) / 100,
      airTempC: airTemp,
      trackTempC: trackTemp,
      sectorGrip: [s1Grip, s2Grip, s3Grip],
      weatherTrend,
      forecastRadar: {
        expectedRainInLaps,
        expectedRainPeakIntensityPct,
        dryingEstimatedLaps,
        uncertaintyPct,
        forecastMessage,
      },
    })
  }

  return (lap: number) => {
    const idx = Math.max(0, Math.min(totalLaps - 1, lap - 1))
    return (
      simulatedTrackStates[idx] || {
        condition: 'SECO',
        rainIntensityPct: 0,
        trackWaterDepthMm: 0,
        trackWaterLevel: 0,
        precipitationState: 'DRY',
        trackWaterCondition: 'SECA',
        dryLineFormationPct: 100,
        drainageRate: 0.5,
        airTempC: 24,
        trackTempC: 34,
        sectorGrip: [1, 1, 1],
      }
    )
  }
}

/**
 * WEATHER-DYNAMIC-01A: Adequação contínua do composto à condição da pista.
 * Aplica os mesmos princípios físicos para humanos e IA:
 * - Slicks em pista molhada (w >= 2.0mm): perda severa de aderência (até +8.5s) e risco de aquaplanagem / rodada.
 * - Slicks em pista úmida (0.5mm <= w < 2.0mm): perda progressiva de aderência (+1.8s a +3.8s) e risco moderado.
 * - Intermediários em pista úmida (0.5mm <= w < 2.5mm): faixa ideal (tempo neutro / delta 0).
 * - Intermediários em pista seca (w < 0.5mm): superaquecimento severo (+3.4s) e degradação multiplicada por 2.5x.
 * - Pneus de Chuva Extrema (WET): imbatíveis em lâmina alta (w >= 2.5mm); desvantagem pesada e desgaste extremo no seco (+6.2s, 3.0x).
 * - A formação de trilho seco (dryLineFormationPct) atenua o tempo de slicks e acelera a destruição de pneus de chuva.
 */
export function compoundVsTrackFitness(
  compound: TyreCompoundExtended,
  weather: TrackWeatherState,
  options?: {
    driverWetSkill?: number
    carGrip?: number
  },
): {
  paceDeltaS: number
  wearMultiplier: number
  riskMultiplier: number
  aquaplaningRisk?: number
  overheatingFactor?: number
  gripMultiplier?: number
} {
  // WEATHER-TYRE-02: Se weather contiver trackWaterLevel normalizado, usar evaluateTyreWeatherCompatibility
  const waterLevel =
    typeof weather.trackWaterLevel === 'number'
      ? weather.trackWaterLevel
      : Math.min(1.0, (weather.trackWaterDepthMm || 0) / 5.0)

  const compat = evaluateTyreWeatherCompatibility({
    tyreCompound: compound,
    precipitationIntensity: weather.rainIntensityPct || 0,
    trackWaterLevel: waterLevel,
    driverWetSkill: options?.driverWetSkill ?? 75,
    carGrip: options?.carGrip ?? 80,
  })

  // Integração com atenuação da linha seca
  const dryLineFrac = (weather.dryLineFormationPct || 0) / 100
  let adjustedPace = compat.lapTimePenalty
  if (compound !== 'INTERMEDIATE' && compound !== 'WET' && dryLineFrac > 0) {
    adjustedPace = Math.max(0, adjustedPace - dryLineFrac * 1.5)
  }

  return {
    paceDeltaS: Math.round(adjustedPace * 100) / 100,
    wearMultiplier: compat.degradationMultiplier,
    riskMultiplier: compat.incidentRiskMultiplier,
    aquaplaningRisk: compat.aquaplaningRisk,
    overheatingFactor: compat.overheatingFactor,
    gripMultiplier: compat.gripMultiplier,
  }
}

/** Fallback legado para referência e compatibilidade retroativa */
export function legacyCompoundVsTrackFitness(
  compound: TyreCompoundExtended,
  weather: TrackWeatherState,
): { paceDeltaS: number; wearMultiplier: number; riskMultiplier: number } {
  const w = weather.trackWaterDepthMm
  const dryLineFrac = (weather.dryLineFormationPct || 0) / 100 // 0.0 a 1.0

  if (compound === 'WET') {
    if (w >= 2.5) {
      // Condição ideal para pneus de chuva extrema (chuva torrencial)
      return {
        paceDeltaS: 0,
        wearMultiplier: CANONICAL_WEATHER_TYRE_WEAR_CONFIG.WET.HEAVY_WATER_WEAR,
        riskMultiplier: 0.75,
      }
    }
    if (w >= 1.0) {
      // Pista intermediária/úmida: aceitável, mas inter é mais rápido
      return {
        paceDeltaS: 1.6,
        wearMultiplier: CANONICAL_WEATHER_TYRE_WEAR_CONFIG.WET.MODERATE_WATER_WEAR,
        riskMultiplier: 0.95,
      }
    }
    if (w >= 0.4) {
      // Pista secando: superaquecimento
      return {
        paceDeltaS: 3.8 + dryLineFrac * 1.5,
        wearMultiplier: CANONICAL_WEATHER_TYRE_WEAR_CONFIG.WET.DAMP_WATER_WEAR + dryLineFrac * 0.8,
        riskMultiplier: 1.4,
      }
    }
    // Pista seca: degradação destrutiva e tempo lento
    return {
      paceDeltaS: 6.2,
      wearMultiplier: CANONICAL_WEATHER_TYRE_WEAR_CONFIG.WET.DRY_TRACK_WEAR,
      riskMultiplier: 2.2,
    }
  }

  if (compound === 'INTERMEDIATE') {
    if (w >= 2.8) {
      // Água demais para intermediários: risco de aquaplanagem
      return {
        paceDeltaS: 3.5,
        wearMultiplier: CANONICAL_WEATHER_TYRE_WEAR_CONFIG.INTERMEDIATE.TOO_WET_WEAR,
        riskMultiplier: 2.1,
      }
    }
    if (w >= 0.6 && w < 2.8) {
      // Janela dourada dos intermediários
      return {
        paceDeltaS: 0,
        wearMultiplier: CANONICAL_WEATHER_TYRE_WEAR_CONFIG.INTERMEDIATE.GOLDEN_WINDOW_WEAR,
        riskMultiplier: 0.9,
      }
    }
    if (w >= 0.2 && w < 0.6) {
      // Pista quase seca: começam a sofrer com superaquecimento
      const dryPenalty = (1 - w / 0.6) * 2.2
      return {
        paceDeltaS: 1.4 + dryPenalty,
        wearMultiplier:
          CANONICAL_WEATHER_TYRE_WEAR_CONFIG.INTERMEDIATE.NEAR_DRY_WEAR + dryLineFrac * 0.9,
        riskMultiplier: 1.2,
      }
    }
    // Totalmente seco
    return {
      paceDeltaS: 3.5,
      wearMultiplier: CANONICAL_WEATHER_TYRE_WEAR_CONFIG.INTERMEDIATE.DRY_TRACK_WEAR,
      riskMultiplier: 1.6,
    }
  }

  // Slicks (SOFT, MEDIUM, HARD)
  if (w >= 2.5) {
    // Dilúvio / muita água acumulada: perigosíssimo
    return {
      paceDeltaS: 9.5,
      wearMultiplier: CANONICAL_WEATHER_TYRE_WEAR_CONFIG.SLICK.TORRENTIAL_WEAR,
      riskMultiplier: 3.6,
    }
  }
  if (w >= 1.2) {
    // Pista molhada: grande desvantagem, mas trilho seco ajuda minimamente
    const relief = dryLineFrac * 1.8
    return {
      paceDeltaS: Math.max(2.5, 6.2 - relief),
      wearMultiplier: CANONICAL_WEATHER_TYRE_WEAR_CONFIG.SLICK.WET_TRACK_WEAR,
      riskMultiplier: Math.max(1.5, 2.8 - dryLineFrac * 0.9),
    }
  }
  if (w >= 0.4) {
    // Pista úmida / transição: slicks perdem tempo, mas podem ser sustentáveis se secando rápido
    const relief = dryLineFrac * 1.5
    return {
      paceDeltaS: Math.max(0.6, 2.8 - relief),
      wearMultiplier: CANONICAL_WEATHER_TYRE_WEAR_CONFIG.SLICK.DAMP_TRACK_WEAR,
      riskMultiplier: Math.max(1.1, 1.8 - dryLineFrac * 0.6),
    }
  }

  // Pista seca (w < 0.4mm)
  return {
    paceDeltaS: 0,
    wearMultiplier: CANONICAL_WEATHER_TYRE_WEAR_CONFIG.SLICK.DRY_TRACK_WEAR,
    riskMultiplier: 1.0,
  }
}

/** Calcula o tempo de troca de pneus variável por nível do Centro de Pit-Stop + variação probabilística determinística. */
export function computeVariableCrewTime(
  rng: () => number,
  pitCenterLevel: number,
): { crewTimeS: number; serviceError: PitStopRecord['serviceError'] } {
  // Base por nível do Centro de Pit-Stop (1 ruim .. 5 impecável)
  const levelBase = 2.05 + (5 - pitCenterLevel) * 0.22 // Nv5=2.05s .. Nv1=2.93s
  const variance = (rng() - 0.5) * 0.7 // variação probabilística determinística por seed
  let crewTimeS = Math.round((levelBase + variance) * 100) / 100

  // Erros de atendimento determinísticos: chance cresce conforme nível menor
  const errorRoll = rng()
  const errorChance = 0.03 + (5 - pitCenterLevel) * 0.035 // Nv5=3% .. Nv1=17%
  let serviceError: PitStopRecord['serviceError'] = null
  if (errorRoll < errorChance) {
    const pick = rng()
    if (pick < 0.45) {
      serviceError = 'WHEEL_STUCK'
      crewTimeS = Math.round((crewTimeS + 2.6 + rng() * 2.2) * 100) / 100
    } else if (pick < 0.8) {
      serviceError = 'SLOW_STOP'
      crewTimeS = Math.round((crewTimeS + 1.4 + rng() * 1.6) * 100) / 100
    } else {
      serviceError = 'UNSAFE_RELEASE'
      crewTimeS = Math.round((crewTimeS + 0.8 + rng() * 0.8) * 100) / 100
    }
  }
  return { crewTimeS: Math.max(1.4, crewTimeS), serviceError }
}

/**
 * Gera inventário físico canônico de pneus por piloto para a corrida
 */
export function generateInitialTyreInventory(
  driverId: string,
  carIndex?: 1 | 2,
): PhysicalTyreSet[] {
  const sets: PhysicalTyreSet[] = []

  // Soft: 5 conjuntos novos
  for (let idx = 0; idx < 5; idx++) {
    sets.push({
      id: `tyre_${driverId}_SOFT_${idx + 1}`,
      compound: 'SOFT',
      setNumber: idx + 1,
      wearPct: 0,
      lifePct: 100,
      condition: 'NOVO',
      isAvailable: true,
      allocatedToDriverId: driverId,
      allocatedToCarIndex: carIndex,
      lapsUsed: 0,
    })
  }

  // Medium: 4 conjuntos novos
  for (let idx = 0; idx < 4; idx++) {
    sets.push({
      id: `tyre_${driverId}_MEDIUM_${idx + 1}`,
      compound: 'MEDIUM',
      setNumber: idx + 1,
      wearPct: 0,
      lifePct: 100,
      condition: 'NOVO',
      isAvailable: true,
      allocatedToDriverId: driverId,
      allocatedToCarIndex: carIndex,
      lapsUsed: 0,
    })
  }

  // Hard: 4 conjuntos novos
  for (let idx = 0; idx < 4; idx++) {
    sets.push({
      id: `tyre_${driverId}_HARD_${idx + 1}`,
      compound: 'HARD',
      setNumber: idx + 1,
      wearPct: 0,
      lifePct: 100,
      condition: 'NOVO',
      isAvailable: true,
      allocatedToDriverId: driverId,
      allocatedToCarIndex: carIndex,
      lapsUsed: 0,
    })
  }

  // Intermediate: 3 conjuntos novos
  for (let idx = 0; idx < 3; idx++) {
    sets.push({
      id: `tyre_${driverId}_INTERMEDIATE_${idx + 1}`,
      compound: 'INTERMEDIATE',
      setNumber: idx + 1,
      wearPct: 0,
      lifePct: 100,
      condition: 'NOVO',
      isAvailable: true,
      allocatedToDriverId: driverId,
      allocatedToCarIndex: carIndex,
      lapsUsed: 0,
    })
  }

  // Wet: 3 conjuntos novos
  for (let idx = 0; idx < 3; idx++) {
    sets.push({
      id: `tyre_${driverId}_WET_${idx + 1}`,
      compound: 'WET',
      setNumber: idx + 1,
      wearPct: 0,
      lifePct: 100,
      condition: 'NOVO',
      isAvailable: true,
      allocatedToDriverId: driverId,
      allocatedToCarIndex: carIndex,
      lapsUsed: 0,
    })
  }

  return sets
}

const FIA_POINTS_SCALE = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1]
const FIA_SPRINT_POINTS_SCALE = [8, 7, 6, 5, 4, 3, 2, 1]

export function initializeInteractiveRaceState(
  careerId: string,
  eventId: string,
  circuit: Circuit,
  seed: string,
  competitors: CompetitorEntry[],
  startingGrid: QualifyingDriverResult[],
  playerSetups?: {
    car1?: CarSetupConfig
    car2?: CarSetupConfig
  },
  strategy?: {
    confirmedPlan?: RaceStrategyPlan
    pitCenterLevels?: Record<string, number>
    inheritedTyreInventory?: Record<string, PhysicalTyreSet[]>
    playerMechanicalSetups?: {
      car1?: CarMechanicalSetup
      car2?: CarMechanicalSetup
    }
  },
  options?: {
    isSprintRace?: boolean
    overrideTotalLaps?: number
    baseWeatherCondition?: 'SECO' | 'NUBLADO' | 'CHUVA_LEVE' | 'CHUVA_MODERADA' | 'CHUVA_FORTE'
    playerMechanicalSetups?: {
      car1?: CarMechanicalSetup
      car2?: CarMechanicalSetup
    }
    /**
     * INJURY-PAUSE-01: lesões vigentes por piloto (driverId -> registro).
     * O motor não fala com o banco, então quem abre a sessão injeta aqui o que
     * o `injuryLedger` tem. Sem isto o box de pausa não tem o que mostrar.
     */
    injuryRoster?: Record<string, unknown>
    /**
     * RACE-PROCEDURE-01 (25/12/2026) — QUEM LARGA DO PIT LANE.
     *
     * Pedido do dono: "se vc quiser parar nos boxes para novos ajustes ou troca
     * de pneus vc larga dos boxes, por ultimo".
     *
     * Lista de `driverId` que optaram por entrar nos boxes antes da volta de
     * apresentação. Regra esportiva (FIA, regulamento desportivo art. 44): quem
     * larga do pit lane sai SEMPRE atrás de todo o grid, nunca no meio dele.
     *
     * A aplicação é feita aqui, na inicialização, porque é o único momento em
     * que a ordem de largada pode ser definida sem reescrever resultado: a
     * classificação já está homologada e o grid é montado a partir dela.
     */
    pitLaneStarters?: string[]
  },
): InteractiveRaceSessionState {
  const isSprintRace = Boolean(options?.isSprintRace)
  const rng = createRNG(isSprintRace ? `SPRINT_${seed}` : `RACE_${seed}`)
  const totalLaps = options?.overrideTotalLaps ?? (circuit.voltas || 50)
  const mechanicalSetups = options?.playerMechanicalSetups || strategy?.playerMechanicalSetups

  const weatherFn = options?.baseWeatherCondition
    ? computeSessionWeatherSimulation(
        circuit.id || circuit.nome,
        totalLaps,
        isSprintRace ? `SPRINT_${seed}` : `RACE_${seed}`,
        options.baseWeatherCondition,
      )
    : undefined
  const lap1Weather = weatherFn ? adaptSimulationLapWeatherToTrackWeather(weatherFn(1)) : undefined

  const circuitIdealSetup = getCircuitIdealSetup(circuit)

  // GRID-LESAO-03 (15/11/2026) — O GRID PODE CONTER QUEM NÃO ESTÁ NA LISTA.
  //
  // ERRO EM PRODUÇÃO (duas vezes): "Cannot read properties of undefined
  // (reading 'isPlayerTeam')" ao abrir o painel da corrida. Causa medida: esta
  // linha fazia
  //     const comp = competitors.find(...)!      <- o "!" só silencia o TypeScript
  // e quando o piloto do grid não estava na lista de competidores, `comp` era
  // `undefined` e o acesso seguinte estourava. O `!` transformou uma
  // inconsistência de dados em crash, em vez de erro compreensível.
  //
  // Já corrigi os produtores (grid e lista agora conversam), mas o motor não deve
  // depender disso: ele RECEBE as duas listas e precisa sobreviver a divergência.
  // Aqui o grid manda — quem vai largar é quem está nele. O competidor ausente é
  // sintetizado a partir do próprio grid, preservando equipe e cockpit.
  /**
   * RESERVE-HERDA-CARRO-01 (16/11/2026) — REGRA DO DONO:
   * «kimi, o piloto reserva, não está com seu tempo e desgaste computado. tem que
   *  ser como se fosse do carro que ele substituiu. veja que o carro é o mesmo,
   *  o que trocou foi o piloto».
   *
   * MEDIDO na R18 (Marina Bay): `pil_0003` (Kimi Antonelli, substituto da Kaylee)
   * estava com `teamId: ''`, `carIndex: null`, `tyreWearPct: null`,
   * `totalAccumulatedTimeS: null` — ou seja, NÃO herdou o carro. Sintomas na tela:
   * «NaN% dsg», «Líder» e uma posição falsa; e a homologação não conseguia
   * ordená-lo (tempo nulo).
   *
   * CAUSA RAIZ (aqui): quando o piloto do grid não está na lista de competidores,
   * este bloco sintetizava um competidor VAZIO — sem equipe, sem carro, sem
   * atributos. O reserva é exatamente esse caso: a lista de competidores é montada
   * por EQUIPE/titular e o substituto chega depois, pelo grid.
   *
   * CORREÇÃO: o competidor ausente é resolvido pelo CARRO. Procura-se quem ocupa
   * o mesmo cockpit (equipe + carIndex) e herda-se o carro dele; só então, se
   * nada existir, sintetiza-se. O piloto muda, o carro é o mesmo — como no box.
   */
  const acharCompetidorDoCockpit = (
    gridItem: Record<string, unknown>,
  ): CompetitorEntry | undefined => {
    const dbId = String(gridItem.driverId || '')
    const direto = competitors.find((c) => c.driverId === dbId)
    if (direto) return direto

    const g = gridItem as {
      teamId?: string
      teamName?: string
      carIndex?: number
      replacedDriverId?: string
      isSubstitute?: boolean
    }

    // 1) O titular substituído ainda está na lista de competidores: o carro é o dele.
    if (g.replacedDriverId) {
      const doTitular = competitors.find((c) => c.driverId === g.replacedDriverId)
      if (doTitular) return doTitular
    }

    // 2) Mesmo cockpit: mesma equipe (por teamId ou nome) e mesmo carIndex.
    const teamId = String(g.teamId || '')
    const teamName = String(g.teamName || '')
    const carIndex = Number(g.carIndex) || 0
    if ((teamId || teamName) && carIndex) {
      const doCockpit = competitors.find(
        (c) =>
          (teamId ? String(c.teamId) === teamId : String(c.teamName) === teamName) &&
          Number(c.carIndex) === carIndex,
      )
      if (doCockpit) return doCockpit
    }

    // 3) Mesma equipe (primeiro carro encontrado) — último recurso antes de sintetizar.
    if (teamId || teamName) {
      return competitors.find((c) =>
        teamId ? String(c.teamId) === teamId : String(c.teamName) === teamName,
      )
    }
    return undefined
  }

  const driversState: InteractiveDriverRuntimeState[] = startingGrid.map((gridItem) => {
    const encontrado = acharCompetidorDoCockpit(gridItem as unknown as Record<string, unknown>)
    const g = gridItem as unknown as {
      driverId?: string
      driverName?: string
      driverShort?: string
      teamId?: string
      teamName?: string
      carIndex?: number
      isPlayerTeam?: boolean
      isSubstitute?: boolean
      replacedDriverId?: string
    }
    const comp: CompetitorEntry = encontrado
      ? // O piloto é do grid; o CARRO e a equipe vêm do cockpit que ele ocupa.
        ({
          ...encontrado,
          driverId: String(g.driverId || encontrado.driverId),
          driverName: String(g.driverName || encontrado.driverName),
          driverShort: String(g.driverShort || encontrado.driverShort || ''),
        } as CompetitorEntry)
      : ({
          driverId: gridItem.driverId,
          driverName: g.driverName || gridItem.driverId,
          driverShort: g.driverShort || String(gridItem.driverId).slice(-3).toUpperCase(),
          teamId: g.teamId || '',
          teamName: g.teamName || '',
          teamCode: (gridItem as unknown as { teamCode?: string }).teamCode || '',
          teamColor: (gridItem as unknown as { teamColor?: string }).teamColor || '#4f46e5',
          carIndex: Number(g.carIndex) || 1,
          isPlayerTeam: Boolean(g.isPlayerTeam),
          racePace: 78,
          qualifyingPace: 78,
          consistency: 78,
        } as unknown as CompetitorEntry)

    if (!encontrado) {
      console.warn(
        '[GRID-LESAO-03] piloto do grid sem competidor correspondente; sintetizado: ' +
          gridItem.driverId,
      )
    }

    const isPlayer = comp.isPlayerTeam
    const canonicalDriverId = findCanonicalDriver(comp.driverId)?.id || comp.driverId
    const matchedDriverPlan = isPlayer
      ? strategy?.confirmedPlan?.drivers.find((p) => {
          const pCanon = findCanonicalDriver(p.driverId)?.id || p.driverId
          return pCanon === canonicalDriverId
        })
      : undefined

    const playerCfg =
      isPlayer && !matchedDriverPlan
        ? comp.carIndex === 1
          ? playerSetups?.car1
          : comp.carIndex === 2
            ? playerSetups?.car2
            : undefined
        : undefined

    let startCompound: TyreCompound = 'MEDIUM'
    let plannedStop = Math.floor(totalLaps * 0.42)
    let nextCompound: TyreCompound = 'HARD'
    let aggression: PaceMode = 'BALANCED'

    if (matchedDriverPlan) {
      // TYRE-START-BUG-01 / STARTING-TYRE-ID-01:
      // Quando existe entrada do plano para o piloto do jogador, o composto/jogo de largada vem
      // EXCLUSIVAMENTE do plano (startingTyreSetId -> localizar no inventário do piloto correto -> compound).
      // setups.startingTyre default da página NUNCA sobrescreve plano confirmado.
      const explicitSetId =
        matchedDriverPlan.startingTyreSetId || matchedDriverPlan.stints[0]?.tyreSetId
      if (!explicitSetId) {
        throw new Error('Escolha o jogo de pneus que será utilizado na largada.')
      }

      let physicalCompound: TyreCompound | undefined
      if (strategy?.inheritedTyreInventory) {
        // Isolamento estrito por piloto/carro: busca apenas no inventário deste piloto (ID bruto ou canônico)
        const driverSets =
          strategy.inheritedTyreInventory[comp.driverId] ||
          strategy.inheritedTyreInventory[canonicalDriverId]
        const found = driverSets?.find((s) => s.id === explicitSetId)
        if (found) {
          if (
            found.allocatedToCarIndex &&
            comp.carIndex &&
            found.allocatedToCarIndex !== comp.carIndex
          ) {
            throw new Error(
              'O jogo de pneus selecionado para a largada não está mais disponível. Revise a estratégia antes de iniciar a corrida.',
            )
          }
          if (found.isAvailable === false) {
            throw new Error(
              'O jogo de pneus selecionado para a largada não está mais disponível. Revise a estratégia antes de iniciar a corrida.',
            )
          }
          if (found.compound) {
            physicalCompound = found.compound as TyreCompound
          }
        } else {
          // Jogo não encontrado no inventário do piloto correto: lançar erro de validação (bloqueia largada)
          throw new Error(
            'O jogo de pneus selecionado para a largada não está mais disponível. Revise a estratégia antes de iniciar a corrida.',
          )
        }
      }

      startCompound =
        physicalCompound ||
        (matchedDriverPlan.startingCompound as TyreCompound) ||
        (matchedDriverPlan.stints[0]?.compound as TyreCompound) ||
        'HARD'

      const stopStints = matchedDriverPlan.stints.filter((s) => s.stintIndex > 0)
      plannedStop = stopStints[0]?.plannedStartLap || Math.floor(totalLaps * 0.42)
      nextCompound =
        (stopStints[0]?.compound as TyreCompound) || (startCompound === 'HARD' ? 'MEDIUM' : 'HARD')
      aggression = matchedDriverPlan.paceMode || 'BALANCED'
    } else if (isPlayer && strategy?.confirmedPlan) {
      // Havia um plano confirmado da equipe, mas não foi possível casar este piloto do jogador canonicamente
      throw new Error(
        `Plano de estratégia não encontrado para o piloto ${comp.driverShort || comp.driverName}. Escolha o jogo de pneus antes de iniciar.`,
      )
    } else if (playerCfg) {
      // setups da página aplicáveis apenas para piloto SEM entrada no plano confirmado
      startCompound = playerCfg.startingTyre
      plannedStop = playerCfg.plannedStopLap
      nextCompound = playerCfg.secondTyre
      aggression = playerCfg.aggression
    } else if (isPlayer) {
      // Sessão sem plano confirmado e sem setup explícito
      startCompound = 'MEDIUM'
      plannedStop = Math.floor(totalLaps * 0.42)
      nextCompound = 'HARD'
      aggression = 'BALANCED'
    } else {
      // IA: estratégia com dispersão determinística
      if (lap1Weather) {
        // Seleção via compoundVsTrackFitness sensível à condição climática da pista
        const dWet = compoundVsTrackFitness('WET', lap1Weather).paceDeltaS
        const dInter = compoundVsTrackFitness('INTERMEDIATE', lap1Weather).paceDeltaS
        const dSlick = compoundVsTrackFitness('MEDIUM', lap1Weather).paceDeltaS
        const minDelta = Math.min(dWet, dInter, dSlick)
        const roll = rng()

        if (dWet === minDelta && dInter > minDelta + 1.0) {
          // Chuva extrema: WET ideal, 15% aposta em INTERMEDIATE
          startCompound = roll < 0.85 ? 'WET' : 'INTERMEDIATE'
        } else if (dInter === minDelta && dWet > minDelta + 0.8 && dSlick > minDelta + 1.0) {
          // Pista molhada/intermediária clara
          if (roll < 0.8) startCompound = 'INTERMEDIATE'
          else if (roll < 0.93) startCompound = 'WET'
          else startCompound = 'MEDIUM'
        } else if (dInter === minDelta && dSlick <= minDelta + 2.5) {
          // Transição
          if (roll < 0.7) startCompound = 'INTERMEDIATE'
          else if (roll < 0.9) startCompound = 'MEDIUM'
          else startCompound = 'WET'
        } else if (dSlick === minDelta && dInter > minDelta + 1.5) {
          // Seco / quase seco
          if (gridItem.position <= 5) {
            startCompound = roll > 0.4 ? 'MEDIUM' : 'SOFT'
          } else if (gridItem.position > 15) {
            startCompound = roll > 0.5 ? 'HARD' : 'MEDIUM'
          } else {
            startCompound = 'MEDIUM'
          }
        } else if (dSlick === minDelta) {
          if (gridItem.position <= 5) {
            startCompound = roll > 0.4 ? 'MEDIUM' : 'SOFT'
          } else if (gridItem.position > 15) {
            startCompound = roll > 0.5 ? 'HARD' : 'MEDIUM'
          } else {
            startCompound = 'MEDIUM'
          }
        } else {
          // Empate / limites
          if (minDelta === dWet) startCompound = 'WET'
          else if (minDelta === dInter) startCompound = 'INTERMEDIATE'
          else startCompound = 'MEDIUM'
        }

        // plannedStop/nextCompound seguem as regras atuais por composto
        if (startCompound === 'WET') {
          plannedStop = Math.floor(totalLaps * 0.38)
          nextCompound = 'INTERMEDIATE'
        } else if (startCompound === 'INTERMEDIATE') {
          plannedStop = Math.floor(totalLaps * 0.4)
          nextCompound = 'MEDIUM'
        } else if (startCompound === 'SOFT') {
          plannedStop = Math.floor(totalLaps * 0.3)
          nextCompound = 'HARD'
        } else if (startCompound === 'HARD') {
          plannedStop = Math.floor(totalLaps * 0.58)
          nextCompound = 'SOFT'
        } else {
          plannedStop = Math.floor(totalLaps * 0.42)
          nextCompound = 'HARD'
        }
      } else {
        if (gridItem.position <= 5) {
          startCompound = rng() > 0.4 ? 'MEDIUM' : 'SOFT'
          plannedStop =
            startCompound === 'SOFT' ? Math.floor(totalLaps * 0.3) : Math.floor(totalLaps * 0.45)
          nextCompound = 'HARD'
        } else if (gridItem.position > 15) {
          startCompound = rng() > 0.5 ? 'HARD' : 'MEDIUM'
          plannedStop =
            startCompound === 'HARD' ? Math.floor(totalLaps * 0.58) : Math.floor(totalLaps * 0.4)
          nextCompound = startCompound === 'HARD' ? 'SOFT' : 'HARD'
        } else {
          startCompound = 'MEDIUM'
          plannedStop = Math.floor(totalLaps * 0.42)
          nextCompound = 'HARD'
        }
      }
    }

    if (nextCompound === startCompound) {
      nextCompound = startCompound === 'HARD' ? 'MEDIUM' : 'HARD'
    }

    // CAR-COMPONENTS-01C3A: Cálculo canônico de perda aerodinâmica no início da sessão
    const circuitAeroSensitivity = getCircuitAeroSensitivity(circuit)
    const teamAeroFactor = getTeamAeroFactor(comp.aeroDownforce)
    const aeroWearPenaltyS = calculateAeroComponentLapPenalty(
      comp.installedFloorWearPct ?? 0,
      comp.installedDiffuserWearPct ?? 0,
      circuitAeroSensitivity,
      teamAeroFactor,
    )

    // FREIO-WEAR-PERF-01 (27/12/2026): o freio desgastado passa a custar tempo.
    //
    // Antes, a condição do freio entrava APENAS no risco agregado de falha. O dono
    // relatou "os freios estão mal e não falharam" — e era isso mesmo: o carro
    // freava igual com freio novo ou em 17%. Agora o desgaste vira segundos por
    // volta, modulados pela intensidade de frenagem do traçado.
    const brakeWearPenaltyS = brakeWearLapPenaltyForCircuit(
      comp.installedBrakeConditionPct ?? 100,
      brakingIntensityDoCircuito(circuit),
    )

    // SETUP-CAMBER-01E2A1: Extração do nível de cambagem e cálculo do delta de volta
    let carCamberLevel: number
    if (isPlayer) {
      const mechSetup = comp.carIndex === 1 ? mechanicalSetups?.car1 : mechanicalSetups?.car2
      if (mechSetup && typeof mechSetup.camberAngle === 'number') {
        const rawAngle = mechSetup.camberAngle
        carCamberLevel = rawAngle <= 0 ? camberDegreesToLevel(rawAngle) : rawAngle
      } else {
        carCamberLevel = 5.0
      }
    } else {
      // IA: perfil do circuito com dispersão determinística por piloto/engenheiro
      let driverSeedHash = 0
      for (let i = 0; i < comp.driverId.length; i++) {
        driverSeedHash = (driverSeedHash << 5) - driverSeedHash + comp.driverId.charCodeAt(i)
        driverSeedHash |= 0
      }
      const aiRng = createRNG(`CAMBER_AI_${circuit.id}_${comp.driverId}_${driverSeedHash}`)
      const aiOffset = (aiRng() - 0.5) * 1.5
      carCamberLevel = Math.max(
        1,
        Math.min(10, Math.round(circuitIdealSetup.camberAngle + aiOffset)),
      )
    }

    const camberEffects = calculateCamberPhysicalEffects({
      camberAngle: carCamberLevel,
      circuit,
      compound: startCompound,
    })
    const camberNetLapDeltaS = camberEffects.netLapTimeDeltaS

    // FRONT-WING-ADJUST-01 (25/12/2026): o grau de asa do setup do fim de semana.
    // A asa é o ÚNICO acerto que a FIA 2026 permite mexer em corrida (Apêndice
    // B2, 2.1), e o motor de corrida nunca a usou — só a cambagem. Sem esta
    // leitura, o ajuste no box não teria efeito nenhum no tempo de volta.
    const asaInicial = (() => {
      const mech = isPlayer
        ? comp.carIndex === 1
          ? mechanicalSetups?.car1
          : mechanicalSetups?.car2
        : null
      const v = Number(mech?.aeroWingAngle)
      return Number.isFinite(v) && v > 0 ? Math.round(v) : 5
    })()

    // CAR-CONDITION-LIVE-01 (28/12/2026) — A CONDIÇÃO PRECISA ENTRAR NO RUNTIME.
    //
    // Eu calculava a condição em `buildCompetitorsList` e no corpo do motor, mas
    // ela nunca era COPIADA para o objeto do piloto — medido no estado gravado:
    // `componentConditionPct` ausente em todos os 22 carros, e a tela continuava
    // mostrando 100%. Cálculo que não chega ao runtime não existe.
    const condicaoDasPecas =
      typeof (comp as { componentConditionPct?: number }).componentConditionPct === 'number'
        ? (comp as { componentConditionPct?: number }).componentConditionPct
        : comporCondicaoDoCarro(comp)

    return {
      driverId: comp.driverId,
      driverName: comp.driverName,
      driverShort: comp.driverShort,
      driverNumber: comp.driverNumber,
      teamId: comp.teamId,
      teamName: comp.teamName,
      teamCode: comp.teamCode,
      teamColor: comp.teamColor,
      isPlayerTeam: isPlayer,
      /** Condição do carro medida nas peças instaladas (undefined = sem leitura). */
      componentConditionPct: condicaoDasPecas,
      carIndex: comp.carIndex,
      qualifyingPace: comp.qualifyingPace,
      racePace: comp.racePace,
      consistency: comp.consistency,
      overtaking: comp.overtaking,
      defending: comp.defending,
      tyreManagement: comp.tyreManagement,
      starts: comp.starts,
      carPerformance: comp.carPerformance,
      enginePower: comp.enginePower,
      engineReliability: comp.engineReliability,
      startGridPos: gridItem.position,
      currentPosition: gridItem.position,
      currentCompound: startCompound,
      tyresUsed: [startCompound],
      tyreAgeLaps: 0,
      tyreWearPct: 0,
      pitStopsDone: 0,
      pitStopsHistory: [],
      stintLedger: [],
      // TEAM-ORDERS-01: começa sem ressentimento, com a asa do setup.
      weekendResentment: 0,
      activeFrontWingFlap: asaInicial,
      frontWingFlap: asaInicial,
      frontWingIdeal: idealFrontWingFlap(circuit),
      plannedStopsLaps: [plannedStop],
      plannedCompounds: [nextCompound],
      currentPaceMode: aggression,
      // RACE-LAP0-01 (16/11/2026) — O INTERVALO DA LARGADA É PRESERVADO, NÃO ZERADO.
      //
      // Antes: todos iniciavam com `totalAccumulatedTimeS: 0` e `gapToLeaderS: 0`,
      // enquanto o replay mostrava o gap da CLASSIFICAÇÃO (P22 = 4,808s na R19).
      // A mesma corrida tinha dois gaps diferentes.
      //
      // Correção: o tempo acumulado COMEÇA com o gap da classificação, e não com zero.
      // Isso não é maquiagem de exibição — é o que mantém o intervalo fisicamente
      // coerente do início ao fim: se o P22 larga 4,8s atrás, ele acumula 4,8s a mais
      // desde a volta 0, e o gap exibido em qualquer volta seguinte já inclui isso.
      //
      // Zerar e só "mostrar" o gap na volta 0 criaria um salto artificial na volta 1.
      // Este é o mesmo padrão já usado na relargada (`leaderBaseTime + gapToLeaderS`).
      totalAccumulatedTimeS:
        typeof (gridItem as unknown as { gapToLeaderS?: number }).gapToLeaderS === 'number'
          ? Math.max(0, Number((gridItem as unknown as { gapToLeaderS?: number }).gapToLeaderS))
          : Math.max(0, (gridItem.bestTimeS || 0) - (startingGrid[0]?.bestTimeS || 0)),
      currentLapTimeS: 0,
      fastestLapS: 9999,
      gapToLeaderS:
        typeof (gridItem as unknown as { gapToLeaderS?: number }).gapToLeaderS === 'number'
          ? Math.max(0, Number((gridItem as unknown as { gapToLeaderS?: number }).gapToLeaderS))
          : Math.max(0, (gridItem.bestTimeS || 0) - (startingGrid[0]?.bestTimeS || 0)),
      status: 'FINISHED',
      damage: {
        frontWingPct: 0,
        suspensionPct: 0,
        powerLossPct: 0,
        hasPuncture: false,
        needsWingReplacement: false,
      },
      // CAR-COMPONENTS-01C3A: Desgaste e penalidade inicial
      // PU-CONDITION-RACE-01: Condição física da PU instalada
      // AUSÊNCIA NÃO É PEÇA NOVA (28/12/2026): sem o dado de condição, o estado
      // nasce como `undefined` e o motor de quebra trata como caso desconhecido
      // (risco), em vez de fingir 100%.
      installedPuConditionPct:
        typeof comp.installedPuConditionPct === 'number' &&
        Number.isFinite(comp.installedPuConditionPct)
          ? comp.installedPuConditionPct
          : undefined,
      // PU-WEAR-LIVE-01: o valor que ANDA durante a prova. Nasce do mesmo dado, mas
      // com o valor de ausência resolvido (65) — e é ele que cai volta a volta.
      currentPuConditionPct:
        typeof comp.installedPuConditionPct === 'number' &&
        Number.isFinite(comp.installedPuConditionPct)
          ? comp.installedPuConditionPct
          : CONDICAO_PU_NAO_AUDITADA,
      installedPuComponentId: comp.installedPuComponentId,
      installedFloorWearPct: comp.installedFloorWearPct ?? 0,
      installedDiffuserWearPct: comp.installedDiffuserWearPct ?? 0,
      // CAR-CONDITION-LIVE-01 (28/12/2026) — CONDIÇÃO DO CARRO DE VERDADE.
      //
      // O dono apontou: "a condicao do carro esta 100%, verifica a funcao e se
      // funciona". A função existe (o painel lê `runtime.damage`), mas ela só
      // considera DANO DE ACIDENTE (asa, suspensão, perda de potência). Com o
      // carro sem acidente, o painel mostra "Íntegro" para sempre — mesmo com o
      // motor a 60%, o freio a 15% e o pneu no arame. Uma peça de 2026 que diz
      // "100%" para um carro gasto é um número inventado.
      //
      // Aqui nasce a condição REAL: média ponderada das peças instaladas, com peso
      // por importância mecânica (o motor pesa mais que o difusor). Sem o dado de
      // uma peça, ela entra como 0 — ausência continua sendo risco, não peça nova.
      // CAR-CONDITION-LIVE-01: se o competidor já traz a condição calculada nas
      // peças (buildCompetitorsList), ela manda; o cálculo local é a rede de
      // segurança para os casos em que a lista veio sem o campo.
      __componentConditionPct:
        typeof (comp as { componentConditionPct?: number }).componentConditionPct === 'number'
          ? (comp as { componentConditionPct?: number }).componentConditionPct
          : comporCondicaoDoCarro(comp),
      // CHASSIS-BREAKDOWN-01: risco agregado de falha por volta das peças genéricas
      // (gearbox, brakes, suspension, asas...) e o componente crítico — MESMA origem
      // canônica do batch: buildCompetitorsList calcula com
      // calculateGenericComponentsCombinedRisk sobre managedComponents/peças do jogador.
      genericComponentsRiskPerLap: comp.genericComponentsRiskPerLap ?? 0,
      criticalGenericComponent: comp.criticalGenericComponent,
      aeroWearPenaltyS,
      brakeWearPenaltyS,
      // CAR-CONDITION-LIVE-01: condição do carro vinda das peças, para a tela.
      componentConditionPct:
        typeof (comp as { componentConditionPct?: number }).componentConditionPct === 'number'
          ? (comp as { componentConditionPct?: number }).componentConditionPct
          : undefined,
      // SETUP-CAMBER-01E2A1: Cambagem específica do carro
      camberLevel: carCamberLevel,
      camberNetLapDeltaS,
    }
  })

  // RESERVE-HERDA-CARRO-01 (16/11/2026): saneamento final do estado inicial.
  //
  // Nenhum piloto pode entrar na corrida sem equipe, sem cockpit ou com desgaste
  // inválido — isso gerava "NaN% dsg", "Líder" falso e a homologação abortando por
  // tempo nulo. Aqui o estado é conferido e corrigido a partir do próprio grid,
  // que é a fonte mais confiável de equipe/cockpit.
  driversState.forEach((d, idx) => {
    const g = startingGrid[idx] as unknown as {
      teamId?: string
      teamName?: string
      carIndex?: number
    }
    if (!d.teamId && g?.teamId) d.teamId = String(g.teamId)
    if (!d.teamName && g?.teamName) d.teamName = String(g.teamName)
    if (!d.carIndex && g?.carIndex) d.carIndex = Number(g.carIndex) === 2 ? 2 : 1
    // Desgaste e tempo precisam ser números válidos desde a largada.
    if (typeof d.tyreWearPct !== 'number' || Number.isNaN(d.tyreWearPct)) d.tyreWearPct = 0
    if (typeof d.totalAccumulatedTimeS !== 'number' || Number.isNaN(d.totalAccumulatedTimeS)) {
      d.totalAccumulatedTimeS = 0
    }
    if (typeof d.currentLapTimeS !== 'number' || Number.isNaN(d.currentLapTimeS)) {
      d.currentLapTimeS = 0
    }
    // CHASSIS-BREAKDOWN-01: risco genérico precisa ser número finito — um valor
    // inválido (NaN/Infinity) dispararia a quebra garantida indevidamente (rng() < NaN é
    // false, mas Infinity quebraria todo piloto na volta 2).
    if (
      typeof d.genericComponentsRiskPerLap !== 'number' ||
      !Number.isFinite(d.genericComponentsRiskPerLap)
    ) {
      d.genericComponentsRiskPerLap = 0
    }
  })

  // RACE-CONTROL-01A: DNS Pré-Corrida determinístico (raro, ~0.08% por piloto, nunca equipe do jogador sem motivo)
  // DNS = piloto não iniciou a corrida (não deu nenhuma volta)
  const preRaceDnsIncidents: RaceIncidentRecord[] = []
  driversState.forEach((d) => {
    if (d.isPlayerTeam) return // Equipe humana nunca sofre DNS pré-corrida não provocado
    const dnsRoll = rng()
    const dnsChance = (100 - d.engineReliability) * 0.00004 // ~0.05% a 0.12%
    if (dnsRoll < dnsChance) {
      d.status = 'DNS'
      d.dnfLap = 0
      d.dnfReason = 'Falha no sistema hidráulico pré-largada (Não iniciou a corrida)'
      const incident: RaceIncidentRecord = {
        id: `inc_dns_${d.driverId}_${seed}`,
        seed,
        lap: 0,
        sector: 1,
        driverId: d.driverId,
        driverName: d.driverName,
        driverShort: d.driverShort,
        teamId: d.teamId,
        teamName: d.teamName,
        teamCode: d.teamCode,
        type: 'DNS_PRE_RACE',
        severity: 'SEVERE',
        component: 'HYDRAULICS',
        consequence: 'DNS',
        timeLossS: 0,
        performancePenaltyS: 0,
        description: `${d.driverShort} teve falha hidráulica antes da volta de formação e não largou.`,
        sportRestriction: 'DNS — Não iniciou a corrida.',
        yellowFlagGenerated: false,
        yellowFlagDurationLaps: 0,
        resolvedLap: 0,
        timestamp: new Date().toISOString(),
      }
      preRaceDnsIncidents.push(incident)
    }
  })

  // Inicializar inventário dos pilotos da equipe do jogador
  // Herda tyreInventory persistido do weekendProgress do fim de semana quando disponível;
  // gera do zero apenas como fallback
  const playerTyreInventory: Record<string, PhysicalTyreSet[]> = {}
  driversState
    .filter((d) => d.isPlayerTeam)
    .forEach((d) => {
      // TYRE-PLAN-ID-01: Canonicalização do ID do piloto no matching plano ↔ piloto ↔ carro ↔ inventário
      const canonicalDriverId = findCanonicalDriver(d.driverId)?.id || d.driverId

      // Resolver inventário herdado buscando por ID bruto ou ID canônico
      let inherited =
        strategy?.inheritedTyreInventory?.[d.driverId] ||
        strategy?.inheritedTyreInventory?.[canonicalDriverId]
      if (!inherited && strategy?.inheritedTyreInventory) {
        for (const [k, sets] of Object.entries(strategy.inheritedTyreInventory)) {
          if ((findCanonicalDriver(k)?.id || k) === canonicalDriverId) {
            inherited = sets
            break
          }
        }
      }

      const inv: PhysicalTyreSet[] =
        inherited && inherited.length > 0
          ? inherited.map((s) => ({ ...s }))
          : generateInitialTyreInventory(canonicalDriverId, d.carIndex)

      // Casar plano com o piloto/carro canonicalizado
      const driverPlan = strategy?.confirmedPlan?.drivers.find((p) => {
        const pCanon = findCanonicalDriver(p.driverId)?.id || p.driverId
        return pCanon === canonicalDriverId
      })

      // TYRE-START-BUG-01 / TYRE-PLAN-ID-01: Se há plano confirmado da equipe humana, NUNCA usar fallback cego!
      if (strategy?.confirmedPlan) {
        if (!driverPlan) {
          throw new Error(
            `Plano de estratégia não encontrado para o piloto ${d.driverShort || d.driverName}. Escolha o jogo de pneus antes de iniciar.`,
          )
        }

        const explicitStartSetId = driverPlan.startingTyreSetId || driverPlan.stints[0]?.tyreSetId

        // Plano legado humano sem startingTyreSetId explícito: bloquear e exigir seleção física
        if (!explicitStartSetId) {
          throw new Error('Escolha o jogo de pneus que será utilizado na largada.')
        }

        const startingSet = inv.find((s) => s.id === explicitStartSetId)
        if (!startingSet) {
          throw new Error(
            'O jogo de pneus selecionado para a largada não está mais disponível. Revise a estratégia antes de iniciar a corrida.',
          )
        }

        // Validação de alocação de carro e piloto: não cruzar jogos entre carros
        if (
          startingSet.allocatedToCarIndex &&
          d.carIndex &&
          startingSet.allocatedToCarIndex !== d.carIndex
        ) {
          throw new Error(
            'O jogo de pneus selecionado para a largada não está mais disponível. Revise a estratégia antes de iniciar a corrida.',
          )
        }

        if (
          startingSet.allocatedToDriverId &&
          (findCanonicalDriver(startingSet.allocatedToDriverId)?.id ||
            startingSet.allocatedToDriverId) !== canonicalDriverId
        ) {
          throw new Error(
            'O jogo de pneus selecionado para a largada não está mais disponível. Revise a estratégia antes de iniciar a corrida.',
          )
        }

        // Se o jogo não estiver disponível (esgotado, devolvido ou indisponível): bloquear
        if (startingSet.isAvailable === false) {
          throw new Error(
            'O jogo de pneus selecionado para a largada não está mais disponível. Revise a estratégia antes de iniciar a corrida.',
          )
        }

        // Instalar jogo físico exato: a condição real vem do inventário físico persistido
        startingSet.isAvailable = false
        d.currentTyreSetId = startingSet.id
        d.tyreWearPct = typeof startingSet.wearPct === 'number' ? startingSet.wearPct : 0
        d.currentCompound = startingSet.compound
        if (!d.tyresUsed.includes(startingSet.compound)) {
          d.tyresUsed = [startingSet.compound]
        }
      } else {
        // Fallback apenas quando NÃO há plano confirmado do jogador (ex: pilotos IA ou sessões automáticas)
        const explicitStartSetId = driverPlan?.stints[0]?.tyreSetId
        const targetCompound = driverPlan?.stints[0]?.compound || d.currentCompound

        let startingSet = explicitStartSetId
          ? inv.find((s) => s.id === explicitStartSetId && s.isAvailable) ||
            inv.find((s) => s.id === explicitStartSetId)
          : undefined

        if (!startingSet) {
          /**
           * TYRE-PICK-LEAST-WORN-01 (16/11/2026)
           *
           * O dono: «quando troca os pneus no pit não consigo escolher entre os
           * pneus do mesmo tipo, para ver o desgaste, e o jogo está colocando o
           * mais desgastado».
           *
           * CAUSA: `.find()` devolve o PRIMEIRO jogo do composto na ordem do
           * inventário — e o inventário é montado do mais antigo para o mais novo.
           * O primeiro é justamente o mais gasto.
           *
           * Agora a escolha automática pega o jogo com MENOR desgaste (e, no
           * empate, maior vida útil) entre os disponíveis do composto. É o que o
           * piloto faria no box: entre dois moles, o novo.
           */
          startingSet = [...inv]
            .filter((s) => s.compound === targetCompound && s.isAvailable)
            .sort((a, b) => {
              const wa = a.wearPct ?? 0
              const wb = b.wearPct ?? 0
              if (Math.abs(wa - wb) > 1e-4) return wa - wb
              const la = a.lifePct ?? Math.max(0, 100 - wa)
              const lb = b.lifePct ?? Math.max(0, 100 - wb)
              if (Math.abs(la - lb) > 1e-4) return lb - la
              return String(a.id).localeCompare(String(b.id))
            })[0]
        }

        if (startingSet) {
          startingSet.isAvailable = false
          d.currentTyreSetId = startingSet.id
          // TYRE-WEAR-NAN-02 (28/12/2026) — O NaN DA CLASSIFICAÇÃO AO VIVO.
          //
          // `d.tyreWearPct = startingSet.wearPct` atribuía SEM guarda. Um jogo de
          // pneus sem `wearPct` numérico deixava o campo `undefined` no piloto, e
          // `Math.round(undefined * 10) / 10` vira NaN — a coluna "Desgaste" da
          // Classificação ao Vivo imprimia "NaN% dsg" (Sprint do Canadá).
          //
          // A linha irmã acima já fazia certo com `typeof ... === 'number'`.
          d.tyreWearPct =
            typeof startingSet.wearPct === 'number' && Number.isFinite(startingSet.wearPct)
              ? startingSet.wearPct
              : 0
          d.currentCompound = startingSet.compound
          if (!d.tyresUsed.includes(startingSet.compound)) {
            d.tyresUsed = [startingSet.compound]
          }
        }
      }

      playerTyreInventory[d.driverId] = inv
      if (canonicalDriverId !== d.driverId) {
        playerTyreInventory[canonicalDriverId] = inv
      }
    })

  // Mensagens iniciais de rádio
  const initialRadio: LiveRadioMessage[] = [
    {
      id: `rad_${eventId}_l0_init`,
      lap: 0,
      channel: 'team',
      speaker: 'SYSTEM',
      text: `Rádio de Equipe: luzes apagadas em ${circuit.nome} — ${totalLaps} voltas pela frente!`,
      severity: 'info',
      timestamp: new Date().toISOString(),
    },
  ]

  const p1 = driversState.find((d) => d.isPlayerTeam && d.carIndex === 1)
  const p2 = driversState.find((d) => d.isPlayerTeam && d.carIndex === 2)

  // ===== RACE-STRATEGY-01: aplicar estratégia pré-corrida confirmada (plano, não obrigação) =====
  let strategyPlan: RaceStrategyPlan | undefined
  if (strategy?.confirmedPlan) {
    strategyPlan = strategy.confirmedPlan
    for (const plan of strategyPlan.drivers) {
      const planCanon = findCanonicalDriver(plan.driverId)?.id || plan.driverId
      const drv = driversState.find((d) => {
        const dCanon = findCanonicalDriver(d.driverId)?.id || d.driverId
        return dCanon === planCanon
      })
      if (!drv) continue
      drv.currentPaceMode = plan.paceMode
      const stopStints = plan.stints.filter((s) => s.stintIndex > 0)
      drv.plannedStopsLaps = stopStints.map((s) => s.plannedStartLap)
      drv.plannedCompounds = stopStints.map((s) => s.compound)
      // TYRE-START-BUG-01 / STARTING-TYRE-ID-01 / TYRE-PLAN-NO-RNG:
      // O ID físico de largada pode vir de startingTyreSetId canônico ou stints[0].tyreSetId
      const startingTyreSetId = plan.startingTyreSetId || plan.stints[0]?.tyreSetId
      const planDeclaredCompound = plan.startingCompound || plan.stints[0]?.compound

      if (startingTyreSetId) {
        drv.currentTyreSetId = startingTyreSetId
        // Busca ESTRITAMENTE no inventário deste piloto canônico (sem cruzar para outro piloto/carro)
        const driverInventory = playerTyreInventory[drv.driverId] || playerTyreInventory[planCanon]
        const invSet = driverInventory?.find((s) => s.id === startingTyreSetId)
        if (invSet) {
          if (
            invSet.allocatedToCarIndex &&
            drv.carIndex &&
            invSet.allocatedToCarIndex !== drv.carIndex
          ) {
            throw new Error(
              'O jogo de pneus selecionado para a largada não está mais disponível. Revise a estratégia antes de iniciar a corrida.',
            )
          }
          invSet.isAvailable = false
          drv.tyreWearPct = typeof invSet.wearPct === 'number' ? invSet.wearPct : 0
          // O composto REAL é o composto físico do jogo no inventário
          if (invSet.compound) {
            drv.currentCompound = invSet.compound
            if (!drv.tyresUsed.includes(invSet.compound)) drv.tyresUsed = [invSet.compound]
          }
        } else if (drv.isPlayerTeam) {
          // Bloqueio rigoroso se o jogo referenciado no plano não existir no inventário deste piloto
          throw new Error(
            'O jogo de pneus selecionado para a largada não está mais disponível. Revise a estratégia antes de iniciar a corrida.',
          )
        }
      } else if (drv.isPlayerTeam) {
        // Bloqueio regulamentar: equipe do jogador sem jogo físico explicitado
        throw new Error('Escolha o jogo de pneus que será utilizado na largada.')
      } else if (planDeclaredCompound) {
        drv.currentCompound = planDeclaredCompound
        if (!drv.tyresUsed.includes(planDeclaredCompound)) drv.tyresUsed = [planDeclaredCompound]
      }
    }
  }

  if (p1) {
    initialRadio.push({
      id: `rad_${eventId}_l0_p1`,
      lap: 0,
      channel: 'driver1',
      driverId: p1.driverId,
      speaker: 'ENGINEER',
      text: `Rádio: ${p1.driverShort} no grid, largando em ${p1.startGridPos}º com pneus ${p1.currentCompound}. Boa corrida!`,
      severity: 'info',
      timestamp: new Date().toISOString(),
    })
  }

  if (p2) {
    initialRadio.push({
      id: `rad_${eventId}_l0_p2`,
      lap: 0,
      channel: 'driver2',
      driverId: p2.driverId,
      speaker: 'ENGINEER',
      text: `Rádio: ${p2.driverShort} no grid, largando em ${p2.startGridPos}º com pneus ${p2.currentCompound}. Boa corrida!`,
      severity: 'info',
      timestamp: new Date().toISOString(),
    })
  }

  // ==========================================================================
  // RACE-PROCEDURE-01 (25/12/2026) — QUEM LARGA DO PIT LANE SAI POR ÚLTIMO.
  //
  // Pedido do dono: "se vc quiser parar nos boxes para novos ajustes ou troca de
  // pneus vc larga dos boxes, por ultimo".
  //
  // MOTIVO DE ESTAR AQUI, E NÃO NA TELA: a ordem de largada é do MOTOR. Se a
  // tela apenas desenhasse o carro no fim, o primeiro `advanceInteractiveLap`
  // recalcularia as posições pelo grid original (`startGridPos`) e a escolha
  // sumiria na volta 1 — o jogador pagaria o preço de ir aos boxes e não
  // receberia o benefício da troca. Aqui a posição de grid é reescrita de
  // verdade, e tudo o que vem depois herda a decisão.
  //
  // REGRA (FIA, regulamento desportivo art. 44): o carro que larga do pit lane
  // entra na pista DEPOIS de todo o grid, em qualquer circunstância.
  // ==========================================================================
  const pitLaneStarters = Array.isArray(options?.pitLaneStarters)
    ? options.pitLaneStarters.filter(Boolean)
    : []
  if (pitLaneStarters.length > 0) {
    const canon = (id: string) => findCanonicalDriver(id)?.id || id
    const alvo = new Set(pitLaneStarters.map((id) => canon(String(id))))

    const doPitLane = driversState.filter((d) => alvo.has(canon(String(d.driverId))))
    const doGrid = driversState.filter((d) => !alvo.has(canon(String(d.driverId))))

    if (doPitLane.length > 0) {
      // O grid mantém a ordem de classificação; quem sai do box vai atrás de
      // todos, na ordem de classificação ENTRE SI (não em ordem alfabética).
      doGrid.sort((a, b) => (Number(a.startGridPos) || 99) - (Number(b.startGridPos) || 99))
      doPitLane.sort((a, b) => (Number(a.startGridPos) || 99) - (Number(b.startGridPos) || 99))

      const reordenado = [...doGrid, ...doPitLane]
      for (let i = 0; i < reordenado.length; i++) {
        const d = reordenado[i]
        const posicaoFinal = i + 1
        d.startGridPos = posicaoFinal
        d.currentPosition = posicaoFinal
        // Viajou do pit lane: a mensagem de rádio diz o preço, em português claro.
        if (alvo.has(canon(String(d.driverId))) && d.isPlayerTeam) {
          initialRadio.push({
            id: `rad_${eventId}_pitlane_${d.driverId}`,
            lap: 0,
            channel: d.carIndex === 1 ? 'driver1' : 'driver2',
            speaker: 'ENGINEER',
            text:
              `${d.driverShort}, saímos do pit lane: você larga em ${posicaoFinal}º, ` +
              `atrás de todo o grid. O acerto foi feito — agora é recuperar na pista.`,
            severity: 'info',
            timestamp: new Date().toISOString(),
          })
        }
      }
      driversState.splice(0, driversState.length, ...reordenado)
    }
  }

  return {
    version: 2,
    careerId,
    eventId,
    circuitId: circuit.id,
    seed,
    totalLaps,
    currentSimulatedLap: 0,
    // RACE-PROCEDURE-01: registra no estado quem saiu do box, para a tela e o
    // relatório poderem auditar a decisão muito depois da largada.
    pitLaneStarters: pitLaneStarters.length > 0 ? pitLaneStarters : undefined,
    // INJURY-PAUSE-01: roster de lesões viaja com a sessão para o box de pausa
    // conseguir dizer "lesionado · retorna na etapa X" no corpo do incidente.
    injuryRoster: options?.injuryRoster || undefined,
    drivers: driversState,
    commands: [],
    radioMessages: initialRadio,
    isSprintRace,
    strategyPlan,
    pitCenterLevels: strategy?.pitCenterLevels,
    fastestLap: {
      driverId: '',
      driverName: '',
      teamName: '',
      lap: 0,
      timeS: 9999,
    },
    playerTyreInventory,
    pendingDecisions: [],
    weatherState: lap1Weather,
    pitStopHistory: [],
    activeYellowFlags: [],
    activeNeutralization: undefined,
    neutralizationsHistory: [],
    incidentsHistory: preRaceDnsIncidents,
    isFinished: false,
    isOfficialized: false,
  }
}

/**
 * BUG-WEATHER-DNF-LOCK (item 1): seleção do piloto-alvo da decisão climática por
 * ELEGIBILIDADE EFETIVA (status de prova), nunca pela posição Carro 1/Carro 2.
 *
 * Regra canônica:
 * - ambos os pilotos da equipe ativos -> avaliar a necessidade estratégica INDIVIDUAL
 *   de cada carro (composto vs. transição climática + desgaste) e escolher o mais
 *   crítico;
 * - só um ativo -> considerar exclusivamente esse piloto;
 * - ambos DNF/DNS -> NENHUMA decisão é gerada para a equipe.
 *
 * Pneus, desgaste e dados do box passam a corresponder ao piloto-alvo real, porque
 * todo o resto da decisão é construído a partir do driver retornado aqui.
 */
/**
 * CAR-CONDITION-LIVE-01 (28/12/2026) — CONDIÇÃO DO CARRO A PARTIR DAS PEÇAS.
 *
 * O painel do carro mostrava "Condição do carro 100%" com o carro gasto, porque
 * a função só olhava `damage` (asa/suspensão/potência, isto é, acidente). Peça
 * desgastada não é acidente — mas é condição do carro.
 *
 * PESOS: o que para o carro vale mais que o que só atrapalha.
 *   motor 3 · câmbio 2,5 · freio 2 · suspensão 2 · asa dianteira 1,5
 *   asa traseira 1,2 · assoalho 1 · difusor 0,8
 *
 * AUSÊNCIA = 0, mantendo a regra já homologada de que peça sem auditoria não pode
 * ser tratada como peça nova. Mas a média ponderada é SUAVIZADA: uma única peça
 * sem dado não derruba a leitura para zero, porque isso mentiria na outra direção.
 * Peças ausentes entram com o valor 0 apenas se nenhuma outra informar nada.
 */
function comporCondicaoDoCarro(comp: {
  installedPuConditionPct?: number
  installedFloorWearPct?: number
  installedDiffuserWearPct?: number
  installedBrakeConditionPct?: number
  installedGearboxConditionPct?: number
  installedSuspensionConditionPct?: number
  installedFrontWingConditionPct?: number
  installedRearWingConditionPct?: number
}): number | undefined {
  const pecas: Array<{ valor: number | undefined; peso: number }> = [
    { valor: comp.installedPuConditionPct, peso: 3 },
    { valor: comp.installedGearboxConditionPct, peso: 2.5 },
    { valor: comp.installedBrakeConditionPct, peso: 2 },
    { valor: comp.installedSuspensionConditionPct, peso: 2 },
    { valor: comp.installedFrontWingConditionPct, peso: 1.5 },
    { valor: comp.installedRearWingConditionPct, peso: 1.2 },
    {
      valor:
        typeof comp.installedFloorWearPct === 'number'
          ? 100 - comp.installedFloorWearPct
          : undefined,
      peso: 1,
    },
    {
      valor:
        typeof comp.installedDiffuserWearPct === 'number'
          ? 100 - comp.installedDiffuserWearPct
          : undefined,
      peso: 0.8,
    },
  ]

  let soma = 0
  let pesos = 0
  let temAlguma = false
  for (const p of pecas) {
    if (typeof p.valor !== 'number' || !Number.isFinite(p.valor)) continue
    temAlguma = true
    soma += Math.max(0, Math.min(100, p.valor)) * p.peso
    pesos += p.peso
  }
  if (!temAlguma) return undefined
  return Math.round((soma / pesos) * 10) / 10
}

export function selectWeatherDecisionTarget(
  p1Driver: InteractiveDriverRuntimeState | undefined,
  p2Driver: InteractiveDriverRuntimeState | undefined,
  ctx: { isRainCrossWetThreshold: boolean; isDryingCrossDryThreshold: boolean },
): InteractiveDriverRuntimeState | null {
  const candidates = [p1Driver, p2Driver].filter(
    (d): d is InteractiveDriverRuntimeState => Boolean(d) && d.status === 'FINISHED',
  )
  if (candidates.length === 0) return null
  if (candidates.length === 1) return candidates[0]
  const need = (d: InteractiveDriverRuntimeState): number => {
    const onSlick =
      d.currentCompound === 'SOFT' || d.currentCompound === 'MEDIUM' || d.currentCompound === 'HARD'
    const onWet = d.currentCompound === 'INTERMEDIATE' || d.currentCompound === 'WET'
    let n = 0
    if (ctx.isRainCrossWetThreshold && onSlick) n += 2
    if (ctx.isDryingCrossDryThreshold && onWet) n += 2
    return n + d.tyreWearPct / 100
  }
  return candidates.reduce((best, d) => (need(d) > need(best) ? d : best))
}

/**
 * Registra um comando interativo do jogador.
 * Protegido contra comandos retroativos e comandos repetidos.
 */
export function registerPlayerCommand(
  state: InteractiveRaceSessionState,
  command: Omit<DriverCommand, 'id' | 'status' | 'timestamp'>,
): { state: InteractiveRaceSessionState; command: DriverCommand; error?: string } {
  // Proibição de comandos retroativos: deve ter efeito apenas a partir da volta atual / próxima
  const effectiveLap = Math.max(state.currentSimulatedLap + 1, command.targetLap)

  const targetDriver = state.drivers.find((d) => d.driverId === command.driverId)
  if (!targetDriver) {
    const rejectedCmd: DriverCommand = {
      ...command,
      id: `cmd_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      targetLap: effectiveLap,
      status: 'REJECTED',
      rejectionReason: 'Piloto não encontrado',
      timestamp: new Date().toISOString(),
    }
    return { state, command: rejectedCmd, error: 'Piloto não encontrado' }
  }

  // BUG-WEATHER-DNF-LOCK (item 2): RESOLVE_DECISION de piloto DNF deve ser PROCESSADO —
  // encerra a decisão pendente, descarta a ação operacional de pit/estratégia e registra
  // mensagem informativa no rádio. Sem isso, a decisão órfã de um carro abandonado
  // bloqueia Play/velocidades/FIM/Oficializar para sempre (deadlock). Comandos
  // OPERACIONAIS (CALL_BOX, CANCEL_BOX, SET_PACE) de carro abandonado continuam rejeitados.
  const isResolveDecisionCmd = command.type === 'RESOLVE_DECISION'
  if (targetDriver.status !== 'FINISHED' && !isResolveDecisionCmd) {
    const rejectedCmd: DriverCommand = {
      ...command,
      id: `cmd_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      targetLap: effectiveLap,
      status: 'REJECTED',
      rejectionReason: 'Carro abandonou a prova',
      timestamp: new Date().toISOString(),
    }
    return { state, command: rejectedCmd, error: 'Carro abandonou a prova' }
  }

  const cmdId = `cmd_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`
  const newCmd: DriverCommand = {
    ...command,
    id: cmdId,
    targetLap: effectiveLap,
    driverName: targetDriver.driverName,
    driverShort: targetDriver.driverShort,
    status: 'PENDING',
    timestamp: new Date().toISOString(),
  }

  const channel: LiveRadioMessage['channel'] = targetDriver.carIndex === 1 ? 'driver1' : 'driver2'
  const newRadioMessages = [...state.radioMessages]
  let newPendingDecisions = [...state.pendingDecisions]

  // Clonar drivers de forma pura
  const updatedDrivers = state.drivers.map((d) => {
    if (d.driverId !== targetDriver.driverId) return d
    return {
      ...d,
      plannedStopsLaps: [...d.plannedStopsLaps],
      plannedCompounds: [...d.plannedCompounds],
      pitStopsHistory: [...(d.pitStopsHistory || [])],
      stintLedger: [...(d.stintLedger || [])],
      tyresUsed: [...d.tyresUsed],
    }
  })
  // RACE-LIVE-ISPLAYERTEAM-01: sem `!`. Segue o mesmo padrão já usado acima para
  // "piloto não encontrado": rejeita o comando com motivo, sem derrubar a corrida.
  const driverEncontrado = updatedDrivers.find((d) => d.driverId === targetDriver.driverId)
  if (!driverEncontrado) {
    console.warn(
      '[RACE-LIVE-ISPLAYERTEAM-01] comando de rádio sem piloto correspondente: ' +
        targetDriver.driverId,
    )
    const rejeitado: DriverCommand = {
      ...command,
      id: `cmd_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      driverId: targetDriver.driverId,
      targetLap: effectiveLap,
      status: 'REJECTED',
      rejectionReason: 'Piloto não encontrado',
      timestamp: new Date().toISOString(),
    }
    return { state, command: rejeitado, error: 'Piloto não encontrado' }
  }
  const driver = driverEncontrado

  if (command.type === 'CALL_BOX') {
    const targetComp = command.params.compound || 'HARD'
    // Confirmação no rádio
    newRadioMessages.push(
      {
        id: `rad_${cmdId}_eng`,
        lap: state.currentSimulatedLap,
        channel,
        driverId: driver.driverId,
        speaker: 'ENGINEER',
        text: `${driver.driverShort}, box nesta volta. Pneus ${targetComp === 'SOFT' ? 'macios' : targetComp === 'MEDIUM' ? 'médios' : 'duros'}.`,
        severity: 'info',
        timestamp: new Date().toISOString(),
      },
      {
        id: `rad_${cmdId}_drv`,
        lap: state.currentSimulatedLap,
        channel,
        driverId: driver.driverId,
        speaker: 'DRIVER',
        text: `Entendido, entrando nos boxes.`,
        severity: 'info',
        timestamp: new Date().toISOString(),
      },
    )

    // Agendar parada pendente no estado clonado do piloto
    driver.pendingPitStop = {
      scheduledLap: effectiveLap,
      targetCompound: targetComp,
      targetTyreSetId: command.params.tyreSetId,
      commandId: cmdId,
    }
  } else if (command.type === 'CANCEL_BOX') {
    if (driver.pendingPitStop) {
      driver.pendingPitStop = undefined
      // A posição na pista é derivada de `totalAccumulatedTimeS`, então esta é
      // a única forma de trocar ordem sem inventar um atalho.
      newRadioMessages.push(
        {
          id: `rad_${cmdId}_eng`,
          lap: state.currentSimulatedLap,
          channel,
          driverId: driver.driverId,
          speaker: 'ENGINEER',
          text: `${driver.driverShort}, cancele a entrada no box. Fique na pista!`,
          severity: 'warn',
          timestamp: new Date().toISOString(),
        },
        {
          id: `rad_${cmdId}_drv`,
          lap: state.currentSimulatedLap,
          channel,
          driverId: driver.driverId,
          speaker: 'DRIVER',
          text: `Copiado, mantendo na pista.`,
          severity: 'info',
          timestamp: new Date().toISOString(),
        },
      )
      newCmd.status = 'EXECUTED'
    } else {
      newCmd.status = 'REJECTED'
      newCmd.rejectionReason = 'Nenhuma parada agendada para cancelar'
    }
  } else if (command.type === 'SET_PACE') {
    const mode = command.params.paceMode || 'BALANCED'
    driver.currentPaceMode = mode
    newCmd.status = 'EXECUTED'

    let engText = `${driver.driverShort}, ritmo equilibrado.`
    let drvText = 'Entendido, mantendo ritmo.'
    if (mode === 'AGGRESSIVE') {
      engText = `${driver.driverShort}, modo de ataque liberado! Aumente o ritmo.`
      drvText = 'Copiado, vou tentar pressionar.'
    } else if (mode === 'CONSERVATIVE') {
      engText = `${driver.driverShort}, poupe os pneus. Precisamos estender o stint.`
      drvText = 'Entendido, gerenciando a borracha.'
    }

    newRadioMessages.push(
      {
        id: `rad_${cmdId}_eng`,
        lap: state.currentSimulatedLap,
        channel,
        driverId: driver.driverId,
        speaker: 'ENGINEER',
        text: engText,
        severity: mode === 'AGGRESSIVE' ? 'warn' : 'info',
        timestamp: new Date().toISOString(),
      },
      {
        id: `rad_${cmdId}_drv`,
        lap: state.currentSimulatedLap,
        channel,
        driverId: driver.driverId,
        speaker: 'DRIVER',
        text: drvText,
        severity: 'info',
        timestamp: new Date().toISOString(),
      },
    )
  } else if (command.type === 'TEAM_ORDER') {
    // TEAM-ORDERS-01 (25/12/2026): ordem para o companheiro deixar passar.
    // A decisão é do piloto (teamOrdersService), não do jogador: ele pode
    // cumprir, cumprir resmungando ou RECUSAR. Recusa não troca posição.
    const yieldId = command.params.yieldDriverId
    const benefitId = command.params.benefitDriverId
    const yielder = updatedDrivers.find((x) => x.driverId === yieldId)
    const beneficiary = updatedDrivers.find((x) => x.driverId === benefitId)

    if (!yielder || !beneficiary) {
      newCmd.status = 'REJECTED'
      newCmd.rejectionReason = 'Pilotos da ordem não encontrados'
    } else if (
      yielder.status !== 'FINISHED' ||
      beneficiary.status !== 'FINISHED' ||
      yielder.teamId !== beneficiary.teamId
    ) {
      newCmd.status = 'REJECTED'
      newCmd.rejectionReason = 'Ordem só vale entre carros da mesma equipe, ambos na prova'
    } else if (yielder.currentPosition !== beneficiary.currentPosition) {
      // TEAM-ORDER-ANY-POS (27/12/2026) — A ORDEM PASSA A VALER EM QUALQUER POSIÇÃO.
      //
      // RECLAMAÇÃO DO DONO: "tem o botão ordem para os pilotos, não sei se funciona
      // ou como funciona. tentei usar e não consegui" e "isso pode ocorrer
      // independente do top10".
      //
      // MEDIDO: a condição era `yielder.currentPosition < beneficiary.currentPosition`
      // — só valia quando quem cede estava NA FRENTE de quem recebe. Fora disso a
      // ordem voltava REJECTED "Pilotos da ordem não encontrados"... não: voltava
      // silenciosamente sem passar por nenhum ramo, porque o `else if` não casava
      // e o comando caía no fim com status PENDING. Na tela, nada acontecia.
      //
      // Agora qualquer par de companheiros vivos aceita a ordem. Se quem cede está
      // atrás, `decideTeamOrder` continua decidindo (e o piloto pode recusar) — só
      // não há troca de posição possível, e a resposta de rádio diz isso.
      const relKeyOrder = `${yielder.driverId}|${beneficiary.driverId}`
      // registerPlayerCommand não recebe o mapa pré-carregado de relações (quem o
      // tem é stepInteractiveRaceLap, linha 4096). Referenciar aqui era um
      // ReferenceError latente: sem o mapa, a relação é NEUTRAL — mesmo
      // comportamento homologado do cenário sem modificador.
      const relationScoreOrder: number | null = null
      const decisao = decideTeamOrder({
        yielder,
        beneficiary,
        lap: effectiveLap,
        seed: state.seed,
        relationScore: relationScoreOrder,
      })
      yielder.weekendResentment = decisao.resentment

      if (decisao.swapped) {
        const posCedida = yielder.currentPosition
        const posGanha = beneficiary.currentPosition
        yielder.currentPosition = posGanha
        beneficiary.currentPosition = posCedida
        yielder.totalAccumulatedTimeS = beneficiary.totalAccumulatedTimeS + 0.001
      }
      newCmd.status = 'EXECUTED'
      newCmd.params = { ...newCmd.params, orderOutcome: decisao.outcome } as typeof newCmd.params
      const canal: LiveRadioMessage['channel'] = yielder.carIndex === 1 ? 'driver1' : 'driver2'
      newRadioMessages.push(
        {
          id: `rad_${cmdId}_eng`,
          lap: effectiveLap,
          channel: canal,
          driverId: yielder.driverId,
          speaker: 'ENGINEER',
          text: decisao.engineerText,
          severity: 'warn',
          timestamp: new Date().toISOString(),
        },
        {
          id: `rad_${cmdId}_drv`,
          lap: effectiveLap,
          channel: canal,
          driverId: yielder.driverId,
          speaker: 'DRIVER',
          text: decisao.driverText,
          severity: decisao.swapped ? 'info' : 'error',
          timestamp: new Date().toISOString(),
        },
      )
      // O rádio acima já registra a decisão na íntegra. registerPlayerCommand não
      // tem canal de "eventos da volta" — quem alimenta isso é stepInteractiveRaceLap.
    } else {
      // TEAM-ORDER-ANY-POS: rede de segurança. Antes, se nenhum ramo casasse
      // (mesma posição), o comando ficava PENDING para sempre e a tela não dizia
      // nada — o jogador clicava e nada acontecia. Agora sempre há resposta.
      newCmd.status = 'REJECTED'
      newCmd.rejectionReason =
        'Os dois carros estão na mesma posição agora: não há posição a ceder. Tente na próxima volta.'
      newRadioMessages.push({
        id: `rad_${cmdId}_rej`,
        lap: effectiveLap,
        channel: yielder.carIndex === 1 ? 'driver1' : 'driver2',
        driverId: yielder.driverId,
        speaker: 'ENGINEER',
        text: `Ordem não aplicada: vocês estão na mesma posição. Não há o que ceder nesta volta.`,
        severity: 'warn',
        timestamp: new Date().toISOString(),
      })
    }
  } else if (command.type === 'SET_FRONT_WING') {
    // FRONT-WING-ADJUST-01 (25/12/2026): o ÚNICO acerto permitido em corrida pela
    // FIA 2026 (Apêndice B2, 2.1). Vale da PRÓXIMA parada em diante — nunca
    // retroativo — e custa 1,5s de serviço no box.
    const pedido = Number(command.params.frontWingFlap)
    if (!Number.isFinite(pedido) || pedido < 1 || pedido > 10) {
      newCmd.status = 'REJECTED'
      newCmd.rejectionReason = 'Grau de asa deve ser de 1 a 10'
    } else {
      const flapAtual = driver.activeFrontWingFlap ?? driver.frontWingFlap ?? 5
      driver.frontWingFlap = Math.round(pedido)
      newCmd.status = 'EXECUTED'

      const fb = frontWingDriverFeedback({
        flapAtual,
        flapPedido: Math.round(pedido),
        ideal: driver.frontWingIdeal ?? 5,
        resentment: driver.weekendResentment || 0,
        driverShort: driver.driverShort,
      })
      driver.weekendResentment = Math.min(100, (driver.weekendResentment || 0) + fb.extraResentment)

      newRadioMessages.push(
        {
          id: `rad_${cmdId}_eng`,
          lap: state.currentSimulatedLap,
          channel,
          driverId: driver.driverId,
          speaker: 'ENGINEER',
          text: `${driver.driverShort}, asa dianteira para ${Math.round(pedido)} na próxima parada.`,
          severity: 'info',
          timestamp: new Date().toISOString(),
        },
        {
          id: `rad_${cmdId}_drv`,
          lap: state.currentSimulatedLap,
          channel,
          driverId: driver.driverId,
          speaker: 'DRIVER',
          text: fb.text,
          severity: fb.extraResentment > 0 ? 'warn' : 'info',
          timestamp: new Date().toISOString(),
        },
      )
    }
  } else if (command.type === 'RESOLVE_DECISION') {
    // RACE-STRATEGY-01: resolução de decisão pendente pelo painel do jogador
    const decisionId = command.params.decisionId
    const optionId = command.params.decisionOptionId
    const foundIdx = newPendingDecisions.findIndex((pd) => pd.id === decisionId)
    const existingDecision = foundIdx >= 0 ? newPendingDecisions[foundIdx] : undefined
    if (!existingDecision || existingDecision.resolved) {
      newCmd.status = 'REJECTED'
      newCmd.rejectionReason = 'Decisão inexistente ou já resolvida'
    } else if (driver.status !== 'FINISHED') {
      // BUG-WEATHER-DNF-LOCK (item 2): piloto DNF — a decisão é ENCERRADA sem executar
      // nenhuma ação operacional (nenhum pendingPitStop é criado). O rádio registra o
      // motivo; os controles são liberados porque não resta decisão pendente válida.
      const updatedDecision: PendingPlayerDecision = {
        ...existingDecision,
        resolved: true,
        resolvedAt: new Date().toISOString(),
        chosenOptionId: optionId || 'AUTO_CLOSED_DNF',
      }
      newPendingDecisions = newPendingDecisions.map((pd) =>
        pd.id === decisionId ? updatedDecision : pd,
      )
      newCmd.status = 'EXECUTED'
      newRadioMessages.push({
        id: `rad_${cmdId}_dnf`,
        lap: state.currentSimulatedLap,
        channel,
        driverId: driver.driverId,
        speaker: 'ENGINEER',
        text: `${driver.driverShort} abandonou a prova — decisão estratégica encerrada sem ação operacional nos boxes.`,
        severity: 'warn',
        timestamp: new Date().toISOString(),
      })
    } else {
      const option = existingDecision.options?.find((o) => o.id === optionId)
      const updatedDecision: PendingPlayerDecision = {
        ...existingDecision,
        resolved: true,
        resolvedAt: new Date().toISOString(),
        chosenOptionId: optionId,
      }
      newPendingDecisions = [
        ...newPendingDecisions.slice(0, foundIdx),
        updatedDecision,
        ...newPendingDecisions.slice(foundIdx + 1),
      ]
      newCmd.status = 'EXECUTED'
      const action = option?.action
      /**
       * TYRE-PICK-JOGO-01 (16/11/2026) — O JOGO ESCOLHIDO PELO JOGADOR MANDA.
       *
       * O dono: «quando troca os pneus no pit não consigo escolher entre os pneus
       * do mesmo tipo, para ver o desgaste». As opções desta decisão nascem no
       * motor só com o COMPOSTO; o jogo físico específico não vinha.
       *
       * Agora o painel envia `params.tyreSetId` com o jogo que o jogador clicou
       * (número + desgaste). A precedência é: escolha explícita do jogador →
       * `option.tyreSetId` → resolução automática (que já pega o menos gasto).
       */
      const jogoEscolhido = (command.params as { tyreSetId?: string } | undefined)?.tyreSetId
      if (action === 'BOX_NOW') {
        // TYRE-PIT-CHOICE-01 (20/11/2026) — O JOGO FÍSICO TINHA DE SER ESCOLHIDO.
        //
        // DEFEITO MEDIDO (Xangai, 20/11): o Antonelli fez a 2ª parada e o app pôs
        // o jogo de MACIOS MAIS GASTO em vez do menos gasto, sem deixar o jogador
        // escolher qual dos macios usar.
        //
        // Causa: aqui o composto vinha da sugestão da IA e `targetTyreSetId` ficava
        // `undefined`. Na hora da parada, o motor caía no `selectBestAvailableTyreSet`
        // — que na teoria escolhe o menos gasto. Mas quando o jogador já havia
        // escolhido o composto pela rádio, nenhum jogo era vinculado, e a seleção
        // podia cair num jogo antigo devolvido ao banco (com desgaste acumulado).
        //
        // Correção: ao confirmar a parada, RESOLVER o jogo físico pelo composto
        // usando a ordem canônica (menor desgaste primeiro) e gravar o id escolhido.
        // Assim o que o jogador vê ("macios") casa com o conjunto que será montado.
        const compostoAlvo = (option?.compound ||
          updatedDecision.suggestedCompound ||
          'MEDIUM') as TyreCompoundExtended

        // PRECEDÊNCIA (TYRE-PICK-JOGO-01 + TYRE-PIT-CHOICE-01):
        //   1. o jogo que o JOGADOR clicou no painel (`jogoEscolhido`);
        //   2. o jogo que a opção da decisão já trazia (`option.tyreSetId`);
        //   3. resolução automática pelo composto — sempre o MENOS gasto.
        let setDaParada = jogoEscolhido || option?.tyreSetId
        if (!setDaParada && driver.isPlayerTeam) {
          const inv = state.playerTyreInventory[driver.driverId] || []
          const outro = state.drivers.find((o) => o.isPlayerTeam && o.driverId !== driver.driverId)
          setDaParada = selectBestAvailableTyreSet(driver.carIndex, compostoAlvo, inv, {
            activeDriverId: driver.driverId,
            activeCarIndex: driver.carIndex,
            otherDriverCurrentSetId: outro?.currentTyreSetId,
            currentMountedSetId: driver.currentTyreSetId,
          })?.id
        }

        driver.pendingPitStop = {
          scheduledLap: effectiveLap,
          targetCompound: compostoAlvo,
          targetTyreSetId: setDaParada,
          commandId: cmdId,
        }
        newRadioMessages.push({
          id: `rad_${cmdId}_dec`,
          lap: state.currentSimulatedLap,
          channel,
          driverId: driver.driverId,
          speaker: 'ENGINEER',
          text: `${driver.driverShort}, confirmado: box na próxima passagem com pneus ${option?.compound || updatedDecision.suggestedCompound || 'médias'}.`,
          severity: 'info',
          timestamp: new Date().toISOString(),
        })
      } else if (action === 'DELAY_ONE_LAP') {
        // PIT-DEFER-FIX-01 (25/12/2026) — ADIAR NÃO É PARAR.
        //
        // DEFEITO MEDIDO (Albert Park, 25/12): ao clicar "ADIAR PARADA" na janela
        // prevista, o box executava o composto do plano na volta seguinte — o
        // jogador adiava justamente para ESCAPAR daquele composto e recebia ele
        // de qualquer forma. Causa: esta opção criava `pendingPitStop` com
        // `scheduledLap = effectiveLap + 1`, ou seja, transformava o adiamento em
        // uma ORDEM DE PARADA mandatória para a volta seguinte, com o composto
        // `updatedDecision.suggestedCompound` (o do plano, ignorando a pista).
        //
        // Correção: ADIAR apenas empurra a JANELA/REAVALIAÇÃO para a volta
        // seguinte e NÃO cria ordem de parada. Nada é montado no carro; a janela
        // reabre na próxima volta com a recomendação recalculada pelo clima.
        driver.pendingPitStop = undefined
        if (Array.isArray(driver.plannedStopsLaps) && driver.plannedStopsLaps.length > 0) {
          driver.plannedStopsLaps[0] = effectiveLap + 1
        }
        newRadioMessages.push({
          id: `rad_${cmdId}_dec`,
          lap: state.currentSimulatedLap,
          channel,
          driverId: driver.driverId,
          speaker: 'ENGINEER',
          text: `${driver.driverShort}, entendido: seguimos na pista. Reavaliamos a parada na volta ${effectiveLap + 1}.`,
          severity: 'warn',
          timestamp: new Date().toISOString(),
        })
      } else {
        newRadioMessages.push({
          id: `rad_${cmdId}_dec`,
          lap: state.currentSimulatedLap,
          channel,
          driverId: driver.driverId,
          speaker: 'ENGINEER',
          text: `${driver.driverShort} permanece na pista — solicitação de box recusada pela equipe.`,
          severity: 'warn',
          timestamp: new Date().toISOString(),
        })
      }
    }
  }

  const updatedCommands = [...state.commands, newCmd]
  // BUG-WEATHER-DNF-LOCK (item 4): proteção estrutural na entrada de comandos —
  // o estado devolvido nunca carrega decisão inválida (piloto DNF/órfã) nem pit
  // programado de abandono. Idempotente.
  const reconciledCommandState = applyDecisionReconciliation({
    ...state,
    drivers: updatedDrivers,
    pendingDecisions: newPendingDecisions,
    commands: updatedCommands,
    radioMessages: newRadioMessages,
  })
  return {
    state: reconciledCommandState,
    command: newCmd,
  }
}

/**
 * Avança o estado da corrida exatamente uma volta de forma determinística.
 */
export function stepInteractiveRaceLap(
  state: InteractiveRaceSessionState,
  circuit: Circuit,
  options?: {
    allowRedFlagEvaluation?: boolean
    /**
     * REL-01 (25/12/2026) — RELAÇÕES ENTRE COMPANHEIROS, PRÉ-CARREGADAS.
     *
     * Chave: `"pilotoA|pilotoB"` (direção A→B). Valor: pontuação 0–100.
     *
     * Por que um mapa e não consulta: a spec proíbe consulta ao banco por volta
     * ou por oponente, e existe otimização de batch homologada no fechamento de
     * GP. Quem chama (a tela) lê UMA vez no início da sessão e passa aqui; o
     * motor só olha o mapa em memória.
     *
     * Ausente = nenhum modificador. O comportamento homologado fica idêntico,
     * que é o que T14 exige do cenário neutro.
     */
    teammateRelationScores?: Record<string, number> | null
  },
): {
  state: InteractiveRaceSessionState
  lapFrame: ReplayLapFrame
} {
  const teammateRelationScores = options?.teammateRelationScores || null
  // RACE-CONTROL-01C1: Se a corrida estiver suspensa sob bandeira vermelha, suspender o avanço esportivo
  if (state.activeRedFlag?.isSuspended) {
    const replayFrame = generateCurrentReplayFrame(state, state.currentSimulatedLap, circuit, [
      `DIREÇÃO DE PROVA: BANDEIRA VERMELHA — Corrida suspensa na Volta ${state.activeRedFlag.lap}. Aguardando procedimento de retomada.`,
    ])
    return {
      state, // Idempotente: preserva 100% de volta, posições, combustível, pneus e componentes
      lapFrame: replayFrame,
    }
  }

  if (state.currentSimulatedLap >= state.totalLaps) {
    return {
      state: { ...state, isFinished: true },
      lapFrame: generateCurrentReplayFrame(state, state.totalLaps, circuit),
    }
  }

  const nextLap = state.currentSimulatedLap + 1
  const rng = createRNG(`RACE_${state.seed}_LAP_${nextLap}`)

  // RACE-START-01 (16/11/2026) — A LARGADA ACONTECE UMA VEZ, NA VOLTA 1.
  //
  // Antes: a corrida começava direto na simulação de ritmo. Os pilotos entravam na
  // volta 1 já em velocidade de cruzeiro, e a única diferença entre eles era o gap da
  // classificação — sem reação, sem tração, sem disputa de curva 1.
  //
  // Agora a largada roda aqui, com o modelo extraído em `raceStartService` (o mesmo da
  // relargada): reação por `starts`, tração por composto e desgaste, agressividade, e
  // risco de toque na curva 1. A ordem e os tempos resultantes entram no estado ANTES
  // do cálculo da primeira volta, então tudo o que vem depois herda a largada.
  //
  // Guarda de idempotência: `startApplied` no estado garante que pausa/recarga/replay
  // NÃO reexecutam a largada. Determinismo garantido pela seed `_R{n}_START`.
  if (nextLap === 1 && !(state as unknown as { startApplied?: boolean }).startApplied) {
    try {
      const largada = simulateRaceStart({
        seed: String(state.seed || 'APEX'),
        round: Number((state as unknown as { round?: number }).round) || 1,
        drivers: state.drivers.map((d) => ({
          driverId: d.driverId,
          gridPosition: Number(d.startGridPos) || Number(d.currentPosition) || 1,
          starts: d.starts,
          consistency: d.consistency,
          enginePower: d.enginePower,
          compound: d.currentCompound,
          tyreWearPct: d.tyreWearPct,
          paceMode: d.currentPaceMode,
        })),
      })

      const posPorPiloto = new Map(largada.results.map((r) => [r.driverId, r]))
      for (const d of state.drivers) {
        const r = posPorPiloto.get(d.driverId)
        if (!r) continue
        d.currentPosition = r.position
        // A reação entra no tempo acumulado: quem reagiu melhor já sai na frente.
        d.totalAccumulatedTimeS =
          Math.round((Number(d.totalAccumulatedTimeS) || 0) + r.reactionTimeS * 1000) / 1000
      }
      ;(state as unknown as { startApplied?: boolean }).startApplied = true
      ;(state as unknown as { startResult?: unknown }).startResult = largada.results
      console.info(
        '[RACE-START-01] largada simulada: ' +
          largada.results.filter((r) => r.positionsGained !== 0).length +
          ' pilotos mudaram de posição, ' +
          largada.clashCount +
          ' toque(s) na curva 1',
      )
    } catch (startErr) {
      // Largada nunca impede a corrida: sem ela, a prova segue pelo ritmo.
      console.warn('[RACE-START-01] falha ao simular a largada:', startErr)
    }
  }

  const totalLaps = state.totalLaps
  const pitLossBase = circuit.perdaPitStopS || 21.0
  const baseLap = circuit.tempoVoltaRefS || 80.0
  const fuelEffect = (totalLaps - nextLap) * 0.04

  // RACE-STRATEGY-01: clima real da pista determinístico por seed (lâmina d'água, linha seca, aderência por setor)
  // Consumo canônico de computeSessionWeatherSimulation (fonte única autoritativa)
  const baseCondition =
    state.weatherState?.condition && state.weatherState.condition !== 'SECO'
      ? state.weatherState.condition
      : 'SECO'
  const weatherFn = computeSessionWeatherSimulation(
    circuit.id || circuit.nome,
    totalLaps,
    state.isSprintRace ? `SPRINT_${state.seed}` : `RACE_${state.seed}`,
    baseCondition,
  )
  const trackWeather = adaptSimulationLapWeatherToTrackWeather(weatherFn(nextLap))

  // Rastreamento de paradas nesta volta para detectar double-stack na mesma equipe
  const pittingDriversThisLap: InteractiveDriverRuntimeState[] = []
  const eventsThisLap: string[] = []
  const newRadio = [...state.radioMessages]
  const updatedCommands = [...state.commands]
  // INCIDENT-PAUSE-01: decisões INCIDENT_ALERT já confirmadas ("Entendido") permanecem
  // resolvidas entre voltas — o id determinístico dec_incident_alert_<incidentId> garante
  // que recarregar/reprocessar a mesma volta NUNCA recrie o aviso (idempotência).
  const newPendingDecisions = state.pendingDecisions.filter((pd) => !pd.resolved)

  // Clonar profundamente os inventários do jogador para não mutar o estado de entrada
  const updatedPlayerTyreInventory: Record<string, PhysicalTyreSet[]> = {}
  if (state.playerTyreInventory) {
    for (const [drvId, sets] of Object.entries(state.playerTyreInventory)) {
      updatedPlayerTyreInventory[drvId] = sets.map((s) => ({ ...s }))
    }
  }

  // Clonar drivers de forma pura
  const updatedDrivers: InteractiveDriverRuntimeState[] = state.drivers.map((d) => ({
    ...d,
    plannedStopsLaps: [...d.plannedStopsLaps],
    plannedCompounds: [...d.plannedCompounds],
    pitStopsHistory: [...(d.pitStopsHistory || [])],
    stintLedger: [...(d.stintLedger || [])],
    tyresUsed: [...d.tyresUsed],
    pendingPitStop: d.pendingPitStop ? { ...d.pendingPitStop } : undefined,
    currentServingPitStop: d.currentServingPitStop ? { ...d.currentServingPitStop } : undefined,
  }))

  let updatedFastestLap = { ...state.fastestLap }

  // WEATHER-DYNAMIC-01A: Comunicação meteorológica contextual no rádio da equipe humana
  // e detecção de transição climática crítica para consulta estratégica do jogador
  const prevWeather = state.weatherState
  const currentRain = trackWeather.rainIntensityPct
  const prevRain = prevWeather?.rainIntensityPct || 0
  const currentWater = trackWeather.trackWaterDepthMm
  const prevWater = prevWeather?.trackWaterDepthMm || 0
  const dryLine = trackWeather.dryLineFormationPct

  const p1Driver = updatedDrivers.find((d) => d.isPlayerTeam && d.carIndex === 1)
  const p2Driver = updatedDrivers.find((d) => d.isPlayerTeam && d.carIndex === 2)

  // WEATHER-TYRE-01: Alertas com cooldown e controle de fase meteorológica.
  // Garante disparo exclusivo na TRANSIÇÃO e nunca repete a cada volta em estado estável.
  const prevPhase = prevWeather?.lastNotifiedWeatherPhase
  let currentNotifiedPhase: TrackWeatherState['lastNotifiedWeatherPhase'] = prevPhase

  // (1) Início de garoa ou chuva (seco -> chuva começa)
  if (prevRain < 5 && currentRain >= 5 && prevPhase !== 'RAIN_STARTED') {
    currentNotifiedPhase = 'RAIN_STARTED'
    eventsThisLap.push(
      `METEOROLOGIA: Primeiros pingos de chuva relatados no circuito (${currentRain}% de intensidade)`,
    )
    newRadio.push({
      id: `rad_weather_start_${nextLap}`,
      lap: nextLap,
      channel: 'team',
      speaker: 'ENGINEER',
      text: `Rádio da Equipe: Atenção, começou a chover no setor 2. Ainda temos aderência para slicks, mas acompanhem as zebras.`,
      severity: 'info',
      timestamp: new Date().toISOString(),
    })
  }

  // (2) Radar indica chuva iminente (transição para risco de chuva com cooldown de alerta)
  const forecast = trackWeather.forecastRadar
  if (
    forecast?.expectedRainInLaps !== null &&
    forecast?.expectedRainInLaps !== undefined &&
    forecast.expectedRainInLaps > 0 &&
    (forecast.expectedRainInLaps === 10 || forecast.expectedRainInLaps === 5) &&
    currentRain < 5 &&
    prevPhase !== 'RAIN_APPROACHING'
  ) {
    currentNotifiedPhase = 'RAIN_APPROACHING'
    newRadio.push({
      id: `rad_weather_radar_${nextLap}`,
      lap: nextLap,
      channel: 'team',
      speaker: 'ENGINEER',
      text: `Rádio: A previsão e o radar indicam chuva em aproximadamente ${forecast.expectedRainInLaps} voltas (margem de incerteza de ±2 voltas). Fiquem atentos.`,
      severity: 'info',
      timestamp: new Date().toISOString(),
    })
  }

  // (3) Pista atingindo limiar de intermediários (chuva aumentando / transição para janela Inter)
  if (prevWater < 0.9 && currentWater >= 0.9 && prevPhase !== 'INTERMEDIATE_WINDOW') {
    currentNotifiedPhase = 'INTERMEDIATE_WINDOW'
    eventsThisLap.push(
      `METEOROLOGIA: Acúmulo de água atinge ${currentWater.toFixed(1)}mm — Condições para Intermediários`,
    )
    newRadio.push({
      id: `rad_weather_damp_${nextLap}`,
      lap: nextLap,
      channel: 'team',
      speaker: 'ENGINEER',
      text: `Rádio da Equipe: A pista está ficando molhada (${currentWater.toFixed(1)}mm de lâmina). Pneus intermediários passam a ser mais rápidos que slicks.`,
      severity: 'warn',
      timestamp: new Date().toISOString(),
    })
  }

  // (4) Pista atingindo limiar de chuva torrencial (transição para janela WET)
  if (prevWater < 2.5 && currentWater >= 2.5 && prevPhase !== 'WET_WINDOW') {
    currentNotifiedPhase = 'WET_WINDOW'
    eventsThisLap.push(
      `METEOROLOGIA: Volume de água crítico (${currentWater.toFixed(1)}mm) — Pista em condição de Chuva Extrema`,
    )
    newRadio.push({
      id: `rad_weather_heavy_${nextLap}`,
      lap: nextLap,
      channel: 'team',
      speaker: 'ENGINEER',
      text: `Rádio: Muita água na pista, risco severo de aquaplanagem com intermediários ou slicks. Janela de pneus de chuva extrema (WET).`,
      severity: 'warn',
      timestamp: new Date().toISOString(),
    })
  }

  // (5) Chuva parou, mas água continua no asfalto (chuva cessa / escoamento)
  if (prevRain >= 15 && currentRain < 10 && currentWater >= 0.6 && prevPhase !== 'RAIN_STOPPED') {
    currentNotifiedPhase = 'RAIN_STOPPED'
    eventsThisLap.push(
      `METEOROLOGIA: A chuva cessou. Pista permanece molhada com drenagem progressiva`,
    )
    newRadio.push({
      id: `rad_weather_rain_stopped_${nextLap}`,
      lap: nextLap,
      channel: 'team',
      speaker: 'ENGINEER',
      text: `Rádio da Equipe: A chuva parou, mas a pista ainda está molhada (${currentWater.toFixed(1)}mm). A drenagem e os carros estão limpando o asfalto.`,
      severity: 'info',
      timestamp: new Date().toISOString(),
    })
  }

  // (6) Linha seca surgindo / transição de volta para a janela de slick
  if (
    (prevWeather?.dryLineFormationPct || 0) < 50 &&
    dryLine >= 50 &&
    currentWater < 0.6 &&
    prevPhase !== 'DRY_LINE_SLICK_WINDOW'
  ) {
    currentNotifiedPhase = 'DRY_LINE_SLICK_WINDOW'
    eventsThisLap.push(
      `METEOROLOGIA: Formação de linha seca avançada (${dryLine.toFixed(0)}%) — Janela para retorno aos slicks`,
    )
    newRadio.push({
      id: `rad_weather_dryline_${nextLap}`,
      lap: nextLap,
      channel: 'team',
      speaker: 'ENGINEER',
      text: `Rádio da Equipe: Está surgindo uma linha seca clara no traçado (${dryLine.toFixed(0)}%). Podemos começar a considerar pneus slicks nos boxes.`,
      severity: 'info',
      timestamp: new Date().toISOString(),
    })
  }

  // Registrar a fase de alerta no trackWeather propagado para o estado da sessão
  trackWeather.lastNotifiedWeatherPhase = currentNotifiedPhase

  // (7) DISPARO DE DECISÃO ESTRATÉGICA CLIMÁTICA DO JOGADOR (Item 5 da especificação)
  // Pausar o acompanhamento e apresentar condições quando mudança climática relevante ocorrer:
  // - Pista molhou e pelo menos um carro da equipe humana está com slick
  // - Pista secou e pelo menos um carro da equipe humana está com inter/wet
  // Com cooldown de pelo menos 6 voltas para não pausar a cada pequena oscilação.
  const anyHumanOnSlick =
    (p1Driver &&
      (p1Driver.currentCompound === 'SOFT' ||
        p1Driver.currentCompound === 'MEDIUM' ||
        p1Driver.currentCompound === 'HARD')) ||
    (p2Driver &&
      (p2Driver.currentCompound === 'SOFT' ||
        p2Driver.currentCompound === 'MEDIUM' ||
        p2Driver.currentCompound === 'HARD'))
  const anyHumanOnWetTyre =
    (p1Driver &&
      (p1Driver.currentCompound === 'INTERMEDIATE' || p1Driver.currentCompound === 'WET')) ||
    (p2Driver &&
      (p2Driver.currentCompound === 'INTERMEDIATE' || p2Driver.currentCompound === 'WET'))

  const isRainCrossWetThreshold = prevWater < 1.0 && currentWater >= 1.0 && anyHumanOnSlick
  const isDryingCrossDryThreshold =
    prevWater >= 0.5 && currentWater < 0.5 && dryLine > 55 && anyHumanOnWetTyre

  const lastWeatherDecisionLap = state.pendingDecisions
    .filter((pd) => pd.type === 'WEATHER_CHANGE')
    .reduce((max, pd) => Math.max(max, pd.lap), 0)

  // BUG-WEATHER-DNF-LOCK (item 1): alvo da decisão climática por ELEGIBILIDADE EFETIVA
  // (piloto ativo), nunca pela posição Carro 1/Carro 2. Ambos ativos -> necessidade
  // estratégica individual; só um ativo -> exclusivamente ele; ambos DNF -> sem decisão.
  const decTargetDriver = selectWeatherDecisionTarget(p1Driver, p2Driver, {
    isRainCrossWetThreshold,
    isDryingCrossDryThreshold,
  })
  if (
    (isRainCrossWetThreshold || isDryingCrossDryThreshold) &&
    nextLap - lastWeatherDecisionLap >= 6 &&
    decTargetDriver
  ) {
    const decisionId = `dec_weather_${decTargetDriver.driverId}_V${nextLap}`
    const alreadyPending = newPendingDecisions.some(
      (pd) => !pd.resolved && pd.type === 'WEATHER_CHANGE',
    )
    if (!alreadyPending) {
      const suggestedTarget: TyreCompoundExtended = isRainCrossWetThreshold
        ? currentWater >= 2.6
          ? 'WET'
          : 'INTERMEDIATE'
        : 'MEDIUM'

      newPendingDecisions.push({
        id: decisionId,
        type: 'WEATHER_CHANGE',
        origin: 'WEATHER_FORECAST',
        driverId: decTargetDriver.driverId,
        driverName: decTargetDriver.driverName,
        driverShort: decTargetDriver.driverShort,
        carIndex: decTargetDriver.carIndex || 1,
        lap: nextLap,
        title: isRainCrossWetThreshold
          ? `Alerta Meteorológico: Pista Molhada (Volta ${nextLap})`
          : `Alerta Meteorológico: Linha Seca Formada (Volta ${nextLap})`,
        description: isRainCrossWetThreshold
          ? `A pista acumulou ${currentWater.toFixed(1)}mm de água com intensidade de chuva em ${currentRain.toFixed(0)}%. Seus carros estão com pneus para pista seca. Decida a intervenção estratégica.`
          : `A chuva parou e a pista secou (${dryLine.toFixed(0)}% de linha seca, água residual de ${currentWater.toFixed(1)}mm). Seus carros estão com pneus de chuva sofrendo superaquecimento.`,
        currentPosition: decTargetDriver.currentPosition,
        gapToLeaderS: decTargetDriver.gapToLeaderS,
        currentCompound: decTargetDriver.currentCompound,
        currentWearPct: Math.round(decTargetDriver.tyreWearPct * 10) / 10,
        suggestedCompound: suggestedTarget,
        chooseCompoundList: computeAvailableCompounds(
          { ...state, playerTyreInventory: updatedPlayerTyreInventory },
          decTargetDriver.driverId,
        ),
        availableCompounds: computeAvailableCompounds(
          { ...state, playerTyreInventory: updatedPlayerTyreInventory },
          decTargetDriver.driverId,
        ),
        options: [
          {
            id: 'box_immediate',
            label: `ANTECIPAR PARADA PARA ${newCompoundName(suggestedTarget).toUpperCase()}`,
            description: `Ordena entrada nos boxes nesta passagem para calçar ${newCompoundName(suggestedTarget)}.`,
            compound: suggestedTarget,
            action: 'BOX_NOW',
          },
          ...computeAvailableCompounds(
            { ...state, playerTyreInventory: updatedPlayerTyreInventory },
            decTargetDriver.driverId,
          )
            .filter((comp) => comp !== suggestedTarget)
            .map((comp) => ({
              id: `box_immediate_${comp}`,
              label: `ANTECIPAR PARADA PARA ${newCompoundName(comp).toUpperCase()}`,
              description: `Ordena entrada nos boxes nesta passagem para calçar ${newCompoundName(comp)}.`,
              compound: comp,
              action: 'BOX_NOW' as const,
            })),
          {
            id: 'delay_one_lap',
            label: 'AGUARDAR MAIS UMA VOLTA',
            description: 'Observa o ritmo e reavalia a decisão na próxima volta.',
            action: 'DELAY_ONE_LAP',
          },
          {
            id: 'stay_on_track',
            label: 'MANTER ESTRATÉGIA ATUAL',
            description:
              'Ignora a recomendação climática e permanece na pista com o composto instalado.',
            action: 'CANCEL_OR_REJECT',
          },
        ],
        resolved: false,
      })
      eventsThisLap.push(
        `CONSULTA ESTRATÉGICA: Equipe convocada para decidir parada por mudança climática na Volta ${nextLap}`,
      )
    }
  }

  // RACE-CONTROL-01A: Processar expiração / limpeza de bandeiras amarelas de voltas anteriores
  const currentYellowFlags: YellowFlagState[] = (state.activeYellowFlags || []).filter(
    (yf) => yf.endLap >= nextLap,
  )
  const expiredFlags = (state.activeYellowFlags || []).filter((yf) => yf.endLap < nextLap)
  for (const exp of expiredFlags) {
    eventsThisLap.push(`DIREÇÃO DE PROVA: Bandeira Verde — Pista liberada no Setor ${exp.sector}.`)
    newRadio.push({
      id: `rad_green_s${exp.sector}_L${nextLap}`,
      lap: nextLap,
      channel: 'team',
      speaker: 'SYSTEM',
      text: `Direção de Prova: Bandeira verde no Setor ${exp.sector}. Regime de bandeira amarela encerrado.`,
      severity: 'info',
      timestamp: new Date().toISOString(),
    })
  }

  // RACE-CONTROL-01B: Atualização e transição da neutralização ativa de voltas anteriores (SC / VSC)
  let activeNeut: NeutralizationState | undefined = state.activeNeutralization
    ? { ...state.activeNeutralization }
    : undefined
  let activeRedFlag: import('./raceIncidentModel').RedFlagState | undefined = state.activeRedFlag
    ? { ...state.activeRedFlag }
    : undefined
  const neutralizationsHistory: NeutralizationState[] = [...(state.neutralizationsHistory || [])]
  const redFlagsHistory: import('./raceIncidentModel').RedFlagState[] = [
    ...(state.redFlagsHistory || []),
  ]

  if (activeNeut) {
    activeNeut.lapsActive++

    if (activeNeut.type === 'SAFETY_CAR') {
      // Pelotão se aproxima progressivamente: 0.35 na volta 1, 0.70 na volta 2, 0.95+ na volta 3
      activeNeut.scBunchingProgress = Math.min(1.0, activeNeut.scBunchingProgress + 0.35)
    }

    if (nextLap >= activeNeut.endLap) {
      // Chegou na volta de encerramento
      if (activeNeut.phase !== 'ENDING' && activeNeut.phase !== 'RESUMED') {
        activeNeut.phase = 'ENDING'
        if (activeNeut.type === 'SAFETY_CAR') {
          eventsThisLap.push(
            'DIREÇÃO DE PROVA: Safety Car entrará nos boxes nesta volta — preparar para relargada.',
          )
          newRadio.push({
            id: `rad_sc_in_${activeNeut.id}_L${nextLap}`,
            lap: nextLap,
            channel: 'race_control',
            speaker: 'SYSTEM',
            text: 'SAFETY CAR ENTRARÁ NOS BOXES — Preparar para a relargada.',
            severity: 'warn',
            timestamp: new Date().toISOString(),
          })
        } else {
          eventsThisLap.push(
            'DIREÇÃO DE PROVA: Virtual Safety Car terminando — bandeira verde iminente.',
          )
          newRadio.push({
            id: `rad_vsc_ending_${activeNeut.id}_L${nextLap}`,
            lap: nextLap,
            channel: 'race_control',
            speaker: 'SYSTEM',
            text: 'DIREÇÃO DE PROVA — VSC terminando. Preparar para a retomada do ritmo.',
            severity: 'info',
            timestamp: new Date().toISOString(),
          })
        }
      } else if (activeNeut.phase === 'ENDING') {
        // Encerramento concluído: liberação com Bandeira Verde
        activeNeut.phase = 'RESUMED'
        eventsThisLap.push(
          `DIREÇÃO DE PROVA: BANDEIRA VERDE — Corrida retomada! Regime de ${activeNeut.type === 'SAFETY_CAR' ? 'Safety Car' : 'VSC'} finalizado.`,
        )
        newRadio.push({
          id: `rad_green_resumed_${activeNeut.id}_L${nextLap}`,
          lap: nextLap,
          channel: 'race_control',
          speaker: 'SYSTEM',
          text: 'BANDEIRA VERDE — Corrida retomada.',
          severity: 'success',
          timestamp: new Date().toISOString(),
        })
        neutralizationsHistory.push({ ...activeNeut })
        activeNeut = undefined
      }
    } else {
      activeNeut.phase = 'ACTIVE'
    }
  }

  const generatedIncidentsThisLap: RaceIncidentRecord[] = []

  // 1. Processar cada piloto
  for (const d of updatedDrivers) {
    if (d.status !== 'FINISHED') continue

    // Inicializar damage se ausente
    if (!d.damage) {
      d.damage = {
        frontWingPct: 0,
        suspensionPct: 0,
        powerLossPct: 0,
        hasPuncture: false,
        needsWingReplacement: false,
      }
    }

    // PU-CONDITION-RACE-01: Verificação de quebra crítica imediata (condição <= 2%)
    //
    // AUSÊNCIA NÃO É PEÇA NOVA (28/12/2026).
    //
    // SEM-LEITURA-NAO-E-DNF (28/12/2026) — 0 aqui era sentença de morte.
    //
    // Na Sprint de Miami (R6) a lista de competidores chegou SEM os componentes, a
    // condição ficou 0 em todos os 22 e `isEngineCriticallyBroken(0)` derrubou todo
    // mundo na volta 1. "Não sei a condição" não é "o motor explodiu".
    //
    // Agora o valor de ausência é `CONDICAO_PU_NAO_AUDITADA` (65): não quebra por
    // limiar crítico, perde potência moderada e continua sujeito à curva de risco
    // por desgaste. Peça realmente zerada continua chegando como 0 numérico e
    // quebrando como deve.
    // PU-WEAR-LIVE-01: prefere o valor que ANDA; cai no de largada quando o estado
    // veio de um checkpoint antigo, gravado antes deste campo existir.
    const puCondQueAnda =
      typeof d.currentPuConditionPct === 'number' && Number.isFinite(d.currentPuConditionPct)
        ? d.currentPuConditionPct
        : d.installedPuConditionPct
    const currentPuCond =
      typeof puCondQueAnda === 'number' && Number.isFinite(puCondQueAnda)
        ? puCondQueAnda
        : CONDICAO_PU_NAO_AUDITADA
    if (isEngineCriticallyBroken(currentPuCond)) {
      d.status = 'DNF_MECHANICAL'
      d.dnfLap = nextLap
      d.dnfReason = 'Falha mecânica crítica na unidade de potência (Condição física esgotada)'
      eventsThisLap.push(
        `ABANDONO: ${d.driverShort} (${d.teamCode}) abandonou por falha mecânica crítica na PU (condição esgotada).`,
      )
      continue
    }

    // PU-WEAR-LIVE-01 (28/12/2026) — O MOTOR AO VIVO TAMBÉM GASTA A PEÇA.
    //
    // DEFEITO MEDIDO: o batch (`raceEngine`) desgasta a PU por volta desde a
    // PU-CONDITION-RACE-01, com `extensaoKm * 0.012` (≈0,055% por volta). O motor
    // ao vivo só LIA a condição: um motor entrava a 68,6% e terminava a prova
    // exatamente em 68,6%. Ou seja, dirigir a corrida custava zero de motor —
    // enquanto a simulação batch cobrava. Duas provas do mesmo fim de semana
    // gastavam coisas diferentes.
    //
    // A fórmula é a MESMA do batch, de propósito: um único modelo de desgaste, dois
    // executores. `d.currentPuConditionPct` é o valor que anda; `installedPuConditionPct`
    // continua sendo o de largada e não é reescrito (é o retrato do início).
    const puWearPorVolta = circuit.extensaoKm ? circuit.extensaoKm * 0.012 : 0.055
    if (typeof d.currentPuConditionPct === 'number' && Number.isFinite(d.currentPuConditionPct)) {
      d.currentPuConditionPct = Math.max(0, d.currentPuConditionPct - puWearPorVolta)
      // Se o desgaste da própria volta cruzou o limiar crítico, o abandono é legítimo
      // — mas só a partir da volta 2, para a largada nunca matar o carro sozinha.
      if (nextLap > 1 && isEngineCriticallyBroken(d.currentPuConditionPct)) {
        d.status = 'DNF_MECHANICAL'
        d.dnfLap = nextLap
        d.dnfReason = 'Falha mecânica crítica na unidade de potência (Condição física esgotada)'
        eventsThisLap.push(
          `ABANDONO: ${d.driverShort} (${d.teamCode}) abandonou por falha mecânica crítica na PU (condição esgotada).`,
        )
        continue
      }
    }

    // 0. CHASSIS-BREAKDOWN-01: risco mecânico agregado das peças genéricas instaladas
    // (câmbio, freios, suspensão, asas...) — MESMO padrão do batch (raceEngine 847-856).
    // Uma peça de chassi em condição crítica (<= 2%) tem risco garantido (1.0) e quebra.
    //
    // AUSÊNCIA NÃO É PEÇA PERFEITA (28/12/2026). Era `?? 0`: sem o campo, o risco
    // virava ZERO e a peça nunca quebrava. É o mesmo defeito do `?? 100` na PU, e é
    // a razão pela qual um freio a 0% podia terminar a prova. Sem o dado, o carro
    // passa a rodar com risco mínimo de quebra por peça não auditada — baixo o
    // suficiente para não sortear abandonos, alto o suficiente para não ser zero.
    const RISCO_PECA_NAO_AUDITADA = 0.0015
    const genericRisk =
      typeof d.genericComponentsRiskPerLap === 'number' &&
      Number.isFinite(d.genericComponentsRiskPerLap)
        ? d.genericComponentsRiskPerLap
        : RISCO_PECA_NAO_AUDITADA
    if (genericRisk > 0 && rng() < genericRisk && nextLap > 1) {
      d.status = 'DNF_MECHANICAL'
      d.dnfLap = nextLap
      const genericDesc = d.criticalGenericComponent
        ? getGenericComponentFailureDescription(d.criticalGenericComponent)
        : 'Falha mecânica estrutural em componente crítico'
      d.dnfReason = genericDesc
      // IncidentComponent não tem REAR_WING/SIDEPODS: peças de chassi mapeiam para CHASSIS.
      const genericComponent: IncidentComponent =
        d.criticalGenericComponent === 'gearbox'
          ? 'GEARBOX'
          : d.criticalGenericComponent === 'brakes'
            ? 'BRAKES'
            : d.criticalGenericComponent === 'suspension'
              ? 'SUSPENSION'
              : d.criticalGenericComponent === 'front_wing'
                ? 'FRONT_WING'
                : 'CHASSIS'
      const sector = (1 + Math.floor(rng() * 3)) as 1 | 2 | 3
      const incId = `inc_generic_${d.driverId}_L${nextLap}`
      const incident: RaceIncidentRecord = {
        id: incId,
        seed: state.seed,
        lap: nextLap,
        sector,
        driverId: d.driverId,
        driverName: d.driverName,
        driverShort: d.driverShort,
        teamId: d.teamId,
        teamName: d.teamName,
        teamCode: d.teamCode,
        type: 'MECHANICAL_FAILURE',
        severity: 'SEVERE',
        component: genericComponent,
        consequence: 'DNF',
        timeLossS: 0,
        performancePenaltyS: 0,
        description: `Problema no carro de ${d.driverShort} (${d.teamCode}). ${genericDesc}. Piloto encostou no Setor ${sector}.`,
        sportRestriction: 'Carro imobilizado na área de escape. Bandeira amarela no setor.',
        yellowFlagGenerated: true,
        yellowFlagSector: sector,
        yellowFlagDurationLaps: 1,
        resolvedLap: nextLap + 1,
        timestamp: new Date().toISOString(),
      }
      generatedIncidentsThisLap.push(incident)

      currentYellowFlags.push({
        id: `yf_${incId}`,
        sector,
        startLap: nextLap,
        endLap: nextLap + 1,
        incidentId: incId,
        driverShort: d.driverShort,
        teamCode: d.teamCode,
        reason: `${d.driverShort} parado na área de escape por falha mecânica`,
        paceDeltaS: 1.4,
        overtakingRestricted: true,
      })

      eventsThisLap.push(
        `BANDEIRA AMARELA — Setor ${sector}: ${d.driverShort} (${d.teamCode}) abandonou por ${genericDesc}.`,
      )
      newRadio.push({
        id: `rad_generic_${incId}`,
        lap: nextLap,
        channel: 'team',
        speaker: 'SYSTEM',
        text: `DIREÇÃO DE PROVA: BANDEIRA AMARELA no Setor ${sector}. Carro de ${d.driverShort} parado na pista.`,
        severity: 'warn',
        timestamp: new Date().toISOString(),
      })
      if (d.isPlayerTeam) {
        const channel = d.carIndex === 1 ? 'driver1' : 'driver2'
        newRadio.push({
          id: `rad_generic_dnf_${d.driverId}_${nextLap}`,
          lap: nextLap,
          channel,
          driverId: d.driverId,
          speaker: 'DRIVER',
          text: `Quebrei o carro! ${genericDesc} — estou encostando no setor ${sector}.`,
          severity: 'warn',
          timestamp: new Date().toISOString(),
        })
      }
      continue
    }

    // A. RACE-CONTROL-01A + PU-CONDITION-RACE-01: Falha mecânica determinística por confiabilidade efetiva da PU
    const effRel = calculateEffectiveEngineReliability(d.engineReliability, currentPuCond)
    const failureChance = calculateEngineFailureRiskPerLap(effRel, currentPuCond)
    const mechanicalRoll = rng()
    if (mechanicalRoll < failureChance && (nextLap > 1 || currentPuCond < 35)) {
      const isSevere = rng() < 0.65 // 65% das falhas resultam em DNF, 35% perda de potência com continuidade
      const sector = (1 + Math.floor(rng() * 3)) as 1 | 2 | 3
      if (isSevere) {
        d.status = 'DNF_MECHANICAL'
        d.dnfLap = nextLap
        const causes = [
          {
            comp: 'ENGINE' as IncidentComponent,
            desc: 'Falha na unidade de potência (MGU-K / Turbo)',
          },
          {
            comp: 'GEARBOX' as IncidentComponent,
            desc: 'Quebra de câmbio (travamento de marchas)',
          },
          { comp: 'HYDRAULICS' as IncidentComponent, desc: 'Perda súbita de pressão hidráulica' },
          {
            comp: 'ELECTRICAL' as IncidentComponent,
            desc: 'Pane elétrica geral no sistema de telemetria e ignição',
          },
        ]
        const chosen = causes[Math.floor(rng() * causes.length)]
        d.dnfReason = chosen.desc

        const incId = `inc_mech_${d.driverId}_L${nextLap}`
        const incident: RaceIncidentRecord = {
          id: incId,
          seed: state.seed,
          lap: nextLap,
          sector,
          driverId: d.driverId,
          driverName: d.driverName,
          driverShort: d.driverShort,
          teamId: d.teamId,
          teamName: d.teamName,
          teamCode: d.teamCode,
          type: chosen.comp === 'ELECTRICAL' ? 'ELECTRICAL_FAILURE' : 'MECHANICAL_FAILURE',
          severity: 'SEVERE',
          component: chosen.comp,
          consequence: 'DNF',
          timeLossS: 0,
          performancePenaltyS: 0,
          description: `Problema no carro de ${d.driverShort} (${d.teamCode}). ${chosen.desc}. Piloto encostou no Setor ${sector}.`,
          sportRestriction: 'Carro imobilizado na área de escape. Bandeira amarela no setor.',
          yellowFlagGenerated: true,
          yellowFlagSector: sector,
          yellowFlagDurationLaps: 1,
          resolvedLap: nextLap + 1,
          timestamp: new Date().toISOString(),
        }
        generatedIncidentsThisLap.push(incident)

        // Adicionar bandeira amarela localizada
        currentYellowFlags.push({
          id: `yf_${incId}`,
          sector,
          startLap: nextLap,
          endLap: nextLap + 1,
          incidentId: incId,
          driverShort: d.driverShort,
          teamCode: d.teamCode,
          reason: `${d.driverShort} parado na área de escape por falha mecânica`,
          paceDeltaS: 1.4,
          overtakingRestricted: true,
        })

        eventsThisLap.push(
          `BANDEIRA AMARELA — Setor ${sector}: ${d.driverShort} (${d.teamCode}) abandonou por ${chosen.desc}.`,
        )
        newRadio.push({
          id: `rad_rc_${incId}`,
          lap: nextLap,
          channel: 'team',
          speaker: 'SYSTEM',
          text: `DIREÇÃO DE PROVA: BANDEIRA AMARELA no Setor ${sector}. Carro de ${d.driverShort} parado na pista.`,
          severity: 'warn',
          timestamp: new Date().toISOString(),
        })

        if (d.isPlayerTeam) {
          const channel = d.carIndex === 1 ? 'driver1' : 'driver2'
          newRadio.push({
            id: `rad_dnf_${d.driverId}_${nextLap}`,
            lap: nextLap,
            channel,
            driverId: d.driverId,
            speaker: 'DRIVER',
            text: `Perdi potência! O carro apagou completamente, estou encostando no setor ${sector}.`,
            severity: 'warn',
            timestamp: new Date().toISOString(),
          })
        }
        continue
      } else {
        // Falha moderada: Perda de potência transitória ou permanente de 15% a 30%
        d.damage.powerLossPct = Math.min(60, d.damage.powerLossPct + 25)
        const sector = 2
        const incId = `inc_pwr_${d.driverId}_L${nextLap}`
        const incident: RaceIncidentRecord = {
          id: incId,
          seed: state.seed,
          lap: nextLap,
          sector,
          driverId: d.driverId,
          driverName: d.driverName,
          driverShort: d.driverShort,
          teamId: d.teamId,
          teamName: d.teamName,
          teamCode: d.teamCode,
          type: 'POWER_LOSS',
          severity: 'MODERATE',
          component: 'ENGINE',
          consequence: 'PERFORMANCE_DROP',
          timeLossS: 1.8,
          performancePenaltyS: 1.2,
          description: `Problema no carro de ${d.driverShort}. Piloto perdeu potência do motor de combustão.`,
          sportRestriction: 'Carro lento na pista. Alerta aos demais concorrentes.',
          yellowFlagGenerated: false,
          yellowFlagDurationLaps: 0,
          resolvedLap: nextLap,
          timestamp: new Date().toISOString(),
        }
        generatedIncidentsThisLap.push(incident)
        eventsThisLap.push(
          `INCIDENTE: ${d.driverShort} (${d.teamCode}) com perda de potência do motor (+1.8s)`,
        )
        if (d.isPlayerTeam) {
          const channel = d.carIndex === 1 ? 'driver1' : 'driver2'
          newRadio.push({
            id: `rad_pwr_${d.driverId}_${nextLap}`,
            lap: nextLap,
            channel,
            driverId: d.driverId,
            speaker: 'DRIVER',
            text: `Estou perdendo rendimento em linha reta! Luzes de aviso na telemetria.`,
            severity: 'warn',
            timestamp: new Date().toISOString(),
          })
        }
      }
    }

    // B. Checagem de pit-stop:
    // Ordem interativa prioritária (pendingPitStop) OU parada planejada
    let didPit = false
    let newCompound: TyreCompoundExtended = d.currentCompound

    // WEATHER-TYRE-02: IA de estratégia sensível a transições climáticas com variedade e realismo.
    // - Seco -> Chuva fraca/úmido: avalia pit para Intermediate (WT2-23)
    // - Chuva fraca/moderada -> Chuva forte/água alta: avalia pit para Wet (WT2-24)
    // - Chuva forte -> Reduzindo/água diminuindo: avalia retorno ao Intermediate (WT2-25)
    // - Pista secando (água diminuindo/linha seca): avalia retorno ao Slick (WT2-26)
    // Não obriga pit instantâneo para todos no mesmo tick (preserva variedade).
    if (!d.isPlayerTeam && !d.pendingPitStop && d.pitStopsHistory.length < 5) {
      const waterLevel =
        typeof trackWeather.trackWaterLevel === 'number'
          ? trackWeather.trackWaterLevel
          : Math.min(1.0, (trackWeather.trackWaterDepthMm || 0) / 5.0)
      const rainInt = trackWeather.rainIntensityPct || 0
      const onSlick =
        d.currentCompound === 'SOFT' ||
        d.currentCompound === 'MEDIUM' ||
        d.currentCompound === 'HARD'
      const onInter = d.currentCompound === 'INTERMEDIATE'
      const onWet = d.currentCompound === 'WET'

      // Hash determinístico único por piloto e equipe
      let h = 5381
      const seedStr = `${d.driverId}_${d.teamId}_${state.seed}`
      for (let i = 0; i < seedStr.length; i++) h = (h * 33 + seedStr.charCodeAt(i)) >>> 0
      const personalityProfile = (h % 1000) / 1000 // 0.00 (hiper reativo) a 0.99 (teimoso / aposta alto)

      // RACE-CONTROL-01B: Se houver neutralização ativa (SC ou VSC), oportunidade de parada barata para IA
      const underNeut = Boolean(
        activeNeut && (activeNeut.phase === 'DEPLOYED' || activeNeut.phase === 'ACTIVE'),
      )
      if (underNeut && !d.pendingPitStop && d.tyreAgeLaps >= 8 && d.pitStopsDone < 3) {
        const pitRoll = rng()
        if (pitRoll < 0.65) {
          const nextTargetComp: TyreCompoundExtended =
            waterLevel >= 0.2
              ? waterLevel >= 0.55
                ? 'WET'
                : 'INTERMEDIATE'
              : d.currentCompound === 'SOFT'
                ? 'MEDIUM'
                : 'HARD'
          d.pendingPitStop = {
            scheduledLap: nextLap,
            targetCompound: nextTargetComp,
            commandId: undefined,
          }
        }
      }

      // 1. Pista ficando molhada enquanto está com SLICKS (WT2-23: Slick -> Intermediate / Wet)
      if (onSlick && (waterLevel >= 0.1 || rainInt >= 18)) {
        const waterThreshold = 0.12 + personalityProfile * 0.18 // 0.12 a 0.30
        const rainThreshold = 20 + personalityProfile * 35

        if (waterLevel >= waterThreshold || rainInt >= rainThreshold) {
          const chooseWet = waterLevel >= 0.65 || (rainInt >= 75 && personalityProfile > 0.4)
          const targetCompound: TyreCompoundExtended = chooseWet ? 'WET' : 'INTERMEDIATE'
          d.pendingPitStop = {
            scheduledLap: nextLap,
            targetCompound,
            commandId: undefined,
          }
        }
      }

      // 2. Chuva intensificando enquanto está com INTERMEDIATE (WT2-24: Intermediate -> Wet em chuva forte)
      else if (onInter && (waterLevel >= 0.6 || rainInt >= 70)) {
        const wetThreshold = 0.58 + personalityProfile * 0.15
        if (waterLevel >= wetThreshold || rainInt >= 75) {
          d.pendingPitStop = {
            scheduledLap: nextLap,
            targetCompound: 'WET',
            commandId: undefined,
          }
        }
      }

      // 3. Chuva diminuindo enquanto está com WET (WT2-25: Wet -> Intermediate quando água diminui)
      else if (
        onWet &&
        (waterLevel < 0.5 || (trackWeather.dryLineFormationPct || 0) > 30) &&
        d.tyreAgeLaps >= 2
      ) {
        if (waterLevel < 0.12 && (trackWeather.dryLineFormationPct || 0) > 65) {
          // Pista quase seca: pode ir direto para Slick
          const targetCompound: TyreCompoundExtended =
            personalityProfile < 0.4 ? 'MEDIUM' : 'INTERMEDIATE'
          d.pendingPitStop = {
            scheduledLap: nextLap,
            targetCompound,
            commandId: undefined,
          }
        } else if (waterLevel < 0.48) {
          // Troca de WET para INTERMEDIATE
          d.pendingPitStop = {
            scheduledLap: nextLap,
            targetCompound: 'INTERMEDIATE',
            commandId: undefined,
          }
        }
      }

      // 4. Pista secando enquanto está com INTERMEDIATE -> Volta para SLICKS (WT2-26)
      else if (onInter && waterLevel < 0.12 && d.tyreAgeLaps >= 3) {
        const dryLineRequired = 40 + personalityProfile * 35
        if ((trackWeather.dryLineFormationPct || 0) >= dryLineRequired || waterLevel <= 0.05) {
          const slickChoice: TyreCompoundExtended = personalityProfile < 0.5 ? 'MEDIUM' : 'HARD'
          d.pendingPitStop = {
            scheduledLap: nextLap,
            targetCompound: slickChoice,
            commandId: undefined,
          }
        }
      }
    }

    const isInteractivePit = d.pendingPitStop && d.pendingPitStop.scheduledLap <= nextLap
    const isPlannedPit =
      !isInteractivePit &&
      d.plannedStopsLaps.length > 0 &&
      nextLap === d.plannedStopsLaps[0] &&
      d.pitStopsDone < 3

    // RACE-STRATEGY-01: pilotos da equipe humana NUNCA param sem autorização do jogador.
    // A parada prevista só acontece se houver ordem confirmada (pendingPitStop) ou a decisão
    // da janela prevista ter sido resolvida com ENTRAR NOS BOXES.
    if (d.isPlayerTeam && isPlannedPit && !isInteractivePit) {
      // Abrir uma única decisão pendente na janela prevista (bloqueia o avanço até resolução)
      const alreadyPending = newPendingDecisions.some(
        (pd) => !pd.resolved && pd.driverId === d.driverId && pd.lap === nextLap,
      )
      if (!alreadyPending) {
        const decisionId = `dec_planned_${d.driverId}_V${nextLap}`
        const availableNow = computeAvailableCompounds(
          { ...state, playerTyreInventory: updatedPlayerTyreInventory },
          d.driverId,
        )
        newPendingDecisions.push({
          id: decisionId,
          type: 'PLANNED_PIT',
          origin: 'PLANNED_STOP',
          driverId: d.driverId,
          driverName: d.driverName,
          driverShort: d.driverShort,
          carIndex: d.carIndex || 1,
          lap: nextLap,
          title: `Janela prevista de parada: ${d.driverShort} (Volta ${nextLap})`,
          description:
            `A janela planejada na estratégia pré-corrida chegou. A parada só será executada com autorização explícita da equipe. ` +
            `Pneu ${newCompoundName(d.currentCompound)} com ${Math.round(d.tyreWearPct)}% de desgaste.`,
          currentPosition: d.currentPosition,
          gapToLeaderS: d.gapToLeaderS,
          currentCompound: d.currentCompound,
          currentWearPct: Math.round(d.tyreWearPct * 10) / 10,
          suggestedCompound: d.plannedCompounds[0] || 'HARD',
          availableCompounds: availableNow,
          // PLAYER-TYRE-CHOICE-02: uma opção BOX_NOW por composto REALMENTE
          // disponível no inventário do piloto — o jogador escolhe o pneu da
          // parada em vez de receber só o do plano pré-corrida.
          chooseCompoundList: availableNow,
          options: [
            {
              id: 'enter_box',
              label: 'ENTRAR NOS BOXES',
              description: 'Executa a parada agora na janela prevista.',
              compound: d.plannedCompounds[0] || 'HARD',
              action: 'BOX_NOW',
            },
            ...availableNow.map((comp) => ({
              id: `enter_box_${comp}` as const,
              label: `ENTRAR E CALÇAR ${newCompoundName(comp).toUpperCase()}`,
              description: `Para agora e monta ${newCompoundName(comp)}.`,
              compound: comp,
              action: 'BOX_NOW' as const,
            })),
            {
              id: 'delay_stop',
              label: 'ADIAR PARADA',
              description: 'Reagendar a decisão para a próxima volta.',
              action: 'DELAY_ONE_LAP',
            },
            {
              id: 'change_strategy',
              label: 'ALTERAR ESTRATÉGIA',
              description: 'Ignora esta janela do plano e continua na pista.',
              action: 'CANCEL_OR_REJECT',
            },
          ],
          resolved: false,
        })
        const channel = d.carIndex === 1 ? 'driver1' : 'driver2'
        newRadio.push({
          id: `rad_${decisionId}`,
          lap: nextLap,
          channel,
          driverId: d.driverId,
          speaker: 'ENGINEER',
          text: `${d.driverShort}, janela da estratégia aberta na volta ${nextLap}. Aguardando sua autorização para os boxes.`,
          severity: 'info',
          timestamp: new Date().toISOString(),
        })
        d.plannedStopsLaps.shift()
        d.plannedCompounds.shift()
      } else {
        // Janela já com decisão pendente: adiar a parada planejada em uma volta até resolução
        d.plannedStopsLaps[0] = nextLap + 1
      }
    }

    // RACE-STRATEGY-01: solicitação espontânea do piloto da equipe humana pelo rádio
    if (d.isPlayerTeam && !d.pendingPitStop && d.pitStopsDone < 3) {
      const cooldown = 12
      const ageOk = d.tyreAgeLaps >= 8
      const wearHigh = d.tyreWearPct >= 62
      const weatherBad =
        (trackWeather.trackWaterDepthMm >= 1.0 &&
          d.currentCompound !== 'INTERMEDIATE' &&
          d.currentCompound !== 'WET') ||
        (trackWeather.trackWaterDepthMm < 0.3 &&
          (d.currentCompound === 'WET' || d.currentCompound === 'INTERMEDIATE') &&
          d.tyreAgeLaps >= 5)
      const wantPit = wearHigh || weatherBad
      const roll = rng()
      const requestChance = wearHigh ? 0.5 : weatherBad ? 0.7 : 0.12
      if (
        wantPit &&
        ageOk &&
        (d.lastSpontaneousRequestLap === undefined ||
          nextLap - d.lastSpontaneousRequestLap >= cooldown) &&
        roll < requestChance
      ) {
        d.lastSpontaneousRequestLap = nextLap
        const suggestion: TyreCompoundExtended =
          trackWeather.trackWaterDepthMm >= 1.0
            ? trackWeather.trackWaterDepthMm >= 2.6
              ? 'WET'
              : 'INTERMEDIATE'
            : d.currentCompound === 'SOFT'
              ? 'MEDIUM'
              : 'HARD'
        const decisionId = `dec_req_${d.driverId}_V${nextLap}`
        newPendingDecisions.push({
          id: decisionId,
          type: 'SPONTANEOUS_PIT_REQUEST',
          origin: 'DRIVER_REQUEST',
          driverId: d.driverId,
          driverName: d.driverName,
          driverShort: d.driverShort,
          carIndex: d.carIndex || 1,
          lap: nextLap,
          title: `${d.driverShort} pede parada pelo rádio (Volta ${nextLap})`,
          description: weatherBad
            ? 'O piloto reportou condições inadequadas do composto para a pista neste momento.'
            : 'O piloto reportou desgaste elevado dos pneus e solicitou a parada.',
          reason: weatherBad
            ? `Água na pista: ${trackWeather.trackWaterDepthMm.toFixed(2)}mm com ${newCompoundName(d.currentCompound)}`
            : `Desgaste do pneu em ${Math.round(d.tyreWearPct)}% após ${d.tyreAgeLaps} voltas`,
          currentPosition: d.currentPosition,
          gapToLeaderS: d.gapToLeaderS,
          currentCompound: d.currentCompound,
          currentWearPct: Math.round(d.tyreWearPct * 10) / 10,
          suggestedCompound: suggestion,
          chooseCompoundList: computeAvailableCompounds(
            { ...state, playerTyreInventory: updatedPlayerTyreInventory },
            d.driverId,
          ),
          availableCompounds: computeAvailableCompounds(
            { ...state, playerTyreInventory: updatedPlayerTyreInventory },
            d.driverId,
          ),
          options: [
            {
              id: 'authorize_box',
              label: 'APROVAR PARADA',
              description: 'Autoriza a entrada nos boxes na próxima passagem.',
              compound: suggestion,
              action: 'BOX_NOW',
            },
            ...computeAvailableCompounds(
              { ...state, playerTyreInventory: updatedPlayerTyreInventory },
              d.driverId,
            )
              .filter((comp) => comp !== suggestion)
              .map((comp) => ({
                id: `authorize_box_${comp}`,
                label: `APROVAR PARADA (${comp})`,
                description: `Autoriza a entrada nos boxes e monta ${newCompoundName(comp)}.`,
                compound: comp,
                action: 'BOX_NOW' as const,
              })),
            {
              id: 'postpone',
              label: 'ADIAR',
              description: 'Mantém o piloto na pista e reavalia na próxima volta.',
              action: 'DELAY_ONE_LAP',
            },
            {
              id: 'refuse',
              label: 'RECUSAR',
              description: 'Mantém o piloto na pista com o composto atual.',
              action: 'CANCEL_OR_REJECT',
            },
          ],
          resolved: false,
        })
        const channel = d.carIndex === 1 ? 'driver1' : 'driver2'
        newRadio.push({
          id: `rad_${decisionId}_req`,
          lap: nextLap,
          channel,
          driverId: d.driverId,
          speaker: 'DRIVER',
          text: weatherBad
            ? `Rádio: Box, box! A pista não está adequada para ${newCompoundName(d.currentCompound)} — preciso trocar!`
            : `Rádio: Estes pneus acabaram, desgaste em ${Math.round(d.tyreWearPct)}%. Podemos parar?`,
          severity: 'warn',
          timestamp: new Date().toISOString(),
        })
      }
    }

    if (isInteractivePit || (isPlannedPit && !d.isPlayerTeam)) {
      didPit = true
      pittingDriversThisLap.push(d)

      let selectedSetId: string | undefined = undefined
      let isAbortedChange = false

      if (isInteractivePit) {
        newCompound = d.pendingPitStop!.targetCompound
        selectedSetId = d.pendingPitStop!.targetTyreSetId
        // Marcar comando como EXECUTED
        if (d.pendingPitStop!.commandId) {
          const cmdIdx = updatedCommands.findIndex((c) => c.id === d.pendingPitStop!.commandId)
          if (cmdIdx >= 0) {
            updatedCommands[cmdIdx] = { ...updatedCommands[cmdIdx], status: 'EXECUTED' }
          }
        }
        d.pendingPitStop = undefined
      } else {
        d.plannedStopsLaps.shift()
        newCompound = d.plannedCompounds.shift() || 'HARD'
      }

      // TYRE-BOX-01: Consumir ou manter conjunto no inventário do jogador com revalidação estrita
      let initialWear = 0
      if (d.isPlayerTeam && updatedPlayerTyreInventory[d.driverId]) {
        const inv = updatedPlayerTyreInventory[d.driverId]

        // Se a instrução explícita foi manter os pneus atuais
        if (
          selectedSetId === 'KEEP_CURRENT' ||
          (!selectedSetId && newCompound === d.currentCompound && isInteractivePit)
        ) {
          // Manter o pneu atual: não altera ID, não altera desgaste acumulado
          initialWear = d.tyreWearPct
          newCompound = d.currentCompound
        } else {
          // Revalidação estrita no momento da parada física
          let foundSet = selectedSetId ? inv.find((s) => s.id === selectedSetId) : undefined

          // Revalidar se o jogo ainda é elegível no instante do pit
          if (foundSet) {
            const isAllocatedToOther =
              foundSet.allocatedToCarIndex &&
              d.carIndex &&
              foundSet.allocatedToCarIndex !== d.carIndex
            const isExhausted = foundSet.lifePct <= 0 || foundSet.wearPct >= 100
            const isCurrentlyMountedOnOther = updatedDrivers.some(
              (other) => other.driverId !== d.driverId && other.currentTyreSetId === foundSet!.id,
            )

            if (
              isAllocatedToOther ||
              isExhausted ||
              isCurrentlyMountedOnOther ||
              !foundSet.isAvailable
            ) {
              // Bloqueio / Abortar troca: NÃO escolher outro automaticamente!
              isAbortedChange = true
              eventsThisLap.push(
                `AVISO BOX: Troca de pneus de ${d.driverShort} abortada — Conjunto físico ${foundSet.id} tornou-se inelegível!`,
              )
              const channel = d.carIndex === 1 ? 'driver1' : 'driver2'
              newRadio.push({
                id: `rad_abort_tyre_${d.driverId}_${nextLap}`,
                lap: nextLap,
                channel,
                driverId: d.driverId,
                speaker: 'ENGINEER',
                text: `${d.driverShort}, atenção! O jogo de pneus selecionado não está elegível para montagem. Mantendo o jogo atual na pista!`,
                severity: 'warn',
                timestamp: new Date().toISOString(),
              })
            }
          }

          if (isAbortedChange) {
            // Mantém o pneu atual
            newCompound = d.currentCompound
            initialWear = d.tyreWearPct
          } else {
            // Se não encontrou por selectedSetId (ex: chamada genérica por composto / estratégia)
            // TYRE-PIT-SELECTION-01: Usar o resolver canônico que prioriza menor desgaste e melhor condição
            if (!foundSet && !selectedSetId) {
              const otherDriver = updatedDrivers.find(
                (other) => other.isPlayerTeam && other.driverId !== d.driverId,
              )
              foundSet = selectBestAvailableTyreSet(d.carIndex, newCompound, inv, {
                activeDriverId: d.driverId,
                activeCarIndex: d.carIndex,
                otherDriverCurrentSetId: otherDriver?.currentTyreSetId,
                currentMountedSetId: d.currentTyreSetId,
              })
            }

            if (foundSet) {
              // 1. Devolver o jogo anterior ao banco com desgaste real preservado
              const prevSetId = d.currentTyreSetId
              // TYRE-LEDGER-SETID-01: guarda o jogo que SAIU para o ledger do
              // stint, que é escrito mais abaixo — quando `currentTyreSetId` já
              // aponta para o pneu novo.
              if (prevSetId) {
                ;(d as unknown as { lastPitPreviousTyreSetId?: string }).lastPitPreviousTyreSetId =
                  prevSetId
              }
              if (prevSetId) {
                const prevSet = inv.find((s) => s.id === prevSetId)
                if (prevSet) {
                  prevSet.wearPct = Math.round(d.tyreWearPct * 10) / 10
                  prevSet.lifePct = Math.max(0, Math.round((100 - prevSet.wearPct) * 10) / 10)
                  prevSet.lapsUsed = (prevSet.lapsUsed || 0) + (d.tyreAgeLaps || 0)
                  prevSet.isAvailable = prevSet.lifePct > 0
                  prevSet.condition =
                    prevSet.lifePct >= 90
                      ? 'NOVO'
                      : prevSet.lifePct >= 70
                        ? 'POUCO_USO'
                        : prevSet.lifePct >= 40
                          ? 'USADO'
                          : 'MUITO_USO'
                }
              }

              // 2. Instalar o novo jogo físico
              foundSet.isAvailable = false
              d.currentTyreSetId = foundSet.id
              newCompound = foundSet.compound
              initialWear = foundSet.wearPct
            }
          }
        }
      } else if (!d.isPlayerTeam) {
        // RACE-STRATEGY-01: equipes IA consomem conjunto do estoque físico da corrida
        const iaSetId = `tyre_${d.driverId}_${newCompound}_SET_${d.pitStopsDone + 1}`
        d.currentTyreSetId = iaSetId
      }

      // TYRE-WEAR-LEDGER-01 (25/12/2026) — O DESGASTE DE CADA STINT FICA GRAVADO.
      //
      // DEFEITO MEDIDO (Albert Park, rodada 1 do dono): depois da bande irada não
      // havia como auditar quando cada pneu foi trocado nem com quanto desgaste.
      // O inventário final mostrava os jogos de chuva com ZERO voltas, porque o
      // desgaste só era devolvido ao jogo anterior "ao lado" da parada e o que
      // estava na pista na bande irada nunca era fechado.
      //
      // Correção: cada parada grava no registro do pit-stop o composto que SAIU,
      // o desgaste EXATO no momento da troca e as voltas rodadas naquele stint.
      const wearNaTroca = Math.round(d.tyreWearPct * 10) / 10
      const voltasNoStint = d.tyreAgeLaps
      // TYRE-LEDGER-SETID-01 (25/12/2026): `d.currentTyreSetId` neste ponto JÁ É
      // O PNEU NOVO.
      //
      // DEFEITO MEDIDO (GP da China): o stint V1-20 do Russell, que rodou de
      // SOFT, aparecia no ledger com o jogo `tyre_pil_0069_MEDIUM_1` — o pneu
      // instalado na parada. O bloco de troca (que monta o jogo novo) roda ANTES
      // deste registro; ler `currentTyreSetId` aqui rotulava o stint que acabou
      // com o pneu do stint que começou.
      //
      // O jogo correto é o que o PRÓPRIO piloto guardou ao receber o pneu: o
      // ledger não consegue reconstruir isso depois, então usa o que existe e,
      // na falta, deixa claro que o jogo não foi registrado — nunca o do próximo
      // stint.
      const setQueSaiu =
        (d as unknown as { lastPitPreviousTyreSetId?: string }).lastPitPreviousTyreSetId || ''
      // O composto do stint é o que estava na pista, não o recém-instalado.
      const compostoDoStint: TyreCompoundExtended =
        ((d as unknown as { lastPitPreviousCompound?: string }).lastPitPreviousCompound as
          | TyreCompoundExtended
          | undefined) || d.currentCompound
      // Fecha o stint no livro de pneus (composto que saiu, voltas e desgaste)
      d.stintLedger = [
        ...(d.stintLedger || []),
        {
          compound: compostoDoStint,
          tyreSetId: setQueSaiu,
          startLap: Math.max(1, nextLap - voltasNoStint),
          endLap: nextLap,
          laps: voltasNoStint,
          wearAtEndPct: wearNaTroca,
          endedBy: 'PIT',
        },
      ]
      d.pitStopsDone++
      // FRONT-WING-ADJUST-01 (25/12/2026): o flap pedido no rádio só passa a valer
      // AGORA, na parada — nunca retroativo. A FIA 2026 (Apêndice B2, 2.1) permite
      // mexer na posição dos perfis da asa dianteira usando as MESMAS peças.
      if (typeof d.frontWingFlap === 'number' && d.frontWingFlap !== d.activeFrontWingFlap) {
        d.activeFrontWingFlap = d.frontWingFlap
      }
      const prevComp = d.currentCompound
      d.currentCompound = newCompound
      d.tyreAgeLaps = isAbortedChange ? d.tyreAgeLaps : 0
      d.tyreWearPct = initialWear

      // PIT-RECORD-COMPOUND-01 (25/12/2026) — guarda o composto que SAIU para o
      // registro da parada, que roda em OUTRO laço mais abaixo.
      //
      // DEFEITO MEDIDO (GP da China): o registro da parada dizia
      // `previousCompound = MEDIUM` para um carro que largou de SOFT, e
      // `previousCompound = HARD` para quem estava de MEDIUM. Ou seja, gravava o
      // composto NOVO nos dois campos.
      //
      // CAUSA: o registro da parada é montado no laço seguinte, e o único
      // `prevComp` visível ali era declarado aqui — num escopo que termina antes.
      // Para o código compilar, o campo passou a ser lido do estado do piloto,
      // `tyresUsed[length-2]`, que nem sempre acompanha a troca (um composto
      // repetido não entra de novo no array). O `installedCompound` usava
      // `d.currentCompound`, que aqui JÁ é o novo — então os dois campos saíam
      // iguais e nenhum dos dois era confiável.
      //
      // Correção: o composto que saiu é capturado AQUI, antes da troca, e viaja
      // no próprio piloto até o laço do registro. Um campo a mais, uma verdade a
      // menos inventada.
      ;(d as unknown as { lastPitPreviousCompound?: string }).lastPitPreviousCompound = prevComp

      // SETUP-CAMBER-01E2A1: Recalcular sensibilidade da cambagem com o novo composto instalado
      const circuitRef = circuit
      const updatedCamberEffects = calculateCamberPhysicalEffects({
        camberAngle: d.camberLevel ?? 5.0,
        circuit: circuitRef,
        compound: newCompound,
      })
      d.camberNetLapDeltaS = updatedCamberEffects.netLapTimeDeltaS
    } else {
      d.tyreAgeLaps++
    }
  }

  // C. Calcular tempos de pit-stop (com base na equipe e penalidade de double-stack)
  const pitTimeByDriverId = new Map<string, number>()
  const teamPitCount = new Map<string, number>()
  const newPitRecords: PitStopRecord[] = []

  for (const d of pittingDriversThisLap) {
    const priorInSameTeam = teamPitCount.get(d.teamId) || 0
    teamPitCount.set(d.teamId, priorInSameTeam + 1)

    // RACE-STRATEGY-01: tempo de troca variável pelo nível do Centro de Pit-Stop da equipe
    // (variação probabilística determinística por seed + erros de atendimento)
    const pitCenterLevel = resolvePitCenterLevel(d.teamId, state.pitCenterLevels)
    const variable = computeVariableCrewTime(rng, pitCenterLevel)
    const baseCrewTime = variable.crewTimeS
    const isDoubleStack = priorInSameTeam > 0
    // PITSTOP-INTEGRATION-01: o double stack deixa de ser fixo. A base cai com o nível
    // (3,80s no nível 1 até 2,48s no nível 5) e a variação operacional continua existindo
    // — nível 5 melhora a coordenação, não elimina o atraso.
    const doubleStackBounds = isDoubleStack
      ? (() => {
          const base = doubleStackDelayForLevel(pitCenterLevel)
          return { min: base, span: Math.max(0.4, base * 0.32) }
        })()
      : { min: 0, span: 0 }
    const doubleStackDelay = isDoubleStack
      ? Math.round((doubleStackBounds.min + rng() * doubleStackBounds.span) * 100) / 100
      : 0
    const crewTotal = Math.round((baseCrewTime + doubleStackDelay) * 100) / 100
    const waitingTimeS = isDoubleStack ? doubleStackDelay : 0
    // RACE-CONTROL-01B: Aplicação do multiplicador de perda de pit lane sob neutralização (SC / VSC)
    const effectivePitMultiplier = activeNeut ? activeNeut.pitEntryPenaltyMultiplier : 1.0
    const adjustedPitLaneLoss = Math.round(pitLossBase * effectivePitMultiplier * 100) / 100
    const totalPitLoss = Math.round((adjustedPitLaneLoss + crewTotal) * 100) / 100

    pitTimeByDriverId.set(d.driverId, totalPitLoss)

    const pitRec: PitStopRecord = {
      id: `pit_${d.driverId}_L${nextLap}_${Date.now()}`,
      lap: nextLap,
      driverId: d.driverId,
      driverShort: d.driverShort,
      teamId: d.teamId,
      // TYRE-WEAR-LEDGER-02 fix (25/12/2026) — ESTE BLOCO DERRUBAVA A CORRIDA.
      //
      // DEFEITO MEDIDO: as quatro variáveis abaixo (`prevComp`, `wearNaTroca`,
      // `voltasNoStint`, `setQueSaiu`) eram declaradas DENTRO do laço anterior
      // — o que aplica o composto e fecha o stint — e usadas AQUI, no laço dos
      // tempos de pit-stop, que é OUTRO escopo. Em JavaScript isso é
      // `ReferenceError: prevComp is not defined`.
      //
      // Consequência real: a corrida morria na PRIMEIRA parada de qualquer carro,
      // com a tela ao vivo em branco (o React desmonta a árvore inteira). Foi
      // exatamente na volta 6 da Sprint de Xangai, quando o primeiro carro parou.
      // Não era problema de gravação nem de rede: era este erro.
      //
      // O TypeError que isto gerava nem chegava a aparecer no console porque a
      // árvore toda caía antes. Corrigido lendo o estado do próprio piloto, que
      // é onde a informação verdadeira deste laço está.
      //
      // `previousCompound`: o composto que ele usava ANTES desta parada. Como o
      // laço anterior já trocou `d.currentCompound`, comparamos com o composto
      // instalado: se mudou, o anterior é o último de `tyresUsed` antes do atual;
      // se não mudou, é o próprio atual.
      // PIT-RECORD-COMPOUND-01: o composto que SAIU vem de
      // `lastPitPreviousCompound`, capturado no laço anterior ANTES da troca.
      // Ler `tyresUsed[length-2]` produzia o composto NOVO em ambos os campos
      // (um composto repetido não entra de novo no array, então os dois índices
      // apontavam para o mesmo valor), e o resumo da corrida herdava a mentira.
      previousCompound:
        ((d as unknown as { lastPitPreviousCompound?: string }).lastPitPreviousCompound as
          | TyreCompoundExtended
          | undefined) || d.currentCompound,
      // O desgaste que SAIU foi zerado por `d.tyreWearPct = initialWear` na
      // troca. O valor verdadeiro está no último stint do ledger, fechado no
      // laço anterior com o desgaste exato do momento da parada.
      previousWearPct:
        (d.stintLedger && d.stintLedger.length > 0
          ? Number(d.stintLedger[d.stintLedger.length - 1].wearAtEndPct)
          : null) ?? Math.round(d.tyreWearPct * 10) / 10,
      previousStintLaps:
        (d.stintLedger && d.stintLedger.length > 0
          ? Number(d.stintLedger[d.stintLedger.length - 1].laps)
          : null) ?? d.tyreAgeLaps,
      previousTyreSetId:
        (d.stintLedger && d.stintLedger.length > 0
          ? String(d.stintLedger[d.stintLedger.length - 1].tyreSetId || '')
          : '') || d.currentTyreSetId,
      installedCompound: d.currentCompound,
      tyreSetId: d.currentTyreSetId,
      crewTimeS: baseCrewTime,
      pitLaneLossS: adjustedPitLaneLoss,
      waitingTimeS,
      serviceError: variable.serviceError,
      totalLossS: totalPitLoss,
      isDoubleStack,
      timestamp: new Date().toISOString(),
    }
    newPitRecords.push(pitRec)
    d.pitStopsHistory = [...(d.pitStopsHistory || []), pitRec]
    d.isServingPitStop = true
    d.currentServingPitStop = pitRec

    eventsThisLap.push(
      `PIT: ${d.driverShort} (${d.teamCode}) — ${newCompoundName(d.currentCompound)} (Troca: ${crewTotal.toFixed(2)}s, Perda Pit: ${totalPitLoss.toFixed(2)}s)${isDoubleStack ? ' [Double Stack]' : ''}`,
    )

    if (d.isPlayerTeam) {
      const channel = d.carIndex === 1 ? 'driver1' : 'driver2'
      newRadio.push({
        id: `rad_pit_${d.driverId}_${nextLap}`,
        lap: nextLap,
        channel,
        driverId: d.driverId,
        speaker: 'ENGINEER',
        text: `Parada de box realizada: troca em ${crewTotal.toFixed(2)}s (perda total no pit lane: ${totalPitLoss.toFixed(2)}s). Pneus ${newCompoundName(d.currentCompound)}. Saída livre!`,
        severity: 'info',
        timestamp: new Date().toISOString(),
      })
    }
  }

  // PISTA-VIVA-01 (28/12/2026): a superfície da pista desta volta é calculada UMA
  // vez para a frota inteira — é a pista, não o carro — e distribuída a todos.
  // O desgaste acumulado da prova alimenta os resíduos fora da linha.
  {
    const voltaAtual = (state.currentSimulatedLap ?? 1) + 1
    let desgasteAcumulado = 0
    for (const drv of updatedDrivers) {
      desgasteAcumulado += Number(drv.tyreWearPct) || 0
    }
    const superficie = computeTrackSurface({
      seed: `${state.careerId ?? 'RACE'}:R${state.currentSimulatedLap ?? 1}`,
      lap: voltaAtual,
      totalLaps: state.totalLaps || circuit.laps || 60,
      weather: trackWeather,
      cumulativeWear: desgasteAcumulado,
    })
    for (const drv of updatedDrivers) {
      ;(drv as unknown as { __trackSurface?: TrackSurfaceState }).__trackSurface = superficie
      // CAR-CONDITION-LIVE-04 (28/12/2026) — SESSÃO ANTIGA NÃO TEM O CAMPO.
      //
      // O objeto do piloto é criado no INÍCIO da sessão. Uma corrida que já estava
      // em andamento quando a correção subiu carrega o objeto antigo, sem
      // `componentConditionPct` — e o painel seguiria em 100% até o fim da prova.
      // Aqui o campo é preenchido a cada volta, a partir dos dados de peça que o
      // runtime JÁ tem. Válido para sessões velhas e novas.
      const drvBruto = drv as unknown as { componentConditionPct?: number }
      if (typeof drvBruto.componentConditionPct !== 'number') {
        const calculada = comporCondicaoDoCarro(drv as unknown as Record<string, number>)
        if (typeof calculada === 'number') drvBruto.componentConditionPct = calculada
      }
    }
    ;(state as unknown as { trackSurface?: TrackSurfaceState }).trackSurface = superficie
  }

  // D. Simulação dos tempos de volta de todos os pilotos ativos
  for (const d of updatedDrivers) {
    if (d.status !== 'FINISHED') continue

    const pitTimeThisLap = pitTimeByDriverId.get(d.driverId) || 0
    d.isServingPitStop = pitTimeThisLap > 0
    // RACE-CONTROL-01A: Se o carro precisa de reparo no box (asa quebrada ou furo) e entrou no pit stop agora, realiza o reparo!
    let repairExtraTimeS = 0
    if (pitTimeThisLap > 0 && d.damage) {
      if (d.damage.needsWingReplacement || d.damage.frontWingPct > 0) {
        repairExtraTimeS += 6.5 // tempo de troca do bico
        d.damage.frontWingPct = 0
        d.damage.needsWingReplacement = false
        eventsThisLap.push(
          `REPARO NO BOX: ${d.driverShort} substituiu a asa dianteira danificada (+6.5s)`,
        )
        if (d.isPlayerTeam) {
          const channel = d.carIndex === 1 ? 'driver1' : 'driver2'
          newRadio.push({
            id: `rad_repair_wing_${d.driverId}_${nextLap}`,
            lap: nextLap,
            channel,
            driverId: d.driverId,
            speaker: 'ENGINEER',
            text: `Bico dianteiro trocado com sucesso durante o pit stop. Aerodinâmica restaurada.`,
            severity: 'info',
            timestamp: new Date().toISOString(),
          })
        }
      }
      if (d.damage.hasPuncture) {
        d.damage.hasPuncture = false
        eventsThisLap.push(`REPARO NO BOX: ${d.driverShort} substituiu pneu furado por jogo novo`)
      }
    }

    // Degradação de pneus
    const baseWearRate = COMPOUND_WEAR_RATE[d.currentCompound]
    const driverTyreSkill = (115 - d.tyreManagement) / 35 // 0.85 a 1.15

    // Multiplicador da postura de ritmo:
    // POUCO_DESGASTE ('CONSERVATIVE'): -25% desgaste, tempo +0.20s a +0.35s (dependendo do piloto)
    // EQUILIBRADO ('BALANCED'): desgaste 100%, tempo neutro
    // MODO_ATAQUE ('AGGRESSIVE'): +35% desgaste, ganho potencial -0.15s a -0.30s (dependendo de carPerf/racePace)
    let paceWearMultiplier = 1.0
    let paceTimeDelta = 0.0

    if (d.currentPaceMode === 'AGGRESSIVE') {
      paceWearMultiplier = 1.35
      // Pilotos com alto ritmo de corrida aproveitam mais o modo ataque
      const aggrBenefit = 0.15 + (d.racePace / 100) * 0.12
      paceTimeDelta = -aggrBenefit
    } else if (d.currentPaceMode === 'CONSERVATIVE') {
      paceWearMultiplier = 0.75
      // Pilotos com alta consistência e tyre management perdem menos tempo ao poupar
      const saveCost = 0.28 - (d.tyreManagement / 100) * 0.1
      paceTimeDelta = Math.max(0.15, saveCost)
    }

    // PISTA-VIVA-01 (28/12/2026) — A PISTA MUDA DURANTE A CORRIDA.
    //
    // PEDIDO DO DONO: "durante a corrida seria legal termos a variação do
    // emborrachamento, sujeira e resíduos de forma dinâmica".
    //
    // O QUE EXISTIA: a pista era estática do início ao fim. `sectorGrip` era 1 (ou
    // menos, só com chuva) e nunca subia. O desgaste por volta era
    // `baseWearRate × skill × postura`, sem nenhum efeito da pista. Ou seja:
    //  - a borracha que os carros depositam não aquecia o asfalto nem dava aderência;
    //  - não havia sujeira / poeira fora da linha ideal (o "clag" das largadas);
    //  - o pneu gastava igual na volta 1 e na volta 40, com a mesma pista;
    //  - a condição de 100% do carro era só o dano de acidente (asa/suspensão/potência),
    //    não o desgaste mecânico acumulado.
    //
    // O MODELO (delta por volta, determinístico pela seed da prova):
    //  - EMBORRACHAMENTO: a cada volta a pista ganha aderência, com retorno
    //    decrescente — rápido nas primeiras voltas, quase nada depois de assentar.
    //  - SUJEIRA / CLAG: nas primeiras voltas há poeira e resíduos fora da linha,
    //    que caem rápido conforme os carros passam e limpam o traçado.
    //  - RESÍDUOS (marbles) FORA DA LINHA: quanto mais desgaste já foi depositado,
    //    mais bolinhas de borracha ficam fora do traçado — quem sai da linha paga.
    //  Esses três entram no DESGASTE do pneu (a pista "come" o composto) e no
    //  tempo de volta (aderência). Na chuva o emborrachamento não forma e a
    //  sujeira é lavada, então o efeito é atenuado pela água na pista.
    const pista = getLiveTrackSurface(d)
    if (pitTimeThisLap === 0) {
      const efeitoPista = 1 + pista.wearMultiplier
      d.tyreWearPct = Math.min(
        100,
        d.tyreWearPct + baseWearRate * driverTyreSkill * paceWearMultiplier * efeitoPista,
      )
    }
    // (desgaste por clima aplicado mais abaixo, junto à fitness composto x pista)

    // Perda de tempo por pneu desgastado — CURVA DE CLIFF.
    //
    // TYRE-PACE-CLIFF-01 (25/12/2026) — ESTA CONTA ESTAVA ERRADA E O EFEITO ERA
    // O CONTRÁRIO DO ESPERADO.
    //
    // A intenção, escrita no próprio código, era: até 30% não perde nada; de 30%
    // a 70% perde devagar; depois de 70% o pneu "desaba" (cliff). O segundo
    // trecho, porém, era calculado ISOLADO — `(desgaste - 70) * 0.06` — sem somar
    // o que já se perdia antes dos 70%. Resultado medido na virada:
    //
    //   desgaste 70%  ->  (70-70)*0.06   = 0,00s  ... ou  (70-30)*0.015 = 0,60s
    //   desgaste 75%  ->  (75-70)*0.06   = 0,30s
    //   desgaste 100% ->  (100-70)*0.06  = 1,80s
    //
    // Ou seja: o pneu com 75% de desgaste era MAIS RÁPIDO que o de 70%. A curva
    // caía no cliff em vez de acelerar. Consequência prática: correr com pneu
    // muito gasto compensava, e a estratégia de troca perdia o sentido — o
    // oposto do que o jogo quer ensinar.
    //
    // Correção: o trecho do cliff ACUMULA o que já se perdia até 70%
    //   base até 70% = (70 - 30) * 0.015 = 0,60s
    //   acima de 70% = 0,60 + (desgaste - 70) * 0.06
    // Agora 100% custa 2,40s por volta e a curva é monotônica, como tem de ser.
    const TYRE_CLIFF_START = 70
    const TYRE_WEAR_FREE_UNTIL = 30
    const TYRE_WEAR_RATE_GENTLE = 0.015 // s por ponto, de 30% a 70%
    const TYRE_WEAR_RATE_CLIFF = 0.06 // s por ponto, acima de 70%
    const TYRE_PENALTY_AT_CLIFF = (TYRE_CLIFF_START - TYRE_WEAR_FREE_UNTIL) * TYRE_WEAR_RATE_GENTLE // 0,60s

    // DECISÃO DO DONO (25/12/2026): "70% ponto caro".
    //
    // O limite é INCLUSIVO (`>=`): 70,0% já é o primeiro ponto do cliff, não o
    // último ponto confortável. A conta é a mesma nos dois lados — a curva é
    // contínua, 70% custa 0,60s de qualquer forma — mas o RÓTULO muda de lado, e
    // é o rótulo que ensina o jogador. Com `>=`, a faixa "segura" termina em
    // 69,9%, e tudo a partir de 70% é tratado como desgaste caro.
    let tyrePacePenalty = 0
    if (d.tyreWearPct >= TYRE_CLIFF_START) {
      // Cliff: acumula a base dos 30-70% E o trecho a partir de 70%.
      tyrePacePenalty =
        TYRE_PENALTY_AT_CLIFF + (d.tyreWearPct - TYRE_CLIFF_START) * TYRE_WEAR_RATE_CLIFF
    } else if (d.tyreWearPct > TYRE_WEAR_FREE_UNTIL) {
      tyrePacePenalty = (d.tyreWearPct - TYRE_WEAR_FREE_UNTIL) * TYRE_WEAR_RATE_GENTLE
    }

    // RACE-STRATEGY-01: clima real influencia ritmo, desgaste e risco por adequação composto x pista
    const weatherFit = compoundVsTrackFitness(d.currentCompound, trackWeather)
    const gripFactor =
      trackWeather.sectorGrip[0] * 0.34 +
      trackWeather.sectorGrip[1] * 0.33 +
      trackWeather.sectorGrip[2] * 0.33
    const driverWetSkill = 0.9 + (d.tyreManagement / 100) * 0.2 // pilotos com gestão melhor sofrem menos no molhado

    // Degradação adicional por pneu inadequado à pista + clima (apenas o excedente, sem duplicar a base)
    const weatherWear = weatherFit.wearMultiplier - 1
    if (pitTimeThisLap === 0 && weatherWear > 0) {
      d.tyreWearPct = Math.min(
        100,
        d.tyreWearPct + baseWearRate * driverTyreSkill * paceWearMultiplier * weatherWear,
      )
    }

    // TYRE-PUNCTURE-AT-100 (25/12/2026) — DECISÃO DO DONO: "pneu com 100% de
    // desgaste = furo".
    //
    // ANTES: o furo só existia como SORTEIO. Ele entrava no ramo de incidente
    // moderado e, mesmo ali, dependia do dado cair abaixo de 0,42 E do desgaste
    // já estar alto. Na prática um pneu em 100% podia completar a corrida
    // inteira sem furar — o limite máximo de desgaste só custava tempo
    // (2,40s/volta). Não havia consequência final.
    //
    // AGORA: ao registrar 100,0% o pneu fura. É CONSEQUÊNCIA, não sorte — e por
    // isso o pneu tem um fim previsível: ou o jogador para antes, ou o pneu
    // estoura.
    //
    // Determinístico de propósito: não consome `rng()`, então uma corrida salva
    // e retomada continua idêntica — o único acréscimo é este furo, que
    // acontece sempre na mesma volta para a mesma seed. O setor também é
    // derivado da volta, nunca sorteado, para não deslocar a sequência do
    // gerador e reescrever corridas já gravadas.
    //
    // Furo NÃO é abandono: custa ~5s por volta (ver `ongoingDamagePaceLoss`) até
    // o carro passar nos boxes, onde o pneu é trocado.
    if (
      pitTimeThisLap === 0 &&
      d.status === 'FINISHED' &&
      d.damage &&
      !d.damage.hasPuncture &&
      d.tyreWearPct >= 100
    ) {
      d.damage.hasPuncture = true
      const punctSector = (1 + (nextLap % 3)) as 1 | 2 | 3
      const punctIncident: RaceIncidentRecord = {
        id: `inc_${d.driverId}_L${nextLap}_PUNCT`,
        seed: state.seed,
        lap: nextLap,
        sector: punctSector,
        driverId: d.driverId,
        driverName: d.driverName,
        driverShort: d.driverShort,
        teamId: d.teamId,
        teamName: d.teamName,
        teamCode: d.teamCode,
        type: 'TYRE_PUNCTURE',
        severity: 'MODERATE',
        component: 'TYRE',
        consequence: 'BOX_FOR_REPAIR',
        timeLossS: 5.0,
        performancePenaltyS: 5.0,
        description: `Pneu de ${d.driverShort} chegou a 100% de desgaste e furou no Setor ${punctSector}.`,
        sportRestriction: 'Carro lento retornando aos boxes.',
        yellowFlagGenerated: false,
        yellowFlagDurationLaps: 0,
        resolvedLap: nextLap,
        timestamp: new Date().toISOString(),
      }
      generatedIncidentsThisLap.push(punctIncident)
      eventsThisLap.push(
        `PNEU NO LIMITE: ${d.driverShort} gastou o pneu até 100% e furou no Setor ${punctSector}`,
      )

      // IA: vai direto para os boxes; o pneu só é trocado na parada.
      if (!d.isPlayerTeam && !d.pendingPitStop) {
        d.pendingPitStop = {
          scheduledLap: nextLap,
          targetCompound: 'HARD',
          commandId: undefined,
        }
      } else if (d.isPlayerTeam) {
        const punctChannel = d.carIndex === 1 ? 'driver1' : 'driver2'
        newRadio.push({
          id: `rad_punc100_${d.driverId}_${nextLap}`,
          lap: nextLap,
          channel: punctChannel,
          driverId: d.driverId,
          speaker: 'DRIVER',
          text: `O pneu estourou! Não tinha mais borracha, eu avisei. Voltando devagar para os boxes.`,
          severity: 'warn',
          timestamp: new Date().toISOString(),
        })
      }
    }

    // WEATHER-TYRE-02: Avaliação física unificada de compatibilidade de pneus, aderência e incidentes.
    // Avalia:
    // - Aquaplanagem e perda severa de aderência (LOSS_OF_GRIP / LOCKUP / SPIN / OFF_TRACK / AQUAPLANING / COLLISION / DNF)
    // - Slicks em chuva / lâmina d'água: escalada de risco (volta a volta)
    // - Habilidade do piloto na chuva atenua o risco mas NÃO elimina a física de pneus inadequados.
    let incidentLapTimeLossS = 0

    if (pitTimeThisLap === 0 && nextLap >= 1) {
      const paceRiskMod =
        d.currentPaceMode === 'AGGRESSIVE' ? 1.5 : d.currentPaceMode === 'CONSERVATIVE' ? 0.6 : 1.0
      const tyreRiskMod = d.tyreWearPct > 80 ? 2.2 : d.tyreWearPct > 65 ? 1.4 : 1.0
      const wetRiskMod = weatherFit.riskMultiplier
      const aquaRisk = weatherFit.aquaplaningRisk || 0

      // REL-01 (25/12/2026) — RISCO EM DISPUTA DIRETA COM O COMPANHEIRO.
      //
      // A relação A→B só modifica o risco quando os dois carros estão
      // EFETIVAMENTE em disputa: mesma equipe e até 1,2s de diferença. Fora
      // disso o modificador não é aplicado — sem interação relevante, o
      // comportamento esportivo-base fica intacto (T14).
      //
      // O multiplicador é limitado a 1,45x (hostil). Não força colisão nem
      // abandono: multiplica o risco que o motor já calculava. Nenhum atributo,
      // tempo-base, física de pneu ou potência é tocado.
      let rivalRiskMod = 1.0
      const companheiroEmBriga = updatedDrivers.find(
        (o) =>
          o.status === 'FINISHED' &&
          o.teamId === d.teamId &&
          o.driverId !== d.driverId &&
          Math.abs((o.gapToLeaderS || 0) - (d.gapToLeaderS || 0)) < 1.2,
      )
      if (companheiroEmBriga) {
        const relKey = `${d.driverId}|${companheiroEmBriga.driverId}`
        const relScore = teammateRelationScores ? teammateRelationScores[relKey] : null
        if (relScore != null) {
          rivalRiskMod = directBattleRiskMultiplier(relationStateOf(relScore))
        }
      }

      // Piloto com maior consistência e tyre management reduz chance de erro,
      // mas fator mínimo (0.70) garante que pneu inadequado continua crítico!
      const driverConsistencyFactor = Math.max(
        0.7,
        Math.min(1.3, 1.4 - (d.consistency / 100) * 0.65),
      )
      const driverSkillDeficit =
        ((100 - d.consistency) * 0.00025 + (100 - d.starts) * 0.0001) * driverConsistencyFactor

      // Chance total somando risco de erro esportivo + risco direto de aquaplanagem/perda de aderência
      const aquaIncidentTrigger = aquaRisk > 0.15 ? aquaRisk * 0.045 * driverConsistencyFactor : 0
      const totalIncidentChance = Math.min(
        0.85,
        driverSkillDeficit * paceRiskMod * tyreRiskMod * wetRiskMod * rivalRiskMod +
          aquaIncidentTrigger,
      )

      const incRoll = rng()

      // Verificar proximidade com carro à frente ou atrás para colisões/toques
      const carAhead = updatedDrivers.find(
        (other) => other.status === 'FINISHED' && other.currentPosition === d.currentPosition - 1,
      )
      const isCloseBattle = carAhead && Math.abs(d.gapToLeaderS - carAhead.gapToLeaderS) < 1.2

      if (incRoll < totalIncidentChance) {
        const severityRoll = rng()
        const sector = (1 + Math.floor(rng() * 3)) as 1 | 2 | 3
        const incId = `inc_${d.driverId}_L${nextLap}_${Math.floor(rng() * 1000)}`

        // 1. INCIDENTE GRAVE: Colisão forte ou quebra estrutural -> DNF com bandeira amarela
        if (severityRoll < 0.12 && nextLap > 2) {
          if (d.damage) {
            d.damage.suspensionPct = 100
            d.damage.frontWingPct = 100
            d.damage.powerLossPct = 100
          }
          d.status = 'DNF_COLLISION'
          d.dnfLap = nextLap
          const isTouch = isCloseBattle && rng() < 0.5
          const isAquaplaningCrash =
            !isTouch && (aquaRisk > 0.35 || trackWeather.trackWaterDepthMm > 1.2)

          if (isTouch && carAhead && carAhead.status === 'FINISHED') {
            if (carAhead.damage) {
              carAhead.damage.frontWingPct = Math.max(carAhead.damage.frontWingPct, 65)
              carAhead.damage.needsWingReplacement = true
            }
            eventsThisLap.push(
              `DANO DE COLISÃO: ${carAhead.driverShort} sofreu avaria de asa dianteira no toque com ${d.driverShort}.`,
            )
            if (carAhead.isPlayerTeam) {
              const ch = carAhead.carIndex === 1 ? 'driver1' : 'driver2'
              newRadio.push({
                id: `rad_touch_dmg_${carAhead.driverId}_${nextLap}`,
                lap: nextLap,
                channel: ch,
                driverId: carAhead.driverId,
                speaker: 'DRIVER',
                text: `Houve toque forte na disputa com ${d.driverShort}! Minha asa dianteira está avariada.`,
                severity: 'warn',
                timestamp: new Date().toISOString(),
              })
            }
          }

          const collisionReason = isTouch
            ? `Colisão na disputa de posição com ${carAhead?.driverShort} no Setor ${sector}`
            : isAquaplaningCrash
              ? `Aquaplanagem violenta e choque contra a barreira de proteção no Setor ${sector}`
              : trackWeather.trackWaterDepthMm > 0.6
                ? `Aquaplanagem e choque contra a barreira de pneus no Setor ${sector}`
                : `Saída de pista em alta velocidade e impacto no Setor ${sector}`
          d.dnfReason = collisionReason

          const incident: RaceIncidentRecord = {
            id: incId,
            seed: state.seed,
            lap: nextLap,
            sector,
            driverId: d.driverId,
            driverName: d.driverName,
            driverShort: d.driverShort,
            teamId: d.teamId,
            teamName: d.teamName,
            teamCode: d.teamCode,
            otherDriverId: isTouch ? carAhead?.driverId : undefined,
            otherDriverName: isTouch ? carAhead?.driverName : undefined,
            otherDriverShort: isTouch ? carAhead?.driverShort : undefined,
            otherTeamCode: isTouch ? carAhead?.teamCode : undefined,
            type: isTouch ? 'COLLISION' : 'OFF_TRACK',
            severity: 'SEVERE',
            component: 'SUSPENSION',
            consequence: 'DNF',
            timeLossS: 0,
            performancePenaltyS: 0,
            description: `${d.driverShort} (${d.teamCode}) sofreu acidente no Setor ${sector}. ${collisionReason}.`,
            sportRestriction:
              'Carro danificado imobilizado na área externa. Bandeira amarela no setor.',
            yellowFlagGenerated: true,
            yellowFlagSector: sector,
            yellowFlagDurationLaps: 1,
            resolvedLap: nextLap + 1,
            timestamp: new Date().toISOString(),
          }
          generatedIncidentsThisLap.push(incident)

          currentYellowFlags.push({
            id: `yf_${incId}`,
            sector,
            startLap: nextLap,
            endLap: nextLap + 1,
            incidentId: incId,
            driverShort: d.driverShort,
            teamCode: d.teamCode,
            reason: `${d.driverShort} bateu no Setor ${sector}`,
            paceDeltaS: 1.5,
            overtakingRestricted: true,
          })

          eventsThisLap.push(
            `BANDEIRA AMARELA — Setor ${sector}: ${d.driverShort} bateu e abandonou.`,
          )
          newRadio.push({
            id: `rad_rc_crash_${incId}`,
            lap: nextLap,
            channel: 'team',
            speaker: 'SYSTEM',
            text: `DIREÇÃO DE PROVA: BANDEIRA AMARELA no Setor ${sector}. Acidente envolvendo ${d.driverShort}.`,
            severity: 'warn',
            timestamp: new Date().toISOString(),
          })

          if (d.isPlayerTeam) {
            const channel = d.carIndex === 1 ? 'driver1' : 'driver2'
            newRadio.push({
              id: `rad_crash_${d.driverId}_${nextLap}`,
              lap: nextLap,
              channel,
              driverId: d.driverId,
              speaker: 'DRIVER',
              text: `Bati forte nas proteções! O carro está destruído, estou fora.`,
              severity: 'warn',
              timestamp: new Date().toISOString(),
            })
          }
          continue
        }

        // 2. INCIDENTE MODERADO: Toque com dano de asa, suspensão avariada ou furo de pneu -> perda de tempo + box para reparo
        else if (severityRoll < 0.42) {
          const modType =
            isCloseBattle && rng() < 0.5
              ? 'TOUCH'
              : // RISCO DE FURO — mesmo limiar do cliff (decisão do dono,
                // 25/12/2026: "70% ponto caro"). Com `>=`, a partir de 70,0% o
                // pneu também passa a ser candidato a furo, coerente com a
                // leitura de que ali começa a zona cara.
                //
                // `!hasPuncture` evita furar duas vezes na mesma volta: em 100%
                // de desgaste o furo já é CERTO (TYRE-PUNCTURE-AT-100, acima) e
                // o sorteio viria só para duplicar o incidente.
                d.tyreWearPct >= 70 && !d.damage.hasPuncture
                ? 'TYRE_PUNCTURE'
                : 'WING_DAMAGE'
          if (modType === 'TYRE_PUNCTURE') {
            d.damage.hasPuncture = true
            incidentLapTimeLossS = 5.5 + rng() * 3.0
            const incident: RaceIncidentRecord = {
              id: incId,
              seed: state.seed,
              lap: nextLap,
              sector,
              driverId: d.driverId,
              driverName: d.driverName,
              driverShort: d.driverShort,
              teamId: d.teamId,
              teamName: d.teamName,
              teamCode: d.teamCode,
              type: 'TYRE_PUNCTURE',
              severity: 'MODERATE',
              component: 'TYRE',
              consequence: 'BOX_FOR_REPAIR',
              timeLossS: incidentLapTimeLossS,
              performancePenaltyS: 3.5,
              description: `Furo de pneu no carro de ${d.driverShort} no Setor ${sector}.`,
              sportRestriction: 'Carro lento retornando aos boxes.',
              yellowFlagGenerated: false,
              yellowFlagDurationLaps: 0,
              resolvedLap: nextLap,
              timestamp: new Date().toISOString(),
            }
            generatedIncidentsThisLap.push(incident)
            eventsThisLap.push(
              `FURO DE PNEU: ${d.driverShort} com pneu furado no Setor ${sector} (+${incidentLapTimeLossS.toFixed(1)}s)`,
            )

            // Se for IA, agenda box imediato
            if (!d.isPlayerTeam && !d.pendingPitStop) {
              d.pendingPitStop = {
                scheduledLap: nextLap,
                targetCompound: 'HARD',
                commandId: undefined,
              }
            } else if (d.isPlayerTeam) {
              const channel = d.carIndex === 1 ? 'driver1' : 'driver2'
              newRadio.push({
                id: `rad_punc_${d.driverId}_${nextLap}`,
                lap: nextLap,
                channel,
                driverId: d.driverId,
                speaker: 'DRIVER',
                text: `Pneu furou! Estou recolhendo para os boxes devagar.`,
                severity: 'warn',
                timestamp: new Date().toISOString(),
              })
            }
          } else {
            // Danos em asa dianteira
            d.damage.frontWingPct = 65
            d.damage.needsWingReplacement = true
            incidentLapTimeLossS = 3.2 + rng() * 2.0
            const incident: RaceIncidentRecord = {
              id: incId,
              seed: state.seed,
              lap: nextLap,
              sector,
              driverId: d.driverId,
              driverName: d.driverName,
              driverShort: d.driverShort,
              teamId: d.teamId,
              teamName: d.teamName,
              teamCode: d.teamCode,
              otherDriverId: isCloseBattle ? carAhead?.driverId : undefined,
              otherDriverShort: isCloseBattle ? carAhead?.driverShort : undefined,
              type: modType === 'TOUCH' ? 'TOUCH' : 'WING_DAMAGE',
              severity: 'MODERATE',
              component: 'FRONT_WING',
              consequence: 'BOX_FOR_REPAIR',
              timeLossS: incidentLapTimeLossS,
              performancePenaltyS: 1.8,
              description: isCloseBattle
                ? `Toque entre ${d.driverShort} e ${carAhead?.driverShort} no Setor ${sector}. Danos na asa dianteira.`
                : `${d.driverShort} danificou a asa dianteira ao passar sobre a zebra no Setor ${sector}.`,
              sportRestriction: 'Detritos na pista. Alerta aos concorrentes.',
              yellowFlagGenerated: false,
              yellowFlagDurationLaps: 0,
              resolvedLap: nextLap,
              timestamp: new Date().toISOString(),
            }
            generatedIncidentsThisLap.push(incident)
            eventsThisLap.push(
              `DANO DE ASA: ${d.driverShort} danificou asa dianteira (+${incidentLapTimeLossS.toFixed(1)}s)`,
            )

            // Se for IA, planeja parada para reparo
            if (!d.isPlayerTeam && !d.pendingPitStop) {
              d.pendingPitStop = {
                scheduledLap: nextLap,
                targetCompound: d.currentCompound,
                commandId: undefined,
              }
            } else if (d.isPlayerTeam) {
              const channel = d.carIndex === 1 ? 'driver1' : 'driver2'
              newRadio.push({
                id: `rad_wing_${d.driverId}_${nextLap}`,
                lap: nextLap,
                channel,
                driverId: d.driverId,
                speaker: 'DRIVER',
                text: `Quebrei a asa dianteira! Muito subesterço, precisamos trocar o bico.`,
                severity: 'warn',
                timestamp: new Date().toISOString(),
              })
            }
          }
        }

        // 3. INCIDENTE LEVE / MODERADO: Rodada (spin), saída de pista, perda de aderência ou aquaplanagem recuperada
        else {
          const isAquaSlide = aquaRisk > 0.25 && rng() < 0.5
          const isSpin = !isAquaSlide && rng() < 0.6
          const type: IncidentType = isAquaSlide ? 'OFF_TRACK' : isSpin ? 'SPIN' : 'OFF_TRACK'
          incidentLapTimeLossS = isAquaSlide
            ? 5.2 + rng() * 3.8
            : isSpin
              ? 4.5 + rng() * 3.5
              : 2.0 + rng() * 2.0
          const desc = isAquaSlide
            ? `${d.driverShort} sofreu aquaplanagem no Setor ${sector}, escapou pelo asfalto e retornou com perda de tempo.`
            : isSpin
              ? `${d.driverShort} rodou no Setor ${sector} e retornou à pista com perda de tempo.`
              : `${d.driverShort} escapou da pista na curva do Setor ${sector} e perdeu tempo na brita.`

          const incident: RaceIncidentRecord = {
            id: incId,
            seed: state.seed,
            lap: nextLap,
            sector,
            driverId: d.driverId,
            driverName: d.driverName,
            driverShort: d.driverShort,
            teamId: d.teamId,
            teamName: d.teamName,
            teamCode: d.teamCode,
            type,
            severity: 'LIGHT',
            component: 'NONE',
            consequence: 'TIME_LOSS',
            timeLossS: incidentLapTimeLossS,
            performancePenaltyS: 0,
            description: desc,
            sportRestriction: isSpin
              ? 'Bandeira amarela momentânea no setor.'
              : 'Aviso de limites de pista.',
            yellowFlagGenerated: isSpin,
            yellowFlagSector: isSpin ? sector : undefined,
            yellowFlagDurationLaps: isSpin ? 1 : 0,
            resolvedLap: nextLap,
            timestamp: new Date().toISOString(),
          }
          generatedIncidentsThisLap.push(incident)

          if (isSpin) {
            currentYellowFlags.push({
              id: `yf_${incId}`,
              sector,
              startLap: nextLap,
              endLap: nextLap,
              incidentId: incId,
              driverShort: d.driverShort,
              teamCode: d.teamCode,
              reason: `${d.driverShort} rodou no Setor ${sector}`,
              paceDeltaS: 1.2,
              overtakingRestricted: true,
            })
            eventsThisLap.push(
              `BANDEIRA AMARELA — Setor ${sector}: ${d.driverShort} rodou e voltou à pista (+${incidentLapTimeLossS.toFixed(1)}s).`,
            )
            newRadio.push({
              id: `rad_rc_spin_${incId}`,
              lap: nextLap,
              channel: 'team',
              speaker: 'SYSTEM',
              text: `DIREÇÃO DE PROVA: BANDEIRA AMARELA no Setor ${sector}. Um carro rodou na pista.`,
              severity: 'warn',
              timestamp: new Date().toISOString(),
            })
          } else {
            eventsThisLap.push(
              `ERRO: ${d.driverShort} escapou da pista no Setor ${sector} (+${incidentLapTimeLossS.toFixed(1)}s)`,
            )
          }

          if (d.isPlayerTeam) {
            const channel = d.carIndex === 1 ? 'driver1' : 'driver2'
            newRadio.push({
              id: `rad_spin_${d.driverId}_${nextLap}`,
              lap: nextLap,
              channel,
              driverId: d.driverId,
              speaker: 'DRIVER',
              text: isSpin
                ? `Rodei! Consegui controlar e retornar à pista, mas perdi tempo.`
                : `Travei as rodas e escapei da pista! Retomando o traçado.`,
              severity: 'warn',
              timestamp: new Date().toISOString(),
            })
          }
        }
      }
    }

    // Penalidade contínua de dano residual no carro (asa quebrada, suspensão, perda de potência)
    let ongoingDamagePaceLoss = 0
    if (d.damage) {
      if (d.damage.frontWingPct > 0) {
        ongoingDamagePaceLoss += (d.damage.frontWingPct / 100) * 1.8 // até 1.8s/volta sem asa
      }
      if (d.damage.powerLossPct > 0) {
        ongoingDamagePaceLoss += (d.damage.powerLossPct / 100) * 1.5 // até 1.5s/volta com perda de potência
      }
      if (d.damage.hasPuncture) {
        ongoingDamagePaceLoss += 5.0 // pneu furado custa ~5s por volta
      }
    }

    // RACE-CONTROL-01A: Efeito das Bandeiras Amarelas ativas nesta volta
    let yellowFlagLapPenaltyS = 0
    if (currentYellowFlags.length > 0) {
      for (const yf of currentYellowFlags) {
        yellowFlagLapPenaltyS = Math.max(yellowFlagLapPenaltyS, yf.paceDeltaS)
      }
    }

    // Ritmo base com potência efetiva da PU em função da condição física.
    // Mesmo critério da quebra: condição ausente vira 0 (pior caso), nunca 100.
    // PU-WEAR-LIVE-01: o RITMO também segue a peça que desgasta. Antes o carro corria
    // a prova inteira com a potência da condição de largada.
    const puCondPaceQueAnda =
      typeof d.currentPuConditionPct === 'number' && Number.isFinite(d.currentPuConditionPct)
        ? d.currentPuConditionPct
        : d.installedPuConditionPct
    const currentPuCondForPace =
      typeof puCondPaceQueAnda === 'number' && Number.isFinite(puCondPaceQueAnda)
        ? puCondPaceQueAnda
        : CONDICAO_PU_NAO_AUDITADA
    const effectiveEnginePower = calculateEffectiveEnginePower(d.enginePower, currentPuCondForPace)
    // RACE-TIME-NAN-01 (16/11/2026) — O TEMPO QUE VIRAVA `null`.
    //
    // DEFEITO MEDIDO: nas R15, R16 e R18/2027 o substituto (Kimi Antonelli,
    // `pil_0003`) aparecia com `totalTimeS: null` na classificação, mesmo tendo
    // CORRIDO — tinha `pitStopsCount: 1` e posição P15 entre tempos válidos.
    //
    // Causa: o ritmo é composto com `d.racePace`. Quando o piloto entra como
    // substituto, esse campo pode chegar `undefined`; `undefined * 0.3` vira
    // `NaN`, o `NaN` contamina `overallRacePace` → `lapTime` → e o tempo total
    // acumulado vira `NaN`. Ao gravar, `NaN` é serializado como `null`.
    //
    // Correção: nunca compor com campo ausente. Cada parcela tem valor neutro
    // explícito, e o resultado é validado antes de somar — se algo escapar,
    // cai num tempo plausível em vez de contaminar a corrida.
    const paceSeguro = (v: unknown, neutro: number): number => {
      const n = typeof v === 'number' ? v : Number(v)
      return Number.isFinite(n) ? n : neutro
    }
    const overallRacePace =
      paceSeguro(d.carPerformance, 80) * 0.45 +
      paceSeguro(effectiveEnginePower, 80) * 0.25 +
      paceSeguro(d.racePace, 78) * 0.3
    const baseDelta = (85 - overallRacePace) * 0.04
    const compoundDelta = COMPOUND_SPEED_DELTA[d.currentCompound]
    const consVariance = (100 - d.consistency) * 0.004 * (rng() - 0.5)

    // Penalidade de clima: grip reduzido + inadequação do composto (atenuada pela habilidade do piloto)
    const weatherPacePenalty =
      (weatherFit.paceDeltaS * (1 + (1 - gripFactor) * 0.4)) / driverWetSkill

    // CAR-COMPONENTS-01C3A: Adição da penalidade aerodinâmica de assoalho e difusor ao lapTime
    const aeroWearLapPenaltyS = d.aeroWearPenaltyS ?? 0

    // FREIO-WEAR-PERF-01 (27/12/2026): perda do freio desgastado nesta volta.
    const brakeWearLapPenaltyS = d.brakeWearPenaltyS ?? 0
    // PISTA-VIVA-01: o tempo de volta sente a pista (borracha × sujeira × resíduo).
    const pistaPaceDeltaS = getLiveTrackSurface(d).paceDeltaS

    // SETUP-CAMBER-01E2A1: Aplicação da penalidade de cambagem UMA ÚNICA VEZ por volta
    const camberLapDeltaS = d.camberNetLapDeltaS ?? 0

    // FRONT-WING-ADJUST-01 (25/12/2026): penalidade de asa fora da janela ideal.
    // O motor nunca usou `aeroWingAngle` na corrida — só a cambagem. Aqui a asa
    // vira tempo: 0,05s por grau de erro, teto de 0,45s. É o que dá sentido ao
    // ajuste de flap no pit stop.
    const asaAtual = d.activeFrontWingFlap ?? 5
    const asaLapDeltaS = frontWingLapDeltaS({
      flap: asaAtual,
      ideal: idealFrontWingFlap(circuit),
    })
    let lapTime =
      baseLap +
      baseDelta +
      compoundDelta +
      fuelEffect +
      tyrePacePenalty +
      consVariance +
      paceTimeDelta +
      weatherPacePenalty +
      pitTimeThisLap +
      repairExtraTimeS +
      incidentLapTimeLossS +
      ongoingDamagePaceLoss +
      aeroWearLapPenaltyS +
      // FREIO-WEAR-PERF-01: freio desgastado custa tempo em TODA volta.
      brakeWearLapPenaltyS +
      // PISTA-VIVA-01: emborrachamento (ganha), sujeira e resíduos (perdem).
      pistaPaceDeltaS +
      camberLapDeltaS +
      yellowFlagLapPenaltyS +
      // FRONT-WING-ADJUST-01 (25/12/2026): grau de asa fora da janela ideal custa
      // tempo por volta. Único lugar do motor onde `aeroWingAngle` tem efeito.
      asaLapDeltaS
    // RACE-CONTROL-01B: Aplicação do ritmo reduzido regulamentar de neutralização (SC / VSC)
    if (activeNeut && (activeNeut.phase === 'DEPLOYED' || activeNeut.phase === 'ACTIVE')) {
      if (activeNeut.type === 'VSC') {
        // VSC: redução uniforme com delta regulamentar para todos os carros (+4.8s)
        lapTime += 4.8
      } else if (activeNeut.type === 'SAFETY_CAR') {
        // SC: ritmo fortemente reduzido (+9.5s)
        lapTime += 9.5
      }
    }

    // RACE-TIME-NAN-01: valida a volta antes de acumular. Um `NaN` aqui vira
    // `null` no registro gravado e o piloto fica "terminou sem tempo", que é o
    // sintoma que apareceu na classificação da R15. Se o cálculo falhar, usamos
    // um tempo plausível (ritmo neutro do traçado) em vez de contaminar.
    const voltaCalculada = Math.round(lapTime * 1000) / 1000
    const roundedLapTime = Number.isFinite(voltaCalculada)
      ? voltaCalculada
      : Math.round((circuit.tempoVoltaRefS || 80) * 1.05 * 1000) / 1000
    if (!Number.isFinite(voltaCalculada)) {
      console.warn(
        '[RACE-TIME-NAN-01] volta com tempo inválido para ' +
          d.driverId +
          ' na volta ' +
          (nextLap || '?') +
          '; usando tempo neutro.',
      )
    }
    d.previousLapTimeS = d.currentLapTimeS
    d.currentLapTimeS = roundedLapTime
    // Garante que o acumulado nunca receba NaN (protege o total já somado).
    if (!Number.isFinite(d.totalAccumulatedTimeS)) d.totalAccumulatedTimeS = 0
    d.totalAccumulatedTimeS += roundedLapTime
    d.weatherState = trackWeather

    // Volta mais rápida pessoal (apenas em voltas sem neutralização e sem pit)
    const isNeutralizedLap = Boolean(
      activeNeut && (activeNeut.phase === 'DEPLOYED' || activeNeut.phase === 'ACTIVE'),
    )
    if (pitTimeThisLap === 0 && !isNeutralizedLap && roundedLapTime < d.fastestLapS) {
      d.fastestLapS = roundedLapTime
    }

    // Volta mais rápida geral (apenas em voltas sem neutralização e sem pit)
    if (pitTimeThisLap === 0 && !isNeutralizedLap && roundedLapTime < updatedFastestLap.timeS) {
      updatedFastestLap = {
        driverId: d.driverId,
        driverName: d.driverName,
        teamName: d.teamName,
        lap: nextLap,
        timeS: roundedLapTime,
      }
      eventsThisLap.push(`MELHOR VOLTA: ${d.driverShort} — ${roundedLapTime.toFixed(3)}s`)
      if (d.isPlayerTeam) {
        newRadio.push({
          id: `rad_fl_${d.driverId}_${nextLap}`,
          lap: nextLap,
          channel: 'team',
          driverId: d.driverId,
          speaker: 'ENGINEER',
          text: `Volta mais rápida da corrida para você, ${d.driverShort}! ${roundedLapTime.toFixed(3)}s.`,
          severity: 'success',
          timestamp: new Date().toISOString(),
        })
      }
    }
  }

  // E. Ordenar classificação desta volta e atualizar posições
  const activeThisLap = updatedDrivers.filter((d) => d.status === 'FINISHED')

  // RACE-CONTROL-01B: Se sob neutralização (SC ou VSC), ultrapassagens em pista são proibidas.
  // Carros preservam estritamente sua ordem válida, exceto quem parou nos boxes ou sofreu DNF.
  const isNeutralized = Boolean(
    activeNeut && (activeNeut.phase === 'DEPLOYED' || activeNeut.phase === 'ACTIVE'),
  )
  if (isNeutralized) {
    // Ordenar respeitando: carros que NÃO pararam nos boxes mantêm a ordem relativa da volta anterior;
    // carros que pararam nos boxes são realocados conforme o tempo acumulado acrescido da parada.
    activeThisLap.sort((a, b) => {
      const aPit = a.isServingPitStop
      const bPit = b.isServingPitStop
      if (aPit !== bPit) {
        // Se um parou e o outro não, compara pelo tempo total acumulado
        return a.totalAccumulatedTimeS - b.totalAccumulatedTimeS
      }
      if (!aPit && !bPit) {
        // Nenhum dos dois parou: proibição de ultrapassagem! Manter estritamente a posição da volta anterior
        return a.currentPosition - b.currentPosition
      }
      // Ambos pararam: ordem de saída dos boxes (tempo acumulado)
      return a.totalAccumulatedTimeS - b.totalAccumulatedTimeS
    })
  } else {
    // RACE-OVERTAKE-01 (16/11/2026) — RITMO APROXIMA, DISPUTA DECIDE.
    //
    // Antes: `sort` puro por tempo acumulado. Quem tinha tempo menor SUBIA
    // automaticamente — sem ataque, sem defesa, sem evento. Era a "ultrapassagem
    // automática" descrita no ticket.
    //
    // Agora: o tempo define a ORDEM DE APROXIMAÇÃO; a passagem é decidida em
    // `overtakeService`, que pesa ataque × defesa, ritmo, pneu, circuito, clima e
    // agressividade. Tentativa frustrada custa tempo (o atacante fica preso atrás).
    activeThisLap.sort((a, b) => a.totalAccumulatedTimeS - b.totalAccumulatedTimeS)

    try {
      const perfil = circuitOvertakeProfile({
        lengthKm: circuit.extensaoKm,
        laps: circuit.voltas,
        name: circuit.nome,
      })
      const disputa = resolveOvertakes({
        ordered: activeThisLap.map((d) => ({
          driverId: d.driverId,
          position: d.currentPosition,
          totalTimeS: d.totalAccumulatedTimeS,
          overtaking: d.overtaking,
          defending: d.defending,
          consistency: d.consistency,
          compound: d.currentCompound,
          tyreWearPct: d.tyreWearPct,
          paceMode: d.currentPaceMode,
        })),
        seed: String(state.seed || 'APEX'),
        round: Number((state as unknown as { round?: number }).round) || 1,
        lap: nextLap,
        circuit: perfil,
        wet: /CHUVA/i.test(String(trackWeather?.condition || '')),
        // Bandeira amarela proíbe ultrapassagem (regra desportiva).
        yellowFlag: currentYellowFlags.length > 0,
      })

      // Aplica as PASSAGENS CONFIRMADAS: só quem realmente passou muda de lugar.
      if (disputa.completed.length > 0) {
        const ordem = activeThisLap.map((d) => d.driverId)
        for (const { attackerId, defenderId } of disputa.completed) {
          const iAtk = ordem.indexOf(attackerId)
          const iDef = ordem.indexOf(defenderId)
          if (iAtk > iDef && iDef >= 0) {
            // Troca física de posição na ordem da volta.
            ordem.splice(iAtk, 1)
            ordem.splice(iDef, 0, attackerId)
          }
        }
        const porId = new Map(activeThisLap.map((d) => [d.driverId, d]))
        activeThisLap.length = 0
        for (const id of ordem) {
          const d = porId.get(id)
          if (d) activeThisLap.push(d)
        }
      }

      // Tentativas frustradas: o atacante paga o custo de ter tentado.
      if (disputa.failed.length > 0) {
        const porId = new Map(activeThisLap.map((d) => [d.driverId, d]))
        for (const f of disputa.failed) {
          const atk = porId.get(f.attackerId)
          if (atk) {
            atk.totalAccumulatedTimeS =
              Math.round((atk.totalAccumulatedTimeS + f.penaltyS) * 1000) / 1000
          }
        }
      }

      if (disputa.completed.length > 0 || disputa.failed.length > 0) {
        console.info(
          '[RACE-OVERTAKE-01] L' +
            nextLap +
            ': ' +
            disputa.completed.length +
            ' ultrapassagem(ns), ' +
            disputa.failed.length +
            ' tentativa(s) frustrada(s) — ' +
            perfil.label,
        )
      }
      ;(state as unknown as { overtakeLog?: unknown }).overtakeLog = [
        ...((state as unknown as { overtakeLog?: unknown[] }).overtakeLog || []),
        { lap: nextLap, ...disputa },
      ]
    } catch (ovErr) {
      // Disputa nunca derruba a corrida: sem ela, vale a ordem por tempo.
      console.warn('[RACE-OVERTAKE-01] falha ao resolver ultrapassagens:', ovErr)
    }
  }

  const leaderTime = activeThisLap[0]?.totalAccumulatedTimeS || 0

  // RACE-CONTROL-01B: Compactação progressiva sob Safety Car vs Preservação de intervalos sob VSC
  if (
    activeNeut &&
    activeNeut.type === 'SAFETY_CAR' &&
    (activeNeut.phase === 'DEPLOYED' || activeNeut.phase === 'ACTIVE')
  ) {
    // Formação da fila ocorre PROGRESSIVAMENTE a partir das posições existentes
    // scBunchingProgress avança (ex: 0.35, 0.70, 1.00)
    // O gap ideal de comboio atrás do SC é de ~1.0s a 1.2s entre cada carro.
    // O gap real converge suavemente: gapFinal = gapReal * (1 - progress) + gapFila * progress
    const progress = activeNeut.scBunchingProgress || 0.35
    let simulatedCumulativeGap = 0
    activeThisLap.forEach((d, idx) => {
      d.currentPosition = idx + 1
      if (idx === 0) {
        d.gapToLeaderS = 0
        simulatedCumulativeGap = 0
      } else {
        const rawGap = Math.max(0, d.totalAccumulatedTimeS - leaderTime)
        const idealQueueGap = idx * 1.05 // ~1.05s por carro na fila do SC
        const bunchedGap = rawGap * (1 - progress) + idealQueueGap * progress
        d.gapToLeaderS = Math.round(bunchedGap * 1000) / 1000
        // Ajustar totalAccumulatedTimeS para manter consistência sem teletransporte
        d.totalAccumulatedTimeS = leaderTime + d.gapToLeaderS
      }
    })
  } else {
    // VSC ou Corrida Normal: gaps estritamente naturais por tempo acumulado sem compactação artificial
    activeThisLap.forEach((d, idx) => {
      d.currentPosition = idx + 1
      d.gapToLeaderS = Math.round((d.totalAccumulatedTimeS - leaderTime) * 1000) / 1000
    })
  }

  // RACE-CONTROL-01B, RACE-CONTROL-01C1 & RACE-CONTROL-01C2A: Avaliação da Direção de Prova sobre novos incidentes gerados NESTA volta
  if (generatedIncidentsThisLap.length > 0) {
    // Filtrar incidentes já resolvidos em bandeiras vermelhas anteriores para evitar re-disparos imediatos da mesma causa
    const resolvedIncidentIds = new Set<string>()
    for (const pastRf of redFlagsHistory) {
      if (pastRf.restartExecuted || pastRf.resolvedProvisionally) {
        if (pastRf.incidentId) resolvedIncidentIds.add(pastRf.incidentId)
        if (pastRf.incidentIds) {
          for (const id of pastRf.incidentIds) resolvedIncidentIds.add(id)
        }
      }
    }
    const freshIncidents = generatedIncidentsThisLap.filter(
      (inc) => !resolvedIncidentIds.has(inc.id),
    )

    const neutDecision =
      freshIncidents.length > 0
        ? evaluateRaceControlDecision(freshIncidents, activeNeut, trackWeather, rng, {
            enableRedFlagEvaluation:
              options?.allowRedFlagEvaluation || Boolean(state.forcedRestartActive),
          })
        : null

    if (neutDecision) {
      // PRECEDÊNCIA ESPORTIVA: BANDEIRA VERMELHA tem precedência máxima sobre SC e VSC.
      // Novos incidentes graves continuam elegíveis para nova interrupção.
      // Substitui e encerra qualquer neutralização menor ativa imediatamente sem coexistência incompatível.
      if (neutDecision.type === 'RED_FLAG') {
        const rfId = `rf_L${nextLap}_${Math.floor(rng() * 10000)}`
        const rfSequence = (redFlagsHistory.length || 0) + 1
        const leader = activeThisLap[0]
        const rfState: import('./raceIncidentModel').RedFlagState = {
          id: rfId,
          lap: nextLap,
          officialLap: nextLap,
          stage: 'RED_FLAG',
          sequence: rfSequence,
          redFlagEventId: `RED_FLAG_${state.careerId || 'CAREER'}_${state.eventId || 'EVENT'}_${rfSequence}`,
          suspendedAt: new Date().toISOString(),
          reasonCategory: neutDecision.redFlagReasonCategory || 'SEVERE_ACCIDENT',
          reason: neutDecision.reason,
          incidentId: neutDecision.incident.id,
          incidentIds: [neutDecision.incident.id],
          trackCondition: trackWeather.condition,
          carsPreservedCount: activeThisLap.length,
          leaderDriverId: leader?.driverId || '',
          activeClassificationSnapshot: activeThisLap.map((drv) => ({
            driverId: drv.driverId,
            position: drv.currentPosition,
            lap: nextLap,
            gapToLeaderS: drv.gapToLeaderS,
            status: drv.status,
            tyreWearPct: Math.round(drv.tyreWearPct * 10) / 10,
          })),
          isSuspended: true,
          resumptionPending: true,
          resolvedProvisionally: false,
        }

        // Se havia SC ou VSC ativo, encerra a neutralização menor e arquiva no histórico
        if (activeNeut) {
          activeNeut.phase = 'RESUMED'
          neutralizationsHistory.push({ ...activeNeut })
        }

        activeNeut = {
          id: `neut_${rfId}`,
          type: 'RED_FLAG',
          phase: 'SUSPENDED',
          startLap: nextLap,
          endLap: nextLap,
          incidentId: neutDecision.incident.id,
          incidentSector: neutDecision.incident.sector,
          driverShort: neutDecision.incident.driverShort,
          teamCode: neutDecision.incident.teamCode,
          reason: neutDecision.reason,
          lapsActive: 1,
          scBunchingProgress: 0,
          pitEntryPenaltyMultiplier: 0,
          overtakingProhibited: true,
          redFlagDetails: rfState,
        }

        activeRedFlag = rfState
        redFlagsHistory.push(rfState)

        eventsThisLap.push(`DIREÇÃO DE PROVA: BANDEIRA VERMELHA — ${neutDecision.reason}`)
        newRadio.push({
          id: `rad_rf_deploy_${rfId}`,
          lap: nextLap,
          channel: 'race_control',
          speaker: 'SYSTEM',
          text: `BANDEIRA VERMELHA — Corrida suspensa na Volta ${nextLap}. Todos os monopostos devem recolher ao pit lane em baixa velocidade.`,
          severity: 'error',
          timestamp: new Date().toISOString(),
        })

        // Cancelar decisões pendentes que não fazem sentido com corrida paralisada
        // Não oferecer pit stop sob neutralização quando em bandeira vermelha
      } else {
        // Se não havia neutralização OU se a nova for SAFETY_CAR e a atual era apenas VSC (elevação de regime)
        const canDeploy =
          !activeNeut || (neutDecision.type === 'SAFETY_CAR' && activeNeut.type === 'VSC')
        if (canDeploy) {
          const neutId = `neut_${neutDecision.type}_L${nextLap}_${Math.floor(rng() * 1000)}`
          activeNeut = {
            id: neutId,
            type: neutDecision.type,
            phase: 'DEPLOYED',
            startLap: nextLap,
            endLap: nextLap + neutDecision.durationLaps,
            incidentId: neutDecision.incident.id,
            incidentSector: neutDecision.incident.sector,
            driverShort: neutDecision.incident.driverShort,
            teamCode: neutDecision.incident.teamCode,
            reason: neutDecision.reason,
            lapsActive: 1,
            scBunchingProgress: neutDecision.type === 'SAFETY_CAR' ? 0.35 : 0,
            pitEntryPenaltyMultiplier: neutDecision.pitMultiplier,
            overtakingProhibited: true,
          }

          if (neutDecision.type === 'SAFETY_CAR') {
            eventsThisLap.push(
              `DIREÇÃO DE PROVA: SAFETY CAR NA PISTA — Acidente no Setor ${neutDecision.incident.sector} (${neutDecision.incident.driverShort}).`,
            )
            newRadio.push({
              id: `rad_sc_deploy_${neutId}`,
              lap: nextLap,
              channel: 'race_control',
              speaker: 'SYSTEM',
              text: `SAFETY CAR NA PISTA — Acidente no setor ${neutDecision.incident.sector}. Reduzir velocidade e formar comboio.`,
              severity: 'warn',
              timestamp: new Date().toISOString(),
            })
          } else {
            eventsThisLap.push(
              `DIREÇÃO DE PROVA: VIRTUAL SAFETY CAR (VSC) ACIONADO — Incidente no Setor ${neutDecision.incident.sector}.`,
            )
            newRadio.push({
              id: `rad_vsc_deploy_${neutId}`,
              lap: nextLap,
              channel: 'race_control',
              speaker: 'SYSTEM',
              text: 'DIREÇÃO DE PROVA — VSC acionado. Reduzir velocidade e respeitar o delta regulamentar.',
              severity: 'warn',
              timestamp: new Date().toISOString(),
            })
          }
        }

        // Consultar equipe humana sobre oportunidade estratégica de parada durante neutralização
        // (Perda de pit stop é 30% a 38% menor sob SC/VSC!)
        const targetHuman = p1Driver || p2Driver
        if (targetHuman && targetHuman.pitStopsDone < 3) {
          const alreadyHasNeutDecision = newPendingDecisions.some(
            (pd) => !pd.resolved && pd.type === 'NEUTRALIZATION_PIT_OPPORTUNITY',
          )
          if (!alreadyHasNeutDecision) {
            const decId = `dec_neut_pit_${targetHuman.driverId}_V${nextLap}`
            const neutAvailableNow = computeAvailableCompounds(
              { ...state, playerTyreInventory: updatedPlayerTyreInventory },
              targetHuman.driverId,
            )
            const neutSuggest: TyreCompoundExtended =
              trackWeather.trackWaterDepthMm >= 1.0
                ? trackWeather.trackWaterDepthMm >= 2.6
                  ? 'WET'
                  : 'INTERMEDIATE'
                : targetHuman.currentCompound === 'SOFT'
                  ? 'MEDIUM'
                  : 'HARD'

            newPendingDecisions.push({
              id: decId,
              type: 'NEUTRALIZATION_PIT_OPPORTUNITY',
              origin: 'SAFETY_CAR_WINDOW',
              neutralizationType: neutDecision.type,
              driverId: targetHuman.driverId,
              driverName: targetHuman.driverName,
              driverShort: targetHuman.driverShort,
              carIndex: targetHuman.carIndex || 1,
              lap: nextLap,
              title: `Oportunidade sob ${neutDecision.type === 'SAFETY_CAR' ? 'Safety Car' : 'VSC'}: ${targetHuman.driverShort} (Volta ${nextLap})`,
              description: `A direção acionou ${neutDecision.type === 'SAFETY_CAR' ? 'Safety Car' : 'VSC'}. A perda relativa de tempo no pit lane é menor (~${Math.round((1 - neutDecision.pitMultiplier) * 100)}% de ganho relativo). Deseja chamar o piloto para troca?`,
              reason: `Neutralização na volta ${nextLap} por ${neutDecision.incident.driverShort}. Menor perda relativa no pit lane.`,
              currentPosition: targetHuman.currentPosition,
              gapToLeaderS: targetHuman.gapToLeaderS,
              currentCompound: targetHuman.currentCompound,
              currentWearPct: Math.round(targetHuman.tyreWearPct * 10) / 10,
              suggestedCompound: neutSuggest,
              availableCompounds: neutAvailableNow,
              options: [
                {
                  id: 'box_under_neutralization',
                  label: `PARAR SOB ${neutDecision.type === 'SAFETY_CAR' ? 'SAFETY CAR' : 'VSC'} (${newCompoundName(neutSuggest).toUpperCase()})`,
                  description: 'Aproveita a neutralização e realiza a parada com menor custo.',
                  compound: neutSuggest,
                  action: 'BOX_NOW',
                },
                {
                  id: 'stay_out_neutralization',
                  label: 'PERMANECER NA PISTA',
                  description: 'Mantém a posição de pista e não entra nos boxes.',
                  action: 'CANCEL_OR_REJECT',
                },
              ],
              resolved: false,
            })

            const humanChannel = targetHuman.carIndex === 1 ? 'driver1' : 'driver2'
            newRadio.push({
              id: `rad_neut_eng_${decId}`,
              lap: nextLap,
              channel: humanChannel,
              driverId: targetHuman.driverId,
              speaker: 'ENGINEER',
              text: `Engenheiro: oportunidade de parada com menor perda relativa de tempo sob ${neutDecision.type === 'SAFETY_CAR' ? 'Safety Car' : 'VSC'}. Deseja chamar o piloto?`,
              severity: 'info',
              timestamp: new Date().toISOString(),
            })
          }
        }
      }
    }
  }

  // TYRE-WEAR-LEDGER-03 (25/12/2026) — FECHA O STINT DE QUEM ABANDONA NO MEIO.
  //
  // O fechamento do último stint existia só dentro do `if (isFinished)`, na
  // bandeirada. Isso produzia dois erros ao mesmo tempo para um piloto que saía,
  // por exemplo, na volta 33:
  //   1. o pneu que ele estava usando NO ABANDONO nunca era registrado;
  //   2. na volta 58 o laço da bandeirada gravava um "stint" de 33 até 58 para
  //      um carro que já não estava na prova.
  //
  // Aqui o stint fecha no INSTANTE do abandono, com o desgaste real daquele
  // momento. A marca `endedBy: 'DNF'` torna o laço da bandeirada idempotente
  // (ele ignora quem já foi fechado por abandono).
  for (const d of updatedDrivers) {
    if (!d.isPlayerTeam) continue
    const abandonouAgora =
      (d.status === 'DNF_MECHANICAL' || d.status === 'DNF_COLLISION') && d.dnfLap === nextLap
    if (!abandonouAgora) continue
    if ((d.stintLedger || []).some((s) => s.endedBy === 'DNF')) continue

    const setDnfId = d.currentTyreSetId
    const wearDnf = Math.round(d.tyreWearPct * 10) / 10
    if (setDnfId) {
      const invDnf = updatedPlayerTyreInventory[d.driverId] || []
      const setDnf = invDnf.find((s) => s.id === setDnfId)
      if (setDnf) {
        setDnf.wearPct = wearDnf
        setDnf.lifePct = Math.max(0, Math.round((100 - wearDnf) * 10) / 10)
        setDnf.lapsUsed = (setDnf.lapsUsed || 0) + (d.tyreAgeLaps || 0)
        setDnf.isAvailable = setDnf.lifePct > 0
      }
    }
    d.stintLedger = [
      ...(d.stintLedger || []),
      {
        compound: d.currentCompound,
        tyreSetId: setDnfId,
        startLap: Math.max(1, nextLap - (d.tyreAgeLaps || 0)),
        endLap: nextLap,
        laps: d.tyreAgeLaps || 0,
        wearAtEndPct: wearDnf,
        endedBy: 'DNF' as const,
      },
    ]
  }

  // Bandeirada ao atingir a volta final
  const isFinished = nextLap >= totalLaps
  if (isFinished) {
    eventsThisLap.push(`BANDEIRADA! Corrida finalizada em ${totalLaps} voltas.`)
    // TYRE-WEAR-LEDGER-01: fecha o ÚLTIMO stint de cada piloto da equipe, que
    // nunca passa pelo box de troca. Sem isto, o pneu que estava na pista na
    // bandeirada (ou no abandono) ficava fora do registro — e o inventário
    // terminava com jogos de chuva "0 voltas" mesmo tendo rodado a corrida.
    // TYRE-WEAR-LEDGER-03: quem já saiu da prova teve o stint fechado no instante
    // do abandono; aqui só entram os carros que ainda estavam na pista.
    for (const d of updatedDrivers.filter(
      (drv) => drv.isPlayerTeam && !(drv.stintLedger || []).some((s) => s.endedBy === 'DNF'),
    )) {
      const setFinalId = d.currentTyreSetId
      const wearFinal = Math.round(d.tyreWearPct * 10) / 10
      if (setFinalId) {
        const inv = updatedPlayerTyreInventory[d.driverId] || []
        const setFinal = inv.find((s) => s.id === setFinalId)
        if (setFinal) {
          setFinal.wearPct = wearFinal
          setFinal.lifePct = Math.max(0, Math.round((100 - wearFinal) * 10) / 10)
          setFinal.lapsUsed = (setFinal.lapsUsed || 0) + (d.tyreAgeLaps || 0)
          setFinal.isAvailable = setFinal.lifePct > 0
        }
      }
      d.stintLedger = [
        ...(d.stintLedger || []),
        {
          compound: d.currentCompound,
          tyreSetId: setFinalId,
          startLap: Math.max(1, nextLap - (d.tyreAgeLaps || 0)),
          endLap: nextLap,
          laps: d.tyreAgeLaps || 0,
          wearAtEndPct: wearFinal,
          endedBy: d.status === 'FINISHED' ? 'BANDEIRADA' : 'DNF',
        },
      ]
    }
    for (const d of updatedDrivers.filter((drv) => drv.isPlayerTeam && drv.status === 'FINISHED')) {
      const channel = d.carIndex === 1 ? 'driver1' : 'driver2'
      newRadio.push({
        id: `rad_finish_${d.driverId}_${nextLap}`,
        lap: nextLap,
        channel,
        driverId: d.driverId,
        speaker: 'ENGINEER',
        text: `Bandeira quadriculada! P${d.currentPosition} para você, ${d.driverShort}. Bom trabalho!`,
        severity: d.currentPosition <= 10 ? 'success' : 'info',
        timestamp: new Date().toISOString(),
      })
    }
  }

  const allIncidents = [...(state.incidentsHistory || []), ...generatedIncidentsThisLap]

  // INJURY-PAUSE-01 (14/11/2026): lesão vigente por piloto, vinda do roster
  // injetado no estado da sessão pelo chamador (o motor não fala com o banco).
  // Box de pausa precisa mostrar "lesionado · retorna na etapa X" no corpo
  // quando o incidente for de um piloto do jogador que já está lesionado.
  // A lesão NÃO é decidida aqui: isso é do fechamento da etapa.
  const injuryRoster = (state as unknown as { injuryRoster?: Record<string, unknown> }).injuryRoster
  const injuryLineFor = (driverId: string) => {
    const rec = injuryRoster?.[driverId] as
      | { driverId?: string; severity?: string; returnsAtRound?: number; returnsAtSeason?: number }
      | undefined
    if (!rec || !rec.driverId || !rec.returnsAtRound) return null
    const sev = String(rec.severity || 'LEVE')
    const grav = sev === 'GRAVE' ? 'grave' : sev === 'MODERADA' ? 'moderada' : 'leve'
    return {
      driverId: rec.driverId,
      severity: sev,
      label: 'lesionado',
      body: `lesionado (${grav}) · retorna na etapa ${rec.returnsAtRound}${rec.returnsAtSeason ? ` de ${rec.returnsAtSeason}` : ''}`,
      returnsAtRound: rec.returnsAtRound,
      returnsAtSeason: rec.returnsAtSeason,
    }
  }

  // INCIDENT-PAUSE-01: decisão informativa INCIDENT_ALERT para incidentes envolvendo
  // pilotos da equipe do jogador (isPlayerTeam). Pausa o avanço e abre o box de
  // alerta. Idempotente: a decisão usa o id canônico do incidente, portanto
  // re-executar/registrar a mesma volta nunca duplica o aviso.
  for (const inc of generatedIncidentsThisLap) {
    const playerIncidentDriver = updatedDrivers.find(
      (d) => d.driverId === inc.driverId && d.isPlayerTeam,
    )
    if (!playerIncidentDriver) continue
    const alertId = `dec_incident_alert_${inc.id}`
    if (newPendingDecisions.some((pd) => pd.id === alertId)) continue

    // INJURY-PAUSE-01 (14/11/2026): se o piloto já chegou a esta etapa
    // lesionado, o box do incidente diz isso no corpo — "lesionado · retorna
    // na etapa X". A lesão NÃO é decidida aqui (isso é do fechamento da
    // etapa, INJURY-SYSTEM-01); aqui só se informa a lesão que já existe.
    const lesaoDoPiloto = injuryLineFor(playerIncidentDriver.driverId)

    newPendingDecisions.push({
      id: alertId,
      type: 'INCIDENT_ALERT',
      origin: 'RADIO_ORDER',
      driverId: playerIncidentDriver.driverId,
      driverName: playerIncidentDriver.driverName,
      driverShort: playerIncidentDriver.driverShort,
      carIndex: playerIncidentDriver.carIndex || 1,
      lap: inc.lap,
      title: `Incidente: ${inc.driverShort} (Volta ${inc.lap}, Setor ${inc.sector})`,
      description: inc.description,
      reason: `${consequenceLabel(inc.consequence)}${inc.otherDriverShort ? ` · Envolvido: ${inc.otherDriverShort}` : ''} · ${inc.sportRestriction}${lesaoDoPiloto ? ` · ${lesaoDoPiloto.body}` : ''}`,
      injuryLine: lesaoDoPiloto,
      resolved: false,
    })
  }

  // RF-TERM-SNAPSHOT-01: Cômputo do frame da volta para histórico regulamentar
  const currentLapFrameDrivers = updatedDrivers
    .filter(
      (d) =>
        d.status === 'FINISHED' ||
        (d.dnfLap !== undefined && d.dnfLap >= nextLap && d.status !== 'DNS'),
    )
    .sort((a, b) => a.currentPosition - b.currentPosition)

  const currentLapClassificationEntry = {
    lap: nextLap,
    order: currentLapFrameDrivers.map((d) => ({
      driverId: d.driverId,
      position: d.currentPosition,
      gapToLeaderS: d.gapToLeaderS,
      totalAccumulatedTimeS: d.totalAccumulatedTimeS,
      lapsCompleted: d.status === 'FINISHED' ? nextLap : Math.min(d.dnfLap ?? nextLap, nextLap),
      status: d.status,
    })),
  }

  const prevLapHistory = state.lapClassificationHistory || []
  const updatedLapHistory = [...prevLapHistory, currentLapClassificationEntry]
  while (updatedLapHistory.length > 60) {
    updatedLapHistory.shift()
  }

  // BUG-WEATHER-DNF-LOCK (item 4): reconciliação estrutural ao fim de cada volta —
  // encerra decisões pendentes de pilotos que abandonaram nesta volta (ou órfãs),
  // cancela pit stop programado/em serviço de abandonos e devolve rádio informativo.
  // Idempotente; a variante "seca" evita recompor o objeto de estado duas vezes.
  // Cobre também as transições para DNF (itens 3 e 4b): a decisão ligada ao piloto
  // que abandonou nesta volta já sai encerrada do estado final da volta.
  const reconciliation = computeDecisionReconciliation({
    ...state,
    drivers: updatedDrivers,
    pendingDecisions: newPendingDecisions,
    isFinished,
  })
  if (reconciliation.changed) {
    newRadio.push(...reconciliation.radioMessages)
  }

  const updatedState: InteractiveRaceSessionState = {
    ...state,
    drivers: reconciliation.drivers,
    pendingDecisions: reconciliation.pendingDecisions,
    playerTyreInventory: updatedPlayerTyreInventory,
    fastestLap: updatedFastestLap,
    currentSimulatedLap: nextLap,
    commands: updatedCommands,
    radioMessages: newRadio,
    weatherState: trackWeather,
    // PISTA-VIVA-01: a superfície da pista da volta fica no estado da sessão para
    // a tela mostrar (borracha/sujeira/resíduo). Sem isto o modelo rodava e o
    // jogador nunca via a pista mudar.
    trackSurface: (state as unknown as { trackSurface?: TrackSurfaceState }).trackSurface,
    pitStopHistory: [...(state.pitStopHistory || []), ...newPitRecords],
    activeYellowFlags: currentYellowFlags,
    activeNeutralization: activeNeut,
    neutralizationsHistory,
    activeRedFlag,
    redFlagsHistory,
    incidentsHistory: allIncidents,
    isFinished,
    lapClassificationHistory: updatedLapHistory,
  }

  const lapFrame = generateCurrentReplayFrame(updatedState, nextLap, circuit, eventsThisLap)

  return {
    state: updatedState,
    lapFrame,
  }
}

/**
 * INJURY-PAUSE-01 (14/11/2026): lê a lesão vigente de um piloto a partir do
 * `injuryRoster` injetado no estado da sessão pelo chamador (o motor não fala
 * com o banco). Sem roster, devolve null e o box sai como antes.
 */

/**
 * INJURY-PAUSE-01: linha de lesão exibida no corpo do box de pausa.
 * Formato pedido pelo dono: "lesionado · retorna na etapa X".
 */

/**
 * INCIDENT-PAUSE-01: rótulo em português da consequência de um incidente,
 * usado no box de alerta (INCIDENT_ALERT).
 */
export function consequenceLabel(
  consequence: import('./raceIncidentModel').IncidentConsequence,
): string {
  switch (consequence) {
    case 'DNF':
      return 'ABANDONO (DNF)'
    case 'DNS':
      return 'NÃO LARGOU (DNS)'
    case 'BOX_FOR_REPAIR':
      return 'PARADA PARA REPARO'
    case 'PERFORMANCE_DROP':
      return 'PERDA DE RENDIMENTO'
    case 'TIME_LOSS':
      return 'PERDA DE TEMPO'
    default:
      return String(consequence)
  }
}

function newCompoundName(c: TyreCompoundExtended | TyreCompound): string {
  switch (c) {
    case 'SOFT':
      return 'Macio'
    case 'MEDIUM':
      return 'Médio'
    case 'HARD':
      return 'Duro'
    case 'INTERMEDIATE':
      return 'Intermediário'
    case 'WET':
      return 'Chuva'
    default:
      return String(c)
  }
}

/**
 * Gera um ReplayLapFrame a partir do estado atual da simulação interativa.
 */
export function generateCurrentReplayFrame(
  state: InteractiveRaceSessionState,
  lap: number,
  circuit: Circuit,
  events: string[] = [],
): ReplayLapFrame {
  const active = state.drivers
    .filter(
      (d) =>
        d.status === 'FINISHED' ||
        (d.dnfLap !== undefined && d.dnfLap >= lap && d.status !== 'DNS'),
    )
    .sort((a, b) => a.currentPosition - b.currentPosition)

  const order = active.map((d) => d.driverId)
  const cars: Record<string, ReplayCarFrame> = {}

  for (const d of active) {
    const isDns = d.status === 'DNS'
    const isDnfThisLap =
      (d.status === 'DNF_MECHANICAL' || d.status === 'DNF_COLLISION') && d.dnfLap === lap
    const isPit = d.isServingPitStop || (d.tyreAgeLaps === 0 && lap > 0)

    cars[d.driverId] = {
      driverId: d.driverId,
      position: d.currentPosition,
      gapToLeaderS: d.gapToLeaderS,
      lapTimeS: d.currentLapTimeS,
      compound: d.currentCompound,
      // TYRE-WEAR-NAN-02: porta de saída também blindada. Se algum caminho futuro
      // deixar `tyreWearPct` inválido, o frame entrega 0 em vez de NaN — a tela
      // nunca mais imprime "NaN% dsg".
      tyreWearPct: Number.isFinite(d.tyreWearPct)
        ? Math.round((d.tyreWearPct as number) * 10) / 10
        : 0,
      tyreLifePct: Number.isFinite(d.tyreWearPct)
        ? Math.max(0, Math.round((100 - (d.tyreWearPct as number)) * 10) / 10)
        : 100,
      pitThisLap: Boolean(isPit),
      status: isDns
        ? 'DNS'
        : isDnfThisLap
          ? 'DNF'
          : isPit
            ? 'PIT'
            : state.isFinished && lap === state.totalLaps
              ? 'FINISHED'
              : 'RUNNING',
    }
  }

  const refLap = circuit.tempoVoltaRefS || 80.0
  const leaderCar = cars[order[0]]
  const leaderTime = leaderCar?.lapTimeS || refLap
  const s1 = Math.round(leaderTime * 0.32 * 1000) / 1000
  const s2 = Math.round(leaderTime * 0.35 * 1000) / 1000
  const s3 = Math.round((leaderTime - s1 - s2) * 1000) / 1000

  const leaderSectors: ReplaySector[] = [
    { sector: 1, timeS: s1 },
    { sector: 2, timeS: s2 },
    { sector: 3, timeS: s3 },
  ]

  return {
    lap,
    order,
    cars,
    leaderSectors,
    fastestLapThisRace: { ...state.fastestLap },
    events,
  }
}

/**
 * Converte o estado interativo final no RaceSimulationResult canônico para apuração oficial FIA.
 */
/**
 * Converte o estado final da simulação interativa da Sprint no SprintRaceResultData oficial.
 */
export function buildSprintRaceResultData(
  state: InteractiveRaceSessionState,
  circuit: Circuit,
  round: number,
  /**
   * SPRINT-POLICY-01 (ENTREGA-01): política de pontuação da temporada.
   * Opcional: sem ela vale a FIA 2026, que é o comportamento histórico.
   */
  scoringPolicy?: ScoringPolicy,
): import('@/services/weekendModel').SprintRaceResultData {
  // Fallback LEGADO: sem política explícita mantém o comportamento do APEX 2.0.
  const sprintPolicy = scoringPolicy || LEGACY_FIA_2026_SCORING_POLICY
  const finishedList = state.drivers
    .filter((d) => d.status === 'FINISHED')
    .sort((a, b) => a.totalAccumulatedTimeS - b.totalAccumulatedTimeS)

  // Separar quem teve DNF de quem foi DNS
  const dnfList = state.drivers
    .filter((d) => d.status === 'DNF_MECHANICAL' || d.status === 'DNF_COLLISION')
    .sort((a, b) => (b.dnfLap || 0) - (a.dnfLap || 0))

  const dnsList = state.drivers
    .filter((d) => d.status === 'DNS')
    .sort((a, b) => a.startGridPos - b.startGridPos)

  const finalClassification = [...finishedList, ...dnfList, ...dnsList]
  const winnerTime = finishedList[0]?.totalAccumulatedTimeS || 0
  const winnerDriverId = finishedList[0]?.driverId || state.drivers[0]?.driverId || ''

  const pointsDistributed: Record<string, number> = {}

  const results: import('@/services/weekendModel').SprintDriverResult[] = finalClassification.map(
    (d, index) => {
      const pos = index + 1
      // SPRINT-POLICY-01 (ENTREGA-01): a tabela da Sprint passa a vir da política
      // da temporada, não de uma constante. Sem política explícita a função usa
      // a FIA 2026 — idêntica ao `FIA_SPRINT_POINTS_SCALE` que estava aqui.
      const awarded = computeDriverPoints(sprintPolicy, {
        sessionType: 'SPRINT',
        position: pos,
        classified: d.status === 'FINISHED',
      })
      const pts = awarded.points
      if (pts > 0) {
        pointsDistributed[d.driverId] = pts
      }
      const isTop8 = pts > 0
      const gap =
        d.status === 'FINISHED'
          ? Math.round((d.totalAccumulatedTimeS - winnerTime) * 1000) / 1000
          : 0

      return {
        position: pos,
        driverId: d.driverId,
        driverName: d.driverName,
        driverShort: d.driverShort,
        teamId: d.teamId,
        teamName: d.teamName,
        teamCode: d.teamCode,
        teamColor: d.teamColor,
        isPlayerTeam: d.isPlayerTeam,
        startGridPosition: d.startGridPos,
        gridDelta: d.startGridPos - pos,
        totalTimeS: Math.round(d.totalAccumulatedTimeS * 1000) / 1000,
        gapToWinnerS: gap,
        status: d.status,
        dnfReason: d.dnfReason,
        dnfLap: d.dnfLap,
        points: pts,
        fastestLapS: d.fastestLapS === 9999 ? 0 : d.fastestLapS,
        hasFastestLapBonus: false,
        pitStopsCount: d.pitStopsDone,
        tyresUsed: d.tyresUsed,
      }
    },
  )

  return {
    round,
    circuitId: circuit.id,
    trackName: circuit.nome,
    totalLaps: state.totalLaps,
    completedAt: new Date().toISOString(),
    winnerDriverId,
    pointsDistributed,
    results,
    fastestLap: {
      driverId: state.fastestLap.driverId,
      driverName: state.fastestLap.driverName,
      teamName: state.fastestLap.teamName,
      lap: state.fastestLap.lap,
      timeS: state.fastestLap.timeS === 9999 ? 0 : state.fastestLap.timeS,
    },
  }
}

/**
 * RACE-CONTROL-01C1: Suspende manualmente ou programmaticamente a sessão sob Bandeira Vermelha canônica.
 * Preserva 100% das posições, pneus, danos, combustível e volta no ponto de interrupção.
 * Idempotente: se já estiver suspensa com o mesmo ID/volta, preserva sem reinicializar.
 */
export function suspendRaceWithRedFlag(
  state: InteractiveRaceSessionState,
  details: {
    reasonCategory: import('./raceIncidentModel').RedFlagReasonCategory
    reason: string
    incidentId?: string
    incidentIds?: string[]
    trackCondition?: string
    lap?: number
    physicalObstructionCleared?: boolean
  },
): InteractiveRaceSessionState {
  const currentLap = details.lap ?? state.currentSimulatedLap
  // Idempotência estrita: se já suspensa na mesma volta com a mesma causa, retorna o estado inalterado
  if (
    state.activeRedFlag?.isSuspended &&
    state.activeRedFlag.lap === currentLap &&
    state.activeRedFlag.reasonCategory === details.reasonCategory
  ) {
    return state
  }

  const activeDrivers = state.drivers
    .filter((d) => d.status === 'FINISHED')
    .sort((a, b) => a.currentPosition - b.currentPosition)

  const rfId = `rf_manual_L${currentLap}_${Date.now()}`
  const rfSequence = (state.redFlagsHistory || []).length + 1
  const redFlagState: import('./raceIncidentModel').RedFlagState = {
    id: rfId,
    lap: currentLap,
    officialLap: currentLap,
    stage: 'RED_FLAG',
    sequence: rfSequence,
    redFlagEventId: `RED_FLAG_${state.careerId || 'CAREER'}_${state.eventId || 'EVENT'}_${rfSequence}`,
    suspendedAt: new Date().toISOString(),
    reasonCategory: details.reasonCategory,
    reason: details.reason,
    incidentId: details.incidentId,
    incidentIds: details.incidentIds || (details.incidentId ? [details.incidentId] : []),
    trackCondition: details.trackCondition || state.weatherState?.condition || 'SECO',
    carsPreservedCount: activeDrivers.length,
    leaderDriverId: activeDrivers[0]?.driverId || '',
    activeClassificationSnapshot: activeDrivers.map((d) => ({
      driverId: d.driverId,
      position: d.currentPosition,
      lap: currentLap,
      gapToLeaderS: d.gapToLeaderS,
      status: d.status,
      tyreWearPct: Math.round(d.tyreWearPct * 10) / 10,
    })),
    isSuspended: true,
    resumptionPending: true,
    resolvedProvisionally: false,
    physicalObstructionCleared: details.physicalObstructionCleared,
  }

  // Se havia neutralização menor (SC ou VSC), encerra-a imediatamente (precedência máxima)
  const neutralizationsHistory = [...(state.neutralizationsHistory || [])]
  if (state.activeNeutralization && state.activeNeutralization.type !== 'RED_FLAG') {
    neutralizationsHistory.push({
      ...state.activeNeutralization,
      phase: 'RESUMED',
    })
  }

  const activeNeutralization: import('./raceIncidentModel').NeutralizationState = {
    id: `neut_${rfId}`,
    type: 'RED_FLAG',
    phase: 'SUSPENDED',
    startLap: currentLap,
    endLap: currentLap,
    incidentId: details.incidentId || '',
    incidentSector: 1,
    driverShort: activeDrivers[0]?.driverShort || 'P1',
    teamCode: activeDrivers[0]?.teamCode || 'FIA',
    reason: details.reason,
    lapsActive: 1,
    scBunchingProgress: 0,
    pitEntryPenaltyMultiplier: 0,
    overtakingProhibited: true,
    redFlagDetails: redFlagState,
  }

  const newRadio = [...state.radioMessages]
  newRadio.push({
    id: `rad_rf_suspend_${rfId}`,
    lap: currentLap,
    channel: 'race_control',
    speaker: 'SYSTEM',
    text: `BANDEIRA VERMELHA — Corrida suspensa na Volta ${currentLap}. ${details.reason}`,
    severity: 'error',
    timestamp: new Date().toISOString(),
  })

  return {
    ...state,
    activeRedFlag: redFlagState,
    redFlagsHistory: [...(state.redFlagsHistory || []), redFlagState],
    activeNeutralization,
    neutralizationsHistory,
    radioMessages: newRadio,
  }
}

/**
 * RACE-CONTROL-01C2C1: Registra ou atualiza a decisão de troca/manutenção de pneus
 * para um carro da equipe do jogador durante o período de bandeira vermelha.
 * - Suporta manutenção dos pneus atuais (default) ou escolha de jogo físico disponível no inventário.
 * - Idempotente: se a relargada já tiver sido executada, rejeita a modificação.
 * - Não cria pneus novos nem restaura o desgaste dos pneus retirados.
 */
export function setPlayerRedFlagTyreDecision(
  state: InteractiveRaceSessionState,
  driverId: string,
  decision: {
    action: 'MAINTAIN' | 'CHANGE'
    targetCompound?: TyreCompoundExtended
    targetTyreSetId?: string
  },
): {
  state: InteractiveRaceSessionState
  error?: string
} {
  const rf = state.activeRedFlag
  if (!rf || !rf.isSuspended) {
    return {
      state,
      error: 'Nenhuma bandeira vermelha ativa ou suspensa para alterar pneus.',
    }
  }

  if (rf.restartExecuted) {
    return {
      state,
      error: 'Modificação de pneus rejeitada: a relargada já foi iniciada/executada.',
    }
  }

  const driver = state.drivers.find((d) => d.driverId === driverId)
  if (!driver) {
    return { state, error: `Piloto ${driverId} não encontrado na sessão.` }
  }

  if (driver.status !== 'FINISHED') {
    return { state, error: `Piloto ${driver.driverShort} está fora de prova (DNF/DNS).` }
  }

  const inventory = state.playerTyreInventory[driverId] || []
  let chosenSet: PhysicalTyreSet | undefined = undefined

  if (decision.action === 'CHANGE') {
    if (decision.targetTyreSetId) {
      chosenSet = inventory.find((s) => s.id === decision.targetTyreSetId)
    }
    if (!chosenSet && decision.targetCompound) {
      const otherDriver = state.drivers.find((o) => o.isPlayerTeam && o.driverId !== driverId)
      chosenSet = selectBestAvailableTyreSet(driver.carIndex, decision.targetCompound, inventory, {
        activeDriverId: driverId,
        activeCarIndex: driver.carIndex,
        otherDriverCurrentSetId: otherDriver?.currentTyreSetId,
        currentMountedSetId: driver.currentTyreSetId,
      })
    }

    if (!chosenSet) {
      return {
        state,
        error: `Nenhum conjunto disponível encontrado para a escolha solicitada.`,
      }
    }

    if (!chosenSet.isAvailable && chosenSet.id !== driver.currentTyreSetId) {
      return {
        state,
        error: `O conjunto ${chosenSet.id} não está disponível ou já está em uso por outro carro.`,
      }
    }
  }

  const targetCompound: TyreCompoundExtended =
    decision.action === 'CHANGE' && chosenSet ? chosenSet.compound : driver.currentCompound

  const targetTyreSetId =
    decision.action === 'CHANGE' && chosenSet ? chosenSet.id : driver.currentTyreSetId

  const updatedPendingDecisions = {
    ...(rf.pendingTyreDecisions || {}),
    [driverId]: {
      driverId,
      action: decision.action,
      targetCompound,
      targetTyreSetId,
      confirmedAt: new Date().toISOString(),
    },
  }

  const updatedRf: import('./raceIncidentModel').RedFlagState = {
    ...rf,
    pendingTyreDecisions: updatedPendingDecisions,
  }

  const updatedHistory = (state.redFlagsHistory || []).map((h) => (h.id === rf.id ? updatedRf : h))

  return {
    state: {
      ...state,
      activeRedFlag: updatedRf,
      redFlagsHistory: updatedHistory,
    },
  }
}

/**
 * RACE-CONTROL-01C2C1: Aplica as decisões de pneus (Jogador e IA) sob Bandeira Vermelha.
 * Gera recibos idempotentes RedFlagTyreChangeReceipt para cada carro participante elegível.
 * Não duplica descontos caso já tenha sido executado.
 * NÃO contabiliza pit-stop de corrida (d.pitStopsDone inalterado).
 */
/**
 * RACE-CONTROL-01C2C2A: Registra a decisão do jogador quanto a intervenção ou reparo em seu carro
 * durante o período de bandeira vermelha.
 * Valida permissões regulamentares (Ruleset snapshot), restrições de parque fechado,
 * disponibilidade de peças e elegibilidade do carro.
 */
export function setPlayerRedFlagRepairDecision(
  state: InteractiveRaceSessionState,
  driverId: string,
  decision: {
    interventionType: import('./raceIncidentModel').RedFlagInterventionType
    componentAffected: import('./raceIncidentModel').IncidentComponent
    targetPartId?: string
  },
): {
  state: InteractiveRaceSessionState
  receipt?: import('./raceIncidentModel').RedFlagRepairReceipt
  error?: string
} {
  const rf = state.activeRedFlag
  if (!rf || !rf.isSuspended) {
    return {
      state,
      error: 'Nenhuma bandeira vermelha ativa ou suspensa para autorizar reparos.',
    }
  }

  if (rf.restartExecuted) {
    return {
      state,
      error: 'Intervenção rejeitada: o procedimento de relargada já foi iniciado/executado.',
    }
  }

  const driver = state.drivers.find((d) => d.driverId === driverId)
  if (!driver) {
    return { state, error: `Piloto ${driverId} não encontrado na sessão.` }
  }

  if (driver.status !== 'FINISHED') {
    return {
      state,
      error: `Piloto ${driver.driverShort} está fora de prova (DNF/DNS) e não pode ser reparado.`,
    }
  }

  // 1. Consulta ao Regulamento Versionado (Ruleset ou Snapshot da sessão)
  const ruleset = state.rulesetFrozen || getDefaultRuleset()
  const allowedList = ruleset.redFlagAllowedInterventions || [
    'FRONT_WING_REPLACEMENT',
    'TYRE_CHANGE',
    'COOLING_CLEANING',
    'MINOR_DEBRIS_CLEARING',
  ]
  const parcFermeList = ruleset.redFlagParcFermeRestrictions || [
    'ENGINE_RESTORATION',
    'SUSPENSION_REBUILD',
    'REFUELING',
    'PARTS_GEOMETRY_CHANGE',
  ]

  // RACE-CONTROL-01C2C2B1: Suporte a cancelamento/manutenção ("MANTER COMO ESTÁ")
  if ((decision as any).action === 'MAINTAIN' || (decision.interventionType as string) === 'NONE') {
    const updatedPendingRepairs = { ...(rf.pendingRepairDecisions || {}) }
    delete updatedPendingRepairs[driverId]

    const updatedRf: import('./raceIncidentModel').RedFlagState = {
      ...rf,
      pendingRepairDecisions: updatedPendingRepairs,
    }

    const updatedHistory = (state.redFlagsHistory || []).map((h) =>
      h.id === rf.id ? updatedRf : h,
    )

    return {
      state: {
        ...state,
        activeRedFlag: updatedRf,
        redFlagsHistory: updatedHistory,
      },
    }
  }

  const intervention = decision.interventionType

  // Verificação de Parque Fechado (FIA Art. 57.4 e Art. 40.2)
  if (parcFermeList.includes(intervention)) {
    return {
      state,
      error: `Intervenção PROIBIDA por Parque Fechado (${intervention}): violação regulamentar.`,
    }
  }

  // Verificação de Intervenções Autorizadas
  if (!allowedList.includes(intervention)) {
    return {
      state,
      error: `Intervenção ${intervention} não autorizada pelo regulamento sob bandeira vermelha.`,
    }
  }

  // Verificar estoque físico se for substituição de asa dianteira
  if (intervention === 'FRONT_WING_REPLACEMENT') {
    const teamKey = driver.teamId || 'TEAM_PLAYER'
    let teamInventory = state.spareWingsInventory?.[teamKey]
    if (teamInventory === undefined) {
      teamInventory = [
        {
          id: `wing_${teamKey}_sp1`,
          teamId: teamKey,
          driverId: driver.driverId,
          serial: `FW-${teamKey}-01`,
          conditionPct: 100,
          isInstalled: false,
          isAvailable: true,
        },
        {
          id: `wing_${teamKey}_sp2`,
          teamId: teamKey,
          driverId: driver.driverId,
          serial: `FW-${teamKey}-02`,
          conditionPct: 100,
          isInstalled: false,
          isAvailable: true,
        },
      ]
      state = {
        ...state,
        spareWingsInventory: {
          ...(state.spareWingsInventory || {}),
          [teamKey]: teamInventory,
        },
      }
    }
    const availableSpare = teamInventory.find(
      (p) => p.isAvailable && (!p.driverId || p.driverId === driverId) && p.conditionPct >= 90,
    )

    if (!availableSpare && decision.targetPartId) {
      const specificPart = teamInventory.find(
        (p) => p.id === decision.targetPartId && p.isAvailable,
      )
      if (!specificPart) {
        return {
          state,
          error:
            'Peça sobressalente solicitada não encontrada ou indisponível no inventário físico.',
        }
      }
    } else if (
      !availableSpare &&
      teamInventory.length > 0 &&
      !teamInventory.some((p) => p.isAvailable)
    ) {
      return {
        state,
        error: 'Estoque de asas dianteiras sobressalentes esgotado para esta equipe.',
      }
    }
  }

  const updatedPendingRepairs = {
    ...(rf.pendingRepairDecisions || {}),
    [driverId]: {
      driverId,
      requestedIntervention: decision.interventionType,
      componentAffected: decision.componentAffected,
      targetPartId: decision.targetPartId,
      confirmedAt: new Date().toISOString(),
    },
  }

  const updatedRf: import('./raceIncidentModel').RedFlagState = {
    ...rf,
    pendingRepairDecisions: updatedPendingRepairs,
  }

  const updatedHistory = (state.redFlagsHistory || []).map((h) => (h.id === rf.id ? updatedRf : h))

  return {
    state: {
      ...state,
      activeRedFlag: updatedRf,
      redFlagsHistory: updatedHistory,
    },
  }
}

/**
 * RACE-CONTROL-01C2C2B2A: Confirmação persistente individual da preparação do carro
 * para relargada sob bandeira vermelha.
 * - Idempotente por interrupção e carro.
 * - Registra em activeRedFlag.preparedCars.
 * - Rejeita se relargada já foi iniciada/executada.
 * - Exige carro elegível (status FINISHED; não DNF/DNS).
 */
export function setPlayerRedFlagCarPreparation(
  state: InteractiveRaceSessionState,
  driverId: string,
  preparationData?: {
    tyreChoiceSummary?: string
    repairChoiceSummary?: string
  },
): {
  state: InteractiveRaceSessionState
  error?: string
} {
  const rf = state.activeRedFlag
  if (!rf || !rf.isSuspended) {
    return {
      state,
      error: 'Nenhuma bandeira vermelha ativa ou suspensa para confirmar preparação.',
    }
  }

  if (rf.restartExecuted) {
    return {
      state,
      error: 'Confirmação rejeitada: o procedimento de relargada já foi iniciado/executado.',
    }
  }

  const driver = state.drivers.find((d) => d.driverId === driverId)
  if (!driver) {
    return { state, error: `Piloto ${driverId} não encontrado na sessão.` }
  }

  if (driver.status !== 'FINISHED') {
    return {
      state,
      error: `Piloto ${driver.driverShort} está fora de prova (DNF/DNS) e não necessita de preparação.`,
    }
  }

  // Idempotência estrita: se já confirmado nesta interrupção
  if (rf.preparedCars?.[driverId]?.confirmed) {
    return { state }
  }

  // Resumo canônico de pneus
  const tyreDecision = rf.pendingTyreDecisions?.[driverId]
  const tyreSummary =
    preparationData?.tyreChoiceSummary ||
    (tyreDecision?.action === 'CHANGE'
      ? `Troca para ${tyreDecision.targetCompound}`
      : `Manter atuais (${driver.currentCompound})`)

  // Resumo canônico de reparos
  const repairDecision = rf.pendingRepairDecisions?.[driverId]
  const existingRepairReceipt = (state.redFlagRepairReceipts || []).find(
    (r) => r.redFlagId === rf.id && r.driverId === driverId,
  )
  const repairSummary =
    preparationData?.repairChoiceSummary ||
    (existingRepairReceipt
      ? `Reparo aplicado (#${existingRepairReceipt.installedComponent?.physicalSerial || 'Concluído'})`
      : repairDecision?.requestedIntervention === 'FRONT_WING_REPLACEMENT'
        ? 'Substituição de asa dianteira agendada'
        : 'Manter como está')

  const updatedPreparedCars = {
    ...(rf.preparedCars || {}),
    [driverId]: {
      driverId,
      confirmed: true,
      confirmedAt: new Date().toISOString(),
      tyreChoiceSummary: tyreSummary,
      repairChoiceSummary: repairSummary,
    },
  }

  const updatedRf: import('./raceIncidentModel').RedFlagState = {
    ...rf,
    preparedCars: updatedPreparedCars,
  }

  const updatedHistory = (state.redFlagsHistory || []).map((h) => (h.id === rf.id ? updatedRf : h))

  return {
    state: {
      ...state,
      activeRedFlag: updatedRf,
      redFlagsHistory: updatedHistory,
    },
  }
}

/**
 * RACE-CONTROL-01C2C2A: Aplica os reparos e substituições autorizadas (Jogador e IA)
 * sob Bandeira Vermelha.
 * - Registra recibos idempotentes RedFlagRepairReceipt com chave única.
 * - Preserva histórico e condição da peça retirada (volta ao inventário com desgaste/avaria original).
 * - A peça instalada assume a sua condição física própria.
 * - Altera efetivamente a condição de dano (frontWingPct, ongoingDamagePaceLoss) do carro.
 * - IA segue as mesmas restrições e regras do jogador.
 * - Não restaura DNF/DNS, nem motores, nem combustível.
 */
export function applyRedFlagRepairDecisions(state: InteractiveRaceSessionState): {
  state: InteractiveRaceSessionState
  receipts: import('./raceIncidentModel').RedFlagRepairReceipt[]
} {
  const rf = state.activeRedFlag
  if (!rf) {
    return { state, receipts: [] }
  }

  // Idempotência estrita: se recibos já foram emitidos para esta bandeira vermelha
  const existingReceipts = (state.redFlagRepairReceipts || []).filter((r) => r.redFlagId === rf.id)
  if (existingReceipts.length > 0 && rf.repairReceipts && rf.repairReceipts.length > 0) {
    return { state, receipts: existingReceipts }
  }

  const ruleset = state.rulesetFrozen || getDefaultRuleset()
  const allowedList = ruleset.redFlagAllowedInterventions || [
    'FRONT_WING_REPLACEMENT',
    'TYRE_CHANGE',
    'COOLING_CLEANING',
    'MINOR_DEBRIS_CLEARING',
  ]
  const wingCost = ruleset.redFlagFrontWingRepairCostUsd ?? 150_000

  const eligibleSnapshot = (rf.activeClassificationSnapshot || []).filter(
    (s) => s.status === 'FINISHED',
  )
  const eligibleDriverIds = new Set(eligibleSnapshot.map((s) => s.driverId))

  // Clonar o inventário físico de asas sobressalentes
  const updatedSpareWings: Record<string, import('./raceIncidentModel').RedFlagPhysicalWingPart[]> =
    {}
  if (state.spareWingsInventory) {
    Object.keys(state.spareWingsInventory).forEach((teamKey) => {
      updatedSpareWings[teamKey] = state.spareWingsInventory![teamKey].map((p) => ({ ...p }))
    })
  }

  const newReceipts: import('./raceIncidentModel').RedFlagRepairReceipt[] = []
  const newRadio = [...state.radioMessages]

  const updatedDrivers = state.drivers.map((d) => {
    if (!eligibleDriverIds.has(d.driverId)) {
      // Pilotos com DNF / DNS permanecem inalterados
      return { ...d }
    }

    const teamKey = d.teamId || 'TEAM_DEFAULT'
    if (!updatedSpareWings[teamKey]) {
      // Se a equipe não tem inventário registrado, alocar lote inicial canônico de 2 asas reservas por carro
      updatedSpareWings[teamKey] = [
        {
          id: `wing_${teamKey}_sp1`,
          teamId: teamKey,
          driverId: d.driverId,
          serial: `FW-${teamKey}-01`,
          conditionPct: 100,
          isInstalled: false,
          isAvailable: true,
        },
        {
          id: `wing_${teamKey}_sp2`,
          teamId: teamKey,
          driverId: d.driverId,
          serial: `FW-${teamKey}-02`,
          conditionPct: 100,
          isInstalled: false,
          isAvailable: true,
        },
      ]
    }

    const teamSpares = updatedSpareWings[teamKey]
    const currentWingDamage = d.damage?.frontWingPct || 0
    const currentPowerLoss = d.damage?.powerLossPct || 0

    let requestedIntervention: import('./raceIncidentModel').RedFlagInterventionType | null = null
    let targetPartId: string | undefined = undefined

    if (d.isPlayerTeam) {
      const playerDecision = rf.pendingRepairDecisions?.[d.driverId]
      if (playerDecision) {
        requestedIntervention = playerDecision.requestedIntervention
        targetPartId = playerDecision.targetPartId
      }
    } else {
      // IA: Avalia seus próprios danos e peças disponíveis seguindo as MESMAS regras e restrições
      if (currentWingDamage >= 15 && allowedList.includes('FRONT_WING_REPLACEMENT')) {
        const availableSpare = teamSpares.find((p) => p.isAvailable && p.conditionPct >= 90)
        if (availableSpare) {
          requestedIntervention = 'FRONT_WING_REPLACEMENT'
          targetPartId = availableSpare.id
        }
      } else if (currentPowerLoss >= 10 && allowedList.includes('COOLING_CLEANING')) {
        requestedIntervention = 'COOLING_CLEANING'
      }
    }

    if (!requestedIntervention) {
      return { ...d }
    }

    const receiptId = `rcpt_rf_repair_${rf.id}_${d.driverId}_${requestedIntervention}`

    if (requestedIntervention === 'FRONT_WING_REPLACEMENT') {
      const chosenSpare = targetPartId
        ? teamSpares.find((p) => p.id === targetPartId && p.isAvailable)
        : teamSpares.find((p) => p.isAvailable && p.conditionPct >= 90)

      if (!chosenSpare) {
        // Bloqueio por falta de estoque físico
        const receipt: import('./raceIncidentModel').RedFlagRepairReceipt = {
          id: receiptId,
          careerId: state.careerId,
          eventId: state.eventId,
          redFlagId: rf.id,
          driverId: d.driverId,
          driverShort: d.driverShort,
          teamId: d.teamId,
          carIndex: d.carIndex,
          isPlayerTeam: d.isPlayerTeam,
          lap: rf.lap,
          timestamp: new Date().toISOString(),
          interventionType: 'REJECTED_OUT_OF_STOCK',
          componentAffected: 'FRONT_WING',
          status: 'REJECTED',
          regulatoryRuleRef: 'FIA Art. 57.4 / Inventário Físico',
          costUsd: 0,
          previousComponent: {
            name: 'Asa Dianteira Avariada',
            conditionPct: Math.max(0, 100 - currentWingDamage),
            wearPct: currentWingDamage,
            isDamaged: currentWingDamage > 0,
          },
          damageBeforePct: currentWingDamage,
          damageAfterPct: currentWingDamage,
          rejectionReason:
            'Sem asas dianteiras sobressalentes disponíveis no inventário da equipe.',
          description: `Tentativa de troca de asa dianteira de ${d.driverShort} bloqueada por indisponibilidade de peças.`,
        }
        newReceipts.push(receipt)
        return { ...d }
      }

      // Execução da substituição física
      const oldCondition = Math.max(0, 100 - currentWingDamage)
      const oldWingSerial = `FW-OLD-${d.driverId}-${rf.lap}`

      // A peça retirada volta ao inventário físico preservando seu desgaste/dano original
      teamSpares.push({
        id: `wing_ret_${d.driverId}_${rf.id}`,
        teamId: teamKey,
        driverId: d.driverId,
        serial: oldWingSerial,
        conditionPct: oldCondition,
        isInstalled: false,
        isAvailable: true, // Disponível para eventual recondicionamento na fábrica, mas com condição danificada
      })

      // A peça nova é instalada
      chosenSpare.isAvailable = false
      chosenSpare.isInstalled = true

      const installedCondition = chosenSpare.conditionPct
      const installedWingDamage = Math.max(0, 100 - installedCondition)

      // Atualiza estado de dano do carro
      const newFrontWingPct = installedWingDamage

      const updatedDamage = d.damage
        ? {
            ...d.damage,
            frontWingPct: newFrontWingPct,
            needsWingReplacement: newFrontWingPct > 20,
          }
        : undefined

      const receipt: import('./raceIncidentModel').RedFlagRepairReceipt = {
        id: receiptId,
        careerId: state.careerId,
        eventId: state.eventId,
        redFlagId: rf.id,
        driverId: d.driverId,
        driverShort: d.driverShort,
        teamId: d.teamId,
        carIndex: d.carIndex,
        isPlayerTeam: d.isPlayerTeam,
        lap: rf.lap,
        timestamp: new Date().toISOString(),
        interventionType: 'FRONT_WING_REPLACEMENT',
        componentAffected: 'FRONT_WING',
        status: 'EXECUTED',
        regulatoryRuleRef: 'FIA Art. 57.4 (Reparos em Bandeira Vermelha)',
        costUsd: wingCost,
        previousComponent: {
          id: `wing_ret_${d.driverId}_${rf.id}`,
          name: 'Asa Dianteira Principal',
          conditionPct: oldCondition,
          wearPct: currentWingDamage,
          physicalSerial: oldWingSerial,
          isDamaged: true,
        },
        installedComponent: {
          id: chosenSpare.id,
          name: 'Asa Dianteira Sobressalente',
          conditionPct: installedCondition,
          wearPct: installedWingDamage,
          physicalSerial: chosenSpare.serial,
        },
        damageBeforePct: currentWingDamage,
        damageAfterPct: newFrontWingPct,
        description: `Substituição autorizada da asa dianteira avariada (${currentWingDamage}% dano) pela peça reserva ${chosenSpare.serial}.`,
      }

      newReceipts.push(receipt)

      newRadio.push({
        id: `rad_rf_repair_${receiptId}`,
        lap: rf.lap,
        channel: d.isPlayerTeam ? (d.carIndex === 1 ? 'driver1' : 'driver2') : 'race_control',
        driverId: d.driverId,
        speaker: 'ENGINEER',
        text: `Asa dianteira de ${d.driverShort} substituída com sucesso sob bandeira vermelha (${chosenSpare.serial}).`,
        severity: 'info',
        timestamp: new Date().toISOString(),
      })

      return {
        ...d,
        damage: updatedDamage,
      }
    }

    if (requestedIntervention === 'COOLING_CLEANING') {
      const prevPowerLoss = currentPowerLoss
      const newPowerLoss = Math.max(0, prevPowerLoss - 8)
      const updatedDamage = d.damage ? { ...d.damage, powerLossPct: newPowerLoss } : undefined

      const receipt: import('./raceIncidentModel').RedFlagRepairReceipt = {
        id: receiptId,
        careerId: state.careerId,
        eventId: state.eventId,
        redFlagId: rf.id,
        driverId: d.driverId,
        driverShort: d.driverShort,
        teamId: d.teamId,
        carIndex: d.carIndex,
        isPlayerTeam: d.isPlayerTeam,
        lap: rf.lap,
        timestamp: new Date().toISOString(),
        interventionType: 'COOLING_CLEANING',
        componentAffected: 'CHASSIS',
        status: 'EXECUTED',
        regulatoryRuleRef: 'FIA Art. 57.4 (Limpeza de Radiadores e Entradas de Ar)',
        costUsd: 0,
        previousComponent: {
          name: 'Dutos de Arrefecimento e Radiadores',
          conditionPct: 100 - prevPowerLoss,
          wearPct: prevPowerLoss,
          isDamaged: prevPowerLoss > 0,
        },
        damageBeforePct: prevPowerLoss,
        damageAfterPct: newPowerLoss,
        description: `Limpeza autorizada de detritos nos dutos de arrefecimento durante a suspensão.`,
      }

      newReceipts.push(receipt)

      return {
        ...d,
        damage: updatedDamage,
      }
    }

    return { ...d }
  })

  const updatedRf: import('./raceIncidentModel').RedFlagState = {
    ...rf,
    repairReceipts: newReceipts,
  }

  const updatedHistory = (state.redFlagsHistory || []).map((h) => (h.id === rf.id ? updatedRf : h))

  return {
    state: {
      ...state,
      drivers: updatedDrivers,
      spareWingsInventory: updatedSpareWings,
      activeRedFlag: updatedRf,
      redFlagsHistory: updatedHistory,
      redFlagRepairReceipts: [
        ...(state.redFlagRepairReceipts || []).filter((r) => r.redFlagId !== rf.id),
        ...newReceipts,
      ],
      radioMessages: newRadio,
    },
    receipts: newReceipts,
  }
}

/**
 * Constrói o grid canônico de relargada a partir da classificação oficial congelada da bandeira vermelha.
 * Respeita:
 * - Apenas carros com status FINISHED (carros DNF/DNS excluídos);
 * - Ordem canônica P1..Pn do snapshot regulamentar congelado;
 * - Preservação do deficit de voltas de retardatários;
 * - Pneu físico montado e reparos aplicados;
 * - Carros sob penalidade de largada do pit lane.
 */
export function buildCanonicalRestartGrid(
  state: InteractiveRaceSessionState,
): import('./raceIncidentModel').RedFlagGridSlot[] {
  const rf = state.activeRedFlag
  const snapshot = rf?.activeClassificationSnapshot || []
  const eligibleSnapshot = snapshot.filter((s) => s.status === 'FINISHED')

  // Se houver snapshot congelado, ordenar estritamente pela posição oficial dele
  const sortedEligible = [...eligibleSnapshot].sort((a, b) => a.position - b.position)

  // Mapear cada piloto elegível
  return sortedEligible.map((s, idx) => {
    const drv = state.drivers.find((d) => d.driverId === s.driverId)
    const leaderLaps = sortedEligible[0]?.lap ?? rf?.lap ?? 0
    const drvLaps = s.lap ?? rf?.lap ?? 0
    const lapDeficit = Math.max(0, leaderLaps - drvLaps)

    return {
      position: idx + 1,
      driverId: s.driverId,
      driverShort: drv?.driverShort || 'PIL',
      driverName: drv?.driverName || s.driverId,
      teamCode: drv?.teamCode || 'FIA',
      teamColor: drv?.teamColor || '#6366f1',
      compound: drv?.currentCompound || 'MEDIUM',
      tyreWearPct: drv?.tyreWearPct ?? s.tyreWearPct ?? 0,
      tyreSetId: drv?.currentTyreSetId,
      startsFromPitLane: false,
      lapDeficit,
      status: drv?.status || s.status,
      isPlayerTeam: drv?.isPlayerTeam ?? false,
    }
  })
}

/**
 * Transiciona a máquina de estado da Bandeira Vermelha:
 * RED_FLAG -> RED_FLAG_INTERVENTION -> RESTART_GRID -> RESTARTING -> RUNNING
 */
export function transitionRedFlagFlowStage(
  state: InteractiveRaceSessionState,
  newStage: import('./raceIncidentModel').RedFlagFlowStage,
): InteractiveRaceSessionState {
  if (!state.activeRedFlag) {
    return state
  }

  const updatedRf: import('./raceIncidentModel').RedFlagState = {
    ...state.activeRedFlag,
    stage: newStage,
  }

  if (newStage === 'RESTART_GRID') {
    // Montar grid canônico oficial
    updatedRf.canonicalRestartGrid = buildCanonicalRestartGrid(state)
  }

  const updatedHistory = (state.redFlagsHistory || []).map((h) =>
    h.id === updatedRf.id ? updatedRf : h,
  )

  return {
    ...state,
    activeRedFlag: updatedRf,
    redFlagsHistory: updatedHistory,
  }
}

export function applyRedFlagTyreDecisions(state: InteractiveRaceSessionState): {
  state: InteractiveRaceSessionState
  receipts: import('./raceIncidentModel').RedFlagTyreChangeReceipt[]
} {
  const rf = state.activeRedFlag
  if (!rf) {
    return { state, receipts: [] }
  }

  // Idempotência estrita: se recibos já foram emitidos para esta bandeira vermelha
  const existingReceipts = (state.redFlagTyreReceipts || []).filter((r) => r.redFlagId === rf.id)
  if (existingReceipts.length > 0 && rf.tyreChangeReceipts && rf.tyreChangeReceipts.length > 0) {
    return { state, receipts: existingReceipts }
  }

  const rng = createRNG(`REDFLAG_TYRES_${state.seed}_${rf.id}_LAP_${rf.lap}`)
  const eligibleSnapshot = (rf.activeClassificationSnapshot || []).filter(
    (s) => s.status === 'FINISHED',
  )
  const eligibleDriverIds = new Set(eligibleSnapshot.map((s) => s.driverId))

  const updatedInventory: Record<string, PhysicalTyreSet[]> = {
    ...state.playerTyreInventory,
  }
  Object.keys(updatedInventory).forEach((dId) => {
    updatedInventory[dId] = updatedInventory[dId].map((s) => ({ ...s }))
  })

  const newReceipts: import('./raceIncidentModel').RedFlagTyreChangeReceipt[] = []
  const newRadio = [...state.radioMessages]

  const updatedDrivers = state.drivers.map((d) => {
    if (!eligibleDriverIds.has(d.driverId)) {
      return { ...d }
    }

    const prevCompound = d.currentCompound
    const prevTyreSetId = d.currentTyreSetId
    const prevWearPct = Math.round(d.tyreWearPct * 10) / 10

    let action: 'MAINTAIN' | 'CHANGE' = 'MAINTAIN'
    let newCompound = prevCompound
    let newTyreSetId = prevTyreSetId
    let newWearPct = prevWearPct
    let reason = 'Manutenção dos pneus atuais conforme regulamento.'

    if (d.isPlayerTeam) {
      // Jogador: respeita estritamente a decisão confirmada do manager
      const playerDecision = rf.pendingTyreDecisions?.[d.driverId]
      if (playerDecision && playerDecision.action === 'CHANGE') {
        const inv = updatedInventory[d.driverId] || []
        let chosenSet: PhysicalTyreSet | undefined = undefined
        if (playerDecision.targetTyreSetId) {
          chosenSet = inv.find((s) => s.id === playerDecision.targetTyreSetId)
        }
        if (!chosenSet && playerDecision.targetCompound) {
          const otherDriver = state.drivers.find((o) => o.isPlayerTeam && o.driverId !== d.driverId)
          chosenSet = selectBestAvailableTyreSet(d.carIndex, playerDecision.targetCompound, inv, {
            activeDriverId: d.driverId,
            activeCarIndex: d.carIndex,
            otherDriverCurrentSetId: otherDriver?.currentTyreSetId,
            currentMountedSetId: d.currentTyreSetId,
          })
        }

        if (chosenSet && chosenSet.id !== prevTyreSetId) {
          action = 'CHANGE'
          // Liberar o pneu anterior para o inventário com seu desgaste original mantido
          if (prevTyreSetId) {
            const oldSet = inv.find((s) => s.id === prevTyreSetId)
            if (oldSet) {
              oldSet.isAvailable = true
              oldSet.wearPct = prevWearPct
              oldSet.lifePct = Math.max(0, 100 - prevWearPct)
              oldSet.condition =
                prevWearPct <= 10
                  ? 'NOVO'
                  : prevWearPct <= 35
                    ? 'POUCO_USO'
                    : prevWearPct <= 70
                      ? 'USADO'
                      : 'MUITO_USO'
            }
          }

          // Alocar novo pneu
          chosenSet.isAvailable = false
          newCompound = chosenSet.compound
          newTyreSetId = chosenSet.id
          newWearPct = chosenSet.wearPct
          reason = `Troca tática autorizada pelo manager durante interrupção por bandeira vermelha.`
        }
      }
    } else {
      // IA: Decisão estratégica realista e sem trapaça
      // Fatores: clima atual/previsão, desgaste do pneu atual, voltas restantes, perfil determinístico
      const currentTrackWater = state.weatherState?.trackWaterDepthMm || 0
      const currentRainInt = state.weatherState?.rainIntensityPct || 0
      const remainingLaps = Math.max(0, state.totalLaps - rf.lap)
      const currentWear = d.tyreWearPct

      // Hash de personalidade determinístico
      let h = 5381
      const seedStr = `${d.driverId}_${d.teamId}_RF_${rf.id}`
      for (let i = 0; i < seedStr.length; i++) h = (h * 33 + seedStr.charCodeAt(i)) >>> 0
      const personalityProfile = (h % 1000) / 1000

      let targetComp: TyreCompoundExtended | null = null

      // 1. Condição de chuva vs seco
      if (currentTrackWater >= 2.6 || currentRainInt >= 70) {
        if (prevCompound !== 'WET') targetComp = 'WET'
      } else if (currentTrackWater >= 0.8 || currentRainInt >= 30) {
        if (prevCompound !== 'INTERMEDIATE') targetComp = 'INTERMEDIATE'
      } else {
        // Pista seca: se o pneu atual for de chuva, troca imediata para seco
        if (prevCompound === 'WET' || prevCompound === 'INTERMEDIATE') {
          targetComp = personalityProfile < 0.5 ? 'MEDIUM' : 'HARD'
        } else if (currentWear >= 45 || remainingLaps <= 15) {
          // Desgaste moderado/alto ou sprint final: vale muito a pena trocar de graça sob bandeira vermelha
          if (remainingLaps <= 12 && personalityProfile > 0.3) {
            targetComp = 'SOFT'
          } else if (remainingLaps <= 25) {
            targetComp = 'MEDIUM'
          } else {
            targetComp = 'HARD'
          }
        }
      }

      if (targetComp && targetComp !== prevCompound) {
        action = 'CHANGE'
        newCompound = targetComp
        newTyreSetId = `tyre_${d.driverId}_${targetComp}_RF_${rf.id}`
        newWearPct = 0 // IA utiliza um jogo novo disponível do seu lote do fim de semana
        reason = `Decisão estratégica de IA sob bandeira vermelha (Pista: ${currentTrackWater.toFixed(1)}mm, Desgaste anterior: ${currentWear.toFixed(0)}%, Voltas restantes: ${remainingLaps}).`
      } else if (targetComp === prevCompound && currentWear >= 40) {
        // Mesmo composto, mas com pneu novo (ex: outro jogo de Médio novo)
        action = 'CHANGE'
        newCompound = prevCompound
        newTyreSetId = `tyre_${d.driverId}_${prevCompound}_RF_FRESH_${rf.id}`
        newWearPct = 0
        reason = `IA colocou jogo novo do mesmo composto para a relargada (desgaste anterior elevado: ${currentWear.toFixed(0)}%).`
      }
    }

    const receiptId = `rcpt_rf_tyre_${rf.id}_${d.driverId}`
    const receipt: import('./raceIncidentModel').RedFlagTyreChangeReceipt = {
      id: receiptId,
      careerId: state.careerId,
      eventId: state.eventId,
      redFlagId: rf.id,
      driverId: d.driverId,
      driverShort: d.driverShort,
      teamId: d.teamId,
      isPlayerTeam: d.isPlayerTeam,
      lap: rf.lap,
      timestamp: new Date().toISOString(),
      previousCompound: prevCompound,
      previousTyreSetId: prevTyreSetId,
      previousWearPct: prevWearPct,
      installedCompound: newCompound,
      installedTyreSetId: newTyreSetId,
      installedWearPct: newWearPct,
      action,
      reason,
    }

    newReceipts.push(receipt)

    if (action === 'CHANGE') {
      const tyresUsed = [...d.tyresUsed]
      if (!tyresUsed.includes(newCompound)) {
        tyresUsed.push(newCompound)
      }

      newRadio.push({
        id: `rad_rf_tyre_${receiptId}`,
        lap: rf.lap,
        channel: d.isPlayerTeam ? (d.carIndex === 1 ? 'driver1' : 'driver2') : 'race_control',
        driverId: d.driverId,
        speaker: 'ENGINEER',
        text: `${d.driverShort} trocou para pneus ${newCompound} (${newWearPct === 0 ? 'Novos' : `${newWearPct}% desgaste`}) durante a bandeira vermelha.`,
        severity: 'info',
        timestamp: new Date().toISOString(),
      })

      return {
        ...d,
        currentCompound: newCompound,
        currentTyreSetId: newTyreSetId,
        tyreWearPct: newWearPct,
        tyreAgeLaps: action === 'CHANGE' && newWearPct === 0 ? 0 : d.tyreAgeLaps,
        tyresUsed,
        // pitStopsDone NÃO é incrementado (troca durante suspensão não é pit-stop de corrida)
      }
    }

    return { ...d }
  })

  const updatedRf: import('./raceIncidentModel').RedFlagState = {
    ...rf,
    tyreChangeReceipts: newReceipts,
  }

  const updatedHistory = (state.redFlagsHistory || []).map((h) => (h.id === rf.id ? updatedRf : h))

  return {
    state: {
      ...state,
      drivers: updatedDrivers,
      playerTyreInventory: updatedInventory,
      activeRedFlag: updatedRf,
      redFlagsHistory: updatedHistory,
      redFlagTyreReceipts: [
        ...(state.redFlagTyreReceipts || []).filter((r) => r.redFlagId !== rf.id),
        ...newReceipts,
      ],
      radioMessages: newRadio,
    },
    receipts: newReceipts,
  }
}

/**
 * RACE-CONTROL-01C1: Procedimento defensivo de retomada provisória determinística.
 * Garante que corridas nunca fiquem travadas ou corrompidas se uma bandeira vermelha
 * for disparada em runtime antes do sistema completo de relargada (01C2).
 */
export function resolveProvisionalRedFlagResumption(
  state: InteractiveRaceSessionState,
): InteractiveRaceSessionState {
  if (!state.activeRedFlag?.isSuspended) {
    return state
  }

  const updatedRf: import('./raceIncidentModel').RedFlagState = {
    ...state.activeRedFlag,
    isSuspended: false,
    resumptionPending: false,
    resolvedProvisionally: true,
  }

  const updatedHistory = (state.redFlagsHistory || []).map((rf) =>
    rf.id === updatedRf.id ? updatedRf : rf,
  )

  const newRadio = [...state.radioMessages]
  newRadio.push({
    id: `rad_rf_resume_${updatedRf.id}`,
    lap: state.currentSimulatedLap,
    channel: 'race_control',
    speaker: 'SYSTEM',
    text: `DIREÇÃO DE PROVA: Procedimento de retomada executado. Corrida liberada em regime de Safety Car provisional.`,
    severity: 'info',
    timestamp: new Date().toISOString(),
  })

  // Transiciona a neutralização para Safety Car de 1 volta para reintroduzir os carros de forma segura
  const activeNeutralization: import('./raceIncidentModel').NeutralizationState = {
    id: `neut_resume_${updatedRf.id}`,
    type: 'SAFETY_CAR',
    phase: 'ACTIVE',
    startLap: state.currentSimulatedLap,
    endLap: state.currentSimulatedLap + 1,
    incidentId: updatedRf.incidentId || '',
    incidentSector: 1,
    driverShort: 'RESUME',
    teamCode: 'FIA',
    reason: 'Retomada controlada pós-bandeira vermelha',
    lapsActive: 1,
    scBunchingProgress: 0.85,
    pitEntryPenaltyMultiplier: 0.62,
    overtakingProhibited: true,
  }

  return {
    ...state,
    activeRedFlag: undefined,
    redFlagsHistory: updatedHistory,
    activeNeutralization,
    radioMessages: newRadio,
  }
}

/**
 * RACE-CONTROL-01C2A: Procedimento Oficial de Relargada LANÇADA após Bandeira Vermelha.
 *
 * Executa as 7 etapas canônicas do regulamento:
 * 1. Recuperar o snapshot canônico da interrupção.
 * 2. Identificar os carros elegíveis para continuar (status FINISHED; exclui DNF/DNS definitivos).
 * 3. Preservar a ordem oficial definida pelo snapshot regulamentar.
 * 4. Organizar os participantes em fila indiana de relargada com gaps compactados atrás do líder.
 * 5. Transicionar para o procedimento de Safety Car (reutilizando modelo SC existente com lapsActive e bunching = 1.0).
 * 6. Executar relargada lançada conduzida pelo SC (safetyCarLeadLaps, padrão 1 volta) antes da liberação verde.
 * 7. Proteger contra repetição: idempotência por redFlagId / resumptionReceipts.
 *
 * Verificação de Segurança: se trackCondition for explicitamente 'UNSAFE' ou a causa que motivou a
 * interrupção persistir de forma insegura, rejeita a relargada.
 */
export function executeRollingRestartFromRedFlag(
  state: InteractiveRaceSessionState,
  options?: {
    forceSafetyCheckPass?: boolean
    safetyCarLeadLaps?: number
    overrideTrackCondition?: string
    decisionOrigin?: 'FIA_REGULATORY' | 'PLAYER_FORCED'
    isForcedByPlayer?: boolean
    forcedWeatherCondition?: string
    physicalObstructionCleared?: boolean
  },
): {
  state: InteractiveRaceSessionState
  receipt?: import('./raceIncidentModel').RollingRestartReceipt
  error?: string
} {
  const rf = state.activeRedFlag
  if (!rf || !rf.isSuspended) {
    return {
      state,
      error: 'Nenhuma bandeira vermelha ativa ou suspensa para relargada.',
    }
  }

  // RACE-CONTROL-01C2C3B1: Bloqueio estrito de relargada após encerramento definitivo
  if (state.terminationReceipt || rf.terminationReceipt) {
    return {
      state,
      error: 'Relargada bloqueada: a corrida foi definitivamente encerrada pela Direção de Prova.',
    }
  }

  // Idempotência estrita: se a mesma bandeira vermelha já executou relargada (ou recibo já emitido)
  const existingReceipt = (state.resumptionReceipts || []).find((r) => r.redFlagId === rf.id)
  if (existingReceipt || rf.restartExecuted) {
    return {
      state,
      receipt:
        (existingReceipt as import('./raceIncidentModel').RollingRestartReceipt) ||
        (rf.restartReceipt as import('./raceIncidentModel').RollingRestartReceipt),
      error: 'Relargada já executada para esta bandeira vermelha (proteção de idempotência ativa).',
    }
  }

  // Exceção única de segurança: se physicalObstructionCleared === false (destroços/resgate no traçado),
  // a relargada aguarda desobstrução física, mesmo com forceSafetyCheckPass.
  const isPhysicallyBlocked =
    options?.physicalObstructionCleared === false || rf.physicalObstructionCleared === false
  if (isPhysicallyBlocked) {
    return {
      state,
      error:
        'Relargada bloqueada: pista fisicamente obstruída por destroços ou veículos de resgate.',
    }
  }

  // Verificação de Segurança (Regra 4): Pista precisa estar segura
  const currentCondition = options?.overrideTrackCondition ?? rf.trackCondition
  const isExplicitlyUnsafe =
    currentCondition === 'UNSAFE' ||
    currentCondition === 'DANGEROUS' ||
    currentCondition === 'IMPRATICAVEL'
  if (isExplicitlyUnsafe && !options?.forceSafetyCheckPass) {
    return {
      state,
      error: `Pista insegura (${currentCondition}). Condição que motivou a bandeira vermelha persiste; relargada não autorizada pelo Controle de Prova.`,
    }
  }

  // RACE-CONTROL-01C2C2B2B2:
  // Bloquear relargada lançada sem preparação humana confirmada.
  const eligibleHumanDrivers = state.drivers.filter(
    (d) => d.isPlayerTeam && d.status === 'FINISHED',
  )

  const preparedMap = rf.preparedCars || {}

  const pendingHumanDriver = eligibleHumanDrivers.find((d) => !preparedMap[d.driverId]?.confirmed)

  if (pendingHumanDriver) {
    const carIdOrNum =
      pendingHumanDriver.carIndex || pendingHumanDriver.driverShort || pendingHumanDriver.driverId

    return {
      state,
      error: `Carro #${carIdOrNum} pendente de preparação para relargada.`,
    }
  }

  // RACE-CONTROL-01C2C2A: Aplica reparos e substituições autorizadas sob bandeira vermelha antes da relargada
  const repairsApplied = applyRedFlagRepairDecisions(state)
  state = repairsApplied.state

  // RACE-CONTROL-01C2C1: Aplica decisões de troca/manutenção de pneus sob bandeira vermelha antes da relargada lançada
  const tyreApplied = applyRedFlagTyreDecisions(state)
  state = tyreApplied.state
  const rfUpdated = state.activeRedFlag || rf

  // 1 & 2. Recuperar snapshot e identificar carros elegíveis (apenas status === 'FINISHED')
  const snapshot = rfUpdated.activeClassificationSnapshot || []
  const eligibleSnapshotDrivers = snapshot.filter((s) => s.status === 'FINISHED')

  // Mapear elegibilidade no array de drivers do runtime atual
  const eligibleMap = new Map(eligibleSnapshotDrivers.map((s) => [s.driverId, s]))

  // 3 & 4. Preservar a ordem oficial e organizar a fila indiana de relargada
  // Ordenar elegíveis estritamente pela posição oficial do snapshot
  const orderedEligibleSnapshot = [...eligibleSnapshotDrivers].sort(
    (a, b) => a.position - b.position,
  )

  const restartOrderIds = orderedEligibleSnapshot.map((s) => s.driverId)

  // Reorganizar os drivers:
  // - Elegíveis: posições 1..N na fila indiana de relargada, gaps em comboio de relargada lançada (~1.0s)
  // - Não elegíveis (DNF/DNS): preservam status original e posições subsequentes
  const updatedDrivers = state.drivers.map((d) => {
    const snapEntry = eligibleMap.get(d.driverId)
    if (!snapEntry) {
      // Carro abandonou antes da bandeira vermelha: NÃO restaurar carros com DNF/DNS
      return { ...d }
    }

    const restartIndex = restartOrderIds.indexOf(d.driverId)
    const newPos = restartIndex + 1
    // Fila indiana compactada atrás do Safety Car para relargada lançada
    const rollingGap = restartIndex === 0 ? 0 : Math.round(restartIndex * 1.05 * 1000) / 1000

    return {
      ...d,
      currentPosition: newPos,
      gapToLeaderS: rollingGap,
      // Status mantido; pneus agora refletem a decisão confirmada da bandeira vermelha
    }
  })

  // Sincronizar tempo acumulado dos pilotos elegíveis para refletir a compactação sem teletransporte
  const leaderDriver = updatedDrivers.find((d) => d.driverId === restartOrderIds[0])
  const leaderBaseTime = leaderDriver?.totalAccumulatedTimeS || 0

  updatedDrivers.forEach((d) => {
    if (eligibleMap.has(d.driverId)) {
      d.totalAccumulatedTimeS = Math.round((leaderBaseTime + d.gapToLeaderS) * 1000) / 1000
    }
  })

  // 5 & 6. Transicionar para Safety Car (reutilizando o modelo SC existente)
  const leadLaps = options?.safetyCarLeadLaps ?? 1
  const currentLap = state.currentSimulatedLap
  const scEndLap = currentLap + leadLaps
  const neutId = `neut_sc_rolling_restart_${rf.id}`

  const rollingSafetyCarNeut: import('./raceIncidentModel').NeutralizationState = {
    id: neutId,
    type: 'SAFETY_CAR',
    phase: leadLaps > 0 ? 'ACTIVE' : 'ENDING',
    startLap: currentLap,
    endLap: scEndLap,
    incidentId: rf.incidentId || `rf_rolling_${rf.id}`,
    incidentSector: 1,
    driverShort: leaderDriver?.driverShort || 'P1',
    teamCode: leaderDriver?.teamCode || 'FIA',
    reason: `Procedimento de Relargada Lançada — Pelotão organizado em fila indiana atrás do Safety Car`,
    lapsActive: 1,
    scBunchingProgress: 1.0, // Pelotão 100% compactado na fila de relargada
    pitEntryPenaltyMultiplier: 0.62,
    overtakingProhibited: true,
  }

  // 7. Criar recibo canônico de relargada (proteção contra repetição e auditoria)
  const isForced = Boolean(options?.isForcedByPlayer || options?.forceSafetyCheckPass)
  const decisionOrigin = options?.decisionOrigin || (isForced ? 'PLAYER_FORCED' : 'FIA_REGULATORY')
  const forcedWeather = options?.forcedWeatherCondition || currentCondition

  const resumptionId = `resump_rolling_${rf.id}_${Date.now()}`
  const receipt: import('./raceIncidentModel').RollingRestartReceipt = {
    resumptionId,
    redFlagId: rf.id,
    lap: currentLap,
    resumedAt: new Date().toISOString(),
    eligibleDriversCount: restartOrderIds.length,
    restartOrder: restartOrderIds,
    safetyCarLeadLaps: leadLaps,
    greenFlagLap: scEndLap,
    decisionOrigin,
    isForcedByPlayer: isForced,
    forcedWeatherCondition: isForced ? forcedWeather : undefined,
  }

  const updatedRf: import('./raceIncidentModel').RedFlagState = {
    ...rf,
    stage: 'RUNNING',
    isSuspended: false,
    resumptionPending: false,
    restartExecuted: true,
    isForcedByPlayer: isForced,
    decisionOrigin,
    restartReceipt: receipt,
  }

  const updatedHistory = (state.redFlagsHistory || []).map((h) => (h.id === rf.id ? updatedRf : h))
  if (!updatedHistory.some((h) => h.id === rf.id)) {
    updatedHistory.push(updatedRf)
  }

  // Notificações de rádio da Direção de Prova
  const newRadio = [...state.radioMessages]
  newRadio.push({
    id: `rad_restart_order_${resumptionId}`,
    lap: currentLap,
    channel: 'race_control',
    speaker: 'SYSTEM',
    text: `DIREÇÃO DE PROVA: Pista liberada. Procedimento de relargada lançada iniciado com ${restartOrderIds.length} carros elegíveis em fila indiana.`,
    severity: 'info',
    timestamp: new Date().toISOString(),
  })
  newRadio.push({
    id: `rad_restart_sc_${resumptionId}`,
    lap: currentLap,
    channel: 'race_control',
    speaker: 'SYSTEM',
    text: `SAFETY CAR LIDERA O PELOTÃO — Proibida a ultrapassagem. Relargada lançada na volta ${scEndLap}.`,
    severity: 'warn',
    timestamp: new Date().toISOString(),
  })

  // Arquivar a neutralização RED_FLAG anterior no histórico e ativar o SC
  const neutralizationsHistory = [...(state.neutralizationsHistory || [])]
  if (state.activeNeutralization && state.activeNeutralization.type === 'RED_FLAG') {
    neutralizationsHistory.push({
      ...state.activeNeutralization,
      phase: 'RESUMED',
    })
  }

  const nextState: InteractiveRaceSessionState = {
    ...state,
    drivers: updatedDrivers,
    activeRedFlag: undefined, // Desbloqueia o motor de simulação (trava isSuspended removida)
    redFlagsHistory: updatedHistory,
    resumptionReceipts: [...(state.resumptionReceipts || []), receipt],
    activeNeutralization: rollingSafetyCarNeut,
    neutralizationsHistory,
    radioMessages: newRadio,
    forcedRestartActive: isForced ? true : state.forcedRestartActive,
    lastForcedRestartAtLap: isForced ? currentLap : state.lastForcedRestartAtLap,
    forcedRestartWeatherCondition: isForced ? forcedWeather : state.forcedRestartWeatherCondition,
  }

  return {
    state: nextState,
    receipt,
  }
}

/**
 * RACE-CONTROL-01C2B1: Procedimento Oficial de Relargada PARADA (Standing Restart) após Bandeira Vermelha.
 *
 * 8 Etapas Canônicas:
 * 1. Recuperar o snapshot canônico oficial da interrupção (RedFlagState).
 * 2. Identificar os carros elegíveis para continuar (status FINISHED; nunca restaurar abandonos definitivos: DNF_MECHANICAL, DNF_COLLISION, DNS).
 * 3. Determinar a ordem regulamentar da relargada conforme a classificação do snapshot e penalizações vigentes.
 * 4. Conduzir o procedimento de formação do grid (deslocamento para o grid com regras existentes de consumo/contabilização sem duplicidade).
 * 5. Posicionar os carros nas respectivas posições de largada (P1, P2... PN).
 * 6. Executar a sequência de luzes vermelhas (5 luzes vermelhas sequenciais).
 * 7. Apagar as luzes simultaneamente e liberar os carros para a disputa (aplicando física e modelo de largada canônico: reações, tração, aderência, disputas de posição e risco de incidentes).
 * 8. Continuar a MESMA corrida até sua conclusão (não reiniciar voltas disputadas, preservar pneus, motores, combustível e histórico).
 *
 * Segurança e Idempotência:
 * - Se a pista estiver insegura ('UNSAFE', 'DANGEROUS', 'IMPRATICAVEL'), rejeita a relargada.
 * - Idempotente: recibo StandingRestartReceipt gerado e armazenado em resumptionReceipts e redFlagsHistory.
 */
export function executeStandingRestartFromRedFlag(
  state: InteractiveRaceSessionState,
  options?: {
    forceSafetyCheckPass?: boolean
    overrideTrackCondition?: string
    formationLapLaps?: number // Normalmente 0 voltas extras computadas como corrida ou 1 volta de apresentação
    forcePreparationCheckPass?: boolean
    decisionOrigin?: 'FIA_REGULATORY' | 'PLAYER_FORCED'
    isForcedByPlayer?: boolean
    forcedWeatherCondition?: string
    physicalObstructionCleared?: boolean
  },
): {
  state: InteractiveRaceSessionState
  receipt?: import('./raceIncidentModel').StandingRestartReceipt
  error?: string
} {
  const rf = state.activeRedFlag
  if (!rf || !rf.isSuspended) {
    return {
      state,
      error: 'Nenhuma bandeira vermelha ativa ou suspensa para relargada.',
    }
  }

  // RACE-CONTROL-01C2C3B1: Bloqueio estrito de relargada após encerramento definitivo
  if (state.terminationReceipt || rf.terminationReceipt) {
    return {
      state,
      error: 'Relargada bloqueada: a corrida foi definitivamente encerrada pela Direção de Prova.',
    }
  }

  // Idempotência estrita: se a mesma bandeira vermelha já executou relargada (ou recibo já emitido)
  const existingReceipt = (state.resumptionReceipts || []).find((r) => r.redFlagId === rf.id)
  if (existingReceipt || rf.restartExecuted) {
    return {
      state,
      receipt:
        (existingReceipt as import('./raceIncidentModel').StandingRestartReceipt) ||
        (rf.restartReceipt as import('./raceIncidentModel').StandingRestartReceipt),
      error: 'Relargada já executada para esta bandeira vermelha (proteção de idempotência ativa).',
    }
  }

  // Exceção única de segurança: se physicalObstructionCleared === false (destroços/resgate no traçado),
  // a relargada aguarda desobstrução física, mesmo com forceSafetyCheckPass.
  const isPhysicallyBlocked =
    options?.physicalObstructionCleared === false || rf.physicalObstructionCleared === false
  if (isPhysicallyBlocked) {
    return {
      state,
      error:
        'Relargada bloqueada: pista fisicamente obstruída por destroços ou veículos de resgate.',
    }
  }

  // Verificação de Segurança de pista
  const currentCondition = options?.overrideTrackCondition ?? rf.trackCondition
  const isExplicitlyUnsafe =
    currentCondition === 'UNSAFE' ||
    currentCondition === 'DANGEROUS' ||
    currentCondition === 'IMPRATICAVEL'
  if (isExplicitlyUnsafe && !options?.forceSafetyCheckPass) {
    return {
      state,
      error: `Pista insegura (${currentCondition}). Condição que motivou a bandeira vermelha persiste; relargada não autorizada pelo Controle de Prova.`,
    }
  }

  // RACE-CONTROL-01C2C2B2B1: Bloqueio do procedimento de relargada parada enquanto existir carro humano elegível com preparação pendente
  const eligibleHumanDrivers = state.drivers.filter(
    (d) => d.isPlayerTeam && d.status === 'FINISHED',
  )
  const preparedMap = rf.preparedCars || {}
  const pendingHumanDriver = eligibleHumanDrivers.find((d) => !preparedMap[d.driverId]?.confirmed)
  if (pendingHumanDriver && !options?.forcePreparationCheckPass) {
    const carIdOrNum =
      pendingHumanDriver.carIndex || pendingHumanDriver.driverShort || pendingHumanDriver.driverId
    return {
      state,
      error: `Carro #${carIdOrNum} pendente de preparação para relargada.`,
    }
  }

  // RACE-CONTROL-01C2C2A: Aplica reparos e substituições autorizadas sob bandeira vermelha antes da relargada
  const repairsApplied = applyRedFlagRepairDecisions(state)
  state = repairsApplied.state

  // RACE-CONTROL-01C2C1: Aplica decisões de troca/manutenção de pneus sob bandeira vermelha antes da relargada parada
  const tyreApplied = applyRedFlagTyreDecisions(state)
  state = tyreApplied.state
  const rfUpdated = state.activeRedFlag || rf

  // 1 & 2. Recuperar snapshot e identificar carros elegíveis (apenas status === 'FINISHED')
  const snapshot = rfUpdated.activeClassificationSnapshot || []
  const eligibleSnapshotDrivers = snapshot.filter((s) => s.status === 'FINISHED')
  const eligibleMap = new Map(eligibleSnapshotDrivers.map((s) => [s.driverId, s]))

  // 3. Determinar a ordem regulamentar da relargada ordenada pela posição
  const orderedEligibleSnapshot = [...eligibleSnapshotDrivers].sort(
    (a, b) => a.position - b.position,
  )
  const gridOrderIds = orderedEligibleSnapshot.map((s) => s.driverId)

  // 4, 5, 6 & 7. Formação do Grid, Sequência de Luzes e Modelo de Largada Parada
  // RNG determinístico para a relargada parada
  const currentLap = state.currentSimulatedLap
  const startRng = createRNG(`STANDING_RESTART_${state.seed}_RF_${rf.id}_LAP_${currentLap}`)

  // Simular a largada parada usando a física e modelo canônico:
  // - Starts / reação do piloto (d.starts: 0 a 100)
  // - Tração e potência do motor (d.enginePower: 0 a 100)
  // - Condição do pneu atual (composto + desgaste)
  // - Agressividade do ritmo (PaceMode)
  // - Potenciais toques ou disputas na primeira freada
  const initialReactionDeltasS: Record<string, number> = {}
  let incidentsAtStartCount = 0
  const startIncidents: import('./raceIncidentModel').RaceIncidentRecord[] = []

  // Calcular reação inicial e ganho/perda na largada
  const launchPerformance: { driverId: string; launchScore: number; reactionDeltaS: number }[] = []

  orderedEligibleSnapshot.forEach((s, idx) => {
    // RACE-LIVE-ISPLAYERTEAM-01: sem `!` — piloto do snapshot que não está no
    // estado não pode derrubar a largada. Sem ele, apenas não pontuamos reação.
    const d = state.drivers.find((drv) => drv.driverId === s.driverId)
    if (!d) return
    const startsSkill = d.starts || 75
    const consistencySkill = d.consistency || 75
    const power = d.enginePower || 85

    // Reação básica: pilotos com melhor d.starts têm largada mais limpa
    // Reação média ~0.20s a 0.50s com variância
    const reactionRoll = startRng()
    const reactionTimeS = 0.22 + (100 - startsSkill) * 0.003 + (reactionRoll - 0.5) * 0.08
    const reactionDeltaS = Math.round(reactionTimeS * 1000) / 1000
    initialReactionDeltasS[d.driverId] = reactionDeltaS

    // Fator de aceleração e tração na largada parada:
    // Pneus mais novos e mais macios tracionam melhor
    const tyreGripBonus =
      d.currentCompound === 'SOFT'
        ? 0.3
        : d.currentCompound === 'MEDIUM'
          ? 0.15
          : d.currentCompound === 'INTERMEDIATE'
            ? 0.0
            : -0.1
    const wearPenalty = (d.tyreWearPct / 100) * 0.4 // pneus usados tracionam menos
    const paceBonus =
      d.currentPaceMode === 'AGGRESSIVE' ? 0.2 : d.currentPaceMode === 'CONSERVATIVE' ? -0.15 : 0

    // Score de largada parada (maior = melhor largada na curva 1)
    const launchScore =
      startsSkill * 0.4 +
      power * 0.3 +
      consistencySkill * 0.15 +
      (tyreGripBonus - wearPenalty + paceBonus) * 20 +
      (startRng() - 0.5) * 12

    launchPerformance.push({
      driverId: d.driverId,
      launchScore,
      reactionDeltaS,
    })

    // Risco de incidente na largada parada (start clash):
    // Carros muito próximos largando parados geram disputas na curva 1
    const startClashRoll = startRng()
    const clashChance =
      (100 - consistencySkill) * 0.00015 + (d.currentPaceMode === 'AGGRESSIVE' ? 0.015 : 0)
    if (startClashRoll < clashChance && idx > 0 && startIncidents.length < 2) {
      incidentsAtStartCount++
      const incId = `inc_standing_start_${d.driverId}_${currentLap}`
      startIncidents.push({
        id: incId,
        seed: state.seed,
        lap: currentLap,
        sector: 1,
        driverId: d.driverId,
        driverName: d.driverName,
        driverShort: d.driverShort,
        teamId: d.teamId,
        teamName: d.teamName,
        teamCode: d.teamCode,
        type: 'TOUCH',
        severity: 'LIGHT',
        component: 'FRONT_WING',
        consequence: 'TIME_LOSS',
        timeLossS: 1.8,
        performancePenaltyS: 0.5,
        description: `${d.driverShort} teve disputa acirrada na largada parada da relargada e tocou de leve na curva 1.`,
        sportRestriction: 'Aviso de incidente de largada sob investigação.',
        yellowFlagGenerated: false,
        yellowFlagDurationLaps: 0,
        resolvedLap: currentLap,
        timestamp: new Date().toISOString(),
      })
    }
  })

  // Ordenar competidores após a disputa das primeiras curvas da largada parada:
  // Combinação da posição de partida no grid do snapshot + delta de tração na largada
  const sortedByLaunch = [...launchPerformance].sort((a, b) => {
    const snapA = eligibleMap.get(a.driverId)!
    const snapB = eligibleMap.get(b.driverId)!
    // A posição original tem peso preponderante (grid slot), ajustada pelo launchScore
    const effectivePosA = snapA.position - (a.launchScore - 50) * 0.06
    const effectivePosB = snapB.position - (b.launchScore - 50) * 0.06
    return effectivePosA - effectivePosB
  })

  const newPostStartOrderIds = sortedByLaunch.map((item) => item.driverId)

  // Atualizar runtime de drivers:
  // - Elegíveis: posicionados no grid e liberados simultaneamente após as luzes apagarem.
  //   Gaps de largada parada se estabelecem naturalmente no primeiro setor (gaps da curva 1 ~0.3s a 0.6s)
  // - Não elegíveis (DNF/DNS): preservados rigorosamente sem restauração espúria
  const updatedDrivers = state.drivers.map((d) => {
    const snapEntry = eligibleMap.get(d.driverId)
    if (!snapEntry) {
      // Carro abandonou antes da bandeira vermelha: NÃO restaurar carros com DNF/DNS
      return { ...d }
    }

    const newPos = newPostStartOrderIds.indexOf(d.driverId) + 1
    const driverLaunch = launchPerformance.find((lp) => lp.driverId === d.driverId)
    // Gaps pós-largada parada na curva 1 (não fila de safety car com 1.05s fixo, mas gaps naturais de corrida)
    const posIndex = newPos - 1
    const postStartGap =
      posIndex === 0
        ? 0
        : Math.round((posIndex * 0.45 + (driverLaunch?.reactionDeltaS || 0.3) * 0.5) * 1000) / 1000

    return {
      ...d,
      currentPosition: newPos,
      gapToLeaderS: postStartGap,
      // Desgaste de pneu com leve aquecimento de largada parada (+0.2% natural da volta de formação/grid)
      tyreWearPct: Math.min(100, Math.round((d.tyreWearPct + 0.2) * 10) / 10),
      // Combustível, componentes e danos preservados
    }
  })

  // Sincronizar tempo total acumulado do pelotão com a nova ordem da largada parada
  const leaderDriver = updatedDrivers.find((d) => d.driverId === newPostStartOrderIds[0])
  const leaderBaseTime = leaderDriver?.totalAccumulatedTimeS || 0
  updatedDrivers.forEach((d) => {
    if (eligibleMap.has(d.driverId)) {
      d.totalAccumulatedTimeS = Math.round((leaderBaseTime + d.gapToLeaderS) * 1000) / 1000
    }
  })

  // Criar recibo canônico da relargada parada (StandingRestartReceipt)
  const isForced = Boolean(options?.isForcedByPlayer || options?.forceSafetyCheckPass)
  const decisionOrigin = options?.decisionOrigin || (isForced ? 'PLAYER_FORCED' : 'FIA_REGULATORY')
  const forcedWeather = options?.forcedWeatherCondition || currentCondition

  const resumptionId = `resump_standing_${rf.id}_${Date.now()}`
  const receipt: import('./raceIncidentModel').StandingRestartReceipt = {
    resumptionId,
    redFlagId: rf.id,
    lap: currentLap,
    resumedAt: new Date().toISOString(),
    eligibleDriversCount: gridOrderIds.length,
    gridOrder: gridOrderIds,
    formationLapCompleted: true,
    lightsCountdownSequence: [1, 2, 3, 4, 5],
    lightsOutLap: currentLap,
    initialReactionDeltasS,
    incidentsAtStartCount,
    decisionOrigin,
    isForcedByPlayer: isForced,
    forcedWeatherCondition: isForced ? forcedWeather : undefined,
  }

  const updatedRf: import('./raceIncidentModel').RedFlagState = {
    ...rf,
    stage: 'RUNNING',
    isSuspended: false,
    resumptionPending: false,
    restartExecuted: true,
    restartType: 'STANDING',
    isForcedByPlayer: isForced,
    decisionOrigin,
    restartReceipt: receipt,
  }

  const updatedHistory = (state.redFlagsHistory || []).map((h) => (h.id === rf.id ? updatedRf : h))
  if (!updatedHistory.some((h) => h.id === rf.id)) {
    updatedHistory.push(updatedRf)
  }

  // Notificações de rádio da Direção de Prova
  const newRadio = [...state.radioMessages]
  newRadio.push({
    id: `rad_standing_grid_${resumptionId}`,
    lap: currentLap,
    channel: 'race_control',
    speaker: 'SYSTEM',
    text: `DIREÇÃO DE PROVA: Pista liberada. Procedimento de RELARGADA PARADA iniciado com ${gridOrderIds.length} carros alinhados no grid oficial.`,
    severity: 'info',
    timestamp: new Date().toISOString(),
  })
  newRadio.push({
    id: `rad_standing_lights_${resumptionId}`,
    lap: currentLap,
    channel: 'race_control',
    speaker: 'SYSTEM',
    text: `SEQUÊNCIA DE LUZES: Cinco luzes vermelhas acesas... LUZES APAGADAS! Relargada parada autorizada em bandeira verde!`,
    severity: 'success',
    timestamp: new Date().toISOString(),
  })

  // Arquivar a neutralização RED_FLAG no histórico e liberar bandeira verde direta
  const neutralizationsHistory = [...(state.neutralizationsHistory || [])]
  if (state.activeNeutralization && state.activeNeutralization.type === 'RED_FLAG') {
    neutralizationsHistory.push({
      ...state.activeNeutralization,
      phase: 'RESUMED',
    })
  }

  const nextState: InteractiveRaceSessionState = {
    ...state,
    drivers: updatedDrivers,
    activeRedFlag: undefined, // Desbloqueia o avanço da corrida
    redFlagsHistory: updatedHistory,
    resumptionReceipts: [...(state.resumptionReceipts || []), receipt],
    activeNeutralization: undefined, // Relargada parada libera direto em bandeira verde sem Safety Car na frente
    neutralizationsHistory,
    radioMessages: newRadio,
    incidentsHistory: [...(state.incidentsHistory || []), ...startIncidents],
    forcedRestartActive: isForced ? true : state.forcedRestartActive,
    lastForcedRestartAtLap: isForced ? currentLap : state.lastForcedRestartAtLap,
    forcedRestartWeatherCondition: isForced ? forcedWeather : state.forcedRestartWeatherCondition,
  }

  return {
    state: nextState,
    receipt,
  }
}

export function finalizeInteractiveRaceResult(
  state: InteractiveRaceSessionState,
  circuit: Circuit,
  round: number,
  startingGrid: QualifyingDriverResult[],
  options?: {
    isSprint?: boolean
  },
): RaceSimulationResult {
  const isSprint = options?.isSprint ?? Boolean(state.isSprintRace)
  const finishedList = state.drivers
    .filter((d) => d.status === 'FINISHED')
    .sort((a, b) => a.totalAccumulatedTimeS - b.totalAccumulatedTimeS)

  const dnfList = state.drivers
    .filter((d) => d.status === 'DNF_MECHANICAL' || d.status === 'DNF_COLLISION')
    .sort((a, b) => (b.dnfLap || 0) - (a.dnfLap || 0))

  const dnsList = state.drivers
    .filter((d) => d.status === 'DNS')
    .sort((a, b) => a.startGridPos - b.startGridPos)

  const finalClassification = [...finishedList, ...dnfList, ...dnsList]
  const winnerTime = finishedList[0]?.totalAccumulatedTimeS || 0

  // DEAD-HEAT-01 (20/11/2026) — EMPATE É POSSÍVEL E TEM REGRA.
  //
  // REGRA (FIA Sporting Regulations, Art. 7.1 — "DEAD HEAT"):
  //   "Prizes and points awarded for all the positions of Competitors who tie,
  //    will be added together and shared equally."
  // Fonte: FIA 2025 Formula 1 Sporting Regulations, Issue 5 (30/04/2025), Art. 7.1.
  //
  // Em corrida, empate significa TEMPO FINAL IDÊNTICO (a 1 milésimo, que é a
  // precisão do app). Quando dois pilotos chegam juntos, os pontos das duas
  // posições são somados e divididos por dois: P4 (12) + P5 (10) = 22 → 11 pts
  // para cada um. Antes deste ajuste o app simplesmente dava a posição da ordem
  // do array e ignorava o empate — quem chegou junto recebia pontos diferentes.
  //
  // A posição exibida continua individual (o desempate de ORDEM é por tempo e,
  // se idêntico, por posição no grid), mas os PONTOS são divididos.
  const tempoFinal = (d: (typeof finalClassification)[number]): number =>
    Math.round(d.totalAccumulatedTimeS * 1000) / 1000

  /** Grupos de pilotos empatados (mesmo tempo final, ambos FINISHED). */
  const gruposEmpatados = new Map<string, string[]>()
  for (const d of finishedList) {
    if (d.status !== 'FINISHED') continue
    const chave = tempoFinal(d).toFixed(3)
    const lista = gruposEmpatados.get(chave) || []
    lista.push(d.driverId)
    gruposEmpatados.set(chave, lista)
  }

  const results: RaceDriverResult[] = finalClassification.map((d, index) => {
    const pos = index + 1
    let pts = 0
    let hasFastestBonus = false

    const escala = isSprint ? FIA_SPRINT_POINTS_SCALE : FIA_POINTS_SCALE
    const limitePontos = isSprint ? 8 : 10
    const elegivelParaPontos = d.status === 'FINISHED' && pos <= limitePontos

    // Verifica se o piloto está empatado com outro(s) e qual bloco de posições
    // o empate ocupa (ex.: P4 e P5 empatados ocupam as posições 4 e 5).
    const chaveTempo = d.status === 'FINISHED' ? tempoFinal(d).toFixed(3) : null
    const grupo = chaveTempo ? gruposEmpatados.get(chaveTempo) || [] : []
    const empatado = grupo.length > 1

    if (empatado) {
      // Mapa driverId -> posição na classificação, para saber quais posições o
      // grupo ocupa (o array final já está ordenado por tempo).
      const posicoesDoGrupo = finalClassification
        .map((x, i) => ({ id: x.driverId, pos: i + 1 }))
        .filter((x) => grupo.includes(x.id))
        .map((x) => x.pos)

      // Soma os pontos de TODAS as posições ocupadas pelo grupo, dentro do limite
      // que pontua, e divide igualmente (Art. 7.1).
      let somaPontos = 0
      for (const p of posicoesDoGrupo) {
        if (p <= limitePontos) somaPontos += escala[p - 1] ?? 0
      }
      pts = somaPontos / grupo.length

      // Ponto de volta mais rápida continua individual (não é "posição").
      hasFastestBonus = !isSprint && pos <= limitePontos && d.driverId === state.fastestLap.driverId
      if (hasFastestBonus) pts += 1
    } else if (elegivelParaPontos) {
      if (isSprint) {
        pts = FIA_SPRINT_POINTS_SCALE[pos - 1]
      } else {
        pts = FIA_POINTS_SCALE[pos - 1]
        hasFastestBonus = d.driverId === state.fastestLap.driverId
        if (hasFastestBonus) pts += 1
      }
    }

    const gap =
      d.status === 'FINISHED' ? Math.round((d.totalAccumulatedTimeS - winnerTime) * 1000) / 1000 : 0

    return {
      position: pos,
      driverId: d.driverId,
      driverName: d.driverName,
      driverShort: d.driverShort,
      teamId: d.teamId,
      teamName: d.teamName,
      teamCode: d.teamCode,
      teamColor: d.teamColor,
      isPlayerTeam: d.isPlayerTeam,
      startGridPosition: d.startGridPos,
      gridDelta: d.startGridPos - pos,
      totalTimeS: Math.round(d.totalAccumulatedTimeS * 1000) / 1000,
      gapToWinnerS: gap,
      status: d.status,
      dnfReason: d.dnfReason,
      dnfLap: d.dnfLap,
      points: pts,
      fastestLapS: d.fastestLapS === 9999 ? 0 : d.fastestLapS,
      hasFastestLapBonus: hasFastestBonus,
      pitStopsCount: d.pitStopsDone,
      tyresUsed: d.tyresUsed,
      // TYRE-WEAR-LEDGER-02 (25/12/2026): o livro de pneus da corrida segue junto.
      // Cada entrada é um stint fechado pelo motor (PIT, DNF ou BANDEIRADA), com
      // composto, jogo físico, voltas e desgaste final. Sem isto, ao oficializar o
      // GP o `interactiveSessionState` é limpo e a auditoria do desgaste se perde.
      stintLedger: d.stintLedger || [],
    }
  })

  return {
    circuit,
    round,
    totalLaps: state.totalLaps,
    qualifying: {
      q1Results: startingGrid,
      q2Results: startingGrid,
      q3Results: startingGrid,
      startingGrid,
    },
    race: {
      results,
      fastestLap: state.fastestLap,
      lapSnapshots: [],
    },
  }
}

/**
 * RACE-CONTROL-01C2C3B1: Encerramento Definitivo de Corrida Suspensa pela Direção de Prova
 *
 * Condições Regulamentares Estritas:
 * 1. Existir bandeira vermelha ativa (state.activeRedFlag);
 * 2. A corrida estar efetivamente suspensa (rf.isSuspended === true);
 * 3. Houver decisão explícita e válida da Direção de Prova de NÃO retomar (isDecisionValid === true);
 * 4. O serviço canônico conseguir determinar a classificação regulamentar (sem hasHistoricalGap).
 *
 * Preservação Esportiva e Idempotência:
 * - Emite TerminationReceipt canônico único.
 * - Converte a classificação regulamentar de computeSuspendedRaceClassification em RaceSimulationResult homologável.
 * - Trava isFinished = true e bloqueia qualquer relargada futura.
 */
export function terminateSuspendedRaceWithRedFlag(
  state: InteractiveRaceSessionState,
  circuit: Circuit,
  round: number,
  startingGrid: QualifyingDriverResult[],
  decision: {
    origin: 'RACE_CONTROL' | 'PLAYER_FORCED'
    reason: string
    isDecisionValid: boolean
    options?: import('./suspendedRaceScoringService').ComputeSuspendedRaceOptions
  },
): {
  success: boolean
  state: InteractiveRaceSessionState
  receipt?: import('./raceIncidentModel').TerminationReceipt
  classificationResult?: import('./suspendedRaceScoringService').SuspendedRaceClassificationResult
  simResult?: RaceSimulationResult
  error?: string
} {
  const rf = state.activeRedFlag

  // Idempotência estrita: se a corrida já possui um TerminationReceipt registrado
  if (state.terminationReceipt) {
    const existingReceipt = state.terminationReceipt
    const classificationResult = computeSuspendedRaceClassification(state, {
      ...(decision.options || {}),
      forcedReferenceLap: existingReceipt.regulatoryReferenceLap,
    })
    return {
      success: true,
      state,
      receipt: existingReceipt,
      classificationResult,
      error: 'Esta corrida já foi definitivamente encerrada com resultado oficial homologado.',
    }
  }

  // 1. Validar existência de bandeira vermelha ativa
  if (!rf) {
    return {
      success: false,
      state,
      error: 'Encerramento bloqueado: nenhuma bandeira vermelha ativa na sessão.',
    }
  }

  // 2. Validar se a corrida está efetivamente suspensa
  if (!rf.isSuspended) {
    return {
      success: false,
      state,
      error: 'Encerramento bloqueado: a corrida não está em regime de suspensão.',
    }
  }

  // 3. Validar decisão explícita e válida da Direção de Prova de NÃO retomar
  if (
    (decision.origin !== 'RACE_CONTROL' && decision.origin !== 'PLAYER_FORCED') ||
    !decision.isDecisionValid
  ) {
    return {
      success: false,
      state,
      error:
        'Encerramento bloqueado: a decisão deve partir da Direção de Prova com validação explícita de não retomar.',
    }
  }

  // 4. RF-TERM-SNAPSHOT-01: Preparar options preenchendo a partir de state.lapClassificationHistory se ausente
  let effectiveOptions: import('./suspendedRaceScoringService').ComputeSuspendedRaceOptions = {
    ...(decision.options || {}),
  }

  if (
    !effectiveOptions.historicalLapSnapshots &&
    state.lapClassificationHistory &&
    state.lapClassificationHistory.length > 0
  ) {
    effectiveOptions = {
      ...effectiveOptions,
      historicalLapSnapshots: state.lapClassificationHistory.map((entry) => ({
        lap: entry.lap,
        order: entry.order.map((o) => ({
          driverId: o.driverId,
          position: o.position,
          gapToLeaderS: o.gapToLeaderS,
          totalAccumulatedTimeS: o.totalAccumulatedTimeS,
          status: o.status,
          lapsCompleted: o.lapsCompleted,
        })),
      })),
    }
  }

  // Determinar a classificação regulamentar canônica
  let classificationResult = computeSuspendedRaceClassification(state, effectiveOptions)
  let resolvedProvisionally = false
  let hasHistoricalGap = false

  // Se ainda assim tiver lacuna histórica, aplicar fallback explícito se houver qualquer dado
  if (classificationResult.hasHistoricalGap) {
    const suspendedLap = rf.lap ?? state.currentSimulatedLap ?? 1
    const hasRfSnapshot = Boolean(
      rf.activeClassificationSnapshot && rf.activeClassificationSnapshot.length > 0,
    )
    const hasDriversData = state.drivers && state.drivers.length > 0

    if (hasRfSnapshot || hasDriversData) {
      // Fallback regulamentar: usar o snapshot da bandeira com forcedReferenceLap = suspendedLap
      effectiveOptions = {
        ...effectiveOptions,
        forcedReferenceLap: suspendedLap,
      }
      classificationResult = computeSuspendedRaceClassification(state, effectiveOptions)
      hasHistoricalGap = true
      resolvedProvisionally = true
    } else {
      // Nenhuma fonte de dados (nem histórico, nem snapshot da bandeira, nem pilotos)
      return {
        success: false,
        state,
        classificationResult,
        error: `Homologação bloqueada por lacuna histórica regulamentar: ${classificationResult.gapDescription || 'Dados essenciais da volta regulamentar ausentes.'}`,
      }
    }
  }

  // 6. Construir os resultados esportivos compatíveis com RaceSimulationResult
  const winnerTime = classificationResult.classification[0]?.totalAccumulatedTimeS || 0
  const driverMap = new Map(state.drivers.map((d) => [d.driverId, d]))

  const raceResults: RaceDriverResult[] = classificationResult.classification.map((cr) => {
    const originalDriver = driverMap.get(cr.driverId)
    const gap =
      cr.status === 'FINISHED'
        ? Math.round((cr.totalAccumulatedTimeS - winnerTime) * 1000) / 1000
        : 0

    return {
      position: cr.position,
      driverId: cr.driverId,
      driverName: cr.driverName,
      driverShort: cr.driverShort,
      teamId: cr.teamId,
      teamName: cr.teamName,
      teamCode: cr.teamCode,
      teamColor: cr.teamColor,
      isPlayerTeam: cr.isPlayerTeam,
      startGridPosition: cr.startGridPosition,
      gridDelta: cr.startGridPosition - cr.position,
      totalTimeS: Math.round(cr.totalAccumulatedTimeS * 1000) / 1000,
      gapToWinnerS: gap,
      status: cr.status,
      classificationStatus: cr.classificationStatus,
      classified: cr.classified,
      dnfReason: cr.dnfReason,
      dnfLap: cr.dnfLap,
      points: cr.points,
      fastestLapS: originalDriver?.fastestLapS === 9999 ? 0 : originalDriver?.fastestLapS || 0,
      hasFastestLapBonus: false, // FIA: Em corrida suspensa sem retomada com pontuação reduzida, não há ponto de melhor volta
      pitStopsCount: originalDriver?.pitStopsDone || 0,
      tyresUsed: originalDriver?.tyresUsed || [],
    }
  })

  const simResult: RaceSimulationResult = {
    circuit,
    round,
    totalLaps: state.totalLaps,
    qualifying: {
      q1Results: startingGrid,
      q2Results: startingGrid,
      q3Results: startingGrid,
      startingGrid,
    },
    race: {
      results: raceResults,
      fastestLap: state.fastestLap,
      lapSnapshots: [],
    },
  }

  // 7. Emitir o recibo canônico de encerramento
  const terminationId = `TERM_${decision.origin}_${state.careerId}_EVT_${state.eventId}_RF_${rf.id}_${Date.now()}`
  const receipt: import('./raceIncidentModel').TerminationReceipt = {
    receiptId: terminationId,
    careerId: state.careerId,
    eventId: state.eventId,
    redFlagId: rf.id,
    reason: decision.reason,
    decisionOrigin: decision.origin,
    terminatedAt: new Date().toISOString(),
    regulatoryReferenceLap: classificationResult.regulatoryReferenceLap,
    pointsTier: classificationResult.tier,
    pointsAwarded: classificationResult.pointsAwarded,
    homologatedResultId: terminationId,
    pointsDistributed: classificationResult.pointsDistributed,
    hasHistoricalGap,
    resolvedProvisionally: resolvedProvisionally ? true : undefined,
    isOfficialized: true,
  }

  // 8. Atualizar o RedFlagState para registrar o encerramento
  const updatedRf: import('./raceIncidentModel').RedFlagState = {
    ...rf,
    isSuspended: false,
    resumptionPending: false,
    terminationReceipt: receipt,
  }

  const updatedHistory = (state.redFlagsHistory || []).map((h) => (h.id === rf.id ? updatedRf : h))
  if (!updatedHistory.some((h) => h.id === rf.id)) {
    updatedHistory.push(updatedRf)
  }

  // Notificações de rádio da Direção de Prova
  const newRadio = [...state.radioMessages]
  newRadio.push({
    id: `rad_termination_${terminationId}`,
    lap: classificationResult.regulatoryReferenceLap,
    channel: 'race_control',
    speaker: 'SYSTEM',
    text: `DIREÇÃO DE PROVA: Corrida definitivamente encerrada. ${decision.reason} Classificação homologada referente à Volta Regulamentar ${classificationResult.regulatoryReferenceLap}.`,
    severity: 'error',
    timestamp: new Date().toISOString(),
  })

  // Sincronizar posições dos motoristas no estado com a classificação homologada
  const classMap = new Map<string, SuspendedRaceDriverResult>(
    classificationResult.classification.map((c) => [c.driverId, c]),
  )
  const updatedDrivers = state.drivers.map((d) => {
    const homologated = classMap.get(d.driverId)
    if (!homologated) return d
    return {
      ...d,
      currentPosition: homologated.position,
      status: homologated.status,
      gapToLeaderS: homologated.gapToLeaderS,
      totalAccumulatedTimeS: homologated.totalAccumulatedTimeS,
    }
  })

  // Arquivar neutralização
  const neutralizationsHistory = [...(state.neutralizationsHistory || [])]
  if (state.activeNeutralization && state.activeNeutralization.type === 'RED_FLAG') {
    neutralizationsHistory.push({
      ...state.activeNeutralization,
      phase: 'RESUMED',
    })
  }

  const nextState: InteractiveRaceSessionState = {
    ...state,
    drivers: updatedDrivers,
    activeRedFlag: undefined,
    redFlagsHistory: updatedHistory,
    activeNeutralization: undefined,
    neutralizationsHistory,
    radioMessages: newRadio,
    terminationReceipt: receipt,
    isFinished: true,
    isOfficialized: true,
  }

  return {
    success: true,
    state: nextState,
    receipt,
    classificationResult,
    simResult,
  }
}

/**
 * RACE-CONTROL-01C3B-A: Reavaliação Canônica da Pista sob Bandeira Vermelha.
 *
 * Permite que a Direção de Prova reavalie as condições de segurança da pista
 * durante o regime de suspensão (RED_FLAG) e autorize a transição de
 * `trackCondition` (UNSAFE/DANGEROUS -> SAFE) quando as condições reais
 * simuladas permitirem, sem avançar voltas esportivas nem consumir recursos.
 *
 * 1. Distingue:
 *    (a) Pista ainda insegura (`TRACK_STILL_UNSAFE`);
 *    (b) Incidente ou bloqueio físico resolvido (`INCIDENT_RESOLVED_SAFE`);
 *    (c) Condições meteorológicas compatíveis com retomada (`WEATHER_COMPATIBLE_SAFE`);
 *    (d) Retomada não autorizada (`RESUMPTION_NOT_AUTHORIZED`).
 *
 * 2. Acidentes e Bloqueios:
 *    - Verifica se a ocorrência foi efetivamente resolvida no modelo de incidentes
 *      (e.g., incidentes correspondentes marcados como resolvidos ou tempo/remoção de barreiras concluído);
 *    - NÃO libera arbitrariamente por mera contagem de consultas.
 *
 * 3. Condições Meteorológicas:
 *    - Reavalia intensidade de chuva, lâmina d'água e critérios de segurança;
 *    - Utiliza relógio de suspensão independente (minutos acumulados);
 *    - Se os limites regulamentares permanecerem excedidos (ex: lâmina >= 3.2mm ou chuva >= 90%),
 *      mantém pista insegura;
 *    - Se as condições melhorarem abaixo dos limites regulamentares, transiciona para SAFE.
 *
 * 4. Preservação da Corrida:
 *    - Voltas, tempos, posições, desgaste de pneus/motores, combustível e danos
 *      permanecem 100% estáticos (diff esportivo nulo).
 *
 * 5. Persistência e Idempotência:
 *    - Registra a reavaliação no histórico da interrupção (reevaluationsHistory e lastReevaluation);
 *    - Recarga preserva as decisões sem duplicações indevidas.
 */
export function reevaluateRedFlagTrackSafety(
  state: InteractiveRaceSessionState,
  options?: {
    /** Minutos adicionais transcorridos no relógio de suspensão nesta consulta (default: 0) */
    advanceSuspensionMinutes?: number
    /** Estado climático explícito a ser testado na reavaliação (se omitido, usa state.weatherState) */
    simulatedWeather?: TrackWeatherState
    /** Força o status de resolução física de incidentes específicos ou da causa (útil para simulação) */
    incidentResolutionOverride?: boolean
    /** Força barreira/pista desobstruída (útil para auditoria) */
    physicalObstructionCleared?: boolean
  },
): {
  state: InteractiveRaceSessionState
  record: import('./raceIncidentModel').RedFlagReevaluationRecord
  canResume: boolean
  error?: string
} {
  const rf = state.activeRedFlag

  // Validar se há bandeira vermelha ativa e suspensa
  if (!rf || !rf.isSuspended) {
    const fallbackRecord: import('./raceIncidentModel').RedFlagReevaluationRecord = {
      id: `reeval_err_${Date.now()}`,
      redFlagId: rf?.id || 'none',
      evaluatedAt: new Date().toISOString(),
      elapsedSuspensionMinutes: 0,
      verdict: 'RESUMPTION_NOT_AUTHORIZED',
      previousTrackCondition: rf?.trackCondition || 'UNKNOWN',
      newTrackCondition: rf?.trackCondition || 'UNKNOWN',
      isAuthorizedToResume: false,
      reason: 'Nenhuma bandeira vermelha ativa ou suspensa para reavaliação da pista.',
      category: rf?.reasonCategory || 'SEVERE_ACCIDENT',
      details: {},
    }
    return {
      state,
      record: fallbackRecord,
      canResume: false,
      error: fallbackRecord.reason,
    }
  }

  // Se a corrida já estiver terminada, não autorizar retomada
  if (state.terminationReceipt || rf.terminationReceipt) {
    const record: import('./raceIncidentModel').RedFlagReevaluationRecord = {
      id: `reeval_term_${rf.id}_${Date.now()}`,
      redFlagId: rf.id,
      evaluatedAt: new Date().toISOString(),
      elapsedSuspensionMinutes: rf.suspensionElapsedMinutes || 0,
      verdict: 'RESUMPTION_NOT_AUTHORIZED',
      previousTrackCondition: rf.trackCondition,
      newTrackCondition: rf.trackCondition,
      isAuthorizedToResume: false,
      reason: 'Reavaliação encerrada: a corrida foi definitivamente concluída/homologada.',
      category: rf.reasonCategory,
      details: {},
    }
    return {
      state,
      record,
      canResume: false,
      error: record.reason,
    }
  }

  // 1. Atualizar o relógio de suspensão independente (em minutos)
  const currentElapsed = rf.suspensionElapsedMinutes || 0
  const minutesToAdd = Math.max(0, options?.advanceSuspensionMinutes ?? 0)
  const newElapsed = currentElapsed + minutesToAdd

  const previousCondition = rf.trackCondition
  let newCondition = previousCondition
  let verdict: import('./raceIncidentModel').RedFlagReevaluationVerdict = 'TRACK_STILL_UNSAFE'
  let isAuthorized = false
  let reason = ''
  const details: import('./raceIncidentModel').RedFlagReevaluationRecord['details'] = {}

  // 2. Análise conforme a causa cadastrada da bandeira vermelha
  const category = rf.reasonCategory

  if (category === 'EXTREME_WEATHER') {
    // Reavaliação de clima extremo:
    // Critérios regulamentares de segurança:
    // Limites de suspensão: lâmina d'água >= 3.2mm ou intensidade de chuva >= 90% (impraticável)
    // Limite seguro para retomar sob pneus de chuva/intermediários: lâmina < 3.0mm E chuva < 85%
    const weather = options?.simulatedWeather ||
      state.weatherState || {
        condition: 'SECO',
        rainIntensityPct: 0,
        trackWaterDepthMm: 0,
      }

    details.weatherIntensityPct = weather.rainIntensityPct
    details.waterDepthMm = weather.trackWaterDepthMm
    details.weatherCondition = weather.condition

    const isStillExtremeWet = weather.trackWaterDepthMm >= 3.2 || weather.rainIntensityPct >= 90

    if (isStillExtremeWet) {
      verdict = 'TRACK_STILL_UNSAFE'
      newCondition = 'UNSAFE'
      isAuthorized = false
      reason = `Condições meteorológicas extremas persistem (lâmina ${weather.trackWaterDepthMm.toFixed(1)}mm, chuva ${weather.rainIntensityPct.toFixed(0)}%). Pista impraticável por aquaplanagem; retomada proibida.`
    } else {
      // Chuva e lâmina diminuíram para níveis onde a prova pode ser retomada com segurança
      verdict = 'WEATHER_COMPATIBLE_SAFE'
      newCondition = 'SAFE'
      isAuthorized = true
      reason = `Melhoria meteorológica confirmada pela Direção de Prova: lâmina d'água reduziu para ${weather.trackWaterDepthMm.toFixed(1)}mm e chuva para ${weather.rainIntensityPct.toFixed(0)}%. Pista liberada para procedimento de relargada.`
    }
  } else if (category === 'SEVERE_ACCIDENT' || category === 'TRACK_BLOCKED') {
    // RF-RELEASE-FIX: Reavaliação de acidente grave ou pista bloqueada.
    // Incidente que bloqueia a pista deve ser resolvido por tempo de trabalho dos fiscais
    // (configuração centralizada: referência 15–20 min de tempo simulado),
    // NUNCA exigindo 'resolvedLap <= rf.lap' (condição inalcançável quando rf.lap é a volta do toque).
    const REGULATORY_ACCIDENT_CLEARANCE_MINUTES = 15

    let allIncidentsResolved = false

    if (options?.incidentResolutionOverride !== undefined) {
      allIncidentsResolved = options.incidentResolutionOverride
    } else if (options?.physicalObstructionCleared !== undefined) {
      allIncidentsResolved = options.physicalObstructionCleared
    } else {
      // Liberação regulamentar por tempo decorrido de intervenção dos comissários
      allIncidentsResolved = newElapsed >= REGULATORY_ACCIDENT_CLEARANCE_MINUTES
    }

    details.incidentResolved = allIncidentsResolved
    details.barrierRepaired = allIncidentsResolved
    details.trackCleared = allIncidentsResolved

    if (!allIncidentsResolved) {
      verdict = 'TRACK_STILL_UNSAFE'
      newCondition = 'UNSAFE'
      isAuthorized = false
      reason =
        category === 'TRACK_BLOCKED'
          ? `Trabalho de remoção de destroços e monopostos em andamento no traçado. Pista permanece bloqueada (${newElapsed} min de suspensão decorridos); relargada impedida.`
          : `Reparo da barreira de proteção e remoção de segurança ainda em execução (${newElapsed} min decorridos). Condição insegura mantida.`
    } else {
      verdict = 'INCIDENT_RESOLVED_SAFE'
      newCondition = 'SAFE'
      isAuthorized = true
      reason =
        category === 'TRACK_BLOCKED'
          ? `Destroços e veículos removidos com sucesso pelos fiscais de pista. Traçado totalmente liberado e seguro para relargada.`
          : `Barreira de proteção reparada e inspeção de pista concluída com homologação da Direção de Prova. Pista liberada para relargada.`
    }
  } else {
    // Outras categorias (e.g. FACILITY_FAILURE)
    const isFixed = Boolean(
      options?.physicalObstructionCleared ||
      options?.incidentResolutionOverride ||
      newElapsed >= 20,
    )
    details.trackCleared = isFixed
    if (!isFixed) {
      verdict = 'TRACK_STILL_UNSAFE'
      newCondition = 'UNSAFE'
      isAuthorized = false
      reason = `Falha estrutural/instalação sob reparo pelos comissários (${newElapsed} min decorridos). Pista ainda insegura.`
    } else {
      verdict = 'INCIDENT_RESOLVED_SAFE'
      newCondition = 'SAFE'
      isAuthorized = true
      reason = `Sistemas e instalações da pista restaurados com segurança. Pista liberada para relargada.`
    }
  }

  // 3. Montar o registro canônico de reavaliação
  const recordId = `reeval_${rf.id}_${(rf.reevaluationsHistory?.length || 0) + 1}_${Date.now()}`
  const record: import('./raceIncidentModel').RedFlagReevaluationRecord = {
    id: recordId,
    redFlagId: rf.id,
    evaluatedAt: new Date().toISOString(),
    elapsedSuspensionMinutes: newElapsed,
    verdict,
    previousTrackCondition: previousCondition,
    newTrackCondition: newCondition,
    isAuthorizedToResume: isAuthorized,
    reason,
    category,
    details,
  }

  // 4. Atualizar o RedFlagState sem alterar nenhum dado esportivo
  const updatedHistoryRecords = [...(rf.reevaluationsHistory || []), record]
  const updatedRf: import('./raceIncidentModel').RedFlagState = {
    ...rf,
    trackCondition: newCondition,
    suspensionElapsedMinutes: newElapsed,
    reevaluationsHistory: updatedHistoryRecords,
    lastReevaluation: record,
    ...(options?.physicalObstructionCleared !== undefined
      ? { physicalObstructionCleared: options.physicalObstructionCleared }
      : {}),
  }

  const updatedHistory = (state.redFlagsHistory || []).map((h) => (h.id === rf.id ? updatedRf : h))
  if (!updatedHistory.some((h) => h.id === rf.id)) {
    updatedHistory.push(updatedRf)
  }

  // Mensagem no rádio da Direção de Prova
  const newRadio = [...state.radioMessages]
  newRadio.push({
    id: `rad_${recordId}`,
    lap: rf.lap,
    channel: 'race_control',
    speaker: 'SYSTEM',
    text: `DIREÇÃO DE PROVA: Reavaliação da Pista (${newElapsed} min) — ${reason}`,
    severity: isAuthorized ? 'info' : 'warn',
    timestamp: new Date().toISOString(),
  })

  // Se havia neutralização ativa de bandeira vermelha, sincronizar os detalhes do red flag nela
  let updatedActiveNeutralization = state.activeNeutralization
  if (updatedActiveNeutralization && updatedActiveNeutralization.type === 'RED_FLAG') {
    updatedActiveNeutralization = {
      ...updatedActiveNeutralization,
      redFlagDetails: updatedRf,
    }
  }

  const nextState: InteractiveRaceSessionState = {
    ...state,
    activeRedFlag: updatedRf,
    redFlagsHistory: updatedHistory,
    activeNeutralization: updatedActiveNeutralization,
    radioMessages: newRadio,
  }

  return {
    state: nextState,
    record,
    canResume: isAuthorized,
  }
}
