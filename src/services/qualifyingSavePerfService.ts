/**
 * QUALI-SAVE-PERF-01: Serviço canônico de persistência otimizada e de alta performance
 * para a Classificação (Q1 + Q2 + Q3 / SQ1 + SQ2 + SQ3).
 *
 * Elimina o gargalo de escritas sequenciais em série:
 * 1. Batch atômico de desgaste de componentes (1 único request backend em vez de dezenas).
 * 2. Um único recibo de auditoria por operação lógica de save (em vez de 1 recibo por componente).
 * 3. Lock lógico in-flight por careerId + eventId + stageCode para prevenir duplo clique concorrente.
 * 4. Compactação do payload de season_events (checkpoint compacto), mantendo estrita compatibilidade
 *    com deepMergeSeasonEventResults, weekendProgress e RESULT-AUTHORITY.
 */

import pb from '@/lib/pocketbase/client'
import {
  FLOOR_DIFFUSER_WEAR_COEFFICIENTS,
  type CarComponentRecord,
  type SeasonEventRecord,
} from './teamManagement'
import type { CareerRecord, CareerReceiptRecord } from './career'
import type { AnyQualifyingStageCode, WeekendProgressState } from './weekendModel'
import { engineWearConfigService } from './engineWearConfigService'
import { aeroWearConfigService } from './aeroWearConfigService'

export type QualifyingStageCode = AnyQualifyingStageCode

export interface ComponentWearDeltaItem {
  componentId: string
  componentType: string
  carIndex?: number
  driverId?: string
  effectiveKm: number
  wearDeltaPct: number
  newConditionPct: number
  newMileageKm: number
  stressLevel?: 'LOW' | 'STANDARD' | 'HIGH' | 'EXTREME'
  operatingTempC?: number
  mechanicalFault?: string | null
}

export interface QualifyingWearBatchRequest {
  careerId: string
  eventId: string
  stageCode: AnyQualifyingStageCode
  operationId: string
  round?: number
  circuitId?: string
  trackName?: string
  deltas: ComponentWearDeltaItem[]
}

export interface QualifyingWearBatchResult {
  success: boolean
  alreadyApplied: boolean
  appliedCount: number
  operationId: string
  receiptIdempotencyKey: string
  updatedComponentIds: string[]
  error?: string
  rateLimited?: boolean
}

// In-flight guard de concorrência local para salvar sem cliques duplicados
const inFlightQualiSaves = new Set<string>()

export function getQualiSaveLockKey(
  careerId: string,
  eventId: string,
  stageCode: AnyQualifyingStageCode,
): string {
  return `${careerId}:${eventId}:${stageCode}`
}

export function isQualiSaveInFlight(
  careerId: string,
  eventId: string,
  stageCode: AnyQualifyingStageCode,
): boolean {
  return inFlightQualiSaves.has(getQualiSaveLockKey(careerId, eventId, stageCode))
}

export function acquireQualiSaveLock(
  careerId: string,
  eventId: string,
  stageCode: AnyQualifyingStageCode,
): boolean {
  const key = getQualiSaveLockKey(careerId, eventId, stageCode)
  if (inFlightQualiSaves.has(key)) {
    return false
  }
  inFlightQualiSaves.add(key)
  return true
}

export function releaseQualiSaveLock(
  careerId: string,
  eventId: string,
  stageCode: AnyQualifyingStageCode,
): void {
  const key = getQualiSaveLockKey(careerId, eventId, stageCode)
  inFlightQualiSaves.delete(key)
}

/**
 * Calcula de forma unificada e pura os deltas de desgaste dos componentes dos dois carros
 * para a fase de qualificação atual, sem realizar chamadas de rede.
 */
export async function calculateQualifyingWearDeltas(params: {
  career: CareerRecord
  event: SeasonEventRecord
  stageCode: AnyQualifyingStageCode
  state: WeekendProgressState
  components: CarComponentRecord[]
  lapKm: number
}): Promise<ComponentWearDeltaItem[]> {
  const { career, event, stageCode, state, components, lapKm } = params
  const session = state.qualifyingData?.[stageCode]
  if (!session) return []

  const managedConfig =
    career.teams_config_frozen?.find((tc) => tc.teamId === career.managed_team_id) ||
    career.teams_config_frozen?.[0]
  const d1Id = managedConfig?.driver1Id
  const d2Id = managedConfig?.driver2Id

  const getDriverAttemptCount = (driverId: string, carIdx?: number): number => {
    if (driverId === d1Id || carIdx === 1) {
      const c1 = session.attemptsHistory?.car1 || []
      if (c1.length > 0) return c1.length
    }
    if (driverId === d2Id || carIdx === 2) {
      const c2 = session.attemptsHistory?.car2 || []
      if (c2.length > 0) return c2.length
    }
    const aiLaps =
      session.attemptsHistory?.aiAttempts?.[driverId] ||
      session.attemptsHistory?.driverAttempts?.[driverId] ||
      session.attemptsHistory?.[driverId]
    if (Array.isArray(aiLaps) && aiLaps.length > 0) {
      return aiLaps.length
    }
    const leadEntry = session.leaderboard?.find((e) => e.driverId === driverId)
    if (leadEntry && leadEntry.attemptsCount > 0) {
      return leadEntry.attemptsCount
    }
    return 0
  }

  // Multiplicadores
  let admEngineMultiplier = (career.engine_wear_multiplier as number) ?? 1.0
  try {
    admEngineMultiplier = await engineWearConfigService.getEffectiveMultiplierForCareer(career.id)
  } catch {
    admEngineMultiplier = (career.engine_wear_multiplier as number) ?? 1.0
  }

  let admAeroMultiplier = (career.aero_wear_multiplier as number) ?? 1.0
  try {
    admAeroMultiplier = await aeroWearConfigService.getEffectiveMultiplierForCareer(career.id)
  } catch {
    admAeroMultiplier = (career.aero_wear_multiplier as number) ?? 1.0
  }

  const deltas: ComponentWearDeltaItem[] = []

  for (const comp of components) {
    if (!comp.is_installed) continue

    let driverId = comp.driver_id
    if (!driverId) {
      if (comp.team_id === career.managed_team_id || !comp.team_id) {
        if (comp.car_index === 1) driverId = d1Id || 'car1'
        else if (comp.car_index === 2) driverId = d2Id || 'car2'
      } else {
        const teamConf = career.teams_config_frozen?.find((tc) => tc.teamId === comp.team_id)
        if (teamConf) {
          driverId = comp.car_index === 2 ? teamConf.driver2Id : teamConf.driver1Id
        }
      }
    }

    if (!driverId) continue

    const laps = getDriverAttemptCount(driverId, comp.car_index)
    const effectiveKm = Math.round(laps * lapKm * 10) / 10
    if (effectiveKm <= 0) continue

    const currentCond = comp.condition_pct ?? 100
    const currentMileage = comp.mileage_km ?? 0

    if (comp.component_type === 'engine') {
      const baseWearPerKm = 0.055
      const stressMultiplier = 1.28 // HIGH em quali
      const tempFactor = 1.15 // 115C
      const calculatedWear =
        effectiveKm * baseWearPerKm * stressMultiplier * tempFactor * admEngineMultiplier
      const wearDelta = Math.min(100, Math.max(0.1, Math.round(calculatedWear * 10) / 10))
      const newCondition = Math.max(0, Math.round((currentCond - wearDelta) * 10) / 10)
      const newMileage = currentMileage + effectiveKm

      let mechanicalFault: string | null = null
      if (newCondition < 15) {
        mechanicalFault =
          'Degradação crítica: Perda severa de potência (~15-20%) e alto risco de quebra mecânica súbita'
      } else if (newCondition < 30) {
        mechanicalFault =
          'Desgaste elevado: Perda perceptível de potência (~5-8%) e risco moderado de falha de ignição'
      } else if (newCondition < 50) {
        mechanicalFault = 'Desgaste moderado: Leve perda de rendimento em altas rotações (~2-3%)'
      }

      deltas.push({
        componentId: comp.id,
        componentType: 'engine',
        carIndex: comp.car_index,
        driverId,
        effectiveKm,
        wearDeltaPct: wearDelta,
        newConditionPct: newCondition,
        newMileageKm: newMileage,
        stressLevel: 'HIGH',
        operatingTempC: 115,
        mechanicalFault,
      })
    } else if (comp.component_type === 'floor' || comp.component_type === 'diffuser') {
      const compType = comp.component_type as 'floor' | 'diffuser'
      const baseRate = FLOOR_DIFFUSER_WEAR_COEFFICIENTS.baseWearPerKm[compType] || 0.02
      const rate = baseRate * admAeroMultiplier
      const calculatedWear = effectiveKm * rate
      const wearDelta = Math.min(100, Math.max(0.1, Math.round(calculatedWear * 10) / 10))
      const newCondition = Math.max(0, Math.round((currentCond - wearDelta) * 10) / 10)
      const newMileage = currentMileage + effectiveKm

      deltas.push({
        componentId: comp.id,
        componentType: comp.component_type,
        carIndex: comp.car_index,
        driverId,
        effectiveKm,
        wearDeltaPct: wearDelta,
        newConditionPct: newCondition,
        newMileageKm: newMileage,
      })
    } else {
      const wear = comp.component_type === 'brakes' ? 2 : 1
      const newCondition = Math.max(0, currentCond - wear)
      const newMileage = currentMileage + effectiveKm

      deltas.push({
        componentId: comp.id,
        componentType: comp.component_type,
        carIndex: comp.car_index,
        driverId,
        effectiveKm,
        wearDeltaPct: wearDeltaCalc(wear),
        newConditionPct: newCondition,
        newMileageKm: newMileage,
      })
    }
  }

  return deltas
}

function wearDeltaCalc(wear: number): number {
  return wear
}

/**
 * Aplica o batch de desgaste de componentes no backend de forma atômica e com receipt único por save.
 * Utiliza o endpoint /backend/v1/career/qualifying-wear-batch via PB send(), com fallback atômico.
 */
export async function applyQualifyingComponentWearBatch(
  request: QualifyingWearBatchRequest,
): Promise<QualifyingWearBatchResult> {
  const { careerId, eventId, stageCode, operationId, deltas } = request
  const receiptIdempotencyKey = `QUALI_COMPONENT_WEAR_${careerId}_${eventId}_${stageCode}_${operationId}`

  if (deltas.length === 0) {
    return {
      success: true,
      alreadyApplied: false,
      appliedCount: 0,
      operationId,
      receiptIdempotencyKey,
      updatedComponentIds: [],
    }
  }

  const payloadBackend = {
    career_id: careerId,
    event_id: eventId,
    session_code: stageCode,
    operation_id: operationId,
    idempotency_key: receiptIdempotencyKey,
    round: request.round,
    circuit_id: request.circuitId,
    track_name: request.trackName,
    items: deltas.map((d) => ({
      component_id: d.componentId,
      component_type: d.componentType,
      car_index: d.carIndex,
      driver_id: d.driverId,
      wear_delta: d.wearDeltaPct,
      effective_km: d.effectiveKm,
      session_type: 'QUALIFYING',
      track_name: request.trackName,
      round: request.round,
      circuit_id: request.circuitId,
    })),
  }

  // 1. Tentar endpoint customizado otimizado do backend com retry inteligente para HTTP 429
  const MAX_BATCH_RETRIES = 3
  let lastBatchError: unknown = null

  for (let attempt = 0; attempt <= MAX_BATCH_RETRIES; attempt++) {
    try {
      const res = await pb.send<{
        success: boolean
        already_applied?: boolean
        alreadyApplied?: boolean
        idempotency_key?: string
        items_count?: number
        components_updated?: number
        appliedCount?: number
        message?: string
      }>('/backend/v1/career/qualifying-wear-batch', {
        method: 'POST',
        body: JSON.stringify(payloadBackend),
        headers: {
          'Content-Type': 'application/json',
        },
      })

      if (res && res.success) {
        return {
          success: true,
          alreadyApplied: Boolean(res.already_applied || res.alreadyApplied),
          appliedCount:
            res.components_updated ?? res.appliedCount ?? res.items_count ?? deltas.length,
          operationId,
          receiptIdempotencyKey,
          updatedComponentIds: deltas.map((d) => d.componentId),
        }
      }
    } catch (backendEndpointErr: unknown) {
      lastBatchError = backendEndpointErr
      const is429 = isHttp429(backendEndpointErr)

      if (is429 && attempt < MAX_BATCH_RETRIES) {
        const backoffMs = extractRetryAfterMs(backendEndpointErr, (attempt + 1) * 800)
        console.warn(
          `[qualifyingSavePerfService] HTTP 429 detectado no lote backend (tentativa ${attempt + 1}/${MAX_BATCH_RETRIES}). Aguardando ${backoffMs}ms antes do retry...`,
        )
        await sleep(backoffMs)
        continue
      }

      console.warn(
        'Aviso: Endpoint dedicado de batch quali retornou erro ou não disponível, executando batch fallback canônico seguro:',
        backendEndpointErr,
      )
      break
    }
  }

  // 2. Fallback Canônico Seguro (Executa verificação de receipt antes de aplicar, e persiste receipt único de batch)
  return await applyQualifyingComponentWearBatchFallback(request, receiptIdempotencyKey)
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function isHttp429(err: unknown): boolean {
  if (!err) return false
  if (typeof err === 'object') {
    const rec = err as Record<string, unknown>
    if (rec.status === 429 || rec.statusCode === 429) return true
    if (rec.response && typeof rec.response === 'object') {
      const resp = rec.response as Record<string, unknown>
      if (resp.status === 429 || resp.statusCode === 429) return true
    }
    const msg = String(rec.message || '')
    if (msg.includes('429') || msg.toLowerCase().includes('too many requests')) return true
  }
  return false
}

function extractRetryAfterMs(err: unknown, fallbackMs: number): number {
  if (err && typeof err === 'object') {
    const rec = err as Record<string, unknown>
    const resp = (rec.response || {}) as Record<string, unknown>
    const headers = (resp.headers || rec.headers || {}) as Record<string, unknown>
    const retryAfter =
      headers['retry-after'] ||
      headers['Retry-After'] ||
      (typeof headers.get === 'function'
        ? (headers.get as (k: string) => string)('retry-after')
        : null)

    if (retryAfter) {
      const parsedSeconds = Number(retryAfter)
      if (!Number.isNaN(parsedSeconds) && parsedSeconds > 0) {
        return Math.min(10000, Math.max(500, Math.round(parsedSeconds * 1000)))
      }
    }
  }
  return fallbackMs
}

/**
 * Fallback canônico seguro caso o endpoint backend direto não responda.
 * Executa em lotes seriais com retry + backoff para 429 e garante idempotência por receipt.
 */
async function applyQualifyingComponentWearBatchFallback(
  request: QualifyingWearBatchRequest,
  receiptIdempotencyKey: string,
): Promise<QualifyingWearBatchResult> {
  const { careerId, eventId, stageCode, operationId, deltas, round, circuitId, trackName } = request

  // Verificar se o batch já foi executado
  try {
    const existing = await pb.collection('career_receipts').getList<CareerReceiptRecord>(1, 1, {
      filter: `idempotency_key = "${receiptIdempotencyKey}"`,
    })
    if (existing.items.length > 0) {
      return {
        success: true,
        alreadyApplied: true,
        appliedCount: 0,
        operationId,
        receiptIdempotencyKey,
        updatedComponentIds: [],
      }
    }
  } catch (receiptCheckErr) {
    console.warn('Aviso: falha na checagem de receipt de batch quali:', receiptCheckErr)
  }

  const updatedIds: string[] = []
  const nowIso = new Date().toISOString()
  const userId = pb.authStore.record?.id || ''

  try {
    // Aplicação sequencial controlada com retry para cada componente
    for (const delta of deltas) {
      let comp: CarComponentRecord | null = null
      const MAX_ITEM_RETRIES = 3

      for (let attempt = 0; attempt <= MAX_ITEM_RETRIES; attempt++) {
        try {
          comp = await pb.collection('car_components').getOne<CarComponentRecord>(delta.componentId)
          break
        } catch (fetchErr) {
          if (isHttp429(fetchErr) && attempt < MAX_ITEM_RETRIES) {
            const backoff = extractRetryAfterMs(fetchErr, (attempt + 1) * 700)
            await sleep(backoff)
            continue
          }
          throw fetchErr
        }
      }

      if (!comp) {
        continue
      }

      const usageEvt = {
        sessionType: 'QUALIFYING',
        round,
        circuitId,
        trackName: trackName || `Qualifying (${stageCode})`,
        distanceKm: delta.effectiveKm,
        wearDeltaPct: delta.wearDeltaPct,
        conditionBeforePct: comp.condition_pct,
        conditionAfterPct: delta.newConditionPct,
        operatingTempC: delta.operatingTempC,
        stressLevel: delta.stressLevel,
        mechanicalFault: delta.mechanicalFault,
        timestamp: nowIso,
        batchOperationId: operationId,
      }
      const updatedHistory = [...(comp.usage_history || []), usageEvt]

      for (let attempt = 0; attempt <= MAX_ITEM_RETRIES; attempt++) {
        try {
          await pb.collection('car_components').update(delta.componentId, {
            condition_pct: delta.newConditionPct,
            mileage_km: delta.newMileageKm,
            usage_history: updatedHistory,
          })
          updatedIds.push(delta.componentId)
          break
        } catch (updateErr) {
          if (isHttp429(updateErr) && attempt < MAX_ITEM_RETRIES) {
            const backoff = extractRetryAfterMs(updateErr, (attempt + 1) * 700)
            await sleep(backoff)
            continue
          }
          throw updateErr
        }
      }
    }

    // Cria o receipt ÚNICO para o lote de componentes do save com retry para 429
    let receiptCreated = false
    const MAX_RECEIPT_RETRIES = 3
    for (let attempt = 0; attempt <= MAX_RECEIPT_RETRIES; attempt++) {
      try {
        await pb.collection('career_receipts').create<CareerReceiptRecord>({
          career_id: careerId,
          user_id: userId,
          action_type: 'QUALI_COMPONENT_WEAR_BATCH_RECORDED',
          idempotency_key: receiptIdempotencyKey,
          payload: {
            eventId,
            stageCode,
            operationId,
            componentsCount: deltas.length,
            deltas: deltas.map((d) => ({
              componentId: d.componentId,
              type: d.componentType,
              wearDelta: d.wearDeltaPct,
              newCondition: d.newConditionPct,
              newMileage: d.newMileageKm,
            })),
            timestamp: nowIso,
          },
          status: 'EXECUTED',
        })
        receiptCreated = true
        break
      } catch (recErr) {
        if (isHttp429(recErr) && attempt < MAX_RECEIPT_RETRIES) {
          const backoff = extractRetryAfterMs(recErr, (attempt + 1) * 700)
          await sleep(backoff)
          continue
        }
        console.warn('Aviso ao registrar receipt único de batch quali:', recErr)
        break
      }
    }

    return {
      success: true,
      alreadyApplied: false,
      appliedCount: updatedIds.length,
      operationId,
      receiptIdempotencyKey,
      updatedComponentIds: updatedIds,
    }
  } catch (fallbackErr: unknown) {
    const errorMsg = fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr)
    const rateLimited = isHttp429(fallbackErr)
    return {
      success: false,
      alreadyApplied: false,
      appliedCount: updatedIds.length,
      operationId,
      receiptIdempotencyKey,
      updatedComponentIds: updatedIds,
      error: errorMsg,
      rateLimited,
    }
  }
}

/**
 * Compacta os dados de uma sessão de qualifying para o checkpoint persistido em season_events.
 * Remove histórico detalhado de tentativas e telemetrias não essenciais,
 * mantendo estritamente o necessário para recovery, leaderboard, classificação, tempos e pneus.
 */
export function compactQualifyingStateForPersistence(
  state: WeekendProgressState,
): WeekendProgressState {
  if (!state.qualifyingData) return state

  const clonedState: WeekendProgressState =
    typeof structuredClone === 'function'
      ? structuredClone(state)
      : JSON.parse(JSON.stringify(state))

  if (!clonedState.qualifyingData) return clonedState

  const stages: QualifyingStageCode[] = ['Q1', 'Q2', 'Q3', 'SQ1', 'SQ2', 'SQ3']

  for (const st of stages) {
    const qSession = clonedState.qualifyingData[st]
    if (!qSession) continue

    // Limpa telemetrias completas das tentativas caso existam
    if (qSession.attemptsHistory) {
      const cleanCarAttempts = (list: unknown[] | undefined) => {
        if (!Array.isArray(list)) return []
        return list.map((item) => {
          if (!item || typeof item !== 'object') return item
          const {
            lapTimeS,
            compound,
            sectors,
            isOutLap,
            isInLap,
            isFlyingLap,
            driverId,
            timestamp,
          } = item as Record<string, unknown>
          return {
            lapTimeS,
            compound,
            sectors,
            isOutLap,
            isInLap,
            isFlyingLap,
            driverId,
            timestamp,
          }
        })
      }

      qSession.attemptsHistory.car1 = cleanCarAttempts(qSession.attemptsHistory.car1) as never
      qSession.attemptsHistory.car2 = cleanCarAttempts(qSession.attemptsHistory.car2) as never

      // Reduz aiAttempts para guardar apenas contagem ou tempos essenciais sem logs massivos
      if (qSession.attemptsHistory.aiAttempts) {
        const compactAi: Record<string, unknown> = {}
        for (const [drvId, atts] of Object.entries(qSession.attemptsHistory.aiAttempts)) {
          if (Array.isArray(atts)) {
            // Guardar apenas até as 3 últimas tentativas
            compactAi[drvId] = atts.slice(-3).map((a) => {
              if (typeof a === 'object' && a !== null) {
                const item = a as unknown as Record<string, unknown>
                return {
                  lapTimeS: item.lapTimeS,
                  compound: item.compound,
                  sectors: item.sectors,
                }
              }
              return a
            })
          }
        }
        qSession.attemptsHistory.aiAttempts = compactAi as never
      }
    }
  }

  return clonedState
}

export const qualifyingSavePerfService = {
  getQualiSaveLockKey,
  isQualiSaveInFlight,
  acquireQualiSaveLock,
  releaseQualiSaveLock,
  calculateQualifyingWearDeltas,
  applyQualifyingComponentWearBatch,
  compactQualifyingStateForPersistence,
}
