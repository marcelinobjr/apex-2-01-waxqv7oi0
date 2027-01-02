/**
 * PARADA NO BOX — ENTRAR, PARAR, SAIR (29/12/2026)
 *
 * TERCEIRO APONTAMENTO DO DONO NO MESMO DIA:
 *   "os carros para parar no box tem que entrar, parar e sair, não são
 *    teletransportados"
 *
 * O QUE EU TINHA FEITO E ESTAVA ERRADO: quando o carro ia ao box, eu
 * simplesmente jogava `est.off = meioL + 7` — um salto de 7 m para o lado num
 * único quadro. O carro aparecia na via de boxes do nada, parava lá, e voltava
 * do nada para a pista. Isso é teleporte, e o dono viu.
 *
 * O QUE PASSA A ACONTECER, em três fases medidas por DISTÂNCIA percorrida:
 *
 *   ENTRANDO — o carro continua na pista, na velocidade da pista, e o
 *              deslocamento lateral cresce de 0 até a via ao longo de 120 m.
 *              Ele "abre" para a direita como um carro de verdade entrando no
 *              pit lane. A velocidade cai progressivamente até 60 km/h.
 *
 *   PARADO   — já na via, o carro fica parado na baia e a troca acontece
 *              (pneu e/ou bico), com o tempo de cada serviço.
 *
 *   SAINDO   — percorre a saída da via e o deslocamento lateral volta para 0
 *              ao longo de 90 m, acelerando de novo. Nada de reaparecer no
 *              asfalto.
 *
 * O deslocamento lateral é interpolado por smoothstep, e não linear, porque é
 * assim que um carro entra: começa a abrir devagar e alinha no fim.
 */

export const PIT = {
  /** Extensão da entrada da via, em metros de traçado. */
  entradaM: 120,
  /** Extensão da saída da via. */
  saidaM: 90,
  /** Deslocamento lateral da baia em relação ao centro da pista (m). */
  distViaM: 7,
  /**
   * Velocidade máxima dentro da via (60 km/h).
   *
   * DYN-04C.3 §2.D — este é o PADRÃO do regulamento, não a regra de todos os
   * circuitos: cada um declara o seu (`pitLaneKmh` no circuito) e o chamador
   * passa o valor. Aplicar 80 km/h fixo a todos era chute, não regulamento.
   */
  velViaKmh: 60,
  /** Tempo parado na baia para trocar os pneus (s). */
  trocaPneuS: 2.4,
  /** Tempo parado para trocar o bico/asa dianteira (s). */
  trocaBicoS: 4.6,
} as const

export type FaseDaParada = 'ENTRANDO' | 'PARADO' | 'SAINDO'

export interface EstadoDaParada {
  fase: FaseDaParada
  /** Progresso dentro da fase, 0..1. */
  progresso: number
  /** Quantos metros já percorreu dentro da fase. */
  metros: number
  /** O que está sendo feito na baia. */
  acao: 'TROCAR_PNEU' | 'TROCAR_BICO' | 'TROCAR_AMBOS' | 'NENHUMA'
  /** Tempo parado na baia, em segundos. */
  paradoS: number
  /** Já terminou tudo e voltou para a pista. */
  concluida: boolean
}

/** Curva suave de 0 a 1 — a entrada não pode ser linear nem instantânea. */
function smoothstep(t: number): number {
  const x = Math.max(0, Math.min(1, t))
  return x * x * (3 - 2 * x)
}

export function iniciarParada(acao: EstadoDaParada['acao']): EstadoDaParada {
  return {
    fase: 'ENTRANDO',
    progresso: 0,
    metros: 0,
    acao,
    paradoS: 0,
    concluida: false,
  }
}

export function avancarParada(params: {
  estado: EstadoDaParada
  dt: number
  velocidadeAtual: number
  /** DYN-04C.3 §2.D — limite da via DESTE circuito (km/h). Padrão: PIT.velViaKmh. */
  velViaKmh?: number
}): {
  estado: EstadoDaParada
  offM: number
  velMS: number
} {
  let e = params.estado
  const velVia = (params.velViaKmh ?? PIT.velViaKmh) / 3.6

  if (e.fase === 'ENTRANDO') {
    const alvo = Math.max(velVia, params.velocidadeAtual - 6 * params.dt)
    e = { ...e, metros: e.metros + alvo * params.dt }
    const t = e.metros / PIT.entradaM
    if (t >= 1) {
      return {
        estado: { ...e, fase: 'PARADO', progresso: 0, metros: 0 },
        offM: PIT.distViaM,
        velMS: velVia,
      }
    }
    return {
      estado: { ...e, progresso: t },
      offM: PIT.distViaM * smoothstep(t),
      velMS: alvo,
    }
  }

  if (e.fase === 'PARADO') {
    const alvoParado =
      e.acao === 'TROCAR_AMBOS'
        ? PIT.trocaBicoS + PIT.trocaPneuS
        : e.acao === 'TROCAR_BICO'
          ? PIT.trocaBicoS
          : e.acao === 'TROCAR_PNEU'
            ? PIT.trocaPneuS
            : 0.8
    const paradoS = e.paradoS + params.dt
    if (paradoS >= alvoParado) {
      return {
        estado: { ...e, fase: 'SAINDO', progresso: 0, metros: 0, paradoS },
        offM: PIT.distViaM,
        velMS: 0,
      }
    }
    return {
      estado: { ...e, paradoS, progresso: paradoS / alvoParado },
      offM: PIT.distViaM,
      velMS: 0,
    }
  }

  const alvo = Math.min(28, 14 + params.dt * 8)
  e = { ...e, metros: e.metros + alvo * params.dt }
  const t = e.metros / PIT.saidaM
  if (t >= 1) {
    return {
      estado: { ...e, concluida: true, fase: 'SAINDO', progresso: 1 },
      offM: 0,
      velMS: alvo,
    }
  }
  return {
    estado: { ...e, progresso: t },
    offM: PIT.distViaM * (1 - smoothstep(t)),
    velMS: alvo,
  }
}

export function paradaConcluida(e: EstadoDaParada): boolean {
  return e.concluida
}
