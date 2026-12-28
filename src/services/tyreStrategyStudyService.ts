/**
 * APEX-PNEUS-01 / P5 — PONTE ENTRE O TREINO E A ESTRATÉGIA DE CORRIDA
 *
 * O que este serviço resolve:
 *
 *   1. LEITURA REAL DO TREINO. Pega as voltas efetivamente registradas nos
 *      Treinos Livres (weekendProgress.freePracticeData[TL1|TL2|TL3].stintsHistory)
 *      e deriva, POR CARRO E POR COMPOSTO, o melhor tempo e o número de voltas.
 *      Nada é estimado aqui: se um composto não foi testado, ele aparece como
 *      não medido — nunca com um tempo inventado.
 *
 *   2. COMPARADOR. Para cada estratégia da biblioteca (A/B/C automáticas +
 *      personalizadas) calcula o tempo total usando SÓ os tempos medidos no
 *      treino e a perda de pit-stop canônica do circuito (circuit.perdaPitStopS,
 *      a mesma constante do motor de corrida). Composto sem volta medida torna
 *      a estratégia NÃO COMPARÁVEL — e a UI mostra o motivo, em vez de um número.
 *
 *   3. DEFINIÇÃO. Aplica a estratégia escolhida ao PLANO CANÔNICO do evento
 *      (raceStrategyService.buildPlanFromPreview + persistStrategyPlan) — o
 *      MESMO results.strategyPlan que a corrida lê no gate de largada. Ou seja:
 *      o que o jogador define aqui é o que a corrida usa.
 *
 * Regras respeitadas:
 *   - não cria coleção, campo, endpoint nem migração;
 *   - não consome pneu, não avança relógio, não escreve durante a leitura;
 *   - não altera motor, física, algoritmos de acerto nem cálculo de sweet spot;
 *   - indisponível é dito com motivo, nunca com zero inventado.
 */

import pb from '@/lib/pocketbase/client'
import type { SeasonEventRecord, SeasonRecord } from '@/services/teamManagement'
import type { CareerRecord } from '@/services/career'
import type { Circuit } from '@/data/game'
import { circuits, findCanonicalDriver } from '@/data/game'
import type {
  PhysicalTyreSet,
  RaceStrategyPlan,
  TyreCompoundExtended,
} from '@/services/raceInteractiveModel'
import type { FreePracticeSessionData, PracticeStint } from '@/services/weekendModel'
import {
  buildPlanFromPreview,
  loadPersistedStrategyPlan,
  persistStrategyPlan,
  type DriverStrategyPreview,
} from '@/services/raceStrategyService'
import {
  estimateStrategyTime,
  formatEstimatedTime,
  generateAutoStrategies,
  loadStrategyLibrary,
  strategyEntryToStintPlans,
  type StrategyEntry,
  type StrategyLibrary,
  type StrategySelection,
} from '@/services/strategyEditorService'
import type { CarSetupConfig } from '@/services/raceEngine'

/** Ordem canônica de exibição dos compostos. */
export const COMPOUND_ORDER: TyreCompoundExtended[] = [
  'SOFT',
  'MEDIUM',
  'HARD',
  'INTERMEDIATE',
  'WET',
]

export const COMPOUND_NAME: Record<TyreCompoundExtended, string> = {
  SOFT: 'Soft',
  MEDIUM: 'Medium',
  HARD: 'Hard',
  INTERMEDIATE: 'Intermediário',
  WET: 'Chuva',
}

/** Um composto medido no treino para um carro. */
export interface MedicaoComposto {
  compound: TyreCompoundExtended
  /** Melhor volta registrada com este composto (s). */
  bestLapS: number
  /** Voltas válidas contabilizadas (lapTimeS > 0). */
  laps: number
  /** Stint em que foi medido. */
  stintId: string
  /**
   * DEGRADAÇÃO MEDIDA (s por volta) — a queda de rendimento dentro do stint,
   * calculada das voltas reais deste composto.
   *
   * 0 (zero) é MEDIÇÃO VÁLIDA: significa que o pneu não perdeu rendimento no
   * stint. Só `null` quer dizer "não há base para medir".
   */
  degradacaoSPerLap: number | null
  /** Voltas limpas usadas no cálculo da degradação. */
  baseDegradacaoLaps: number
}

/** Estudo de um carro: o que o treino realmente mediu. */
export interface EstudoCarro {
  carIndex: 1 | 2
  driverId: string
  driverName: string
  /** Melhor volta por composto medido. Composto ausente = não medido. */
  medido: Partial<Record<TyreCompoundExtended, MedicaoComposto>>
  /** Quantas voltas limpas entraram na medição. */
  voltasMedidas: number
  /** Sessões de treino que tinham stint deste carro. */
  sessoesComDado: string[]
  inventory: PhysicalTyreSet[]
}

/** Comparação de uma estratégia para um carro. */
export interface ComparacaoEstrategia {
  entry: StrategyEntry
  carIndex: 1 | 2
  /** Tempo total calculado (s) ou null quando não é comparável. */
  totalS: number | null
  /** Motivo declarado quando não há número. */
  motivo: string | null
  /** Compostos usados pela estratégia que o treino NÃO mediu. */
  compostosSemMedicao: TyreCompoundExtended[]
  /** Perda de pit-stop aplicada (s). */
  pitLossS: number | null
  voltas: number
  /** Total só com ritmo (sem curva de degradação), para comparação. */
  totalSemDegradacaoS: number | null
  /** true quando todos os stints tinham degradação MEDIDA no treino. */
  degradacaoMedida: boolean
}

export interface EstudoPneus {
  status:
    | 'carregando'
    | 'sem-carreira'
    | 'sem-evento'
    | 'sem-treino'
    | 'sem-estoque'
    | 'ok'
    | 'erro'
  motivo?: string
  career: CareerRecord | null
  event: SeasonEventRecord | null
  season: SeasonRecord | null
  circuit: Circuit | null
  totalLaps: number
  isSprint: boolean
  carros: EstudoCarro[]
  library: StrategyLibrary
  selection: StrategySelection
  /** Plano já definido (o que a corrida vai usar). */
  planoDefinido: RaceStrategyPlan | null
  comparacoes: ComparacaoEstrategia[]
  /**
   * Draft canônico montado sobre o estoque REAL do evento. É daqui que sai o
   * plano — a prévia do motor pode voltar sem o cockpit do jogador e gerar
   * `strategyPlan` vazio.
   */
  drafts: DriverStrategyPreview[]
}

export const ESTUDO_VAZIO: EstudoPneus = {
  status: 'carregando',
  career: null,
  event: null,
  season: null,
  circuit: null,
  totalLaps: 0,
  isSprint: false,
  carros: [],
  library: { car1: [], car2: [] },
  selection: { car1: null, car2: null },
  planoDefinido: null,
  comparacoes: [],
  drafts: [],
}

/* ------------------------------------------------------------------ leitura */

function voltasDoStint(stint: PracticeStint): number[] {
  const arr = Array.isArray(stint.laps) ? stint.laps : []
  return arr
    .map((l) => (typeof l?.lapTimeS === 'number' ? l.lapTimeS : 0))
    .filter((v) => Number.isFinite(v) && v > 0)
}

/**
 * Lê o treino do fim de semana e devolve, por carro, o melhor tempo medido em
 * cada composto. Fonte: stintsHistory registrado pelo motor do TL — a mesma
 * estrutura que o FreePracticeSessionPage grava. Nada é recalculado aqui.
 */
/**
 * DEGRADAÇÃO MEDIDA dentro de UM stint, em segundos por volta.
 *
 * Compara a média das 2 primeiras voltas limpas com a das 2 últimas e divide
 * pela distância entre as janelas. Só devolve número com pelo menos 4 voltas
 * limpas: abaixo disso a "queda" seria ruído de uma volta.
 *
 * Nada de coeficiente fixo por composto — a curva vem do stint real.
 * Devolve 0 quando o pneu NÃO perdeu rendimento: zero é medição, não ausência.
 */
export function degradacaoDoStint(tempos: number[]): { sPerLap: number | null; baseLaps: number } {
  const limpos = tempos.filter((t) => Number.isFinite(t) && t > 0)
  if (limpos.length < 4) return { sPerLap: null, baseLaps: limpos.length }
  const janela = Math.min(2, Math.floor(limpos.length / 2))
  const inicio = limpos.slice(0, janela)
  const fim = limpos.slice(limpos.length - janela)
  const mediaInicio = inicio.reduce((a, b) => a + b, 0) / inicio.length
  const mediaFim = fim.reduce((a, b) => a + b, 0) / fim.length
  const distancia = limpos.length - janela
  if (distancia <= 0) return { sPerLap: null, baseLaps: limpos.length }
  const sPerLap = (mediaFim - mediaInicio) / distancia
  // Melhora ao longo do stint não é degradação: normaliza para 0.
  return { sPerLap: Math.max(0, sPerLap), baseLaps: limpos.length }
}

function medirDosStints(stints: PracticeStint[]): {
  medido: Partial<Record<TyreCompoundExtended, MedicaoComposto>>
  voltas: number
} {
  const medido: Partial<Record<TyreCompoundExtended, MedicaoComposto>> = {}
  let voltas = 0
  for (const stint of stints) {
    const tempos = voltasDoStint(stint)
    if (tempos.length === 0) continue
    voltas += tempos.length
    const melhor = Math.min(...tempos)
    const comp = stint.compound as TyreCompoundExtended
    const atual = medido[comp]
    const deg = degradacaoDoStint(tempos)
    if (!atual) {
      medido[comp] = {
        compound: comp,
        bestLapS: melhor,
        laps: tempos.length,
        stintId: stint.id,
        degradacaoSPerLap: deg.sPerLap,
        baseDegradacaoLaps: deg.baseLaps,
      }
    } else {
      // Fica com a curva medida em mais voltas limpas (mais confiável).
      const usarNova = deg.sPerLap != null && deg.baseLaps > (atual.baseDegradacaoLaps ?? 0)
      medido[comp] = {
        ...atual,
        bestLapS: Math.min(atual.bestLapS, melhor),
        laps: atual.laps + tempos.length,
        degradacaoSPerLap: usarNova ? deg.sPerLap : atual.degradacaoSPerLap,
        baseDegradacaoLaps: usarNova ? deg.baseLaps : atual.baseDegradacaoLaps,
      }
    }
  }
  return { medido, voltas }
}

/** Total de voltas da prova (mesma regra do buildStrategyPreview). */
function totalLapsDoEvento(circuit: Circuit | null, isSprint: boolean): number {
  const base = circuit?.voltas || 50
  return isSprint ? Math.max(10, Math.round(base * 0.3)) : base
}

/* ----------------------------------------------------------------- comparação */

/**
 * Compara uma estratégia usando SÓ o que o treino mediu.
 * Composto sem volta medida = estratégia não comparável (motivo declarado).
 */
export function compararEstrategia(
  entry: StrategyEntry,
  estudo: EstudoCarro,
  pitLossS: number | null,
  totalLaps: number,
): ComparacaoEstrategia {
  const compostos = Array.from(new Set(entry.stints.map((s) => s.compound)))
  const semMedicao = compostos.filter((c) => !estudo.medido[c])

  const lapSecondsByCompound: Partial<Record<TyreCompoundExtended, number>> = {}
  for (const [comp, m] of Object.entries(estudo.medido)) {
    if (m) lapSecondsByCompound[comp as TyreCompoundExtended] = m.bestLapS
  }

  // Recalcula as voltas de cada stint a partir da janela de parada (a mesma
  // regra que o editor usa), para o total refletir a estratégia exibida.
  const stints = entry.stints.map((s, idx) => {
    const inicio = s.plannedStartLap
    const fim = idx === entry.stints.length - 1 ? totalLaps : (s.endLap ?? inicio)
    return { ...s, laps: Math.max(1, fim - inicio) }
  })

  if (semMedicao.length > 0) {
    return {
      entry,
      carIndex: estudo.carIndex,
      totalS: null,
      motivo: `Sem volta medida no treino para: ${semMedicao
        .map((c) => COMPOUND_NAME[c])
        .join(', ')}.`,
      compostosSemMedicao: semMedicao,
      pitLossS,
      voltas: totalLaps,
      totalSemDegradacaoS: null,
      degradacaoMedida: false,
    }
  }

  const total = estimateStrategyTime(stints, lapSecondsByCompound, pitLossS ?? undefined)
  if (total == null) {
    return {
      entry,
      carIndex: estudo.carIndex,
      totalS: null,
      motivo:
        pitLossS == null
          ? 'O circuito não informa perda de pit-stop — não há como comparar tempo total.'
          : 'Faltam tempos medidos para os compostos da estratégia.',
      compostosSemMedicao: [],
      pitLossS,
      voltas: totalLaps,
      totalSemDegradacaoS: null,
      degradacaoMedida: false,
    }
  }

  // DEGRADAÇÃO MEDIDA: cada stint paga a queda do seu composto volta a volta.
  //
  // Antes o total era `melhor volta × voltas`: o carro corria o stint inteiro no
  // melhor tempo, o que nunca acontece — e isso favorecia sempre o plano com
  // menos paradas (stints longos custavam o mesmo que curtos). Agora a volta k
  // do stint custa `k × degradação`, medida no treino.
  //
  // Degradação 0 é MEDIÇÃO VÁLIDA (pneu que não caiu no stint). Só `null` conta
  // como "sem curva" — eu tratei 0 como ausência e o comparador dizia "só
  // ritmo" com o stint inteiro medido.
  let totalComDegradacao = 0
  let algumStintSemDegradacao = false
  for (const stint of stints) {
    const m = estudo.medido[stint.compound]
    if (!m) {
      algumStintSemDegradacao = true
      break
    }
    totalComDegradacao += m.bestLapS * stint.laps
    if (m.degradacaoSPerLap != null) {
      const somaLaps = (stint.laps * (stint.laps + 1)) / 2
      totalComDegradacao += m.degradacaoSPerLap * somaLaps
    } else {
      algumStintSemDegradacao = true
    }
    if (stint !== stints[0]) totalComDegradacao += pitLossS ?? 0
  }

  const usaDegradacao = !algumStintSemDegradacao
  return {
    entry,
    carIndex: estudo.carIndex,
    totalS: usaDegradacao ? totalComDegradacao : total,
    motivo: usaDegradacao
      ? null
      : 'Ao menos um composto desta estratégia não tem curva de degradação medida no treino: o tempo considera só o ritmo.',
    compostosSemMedicao: [],
    pitLossS,
    voltas: totalLaps,
    totalSemDegradacaoS: total,
    degradacaoMedida: usaDegradacao,
  }
}

/**
 * Monta um draft mínimo de `DriverStrategyPreview` a partir do estoque REAL e das
 * estratégias A/B/C, para o gerador do editor ter sobre o que trabalhar.
 *
 * Por que existe: `buildStrategyPreview` (o caminho canônico) monta o preview a
 * partir de `buildCompetitorsList(career)`, e quando o cockpit do jogador não é
 * encontrado ali ele devolve `drivers` vazio — o gerador então devolve zero
 * estratégias e o comparador fica sem o que comparar. O inventário e o piloto
 * que este serviço já leu do evento são a fonte mais confiável neste ponto do
 * fim de semana, então é deles que o draft nasce. Nada é inventado: sem
 * inventário, não há draft e o comparador declara o motivo.
 */
export function construirDrafts(
  carros: EstudoCarro[],
  totalLaps: number,
  rainLikely: boolean,
  isSprint: boolean,
): {
  drafts: DriverStrategyPreview[]
  autoByCar: { car1: StrategyEntry[]; car2: StrategyEntry[] }
} {
  const drafts: DriverStrategyPreview[] = []
  const autoByCar: { car1: StrategyEntry[]; car2: StrategyEntry[] } = { car1: [], car2: [] }

  for (const carro of carros) {
    if (carro.inventory.length === 0) continue

    // Composto de largada: prefere o que o treino MEDIU (é o que o jogador
    // conhece); sem medição, cai para o primeiro composto seco disponível.
    const secos: TyreCompoundExtended[] = ['SOFT', 'MEDIUM', 'HARD']
    const medidosSecos = secos.filter((c) => carro.medido[c])
    const ordemLargada: TyreCompoundExtended[] = [
      ...medidosSecos,
      ...secos.filter((c) => !carro.medido[c]),
    ]
    const startingCompound =
      ordemLargada.find((c) =>
        carro.inventory.some((s) => s.compound === c && s.isAvailable !== false),
      ) || 'MEDIUM'

    const drv: DriverStrategyPreview = {
      driverId: carro.driverId,
      driverName: carro.driverName,
      driverShort: carro.driverName.slice(0, 3).toUpperCase(),
      carIndex: carro.carIndex,
      gridPosition: carro.carIndex === 1 ? 1 : 2,
      startingCompound,
      startingTyreSetId: carro.inventory.find(
        (s) => s.compound === startingCompound && s.isAvailable !== false,
      )?.id,
      plannedStops: isSprint ? 0 : 1,
      paceMode: 'BALANCED' as DriverStrategyPreview['paceMode'],
      stints: [],
      inventory: carro.inventory,
    }
    drafts.push(drv)

    const geradas = generateAutoStrategies(drv, totalLaps, { isSprint, rainLikely })
    if (carro.carIndex === 1) autoByCar.car1 = geradas
    else autoByCar.car2 = geradas
  }

  return { drafts, autoByCar }
}

/** Ordena as comparações: as comparáveis primeiro, da mais rápida para a mais lenta. */
export function ordenarComparacoes(lista: ComparacaoEstrategia[]): ComparacaoEstrategia[] {
  return [...lista].sort((a, b) => {
    if (a.totalS != null && b.totalS != null) return a.totalS - b.totalS
    if (a.totalS != null) return -1
    if (b.totalS != null) return 1
    return a.entry.letter.localeCompare(b.entry.letter)
  })
}

export { formatEstimatedTime }

/* -------------------------------------------------------------------- carga */

interface LoadOptions {
  eventId?: string
  /**
   * Circuito já resolvido pelo chamador (o hub resolve por nome/id no calendário).
   * Sem isto, um evento cujo `circuit_id` não está na lista canônica ficava sem
   * voltas e sem perda de pit-stop, e o comparador recusava calcular mesmo com
   * o treino medido — enquanto o cabeçalho da mesma tela mostrava a perda real.
   */
  circuit?: Circuit | null
  /** Estratégias A/B/C já geradas pelo chamador (mesma fonte do editor). */
  autoByCar?: { car1: StrategyEntry[]; car2: StrategyEntry[] }
  setups?: { car1: CarSetupConfig; car2: CarSetupConfig }
  isSprint?: boolean
}

/**
 * Carrega o estudo. Nunca lança: erro vira `status: 'erro'` com a mensagem real.
 * Só LÊ — nenhuma escrita acontece aqui.
 */
export async function loadEstudoPneus(options?: LoadOptions): Promise<EstudoPneus> {
  let career: CareerRecord | null = null
  try {
    const { careerService } = await import('@/services/career')
    career = await careerService.getActiveCareer()
  } catch (err) {
    return {
      ...ESTUDO_VAZIO,
      status: 'erro',
      motivo: `Falha ao ler a carreira ativa: ${String(err)}`,
    }
  }
  if (!career) {
    return {
      ...ESTUDO_VAZIO,
      status: 'sem-carreira',
      motivo: 'Nenhuma carreira ativa selecionada.',
    }
  }

  try {
    let season: SeasonRecord | null = null
    try {
      season = await pb
        .collection('seasons')
        .getFirstListItem<SeasonRecord>(
          `career_id = "${career.id}" && year = ${career.current_year}`,
        )
    } catch {
      season = null
    }

    // Evento: o pedido, ou o próximo ainda não concluído.
    let event: SeasonEventRecord | null = null
    if (options?.eventId) {
      event = await pb.collection('season_events').getOne<SeasonEventRecord>(options.eventId)
    } else if (season) {
      const open = await pb
        .collection('season_events')
        .getList(1, 1, {
          filter: `season_id = "${season.id}" && status != "COMPLETED"`,
          sort: 'round',
        })
        .catch(() => null)
      event = (open?.items?.[0] as SeasonEventRecord) ?? null
    }
    if (!event) {
      return {
        ...ESTUDO_VAZIO,
        career,
        season,
        status: 'sem-evento',
        motivo: season
          ? 'Todos os eventos da temporada estão concluídos.'
          : 'A temporada atual ainda não tem calendário publicado.',
      }
    }

    // Recarrega o evento para ter o weekendProgress mais recente.
    const ev = await pb.collection('season_events').getOne<SeasonEventRecord>(event.id)
    const results = (ev.results || {}) as Record<string, unknown>
    const progress = (results.weekendProgress || null) as {
      tyreInventory?: Record<string, PhysicalTyreSet[]>
      freePracticeData?: Record<string, FreePracticeSessionData>
    } | null

    // O `circuit_id` do evento nem sempre casa com a lista de `circuits` (eventos
    // de QA usam ids próprios, e um calendário importado pode trazer outro id).
    // Sem circuito não há voltas nem perda de pit-stop, e o comparador diria
    // "não há como comparar" mesmo com o treino medido. Por isso o fallback:
    // id canônico -> nome da pista -> nada (e aí o motivo é declarado).
    const circuit =
      options?.circuit ??
      (ev.circuit_id ? circuits.find((c) => c.id === ev.circuit_id) : undefined) ??
      (ev.track_name
        ? circuits.find(
            (c) =>
              c.nome.localeCompare(ev.track_name || '', undefined, { sensitivity: 'base' }) === 0,
          )
        : undefined) ??
      null
    const isSprint = options?.isSprint ?? ev.weekend_format === 'SPRINT'
    const totalLaps = totalLapsDoEvento(circuit, isSprint)
    const pitLossS = typeof circuit?.perdaPitStopS === 'number' ? circuit.perdaPitStopS : null

    // Cockpit canônico: driver_contracts ACTIVE PRIMARY_1/2 do ano corrente.
    const cockpit = await loadCockpit(career)
    const fallbackIds = Object.keys(progress?.tyreInventory || {})
    const carros: EstudoCarro[] = []

    for (const carIndex of [1, 2] as const) {
      const doCockpit = cockpit.find((c) => c.carIndex === carIndex)
      const driverId = doCockpit?.driverId || fallbackIds[carIndex - 1] || ''
      if (!driverId) continue

      // Stints registrados nos três treinos para este CARRO.
      const stints: PracticeStint[] = []
      const sessoesComDado: string[] = []
      for (const code of ['TL1', 'TL2', 'TL3'] as const) {
        const sessao = progress?.freePracticeData?.[code]
        const lista = carIndex === 1 ? sessao?.stintsHistory?.car1 : sessao?.stintsHistory?.car2
        if (Array.isArray(lista) && lista.length > 0) {
          stints.push(...lista)
          sessoesComDado.push(code)
        }
      }

      const { medido, voltas } = medirDosStints(stints)
      const inventory = progress?.tyreInventory?.[driverId] || []

      // NOME, nunca o código do piloto (o dono vetou código na tela).
      // Aqui o cockpit pode vir vazio e o driverId é a chave do inventário de
      // pneus (`driver_0001`) — usar ela como nome imprimia o código técnico.
      const canonCarro = findCanonicalDriver(driverId)
      carros.push({
        carIndex,
        driverId,
        driverName: doCockpit?.driverName || canonCarro?.nome || canonCarro?.sigla || 'Piloto',
        medido,
        voltasMedidas: voltas,
        sessoesComDado,
        inventory,
      })
    }

    if (carros.length === 0) {
      return {
        ...ESTUDO_VAZIO,
        career,
        season,
        event: ev,
        circuit,
        totalLaps,
        isSprint,
        status: 'sem-estoque',
        motivo: 'O cockpit desta equipe ainda não tem piloto contratado para este ano.',
      }
    }

    const semEstoque = carros.every((c) => c.inventory.length === 0)
    if (semEstoque) {
      return {
        ...ESTUDO_VAZIO,
        career,
        season,
        event: ev,
        circuit,
        totalLaps,
        isSprint,
        carros,
        status: 'sem-estoque',
        motivo:
          'O estoque deste fim de semana ainda não foi gerado — ele nasce ao abrir o Treino Livre ou o GP.',
      }
    }

    const treinou = carros.some((c) => c.voltasMedidas > 0)
    const { library, selection } = loadStrategyLibrary({ id: ev.id, results: ev.results })

    // A/B/C derivadas do estoque REAL deste serviço. O chamador pode fornecer as
    // dele (mesmo gerador), mas se vierem vazias — o caso em que
    // `buildStrategyPreview` não encontra o cockpit do jogador — geramos aqui,
    // a partir do inventário do evento. Sem isso o comparador ficava sem nada.
    const rainLikely = (ev.weather?.condition || 'SECO') !== 'SECO'
    const local = construirDrafts(carros, totalLaps, rainLikely, isSprint)
    const auto = {
      car1:
        options?.autoByCar?.car1 && options.autoByCar.car1.length > 0
          ? options.autoByCar.car1
          : local.autoByCar.car1,
      car2:
        options?.autoByCar?.car2 && options.autoByCar.car2.length > 0
          ? options.autoByCar.car2
          : local.autoByCar.car2,
    }

    // Biblioteca combinada: automáticas + personalizadas do evento.
    const libraryCompleta: StrategyLibrary = {
      car1: [...auto.car1, ...library.car1],
      car2: [...auto.car2, ...library.car2],
    }

    const comparacoes: ComparacaoEstrategia[] = []
    for (const carro of carros) {
      const lista = carro.carIndex === 1 ? libraryCompleta.car1 : libraryCompleta.car2
      for (const entry of lista) {
        comparacoes.push(compararEstrategia(entry, carro, pitLossS, totalLaps))
      }
    }

    const planoDefinido = loadPersistedStrategyPlan(ev, isSprint) ?? null

    return {
      status: treinou ? 'ok' : 'sem-treino',
      motivo: treinou
        ? undefined
        : 'Nenhuma volta foi registrada nos Treinos Livres deste fim de semana — o comparador precisa da medição real para calcular.',
      career,
      event: ev,
      season,
      circuit,
      totalLaps,
      isSprint,
      carros,
      library: libraryCompleta,
      selection,
      planoDefinido,
      comparacoes: ordenarComparacoes(comparacoes),
      drafts: local.drafts,
    }
  } catch (err) {
    return {
      ...ESTUDO_VAZIO,
      career,
      status: 'erro',
      motivo: `Falha ao carregar o estudo de pneus: ${String(err)}`,
    }
  }
}

async function loadCockpit(
  career: CareerRecord,
): Promise<Array<{ driverId: string; driverName: string; carIndex: 1 | 2 }>> {
  try {
    const year = career.current_year
    const list = await pb.collection('driver_contracts').getFullList({
      filter: `career_id = "${career.id}" && contract_status = "ACTIVE" && start_season <= ${year} && end_season >= ${year}`,
      sort: 'role',
    })
    const out: Array<{ driverId: string; driverName: string; carIndex: 1 | 2 }> = []
    for (const role of ['PRIMARY_1', 'PRIMARY_2'] as const) {
      const rec = list.find((r) => String(r.role) === role)
      const driverId = rec ? String(rec.driver_id || '') : ''
      if (!driverId) continue
      // NOME, nunca o código do piloto.
      //
      // Antes: `rec?.driver_name || driverId`. Quando o contrato não trazia o
      // nome, caía no ID técnico (`driver_0001`) — e esse código ia para o draft,
      // para o plano gravado e para a tela de estratégia. O dono já vetou código
      // de piloto aparecendo. Ordem de resolução: nome do contrato -> nome
      // canônico do catálogo -> sigla de 3 letras -> genérico. Nunca o ID.
      const canon = findCanonicalDriver(driverId)
      const nome = String(rec?.driver_name || '').trim() || canon?.nome || canon?.sigla || 'Piloto'
      out.push({
        driverId,
        driverName: nome,
        carIndex: role === 'PRIMARY_1' ? 1 : 2,
      })
    }
    return out
  } catch {
    return []
  }
}

/* ------------------------------------------------------------------ definição */

/**
 * Define a estratégia escolhida COMO O PLANO DA CORRIDA.
 *
 * Constrói o plano pelo caminho canônico (`buildPlanFromPreview`) e grava em
 * results.strategyPlan pelo `persistStrategyPlan` — exatamente o registro que
 * o gate de largada de RaceLivePage lê. Não há plano paralelo.
 */
export async function definirEstrategia(params: {
  event: SeasonEventRecord
  career: CareerRecord
  /**
   * Carros do estudo (piloto + inventário real + o que o treino mediu).
   * É daqui que o draft é montado quando o chamador não traz um utilizável.
   */
  carros?: EstudoCarro[]
  /** Draft base do motor (dá grid, paceMode e inventário de cada carro). */
  draft: DriverStrategyPreview[]
  /** Estratégia escolhida por carro (null = manter a do draft). */
  escolhida: { car1: StrategyEntry | null; car2: StrategyEntry | null }
  totalLaps: number
  isSprint: boolean
}): Promise<{ ok: boolean; plan?: RaceStrategyPlan; erro?: string }> {
  const { event, career, draft, escolhida, totalLaps, isSprint, carros } = params
  try {
    // Draft utilizável: o do chamador, ou um montado dos carros do estudo.
    // A prévia do motor pode voltar sem o cockpit do jogador, e aí `drafts` vem
    // vazio — foi assim que um `strategyPlan` com `drivers: []` chegou a ser
    // gravado. Aqui o plano NUNCA sai de uma lista vazia.
    let base = draft
    if (!Array.isArray(base) || base.length === 0) {
      if (carros && carros.length > 0) {
        base = construirDrafts(carros, totalLaps, false, isSprint).drafts
      }
    }
    if (!Array.isArray(base) || base.length === 0) {
      return {
        ok: false,
        erro: 'Não foi possível identificar os carros desta equipe para montar a estratégia. Nada foi gravado.',
      }
    }
    const aplicado = base.map((drv) => {
      const entry = drv.carIndex === 1 ? escolhida.car1 : escolhida.car2
      if (!entry) return drv
      const stints = entry.stints.map((s) => ({
        stintIndex: s.stintIndex,
        plannedStartLap: s.plannedStartLap,
        endLap:
          s.stintIndex === entry.stints.length - 1 ? totalLaps : (s.endLap ?? s.plannedStartLap),
        compound: s.compound,
        tyreSetId: s.tyreSetId,
        tyreSetLabel: s.tyreSetLabel,
        lifePct: s.lifePct,
        condition: s.condition,
      }))
      const primeiro = entry.stints[0]
      return {
        ...drv,
        plannedStops: entry.stints.length - 1,
        stints,
        startingCompound: primeiro?.compound || drv.startingCompound,
        startingTyreSetId: primeiro?.tyreSetId,
        startingTyreSetLifePct: primeiro?.lifePct,
      }
    })

    // O plano nasce aqui. Antes esta linha havia sido engolida por um patch e
    // `plan` era usado sem declaração — erro de referência silencioso que fazia
    // "Definir as paradas" falhar sem gravar nada e sem explicar por quê.
    const plan = buildPlanFromPreview(career, event, aplicado)

    // GRAVAÇÃO COM DRIVERS VAZIOS É PROIBIDA.
    //
    // Aconteceu: o plano foi gravado com `drivers: []` porque o draft veio da
    // prévia do motor, que devolve `drivers` vazio quando não encontra o cockpit
    // do jogador. O resultado era um `results.strategyPlan` presente e inútil —
    // a corrida via "plano existe", o gate de largada passava, e não havia
    // estratégia nenhuma. Melhor falhar alto do que gravar um plano vazio.
    if (!Array.isArray(plan.drivers) || plan.drivers.length === 0) {
      return {
        ok: false,
        erro: 'O plano ficou sem carros: não foi possível montar a estratégia para os pilotos desta equipe. Nada foi gravado.',
      }
    }

    const gravou = await persistStrategyPlan(event, plan, isSprint)
    if (!gravou) {
      return { ok: false, erro: 'Não foi possível gravar o plano no evento. Tente novamente.' }
    }
    return { ok: true, plan }
  } catch (err) {
    return { ok: false, erro: err instanceof Error ? err.message : String(err) }
  }
}

/** Converte uma entrada da biblioteca em stints do plano (para exibição). */
export function stintsDoPlano(entry: StrategyEntry, totalLaps: number) {
  return strategyEntryToStintPlans(entry, totalLaps)
}
