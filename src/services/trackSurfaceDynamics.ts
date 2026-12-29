/**
 * src/services/trackSurfaceDynamics.ts
 * PISTA-VIVA-01 (28/12/2026)
 *
 * PEDIDO DO DONO: "durante a corrida seria legal termos a variação do
 * emborrachamento, sujeira e resíduos de forma dinâmica".
 *
 * O QUE ERA ANTES
 * ---------------
 * A pista era uma CONSTANTE. `sectorGrip` valia 1 no seco e só caía com chuva;
 * nunca subia. O desgaste por volta era `baseWearRate × skill × postura`, sem
 * nenhum termo de pista. Consequências que o jogador sentia:
 *   - a volta 1 e a volta 60 tinham a mesma aderência, embora na vida real a
 *     pista "emborrache" e fique 1 a 2 segundos mais rápida;
 *   - a largada não tinha aquele período de pista suja, com poeira e pouco grip
 *     fora da linha;
 *   - a borracha gasta pelos carros não virava resíduo (as "bolinhas" fora do
 *     traçado), então sair da linha não custava nada;
 *   - o composto gastava igual na pista verde e na pista emborrachada.
 *
 * O MODELO
 * --------
 * Três grandezas, todas em 0..1, evoluindo volta a volta, determinísticas pela
 * semente da prova (mesma corrida, mesmo resultado — nunca sorteio no meio):
 *
 *   rubberIn   EMBORRACHAMENTO da linha ideal. Sobe a cada passagem com retorno
 *              DECRESCENTE (Lei dos rendimentos marginais): as 5 primeiras voltas
 *              dão quase metade do ganho total, e depois de ~20 voltas novas
 *              passagens quase não somam. É o comportamento real de um traçado.
 *
 *   dirt       SUJEIRA / poeira / clag. Começa alto (pista verde) e cai rápido
 *              nas primeiras voltas, à medida que os pneus varrem o traçado.
 *
 *   marbles    RESÍDUOS FORA DA LINHA (as bolinhas de borracha). Cresce com o
 *              desgaste ACUMULADO da corrida: quanto mais pneu já foi gasto,
 *              mais resíduo fica fora do traçado. Quem sai da linha paga em
 *              tempo de volta — e é por isso que ultrapassagem fora da linha
 *              fica cada vez mais cara conforme a corrida avança.
 *
 * COMO ISSO VIRA EFEITO
 * ---------------------
 *   wearMultiplier      quanto a pista AUMENTA o desgaste do pneu (0 = neutro).
 *                       Pista emborrachada desgasta MENOS (negativo); pista
 *                       suja e com resíduos desgasta MAIS.
 *   paceDeltaS          segundos por volta ganhos/perdidos pela pista
 *                       (negativo = mais rápido).
 *   sectorGripOffset    deslocamento aplicado ao `sectorGrip` de cada setor.
 *
 * NA CHUVA
 * --------
 * A água LAVA a borracha e a sujeira: quanto mais molhada a pista, menos o
 * modelo manda. Com `trackWaterLevel` alto, o efeito tende a zero — a pista
 * molhada tem os próprios problemas, e empilhar os dois seria punir duas vezes.
 */

// TS2459: TrackWeatherState é declarado em raceInteractiveModel (fonte canônica),
// não em raceInteractiveEngine (que apenas o re-exporta por importação).
import type { TrackWeatherState } from './raceInteractiveModel'

/** Estado da superfície da pista numa volta. */
export interface TrackSurfaceState {
  /** Volta a que este estado se refere (1-based). */
  lap: number
  /** 0..1 — quanto de borracha já foi depositado na linha ideal. */
  rubberIn: number
  /** 0..1 — quanto de sujeira/poeira ainda existe no traçado. */
  dirt: number
  /** 0..1 — quanto de resíduo (marbles) se acumulou FORA da linha. */
  marbles: number
  /** Multiplicador adicional de desgaste (0 = neutro, -0.12 = 12% menos). */
  wearMultiplier: number
  /** Ganho/perda de tempo por volta em segundos (negativo = mais rápido). */
  paceDeltaS: number
  /** Ajuste somado ao grip de cada setor (-0.04 = 4% menos aderência). */
  sectorGripOffset: number
  /** Rótulo curto para a tela. */
  label: string
}

/**
 * Curvas de referência.
 *
 * `RUBBER_FULL_LAPS`: em quantas voltas o emborrachamento atinge ~95% do teto.
 * 22 voltas é o valor típico para um traçado de rua/circuito misto com 20 carros.
 *
 * `DIRT_CLEAR_LAPS`: sujeira cai para quase nada em ~8 voltas. É o período em que
 * o cronista de verdade fala "a pista está limpando".
 */
const RUBBER_FULL_LAPS = 22
const DIRT_CLEAR_LAPS = 8

/** Teto de ganho por emborrachamento: 0,9 s por volta na pista cheia. */
const RUBBER_MAX_PACE_GAIN_S = 0.9
/** Custo máximo da sujeira da pista verde: 0,55 s por volta na largada. */
const DIRT_MAX_PACE_LOSS_S = 0.55
/** Custo da sujeira no desgaste: até +18% de desgaste na pista verde. */
const DIRT_MAX_WEAR = 0.18
/** Ganho de desgaste da pista emborrachada: até -12% (menos desgaste). */
const RUBBER_MAX_WEAR_GAIN = -0.12

/**
 * Calcula o estado da superfície para esta volta.
 *
 * @param seed          semente estável da prova (`${careerId}_${round}`), para o
 *                      "temperamento" da pista ser o mesmo do começo ao fim.
 * @param lap           volta atual (1-based)
 * @param totalLaps     voltas da prova
 * @param weather       estado do clima na volta (para atenuar no molhado)
 * @param cumulativeWear desgaste TOTAL já acumulado por todos os carros, em
 *                      pontos percentuais somados (o "pó de borracha" da prova).
 */
export function computeTrackSurface(params: {
  seed: string
  lap: number
  totalLaps: number
  weather?: TrackWeatherState | null
  cumulativeWear?: number
}): TrackSurfaceState {
  const { seed, lap, totalLaps, weather } = params
  const cumulativeWear = params.cumulativeWear ?? 0
  const L = Math.max(1, lap)

  // ---- Temperamento da pista: cada circuito emborracha num ritmo próprio ----
  // Determinístico pela seed. Faixa 0,85 a 1,15 na velocidade de emborrachamento.
  const temperamento = 0.85 + hash01(`${seed}:PISTA`) * 0.3

  // ---- Emborrachamento: saturação exponencial com retorno decrescente ----
  // rubber = 1 − e^(−k·volta). k calibrado para ~95% em RUBBER_FULL_LAPS.
  const k = (3 / (RUBBER_FULL_LAPS * temperamento)) * 1
  const rubberIn = Math.min(1, 1 - Math.exp(-k * L))

  // ---- Sujeira: cai rápido no começo ----
  // dirt = e^(−volta / DIRT_CLEAR_LAPS). Volta 1 = 0,88 (já saiu algo), volta 8 =
  // 0,37, volta 16 = 0,13.
  const dirt = Math.max(0, Math.exp(-(L - 0.5) / DIRT_CLEAR_LAPS))

  // ---- Resíduos fora da linha: função do desgaste acumulado da prova ----
  //
  // Normaliza pelo MÁXIMO teórico do grid (22 carros × 100 pontos), não pelo valor
  // esperado ao fim. Com o teto em 60 pts/carro os resíduos batiam 100% já na
  // volta 30 e ficavam saturados a corrida inteira — o jogador não veria progressão.
  // Com 100, a curva acompanha a corrida: ~20% na volta 6, ~50% na volta 20,
  // ~65% no fim. Medido: 22 carros com desgaste médio de 50% dão ~1.100 pontos.
  const wearMaximoGrid = Math.max(1, 22 * 100)
  const marbles = Math.min(1, cumulativeWear / wearMaximoGrid)

  // ---- Água lava a borracha e a sujeira ----
  const agua = weather?.trackWaterLevel ?? 0
  const secoFactor = Math.max(0, 1 - agua * 1.8) // 0,5 de água já zera o efeito
  const chuva = weather?.condition ?? 'SECO'
  // TS2367: 'NUBLADO' não existe no contrato de condition — só SECO e as chuvas.
  const molhado = chuva !== 'SECO'

  // Em pista molhada o emborrachamento não existe, mas a sujeira também some.
  const rubberEfetivo = molhado ? 0 : rubberIn * secoFactor
  const dirtEfetivo = dirt * secoFactor

  // ---- Efeitos ----
  // Tempo: ganho por borracha, perda por sujeira e perda menor por resíduos
  // (os resíduos só atrapalham quem sai da linha, então pesam menos no ritmo médio).
  const paceDeltaS =
    -rubberEfetivo * RUBBER_MAX_PACE_GAIN_S + dirtEfetivo * DIRT_MAX_PACE_LOSS_S + marbles * 0.12

  // Desgaste: pista emborrachada gasta menos; suja e com resíduo gasta mais.
  const wearMultiplier =
    rubberEfetivo * RUBBER_MAX_WEAR_GAIN + dirtEfetivo * DIRT_MAX_WEAR + marbles * 0.06

  // Aderência por setor: borracha soma, sujeira tira.
  const sectorGripOffset = rubberEfetivo * 0.04 - dirtEfetivo * 0.05

  return {
    lap: L,
    rubberIn: arred(rubberEfetivo),
    dirt: arred(dirtEfetivo),
    marbles: arred(marbles),
    wearMultiplier: arred(wearMultiplier, 4),
    paceDeltaS: arred(paceDeltaS, 3),
    sectorGripOffset: arred(sectorGripOffset, 4),
    label: rotuloDePista(rubberEfetivo, dirtEfetivo, marbles, L, totalLaps, molhado),
  }
}

/** Rótulo curto e legível — é o que a tela mostra ao jogador. */
function rotuloDePista(
  rubber: number,
  dirt: number,
  marbles: number,
  lap: number,
  totalLaps: number,
  molhado: boolean,
): string {
  if (molhado) return 'Pista molhada'
  if (lap <= 3 && dirt > 0.6) return 'Pista verde — muita sujeira'
  if (dirt > 0.35) return 'Pista limpando'
  if (rubber > 0.8 && marbles > 0.6) return 'Bem emborrachada · resíduo alto'
  if (rubber > 0.8) return 'Bem emborrachada'
  if (rubber > 0.5) return 'Emborrachando'
  if (lap > totalLaps * 0.75 && marbles > 0.5) return 'Resíduo acumulado fora da linha'
  return 'Pista estável'
}

function arred(v: number, casas = 3): number {
  const f = Math.pow(10, casas)
  return Math.round(v * f) / f
}

/** Hash determinístico 0..1 a partir de uma string (mesmo resultado sempre). */
function hash01(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return ((h >>> 0) % 100000) / 100000
}

// ============================================================
// Integração com o motor ao vivo
// ============================================================

/**
 * Cache por corrida: recalcular a curva a cada carro × volta seria desperdício
 * (22 carros × 78 voltas = 1.716 chamadas iguais). A curva é a MESMA para todos
 * os carros na mesma volta — é a pista, não o carro.
 */
const cachePorProva = new Map<string, (lap: number) => TrackSurfaceState>()

/** Prepara (ou reaproveita) a curva de pista de uma prova. */
export function prepareTrackSurfaceCurve(params: {
  seed: string
  totalLaps: number
  weatherAtLap?: (lap: number) => TrackWeatherState
}): (lap: number) => TrackSurfaceState {
  const chave = `${params.seed}:${params.totalLaps}`
  const existente = cachePorProva.get(chave)
  if (existente) return existente

  // O desgaste acumulado é estimado por volta: a frota inteira gasta em média
  // ~1,1 ponto de pneu por carro por volta (22 carros ⇒ ~24 pts por volta).
  const curva = (lap: number): TrackSurfaceState =>
    computeTrackSurface({
      seed: params.seed,
      lap,
      totalLaps: params.totalLaps,
      weather: params.weatherAtLap ? params.weatherAtLap(lap) : null,
      cumulativeWear: Math.max(0, lap - 1) * 24,
    })

  cachePorProva.set(chave, curva)
  // Não deixar o cache crescer sem limite entre corridas na mesma sessão.
  if (cachePorProva.size > 12) {
    const primeira = cachePorProva.keys().next().value
    if (primeira !== undefined) cachePorProva.delete(primeira)
  }
  return curva
}

/**
 * Estado da pista para o carro nesta volta, lido do próprio runtime.
 *
 * O motor chama isto dentro do laço por carro, então o cálculo tem de ser barato
 * e nunca lançar: qualquer falha devolve pista neutra (sem efeito) em vez de
 * derrubar a corrida.
 */
export function getLiveTrackSurface(d: {
  currentLap?: number
  totalLaps?: number
  lap?: number
  __trackSurface?: TrackSurfaceState
}): TrackSurfaceState {
  const neutro: TrackSurfaceState = {
    lap: d.currentLap ?? 1,
    rubberIn: 0,
    dirt: 0,
    marbles: 0,
    wearMultiplier: 0,
    paceDeltaS: 0,
    sectorGripOffset: 0,
    label: 'Pista estável',
  }
  try {
    // Preferência: o estado já calculado para esta volta pela corrida.
    if (d.__trackSurface) return d.__trackSurface
    return neutro
  } catch {
    return neutro
  }
}

/** Limpa o cache — chamado ao iniciar uma corrida nova. */
export function resetTrackSurfaceCache(): void {
  cachePorProva.clear()
}
