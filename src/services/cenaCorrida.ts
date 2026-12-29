/**
 * CENA DA CORRIDA — v2 (29/12/2026)
 *
 * O QUE ESTA VERSÃO ACRESCENTA, em cima dos pedidos do dono:
 *
 *   "vamos usar o carro da audi e o carro branco"
 *     → `livery` por carro: 'branco' usa o carro base dele, 'audi' usa o
 *       template da Audi. O desenho está em `PistaFisica`.
 *
 *   "quero uma miniatura do traçado pra saber onde estamos (os dois carros somente)"
 *     → `fronteira()` e `pontoRelativo()`: o mini-mapa usa estas duas.
 *
 *   "o asfalto esta deslocado"
 *     → MEDIDO e corrigido no componente: a fita da pista somava a largura para
 *       o lado errado quando o offset era negativo
 *       (`offset + (largura if offset >= 0 else -largura)`), então
 *       `fita(-7.5, 15)` ia de −7,5 a −22,5 em vez de −7,5 a +7,5 — a pista
 *       inteira era desenhada 15 m ao lado do traçado.
 *
 *   "insere no sistema os parâmetros do jogo"
 *     → `parametrosDoJogo.ts`: desgaste por km do composto, gestão de pneu e
 *       consistência do piloto, curva de potência da PU, aquaplanagem.
 *
 *   "box com troca de pneus, troca de bico e chuvas"
 *     → `boxClima.ts` + estado de parada por carro + condição de chuva que muda
 *       a aderência em tempo real.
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
import {
  aderenciaDoComposto,
  desgasteDoPasso,
  penalidadePorDesgaste,
  CHUVA_DO_JOGO,
  type AtributosDoPiloto,
  type CondicaoDeChuva,
} from '@/services/parametrosDoJogo'
import {
  avancarParada,
  compostoParaChuva,
  deveIrAoBoxPorPneu,
  perfilDoPiloto,
  type EstadoDoBox,
} from '@/services/boxClima'

/** Qual arte de carro usar. */
export type Livery = 'branco' | 'audi' | 'equipe'

export interface PilotoDaCena {
  driverId: string
  sigla: string
  nome: string
  cor: string
  livery: Livery
  composto: Composto
  linha: Linha
  atributos: AtributosDoPiloto
  gapS: number
}

export interface CarroDesenhado {
  driverId: string
  sigla: string
  nome: string
  cor: string
  livery: Livery
  composto: Composto
  x: number
  y: number
  angulo: number
  velKmh: number
  /** Desgaste do pneu em % (0..100) — escala do modelo canônico. */
  desgastePct: number
  temperaturaPneuC: number
  /** Mu efetivo agora, para a HUD mostrar o que a aderência está fazendo. */
  mu: number
  aquaplanando: boolean
  escorregamento: number
  rodando: boolean
  saindoDeFrente: boolean
  naZebra: boolean
  foraDaPista: boolean
  noBox: boolean
  progressoBox: number
  acaoBox: EstadoDoBox['acao']
  /** Asa dianteira: 100 = inteira, 0 = destruída. */
  asaDianteiraPct: number
  voltas: number
  tempoVolta: number
  melhorVolta: number
  /** Posição em pista, derivada do progresso (1 = na frente). */
  posicao: number
}

export interface Cena {
  pista: DadosPista
  circuitoId: string
  pilotos: PilotoDaCena[]
  estados: Record<string, EstadoDoCarro>
  cfg: Record<string, ConfigCarro>
  perfis: Record<string, number[]>
  cron: Record<
    string,
    { t: number; tVolta: number; melhor: number; voltas: number; totalM: number }
  >
  box: Record<string, EstadoDoBox>
  clima: CondicaoDeChuva
  totalVoltas: number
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

/** Monta a cena. */
export function montarCena(
  pista: DadosPista,
  circuitoId: string,
  pilotos: PilotoDaCena[],
  totalVoltas = 71,
  clima: CondicaoDeChuva = 'SECO',
): Cena {
  const estados: Record<string, EstadoDoCarro> = {}
  const cfg: Record<string, ConfigCarro> = {}
  const perfis: Record<string, number[]> = {}
  const cron: Cena['cron'] = {}
  const box: Record<string, EstadoDoBox> = {}
  const agua = CHUVA_DO_JOGO[clima].agua

  pilotos.forEach((p, idx) => {
    const composto: Composto =
      agua > 0.1
        ? p.composto === 'WET' || p.composto === 'INTERMEDIATE'
          ? p.composto
          : compostoParaChuva(agua)
        : p.composto
    cfg[p.driverId] = configPadrao(composto)
    perfis[p.driverId] = perfilIdeal(pista, cfg[p.driverId], cfg[p.driverId].muBase)
    const atrasM = Math.max(0, p.gapS) * 27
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
    box[p.driverId] = {
      noBox: false,
      progresso: 0,
      duracaoS: 0,
      acao: 'NENHUMA',
      decorridoS: 0,
    }
  })

  return { pista, circuitoId, pilotos, estados, cfg, perfis, cron, box, clima, totalVoltas }
}

/** Muda a condição de chuva em tempo real. */
export function mudarClima(cena: Cena, clima: CondicaoDeChuva): void {
  cena.clima = clima
}

/** Põe um carro no box agora. */
export function mandarAoBox(cena: Cena, driverId: string, trocarPneu = true, trocarBico = false) {
  const box = cena.box[driverId]
  if (!box) return
  cena.box[driverId] = {
    noBox: true,
    progresso: 0,
    duracaoS: 0,
    acao: trocarBico ? 'TROCAR_AMBOS' : trocarPneu ? 'TROCAR_PNEU' : 'NENHUMA',
    decorridoS: 0,
  }
}

/** Avança a cena e devolve os carros prontos para desenhar. */
export function avancar(cena: Cena, dtReal: number, velocidadeTela: number): CarroDesenhado[] {
  const pista = cena.pista
  const SUB = 3
  const dtSim = Math.max(0.002, Math.min(0.05, (dtReal * velocidadeTela) / SUB))
  const chuva = cena.clima !== 'SECO'
  const agua = CHUVA_DO_JOGO[cena.clima].agua
  const aderenciaPista = CHUVA_DO_JOGO[cena.clima].aderenciaPista
  const ctxBase: Omit<Contexto, 'dt'> = { aderenciaPista, temperaturaAr: 22, chuva }

  for (const p of cena.pilotos) {
    let est = cena.estados[p.driverId]
    const cfgCarro = cena.cfg[p.driverId]
    const perfil = cena.perfis[p.driverId]
    const perfilP = perfilDoPiloto(p.atributos)
    const cr = cena.cron[p.driverId]
    let bx = cena.box[p.driverId]

    for (let k = 0; k < SUB; k++) {
      // ---- box: parado, o carro não anda e a parada avança ----
      if (bx.noBox) {
        bx = avancarParada({ box: bx, dt: dtSim, trocarBico: bx.acao === 'TROCAR_AMBOS' })
        cena.box[p.driverId] = bx
        cr.t += dtSim
        cr.tVolta += dtSim
        if (!bx.noBox) {
          est = { ...est, desgaste: 0, temperatura: 80 }
          cena.estados[p.driverId] = est
        }
        continue
      }

      const antecipa = Math.max(18, Math.min(55, est.v * 1.3))
      const sAlvo = est.s + antecipa
      const curvAlvo = curvaturaEm(pista, sAlvo)
      const fase = faseDaCurva(pista, sAlvo, curvAlvo)

      const semente = (p.atributos.consistency ?? 70) * 0.01
      const tremida =
        Math.sin(est.t * 0.41 + semente) * perfilP.erro * 3 +
        Math.sin(est.t * 1.13) * perfilP.erro * 1.1
      const lateralLivre = Math.max(1.4, pista.larguraM / 2 - 0.35)
      const alvoLinha = offsetLinha(p.linha, curvAlvo, lateralLivre * 0.62, fase)
      const offAlvo = Math.max(
        -lateralLivre,
        Math.min(lateralLivre, alvoLinha + tremida * (1.2 - perfilP.agressividade * 0.4)),
      )

      // ---- velocidade: perfil da volta, descontada a penalidade do pneu ----
      const pena = penalidadePorDesgaste(est.desgaste * 100)
      const folga = 0.86 + 0.14 * perfilP.agressividade
      const alvo =
        Math.max(
          vDoPerfil(perfil, pista, est.s),
          vDoPerfil(perfil, pista, est.s + Math.max(6, est.v * 0.3)),
        ) *
        folga *
        (1 - Math.min(0.12, pena / 25))

      let acelerador = 0
      let freio = 0
      if (est.v > alvo * 1.004) freio = Math.min(1, (est.v - alvo) / 2 + 0.3)
      else if (est.v < alvo * 0.99) acelerador = 1
      else acelerador = 0.35
      if (est.usoPneu > 1.02) acelerador = Math.min(acelerador, 0.2)

      est = passo(
        est,
        cfgCarro,
        pista,
        { dt: dtSim, ...ctxBase },
        { acelerador, freio, offAlvo, faseCurva: fase },
      )
      est.i = amostraEm(pista, est.s)

      // ---- desgaste pelo MODELO DO JOGO (por km, composto, gestão) ----
      const demanda = Math.min(1, Math.abs(curvaturaEm(pista, est.s)) * 55)
      const desgastePp = desgasteDoPasso({
        composto: cfgCarro.composto,
        metrosRodados: est.v * dtSim,
        circuitoId: cena.circuitoId,
        demandaLateral: demanda,
        demandaFreioTracao: freio > 0.1 ? 1 : 0.35,
        gestaoPneu: perfilP.gestaoPneu,
        agressividade: perfilP.agressividade,
      })
      est = { ...est, desgaste: Math.min(1, est.desgaste + desgastePp / 100) }

      cr.t += dtSim
      cr.tVolta += dtSim
      cr.totalM += est.v * dtSim
      if (est.voltas > cr.voltas) {
        cr.voltas = est.voltas
        if (cr.melhor === 0 || cr.tVolta < cr.melhor) cr.melhor = cr.tVolta
        cr.tVolta = 0

        // ---- decisão de box ao fechar a volta ----
        const restantes = Math.max(1, cena.totalVoltas - cr.voltas)
        const penaAgora = penalidadePorDesgaste(est.desgaste * 100)
        if (
          deveIrAoBoxPorPneu({
            desgastePct: est.desgaste * 100,
            voltasRestantes: restantes,
            penalidadeAgoraS: penaAgora,
          })
        ) {
          mandarAoBox(cena, p.driverId, true, false)
        }
      }
    }

    // ESTA LINHA É O QUE FAZ O CARRO ANDAR. Sem salvar o estado de volta na
    // cena, cada quadro recomeça do zero: a velocidade nunca sobe e o carro
    // fica em 0 km/h para sempre, com o botão em "Pausar". Ela foi apagada por
    // acidente quando removi um bloco morto, e foi a causa do congelamento de
    // 29/12 — não o laço de animação.
    cena.estados[p.driverId] = est
  }

  // posição em pista pelo progresso total (voltas completas + metros da atual)
  const progressos = cena.pilotos.map((p) => ({
    id: p.driverId,
    v: cena.cron[p.driverId].voltas * cena.pista.comprimentoM + cena.estados[p.driverId].s,
  }))
  const ordenado = [...progressos].sort((a, b) => b.v - a.v)

  return cena.pilotos.map((p) => {
    const est = cena.estados[p.driverId]
    const cfgCarro = cena.cfg[p.driverId]
    const cr = cena.cron[p.driverId]
    const bx = cena.box[p.driverId]
    const pt = pontoEm(cena.pista, est.s)
    const muInfo = aderenciaDoComposto({
      composto: cfgCarro.composto,
      desgastePct: est.desgaste * 100,
      agua,
      temperaturaPneuC: est.temperatura,
    })
    return {
      driverId: p.driverId,
      sigla: p.sigla,
      nome: p.nome,
      cor: p.cor,
      livery: p.livery,
      composto: cfgCarro.composto,
      x: pt.x + pt.nx * est.off,
      y: pt.y + pt.ny * est.off,
      angulo: Math.atan2(pt.ty, pt.tx) + est.guinada,
      velKmh: est.v * 3.6,
      desgastePct: est.desgaste * 100,
      temperaturaPneuC: est.temperatura,
      mu: muInfo.mu,
      aquaplanando: muInfo.aquaplanando,
      escorregamento: est.escorregamento,
      rodando: est.rodando,
      saindoDeFrente: est.saindoDeFrente,
      naZebra: est.naZebra,
      foraDaPista: est.foraDaPista,
      noBox: bx.noBox,
      progressoBox: bx.progresso,
      acaoBox: bx.acao,
      asaDianteiraPct: 100,
      voltas: cr.voltas,
      tempoVolta: cr.tVolta,
      melhorVolta: cr.melhor,
      posicao: ordenado.findIndex((o) => o.id === p.driverId) + 1,
    }
  })
}

/** Fronteira do traçado — o mini-mapa usa isto para caber o desenho. */
export function fronteira(pista: DadosPista) {
  const xs = pista.pts.map((p) => p[0])
  const ys = pista.pts.map((p) => p[1])
  return {
    minX: Math.min(...xs),
    maxX: Math.max(...xs),
    minY: Math.min(...ys),
    maxY: Math.max(...ys),
    larg: Math.max(...xs) - Math.min(...xs),
    alt: Math.max(...ys) - Math.min(...ys),
  }
}

/** Posição normalizada 0..1 dentro da fronteira — para o mini-mapa. */
export function pontoRelativo(pista: DadosPista, x: number, y: number) {
  const f = fronteira(pista)
  return {
    u: (x - f.minX) / Math.max(1, f.larg),
    v: (y - f.minY) / Math.max(1, f.alt),
  }
}
