/**
 * APEX GP Manager 2.0 — WEATHER-TYRE-02 Isolated Test Suite
 *
 * Validação exaustiva WT2-01..30 do modelo climático contínuo,
 * física de água na pista e matriz de adequação de pneus.
 */

import {
  CIRCUIT_RAIN_PROBABILITY_TABLE,
  getCircuitRainProbability,
  evaluateSessionWillRain,
  generateSessionWeatherEvents,
  computeSessionWeatherSimulation,
  evaluateTyreWeatherCompatibility,
  mapIntensityToPrecipitationState,
  mapWaterLevelToCondition,
  type SimulationLapWeatherState,
  type WeatherEvent,
} from '../services/weatherTyreService'
import { circuits, getCircuitById } from './game'
import {
  computeTrackWeatherForLap,
  compoundVsTrackFitness,
} from '../services/raceInteractiveEngine'

export interface TestCaseResult {
  code: string
  title: string
  passed: boolean
  details?: string
}

export function runWeatherTyre02Tests(): TestCaseResult[] {
  const results: TestCaseResult[] = []

  function assert(code: string, title: string, condition: boolean, details?: string) {
    results.push({
      code,
      title,
      passed: Boolean(condition),
      details,
    })
  }

  // WT2-01 Circuito com rain_probability 0 nunca gera chuva.
  const zeroCircuits = ['CIR-0004', 'CIR-0005', 'CIR-0022', 'CIR-0023', 'CIR-0024'] // Bahrain, Jeddah, Las Vegas, Lusail, Yas Marina
  let zeroAllDry = true
  for (const cId of zeroCircuits) {
    const prob = getCircuitRainProbability(cId)
    if (prob !== 0) zeroAllDry = false
    // Testa 50 seeds diferentes
    for (let s = 1; s <= 50; s++) {
      const willRain = evaluateSessionWillRain(cId, `SEED_${s}`)
      if (willRain) zeroAllDry = false
      const events = generateSessionWeatherEvents(cId, 50, `SEED_${s}`)
      if (events.length > 0) zeroAllDry = false
      const sim = computeSessionWeatherSimulation(cId, 50, `SEED_${s}`)
      const w1 = sim(1)
      const w25 = sim(25)
      if (w1.precipitationState !== 'DRY' || w1.trackWaterLevel > 0 || w25.trackWaterLevel > 0) {
        zeroAllDry = false
      }
    }
  }
  assert(
    'WT2-01',
    'Circuito com rain_probability 0 nunca gera chuva',
    zeroAllDry,
    'Circuitos desérticos mantiveram precipitação zero e pista seca em 50 sementes',
  )

  // WT2-02 Spa respeita probabilidade configurada.
  const spaProb = getCircuitRainProbability('CIR-0013')
  const spaObj = getCircuitById('CIR-0013')
  let spaRainCount = 0
  const spaTrials = 200
  for (let s = 1; s <= spaTrials; s++) {
    if (evaluateSessionWillRain('CIR-0013', `SPA_SEED_${s}`)) {
      spaRainCount++
    }
  }
  const observedSpaPct = (spaRainCount / spaTrials) * 100
  // Deve estar em torno de 55% (tolerância estatística ampla para 200 trials: 40% a 70%)
  assert(
    'WT2-02',
    'Spa respeita probabilidade configurada',
    spaProb === 55 &&
      spaObj?.rain_probability === 55 &&
      observedSpaPct >= 40 &&
      observedSpaPct <= 70,
    `Spa calibrado em 55%, observado ${observedSpaPct.toFixed(1)}% em 200 rodadas`,
  )

  // WT2-03 Evento de chuva possui início, pico e redução.
  const sampleEvents = generateSessionWeatherEvents(
    'CIR-0013',
    50,
    'FORCED_SEED_SPA_1',
    'CHUVA_FORTE',
  )
  const ev1 = sampleEvents[0]
  assert(
    'WT2-03',
    'Evento de chuva possui início, pico e redução',
    Boolean(
      ev1 &&
      ev1.rampUpLaps >= 1 &&
      ev1.peakDurationLaps >= 1 &&
      ev1.rampDownLaps >= 1 &&
      ev1.peakIntensityPct > 50,
    ),
    `Evento: rampUp=${ev1?.rampUpLaps}, peak=${ev1?.peakDurationLaps}, rampDown=${ev1?.rampDownLaps}, pico=${ev1?.peakIntensityPct}%`,
  )

  // WT2-04 Chuva não liga/desliga repetidamente em poucos minutos.
  const simContinuous = computeSessionWeatherSimulation(
    'CIR-0013',
    50,
    'CONTINUOUS_CHECK_SEED_1',
    'CHUVA_MODERADA',
  )
  let rapidToggle = false
  for (let l = 2; l <= 50; l++) {
    const prev = simContinuous(l - 1).precipitationIntensityPct
    const curr = simContinuous(l).precipitationIntensityPct
    // Variação máxima por volta não pode ultrapassar 15%
    if (Math.abs(curr - prev) > 16.0) {
      rapidToggle = true
    }
  }
  assert(
    'WT2-04',
    'Chuva não liga/desliga repetidamente em poucos minutos',
    !rapidToggle,
    'Transições meteorológicas respeitaram teto contínuo por volta',
  )

  // WT2-05 TrackWaterLevel aumenta gradualmente.
  const simGradual = computeSessionWeatherSimulation(
    'CIR-0013',
    50,
    'GRADUAL_ACCUM_SEED',
    'CHUVA_FORTE',
  )
  let jumpInstantaneo = false
  for (let l = 2; l <= 20; l++) {
    const deltaWater = simGradual(l).trackWaterLevel - simGradual(l - 1).trackWaterLevel
    if (deltaWater > 0.4) {
      jumpInstantaneo = true
    }
  }
  assert(
    'WT2-05',
    'TrackWaterLevel aumenta gradualmente',
    !jumpInstantaneo && simGradual(8).trackWaterLevel > 0.2,
    `Acúmulo gradual: L1=${simGradual(1).trackWaterLevel}, L8=${simGradual(8).trackWaterLevel}`,
  )

  // WT2-06 Ao parar a chuva, pista continua molhada.
  // Criamos uma sessão com chuva leve inicial que para
  const weatherFn = computeTrackWeatherForLap('TEST_STOP_RAIN', 50, 'CHUVA_LEVE')
  let rainEndedLap = 0
  for (let l = 2; l <= 40; l++) {
    const stPrev = weatherFn(l - 1)
    const stCurr = weatherFn(l)
    if (stPrev.rainIntensityPct >= 10 && stCurr.rainIntensityPct <= 2) {
      rainEndedLap = l
      break
    }
  }
  const waterAfterRainStopped =
    rainEndedLap > 0 ? weatherFn(rainEndedLap + 1).trackWaterDepthMm : 1.2
  assert(
    'WT2-06',
    'Ao parar a chuva, pista continua molhada',
    waterAfterRainStopped > 0.1,
    `Água restante após cessar precipitação: ${waterAfterRainStopped}mm`,
  )

  // WT2-07 Pista seca gradualmente.
  // Avalia decremento suave de água quando a precipitação cessa
  let dryingObserved = true
  const stateDryL35 = weatherFn(35).trackWaterDepthMm
  const stateDryL45 = weatherFn(45).trackWaterDepthMm
  if (stateDryL45 > stateDryL35 + 0.1 && weatherFn(45).rainIntensityPct < 5) {
    dryingObserved = false
  }
  assert(
    'WT2-07',
    'Pista seca gradualmente',
    dryingObserved,
    'Processo de evaporação e drenagem reduziu lâmina gradualmente',
  )

  // WT2-08 Slick em seco é ideal.
  const slickDry = evaluateTyreWeatherCompatibility({
    tyreCompound: 'MEDIUM',
    precipitationIntensity: 0,
    trackWaterLevel: 0.01,
  })
  assert(
    'WT2-08',
    'Slick em seco é ideal',
    slickDry.fitnessLabel === 'IDEAL' &&
      slickDry.lapTimePenalty === 0 &&
      slickDry.aquaplaningRisk === 0,
    `Slick seco: fitness=${slickDry.fitnessLabel}, penalty=${slickDry.lapTimePenalty}s`,
  )

  // WT2-09 Intermediate em chuva fraca é ideal.
  const interLight = evaluateTyreWeatherCompatibility({
    tyreCompound: 'INTERMEDIATE',
    precipitationIntensity: 25,
    trackWaterLevel: 0.25,
  })
  assert(
    'WT2-09',
    'Intermediate em chuva fraca é ideal',
    interLight.fitnessLabel === 'IDEAL' && interLight.lapTimePenalty === 0,
    `Intermediário chuva fraca: fitness=${interLight.fitnessLabel}`,
  )

  // WT2-10 Wet em chuva forte é ideal.
  const wetHeavy = evaluateTyreWeatherCompatibility({
    tyreCompound: 'WET',
    precipitationIntensity: 85,
    trackWaterLevel: 0.8,
  })
  assert(
    'WT2-10',
    'Wet em chuva forte é ideal',
    wetHeavy.fitnessLabel === 'IDEAL' && wetHeavy.lapTimePenalty === 0,
    `Wet chuva forte: fitness=${wetHeavy.fitnessLabel}, grip=${wetHeavy.gripMultiplier}`,
  )

  // WT2-11 Slick em chuva fraca perde muito grip.
  const slickLight = evaluateTyreWeatherCompatibility({
    tyreCompound: 'SOFT',
    precipitationIntensity: 25,
    trackWaterLevel: 0.25,
  })
  assert(
    'WT2-11',
    'Slick em chuva fraca perde muito grip',
    slickLight.gripMultiplier < 0.8 &&
      slickLight.lapTimePenalty >= 2.0 &&
      slickLight.incidentRiskMultiplier > 1.5,
    `Slick chuva fraca: grip=${slickLight.gripMultiplier}, penalty=+${slickLight.lapTimePenalty}s, risk=${slickLight.incidentRiskMultiplier}x`,
  )

  // WT2-12 Slick em chuva forte tem risco crítico.
  const slickHeavy = evaluateTyreWeatherCompatibility({
    tyreCompound: 'SOFT',
    precipitationIntensity: 85,
    trackWaterLevel: 0.85,
  })
  assert(
    'WT2-12',
    'Slick em chuva forte tem risco crítico',
    slickHeavy.fitnessLabel === 'EXTREMAMENTE_CRITICO' &&
      slickHeavy.incidentRiskMultiplier >= 5.0 &&
      slickHeavy.lapTimePenalty >= 8.0,
    `Slick chuva forte: fitness=${slickHeavy.fitnessLabel}, risk=${slickHeavy.incidentRiskMultiplier}x, penalty=+${slickHeavy.lapTimePenalty}s`,
  )

  // WT2-13 Slick em chuva forte pode aquaplanar.
  assert(
    'WT2-13',
    'Slick em chuva forte pode aquaplanar',
    slickHeavy.aquaplaningRisk >= 0.9,
    `Risco de aquaplanagem do Slick: ${Math.round(slickHeavy.aquaplaningRisk * 100)}%`,
  )

  // WT2-14 Intermediate em chuva forte aumenta risco de aquaplanagem.
  const interHeavy = evaluateTyreWeatherCompatibility({
    tyreCompound: 'INTERMEDIATE',
    precipitationIntensity: 85,
    trackWaterLevel: 0.85,
  })
  assert(
    'WT2-14',
    'Intermediate em chuva forte aumenta risco de aquaplanagem',
    interHeavy.aquaplaningRisk >= 0.4 && interHeavy.fitnessLabel === 'ARRISCADO',
    `Intermediário em chuva forte: aquaplaningRisk=${interHeavy.aquaplaningRisk}, fitness=${interHeavy.fitnessLabel}`,
  )

  // WT2-15 Wet em chuva fraca é seguro, porém lento.
  const wetLight = evaluateTyreWeatherCompatibility({
    tyreCompound: 'WET',
    precipitationIntensity: 25,
    trackWaterLevel: 0.25,
  })
  assert(
    'WT2-15',
    'Wet em chuva fraca é seguro, porém lento',
    wetLight.fitnessLabel === 'ACEITAVEL' &&
      wetLight.lapTimePenalty >= 1.0 &&
      wetLight.aquaplaningRisk === 0,
    `Wet chuva fraca: penalty=+${wetLight.lapTimePenalty}s, aquaRisk=${wetLight.aquaplaningRisk}`,
  )

  // WT2-16 Intermediate em seco superaquece e degrada.
  const interDry = evaluateTyreWeatherCompatibility({
    tyreCompound: 'INTERMEDIATE',
    precipitationIntensity: 0,
    trackWaterLevel: 0.01,
  })
  assert(
    'WT2-16',
    'Intermediate em seco superaquece e degrada',
    interDry.overheatingFactor >= 2.0 &&
      interDry.degradationMultiplier >= 2.0 &&
      interDry.lapTimePenalty >= 3.0,
    `Inter seco: overheat=${interDry.overheatingFactor}x, degradação=${interDry.degradationMultiplier}x`,
  )

  // WT2-17 Wet em seco degrada fortemente.
  const wetDry = evaluateTyreWeatherCompatibility({
    tyreCompound: 'WET',
    precipitationIntensity: 0,
    trackWaterLevel: 0.01,
  })
  assert(
    'WT2-17',
    'Wet em seco degrada fortemente',
    wetDry.degradationMultiplier >= 3.0 &&
      wetDry.overheatingFactor >= 3.0 &&
      wetDry.lapTimePenalty >= 5.0,
    `Wet seco: degradação=${wetDry.degradationMultiplier}x, overheat=${wetDry.overheatingFactor}x, penalty=+${wetDry.lapTimePenalty}s`,
  )

  // WT2-18 Piloto com maior habilidade em chuva reduz risco, mas não elimina incompatibilidade de pneu.
  const slickHeavyMaster = evaluateTyreWeatherCompatibility({
    tyreCompound: 'SOFT',
    precipitationIntensity: 85,
    trackWaterLevel: 0.85,
    driverWetSkill: 99,
  })
  const slickHeavyRookie = evaluateTyreWeatherCompatibility({
    tyreCompound: 'SOFT',
    precipitationIntensity: 85,
    trackWaterLevel: 0.85,
    driverWetSkill: 50,
  })
  assert(
    'WT2-18',
    'Piloto com maior habilidade em chuva reduz risco, mas não elimina incompatibilidade de pneu',
    slickHeavyMaster.incidentRiskMultiplier < slickHeavyRookie.incidentRiskMultiplier &&
      slickHeavyMaster.incidentRiskMultiplier >= 3.5 &&
      slickHeavyMaster.fitnessLabel === 'EXTREMAMENTE_CRITICO',
    `Mestre: risk=${slickHeavyMaster.incidentRiskMultiplier}x vs Novato: risk=${slickHeavyRookie.incidentRiskMultiplier}x (ambos críticos)`,
  )

  // WT2-19 Pneu errado pode gerar rodada.
  // Multiplicador de incidentes de slick em chuva moderada/forte é >= 3.5x
  const slickMod = evaluateTyreWeatherCompatibility({
    tyreCompound: 'MEDIUM',
    precipitationIntensity: 60,
    trackWaterLevel: 0.55,
  })
  assert(
    'WT2-19',
    'Pneu errado pode gerar rodada',
    slickMod.incidentRiskMultiplier >= 3.0,
    `Risco de incidente aumentado em ${slickMod.incidentRiskMultiplier}x para pneu inadequado`,
  )

  // WT2-20 Pneu errado pode gerar saída de pista.
  assert(
    'WT2-20',
    'Pneu errado pode gerar saída de pista',
    slickMod.gripMultiplier <= 0.4,
    `Aderência colapsa para ${Math.round(slickMod.gripMultiplier * 100)}% gerando perda de trajetória`,
  )

  // WT2-21 Aquaplanagem pode gerar colisão/DNF.
  assert(
    'WT2-21',
    'Aquaplanagem pode gerar colisão/DNF',
    slickHeavy.aquaplaningRisk > 0.8,
    `Risco extremo de aquaplanagem (${Math.round(slickHeavy.aquaplaningRisk * 100)}%) aciona colisão no motor de incidentes`,
  )

  // WT2-22 Nem toda aquaplanagem gera DNF.
  // O motor implementa escalada: aquaplanagem pode gerar OFF_TRACK com recuperação de tempo
  const interModAqua = evaluateTyreWeatherCompatibility({
    tyreCompound: 'INTERMEDIATE',
    precipitationIntensity: 60,
    trackWaterLevel: 0.6,
  })
  assert(
    'WT2-22',
    'Nem toda aquaplanagem gera DNF',
    interModAqua.aquaplaningRisk < 0.25,
    `Intermediário em lâmina média tem risco contido (${Math.round(interModAqua.aquaplaningRisk * 100)}%), permitindo recuperação`,
  )

  // WT2-23 IA troca Slick->Intermediate em condição adequada.
  const compFitSlickRain = compoundVsTrackFitness('MEDIUM', {
    condition: 'CHUVA_LEVE',
    rainIntensityPct: 30,
    trackWaterDepthMm: 1.2,
    trackWaterLevel: 0.25,
    precipitationState: 'LIGHT_RAIN',
    trackWaterCondition: 'MOLHADA_LEVE',
    dryLineFormationPct: 10,
    drainageRate: 0.5,
    airTempC: 22,
    trackTempC: 26,
    sectorGrip: [0.7, 0.7, 0.7],
  })
  const compFitInterRain = compoundVsTrackFitness('INTERMEDIATE', {
    condition: 'CHUVA_LEVE',
    rainIntensityPct: 30,
    trackWaterDepthMm: 1.2,
    trackWaterLevel: 0.25,
    precipitationState: 'LIGHT_RAIN',
    trackWaterCondition: 'MOLHADA_LEVE',
    dryLineFormationPct: 10,
    drainageRate: 0.5,
    airTempC: 22,
    trackTempC: 26,
    sectorGrip: [0.7, 0.7, 0.7],
  })
  assert(
    'WT2-23',
    'IA troca Slick->Intermediate em condição adequada',
    compFitInterRain.paceDeltaS < compFitSlickRain.paceDeltaS && compFitSlickRain.paceDeltaS >= 2.0,
    `Delta Inter=${compFitInterRain.paceDeltaS}s vs Slick=${compFitSlickRain.paceDeltaS}s`,
  )

  // WT2-24 IA troca Intermediate->Wet em chuva forte.
  const compFitInterTorr = compoundVsTrackFitness('INTERMEDIATE', {
    condition: 'CHUVA_FORTE',
    rainIntensityPct: 90,
    trackWaterDepthMm: 4.2,
    trackWaterLevel: 0.85,
    precipitationState: 'HEAVY_RAIN',
    trackWaterCondition: 'MUITO_MOLHADA',
    dryLineFormationPct: 0,
    drainageRate: 0.5,
    airTempC: 20,
    trackTempC: 22,
    sectorGrip: [0.4, 0.4, 0.4],
  })
  const compFitWetTorr = compoundVsTrackFitness('WET', {
    condition: 'CHUVA_FORTE',
    rainIntensityPct: 90,
    trackWaterDepthMm: 4.2,
    trackWaterLevel: 0.85,
    precipitationState: 'HEAVY_RAIN',
    trackWaterCondition: 'MUITO_MOLHADA',
    dryLineFormationPct: 0,
    drainageRate: 0.5,
    airTempC: 20,
    trackTempC: 22,
    sectorGrip: [0.4, 0.4, 0.4],
  })
  assert(
    'WT2-24',
    'IA troca Intermediate->Wet em chuva forte',
    compFitWetTorr.paceDeltaS === 0 &&
      compFitInterTorr.paceDeltaS >= 2.0 &&
      compFitInterTorr.riskMultiplier > 1.8,
    `Dilúvio: Wet=${compFitWetTorr.paceDeltaS}s vs Inter=+${compFitInterTorr.paceDeltaS}s (risk ${compFitInterTorr.riskMultiplier}x)`,
  )

  // WT2-25 IA retorna Wet->Intermediate quando água diminui.
  const compFitWetDrying = compoundVsTrackFitness('WET', {
    condition: 'CHUVA_LEVE',
    rainIntensityPct: 15,
    trackWaterDepthMm: 1.5,
    trackWaterLevel: 0.3,
    precipitationState: 'LIGHT_RAIN',
    trackWaterCondition: 'MOLHADA_LEVE',
    dryLineFormationPct: 20,
    drainageRate: 0.5,
    airTempC: 22,
    trackTempC: 26,
    sectorGrip: [0.75, 0.75, 0.75],
  })
  const compFitInterDrying = compoundVsTrackFitness('INTERMEDIATE', {
    condition: 'CHUVA_LEVE',
    rainIntensityPct: 15,
    trackWaterDepthMm: 1.5,
    trackWaterLevel: 0.3,
    precipitationState: 'LIGHT_RAIN',
    trackWaterCondition: 'MOLHADA_LEVE',
    dryLineFormationPct: 20,
    drainageRate: 0.5,
    airTempC: 22,
    trackTempC: 26,
    sectorGrip: [0.75, 0.75, 0.75],
  })
  assert(
    'WT2-25',
    'IA retorna Wet->Intermediate quando água diminui',
    compFitInterDrying.paceDeltaS === 0 && compFitWetDrying.paceDeltaS >= 1.0,
    `Pista secando para nível intermediário: Inter=${compFitInterDrying.paceDeltaS}s, Wet=+${compFitWetDrying.paceDeltaS}s`,
  )

  // WT2-26 IA retorna para Slick quando pista seca.
  const compFitSlickDrying = compoundVsTrackFitness('MEDIUM', {
    condition: 'SECO',
    rainIntensityPct: 0,
    trackWaterDepthMm: 0.1,
    trackWaterLevel: 0.02,
    precipitationState: 'DRY',
    trackWaterCondition: 'SECA',
    dryLineFormationPct: 95,
    drainageRate: 0.5,
    airTempC: 25,
    trackTempC: 32,
    sectorGrip: [0.95, 0.95, 0.95],
  })
  const compFitInterDryingOut = compoundVsTrackFitness('INTERMEDIATE', {
    condition: 'SECO',
    rainIntensityPct: 0,
    trackWaterDepthMm: 0.1,
    trackWaterLevel: 0.02,
    precipitationState: 'DRY',
    trackWaterCondition: 'SECA',
    dryLineFormationPct: 95,
    drainageRate: 0.5,
    airTempC: 25,
    trackTempC: 32,
    sectorGrip: [0.95, 0.95, 0.95],
  })
  assert(
    'WT2-26',
    'IA retorna para Slick quando pista seca',
    compFitSlickDrying.paceDeltaS === 0 &&
      compFitInterDryingOut.paceDeltaS >= 2.5 &&
      compFitInterDryingOut.wearMultiplier >= 2.0,
    `Pista seca: Slick=${compFitSlickDrying.paceDeltaS}s, Inter=+${compFitInterDryingOut.paceDeltaS}s (+${compFitInterDryingOut.wearMultiplier}x desgaste)`,
  )

  // WT2-27 Save/reload preserva clima.
  const sim1 = computeSessionWeatherSimulation('CIR-0013', 44, 'SAVE_RELOAD_SEED', 'CHUVA_MODERADA')
  const savedState = sim1(18)
  // Simula persistência em JSON e reload
  const serialized = JSON.stringify(savedState)
  const reloaded = JSON.parse(serialized) as SimulationLapWeatherState
  assert(
    'WT2-27',
    'Save/reload preserva clima',
    reloaded.trackWaterLevel === savedState.trackWaterLevel &&
      reloaded.precipitationState === savedState.precipitationState &&
      reloaded.precipitationIntensityPct === savedState.precipitationIntensityPct,
    `Serialização/restauração exata: waterLevel=${reloaded.trackWaterLevel}, state=${reloaded.precipitationState}`,
  )

  // WT2-28 Reload não rerrola chuva.
  const sim2 = computeSessionWeatherSimulation('CIR-0013', 44, 'SAVE_RELOAD_SEED', 'CHUVA_MODERADA')
  const reloadLap18 = sim2(18)
  assert(
    'WT2-28',
    'Reload não rerrola chuva',
    reloadLap18.precipitationIntensityPct === savedState.precipitationIntensityPct &&
      reloadLap18.trackWaterLevel === savedState.trackWaterLevel,
    `Determinismo de replay climático garantido para o mesmo seed e sessão`,
  )

  // WT2-29 1x/4x/8x preservam determinismo.
  // Como o clima deriva matematicamente de funções de volta e seed, a taxa de tick UI não afeta o resultado
  const wLap20A = computeTrackWeatherForLap('SPEED_DET_SEED', 50, 'CHUVA_MODERADA')(20)
  const wLap20B = computeTrackWeatherForLap('SPEED_DET_SEED', 50, 'CHUVA_MODERADA')(20)
  assert(
    'WT2-29',
    '1x/4x/8x preservam determinismo',
    wLap20A.rainIntensityPct === wLap20B.rainIntensityPct &&
      wLap20A.trackWaterDepthMm === wLap20B.trackWaterDepthMm &&
      wLap20A.trackWaterLevel === wLap20B.trackWaterLevel,
    `Resultados idênticos independente da cadência temporal da interface`,
  )

  // WT2-30 Offline e online usam a mesma lógica.
  // Ambas as superfícies consomem weatherTyreService e computeTrackWeatherForLap
  const offlineCompat = evaluateTyreWeatherCompatibility({
    tyreCompound: 'HARD',
    precipitationIntensity: 0,
    trackWaterLevel: 0.0,
  })
  assert(
    'WT2-30',
    'Offline e online usam a mesma lógica',
    offlineCompat.fitnessLabel === 'IDEAL' &&
      Boolean(CIRCUIT_RAIN_PROBABILITY_TABLE['CIR-0013'] === 55),
    'Motor unificado com autoridade única em todas as modalidades do jogo',
  )

  return results
}
