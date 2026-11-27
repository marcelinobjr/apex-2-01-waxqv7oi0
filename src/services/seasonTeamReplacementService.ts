/**
 * seasonTeamReplacementService.ts
 *
 * Módulo de Decisão de Substituição de Equipe (SEASON-TEAM-REPLACEMENT-01).
 *
 * Responsabilidades:
 * 1. Identificar a última colocada no campeonato de construtores homologado como 'ELIGIBLE_FOR_REPLACEMENT'.
 *    - Nunca removida automaticamente (não existe rebaixamento automático).
 * 2. Regra da Equipe Humana:
 *    - Se a última colocada for a equipe controlada pelo jogador, mostrar APENAS 'Manter equipe',
 *      persistir KEEP_TEAM e prosseguir. Não existe substituição da equipe humana nesta versão.
 * 3. Candidatas Válidas:
 *    - Filtrar teamsRaw de src/data/game.ts por não ativas na temporada atual, com identidade válida.
 *    - Nunca expor variáveis internas, seed, baseline oculto ou fórmulas nos DTOs da UI.
 * 4. Persistência e Idempotência:
 *    - Registro { careerId, season, eligibleTeamId, decision: 'KEEP_TEAM' | 'REPLACE_TEAM', incomingTeamId, decidedAt }
 *    - Recibo canônico `TEAM_REPLACEMENT_DECISION_${careerId}_${season}`
 *    - Reexecução não pergunta novamente, não troca equipe, não gera segunda decisão.
 * 5. Adaptador de Integração:
 *    - Converte a decisão persistida no formato do seasonRosterTransitionService:
 *      KEEP: { mode: 'KEEP', oldTeamId: eligibleTeamId }
 *      REPLACE: { mode: 'REPLACE', oldTeamId: eligibleTeamId, replacementTeamId: incomingTeamId }
 */

import { teams } from '@/data/game'
import pb from '@/lib/pocketbase/client'
import type { CareerRecord } from '@/services/career'
import type { SeasonRecord } from '@/services/teamManagement'

// ---------------------------------------------------------------------------
// Tipos Canônicos
// ---------------------------------------------------------------------------

export type TeamReplacementDecisionType = 'KEEP_TEAM' | 'REPLACE_TEAM'

export interface CandidateTeamDTO {
  id: string
  name: string
  code: string
  country: string
  countryCode: string
  primaryColor: string
  secondaryColor: string
  logoUrl?: string
  carImageUrl?: string
  engineId?: string
}

export interface EligibleTeamDTO {
  teamId: string
  teamName: string
  teamCode: string
  finalPosition: number
  points: number
  wins: number
  isPlayerTeam: boolean
  logoUrl?: string
}

export interface TeamReplacementReceiptPayload {
  careerId: string
  season: number
  eligibleTeamId: string
  decision: TeamReplacementDecisionType
  incomingTeamId?: string
  decidedAt: string
}

export interface SeasonTeamReplacementPersistenceAdapter {
  /** RECEIPT-USER-FK-01: usuário autenticado, para o FK obrigatório de `user_id`. */
  getUserId?(): string
  findReceiptByIdempotencyKey(key: string): Promise<{ id: string; payload?: unknown } | null>
  createReceipt(data: {
    career_id: string
    user_id?: string
    action_type: string
    idempotency_key: string
    payload: Record<string, unknown>
    status: 'EXECUTED' | 'REVERTED'
  }): Promise<{ id: string; payload?: unknown }>
}

export interface ReplacementDecisionForRoster {
  mode: 'KEEP' | 'REPLACE'
  oldTeamId?: string
  replacementTeamId?: string
}

// ---------------------------------------------------------------------------
// Funções Puras / Utilitárias
// ---------------------------------------------------------------------------

/**
 * Identifica a equipe elegível para substituição (última colocada no campeonato de construtores).
 * STR-01, STR-07
 */
export function identifyEligibleTeam(params: {
  season: SeasonRecord
  managedTeamId: string
  teamsConfigFrozen?: Array<{ teamId: string }>
}): EligibleTeamDTO | null {
  const standings = params.season.constructors_standings || []

  if (standings.length > 0) {
    // A última colocada é o último elemento do ranking homologado
    const lastStanding = standings[standings.length - 1]
    const isPlayer = lastStanding.teamId === params.managedTeamId

    const catalogTeam = teams.find((t) => t.id === lastStanding.teamId)

    return {
      teamId: lastStanding.teamId,
      teamName: lastStanding.teamName || catalogTeam?.nome || lastStanding.teamId,
      teamCode:
        lastStanding.teamCode || catalogTeam?.codigo || lastStanding.teamId.slice(-3).toUpperCase(),
      finalPosition: (lastStanding as any).position || standings.length,
      points: lastStanding.points ?? 0,
      wins: lastStanding.wins ?? 0,
      isPlayerTeam: isPlayer,
      logoUrl: catalogTeam?.emblema,
    }
  }

  // Fallback defensivo: se não houver standings, usar o último de teamsConfigFrozen
  if (params.teamsConfigFrozen && params.teamsConfigFrozen.length > 0) {
    const lastFrozen = params.teamsConfigFrozen[params.teamsConfigFrozen.length - 1]
    const isPlayer = lastFrozen.teamId === params.managedTeamId
    const catalogTeam = teams.find((t) => t.id === lastFrozen.teamId)

    return {
      teamId: lastFrozen.teamId,
      teamName: catalogTeam?.nome || lastFrozen.teamId,
      teamCode: catalogTeam?.codigo || lastFrozen.teamId.slice(-3).toUpperCase(),
      finalPosition: params.teamsConfigFrozen.length,
      points: 0,
      wins: 0,
      isPlayerTeam: isPlayer,
      logoUrl: catalogTeam?.emblema,
    }
  }

  return null
}

/**
 * Obtém a lista de candidatas válidas para entrar no grid.
 * Filtradas estritamente de teams (derivado de teamsRaw) por não ativas na temporada.
 * STR-05, STR-06
 */
export function getAvailableCandidateTeams(params: {
  activeTeamIds: string[]
}): CandidateTeamDTO[] {
  const activeSet = new Set(params.activeTeamIds)

  return teams
    .filter((t) => !activeSet.has(t.id))
    .map((t) => ({
      id: t.id,
      name: t.nome,
      code: t.codigo,
      country: t.pais,
      countryCode: t.codigoPais,
      primaryColor: t.corPrimaria,
      secondaryColor: t.corSecundaria,
      logoUrl: t.emblema,
      carImageUrl: t.imagem,
      engineId: t.engineId,
    }))
}

/**
 * Converte um registro/payload de decisão persistido para o formato aceito por
 * seasonRosterTransitionService.finalizeSeasonRoster / planSeasonTransitionRoster.
 * STR-09
 */
export function formatReplacementDecisionForRoster(
  receiptPayload: TeamReplacementReceiptPayload | null | undefined,
): ReplacementDecisionForRoster | undefined {
  if (!receiptPayload) return undefined

  if (receiptPayload.decision === 'REPLACE_TEAM' && receiptPayload.incomingTeamId) {
    return {
      mode: 'REPLACE',
      oldTeamId: receiptPayload.eligibleTeamId,
      replacementTeamId: receiptPayload.incomingTeamId,
    }
  }

  return {
    mode: 'KEEP',
    oldTeamId: receiptPayload.eligibleTeamId,
  }
}

// ---------------------------------------------------------------------------
// Serviço Principal
// ---------------------------------------------------------------------------

export const seasonTeamReplacementService = {
  /**
   * Constrói a chave canônica de idempotência da decisão
   */
  getReceiptKey(careerId: string, seasonYear: number): string {
    return `TEAM_REPLACEMENT_DECISION_${careerId}_${seasonYear}`
  },

  /**
   * Carrega a decisão já persistida para a temporada (se existir).
   * Garante idempotência: se já existe, retorna o payload e impede reprocessamento.
   * STR-08
   */
  async getPersistedDecision(
    careerId: string,
    seasonYear: number,
    adapter?: SeasonTeamReplacementPersistenceAdapter,
  ): Promise<TeamReplacementReceiptPayload | null> {
    const key = this.getReceiptKey(careerId, seasonYear)

    if (adapter) {
      const rec = await adapter.findReceiptByIdempotencyKey(key)
      if (rec?.payload) {
        return rec.payload as TeamReplacementReceiptPayload
      }
      return null
    }

    try {
      const rec = await pb
        .collection('career_receipts')
        .getFirstListItem(`idempotency_key = "${key}"`)
      if (rec?.payload) {
        return rec.payload as TeamReplacementReceiptPayload
      }
    } catch {
      // Recibo não existe ainda
    }

    return null
  },

  /**
   * Registra a decisão do jogador (KEEP_TEAM ou REPLACE_TEAM).
   * Totalmente idempotente: se o recibo já existir, retorna a decisão existente sem modificar nada.
   * STR-03, STR-04, STR-08
   */
  async persistDecision(
    params: {
      career: CareerRecord
      season: SeasonRecord
      eligibleTeamId: string
      decision: TeamReplacementDecisionType
      incomingTeamId?: string
    },
    adapter?: SeasonTeamReplacementPersistenceAdapter,
  ): Promise<TeamReplacementReceiptPayload> {
    const { career, season, eligibleTeamId, decision, incomingTeamId } = params
    const receiptKey = this.getReceiptKey(career.id, season.year)

    // 1. Verificar idempotência prévia
    const existing = await this.getPersistedDecision(career.id, season.year, adapter)
    if (existing) {
      return existing
    }

    // 2. Validação da regra de equipe humana: se for a equipe do jogador, forçar KEEP_TEAM
    let finalDecision: TeamReplacementDecisionType = decision
    let finalIncomingTeamId = incomingTeamId

    if (eligibleTeamId === career.managed_team_id) {
      finalDecision = 'KEEP_TEAM'
      finalIncomingTeamId = undefined
    }

    // SEASON-REPLACE-SELF-01 (19/11/2026): substituir uma equipe por ELA MESMA é
    // decisão inválida. Ela entrava no grid como duas entradas iguais e o roster
    // acusava "titular em múltiplas equipes (team_0017 e team_0017)", bloqueando a
    // virada de temporada. Aqui a decisão é normalizada para KEEP_TEAM.
    if (finalDecision === 'REPLACE_TEAM' && finalIncomingTeamId === eligibleTeamId) {
      console.warn(
        '[SEASON-REPLACE-SELF-01] substituição da equipe por ela mesma (' +
          eligibleTeamId +
          '); normalizada para KEEP_TEAM.',
      )
      finalDecision = 'KEEP_TEAM'
      finalIncomingTeamId = undefined
    }

    // Se a decisão for KEEP_TEAM, incomingTeamId deve ser omitido
    if (finalDecision === 'KEEP_TEAM') {
      finalIncomingTeamId = undefined
    }

    const payload: TeamReplacementReceiptPayload = {
      careerId: career.id,
      season: season.year,
      eligibleTeamId,
      decision: finalDecision,
      incomingTeamId: finalIncomingTeamId,
      decidedAt: new Date().toISOString(),
    }

    // 3. Persistir recibo
    //
    // RECEIPT-USER-FK-01 (19/11/2026): `user_id` é RELATION obrigatória para `users`
    // em `career_receipts`. O literal 'SYSTEM' não é id de usuário e o PocketBase
    // devolve 400 — foi uma das causas da transição 2027→2028 abortar. Usa o
    // usuário autenticado, a mesma fonte que o ramo `else` já usava.
    const usuarioDoRecibo =
      (adapter && typeof (adapter as { getUserId?: () => string }).getUserId === 'function'
        ? (() => {
            try {
              return (adapter as { getUserId: () => string }).getUserId()
            } catch {
              return ''
            }
          })()
        : '') ||
      pb.authStore.record?.id ||
      ''
    if (!usuarioDoRecibo) {
      throw new Error(
        'RECEIPT-USER-FK-01: não há usuário autenticado para gravar TEAM_REPLACEMENT_DECISION.',
      )
    }

    if (adapter) {
      await adapter.createReceipt({
        career_id: career.id,
        user_id: usuarioDoRecibo,
        action_type: 'TEAM_REPLACEMENT_DECISION',
        idempotency_key: receiptKey,
        payload: payload as unknown as Record<string, unknown>,
        status: 'EXECUTED',
      })
    } else {
      await pb.collection('career_receipts').create({
        career_id: career.id,
        user_id: usuarioDoRecibo,
        action_type: 'TEAM_REPLACEMENT_DECISION',
        idempotency_key: receiptKey,
        payload,
        status: 'EXECUTED',
      })
    }

    return payload
  },

  /**
   * Carrega a decisão persistida e a formata como `ReplacementDecisionForRoster`
   * para consumo direto por `finalizeSeasonRoster`.
   * STR-09, STR-10
   */
  async resolveReplacementDecisionForRoster(
    careerId: string,
    seasonYear: number,
    adapter?: SeasonTeamReplacementPersistenceAdapter,
  ): Promise<ReplacementDecisionForRoster | undefined> {
    const persisted = await this.getPersistedDecision(careerId, seasonYear, adapter)
    return formatReplacementDecisionForRoster(persisted)
  },
}
