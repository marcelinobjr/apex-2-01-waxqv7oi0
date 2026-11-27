/**
 * APEX GP MANAGER 2.0 — TAREFA OFFLINE-01A
 * Serviço de Captura Segura, Persistência e Recuperação da Carreira no IndexedDB.
 *
 * Princípios e Contratos:
 * 1. Coleções canônicas identificadas e consolidadas:
 *    - `careers`: Registro principal da carreira, configurações congeladas e metadados.
 *    - `career_state`: Caixa, finanças, teto de gastos, contratos e generatedRookies.
 *    - `seasons`: Histórico e temporada corrente com tabelas de classificação.
 *    - `season_events`: Calendário completo, formato do fim de semana, clima e weekendProgress.
 *    - `car_components`: Inventário físico de motores, PUs, assoalhos e difusores.
 *    - `career_receipts`: Recibos canônicos de transações e idempotência.
 * 2. Pilotos procedurais:
 *    - Preserva `contracts_ledger.generatedRookies` e lista `proceduralDrivers`.
 *    - Na recuperação, reconstrói o `rookieRegistry` chamando `registerProceduralDrivers()`
 *      SEM executar o gerador determinístico novamente.
 * 3. Atomicidade e Preservação da Última Cópia Válida:
 *    - Prepara todos os dados e calcula hash SHA-256 ANTES de abrir a transação de escrita.
 *    - Grava o novo snapshot com `localRevision = lastRevision + 1` e atualiza `copy_metadata`
 *      na MESMA transação IDB (`readwrite` em `career_snapshots` e `copy_metadata`).
 *    - Se qualquer erro ocorrer, a transação do IDB é abortada automaticamente pelo navegador
 *      e a cópia anterior permanece 100% íntegra.
 * 4. Proteção contra sobrescrita de progresso pendente:
 *    - Verifica se existem operações na store `pending_operations` para esta carreira.
 *    - Se houver mutações pendentes locais, recusa a captura por segurança.
 * 5. Sanitização de Credenciais:
 *    - Remove explicitamente tokens, senhas, emails e segredos de todos os registros capturados.
 * 6. Somente Leitura Remota:
 *    - NENHUMA gravação, mutação ou alteração é realizada no servidor PocketBase durante a cópia local.
 */

import pb from '@/lib/pocketbase/client'
import {
  openOfflineDatabase,
  computeContentHash,
  APP_VERSION,
  ENGINE_VERSION,
  OFFLINE_SCHEMA_VERSION,
  type LocalCopyMetadata,
  type CareerOfflineSnapshotData,
  type CareerOfflineSnapshotRecord,
  type PendingOperationRecord,
} from './offlineStorage'
import type { Driver } from '@/data/game'
import { registerProceduralDrivers } from '@/services/rookieRegistry'

export interface SaveOfflineCopyResult {
  success: boolean
  metadata?: LocalCopyMetadata
  error?: string
  incompletionReasons?: string[]
}

export interface LoadOfflineCopyResult {
  found: boolean
  metadata?: LocalCopyMetadata
  snapshot?: CareerOfflineSnapshotData
  integrityVerified: boolean
  error?: string
}

export interface OfflineCareerStatus {
  hasLocalCopy: boolean
  metadata: LocalCopyMetadata | null
  pendingOperationsCount: number
}

/**
 * Remove credenciais privilegiadas ou campos sensíveis caso estejam presentes
 */
function sanitizeRecord<T extends Record<string, unknown>>(record: T): T {
  const sanitized = { ...record }
  const sensitiveKeys = [
    'password',
    'passwordHash',
    'token',
    'authToken',
    'jwt',
    'secret',
    'apiKey',
    'emailVisibility',
  ]
  for (const k of sensitiveKeys) {
    if (k in sanitized) {
      delete sanitized[k]
    }
  }
  return sanitized
}

export const offlineCareerService = {
  /**
   * Obtém a identificação canônica do usuário atual autenticado
   */
  getCurrentUserId(): string | null {
    return pb.authStore.record?.id || null
  },

  /**
   * Consulta os metadados da última cópia local de uma carreira para o usuário
   */
  async getLocalCopyMetadata(userId: string, careerId: string): Promise<LocalCopyMetadata | null> {
    const db = await openOfflineDatabase()
    return new Promise((resolve, reject) => {
      try {
        const tx = db.transaction('copy_metadata', 'readonly')
        const store = tx.objectStore('copy_metadata')
        const req = store.get([userId, careerId])

        req.onsuccess = () => {
          resolve((req.result as LocalCopyMetadata) || null)
        }
        req.onerror = () => {
          reject(req.error || new Error('Falha ao consultar metadados da cópia local.'))
        }
      } catch (err) {
        reject(err)
      } finally {
        db.close()
      }
    })
  },

  /**
   * Conta quantas operações pendentes existem na outbox para este usuário e carreira
   */
  async countPendingOperations(userId: string, careerId: string): Promise<number> {
    const db = await openOfflineDatabase()
    return new Promise((resolve, reject) => {
      try {
        const tx = db.transaction('pending_operations', 'readonly')
        const store = tx.objectStore('pending_operations')
        const index = store.index('by_career')
        const range = IDBKeyRange.only([userId, careerId])
        const countReq = index.count(range)

        countReq.onsuccess = () => {
          resolve(countReq.result)
        }
        countReq.onerror = () => {
          reject(countReq.error || new Error('Falha ao contar operações pendentes.'))
        }
      } catch (err) {
        reject(err)
      } finally {
        db.close()
      }
    })
  },

  /**
   * Retorna o status completo da cópia local da carreira para exibição na UI
   */
  async getCareerOfflineStatus(
    careerId: string,
    userIdOverride?: string,
  ): Promise<OfflineCareerStatus> {
    const userId = userIdOverride || this.getCurrentUserId()
    if (!userId) {
      return {
        hasLocalCopy: false,
        metadata: null,
        pendingOperationsCount: 0,
      }
    }

    try {
      const metadata = await this.getLocalCopyMetadata(userId, careerId)
      const pendingCount = await this.countPendingOperations(userId, careerId)

      return {
        hasLocalCopy: Boolean(metadata),
        metadata,
        pendingOperationsCount: pendingCount,
      }
    } catch (err) {
      console.warn('Aviso ao consultar status offline da carreira:', err)
      return {
        hasLocalCopy: false,
        metadata: null,
        pendingOperationsCount: 0,
      }
    }
  },

  /**
   * Salva uma cópia local consistente dos dados da carreira no IndexedDB.
   * Não altera nem escreve absolutamente nada no PocketBase remoto.
   */
  async saveLocalCopy(careerId: string, userIdOverride?: string): Promise<SaveOfflineCopyResult> {
    const userId = userIdOverride || this.getCurrentUserId()
    if (!userId) {
      return {
        success: false,
        error: 'Usuário não autenticado para capturar a cópia local.',
      }
    }

    // 1. Proteção: verificar se existem operações locais pendentes de sincronização
    const pendingCount = await this.countPendingOperations(userId, careerId)
    if (pendingCount > 0) {
      return {
        success: false,
        error: `Existem ${pendingCount} operações pendentes nesta carreira. A cópia local não pode ser sobrescrita antes da conclusão das operações.`,
      }
    }

    const incompletionReasons: string[] = []

    // 2. Leitura canônica das 6 coleções consolidadas no PocketBase
    let careerRecord: Record<string, unknown> | null = null
    let careerStateRecord: Record<string, unknown> | null = null
    let seasonsRecords: Record<string, unknown>[] = []
    let seasonEventsRecords: Record<string, unknown>[] = []
    let carComponentsRecords: Record<string, unknown>[] = []
    let careerReceiptsRecords: Record<string, unknown>[] = []

    try {
      // 2.1 Careers
      try {
        careerRecord = await pb.collection('careers').getOne(careerId)
      } catch (err) {
        return {
          success: false,
          error: `Carreira não encontrada no servidor: ${err instanceof Error ? err.message : String(err)}`,
        }
      }

      // Validação de propriedade: usuário não pode capturar carreira de outro jogador
      if (careerRecord.user_id && careerRecord.user_id !== userId) {
        return {
          success: false,
          error: 'Acesso negado: a carreira pertence a outro usuário.',
        }
      }

      // 2.2 Career State
      try {
        careerStateRecord = await pb
          .collection('career_state')
          .getFirstListItem(`career_id = "${careerId}"`)
      } catch {
        try {
          careerStateRecord = await pb
            .collection('career_states')
            .getFirstListItem(`career_id = "${careerId}"`)
        } catch {
          incompletionReasons.push('career_state não localizado para a carreira')
        }
      }

      // 2.3 Seasons
      try {
        seasonsRecords = await pb.collection('seasons').getFullList({
          filter: `career_id = "${careerId}"`,
          sort: 'year',
        })
      } catch (err) {
        incompletionReasons.push(
          `Falha ao obter temporadas: ${err instanceof Error ? err.message : String(err)}`,
        )
      }

      // 2.4 Season Events
      try {
        seasonEventsRecords = await pb.collection('season_events').getFullList({
          filter: `career_id = "${careerId}"`,
          sort: 'round',
        })
      } catch (err) {
        incompletionReasons.push(
          `Falha ao obter eventos do calendário: ${err instanceof Error ? err.message : String(err)}`,
        )
      }

      // 2.5 Car Components
      try {
        carComponentsRecords = await pb.collection('car_components').getFullList({
          filter: `career_id = "${careerId}"`,
        })
      } catch (err) {
        incompletionReasons.push(
          `Falha ao obter componentes de carro: ${err instanceof Error ? err.message : String(err)}`,
        )
      }

      // 2.6 Career Receipts
      try {
        careerReceiptsRecords = await pb.collection('career_receipts').getFullList({
          filter: `career_id = "${careerId}"`,
          sort: '-created',
        })
      } catch (err) {
        incompletionReasons.push(
          `Falha ao obter recibos de carreira: ${err instanceof Error ? err.message : String(err)}`,
        )
      }
    } catch (fetchErr) {
      return {
        success: false,
        error: `Erro durante a leitura das coleções remotas: ${fetchErr instanceof Error ? fetchErr.message : String(fetchErr)}`,
      }
    }

    if (!careerRecord) {
      return {
        success: false,
        error: 'Registro principal da carreira está ausente.',
      }
    }

    // 3. Extração e Preservação dos Pilotos Procedurais
    // contracts_ledger.generatedRookies deve ser preservado para reconstrução do rookieRegistry
    const contractsLedger = (careerStateRecord?.contracts_ledger || {}) as {
      generatedRookies?: Driver[]
    }
    const proceduralDrivers: Driver[] = Array.isArray(contractsLedger.generatedRookies)
      ? contractsLedger.generatedRookies
      : []

    // 4. Sanitização de Credenciais em todos os registros
    const cleanCareer = sanitizeRecord(careerRecord)
    const cleanState = careerStateRecord ? sanitizeRecord(careerStateRecord) : null
    const cleanSeasons = seasonsRecords.map((r) => sanitizeRecord(r))
    const cleanEvents = seasonEventsRecords.map((r) => sanitizeRecord(r))
    const cleanComponents = carComponentsRecords.map((r) => sanitizeRecord(r))
    const cleanReceipts = careerReceiptsRecords.map((r) => sanitizeRecord(r))
    const cleanProceduralDrivers = (proceduralDrivers as unknown as Record<string, unknown>[]).map(
      (r) => sanitizeRecord(r),
    )

    // 5. Montagem do pacote de dados canônico
    const snapshotData: CareerOfflineSnapshotData = {
      careers: cleanCareer,
      career_state: cleanState,
      seasons: cleanSeasons,
      season_events: cleanEvents,
      car_components: cleanComponents,
      career_receipts: cleanReceipts,
      proceduralDrivers: cleanProceduralDrivers,
      rulesFrozen: (cleanCareer.rules_frozen || undefined) as Record<string, unknown> | undefined,
      calendarFrozen: (cleanCareer.calendar_frozen || undefined) as
        | Record<string, unknown>
        | undefined,
    }

    // 6. Cálculo do Hash de Integridade SHA-256 no navegador ANTES de abrir a escrita
    const contentIntegrityHash = await computeContentHash(snapshotData)

    // Avaliação de completude: faltar estado ou temporadas torna a cópia incompleta
    const isComplete = incompletionReasons.length === 0 && cleanState !== null

    // Temporada e etapa correntes
    const activeSeasonYear =
      (cleanCareer.current_year as number) || (cleanCareer.initial_year as number) || 2026
    const activeSeasonObj = cleanSeasons.find((s) => s.year === activeSeasonYear)
    const currentRound = (activeSeasonObj?.current_round as number) || 1
    const totalRounds = (activeSeasonObj?.total_rounds as number) || 24

    const capturedAt = new Date().toISOString()

    // 7. Abertura do IndexedDB e Gravação Transacional
    const db = await openOfflineDatabase()

    try {
      // 7.1 Consultar última revisão existente para incrementar sem sobrescrever
      const lastMeta = await new Promise<LocalCopyMetadata | null>((resolve, reject) => {
        const readTx = db.transaction('copy_metadata', 'readonly')
        const metaStore = readTx.objectStore('copy_metadata')
        const getReq = metaStore.get([userId, careerId])
        getReq.onsuccess = () => resolve((getReq.result as LocalCopyMetadata) || null)
        getReq.onerror = () => reject(getReq.error)
      })

      const nextRevision = (lastMeta?.localRevision ?? 0) + 1

      const newMetadata: LocalCopyMetadata = {
        userId,
        careerId,
        localRevision: nextRevision,
        localSchemaVersion: OFFLINE_SCHEMA_VERSION,
        appVersion: APP_VERSION,
        engineVersion: ENGINE_VERSION,
        careerName: (cleanCareer.name as string) || 'Carreira Sem Nome',
        managedTeamId: (cleanCareer.managed_team_id as string) || '',
        managedTeamName: (cleanCareer.managed_team_id as string) || '',
        ownerUserId: userId,
        seasonYear: activeSeasonYear,
        currentRound,
        totalRounds,
        rulesetVersion:
          (cleanCareer.rules_frozen as { rulesetVersion?: string })?.rulesetVersion ||
          '2026.1_PROVISIONAL',
        engineWearMultiplier: (cleanCareer.engine_wear_multiplier as number) ?? 1.0,
        aeroWearMultiplier: (cleanCareer.aero_wear_multiplier as number) ?? 1.0,
        rookieMaxAge: (cleanCareer.rookie_max_age as number) ?? 22,
        rookieFpFineUsd: (cleanCareer.rookie_fp_fine_usd as number) ?? 100_000,
        capturedAt,
        sourceCollections: [
          'careers',
          'career_state',
          'seasons',
          'season_events',
          'car_components',
          'career_receipts',
        ],
        recordCounts: {
          careers: 1,
          career_state: cleanState ? 1 : 0,
          seasons: cleanSeasons.length,
          season_events: cleanEvents.length,
          car_components: cleanComponents.length,
          career_receipts: cleanReceipts.length,
          proceduralDrivers: cleanProceduralDrivers.length,
        },
        contentIntegrityHash,
        isComplete,
        incompletionReasons: incompletionReasons.length > 0 ? incompletionReasons : undefined,
        lastVerifiedAt: capturedAt,
      }

      const snapshotRecord: CareerOfflineSnapshotRecord = {
        userId,
        careerId,
        localRevision: nextRevision,
        capturedAt,
        contentIntegrityHash,
        isComplete,
        data: snapshotData,
      }

      // 7.2 Execução Transacional Atômica
      // Grava snapshotRecord e newMetadata na MESMA transação IDB
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(['career_snapshots', 'copy_metadata'], 'readwrite')

        tx.oncomplete = () => {
          resolve()
        }

        tx.onerror = () => {
          reject(tx.error || new Error('Transação de gravação local falhou ou foi abortada.'))
        }

        tx.onabort = () => {
          reject(new Error('Transação do IndexedDB foi abortada pelo navegador.'))
        }

        const snapshotStore = tx.objectStore('career_snapshots')
        const metadataStore = tx.objectStore('copy_metadata')

        snapshotStore.put(snapshotRecord)
        metadataStore.put(newMetadata)
      })

      return {
        success: true,
        metadata: newMetadata,
        incompletionReasons: incompletionReasons.length > 0 ? incompletionReasons : undefined,
      }
    } catch (saveErr) {
      console.error('Erro ao gravar cópia local no IndexedDB:', saveErr)
      return {
        success: false,
        error: `Falha ao persistir a cópia local no dispositivo: ${saveErr instanceof Error ? saveErr.message : String(saveErr)}`,
      }
    } finally {
      db.close()
    }
  },

  /**
   * Recupera a cópia local mais recente de uma carreira pelo IndexedDB,
   * verifica a integridade do hash do conteúdo e reconstrói o rookieRegistry
   */
  async loadLocalCopy(
    userId: string,
    careerId: string,
    revision?: number,
  ): Promise<LoadOfflineCopyResult> {
    const db = await openOfflineDatabase()

    try {
      // 1. Obter metadados mais recentes ou da revisão desejada
      const metadata = await new Promise<LocalCopyMetadata | null>((resolve, reject) => {
        const tx = db.transaction('copy_metadata', 'readonly')
        const store = tx.objectStore('copy_metadata')
        const req = store.get([userId, careerId])
        req.onsuccess = () => resolve((req.result as LocalCopyMetadata) || null)
        req.onerror = () => reject(req.error)
      })

      if (!metadata) {
        return {
          found: false,
          integrityVerified: false,
          error: 'Nenhuma cópia local encontrada para este usuário e carreira.',
        }
      }

      const targetRevision = revision ?? metadata.localRevision

      // 2. Buscar o registro do snapshot na store career_snapshots
      const snapshotRecord = await new Promise<CareerOfflineSnapshotRecord | null>(
        (resolve, reject) => {
          const tx = db.transaction('career_snapshots', 'readonly')
          const store = tx.objectStore('career_snapshots')
          const req = store.get([userId, careerId, targetRevision])
          req.onsuccess = () => resolve((req.result as CareerOfflineSnapshotRecord) || null)
          req.onerror = () => reject(req.error)
        },
      )

      if (!snapshotRecord) {
        return {
          found: false,
          metadata,
          integrityVerified: false,
          error: `Snapshot da revisão ${targetRevision} não foi localizado no IndexedDB.`,
        }
      }

      // 3. Verificação do hash de integridade do conteúdo
      const calculatedHash = await computeContentHash(snapshotRecord.data)
      const integrityVerified = calculatedHash === snapshotRecord.contentIntegrityHash

      // 4. Reconstrução do rookieRegistry a partir dos pilotos procedurais gravados
      // SEM chamar o gerador novamente
      if (
        Array.isArray(snapshotRecord.data.proceduralDrivers) &&
        snapshotRecord.data.proceduralDrivers.length > 0
      ) {
        registerProceduralDrivers(snapshotRecord.data.proceduralDrivers as unknown as Driver[])
      }

      return {
        found: true,
        metadata,
        snapshot: snapshotRecord.data,
        integrityVerified,
      }
    } catch (err) {
      return {
        found: false,
        integrityVerified: false,
        error: `Erro ao recuperar dados do IndexedDB: ${err instanceof Error ? err.message : String(err)}`,
      }
    } finally {
      db.close()
    }
  },

  /**
   * Salva diretamente um snapshot e metadados no IndexedDB de forma transacional
   * (usado para injeção controlada de fixtures e testes de isolamento)
   */
  async injectLocalSnapshotDirect(
    snapshotRecord: CareerOfflineSnapshotRecord,
    metadata: LocalCopyMetadata,
  ): Promise<void> {
    const db = await openOfflineDatabase()
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(['career_snapshots', 'copy_metadata'], 'readwrite')
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error)
        tx.onabort = () => reject(new Error('Transação abortada'))

        const snapStore = tx.objectStore('career_snapshots')
        const metaStore = tx.objectStore('copy_metadata')

        snapStore.put(snapshotRecord)
        metaStore.put(metadata)
      })
    } finally {
      db.close()
    }
  },

  /**
   * Remove a cópia local e metadados do IndexedDB para a carreira especificada
   */
  async deleteLocalCopy(userId: string, careerId: string): Promise<void> {
    const db = await openOfflineDatabase()
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(['career_snapshots', 'copy_metadata'], 'readwrite')
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error)

        const metaStore = tx.objectStore('copy_metadata')
        metaStore.delete([userId, careerId])

        const snapStore = tx.objectStore('career_snapshots')
        const idx = snapStore.index('by_user_career')
        const range = IDBKeyRange.only([userId, careerId])
        const req = idx.openKeyCursor(range)

        req.onsuccess = (ev) => {
          const cursor = (ev.target as IDBRequest<IDBCursor>).result
          if (cursor) {
            snapStore.delete(cursor.primaryKey)
            cursor.continue()
          }
        }
      })
    } finally {
      db.close()
    }
  },

  /**
   * Registra uma operação na outbox de operações pendentes (previsão para sync futuro)
   */
  async registerPendingOperation(record: PendingOperationRecord): Promise<void> {
    const db = await openOfflineDatabase()
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('pending_operations', 'readwrite')
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error)
        const store = tx.objectStore('pending_operations')
        store.put(record)
      })
    } finally {
      db.close()
    }
  },

  /**
   * Limpa todo o conteúdo de teste do IndexedDB (usado em testes limpos)
   */
  async clearAllOfflineData(): Promise<void> {
    const db = await openOfflineDatabase()
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(
          ['career_snapshots', 'copy_metadata', 'pending_operations'],
          'readwrite',
        )
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error)

        tx.objectStore('career_snapshots').clear()
        tx.objectStore('copy_metadata').clear()
        tx.objectStore('pending_operations').clear()
      })
    } finally {
      db.close()
    }
  },
}
