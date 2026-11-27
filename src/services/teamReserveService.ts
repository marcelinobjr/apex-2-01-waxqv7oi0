/**
 * src/services/teamReserveService.ts
 *
 * APEX GP MANAGER 2.0 — DRIVER-RESERVE-01 (Fase 1 do DRIVER-ECOSYSTEM-01)
 * Piloto reserva principal para TODAS as equipes.
 *
 * AUDITORIA (11/11/2026, medido no banco):
 *   33 equipes ativas · 41 contratos · PRIMARY_1 = 15 · PRIMARY_2 = 23 · RESERVE = 3
 *   → apenas 1 equipe tem reserva; faltam 32.
 *
 * Já existe reserva para a EQUIPE DO JOGADOR (RESERVE-TL1-01A/01B1 e
 * TL-RESERVE-KM-01A). O que faltava é o reserva das equipes da IA — e é o que
 * este serviço resolve, usando o MESMO `driverMarketService.signContract` do
 * jogador: mesmas regras, mesmos recibos, nenhuma vantagem artificial.
 *
 * LIMITES ACEITOS DE PROPÓSITO:
 *   - Não cria pilotos. Usa apenas quem já existe no universo.
 *   - Não cria dinheiro. Equipe sem caixa fica com pendência explícita.
 *   - Não mexe na equipe do jogador (contratar reserva é decisão dele).
 *   - Idempotente: equipe com reserva ativo é pulada; reexecutar não duplica.
 */

import pb from '@/lib/pocketbase/client'
import { careerService, type CareerRecord, type CareerStateRecord } from '@/services/career'
import {
  driverMarketService,
  type ContractRole,
  type DriverContractRecord,
} from '@/services/driverMarketService'

export type ReserveSituation =
  | 'OK'
  | 'FALTANDO'
  | 'PENDENTE_ORCAMENTO'
  | 'PENDENTE_CANDIDATO'
  | 'EQUIPE_DO_JOGADOR'
  | 'ERRO'

export interface ReserveAuditRow {
  teamId: string
  teamName: string
  isPlayerTeam: boolean
  hasReserve: boolean
  reserveDriverId?: string
  situation: ReserveSituation
  detail?: string
}

export interface ReserveFillResult {
  modoSimulacao: boolean
  equipesAvaliadas: number
  equipesComReserva: number
  equipesSemReserva: number
  contratadosNestaExecucao: number
  pendentesOrcamento: number
  pendentesCandidato: number
  erros: number
  contratos: string[]
  linhas: ReserveAuditRow[]
  executadoEm: string
}

/** O reserva custa uma fração do que o piloto pediria como titular. */
const FATOR_SALARIO_RESERVA = 0.35

/** Mínimo por temporada, para não gerar contrato irrelevante. */
const SALARIO_MINIMO_RESERVA = 500_000

interface TeamRow {
  team_id: string
  display_name: string
  active?: boolean
}

function contratosVigentes(contracts: DriverContractRecord[]): DriverContractRecord[] {
  return contracts.filter((c) => c.contract_status === 'ACTIVE' || c.contract_status === 'FUTURE')
}

/**
 * Relatório da situação de reserva de todas as equipes. Não altera nada.
 */
export async function auditTeamReserves(career: CareerRecord): Promise<ReserveAuditRow[]> {
  const contracts = await driverMarketService.listContracts(career.id)
  const vigentes = contratosVigentes(contracts)

  const teams = await pb.collection('teams').getFullList<TeamRow>({
    filter: 'active = true',
    sort: 'team_id',
  })

  return teams.map((team) => {
    const reservas = vigentes.filter((c) => c.team_id === team.team_id && c.role === 'RESERVE')
    const isPlayerTeam = team.team_id === career.managed_team_id
    const hasReserve = reservas.length > 0
    let situation: ReserveSituation = hasReserve ? 'OK' : 'FALTANDO'
    if (!hasReserve && isPlayerTeam) situation = 'EQUIPE_DO_JOGADOR'

    return {
      teamId: team.team_id,
      teamName: team.display_name,
      isPlayerTeam,
      hasReserve,
      reserveDriverId: reservas[0]?.driver_id,
      situation,
    }
  })
}

interface CandidatoReserva {
  driverId: string
  salary: number
  overall: number
}

/**
 * Escolhe o melhor piloto livre que caiba no caixa da equipe.
 * Critérios: livre, não aposentado, salário de reserva dentro do orçamento.
 * Empate resolvido pelo overall (mais forte primeiro) — sem sorteio.
 */
async function escolherCandidato(params: {
  career: CareerRecord
  currentYear: number
  ocupados: Set<string>
  caixa: number
  lifecycles: Record<string, { status?: string }>
}): Promise<CandidatoReserva | null> {
  const { career, currentYear, ocupados, caixa, lifecycles } = params

  let visao: Awaited<ReturnType<typeof driverMarketService.getMarketOverview>> = []
  try {
    visao = await driverMarketService.getMarketOverview(career.id, currentYear)
  } catch {
    return null
  }

  const candidatos: CandidatoReserva[] = []

  for (const item of visao) {
    const driverId = item.driver?.id
    if (!driverId) continue
    if (ocupados.has(driverId)) continue
    if (item.marketStatus === 'CONTRACTED' || item.marketStatus === 'FUTURE_COMMITTED') continue
    if (lifecycles[driverId]?.status === 'RETIRED') continue

    const overall = Number(item.driver?.overall) || 70
    const base = Number(item.expectedSalary) || Math.round(overall * 140_000)
    const salary = Math.max(SALARIO_MINIMO_RESERVA, Math.round(base * FATOR_SALARIO_RESERVA))

    // Caixa zero significa equipe sem carteira registrada: não inventa dinheiro.
    if (caixa > 0 && salary > caixa) continue

    candidatos.push({ driverId, salary, overall })
  }

  candidatos.sort((a, b) => b.overall - a.overall)
  return candidatos.length > 0 ? candidatos[0] : null
}

/**
 * Preenche a vaga de reserva das equipes da IA.
 *
 * `dryRun` = true (padrão): só relata o que faria, sem gravar nada.
 * `maxTeamsPerRun`: limita quantos contratos por execução (segurança e tempo).
 */
export async function fillTeamReserves(params: {
  career: CareerRecord
  dryRun?: boolean
  maxTeamsPerRun?: number
}): Promise<ReserveFillResult> {
  const { career, dryRun = true, maxTeamsPerRun = 8 } = params
  const currentYear = career.current_year || 2026

  const linhas = await auditTeamReserves(career)
  const semReserva = linhas.filter((l) => !l.hasReserve && !l.isPlayerTeam)

  const resultado: ReserveFillResult = {
    modoSimulacao: dryRun,
    equipesAvaliadas: linhas.length,
    equipesComReserva: linhas.filter((l) => l.hasReserve).length,
    equipesSemReserva: semReserva.length,
    contratadosNestaExecucao: 0,
    pendentesOrcamento: 0,
    pendentesCandidato: 0,
    erros: 0,
    contratos: [],
    linhas,
    executadoEm: new Date().toISOString(),
  }

  const state: CareerStateRecord | null = await careerService.getCareerState(career.id)
  const ledger = (state?.contracts_ledger || {}) as Record<string, unknown>
  // O campo de saldo da IA é `cashBalance` (medido: team_0001 = 7.487.494).
  // `balance` NÃO existe — ler o nome errado fez toda equipe parecer sem caixa.
  const aiWallets = (ledger.aiWallets || {}) as Record<
    string,
    {
      cashBalance?: number
      balance?: number
      financialStatus?: string
      underAdministration?: boolean
      discretionarySpendingBlocked?: boolean
      currentPayroll?: number
    }
  >
  const lifecycles = (ledger.driverLifecycles || {}) as Record<string, { status?: string }>

  const contracts = await driverMarketService.listContracts(career.id)
  const ocupados = new Set(contratosVigentes(contracts).map((c) => c.driver_id))

  const alvo = semReserva.slice(0, maxTeamsPerRun)

  for (const linha of alvo) {
    const carteira = aiWallets[linha.teamId]
    const caixa = Number(carteira?.cashBalance ?? carteira?.balance ?? 0)

    if (carteira?.underAdministration === true || carteira?.discretionarySpendingBlocked === true) {
      resultado.pendentesOrcamento++
      linha.situation = 'PENDENTE_ORCAMENTO'
      linha.detail = 'Equipe sob administração — contratação bloqueada até regularizar.'
      continue
    }

    const candidato = await escolherCandidato({
      career,
      currentYear,
      ocupados,
      caixa,
      lifecycles,
    })

    if (!candidato) {
      resultado.pendentesCandidato++
      linha.situation = 'PENDENTE_CANDIDATO'
      linha.detail =
        caixa > 0
          ? 'Nenhum piloto livre com salário de reserva dentro do orçamento.'
          : 'Equipe sem carteira financeira registrada — nada contratado para não inventar caixa.'
      continue
    }

    const descricao = `${candidato.driverId} por US$ ${candidato.salary.toLocaleString('pt-BR')}/ano`

    if (dryRun) {
      linha.situation = 'FALTANDO'
      linha.detail = `Contrataria ${descricao} (simulação — nada gravado).`
      continue
    }

    try {
      await driverMarketService.signContract({
        careerId: career.id,
        driverId: candidato.driverId,
        teamId: linha.teamId,
        role: 'RESERVE' as ContractRole,
        startSeason: currentYear,
        durationYears: 1,
        salaryAnnual: candidato.salary,
        source: 'AI_TRANSFER',
        idempotencyKey: `RESERVE_${career.id}_${linha.teamId}_${candidato.driverId}_${currentYear}`,
      })
      resultado.contratadosNestaExecucao++
      resultado.contratos.push(`${linha.teamName}: ${descricao}`)
      ocupados.add(candidato.driverId)
      linha.hasReserve = true
      linha.reserveDriverId = candidato.driverId
      linha.situation = 'OK'
      linha.detail = `Reserva contratado — ${descricao}.`
    } catch (err) {
      resultado.erros++
      linha.situation = 'ERRO'
      linha.detail = err instanceof Error ? err.message : String(err)
    }
  }

  return resultado
}

export const teamReserveService = {
  auditTeamReserves,
  fillTeamReserves,
}
