// src/services/teamLineupTruth.ts
// LINEUP-SINGLE-SOURCE-01 (28/11/2026) — GRUPO C (29/11/2026)
//
// O QUE ESTAVA ERRADO (medido no banco em 28/11, carreira dz6x70tw5ce3vbr)
// ----------------------------------------------------------------------
// A escalação da equipe do jogador era resolvida por uma CASCATA de três fontes,
// e a mais velha vinha primeiro:
//
//   d2Id = careerState.contracts_ledger.driver2?.driverId   // <- 1º
//        || activeDriver2Contract?.driver_id                 // <- 2º
//        || managedTeamConfig?.driver2Id                     // <- 3º
//
// Medido: `contracts_ledger.driver2` ainda tinha pil_0003 (Kimi Antonelli,
// US$ 13,28M, durationYears 2) e `reserveDriver` tinha gen_38d97d_v0_0006
// (Ashton Flinders) — os dois contratos TERMINATED em driver_contracts. Como o
// ledger era lido primeiro, a tela de Cockpits mostrava um titular que não
// existe mais e um reserva já liberado, com o salário e a vigência do contrato
// morto ($13,3M / 2 anos). O Carro 2, que está VAZIO de verdade, aparecia
// ocupado — e por isso o dono não conseguia contratar.
//
// POR QUE O LEDGER FICOU VELHO
// ----------------------------
// `signContractLocally` atualizava o ledger; `terminateContract`,
// `releaseReserveDriver` e a troca do comissário NÃO atualizavam. Toda saída de
// piloto deixava resíduo na camada que a tela lia primeiro.
//
// A REGRA, AGORA
// --------------
// 1. `driver_contracts` com contract_status ACTIVE e temporada coberta é a
//    ÚNICA fonte de escalação. `contracts_ledger` e `teams_config_frozen` são
//    espelhos derivados — nunca decidem. Uma vaga sem contrato ACTIVE é
//    VAZIA, e vazio é um estado válido (o dono contrata).
// 2. Toda mutação de contrato chama `syncLedgerFromContracts` (ligado em
//    contractSlotService), que reescreve o ledger a partir dos contratos.
//
// Isto não substitui `contractSlotService` (que evita dois donos na mesma
// vaga). Ele decide QUEM; este decide O QUE A TELA LÊ.

import pb from '@/lib/pocketbase/client'
import type { ContractsLedger } from '@/services/career'

export type CargoEscalacao = 'PRIMARY_1' | 'PRIMARY_2' | 'RESERVE'

export interface ContratoVigente {
  id: string
  driver_id: string
  team_id: string
  role: string
  start_season: number
  end_season: number
  salary_annual: number
  contract_status: string
  signing_bonus?: number
  buyout_clause?: number
}

export interface EscalacaoEquipe {
  teamId: string
  seasonYear: number
  primary1: ContratoVigente | null
  primary2: ContratoVigente | null
  reserve: ContratoVigente | null
  /** true quando há vaga de titular aberta — a tela oferece contratar. */
  hasOpenCockpit: boolean
  /** Vagas abertas, na ordem Carro 1 → Carro 2. Reserva não conta como cockpit. */
  openCockpits: CargoEscalacao[]
  /** Contratos vigentes encontrados, para diagnóstico. */
  contracts: ContratoVigente[]
}

/** Um contrato vale na temporada? ACTIVE e o ano dentro da janela. */
export function contratoVigenteNaTemporada(
  c: { contract_status?: string; start_season?: number; end_season?: number },
  ano: number,
): boolean {
  if (String(c.contract_status || '').toUpperCase() !== 'ACTIVE') return false
  const ini = Number(c.start_season ?? 0)
  const fim = Number(c.end_season ?? ini)
  return ini <= ano && ano <= fim
}

/**
 * Escalação REAL da equipe numa temporada, derivada só de `driver_contracts`.
 *
 * Se dois contratos ACTIVE disputarem a mesma vaga (dado legado), vence o de
 * `start_season` mais recente; empate fica com o `created` mais recente — a
 * mesma convenção de `enforceSlotExclusivity`. Aqui isso é só leitura
 * tolerante: quem corrige a duplicidade é o `contractSlotService`.
 */
export function buildEscalacao(
  contracts: ContratoVigente[],
  teamId: string,
  seasonYear: number,
): EscalacaoEquipe {
  const doTime = (Array.isArray(contracts) ? contracts : []).filter(
    (c) => String(c.team_id) === String(teamId) && contratoVigenteNaTemporada(c, seasonYear),
  )

  const escolher = (role: CargoEscalacao): ContratoVigente | null => {
    const daVaga = doTime.filter((c) => String(c.role).toUpperCase() === role)
    if (daVaga.length === 0) return null
    return [...daVaga].sort((a, b) => {
      const sa = Number(a.start_season) || 0
      const sb = Number(b.start_season) || 0
      if (sa !== sb) return sb - sa
      return String((b as unknown as { created?: string }).created || '').localeCompare(
        String((a as unknown as { created?: string }).created || ''),
      )
    })[0]
  }

  const primary1 = escolher('PRIMARY_1')
  const primary2 = escolher('PRIMARY_2')
  const reserve = escolher('RESERVE')

  const openCockpits: CargoEscalacao[] = []
  if (!primary1) openCockpits.push('PRIMARY_1')
  if (!primary2) openCockpits.push('PRIMARY_2')

  return {
    teamId,
    seasonYear,
    primary1,
    primary2,
    reserve,
    hasOpenCockpit: openCockpits.length > 0,
    openCockpits,
    contracts: doTime,
  }
}

/** Lê os contratos da carreira (uma chamada) e devolve a escalação da equipe. */
export async function getEscalacaoDaEquipe(params: {
  careerId: string
  teamId: string
  seasonYear: number
}): Promise<EscalacaoEquipe> {
  const { careerId, teamId, seasonYear } = params
  const lista = await pb.collection('driver_contracts').getFullList<ContratoVigente>({
    filter: `career_id = "${careerId}" && team_id = "${teamId}"`,
  })
  return buildEscalacao(lista, teamId, seasonYear)
}

/**
 * Reescreve `career_state.contracts_ledger` a partir dos contratos ACTIVE.
 *
 * É o espelho que a interface antiga lia primeiro. Depois desta função ele
 * nunca mais carrega piloto que já saiu: se não há contrato ACTIVE para a
 * vaga, o campo vai a `null`.
 *
 * Chamada por toda mutação: assinar, demitir, liberar reserva e troca do
 * comissário. É idempotente — rodar duas vezes dá o mesmo resultado.
 */
export async function syncLedgerFromContracts(params: {
  careerId: string
  teamId: string
  seasonYear: number
  careerState?: { id?: string; contracts_ledger?: Record<string, unknown> } | null
}): Promise<{ changed: boolean; ledger: Record<string, unknown> }> {
  const { careerId, teamId, seasonYear } = params

  const escalacao = await getEscalacaoDaEquipe({ careerId, teamId, seasonYear })

  // Import dinâmico evita ciclo de módulo com careerService.
  const { careerService } = await import('@/services/career')
  const state =
    params.careerState ?? (await careerService.getCareerState(careerId).catch(() => null))
  const ledgerAtual = (state?.contracts_ledger || {}) as Record<string, unknown>

  const montarEntrada = (c: ContratoVigente | null) =>
    c
      ? {
          driverId: c.driver_id,
          salaryAnnual: Number(c.salary_annual) || 0,
          durationYears: Math.max(1, Number(c.end_season) - Number(c.start_season) + 1),
        }
      : null

  const novoLedger: Record<string, unknown> = {
    ...ledgerAtual,
    driver1: montarEntrada(escalacao.primary1),
    driver2: montarEntrada(escalacao.primary2),
    reserveDriver: montarEntrada(escalacao.reserve),
  }

  const assinatura = (v: unknown) => JSON.stringify(v ?? null)
  const mudou =
    assinatura(ledgerAtual.driver1) !== assinatura(novoLedger.driver1) ||
    assinatura(ledgerAtual.driver2) !== assinatura(novoLedger.driver2) ||
    assinatura(ledgerAtual.reserveDriver) !== assinatura(novoLedger.reserveDriver)

  if (mudou) {
    // O campo canônico de `career_state` é ContractsLedger. O espelho interno
    // continua Record<string, unknown> para a comparação tolerante acima, mas a
    // ESCRITA obedece ao tipo canônico (mesma convenção de
    // aiTeamAnnualDevService.ts — o tipo não é flexibilizado).
    await careerService.updateCareerState(careerId, {
      contracts_ledger: novoLedger as unknown as ContractsLedger,
    })
  }

  return { changed: mudou, ledger: novoLedger }
}

export const teamLineupTruth = {
  contratoVigenteNaTemporada,
  buildEscalacao,
  getEscalacaoDaEquipe,
  syncLedgerFromContracts,
}
export default teamLineupTruth
