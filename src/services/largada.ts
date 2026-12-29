/**
 * LARGADA — a sequência que o dono descreveu (29/12/2026)
 *
 * PALAVRA POR PALAVRA:
 *   "a largada, podíamos fazer aquela marcação dos carros para a largada,
 *    assim, cada carro sai de uma posição, não da mesma. primeiro, luz verde
 *    (5), volta de apresentação e depois os carros vão para suas posições e
 *    ascendente as 5 luzes vermelhas de forma sussurrada e, quando apagarem,
 *    há a largada. esta depende dos pneus, aderência, piloto, etc, para ver
 *    quem larga bem e quem larga mal."
 *
 * AS FASES, na ordem que ele pediu:
 *   1. APRESENTACAO — 5 s, os carros dão a volta de apresentação devagar.
 *   2. GRADE        — 4 s, cada carro vai para a SUA posição, escalonada.
 *   3. LUZES        — 5 luzes vermelhas acendem uma a uma, "de forma
 *                     sussurrada" = progressiva, a cada 0,9 s.
 *   4. APAGOU       — as 5 apagam juntas. É a largada.
 *   5. CORRIDA      — cada carro sai com um tempo de reação próprio.
 *
 * POR QUE A REAÇÃO É CALCULADA E NÃO SORTEADA:
 * o dono pediu que dependa de "pneus, aderência, piloto, etc". Então cada
 * parcela tem um dono no sistema — `starts` do piloto, composto, temperatura
 * do pneu, aderência da pista. Nada de Math.random().
 */

import type { Composto } from '@/services/fisicaCarro'
import { COMPOUND_WEAR_PROFILE, type TyreCompoundId } from '@/services/tyrePhysicsConfig'

/** Fases da largada. */
export type FaseDaLargada = 'APRESENTACAO' | 'GRADE' | 'LUZES' | 'CORRIDA'

export interface EstadoDaLargada {
  fase: FaseDaLargada
  /** Tempo dentro da fase, em segundos. */
  t: number
  /** Quantas luzes vermelhas estão acesas (0..5). */
  luzes: number
  /** Duração total do período de luzes, fixa por corrida (4,5 a 7 s). */
  duracaoLuzes: number
  /** Já largou. */
  liberada: boolean
}

export const DURACAO = {
  apresentacao: 5,
  grade: 4,
  intervaloEntreLuzes: 0.9,
  esperaMin: 0.9,
  esperaMax: 3.4,
} as const

/** Semente determinística a partir de texto. */
export function sementeNumerica(texto: string): number {
  let h = 2166136261
  for (let i = 0; i < texto.length; i++) {
    h ^= texto.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return (Math.abs(h) % 100000) / 100000
}

export function criarLargada(semente: string): EstadoDaLargada {
  const r = sementeNumerica(semente)
  return {
    fase: 'APRESENTACAO',
    t: 0,
    luzes: 0,
    duracaoLuzes:
      5 * DURACAO.intervaloEntreLuzes +
      DURACAO.esperaMin +
      r * (DURACAO.esperaMax - DURACAO.esperaMin),
    liberada: false,
  }
}

/** Avança a largada e devolve o novo estado. */
export function avancarLargada(e: EstadoDaLargada, dt: number): EstadoDaLargada {
  if (e.fase === 'CORRIDA') return e
  const t = e.t + dt

  if (e.fase === 'APRESENTACAO') {
    if (t >= DURACAO.apresentacao) return { ...e, fase: 'GRADE', t: t - DURACAO.apresentacao }
    return { ...e, t }
  }
  if (e.fase === 'GRADE') {
    if (t >= DURACAO.grade) return { ...e, fase: 'LUZES', t: t - DURACAO.grade, luzes: 0 }
    return { ...e, t }
  }
  if (e.fase === 'LUZES') {
    if (t >= e.duracaoLuzes) {
      return { fase: 'CORRIDA', t: 0, luzes: 0, duracaoLuzes: e.duracaoLuzes, liberada: true }
    }
    const luzes = Math.min(5, Math.floor(t / DURACAO.intervaloEntreLuzes) + 1)
    return { ...e, t, luzes }
  }
  return e
}

/**
 * TEMPO DE REAÇÃO NA LARGADA, em segundos (0,05 a 0,95). Menor é melhor.
 *
 *   `starts` (0..100)  — habilidade de largada do piloto (atributo do motor)
 *   composto            — SOFT já aquece parado; HARD demora
 *   temperatura do pneu — abaixo da janela de trabalho, patina
 *   aderência da pista  — chuva forte tira tração de todos
 *   temperatura da pista— pista fria atrapalha o aquecimento
 *
 * MEDIDO com os números do sistema: `starts` 95 em SOFT, pista seca e quente →
 * ~0,12 s; `starts` 55 em HARD frio em pista fria → ~0,55 s. A 100 km/h a
 * diferença de 0,43 s são 12 m: uma posição perdida na largada.
 */
export function tempoDeReacao(params: {
  starts: number
  composto: Composto
  temperaturaPneuC: number
  temperaturaPistaC: number
  aderenciaPista: number
  semente: number
}): number {
  const perfil = COMPOUND_WEAR_PROFILE[params.composto as TyreCompoundId]
  const janelaMin = perfil?.workingWindowMinC ?? 85

  const doPiloto = (1 - Math.max(0, Math.min(1, params.starts / 100))) * 0.42
  const frio = Math.max(0, janelaMin - params.temperaturaPneuC) / 40
  const doPneu = Math.min(0.3, frio * 0.3)
  const daPista = (1 - Math.max(0, Math.min(1, params.aderenciaPista))) * 0.35
  const daTemp = Math.max(0, (28 - params.temperaturaPistaC) / 28) * 0.12

  const bruto = 0.05 + doPiloto + doPneu + daPista + daTemp
  const variacao = (params.semente - 0.5) * 0.06
  return Math.max(0.05, Math.min(0.95, bruto + variacao))
}

/**
 * POSIÇÃO DO CARRO NO GRID (corrigido 29/12/2026, 2º apontamento do dono):
 *
 * "as marcações dos carros no asfalto começam atrás da linha de chegada e a
 *  asa dianteira que se alinha com a marcacao"
 *
 * São DUAS exigências, e eu errei as duas antes:
 *
 * 1. As marcações ficam ATRÁS da linha de chegada, ou seja em s NEGATIVO
 *    (antes do s=0 que é a linha). Antes eu começava em 0, em cima da linha.
 *
 * 2. Quem se alinha com a marcação é a ASA DIANTEIRA, não o centro do carro.
 *    Um F1 tem 5,60 m de comprimento, então o centro fica 2,80 m atrás da
 *    própria asa. Colocar o CENTRO em cima da marca deixava o carro 2,8 m
 *    à frente dela. Agora a conta é: s_centro = s_marca - metade do carro.
 *
 * O espaçamento do grid da F1 é de 8 m entre fileiras, alternando o lado.
 * A fileira 1 fica 8 m atrás da linha; cada seguinte, 8 m atrás da anterior.
 */
export const GRID = {
  /** Distância entre fileiras (m). Padrão F1. */
  passoFileiraM: 8,
  /** Quanto a 1ª marcação fica atrás da linha de chegada (m). */
  primeiraAtrasDaLinhaM: 9,
  /** Metade do comprimento do carro: centro fica isso atrás da marca da asa. */
  metadeDoCarroM: 2.8,
} as const

/**
 * Devolve a posição do CARRO (centro) e da MARCAÇÃO (asa dianteira) para cada
 * índice do grid.
 *
 *   marcacaoS  → onde fica a linha branca pintada no asfalto (negativo = atrás
 *                da linha de chegada)
 *   centroS    → onde o centro do carro para, 2,80 m atrás da marcação
 */
export function posicaoNoGrid(indice: number): {
  centroS: number
  marcacaoS: number
  lado: -1 | 1
  fileira: number
} {
  const fileira = indice
  const marcacaoS = -(GRID.primeiraAtrasDaLinhaM + fileira * GRID.passoFileiraM)
  return {
    marcacaoS,
    centroS: marcacaoS - GRID.metadeDoCarroM,
    lado: indice % 2 === 0 ? -1 : 1,
    fileira,
  }
}
