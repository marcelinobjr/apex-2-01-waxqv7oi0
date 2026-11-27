/**
 * APEX GP MANAGER 2.0 — TAREFA OFFLINE-02A
 * Serviço de Leitura e Projeção Segura da Carreira Offline para Consulta.
 *
 * Princípios e Contratos:
 * 1. SOMENTE LEITURA:
 *    - Nenhuma mutação de snapshot, outbox ou estado remoto.
 *    - Não grava no PocketBase nem altera IndexedDB.
 * 2. PROJEÇÃO A PARTIR DO SNAPSHOT:
 *    - Dados extraídos exclusivamente do snapshot persistido no IndexedDB.
 *    - Pilotos titulares resolvidos via contracts_ledger / teams_config_frozen.
 *    - Pilotos procedurais (gen_...) reconstruídos via contracts_ledger.generatedRookies / rookieRegistry.
 *    - Potencial dos pilotos OCULTO (não exposto em nenhuma propriedade ou visualização).
 * 3. CONTROLE DE ACESSO LOCAL ISOLADO:
 *    - Autorização baseada no contexto local estabelecido quando conectado.
 *    - Verifica compatibilidade de proprietário e carreira autorizada.
 *    - Não expõe snapshots de outros usuários.
 *    - Respeita logout explícito (limpa autorização de sessão sem deletar dados locais).
 */

import { offlineCareerService } from './offlineCareerService'
import { registerProceduralDrivers } from './rookieRegistry'
import { findCanonicalDriver, teams, type Driver } from '@/data/game'
import { assetsResolver } from './assetsResolver'
import { assets } from '@/lib/assets'

export const OFFLINE_AUTH_CONTEXT_KEY = 'apex_offline_authorized_context'

export interface OfflineAuthorizedContext {
  userId: string
  careerId: string
  authorizedAt: string
}

export interface OfflineDriverView {
  id: string
  name: string
  shortName: string
  countryCode?: string
  preferredNumber?: number
  portraitUrl: string
  isProcedural: boolean
  overall?: number
}

export interface OfflineEventView {
  round: number
  trackName: string
  circuitId: string
  countryCode?: string
  weekendFormat?: string
  status: string
}

export interface OfflineCareerProjection {
  careerId: string
  careerName: string
  managedTeamId: string
  managedTeamName: string
  managedTeamCode: string
  teamLogoUrl: string
  seasonYear: number
  currentRound: number
  totalRounds: number
  driver1: OfflineDriverView
  driver2: OfflineDriverView
  nextEvent: OfflineEventView | null
  isSeasonCompleted: boolean
  capturedAt: string
  localRevision: number
  contentIntegrityHash: string
  integrityVerified: boolean
  isComplete: boolean
  incompletionReasons?: string[]
  pendingOperationsCount?: number
  isTl1Eligible?: boolean
  isTl1Completed?: boolean
  isQualifyingEligible?: boolean
  isQualifyingCompleted?: boolean
  isSprintWeekend?: boolean
  isSprintEligible?: boolean
  isSprintCompleted?: boolean
  isGpEligible?: boolean
  isGpCompleted?: boolean
  currentStage?: string
}

export interface OfflineLoadResult {
  success: boolean
  projection?: OfflineCareerProjection
  unauthorized?: boolean
  notFound?: boolean
  error?: string
}

export const offlineViewService = {
  /**
   * Obtém o contexto de acesso local autorizado no dispositivo
   */
  getAuthorizedContext(): OfflineAuthorizedContext | null {
    try {
      const raw = localStorage.getItem(OFFLINE_AUTH_CONTEXT_KEY)
      if (!raw) return null
      const parsed = JSON.parse(raw) as OfflineAuthorizedContext
      if (parsed?.userId && parsed?.careerId) {
        return parsed
      }
    } catch {
      // Ignora erro de JSON
    }
    return null
  },

  /**
   * Registra a autorização local para a carreira do usuário conectado
   */
  setAuthorizedContext(userId: string, careerId: string): void {
    if (!userId || !careerId) return
    const context: OfflineAuthorizedContext = {
      userId,
      careerId,
      authorizedAt: new Date().toISOString(),
    }
    try {
      localStorage.setItem(OFFLINE_AUTH_CONTEXT_KEY, JSON.stringify(context))
    } catch (e) {
      console.warn('Falha ao persistir contexto offline em localStorage:', e)
    }
  },

  /**
   * Limpa a autorização de sessão local (executado no logout explícito)
   * NÃO apaga os snapshots salvos no IndexedDB
   */
  clearAuthorizedContext(): void {
    try {
      localStorage.removeItem(OFFLINE_AUTH_CONTEXT_KEY)
    } catch {
      // Ignora
    }
  },

  /**
   * Constrói a projeção de um piloto para consulta segura sem potencial oculto
   */
  projectDriver(driverId: string | undefined, slotNumber: number): OfflineDriverView {
    if (!driverId) {
      return {
        id: `unknown_${slotNumber}`,
        name: `Piloto ${slotNumber} (Não escalado)`,
        shortName: `P${slotNumber}`,
        portraitUrl: '/placeholder.svg',
        isProcedural: false,
      }
    }

    const resolved: Driver | undefined = findCanonicalDriver(driverId)
    const isProcedural = String(driverId).startsWith('gen_')

    if (!resolved) {
      return {
        id: driverId,
        name: isProcedural ? `Piloto Novato #${driverId.slice(-4)}` : `Piloto (${driverId})`,
        shortName: isProcedural ? 'ROO' : 'PIL',
        portraitUrl: assetsResolver.driver(driverId) || '/placeholder.svg',
        isProcedural,
      }
    }

    return {
      id: resolved.id,
      name: resolved.nome,
      shortName: resolved.sigla || resolved.sobrenome?.slice(0, 3).toUpperCase() || 'PIL',
      countryCode: resolved.codigoPais,
      preferredNumber: resolved.numeroPreferido,
      portraitUrl: resolved.imagem || assetsResolver.driver(resolved.id) || '/placeholder.svg',
      isProcedural,
      overall: resolved.overall,
      // NOTA REGULAMENTAR: Atributos de potencial (potentialMax / developmentRate)
      // foram OMITIDOS deliberadamente por decisão de projeto APEX.
    }
  },

  /**
   * Carrega a cópia local do IndexedDB e projeta os dados para exibição somente consulta
   */
  async loadCareerProjection(requestedCareerId?: string): Promise<OfflineLoadResult> {
    const authContext = this.getAuthorizedContext()

    if (!authContext) {
      return {
        success: false,
        unauthorized: true,
        error:
          'Nenhum contexto de acesso local autorizado foi encontrado. Conecte-se com sua conta para selecionar e autorizar a cópia local.',
      }
    }

    // Se um careerId foi solicitado via URL ou parâmetro, validar contra o contexto autorizado
    const careerId = requestedCareerId || authContext.careerId
    if (careerId !== authContext.careerId) {
      return {
        success: false,
        unauthorized: true,
        error:
          'Acesso negado: a carreira solicitada não corresponde à carreira autorizada para esta sessão local.',
      }
    }

    const userId = authContext.userId

    // 1. Carregar do IndexedDB sem fazer chamadas ao PocketBase
    const loadResult = await offlineCareerService.loadLocalCopy(userId, careerId)

    if (!loadResult.found || !loadResult.snapshot) {
      return {
        success: false,
        notFound: true,
        error:
          loadResult.error ||
          'Cópia local não encontrada no armazenamento deste dispositivo. Salve uma cópia enquanto conectado para consultá-la sem internet.',
      }
    }

    const { snapshot, metadata, integrityVerified } = loadResult

    // 2. Reconstruir pilotos procedurais a partir do contracts_ledger.generatedRookies ou snapshot.proceduralDrivers
    const stateRecord = (snapshot.career_state || {}) as Record<string, unknown>
    const contractsLedger = (stateRecord.contracts_ledger || {}) as Record<string, unknown>
    const generatedRookies = Array.isArray(contractsLedger.generatedRookies)
      ? (contractsLedger.generatedRookies as Driver[])
      : Array.isArray(snapshot.proceduralDrivers)
        ? (snapshot.proceduralDrivers as unknown as Driver[])
        : []

    if (generatedRookies.length > 0) {
      registerProceduralDrivers(generatedRookies)
    }

    // 3. Resolver identificação e equipe da carreira
    const careerRec = snapshot.careers as Record<string, unknown>
    const managedTeamId =
      (careerRec.managed_team_id as string) || (metadata?.managedTeamId as string) || ''
    const teamObj = teams.find((t) => t.id === managedTeamId)
    const managedTeamName = teamObj?.nome || managedTeamId || 'Equipe'
    const managedTeamCode = teamObj?.codigo || 'GP'
    const teamLogoUrl = assetsResolver.teamEmblem(managedTeamId)

    // 4. Temporada e Rodada
    const seasonYear =
      (metadata?.seasonYear as number) ||
      (careerRec.current_year as number) ||
      (careerRec.initial_year as number) ||
      2026
    const seasonsList = Array.isArray(snapshot.seasons) ? snapshot.seasons : []
    const currentSeason = seasonsList.find((s) => s.year === seasonYear) || seasonsList[0] || {}

    const currentRound =
      (currentSeason.current_round as number) || (metadata?.currentRound as number) || 1
    const totalRounds =
      (currentSeason.total_rounds as number) || (metadata?.totalRounds as number) || 24

    // 5. Pilotos Titulares
    const d1Contract = (contractsLedger.driver1 || {}) as Record<string, unknown>
    const d2Contract = (contractsLedger.driver2 || {}) as Record<string, unknown>

    // Fallback para teams_config_frozen
    const teamsConfigFrozen = (careerRec.teams_config_frozen || []) as Array<{
      teamId: string
      driver1Id?: string
      driver2Id?: string
    }>
    const frozenTeam = teamsConfigFrozen.find((tc) => tc.teamId === managedTeamId)

    const rawD1Id = (d1Contract.driverId as string) || frozenTeam?.driver1Id
    const rawD2Id = (d2Contract.driverId as string) || frozenTeam?.driver2Id

    const driver1 = this.projectDriver(rawD1Id, 1)
    const driver2 = this.projectDriver(rawD2Id, 2)

    // 6. Próximo Evento do Calendário (ainda não concluído)
    const eventsList = Array.isArray(snapshot.season_events)
      ? (snapshot.season_events as Array<Record<string, unknown>>)
      : []

    // Filtrar eventos da temporada corrente e ordenar por round
    const sortedEvents = eventsList
      .filter((ev) => {
        if (!ev) return false
        // Se houver vínculo com season_id, verificar se pertence à season atual
        if (ev.season_id && currentSeason.id && ev.season_id !== currentSeason.id) {
          return false
        }
        return true
      })
      .sort((a, b) => ((a.round as number) || 0) - ((b.round as number) || 0))

    // Próximo evento não concluído
    const pendingEvent = sortedEvents.find(
      (ev) => ev.status !== 'COMPLETED' && ev.status !== 'FINISHED',
    )

    let nextEvent: OfflineEventView | null = null
    let isSeasonCompleted = false

    if (pendingEvent) {
      nextEvent = {
        round: (pendingEvent.round as number) || currentRound,
        trackName:
          (pendingEvent.track_name as string) || (pendingEvent.circuit_id as string) || 'Circuito',
        circuitId: (pendingEvent.circuit_id as string) || '',
        countryCode: (pendingEvent.country_code as string) || undefined,
        weekendFormat: (pendingEvent.weekend_format as string) || 'STANDARD',
        status: (pendingEvent.status as string) || 'SCHEDULED',
      }
    } else if (sortedEvents.length > 0) {
      // Todos os eventos foram concluídos
      isSeasonCompleted = true
    }

    const capturedAt =
      metadata?.capturedAt || (snapshot.careers?.updated as string) || new Date().toISOString()
    const localRevision = metadata?.localRevision || 1
    const contentIntegrityHash = metadata?.contentIntegrityHash || ''
    const isComplete = metadata?.isComplete ?? true
    const incompletionReasons = metadata?.incompletionReasons

    // Consultar contagem de operações pendentes na outbox
    let pendingOperationsCount = 0
    try {
      pendingOperationsCount = await offlineCareerService.countPendingOperations(userId, careerId)
    } catch {
      pendingOperationsCount = 0
    }

    // Avaliar elegibilidade do TL1 e Qualifying no próximo evento
    let isTl1Eligible = false
    let isTl1Completed = false
    let isQualifyingEligible = false
    let isQualifyingCompleted = false
    let currentStage = 'BRIEFING'
    if (pendingEvent) {
      const wkProgress = (pendingEvent.results as Record<string, unknown> | undefined)
        ?.weekendProgress as
        | {
            currentStage?: string
            freePracticeData?: { TL1?: { completed?: boolean } }
            qualifyingData?: {
              Q1?: { completed?: boolean }
              Q2?: { completed?: boolean }
              Q3?: { completed?: boolean }
            }
            officialGrid?: unknown[]
          }
        | undefined
      currentStage = wkProgress?.currentStage || 'BRIEFING'
      isTl1Completed = Boolean(wkProgress?.freePracticeData?.TL1?.completed)
      isTl1Eligible = !isTl1Completed && (currentStage === 'BRIEFING' || currentStage === 'TL1')

      const isQ3Completed =
        Boolean(wkProgress?.qualifyingData?.Q3?.completed) ||
        Boolean(wkProgress?.officialGrid && wkProgress.officialGrid.length > 0)
      isQualifyingCompleted =
        isQ3Completed ||
        currentStage === 'Grid' ||
        currentStage === 'Strategy' ||
        currentStage === 'Corrida'
      // Elegível para Qualifying se estiver em Q1, Q2 ou Q3, ou se TL1 foi concluído e está no ponto de transição
      isQualifyingEligible =
        !isQualifyingCompleted &&
        (currentStage === 'Q1' ||
          currentStage === 'Q2' ||
          currentStage === 'Q3' ||
          (isTl1Completed &&
            (currentStage === 'TL2' ||
              currentStage === 'TL3' ||
              currentStage === 'BRIEFING' ||
              currentStage === 'Q1')))

      // Avaliação de Corrida Sprint (OFFLINE-05)
      const isSprintWeekend = pendingEvent.weekend_format === 'SPRINT'
      const wkResults = (pendingEvent.results || {}) as Record<string, unknown>
      const isSprintCompleted = Boolean(
        (wkProgress as any)?.sprintResult ||
        wkResults.sprintResult ||
        currentStage === 'Resultado Sprint',
      )

      // Sprint elegível apenas se for evento SPRINT, sprint ainda não foi completada,
      // e está nos estágios da Sprint (GridSprint, Sprint, ou após SQ3)
      const isSprintEligible =
        isSprintWeekend &&
        !isSprintCompleted &&
        (currentStage === 'GridSprint' ||
          currentStage === 'Sprint' ||
          Boolean((wkProgress as any)?.qualifyingData?.SQ3?.completed) ||
          Boolean((wkProgress as any)?.sprintGrid?.length > 0))

      // Avaliação de Grande Prêmio (OFFLINE-06)
      const isGpCompleted = Boolean(
        currentStage === 'COMPLETED' ||
        pendingEvent.status === 'COMPLETED' ||
        wkResults.raceResult ||
        wkResults.homologatedResult ||
        (wkProgress as any)?.homologatedResult,
      )

      const isGpEligible =
        !isGpCompleted &&
        (isQualifyingCompleted ||
          currentStage === 'Grid' ||
          currentStage === 'Strategy' ||
          currentStage === 'Corrida')

      return {
        success: true,
        projection: {
          careerId,
          careerName: (careerRec.name as string) || 'Carreira Sem Nome',
          managedTeamId,
          managedTeamName,
          managedTeamCode,
          teamLogoUrl,
          seasonYear,
          currentRound,
          totalRounds,
          driver1,
          driver2,
          nextEvent,
          isSeasonCompleted,
          capturedAt,
          localRevision,
          contentIntegrityHash,
          integrityVerified,
          isComplete,
          incompletionReasons,
          pendingOperationsCount,
          isTl1Eligible,
          isTl1Completed,
          isQualifyingEligible,
          isQualifyingCompleted,
          isSprintWeekend,
          isSprintEligible,
          isSprintCompleted,
          isGpEligible,
          isGpCompleted,
          currentStage,
        },
      }
    }

    return {
      success: true,
      projection: {
        careerId,
        careerName: (careerRec.name as string) || 'Carreira Sem Nome',
        managedTeamId,
        managedTeamName,
        managedTeamCode,
        teamLogoUrl,
        seasonYear,
        currentRound,
        totalRounds,
        driver1,
        driver2,
        nextEvent,
        isSeasonCompleted,
        capturedAt,
        localRevision,
        contentIntegrityHash,
        integrityVerified,
        isComplete,
        incompletionReasons,
        pendingOperationsCount,
        isTl1Eligible,
        isTl1Completed,
        isQualifyingEligible,
        isQualifyingCompleted,
        currentStage,
      },
    }
  },
}
