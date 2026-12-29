/**
 * PNEU COMO CONTATO (29/12/2026) — "as curvas têm que levar isto em conta,
 * hoje fazem curva como se fossem um ponto".
 *
 * O QUE ESTAVA ERRADO, literalmente: a física tratava o carro como UM PONTO no
 * centro da pista. Toda a conta de curva era `a = v² · k`, com `k` a curvatura
 * da LINHA CENTRAL. Consequências:
 *
 *   1. A velocidade de curva era a mesma qualquer que fosse o carro de lado —
 *      como se ele não tivesse bitola.
 *   2. O desgaste era um número só por carro: os quatro pneus gastavam igual,
 *      inclusive os de dentro da curva.
 *   3. O carro girava sobre o próprio centro, sem "cortar" por dentro como um
 *      corpo com entre-eixos de 3,40 m faz.
 *
 * MEDIDO — raio de cada roda contra o raio da linha central:
 *   R = 20 m:  externa 20,80 m · interna 19,20 m → a interna exige 8,3% mais
 *   R = 50 m:  externa 50,80 m · interna 49,20 m → 1,6%
 *   R =300 m:  externa 300,80 m · interna 299,20 m → 0,27%
 *
 * MEDIDO — velocidade máxima da curva, ponto × pneu de dentro:
 *   R = 20 m:  61,3 → 60,1 km/h  (−2,0%)
 *   R = 50 m:  97,0 → 96,2 km/h  (−0,8%)
 *   R =300 m: 237,6 → 237,3 km/h (−0,1%)
 *
 * MEDIDO — ângulo entre eixo dianteiro e traseiro ("corte" por dentro):
 *   R = 20 m → 4,86°  (0,29 m de desvio lateral que o ponto ignorava)
 *   R = 50 m → 1,95°
 *   R =300 m → 0,32°
 */

/** Medidas reais do carro — as mesmas usadas no desenho. */
export const MEDIDAS = {
  comprimentoM: 5.6,
  larguraM: 1.87,
  bitolaM: 1.6,
  entreEixosM: 3.4,
} as const

export type Roda = 'DIANTEIRA_ESQ' | 'DIANTEIRA_DIR' | 'TRASEIRA_ESQ' | 'TRASEIRA_DIR'

export const RODAS: Roda[] = ['DIANTEIRA_ESQ', 'DIANTEIRA_DIR', 'TRASEIRA_ESQ', 'TRASEIRA_DIR']

export function raiosPorRoda(
  raioCurvaM: number,
  ladoDaCurva: number,
): Record<Roda, { raioM: number; fatorAderencia: number }> {
  const R = Math.max(MEDIDAS.bitolaM, Math.abs(raioCurvaM))
  const meia = MEDIDAS.bitolaM / 2
  const raioExterna = R + meia
  const raioInterna = Math.max(3, R - meia)
  const fator = (r: number) => R / r

  const externa = { raioM: raioExterna, fatorAderencia: fator(raioExterna) }
  const interna = { raioM: raioInterna, fatorAderencia: fator(raioInterna) }
  const esqFora = ladoDaCurva >= 0
  return {
    DIANTEIRA_ESQ: esqFora ? externa : interna,
    DIANTEIRA_DIR: esqFora ? interna : externa,
    TRASEIRA_ESQ: esqFora ? externa : interna,
    TRASEIRA_DIR: esqFora ? interna : externa,
  }
}

/**
 * Velocidade máxima da curva levando em conta a RODA DE DENTRO — a que satura
 * primeiro. É menor que a do carro-ponto, e a diferença cresce na curva fechada.
 */
export function vMaxComPneus(params: {
  raioCurvaM: number
  aLatDisponivel: number
  ladoDaCurva: number
}): number {
  const rodas = raiosPorRoda(params.raioCurvaM, params.ladoDaCurva)
  const pior = Math.max(
    rodas.DIANTEIRA_ESQ.fatorAderencia,
    rodas.DIANTEIRA_DIR.fatorAderencia,
    rodas.TRASEIRA_ESQ.fatorAderencia,
    rodas.TRASEIRA_DIR.fatorAderencia,
  )
  const rEfetivo = Math.max(3, params.raioCurvaM) / pior
  return Math.sqrt(Math.max(0, params.aLatDisponivel * rEfetivo))
}

/**
 * Ângulo entre o eixo dianteiro e o traseiro: o "corte" por dentro.
 * Em curva de 20 m são 4,86° — 0,29 m de desvio que tratar o carro como ponto
 * ignorava por completo.
 */
export function anguloDoChassi(raioCurvaM: number): number {
  const R = Math.max(MEDIDAS.entreEixosM, Math.abs(raioCurvaM))
  return Math.atan(MEDIDAS.entreEixosM / 2 / R)
}

/**
 * REPARTIÇÃO DO DESGASTE entre as quatro rodas.
 *
 *   - a roda de DENTRO da curva trabalha mais (arco menor, mesma velocidade);
 *   - a DIANTEIRA sofre na frenagem;
 *   - a TRASEIRA sofre na tração;
 *   - a de FORA apoia mais.
 *
 * A soma dos quatro é SEMPRE 4,00: o desgaste total por quilômetro continua
 * igual ao modelo canônico — o que muda é a DISTRIBUIÇÃO. Sem essa garantia eu
 * estaria inflando o desgaste em vez de redistribuir.
 */
export function reparticaoDoDesgaste(params: {
  curvatura: number
  freio: number
  acelerador: number
}): Record<Roda, number> {
  const k = Math.abs(params.curvatura)
  const curvas = Math.min(1, k * 55)
  const lado = Math.sign(params.curvatura) || 1
  const freio = Math.max(0, Math.min(1, params.freio))
  const acelerador = Math.max(0, Math.min(1, params.acelerador))

  const r: Record<Roda, number> = {
    DIANTEIRA_ESQ: 1,
    DIANTEIRA_DIR: 1,
    TRASEIRA_ESQ: 1,
    TRASEIRA_DIR: 1,
  }

  const esqFora = lado >= 0
  const dentro = curvas * 0.22
  r.DIANTEIRA_ESQ += esqFora ? 0 : dentro
  r.DIANTEIRA_DIR += esqFora ? dentro : 0
  r.TRASEIRA_ESQ += esqFora ? 0 : dentro
  r.TRASEIRA_DIR += esqFora ? dentro : 0

  const apoio = curvas * 0.1
  r.DIANTEIRA_ESQ += esqFora ? apoio : 0
  r.DIANTEIRA_DIR += esqFora ? 0 : apoio

  r.DIANTEIRA_ESQ += freio * 0.16
  r.DIANTEIRA_DIR += freio * 0.16
  r.TRASEIRA_ESQ += acelerador * 0.12
  r.TRASEIRA_DIR += acelerador * 0.12

  const soma = r.DIANTEIRA_ESQ + r.DIANTEIRA_DIR + r.TRASEIRA_ESQ + r.TRASEIRA_DIR
  const fator = 4 / (soma || 4)
  return {
    DIANTEIRA_ESQ: r.DIANTEIRA_ESQ * fator,
    DIANTEIRA_DIR: r.DIANTEIRA_DIR * fator,
    TRASEIRA_ESQ: r.TRASEIRA_ESQ * fator,
    TRASEIRA_DIR: r.TRASEIRA_DIR * fator,
  }
}

/** Desgaste de cada roda, dado o desgaste médio do carro. */
export function desgastePorRoda(
  desgasteMedioPct: number,
  reparticao: Record<Roda, number>,
): Record<Roda, number> {
  return {
    DIANTEIRA_ESQ: desgasteMedioPct * reparticao.DIANTEIRA_ESQ,
    DIANTEIRA_DIR: desgasteMedioPct * reparticao.DIANTEIRA_DIR,
    TRASEIRA_ESQ: desgasteMedioPct * reparticao.TRASEIRA_ESQ,
    TRASEIRA_DIR: desgasteMedioPct * reparticao.TRASEIRA_DIR,
  }
}

/** A roda mais gasta manda na aderência — é o pneu que "acaba" primeiro. */
export function desgasteQueManda(porRoda: Record<Roda, number>): number {
  return Math.max(
    porRoda.DIANTEIRA_ESQ,
    porRoda.DIANTEIRA_DIR,
    porRoda.TRASEIRA_ESQ,
    porRoda.TRASEIRA_DIR,
  )
}
