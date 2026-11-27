/**
 * APEX GP MANAGER 2.0 — transfersHistoryService.ts
 *
 * Serviço Canônico de Histórico de Movimentações do Mercado (TRANSFERS-PAGE-01).
 *
 * Princípios Arquiteturais:
 * 1. Camada de consulta, agregação, normalização e apresentação — NUNCA cria novo motor de mercado.
 * 2. Consome dados persistidos: driver_contracts, aiMarketHistory, receipts de virada,
 *    driverLifecycles, academyDrivers e feederState.
 * 3. DTO Unificado com enum estrito de TransferEventType.
 * 4. Deduplicação e normalização canônica:
 *    - Se piloto saiu de A e assinou B no mesmo ciclo => consolidado em TRANSFER único (A -> B).
 *    - Se assinou vindo de free agent => SIGNING.
 *    - Se apenas saiu sem assinar => RELEASE.
 *    - Se renovou na mesma equipe => RENEWAL (nunca TRANSFER).
 * 5. Omissão estrita de dados internos ocultos (potentialMax, developmentRate, seed, internal scores).
 */

import pb from '@/lib/pocketbase/client'
import { teams, findCanonicalDriver, Driver } from '@/data/game'
import {
  resolveCanonicalDriverName,
  resolveCanonicalTeamIdentity,
} from '@/services/canonicalNameResolver'
import { CareerRecord, CareerStateRecord, CareerReceiptRecord } from '@/services/career'
import { DriverContractRecord } from '@/services/driverMarketService'
import { AiMarketTransactionRecord } from '@/services/aiDriverMarketService'

export type TransferEventType =
  | 'SIGNING'
  | 'TRANSFER'
  | 'RENEWAL'
  | 'RELEASE'
  | 'PROMOTION_RESERVE'
  | 'PROMOTION_ACADEMY'
  | 'ROOKIE_ENTRY'
  | 'ROLE_CHANGE'
  | 'RETIREMENT'
  | 'TEAM_REPLACEMENT'

export interface TransferEventDTO {
  id: string
  careerId: string
  season: number
  eventDate: string
  eventType: TransferEventType
  driverId: string | null
  driverName: string | null
  fromTeamId: string | null
  fromTeamName: string | null
  toTeamId: string | null
  toTeamName: string | null
  previousRole: string | null
  newRole: string | null
  contractId: string | null
  reasonCode: string | null
  source: string
  createdAt: string
  salaryAnnual?: number | null
  durationYears?: number | null
  details?: {
    age?: number | null
    seasonsCompleted?: number | null
    replacedTeamId?: string | null
    replacedTeamName?: string | null
    newTeamId?: string | null
    newTeamName?: string | null
    message?: string | null
    isPlayerInvolved?: boolean
  }
}

export interface TransferHistoryFilter {
  season?: number | 'ALL'
  teamId?: string | 'ALL'
  eventType?: TransferEventType | 'ALL'
  driverQuery?: string
  myTeamOnly?: boolean
  page?: number
  pageSize?: number
}

export interface TransferHistoryResult {
  events: TransferEventDTO[]
  total: number
  page: number
  pageSize: number
  availableSeasons: number[]
  availableTeams: Array<{ id: string; name: string }>
}

function resolveTeamName(teamId: string | null | undefined): string | null {
  if (!teamId) return null
  // SEASON-2027-NAMES-REPAIR-01: delega ao resolutor canônico central
  // (catálogo estático → coleção teams display_name → fallback ID).
  return resolveCanonicalTeamIdentity(teamId)?.name || teamId
}

function resolveDriverName(driverId: string | null | undefined): string | null {
  if (!driverId) return null
  // SEASON-2027-NAMES-REPAIR-01: delega ao resolutor canônico central.
  return resolveCanonicalDriverName(driverId)
}

// Cache em memória indexado por careerId
const transfersCache = new Map<string, { timestamp: number; events: TransferEventDTO[] }>()

export const transfersHistoryService = {
  /**
   * Limpa cache de transferências (útil para testes ou após nova transição)
   */
  clearCache(careerId?: string): void {
    if (careerId) {
      transfersCache.delete(careerId)
    } else {
      transfersCache.clear()
    }
  },

  /**
   * Constrói e agrega os eventos canônicos a partir de estruturas de dados existentes.
   * Puramente determinístico e reutilizável por testes in-memory.
   */
  aggregateTransferEventsFromData(params: {
    career: CareerRecord
    careerState?: CareerStateRecord | null
    contracts?: DriverContractRecord[]
    receipts?: CareerReceiptRecord[]
  }): TransferEventDTO[] {
    const { career, careerState, contracts = [], receipts = [] } = params
    const careerId = career.id
    const managedTeamId = career.managed_team_id
    const rawEvents: TransferEventDTO[] = []

    // 1. Processar aiMarketHistory do contracts_ledger ou recibos
    const aiTxList: AiMarketTransactionRecord[] = [
      ...((careerState?.contracts_ledger?.aiMarketHistory || []) as AiMarketTransactionRecord[]),
    ]

    // Também conferir recibos AI_SEASON_MARKET_COMPLETED / AI_DRIVER_SIGNING
    receipts.forEach((r) => {
      if (r.action_type === 'AI_SEASON_MARKET_COMPLETED' && (r.payload as any)?.transactions) {
        const txs = (r.payload as any).transactions as AiMarketTransactionRecord[]
        txs.forEach((tx) => {
          if (!aiTxList.some((existing) => existing.id === tx.id)) {
            aiTxList.push(tx)
          }
        })
      }
    })

    aiTxList.forEach((tx) => {
      const season = tx.seasonYear
      const drv = findCanonicalDriver(resolveCanonicalDriverName(tx.driverId) || tx.driverId)
      const rCode = tx.reasonCode || tx.reason || 'MARKET'

      let eventType: TransferEventType = 'TRANSFER'
      if (tx.previousTeamId === tx.teamId) {
        if (
          rCode === 'PROMOTE_RESERVE' ||
          rCode === 'RESERVE_PROMOTION' ||
          tx.previousRole === 'RESERVE'
        ) {
          eventType = 'PROMOTION_RESERVE'
        } else if (
          rCode === 'PROMOTE_ACADEMY' ||
          rCode === 'ACADEMY_PROMOTION' ||
          tx.previousRole === 'ACADEMY'
        ) {
          eventType = 'PROMOTION_ACADEMY'
        } else {
          eventType = 'RENEWAL'
        }
      } else if (!tx.previousTeamId || tx.previousRole === 'FREE_AGENT') {
        if (rCode === 'ROOKIE_VALUE' || rCode === 'ROOKIE_SIGNING') {
          eventType = 'ROOKIE_ENTRY'
        } else {
          eventType = 'SIGNING'
        }
      } else {
        eventType = 'TRANSFER'
      }

      rawEvents.push({
        id: tx.id || `AIM_${careerId}_${tx.teamId}_${tx.driverId}_${season}`,
        careerId,
        season,
        eventDate: tx.timestamp || new Date().toISOString(),
        eventType,
        driverId: tx.driverId,
        driverName: drv?.nome || resolveDriverName(tx.driverId),
        fromTeamId: eventType === 'RENEWAL' ? tx.teamId : tx.previousTeamId || null,
        fromTeamName:
          eventType === 'RENEWAL' ? resolveTeamName(tx.teamId) : resolveTeamName(tx.previousTeamId),
        toTeamId: tx.teamId,
        toTeamName: resolveTeamName(tx.teamId),
        previousRole: tx.previousRole || null,
        newRole: tx.newRole || tx.seat || 'PRIMARY',
        contractId: null,
        reasonCode: rCode,
        source: 'AI_DRIVER_MARKET',
        createdAt: tx.timestamp || new Date().toISOString(),
        salaryAnnual: tx.salaryAnnual,
        durationYears: tx.durationYears,
        details: {
          isPlayerInvolved: tx.teamId === managedTeamId || tx.previousTeamId === managedTeamId,
        },
      })
    })

    // 2. Processar driver_contracts (incluindo contratações do jogador e histórico canônico)
    contracts.forEach((c) => {
      const season = c.start_season || career.current_year
      const drv = findCanonicalDriver(c.driver_id)
      const isPlayerTeam = c.team_id === managedTeamId

      if (c.source === 'RENEWAL') {
        rawEvents.push({
          id: `CONTR_${c.id}_RENEWAL`,
          careerId,
          season,
          eventDate: c.signed_at || c.created || new Date().toISOString(),
          eventType: 'RENEWAL',
          driverId: c.driver_id,
          driverName: drv?.nome || resolveDriverName(c.driver_id),
          fromTeamId: c.team_id,
          fromTeamName: resolveTeamName(c.team_id),
          toTeamId: c.team_id,
          toTeamName: resolveTeamName(c.team_id),
          previousRole: c.role,
          newRole: c.role,
          contractId: c.id,
          reasonCode: 'CONTRACT_RENEWAL',
          source: 'DRIVER_CONTRACTS',
          createdAt: c.created || new Date().toISOString(),
          salaryAnnual: c.salary_annual,
          durationYears: c.end_season ? c.end_season - c.start_season + 1 : 1,
          details: { isPlayerInvolved: isPlayerTeam },
        })
      } else if (c.source === 'PLAYER_SIGNING') {
        rawEvents.push({
          id: `CONTR_${c.id}_SIGNING`,
          careerId,
          season,
          eventDate: c.signed_at || c.created || new Date().toISOString(),
          eventType: 'SIGNING',
          driverId: c.driver_id,
          driverName: drv?.nome || resolveDriverName(c.driver_id),
          fromTeamId: null,
          fromTeamName: null,
          toTeamId: c.team_id,
          toTeamName: resolveTeamName(c.team_id),
          previousRole: null,
          newRole: c.role,
          contractId: c.id,
          reasonCode: 'PLAYER_NEGOTIATION',
          source: 'DRIVER_CONTRACTS',
          createdAt: c.created || new Date().toISOString(),
          salaryAnnual: c.salary_annual,
          durationYears: c.end_season ? c.end_season - c.start_season + 1 : 1,
          details: { isPlayerInvolved: true },
        })
      }

      // Se o contrato foi terminado/rescindido
      if (c.contract_status === 'TERMINATED' || c.terminated_at) {
        rawEvents.push({
          id: `CONTR_${c.id}_TERMINATED`,
          careerId,
          season: c.end_season || season,
          eventDate: c.terminated_at || c.updated || new Date().toISOString(),
          eventType: 'RELEASE',
          driverId: c.driver_id,
          driverName: drv?.nome || resolveDriverName(c.driver_id),
          fromTeamId: c.team_id,
          fromTeamName: resolveTeamName(c.team_id),
          toTeamId: null,
          toTeamName: 'Livre',
          previousRole: c.role,
          newRole: null,
          contractId: c.id,
          reasonCode: c.termination_reason || 'CONTRACT_TERMINATED',
          source: 'DRIVER_CONTRACTS',
          createdAt: c.terminated_at || c.updated || new Date().toISOString(),
          details: { isPlayerInvolved: isPlayerTeam },
        })
      }
    })

    // 3. Processar Promoções da Academia de Pilotos (academyDrivers do contracts_ledger)
    const academyList = (careerState?.contracts_ledger?.academyDrivers || []) as Array<{
      driverId: string
      status: string
      promotedAt?: string
      promotedSeason?: number
      destinationRole?: string
      contractId?: string
    }>
    academyList.forEach((ad) => {
      if (ad.status === 'PROMOTED') {
        const dest = ad.destinationRole || 'RESERVE'
        const isReserve = dest === 'RESERVE'
        const eventType: TransferEventType = isReserve ? 'PROMOTION_ACADEMY' : 'PROMOTION_ACADEMY'
        const drv = findCanonicalDriver(ad.driverId)
        rawEvents.push({
          id: `ACADEMY_PROM_${careerId}_${ad.driverId}_${ad.promotedSeason || career.current_year}`,
          careerId,
          season: ad.promotedSeason || career.current_year,
          eventDate: ad.promotedAt || new Date().toISOString(),
          eventType,
          driverId: ad.driverId,
          driverName: drv?.nome || resolveDriverName(ad.driverId),
          fromTeamId: managedTeamId,
          fromTeamName: `${resolveTeamName(managedTeamId)} (Academia)`,
          toTeamId: managedTeamId,
          toTeamName: resolveTeamName(managedTeamId),
          previousRole: 'ACADEMY',
          newRole: isReserve ? 'RESERVE' : 'PRIMARY',
          contractId: ad.contractId || null,
          reasonCode: isReserve ? 'ACADEMY_TO_RESERVE' : 'ACADEMY_TO_RACE_SEAT',
          source: 'ACADEMY_CONTRACTS',
          createdAt: ad.promotedAt || new Date().toISOString(),
          details: { isPlayerInvolved: true },
        })
      }
    })

    // 4. Processar Aposentadorias (driverLifecycles do contracts_ledger)
    const lifecycles = (careerState?.contracts_ledger?.driverLifecycles || {}) as Record<
      string,
      {
        currentStatus?: string
        status?: string
        retiredAtSeason?: number
        seasonsCompleted?: number
        reasons?: string[]
        age?: number
        lastTeamId?: string
      }
    >

    Object.entries(lifecycles).forEach(([drvId, lc]) => {
      const status = lc.currentStatus || lc.status
      if (status === 'RETIRED' || status === 'RETIRING') {
        const season = lc.retiredAtSeason || career.current_year
        const drv = findCanonicalDriver(drvId)
        const lastTeam = lc.lastTeamId || null
        rawEvents.push({
          id: `RETIRE_${careerId}_${drvId}_${season}`,
          careerId,
          season,
          eventDate: new Date(season, 11, 1).toISOString(),
          eventType: 'RETIREMENT',
          driverId: drvId,
          driverName: drv?.nome || resolveDriverName(drvId),
          fromTeamId: lastTeam,
          fromTeamName: resolveTeamName(lastTeam),
          toTeamId: null,
          toTeamName: null,
          previousRole: 'TITULAR',
          newRole: null,
          contractId: null,
          reasonCode: lc.reasons?.[0] || 'RETIREMENT',
          source: 'DRIVER_LIFECYCLE',
          createdAt: new Date().toISOString(),
          details: {
            seasonsCompleted: lc.seasonsCompleted || 10,
            age:
              lc.age ||
              (drv?.dataNascimento
                ? season - parseInt(drv.dataNascimento.split('-')[0], 10)
                : null),
            isPlayerInvolved: lastTeam === managedTeamId,
          },
        })
      }
    })

    // 5. Processar Team Replacement (recibos SEASON_ROSTER_FINALIZED ou TEAM_REPLACEMENT_DECISION)
    const seenTeamReplacements = new Set<string>()
    receipts.forEach((r) => {
      if (r.action_type === 'TEAM_REPLACEMENT_DECISION') {
        const payload = (r.payload as any) || {}
        if (
          payload.decision === 'REPLACE_TEAM' &&
          payload.eligibleTeamId &&
          payload.incomingTeamId
        ) {
          const oldId = payload.eligibleTeamId
          const newId = payload.incomingTeamId
          const seasonYear = (payload.season ?? career.current_year) + 1
          const repKey = `${oldId}_${newId}_${seasonYear}`
          if (!seenTeamReplacements.has(repKey)) {
            seenTeamReplacements.add(repKey)
            rawEvents.push({
              id: `TEAM_REP_${careerId}_${oldId}_${newId}_${seasonYear}`,
              careerId,
              season: seasonYear,
              eventDate: payload.decidedAt || r.created || new Date().toISOString(),
              eventType: 'TEAM_REPLACEMENT',
              driverId: null,
              driverName: null,
              fromTeamId: oldId,
              fromTeamName: resolveTeamName(oldId),
              toTeamId: newId,
              toTeamName: resolveTeamName(newId),
              previousRole: null,
              newRole: null,
              contractId: null,
              reasonCode: 'REGULATORY_REPLACEMENT',
              source: 'SEASON_ROSTER_TRANSITION',
              createdAt: r.created || new Date().toISOString(),
              details: {
                replacedTeamId: oldId,
                replacedTeamName: resolveTeamName(oldId),
                newTeamId: newId,
                newTeamName: resolveTeamName(newId),
                message: `${resolveTeamName(oldId)} deixa o campeonato. ${resolveTeamName(newId)} entra na temporada ${seasonYear}.`,
                isPlayerInvolved: oldId === managedTeamId || newId === managedTeamId,
              },
            })
          }
        }
      } else if (r.action_type === 'SEASON_ROSTER_FINALIZED') {
        const payload = (r.payload as any) || {}
        const repDec = payload.audit?.replacementDecision || payload.replacementDecision
        if (
          repDec?.replaced ||
          (repDec?.mode === 'REPLACE' && repDec.oldTeamId && repDec.replacementTeamId)
        ) {
          const oldId = repDec.oldTeamId
          const newId = repDec.newTeamId || repDec.replacementTeamId
          const seasonYear = payload.seasonYear || career.current_year
          const repKey = `${oldId}_${newId}_${seasonYear}`
          if (!seenTeamReplacements.has(repKey)) {
            seenTeamReplacements.add(repKey)
            rawEvents.push({
              id: `TEAM_REP_${careerId}_${oldId}_${newId}_${seasonYear}`,
              careerId,
              season: seasonYear,
              eventDate: r.created || new Date().toISOString(),
              eventType: 'TEAM_REPLACEMENT',
              driverId: null,
              driverName: null,
              fromTeamId: oldId,
              fromTeamName: resolveTeamName(oldId),
              toTeamId: newId,
              toTeamName: resolveTeamName(newId),
              previousRole: null,
              newRole: null,
              contractId: null,
              reasonCode: 'REGULATORY_REPLACEMENT',
              source: 'SEASON_ROSTER_TRANSITION',
              createdAt: r.created || new Date().toISOString(),
              details: {
                replacedTeamId: oldId,
                replacedTeamName: resolveTeamName(oldId),
                newTeamId: newId,
                newTeamName: resolveTeamName(newId),
                message: `${resolveTeamName(oldId)} deixa o campeonato. ${resolveTeamName(newId)} entra na temporada ${seasonYear}.`,
                isPlayerInvolved: oldId === managedTeamId || newId === managedTeamId,
              },
            })
          }
        }
      }
    })

    // 6. DEDUPLICAÇÃO & CONSOLIDAÇÃO CANÔNICA (Regra 7):
    // Se o piloto tem RELEASE de Equipe A e SIGNING em Equipe B na mesma temporada =>
    // Fundir em único evento TRANSFER (Equipe A -> Equipe B), eliminando eventos separados.
    const consolidatedEvents: TransferEventDTO[] = []
    const processedDriverSeasons = new Set<string>()

    // Agrupar por driverId + season
    const driverSeasonMap = new Map<string, TransferEventDTO[]>()
    rawEvents.forEach((ev) => {
      if (!ev.driverId) {
        // Ex: TEAM_REPLACEMENT
        consolidatedEvents.push(ev)
        return
      }
      const key = `${ev.driverId}_${ev.season}`
      const list = driverSeasonMap.get(key) || []
      list.push(ev)
      driverSeasonMap.set(key, list)
    })

    driverSeasonMap.forEach((events, key) => {
      if (events.length === 1) {
        consolidatedEvents.push(events[0])
        return
      }

      // Procurar se há RELEASE e SIGNING simultâneos
      const releaseEv = events.find((e) => e.eventType === 'RELEASE')
      const signingEv = events.find((e) => e.eventType === 'SIGNING' || e.eventType === 'TRANSFER')
      const renewalEv = events.find((e) => e.eventType === 'RENEWAL')

      // Se há RENEWAL, priorizar o RENEWAL (nunca TRANSFER)
      if (renewalEv) {
        consolidatedEvents.push(renewalEv)
        return
      }

      if (releaseEv && signingEv && releaseEv.fromTeamId !== signingEv.toTeamId) {
        // Fundir em TRANSFER único
        consolidatedEvents.push({
          ...signingEv,
          id: `TRANSFER_CONSOLIDATED_${key}`,
          eventType: 'TRANSFER',
          fromTeamId: releaseEv.fromTeamId,
          fromTeamName: releaseEv.fromTeamName,
          toTeamId: signingEv.toTeamId,
          toTeamName: signingEv.toTeamName,
          previousRole: releaseEv.previousRole || signingEv.previousRole,
          newRole: signingEv.newRole,
          details: {
            ...signingEv.details,
            isPlayerInvolved:
              releaseEv.fromTeamId === managedTeamId || signingEv.toTeamId === managedTeamId,
          },
        })
      } else {
        // Se não for fusão de release + signing, manter eventos únicos sem duplicação de ID
        const seenIds = new Set<string>()
        events.forEach((e) => {
          if (!seenIds.has(e.id)) {
            seenIds.add(e.id)
            consolidatedEvents.push(e)
          }
        })
      }
    })

    // Ordenar por temporada decrescente, depois por data decrescente
    consolidatedEvents.sort((a, b) => {
      if (b.season !== a.season) return b.season - a.season
      return new Date(b.eventDate).getTime() - new Date(a.eventDate).getTime()
    })

    return consolidatedEvents
  },

  /**
   * Consulta principal de Histórico de Transferências com cache e filtros.
   * Meta de performance: 1-3 requests e sem N+1.
   */
  async getTransferHistory(
    careerId: string,
    filters?: TransferHistoryFilter,
  ): Promise<TransferHistoryResult> {
    let allEvents: TransferEventDTO[] = []

    const cached = transfersCache.get(careerId)
    const now = Date.now()
    if (cached && now - cached.timestamp < 30_000) {
      allEvents = cached.events
    } else {
      try {
        const [career, careerState, contracts, receipts] = await Promise.all([
          pb.collection('careers').getOne<CareerRecord>(careerId),
          pb
            .collection('career_states')
            .getFirstListItem<CareerStateRecord>(`career_id = "${careerId}"`)
            .catch(() => null),
          pb
            .collection('driver_contracts')
            .getFullList<DriverContractRecord>({
              filter: `career_id = "${careerId}"`,
            })
            .catch(() => []),
          pb
            .collection('career_receipts')
            .getFullList<CareerReceiptRecord>({
              filter: `career_id = "${careerId}"`,
            })
            .catch(() => []),
        ])

        allEvents = this.aggregateTransferEventsFromData({
          career,
          careerState,
          contracts,
          receipts,
        })

        transfersCache.set(careerId, { timestamp: now, events: allEvents })
      } catch (err) {
        console.warn('Erro ao carregar dados remotos em getTransferHistory, fallback vazio:', err)
        allEvents = []
      }
    }

    // Filtragem em memória
    let filtered = [...allEvents]

    if (filters?.season && filters.season !== 'ALL') {
      filtered = filtered.filter((e) => e.season === filters.season)
    }

    if (filters?.teamId && filters.teamId !== 'ALL') {
      filtered = filtered.filter(
        (e) => e.toTeamId === filters.teamId || e.fromTeamId === filters.teamId,
      )
    }

    if (filters?.eventType && filters.eventType !== 'ALL') {
      filtered = filtered.filter((e) => e.eventType === filters.eventType)
    }

    if (filters?.driverQuery && filters.driverQuery.trim().length > 0) {
      const q = filters.driverQuery.trim().toLowerCase()
      filtered = filtered.filter(
        (e) =>
          (e.driverName && e.driverName.toLowerCase().includes(q)) ||
          (e.driverId && e.driverId.toLowerCase().includes(q)),
      )
    }

    if (filters?.myTeamOnly) {
      filtered = filtered.filter((e) => e.details?.isPlayerInvolved === true)
    }

    // Coletar temporadas e equipes disponíveis
    const availableSeasons = Array.from(new Set(allEvents.map((e) => e.season))).sort(
      (a, b) => b - a,
    )
    const teamSet = new Map<string, string>()
    allEvents.forEach((e) => {
      if (e.toTeamId && e.toTeamName) teamSet.set(e.toTeamId, e.toTeamName)
      if (e.fromTeamId && e.fromTeamName) teamSet.set(e.fromTeamId, e.fromTeamName)
    })
    const availableTeams = Array.from(teamSet.entries()).map(([id, name]) => ({ id, name }))

    const page = filters?.page || 1
    const pageSize = filters?.pageSize || 50
    const startIdx = (page - 1) * pageSize
    const paginatedEvents = filtered.slice(startIdx, startIdx + pageSize)

    return {
      events: paginatedEvents,
      total: filtered.length,
      page,
      pageSize,
      availableSeasons,
      availableTeams,
    }
  },

  /**
   * Helper exposto para testes e normalização in-memory
   */
  deduplicateAndNormalize(
    events: TransferEventDTO[],
    managedTeamId: string = 'team_apex',
  ): TransferEventDTO[] {
    const consolidatedEvents: TransferEventDTO[] = []
    const driverSeasonMap = new Map<string, TransferEventDTO[]>()

    events.forEach((ev) => {
      if (!ev.driverId) {
        consolidatedEvents.push(ev)
        return
      }
      const key = `${ev.driverId}_${ev.season}`
      const list = driverSeasonMap.get(key) || []
      list.push(ev)
      driverSeasonMap.set(key, list)
    })

    driverSeasonMap.forEach((evList, key) => {
      if (evList.length === 1) {
        consolidatedEvents.push(evList[0])
        return
      }

      const releaseEv = evList.find((e) => e.eventType === 'RELEASE')
      const signingEv = evList.find((e) => e.eventType === 'SIGNING' || e.eventType === 'TRANSFER')
      const renewalEv = evList.find((e) => e.eventType === 'RENEWAL')

      if (renewalEv) {
        consolidatedEvents.push(renewalEv)
        return
      }

      if (releaseEv && signingEv && releaseEv.fromTeamId !== signingEv.toTeamId) {
        consolidatedEvents.push({
          ...signingEv,
          id: `TRANSFER_CONSOLIDATED_${key}`,
          eventType: 'TRANSFER',
          fromTeamId: releaseEv.fromTeamId,
          fromTeamName: releaseEv.fromTeamName,
          toTeamId: signingEv.toTeamId,
          toTeamName: signingEv.toTeamName,
          previousRole: releaseEv.previousRole || signingEv.previousRole,
          newRole: signingEv.newRole,
          details: {
            ...signingEv.details,
            isPlayerInvolved:
              releaseEv.fromTeamId === managedTeamId || signingEv.toTeamId === managedTeamId,
          },
        })
      } else {
        const seenIds = new Set<string>()
        evList.forEach((e) => {
          if (!seenIds.has(e.id)) {
            seenIds.add(e.id)
            consolidatedEvents.push(e)
          }
        })
      }
    })

    consolidatedEvents.sort((a, b) => {
      if (b.season !== a.season) return b.season - a.season
      return new Date(b.eventDate).getTime() - new Date(a.eventDate).getTime()
    })

    return consolidatedEvents
  },

  /**
   * Helper exposto para testes e filtragem in-memory
   */
  applyFilters(
    events: TransferEventDTO[],
    filters: Partial<TransferHistoryFilter>,
    playerTeamId?: string,
  ): TransferEventDTO[] {
    let res = [...events]
    if (filters.season && filters.season !== 'ALL') {
      res = res.filter((e) => e.season === filters.season)
    }
    if (filters.teamId && filters.teamId !== 'ALL') {
      res = res.filter((e) => e.toTeamId === filters.teamId || e.fromTeamId === filters.teamId)
    }
    if (filters.eventType && filters.eventType !== 'ALL') {
      res = res.filter((e) => e.eventType === filters.eventType)
    }
    if (filters.driverQuery && filters.driverQuery.trim().length > 0) {
      const q = filters.driverQuery.trim().toLowerCase()
      res = res.filter(
        (e) =>
          (e.driverName && e.driverName.toLowerCase().includes(q)) ||
          (e.driverId && e.driverId.toLowerCase().includes(q)),
      )
    }
    if (filters.myTeamOnly && playerTeamId) {
      res = res.filter(
        (e) =>
          e.toTeamId === playerTeamId ||
          e.fromTeamId === playerTeamId ||
          e.details?.isPlayerInvolved === true,
      )
    }
    return res
  },

  /**
   * Helper exposto para testes de paginação
   */
  applyPagination(
    events: TransferEventDTO[],
    page: number = 1,
    pageSize: number = 50,
  ): TransferEventDTO[] {
    const start = (page - 1) * pageSize
    return events.slice(start, start + pageSize)
  },

  /**
   * Alias de compatibilidade para agregação puramente in-memory
   */
  buildFromMemory(params: {
    career: CareerRecord
    careerState?: CareerStateRecord
    contracts?: DriverContractRecord[]
    receipts?: CareerReceiptRecord[]
  }): TransferEventDTO[] {
    return this.aggregateTransferEventsFromData(params)
  },
}
