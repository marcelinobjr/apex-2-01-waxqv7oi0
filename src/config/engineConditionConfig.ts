/**
 * src/config/engineConditionConfig.ts
 * APEX GP Manager 2.0 — PU-CONDITION-RACE-01
 *
 * Configuração central e canônica da condição física da Unidade de Potência (PU)
 * e do impacto nos atributos de potência, déficit de confiabilidade e risco de falha.
 */

export interface EngineConditionConfig {
  /**
   * Limiar crítico abaixo do qual a PU é incapaz de completar a prova (<= 2%).
   */
  criticalThresholdPct: number

  /**
   * Limiar de aviso extremo (3%).
   */
  extremeRiskThresholdPct: number

  /**
   * Limiar de risco muito elevado / severo (20%).
   */
  severeRiskThresholdPct: number

  /**
   * Limiar de risco elevado / perda importante (35%).
   * Limiar canônico para avaliação de troca pela IA.
   */
  elevatedRiskThresholdPct: number

  /**
   * Limiar de início de perda progressiva (50%).
   */
  progressiveWearThresholdPct: number

  /**
   * Limiar de condição nominal máxima (80%).
   * Entre 80% e 100%, potência e confiabilidade operam com fator original 1.00.
   */
  nominalWearThresholdPct: number

  /**
   * Curva canônica de pontos de ancoragem para fator de potência efetiva.
   * Interpolação linear contínua entre pontos.
   */
  powerCurveAnchors: Array<{ conditionPct: number; powerFactor: number }>

  /**
   * Curva canônica de pontos de ancoragem para déficit de confiabilidade.
   * Interpolação linear contínua entre pontos (subtraído da nota de catálogo).
   */
  reliabilityDeficitAnchors: Array<{ conditionPct: number; deficitPoints: number }>

  /**
   * Multiplicador estocástico base por volta para falha mecânica de PU.
   */
  baseFailureRatePerLap: number

  /**
   * Multiplicador exponencial / polinomial de risco adicional para unidades desgastadas.
   */
  severeWearRiskMultiplier: number

  /**
   * MOTOR-WEAR-RISK-01 (27/12/2026): escala do risco adicional por desgaste.
   * Risco por volta = escala × desgaste^expoente. Calibrado para deixar a peça
   * quase inquebrável na primeira metade da vida e condenada no fim.
   */
  wearFailureScale: number
  /** Expoente do desgaste na curva de risco. 11 => crescimento só no fim. */
  wearFailureExponent: number
}

export const ENGINE_CONDITION_CONFIG: EngineConditionConfig = {
  criticalThresholdPct: 2.0,
  extremeRiskThresholdPct: 3.0,
  severeRiskThresholdPct: 20.0,
  elevatedRiskThresholdPct: 35.0,
  progressiveWearThresholdPct: 50.0,
  nominalWearThresholdPct: 80.0,

  /**
   * Calibração canônica:
   * 100% -> 1.00
   * 80%  -> 1.00
   * 50%  -> 0.95
   * 35%  -> 0.85
   * 2%   -> 0.80
   * 0%   -> 0.80
   */
  /**
   * MOTOR-WEAR-PERF-01 (27/12/2026) — A CURVA ANTIGA NÃO DOÍA.
   *
   * PEDIDO DO DONO: "o motor tem que perder desempenho conforme o desgaste e
   * quebrar se chega a 100% de desgaste ficando inutilizável".
   *
   * MEDIDO na curva anterior: em condição 0% o motor perdia só **20%** de
   * potência (fator 0,80). Traduzindo em pista, num circuito de volta de 90 s:
   * 9,9 s de perda — e só no fim da vida da peça. Um motor zerado andava quase
   * como um novo, e o jogador não tinha nenhum sinal de que estava no limite.
   *
   * Curva nova, monotônica e com peso no fim:
   *   cond 100% (peça nova)  -> 1,00
   *   cond  90%              -> 1,00
   *   cond  75%              -> 0,985
   *   cond  50%              -> 0,94
   *   cond  35%              -> 0,88
   *   cond  20%              -> 0,78
   *   cond  10%              -> 0,66
   *   cond   2%              -> 0,45
   *   cond   0% (100% desgaste) -> 0,30  (perde 70% da potência)
   */
  powerCurveAnchors: [
    { conditionPct: 100, powerFactor: 1.0 },
    { conditionPct: 90, powerFactor: 1.0 },
    { conditionPct: 75, powerFactor: 0.985 },
    { conditionPct: 50, powerFactor: 0.94 },
    { conditionPct: 35, powerFactor: 0.88 },
    { conditionPct: 20, powerFactor: 0.78 },
    { conditionPct: 10, powerFactor: 0.66 },
    { conditionPct: 2, powerFactor: 0.45 },
    { conditionPct: 0, powerFactor: 0.3 },
  ],

  /**
   * Calibração canônica de déficit de confiabilidade:
   * 100% -> 0 pts
   * 80%  -> 0 pts
   * 50%  -> 4 pts
   * 35%  -> 8 pts
   * 20%  -> 11.5 pts
   * 2%   -> 15 pts
   * 0%   -> 15 pts
   */
  reliabilityDeficitAnchors: [
    { conditionPct: 100, deficitPoints: 0 },
    { conditionPct: 80, deficitPoints: 0 },
    { conditionPct: 50, deficitPoints: 4 },
    { conditionPct: 35, deficitPoints: 8 },
    { conditionPct: 20, deficitPoints: 11.5 },
    { conditionPct: 2, deficitPoints: 15 },
    { conditionPct: 0, deficitPoints: 15 },
  ],

  baseFailureRatePerLap: 0.000045,
  severeWearRiskMultiplier: 2.5,

  /**
   * MOTOR-WEAR-RISK-01: escala do risco adicional por desgaste.
   * O risco por volta é `escala × desgaste^expoente`. Com 11 e 0,6 a curva fica
   * quase plana até 50% de desgaste e explode no fim:
   * 60% de desgaste = 0,40% na corrida; 80% = 95%; 90% = 100%.
   */
  wearFailureScale: 0.6,
  wearFailureExponent: 11,
}

export interface GenericComponentRiskInput {
  componentType: string
  conditionPct: number
  isInstalled?: boolean
}

export interface GenericComponentFailureRiskResult {
  combinedRiskPerLap: number
  criticalFailureComponent?: string
  componentRisks: Array<{
    componentType: string
    conditionPct: number
    individualRiskPerLap: number
    failureDescription: string
  }>
}

/**
 * Mapeia descrição técnica canônica e identificável da falha por tipo de peça genérica.
 */
export function getGenericComponentFailureDescription(componentType: string): string {
  switch (componentType) {
    case 'gearbox':
      return 'Quebra da caixa de transmissão e câmbio (travamento de marchas)'
    case 'brakes':
      return 'Falha crítica no sistema hidráulico de freios em carbono'
    case 'suspension':
      return 'Colapso estrutural da suspensão pushrod'
    case 'front_wing':
      return 'Desprendimento estrutural da asa dianteira'
    case 'rear_wing':
      return 'Falha estrutural no suporte da asa traseira / DRS'
    case 'sidepods':
      return 'Rompimento de radiadores laterais e superaquecimento'
    default:
      return `Falha mecânica estrutural no componente (${componentType})`
  }
}

/**
 * Calcula o risco de falha mecânica de um componente genérico por volta.
 * - Peça muito desgastada (ex: <= 2%) gera falha garantida (1.0).
 * - Desgaste elevado (< 35%, < 20%) eleva sensivelmente o risco individual,
 *   garantindo que uma peça crítica NUNCA seja anulada pela média de outras peças íntegras.
 * - Componentes floor/diffuser são ignorados aqui (possuem curvas canônicas de perda aerodinâmica CAR-COMPONENTS-01).
 * - Componentes engine são ignorados aqui (calculados pelo motor/PU canônico para não contar duplo).
 */
export function calculateGenericComponentIndividualRiskPerLap(
  componentType: string,
  conditionPct: number,
): number {
  if (componentType === 'engine' || componentType === 'floor' || componentType === 'diffuser') {
    return 0
  }

  const cond = Math.max(0, Math.min(100, conditionPct))
  if (cond <= ENGINE_CONDITION_CONFIG.criticalThresholdPct) {
    return 1.0
  }

  if (cond >= 80) {
    return 0.00001
  }

  // Desgaste moderado (50-80%): risco baixo (0.00002 a 0.00010)
  if (cond >= 50) {
    const frac = (80 - cond) / 30
    return 0.00002 + frac * 0.00008
  }

  // Desgaste progressivo (35-50%): risco moderado (0.00010 a 0.00045)
  if (cond >= 35) {
    const frac = (50 - cond) / 15
    return 0.0001 + frac * 0.00035
  }

  // Desgaste severo (20-35%): risco acelerado (0.00045 a 0.0025)
  if (cond >= 20) {
    const frac = (35 - cond) / 15
    return 0.00045 + frac * 0.00205
  }

  // Desgaste extremo (2-20%): risco muito elevado (0.0025 a 0.040)
  const frac = (20 - cond) / 18
  return 0.0025 + frac * 0.0375
}

/**
 * Agregação controlada de probabilidades de falha para componentes genéricos instalados.
 * Usa fórmula probabilística de união independente: P(A ou B) = 1 - produto(1 - P(i)).
 * Isso impede soma indiscriminada (> 100% artificial) e assegura que uma peça em estado
 * crítico (P ≈ 1.0) domine o risco do carro, sem ser diluída pela média alta das demais.
 */
export function calculateGenericComponentsCombinedRisk(
  components: GenericComponentRiskInput[],
): GenericComponentFailureRiskResult {
  const eligible = components.filter(
    (c) =>
      c.componentType !== 'engine' &&
      c.componentType !== 'floor' &&
      c.componentType !== 'diffuser' &&
      c.isInstalled !== false,
  )

  if (eligible.length === 0) {
    return {
      combinedRiskPerLap: 0,
      criticalFailureComponent: undefined,
      componentRisks: [],
    }
  }

  let survivalProduct = 1.0
  let highestRisk = 0
  let dominantComp: string | undefined
  const componentRisks: GenericComponentFailureRiskResult['componentRisks'] = []

  for (const comp of eligible) {
    const risk = calculateGenericComponentIndividualRiskPerLap(
      comp.componentType,
      comp.conditionPct,
    )
    componentRisks.push({
      componentType: comp.componentType,
      conditionPct: comp.conditionPct,
      individualRiskPerLap: risk,
      failureDescription: getGenericComponentFailureDescription(comp.componentType),
    })

    survivalProduct *= 1 - Math.min(1.0, risk)
    if (risk > highestRisk) {
      highestRisk = risk
      dominantComp = comp.componentType
    }
  }

  const combinedRisk = Math.min(1.0, Math.max(0, 1.0 - survivalProduct))

  return {
    combinedRiskPerLap: Math.round(combinedRisk * 1000000) / 1000000,
    criticalFailureComponent: highestRisk >= 0.001 ? dominantComp : undefined,
    componentRisks,
  }
}

/**
 * Interpola linearmente entre âncoras ordenadas decrescentemente por conditionPct.
 */
function interpolateAnchors(
  conditionPct: number,
  anchors: Array<{ conditionPct: number; value: number }>,
): number {
  const clampedCond = Math.max(0, Math.min(100, conditionPct))

  if (clampedCond >= anchors[0].conditionPct) {
    return anchors[0].value
  }
  const last = anchors[anchors.length - 1]
  if (clampedCond <= last.conditionPct) {
    return last.value
  }

  for (let i = 0; i < anchors.length - 1; i++) {
    const higher = anchors[i]
    const lower = anchors[i + 1]
    if (clampedCond <= higher.conditionPct && clampedCond >= lower.conditionPct) {
      const span = higher.conditionPct - lower.conditionPct
      if (span <= 0) return higher.value
      const fraction = (clampedCond - lower.conditionPct) / span
      return lower.value + fraction * (higher.value - lower.value)
    }
  }

  return last.value
}

/**
 * Calcula o fator de potência efetivo da PU com base na condição física (0.80 a 1.00).
 */
export function calculateEnginePowerFactor(conditionPct: number): number {
  const anchors = ENGINE_CONDITION_CONFIG.powerCurveAnchors.map((a) => ({
    conditionPct: a.conditionPct,
    value: a.powerFactor,
  }))
  const factor = interpolateAnchors(conditionPct, anchors)
  return Math.round(factor * 10000) / 10000
}

/**
 * Calcula a potência efetiva da PU (catálogo * fator da condição física).
 */
export function calculateEffectiveEnginePower(catalogPower: number, conditionPct: number): number {
  const factor = calculateEnginePowerFactor(conditionPct)
  return Math.round(catalogPower * factor * 100) / 100
}

/**
 * Calcula o déficit de confiabilidade da PU em relação à nota de catálogo.
 */
export function calculateEngineReliabilityDeficit(conditionPct: number): number {
  const anchors = ENGINE_CONDITION_CONFIG.reliabilityDeficitAnchors.map((a) => ({
    conditionPct: a.conditionPct,
    value: a.deficitPoints,
  }))
  const deficit = interpolateAnchors(conditionPct, anchors)
  return Math.round(deficit * 100) / 100
}

/**
 * Calcula a confiabilidade efetiva da PU (catálogo - déficit de desgaste).
 */
export function calculateEffectiveEngineReliability(
  catalogReliability: number,
  conditionPct: number,
): number {
  const deficit = calculateEngineReliabilityDeficit(conditionPct)
  const eff = Math.max(1, catalogReliability - deficit)
  return Math.round(eff * 100) / 100
}

/**
 * Verifica se a PU está em condição crítica de falha mecânica garantida (<= 2%).
 */
export function isEngineCriticallyBroken(conditionPct: number): boolean {
  return conditionPct <= ENGINE_CONDITION_CONFIG.criticalThresholdPct
}

/**
 * Calcula o risco de falha mecânica da PU por volta.
 * - Monotonicamente crescente com a deterioração.
 * - Significativamente maior abaixo de 35% e abaixo de 20%.
 * - Para conditionPct <= 2%, o risco é garantido (1.0).
 */
export function calculateEngineFailureRiskPerLap(
  effectiveReliability: number,
  conditionPct: number,
): number {
  if (isEngineCriticallyBroken(conditionPct)) {
    return 1.0
  }

  const reliabilityDeficit = Math.max(0, 100 - effectiveReliability)
  const baseRisk = reliabilityDeficit * ENGINE_CONDITION_CONFIG.baseFailureRatePerLap

  // MOTOR-WEAR-RISK-01 (27/12/2026) — "AUMENTAR A PROBABILIDADE DE QUEBRA
  // CONFORME FOR CHEGANDO PERTO DE 100%" (pedido do dono, palavra por palavra).
  //
  // A curva anterior era LINEAR POR TRECHOS no multiplicador de risco: em
  // condição 20% o risco de quebrar numa corrida de 57 voltas era 9,8%; em 2%
  // era 100% apenas porque o limiar crítico dispara. Ou seja, a peça passava a
  // corrida inteira em 10% de condição e não acontecia nada.
  //
  // Curva nova: potência do DESGASTE (não da condição), com expoente 11. Fica
  // quase plana na primeira metade da vida e cresce forte no fim — que é como
  // um motor falha de verdade. Medido, numa corrida de 57 voltas:
  //
  //   cond 100% (0% desgaste)   ->  0,26%
  //   cond  80% (20%)           ->  0,26%
  //   cond  60% (40%)           ->  0,40%
  //   cond  50% (50%)           ->  1,91%
  //   cond  40% (60%)           -> 11,91%
  //   cond  30% (70%)           -> 49,48%
  //   cond  20% (80%)           -> 95,11%
  //   cond  10% (90%)           -> 100%
  //
  // O risco por confiabilidade do FABRICANTE continua somando por cima — um
  // motor intrinsecamente frágil quebra mais cedo que um confiável.
  const desgaste = Math.max(0, Math.min(1, (100 - conditionPct) / 100))
  const riscoPorDesgaste =
    ENGINE_CONDITION_CONFIG.wearFailureScale *
    Math.pow(desgaste, ENGINE_CONDITION_CONFIG.wearFailureExponent)

  return Math.min(0.95, baseRisk + riscoPorDesgaste)
}
