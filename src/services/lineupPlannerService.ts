// src/services/lineupPlannerService.ts
// LINEUP-PLANNER-01 (19/11/2026) — ESCALAÇÃO DE TODAS AS EQUIPES, TODOS OS ANOS.
//
// PEDIDO DO DONO: "cria uma tela pra eu escolher os pilotos para 2028 de todas as
// equipes no jogo".
//
// POR QUE ESTE SERVIÇO EXISTE
// ---------------------------
// A validação da virada de temporada (`validateSeasonRosterCompleteness`) exige, de
// CADA equipe do grid: titular 1, titular 2 distintos e **pelo menos 1 reserva**
// (`MISSING_PRIMARY_1`, `MISSING_PRIMARY_2`, `MISSING_RESERVE`,
// `IDENTICAL_PRIMARIES`, `DUPLICATE_DRIVER_ACROSS_TEAMS`).
//
// Como a regra vale para todas as equipes — inclusive as que não correm —, faltar
// reserva em UMA delas bloqueia a transição inteira. Foi o que travou o encerramento
// de 2027. Esta tela permite ver e fechar as 3 vagas de cada equipe antes de virar.
//
// REGRA CANÔNICA (decisão do dono): 2 titulares + 1 reserva por equipe.
//
// Este serviço é PURO: recebe contratos e o catálogo, devolve o plano e os problemas.
// Quem grava é a tela, chamando o adapter de persistência.

export type LineupRole = 'PRIMARY_1' | 'PRIMARY_2' | 'RESERVE'

export interface LineupContract {
  id: string
  team_id: string
  driver_id: string
  role: string
  contract_status?: string
  start_season?: number
  end_season?: number
  salary_annual?: number
}

export interface LineupTeam {
  teamId: string
  teamName: string
  teamCode?: string
  /** Equipe que está no grid desta temporada (as demais são catálogo). */
  inGrid?: boolean
}

export interface LineupSeat {
  role: LineupRole
  driverId: string | null
  driverName?: string
  salaryAnnual?: number
  contractId?: string
  /** true quando a vaga foi preenchida automaticamente por este plano. */
  autoFilled?: boolean
}

export interface LineupTeamPlan {
  teamId: string
  teamName: string
  inGrid: boolean
  seats: LineupSeat[]
  /** Problemas que impedem a virada de temporada nesta equipe. */
  issues: string[]
  /** Vaga aberta (precisa escolher alguém). */
  missing: LineupRole[]
}

/** Status de contrato que contam como válido para uma temporada. */
const STATUS_VALIDOS = new Set(['ACTIVE', 'FUTURE'])

export function contratoValeNaTemporada(c: LineupContract, year: number): boolean {
  const st = String(c.contract_status || '').toUpperCase()
  if (!STATUS_VALIDOS.has(st)) return false
  const ini = Number(c.start_season ?? 0)
  const fim = Number(c.end_season ?? ini)
  return ini <= year && year <= fim
}

/**
 * Monta o plano de escalação de todas as equipes para uma temporada.
 *
 * - Uma vaga por cargo: se houver dois contratos PRIMARY_1 no mesmo ano, o excedente
 *   aparece como problema (é o defeito que criou equipes com 4 titulares).
 * - Reserva ausente é `missing`, e isso bloqueia a transição.
 */
export function buildLineupPlan(params: {
  teams: LineupTeam[]
  contracts: LineupContract[]
  year: number
  /** Resolve nome do piloto para exibição. */
  driverName?: (driverId: string) => string | undefined
}): LineupTeamPlan[] {
  const { teams, contracts, year, driverName } = params

  return teams.map((t) => {
    const doTime = contracts.filter(
      (c) => String(c.team_id) === t.teamId && contratoValeNaTemporada(c, year),
    )

    const porPapel: Record<LineupRole, LineupContract[]> = {
      PRIMARY_1: [],
      PRIMARY_2: [],
      RESERVE: [],
    }
    const outros: LineupContract[] = []
    for (const c of doTime) {
      const papel = String(c.role || '').toUpperCase()
      if (papel === 'PRIMARY_1' || papel === 'PRIMARY_2' || papel === 'RESERVE') {
        porPapel[papel].push(c)
      } else {
        outros.push(c)
      }
    }

    const issues: string[] = []
    const missing: LineupRole[] = []
    const seats: LineupSeat[] = []

    const construirVaga = (role: LineupRole): LineupSeat => {
      const lista = porPapel[role]
      if (lista.length === 0) {
        missing.push(role)
        return { role, driverId: null }
      }
      // Mais de um contrato no mesmo cargo: o primeiro é o titular da vaga; o resto
      // é reportado como excesso (nunca some em silêncio).
      const escolhido = lista[0]
      if (lista.length > 1) {
        issues.push(
          `${lista.length} contratos de ${role} para ${year}: ` +
            lista.map((c) => c.driver_id).join(', ') +
            ' — apenas um pode ocupar a vaga.',
        )
      }
      return {
        role,
        driverId: escolha_driver(escolhido),
        driverName: driverName?.(escolha_driver(escolhido)),
        salaryAnnual: Number(escolhido.salary_annual) || 0,
        contractId: escolhido.id,
      }
    }

    // helper local para clareza
    function escolha_driver(c: LineupContract): string {
      return String(c.driver_id)
    }

    seats.push(construirVaga('PRIMARY_1'))
    seats.push(construirVaga('PRIMARY_2'))
    seats.push(construirVaga('RESERVE'))

    // Titulares iguais: bloqueia.
    const p1 = seats[0].driverId
    const p2 = seats[1].driverId
    if (p1 && p2 && p1 === p2) {
      issues.push(`Mesmo piloto (${p1}) nos dois cockpits titulares.`)
    }

    if (outros.length > 0) {
      issues.push(
        `${outros.length} contrato(s) com cargo fora da regra (${outros
          .map((c) => c.role)
          .join(', ')}).`,
      )
    }

    return {
      teamId: t.teamId,
      teamName: t.teamName,
      inGrid: Boolean(t.inGrid),
      seats,
      issues,
      missing,
    }
  })
}

/** Pilotos já ocupados em QUALQUER equipe na temporada — não podem ser reusados. */
export function occupiedDriverIds(plan: LineupTeamPlan[]): Set<string> {
  const ocupados = new Set<string>()
  for (const t of plan) {
    for (const s of t.seats) {
      if (s.driverId) ocupados.add(s.driverId)
    }
  }
  return ocupados
}

/** Resumo do que impede a virada de temporada. */
export function planBlockers(plan: LineupTeamPlan[]): {
  blockers: Array<{ teamId: string; teamName: string; roles: LineupRole[]; issues: string[] }>
  totalFaltando: number
} {
  const blockers: Array<{
    teamId: string
    teamName: string
    roles: LineupRole[]
    issues: string[]
  }> = []
  let totalFaltando = 0
  for (const t of plan) {
    if (t.missing.length === 0 && t.issues.length === 0) continue
    blockers.push({
      teamId: t.teamId,
      teamName: t.teamName,
      roles: t.missing,
      issues: t.issues,
    })
    totalFaltando += t.missing.length
  }
  return { blockers, totalFaltando }
}

export const lineupPlannerService = {
  contratoValeNaTemporada,
  buildLineupPlan,
  occupiedDriverIds,
  planBlockers,
}
export default lineupPlannerService
