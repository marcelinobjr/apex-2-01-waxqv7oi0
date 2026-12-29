/**
 * CENA DA CORRIDA — v3 (29/12/2026): TRÊS LINHAS, VÁCUO E TOQUE.
 *
 * PEDIDO DO DONO:
 *   "a largura da pista tá muito estreita... dois corpos não podem ocupar o
 *    mesmo lugar no espaço. Se tem toque, te danifica o carro... tem que ter
 *    ultrapassagem. Tem que pegar vácuo no outro na reta, e aí tem aquelas três
 *    tipos de formas de fazer curva que eu mandei pra você, pro outro que você
 *    usou no 3D."
 *
 * 1. AS TRÊS LINHAS (`tracado.ts`): INTERNA / PADRAO / EXTERNA, como no 3D.
 * 2. VÁCUO: até 100 m alinhado, o de trás perde arrasto e alcança.
 * 3. TOQUE: colisão medida em metros; dano de asa, suspensão e velocidade.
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
} from '@/services/fisicaCarro'
import { faseDaCurva, perfilIdeal, vDoPerfil } from '@/services/pilotoVirtual'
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
import {
  CARRO,
  detectarToque,
  limitarPorProa,
  offsetDaLinha,
  vacuo,
  type LinhaDeCorrida,
} from '@/services/tracado'

export type Livery = 'branco' | 'audi' | 'equipe'

export interface PilotoDaCena {
  driverId: string
  sigla: string
  nome: string
  cor: string
  livery: Livery
  composto: Composto
  linha?: LinhaDeCorrida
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
  desgastePct: number
  temperaturaPneuC: number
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
  asaDianteiraPct: number
  vacuoPct: number
  linha: LinhaDeCorrida
  tocou: boolean
  voltas: number
  tempoVolta: number
  melhorVolta: number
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
  danos: Record<string, { asa: number; suspensao: number }>
  linhas: Record<string, LinhaDeCorrida>
  vacuoAtual: Record<string, number>
  /** Instante simulado em segundos. Serve para não punir duas vezes o mesmo
   *  contato: o toque só tira velocidade quando é NOVO. */
  tempo: number
  /** Último instante em que cada carro teve contato com outro. */
  ultimoContato: Record<string, number>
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
  const danos: Cena['danos'] = {}
  const linhas: Cena['linhas'] = {}
  const vacuoAtual: Cena['vacuoAtual'] = {}
  const ultimoContato: Cena['ultimoContato'] = {}
  const agua = CHUVA_DO_JOGO[clima].agua
  const meioL = pista.larguraM / 2

  pilotos.forEach((p, idx) => {
    const composto: Composto =
      agua > 0.1
        ? p.composto === 'WET' || p.composto === 'INTERMEDIATE'
          ? p.composto
          : compostoParaChuva(agua)
        : p.composto
    cfg[p.driverId] = configPadrao(composto)
    perfis[p.driverId] = perfilIdeal(pista, cfg[p.driverId], cfg[p.driverId].muBase)
    // GRADE LARGA: um de cada lado, para a primeira curva mostrar as linhas
    estados[p.driverId] = {
      s: 0,
      v: 0,
      off: idx % 2 === 0 ? -meioL * 0.45 : meioL * 0.45,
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
    danos[p.driverId] = { asa: 0, suspensao: 0 }
    linhas[p.driverId] = p.linha ?? 'PADRAO'
    vacuoAtual[p.driverId] = 0
    ultimoContato[p.driverId] = -999
  })

  return {
    pista,
    circuitoId,
    pilotos,
    estados,
    cfg,
    perfis,
    cron,
    box,
    danos,
    linhas,
    vacuoAtual,
    tempo: 0,
    ultimoContato,
    clima,
    totalVoltas,
  }
}

/** Muda a condição de chuva em tempo real. */
export function mudarClima(cena: Cena, clima: CondicaoDeChuva): void {
  cena.clima = clima
}

/** Põe um carro no box. Trocar o bico conserta a asa danificada. */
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
  if (trocarBico && cena.danos[driverId]) {
    cena.danos[driverId].asa = 0
  }
}

function progressoTotal(cena: Cena, driverId: string): number {
  return cena.cron[driverId].voltas * cena.pista.comprimentoM + cena.estados[driverId].s
}

/** Quem está à frente, e a quantos metros (só até 140 m). */
function carroDaFrente(cena: Cena, driverId: string): { id: string; metros: number } | null {
  const meu = progressoTotal(cena, driverId)
  let melhor: { id: string; metros: number } | null = null
  for (const outro of cena.pilotos) {
    if (outro.driverId === driverId) continue
    if (cena.box[outro.driverId].noBox) continue
    const volta = cena.pista.comprimentoM
    let d = progressoTotal(cena, outro.driverId) - meu
    d = ((d % volta) + volta) % volta
    if (d <= 0.5 || d > 140) continue
    if (!melhor || d < melhor.metros) melhor = { id: outro.driverId, metros: d }
  }
  return melhor
}

/* AVANCAR_MARCADOR */

/** Avança a cena e devolve os carros prontos para desenhar. */
export function avancar(cena: Cena, dtReal: number, velocidadeTela: number): CarroDesenhado[] {
  const pista = cena.pista
  const SUB = 3
  const dtSim = Math.max(0.002, Math.min(0.05, (dtReal * velocidadeTela) / SUB))
  const chuva = cena.clima !== 'SECO'
  const agua = CHUVA_DO_JOGO[cena.clima].agua
  const aderenciaPista = CHUVA_DO_JOGO[cena.clima].aderenciaPista
  const ctxBase: Omit<Contexto, 'dt'> = { aderenciaPista, temperaturaAr: 22, chuva }
  const meioL = pista.larguraM / 2
  cena.tempo += dtSim

  for (const p of cena.pilotos) {
    let est = cena.estados[p.driverId]
    const cfgCarro = cena.cfg[p.driverId]
    const perfil = cena.perfis[p.driverId]
    const perfilP = perfilDoPiloto(p.atributos)
    const cr = cena.cron[p.driverId]
    let bx = cena.box[p.driverId]

    for (let k = 0; k < SUB; k++) {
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

      // ============================== VÁCUO ================================
      const frente = carroDaFrente(cena, p.driverId)
      const vc = frente
        ? vacuo({
            sDeTras: est.s,
            sDaFrente: cena.estados[frente.id].s,
            offDeTras: est.off,
            offDaFrente: cena.estados[frente.id].off,
            comprimentoM: pista.comprimentoM,
            meiaLargura: meioL,
          })
        : 0
      cena.vacuoAtual[p.driverId] = vc

      // ========================= INTENÇÃO E LINHA ==========================
      const alcancando = frente != null && frente.metros < 60 && est.v > 8
      const linha: LinhaDeCorrida =
        alcancando && perfilP.agressividade > 0.42 ? 'INTERNA' : (p.linha ?? 'PADRAO')
      cena.linhas[p.driverId] = linha

      // ================= A LINHA DO 3D: fora → dentro → fora ===============
      const curvAqui = curvaturaEm(pista, est.s)
      const faseAqui = faseDaCurva(pista, est.s, curvAqui)
      const offsetBase = offsetDaLinha({
        curvatura: curvAqui,
        fase: faseAqui,
        meiaLargura: meioL,
        linha,
      })

      const semente = (p.atributos.consistency ?? 70) * 0.01
      const tremida =
        Math.sin(est.t * 0.41 + semente) * perfilP.erro * 1.4 +
        Math.sin(est.t * 1.13) * perfilP.erro * 0.5

      const limiteLateral = Math.max(1, meioL - CARRO.larguraM * 0.55)
      let offAlvo = Math.max(-limiteLateral, Math.min(limiteLateral, offsetBase + tremida))

      // ============= PROA TAMPADA: não atravessar o outro carro ============
      if (frente) {
        offAlvo = limitarPorProa({
          offPedido: offAlvo,
          offOutro: cena.estados[frente.id].off,
          dsOutro: cena.estados[frente.id].s - est.s,
          comprimentoM: pista.comprimentoM,
        })
        offAlvo = Math.max(-meioL, Math.min(meioL, offAlvo))
      }

      // ============================ VELOCIDADE =============================
      const pena = penalidadePorDesgaste(est.desgaste * 100)
      const folga = 0.9 + 0.1 * perfilP.agressividade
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

      // o vácuo reduz o ARRASTO — é assim que o de trás alcança
      const cfgComVacuo: ConfigCarro =
        vc > 0.02 ? { ...cfgCarro, arrastoK: cfgCarro.arrastoK * (1 - 0.5 * vc) } : cfgCarro

      est = passo(
        est,
        cfgComVacuo,
        pista,
        { dt: dtSim, ...ctxBase },
        { acelerador, freio, offAlvo, faseCurva: faseAqui },
      )
      est.i = amostraEm(pista, est.s)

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

    // SALVAR O ESTADO É O QUE FAZ O CARRO ANDAR.
    cena.estados[p.driverId] = est
  }

  // ==================== TOQUE: dois corpos, um lugar ========================
  const tocouAgora: Record<string, boolean> = {}
  const lista = cena.pilotos
  for (let i = 0; i < lista.length; i++) {
    for (let j = i + 1; j < lista.length; j++) {
      const a = lista[i]
      const b = lista[j]
      const ea = cena.estados[a.driverId]
      const eb = cena.estados[b.driverId]
      const r = detectarToque({
        a: { s: ea.s, off: ea.off, movendoParaDentro: ea.vLat * ea.off < 0 },
        b: { s: eb.s, off: eb.off, movendoParaDentro: eb.vLat * eb.off < 0 },
        comprimentoM: pista.comprimentoM,
      })
      if (!r.houve) continue

      const da = cena.danos[a.driverId]
      const db = cena.danos[b.driverId]
      if (!(da.asa > 0.02 || db.asa > 0.02)) {
        da.asa = Math.min(1, da.asa + r.danoAsaA)
        db.asa = Math.min(1, db.asa + r.danoAsaB)
        da.suspensao = Math.min(1, da.suspensao + r.danoSuspensaoA)
        db.suspensao = Math.min(1, db.suspensao + r.danoSuspensaoB)
      }
      // ===== SEPARAR EM VEZ DE SÓ PUNIR (29/12/2026) =====================
      // ISTO ERA A CAUSA DOS DOIS SINTOMAS: o carro parado e os dois no mesmo
      // lugar do espaço. O código anterior só descontava velocidade — 7 m/s por
      // QUADRO zerava o carro em menos de um segundo — e nada separava os dois,
      // então batiam de novo no quadro seguinte, para sempre.
      //
      // Agora o contato EMPURRA cada carro para o seu lado, resolvendo a
      // sobreposição na hora (é o que acaba com o fantasma), e a perda de
      // velocidade só acontece no contato NOVO.
      const dOff2 = eb.off - ea.off
      let offA = ea.off
      let offB = eb.off
      if (Math.abs(dOff2) < CARRO.larguraM) {
        const falta = (CARRO.larguraM - Math.abs(dOff2)) / 2 + 0.05
        const lado = dOff2 === 0 ? (ea.off <= 0 ? -1 : 1) : Math.sign(dOff2)
        const lim = Math.max(1, meioL - CARRO.larguraM * 0.5)
        offA = Math.max(-lim, Math.min(lim, ea.off - lado * falta))
        offB = Math.max(-lim, Math.min(lim, eb.off + lado * falta))
      }
      const contatoNovo = cena.ultimoContato[a.driverId] < cena.tempo - 0.0001
      cena.estados[a.driverId] = {
        ...ea,
        off: offA,
        v: Math.max(4, ea.v - (contatoNovo ? Math.min(2.5, r.perdaVA) : 0)),
      }
      cena.estados[b.driverId] = {
        ...eb,
        off: offB,
        v: Math.max(4, eb.v - (contatoNovo ? Math.min(2.5, r.perdaVB) : 0)),
      }
      cena.ultimoContato[a.driverId] = cena.tempo
      cena.ultimoContato[b.driverId] = cena.tempo
      tocouAgora[a.driverId] = true
      tocouAgora[b.driverId] = true
    }
  }
  const progressos = cena.pilotos.map((p) => ({
    id: p.driverId,
    v: progressoTotal(cena, p.driverId),
  }))
  const ordenado = [...progressos].sort((a, b) => b.v - a.v)

  return cena.pilotos.map((p) => {
    const est = cena.estados[p.driverId]
    const cfgCarro = cena.cfg[p.driverId]
    const cr = cena.cron[p.driverId]
    const bx = cena.box[p.driverId]
    const dano = cena.danos[p.driverId]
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
      asaDianteiraPct: Math.max(0, 100 - dano.asa * 100),
      vacuoPct: Math.round((cena.vacuoAtual[p.driverId] || 0) * 100),
      linha: cena.linhas[p.driverId],
      tocou: !!tocouAgora[p.driverId],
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
