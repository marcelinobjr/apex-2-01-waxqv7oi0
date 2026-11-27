/**
 * APEX GP MANAGER 2.0 — SETUP-CAMBER-01A
 * MODELO FÍSICO CANÔNICO DA CAMBAGEM (CAMBER ANGLE)
 *
 * Responsável pelo cálculo físico determinístico e centralizado dos efeitos
 * da cambagem na dinâmica veicular de F1:
 * - Aderência lateral (curvas de média/alta velocidade sob rolagem da carroceria)
 * - Contato longitudinal (área de contato sob aceleração e frenagem em linha reta)
 * - Desgaste físico dos pneus e concentração de estresse no ombro interno
 * - Gradiente térmico no ombro interno do pneu (temperatura de carcaça)
 * - Sensibilidade às características do circuito (demandas lateral vs longitudinal)
 * - Sensibilidade aos compostos de pneu (Soft, Medium, Hard, Wet, Intermediate)
 * - Paridade absoluta entre piloto gerenciado (jogador) e adversários da IA
 */

import { type Circuit } from '@/data/game'
import { type TyreCompoundExtended } from '@/services/raceInteractiveModel'
import { type TrackWeatherState } from '@/services/raceInteractiveModel'

/**
 * Coeficientes canônicos homologados do modelo físico de cambagem
 */
export const CANONICAL_CAMBER_COEFFICIENTS = {
  // Limites da escala do jogo (1 a 10)
  LEVEL_MIN: 1,
  LEVEL_MAX: 10,
  LEVEL_DEFAULT: 5,

  // Limites físicos reais em graus de cambagem negativa F1 (° negativo)
  // Nível 1 = -1.00° (mais em pé / menos cambagem negativa)
  // Nível 10 = -3.80° (mais inclinado / máxima cambagem negativa)
  DEGREES_MIN_NEGATIVE: -1.0,
  DEGREES_MAX_NEGATIVE: -3.8,
  DEGREES_SPAN: 2.8, // |-3.8 - (-1.0)|

  // Sensibilidade base de aderência lateral por nível de cambagem (segundos/nível)
  BASE_LATERAL_PACE_GAIN_PER_LEVEL_S: 0.045,

  // Penalidade base de contato longitudinal (frenagem/tração) por nível acima do limiar
  BASE_LONGITUDINAL_LOSS_PER_LEVEL_S: 0.038,
  LONGITUDINAL_THRESHOLD_LEVEL: 3.0,

  // Fator base de desgaste por desalinhamento quadrático
  WEAR_QUADRATIC_COEFF: 0.012,
  WEAR_SHOULDER_EXCESS_COEFF: 0.024,
  SHOULDER_STRESS_THRESHOLD_LEVEL: 6.0,

  // Elevação térmica base (°C por nível de cambagem negativa)
  BASE_SHOULDER_TEMP_RISE_PER_LEVEL_C: 1.25,

  // Teto de impacto total no tempo de volta (limites defensivos)
  MAX_CAMBER_TIME_LOSS_S: 0.95,
} as const

/**
 * Características do circuito para resposta de cambagem
 */
export interface CircuitCamberCharacteristics {
  circuitId: string
  circuitName: string
  lateralDemandIndex: number // 0.70 a 1.35 (demanda de curvas de apoio lateral)
  longitudinalDemandIndex: number // 0.70 a 1.35 (demanda de frenagens e tração)
  optimalCamberLevel: number // Nível ótimo de cambagem (1.0 a 10.0)
  optimalCamberDegrees: number // Graus ótimos correspondentes (ex: -3.18°)
  circuitProfileLabel:
    | 'ALTA_LATERAL'
    | 'BAIXA_LATERAL_ALTA_FRENAGEM'
    | 'EQUILIBRADO'
    | 'URBANO_MISTO'
}

/**
 * Sensibilidade do composto de pneu à cambagem
 */
export interface CompoundCamberSensitivity {
  compound: TyreCompoundExtended
  wearSensitivity: number // Multiplicador de sensibilidade de desgaste
  thermalSensitivity: number // Multiplicador de estresse térmico
  wetContactPenaltyFactor: number // Penalidade adicional em pista molhada com cambagem extrema
}

/**
 * Entrada do cálculo físico de cambagem
 */
export interface CamberPhysicalInput {
  camberAngle: number // Nível 1 a 10 OU graus negativos (-3.8 a -1.0)
  circuit?: Circuit | string | null
  compound?: TyreCompoundExtended | null
  trackState?: TrackWeatherState | null
}

/**
 * Resultado detalhado do efeito físico canônico da cambagem
 */
export interface CamberPhysicalEffectResult {
  // Parâmetros normalizados de entrada
  camberLevel: number // 1.0 a 10.0
  camberDegrees: number // ex: -2.85°
  optimalCamberLevel: number // Nível ótimo para o circuito
  optimalCamberDegrees: number // Graus ótimos para o circuito
  deltaFromOptimal: number // (camberLevel - optimalCamberLevel)

  // Fatores adimensionais físicos
  lateralGripFactor: number // >= 1.0 quando cambagem aumenta apoio lateral
  longitudinalContactFactor: number // <= 1.0 quando cambagem excessiva reduz contato longitudinal
  tyreWearMultiplier: number // >= 1.0 multiplicador de taxa de desgaste físico
  innerShoulderTempDeltaC: number // Elevação térmica no ombro interno (°C)

  // Componentes de tempo de volta em segundos
  lateralPaceGainS: number // Ganho de tempo em curvas (negativo = mais rápido)
  longitudinalPaceLossS: number // Perda de tempo em frenagem/retas (positivo = mais lento)
  thermalDegradationPaceLossS: number // Perda de tempo por superaquecimento/estresse térmico
  netLapTimeDeltaS: number // Efeito líquido final na volta (s) relativo ao ótimo

  // Metadados diagnósticos determinísticos
  circuitCharacteristics: CircuitCamberCharacteristics
  isOptimalWindow: boolean // True se dentro de +/- 0.5 níveis do ideal
  diagnosticSummary: string
}

/**
 * Converte nível da escala de setup (1 a 10) para graus físicos negativos (°).
 * Nível 1 = -1.00°
 * Nível 5 = -2.24°
 * Nível 10 = -3.80°
 */
export function camberLevelToDegrees(level: number): number {
  const boundedLevel = Math.max(
    CANONICAL_CAMBER_COEFFICIENTS.LEVEL_MIN,
    Math.min(CANONICAL_CAMBER_COEFFICIENTS.LEVEL_MAX, level),
  )
  const fraction =
    (boundedLevel - CANONICAL_CAMBER_COEFFICIENTS.LEVEL_MIN) /
    (CANONICAL_CAMBER_COEFFICIENTS.LEVEL_MAX - CANONICAL_CAMBER_COEFFICIENTS.LEVEL_MIN)
  const deg =
    CANONICAL_CAMBER_COEFFICIENTS.DEGREES_MIN_NEGATIVE -
    fraction * CANONICAL_CAMBER_COEFFICIENTS.DEGREES_SPAN
  return Math.round(deg * 100) / 100
}

/**
 * Converte graus físicos negativos (ex: -3.5°) para a escala de setup (1 a 10).
 */
export function camberDegreesToLevel(degrees: number): number {
  const boundedDegrees = Math.max(
    CANONICAL_CAMBER_COEFFICIENTS.DEGREES_MAX_NEGATIVE,
    Math.min(CANONICAL_CAMBER_COEFFICIENTS.DEGREES_MIN_NEGATIVE, degrees),
  )
  const fraction =
    (CANONICAL_CAMBER_COEFFICIENTS.DEGREES_MIN_NEGATIVE - boundedDegrees) /
    CANONICAL_CAMBER_COEFFICIENTS.DEGREES_SPAN
  const level =
    CANONICAL_CAMBER_COEFFICIENTS.LEVEL_MIN +
    fraction * (CANONICAL_CAMBER_COEFFICIENTS.LEVEL_MAX - CANONICAL_CAMBER_COEFFICIENTS.LEVEL_MIN)
  return Math.round(level * 10) / 10
}

/**
 * Normaliza qualquer entrada de cambagem (seja 1..10 ou graus negativos como -3.2°).
 */
export function normalizeCamberInput(camberAngle: number): {
  level: number
  degrees: number
} {
  if (typeof camberAngle !== 'number' || isNaN(camberAngle)) {
    return {
      level: CANONICAL_CAMBER_COEFFICIENTS.LEVEL_DEFAULT,
      degrees: camberLevelToDegrees(CANONICAL_CAMBER_COEFFICIENTS.LEVEL_DEFAULT),
    }
  }

  // Se o valor for negativo (ex: -3.5, -2.0), interpreta como graus e converte para nível
  if (camberAngle <= 0) {
    const deg = Math.max(
      CANONICAL_CAMBER_COEFFICIENTS.DEGREES_MAX_NEGATIVE,
      Math.min(CANONICAL_CAMBER_COEFFICIENTS.DEGREES_MIN_NEGATIVE, camberAngle),
    )
    return {
      level: camberDegreesToLevel(deg),
      degrees: Math.round(deg * 100) / 100,
    }
  }

  // Se for positivo (escala de setup 1 a 10)
  const lvl = Math.max(
    CANONICAL_CAMBER_COEFFICIENTS.LEVEL_MIN,
    Math.min(CANONICAL_CAMBER_COEFFICIENTS.LEVEL_MAX, camberAngle),
  )
  return {
    level: Math.round(lvl * 10) / 10,
    degrees: camberLevelToDegrees(lvl),
  }
}

/**
 * Conjuntos canônicos de pistas por perfil dinâmico de cambagem
 */
const HIGH_LATERAL_TRACKS = new Set([
  'CIR-0003', // Suzuka (esses rápidos, alta carga lateral)
  'CIR-0012', // Silverstone (Maggotts/Becketts, Copse, Stowe)
  'CIR-0009', // Barcelona (Curva 3, Curva 9)
  'CIR-0014', // Spa (Eau Rouge/Raidillon, Pouhon, Blanchimont)
  'CIR-0015', // Zandvoort (curvas inclinadas Tarzan, Hugenholtz)
  'CIR-0023', // Lusail (curvas encadeadas de altíssima velocidade)
  'CIR-0013', // Hungaroring (sequência contínua de apoio)
])

const LOW_LATERAL_HIGH_BRAKING_TRACKS = new Set([
  'CIR-0016', // Monza (Retas longas, chicanes fortes, pouca curva longa)
  'CIR-0011', // Red Bull Ring (3 freadas violentas, retas)
  'CIR-0007', // Montreal (Retas, chicanes, frenagens fortes)
  'CIR-0017', // Baku (Maior reta do ano, frenagens em 90 graus)
  'CIR-0022', // Las Vegas (Strip veloz com curvas lentas)
])

/**
 * Avalia as características físicas do traçado para a calibragem da cambagem.
 */
export function getCircuitCamberCharacteristics(
  circuit?: Circuit | string | null,
): CircuitCamberCharacteristics {
  if (!circuit) {
    return {
      circuitId: 'DEFAULT',
      circuitName: 'Traçado Padrão',
      lateralDemandIndex: 1.0,
      longitudinalDemandIndex: 1.0,
      optimalCamberLevel: 5.0,
      optimalCamberDegrees: camberLevelToDegrees(5.0),
      circuitProfileLabel: 'EQUILIBRADO',
    }
  }

  const id = typeof circuit === 'string' ? circuit : circuit.id || ''
  const name = typeof circuit === 'object' && circuit ? circuit.nome || '' : id
  const nameUpper = name.toUpperCase()

  let lateralDemand = 1.0
  let longitudinalDemand = 1.0
  let profile: CircuitCamberCharacteristics['circuitProfileLabel'] = 'EQUILIBRADO'

  if (
    HIGH_LATERAL_TRACKS.has(id) ||
    nameUpper.includes('SILVERSTONE') ||
    nameUpper.includes('SUZUKA') ||
    nameUpper.includes('SPA') ||
    nameUpper.includes('ZANDVOORT') ||
    nameUpper.includes('LUSAIL') ||
    nameUpper.includes('BARCELONA')
  ) {
    lateralDemand = 1.28
    longitudinalDemand = 0.82
    profile = 'ALTA_LATERAL'
  } else if (
    LOW_LATERAL_HIGH_BRAKING_TRACKS.has(id) ||
    nameUpper.includes('MONZA') ||
    nameUpper.includes('BAKU') ||
    nameUpper.includes('RED BULL RING') ||
    nameUpper.includes('MONTREAL') ||
    nameUpper.includes('GILLES-VILLENEUVE') ||
    nameUpper.includes('LAS VEGAS')
  ) {
    lateralDemand = 0.74
    longitudinalDemand = 1.26
    profile = 'BAIXA_LATERAL_ALTA_FRENAGEM'
  } else if (
    nameUpper.includes('MONACO') ||
    nameUpper.includes('MARINA BAY') ||
    nameUpper.includes('MIAMI') ||
    (typeof circuit === 'object' && circuit?.tipo?.toLowerCase().includes('urban'))
  ) {
    lateralDemand = 0.95
    longitudinalDemand = 1.15
    profile = 'URBANO_MISTO'
  }

  // Nível ótimo de cambagem no circuito:
  // Traçados de alta lateral exigem cambagem mais negativa (nível ~ 7.5 a 8.2)
  // Traçados de baixa lateral e frenagens fortes exigem menos cambagem negativa (nível ~ 3.2 a 3.8)
  // Traçados equilibrados centram no nível 5.0
  const optimalLevelRaw = 5.0 + (lateralDemand - 1.0) * 8.5 - (longitudinalDemand - 1.0) * 4.2
  const optimalLevel =
    Math.round(
      Math.max(
        CANONICAL_CAMBER_COEFFICIENTS.LEVEL_MIN + 1,
        Math.min(CANONICAL_CAMBER_COEFFICIENTS.LEVEL_MAX - 1, optimalLevelRaw),
      ) * 10,
    ) / 10

  return {
    circuitId: id || 'CIR-GENERIC',
    circuitName: name || 'Circuito',
    lateralDemandIndex: Math.round(lateralDemand * 100) / 100,
    longitudinalDemandIndex: Math.round(longitudinalDemand * 100) / 100,
    optimalCamberLevel: optimalLevel,
    optimalCamberDegrees: camberLevelToDegrees(optimalLevel),
    circuitProfileLabel: profile,
  }
}

/**
 * Retorna a sensibilidade do composto de pneu para efeitos de cambagem.
 */
export function getCompoundCamberSensitivity(
  compound?: TyreCompoundExtended | null,
): CompoundCamberSensitivity {
  const normCompound: TyreCompoundExtended = compound || 'MEDIUM'

  switch (normCompound) {
    case 'SOFT':
      return {
        compound: 'SOFT',
        wearSensitivity: 1.25, // Borracha macia sofre aceleração térmica e desgaste no ombro
        thermalSensitivity: 1.3,
        wetContactPenaltyFactor: 1.0,
      }
    case 'HARD':
      return {
        compound: 'HARD',
        wearSensitivity: 0.8, // Carcaça mais rígida tolera melhor o desalinhamento
        thermalSensitivity: 0.85,
        wetContactPenaltyFactor: 1.0,
      }
    case 'INTERMEDIATE':
      return {
        compound: 'INTERMEDIATE',
        wearSensitivity: 1.05,
        thermalSensitivity: 1.0,
        wetContactPenaltyFactor: 1.35, // Em pista molhada, cambagem extrema reduz área de evacuação de água
      }
    case 'WET':
      return {
        compound: 'WET',
        wearSensitivity: 1.1,
        thermalSensitivity: 0.95,
        wetContactPenaltyFactor: 1.6, // Pneu de chuva extrema precisa de máxima área de contato para evitar aquaplanagem
      }
    case 'MEDIUM':
    default:
      return {
        compound: 'MEDIUM',
        wearSensitivity: 1.0,
        thermalSensitivity: 1.0,
        wetContactPenaltyFactor: 1.0,
      }
  }
}

/**
 * CALCULA O EFEITO FÍSICO CENTRAL E DETERMINÍSTICO DA CAMBAGEM
 *
 * Utilizado de forma unificada e canônica tanto para o carro do jogador quanto para a IA:
 * 1. Mapeia cambagem em graus físicos e nível normalizado (1 a 10).
 * 2. Avalia as demandas do circuito (lateral vs longitudinal).
 * 3. Modela o compromisso físico (trade-off):
 *    - Mais cambagem negativa (+Nível): melhora aderência lateral em curvas sob rolagem,
 *      mas piora contato longitudinal em frenagem/retas, eleva desgaste e temperatura do ombro interno.
 *    - Menos cambagem negativa (-Nível): melhora contato longitudinal em retas e frenagem,
 *      mas perde apoio lateral em curvas de média/alta velocidade.
 * 4. Nenhum valor extremo é universalmente vantajoso.
 * 5. Pistas distintas possuem ótimos distintos.
 */
export function calculateCamberPhysicalEffects(
  input: CamberPhysicalInput,
): CamberPhysicalEffectResult {
  const { level: camberLevel, degrees: camberDegrees } = normalizeCamberInput(input.camberAngle)
  const circuitChar = getCircuitCamberCharacteristics(input.circuit)
  const compoundSens = getCompoundCamberSensitivity(input.compound)

  const optimalLvl = circuitChar.optimalCamberLevel
  const deltaFromOptimal = Math.round((camberLevel - optimalLvl) * 10) / 10
  const absDelta = Math.abs(deltaFromOptimal)

  // 1. Ganho de aderência lateral (em relação ao nível neutro 5.0)
  // Valores maiores que 5 aumentam apoio lateral; valores menores reduzem
  const lateralGripRel = ((camberLevel - 5.0) / 5.0) * 0.05 * circuitChar.lateralDemandIndex
  const lateralGripFactor = Math.round((1.0 + lateralGripRel) * 1000) / 1000

  // Ganho em segundos no tempo de volta decorrente do apoio lateral
  // (sinal negativo = tempo menor / mais veloz nas curvas)
  const lateralPaceGainS =
    Math.round(
      -(camberLevel - 5.0) *
        CANONICAL_CAMBER_COEFFICIENTS.BASE_LATERAL_PACE_GAIN_PER_LEVEL_S *
        circuitChar.lateralDemandIndex *
        1000,
    ) / 1000

  // 2. Perda de contato longitudinal (frenagem e tração em retas)
  // Cambagem negativa acentuada (acima do limiar 3.0) reduz a área de contato em linha reta
  const longExcess = Math.max(
    0,
    camberLevel - CANONICAL_CAMBER_COEFFICIENTS.LONGITUDINAL_THRESHOLD_LEVEL,
  )
  const longContactRel = (longExcess / 7.0) * 0.045 * circuitChar.longitudinalDemandIndex
  const longitudinalContactFactor = Math.round(Math.max(0.85, 1.0 - longContactRel) * 1000) / 1000

  // Perda em segundos no tempo de volta decorrente de pior frenagem / aceleração reta
  // (positivo = tempo maior / mais lento)
  const longitudinalPaceLossS =
    Math.round(
      longExcess *
        CANONICAL_CAMBER_COEFFICIENTS.BASE_LONGITUDINAL_LOSS_PER_LEVEL_S *
        circuitChar.longitudinalDemandIndex *
        1000,
    ) / 1000

  // 3. Efeito da lâmina d'água / pista molhada
  // Em pista molhada, cambagem agressiva reduz a área dos sulcos em contato plano,
  // aumentando ligeiramente o risco e a perda de aderência
  let wetPacePenaltyS = 0
  if (
    input.trackState &&
    typeof input.trackState.trackWaterDepthMm === 'number' &&
    input.trackState.trackWaterDepthMm > 0.4
  ) {
    if (camberLevel > 6.0) {
      wetPacePenaltyS = (camberLevel - 6.0) * 0.04 * compoundSens.wetContactPenaltyFactor
    }
  }

  // 4. Desgaste físico dos pneus e gradiente térmico
  // O desgaste aumenta de forma quadrática conforme o afastamento do ótimo da pista,
  // com penalidade extra de ombro interno para cambagem alta
  const shoulderStressExcess = Math.max(
    0,
    camberLevel - CANONICAL_CAMBER_COEFFICIENTS.SHOULDER_STRESS_THRESHOLD_LEVEL,
  )
  const wearRel =
    CANONICAL_CAMBER_COEFFICIENTS.WEAR_QUADRATIC_COEFF * Math.pow(absDelta, 1.6) +
    CANONICAL_CAMBER_COEFFICIENTS.WEAR_SHOULDER_EXCESS_COEFF * shoulderStressExcess
  const tyreWearMultiplier =
    Math.round((1.0 + wearRel * compoundSens.wearSensitivity) * 1000) / 1000

  // Elevação térmica no ombro interno (°C acima da temperatura média de banda)
  const shoulderTempDeltaC =
    Math.round(
      (camberLevel - CANONICAL_CAMBER_COEFFICIENTS.LEVEL_MIN) *
        CANONICAL_CAMBER_COEFFICIENTS.BASE_SHOULDER_TEMP_RISE_PER_LEVEL_C *
        circuitChar.lateralDemandIndex *
        compoundSens.thermalSensitivity *
        10,
    ) / 10

  // Perda de ritmo por degradação térmica do ombro interno sob alta cambagem
  const thermalPaceLossS =
    shoulderStressExcess > 0
      ? Math.round(shoulderStressExcess * 0.025 * compoundSens.thermalSensitivity * 1000) / 1000
      : 0

  // 5. Tempo de volta líquido relativo ao acerto ótimo (netLapTimeDeltaS)
  // No ponto ótimo (camberLevel === optimalLvl), o efeito líquido de desvio é 0.000s
  // O afastamento gera uma curva parabólica assimétrica
  const baselineOptimalGain =
    -(optimalLvl - 5.0) *
    CANONICAL_CAMBER_COEFFICIENTS.BASE_LATERAL_PACE_GAIN_PER_LEVEL_S *
    circuitChar.lateralDemandIndex
  const baselineOptimalLongLoss =
    Math.max(0, optimalLvl - CANONICAL_CAMBER_COEFFICIENTS.LONGITUDINAL_THRESHOLD_LEVEL) *
    CANONICAL_CAMBER_COEFFICIENTS.BASE_LONGITUDINAL_LOSS_PER_LEVEL_S *
    circuitChar.longitudinalDemandIndex

  const rawNetDeltaS =
    lateralPaceGainS +
    longitudinalPaceLossS +
    thermalPaceLossS +
    wetPacePenaltyS -
    (baselineOptimalGain + baselineOptimalLongLoss)

  // O tempo em relação ao ótimo nunca pode ser melhor que o ótimo
  const netLapTimeDeltaS =
    Math.round(
      Math.max(
        0,
        Math.min(
          CANONICAL_CAMBER_COEFFICIENTS.MAX_CAMBER_TIME_LOSS_S,
          rawNetDeltaS + (absDelta > 0.5 ? Math.pow(absDelta, 1.4) * 0.035 : 0),
        ),
      ) * 1000,
    ) / 1000

  const isOptimalWindow = absDelta <= 0.6

  // Resumo diagnóstico em português
  let diagnosticSummary: string
  if (isOptimalWindow) {
    diagnosticSummary = `Cambagem equilibrada para ${circuitChar.circuitName} (Nível ${camberLevel} / ${camberDegrees}° vs ótimo ${optimalLvl}). Excelente distribuição entre apoio em curva e tração.`
  } else if (camberLevel > optimalLvl) {
    diagnosticSummary = `Excesso de cambagem negativa (Nível ${camberLevel} / ${camberDegrees}° vs ótimo ${optimalLvl}). Ganho marginal em curvas rápidas (+${((lateralGripFactor - 1) * 100).toFixed(1)}% lateral) anulado por perda de tração/frenagem (+${longitudinalPaceLossS.toFixed(3)}s), superaquecimento de ombro (+${shoulderTempDeltaC}°C) e desgaste acelerado (${tyreWearMultiplier.toFixed(2)}x).`
  } else {
    diagnosticSummary = `Cambagem negativa insuficiente (Nível ${camberLevel} / ${camberDegrees}° vs ótimo ${optimalLvl}). Bom contato longitudinal em retas, mas perda de sustentação lateral em curvas de apoio (+${absDelta * 0.05}s/volta).`
  }

  return {
    camberLevel,
    camberDegrees,
    optimalCamberLevel: optimalLvl,
    optimalCamberDegrees: circuitChar.optimalCamberDegrees,
    deltaFromOptimal,
    lateralGripFactor,
    longitudinalContactFactor,
    tyreWearMultiplier,
    innerShoulderTempDeltaC: shoulderTempDeltaC,
    lateralPaceGainS,
    longitudinalPaceLossS,
    thermalDegradationPaceLossS: thermalPaceLossS,
    netLapTimeDeltaS,
    circuitCharacteristics: circuitChar,
    isOptimalWindow,
    diagnosticSummary,
  }
}

/**
 * Exportação consolidada do serviço
 */
export const camberPhysicalModel = {
  coefficients: CANONICAL_CAMBER_COEFFICIENTS,
  levelToDegrees: camberLevelToDegrees,
  degreesToLevel: camberDegreesToLevel,
  normalizeInput: normalizeCamberInput,
  getCircuitCharacteristics: getCircuitCamberCharacteristics,
  getCompoundSensitivity: getCompoundCamberSensitivity,
  calculateEffects: calculateCamberPhysicalEffects,
}
