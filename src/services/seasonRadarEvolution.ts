/**
 * UX-08C-FECHAMENTO — Modelo puro de apresentação da aba EVOLUÇÃO do Radar
 * da Temporada.
 *
 * EXTRAÇÃO DELIMITADA: a lógica antes inline no useMemo de
 * SeasonRadarPage.tsx (agregação da temporada) e no renderer (traçado real)
 * foi movida para cá PARA QUE a suíte isolada (R04–R09) exercite EXATAMENTE
 * a lógica usada pela página — nenhuma cópia independente, nenhuma regra
 * nova de pontuação. `buildAccumulatedCurves` (serviço canônico) permanece
 * intocado e é a única fonte dos acumulados.
 *
 * SEMÂNTICA CENTRAL (defeito corrigido): resultado AUSENTE não é resultado
 * ZERO.
 *   - Rodada sem nenhuma contribuição real → actualCum permanece null.
 *   - Contribuição real igual a zero é RESULTADO VÁLIDO e entra na soma
 *     (nunca `if (c.actualCum)` — isso descartaria zero).
 *   - A projeção (expectedCum) é sempre numérica e não muda de regra.
 */
import { buildAccumulatedCurves, type RadarSubjectRound } from './seasonRadarProjection'

/** Um ponto do gráfico de evolução (projeção sempre numérica; real pode faltar). */
export interface EvolutionPt {
  round: number
  expectedCum: number
  actualCum: number | null
}

/**
 * Agrega N séries por rodada. Para uma única série o resultado é a própria
 * curva do serviço (identidade) — a página usa este ÚNICO caminho para os
 * três escopos (Temporada inteira / Por equipe / Por piloto).
 *
 * Regras R04–R07/R08: todas as contribuições reais ausentes numa rodada
 * mantêm actualCum null; contribuição zero entra na soma; contribuições
 * numéricas somam os acumulados já produzidos pelo serviço.
 */
export function aggregateAccumulatedCurves(seriesLists: RadarSubjectRound[][]): EvolutionPt[] {
  const roundMap = new Map<number, EvolutionPt>()
  for (const series of seriesLists) {
    for (const c of buildAccumulatedCurves(series)) {
      const cur: EvolutionPt = roundMap.get(c.round) ?? {
        round: c.round,
        expectedCum: 0,
        actualCum: null,
      }
      cur.expectedCum += c.expectedCum
      if (c.actualCum !== null) {
        cur.actualCum = (cur.actualCum ?? 0) + c.actualCum
      }
      roundMap.set(c.round, cur)
    }
  }
  return [...roundMap.values()].sort((a, b) => a.round - b.round)
}

/** Último valor real presente (null = nenhum resultado oficial ainda). */
export function lastActualOf(chart: EvolutionPt[]): number | null {
  return [...chart].reverse().find((c) => c.actualCum !== null)?.actualCum ?? null
}

/** Ponto real associado à sua rodada original (índice dentro do chart). */
export interface RealSegmentPoint {
  index: number
  round: number
  value: number
}

/**
 * Divide a série real em SEGMENTOS contíguos (R09): uma lacuna null entre
 * resultados interrompe o traçado — nada é interpolado ou fabricado. Um
 * segmento de um único ponto é marcador isolado (R05/R06), inclusive
 * valendo zero.
 */
export function splitRealSegments(chart: EvolutionPt[]): RealSegmentPoint[][] {
  const segments: RealSegmentPoint[][] = []
  let current: RealSegmentPoint[] = []
  const flush = () => {
    if (current.length > 0) {
      segments.push(current)
      current = []
    }
  }
  chart.forEach((c, index) => {
    if (c.actualCum === null) {
      flush()
      return
    }
    current.push({ index, round: c.round, value: c.actualCum })
  })
  flush()
  return segments
}
