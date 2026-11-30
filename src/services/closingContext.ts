// =============================================================================
// CAREER-02 · FASE 0.2-B2 (29/11/2026) — CONTEXTO DE FECHAMENTO ESPORTIVO
// =============================================================================
// Ponte entre o fechamento real da corrida (teamManagement) e o acumulador.
//
//  §3.1 PARTICIPANTES POR SESSÃO — GP e Sprint são sessões diferentes. O grid da
//       TEMPORADA, porém, não prova quem correu em cada sessão. Ver a decisão em
//       buildClosingContext.
//
//  §3.3 ESTADO DAS SESSÕES — o estado do EVENTO não é o estado das SESSÕES.
//
//  §3.4 IDENTIDADE — ids estáveis, com compatibilidade legada.
//
// REGRA DE OURO: este módulo NÃO inventa dado histórico.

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
  /**
   * Participantes esperados POR SESSÃO. Vazio por decisão de B2: o grid da
   * temporada não prova quem correu em cada sessão. Só deve ser preenchido por
   * quem tiver registro histórico de escalação por rodada.
   */
  expectedParticipantsByRound: Record<number, string[]>
  /** Rodadas sem registro de escalação comprovado (aviso, não bloqueio). */
  gridsNaoComprovados: number[]
  /** Grid congelado da temporada — diagnóstico, NÃO expectativa por sessão. */
  gridDaTemporada: string[]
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
 * Grid congelado da temporada a partir do snapshot.
 *
 * Serve de DIAGNÓSTICO e de base para quem tiver registro de escalação por rodada.
 * NÃO é prova de participação por sessão — ver buildClosingContext.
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
    // Titulares entram no grid. Reserva NÃO entra: só participa quando há
    // substituição comprovada, e inventá-la seria registro histórico fictício.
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
  const upToRound = roundAtual > 0 ? Math.max(roundAtual, 0) : totalCalendario

  // DECISÃO DE B2 (29/11/2026): o grid da temporada NÃO é prova de quem correu em
  // cada sessão. Alimentar `expectedParticipantsByRound` com ele faria uma
  // substituição legítima virar INESPERADO_SEM_REGISTRO => INVALIDO => a rodada
  // deixaria de pontuar.
  //
  // Como não existe registro histórico de escalação por rodada, a expectativa NÃO
  // é fornecida: o acumulador trata a sessão como RECONCILIACAO (integridade não
  // demonstrável), PONTUA normalmente e sinaliza. Falta de prova não é erro.
  const expectedParticipantsByRound: Record<number, string[]> = {}
  const gridsNaoComprovados: number[] = []
  if (calendar) {
    for (const r of calendar.rounds) {
      if (r.round > upToRound) continue
      if (String(r.status || '').toUpperCase() === 'CANCELLED') continue
      gridsNaoComprovados.push(r.round)
    }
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
    gridDaTemporada: comprovado ? grid : [],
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
  | { tipo: 'SUBSTITUIR'; motivo: string; pendencias: string[] }
  | { tipo: 'RECONCILIAR'; motivo: string; pendencias: string[] }
  | { tipo: 'RECUSAR'; motivo: string }

export function decidirFechamento(params: {
  rebuilt: {
    coverage: {
      complete: boolean
      state?: string
      invalidSessions?: Array<{ round: number; session: string; reason: string }>
      reconciledSessions?: Array<{ round: number; session: string; reason: string }>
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
  // FASE 0.2-B1.1: o acumulador já classifica a reconstrução inteira em
  // INTEGRO / RECONCILIACAO / INVALIDO. Essa é a autoridade — não a heurística
  // daqui. Só a contradição PROVADA recusa; falta de prova reconcilia.
  const estadoReconstrucao = (rebuilt.coverage as { state?: string }).state

  // 0) O acumulador declarou a reconstrução INVALIDA — contradição provada.
  if (estadoReconstrucao === 'INVALIDO') {
    const invalidas = rebuilt.coverage.invalidSessions || rebuilt.coverage.missingSessions || []
    return {
      tipo: 'RECUSAR',
      motivo: `reconstrução declarada INVALIDA pelo acumulador em ${
        invalidas.map((x) => `R${x.round}/${x.session}`).join(', ') || 'sessão não especificada'
      }`,
    }
  }

  // 1) Contradição PROVADA: conflito de revisão ou resultado estruturalmente inválido.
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

  // B2-FIX-01 (29/11/2026) — CORREÇÃO DE CONGELAMENTO DO MUNDIAL.
  //
  // ANTES: cobertura completa com state RECONCILIACAO devolvia RECONCILIAR, e o
  // fechamento PRESERVAVA os standings gravados. Como não existe registro
  // histórico de escalação por rodada, TODA sessão cai em RECONCILIACAO — logo o
  // Mundial nunca era substituído e ficava congelado. Medido: o acumulador
  // calculava 0 → 70 → 96 corretamente, mas nada era persistido.
  //
  // AGORA: SUBSTITUIR exige `coverage.complete` (nenhuma sessão faltante, nenhum
  // conflito, nenhum resultado sinalizado, nenhum inválido). O `state` fica
  // RECONCILIACAO apenas por falta de PROVA de identidade, não por contradição.
  //
  // Por que isto NÃO relaxa a integridade:
  //   - falta de prova NÃO pontua errado: o rebuild deriva os pontos do artefato
  //     oficial homologado, que é a autoridade (CAREER-02 §6);
  //   - o rebuild parte do zero pelos artefatos, então substituir não duplica;
  //   - contradição PROVADA (INVALIDO, conflito, truncamento) continua RECUSANDO;
  //   - a sessão sem prova segue registrada em `reconciledSessions` e é
  //     persistida como pendência em `standingsReconcilePending`.
  //
  // Ou seja: o que era "não substituo porque não consigo provar" vira
  // "substituo e registro que não pude provar".
  const pendenciasDeIntegridade = (rebuilt.coverage.reconciledSessions || []).map(
    (x) => `R${x.round}/${x.session}: ${x.reason}`,
  )

  if ((rebuilt.driversStandings || []).length === 0) {
    return {
      tipo: 'RECONCILIAR',
      motivo: 'reconstrução sem pilotos — nada a substituir',
      pendencias: [],
    }
  }

  return {
    tipo: 'SUBSTITUIR',
    motivo: 'reconstrução íntegra com cobertura completa',
    pendencias: pendenciasDeIntegridade,
  }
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
