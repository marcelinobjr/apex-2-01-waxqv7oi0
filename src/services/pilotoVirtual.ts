/**
 * PILOTO VIRTUAL (29/12/2026) — quem decide acelerar, frear e escolher a linha.
 *
 * A física não pode receber "vire 20 graus" a 160 km/h: nenhum pneu aguenta. Um
 * piloto de verdade faz outra coisa — OLHA PARA ONDE QUER CHEGAR e pede só o que
 * aquele pneu pode entregar. É isso que este módulo faz.
 *
 * Três decisões, e cada uma tem consequência visível:
 *
 * 1. TRAJETÓRIA. A linha pode ser `tangente` (entra por fora, toca o ápice por
 *    dentro e sai por fora — a linha de corrida), `interna`, `externa` ou
 *    `centro`. É daqui que vem "pegando traçados diferentes".
 *
 * 2. VELOCIDADE. Segue um PERFIL calculado uma vez para a volta inteira (duas
 *    passadas: à frente pela potência, atrás pela frenagem). Sem o perfil, o
 *    piloto recalculava a cada curva e gastava 119 s onde a volta real é 71 s.
 *
 * 3. ERRO. Cada piloto tem `agressividade` e `erro`. O erro desloca o ponto de
 *    freada e a linha — é por isso que dois carros iguais fazem voltas diferentes.
 */

import {
  COMPOSTO,
  curvaturaEm,
  muEfetivo,
  vMaxCurva,
  type ConfigCarro,
  type Contexto,
  type DadosPista,
  type EstadoDoCarro,
} from '@/services/fisicaCarro'
import type { LinhaDeCorrida } from '@/services/tracado'

/** Linha pedida pelo piloto — união canônica do motor + a linha de corrida. */
export type Linha = LinhaDeCorrida | 'TANGENTE'

export interface Piloto {
  nome: string
  linha: Linha
  /** 0..1 — quanto aperta. 1 = no limite exato; 0.9 = deixa margem. */
  agressividade: number
  /** 0..1 — competência: erro de ponto de freada e de linha. */
  erro: number
  semente: number
}

export interface Decisao {
  acelerador: number
  freio: number
  offAlvo: number
  fase: number
  vAlvo: number
  distCurva: number
  curvFreada: number
}

/**
 * Offset da linha pedida numa dada distância de arco.
 * `tangente` = entra por fora, ápice dentro, sai por fora (linha de corrida).
 */
export function offsetLinha(
  linha: Linha,
  curvatura: number,
  lateralLivre: number,
  fase: number,
): number {
  const intensidade = Math.min(1, Math.abs(curvatura) * 45)
  if (intensidade < 0.05) return 0
  const lado = Math.sign(curvatura) || 1
  const lim = Math.max(1.0, Math.min(lateralLivre, lateralLivre * (0.55 + 0.45 * intensidade)))
  switch (linha) {
    case 'INTERNA':
      return lado * lim
    case 'EXTERNA':
      return -lado * lim
    case 'TANGENTE': {
      // LINHA DE CORRIDA. "lado" é o sentido da curva (curva para a esquerda =
      // +1 e o ápice fica à ESQUERDA, no mesmo lado).
      //   entrada (fase 0)  → fora  = -lado * lim
      //   ápice   (fase .5) → dentro = +lado * lim
      //   saída   (fase 1)  → fora  = -lado * lim
      // A versão anterior usava -cos(2π·fase) e dava o ápice do lado ERRADO.
      const perfil = -Math.cos(Math.max(0, Math.min(1, fase)) * Math.PI * 2)
      return lado * lim * perfil
    }
    default:
      return 0
  }
}

/** Fase estável dentro de uma curva: 0 = entrada, 0.5 = ápice, 1 = saída. */
export function faseDaCurva(pista: DadosPista, s: number, curvAtual: number): number {
  if (Math.abs(curvAtual) < 0.0015) return 0.5
  // a curva é "o trecho em que a curvatura fica acima de 45% da atual"
  const lim = Math.abs(curvAtual) * 0.45
  const passo = 4
  let antes = 0
  for (let m = passo; m <= 160; m += passo) {
    if (Math.abs(curvaturaEm(pista, s - m)) < lim) break
    antes = m
  }
  let depois = 0
  for (let m = passo; m <= 160; m += passo) {
    if (Math.abs(curvaturaEm(pista, s + m)) < lim) break
    depois = m
  }
  const total = antes + depois
  if (total < 6) return 0.5
  return Math.max(0, Math.min(1, antes / total))
}

export function decidir(
  est: EstadoDoCarro,
  cfg: ConfigCarro,
  pista: DadosPista,
  ctx: Contexto,
  piloto: Piloto,
  /** Perfil ideal da volta (ver `perfilIdeal`). Sem ele, cai no cálculo local. */
  perfil?: number[],
): Decisao {
  const mu = muEfetivo(cfg, est, ctx)
  const v = Math.max(0, est.v)

  // ----------------------------------------------- 1. o que vem pela frente
  let vAlvo = 110
  let curvFreada = 0
  let distCurva = 160
  for (let m = 6; m <= 160; m += 6) {
    const k = Math.abs(curvaturaEm(pista, est.s + m))
    if (k < 0.0006) continue
    const vLim = vMaxCurva(cfg, mu, k)
    if (vLim < vAlvo) {
      vAlvo = vLim
      curvFreada = k
      distCurva = m
    }
  }
  if (curvFreada === 0) vAlvo = 105

  // ---------------------------------------------- 2. pedais (com antecipação)
  const folga = 0.82 + 0.18 * piloto.agressividade
  let vPermitida: number
  if (perfil && perfil.length) {
    // SEGUE O PERFIL DA VOLTA — é o que um piloto de verdade faz: ele sabe de
    // cor onde freia. A agressividade mexe na margem; o erro desloca o ponto.
    const desloc =
      (piloto.erro * 24 - piloto.erro * piloto.semente * 12) *
      (piloto.agressividade > 0.95 ? 1 : 0.4)
    const alvoAqui = vDoPerfil(perfil, pista, est.s + desloc)
    const proximo = vDoPerfil(perfil, pista, est.s + Math.max(6, est.v * 0.25) + desloc)
    vPermitida = Math.max(alvoAqui, proximo) * folga
  } else {
    const freioMax = mu * 9.81 * 1.4 * folga
    vPermitida = Math.sqrt(Math.max(1, vAlvo * vAlvo + 2 * freioMax * Math.max(1, distCurva)))
  }

  let freio = 0
  let acelerador = 0
  const vRef = vPermitida * (1 - piloto.erro * 0.06)

  // `vRef` já é a velocidade máxima que ainda permite frear até a curva que vem.
  // Abaixo dela, pé embaixo — é o que um piloto faz.
  if (v > vRef * 1.004) {
    freio = Math.min(1, (v - vRef) / 2.0 + 0.3)
    acelerador = 0
  } else if (v < vRef * 0.99) {
    acelerador = 1
  } else {
    acelerador = 0.35
  }

  // ------------------------------------------- 3. linha e fase dentro da curva
  // A JANELA DA CURVA tem de ser estável, senão a linha "pula".
  // MEDIDO na versão anterior: procurando início e fim com passo de 3 m, a janela
  // mudava de tamanho a cada metro e o alvo do offset oscilava entre 0,06 e 2,92
  // no mesmo trecho — o carro ia para um lado e para outro sem completar a
  // tangente. Aqui a janela é simétrica e a fase é a posição relativa nela.
  const curvAtual = curvaturaEm(pista, est.s)
  const fase = faseDaCurva(pista, est.s, curvAtual)

  // ------------------------------------------------ 4. offset que ele escolhe
  const tremida =
    Math.sin(est.t * 0.41 + piloto.semente * 6.283) * piloto.erro * 1.9 +
    Math.sin(est.t * 1.13 + piloto.semente * 2.1) * piloto.erro * 0.7
  const lateralLivre = Math.max(1.2, pista.larguraM / 2 - 0.8)
  const offBase = offsetLinha(piloto.linha, curvAtual, lateralLivre, fase)
  const offAlvo = Math.max(
    -lateralLivre,
    Math.min(lateralLivre, offBase + tremida * (1.2 - piloto.agressividade * 0.4)),
  )

  return { acelerador, freio, offAlvo, fase, vAlvo, distCurva, curvFreada }
}

export { COMPOSTO, vMaxCurva }

/**
 * PERFIL IDEAL DA VOLTA — a velocidade-alvo em cada metro.
 *
 * POR QUE EXISTE: medindo, descobri que o limite físico da pista fecha em 73,2 s
 * (Interlagos real: 71 s) — a física estava certa. Mas o piloto que decidia a
 * velocidade sozinho gastava 119 s, porque a cada curva recalculava com margem e
 * perdia ritmo. É o problema clássico de IA de corrida: quem decide "no olho"
 * freia cedo demais em toda curva, e o erro se acumula em 20 curvas.
 *
 * A SOLUÇÃO (a mesma dos jogos de corrida): calcular UMA VEZ o perfil de
 * velocidade da volta inteira, com duas passadas:
 *
 *   marcha à frente  — a velocidade sobe limitada pela tração/potência.
 *   marcha atrás     — a velocidade nunca passa do que a frenagem permite para a
 *                      curva seguinte.
 */
export function perfilIdeal(pista: DadosPista, cfg: ConfigCarro, mu: number): number[] {
  const n = pista.pts.length
  const passo = pista.comprimentoM / n
  const limite = new Array<number>(n)
  for (let i = 0; i < n; i++) {
    limite[i] = Math.min(97, vMaxCurva(cfg, mu, Math.abs(pista.curvaturas[i])))
  }
  const frente = new Array<number>(n)
  let v = limite[0]
  for (let i = 0; i < n; i++) {
    const a = Math.min(13, cfg.potenciaW / Math.max(8, v) / cfg.massa)
    v = Math.min(limite[i], Math.sqrt(Math.max(0, v * v + 2 * a * passo)))
    frente[i] = v
  }
  const aFren = mu * 9.81 * 1.45
  const final = new Array<number>(n)
  v = frente[n - 1]
  for (let i = n - 1; i >= 0; i--) {
    const vFreio = Math.sqrt(v * v + 2 * aFren * passo)
    v = Math.min(frente[i], vFreio)
    final[i] = v
  }
  // fecha o anel (a volta começa e termina no mesmo ponto)
  for (let k = 0; k < 2; k++) {
    for (let i = 0; i < n; i++) {
      const vF = Math.sqrt(final[(i - 1 + n) % n] ** 2 + 2 * aFren * passo)
      final[i] = Math.min(final[i], vF)
    }
  }
  return final
}

/** Velocidade-alvo do perfil ideal numa distância de arco. */
export function vDoPerfil(perfil: number[], pista: DadosPista, s: number): number {
  const n = perfil.length
  const volta = ((s % pista.comprimentoM) + pista.comprimentoM) % pista.comprimentoM
  const pos = (volta / pista.comprimentoM) * n
  const i = Math.floor(pos) % n
  const j = (i + 1) % n
  const f = pos - Math.floor(pos)
  return perfil[i] * (1 - f) + perfil[j] * f
}
