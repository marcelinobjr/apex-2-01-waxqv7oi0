/**
 * APEX GP Manager 2.0 — APEX-ROSTER-2028-01 (P0)
 * Integridade de mercado de pilotos, elencos e F1 Academy.
 *
 * Regras centrais (especificação do usuário, verbatim):
 * - 33 equipes do catálogo, exatamente um campeonato por equipe (F1 ou F1 Academy);
 * - Cada equipe: Titular 1, Titular 2 e Reserva — 3 vagas esportivas, sem duplicidade;
 * - Distribuição DINÂMICA pelos IDs das equipes participantes da F1 (sem listas fixas);
 * - Contratos de academia/desenvolvimento são identificados separadamente
 *   (não criam titulares nem reservas);
 * - Notícia de contratação concluída só existe com contrato confirmado no banco;
 * - Transição anual idempotente: repetir não cria contratos nem notícias duplicadas;
 * - Equipe humana: IA nunca decide; conflitos exigem decisão do jogador;
 * - 2027 em andamento é intocado; nada fixado em anos ou nomes de equipe.
 */

import { findCanonicalDriver } from '@/data/game'

export type RosterRole = 'PRIMARY_1' | 'PRIMARY_2' | 'RESERVE'

export interface RosterSlotContract {
  id: string
  driver_id: string
  team_id: string
  role: string
  start_season: number
  end_season: number
  contract_status: string
  source?: string
  signed_at?: string
}

/** Identifica se um contrato é um vínculo de desenvolvimento (não esportivo). */
export function isDevelopmentContract(c: { role: string; contract_status?: string }): boolean {
  return c.role === 'ACADEMY' || c.role === 'DEVELOPMENT'
}

/** Statuses que não representam vínculo esportivo em vigência. */
export function isInactiveContractStatus(status: string): boolean {
  return (
    status === 'PROPOSED' ||
    status === 'NEGOTIATING' ||
    status === 'REJECTED' ||
    status === 'CANCELLED' ||
    status === 'EXPIRED' ||
    status === 'TERMINATED'
  )
}

/** Contratos esportivos em vigência (ACTIVE/FUTURE/ACCEPTED) sobrepostos ao ano.
 * Contratos de desenvolvimento (ACADEMY/DEVELOPMENT) não são vínculos esportivos:
 * um piloto pode ter vínculo de desenvolvimento sem disputar o campeonato pela
 * equipe que o financia (especificação APEX-ROSTER-2028-01, item 2).
 */
export function getActiveSportContractsForYear<T extends RosterSlotContract>(
  contracts: T[],
  year: number,
): T[] {
  return contracts.filter(
    (c) =>
      !isInactiveContractStatus(c.contract_status) &&
      !isDevelopmentContract(c) &&
      c.start_season <= year &&
      c.end_season >= year,
  )
}

/** IDs canônicos (driver_XXXX) iguais mesmo misturando driver_/pil_. */
export function sameCanonicalDriverId(a: string, b: string): boolean {
  return a.replace(/^(driver_|pil_)/, '') === b.replace(/^(driver_|pil_)/, '')
}

export interface SeatOccupant {
  contractId: string
  driverId: string
  driverName: string
  role: RosterRole
  source: string
}

export interface TeamRosterSlots {
  teamId: string
  championship: 'F1' | 'F1_ACADEMY'
  PRIMARY_1: SeatOccupant | null
  PRIMARY_2: SeatOccupant | null
  RESERVE: SeatOccupant | null
  /** Pilotos esportivos em vigência que não couberam em nenhuma vaga (excesso). */
  excess: SeatOccupant[]
  /** Vazios apenas quando falta piloto (a IA deve preencher depois). */
  missing: RosterRole[]
}

/**
 * Distribuição determinística de TODAS as vagas esportivas para o ano alvo.
 * Respeita a ordem efetiva das assinaturas (ordem do array de contratos) e,
 * dentro da mesma vaga concorrida, prioriza: contrato efetivo mais antigo,
 * depois PRIMARY_1/2 sobre RESERVE. Desenvolvimento (ACADEMY) é ignorado.
 * Nunca muta contratos: apenas classifica.
 * ROSTER-INTEGRITY-01B (APEX-ROSTER-2028-01): a ordem efetiva usa a data real de
 * assinatura (signed_at do registro original) — nunca a data da notícia.
 */
export function buildTeamRosterSlots<
  T extends RosterSlotContract & { contract_status: string },
>(params: {
  contracts: T[]
  teamIds: string[]
  f1TeamIds: string[]
  targetYear: number
  driverNameResolver?: (driverId: string) => string
}): Map<string, TeamRosterSlots> {
  const { contracts, teamIds, f1TeamIds, targetYear } = params
  const f1Set = new Set(f1TeamIds)
  const nameOf =
    params.driverNameResolver ||
    ((driverId: string) => findCanonicalDriver(driverId)?.nome || driverId)

  const eligible = getActiveSportContractsForYear(contracts, targetYear)

  const result = new Map<string, TeamRosterSlots>()
  for (const teamId of teamIds) {
    result.set(teamId, {
      teamId,
      championship: f1Set.has(teamId) ? 'F1' : 'F1_ACADEMY',
      PRIMARY_1: null,
      PRIMARY_2: null,
      RESERVE: null,
      excess: [],
      missing: [],
    })
  }

  // Ordena: mais antigo primeiro (ordem efetiva das assinaturas, pelo signed_at
  // REAL do registro de contrato); desempate estável pela ordem do array.
  const sorted = [...eligible]
    .map((c, idx) => ({ c, idx }))
    .sort((a, b) => {
      const sa = new Date(a.c.signed_at || '').getTime() || 0
      const sb = new Date(b.c.signed_at || '').getTime() || 0
      if (sa !== sb) return sa - sb
      return a.idx - b.idx
    })
    .map((e) => e.c)

  const driverTaken = new Map<string, string>() // driverCanonical -> teamId

  for (const c of sorted) {
    const slots = result.get(c.team_id)
    if (!slots) continue
    if (isDevelopmentContract(c)) continue

    const occupant: SeatOccupant = {
      contractId: c.id,
      driverId: c.driver_id,
      driverName: nameOf(c.driver_id),
      role: (c.role as RosterRole) || 'RESERVE',
      source: c.source || 'INITIAL_SETUP',
    }

    // Já disputou vaga em outra equipe neste ano? mantém a primeira (ordem efetiva).
    // O mesmo piloto não pode ocupar duas vagas competitivas na mesma temporada.
    const driverKey = c.driver_id.replace(/^(driver_|pil_)/, '')
    const existingTeam = driverTaken.get(driverKey)
    if (existingTeam && existingTeam !== c.team_id) {
      slots.excess.push(occupant)
      continue
    }
    driverTaken.set(driverKey, c.team_id)

    if (occupant.role === 'PRIMARY_1' && !slots.PRIMARY_1) slots.PRIMARY_1 = occupant
    else if (occupant.role === 'PRIMARY_2' && !slots.PRIMARY_2) slots.PRIMARY_2 = occupant
    else if (occupant.role === 'RESERVE' && !slots.RESERVE) slots.RESERVE = occupant
    else slots.excess.push(occupant)
  }

  for (const slots of result.values()) {
    if (!slots.PRIMARY_1) slots.missing.push('PRIMARY_1')
    if (!slots.PRIMARY_2) slots.missing.push('PRIMARY_2')
    if (!slots.RESERVE) slots.missing.push('RESERVE')
    // Requalifica excesso para vagas ainda vazias (redistribuição válida, sem
    // apagar contrato nem notícia histórica).
    const stillExcess: SeatOccupant[] = []
    for (const occ of slots.excess) {
      if (!slots.PRIMARY_1 && occ.role === 'PRIMARY_1') slots.PRIMARY_1 = occ
      else if (!slots.PRIMARY_2 && occ.role === 'PRIMARY_2') slots.PRIMARY_2 = occ
      else if (!slots.RESERVE) {
        slots.RESERVE = { ...occ, role: 'RESERVE' as RosterRole }
      } else stillExcess.push(occ)
    }
    slots.excess = stillExcess
  }

  return result
}

export interface RosterIntegrityReport {
  targetYear: number
  f1TeamIds: string[]
  academyTeamIds: string[]
  totalTeams: number
  valid: boolean
  problems: Array<{ teamId: string; code: string; message: string }>
}

/** Validação canônica: 2 titulares + 1 reserva por equipe, sem duplicidade global. */
export function validateRosterSlots(
  slots: Map<string, TeamRosterSlots>,
  targetYear = 0,
): RosterIntegrityReport {
  const problems: RosterIntegrityReport['problems'] = []
  const f1TeamIds: string[] = []
  const academyTeamIds: string[] = []
  const globalPrimary = new Map<string, string>()
  const globalReserve = new Map<string, string>()

  for (const team of slots.values()) {
    if (team.championship === 'F1') f1TeamIds.push(team.teamId)
    else academyTeamIds.push(team.teamId)

    if (!team.PRIMARY_1)
      problems.push({ teamId: team.teamId, code: 'MISSING_PRIMARY_1', message: 'Sem Titular 1' })
    if (!team.PRIMARY_2)
      problems.push({ teamId: team.teamId, code: 'MISSING_PRIMARY_2', message: 'Sem Titular 2' })
    if (!team.RESERVE)
      problems.push({ teamId: team.teamId, code: 'MISSING_RESERVE', message: 'Sem reserva' })

    for (const occ of [team.PRIMARY_1, team.PRIMARY_2].filter(Boolean)) {
      const key = occ!.driverId.replace(/^(driver_|pil_)/, '')
      if (globalPrimary.has(key) && globalPrimary.get(key) !== team.teamId) {
        problems.push({
          teamId: team.teamId,
          code: 'DUPLICATE_DRIVER_ACROSS_TEAMS',
          message: `Titular ${occ!.driverId} duplicado entre equipes`,
        })
      } else if (!globalPrimary.has(key)) globalPrimary.set(key, team.teamId)
    }
    if (team.RESERVE) {
      const key = team.RESERVE.driverId.replace(/^(driver_|pil_)/, '')
      if (globalReserve.has(key) && globalReserve.get(key) !== team.teamId) {
        problems.push({
          teamId: team.teamId,
          code: 'DUPLICATE_RESERVE_ACROSS_TEAMS',
          message: `Reserva ${team.RESERVE.driverId} duplicado entre equipes`,
        })
      } else if (!globalReserve.has(key)) globalReserve.set(key, team.teamId)
    }
    if (team.excess.length > 0) {
      problems.push({
        teamId: team.teamId,
        code: 'EXCESS_CONTRACTS',
        message: `${team.excess.length} contrato(s) esportivo(s) excedente(s) para 3 vagas`,
      })
    }
  }

  return {
    targetYear,
    f1TeamIds,
    academyTeamIds,
    totalTeams: slots.size,
    valid: problems.length === 0,
    problems,
  }
}
