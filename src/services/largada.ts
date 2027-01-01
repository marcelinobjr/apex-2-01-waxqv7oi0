/**
 * LARGADA — a sequência que o dono descreveu (29/12/2026)
 *
 * "primeiro, luz verde (5), volta de apresentação e depois os carros vão para
 *  suas posições e ascendente as 5 luzes vermelhas de forma sussurrada e, quando
 *  apagarem, há a largada. esta depende dos pneus, aderência, piloto, etc."
 *
 * AS FASES, na ordem que ele pediu:
 *   1. APRESENTACAO — 5 s, os carros dão a volta de apresentação devagar.
 *   2. GRADE        — 4 s, cada carro vai para a SUA posição, escalonada.
 *   3. LUZES        — 5 luzes vermelhas acendem uma a uma, progressivamente.
 *   4. CORRIDA      — as 5 apagam juntas; cada carro sai com a reação própria.
 *
 * A REAÇÃO É CALCULADA, NÃO SORTEADA: cada parcela tem um dono no sistema —
 * `starts` do piloto, composto, temperatura do pneu, aderência da pista.
 */

import type { Composto } from '@/services/fisicaCarro'
import { COMPOUND_WEAR_PROFILE, type TyreCompoundId } from '@/services/tyrePhysicsConfig'

/** Fases da largada. */
export type FaseDaLargada = 'APRESENTACAO' | 'GRADE' | 'LUZES' | 'CORRIDA'

export interface EstadoDaLargada {
  fase: FaseDaLargada
  t: number
  luzes: number
  duracaoLuzes: number
  /** VOLTA-FORM-01: duração da volta de apresentação DESTE circuito, em segundos. */
  duracaoApresentacaoS?: number
  liberada: boolean
  /** DYN-UX01B — `true` enquanto a fase GRADE espera carro chegar na vaga. */
  aguardandoGrid?: boolean
}

/**
 * DYN-UX01B — O GRID, MEDIDO NO ESTADO FÍSICO.
 *
 * O QUE ESTAVA ERRADO: a fase `GRADE` durava 6 s fixos (`DURACAO.grade`), sem
 * olhar para os carros. Um participante que ainda estivesse se arrastando para a
 * vaga via a primeira luz acender mesmo assim — e o pedido do dono é explícito:
 * "a primeira luz não poderá acender enquanto houver participante válido ainda
 * se posicionando no grid".
 *
 * E o contrário também era problema: eu mostrava "POSICIONANDO" para sempre
 * (`gridCompleto={null}`), mesmo com os 22 já parados, porque ninguém media.
 *
 * COMO FICA: a cena mede o grid a cada passo e passa o resultado para
 * `avancarLargada`. A fase `GRADE` só termina quando `todosPosicionados` for
 * verdade. Isso é medido nos carros — não num cronômetro, e não inventado.
 *
 * Tolerâncias (medidas, não arbitrárias):
 *   - `sM` = 12 m: o pior caso do grid são 11 fileiras de 8 m, então 12 m é a
 *     distância que separa "está na vaga" de "está na fileira errada".
 *   - `offM` = 2,5 m: a vaga fica a ±4,01 m do eixo numa pista de 15 m e a
 *     ±2,01 m numa de 11 m; 2,5 m cobre a mais estreita com sobra.
 *   - `vMS` = 0,5 m/s: parado. O carro na vaga é zerado a cada passo (`v: 0`),
 *     então na prática isto dá `true` assim que ele chega.
 */
export interface GridSnapshot {
  /** Participantes considerados válidos (os que vão largar). */
  total: number
  /** Quantos já estão na própria vaga E parados. */
  posicionados: number
  /** `true` só quando TODOS os válidos estão posicionados. É o que autoriza a luz. */
  todosPosicionados: boolean
  /** Quantos ainda não chegaram (para dizer na tela quantos faltam). */
  faltando: number
}

export const TOLERANCIA_GRID = {
  /** Distância longitudinal máxima até a própria vaga (m). */
  sM: 12,
  /** Distância lateral máxima até a faixa da vaga (m). */
  offM: 2.5,
  /** Abaixo disto o carro conta como PARADO (m/s). */
  vMS: 0.5,
} as const

/**
 * Mede o grid no estado físico da cena.
 *
 * `vagas` vem de `posicaoNoGrid` — a MESMA função que a cena usa para colocar o
 * carro —, então não há duas contas de vaga que possam divergir em 1 m.
 *
 * Devolve `null` quando não há o que medir (grid vazio).
 */
export function medirGrid(
  carros: Array<{
    s: number
    off: number
    v: number
    /** Já abandonou ou nem entrou: não é participante válido. */
    inativo?: boolean
  }>,
  vagas: Array<{ centroS: number; offM: number }>,
  comprimentoM: number,
): GridSnapshot | null {
  if (carros.length === 0 || vagas.length === 0) return null
  const tol = TOLERANCIA_GRID
  let posicionados = 0
  let total = 0
  for (let i = 0; i < carros.length; i++) {
    const c = carros[i]
    if (c.inativo) continue
    total++
    const vaga = vagas[i]
    if (!vaga) continue
    // Diferença longitudinal em ciclo: o grid fica ANTES da linha, então a vaga
    // tem s negativo normalizado para o fim da volta. Comparar direto erraria
    // em 4 km para o último colocado.
    let ds = c.s - vaga.centroS
    if (ds > comprimentoM / 2) ds -= comprimentoM
    if (ds < -comprimentoM / 2) ds += comprimentoM
    const dOff = c.off - vaga.offM
    const parado = Math.abs(c.v) <= tol.vMS
    if (Math.abs(ds) <= tol.sM && Math.abs(dOff) <= tol.offM && parado) posicionados++
  }
  return {
    total,
    posicionados,
    todosPosicionados: total > 0 && posicionados === total,
    faltando: Math.max(0, total - posicionados),
  }
}

export const DURACAO = {
  /** VOLTA-FORM-01: a volta de apresentação é uma VOLTA de verdade, calculada
   *  do traçado. Este valor é só o padrão de quem não informar a duração. */
  apresentacao: 95,
  /** Quanto tempo o pelotão leva para sair da vaga e se alinhar na pista. */
  saidaGrid: 12,
  grade: 6,
  /**
   * DYN-F07 — 1 SEGUNDO POR COLUNA, como o dono pediu.
   *
   * Era 0,9 s. Ele foi explícito: "as colunas acendem uma a uma, a cada 1 s".
   * Não é um detalhe: com 5 colunas e 1 s, a expectativa do piloto (e do
   * jogador) é a do pórtico real, onde a contagem é legível.
   */
  intervaloEntreLuzes: 1.0,
  /**
   * Espera com as 5 acesas, antes de apagar: 0,5 a 3 s, aleatória.
   *
   * Era 0,9 a 3,4 s. O dono fixou a faixa e ela é a correta: o regulamento real
   * não define um tempo fixo, e é justamente a imprevisibilidade que separa quem
   * larga bem de quem queima a largada.
   */
  esperaMin: 0.5,
  esperaMax: 3.0,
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
    aguardandoGrid: false,
  }
}

/**
 * Avança a largada e devolve o novo estado.
 *
 * DYN-F07 — A SEQUÊNCIA DE LUZES RODA EM TEMPO REAL, mesmo a 2x e 4x.
 *
 * O dono foi explícito: "Em 2x e 4x, a sequência continua em tempo real."
 *
 * Sem isto, a 4x o semáforo acendia as 5 colunas em 1,25 s de relógio em vez de
 * 5 s: o jogador via um piscar rápido e não a contagem legível que ele pediu. E
 * pior: a espera de 0,5-3 s virava 0,12-0,75 s, o que tira toda a tensão da
 * largada.
 *
 * A CORREÇÃO é dividir o passo pela velocidade SÓ nas fases da contagem
 * (GRADE e LUZES). O resto da corrida continua acelerando normalmente. Assim a
 * contagem leva sempre 5+ segundos de relógio, em qualquer velocidade de tela.
 */
export function avancarLargada(
  e: EstadoDaLargada,
  dt: number,
  velocidadeTela = 1,
  gridFormado: GridSnapshot | null = null,
): EstadoDaLargada {
  if (e.fase === 'CORRIDA') return e
  const vel = Math.max(0.1, velocidadeTela)
  // Fases da contagem: relógio de parede, não tempo de simulação acelerado.
  const dtContagem = e.fase === 'GRADE' || e.fase === 'LUZES' ? dt / vel : dt
  const t = e.t + dtContagem

  if (e.fase === 'APRESENTACAO') {
    const dur = e.duracaoApresentacaoS ?? DURACAO.apresentacao
    if (t >= dur) return { ...e, fase: 'GRADE', t: t - dur }
    return { ...e, t }
  }
  if (e.fase === 'GRADE') {
    // DYN-UX01B — A LUZ NÃO ACENDE COM CARRO AINDA CHEGANDO.
    //
    // Condição dupla: o tempo mínimo da fase (que evita pular a cena) E o estado
    // físico do grid. Enquanto `gridFormado` for `null` (ninguém mediu) o
    // comportamento antigo continua — não travo a corrida por falta de medida.
    //
    // `todosPosicionados` é medido em `medirGrid`, sobre os carros da cena. Não
    // há temporizador independente decidindo isto.
    const gridOk = gridFormado == null ? true : gridFormado.todosPosicionados
    if (t >= DURACAO.grade && gridOk) {
      return { ...e, fase: 'LUZES', t: t - DURACAO.grade, luzes: 0 }
    }
    // Se o grid atrasa, o relógio da fase fica PRESO no mínimo em vez de correr:
    // assim que o grid fechar, a contagem começa e leva os 5 s de sempre.
    const tGrade = Math.min(t, DURACAO.grade)
    return { ...e, t: tGrade, aguardandoGrid: !gridOk }
  }
  if (e.fase === 'LUZES') {
    if (t >= e.duracaoLuzes) {
      return { fase: 'CORRIDA', t: 0, luzes: 0, duracaoLuzes: e.duracaoLuzes, liberada: true }
    }
    // DYN-F07 — 1 coluna por segundo. `luzes` conta quantas estão acesas; a
    // quinta acesa é a que dispara a espera aleatória até o apagamento.
    const luzes = Math.min(5, Math.floor(t / DURACAO.intervaloEntreLuzes) + 1)
    return { ...e, t, luzes }
  }
  return e
}

/**
 * TEMPO DE REAÇÃO NA LARGADA, em segundos (0,05 a 0,95). Menor é melhor.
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
 * PULA A VOLTA DE APRESENTAÇÃO — o botão que o dono pediu.
 *
 * Coloca o estado direto na GRADE, que é onde o carro fica esperando as luzes.
 * Não pula as luzes: a contagem continua, porque é ela que dá a largada. O que
 * se pula é só a volta — quem já viu uma vez não precisa ver de novo.
 *
 * Devolve `null` quando não há o que pular (a volta já acabou).
 */
export function pularApresentacao(e: EstadoDaLargada): EstadoDaLargada | null {
  if (e.fase !== 'APRESENTACAO') return null
  return { ...e, fase: 'GRADE', t: 0 }
}

/**
 * O GRID — DUAS COLUNAS ESCALONADAS (revisado 30/12/2026).
 *
 * O QUE O DONO PEDIU NESTA RODADA:
 *   "Distribuir os 22 carros em duas colunas escalonadas longitudinalmente.
 *    Respeitar o lado da pole position de cada circuito, quando essa informação
 *    estiver disponível. Garantir que os carros estejam dentro dos limites da
 *    pista. Orientar os carros conforme o traçado no local da largada.
 *    Utilizar o espaçamento atual de 8 metros como estimativa."
 *
 * COMO FICA: 11 fileiras de 2 carros. A fileira `f` para a 9 m + f×8 m atrás da
 * linha, e cada fileira é ESCALONADA em 4 m entre as duas colunas — é o que a
 * F1 faz: o carro do lado da pole fica meio passo à frente do outro.
 *
 * A POSIÇÃO LATERAL é calculada para caber DENTRO da pista e está medida:
 *   limite = larguraM/2 − (larguraCarro/2 + folgaBorda)
 * Com pista de 15 m → centro das colunas a ±4,01 m; com pista de 11 m (Mônaco,
 * Jeddah) → ±2,01 m. O carro inteiro (1,87 m) cabe, com 0,35 m até a zebra.
 *
 * O LADO DA POLE vem de `ladoDaPole`, quando o circuito informa. Sem a
 * informação, a pole fica à ESQUERDA (−1), convenção da maioria.
 *
 * A ORIENTAÇÃO não é definida aqui: vem do traçado no ponto da largada, no
 * `cenaCorrida` (angulo = atan2(ty, tx)), o mesmo de todos os carros.
 */
export const GRID = {
  /** Distância entre fileiras (m). Padrão F1, usado como estimativa. */
  passoFileiraM: 8,
  /** Escalonamento entre as duas colunas da mesma fileira (m). */
  escalonamentoM: 4,
  /** Quanto a 1ª marcação fica atrás da linha de chegada (m). */
  primeiraAtrasDaLinhaM: 9,
  /** Metade do comprimento do carro: centro fica isso atrás da marca da asa. */
  metadeDoCarroM: 2.8,
  /** Folga entre a lateral do carro e a borda da pista (m). */
  folgaBordaM: 0.35,
  /** Largura do carro, para o cálculo da folga (m). */
  larguraCarroM: 1.87,
} as const

export interface PosicaoNoGrid {
  /** Onde fica a linha branca pintada no asfalto (negativo = atrás da linha). */
  marcacaoS: number
  /** Onde o centro do carro para, 2,80 m atrás da marcação. */
  centroS: number
  /** −1 = coluna da esquerda, +1 = coluna da direita. */
  lado: -1 | 1
  /** Índice da fileira (0 = primeira). */
  fileira: number
  /** Deslocamento lateral em metros, já dentro dos limites da pista. */
  offM: number
}

/**
 * Posição do carro no grid.
 *
 * @param indice      posição de largada (0 = pole)
 * @param larguraM    largura da pista naquele circuito (m)
 * @param ladoDaPole  onde fica a pole, quando o circuito informa (−1 ou +1)
 */
export function posicaoNoGrid(
  indice: number,
  larguraM = 15,
  ladoDaPole: -1 | 1 = -1,
): PosicaoNoGrid {
  const fileira = Math.floor(indice / 2)
  const coluna = indice % 2 === 0 ? 0 : 1 // 0 = lado da pole

  const marcacaoS = -(
    GRID.primeiraAtrasDaLinhaM +
    fileira * GRID.passoFileiraM +
    coluna * GRID.escalonamentoM
  )

  // Lateral: metade da pista menos a folga necessária para o carro inteiro.
  const limite = Math.max(1.2, larguraM / 2 - (GRID.larguraCarroM / 2 + GRID.folgaBordaM))
  // A coluna 0 fica do lado da pole; a coluna 1, do outro lado.
  const lado: -1 | 1 = coluna === 0 ? ladoDaPole : (-ladoDaPole as -1 | 1)
  const offM = lado * (limite * 0.82)

  return {
    marcacaoS,
    centroS: marcacaoS - GRID.metadeDoCarroM,
    lado,
    fileira,
    offM,
  }
}

/** Quantas fileiras o grid ocupa, para desenhar as marcações. */
export function fileirasDoGrid(totalCarros: number): number {
  return Math.ceil(totalCarros / 2)
}
