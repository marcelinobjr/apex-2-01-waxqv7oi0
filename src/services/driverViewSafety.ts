import type { DriverAttributes } from '@/data/game'

/**
 * MARKET-PROFILE-FIX-01 (28/11/2026)
 *
 * Fichas sintéticas (pilotos gen_* resolvidos só por contrato/ledger, ou itens
 * enriquecidos do mercado sem ficha canônica) chegam sem o objeto `atributos`.
 * O DriverProfileDialog e o NegotiationBox leem `atributos` direto — qualquer
 * ausência derruba o render (a "tela preta" relatada pelo dono).
 *
 * `neutralDriverAttributes` devolve um conjunto neutro derivado do overall:
 * nem vazio, nem atributos inflados (zero ganho de balanceamento — o dono
 * veta mudança de balanceamento; é só tolerância de exibição/negociação).
 *
 * GRUPO A (29/11/2026): incorporado do APEX 2.0 sem alteração de lógica.
 */
export function neutralDriverAttributes(overall: number): DriverAttributes {
  const base = Math.max(1, Math.min(99, Math.round(overall)))
  return {
    qualifyingPace: base,
    racePace: base,
    consistency: base,
    starts: base,
    overtaking: base,
    defending: base,
    wetWeather: base,
    tyreManagement: base,
    adaptability: base,
    technicalFeedback: base,
    pressureControl: base,
    teamwork: base,
    // Regra canônica: potencial_max oculto na camada de gestão direta
    potentialMax: base,
    developmentRate: base,
    personality: 'equilibrado',
  }
}
