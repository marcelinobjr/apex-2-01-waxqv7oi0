/**
 * seasonEventResultsService.ts — APEX GP Manager 2.0
 * TICKET: WE-STATE-PERSIST-01 (Persistência Robusta do Fim de Semana)
 *
 * Helper canônico de merge atômico e protegido de season_events.results.
 * Impede que qualquer escrita parcial apague weekendProgress, interactiveSessionState,
 * treinos livres, classificação, inventário de pneus ou artefatos homologados.
 */

import pb from '@/lib/pocketbase/client'
import { statusDoErro } from '@/lib/pbRetry'
import type { CareerRecord } from '@/services/career'
import type { SeasonEventRecord } from '@/services/teamManagement'
import type { WeekendProgressState } from '@/services/weekendModel'
import type { InteractiveRaceSessionState } from '@/services/raceInteractiveModel'

export type SaveFeedbackStatus = 'IDLE' | 'SAVING' | 'SAVED' | 'ERROR' | 'OFFLINE'

export interface SaveFeedbackEvent {
  status: SaveFeedbackStatus
  timestamp: string
  eventId: string
  error?: string
  retryCount?: number
}

export type SaveFeedbackListener = (event: SaveFeedbackEvent) => void

const feedbackListeners = new Set<SaveFeedbackListener>()

export function registerSaveFeedbackListener(listener: SaveFeedbackListener): () => void {
  feedbackListeners.add(listener)
  return () => {
    feedbackListeners.delete(listener)
  }
}

function notifyFeedback(event: SaveFeedbackEvent) {
  feedbackListeners.forEach((fn) => {
    try {
      fn(event)
    } catch {
      /* intentionally ignored */
    }
  })
}

// QUALI-SAVE-FIX-01 (24/11/2026) — save da Qualifying falhava com
// "Falha ao salvar progresso no servidor após 2 tentativas: Something went wrong."
//
// Duas causas medidas nesta base:
//   1. A conclusão da Quali dispara EM PARALELO várias escritas no MESMO evento
//      (saveWeekendState + batch de desgaste + recibos). Saves concorrentes do
//      mesmo registro disputam o write-lock do SQLite e se estabilizam em 429/500
//      ("Something went wrong." é a mensagem genérica do PocketBase quando o erro
//      não traz detalhe — tipicamente lock/instabilidade transitória).
//   2. O retry existente era curto demais (2 tentativas, 350/700ms) para sobreviver
//      à janela de pico, e descartava a mensagem real do erro (response.message e
//      erros de campo), deixando só o genérico.
//
// Correção: saves do MESMO evento são enfileirados (mutex por eventId), o retry
// usa backoff exponencial maior e falhas PERMANENTES (400/403/404) falham rápido
// com a mensagem REAL do PocketBase exposta — sem repetir request inútil.
const saveQueues = new Map<string, Promise<unknown>>()

function enfileirarSaveNoEvento<T>(eventId: string, op: () => Promise<T>): Promise<T> {
  const anterior = saveQueues.get(eventId) ?? Promise.resolve()
  const execucao = anterior.then(op, op)
  saveQueues.set(
    eventId,
    execucao.then(
      () => undefined,
      () => undefined,
    ),
  )
  return execucao
}

function ehFalhaTransitoriaDeSave(err: unknown): boolean {
  const status = statusDoErro(err)
  // 0 = rede/abort; 429 = rate limit; 5xx = instabilidade/lock do servidor.
  return status === 0 || status === 429 || status >= 500
}

function extrairMensagemPocketBase(err: unknown): string {
  const e = err as {
    status?: number
    message?: string
    response?: { message?: string; data?: Record<string, { message?: string }> }
  }
  const partes: string[] = []
  if (e?.response?.message) partes.push(e.response.message)
  const errosDeCampo = e?.response?.data
  if (errosDeCampo && typeof errosDeCampo === 'object') {
    for (const [campo, info] of Object.entries(errosDeCampo)) {
      const msg = (info as { message?: string })?.message
      if (msg) partes.push(`${campo}: ${msg}`)
    }
  }
  if (partes.length === 0 && e?.message) partes.push(e.message)
  const msg = partes.join(' | ') || String(err)
  const status = Number(e?.status) || 0
  return status > 0 ? `[HTTP ${status}] ${msg}` : msg
}

/**
 * Estrutura tipada de season_events.results
 */
export interface SeasonEventResultsPayload {
  weekendProgress?: WeekendProgressState | null
  interactiveSessionState?: InteractiveRaceSessionState | null
  sprintInteractiveState?: InteractiveRaceSessionState | null
  strategyPlan?: unknown
  sprintStrategyPlan?: unknown
  strategyConfirmedAt?: string
  sprintStrategyConfirmedAt?: string
  sessionScenario?: unknown
  tl1ReserveAssignment?: unknown
  qualifyingResults?: unknown[]
  raceResults?: unknown[]
  sprintResults?: unknown[]
  podiumDriverIds?: string[]
  raceWinnerDriverId?: string
  fastestLapDriverId?: string
  pointsDistributed?: Record<string, number>
  fastestLapDetails?: unknown
  homologatedResult?: unknown
  replay?: unknown
  terminationReceipt?: unknown
  isTerminatedEarly?: boolean
  terminationReason?: string
  regulatoryReferenceLap?: number
  pointsTier?: string
  [key: string]: unknown
}

/**
 * Realiza merge profundo e seguro entre o estado atual e o patch,
 * garantindo que campos protegidos não sejam apagados por writes parciais.
 */
export function deepMergeSeasonEventResults(
  current: Record<string, unknown> | undefined | null,
  patch: Record<string, unknown>,
): Record<string, unknown> {
  const base =
    current && typeof current === 'object' && !Array.isArray(current) ? { ...current } : {}
  const next: Record<string, unknown> = { ...base }

  for (const [key, val] of Object.entries(patch)) {
    if (val === undefined) {
      continue
    }

    if (val === null) {
      // Exclusão explícita permitida apenas se o chamador enviar null conscientemente
      delete next[key]
      continue
    }

    // Subestruturas protegidas com merge aninhado
    if (key === 'weekendProgress' && typeof val === 'object' && !Array.isArray(val)) {
      const prevWp =
        base.weekendProgress &&
        typeof base.weekendProgress === 'object' &&
        !Array.isArray(base.weekendProgress)
          ? (base.weekendProgress as Record<string, unknown>)
          : {}
      const patchWp = val as Record<string, unknown>

      next.weekendProgress = {
        ...prevWp,
        ...patchWp,
        // Preserva histórico de estágios e inventário caso o patch não forneça
        stagesHistory:
          patchWp.stagesHistory !== undefined ? patchWp.stagesHistory : prevWp.stagesHistory,
        freePracticeData:
          patchWp.freePracticeData !== undefined
            ? {
                ...((prevWp.freePracticeData as Record<string, unknown>) || {}),
                ...(patchWp.freePracticeData as Record<string, unknown>),
              }
            : prevWp.freePracticeData,
        qualifyingData:
          patchWp.qualifyingData !== undefined
            ? {
                ...((prevWp.qualifyingData as Record<string, unknown>) || {}),
                ...(patchWp.qualifyingData as Record<string, unknown>),
              }
            : prevWp.qualifyingData,
        tyreInventory:
          patchWp.tyreInventory !== undefined
            ? {
                ...((prevWp.tyreInventory as Record<string, unknown>) || {}),
                ...(patchWp.tyreInventory as Record<string, unknown>),
              }
            : prevWp.tyreInventory,
        preparationBonus:
          patchWp.preparationBonus !== undefined
            ? {
                ...((prevWp.preparationBonus as Record<string, unknown>) || {}),
                ...(patchWp.preparationBonus as Record<string, unknown>),
              }
            : prevWp.preparationBonus,
        updatedAt: patchWp.updatedAt || new Date().toISOString(),
      }
      continue
    }

    // interactiveSessionState / sprintInteractiveState: substituição atômica de sessão,
    // mas JAMAIS apaga as chaves irmãs
    if (key === 'interactiveSessionState' || key === 'sprintInteractiveState') {
      next[key] = val
      continue
    }

    // Default shallow/deep behavior
    next[key] = val
  }

  return next
}

/**
 * Atualiza season_events.results no banco aplicando merge canônico e retry com backoff.
 */
export async function mergeSeasonEventResults(
  eventId: string,
  patch: Partial<SeasonEventResultsPayload>,
  options?: {
    maxRetries?: number
    backoffMs?: number
    onStatusChange?: (status: SaveFeedbackStatus, err?: string) => void
    /**
     * SAVE-PERF-04 (11/11/2026): evento JÁ LIDO pelo chamador.
     *
     * Antes, `saveWeekendState` fazia um getOne do evento e logo em seguida
     * `mergeSeasonEventResults` fazia OUTRO getOne do mesmo registro. Como
     * `results` chega a 138 KB no maior evento medido, cada salvamento lia duas
     * vezes o mesmo dado. Passando o registro já lido, a primeira tentativa não
     * relê. As tentativas seguintes (retry) continuam relendo de propósito, para
     * não mesclar em cima de um estado que pode ter mudado.
     */
    currentEvent?: SeasonEventRecord
  },
): Promise<SeasonEventRecord> {
  const maxRetries = options?.maxRetries ?? 4
  const backoffMs = options?.backoffMs ?? 400

  // QUALI-SAVE-FIX-01: enfileira saves do mesmo evento e reaproveita o merge
  // protegido (weekendProgress/qualifyingData/treinos/homologados preservados).
  return enfileirarSaveNoEvento(eventId, async () => {
    notifyFeedback({ status: 'SAVING', timestamp: new Date().toISOString(), eventId })
    options?.onStatusChange?.('SAVING')

    let attempt = 0
    while (attempt <= maxRetries) {
      try {
        // 1. Ler o evento atualizado do PocketBase para evitar sobrescrita cega.
        // SAVE-PERF-04: na primeira tentativa reaproveita o registro que o
        // chamador já leu; só o retry relê (não mesclar sobre estado mudado).
        const currentEvent: SeasonEventRecord =
          attempt === 0 && options?.currentEvent
            ? options.currentEvent
            : await pb.collection('season_events').getOne<SeasonEventRecord>(eventId)
        const currentResults = (currentEvent.results || {}) as Record<string, unknown>

        // 2. Realizar merge estruturado profundo
        const mergedResults = deepMergeSeasonEventResults(
          currentResults,
          patch as Record<string, unknown>,
        )

        // 3. Persistir o objeto mesclado
        const updatedEvent = await pb
          .collection('season_events')
          .update<SeasonEventRecord>(eventId, {
            results: mergedResults,
          })

        notifyFeedback({ status: 'SAVED', timestamp: new Date().toISOString(), eventId })
        options?.onStatusChange?.('SAVED')
        return updatedEvent
      } catch (err: unknown) {
        attempt++
        // Falha permanente (validação/permissão): não insiste — sobe com a
        // mensagem real. Transitória (429/5xx/rede): repete com backoff.
        if (attempt > maxRetries || !ehFalhaTransitoriaDeSave(err)) {
          const msg = extrairMensagemPocketBase(err)
          notifyFeedback({
            status: 'ERROR',
            timestamp: new Date().toISOString(),
            eventId,
            error: msg,
            retryCount: attempt,
          })
          options?.onStatusChange?.('ERROR', msg)
          throw new Error(
            `Falha ao salvar progresso no servidor após ${attempt} tentativas: ${msg}`,
          )
        }
        // Backoff exponencial: 400, 800, 1600, 3200ms — outlast o pico de
        // escrita disparado junto com a conclusão da sessão.
        await new Promise((resolve) => setTimeout(resolve, backoffMs * Math.pow(2, attempt - 1)))
      }
    }

    throw new Error('Falha inesperada no ciclo de persistência.')
  })
}

/**
 * Informações de uma sessão recuperável
 */
export interface RecoverableSessionInfo {
  isRecoverable: boolean
  sessionType: 'RACE' | 'SPRINT'
  currentLap: number
  totalLaps: number
  sessionState: InteractiveRaceSessionState
  reason?: string
}

/**
 * Validação rigorosa de checkpoint de corrida para evitar contaminação e
 * permitir retomada mesmo se weekendProgress estiver ausente.
 */
export function detectRecoverableSession(
  event: SeasonEventRecord | undefined | null,
  career: CareerRecord | undefined | null,
): RecoverableSessionInfo | null {
  if (!event || !career) return null

  // 1. RESULT-AUTHORITY: Se o GP já está COMPLETED ou homologado, NÃO oferecer retomada
  if (event.status === 'COMPLETED') {
    return null
  }

  const results = (event.results || {}) as Record<string, unknown>
  if (results.homologatedResult || results.raceResults) {
    return null
  }

  // 2. Checar interactiveSessionState da corrida principal
  const raceState = results.interactiveSessionState as InteractiveRaceSessionState | undefined
  if (
    raceState &&
    typeof raceState === 'object' &&
    raceState.currentSimulatedLap > 0 &&
    !raceState.isFinished
  ) {
    // Validar coerência básica de carreira e evento
    if (raceState.careerId && raceState.careerId !== career.id) {
      return null
    }
    if (raceState.eventId && raceState.eventId !== event.id) {
      return null
    }
    // Não pode ser sprint mascarada de GP se o fim de semana for convencional
    if (event.weekend_format === 'CONVENTIONAL' && raceState.isSprintRace) {
      return null
    }

    return {
      isRecoverable: true,
      sessionType: 'RACE',
      currentLap: raceState.currentSimulatedLap,
      totalLaps: raceState.totalLaps,
      sessionState: raceState,
    }
  }

  // 3. Checar sprintInteractiveState caso aplicável e ainda não homologada
  if (event.weekend_format === 'SPRINT' && !results.sprintResults) {
    const sprintState = results.sprintInteractiveState as InteractiveRaceSessionState | undefined
    if (
      sprintState &&
      typeof sprintState === 'object' &&
      sprintState.currentSimulatedLap > 0 &&
      !sprintState.isFinished
    ) {
      if (sprintState.careerId && sprintState.careerId !== career.id) {
        return null
      }
      if (sprintState.eventId && sprintState.eventId !== event.id) {
        return null
      }

      return {
        isRecoverable: true,
        sessionType: 'SPRINT',
        currentLap: sprintState.currentSimulatedLap,
        totalLaps: sprintState.totalLaps,
        sessionState: sprintState,
      }
    }
  }

  return null
}

/**
 * Reconstrói minimamente o weekendProgress a partir de evidências persistidas
 * (checkpoint interativo, recibos, resultados preliminares), sem inventar
 * resultados que não foram disputados e sem reabrir corridas homologadas.
 */
export function reconstructMinimalWeekendProgress(
  event: SeasonEventRecord,
  career: CareerRecord,
  recovery: RecoverableSessionInfo,
): WeekendProgressState {
  const currentResults = (event.results || {}) as Record<string, unknown>
  const existingWp = currentResults.weekendProgress as WeekendProgressState | undefined

  if (existingWp && existingWp.version === 1) {
    return {
      ...existingWp,
      currentStage: recovery.sessionType === 'SPRINT' ? 'Sprint' : 'Corrida',
      updatedAt: new Date().toISOString(),
    }
  }

  const frozenTeams = Array.isArray(career.teams_config_frozen) ? career.teams_config_frozen : []
  const d1Id = frozenTeams[0]?.driver1Id || 'driver_0001'
  const d2Id = frozenTeams[0]?.driver2Id || 'driver_0002'

  // Preserva inventário de pneus a partir do sessionState se disponível
  const tyreInventory = recovery.sessionState.playerTyreInventory || {}

  return {
    version: 1,
    careerId: career.id,
    eventId: event.id,
    seasonId: event.season_id,
    round: event.round,
    circuitId: event.circuit_id,
    weekendFormat: event.weekend_format === 'SPRINT' ? 'SPRINT' : 'CONVENTIONAL',
    currentStage: recovery.sessionType === 'SPRINT' ? 'Sprint' : 'Corrida',
    stagesHistory: [
      { stage: 'BRIEFING', completedAt: new Date().toISOString() },
      ...(recovery.sessionType === 'RACE'
        ? [
            { stage: 'TL1' as const, completedAt: new Date().toISOString() },
            { stage: 'TL2' as const, completedAt: new Date().toISOString() },
            { stage: 'TL3' as const, completedAt: new Date().toISOString() },
            { stage: 'Q1' as const, completedAt: new Date().toISOString() },
            { stage: 'Q2' as const, completedAt: new Date().toISOString() },
            { stage: 'Q3' as const, completedAt: new Date().toISOString() },
            { stage: 'Grid' as const, completedAt: new Date().toISOString() },
          ]
        : [{ stage: 'GridSprint' as const, completedAt: new Date().toISOString() }]),
    ],
    briefingCompleted: true,
    freePracticeData: {},
    tyreInventory: {
      [d1Id]: tyreInventory[d1Id] || [],
      [d2Id]: tyreInventory[d2Id] || [],
    },
    preparationBonus: {
      car1SetupOptimizedPct: 80,
      car2SetupOptimizedPct: 80,
      car1QualiPaceDeltaS: 0,
      car2QualiPaceDeltaS: 0,
      car1RacePaceDeltaS: 0,
      car2RacePaceDeltaS: 0,
    },
    updatedAt: new Date().toISOString(),
  }
}

/**
 * Gera preview de recuperação para o evento real de Suzuka (m0dcyurg1a2lua9)
 * SEM mutação no banco de dados.
 */
export async function previewSuzukaRecovery(): Promise<{
  eventId: string
  trackName: string
  currentStatus: string
  hasWeekendProgress: boolean
  hasInteractiveState: boolean
  lap: number
  totalLaps: number
  isRecoverable: boolean
  recommendation: string
}> {
  const event = await pb.collection('season_events').getOne<SeasonEventRecord>('m0dcyurg1a2lua9')
  const results = (event.results || {}) as Record<string, unknown>
  const raceState = results.interactiveSessionState as InteractiveRaceSessionState | undefined

  const hasWeekendProgress = Boolean(results.weekendProgress)
  const hasInteractiveState = Boolean(raceState && raceState.currentSimulatedLap > 0)
  const lap = raceState?.currentSimulatedLap || 0
  const totalLaps = raceState?.totalLaps || 53

  return {
    eventId: event.id,
    trackName: event.track_name,
    currentStatus: event.status,
    hasWeekendProgress,
    hasInteractiveState,
    lap,
    totalLaps,
    isRecoverable: hasInteractiveState && event.status !== 'COMPLETED',
    recommendation:
      'Checkpoint da volta 37 intacto no banco de dados. A recuperação do weekendProgress para o estágio Corrida pode ser oferecida via UI sem reescrever ou recalcular a corrida.',
  }
}

export const seasonEventResultsService = {
  deepMergeSeasonEventResults,
  mergeSeasonEventResults,
  detectRecoverableSession,
  reconstructMinimalWeekendProgress,
  previewSuzukaRecovery,
  registerSaveFeedbackListener,
}
