// =============================================================================
// CAREER-02 · FASE 0.2-B2 (29/11/2026) — CONTEXTO DE FECHAMENTO ESPORTIVO
// =============================================================================
// Ponte entre o fechamento real da corrida (teamManagement) e o acumulador.
//
// O QUE ESTE MÓDULO RESOLVE (ressalvas §3 da OS da B2):
//
//  §3.1 PARTICIPANTES POR SESSÃO — GP e Sprint são sessões diferentes e podem ter
//       participantes diferentes. O contexto é montado POR SESSÃO. A escalação é
//       lida do SNAPSHOT DA TEMPORADA (teams_config_frozen), nunca da escalação
//       atual da equipe — validar o passado com o time de hoje é o erro que esta
//       OS proíbe.
//
//  §3.3 ESTADO DAS SESSÕES — o estado do EVENTO não é o estado das SESSÕES. Um
//       evento pode estar SCHEDULED com a Sprint já concluída. Por isso o estado
//       é derivado da EVIDÊNCIA (existe artefato homologado daquela sessão?) e não
//       do rótulo do evento.
//
//  §3.4 IDENTIDADE — ids estáveis, com compatibilidade legada.
//
// REGRA DE OURO: este módulo NÃO inventa dado histórico. Se o snapshot da
// temporada não permite provar a escalação de uma sessão, devolve `null` para
// aquele grid — e o acumulador tratará como RECONCILIAÇÃO em vez de recusar ou
// aceitar às cegas.

import type { CareerRecord } from './career'
import type { SeasonRecord, SeasonEventRecord } from './teamManagement'
import type { OfficialSeasonEventArtifact } from './seasonStandingsAccumulator'

/** Identificador do campeonato. Hoje só existe a F1; a Challenger é expansão futura. */
export type ChampionshipId = 'F1' | 'CH'

export interface ContextoDeFechamento {
  careerId: string
  seasonId: string
  seasonYear: number
  championshipId: ChampionshipId
  /** Calendário congelado da carreira, já normalizado. `null` se não houver. */
  calendar: { rounds: Array<{ round: number; hasSprint?: boolean; status?: string }> } | null
  /** Marco de reconstrução = última rodada fechada. */
  upToRound: number
  /** Participantes esperados por rodada (grid do snapshot da temporada). */
  expectedParticipantsByRound: Record<number, string[]>
  /** Rodadas cujo grid NÃO pôde ser provado — vão para reconciliação. */
  gridsNaoComprovados: number[]
}

/**
 * Normaliza o calendário congelado da carreira para o formato do acumulador.
 * Compatível com snapshots antigos (que usam `has_sprint` em vez de `format`).
 */
export function buildCalendarFromCareer(
  career: Pick<CareerRecord, 'calendar_frozen'>,
): { rounds: Array<{ round: number; hasSprint?: boolean; status?: string }> } | null {
  const rounds = (career as { calendar_frozen?: { rounds?: unknown[] } }).calendar_frozen?.rounds
  if (!Array.isArray(rounds) || rounds.length === 0) return null
  return {
    rounds: rounds.map((raw, idx) => {
      const r = raw as {
        round?: number
        has_sprint?: boolean
        format?: string
        status?: string
      }
      const isSprint = r.has_sprint === true || String(r.format || '').toUpperCase() === 'SPRINT'
      return {
        // `round` explícito quando existir; senão a posição (snapshots antigos).
        round: Number(r.round) || idx + 1,
        hasSprint: isSprint,
        status: r.status,
      }
    }),
  }
}

/**
 * Participantes esperados na TEMPORADA a partir do snapshot congelado.
 *
 * Por que o snapshot e não `driver_contracts`: a OS §3.1 proíbe validar uma sessão
 * antiga com a escalação atual. O snapshot é o retrato do grid na fundação da
 * temporada — é o dado histórico que existe hoje no projeto.
 */
export function buildSeasonGridFromSnapshot(career: Pick<CareerRecord, 'teams_config_frozen'>): {
  grid: string[]
  comprovado: boolean
} {
  const configs = (career as { teams_config_frozen?: unknown[] }).teams_config_frozen
  if (!Array.isArray(configs) || configs.length === 0) return { grid: [], comprovado: false }
  const grid: string[] = []
  for (const raw of configs) {
    const c = raw as { driver1Id?: string; driver2Id?: string; reserveDriverId?: string }
    // Titulares entram no grid. Reserva NÃO entra: o reserva só participa quando há
    // substituição comprovada — e essa prova não existe hoje. Inventá-la seria
    // criar registro histórico fictício (§3.1).
    if (c.driver1Id) grid.push(String(c.driver1Id))
    if (c.driver2Id) grid.push(String(c.driver2Id))
  }
  const unicos = [...new Set(grid)]
  return { grid: unicos, comprovado: unicos.length > 0 }
}

/**
 * Monta o contexto completo de fechamento.
 *
 * @param currentEvent evento sendo fechado AGORA (entra no marco mesmo que o
 *        banco ainda não tenha o artefato gravado).
 */
export function buildClosingContext(params: {
  career: Pick<CareerRecord, 'id' | 'calendar_frozen' | 'teams_config_frozen'>
  season: Pick<SeasonRecord, 'id' | 'year'>
  currentEvent?: Pick<SeasonEventRecord, 'round'> | null
  championshipId?: ChampionshipId
}): ContextoDeFechamento {
  const calendar = buildCalendarFromCareer(params.career)
  const { grid, comprovado } = buildSeasonGridFromSnapshot(params.career)

  const roundAtual = Number(params.currentEvent?.round) || 0
  const totalCalendario = calendar ? calendar.rounds.length : roundAtual
  // Marco: a rodada que está sendo fechada manda. Sem ela, o calendário inteiro.
  const upToRound = roundAtual > 0 ? roundAtual : totalCalendario

  const expectedParticipantsByRound: Record<number, string[]> = {}
  const gridsNaoComprovados: number[] = []
  if (comprovado && calendar) {
    for (const r of calendar.rounds) {
      if (r.round > upToRound) continue
      if (String(r.status || '').toUpperCase() === 'CANCELLED') continue
      expectedParticipantsByRound[r.round] = grid
    }
  } else {
    // Sem prova: registra o marco como não comprovado (vai para reconciliação).
    for (let r = 1; r <= upToRound; r++) gridsNaoComprovados.push(r)
  }

  return {
    careerId: String(params.career.id),
    seasonId: String(params.season.id),
    seasonYear: Number(params.season.year),
    championshipId: params.championshipId || 'F1',
    calendar,
    upToRound,
    expectedParticipantsByRound,
    gridsNaoComprovados,
  }
}

/**
 * Decide o que fazer com a reconstrução — a autoridade final do fechamento.
 *
 *   SUBSTITUIR   reconstrução íntegra e com cobertura comprovada
 *   RECONCILIAR  informação insuficiente/contraditória → preserva a classificação
 *                válida e registra pendência (NÃO bloqueia a carreira)
 *   RECUSAR      resultado comprovadamente inválido → preserva e registra
 *
 * Não há fallback incremental em nenhum dos três: o que não é provado não pontua,
 * e o que já está gravado não é apagado.
 */
export type DecisaoDeFechamento =
  | { tipo: 'SUBSTITUIR'; motivo: string }
  | { tipo: 'RECONCILIAR'; motivo: string; pendencias: string[] }
  | { tipo: 'RECUSAR'; motivo: string }

export function decidirFechamento(params: {
  rebuilt: {
    coverage: {
      complete: boolean
      missingSessions: Array<{ round: number; session: string; reason: string }>
    }
    flaggedResults: Array<{ round: number; session: string; reasons: string[] }>
    conflicts: Array<{ round: number; session: string; detail: string }>
    driversStandings: unknown[]
  }
  gridsNaoComprovados?: number[]
}): DecisaoDeFechamento {
  const { rebuilt } = params
  const pendencias: string[] = []

  // 1) Contradição PROVADA: conflito de revisão ou resultado estruturalmente inválido.
  //    Isso RECUSA — não é falta de prova, é prova de inconsistência.
  if ((rebuilt.conflicts || []).length > 0) {
    return {
      tipo: 'RECUSAR',
      motivo: `conflito entre resultados da mesma revisão: ${rebuilt.conflicts
        .map((c) => `R${c.round}/${c.session}`)
        .join(', ')}`,
    }
  }
  const invalidos = (rebuilt.flaggedResults || []).filter((f) =>
    f.reasons.some(
      (r) => r.startsWith('POSICAO_INVALIDA') || r.startsWith('PONTOS_INCONSISTENTES'),
    ),
  )
  if (invalidos.length > 0) {
    return {
      tipo: 'RECUSAR',
      motivo: `resultado estruturalmente inválido em ${invalidos
        .map((f) => `R${f.round}/${f.session}`)
        .join(', ')}`,
    }
  }

  // 2) Falta de prova: sessão faltante, truncamento, grid não comprovado.
  //    Isso RECONCILIA — preserva o que está gravado e sinaliza.
  for (const m of rebuilt.coverage.missingSessions || []) {
    pendencias.push(`R${m.round}/${m.session}: ${m.reason}`)
  }
  for (const f of rebuilt.flaggedResults || []) {
    pendencias.push(`R${f.round}/${f.session}: ${f.reasons.join('|')}`)
  }
  for (const r of params.gridsNaoComprovados || []) {
    pendencias.push(`R${r}: grid histórico não comprovado`)
  }

  if (!rebuilt.coverage.complete || pendencias.length > 0) {
    return {
      tipo: 'RECONCILIAR',
      motivo:
        pendencias.length > 0
          ? `${pendencias.length} pendência(s) impedem declarar a reconstrução íntegra`
          : 'cobertura incompleta',
      pendencias,
    }
  }

  if ((rebuilt.driversStandings || []).length === 0) {
    return {
      tipo: 'RECONCILIAR',
      motivo: 'reconstrução sem pilotos — nada a substituir',
      pendencias: [],
    }
  }

  return { tipo: 'SUBSTITUIR', motivo: 'reconstrução íntegra com cobertura completa' }
}

/**
 * Artefato do evento corrente para o acumulador. Isola a construção para que os
 * DOIS caminhos de fechamento (normal e suspenso) usem exatamente o mesmo código.
 */
export function buildCurrentEventArtifact(params: {
  event: Pick<SeasonEventRecord, 'id' | 'round' | 'track_name' | 'results'>
  homologatedResult: unknown
  homologatedSprintResult?: unknown
}): OfficialSeasonEventArtifact {
  const base = (params.event.results || {}) as Record<string, unknown>
  return {
    eventId: params.event.id,
    round: params.event.round,
    trackName: params.event.track_name,
    status: 'COMPLETED',
    results: {
      ...base,
      homologatedResult: params.homologatedResult as never,
      ...(params.homologatedSprintResult !== undefined
        ? { homologatedSprintResult: params.homologatedSprintResult as never }
        : {}),
    } as never,
  }
}
