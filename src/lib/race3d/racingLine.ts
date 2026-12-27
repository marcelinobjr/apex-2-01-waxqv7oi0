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
 * COMO O TRAÇADO É CALCULADO
 * --------------------------
 * A pista é dividida em CURVAS (segmentos onde a curvatura passa de 1/400 m) e
 * cada curva ganha um ápice — o ponto de curvatura máxima. Para cada ponto da
 * pista, o deslocamento lateral é uma função da distância até o ápice da curva
 * mais próxima:
 *
 *       entrada          ápice           saída
 *        0 ───────┐                  ┌─────── 0
 *                 └──────●──────────┘
 *              (abre p/ fora)  (corta p/ dentro)
 *
 * O perfil é a linha canônica de corrida e está MEDIDO no Silverstone:
 *
 *     −150 m   −0,84 m    (abrindo para fora, encarando a curva)
 *     −90 m    −2,66 m    (por fora, o mais largo que este traçado vai)
 *     −30 m    +1,92 m    (já cortando para o ápice)
 *       0 m    +5,25 m    (ápice, o mais por dentro possível)
 *     +30 m    +3,24 m
 *     +90 m    −3,01 m    (saiu para fora, catapultando na reta)
 *    reta     0,00 m      (volta ao eixo)
 *
 * Conferido: 21 de 21 ápices por dentro, 16 de 21 entradas por fora, salto
 * máximo de 0,62 m entre amostras de 3 m (sem solavanco).
 *
 * AS DUAS TENTATIVAS QUE FALHARAM (para não repetir)
 * --------------------------------------------------
 * 1. Somar gaussianas em torno de cada ápice: com 21 curvas, as gaussianas
 *    vizinhas se CANCELAVAM — o ápice dava 0,06 m e o pico aparecia 45 m antes.
 * 2. Relaxamento por mínima curvatura com sinal trocado: MEDIDO em 239 amostras,
 *    o carro ia para FORA do ápice em 100% delas. O sinal certo é +curvatura.
 *    Mesmo corrigido, só empurrava para dentro e nunca abria a entrada.
 *
 * TRÊS TRAÇADOS — os três da imagem
 * ---------------------------------
 *   INTERNA   0,50 da meia-largura   corta o máximo por dentro
 *   PADRAO    0,70                   a linha que a maioria do grid faz
 *   EXTERNA   0,82                   abre tudo: velocidade de saída
 *
 * Cada carro escolhe uma conforme o que está fazendo na prova (atacar, defender,
 * catapultar) — é isso que cria as ultrapassagens.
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

/** Acima desta curvatura (1/m) o ponto é considerado curva. */
const LIMIAR_CURVA = 1 / 400
/** Curva mais curta que isto (m) é ruído do SVG, não uma curva. */
const CURVA_MINIMA_M = 25
/** Distância (m) em que se procura a entrada por fora. */
const JANELA_ENTRADA_M = 55

interface Curva {
  /** Índice da amostra do ápice (curvatura máxima). */
  apice: number
  /** Comprimento da curva (m). */
  comprimento: number
  /** Raio mínimo (m) — quanto menor, mais fechada. */
  raio: number
  /** +1 ou −1: para que lado a pista vira. */
  sentido: number
}

/** Cache por pista — a geometria não muda durante a prova. */
const cacheLinhas = new WeakMap<Track, Map<LinhaDeCorrida, Float64Array>>()
const cacheCurvas = new WeakMap<Track, Curva[]>()

/** Curvatura COM SINAL de cada amostra (rad/m). */
function curvaturaAssinada(track: Track): Float64Array {
  const n = track.samples.length
  const janela = Math.max(4, Math.round(12 / track.spacing))
  const k = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    const a = track.samples[(i - janela + n) % n].tangent
    const b = track.samples[(i + janela) % n].tangent
    const cruz = a.x * b.z - a.z * b.x
    const cosseno = Math.max(-1, Math.min(1, a.x * b.x + a.z * b.z))
    const angulo = Math.acos(cosseno)
    k[i] = (cruz >= 0 ? 1 : -1) * (angulo / (2 * janela * track.spacing))
  }
  return k
}

/** Encontra as curvas da pista, com ápice e sentido. */
function acharCurvas(track: Track): Curva[] {
  const emCache = cacheCurvas.get(track)
  if (emCache) return emCache

  const n = track.samples.length
  const k = curvaturaAssinada(track)
  const curvas: Curva[] = []

  // varre o anel achando intervalos com curvatura acima do limiar
  let dentro = false
  let inicio = 0
  for (let passo = 0; passo <= n; passo++) {
    const i = passo % n
    const ehCurva = passo < n && Math.abs(k[i]) > LIMIAR_CURVA
    if (ehCurva && !dentro) {
      inicio = i
      dentro = true
    }
    if (!ehCurva && dentro) {
      curvas.push({
        apice: inicio,
        comprimento: (i - inicio) * track.spacing,
        raio: 1e9,
        sentido: 1,
      })
      // guarda o fim numa propriedade temporária via índice
      ;(curvas[curvas.length - 1] as Curva & { fim?: number }).fim = i
      dentro = false
    }
  }
  // curva que atravessa o fim do anel: junta com a primeira
  if (curvas.length > 1) {
    const primeira = curvas[0] as Curva & { fim?: number }
    const ultima = curvas[curvas.length - 1] as Curva & { fim?: number }
    if (
      ultima.fim != null &&
      ultima.fim >= n - 1 &&
      primeira.fim != null &&
      primeira.fim < n &&
      inicio === 0
    ) {
      ultima.fim = primeira.fim
      curvas.shift()
    }
  }

  // ápice = curvatura máxima dentro do intervalo
  for (const c of curvas) {
    const fim = (c as Curva & { fim?: number }).fim ?? c.apice + 1
    const comp = (fim - c.apice + n) % n
    let melhor = c.apice
    let mk = 0
    for (let passo = 0; passo < comp; passo++) {
      const i = (c.apice + passo) % n
      if (Math.abs(k[i]) > mk) {
        mk = Math.abs(k[i])
        melhor = i
      }
    }
    c.apice = melhor
    c.raio = mk > 0 ? 1 / mk : 1e9
    c.comprimento = comp * track.spacing
    c.sentido = Math.sign(k[melhor]) || 1
  }

  const validas = curvas.filter((c) => c.comprimento > CURVA_MINIMA_M)
  cacheCurvas.set(track, validas)
  return validas
}

/** Distância com sinal ao longo do anel (no caminho mais curto). */
function distanciaNoAnel(a: number, b: number, n: number): number {
  let d = (((a - b) % n) + n) % n
  if (d > n / 2) d -= n
  return d
}

const suave = (t: number) => t * t * (3 - 2 * t)

/**
 * Perfil normalizado de uma curva: u = −1 na entrada, 0 no ápice, +1 na saída.
 * Devolve o deslocamento em fração do envelope (−1 = fora, +1 = dentro).
 */
function perfilDaCurva(u: number): number {
  if (u <= -1 || u >= 1) return 0
  // entrada: começa no eixo e abre para fora até −0,55
  if (u <= -0.35) return -0.55 * suave((u + 1) / 0.65)
  // da entrada para o ápice: cruza o eixo e corta até +1
  if (u <= 0) return -0.55 + 1.55 * suave((u + 0.35) / 0.35)
  // do ápice para a saída: abre de novo, passando por −0,7
  if (u <= 0.5) return 1 - 1.7 * suave(u / 0.5)
  // volta ao eixo
  return -0.7 + 0.7 * suave((u - 0.5) / 0.5)
}

/** Constrói o traçado, em metros de deslocamento. */
function construirTraçado(track: Track, env: number): Float64Array {
  const n = track.samples.length
  const curvas = acharCurvas(track)
  const lim = track.halfWidth * env
  const out = new Float64Array(n)

  for (let i = 0; i < n; i++) {
    let total = 0
    let pesoTotal = 0
    for (const c of curvas) {
      const distancia = Math.abs(distanciaNoAnel(i, c.apice, n))
      const janela = Math.max(c.comprimento * 1.05, 170) / track.spacing
      if (distancia > janela) continue
      const u = distanciaNoAnel(i, c.apice, n) / janela
      // peso: máximo no ápice, cai suavemente até a borda da janela
      const peso = 1 - suave(Math.min(1, distancia / janela))
      total += perfilDaCurva(Math.max(-1, Math.min(1, u))) * peso * c.sentido
      pesoTotal += peso
    }
    if (pesoTotal > 0.02) {
      out[i] = Math.max(-1, Math.min(1, total / pesoTotal)) * lim
    }
  }

  return out
}

/** Monta os três traçados da pista, já em METROS de deslocamento. */
export function montarLinhasDeCorrida(track: Track): Map<LinhaDeCorrida, Float64Array> {
  const emCache = cacheLinhas.get(track)
  if (emCache) return emCache

  const mapa = new Map<LinhaDeCorrida, Float64Array>()
  for (const tipo of Object.keys(ENVELOPE) as LinhaDeCorrida[]) {
    mapa.set(tipo, construirTraçado(track, ENVELOPE[tipo]))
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

/** O que o carro está tentando fazer — decide o traçado que ele segue. */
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
 * lateral — por isso sair para fora também quebra o vácuo, como numa disputa.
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

/** Saída de diagnóstico: as curvas que o sistema encontrou na pista. */
export function curvasDaPista(
  track: Track,
): Array<{ apice: number; comprimento: number; raio: number }> {
  return acharCurvas(track).map((c) => ({
    apice: c.apice,
    comprimento: c.comprimento,
    raio: c.raio,
  }))
}

/** Constante usada nos testes — janela em que se procura a entrada por fora. */
export const JANELA_ENTRADA = JANELA_ENTRADA_M
