/**
 * APEX GP Manager 2.0 — RACE-PROCEDURE-01 (25/12/2026)
 *
 * PROCEDIMENTO DE LARGADA: SEMÁFORO, VOLTA DE APRESENTAÇÃO E SAÍDA DOS BOXES.
 *
 * PEDIDO DO DONO (25/12/2026):
 *   "o semáforo vermelho acendendo as luzes e apagando para a largada (lembrando
 *    que tem volta de apresentação e se vc quiser parar nos boxes para novos
 *    ajustes ou troca de pneus vc larga dos boxes, por ultimo)"
 *
 * REGRA ESPORTIVA (FIA, regulamento desportivo art. 44):
 *   - A volta de apresentação (formation lap) antecede a largada parada.
 *   - Quem entra nos boxes ANTES da volta de apresentação (para ajuste de asa,
 *     troca de pneu, reparo) larga do pit lane, SEMPRE por último, depois de
 *     todo o grid — independente da posição conquistada na classificação.
 *   - O semáforo da largada tem 5 pares de luzes. Acendem uma a uma em
 *     intervalos de ~1s; quando todas estão acesas, apagam TODAS de uma vez e a
 *     corrida larga. Não existe contagem regressiva: o apagar é o sinal.
 *
 * O QUE ESTE MÓDULO FAZ
 * ---------------------
 * Funções PURAS, sem React e sem estado global, para poderem ser provadas em
 * harness antes de aparecerem na tela.
 *
 * Nada aqui altera tempos de corrida, pontuação ou o motor de simulação. A
 * vantagem de largar dos boxes é a escolha de composto e o acerto; o custo é
 * sair atrás de todos e perder o tempo do pit lane até a linha.
 */

/** Um par de luzes do semáforo de largada. */
export interface StartLightState {
  /** Índice do par (1 a 5), da esquerda para a direita. */
  index: number
  /** Aceso? */
  on: boolean
}

/**
 * Cronograma do semáforo.
 *
 * Modelo FIA: 5 pares acendem em sequência, 1 por segundo. Com todos acesos
 * (t = 4s para a última luz), há uma pausa curta e imprevisível de 0,2s a 3s —
 * é justamente a imprevisibilidade que impede o piloto de adivinhar o apagar.
 * Depois disso, TODAS apagam no mesmo instante e a corrida é liberada.
 */
export interface StartSequence {
  /** Instante (ms, desde o início) em que cada par acende. Índice 0 = par 1. */
  lightOnAtMs: number[]
  /** Instante (ms) em que todas as luzes apagam — a largada. */
  lightsOutAtMs: number
  /** Duração total do espetáculo, do primeiro acendimento ao apagar. */
  totalMs: number
}

export const START_LIGHT_PAIRS = 5
export const START_LIGHT_INTERVAL_MS = 1000
/** Pausa entre a quinta luz e o apagar: 0,2s a 3s, determinística pela seed. */
export const START_HOLD_MIN_MS = 200
export const START_HOLD_MAX_MS = 3000

/**
 * Gera o cronograma do semáforo.
 *
 * A pausa é sorteada de forma DETERMINÍSTICA a partir da seed: a mesma corrida
 * produz sempre a mesma largada (requisito para pausa, recarga e replay). Não é
 * `Math.random()` — isso quebraria o determinismo do motor.
 */
export function buildStartSequence(seed: string): StartSequence {
  const lightOnAtMs: number[] = []
  for (let i = 0; i < START_LIGHT_PAIRS; i++) {
    lightOnAtMs.push(i * START_LIGHT_INTERVAL_MS)
  }
  const holdMs =
    START_HOLD_MIN_MS +
    deterministicUnit(seed, 'START_HOLD') * (START_HOLD_MAX_MS - START_HOLD_MIN_MS)
  const lastLightAt = (START_LIGHT_PAIRS - 1) * START_LIGHT_INTERVAL_MS
  const lightsOutAtMs = Math.round(lastLightAt + holdMs)
  return {
    lightOnAtMs,
    lightsOutAtMs,
    totalMs: lightsOutAtMs,
  }
}

/**
 * Quais luzes estão acesas num dado instante.
 * `elapsedMs < 0` = ainda não começou; passou do apagar = nenhuma acesa.
 */
export function lightsAtElapsed(sequence: StartSequence, elapsedMs: number): StartLightState[] {
  const lights: StartLightState[] = []
  for (let i = 0; i < START_LIGHT_PAIRS; i++) {
    const turnedOnAt = sequence.lightOnAtMs[i] ?? Infinity
    const on = elapsedMs >= turnedOnAt && elapsedMs < sequence.lightsOutAtMs
    lights.push({ index: i + 1, on })
  }
  return lights
}

/** Já largou? (todas as luzes apagaram) */
export function hasLightsOut(sequence: StartSequence, elapsedMs: number): boolean {
  return elapsedMs >= sequence.lightsOutAtMs
}

/* ---------------------------------------------------------------- pit lane */

/** Um carro do grid, do ponto de vista do procedimento de largada. */
export interface GridSlotInput {
  driverId: string
  driverShort?: string
  /** Posição conquistada na classificação (1 = pole). */
  qualifyingPosition: number
  /** Entrou nos boxes antes da volta de apresentação? */
  startsFromPitLane?: boolean
  /** Já está no pit lane saindo para a volta de apresentação? */
  inPitLane?: boolean
}

export interface GridSlotResult {
  driverId: string
  driverShort?: string
  /** Largou dos boxes: começa atrás de todo o grid. */
  startsFromPitLane: boolean
  /** Posição final de largada (1 = primeiro). */
  startPosition: number
}

export interface PitLaneResolution {
  /** Grid na ordem de largada, do primeiro ao último. */
  grid: GridSlotResult[]
  /** Quem larga dos boxes, na ordem em que entram na pista. */
  pitLaneStarters: GridSlotResult[]
  /** Quantos largam dos boxes. */
  pitLaneCount: number
}

/**
 * Resolve a ordem de largada, com quem sai dos boxes por último.
 *
 * REGRA: quem larga do pit lane vem DEPOIS de todo o grid, em ordem de
 * classificação entre si. Nunca no meio do grid — o regulamento é explícito.
 */
export function resolvePitLaneStart(slots: GridSlotInput[]): PitLaneResolution {
  const ordered = [...slots].sort((a, b) => a.qualifyingPosition - b.qualifyingPosition)

  const fromGrid: GridSlotResult[] = []
  const fromPit: GridSlotResult[] = []

  for (const s of ordered) {
    const pit = Boolean(s.startsFromPitLane || s.inPitLane)
    const base = {
      driverId: s.driverId,
      driverShort: s.driverShort,
      startsFromPitLane: pit,
    }
    if (pit) fromPit.push({ ...base, startPosition: 0 })
    else fromGrid.push({ ...base, startPosition: 0 })
  }

  // O grid ocupa as primeiras posições, na ordem da classificação.
  const grid: GridSlotResult[] = fromGrid.map((g, idx) => ({ ...g, startPosition: idx + 1 }))
  // Quem sai dos boxes larga depois de todos, na ordem da classificação.
  for (const p of fromPit) {
    grid.push({ ...p, startPosition: grid.length + 1 })
  }

  const pitLaneStarters = grid.filter((g) => g.startsFromPitLane)

  return {
    grid,
    pitLaneStarters,
    pitLaneCount: pitLaneStarters.length,
  }
}

/**
 * Quanto uma escolha de largar dos boxes custa em posições.
 * Positivo = perdeu posições. É o número que a tela deve mostrar.
 */
export function positionsLostFromPitLane(slots: GridSlotInput[], driverId: string): number {
  const qualifying = slots.find((s) => s.driverId === driverId)?.qualifyingPosition
  if (!qualifying) return 0
  const resolved = resolvePitLaneStart(slots)
  const final = resolved.grid.find((g) => g.driverId === driverId)?.startPosition
  if (!final) return 0
  return Math.max(0, final - qualifying)
}

/* ------------------------------------------------------- volta de apresentação */

export type PitAction = 'NONE' | 'FRONT_WING' | 'TYRES' | 'REPAIR' | 'FRONT_WING_AND_TYRES'

export interface FormationLapState {
  /** Já saiu para a volta de apresentação? */
  formationLapStarted: boolean
  /** O carro entrou no pit lane para ajuste — logo, larga dos boxes. */
  pitted: boolean
  /** O que foi feito no box. */
  action: PitAction
}

/** O que o jogador pode fazer ANTES da largada. */
export interface PreStartOptions {
  /** Pode ajustar a asa dianteira? (regulamento: sim, antes da volta de apresentação) */
  canAdjustFrontWing: boolean
  /** Pode trocar pneus? */
  canChangeTyres: boolean
  /** Pode reparar dano? */
  canRepair: boolean
  /** Se a volta de apresentação já começou, o pit lane é proibido. */
  pitLaneClosed: boolean
  /** Motivo, quando proibido. */
  pitLaneClosedReason: string | null
}

/**
 * Decide o que está aberto ao jogador no momento.
 *
 * A regra dura: uma vez na volta de apresentação, parar nos boxes é proibido
 * (exceto problema evidente, que não modelamos aqui). É isso que dá peso à
 * escolha — quem quer ajustar precisa abrir mão da posição de grid.
 */
export function preStartOptions(formation: FormationLapState): PreStartOptions {
  const closed = formation.formationLapStarted && !formation.pitted
  return {
    canAdjustFrontWing: !closed,
    canChangeTyres: !closed,
    canRepair: !closed,
    pitLaneClosed: closed,
    pitLaneClosedReason: closed
      ? 'A volta de apresentação já começou: parar nos boxes agora não é permitido. ' +
        'Quem precisa de ajuste tem de fazer antes dela, e larga por último do pit lane.'
      : null,
  }
}

/** Texto do painel durante a volta de apresentação. */
export function formatFormationLapStatus(state: FormationLapState): string {
  if (!state.formationLapStarted) {
    return 'Grid formado. Semáforo apagado: a corrida ainda não começou.'
  }
  if (state.pitted) {
    return 'Boxes: ajuste concluído. Você larga atrás de todo o grid.'
  }
  return 'Volta de apresentação em andamento. Boxes fechados: siga para o grid.'
}

/* -------------------------------------------------------------- determinismo */

/**
 * Unidade determinística em [0,1) a partir de uma seed — FNV-1a.
 * Mesmo algoritmo usado pelo resto do motor; nunca `Math.random()`.
 */
export function deterministicUnit(seed: string, salt: string): number {
  const input = `${seed}|${salt}`
  let hash = 0x811c9dc5
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash / 0x100000000
}

export const raceStartProcedureService = {
  buildStartSequence,
  lightsAtElapsed,
  hasLightsOut,
  resolvePitLaneStart,
  positionsLostFromPitLane,
  preStartOptions,
  formatFormationLapStatus,
  START_LIGHT_PAIRS,
}

export default raceStartProcedureService
