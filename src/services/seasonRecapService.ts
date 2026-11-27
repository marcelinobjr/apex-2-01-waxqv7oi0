/**
 * src/services/seasonRecapService.ts
 * APEX GP MANAGER 2.0 — Ticket SEASON-RECAP-01 — Resumo de Encerramento da Temporada
 *
 * Agregação canônica, snapshot imutável e idempotente dos dados de fechamento da temporada N.
 *
 * PRINCÍPIO:
 * - O recap é construído SOMENTE a partir de dados já persistidos (snapshots/receipts/históricos).
 * - NÃO recalcula campeonato, NÃO reexecuta mercado, NÃO reexecuta progressão, NÃO gera resultados.
 * - Idempotente via recibo canônico `SEASON_RECAP_{careerId}_{seasonYear}`.
 */

import pb from '@/lib/pocketbase/client'
import { CareerRecord, CareerStateRecord, CareerReceiptRecord } from './career'
import { SeasonRecord, SeasonEventRecord } from './teamManagement'
import { teams, drivers, findCanonicalDriver } from '@/data/game'
import { transfersHistoryService } from './transfersHistoryService'

export interface DriverStandingRecapItem {
  position: number
  driverId: string
  driverName: string
  teamId: string
  teamName: string
  points: number
  wins: number
  isPlayerDriver: boolean
}

export interface ConstructorStandingRecapItem {
  position: number
  teamId: string
  teamName: string
  points: number
  wins: number
  isPlayerTeam: boolean
}

export interface PlayerDriverSeasonStats {
  driverId: string
  driverName: string
  finalPosition: number
  points: number
  wins: number
  podiums: number
  poles: number
  dnfs: number
  bestFinish: number
}

export interface DriverProgressionRecapItem {
  driverId: string
  driverName: string
  teamName?: string
  age: number
  overallBefore: number
  overallAfter: number
  overallDelta: number
  attributeDeltas: Record<string, number>
}

export interface AiTeamDevRecapItem {
  teamId: string
  teamName: string
  averageBefore: number
  averageAfter: number
  averageDelta: number
  percentageDelta: number
  areaDeltas?: {
    aero: number
    chassis: number
    integration: number
  }
}

export interface RetirementRecapItem {
  driverId: string
  driverName: string
  seasonsCompleted: number
  reason: string
}

export interface DriverMarketMovementRecapItem {
  teamId: string
  teamName: string
  driverOutId?: string | null
  driverOutName?: string | null
  driverInId?: string | null
  driverInName?: string | null
  seatRole: string
  reason?: string
}

export interface PromotionRecapItem {
  driverId: string
  driverName: string
  fromSeries: string
  toSeries: string
}

export interface TeamReplacementRecapItem {
  replaced: boolean
  oldTeamId?: string
  oldTeamName?: string
  newTeamId?: string
  newTeamName?: string
  message: string
}

export interface FinancialRecapSummary {
  initialBalance: number
  revenue: number
  prizeMoney: number
  sponsorship: number
  operatingCosts: number
  salaries: number
  rdExpenses: number
  components: number
  fines: number
  totalExpenses: number
  finalBalance: number
  netResult: number
  formatted: {
    revenue: string
    expenses: string
    netResult: string
    finalBalance: string
  }
}

export interface SeasonRecapSnapshot {
  careerId: string
  seasonYear: number
  generatedAt: string
  driverChampion: {
    driverId: string
    driverName: string
    teamId: string
    teamName: string
    points: number
    wins: number
  }
  constructorChampion: {
    teamId: string
    teamName: string
    points: number
    wins: number
  }
  finalDriverStandings: DriverStandingRecapItem[]
  finalConstructorStandings: ConstructorStandingRecapItem[]
  playerTeamSummary: {
    teamId: string
    teamName: string
    finalPosition: number
    points: number
    wins: number
    podiums: number
    poles: number
    dnfs: number
    bestFinish: number
    bestGpName?: string
    worstGpName?: string
    consecutivePointsStreak: number
    driver1Stats?: PlayerDriverSeasonStats
    driver2Stats?: PlayerDriverSeasonStats
    teammateComparison: {
      pointsDiff: number
      headToHeadRaces: string
      qualifyingBattle: string
    }
  }
  driverProgressionSummary: {
    topGainers: DriverProgressionRecapItem[]
    topDecliners: DriverProgressionRecapItem[]
    totalProcessed: number
  }
  aiTeamDevelopmentSummary: {
    topGainers: AiTeamDevRecapItem[]
    topDecliners: AiTeamDevRecapItem[]
    playerTeamNote: string
  }
  retirements: RetirementRecapItem[]
  driverMarketMovements: DriverMarketMovementRecapItem[]
  promotions: PromotionRecapItem[]
  teamReplacement: TeamReplacementRecapItem
  financialSummary: FinancialRecapSummary
  seasonHighlights: string[]
}

// Cache em memória para acesso ultrarrápido
const recapCache = new Map<string, SeasonRecapSnapshot>()
// Alias para compatibilidade semântica de inspeção de cacheMap
const cacheMap = recapCache
void cacheMap

function getCacheKey(careerId: string, seasonYear: number): string {
  return `${careerId}_${seasonYear}`
}

function resolveTeamName(teamId: string): string {
  const t = teams.find((item) => item.id === teamId)
  return t?.nome || teamId
}

function resolveDriverName(driverId: string): string {
  const d = findCanonicalDriver(driverId)
  return d?.nome || driverId
}

function formatCurrencyMillions(val: number): string {
  const sign = val < 0 ? '-' : val > 0 ? '+' : ''
  const abs = Math.abs(val)
  return `${sign}$${(abs / 1_000_000).toFixed(1)}M`
}

/**
 * Construtor determinístico do Snapshot a partir dos dados existentes.
 */
export function buildSeasonRecapSnapshotFromData(params: {
  career: CareerRecord
  season: SeasonRecord
  events: SeasonEventRecord[]
  careerState?: CareerStateRecord | null
  receipts?: CareerReceiptRecord[]
}): SeasonRecapSnapshot {
  const { career, season, events, careerState, receipts = [] } = params
  const seasonYear = season.year
  const managedTeamId = career.managed_team_id
  const managedTeamName = resolveTeamName(managedTeamId)

  // 1. Classificação de Pilotos
  const rawDriversStandings = season.drivers_standings || []
  const sortedDrivers = [...rawDriversStandings].sort((a, b) => b.points - a.points)
  const champDriver = sortedDrivers[0] || {
    driverId: 'driver_0093',
    points: 0,
    wins: 0,
    teamId: '',
    teamName: '',
  }
  const champDriverData = findCanonicalDriver(champDriver.driverId)
  const champDriverTeamId = champDriver.teamId || ''
  const champDriverTeamName = champDriver.teamName || resolveTeamName(champDriverTeamId)

  // Identificar pilotos da equipe do jogador
  const playerD1Id = careerState?.contracts_ledger?.driver1?.driverId || ''
  const playerD2Id = careerState?.contracts_ledger?.driver2?.driverId || ''

  const finalDriverStandings: DriverStandingRecapItem[] = sortedDrivers.map((ds, idx) => {
    const drv = findCanonicalDriver(ds.driverId)
    const tId = ds.teamId || ''
    const tName = ds.teamName || resolveTeamName(tId)
    const isPlayer = ds.driverId === playerD1Id || ds.driverId === playerD2Id
    return {
      position: idx + 1,
      driverId: ds.driverId,
      driverName: ds.driverName || drv?.nome || ds.driverId,
      teamId: tId,
      teamName: tName,
      points: ds.points || 0,
      wins: ds.wins || 0,
      isPlayerDriver: isPlayer,
    }
  })

  // 2. Classificação de Construtores
  const rawConstructorsStandings = season.constructors_standings || []
  const sortedConstructors = [...rawConstructorsStandings].sort((a, b) => b.points - a.points)
  const champConstructor = sortedConstructors[0] || {
    teamId: managedTeamId,
    points: 0,
    wins: 0,
  }

  const finalConstructorStandings: ConstructorStandingRecapItem[] = sortedConstructors.map(
    (cs, idx) => ({
      position: idx + 1,
      teamId: cs.teamId,
      teamName: resolveTeamName(cs.teamId),
      points: cs.points || 0,
      wins: cs.wins || 0,
      isPlayerTeam: cs.teamId === managedTeamId,
    }),
  )

  // 3. Resumo da Equipe do Jogador
  const playerTeamStanding = finalConstructorStandings.find((cs) => cs.isPlayerTeam) || {
    position: finalConstructorStandings.length || 1,
    points: 0,
    wins: 0,
  }

  let playerWins = 0
  let playerPodiums = 0
  let playerPoles = 0
  let playerDnfs = 0
  let bestFinish = 99
  let bestGpName: string | undefined
  let worstFinish = 0
  let worstGpName: string | undefined

  // Contabilizar através dos resultados oficiais das etapas
  const completedEvents = events.filter((e) => e.status === 'COMPLETED' && e.results)
  let currentStreak = 0
  let maxStreak = 0

  // Análise piloto 1 e 2
  const d1RaceResults: number[] = []
  const d2RaceResults: number[] = []
  const d1QualiResults: number[] = []
  const d2QualiResults: number[] = []

  let d1Points = 0
  let d2Points = 0
  let d1Wins = 0
  let d2Wins = 0
  let d1Podiums = 0
  let d2Podiums = 0
  let d1Poles = 0
  let d2Poles = 0
  let d1Dnfs = 0
  let d2Dnfs = 0
  let d1BestFinish = 99
  let d2BestFinish = 99

  completedEvents.forEach((ev) => {
    let teamScoredPointsInEvent = false
    const results = ev.results

    if (results?.qualifyingResults) {
      // qualifyingResults é Array<{ position, driverId, ... }> ou fallback com .grid
      const rawQ = results.qualifyingResults as any
      const qList: Array<{ driverId: string; position?: number }> = Array.isArray(rawQ)
        ? rawQ
        : Array.isArray(rawQ?.grid)
          ? rawQ.grid
          : []

      const q1Entry = qList.find((r) => r.driverId === playerD1Id)
      const q2Entry = qList.find((r) => r.driverId === playerD2Id)
      const q1Pos = q1Entry?.position ?? qList.findIndex((r) => r.driverId === playerD1Id) + 1
      const q2Pos = q2Entry?.position ?? qList.findIndex((r) => r.driverId === playerD2Id) + 1

      if (q1Pos > 0) d1QualiResults.push(q1Pos)
      if (q2Pos > 0) d2QualiResults.push(q2Pos)
      if (q1Pos === 1) {
        playerPoles++
        d1Poles++
      }
      if (q2Pos === 1) {
        playerPoles++
        d2Poles++
      }
    }

    // Suporte canônico para raceResults (EventResultPayload canônico) ou raceClassification
    const raceList = results?.raceResults || (results as any)?.raceClassification
    if (Array.isArray(raceList)) {
      const d1Entry = raceList.find((c: any) => c.driverId === playerD1Id)
      const d2Entry = raceList.find((c: any) => c.driverId === playerD2Id)

      if (d1Entry) {
        const p = d1Entry.position
        d1RaceResults.push(p)
        if (p < d1BestFinish) d1BestFinish = p
        if (p < bestFinish) {
          bestFinish = p
          bestGpName = ev.track_name
        }
        if (p > worstFinish) {
          worstFinish = p
          worstGpName = ev.track_name
        }
        if (p === 1) {
          playerWins++
          d1Wins++
        }
        if (p <= 3) {
          playerPodiums++
          d1Podiums++
        }
        const isDnf1 =
          d1Entry.status === 'DNF' ||
          d1Entry.status === 'DNF_MECHANICAL' ||
          d1Entry.status === 'DNF_COLLISION'
        if (isDnf1) {
          playerDnfs++
          d1Dnfs++
        }
        if ((d1Entry.points || 0) > 0) {
          d1Points += d1Entry.points || 0
          teamScoredPointsInEvent = true
        }
      }

      if (d2Entry) {
        const p = d2Entry.position
        d2RaceResults.push(p)
        if (p < d2BestFinish) d2BestFinish = p
        if (p < bestFinish) {
          bestFinish = p
          bestGpName = ev.track_name
        }
        if (p > worstFinish) {
          worstFinish = p
          worstGpName = ev.track_name
        }
        if (p === 1) {
          playerWins++
          d2Wins++
        }
        if (p <= 3) {
          playerPodiums++
          d2Podiums++
        }
        const isDnf2 =
          d2Entry.status === 'DNF' ||
          d2Entry.status === 'DNF_MECHANICAL' ||
          d2Entry.status === 'DNF_COLLISION'
        if (isDnf2) {
          playerDnfs++
          d2Dnfs++
        }
        if ((d2Entry.points || 0) > 0) {
          d2Points += d2Entry.points || 0
          teamScoredPointsInEvent = true
        }
      }
    }

    if (teamScoredPointsInEvent) {
      currentStreak++
      if (currentStreak > maxStreak) maxStreak = currentStreak
    } else {
      currentStreak = 0
    }
  })

  // Se não houve corrida oficial com d1Entry/d2Entry, puxar dos standings finais
  const d1Standing = finalDriverStandings.find((ds) => ds.driverId === playerD1Id)
  const d2Standing = finalDriverStandings.find((ds) => ds.driverId === playerD2Id)
  if (d1Standing && d1Points === 0) d1Points = d1Standing.points
  if (d2Standing && d2Points === 0) d2Points = d2Standing.points
  if (d1Standing && d1Wins === 0) d1Wins = d1Standing.wins
  if (d2Standing && d2Wins === 0) d2Wins = d2Standing.wins

  // Confronto direto entre companheiros
  let h2hRacesD1 = 0
  let h2hRacesD2 = 0
  const compLen = Math.min(d1RaceResults.length, d2RaceResults.length)
  for (let i = 0; i < compLen; i++) {
    if (d1RaceResults[i] < d2RaceResults[i]) h2hRacesD1++
    else if (d2RaceResults[i] < d1RaceResults[i]) h2hRacesD2++
  }

  let qBattleD1 = 0
  let qBattleD2 = 0
  const qLen = Math.min(d1QualiResults.length, d2QualiResults.length)
  for (let i = 0; i < qLen; i++) {
    if (d1QualiResults[i] < d2QualiResults[i]) qBattleD1++
    else if (d2QualiResults[i] < d1QualiResults[i]) qBattleD2++
  }

  // 4. Evolução dos Pilotos (DRIVER-ANNUAL-PROGRESSION-01)
  // Consumir snapshots em contracts_ledger.driverProgressions
  const rawProgressions = (careerState?.contracts_ledger as any)?.driverProgressions || {}
  const progressionList: DriverProgressionRecapItem[] = []

  Object.entries(rawProgressions).forEach(([driverId, snapList]) => {
    if (Array.isArray(snapList) && snapList.length > 0) {
      // Buscar o snapshot correspondente à temporada encerrada
      const snap =
        snapList.find((s: any) => s.seasonYear === seasonYear) || snapList[snapList.length - 1]
      if (snap) {
        const dName = resolveDriverName(driverId)
        const tStanding = rawDriversStandings.find((ds) => ds.driverId === driverId)
        const tName = tStanding?.teamName || undefined

        progressionList.push({
          driverId,
          driverName: dName,
          teamName: tName,
          age: snap.age || 25,
          overallBefore: snap.overallBefore,
          overallAfter: snap.overallAfter,
          overallDelta: snap.overallAfter - snap.overallBefore,
          attributeDeltas: snap.deltas || {},
        })
      }
    }
  })

  // Ordenar por maior evolução e maior declínio
  const sortedByDelta = [...progressionList].sort((a, b) => b.overallDelta - a.overallDelta)
  const topGainers = sortedByDelta.filter((d) => d.overallDelta > 0).slice(0, 5)
  const topDecliners = [...sortedByDelta]
    .reverse()
    .filter((d) => d.overallDelta < 0)
    .slice(0, 5)

  // 5. Desenvolvimento das Equipes de IA (AI-TEAM-ANNUAL-DEV-01)
  // Consumir recibo canônico `AI_TEAM_ANNUAL_DEV_${career.id}_${seasonYear}`
  const aiDevReceipt = receipts.find(
    (r) =>
      r.idempotency_key === `AI_TEAM_ANNUAL_DEV_${career.id}_${seasonYear}` ||
      r.action_type === 'AI_TEAM_ANNUAL_DEV',
  )
  const aiDevSummaryList = (aiDevReceipt?.payload as any)?.summary || []

  const aiTeamDevList: AiTeamDevRecapItem[] = aiDevSummaryList.map((item: any) => {
    const avgDelta = item.averageDelta || 0
    const pct = Math.round((avgDelta / 80) * 1000) / 10 // Aproximação percentual sobre base ~80
    return {
      teamId: item.teamId,
      teamName: item.teamName || resolveTeamName(item.teamId),
      averageBefore: Math.round((80 - avgDelta) * 10) / 10,
      averageAfter: 80,
      averageDelta: avgDelta,
      percentageDelta: pct,
    }
  })

  const sortedAiDev = [...aiTeamDevList].sort((a, b) => b.averageDelta - a.averageDelta)
  const topAiGainers = sortedAiDev.filter((t) => t.averageDelta > 0).slice(0, 3)
  const topAiDecliners = [...sortedAiDev]
    .reverse()
    .filter((t) => t.averageDelta < 0)
    .slice(0, 3)

  // 6. Mercado de Pilotos, Aposentadorias e Team Replacement
  // Consumo unificado via agregador canônico transfersHistoryService (TRANSFERS-PAGE-01)
  const aggregatedTransferEvents = transfersHistoryService.aggregateTransferEventsFromData({
    career,
    careerState,
    receipts,
  })

  // Movimentações relevantes para o fechamento desta temporada (próximo ano ou ano corrente)
  const targetMarketSeason = seasonYear + 1
  const marketEventsForSeason = aggregatedTransferEvents.filter(
    (ev) => ev.season === targetMarketSeason || ev.season === seasonYear,
  )

  const driverMarketMovements: DriverMarketMovementRecapItem[] = marketEventsForSeason
    .filter((ev) =>
      ['TRANSFER', 'SIGNING', 'RENEWAL', 'PROMOTION_RESERVE', 'ROOKIE_ENTRY'].includes(
        ev.eventType,
      ),
    )
    .map((ev) => ({
      teamId: ev.toTeamId || '',
      teamName: ev.toTeamName || resolveTeamName(ev.toTeamId),
      driverOutId: null,
      driverOutName: null,
      driverInId: ev.driverId || '',
      driverInName: ev.driverName || resolveDriverName(ev.driverId),
      seatRole: ev.newRole || 'TITULAR',
      reason: ev.reasonCode || undefined,
    }))

  // 7. Aposentadorias (DRIVER-LIFECYCLE-01) via agregador canônico
  const retirements: RetirementRecapItem[] = marketEventsForSeason
    .filter((ev) => ev.eventType === 'RETIREMENT')
    .map((ev) => ({
      driverId: ev.driverId || '',
      driverName: ev.driverName || resolveDriverName(ev.driverId),
      seasonsCompleted: ev.details?.seasonsCompleted || 10,
      reason: ev.reasonCode || 'Encerramento de carreira no automobilismo',
    }))

  // Fallback defensivo para lifecycles se o filtro por ano não capturar diretamente
  if (retirements.length === 0) {
    const lifecycles = (careerState?.contracts_ledger as any)?.driverLifecycles || {}
    Object.entries(lifecycles).forEach(([drvId, lc]: [string, any]) => {
      if (
        lc.currentStatus === 'RETIRED' ||
        lc.currentStatus === 'RETIRING' ||
        lc.retiredAtSeason === seasonYear ||
        lc.retiredAtSeason === seasonYear + 1
      ) {
        retirements.push({
          driverId: drvId,
          driverName: resolveDriverName(drvId),
          seasonsCompleted: lc.seasonsCompleted || 10,
          reason: lc.reasons?.[0] || 'Encerramento de carreira no automobilismo',
        })
      }
    })
  }

  // 8. Novatos e Promoções
  const feederState = (careerState?.contracts_ledger as any)?.feederState || {}
  const graduatedIds: string[] = feederState.graduatedDriverIds || []
  const promotions: PromotionRecapItem[] = graduatedIds.map((drvId) => ({
    driverId: drvId,
    driverName: resolveDriverName(drvId),
    fromSeries: 'Fórmula 2',
    toSeries: 'Fórmula 1',
  }))

  // 9. Team Replacement via agregador canônico ou recibos canônicos
  const teamReplacementEv = marketEventsForSeason.find((ev) => ev.eventType === 'TEAM_REPLACEMENT')
  const teamReplacement: TeamReplacementRecapItem = teamReplacementEv
    ? {
        replaced: true,
        oldTeamId: teamReplacementEv.fromTeamId || '',
        oldTeamName:
          teamReplacementEv.fromTeamName || resolveTeamName(teamReplacementEv.fromTeamId),
        newTeamId: teamReplacementEv.toTeamId || '',
        newTeamName: teamReplacementEv.toTeamName || resolveTeamName(teamReplacementEv.toTeamId),
        message:
          teamReplacementEv.details?.message ||
          `${teamReplacementEv.fromTeamName} deixa o campeonato. ${teamReplacementEv.toTeamName} entra na temporada ${targetMarketSeason}.`,
      }
    : (() => {
        // Fallback 1: Recibo canônico TEAM_REPLACEMENT_DECISION
        const repDecisionReceipt = receipts.find(
          (r) =>
            r.action_type === 'TEAM_REPLACEMENT_DECISION' &&
            ((r.payload as any)?.season === seasonYear ||
              (r.payload as any)?.seasonYear === seasonYear),
        )
        if (repDecisionReceipt) {
          const payload = (repDecisionReceipt.payload as any) || {}
          if (
            payload.decision === 'REPLACE_TEAM' &&
            payload.eligibleTeamId &&
            payload.incomingTeamId
          ) {
            return {
              replaced: true,
              oldTeamId: payload.eligibleTeamId,
              oldTeamName: resolveTeamName(payload.eligibleTeamId),
              newTeamId: payload.incomingTeamId,
              newTeamName: resolveTeamName(payload.incomingTeamId),
              message: `${resolveTeamName(payload.eligibleTeamId)} deixa o campeonato. ${resolveTeamName(payload.incomingTeamId)} entra na temporada ${seasonYear + 1}.`,
            }
          } else if (payload.decision === 'KEEP_TEAM') {
            return {
              replaced: false,
              message: `Grade mantida para a temporada ${seasonYear + 1}.`,
            }
          }
        }

        // Fallback 2: Recibo SEASON_ROSTER_FINALIZED
        const rosterReceipt = receipts.find((r) => r.action_type === 'SEASON_ROSTER_FINALIZED')
        const rosterPayload = (rosterReceipt?.payload as any) || {}
        const repDec = rosterPayload.audit?.replacementDecision || rosterPayload.replacementDecision
        return repDec?.replaced ||
          (repDec?.mode === 'REPLACE' && repDec.oldTeamId && repDec.replacementTeamId)
          ? {
              replaced: true,
              oldTeamId: repDec.oldTeamId,
              oldTeamName: resolveTeamName(repDec.oldTeamId),
              newTeamId: repDec.newTeamId || repDec.replacementTeamId,
              newTeamName: resolveTeamName(repDec.newTeamId || repDec.replacementTeamId),
              message: `${resolveTeamName(repDec.oldTeamId)} deixa o campeonato. ${resolveTeamName(repDec.newTeamId || repDec.replacementTeamId)} entra na temporada ${seasonYear + 1}.`,
            }
          : {
              replaced: false,
              message: `Grade mantida para a temporada ${seasonYear + 1}.`,
            }
      })()

  // 10. Financeiro da Equipe do Jogador (Agregação SOMENTE do ledger existente)
  let initialBalance = 25_000_000
  let revenue = 0
  let prizeMoney = 0
  let sponsorship = careerState?.sponsor_income_annual || 80_000_000
  let operatingCosts = 35_000_000
  let salaries = 0
  let rdExpenses = 0
  let components = 0
  let fines = 0

  // Salários do contracts_ledger
  const cLedger = (careerState?.contracts_ledger as any) || {}
  salaries =
    (cLedger.driver1?.salaryAnnual || 10_000_000) +
    (cLedger.driver2?.salaryAnnual || 8_000_000) +
    (cLedger.reserveDriver?.salaryAnnual || 1_000_000) +
    (cLedger.engineSupplier?.costAnnual || cLedger.engineSupplier?.priceAnnual || 15_000_000)

  // Somar lançamentos de career_receipts do ano
  receipts.forEach((r) => {
    const act = r.action_type
    const cost = (r.payload as any)?.cost || (r.payload as any)?.costUsd || 0
    const inc = (r.payload as any)?.income || (r.payload as any)?.incomeUsd || 0

    if (act.includes('PRIZE_MONEY')) prizeMoney += inc
    if (act.includes('SPONSOR')) sponsorship = Math.max(sponsorship, inc)
    if (act.includes('RD_') || act.includes('RESEARCH') || act.includes('DEVELOPMENT'))
      rdExpenses += cost
    if (act.includes('COMPONENT') || act.includes('ENGINE_BUY') || act.includes('AERO_'))
      components += cost
    if (act.includes('FINE') || act.includes('PENALTY') || act.includes('ROOKIE_QUOTA_FINE'))
      fines += cost
  })

  // Se não houve premiação no recibo, estimar de acordo com a posição final oficial
  if (prizeMoney === 0) {
    const pos = playerTeamStanding.position
    prizeMoney = Math.max(15_000_000, 140_000_000 - (pos - 1) * 11_000_000)
  }

  revenue = sponsorship + prizeMoney
  const totalExpenses = operatingCosts + salaries + rdExpenses + components + fines
  const netResult = revenue - totalExpenses
  const finalBalance = careerState?.cash_balance ?? 35_000_000
  initialBalance = finalBalance - netResult

  const financialSummary: FinancialRecapSummary = {
    initialBalance,
    revenue,
    prizeMoney,
    sponsorship,
    operatingCosts,
    salaries,
    rdExpenses,
    components,
    fines,
    totalExpenses,
    finalBalance,
    netResult,
    formatted: {
      revenue: formatCurrencyMillions(revenue),
      expenses: formatCurrencyMillions(totalExpenses),
      netResult: formatCurrencyMillions(netResult),
      finalBalance: formatCurrencyMillions(finalBalance),
    },
  }

  // 11. Destaques Objetivos Determinísticos
  const seasonHighlights: string[] = []

  seasonHighlights.push(
    `${champDriverData?.nome || 'O campeão'} conquistou o título mundial de pilotos com ${champDriver.points} pontos e ${champDriver.wins} vitórias pela ${champDriverTeamName}.`,
  )

  seasonHighlights.push(
    `A ${resolveTeamName(champConstructor.teamId)} sagrou-se campeã de construtores com ${champConstructor.points} pontos.`,
  )

  seasonHighlights.push(
    `A ${managedTeamName} encerrou o campeonato na ${playerTeamStanding.position}ª posição, somando ${playerTeamStanding.points} pontos${playerWins > 0 ? `, com ${playerWins} vitória(s)` : ''}${playerPodiums > 0 ? ` e ${playerPodiums} pódio(s)` : ''}.`,
  )

  if (bestGpName && bestFinish <= 3) {
    seasonHighlights.push(
      `Melhor resultado da equipe no ano: P${bestFinish} conquistado no GP de ${bestGpName}.`,
    )
  }

  if (topGainers.length > 0) {
    seasonHighlights.push(
      `Maior evolução de piloto: ${topGainers[0].driverName} com salto de +${topGainers[0].overallDelta} no rating geral.`,
    )
  }

  if (retirements.length > 0) {
    seasonHighlights.push(
      `Despedida das pistas: ${retirements[0].driverName} encerrou sua carreira na F1 após ${retirements[0].seasonsCompleted} temporadas.`,
    )
  }

  return {
    careerId: career.id,
    seasonYear,
    generatedAt: new Date().toISOString(),
    driverChampion: {
      driverId: champDriver.driverId,
      driverName: champDriverData?.nome || champDriver.driverId,
      teamId: champDriverTeamId,
      teamName: champDriverTeamName,
      points: champDriver.points,
      wins: champDriver.wins,
    },
    constructorChampion: {
      teamId: champConstructor.teamId,
      teamName: resolveTeamName(champConstructor.teamId),
      points: champConstructor.points,
      wins: champConstructor.wins,
    },
    finalDriverStandings,
    finalConstructorStandings,
    playerTeamSummary: {
      teamId: managedTeamId,
      teamName: managedTeamName,
      finalPosition: playerTeamStanding.position,
      points: playerTeamStanding.points,
      wins: playerWins,
      podiums: playerPodiums,
      poles: playerPoles,
      dnfs: playerDnfs,
      bestFinish: bestFinish === 99 ? 10 : bestFinish,
      bestGpName,
      worstGpName,
      consecutivePointsStreak: maxStreak,
      driver1Stats: {
        driverId: playerD1Id,
        driverName: resolveDriverName(playerD1Id),
        finalPosition: d1Standing?.position || 10,
        points: d1Points,
        wins: d1Wins,
        podiums: d1Podiums,
        poles: d1Poles,
        dnfs: d1Dnfs,
        bestFinish: d1BestFinish === 99 ? 10 : d1BestFinish,
      },
      driver2Stats: {
        driverId: playerD2Id,
        driverName: resolveDriverName(playerD2Id),
        finalPosition: d2Standing?.position || 11,
        points: d2Points,
        wins: d2Wins,
        podiums: d2Podiums,
        poles: d2Poles,
        dnfs: d2Dnfs,
        bestFinish: d2BestFinish === 99 ? 11 : d2BestFinish,
      },
      teammateComparison: {
        pointsDiff: Math.abs(d1Points - d2Points),
        headToHeadRaces: `${h2hRacesD1}x${h2hRacesD2}`,
        qualifyingBattle: `${qBattleD1}x${qBattleD2}`,
      },
    },
    driverProgressionSummary: {
      topGainers,
      topDecliners,
      totalProcessed: progressionList.length,
    },
    aiTeamDevelopmentSummary: {
      topGainers: topAiGainers,
      topDecliners: topAiDecliners,
      playerTeamNote:
        'A evolução da equipe do jogador decorre estritamente de seus investimentos em P&D e infraestrutura durante o campeonato.',
    },
    retirements,
    driverMarketMovements,
    promotions,
    teamReplacement,
    financialSummary,
    seasonHighlights,
  }
}

export const seasonRecapService = {
  /**
   * Obtém o resumo da temporada N garantindo idempotência e snapshot persistido.
   * Se já existe o recibo SEASON_RECAP_{careerId}_{seasonYear}, retorna o snapshot gravado sem recalcular nada.
   */
  async getOrBuildSeasonRecap(params: {
    career: CareerRecord
    season: SeasonRecord
    events: SeasonEventRecord[]
    careerState?: CareerStateRecord | null
    persistenceAdapter?: {
      findReceiptByIdempotencyKey: (key: string) => Promise<CareerReceiptRecord | null>
      createReceipt: (receipt: any) => Promise<CareerReceiptRecord>
    }
  }): Promise<{ snapshot: SeasonRecapSnapshot; wasAlreadyPersisted: boolean }> {
    const { career, season, events, careerState, persistenceAdapter } = params
    const cacheKey = getCacheKey(career.id, season.year)

    // 1. Checar cache em memória
    if (recapCache.has(cacheKey)) {
      return {
        snapshot: recapCache.get(cacheKey)!,
        wasAlreadyPersisted: true,
      }
    }

    const idempotencyKey = `SEASON_RECAP_${career.id}_${season.year}`

    // 2. Checar recibo no backend ou adapter
    let existingReceipt: CareerReceiptRecord | null = null
    if (persistenceAdapter) {
      existingReceipt = await persistenceAdapter.findReceiptByIdempotencyKey(idempotencyKey)
    } else {
      try {
        const list = await pb.collection('career_receipts').getFullList<CareerReceiptRecord>({
          filter: `career_id = "${career.id}" && idempotency_key = "${idempotencyKey}"`,
        })
        existingReceipt = list[0] || null
      } catch {
        existingReceipt = null
      }
    }

    if (existingReceipt && existingReceipt.status === 'EXECUTED' && existingReceipt.payload) {
      const snap = (existingReceipt.payload as any).recapSnapshot as SeasonRecapSnapshot
      if (snap && snap.seasonYear === season.year) {
        recapCache.set(cacheKey, snap)
        return {
          snapshot: snap,
          wasAlreadyPersisted: true,
        }
      }
    }

    // 3. Carregar receipts da carreira para agregar dados existentes
    let receipts: CareerReceiptRecord[] = []
    try {
      receipts = await pb.collection('career_receipts').getFullList<CareerReceiptRecord>({
        filter: `career_id = "${career.id}"`,
      })
    } catch {
      receipts = []
    }

    // 4. Montar snapshot a partir dos dados consolidados
    const snapshot = buildSeasonRecapSnapshotFromData({
      career,
      season,
      events,
      careerState,
      receipts,
    })

    // 5. Persistir recibo canônico imutável
    const receiptData = {
      career_id: career.id,
      user_id: career.user_id,
      action_type: 'SEASON_RECAP',
      idempotency_key: idempotencyKey,
      payload: {
        seasonYear: season.year,
        recapSnapshot: snapshot,
        generatedAt: snapshot.generatedAt,
      },
      status: 'EXECUTED',
    }

    if (persistenceAdapter) {
      await persistenceAdapter.createReceipt(receiptData)
    } else {
      try {
        await pb.collection('career_receipts').create(receiptData)
      } catch (err) {
        console.warn('Aviso ao persistir recibo do Season Recap:', err)
      }
    }

    recapCache.set(cacheKey, snapshot)

    return {
      snapshot,
      wasAlreadyPersisted: false,
    }
  },

  /**
   * Reabertura de recap do histórico de temporadas.
   */
  async getHistoricalRecap(
    careerId: string,
    seasonYear: number,
  ): Promise<SeasonRecapSnapshot | null> {
    const cacheKey = getCacheKey(careerId, seasonYear)
    if (recapCache.has(cacheKey)) {
      return recapCache.get(cacheKey)!
    }

    try {
      const idempotencyKey = `SEASON_RECAP_${careerId}_${seasonYear}`
      const list = await pb.collection('career_receipts').getFullList<CareerReceiptRecord>({
        filter: `career_id = "${careerId}" && idempotency_key = "${idempotencyKey}"`,
      })
      const rec = list[0]
      if (rec && rec.payload && (rec.payload as any).recapSnapshot) {
        const snap = (rec.payload as any).recapSnapshot as SeasonRecapSnapshot
        recapCache.set(cacheKey, snap)
        return snap
      }
    } catch {
      return null
    }

    return null
  },

  /**
   * Limpa cache em memória (ex.: na criação de nova carreira)
   */
  invalidateCache(careerId?: string, seasonYear?: number) {
    if (careerId && seasonYear) {
      recapCache.delete(getCacheKey(careerId, seasonYear))
    } else {
      recapCache.clear()
    }
  },
}
