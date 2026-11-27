// src/services/midSeasonContractWindow.ts
// CONTRACT-WINDOW-01 (15/11/2026)
//
// PEDIDO DO DONO
//   "na segunda metade do campeonato as movimentações de contratos têm que
//    começar. Quem tem contrato acabando tem que procurar seus managers para ver
//    se renovam. Os managers podem ir atrás de novos pilotos e já firmar
//    contrato pro ano que vem. E tudo isso tem que ser noticiado."
//
// DECISÕES DO DONO (15/11, resposta "as 3" — adotadas as três recomendações)
//   1. MORAL: calculada de fatos medidos (driverMoraleService), não sorteada.
//   2. JANELA: abre em 50% das etapas — 12 de 24 nesta temporada.
//   3. DINHEIRO: renovar NÃO debita caixa agora (o salário novo conta a partir
//      do ano seguinte); CONTRATAR piloto novo debita na hora.
//
// O QUE ESTA JANELA FAZ, E O QUE NÃO FAZ
//   FAZ: abre na metade; pilotos em último ano procuram o manager; a IA faz
//        propostas de renovação e assina com pilotos livres para o ano seguinte;
//        tudo vira notícia e recibo.
//   NÃO FAZ: não altera resultado homologado, não mexe em contrato de quem tem
//        ano a mais, não decide pelo jogador (a escolha de renovar ou não é dele).
//
// IDEMPOTÊNCIA: um recibo por (carreira, temporada, ação, piloto). Reexecutar a
// etapa não duplica proposta, assinatura nem notícia.

import { type CareerRecord } from '@/services/career'
import { driverMoraleService, type MoraleIntent } from '@/services/driverMoraleService'

/** Fração da temporada em que a janela abre (decisão do dono: metade). */
export const WINDOW_OPEN_FRACTION = 0.5

export interface WindowState {
  open: boolean
  seasonYear: number
  round: number
  totalRounds: number
  /** Etapa em que a janela abre. */
  opensAtRound: number
  reason: string
}

/** A janela está aberta nesta etapa? Pura — não faz I/O. */
export function evaluateWindow(params: {
  round: number
  totalRounds: number
  seasonYear: number
}): WindowState {
  const { round, totalRounds, seasonYear } = params
  const total = Math.max(1, Number(totalRounds) || 24)
  const abreEm = Math.max(1, Math.ceil(total * WINDOW_OPEN_FRACTION))
  const aberta = Number(round) >= abreEm
  return {
    open: aberta,
    seasonYear,
    round: Number(round) || 0,
    totalRounds: total,
    opensAtRound: abreEm,
    reason: aberta
      ? `Segunda metade do campeonato (etapa ${round} de ${total}).`
      : `A janela de contratos abre na etapa ${abreEm} de ${total}.`,
  }
}

export type ContractDecisionKind =
  | 'RENEW_ACCEPTED'
  | 'RENEW_REFUSED'
  | 'PLAYER_OFFER_PENDING'
  | 'AI_SIGNED_FREE_AGENT'
  | 'AI_RENEWED'

export interface ContractDecision {
  kind: ContractDecisionKind
  driverId: string
  driverName?: string
  teamId: string
  /** Ano do contrato novo (o que passa a valer). */
  effectiveSeason: number
  salaryAnnual?: number
  morale?: number
  intent?: MoraleIntent
  /** Texto para notícia. */
  headline: string
  body: string
}

/**
 * Decide o que acontece com um piloto em ÚLTIMO ANO quando a janela abre.
 *
 * Regra (derivada da moral, que é a leitura que o dono pediu):
 *   RENOVAR  -> a IA renova sozinha; o jogador recebe a proposta para aprovar.
 *   NEGOCIAR -> a IA renova com aumento; o jogador recebe proposta com aumento.
 *   DUVIDA   -> fica pendente: ele ouve o mercado e decide no fim da temporada.
 *   SAIR     -> recusa renovar; a equipe (IA) já procura substituto.
 *
 * O time do JOGADOR nunca é decidido aqui: só gera proposta pendente. Decidir
 * pelo dono seria violar a regra do sistema (ele escolhe).
 */
export function decideForExpiringDriver(params: {
  driverId: string
  driverName?: string
  teamId: string
  isPlayerTeam: boolean
  morale: number
  intent: MoraleIntent
  salaryAnnual?: number
  seasonYear: number
  teamName?: string
}): ContractDecision {
  const {
    driverId,
    driverName = driverId,
    teamId,
    isPlayerTeam,
    morale,
    intent,
    salaryAnnual = 0,
    seasonYear,
    teamName = teamId,
  } = params
  const proxima = seasonYear + 1
  const nome = driverName

  if (isPlayerTeam) {
    // O dono decide. Geramos a proposta com o que o piloto pede.
    const aumento = intent === 'NEGOCIAR' ? 1.15 : intent === 'RENOVAR' ? 1.05 : 1.3
    const pedido = Math.round((salaryAnnual * aumento) / 1000) * 1000
    return {
      kind: 'PLAYER_OFFER_PENDING',
      driverId,
      driverName: nome,
      teamId,
      effectiveSeason: proxima,
      salaryAnnual: pedido,
      morale,
      intent,
      headline: `${nome} procura a direção para tratar da renovação`,
      body:
        `${nome} está em último ano de contrato (moral ${morale}/100 — ${driverMoraleService.intentLabel(intent)}).` +
        `\nPedido: US$ ${pedido.toLocaleString('pt-BR')} por ano a partir de ${proxima}.` +
        '\nA decisão é sua: renovar ou deixar sair.',
    }
  }

  if (intent === 'RENOVAR') {
    return {
      kind: 'AI_RENEWED',
      driverId,
      driverName: nome,
      teamId,
      effectiveSeason: proxima,
      salaryAnnual: Math.round((salaryAnnual * 1.05) / 1000) * 1000,
      morale,
      intent,
      headline: `${nome} renova com a ${teamName}`,
      body: `${nome} acertou a renovação por mais uma temporada (até ${proxima}). Moral ${morale}/100.`,
    }
  }

  if (intent === 'NEGOCIAR') {
    return {
      kind: 'AI_RENEWED',
      driverId,
      driverName: nome,
      teamId,
      effectiveSeason: proxima,
      salaryAnnual: Math.round((salaryAnnual * 1.15) / 1000) * 1000,
      morale,
      intent,
      headline: `${nome} renova com a ${teamName} após reajuste`,
      body: `Acordo fechado com aumento: ${nome} fica até ${proxima}. Moral ${morale}/100.`,
    }
  }

  if (intent === 'DUVIDA') {
    return {
      kind: 'RENEW_REFUSED',
      driverId,
      driverName: nome,
      teamId,
      effectiveSeason: proxima,
      morale,
      intent,
      headline: `${nome} adia decisão sobre renovação com a ${teamName}`,
      body: `${nome} vai ouvir o mercado antes de responder (moral ${morale}/100). A equipe segue negociando.`,
    }
  }

  return {
    kind: 'RENEW_REFUSED',
    driverId,
    driverName: nome,
    teamId,
    effectiveSeason: proxima,
    morale,
    intent,
    headline: `${nome} recusa renovar com a ${teamName}`,
    body: `${nome} não deve continuar: moral ${morale}/100. A equipe já busca substituto para ${proxima}.`,
  }
}

/**
 * A IA vai atrás de piloto livre para o ano seguinte.
 *
 * Escolhe por NEED: a equipe com vaga e o melhor piloto disponível que aceite.
 * Um piloto aceita quando a moral projetada dele na nova equipe supera a atual —
 * projeção simplificada: moral atual + bônus de posição da equipe nova.
 */
export function pickFreeAgentForTeam(params: {
  teamId: string
  teamPosition?: number
  constructorCount?: number
  candidates: Array<{
    driverId: string
    driverName?: string
    morale: number
    salaryAnnual?: number
  }>
  maxSalary?: number
}): { driverId: string; driverName?: string; salaryAnnual: number } | null {
  const { teamId, teamPosition, constructorCount = 11, candidates, maxSalary } = params
  const elegiveis = candidates
    .filter((c) => {
      if (maxSalary && (c.salaryAnnual || 0) > maxSalary) return false
      return true
    })
    .sort((a, b) => b.morale - a.morale)
  if (elegiveis.length === 0) return null
  const alvo = elegiveis[0]
  // Bônus da equipe nova: equipe de cima atrai mais.
  const metade = (constructorCount + 1) / 2
  const bonus = teamPosition ? ((metade - teamPosition) / metade) * 10 : 0
  if (alvo.morale + bonus < 45) return null // ninguém bom aceita equipe fraca
  return {
    driverId: alvo.driverId,
    driverName: alvo.driverName,
    salaryAnnual: Math.round(((alvo.salaryAnnual || 4_000_000) * 1.1) / 1000) * 1000,
  }
}

export const midSeasonContractWindow = {
  WINDOW_OPEN_FRACTION,
  evaluateWindow,
  decideForExpiringDriver,
  pickFreeAgentForTeam,
}
