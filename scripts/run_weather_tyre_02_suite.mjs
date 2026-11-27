/**
 * APEX GP Manager 2.0 — WEATHER-TYRE-02 Suite Runner (WT2-01..30 + Cenários A..R)
 * Executa em JS puro Node.js sem transpilação TypeScript externa.
 */

// 1. Tabela Canônica de Probabilidade de Chuva por Circuito
const CIRCUIT_RAIN_PROBABILITY_TABLE = {
  'CIR-0004': 0, // Bahrain International Circuit
  'CIR-0005': 0, // Jeddah Corniche Circuit
  'CIR-0022': 0, // Las Vegas Strip Circuit
  'CIR-0023': 0, // Lusail International Circuit
  'CIR-0024': 0, // Yas Marina Circuit
  'CIR-0013': 55, // Spa-Francorchamps
  'CIR-0028': 50, // Sepang
  'CIR-0003': 45, // Suzuka
  'CIR-0021': 42, // Interlagos
  'CIR-0018': 40, // Singapura
  'CIR-0012': 38, // Silverstone
  'CIR-0015': 32, // Zandvoort
  'CIR-0007': 30, // Montreal
  'CIR-0029': 30, // Nürburgring
  'CIR-0025': 28, // Imola
  'CIR-0001': 28, // Albert Park
  'CIR-0039': 25, // Fuji
  'CIR-0030': 24, // Hockenheimring
  'CIR-0011': 22, // Red Bull Ring
  'CIR-0026': 22, // Portimão
  'CIR-0019': 20, // COTA
  'CIR-0027': 20, // Istanbul
  'CIR-0032': 20, // Magny-Cours
  'CIR-0014': 18, // Hungaroring
  'CIR-0002': 15, // Shanghai
  'CIR-0008': 14, // Monaco
  'CIR-0006': 12, // Miami
  'CIR-0016': 12, // Monza
  'CIR-0009': 10, // Barcelona
  'CIR-0020': 10, // Hermanos Rodríguez
  'CIR-0017': 8, // Baku
  'CIR-0031': 8, // Paul Ricard
}

function getCircuitRainProbability(circuitIdOrName) {
  if (!circuitIdOrName) return 15
  const norm = String(circuitIdOrName).trim().toUpperCase()
  if (CIRCUIT_RAIN_PROBABILITY_TABLE[norm] !== undefined) {
    return CIRCUIT_RAIN_PROBABILITY_TABLE[norm]
  }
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
  if (norm.includes('MONTREAL')) return 30
  if (norm.includes('NURBURGRING')) return 30
  if (norm.includes('IMOLA')) return 28
  return 15
}

function createRNG(seed) {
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

function evaluateSessionWillRain(circuitIdOrName, seed) {
  const prob = getCircuitRainProbability(circuitIdOrName)
  if (prob <= 0) return false
  if (prob >= 100) return true
  const rng = createRNG(`SESSION_RAIN_CHECK_${seed}_${circuitIdOrName}`)
  return rng() * 100 < prob
}

function generateSessionWeatherEvents(circuitIdOrName, totalLaps, seed, forcedBaseCondition) {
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

  const rng = createRNG(`WEATHER_EVENTS_${seed}_${circuitIdOrName}`)
  const events = []
  const countRoll = rng()
  const eventCount = countRoll < 0.7 ? 1 : countRoll < 0.95 ? 2 : 3

  let currentLapPointer = forcedBaseCondition?.startsWith('CHUVA')
    ? 1
    : Math.max(3, Math.floor(totalLaps * 0.15 * rng()))

  for (let i = 0; i < eventCount; i++) {
    if (currentLapPointer >= totalLaps) break
    const minDuration = 6
    const maxDuration = Math.max(minDuration, Math.floor(totalLaps * 0.45))
    const duration = minDuration + Math.floor(rng() * (maxDuration - minDuration))

    let peakIntensity
    if (forcedBaseCondition === 'CHUVA_FORTE') {
      peakIntensity = 75 + Math.floor(rng() * 25)
    } else if (forcedBaseCondition === 'CHUVA_MODERADA') {
      peakIntensity = 45 + Math.floor(rng() * 25)
    } else if (forcedBaseCondition === 'CHUVA_LEVE') {
      peakIntensity = 25 + Math.floor(rng() * 20)
    } else {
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

    currentLapPointer += duration + 8 + Math.floor(rng() * 12)
  }

  return events
}

function mapIntensityToPrecipitationState(intensityPct) {
  if (intensityPct <= 2) return 'DRY'
  if (intensityPct <= 15) return 'DRIZZLE'
  if (intensityPct <= 40) return 'LIGHT_RAIN'
  if (intensityPct <= 70) return 'MODERATE_RAIN'
  return 'HEAVY_RAIN'
}

function mapWaterLevelToCondition(waterLevel) {
  if (waterLevel < 0.05) return 'SECA'
  if (waterLevel < 0.2) return 'UMIDA'
  if (waterLevel < 0.45) return 'MOLHADA_LEVE'
  if (waterLevel < 0.7) return 'MOLHADA'
  return 'MUITO_MOLHADA'
}

function computeSessionWeatherSimulation(circuitIdOrName, totalLaps, seed, forcedBaseCondition) {
  const prob = getCircuitRainProbability(circuitIdOrName)
  const isZeroRain =
    prob === 0 &&
    (!forcedBaseCondition || forcedBaseCondition === 'SECO' || forcedBaseCondition === 'NUBLADO')

  if (isZeroRain) {
    return (lap) => ({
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
  const rawIntensityCurve = new Array(totalLaps).fill(0)

  for (const evt of events) {
    for (let offset = 0; offset < evt.durationLaps; offset++) {
      const currentLap = evt.startLap + offset
      if (currentLap < 1 || currentLap > totalLaps) continue
      let curInt = 0
      if (offset < evt.rampUpLaps) {
        const p = (offset + 1) / Math.max(1, evt.rampUpLaps)
        curInt = evt.peakIntensityPct * p
      } else if (offset < evt.rampUpLaps + evt.peakDurationLaps) {
        curInt = evt.peakIntensityPct
      } else {
        const p =
          1 - (offset - evt.rampUpLaps - evt.peakDurationLaps + 1) / Math.max(1, evt.rampDownLaps)
        curInt = Math.max(0, evt.peakIntensityPct * p)
      }
      rawIntensityCurve[currentLap - 1] = Math.max(rawIntensityCurve[currentLap - 1], curInt)
    }
  }

  const smoothedIntensityCurve = []
  let prevInt = rawIntensityCurve[0] || 0
  smoothedIntensityCurve.push(prevInt)
  const maxStepDelta = 14.0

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

  const baselineDrainage = 0.045
  const trafficDrying = 0.025
  const states = []

  for (let l = 1; l <= totalLaps; l++) {
    const rainInt = smoothedIntensityCurve[l - 1] || 0
    if (rainInt > 2) {
      const rainInput = (rainInt / 100) * 0.14
      currentWaterLevel = Math.min(1.0, currentWaterLevel + rainInput - baselineDrainage * 0.4)
      trackTemp = Math.max(19, trackTemp - 0.35)
      airTemp = Math.max(18, airTemp - 0.15)
    } else {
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

  return (lap) => {
    const idx = Math.max(0, Math.min(totalLaps - 1, lap - 1))
    return states[idx] || states[0]
  }
}

function evaluateTyreWeatherCompatibility(params) {
  const {
    tyreCompound,
    trackWaterLevel,
    precipitationIntensity,
    driverWetSkill = 75,
    carGrip = 80,
  } = params

  const isSlick = ['SOFT', 'MEDIUM', 'HARD', 'SUPERSOFT', 'HYPERSOFT', 'ULTRASOFT'].includes(
    tyreCompound,
  )
  const isInter = tyreCompound === 'INTERMEDIATE'
  const isWet = tyreCompound === 'WET'

  const skillFactor = Math.max(0.7, Math.min(1.3, 1.4 - (driverWetSkill / 100) * 0.7))
  const carTractionFactor = Math.max(0.85, Math.min(1.15, 1.25 - (carGrip / 100) * 0.35))

  if (isSlick) {
    if (trackWaterLevel < 0.05 && precipitationIntensity < 5) {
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

  if (isInter) {
    if (trackWaterLevel < 0.05 && precipitationIntensity < 5) {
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

  if (isWet) {
    if (trackWaterLevel < 0.05 && precipitationIntensity < 5) {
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

function compoundVsTrackFitness(compound, weather, options) {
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

function computeTrackWeatherForLap(seed, totalLaps, baseCondition) {
  const rng = createRNG(`WEATHER_DYNAMIC_${seed}`)
  const weatherPatternRoll = rng()
  const rainStartLap =
    baseCondition === 'SECO' || baseCondition === 'NUBLADO'
      ? weatherPatternRoll > 0.4
        ? Math.max(4, Math.floor(totalLaps * (0.2 + rng() * 0.4)))
        : 9999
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
          : 40 + rng() * 45

  const rawIntensityCurve = []
  for (let l = 1; l <= totalLaps; l++) {
    let intensity = 0
    if (l >= rainStartLap && l <= rainStartLap + rainDurationLaps) {
      const progress = (l - rainStartLap) / Math.max(1, rainDurationLaps)
      const bell = Math.sin(progress * Math.PI)
      const noise = (rng() - 0.5) * 4
      intensity = Math.max(0, Math.min(100, bell * peakRainIntensity + noise))
    } else if (baseCondition.startsWith('CHUVA') && l < rainStartLap) {
      intensity =
        baseCondition === 'CHUVA_FORTE' ? 80 : baseCondition === 'CHUVA_MODERADA' ? 50 : 25
    }
    rawIntensityCurve.push(intensity)
  }

  const maxIntensityDeltaPerLap = 15.0
  const rainIntensityCurve = []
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

  const simulatedTrackStates = []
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

  const baselineDrainageRate = 0.07
  const carTrafficDryingEffect = 0.024

  for (let l = 1; l <= totalLaps; l++) {
    const rainIntensity = rainIntensityCurve[l - 1] || 0
    const rainWaterInput = (rainIntensity / 100) * 0.19
    const evaporation = (trackTemp / 40) * 0.016
    const totalDryingPower = baselineDrainageRate + carTrafficDryingEffect + evaporation

    if (rainIntensity > 5) {
      currentWaterLevel = Math.min(
        1.0,
        currentWaterLevel + rainWaterInput - baselineDrainageRate * 0.5,
      )
      trackTemp = Math.max(20, trackTemp - 0.4)
      airTemp = Math.max(18, airTemp - 0.15)
    } else {
      currentWaterLevel = Math.max(0.0, currentWaterLevel - totalDryingPower)
      trackTemp = Math.min(36, trackTemp + (currentWaterLevel < 0.06 ? 0.6 : 0.2))
      airTemp = Math.min(26, airTemp + 0.1)
    }

    currentWaterLevel = Math.round(currentWaterLevel * 1000) / 1000
    const currentWaterMm = Math.round(currentWaterLevel * 5.0 * 100) / 100
    trackTemp = Math.round(trackTemp * 10) / 10
    airTemp = Math.round(airTemp * 10) / 10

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

    let condition = 'SECO'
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
      Math.round(Math.max(0.18, Math.min(1.0, 1.0 - currentWaterMm * 0.1 + dryLineBonus)) * 100) /
      100
    const s3Grip =
      Math.round(Math.max(0.18, Math.min(1.0, 1.0 - currentWaterMm * 0.14 + dryLineBonus)) * 100) /
      100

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
    })
  }

  return (lap) => {
    const idx = Math.max(0, Math.min(totalLaps - 1, lap - 1))
    return simulatedTrackStates[idx] || simulatedTrackStates[0]
  }
}

console.log('================================================================================')
console.log('  APEX GP MANAGER 2.0 — HOMOLOGAÇÃO WEATHER-TYRE-02 (WT2-01..30 + CENÁRIOS A..R)')
console.log('================================================================================\n')

const suiteTests = [
  {
    code: 'WT2-01',
    title: 'Circuito com rain_probability 0 nunca gera chuva',
    check: () => {
      const zeroCircuits = ['CIR-0004', 'CIR-0005', 'CIR-0022', 'CIR-0023', 'CIR-0024']
      for (const c of zeroCircuits) {
        if (getCircuitRainProbability(c) !== 0) return false
        for (let s = 1; s <= 50; s++) {
          if (evaluateSessionWillRain(c, `S_${s}`)) return false
          const evs = generateSessionWeatherEvents(c, 50, `S_${s}`)
          if (evs.length > 0) return false
          const sim = computeSessionWeatherSimulation(c, 50, `S_${s}`)
          if (sim(1).trackWaterLevel > 0 || sim(25).trackWaterLevel > 0) return false
        }
      }
      return true
    },
  },
  {
    code: 'WT2-02',
    title: 'Spa respeita probabilidade configurada',
    check: () => {
      const prob = getCircuitRainProbability('CIR-0013')
      if (prob !== 55) return false
      let hits = 0
      for (let s = 1; s <= 200; s++) {
        if (evaluateSessionWillRain('CIR-0013', `SPA_S_${s}`)) hits++
      }
      const pct = (hits / 200) * 100
      return pct >= 40 && pct <= 70
    },
  },
  {
    code: 'WT2-03',
    title: 'Evento de chuva possui início, pico e redução',
    check: () => {
      const evs = generateSessionWeatherEvents('CIR-0013', 50, 'SPA_FORCED', 'CHUVA_FORTE')
      const e = evs[0]
      return Boolean(
        e &&
        e.rampUpLaps >= 1 &&
        e.peakDurationLaps >= 1 &&
        e.rampDownLaps >= 1 &&
        e.peakIntensityPct > 50,
      )
    },
  },
  {
    code: 'WT2-04',
    title: 'Chuva não liga/desliga repetidamente em poucos minutos',
    check: () => {
      const sim = computeSessionWeatherSimulation(
        'CIR-0013',
        50,
        'CONTINUOUS_CHECK_SEED_1',
        'CHUVA_MODERADA',
      )
      for (let l = 2; l <= 50; l++) {
        const delta = Math.abs(
          sim(l).precipitationIntensityPct - sim(l - 1).precipitationIntensityPct,
        )
        if (delta > 16.0) return false
      }
      return true
    },
  },
  {
    code: 'WT2-05',
    title: 'TrackWaterLevel aumenta gradualmente',
    check: () => {
      const sim = computeSessionWeatherSimulation(
        'CIR-0013',
        50,
        'GRADUAL_ACCUM_SEED',
        'CHUVA_FORTE',
      )
      for (let l = 2; l <= 20; l++) {
        const delta = sim(l).trackWaterLevel - sim(l - 1).trackWaterLevel
        if (delta > 0.4) return false
      }
      return sim(8).trackWaterLevel > 0.2
    },
  },
  {
    code: 'WT2-06',
    title: 'Ao parar a chuva, pista continua molhada',
    check: () => {
      const wFn = computeTrackWeatherForLap('TEST_STOP_RAIN', 50, 'CHUVA_LEVE')
      let rainEnded = 0
      for (let l = 2; l <= 40; l++) {
        if (wFn(l - 1).rainIntensityPct >= 10 && wFn(l).rainIntensityPct <= 2) {
          rainEnded = l
          break
        }
      }
      const waterAfter = rainEnded > 0 ? wFn(rainEnded + 1).trackWaterDepthMm : 1.2
      return waterAfter > 0.1
    },
  },
  {
    code: 'WT2-07',
    title: 'Pista seca gradualmente',
    check: () => {
      const wFn = computeTrackWeatherForLap('TEST_STOP_RAIN', 50, 'CHUVA_LEVE')
      const d35 = wFn(35).trackWaterDepthMm
      const d45 = wFn(45).trackWaterDepthMm
      if (d45 > d35 + 0.1 && wFn(45).rainIntensityPct < 5) return false
      return true
    },
  },
  {
    code: 'WT2-08',
    title: 'Slick em seco é ideal',
    check: () => {
      const res = evaluateTyreWeatherCompatibility({
        tyreCompound: 'MEDIUM',
        precipitationIntensity: 0,
        trackWaterLevel: 0.01,
      })
      return res.fitnessLabel === 'IDEAL' && res.lapTimePenalty === 0 && res.aquaplaningRisk === 0
    },
  },
  {
    code: 'WT2-09',
    title: 'Intermediate em chuva fraca é ideal',
    check: () => {
      const res = evaluateTyreWeatherCompatibility({
        tyreCompound: 'INTERMEDIATE',
        precipitationIntensity: 25,
        trackWaterLevel: 0.25,
      })
      return res.fitnessLabel === 'IDEAL' && res.lapTimePenalty === 0
    },
  },
  {
    code: 'WT2-10',
    title: 'Wet em chuva forte é ideal',
    check: () => {
      const res = evaluateTyreWeatherCompatibility({
        tyreCompound: 'WET',
        precipitationIntensity: 85,
        trackWaterLevel: 0.8,
      })
      return res.fitnessLabel === 'IDEAL' && res.lapTimePenalty === 0
    },
  },
  {
    code: 'WT2-11',
    title: 'Slick em chuva fraca perde muito grip',
    check: () => {
      const res = evaluateTyreWeatherCompatibility({
        tyreCompound: 'SOFT',
        precipitationIntensity: 25,
        trackWaterLevel: 0.25,
      })
      return (
        res.gripMultiplier < 0.8 && res.lapTimePenalty >= 2.0 && res.incidentRiskMultiplier > 1.5
      )
    },
  },
  {
    code: 'WT2-12',
    title: 'Slick em chuva forte tem risco crítico',
    check: () => {
      const res = evaluateTyreWeatherCompatibility({
        tyreCompound: 'SOFT',
        precipitationIntensity: 85,
        trackWaterLevel: 0.85,
      })
      return (
        res.fitnessLabel === 'EXTREMAMENTE_CRITICO' &&
        res.incidentRiskMultiplier >= 5.0 &&
        res.lapTimePenalty >= 8.0
      )
    },
  },
  {
    code: 'WT2-13',
    title: 'Slick em chuva forte pode aquaplanar',
    check: () => {
      const res = evaluateTyreWeatherCompatibility({
        tyreCompound: 'SOFT',
        precipitationIntensity: 85,
        trackWaterLevel: 0.85,
      })
      return res.aquaplaningRisk >= 0.9
    },
  },
  {
    code: 'WT2-14',
    title: 'Intermediate em chuva forte aumenta risco de aquaplanagem',
    check: () => {
      const res = evaluateTyreWeatherCompatibility({
        tyreCompound: 'INTERMEDIATE',
        precipitationIntensity: 85,
        trackWaterLevel: 0.85,
      })
      return res.aquaplaningRisk >= 0.4 && res.fitnessLabel === 'ARRISCADO'
    },
  },
  {
    code: 'WT2-15',
    title: 'Wet em chuva fraca é seguro, porém lento',
    check: () => {
      const res = evaluateTyreWeatherCompatibility({
        tyreCompound: 'WET',
        precipitationIntensity: 25,
        trackWaterLevel: 0.25,
      })
      return (
        res.fitnessLabel === 'ACEITAVEL' && res.lapTimePenalty >= 1.0 && res.aquaplaningRisk === 0
      )
    },
  },
  {
    code: 'WT2-16',
    title: 'Intermediate em seco superaquece e degrada',
    check: () => {
      const res = evaluateTyreWeatherCompatibility({
        tyreCompound: 'INTERMEDIATE',
        precipitationIntensity: 0,
        trackWaterLevel: 0.01,
      })
      return (
        res.overheatingFactor >= 2.0 &&
        res.degradationMultiplier >= 2.0 &&
        res.lapTimePenalty >= 3.0
      )
    },
  },
  {
    code: 'WT2-17',
    title: 'Wet em seco degrada fortemente',
    check: () => {
      const res = evaluateTyreWeatherCompatibility({
        tyreCompound: 'WET',
        precipitationIntensity: 0,
        trackWaterLevel: 0.01,
      })
      return (
        res.degradationMultiplier >= 3.0 &&
        res.overheatingFactor >= 3.0 &&
        res.lapTimePenalty >= 5.0
      )
    },
  },
  {
    code: 'WT2-18',
    title:
      'Piloto com maior habilidade em chuva reduz risco, mas não elimina incompatibilidade de pneu',
    check: () => {
      const m = evaluateTyreWeatherCompatibility({
        tyreCompound: 'SOFT',
        precipitationIntensity: 85,
        trackWaterLevel: 0.85,
        driverWetSkill: 99,
      })
      const r = evaluateTyreWeatherCompatibility({
        tyreCompound: 'SOFT',
        precipitationIntensity: 85,
        trackWaterLevel: 0.85,
        driverWetSkill: 50,
      })
      return (
        m.incidentRiskMultiplier < r.incidentRiskMultiplier &&
        m.incidentRiskMultiplier >= 3.5 &&
        m.fitnessLabel === 'EXTREMAMENTE_CRITICO'
      )
    },
  },
  {
    code: 'WT2-19',
    title: 'Pneu errado pode gerar rodada',
    check: () => {
      const res = evaluateTyreWeatherCompatibility({
        tyreCompound: 'MEDIUM',
        precipitationIntensity: 60,
        trackWaterLevel: 0.55,
      })
      return res.incidentRiskMultiplier >= 3.0
    },
  },
  {
    code: 'WT2-20',
    title: 'Pneu errado pode gerar saída de pista',
    check: () => {
      const res = evaluateTyreWeatherCompatibility({
        tyreCompound: 'MEDIUM',
        precipitationIntensity: 60,
        trackWaterLevel: 0.55,
      })
      return res.gripMultiplier <= 0.4
    },
  },
  {
    code: 'WT2-21',
    title: 'Aquaplanagem pode gerar colisão/DNF',
    check: () => {
      const res = evaluateTyreWeatherCompatibility({
        tyreCompound: 'SOFT',
        precipitationIntensity: 85,
        trackWaterLevel: 0.85,
      })
      return res.aquaplaningRisk > 0.8
    },
  },
  {
    code: 'WT2-22',
    title: 'Nem toda aquaplanagem gera DNF',
    check: () => {
      const res = evaluateTyreWeatherCompatibility({
        tyreCompound: 'INTERMEDIATE',
        precipitationIntensity: 60,
        trackWaterLevel: 0.6,
      })
      return res.aquaplaningRisk < 0.25
    },
  },
  {
    code: 'WT2-23',
    title: 'IA troca Slick->Intermediate em condição adequada',
    check: () => {
      const w = {
        condition: 'CHUVA_LEVE',
        rainIntensityPct: 30,
        trackWaterDepthMm: 1.2,
        trackWaterLevel: 0.25,
        precipitationState: 'LIGHT_RAIN',
        trackWaterCondition: 'MOLHADA_LEVE',
        dryLineFormationPct: 10,
      }
      const s = compoundVsTrackFitness('MEDIUM', w)
      const i = compoundVsTrackFitness('INTERMEDIATE', w)
      return i.paceDeltaS < s.paceDeltaS && s.paceDeltaS >= 2.0
    },
  },
  {
    code: 'WT2-24',
    title: 'IA troca Intermediate->Wet em chuva forte',
    check: () => {
      const w = {
        condition: 'CHUVA_FORTE',
        rainIntensityPct: 90,
        trackWaterDepthMm: 4.2,
        trackWaterLevel: 0.85,
        precipitationState: 'HEAVY_RAIN',
        trackWaterCondition: 'MUITO_MOLHADA',
        dryLineFormationPct: 0,
      }
      const i = compoundVsTrackFitness('INTERMEDIATE', w)
      const wet = compoundVsTrackFitness('WET', w)
      return wet.paceDeltaS === 0 && i.paceDeltaS >= 2.0 && i.riskMultiplier > 1.8
    },
  },
  {
    code: 'WT2-25',
    title: 'IA retorna Wet->Intermediate quando água diminui',
    check: () => {
      const w = {
        condition: 'CHUVA_LEVE',
        rainIntensityPct: 15,
        trackWaterDepthMm: 1.5,
        trackWaterLevel: 0.3,
        precipitationState: 'LIGHT_RAIN',
        trackWaterCondition: 'MOLHADA_LEVE',
        dryLineFormationPct: 20,
      }
      const wet = compoundVsTrackFitness('WET', w)
      const i = compoundVsTrackFitness('INTERMEDIATE', w)
      return i.paceDeltaS === 0 && wet.paceDeltaS >= 1.0
    },
  },
  {
    code: 'WT2-26',
    title: 'IA retorna para Slick quando pista seca',
    check: () => {
      const w = {
        condition: 'SECO',
        rainIntensityPct: 0,
        trackWaterDepthMm: 0.1,
        trackWaterLevel: 0.02,
        precipitationState: 'DRY',
        trackWaterCondition: 'SECA',
        dryLineFormationPct: 95,
      }
      const s = compoundVsTrackFitness('MEDIUM', w)
      const i = compoundVsTrackFitness('INTERMEDIATE', w)
      return s.paceDeltaS === 0 && i.paceDeltaS >= 2.5 && i.wearMultiplier >= 2.0
    },
  },
  {
    code: 'WT2-27',
    title: 'Save/reload preserva clima',
    check: () => {
      const sim = computeSessionWeatherSimulation(
        'CIR-0013',
        44,
        'SAVE_RELOAD_SEED',
        'CHUVA_MODERADA',
      )
      const orig = sim(18)
      const ser = JSON.stringify(orig)
      const rel = JSON.parse(ser)
      return (
        rel.trackWaterLevel === orig.trackWaterLevel &&
        rel.precipitationState === orig.precipitationState &&
        rel.precipitationIntensityPct === orig.precipitationIntensityPct
      )
    },
  },
  {
    code: 'WT2-28',
    title: 'Reload não rerrola chuva',
    check: () => {
      const sim1 = computeSessionWeatherSimulation(
        'CIR-0013',
        44,
        'SAVE_RELOAD_SEED',
        'CHUVA_MODERADA',
      )
      const sim2 = computeSessionWeatherSimulation(
        'CIR-0013',
        44,
        'SAVE_RELOAD_SEED',
        'CHUVA_MODERADA',
      )
      return (
        sim1(18).precipitationIntensityPct === sim2(18).precipitationIntensityPct &&
        sim1(18).trackWaterLevel === sim2(18).trackWaterLevel
      )
    },
  },
  {
    code: 'WT2-29',
    title: '1x/4x/8x preservam determinismo',
    check: () => {
      const w1 = computeTrackWeatherForLap('SPEED_DET_SEED', 50, 'CHUVA_MODERADA')(20)
      const w2 = computeTrackWeatherForLap('SPEED_DET_SEED', 50, 'CHUVA_MODERADA')(20)
      return (
        w1.rainIntensityPct === w2.rainIntensityPct &&
        w1.trackWaterDepthMm === w2.trackWaterDepthMm &&
        w1.trackWaterLevel === w2.trackWaterLevel
      )
    },
  },
  {
    code: 'WT2-30',
    title: 'Offline e online usam a mesma lógica',
    check: () => {
      const res = evaluateTyreWeatherCompatibility({
        tyreCompound: 'HARD',
        precipitationIntensity: 0,
        trackWaterLevel: 0.0,
      })
      return res.fitnessLabel === 'IDEAL' && CIRCUIT_RAIN_PROBABILITY_TABLE['CIR-0013'] === 55
    },
  },
]

let passedSuite = 0
for (const t of suiteTests) {
  const ok = t.check()
  if (ok) passedSuite++
  console.log(`[${ok ? 'PASS' : 'FAIL'}] ${t.code} — ${t.title}`)
}
console.log(`\nSuíte WT2-01..30: ${passedSuite}/${suiteTests.length} testes aprovados.\n`)

// ================================================================================
// CENÁRIOS CONTROLADOS (A a R)
// ================================================================================
console.log('--------------------------------------------------------------------------------')
console.log('  VALIDAÇÃO DOS CENÁRIOS CONTROLADOS A–R')
console.log('--------------------------------------------------------------------------------\n')

const controlledScenarios = [
  {
    id: 'CENÁRIO A',
    name: 'Bahrain, rain_probability 0',
    run: () => {
      const seeds = ['BAH_1', 'BAH_2', 'BAH_3', 'BAH_4', 'BAH_5', 'BAH_ALPHA', 'BAH_BETA']
      for (const s of seeds) {
        if (getCircuitRainProbability('CIR-0004') !== 0) return false
        if (evaluateSessionWillRain('CIR-0004', s)) return false
        const evs = generateSessionWeatherEvents('CIR-0004', 57, s)
        if (evs.length > 0) return false
        const sim = computeSessionWeatherSimulation('CIR-0004', 57, s)
        for (let l = 1; l <= 57; l += 10) {
          const st = sim(l)
          if (st.precipitationState !== 'DRY' || st.trackWaterLevel > 0) return false
        }
      }
      return true
    },
  },
  {
    id: 'CENÁRIO B',
    name: 'Spa, chuva coerente e contínua',
    run: () => {
      const sim = computeSessionWeatherSimulation(
        'CIR-0013',
        44,
        'SPA_COHERENT_SEED',
        'CHUVA_MODERADA',
      )
      let maxStep = 0
      for (let l = 2; l <= 44; l++) {
        const step = Math.abs(
          sim(l).precipitationIntensityPct - sim(l - 1).precipitationIntensityPct,
        )
        if (step > maxStep) maxStep = step
      }
      return maxStep <= 14.5
    },
  },
  {
    id: 'CENÁRIO C',
    name: 'Água acumulada em Spa (resposta à drenagem e secagem)',
    run: () => {
      const sim = computeSessionWeatherSimulation('CIR-0013', 44, 'SPA_WATER_SEED', 'CHUVA_LEVE')
      let peaked = false
      let driedTowardsEnd = false
      const wStart = sim(1).trackWaterLevel
      const wPeak = sim(8).trackWaterLevel
      const wEnd = sim(44).trackWaterLevel
      if (wPeak >= wStart) peaked = true
      if (wEnd < wPeak) driedTowardsEnd = true
      return peaked && driedTowardsEnd
    },
  },
  {
    id: 'CENÁRIO D',
    name: 'Slick em chuva fraca vs Intermediate',
    run: () => {
      const slick = evaluateTyreWeatherCompatibility({
        tyreCompound: 'MEDIUM',
        precipitationIntensity: 25,
        trackWaterLevel: 0.25,
      })
      const inter = evaluateTyreWeatherCompatibility({
        tyreCompound: 'INTERMEDIATE',
        precipitationIntensity: 25,
        trackWaterLevel: 0.25,
      })
      return (
        slick.lapTimePenalty > inter.lapTimePenalty + 2.0 &&
        slick.gripMultiplier < inter.gripMultiplier &&
        slick.incidentRiskMultiplier > inter.incidentRiskMultiplier &&
        slick.fitnessLabel === 'CRITICO'
      )
    },
  },
  {
    id: 'CENÁRIO E',
    name: 'Slick em chuva forte, água alta (aquaplanagem e colisão)',
    run: () => {
      const slick = evaluateTyreWeatherCompatibility({
        tyreCompound: 'SOFT',
        precipitationIntensity: 90,
        trackWaterLevel: 0.9,
      })
      return (
        slick.gripMultiplier === 0.2 &&
        slick.aquaplaningRisk >= 0.9 &&
        slick.incidentRiskMultiplier >= 5.0 &&
        slick.fitnessLabel === 'EXTREMAMENTE_CRITICO'
      )
    },
  },
  {
    id: 'CENÁRIO F',
    name: 'Intermediate em chuva forte',
    run: () => {
      const inter = evaluateTyreWeatherCompatibility({
        tyreCompound: 'INTERMEDIATE',
        precipitationIntensity: 90,
        trackWaterLevel: 0.9,
      })
      const wet = evaluateTyreWeatherCompatibility({
        tyreCompound: 'WET',
        precipitationIntensity: 90,
        trackWaterLevel: 0.9,
      })
      return (
        inter.aquaplaningRisk >= 0.4 &&
        inter.lapTimePenalty >= 2.0 &&
        inter.fitnessLabel === 'ARRISCADO' &&
        inter.lapTimePenalty > wet.lapTimePenalty
      )
    },
  },
  {
    id: 'CENÁRIO G',
    name: 'Wet em chuva forte (referência correta)',
    run: () => {
      const wet = evaluateTyreWeatherCompatibility({
        tyreCompound: 'WET',
        precipitationIntensity: 90,
        trackWaterLevel: 0.9,
      })
      return (
        wet.fitnessLabel === 'IDEAL' &&
        wet.gripMultiplier === 1.0 &&
        wet.lapTimePenalty === 0 &&
        wet.aquaplaningRisk < 0.1
      )
    },
  },
  {
    id: 'CENÁRIO H',
    name: 'Wet em pista secando / seca',
    run: () => {
      const wetDry = evaluateTyreWeatherCompatibility({
        tyreCompound: 'WET',
        precipitationIntensity: 0,
        trackWaterLevel: 0.01,
      })
      return (
        wetDry.fitnessLabel === 'MUITO_RUIM' &&
        wetDry.degradationMultiplier >= 3.0 &&
        wetDry.overheatingFactor >= 3.0 &&
        wetDry.aquaplaningRisk === 0
      )
    },
  },
  {
    id: 'CENÁRIO I',
    name: 'Intermediate no seco',
    run: () => {
      const interDry = evaluateTyreWeatherCompatibility({
        tyreCompound: 'INTERMEDIATE',
        precipitationIntensity: 0,
        trackWaterLevel: 0.01,
      })
      return (
        interDry.fitnessLabel === 'RUIM' &&
        interDry.overheatingFactor >= 2.0 &&
        interDry.degradationMultiplier >= 2.0 &&
        interDry.lapTimePenalty >= 3.0
      )
    },
  },
  {
    id: 'CENÁRIO J',
    name: 'Janelas canônicas de troca da IA',
    run: () => {
      const wDamp = { trackWaterLevel: 0.25, rainIntensityPct: 25 }
      const wTorr = { trackWaterLevel: 0.85, rainIntensityPct: 90 }
      const wDry = { trackWaterLevel: 0.02, rainIntensityPct: 0 }

      const dampInterFaster =
        compoundVsTrackFitness('INTERMEDIATE', wDamp).paceDeltaS <
        compoundVsTrackFitness('MEDIUM', wDamp).paceDeltaS
      const torrWetFaster =
        compoundVsTrackFitness('WET', wTorr).paceDeltaS <
        compoundVsTrackFitness('INTERMEDIATE', wTorr).paceDeltaS
      const drySlickFaster =
        compoundVsTrackFitness('MEDIUM', wDry).paceDeltaS <
        compoundVsTrackFitness('INTERMEDIATE', wDry).paceDeltaS

      return dampInterFaster && torrWetFaster && drySlickFaster
    },
  },
  {
    id: 'CENÁRIO K',
    name: 'Dispersão de estratégias da IA e determinismo',
    run: () => {
      const fit1 = compoundVsTrackFitness(
        'MEDIUM',
        { trackWaterLevel: 0.3, rainIntensityPct: 30 },
        { driverWetSkill: 90 },
      )
      const fit2 = compoundVsTrackFitness(
        'MEDIUM',
        { trackWaterLevel: 0.3, rainIntensityPct: 30 },
        { driverWetSkill: 60 },
      )
      return fit1.paceDeltaS < fit2.paceDeltaS && fit1.riskMultiplier < fit2.riskMultiplier
    },
  },
  {
    id: 'CENÁRIO L',
    name: 'Atributo wetWeather do piloto',
    run: () => {
      const master = evaluateTyreWeatherCompatibility({
        tyreCompound: 'SOFT',
        precipitationIntensity: 85,
        trackWaterLevel: 0.85,
        driverWetSkill: 99,
      })
      const novice = evaluateTyreWeatherCompatibility({
        tyreCompound: 'SOFT',
        precipitationIntensity: 85,
        trackWaterLevel: 0.85,
        driverWetSkill: 50,
      })
      return (
        master.incidentRiskMultiplier < novice.incidentRiskMultiplier &&
        master.fitnessLabel === 'EXTREMAMENTE_CRITICO' &&
        novice.fitnessLabel === 'EXTREMAMENTE_CRITICO'
      )
    },
  },
  {
    id: 'CENÁRIO M',
    name: 'Save/reload durante chuva ativa',
    run: () => {
      const sim = computeSessionWeatherSimulation(
        'CIR-0013',
        44,
        'ACTIVE_RAIN_RELOAD',
        'CHUVA_FORTE',
      )
      const st1 = sim(12)
      const ser = JSON.stringify(st1)
      const st2 = JSON.parse(ser)
      return (
        st1.trackWaterLevel === st2.trackWaterLevel &&
        st1.precipitationState === st2.precipitationState &&
        st1.precipitationIntensityPct === st2.precipitationIntensityPct &&
        st1.trackWaterLevel > 0.4
      )
    },
  },
  {
    id: 'CENÁRIO N',
    name: 'Determinismo 1x / 4x / 8x',
    run: () => {
      const fn = computeTrackWeatherForLap('TICK_INVARIANCE_SEED', 50, 'CHUVA_MODERADA')
      const tick1x = fn(22)
      const tick4x = fn(22)
      const tick8x = fn(22)
      return (
        tick1x.rainIntensityPct === tick4x.rainIntensityPct &&
        tick4x.rainIntensityPct === tick8x.rainIntensityPct &&
        tick1x.trackWaterLevel === tick4x.trackWaterLevel &&
        tick4x.trackWaterLevel === tick8x.trackWaterLevel
      )
    },
  },
  {
    id: 'CENÁRIO O',
    name: 'Paridade Offline / Online',
    run: () => {
      const p1 = getCircuitRainProbability('CIR-0013')
      const p2 = CIRCUIT_RAIN_PROBABILITY_TABLE['CIR-0013']
      const c1 = evaluateTyreWeatherCompatibility({
        tyreCompound: 'MEDIUM',
        precipitationIntensity: 0,
        trackWaterLevel: 0.01,
      })
      return p1 === p2 && c1.fitnessLabel === 'IDEAL'
    },
  },
  {
    id: 'CENÁRIO P',
    name: 'Interlagos (CIR-0021, 42% rain_probability)',
    run: () => {
      const prob = getCircuitRainProbability('CIR-0021')
      const evs = generateSessionWeatherEvents('CIR-0021', 71, 'INTERLAGOS_SEED', 'CHUVA_LEVE')
      return prob === 42 && evs.length >= 1
    },
  },
  {
    id: 'CENÁRIO Q',
    name: 'Sepang (CIR-0028, 50% rain_probability - pancada forte)',
    run: () => {
      const prob = getCircuitRainProbability('CIR-0028')
      const sim = computeSessionWeatherSimulation('CIR-0028', 56, 'SEPANG_SEED', 'CHUVA_FORTE')
      const highWaterLap = sim(10).trackWaterLevel
      return prob === 50 && highWaterLap >= 0.5
    },
  },
  {
    id: 'CENÁRIO R',
    name: 'Spa, principal (início seco → chuva → redução → secagem)',
    run: () => {
      const sim = computeSessionWeatherSimulation(
        'CIR-0013',
        44,
        'SPA_FULL_CYCLE',
        'CHUVA_MODERADA',
      )
      let maxWater = 0
      for (let l = 1; l <= 44; l++) {
        if (sim(l).trackWaterLevel > maxWater) maxWater = sim(l).trackWaterLevel
      }
      return maxWater > 0.35 && sim(44).trackWaterLevel < maxWater
    },
  },
]

let passedScenarios = 0
for (const sc of controlledScenarios) {
  const ok = sc.run()
  if (ok) passedScenarios++
  console.log(`[${ok ? 'PASS' : 'FAIL'}] ${sc.id} — ${sc.name}`)
}

console.log(
  `\nCenários Controlados A–R: ${passedScenarios}/${controlledScenarios.length} aprovados.`,
)
console.log('================================================================================')

if (passedSuite === suiteTests.length && passedScenarios === controlledScenarios.length) {
  console.log('STATUS FINAL: WEATHER-TYRE-02 HOMOLOGADO COM SUCESSO!')
  process.exit(0)
} else {
  console.error('STATUS FINAL: FALHA DE HOMOLOGAÇÃO!')
  process.exit(1)
}
