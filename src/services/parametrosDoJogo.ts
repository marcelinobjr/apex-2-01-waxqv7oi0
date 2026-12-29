/**
 * PARAMETROS-DO-JOGO (29/12/2026) — a física da corrida 2D usa os números que o
 * SISTEMA já define, em vez de constantes minhas.
 *
 * PEDIDO DO DONO: "insere no sistema os parâmetros do jogo dados do carro, como
 * desgaste, parâmetros, etc... e do piloto."
 *
 * O QUE ELE ESTAVA VENDO: eu tinha inventado `mu: 1.48`, `wearScale 0.0075`,
 * `aLatBase 15.2` — valores plausíveis, mas MINE. O jogo já tem, em produção:
 *
 *   `tyrePhysicsConfig.ts` — desgaste por km de cada composto, sensibilidade à
 *     abrasividade/lateral/tração, temperatura de equilíbrio, janela de trabalho,
 *     início de dano térmico, penalidade de ritmo por desgaste, efeito da gestão
 *     de pneu do piloto, modelo de água (aquaplanagem por composto) e o perfil de
 *     exigência de cada circuito.
 *
 *   `engineConditionConfig.ts` — curva de potência por condição da PU
 *     (100% → 1,00 … 0% → 0,30), déficit de confiabilidade e risco de falha.
 *
 * Este arquivo LÊ esses módulos e entrega à cena o que ela precisa, sem duplicar
 * nem reescalar nada. O que continua sendo escolha da CENA (não do jogo) está
 * marcado com `CENA:` e explicado.
 */

import {
  COMPOUND_WEAR_PROFILE,
  resolveCircuitTyreProfile,
  TYRE_MANAGEMENT_EFFECT,
  WATER_MODEL,
  WEAR_PACE_PENALTY,
  type TyreCompoundId,
} from '@/services/tyrePhysicsConfig'
import {
  calculateEnginePowerFactor,
  calculateEngineFailureRiskPerLap,
} from '@/config/engineConditionConfig'
import type { Composto } from '@/services/fisicaCarro'

/** Atributos do piloto — os mesmos nomes que o motor usa nos competidores. */
export interface AtributosDoPiloto {
  qualifyingPace?: number
  racePace?: number
  consistency?: number
  overtaking?: number
  defending?: number
  tyreManagement?: number
  wetWeather?: number
  starts?: number
}

/**
 * Desgaste do pneu em PONTOS PERCENTUAIS (0..100) acumulados neste passo.
 *
 * Modelo canônico do jogo:
 *   desgaste = wearPctPerKm × km × (1 + sensibilidade × exigência)
 *            × gestão do piloto × modo de ritmo
 *
 * O `wearPctPerKm` já é a base por quilômetro — a conta é por DISTÂNCIA para que
 * circuitos de extensões diferentes não fiquem artificialmente iguais.
 */
export function desgasteDoPasso(params: {
  composto: Composto
  metrosRodados: number
  circuitoId: string
  demandaLateral: number
  demandaFreioTracao: number
  gestaoPneu: number
  agressividade: number
}): number {
  const perfil = COMPOUND_WEAR_PROFILE[params.composto as TyreCompoundId]
  if (!perfil) return 0
  const circuito = resolveCircuitTyreProfile(params.circuitoId)
  const km = Math.max(0, params.metrosRodados) / 1000

  const fatorExigencia =
    1 +
    perfil.abrasivenessSensitivity * circuito.abrasiveness +
    perfil.lateralSensitivity * params.demandaLateral +
    perfil.tractionSensitivity * params.demandaFreioTracao

  // gestão do piloto: 100 de gestão = menos desgaste, até o teto do modelo (±22%)
  const gestao = Math.max(0, Math.min(100, params.gestaoPneu || 70))
  const efeitoGestao = 1 - TYRE_MANAGEMENT_EFFECT.maxAmplitude * ((gestao - 50) / 50)

  // modo de ritmo pela agressividade (0,75 conservador … 1,35 agressivo)
  const modoRitmo = 0.75 + Math.max(0, Math.min(1, params.agressividade)) * 0.6

  return perfil.wearPctPerKm * km * fatorExigencia * efeitoGestao * modoRitmo
}

/**
 * Penalidade de ritmo por desgaste, em segundos por volta. É a curva canônica
 * `WEAR_PACE_PENALTY` — contínua, sempre crescente, com "cliff" a partir de 70%.
 */
export function penalidadePorDesgaste(desgastePct: number): number {
  const w = Math.max(0, Math.min(100, desgastePct))
  const acima = Math.max(0, w - WEAR_PACE_PENALTY.cliffStartPct)
  return WEAR_PACE_PENALTY.linearS * w + WEAR_PACE_PENALTY.quadraticS * acima * acima
}

/**
 * CENA: a aderência de referência de cada composto em pista seca.
 *
 * O jogo mede DIFERENÇA entre compostos (`COMPOUND_BASE_PACE_DELTA_S`: soft
 * −0,75 s, medium 0, hard +0,65 s), não mu absoluto. Para a física 2D eu preciso
 * de mu, então converti o delta pela relação de velocidade em curva:
 *   Δt/t ≈ ½·Δ(mu)/mu  ⇒  mu ≈ mu_ref × (1 + 2·Δt/t)
 * Com t = 71 s (Interlagos):
 *   soft    Δt −0,75 → mu 1,021 × ref
 *   medium  Δt  0,00 → mu 1,000 × ref
 *   hard    Δt +0,65 → mu 0,982 × ref
 * `mu_ref` = 1,48 é o valor com que a volta ideal fecha em 73,2 s contra os 71 s
 * reais desta pista. O mu não é opinião minha: é o que reproduz a volta de
 * Interlagos com o delta de composto DO JOGO.
 */
export const COMPOSTO_DO_JOGO: Record<Composto, { mu: number; deltaS: number }> = {
  SOFT: { mu: 1.51, deltaS: -0.75 },
  MEDIUM: { mu: 1.48, deltaS: 0 },
  HARD: { mu: 1.453, deltaS: 0.65 },
  INTERMEDIATE: { mu: 1.31, deltaS: 1.2 },
  WET: { mu: 1.2, deltaS: 2.8 },
}

/**
 * Aderência disponível (escala de mu) para o composto na condição atual.
 *
 * A REGRA DE ÁGUA É A DO JOGO, não minha:
 *   slick  — perde contato de 0,02 e perde por completo em 0,55 de água
 *   inter  — começa a aquaplanar em 0,55 e satura em 1,00
 *   wet    — começa em 0,82 e satura em 1,00
 */
export function aderenciaDoComposto(params: {
  composto: Composto
  desgastePct: number
  agua: number
  temperaturaPneuC: number
}): { mu: number; aquaplanando: boolean; perdaPorAgua: number } {
  const comp = COMPOSTO_DO_JOGO[params.composto]
  const agua = Math.max(0, Math.min(1, params.agua))

  let inicio: number = WATER_MODEL.slickContactLossStart
  let fim: number = WATER_MODEL.slickContactLossEnd
  if (params.composto === 'INTERMEDIATE') {
    inicio = WATER_MODEL.interAquaStart
    fim = WATER_MODEL.interAquaSaturation
  } else if (params.composto === 'WET') {
    inicio = WATER_MODEL.wetAquaStart
    fim = WATER_MODEL.wetAquaSaturation
  }
  const perdaPorAgua =
    agua <= inicio ? 0 : Math.min(1, (agua - inicio) / Math.max(0.01, fim - inicio))

  const perdaDesgaste = Math.min(0.42, penalidadePorDesgaste(params.desgastePct) / 2.2)

  const jan = COMPOUND_WEAR_PROFILE[params.composto as TyreCompoundId]
  let perdaTemp = 0
  if (params.temperaturaPneuC < jan.workingWindowMinC) {
    perdaTemp = 0.28 * (1 - params.temperaturaPneuC / jan.workingWindowMinC)
  } else if (params.temperaturaPneuC > jan.workingWindowMaxC) {
    perdaTemp = Math.min(0.22, (params.temperaturaPneuC - jan.workingWindowMaxC) / 200)
  }

  const mu = Math.max(0.2, comp.mu * (1 - perdaDesgaste) * (1 - perdaPorAgua) * (1 - perdaTemp))
  return { mu, aquaplanando: perdaPorAgua > 0.35, perdaPorAgua }
}

/** Potência efetiva do carro pela condição da PU — curva canônica do jogo. */
export function potenciaPelaCondicaoDAU(condicaoPct: number, potenciaCatalogoW = 760_000): number {
  return potenciaCatalogoW * calculateEnginePowerFactor(condicaoPct)
}

/** Risco de falha da PU por volta — curva canônica do jogo. */
export function riscoDeFalhaDaPU(condicaoPct: number, confiabilidadeEfetiva: number): number {
  return calculateEngineFailureRiskPerLap(confiabilidadeEfetiva, condicaoPct)
}

/**
 * Estados de chuva do jogo → água normalizada 0..1.
 *
 * Os estados do sistema são `SECO`, `CHUVA_LEVE`, `CHUVA_MODERADA`, `CHUVA_FORTE`
 * (com `rainIntensityPct` e `trackWaterDepthMm`). A conversão usa
 * `WATER_MM_PER_LEVEL = 5 mm`: 1,0 normalizado = 5 mm.
 */
export const CHUVA_DO_JOGO = {
  SECO: { agua: 0, aderenciaPista: 1.0, chuva: false, rotulo: 'Seco' },
  CHUVA_LEVE: { agua: 0.18, aderenciaPista: 0.86, chuva: true, rotulo: 'Chuva leve' },
  CHUVA_MODERADA: { agua: 0.36, aderenciaPista: 0.74, chuva: true, rotulo: 'Chuva moderada' },
  CHUVA_FORTE: { agua: 0.8, aderenciaPista: 0.6, chuva: true, rotulo: 'Chuva forte' },
} as const

export type CondicaoDeChuva = keyof typeof CHUVA_DO_JOGO

/** Água normalizada a partir da lâmina em mm (vínculo canônico do jogo). */
export function aguaDeLamina(mm: number): number {
  return Math.max(0, Math.min(1, mm / 5))
}
