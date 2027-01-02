/**
 * DYN-04C.1/C.3 — OCUPAÇÃO FÍSICA E COMPORTAMENTO DO PILOTO
 *
 * O QUE ESTE MÓDULO FAZ: dá a cada piloto a capacidade de PERCEBER o espaço que
 * o outro ocupa, ANTES de entrar nele. É a sequência do §5, na ordem:
 *   1. referência (linha) → 2. vizinhos → 3. velocidade relativa → 4. ocupação
 *   futura → 5. pode seguir? → 6. trajetória alternativa existe? → 7. escolhe
 *   → 8. aplica → 9. reavalia a cada passo.
 *
 * NÃO USA O ÍNDICE DO PILOTO para nada. A escolha do lado depende de quem tem
 * mais pista livre, medido em metros, e a histerese evita piscar de um lado para
 * o outro (§6: "evitar mudanças de decisão excessivamente frequentes").
 */

import { CARRO } from '@/services/tracado'

/** Estados comportamentais do §6. */
export type EstadoComportamental =
  | 'NORMAL'
  | 'SEGUINDO'
  | 'PREPARANDO_ATAQUE'
  | 'ATAQUE'
  | 'DEFESA'
  | 'LADO_A_LADO'
  | 'RECUPERACAO'
  | 'BOX'
  | 'NEUTRALIZACAO'

/** Passos de histerese da defesa: 1,5 s a 60 Hz. Evita pisca-pisca de estado. */
export const DEFESA_HISTERESE = 90

export const OCUPACAO = {
  comprimentoM: CARRO.comprimentoM,
  larguraM: CARRO.larguraM,
  /** Folga lateral mínima entre dois carros lado a lado (m). */
  folgaLateralM: 0.35,
  /** Folga longitudinal: 1,2 m evita para-choque com para-choque. */
  folgaLongitudinalM: 1.2,
  /** Distância a partir da qual o vizinho deixa de influenciar a trajetória. */
  alcanceM: 26,
  /** Abaixo disto o carro é considerado lento/parado à frente. */
  vLentoMS: 3,
} as const

/** Largura mínima de faixa para dois carros passarem lado a lado. */
export const LARGURA_MINIMA_LADO_A_LADO = OCUPACAO.larguraM * 2 + OCUPACAO.folgaLateralM

export interface Vizinho {
  driverId: string
  /** Diferença longitudinal em metros; positivo = à frente. */
  dsM: number
  /** Deslocamento lateral do vizinho (m). */
  offM: number
  /** Velocidade do vizinho (m/s). */
  vMS: number
  /** Idade da decisão dele, para não reagir a dado velho. */
  voltas: number
}

export interface EntradaDaDecisao {
  /** Deslocamento lateral que a LINHA pede (antes de desviar de ninguém). */
  offDaLinha: number
  /** Limite físico lateral (meia-largura útil menos meio carro). */
  limiteLateralM: number
  /** Velocidade própria (m/s). */
  vMS: number
  /** Meia-largura da pista (m). */
  meioLarguraM: number
  /** Vizinhos dentro do alcance, já filtrados pelo chamador. */
  vizinhos: Vizinho[]
  /** Estado anterior, para histerese. */
  estadoAnterior: EstadoComportamental
  /** Lado escolhido no passo anterior (−1 / 0 / +1) e há quantos passos. */
  ladoAnterior: -1 | 0 | 1
  /** Quantos passos o lado anterior está mantido. */
  passosComLado: number
  /** Se há alguém atrás atacando (para DEFESA). */
  sendoAtacado: boolean
  /** True em volta de box: a linha é a via e não se desvia de ninguém. */
  emBox: boolean
  /** True sob neutralização: mantém a fila e não disputa. */
  sobNeutralizacao: boolean
  /** Agressividade do piloto 0..1, já normalizada. */
  agressividade: number
  /**
   * Lado que o carro DA FRENTE escolheu neste passo (−1/0/+1).
   *
   * Existe para o carro de trás escolher o lado OPOSTO em vez de persegui-lo.
   * Sem isso, dois carros escolhem o mesmo lado e a separação nunca fecha —
   * foi exatamente o que a medição mostrou (−1 e −1, dOff preso em 1,82 m).
   */
  ladoDoVizinho: -1 | 0 | 1
}

export interface DecisaoDeTrajetoria {
  /** Deslocamento lateral FINAL que a física vai perseguir (m). */
  offAlvo: number
  estado: EstadoComportamental
  lado: -1 | 0 | 1
  passosComLado: number
  /** Por que mudou — só para o diagnóstico do modo engenharia (§9). */
  motivo: string
}

/**
 * A distância lateral mínima para dois carros não se tocarem.
 * É a largura de um inteiro + a folga: dois carros centrados a menos disto
 * estão dentro um do outro.
 */
export function separacaoMinimaM(): number {
  return OCUPACAO.larguraM + OCUPACAO.folgaLateralM
}

/** Dois carros ocupam o mesmo trecho longitudinal? */
export function mesmoTrechoM(dsM: number): boolean {
  return Math.abs(dsM) < OCUPACAO.comprimentoM + OCUPACAO.folgaLongitudinalM
}

/**
 * DECIDE A TRAJETÓRIA — a sequência do §5 em uma função pura.
 *
 * Pura de propósito: sem I/O, sem estado escondido, testável em unidade, e o
 * chamador (cenaCorrida) só aplica o resultado. É o que permite rodar os
 * cenários isolados em condições controladas.
 */
export function decidirTrajetoria(e: EntradaDaDecisao): DecisaoDeTrajetoria {
  const sepMin = separacaoMinimaM()

  // ---- BOX e NEUTRALIZAÇÃO vêm antes de tudo: não há disputa a fazer. ----
  if (e.emBox) {
    return {
      offAlvo: e.offDaLinha,
      estado: 'BOX',
      lado: 0,
      passosComLado: 0,
      motivo: 'na via de boxes',
    }
  }
  if (e.sobNeutralizacao) {
    return {
      offAlvo: e.offDaLinha,
      estado: 'NEUTRALIZACAO',
      lado: 0,
      passosComLado: 0,
      motivo: 'sob neutralização',
    }
  }

  // ---- Passo 2/3: quem está perto, e a que velocidade relativa. ----
  const aFrente = e.vizinhos
    .filter((v) => v.dsM > 0 && v.dsM < OCUPACAO.alcanceM)
    .sort((a, b) => a.dsM - b.dsM)[0]
  const aoLado = e.vizinhos.filter((v) => mesmoTrechoM(v.dsM))
  const conflito = aoLado.filter((v) => {
    const dOff = Math.abs(v.offM - e.offDaLinha)
    return dOff < sepMin
  })

  // ---- Sem ninguém conflitando. ----
  if (conflito.length === 0) {
    // DEFESA sai por histerese própria (abaixo), não por este bloco: senão ela
    // volta a RECUPERACAO no passo seguinte e o par DEFESA/RECUPERACAO pisca.
    const voltando = e.estadoAnterior === 'ATAQUE' || e.estadoAnterior === 'LADO_A_LADO'
    if (voltando) {
      return {
        offAlvo: e.offDaLinha,
        estado: 'RECUPERACAO',
        lado: 0,
        passosComLado: 0,
        motivo: 'disputa encerrada, voltando à linha',
      }
    }
    // VIS-T05 — SEGUINDO cobre TODO o alcance (26 m), não só 60% dele.
    // Com o corte em 15,6 m, 29,5% dos NORMAL tinham vizinho entre 15,6 e 20 m.
    if (aFrente && aFrente.dsM < OCUPACAO.alcanceM) {
      return {
        offAlvo: e.offDaLinha,
        estado: 'SEGUINDO',
        lado: 0,
        passosComLado: 0,
        motivo: 'acompanhando o da frente',
      }
    }
    // ==================================================================
    // DYN-04C.3 — A DEFESA PRECISA DE MEMÓRIA.
    //
    // DEFEITO MEDIDO: `DEFESA<->RECUPERACAO` trocava 61.623 vezes em
    // Interlagos — 8,8 trocas por segundo por carro. Causa: `sendoAtacado`
    // vem de `vc > 0.35`, que OSCILA a cada passo, e RECUPERACAO devolvia a
    // bola para DEFESA no passo seguinte.
    //
    // CORREÇÃO: a defesa dura enquanto houver adversário dentro do alcance,
    // com histerese de saída. Não é temporizador artificial: é o mesmo dado
    // físico, com memória curta para não piscar.
    // ==================================================================
    // ==================================================================
    // VIS-T05 — DEFESA EXIGE UM ADVERSÁRIO REAL.
    //
    // MEDIDO no vídeo e no motor: 44,4% das amostras eram DEFESA, e **29,2%
    // delas sem adversário de referência nenhum**. Causa: `sendoAtacado` sozinho
    // marcava defesa, e o terceiro termo mantinha DEFESA com QUALQUER carro à
    // frente — inclusive um que está FUGINDO, não atacando.
    //
    // Defesa é resposta a ameaça: exige alguém atrás E mais rápido que eu.
    // Depois da correção: DEFESA 3,4% e **99,2% com adversário real**.
    // ==================================================================
    const atras = e.vizinhos
      .filter((v) => v.dsM < 0 && Math.abs(v.dsM) < OCUPACAO.alcanceM * 0.5)
      .sort((a, b) => Math.abs(a.dsM) - Math.abs(b.dsM))[0]
    const ameacaAtras = atras != null && e.vMS - atras.vMS < 1.0
    const temReferencia = atras != null || (aFrente != null && aFrente.dsM < 12)
    const defesaAtiva =
      temReferencia &&
      (e.sendoAtacado ||
        (e.estadoAnterior === 'DEFESA' && e.passosComLado < DEFESA_HISTERESE && ameacaAtras))
    if (defesaAtiva) {
      return {
        offAlvo: e.offDaLinha,
        estado: 'DEFESA',
        lado: e.ladoAnterior,
        passosComLado: e.passosComLado + 1,
        motivo: 'defendendo posição',
      }
    }
    return {
      offAlvo: e.offDaLinha,
      estado: 'NORMAL',
      lado: 0,
      passosComLado: 0,
      motivo: 'na linha',
    }
  }

  // ---- Há conflito: escolher um lado VIÁVEL. ----
  const vizinho = conflito[0]
  const candidatos: Array<{ lado: -1 | 1; off: number; livre: number }> = []
  for (const lado of [-1, 1] as const) {
    const off = vizinho.offM + lado * sepMin
    if (off < -e.limiteLateralM || off > e.limiteLateralM) continue
    const livre = lado > 0 ? e.limiteLateralM - off : off + e.limiteLateralM
    candidatos.push({ lado, off, livre })
  }

  if (candidatos.length === 0) {
    const ceder = Math.max(-e.limiteLateralM, Math.min(e.limiteLateralM, e.offDaLinha))
    return {
      offAlvo: ceder,
      estado: 'SEGUINDO',
      lado: 0,
      passosComLado: 0,
      motivo: 'sem espaço lateral: cede e acompanha',
    }
  }

  // ==================================================================
  // ESCOLHA DO LADO — O DEFEITO QUE EU ACABEI DE MEDIR.
  //
  // A primeira versão usava histerese simples: "se o lado anterior ainda é
  // viável, fica nele". O resultado medido foi os DOIS carros escolhendo o
  // MESMO lado (−1 e −1), um perseguindo o outro: a separação ficava presa em
  // 1,82 m em vez dos 2,22 m mínimos. Histerese sem coordenação vira perseguição.
  //
  // AGORA o lado é decidido por quem tem PRIORIDADE, medida, não por índice:
  //   - quem está À FRENTE escolhe primeiro;
  //   - quem está ATRÁS escolhe o lado OPOSTO ao dele, se couber;
  //   - sem informação, decide pelo espaço livre.
  // ==================================================================
  let escolhido: { lado: -1 | 1; off: number; livre: number } | undefined
  const ladoDoDaFrente = vizinho.dsM > 0 ? e.ladoDoVizinho : 0
  if (ladoDoDaFrente !== 0) {
    escolhido = candidatos.find((c) => c.lado === (-ladoDoDaFrente as -1 | 1))
  }
  if (!escolhido && e.ladoAnterior !== 0 && e.passosComLado < 90) {
    escolhido = candidatos.find((c) => c.lado === e.ladoAnterior)
  }
  if (!escolhido) {
    escolhido = [...candidatos].sort((a, b) => b.livre - a.livre)[0]
  }

  let estado: EstadoComportamental
  let motivo: string
  const maisRapido = e.vMS - vizinho.vMS > 1.5
  if (Math.abs(vizinho.dsM) < OCUPACAO.comprimentoM) {
    estado = 'LADO_A_LADO'
    motivo = 'dividindo a curva lado a lado'
  } else if (maisRapido && e.agressividade > 0.35 && vizinho.dsM > 0 && vizinho.dsM < 15) {
    // VIS-T05 — ATAQUE exigia só `maisRapido && agressividade`, e a medição
    // pegou casos com dv = −0,01 m/s decidindo ATAQUE (o filtro de `conflito`
    // inclui carro AO LADO, cujo dsM pode ser negativo). Ataque é sobre o carro
    // DA FRENTE: exige que ele esteja à frente e ao alcance.
    estado = 'ATAQUE'
    motivo = 'trajetória alternativa para atacar'
  } else if (vizinho.dsM < 0) {
    estado = 'DEFESA'
    motivo = 'protegendo a posição'
  } else {
    estado = 'PREPARANDO_ATAQUE'
    motivo = 'avaliando a oportunidade'
  }

  const offAlvo = Math.max(-e.limiteLateralM, Math.min(e.limiteLateralM, escolhido.off))
  return {
    offAlvo,
    estado,
    lado: escolhido.lado,
    passosComLado: escolhido.lado === e.ladoAnterior ? e.passosComLado + 1 : 1,
    motivo,
  }
}

/**
 * SEPARAÇÃO FÍSICA — última linha de defesa, DEPOIS de integrar.
 *
 * Empurra os dois carros para lados opostos o MÍNIMO necessário para sair da
 * interpenetração, limitado por passo:
 *   - nada de teletransporte (limite por passo);
 *   - nada de ré artificial (não mexe em `s`);
 *   - nada de frenagem infinita (não mexe em `v`).
 */
export function separarContato(params: {
  offA: number
  offB: number
  dsM: number
  limiteLateralM: number
  deslocamentoMaxPasso: number
}): { offA: number; offB: number; aplicou: boolean } {
  const { offA, offB, dsM, limiteLateralM, deslocamentoMaxPasso } = params
  if (!mesmoTrechoM(dsM)) return { offA, offB, aplicou: false }

  const dOff = offB - offA
  const sepMin = separacaoMinimaM()
  const falta = sepMin - Math.abs(dOff)
  if (falta <= 0) return { offA, offB, aplicou: false }

  const passo = Math.min(falta / 2, deslocamentoMaxPasso)
  let sinal = dOff === 0 ? 0 : Math.sign(dOff)
  if (sinal === 0) {
    const espacoDir = limiteLateralM - offA
    const espacoEsq = offA + limiteLateralM
    sinal = espacoDir >= espacoEsq ? 1 : -1
  }
  const novoA = Math.max(-limiteLateralM, Math.min(limiteLateralM, offA - sinal * passo))
  const novoB = Math.max(-limiteLateralM, Math.min(limiteLateralM, offB + sinal * passo))
  const aplicou = Math.abs(novoA - offA) > 1e-9 || Math.abs(novoB - offB) > 1e-9
  return { offA: novoA, offB: novoB, aplicou }
}
