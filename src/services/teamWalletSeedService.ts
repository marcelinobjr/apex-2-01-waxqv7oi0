/**
 * src/services/teamWalletSeedService.ts
 *
 * TEAM-CASH-BY-SIZE-01 (28/12/2026) — TODA EQUIPE NASCE COM CARTEIRA.
 *
 * MEDIDO em 28/12/2026, na carreira em produção: `contracts_ledger.aiWallets`
 * estava VAZIO. Nenhuma das dez equipes de IA tinha saldo, dívida ou limite de
 * crédito. O `aiSolvencyService` sabe criar a carteira sob demanda
 * (`getOrCreateAiWallet`), mas isso só acontece no caminho da compra de PU extra —
 * então, na prática, a equipe vive sem caixa até o primeiro evento que precise
 * debitar dela.
 *
 * Este módulo sela a carteira na CRIAÇÃO da carreira, com a mesma regra de caixa
 * por tamanho que o jogador recebe (`teamFinanceConfig`). Sem isso, dar 300M à
 * McLaren não teria efeito nenhum: o dinheiro existiria numa configuração que
 * ninguém grava.
 *
 * Paridade proposital: a equipe de IA e a do jogador partem do mesmo número para o
 * mesmo carro. A diferença entre elas passa a ser a gestão, não o ponto de partida.
 */

import { createDefaultAiWallet, type AiTeamWallet } from '@/services/aiSolvencyService'
import { buildTeamCashMap } from '@/config/teamFinanceConfig'
import type { Team } from '@/data/game'

export interface SeedAiWalletsParams {
  careerId: string
  seasonYear: number
  /** Ids das equipes do grid (as 11 da carreira). */
  teamIds: string[]
  /** Catálogo completo — é dele que sai a força de cada equipe. */
  catalogo: Team[]
  /** Equipe do jogador: ela já recebeu o caixa em `career_state.cash_balance`. */
  managedTeamId: string
}

/**
 * Monta o mapa `teamId -> carteira inicial` das equipes de IA do grid.
 *
 * Determinístico: função pura sobre os ids e o catálogo. Chamar duas vezes com os
 * mesmos argumentos devolve o mesmo mapa, então reprocessar não infla saldo.
 */
export function buildInitialAiWallets(params: SeedAiWalletsParams): Record<string, AiTeamWallet> {
  const { careerId, seasonYear, teamIds, catalogo, managedTeamId } = params
  const caixaPorEquipe = buildTeamCashMap(catalogo)
  const carteiras: Record<string, AiTeamWallet> = {}

  for (const teamId of teamIds || []) {
    if (!teamId) continue
    // A equipe do jogador não entra: o caixa dela é `career_state.cash_balance`,
    // e ter as duas coisas contaria o mesmo dinheiro duas vezes.
    if (teamId === managedTeamId) continue

    carteiras[teamId] = createDefaultAiWallet({
      teamId,
      careerId,
      seasonYear,
      initialCash: caixaPorEquipe[teamId],
    })
  }

  return carteiras
}

export default buildInitialAiWallets
