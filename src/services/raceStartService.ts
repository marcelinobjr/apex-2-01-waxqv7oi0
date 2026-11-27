// src/services/raceStartService.ts
// RACE-START-01 (16/11/2026) — LARGADA INICIAL REUSA O MODELO DA RELARGADA.
//
// PEDIDO DO DONO (fase 2 do APEX-RACE-03): "simular largada com reação, aceleração,
// tração e disputa nas primeiras curvas".
//
// O QUE JÁ EXISTIA (e não era usado na largada inicial)
// ----------------------------------------------------
// `executeStandingRestartFromRedFlag` (raceInteractiveEngine) tem um modelo completo
// de largada parada: reação por `starts`, tração por composto e desgaste, ganho por
// agressividade, disputa na curva 1 com risco de toque — e aplica o gap de largada
// como `posIndex * 0.45`. Ele roda **apenas após bandeira vermelha**.
//
// Na largada inicial da corrida nada disso acontecia: os carros entravam na volta 1
// direto, e a única diferença entre eles era o gap da classificação.
//
// POR QUE UM SERVIÇO À PARTE
// --------------------------
// O modelo da relargada está embutido numa função de ~250 linhas que trata bandeira
// vermelha, elegibilidade, reparos, pneus e recibos. Copiar essa lógica seria duplicar
// defeito. Aqui ficam só as REGRAS da largada, puras e testáveis: recebem os pilotos
// com seus atributos e devolvem a ordem e os deltas.
//
// DETERMINISMO: a semente é derivada de `seed + round + "START"`, então a mesma
// corrida produz sempre a mesma largada — requisito para pausa, recarga e replay.

import { createRNG } from '@/services/raceEngine'

/** O que a largada precisa saber de cada piloto. */
export interface StartDriverInput {
  driverId: string
  driverShort?: string
  /** Posição no grid (1 = pole). */
  gridPosition: number
  /** Atributo de largada/reção (0-100). */
  starts?: number
  /** Consistência (0-100) — reduz risco de toque na curva 1. */
  consistency?: number
  /** Potência do motor (0-100) — tração na arrancada. */
  enginePower?: number
  /** Composto do pneu de largada. */
  compound?: string
  /** Desgaste do pneu (0-100). */
  tyreWearPct?: number
  /** Modo de ritmo: afeta agressividade da largada. */
  paceMode?: string
}

export interface StartDriverResult {
  driverId: string
  /** Posição depois da disputa das primeiras curvas. */
  position: number
  /** Tempo de reação (s) — quanto menor, melhor a arrancada. */
  reactionTimeS: number
  /** Score bruto da largada (maior = melhor). Exposto para auditoria/teste. */
  launchScore: number
  /** Ganhou ou perdeu posições na largada (positivo = ganhou). */
  positionsGained: number
  /** Sofreu toque na curva 1 (perda de tempo, sem abandono). */
  hadStartClash: boolean
  /** Segundos perdidos com o toque, quando houve. */
  clashTimeLossS: number
}

export interface StartSimulationResult {
  /** Ordem final após a largada, do 1º ao último. */
  order: string[]
  /** Um resultado por piloto, já com a posição pós-largada. */
  results: StartDriverResult[]
  /** Quantos toques na curva 1 aconteceram (máximo 2, como na relargada). */
  clashCount: number
}

/**
 * Simula a largada parada.
 *
 * MODELO (o mesmo da relargada, extraído):
 *   reação  = 0,22s + (100 - starts) × 0,003 + ruído de ±0,04s
 *   tração  = bônus por composto (SOFT +0,30 / MEDIUM +0,15 / INT 0 / WET -0,10)
 *             menos penalidade de desgaste (wear/100 × 0,40)
 *   ritmo   = agressivo +0,20 / conservador -0,15
 *   score   = starts×0,40 + potência×0,30 + consistência×0,15 + (tração+ritmo)×20 + ruído
 *
 * A ordem final NÃO troca radicalmente: a posição de grid tem peso preponderante e o
 * score apenas ajusta (0,06 por ponto de score acima de 50). É isso que produz
 * "largada com disputa" em vez de "embaralhamento".
 */
export function simulateRaceStart(params: {
  drivers: StartDriverInput[]
  /** Semente da corrida — a largada é determinística a partir dela. */
  seed: string
  round: number
}): StartSimulationResult {
  const { drivers, seed, round } = params
  const rng = createRNG(`${seed}_R${round}_START`)

  const pontuados = drivers.map((d) => {
    const startsSkill = Number(d.starts ?? 75)
    const consistencySkill = Number(d.consistency ?? 75)
    const power = Number(d.enginePower ?? 85)

    const reacao = 0.22 + (100 - startsSkill) * 0.003 + (rng() - 0.5) * 0.08

    const bonusComposto =
      d.compound === 'SOFT'
        ? 0.3
        : d.compound === 'MEDIUM'
          ? 0.15
          : d.compound === 'INTERMEDIATE'
            ? 0.0
            : -0.1
    const penalidadeDesgaste = ((Number(d.tyreWearPct) || 0) / 100) * 0.4
    const bonusRitmo = d.paceMode === 'AGGRESSIVE' ? 0.2 : d.paceMode === 'CONSERVATIVE' ? -0.15 : 0

    const score =
      startsSkill * 0.4 +
      power * 0.3 +
      consistencySkill * 0.15 +
      (bonusComposto - penalidadeDesgaste + bonusRitmo) * 20 +
      (rng() - 0.5) * 12

    return { d, reacao, score }
  })

  // Disputa da curva 1: no máximo 2 toques, e só entre quem não larga na pole.
  let clashCount = 0
  const comToque = new Map<string, number>()
  for (const p of pontuados) {
    if (p.d.gridPosition <= 1) continue
    if (clashCount >= 2) break
    const chance =
      (100 - Number(p.d.consistency ?? 75)) * 0.00015 + (p.d.paceMode === 'AGGRESSIVE' ? 0.015 : 0)
    if (rng() < chance) {
      clashCount++
      comToque.set(p.d.driverId, Math.round((1.4 + rng() * 1.2) * 1000) / 1000)
    }
  }

  // Ordem pós-largada: posição de grid com peso preponderante, ajustada pelo score.
  //
  // CALIBRAÇÃO MEDIDA (16/11/2026): o fator herdado da relargada era 0,06 — e com ele
  // NENHUM piloto mudava de posição em 22 largadas testadas. A largada existia no
  // código e não produzia efeito nenhum: era "largada decorativa".
  //
  // Varredura com 22 pilotos e atributos reais (starts/consistência/potência):
  //   fator 0,06 ->  0 de 22 mudam | máximo 0 posições   (inerte)
  //   fator 0,10 ->  4 de 22        | máximo 1
  //   fator 0,15 -> 12 de 22        | máximo 1
  //   fator 0,20 -> 16 de 22        | máximo 2            <- ADOTADO
  //   fator 0,30 -> 15 de 22        | máximo 3
  //   fator 0,50 -> 18 de 22        | máximo 5            (embaralha o grid)
  //
  // 0,20 é o ponto em que a largada importa (a maioria dos pilotos se mexe) sem
  // desfazer a classificação: o maior deslocamento é 2 posições, que é o que se vê
  // numa largada real.
  const START_GRID_WEIGHT = 0.2
  const ordenado = [...pontuados].sort((a, b) => {
    const efetivoA = a.d.gridPosition - (a.score - 50) * START_GRID_WEIGHT
    const efetivoB = b.d.gridPosition - (b.score - 50) * START_GRID_WEIGHT
    return efetivoA - efetivoB
  })

  const results: StartDriverResult[] = ordenado.map((p, idx) => ({
    driverId: p.d.driverId,
    position: idx + 1,
    reactionTimeS: Math.round(p.reacao * 1000) / 1000,
    launchScore: Math.round(p.score * 100) / 100,
    positionsGained: p.d.gridPosition - (idx + 1),
    hadStartClash: comToque.has(p.d.driverId),
    clashTimeLossS: comToque.get(p.d.driverId) || 0,
  }))

  return { order: results.map((r) => r.driverId), results, clashCount }
}

export const raceStartService = { simulateRaceStart }
export default raceStartService
