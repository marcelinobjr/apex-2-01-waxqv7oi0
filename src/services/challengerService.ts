/**
 * challengerService — APEX Challenger (ENTREGA-04)
 *
 * A Challenger é um CAMPEONATO INDEPENDENTE dentro do universo da F1. Ela usa o
 * MESMO motor esportivo (`raceEngine`) — não há um segundo motor. O que muda é
 * só o grid, o calendário e a tabela de pontos.
 *
 * POR QUE NÃO DUPLIQUEI O MOTOR
 * -----------------------------
 * `simulateQualifying` e `simulateRace` recebem competidores, circuito, seed e
 * política de pontuação. Nada neles é "F1". Então a Challenger monta a lista de
 * competidores a partir das 22 equipes dela e chama as mesmas funções, passando
 * a política própria (10-8-6-5-4-3-2-1, sem Sprint, sem bônus). Zero duplicação.
 *
 * ESTADO
 * ------
 * Persistido em `career_state.contracts_ledger.challengerState`, no mesmo
 * padrão já usado por `feederState` e `academyState`. Campo novo, opcional:
 * carreira sem Challenger simplesmente não tem o objeto — e nada quebra.
 *
 * CALENDÁRIO
 * ----------
 * 12 provas, nas etapas PARES do calendário da F1 (2, 4, ... 24). O circuito
 * de cada prova é o mesmo circuito daquela etapa da F1 — calendário integrado,
 * resultados independentes.
 */

import { teams, drivers, engines, circuits } from '@/data/game'
import type { CareerRecord, CareerStateRecord, ContractsLedger } from '@/services/career'
import {
  CHALLENGER_2026_LINEUP,
  CHALLENGER_SCORING,
  CHALLENGER_ROUNDS_COUNT,
  challengerF1Rounds,
  type ChallengerLineup,
} from '@/data/challengerPreset'
import type { CompetitorEntry } from '@/services/raceEngine'
import { buildCompetitorsList, simulateQualifying, simulateRace } from '@/services/raceEngine'
import { FIA_2026_SCORING_POLICY, type ScoringPolicy } from '@/services/scoringPolicyService'

/* ------------------------------------------------------------------ */
/* Tipos de estado                                                     */
/* ------------------------------------------------------------------ */

export interface ChallengerRoundResult {
  /** Etapa da F1 em que a prova aconteceu (2, 4, ... 24). */
  f1Round: number
  /** Número da prova da Challenger (1..12). */
  round: number
  circuitId: string
  circuitName: string
  seasonYear: number
  /** Classificação final, já ordenada por posição. */
  results: Array<{
    position: number
    driverId: string
    driverName: string
    teamId: string
    teamName: string
    points: number
    status: string
    fastestLapS?: number
  }>
  /** Volta rápida da prova (informativa: não dá ponto). */
  fastestLapDriverId?: string
  simulatedAt: string
}

export interface ChallengerStandingEntry {
  id: string
  name: string
  points: number
  wins: number
  podiums: number
  /** Null quando ainda não correu. */
  bestFinish: number | null
}

export interface ChallengerState {
  /** Equipes e escalações congeladas na criação. */
  teams: ChallengerLineup[]
  /** Etapas da F1 que hospedam prova da Challenger. */
  f1Rounds: number[]
  /** Resultados por prova já disputada NA TEMPORADA CORRENTE. */
  results: ChallengerRoundResult[]
  /** Política de pontos congelada. */
  scoring: {
    gpPoints: number[]
    sprintEnabled: boolean
    poleBonus: number
    fastestLapBonus: number
  }
  /**
   * TEMPORADAS ENCERRADAS — histórico preservado.
   *
   * Cada virada de temporada empilha aqui a classificação final, os campeões e
   * TODAS as provas daquele ano. Nada é apagado: `results` volta vazio para a
   * temporada nova, e o ano anterior continua legível neste array.
   *
   * Opcional: estado criado antes desta entrega não tem o campo.
   */
  seasons?: ChallengerSeasonArchive[]
  createdAt: string
  updatedAt: string
}

/** Uma temporada da Challenger já encerrada e congelada. */
export interface ChallengerSeasonArchive {
  seasonYear: number
  drivers: Array<{ id: string; name: string; points: number; wins: number; podiums: number }>
  constructors: Array<{ id: string; name: string; points: number; wins: number; podiums: number }>
  results: ChallengerRoundResult[]
  driversChampionId: string | null
  constructorsChampionId: string | null
  fechadaEm: string
}

/* ------------------------------------------------------------------ */
/* Política de pontuação da Challenger                                 */
/* ------------------------------------------------------------------ */

/**
 * Converte a tabela aprovada no formato `ScoringPolicy` que o motor consome.
 * Não inventa nada: usa os números de `CHALLENGER_SCORING`.
 */
export function challengerScoringPolicy(): ScoringPolicy {
  return {
    ...FIA_2026_SCORING_POLICY,
    id: 'APEX_CHALLENGER_2026',
    gpPoints: [...CHALLENGER_SCORING.gpPoints],
    // Sem Sprint: a tabela é vazia E a flag está desligada, para que nenhum
    // caminho do motor distribua ponto de corrida curta por engano.
    sprintPoints: [],
    sprintEnabled: false,
    poleBonus: 0,
    fastestLapBonus: 0,
  }
}

/* ------------------------------------------------------------------ */
/* Estado                                                              */
/* ------------------------------------------------------------------ */

function readLedger(state: CareerStateRecord | null | undefined): ContractsLedger | null {
  const raw = state?.contracts_ledger as unknown
  if (raw && typeof raw === 'object') return raw as ContractsLedger
  if (typeof raw === 'string') {
    try {
      const p = JSON.parse(raw)
      return p && typeof p === 'object' ? (p as ContractsLedger) : null
    } catch {
      return null
    }
  }
  return null
}

/** Lê o estado da Challenger do ledger da carreira. Null = carreira sem Challenger. */
export function readChallengerState(
  state: CareerStateRecord | null | undefined,
): ChallengerState | null {
  const ledger = readLedger(state)
  const raw = (ledger as unknown as { challengerState?: unknown })?.challengerState
  if (!raw) return null
  if (typeof raw === 'object') return raw as ChallengerState
  if (typeof raw === 'string') {
    try {
      const p = JSON.parse(raw)
      return p && typeof p === 'object' ? (p as ChallengerState) : null
    } catch {
      return null
    }
  }
  return null
}

/**
 * Cria o estado inicial da Challenger.
 *
 * `lineups` permite que a Carreira Personalizada escolha QUAIS equipes ficam na
 * Challenger; sem argumento, usa a escalação aprovada das 22.
 */
export function buildInitialChallengerState(params: {
  seasonYear: number
  totalF1Rounds: number
  lineups?: ChallengerLineup[]
}): ChallengerState {
  const lineups =
    params.lineups && params.lineups.length > 0 ? params.lineups : CHALLENGER_2026_LINEUP
  const now = new Date().toISOString()
  return {
    teams: lineups.map((l) => ({ ...l })),
    f1Rounds: challengerF1Rounds(params.totalF1Rounds),
    results: [],
    scoring: {
      gpPoints: [...CHALLENGER_SCORING.gpPoints],
      sprintEnabled: CHALLENGER_SCORING.sprintEnabled,
      poleBonus: CHALLENGER_SCORING.poleBonus,
      fastestLapBonus: CHALLENGER_SCORING.fastestLapBonus,
    },
    createdAt: now,
    updatedAt: now,
  }
}

/* ------------------------------------------------------------------ */
/* Simulação                                                           */
/* ------------------------------------------------------------------ */

/**
 * Monta os competidores da Challenger reaproveitando `buildCompetitorsList`.
 *
 * O truque: `buildCompetitorsList` só depende de `teams_config_frozen`,
 * `universed_type`, `managed_team_id` e `master_seed`. Passando um objeto no
 * formato de carreira com as 22 equipes da Challenger e universo
 * `grid_expandido` (22 equipes), ela devolve os 44 carros — com atributos de
 * piloto, baseline de equipe e motor vindos do catálogo. Nenhuma linha de
 * física é reescrita aqui.
 */
export function buildChallengerCompetitors(
  career: CareerRecord,
  challenger: ChallengerState,
): CompetitorEntry[] {
  // `managed_team_id` continua sendo a equipe da F1 do jogador — que NÃO está
  // na Challenger. Assim nenhuma equipe da Challenger é marcada como "do
  // jogador" (isPlayerTeam) nem recebe o multiplicador de power factor, que é
  // um ajuste exclusivo da equipe gerenciada.
  const pseudoCareer = {
    ...career,
    universe_type: 'grid_expandido',
    managed_team_id: career.managed_team_id,
    teams_config_frozen: challenger.teams.map((t) => ({
      teamId: t.teamId,
      teamName: t.teamName,
      teamCode: teams.find((x) => x.id === t.teamId)?.codigo || 'CH',
      powerFactor: 100,
      driver1Id: t.driver1Id,
      driver2Id: t.driver2Id,
      engineId: t.engineId,
      reserveDriverId: t.reserveDriverId,
    })),
  } as CareerRecord

  return buildCompetitorsList(pseudoCareer, [], null)
}

/**
 * Resolve o circuito de uma prova da Challenger: o mesmo circuito da etapa
 * (par) da F1 correspondente.
 */
export function challengerCircuitForRound(career: CareerRecord, f1Round: number) {
  const cal = career.calendar_frozen as unknown
  const snapshot =
    cal && typeof cal === 'object'
      ? (cal as { rounds?: Array<{ round: number; circuit_id: string }> })
      : null
  const snapshotRound = snapshot?.rounds?.find((r) => Number(r.round) === Number(f1Round))
  const circuitId = snapshotRound?.circuit_id
  if (circuitId) {
    const c = circuits.find((x) => x.id === circuitId)
    if (c) return c
  }
  // Fallback determinístico: mesma posição no catálogo, sem inventar circuito.
  const idx = Math.max(0, Math.min(circuits.length - 1, f1Round - 1))
  return circuits[idx]
}

/**
 * Simula UMA prova da Challenger e devolve o resultado pronto para gravar.
 * Determinístico: a semente inclui carreira, ano, prova e circuito.
 */
export function simulateChallengerRound(params: {
  career: CareerRecord
  challenger: ChallengerState
  f1Round: number
  round: number
  seasonYear: number
}): ChallengerRoundResult {
  const { career, challenger, f1Round, round, seasonYear } = params
  const circuit = challengerCircuitForRound(career, f1Round)
  const competitors = buildChallengerCompetitors(career, challenger)
  const seed = `${career.master_seed || 'APEX'}_CHALLENGER_Y${seasonYear}_R${round}_${circuit.id}`
  const policy = challengerScoringPolicy()

  const quali = simulateQualifying(competitors, circuit, seed)
  const race = simulateRace(competitors, quali.startingGrid, circuit, seed, undefined, policy)

  const results = race.results.map((r) => ({
    position: r.position,
    driverId: r.driverId,
    driverName: r.driverName,
    teamId: r.teamId,
    teamName: r.teamName,
    points: r.points,
    status: r.status,
    fastestLapS: r.fastestLapS,
  }))

  return {
    f1Round,
    round,
    circuitId: circuit.id,
    circuitName: circuit.nome,
    seasonYear,
    results,
    fastestLapDriverId: race.fastestLap?.driverId,
    simulatedAt: new Date().toISOString(),
  }
}

/* ------------------------------------------------------------------ */
/* Classificação                                                       */
/* ------------------------------------------------------------------ */

/**
 * Calcula as duas tabelas a partir dos resultados gravados.
 *
 * Só considera prova COM resultado. Como cada prova é gravada uma única vez
 * (`results` indexado por `round`), não há como contar em dobro.
 */
export function computeChallengerStandings(challenger: ChallengerState): {
  drivers: ChallengerStandingEntry[]
  constructors: ChallengerStandingEntry[]
} {
  const drv = new Map<string, ChallengerStandingEntry>()
  const con = new Map<string, ChallengerStandingEntry>()

  const nomeEquipe = new Map(challenger.teams.map((t) => [t.teamId, t.teamName]))

  for (const res of challenger.results) {
    for (const r of res.results) {
      const d = drv.get(r.driverId) || {
        id: r.driverId,
        name: r.driverName || drivers.find((x) => x.id === r.driverId)?.nome || r.driverId,
        points: 0,
        wins: 0,
        podiums: 0,
        bestFinish: null as number | null,
      }
      d.points += r.points
      if (r.position === 1) d.wins += 1
      if (r.position <= 3) d.podiums += 1
      if (d.bestFinish === null || r.position < d.bestFinish) d.bestFinish = r.position
      drv.set(r.driverId, d)

      const c = con.get(r.teamId) || {
        id: r.teamId,
        name: r.teamName || nomeEquipe.get(r.teamId) || r.teamId,
        points: 0,
        wins: 0,
        podiums: 0,
        bestFinish: null as number | null,
      }
      c.points += r.points
      if (r.position === 1) c.wins += 1
      if (r.position <= 3) c.podiums += 1
      if (c.bestFinish === null || r.position < c.bestFinish) c.bestFinish = r.position
      con.set(r.teamId, c)
    }
  }

  const sortear = (m: Map<string, ChallengerStandingEntry>) =>
    [...m.values()].sort(
      (a, b) => b.points - a.points || b.wins - a.wins || a.name.localeCompare(b.name),
    )

  return { drivers: sortear(drv), constructors: sortear(con) }
}

/** Nome do motor a partir do ID, para exibição. */
export function engineName(engineId: string): string {
  return engines.find((e) => e.id === engineId)?.nome || engineId
}

/**
 * Grava o estado da Challenger de volta no ledger da carreira.
 *
 * Lê o `contracts_ledger` ATUAL e troca só a chave `challengerState` — nunca
 * regrava o ledger inteiro a partir de uma cópia velha, senão apagaria
 * alterações feitas por outro serviço enquanto a tela estava aberta.
 */
export async function saveChallengerState(params: {
  careerId: string
  challenger: ChallengerState
}): Promise<void> {
  const { careerService } = await import('@/services/career')
  const estado = await careerService.getCareerState(params.careerId)
  const ledgerAtual = readLedger(estado) || ({} as ContractsLedger)
  const atualizado = {
    ...ledgerAtual,
    challengerState: {
      ...params.challenger,
      updatedAt: new Date().toISOString(),
    },
  }
  await careerService.updateCareerState(params.careerId, {
    contracts_ledger: atualizado as never,
  })
}

/**
 * Simula todas as provas da Challenger cuja etapa da F1 JÁ foi disputada e
 * ainda não tem resultado. Idempotente: prova com resultado não é re-simulada.
 *
 * `f1RoundFinished` é a etapa mais avançada concluída na F1. A Challenger corre
 * "conforme o avanço da temporada" — nunca antes da etapa que a hospeda.
 */
export function simulatePendingRounds(params: {
  career: CareerRecord
  challenger: ChallengerState
  f1RoundFinished: number
  seasonYear: number
}): { challenger: ChallengerState; simuladas: number } {
  const { career, f1RoundFinished, seasonYear } = params
  let challenger = params.challenger
  let simuladas = 0

  const jaFeitas = new Set(challenger.results.map((r) => r.round))

  for (let i = 0; i < challenger.f1Rounds.length; i++) {
    const f1Round = challenger.f1Rounds[i]
    const round = i + 1
    if (f1Round > f1RoundFinished) continue
    if (jaFeitas.has(round)) continue

    const resultado = simulateChallengerRound({
      career,
      challenger,
      f1Round,
      round,
      seasonYear,
    })
    challenger = { ...challenger, results: [...challenger.results, resultado] }
    simuladas += 1
  }

  return { challenger, simuladas }
}

/** Quantas provas a Challenger tem nesta carreira. */
export function challengerRoundCount(challenger: ChallengerState | null): number {
  if (!challenger) return CHALLENGER_ROUNDS_COUNT
  return challenger.f1Rounds.length
}

/**
 * ENTREGA-04 — candidatas da Challenger para substituir a última equipe da F1.
 *
 * REGRA DO PROPRIETÁRIO: a substituição é DECISÃO DO JOGADOR no fim da
 * temporada. Não existe promoção nem rebaixamento automático — esta função só
 * MONTA A LISTA de quem poderia subir. Quem decide é o jogador, pelo serviço
 * existente de substituição de equipe (`seasonTeamReplacementService`), que já
 * grava recibo idempotente e já respeita a regra de não substituir a equipe
 * humana.
 *
 * Elegibilidade: equipe da Challenger que NÃO está no grid da F1 desta carreira.
 * Uma equipe que já corre na F1 não é candidata — não há o que substituir.
 */
export function challengerReplacementCandidates(params: {
  challenger: ChallengerState | null
  f1TeamIds: readonly string[]
}): Array<{ teamId: string; teamName: string; engineName: string }> {
  if (!params.challenger) return []
  const naF1 = new Set(params.f1TeamIds)
  return params.challenger.teams
    .filter((t) => !naF1.has(t.teamId))
    .map((t) => ({
      teamId: t.teamId,
      teamName: t.teamName,
      engineName: engineName(t.engineId),
    }))
}
