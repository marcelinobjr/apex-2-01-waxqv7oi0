/**
 * APEX GP MANAGER 2.0 — RACE-CONTROL-01C2C3A
 * Serviço Canônico de Classificação e Pontuação para Corrida Suspensa / Interrompida
 *
 * Referências Regulamentares:
 * - FIA Sporting Regulations 2026 Art. A2.2.1 e Art. B5.14.2.
 * - Ruleset versionado (VersionedRuleset / FrozenRulesSnapshot).
 *
 * Princípios de Design e Critérios de Aceite:
 * 1. PUREZA E DETERMINISMO: Função puramente de consulta, sem mutação de estado.
 * 2. VOLTA DE REFERÊNCIA REGULAMENTAR:
 *    - Quando uma prova é suspensa e não retomada, a volta de encerramento regulamentar
 *      é determinada pelo ponto de corte do regulamento (penúltima volta completada
 *      pelo líder antes da volta em que a bandeira vermelha foi acionada, se a interrupção
 *      ocorreu durante a volta corrente).
 *    - NÃO utiliza automaticamente a ordem instantânea do exato momento da bandeira vermelha.
 *    - Validação de histórico: se o histórico canônico não dispuser da classificação
 *      da volta de referência necessária, SINALIZA A LACUNA explicitamente (hasHistoricalGap = true).
 *      NÃO inventa posições retroativas.
 * 3. DISTÂNCIA COMPLETADA E CRITÉRIO DE VOLTAS SEM SC/VSC:
 *    - Sem o mínimo de duas voltas completas e consecutivas sem SC/VSC (racing laps): ZERO PONTOS (0 pts).
 *    - Mínimo atingido, porém < 25%: [6, 4, 3, 2, 1]
 *    - De 25% a < 50%: [13, 10, 8, 6, 5, 4, 3, 2, 1]
 *    - De 50% a < 75%: [19, 14, 12, 10, 8, 6, 4, 3, 2, 1]
 *    - De 75% em diante: [25, 18, 15, 12, 10, 8, 6, 4, 2, 1]
 *    - ATENÇÃO: NÃO multiplicar os pontos normais por porcentagens. São tabelas específicas.
 * 4. PILOTOS E PENALIZAÇÕES:
 *    - Respeita status (FINISHED, DNF, DNS), voltas completadas e penalidades acumuladas.
 * 5. UNIVERSOS:
 *    - Compatível nativamente com 22 pilotos (F1 Oficial) e 66 pilotos (Livre Expandido).
 */

import {
  type VersionedRuleset,
  type FrozenRulesSnapshot,
  getDefaultRuleset,
  FIA_SUSPENDED_RACE_POINTS,
} from '@/data/ruleset'
import {
  calculateMinimumLapsToBeClassified,
  type OfficialClassificationStatus,
} from './resultAuthorityService'
import type {
  InteractiveRaceSessionState,
  InteractiveDriverRuntimeState,
} from './raceInteractiveModel'
import type { NeutralizationState } from './raceIncidentModel'

export type SuspendedRaceDistanceTier =
  | 'LESS_THAN_MIN_GREEN' // Menos de 2 voltas consecutivas sob bandeira verde
  | 'UNDER_25' // Mínimo atingido, < 25%
  | 'TIER_25_TO_50' // 25% <= d < 50%
  | 'TIER_50_TO_75' // 50% <= d < 75%
  | 'TIER_75_PLUS' // >= 75%

export interface SuspendedRaceDriverResult {
  position: number
  driverId: string
  driverName: string
  driverShort: string
  teamId: string
  teamName: string
  teamCode: string
  teamColor: string
  isPlayerTeam: boolean
  startGridPosition: number
  status: 'FINISHED' | 'DNF_MECHANICAL' | 'DNF_COLLISION' | 'DNS'
  classificationStatus?: OfficialClassificationStatus
  classified?: boolean
  lapsCompleted: number
  totalAccumulatedTimeS: number
  gapToLeaderS: number
  points: number
  appliedPenaltyPositions?: number
  appliedPenaltySeconds?: number
  dnfReason?: string
  dnfLap?: number
}

export interface SuspendedRaceClassificationResult {
  // Metadados da interrupção
  suspendedLap: number
  regulatoryReferenceLap: number
  totalScheduledLaps: number
  leaderLapsCompleted: number
  distanceCompletedPct: number
  tier: SuspendedRaceDistanceTier
  pointsAwarded: boolean
  pointsScale: readonly number[]

  // Verificação de voltas consecutivas sem SC/VSC
  minConsecutiveGreenLapsRequired: number
  maxConsecutiveGreenLapsAchieved: number
  hasMetMinGreenLaps: boolean

  // Verificação de lacuna histórica
  hasHistoricalGap: boolean
  gapDescription?: string

  // Ordem e pontuação
  classification: SuspendedRaceDriverResult[]
  pointsDistributed: Record<string, number>

  // Recibo determinístico de consulta
  rulesetVersion: string
  calculatedAt: string
}

export interface ComputeSuspendedRaceOptions {
  /**
   * Força a volta de referência regulamentar (se omitida, calcula conforme FIA: volta da suspensão - 1 ou snapshot)
   */
  forcedReferenceLap?: number
  /**
   * Força a quantidade de voltas consecutivas sem SC/VSC (para testes ou histórico customizado)
   */
  forcedConsecutiveGreenLaps?: number
  /**
   * Histórico explícito de classificação por volta para resolução quando disponível
   */
  historicalLapSnapshots?: Array<{
    lap: number
    order: Array<{
      driverId: string
      position: number
      gapToLeaderS?: number
      totalAccumulatedTimeS?: number
      status?: string
      lapsCompleted?: number
    }>
  }>
  /**
   * Penalidades adicionais a serem respeitadas (ex.: pós-corrida / sob investigação)
   */
  penalties?: Array<{
    driverId: string
    penaltyPositions?: number
    penaltySeconds?: number
    reason?: string
  }>
}

/**
 * Avalia se uma dada volta N da prova ocorreu sob intervenção de Safety Car ou VSC.
 */
function isLapUnderNeutralization(lap: number, neutralizations: NeutralizationState[]): boolean {
  for (const n of neutralizations) {
    if (n.type === 'SAFETY_CAR' || n.type === 'VSC') {
      const start = n.startLap
      const end = n.endLap ?? start + (n.lapsActive || 1) - 1
      if (lap >= start && lap <= end) {
        return true
      }
    }
  }
  return false
}

/**
 * Calcula a sequência máxima de voltas completas consecutivas de bandeira verde (sem SC/VSC)
 * até a volta de referência.
 */
export function calculateMaxConsecutiveGreenLaps(
  upToLap: number,
  neutralizations: NeutralizationState[],
): number {
  if (upToLap < 1) return 0
  let maxConsecutive = 0
  let currentStreak = 0

  for (let lap = 1; lap <= upToLap; lap++) {
    const underNeut = isLapUnderNeutralization(lap, neutralizations)
    if (!underNeut) {
      currentStreak++
      if (currentStreak > maxConsecutive) {
        maxConsecutive = currentStreak
      }
    } else {
      currentStreak = 0
    }
  }

  return maxConsecutive
}

/**
 * Determina a faixa de pontuação conforme a porcentagem de distância completada e o critério de green laps.
 */
export function determineSuspendedRaceTier(
  distancePct: number,
  hasMetGreenLaps: boolean,
): {
  tier: SuspendedRaceDistanceTier
  pointsAwarded: boolean
  pointsScale: readonly number[]
} {
  if (!hasMetGreenLaps) {
    return {
      tier: 'LESS_THAN_MIN_GREEN',
      pointsAwarded: false,
      pointsScale: [],
    }
  }

  if (distancePct < 25) {
    return {
      tier: 'UNDER_25',
      pointsAwarded: true,
      pointsScale: FIA_SUSPENDED_RACE_POINTS.UNDER_25,
    }
  }

  if (distancePct < 50) {
    return {
      tier: 'TIER_25_TO_50',
      pointsAwarded: true,
      pointsScale: FIA_SUSPENDED_RACE_POINTS.TIER_25_TO_50,
    }
  }

  if (distancePct < 75) {
    return {
      tier: 'TIER_50_TO_75',
      pointsAwarded: true,
      pointsScale: FIA_SUSPENDED_RACE_POINTS.TIER_50_TO_75,
    }
  }

  return {
    tier: 'TIER_75_PLUS',
    pointsAwarded: true,
    pointsScale: FIA_SUSPENDED_RACE_POINTS.TIER_75_PLUS,
  }
}

/**
 * Função canônica pura de consulta e cálculo para classificação e pontuação
 * de corrida suspensa sem possibilidade de retomada (RACE-CONTROL-01C2C3A).
 *
 * NÃO altera o estado da sessão. Totalmente determinística e idempotente.
 */
export function computeSuspendedRaceClassification(
  state: InteractiveRaceSessionState,
  options?: ComputeSuspendedRaceOptions,
): SuspendedRaceClassificationResult {
  const calculatedAt = new Date().toISOString()
  const activeRf = state.activeRedFlag
  const totalScheduledLaps = Math.max(1, state.totalLaps || 1)

  // 1. Identificar a volta da suspensão
  const suspendedLap = activeRf?.lap ?? state.currentSimulatedLap ?? 1

  // 2. Determinar a volta regulamentar de referência anterior à interrupção
  // Regulamento FIA Art. B5.14.2 / A2.2.1:
  // Se a prova for interrompida durante a volta V, a classificação é tomada no final da volta V-1 (ou V-2
  // dependendo do ponto em que o líder cruzou). No modelo de simulação do APEX, a referência anterior
  // imediata é max(1, suspendedLap - 1), a menos que explicitamente forçada.
  const regulatoryReferenceLap =
    options?.forcedReferenceLap !== undefined
      ? options.forcedReferenceLap
      : Math.max(1, suspendedLap > 1 ? suspendedLap - 1 : 1)

  // 3. Obter regras versionadas do snapshot da sessão ou fallback
  const ruleset: VersionedRuleset | FrozenRulesSnapshot = state.rulesetFrozen || getDefaultRuleset()
  const minConsecutiveGreenRequired = ruleset.suspendedRaceMinConsecutiveGreenLaps ?? 2

  // 4. Avaliar voltas consecutivas sem SC/VSC
  const allNeutralizations: NeutralizationState[] = [
    ...(state.neutralizationsHistory || []),
    ...(state.activeNeutralization ? [state.activeNeutralization] : []),
  ]

  const maxConsecutiveGreen =
    options?.forcedConsecutiveGreenLaps !== undefined
      ? options.forcedConsecutiveGreenLaps
      : calculateMaxConsecutiveGreenLaps(regulatoryReferenceLap, allNeutralizations)

  const hasMetMinGreenLaps = maxConsecutiveGreen >= minConsecutiveGreenRequired

  // 5. Verificar disponibilidade do histórico canônico da volta regulamentar
  // O motor armazena:
  // - activeClassificationSnapshot na bandeira vermelha
  // - historicalLapSnapshots fornecido em options (se houver)
  // - snapshot na sessão
  let hasHistoricalGap = false
  let gapDescription: string | undefined = undefined

  // Procurar snapshot no options.historicalLapSnapshots se existir
  const snapshotFromHistory = options?.historicalLapSnapshots?.find(
    (s) => s.lap === regulatoryReferenceLap,
  )

  // Se a volta de referência for diferente da volta do activeClassificationSnapshot e não houver histórico dessa volta
  const rfSnapshotLap = activeRf?.activeClassificationSnapshot?.[0]?.lap
  const hasMatchingRfSnapshot =
    activeRf?.activeClassificationSnapshot &&
    activeRf.activeClassificationSnapshot.length > 0 &&
    (rfSnapshotLap === regulatoryReferenceLap || rfSnapshotLap === undefined)

  if (!snapshotFromHistory && !hasMatchingRfSnapshot && regulatoryReferenceLap !== suspendedLap) {
    // Se a volta de referência pedida não está documentada nos snapshots canônicos,
    // sinaliza a lacuna regulamentar em vez de inventar posições retroativas.
    hasHistoricalGap = true
    gapDescription = `Histórico canônico não possui o snapshot oficial registrado da Volta ${regulatoryReferenceLap}. Posições retroativas não podem ser inferidas arbitrariamente.`
  }

  // 6. Construir a base de pilotos conforme o ponto regulamentar
  // Mapear penalidades informadas em options
  const penaltiesByDriver = new Map<string, { penaltyPositions: number; penaltySeconds: number }>()
  if (options?.penalties) {
    for (const p of options.penalties) {
      const cur = penaltiesByDriver.get(p.driverId) || { penaltyPositions: 0, penaltySeconds: 0 }
      cur.penaltyPositions += p.penaltyPositions || 0
      cur.penaltySeconds += p.penaltySeconds || 0
      penaltiesByDriver.set(p.driverId, cur)
    }
  }

  // Construir registros individuais dos pilotos
  type RawDriverEntry = {
    driver: InteractiveDriverRuntimeState
    basePosition: number
    lapsCompleted: number
    timeS: number
    gapS: number
    status: 'FINISHED' | 'DNF_MECHANICAL' | 'DNF_COLLISION' | 'DNS'
    penaltyPositions: number
    penaltySeconds: number
  }

  const rawEntries: RawDriverEntry[] = state.drivers.map((d) => {
    const pen = penaltiesByDriver.get(d.driverId) || { penaltyPositions: 0, penaltySeconds: 0 }

    // Status e voltas completadas respeitando se o piloto abandonou antes ou depois da volta de referência
    let effectiveStatus = d.status
    let effectiveLaps =
      d.status === 'FINISHED'
        ? regulatoryReferenceLap
        : Math.min(d.dnfLap ?? 0, regulatoryReferenceLap)

    if (d.status !== 'FINISHED' && d.status !== 'DNS') {
      if ((d.dnfLap ?? 0) > regulatoryReferenceLap) {
        // Abandonou após a volta de referência: na volta de referência ele ainda estava correndo
        effectiveStatus = 'FINISHED'
        effectiveLaps = regulatoryReferenceLap
      }
    }

    // Posição base a partir do melhor snapshot disponível
    let basePos = d.currentPosition
    let timeS = d.totalAccumulatedTimeS
    let gapS = d.gapToLeaderS

    if (snapshotFromHistory) {
      const item = snapshotFromHistory.order.find((o) => o.driverId === d.driverId)
      if (item) {
        basePos = item.position
        if (item.gapToLeaderS !== undefined) gapS = item.gapToLeaderS
        if (item.totalAccumulatedTimeS !== undefined) timeS = item.totalAccumulatedTimeS
        if (item.lapsCompleted !== undefined) effectiveLaps = item.lapsCompleted
      }
    } else if (activeRf?.activeClassificationSnapshot) {
      const item = activeRf.activeClassificationSnapshot.find((s) => s.driverId === d.driverId)
      if (item) {
        basePos = item.position
        gapS = item.gapToLeaderS
      }
    }

    return {
      driver: d,
      basePosition: basePos,
      lapsCompleted: effectiveLaps,
      timeS: timeS + pen.penaltySeconds,
      gapS: gapS + pen.penaltySeconds,
      status: effectiveStatus,
      penaltyPositions: pen.penaltyPositions,
      penaltySeconds: pen.penaltySeconds,
    }
  })

  // 7. Ordenar pilotos com critérios regulamentares:
  // - finished primeiro (por tempo acumulado ou posição base ajustada)
  // - dnf por volta do abandono descrescente
  // - dns por startGridPos
  const finishedList = rawEntries.filter((e) => e.status === 'FINISHED')
  const dnfList = rawEntries.filter(
    (e) => e.status === 'DNF_MECHANICAL' || e.status === 'DNF_COLLISION',
  )
  const dnsList = rawEntries.filter((e) => e.status === 'DNS')

  // Ordenar finished por basePosition + penaltyPositions ou tempo
  finishedList.sort((a, b) => {
    const posA = a.basePosition + a.penaltyPositions
    const posB = b.basePosition + b.penaltyPositions
    if (posA !== posB) return posA - posB
    return a.timeS - b.timeS
  })

  dnfList.sort((a, b) => (b.driver.dnfLap || 0) - (a.driver.dnfLap || 0))
  dnsList.sort((a, b) => a.driver.startGridPos - b.driver.startGridPos)

  const orderedEntries = [...finishedList, ...dnfList, ...dnsList]

  // 8. Calcular distância completada pelo líder conforme o regulamento
  // Distância completada = regulatoryReferenceLap / totalScheduledLaps
  const leaderLapsCompleted = Math.min(regulatoryReferenceLap, totalScheduledLaps)
  const distanceCompletedPct = Math.min(
    100,
    Math.round((leaderLapsCompleted / totalScheduledLaps) * 1000) / 10,
  )

  // 9. Selecionar a tabela de pontuação correspondente
  const { tier, pointsAwarded, pointsScale } = determineSuspendedRaceTier(
    distanceCompletedPct,
    hasMetMinGreenLaps,
  )

  // 10. RACE-CLASSIFICATION-90PCT-01: Determinar voltas do líder/vencedor e limiar de 90%
  // Na corrida suspensa, o líder completou leaderLapsCompleted (regulatoryReferenceLap)
  const minimumLapsToBeClassified = calculateMinimumLapsToBeClassified(leaderLapsCompleted)

  // 11. Distribuir pontos exclusivamente para os pilotos classificados (>=90%)
  const pointsDistributed: Record<string, number> = {}
  const classification: SuspendedRaceDriverResult[] = orderedEntries.map((e, idx) => {
    const finalPosition = idx + 1
    const isDns = e.status === 'DNS'
    const classified = !isDns && e.lapsCompleted >= minimumLapsToBeClassified
    const classificationStatus: OfficialClassificationStatus = classified ? 'CLASSIFIED' : 'NC'

    let pts = 0

    if (
      pointsAwarded &&
      classified &&
      e.status === 'FINISHED' &&
      finalPosition <= pointsScale.length
    ) {
      pts = pointsScale[finalPosition - 1] || 0
      if (pts > 0) {
        pointsDistributed[e.driver.driverId] = pts
      }
    }

    return {
      position: finalPosition,
      driverId: e.driver.driverId,
      driverName: e.driver.driverName,
      driverShort: e.driver.driverShort,
      teamId: e.driver.teamId,
      teamName: e.driver.teamName,
      teamCode: e.driver.teamCode,
      teamColor: e.driver.teamColor,
      isPlayerTeam: e.driver.isPlayerTeam,
      startGridPosition: e.driver.startGridPos,
      status: e.status,
      classificationStatus,
      classified,
      lapsCompleted: e.lapsCompleted,
      totalAccumulatedTimeS: Math.round(e.timeS * 1000) / 1000,
      gapToLeaderS: Math.round(e.gapS * 1000) / 1000,
      points: pts,
      appliedPenaltyPositions: e.penaltyPositions > 0 ? e.penaltyPositions : undefined,
      appliedPenaltySeconds: e.penaltySeconds > 0 ? e.penaltySeconds : undefined,
      dnfReason: e.driver.dnfReason,
      dnfLap: e.driver.dnfLap,
    }
  })

  return {
    suspendedLap,
    regulatoryReferenceLap,
    totalScheduledLaps,
    leaderLapsCompleted,
    distanceCompletedPct,
    tier,
    pointsAwarded,
    pointsScale,
    minConsecutiveGreenLapsRequired: minConsecutiveGreenRequired,
    maxConsecutiveGreenLapsAchieved: maxConsecutiveGreen,
    hasMetMinGreenLaps,
    hasHistoricalGap,
    gapDescription,
    classification,
    pointsDistributed,
    rulesetVersion:
      ('version' in ruleset ? ruleset.version : ruleset.rulesetVersion) || '2026.1_PROVISIONAL',
    calculatedAt,
  }
}
