/**
 * APEX GP Manager 2.0 — TRACK-01 (27/12/2026, autorizado pelo dono)
 *
 * EVOLUÇÃO DA SUPERFÍCIE DA PISTA — emborrachamento, sujeira, resíduos e
 * aderência efetiva. O motor está em `trackSurfaceService.ts`.
 *
 * PEDIDO DO DONO, palavra por palavra:
 *   "a classificação assim como os treinos livres ocorrem durante o tempo
 *    estabelecido para todos os carros do grid. assim, eles tem que entrar e
 *    tomar seus tempos ao longo do tempo regulamentar e nao ficar la desde o
 *    começo. temos que inserir o emborrachamento da pista, aumentando a
 *    aderência até 110% ou diminuindo no caso de pista fria ou chuva."
 *
 * ESTES NÚMEROS SÃO CALIBRAÇÃO DO JOGO, NÃO MEDIÇÃO REAL.
 * A missão proíbe apresentar coeficiente de jogo como engenharia publicada. Cada
 * circuito é ancorado em dois DADOS REAIS que já existem no jogo:
 *   1. `tipo` do circuito em `circuitsRaw` (Urbano / Misto / Permanente) —
 *      define o perfil de base;
 *   2. a observação oficial de superfície desse mesmo cadastro, quando ela
 *      existe ("asfalto muito abrasivo", "asfalto liso; aderência evolui",
 *      "baixa abrasividade", "evolução rápida").
 * Circuito sem sinal próprio fica com o perfil do seu tipo — nunca com um valor
 * inventado só para ele.
 *
 * CENTRALIZAÇÃO: todo coeficiente de calibração mora neste arquivo. Nenhum
 * número mágico no serviço nem na tela.
 */

import type { TyreCompoundId } from '@/services/tyrePhysicsConfig'

export const TRACK_SURFACE_CONFIG_VERSION = 'track-surface-1.0.0'

// ============================================================================
// 1. PARÂMETROS POR CIRCUITO
// ============================================================================

export type CircuitSurfaceType = 'Urbano' | 'Misto' | 'Permanente'

export interface CircuitSurfaceParams {
  /** Abrasividade do asfalto, 0..1. Gasta pneu E decide quanto grão solta. */
  readonly abrasiveness: number
  /** Facilidade com que a borracha se deposita, 0..1. */
  readonly depositionRate: number
  /** Capacidade de escoar água, 0..1. Alto = seca rápido E lava pouco. */
  readonly drainage: number
  /** Velocidade de secagem sem tráfego, 0..1. */
  readonly dryingRate: number
  /** Formação de resíduos fora do traçado, 0..1. */
  readonly marbleRate: number
  /** Condição inicial do fim de semana (pista "crua"), 0..1. */
  readonly initialRubber: number
  readonly tipo: CircuitSurfaceType
}

/**
 * Perfis de PARTIDA POR TIPO DE CIRCUITO — a "condição inicial típica" da missão.
 * Cada circuito pode divergir por dado próprio (ver os overrides).
 */
export const SURFACE_BY_TYPE: Readonly<Record<CircuitSurfaceType, CircuitSurfaceParams>> = {
  // Urbano: pouco emborrachado, mais sujo, evolui muito.
  Urbano: {
    abrasiveness: 0.5,
    depositionRate: 0.75,
    drainage: 0.3,
    dryingRate: 0.55,
    marbleRate: 0.7,
    initialRubber: 0.42,
    tipo: 'Urbano',
  },
  // Misto/temporário: meio caminho, evolução rápida quando o asfalto é novo.
  Misto: {
    abrasiveness: 0.44,
    depositionRate: 0.62,
    drainage: 0.48,
    dryingRate: 0.62,
    marbleRate: 0.55,
    initialRubber: 0.3,
    tipo: 'Misto',
  },
  // Permanente: já usado, drena e seca melhor, evolui gradual.
  Permanente: {
    abrasiveness: 0.42,
    depositionRate: 0.55,
    drainage: 0.62,
    dryingRate: 0.58,
    marbleRate: 0.42,
    initialRubber: 0.18,
    tipo: 'Permanente',
  },
}

/**
 * CIRCUITOS COM DIVERGÊNCIA EM RELAÇÃO AO PERFIL DO SEU TIPO.
 *
 * A divergência vem da observação oficial de superfície do cadastro
 * (`circuitsRaw[...].observacoes`) e está registrada no comentário de cada
 * linha, para ninguém achar que é número inventado.
 */
export const CIRCUIT_SURFACE_OVERRIDES: Readonly<Record<string, CircuitSurfaceParams>> = {
  // "Circuito de parque com asfalto liso; aderência evolui ao longo do fim de semana."
  'CIR-0001': {
    abrasiveness: 0.3,
    depositionRate: 0.8,
    drainage: 0.3,
    dryingRate: 0.55,
    marbleRate: 0.7,
    initialRubber: 0.2,
    tipo: 'Urbano',
  },
  // "Asfalto muito abrasivo; frenagens fortes e corrida noturna com queda de temperatura."
  'CIR-0004': {
    abrasiveness: 0.72,
    depositionRate: 0.55,
    drainage: 0.62,
    dryingRate: 0.58,
    marbleRate: 0.62,
    initialRubber: 0.18,
    tipo: 'Permanente',
  },
  // "Temporário no Hard Rock Stadium; calor elevado e asfalto com evolução rápida."
  'CIR-0006': {
    abrasiveness: 0.44,
    depositionRate: 0.78,
    drainage: 0.48,
    dryingRate: 0.62,
    marbleRate: 0.55,
    initialRubber: 0.24,
    tipo: 'Misto',
  },
  // "Asfalto liso; hairpin Adelaide após reta longa."
  'CIR-0032': {
    abrasiveness: 0.28,
    depositionRate: 0.66,
    drainage: 0.62,
    dryingRate: 0.58,
    marbleRate: 0.42,
    initialRubber: 0.18,
    tipo: 'Permanente',
  },
  // "Traçado no parque olímpico com asfalto de baixa abrasividade."
  'CIR-0043': {
    abrasiveness: 0.26,
    depositionRate: 0.5,
    drainage: 0.48,
    dryingRate: 0.62,
    marbleRate: 0.55,
    initialRubber: 0.3,
    tipo: 'Misto',
  },
  // Ruas: asfalto irregular e mais sujo que a média do tipo.
  'CIR-0005': {
    abrasiveness: 0.54,
    depositionRate: 0.75,
    drainage: 0.3,
    dryingRate: 0.55,
    marbleRate: 0.7,
    initialRubber: 0.42,
    tipo: 'Urbano',
  },
  'CIR-0008': {
    abrasiveness: 0.54,
    depositionRate: 0.75,
    drainage: 0.3,
    dryingRate: 0.55,
    marbleRate: 0.7,
    initialRubber: 0.42,
    tipo: 'Urbano',
  },
  'CIR-0017': {
    abrasiveness: 0.54,
    depositionRate: 0.75,
    drainage: 0.3,
    dryingRate: 0.55,
    marbleRate: 0.7,
    initialRubber: 0.42,
    tipo: 'Urbano',
  },
  'CIR-0018': {
    abrasiveness: 0.54,
    depositionRate: 0.75,
    drainage: 0.3,
    dryingRate: 0.55,
    marbleRate: 0.7,
    initialRubber: 0.42,
    tipo: 'Urbano',
  },
  'CIR-0022': {
    abrasiveness: 0.54,
    depositionRate: 0.75,
    drainage: 0.3,
    dryingRate: 0.55,
    marbleRate: 0.7,
    initialRubber: 0.42,
    tipo: 'Urbano',
  },
  // Adelaide: rua histórica, superfície antiga e mais agressiva.
  'CIR-0033': {
    abrasiveness: 0.66,
    depositionRate: 0.75,
    drainage: 0.3,
    dryingRate: 0.55,
    marbleRate: 0.7,
    initialRubber: 0.42,
    tipo: 'Urbano',
  },
  // "Interlagos: asfalto agressivo e traçado anti-horário."
  'CIR-0021': {
    abrasiveness: 0.62,
    depositionRate: 0.55,
    drainage: 0.62,
    dryingRate: 0.58,
    marbleRate: 0.58,
    initialRubber: 0.18,
    tipo: 'Permanente',
  },
  // Monza: pouca curva, deposição acontece nas freadas e não no miolo.
  'CIR-0016': {
    abrasiveness: 0.36,
    depositionRate: 0.46,
    drainage: 0.62,
    dryingRate: 0.58,
    marbleRate: 0.42,
    initialRubber: 0.18,
    tipo: 'Permanente',
  },
  // Spa: alta carga lateral, deposição forte no miolo.
  'CIR-0013': {
    abrasiveness: 0.4,
    depositionRate: 0.68,
    drainage: 0.62,
    dryingRate: 0.58,
    marbleRate: 0.42,
    initialRubber: 0.18,
    tipo: 'Permanente',
  },
}

/** Resolve o perfil de superfície de um circuito (dado próprio > tipo > fallback). */
export function resolveCircuitSurface(
  circuitId: string | null | undefined,
  circuitType?: string | null,
): CircuitSurfaceParams {
  if (circuitId && CIRCUIT_SURFACE_OVERRIDES[circuitId]) {
    return CIRCUIT_SURFACE_OVERRIDES[circuitId]
  }
  const tipo = (circuitType || '').trim() as CircuitSurfaceType
  return SURFACE_BY_TYPE[tipo] ?? SURFACE_BY_TYPE.Permanente
}

// ============================================================================
// 2. COEFICIENTES DO MODELO
// ============================================================================

/**
 * DEPOSIÇÃO DE BORRACHA.
 *
 * A taxa DECAI conforme a superfície satura `(1 - borracha)`, então nunca há
 * crescimento linear infinito. `saturationExponent` acima de 1 faz a pista
 * "resistir" no começo e encher de vez nas últimas voltas — é o que produz a
 * curva real de um TL1.
 */
export const DEPOSITION = {
  /** Fração da saturação depositada em 1 km de carro no traçado ideal. */
  perKmFullRate: 0.0045,
  /** Expoente da saturação: >1 = começa devagar, acelera no fim. */
  saturationExponent: 1.35,
  /** Fator do composto. Macio deposita mais por contato mais macio. */
  compoundFactor: {
    SOFT: 1.12,
    MEDIUM: 1.0,
    HARD: 0.86,
    INTERMEDIATE: 0.22,
    WET: 0.1,
  } as Record<TyreCompoundId, number>,
  /** Abaixo desta temperatura de solo a borracha pouco gruda (pista fria). */
  coldTrackC: 18,
  /** Acima desta temperatura o asfalto amolece e desgasta em vez de reter. */
  hotTrackC: 52,
  /** Multiplicador da limpeza (poeira) por km por carro. */
  cleaningPerKm: 0.0006,
  /** Abrasividade converte em resíduo solto (marbles) fora do traçado. */
  marblePerKm: 0.0008,
}

/** LAVAGEM PELA CHUVA — exponencial com PISO de remoção, nunca zera. */
export const RAIN_WASH = {
  /**
   * `k` da exponencial de lavagem: exp(-k × exposição efetiva), onde a
   * exposição é intensidade normalizada × minutos × (1 - drenagem).
   */
  k: 0.0022,
  /**
   * Piso: por mais que chova, uma fração da borracha fica no poro do asfalto.
   * Sem este piso a exponencial nunca chega a zero E o resto acumularia entre
   * etapas — o defeito de modelagem que eu apontei no diagnóstico.
   */
  retentionFloor: 0.12,
  /** Chuva forte também retira marble: resíduo solto é o primeiro a ir embora. */
  marbleWashK: 0.004,
}

/** SECAGEM — quando a chuva para. Tráfego seca mais rápido só no traçado ideal. */
export const DRYING = {
  /** Fração da água removida por minuto com pista neutra e sem tráfego. */
  perMinBase: 0.012,
  /** Ganho máximo do tráfego no traçado ideal (0.4 = +40%). */
  trafficBoostMax: 0.4,
}

/** ADERÊNCIA EFETIVA — o índice que o motor consome. */
export const GRIP = {
  /**
   * Ganho máximo de aderência por emborrachamento. 0.10 = +10% no teto
   * (é o "até 110%" do pedido). Passa de 1,0 de propósito: borracha de verdade
   * faz o pneu trabalhar acima do asfalto cru.
   */
  maxRubberBonus: 0.1,
  /** Perda máxima de aderência por sujeira (pista "crua", urbano, TL1). */
  maxDirtPenalty: 0.08,
  /** Perda máxima fora do traçado ideal por marbles (escorregar na borracha solta). */
  maxMarblePenalty: 0.09,
  /** Ganho de aderência fora do traçado por EMBORRACHAMENTO (bem menor que dentro). */
  offLineRubberShare: 0.25,
  /** Chuva fria reduz aderência mesmo com borracha. */
  maxColdPenalty: 0.05,
  /** Temperatura de solo em que o asfalto começa a se comportar bem. */
  coldTrackC: 20,
  /** Temperatura de solo em que a pista está totalmente "quente". */
  warmTrackC: 40,
}

/**
 * PENALIDADE DE RITMO POR ADERÊNCIA — o único ponto que toca o tempo de volta.
 *
 * A missão proíbe duplicar penalidade. Por isso este é um DELTA em s/volta
 * entre a aderência DESTA volta e a aderência de REFERÊNCIA da sessão
 * (`referenceGrip`, congelada na primeira volta de cada sessão). Assim:
 *   - o primeiro carro a andar não ganha nem perde nada;
 *   - o último ganha o que a pista evoluiu enquanto os outros andaram;
 *   - o mesmo valor vale para jogador e IA, então a comparação é justa.
 */
export const GRIP_PACE = {
  /** Segundos por volta perdidos quando a aderência fica 1.00 abaixo da referência. */
  secondsPerFullGrip: 9.0,
  /** Teto do efeito, s/volta. Evita que uma pista muito crua "exploda" o tempo. */
  maxDeltaS: 1.6,
}

// ============================================================================
// 3. LEITURA PARA A TELA E PARA O ENGENHEIRO
// ============================================================================

export type SurfaceTrend = 'SUBINDO' | 'ESTAVEL' | 'CAINDO'

/** Faixa de aderência relativa → rótulo legível (nunca só cor). */
export function gripLabel(grip: number): string {
  if (grip >= 1.06) return 'Muito alta'
  if (grip >= 1.02) return 'Alta'
  if (grip >= 0.98) return 'Normal'
  if (grip >= 0.92) return 'Baixa'
  return 'Muito baixa'
}

export function surfaceTrendLabel(trend: SurfaceTrend): string {
  if (trend === 'SUBINDO') return 'Evoluindo'
  if (trend === 'CAINDO') return 'Perdendo aderência'
  return 'Estável'
}
