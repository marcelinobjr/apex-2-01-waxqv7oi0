/**
 * CENA DA CORRIDA (29/12/2026) — dois carros, física própria, em metros.
 *
 * PEDIDO DO DONO: "vamos começar com apenas dois carros da mesma equipe pra
 * facilitar, depois colocamos os outros. vamos pensar primeiro na fisica".
 *
 * Este módulo junta o traçado (em metros), a física do carro e o piloto virtual,
 * e devolve, a cada quadro, onde cada carro está NO MUNDO, para onde aponta, a
 * que velocidade vai e como está o pneu.
 *
 * A VOLTA É DE VERDADE: o tempo é o tempo simulado do carro, não um relógio de
 * parede. Se o piloto erra e sai largo, ele perde tempo — e o tempo dele muda.
 */

import {
  amostraEm,
  configPadrao,
  curvaturaEm,
  passo,
  pontoEm,
  type Composto,
  type ConfigCarro,
  type Contexto,
  type DadosPista,
  type EstadoDoCarro,
  type Linha,
} from '@/services/fisicaCarro'
import { faseDaCurva, offsetLinha, perfilIdeal, vDoPerfil } from '@/services/pilotoVirtual'

export interface PilotoDaCena {
  driverId: string
  sigla: string
  cor: string
  composto: Composto
  linha: Linha
  agressividade: number
  erro: number
  semente: number
  /** Gap inicial ao primeiro carro, em segundos. */
  gapS: number
}

export interface CarroDesenhado {
  driverId: string
  sigla: string
  cor: string
  composto: Composto
  x: number
  y: number
  /** Ângulo do carro no mundo (rad), já com a derrapagem. */
  angulo: number
  velKmh: number
  usoPneu: number
  desgaste: number
  temperaturaPneu: number
  escorregamento: number
  rodando: boolean
  saindoDeFrente: boolean
  naZebra: boolean
  foraDaPista: boolean
  voltas: number
  tempoVolta: number
  melhorVolta: number
  totalM: number
}

export interface Cena {
  pista: DadosPista
  pilotos: PilotoDaCena[]
  estados: Record<string, EstadoDoCarro>
  cfg: Record<string, ConfigCarro>
  perfis: Record<string, number[]>
  cron: Record<
    string,
    { t: number; tVolta: number; melhor: number; voltas: number; totalM: number }
  >
}

/** Suaviza o traçado (Catmull-Rom) e reamostra a cada 2 m. */
export function prepararPista(brutos: Array<[number, number]>, larguraM: number): DadosPista {
  const n = brutos.length
  const SUB = 12
  const catmull = (
    p0: [number, number],
    p1: [number, number],
    p2: [number, number],
    p3: [number, number],
    t: number,
  ): [number, number] => {
    const t2 = t * t
    const t3 = t2 * t
    return [
      0.5 *
        (2 * p1[0] +
          (-p0[0] + p2[0]) * t +
          (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
          (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
      0.5 *
        (2 * p1[1] +
          (-p0[1] + p2[1]) * t +
          (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
          (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
    ]
  }
  const densos: Array<[number, number]> = []
  for (let i = 0; i < n; i++) {
    const p0 = brutos[(i - 1 + n) % n]
    const p1 = brutos[i]
    const p2 = brutos[(i + 1) % n]
    const p3 = brutos[(i + 2) % n]
    for (let k = 0; k < SUB; k++) densos.push(catmull(p0, p1, p2, p3, k / SUB))
  }
  const acum: number[] = [0]
  for (let i = 1; i <= densos.length; i++) {
    const a = densos[i - 1]
    const b = densos[i % densos.length]
    acum.push(acum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]))
  }
  const total = acum[acum.length - 1]
  const m = Math.max(64, Math.round(total / 2))
  const pts: Array<[number, number]> = []
  let cursor = 0
  for (let k = 0; k < m; k++) {
    const alvo = (k / m) * total
    while (cursor < acum.length - 2 && acum[cursor + 1] < alvo) cursor++
    const a = densos[cursor]
    const b = densos[(cursor + 1) % densos.length]
    const seg = acum[cursor + 1] - acum[cursor] || 1
    const t = (alvo - acum[cursor]) / seg
    pts.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])
  }

  const N = pts.length
  const tangentes: Array<[number, number]> = []
  for (let i = 0; i < N; i++) {
    const a = pts[(i - 2 + N) % N]
    const b = pts[(i + 2) % N]
    const dx = b[0] - a[0]
    const dy = b[1] - a[1]
    const L = Math.hypot(dx, dy) || 1
    tangentes.push([dx / L, dy / L])
  }
  const normais: Array<[number, number]> = tangentes.map(([tx, ty]) => [-ty, tx])
  const s: number[] = [0]
  for (let i = 1; i <= N; i++) {
    const a = pts[i - 1]
    const b = pts[i % N]
    s.push(s[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]))
  }
  const comprimentoM = s[N]
  const curvaturas: number[] = new Array(N).fill(0)
  const JAN = 3
  for (let i = 0; i < N; i++) {
    const a = tangentes[(i - JAN + N) % N]
    const b = tangentes[(i + JAN) % N]
    const cross = a[0] * b[1] - a[1] * b[0]
    const dot = a[0] * b[0] + a[1] * b[1]
    const dTheta = Math.atan2(cross, dot)
    const ds = s[Math.min(N, i + JAN)] - s[(i - JAN + N) % N]
    curvaturas[i] = dTheta / (ds > 0.5 ? ds : 2 * JAN * 2)
  }
  return {
    pts,
    normais,
    tangentes,
    curvaturas,
    comprimentoM,
    larguraM,
    s,
    passoM: comprimentoM / N,
  }
}

/** Monta a cena com os pilotos dados. */
export function montarCena(pista: DadosPista, pilotos: PilotoDaCena[]): Cena {
  const estados: Record<string, EstadoDoCarro> = {}
  const cfg: Record<string, ConfigCarro> = {}
  const perfis: Record<string, number[]> = {}
  const cron: Cena['cron'] = {}

  pilotos.forEach((p, idx) => {
    const c = configPadrao(p.composto)
    cfg[p.driverId] = c
    perfis[p.driverId] = perfilIdeal(pista, c, c.muBase)
    // largada: o segundo carro sai atrás, na distância equivalente ao gap
    const atrasM = Math.max(0, p.gapS) * 27 // ~97 km/h médio de largada
    estados[p.driverId] = {
      s: (pista.comprimentoM - (atrasM % pista.comprimentoM)) % pista.comprimentoM,
      v: 0,
      off: idx === 0 ? -2.4 : 2.4,
      vLat: 0,
      guinada: 0,
      yaw: 0,
      desgaste: 0,
      temperatura: 90,
      combustivel: 1,
      usoPneu: 0,
      escorregamento: 0,
      rodando: false,
      saindoDeFrente: false,
      saindoDeTras: false,
      naZebra: false,
      foraDaPista: false,
      t: 0,
      voltas: 0,
      i: 0,
    }
    cron[p.driverId] = { t: 0, tVolta: 0, melhor: 0, voltas: 0, totalM: 0 }
  })

  return { pista, pilotos, estados, cfg, perfis, cron }
}

/** Avança a cena e devolve os carros prontos para desenhar. */
export function avancar(cena: Cena, dtReal: number, velocidadeTela: number): CarroDesenhado[] {
  const pista = cena.pista
  const SUB = 3
  const dtSim = Math.max(0.002, Math.min(0.05, (dtReal * velocidadeTela) / SUB))
  const ctxBase: Omit<Contexto, 'dt'> = { aderenciaPista: 1, temperaturaAr: 26, chuva: false }

  const saida: CarroDesenhado[] = []

  for (const p of cena.pilotos) {
    let est = cena.estados[p.driverId]
    const cfgCarro = cena.cfg[p.driverId]
    const perfil = cena.perfis[p.driverId]

    for (let k = 0; k < SUB; k++) {
      // ONDE O CARRO VAI ESTAR, não onde ele está: a linha é uma coisa que se
      // prepara. MEDIDO: mirando a curvatura do ponto atual, o carro tinha
      // 0,38 m de offset quando o alvo era 1,49 m — ele "descobria" a curva em
      // cima dela. Antecipando ~1,3 s de viagem (o que um piloto olha à frente),
      // a tangente acontece de verdade.
      const antecipa = Math.max(18, Math.min(55, est.v * 1.3))
      const sAlvo = est.s + antecipa
      const curvAlvo = curvaturaEm(pista, sAlvo)
      const fase = faseDaCurva(pista, sAlvo, curvAlvo)

      const tremida =
        Math.sin(est.t * 0.41 + p.semente * 6.283) * p.erro * 1.9 +
        Math.sin(est.t * 1.13 + p.semente * 2.1) * p.erro * 0.7
      const lateralLivre = Math.max(1.4, pista.larguraM / 2 - 0.35)
      // MEDIDO: com o alvo indo até a borda (7,15 m) o carro passava a maior
      // parte do tempo fora da linha de corrida e rodava. A 62% ele encosta na
      // zebra sem sair da pista — que é o comportamento pedido.
      const alvoLinha = offsetLinha(p.linha, curvAlvo, lateralLivre * 0.62, fase)
      const offAlvo = Math.max(
        -lateralLivre,
        Math.min(lateralLivre, alvoLinha + tremida * (1.2 - p.agressividade * 0.4)),
      )

      // velocidade: segue o perfil da volta, com a margem do piloto
      const folga = 0.86 + 0.14 * p.agressividade
      const desloc = p.erro * 20
      const alvo =
        Math.max(
          vDoPerfil(perfil, pista, est.s + desloc),
          vDoPerfil(perfil, pista, est.s + Math.max(6, est.v * 0.3) + desloc),
        ) * folga

      let acelerador = 0
      let freio = 0
      if (est.v > alvo * 1.004) {
        freio = Math.min(1, (est.v - alvo) / 2 + 0.3)
      } else if (est.v < alvo * 0.99) {
        acelerador = 1
      } else {
        acelerador = 0.35
      }
      if (est.usoPneu > 1.02) acelerador = Math.min(acelerador, 0.2)

      const voltasAntes = est.voltas
      est = passo(
        est,
        cfgCarro,
        pista,
        { dt: dtSim, ...ctxBase },
        { acelerador, freio, offAlvo, faseCurva: fase },
      )
      est.i = amostraEm(pista, est.s)

      const cr = cena.cron[p.driverId]
      cr.t += dtSim
      cr.tVolta += dtSim
      cr.totalM += est.v * dtSim
      if (est.voltas > voltasAntes) {
        cr.voltas = est.voltas
        if (cr.melhor === 0 || cr.tVolta < cr.melhor) cr.melhor = cr.tVolta
        cr.tVolta = 0
      }
    }

    cena.estados[p.driverId] = est
    const cr = cena.cron[p.driverId]
    const pt = pontoEm(pista, est.s)
    saida.push({
      driverId: p.driverId,
      sigla: p.sigla,
      cor: p.cor,
      composto: p.composto,
      x: pt.x + pt.nx * est.off,
      y: pt.y + pt.ny * est.off,
      angulo: Math.atan2(pt.ty, pt.tx) + est.guinada,
      velKmh: est.v * 3.6,
      usoPneu: est.usoPneu,
      desgaste: est.desgaste,
      temperaturaPneu: est.temperatura,
      escorregamento: est.escorregamento,
      rodando: est.rodando,
      saindoDeFrente: est.saindoDeFrente,
      naZebra: est.naZebra,
      foraDaPista: est.foraDaPista,
      voltas: cr.voltas,
      tempoVolta: cr.tVolta,
      melhorVolta: cr.melhor,
      totalM: cr.totalM,
    })
  }

  return saida
}
