// STANDINGS-ACCUM-01 — Agregador canônico do Mundial (Pilotos e Construtores).
// Fonte de verdade: TODOS os resultados OFICIAL/HOMOLOGATED da temporada
// (homologatedResult + recibo oficial RACE_OFFICIAL correspondente — nunca confiar
// em status SCHEDULED/COMPLETED isolado). Reconstrói o campeonato do ZERO a partir
// dos artefatos oficiais: nunca "standings atuais + última rodada".
// IDENTIDADE HISTÓRICA POR EVENTO: pontos de construtor usam a equipe registrada no
// resultado oficial daquela rodada (nunca a equipe atual do piloto).
// Identidade canônica de nomes/códigos via canonicalNameResolver (nunca pil_*/team_*).

import pb from '@/lib/pocketbase/client'
import type {
  SeasonRecord,
  SeasonEventRecord,
  DriverStanding,
  ConstructorStanding,
} from './teamManagement'
import type { CareerReceiptRecord } from './career'
import type { OfficialHomologatedResult } from './resultAuthorityService'
import {
  preloadCanonicalNames,
  resolveCanonicalDriverName,
  resolvePersistedTeamName,
  resolvePersistedTeamCode,
  isMissingOrIdLikeName,
} from './canonicalNameResolver'

export interface StandingsAccumEventRef {
  eventId: string
  round: number
  trackName: string
  status: string
  hasOfficialRace: boolean
  hasOfficialSprint: boolean
}

export interface StandingsAccumUnresolved {
  kind: 'DRIVER' | 'TEAM'
  id: string
  round: number
}

export interface StandingsAccumResult {
  seasonId: string
  driversStandings: DriverStanding[]
  constructorsStandings: ConstructorStanding[]
  eventsConsidered: StandingsAccumEventRef[]
  unresolvedIdentities: StandingsAccumUnresolved[]
  totals: { drivers: number; constructors: number; roundsScored: number }
}

/** Artefato mínimo de evento necessário para a agregação (testável sem banco). */
export interface OfficialSeasonEventArtifact {
  eventId: string
  round: number
  trackName?: string
  status?: string
  results?: {
    homologatedResult?: OfficialHomologatedResult | null
    homologatedSprintResult?: OfficialHomologatedResult | null
    sprintPointsAwarded?: boolean
    /**
     * LEGACY-RESULT-FALLBACK-01 (13/11/2026): eventos encerrados por versões antigas do jogo
     * não têm `homologatedResult` — só `raceResults` + `pointsDistributed`. Sem esses campos
     * aqui, o agregador descartava a rodada inteira e o Mundial caía no modo incremental
     * (o mecanismo que congela a classificação).
     *
     * Medido na carreira "Minha Era na Fórmula" (3d5g9h2esk65u3r): R1, R2 e R3 estão
     * `COMPLETED` com `raceResults` completos e ZERO `homologatedResult`. Numa carreira nova
     * criada hoje o mesmo acontece, porque o fechamento legado não gravava o artefato.
     */
    raceResults?: LegacyRaceResultEntry[] | null
    pointsDistributed?: Record<string, number> | null
    podiumDriverIds?: string[] | null
    raceWinnerDriverId?: string | null
    fastestLapDriverId?: string | null
  } | null
}

/** Linha de `raceResults` no formato legado (sem artefato homologado). */
export interface LegacyRaceResultEntry {
  position?: number
  driverId: string
  driverName?: string
  teamName?: string
  points?: number
  status?: string
}

export interface AggregationResolvers {
  driverName: (driverId: string, persistedName?: string) => string
  teamName: (teamId: string, persistedName?: string) => string
  teamCode: (teamId: string, persistedCode?: string) => string
  isIdLikeOrEmpty: (val: string | null | undefined) => boolean
  /** Validador opcional de participação da equipe na temporada (ex: rejeitar Sauber 2027 se fora do grid). */
  isTeamEligibleForSeason?: (teamId: string, seasonYear?: number) => boolean
}

/** Retorna true se a equipe é válida no grid de uma temporada específica (rejeita construtores fora do grid). */
export function isCanonicalTeamEligibleForSeason(
  teamId: string,
  seasonYear: number = 2027,
): boolean {
  if (seasonYear === 2027 && teamId === 'team_0027') {
    return false
  }
  return true
}
const defaultResolvers: AggregationResolvers = {
  driverName: (driverId, persistedName) => resolveCanonicalDriverName(driverId, persistedName),
  teamName: (teamId, persistedName) => resolvePersistedTeamName(teamId, persistedName),
  teamCode: (teamId, persistedCode) => resolvePersistedTeamCode(teamId, persistedCode),
  isIdLikeOrEmpty: (v) => isMissingOrIdLikeName(v),
  isTeamEligibleForSeason: (teamId, seasonYear) =>
    isCanonicalTeamEligibleForSeason(teamId, seasonYear ?? 2027),
}

interface AccumDriverLine extends DriverStanding {}
interface AccumConstructorLine extends ConstructorStanding {}

/**
 * LEGACY-RESULT-FALLBACK-01 — sintetiza um artefato "homologado" a partir do que um
 * fechamento antigo gravou (`raceResults` + `pointsDistributed`).
 *
 * POR QUE ISSO É NECESSÁRIO
 * -------------------------
 * O agregador canônico só pontua `homologatedResult`. Carreiras abertas por versões
 * anteriores gravaram a corrida em `raceResults`, mas não o artefato. Sem esta ponte, toda
 * rodada dessas carreiras é descartada e o Mundial passa a depender do modo incremental —
 * que congela.
 *
 * O QUE GARANTE QUE NÃO É CHUTE
 * -----------------------------
 * Nada é calculado aqui: posição, pontos, equipe, vencedor, pódio e volta rápida são
 * COPIADOS do evento. A função só reorganiza o mesmo dado no formato que o agregador lê.
 * Se o evento não tiver `raceResults` utilizável, devolve `null` e a rodada segue ignorada
 * (comportamento antigo, sem inventar nada).
 */
function synthesizeLegacyHomologatedResult(
  results: NonNullable<OfficialSeasonEventArtifact['results']>,
): OfficialHomologatedResult | null {
  const rows = Array.isArray(results.raceResults) ? results.raceResults : []
  if (rows.length === 0) return null

  const pointsMap = (results.pointsDistributed || {}) as Record<string, number>

  const classification = rows
    .filter((r) => r && r.driverId)
    .map((r) => {
      // O ponto da volta rápida às vezes foi somado em `pointsDistributed` e não na linha
      // de `raceResults`. Quando os dois existem e divergem, vale o `pointsDistributed`,
      // que é o valor efetivamente creditado no fechamento.
      const doMapa = pointsMap[r.driverId]
      const pts = doMapa !== undefined && doMapa !== null ? Number(doMapa) : Number(r.points || 0)
      return {
        position: Number(r.position) || 0,
        driverId: r.driverId,
        driverName: r.driverName || '',
        teamId: '',
        teamName: r.teamName || '',
        teamCode: '',
        points: Number.isFinite(pts) ? pts : 0,
        status: r.status || 'FINISHED',
      }
    })

  if (classification.length === 0) return null

  const winner = results.raceWinnerDriverId || ''
  const podium = Array.isArray(results.podiumDriverIds) ? results.podiumDriverIds : []
  const fastest = results.fastestLapDriverId || ''

  return {
    // Marca explícita: este artefato foi reconstruído, não veio de homologação original.
    status: 'HOMOLOGATED',
    seasonId: '',
    careerId: '',
    eventId: '',
    round: 0,
    circuitId: '',
    sessionType: 'RACE',
    classification: classification as OfficialHomologatedResult['classification'],
    winnerDriverId: winner,
    podiumDriverIds: podium.length > 0 ? podium : classification.slice(0, 3).map((c) => c.driverId),
    pointsDistributed: pointsMap,
    fastestLap: fastest ? { driverId: fastest } : undefined,
    legacySynthesized: true,
  } as unknown as OfficialHomologatedResult
}

/**
 * NÚCLEO PURO da agregação canônica. Reconstrói o Mundial do zero a partir dos
 * artefatos oficiais homologados das rodadas com recibo oficial EXECUTADO
 * (officialRounds) ou explicitamente confiáveis (trustedEventIds — ex.: o evento
 * sendo homologado neste instante, cujo recibo ainda não foi gravado).
 */
export function aggregateSeasonStandingsFromOfficialArtifacts(
  events: OfficialSeasonEventArtifact[],
  opts: {
    seasonId: string
    officialRounds: Set<number>
    trustedEventIds?: string[]
    resolvers?: AggregationResolvers
  },
): StandingsAccumResult {
  const resolvers = opts.resolvers || defaultResolvers
  const driversMap = new Map<string, AccumDriverLine>()
  const constructorsMap = new Map<string, AccumConstructorLine>()
  const eventsConsidered: StandingsAccumEventRef[] = []
  const unresolvedIdentities: StandingsAccumUnresolved[] = []
  let roundsScored = 0

  const sorted = [...events].sort((a, b) => a.round - b.round)

  for (const ev of sorted) {
    const results = ev.results || null
    let race = results?.homologatedResult || null
    const isTrusted = (opts.trustedEventIds || []).includes(ev.eventId)
    const hasOfficialReceipt = opts.officialRounds.has(ev.round)

    // LEGACY-RESULT-FALLBACK-01 (13/11/2026)
    // -------------------------------------
    // Eventos encerrados por versões anteriores do jogo têm `raceResults` +
    // `pointsDistributed` mas NENHUM `homologatedResult`. Antes, a linha abaixo
    // descartava a rodada, o agregador somava zero e o fechamento caía no modo
    // incremental — o mesmo mecanismo que congelou o Mundial de 2027.
    //
    // Medido na carreira 3d5g9h2esk65u3r: R1, R2 e R3 completas, com classificação de
    // 22 pilotos em `raceResults`, e `homologatedResult` ausente nas três.
    //
    // Correção: quando o recibo oficial existe (a corrida FOI homologada e fechada) mas
    // o artefato não foi gravado por ser de versão antiga, sintetizamos um artefato
    // equivalente a partir de `raceResults` + `pointsDistributed`. Nada é inventado:
    // posição, pontos, equipe e vencedor vêm do próprio evento.
    if (!race && results && hasOfficialReceipt) {
      race = synthesizeLegacyHomologatedResult(results)
    }

    // RESULT-AUTHORITY: só pontua resultado HOMOLOGADO com recibo oficial
    // correspondente (ou o evento sendo homologado neste fluxo).
    if (!race || race.status !== 'HOMOLOGATED' || (!hasOfficialReceipt && !isTrusted)) continue
    // _RERUN oficial substitui o antigo: o evento carrega apenas o artefato vigente.
    // VOIDED não pontua. Provisório/preview/checkpoint nunca chega aqui.

    const classification = race.classification || []
    const driverTeamByRound = new Map<
      string,
      { teamId: string; teamName: string; teamCode: string }
    >()
    for (const entry of classification) {
      driverTeamByRound.set(entry.driverId, {
        teamId: entry.teamId || '',
        teamName: entry.teamName || '',
        teamCode: entry.teamCode || '',
      })
    }

    // ---- Pontos do GP (uma única vez por rodada) ----
    let raceScored = false
    for (const entry of classification) {
      const pts = Number(entry.points) || 0
      if (pts > 0) raceScored = true
      const teamRef = driverTeamByRound.get(entry.driverId)
      accumulateDriver(
        driversMap,
        unresolvedIdentities,
        resolvers,
        ev.round,
        entry.driverId,
        entry.driverName || '',
        teamRef?.teamId || '',
        teamRef?.teamName || '',
        teamRef?.teamCode || '',
        pts,
        entry.driverId === race.winnerDriverId ? 1 : 0,
        (race.podiumDriverIds || []).includes(entry.driverId) ? 1 : 0,
        // DEAD-HEAT-02: posição de chegada do piloto nesta corrida.
        Number(entry.position) || 0,
      )
    }
    // Construtores: soma por equipe REGISTRADA NO RESULTADO OFICIAL desta rodada
    for (const [driverId, teamRef] of driverTeamByRound.entries()) {
      const entry = classification.find((c) => c.driverId === driverId)
      const pts = Number(entry?.points) || 0
      const isWinner = race.winnerDriverId === driverId
      const isPodium = (race.podiumDriverIds || []).includes(driverId)
      if (pts > 0 || isWinner || isPodium) {
        // Validação de elegibilidade para a temporada (rejeita construtores fora do grid sem justificativa)
        if (
          resolvers.isTeamEligibleForSeason &&
          !resolvers.isTeamEligibleForSeason(teamRef.teamId)
        ) {
          unresolvedIdentities.push({
            kind: 'TEAM',
            id: `${teamRef.teamId}:REJECTED_OFF_GRID`,
            round: ev.round,
          })
          continue
        }

        accumulateConstructor(
          constructorsMap,
          unresolvedIdentities,
          resolvers,
          ev.round,
          teamRef.teamId,
          teamRef.teamName,
          teamRef.teamCode,
          pts,
          isWinner ? 1 : 0,
          isPodium ? 1 : 0,
          // DEAD-HEAT-02: para construtores, a "posição" é a do melhor carro da
          // equipe naquela corrida. Como este laço é POR PILOTO, o acumulador de
          // equipe soma as duas posições — então usamos a mesma contagem de pilotos
          // para efeito de desempate, que é o que a regra compara.
          Number(entry?.position) || 0,
        )
      }
    }

    // ---- Pontos da Sprint (uma única vez por rodada, sem sobrescrever o GP) ----
    const sprint = results?.homologatedSprintResult || null
    const sprintScored = Boolean(sprint && sprint.status === 'HOMOLOGATED')
    if (sprintScored) {
      const sprintPoints = sprint.pointsDistributed || {}
      // DEAD-HEAT-02 — SPRINT TAMBÉM CONTA NO DESEMPATE.
      //
      // O Art. 7.2 fala em "greatest number of first places in a race". A sprint é
      // corrida no regulamento e o app já a pontua. Antes, a chamada da sprint
      // passava `0, 0` e omitia a posição — quem vencia sprints não levava vantagem
      // nenhuma no desempate.
      const sprintClassification = (sprint?.classification || []) as Array<{
        driverId?: string
        position?: number
      }>
      const posicaoSprint = (driverId: string): number => {
        const linha = sprintClassification.find((c) => String(c.driverId) === driverId)
        return Number(linha?.position) || 0
      }
      for (const [driverId, pts] of Object.entries(sprintPoints)) {
        const earned = Number(pts) || 0
        if (earned <= 0) continue
        const teamRef = driverTeamByRound.get(driverId) || {
          teamId: '',
          teamName: '',
          teamCode: '',
        }
        accumulateDriver(
          driversMap,
          unresolvedIdentities,
          resolvers,
          ev.round,
          driverId,
          '',
          teamRef.teamId,
          teamRef.teamName,
          teamRef.teamCode,
          earned,
          posicaoSprint(driverId) === 1 ? 1 : 0,
          posicaoSprint(driverId) >= 1 && posicaoSprint(driverId) <= 3 ? 1 : 0,
          // DEAD-HEAT-02: posição na sprint conta para o desempate.
          posicaoSprint(driverId),
        )
        if (
          resolvers.isTeamEligibleForSeason &&
          !resolvers.isTeamEligibleForSeason(teamRef.teamId)
        ) {
          unresolvedIdentities.push({
            kind: 'TEAM',
            id: `${teamRef.teamId}:REJECTED_OFF_GRID`,
            round: ev.round,
          })
          continue
        }

        accumulateConstructor(
          constructorsMap,
          unresolvedIdentities,
          resolvers,
          ev.round,
          teamRef.teamId,
          teamRef.teamName,
          teamRef.teamCode,
          earned,
          posicaoSprint(driverId) === 1 ? 1 : 0,
          posicaoSprint(driverId) >= 1 && posicaoSprint(driverId) <= 3 ? 1 : 0,
          posicaoSprint(driverId),
        )
      }
    }

    if (raceScored || sprintScored) roundsScored += 1
    eventsConsidered.push({
      eventId: ev.eventId,
      round: ev.round,
      trackName: ev.trackName || race.trackName || '',
      status: ev.status || '',
      hasOfficialRace: raceScored,
      hasOfficialSprint: sprintScored,
    })
  }

  // ---------------------------------------------------------------------
  // DEAD-HEAT-02 (20/11/2026) — DESEMPATE DE CAMPEONATO (Art. 7.2 da FIA).
  //
  // REGRA (FIA 2025 Sporting Regulations, Art. 7.2):
  //   "If two or more constructors or drivers finish the Championship with the same
  //    number of points, the higher place shall be awarded to:
  //     a) the holder of the greatest number of FIRST places in a race,
  //     b) if the same, the greatest number of SECOND places,
  //     c) if the same, the greatest number of THIRD places and so on until a
  //        winner emerges,
  //     d) if that fails, the FIA nominates."
  //
  // COMO ESTAVA: comparava `points` e depois só `wins`. Entre dois pilotos com os
  // mesmos pontos e as mesmas vitórias, a ordem era a de inserção no Map — que é a
  // ordem dos eventos. Isso não é desempate: é acaso. Faltavam os segundos
  // lugares, os terceiros, e assim por diante.
  //
  // COMO FICA: cada sujeito carrega `finishCounts` — quantas vezes terminou em 1º,
  // 2º, 3º... (até a 20ª, que cobre qualquer grid com folga). A comparação percorre
  // essas posições em ordem: mais 1ºs, depois mais 2ºs, depois mais 3ºs. Se tudo
  // empatar, o critério final é o id (determinístico e estável — reproduz o item d
  // da regra, que deixa a decisão a critério do organizador, de forma auditável).
  // ---------------------------------------------------------------------
  const compararPorContagem = (
    a: { finishCounts?: number[]; points: number; id: string },
    b: { finishCounts?: number[]; points: number; id: string },
  ): number => {
    if (b.points !== a.points) return b.points - a.points
    const ca = a.finishCounts || []
    const cb = b.finishCounts || []
    const limite = Math.max(ca.length, cb.length, 1)
    for (let pos = 0; pos < limite; pos++) {
      const va = ca[pos] || 0
      const vb = cb[pos] || 0
      if (va !== vb) return vb - va
    }
    // Último recurso determinístico (item d): ordem estável por id.
    return String(a.id).localeCompare(String(b.id))
  }

  const driversStandings = [...driversMap.values()]
    .map((d) => ({ ...d, id: d.driverId }))
    .sort(compararPorContagem)
    .map(({ id: _id, ...resto }) => resto)

  const constructorsStandings = [...constructorsMap.values()]
    .map((c) => ({ ...c, id: c.teamId }))
    .sort(compararPorContagem)
    .map(({ id: _id, ...resto }) => resto)

  return {
    seasonId: opts.seasonId,
    driversStandings,
    constructorsStandings,
    eventsConsidered,
    unresolvedIdentities: dedupeUnresolved(unresolvedIdentities),
    totals: {
      drivers: driversStandings.reduce((acc, d) => acc + d.points, 0),
      constructors: constructorsStandings.reduce((acc, c) => acc + c.points, 0),
      roundsScored,
    },
  }
}

function dedupeUnresolved(list: StandingsAccumUnresolved[]): StandingsAccumUnresolved[] {
  const seen = new Set<string>()
  const out: StandingsAccumUnresolved[] = []
  for (const u of list) {
    const key = `${u.kind}:${u.id}:${u.round}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push(u)
  }
  return out
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function accumulateDriver(
  map: Map<string, AccumDriverLine>,
  unresolved: StandingsAccumUnresolved[],
  resolvers: AggregationResolvers,
  round: number,
  driverId: string,
  persistedName: string,
  teamId: string,
  teamName: string,
  teamCode: string,
  points: number,
  wins: number,
  podiums: number,
  /** DEAD-HEAT-02: posição de chegada nesta corrida (0 = não classificado). */
  finishPosition: number = 0,
): void {
  if (!driverId) return
  const resolvedName = resolvers.driverName(driverId, persistedName)
  if (resolvers.isIdLikeOrEmpty(resolvedName)) {
    unresolved.push({ kind: 'DRIVER', id: driverId, round })
  }
  const resolvedTeamName = resolvers.teamName(teamId, teamName)
  const resolvedTeamCode = resolvers.teamCode(teamId, teamCode)
  if (teamId && resolvers.isIdLikeOrEmpty(resolvedTeamName)) {
    unresolved.push({ kind: 'TEAM', id: teamId, round })
  }
  // DEAD-HEAT-02: a contagem por posição é o que sustenta o Art. 7.2.
  // Tamanho 20 cobre qualquer grid (o máximo do jogo é 26 carros; posições acima
  // de 20 são irrelevantes para desempate, porque ninguém desempata por 21º).
  const TAMANHO_CONTAGEM = 20
  const somarPosicao = (contagem: number[] | undefined): number[] => {
    const arr =
      contagem && contagem.length >= TAMANHO_CONTAGEM
        ? [...contagem]
        : [...(contagem || []), ...Array(TAMANHO_CONTAGEM).fill(0)].slice(0, TAMANHO_CONTAGEM)
    if (finishPosition >= 1 && finishPosition <= TAMANHO_CONTAGEM) {
      arr[finishPosition - 1] += 1
    }
    return arr
  }

  const existing = map.get(driverId)
  if (existing) {
    existing.points += points
    existing.wins += wins
    existing.podiums += podiums
    existing.finishCounts = somarPosicao(existing.finishCounts)
    if (!resolvers.isIdLikeOrEmpty(resolvedName)) existing.driverName = resolvedName
  } else {
    map.set(driverId, {
      driverId,
      driverName: resolvedName,
      teamId,
      teamName: resolvedTeamName,
      points,
      wins,
      podiums,
      finishCounts: somarPosicao(undefined),
    })
  }
  void teamCode
}

function accumulateConstructor(
  map: Map<string, AccumConstructorLine>,
  unresolved: StandingsAccumUnresolved[],
  resolvers: AggregationResolvers,
  round: number,
  teamId: string,
  teamName: string,
  teamCode: string,
  points: number,
  wins: number,
  podiums: number,
  /** DEAD-HEAT-02: posição de chegada do carro nesta corrida (0 = não classificado). */
  finishPosition: number = 0,
): void {
  if (!teamId) return
  const resolvedName = resolvers.teamName(teamId, teamName)
  const resolvedCode = resolvers.teamCode(teamId, teamCode)
  if (resolvers.isIdLikeOrEmpty(resolvedName)) {
    unresolved.push({ kind: 'TEAM', id: teamId, round })
  }
  const TAMANHO_CONTAGEM = 20
  const somarPosicaoEquipe = (contagem: number[] | undefined): number[] => {
    const arr =
      contagem && contagem.length >= TAMANHO_CONTAGEM
        ? [...contagem]
        : [...(contagem || []), ...Array(TAMANHO_CONTAGEM).fill(0)].slice(0, TAMANHO_CONTAGEM)
    if (finishPosition >= 1 && finishPosition <= TAMANHO_CONTAGEM) {
      arr[finishPosition - 1] += 1
    }
    return arr
  }

  const existing = map.get(teamId)
  if (existing) {
    existing.points += points
    existing.wins += wins
    existing.podiums += podiums
    existing.finishCounts = somarPosicaoEquipe(existing.finishCounts)
    if (!resolvers.isIdLikeOrEmpty(resolvedCode)) existing.teamCode = resolvedCode
  } else {
    map.set(teamId, {
      teamId,
      teamName: resolvedName,
      teamCode: resolvedCode,
      points,
      wins,
      podiums,
      finishCounts: somarPosicaoEquipe(undefined),
    })
  }
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/**
 * Carrega eventos + recibos oficiais da temporada e reconstrói o Mundial
 * canonicamente (poucas chamadas: 1x eventos, 1x recibos; agregação em memória).
 */
export async function rebuildSeasonStandingsFromOfficialResults(
  careerId: string,
  season: Pick<SeasonRecord, 'id' | 'year' | 'drivers_standings' | 'constructors_standings'>,
  opts?: {
    trustedEventIds?: string[]
    /**
     * STANDINGS-ORDER-FIX-01 (13/11/2026): artefato do evento que está sendo fechado
     * NESTE instante.
     *
     * O fechamento da rodada calculava o Mundial ANTES de gravar o `homologatedResult`
     * no evento. O agregador relê os eventos do banco, não encontrava a corrida
     * corrente e a ignorava — em TODAS as rodadas. Resultado medido: o Mundial congelou
     * e a R9 (Russell vencedor) não entrou, 852 pts quando o correto era 954.
     *
     * `trustedEventIds` sozinho não resolvia: ele dispensa o RECIBO, mas o agregador
     * continuava sem o ARTEFATO. Este campo entrega o resultado em memória para a
     * rodada corrente, então o cálculo já enxerga a corrida que está sendo fechada.
     */
    eventOverride?: {
      eventId: string
      round: number
      trackName?: string
      status?: string
      results: OfficialSeasonEventArtifact['results']
    }
  },
): Promise<StandingsAccumResult> {
  const events = await pb
    .collection('season_events')
    .getFullList<SeasonEventRecord>({ filter: `season_id = "${season.id}"`, sort: 'round' })

  // STANDINGS-RECEIPT-FILTER-01 (13/11/2026): o filtro procurava o trecho
  // `RACE_OFFICIAL_<seasonId>_R` com `~` (LIKE '%...%'), mas a chave REAL gravada é
  // `RACE_OFFICIAL_<careerId>_<seasonId>_R<n>` — o careerId fica no MEIO, então o trecho
  // procurado nunca aparece contíguo e o filtro devolvia **0 recibos** de 32 existentes.
  //
  // Consequência medida: `officialRounds` saía vazio, a agregação descartava TODAS as
  // rodadas, `rebuilt.driversStandings` voltava vazio, e o fechamento da rodada caía no
  // fallback incremental — que soma a partir de `season.drivers_standings` vindo da tela.
  // Como a tela não andava, o Mundial CONGELOU na R6: 12 de 22 pilotos com pontuação
  // errada (Albon P2 no Mônaco com 18 pts, registrado com 4).
  //
  // Correção: buscar só pelo marcador estável `RACE_OFFICIAL` e casar o prefixo completo
  // em JS — que é exatamente o que o laço abaixo já fazia (`key.startsWith(marker)`).
  const receipts = await pb
    .collection('career_receipts')
    .getFullList<CareerReceiptRecord>({
      filter: `career_id = "${careerId}" && idempotency_key ~ "RACE_OFFICIAL"`,
      sort: '-created',
    })
    .catch(() => [] as CareerReceiptRecord[])

  const officialRounds = new Set<number>()
  for (const r of receipts) {
    if (r.status !== 'EXECUTED') continue
    const key = r.idempotency_key || ''
    const marker = `RACE_OFFICIAL_${careerId}_${season.id}_R`
    if (!key.startsWith(marker)) continue
    const roundPart = key.slice(marker.length)
    const roundNum = parseInt(roundPart, 10)
    if (!Number.isNaN(roundNum)) officialRounds.add(roundNum)
  }

  // Pré-aquecer nomes canônicos (catálogo → coleções drivers/teams)
  const driverIds: string[] = []
  const teamIds: string[] = []
  for (const ev of events) {
    const hom: OfficialHomologatedResult | undefined = ev.results?.homologatedResult
    if (!hom || hom.status !== 'HOMOLOGATED') continue
    for (const c of hom.classification || []) {
      if (c.driverId) driverIds.push(c.driverId)
      if (c.teamId) teamIds.push(c.teamId)
    }
  }
  await preloadCanonicalNames({ driverIds, teamIds }).catch(() => undefined)

  // STANDINGS-ORDER-FIX-01: monta a lista de artefatos e SUBSTITUI a rodada corrente
  // pelo artefato em memória, quando fornecido. Sem isso o cálculo roda com o evento
  // ainda sem `homologatedResult` e a corrida sendo fechada nunca pontua.
  const artifacts: OfficialSeasonEventArtifact[] = events.map((ev) => ({
    eventId: ev.id,
    round: ev.round,
    trackName: ev.track_name,
    status: ev.status,
    results: ev.results as OfficialSeasonEventArtifact['results'],
  }))

  const override = opts?.eventOverride
  if (override) {
    const jaExiste = artifacts.some((a) => a.eventId === override.eventId)
    const entrada: OfficialSeasonEventArtifact = {
      eventId: override.eventId,
      round: override.round,
      trackName: override.trackName || '',
      status: override.status || 'COMPLETED',
      results: override.results,
    }
    if (jaExiste) {
      for (let i = 0; i < artifacts.length; i++) {
        if (artifacts[i].eventId === override.eventId) artifacts[i] = entrada
      }
    } else {
      artifacts.push(entrada)
    }
  }

  // A rodada em memória também conta como oficial para fins de pontuação.
  const roundsParaPontuar = new Set<number>(officialRounds)
  if (override) roundsParaPontuar.add(override.round)

  return aggregateSeasonStandingsFromOfficialArtifacts(artifacts, {
    seasonId: season.id,
    officialRounds: roundsParaPontuar,
    trustedEventIds: opts?.trustedEventIds,
  })
}

/**
 * Aplica o rebuild persistindo drivers e constructors standings no MESMO update
 * (nunca um Mundial novo e outro antigo). Com receipt idempotente opcional:
 * se a gravação falhar, o receipt NÃO é criado — rerun seguro.
 */
export async function applyRebuiltSeasonStandings(
  careerId: string,
  season: SeasonRecord,
  opts?: { receiptKey?: string },
): Promise<StandingsAccumResult & { receiptKey: string | null; persisted: boolean }> {
  const rebuilt = await rebuildSeasonStandingsFromOfficialResults(careerId, season)
  if (rebuilt.unresolvedIdentities.length > 0) {
    throw new Error(
      `UNRESOLVED_IDENTITY: ${JSON.stringify(rebuilt.unresolvedIdentities.slice(0, 10))}`,
    )
  }

  await pb.collection('seasons').update<SeasonRecord>(season.id, {
    drivers_standings: rebuilt.driversStandings,
    constructors_standings: rebuilt.constructorsStandings,
  })

  let receiptKey: string | null = null
  if (opts?.receiptKey) {
    receiptKey = opts.receiptKey
    const existing = await pb
      .collection('career_receipts')
      .getFirstListItem<CareerReceiptRecord>(`idempotency_key = "${receiptKey}"`)
      .catch(() => null)
    if (!existing) {
      const userId = pb.authStore.record?.id
      if (userId) {
        await pb.collection('career_receipts').create<CareerReceiptRecord>({
          career_id: careerId,
          user_id: userId,
          action_type: 'SEASON_STANDINGS_ACCUM_REPAIR',
          idempotency_key: receiptKey,
          payload: {
            seasonId: season.id,
            year: season.year,
            eventsConsidered: rebuilt.eventsConsidered,
            totals: rebuilt.totals,
          },
          status: 'EXECUTED',
        })
      }
    }
  }

  return { ...rebuilt, receiptKey, persisted: true }
}
