// src/services/circuitWeightedPerformance.ts
// APEX 2.01 — M5-R1 §4: MÉDIA PONDERADA POR CIRCUITO (EXPERIMENTAL, DESATIVADO).
//
// PROBLEMA MEDIDO (M5): `carPerformance` era a MÉDIA SIMPLES dos cinco atributos
// principais. Consequência: +10 em aeroDownforce e +10 em brakingPerformance
// davam EXATAMENTE o mesmo tempo de volta (−0.0449s em Interlagos). Os cinco
// atributos eram matematicamente intercambiáveis — desenvolvimento aerodinâmico
// e desenvolvimento mecânico tinham o mesmo valor em qualquer pista.
//
// ESTE MÓDULO NÃO SUBSTITUI O MODELO HOMOLOGADO. Ele é uma PREPARAÇÃO
// EXPERIMENTAL, desligada por padrão, que depende de aprovação posterior de
// balanceamento. Com a flag desligada, `performanceForCircuit` devolve a MÉDIA
// SIMPLES — o comportamento atual, byte a byte.
//
// O QUE ELE **NÃO** FAZ (decisão explícita do pedido):
//   - não muda o peso global do carro (45%) nem da PU (25%) nem do piloto (30%);
//   - não muda o coeficiente de conversão para tempo de volta (0.04s/ponto);
//   - não inventa características de circuito: usa a sensibilidade aerodinâmica
//     que o motor JÁ modela (getCircuitAeroSensitivity: 1.15 alta carga,
//     0.85 baixa carga, 1.00 padrão).

export type PerformanceAttribute =
  | 'aeroDownforce'
  | 'aeroEfficiency'
  | 'mechanicalGrip'
  | 'chassisBalance'
  | 'brakingPerformance'

export const PERFORMANCE_ATTRIBUTES: PerformanceAttribute[] = [
  'aeroDownforce',
  'aeroEfficiency',
  'mechanicalGrip',
  'chassisBalance',
  'brakingPerformance',
]

/**
 * Flag do modelo experimental. DESLIGADA por padrão — o modelo homologado
 * (média simples) continua valendo em produção e nas carreiras reais.
 * Só liga por atribuição explícita em contexto de teste autorizado.
 */
let experimentoAtivo = false

export function setWeightedModelEnabled(enabled: boolean): void {
  experimentoAtivo = enabled === true
}

export function isWeightedModelEnabled(): boolean {
  return experimentoAtivo
}

/** Pesos por perfil de circuito. Todo peso é positivo e a soma é exatamente 1. */
export type CircuitWeights = Record<PerformanceAttribute, number>

/**
 * PERFIS EXPERIMENTAIS.
 *
 * Fonte das características: `getCircuitAeroSensitivity` (que o motor já usa):
 *   - 1.15 = alta carga aerodinâmica;
 *   - 0.85 = baixa carga / retas longas;
 *   - 1.00 = padrão.
 * A extensão e o número de voltas vêm do catálogo `Circuit` (extensaoKm,
 * voltas). Nenhum número aqui é catálogo inventado: são PESOS, e cada um tem
 * a justificativa escrita ao lado.
 */
export const CIRCUIT_WEIGHT_PROFILES: Record<string, CircuitWeights> = {
  // ALTA CARGA + TÉCNICO (Mônaco, Hungaroring, Singapura):
  // asfalto lento, curvas de baixa velocidade e muros próximos. Aderência
  // mecânica e carga aerodinâmica valem mais que eficiência (não há reta longa
  // para a eficiência se pagar) e freios importam pelas freadas fortes.
  high_downforce: {
    aeroDownforce: 0.3,
    aeroEfficiency: 0.05,
    mechanicalGrip: 0.32,
    chassisBalance: 0.2,
    brakingPerformance: 0.13,
  },
  // BAIXA CARGA / ALTA VELOCIDADE (Monza, Baku, Las Vegas):
  // retas muito longas: eficiência aerodinâmica domina, freios valem pelas
  // freadas de fim de reta, e downforce bruto quase não ajuda (é arrasto).
  low_downforce: {
    aeroDownforce: 0.1,
    aeroEfficiency: 0.4,
    mechanicalGrip: 0.15,
    chassisBalance: 0.1,
    brakingPerformance: 0.25,
  },
  // ALTA CARGA + ALTA VELOCIDADE (Silverstone, Spa, Suzuka):
  // curvas rápidas encadeadas: downforce e equilíbrio pagam, eficiência
  // também (retas médias), aderência mecânica sustenta as mudanças de direção.
  high_speed_downforce: {
    aeroDownforce: 0.32,
    aeroEfficiency: 0.18,
    mechanicalGrip: 0.25,
    chassisBalance: 0.15,
    brakingPerformance: 0.1,
  },
  // PADRÃO (traçados equilibrados): parte dos outros perfis, mas ainda
  // distingue os atributos — não volta a ser média simples.
  balanced: {
    aeroDownforce: 0.24,
    aeroEfficiency: 0.2,
    mechanicalGrip: 0.24,
    chassisBalance: 0.17,
    brakingPerformance: 0.15,
  },
}

/** Normaliza defensivamente: todos positivos e soma 1. */
export function normalizeWeights(w: CircuitWeights): CircuitWeights {
  const out = {} as CircuitWeights
  let soma = 0
  for (const a of PERFORMANCE_ATTRIBUTES) {
    const v = Number(w[a])
    const seguro = Number.isFinite(v) && v > 0 ? v : 0
    out[a] = seguro
    soma += seguro
  }
  if (soma <= 0) {
    // Nunca inventa: se não houver peso válido, cai na distribuição uniforme.
    for (const a of PERFORMANCE_ATTRIBUTES) out[a] = 1 / PERFORMANCE_ATTRIBUTES.length
    return out
  }
  for (const a of PERFORMANCE_ATTRIBUTES) out[a] = Math.round((out[a] / soma) * 1e6) / 1e6
  // corrige arredondamento no último item para somar exatamente 1
  let somaFinal = 0
  for (const a of PERFORMANCE_ATTRIBUTES) somaFinal += out[a]
  const resto = Math.round((1 - somaFinal) * 1e6) / 1e6
  if (resto !== 0) out.brakingPerformance = Math.round((out.brakingPerformance + resto) * 1e6) / 1e6
  return out
}

/**
 * Escolhe o perfil a partir da sensibilidade aerodinâmica que o motor JÁ usa
 * e da extensão do circuito. Não lê nada que não exista no catálogo.
 */
export function weightsForCircuit(input: {
  aeroSensitivity: number
  extensaoKm?: number
  voltas?: number
}): CircuitWeights {
  const sens = Number(input.aeroSensitivity)
  const extensao = Number(input.extensaoKm || 0)
  // retas longas: extensão alta com poucas voltas (Monza, Baku) => baixa carga
  const voltas = Number(input.voltas || 0)
  const mediaKm = voltas > 0 ? extensao : extensao
  if (sens >= 1.1) {
    // alta carga: distinguir técnico (lento) de rápido pela média km/volta
    const porVolta = voltas > 0 ? extensao / voltas : mediaKm
    if (porVolta > 0 && porVolta < 4.5) return CIRCUIT_WEIGHT_PROFILES.high_downforce
    return CIRCUIT_WEIGHT_PROFILES.high_speed_downforce
  }
  if (sens <= 0.9) return CIRCUIT_WEIGHT_PROFILES.low_downforce
  return CIRCUIT_WEIGHT_PROFILES.balanced
}

/** Média simples — o modelo HOMOLOGADO, mantido como referência neutra. */
export function simpleAverage(attrs: Record<string, number>): number {
  let soma = 0
  for (const a of PERFORMANCE_ATTRIBUTES) soma += Number(attrs[a] || 0)
  return soma / PERFORMANCE_ATTRIBUTES.length
}

/** Média ponderada — o modelo EXPERIMENTAL. */
export function weightedAverage(attrs: Record<string, number>, weights: CircuitWeights): number {
  const p = normalizeWeights(weights)
  let soma = 0
  for (const a of PERFORMANCE_ATTRIBUTES) soma += Number(attrs[a] || 0) * p[a]
  return Math.round(soma * 100) / 100
}

/**
 * Devolve o `carPerformance` do cockpit.
 *
 * EXPERIMENTO DESLIGADO (padrão): média simples — comportamento homologado.
 * EXPERIMENTO LIGADO: média ponderada pelo perfil do circuito.
 *
 * Em ambos os casos o valor NÃO ganha bônus: com todos os atributos iguais a
 * média ponderada devolve exatamente o mesmo número que a simples (soma dos
 * pesos = 1). É o teste de "nenhum ganho tecnológico gratuito".
 */
export function performanceForCircuit(
  attrs: Record<string, number>,
  circuit: { aeroSensitivity: number; extensaoKm?: number; voltas?: number },
): { value: number; mode: 'simple' | 'weighted'; weights?: CircuitWeights } {
  if (!experimentoAtivo) {
    return { value: simpleAverage(attrs), mode: 'simple' }
  }
  const weights = weightsForCircuit(circuit)
  return { value: weightedAverage(attrs, weights), mode: 'weighted', weights }
}
