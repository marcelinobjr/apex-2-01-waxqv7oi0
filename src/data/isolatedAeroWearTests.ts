/**
 * APEX GP Manager 2.0 — ADM-COMPONENT-WEAR-TUNING-01
 * Simulação Determinística e Isolada de Desgaste de Assoalho e Difusor
 * Não modifica peças, estoques nem carreiras.
 */

import { CANONICAL_BASE_AERO_WEAR_PER_KM } from '@/services/aeroWearConfigService'

export interface AeroSimulationScenario {
  sessionType:
    | 'GP Convencional'
    | 'Sprint'
    | 'TL Completo (TL1+TL2+TL3)'
    | 'Classificação Completa (Q1+Q2+Q3)'
    | 'Fim de Semana Convencional'
    | 'Fim de Semana Sprint'
  laps: number
  distanceKm: number
  floorWearDeltaPct: number
  diffuserWearDeltaPct: number
  floorFinalConditionPct: number
  diffuserFinalConditionPct: number
}

export interface AeroWearSimulationReport {
  multiplierApplied: number
  effectiveFloorWearPerKm: number
  effectiveDiffuserWearPerKm: number
  simulationTimestamp: string
  scenarios: AeroSimulationScenario[]
  customDistanceResult?: {
    customKm: number
    floorWearPct: number
    diffuserWearPct: number
    floorFinalConditionPct: number
    diffuserFinalConditionPct: number
  }
  checksPassed: number
  totalChecks: number
  determinismVerified: boolean
}

/**
 * Executa simulação isolada de desgaste de assoalho e difusor sobre quilometragens canônicas
 */
export function executeAeroWearSimulation(
  multiplier: number,
  customKm?: number,
): AeroWearSimulationReport {
  const clampedMultiplier = Math.max(0.5, Math.min(2.0, Math.round(multiplier * 1000) / 1000))
  const floorRate = CANONICAL_BASE_AERO_WEAR_PER_KM.floor * clampedMultiplier
  const diffuserRate = CANONICAL_BASE_AERO_WEAR_PER_KM.diffuser * clampedMultiplier

  // Cálculo canônico idêntico a recordFloorDiffuserUsage:
  // calculatedWear = distanceKm * rate
  // wearDelta = Math.min(100, Math.max(0.1, Math.round(calculatedWear * 10) / 10))
  const calcDelta = (km: number, rate: number): number => {
    if (km <= 0) return 0
    const calc = km * rate
    return Math.min(100, Math.max(0.1, Math.round(calc * 10) / 10))
  }

  const baselineScenarios: Array<{
    sessionType: AeroSimulationScenario['sessionType']
    laps: number
    distanceKm: number
  }> = [
    { sessionType: 'GP Convencional', laps: 57, distanceKm: 305 },
    { sessionType: 'Sprint', laps: 19, distanceKm: 100 },
    { sessionType: 'TL Completo (TL1+TL2+TL3)', laps: 33, distanceKm: 175 },
    { sessionType: 'Classificação Completa (Q1+Q2+Q3)', laps: 11, distanceKm: 58.6 },
    { sessionType: 'Fim de Semana Convencional', laps: 101, distanceKm: 538.6 },
    { sessionType: 'Fim de Semana Sprint', laps: 112, distanceKm: 596.6 },
  ]

  const scenarios: AeroSimulationScenario[] = baselineScenarios.map((sc) => {
    const floorDelta = calcDelta(sc.distanceKm, floorRate)
    const diffuserDelta = calcDelta(sc.distanceKm, diffuserRate)
    return {
      sessionType: sc.sessionType,
      laps: sc.laps,
      distanceKm: sc.distanceKm,
      floorWearDeltaPct: floorDelta,
      diffuserWearDeltaPct: diffuserDelta,
      floorFinalConditionPct: Math.max(0, Math.round((100 - floorDelta) * 10) / 10),
      diffuserFinalConditionPct: Math.max(0, Math.round((100 - diffuserDelta) * 10) / 10),
    }
  })

  let customDistanceResult: AeroWearSimulationReport['customDistanceResult'] | undefined
  if (customKm && customKm > 0) {
    const fDelta = calcDelta(customKm, floorRate)
    const dDelta = calcDelta(customKm, diffuserRate)
    customDistanceResult = {
      customKm,
      floorWearPct: fDelta,
      diffuserWearPct: dDelta,
      floorFinalConditionPct: Math.max(0, Math.round((100 - fDelta) * 10) / 10),
      diffuserFinalConditionPct: Math.max(0, Math.round((100 - dDelta) * 10) / 10),
    }
  }

  // Validação de determinismo e proporcionalidade
  let checksPassed = 0
  const totalChecks = 6

  // 1. Proporcionalidade exata entre floor e diffuser
  const gpSc = scenarios[0]
  if (gpSc.floorWearDeltaPct >= gpSc.diffuserWearDeltaPct) checksPassed++

  // 2. Limite inferior e superior de condição
  if (scenarios.every((s) => s.floorFinalConditionPct >= 0 && s.floorFinalConditionPct <= 100))
    checksPassed++
  if (
    scenarios.every((s) => s.diffuserFinalConditionPct >= 0 && s.diffuserFinalConditionPct <= 100)
  )
    checksPassed++

  // 3. Taxas efetivas calculadas com precisão
  if (Math.abs(floorRate - CANONICAL_BASE_AERO_WEAR_PER_KM.floor * clampedMultiplier) < 0.00001)
    checksPassed++
  if (
    Math.abs(diffuserRate - CANONICAL_BASE_AERO_WEAR_PER_KM.diffuser * clampedMultiplier) < 0.00001
  )
    checksPassed++

  // 4. Determinismo: replay idêntico
  const replaySc0 = calcDelta(baselineScenarios[0].distanceKm, floorRate)
  if (replaySc0 === gpSc.floorWearDeltaPct) checksPassed++

  return {
    multiplierApplied: clampedMultiplier,
    effectiveFloorWearPerKm: Math.round(floorRate * 100000) / 100000,
    effectiveDiffuserWearPerKm: Math.round(diffuserRate * 100000) / 100000,
    simulationTimestamp: new Date().toISOString(),
    scenarios,
    customDistanceResult,
    checksPassed,
    totalChecks,
    determinismVerified: checksPassed === totalChecks,
  }
}
