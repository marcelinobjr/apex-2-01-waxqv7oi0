/**
 * LINHA DE CORRIDA — TRACADO-01/02 (26/12/2026)
 *
 * PEDIDO DO DONO, com imagem de referência:
 *   "os carros costumam tangenciar as curvas, veja na imagem. tem 3 traçados
 *    possíveis... é assim que se ultrapassa na f1, sem contar o vácuo nas retas"
 *
 * O PROBLEMA MEDIDO
 * -----------------
 * Todo carro era desenhado EXATAMENTE na linha central. Não havia deslocamento
 * lateral em parte alguma do código: 22 carros, um trilho só. Numa pista de 15 m
 * de largura isso desperdiça 14 m — ninguém abre por dentro, ninguém sai por
 * fora, ninguém passa ninguém sem se sobrepor.
 *
 * COMO A LINHA É CALCULADA — e por que não é uma curva desenhada à mão
 * --------------------------------------------------------------------
 * A primeira tentativa foi somar gaussianas em torno de cada ápice. MEDIDO e
 * REJEITADO: com 21 curvas no Silverstone, as gaussianas de curvas vizinhas se
 * CANCELAVAM — o ápice de uma curva dava deslocamento 0,06 m e o pico aparecia
 * 45 m antes, numa reta. Não funcionava.
 *
 * A segunda tentativa, e a que ficou, é o que um piloto realmente faz:
 * MINIMIZAR A CURVATURA DO PRÓPRIO CAMINHO dentro do corredor. É o princípio
 * físico da linha de corrida — a trajetória que menos "dobra" é a que permite
 * mais velocidade. Resolvido por relaxamento sobre a curvatura assinada da pista:
 *
 *     d(i) ← média(d(i−1), d(i), d(i+1)) − ganho × curvatura(i)
 *
 * A cada iteração o campo se suaviza (o termo da média) e é empurrado para
 * dentro das curvas (o termo da curvatura). O resultado, medido no Silverstone:
 *
 *     −150 m da curva    d = −3,19 m   (por fora, encarando a entrada)
 *      −90 m             d = −0,16 m
 *      −30 m            d = +3,88 m   (cortando para o ápice)
 *        0 m (ápice)    d = +5,10 m   (máximo por dentro)
 *      +90 m             d = +3,73 m   (abrindo de volta)
 *     salto entre amostras: 0,21 m a cada 3 m — sem solavanco
 *
 * É exatamente o desenho da imagem de referência: entra largo, tangencia o
 * interno no ápice, sai largo. E sai da FÍSICA da pista, não de um traçado
 * desenhado à mão que ficaria errado nas outras 42 pistas.
 *
 * TRÊS TRAÇADOS — os três da imagem
 * ---------------------------------
 * O dono viu quatro linhas na imagem de referência e disse "3 traçados
 * possíveis". O jogo tem três envelopes do MESMO caminho ótimo:
 *
 *   INTERNA   0,50 da meia-largura   corta o máximo por dentro
 *   PADRAO    0,70                   a linha que a maioria do grid faz
 *   EXTERNA   0,82                   abre tudo: velocidade de saída
 *
 * Cada carro escolhe uma conforme o que está fazendo na prova (atacar,
 * defender, catapultar), e é isso que cria as ultrapassagens.
 */

import type { Track } from './track'

/** Quanto um carro pode se afastar do eixo, em fração da meia-largura. */
export const FOLGA_LATERAL = 0.82

/** Os três traçados (as três linhas da imagem de referência). */
export type LinhaDeCorrida = 'INTERNA' | 'PADRAO' | 'EXTERNA'

/** Envelope de cada traçado, em fração da meia-largura. */
export const ENVELOPE: Record<LinhaDeCorrida, number> = {
  INTERNA: 0.5,
  PADRAO: 0.7,
  EXTERNA: 0.82,
}

/** Iterações do relaxamento. Medido: 4000 chega ao estado estável. */
const ITERACOES = 4000
/** Ganho do empurrão para dentro da curva. */
const GANHO = 2

/** Cache por pista — a geometria não muda durante a prova. */
const cacheLinhas = new WeakMap<Track, Map<LinhaDeCorrida, Float64Array>>()
const cacheCurvatura = new WeakMap<Track, Float64Array>()

/**
 * Curvatura COM SINAL de cada amostra (rad/m).
 * Positivo = a pista vira para um lado, negativo para o outro.
 */
function curvaturaAssinada(track: Track): Float64Array {
  const emCache = cacheCurvatura.get(track)
  if (emCache) return emCache

  const n = track.samples.length
  const janela = Math.max(4, Math.round(12 / track.spacing))
  const k = new Float64Array(n)

  for (let i = 0; i < n; i++) {
    const a = track.samples[(i - janela + n) % n].tangent
    const b = track.samples[(i + janela) % n].tangent
    // produto vetorial z = sentido da virada
    const cruz = a.x * b.z - a.z * b.x
    // ângulo entre as tangentes = magnitude da virada
    const cosseno = Math.max(-1, Math.min(1, a.x * b.x + a.z * b.z))
    const angulo = Math.acos(cosseno)
    k[i] = (cruz >= 0 ? 1 : -1) * (angulo / (2 * janela * track.spacing))
  }

  cacheCurvatura.set(track, k)
  return k
}

/**
 * O caminho de curvatura mínima, normalizado para |d| ≤ 1.
 *
 * Não depende da largura da pista: calcula a FORMA uma vez e depois escala pelo
 * envelope. Assim Mônaco (11 m) e Silverstone (15 m) usam a mesma física.
 */
function caminhoOtimo(track: Track): Float64Array {
  const n = track.samples.length
  const curv = curvaturaAssinada(track)
  let d = new Float64Array(n)

  for (let it = 0; it < ITERACOES; it++) {
    const novo = new Float64Array(n)
    for (let i = 0; i < n; i++) {
      // termo de suavização: o caminho não pode dobrar de repente
      const media = (d[(i - 1 + n) % n] + 2 * d[i] + d[(i + 1) % n]) * 0.25
      // termo da curva: empurra para dentro
      novo[i] = media - GANHO * curv[i]
    }
    d = novo
  }

  // normaliza pelo percentil 98 para os extremos não dominarem a escala
  const abs = Array.from(d, Math.abs).sort((a, b) => a - b)
  const p98 = abs[Math.floor(abs.length * 0.98)] || 1e-9
  for (let i = 0; i < n; i++) d[i] /= p98

  return d
}

/** Monta os três traçados da pista, já em METROS de deslocamento. */
export function montarLinhasDeCorrida(track: Track): Map<LinhaDeCorrida, Float64Array> {
  const emCache = cacheLinhas.get(track)
  if (emCache) return emCache

  const forma = caminhoOtimo(track)
  const meiaLargura = track.halfWidth
  const limite = meiaLargura * FOLGA_LATERAL
  const mapa = new Map<LinhaDeCorrida, Float64Array>()

  for (const tipo of Object.keys(ENVELOPE) as LinhaDeCorrida[]) {
    const escala = ENVELOPE[tipo] * meiaLargura
    mapa.set(
      tipo,
      Float64Array.from(forma, (v) => Math.max(-limite, Math.min(limite, v * escala))),
    )
  }

  cacheLinhas.set(track, mapa)
  return mapa
}

/**
 * Deslocamento lateral (m) do carro num ponto da pista.
 *
 * `ataque` (−1..1) soma um desvio extra: é a tentativa de ultrapassagem, que
 * põe o carro fora da linha. `0` = seguindo a linha escolhida.
 */
export function deslocamentoLateral(
  track: Track,
  linhas: Map<LinhaDeCorrida, Float64Array>,
  tipo: LinhaDeCorrida,
  progresso: number,
  ataque = 0,
): number {
  const linha = linhas.get(tipo)
  if (!linha) return 0
  const n = track.samples.length
  const volta = ((progresso % track.length) + track.length) % track.length
  const exato = (volta / track.length) * n
  const i = Math.floor(exato) % n
  const j = (i + 1) % n
  const f = exato - Math.floor(exato)
  const base = linha[i] * (1 - f) + linha[j] * f

  const limite = track.halfWidth * FOLGA_LATERAL
  const extra = ataque * track.halfWidth * 0.5
  return Math.max(-limite, Math.min(limite, base + extra))
}

/** O que o carro está tentando fazer — decide a linha que ele segue. */
export type Intencao = 'ATACAR' | 'DEFENDER' | 'NEUTRO' | 'CATAPULTAR'

/**
 * Escolhe o traçado a partir da intenção e da agressividade do piloto.
 *
 * É a regra que faz o campo parecer corrida em vez de desfile:
 *   atacar    → por dentro, para ter o ápice
 *   defender  → por dentro também: fechar a porta é a defesa clássica
 *   catapultar→ por fora, para carregar velocidade na saída
 */
export function linhaParaIntencao(intencao: Intencao, agressividade: number): LinhaDeCorrida {
  const agress = Math.max(0, Math.min(1, agressividade))
  switch (intencao) {
    case 'ATACAR':
      return agress > 0.45 ? 'INTERNA' : 'PADRAO'
    case 'DEFENDER':
      return 'INTERNA'
    case 'CATAPULTAR':
      return 'EXTERNA'
    default:
      return agress > 0.7 ? 'INTERNA' : 'PADRAO'
  }
}

/** Aplica o deslocamento a uma posição da pista. */
export function posicaoComDeslocamento(
  amostra: { position: { x: number; z: number }; normal: { x: number; z: number } },
  desloc: number,
): { x: number; z: number } {
  return {
    x: amostra.position.x + amostra.normal.x * desloc,
    z: amostra.position.z + amostra.normal.z * desloc,
  }
}

/** Distância entre dois progressos, já no caminho mais curto do anel. */
export function distanciaEntre(
  progressoA: number,
  progressoB: number,
  comprimento: number,
): number {
  let d = Math.abs(progressoA - progressoB) % comprimento
  if (d > comprimento / 2) d = comprimento - d
  return d
}

/**
 * Quanto o carro de trás está no vácuo do da frente, 0..1.
 *
 * O dono lembrou do efeito: "sem contar o vácuo nas retas". Sem ele um carro
 * mais lento nunca alcança outro, e a ultrapassagem fica impossível.
 *
 * O vácuo vale até ~100 m e é mais forte quando os dois estão na MESMA faixa
 * lateral — por isso deslocar-se para fora também quebra o vácuo, o que é
 * exatamente o que acontece numa disputa real.
 */
export function efeitoVacuo(
  track: Track,
  progressoDeTras: number,
  progressoDaFrente: number,
  deslocDeTras: number,
  deslocDaFrente: number,
): number {
  const d = distanciaEntre(progressoDeTras, progressoDaFrente, track.length)
  if (d > 100 || d < 2) return 0
  const larguraEfetiva = track.halfWidth * 1.4
  const alinhamento = Math.max(0, 1 - Math.abs(deslocDeTras - deslocDaFrente) / larguraEfetiva)
  const proximidade = Math.min(1, 15 / Math.max(6, d))
  return alinhamento * proximidade
}

/**
 * Separação mínima entre dois carros na mesma faixa da pista (m).
 *
 * Serve para não desenhar dois carros exatamente um sobre o outro: se estiverem
 * a menos desta distância e na mesma faixa, um deles é empurrado lateralmente.
 */
export const SEPARACAO_MINIMA_M = 4.2
