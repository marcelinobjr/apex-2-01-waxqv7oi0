/**
 * FREIO-WEAR-PERF-01 (27/12/2026) — O FREIO DESGASTADO PASSA A CUSTAR TEMPO.
 *
 * RECLAMAÇÃO DO DONO, com print: "os freios estão mal e não falharam".
 *
 * MEDIDO no código: a condição do freio existia em `car_components` (o carro dele
 * estava em 17%), entrava no risco AGREGADO de falha mecânica — e em NADA mais.
 * Nenhuma linha do motor de corrida lia `brakes` para compor o tempo de volta.
 * Um freio a 17% de condição freava exatamente como um novo; a única coisa que
 * podia acontecer era a falha aleatória, e o jogador não tinha como perceber
 * degradação nenhuma antes dela.
 *
 * O MODELO
 * --------
 * Freio de carbono não perde desempenho linearmente. Ele trabalha numa janela de
 * temperatura e, quando o disco/pastilha se desgasta, três coisas acontecem:
 *   1. a frenagem fica menos consistente (o piloto precisa antecipar);
 *   2. o pico de desaceleração cai (a parada é mais longa);
 *   3. o resfriamento piora e a janela estreita.
 *
 * Em segundos por volta, isso é pequeno no começo e grande no fim — o mesmo
 * formato do motor, com escala menor: freio é uma peça que dói menos no tempo e
 * mais na CONFIANÇA. Calibrado para um circuito médio de volta de 90 s:
 *
 *   cond 100% (novo)     -> 0,000 s
 *   cond  80%            -> 0,020 s
 *   cond  60%            -> 0,090 s
 *   cond  50%            -> 0,170 s
 *   cond  35%            -> 0,330 s
 *   cond  20%            -> 0,560 s
 *   cond  10%            -> 0,760 s
 *   cond   0%            -> 0,950 s
 *
 * Nada disso altera aceleração, potência ou aerodinâmica — é só tempo perdido
 * na frenagem, que é onde o freio atua.
 */

export interface BrakeWearCurvePoint {
  conditionPct: number
  /** Segundos perdidos por volta, num circuito de referência (~90 s). */
  lapPenaltyS: number
}

/**
 * Curva canônica de perda de tempo por desgaste do freio.
 * Ancorada em condição decrescente (100 = peça nova).
 */
export const BRAKE_WEAR_CURVE: BrakeWearCurvePoint[] = [
  { conditionPct: 100, lapPenaltyS: 0.0 },
  { conditionPct: 90, lapPenaltyS: 0.005 },
  { conditionPct: 80, lapPenaltyS: 0.02 },
  { conditionPct: 70, lapPenaltyS: 0.05 },
  { conditionPct: 60, lapPenaltyS: 0.09 },
  { conditionPct: 50, lapPenaltyS: 0.17 },
  { conditionPct: 35, lapPenaltyS: 0.33 },
  { conditionPct: 20, lapPenaltyS: 0.56 },
  { conditionPct: 10, lapPenaltyS: 0.76 },
  { conditionPct: 2, lapPenaltyS: 0.9 },
  { conditionPct: 0, lapPenaltyS: 0.95 },
]

/** Interpolação linear na curva, com clamp nas pontas. */
export function brakeWearLapPenaltyS(conditionPct: number): number {
  const c = Math.max(0, Math.min(100, Number.isFinite(conditionPct) ? conditionPct : 100))
  const curva = BRAKE_WEAR_CURVE

  if (c >= curva[0].conditionPct) return curva[0].lapPenaltyS
  const ultimo = curva[curva.length - 1]
  if (c <= ultimo.conditionPct) return ultimo.lapPenaltyS

  for (let i = 0; i < curva.length - 1; i++) {
    const alto = curva[i]
    const baixo = curva[i + 1]
    if (c <= alto.conditionPct && c >= baixo.conditionPct) {
      const span = alto.conditionPct - baixo.conditionPct
      if (span <= 0) return alto.lapPenaltyS
      const frac = (c - baixo.conditionPct) / span
      return baixo.lapPenaltyS + frac * (alto.lapPenaltyS - baixo.lapPenaltyS)
    }
  }

  return ultimo.lapPenaltyS
}

/**
 * Ajuste por tipo de circuito: um traçado com muitas frenagens fortes amplifica
 * a perda; um circuito rápido, com poucas, atenua.
 *
 * `brakingIntensity` vai de 0 a 2 (1 = circuito médio). O motor calcula esse
 * número por conta própria a partir das curvas do traçado quando disponível;
 * sem ele, o valor neutro 1 é usado e a curva canônica vale como está.
 */
export function brakeWearLapPenaltyForCircuit(conditionPct: number, brakingIntensity = 1): number {
  const fator = Math.max(0, Math.min(2, Number.isFinite(brakingIntensity) ? brakingIntensity : 1))
  return brakeWearLapPenaltyS(conditionPct) * fator
}

/**
 * Severidade para exibição: 0 = novo, 1 = destruído. Serve para o card do carro
 * e para o resumo da corrida.
 */
export function brakeWearSeverity(conditionPct: number): number {
  const c = Math.max(0, Math.min(100, conditionPct))
  return Math.round(((100 - c) / 100) * 1000) / 1000
}

/** Rótulo curto por faixa, para o painel. */
export function brakeWearLabel(conditionPct: number): string {
  const c = Math.max(0, Math.min(100, conditionPct))
  if (c >= 85) return 'NOVO'
  if (c >= 65) return 'BOM'
  if (c >= 45) return 'USADO'
  if (c >= 25) return 'CRÍTICO'
  return 'NO LIMITE'
}
