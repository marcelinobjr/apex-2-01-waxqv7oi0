/**
 * APEX GP MANAGER 2.0 — TAREFA OFFLINE-01A
 * Camada de Armazenamento Local Tipada (IndexedDB Nativo sem Libs Externas).
 *
 * Responsável por:
 * - Abertura e migração de schema do banco IndexedDB `apex_gp_offline_db` (v1)
 * - 3 Object Stores logicamente separados:
 *   1. `career_snapshots`: Snapshots imutáveis e versionados da carreira (keyPath: `[userId, careerId, localRevision]`)
 *   2. `copy_metadata`: Metadados da cópia local mais recente (keyPath: `[userId, careerId]`)
 *   3. `pending_operations`: Outbox de operações pendentes para sincronização futura (keyPath: `id`, índices `by_career`, `by_status`)
 * - Operações atômicas transacionais (snapshot + metadata na mesma transação)
 * - Tratamento de integridade, hash SHA-256 e quotas de armazenamento
 */

import { APP_CANONICAL_VERSION, APP_ENGINE_VERSION } from '@/config/version'

export const OFFLINE_DB_NAME = 'apex_gp_offline_db'
export const OFFLINE_DB_VERSION = 1
export const OFFLINE_SCHEMA_VERSION = 1
export const APP_VERSION = APP_CANONICAL_VERSION
export const ENGINE_VERSION = APP_ENGINE_VERSION

export interface LocalCopyMetadata {
  /**
   * Chave composta única [userId, careerId]
   */
  userId: string
  careerId: string

  /**
   * Revisão local sequencial incrementada a cada snapshot confirmado
   */
  localRevision: number

  /**
   * Versão do schema de dados local
   */
  localSchemaVersion: number

  /**
   * Versões da aplicação e motor de corrida
   */
  appVersion: string
  engineVersion: string

  /**
   * Identificação da carreira e proprietário
   */
  careerName: string
  managedTeamId: string
  managedTeamName: string
  ownerUserId: string

  /**
   * Estado esportivo no momento da captura
   */
  seasonYear: number
  currentRound: number
  totalRounds: number

  /**
   * Versões de regulamentos utilizados
   */
  rulesetVersion: string
  engineWearMultiplier: number
  aeroWearMultiplier: number
  rookieMaxAge: number
  rookieFpFineUsd: number

  /**
   * Data/hora ISO da captura
   */
  capturedAt: string

  /**
   * Identificação das coleções e dados de origem capturados
   */
  sourceCollections: string[]
  recordCounts: {
    careers: number
    career_state: number
    seasons: number
    season_events: number
    car_components: number
    career_receipts: number
    proceduralDrivers: number
  }

  /**
   * Hash de integridade SHA-256 calculado no navegador sobre o payload dos dados
   * NOTA: Este hash comprova a integridade do conteúdo local e NÃO representa
   * revisão autoritativa do servidor.
   */
  contentIntegrityHash: string

  /**
   * Indicador se a cópia foi completada com sucesso ou marcada como incompleta
   */
  isComplete: boolean
  incompletionReasons?: string[]

  /**
   * Timestamp da última tentativa de verificação ou acesso
   */
  lastVerifiedAt?: string
}

export interface CareerOfflineSnapshotData {
  careers: Record<string, unknown> // CareerRecord
  career_state: Record<string, unknown> | null // CareerStateRecord
  seasons: Record<string, unknown>[] // SeasonRecord[]
  season_events: Record<string, unknown>[] // SeasonEventRecord[]
  car_components: Record<string, unknown>[] // CarComponentRecord[]
  career_receipts: Record<string, unknown>[] // CareerReceiptRecord[]
  /**
   * Pilotos procedurais salvos (contracts_ledger.generatedRookies)
   * Preservados para reconstrução do rookieRegistry sem rodar gerador novamente
   */
  proceduralDrivers: Record<string, unknown>[]
  /**
   * Referências auxiliares necessárias (regras congeladas, calendário congelado, configs)
   */
  rulesFrozen?: Record<string, unknown>
  calendarFrozen?: Record<string, unknown>
}

export interface CareerOfflineSnapshotRecord {
  /**
   * Chave primária composta [userId, careerId, localRevision]
   */
  userId: string
  careerId: string
  localRevision: number

  /**
   * Metadados da revisão específica
   */
  capturedAt: string
  contentIntegrityHash: string
  isComplete: boolean

  /**
   * Conteúdo canônico serializável dos dados da carreira
   */
  data: CareerOfflineSnapshotData
}

export interface PendingOperationRecord {
  id: string
  userId: string
  careerId: string
  operationType: string
  idempotencyKey: string
  payload: Record<string, unknown>
  status:
    | 'PENDING'
    | 'SYNCING'
    | 'SYNCED'
    | 'CONFLICT'
    | 'FAILED'
    | 'APPLIED'
    | 'RESOLVED_LOCAL'
    | 'RESOLVED_SERVER'
    | 'RESOLVED_MERGE'
    | 'DISCARDED'
  createdAt: string
  updatedAt: string
  retryCount: number
  errorDetails?: string
}

export interface StorageAvailabilityReport {
  supported: boolean
  persisted: boolean
  quotaBytes?: number
  usageBytes?: number
  usagePercent?: number
  errorMessage?: string
}

/**
 * Abre e inicializa a conexão com o banco IndexedDB de forma assíncrona
 */
export function openOfflineDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      return reject(new Error('IndexedDB não suportado neste ambiente.'))
    }

    const request = indexedDB.open(OFFLINE_DB_NAME, OFFLINE_DB_VERSION)

    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result

      // 1. Store de snapshots: identificado por [userId, careerId, localRevision]
      if (!db.objectStoreNames.contains('career_snapshots')) {
        const snapshotStore = db.createObjectStore('career_snapshots', {
          keyPath: ['userId', 'careerId', 'localRevision'],
        })
        snapshotStore.createIndex('by_user_career', ['userId', 'careerId'], { unique: false })
        snapshotStore.createIndex('by_career', 'careerId', { unique: false })
      }

      // 2. Store de metadados: identificado por [userId, careerId]
      if (!db.objectStoreNames.contains('copy_metadata')) {
        const metaStore = db.createObjectStore('copy_metadata', {
          keyPath: ['userId', 'careerId'],
        })
        metaStore.createIndex('by_user', 'userId', { unique: false })
        metaStore.createIndex('by_career', 'careerId', { unique: false })
      }

      // 3. Store de operações pendentes (outbox para fase futura de sync)
      if (!db.objectStoreNames.contains('pending_operations')) {
        const outboxStore = db.createObjectStore('pending_operations', {
          keyPath: 'id',
        })
        outboxStore.createIndex('by_career', ['userId', 'careerId'], { unique: false })
        outboxStore.createIndex('by_status', 'status', { unique: false })
        outboxStore.createIndex('by_idempotency', 'idempotencyKey', { unique: true })
      }
    }

    request.onsuccess = () => {
      resolve(request.result)
    }

    request.onerror = () => {
      reject(request.error || new Error('Falha ao abrir o IndexedDB offline.'))
    }

    request.onblocked = () => {
      console.warn('[IndexedDB] Abertura de banco bloqueada por outra aba/conexão aberta.')
    }
  })
}

/**
 * Calcula o hash SHA-256 do conteúdo serializado via SubtleCrypto (ou fallback determinístico)
 */
export async function computeContentHash(data: unknown): Promise<string> {
  const jsonString = JSON.stringify(data)
  if (
    typeof crypto !== 'undefined' &&
    crypto.subtle &&
    typeof crypto.subtle.digest === 'function'
  ) {
    try {
      const encoder = new TextEncoder()
      const dataBuffer = encoder.encode(jsonString)
      const hashBuffer = await crypto.subtle.digest('SHA-256', dataBuffer)
      const hashArray = Array.from(new Uint8Array(hashBuffer))
      return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('')
    } catch {
      // Fallback abaixo
    }
  }

  // Fallback FNV-1a 64-bit hexadecimal caso SubtleCrypto não esteja disponível (ex: HTTP inseguro antigo)
  let h1 = 0x811c9dc5
  let h2 = 0x811c9dc5
  for (let i = 0; i < jsonString.length; i++) {
    const ch = jsonString.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 16777619)
    h2 = Math.imul(h2 ^ (ch >> 8), 16777619)
  }
  return `h_${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`
}

/**
 * Consulta a disponibilidade, persistência e quota do armazenamento no navegador
 */
export async function checkStorageAvailability(): Promise<StorageAvailabilityReport> {
  if (typeof indexedDB === 'undefined') {
    return {
      supported: false,
      persisted: false,
      errorMessage: 'IndexedDB não é suportado pelo seu navegador.',
    }
  }

  let persisted = false
  let quotaBytes: number | undefined
  let usageBytes: number | undefined
  let usagePercent: number | undefined

  try {
    if (typeof navigator !== 'undefined' && navigator.storage) {
      if (typeof navigator.storage.persisted === 'function') {
        persisted = await navigator.storage.persisted()
      }
      if (typeof navigator.storage.estimate === 'function') {
        const estimate = await navigator.storage.estimate()
        quotaBytes = estimate.quota
        usageBytes = estimate.usage
        if (quotaBytes && usageBytes) {
          usagePercent = Math.round((usageBytes / quotaBytes) * 1000) / 10
        }
      }
    }
  } catch (err) {
    console.warn('Erro ao consultar estimativa de armazenamento do navegador:', err)
  }

  return {
    supported: true,
    persisted,
    quotaBytes,
    usageBytes,
    usagePercent,
  }
}

/**
 * Solicita persistência durável via navigator.storage.persist() (ação explícita do usuário)
 */
export async function requestStoragePersistence(): Promise<boolean> {
  try {
    if (
      typeof navigator !== 'undefined' &&
      navigator.storage &&
      typeof navigator.storage.persist === 'function'
    ) {
      return await navigator.storage.persist()
    }
  } catch (err) {
    console.warn('Não foi possível solicitar persistência ao navegador:', err)
  }
  return false
}
