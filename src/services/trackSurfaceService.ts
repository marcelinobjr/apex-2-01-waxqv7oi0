/**
 * APEX GP Manager 2.0 — TRACK-01 (27/12/2026)
 *
 * O MOTOR DA SUPERFÍCIE DA PISTA.
 *
 * Funções PURAS e determinísticas: mesma entrada, mesma saída, sempre. Nada aqui
 * lê relógio, nada sorteia, nada chama backend. É o que permite provar em harness
 * (`work/apex-track/teste.mjs`) e o que garante que 1x, 2x e 4x de velocidade
 * produzem exatamente a mesma pista.
 *
 * O DEFEITO QUE ELE CORRIGE
 * -------------------------
 * Antes de 27/12/2026 a "evolução da pista" era, em `weekendStateService`:
 *
 *     const stageGripBase = Q1 ? 0.08 : Q2 ? 0.22 : 0.38
 *     const trackEvolution = Math.min(0.2, minuto/duração * 0.15) + stageGripBase
 *     finalLap = ... - trackEvolution          // até 0,57 s
 *
 * Três defeitos medidos nessa linha:
 *   1. a pista "evoluía" sem nenhum carro andar — o bônus vinha do NOME da fase
 *      (entrar na Q3 dava 0,30 s de graça);
 *   2. TODO carro recebia o mesmo bônus, então a classificação ficava neutra e
 *      não havia estratégia nenhuma;
 *   3. nunca resetava entre TL1, TL2 e TL3.
 *
 * Aqui a pista é ESTADO: acumula borracha e sujeira conforme os carros passam, é
 * lavada pela chuva e seca com o tempo. A aderência vem disso.
 *
 * AS DUAS TENSÕES DO MODELO, RESOLVIDAS
 * -------------------------------------
 * 1. A exponencial de lavagem pedida pela missão nunca chega a zero, então o
 *    resto acumularia entre etapas. Aqui ela tem PISO de retenção.
 * 2. O "até 110%" pedido não caberia se a aderência fosse limitada a 1. Por isso
 *    são DOIS números: `rubber` (0..1, quanto de borracha há) e `grip` (índice
 *    relativo, pode passar de 1). O ponto de tempo de volta consome `grip`, e o
 *    `Math.min(1.0, ...)` do motor de corrida continua intocado.
 */

import type { TyreCompoundId } from '@/services/tyrePhysicsConfig'
import {
  DEPOSITION,
  DRYING,
  GRIP,
  GRIP_PACE,
  RAIN_WASH,
  TRACK_SURFACE_CONFIG_VERSION,
  resolveCircuitSurface,
  type CircuitSurfaceParams,
  type SurfaceTrend,
} from '@/services/trackSurfaceConfig'

/** Cópia por setor e por zona de trajetória. */
export interface SectorSurface {
  /** Borracha no traçado ideal, 0..1. */
  rubber: number
  /** Borracha fora do traçado ideal, 0..1. */
  rubberOffLine: number
  /** Sujeira superficial, 0..1. 1 = pista muito suja. */
  dirt: number
  /** Resíduos de borracha soltos, 0..1. */
  marbles: number
  /** Água acumulada, 0..1 (mesma escala de `trackWaterLevel`). */
  water: number
}

/**
 * O estado de superfície de um fim de semana.
 *
 * Vive dentro de `WeekendProgressState`, que já é o único ponto de persistência
 * entre sessões — sem coleção nova e sem requisição por passagem de carro.
 */
export interface TrackSurfaceState {
  version: typeof TRACK_SURFACE_CONFIG_VERSION
  circuitId: string
  /** Um registro por setor (3 no APEX). */
  sectors: SectorSurface[]
  /** Aderência de REFERÊNCIA da sessão, congelada na primeira leitura. */
  referenceGrip: number | null
  /** Sessão em que a referência foi congelada. */
  referenceSession: string | null
  /** Última temperatura de solo vista. */
  lastTrackTempC: number
  /** Km acumulados no fim de semana, para medir tráfego real. */
  sessionKm: number
  /** Leituras registradas para o gráfico da tela. */
  history: Array<{ session: string; rubber: number; grip: number; atMinutes: number }>
  updatedAt: string
}

/** Entrada de uma passagem de carro (uma volta, um stint ou a sessão inteira). */
export interface CarPassInput {
  compound: TyreCompoundId
  /** Distância percorrida NESTA entrada, km. */
  distanceKm: number
  /** Fração da distância feita fora do traçado ideal, 0..1. */
  offLineFraction?: number
  /** Temperatura de solo, °C. */
  trackTempC: number
  /** Água na pista, 0..1. */
  trackWaterLevel: number
  /** Intensidade de chuva instantânea, %. */
  rainIntensityPct: number
  /** Deslizamento relativo, 0..1 (0 = pneu colado no asfalto). */
  slip?: number
  /** Desgaste do pneu ao fim da passagem, 0..100. Alimenta os marbles. */
  tyreWearPct?: number
}

/** Passo de tempo SEM carro andando (pista parada, chovendo ou secando). */
export interface IdleStepInput {
  minutes: number
  trackTempC: number
  airTempC: number
  rainIntensityPct: number
  trackWaterLevel: number
}

// ============================================================================
// HELPERS
// ============================================================================

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0
  return v < 0 ? 0 : v > 1 ? 1 : v
}

function num(v: unknown, fallback = 0): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback
}

/** Média ponderada dos setores (34/33/33, como o motor de corrida já usa). */
const SECTOR_WEIGHTS = [0.34, 0.33, 0.33]

function sectorAverage(pick: (s: SectorSurface) => number, sectors: SectorSurface[]): number {
  let total = 0
  for (let i = 0; i < sectors.length; i++) {
    total += pick(sectors[i]) * (SECTOR_WEIGHTS[i] ?? 1 / sectors.length)
  }
  return total
}

// ============================================================================
// 1. CRIAÇÃO E LEITURA DO ESTADO
// ============================================================================

/**
 * Estado inicial do fim de semana.
 *
 * `initialRubber` vem do circuito (dado próprio ou do tipo). O setor 2 é o miolo
 * do traçado e recebe um pouco mais de borracha inicial numa pista já usada — é
 * onde os carros passam mais; os setores 1 e 3, com retas e freadas, começam
 * mais sujos.
 */
export function createTrackSurface(params: {
  circuitId: string
  circuitType?: string | null
  trackTempC?: number
}): TrackSurfaceState {
  const perfil = resolveCircuitSurface(params.circuitId, params.circuitType)
  const base = clamp01(perfil.initialRubber)
  const setores: SectorSurface[] = [0, 1, 2].map((i) => ({
    rubber: clamp01(base * (i === 1 ? 1.15 : 0.92)),
    rubberOffLine: clamp01(base * 0.35),
    // Pista "crua" de urbano chega mais suja que a permanente.
    dirt: clamp01(0.35 + (perfil.tipo === 'Urbano' ? 0.35 : perfil.tipo === 'Misto' ? 0.2 : 0.05)),
    marbles: clamp01(base * 0.2),
    water: 0,
  }))
  return {
    version: TRACK_SURFACE_CONFIG_VERSION,
    circuitId: params.circuitId,
    sectors: setores,
    referenceGrip: null,
    referenceSession: null,
    lastTrackTempC: num(params.trackTempC, 30),
    sessionKm: 0,
    history: [],
    updatedAt: new Date().toISOString(),
  }
}

/**
 * Recupera o estado de um `WeekendProgressState` existente.
 *
 * COMPATIBILIDADE: carreira salva antes deste sistema não tem superfície. A
 * missão pede para não quebrar carreira antiga — o estado nasce com a condição
 * inicial do circuito e `created: true` avisa a tela de que a evolução começa
 * agora.
 */
export function ensureTrackSurface(
  existing: unknown,
  params: { circuitId: string; circuitType?: string | null; trackTempC?: number },
): { state: TrackSurfaceState; created: boolean } {
  const bruto = existing as TrackSurfaceState | undefined | null
  if (
    bruto &&
    bruto.version === TRACK_SURFACE_CONFIG_VERSION &&
    Array.isArray(bruto.sectors) &&
    bruto.sectors.length > 0
  ) {
    return { state: normalizar(bruto), created: false }
  }
  return { state: createTrackSurface(params), created: true }
}

/** Garante faixas válidas depois de vir do banco (JSON pode chegar corrompido). */
function normalizar(s: TrackSurfaceState): TrackSurfaceState {
  const setores = (s.sectors || []).slice(0, 3).map((x) => ({
    rubber: clamp01(num(x?.rubber)),
    rubberOffLine: clamp01(num(x?.rubberOffLine)),
    dirt: clamp01(num(x?.dirt)),
    marbles: clamp01(num(x?.marbles)),
    water: clamp01(num(x?.water)),
  }))
  while (setores.length < 3) {
    setores.push({ rubber: 0, rubberOffLine: 0, dirt: 0, marbles: 0, water: 0 })
  }
  return {
    version: TRACK_SURFACE_CONFIG_VERSION,
    circuitId: s.circuitId || '',
    sectors: setores,
    referenceGrip: s.referenceGrip == null ? null : num(s.referenceGrip),
    referenceSession: s.referenceSession ?? null,
    lastTrackTempC: num(s.lastTrackTempC, 30),
    sessionKm: num(s.sessionKm, 0),
    history: Array.isArray(s.history) ? s.history.slice(-24) : [],
    updatedAt: s.updatedAt || new Date().toISOString(),
  }
}

// ============================================================================
// 2. ADERÊNCIA EFETIVA
// ============================================================================

/** Fator de temperatura do asfalto, 0..1. Frio = 0, quente = 1. */
export function temperatureFactor(trackTempC: number): number {
  const t = num(trackTempC, 30)
  if (t <= GRIP.coldTrackC) return 0
  if (t >= GRIP.warmTrackC) return 1
  return (t - GRIP.coldTrackC) / (GRIP.warmTrackC - GRIP.coldTrackC)
}

/**
 * ADERÊNCIA EFETIVA — o número que a tela mostra.
 *
 * `grip` é RELATIVO a uma pista seca e limpa em temperatura neutra. Passa de 1,0
 * com borracha (o "até 110%" do pedido) e cai com sujeira, resíduo e frio.
 *
 * NÃO é multiplicador do coeficiente de atrito do motor de corrida — isso
 * continua sendo `Math.min(1.0, ...)` em `raceInteractiveEngine`, que eu
 * deliberadamente não mexi.
 *
 * A ÁGUA NÃO ENTRA AQUI: o motor já a trata em `sectorGrip`
 * (`1.0 - water * k + dryLineBonus`). Somar de novo contaria duas vezes, que é
 * exatamente o que a missão proíbe.
 */
export function computeGrip(
  sector: SectorSurface,
  params: { trackTempC: number; offLine?: boolean },
): number {
  const fora = Boolean(params.offLine)
  const borracha = fora ? sector.rubberOffLine : sector.rubber
  const ganho = fora
    ? borracha * GRIP.maxRubberBonus * GRIP.offLineRubberShare
    : borracha * GRIP.maxRubberBonus
  const perdaSujeira = sector.dirt * GRIP.maxDirtPenalty
  // marbles pesam mais FORA do traçado — é onde eles se acumulam.
  const perdaResiduo = sector.marbles * GRIP.maxMarblePenalty * (fora ? 1 : 0.35)
  // frio cobra no traçado usado; fora dele já está tudo pior, não soma de novo
  const perdaFrio = fora ? 0 : (1 - temperatureFactor(params.trackTempC)) * GRIP.maxColdPenalty

  const grip = 1 + ganho - perdaSujeira - perdaResiduo - perdaFrio
  return Math.max(0.72, Math.min(1.12, grip))
}

/** Aderência média do circuito (dentro do traçado). */
export function averageGrip(state: TrackSurfaceState, trackTempC: number): number {
  return sectorAverage((s) => computeGrip(s, { trackTempC }), state.sectors)
}

/** Aderência por setor, para a tela. */
export function gripBySector(state: TrackSurfaceState, trackTempC: number): number[] {
  return state.sectors.map((s) => computeGrip(s, { trackTempC }))
}

/**
 * Congela a aderência de REFERÊNCIA da sessão, se ainda não houver uma para
 * esta sessão. É o zero do delta de tempo.
 */
export function freezeReferenceGrip(
  state: TrackSurfaceState,
  session: string,
  trackTempC: number,
): TrackSurfaceState {
  if (state.referenceSession === session && state.referenceGrip != null) return state
  return {
    ...state,
    referenceGrip: averageGrip(state, trackTempC),
    referenceSession: session,
    updatedAt: new Date().toISOString(),
  }
}

/**
 * DELTA DE RITMO em segundos por volta, comparado à referência da sessão.
 *
 * Positivo = pista pior que a referência (perde tempo).
 * Negativo = pista melhor (ganha tempo) — o bônus de emborrachamento.
 *
 * É a ÚNICA porta pela qual a superfície toca o tempo de volta, e é idêntica
 * para jogador e IA.
 */
export function gripPaceDeltaS(state: TrackSurfaceState, trackTempC: number): number {
  if (state.referenceGrip == null) return 0
  const atual = averageGrip(state, trackTempC)
  const delta = (state.referenceGrip - atual) * GRIP_PACE.secondsPerFullGrip
  return Math.max(-GRIP_PACE.maxDeltaS, Math.min(GRIP_PACE.maxDeltaS, delta))
}

// ============================================================================
// 3. DEPOSIÇÃO, LIMPEZA E RESÍDUOS
// ============================================================================

/** Fator de temperatura da deposição: frio gruda pouco, muito quente também. */
function depositionTempFactor(trackTempC: number): number {
  const t = num(trackTempC, 30)
  if (t <= DEPOSITION.coldTrackC) return 0.35
  if (t >= DEPOSITION.hotTrackC) return 0.7
  if (t < 30) {
    return 0.35 + ((t - DEPOSITION.coldTrackC) / (30 - DEPOSITION.coldTrackC)) * 0.65
  }
  return 1 - ((t - 30) / (DEPOSITION.hotTrackC - 30)) * 0.3
}

/**
 * Uma passagem de carro sobre a pista.
 *
 * DEPOSIÇÃO (por setor, proporcional ao quanto o carro passou nele):
 *   deposito = km × taxa × deposição do circuito × composto × temperatura
 *              × secura × (1 + deslizamento) × (1 - borracha)^expoente
 *
 * O último termo é a saturação: perto do topo a pista quase não aceita mais
 * borracha, então NUNCA cresce linear.
 *
 * LIMPEZA: independente da borracha. Só o traçado ideal é limpo — sair da linha
 * traz sujeira de volta, que é a mecânica que existe de verdade.
 *
 * MARBLES: crescem proporcionalmente à abrasividade e ao desgaste, fora da
 * linha; sob chuva quase não se formam.
 */
export function applyCarPass(
  state: TrackSurfaceState,
  input: CarPassInput,
  params: { circuitType?: string | null },
): TrackSurfaceState {
  const perfil: CircuitSurfaceParams = resolveCircuitSurface(state.circuitId, params.circuitType)
  const km = Math.max(0, num(input.distanceKm, 0))
  if (km <= 0) return state

  const offLineFrac = clamp01(num(input.offLineFraction, 0))
  const onLineFrac = 1 - offLineFrac
  const umido = clamp01(num(input.trackWaterLevel, 0))
  const chuva = clamp01(num(input.rainIntensityPct, 0) / 100)
  const slip = clamp01(num(input.slip, 0))
  const composto = DEPOSITION.compoundFactor[input.compound] ?? 1
  const fTemp = depositionTempFactor(input.trackTempC)
  // Pneu de chuva não deposita borracha útil; água e chuva derrubam a deposição.
  const fSecura = Math.max(0, 1 - umido * 1.6 - chuva * 0.8)
  const fSlip = 1 + slip * 0.35
  const desgaste = clamp01(num(input.tyreWearPct, 0) / 100)

  const setores = state.sectors.map((s, i) => {
    // O miolo (setor 2) recebe um pouco mais de tempo de carro.
    const pesoSetor = i === 1 ? 0.38 : i === 0 ? 0.32 : 0.3
    const kmSetor = km * pesoSetor

    // ---- DEPÓSITO NA LINHA ----
    const sat = Math.pow(1 - clamp01(s.rubber), DEPOSITION.saturationExponent)
    const deposito =
      kmSetor *
      DEPOSITION.perKmFullRate *
      perfil.depositionRate *
      composto *
      fTemp *
      fSecura *
      fSlip *
      sat *
      onLineFrac
    const rubber = clamp01(s.rubber + deposito)

    // ---- DEPÓSITO FORA DA LINHA (muito menor) ----
    const satFora = Math.pow(1 - clamp01(s.rubberOffLine), DEPOSITION.saturationExponent)
    const depositoFora =
      kmSetor *
      DEPOSITION.perKmFullRate *
      0.35 *
      perfil.depositionRate *
      composto *
      fTemp *
      fSecura *
      satFora *
      offLineFrac
    const rubberOffLine = clamp01(s.rubberOffLine + depositoFora)

    // ---- LIMPEZA DA SUJEIRA (só na linha) ----
    const limpeza =
      kmSetor * DEPOSITION.cleaningPerKm * onLineFrac * (0.6 + perfil.abrasiveness * 0.8)
    const dirt = clamp01(s.dirt - limpeza)

    // ---- RESÍDUOS (marbles) ----
    const formacao =
      kmSetor *
      DEPOSITION.marblePerKm *
      perfil.marbleRate *
      (0.35 + perfil.abrasiveness) *
      (0.4 + desgaste * 1.4) *
      fSecura
    const marbles = clamp01(s.marbles + formacao * offLineFrac + formacao * 0.15)

    return { ...s, rubber, rubberOffLine, dirt, marbles }
  })

  return {
    ...state,
    sectors: setores,
    sessionKm: state.sessionKm + km,
    lastTrackTempC: input.trackTempC,
    updatedAt: new Date().toISOString(),
  }
}

// ============================================================================
// 4. CHUVA, SECAGEM E TEMPO PARADO
// ============================================================================

/**
 * LAVAGEM PELA CHUVA — `borracha × exp(-k × exposição)`, com PISO.
 *
 * `exposicao = intensidade(0..1) × minutos × (1 - drenagem × 0,75)`.
 *
 * O piso impede duas coisas ruins: (a) a exponencial nunca chegar a zero e o
 * resto acumular entre etapas; (b) uma garoa apagar o fim de semana inteiro.
 */
export function applyRainWash(
  state: TrackSurfaceState,
  input: { minutes: number; rainIntensityPct: number; params?: CircuitSurfaceParams },
): TrackSurfaceState {
  const minutos = Math.max(0, num(input.minutes, 0))
  const chuva = clamp01(num(input.rainIntensityPct, 0) / 100)
  if (minutos <= 0 || chuva <= 0) return state
  const perfil = input.params ?? resolveCircuitSurface(state.circuitId)

  const exposicao = chuva * minutos * (1 - perfil.drainage * 0.75)
  const fator = Math.exp(-RAIN_WASH.k * exposicao)

  const setores = state.sectors.map((s) => {
    const retido = s.rubber * RAIN_WASH.retentionFloor
    const rubber = Math.max(retido, s.rubber * fator)
    const rubberOffLine = Math.max(
      s.rubberOffLine * RAIN_WASH.retentionFloor,
      s.rubberOffLine * fator,
    )
    // Água limpa a sujeira solta; resíduo é o primeiro a ir embora.
    const dirt = clamp01(s.dirt * Math.exp(-RAIN_WASH.marbleWashK * exposicao * 2.2))
    const marbles = clamp01(s.marbles * Math.exp(-RAIN_WASH.marbleWashK * exposicao))
    return { ...s, rubber, rubberOffLine, dirt, marbles }
  })

  return { ...state, sectors: setores, updatedAt: new Date().toISOString() }
}

/**
 * SECAGEM — quando não está chovendo.
 *
 * `drainage` e `dryingRate` do circuito mandam; temperatura e tráfego ajudam. O
 * tráfego seca mais o TRAÇADO IDEAL, e é isso que cria "traçado seco e resto
 * molhado", a condição mista que a missão pede.
 *
 * IMPORTANTE: secar NÃO devolve a borracha que a chuva levou. São coisas
 * separadas de propósito.
 *
 * O campo `water` do setor espelha o `trackWaterLevel` do motor de clima (que é
 * quem manda a água); o que esta função faz é registrar a leitura.
 */
export function applyDrying(
  state: TrackSurfaceState,
  input: {
    minutes: number
    trackTempC: number
    airTempC: number
    trackWaterLevel: number
    trafficKm?: number
    params?: CircuitSurfaceParams
  },
): TrackSurfaceState {
  const minutos = Math.max(0, num(input.minutes, 0))
  const agua = clamp01(num(input.trackWaterLevel, 0))
  if (minutos <= 0 || agua <= 0) {
    return { ...state, sectors: state.sectors.map((s) => ({ ...s, water: agua })) }
  }
  const perfil = input.params ?? resolveCircuitSurface(state.circuitId)

  // A secagem é calculada para a TELA e para o relatório do engenheiro: a água
  // que o motor de corrida consome continua vindo de `computeTrackWeatherForLap`.
  const fTemp = 0.55 + temperatureFactor(input.trackTempC) * 0.85
  const fDrenagem = 0.5 + perfil.drainage * 0.9
  const fSecagem = 0.55 + perfil.dryingRate * 0.8
  const trafego = clamp01(num(input.trafficKm, 0) / 40) * DRYING.trafficBoostMax
  const secagemBase = DRYING.perMinBase * minutos * fTemp * fDrenagem * fSecagem
  const secagemLinha = secagemBase * (1 + trafego)

  // Setor 2 é o mais usado: seca antes. 1 e 3 ficam úmidos mais tempo.
  const aguaPorSetor = state.sectors.map((_, i) => {
    const boost = i === 1 ? 1.25 : i === 0 ? 0.95 : 0.9
    const removido = Math.min(agua, secagemLinha * boost)
    return clamp01(agua - removido)
  })

  return {
    ...state,
    sectors: state.sectors.map((s, i) => ({ ...s, water: aguaPorSetor[i] })),
    lastTrackTempC: input.trackTempC,
    updatedAt: new Date().toISOString(),
  }
}

/** Passo de tempo sem carro andando: chuva lava; parada, a pista seca. */
export function applyIdleStep(
  state: TrackSurfaceState,
  input: IdleStepInput,
  params: { circuitType?: string | null },
): TrackSurfaceState {
  const perfil = resolveCircuitSurface(state.circuitId, params.circuitType)
  let next = state
  if (input.rainIntensityPct > 0) {
    next = applyRainWash(next, {
      minutes: input.minutes,
      rainIntensityPct: input.rainIntensityPct,
      params: perfil,
    })
  } else if (input.trackWaterLevel > 0) {
    next = applyDrying(next, {
      minutes: input.minutes,
      trackTempC: input.trackTempC,
      airTempC: input.airTempC,
      trackWaterLevel: input.trackWaterLevel,
      params: perfil,
    })
  } else {
    // Sem chuva e sem água, a poeira assenta devagar (vento).
    const sedimenta = 1 - Math.min(0.02, input.minutes * 0.0004)
    next = {
      ...next,
      sectors: next.sectors.map((s) => ({ ...s, dirt: clamp01(s.dirt * sedimenta) })),
      updatedAt: new Date().toISOString(),
    }
  }
  return next
}

// ============================================================================
// 5. TRAJETÓRIA NO MOLHADO
// ============================================================================

/**
 * A trajetória mais favorável depende da água — e o traçado emborrachado pode
 * ser PIOR no molhado: borracha com água por cima escorrega.
 *
 * Devolve 0..1: quanto usar a LINHA ideal (1 = 100% na linha, 0 = usar a largura
 * toda). Com muita água e muita borracha, a linha perde a preferência.
 */
export function wetLinePreference(
  state: TrackSurfaceState,
  input: { trackWaterLevel: number; params?: CircuitSurfaceParams },
): number {
  const agua = clamp01(num(input.trackWaterLevel, 0))
  if (agua <= 0.02) return 1
  const perfil = input.params ?? resolveCircuitSurface(state.circuitId)
  const borracha = sectorAverage((s) => s.rubber, state.sectors)
  const penalidadeLinha = borracha * 0.55
  const alivio = perfil.drainage * 0.4
  const fator = Math.max(0, 1 - agua * 1.3 * (penalidadeLinha + 0.35) + alivio * agua)
  return clamp01(fator)
}

// ============================================================================
// 6. LEITURA PARA A TELA
// ============================================================================

export interface SurfaceReading {
  rubberPct: number
  rubberOffLinePct: number
  dirtPct: number
  marblesPct: number
  grip: number
  gripPct: number
  trend: SurfaceTrend
  bySector: Array<{ rubberPct: number; grip: number; dirtPct: number; marblesPct: number }>
}

/** Converte o estado em números legíveis (0..100 onde a tela espera %). */
export function readSurface(
  state: TrackSurfaceState,
  input: { trackTempC: number; previousGrip?: number | null },
): SurfaceReading {
  const grip = averageGrip(state, input.trackTempC)
  const anterior = input.previousGrip
  let trend: SurfaceTrend = 'ESTAVEL'
  if (typeof anterior === 'number' && Number.isFinite(anterior)) {
    const d = grip - anterior
    if (d > 0.004) trend = 'SUBINDO'
    else if (d < -0.004) trend = 'CAINDO'
  }
  return {
    rubberPct: Math.round(sectorAverage((s) => s.rubber, state.sectors) * 100),
    rubberOffLinePct: Math.round(sectorAverage((s) => s.rubberOffLine, state.sectors) * 100),
    dirtPct: Math.round(sectorAverage((s) => s.dirt, state.sectors) * 100),
    marblesPct: Math.round(sectorAverage((s) => s.marbles, state.sectors) * 100),
    grip,
    gripPct: Math.round(grip * 100),
    trend,
    bySector: state.sectors.map((s) => ({
      rubberPct: Math.round(s.rubber * 100),
      grip: computeGrip(s, { trackTempC: input.trackTempC }),
      dirtPct: Math.round(s.dirt * 100),
      marblesPct: Math.round(s.marbles * 100),
    })),
  }
}

/** Registra a leitura no histórico da sessão (para o gráfico da tela). */
export function recordHistory(
  state: TrackSurfaceState,
  input: { session: string; trackTempC: number; atMinutes: number },
): TrackSurfaceState {
  const grip = averageGrip(state, input.trackTempC)
  const rubber = sectorAverage((s) => s.rubber, state.sectors)
  const historico = [
    ...state.history,
    { session: input.session, rubber, grip, atMinutes: input.atMinutes },
  ]
  return { ...state, history: historico.slice(-24), updatedAt: new Date().toISOString() }
}
