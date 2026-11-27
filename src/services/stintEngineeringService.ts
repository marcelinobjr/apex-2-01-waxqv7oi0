/**
 * APEX GP Manager 2.0 — Stint Engineering Analysis Model & Service
 * Rodada TL1-PNEUS-SETUP-01B2A: "Análise de engenharia após os stints"
 *
 * Baseado estritamente nas regras e contratos de v0.0.143:
 * - Reutiliza dados canônicos já registrados por runPracticeStint (PracticeStint, FreePracticeSessionData).
 * - Suporte independente para Carro 1 e Carro 2.
 * - Cinco parâmetros homologados: Ângulo da asa, Altura do solo, Rigidez antitorção,
 *   Relação de marchas, Distribuição de freios (NÃO inclui cambagem).
 * - Distingue medições reais vs inferências técnicas.
 * - Comparação entre stints com limitações de comparabilidade explícitas quando as variáveis
 *   (composto, água, linha seca, combustível, desgaste) divergirem.
 * - Sugestões direcionais (não revela setup ótimo exato).
 * - Totalmente reconstruível a partir dos dados persistidos da sessão.
 */

import type { Circuit } from '@/data/game'
import { findCanonicalDriver } from '@/data/game'
import type {
  CarMechanicalSetup,
  FreePracticeSessionData,
  PracticeStint,
} from '@/services/weekendModel'
import { evaluateSetupCloseness, getCircuitIdealSetup } from '@/services/weekendStateService'
import {
  calculateCamberPhysicalEffects,
  camberLevelToDegrees,
  getCircuitCamberCharacteristics,
  normalizeCamberInput,
} from '@/services/camberPhysicalModel'

export interface ParameterDiagnostic {
  paramKey:
    | 'aeroWingAngle'
    | 'rideHeight'
    | 'antiRollStiffness'
    | 'gearRatioBias'
    | 'brakeBias'
    | 'camberAngle'
  paramLabel: string
  currentValue: number
  unit?: string
  status: 'OTIMO' | 'ACEITAVEL' | 'DESCALIBRADO'
  direction?: 'AUMENTAR' | 'DIMINUIR' | 'MANTER'
  observation: string
  isDirectMeasurement: false // Todas as avaliações de acerto são inferências técnicas
}

export interface StintPaceEvolution {
  outLapTimeS?: number
  inLapTimeS?: number
  flyingLapsCount: number
  bestLapS: number
  bestLapNumber: number
  averageFlyingPaceS: number
  firstFlyingLapS?: number
  lastFlyingLapS?: number
  paceEvolutionDeltaS: number // lastFlyingLap - firstFlyingLap (>0 = degradação, <0 = evolução/adaptação)
  tyreWearInitialPct: number
  tyreWearFinalPct: number
  tyreWearDeltaPct: number
}

export interface StintComparisonItem {
  referenceStintId: string
  referenceStintIndex: number
  isDirectComparisonValid: boolean
  validityNotes: string[]
  deltaBestLapS: number // stintAtual.bestLapS - refStint.bestLapS (<0 = stint atual mais rápido)
  deltaAveragePaceS: number
  setupDifferences: Array<{
    paramKey:
      | 'aeroWingAngle'
      | 'rideHeight'
      | 'antiRollStiffness'
      | 'gearRatioBias'
      | 'brakeBias'
      | 'camberAngle'
    paramLabel: string
    currentValue: number
    refValue: number
    delta: number
  }>
  environmentalFactors: {
    sameCompound: boolean
    currentCompound: string
    refCompound: string
    tyreConditionVariance: string
    waterDepthDeltaMm?: number
    dryLineDeltaPct?: number
  }
}

export interface DirectionalSuggestion {
  id: string
  parameter:
    | 'aeroWingAngle'
    | 'rideHeight'
    | 'antiRollStiffness'
    | 'gearRatioBias'
    | 'brakeBias'
    | 'camberAngle'
  parameterLabel: string
  action: 'AUMENTAR' | 'DIMINUIR'
  intensity: 'LEVE' | 'MODERADO'
  reasoning: string
}

/**
 * TL1-PNEUS-SETUP-01B2B1: Impressão simulada do piloto sobre o comportamento do carro.
 * Identificada como interpretação subjetiva simulada do piloto, baseada estritamente
 * em evidências concretas do stint (balanço, ritmo, pneus, setup físico).
 */
export interface DriverStintImpression {
  id: string
  topic: 'BALANCE' | 'TYRES' | 'STABILITY' | 'GEARING'
  observation: string
  driverPerspective: string
  supportingEvidence: string
  isSimulatedInterpretation: true
}

export interface EngineeringAnalysisReport {
  carIndex: 1 | 2
  driverId: string
  stintId: string
  stintNumber: number
  program: string
  timestamp: string
  // 1. Setup efetivamente utilizado
  setupUsed: {
    aeroWingAngle: number
    rideHeight: number
    antiRollStiffness: number
    gearRatioBias: number
    brakeBias: number
    camberAngle?: number
  }
  // 2. Pontuação real de balanço do acerto
  balanceScorePct: number
  driverConfidencePct?: number
  setupSweetSpotProgressPct?: number
  // 3. Tempo de volta e evolução dentro do stint (medições reais)
  paceEvolution: StintPaceEvolution
  // 4. Comparativo com stints anteriores
  previousStintsComparison: StintComparisonItem[]
  // 5. Diagnóstico técnico dos 5 parâmetros homologados (inferências técnicas)
  diagnostics: ParameterDiagnostic[]
  // 6. Uma ou duas sugestões direcionais para o próximo teste
  directionalSuggestions: DirectionalSuggestion[]
  // 7. TL1-PNEUS-SETUP-01B2B1: Até duas impressões simuladas do piloto sobre o comportamento do carro
  driverImpressions: DriverStintImpression[]
}

/**
 * Mapeamento e rótulos dos cinco parâmetros mecânicos homologados na v0.0.143
 */
export const HOMOLOGATED_SETUP_PARAMS = [
  { key: 'aeroWingAngle', label: 'Ângulo da asa', min: 1, max: 10, unit: 'nível' },
  { key: 'rideHeight', label: 'Altura do solo', min: 1, max: 10, unit: 'nível' },
  { key: 'antiRollStiffness', label: 'Rigidez antitorção', min: 1, max: 10, unit: 'nível' },
  { key: 'gearRatioBias', label: 'Relação de marchas', min: 1, max: 10, unit: 'nível' },
  { key: 'brakeBias', label: 'Distribuição de freios', min: 50, max: 65, unit: '%' },
  { key: 'camberAngle', label: 'Ângulo de cambagem', min: 1, max: 10, unit: 'nível' },
] as const

/**
 * Gera a análise completa de engenharia para um stint concluído específico ou o mais recente do carro.
 */
export function buildStintEngineeringAnalysis(
  sessionData: FreePracticeSessionData,
  carIndex: 1 | 2,
  circuit: Circuit,
  targetStintId?: string,
): EngineeringAnalysisReport | null {
  const carKey = carIndex === 1 ? 'car1' : 'car2'
  const stints = sessionData.stintsHistory?.[carKey] || []
  if (stints.length === 0) {
    return null
  }

  // Localiza o stint alvo ou pega o último executado
  const stintIndex = targetStintId
    ? stints.findIndex((s) => s.id === targetStintId)
    : stints.length - 1

  if (stintIndex < 0) {
    return null
  }

  const stint = stints[stintIndex]
  const feedback = sessionData.feedback?.[carKey]
  const ideal = getCircuitIdealSetup(circuit)

  // 1. Setup efetivamente utilizado no stint (respeita snapshot: inclui cambagem se presente)
  const setupUsed: {
    aeroWingAngle: number
    rideHeight: number
    antiRollStiffness: number
    gearRatioBias: number
    brakeBias: number
    camberAngle?: number
  } = {
    aeroWingAngle: stint.setup.aeroWingAngle,
    rideHeight: stint.setup.rideHeight,
    antiRollStiffness: stint.setup.antiRollStiffness,
    gearRatioBias: stint.setup.gearRatioBias,
    brakeBias: stint.setup.brakeBias,
  }
  if (typeof stint.setup.camberAngle === 'number' && !isNaN(stint.setup.camberAngle)) {
    setupUsed.camberAngle = stint.setup.camberAngle
  }

  // 2. Avaliação de balanço real do acerto usado no stint
  const closeness = evaluateSetupCloseness(stint.setup, ideal)
  const balanceScorePct = closeness.scorePct

  // 3. Evolução de ritmo dentro do stint (Medições Reais)
  const flyingLaps = stint.laps.filter((l) => !l.isOutLap && !l.isInLap)
  const candidateLaps = flyingLaps.length > 0 ? flyingLaps : stint.laps

  let bestLapS = stint.bestLapS || 0
  let bestLapNumber = 1
  if (candidateLaps.length > 0) {
    const minLap = candidateLaps.reduce((prev, curr) =>
      curr.lapTimeS < prev.lapTimeS ? curr : prev,
    )
    bestLapS = minLap.lapTimeS
    bestLapNumber = minLap.lapNumber
  }

  const outLap = stint.laps.find((l) => l.isOutLap)
  const inLap = stint.laps.find((l) => l.isInLap)
  const avgFlyingPace =
    candidateLaps.length > 0
      ? candidateLaps.reduce((acc, l) => acc + l.lapTimeS, 0) / candidateLaps.length
      : bestLapS

  const firstFlying = candidateLaps[0]
  const lastFlying = candidateLaps[candidateLaps.length - 1]
  const paceEvolutionDeltaS =
    firstFlying && lastFlying && candidateLaps.length > 1
      ? Math.round((lastFlying.lapTimeS - firstFlying.lapTimeS) * 1000) / 1000
      : 0

  const initialWear = stint.laps[0]?.tyreWearPct ?? 0
  const finalWear =
    stint.tyreWearAtEndPct ?? stint.laps[stint.laps.length - 1]?.tyreWearPct ?? initialWear

  const paceEvolution: StintPaceEvolution = {
    outLapTimeS: outLap?.lapTimeS,
    inLapTimeS: inLap?.lapTimeS,
    flyingLapsCount: candidateLaps.length,
    bestLapS: Math.round(bestLapS * 1000) / 1000,
    bestLapNumber,
    averageFlyingPaceS: Math.round(avgFlyingPace * 1000) / 1000,
    firstFlyingLapS: firstFlying?.lapTimeS,
    lastFlyingLapS: lastFlying?.lapTimeS,
    paceEvolutionDeltaS,
    tyreWearInitialPct: Math.round(initialWear * 10) / 10,
    tyreWearFinalPct: Math.round(finalWear * 10) / 10,
    tyreWearDeltaPct: Math.round((finalWear - initialWear) * 10) / 10,
  }

  // 4. Comparativo com stints anteriores deste mesmo carro
  const previousStintsComparison: StintComparisonItem[] = []
  for (let i = 0; i < stintIndex; i++) {
    const prevStint = stints[i]
    const validityNotes: string[] = []

    // Checagem de composto
    const sameCompound = prevStint.compound === stint.compound
    if (!sameCompound) {
      validityNotes.push(
        `Compostos distintos (${prevStint.compound} vs ${stint.compound}): ritmo não é diretamente comparável.`,
      )
    }

    // Checagem de desgaste inicial
    const prevInitialWear = prevStint.laps[0]?.tyreWearPct ?? 0
    if (Math.abs(initialWear - prevInitialWear) > 15) {
      validityNotes.push(
        `Diferença expressiva no desgaste inicial dos pneus (${prevInitialWear.toFixed(0)}% vs ${initialWear.toFixed(0)}%).`,
      )
    }

    // Checagem de programa de treino
    if (prevStint.program !== stint.program) {
      validityNotes.push(
        `Programas de teste diferentes (${prevStint.program} vs ${stint.program}): cargas de combustível e planos de volta variam.`,
      )
    }

    // Checagem de clima / pista física
    const currentWater = sessionData.trackPhysicalState?.trackWaterDepthMm ?? 0
    const currentDryLine = sessionData.trackPhysicalState?.dryLineFormationPct ?? 100
    if (currentWater > 0.5) {
      validityNotes.push(`Presença de lâmina d'água (${currentWater.toFixed(2)}mm) afeta o ritmo.`)
    }

    // Deltas de acerto entre stints
    const setupDifferences = [
      {
        paramKey: 'aeroWingAngle' as const,
        paramLabel: 'Ângulo da asa',
        currentValue: stint.setup.aeroWingAngle,
        refValue: prevStint.setup.aeroWingAngle,
        delta: stint.setup.aeroWingAngle - prevStint.setup.aeroWingAngle,
      },
      {
        paramKey: 'rideHeight' as const,
        paramLabel: 'Altura do solo',
        currentValue: stint.setup.rideHeight,
        refValue: prevStint.setup.rideHeight,
        delta: stint.setup.rideHeight - prevStint.setup.rideHeight,
      },
      {
        paramKey: 'antiRollStiffness' as const,
        paramLabel: 'Rigidez antitorção',
        currentValue: stint.setup.antiRollStiffness,
        refValue: prevStint.setup.antiRollStiffness,
        delta: stint.setup.antiRollStiffness - prevStint.setup.antiRollStiffness,
      },
      {
        paramKey: 'gearRatioBias' as const,
        paramLabel: 'Relação de marchas',
        currentValue: stint.setup.gearRatioBias,
        refValue: prevStint.setup.gearRatioBias,
        delta: stint.setup.gearRatioBias - prevStint.setup.gearRatioBias,
      },
      {
        paramKey: 'brakeBias' as const,
        paramLabel: 'Distribuição de freios',
        currentValue: stint.setup.brakeBias,
        refValue: prevStint.setup.brakeBias,
        delta: stint.setup.brakeBias - prevStint.setup.brakeBias,
      },
      ...(typeof stint.setup.camberAngle === 'number' &&
      typeof prevStint.setup.camberAngle === 'number'
        ? [
            {
              paramKey: 'camberAngle' as const,
              paramLabel: 'Ângulo de cambagem',
              currentValue: stint.setup.camberAngle,
              refValue: prevStint.setup.camberAngle,
              delta: stint.setup.camberAngle - prevStint.setup.camberAngle,
            },
          ]
        : []),
    ].filter((diff) => diff.delta !== 0)

    const isDirectComparisonValid = validityNotes.length === 0
    const prevBest = prevStint.bestLapS || 0
    const deltaBestLapS =
      prevBest > 0 && bestLapS > 0 ? Math.round((bestLapS - prevBest) * 1000) / 1000 : 0
    const prevAvg = prevStint.averagePaceS || 0
    const deltaAveragePaceS =
      prevAvg > 0 && avgFlyingPace > 0 ? Math.round((avgFlyingPace - prevAvg) * 1000) / 1000 : 0

    previousStintsComparison.push({
      referenceStintId: prevStint.id,
      referenceStintIndex: i + 1,
      isDirectComparisonValid,
      validityNotes,
      deltaBestLapS,
      deltaAveragePaceS,
      setupDifferences,
      environmentalFactors: {
        sameCompound,
        currentCompound: stint.compound,
        refCompound: prevStint.compound,
        tyreConditionVariance: `${Math.abs(initialWear - prevInitialWear).toFixed(0)}% delta inicial`,
        waterDepthDeltaMm: currentWater,
        dryLineDeltaPct: currentDryLine,
      },
    })
  }

  // 5. Diagnóstico técnico detalhado dos 5 parâmetros homologados
  const diagnostics: ParameterDiagnostic[] = []

  // Ângulo da asa
  const aeroDiff = stint.setup.aeroWingAngle - ideal.aeroWingAngle
  let aeroStatus: ParameterDiagnostic['status'] = 'OTIMO'
  let aeroDir: ParameterDiagnostic['direction'] = 'MANTER'
  let aeroObs = 'Carga aerodinâmica bem equilibrada com a demanda de curvas e retas da pista.'

  if (Math.abs(aeroDiff) >= 3) {
    aeroStatus = 'DESCALIBRADO'
    if (aeroDiff < 0) {
      aeroDir = 'AUMENTAR'
      aeroObs =
        'Déficit acentuado de pressão aerodinâmica; carro perde aderência nas seções de média/alta velocidade.'
    } else {
      aeroDir = 'DIMINUIR'
      aeroObs =
        'Arrasto aerodinâmico excessivo limitando a aceleração em retas e velocidade terminal.'
    }
  } else if (Math.abs(aeroDiff) >= 1) {
    aeroStatus = 'ACEITAVEL'
    if (aeroDiff < 0) {
      aeroDir = 'AUMENTAR'
      aeroObs = 'Leve falta de apoio em curvas velozes; potencial ganho com mais asa.'
    } else {
      aeroDir = 'DIMINUIR'
      aeroObs = 'Ligeiro excesso de arrasto; possível ganho de velocidade com asa um pouco menor.'
    }
  }
  diagnostics.push({
    paramKey: 'aeroWingAngle',
    paramLabel: 'Ângulo da asa',
    currentValue: stint.setup.aeroWingAngle,
    unit: 'nível',
    status: aeroStatus,
    direction: aeroDir,
    observation: aeroObs,
    isDirectMeasurement: false,
  })

  // Altura do solo
  const heightDiff = stint.setup.rideHeight - ideal.rideHeight
  let heightStatus: ParameterDiagnostic['status'] = 'OTIMO'
  let heightDir: ParameterDiagnostic['direction'] = 'MANTER'
  let heightObs = 'Altura condizente com a topografia do asfalto e ataques a zebras.'

  if (Math.abs(heightDiff) >= 3) {
    heightStatus = 'DESCALIBRADO'
    if (heightDiff < 0) {
      heightDir = 'AUMENTAR'
      heightObs =
        'Chassi excessivamente baixo; risco de contato mecânico no fundo e perda de estabilidade sobre zebras.'
    } else {
      heightDir = 'DIMINUIR'
      heightObs =
        'Centro de gravidade elevado prejudicando transições rápidas e eficiência do assoalho.'
    }
  } else if (Math.abs(heightDiff) >= 1) {
    heightStatus = 'ACEITAVEL'
    if (heightDiff < 0) {
      heightDir = 'AUMENTAR'
      heightObs = 'Margem de solo apertada nas ondulações mais agressivas.'
    } else {
      heightDir = 'DIMINUIR'
      heightObs = 'Pode ser rebaixado para refinar a estabilidade aerodinâmica de solo.'
    }
  }
  diagnostics.push({
    paramKey: 'rideHeight',
    paramLabel: 'Altura do solo',
    currentValue: stint.setup.rideHeight,
    unit: 'nível',
    status: heightStatus,
    direction: heightDir,
    observation: heightObs,
    isDirectMeasurement: false,
  })

  // Rigidez antitorção
  const rollDiff = stint.setup.antiRollStiffness - ideal.antiRollStiffness
  let rollStatus: ParameterDiagnostic['status'] = 'OTIMO'
  let rollDir: ParameterDiagnostic['direction'] = 'MANTER'
  let rollObs =
    'Rigidez em balanço ideal entre agilidade nas mudanças de direção e tração mecânica.'

  if (Math.abs(rollDiff) >= 3) {
    rollStatus = 'DESCALIBRADO'
    if (rollDiff < 0) {
      rollDir = 'AUMENTAR'
      rollObs = 'Rolagem excessiva da carroceria causando lentidão de inserção de curva.'
    } else {
      rollDir = 'DIMINUIR'
      rollObs = 'Suspensão excessivamente rígida comprometendo a tração na reaceleração lenta.'
    }
  } else if (Math.abs(rollDiff) >= 1) {
    rollStatus = 'ACEITAVEL'
    if (rollDiff < 0) {
      rollDir = 'AUMENTAR'
      rollObs =
        'Leve rolagem lateral em "esses" rápidos; enrijecer sutilmente pode melhorar resposta.'
    } else {
      rollDir = 'DIMINUIR'
      rollObs = 'Pequena perda de tração traseira em saídas de curva de baixa velocidade.'
    }
  }
  diagnostics.push({
    paramKey: 'antiRollStiffness',
    paramLabel: 'Rigidez antitorção',
    currentValue: stint.setup.antiRollStiffness,
    unit: 'nível',
    status: rollStatus,
    direction: rollDir,
    observation: rollObs,
    isDirectMeasurement: false,
  })

  // Relação de marchas
  const gearDiff = stint.setup.gearRatioBias - ideal.gearRatioBias
  let gearStatus: ParameterDiagnostic['status'] = 'OTIMO'
  let gearDir: ParameterDiagnostic['direction'] = 'MANTER'
  let gearObs =
    'Escalonamento de marchas sintonizado com os pontos de frenagem e velocidade nas retas.'

  if (Math.abs(gearDiff) >= 3) {
    gearStatus = 'DESCALIBRADO'
    if (gearDiff < 0) {
      gearDir = 'AUMENTAR'
      gearObs =
        'Escalonamento muito curto; motor atinge rotação de corte prematuramente nas maiores retas.'
    } else {
      gearDir = 'DIMINUIR'
      gearObs =
        'Relações longas demais; perda significativa de aceleração na saída de trechos lentos.'
    }
  } else if (Math.abs(gearDiff) >= 1) {
    gearStatus = 'ACEITAVEL'
    if (gearDiff < 0) {
      gearDir = 'AUMENTAR'
      gearObs = 'Ligeiro excesso de rotação antes das frenagens mais longas.'
    } else {
      gearDir = 'DIMINUIR'
      gearObs = 'Retomada de marcha um pouco lenta em marchas intermediárias.'
    }
  }
  diagnostics.push({
    paramKey: 'gearRatioBias',
    paramLabel: 'Relação de marchas',
    currentValue: stint.setup.gearRatioBias,
    unit: 'nível',
    status: gearStatus,
    direction: gearDir,
    observation: gearObs,
    isDirectMeasurement: false,
  })

  // Distribuição de freios
  const brakeDiff = stint.setup.brakeBias - ideal.brakeBias
  let brakeStatus: ParameterDiagnostic['status'] = 'OTIMO'
  let brakeDir: ParameterDiagnostic['direction'] = 'MANTER'
  let brakeObs = 'Distribuição de frenagem equilibrada, boa estabilidade sem travar rodas.'

  if (Math.abs(brakeDiff) >= 4) {
    brakeStatus = 'DESCALIBRADO'
    if (brakeDiff < 0) {
      brakeDir = 'AUMENTAR'
      brakeObs =
        'Polarização traseira elevada com risco de instabilidade ou travamento sob desaceleração forte.'
    } else {
      brakeDir = 'DIMINUIR'
      brakeObs =
        'Frenagem dianteira forte com tendência a subesterço ao carregar o freio para a curva.'
    }
  } else if (Math.abs(brakeDiff) >= 2) {
    brakeStatus = 'ACEITAVEL'
    if (brakeDiff < 0) {
      brakeDir = 'AUMENTAR'
      brakeObs = 'Traseira ligeiramente solta nas zonas de frenagem mais fortes.'
    } else {
      brakeDir = 'DIMINUIR'
      brakeObs = 'Dianteira arrasta um pouco nas entradas de curva sob freio residual.'
    }
  }
  diagnostics.push({
    paramKey: 'brakeBias',
    paramLabel: 'Distribuição de freios',
    currentValue: stint.setup.brakeBias,
    unit: '%',
    status: brakeStatus,
    direction: brakeDir,
    observation: brakeObs,
    isDirectMeasurement: false,
  })

  // SETUP-CAMBER-01C1: Diagnóstico técnico da cambagem no stint concluído
  // Reutiliza o modelo físico canônico (camberPhysicalModel)
  // Abstenção estrita se:
  // 1. Snapshot do stint não possui camberAngle registrado (legado pré-01B).
  // 2. Stint sem evidência técnica suficiente (< 2 voltas no total ou 0 voltas cronometradas).
  const hasCamberRecorded =
    typeof stint.setup.camberAngle === 'number' && !isNaN(stint.setup.camberAngle)

  const hasSufficientEvidence =
    stint.laps && stint.laps.length >= 2 && paceEvolution.flyingLapsCount >= 1

  let camberDiff = 0
  if (hasCamberRecorded && hasSufficientEvidence) {
    const camberRaw = stint.setup.camberAngle!
    const norm = normalizeCamberInput(camberRaw)
    const camberPhys = calculateCamberPhysicalEffects({
      camberAngle: camberRaw,
      circuit,
      compound: stint.compound,
      trackState: sessionData.trackPhysicalState,
    })
    const circuitChar = camberPhys.circuitCharacteristics
    const isHighLateral = circuitChar.circuitProfileLabel === 'ALTA_LATERAL'
    const isLowLateral = circuitChar.circuitProfileLabel === 'BAIXA_LATERAL_ALTA_FRENAGEM'

    camberDiff = camberPhys.deltaFromOptimal
    const absCamberDiff = Math.abs(camberDiff)

    let camberStatus: ParameterDiagnostic['status'] = 'OTIMO'
    let camberDir: ParameterDiagnostic['direction'] = 'MANTER'
    let camberObs =
      'Geometria de cambagem bem ajustada entre apoio em curva e área de contato para tração.'

    if (absCamberDiff >= 2.5) {
      camberStatus = 'DESCALIBRADO'
      if (camberDiff < 0) {
        camberDir = 'AUMENTAR'
        camberObs = isHighLateral
          ? 'Apoio lateral deficiente nas curvas rápidas e raio longo; perda sensível de sustentação da dianteira sob rolagem.'
          : 'Falta de apoio lateral sob carga em curva; o pneu não atinge a área ótima de contato sob inclinação da carroceria.'
      } else {
        camberDir = 'DIMINUIR'
        camberObs = isLowLateral
          ? 'Contato longitudinal comprometido nas frenagens em linha reta e tração; aquecimento acelerado do ombro interno.'
          : 'Inclinação excessiva limitando a área de contato em linha reta; estresse térmico no ombro interno e perda de tração.'
      }
    } else if (absCamberDiff >= 1.0) {
      camberStatus = 'ACEITAVEL'
      if (camberDiff < 0) {
        camberDir = 'AUMENTAR'
        camberObs = isHighLateral
          ? 'Vale testar um pouco mais de cambagem negativa para melhorar o apoio nas curvas rápidas.'
          : 'Leve margem para elevar a cambagem negativa e estabilizar a aderência lateral em trechos de apoio.'
      } else {
        camberDir = 'DIMINUIR'
        camberObs = isLowLateral
          ? 'A geometria atual pode estar comprometendo o contato longitudinal. Considere reduzir ligeiramente a cambagem.'
          : 'Ligeiro excesso de inclinação dos pneus; reduzir sutilmente a cambagem pode beneficiar frenagens e preservar o ombro.'
      }
    }

    diagnostics.push({
      paramKey: 'camberAngle',
      paramLabel: 'Ângulo de cambagem',
      currentValue: norm.level,
      unit: `nível (${norm.degrees}°)`,
      status: camberStatus,
      direction: camberDir,
      observation: camberObs,
      isDirectMeasurement: false,
    })
  }

  // 6. Uma ou duas sugestões direcionais para o próximo teste (sem revelar o valor ótimo exato)  // Prioriza os parâmetros com maior descalibração
  const candidateSuggestions: Array<{
    diagnostic: ParameterDiagnostic
    severity: number
  }> = []

  if (Math.abs(aeroDiff) > 0) {
    candidateSuggestions.push({
      diagnostic: diagnostics.find((d) => d.paramKey === 'aeroWingAngle')!,
      severity: Math.abs(aeroDiff) * 3,
    })
  }
  if (Math.abs(heightDiff) > 0) {
    candidateSuggestions.push({
      diagnostic: diagnostics.find((d) => d.paramKey === 'rideHeight')!,
      severity: Math.abs(heightDiff) * 2,
    })
  }
  if (Math.abs(rollDiff) > 0) {
    candidateSuggestions.push({
      diagnostic: diagnostics.find((d) => d.paramKey === 'antiRollStiffness')!,
      severity: Math.abs(rollDiff) * 2,
    })
  }
  if (Math.abs(gearDiff) > 0) {
    candidateSuggestions.push({
      diagnostic: diagnostics.find((d) => d.paramKey === 'gearRatioBias')!,
      severity: Math.abs(gearDiff) * 2.5,
    })
  }
  if (Math.abs(brakeDiff) > 0) {
    candidateSuggestions.push({
      diagnostic: diagnostics.find((d) => d.paramKey === 'brakeBias')!,
      severity: Math.abs(brakeDiff) * 1.5,
    })
  }
  if (hasCamberRecorded && hasSufficientEvidence && Math.abs(camberDiff) >= 1.0) {
    const camberDiag = diagnostics.find((d) => d.paramKey === 'camberAngle')
    if (camberDiag && camberDiag.direction && camberDiag.direction !== 'MANTER') {
      candidateSuggestions.push({
        diagnostic: camberDiag,
        // Ponderação física: 1 nível de cambagem descalibrado impacta lateral + longitudinal + térmico
        severity: Math.abs(camberDiff) * 2.2,
      })
    }
  }

  // Ordena por maior descalibração e seleciona no máximo 2  candidateSuggestions.sort((a, b) => b.severity - a.severity)
  const selectedCandidates = candidateSuggestions.slice(0, 2)

  const directionalSuggestions: DirectionalSuggestion[] = selectedCandidates.map((c, idx) => {
    const isMajor = c.severity >= 5
    const action = c.diagnostic.direction === 'AUMENTAR' ? 'AUMENTAR' : 'DIMINUIR'
    const intensity = isMajor ? 'MODERADO' : 'LEVE'
    const verb = action === 'AUMENTAR' ? 'Subir' : 'Reduzir'
    const intensityText = isMajor ? 'um ajuste mais expressivo' : 'um ajuste suave'

    return {
      id: `sug_${idx}_${c.diagnostic.paramKey}`,
      parameter: c.diagnostic.paramKey,
      parameterLabel: c.diagnostic.paramLabel,
      action,
      intensity,
      reasoning: `${verb} ${c.diagnostic.paramLabel.toLowerCase()} com ${intensityText}. Diagnóstico: ${c.diagnostic.observation}`,
    }
  })

  // Se todos estiverem ótimos, emitir sugestão de manutenção
  if (directionalSuggestions.length === 0) {
    directionalSuggestions.push({
      id: 'sug_maintain',
      parameter: 'aeroWingAngle',
      parameterLabel: 'Geral',
      action: 'AUMENTAR', // placeholder mantendo tipo
      intensity: 'LEVE',
      reasoning:
        'Acerto mecânico muito bem equilibrado para esta pista. Recomenda-se focar na simulação de corrida e gestão de pneus.',
    })
  }

  // 7. TL1-PNEUS-SETUP-01B2B1 / SETUP-CAMBER-01D: Geração determinística de até duas impressões simuladas do piloto
  const driverImpressions = generateDriverStintImpressions({
    stint,
    setupUsed,
    ideal,
    paceEvolution,
    balanceScorePct,
    driverConfidencePct: feedback?.driverConfidence,
    circuit,
    trackPhysicalState: sessionData.trackPhysicalState,
  })

  return {
    carIndex,
    driverId: stint.driverId,
    stintId: stint.id,
    stintNumber: stintIndex + 1,
    program: stint.program,
    timestamp: stint.laps[0]?.timestamp || new Date().toISOString(),
    setupUsed,
    balanceScorePct,
    driverConfidencePct: feedback?.driverConfidence,
    setupSweetSpotProgressPct: feedback?.setupSweetSpotProgress,
    paceEvolution,
    previousStintsComparison,
    diagnostics,
    directionalSuggestions,
    driverImpressions,
  }
}

/**
 * TL1-PNEUS-SETUP-01B2B1: Regras canônicas para a geração de impressões do piloto.
 * - Determinístico: mesmos dados de entrada produzem exatamente as mesmas impressões.
 * - Baseado exclusivamente em evidências concretas: voltas cronometradas, degradação/aquecimento dos pneus,
 *   balanço mecânico/aerodinâmico real e estabilidade física do setup.
 * - Abstenção: se o stint não tiver voltas suficientes (ex.: < 2 voltas) ou se não houver anomalias/tendências
 *   suficientemente fundamentadas nos dados, o serviço se abstém e retorna array vazio ou no máximo as impressões comprovadas.
 * - Não inventa comportamentos ou sensações de sobresterço/subesterço sem desvio de setup comprovado.
 * - Não revela o setup ótimo numérico.
 */
export function generateDriverStintImpressions(input: {
  stint: PracticeStint
  setupUsed: {
    aeroWingAngle: number
    rideHeight: number
    antiRollStiffness: number
    gearRatioBias: number
    brakeBias: number
    camberAngle?: number
  }
  ideal: {
    aeroWingAngle: number
    rideHeight: number
    antiRollStiffness: number
    gearRatioBias: number
    brakeBias: number
    camberAngle?: number
  }
  paceEvolution: StintPaceEvolution
  balanceScorePct: number
  driverConfidencePct?: number
  circuit?: Circuit | null
  trackPhysicalState?: FreePracticeSessionData['trackPhysicalState']
}): DriverStintImpression[] {
  const { stint, setupUsed, ideal, paceEvolution, balanceScorePct, circuit, trackPhysicalState } =
    input

  // Regra de Abstenção 1: Sem voltas completas ou stint incompleto (< 2 voltas no total),
  // o piloto não tem base empírica suficiente para emitir impressões fundamentadas.
  if (!stint.laps || stint.laps.length < 2 || paceEvolution.flyingLapsCount < 1) {
    return []
  }

  const driverObj = findCanonicalDriver(stint.driverId)
  const driverFirstName = driverObj?.nome ? driverObj.nome.split(' ')[0] : 'Piloto'

  const candidates: Array<{
    impression: DriverStintImpression
    priority: number
  }> = []

  // Deltas em relação ao acerto ideal de referência do circuito
  const aeroDelta = setupUsed.aeroWingAngle - ideal.aeroWingAngle
  const rideDelta = setupUsed.rideHeight - ideal.rideHeight
  const rollDelta = setupUsed.antiRollStiffness - ideal.antiRollStiffness
  const gearDelta = setupUsed.gearRatioBias - ideal.gearRatioBias
  const brakeDelta = setupUsed.brakeBias - ideal.brakeBias

  // =========================================================================
  // EVIDÊNCIA 1: COMPORTAMENTO AERODINÂMICO & BALANÇO DE ENTRADA / VELOCIDADE
  // Só gera se |aeroDelta| >= 2 (evidência clara de déficit ou excesso de carga)
  // =========================================================================
  if (Math.abs(aeroDelta) >= 2) {
    const isUnder = aeroDelta < 0
    const diffAbs = Math.abs(aeroDelta)
    const severity = diffAbs >= 4 ? 'expressivo' : 'moderado'

    const observation = isUnder
      ? `Carro leve e com pouca aderência dianteira/traseira nas curvas de média e alta velocidade.`
      : `Carro bem assentado em curvas, mas amarrado e lento nas retas mais longas.`

    const driverPerspective = isUnder
      ? `"${driverFirstName}: O carro escorrega bastante quando tento carregar velocidade nas curvas rápidas. Falta apoio aerodinâmico para sentir confiança."`
      : `"${driverFirstName}: O carro parece pregado nas curvas, mas estou perdendo muito tempo em reta, parece que estamos arrastando uma âncora."`

    const supportingEvidence = isUnder
      ? `Déficit de ${diffAbs} níveis de asa em relação à exigência do traçado (asa ${setupUsed.aeroWingAngle} vs referência ${ideal.aeroWingAngle}).`
      : `Excesso de ${diffAbs} níveis de asa gerando arrasto aerodinâmico (asa ${setupUsed.aeroWingAngle} vs referência ${ideal.aeroWingAngle}).`

    candidates.push({
      impression: {
        id: `imp_aero_${stint.id}`,
        topic: 'BALANCE',
        observation,
        driverPerspective,
        supportingEvidence,
        isSimulatedInterpretation: true,
      },
      priority: 10 + diffAbs * 2,
    })
  }

  // =========================================================================
  // EVIDÊNCIA 2: ESTABILIDADE DE FREIO & COMPORTAMENTO SOB DESACELERAÇÃO
  // Só gera se |brakeDelta| >= 3 (evidência clara de desvio de balanço de freio)
  // =========================================================================
  if (Math.abs(brakeDelta) >= 3) {
    const isRearward = brakeDelta < 0
    const diffAbs = Math.abs(brakeDelta)

    const observation = isRearward
      ? `Traseira instável e inquieta nos pontos de frenagem forte.`
      : `Frente pesada e tendência a travar rodas dianteiras ao carregar o pedal para o ápice.`

    const driverPerspective = isRearward
      ? `"${driverFirstName}: Ao frear forte no final da reta, sinto a traseira querendo passar a frente. Preciso antecipar a frenagem para não rodar."`
      : `"${driverFirstName}: A dianteira fica muito dura ao frear e o carro tem dificuldade para apontar para o ponto de tangência sob freio residual."`

    const supportingEvidence = isRearward
      ? `Distribuição de freios com viés traseiro excessivo (${setupUsed.brakeBias}% vs referência ${ideal.brakeBias}%).`
      : `Distribuição de freios excessivamente dianteira (${setupUsed.brakeBias}% vs referência ${ideal.brakeBias}%).`

    candidates.push({
      impression: {
        id: `imp_brake_${stint.id}`,
        topic: 'STABILITY',
        observation,
        driverPerspective,
        supportingEvidence,
        isSimulatedInterpretation: true,
      },
      priority: 8 + diffAbs * 1.5,
    })
  }

  // =========================================================================
  // EVIDÊNCIA 3: RESPOSTA ÀS ZEBRAS, ONDULAÇÕES E RIGIDEZ (SOLO / BARRA)
  // Só gera se |rideDelta| >= 3 ou |rollDelta| >= 3
  // =========================================================================
  if (Math.abs(rideDelta) >= 3 || Math.abs(rollDelta) >= 3) {
    const isLowRide = rideDelta < -2
    const isStiffRoll = rollDelta > 2
    const isSoftRoll = rollDelta < -2

    let observation = ''
    let driverPerspective = ''
    let supportingEvidence = ''

    if (isLowRide) {
      observation = `Carro muito duro e raspando o assoalho nas zebras e ondulações mais pronunciadas.`
      driverPerspective = `"${driverFirstName}: O carro bate muito forte no chão quando ataco as zebras. Estou tendo que evitar o traçado ideal nas ondulações."`
      supportingEvidence = `Altura do solo configurada no nível ${setupUsed.rideHeight} (referência do traçado: ${ideal.rideHeight}).`
    } else if (isStiffRoll) {
      observation = `Suspensão muito rígida, provocando reações ariscas e perda de tração na reaceleração.`
      driverPerspective = `"${driverFirstName}: As mudanças de direção são rápidas, mas ao colocar potência na saída das curvas lentas o carro perde aderência de repente."`
      supportingEvidence = `Rigidez antitorção em nível elevado (${setupUsed.antiRollStiffness} vs referência ${ideal.antiRollStiffness}).`
    } else if (isSoftRoll) {
      observation = `Rolagem excessiva da carroceria tornando a transição de peso lenta nas chicanes e 'esses'.`
      driverPerspective = `"${driverFirstName}: Sinto o carro preguiçoso para trocar de direção. Demora para apoiar nas curvas de raio duplo."`
      supportingEvidence = `Rigidez antitorção baixa (${setupUsed.antiRollStiffness} vs referência ${ideal.antiRollStiffness}).`
    } else {
      observation = `Centro de gravidade alto prejudicando a precisão de inserção de curva.`
      driverPerspective = `"${driverFirstName}: O carro parece alto e flutuando um pouco nas entradas de curva."`
      supportingEvidence = `Altura do solo configurada no nível ${setupUsed.rideHeight} (referência: ${ideal.rideHeight}).`
    }

    candidates.push({
      impression: {
        id: `imp_susp_${stint.id}`,
        topic: 'STABILITY',
        observation,
        driverPerspective,
        supportingEvidence,
        isSimulatedInterpretation: true,
      },
      priority: 7 + Math.max(Math.abs(rideDelta), Math.abs(rollDelta)) * 1.5,
    })
  }

  // =========================================================================
  // EVIDÊNCIA 4: GESTÃO & DEGRADAÇÃO REAL DOS PNEUS / RITMO NO STINT
  // Só gera se houver degradação medida comprovada:
  // paceEvolutionDeltaS > 0.4s OU tyreWearDeltaPct >= 6% com 3+ voltas rápidas
  // OU se o pneu estiver em desgaste avançado (> 50%)
  // =========================================================================
  const wearDelta = paceEvolution.tyreWearDeltaPct
  const paceLossDelta = paceEvolution.paceEvolutionDeltaS
  const isHighDegradation =
    (paceLossDelta >= 0.45 || wearDelta >= 8) && paceEvolution.flyingLapsCount >= 2
  const isTyreOverheatedOrWorn = paceEvolution.tyreWearFinalPct >= 55

  if (isHighDegradation || isTyreOverheatedOrWorn) {
    const observation =
      paceLossDelta >= 0.45
        ? `Queda mensurável de rendimento e perda de tração dos pneus nas voltas finais.`
        : `Consumo acentuado da vida útil da borracha ao longo das voltas cronometradas.`

    const driverPerspective =
      paceLossDelta >= 0.45
        ? `"${driverFirstName}: Os pneus começaram muito bem, mas depois da metade do stint senti a aderência cair bastante (+${paceLossDelta.toFixed(2)}s). Tive que segurar nas saídas de curva."`
        : `"${driverFirstName}: Senti os pneus desgastando rápido com o passar das voltas. A borracha está sofrendo com a exigência lateral."`

    const supportingEvidence = `Perda de ritmo de ${paceLossDelta > 0 ? `+${paceLossDelta.toFixed(3)}s` : 'estável'} entre voltas e consumo de +${wearDelta}% de borracha (terminou em ${paceEvolution.tyreWearFinalPct}% de desgaste).`

    candidates.push({
      impression: {
        id: `imp_tyre_${stint.id}`,
        topic: 'TYRES',
        observation,
        driverPerspective,
        supportingEvidence,
        isSimulatedInterpretation: true,
      },
      priority: 9 + (paceLossDelta > 0 ? paceLossDelta * 3 : 0),
    })
  } else if (paceEvolution.flyingLapsCount >= 3 && paceLossDelta <= -0.15 && wearDelta < 6) {
    // Evidência de adaptação positiva e boa conservação do pneu
    const observation = `Consistência excelente de ritmo com pneus respondendo de forma previsível.`
    const driverPerspective = `"${driverFirstName}: O composto sustentou o ritmo muito bem durante todo o stint. Consegui ser constante volta após volta sem sustos."`
    const supportingEvidence = `Evolução de ritmo favorável (${paceLossDelta.toFixed(3)}s) e desgaste controlado (+${wearDelta}% em ${paceEvolution.flyingLapsCount} voltas rápidas).`

    candidates.push({
      impression: {
        id: `imp_tyre_consist_${stint.id}`,
        topic: 'TYRES',
        observation,
        driverPerspective,
        supportingEvidence,
        isSimulatedInterpretation: true,
      },
      priority: 6,
    })
  }

  // =========================================================================
  // EVIDÊNCIA 5: CAMBAGEM E COMPORTAMENTO VEICULAR (SETUP-CAMBER-01D)
  // Reutiliza exclusivamente camberPhysicalModel com camberAngle do snapshot.
  // Abstenção se:
  // - snapshot não possui camberAngle registrado (histórico legado pré-01B)
  // - stint sem evidência suficiente (< 2 voltas totais ou 0 voltas cronometradas)
  // - desvio de cambagem dentro da tolerância equilibrada (|delta| < 1.0)
  // Não revela o nível ideal nem o valor ótimo de referência.
  // =========================================================================
  const hasCamberSnapshot =
    typeof setupUsed.camberAngle === 'number' && !isNaN(setupUsed.camberAngle)

  if (hasCamberSnapshot) {
    const camberPhys = calculateCamberPhysicalEffects({
      camberAngle: setupUsed.camberAngle!,
      circuit: circuit || undefined,
      compound: stint.compound,
      trackState: trackPhysicalState,
    })

    const camberDelta = camberPhys.deltaFromOptimal
    const absCamberDelta = Math.abs(camberDelta)
    const circuitChar = camberPhys.circuitCharacteristics
    const isHighLateral = circuitChar.circuitProfileLabel === 'ALTA_LATERAL'
    const isLowLateral = circuitChar.circuitProfileLabel === 'BAIXA_LATERAL_ALTA_FRENAGEM'
    const isSoftCompound = stint.compound === 'SOFT'
    const isHardCompound = stint.compound === 'HARD'

    // Só gera se houver desvio relevante (|delta| >= 1.0 nível)
    if (absCamberDelta >= 1.0) {
      if (camberDelta < 0) {
        // CAMBAGEM POUCO NEGATIVA (sub-camber): falta de apoio lateral em curvas rápidas
        let driverPerspective = ''
        let observation = ''
        let supportingEvidence = ''

        if (isHighLateral) {
          observation =
            'Falta de apoio lateral nas curvas rápidas de raio longo; perda de sustentação e velocidade mínima sob rolagem.'
          driverPerspective = `"${driverFirstName}: O carro poderia ter mais apoio nas curvas rápidas. Sinto que estamos perdendo velocidade quando exigimos bastante aderência lateral."`
          supportingEvidence =
            'Geometria com cambagem pouco negativa para as exigências laterais do traçado, limitando a sustentação em apoio.'
        } else {
          observation =
            'Apoio lateral insuficiente nas curvas de média velocidade; frente escorrega ao apoiar o chassi sob aceleração lateral.'
          driverPerspective = `"${driverFirstName}: Sinto o carro escorregar de lado no meio das curvas. Falta apoio lateral para apoiar o peso do chassi com confiança."`
          supportingEvidence =
            'Aderência lateral subótima decorrente de cambagem pouco negativa nas curvas de apoio.'
        }

        // Se o composto for HARD e houver pouca cambagem, o piloto nota borracha rígida com pouco apoio
        if (isHardCompound && absCamberDelta >= 2.0) {
          supportingEvidence +=
            ' Composto duro acentua a dificuldade de gerar área de contato sob rolagem.'
        }

        candidates.push({
          impression: {
            id: `imp_camber_low_${stint.id}`,
            topic: 'BALANCE',
            observation,
            driverPerspective,
            supportingEvidence,
            isSimulatedInterpretation: true,
          },
          // Prioridade proporcional à severidade do desvio lateral
          priority: 8.5 + absCamberDelta * 1.8,
        })
      } else {
        // CAMBAGEM EXCESSIVAMENTE NEGATIVA (over-camber): perda de contato longitudinal em frenagem/retas,
        // aquecimento excessivo e desgaste acentuado no ombro interno
        let driverPerspective = ''
        let observation = ''
        let supportingEvidence = ''

        if (isLowLateral) {
          observation =
            'Perda de estabilidade e tração longitudinal nas frenagens fortes em linha reta; área de contato reduzida.'
          driverPerspective = `"${driverFirstName}: Nas freadas mais fortes, o carro parece perder estabilidade. Talvez estejamos sacrificando contato com a pista para ganhar apoio nas curvas."`
          supportingEvidence =
            'Excesso de inclinação dos pneus reduzindo a pegada longitudinal em trechos de frenagem pesada.'
        } else {
          observation =
            'Inclinação excessiva dos pneus prejudicando frenagens e gerando aquecimento e desgaste no ombro interno.'
          driverPerspective = `"${driverFirstName}: O carro apoia bem no contorno das curvas, mas sinto perda de estabilidade nas freadas retas e os pneus parecem superaquecer por dentro."`
          supportingEvidence =
            'Área de contato longitudinal reduzida com estresse térmico concentrado no ombro interno dos pneus.'
        }

        // Se o composto for SOFT, a degradação e temperatura de ombro são muito mais sentidas
        if (isSoftCompound && absCamberDelta >= 2.0) {
          driverPerspective = `"${driverFirstName}: Nas freadas sinto o carro menos estável e o composto macio está sofrendo muito no ombro interno dos pneus com essa inclinação."`
          supportingEvidence += ` Composto macio sofre degradação térmica adicional no ombro interno sob cambagem excessiva (+${camberPhys.innerShoulderTempDeltaC.toFixed(1)}°C de gradiente estimado).`
        }

        candidates.push({
          impression: {
            id: `imp_camber_high_${stint.id}`,
            topic: 'STABILITY',
            observation,
            driverPerspective,
            supportingEvidence,
            isSimulatedInterpretation: true,
          },
          // Prioridade proporcional à severidade do desvio longitudinal/térmico
          priority: 8.5 + absCamberDelta * 1.8,
        })
      }
    }
  }

  // =========================================================================
  // EVIDÊNCIA 6: RELAÇÃO DE MARCHAS & ROTAÇÃO DO MOTOR
  // Só gera se |gearDelta| >= 3 (evidência de marchas muito curtas ou longas)
  // =========================================================================
  if (Math.abs(gearDelta) >= 3) {
    const isShort = gearDelta < 0
    const diffAbs = Math.abs(gearDelta)

    const observation = isShort
      ? `Escalonamento curto demais, motor cortando giro prematuramente nas retas.`
      : `Escalonamento longo demais, prejudicando a retomada nas saídas lentas.`

    const driverPerspective = isShort
      ? `"${driverFirstName}: Estou batendo no limitador muito cedo na reta principal. Fico sem marcha antes do ponto de frenagem."`
      : `"${driverFirstName}: Falta força para o motor subir de giro na saída das curvas de primeira e segunda marcha."`

    const supportingEvidence = isShort
      ? `Relação de câmbio nível ${setupUsed.gearRatioBias} curta demais em relação à referência ${ideal.gearRatioBias}.`
      : `Relação de câmbio nível ${setupUsed.gearRatioBias} longa demais em relação à referência ${ideal.gearRatioBias}.`

    candidates.push({
      impression: {
        id: `imp_gear_${stint.id}`,
        topic: 'GEARING',
        observation,
        driverPerspective,
        supportingEvidence,
        isSimulatedInterpretation: true,
      },
      priority: 7 + diffAbs * 1.2,
    })
  }

  // =========================================================================
  // EVIDÊNCIA 7: ACERTO GERAL EXCELENTE (SWEET SPOT ELEVADO)
  // Só gera se balanceScorePct >= 88 e não houver grandes descalibrações
  // =========================================================================
  if (balanceScorePct >= 88 && candidates.length === 0) {
    candidates.push({
      impression: {
        id: `imp_sweetspot_${stint.id}`,
        topic: 'BALANCE',
        observation: `Carro com excelente balanço geral e estabilidade em todos os setores da pista.`,
        driverPerspective: `"${driverFirstName}: O carro está muito bem equilibrado e me dá total confiança para atacar os limites da pista. Pequenos ajustes finos bastam."`,
        supportingEvidence: `Índice de adequação de acerto de ${balanceScorePct}% sem anomalias críticas registradas.`,
        isSimulatedInterpretation: true,
      },
      priority: 15,
    })
  }

  // Ordena os candidatos por prioridade de evidência (maior desvio / impacto real)
  candidates.sort((a, b) => b.priority - a.priority)

  // Seleciona NO MÁXIMO 2 impressões mais sustentadas
  const selected = candidates.slice(0, 2).map((c) => c.impression)

  // Se nenhuma evidência for suficiente (ex.: acerto médio sem nenhum desvio > limiar,
  // ou sem voltas suficientes com desgaste relevante), abster-se (retorna array vazio)
  return selected
}
