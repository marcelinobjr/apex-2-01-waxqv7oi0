// src/services/weekendLineupService.ts
// WEEKEND-LINEUP-01 (15/11/2026) — FONTE ÚNICA DA ESCALAÇÃO DO FIM DE SEMANA
//
// POR QUE ESTE ARQUIVO EXISTE
// ---------------------------
// A escalação (quem corre em cada cockpit nesta etapa) era decidida em QUATRO
// lugares independentes dentro de `weekendStateService`:
//   ensurePracticeSession      (TL1/TL2/TL3)
//   ensureQualifyingSession    (Q1/Q2/Q3)
//   repairQualifyingSessions   (reparo das sessões gravadas)
//   buildOfficialGrid / buildSprintGrid (grid de largada)
//
// Cada novo tipo de ausência exigia lembrar dos quatro. Foi assim que o piloto
// lesionado saiu do treino e continuou na classificação, e depois que o grid de
// largada somou titular + substituto e a McLaren apareceu com TRÊS carros.
//
// Regra adotada pelo dono (14/11/2026):
//   "a IA coloca o reserva; o usuário escolhe o substituto a um custo se não
//    tiver reserva contratado".
//
// AQUI fica a única decisão. Quem monta grid — treino, classificação, sprint,
// corrida — chama `buildRoundLineup()` e obedece.
//
// COMO USAR (o resumo que importa)
// --------------------------------
//   const lineup = weekendLineupService.buildRoundLineup({ career, careerState, seasonYear, round, reserveByTeam })
//   const competitors = weekendLineupService.applyToCompetitors(buildCompetitorsList(career), lineup)
//   const grid = weekendLineupService.dedupeByCockpit(entries, lineup)   // um carro por cockpit
//
// `buildRoundLineup` é DETERMINÍSTICO e não faz I/O: recebe o ledger já lido.
// Isso permite testá-lo sem banco.

import { type CareerRecord } from '@/services/career'
import { findCanonicalDriver } from '@/data/game'
import { canonicalDriversRawData } from '@/data/driversData'

/** De onde veio quem está no cockpit. */
export type LineupSource =
  | 'TITULAR'
  | 'PLAYER_CHOICE'
  | 'RESERVE'
  | 'ACADEMY'
  | 'FREE_AGENT'
  | 'NONE'

export interface CockpitAssignment {
  teamId: string
  /** 1 = carro 1, 2 = carro 2 (ordem dentro da equipe). */
  cockpit: number
  /** Quem a configuração congelada aponta como titular. */
  titularDriverId: string
  /** Quem efetivamente corre. Igual ao titular quando não há ausência. */
  driverId: string | null
  isSubstitute: boolean
  source: LineupSource
  /** Penalidade de ritmo do substituto, em segundos por volta. */
  penaltyS: number
}

export interface RoundLineup {
  seasonYear: number
  round: number
  assignments: CockpitAssignment[]
  /** `teamId#driverId` -> cockpit. Usado para deduplicar grid. */
  cockpitPorPiloto: Record<string, string>
  /** `teamId#cockpit` -> quem corre. */
  pilotoPorCockpit: Record<string, string | null>
}

export interface LedgerLike {
  injuryLedger?: { active?: Record<string, unknown> }
  injurySubstitutes?: Record<string, string>
  reserveDriver?: { driverId?: string }
  reserveByTeam?: Record<string, string>
  academyDrivers?: Array<{
    driverId?: string
    id?: string
    teamId?: string
    status?: string
  }>
}

interface ActiveInjury {
  driverId?: string
  returnsAtRound?: number
  returnsAtSeason?: number
  severity?: string
}

/** Taxas de contratação de emergência (decisão do dono, 14/11/2026). */
export const EMERGENCY_SIGNING_FEE = {
  RESERVE: 0,
  ACADEMY: 150_000,
  FREE_AGENT: 400_000,
} as const

/** Penalidade de ritmo por origem do substituto (s/volta). */
export const SUBSTITUTE_PENALTY_S = {
  RESERVE: 0,
  ACADEMY: 0.35,
  FREE_AGENT: 0.6,
} as const

export const cockpitKey = (teamId: string, cockpit: number): string =>
  `${teamId}#${String(cockpit)}`

export const driverKey = (teamId: string, driverId: string): string => `${teamId}#${driverId}`

/** Lesão vigente do piloto (ou null). */
export function activeInjuryOf(ledger: LedgerLike | null, driverId: string): ActiveInjury | null {
  if (!ledger || !driverId) return null
  const active = (ledger.injuryLedger?.active || {}) as Record<string, ActiveInjury>
  return active[driverId] || null
}

/**
 * O piloto está fora desta etapa?
 *
 * REGRA ÚNICA do sistema. Substitui `isDriverAvailable`, `isEntryUnavailable`,
 * `isDriverOutForRound` e qualquer outra comparação espalhada: se algum código
 * precisar saber se o piloto corre, chama esta função.
 */
export function isOutForRound(
  ledger: LedgerLike | null,
  driverId: string | undefined | null,
  seasonYear: number,
  round: number,
): boolean {
  if (!driverId) return false
  // Blindagem: `activeInjuryOf` já trata ledger nulo, mas um `injuryLedger`
  // corrompido (string, array) lançaria ao ler `.active`. Escalação nunca pode
  // derrubar a tela — na dúvida, o piloto está apto.
  let inj: ActiveInjury | null = null
  try {
    inj = activeInjuryOf(ledger, driverId)
  } catch {
    return false
  }
  if (!inj) return false
  const retSeason = Number(inj.returnsAtSeason) || 0
  const retRound = Number(inj.returnsAtRound) || 0
  if (!retSeason) return false
  // Apto a partir da etapa de retorno, inclusive.
  return !(seasonYear > retSeason || (seasonYear === retSeason && round >= retRound))
}

/** Reserva do time: primeiro do ledger por equipe, depois o do jogador. */
function reserveForTeam(
  ledger: LedgerLike | null,
  teamId: string,
  isPlayerTeam: boolean,
): string | null {
  if (!ledger) return null
  const porEquipe = ledger.reserveByTeam || {}
  if (porEquipe[teamId]) return String(porEquipe[teamId])
  if (isPlayerTeam && ledger.reserveDriver?.driverId) {
    return String(ledger.reserveDriver.driverId)
  }
  return null
}

/** Piloto da Academia apto do time. */
function academyForTeam(ledger: LedgerLike | null, teamId: string): string | null {
  if (!ledger) return null
  const lista = Array.isArray(ledger.academyDrivers) ? ledger.academyDrivers : []
  const achado = lista.find(
    (a) =>
      a &&
      a.teamId === teamId &&
      (a.status === undefined || a.status === 'ACTIVE') &&
      Boolean(a.driverId || a.id) &&
      !isOutForRound(ledger, (a.driverId || a.id) as string, 1, 0),
  )
  return achado ? String(achado.driverId || achado.id) : null
}

export interface BuildLineupParams {
  career: CareerRecord
  careerState?: { contracts_ledger?: Record<string, unknown> } | null
  /** Ledger direto; tem precedência sobre `careerState`. */
  ledger?: LedgerLike | null
  seasonYear: number
  round: number
  /** Reserva por equipe lido de `driver_contracts` (obrigatório para a IA). */
  reserveByTeam?: Record<string, string> | null
}

/**
 * DECISÃO ÚNICA: quem corre em cada cockpit nesta etapa.
 *
 * Ordem de preferência para um cockpit sem o titular:
 *   1. escolha explícita do jogador (`ledger.injurySubstitutes`);
 *   2. reserva contratado do time (sem custo);
 *   3. piloto da Academia do time (penalidade);
 *   4. ninguém — o cockpit não corre.
 *
 * Time do jogador sem escolha: cockpit vazio (ele decide, o sistema não decide
 * por ele). Time da IA: reserva, depois Academia, sem perguntar.
 */
export function buildRoundLineup(params: BuildLineupParams): RoundLineup {
  const { career, seasonYear, round } = params
  // WEEKEND-LOAD-FIX-02 (16/11/2026): blindagem. A tela do fim de semana carrega
  // este serviço antes de qualquer validação; uma carreira sem
  // `teams_config_frozen` (ou com item nulo) derrubava o load inteiro e o dono
  // via "Erro no Fim de Semana". Escalação nunca pode ser motivo de tela vazia.
  if (!career || !Array.isArray(career.teams_config_frozen)) {
    return {
      seasonYear: Number(seasonYear) || 0,
      round: Number(round) || 0,
      assignments: [],
      cockpitPorPiloto: {},
      pilotoPorCockpit: {},
    }
  }
  const baseLedger = (params.ledger ||
    (params.careerState?.contracts_ledger as LedgerLike) ||
    {}) as LedgerLike
  const ledger: LedgerLike = {
    ...baseLedger,
    reserveByTeam: { ...(baseLedger.reserveByTeam || {}), ...(params.reserveByTeam || {}) },
  }

  const assignments: CockpitAssignment[] = []
  const cockpitPorPiloto: Record<string, string> = {}
  const pilotoPorCockpit: Record<string, string | null> = {}

  const configs = (career.teams_config_frozen || []) as Array<{
    teamId?: string
    driver1Id?: string
    driver2Id?: string
  }>

  for (const cfg of configs) {
    const teamId = String(cfg.teamId || '')
    if (!teamId) continue
    const isPlayerTeam = teamId === career.managed_team_id
    const titulares: Array<{ cockpit: number; driverId: string }> = [
      { cockpit: 1, driverId: String(cfg.driver1Id || '') },
      { cockpit: 2, driverId: String(cfg.driver2Id || '') },
    ]

    for (const { cockpit, driverId: titular } of titulares) {
      let driverId: string | null = titular
      let source: LineupSource = 'TITULAR'
      let penaltyS = 0

      if (titular && isOutForRound(ledger, titular, seasonYear, round)) {
        // Titular fora: resolve substituto.
        driverId = null
        source = 'NONE'

        const escolha = (ledger.injurySubstitutes || {})[titular]
        const reserva = reserveForTeam(ledger, teamId, isPlayerTeam)
        const academia = academyForTeam(ledger, teamId)

        if (isPlayerTeam && escolha) {
          // Escolha do jogador vence, desde que apto.
          if (!isOutForRound(ledger, escolha, seasonYear, round)) {
            driverId = String(escolha)
            source = escolha === reserva ? 'RESERVE' : 'PLAYER_CHOICE'
            penaltyS = escolha === reserva ? 0 : SUBSTITUTE_PENALTY_S.ACADEMY
          }
        }

        if (!driverId && reserva && !isOutForRound(ledger, reserva, seasonYear, round)) {
          driverId = reserva
          source = 'RESERVE'
          penaltyS = SUBSTITUTE_PENALTY_S.RESERVE
        }

        if (!driverId && academia && !isOutForRound(ledger, academia, seasonYear, round)) {
          driverId = academia
          source = 'ACADEMY'
          penaltyS = SUBSTITUTE_PENALTY_S.ACADEMY
        }
      }

      const isSubstitute = source !== 'TITULAR' && Boolean(driverId)
      assignments.push({
        teamId,
        cockpit,
        titularDriverId: titular,
        driverId,
        isSubstitute,
        source,
        penaltyS,
      })

      const chaveCockpit = cockpitKey(teamId, cockpit)
      pilotoPorCockpit[chaveCockpit] = driverId
      if (driverId) cockpitPorPiloto[driverKey(teamId, driverId)] = chaveCockpit
      // O titular também mapeia para o cockpit, mesmo quando não corre: é assim
      // que o grid descobre que a lesionada e o substituto disputam o MESMO carro.
      if (titular) cockpitPorPiloto[driverKey(teamId, titular)] = chaveCockpit
    }
  }

  return { seasonYear, round, assignments, cockpitPorPiloto, pilotoPorCockpit }
}

/** Atributos de ritmo do piloto, para reconstruir a entrada do competidor. */
function paceOf(driverId: string): {
  nome: string
  sigla: string
  qualifyingPace?: number
  racePace?: number
  consistency?: number
} {
  const canon = findCanonicalDriver(driverId)
  const raw = canonicalDriversRawData.find((r) => r.id === driverId || (canon && r.id === canon.id))
  const nome = canon?.nome || driverId
  return {
    nome,
    sigla: canon?.sigla || nome.slice(0, 3).toUpperCase(),
    qualifyingPace: raw ? raw.attrs[0] : canon?.ritmo,
    racePace: raw ? raw.attrs[1] : canon?.ritmo,
    consistency: raw ? raw.attrs[2] : canon?.consistencia,
  }
}

/**
 * Aplica a escalação a uma lista de competidores (um por cockpit).
 *
 * Entrada esperada: saída de `buildCompetitorsList` (tem `teamId` e `carIndex`).
 * Se o cockpit não tiver quem corra, a entrada é REMOVIDA — o carro não larga.
 */
export function applyToCompetitors<
  T extends { teamId?: string; carIndex?: number; driverId?: string },
>(competitors: T[], lineup: RoundLineup): T[] {
  const saida: T[] = []

  // INJURY-LINEUP-03 (15/11/2026) — O COCKPIT PRECISA SER DESCOBERTO, NÃO ASSUMIDO.
  //
  // MEDIDO no caso real (Kaylee, `pil_0017`, McLaren, etapa 14): o `officialGrid`
  // gravado tem 22 pilotos e **nenhum campo `carIndex`** — as chaves de uma entrada são
  // driverId, teamId, bestTimeS, gridPosition, phaseReached... e nada de carro.
  //
  // O código fazia `Number(comp.carIndex) || 1`, então os DOIS carros de cada equipe
  // resolviam para o mesmo cockpit 1. Resultado: `pilotoPorCockpit['team_0002#1']`
  // apontava só para um substituto, e a entrada do outro carro — a do titular
  // lesionado — caía em `atribuido === undefined`, que o laço tratava como "equipe fora
  // da escalação" e MANTINHA o piloto lesionado no grid. Era isso que deixava a Kaylee
  // correr, e não uma divergência de IDs.
  //
  // Aqui o cockpit passa a ser derivado da posição do competidor DENTRO da equipe:
  // é a ordem em que `buildCompetitorsList` gera os carros (titular1, titular2), então
  // o primeiro é o cockpit 1 e o segundo o 2. Quando o dado traz `carIndex`, ele manda.
  const cockpitPorEquipe = new Map<string, number>()
  const proximoCockpit = (teamId: string, explicito?: number): number => {
    if (explicito && explicito > 0) return explicito
    const atual = (cockpitPorEquipe.get(teamId) || 0) + 1
    cockpitPorEquipe.set(teamId, atual)
    return atual
  }

  for (const comp of competitors) {
    const teamId = String(comp.teamId || '')
    const cockpit = proximoCockpit(teamId, Number(comp.carIndex) || undefined)
    const chave = cockpitKey(teamId, cockpit)
    const atribuido = lineup.pilotoPorCockpit[chave]

    if (atribuido === undefined) {
      // Cockpit sem decisão (equipe fora do lineup): mantém o original.
      saida.push(comp)
      continue
    }
    if (atribuido === null) continue // cockpit vazio: não corre

    if (atribuido === comp.driverId) {
      saida.push(comp)
      continue
    }

    const assignment = lineup.assignments.find((a) => a.teamId === teamId && a.cockpit === cockpit)
    const p = paceOf(atribuido)
    saida.push({
      ...comp,
      driverId: atribuido,
      driverName: p.nome,
      driverShort: p.sigla,
      qualifyingPace:
        p.qualifyingPace ?? (comp as unknown as { qualifyingPace?: number }).qualifyingPace,
      racePace: p.racePace ?? (comp as unknown as { racePace?: number }).racePace,
      consistency: p.consistency ?? (comp as unknown as { consistency?: number }).consistency,
      isSubstitute: true,
      replacedDriverId: assignment?.titularDriverId || comp.driverId,
      substitutePenaltyS: assignment?.penaltyS ?? 0,
    } as T)
  }
  return saida
}

/**
 * UM CARRO POR COCKPIT.
 *
 * Regra única de dedupe do grid. Foi a ausência dela que produziu 23 carros e
 * três McLarens: as sessões divergiam (Q1 com a titular lesionada, Q2 com o
 * substituto) e a consolidação somava as duas entradas.
 *
 * Quando dois pilotos reivindicam o mesmo cockpit, vence:
 *   1. quem a escalação diz que corre (`pilotoPorCockpit`);
 *   2. sem isso, o apto; o lesionado nunca representa um cockpit;
 *   3. empatado o critério, o melhor tempo (mais adiantado no grid).
 */
export function dedupeByCockpit<T extends { teamId?: string; driverId?: string }>(
  entries: T[],
  lineup: RoundLineup,
): T[] {
  const escolhido = new Map<string, T>()
  const ordem: string[] = []

  const cockpitOf = (entry: T): string => {
    const teamId = String(entry.teamId || '')
    const driverId = String(entry.driverId || '')
    const peloMapa = lineup.cockpitPorPiloto[driverKey(teamId, driverId)]
    if (peloMapa) return peloMapa
    const replaced = String(
      (entry as unknown as { replacedDriverId?: string }).replacedDriverId || '',
    )
    if (replaced) {
      const peloTitular = lineup.cockpitPorPiloto[driverKey(teamId, replaced)]
      if (peloTitular) return peloTitular
    }
    // Sem mapa: agrupa por piloto (nunca por equipe — colapsar a equipe
    // inteira foi o erro do fix anterior, que levou 23 carros a 11).
    return `${teamId}#__piloto__${driverId}`
  }

  const vencedorDaEscalacao = (entry: T): boolean => {
    const chave = cockpitOf(entry)
    const atribuido = lineup.pilotoPorCockpit[chave]
    if (atribuido === undefined) return false
    return atribuido === String(entry.driverId || '')
  }

  for (const entry of entries) {
    const chave = cockpitOf(entry)
    const atual = escolhido.get(chave)
    if (!atual) {
      escolhido.set(chave, entry)
      ordem.push(chave)
      continue
    }

    const novoVence = vencedorDaEscalacao(entry)
    const atualVence = vencedorDaEscalacao(atual)
    if (novoVence !== atualVence) {
      if (novoVence) escolhido.set(chave, entry)
      continue
    }

    const tempoDe = (e: T) => {
      const t = (e as unknown as { bestTimeS?: number | null }).bestTimeS
      return typeof t === 'number' ? t : Number.POSITIVE_INFINITY
    }
    if (tempoDe(entry) < tempoDe(atual)) escolhido.set(chave, entry)
  }

  return ordem.map((k) => escolhido.get(k) as T)
}

/**
 * SWAP-DEDUP-01 — UMA ENTRADA POR PILOTO.
 *
 * Dedupe por `driverId` (não por cockpit): a configuração congelada duplicada
 * (p.ex. `team_0006` repetido após reconciliações do Comissário) fazia o MESMO
 * piloto aparecer em duas posições da classificação (Palou 1º HARD e 15º MEDIUM
 * no TL1 de Barcelona). Vence a entrada com dados de sessão válidos:
 *   1. não sintética com voltas reais (`isSyntheticReference === false`);
 *   2. mais voltas registradas;
 *   3. melhor tempo (`bestTimeS` menor).
 * Idempotente: sem duplicata, a lista sai igual. Entrada sem `driverId` é
 * preservada (nunca descartada).
 */
export function dedupeByDriverId<T extends { driverId?: string }>(
  entries: T[],
): { list: T[]; removedCount: number } {
  const rank = (e: T): [number, number, number] => {
    const any = e as unknown as {
      isSyntheticReference?: boolean
      lapsCount?: number
      bestTimeS?: number | null
    }
    const laps = Number(any?.lapsCount || 0)
    const real = any?.isSyntheticReference === false && laps > 0 ? 0 : 1
    const tempo =
      typeof any?.bestTimeS === 'number' && (any.bestTimeS as number) > 0
        ? (any.bestTimeS as number)
        : Number.POSITIVE_INFINITY
    return [real, -laps, tempo]
  }

  const list: T[] = []
  const idxPorId = new Map<string, number>()
  const rankPorId = new Map<string, [number, number, number]>()
  let removedCount = 0

  const vence = (a: [number, number, number], b: [number, number, number]): boolean => {
    for (let i = 0; i < 3; i++) {
      if (a[i] !== b[i]) return a[i] < b[i]
    }
    return false
  }

  for (const e of entries) {
    const id = String(e?.driverId || '')
    if (!id) {
      list.push(e)
      continue
    }
    const r = rank(e)
    const i = idxPorId.get(id)
    if (i === undefined) {
      idxPorId.set(id, list.length)
      rankPorId.set(id, r)
      list.push(e)
      continue
    }
    if (vence(r, rankPorId.get(id)!)) {
      list[i] = e
      rankPorId.set(id, r)
    }
    removedCount++
  }

  return { list, removedCount }
}

/** Painel para log/diagnóstico: o que mudou em relação ao titular. */
export function summarizeLineup(lineup: RoundLineup): string[] {
  return lineup.assignments
    .filter((a) => a.isSubstitute || a.driverId === null)
    .map(
      (a) =>
        `${a.teamId} carro ${a.cockpit}: ${a.titularDriverId} -> ${a.driverId ?? 'VAZIO'} (${a.source})`,
    )
}

export const weekendLineupService = {
  EMERGENCY_SIGNING_FEE,
  SUBSTITUTE_PENALTY_S,
  buildRoundLineup,
  applyToCompetitors,
  dedupeByCockpit,
  dedupeByDriverId,
  summarizeLineup,
  isOutForRound,
  activeInjuryOf,
  cockpitKey,
}

export default weekendLineupService
