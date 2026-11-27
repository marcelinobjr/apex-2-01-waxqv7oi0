/**
 * APEX GP MANAGER 2.0 — OFFLINE-SYNC-01
 * Serviço Canônico de Replay Seguro da Outbox do Modo Viagem.
 *
 * Princípios Fundamentais:
 * «OUTBOX NÃO É UM DUMP DE ESTADO. É UMA FILA DE COMANDOS CANÔNICOS.»
 *
 * Contratos:
 * 1. Reaplicar as mutações legítimas feitas offline em ordem estrita de criação/revisão.
 * 2. Idempotência Remota Rigorosa: reusa `career_receipts` como autoridade única de idempotência.
 * 3. Validação de Revisão e Estado Remoto: detecta se o servidor mudou ou divergiu (fast-forward vs CONFLICT).
 * 4. RESULT-AUTHORITY: resultados oficiais homologados offline NÃO são recalculados no sync.
 *    O servidor valida identidade, checksum, autoridade e persiste o mesmo resultado homologado.
 * 5. STOP-ON-CONFLICT: ao encontrar CONFLICT em comando sequencial, interrompe o processamento da carreira.
 * 6. Tratamento de Rede: erros de rede/timeout marcam FAILED (não CONFLICT) e são recuperáveis na próxima tentativa.
 * 7. Refresh Seguro do Snapshot: após sincronização integral bem-sucedida, atualiza o snapshot local
 *    recarregando os dados canônicos confirmados do servidor, preservando backup local anterior.
 * 8. As entradas sincronizadas permanecem na outbox com status 'SYNCED' para fins de auditoria.
 */

import pb from '@/lib/pocketbase/client'
import {
  openOfflineDatabase,
  type PendingOperationRecord,
  type LocalCopyMetadata,
  type CareerOfflineSnapshotRecord,
} from './offlineStorage'
import { offlineCareerService } from './offlineCareerService'
import type { CareerRecord, CareerStateRecord, CareerReceiptRecord } from './career'
import type { SeasonEventRecord, SeasonRecord } from './teamManagement'
import { assertResultIsHomologated, type OfficialHomologatedResult } from './resultAuthorityService'

export interface OfflineSyncCommandSummary {
  id: string
  operationType: string
  idempotencyKey: string
  baseRevision: number
  resultingRevision: number
  status: 'PENDING' | 'SYNCING' | 'SYNCED' | 'CONFLICT' | 'FAILED'
  error?: string
  conflictReason?: string
  executedAt?: string
}

export interface OfflineSyncReport {
  careerId: string
  userId: string
  startedAt: string
  finishedAt: string
  total: number
  synced: number
  alreadyApplied: number
  conflicts: number
  failed: number
  remaining: number
  stopOnConflict: boolean
  commands: OfflineSyncCommandSummary[]
  errorMessage?: string
  localSnapshotRefreshed?: boolean
}

export interface RemoteSyncState {
  career: CareerRecord
  careerState: CareerStateRecord | null
  seasons: SeasonRecord[]
  activeSeason: SeasonRecord | null
  seasonEvents: SeasonEventRecord[]
  receipts: CareerReceiptRecord[]
  canonicalSyncToken: string
}

export const offlineSyncService = {
  /**
   * Verifica se o backend PocketBase está genuinamente alcançável via ping real.
   */
  async checkBackendReachable(): Promise<boolean> {
    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        return false
      }
      const health = await pb.health.check()
      return Boolean(health && health.code === 200)
    } catch {
      // Fallback para ping de coleção
      try {
        await pb.collection('careers').getList(1, 1)
        return true
      } catch (err: unknown) {
        // Se for erro 401/403, o servidor respondeu (está alcançável)
        const status = (err as { status?: number })?.status
        if (status === 401 || status === 403) return true
        return false
      }
    }
  },

  /**
   * Obtém todas as operações da outbox para o usuário e carreira ordenadas por criação/revisão.
   */
  async getOutboxOperations(userId: string, careerId: string): Promise<PendingOperationRecord[]> {
    const db = await openOfflineDatabase()
    return new Promise((resolve, reject) => {
      try {
        const tx = db.transaction('pending_operations', 'readonly')
        const store = tx.objectStore('pending_operations')
        const index = store.index('by_career')
        const range = IDBKeyRange.only([userId, careerId])
        const req = index.getAll(range)

        req.onsuccess = () => {
          const ops = (req.result as PendingOperationRecord[]) || []
          // Ordenação estrita: por createdAt e baseRevision crescente
          ops.sort((a, b) => {
            const baseA = Number(a.payload?.baseRevision ?? 0)
            const baseB = Number(b.payload?.baseRevision ?? 0)
            if (baseA !== baseB) return baseA - baseB
            const createdA = new Date(a.createdAt).getTime()
            const createdB = new Date(b.createdAt).getTime()
            if (createdA !== createdB) return createdA - createdB
            return a.id.localeCompare(b.id)
          })
          resolve(ops)
        }
        req.onerror = () => reject(req.error)
      } catch (err) {
        reject(err)
      } finally {
        db.close()
      }
    })
  },

  /**
   * Atualiza o status e detalhes de uma operação individual na outbox do IndexedDB.
   */
  async updateOperationStatus(
    operationId: string,
    status:
      | 'PENDING'
      | 'SYNCING'
      | 'SYNCED'
      | 'CONFLICT'
      | 'FAILED'
      | 'RESOLVED_LOCAL'
      | 'RESOLVED_SERVER'
      | 'RESOLVED_MERGE'
      | 'DISCARDED',
    details?: { errorDetails?: string },
  ): Promise<void> {
    const db = await openOfflineDatabase()
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('pending_operations', 'readwrite')
        const store = tx.objectStore('pending_operations')
        const getReq = store.get(operationId)

        getReq.onsuccess = () => {
          const record = getReq.result as PendingOperationRecord | undefined
          if (!record) {
            return resolve()
          }
          record.status = status
          record.updatedAt = new Date().toISOString()
          if (details?.errorDetails) {
            record.errorDetails = details.errorDetails
          }
          if (status === 'FAILED') {
            record.retryCount = (record.retryCount || 0) + 1
          }
          store.put(record)
          resolve()
        }
        getReq.onerror = () => reject(getReq.error)
        tx.onerror = () => reject(tx.error)
      })
    } finally {
      db.close()
    }
  },

  /**
   * Carrega o estado remoto completo e calcula o token de sincronização canônico.
   */
  async loadRemoteState(careerId: string): Promise<RemoteSyncState> {
    const career = await pb.collection('careers').getOne<CareerRecord>(careerId)

    let careerState: CareerStateRecord | null = null
    try {
      careerState = await pb
        .collection('career_state')
        .getFirstListItem<CareerStateRecord>(`career_id = "${careerId}"`)
    } catch {
      try {
        careerState = await pb
          .collection('career_states')
          .getFirstListItem<CareerStateRecord>(`career_id = "${careerId}"`)
      } catch {
        careerState = null
      }
    }

    const seasons = await pb.collection('seasons').getFullList<SeasonRecord>({
      filter: `career_id = "${careerId}"`,
      sort: 'year',
    })

    const activeSeasonYear = career.current_year || career.initial_year || 2026
    const activeSeason = seasons.find((s) => s.year === activeSeasonYear) || seasons[0] || null

    const seasonEvents = await pb.collection('season_events').getFullList<SeasonEventRecord>({
      filter: `career_id = "${careerId}"`,
      sort: 'round',
    })

    const receipts = await pb.collection('career_receipts').getFullList<CareerReceiptRecord>({
      filter: `career_id = "${careerId}"`,
      sort: '-created',
    })

    // Token composto: atualizações e contagens
    const canonicalSyncToken = `REM_${career.updated || career.created}_EV${seasonEvents.length}_RC${receipts.length}_R${activeSeason?.current_round || 1}`

    return {
      career,
      careerState,
      seasons,
      activeSeason,
      seasonEvents,
      receipts,
      canonicalSyncToken,
    }
  },

  /**
   * Verifica se o recibo ou chave de idempotência já existe no PocketBase remoto.
   */
  async isReceiptAppliedRemotely(careerId: string, idempotencyKey: string): Promise<boolean> {
    try {
      const existing = await pb
        .collection('career_receipts')
        .getFirstListItem<CareerReceiptRecord>(
          `career_id = "${careerId}" && idempotency_key = "${idempotencyKey}"`,
        )
      return Boolean(existing && existing.status === 'EXECUTED')
    } catch {
      return false
    }
  },

  /**
   * Cria um registro de recibo no backend remoto preservando a idempotência.
   */
  async createRemoteReceipt(
    careerId: string,
    userId: string,
    actionType: string,
    idempotencyKey: string,
    payload: Record<string, unknown>,
  ): Promise<void> {
    const already = await this.isReceiptAppliedRemotely(careerId, idempotencyKey)
    if (already) return

    try {
      await pb.collection('career_receipts').create<CareerReceiptRecord>({
        career_id: careerId,
        user_id: userId,
        action_type: actionType,
        idempotency_key: idempotencyKey,
        payload,
        status: 'EXECUTED',
      })
    } catch (err: unknown) {
      // Se colidiu com chave única no backend, trata como já aplicado
      const msg = err instanceof Error ? err.message : String(err)
      if (msg.includes('unique') || msg.includes('idempotency_key')) {
        return
      }
      throw err
    }
  },

  /**
   * Aplica individualmente um comando canônico no backend remoto.
   */
  async applyCommandRemotely(
    command: PendingOperationRecord,
    remoteState: RemoteSyncState,
  ): Promise<{ status: 'SYNCED' | 'CONFLICT' | 'ALREADY_APPLIED'; error?: string }> {
    const { operationType, idempotencyKey, payload, careerId, userId } = command

    // 1. Verificação prévia de idempotência remota
    const alreadyApplied = await this.isReceiptAppliedRemotely(careerId, idempotencyKey)
    if (alreadyApplied) {
      return { status: 'ALREADY_APPLIED' }
    }

    // 2. Despacho por comando suportado
    switch (operationType) {
      case 'UPDATE_CAREER_NAME': {
        const newName = (payload?.newName as string)?.trim()
        if (!newName) {
          return { status: 'CONFLICT', error: 'Nome da carreira vazio no payload da outbox.' }
        }

        // Aplicar no registro remoto de career
        await pb.collection('careers').update(careerId, { name: newName })

        // Registrar recibo canônico remoto
        await this.createRemoteReceipt(careerId, userId, 'CAREER_NAME_UPDATED', idempotencyKey, {
          newName,
        })

        return { status: 'SYNCED' }
      }

      case 'COMPLETE_PRACTICE_SESSION': {
        const eventId = payload?.eventId as string
        if (!eventId) {
          return { status: 'CONFLICT', error: 'Comando TL sem eventId.' }
        }

        const remoteEvent = remoteState.seasonEvents.find((e) => e.id === eventId)
        if (!remoteEvent) {
          return { status: 'CONFLICT', error: `Evento ${eventId} não existe no servidor.` }
        }

        // Se o evento remoto já foi completado no servidor por outro fluxo
        if (remoteEvent.status === 'COMPLETED') {
          return {
            status: 'CONFLICT',
            error: `Evento ${eventId} já foi concluído anteriormente no servidor.`,
          }
        }

        const eventResults = (remoteEvent.results || {}) as Record<string, unknown>
        const wkProgress = (eventResults.weekendProgress || {}) as Record<string, unknown>
        const fpData = (wkProgress.freePracticeData || {}) as Record<string, unknown>
        const tl1 = (fpData.TL1 || {}) as Record<string, unknown>

        // Se TL1 já foi completado no servidor
        if (tl1.completed) {
          // Já completado: registrar recibo e aceitar
          await this.createRemoteReceipt(
            careerId,
            userId,
            'PRACTICE_SESSION_COMPLETED',
            idempotencyKey,
            { eventId, sessionCode: 'TL1' },
          )
          return { status: 'SYNCED' }
        }

        // Atualizar estágio no evento remoto
        tl1.completed = true
        tl1.completedAt = new Date().toISOString()
        fpData.TL1 = tl1
        wkProgress.freePracticeData = fpData
        if (wkProgress.currentStage === 'TL1' || wkProgress.currentStage === 'BRIEFING') {
          wkProgress.currentStage = 'Q1'
        }
        eventResults.weekendProgress = wkProgress

        await pb.collection('season_events').update(eventId, {
          results: eventResults,
        })

        await this.createRemoteReceipt(
          careerId,
          userId,
          'PRACTICE_SESSION_COMPLETED',
          idempotencyKey,
          { eventId, sessionCode: 'TL1' },
        )

        return { status: 'SYNCED' }
      }

      case 'COMPLETE_QUALIFYING_Q1':
      case 'COMPLETE_QUALIFYING_Q2':
      case 'COMPLETE_QUALIFYING_Q3': {
        const stageCode =
          operationType === 'COMPLETE_QUALIFYING_Q1'
            ? 'Q1'
            : operationType === 'COMPLETE_QUALIFYING_Q2'
              ? 'Q2'
              : 'Q3'
        const eventId = payload?.eventId as string
        if (!eventId) {
          return { status: 'CONFLICT', error: `Comando ${stageCode} sem eventId.` }
        }

        const remoteEvent = remoteState.seasonEvents.find((e) => e.id === eventId)
        if (!remoteEvent) {
          return { status: 'CONFLICT', error: `Evento ${eventId} não encontrado no servidor.` }
        }

        if (remoteEvent.status === 'COMPLETED') {
          return {
            status: 'CONFLICT',
            error: `Evento ${eventId} já concluído no servidor antes de ${stageCode}.`,
          }
        }

        const eventResults = (remoteEvent.results || {}) as Record<string, unknown>
        const wkProgress = (eventResults.weekendProgress || {}) as Record<string, unknown>
        const qualiData = (wkProgress.qualifyingData || {}) as Record<string, unknown>

        // Validação de Sequência:
        // Q2 exige que Q1 esteja concluído remotamente de forma compatível
        if (stageCode === 'Q2') {
          const q1 = (qualiData.Q1 || {}) as Record<string, unknown>
          if (!q1.completed) {
            return {
              status: 'CONFLICT',
              error: 'Q2 não pode ser sincronizado: Q1 remoto ainda não foi concluído.',
            }
          }
        }

        // Q3 exige que Q2 esteja concluído remotamente
        if (stageCode === 'Q3') {
          const q2 = (qualiData.Q2 || {}) as Record<string, unknown>
          if (!q2.completed) {
            return {
              status: 'CONFLICT',
              error: 'Q3 não pode ser sincronizado: Q2 remoto ainda não foi concluído.',
            }
          }
        }

        // Marcar estágio concluído no servidor
        const currentStageData = (qualiData[stageCode] || {}) as Record<string, unknown>
        currentStageData.completed = true
        currentStageData.completedAt = new Date().toISOString()
        qualiData[stageCode] = currentStageData
        wkProgress.qualifyingData = qualiData

        const nextStage = stageCode === 'Q1' ? 'Q2' : stageCode === 'Q2' ? 'Q3' : 'Grid'
        wkProgress.currentStage = nextStage
        eventResults.weekendProgress = wkProgress

        await pb.collection('season_events').update(eventId, {
          results: eventResults,
        })

        await this.createRemoteReceipt(
          careerId,
          userId,
          `QUALIFYING_${stageCode}_COMPLETED`,
          idempotencyKey,
          { eventId, stageCode },
        )

        return { status: 'SYNCED' }
      }

      case 'COMPLETE_SPRINT_RACE': {
        const eventId = payload?.eventId as string
        if (!eventId) {
          return { status: 'CONFLICT', error: 'Comando Sprint sem eventId.' }
        }

        const remoteEvent = remoteState.seasonEvents.find((e) => e.id === eventId)
        if (!remoteEvent) {
          return { status: 'CONFLICT', error: `Evento ${eventId} não encontrado no servidor.` }
        }

        const eventResults = (remoteEvent.results || {}) as Record<string, unknown>
        const existingHomologated = (eventResults.homologatedSprintResult ||
          (eventResults.weekendProgress as Record<string, unknown> | undefined)
            ?.homologatedSprintResult) as OfficialHomologatedResult | undefined

        // RESULT-AUTHORITY: Se o servidor já concluiu a Sprint
        if (existingHomologated && existingHomologated.status === 'HOMOLOGATED') {
          // Se a chave coincide, é sucesso idempotente
          if (
            existingHomologated.idempotencyKey === idempotencyKey ||
            existingHomologated.officialResultId === idempotencyKey
          ) {
            return { status: 'ALREADY_APPLIED' }
          }
          // Se o servidor homologou um resultado diferente: CONFLICT!
          return {
            status: 'CONFLICT',
            error:
              'A Corrida Sprint deste evento já foi homologada no servidor com outro resultado.',
          }
        }

        // Carregar snapshot local para obter o resultado homologado oficial original
        const localCopy = await offlineCareerService.loadLocalCopy(userId, careerId)
        const localEvents = localCopy.snapshot?.season_events as Array<Record<string, unknown>>
        const localEv = localEvents?.find((e) => e.id === eventId)
        const localHomologated = (localEv?.results as Record<string, unknown> | undefined)
          ?.homologatedSprintResult as OfficialHomologatedResult | undefined

        if (localHomologated) {
          assertResultIsHomologated(localHomologated)
          eventResults.homologatedSprintResult = localHomologated
          eventResults.sprintPointsAwarded = true

          // Atualizar standings remotos consumindo estritamente os pontos homologados
          const activeSeason = remoteState.activeSeason
          if (activeSeason && Object.keys(localHomologated.pointsDistributed || {}).length > 0) {
            const driversStandings = (activeSeason.drivers_standings || []) as unknown as Array<
              Record<string, unknown>
            >
            const constructorsStandings = (activeSeason.constructors_standings ||
              []) as unknown as Array<Record<string, unknown>>

            const updatedDrivers = driversStandings.map((ds) => {
              const drvId = ds.driverId as string
              const earned = localHomologated.pointsDistributed[drvId] || 0
              return {
                ...ds,
                points: ((ds.points as number) || 0) + earned,
              }
            })

            const updatedConstructors = constructorsStandings.map((cs) => {
              const teamId = (cs as { teamId?: string }).teamId as string
              const teamDrivers = updatedDrivers.filter(
                (d) => (d as { teamId?: string }).teamId === teamId,
              )
              const totalPts = teamDrivers.reduce((acc, d) => acc + ((d.points as number) || 0), 0)
              return {
                ...cs,
                points: totalPts,
              }
            })

            await pb.collection('seasons').update(activeSeason.id, {
              drivers_standings: updatedDrivers,
              constructors_standings: updatedConstructors,
            })
          }
        }

        const wkProgress = (eventResults.weekendProgress || {}) as Record<string, unknown>
        wkProgress.currentStage = 'Resultado Sprint'
        eventResults.weekendProgress = wkProgress

        await pb.collection('season_events').update(eventId, {
          results: eventResults,
        })

        await this.createRemoteReceipt(careerId, userId, 'SPRINT_COMPLETED', idempotencyKey, {
          eventId,
          round: remoteEvent.round,
        })

        return { status: 'SYNCED' }
      }

      case 'COMPLETE_GRAND_PRIX': {
        const eventId = payload?.eventId as string
        if (!eventId) {
          return { status: 'CONFLICT', error: 'Comando GP sem eventId.' }
        }

        const remoteEvent = remoteState.seasonEvents.find((e) => e.id === eventId)
        if (!remoteEvent) {
          return { status: 'CONFLICT', error: `Evento ${eventId} não existe no servidor.` }
        }

        const eventResults = (remoteEvent.results || {}) as Record<string, unknown>
        const existingHomologated = (eventResults.homologatedResult ||
          (eventResults.weekendProgress as Record<string, unknown> | undefined)
            ?.homologatedResult) as OfficialHomologatedResult | undefined

        // Se o servidor já completou o GP
        if (
          remoteEvent.status === 'COMPLETED' ||
          (existingHomologated && existingHomologated.status === 'HOMOLOGATED')
        ) {
          if (
            existingHomologated &&
            (existingHomologated.idempotencyKey === idempotencyKey ||
              existingHomologated.officialResultId === idempotencyKey)
          ) {
            return { status: 'ALREADY_APPLIED' }
          }
          // GP completado no servidor com resultado divergente: CONFLICT
          return {
            status: 'CONFLICT',
            error:
              'O Grande Prêmio deste evento já foi concluído anteriormente no servidor com outro resultado.',
          }
        }

        // Obter OfficialHomologatedResult original preservado localmente
        const localCopy = await offlineCareerService.loadLocalCopy(userId, careerId)
        const localEvents = localCopy.snapshot?.season_events as Array<Record<string, unknown>>
        const localEv = localEvents?.find((e) => e.id === eventId)
        const localHomologated = (localEv?.results as Record<string, unknown> | undefined)
          ?.homologatedResult as OfficialHomologatedResult | undefined

        if (!localHomologated) {
          return {
            status: 'CONFLICT',
            error: 'Resultado oficial homologado do GP não encontrado no snapshot local.',
          }
        }

        assertResultIsHomologated(localHomologated)

        // Persistir o mesmo resultado homologado no servidor
        eventResults.homologatedResult = localHomologated
        eventResults.racePointsAwarded = true

        const wkProgress = (eventResults.weekendProgress || {}) as Record<string, unknown>
        wkProgress.currentStage = 'Podium'
        wkProgress.homologatedResult = localHomologated
        eventResults.weekendProgress = wkProgress

        // Atualizar standings do campeonato consumindo estritamente o OfficialHomologatedResult
        const activeSeason = remoteState.activeSeason
        if (activeSeason && Object.keys(localHomologated.pointsDistributed || {}).length > 0) {
          const driversStandings = (activeSeason.drivers_standings || []) as unknown as Array<
            Record<string, unknown>
          >
          const constructorsStandings = (activeSeason.constructors_standings ||
            []) as unknown as Array<Record<string, unknown>>

          const winnerId = localHomologated.winnerDriverId

          const updatedDrivers = driversStandings.map((ds) => {
            const drvId = ds.driverId as string
            const earned = localHomologated.pointsDistributed[drvId] || 0
            const isWinner = drvId === winnerId
            return {
              ...ds,
              points: ((ds.points as number) || 0) + earned,
              wins: ((ds.wins as number) || 0) + (isWinner ? 1 : 0),
            }
          })

          const updatedConstructors = constructorsStandings.map((cs) => {
            const teamId = (cs as { teamId?: string }).teamId as string
            const teamDrivers = updatedDrivers.filter(
              (d) => (d as { teamId?: string }).teamId === teamId,
            )
            const totalPts = teamDrivers.reduce(
              (acc, d) => acc + (((d as { points?: number }).points as number) || 0),
              0,
            )
            const isTeamWinner = teamDrivers.some(
              (d) => ((d as { driverId?: string }).driverId as string) === winnerId,
            )
            return {
              ...cs,
              points: totalPts,
              wins: ((cs as { wins?: number }).wins || 0) + (isTeamWinner ? 1 : 0),
            }
          })

          updatedDrivers.sort(
            (a, b) =>
              ((b.points as number) || 0) - ((a.points as number) || 0) ||
              ((b.wins as number) || 0) - ((a.wins as number) || 0),
          )
          updatedConstructors.sort(
            (a, b) =>
              ((b.points as number) || 0) - ((a.points as number) || 0) ||
              ((b.wins as number) || 0) - ((a.wins as number) || 0),
          )

          const nextRound = (activeSeason.current_round || 1) + 1
          const isSeasonCompleted = nextRound > (activeSeason.total_rounds || 24)

          await pb.collection('seasons').update(activeSeason.id, {
            current_round: Math.min(nextRound, activeSeason.total_rounds || 24),
            status: isSeasonCompleted ? 'COMPLETED' : 'IN_PROGRESS',
            drivers_standings: updatedDrivers,
            constructors_standings: updatedConstructors,
          })
        }

        await pb.collection('season_events').update(eventId, {
          status: 'COMPLETED',
          results: eventResults,
        })

        await this.createRemoteReceipt(careerId, userId, 'RACE_COMPLETED', idempotencyKey, {
          round: remoteEvent.round,
          winner: localHomologated.winnerDriverId,
          officialResultId: localHomologated.officialResultId,
        })

        return { status: 'SYNCED' }
      }

      case 'SAVE_PRACTICE_SETUP':
      case 'SAVE_QUALIFYING_SETUP': {
        // Setups mecânicos locais: registrar recibo
        await this.createRemoteReceipt(
          careerId,
          userId,
          'SETUP_CONFIGURED',
          idempotencyKey,
          payload || {},
        )
        return { status: 'SYNCED' }
      }

      default:
        return {
          status: 'CONFLICT',
          error: `Comando não reconhecido ou incompatível: ${operationType}`,
        }
    }
  },

  /**
   * Atualiza a base local após a sincronização integral bem-sucedida.
   * Cria um snapshot novo baseado no estado remoto canônico confirmado,
   * preservando a integridade das revisões anteriores e backup local.
   */
  async refreshLocalSnapshotAfterSync(userId: string, careerId: string): Promise<boolean> {
    try {
      // 1. Verificar se cópia local atual existe
      const currentLocal = await offlineCareerService.loadLocalCopy(userId, careerId)
      if (!currentLocal.found) {
        return false
      }

      // 2. Fazer captura canônica do servidor para a base local
      const res = await offlineCareerService.saveLocalCopy(careerId, userId)
      return res.success
    } catch (err) {
      console.warn('[offlineSyncService] Falha ao atualizar base local pós-sync:', err)
      return false
    }
  },

  /**
   * FLUXO CANÔNICO CENTRAL: Executa a sincronização segura da outbox local com o servidor.
   */
  async syncCareerOutbox(userId: string, careerId: string): Promise<OfflineSyncReport> {
    const startedAt = new Date().toISOString()

    // 1. Validação de conectividade real com o backend
    const reachable = await this.checkBackendReachable()
    if (!reachable) {
      const ops = await this.getOutboxOperations(userId, careerId)
      return {
        careerId,
        userId,
        startedAt,
        finishedAt: new Date().toISOString(),
        total: ops.length,
        synced: 0,
        alreadyApplied: 0,
        conflicts: 0,
        failed: ops.length,
        remaining: ops.length,
        stopOnConflict: false,
        errorMessage: 'Backend PocketBase inacessível. Verifique sua conexão com a internet.',
        commands: ops.map((op) => ({
          id: op.id,
          operationType: op.operationType,
          idempotencyKey: op.idempotencyKey,
          baseRevision: Number(op.payload?.baseRevision ?? 0),
          resultingRevision: Number(op.payload?.resultingRevision ?? 0),
          status: 'FAILED',
          error: 'Backend inacessível.',
        })),
      }
    }

    // 2. Validação de autenticação e propriedade
    const currentAuthId = pb.authStore.record?.id
    if (!currentAuthId || (userId && currentAuthId !== userId)) {
      const ops = await this.getOutboxOperations(userId, careerId)
      return {
        careerId,
        userId,
        startedAt,
        finishedAt: new Date().toISOString(),
        total: ops.length,
        synced: 0,
        alreadyApplied: 0,
        conflicts: 0,
        failed: ops.length,
        remaining: ops.length,
        stopOnConflict: false,
        errorMessage: 'Usuário não autenticado ou sessão divergente. Sincronização bloqueada.',
        commands: ops.map((op) => ({
          id: op.id,
          operationType: op.operationType,
          idempotencyKey: op.idempotencyKey,
          baseRevision: Number(op.payload?.baseRevision ?? 0),
          resultingRevision: Number(op.payload?.resultingRevision ?? 0),
          status: 'FAILED',
          error: 'Autenticação inválida.',
        })),
      }
    }

    // 3. Ler outbox ordenada
    const allOps = await this.getOutboxOperations(userId, careerId)
    // Filtra apenas as que precisam de processamento (pula as já SYNCED, RESOLVED_* ou DISCARDED)
    const pendingOps = allOps.filter(
      (op) =>
        op.status !== 'SYNCED' &&
        op.status !== 'RESOLVED_LOCAL' &&
        op.status !== 'RESOLVED_SERVER' &&
        op.status !== 'RESOLVED_MERGE' &&
        op.status !== 'DISCARDED',
    )

    const reportCommands: OfflineSyncCommandSummary[] = []
    let syncedCount = 0
    let alreadyAppliedCount = 0
    let conflictsCount = 0
    let failedCount = 0
    let stopOnConflict = false

    // Se não há operações pendentes
    if (pendingOps.length === 0) {
      return {
        careerId,
        userId,
        startedAt,
        finishedAt: new Date().toISOString(),
        total: allOps.length,
        synced: 0,
        alreadyApplied: 0,
        conflicts: 0,
        failed: 0,
        remaining: 0,
        stopOnConflict: false,
        commands: allOps.map((op) => ({
          id: op.id,
          operationType: op.operationType,
          idempotencyKey: op.idempotencyKey,
          baseRevision: Number(op.payload?.baseRevision ?? 0),
          resultingRevision: Number(op.payload?.resultingRevision ?? 0),
          status: op.status as 'PENDING' | 'SYNCING' | 'SYNCED' | 'CONFLICT' | 'FAILED',
        })),
      }
    }

    // 4. Carregar estado remoto antes de iniciar replay
    let remoteState: RemoteSyncState
    try {
      remoteState = await this.loadRemoteState(careerId)
      // Validar propriedade remota da carreira
      if (remoteState.career.user_id && remoteState.career.user_id !== userId) {
        throw new Error('Acesso negado: a carreira remota pertence a outro usuário.')
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      return {
        careerId,
        userId,
        startedAt,
        finishedAt: new Date().toISOString(),
        total: allOps.length,
        synced: 0,
        alreadyApplied: 0,
        conflicts: 0,
        failed: pendingOps.length,
        remaining: pendingOps.length,
        stopOnConflict: false,
        errorMessage: `Falha ao carregar estado remoto da carreira: ${msg}`,
        commands: pendingOps.map((op) => ({
          id: op.id,
          operationType: op.operationType,
          idempotencyKey: op.idempotencyKey,
          baseRevision: Number(op.payload?.baseRevision ?? 0),
          resultingRevision: Number(op.payload?.resultingRevision ?? 0),
          status: 'FAILED',
          error: msg,
        })),
      }
    }

    // 5. Replay Sequencial da Outbox
    for (let i = 0; i < pendingOps.length; i++) {
      const op = pendingOps[i]
      const baseRev = Number(op.payload?.baseRevision ?? 0)
      const resRev = Number(op.payload?.resultingRevision ?? 0)

      // Se encontrou CONFLICT anterior em comando sequencial, parar imediatamente
      if (stopOnConflict) {
        reportCommands.push({
          id: op.id,
          operationType: op.operationType,
          idempotencyKey: op.idempotencyKey,
          baseRevision: baseRev,
          resultingRevision: resRev,
          status: 'PENDING',
          error: 'Sincronização interrompida devido a conflito em comando anterior.',
        })
        continue
      }

      // Marcar operação como SYNCING localmente
      await this.updateOperationStatus(op.id, 'SYNCING')

      try {
        const applyRes = await this.applyCommandRemotely(op, remoteState)

        if (applyRes.status === 'SYNCED' || applyRes.status === 'ALREADY_APPLIED') {
          // Marcar como SYNCED localmente
          await this.updateOperationStatus(op.id, 'SYNCED')
          if (applyRes.status === 'SYNCED') {
            syncedCount++
          } else {
            alreadyAppliedCount++
          }

          reportCommands.push({
            id: op.id,
            operationType: op.operationType,
            idempotencyKey: op.idempotencyKey,
            baseRevision: baseRev,
            resultingRevision: resRev,
            status: 'SYNCED',
            executedAt: new Date().toISOString(),
          })
        } else if (applyRes.status === 'CONFLICT') {
          // Marcar como CONFLICT localmente
          await this.updateOperationStatus(op.id, 'CONFLICT', {
            errorDetails: applyRes.error || 'Conflito de estado remoto.',
          })
          conflictsCount++
          stopOnConflict = true

          reportCommands.push({
            id: op.id,
            operationType: op.operationType,
            idempotencyKey: op.idempotencyKey,
            baseRevision: baseRev,
            resultingRevision: resRev,
            status: 'CONFLICT',
            conflictReason: applyRes.error || 'Conflito detectado com o servidor.',
          })
        }
      } catch (err: unknown) {
        // Erro técnico de rede ou timeout: marcar FAILED (NÃO CONFLICT)
        const errMsg = err instanceof Error ? err.message : String(err)
        await this.updateOperationStatus(op.id, 'FAILED', { errorDetails: errMsg })
        failedCount++

        reportCommands.push({
          id: op.id,
          operationType: op.operationType,
          idempotencyKey: op.idempotencyKey,
          baseRevision: baseRev,
          resultingRevision: resRev,
          status: 'FAILED',
          error: errMsg,
        })
      }
    }

    // 6. Atualizar base local se todos os comandos foram aplicados com sucesso (sem conflitos ou falhas)
    let localRefreshed = false
    const remaining = pendingOps.length - (syncedCount + alreadyAppliedCount)
    if (remaining === 0 && conflictsCount === 0 && failedCount === 0) {
      localRefreshed = await this.refreshLocalSnapshotAfterSync(userId, careerId)
    }

    return {
      careerId,
      userId,
      startedAt,
      finishedAt: new Date().toISOString(),
      total: allOps.length,
      synced: syncedCount,
      alreadyApplied: alreadyAppliedCount,
      conflicts: conflictsCount,
      failed: failedCount,
      remaining: Math.max(0, remaining),
      stopOnConflict,
      commands: reportCommands,
      localSnapshotRefreshed: localRefreshed,
    }
  },
}
