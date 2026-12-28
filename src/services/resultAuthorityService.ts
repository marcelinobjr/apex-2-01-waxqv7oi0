/**
 * APEX GP MANAGER 2.0 — RESULT AUTHORITY SERVICE (RESULT-AUTHORITY-01)
 *
 * REGRA CENTRAL DE ARQUITETURA ESPORTIVA:
 * «Depois que uma sessão é homologada, o RESULTADO OFICIAL HOMOLOGADO passa a ser
 * a única autoridade esportiva válida para todos os consumidores posteriores.»
 *
 * Cadeia formal:
 * SIMULAÇÃO → RESULTADO BRUTO → PROCESSAMENTO REGULAMENTAR → RESULTADO OFICIAL → HOMOLOGADO → CONSUMIDORES.
 *
 * O resultado bruto é apenas matéria-prima transitória.
 * Nenhum consumidor posterior (pontos, standings, finanças, patrocinadores, contratos,
 * estatísticas, grid seguinte ou UI) pode recalcular ou reinterpretar a ordem a partir
 * de dados brutos ou do motor de corrida.
 */

import {
  computeDriverPoints,
  FIA_2026_SCORING_POLICY,
  type ScoringPolicy,
} from './scoringPolicyService'
import type { StintLedgerEntry } from './raceInteractiveModel'

export type OfficialHomologationStatus = 'PENDING' | 'OFFICIAL' | 'HOMOLOGATED' | 'VOIDED'

export type OfficialSessionType = 'SPRINT' | 'QUALIFYING' | 'RACE'

export type OfficialDriverStatus = 'FINISHED' | 'DNF_MECHANICAL' | 'DNF_COLLISION' | 'DNS'

export interface OfficialPenaltyApplication {
  positions: number
  reason: string
}

export type OfficialClassificationStatus = 'CLASSIFIED' | 'NC'

export interface OfficialResultEntry {
  position: number
  driverId: string
  driverName: string
  driverShort?: string
  teamId?: string
  teamName: string
  teamCode?: string
  teamColor?: string
  isPlayerTeam?: boolean
  startGridPosition?: number
  gridDelta?: number
  totalTimeS: number
  gapToWinnerS: number
  status: OfficialDriverStatus
  classificationStatus?: OfficialClassificationStatus
  classified?: boolean
  dnfReason?: string
  dnfLap?: number
  lapsCompleted?: number
  points: number
  fastestLapS?: number
  hasFastestLapBonus?: boolean
  pitStopsCount?: number
  tyresUsed?: string[]
  /** TYRE-WEAR-LEDGER-02: livro de pneus da corrida, por stint (dado de auditoria). */
  stintLedger?: StintLedgerEntry[]
  penaltiesApplied?: OfficialPenaltyApplication[]
}

export interface OfficialHomologatedResult {
  officialResultId: string
  eventId: string
  careerId: string
  seasonId?: string
  round: number
  sessionType: OfficialSessionType
  circuitId: string
  trackName: string
  status: OfficialHomologationStatus
  homologatedAt: string
  sourceRevision?: number
  checksum: string
  idempotencyKey: string
  winnerDriverId: string
  fastestLap?: {
    driverId: string
    driverName: string
    teamName: string
    lap: number
    timeS: number
  }
  podiumDriverIds: string[]
  pointsDistributed: Record<string, number>
  classification: OfficialResultEntry[]
  totalLaps: number
  isSuspendedTermination?: boolean
  metadata?: Record<string, unknown>
}

export interface HomologationInputEntry {
  driverId: string
  driverName: string
  driverShort?: string
  teamId?: string
  teamName: string
  teamCode?: string
  teamColor?: string
  isPlayerTeam?: boolean
  startGridPosition?: number
  totalTimeS: number
  status: OfficialDriverStatus
  dnfReason?: string
  dnfLap?: number
  lapsCompleted?: number
  fastestLapS?: number
  pitStopsCount?: number
  tyresUsed?: string[]
  /**
   * TYRE-WEAR-LEDGER-02 (25/12/2026): livro de pneus da corrida, por stint.
   * Dado de AUDITORIA — não entra no checksum, na ordem nem na pontuação.
   */
  stintLedger?: StintLedgerEntry[]
  penalties?: OfficialPenaltyApplication[]
}

export interface HomologationParams {
  careerId: string
  eventId: string
  seasonId?: string
  round: number
  sessionType: OfficialSessionType
  circuitId: string
  trackName: string
  totalLaps: number
  sourceRevision?: number
  rawEntries: HomologationInputEntry[]
  fastestLap?: {
    driverId: string
    driverName: string
    teamName: string
    lap: number
    timeS: number
  }
  existingResult?: OfficialHomologatedResult | null
  idempotencyKeyOverride?: string
  isSuspendedTermination?: boolean
  overridePointsDistributed?: Record<string, number>
  /**
   * ENTREGA-01: política de pontuação da temporada.
   *
   * OPCIONAL por contrato, de propósito. Quem não passa nada continua recebendo
   * exatamente a tabela FIA histórica — é assim que as carreiras existentes
   * mantêm a pontuação intacta sem nenhuma migração.
   */
  scoringPolicy?: ScoringPolicy
  /** ENTREGA-01: piloto que fez a pole (para o bônus de pole, quando habilitado). */
  poleSitterDriverId?: string
  /**
   * ENTREGA-01: dados da prova interrompida sem retomada.
   * Ausente = prova normal, tabela cheia.
   */
  suspendedRace?: {
    completedLaps: number
    scheduledLaps: number
    greenLapsCompleted: number
  }
}

/**
 * Gera checksum determinístico e rápido para integridade do resultado oficial homologado.
 */
/**
 * Regra determinística canônica dos 90% para classificação oficial:
 * minimumLapsToBeClassified = Math.floor(winnerCompletedLaps * 0.90)
 *
 * RACE-CLASSIFICATION-90PCT-ROUND-01: arredondamento para BAIXO, como o
 * regulamento da FIA ("rounded down"). Era `ceil`, que exigia uma volta a mais.
 */
export function calculateMinimumLapsToBeClassified(winnerCompletedLaps: number): number {
  if (winnerCompletedLaps <= 0) return 0
  // RACE-CLASSIFICATION-90PCT-ROUND-01 (28/12/2026) — ARREDONDAMENTO PARA BAIXO.
  //
  // REGRA DO DONO, palavra por palavra: "Pelo regulamento da FIA, um piloto que
  // abandona após completar pelo menos 90% das voltas do vencedor (com
  // arredondamento para baixo) ainda pode ser classificado e receber pontos."
  //
  // MEDIDO: a regra existia, mas com `Math.ceil`. Em 57 voltas o 90% é 51,3:
  // `ceil` exigia 52 voltas e o regulamento exige 51. Em 78 voltas o 90% é 70,2:
  // `ceil` exigia 71 e o regulamento exige 70. Em 70 voltas o 90% é 63 exato e os
  // dois coincidem. O `ceil` exigia uma volta a mais em toda prova cujo 90% não é
  // inteiro — e é justamente essa volta que separa quem abandonou no limite.
  //
  // O art. da FIA fala de 90% "rounded down", então o piso é o floor.
  return Math.floor(winnerCompletedLaps * 0.9)
}

export function computeResultChecksum(
  sessionType: OfficialSessionType,
  eventId: string,
  round: number,
  classification: OfficialResultEntry[],
): string {
  const summary = classification
    .map(
      (c) =>
        `${c.position}:${c.driverId}:${c.status}:${c.classificationStatus ?? (c.status === 'FINISHED' ? 'CLASSIFIED' : 'NC')}:${c.totalTimeS}:${c.points}:${c.dnfLap ?? 0}`,
    )
    .join('|')
  const raw = `${sessionType}_${eventId}_R${round}_${summary}`
  let hash = 0
  for (let i = 0; i < raw.length; i++) {
    const char = raw.charCodeAt(i)
    hash = (hash << 5) - hash + char
    hash |= 0 // Converte para 32-bit int
  }
  return `CHK_${Math.abs(hash).toString(16).padStart(8, '0')}`
}

/**
 * Escala padrão FIA de pontos para GP e Sprint.
 */
export const FIA_RACE_POINTS = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1]
export const FIA_SPRINT_POINTS = [8, 7, 6, 5, 4, 3, 2, 1]

/**
 * FUNÇÃO CANÔNICA CENTRAL: homologateOfficialResult
 *
 * Responsável por:
 * 1. Receber resultado bruto e parâmetros regulamentares;
 * 2. Aplicar regras regulamentares pertinentes e penalidades pendentes;
 * 3. Resolver DNF/DNS sem reconstrução errática;
 * 4. Resolver ordem canônica final;
 * 5. Gerar pontuações oficiais;
 * 6. Gerar recibo/idempotency key canônico único;
 * 7. Impedir homologação duplicada (idempotência);
 * 8. Fixar o resultado como HOMOLOGADO e IMUTÁVEL.
 */
export function homologateOfficialResult(params: HomologationParams): {
  homologatedResult: OfficialHomologatedResult
  alreadyHomologated: boolean
} {
  const {
    careerId,
    eventId,
    seasonId,
    round,
    sessionType,
    circuitId,
    trackName,
    totalLaps,
    sourceRevision,
    rawEntries,
    fastestLap,
    existingResult,
    idempotencyKeyOverride,
    isSuspendedTermination = false,
    overridePointsDistributed,
  } = params

  const canonicalIdempotencyKey =
    idempotencyKeyOverride || `OFFICIAL_RESULT_HOMOLOGATED_${careerId}_${eventId}_${sessionType}`

  // IDEMPOTÊNCIA: Se já foi homologado anteriormente com mesmo id/chave e NÃO está VOIDED,
  // retorna o resultado oficial congelado. Se estiver VOIDED, permite nova homologação limpa.
  if (
    existingResult &&
    existingResult.status === 'HOMOLOGATED' &&
    (existingResult.idempotencyKey === canonicalIdempotencyKey ||
      existingResult.officialResultId === canonicalIdempotencyKey)
  ) {
    return {
      homologatedResult: Object.freeze({ ...existingResult }),
      alreadyHomologated: true,
    }
  }

  // 0. DNS-MECHANICAL-01 (16/11/2026) — REGRA DO DONO, VALE PARA TODA CORRIDA:
  //    «sempre que tivermos problemas assim, o programa coloca o piloto como DNS
  //     por motivos mecânicos».
  //
  // MOTIVO (medido no Baku, R17/2027): um piloto marcado FINISHED chegou à
  // homologação com `totalAccumulatedTimeS = null`. Como o JS ordena
  // `null - número = negativo`, esse piloto ia para a PRIMEIRA posição e a
  // corrida inteira ficava com um vencedor falso. Em vez de gravar esse
  // resultado, o piloto vira **DNS por falha mecânica**: não é classificado,
  // não pontua e não contamina a ordem de quem terminou de verdade.
  //
  // O que conta como "sem tempo válido" (qualquer um destes):
  //   - null / undefined;
  //   - NaN;
  //   - número <= 0 (tempo impossível para uma corrida concluída).
  //
  // Isso NÃO afeta DNF/DNS legítimos: só reclassifica quem veio como FINISHED
  // sem tempo — ou seja, dado inconsistente.
  const hasValidRaceTime = (t: unknown): boolean => {
    const n = typeof t === 'number' ? t : Number(t)
    return Number.isFinite(n) && n > 0
  }

  const normalizedEntries = rawEntries.map((entry) => {
    if (entry.status !== 'FINISHED') return entry
    if (hasValidRaceTime(entry.totalTimeS)) return entry
    return {
      ...entry,
      status: 'DNS' as const,
      // Motivo registrado no resultado oficial: rastreável, não inventado.
      dnfReason: entry.dnfReason || 'Falha mecânica — tempo não registrado',
    }
  })

  const dnsByMechanicalFailure = normalizedEntries.filter(
    (e, i) => e.status === 'DNS' && rawEntries[i].status === 'FINISHED',
  )

  // 1. Processar entradas e aplicar penalidades pré-homologação
  const processed = normalizedEntries.map((entry) => {
    const penaltyPositions = (entry.penalties || []).reduce((acc, p) => acc + p.positions, 0)
    return {
      ...entry,
      penaltyPositions,
      effectiveTimeS: entry.totalTimeS,
    }
  })

  // 2. Separar finalizados de DNF e DNS
  const finishedList = processed
    .filter((e) => e.status === 'FINISHED')
    .sort((a, b) => {
      // DNS-MECHANICAL-01: blindagem da ordenação. Tempo inválido NUNCA sobe:
      // vai para o fim da lista de finalizados (e a normalização acima já
      // converteu esses casos em DNS). Isto protege contra qualquer entrada
      // que escape da normalização.
      const aOk = hasValidRaceTime(a.effectiveTimeS)
      const bOk = hasValidRaceTime(b.effectiveTimeS)
      if (aOk !== bOk) return aOk ? -1 : 1
      if (!aOk && !bOk) return 0
      if (a.effectiveTimeS !== b.effectiveTimeS) {
        return a.effectiveTimeS - b.effectiveTimeS
      }
      return (a.startGridPosition || 99) - (b.startGridPosition || 99)
    })

  // Aplicar posições de penalidade pós-prova sobre pilotos finalizados quando aplicável
  // Ex: tempo adicional ou acréscimo de posições regulamentares antes da fixação oficial
  const penalisedFinished = [...finishedList].sort((a, b) => {
    const aPenalisedIndex = finishedList.indexOf(a) + a.penaltyPositions
    const bPenalisedIndex = finishedList.indexOf(b) + b.penaltyPositions
    if (aPenalisedIndex !== bPenalisedIndex) {
      return aPenalisedIndex - bPenalisedIndex
    }
    return a.effectiveTimeS - b.effectiveTimeS
  })

  const dnfList = processed
    .filter((e) => e.status === 'DNF_MECHANICAL' || e.status === 'DNF_COLLISION')
    .sort((a, b) => (b.dnfLap || 0) - (a.dnfLap || 0))

  const dnsList = processed
    .filter((e) => e.status === 'DNS')
    .sort((a, b) => (a.startGridPosition || 99) - (b.startGridPosition || 99))

  const finalRanked = [...penalisedFinished, ...dnfList, ...dnsList]
  const winnerTime = penalisedFinished[0]?.effectiveTimeS || 0
  const winnerDriverId = penalisedFinished[0]?.driverId || finalRanked[0]?.driverId || ''

  // RACE-CLASSIFICATION-90PCT-01: Determinar voltas completadas pelo vencedor
  const winnerEntry = penalisedFinished[0] || finalRanked[0]
  const winnerCompletedLaps =
    winnerEntry?.lapsCompleted ??
    (winnerEntry?.status === 'FINISHED' ? totalLaps : (winnerEntry?.dnfLap ?? totalLaps))
  const minimumLapsToBeClassified = calculateMinimumLapsToBeClassified(winnerCompletedLaps)

  // 3. Apuração canônica de pontos
  const pointsDistributed: Record<string, number> = overridePointsDistributed
    ? { ...overridePointsDistributed }
    : {}

  const isSprint = sessionType === 'SPRINT'
  const isRace = sessionType === 'RACE'

  // ENTREGA-01: política efetiva desta apuração.
  // Sem `scoringPolicy` explícita, vale a FIA 2026 — o comportamento histórico.
  const effectivePolicy: ScoringPolicy = params.scoringPolicy || FIA_2026_SCORING_POLICY

  const classification: OfficialResultEntry[] = finalRanked.map((item, index) => {
    const position = index + 1
    const lapsCompleted =
      item.lapsCompleted ?? (item.status === 'FINISHED' ? totalLaps : (item.dnfLap ?? 0))

    // RACE-CLASSIFICATION-90PCT-01: Regra dos 90%
    // Piloto DNS nunca é classificado
    // Piloto com lapsCompleted >= minimumLapsToBeClassified: CLASSIFIED
    // Piloto com lapsCompleted < minimumLapsToBeClassified: NC
    const isDns = item.status === 'DNS'
    const classified = !isDns && lapsCompleted >= minimumLapsToBeClassified
    const classificationStatus: OfficialClassificationStatus = classified ? 'CLASSIFIED' : 'NC'

    let points = 0
    let hasFastestBonus = false

    if (overridePointsDistributed && overridePointsDistributed[item.driverId] !== undefined) {
      // Piloto NC não recebe pontos de classificação mesmo se houver override de pontuação
      points = classified ? overridePointsDistributed[item.driverId] : 0
    } else if (classified && !isSuspendedTermination) {
      // ENTREGA-01 — APURAÇÃO POR POLÍTICA.
      //
      // Antes: dois blocos fixos com `FIA_SPRINT_POINTS` e `FIA_RACE_POINTS`.
      // Agora: `computeDriverPoints` lê a política da temporada, que traz as
      // tabelas de GP e Sprint, os bônus de pole e de volta rápida (0 = off) e
      // as faixas de prova interrompida.
      //
      // Quando `scoringPolicy` não é passada, a política é a FIA 2026 — que é
      // EXATAMENTE o que estes dois blocos faziam (GP 25..1, Sprint 8..1, +1 de
      // volta rápida dentro do Top 10, sem bônus de pole). Nenhuma carreira
      // existente muda de pontuação por causa desta troca.
      const awarded = computeDriverPoints(effectivePolicy, {
        sessionType: isSprint ? 'SPRINT' : 'RACE',
        position,
        classified,
        isPoleSitter: params.poleSitterDriverId === item.driverId,
        isFastestLap: Boolean(fastestLap && fastestLap.driverId === item.driverId),
        suspended: params.suspendedRace,
      })
      points = awarded.points
      hasFastestBonus = awarded.fastestLapBonus > 0
    }

    if (!overridePointsDistributed && points > 0) {
      pointsDistributed[item.driverId] = points
    }

    const gapToWinnerS =
      item.status === 'FINISHED' ? Math.round((item.effectiveTimeS - winnerTime) * 1000) / 1000 : 0

    const entry: OfficialResultEntry = {
      position,
      driverId: item.driverId,
      driverName: item.driverName,
      driverShort: item.driverShort,
      teamId: item.teamId,
      teamName: item.teamName,
      teamCode: item.teamCode,
      teamColor: item.teamColor,
      isPlayerTeam: Boolean(item.isPlayerTeam),
      startGridPosition: item.startGridPosition,
      gridDelta:
        item.startGridPosition !== undefined ? item.startGridPosition - position : undefined,
      totalTimeS: Math.round(item.effectiveTimeS * 1000) / 1000,
      gapToWinnerS,
      status: item.status,
      classificationStatus,
      classified,
      dnfReason: item.dnfReason,
      dnfLap: item.dnfLap,
      lapsCompleted,
      points,
      fastestLapS: item.fastestLapS,
      hasFastestLapBonus: hasFastestBonus,
      pitStopsCount: item.pitStopsCount ?? 0,
      tyresUsed: item.tyresUsed || [],
      // TYRE-WEAR-LEDGER-02: livro de pneus da corrida preservado no resultado
      // oficial. Dado de auditoria: fora do checksum, da ordem e da pontuação.
      stintLedger: item.stintLedger || [],
      penaltiesApplied: item.penalties || [],
    }

    return entry
  })

  const podiumDriverIds = classification
    .filter((c) => c.position <= 3 && c.status === 'FINISHED')
    .map((c) => c.driverId)

  const checksum = computeResultChecksum(sessionType, eventId, round, classification)

  const homologatedResult: OfficialHomologatedResult = {
    officialResultId: canonicalIdempotencyKey,
    eventId,
    careerId,
    seasonId,
    round,
    sessionType,
    circuitId,
    trackName,
    status: 'HOMOLOGATED',
    homologatedAt: new Date().toISOString(),
    sourceRevision,
    checksum,
    idempotencyKey: canonicalIdempotencyKey,
    winnerDriverId,
    fastestLap,
    podiumDriverIds,
    pointsDistributed,
    classification,
    totalLaps,
    isSuspendedTermination,
    // DNS-MECHANICAL-01: registro auditável de quem foi reclassificado para DNS
    // por dado inconsistente. Fica no resultado oficial para sempre — quem abrir
    // o GP daqui a meses sabe exatamente o que aconteceu e por quê.
    metadata:
      dnsByMechanicalFailure.length > 0
        ? {
            dnsMechanical: dnsByMechanicalFailure.map((e) => ({
              driverId: e.driverId,
              driverName: e.driverName,
              teamName: e.teamName,
              reason: e.dnfReason || 'Falha mecânica — tempo não registrado',
              rule: 'DNS-MECHANICAL-01',
            })),
          }
        : undefined,
  }

  return {
    homologatedResult: Object.freeze(homologatedResult),
    alreadyHomologated: false,
  }
}

/**
 * Validador canônico para assegurar que um resultado consumido é de fato homologado.
 */
export function assertResultIsHomologated(
  result: unknown,
): asserts result is OfficialHomologatedResult {
  if (!result || typeof result !== 'object') {
    throw new Error('Autoridade violada: objeto de resultado oficial inválido ou ausente.')
  }
  const candidate = result as OfficialHomologatedResult
  if (candidate.status !== 'HOMOLOGATED') {
    throw new Error(
      `Autoridade violada: o resultado possui status "${candidate.status}", mas deve ser "HOMOLOGATED". Dados não homologados não podem gerar consequências esportivas.`,
    )
  }
  if (!candidate.officialResultId || !candidate.checksum) {
    throw new Error(
      'Autoridade violada: resultado homologado não possui identidade canônica ou checksum.',
    )
  }
}

/**
 * Extrai a classificação oficial congelada sem permitir que a camada de consumo reordene arbitrariamente.
 */
export function getOfficialClassification(
  result: OfficialHomologatedResult,
): ReadonlyArray<OfficialResultEntry> {
  assertResultIsHomologated(result)
  // Retorna cópia imutável mantendo rigorosamente a ordem canônica homologada
  return Object.freeze([...result.classification])
}

/**
 * Extrai a pontuação distribuída oficial.
 */
export function getOfficialPoints(
  result: OfficialHomologatedResult,
): Readonly<Record<string, number>> {
  assertResultIsHomologated(result)
  return Object.freeze({ ...result.pointsDistributed })
}
