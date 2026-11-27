/**
 * aeroWearPerformanceService.ts
 *
 * CAR-COMPONENTS-01C3A: Modelo Canônico de Degradação Aerodinâmica por Desgaste de Assoalho e Difusor.
 *
 * Função canônica ÚNICA `calculateAeroComponentLapPenalty(floorWearPct, diffuserWearPct, circuitAeroSensitivity, teamAeroFactor)`
 * consumida por todos os carros (jogador e IA) em:
 * - stepInteractiveRaceLap (raceInteractiveEngine.ts)
 * - simulateRace (raceEngine.ts)
 *
 * Curva progressiva não-linear:
 * - Deadband de tolerância: 8% (W_eff = max(0, W - 8) / 92)
 * - Expoente: 1.65 (progressão geométrica/exponencial)
 * - Tetos nominais: K_floor = 0.72s, K_diffuser = 0.44s (total 1.16s no desgaste máximo)
 * - Sensibilidade do circuito: 1.15 (alta carga aerodinâmica), 0.85 (baixa carga/longas retas), 1.00 (padrão)
 * - Fator relativo de downforce da equipe: aeroDownforce / 85 normalizado
 */

import { Circuit } from '@/data/game'

export interface AeroWearModelCoefficients {
  DEADBAND_TOLERANCE_PCT: number
  EXPONENT: number
  K_FLOOR_MAX_S: number
  K_DIFFUSER_MAX_S: number
  BASELINE_AERO_INDEX: number
}

export const CANONICAL_AERO_PERFORMANCE_COEFFICIENTS: AeroWearModelCoefficients = {
  DEADBAND_TOLERANCE_PCT: 8.0,
  EXPONENT: 1.65,
  K_FLOOR_MAX_S: 0.72,
  K_DIFFUSER_MAX_S: 0.44,
  BASELINE_AERO_INDEX: 85.0,
}

// Circuitos de alta carga aerodinâmica (exigência severa de assoalho/difusor: +15%)
const HIGH_DOWNFORCE_CIRCUITS = new Set([
  'CIR-0003', // Suzuka
  'CIR-0008', // Monaco
  'CIR-0009', // Barcelona
  'CIR-0012', // Silverstone
  'CIR-0013', // Hungaroring
  'CIR-0014', // Spa-Francorchamps
  'CIR-0015', // Zandvoort
  'CIR-0018', // Marina Bay (Singapura)
  'CIR-0023', // Lusail (Catar)
])

// Circuitos de baixa carga aerodinâmica (arrasto crítico / retas longas: -15%)
const LOW_DOWNFORCE_CIRCUITS = new Set([
  'CIR-0011', // Red Bull Ring
  'CIR-0016', // Monza
  'CIR-0017', // Baku
  'CIR-0022', // Las Vegas
])

/**
 * Retorna o multiplicador de sensibilidade aerodinâmica do traçado:
 * 1.15x para circuitos de alta carga (Silverstone, Spa, Suzuka, Zandvoort, etc.)
 * 0.85x para circuitos de baixa carga (Monza, Baku, Las Vegas, Red Bull Ring)
 * 1.00x para traçados padrão/equilibrados
 */
export function getCircuitAeroSensitivity(circuit?: Circuit | string | null): number {
  if (!circuit) return 1.0

  const circuitId = typeof circuit === 'string' ? circuit : circuit.id
  const circuitName = typeof circuit === 'object' && circuit ? circuit.nome || '' : ''

  if (circuitId && HIGH_DOWNFORCE_CIRCUITS.has(circuitId)) {
    return 1.15
  }
  if (circuitId && LOW_DOWNFORCE_CIRCUITS.has(circuitId)) {
    return 0.85
  }

  const nameUpper = circuitName.toUpperCase()
  if (
    nameUpper.includes('SILVERSTONE') ||
    nameUpper.includes('SPA') ||
    nameUpper.includes('SUZUKA') ||
    nameUpper.includes('ZANDVOORT') ||
    nameUpper.includes('HUNGARORING') ||
    nameUpper.includes('MONACO') ||
    nameUpper.includes('BARCELONA') ||
    nameUpper.includes('LUSAIL') ||
    nameUpper.includes('MARINA BAY')
  ) {
    return 1.15
  }

  if (
    nameUpper.includes('MONZA') ||
    nameUpper.includes('BAKU') ||
    nameUpper.includes('LAS VEGAS') ||
    nameUpper.includes('RED BULL RING')
  ) {
    return 0.85
  }

  return 1.0
}

/**
 * Normaliza o fator de downforce da equipe em relação ao baseline de referência (85)
 */
export function getTeamAeroFactor(aeroDownforce?: number | null): number {
  if (typeof aeroDownforce !== 'number' || isNaN(aeroDownforce) || aeroDownforce <= 0) {
    return 1.0
  }
  const ratio = aeroDownforce / CANONICAL_AERO_PERFORMANCE_COEFFICIENTS.BASELINE_AERO_INDEX
  // Limites defensivos razoáveis: 0.70 a 1.30
  return Math.max(0.7, Math.min(1.3, Math.round(ratio * 1000) / 1000))
}

/**
 * Calcula o desgaste efetivo com a deadband de 8%:
 * W_eff = max(0, W - 8) / 92
 * Retorna valor entre 0.0 (sem penalidade) e 1.0 (desgaste 100%).
 */
export function calculateEffectiveAeroWearPct(wearPct: number): number {
  const boundedWear = Math.max(0, Math.min(100, wearPct))
  const deadband = CANONICAL_AERO_PERFORMANCE_COEFFICIENTS.DEADBAND_TOLERANCE_PCT
  if (boundedWear <= deadband) {
    return 0
  }
  return (boundedWear - deadband) / (100 - deadband)
}

export interface AeroLapPenaltyBreakdown {
  floorPenaltyS: number
  diffuserPenaltyS: number
  totalPenaltyS: number
  floorEffectiveWear: number
  diffuserEffectiveWear: number
  circuitSensitivity: number
  teamAeroFactor: number
}

/**
 * Função canônica ÚNICA de cálculo de perda de tempo por volta decorrente do desgaste
 * de assoalho e difusor instalados no carro.
 *
 * @param floorWearPct Desgaste do assoalho (0 = novo, 100 = totalmente gasto)
 * @param diffuserWearPct Desgaste do difusor (0 = novo, 100 = totalmente gasto)
 * @param circuitAeroSensitivity Sensibilidade do circuito (1.15, 0.85 ou 1.00)
 * @param teamAeroFactor Fator de downforce da equipe (aero / 85)
 * @returns Perda de tempo em segundos por volta (ex: +0.234s)
 */
export function calculateAeroComponentLapPenalty(
  floorWearPct: number,
  diffuserWearPct: number,
  circuitAeroSensitivity = 1.0,
  teamAeroFactor = 1.0,
): number {
  const breakdown = calculateAeroComponentLapPenaltyDetailed(
    floorWearPct,
    diffuserWearPct,
    circuitAeroSensitivity,
    teamAeroFactor,
  )
  return breakdown.totalPenaltyS
}

/**
 * Versão detalhada que expõe a contribuição separada de cada peça.
 */
export function calculateAeroComponentLapPenaltyDetailed(
  floorWearPct: number,
  diffuserWearPct: number,
  circuitAeroSensitivity = 1.0,
  teamAeroFactor = 1.0,
): AeroLapPenaltyBreakdown {
  const safeCircuitSens = Math.max(0.5, Math.min(2.0, circuitAeroSensitivity || 1.0))
  const safeTeamFactor = Math.max(0.5, Math.min(2.0, teamAeroFactor || 1.0))

  const effFloor = calculateEffectiveAeroWearPct(floorWearPct)
  const effDiffuser = calculateEffectiveAeroWearPct(diffuserWearPct)

  const exp = CANONICAL_AERO_PERFORMANCE_COEFFICIENTS.EXPONENT

  const floorPenalty =
    CANONICAL_AERO_PERFORMANCE_COEFFICIENTS.K_FLOOR_MAX_S *
    Math.pow(effFloor, exp) *
    safeCircuitSens *
    safeTeamFactor

  const diffuserPenalty =
    CANONICAL_AERO_PERFORMANCE_COEFFICIENTS.K_DIFFUSER_MAX_S *
    Math.pow(effDiffuser, exp) *
    safeCircuitSens *
    safeTeamFactor

  const total = floorPenalty + diffuserPenalty

  return {
    floorPenaltyS: Math.round(floorPenalty * 1000) / 1000,
    diffuserPenaltyS: Math.round(diffuserPenalty * 1000) / 1000,
    totalPenaltyS: Math.round(total * 1000) / 1000,
    floorEffectiveWear: Math.round(effFloor * 10000) / 10000,
    diffuserEffectiveWear: Math.round(effDiffuser * 10000) / 10000,
    circuitSensitivity: safeCircuitSens,
    teamAeroFactor: safeTeamFactor,
  }
}

/**
 * Converte condição percentual (100% = novo, 0% = destruído) em perda de tempo por volta
 */
export function calculateAeroPenaltyFromCondition(
  floorConditionPct: number,
  diffuserConditionPct: number,
  circuitAeroSensitivity = 1.0,
  teamAeroFactor = 1.0,
): number {
  const floorWear = Math.max(0, 100 - floorConditionPct)
  const diffuserWear = Math.max(0, 100 - diffuserConditionPct)
  return calculateAeroComponentLapPenalty(
    floorWear,
    diffuserWear,
    circuitAeroSensitivity,
    teamAeroFactor,
  )
}
