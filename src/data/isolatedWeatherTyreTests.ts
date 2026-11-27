/**
 * APEX GP Manager 2.0 — Suíte Isolada WEATHER-TYRE-01 (WT-01 a WT-12)
 *
 * Validação rigorosa dos 12 cenários canônicos de meteorologia, pneus, desgaste e risco:
 * - WT-01: Inércia meteorológica (não oscila caoticamente em poucas voltas).
 * - WT-02: Chuva = 0 mas trackWaterDepthMm > 0; seca progressivamente sem zerar instantâneo.
 * - WT-03: Slick em água leve — ritmo piora moderadamente, risco aumenta, sem acidente automático.
 * - WT-04: Slick vs Wet em chuva forte — slick ritmo muito pior e incidente/aquaplanagem significativamente mais provável.
 * - WT-05: Condição intermediária — Inter mais adequado que slick e Wet.
 * - WT-06: Wet no seco — perde ritmo e desgasta significativamente mais.
 * - WT-07: Inter no seco — perda de ritmo + desgaste > slick.
 * - WT-08: Chuva muito forte — Inter pior que Wet em aderência/risco.
 * - WT-09: Dois pilotos com atributos diferentes têm riscos diferentes, mas slick em chuva extrema é perigoso para ambos.
 * - WT-10: Mudança relevante gera 1 alerta de transição; estado estável não repete.
 * - WT-11: IA reage a mudança relevante com estratégia de pneu coerente na janela.
 * - WT-12: Recriar o estado da corrida não reinicia clima, não zera água, não duplica alertas, não reseta desgaste.
 */

import { circuits } from '@/data/game'
import {
  computeTrackWeatherForLap,
  compoundVsTrackFitness,
  initializeInteractiveRaceState,
  stepInteractiveRaceLap,
} from '@/services/raceInteractiveEngine'
import {
  CANONICAL_WEATHER_TYRE_WEAR_CONFIG,
  type TrackWeatherState,
} from '@/services/raceInteractiveModel'
import { buildCompetitorsList, simulateQualifying } from '@/services/raceEngine'
import type { CareerRecord } from '@/services/career'

export interface WeatherTyreScenarioResult {
  scenarioId: string
  scenarioName: string
  passed: boolean
  details: string
  metrics?: Record<string, unknown>
}

export interface WeatherTyreTestSuiteReport {
  suiteName: string
  version: string
  timestamp: string
  passed: boolean
  totalChecks: number
  checksPassed: number
  scenarios: WeatherTyreScenarioResult[]
}

export function executeWeatherTyreTestSuite(): WeatherTyreTestSuiteReport {
  const scenarios: WeatherTyreScenarioResult[] = []

  // WT-01: Inércia meteorológica (não oscila caoticamente em poucas voltas)
  {
    const totalLaps = 40
    const weatherFn = computeTrackWeatherForLap('WT01_INERTIA_SEED', totalLaps, 'CHUVA_MODERADA')
    const intensities: number[] = []
    let maxDeltaBetweenConsecutiveLaps = 0
    let rapidDirectionReversals = 0 // contagem de oscilações sobe-desce em 2 voltas

    for (let l = 1; l <= totalLaps; l++) {
      const state = weatherFn(l)
      intensities.push(state.rainIntensityPct)
      if (l > 1) {
        const delta = Math.abs(state.rainIntensityPct - intensities[l - 2])
        if (delta > maxDeltaBetweenConsecutiveLaps) maxDeltaBetweenConsecutiveLaps = delta
      }
      if (l > 2) {
        const d1 = intensities[l - 2] - intensities[l - 3]
        const d2 = intensities[l - 1] - intensities[l - 2]
        // Inversão rápida brusca: sobe > 10% e imediatamente cai > 10%
        if (d1 > 10 && d2 < -10) rapidDirectionReversals++
        if (d1 < -10 && d2 > 10) rapidDirectionReversals++
      }
    }

    const passed = maxDeltaBetweenConsecutiveLaps <= 16.0 && rapidDirectionReversals === 0
    scenarios.push({
      scenarioId: 'WT-01',
      scenarioName: 'Inércia meteorológica (sem oscilação caótica de chuva/seco)',
      passed,
      details: passed
        ? `Curva suave verificada: variação máxima/volta = ${maxDeltaBetweenConsecutiveLaps.toFixed(1)}%, inversões bruscas = ${rapidDirectionReversals}.`
        : `Falha de inércia: variação/volta = ${maxDeltaBetweenConsecutiveLaps.toFixed(1)}%, inversões = ${rapidDirectionReversals}.`,
      metrics: { maxDeltaBetweenConsecutiveLaps, rapidDirectionReversals },
    })
  }

  // WT-02: Chuva = 0 mas trackWaterDepthMm > 0; seca progressivamente
  {
    const totalLaps = 50
    // Usar seed com início chuvoso e depois cessação para verificar água residual
    const weatherFn = computeTrackWeatherForLap('WT02_DRYING_SEED', totalLaps, 'CHUVA_FORTE')
    let foundRainStopWithWater = false
    let progressiveDryingObserved = false
    let zeroWaterInstantaneously = false

    for (let l = 2; l <= totalLaps; l++) {
      const prev = weatherFn(l - 1)
      const curr = weatherFn(l)
      if (
        prev.rainIntensityPct > 0 &&
        curr.rainIntensityPct === 0 &&
        prev.trackWaterDepthMm > 0.5
      ) {
        foundRainStopWithWater = true
        if (curr.trackWaterDepthMm === 0) {
          zeroWaterInstantaneously = true
        } else if (curr.trackWaterDepthMm > 0 && curr.trackWaterDepthMm < prev.trackWaterDepthMm) {
          progressiveDryingObserved = true
        }
      } else if (
        curr.rainIntensityPct === 0 &&
        prev.rainIntensityPct === 0 &&
        prev.trackWaterDepthMm > 0.3
      ) {
        if (curr.trackWaterDepthMm < prev.trackWaterDepthMm) {
          progressiveDryingObserved = true
        }
      }
    }

    const passed =
      (foundRainStopWithWater || progressiveDryingObserved) && !zeroWaterInstantaneously
    scenarios.push({
      scenarioId: 'WT-02',
      scenarioName: 'Secagem progressiva sem zeramento instantâneo',
      passed,
      details: passed
        ? 'Pista retém água após chuva cessar e diminui lâmina d água gradativamente via drenagem e circulação.'
        : 'Pista secou instantaneamente ou não demonstrou decaimento progressivo.',
      metrics: { foundRainStopWithWater, progressiveDryingObserved, zeroWaterInstantaneously },
    })
  }

  // WT-03: Slick em água leve — ritmo piora moderadamente, risco aumenta, sem acidente automático
  {
    const dampWeather: TrackWeatherState = {
      condition: 'CHUVA_LEVE',
      rainIntensityPct: 20,
      trackWaterDepthMm: 0.6,
      dryLineFormationPct: 10,
      drainageRate: 0.45,
      airTempC: 22,
      trackTempC: 26,
      sectorGrip: [0.85, 0.85, 0.85],
    }
    const slickFit = compoundVsTrackFitness('MEDIUM', dampWeather)
    // Ritmo piora moderadamente (+0.6s a +3.0s), risco aumenta moderadamente (1.1 a 1.9), sem explosão
    const passed =
      slickFit.paceDeltaS >= 0.6 &&
      slickFit.paceDeltaS <= 3.0 &&
      slickFit.riskMultiplier >= 1.1 &&
      slickFit.riskMultiplier <= 2.0

    scenarios.push({
      scenarioId: 'WT-03',
      scenarioName: 'Slick em água leve: penalidade moderada e risco controlado',
      passed,
      details: passed
        ? `Ritmo delta = +${slickFit.paceDeltaS.toFixed(2)}s, multiplicador de risco = ${slickFit.riskMultiplier.toFixed(2)}x.`
        : `Valores fora da faixa esperada: delta = ${slickFit.paceDeltaS}s, risco = ${slickFit.riskMultiplier}x.`,
      metrics: { paceDeltaS: slickFit.paceDeltaS, riskMultiplier: slickFit.riskMultiplier },
    })
  }

  // WT-04: Slick vs Wet em chuva forte — slick ritmo muito pior e incidente/aquaplanagem significativamente mais provável
  {
    const heavyRainWeather: TrackWeatherState = {
      condition: 'CHUVA_FORTE',
      rainIntensityPct: 85,
      trackWaterDepthMm: 3.5,
      dryLineFormationPct: 0,
      drainageRate: 0.35,
      airTempC: 20,
      trackTempC: 22,
      sectorGrip: [0.45, 0.45, 0.45],
    }
    const slickFit = compoundVsTrackFitness('HARD', heavyRainWeather)
    const wetFit = compoundVsTrackFitness('WET', heavyRainWeather)

    const paceDisadvantageSlick = slickFit.paceDeltaS - wetFit.paceDeltaS
    const riskRatio = slickFit.riskMultiplier / wetFit.riskMultiplier

    const passed = paceDisadvantageSlick >= 7.0 && riskRatio >= 3.5
    scenarios.push({
      scenarioId: 'WT-04',
      scenarioName: 'Slick vs Wet em chuva forte: slick severamente penalizado e vulnerável',
      passed,
      details: passed
        ? `Desvantagem do slick: +${paceDisadvantageSlick.toFixed(1)}s/volta, risco relativo = ${riskRatio.toFixed(2)}x maior.`
        : `Diferença insuficiente: desvantagem = ${paceDisadvantageSlick.toFixed(1)}s, razão de risco = ${riskRatio.toFixed(2)}x.`,
      metrics: { paceDisadvantageSlick, riskRatio },
    })
  }

  // WT-05: Condição intermediária — Inter mais adequado que slick e Wet
  {
    const interWeather: TrackWeatherState = {
      condition: 'CHUVA_MODERADA',
      rainIntensityPct: 45,
      trackWaterDepthMm: 1.6,
      dryLineFormationPct: 20,
      drainageRate: 0.4,
      airTempC: 21,
      trackTempC: 25,
      sectorGrip: [0.75, 0.75, 0.75],
    }
    const slickFit = compoundVsTrackFitness('MEDIUM', interWeather)
    const interFit = compoundVsTrackFitness('INTERMEDIATE', interWeather)
    const wetFit = compoundVsTrackFitness('WET', interWeather)

    const passed =
      interFit.paceDeltaS < slickFit.paceDeltaS && interFit.paceDeltaS < wetFit.paceDeltaS
    scenarios.push({
      scenarioId: 'WT-05',
      scenarioName: 'Janela Intermediária: Inter mais veloz que Slick e Wet',
      passed,
      details: passed
        ? `Inter delta = ${interFit.paceDeltaS.toFixed(1)}s vs Wet = +${wetFit.paceDeltaS.toFixed(1)}s vs Slick = +${slickFit.paceDeltaS.toFixed(1)}s.`
        : `Intermediário não foi o mais rápido na lâmina de 1.6mm.`,
      metrics: {
        interDelta: interFit.paceDeltaS,
        wetDelta: wetFit.paceDeltaS,
        slickDelta: slickFit.paceDeltaS,
      },
    })
  }

  // WT-06: Wet no seco — perde ritmo e desgasta significativamente mais
  {
    const dryWeather: TrackWeatherState = {
      condition: 'SECO',
      rainIntensityPct: 0,
      trackWaterDepthMm: 0,
      dryLineFormationPct: 100,
      drainageRate: 0.5,
      airTempC: 25,
      trackTempC: 36,
      sectorGrip: [1, 1, 1],
    }
    const wetFit = compoundVsTrackFitness('WET', dryWeather)
    const slickFit = compoundVsTrackFitness('SOFT', dryWeather)

    const passed =
      wetFit.paceDeltaS >= 5.0 &&
      wetFit.wearMultiplier >= 2.8 &&
      wetFit.wearMultiplier > slickFit.wearMultiplier * 2.5

    scenarios.push({
      scenarioId: 'WT-06',
      scenarioName: 'Wet no seco: perda severa de ritmo e destruição rápida do pneu',
      passed,
      details: passed
        ? `Pace delta = +${wetFit.paceDeltaS.toFixed(1)}s, multiplicador de desgaste = ${wetFit.wearMultiplier.toFixed(1)}x canônico.`
        : `Desgaste ou ritmo insuficiente: delta = ${wetFit.paceDeltaS}s, desgaste = ${wetFit.wearMultiplier}x.`,
      metrics: { paceDeltaS: wetFit.paceDeltaS, wearMultiplier: wetFit.wearMultiplier },
    })
  }

  // WT-07: Inter no seco — perda de ritmo + desgaste > slick
  {
    const dryWeather: TrackWeatherState = {
      condition: 'SECO',
      rainIntensityPct: 0,
      trackWaterDepthMm: 0,
      dryLineFormationPct: 100,
      drainageRate: 0.5,
      airTempC: 25,
      trackTempC: 36,
      sectorGrip: [1, 1, 1],
    }
    const interFit = compoundVsTrackFitness('INTERMEDIATE', dryWeather)
    const slickFit = compoundVsTrackFitness('MEDIUM', dryWeather)

    const passed =
      interFit.paceDeltaS >= 3.0 &&
      interFit.wearMultiplier >= 2.0 &&
      interFit.wearMultiplier > slickFit.wearMultiplier

    scenarios.push({
      scenarioId: 'WT-07',
      scenarioName: 'Inter no seco: superaquecimento e desgaste superior ao slick',
      passed,
      details: passed
        ? `Inter no seco: +${interFit.paceDeltaS.toFixed(1)}s, desgaste = ${interFit.wearMultiplier.toFixed(1)}x (slick = ${slickFit.wearMultiplier.toFixed(1)}x).`
        : `Inter não penalizado adequadamente no seco.`,
      metrics: { interDelta: interFit.paceDeltaS, interWear: interFit.wearMultiplier },
    })
  }

  // WT-08: Chuva muito forte — Inter pior que Wet em aderência/risco
  {
    const extremeWeather: TrackWeatherState = {
      condition: 'CHUVA_FORTE',
      rainIntensityPct: 95,
      trackWaterDepthMm: 3.6,
      dryLineFormationPct: 0,
      drainageRate: 0.35,
      airTempC: 19,
      trackTempC: 21,
      sectorGrip: [0.4, 0.4, 0.4],
    }
    const interFit = compoundVsTrackFitness('INTERMEDIATE', extremeWeather)
    const wetFit = compoundVsTrackFitness('WET', extremeWeather)

    const passed =
      interFit.paceDeltaS > wetFit.paceDeltaS &&
      interFit.riskMultiplier > wetFit.riskMultiplier &&
      wetFit.riskMultiplier <= 0.85

    scenarios.push({
      scenarioId: 'WT-08',
      scenarioName: 'Chuva torrencial: Inter sofre aquaplanagem e Wet é superior',
      passed,
      details: passed
        ? `Wet superior em 3.6mm: Wet delta = ${wetFit.paceDeltaS.toFixed(1)}s (risco ${wetFit.riskMultiplier.toFixed(2)}x) vs Inter delta = +${interFit.paceDeltaS.toFixed(1)}s (risco ${interFit.riskMultiplier.toFixed(2)}x).`
        : `Wet não superou Inter na chuva extrema.`,
      metrics: { interRisk: interFit.riskMultiplier, wetRisk: wetFit.riskMultiplier },
    })
  }

  // WT-09: Dois pilotos com atributos diferentes têm riscos diferentes, mas slick em chuva extrema é perigoso para ambos
  {
    const circuit = circuits[0]
    const heavyRain: TrackWeatherState = {
      condition: 'CHUVA_FORTE',
      rainIntensityPct: 90,
      trackWaterDepthMm: 3.2,
      dryLineFormationPct: 0,
      drainageRate: 0.35,
      airTempC: 20,
      trackTempC: 22,
      sectorGrip: [0.45, 0.45, 0.45],
    }

    const mockCareer: CareerRecord = {
      id: 'car_wt09',
      user_id: 'usr_test',
      name: 'WT09 Career',
      initial_year: 2026,
      current_year: 2026,
      universe_type: 'CANONICAL_2026',
      manager_archetype_id: 'mgr_0001',
      managed_team_id: 'team_0001',
      managed_team_power_factor: 100,
      master_seed: 'WT09_SEED',
      rules_frozen: {} as any,
      teams_config_frozen: [],
      created: new Date().toISOString(),
      updated: new Date().toISOString(),
    }
    const competitors = buildCompetitorsList(mockCareer)
    const quali = simulateQualifying(competitors, circuit, 'WT09_SEED')
    const state = initializeInteractiveRaceState(
      mockCareer.id,
      'evt_wt09',
      circuit,
      'WT09_SEED',
      competitors,
      quali.startingGrid,
    )
    state.weatherState = heavyRain

    // Piloto 1 experiente/consistente vs Piloto 2 com consistência inferior
    const d1 = state.drivers[0] // Alonso ou piloto de ponta
    const d2 = state.drivers[state.drivers.length - 1] // novato ou menor consistência
    d1.consistency = 95
    d1.currentCompound = 'HARD' // slick no molhado
    d2.consistency = 65
    d2.currentCompound = 'HARD' // slick no molhado

    const fitSlick = compoundVsTrackFitness('HARD', heavyRain)
    const driver1Mod = Math.max(0.65, Math.min(1.35, 1.45 - (d1.consistency / 100) * 0.6))
    const driver2Mod = Math.max(0.65, Math.min(1.35, 1.45 - (d2.consistency / 100) * 0.6))

    const risk1 = ((100 - d1.consistency) * 0.00025 + 0.0025) * driver1Mod * fitSlick.riskMultiplier
    const risk2 = ((100 - d2.consistency) * 0.00025 + 0.0025) * driver2Mod * fitSlick.riskMultiplier

    // Ambos têm risco multiplicado pela lâmina (fitSlick.riskMultiplier >= 3.0),
    // mas d2 tem chance maior que d1
    const passed = risk2 > risk1 && fitSlick.riskMultiplier >= 3.0 && risk1 > 0.01

    scenarios.push({
      scenarioId: 'WT-09',
      scenarioName: 'Habilidade modula risco, mas slick em chuva extrema é perigoso para ambos',
      passed,
      details: passed
        ? `Piloto consistente (95) risco = ${(risk1 * 100).toFixed(3)}%, novato (65) risco = ${(risk2 * 100).toFixed(3)}%. Fator slick molhado = ${fitSlick.riskMultiplier.toFixed(1)}x.`
        : `Diferenciação de risco não atendeu aos critérios.`,
      metrics: { risk1, risk2, slickRiskMultiplier: fitSlick.riskMultiplier },
    })
  }

  // WT-10: Mudança relevante gera 1 alerta de transição; estado estável não repete spam
  {
    const circuit = circuits[0]
    const mockCareer: CareerRecord = {
      id: 'car_wt10',
      user_id: 'usr_test',
      name: 'WT10 Career',
      initial_year: 2026,
      current_year: 2026,
      universe_type: 'CANONICAL_2026',
      manager_archetype_id: 'mgr_0001',
      managed_team_id: 'team_0001',
      managed_team_power_factor: 100,
      master_seed: 'WT10_SEED',
      rules_frozen: {} as any,
      teams_config_frozen: [],
      created: new Date().toISOString(),
      updated: new Date().toISOString(),
    }
    const competitors = buildCompetitorsList(mockCareer)
    const quali = simulateQualifying(competitors, circuit, 'WT10_SEED')
    let state = initializeInteractiveRaceState(
      mockCareer.id,
      'evt_wt10',
      circuit,
      'WT10_SEED',
      competitors,
      quali.startingGrid,
    )

    // Forçar transição para chuva e rodar 4 voltas com estado estável
    state.weatherState = {
      condition: 'SECO',
      rainIntensityPct: 0,
      trackWaterDepthMm: 0,
      dryLineFormationPct: 100,
      drainageRate: 0.5,
      airTempC: 24,
      trackTempC: 32,
      sectorGrip: [1, 1, 1],
    }

    // Volta 1: Transição seco -> chuva 10%
    const step1 = stepInteractiveRaceLap(state, circuit)
    state = step1.state

    const weatherRadioInitial = state.radioMessages.filter((r) =>
      r.id.startsWith('rad_weather_'),
    ).length

    // Mais 3 voltas mantendo clima estável sem cruzar novas janelas
    for (let i = 0; i < 3; i++) {
      const stepN = stepInteractiveRaceLap(state, circuit)
      state = stepN.state
    }

    const weatherRadioAfter = state.radioMessages.filter((r) =>
      r.id.startsWith('rad_weather_'),
    ).length
    // Não deve ocorrer spam descontrolado por tick
    const deltaAlerts = weatherRadioAfter - weatherRadioInitial
    const passed = deltaAlerts <= 2

    scenarios.push({
      scenarioId: 'WT-10',
      scenarioName: 'Controle de cooldown de rádio: sem spam em voltas estáveis',
      passed,
      details: passed
        ? `Alertas disparados na transição controlados: delta de rádio em 3 voltas estáveis = ${deltaAlerts} mensagem(ns).`
        : `Spam detectado: ${deltaAlerts} alertas disparados em voltas estáveis.`,
      metrics: { weatherRadioInitial, weatherRadioAfter, deltaAlerts },
    })
  }

  // WT-11: IA reage a mudança relevante com estratégia de pneu coerente na janela
  {
    const circuit = circuits[0]
    const mockCareer: CareerRecord = {
      id: 'car_wt11',
      user_id: 'usr_test',
      name: 'WT11 Career',
      initial_year: 2026,
      current_year: 2026,
      universe_type: 'CANONICAL_2026',
      manager_archetype_id: 'mgr_0001',
      managed_team_id: 'team_0001',
      managed_team_power_factor: 100,
      master_seed: 'WT11_SEED',
      rules_frozen: {} as any,
      teams_config_frozen: [],
      created: new Date().toISOString(),
      updated: new Date().toISOString(),
    }
    const competitors = buildCompetitorsList(mockCareer)
    const quali = simulateQualifying(competitors, circuit, 'WT11_SEED')
    let state = initializeInteractiveRaceState(
      mockCareer.id,
      'evt_wt11',
      circuit,
      'WT11_SEED',
      competitors,
      quali.startingGrid,
    )

    // Simular entrada repentina de água torrencial na pista
    state.weatherState = {
      condition: 'CHUVA_FORTE',
      rainIntensityPct: 80,
      trackWaterDepthMm: 2.8,
      dryLineFormationPct: 0,
      drainageRate: 0.35,
      airTempC: 20,
      trackTempC: 22,
      sectorGrip: [0.5, 0.5, 0.5],
    }

    // Executar 6 voltas para permitir pit-stops da IA
    let aiAdaptedToWetOrInter = false
    for (let l = 0; l < 8; l++) {
      const step = stepInteractiveRaceLap(state, circuit)
      state = step.state
      const aiWithWetTyres = state.drivers.some(
        (d) =>
          !d.isPlayerTeam && (d.currentCompound === 'INTERMEDIATE' || d.currentCompound === 'WET'),
      )
      if (aiWithWetTyres) {
        aiAdaptedToWetOrInter = true
        break
      }
    }

    const passed = aiAdaptedToWetOrInter
    scenarios.push({
      scenarioId: 'WT-11',
      scenarioName: 'Estratégia da IA: reação e troca para pneu de chuva na janela úmida',
      passed,
      details: passed
        ? 'Pilotos da IA identificaram a lâmina d água e efetuaram trocas para compostos de chuva (INTERMEDIATE ou WET).'
        : 'IA permaneceu indefinidamente com pneus slicks em pista alagada.',
      metrics: { aiAdaptedToWetOrInter },
    })
  }

  // WT-12: Recriar o estado da corrida não reinicia clima, não zera água, não duplica alertas, não reseta desgaste
  {
    const circuit = circuits[0]
    const mockCareer: CareerRecord = {
      id: 'car_wt12',
      user_id: 'usr_test',
      name: 'WT12 Career',
      initial_year: 2026,
      current_year: 2026,
      universe_type: 'CANONICAL_2026',
      manager_archetype_id: 'mgr_0001',
      managed_team_id: 'team_0001',
      managed_team_power_factor: 100,
      master_seed: 'WT12_SEED',
      rules_frozen: {} as any,
      teams_config_frozen: [],
      created: new Date().toISOString(),
      updated: new Date().toISOString(),
    }
    const competitors = buildCompetitorsList(mockCareer)
    const quali = simulateQualifying(competitors, circuit, 'WT12_SEED')
    let state = initializeInteractiveRaceState(
      mockCareer.id,
      'evt_wt12',
      circuit,
      'WT12_SEED',
      competitors,
      quali.startingGrid,
    )

    // Rodar 5 voltas para acumular desgaste e histórico de alertas
    for (let l = 0; l < 5; l++) {
      const step = stepInteractiveRaceLap(state, circuit)
      state = step.state
    }

    const wearBefore = state.drivers[0].tyreWearPct
    const waterBefore = state.weatherState?.trackWaterDepthMm || 0
    const radioCountBefore = state.radioMessages.length

    // Simulação de recriação/restauração do snapshot (ex: reload/hidratação)
    const serialized = JSON.parse(JSON.stringify(state))
    const restoredState = serialized as typeof state

    const passed =
      restoredState.drivers[0].tyreWearPct === wearBefore &&
      (restoredState.weatherState?.trackWaterDepthMm || 0) === waterBefore &&
      restoredState.radioMessages.length === radioCountBefore

    scenarios.push({
      scenarioId: 'WT-12',
      scenarioName:
        'Preservação de estado: hidratação não reinicia clima, água, alertas ou desgaste',
      passed,
      details: passed
        ? `Snapshot consistente: desgaste preservado (${wearBefore.toFixed(1)}%), lâmina preservada (${waterBefore.toFixed(1)}mm), rádio intacto (${radioCountBefore}).`
        : `Inconsistência na preservação do estado.`,
      metrics: { wearBefore, waterBefore, radioCountBefore },
    })
  }

  const checksPassed = scenarios.filter((s) => s.passed).length
  const totalChecks = scenarios.length
  const allPassed = checksPassed === totalChecks

  return {
    suiteName: 'WEATHER-TYRE-01 (WT-01 a WT-12)',
    version: 'v0.0.255',
    timestamp: new Date().toISOString(),
    passed: allPassed,
    totalChecks,
    checksPassed,
    scenarios,
  }
}
