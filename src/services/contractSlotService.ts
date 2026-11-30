// src/services/contractSlotService.ts
// CONTRACT-SLOT-EXCLUSIVE-01 (19/11/2026) — REGRA DO DONO:
//   "se contratar um novo piloto o anterior é demitido"
//
// O QUE ESTAVA ERRADO
// -------------------
// Cada ponto do sistema que assinava um contrato apenas **criava** um registro novo.
// Ninguém encerrava o contrato de quem já ocupava aquela vaga. Resultado medido em
// 19/11/2026 nesta carreira:
//   - a Audi foi para 2028 com **Palou (PRIMARY_1)** e **dois PRIMARY_2 ativos** —
//     Rafael Câmara (2027–2028) e Kimi Antonelli (2028–2029);
//   - quando a virada de temporada leu os contratos, o cockpit 2 foi para o Câmara,
//     o contratado mais recente (Antonelli) caiu para reserva — o inverso da intenção;
//   - antes disso, a janela de contratos da IA criou 30 contratos todos como
//     PRIMARY_1, deixando equipes com 4 e 5 titulares.
//
// A REGRA, AGORA CANÔNICA
// -----------------------
// Uma vaga (time + cargo) tem UM dono por temporada. Contratar para uma vaga ocupada
// **encerra o contrato anterior** daquela vaga naquela temporada, com registro de
// motivo e data. Nunca existe "dois titulares 2 e o sistema escolhe".
//
// Sempre que o jogo assinar um piloto para uma vaga, deve chamar `assinarParaVaga`
// (ou, no mínimo, `liberarVaga`) antes do create. Isso vale para: contratação do
// jogador, janela de contratos da IA, escalação administrativa e academia que sobe
// ao cockpit.

import pb from '@/lib/pocketbase/client'

export type CargoVaga = 'PRIMARY_1' | 'PRIMARY_2' | 'RESERVE'

export interface ContratoDaVaga {
  id: string
  driver_id: string
  role: string
  contract_status?: string
  start_season?: number
  end_season?: number
}

const STATUS_VIVOS = new Set(['ACTIVE', 'FUTURE'])

/**
 * LINEUP-SINGLE-SOURCE-01 (GRUPO C, 29/11/2026): toda mutação de contrato deixa o
 * espelho `career_state.contracts_ledger` sincronizado com `driver_contracts`.
 *
 * Por que aqui: `terminateContract`, `releaseReserveDriver` e a troca do comissário
 * NÃO atualizavam o ledger, e ele acumulava resíduo — o piloto demitido continuava
 * aparecendo como titular. Sincronizar no ponto da mutação fecha a origem.
 *
 * É best-effort: falhar na sincronização NUNCA desfaz a mutação de contrato (que é
 * a fonte de verdade). Só registra o aviso.
 */
async function sincronizarLedger(params: {
  careerId: string
  teamId: string
  seasonYear: number
}): Promise<void> {
  try {
    const { syncLedgerFromContracts } = await import('@/services/teamLineupTruth')
    await syncLedgerFromContracts(params)
  } catch (err) {
    console.warn(
      '[LINEUP-SINGLE-SOURCE-01] falha ao sincronizar contracts_ledger (contrato é a fonte de verdade):',
      err,
    )
  }
}

/** Um contrato vale nesta temporada? */
export function contratoValeNaTemporada(
  c: { contract_status?: string; start_season?: number; end_season?: number },
  ano: number,
): boolean {
  const st = String(c.contract_status || '').toUpperCase()
  if (!STATUS_VIVOS.has(st)) return false
  const ini = Number(c.start_season ?? 0)
  const fim = Number(c.end_season ?? ini)
  return ini <= ano && ano <= fim
}

/**
 * Contratos que ocupam a vaga (time + cargo) na temporada informada.
 * Ordenados do mais recente para o mais antigo — o mais recente é o "dono atual".
 */
export async function contratosDaVaga(params: {
  careerId: string
  teamId: string
  role: CargoVaga
  seasonYear: number
}): Promise<ContratoDaVaga[]> {
  const { careerId, teamId, role, seasonYear } = params
  const lista = await pb.collection('driver_contracts').getFullList<ContratoDaVaga>({
    filter: `career_id = "${careerId}" && team_id = "${teamId}" && role = "${role}"`,
  })
  return lista
    .filter((c) => contratoValeNaTemporada(c, seasonYear))
    .sort((a, b) => Number(b.start_season || 0) - Number(a.start_season || 0))
}

/**
 * Encerra contratos que ocupam a vaga, exceto o do piloto que vai ficar.
 * Devolve a lista de pilotos demitidos.
 *
 * `motivo` vai para `termination_reason` — é o que permite auditar depois por que
 * um piloto saiu (foi substituído, não expirou).
 */
export async function liberarVaga(params: {
  careerId: string
  teamId: string
  role: CargoVaga
  seasonYear: number
  /** Piloto que permanece na vaga (se houver). */
  manterDriverId?: string
  motivo?: string
}): Promise<{ demitidos: Array<{ id: string; driverId: string }> }> {
  const { careerId, teamId, role, seasonYear, manterDriverId, motivo } = params

  const ocupantes = await contratosDaVaga({ careerId, teamId, role, seasonYear })
  const demitidos: Array<{ id: string; driverId: string }> = []

  for (const c of ocupantes) {
    if (manterDriverId && String(c.driver_id) === manterDriverId) continue
    try {
      await pb.collection('driver_contracts').update(c.id, {
        contract_status: 'TERMINATED',
        terminated_at: new Date().toISOString(),
        termination_reason:
          motivo || `Substituído na vaga ${role} da equipe ${teamId} para ${seasonYear}`,
      })
      demitidos.push({ id: c.id, driverId: String(c.driver_id) })
    } catch (err) {
      console.warn(
        `[CONTRACT-SLOT-EXCLUSIVE-01] falha ao encerrar contrato ${c.id} (${c.driver_id}) da vaga ${role}:`,
        err,
      )
    }
  }

  // GRUPO C: o contrato já foi encerrado; o espelho precisa refletir isso.
  await sincronizarLedger({ careerId, teamId, seasonYear })

  return { demitidos }
}

/**
 * Assina um piloto para uma vaga, demitindo quem estava lá.
 * É o caminho recomendado para TODO novo contrato de cockpit.
 */
export async function assinarParaVaga(params: {
  careerId: string
  userId: string
  teamId: string
  driverId: string
  role: CargoVaga
  seasonYear: number
  endSeason?: number
  salaryAnnual?: number
  signingBonus?: number
  buyoutClause?: number
  source?: string
  /** Motivo gravado no contrato de quem sai. */
  motivoSubstituicao?: string
}): Promise<{
  contratoId: string
  demitidos: Array<{ id: string; driverId: string }>
  criado: boolean
}> {
  const {
    careerId,
    userId,
    teamId,
    driverId,
    role,
    seasonYear,
    endSeason,
    salaryAnnual,
    signingBonus,
    buyoutClause,
    source,
    motivoSubstituicao,
  } = params

  const ocupantes = await contratosDaVaga({ careerId, teamId, role, seasonYear })

  // Já é dono da vaga: não cria duplicata, só ajusta o fim do contrato se pedido.
  const jaDono = ocupantes.find((c) => String(c.driver_id) === driverId)
  if (jaDono) {
    if (endSeason && Number(jaDono.end_season) !== endSeason) {
      await pb.collection('driver_contracts').update(jaDono.id, { end_season: endSeason })
    }
    await sincronizarLedger({ careerId, teamId, seasonYear })
    return { contratoId: jaDono.id, demitidos: [], criado: false }
  }

  // Demite quem ocupava a vaga e cria o novo contrato.
  const { demitidos } = await liberarVaga({
    careerId,
    teamId,
    role,
    seasonYear,
    manterDriverId: driverId,
    motivo: motivoSubstituicao,
  })

  const novo = await pb.collection('driver_contracts').create<{ id: string }>({
    career_id: careerId,
    user_id: userId,
    team_id: teamId,
    driver_id: driverId,
    role,
    contract_status: 'ACTIVE',
    start_season: seasonYear,
    end_season: endSeason ?? seasonYear,
    salary_annual: salaryAnnual ?? 4_000_000,
    signing_bonus: signingBonus ?? 0,
    buyout_clause: buyoutClause ?? Math.round((salaryAnnual ?? 4_000_000) * 0.5),
    source: source || 'SIGNING',
    signed_at: new Date().toISOString(),
  })

  // GRUPO C: contrato criado — o espelho passa a apontar para o titular novo.
  await sincronizarLedger({ careerId, teamId, seasonYear })

  return { contratoId: novo.id, demitidos, criado: true }
}

/** Resumo de ocupação das 3 vagas de uma equipe numa temporada. */
export async function ocupacaoDaEquipe(params: {
  careerId: string
  teamId: string
  seasonYear: number
}): Promise<Record<CargoVaga, ContratoDaVaga[]>> {
  const { careerId, teamId, seasonYear } = params
  const todos = await pb.collection('driver_contracts').getFullList<ContratoDaVaga>({
    filter: `career_id = "${careerId}" && team_id = "${teamId}"`,
  })
  const validos = todos.filter((c) => contratoValeNaTemporada(c, seasonYear))
  return {
    PRIMARY_1: validos.filter((c) => String(c.role).toUpperCase() === 'PRIMARY_1'),
    PRIMARY_2: validos.filter((c) => String(c.role).toUpperCase() === 'PRIMARY_2'),
    RESERVE: validos.filter((c) => String(c.role).toUpperCase() === 'RESERVE'),
  }
}

export const contractSlotService = {
  contratoValeNaTemporada,
  contratosDaVaga,
  liberarVaga,
  assinarParaVaga,
  ocupacaoDaEquipe,
}
export default contractSlotService
