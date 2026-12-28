// STANDINGS-ACCUM-01 — Agregador canônico do Mundial (Pilotos e Construtores).
// Fonte de verdade: TODOS os resultados OFICIAL/HOMOLOGATED da temporada
// (homologatedResult + recibo oficial RACE_OFFICIAL correspondente — nunca confiar
// em status SCHEDULED/COMPLETED isolado). Reconstrói o campeonato do ZERO a partir
// dos artefatos oficiais: nunca "standings atuais + última rodada".
// IDENTIDADE HISTÓRICA POR EVENTO: pontos de construtor usam a equipe registrada no
// resultado oficial daquela rodada (nunca a equipe atual do piloto).
// Identidade canônica de nomes/códigos via canonicalNameResolver (nunca pil_*/team_*).

import pbImport from '@/lib/pocketbase/client'
const pb = pbImport
async function importPb(): Promise<{ default: typeof pbImport }> {
  return { default: pbImport }
}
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

// CAREER-02 §3.2 (29/11/2026) — IDENTIDADE LÓGICA DA SESSÃO OFICIAL
// A chave NÃO é o número da rodada: uma mesma rodada pode conter GP e Sprint, e
// ambos precisam pontuar (são contribuições independentes).
// A chave NÃO inclui a revisão: revisões sucessivas do MESMO resultado são a
// mesma sessão oficial (a vigente substitui a anterior). Se a revisão entrasse na
// chave, v1 e v2 pontuariam as duas e os pontos seriam SOMADOS — que é justamente
// o defeito que AUT-10 mede.
function chaveSessaoOficial(
  careerId: string | undefined,
  seasonId: string,
  championshipId: string | undefined,
  round: number,
  session: 'RACE' | 'SPRINT',
): string {
  // CAREER-02 §2.3: carreira + temporada + CAMPEONATO + rodada + sessão.
  // A revisão NÃO entra: revisão nova substitui, não soma.
  return [careerId || '', seasonId, championshipId || 'F1', String(round), session].join('|')
}

export interface StandingsAccumResult {
  seasonId: string
  driversStandings: DriverStanding[]
  constructorsStandings: ConstructorStanding[]
  eventsConsidered: StandingsAccumEventRef[]
  unresolvedIdentities: StandingsAccumUnresolved[]
  totals: { drivers: number; constructors: number; roundsScored: number }
  /**
   * STANDINGS-ACCUM-COVERAGE-01 (28/11/2026): cobertura da reconstrução.
   * `complete = false` significa que rodadas com artefato oficial homologado (ou
   * explicitamente confiáveis/trusted) NÃO foram representadas — a reconstrução
   * NÃO pode ser persistida.
   */
  coverage: StandingsAccumCoverage
  /** CAREER-02 §2.1: resultados com inconsistência estrutural — sinalizados, não descartados. */
  flaggedResults: Array<{
    eventId: string
    round: number
    session: 'RACE' | 'SPRINT'
    reasons: string[]
  }>
  /** CAREER-02 §2.4: conflitos entre resultados oficiais da MESMA revisão. */
  conflicts: Array<{ round: number; session: 'RACE' | 'SPRINT'; detail: string }>
  /**
   * FASE 0.2-B1.1: sessões que PONTUARAM com integridade não comprovável. Os
   * pontos entram (não se apaga histórico), mas a sessão fica pendente de
   * reconciliação e a reconstrução não substitui classificação válida gravada.
   */
  reconciledResults: Array<{
    eventId: string
    round: number
    session: 'RACE' | 'SPRINT'
    reasons: string[]
    ausentes: string[]
  }>
}

export interface StandingsAccumCoverage {
  complete: boolean
  expectedRounds: number[]
  scoredRounds: number[]
  missingRounds: number[]
  /**
   * CAREER-02 §2.1 (29/11/2026) — COBERTURA POR SESSÃO.
   * A expectativa NÃO deriva da presença de resultado: deriva do CALENDÁRIO
   * congelado e do ESTADO OFICIAL da sessão. Uma sessão CONCLUÍDA cujo resultado
   * está ausente gera cobertura INCOMPLETA — antes ela simplesmente não era
   * esperada, e o GP mascarava a falta da Sprint.
   */
  expectedSessions: Array<{
    round: number
    session: 'RACE' | 'SPRINT'
    state: SessionExpectationState
  }>
  missingSessions: Array<{ round: number; session: 'RACE' | 'SPRINT'; reason: string }>
  /**
   * FASE 0.2-B1.1 — ESTADO DA RECONSTRUÇÃO (não é o mesmo que `complete`):
   *   INTEGRO       todas as sessões esperadas pontuaram com identidade provada;
   *   INVALIDO      há contradição provada (sessão faltante, resultado sinalizado,
   *                 conflito de revisão ou classificação truncada);
   *   RECONCILIACAO a cobertura fecha, mas a integridade NÃO é demonstrável
   *                 (sessão sem participantes esperados / sem classificação).
   * Reconstrução em RECONCILIACAO preserva e pontua o que existe, mas NÃO
   * substitui classificação válida gravada.
   */
  state: SessionIntegrityStatus
  /** Sessões que pontuaram com integridade não comprovável (reconciliação pendente). */
  reconciledSessions: Array<{ round: number; session: 'RACE' | 'SPRINT'; reason: string }>
  /** Sessões com contradição provada. */
  invalidSessions: Array<{ round: number; session: 'RACE' | 'SPRINT'; reason: string }>
}

/**
 * Estado de expectativa de uma sessão do calendário.
 *  - COMPLETED          : encerrada e homologada, com resultado íntegro  → pontuou
 *  - COMPLETED_NO_RESULT: encerrada sem resultado                 → FALTANTE
 *  - AWAITING_HOMOLOG   : encerrada, resultado ainda não homologado → FALTANTE (pendência)
 *  - SCHEDULED          : futura, ainda não disputada              → não faltante
 *  - CANCELLED          : cancelada oficialmente                   → não faltante
 *  - INVALID            : resultado presente porém inconsistente   → FALTANTE
 */
export type SessionExpectationState =
  | 'COMPLETED'
  | 'COMPLETED_NO_RESULT'
  | 'AWAITING_HOMOLOG'
  | 'SCHEDULED'
  | 'CANCELLED'
  | 'INVALID'
  /** FASE 0.2-B1.1: artefato existe, mas a identidade não é demonstrável. */
  | 'NOT_PROVABLE'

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
 * Nada é calculado aqui: posição, pontos, equipe, vencedor, pódio e volta rápida são
 * COPIADOS do evento. A função só reorganiza o mesmo dado no formato que o agregador lê.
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

// =============================================================================
// CAREER-02 §2.1 (29/11/2026) — INTEGRIDADE DO RESULTADO OFICIAL
// =============================================================================
// Um resultado oficialmente homologado, ÍNTEGRO e VALIDADO pontua mesmo sem o
// recibo RACE_OFFICIAL. "status HOMOLOGATED && classification.length > 0" NÃO é
// prova suficiente: uma classificação de um único piloto também satisfaz.
//
// Critérios (derivados dos dados REAIS do APEX, não arbitrários):
//   1. status === 'HOMOLOGATED'
//   2. conteúdo esportivo presente (classificação OU pointsDistributed)
//   3. existe classificado oficial (nem tudo VOIDED/EXCLUDED/DISQUALIFIED)
//   4. nenhuma linha com posição inválida (<= 0)
//   5. soma de pontos finita e >= 0
//   6. CLASSIFICAÇÃO NÃO TRUNCADA vs. PARTICIPANTES ESPERADOS (grid congelado)
//      — não é número mínimo arbitrário: é o grid real daquela rodada.
//      DNF/DNS/DSQ são linhas legítimas e contam como presentes.
//
// Resultado inconsistente é SINALIZADO em `flaggedResults` para reconciliação,
// nunca descartado em silêncio.
export const MIN_CLASSIFICATION_ENTRIES = 1

/**
 * FASE 0.2-B1.1 (29/11/2026) — TRÊS ESTADOS DE INTEGRIDADE.
 * `ok` é true para INTEGRO e para RECONCILIACAO (o resultado pontua, mas a
 * integridade não é comprovável e a sessão fica marcada para reconciliação).
 * `ok` é false SÓ quando há contradição PROVADA (INVALIDO).
 */
export type SessionIntegrityStatus = 'INTEGRO' | 'INVALIDO' | 'RECONCILIACAO'

export interface OfficialResultIntegrity {
  ok: boolean
  reasons: string[]
  status: SessionIntegrityStatus
  /** Esperados que não aparecem na classificação (sem registro que os justifique). */
  ausentes: string[]
  /** Classificados que não estavam entre os participantes esperados da sessão. */
  inesperados: string[]
  /** Pilotos com mais de uma linha na classificação. */
  duplicados: string[]
  /** Ausências que TÊM registro justificante (DNS/DSQ/retirada/lesão) — não são erro. */
  ausenciasJustificadas: string[]
  /** FASE 0.2-B1.1: o que falta para PROVAR a integridade (não é contradição). */
  pendencias: string[]
}

export function assessOfficialResultIntegrity(
  result:
    | { status?: string; classification?: unknown[]; pointsDistributed?: Record<string, number> }
    | null
    | undefined,
  opts?: {
    /** CAREER-02 §2.2: pilotos efetivamente esperados NAQUELA sessão (grid congelado). */
    expectedParticipants?: string[]
    /** Vínculo piloto→equipe esperado, para provar elegibilidade (não só presença). */
    expectedTeamByDriver?: Record<string, string>
    /** Registro que justifica a ausência de um esperado (DNS, DSQ, retirada, lesão). */
    absenceRecords?: Record<string, string>
    /** Registro que justifica a presença de quem não estava no grid (substituto). */
    substitutionRecords?: Record<string, string>
    /**
     * OBSOLETO desde a FASE 0.2-B1.1 — mantido só por compatibilidade de chamada.
     * O critério de fração mínima foi REMOVIDO: a integridade é decidida por
     * identidade (esperados × oficiais), não por percentual.
     */
    minCoverageRatio?: number
  },
): OfficialResultIntegrity {
  const reasons: string[] = []
  if (!result) {
    return {
      ok: false,
      reasons: ['AUSENTE'],
      status: 'INVALIDO',
      ausentes: [],
      inesperados: [],
      duplicados: [],
      ausenciasJustificadas: [],
      pendencias: [],
    }
  }
  if (result.status !== 'HOMOLOGATED') reasons.push(`STATUS_${String(result.status || 'VAZIO')}`)

  const cls = Array.isArray(result.classification) ? result.classification : []
  // Conteúdo esportivo pode vir por `classification` OU por `pointsDistributed`
  // (o próprio acumulador lê pointsDistributed para a Sprint). Exigir sempre
  // classificação recusaria artefatos legítimos de Sprint.
  const pd = (result as { pointsDistributed?: Record<string, number> }).pointsDistributed || {}
  const temPontosDistribuidos = Object.values(pd).some((v) => Number(v) > 0)
  if (cls.length < MIN_CLASSIFICATION_ENTRIES && !temPontosDistribuidos) {
    reasons.push('SEM_CONTEUDO_ESPORTIVO')
  }

  let classificados = 0
  let pontuaveisInvalidos = 0
  let somaPontos = 0
  for (const raw of cls) {
    const e = raw as {
      position?: number
      points?: number
      classificationStatus?: string
      classified?: boolean
    }
    const st = String(e?.classificationStatus || '').toUpperCase()
    const anulado = st === 'VOIDED' || st === 'EXCLUDED' || st === 'DISQUALIFIED'
    if (!anulado) classificados += 1
    const pos = Number(e?.position)
    if (!Number.isFinite(pos) || pos <= 0) pontuaveisInvalidos += 1
    somaPontos += Number(e?.points) || 0
  }
  // Só se aplica quando HÁ classificação: se o conteúdo veio por pointsDistributed
  // (caso legítimo da Sprint), não há linha a classificar.
  if (cls.length > 0 && classificados === 0) reasons.push('SEM_CLASSIFICADO_OFICIAL')
  if (pontuaveisInvalidos > 0) reasons.push(`POSICAO_INVALIDA_${pontuaveisInvalidos}`)
  if (!Number.isFinite(somaPontos) || somaPontos < 0) reasons.push('PONTOS_INCONSISTENTES')

  // ------------------------------------------------------------------
  // CAREER-02 §2.2 / FASE 0.2-B1.1 (29/11/2026) — INTEGRIDADE POR IDENTIDADE
  // ------------------------------------------------------------------
  // FIM DO CRITÉRIO DE 50%. Não existe mais "fração mínima de participantes":
  // a classificação é confrontada por IDENTIDADE com os participantes ESPERADOS
  // daquela sessão. Cada linha é oficial, duplicada, inesperada ou ausente, e cada
  // ausência precisa de um registro que a justifique.
  //
  // Registrado != classificado != elegível. Estar no grid não classifica; estar
  // classificado não prova elegibilidade; a prova é a lista de esperados DA SESSÃO.
  //
  // TRÊS ESTADOS, que não são a mesma coisa:
  //   INTEGRO       identidade comprovada (esperados = oficiais, sem duplicata,
  //                 sem inesperado sem registro, sem ausência sem registro);
  //   INVALIDO      contradição PROVADA (duplicata, vínculo divergente, ausência
  //                 em conflito com o registro, posição repetida, truncamento
  //                 comprovado contra o grid congelado);
  //   RECONCILIACAO integridade NÃO COMPROVÁVEL (não há esperados para a sessão,
  //                 ou o artefato não traz classificação). Falta de prova NÃO se
  //                 converte em erro: só a contradição é INVALIDO.
  const ident = auditSessionIdentity(result, opts)
  reasons.push(...ident.reasons)

  const statusFinal: SessionIntegrityStatus =
    reasons.length > 0 ? 'INVALIDO' : ident.pendencias.length > 0 ? 'RECONCILIACAO' : 'INTEGRO'
  return {
    ok: statusFinal !== 'INVALIDO',
    reasons: [...reasons, ...ident.pendencias],
    status: statusFinal,
    ausentes: ident.ausentes,
    inesperados: ident.inesperados,
    duplicados: ident.duplicados,
    ausenciasJustificadas: ident.ausenciasJustificadas,
    pendencias: ident.pendencias,
  }
}

/**
 * FASE 0.2-B1.1 — AUDITORIA DE IDENTIDADE DE UMA SESSÃO.
 * Puro: não consulta nada, não grava nada. Recebe o artefato e o que se esperava
 * dele e devolve o estado + as listas de quem faltou, sobrou, repetiu ou entrou
 * sem registro. Exportada para a suíte (INT-01..09) exercitar sem banco.
 */
export interface SessionIdentityAudit {
  status: SessionIntegrityStatus
  reasons: string[]
  pendencias: string[]
  ausentes: string[]
  inesperados: string[]
  duplicados: string[]
  ausenciasJustificadas: string[]
}

export function auditSessionIdentity(
  result:
    | {
        status?: string
        classification?: unknown[]
        pointsDistributed?: Record<string, number>
      }
    | null
    | undefined,
  opts?: {
    expectedParticipants?: string[]
    /** Vínculo piloto→equipe esperado (grid congelado). Divergência é contradição. */
    expectedTeamByDriver?: Record<string, string>
    /** Motivo registrado de ausência por piloto (DNS, DSQ, retirada, lesão...). */
    absenceRecords?: Record<string, string>
    /** Pilotos que entraram na sessão com registro (substituto convocado, etc.). */
    substitutionRecords?: Record<string, string>
  },
): SessionIdentityAudit {
  const out: SessionIdentityAudit = {
    status: 'INTEGRO',
    reasons: [],
    pendencias: [],
    ausentes: [],
    inesperados: [],
    duplicados: [],
    ausenciasJustificadas: [],
  }
  if (!result) {
    out.status = 'RECONCILIACAO'
    out.pendencias.push('AUSENTE')
    return out
  }

  const cls = Array.isArray(result.classification) ? result.classification : []

  // Sem classificação não há identidade a conferir. Sprint legítima que só tem
  // `pointsDistributed` PONTUA (preservado), mas sozinha não prova integridade:
  // o estado é RECONCILIACAO, nunca INTEGRO por omissão.
  if (cls.length === 0) {
    out.status = 'RECONCILIACAO'
    out.pendencias.push('SEM_CLASSIFICACAO_PARA_CONFERIR_IDENTIDADE')
    return out
  }

  const vistos = new Map<string, number>()
  const posicoes = new Map<number, string>()
  for (const raw of cls) {
    const e = raw as {
      driverId?: string
      position?: number
      teamId?: string
      classificationStatus?: string
    }
    const id = String(e?.driverId || '')
    if (!id) continue
    vistos.set(id, (vistos.get(id) || 0) + 1)
    const st = String(e?.classificationStatus || '').toUpperCase()
    if (st !== 'VOIDED' && st !== 'EXCLUDED' && st !== 'DISQUALIFIED') {
      const pos = Number(e?.position)
      if (Number.isFinite(pos) && pos > 0) {
        const jaTem = posicoes.get(pos)
        if (jaTem && jaTem !== id) {
          out.reasons.push(`POSICAO_REPETIDA_${pos}:${jaTem},${id}`)
        } else {
          posicoes.set(pos, id)
        }
      }
    }
  }
  for (const [id, n] of vistos.entries()) {
    if (n > 1) out.duplicados.push(id)
  }
  if (out.duplicados.length > 0) {
    out.reasons.push(`DUPLICATA_NA_CLASSIFICACAO:${out.duplicados.slice(0, 6).join(',')}`)
  }

  const esperados = Array.isArray(opts?.expectedParticipants)
    ? opts!.expectedParticipants!.map((x) => String(x)).filter(Boolean)
    : null

  if (!esperados) {
    // Falta de prova não é erro: pontua e fica pendente de reconciliação.
    out.status = 'RECONCILIACAO'
    out.pendencias.push('SEM_PARTICIPANTES_ESPERADOS_PARA_A_SESSAO')
    return out
  }

  const ausencias = opts?.absenceRecords || {}
  const substituicoes = opts?.substitutionRecords || {}
  const vinculos = opts?.expectedTeamByDriver || {}

  for (const esperado of esperados) {
    if (vistos.has(esperado)) continue
    const motivo = ausencias[esperado]
    if (motivo && String(motivo).trim()) {
      out.ausenciasJustificadas.push(esperado)
    } else {
      out.ausentes.push(esperado)
    }
  }

  const setEsperados = new Set(esperados)
  for (const id of vistos.keys()) {
    if (!setEsperados.has(id) && !substituicoes[id]) out.inesperados.push(id)
  }

  // Vínculo piloto-equipe: a equipe do resultado tem de ser a do grid congelado.
  for (const raw of cls) {
    const e = raw as { driverId?: string; teamId?: string }
    const id = String(e?.driverId || '')
    const esperada = vinculos[id]
    if (!id || !esperada) continue
    const registrada = String(e?.teamId || '')
    if (registrada && registrada !== String(esperada)) {
      out.reasons.push(`VINCULO_DIVERGENTE:${id}:${registrada}!=${esperada}`)
    }
  }

  if (out.ausentes.length > 0) {
    // Truncamento COMPROVADO: esperado existe, não está na classificação e não há
    // registro que justifique a ausência.
    out.reasons.push(
      `CLASSIFICACAO_TRUNCADA_${esperados.length - out.ausentes.length}_DE_${esperados.length}` +
        `_AUSENTES:${out.ausentes.slice(0, 6).join(',')}`,
    )
  }
  if (out.inesperados.length > 0) {
    out.reasons.push(`INESPERADO_SEM_REGISTRO:${out.inesperados.slice(0, 6).join(',')}`)
  }

  out.status = out.reasons.length > 0 ? 'INVALIDO' : 'INTEGRO'
  return out
}

/**
 * NÚCLEO PURO da agregação canônica. Reconstrói o Mundial do zero a partir dos
 * artefatos oficiais homologados das rodadas com recibo oficial EXECUTADO
 * (officialRounds) ou explicitamente confiáveis (trustedEventIds).
 */
export function aggregateSeasonStandingsFromOfficialArtifacts(
  events: OfficialSeasonEventArtifact[],
  opts: {
    seasonId: string
    officialRounds: Set<number>
    trustedEventIds?: string[]
    resolvers?: AggregationResolvers
    /** CAREER-02 §3.2: identidade da carreira no isolamento por sessão. */
    careerId?: string
    /**
     * CAREER-02 §2.3: identidade do CAMPEONATO. Sem isso, dois campeonatos na
     * mesma temporada (F1 e Challenger) compartilhariam a mesma chave de sessão.
     * Compatível com a expansão futura: o campo já existe, com default 'F1'.
     */
    championshipId?: string
    /**
     * CAREER-02 §2.1: calendário da temporada para derivar as sessões ESPERADAS.
     * Quando ausente, a expectativa cai no modo derivado dos eventos (compatibilidade).
     */
    calendar?: {
      rounds: Array<{
        round: number
        hasSprint?: boolean
        status?: string // 'CANCELLED' | 'ABANDONED' | qualquer outro = prevista
      }>
    } | null
    /** Marco de reconstrução: só sessões até esta rodada são exigidas. Default = todas. */
    upToRound?: number
    /**
     * CAREER-02 §2.2: participantes ESPERADOS por rodada (grid congelado), para
     * detectar classificação truncada. Ex.: { 2: ['pil_0001', ...] }.
     */
    expectedParticipantsByRound?: Record<number, string[]>
    /** FASE 0.2-B1.1: vínculo piloto→equipe por rodada (grid congelado). */
    expectedTeamByDriverByRound?: Record<number, Record<string, string>>
    /** FASE 0.2-B1.1: registro de ausência justificada por rodada e piloto. */
    absenceRecordsByRound?: Record<number, Record<string, string>>
    /** FASE 0.2-B1.1: registro de substituto convocado por rodada e piloto. */
    substitutionRecordsByRound?: Record<number, Record<string, string>>
  },
): StandingsAccumResult {
  const resolvers = opts.resolvers || defaultResolvers
  const driversMap = new Map<string, AccumDriverLine>()
  const constructorsMap = new Map<string, AccumConstructorLine>()
  const eventsConsidered: StandingsAccumEventRef[] = []
  const unresolvedIdentities: StandingsAccumUnresolved[] = []
  let roundsScored = 0

  // ---------------------------------------------------------------------
  // CAREER-02 §3.2 — REVISÃO VIGENTE (pré-seleção)
  // Se a fonte entregar mais de uma revisão do mesmo evento, apenas a de MAIOR
  // `sourceRevision` é considerada — a anterior não pontua nem é subtraída.
  // ---------------------------------------------------------------------
  const revisaoDe = (r: unknown) =>
    Number((r as { sourceRevision?: number } | null)?.sourceRevision ?? 1)
  // FASE 0.2-B1.1 (29/11/2026) — SELEÇÃO DA REVISÃO VIGENTE POR SESSÃO.
  // Antes a escolha era POR EVENTO e usava Math.max(revisão do GP, revisão da
  // Sprint): uma Sprint v2 fazia o evento inteiro vencer a comparação e o GP v1
  // era descartado junto — o GP perdia pontos por causa da revisão da Sprint.
  // Agora GP e Sprint são selecionados INDEPENDENTEMENTE, cada um pela sua maior
  // `sourceRevision`, e o evento vigente é montado com as duas versões vigentes.
  const vigentePorEvento = new Map<
    string,
    {
      base: OfficialSeasonEventArtifact
      race?: { art: OfficialHomologatedResult | null; rev: number }
      sprint?: { art: OfficialHomologatedResult | null; rev: number }
    }
  >()
  const conflitosPorSessao = new Map<string, Set<number>>()
  // Assinatura da revisao vigente por (rodada|sessao) — para achar conflito entre
  // EVENTOS DIFERENTES que representam a MESMA sessão oficial na MESMA revisão.
  const assinaturaPorSessao = new Map<string, string>()
  for (const ev of events) {
    const chave = ev.eventId || `${ev.round}`
    let slot = vigentePorEvento.get(chave)
    if (!slot) {
      slot = { base: ev }
      vigentePorEvento.set(chave, slot)
    }
    const raceArt = ev.results?.homologatedResult ?? null
    const sprintArt = ev.results?.homologatedSprintResult ?? null
    if (raceArt) {
      const rev = revisaoDe(raceArt)
      if (!slot.race || rev > slot.race.rev) slot.race = { art: raceArt, rev }
    }
    if (sprintArt) {
      const rev = revisaoDe(sprintArt)
      if (!slot.sprint || rev > slot.sprint.rev) slot.sprint = { art: sprintArt, rev }
    }
  }

  const eventsVigentes: OfficialSeasonEventArtifact[] = [...vigentePorEvento.values()].map(
    (slot) => ({
      ...slot.base,
      results: {
        ...((slot.base.results || {}) as NonNullable<OfficialSeasonEventArtifact['results']>),
        homologatedResult: slot.race
          ? slot.race.art
          : (slot.base.results?.homologatedResult ?? null),
        homologatedSprintResult: slot.sprint
          ? slot.sprint.art
          : (slot.base.results?.homologatedSprintResult ?? null),
      },
    }),
  )
  const sorted = [...eventsVigentes].sort((a, b) => a.round - b.round)

  // Conflito entre eventos distintos da mesma rodada+sessão na mesma revisão.
  for (const ev of eventsVigentes) {
    const rRev = revisaoDe(ev.results?.homologatedResult)
    const sRev = revisaoDe(ev.results?.homologatedSprintResult)
    const pares: Array<['RACE' | 'SPRINT', number, unknown]> = [
      ['RACE', rRev, ev.results?.homologatedResult ?? null],
      ['SPRINT', sRev, ev.results?.homologatedSprintResult ?? null],
    ]
    for (const [sess, rev, conteudo] of pares) {
      if (conteudo === null) continue
      const k = `${ev.round}|${sess}`
      const assin = `${rev}::${JSON.stringify(conteudo)}`
      const anterior = assinaturaPorSessao.get(k)
      if (anterior === undefined) {
        assinaturaPorSessao.set(k, assin)
      } else if (anterior !== assin) {
        const set = conflitosPorSessao.get(k) || new Set<number>()
        set.add(rev)
        conflitosPorSessao.set(k, set)
      }
    }
  }

  const officialRoundsScoredSet = new Set<number>()
  // CAREER-02 §3.2: contribuição já aplicada por chave de sessão oficial.
  const sessoesAplicadas = new Map<string, number>()
  const flaggedResults: StandingsAccumResult['flaggedResults'] = []
  const reconciledResults: StandingsAccumResult['reconciledResults'] = []
  for (const ev of sorted) {
    const results = ev.results || null
    let race = results?.homologatedResult || null
    const isTrusted = (opts.trustedEventIds || []).includes(ev.eventId)
    const hasOfficialReceipt = opts.officialRounds.has(ev.round)

    // LEGACY-RESULT-FALLBACK-01 (13/11/2026)
    // Eventos encerrados por versões anteriores do jogo têm `raceResults` +
    // `pointsDistributed` mas NENHUM `homologatedResult`. Quando o recibo oficial
    // existe, sintetizamos um artefato equivalente. Nada é inventado.
    if (!race && results && hasOfficialReceipt) {
      race = synthesizeLegacyHomologatedResult(results)
    }

    // RESULT-AUTHORITY + STANDINGS-RECEIPT-GAP-01 (28/11/2026)
    // A AUTORIDADE do resultado é o ARTEFATO (`homologatedResult`), imutável e
    // verificável. O recibo é marcador de idempotência do PROCESSO. Um artefato
    // HOMOLOGATED com classificação é resultado fechado — pontua mesmo sem recibo.
    // Por que NÃO duplica: existe UM artefato por evento (re-homologação substitui).
    //
    // CAREER-02 §2.1: status + classificação não bastam. A integridade é avaliada
    // por assessOfficialResultIntegrity; inconsistência é SINALIZADA e não pontua.
    const integridadeRace = assessOfficialResultIntegrity(race, {
      expectedParticipants: opts.expectedParticipantsByRound?.[ev.round],
      expectedTeamByDriver: opts.expectedTeamByDriverByRound?.[ev.round],
      absenceRecords: opts.absenceRecordsByRound?.[ev.round],
      substitutionRecords: opts.substitutionRecordsByRound?.[ev.round],
    })
    let raceValido = integridadeRace.ok
    if (race && integridadeRace.status === 'RECONCILIACAO') {
      reconciledResults.push({
        eventId: ev.eventId,
        round: ev.round,
        session: 'RACE',
        reasons: integridadeRace.reasons,
        ausentes: integridadeRace.ausentes,
      })
    }
    if (race && !integridadeRace.ok) {
      flaggedResults.push({
        eventId: ev.eventId,
        round: ev.round,
        session: 'RACE',
        reasons: integridadeRace.reasons,
      })
      raceValido = false
    }
    if (!raceValido) {
      // Sem GP íntegro a rodada não pontua o GP; a Sprint ainda pode pontuar.
      // Artefato vazio (nunca `null`) para o laço não quebrar nas leituras.
      race = {
        status: 'VOIDED',
        classification: [],
        winnerDriverId: '',
        podiumDriverIds: [],
        pointsDistributed: {},
      } as unknown as typeof race
    }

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

    // ---- Pontos do GP (uma única vez por rodada E por sessão oficial) ----
    const chaveRace = chaveSessaoOficial(
      opts.careerId,
      opts.seasonId,
      opts.championshipId,
      ev.round,
      'RACE',
    )
    const revisaoAtual = Number((race as { sourceRevision?: number }).sourceRevision ?? 1)
    const revisaoAplicada = sessoesAplicadas.get(chaveRace)
    // CAREER-02 §3.2: uma sessão pontua UMA vez. A versão vigente já foi escolhida
    // na pré-seleção por revisão (acima); aqui só se impede reaplicação.
    const aplicarRace = revisaoAplicada === undefined
    let raceScored = false
    for (const entry of classification) {
      if (!aplicarRace) break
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
        Number(entry.position) || 0,
      )
    }
    // Construtores: soma por equipe REGISTRADA NO RESULTADO OFICIAL desta rodada
    for (const [driverId, teamRef] of aplicarRace ? driverTeamByRound.entries() : []) {
      const entry = classification.find((c) => c.driverId === driverId)
      const pts = Number(entry?.points) || 0
      const isWinner = race.winnerDriverId === driverId
      const isPodium = (race.podiumDriverIds || []).includes(driverId)
      // CONSTRUCTORS-ZERO-POINTS-01 (30/11/2026) — MEDIDO na HOMOLOG-01.
      //
      // Antes: `if (pts > 0 || isWinner || isPodium)`. Só entrava no mapa a equipe
      // que PONTUAVA (ou vencia/subia ao pódio). Com um GP, isso deixava o Mundial
      // de Construtores com 9 equipes em vez das 11 do grid: Audi e Cadillac, que
      // zeraram na Austrália, desapareciam da tabela.
      //
      // A tabela de construtores deve listar TODAS as equipes participantes da
      // temporada, inclusive com zero pontos — é assim no regulamento e é o que o
      // dono espera ver. A equipe que correu está em `driverTeamByRound`, que já
      // vem do resultado oficial da rodada; logo o laço já é a lista de quem
      // participou.
      //
      // O que continua barrado: equipe EXTERNA ao campeonato — a checagem
      // `isTeamEligibleForSeason` abaixo segue rejeitando e registrando. Não se
      // inclui time de fora; inclui-se time de dentro que não pontuou.
      void isWinner
      void isPodium
      {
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
          Number(entry?.position) || 0,
        )
      }
    }

    // ---- Pontos da Sprint (contribuição independente do GP) ----
    const sprint = results?.homologatedSprintResult || null
    const integridadeSprint = assessOfficialResultIntegrity(sprint, {
      expectedParticipants: opts.expectedParticipantsByRound?.[ev.round],
      expectedTeamByDriver: opts.expectedTeamByDriverByRound?.[ev.round],
      absenceRecords: opts.absenceRecordsByRound?.[ev.round],
      substitutionRecords: opts.substitutionRecordsByRound?.[ev.round],
    })
    if (sprint && integridadeSprint.status === 'RECONCILIACAO') {
      reconciledResults.push({
        eventId: ev.eventId,
        round: ev.round,
        session: 'SPRINT',
        reasons: integridadeSprint.reasons,
        ausentes: integridadeSprint.ausentes,
      })
    }
    if (sprint && !integridadeSprint.ok) {
      flaggedResults.push({
        eventId: ev.eventId,
        round: ev.round,
        session: 'SPRINT',
        reasons: integridadeSprint.reasons,
      })
    }
    const chaveSprint = chaveSessaoOficial(
      opts.careerId,
      opts.seasonId,
      opts.championshipId,
      ev.round,
      'SPRINT',
    )
    const revSprintAtual = Number(
      (sprint as { sourceRevision?: number } | null)?.sourceRevision ?? 1,
    )
    const revSprintAplicada = sessoesAplicadas.get(chaveSprint)
    const aplicarSprint = integridadeSprint.ok && revSprintAplicada === undefined
    const sprintScored = Boolean(sprint && aplicarSprint)
    if (sprintScored) {
      sessoesAplicadas.set(chaveSprint, revSprintAtual)
      const sprintPoints = sprint.pointsDistributed || {}
      // DEAD-HEAT-02 — SPRINT TAMBÉM CONTA NO DESEMPATE.
      const sprintClassification = (sprint?.classification || []) as Array<{
        driverId?: string
        position?: number
      }>
      const posicaoSprint = (driverId: string): number => {
        const linha = sprintClassification.find((c) => String(c.driverId) === driverId)
        return Number(linha?.position) || 0
      }
      // SPRINT-CONSTRUCTORS-01 (30/11/2026) — MEDIDO na HOMOLOG-01 (Shanghai).
      //
      // Antes: o laço era `for (const [driverId, pts] of Object.entries(sprintPoints))`
      // com `if (earned <= 0) continue`. Ou seja, só entrava quem PONTUOU na Sprint.
      // Consequência medida: o Mundial de Pilotos somava 240 (GP1 102 + GP2 102 +
      // Sprint 36) e o de Construtores somava 204 — faltavam exatamente os 36 da
      // Sprint, porque duas equipes não pontuaram nela e outras pontuaram menos que
      // o total.
      //
      // Correção: iterar pela CLASSIFICAÇÃO da Sprint (todo participante), não pelo
      // mapa de pontos. Quem não pontuou entra com 0 e a equipe conta na tabela,
      // igual à regra já aplicada ao GP (CONSTRUCTORS-ZERO-POINTS-01).
      // A soma dos pontos não muda: quem tinha 0 continua somando 0.
      const sprintRows = sprintClassification.length
        ? sprintClassification.map((c) => ({
            driverId: String(c.driverId || ''),
            pts: Number(sprintPoints[String(c.driverId || '')]) || 0,
          }))
        : Object.entries(sprintPoints).map(([driverId, pts]) => ({
            driverId,
            pts: Number(pts) || 0,
          }))
      for (const { driverId, pts } of sprintRows) {
        const earned = pts
        if (!driverId) continue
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

    if (aplicarRace && raceScored) sessoesAplicadas.set(chaveRace, revisaoAtual)
    if (raceScored || sprintScored) {
      roundsScored += 1
      officialRoundsScoredSet.add(ev.round)
    }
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
  // Cada sujeito carrega `finishCounts` — quantas vezes terminou em 1º, 2º, 3º...
  // A comparação percorre essas posições em ordem. Se tudo empatar, o critério
  // final é o id (determinístico e estável).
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

  // =====================================================================
  // CAREER-02 §2.1 / §4 (29/11/2026) — COBERTURA DERIVADA DO CALENDÁRIO
  // =====================================================================
  // A expectativa deriva do CALENDÁRIO + ESTADO OFICIAL da sessão, nunca da
  // presença do resultado. Sessão CONCLUÍDA sem resultado => cobertura INCOMPLETA.
  //
  //   COMPLETED           encerrada e homologada, resultado íntegro  -> pontuou
  //   COMPLETED_NO_RESULT encerrada, sem resultado                   -> FALTANTE
  //   AWAITING_HOMOLOG    encerrada, resultado não homologado        -> FALTANTE
  //   INVALID             resultado presente mas inconsistente       -> FALTANTE
  //   SCHEDULED           futura, não disputada                      -> NÃO faltante
  //   CANCELLED           cancelada oficialmente                     -> NÃO faltante
  //
  // Sem calendário, cai no modo derivado dos eventos (compatibilidade).
  // =====================================================================
  const temCalendario = Array.isArray(opts.calendar?.rounds) && opts.calendar!.rounds.length > 0
  const marco = typeof opts.upToRound === 'number' ? opts.upToRound : Number.MAX_SAFE_INTEGER

  const eventoPorRodada = new Map<number, OfficialSeasonEventArtifact>()
  for (const ev of sorted) {
    if (!eventoPorRodada.has(ev.round)) eventoPorRodada.set(ev.round, ev)
  }

  const expectedSessions: StandingsAccumCoverage['expectedSessions'] = []
  const missingSessions: StandingsAccumCoverage['missingSessions'] = []
  const reconciledSessions: StandingsAccumCoverage['reconciledSessions'] = []
  const invalidSessions: StandingsAccumCoverage['invalidSessions'] = []

  const avaliarSessao = (
    round: number,
    session: 'RACE' | 'SPRINT',
    doCalendario: boolean,
  ): SessionExpectationState => {
    const ev = eventoPorRodada.get(round)
    const results = ev?.results || null
    const artefato =
      session === 'RACE'
        ? results?.homologatedResult || null
        : results?.homologatedSprintResult || null
    const statusEvento = String(ev?.status || '').toUpperCase()

    // Cancelada oficialmente: não é exigida.
    if (statusEvento === 'CANCELLED' || statusEvento === 'ABANDONED') return 'CANCELLED'

    // Se HÁ artefato, avalia o artefato — nunca trata como "não disputada".
    if (!artefato) {
      // FASE 0.2-B1.1: o STATUS do evento é evidência própria. Evento SCHEDULED/
      // PENDING é futuro mesmo dentro do marco — antes o modo calendário o tratava
      // como "concluída sem resultado" e inflava a lista de sessões faltantes.
      if (statusEvento === 'SCHEDULED' || statusEvento === 'PENDING') return 'SCHEDULED'
      const naoDisputada = !ev || statusEvento === ''
      if (naoDisputada) {
        // Sem calendário não há como saber se deveria ter acontecido.
        if (!doCalendario) return 'SCHEDULED'
        // Com calendário: rodada além do marco não é exigida.
        if (round > marco) return 'SCHEDULED'
        return 'COMPLETED_NO_RESULT'
      }
      return 'COMPLETED_NO_RESULT'
    }
    if (String(artefato.status).toUpperCase() !== 'HOMOLOGATED') return 'AWAITING_HOMOLOG'

    const integ = assessOfficialResultIntegrity(artefato, {
      expectedParticipants: opts.expectedParticipantsByRound?.[round],
      expectedTeamByDriver: opts.expectedTeamByDriverByRound?.[round],
      absenceRecords: opts.absenceRecordsByRound?.[round],
      substitutionRecords: opts.substitutionRecordsByRound?.[round],
    })
    if (!integ.ok) return 'INVALID'
    // FASE 0.2-B1.1: pontua, mas a identidade não é demonstrável.
    if (integ.status === 'RECONCILIACAO') return 'NOT_PROVABLE'
    return 'COMPLETED'
  }

  if (temCalendario) {
    for (const r of opts.calendar!.rounds) {
      if (r.round > marco) continue
      const cancelada = String(r.status || '').toUpperCase() === 'CANCELLED'
      if (cancelada) {
        expectedSessions.push({ round: r.round, session: 'RACE', state: 'CANCELLED' })
        continue
      }
      const stRace = avaliarSessao(r.round, 'RACE', true)
      expectedSessions.push({ round: r.round, session: 'RACE', state: stRace })
      if (stRace === 'COMPLETED_NO_RESULT') {
        missingSessions.push({ round: r.round, session: 'RACE', reason: 'SEM_RESULTADO' })
      } else if (stRace === 'AWAITING_HOMOLOG') {
        missingSessions.push({ round: r.round, session: 'RACE', reason: 'AGUARDANDO_HOMOLOGACAO' })
      } else if (stRace === 'INVALID') {
        missingSessions.push({ round: r.round, session: 'RACE', reason: 'RESULTADO_INVALIDO' })
      }
      if (r.hasSprint) {
        // SPRINT-VOID-COVERAGE-01 (28/12/2026) — SPRINT ANULADA NÃO É SESSÃO FALTANTE.
        //
        // MEDIDO: o Mundial de Pilotos de /temporada ficou congelado na R6 nesta
        // carreira. A R7 (Canadá) foi homologada e gravou 25+7 pontos do Russell,
        // mas `season.drivers_standings` não se moveu. O motivo não era o GP: o
        // calendário marca a R6 como SPRINT, e a Sprint da R6 foi ANULADA pelo
        // dono (R6 anulada em 28/12, `sprintResult` removido). O acumulador via
        // "rodada de sprint sem artefato de sprint" => `missingSessions` =>
        // `coverage.complete = false` => `decidirFechamento` devolvia RECONCILIAR
        // => o fechamento da R7 PRESERVAVA a classificação antiga. O GP da R7
        // pontuava nos pontos distribuídos do evento e não entrava no Mundial.
        //
        // A Sprint anulada é um ATO OFICIAL, não uma sessão perdida: existe o
        // recibo SPRINT-ANULADA-01 no evento. Quando ele está presente, a sessão
        // entra como CANCELLED e não pode mais bloquear a cobertura.
        const resDaRodada = (eventoPorRodada.get(r.round)?.results || {}) as {
          sprintVoided?: boolean
          sprintAnulled?: boolean
        }
        const sprintAnulada = Boolean(resDaRodada.sprintVoided || resDaRodada.sprintAnulled)
        const stSp = sprintAnulada ? 'CANCELLED' : avaliarSessao(r.round, 'SPRINT', true)
        expectedSessions.push({ round: r.round, session: 'SPRINT', state: stSp })
        if (stSp === 'COMPLETED_NO_RESULT') {
          missingSessions.push({ round: r.round, session: 'SPRINT', reason: 'SEM_RESULTADO' })
        } else if (stSp === 'AWAITING_HOMOLOG') {
          missingSessions.push({
            round: r.round,
            session: 'SPRINT',
            reason: 'AGUARDANDO_HOMOLOGACAO',
          })
        } else if (stSp === 'INVALID') {
          missingSessions.push({ round: r.round, session: 'SPRINT', reason: 'RESULTADO_INVALIDO' })
        }
      }
    }
  } else {
    // Modo derivado dos eventos (compatibilidade com chamadas sem calendário).
    for (const ev of sorted) {
      if (ev.round > marco) continue
      const results = ev.results || null
      const temSp = Boolean(results?.homologatedSprintResult)
      const stRace = avaliarSessao(ev.round, 'RACE', false)
      expectedSessions.push({ round: ev.round, session: 'RACE', state: stRace })
      if (stRace === 'AWAITING_HOMOLOG')
        missingSessions.push({ round: ev.round, session: 'RACE', reason: 'AGUARDANDO_HOMOLOGACAO' })
      if (stRace === 'INVALID')
        missingSessions.push({ round: ev.round, session: 'RACE', reason: 'RESULTADO_INVALIDO' })
      if (temSp) {
        const stSp = avaliarSessao(ev.round, 'SPRINT', false)
        expectedSessions.push({ round: ev.round, session: 'SPRINT', state: stSp })
        if (stSp === 'AWAITING_HOMOLOG')
          missingSessions.push({
            round: ev.round,
            session: 'SPRINT',
            reason: 'AGUARDANDO_HOMOLOGACAO',
          })
        if (stSp === 'INVALID')
          missingSessions.push({ round: ev.round, session: 'SPRINT', reason: 'RESULTADO_INVALIDO' })
      }
    }
  }

  // FASE 0.2-B1.1 — distribui cada sessão esperada na lista que corresponde ao
  // seu estado. `missingSessions` continua sendo o que IMPEDE a persistência;
  // `reconciledSessions` pontua e fica pendente; `invalidSessions` é contradição.
  for (const sess of expectedSessions) {
    const chave = `${sess.round}|${sess.session}`
    const jaFaltante = missingSessions.some((m) => `${m.round}|${m.session}` === chave)
    if (sess.state === 'NOT_PROVABLE') {
      reconciledSessions.push({
        round: sess.round,
        session: sess.session,
        reason: 'INTEGRIDADE_NAO_COMPROVAVEL',
      })
    } else if (sess.state === 'INVALID' && !jaFaltante) {
      invalidSessions.push({
        round: sess.round,
        session: sess.session,
        reason: 'RESULTADO_INVALIDO',
      })
    }
  }

  const missingRounds: number[] = [...new Set(missingSessions.map((m) => m.round))].sort(
    (a, b) => a - b,
  )

  const roundsComArtefatoOficial = new Set<number>(expectedSessions.map((x) => x.round))
  const scoredRoundList = [...officialRoundsScoredSet].sort((a, b) => a - b)
  const expectedRounds = [...roundsComArtefatoOficial].sort((a, b) => a - b)

  // CAREER-02 §2.4: conflito entre resultados da MESMA revisão impede cobertura íntegra.
  const conflicts: StandingsAccumResult['conflicts'] = []
  for (const [chave, revs] of conflitosPorSessao.entries()) {
    const [r, sess] = chave.split('|')
    conflicts.push({
      round: Number(r),
      session: sess as 'RACE' | 'SPRINT',
      detail: `resultados conflitantes na mesma revisão: ${[...revs].join(',')}`,
    })
  }

  const conflitosResolvidos = conflicts.length === 0
  const sessoesFaltantes = missingSessions.length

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
    coverage: {
      complete: sessoesFaltantes === 0 && conflitosResolvidos && flaggedResults.length === 0,
      state:
        sessoesFaltantes === 0 && conflitosResolvidos && flaggedResults.length === 0
          ? reconciledSessions.length > 0
            ? 'RECONCILIACAO'
            : 'INTEGRO'
          : 'INVALIDO',
      reconciledSessions,
      invalidSessions,
      expectedRounds,
      scoredRounds: scoredRoundList,
      missingRounds,
      expectedSessions,
      missingSessions,
    },
    flaggedResults,
    conflicts,
    reconciledResults,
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
  // DEAD-HEAT-02: contagem por posição, tamanho 20 cobre qualquer grid do jogo.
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

/* eslint-disable @typescript-eslint/no-explicit-any */
const RETRYABLE_HTTP_STATUS = new Set([408, 425, 429, 500, 502, 503, 504])
const STANDINGS_ACCUM_MAX_ATTEMPTS = 3

/**
 * Exportado para a suíte: injeta espera zero nos testes.
 */
export let setStandingsAccumRetryWaitForTests: (fn: (ms: number) => Promise<void>) => void
setStandingsAccumRetryWaitForTests = (fn) => {
  retryWaitOverride = fn
}
let retryWaitOverride: ((ms: number) => Promise<void>) | null = null

function extractHttpStatus(err: unknown): number | null {
  const e = err as any
  const raw = e?.status ?? e?.response?.status ?? e?.code
  const n = Number(raw)
  return Number.isFinite(n) && n >= 400 ? n : null
}

function extractRetryAfterMs(err: unknown): number | null {
  const e = err as any
  const raw =
    e?.response?.headers?.get?.('retry-after') ??
    e?.headers?.get?.('retry-after') ??
    e?.response?.headers?.['retry-after'] ??
    e?.headers?.['retry-after']
  const n = Number(raw)
  return Number.isFinite(n) && n > 0 ? Math.min(n * 1000, 10000) : null
}

/**
 * STANDINGS-ACCUM-COVERAGE-01 (28/11/2026): consulta de recibos oficiais com
 * retentativa limitada. Erros transitórios (429/5xx) são retentados até 3x.
 * A falha definitiva é PROPAGADA — nunca é convertida em lista vazia.
 *
 * POR QUÊ: `.catch(() => [])` convertia um 429 em "nenhum recibo", o agregador
 * descartava TODAS as rodadas anteriores e o fechamento sobrescrevia o Mundial
 * com apenas a rodada corrente.
 */
/**
 * SOMENTE PARA A SUÍTE: permite injetar um cliente falso e exercitar o caminho
 * de retry 429 sem rede.
 */
export function __testInjectPbForRetrySuite(fake: unknown): void {
  pbOverride = fake as typeof pb | null
}
let pbOverride: typeof pb | null = null

async function queryOfficialReceiptsWithRetry(careerId: string): Promise<CareerReceiptRecord[]> {
  const client = (pbOverride ?? pb) as typeof pbImport
  let lastErr: unknown
  for (let attempt = 1; attempt <= STANDINGS_ACCUM_MAX_ATTEMPTS; attempt++) {
    try {
      return await client.collection('career_receipts').getFullList<CareerReceiptRecord>({
        filter: `career_id = "${careerId}" && idempotency_key ~ "RACE_OFFICIAL"`,
        sort: '-created',
      })
    } catch (err) {
      lastErr = err
      const status = extractHttpStatus(err)
      const isLastAttempt = attempt === STANDINGS_ACCUM_MAX_ATTEMPTS
      if (isLastAttempt || status === null || !RETRYABLE_HTTP_STATUS.has(status)) {
        throw err
      }
      const waitMs = extractRetryAfterMs(err) ?? Math.min(500 * attempt * attempt, 4000)
      console.warn(
        `[STANDINGS-ACCUM] Consulta de recibos falhou (status ${status}). Tentativa ${attempt}/${STANDINGS_ACCUM_MAX_ATTEMPTS} — aguardando ${waitMs}ms antes de retentar.`,
      )
      if (retryWaitOverride) await retryWaitOverride(waitMs)
      else await new Promise((resolve) => setTimeout(resolve, waitMs))
    }
  }
  throw lastErr
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/**
 * CAREER-02 §2.4 (29/11/2026) — A RECONSTRUÇÃO PODE SER PERSISTIDA?
 *
 * Verdadeiro apenas quando TODAS as condições valem:
 *   1. Nenhuma sessão esperada está faltante (calendário × estado × marco);
 *   2. Nenhum resultado está sinalizado como inconsistente (flaggedResults);
 *   3. Nenhum conflito entre resultados da mesma revisão (conflicts).
 *
 * Uma reconstrução incompleta NUNCA substitui a classificação válida vigente.
 */
export function isStandingsRebuildCoverageComplete(rebuilt: StandingsAccumResult): boolean {
  if (!rebuilt || !rebuilt.coverage) return false
  const c = rebuilt.coverage
  if (!c.complete) return false
  if ((c.missingSessions || []).length > 0) return false
  if ((rebuilt.flaggedResults || []).length > 0) return false
  if ((rebuilt.conflicts || []).length > 0) return false
  // FASE 0.2-B1.1: cobertura fechada em RECONCILIACAO NÃO autoriza SUBSTITUIR a
  // classificação gravada. `applyRebuiltSeasonStandings` usa esta função como
  // trava; então reconciliação não passa por aqui.
  if ((c.reconciledSessions || []).length > 0) return false
  if (c.state && c.state !== 'INTEGRO') return false
  return true
}

/**
 * FASE 0.2-B1.1 — A RECONSTRUÇÃO PODE SER GRAVADA?
 *
 * `isStandingsRebuildCoverageComplete` responde "posso SUBSTITUIR a classificação
 * válida?". Esta responde a outra pergunta, independente: "existe algo que prova
 * que esta reconstrução está ERRADA?".
 *
 *   'SUBSTITUIR'    integridade demonstrada — grava por cima.
 *   'RECONCILIAR'   nada contradiz os pontos, mas falta prova de integridade:
 *                   os pontos históricos são PRESERVADOS e registrados como
 *                   pendência; a classificação válida gravada NÃO é substituída.
 *   'RECUSAR'       contradição provada — não grava nada, não apaga nada.
 */
export function classifyRebuildDecision(
  rebuilt: StandingsAccumResult,
): 'SUBSTITUIR' | 'RECONCILIAR' | 'RECUSAR' {
  if (!rebuilt || !rebuilt.coverage) return 'RECUSAR'
  const c = rebuilt.coverage
  const faltando = (c.missingSessions || []).length > 0
  const sinalizado = (rebuilt.flaggedResults || []).length > 0
  const conflito = (rebuilt.conflicts || []).length > 0
  if (!c.complete || faltando || sinalizado || conflito) return 'RECUSAR'
  const reconciliando = (c.reconciledSessions || []).length > 0 || c.state === 'RECONCILIACAO'
  return reconciliando ? 'RECONCILIAR' : 'SUBSTITUIR'
}

export async function rebuildSeasonStandingsFromOfficialResults(
  careerId: string,
  season: Pick<SeasonRecord, 'id' | 'year' | 'drivers_standings' | 'constructors_standings'>,
  opts?: {
    trustedEventIds?: string[]
    /**
     * STANDINGS-ORDER-FIX-01 (13/11/2026): artefato do evento que está sendo fechado
     * NESTE instante. O fechamento calculava o Mundial ANTES de gravar o
     * `homologatedResult`; o agregador relê os eventos do banco, não encontrava a
     * corrida corrente e a ignorava em TODAS as rodadas. Este campo entrega o
     * resultado em memória para a rodada corrente.
     */
    eventOverride?: {
      eventId: string
      round: number
      trackName?: string
      status?: string
      results: OfficialSeasonEventArtifact['results']
    }
    /** CAREER-02 §2.3: campeonato (default 'F1'). */
    championshipId?: string
    /** CAREER-02 §2.1: calendário da temporada para derivar cobertura. */
    calendar?: { rounds: Array<{ round: number; hasSprint?: boolean; status?: string }> } | null
    /** Marco de reconstrução (rodada limite). */
    upToRound?: number
    /** CAREER-02 §2.2: participantes esperados por rodada. */
    expectedParticipantsByRound?: Record<number, string[]>
    /** FASE 0.2-B1.1: vínculo piloto→equipe por rodada. */
    expectedTeamByDriverByRound?: Record<number, Record<string, string>>
    /** FASE 0.2-B1.1: ausências justificadas por rodada. */
    absenceRecordsByRound?: Record<number, Record<string, string>>
    /** FASE 0.2-B1.1: substitutos convocados por rodada. */
    substitutionRecordsByRound?: Record<number, Record<string, string>>
  },
): Promise<StandingsAccumResult> {
  // STANDINGS-RETRY-01 (30/11/2026) — MEDIDO NA HOMOLOG-01.
  //
  // No fechamento do GP da Austrália, a reconstrução do Mundial morreu com
  // "Too Many Requests" e o fechamento caiu em RECONCILIAR, preservando a tabela
  // anterior (zerada). A pendência foi gravada em `standingsReconcilePending`.
  //
  // CAUSA: esta leitura, a de `season_events`, era a ÚNICA do caminho de
  // reconstrução sem proteção de nova tentativa. A consulta de recibos já tinha
  // o seu laço (`queryOfficialReceiptsWithRetry`); esta não tinha nenhum. Um 429
  // aqui derrubava a reconstrução inteira.
  //
  // A correção REUSA o mesmo mecanismo já existente no arquivo, sem criar outro:
  // mesmos status repetíveis, mesmas tentativas e mesmo `extractRetryAfterMs`.
  //
  // A proteção NÃO relaxa integridade: se esgotar as tentativas, o erro sobe e o
  // chamador continua aplicando a regra de preservar a classificação anterior e
  // registrar a pendência. Nada é aprovado por falta de prova.
  let events: SeasonEventRecord[]
  {
    let lastEventsErr: unknown
    events = []
    for (let attempt = 1; attempt <= STANDINGS_ACCUM_MAX_ATTEMPTS; attempt++) {
      try {
        events = await pb.collection('season_events').getFullList<SeasonEventRecord>({
          filter: `season_id = "${season.id}"`,
          sort: 'round',
        })
        lastEventsErr = null
        break
      } catch (err) {
        lastEventsErr = err
        const status = extractHttpStatus(err)
        const isLastAttempt = attempt === STANDINGS_ACCUM_MAX_ATTEMPTS
        if (isLastAttempt || status === null || !RETRYABLE_HTTP_STATUS.has(status)) {
          throw err
        }
        const waitMs = extractRetryAfterMs(err) ?? Math.min(500 * attempt * attempt, 4000)
        console.warn(
          `[STANDINGS-ACCUM] Leitura de eventos falhou (status ${status}). Tentativa ${attempt}/${STANDINGS_ACCUM_MAX_ATTEMPTS} — aguardando ${waitMs}ms antes de retentar.`,
        )
        if (retryWaitOverride) await retryWaitOverride(waitMs)
        else await new Promise((resolve) => setTimeout(resolve, waitMs))
      }
    }
    if (lastEventsErr) throw lastEventsErr
  }

  // STANDINGS-RECEIPT-FILTER-01 (13/11/2026): o filtro procurava o trecho
  // `RACE_OFFICIAL_<seasonId>_R` com `~` (LIKE), mas a chave REAL gravada é
  // `RACE_OFFICIAL_<careerId>_<seasonId>_R<n>` — o careerId fica no MEIO, então o
  // trecho nunca aparece contíguo e o filtro devolvia 0 recibos.
  // Correção: buscar só pelo marcador estável `RACE_OFFICIAL` e casar o prefixo
  // completo em JS.
  // STANDINGS-ACCUM-RETRY-01 (28/11/2026): a falha da consulta PROPAGA — um 429
  // não pode virar "nenhum recibo".
  const receipts = await queryOfficialReceiptsWithRetry(careerId)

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

  // STANDINGS-ORDER-FIX-01: substitui a rodada corrente pelo artefato em memória.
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
    careerId,
    championshipId: opts?.championshipId,
    calendar: opts?.calendar,
    upToRound: opts?.upToRound,
    expectedParticipantsByRound: opts?.expectedParticipantsByRound,
    expectedTeamByDriverByRound: opts?.expectedTeamByDriverByRound,
    absenceRecordsByRound: opts?.absenceRecordsByRound,
    substitutionRecordsByRound: opts?.substitutionRecordsByRound,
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
): Promise<
  StandingsAccumResult & {
    receiptKey: string | null
    persisted: boolean
    decision?: 'SUBSTITUIR' | 'RECONCILIAR' | 'RECUSAR'
  }
> {
  const rebuilt = await rebuildSeasonStandingsFromOfficialResults(careerId, season)
  if (rebuilt.unresolvedIdentities.length > 0) {
    throw new Error(
      `UNRESOLVED_IDENTITY: ${JSON.stringify(rebuilt.unresolvedIdentities.slice(0, 10))}`,
    )
  }
  // FASE 0.2-B1.1 — DECISÃO EM TRÊS ESTADOS, sem apagar histórico.
  //
  //  · SUBSTITUIR  integridade provada: grava por cima (comportamento original).
  //  · RECONCILIAR nada contradiz os pontos, mas não há prova de identidade:
  //                NÃO sobrescreve a classificação gravada (que é válida até prova
  //                em contrário) e devolve a reconstrução marcada como pendente.
  //                Nem os pontos do banco nem os reconstruídos se perdem: os do
  //                banco seguem gravados, os reconstruídos vêm no retorno.
  //  · RECUSAR     contradição provada: erro, nada é gravado nem apagado.
  const decisao = classifyRebuildDecision(rebuilt)
  if (decisao === 'RECUSAR') {
    throw new Error(
      `STANDINGS_COVERAGE_INCOMPLETE: sessões ausentes: ${rebuilt.coverage.missingRounds.join(', ')}; ` +
        `sinalizadas: ${rebuilt.flaggedResults.length}; conflitos: ${rebuilt.conflicts.length}`,
    )
  }
  if (decisao === 'RECONCILIAR') {
    console.warn(
      '[STANDINGS-ACCUM] Reconstrução em RECONCILIACAO: classificação gravada preservada, ' +
        `pendências=${JSON.stringify(rebuilt.coverage.reconciledSessions)}`,
    )
    return {
      ...rebuilt,
      receiptKey: null,
      persisted: false,
      decision: decisao,
    }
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
