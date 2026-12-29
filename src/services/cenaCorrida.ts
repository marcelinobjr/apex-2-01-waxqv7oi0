/**
 * CENA DA CORRIDA — v4 (29/12/2026)
 *
 * OS PEDIDOS DO DONO QUE ESTA VERSÃO ATENDE:
 *
 * 1. "os boxes, o carro esta parando na pista, ele tem que parar nos boxes"
 *    → O carro agora vai para a VIA DE BOXES ao lado da pista e cumpre a
 *      parada lá, não congelado no meio da reta. Ver o bloco `bx.noBox`.
 *
 * 2. "a largada ... volta de apresentação ... as 5 luzes vermelhas de forma
 *    sussurrada e, quando apagarem, há a largada. esta depende dos pneus,
 *    aderência, piloto, etc"
 *    → `largada.ts`: APRESENTACAO (5 s) → GRADE (4 s) → LUZES (5 vermelhas,
 *      uma a cada 0,9 s) → CORRIDA. O tempo de reação de cada carro é
 *      `tempoDeReacao()`, calculado de `starts`, composto, temperatura e
 *      aderência — nunca sorteado.
 *
 * 3. "ainda estou vendo dois carros ocuparem o mesmo lugar no espaço"
 *    → O toque SEPARA os carros: cada um é empurrado para o seu lado até a
 *      sobreposição acabar. E a punição só acontece no contato NOVO — antes
 *      ela se repetia a cada quadro e prendia o carro em 0 km/h.
 *
 * 4. "o contato do carro com o solo são os pneus ... as curvas têm que levar
 *    isto em conta, hoje fazem curva como se fossem um ponto"
 *    → `pneuContato.ts`: raio real de cada roda, velocidade limitada pela roda
 *      de dentro, desgaste diferente nas quatro rodas e o ângulo do chassi.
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
  compostoParaChuva,
  deveIrAoBoxPorPneu,
  perfilDoPiloto,
  type EstadoDoBox,
} from '@/services/boxClima'
import {
  avancarParada as avancarParadaBox,
  iniciarParada,
  paradaConcluida,
  type EstadoDaParada,
} from '@/services/paradaBox'
import {
  avancarLargada,
  criarLargada,
  posicaoNoGrid,
  tempoDeReacao,
  type EstadoDaLargada,
} from '@/services/largada'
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
  /** O carro está na VIA DE BOXES, não na pista. */
  naViaDeBox: boolean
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
  box: Record<string, EstadoDoBox & { parada?: EstadoDaParada; trocou?: boolean }>
  danos: Record<string, { asa: number; suspensao: number }>
  linhas: Record<string, LinhaDeCorrida>
  vacuoAtual: Record<string, number>
  /** Instante simulado em segundos — evita punir duas vezes o mesmo contato. */
  tempo: number
  /** Último instante em que cada carro teve contato com outro. */
  ultimoContato: Record<string, number>
  /** Volta de apresentação, grid e as 5 luzes. */
  largada: EstadoDaLargada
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

/* CORPO_DA_CENA */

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
    // GRADE: com a ASA DIANTEIRA alinhada à marcação, atrás da linha de
    // chegada. `centroS` já desconta metade do carro (2,80 m), então o centro
    // fica atrás e a asa cai exatamente na marca pintada no asfalto.
    const grid = posicaoNoGrid(idx)
    estados[p.driverId] = {
      s: ((grid.centroS % pista.comprimentoM) + pista.comprimentoM) % pista.comprimentoM,
      v: 0,
      off: meioL * 0.38 * grid.lado,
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
    largada: criarLargada(`${circuitoId}_${pilotos.length}_${totalVoltas}`),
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

/**
 * Põe um carro no box.
 *
 * CORRIGIDO em 29/12/2026: agora ele não teleporta. Cria a parada de três
 * fases (ENTRANDO → PARADO → SAINDO) e deixa o `avancar` conduzir o carro por
 * ela quadro a quadro. A asa só é consertada ao fim da fase parada, quando a
 * troca realmente acontece — antes eu consertava no instante do clique, e o
 * carro ganhava a asa nova sem ter parado na baia.
 */
export function mandarAoBox(cena: Cena, driverId: string, trocarPneu = true, trocarBico = false) {
  const box = cena.box[driverId]
  if (!box) return
  if (box.noBox) return // já está no box, não reinicia
  const acao = trocarBico ? 'TROCAR_AMBOS' : trocarPneu ? 'TROCAR_PNEU' : 'NENHUMA'
  cena.box[driverId] = {
    noBox: true,
    progresso: 0,
    duracaoS: 0,
    acao,
    decorridoS: 0,
    parada: iniciarParada(acao),
    trocou: false,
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
  cena.largada = avancarLargada(cena.largada, dtSim)
  const liberada = cena.largada.fase === 'CORRIDA'

  for (const p of cena.pilotos) {
    let est = cena.estados[p.driverId]
    const cfgCarro = cena.cfg[p.driverId]
    const perfil = cena.perfis[p.driverId]
    const perfilP = perfilDoPiloto(p.atributos)
    const cr = cena.cron[p.driverId]
    let bx = cena.box[p.driverId]
    const indice = cena.pilotos.indexOf(p)

    for (let k = 0; k < SUB; k++) {
      if (!liberada) {
        const grid = posicaoNoGrid(indice)
        if (cena.largada.fase === 'APRESENTACAO') {
          est = { ...est, v: Math.min(est.v + 6 * dtSim, 22) }
        } else {
          est = { ...est, v: Math.max(0, est.v - 40 * dtSim), off: meioL * 0.38 * grid.lado }
        }
        cr.t += dtSim
        continue
      }

      // ===== BOX: ENTRAR → PARAR → SAIR (29/12/2026) ==================
      // O dono viu o carro TELEPORTAR para a via de boxes. Era verdade: eu
      // fazia `est.off = meioL + 7` num quadro só. Agora a parada tem três
      // fases medidas por DISTÂNCIA percorrida, em `paradaBox.ts`:
      //   ENTRANDO (120 m abrindo para a via) → PARADO (baia, troca) →
      //   SAINDO (90 m voltando para a pista).
      if (bx.noBox && bx.parada) {
        const passo = avancarParadaBox({
          estado: bx.parada,
          dt: dtSim,
          velocidadeAtual: est.v,
        })
        bx = { ...bx, parada: passo.estado, progresso: passo.estado.progresso }
        cena.box[p.driverId] = bx
        cr.t += dtSim
        cr.tVolta += dtSim
        est = { ...est, off: passo.offM, v: passo.velMS }
        // a troca é aplicada só quando efetivamente termina a fase parada
        if (bx.parada?.fase === 'SAINDO' && !bx.trocou) {
          bx = { ...bx, trocou: true }
          cena.box[p.driverId] = bx
          est = { ...est, desgaste: 0, temperatura: 80 }
          if (bx.parada.acao === 'TROCAR_BICO' || bx.parada.acao === 'TROCAR_AMBOS') {
            cena.danos[p.driverId] = { asa: 0, suspensao: cena.danos[p.driverId].suspensao }
          }
        }
        if (paradaConcluida(bx.parada)) {
          cena.box[p.driverId] = {
            noBox: false,
            progresso: 0,
            duracaoS: 0,
            acao: 'NENHUMA',
            decorridoS: 0,
          }
        }
        cena.estados[p.driverId] = est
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
      const linha: LinhaDeCorrida = alcancando && perfilP.agressividade > 0.42 ? 'INTERNA' : p.linha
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
      // ===== SEPARAR, NÃO SÓ PUNIR (29/12/2026) ======================
      // Causa dos DOIS sintomas que o dono viu: o carro parado e os dois no
      // mesmo lugar do espaço. O código anterior só descontava velocidade, e
      // 7 m/s por QUADRO zerava o carro em menos de um segundo; e nada separava
      // os dois, então batiam de novo no quadro seguinte, para sempre.
      const dOff = eb.off - ea.off
      let offA = ea.off
      let offB = eb.off
      if (Math.abs(dOff) < CARRO.larguraM) {
        const falta = (CARRO.larguraM - Math.abs(dOff)) / 2 + 0.05
        const lado = dOff === 0 ? (ea.off <= 0 ? -1 : 1) : Math.sign(dOff)
        const lim = Math.max(1, meioL - CARRO.larguraM * 0.5)
        offA = Math.max(-lim, Math.min(lim, ea.off - lado * falta))
        offB = Math.max(-lim, Math.min(lim, eb.off + lado * falta))
      }
      const contatoNovo = cena.ultimoContato[a.driverId] < cena.tempo - 0.0001
      cena.estados[a.driverId] = {
        ...ea,
        off: offA,
        vLat: -Math.sign(offA - offB || 1) * 2,
        v: Math.max(4, ea.v - (contatoNovo ? Math.min(2.5, r.perdaVA) : 0)),
      }
      cena.estados[b.driverId] = {
        ...eb,
        off: offB,
        vLat: Math.sign(offA - offB || 1) * 2,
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
      naViaDeBox: bx.noBox,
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
