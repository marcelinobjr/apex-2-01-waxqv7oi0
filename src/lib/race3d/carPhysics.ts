/**
 * FÍSICA DO CARRO NO 3D — 3D-FISICA-01 (26/12/2026)
 *
 * PEDIDO DO DONO:
 *   "fisica, rotação, frenagem, aceleração"
 *
 * O QUE ESTE ARQUIVO FAZ E O QUE NÃO FAZ
 * --------------------------------------
 * NÃO é dinâmica veicular (derrapagem, transferência de peso, suspensão). Isso
 * exigiria um modelo de pneus e um solver de forças rodando por metro — projeto
 * de semanas, e o motor não grava o dado que ele precisaria.
 *
 * É CINEMÁTICA COM LIMITES FÍSICOS REAIS, derivada da geometria da pista:
 *
 *   - A pista já traz `maxSpeed` por amostra, calculada da CURVATURA real do
 *     traçado (`LATERAL_ACCEL = 26 m/s²` no `track.ts`). Ou seja: numa curva
 *     fechada o limite é baixo, numa reta é alto. Isso é física de verdade,
 *     medida do desenho do circuito.
 *
 *   - O carro ACELERA limitado pela potência e FREIA limitado pela aderência,
 *     em vez de andar a velocidade média da volta como antes. Consequência
 *     visível: ele sai lento da curva, chega rápido ao fim da reta, e a
 *     velocidade muda ao longo da volta — que é o que faz parecer um carro.
 *
 *   - A ROTAÇÃO da carroceria segue a curvatura: o carro INCLINA na curva (roll)
 *     e LEVANTA o nariz na freada / ABAIXA na aceleração (pitch). É o que o dono
 *     chamou de "rotação".
 *
 * GARANTIA: o tempo de volta continua o do resultado homologado. O carro percorre
 * a volta com um perfil de velocidade que respeita os limites da pista, mas
 * escalado para fechar exatamente no `lapTimeS` dele. Assim o 3D fica bonito
 * SEM mentir sobre o tempo — o número da tabela e o do 3D continuam iguais.
 */

import type { Track } from './track'

/** Aceleração lateral que o carro suporta (m/s²) — o mesmo valor do `track.ts`. */
const LATERAL_ACCEL = 26
/** Frenagem: a F1 freia a ~5 g. Usamos 4,2 g de teto. */
const BRAKE_DECEL = 42
/** Aceleração motriz de referência (m/s²) a baixa velocidade. */
const ACCEL_MAX = 12
/** Abaixo desta velocidade fracionária, o carro está "parado". */
const EPS = 1e-4

export interface PerfilDaVolta {
  /** Comprimento da volta (m). */
  comprimento: number
  /** Velocidade limite (m/s) em cada amostra da pista. */
  limite: number[]
  /**
   * Velocidade efetiva (m/s) por amostra, já escalada para fechar no tempo
   * homologado da volta.
   */
  efetiva: number[]
  /** Tempo que o perfil leva (s) — deve ser ≈ `lapTimeS` do resultado. */
  tempoS: number
}

/**
 * Pré-calcula o perfil de velocidade de UMA volta.
 *
 * Passo 1 — limite físico por curva (a pista já traz isso).
 * Passo 2 — marcha à frente: a velocidade sobe limitada pela tração.
 * Passo 3 — marcha atrás: a velocidade nunca pode exceder o que a frenagem
 *           permite para a curva SEGUINTE.
 * Passo 4 — escala global para fechar no tempo homologado (sem estragar a
 *           forma do perfil, que é o que dá a sensação de física).
 *
 * O resultado é cacheado por carro+volta: a conta é feita uma vez.
 */
export function calcularPerfilDaVolta(track: Track, tempoDaVoltaS: number): PerfilDaVolta {
  const n = track.samples.length
  const espacamento = track.spacing
  const tempoAlvo = tempoDaVoltaS > 5 ? tempoDaVoltaS : 80

  // Passo 1 — limite da pista (curvatura real do desenho).
  const limite = new Array<number>(n)
  for (let i = 0; i < n; i += 1) {
    limite[i] = track.samples[i].maxSpeed
  }

  // Passo 2 — marcha à frente (tração).
  const frente = new Array<number>(n)
  let v = limite[0]
  for (let i = 0; i < n; i += 1) {
    // a aceleração possível cai com a velocidade (potência limitada)
    const a = ACCEL_MAX * Math.max(0.12, 1 - v / 100)
    v = Math.min(limite[i], Math.sqrt(v * v + 2 * a * espacamento))
    frente[i] = v
  }

  // Passo 3 — marcha atrás (frenagem para a curva seguinte).
  const efetiva = new Array<number>(n)
  v = frente[n - 1]
  for (let i = n - 1; i >= 0; i -= 1) {
    const vFreada = Math.sqrt(v * v + 2 * BRAKE_DECEL * espacamento)
    v = Math.min(frente[i], vFreada)
    efetiva[i] = v
  }
  // Fecha o anel: o último ponto alimenta o primeiro.
  const vInicio = Math.min(
    efetiva[0],
    Math.sqrt(efetiva[n - 1] ** 2 + 2 * BRAKE_DECEL * espacamento),
  )
  efetiva[0] = Math.min(efetiva[0], vInicio)

  // Passo 4 — tempo do perfil e escala para o tempo homologado.
  let somaT = 0
  for (let i = 0; i < n; i += 1) {
    const vv = Math.max(1, efetiva[i])
    somaT += espacamento / vv
  }
  const fator = somaT > 0 ? somaT / tempoAlvo : 1
  if (Number.isFinite(fator) && fator > 0.05) {
    for (let i = 0; i < n; i += 1) efetiva[i] = Math.max(1, efetiva[i] * fator)
    somaT = tempoAlvo
  }

  return { comprimento: track.length, limite, efetiva, tempoS: somaT }
}

/** Cache por circuito + tempo de volta (o mesmo perfil serve para todos os carros). */
const cachePerfis = new Map<string, PerfilDaVolta>()

export function perfilEmCache(
  track: Track,
  tempoDaVoltaS: number,
  chaveCircuito: string,
): PerfilDaVolta {
  // arredonda o tempo para 0,1 s: evita um perfil por centésimo
  const chave = `${chaveCircuito}|${Math.round(tempoDaVoltaS * 10) / 10}`
  const emCache = cachePerfis.get(chave)
  if (emCache) return emCache
  const perfil = calcularPerfilDaVolta(track, tempoDaVoltaS)
  // cache limitado: não cresce sem fim numa sessão longa
  if (cachePerfis.size > 400) cachePerfis.clear()
  cachePerfis.set(chave, perfil)
  return perfil
}

/** Velocidade (m/s) do perfil numa distância qualquer, por interpolação. */
export function velocidadeEm(perfil: PerfilDaVolta, track: Track, distancia: number): number {
  const n = perfil.efetiva.length
  const volta = ((distancia % track.length) + track.length) % track.length
  const pos = (volta / track.length) * n
  const i = Math.floor(pos) % n
  const j = (i + 1) % n
  const f = pos - Math.floor(pos)
  return perfil.efetiva[i] * (1 - f) + perfil.efetiva[j] * f
}

/**
 * ATITUDE da carroceria — o que o dono chamou de "rotação".
 *
 * `roll`  : o carro inclina para fora da curva (curvatura × velocidade²).
 * `pitch` : levanta o nariz na freada, abaixa na aceleração.
 *
 * Devolve valores em RADIANOS, já limitados para não ficar caricato.
 */
export interface AtitudeDoCarro {
  roll: number
  pitch: number
  /** Quanto a suspensão "afunda" (0..1), para a câmera e a sombra. */
  compressao: number
}

export function atitudeDoCarro(
  track: Track,
  distancia: number,
  velocidadeAtual: number,
  aceleracao: number,
): AtitudeDoCarro {
  const n = track.samples.length
  const volta = ((distancia % track.length) + track.length) % track.length
  const i = Math.min(n - 1, Math.max(0, Math.round((volta / track.length) * n) % n))
  const curvatura = track.samples[i].curvature

  // Força lateral = v² / r = v² × curvatura. Normalizada por 1 g.
  const lateral = (velocidadeAtual * velocidadeAtual * curvatura) / 9.81
  // Inclinação para FORA da curva (roll), saturando em ~4,5°.
  const roll = Math.max(-0.078, Math.min(0.078, lateral * 0.012))

  // Pitch: freada (aceleração negativa) levanta o nariz; tração abaixa.
  const pitch = Math.max(-0.05, Math.min(0.05, -aceleracao * 0.0032))

  const compressao = Math.min(1, Math.abs(aceleracao) / BRAKE_DECEL)

  return { roll, pitch, compressao }
}

export const FISICA = { LATERAL_ACCEL, BRAKE_DECEL, ACCEL_MAX, EPS }
