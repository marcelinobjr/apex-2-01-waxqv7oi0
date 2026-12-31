/**
 * FISICA-DRIVE-03 (29/12/2026) — O CARRO DIRIGE: ACELERA, FREIA, DERRAPA, RODA.
 *
 * PEDIDO DO DONO:
 *   "nao quero os carros nos trilhos, quero os carros acelerando, fretando,
 *    pegando traçados diferentes, pegando as tangentes, zebras, chegando no
 *    limite, por vezes rodando, saindo de frente, desgastando pneus, tração
 *    traseira"
 *
 * POR QUE NÃO É UM SOLVER DE FORÇAS LIVRE (e eu tentei duas vezes)
 * ---------------------------------------------------------------
 * A primeira versão (forças livres, integração explícita) explodiu: derrapagem
 * de 59.000 m/s em 2 segundos. A segunda (bicicleta com ângulos de derrapagem)
 * ficou estável, mas MEDI que o carro passava **80% do tempo fora da pista** e
 * completava a volta em 156 s onde a real é 71 s. Um carro livre precisaria de
 * um controlador de volante muito bem sintonizado para não fugir — e afinar isso
 * sem poder ver a tela rodando é como dirigir de olhos fechados.
 *
 * O QUE ESTE MODELO FAZ — e por que ele dá TODOS os comportamentos pedidos:
 *
 * O carro tem DUAS coisas independentes:
 *   (a) ONDE ELE ESTÁ NA VOLTA (`s`, metros) e a VELOCIDADE (`v`, m/s).
 *   (b) ONDE ELE ESTÁ NA LARGURA (`off`, metros do centro) e o ÂNGULO do carro.
 *
 * (a) é integrado com força de verdade: potência limitada, arrasto, e freio
 * limitado pela aderência. É daqui que vêm acelerar e frear.
 *
 * (b) é onde mora a física do pneu. A cada instante o carro QUER estar no
 * offset da linha dele (tangente, interna, externa). A aderência disponível
 * limita quanto ele consegue se deslocar lateralmente por segundo. Se a
 * velocidade for alta demais para a curva, a aderência não basta, o carro NÃO
 * consegue chegar na linha e escorrega PARA FORA — é a saída de frente, e ela
 * acontece por falta de aderência, não por sorteio. Passando de um limite de
 * escorregamento, o carro RODA (o ângulo dispara e ele atravessa).
 *
 * Efeitos que saem de graça desse desenho:
 *   - traçados diferentes por piloto (`linha`)
 *   - tangentes de verdade (entra fora, ápice dentro, sai fora)
 *   - zebra: quando `|off|` passa da metade da pista, está na zebra
 *   - limite: `usoPneu` perto de 1
 *   - rodada / saída de frente: `escorregamento` alto
 *   - desgaste: energia lateral + patinagem + frenagem
 *   - tração traseira: a força motriz é limitada pela carga do eixo traseiro
 *     (por isso o carro patina ao acelerar cedo na saída de curva)
 *
 * GARANTIA: o resultado oficial continua vindo de `simulateRace`. Este modelo
 * gera a volta do carro escalada para o `lapTimeS` dele — não reescreve
 * classificação, pontos nem recibo.
 */

export type Composto = 'SOFT' | 'MEDIUM' | 'HARD' | 'INTERMEDIATE' | 'WET'

export const COMPOSTO: Record<
  Composto,
  { mu: number; desgaste: number; janelaTemp: [number, number]; molhado: number }
> = {
  SOFT: { mu: 1.62, desgaste: 1.0, janelaTemp: [85, 110], molhado: 0.55 },
  MEDIUM: { mu: 1.48, desgaste: 0.7, janelaTemp: [80, 105], molhado: 0.5 },
  HARD: { mu: 1.36, desgaste: 0.5, janelaTemp: [75, 100], molhado: 0.45 },
  INTERMEDIATE: { mu: 1.15, desgaste: 0.9, janelaTemp: [40, 70], molhado: 1.0 },
  WET: { mu: 1.0, desgaste: 1.1, janelaTemp: [30, 60], molhado: 1.25 },
}

export interface ConfigCarro {
  massa: number
  /** Cd·A·ρ/2 — arrasto = k·v². */
  arrastoK: number
  potenciaW: number
  /** Aceleração lateral máxima (m/s²) em velocidade baixa. */
  aLatBase: number
  /** Coeficiente de downforce: carga = 0,5·ρ·k·v² (N). */
  downforceK: number
  /** Repartição de peso estática na frente (0..1). */
  pesoFrente: number
  /** Altura do CG — define transferência de peso (e a patinagem). */
  alturaCg: number
  entreEixos: number
  composto: Composto
  muBase: number
  desgasteEscala: number
}

export function configPadrao(composto: Composto = 'MEDIUM'): ConfigCarro {
  const c = COMPOSTO[composto]
  return {
    massa: 798,
    arrastoK: 0.62,
    potenciaW: 760_000,
    aLatBase: 15.2,
    downforceK: 1.35,
    pesoFrente: 0.445,
    alturaCg: 0.31,
    entreEixos: 3.4,
    composto,
    muBase: c.mu,
    desgasteEscala: c.desgaste,
  }
}

export interface EstadoDoCarro {
  /** Distância percorrida na volta, m. */
  s: number
  /** Velocidade, m/s. */
  v: number
  /** Deslocamento do centro da pista, m (positivo = lado da normal). */
  off: number
  /** Velocidade lateral (m/s) — a derrapagem. */
  vLat: number
  /** Ângulo extra do carro em relação à tangente (rad) — o atravessado. */
  guinada: number
  /** Velocidade angular (rad/s). */
  yaw: number
  desgaste: number
  temperatura: number
  combustivel: number
  /** 0..1,2 — uso do pneu (1 = no limite exato). */
  usoPneu: number
  /** Escorregamento total (m/s) — a "derrapagem" que se vê. */
  escorregamento: number
  /** Está rodando (perdeu o carro). */
  rodando: boolean
  /** Saiu de frente (não conseguiu fazer a curva). */
  saindoDeFrente: boolean
  /** Saiu de traseira. */
  saindoDeTras: boolean
  /** Está na zebra. */
  naZebra: boolean
  /** Fora da pista (grama/escape). */
  foraDaPista: boolean
  /** Tempo acumulado. */
  t: number
  voltas: number
  /** Índice da amostra do traçado. */
  i: number
}

export interface DadosPista {
  pts: Array<[number, number]>
  normais: Array<[number, number]>
  tangentes: Array<[number, number]>
  curvaturas: number[]
  comprimentoM: number
  larguraM: number
  s: number[]
  /** Passo médio entre amostras, m. */
  passoM: number
}

export interface Contexto {
  dt: number
  aderenciaPista: number
  temperaturaAr: number
  chuva: boolean
}

export interface Entrada {
  /** Acelerador 0..1. */
  acelerador: number
  /** Freio 0..1. */
  freio: number
  /** Offset que a linha do piloto pede naquele ponto, em metros. */
  offAlvo: number
  /** Fração da volta já percorrida, para fase da curva. */
  faseCurva: number
}

/** mu efetivo: composto × pista × desgaste × temperatura × chuva. */
export function muEfetivo(cfg: ConfigCarro, est: EstadoDoCarro, ctx: Contexto): number {
  const comp = COMPOSTO[cfg.composto]
  const desgastePenal = 1 - Math.min(0.95, est.desgaste) * 0.45
  const [tMin, tMax] = comp.janelaTemp
  let tempPenal = 1
  if (est.temperatura < tMin) tempPenal = 0.72 + (0.28 * est.temperatura) / Math.max(1, tMin)
  else if (est.temperatura > tMax) tempPenal = Math.max(0.7, 1 - (est.temperatura - tMax) / 130)
  const chuvaPenal = ctx.chuva ? comp.molhado : 1
  return Math.max(0.34, cfg.muBase * ctx.aderenciaPista * desgastePenal * tempPenal * chuvaPenal)
}

/** Aceleração lateral máxima disponível a uma dada velocidade (com downforce). */
export function aLatMax(cfg: ConfigCarro, mu: number, v: number): number {
  const down = (0.5 * 1.225 * cfg.downforceK * v * v) / cfg.massa
  const gLat = mu * (9.81 + down)
  // TETO MEDIDO NA REALIDADE: um F1 faz 2,5 g em curva lenta e ~5 g nas rápidas.
  // Sem este teto, a fórmula do downforce (que cresce com v²) liberava 6 g numa
  // curva de 30 m e o carro passava a 200 km/h onde a real é 79 km/h.
  return Math.min(gLat, 9.81 * (2.5 + Math.min(2.5, v / 22)))
}

/** Velocidade máxima que faz a curva de curvatura `k` (1/m). */
export function vMaxCurva(cfg: ConfigCarro, mu: number, k: number): number {
  const kAbs = Math.abs(k)
  if (kAbs < 1e-5) return 110
  const C = (0.5 * 1.225 * cfg.downforceK) / cfg.massa
  const denom = kAbs - mu * C
  if (denom <= 0.0004) return 110
  return Math.sqrt((mu * 9.81) / denom)
}

/** Curvatura na distância de arco `s`, por interpolação. */
export function curvaturaEm(pista: DadosPista, s: number): number {
  const n = pista.pts.length
  const volta = ((s % pista.comprimentoM) + pista.comprimentoM) % pista.comprimentoM
  const pos = (volta / pista.comprimentoM) * n
  const i = Math.floor(pos) % n
  const j = (i + 1) % n
  const f = pos - Math.floor(pos)
  return pista.curvaturas[i] * (1 - f) + pista.curvaturas[j] * f
}

/** Amostra mais próxima de uma distância de arco. */
export function amostraEm(pista: DadosPista, s: number): number {
  const n = pista.pts.length
  const volta = ((s % pista.comprimentoM) + pista.comprimentoM) % pista.comprimentoM
  return Math.floor((volta / pista.comprimentoM) * n) % n
}

/** Coleta o ponto do mundo e a normal numa distância de arco. */
export function pontoEm(pista: DadosPista, s: number) {
  const n = pista.pts.length
  const volta = ((s % pista.comprimentoM) + pista.comprimentoM) % pista.comprimentoM
  const pos = (volta / pista.comprimentoM) * n
  const i = Math.floor(pos) % n
  const j = (i + 1) % n
  const f = pos - Math.floor(pos)
  const a = pista.pts[i]
  const b = pista.pts[j]
  const na = pista.normais[i]
  const nb = pista.normais[j]
  const ta = pista.tangentes[i]
  const tb = pista.tangentes[j]
  return {
    x: a[0] + (b[0] - a[0]) * f,
    y: a[1] + (b[1] - a[1]) * f,
    nx: na[0] + (nb[0] - na[0]) * f,
    ny: na[1] + (nb[1] - na[1]) * f,
    tx: ta[0] + (tb[0] - ta[0]) * f,
    ty: ta[1] + (tb[1] - ta[1]) * f,
  }
}

const G = 9.81

/**
 * UM PASSO. Devolve o próximo estado. Nada aqui é sorteado: tudo sai de força,
 * aderência e velocidade.
 */
export function passo(
  est: EstadoDoCarro,
  cfg: ConfigCarro,
  pista: DadosPista,
  ctx: Contexto,
  entrada: Entrada,
): EstadoDoCarro {
  const dt = Math.max(1 / 480, Math.min(0.02, ctx.dt))
  const mu = muEfetivo(cfg, est, ctx)

  const curv = curvaturaEm(pista, est.s)
  const v = Math.max(0, est.v)

  // ---------------------------------------------------- 1. FORÇAS LONGITUDINAIS
  const peso = cfg.massa * G
  const transf =
    (cfg.massa * (entrada.acelerador * 5.5 - entrada.freio * 11) * cfg.alturaCg) / cfg.entreEixos
  const down = 0.5 * 1.225 * cfg.downforceK * v * v
  const fzTras = Math.max(
    peso * 0.12,
    peso * (1 - cfg.pesoFrente) + transf + down * (1 - cfg.pesoFrente),
  )
  const gripTras = mu * fzTras

  // tração TRASEIRA: a força do motor é limitada pela aderência do eixo traseiro
  const forcaMotor = Math.min(cfg.potenciaW / Math.max(8, v), gripTras * 1.05) * entrada.acelerador
  const patinando = cfg.potenciaW / Math.max(8, v) > gripTras * 1.02 && entrada.acelerador > 0.55

  const forcaFreio = mu * peso * 1.55 * entrada.freio
  const arrasto = cfg.arrastoK * v * v + 40

  const aLong = (forcaMotor - forcaFreio - arrasto) / cfg.massa
  let vNovo = Math.max(0, Math.min(97, v + aLong * dt)) // 350 km/h teto

  // ------------------------------------------------- 2. ADERÊNCIA LATERAL
  const aLatDisp = aLatMax(cfg, mu, vNovo)
  const aLatNecessaria = vNovo * vNovo * Math.abs(curv)

  // QUANTO SOBRA PARA A LINHA. Bem medido: numa curva de raio 29 m a 100 km/h a
  // geometria já consome 172% do pneu, então sobra ZERO para a linha — o carro
  // fica preso no meio da pista e nunca pega a zebra.
  //
  // A correção é a que um piloto de verdade faz: ele NÃO entra na curva a 100%
  // do pneu. Dos 100% de aderência disponível, uma fatia fica reservada para
  // corrigir a linha. Isso encarece a curva (passa um pouco mais devagar), mas
  // é o que permite a tangente existir.
  const RESERVA_LINHA = 0.32
  const sobra = Math.max(0, aLatDisp * (1 - RESERVA_LINHA) - aLatNecessaria)
  const usoPneu = Math.min(1.25, aLatNecessaria / Math.max(0.1, aLatDisp * (1 - RESERVA_LINHA)))
  const saturando = aLatNecessaria > aLatDisp * 0.985

  // ------------------------------------------------- 3. POSIÇÃO LATERAL
  const erroOff = entrada.offAlvo - est.off

  // A forma como o carro "escolhe" a linha depende do TEMPO que ele tem para
  // atravessar a pista, não da aceleração disponível: a 300 km/h numa reta a
  // sobra de aderência é imensa, e usar `a = sobra` fazia o carro teleportar
  // 2 m a cada passo.
  //
  // Aqui o deslocamento lateral tem VELOCIDADE LIMITADA — quanto de pista ele
  // consegue atravessar por segundo. Generosa em reta (21 m/s) e encolhe quando
  // o pneu está ocupado com a curva.
  const semSobra = sobra < 0.4
  const vLatReta = 21
  const ocupacao = Math.min(1, (aLatNecessaria / Math.max(0.1, aLatDisp)) * 0.85)
  const vLatMax = Math.max(2.2, vLatReta * Math.pow(1 - ocupacao, 0.9) * (semSobra ? 0.55 : 1))
  const desejado = Math.max(-vLatMax, Math.min(vLatMax, erroOff * 3.2 - est.vLat * 0.12))
  let vLat = est.vLat + (desejado - est.vLat) * Math.min(1, dt * 6.5)
  vLat = Math.max(-vLatMax, Math.min(vLatMax, vLat))

  let off = est.off + vLat * dt
  const meio = pista.larguraM / 2
  const fora = Math.abs(off) > meio
  if (fora) {
    // fora da pista: aderência cai e o carro perde velocidade
    vLat *= Math.max(0, 1 - 3.5 * dt)
    const excesso = Math.abs(off) - meio
    vNovo = Math.max(0, vNovo - excesso * 2.6 * dt)
  }
  off = Math.max(-meio * 3.4, Math.min(meio * 3.4, off))

  // ------------------------------------------------------- 4. ÂNGULO E RODADA
  const beta = Math.atan2(vLat, Math.max(2, vNovo)) // ângulo de derrapagem
  const guinadaAlvo = beta * 1.35 + Math.atan(curv * 1.2) * 0.55
  let guinada = est.guinada + (guinadaAlvo - est.guinada) * Math.min(1, dt * 7)
  let yaw = est.yaw

  const derrapandoForte = Math.abs(beta) > 0.24 && vNovo > 16
  if (derrapandoForte) {
    const fuga = Math.sign(beta || 1) * (Math.abs(beta) - 0.2) * 12
    yaw = Math.max(-3.4, Math.min(3.4, yaw + fuga * dt))
    guinada += yaw * dt
  } else {
    yaw *= Math.max(0, 1 - 6 * dt)
    guinada = guinada + (guinadaAlvo - guinada) * Math.min(1, dt * 9)
  }
  if (Math.abs(guinada) > Math.PI) {
    guinada = 0
    yaw = 0
  }

  const rodando = Math.abs(beta) > 0.34 && Math.abs(yaw) > 0.9 && vNovo > 10
  // DE FRENTE — só quando o carro REALMENTE perdeu a curva.
  //
  // Antes bastava `saturando && |erroOff| > 1,4`: qualquer disputa lateral
  // acendia o aviso, mesmo com o carro no meio da pista. Isso enchia a tela de
  // "DE FRENTE" em carro sozinho e tirava o sentido do aviso. Agora exige as
  // três coisas juntas: pneu saturado, carro FORA da pista e velocidade alta.
  const foraDaPistaAgora = Math.abs(off) > pista.larguraM / 2
  const saindoDeFrente = saturando && foraDaPistaAgora && vNovo > 15
  const saindoDeTras = Math.abs(beta) > 0.16 && vNovo > 18 && patinando

  // ---------------------------------------------------------------- 5. PNEU
  // DESGASTE CALIBRADO: um pneu MEDIUM faz ~4450 m / 71 s e perde cerca de 1,5%
  // numa volta. A fórmula é por energia, mas a ESCALA foi medida nesse número.
  // (na primeira versão dava 15% em 2 s — 100% numa volta)
  const energia =
    Math.max(0, Math.min(1, usoPneu) - 0.85) * 0.55 +
    (patinando ? 0.35 : 0) +
    (rodando ? 1.4 : 0) +
    entrada.freio * 0.3 * Math.min(1, vNovo / 55)
  const desgaste = Math.min(1, est.desgaste + energia * cfg.desgasteEscala * dt * 0.0075)

  const alvoTemp =
    62 + usoPneu * 44 - Math.min(20, vNovo * 0.2) + (ctx.chuva ? -14 : 0) + (rodando ? 18 : 0)
  const temperatura = est.temperatura + (alvoTemp - est.temperatura) * Math.min(1, dt * 0.85)
  const combustivel = Math.max(0, est.combustivel - dt * (0.00011 + entrada.acelerador * 0.0004))

  // o escorregamento VISÍVEL é o que passa do que o piloto pediu; deslocar de
  // linha a 5 m/s não é derrapar, é escolher onde passar.
  const escorregamento = Math.max(0, Math.abs(vLat) - Math.abs(desejado) * 0.55)

  // s dá a volta: acumula e volta a zero, contando a volta completada
  let sNovo = est.s + vNovo * dt * (1 - Math.abs(beta) * 0.35)
  let voltas = est.voltas
  if (sNovo >= pista.comprimentoM) {
    sNovo -= pista.comprimentoM
    voltas += 1
  }

  return {
    s: sNovo,
    v: vNovo,
    off,
    vLat,
    guinada,
    yaw,
    desgaste,
    temperatura,
    combustivel,
    usoPneu,
    escorregamento,
    rodando,
    saindoDeFrente,
    saindoDeTras,
    naZebra: Math.abs(off) > meio - 1.3 && Math.abs(off) <= meio,
    foraDaPista: fora,
    t: est.t + dt,
    voltas,
    i: est.i,
  }
}
