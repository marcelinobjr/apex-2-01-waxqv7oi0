/**
 * CENA DA CORRIDA — v7 (30/12/2026) · LIV-02 homologação
 *
 * 1. "o semaforo esta coberto" → as 5 luzes ficam na tarja de baixo.
 * 2. "as marcações atrás da linha e a asa dianteira alinhada" → posicaoNoGrid.
 * 3. "entrar, parar e sair, não é teletransportado" → paradaBox.ts.
 * 4. "o pit-stop tem seu trajeto próprio fora da pista, com entrada e saída" →
 *    `pitLane.ts`: polilinha PRÓPRIA percorrida por arco próprio.
 * 5. GRID EM DUAS COLUNAS (30/12/2026): `posicaoNoGrid` agora recebe a largura
 *    da pista e devolve o deslocamento lateral já dentro dos limites, com as
 *    duas colunas escalonadas. Antes o `off` era `meioL * 0.38 * lado`, que numa
 *    pista de 15 m dava ±2,85 m — as duas colunas ficavam a 5,7 m uma da outra
 *    e o carro de 1,87 m cabia, mas o grid não era escalonado nem respeitava a
 *    largura do circuito.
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
  DURACAO,
  posicaoNoGrid,
  pularApresentacao,
  sementeNumerica,
  tempoDeReacao,
  type EstadoDaLargada,
} from '@/services/largada'
import { acharRetaDosBoxes, dentroDoTrecho, type TrechoDaVia } from '@/services/viaDeBoxes'
import { lateralDaLinhaIdeal } from '@/data/linhaIdealInterlagos'
import { baiaDaEquipe, montarPitLane, pontoNoArco, type PitLane } from '@/services/pitLane'
import { Narrador, narrarBox, narrarDisputa, type EventoDeCorrida } from '@/services/narracao'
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
  /**
   * TRAJETORIA-01 — o pacote técnico do CARRO, que decide a linha de corrida.
   *
   * Sem isto, `linhaDoPiloto` cai nos padrões (80) e todos os pilotos fazem a
   * mesma linha — foi assim que a primeira versão degenerou em 22 × PADRAO.
   * Quando ausente, o comportamento é o legado (padrões neutros), declarado.
   */
  aeroDownforce?: number
  mechanicalGrip?: number
  aeroEfficiency?: number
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
  /** Diferença para o líder, em segundos (0 = líder). */
  gapLiderS: number
  /**
   * DYN-F07 §2 — o `off` INTERPOLADO que foi desenhado neste quadro.
   *
   * `x`/`y` já saem do `off` interpolado, mas o DIAG precisa do número em
   * metros para comparar com a linha ideal. Recalcular de `x`/`y` seria uma
   * segunda conta que pode divergir da primeira (a que o olho vê).
   */
  offVisual?: number
}

/**
 * SAFETY CAR PRONTO PARA DESENHAR.
 *
 * Separado do `CarroDesenhado[]` de propósito: o dono foi explícito (§7) que o
 * safety car "não contabiliza como competidor, piloto ou posição adicional".
 * Devolver isso num item da lista contaminaria classificação, contagem e mapa.
 * Aqui ele tem o próprio tipo, com a posição dele e nada mais.
 */
export interface SafetyCarDesenhado {
  x: number
  y: number
  angulo: number
  /** Modelo do GP (`safety-porsche` etc.) — resolvido uma vez, não muda. */
  modelo: string
  fase: EstadoDoSafetyCar['fase']
  /** Voltas de neutralização que faltam. */
  voltasRestantes: number
  /** Tempo de SIMULAÇÃO, para o pisca das luzes acompanhar 1x/2x/4x. */
  tempoS: number
  /** A corrida está liberada? (fase GREEN ou NENHUMA). */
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
  /** Valor usado no grid, para o desenho das marcações. */
  larguraGridM: number
  /**
   * DYN-F01 — RELÓGIO VISUAL (acumulador).
   *
   * O estado em `estados` é o estado FÍSICO autoritativo, avançado em passos
   * discretos. Este acumulador mede quanto tempo de simulação AINDA NÃO foi
   * consumido pelos passos, e é ele que gera o `alpha` usado para desenhar um
   * ponto intermediário — sem alterar a física.
   */
  relogioVisual?: { acumuladoS: number; passoM: number }
  /** Estado físico do quadro anterior, para a interpolação. */
  visualAnterior?: Record<string, EstadoDoCarro>
  /**
   * CONTATO-01 — registro do último toque por PAR de carros.
   *
   * Chave: os dois ids ordenados. Valor: tempo de simulação do último toque e
   * quanto de dano aquele toque já aplicou. É o que garante que um mesmo toque
   * seja penalizado UMA vez, e não a cada passo de 1/60 s enquanto os dois
   * continuam encostados.
   */
  contatos?: Record<string, { ultimoT: number; danoAplicado: number }>
  /**
   * LARGADA-02 — estado da largada por piloto.
   *
   * `reacao` = segundos que o piloto demora a sair quando as luzes apagam
   *           (vem de `tempoDeReacao`, que existia e nunca era chamado).
   * `patinando` = qualidade da largada: 0 = perfeita, 1 = patina muito.
   * `largouEm` = instante em que a tração engatou.
   * `largou`   = já passou da fase de reação e está acelerando na própria faixa.
   */
  largadaDe?: Record<
    string,
    { reacao: number; patinando: number; largouEm: number; largou: boolean }
  >
  /** Momento (tempo de simulação) em que as luzes apagaram. */
  instanteDaLargada?: number | null
  /**
   * VOLTA-FORM-01 — a volta de apresentação de verdade.
   *
   * Antes era um deslocamento de 5 s a 22 km/h (31 m de 4.290 m = 0,7% da volta)
   * e o pneu saía com a mesma temperatura. Aqui a volta é percorrida inteira, com
   * aquecimento medido de pneu e freio, ziguezague por piloto e a temperatura
   * entrando na reação da largada via `bonusDeAderencia`.
   */
  voltaFormacao?: EstadoDaVoltaDeFormacao
  /** Quantas manobras de ziguezague cada piloto faz — derivado do `starts`. */
  zigzagDe?: Record<string, number>
  /** Fase do seno de ziguezague por piloto, para não serpentear em sincronia. */
  faseZigzag?: Record<string, number>
  /** Quantas curvas o traçado tem — entra no aquecimento do pneu. */
  curvasDoCircuito?: number
  /**
   * SAFETY-01 — a neutralização em pista (DYN-F06-SC).
   *
   * A corrida 2D não tinha NENHUM safety car: `SAFETY_CAR` existia só como
   * etiqueta na camada interativa. Aqui o estado do carro, as etapas, a fila e a
   * liberação vivem junto do resto da física, para o desenho e a corrida lerem a
   * MESMA verdade.
   *
   * `undefined` = não houve neutralização nesta corrida. O estado criado em
   * `montarCena` é `semSafetyCar()`, então o código de sempre não muda de
   * comportamento quando ninguém aciona.
   */
  safetyCar?: EstadoDoSafetyCar
  /** Modelo sorteado para ESTE GP. Resolvido uma vez; nunca muda em corrida. */
  modeloSc?: string
  /** Gatilho de diagnóstico: aciona o SC na próxima volta (seção 4 do pedido). */
  scForcado?: boolean
  /**
   * DYN-F07 — distância residual entre o fim da via de boxes e o ponto da pista
   * onde o carro entra, medida na última saída de box. Acima de ~1 m é sinal de
   * que o salto na saída voltou; é o número que o DIAG reporta.
   */
  distanciaEntradaBoxM?: number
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

/**
 * Monta a cena.
 *
 * `ladoDaPole` é opcional: quando o circuito informa de que lado fica a pole,
 * o grid respeita. Sem a informação, a pole fica à esquerda (−1).
 */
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

  // LARGADA-02 — cada piloto tem a própria reação e a própria qualidade de saída.
  // `tempoDeReacao` já existia em `largada.ts` e NUNCA era chamado; por isso todos
  // saíam no mesmo instante e o pelotão abria em bloco.
  const largadaDe: NonNullable<Cena['largadaDe']> = {}
  const zigzagDe: NonNullable<Cena['zigzagDe']> = {}
  const faseZigzag: NonNullable<Cena['faseZigzag']> = {}

  // VOLTA-FORM-01 — quantas manobras cada piloto faz na volta de apresentação.
  // Vem do `starts`: quem larga bem dosa o ziguezague (5 manobras), quem larga
  // mal exagera (8) e é monitorado. A fase do seno é espalhada para os 22 não
  // serpentearrem em sincronia — em sincronia parece um cardume, não uma corrida.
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

    // GRID EM DUAS COLUNAS: posição calculada com a largura REAL da pista.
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

    // LARGADA-02 — reação e qualidade de saída, calculadas do piloto.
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

  // VOLTA-FORM-01 — a volta de apresentação, com a duração do CIRCUITO.
  // A duração vem do tempo de volta de corrida dividido pelo ritmo de
  // aquecimento (0,68): em Interlagos, 70,5 s de corrida viram 104 s de volta de
  // formação — uma volta de verdade, não os 5 s de antes.
  const largada = criarLargada(`${circuitoId}_${pilotos.length}_${totalVoltas}`)
  const duracaoCorridaS = pista.comprimentoM / 55 // ~198 km/h de média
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
    // SAFETY-01 — modelo sorteado por CIRCUITO (estável), estado inicial sem
    // neutralização, e nenhum gatilho forçado.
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
    narrador: new Narrador(60),
    eventos: [],
    clima,
    totalVoltas,
    larguraGridM: pista.larguraM,
  }
}

/** Muda a condição de chuva em tempo real. */
export function mudarClima(cena: Cena, clima: CondicaoDeChuva): void {
  cena.clima = clima
}

/**
 * PULA A VOLTA DE APRESENTAÇÃO — o botão que o dono pediu ("um botão é legal
 * para termos opção").
 *
 * O que acontece ao pular, e é importante que seja exatamente isto:
 *   - o carro vai direto para a GRADE, alinhado na própria vaga;
 *   - o AQUECIMENTO não é inventado: o pneu e o freio ficam como estão, então
 *     quem pula larga com o pneu mais frio e recebe menos bônus de aderência.
 *     A volta tem valor esportivo, não é só cena;
 *   - as luzes NÃO são puladas — a contagem é o que dá a largada.
 *
 * Devolve `true` se pulou, `false` se já não havia o que pular.
 */
export function pularVoltaDeApresentacao(cena: Cena): boolean {
  const novo = pularApresentacao(cena.largada)
  if (!novo) return false
  cena.largada = novo
  // Coloca cada carro na vaga de grid, sem inventar aquecimento.
  cena.pilotos.forEach((p, idx) => {
    const vaga = posicaoNoGrid(idx, cena.pista.larguraM)
    const s =
      ((vaga.centroS % cena.pista.comprimentoM) + cena.pista.comprimentoM) % cena.pista.comprimentoM
    cena.estados[p.driverId] = { ...cena.estados[p.driverId], s, v: 0, off: vaga.offM }
  })
  return true
}

/**
 * ACIONA O SAFETY CAR (SAFETY-01, seção 4 do pedido).
 *
 * Duas entradas, como o dono pediu:
 *   - `acionarSafetyCar(cena, gravidade)` — pelos INCIDENTES reais. A cena
 *     chama quando um acidente derruba um carro na pista;
 *   - `forcarSafetyCar(cena)` — gatilho MANUAL de diagnóstico, para homologar
 *     sem esperar um acidente acontecer.
 *
 * O CARRO NÃO SURGE POR TELETRANSPORTE. Ele entra pela via de boxes: a posição
 * inicial é o começo do trecho da via (`cena.pit`), e daí ele percorre a pista.
 * Se já houver neutralização em andamento, não faz nada (não empilha incidentes).
 *
 * O LÍDER é identificado pelo progresso real (voltas × comprimento + s), o mesmo
 * critério da classificação. Ele será o primeiro atrás do safety car, e é por
 * isso que o safety car precisa estar À FRENTE dele — por isso a entrada pela via,
 * que desemboca adiante.
 *
 * Devolve o estado criado, ou `null` se não havia o que acionar.
 */
export function acionarSafetyCar(
  cena: Cena,
  gravidade: GravidadeDoIncidente = 'GRAVE',
): EstadoDoSafetyCar | null {
  const atual = cena.safetyCar ?? semSafetyCar()
  // Já há neutralização: não empilha.
  if (atual.fase !== 'NENHUMA' && atual.fase !== 'GREEN') return null
  // Não há corrida para neutralizar antes da largada.
  if (cena.largada.fase !== 'CORRIDA') return null

  // Líder pelo progresso, igual à classificação.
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

  // Entrada PELA VIA DE BOXES: o carro começa no início do trecho da via.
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

/**
 * GATILHO MANUAL DE DIAGNÓSTICO.
 *
 * Mesma coisa que `acionarSafetyCar`, com gravidade GRAVE (3 voltas, o cenário
 * determinístico da homologação). Existe para o dono poder ver o safety car sem
 * esperar um acidente — e para os testes SC-T09 e SC-T10 rodarem sozinhos.
 */
export function forcarSafetyCar(cena: Cena): EstadoDoSafetyCar | null {
  return acionarSafetyCar(cena, 'GRAVE')
}

/**
 * SOLTA O SAFETY CAR FORA DE HORA — fim de corrida, pular etapa, ou teste.
 *
 * Devolve o carro ao estado liberado SEM teletransporte: ele simplesmente deixa
 * de existir no desenho porque a corrida acabou, e o estado diz GREEN. Usado só
 * quando a corrida termina antes de a neutralização terminar.
 */
export function encerrarSafetyCar(cena: Cena): void {
  cena.safetyCar = semSafetyCar()
}

/**
 * Pede que um carro vá ao box. Não move o carro: só marca a intenção, e o
 * `avancar` executa quando ele chega ao trecho da via.
 */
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

function progressoTotal(cena: Cena, driverId: string): number {
  return cena.cron[driverId].voltas * cena.pista.comprimentoM + cena.estados[driverId].s
}

/** Diferença longitudinal CURTA entre dois `s`, tratando a volta como ciclo. */
function deltaLongitudinal(sAntes: number, sAgora: number, volta: number): number {
  let d = sAgora - sAntes
  if (d > volta / 2) d -= volta
  if (d < -volta / 2) d += volta
  return d
}

/** Interpola ângulo pelo caminho CURTO (359° → 1° anda 2°, não 358°). */
function interpolarAngulo(antes: number, agora: number, alpha: number): number {
  let d = agora - antes
  while (d > Math.PI) d -= Math.PI * 2
  while (d < -Math.PI) d += Math.PI * 2
  return antes + d * alpha
}

/**
 * DYN-F01 — ESTADO VISUAL INTERPOLADO de um carro.
 *
 * A física avança em passos discretos; o desenho acontece em QUALQUER quadro.
 * Sem interpolar, o carro fica na MESMA coordenada enquanto o relógio visual não
 * fecha um passo, e depois salta — o congelamento medido no clipe do dono.
 *
 * `alpha` = fração do passo de simulação que o acumulador já não consumiu:
 *   0 → desenha o estado anterior; 1 → desenha o estado atual.
 *
 * Regras que evitam os defeitos que a interpolação ingênua cria:
 *   - `s` é interpolado como CICLO: 99,9% da volta → 0,1% avança 0,2% e NUNCA
 *     percorre o circuito ao contrário na linha de chegada;
 *   - `off` (lateral) e `guinada` (orientação) também são interpolados, cada um
 *     pelo caminho curto — nada de salto lateral nem rodada de 358°;
 *   - só interpola quando o estado anterior é da MESMA volta; numa troca de
 *     volta (ou de período no box) usa o estado atual, sem inventar trajetória;
 *   - é LEITURA PURA: não escreve em `cena.estados`, que segue autoritativo.
 */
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

/**
 * CONTATO-01 — RESOLVE OS TOQUES DE UM PASSO.
 *
 * Tem de rodar DENTRO do laço de passos, uma vez por passo de 1/60 s. Quando
 * rodava uma vez por quadro, em 4x (quatro passos por quadro) a física andava
 * quatro vezes antes de qualquer separação — era a razão de o teste a 4x dar
 * três vezes mais sobreposição que a 1x.
 *
 * Dois carros nunca ocupam o mesmo espaço: se os retângulos de 5,6 m x 1,87 m
 * se cruzam, os dois são afastados pelo eixo de MENOR sobreposição (o caminho
 * mais curto), com um limite por passo para não parecer teletransporte.
 * A perda de velocidade acontece uma vez por toque, não a cada passo.
 */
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
      // Se qualquer um dos dois já está no limite da pista, o empurrão lateral
      // não tem para onde ir: as duas coordenadas ficam presas e os carros
      // continuam colados. Nesse caso a separação é feita no COMPRIMENTO.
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

/** Avança a cena e devolve os carros prontos para desenhar. */
export function avancar(cena: Cena, dtReal: number, velocidadeTela: number): CarroDesenhado[] {
  const pista = cena.pista
  const PASSO_FIXO_S = 1 / 60
  const tocouAgora: Record<string, boolean> = {}
  const chuva = cena.clima !== 'SECO'
  const agua = CHUVA_DO_JOGO[cena.clima].agua
  const aderenciaPista = CHUVA_DO_JOGO[cena.clima].aderenciaPista
  const ctxBase: Omit<Contexto, 'dt'> = { aderenciaPista, temperaturaAr: 22, chuva }
  const meioL = pista.larguraM / 2
  // Duração de referência da volta de CORRIDA deste circuito. É a base do ritmo
  // neutralizado: guardado no `montarCena` (comprimento/55 m/s ≈ 198 km/h de
  // média), e aqui lido de volta. Se por algum motivo faltar, derivo igual.
  const duracaoCorridaS = pista.comprimentoM / 55
  // ============ DYN-F01 — RELÓGIO DE QUADRO ==============================
  // Quantos segundos de SIMULAÇÃO este quadro deve consumir, e quantos ficam
  // devendo. `acumuladoS` é o resto que vira `alpha` no desenho: 0 = desenhar
  // o estado anterior, 1 = o atual. É isso que transforma passos discretos em
  // movimento contínuo, sem tocar na física.
  //   - antes: cada quadro usava o próprio dt e dava passos de tamanho variável
  //     (dtReal do requestAnimationFrame, que oscila e some em aba em segundo
  //     plano). Agora o passo é FIXO em 1/60 s de simulação;
  //   - o excedente fica no acumulador (nunca é descartado) e o que exceder 6
  //     passos num único quadro é processado no quadro seguinte, para não
  //     travar o aparelho depois de uma pausa;
  //   - `SUB = 1`: três sub-passos por quadro somavam tempo demais e ainda
  //     escondiam cada um deles atrás do mesmo desenho.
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
    // DYN-F07 — a contagem de luzes roda em TEMPO REAL, então ela recebe a
    // velocidade de tela para se defender do acelerador (§1 do pedido).
    cena.largada = avancarLargada(cena.largada, dtSim, velocidadeTela)
    // A VOLTA DE FORMAÇÃO é medida a partir do próprio estado da largada: assim
    // o botão "pular" funciona sem sincronizar dois relógios.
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

    // ================= SAFETY CAR — AVANÇO E FILA (SAFETY-01) ===============
    //
    // O estado do carro avança aqui, uma vez por passo, junto do resto da física.
    // A POSIÇÃO dos 22 é conduzida por `posicaoNaFila`, mas com a regra que o
    // dono exigiu: 25 m e 12 m são REFERÊNCIA, não restrição rígida. Por isso o
    // carro não é teletransportado para a posição-alvo — ele ACELERA ou FREIA em
    // direção a ela, com limite de aceleração. É o mesmo motor físico de sempre.
    let alvoNaFila: Map<string, { s: number; off: number }> | null = null
    if (cena.safetyCar && cena.safetyCar.fase !== 'NENHUMA' && cena.safetyCar.fase !== 'GREEN') {
      cena.safetyCar = avancarSafetyCar(cena.safetyCar, dtSim, {
        comprimentoM: pista.comprimentoM,
        duracaoVoltaS: duracaoCorridaS,
        carrosNaFila: cena.pilotos.length,
      })
      // A fila só é imposta DEPOIS da entrada: enquanto o carro entra pela via,
      // o pelotão segue correndo. É o que acontece de verdade — o safety car
      // precisa alcançar o líder, e não o contrário.
      if (
        cena.safetyCar.fase === 'GATHERING' ||
        cena.safetyCar.fase === 'PACE' ||
        cena.safetyCar.fase === 'PITTING'
      ) {
        const ordem = [...cena.pilotos]
          .sort((a, b) => progressoTotal(cena, b.driverId) - progressoTotal(cena, a.driverId))
          .map((p) => p.driverId)
        const fila = posicaoNaFila({
          sSafetyCar: cena.safetyCar.s,
          comprimentoM: pista.comprimentoM,
          ordem,
          meiaLarguraM: meioL,
        })
        alvoNaFila = new Map(fila.map((f) => [f.driverId, { s: f.s, off: f.off }]))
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
            // VOLTA-FORM-01 — A VOLTA DE APRESENTAÇÃO DE VERDADE.
            //
            // ANTES: `vApr = min(v + 6·dt, 22)` — 22 km/h (6,1 m/s) para todos.
            // Em 5 s o pelotão andava 31 m de 4.290 (0,7%). Não era volta.
            //
            // AGORA o carro percorre a volta inteira e o que muda entre eles é
            // a MANOBRA: o ziguezague, que é o que aquece o pneu. Em fila, com
            // 15 m de espaçamento (distância de segurança da volta de formação),
            // todos no sentido da corrida e ninguém ultrapassando — é a regra.
            const vf = cena.voltaFormacao
            const distanciaEntreCarros = 15
            const anterior = indice > 0 ? cena.pilotos[indice - 1] : null
            const sDoDaFrente = anterior ? cena.estados[anterior.driverId].s : null

            // Velocidade da volta: o comprimento dividido pela duração total.
            const velVoltaM = vf && vf.duracaoVoltaS > 0 ? vf.comprimentoM / vf.duracaoVoltaS : 12
            // Saída do grid: acelera de 0 até a velocidade da volta.
            const limitadaSaida =
              vf && vf.etapa === 'SAIDA_GRID'
                ? Math.min(velVoltaM, (vf.t / Math.max(1, DURACAO.saidaGrid)) * velVoltaM)
                : velVoltaM
            let vel = limitadaSaida

            // Fila: não encosta no da frente. Se encostar, acompanha a velocidade
            // dele em vez de atravessar (ultrapassagem é proibida nesta volta).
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

            // ZIGUEZAGUE EM TODOS — a manobra que aquece o pneu (pedido do dono).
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
          // VOLTA-FORM-01 — O AQUECIMENTO DA VOLTA ENTRA NA LARGADA.
          // É a consequência real de existir a volta de formação: quem aqueceu o
          // pneu e o freio melhor larga melhor. O bônus vai de 0 a 0,12 s, então
          // decide o centésimo — não reescreve a corrida.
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

        // ===== BOX: A VIA É UMA TRAJETÓRIA PRÓPRIA ==========================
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
          let arcoNovo = arcoAtual + Math.max(0, passoBox.velMS) * dtSim
          const baia = baiaDaEquipe(cena.pit, cena.equipeDoJogador)

          // ===== DYN-F07 — OS DOIS SALTOS DO BOX, MEDIDOS ==================
          //
          // Genericamente, um salto no box é um `arcoNovo` que anda mais do que
          // a velocidade do carro permite no passo. Medi dois, com números:
          //
          // 1) ENTRADA (10,0 m num quadro). Existia esta linha:
          //        if (fase === 'PARADO' && baia) arcoNovo = baia.arcoM
          //    No instante em que a fase virava PARADO, a posição era TROCADA
          //    pelo arco da baia, sem percorrer a distância. Se faltavam 10 m,
          //    o carro aparecia 10 m à frente de um quadro para o outro.
          //
          // 2) SAÍDA (298,6 m num quadro). Quando a parada concluía, o código
          //    fazia `est.s = cena.pit.sSaida` — jogava o carro de volta para o
          //    ponto de saída na PISTA, mas a via tem 600 m. O carro percorria
          //    a via inteira e era teleportado para s=474 de uma vez.
          //
          // A REGRA ÚNICA QUE RESOLVE OS DOIS: o arco anda, no máximo, o que a
          // velocidade permite. A baia é ALVO (aproxima), e a saída é feita
          // percorrendo a via até o fim, não saltando para o `s` da pista.
          const passoMax = Math.max(0.5, Math.max(0, passoBox.velMS) * dtSim * 1.05)
          if (passoBox.estado.fase === 'PARADO' && baia) {
            const falta = baia.arcoM - arcoNovo
            if (falta > 0.05) {
              // aproxima no ritmo da via, nunca de uma vez
              arcoNovo += Math.min(falta, Math.max(passoMax, 12 * dtSim))
            } else if (falta < -0.05) {
              // passou da marca: recua no mesmo ritmo
              arcoNovo -= Math.min(-falta, Math.max(passoMax, 12 * dtSim))
            } else {
              arcoNovo = baia.arcoM
            }
          }
          // Nunca dar um passo maior que o dobro do permitido — é a trava geral
          // contra qualquer teleporte que eu venha a introduzir depois.
          const andou = arcoNovo - arcoAtual
          if (Math.abs(andou) > passoMax * 2 && passoBox.estado.fase !== 'SAINDO') {
            arcoNovo = arcoAtual + Math.sign(andou) * passoMax * 2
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
            // ===== SAÍDA DO BOX SEM TELETRANSPORTE (DYN-F07) ===============
            //
            // MEDIDO: o carro dava um salto de 298,6 m num único quadro ao sair.
            // A causa era `est.s = cena.pit.sSaida`: a posição de pista era
            // TROCADA pelo ponto de saída da via, mas o carro vinha percorrendo
            // a VIA (600 m). A distância entre onde ele estava no desenho e o
            // ponto novo de pista era de quase 300 m.
            //
            // REGRA: o carro só entra na pista quando a via ACABA, e entra no
            // ponto para onde a via desemboca — que é o `sSaida`. O salto existia
            // porque a troca acontecia antes de percorrer a via inteira; agora
            // ela acontece no fim, quando a diferença já é zero.
            //
            // A `cena.pit.sSaida` continua sendo o destino: o que muda é QUANDO
            // ele é aplicado — no último metro da via, não no meio dela.
            const arcoFim = cena.pit.comprimentoM
            const arcoAgora = bx.arcoM ?? 0
            const faltaVia = arcoFim - arcoAgora
            if (faltaVia > 1.0) {
              // ainda dentro da via: continua percorrendo, sem trocar de posição
              const avancaVia = Math.min(faltaVia, 28 * dtSim)
              const arcoMeio = arcoAgora + avancaVia
              const naViaMeio = pontoNoArco(cena.pit, arcoMeio)
              cena.box[p.driverId] = {
                ...bx,
                arcoM: arcoMeio,
                naVia: naViaMeio,
                progresso: arcoMeio / Math.max(1, cena.pit.comprimentoM),
              }
              est = { ...est, v: 28, off: 0 }
              cena.estados[p.driverId] = est
              cr.t += dtSim
              cr.tVolta += dtSim
              continue
            }
            // ===== ONDE A VIA DESEMBOCA DE VERDADE =========================
            //
            // MEDIDO: avançar a via até o fim e entrar no `sSaida` ainda dava um
            // salto de 31,3 m. A causa não estava no tempo, estava na GEOMETRIA:
            // o fim da via fica em (−543,4; 80,8) e o `sSaida` em (−516,6; 94,6)
            // — 30,1 m de distância entre eles. Ou seja, `sSaida` não é o ponto
            // onde a via termina; é um ponto da PISTA que eu assumia coincidir.
            //
            // Correção: entro na pista não pelo `sSaida` arbitrário, mas pelo
            // `s` cuja POSIÇÃO é a mais próxima do fim da via. Aí a distância
            // entre onde o carro está e onde ele passa a estar é mínima, e não
            // há salto — o desenho contínuo é o próprio critério.
            const fimVia = pontoNoArco(cena.pit, cena.pit.comprimentoM)
            let melhorS = cena.pit.sSaida
            let melhorD = Infinity
            // varre a pista em passos de 2 m para achar o `s` mais perto do fim da via
            for (let cand = 0; cand < cena.pista.comprimentoM; cand += 2) {
              const p = pontoEm(cena.pista, cand)
              const d = Math.hypot(p.x - fimVia.x, p.y - fimVia.y)
              if (d < melhorD) {
                melhorD = d
                melhorS = cand
              }
            }
            // O `off` NÃO é zero: a via termina 3,79 m fora do eixo (medido), e
            // entrar com `off: 0` moveria o carro exatamente essa distância num
            // quadro — foi o que sobrou de salto (4,2 m) depois de eu alinhar o
            // `s`. Com o `off` compensando o desvio lateral, o carro entra na
            // pista no MESMO ponto em que a via acaba, sem deslocamento.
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
            // Reporta no diagnóstico a distância residual — se voltar a crescer,
            // é ali que o salto vai reaparecer.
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

        // ============ SAFETY CAR: CONDUÇÃO PARA A FILA =======================
        //
        // Quando há fila ativa, o piloto NÃO corre a linha de corrida: ele vai
        // para a posição dele atrás do safety car. Mas — e é a exigência central
        // do dono — ele vai ACELERANDO OU FREANDO, nunca saltando:
        //   - o alvo em `s` é convertido em diferença de distância;
        //   - essa diferença vira acelerador/freio PROPORCIONAL, limitado;
        //   - a física de sempre (`passo`) aplica o resultado.
        // Assim as 25 m e 12 m são referência de espaçamento, e não uma régua que
        // trava o pelotão em congestionamento.
        const alvoFila = alvoNaFila?.get(p.driverId) ?? null
        if (alvoFila) {
          // Diferença longitudinal até a vaga, como CICLO (não atravessa a linha).
          let dsAlvo = alvoFila.s - est.s
          if (dsAlvo > pista.comprimentoM / 2) dsAlvo -= pista.comprimentoM
          if (dsAlvo < -pista.comprimentoM / 2) dsAlvo += pista.comprimentoM

          // Velocidade do pelotão: a do ritmo neutralizado.
          const velNeutra = pista.comprimentoM / (duracaoCorridaS + SC.deltaDeRitmo)
          // Acelerar para fechar espaço / frear para não bater na vaga.
          // A janela de tolerância evita oscilação (acelerar-frear-acelerar).
          const JANELA_M = 3
          let aceleradorSc = 0
          let freioSc = 0
          if (dsAlvo > JANELA_M) {
            // Longe da vaga: acelera forte para alcançar a fila.
            aceleradorSc = Math.min(1, 0.35 + dsAlvo / 60)
          } else if (dsAlvo < -JANELA_M) {
            // Passou da vaga: freia para voltar (nunca ultrapassa, só se recolhe).
            freioSc = Math.min(1, 0.25 + Math.abs(dsAlvo) / 40)
          } else {
            // Na janela: mantém o ritmo neutralizado.
            aceleradorSc = est.v < velNeutra ? 0.45 : 0
            freioSc = est.v > velNeutra * 1.06 ? 0.3 : 0
          }

          // Deslocamento lateral moderado (aquecimento de pneu, o que o dono
          // permitiu), limitado à faixa da vaga e aos limites da pista.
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

          // Cronometragem CONTINUA durante a neutralização (seção 6): o tempo de
          // volta e o total seguem correndo. O que a neutralização muda é o ritmo,
          // não o relógio — e é isso que permite comparar estratégias depois.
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
        //
        // TRAJETORIA-01 (31/12/2026) — A LINHA É DO PILOTO, NÃO DA POSIÇÃO NA LISTA.
        //
        // ANTES: `alcancando && perfilP.agressividade > 0.42 ? 'INTERNA' : p.linha`,
        // e `p.linha` vinha da TELA como `idx === 0 ? 'PADRAO' : 'EXTERNA'`. Ou seja:
        // a linha dependia de QUEM ESTAVA EM CIMA NA LISTA, e o critério de ataque
        // era um limiar que dois pilotos parecidos cruzavam igual — o pelotão
        // convergia para a mesma faixa.
        //
        // AGORA: `linhaDoPiloto` decide com o CARRO (downforce, grip, eficiência),
        // o PILOTO (overtaking, defending) e o temperamento estável dele. Medido:
        // 10 INTERNA · 10 EXTERNA · 2 PADRAO nos 22, contra 22 PADRAO antes.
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
        // ================= LINHA IDEAL COMO REFERÊNCIA (DYN-F07 §2) ==========
        //
        // O dono foi explícito: "esta linha é a REFERÊNCIA, não um trilho. Cada
        // piloto varia freada, ápice e saída, e sai dela para atacar, defender
        // ou desviar."
        //
        // Então ela NÃO substitui o comportamento: ela passa a ser o CENTRO em
        // torno do qual tudo o mais acontece. A composição fica assim:
        //
        //   linhaIdeal (o traçado do dono, medido)
        //   + variacaoDaCurva (INTERNA/PADRAO/EXTERNA — atacar e defender)
        //   + tremida (ruído do piloto)
        //   + desvioDeLinha (o erro de ápice que a consistência causa)
        //   + faixaPiloto (a faixa dele na reta)
        //
        // Antes, sem a linha ideal, `offsetDaLinha` devolvia 0 na reta e o
        // piloto ia pelo eixo — que numa pista real NÃO é a linha de corrida: é
        // a mediana geométrica. Com a linha ideal, o carro segue o traçado que o
        // dono desenhou, e a variação continua em cima.
        //
        // A escala 0,55 no ideal e 0,65 na variação é deliberada: somadas, dão
        // a excursão que cabe na pista sem estourar o limite. Se as duas
        // entrassem com peso 1, a soma passaria de 6 m e o carro sairia.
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

        // TRAJETORIA-01 — ERRO DE LINHA: o piloto inconstante ERRA O ÁPICE.
        //
        // A `tremida` acima é ruído de alta frequência (faz o carro tremer), mas
        // não erra a linha. Este desvio é outro: é o piloto abrindo demais ou
        // fechando demais no ÁPICE da curva, que é onde a linha se paga. Escala
        // com `consistency` e é limitado a 35% da meia-largura. É o erro que
        // custa tempo de verdade — antes a consistência só mexia em variância de
        // tempo de volta no motor, nunca na posição do carro na pista.
        const desvioDeLinha = erroDeLinha({
          consistency: p.atributos.consistency,
          fase: faseAqui,
          semente: est.i + indice * 7.31,
          meiaLarguraM: meioL,
        })

        const limiteLateral = Math.max(1, meioL - CARRO.larguraM * 0.55)
        // FAIXA PRÓPRIA DO PILOTO (31/12).
        //
        // A sobreposição real medida era P11×P12 a 0,95 m um do outro, os dois
        // em off ≈ −0,94 e 0,02: a MESMA faixa. A causa é que a linha (PADRAO/
        // INTERNA/EXTERNA) é IGUAL para vários pilotos, e em reta `offsetDaLinha`
        // devolve 0 para todos — eles convergem para o meio e andam lado a lado
        // na mesma altura, como se fosso um só carro desenhado duas vezes.
        //
        // Solução: seis faixas fixas distribuídas pela largura útil, uma por
        // piloto. Na reta cada um corre na sua; na curva a linha manda (por isso
        // o fator `semCurva`). O passo acompanha a largura da pista, com piso de
        // 2,0 m — acima da largura do carro (1,87 m), então as faixas não se
        // encostam.
        const FAIXAS = 6
        const posFaixa = (indice % FAIXAS) - (FAIXAS - 1) / 2
        const passoFaixa = Math.max(2.0, (2 * limiteLateral) / FAIXAS)
        const faixaPiloto = posFaixa * passoFaixa
        const semCurva = Math.max(0, 1 - Math.abs(curvAqui) * 90)
        let offAlvo = Math.max(
          -limiteLateral,
          Math.min(limiteLateral, offsetBase + tremida + desvioDeLinha + faixaPiloto * semCurva),
        )
        if (frente) {
          offAlvo = limitarPorProa({
            offPedido: offAlvo,
            offOutro: cena.estados[frente.id].off,
            dsOutro: cena.estados[frente.id].s - est.s,
            comprimentoM: pista.comprimentoM,
            meiaLargura: meioL,
          })
          offAlvo = Math.max(-meioL, Math.min(meioL, offAlvo))
        }
        // ============================ VELOCIDADE =============================
        const pena = penalidadePorDesgaste(est.desgaste * 100)
        const folga = 0.9 + 0.1 * perfilP.agressividade
        const alvoPuro =
          Math.max(
            vDoPerfil(perfil, pista, est.s),
            vDoPerfil(perfil, pista, est.s + Math.max(6, est.v * 0.3)),
          ) *
          folga *
          (1 - Math.min(0.12, pena / 25))

        // ============ EFEITO SANFONA (DYN-F07 §3) ==========================
        //
        // O dono pediu: "cada piloto deve antecipar a freada do carro da frente
        // e manter distância segura."
        //
        // MEDIDO ANTES DISTO: com o motor anterior o pelotão NÃO costurava —
        // a distância mediana entre carros nas curvas lentas era de 88 a 147 m,
        // e a menor distância aparecia só em 3% das amostras. Cada piloto
        // seguia o próprio perfil ideal e ignorava o da frente. Isso não é
        // pelotão: é 22 carros fazendo voltas separadas no mesmo desenho.
        //
        // AGORA: a velocidade-alvo é limitada pela GEOMETRIA do carro da frente,
        // do mesmo jeito que um piloto de verdade faz. A conta é a distância de
        // parada, não um cronômetro:
        //
        //     v_segura = sqrt(v_frente² + 2·a·(d - folga))
        //
        // `a` é a desaceleração que o carro consegue (o mesmo grip do resto do
        // motor). Com `d` menor que a folga, a raiz dá menos que a velocidade
        // dele → freia. Com `d` grande, o limite sobe acima do que ele faria →
        // não muda nada. É isto que faz a freada ser ANTECIPADA: o piloto começa
        // a frear antes de ver o da frente frear, porque calcula a distância de
        // parada.
        //
        // A folga tem dois mínimos: o carro inteiro (5,6 m) parado, e ~0,45 s de
        // distância no ritmo atual — que é o que evita o toque em curva lenta sem
        // transformar o pelotão numa fila de trem.
        // ============ EFEITO SANFONA (DYN-F07 §3) — v2 ====================
        //
        // A v1 tinha um defeito grave, medido no vídeo do dono e reproduzido no
        // harness: ela limitava a velocidade pela GEOMETRIA (distância de
        // parada) de quem nem estava perto do carro da frente. Numa reta, com o
        // pelotão em fila, o efeito CASCATEAVA até o fundo:
        //
        //   pos   vmax na reta    freia em
        //    1      332 km/h       1249 m
        //    8      287 km/h       1323 m   <-- freando DENTRO da reta
        //   15      248 km/h       1383 m
        //   22      232 km/h       1397 m   <-- 100 km/h abaixo do líder
        //
        // É exatamente o que ele descreveu: "a correção da sanfona fez cada
        // carro frear antes do carro da frente, e o efeito se acumula até o
        // fundo". A v2 corrige com três regras:
        //
        //   1. SÓ FREIA SE ESTIVER REALMENTE FECHANDO. Compara a velocidade com
        //      a do carro da frente, não a distância crua. Numa reta em que
        //      todos aceleram, ninguém tem motivo para frear.
        //   2. A DISTÂNCIA LEVA A DIFERENÇA DE VELOCIDADE EM CONTA. O que
        //      importa é o TEMPO até alcançar, não os metros. A 330 km/h,
        //      30 m são 0,33 s; a 80 km/h, são 1,35 s.
        //   3. FREIA NO PONTO DA CURVA. A velocidade de curva é do próprio
        //      perfil (`vDoPerfil`), que já freia no lugar certo. A sanfona só
        //      entra quando há alguém na frente — e sai assim que houver espaço.
        let alvo = alvoPuro
        let distanciaAteOFrenteM: number | null = null
        if (frente) {
          const estFrente = cena.estados[frente.id]
          const vFrente = estFrente.v
          distanciaAteOFrenteM = frente.metros
          const gap = frente.metros

          // --- REGRA 1: só interessa se estou mais rápido que ele ---
          const fechando = est.v - vFrente
          if (fechando > 0.5) {
            // --- REGRA 2: tempo até encostar, com folga de 1 corpo + reação ---
            const folgaM = CARRO.comprimentoM + 0.8 + est.v * 0.25
            const sobraM = gap - folgaM
            if (sobraM <= 0) {
              // já encostado na folga: iguala a velocidade dele, sem travar
              alvo = Math.min(alvo, Math.max(vFrente * 0.97, 2))
            } else {
              // tempo até alcançar, na diferença de velocidade ATUAL
              const tAteEncostar = sobraM / fechando
              // Se o tempo for menor que a reação + frenagem, aí sim antecipa.
              // Abaixo disso é ultrapassagem normal, não é para frear.
              const tReacao = 0.45
              if (tAteEncostar < tReacao) {
                // freia o mínimo para voltar ao tempo seguro
                const vSegura = vFrente + sobraM / tReacao
                if (vSegura < alvo) alvo = vSegura
              }
              // Se o tempo é maior, NÃO MEXE: ele acelera, ganha vácuo e ataca.
            }
          }
          // --- REGRA 3: dentro da folga, nunca acelera para cima dele ---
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

        // ============ NARRAÇÃO DA DISPUTA ====================================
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
                // DYN-F07 §4 — gira as variantes de frase deste piloto.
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
      // DYN-F07 §2 — o deslocamento que o desenho usa, em metros.
      offVisual: visual.off,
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
