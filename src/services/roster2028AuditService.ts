/**
 * APEX-ROSTER-2028-01 — ETAPA 4A: Auditoria e preview da regularização contratual 2028.
 *
 * SERVIÇO 100% READ-ONLY. Nenhum caminho deste arquivo grava dados.
 *
 * Lê os contratos vigentes/futuros (end_season >= 2028) da carreira informada,
 * resolve identidade canônica de pilotos/equipes e produz:
 *  - inventário de contratos por equipe/função (com signed_at real);
 *  - conflitos (mais de 1 titular 1 / titular 2 / reserva contratado);
 *  - sugestões de redistribuição baseadas em rosterIntegrity2028Service.buildTeamRosterSlots;
 *  - recibos do jogo (contracts/news counts) para comprovar ausência de mutação.
 *
 * Restrições rígidas do usuário (ETAPA 4A):
 *  - não alterar contratos, notícias ou qualquer registro da carreira real;
 *  - não executar finalizeSeasonRoster nem mercado anual integrado;
 *  - Audi sem decisão automática (caso humano apresentado à parte na UI).
 */

import pb from '@/lib/pocketbase/client'
import { drivers, teams, findCanonicalDriver } from '@/data/game'
import {
  buildTeamRosterSlots,
  getActiveSportContractsForYear,
  isDevelopmentContract,
  type RosterRole,
  type TeamRosterSlots,
  type RosterSlotContract,
} from '@/services/rosterIntegrity2028Service'
import { APP_VERSION } from '@/config/version'

export const TARGET_SEASON = 2028

/** Carreira alvo da auditoria (somente leitura). */
export const AUDIT_CAREER_ID = 'dz6x70tw5ce3vbr'
export const AUDIT_CAREER_NAME = 'Fórmula 1 - 2026 - oficial'

/** Equipe gerida pelo jogador humano — jamais recebe decisão automática. */
export const HUMAN_CONTROLLED_TEAM_ID = 'team_0006' // Audi
export const HUMAN_CONTROLLED_TEAM_NAME = 'Audi'

export const ROLE_LABEL: Record<RosterRole, string> = {
  PRIMARY_1: 'Titular 1',
  PRIMARY_2: 'Titular 2',
  RESERVE: 'Reserva',
}

export interface AuditContract {
  id: string
  driverId: string
  driverName: string
  driverShort: string
  teamId: string
  teamName: string
  teamShort: string
  role: string
  roleLabel: string
  startSeason: number
  endSeason: number
  signedAt: string | null
  salary: number
  exitClause: number
  contractStatus: string
  source: string
  isProposal: boolean
  isDevelopment: boolean
  newsCount: number
  newsTitles: string[]
}

export interface TeamAudit {
  teamId: string
  teamName: string
  teamShort: string
  teamColor: string
  isHumanControlled: boolean
  contracts: AuditContract[]
  slots: TeamRosterSlots | null
  slotSummary: {
    primary1: string | null
    primary2: string | null
    reserve: string | null
    excess: string[]
    missing: string[]
  }
  conflicts: string[]
  suggestions: string[]
}

export interface Roster2028AuditReport {
  careerId: string
  careerName: string
  targetSeason: number
  generatedAt: string
  appVersion: string
  totalContractsTarget: number
  signedCount: number
  proposalCount: number
  teams: TeamAudit[]
  conflictingTeams: number
  excessContracts: number
  transferNews: {
    total2028: number
    matchedToContracts: number
    withoutContract: number
    unmatched: Array<{ id: string; title: string; created: string }>
  }
  readOnlyProof: {
    contractsBefore: number
    newsBefore: number
    note: string
  }
  transferWaveAnalysis: {
    announcedNews: number
    individualizedContracts: number
    divergenceExplained: string
  }
}

const teamById = new Map(teams.map((t) => [t.id, t]))

function teamNameOf(teamId: string): string {
  return teamById.get(teamId)?.nome ?? teamId
}

function teamShortOf(teamId: string): string {
  return teamById.get(teamId)?.codigo ?? teamId
}

function driverNameOf(driverId: string): string {
  return findCanonicalDriver(driverId)?.nome ?? driverId
}

function driverShortOf(driverId: string): string {
  return findCanonicalDriver(driverId)?.sigla ?? driverId
}

/** Normaliza a função bruta do contrato para as 3 vagas esportivas ou desenvolvimento. */
function normalizeRole(rawRole: string | null | undefined): RosterRole | 'DEVELOPMENT' {
  const role = String(rawRole ?? '').toUpperCase()
  if (role === 'ACADEMY' || role === 'DEVELOPMENT') return 'DEVELOPMENT'
  if (role === 'PRIMARY_1' || role === 'PRIMARY_2' || role === 'RESERVE') {
    return role as RosterRole
  }
  if (role.includes('PRIMARY_2') || role.includes('SECONDARY')) return 'PRIMARY_2'
  if (role.includes('PRIMARY_1') || role.includes('PRIMARY')) return 'PRIMARY_1'
  return 'RESERVE'
}

/** Proposta = contrato ainda não efetivado (status de negociação OU origem de proposta). */
function contractIsProposal(c: {
  contract_status?: string | null
  source?: string | null
}): boolean {
  const status = String(c.contract_status ?? '').toUpperCase()
  const source = String(c.source ?? '').toUpperCase()
  return (
    status === 'PROPOSED' ||
    status === 'NEGOTIATING' ||
    status === 'DRAFT' ||
    status === 'REJECTED' ||
    status === 'CANCELLED' ||
    source.includes('PROPOSAL') ||
    source.includes('AI_OFFER')
  )
}

/** Ler contratos com vigência no ano alvo — READ-ONLY. */
export async function loadTargetContracts(careerId: string): Promise<any[]> {
  return pb.collection('driver_contracts').getFullList({
    filter: `career_id='${careerId}' && end_season>=${TARGET_SEASON}`,
    sort: 'team_id,signed_at,id',
  })
}

/** Ler notícias de transferência do ano alvo — READ-ONLY. */
export async function loadTransferNews(careerId: string): Promise<any[]> {
  return pb
    .collection('paddock_news')
    .getFullList({
      filter: `career_id='${careerId}' && news_type='TRANSFER' && season_year>=${TARGET_SEASON}`,
      sort: '-created',
    })
    .catch(() => [] as any[])
}

/** Contadores de contratos e notícias — READ-ONLY, para o recibo "antes = depois". */
export async function loadReadOnlyCounters(careerId: string): Promise<{
  contracts: number
  news: number
}> {
  const [contracts, news] = await Promise.all([
    pb.collection('driver_contracts').getFullList({ filter: `career_id='${careerId}'` }),
    pb
      .collection('paddock_news')
      .getFullList({ filter: `career_id='${careerId}'` })
      .catch(() => [] as any[]),
  ])
  return { contracts: contracts.length, news: news.length }
}

/**
 * Audita os contratos de 2028 da carreira, sem escrever nada.
 * Reuso: rosterIntegrity2028Service.buildTeamRosterSlots (ordem por signed_at REAL).
 * Não executa finalizeSeasonRoster nem qualquer transição de elenco.
 */
export async function buildRoster2028AuditReport(
  careerId: string = AUDIT_CAREER_ID,
): Promise<Roster2028AuditReport> {
  const before = await loadReadOnlyCounters(careerId)
  const contracts = await loadTargetContracts(careerId)
  const news = await loadTransferNews(careerId)

  // Vincula notícias de transferência aos contratos pelo par piloto/equipe.
  const newsByContractKey = new Map<string, any[]>() // `${driver}|${team}` -> news
  const matchedNewsIds = new Set<string>()
  for (const n of news) {
    const data = n?.data ?? {}
    const driverId = data.driver_id ?? data.driverId ?? null
    const toTeam = data.to_team_id ?? data.toTeamId ?? data.team_id ?? null
    if (!driverId) continue
    for (const teamCandidate of toTeam ? [toTeam] : []) {
      const key = `${driverId}|${teamCandidate}`
      const list = newsByContractKey.get(key) ?? []
      list.push(n)
      newsByContractKey.set(key, list)
    }
  }

  const grouped = new Map<string, any[]>()
  for (const c of contracts) {
    const key = c.team_id ?? 'sem_equipe'
    const list = grouped.get(key) ?? []
    list.push(c)
    grouped.set(key, list)
  }

  const f1TeamIds = Array.from(grouped.keys())
  const allContractInputs: RosterSlotContract[] = contracts.map((c) => ({
    id: c.id,
    driver_id: c.driver_id,
    team_id: c.team_id,
    role: c.role ?? 'RESERVE',
    start_season: Number(c.start_season ?? 0),
    end_season: Number(c.end_season ?? 0),
    contract_status: c.contract_status ?? 'ACTIVE',
    source: c.source ?? '',
    signed_at: c.signed_at ?? '',
  }))

  const slotsByTeam = buildTeamRosterSlots({
    contracts: allContractInputs,
    teamIds: f1TeamIds,
    f1TeamIds,
    targetYear: TARGET_SEASON,
    driverNameResolver: driverNameOf,
  })

  const teamAudits: TeamAudit[] = []

  for (const [teamId, teamContracts] of grouped) {
    const slots = slotsByTeam.get(teamId) ?? null

    const auditContracts: AuditContract[] = teamContracts
      .map((c) => {
        const role = normalizeRole(c.role)
        const isProposal = contractIsProposal(c)
        const linkedNews = newsByContractKey.get(`${c.driver_id}|${teamId}`) ?? []
        return {
          id: c.id,
          driverId: c.driver_id,
          driverName: driverNameOf(c.driver_id),
          driverShort: driverShortOf(c.driver_id),
          teamId,
          teamName: teamNameOf(teamId),
          teamShort: teamShortOf(teamId),
          role: c.role ?? '',
          roleLabel:
            role === 'DEVELOPMENT'
              ? 'Desenvolvimento'
              : (ROLE_LABEL[role as RosterRole] ?? c.role ?? 'Reserva'),
          startSeason: Number(c.start_season ?? 0),
          endSeason: Number(c.end_season ?? 0),
          signedAt: c.signed_at ?? null,
          salary: Number(c.salary ?? 0),
          exitClause: Number(c.exit_clause ?? c.penalty ?? 0),
          contractStatus: c.contract_status ?? '',
          source: c.source ?? '',
          isProposal,
          isDevelopment: isDevelopmentContract({ role: c.role ?? '' }),
          newsCount: linkedNews.length,
          newsTitles: linkedNews.map((n: any) => n.title ?? n.headline ?? n.id),
        }
      })
      .sort((a, b) => {
        const sa = a.signedAt ? new Date(a.signedAt).getTime() : 0
        const sb = b.signedAt ? new Date(b.signedAt).getTime() : 0
        return sa - sb
      })

    const slotSummary = {
      primary1: slots?.PRIMARY_1?.driverName ?? null,
      primary2: slots?.PRIMARY_2?.driverName ?? null,
      reserve: slots?.RESERVE?.driverName ?? null,
      excess: (slots?.excess ?? []).map((e) => e.driverName),
      missing: (slots?.missing ?? []).map((m) => ROLE_LABEL[m]),
    }

    const conflicts: string[] = []
    if (slotSummary.excess.length > 0) {
      conflicts.push(
        `Excesso esportivo: ${slotSummary.excess.length} contrato(s) não cabem em Titular 1/Titular 2/Reserva — ${slotSummary.excess.join(', ')}`,
      )
    }
    if (slotSummary.missing.length > 0) {
      conflicts.push(`Vaga(s) em aberto para 2028: ${slotSummary.missing.join(', ')}`)
    }
    const signedByRole = new Map<string, number>()
    for (const c of auditContracts) {
      if (c.isProposal || c.isDevelopment) continue
      signedByRole.set(c.roleLabel, (signedByRole.get(c.roleLabel) ?? 0) + 1)
    }
    for (const [roleLabel, count] of signedByRole) {
      if (count > 1) {
        conflicts.push(
          `${count} contratos assinados disputando a mesma função "${roleLabel}" (legado PRIMARY_1 da IA antiga)`,
        )
      }
    }

    const suggestions: string[] = []
    if (slotSummary.excess.length > 0) {
      const excessNames = slotSummary.excess.join(', ')
      suggestions.push(
        `Opção 1 (redistribuição): reclassificar contratos válidos entre as 3 vagas por ordem de assinatura — excedentes atuais: ${excessNames}.`,
      )
      suggestions.push(
        `Opção 2 (bloqueio/cancelamento): impedir propostas excedentes ainda não efetivadas; contratos assinados e noticiados só encerram via operação contratual legítima com notícia posterior.`,
      )
    }
    if (slotSummary.missing.length > 0) {
      suggestions.push(`Preencher vaga(s) em aberto: ${slotSummary.missing.join(', ')}.`)
    }

    teamAudits.push({
      teamId,
      teamName: teamNameOf(teamId),
      teamShort: teamShortOf(teamId),
      teamColor: teamById.get(teamId)?.corPrimaria ?? '#666666',
      isHumanControlled: teamId === HUMAN_CONTROLLED_TEAM_ID,
      contracts: auditContracts,
      slots,
      slotSummary,
      conflicts,
      suggestions,
    })
  }

  // Equipes canônicas F1 sem nenhum contrato para 2028 também entram no preview.
  for (const t of teams) {
    if (!teamAudits.some((a) => a.teamId === t.id)) {
      teamAudits.push({
        teamId: t.id,
        teamName: t.nome,
        teamShort: t.codigo,
        teamColor: t.corPrimaria,
        isHumanControlled: t.id === HUMAN_CONTROLLED_TEAM_ID,
        contracts: [],
        slots: slotsByTeam.get(t.id) ?? null,
        slotSummary: {
          primary1: slotsByTeam.get(t.id)?.PRIMARY_1?.driverName ?? null,
          primary2: slotsByTeam.get(t.id)?.PRIMARY_2?.driverName ?? null,
          reserve: slotsByTeam.get(t.id)?.RESERVE?.driverName ?? null,
          excess: [],
          missing: ['Titular 1', 'Titular 2', 'Reserva'],
        },
        conflicts: ['Nenhum contrato com vigência em 2028 registrado'],
        suggestions: [],
      })
    }
  }

  teamAudits.sort((a, b) => a.teamName.localeCompare(b.teamName))

  const signedCount = teamAudits.reduce(
    (acc, t) => acc + t.contracts.filter((c) => !c.isProposal && !c.isDevelopment).length,
    0,
  )
  const proposalCount = teamAudits.reduce(
    (acc, t) => acc + t.contracts.filter((c) => c.isProposal && !c.isDevelopment).length,
    0,
  )
  const excessContracts = teamAudits.reduce((acc, t) => acc + t.slotSummary.excess.length, 0)

  // Análise da divergência 24x23: notícias de transferência de 2028 vs contratos individualizados.
  const unmatchedNews = news.filter((n) => {
    const data = n?.data ?? {}
    const driverId = data.driver_id ?? data.driverId ?? null
    const toTeam = data.to_team_id ?? data.toTeamId ?? data.team_id ?? null
    if (!driverId || !toTeam) return true
    const key = `${driverId}|${toTeam}`
    return !contracts.some((c) => c.driver_id === driverId && c.team_id === toTeam)
  })

  const after = await loadReadOnlyCounters(careerId)

  return {
    careerId,
    careerName: AUDIT_CAREER_NAME,
    targetSeason: TARGET_SEASON,
    generatedAt: new Date().toISOString(),
    appVersion: APP_VERSION,
    totalContractsTarget: contracts.length,
    signedCount,
    proposalCount,
    teams: teamAudits,
    conflictingTeams: teamAudits.filter((t) => t.conflicts.length > 0).length,
    excessContracts,
    transferNews: {
      total2028: news.length,
      matchedToContracts: news.length - unmatchedNews.length,
      withoutContract: unmatchedNews.length,
      unmatched: unmatchedNews.map((n) => ({
        id: n.id,
        title: n.title ?? n.headline ?? n.id,
        created: n.created ?? '',
      })),
    },
    readOnlyProof: {
      contractsBefore: before.contracts,
      newsBefore: before.news,
      note: 'Serviço exclusivamente leitura — nenhum caminho de escrita (create/update/delete) existe neste módulo.',
    },
    transferWaveAnalysis: {
      announcedNews: news.length,
      individualizedContracts: contracts.length,
      divergenceExplained:
        unmatchedNews.length === 0
          ? 'Toda notícia de transferência de 2028 tem contrato correspondente (piloto+equipe) — divergência esclarecida.'
          : `${unmatchedNews.length} notícia(s) sem contrato correspondente (piloto+equipe) — ver lista de não pareadas.`,
    },
  }
}
