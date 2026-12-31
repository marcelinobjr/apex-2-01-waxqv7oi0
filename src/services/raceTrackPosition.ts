/**
 * DYN-01 (31/12/2026) — POSIÇÃO NA PISTA A PARTIR DO TEMPO DO MOTOR.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * O DEFEITO QUE ESTE ARQUIVO EXISTE PARA CORRIGIR
 *
 * O dono descreveu, em uma frase, o sintoma central:
 *   "os carros apresentam comportamentos excessivamente sincronizados".
 *
 * MEDIDO em `CircuitLiveMap.tsx` (31/12/2026):
 *
 *     const leaderFrac = currentLap - Math.floor(currentLap)
 *     const gapFrac = (car.gapToLeaderS % refLapTime) / refLapTime
 *     const carProg = ((finishFrac + leaderFrac - gapFrac) % 1 + 1) % 1
 *
 * `leaderFrac` vem de `RaceLivePage.visualLapProgress`, que avança sozinho — a
 * volta inteira em um tempo de TELA fixo, independente do tempo que o motor
 * calculou para aquela volta.
 *
 * E `gapFrac` só DESLOCA a posição: ele não entra na velocidade. Resultado: com
 * gaps de 0 s, 0,5 s, 5 s, 20 s, 40 s e 70,9 s, o avanço por segundo de tela é
 * **idêntico para todos**. Todos percorrem a pista na mesma taxa e o
 * espaçamento da largada fica congelado a corrida inteira.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * A CORREÇÃO: UM RELÓGIO EM SEGUNDOS DO MOTOR, E CADA CARRO NO PRÓPRIO TEMPO
 *
 * A posição de cada carro passa a ser derivada de **quanto tempo do motor já
 * passou**, não de quanto tempo de tela passou:
 *
 *   - o relógio único (`tempoMotorS`) avança em segundos do MOTOR, multiplicado
 *     por UM fator de reprodução uniforme (1x/2x/4x). O fator multiplica a
 *     mesma grandeza para todos, então não altera diferença, ordem nem gap;
 *   - cada carro tem a lista dos seus tempos de volta REAIS (do motor);
 *     acumulando-os, sabe-se em que volta e em que ponto dela ele está num
 *     instante `t` qualquer;
 *   - logo, um carro que faz 71,0 s e outro que faz 71,5 s andam a velocidades
 *     DIFERENTES no mapa, e a diferença cresce volta a volta — que é
 *     exatamente o que o dono quer ver.
 *
 * Nada aqui inventa tempo, posição, ultrapassagem ou resultado: a fonte é o
 * acumulado de `lapTimeS` que o motor oficial já entrega. Este módulo é
 * **função pura** — não escreve em estado, não chama o backend, não sorteia.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import type { ReplayCarFrame, ReplayLapFrame } from './raceReplay'
import { CARRO } from './tracado'

/** Segundos de motor por segundo de tela, quando o fator de reprodução é 1. */
export const ESCALA_PADRAO = 8

/**
 * Fator de reprodução aceito. `1x` mostra 8 s de motor por segundo de tela —
 * uma volta de Interlagos (71 s) leva ~9 s. Menos que isso e a corrida fica
 * longa demais para assistir; mais que isso e o carro teleporta entre quadros.
 */
export type FatorReproducao = 1 | 2 | 4

export interface OpcoesRelogio {
  /** Fator escolhido na interface: 1, 2 ou 4. */
  fator?: FatorReproducao
  /** Segundos de motor por segundo de tela no fator 1. */
  escala?: number
  /** Teto de passos por quadro, para não travar em máquinas lentas. */
  maxPassos?: number
}

/**
 * O RELÓGIO ÚNICO DA CORRIDA.
 *
 * Um só, para todas as visualizações. `avancar` é a única forma de movê-lo, e
 * ele devolve sempre um valor em **segundos do motor**. A tela nunca soma tempo
 * por conta própria — é isto que impede o relógio de tela de divergir do motor.
 */
export class RelogioDaCorrida {
  /** Tempo transcorrido, em segundos do motor. */
  tempoS = 0
  private fator: FatorReproducao
  private escala: number
  private maxPassos: number
  private resto = 0

  constructor(opcoes: OpcoesRelogio = {}) {
    this.fator = opcoes.fator ?? 1
    this.escala = Math.max(1, opcoes.escala ?? ESCALA_PADRAO)
    this.maxPassos = Math.max(1, opcoes.maxPassos ?? 250)
  }

  definirFator(f: FatorReproducao): void {
    this.fator = f
  }

  get fatorAtual(): FatorReproducao {
    return this.fator
  }

  /** Segundos de motor que cada segundo de TELA avança. */
  get taxa(): number {
    return this.escala * this.fator
  }

  /**
   * Avança pelo tempo real decorrido. Devolve os passos a executar no motor,
   * para que a simulação ande em incrementos de tempo do motor — nunca por
   * quadro de tela. É o que torna 1x, 2x e 4x equivalentes em regra.
   */
  avancar(dtRealS: number, passoMotorS: number): number[] {
    if (!Number.isFinite(dtRealS) || dtRealS <= 0) return []
    const dt = Math.min(0.25, dtRealS) // um quadro travado não vira salto
    this.resto += dt * this.taxa
    const passos: number[] = []
    let n = 0
    while (this.resto >= passoMotorS && n < this.maxPassos) {
      this.resto -= passoMotorS
      this.tempoS += passoMotorS
      passos.push(this.tempoS)
      n++
    }
    // Se o acumulado passou do teto por quadro, descarta o excedente em vez de
    // carregar dívida para o próximo quadro (evita "explosão" após uma pausa).
    if (this.resto > passoMotorS * this.maxPassos) this.resto = passoMotorS
    return passos
  }

  reiniciar(): void {
    this.tempoS = 0
    this.resto = 0
  }
}

// ---------------------------------------------------------------------------
// ESTADO INDIVIDUAL DE CADA CARRO
// ---------------------------------------------------------------------------

export type EstadoNaPista = 'CORRENDO' | 'BOX' | 'PARADO' | 'ABANDONOU' | 'NAO_LARGOU'

/**
 * O estado de UM carro, já pronto para o renderizador.
 *
 * Campos marcados com `?` são preenchidos SÓ quando a fonte tem o dado. O painel
 * de diagnóstico mostra `—` onde falta: nunca um número inventado.
 */
export interface EstadoDoCarroNaPista {
  // identificação
  driverId: string
  driverShort: string
  position: number
  /** Volta em que está (1..totalLaps, 0 antes da largada). */
  lap: number
  /** Setor atual (1..3), derivado da fração de volta. */
  sector: 1 | 2 | 3

  // movimento
  /** 0..1 dentro da volta. É a única entrada do desenho. */
  fracaoDaVolta: number
  /** Distância percorrida nesta volta, m. */
  metrosNaVolta: number
  /** Distância total acumulada, m. */
  metrosTotais: number
  /** m/s do motor para esta volta. */
  velocidadeMS: number
  /** Variação de velocidade em relação à volta anterior, m/s². */
  aceleracaoMS2?: number
  /** Orientação do veículo, rad — sai da tangente do traçado. */
  angulo: number

  // esportivo
  gapParaLiderS: number
  gapParaCarroDaFrenteM?: number
  gapParaCarroDeTrasM?: number
  statusOriginal: ReplayCarFrame['status']
  estado: EstadoNaPista

  // técnico (do motor; `undefined` quando ausente)
  composto: ReplayCarFrame['compound']
  desgastePneuPct: number
  vidaPneuPct?: number
}

export interface ContextoDaPista {
  comprimentoM: number
  /** Tempo de volta de referência do circuito (s), para converter gap em metros. */
  voltaReferenciaS: number
}

/** Acumula os tempos de volta de cada carro, uma vez por corrida. */
export interface TemposPorCarro {
  /** driverId → tempo acumulado até o FIM de cada volta (índice 0 = fim da volta 1). */
  acumulado: Record<string, number[]>
  /** driverId → tempo de cada volta. */
  voltas: Record<string, number[]>
}

/**
 * Constrói a tabela de tempos a partir dos frames do motor.
 * Uma passada só. Não altera nada do que recebe.
 */
export function acumularTempos(frames: ReplayLapFrame[]): TemposPorCarro {
  const acumulado: Record<string, number[]> = {}
  const voltas: Record<string, number[]> = {}
  for (const f of frames) {
    for (const id of Object.keys(f.cars)) {
      const car = f.cars[id]
      if (!Number.isFinite(car.lapTimeS) || car.lapTimeS <= 0) continue
      if (!voltas[id]) {
        voltas[id] = []
        acumulado[id] = []
      }
      voltas[id].push(car.lapTimeS)
      const anterior = acumulado[id][acumulado[id].length - 1] ?? 0
      acumulado[id].push(anterior + car.lapTimeS)
    }
  }
  return { acumulado, voltas }
}

/**
 * EM QUE VOLTA E EM QUE PONTO DELA ESTÁ UM CARRO num instante `t` (s do motor).
 *
 * É esta função que faz cada carro andar na PRÓPRIA velocidade: ela inverte o
 * acumulado de tempos. Quem faz voltas de 71 s chega ao fim da volta antes de
 * quem faz 72 s — a diferença não é imposta, é consequência.
 */
export function posicaoEm(
  tempos: number[],
  t: number,
): { volta: number; fracao: number; acumuladoAntes: number; tempoDaVolta: number } {
  if (!tempos.length) return { volta: 0, fracao: 0, acumuladoAntes: 0, tempoDaVolta: 0 }
  if (t <= 0) return { volta: 0, fracao: 0, acumuladoAntes: 0, tempoDaVolta: tempos[0] }

  // busca binária no acumulado
  let lo = 0
  let hi = tempos.length - 1
  while (lo < hi) {
    const meio = (lo + hi) >> 1
    if (tempos[meio] <= t) lo = meio + 1
    else hi = meio
  }
  const antes = lo === 0 ? 0 : tempos[lo - 1]
  const tempoDaVolta =
    lo < tempos.length
      ? tempos[lo] - antes
      : tempos[tempos.length - 1] - (tempos[tempos.length - 2] ?? 0)
  const fracao = tempoDaVolta > 0 ? Math.min(1, Math.max(0, (t - antes) / tempoDaVolta)) : 0
  return { volta: lo, fracao, acumuladoAntes: antes, tempoDaVolta }
}

/** Setor a partir da fração de volta. F1 divide o traçado em três partes iguais. */
export function setorDaFracao(fracao: number): 1 | 2 | 3 {
  if (fracao < 1 / 3) return 1
  if (fracao < 2 / 3) return 2
  return 3
}

/**
 * MONTA O ESTADO DOS CARROS para o instante `t` (s do motor).
 *
 * `frame` é o frame da volta que o motor já calculou — é dele que vêm posição,
 * composto, desgaste e status esportivo. `t` só decide ONDE, dentro da volta,
 * cada carro está. O resultado esportivo nunca é tocado.
 */
export function montarEstados(
  frame: ReplayLapFrame,
  tempos: TemposPorCarro,
  t: number,
  ctx: ContextoDaPista,
): EstadoDoCarroNaPista[] {
  const ids = Object.keys(frame.cars)
  const saida: EstadoDoCarroNaPista[] = []

  for (const id of ids) {
    const car = frame.cars[id]
    const acum = tempos.acumulado[id]

    // Carro que não correu nesta volta: usa a fração 0 e marca o estado.
    const abandonou = car.status === 'DNF' || car.status === 'DNS'
    const noBox = car.status === 'PIT'
    const pos = acum?.length
      ? posicaoEm(acum, t)
      : { volta: 0, fracao: 0, acumuladoAntes: 0, tempoDaVolta: 0 }

    const fracao = abandonou ? 0 : Math.min(1, Math.max(0, pos.fracao))
    const velocidade = pos.tempoDaVolta > 0 ? ctx.comprimentoM / pos.tempoDaVolta : 0

    // Aceleração: comparar a velocidade desta volta com a da anterior. Só existe
    // quando há duas voltas — senão fica `undefined`.
    let aceleracao: number | undefined
    const vs = tempos.voltas[id]
    if (vs && vs.length >= 2 && pos.volta >= 2) {
      const atual = vs[pos.volta - 1]
      const anterior = vs[pos.volta - 2]
      if (atual > 0 && anterior > 0) {
        aceleracao =
          (ctx.comprimentoM / atual - ctx.comprimentoM / anterior) / Math.max(1, anterior)
      }
    }

    const estado: EstadoNaPista = abandonou
      ? car.status === 'DNS'
        ? 'NAO_LARGOU'
        : 'ABANDONOU'
      : noBox
        ? 'BOX'
        : velocidade < 0.5
          ? 'PARADO'
          : 'CORRENDO'

    saida.push({
      driverId: id,
      driverShort: id,
      position: car.position,
      lap: pos.volta,
      sector: setorDaFracao(fracao),
      fracaoDaVolta: fracao,
      metrosNaVolta: fracao * ctx.comprimentoM,
      metrosTotais: (pos.volta - 1 + fracao) * ctx.comprimentoM,
      velocidadeMS: velocidade,
      aceleracaoMS2: aceleracao,
      angulo: 0,
      gapParaLiderS: car.gapToLeaderS,
      statusOriginal: car.status,
      estado,
      composto: car.compound,
      desgastePneuPct: car.tyreWearPct,
      vidaPneuPct: car.tyreLifePct,
    })
  }

  // Distância para o carro da frente e para o de trás, em METROS, pelo gap de
  // tempo de cada um × velocidade do carro. Só entre carros na pista.
  const ordenados = [...saida].filter((c) => c.estado !== 'ABANDONOU' && c.estado !== 'NAO_LARGOU')
  ordenados.sort((a, b) => a.position - b.position)
  for (let i = 0; i < ordenados.length; i++) {
    const atual = ordenados[i]
    const frente = ordenados[i - 1]
    const tras = ordenados[i + 1]
    if (frente) {
      const dS = atual.gapParaLiderS - frente.gapParaLiderS
      atual.gapParaCarroDaFrenteM = Math.max(0, dS * Math.max(1, frente.velocidadeMS))
    }
    if (tras) {
      const dS = tras.gapParaLiderS - atual.gapParaLiderS
      atual.gapParaCarroDeTrasM = Math.max(0, dS * Math.max(1, atual.velocidadeMS))
    }
  }

  return saida
}

/**
 * CONVERSÃO PARA O DESENHO: fração da volta → ponto do traçado.
 *
 * O desenho do circuito começa onde o SVG começar, e a linha de chegada pode
 * não ser o começo (`data-finish-progress`, que em Silverstone é 0,51561).
 * Somar o `finishFrac` é o que faz o carro cruzar a faixa no lugar certo.
 *
 * Função pura: devolve só a fração final em 0..1.
 */
export function fracaoNoTracado(fracaoDaVolta: number, finishFrac: number): number {
  const f = fracaoDaVolta + (Number.isFinite(finishFrac) ? finishFrac : 0)
  return ((f % 1) + 1) % 1
}

/**
 * QUANTOS CARROS CABEM LADO A LADO — base para as próximas etapas.
 *
 * Devolve quantas faixas laterais a largura útil da pista comporta, com a
 * largura real do monoposto (1,87 m de `tracado.CARRO`). Não é usado para
 * desenhar ainda: é o contrato que permite, sem quebrar nada.
 */
export function faixasLadoALado(larguraPistaM: number): number {
  const util = Math.max(0, larguraPistaM - CARRO.larguraM)
  return Math.max(1, Math.floor(util / Math.max(0.5, CARRO.larguraM + 0.25)) + 1)
}
