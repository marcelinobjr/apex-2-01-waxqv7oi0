/**
 * isolatedSeasonTeamReplacementTests.ts
 *
 * Testes Unitários Isolados do Módulo de Substituição de Equipe (SEASON-TEAM-REPLACEMENT-01).
 * Totalmente in-memory — nenhuma transição real em banco de dados, nenhuma alteração na carreira 2027.
 *
 * Casos cobertos (STR-01..12):
 * - STR-01: Última equipe no campeonato de construtores identificada corretamente como ELIGIBLE_FOR_REPLACEMENT.
 * - STR-02: Substituição não é automática (permanece elegível sem rebaixamento automático).
 * - STR-03: Decisão KEEP_TEAM persiste no recibo e mantém a equipe atual.
 * - STR-04: Decisão REPLACE_TEAM persiste no recibo indicando incomingTeamId.
 * - STR-05: Candidata já ativa no grid atual é estritamente bloqueada/filtrada.
 * - STR-06: Candidata válida é obtida exclusivamente do catálogo teams (derivado de teamsRaw em game.ts).
 * - STR-07: Se a última colocada for a equipe controlada pelo jogador, somente KEEP_TEAM é permitido.
 * - STR-08: Recibo canônico TEAM_REPLACEMENT_DECISION_{careerId}_{season} impede reprocessamento ou segunda decisão.
 * - STR-09: Decisão persistida converte fidedignamente para o formato replacementDecision esperado pelo SRT.
 * - STR-10: finalizeSeasonRoster recebe a decisão formatada e registra o audit de transição.
 * - STR-11: SeasonRecapService consegue ler o resultado de Team Replacement diretamente do recibo da decisão.
 * - STR-12: TransfersHistoryService consegue carregar e exibir o evento TEAM_REPLACEMENT via canônico.
 */

import {
  identifyEligibleTeam,
  getAvailableCandidateTeams,
  formatReplacementDecisionForRoster,
  seasonTeamReplacementService,
  type SeasonTeamReplacementPersistenceAdapter,
  type TeamReplacementReceiptPayload,
} from '@/services/seasonTeamReplacementService'
import { seasonRosterTransitionService } from '@/services/seasonRosterTransitionService'
import { seasonRecapService } from '@/services/seasonRecapService'
import { transfersHistoryService } from '@/services/transfersHistoryService'
import { teams } from '@/data/game'
import type { CareerRecord, CareerStateRecord } from '@/services/career'
import type { SeasonRecord } from '@/services/teamManagement'

// In-memory Receipt Store Mock
function createMockStore() {
  const receipts: Array<{
    id: string
    career_id: string
    action_type: string
    idempotency_key: string
    payload: unknown
    status: string
  }> = []

  const adapter: SeasonTeamReplacementPersistenceAdapter = {
    async findReceiptByIdempotencyKey(key: string) {
      const found = receipts.find((r) => r.idempotency_key === key)
      return found ? { id: found.id, payload: found.payload as Record<string, unknown> } : null
    },
    async createReceipt(data) {
      const id = `rec_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
      const rec = { id, ...data }
      receipts.push(rec)
      return rec
    },
  }

  return { receipts, adapter }
}

export async function runSeasonTeamReplacementTests(): Promise<{
  passed: number
  failed: number
  results: Array<{ id: string; description: string; ok: boolean; error?: string }>
}> {
  const results: Array<{ id: string; description: string; ok: boolean; error?: string }> = []
  let passed = 0
  let failed = 0

  function assert(id: string, description: string, condition: boolean, errorMsg?: string) {
    if (condition) {
      passed++
      results.push({ id, description, ok: true })
    } else {
      failed++
      results.push({ id, description, ok: false, error: errorMsg || 'Assertion failed' })
    }
  }

  // Dados base para os testes
  const mockCareer: CareerRecord = {
    id: 'career_str_test',
    user_id: 'user_1',
    name: 'Carreira Teste STR',
    initial_year: 2026,
    current_year: 2026,
    universe_type: 'DEFAULT',
    manager_archetype_id: 'engineer',
    managed_team_id: 'ferrari',
    managed_team_power_factor: 100,
    master_seed: 'seed_str_test',
    rules_frozen: {} as any,
    created: '2026-01-01T00:00:00Z',
    updated: '2026-01-01T00:00:00Z',
    teams_config_frozen: [
      {
        teamId: 'red_bull',
        teamName: 'Red Bull Racing',
        teamCode: 'RBR',
        powerFactor: 100,
        driver1Id: 'driver_max_verstappen',
        driver2Id: 'driver_liam_lawson',
        engineId: 'rbpt',
      },
      {
        teamId: 'ferrari',
        teamName: 'Scuderia Ferrari',
        teamCode: 'FER',
        powerFactor: 100,
        driver1Id: 'driver_charles_leclerc',
        driver2Id: 'driver_lewis_hamilton',
        engineId: 'ferrari',
      },
      {
        teamId: 'mercedes',
        teamName: 'Mercedes-AMG',
        teamCode: 'MER',
        powerFactor: 95,
        driver1Id: 'driver_george_russell',
        driver2Id: 'driver_kimi_antonelli',
        engineId: 'mercedes',
      },
      {
        teamId: 'mclaren',
        teamName: 'McLaren F1 Team',
        teamCode: 'MCL',
        powerFactor: 100,
        driver1Id: 'driver_lando_norris',
        driver2Id: 'driver_oscar_piastri',
        engineId: 'mercedes',
      },
      {
        teamId: 'sauber',
        teamName: 'Sauber F1 Team',
        teamCode: 'SAU',
        powerFactor: 80,
        driver1Id: 'driver_nico_hulkenberg',
        driver2Id: 'driver_gabriel_bortoleto',
        engineId: 'ferrari',
      },
    ],
  }

  const mockSeason: SeasonRecord = {
    id: 'season_2026',
    career_id: mockCareer.id,
    user_id: mockCareer.user_id,
    year: 2026,
    status: 'COMPLETED',
    current_round: 24,
    total_rounds: 24,
    drivers_standings: [],
    constructors_standings: [
      {
        teamId: 'red_bull',
        teamName: 'Red Bull Racing',
        teamCode: 'RBR',
        points: 600,
        wins: 15,
        podiums: 20,
      },
      {
        teamId: 'ferrari',
        teamName: 'Scuderia Ferrari',
        teamCode: 'FER',
        points: 500,
        wins: 5,
        podiums: 18,
      },
      {
        teamId: 'mercedes',
        teamName: 'Mercedes-AMG',
        teamCode: 'MER',
        points: 400,
        wins: 3,
        podiums: 12,
      },
      {
        teamId: 'mclaren',
        teamName: 'McLaren F1 Team',
        teamCode: 'MCL',
        points: 350,
        wins: 1,
        podiums: 10,
      },
      {
        teamId: 'sauber',
        teamName: 'Sauber F1 Team',
        teamCode: 'SAU',
        points: 10,
        wins: 0,
        podiums: 0,
      },
    ],
    created: '2026-01-01T00:00:00Z',
    updated: '2026-11-01T00:00:00Z',
  }

  // =========================================================================
  // STR-01: Última equipe identificada corretamente
  // =========================================================================
  try {
    const eligible = identifyEligibleTeam({
      season: mockSeason,
      managedTeamId: mockCareer.managed_team_id,
      teamsConfigFrozen: mockCareer.teams_config_frozen,
    })

    assert(
      'STR-01',
      'Última equipe no campeonato de construtores identificada como ELIGIBLE_FOR_REPLACEMENT',
      eligible !== null && eligible.teamId === 'sauber' && eligible.finalPosition === 5,
      `Esperava sauber em 5º, recebeu: ${eligible?.teamId} em ${eligible?.finalPosition}`,
    )
  } catch (err: any) {
    assert('STR-01', 'Erro na execução de STR-01', false, err.message)
  }

  // =========================================================================
  // STR-02: Substituição não é automática
  // =========================================================================
  try {
    // Sem ação do usuário / sem recibo gravado, a decisão padrão não é aplicada automaticamente
    const { adapter } = createMockStore()
    const persisted = await seasonTeamReplacementService.getPersistedDecision(
      mockCareer.id,
      mockSeason.year,
      adapter,
    )

    assert(
      'STR-02',
      'Substituição não é automática: sem decisão do jogador, nenhum recibo é assumido',
      persisted === null,
      'Recibo não deveria existir antes de intervenção explícita',
    )
  } catch (err: any) {
    assert('STR-02', 'Erro na execução de STR-02', false, err.message)
  }

  // =========================================================================
  // STR-03: KEEP_TEAM persiste e mantém equipe
  // =========================================================================
  try {
    const { adapter } = createMockStore()
    const payload = await seasonTeamReplacementService.persistDecision(
      {
        career: mockCareer,
        season: mockSeason,
        eligibleTeamId: 'sauber',
        decision: 'KEEP_TEAM',
      },
      adapter,
    )

    const reloaded = await seasonTeamReplacementService.getPersistedDecision(
      mockCareer.id,
      mockSeason.year,
      adapter,
    )

    assert(
      'STR-03',
      'Decisão KEEP_TEAM persiste no recibo e mantém a equipe atual',
      payload.decision === 'KEEP_TEAM' &&
        reloaded?.decision === 'KEEP_TEAM' &&
        reloaded.eligibleTeamId === 'sauber' &&
        !reloaded.incomingTeamId,
      `Falha na persistência de KEEP_TEAM: ${JSON.stringify(reloaded)}`,
    )
  } catch (err: any) {
    assert('STR-03', 'Erro na execução de STR-03', false, err.message)
  }

  // =========================================================================
  // STR-04: REPLACE_TEAM persiste indicando incomingTeamId
  // =========================================================================
  try {
    const { adapter } = createMockStore()
    const payload = await seasonTeamReplacementService.persistDecision(
      {
        career: mockCareer,
        season: mockSeason,
        eligibleTeamId: 'sauber',
        decision: 'REPLACE_TEAM',
        incomingTeamId: 'porsche',
      },
      adapter,
    )

    const reloaded = await seasonTeamReplacementService.getPersistedDecision(
      mockCareer.id,
      mockSeason.year,
      adapter,
    )

    assert(
      'STR-04',
      'Decisão REPLACE_TEAM persiste no recibo indicando incomingTeamId',
      payload.decision === 'REPLACE_TEAM' &&
        reloaded?.decision === 'REPLACE_TEAM' &&
        reloaded.eligibleTeamId === 'sauber' &&
        reloaded.incomingTeamId === 'porsche',
      `Falha na persistência de REPLACE_TEAM: ${JSON.stringify(reloaded)}`,
    )
  } catch (err: any) {
    assert('STR-04', 'Erro na execução de STR-04', false, err.message)
  }

  // =========================================================================
  // STR-05: Candidata já ativa no grid atual é bloqueada
  // =========================================================================
  try {
    const activeIds = ['red_bull', 'ferrari', 'mercedes', 'mclaren', 'sauber']
    const candidates = getAvailableCandidateTeams({ activeTeamIds: activeIds })
    const containsActive = candidates.some((c) => activeIds.includes(c.id))

    assert(
      'STR-05',
      'Candidata já ativa no grid atual é estritamente bloqueada/filtrada',
      !containsActive && candidates.length > 0,
      `Candidatas continham equipes ativas: ${candidates.map((c) => c.id).join(', ')}`,
    )
  } catch (err: any) {
    assert('STR-05', 'Erro na execução de STR-05', false, err.message)
  }

  // =========================================================================
  // STR-06: Candidata válida vem exclusivamente de teamsRaw/teams do catálogo
  // =========================================================================
  try {
    const activeIds = ['red_bull', 'ferrari', 'mercedes', 'mclaren', 'sauber']
    const candidates = getAvailableCandidateTeams({ activeTeamIds: activeIds })

    // Validar se todas as candidatas existem no catálogo oficial teams
    const allFromCatalog = candidates.every((cand) => teams.some((t) => t.id === cand.id))
    const hasPorscheOrAndretti = candidates.some(
      (cand) => cand.id === 'porsche' || cand.id === 'andretti' || cand.id === 'audi',
    )

    assert(
      'STR-06',
      'Candidatas válidas vêm exclusivamente do catálogo homologado teams (teamsRaw)',
      allFromCatalog && hasPorscheOrAndretti,
      'Candidatas continham equipes fora do catálogo oficial',
    )
  } catch (err: any) {
    assert('STR-06', 'Erro na execução de STR-06', false, err.message)
  }

  // =========================================================================
  // STR-07: Equipe humana última colocada -> forçar somente KEEP_TEAM
  // =========================================================================
  try {
    const playerLastCareer: CareerRecord = {
      ...mockCareer,
      managed_team_id: 'sauber', // Jogador controla Sauber (última)
    }

    const eligible = identifyEligibleTeam({
      season: mockSeason,
      managedTeamId: playerLastCareer.managed_team_id,
      teamsConfigFrozen: playerLastCareer.teams_config_frozen,
    })

    const { adapter } = createMockStore()
    // Tentar forçar REPLACE_TEAM na equipe do jogador
    const payload = await seasonTeamReplacementService.persistDecision(
      {
        career: playerLastCareer,
        season: mockSeason,
        eligibleTeamId: 'sauber',
        decision: 'REPLACE_TEAM',
        incomingTeamId: 'porsche',
      },
      adapter,
    )

    assert(
      'STR-07',
      'Equipe humana na última posição tem proteção ativa e força obrigatoriamente KEEP_TEAM',
      eligible?.isPlayerTeam === true &&
        payload.decision === 'KEEP_TEAM' &&
        !payload.incomingTeamId,
      `Esperava forçar KEEP_TEAM para o jogador, recebeu: ${payload.decision}`,
    )
  } catch (err: any) {
    assert('STR-07', 'Erro na execução de STR-07', false, err.message)
  }

  // =========================================================================
  // STR-08: Recibo canônico impede reprocessamento ou segunda decisão (Idempotência)
  // =========================================================================
  try {
    const { adapter, receipts } = createMockStore()
    // Primeira decisão: KEEP_TEAM
    await seasonTeamReplacementService.persistDecision(
      {
        career: mockCareer,
        season: mockSeason,
        eligibleTeamId: 'sauber',
        decision: 'KEEP_TEAM',
      },
      adapter,
    )

    // Tentativa de sobreposição: REPLACE_TEAM
    const secondCall = await seasonTeamReplacementService.persistDecision(
      {
        career: mockCareer,
        season: mockSeason,
        eligibleTeamId: 'sauber',
        decision: 'REPLACE_TEAM',
        incomingTeamId: 'porsche',
      },
      adapter,
    )

    const receiptsCount = receipts.filter(
      (r) => r.action_type === 'TEAM_REPLACEMENT_DECISION',
    ).length

    assert(
      'STR-08',
      'Recibo canônico TEAM_REPLACEMENT_DECISION impede reprocessamento e segunda decisão',
      secondCall.decision === 'KEEP_TEAM' && receiptsCount === 1,
      `Idempotência violada: count=${receiptsCount}, decision=${secondCall.decision}`,
    )
  } catch (err: any) {
    assert('STR-08', 'Erro na execução de STR-08', false, err.message)
  }

  // =========================================================================
  // STR-09: Decisão persistida converte para replacementDecision
  // =========================================================================
  try {
    const payloadReplace: TeamReplacementReceiptPayload = {
      careerId: mockCareer.id,
      season: 2026,
      eligibleTeamId: 'sauber',
      decision: 'REPLACE_TEAM',
      incomingTeamId: 'porsche',
      decidedAt: new Date().toISOString(),
    }

    const payloadKeep: TeamReplacementReceiptPayload = {
      careerId: mockCareer.id,
      season: 2026,
      eligibleTeamId: 'sauber',
      decision: 'KEEP_TEAM',
      decidedAt: new Date().toISOString(),
    }

    const repDecisionReplace = formatReplacementDecisionForRoster(payloadReplace)
    const repDecisionKeep = formatReplacementDecisionForRoster(payloadKeep)

    assert(
      'STR-09',
      'Decisão persistida vira replacementDecision fidedigno no formato esperado pelo SRT',
      repDecisionReplace?.mode === 'REPLACE' &&
        repDecisionReplace.oldTeamId === 'sauber' &&
        repDecisionReplace.replacementTeamId === 'porsche' &&
        repDecisionKeep?.mode === 'KEEP' &&
        repDecisionKeep.oldTeamId === 'sauber',
      `Conversão inválida: ${JSON.stringify(repDecisionReplace)}`,
    )
  } catch (err: any) {
    assert('STR-09', 'Erro na execução de STR-09', false, err.message)
  }

  // =========================================================================
  // STR-10: finalizeSeasonRoster recebe a decisão correta e grava audit
  // =========================================================================
  try {
    const { adapter: repAdapter } = createMockStore()
    await seasonTeamReplacementService.persistDecision(
      {
        career: mockCareer,
        season: mockSeason,
        eligibleTeamId: 'sauber',
        decision: 'REPLACE_TEAM',
        incomingTeamId: 'porsche',
      },
      repAdapter,
    )

    const resolvedDecision = await seasonTeamReplacementService.resolveReplacementDecisionForRoster(
      mockCareer.id,
      mockSeason.year,
      repAdapter,
    )

    // Simular chamada ao finalizeSeasonRoster com mock adapter de roster
    const rosterReceipts: any[] = []
    let updatedCareerTeams: any = null

    const mockRosterAdapter = {
      async findReceiptByIdempotencyKey(key: string) {
        return rosterReceipts.find((r) => r.idempotency_key === key) || null
      },
      async createReceipt(rec: any) {
        rosterReceipts.push(rec)
        return { id: 'roster_rec_1', ...rec }
      },
      async updateCareer(_id: string, changes: any) {
        if (changes.teams_config_frozen) {
          updatedCareerTeams = changes.teams_config_frozen
        }
      },
    }

    const rosterResult = await seasonRosterTransitionService.finalizeSeasonRoster(
      {
        career: mockCareer,
        targetSeasonYear: 2027,
        managedTeamId: mockCareer.managed_team_id,
        replacementDecision: resolvedDecision,
        contracts: [],
        dossiers: [],
      },
      mockRosterAdapter,
    )

    const hasPorsche = updatedCareerTeams?.some((t: any) => t.teamId === 'porsche')
    const hasSauber = updatedCareerTeams?.some((t: any) => t.teamId === 'sauber')

    assert(
      'STR-10',
      'finalizeSeasonRoster recebe a decisão e executa a substituição sem afetar histórico',
      rosterResult.validation.valid === true &&
        hasPorsche === true &&
        hasSauber === false &&
        rosterResult.audit.teams.some((t: any) => t.teamId === 'porsche') &&
        !rosterResult.audit.teams.some((t: any) => t.teamId === 'sauber'),
      `Roster update falhou: valid=${rosterResult.validation.valid}, hasPorsche=${hasPorsche}, hasSauber=${hasSauber}`,
    )
  } catch (err: any) {
    assert('STR-10', 'Erro na execução de STR-10', false, err.message)
  }

  // =========================================================================
  // STR-11: SeasonRecap consegue ler o resultado de Team Replacement
  // =========================================================================
  try {
    const mockState: CareerStateRecord = {
      id: 'state_1',
      career_id: mockCareer.id,
      user_id: mockCareer.user_id,
      cash_balance: 50_000_000,
      cost_cap_budget: 140_000_000,
      cost_cap_spent: 80_000_000,
      team_morale: 80,
      sponsor_income_annual: 60_000_000,
      contracts_ledger: {
        driver1: {
          driverId: 'driver_charles_leclerc',
          salaryAnnual: 10_000_000,
          durationYears: 2,
        },
        driver2: {
          driverId: 'driver_carlos_sainz',
          salaryAnnual: 10_000_000,
          durationYears: 1,
        },
        engineSupplier: {
          engineId: 'ferrari',
          costAnnual: 15_000_000,
          durationYears: 2,
        },
      },
      facilities_state: {},
      created: '2026-01-01T00:00:00Z',
      updated: '2026-11-01T00:00:00Z',
    }

    // Gerar recap passando recibo de decisão
    const repReceipt = {
      id: 'rec_rep_1',
      career_id: mockCareer.id,
      action_type: 'TEAM_REPLACEMENT_DECISION',
      idempotency_key: `TEAM_REPLACEMENT_DECISION_${mockCareer.id}_${mockSeason.year}`,
      payload: {
        careerId: mockCareer.id,
        season: mockSeason.year,
        eligibleTeamId: 'sauber',
        decision: 'REPLACE_TEAM',
        incomingTeamId: 'porsche',
      },
      status: 'EXECUTED',
    }

    const { snapshot } = await seasonRecapService.getOrBuildSeasonRecap({
      career: mockCareer,
      season: mockSeason,
      events: [],
      careerState: mockState,
      persistenceAdapter: {
        findReceiptByIdempotencyKey: async (k) => {
          if (k.includes('TEAM_REPLACEMENT_DECISION')) return repReceipt as any
          return null
        },
        createReceipt: async (rec) => ({ id: 'rec_recap_1', ...rec }),
      },
    })

    assert(
      'STR-11',
      'SeasonRecap consegue ler a substituição de equipe canonicamente dos recibos',
      snapshot.teamReplacement?.replaced === true &&
        snapshot.teamReplacement.oldTeamId === 'sauber' &&
        snapshot.teamReplacement.newTeamId === 'porsche',
      `Recap não refletiu substituição: ${JSON.stringify(snapshot.teamReplacement)}`,
    )
  } catch (err: any) {
    assert('STR-11', 'Erro na execução de STR-11', false, err.message)
  }

  // =========================================================================
  // STR-12: TransfersHistoryService consegue carregar e exibir Team Replacement
  // =========================================================================
  try {
    const repReceipt = {
      id: 'rec_rep_12',
      career_id: mockCareer.id,
      action_type: 'TEAM_REPLACEMENT_DECISION',
      idempotency_key: `TEAM_REPLACEMENT_DECISION_${mockCareer.id}_${mockSeason.year}`,
      payload: {
        careerId: mockCareer.id,
        season: mockSeason.year,
        eligibleTeamId: 'sauber',
        decision: 'REPLACE_TEAM',
        incomingTeamId: 'porsche',
        decidedAt: new Date().toISOString(),
      },
      status: 'EXECUTED',
    }

    const transfers = transfersHistoryService.buildFromMemory({
      career: mockCareer,
      receipts: [repReceipt as any],
    })

    const replacementEvent = transfers.find((t) => t.eventType === 'TEAM_REPLACEMENT')

    assert(
      'STR-12',
      'TransfersHistoryService carrega o evento canônico TEAM_REPLACEMENT a partir da decisão',
      replacementEvent !== undefined &&
        replacementEvent.fromTeamId === 'sauber' &&
        replacementEvent.toTeamId === 'porsche',
      `Transfers não encontrou TEAM_REPLACEMENT: ${JSON.stringify(transfers)}`,
    )
  } catch (err: any) {
    assert('STR-12', 'Erro na execução de STR-12', false, err.message)
  }

  return { passed, failed, results }
}
