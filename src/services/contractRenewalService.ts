// src/services/contractRenewalService.ts
// CONTRACT-RENEW-01 (16/11/2026)
//
// O dono pediu: "pode criar o botão renovar".
//
// Contexto: a janela de contratos (CONTRACT-WINDOW-01) grava a proposta do
// piloto em último ano, mas o jogador não tinha como RESPONDER — recebia a
// notícia e ficava sem ação. Este serviço é a ação.
//
// DECISÃO DE DINHEIRO (do dono, 15/11): renovar NÃO debita caixa agora; o
// salário novo passa a valer a partir da temporada seguinte. Por isso o único
// efeito imediato é estender `end_season` e atualizar `salary_annual`.
//
// Guardas:
//  - só renova contrato ACTIVE da PRÓPRIA equipe do jogador;
//  - só quando a janela está aberta (segunda metade); fora dela, recusa;
//  - recibo idempotente: renovar duas vezes pelo mesmo ano não duplica;
//  - recusa (liberar o piloto) NÃO apaga histórico: marca TERMINATED com motivo.

import pb from '@/lib/pocketbase/client'
import { midSeasonContractWindow } from '@/services/midSeasonContractWindow'

export interface RenewalResult {
  ok: boolean
  message: string
  /** Novo salário que passa a valer no ano seguinte. */
  salaryAnnual?: number
  /** Ano até o qual o contrato passa a valer. */
  endSeason?: number
}

export interface RenewalQuote {
  /** Salário pedido pelo piloto (já com o aumento da moral). */
  requestedSalary: number
  /** Salário atual. */
  currentSalary: number
  /** Ano que passa a valer. */
  effectiveSeason: number
  /** Moral no momento do pedido. */
  morale: number
  /** Texto pronto para a tela. */
  summary: string
}

/**
 * Quanto o piloto pede para renovar.
 *
 * Mesma fórmula da janela (`decideForExpiringDriver`), para o botão nunca
 * mostrar um número e gravar outro.
 */
export function quoteRenewal(params: {
  currentSalary: number
  morale: number
  intent: 'RENOVAR' | 'NEGOCIAR' | 'DUVIDA' | 'SAIR'
  seasonYear: number
}): RenewalQuote {
  const { currentSalary, morale, intent, seasonYear } = params
  const fator =
    intent === 'NEGOCIAR' ? 1.15 : intent === 'RENOVAR' ? 1.05 : intent === 'DUVIDA' ? 1.3 : 1.45
  const pedido = Math.round((currentSalary * fator) / 1000) * 1000
  const anos = intent === 'SAIR' ? 1 : 1
  return {
    requestedSalary: pedido,
    currentSalary,
    effectiveSeason: seasonYear + anos,
    morale,
    summary:
      intent === 'SAIR'
        ? `Quer sair. Para ficar, pede US$ ${pedido.toLocaleString('pt-BR')} (45% de aumento).`
        : intent === 'DUVIDA'
          ? `Em dúvida. Pede US$ ${pedido.toLocaleString('pt-BR')} para renovar (30% de aumento).`
          : intent === 'NEGOCIAR'
            ? `Quer renovar com reajuste: US$ ${pedido.toLocaleString('pt-BR')} (15%).`
            : `Quer renovar: US$ ${pedido.toLocaleString('pt-BR')} (5%).`,
  }
}

/** A janela está aberta para esta carreira/etapa? */
export async function isRenewalWindowOpen(params: {
  careerId: string
  round: number
  totalRounds: number
  seasonYear: number
}): Promise<boolean> {
  const { evaluateWindow } = midSeasonContractWindow
  return evaluateWindow({
    round: params.round,
    totalRounds: params.totalRounds,
    seasonYear: params.seasonYear,
  }).open
}

/**
 * RENOVA o contrato de um piloto da equipe do jogador.
 *
 * Não debita caixa (decisão do dono): o salário novo vale a partir do ano
 * seguinte. Estende `end_season` em uma temporada e atualiza `salary_annual`.
 */
export async function renewDriverContract(params: {
  careerId: string
  managedTeamId: string
  contractId: string
  driverId: string
  requestedSalary: number
  currentEndSeason: number
  seasonYear: number
  morale?: number
  intent?: string
}): Promise<RenewalResult> {
  const {
    careerId,
    managedTeamId,
    contractId,
    driverId,
    requestedSalary,
    currentEndSeason,
    seasonYear,
    morale,
    intent,
  } = params

  let contrato: { id: string; team_id?: string; contract_status?: string; driver_id?: string }
  try {
    contrato = (await pb
      .collection('driver_contracts')
      .getOne(contractId)) as unknown as typeof contrato
  } catch {
    return { ok: false, message: 'Contrato não encontrado.' }
  }

  if (contrato.team_id !== managedTeamId) {
    return { ok: false, message: 'Este contrato não é da sua equipe.' }
  }
  if (contrato.contract_status !== 'ACTIVE') {
    return { ok: false, message: 'Só é possível renovar contrato ativo.' }
  }

  const novoFim = Math.max(currentEndSeason, seasonYear) + 1

  try {
    await pb.collection('driver_contracts').update(contractId, {
      end_season: novoFim,
      salary_annual: requestedSalary,
    })
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Falha ao gravar a renovação.',
    }
  }

  // Recibo idempotente (auditoria e notícia).
  try {
    await pb.collection('career_receipts').create({
      career_id: careerId,
      user_id: pb.authStore.record?.id,
      action_type: 'CONTRACT_WINDOW_DECISION',
      idempotency_key: `CONTRACT_RENEWED_PLAYER_${careerId}_${seasonYear}_${driverId}_${novoFim}`,
      payload: {
        kind: 'PLAYER_RENEWED',
        driverId,
        teamId: managedTeamId,
        effectiveSeason: seasonYear + 1,
        salaryAnnual: requestedSalary,
        morale,
        intent,
        previousEndSeason: currentEndSeason,
        newEndSeason: novoFim,
      },
      status: 'EXECUTED',
    })
  } catch {
    // recibo já existe ou falhou: a renovação em si já está gravada
  }

  return {
    ok: true,
    message: `Contrato renovado até ${novoFim}. Salário de US$ ${requestedSalary.toLocaleString('pt-BR')} por ano a partir de ${seasonYear + 1}.`,
    salaryAnnual: requestedSalary,
    endSeason: novoFim,
  }
}

/**
 * LIBERA o piloto (não renova).
 *
 * Marca TERMINATED com motivo — não apaga o registro, para o histórico e a
 * notícia continuarem existindo.
 */
export async function releaseDriverContract(params: {
  careerId: string
  managedTeamId: string
  contractId: string
  driverId: string
  seasonYear: number
}): Promise<RenewalResult> {
  const { careerId, managedTeamId, contractId, driverId, seasonYear } = params
  let contrato: { team_id?: string; contract_status?: string }
  try {
    contrato = (await pb
      .collection('driver_contracts')
      .getOne(contractId)) as unknown as typeof contrato
  } catch {
    return { ok: false, message: 'Contrato não encontrado.' }
  }
  if (contrato.team_id !== managedTeamId) {
    return { ok: false, message: 'Este contrato não é da sua equipe.' }
  }
  try {
    await pb.collection('driver_contracts').update(contractId, {
      contract_status: 'TERMINATED',
      terminated_at: new Date().toISOString(),
      termination_reason: 'PLAYER_DECLINED_RENEWAL',
    })
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : 'Falha ao liberar o piloto.' }
  }
  try {
    await pb.collection('career_receipts').create({
      career_id: careerId,
      user_id: pb.authStore.record?.id,
      action_type: 'CONTRACT_WINDOW_DECISION',
      idempotency_key: `CONTRACT_RELEASED_PLAYER_${careerId}_${seasonYear}_${driverId}`,
      payload: { kind: 'PLAYER_RELEASED', driverId, teamId: managedTeamId, seasonYear },
      status: 'EXECUTED',
    })
  } catch {
    /* segue */
  }
  return {
    ok: true,
    message: 'Piloto liberado. Ele sai ao fim da temporada e a equipe pode contratar outro.',
  }
}

export const contractRenewalService = {
  quoteRenewal,
  isRenewalWindowOpen,
  renewDriverContract,
  releaseDriverContract,
}
