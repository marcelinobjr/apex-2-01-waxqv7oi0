/**
 * APEX GP MANAGER 2.0 — TAREFAS OFFLINE-02B & OFFLINE-03
 * Motor Canônico de Mutação Local e Outbox Transacional no IndexedDB.
 *
 * Contratos e Garantias:
 * 1. Transação Atômica Multi-store:
 *    - `career_snapshots`, `copy_metadata` e `pending_operations` são atualizados na MESMA transação IDB.
 * 2. Hash SHA-256 e Integridade:
 *    - Todo novo snapshot recalcula o hash de integridade de dados antes do commit.
 * 3. Revisão Incremental:
 *    - Mutação sobre revisão N produz revisão N+1.
 * 4. Idempotência Rigorosa via idempotencyKey:
 *    - Se uma operação com a mesma idempotencyKey já existir como executada/registrada, retorna 'ALREADY_APPLIED' sem reaplicar.
 * 5. Detecção de Conflito de Revisão:
 *    - Se baseRevision !== metadata.localRevision, aborta com 'CONFLICT' sem sobrescrever dados mais recentes.
 * 6. Outbox Transacional:
 *    - Registra a mutação com status 'PENDING', eventId, sessionType, baseRevision, resultingRevision e idempotencyKey.
 * 7. ZERO WRITES REMOTOS:
 *    - Não chama PocketBase nem tenta sincronizar remotamente.
 */

import {
  openOfflineDatabase,
  computeContentHash,
  type CareerOfflineSnapshotData,
  type CareerOfflineSnapshotRecord,
  type LocalCopyMetadata,
  type PendingOperationRecord,
} from './offlineStorage'

export type OfflineMutationType =
  | 'UPDATE_CAREER_NAME'
  | 'SAVE_PRACTICE_SETUP'
  | 'COMPLETE_PRACTICE_SESSION'
  | 'SAVE_QUALIFYING_SETUP'
  | 'COMPLETE_QUALIFYING_Q1'
  | 'COMPLETE_QUALIFYING_Q2'
  | 'COMPLETE_QUALIFYING_Q3'
  | 'COMPLETE_SPRINT_RACE'
  | 'COMPLETE_GRAND_PRIX'

export interface OfflineMutationCommand<T = Record<string, unknown>> {
  id?: string
  userId: string
  careerId: string
  baseRevision: number
  operationType: OfflineMutationType
  idempotencyKey: string
  payload: T
  createdAt?: string
}

export type OfflineMutationResultStatus = 'SUCCESS' | 'ALREADY_APPLIED' | 'CONFLICT' | 'FAILED'

export interface OfflineMutationResult {
  status: OfflineMutationResultStatus
  careerId: string
  baseRevision: number
  resultingRevision: number
  contentIntegrityHash?: string
  pendingOperationId?: string
  error?: string
}

export type SnapshotMutator = (
  snapshotData: CareerOfflineSnapshotData,
  metadata: LocalCopyMetadata,
) => Promise<void> | void

export const offlineMutationService = {
  /**
   * Consulta se uma operação já foi aplicada pela chave de idempotência
   */
  async findOperationByIdempotencyKey(
    idempotencyKey: string,
  ): Promise<PendingOperationRecord | null> {
    const db = await openOfflineDatabase()
    return new Promise((resolve, reject) => {
      try {
        const tx = db.transaction('pending_operations', 'readonly')
        const store = tx.objectStore('pending_operations')
        const index = store.index('by_idempotency')
        const req = index.get(idempotencyKey)

        req.onsuccess = () => resolve((req.result as PendingOperationRecord) || null)
        req.onerror = () => reject(req.error)
      } catch (err) {
        reject(err)
      } finally {
        db.close()
      }
    })
  },

  /**
   * Conta o total de operações na outbox com status PENDING para a carreira
   */
  async countPendingOperations(userId: string, careerId: string): Promise<number> {
    const db = await openOfflineDatabase()
    return new Promise((resolve, reject) => {
      try {
        const tx = db.transaction('pending_operations', 'readonly')
        const store = tx.objectStore('pending_operations')
        const index = store.index('by_career')
        const range = IDBKeyRange.only([userId, careerId])
        const req = index.openCursor(range)
        let count = 0

        req.onsuccess = (ev) => {
          const cursor = (ev.target as IDBRequest<IDBCursorWithValue>).result
          if (cursor) {
            const op = cursor.value as PendingOperationRecord
            if (op.status === 'PENDING') {
              count++
            }
            cursor.continue()
          } else {
            resolve(count)
          }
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
   * Retorna todas as operações pendentes de sincronização para a carreira
   */
  async getPendingOperations(userId: string, careerId: string): Promise<PendingOperationRecord[]> {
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
          resolve(ops.filter((op) => op.status === 'PENDING'))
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
   * Executa uma mutação atômica completa sobre a cópia local no IndexedDB.
   */
  async executeMutation<T = Record<string, unknown>>(
    command: OfflineMutationCommand<T>,
    mutator: SnapshotMutator,
  ): Promise<OfflineMutationResult> {
    const { userId, careerId, baseRevision, operationType, idempotencyKey, payload } = command

    // 1. Verificação de idempotência prévia
    try {
      const existingOp = await this.findOperationByIdempotencyKey(idempotencyKey)
      if (existingOp) {
        const db = await openOfflineDatabase()
        let currentRev = baseRevision
        try {
          const tx = db.transaction('copy_metadata', 'readonly')
          const metaStore = tx.objectStore('copy_metadata')
          const meta = await new Promise<LocalCopyMetadata | null>((res) => {
            const r = metaStore.get([userId, careerId])
            r.onsuccess = () => res(r.result || null)
            r.onerror = () => res(null)
          })
          if (meta) currentRev = meta.localRevision
        } finally {
          db.close()
        }

        return {
          status: 'ALREADY_APPLIED',
          careerId,
          baseRevision,
          resultingRevision: currentRev,
          pendingOperationId: existingOp.id,
        }
      }
    } catch (e) {
      console.warn('[offlineMutationService] Falha ao consultar idempotência:', e)
    }

    // 2. Carregar metadados e snapshot atual para verificar conflito de revisão
    const db = await openOfflineDatabase()
    try {
      // 2.1 Obter metadata atual
      const currentMeta = await new Promise<LocalCopyMetadata | null>((resolve, reject) => {
        const tx = db.transaction('copy_metadata', 'readonly')
        const store = tx.objectStore('copy_metadata')
        const req = store.get([userId, careerId])
        req.onsuccess = () => resolve((req.result as LocalCopyMetadata) || null)
        req.onerror = () => reject(req.error)
      })

      if (!currentMeta) {
        return {
          status: 'FAILED',
          careerId,
          baseRevision,
          resultingRevision: baseRevision,
          error: 'Metadados da carreira não encontrados no armazenamento local.',
        }
      }

      // 2.2 Verificação estrita de conflito de revisão
      if (currentMeta.localRevision !== baseRevision) {
        return {
          status: 'CONFLICT',
          careerId,
          baseRevision,
          resultingRevision: currentMeta.localRevision,
          error: `Conflito de revisão: a mutação foi preparada sobre a revisão ${baseRevision}, mas o snapshot atual está na revisão ${currentMeta.localRevision}.`,
        }
      }

      // 2.3 Obter snapshot da baseRevision
      const currentSnapshot = await new Promise<CareerOfflineSnapshotRecord | null>(
        (resolve, reject) => {
          const tx = db.transaction('career_snapshots', 'readonly')
          const store = tx.objectStore('career_snapshots')
          const req = store.get([userId, careerId, baseRevision])
          req.onsuccess = () => resolve((req.result as CareerOfflineSnapshotRecord) || null)
          req.onerror = () => reject(req.error)
        },
      )

      if (!currentSnapshot || !currentSnapshot.data) {
        return {
          status: 'FAILED',
          careerId,
          baseRevision,
          resultingRevision: baseRevision,
          error: `Snapshot da revisão base ${baseRevision} não encontrado no IndexedDB.`,
        }
      }

      // 3. Clonar profundamente os dados para mutação isolada em memória
      const clonedData: CareerOfflineSnapshotData =
        typeof structuredClone === 'function'
          ? structuredClone(currentSnapshot.data)
          : JSON.parse(JSON.stringify(currentSnapshot.data))

      const updatedMeta: LocalCopyMetadata =
        typeof structuredClone === 'function'
          ? structuredClone(currentMeta)
          : JSON.parse(JSON.stringify(currentMeta))

      // 4. Executar mutador de domínio esportivo
      await mutator(clonedData, updatedMeta)

      // 5. Preparar nova revisão N+1 e novo hash de integridade
      const nextRevision = baseRevision + 1
      const nowIso = new Date().toISOString()
      const contentIntegrityHash = await computeContentHash(clonedData)

      // Atualizar metadados
      updatedMeta.localRevision = nextRevision
      updatedMeta.capturedAt = nowIso
      updatedMeta.contentIntegrityHash = contentIntegrityHash
      updatedMeta.lastVerifiedAt = nowIso
      updatedMeta.recordCounts = {
        careers: 1,
        career_state: clonedData.career_state ? 1 : 0,
        seasons: clonedData.seasons?.length || 0,
        season_events: clonedData.season_events?.length || 0,
        car_components: clonedData.car_components?.length || 0,
        career_receipts: clonedData.career_receipts?.length || 0,
        proceduralDrivers: clonedData.proceduralDrivers?.length || 0,
      }

      // Preparar novo registro de snapshot
      const newSnapshotRecord: CareerOfflineSnapshotRecord = {
        userId,
        careerId,
        localRevision: nextRevision,
        capturedAt: nowIso,
        contentIntegrityHash,
        isComplete: updatedMeta.isComplete ?? true,
        data: clonedData,
      }

      // Preparar entrada de outbox
      const operationId = command.id || `op_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`
      const outboxRecord: PendingOperationRecord = {
        id: operationId,
        userId,
        careerId,
        operationType,
        idempotencyKey,
        payload: {
          ...(payload as Record<string, unknown>),
          baseRevision,
          resultingRevision: nextRevision,
        },
        status: 'PENDING',
        createdAt: command.createdAt || nowIso,
        updatedAt: nowIso,
        retryCount: 0,
      }

      // 6. Transação Atômica Multi-store no IndexedDB
      // Grava career_snapshots, copy_metadata e pending_operations juntos
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(
          ['career_snapshots', 'copy_metadata', 'pending_operations'],
          'readwrite',
        )

        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error || new Error('Falha na transação atômica do IndexedDB.'))
        tx.onabort = () => reject(new Error('Transação abortada pelo navegador.'))

        const snapStore = tx.objectStore('career_snapshots')
        const metaStore = tx.objectStore('copy_metadata')
        const outStore = tx.objectStore('pending_operations')

        snapStore.put(newSnapshotRecord)
        metaStore.put(updatedMeta)
        outStore.put(outboxRecord)
      })

      return {
        status: 'SUCCESS',
        careerId,
        baseRevision,
        resultingRevision: nextRevision,
        contentIntegrityHash,
        pendingOperationId: operationId,
      }
    } catch (err) {
      console.error('[offlineMutationService] Erro ao executar mutação atômica:', err)
      return {
        status: 'FAILED',
        careerId,
        baseRevision,
        resultingRevision: baseRevision,
        error: err instanceof Error ? err.message : String(err),
      }
    } finally {
      db.close()
    }
  },

  /**
   * Mutação canônica: Atualizar o nome da carreira
   */
  async updateCareerName(
    userId: string,
    careerId: string,
    baseRevision: number,
    newName: string,
    idempotencyKey?: string,
  ): Promise<OfflineMutationResult> {
    const key = idempotencyKey || `UPDATE_CAREER_NAME_${careerId}_${baseRevision}_${newName.trim()}`
    return await this.executeMutation(
      {
        userId,
        careerId,
        baseRevision,
        operationType: 'UPDATE_CAREER_NAME',
        idempotencyKey: key,
        payload: { newName },
      },
      (snapshot, metadata) => {
        if (snapshot.careers) {
          snapshot.careers.name = newName
        }
        metadata.careerName = newName
      },
    )
  },
}
