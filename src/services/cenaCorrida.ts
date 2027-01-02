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
  DURACAO,
  posicaoNoGrid,
  pularApresentacao,
  sementeNumerica,
  tempoDeReacao,
  medirGrid,
  type EstadoDaLargada,
  type GridSnapshot,
} from '@/services/largada'
import { acharRetaDosBoxes, dentroDoTrecho, type TrechoDaVia } from '@/services/viaDeBoxes'
import { lateralDaLinhaIdeal } from '@/data/linhaIdealInterlagos'
import {
  baiaDaEquipe,
  limiteDaVia,
  montarPitLane,
  pontoNoArco,
  type PitLane,
} from '@/services/pitLane'
import {
  decidirTrajetoria,
  type EstadoComportamental,
  type Vizinho,
} from '@/services/trajetoriaIndividual'
import { Narrador, narrarBox, narrarDisputa, type EventoDeCorrida } from '@/services/narracao'
import {
  criarMemoriaDoNucleo,
  publicar as publicarSnapshot,
  type MemoriaDoNucleo,
  type SnapshotCorrida,
} from '@/services/nucleoCorrida'
import {
  curvaParaZiguezague,
  avancarVoltaDeFormacao,
  criarVoltaDeFormacao,
  bonusDeAderencia,
  zigzagDoPiloto,
  curvasDoTracado,
  type EstadoDaVoltaDeFormacao,
} from '@/services/voltaDeFormacao'
import {
  CARRO,
  detectarToque,
  limitarPorProa,
  offsetDaLinha,
  vacuo,
  type LinhaDeCorrida,
} from '@/services/tracado'
import { erroDeLinha, linhaDoPiloto } from '@/services/trajetoriaPiloto'
import {
  avancarSafetyCar,
  corridaLiberada,
  criarSafetyCar,
  modeloDoCircuito,
  podeAcelerar,
  posicaoNaFila,
  semSafetyCar,
  voltasDoIncidente,
  SC,
  type EstadoDoSafetyCar,
  type GravidadeDoIncidente,
} from '@/services/safetyCar'
/**
 * DYN-04C.3 §2.A — equipe estável para piloto sem `equipe` declarada.
 * Hash do driverId → faixa 11..33, excluindo a equipe do jogador.
 * Determinístico: mesma entrada, mesma vaga, sempre.
 */
function equipeDerivada(driverId: string, equipeDoJogador: number): number {
  let h = 0
  for (let i = 0; i < driverId.length; i++) h = (h * 31 + driverId.charCodeAt(i)) % 9973
  let equipe = 11 + (h % 23)
  if (equipe === equipeDoJogador) equipe = equipe === 33 ? 11 : equipe + 1
  return equipe
}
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
  aeroDownforce?: number
  mechanicalGrip?: number
  aeroEfficiency?: number
  /**
   * DYN-04C.2 §3.3 — número da equipe (11..33), que define a VAGA no pit lane.
   * Sem isto todos os carros paravam na vaga do jogador.
   */
  equipe?: number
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
  naViaDeBox: boolean
  faseBox?: EstadoDaParada['fase']
  voltas: number
  tempoVolta: number
  melhorVolta: number
  posicao: number
  gapLiderS: number
  offVisual?: number
}
export interface SafetyCarDesenhado {
  x: number
  y: number
  angulo: number
  modelo: string
  fase: EstadoDoSafetyCar['fase']
  voltasRestantes: number
  tempoS: number
  liberada: boolean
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
  box: Record<
    string,
    EstadoDoBox & {
      parada?: EstadoDaParada
      trocou?: boolean
      arcoM?: number
      naVia?: { x: number; y: number; angulo: number }
    }
  >
  danos: Record<string, { asa: number; suspensao: number }>
  linhas: Record<string, LinhaDeCorrida>
  vacuoAtual: Record<string, number>
  tempo: number
  ultimoContato: Record<string, number>
  largada: EstadoDaLargada
  via: TrechoDaVia
  pit: PitLane
  equipeDoJogador: number
  narrador: Narrador
  eventos: EventoDeCorrida[]
  clima: CondicaoDeChuva
  totalVoltas: number
  larguraGridM: number
  /**
   * DYN-UX01B — ÚLTIMA MEDIÇÃO DO GRID, feita no estado físico.
   *
   * `null` = ainda não medido. É o que a máquina da largada lê para decidir se
   * pode acender a primeira luz, e o que a faixa do semáforo mostra como
   * "POSICIONANDO x/22" em vez de fingir que não sabe.
   */
  grid?: GridSnapshot | null
  /** Qual lado da pista fica a pole, quando o circuito informa. */
  ladoDaPole: -1 | 1
  /** DYN-04B — memória do núcleo (passo, cruzamentos, snapshot anterior). */
  nucleo?: MemoriaDoNucleo
  /** DYN-04B — ÚLTIMO ESTADO OFICIAL publicado pelo núcleo. */
  oficial?: SnapshotCorrida | null
  relogioVisual?: { acumuladoS: number; passoM: number }
  visualAnterior?: Record<string, EstadoDoCarro>
  contatos?: Record<string, { ultimoT: number; danoAplicado: number }>
  largadaDe?: Record<
    string,
    { reacao: number; patinando: number; largouEm: number; largou: boolean }
  >
  instanteDaLargada?: number | null
  voltaFormacao?: EstadoDaVoltaDeFormacao
  zigzagDe?: Record<string, number>
  faseZigzag?: Record<string, number>
  curvasDoCircuito?: number
  safetyCar?: EstadoDoSafetyCar
  modeloSc?: string
  scForcado?: boolean
  distanciaEntradaBoxM?: number
  /** DYN-04C.2 — contador de ordem de entrada na via (chegou primeiro, sai primeiro). */
  ordemVia?: number
  /** DYN-04C.3 §2.D — limite da via DESTE circuito (km/h), do regulamento. */
  pitLaneKmh?: number
  /**
   * DYN-04C.3 §8 — DECISÃO DE TRAJETÓRIA por piloto, do último passo.
   * É intenção, não física: o estado físico continua em `estados[id].off`.
   * `offPretendido` existe para o diagnóstico do §9 comparar pedido x executado.
   */
  trajetoria?: Record<
    string,
    {
      estado: EstadoComportamental
      lado: -1 | 0 | 1
      passosComLado: number
      motivo: string
      offPretendido: number
      adversario?: string
      dsAdversarioM?: number
      dvAdversarioMS?: number
    }
  >
}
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
export function montarCena(
  pista: DadosPista,
  circuitoId: string,
  pilotos: PilotoDaCena[],
  totalVoltas = 71,
  clima: CondicaoDeChuva = 'SECO',
  equipeDoJogador = 11,
  ladoDaPole: -1 | 1 = -1,
): Cena {
  const estados: Record<string, EstadoDoCarro> = {}
  const cfg: Record<string, ConfigCarro> = {}
  const perfis: Record<string, number[]> = {}
  const cron: Cena['cron'] = {}
  const box: Cena['box'] = {}
  const danos: Cena['danos'] = {}
  const linhas: Cena['linhas'] = {}
  const vacuoAtual: Cena['vacuoAtual'] = {}
  const ultimoContato: Cena['ultimoContato'] = {}
  const agua = CHUVA_DO_JOGO[clima].agua
  const largadaDe: NonNullable<Cena['largadaDe']> = {}
  const zigzagDe: NonNullable<Cena['zigzagDe']> = {}
  const faseZigzag: NonNullable<Cena['faseZigzag']> = {}
  pilotos.forEach((p, idx) => {
    zigzagDe[p.driverId] = zigzagDoPiloto(p.atributos.starts)
    faseZigzag[p.driverId] = (idx / Math.max(1, pilotos.length)) * Math.PI * 2
  })
  pilotos.forEach((p, idx) => {
    const composto: Composto =
      agua > 0.1
        ? p.composto === 'WET' || p.composto === 'INTERMEDIATE'
          ? p.composto
          : compostoParaChuva(agua)
        : p.composto
    cfg[p.driverId] = configPadrao(composto)
    perfis[p.driverId] = perfilIdeal(pista, cfg[p.driverId], cfg[p.driverId].muBase)
    const vaga = posicaoNoGrid(idx, pista.larguraM, ladoDaPole)
    estados[p.driverId] = {
      s: ((vaga.centroS % pista.comprimentoM) + pista.comprimentoM) % pista.comprimentoM,
      v: 0,
      off: vaga.offM,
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
    largadaDe[p.driverId] = {
      reacao: tempoDeReacao({
        starts: p.atributos.starts ?? 70,
        composto,
        temperaturaPneuC: 90,
        temperaturaPistaC: 32,
        aderenciaPista: CHUVA_DO_JOGO[clima].aderenciaPista,
        semente: sementeNumerica(`${p.driverId}_${circuitoId}`),
      }),
      patinando: Math.max(0, Math.min(1, (70 - (p.atributos.starts ?? 70)) / 90)),
      largouEm: -1,
      largou: false,
    }
  })
  const via = acharRetaDosBoxes({
    s: pista.s,
    curvaturas: pista.curvaturas,
    comprimentoM: pista.comprimentoM,
  })
  const pit = montarPitLane({
    sEntrada: via.inicioS,
    comprimentoViaM: via.comprimentoM,
    comprimentoPistaM: pista.comprimentoM,
    minhaEquipe: equipeDoJogador,
    amostra: (metros) => {
      const p = pontoEm(pista, metros)
      return { x: p.x, y: p.y, nx: p.nx, ny: p.ny }
    },
  })
  const largada = criarLargada(`${circuitoId}_${pilotos.length}_${totalVoltas}`)
  const duracaoCorridaS = pista.comprimentoM / 55
  const voltaFormacao = criarVoltaDeFormacao(
    pista.comprimentoM,
    duracaoCorridaS,
    pilotos.map((p) => p.driverId),
  )
  largada.duracaoApresentacaoS = voltaFormacao.duracaoVoltaS
  return {
    largada,
    pista,
    circuitoId,
    pilotos,
    largadaDe,
    voltaFormacao,
    zigzagDe,
    faseZigzag,
    curvasDoCircuito: curvasDoTracado(pista.curvaturas),
    modeloSc: modeloDoCircuito(circuitoId),
    safetyCar: semSafetyCar(),
    scForcado: false,
    instanteDaLargada: null,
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
    via,
    pit,
    equipeDoJogador,
    pitLaneKmh: limiteDaVia(circuitoId),
    narrador: new Narrador(60),
    eventos: [],
    clima,
    totalVoltas,
    larguraGridM: pista.larguraM,
    ladoDaPole,
  }
}
export function mudarClima(cena: Cena, clima: CondicaoDeChuva): void {
  cena.clima = clima
}
export function pularVoltaDeApresentacao(cena: Cena): boolean {
  const novo = pularApresentacao(cena.largada)
  if (!novo) return false
  cena.largada = novo
  cena.pilotos.forEach((p, idx) => {
    const vaga = posicaoNoGrid(idx, cena.pista.larguraM)
    const s =
      ((vaga.centroS % cena.pista.comprimentoM) + cena.pista.comprimentoM) % cena.pista.comprimentoM
    cena.estados[p.driverId] = { ...cena.estados[p.driverId], s, v: 0, off: vaga.offM }
  })
  return true
}
export function acionarSafetyCar(
  cena: Cena,
  gravidade: GravidadeDoIncidente = 'GRAVE',
): EstadoDoSafetyCar | null {
  const atual = cena.safetyCar ?? semSafetyCar()
  if (atual.fase !== 'NENHUMA' && atual.fase !== 'GREEN') return null
  if (cena.largada.fase !== 'CORRIDA') return null
  let liderId: string | null = null
  let melhor = -Infinity
  for (const p of cena.pilotos) {
    if (cena.box[p.driverId]?.noBox) continue
    const prog = progressoTotal(cena, p.driverId)
    if (prog > melhor) {
      melhor = prog
      liderId = p.driverId
    }
  }
  if (!liderId) return null
  const sEntrada =
    ((cena.via.inicioS % cena.pista.comprimentoM) + cena.pista.comprimentoM) %
    cena.pista.comprimentoM
  const voltas = voltasDoIncidente(
    gravidade,
    Math.max(1, cena.totalVoltas - cena.cron[liderId].voltas),
  )
  const novo = criarSafetyCar({
    sEntrada,
    sLider: cena.estados[liderId].s,
    lider: liderId,
    voltas,
  })
  cena.safetyCar = novo
  cena.narrador.adicionar({
    volta: cena.cron[liderId].voltas + 1,
    t: cena.tempo,
    tipo: 'NEUTRALIZACAO',
    texto: `SAFETY CAR na pista — ${voltas} volta${voltas > 1 ? 's' : ''} de neutralização (${gravidade.toLowerCase().replace('_', ' ')}).`,
    autorId: liderId,
    autorNome: cena.pilotos.find((p) => p.driverId === liderId)?.nome || liderId,
  })
  return novo
}
export function forcarSafetyCar(cena: Cena): EstadoDoSafetyCar | null {
  return acionarSafetyCar(cena, 'GRAVE')
}
export function encerrarSafetyCar(cena: Cena): void {
  cena.safetyCar = semSafetyCar()
}
export function mandarAoBox(cena: Cena, driverId: string, trocarPneu = true, trocarBico = false) {
  const box = cena.box[driverId]
  if (!box) return
  if (box.noBox) return
  const acao = trocarBico ? 'TROCAR_AMBOS' : trocarPneu ? 'TROCAR_PNEU' : 'NENHUMA'
  cena.box[driverId] = {
    ...box,
    acao,
    trocou: false,
    parada: undefined,
    noBox: false,
  }
}
/**
 * PROGRESSO ESPORTIVO de um carro, em metros de corrida.
 *
 * RODADA 02F §3 — NA VIA DE BOXES O CARRO NÃO PROGREDIA.
 *
 * MEDIDO (Interlagos, d0): ao entrar na via, a posição caiu de **P2 para P20**
 * com o progresso CONGELADO em 17.021 m do começo ao fim. Causa: esta função
 * somava `voltas*comprimento + s`, e o `s` fica parado enquanto o carro percorre
 * os 600 m da via — ele andava 600 m e não ganhava nada por isso.
 *
 * Todo mundo que não parou passa à frente por construção, e não porque andou
 * mais.
 *
 * CORREÇÃO: na via, o progresso é `sSaida - (comprimentoVia - arco)`. O carro
 * entra em `sEntrada` e volta em `sSaida`; ao longo do percurso progride `arco`
 * metros no MESMO sentido da corrida. Assim quem percorre a via continua
 * avançando, e a perda de posição reflete só o tempo parado — que é o custo real.
 */
function progressoTotal(cena: Cena, driverId: string): number {
  const base = cena.cron[driverId].voltas * cena.pista.comprimentoM
  const bx = cena.box[driverId]
  if (bx?.naVia && typeof bx.arcoM === 'number') {
    const comprimentoVia = cena.pit.comprimentoM
    const falta = comprimentoVia - bx.arcoM
    return base + cena.pit.sSaida - falta
  }
  return base + cena.estados[driverId].s
}
function deltaLongitudinal(sAntes: number, sAgora: number, volta: number): number {
  let d = sAgora - sAntes
  if (d > volta / 2) d -= volta
  if (d < -volta / 2) d += volta
  return d
}
function interpolarAngulo(antes: number, agora: number, alpha: number): number {
  let d = agora - antes
  while (d > Math.PI) d -= Math.PI * 2
  while (d < -Math.PI) d += Math.PI * 2
  return antes + d * alpha
}
export function estadoVisual(
  cena: Cena,
  driverId: string,
): { s: number; off: number; guinada: number } {
  const agora = cena.estados[driverId]
  const antes = cena.visualAnterior?.[driverId]
  const volta = cena.pista.comprimentoM
  const bruto = cena.relogioVisual?.acumuladoS ?? 0
  const passo = Math.max(1e-6, cena.relogioVisual?.passoM ?? 0)
  const alpha = Math.max(0, Math.min(1, bruto / passo))
  if (!antes || !(alpha > 0) || !Number.isFinite(alpha) || antes.voltas !== agora.voltas) {
    return { s: agora.s, off: agora.off, guinada: agora.guinada }
  }
  const ds = deltaLongitudinal(antes.s, agora.s, volta)
  const sVisual = (((antes.s + ds * alpha) % volta) + volta) % volta
  return {
    s: sVisual,
    off: antes.off + (agora.off - antes.off) * alpha,
    guinada: interpolarAngulo(antes.guinada, agora.guinada, alpha),
  }
}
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
function resolverContatos(cena: Cena, meioL: number, tocouAgora: Record<string, boolean>): void {
  const lista = cena.pilotos
  const volta = cena.pista.comprimentoM
  cena.contatos ??= {}
  const MARGEM_LAT = 0.06
  const MARGEM_LONG = 0.1
  const EMPURRAO_MAX = 0.3
  const JANELA_CONTATO = 0.8
  const limiteOff = Math.max(0.8, meioL - CARRO.larguraM / 2)
  for (let i = 0; i < lista.length; i++) {
    for (let j = i + 1; j < lista.length; j++) {
      const a = lista[i]
      const b = lista[j]
      if (cena.box[a.driverId]?.naVia || cena.box[b.driverId]?.naVia) continue
      const ea = cena.estados[a.driverId]
      const eb = cena.estados[b.driverId]
      let ds = eb.s - ea.s
      ds = ((ds % volta) + volta) % volta
      if (ds > volta / 2) ds -= volta
      const dOff = eb.off - ea.off
      const sobrepLong = CARRO.comprimentoM + MARGEM_LONG - Math.abs(ds)
      const sobrepLat = CARRO.larguraM + MARGEM_LAT - Math.abs(dOff)
      const chave = [a.driverId, b.driverId].sort().join('|')
      if (sobrepLong <= 0 || sobrepLat <= 0) {
        const reg = cena.contatos[chave]
        if (reg && cena.tempo - reg.ultimoT > JANELA_CONTATO) delete cena.contatos[chave]
        continue
      }
      const registro = cena.contatos[chave]
      const contatoNovo = !registro || cena.tempo - registro.ultimoT > JANELA_CONTATO
      const sevLat = Math.min(1, sobrepLat / CARRO.larguraM)
      const sevLong = Math.min(1, sobrepLong / CARRO.comprimentoM)
      const severidade = (Math.max(sevLat, sevLong) + Math.min(sevLat, sevLong)) / 2
      const usarLateral = sobrepLat <= sobrepLong
      const offA = cena.estados[a.driverId].off
      const offB = cena.estados[b.driverId].off
      const sinalLat = dOff === 0 ? (offA <= 0 ? -1 : 1) : Math.sign(dOff)
      const pedidoLat = Math.min(EMPURRAO_MAX, sobrepLat / 2)
      const destinoA = offA - sinalLat * pedidoLat
      const destinoB = offB + sinalLat * pedidoLat
      const batNaBorda =
        Math.abs(Math.max(-limiteOff, Math.min(limiteOff, destinoA)) - destinoA) > 1e-9 ||
        Math.abs(Math.max(-limiteOff, Math.min(limiteOff, destinoB)) - destinoB) > 1e-9
      const lateralOk = sobrepLat <= sobrepLong && !batNaBorda
      if (lateralOk) {
        const passo = Math.min(EMPURRAO_MAX, sobrepLat / 2)
        const sinal = dOff === 0 ? (ea.off <= 0 ? -1 : 1) : Math.sign(dOff)
        const agoraA = cena.estados[a.driverId]
        const agoraB = cena.estados[b.driverId]
        cena.estados[a.driverId] = {
          ...agoraA,
          off: Math.max(-limiteOff, Math.min(limiteOff, agoraA.off - sinal * passo)),
          vLat: agoraA.vLat * 0.5,
        }
        cena.estados[b.driverId] = {
          ...agoraB,
          off: Math.max(-limiteOff, Math.min(limiteOff, agoraB.off + sinal * passo)),
          vLat: agoraB.vLat * 0.5,
        }
      } else {
        const passo = Math.min(EMPURRAO_MAX, sobrepLong / 2)
        const sinal = ds === 0 ? 1 : Math.sign(ds)
        const agoraA = cena.estados[a.driverId]
        const agoraB = cena.estados[b.driverId]
        cena.estados[a.driverId] = {
          ...agoraA,
          s: (agoraA.s - sinal * passo + volta) % volta,
        }
        cena.estados[b.driverId] = {
          ...agoraB,
          s: (agoraB.s + sinal * passo + volta) % volta,
        }
      }
      const atrasDe = ds > 0 ? a.driverId : b.driverId
      const naFrente = ds > 0 ? b.driverId : a.driverId
      const perdaBase = 0.15 + severidade * 2.2
      const perdaEfetiva = contatoNovo ? perdaBase * 1.4 : Math.min(0.08, perdaBase * 0.06)
      cena.estados[atrasDe] = {
        ...cena.estados[atrasDe],
        v: Math.max(0, cena.estados[atrasDe].v - perdaEfetiva),
      }
      cena.estados[naFrente] = {
        ...cena.estados[naFrente],
        v: Math.max(0, cena.estados[naFrente].v - perdaEfetiva * 0.25),
      }
      if (contatoNovo) {
        const r = detectarToque({
          a: { s: ea.s, off: ea.off, movendoParaDentro: ea.vLat * ea.off < 0 },
          b: { s: eb.s, off: eb.off, movendoParaDentro: eb.vLat * eb.off < 0 },
          comprimentoM: volta,
        })
        if (r.houve) {
          const da = cena.danos[a.driverId]
          const db = cena.danos[b.driverId]
          const escala = 0.35 + severidade * 0.65
          da.asa = Math.min(1, da.asa + r.danoAsaA * escala)
          db.asa = Math.min(1, db.asa + r.danoAsaB * escala)
          da.suspensao = Math.min(1, da.suspensao + r.danoSuspensaoA * escala)
          db.suspensao = Math.min(1, db.suspensao + r.danoSuspensaoB * escala)
        }
        cena.contatos[chave] = { ultimoT: cena.tempo, danoAplicado: severidade }
        cena.ultimoContato[a.driverId] = cena.tempo
        cena.ultimoContato[b.driverId] = cena.tempo
        tocouAgora[a.driverId] = true
        tocouAgora[b.driverId] = true
        cena.narrador.adicionar({
          volta: cena.cron[a.driverId].voltas + 1,
          t: cena.tempo,
          tipo: 'ERRO',
          texto: `Toque entre ${a.sigla} e ${b.sigla}${severidade > 0.35 ? ', com dano' : ''}.`,
          autorId: a.driverId,
          autorNome: a.nome,
          alvoId: b.driverId,
          alvoNome: b.nome,
        })
      } else if (registro) {
        registro.ultimoT = cena.tempo
      }
    }
  }
}

/**
 * DYN-UX01B — MEDE O GRID NO ESTADO FÍSICO DA CENA.
 *
 * É a ponte que faltava: a máquina da largada sabia contar 6 s, mas ninguém
 * olhava se os carros tinham chegado nas vagas. Aqui a medição sai dos próprios
 * estados da cena — as mesmas posições que a física move e que a tela desenha.
 *
 * Roda uma vez por passo (60x/s) e percorre 22 carros: é leitura de campos, sem
 * trigonometria e sem alocação além do objeto de retorno. Custo desprezível ao
 * lado de qualquer coisa que o laço já faz.
 *
 * AS VAGAS vêm de `posicaoNoGrid` — a mesma função do `montarCena`. Nunca há
 * duas contas de vaga: se elas divergissem, o carro estaria "na vaga" para uma
 * e "fora" para a outra, que é o defeito que esta função veio matar.
 */
function medirGridDaCena(cena: Cena): GridSnapshot | null {
  if (cena.pilotos.length === 0) return null
  const vagas = cena.pilotos.map((_, idx) =>
    posicaoNoGrid(idx, cena.pista.larguraM, cena.ladoDaPole),
  )
  const carros = cena.pilotos.map((p) => {
    const est = cena.estados[p.driverId]
    return {
      s: est ? est.s : 0,
      off: est ? est.off : 0,
      v: est ? est.v : 0,
      inativo: false,
    }
  })
  const medida = medirGrid(carros, vagas, cena.pista.comprimentoM)
  cena.grid = medida
  return medida
}

export function avancar(cena: Cena, dtReal: number, velocidadeTela: number): CarroDesenhado[] {
  const pista = cena.pista
  const PASSO_FIXO_S = 1 / 60
  const tocouAgora: Record<string, boolean> = {}
  const chuva = cena.clima !== 'SECO'
  const agua = CHUVA_DO_JOGO[cena.clima].agua
  const aderenciaPista = CHUVA_DO_JOGO[cena.clima].aderenciaPista
  const ctxBase: Omit<Contexto, 'dt'> = { aderenciaPista, temperaturaAr: 22, chuva }
  const meioL = pista.larguraM / 2
  const duracaoCorridaS = pista.comprimentoM / 55
  const SUB = 1
  const alvoS = Math.min(0.5, Math.max(0, dtReal) * Math.max(0.1, velocidadeTela))
  const rv = (cena.relogioVisual ??= { acumuladoS: 0, passoM: PASSO_FIXO_S })
  rv.passoM = PASSO_FIXO_S
  rv.acumuladoS = Math.min(rv.acumuladoS + alvoS, PASSO_FIXO_S * 16)
  const passos = Math.floor(rv.acumuladoS / PASSO_FIXO_S)
  rv.acumuladoS -= passos * PASSO_FIXO_S
  const dtSim = PASSO_FIXO_S
  cena.visualAnterior ??= {}
  cena.visualAnterior = { ...cena.estados }
  for (let passoAtual = 0; passoAtual < passos; passoAtual++) {
    cena.tempo += dtSim
    cena.largada = avancarLargada(cena.largada, dtSim, velocidadeTela, medirGridDaCena(cena))
    if (cena.voltaFormacao) {
      cena.voltaFormacao = avancarVoltaDeFormacao(
        cena.voltaFormacao,
        dtSim,
        DURACAO.saidaGrid,
        DURACAO.grade,
        cena.curvasDoCircuito ?? 12,
        cena.zigzagDe,
      )
    }
    const liberada = cena.largada.fase === 'CORRIDA'
    if (liberada && cena.instanteDaLargada == null) cena.instanteDaLargada = cena.tempo
    let alvoNaFila: Map<
      string,
      { s: number; off: number; dsDaFrente: number; ehLider: boolean }
    > | null = null
    if (cena.safetyCar && cena.safetyCar.fase !== 'NENHUMA' && cena.safetyCar.fase !== 'GREEN') {
      cena.safetyCar = avancarSafetyCar(cena.safetyCar, dtSim, {
        comprimentoM: pista.comprimentoM,
        duracaoVoltaS: duracaoCorridaS,
        carrosNaFila: cena.pilotos.length,
      })
      if (
        cena.safetyCar.fase === 'GATHERING' ||
        cena.safetyCar.fase === 'PACE' ||
        cena.safetyCar.fase === 'PITTING'
      ) {
        const ordem = [...cena.pilotos]
          .sort((a, b) => progressoTotal(cena, b.driverId) - progressoTotal(cena, a.driverId))
          .map((p) => p.driverId)
        alvoNaFila = new Map()
        for (let i = 0; i < ordem.length; i++) {
          const driverId = ordem[i]
          const estFila = cena.estados[driverId]
          const daFrente = i === 0 ? null : ordem[i - 1]
          let dsDaFrente = Infinity
          if (daFrente) {
            dsDaFrente = cena.estados[daFrente].s - estFila.s
            if (dsDaFrente < -pista.comprimentoM / 2) dsDaFrente += pista.comprimentoM
            if (dsDaFrente > pista.comprimentoM / 2) dsDaFrente -= pista.comprimentoM
          }
          const limiteLateral = Math.max(0.8, meioL * 0.45)
          alvoNaFila.set(driverId, {
            s: estFila.s,
            off: i % 2 === 0 ? -limiteLateral : limiteLateral,
            dsDaFrente,
            ehLider: i === 0,
          })
        }
      }
    }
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
          const vaga = posicaoNoGrid(indice, pista.larguraM)
          const offVaga = vaga.offM
          if (cena.largada.fase === 'APRESENTACAO') {
            const vf = cena.voltaFormacao
            const distanciaEntreCarros = 15
            const anterior = indice > 0 ? cena.pilotos[indice - 1] : null
            const sDoDaFrente = anterior ? cena.estados[anterior.driverId].s : null
            const velVoltaM = vf && vf.duracaoVoltaS > 0 ? vf.comprimentoM / vf.duracaoVoltaS : 12
            const limitadaSaida =
              vf && vf.etapa === 'SAIDA_GRID'
                ? Math.min(velVoltaM, (vf.t / Math.max(1, DURACAO.saidaGrid)) * velVoltaM)
                : velVoltaM
            let vel = limitadaSaida
            let sNovo = est.s + vel * dtSim
            if (sDoDaFrente != null) {
              let ds = sNovo - sDoDaFrente
              if (ds > pista.comprimentoM / 2) ds -= pista.comprimentoM
              if (ds < -pista.comprimentoM / 2) ds += pista.comprimentoM
              if (ds > -distanciaEntreCarros) {
                sNovo = sDoDaFrente - distanciaEntreCarros
                vel = Math.min(vel, cena.estados[anterior!.driverId]?.v ?? vel)
              }
            }
            sNovo = ((sNovo % pista.comprimentoM) + pista.comprimentoM) % pista.comprimentoM
            const fracao = vf?.fracaoDaVolta ?? 0
            const manobras = cena.zigzagDe?.[p.driverId] ?? 6
            const zig = curvaParaZiguezague({
              fracao,
              manobras,
              amplitudeM: 2.6,
              meiaLarguraM: pista.larguraM / 2,
              fase: cena.faseZigzag?.[p.driverId] ?? 0,
            })
            const naVolta = vf?.etapa === 'VOLTA'
            const offAlvo = naVolta ? offVaga * 0.55 + zig : offVaga
            const novoOff = est.off + (offAlvo - est.off) * Math.min(1, 6 * dtSim)
            est = { ...est, v: vel, s: sNovo, off: novoOff }
            cr.t += dtSim
            continue
          }
          const sVaga =
            ((vaga.centroS % pista.comprimentoM) + pista.comprimentoM) % pista.comprimentoM
          let ds = sVaga - est.s
          if (ds > pista.comprimentoM / 2) ds -= pista.comprimentoM
          if (ds < -pista.comprimentoM / 2) ds += pista.comprimentoM
          const ld = cena.largadaDe?.[p.driverId]
          const aquec = cena.voltaFormacao?.aquecimento?.[p.driverId]
          const bonus = aquec ? bonusDeAderencia(aquec) : 0
          const reacaoEfetiva = ld ? Math.max(0.02, ld.reacao - bonus) : 0
          const podeLargar = ld
            ? cena.tempo >= (cena.instanteDaLargada ?? 0) + reacaoEfetiva
            : false
          const avanco = podeLargar
            ? Math.min(18 * dtSim, ds) * (1 - 0.6 * (ld?.patinando ?? 0))
            : Math.max(-18 * dtSim, Math.min(18 * dtSim, ds))
          const novoOff = est.off + Math.max(-12 * dtSim, Math.min(12 * dtSim, offVaga - est.off))
          est = { ...est, s: est.s + avanco, off: novoOff, v: 0 }
          cr.t += dtSim
          continue
        }
        const pedido = bx.acao !== 'NENHUMA' && !bx.parada && !bx.noBox
        if (pedido && dentroDoTrecho(cena.via, est.s, pista.comprimentoM)) {
          bx = { ...bx, noBox: true, parada: iniciarParada(bx.acao), trocou: false, arcoM: 0 }
          cena.box[p.driverId] = bx
          cena.narrador.adicionar(
            narrarBox({
              volta: cr.voltas + 1,
              t: cena.tempo,
              nome: p.nome,
              id: p.driverId,
              fase: 'ENTRANDO',
              acao: bx.acao,
              desgastePct: est.desgaste * 100,
            }),
          )
        }
        if (bx.noBox && bx.parada) {
          const antes = bx.parada.fase
          const passoBox = avancarParadaBox({
            estado: bx.parada,
            dt: dtSim,
            velocidadeAtual: est.v,
          })
          const arcoAtual = bx.arcoM ?? 0
          // ==================================================================
          // DYN-04C.3 — O ARCO NÃO PODE ANDAR DURANTE `ENTRANDO`.
          //
          // DEFEITO MEDIDO (Interlagos, t~211 s): d2 estava em `fase=ENTRANDO`
          // com `arco=110`, e d0 em `PARADO` com `arco=113`. Distância caindo de
          // 3,10 m para 0,60 m — penetração 1,87 m.
          //
          // Causa: o arco somava velocidade em TODAS as fases. Mas `ENTRANDO` são
          // 120 m de APROXIMAÇÃO NA PISTA (a fase já move `metros`), não
          // deslocamento na via. Somar velocidade ao arco em `ENTRANDO` fazia o
          // carro avançar 33 m dentro da via antes de chegar a ela.
          // ==================================================================
          let arcoNovo =
            passoBox.estado.fase === 'ENTRANDO'
              ? arcoAtual
              : arcoAtual + Math.max(0, passoBox.velMS) * dtSim
          // ==================================================================
          // DYN-04C.3 §2.D — limite do circuito, não número fixo.
          // ==================================================================
          const VIA_MS = (cena.pitLaneKmh ?? 80) / 3.6
          // ==================================================================
          // DYN-04C.2 §3.3 — CADA CARRO PARA NA VAGA DA SUA EQUIPE.
          //
          // DEFEITO MEDIDO: a linha era a vaga do JOGADOR para TODOS os 22.
          // Medido em t~105 s: d9, d10, d11 e d12 todos em `arco=119`,
          // `fase=PARADO`, penetração 1,87 m — quatro carros na mesma vaga.
          // Era 85% de toda sobreposição real da corrida.
          // ==================================================================
          // ==================================================================
          // DYN-04C.3 §2.A — FALLBACK PROIBIDO: NENHUM ADVERSÁRIO USA A VAGA DO
          // JOGADOR.
          //
          // O §2.A é explícito: "a ausência de identificação não poderá fazer um
          // adversário utilizar automaticamente a vaga da equipe do jogador".
          //
          // Se o piloto não trouxer `equipe`, ele NÃO cai na vaga do jogador. Cai
          // numa equipe derivada do PRÓPRIO piloto, estável e fora da faixa do
          // jogador. Não é sorteio nem índice: é hash do driverId, então a mesma
          // corrida com a mesma seed dá sempre a mesma vaga.
          // ==================================================================
          const equipeDoCarro = p.equipe ?? equipeDerivada(p.driverId, cena.equipeDoJogador)
          const baia = baiaDaEquipe(cena.pit, equipeDoCarro)
          const passoMax = Math.max(0.5, Math.max(0, passoBox.velMS) * dtSim * 1.05)
          // ==================================================================
          // VIS-T06 / RODADA 02F §2 — O CARRO ANDAVA 0,5 m POR PASSO A 0 km/h.
          //
          // REPRODUZIDO no motor: d1 em `fase=PARADO`, `v = 0,00 km/h`, e o arco
          // subindo 0,9 → 1,4 → 1,9 → 2,4 m por passo, com o BOX em 0% → 1%.
          // É exatamente o que o dono viu no vídeo (0 km/h com BOX 3%→8%→11%).
          //
          // Causa: `Math.max(passoMax, 12 * dtSim)` — um PUXÃO mínimo de 0,2 m por
          // passo, aplicado mesmo com o carro parado, para "encostar" na vaga.
          //
          // CORREÇÃO: sem velocidade não há deslocamento. A vaga é alcançada
          // ANDANDO até ela; se o carro já está dentro da tolerância, para ali.
          // ==================================================================
          if (passoBox.estado.fase === 'PARADO' && baia) {
            const falta = baia.arcoM - arcoNovo
            const naVaga = Math.abs(falta) <= 0.35
            if (naVaga) {
              arcoNovo = baia.arcoM
            }
          }
          const andou = arcoNovo - arcoAtual
          if (Math.abs(andou) > passoMax * 2 && passoBox.estado.fase !== 'SAINDO') {
            arcoNovo = arcoAtual + Math.sign(andou) * passoMax * 2
          }
          // FILA NA VIA: cada carro respeita o da frente (§3.2).
          const folgaVia = CARRO.comprimentoM + 1.5
          const isentoDaFila = bx.parada?.fase === 'SAINDO'
          const naBocaDeSaida = arcoAtual >= cena.pit.comprimentoM - 1
          let arcoDoDaFrente = Infinity
          for (const outro of cena.pilotos) {
            if (outro.driverId === p.driverId) continue
            const bxO = cena.box[outro.driverId]
            if (!bxO?.naVia) continue
            const arcoO = bxO.arcoM ?? 0
            if (arcoO > arcoAtual + 0.01 && arcoO < arcoDoDaFrente) arcoDoDaFrente = arcoO
          }
          if (!isentoDaFila && !naBocaDeSaida && arcoDoDaFrente < Infinity) {
            const limite = arcoDoDaFrente - folgaVia
            if (arcoNovo > limite) arcoNovo = Math.max(arcoAtual, limite)
          }
          const naVia = pontoNoArco(cena.pit, arcoNovo)
          bx = {
            ...bx,
            parada: passoBox.estado,
            progresso: arcoNovo / Math.max(1, cena.pit.comprimentoM),
            arcoM: arcoNovo,
            naVia,
          }
          cena.box[p.driverId] = bx
          cr.t += dtSim
          cr.tVolta += dtSim
          est = { ...est, v: passoBox.velMS, off: 0 }
          if (antes !== bx.parada.fase) {
            cena.narrador.adicionar(
              narrarBox({
                volta: cr.voltas + 1,
                t: cena.tempo,
                nome: p.nome,
                id: p.driverId,
                fase: bx.parada.fase,
                acao: bx.acao,
                desgastePct: est.desgaste * 100,
              }),
            )
          }
          if (bx.parada.fase === 'SAINDO' && !bx.trocou) {
            bx = { ...bx, trocou: true }
            cena.box[p.driverId] = bx
            est = { ...est, desgaste: 0, temperatura: 80 }
            if (bx.parada.acao === 'TROCAR_BICO' || bx.parada.acao === 'TROCAR_AMBOS') {
              cena.danos[p.driverId] = { asa: 0, suspensao: cena.danos[p.driverId].suspensao }
            }
          }
          if (paradaConcluida(bx.parada)) {
            const arcoFim = cena.pit.comprimentoM
            const arcoAgora = bx.arcoM ?? 0
            const faltaVia = arcoFim - arcoAgora
            if (faltaVia > 1.0) {
              const avancaVia = Math.min(faltaVia, (80 / 3.6) * dtSim)
              const arcoMeio = arcoAgora + avancaVia
              const naViaMeio = pontoNoArco(cena.pit, arcoMeio)
              cena.box[p.driverId] = {
                ...bx,
                arcoM: arcoMeio,
                naVia: naViaMeio,
                ordemM:
                  (bx as { ordemM?: number }).ordemM ?? (cena.ordemVia = (cena.ordemVia ?? 0) + 1),
                progresso: arcoMeio / Math.max(1, cena.pit.comprimentoM),
              }
              // Limite da via: 80 km/h. Era 28 m/s = 101 km/h, acima do teto.
              est = { ...est, v: 80 / 3.6, off: 0 }
              cena.estados[p.driverId] = est
              cr.t += dtSim
              cr.tVolta += dtSim
              continue
            }
            const fimVia = pontoNoArco(cena.pit, cena.pit.comprimentoM)
            let melhorS = cena.pit.sSaida
            let melhorD = Infinity
            for (let cand = 0; cand < cena.pista.comprimentoM; cand += 2) {
              const p = pontoEm(cena.pista, cand)
              const d = Math.hypot(p.x - fimVia.x, p.y - fimVia.y)
              if (d < melhorD) {
                melhorD = d
                melhorS = cand
              }
            }
            const pontoEntrada = pontoEm(cena.pista, melhorS)
            const desvioLateral = Math.hypot(pontoEntrada.x - fimVia.x, pontoEntrada.y - fimVia.y)
            const sinalDesvio =
              pontoEntrada.nx * (fimVia.x - pontoEntrada.x) +
                pontoEntrada.ny * (fimVia.y - pontoEntrada.y) >=
              0
                ? 1
                : -1
            const offEntrada = Math.max(
              -cena.pista.larguraM / 2,
              Math.min(cena.pista.larguraM / 2, sinalDesvio * desvioLateral),
            )
            est = { ...est, s: melhorS, off: offEntrada }
            cena.distanciaEntradaBoxM = melhorD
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
        const alvoFila = alvoNaFila?.get(p.driverId) ?? null
        if (alvoFila) {
          const velNeutraMs = pista.comprimentoM / (duracaoCorridaS + SC.deltaDeRitmo)
          const velNeutraKmh = velNeutraMs * 3.6
          const folgaAlvoM = CARRO.comprimentoM + 1.5 + est.v * 0.3
          const dsDaFrente = alvoFila.dsDaFrente
          let aceleradorSc = 0
          let freioSc = 0
          if (alvoFila.ehLider) {
            const velAlvoLider = velNeutraKmh / 3.6
            if (est.v < velAlvoLider * 0.97) aceleradorSc = 0.75
            else if (est.v > velAlvoLider * 1.05) freioSc = 0.28
            else aceleradorSc = 0.35
          } else if (dsDaFrente > folgaAlvoM + 8) {
            aceleradorSc = Math.min(1, 0.55 + (dsDaFrente - folgaAlvoM) / 40)
          } else if (dsDaFrente > folgaAlvoM) {
            if (est.v < (velNeutraKmh / 3.6) * 0.9) aceleradorSc = 0.5
            else aceleradorSc = 0.15
          } else {
            const falta = folgaAlvoM - dsDaFrente
            if (est.v > 1.0) freioSc = Math.min(1, 0.25 + falta / 12)
            else aceleradorSc = 0.35
          }
          const offSc = Math.max(-meioL * 0.8, Math.min(meioL * 0.8, alvoFila.off))
          const curvSc = curvaturaEm(pista, est.s)
          const faseSc = faseDaCurva(pista, est.s, curvSc)
          est = passo(
            est,
            cfgCarro,
            pista,
            { dt: dtSim, ...ctxBase },
            { acelerador: aceleradorSc, freio: freioSc, offAlvo: offSc, faseCurva: faseSc },
          )
          est.i = amostraEm(pista, est.s)
          let tetoSc = velNeutraMs * 1.08
          if (dsDaFrente > folgaAlvoM + 30) tetoSc = velNeutraMs * 1.45
          else if (dsDaFrente > folgaAlvoM + 10) tetoSc = velNeutraMs * 1.2
          if (est.v > tetoSc) {
            est = { ...est, v: tetoSc }
          }
          cr.t += dtSim
          cr.tVolta += dtSim
          cr.totalM += est.v * dtSim
          if (est.voltas > cr.voltas) {
            cr.voltas = est.voltas
            if (cr.melhor === 0 || cr.tVolta < cr.melhor) cr.melhor = cr.tVolta
            cr.tVolta = 0
          }
          continue
        }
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
        const linhaInfo = linhaDoPiloto({
          driverId: p.driverId,
          carro: {
            aeroDownforce: (p as unknown as { aeroDownforce?: number }).aeroDownforce,
            mechanicalGrip: (p as unknown as { mechanicalGrip?: number }).mechanicalGrip,
            aeroEfficiency: (p as unknown as { aeroEfficiency?: number }).aeroEfficiency,
          },
          piloto: {
            overtaking: p.atributos.overtaking,
            consistency: p.atributos.consistency,
            defending: p.atributos.defending,
          },
          contexto: {
            temCarroNaFrente: frente != null && frente.metros < 60 && est.v > 8,
            metrosAteOFrente: frente?.metros ?? null,
            sendoAtacado: cena.vacuoAtual[p.driverId] != null && vc > 0.35,
          },
        })
        const linha: LinhaDeCorrida = linhaInfo.linha
        cena.linhas[p.driverId] = linha
        const curvAqui = curvaturaEm(pista, est.s)
        const faseAqui = faseDaCurva(pista, est.s, curvAqui)
        const ideal = lateralDaLinhaIdeal(est.s) * 0.55
        const variacaoDaCurva = offsetDaLinha({
          curvatura: curvAqui,
          fase: faseAqui,
          meiaLargura: meioL,
          linha,
        })
        const offsetBase = ideal + variacaoDaCurva * 0.65
        const semente = (p.atributos.consistency ?? 70) * 0.01
        const tremida =
          Math.sin(est.t * 0.41 + semente) * perfilP.erro * 1.4 +
          Math.sin(est.t * 1.13) * perfilP.erro * 0.5
        const desvioDeLinha = erroDeLinha({
          consistency: p.atributos.consistency,
          fase: faseAqui,
          semente: est.i + indice * 7.31,
          meiaLarguraM: meioL,
        })
        const limiteLateral = Math.max(1, meioL - CARRO.larguraM * 0.55)
        // DYN-04C.3 §7 — DECISÃO DE TRAJETÓRIA: autoridade única.
        cena.trajetoria ??= {}
        const vizinhos: Vizinho[] = []
        for (const outro of cena.pilotos) {
          if (outro.driverId === p.driverId) continue
          const eo = cena.estados[outro.driverId]
          if (!eo) continue
          let dsV = eo.s - est.s
          if (dsV > pista.comprimentoM / 2) dsV -= pista.comprimentoM
          if (dsV < -pista.comprimentoM / 2) dsV += pista.comprimentoM
          if (Math.abs(dsV) > 26) continue
          vizinhos.push({
            driverId: outro.driverId,
            dsM: dsV,
            offM: eo.off,
            vMS: eo.v,
            voltas: eo.voltas,
          })
        }
        const daFrenteNaLista = vizinhos.filter((v) => v.dsM > 0).sort((a, b) => a.dsM - b.dsM)[0]
        const anteriorTr = cena.trajetoria[p.driverId]
        const decisao = decidirTrajetoria({
          offDaLinha: Math.max(
            -limiteLateral,
            Math.min(limiteLateral, offsetBase + tremida + desvioDeLinha),
          ),
          limiteLateralM: limiteLateral,
          vMS: est.v,
          meioLarguraM: meioL,
          vizinhos,
          estadoAnterior: anteriorTr?.estado ?? 'NORMAL',
          ladoAnterior: anteriorTr?.lado ?? 0,
          passosComLado: anteriorTr?.passosComLado ?? 0,
          sendoAtacado: vc > 0.35,
          emBox: false,
          sobNeutralizacao: !!alvoNaFila,
          agressividade: Math.max(0, Math.min(1, perfilP.agressividade ?? 0.6)),
          ladoDoVizinho: daFrenteNaLista
            ? (cena.trajetoria[daFrenteNaLista.driverId]?.lado ?? 0)
            : 0,
        })
        cena.trajetoria[p.driverId] = {
          estado: decisao.estado,
          lado: decisao.lado,
          passosComLado: decisao.passosComLado,
          motivo: decisao.motivo,
          offPretendido: decisao.offAlvo,
          adversario: daFrenteNaLista?.driverId,
          dsAdversarioM: daFrenteNaLista?.dsM,
          dvAdversarioMS: daFrenteNaLista ? est.v - daFrenteNaLista.vMS : undefined,
        }
        let offAlvo = decisao.offAlvo
        offAlvo = Math.max(-meioL, Math.min(meioL, offAlvo))
        const pena = penalidadePorDesgaste(est.desgaste * 100)
        const folga = 0.9 + 0.1 * perfilP.agressividade
        const alvoPuro =
          Math.max(
            vDoPerfil(perfil, pista, est.s),
            vDoPerfil(perfil, pista, est.s + Math.max(6, est.v * 0.3)),
          ) *
          folga *
          (1 - Math.min(0.12, pena / 25))
        let alvo = alvoPuro
        let distanciaAteOFrenteM: number | null = null
        if (frente) {
          const estFrente = cena.estados[frente.id]
          const vFrente = estFrente.v
          distanciaAteOFrenteM = frente.metros
          const gap = frente.metros
          const fechando = est.v - vFrente
          if (fechando > 0.5) {
            const folgaM = CARRO.comprimentoM + 0.8 + est.v * 0.25
            const sobraM = gap - folgaM
            if (sobraM <= 0) {
              alvo = Math.min(alvo, Math.max(vFrente * 0.97, 2))
            } else {
              const tAteEncostar = sobraM / fechando
              const tReacao = 0.45
              if (tAteEncostar < tReacao) {
                const vSegura = vFrente + sobraM / tReacao
                if (vSegura < alvo) alvo = vSegura
              }
            }
          }
          if (gap < CARRO.comprimentoM + 1.0 && est.v > vFrente) {
            alvo = Math.min(alvo, Math.max(vFrente, 2))
          }
        }
        void alvoPuro
        let acelerador = 0
        let freio = 0
        if (est.v > alvo * 1.004) freio = Math.min(1, (est.v - alvo) / 2 + 0.3)
        else if (est.v < alvo * 0.99) acelerador = 1
        else acelerador = 0.35
        if (est.usoPneu > 1.02) acelerador = Math.min(acelerador, 0.2)
        void alvoPuro
        void distanciaAteOFrenteM
        const cfgComVacuo: ConfigCarro =
          vc > 0.02 ? { ...cfgCarro, arrastoK: cfgCarro.arrastoK * (1 - 0.5 * vc) } : cfgCarro
        const vAntes = est.v
        est = passo(
          est,
          cfgComVacuo,
          pista,
          { dt: dtSim, ...ctxBase },
          { acelerador, freio, offAlvo, faseCurva: faseAqui },
        )
        est.i = amostraEm(pista, est.s)
        if (frente && frente.metros < 12) {
          const dvKmh = (est.v - cena.estados[frente.id].v) * 3.6
          const alvoP = cena.pilotos.find((x) => x.driverId === frente.id)
          if (alvoP) {
            cena.narrador.adicionar(
              narrarDisputa({
                volta: cr.voltas + 1,
                t: cena.tempo,
                autorNome: p.nome,
                autorId: p.driverId,
                alvoNome: alvoP.nome,
                alvoId: alvoP.driverId,
                dsAtrasM: frente.metros,
                dvKmh,
                vacuo: vc,
                naReta: Math.abs(curvAqui) < 0.004,
                passou: vAntes > 0 && frente.metros < 0.5,
                variante: cena.narrador.varianteDe('TENTATIVA', p.driverId),
              }),
            )
          }
        }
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
    resolverContatos(cena, meioL, tocouAgora)
    // DYN-04B — O NÚCLEO PUBLICA O ESTADO OFICIAL A CADA PASSO.
    //
    // É aqui, e não no renderizador: o snapshot descreve o que a FÍSICA fez
    // neste passo. Publicar por quadro de tela daria 60 snapshots por segundo
    // a 1x, mas a 4x o mesmo passo seria publicado quatro vezes — e a
    // classificação passaria a depender da velocidade da tela.
    cena.nucleo ??= criarMemoriaDoNucleo()
    cena.oficial = publicarSnapshot(
      cena,
      cena.nucleo,
      `${cena.circuitoId}_${cena.pilotos.length}_${cena.totalVoltas}`,
      `${cena.circuitoId}_${cena.totalVoltas}`,
      dtSim,
    )
  }
  cena.eventos = cena.narrador.ultimos(3)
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
    const visual = estadoVisual(cena, p.driverId)
    const pt = pontoEm(cena.pista, visual.s)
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
      x: bx.naVia ? bx.naVia.x : pt.x + pt.nx * visual.off,
      y: bx.naVia ? bx.naVia.y : pt.y + pt.ny * visual.off,
      angulo: bx.naVia ? bx.naVia.angulo : Math.atan2(pt.ty, pt.tx) + visual.guinada,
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
      naViaDeBox: !!bx.naVia,
      faseBox: bx.parada?.fase,
      voltas: cr.voltas,
      tempoVolta: cr.tVolta,
      melhorVolta: cr.melhor,
      posicao: ordenado.findIndex((o) => o.id === p.driverId) + 1,
      gapLiderS: Math.max(0, (ordenado[0].v - progressoTotal(cena, p.driverId)) / 55),
      offVisual: visual.off,
    }
  })
}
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
export function pontoRelativo(pista: DadosPista, x: number, y: number) {
  const f = fronteira(pista)
  return {
    u: (x - f.minX) / Math.max(1, f.larg),
    v: (y - f.minY) / Math.max(1, f.alt),
  }
}
