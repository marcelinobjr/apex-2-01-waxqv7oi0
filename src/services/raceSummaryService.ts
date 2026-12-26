/**
 * APEX GP Manager 2.0 — RACE-SUMMARY-01 (25/12/2026)
 *
 * RESUMO DA CORRIDA PARA O JOGADOR.
 *
 * PEDIDO DO DONO:
 *   "no final da corrida, quando correr ou simular, seria interessante termos um
 *    resumo da corrida, como aquele que vc fez pra mim da corrida da Austrália"
 *
 * O QUE ELE QUERIA
 * ----------------
 * Não uma segunda tabela de classificação — isso a página de resultado já tem.
 * O que falta é a LEITURA da corrida do ponto de vista de quem joga: de onde
 * saiu, onde chegou, o que cada parada custou em pneu, e o que a estratégia
 * entregou. Na Austrália esse resumo foi feito à mão; aqui ele nasce do que o
 * motor já grava.
 *
 * FONTE ÚNICA DOS DADOS
 * ---------------------
 * Nada é estimado aqui. Tudo sai de `interactiveSessionState` gravado pelo
 * próprio motor na homologação:
 *   - `stintLedger`      -> composto, voltas, desgaste ao sair de cada stint
 *   - `pitStopsHistory`  -> volta da parada, tempo de troca, espera, perda total
 *   - `startGridPos`     -> posição de largada (já com o pit lane aplicado)
 *   - `currentPosition`  -> posição final
 *   - `dnfReason`/`dnfLap` -> abandono
 *
 * REGRA DE HONESTIDADE
 * --------------------
 * O que não existir aparece como ausente com motivo — nunca com zero inventado.
 * Uma corrida sem `stintLedger` (dados antigos) diz que o pneu não foi
 * registrado naquele evento, em vez de mostrar "0% de desgaste".
 */

import type { InteractiveRaceSessionState } from './raceInteractiveModel'

/** Curva de desgaste do motor — a MESMA que decide o ritmo na corrida. */
export const TYRE_CLIFF_START_PCT = 70
export const TYRE_WEAR_FREE_UNTIL_PCT = 30
export const TYRE_WEAR_RATE_GENTLE = 0.015
export const TYRE_WEAR_RATE_CLIFF = 0.06

/**
 * Perda de tempo por volta, em segundos, para um dado desgaste.
 *
 * TYRE-PACE-CLIFF-01: o trecho do cliff ACUMULA a base dos 30-70%. Antes ele
 * recomeçava do zero e a curva caía (75% era mais rápido que 70%).
 */
export function tyrePacePenaltyS(wearPct: number): number {
  const w = Number(wearPct) || 0
  const atCliff = (TYRE_CLIFF_START_PCT - TYRE_WEAR_FREE_UNTIL_PCT) * TYRE_WEAR_RATE_GENTLE
  // TYRE-CLIFF-LIMIAR-01: limite INCLUSIVO, igual ao motor. Este arquivo tinha
  // ficado com `>` enquanto o motor já usava `>=` — os dois concordavam por
  // acaso nos pontos testados, porque a curva é contínua, mas o rótulo de um
  // stint de 70,0% exato saía diferente em cada lado.
  if (w >= TYRE_CLIFF_START_PCT) {
    return atCliff + (w - TYRE_CLIFF_START_PCT) * TYRE_WEAR_RATE_CLIFF
  }
  if (w > TYRE_WEAR_FREE_UNTIL_PCT) {
    return (w - TYRE_WEAR_FREE_UNTIL_PCT) * TYRE_WEAR_RATE_GENTLE
  }
  return 0
}

/** Classificação do stint perante o cliff. */
export type StintVerdict = 'ZONA_BOA' | 'DESGASTE_CONTROLADO' | 'PASSOU_DO_CLIFF'

export interface ResumoStint {
  compound: string
  startLap: number
  endLap: number
  laps: number
  /** Desgaste ao sair do stint (%). `null` quando o motor não registrou. */
  wearAtEndPct: number | null
  /** Perda estimada por volta no fim do stint (s), pela curva do motor. */
  pacePenaltyAtEndS: number | null
  /** Como o stint terminou: parada, abandono ou bandeirada. */
  endedBy: string
  /** Veredito contra o cliff. */
  verdict: StintVerdict | null
}

export interface ResumoParada {
  lap: number
  previousCompound: string
  installedCompound: string
  crewTimeS: number
  /** Espera por parada dupla (companheiro no box). */
  waitingTimeS: number
  totalLossS: number
  isDoubleStack: boolean
}

/** Furo de pneu registrado na corrida. */
export interface ResumoFuro {
  lap: number
  sector: number | null
  /** O furo foi consequência de chegar a 100% de desgaste? */
  porDesgasteTotal: boolean
  description: string
}

export interface ResumoCarro {
  driverId: string
  driverShort: string
  driverName: string
  carIndex: number
  /**
   * Furos do carro. Vazio quando não houve — e um carro que chega a 100% de
   * desgaste SEMPRE fura (TYRE-PUNCTURE-AT-100), então aqui não existe "chegou
   * a 100% e escapou".
   */
  punctures: ResumoFuro[]
  /** Posição de largada (já considera a saída do pit lane). */
  startPosition: number | null
  /** Posição final. `null` se abandonou sem classificação. */
  finishPosition: number | null
  /** Posições ganhas (positivo = ganhou). `null` sem largada registrada. */
  positionsGained: number | null
  status: string
  dnfLap: number | null
  dnfReason: string | null
  pitStops: ResumoParada[]
  stints: ResumoStint[]
  /** Composto de largada e de chegada, para a manchete do resumo. */
  startCompound: string | null
  endCompound: string | null
  /** Total de voltas lideradas, quando o motor tiver registrado. */
  lapsLed: number | null
  /** O stint que passou do cliff, se houve. */
  stintAlemDoCliff: ResumoStint | null
  /** Ganhou o GP? */
  isWinner: boolean
}

/**
 * De onde saiu o resumo.
 * - `LIVE`: do `interactiveSessionState` (detalhe completo: pneus, paradas).
 * - `RESULTADO`: do resultado homologado (sem livro de pneus; o evento não
 *   registrou o estado ao vivo).
 * - `INDISPONIVEL`: não há nem um nem outro.
 */
export type ResumoOrigem = 'LIVE' | 'RESULTADO' | 'INDISPONIVEL'

export interface ResumoCorrida {
  /** Há dados suficientes para mostrar o resumo. */
  disponivel: boolean
  /** Fonte do resumo — a tela usa isto para não prometer detalhe de pneu. */
  origem?: ResumoOrigem
  /** Por que não há, quando for o caso. */
  motivoIndisponivel: string | null
  totalLaps: number
  /** Pilotos dos quais o motor tem estado (a equipe do jogador, no mínimo). */
  carros: ResumoCarro[]
  /**
   * A lição da corrida, montada a partir dos números: quem parou antes do cliff
   * e quem esticou além dele. `null` quando não há base para afirmar.
   */
  licao: string | null
}

const COMPOUND_LABEL: Record<string, string> = {
  SOFT: 'Macio',
  MEDIUM: 'Médio',
  HARD: 'Duro',
  INTERMEDIATE: 'Intermediário',
  WET: 'Chuva',
}

export function compoundLabel(compound: string | null | undefined): string {
  if (!compound) return '—'
  return COMPOUND_LABEL[compound] || compound
}

function num(v: unknown): number | null {
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) ? n : null
}

/** Veredito de um stint contra o cliff. */
export function stintVerdict(wearAtEndPct: number | null): StintVerdict | null {
  if (wearAtEndPct == null) return null
  // Limite INCLUSIVO: o cliff "começa em" 70%, então 70,0% já é o topo da
  // janela boa e a partir daí o pneu está no trecho caro. Usar `>` aqui fazia
  // um stint de 70,0% exato aparecer como confortável.
  if (wearAtEndPct >= TYRE_CLIFF_START_PCT) return 'PASSOU_DO_CLIFF'
  if (wearAtEndPct > TYRE_WEAR_FREE_UNTIL_PCT) return 'DESGASTE_CONTROLADO'
  return 'ZONA_BOA'
}

/**
 * Monta o resumo a partir do estado interativo homologado.
 *
 * Só entram carros da EQUIPE DO JOGADOR (`isPlayerTeam`). O resumo é sobre a
 * corrida dele; a classificação completa já existe na mesma página, e repetir
 * 22 pilotos aqui seria a "tela repetitiva" que ele não quer.
 */
/** Linha do resultado oficial, como `raceResults` a grava. */
export interface RaceResultRowResumo {
  driverId: string
  driverName?: string
  teamName?: string
  position?: number
  gridPosition?: number
  startPosition?: number
  points?: number
  status?: string
  dnfLap?: number
  dnfReason?: string
  classified?: boolean
  /**
   * Quantas posições o piloto ganhou/perdeu (negativo = perdeu).
   * MEDIDO: é o que o resultado guarda; a posição de largada NÃO está lá.
   */
  gridDelta?: number
}

export interface ResumoOpcoes {
  winnerDriverId?: string | null
  /** Fallback quando não há `interactiveSessionState` no evento. */
  raceResults?: RaceResultRowResumo[] | null
  /** Quais pilotos são da equipe do jogador (ids). */
  playerDriverIds?: string[] | null
  totalLaps?: number | null
}

/**
 * RESUMO A PARTIR DO RESULTADO OFICIAL (sem estado ao vivo).
 *
 * Usa só o que o resultado homologado registra: largada, chegada, status,
 * pontos. NÃO inventa pneu, parada ou desgaste — o cartão mostra a ausência com
 * o motivo, que é a regra de honestidade do serviço.
 */
function buildSummaryFromRaceResults(
  rows: RaceResultRowResumo[],
  opcoes: ResumoOpcoes,
): ResumoCorrida {
  const meus = new Set(opcoes.playerDriverIds || [])
  const doJogador = rows.filter((r) => meus.has(String(r.driverId)))
  if (doJogador.length === 0) {
    return {
      disponivel: false,
      motivoIndisponivel:
        'Este evento não registrou o detalhamento da corrida e não foi possível identificar seus pilotos no resultado.',
      totalLaps: opcoes.totalLaps ?? 0,
      carros: [],
      licao: null,
      origem: 'INDISPONIVEL',
    }
  }

  const carros: ResumoCarro[] = doJogador.map((r) => {
    const finishPosition = num(r.position)
    const abandonou = String(r.status || '')
      .toUpperCase()
      .startsWith('DNF')

    // POSIÇÃO DE LARGADA — MEDIDO NO GP DO JAPÃO (26/12/2026): `raceResults`
    // NÃO guarda grid. Guarda `gridDelta` (posições ganhas). Largada =
    // chegada + gridDelta. Sem `gridDelta`, fica `null` — e o cartão mostra
    // "—" em vez de inventar P1.
    const direto = num(r.gridPosition ?? r.startPosition)
    const delta = num((r as { gridDelta?: number }).gridDelta)
    const startPosition =
      direto != null
        ? direto
        : finishPosition != null && delta != null
          ? finishPosition + delta
          : null

    return {
      driverId: String(r.driverId),
      driverShort: String(r.driverId),
      driverName: String(r.driverName || r.driverId),
      carIndex: 1,
      punctures: [],
      startPosition,
      finishPosition: abandonou ? null : finishPosition,
      positionsGained:
        startPosition != null && finishPosition != null && !abandonou
          ? startPosition - finishPosition
          : null,
      status: String(r.status || ''),
      dnfLap: num(r.dnfLap),
      dnfReason: (r.dnfReason as string) || null,
      pitStops: [],
      stints: [],
      startCompound: null,
      endCompound: null,
      lapsLed: null,
      stintAlemDoCliff: null,
      isWinner: Boolean(
        opcoes.winnerDriverId && String(r.driverId) === String(opcoes.winnerDriverId),
      ),
    }
  })

  // A lição sai do que existe: posições ganhas/perdidas. Nunca de pneu, que
  // este evento não registrou.
  const ganhou = carros.filter((c) => (c.positionsGained ?? 0) >= 3)
  const perdeu = carros.filter((c) => (c.positionsGained ?? 0) <= -3)
  let licao: string | null = null
  if (ganhou.length > 0) {
    const c = ganhou[0]
    licao = `${c.driverName} saiu de P${c.startPosition} e chegou em P${c.finishPosition}: ${c.positionsGained} posições ganhas.`
  } else if (perdeu.length > 0) {
    const c = perdeu[0]
    licao = `${c.driverName} largou em P${c.startPosition} e terminou em P${c.finishPosition}: ${Math.abs(c.positionsGained || 0)} posições perdidas.`
  }

  return {
    disponivel: true,
    motivoIndisponivel: null,
    totalLaps: opcoes.totalLaps ?? 0,
    carros,
    licao,
    origem: 'RESULTADO',
  }
}

export function buildRaceSummary(
  estado: InteractiveRaceSessionState | null | undefined,
  opcoes?: ResumoOpcoes,
): ResumoCorrida {
  const vazio: ResumoCorrida = {
    disponivel: false,
    motivoIndisponivel: 'O resumo precisa do estado da corrida gravado na homologação.',
    totalLaps: 0,
    carros: [],
    licao: null,
  }

  // RESUMO-FALLBACK (26/12/2026) — MEDIDO NO GP DO JAPÃO.
  //
  // A página mostrava "O resumo precisa do estado da corrida gravado na
  // homologação." porque aquele evento foi homologado SEM
  // `interactiveSessionState` (rodada 3, Suzuka: `results` tem 13 chaves, mas
  // não essa). O resumo simplesmente não existia para o jogador.
  //
  // Mas o resultado homologado TEM tudo o que a manchete precisa: posição de
  // largada, posição final, status, pontos. O que não existe é o livro de
  // pneus (`stintLedger`) e as paradas — e o serviço já sabe mostrar a ausência
  // deles como "não registrado", sem inventar zero.
  //
  // Então: sem estado ao vivo, monta o resumo do resultado oficial, marcando
  // `origem: 'RESULTADO'` para a tela poder dizer que o detalhe de pneu não foi
  // registrado naquele evento.
  if (!estado || !Array.isArray(estado.drivers) || estado.drivers.length === 0) {
    if (opcoes?.raceResults && opcoes.raceResults.length > 0) {
      return buildSummaryFromRaceResults(opcoes.raceResults, opcoes)
    }
    return vazio
  }

  const doJogador = estado.drivers.filter((d) => d.isPlayerTeam)
  if (doJogador.length === 0) {
    return {
      ...vazio,
      motivoIndisponivel: 'Nenhum carro da sua equipe foi encontrado no estado da corrida.',
    }
  }

  const carros: ResumoCarro[] = doJogador.map((d) => {
    const startPosition = num(d.startGridPos)
    const finishPosition = num(d.currentPosition)
    const abandonou = String(d.status || '').startsWith('DNF')

    const stints: ResumoStint[] = (d.stintLedger || []).map((s) => {
      const wear = num(s.wearAtEndPct)
      return {
        compound: String(s.compound || ''),
        startLap: num(s.startLap) ?? 0,
        endLap: num(s.endLap) ?? 0,
        laps: num(s.laps) ?? 0,
        wearAtEndPct: wear,
        pacePenaltyAtEndS: wear == null ? null : Math.round(tyrePacePenaltyS(wear) * 1000) / 1000,
        endedBy: String(s.endedBy || ''),
        verdict: stintVerdict(wear),
      }
    })

    const pitStops: ResumoParada[] = (d.pitStopsHistory || []).map((p) => ({
      lap: num(p.lap) ?? 0,
      previousCompound: String(p.previousCompound || ''),
      installedCompound: String(p.installedCompound || ''),
      crewTimeS: num(p.crewTimeS) ?? 0,
      waitingTimeS: num((p as { waitingTimeS?: number }).waitingTimeS) ?? 0,
      totalLossS: num(p.totalLossS) ?? 0,
      isDoubleStack: Boolean(p.isDoubleStack),
    }))

    const startCompound = stints[0]?.compound || (d.tyresUsed?.[0] as string) || null
    const endCompound = stints.length
      ? stints[stints.length - 1].compound
      : ((d.tyresUsed?.[d.tyresUsed.length - 1] as string) ?? null)

    const alemDoCliff = stints.find((s) => s.verdict === 'PASSOU_DO_CLIFF') || null

    // TYRE-PUNCTURE-AT-100: os furos vêm do histórico de incidentes do motor.
    // `porDesgasteTotal` marca o furo que é CONSEQUÊNCIA do desgaste (pneu em
    // 100%), separando-o de um furo de detritos. É o que dá sentido à frase do
    // resumo: "esticou até o fim e o pneu estourou", e não "teve azar".
    const punctures: ResumoFuro[] = (estado.incidentsHistory || [])
      .filter((inc) => String(inc.driverId) === String(d.driverId) && inc.type === 'TYRE_PUNCTURE')
      .map((inc) => {
        const desc = String(inc.description || '')
        const wearMatch = desc.match(/100% de desgaste/i)
        return {
          lap: num(inc.lap) ?? 0,
          sector: num(inc.sector),
          porDesgasteTotal: Boolean(wearMatch),
          description: desc || 'Furo de pneu.',
        }
      })

    return {
      driverId: String(d.driverId),
      driverShort: String(d.driverShort || ''),
      driverName: String(d.driverName || d.driverShort || ''),
      carIndex: num(d.carIndex) ?? 1,
      punctures,
      startPosition,
      finishPosition: abandonou ? null : finishPosition,
      positionsGained:
        startPosition != null && finishPosition != null && !abandonou
          ? startPosition - finishPosition
          : null,
      status: String(d.status || ''),
      dnfLap: num(d.dnfLap),
      dnfReason: (d.dnfReason as string) || null,
      pitStops,
      stints,
      startCompound,
      endCompound,
      lapsLed: num((d as { lapsLed?: number }).lapsLed),
      stintAlemDoCliff: alemDoCliff,
      isWinner: Boolean(opcoes?.winnerDriverId && String(d.driverId) === opcoes.winnerDriverId),
    }
  })

  // A lição: compara quem parou antes do cliff com quem esticou além dele.
  // Só afirma quando há dado dos dois lados — nunca por dedução.
  let licao: string | null = null
  const comCliff = carros.filter((c) => c.stintAlemDoCliff)
  const semCliff = carros.filter(
    (c) => c.stints.length > 0 && !c.stintAlemDoCliff && c.positionsGained != null,
  )

  if (comCliff.length > 0) {
    const c = comCliff[0]
    const s = c.stintAlemDoCliff!
    licao =
      `${c.driverShort} esticou o ${compoundLabel(s.compound)} até ${s.wearAtEndPct?.toFixed(1)}% ` +
      `de desgaste na volta ${s.endLap} — ${(s.pacePenaltyAtEndS ?? 0).toFixed(2)}s por volta de perda ` +
      `só de pneu. O cliff começa em ${TYRE_CLIFF_START_PCT}%.`
    if (semCliff.length > 0 && semCliff[0].positionsGained! > 0) {
      const b = semCliff[0]
      licao += ` Já ${b.driverShort} parou dentro da janela e ganhou ${b.positionsGained} posi${b.positionsGained === 1 ? 'ção' : 'ções'}.`
    }
  } else if (carros.every((c) => c.stints.length > 0)) {
    licao = `As duas paradas ficaram dentro da janela: nenhum stint passou dos ${TYRE_CLIFF_START_PCT}% de desgaste.`
  }

  // TYRE-PUNCTURE-AT-100: o furo por desgaste total vira a lição da corrida,
  // porque é a consequência mais concreta da regra — 100% não é "só lento", é
  // pneu estourado. Vem depois da lição do cliff para não a esconder.
  const furoPorDesgaste = carros
    .map((c) => ({ carro: c, furo: c.punctures.find((p) => p.porDesgasteTotal) }))
    .find((x) => x.furo)

  if (furoPorDesgaste?.furo) {
    const { carro, furo } = furoPorDesgaste
    // A lição do cliff já pode ter falado deste mesmo carro e deste mesmo 100%.
    // Repetir "esticou até 100% ... e furou em 100%" é a tela repetitiva que ele
    // não quer, então o furo entra como CONSEQUÊNCIA na mesma frase.
    const mesmoCarroNoCliff = comCliff.length > 0 && comCliff[0].driverShort === carro.driverShort
    if (mesmoCarroNoCliff && licao) {
      licao +=
        ` O pneu não terminou a corrida: furou na volta ${furo.lap}` +
        `${furo.sector ? ` (Setor ${furo.sector})` : ''}.`
    } else {
      const fraseFuro =
        `${carro.driverShort} gastou o pneu até 100% e furou na volta ${furo.lap}` +
        `${furo.sector ? ` (Setor ${furo.sector})` : ''} — a partir de 100% o pneu não termina a corrida.`
      licao = licao ? `${licao} ${fraseFuro}` : fraseFuro
    }
  }

  return {
    disponivel: true,
    origem: 'LIVE',
    motivoIndisponivel: null,
    totalLaps: num(estado.totalLaps) ?? 0,
    carros,
    licao,
  }
}

export const raceSummaryService = {
  buildRaceSummary,
  tyrePacePenaltyS,
  stintVerdict,
  compoundLabel,
}
export default raceSummaryService
