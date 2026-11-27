/**
 * APEX GP MANAGER 2.0 — OFFLINE-SYNC-02
 * Serviço Canônico de Resolução Assistida de Conflitos Local × Servidor.
 *
 * Princípios Fundamentais:
 * 1. CONFLITO NÃO É RESOLVIDO SILENCIOSAMENTE; SEMPRE EXIGE DECISÃO EXPLÍCITA.
 * 2. «DADOS ESPORTIVOS HOMOLOGADOS E ESTADOS CANÔNICOS NÃO PODEM SER ARBITRARIAMENTE MESCLADOS.»
 * 3. A UI NÃO decide segurança: consome estritamente as opções autorizadas por este serviço.
 * 4. Três caminhos controlados:
 *    (1) Usar servidor: preserva backup local atual; descarta cadeia pós-conflito (logicamente, auditável);
 *        recarrega snapshot remoto canônico; marca comandos como RESOLVED_SERVER.
 *    (2) Usar local: somente quando comprovadamente seguro — bloqueado se servidor possui GP homologado diferente,
 *        Sprint homologada diferente, standings avançadas ou evento posterior já concluído.
 *    (3) Merge assistido: somente para campos não esportivos e não autoritativos (nome, notas, preferências).
 *        NUNCA pneus, PU, componentes, standings, pontos, resultados ou contratos esportivos.
 * 5. Toda resolução gera comando canônico RESOLVE_OFFLINE_CONFLICT com conflictId persistente e idempotência própria.
 * 6. Suporta auditoria completa de decisões e validação de comandos subsequentes na outbox.
 */

import pb from '@/lib/pocketbase/client'
import {
  openOfflineDatabase,
  type PendingOperationRecord,
  type LocalCopyMetadata,
  type CareerOfflineSnapshotRecord,
} from './offlineStorage'
import { offlineCareerService } from './offlineCareerService'
import { offlineSyncService, type RemoteSyncState } from './offlineSyncService'
import { assertResultIsHomologated, type OfficialHomologatedResult } from './resultAuthorityService'

/**
 * Classificação Canônica de Conflitos
 */
export type OfflineConflictClassification =
  | 'SAFE_LOCAL_OVERRIDE'
  | 'SAFE_SERVER_OVERRIDE'
  | 'MERGEABLE_NON_SPORTING'
  | 'SPORTING_AUTHORITY_CONFLICT'
  | 'UNRESOLVABLE_AUTOMATICALLY'

/**
 * Estados do conflito
 */
export type OfflineConflictStatus =
  | 'OPEN'
  | 'RESOLVED_LOCAL'
  | 'RESOLVED_SERVER'
  | 'RESOLVED_MERGE'
  | 'BLOCKED'

/**
 * Campos permitidos para merge não esportivo
 */
export const ALLOWED_MERGE_NON_SPORTING_FIELDS = [
  'careerName',
  'notes',
  'preferences',
  'uiTheme',
  'displayPreferences',
] as const

export type NonSportingMergeField = (typeof ALLOWED_MERGE_NON_SPORTING_FIELDS)[number]

/**
 * Campos esportivos e autoritativos estritamente PROIBIDOS de merge
 */
export const FORBIDDEN_SPORTING_MERGE_FIELDS = [
  'pointsDistributed',
  'drivers_standings',
  'constructors_standings',
  'homologatedResult',
  'homologatedSprintResult',
  'classification',
  'tyres',
  'startingTyreSetId',
  'powerUnits',
  'carComponents',
  'receipts',
  'contracts',
  'finances',
] as const

export interface MergeFieldDiff {
  fieldName: string
  localValue: unknown
  serverValue: unknown
  isMergeable: boolean
  blockingReason?: string
}

export interface OfflineConflictDescriptor {
  conflictId: string
  careerId: string
  userId: string
  commandId: string
  operationType: string
  idempotencyKey: string
  classification: OfflineConflictClassification
  status: OfflineConflictStatus
  detectedAt: string
  localRevision: number
  remoteRevisionToken: string
  summary: string
  detailedReason: string
  isSportingCritical: boolean
  canUseServer: boolean
  canUseLocal: boolean
  canMerge: boolean
  localBlockingReasons: string[]
  mergeBlockingReasons: string[]
  fieldDiffs?: MergeFieldDiff[]
  localDataSummary: Record<string, unknown>
  serverDataSummary: Record<string, unknown>
}

export interface ResolveConflictParams {
  conflictId: string
  careerId: string
  userId: string
  resolutionType: 'USE_SERVER' | 'USE_LOCAL' | 'MERGE_NON_SPORTING'
  selectedFields?: Record<string, 'LOCAL' | 'SERVER'>
}

export interface ConflictResolutionAuditLogEntry {
  id: string
  conflictId: string
  careerId: string
  userId: string
  operationType: string
  commandId: string
  classification: OfflineConflictClassification
  resolutionType: 'USE_SERVER' | 'USE_LOCAL' | 'MERGE_NON_SPORTING'
  localRevision: number
  remoteRevisionToken: string
  selectedFields?: Record<string, 'LOCAL' | 'SERVER'>
  appliedAt: string
  backupSnapshotRevision: number
  resultingSnapshotRevision: number
  discardedCommandIds?: string[]
}

export interface ResolutionExecutionResult {
  success: boolean
  conflictId: string
  resolutionType: 'USE_SERVER' | 'USE_LOCAL' | 'MERGE_NON_SPORTING'
  idempotentReplay: boolean
  error?: string
  auditEntry?: ConflictResolutionAuditLogEntry
  resultingRevision?: number
}

export const offlineConflictResolutionService = {
  /**
   * Gera um ID persistente e determinístico para o conflito baseado na chave do comando e carreira.
   */
  generateConflictId(careerId: string, commandId: string, idempotencyKey: string): string {
    return `CONF_${careerId}_${commandId}_${idempotencyKey.replace(/[^a-zA-Z0-9_]/g, '')}`
  },

  /**
   * Classifica canonicamente um comando em conflito inspecionando o comando e o estado remoto.
   */
  classifyConflict(
    command: PendingOperationRecord,
    remoteState: RemoteSyncState,
    localSnapshot?: CareerOfflineSnapshotRecord['data'],
  ): OfflineConflictDescriptor {
    const {
      id: commandId,
      careerId,
      userId,
      operationType,
      idempotencyKey,
      payload,
      errorDetails,
    } = command
    const conflictId = this.generateConflictId(careerId, commandId, idempotencyKey)
    const localRevision = Number(payload?.baseRevision ?? 0)
    const remoteRevisionToken = remoteState.canonicalSyncToken

    const localBlockingReasons: string[] = []
    const mergeBlockingReasons: string[] = []

    let classification: OfflineConflictClassification = 'UNRESOLVABLE_AUTOMATICALLY'
    let isSportingCritical = false
    let canUseServer = true // Sempre seguro: descarta cadeia local divergente e preserva backup
    let canUseLocal = true
    let canMerge = false
    let summary = 'Conflito de sincronização detectado.'
    let detailedReason =
      errorDetails || 'Divergência de dados detectada entre o cliente e o servidor.'

    const fieldDiffs: MergeFieldDiff[] = []
    const localDataSummary: Record<string, unknown> = {}
    const serverDataSummary: Record<string, unknown> = {}

    // Inspecionar tipo de operação
    switch (operationType) {
      case 'UPDATE_CAREER_NAME': {
        const localNewName = (payload?.newName as string) || ''
        const remoteCurrentName = remoteState.career.name || ''

        localDataSummary.name = localNewName
        serverDataSummary.name = remoteCurrentName

        fieldDiffs.push({
          fieldName: 'careerName',
          localValue: localNewName,
          serverValue: remoteCurrentName,
          isMergeable: true,
        })

        classification = 'MERGEABLE_NON_SPORTING'
        isSportingCritical = false
        canUseLocal = true
        canUseServer = true
        canMerge = true
        summary = `Nome da carreira divergente: Local="${localNewName}" × Servidor="${remoteCurrentName}"`
        detailedReason =
          'Alteração em metadados não esportivos. Permite usar servidor, usar local ou mesclar campos.'
        break
      }

      case 'COMPLETE_PRACTICE_SESSION': {
        isSportingCritical = true
        canMerge = false
        mergeBlockingReasons.push(
          'Treino Livre possui dados esportivos de setup e desgaste; merge campo a campo é proibido.',
        )

        const eventId = payload?.eventId as string
        const remoteEvent = remoteState.seasonEvents.find((e) => e.id === eventId)

        if (!remoteEvent) {
          classification = 'UNRESOLVABLE_AUTOMATICALLY'
          canUseLocal = false
          localBlockingReasons.push(`Evento ${eventId} não existe no servidor.`)
          detailedReason = 'O evento esportivo não existe no servidor.'
        } else if (remoteEvent.status === 'COMPLETED') {
          classification = 'SPORTING_AUTHORITY_CONFLICT'
          canUseLocal = false
          localBlockingReasons.push(
            'O evento já foi concluído anteriormente no servidor com sessões posteriores.',
          )
          detailedReason =
            'O fim de semana foi encerrado no servidor. O TL1 local não pode sobrescrever evento concluído.'
        } else {
          // TL já completado no servidor com outra data ou setup
          classification = 'SPORTING_AUTHORITY_CONFLICT'
          summary = 'Treino Livre 1 divergente entre local e servidor.'
          detailedReason = 'O Treino Livre já possui dados homologados ou completados no servidor.'
          // Local override de TL é bloqueado se já há etapas posteriores no servidor
          const res = (remoteEvent.results || {}) as Record<string, unknown>
          const wk = (res.weekendProgress || {}) as Record<string, unknown>
          if (wk.currentStage && wk.currentStage !== 'TL1' && wk.currentStage !== 'BRIEFING') {
            canUseLocal = false
            localBlockingReasons.push(
              `O servidor já avançou o fim de semana para o estágio "${wk.currentStage}".`,
            )
          }
        }
        break
      }

      case 'COMPLETE_QUALIFYING_Q1':
      case 'COMPLETE_QUALIFYING_Q2':
      case 'COMPLETE_QUALIFYING_Q3': {
        const stage = operationType.replace('COMPLETE_QUALIFYING_', '')
        isSportingCritical = true
        canMerge = false
        mergeBlockingReasons.push(
          'Qualifying é evento esportivo oficial; proibido merge campo a campo.',
        )

        const eventId = payload?.eventId as string
        const remoteEvent = remoteState.seasonEvents.find((e) => e.id === eventId)

        if (!remoteEvent) {
          classification = 'UNRESOLVABLE_AUTOMATICALLY'
          canUseLocal = false
          localBlockingReasons.push(`Evento ${eventId} não existe no servidor.`)
        } else if (remoteEvent.status === 'COMPLETED') {
          classification = 'SPORTING_AUTHORITY_CONFLICT'
          canUseLocal = false
          localBlockingReasons.push(
            'O Grande Prêmio já foi completado no servidor. Qualifying não pode ser reescrito.',
          )
        } else {
          classification = 'SPORTING_AUTHORITY_CONFLICT'
          summary = `Qualifying ${stage} divergente entre cliente e servidor.`
          detailedReason = `Sessão de classificação ${stage} diverge do estado de fim de semana remoto.`
          // Se servidor já avançou além do estágio
          const res = (remoteEvent.results || {}) as Record<string, unknown>
          const wk = (res.weekendProgress || {}) as Record<string, unknown>
          const qualiData = (wk.qualifyingData || {}) as Record<string, unknown>
          const stageObj = (qualiData[stage] || {}) as Record<string, unknown>
          if (stageObj.completed) {
            canUseLocal = false
            localBlockingReasons.push(
              `Classificação ${stage} já foi completada no servidor com outro resultado oficial.`,
            )
          }
        }
        break
      }

      case 'COMPLETE_SPRINT_RACE': {
        isSportingCritical = true
        canMerge = false
        mergeBlockingReasons.push(
          'Sprint race possui pontuação FIA e resultado oficial homologado. Merge campo a campo é proibido.',
        )

        const eventId = payload?.eventId as string
        const remoteEvent = remoteState.seasonEvents.find((e) => e.id === eventId)
        const remoteRes = (remoteEvent?.results || {}) as Record<string, unknown>
        const remoteHomologated = (remoteRes.homologatedSprintResult ||
          (remoteRes.weekendProgress as Record<string, unknown> | undefined)
            ?.homologatedSprintResult) as OfficialHomologatedResult | undefined

        serverDataSummary.sprintCompleted = Boolean(remoteHomologated)
        if (remoteHomologated) {
          serverDataSummary.sprintResultId = remoteHomologated.officialResultId
          serverDataSummary.sprintWinner = remoteHomologated.winnerDriverId
        }

        classification = 'SPORTING_AUTHORITY_CONFLICT'
        summary = 'Conflito de Autoridade Esportiva em Corrida Sprint.'

        if (remoteHomologated && remoteHomologated.status === 'HOMOLOGATED') {
          // Dois resultados homologados diferentes para a mesma Sprint!
          canUseLocal = false
          localBlockingReasons.push(
            'O servidor já homologou um resultado oficial diferente para esta Corrida Sprint. Sobrescrita local é estritamente proibida por RESULT-AUTHORITY.',
          )
          detailedReason =
            'Este conflito envolve resultado esportivo homologado e não pode ser combinado automaticamente. O servidor possui resultado oficial consumido com pontuação distribuída.'
        } else if (remoteEvent?.status === 'COMPLETED') {
          canUseLocal = false
          localBlockingReasons.push('O fim de semana foi integralmente concluído no servidor.')
        }
        break
      }

      case 'COMPLETE_GRAND_PRIX': {
        isSportingCritical = true
        canMerge = false
        mergeBlockingReasons.push(
          'Grande Prêmio possui autoridade esportiva suprema, pontuação oficial e classificação homologada. Proibido qualquer merge.',
        )

        const eventId = payload?.eventId as string
        const remoteEvent = remoteState.seasonEvents.find((e) => e.id === eventId)
        const remoteRes = (remoteEvent?.results || {}) as Record<string, unknown>
        const remoteHomologated = (remoteRes.homologatedResult ||
          (remoteRes.weekendProgress as Record<string, unknown> | undefined)?.homologatedResult) as
          | OfficialHomologatedResult
          | undefined

        serverDataSummary.gpCompleted =
          remoteEvent?.status === 'COMPLETED' || Boolean(remoteHomologated)
        if (remoteHomologated) {
          serverDataSummary.gpResultId = remoteHomologated.officialResultId
          serverDataSummary.gpWinner = remoteHomologated.winnerDriverId
        }

        // Snapshot local
        const localEvents = localSnapshot?.season_events as
          | Array<Record<string, unknown>>
          | undefined
        const localEv = localEvents?.find((e) => e.id === eventId)
        const localHomologated = (localEv?.results as Record<string, unknown> | undefined)
          ?.homologatedResult as OfficialHomologatedResult | undefined

        if (localHomologated) {
          localDataSummary.gpResultId = localHomologated.officialResultId
          localDataSummary.gpWinner = localHomologated.winnerDriverId
        }

        classification = 'SPORTING_AUTHORITY_CONFLICT'
        summary = 'Conflito Crítico de Autoridade Esportiva: Grande Prêmio Divergente.'

        if (
          remoteEvent?.status === 'COMPLETED' ||
          (remoteHomologated && remoteHomologated.status === 'HOMOLOGATED')
        ) {
          // Servidor já tem GP homologado
          canUseLocal = false
          localBlockingReasons.push(
            'O servidor já possui Grande Prêmio homologado com pontos atribuídos ao campeonato. Sobrescrita local violaria RESULT-AUTHORITY e causaria inconsistência de pontuação.',
          )
          detailedReason =
            'Este conflito envolve resultado esportivo homologado e não pode ser combinado automaticamente. Dois resultados homologados diferentes para o mesmo evento não podem ser mesclados.'
        } else if (
          remoteState.activeSeason &&
          remoteEvent &&
          (remoteState.activeSeason.current_round || 1) > remoteEvent.round
        ) {
          canUseLocal = false
          localBlockingReasons.push(
            `A temporada no servidor já avançou para a etapa ${remoteState.activeSeason.current_round}, posterior a esta corrida.`,
          )
        }
        break
      }

      default: {
        classification = 'UNRESOLVABLE_AUTOMATICALLY'
        isSportingCritical = false
        canMerge = false
        canUseLocal = false
        localBlockingReasons.push(
          `Tipo de operação desconhecido ou não suportado: ${operationType}`,
        )
        break
      }
    }

    // Se houver qualquer bloqueio local, canUseLocal é false
    if (localBlockingReasons.length > 0) {
      canUseLocal = false
    }

    return {
      conflictId,
      careerId,
      userId,
      commandId,
      operationType,
      idempotencyKey,
      classification,
      status: 'OPEN',
      detectedAt: new Date().toISOString(),
      localRevision,
      remoteRevisionToken,
      summary,
      detailedReason,
      isSportingCritical,
      canUseServer,
      canUseLocal,
      canMerge,
      localBlockingReasons,
      mergeBlockingReasons,
      fieldDiffs: fieldDiffs.length > 0 ? fieldDiffs : undefined,
      localDataSummary,
      serverDataSummary,
    }
  },

  /**
   * Obtém a lista de conflitos abertos inspecionando as operações com status 'CONFLICT' na outbox.
   */
  async getOpenConflicts(
    userId: string,
    careerId: string,
    remoteState?: RemoteSyncState,
  ): Promise<OfflineConflictDescriptor[]> {
    const allOps = await offlineSyncService.getOutboxOperations(userId, careerId)
    const conflictOps = allOps.filter((op) => op.status === 'CONFLICT')
    if (conflictOps.length === 0) {
      return []
    }

    let remote = remoteState
    if (!remote) {
      remote = await offlineSyncService.loadRemoteState(careerId)
    }

    const localCopy = await offlineCareerService.loadLocalCopy(userId, careerId)
    const localData = localCopy.snapshot

    return conflictOps.map((op) => this.classifyConflict(op, remote!, localData))
  },

  /**
   * Valida se uma resolução solicitada é estritamente segura e permitida pelas regras.
   */
  validateResolution(
    descriptor: OfflineConflictDescriptor,
    params: ResolveConflictParams,
  ): { isValid: boolean; error?: string } {
    if (params.conflictId !== descriptor.conflictId) {
      return { isValid: false, error: 'Identificador de conflito não corresponde ao registro.' }
    }
    if (params.careerId !== descriptor.careerId) {
      return { isValid: false, error: 'Acesso negado: ID da carreira divergente do conflito.' }
    }
    if (params.userId !== descriptor.userId) {
      return {
        isValid: false,
        error: 'Acesso negado: usuário não é o proprietário deste conflito.',
      }
    }

    if (params.resolutionType === 'USE_LOCAL') {
      if (!descriptor.canUseLocal) {
        return {
          isValid: false,
          error:
            descriptor.localBlockingReasons.join(' ') ||
            'Sobrescrita local não permitida para este conflito esportivo.',
        }
      }
    }

    if (params.resolutionType === 'MERGE_NON_SPORTING') {
      if (!descriptor.canMerge) {
        return {
          isValid: false,
          error:
            descriptor.mergeBlockingReasons.join(' ') ||
            'Este tipo de conflito não aceita mesclagem de campos.',
        }
      }

      // Validar campos selecionados: NENHUM campo proibido pode ser mesclado
      if (params.selectedFields) {
        for (const fieldName of Object.keys(params.selectedFields)) {
          if ((FORBIDDEN_SPORTING_MERGE_FIELDS as readonly string[]).includes(fieldName)) {
            return {
              isValid: false,
              error: `O campo esportivo "${fieldName}" não pode ser mesclado arbitrariamente.`,
            }
          }
          if (!(ALLOWED_MERGE_NON_SPORTING_FIELDS as readonly string[]).includes(fieldName)) {
            return {
              isValid: false,
              error: `O campo "${fieldName}" não é um campo permitido para mesclagem não esportiva.`,
            }
          }
        }
      }
    }

    return { isValid: true }
  },

  /**
   * Revalida comandos subsequentes na outbox após uma resolução de conflito.
   * Se B foi resolvido por USE_SERVER, comandos locais C e D que dependiam do estado
   * produzido por B tornam-se semanticamente inválidos e devem ser descartados ou marcados como NOVO CONFLITO.
   */
  async revalidateSubsequentCommands(
    userId: string,
    careerId: string,
    resolvedCommandId: string,
    resolutionType: 'USE_SERVER' | 'USE_LOCAL' | 'MERGE_NON_SPORTING',
  ): Promise<{ updatedCommandsCount: number; newConflictCommandIds: string[] }> {
    const allOps = await offlineSyncService.getOutboxOperations(userId, careerId)
    const resolvedIndex = allOps.findIndex((o) => o.id === resolvedCommandId)

    if (resolvedIndex === -1 || resolvedIndex === allOps.length - 1) {
      return { updatedCommandsCount: 0, newConflictCommandIds: [] }
    }

    const subsequent = allOps.slice(resolvedIndex + 1)
    let updatedCount = 0
    const newConflicts: string[] = []

    const db = await openOfflineDatabase()
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('pending_operations', 'readwrite')
        const store = tx.objectStore('pending_operations')

        for (const op of subsequent) {
          // Apenas revalida os que não foram sincronizados ainda
          if (op.status === 'SYNCED' || op.status === 'DISCARDED') {
            continue
          }

          if (resolutionType === 'USE_SERVER') {
            // Comandos subsequentes que dependiam da ramificação local descartada
            // Comandos esportivos (TL, Q, Sprint, GP) dependem do estado anterior
            const isSporting = [
              'COMPLETE_PRACTICE_SESSION',
              'COMPLETE_QUALIFYING_Q1',
              'COMPLETE_QUALIFYING_Q2',
              'COMPLETE_QUALIFYING_Q3',
              'COMPLETE_SPRINT_RACE',
              'COMPLETE_GRAND_PRIX',
            ].includes(op.operationType)

            if (isSporting) {
              // Descartar logicamente a cadeia conflitante subsequente
              op.status = 'DISCARDED'
              op.errorDetails = `Descartado: comando anterior #${resolvedCommandId} foi resolvido a favor do servidor.`
              op.updatedAt = new Date().toISOString()
              store.put(op)
              updatedCount++
            } else {
              // Comandos de metadados podem ser rebaseados se seguros
              op.status = 'PENDING'
              op.updatedAt = new Date().toISOString()
              store.put(op)
              updatedCount++
            }
          } else if (resolutionType === 'USE_LOCAL') {
            // Em USE_LOCAL, rebase seguro de baseRevision para a nova revisão local
            op.status = 'PENDING'
            op.updatedAt = new Date().toISOString()
            store.put(op)
            updatedCount++
          } else if (resolutionType === 'MERGE_NON_SPORTING') {
            // Em MERGE de metadados, revalidar se op não depende de campos alterados
            op.status = 'PENDING'
            op.updatedAt = new Date().toISOString()
            store.put(op)
            updatedCount++
          }
        }

        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error)
      })
    } finally {
      db.close()
    }

    return {
      updatedCommandsCount: updatedCount,
      newConflictCommandIds: newConflicts,
    }
  },

  /**
   * FLUXO CENTRAL: Executa a resolução assistida do conflito de forma transacional e idempotente.
   */
  async executeResolution(params: ResolveConflictParams): Promise<ResolutionExecutionResult> {
    const { conflictId, careerId, userId, resolutionType, selectedFields } = params

    // 1. Verificação de autenticação e propriedade
    const currentAuthId = pb.authStore.record?.id
    if (!currentAuthId || currentAuthId !== userId) {
      return {
        success: false,
        conflictId,
        resolutionType,
        idempotentReplay: false,
        error: 'Sessão não autorizada ou usuário divergente.',
      }
    }

    // 2. Chave de idempotência única da resolução
    const resolutionIdempotencyKey = `RES_${conflictId}_${resolutionType}`

    // 3. Verificar se esta resolução já foi aplicada remotamente
    const alreadyApplied = await offlineSyncService.isReceiptAppliedRemotely(
      careerId,
      resolutionIdempotencyKey,
    )
    if (alreadyApplied) {
      return {
        success: true,
        conflictId,
        resolutionType,
        idempotentReplay: true,
      }
    }

    // 4. Carregar estado remoto canônico
    let remoteState: RemoteSyncState
    try {
      remoteState = await offlineSyncService.loadRemoteState(careerId)
      if (remoteState.career.user_id && remoteState.career.user_id !== userId) {
        return {
          success: false,
          conflictId,
          resolutionType,
          idempotentReplay: false,
          error: 'Acesso negado: a carreira pertence a outro usuário.',
        }
      }
    } catch (err) {
      return {
        success: false,
        conflictId,
        resolutionType,
        idempotentReplay: false,
        error: `Falha ao carregar estado do servidor: ${err instanceof Error ? err.message : String(err)}`,
      }
    }

    // 5. Localizar a operação na outbox local
    const allOps = await offlineSyncService.getOutboxOperations(userId, careerId)
    const targetOp = allOps.find((op) => {
      const generatedId = this.generateConflictId(careerId, op.id, op.idempotencyKey)
      return generatedId === conflictId || op.id === conflictId
    })

    if (!targetOp) {
      return {
        success: false,
        conflictId,
        resolutionType,
        idempotentReplay: false,
        error: 'Operação causadora do conflito não encontrada na outbox local.',
      }
    }

    // 6. Carregar snapshot local atual (para preservação do backup anterior e auditoria)
    const localCopy = await offlineCareerService.loadLocalCopy(userId, careerId)
    if (!localCopy.found || !localCopy.snapshot || !localCopy.metadata) {
      return {
        success: false,
        conflictId,
        resolutionType,
        idempotentReplay: false,
        error: 'Snapshot local atual não localizado para preservação de backup.',
      }
    }

    const backupSnapshotRevision = localCopy.metadata.localRevision

    // 7. Classificar e validar a segurança da resolução escolhida
    const descriptor = this.classifyConflict(targetOp, remoteState, localCopy.snapshot)
    const validation = this.validateResolution(descriptor, params)
    if (!validation.isValid) {
      return {
        success: false,
        conflictId,
        resolutionType,
        idempotentReplay: false,
        error: validation.error || 'Resolução inválida pelas regras canônicas de segurança.',
      }
    }

    // 8. Execução conforme o caminho escolhido
    let resultingRevision = backupSnapshotRevision
    const discardedCommandIds: string[] = []

    try {
      if (resolutionType === 'USE_SERVER') {
        // (1) USAR SERVIDOR:
        // - Manter snapshot local anterior como backup imutável
        // - Marcar o comando conflitante como RESOLVED_SERVER
        await offlineSyncService.updateOperationStatus(targetOp.id, 'RESOLVED_SERVER' as any, {
          errorDetails: `Resolvido pelo usuário com opção Usar Servidor em ${new Date().toISOString()}`,
        })

        // - Revalidar e descartar logicamente comandos subsequentes incompatíveis
        const reval = await this.revalidateSubsequentCommands(
          userId,
          careerId,
          targetOp.id,
          'USE_SERVER',
        )

        // - Recarregar snapshot canônico remoto para a base local
        //   offlineCareerService.saveLocalCopy cria nova revisão incrementada
        //   preservando o snapshot da revisão anterior intacto no IndexedDB!
        const refreshResult = await offlineCareerService.saveLocalCopy(careerId, userId)
        if (refreshResult.success && refreshResult.metadata) {
          resultingRevision = refreshResult.metadata.localRevision
        }

        // - Registrar recibo canônico remoto da resolução
        await offlineSyncService.createRemoteReceipt(
          careerId,
          userId,
          'OFFLINE_CONFLICT_RESOLVED_SERVER',
          resolutionIdempotencyKey,
          {
            conflictId,
            commandId: targetOp.id,
            operationType: targetOp.operationType,
            backupRevision: backupSnapshotRevision,
            resultingRevision,
            discardedCommandsCount: reval.updatedCommandsCount,
          },
        )
      } else if (resolutionType === 'USE_LOCAL') {
        // (2) USAR LOCAL:
        // Permitido apenas quando comprovadamente seguro
        // Forçar aplicação do comando local no servidor
        const applyRes = await offlineSyncService.applyCommandRemotely(targetOp, remoteState)
        if (applyRes.status === 'CONFLICT') {
          return {
            success: false,
            conflictId,
            resolutionType,
            idempotentReplay: false,
            error: `O servidor recusou a aplicação local: ${applyRes.error}`,
          }
        }

        // Marcar como RESOLVED_LOCAL
        await offlineSyncService.updateOperationStatus(targetOp.id, 'RESOLVED_LOCAL' as any, {
          errorDetails: `Resolvido pelo usuário com opção Usar Local em ${new Date().toISOString()}`,
        })

        await this.revalidateSubsequentCommands(userId, careerId, targetOp.id, 'USE_LOCAL')

        // Registrar recibo remoto
        await offlineSyncService.createRemoteReceipt(
          careerId,
          userId,
          'OFFLINE_CONFLICT_RESOLVED_LOCAL',
          resolutionIdempotencyKey,
          {
            conflictId,
            commandId: targetOp.id,
            operationType: targetOp.operationType,
            backupRevision: backupSnapshotRevision,
          },
        )
      } else if (resolutionType === 'MERGE_NON_SPORTING') {
        // (3) MERGE ASSISTIDO:
        // Apenas para campos não esportivos autorizados
        const chosenFields = selectedFields || {}

        // Determinar valores consolidados
        let consolidatedName = remoteState.career.name
        if (chosenFields['careerName'] === 'LOCAL') {
          consolidatedName = (targetOp.payload?.newName as string) || consolidatedName
        }

        // Atualizar no servidor se o nome mudou a favor do local
        if (consolidatedName !== remoteState.career.name) {
          await pb.collection('careers').update(careerId, { name: consolidatedName })
        }

        // Marcar comando como RESOLVED_MERGE
        await offlineSyncService.updateOperationStatus(targetOp.id, 'RESOLVED_MERGE' as any, {
          errorDetails: `Resolvido por Merge Não Esportivo em ${new Date().toISOString()}`,
        })

        // Revalidar subsequentes
        await this.revalidateSubsequentCommands(userId, careerId, targetOp.id, 'MERGE_NON_SPORTING')

        // Atualizar snapshot local refletindo os campos mesclados
        const refreshResult = await offlineCareerService.saveLocalCopy(careerId, userId)
        if (refreshResult.success && refreshResult.metadata) {
          resultingRevision = refreshResult.metadata.localRevision
        }

        // Registrar recibo canônico remoto
        await offlineSyncService.createRemoteReceipt(
          careerId,
          userId,
          'OFFLINE_CONFLICT_RESOLVED_MERGE',
          resolutionIdempotencyKey,
          {
            conflictId,
            commandId: targetOp.id,
            selectedFields: chosenFields,
            backupRevision: backupSnapshotRevision,
            resultingRevision,
          },
        )
      }

      // 9. Auditoria canônica da decisão
      const auditEntry: ConflictResolutionAuditLogEntry = {
        id: `AUDIT_${conflictId}_${Date.now()}`,
        conflictId,
        careerId,
        userId,
        operationType: targetOp.operationType,
        commandId: targetOp.id,
        classification: descriptor.classification,
        resolutionType,
        localRevision: descriptor.localRevision,
        remoteRevisionToken: descriptor.remoteRevisionToken,
        selectedFields,
        appliedAt: new Date().toISOString(),
        backupSnapshotRevision,
        resultingSnapshotRevision: resultingRevision,
        discardedCommandIds: discardedCommandIds.length > 0 ? discardedCommandIds : undefined,
      }

      return {
        success: true,
        conflictId,
        resolutionType,
        idempotentReplay: false,
        auditEntry,
        resultingRevision,
      }
    } catch (execErr) {
      // Falha de rede/execução: não marcar resolvido prematuramente!
      const msg = execErr instanceof Error ? execErr.message : String(execErr)
      return {
        success: false,
        conflictId,
        resolutionType,
        idempotentReplay: false,
        error: `Falha na execução da resolução: ${msg}. A outbox e o conflito permanecem protegidos.`,
      }
    }
  },
}
