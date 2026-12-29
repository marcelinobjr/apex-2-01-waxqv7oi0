/**
 * ONDE FICA A VIA DE BOXES NO TRAÇADO (29/12/2026)
 *
 * O QUE O VÍDEO DO GPRO MOSTRA: o carro entra no pit lane por uma boca, na
 * RETA DOS BOXES, e sai por outra, no fim dela. Não existe via de boxes
 * paralela ao circuito inteiro.
 *
 * O QUE EU TINHA FEITO: desenhava a via ao lado da pista em TODO o traçado,
 * como se fosse uma segunda pista.
 *
 * O QUE FAZER AGORA:
 *   - A via existe só num trecho: da entrada até a saída, sobre a reta mais
 *     longa do circuito.
 *   - `acharRetaDosBoxes()` acha essa reta pelo MÍNIMO DE CURVATURA — medido no
 *     traçado carregado, não é valor fixo por circuito.
 *   - O carro só entra no box quando está dentro desse trecho. Fora dele, o
 *     pedido fica guardado e é executado quando o carro chegar lá.
 */

export interface TrechoDaVia {
  /** Distância de traçado onde a via começa (m). */
  inicioS: number
  /** Onde a via termina (m). */
  fimS: number
  /** Quanto a via fica afastada do eixo da pista (m). */
  distanciaM: number
  /** Comprimento da via, em metros. */
  comprimentoM: number
}

/**
 * Acha a reta dos boxes: a janela de menor soma de curvatura.
 *
 * MEDIDO em Interlagos (4.309 m): a reta dos boxes é a região de curvatura
 * praticamente zero entre a Junção (T12) e o S do Senna (T1). Com janela de
 * 420 m, a soma de curvatura ali é muito menor que a média do circuito.
 */
export function acharRetaDosBoxes(params: {
  s: number[]
  curvaturas: number[]
  comprimentoM: number
  janelaM?: number
}): TrechoDaVia {
  const { s, curvaturas, comprimentoM } = params
  const n = curvaturas.length
  const janelaM = params.janelaM ?? Math.min(420, comprimentoM * 0.12)
  const passo = s.length > n ? s[n] / n : comprimentoM / n

  let melhorI = 0
  let melhorSoma = Infinity
  const amostrasPorJanela = Math.max(4, Math.round(janelaM / Math.max(0.5, passo)))

  for (let i = 0; i < n; i++) {
    let soma = 0
    for (let k = 0; k < amostrasPorJanela; k++) {
      soma += Math.abs(curvaturas[(i + k) % n])
    }
    if (soma < melhorSoma) {
      melhorSoma = soma
      melhorI = i
    }
  }

  const inicioS = s[melhorI] ?? 0
  const comprimentoVia = Math.min(janelaM, comprimentoM * 0.6)
  return {
    inicioS,
    fimS: (inicioS + comprimentoVia) % comprimentoM,
    distanciaM: 7,
    comprimentoM: comprimentoVia,
  }
}

/** O carro está dentro do trecho onde é possível entrar no box? */
export function dentroDoTrecho(vi: TrechoDaVia, sDoCarro: number, comprimentoM: number): boolean {
  const a = ((vi.inicioS % comprimentoM) + comprimentoM) % comprimentoM
  const b = ((vi.fimS % comprimentoM) + comprimentoM) % comprimentoM
  const c = ((sDoCarro % comprimentoM) + comprimentoM) % comprimentoM
  if (a <= b) return c >= a && c <= b
  return c >= a || c <= b
}

/** Quanto falta, em metros, para o carro chegar à boca da via. */
export function metrosAteAVia(vi: TrechoDaVia, sDoCarro: number, comprimentoM: number): number {
  const a = ((vi.inicioS % comprimentoM) + comprimentoM) % comprimentoM
  const c = ((sDoCarro % comprimentoM) + comprimentoM) % comprimentoM
  const d = a - c
  return d >= 0 ? d : d + comprimentoM
}
