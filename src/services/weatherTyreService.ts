/**
 * APEX GP Manager 2.0 — WEATHER-TYRE-02 Service
 *
 * Módulo canônico de climatologia coerente, física de água na pista e matriz de adequação de pneus.
 * Atende aos requisitos WT2-01..30:
 * - rain_probability canônica por circuito (0% a 55%)
 * - Sorteio de sessão coerente (willRain) e eventos meteorológicos com inércia (WeatherEvent)
 * - Estados canônicos de precipitação: DRY, DRIZZLE, LIGHT_RAIN, MODERATE_RAIN, HEAVY_RAIN
 * - trackWaterLevel normalizado 0.0 -> 1.0 (Seca, Úmida, Molhada Leve, Molhada, Crítica/Aquaplanagem)
 * - Secagem gradual dependente de temperatura, drenagem e tráfego
 * - evaluateTyreWeatherCompatibility(...) contínuo e determinístico
 * - Aquaplanagem e escalada de incidentes coerentes
 */

export type CanonicalPrecipitationState =
  | 'DRY'
  | 'DRIZZLE'
  | 'LIGHT_RAIN'
  | 'MODERATE_RAIN'
  | 'HEAVY_RAIN'

export type CanonicalTrackWaterCondition =
  | 'SECA'
  | 'UMIDA'
  | 'MOLHADA_LEVE'
  | 'MOLHADA'
  | 'MUITO_MOLHADA'

export interface WeatherEvent {
  id: string
  startLap: number
  durationLaps: number
  peakIntensityPct: number // 10 a 100%
  rampUpLaps: number
  peakDurationLaps: number
  rampDownLaps: number
}

export interface TyreWeatherCompatibilityResult {
  gripMultiplier: number // 0.1 a 1.0
  lapTimePenalty: number // segundos adicionais por volta
  incidentRiskMultiplier: number // multiplicador de risco de erro
  aquaplaningRisk: number // 0.0 a 1.0
  overheatingFactor: number // 1.0 = normal, 2.0+ = superaquecimento
  degradationMultiplier: number // multiplicador de taxa de desgaste
  fitnessLabel:
    | 'IDEAL'
    | 'ACEITAVEL'
    | 'ARRISCADO'
    | 'CRITICO'
    | 'EXTREMAMENTE_CRITICO'
    | 'RUIM'
    | 'MUITO_RUIM'
}

/**
 * Tabela canônica de probabilidade de chuva por circuito (0% a 100%).
 * Circuitos 0% nunca geram chuva (Bahrain, Jeddah, Lusail, Yas Marina, Las Vegas).
 */
export const CIRCUIT_RAIN_PROBABILITY_TABLE: Record<string, number> = {
  // 0% — Desérticos / nunca chove no APEX
  'CIR-0004': 0, // Bahrain International Circuit
  'CIR-0005': 0, // Jeddah Corniche Circuit
  'CIR-0022': 0, // Las Vegas Strip Circuit
  'CIR-0023': 0, // Lusail International Circuit
  'CIR-0024': 0, // Yas Marina Circuit

  // Circuitos de maior probabilidade calibrados
  'CIR-0013': 55, // Spa-Francorchamps (55%)
  'CIR-0028': 50, // Sepang (50%)
  'CIR-0003': 45, // Suzuka (45%)
  'CIR-0021': 42, // Interlagos (42%)
  'CIR-0018': 40, // Singapura (Marina Bay) (40%)
  'CIR-0012': 38, // Silverstone (38%)
  'CIR-0015': 32, // Zandvoort (32%)
  'CIR-0007': 30, // Montreal (Gilles Villeneuve) (30%)
  'CIR-0029': 30, // Nürburgring (30%)
  'CIR-0025': 28, // Imola (Enzo e Dino Ferrari) (28%)

  // Faixa 25-30%
  'CIR-0001': 28, // Albert Park (Melbourne)
  'CIR-0039': 25, // Fuji Speedway

  // Faixa 15-25%
  'CIR-0014': 18, // Hungaroring
  'CIR-0019': 20, // COTA (Austin)
  'CIR-0026': 22, // Portimão (Algarve)
  'CIR-0027': 20, // Istanbul Park
  'CIR-0030': 24, // Hockenheimring
  'CIR-0011': 22, // Red Bull Ring
  'CIR-0032': 20, // Magny-Cours

  // Faixa 5-15%
  'CIR-0002': 15, // Shanghai
  'CIR-0006': 12, // Miami
  'CIR-0008': 14, // Monaco
  'CIR-0009': 10, // Barcelona-Catalunya
  'CIR-0010': 12, // Madring
  'CIR-0016': 12, // Monza
  'CIR-0017': 8, // Baku
  'CIR-0020': 10, // Hermanos Rodríguez (México)
  'CIR-0031': 8, // Paul Ricard

  // Demais circuitos (valores conservadores coerentes)
  'CIR-0033': 15, // Adelaide
  'CIR-0034': 18, // Estoril
  'CIR-0035': 16, // Kyalami
  'CIR-0036': 12, // Jerez
  'CIR-0037': 18, // Mugello
  'CIR-0038': 15, // Indianapolis
  'CIR-0040': 14, // Jacarepaguá
  'CIR-0041': 14, // Brasília
  'CIR-0042': 14, // Goiânia
  'CIR-0043': 12, // Sochi
}

/**
 * Obtém a probabilidade canônica de chuva de um circuito (0% a 100%).
 */
export function getCircuitRainProbability(circuitIdOrName?: string): number {
  if (!circuitIdOrName) return 15
  const norm = circuitIdOrName.trim().toUpperCase()

  // Procura por ID direto
  if (CIRCUIT_RAIN_PROBABILITY_TABLE[norm] !== undefined) {
    return CIRCUIT_RAIN_PROBABILITY_TABLE[norm]
  }

  // Procura por nomes emblemáticos
  if (
    norm.includes('BAHRAIN') ||
    norm.includes('SAKHIR') ||
    norm.includes('JEDDAH') ||
    norm.includes('LUSAIL') ||
    norm.includes('YAS MARINA') ||
    norm.includes('LAS VEGAS')
  ) {
    return 0
  }
  if (norm.includes('SPA') || norm.includes('FRANCORCHAMPS')) return 55
  if (norm.includes('SEPANG') || norm.includes('MALASIA')) return 50
  if (norm.includes('SUZUKA')) return 45
  if (norm.includes('INTERLAGOS') || norm.includes('SAO PAULO')) return 42
  if (norm.includes('SINGAPUR') || norm.includes('MARINA BAY')) return 40
  if (norm.includes('SILVERSTONE')) return 38
  if (norm.includes('ZANDVOORT')) return 32
  if (norm.includes('MONTREAL') || norm.includes('VILLENEUVE')) return 30
  if (norm.includes('NURBURGRING')) return 30
  if (norm.includes('IMOLA')) return 28
  if (norm.includes('ALBERT PARK') || norm.includes('MELBOURNE')) return 28
  if (norm.includes('FUJI')) return 25
  if (norm.includes('HOCKENHEIM')) return 24
  if (norm.includes('PORTIMAO') || norm.includes('ALGARVE')) return 22
  if (norm.includes('RED BULL RING') || norm.includes('SPIELBERG')) return 22
  if (norm.includes('COTA') || norm.includes('AUSTIN')) return 20
  if (norm.includes('ISTANBUL')) return 20
  if (norm.includes('HUNGARORING')) return 18
  if (norm.includes('MONACO')) return 14
  if (norm.includes('MONZA')) return 12
  if (norm.includes('MIAMI')) return 12
  if (norm.includes('BARCELONA') || norm.includes('CATALUNYA')) return 10
  if (norm.includes('MEXICO') || norm.includes('RODRIGUEZ')) return 10
  if (norm.includes('BAKU')) return 8
  if (norm.includes('PAUL RICARD') || norm.includes('LE CASTELLET')) return 8

  // Fallback padrão conservador
  return 15
}

/**
 * Cria gerador pseudoaleatório determinístico LCG/Mulberry32 para um seed.
 */
function createDeterministicRng(seed: string): () => number {
  let h = 0x811c9dc5
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 0x01000193)
  }
  return () => {
    h = Math.imul(h ^ (h >>> 15), 0x735a2d97)
    h = Math.imul(h ^ (h >>> 15), 0xcaf649a9)
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296
  }
}

/**
 * Sorteia se a sessão terá chuva com base estrita na rain_probability do circuito.
 * Para circuitos 0%, SEMPRE retorna false.
 */
export function evaluateSessionWillRain(circuitIdOrName: string, seed: string): boolean {
  const prob = getCircuitRainProbability(circuitIdOrName)
  if (prob <= 0) return false
  if (prob >= 100) return true

  const rng = createDeterministicRng(`SESSION_RAIN_CHECK_${seed}_${circuitIdOrName}`)
  const roll = rng() * 100
  return roll < prob
}

/**
 * Gera os eventos meteorológicos da sessão (WeatherEvent) respeitando:
 * - 0% nunca gera eventos
 * - 0 ou 1 evento é o mais comum, 2 ocasional, 3+ raro
 * - Duração mínima e formato contínuo: rampUp -> peak -> rampDown
 */
export function generateSessionWeatherEvents(
  circuitIdOrName: string,
  totalLaps: number,
  seed: string,
  forcedBaseCondition?: 'SECO' | 'NUBLADO' | 'CHUVA_LEVE' | 'CHUVA_MODERADA' | 'CHUVA_FORTE',
): WeatherEvent[] {
  const prob = getCircuitRainProbability(circuitIdOrName)
  if (
    prob <= 0 &&
    (!forcedBaseCondition || forcedBaseCondition === 'SECO' || forcedBaseCondition === 'NUBLADO')
  ) {
    return []
  }

  const willRain =
    forcedBaseCondition?.startsWith('CHUVA') || evaluateSessionWillRain(circuitIdOrName, seed)

  if (!willRain) return []

  const rng = createDeterministicRng(`WEATHER_EVENTS_${seed}_${circuitIdOrName}`)
  const events: WeatherEvent[] = []

  // Quantidade de eventos: 0 ou 1 (70%), 2 (25%), 3 (5%)
  const countRoll = rng()
  const eventCount = countRoll < 0.7 ? 1 : countRoll < 0.95 ? 2 : 3

  let currentLapPointer = forcedBaseCondition?.startsWith('CHUVA')
    ? 1
    : Math.max(3, Math.floor(totalLaps * 0.15 * rng()))

  for (let i = 0; i < eventCount; i++) {
    if (currentLapPointer >= totalLaps) break

    // Duração do evento (mínimo de 6 voltas para evitar liga/desliga relâmpago)
    const minDuration = 6
    const maxDuration = Math.max(minDuration, Math.floor(totalLaps * 0.45))
    const duration = minDuration + Math.floor(rng() * (maxDuration - minDuration))

    // Intensidade de pico
    let peakIntensity: number
    if (forcedBaseCondition === 'CHUVA_FORTE') {
      peakIntensity = 75 + Math.floor(rng() * 25)
    } else if (forcedBaseCondition === 'CHUVA_MODERADA') {
      peakIntensity = 45 + Math.floor(rng() * 25)
    } else if (forcedBaseCondition === 'CHUVA_LEVE') {
      peakIntensity = 25 + Math.floor(rng() * 20)
    } else {
      // Sorteio dinâmico
      const intensityRoll = rng()
      peakIntensity =
        intensityRoll < 0.4
          ? 30 + Math.floor(rng() * 20)
          : intensityRoll < 0.8
            ? 55 + Math.floor(rng() * 25)
            : 85 + Math.floor(rng() * 15)
    }

    const rampUp = Math.max(2, Math.floor(duration * 0.3))
    const rampDown = Math.max(2, Math.floor(duration * 0.3))
    const peakDuration = Math.max(1, duration - rampUp - rampDown)

    events.push({
      id: `evt_w_${i + 1}`,
      startLap: currentLapPointer,
      durationLaps: rampUp + peakDuration + rampDown,
      peakIntensityPct: peakIntensity,
      rampUpLaps: rampUp,
      peakDurationLaps: peakDuration,
      rampDownLaps: rampDown,
    })

    // Intervalo até próximo evento (mínimo de 8 voltas sem chuva entre pancadas)
    currentLapPointer += duration + 8 + Math.floor(rng() * 12)
  }

  return events
}

/**
 * Converte intensidade percentual (0..100) no estado canônico de precipitação.
 */
export function mapIntensityToPrecipitationState(
  intensityPct: number,
): CanonicalPrecipitationState {
  if (intensityPct <= 2) return 'DRY'
  if (intensityPct <= 15) return 'DRIZZLE'
  if (intensityPct <= 40) return 'LIGHT_RAIN'
  if (intensityPct <= 70) return 'MODERATE_RAIN'
  return 'HEAVY_RAIN'
}

/**
 * Converte trackWaterLevel (0.0..1.0) na condição descritiva canônica da pista.
 */
export function mapWaterLevelToCondition(waterLevel: number): CanonicalTrackWaterCondition {
  if (waterLevel < 0.05) return 'SECA'
  if (waterLevel < 0.2) return 'UMIDA'
  if (waterLevel < 0.45) return 'MOLHADA_LEVE'
  if (waterLevel < 0.7) return 'MOLHADA'
  return 'MUITO_MOLHADA'
}

export interface SimulationLapWeatherState {
  lap: number
  precipitationState: CanonicalPrecipitationState
  precipitationIntensityPct: number
  trackWaterLevel: number // normalizado 0.0 -> 1.0
  trackWaterDepthMm: number // milímetros físicos derivados para compatibilidade (0..6mm)
  trackTempC: number
  airTempC: number
  drainageRate: number
  dryLineFormationPct: number
}

/**
 * Simula a evolução física de clima e pista para todas as voltas da sessão.
 * Garante:
 * - Continuidade e inércia meteorológica
 * - Acúmulo gradual de água
 * - Secagem progressiva após a chuva cessar
 * - Circuitos com 0% permanecem 100% secos
 */
export function computeSessionWeatherSimulation(
  circuitIdOrName: string,
  totalLaps: number,
  seed: string,
  forcedBaseCondition?: 'SECO' | 'NUBLADO' | 'CHUVA_LEVE' | 'CHUVA_MODERADA' | 'CHUVA_FORTE',
): (lap: number) => SimulationLapWeatherState {
  const prob = getCircuitRainProbability(circuitIdOrName)
  const isZeroRain =
    prob === 0 &&
    (!forcedBaseCondition || forcedBaseCondition === 'SECO' || forcedBaseCondition === 'NUBLADO')

  if (isZeroRain) {
    // Retorna estado permanentemente seco
    return (lap: number) => ({
      lap,
      precipitationState: 'DRY',
      precipitationIntensityPct: 0,
      trackWaterLevel: 0,
      trackWaterDepthMm: 0,
      trackTempC: 35,
      airTempC: 25,
      drainageRate: 0.5,
      dryLineFormationPct: 100,
    })
  }

  const events = generateSessionWeatherEvents(circuitIdOrName, totalLaps, seed, forcedBaseCondition)

  // Curva de intensidade calculada por eventos
  const rawIntensityCurve: number[] = new Array(totalLaps).fill(0)
  for (const evt of events) {
    for (let offset = 0; offset < evt.durationLaps; offset++) {
      const currentLap = evt.startLap + offset
      if (currentLap < 1 || currentLap > totalLaps) continue

      let curInt = 0
      if (offset < evt.rampUpLaps) {
        // Ramp up suave
        const p = (offset + 1) / Math.max(1, evt.rampUpLaps)
        curInt = evt.peakIntensityPct * p
      } else if (offset < evt.rampUpLaps + evt.peakDurationLaps) {
        // Pico
        curInt = evt.peakIntensityPct
      } else {
        // Ramp down suave
        const p =
          1 - (offset - evt.rampUpLaps - evt.peakDurationLaps + 1) / Math.max(1, evt.rampDownLaps)
        curInt = Math.max(0, evt.peakIntensityPct * p)
      }
      rawIntensityCurve[currentLap - 1] = Math.max(rawIntensityCurve[currentLap - 1], curInt)
    }
  }

  // Suavização com inércia para evitar saltos descontinuos
  const smoothedIntensityCurve: number[] = []
  let prevInt = rawIntensityCurve[0] || 0
  smoothedIntensityCurve.push(prevInt)
  const maxStepDelta = 14.0 // Máxima variação de % por volta

  for (let l = 1; l < totalLaps; l++) {
    const target = rawIntensityCurve[l] || 0
    const diff = target - prevInt
    if (Math.abs(diff) > maxStepDelta) {
      prevInt += Math.sign(diff) * maxStepDelta
    } else {
      prevInt = target
    }
    smoothedIntensityCurve.push(Math.round(Math.max(0, Math.min(100, prevInt)) * 10) / 10)
  }

  // Simulação física de acúmulo e secagem do asfalto
  let currentWaterLevel =
    forcedBaseCondition === 'CHUVA_FORTE'
      ? 0.65
      : forcedBaseCondition === 'CHUVA_MODERADA'
        ? 0.35
        : forcedBaseCondition === 'CHUVA_LEVE'
          ? 0.15
          : 0.0
  let airTemp = 23
  let trackTemp = currentWaterLevel > 0.05 ? 26 : 34

  const baselineDrainage = 0.045 // Capacidade natural de escoamento do asfalto por volta (em trackWaterLevel)
  const trafficDrying = 0.025 // Dispersão adicional por tráfego de carros

  const states: SimulationLapWeatherState[] = []

  for (let l = 1; l <= totalLaps; l++) {
    const rainInt = smoothedIntensityCurve[l - 1] || 0

    if (rainInt > 2) {
      // Precipitação ativa: água acumula proporcionalmente à intensidade
      const rainInput = (rainInt / 100) * 0.14
      currentWaterLevel = Math.min(1.0, currentWaterLevel + rainInput - baselineDrainage * 0.4)
      trackTemp = Math.max(19, trackTemp - 0.35)
      airTemp = Math.max(18, airTemp - 0.15)
    } else {
      // Sem chuva: secagem gradual dependente de temperatura, drenagem e tráfego
      const evaporationFactor = (trackTemp / 35) * 0.02
      const totalDryingRate = baselineDrainage + trafficDrying + evaporationFactor
      currentWaterLevel = Math.max(0.0, currentWaterLevel - totalDryingRate)
      trackTemp = Math.min(36, trackTemp + (currentWaterLevel < 0.1 ? 0.5 : 0.2))
      airTemp = Math.min(26, airTemp + 0.1)
    }

    currentWaterLevel = Math.round(currentWaterLevel * 1000) / 1000
    const waterDepthMm = Math.round(currentWaterLevel * 5.0 * 100) / 100

    let dryLinePct = 0
    if (currentWaterLevel <= 0.03) {
      dryLinePct = 100
    } else if (currentWaterLevel < 0.25 && rainInt < 5) {
      dryLinePct = Math.round(Math.min(100, (1 - currentWaterLevel / 0.25) * 100))
    } else {
      dryLinePct = Math.round(Math.max(0, (1 - currentWaterLevel / 0.7) * 20))
    }

    states.push({
      lap: l,
      precipitationState: mapIntensityToPrecipitationState(rainInt),
      precipitationIntensityPct: rainInt,
      trackWaterLevel: currentWaterLevel,
      trackWaterDepthMm: waterDepthMm,
      trackTempC: Math.round(trackTemp * 10) / 10,
      airTempC: Math.round(airTemp * 10) / 10,
      drainageRate: Math.round((baselineDrainage + trafficDrying) * 100) / 100,
      dryLineFormationPct: dryLinePct,
    })
  }

  return (lap: number) => {
    const idx = Math.max(0, Math.min(totalLaps - 1, lap - 1))
    return states[idx] || states[0]
  }
}

/**
 * MATRIZ CENTRAL DE ADEQUAÇÃO: evaluateTyreWeatherCompatibility(...)
 *
 * Avalia continuamente e sem saltos arbitrários a interação entre:
 * - Composto do pneu (Slick, Intermediate, Wet)
 * - Nível de água acumulada na pista (trackWaterLevel 0.0..1.0)
 * - Intensidade da precipitação (0..100%)
 * - Habilidade do piloto na chuva (driverWetSkill 0..100)
 * - Temperatura da pista e tração do carro
 */
export function evaluateTyreWeatherCompatibility(params: {
  tyreCompound: string
  precipitationIntensity: number // 0..100
  trackWaterLevel: number // 0.0..1.0
  trackTemperature?: number
  driverWetSkill?: number // 0..100 (atributo canônico wetWeather)
  carGrip?: number // 50..100
  speedContext?: number
}): TyreWeatherCompatibilityResult {
  const {
    tyreCompound,
    trackWaterLevel,
    precipitationIntensity,
    driverWetSkill = 75,
    carGrip = 80,
  } = params

  const isSlick =
    tyreCompound === 'SOFT' ||
    tyreCompound === 'MEDIUM' ||
    tyreCompound === 'HARD' ||
    tyreCompound === 'SUPERSOFT' ||
    tyreCompound === 'HYPERSOFT' ||
    tyreCompound === 'ULTRASOFT'
  const isInter = tyreCompound === 'INTERMEDIATE'
  const isWet = tyreCompound === 'WET'

  // Habilidade do piloto modula atenuação de erro e tempo
  // Piloto experiente (90+) reduz penalidade de tempo e risco em até 30%
  // Mas NUNCA anula pneu errado: fator mínimo de proteção = 0.70
  const skillFactor = Math.max(0.7, Math.min(1.3, 1.4 - (driverWetSkill / 100) * 0.7))
  const carTractionFactor = Math.max(0.85, Math.min(1.15, 1.25 - (carGrip / 100) * 0.35))

  // 1. SLICK
  if (isSlick) {
    if (trackWaterLevel < 0.05 && precipitationIntensity < 5) {
      // Seco: IDEAL
      return {
        gripMultiplier: 1.0,
        lapTimePenalty: 0.0,
        incidentRiskMultiplier: 1.0,
        aquaplaningRisk: 0.0,
        overheatingFactor: 1.0,
        degradationMultiplier: 1.0,
        fitnessLabel: 'IDEAL',
      }
    }
    if (trackWaterLevel < 0.2 && precipitationIntensity < 20) {
      // Úmido: ARRISCADO
      const pWater = trackWaterLevel / 0.2
      const lapPen = (0.8 + pWater * 1.8) * skillFactor
      const risk = (1.2 + pWater * 0.8) * skillFactor
      return {
        gripMultiplier: Math.max(0.75, 1.0 - pWater * 0.25),
        lapTimePenalty: Math.round(lapPen * 100) / 100,
        incidentRiskMultiplier: Math.round(risk * 100) / 100,
        aquaplaningRisk: 0.05 * pWater,
        overheatingFactor: 0.9,
        degradationMultiplier: 1.4,
        fitnessLabel: 'ARRISCADO',
      }
    }
    if (trackWaterLevel < 0.45 || precipitationIntensity < 45) {
      // Chuva fraca / molhado leve: MUITO ARRISCADO / PERDA FORTE
      const pWater = (trackWaterLevel - 0.2) / 0.25
      const lapPen = (2.6 + pWater * 3.4) * skillFactor
      const risk = (2.0 + pWater * 1.5) * skillFactor
      const aqua = 0.15 + pWater * 0.3
      return {
        gripMultiplier: Math.max(0.45, 0.75 - pWater * 0.3),
        lapTimePenalty: Math.round(lapPen * 100) / 100,
        incidentRiskMultiplier: Math.round(risk * 100) / 100,
        aquaplaningRisk: Math.round(aqua * 100) / 100,
        overheatingFactor: 0.7,
        degradationMultiplier: 1.8,
        fitnessLabel: 'CRITICO',
      }
    }
    if (trackWaterLevel < 0.7 || precipitationIntensity < 75) {
      // Chuva moderada: CRÍTICO
      const lapPen = (6.0 + (trackWaterLevel - 0.45) * 5.0) * skillFactor
      const risk = (3.5 + trackWaterLevel * 2.0) * skillFactor
      const aqua = 0.5 + (trackWaterLevel - 0.45) * 0.4
      return {
        gripMultiplier: 0.35,
        lapTimePenalty: Math.round(lapPen * 100) / 100,
        incidentRiskMultiplier: Math.round(risk * 100) / 100,
        aquaplaningRisk: Math.round(Math.min(0.9, aqua) * 100) / 100,
        overheatingFactor: 0.5,
        degradationMultiplier: 2.2,
        fitnessLabel: 'CRITICO',
      }
    }
    // Chuva forte / muita água (>= 0.70): EXTREMAMENTE CRÍTICO
    const lapPen = (9.0 + trackWaterLevel * 3.0) * skillFactor
    const risk = (5.5 + trackWaterLevel * 2.5) * skillFactor
    return {
      gripMultiplier: 0.2,
      lapTimePenalty: Math.round(lapPen * 100) / 100,
      incidentRiskMultiplier: Math.round(risk * 100) / 100,
      aquaplaningRisk: 0.95,
      overheatingFactor: 0.4,
      degradationMultiplier: 2.8,
      fitnessLabel: 'EXTREMAMENTE_CRITICO',
    }
  }

  // 2. INTERMEDIATE
  if (isInter) {
    if (trackWaterLevel < 0.05 && precipitationIntensity < 5) {
      // Seco: RUIM (Superaquecimento e destruição rápida do pneu)
      const lapPen = 3.5 * carTractionFactor
      return {
        gripMultiplier: 0.85,
        lapTimePenalty: Math.round(lapPen * 100) / 100,
        incidentRiskMultiplier: 1.3,
        aquaplaningRisk: 0.0,
        overheatingFactor: 2.4,
        degradationMultiplier: 2.5,
        fitnessLabel: 'RUIM',
      }
    }
    if (trackWaterLevel < 0.2) {
      // Úmido: IDEAL
      return {
        gripMultiplier: 0.98,
        lapTimePenalty: 0.0,
        incidentRiskMultiplier: 0.95 * skillFactor,
        aquaplaningRisk: 0.0,
        overheatingFactor: 1.2,
        degradationMultiplier: 1.2,
        fitnessLabel: 'IDEAL',
      }
    }
    if (trackWaterLevel < 0.45) {
      // Chuva fraca / molhado leve: IDEAL
      return {
        gripMultiplier: 1.0,
        lapTimePenalty: 0.0,
        incidentRiskMultiplier: 0.9 * skillFactor,
        aquaplaningRisk: 0.02,
        overheatingFactor: 1.0,
        degradationMultiplier: 1.0,
        fitnessLabel: 'IDEAL',
      }
    }
    if (trackWaterLevel < 0.7) {
      // Chuva moderada: IDEAL / ACEITÁVEL
      const pen = (trackWaterLevel - 0.45) * 2.0 * skillFactor
      return {
        gripMultiplier: 0.95,
        lapTimePenalty: Math.round(pen * 100) / 100,
        incidentRiskMultiplier: 1.05 * skillFactor,
        aquaplaningRisk: 0.15 * ((trackWaterLevel - 0.45) / 0.25),
        overheatingFactor: 0.9,
        degradationMultiplier: 1.1,
        fitnessLabel: 'IDEAL',
      }
    }
    // Chuva forte / lâmina crítica (>= 0.70): ARRISCADO (Começa a aquaplanar)
    const excess = (trackWaterLevel - 0.7) / 0.3
    const lapPen = (2.5 + excess * 2.5) * skillFactor
    const risk = (2.2 + excess * 1.5) * skillFactor
    const aqua = 0.45 + excess * 0.35
    return {
      gripMultiplier: 0.65,
      lapTimePenalty: Math.round(lapPen * 100) / 100,
      incidentRiskMultiplier: Math.round(risk * 100) / 100,
      aquaplaningRisk: Math.round(aqua * 100) / 100,
      overheatingFactor: 0.7,
      degradationMultiplier: 1.5,
      fitnessLabel: 'ARRISCADO',
    }
  }

  // 3. WET
  if (isWet) {
    if (trackWaterLevel < 0.05 && precipitationIntensity < 5) {
      // Seco: MUITO RUIM (Destruição rápida, superaquecimento gravíssimo, muito lento)
      return {
        gripMultiplier: 0.7,
        lapTimePenalty: 6.2,
        incidentRiskMultiplier: 1.8,
        aquaplaningRisk: 0.0,
        overheatingFactor: 3.2,
        degradationMultiplier: 3.2,
        fitnessLabel: 'MUITO_RUIM',
      }
    }
    if (trackWaterLevel < 0.2) {
      // Úmido: RUIM
      return {
        gripMultiplier: 0.85,
        lapTimePenalty: 3.5,
        incidentRiskMultiplier: 1.2,
        overheatingFactor: 2.2,
        aquaplaningRisk: 0.0,
        degradationMultiplier: 2.2,
        fitnessLabel: 'RUIM',
      }
    }
    if (trackWaterLevel < 0.45) {
      // Chuva fraca: ACEITÁVEL (Seguro, porém mais lento que Inter)
      return {
        gripMultiplier: 0.92,
        lapTimePenalty: 1.6,
        incidentRiskMultiplier: 0.85 * skillFactor,
        aquaplaningRisk: 0.0,
        overheatingFactor: 1.5,
        degradationMultiplier: 1.4,
        fitnessLabel: 'ACEITAVEL',
      }
    }
    if (trackWaterLevel < 0.7) {
      // Chuva moderada: ACEITÁVEL / IDEAL
      return {
        gripMultiplier: 0.97,
        lapTimePenalty: 0.6,
        incidentRiskMultiplier: 0.8 * skillFactor,
        aquaplaningRisk: 0.02,
        overheatingFactor: 1.1,
        degradationMultiplier: 1.0,
        fitnessLabel: 'IDEAL',
      }
    }
    // Chuva forte / muita água (>= 0.70): IDEAL
    return {
      gripMultiplier: 1.0,
      lapTimePenalty: 0.0,
      incidentRiskMultiplier: 0.75 * skillFactor,
      aquaplaningRisk: 0.08,
      overheatingFactor: 0.9,
      degradationMultiplier: 0.8,
      fitnessLabel: 'IDEAL',
    }
  }

  // Padrão genérico
  return {
    gripMultiplier: 1.0,
    lapTimePenalty: 0.0,
    incidentRiskMultiplier: 1.0,
    aquaplaningRisk: 0.0,
    overheatingFactor: 1.0,
    degradationMultiplier: 1.0,
    fitnessLabel: 'IDEAL',
  }
}
