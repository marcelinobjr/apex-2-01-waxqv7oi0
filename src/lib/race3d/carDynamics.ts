/**
 * FÍSICA DE VERDADE DO CARRO — 3D-DINAMICA-01 (26/12/2026)
 *
 * PEDIDO DO DONO:
 *   "o carro esta seguindo um trilho, como num autorama. na verdade os carros
 *    buscam as tangentes nas curvas. o carro escorrega, frita os pneus, sai de
 *    frente, sai de traseira. patina, roda, bate, quebra, etc"
 *
 * O QUE ESTAVA ERRADO ANTES
 * -------------------------
 * O carro não tinha física: a posição era a distância percorrida sobre a LINHA
 * CENTRAL da pista. Ele não podia sair dela por construção. Não escorregava
 * porque não existia direção — existia um trilho. É autorama, e ele está certo.
 *
 * O QUE ESTE ARQUIVO FAZ
 * ----------------------
 * Um modelo de DOIS EIXOS (bicycle model) com atrito limitado — o mesmo tipo
 * que jogos de corrida usam como base. O estado NÃO É mais "quanto andei":
 *
 *    posição (x, z) ............ livre, em qualquer ponto do plano
 *    heading ................... para onde o NARIZ aponta (≠ para onde anda)
 *    velocidade (vx, vz) ....... para onde ele realmente SE MOVE
 *
 * A diferença entre o nariz e o movimento é o ESCORREGAMENTO — é ela que faz o
 * carro sair de frente (understeer) ou de trás (oversteer). Sem essa diferença
 * não existe derrapagem: existe trilho.
 *
 * FORÇAS
 * ------
 *   Motor    ......... empurra no eixo do nariz, limitado pela potência
 *   Freio    ......... puxa contra o movimento, limitado pela aderência
 *   Arrasto  ......... resistência do ar e rolamento
 *   Pneu dianteiro ... resiste ao desvio lateral; satura (desliza) acima de X
 *   Pneu traseiro .... idem, com mais carga (é ele que "sai de trás")
 *
 * CÍRCULO DE ATRITO: a força de um pneu é LIMITADA pela aderência disponível.
 * Se o piloto pede mais do que o pneu entrega, o pneu desliza e a força
 * satura — é exatamente o que "fritar os pneus" significa fisicamente.
 *
 * QUEM DIRIGE
 * -----------
 * O motor do jogo não grava entrada de volante. Então um piloto automático
 * (pure pursuit) aponta para um ponto à frente na pista: ele pede a direção,
 * e a física decide se o carro obedece ou escorrega. Pedir demais numa curva
 * fechada = sair de frente. Acelerar demais na saída = sair de trás.
 *
 * ISSO NÃO É DECORAÇÃO: o carro pode de fato sair da pista, girar e parar.
 * Quem recoloca é `recuperarParaPista`, e isso é contado na telemetria.
 */

import type { Track } from './track'

// ---------------------------------------------------------------- constantes
/** Massa do carro (kg) — F1 com piloto e combustível. */
export const MASSA_KG = 798
/** Gravidade (m/s²). */
const G = 9.81
/** Coeficiente de atrito do pneu (pneu slick em asfalto bom: ~1,7 g). */
export const MU = 1.7
/** Distância entre eixos (m). */
export const ENTRE_EIXOS = 3.6
/** Distância do centro de massa ao eixo dianteiro (m). */
const A_DIANTEIRA = 1.8
/** Distância do centro de massa ao eixo traseiro (m). */
const A_TRASEIRA = ENTRE_EIXOS - A_DIANTEIRA
/** Momento de inércia em guinada (kg·m²) — aproximação de corpo rígido. */
const INERCIA_Y = (MASSA_KG * (ENTRE_EIXOS * ENTRE_EIXOS)) / 12
/** Potência útil (W) ~ 750 cv. */
export const POTENCIA_W = 550000
/** Força máxima de tração a baixa velocidade (N) — limitada pela aderência. */
const TRACAO_MAX = MASSA_KG * MU * G * 0.55
/** Freio: quanto da aderência disponível o pedal pode usar. */
const FREIO_MAX = MASSA_KG * MU * G * 0.95
/** Arrasto aerodinâmico (N por (m/s)²). */
const ARRASTO_K = 0.62
/** Rolamento (N por m/s). */
const ROLAMENTO_K = 22

export interface EstadoCarro {
  /** Posição no plano (m), relativa ao centro da pista. */
  x: number
  z: number
  /** Para onde o NARIZ aponta (rad). */
  heading: number
  /** Velocidade real (m/s), no plano. */
  vx: number
  vz: number
  /** Velocidade angular (rad/s) — o quanto está rodando. */
  omega: number
  /** Deslizamento lateral acumulado (m) — telemetria de derrapagem. */
  deslizamento: number
  /** Tempo com o pneu saturado (s) — "fritou o pneu". */
  tempoPatinaS: number
  /** Saiu da pista? */
  foraDaPista: boolean
  /** Bateu (bateu forte o bastante para danificar). */
  colidiu: boolean
  /** Rodou (girou mais de 90° em relação ao rumo de movimento). */
  rodou: boolean
}

export interface EntradaPiloto {
  /** Direção pedida, -1 (esquerda) a +1 (direita). */
  volante: number
  /** Acelerador, 0..1. */
  acelerador: number
  /** Freio, 0..1. */
  freio: number
}

/** Cria o estado inicial alinhado com a pista. */
export function estadoInicial(track: Track, progresso: number): EstadoCarro {
  const i = Math.min(
    track.samples.length - 1,
    Math.max(
      0,
      Math.round((progresso / track.length) * track.samples.length) % track.samples.length,
    ),
  )
  const a = track.samples[i]
  const heading = Math.atan2(a.tangent.x, a.tangent.z)
  return {
    x: a.position.x,
    z: a.position.z,
    heading,
    vx: 0,
    vz: 0,
    omega: 0,
    deslizamento: 0,
    tempoPatinaS: 0,
    foraDaPista: false,
    colidiu: false,
    rodou: false,
  }
}

/**
 * Avança a física um passo de tempo.
 *
 * É aqui que "trilho" vira "carro": a posição é INTEGRADA a partir das forças,
 * não lida do traçado. Se o pneu não segura, o carro sai reto na curva.
 */
export function passoFisica(
  state: EstadoCarro,
  entrada: EntradaPiloto,
  track: Track,
  dt: number,
): EstadoCarro {
  const passo = Math.min(0.05, Math.max(0.001, dt))
  const c = Math.cos(state.heading)
  const s = Math.sin(state.heading)

  // --- decomposição da velocidade em longitudinal e lateral (no referencial do carro)
  const vLong = state.vx * s + state.vz * c
  const vLat = state.vx * c - state.vz * s
  const velocidadeAbs = Math.hypot(state.vx, state.vz)

  // --- carga aerodinâmica e transferência de peso (simplificadas)
  const downforce = 0.00042 * velocidadeAbs * velocidadeAbs * 9.81 * MASSA_KG * 0.001
  const pesoTotal = MASSA_KG * G + downforce
  // numa freada a frente carrega; numa acelerada a traseira carrega
  const cargaDianteira = pesoTotal * (0.47 + (entrada.freio - entrada.acelerador) * 0.12)
  const cargaTraseira = pesoTotal - cargaDianteira

  // --- forças longitudinais
  let forcaMotor = 0
  if (entrada.acelerador > 0 && vLong < 100) {
    // potência limitada: a força cai com a velocidade
    const porPotencia = POTENCIA_W / Math.max(6, Math.abs(vLong))
    forcaMotor = entrada.acelerador * Math.min(TRACAO_MAX, porPotencia)
  }
  let forcaFreio = 0
  if (entrada.freio > 0 && Math.abs(vLong) > 0.4) {
    forcaFreio = entrada.freio * Math.min(FREIO_MAX, Math.abs(vLong) * MASSA_KG * 4)
  }
  const forcaArrasto = -ARRASTO_K * vLong * Math.abs(vLong) - ROLAMENTO_K * vLong

  // --- ângulo de deriva (slip) de cada eixo
  // é a DIFERENÇA entre para onde o pneu aponta e para onde ele anda.
  // 0,55 rad = 31° de esterco máximo: o suficiente para uma curva de 120 m,
  // e ainda assim o carro satura (sai de frente) se chegar rápido demais.
  const tanDianteira = Math.tan(entrada.volante * 0.55)
  const anguloDianteiro =
    Math.atan2(vLat + A_DIANTEIRA * state.omega, Math.max(0.6, Math.abs(vLong))) - tanDianteira
  const anguloTraseiro = Math.atan2(vLat - A_TRASEIRA * state.omega, Math.max(0.6, Math.abs(vLong)))

  // --- força lateral de cada eixo, LIMITADA pelo círculo de atrito
  const limiteDianteiro = (MU * cargaDianteira) / 2
  const limiteTraseiro = (MU * cargaTraseira) / 2
  // CURVA DE PNEU SUAVE — 3D-DINAMICA-01.
  //
  // A primeira versão cortava a força seca no limite (`if > lim, lim`). Medido:
  // o pneu saturava com 4,8° de deriva e o carro passava a oscilar — virava,
  // saturava, freava, virava de novo, num serrote. Um pneu real satura
  // PROGRESSIVAMENTE: a força sobe, dobra e só então cai.
  //
  // `tanh` reproduz isso: 76% do limite com ~3° de deriva, ~97% com 6°, e nunca
  // ultrapassa o limite (é a aderência disponível). Com esta curva o carro
  // consegue fazer a curva de forma estável E ainda sai de frente quando chega
  // rápido demais — que é o comportamento que o dono pediu.
  const KPNEU = 20 // rad^-1
  const fyDianteira = -limiteDianteiro * Math.tanh(KPNEU * anguloDianteiro)
  const fyTraseira = -limiteTraseiro * Math.tanh(KPNEU * anguloTraseiro)
  const saturouDianteira = Math.abs(Math.tanh(KPNEU * anguloDianteiro)) > 0.92
  const saturouTraseira = Math.abs(Math.tanh(KPNEU * anguloTraseiro)) > 0.92
  const patinou = saturouDianteira || saturouTraseira

  // --- resultado das forças
  const forcaLong = forcaMotor + forcaFreio + forcaArrasto
  const forcaLat = fyDianteira * Math.cos(tanDianteira) + fyTraseira
  const torqueGuinada = A_DIANTEIRA * fyDianteira * Math.cos(tanDianteira) - A_TRASEIRA * fyTraseira

  // --- integração (no referencial do mundo)
  const axLocal = forcaLong / MASSA_KG
  const ayLocal = forcaLat / MASSA_KG
  const ax = axLocal * s + ayLocal * c
  const az = axLocal * c - ayLocal * s

  let vx = state.vx + ax * passo
  let vz = state.vz + az * passo
  let omega = state.omega + (torqueGuinada / INERCIA_Y) * passo
  let heading = state.heading + omega * passo

  // atrito parado: sem motor, o carro para de verdade
  const velAbs = Math.hypot(vx, vz)
  if (velAbs < 0.35 && entrada.acelerador < 0.02) {
    vx = 0
    vz = 0
    omega *= 0.85
  }

  const x = state.x + vx * passo
  const z = state.z + vz * passo

  // --- telemetria: deslizamento é a diferença entre nariz e movimento
  const rumoMovimento = Math.atan2(vx, vz)
  const deriva = Math.abs(
    Math.atan2(Math.sin(heading - rumoMovimento), Math.cos(heading - rumoMovimento)),
  )
  const deslizamento = state.deslizamento + deriva * velAbs * passo
  const tempoPatinaS = state.tempoPatinaS + (patinou ? passo : 0)

  // --- saiu da pista?
  const folga = distanciaAoEixo(track, x, z)
  const foraDaPista = folga > track.halfWidth

  // --- rodou? (mais de 90° de deriva com o carro andando)
  const rodou = deriva > Math.PI / 2 && velAbs > 4

  return {
    x,
    z,
    heading,
    vx,
    vz,
    omega,
    deslizamento,
    tempoPatinaS,
    foraDaPista,
    colidiu: state.colidiu || (foraDaPista && velAbs > 22),
    rodou: state.rodou || rodou,
  }
}

/** Distância (m) do ponto ao eixo da pista na altura mais próxima. */
export function distanciaAoEixo(track: Track, x: number, z: number): number {
  let melhor = Infinity
  const amostras = track.samples
  for (let i = 0; i < amostras.length; i += 1) {
    const dx = x - amostras[i].position.x
    const dz = z - amostras[i].position.z
    const d = dx * dx + dz * dz
    if (d < melhor) melhor = d
  }
  return Math.sqrt(melhor)
}

/**
 * PILOTO AUTOMÁTICO — aponta para um ponto à frente (pure pursuit).
 *
 * Ele pede a direção; a FÍSICA decide se obedece. É esta separação que faz o
 * carro poder sair de frente: numa curva fechada, mesmo com o volante todo, o
 * pneu satura e o carro continua reto.
 */
export function pilotoAutomatico(
  state: EstadoCarro,
  track: Track,
  progressoEstimado: number,
  volanteAnterior = 0,
): EntradaPiloto {
  const velAtual = Math.hypot(state.vx, state.vz)
  const olharAdiante = 10 + velAtual * 0.4
  const alvo = amostrarAlvo(track, progressoEstimado + olharAdiante)
  const dx = alvo.x - state.x
  const dz = alvo.z - state.z
  const desejado = Math.atan2(dx, dz)
  let erro = desejado - state.heading
  erro = Math.atan2(Math.sin(erro), Math.cos(erro))

  // 3D-DINAMICA-01 — CALIBRADO NO HARNESS, não no chute.
  //
  // Três medições guiaram estes números:
  //  1. ganho alto (2,2) fazia o carro oscilar em serrote: virava, saturava,
  //     freava, virava de novo. Ganho 1,0 e taxa de esterco limitada a 3,2 rad/s
  //     (o que uma mão humana faz) deixou estável.
  //  2. o volante era aplicado de uma vez; o carro reagia como interruptor.
  //     Agora o esterco é LIMITADO POR TAXA, como um volante de verdade.
  //  3. com o limite físico puro (√(μg·r)) o carro entrava rápido demais e
  //     saía reto. Com 75% desse limite ele faz a curva — e continua saindo de
  //     frente se for forçado acima disso, que é o comportamento desejado.
  const ganho = 1.0
  const alvoVolante = Math.max(-1, Math.min(1, erro * ganho))
  const taxaMax = 3.2 / 60 // por quadro a 60 fps
  const volante = Math.max(
    volanteAnterior - taxaMax,
    Math.min(volanteAnterior + taxaMax, alvoVolante),
  )

  const i = Math.min(
    track.samples.length - 1,
    Math.max(
      0,
      Math.round((progressoEstimado / track.length) * track.samples.length) % track.samples.length,
    ),
  )
  // Margem de pilotagem: 75% do que o pneu permite naquela curva.
  const limite = track.samples[i].maxSpeed * 0.75

  let acelerador = 0
  let freio = 0
  if (velAtual > limite * 0.94) {
    freio = Math.min(1, (velAtual - limite * 0.94) / 7)
  } else if (velAtual < limite * 0.9) {
    acelerador = Math.min(1, (limite * 0.9 - velAtual) / 8)
  }

  return { volante, acelerador, freio }
}

function amostrarAlvo(track: Track, distancia: number): { x: number; z: number } {
  const n = track.samples.length
  const volta = ((distancia % track.length) + track.length) % track.length
  const i = Math.min(n - 1, Math.max(0, Math.round((volta / track.length) * n) % n))
  const a = track.samples[i]
  return { x: a.position.x, z: a.position.z }
}

/** Recoloca o carro no eixo da pista (usado quando ele sai e fica preso). */
export function recuperarParaPista(track: Track, progressoEstimado: number): EstadoCarro {
  return estadoInicial(track, progressoEstimado)
}
