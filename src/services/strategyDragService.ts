/**
 * APEX GP Manager 2.0 — STRAT-DRAG-01 (27/12/2026)
 *
 * A LÓGICA do editor interativo de estratégia, separada da tela.
 *
 * PEDIDO DO DONO, palavra por palavra:
 *   "a edição da estratégia esta ruim, melhora pra mim, quero poder construir a
 *    estratégia que eu quiser de modo fácil, interativo, toutch ou mouse e
 *    dinâmico. ... nas estratégias quero a opinião do engenheiro e os motivos.
 *    visualmente, podemos usar a imagem dos pneus"
 *
 * O QUE ESTE ARQUIVO FAZ (e por que tem prova em harness)
 * ------------------------------------------------------
 * O editor antigo era uma lista de cards com `<input type=number>` por parada:
 * funcionava por DIGITAÇÃO. Nada de arrastar, nada de ver a volta mudar no
 * desenho. Aqui a interação é POR GESTO — arrastar com mouse, dedo ou setas —
 * e todo gesto passa por estas funções puras:
 *
 *   moverParada / trocarComposto / adicionarParada / removerParada
 *
 * Todas devolvem stints CONSISTENTES (sem buraco, sem sobreposição, sem stint de
 * zero volta) ou o MOTIVO de não dar. A tela não calcula plano nenhum.
 *
 * PROVA: fuzz de 20.000 gestos em `work/apex-strat/teste2.mjs` — zero planos
 * inconsistentes. O pino vai onde o jogador solta e os vizinhos se ajustam.
 */

import type { TyreCompoundExtended } from '@/services/raceInteractiveModel'
import type { StrategyEntry, StrategyStintVisual } from '@/services/strategyEditorService'

/** Voltas mínimas de um stint. Abaixo disto o stint não existe na prática. */
export const MIN_STINT_LAPS = 2

/** Resultado de um gesto: ou a estratégia nova, ou o motivo de não dar. */
export type ResultadoGesto =
  | { ok: true; stints: StrategyStintVisual[] }
  | { ok: false; motivo: string }

/**
 * Recalcula `endLap` e `laps` de todos os stints a partir de `plannedStartLap`.
 * O último stint sempre termina em `totalLaps`.
 */
export function recalcularStints(
  stints: StrategyStintVisual[],
  totalLaps: number,
): StrategyStintVisual[] {
  const ordenados = [...stints].sort((a, b) => a.plannedStartLap - b.plannedStartLap)
  return ordenados.map((s, i) => {
    const inicio = s.plannedStartLap
    const fim = i < ordenados.length - 1 ? ordenados[i + 1].plannedStartLap - 1 : totalLaps
    return {
      ...s,
      stintIndex: i,
      plannedStartLap: inicio,
      endLap: fim,
      laps: Math.max(1, fim - inicio + 1),
    }
  })
}

/**
 * MOVE a parada que começa o stint `indiceStint` para `novaVolta`.
 *
 * `indiceStint` é o índice do stint que COMEÇA depois da parada (1, 2, 3…). O
 * stint 0 começa sempre na volta 1 e não se move.
 *
 * O PINO VAI ONDE O JOGADOR SOLTOU. A primeira versão recusava o gesto quando o
 * destino invadia um vizinho, e isto é péssimo numa tela de arrasto: o dedo
 * solta e NADA acontece. Aqui o destino é limitado ao que o plano permite e os
 * vizinhos se ajustam sozinhos, cada um mantendo o mínimo de voltas.
 */
export function moverParada(params: {
  stints: StrategyStintVisual[]
  indiceStint: number
  novaVolta: number
  totalLaps: number
}): ResultadoGesto {
  const { stints, indiceStint, novaVolta, totalLaps } = params
  if (!Array.isArray(stints) || stints.length < 2) {
    return { ok: false, motivo: 'A estratégia precisa de ao menos uma parada.' }
  }
  if (indiceStint <= 0 || indiceStint >= stints.length) {
    return { ok: false, motivo: 'A largada (volta 1) não se move: arraste a parada, não o início.' }
  }

  const atual = [...stints]
    .map((s) => ({ ...s }))
    .sort((a, b) => a.plannedStartLap - b.plannedStartLap)
  const n = atual.length

  // Faixa em que a fronteira pode existir, contando que TODO stint tenha
  // MIN_STINT_LAPS voltas: antes dela precisam caber `indiceStint` stints,
  // depois dela os restantes.
  const minGlobal = 1 + indiceStint * MIN_STINT_LAPS
  const maxGlobal = totalLaps - (n - indiceStint) * MIN_STINT_LAPS + 1
  if (maxGlobal < minGlobal) {
    return {
      ok: false,
      motivo: `${totalLaps} voltas não comportam ${n} stints de ${MIN_STINT_LAPS} voltas cada.`,
    }
  }

  const alvo = Math.max(minGlobal, Math.min(maxGlobal, Math.round(novaVolta)))
  atual[indiceStint].plannedStartLap = alvo

  // Empurra para TRÁS: cada anterior precisa terminar antes do seguinte.
  for (let i = indiceStint - 1; i >= 0; i--) {
    if (atual[i].plannedStartLap > atual[i + 1].plannedStartLap - MIN_STINT_LAPS) {
      atual[i].plannedStartLap = atual[i + 1].plannedStartLap - MIN_STINT_LAPS
    }
  }
  // A largada é fixa na volta 1.
  if (atual[0].plannedStartLap < 1) {
    const excedente = 1 - atual[0].plannedStartLap
    for (let i = 0; i <= indiceStint; i++) atual[i].plannedStartLap += excedente
  }
  // Empurra para a FRENTE: cada seguinte começa no mínimo MIN voltas depois.
  atual[0].plannedStartLap = 1
  for (let i = 1; i < n; i++) {
    if (atual[i].plannedStartLap < atual[i - 1].plannedStartLap + MIN_STINT_LAPS) {
      atual[i].plannedStartLap = atual[i - 1].plannedStartLap + MIN_STINT_LAPS
    }
  }
  // Se a cadeia empurrou o último além do fim, comprime do fim para o começo.
  const tetoUltimo = totalLaps - MIN_STINT_LAPS + 1
  if (atual[n - 1].plannedStartLap > tetoUltimo) {
    atual[n - 1].plannedStartLap = tetoUltimo
    for (let i = n - 2; i >= 1; i--) {
      if (atual[i].plannedStartLap > atual[i + 1].plannedStartLap - MIN_STINT_LAPS) {
        atual[i].plannedStartLap = atual[i + 1].plannedStartLap - MIN_STINT_LAPS
      }
    }
  }

  return { ok: true, stints: recalcularStints(atual, totalLaps) }
}

/**
 * TROCA o composto de um stint (0 = o primeiro). Não altera voltas: muda cor,
 * tempo e o estoque físico exigido — que a validação existente continua vendo.
 */
export function trocarComposto(params: {
  stints: StrategyStintVisual[]
  indiceStint: number
  composto: TyreCompoundExtended
  totalLaps: number
}): ResultadoGesto {
  const { stints, indiceStint, composto, totalLaps } = params
  if (!Array.isArray(stints) || indiceStint < 0 || indiceStint >= stints.length) {
    return { ok: false, motivo: 'Stint inválido.' }
  }
  const proximos = stints.map((s, i) =>
    i === indiceStint
      ? { ...s, compound: composto, tyreSetId: undefined, tyreSetLabel: undefined }
      : { ...s },
  )
  return { ok: true, stints: recalcularStints(proximos, totalLaps) }
}

/** ACRESCENTA uma parada, dividindo o stint mais longo ao meio. */
export function adicionarParada(params: {
  stints: StrategyStintVisual[]
  totalLaps: number
}): ResultadoGesto {
  const { totalLaps } = params
  const atual = recalcularStints(params.stints, totalLaps)
  if (atual.length === 0) return { ok: false, motivo: 'Estratégia vazia.' }

  let alvo = 0
  for (let i = 1; i < atual.length; i++) {
    if (atual[i].laps > atual[alvo].laps) alvo = i
  }
  if (atual[alvo].laps < MIN_STINT_LAPS * 2) {
    return {
      ok: false,
      motivo: `Não cabe outra parada: nenhum stint tem ${MIN_STINT_LAPS * 2}+ voltas para dividir.`,
    }
  }
  const inicio = atual[alvo].plannedStartLap
  const meio = inicio + Math.floor(atual[alvo].laps / 2)
  const novo: StrategyStintVisual = {
    stintIndex: 0,
    plannedStartLap: meio,
    endLap: totalLaps,
    laps: 1,
    compound: atual[alvo].compound === 'SOFT' ? 'MEDIUM' : 'SOFT',
  }
  return { ok: true, stints: recalcularStints([...atual, novo], totalLaps) }
}

/** REMOVE a parada que começa o stint `indiceStint` (1, 2, 3…). */
export function removerParada(params: {
  stints: StrategyStintVisual[]
  indiceStint: number
  totalLaps: number
}): ResultadoGesto {
  const { stints, indiceStint, totalLaps } = params
  const atual = recalcularStints(stints, totalLaps)
  if (atual.length <= 1) {
    return { ok: false, motivo: 'Não há parada para remover.' }
  }
  if (indiceStint <= 0 || indiceStint >= atual.length) {
    return { ok: false, motivo: 'Esta parada não pode ser removida.' }
  }
  const restantes = atual.filter((_, i) => i !== indiceStint)
  return { ok: true, stints: recalcularStints(restantes, totalLaps) }
}

// ============================================================================
// O ENGENHEIRO — opinião e MOTIVOS
// ============================================================================

export type EngenheiroVeredito = 'RECOMENDADA' | 'ALTERNATIVA' | 'ARRISCADA' | 'INVALIDA'

export interface EngenheiroParecer {
  veredito: EngenheiroVeredito
  /** Uma frase: o que ele acha desta estratégia. */
  titulo: string
  /** OS MOTIVOS — é o que o dono pediu ("a opinião do engenheiro e os motivos"). */
  motivos: string[]
  /** Diferença estimada para a melhor opção, em segundos. null = não calculável. */
  deltaParaMelhorS: number | null
}

/**
 * Compara uma estratégia com as OUTRAS do mesmo carro e com o contexto da prova,
 * e devolve o parecer com os motivos.
 *
 * NÃO inventa número: quando não há tempo estimado, o parecer é qualitativo e
 * diz por quê. Um engenheiro que chuta número é pior que um que explica o que
 * sabe — e o dono pediu os MOTIVOS, não uma nota.
 */
export function parecerDoEngenheiro(params: {
  entrada: StrategyEntry
  todas: StrategyEntry[]
  totalLaps: number
  chuvaProvavel: boolean
  /** Compostos com estoque físico disponível para este carro. */
  compostosDisponiveis: TyreCompoundExtended[]
}): EngenheiroParecer {
  const { entrada, todas, totalLaps, chuvaProvavel, compostosDisponiveis } = params
  const motivos: string[] = []

  // --- 1. Estoque vem primeiro: invalida qualquer elogio ---
  if (entrada.operationalIssues.length > 0) {
    return {
      veredito: 'INVALIDA',
      titulo: 'Não dá para largar com esta: o estoque não cobre o plano.',
      motivos: entrada.operationalIssues,
      deltaParaMelhorS: null,
    }
  }

  const temChuvaNoPlano = entrada.stints.some(
    (s) => s.compound === 'INTERMEDIATE' || s.compound === 'WET',
  )
  if (!chuvaProvavel && !entrada.regulationOk && !temChuvaNoPlano) {
    motivos.push(
      'A regra do GP exige dois compostos secos diferentes; este plano usa um só. É infração.',
    )
  }

  // --- 2. Composição ---
  const paradas = entrada.stints.length - 1
  const compostos = entrada.stints.map((s) => s.compound)
  const usaMacio = compostos.includes('SOFT')
  const usaDuro = compostos.includes('HARD')
  const duracoes = entrada.stints.map((s) => s.laps)
  const stintMaisLongo = Math.max(...duracoes)
  const stintMaisCurto = Math.min(...duracoes)

  motivos.push(
    `${paradas} parada${paradas === 1 ? '' : 's'} em ${totalLaps} voltas: ${entrada.stints
      .map((s) => `${s.compound.charAt(0)}(${s.laps}v)`)
      .join(' → ')}.`,
  )

  if (stintMaisLongo > totalLaps * 0.6 && paradas === 0) {
    motivos.push(
      `Um stint de ${stintMaisLongo} voltas sem parada é longo demais: a degradação cobra caro no fim.`,
    )
  }
  if (stintMaisCurto < MIN_STINT_LAPS * 2) {
    motivos.push(
      `Tem um stint de só ${stintMaisCurto} voltas — parada que não paga o próprio custo.`,
    )
  }

  // --- 3. Comparação de tempo (só quando calculável) ---
  const comTempo = todas.filter((e) => typeof e.estimatedRaceTimeSec === 'number')
  let delta: number | null = null
  if (typeof entrada.estimatedRaceTimeSec === 'number' && comTempo.length > 1) {
    const melhor = Math.min(...comTempo.map((e) => e.estimatedRaceTimeSec as number))
    delta = entrada.estimatedRaceTimeSec - melhor
    if (delta <= 0.05) {
      motivos.push('É a mais rápida das opções na conta de tempo — leva vantagem na pista.')
    } else {
      motivos.push(
        `Perde ${delta.toFixed(1)} s para a opção mais rápida (${melhor.toFixed(1)} s totais).`,
      )
    }
  } else {
    motivos.push(
      'Sem tempo de volta por composto medido no treino, não dá para comparar em segundos — o parecer aqui é por comportamento.',
    )
  }

  // --- 4. Chuva ---
  if (chuvaProvavel && !temChuvaNoPlano) {
    motivos.push(
      'A previsão indica chuva e o plano é todo seco: se molhar, você para de qualquer forma, com pneu errado.',
    )
  }
  if (!chuvaProvavel && temChuvaNoPlano) {
    motivos.push('O plano usa pneu de chuva num GP previsto seco: só se molhar de surpresa.')
  }

  // --- 5. Estoque ---
  const faltando = compostos.filter((c) => !compostosDisponiveis.includes(c))
  if (faltando.length > 0) {
    motivos.push(`Sem jogo disponível de ${faltando.join(', ')} no estoque.`)
  }

  // --- 6. Veredito ---
  let veredito: EngenheiroVeredito = 'ALTERNATIVA'
  let titulo = 'Plano viável. Serve como alternativa.'
  if (!entrada.regulationOk && !chuvaProvavel) {
    veredito = 'INVALIDA'
    titulo = 'Plano fora do regulamento do GP.'
  } else if (delta !== null && delta <= 0.05) {
    veredito = 'RECOMENDADA'
    titulo = 'É a que eu levaria: a mais rápida na conta e dentro do regulamento.'
  } else if (usaMacio && paradas >= 2 && stintMaisLongo > totalLaps * 0.4) {
    veredito = 'ARRISCADA'
    titulo = 'Rápida, mas cobra o preço: muito tempo em pneu macio.'
  } else if (delta !== null && delta < 4) {
    veredito = 'ALTERNATIVA'
    titulo = `Boa opção: fica ${delta.toFixed(1)} s atrás da melhor, com comportamento diferente.`
  }

  if (usaDuro && paradas <= 1) {
    motivos.push('Começar e terminar em duro é o plano que menos sofre com desgaste.')
  }

  return { veredito, titulo, motivos, deltaParaMelhorS: delta }
}

/** Rótulo curto do veredito, para a etiqueta na tela. */
export const ENGENHEIRO_LABEL: Record<EngenheiroVeredito, string> = {
  RECOMENDADA: 'Recomendada pelo engenheiro',
  ALTERNATIVA: 'Alternativa válida',
  ARRISCADA: 'Arriscada',
  INVALIDA: 'Não recomendada',
}
