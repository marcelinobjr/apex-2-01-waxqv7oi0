/**
 * src/data/isolatedSponsorNegotiationTests.ts
 * APEX GP Manager 2.0 — NEGOTIATION-SPONSOR-01
 *
 * Suíte de Testes Isolados de Negociação de Patrocinadores (SN-01 a SN-16).
 *
 * SN-01: equipe recebe propostas dentro da faixa do tier.
 * SN-02: principal respeita exclusividade.
 * SN-03: secundários respeitam limite.
 * SN-04: contrato de 3 anos altera valor anual dentro da regra.
 * SN-05: contraproposta aceitável pode ser aceita.
 * SN-06: contraproposta absurda é recusada.
 * SN-07: máximo de 4 rodadas de negociação.
 * SN-08: proposta expirada não pode ser aceita.
 * SN-09: duplo clique não cria contrato duplicado.
 * SN-10: reload preserva propostas.
 * SN-11: aceitação não duplica pagamento imediato.
 * SN-12: renovação só afeta período futuro.
 * SN-13: IA saudável seleciona contrato coerente.
 * SN-14: IA em crise prioriza segurança.
 * SN-15: FIN-SPONSOR continua processando pagamentos idempotentes.
 * SN-16: audit permanece dentro das faixas macro.
 */

import { CareerRecord, CareerStateRecord, ContractsLedger } from '@/services/career'
import {
  SPONSORSHIP_ECONOMY_CONFIG,
  getSponsorshipTierConfig,
} from '@/config/sponsorshipEconomyConfig'
import {
  generateSponsorProposals,
  getOrInitializeSponsorProposals,
  evaluateSponsorCounterProposal,
  acceptSponsorProposal,
  selectBestProposalForAi,
  MAX_SPONSOR_NEGOTIATION_ROUNDS,
  MAX_ACTIVE_SECONDARY_SPONSORS,
  getDurationMultiplier,
} from '@/services/sponsorNegotiationService'
import {
  processRaceSponsorRevenues,
  RaceOutcomeForBonus,
  SponsorContract,
} from '@/services/sponsorRevenueService'
import { economyAuditService } from '@/services/economyAuditService'
import { IsolatedSeasonTransitionAdapter } from '@/services/isolatedTransitionPersistenceAdapter'

export interface SponsorNegotiationScenarioResult {
  code: string
  title: string
  passed: boolean
  message: string
  details?: Record<string, unknown>
}

export interface SponsorNegotiationTestSuiteReport {
  suiteName: string
  version: string
  timestamp: string
  passed: boolean
  checksPassed: number
  totalChecks: number
  scenarios: SponsorNegotiationScenarioResult[]
}

function createMockCareer(id: string, teamId: string, year = 2026): CareerRecord {
  return {
    id,
    user_id: 'usr_sn_test',
    name: 'Carreira Teste Negociação Patrocínio',
    initial_year: year,
    current_year: year,
    universe_type: 'CUSTOM',
    manager_archetype_id: 'EMPRESARIO',
    managed_team_id: teamId,
    managed_team_power_factor: 100,
    master_seed: 'SEED_NEGOTIATION_SPONSOR',
    rules_frozen: {
      rulesetVersion: '2026.1',
      financialCapAmount: 135_000_000,
    } as any,
    teams_config_frozen: [],
  }
}

function createMockCareerState(
  careerId: string,
  initialCash = 15_000_000,
  ledgerOverride?: Partial<ContractsLedger>,
): CareerStateRecord {
  return {
    id: `state_${careerId}`,
    career_id: careerId,
    user_id: 'usr_sn_test',
    cash_balance: initialCash,
    cost_cap_budget: 135_000_000,
    cost_cap_spent: 0,
    team_morale: 80,
    sponsor_income_annual: 40_000_000,
    facilities_state: {},
    created: new Date().toISOString(),
    updated: new Date().toISOString(),
    contracts_ledger: {
      driver1: { driverId: 'drv_1', salaryAnnual: 5_000_000, durationYears: 1 },
      driver2: { driverId: 'drv_2', salaryAnnual: 5_000_000, durationYears: 1 },
      engineSupplier: { engineId: 'eng_1', costAnnual: 15_000_000, durationYears: 1 },
      sponsorContracts: [],
      sponsorProposals: [],
      otherRevenues: [],
      ...ledgerOverride,
    } as any,
  }
}

export async function executeSponsorNegotiationTestSuite(): Promise<SponsorNegotiationTestSuiteReport> {
  const scenarios: SponsorNegotiationScenarioResult[] = []

  function register(
    code: string,
    title: string,
    passed: boolean,
    message: string,
    details?: Record<string, unknown>,
  ) {
    scenarios.push({ code, title, passed, message, details })
  }

  // =========================================================================
  // SN-01: equipe recebe propostas dentro da faixa do tier.
  // =========================================================================
  {
    const proposals = generateSponsorProposals({
      careerId: 'car_sn01',
      teamId: 'team_williams',
      currentYear: 2026,
      currentRound: 1,
      tierId: 'MIDFIELD',
    })

    const tierCfg = getSponsorshipTierConfig('MIDFIELD')
    const mainProps = proposals.filter((p) => p.sponsorType === 'MAIN')
    const secProps = proposals.filter((p) => p.sponsorType === 'SECONDARY')

    const mainWithinTier = mainProps.every(
      (p) =>
        p.fixedValueAnnual >= tierCfg.mainSponsorAnnualRange.min * 0.9 &&
        p.fixedValueAnnual <= tierCfg.mainSponsorAnnualRange.max * 1.15,
    )
    const countValid = mainProps.length >= 2 && mainProps.length <= 4 && secProps.length >= 3

    const passed = mainWithinTier && countValid
    register(
      'SN-01',
      'Equipe recebe propostas calibradas dentro da faixa canônica do seu tier',
      passed,
      passed
        ? `APROVADO: ${mainProps.length} principais e ${secProps.length} secundárias geradas dentro do tier MIDFIELD.`
        : `FALHA: mainCount=${mainProps.length}, secCount=${secProps.length}, mainWithinTier=${mainWithinTier}`,
      { mainCount: mainProps.length, secCount: secProps.length },
    )
  }

  // =========================================================================
  // SN-02: principal respeita exclusividade.
  // =========================================================================
  {
    const career = createMockCareer('car_sn02', 'team_ferrari')
    const initialMain: SponsorContract = {
      id: 'SPON_MAIN_ACTIVE',
      sponsorName: 'Old Main Sponsor',
      type: 'MAIN',
      team_id: 'team_ferrari',
      career_id: career.id,
      season_year: 2026,
      status: 'ACTIVE',
      fixedPaymentUsd: 1_000_000,
      paymentFrequency: 'PER_RACE',
    }

    const state = createMockCareerState(career.id, 20_000_000, {
      sponsorContracts: [initialMain],
    })
    const adapter = new IsolatedSeasonTransitionAdapter('usr_sn_test')
    adapter.seedCareer(career)
    adapter.seedCareerState(state)

    const proposals = generateSponsorProposals({
      careerId: career.id,
      teamId: 'team_ferrari',
      currentYear: 2026,
      currentRound: 1,
      tierId: 'TOP_TEAM',
    })
    const mainProp = proposals.find((p) => p.sponsorType === 'MAIN')!

    state.contracts_ledger!.sponsorProposals = [mainProp]

    const res = await acceptSponsorProposal({
      career,
      careerState: state,
      proposalId: mainProp.id,
      adapter,
    })

    const finalContracts = res.updatedState.contracts_ledger?.sponsorContracts || []
    const activeMainContracts = finalContracts.filter(
      (c) => c.type === 'MAIN' && c.status === 'ACTIVE' && c.team_id === 'team_ferrari',
    )
    const oldContract = finalContracts.find((c) => c.id === 'SPON_MAIN_ACTIVE')

    const passed =
      activeMainContracts.length === 1 &&
      activeMainContracts[0].sponsorName === mainProp.sponsorName &&
      oldContract?.status === 'TERMINATED'

    register(
      'SN-02',
      'Principal respeita exclusividade: apenas 1 contrato principal ativo simultaneamente',
      passed,
      passed
        ? 'APROVADO: Patrocinador anterior finalizado; novo contrato é o único ativo principal.'
        : `FALHA: activeMainCount=${activeMainContracts.length}, oldStatus=${oldContract?.status}`,
      { activeMainCount: activeMainContracts.length, oldStatus: oldContract?.status },
    )
  }

  // =========================================================================
  // SN-03: secundários respeitam limite.
  // =========================================================================
  {
    const career = createMockCareer('car_sn03', 'team_alpine')
    // Preenche 3 contratos secundários ativos (limite máximo)
    const activeSecs: SponsorContract[] = [
      {
        id: 'SEC_1',
        sponsorName: 'Sec 1',
        type: 'SECONDARY',
        team_id: 'team_alpine',
        career_id: career.id,
        season_year: 2026,
        status: 'ACTIVE',
        fixedPaymentUsd: 100_000,
        paymentFrequency: 'PER_RACE',
      },
      {
        id: 'SEC_2',
        sponsorName: 'Sec 2',
        type: 'SECONDARY',
        team_id: 'team_alpine',
        career_id: career.id,
        season_year: 2026,
        status: 'ACTIVE',
        fixedPaymentUsd: 100_000,
        paymentFrequency: 'PER_RACE',
      },
      {
        id: 'SEC_3',
        sponsorName: 'Sec 3',
        type: 'SECONDARY',
        team_id: 'team_alpine',
        career_id: career.id,
        season_year: 2026,
        status: 'ACTIVE',
        fixedPaymentUsd: 100_000,
        paymentFrequency: 'PER_RACE',
      },
    ]

    const state = createMockCareerState(career.id, 10_000_000, {
      sponsorContracts: activeSecs,
    })
    const adapter = new IsolatedSeasonTransitionAdapter('usr_sn_test')
    adapter.seedCareer(career)
    adapter.seedCareerState(state)

    const proposals = generateSponsorProposals({
      careerId: career.id,
      teamId: 'team_alpine',
      currentYear: 2026,
      currentRound: 1,
      tierId: 'MIDFIELD',
    })
    const secProp = proposals.find((p) => p.sponsorType === 'SECONDARY')!
    state.contracts_ledger!.sponsorProposals = [secProp]

    let blocked = false
    try {
      await acceptSponsorProposal({
        career,
        careerState: state,
        proposalId: secProp.id,
        adapter,
      })
    } catch (e: any) {
      blocked = true
    }

    const passed = blocked
    register(
      'SN-03',
      'Secundários respeitam limite: rejeita inclusão além de 3 contratos ativos simultâneos',
      passed,
      passed
        ? `APROVADO: Tentativa de assinar o 4º secundário bloqueada respeitando MAX_ACTIVE_SECONDARY_SPONSORS (${MAX_ACTIVE_SECONDARY_SPONSORS}).`
        : 'FALHA: Quarto secundário foi aceito indevidamente.',
    )
  }

  // =========================================================================
  // SN-04: contrato de 3 anos altera valor anual dentro da regra.
  // =========================================================================
  {
    const multiplier3 = getDurationMultiplier(3)
    const multiplier1 = getDurationMultiplier(1)

    // Regra: 3 anos dá previsibilidade com desconto (-6% => 0.94); 1 ano tem prêmio (+5% => 1.05)
    const passed = multiplier3 === 0.94 && multiplier1 === 1.05
    register(
      'SN-04',
      'Duração plurianual aplica modulação regulamentar (1 ano +5%, 3 anos -6%)',
      passed,
      passed
        ? `APROVADO: Multiplicador de 3 anos = ${multiplier3} (-6%); 1 ano = ${multiplier1} (+5%).`
        : `FALHA: m3=${multiplier3}, m1=${multiplier1}`,
      { multiplier3, multiplier1 },
    )
  }

  // =========================================================================
  // SN-05: contraproposta aceitável pode ser aceita.
  // =========================================================================
  {
    const state = createMockCareerState('car_sn05')
    const proposals = generateSponsorProposals({
      careerId: 'car_sn05',
      teamId: 'team_mclaren',
      currentYear: 2026,
      currentRound: 1,
      tierId: 'TOP_TEAM',
    })
    const prop = proposals[0]
    state.contracts_ledger!.sponsorProposals = [prop]

    // Pede aumento aceitável (ex: +3% sobre o valor oferecido, dentro do teto)
    const reasonableRequested = Math.round(prop.fixedValueAnnual * 1.03)

    const res = evaluateSponsorCounterProposal({
      proposalId: prop.id,
      requestedFixedAnnual: reasonableRequested,
      requestedDurationYears: prop.durationYears,
      careerState: state,
      currentRound: 1,
    })

    const passed =
      res.response === 'ACCEPTED' && res.updatedProposal.fixedValueAnnual === reasonableRequested
    register(
      'SN-05',
      'Contraproposta aceitável (+3% dentro do teto) é aceita pelo patrocinador',
      passed,
      passed
        ? `APROVADO: Patrocinador respondeu ACCEPTED com novo fixo de US$ ${(reasonableRequested / 1_000_000).toFixed(2)}M.`
        : `FALHA: resposta=${res.response}, msg=${res.message}`,
      { response: res.response, message: res.message },
    )
  }

  // =========================================================================
  // SN-06: contraproposta absurda é recusada.
  // =========================================================================
  {
    const state = createMockCareerState('car_sn06')
    const proposals = generateSponsorProposals({
      careerId: 'car_sn06',
      teamId: 'team_haas',
      currentYear: 2026,
      currentRound: 1,
      tierId: 'BACKMARKER',
    })
    const prop = proposals[0]
    state.contracts_ledger!.sponsorProposals = [prop]

    // Pede valor exorbitante de US$ 80M (muito acima do teto de BACKMARKER de ~15M)
    const absurdRequested = 80_000_000

    const res = evaluateSponsorCounterProposal({
      proposalId: prop.id,
      requestedFixedAnnual: absurdRequested,
      requestedDurationYears: 1,
      careerState: state,
      currentRound: 1,
    })

    const passed = res.response === 'REJECTED' && res.updatedProposal.status === 'REJECTED'
    register(
      'SN-06',
      'Contraproposta absurda fora da economia calibrada é recusada e encerra tratativas',
      passed,
      passed
        ? 'APROVADO: Patrocinador rejeitou oferta fora da realidade do setor.'
        : `FALHA: response=${res.response}`,
      { response: res.response, message: res.message },
    )
  }

  // =========================================================================
  // SN-07: máximo de 4 rodadas de negociação.
  // =========================================================================
  {
    const state = createMockCareerState('car_sn07')
    const proposals = generateSponsorProposals({
      careerId: 'car_sn07',
      teamId: 'team_sauber',
      currentYear: 2026,
      currentRound: 1,
      tierId: 'LOWER_MIDFIELD',
    })
    const prop = proposals[0]
    state.contracts_ledger!.sponsorProposals = [prop]

    let currentProp = prop
    let reachedLimit = false

    // Simula 4 tentativas consecutivas sem acordo
    for (let r = 1; r <= 5; r++) {
      const res = evaluateSponsorCounterProposal({
        proposalId: currentProp.id,
        requestedFixedAnnual: Math.round(currentProp.fixedValueAnnual * 1.15), // pedido elevado mas não absurdo para gerar COUNTER
        requestedDurationYears: 1,
        careerState: state,
        currentRound: 1,
      })
      currentProp = res.updatedProposal
      state.contracts_ledger!.sponsorProposals = [currentProp]

      if (
        res.response === 'REJECTED' &&
        currentProp.negotiationRound >= MAX_SPONSOR_NEGOTIATION_ROUNDS
      ) {
        reachedLimit = true
        break
      }
    }

    const passed = reachedLimit
    register(
      'SN-07',
      'Máximo de 4 rodadas de negociação: negociação encerra sem renegociação infinita',
      passed,
      passed
        ? `APROVADO: Negociação atingiu limite estrito de ${MAX_SPONSOR_NEGOTIATION_ROUNDS} rodadas e foi encerrada.`
        : `FALHA: round=${currentProp.negotiationRound}, reachedLimit=${reachedLimit}`,
      { finalRound: currentProp.negotiationRound },
    )
  }

  // =========================================================================
  // SN-08: proposta expirada não pode ser aceita.
  // =========================================================================
  {
    const career = createMockCareer('car_sn08', 'team_williams')
    const state = createMockCareerState(career.id)
    const adapter = new IsolatedSeasonTransitionAdapter('usr_sn_test')
    adapter.seedCareer(career)
    adapter.seedCareerState(state)

    const proposals = generateSponsorProposals({
      careerId: career.id,
      teamId: 'team_williams',
      currentYear: 2026,
      currentRound: 1,
      tierId: 'MIDFIELD',
    })
    const prop = proposals[0]
    prop.status = 'EXPIRED'
    state.contracts_ledger!.sponsorProposals = [prop]

    let blocked = false
    try {
      await acceptSponsorProposal({
        career,
        careerState: state,
        proposalId: prop.id,
        adapter,
      })
    } catch {
      blocked = true
    }

    const passed = blocked
    register(
      'SN-08',
      'Proposta com status EXPIRED não pode ser aceita',
      passed,
      passed
        ? 'APROVADO: Sistema recusou formalização de proposta expirada.'
        : 'FALHA: Proposta expirada foi aceita indevidamente.',
    )
  }

  // =========================================================================
  // SN-09: duplo clique não cria contrato duplicado.
  // =========================================================================
  {
    const career = createMockCareer('car_sn09', 'team_aston')
    const state = createMockCareerState(career.id)
    const adapter = new IsolatedSeasonTransitionAdapter('usr_sn_test')
    adapter.seedCareer(career)
    adapter.seedCareerState(state)

    const proposals = generateSponsorProposals({
      careerId: career.id,
      teamId: 'team_aston',
      currentYear: 2026,
      currentRound: 1,
      tierId: 'UPPER_MIDFIELD',
    })
    const prop = proposals.find((p) => p.sponsorType === 'SECONDARY')!
    state.contracts_ledger!.sponsorProposals = [prop]

    // Primeiro clique
    const res1 = await acceptSponsorProposal({
      career,
      careerState: state,
      proposalId: prop.id,
      adapter,
    })

    // Segundo clique consecutivo (duplo clique)
    const res2 = await acceptSponsorProposal({
      career,
      careerState: res1.updatedState,
      proposalId: prop.id,
      adapter,
    })

    const finalContracts = res2.updatedState.contracts_ledger?.sponsorContracts || []
    const matching = finalContracts.filter((c) => c.id.includes(prop.id))

    const passed = !res1.idempotentReplayed && res2.idempotentReplayed && matching.length === 1

    register(
      'SN-09',
      'Duplo clique não cria contrato duplicado (recibo idempotente formalizado)',
      passed,
      passed
        ? 'APROVADO: Recibo SPONSOR_CONTRACT_ACCEPTED impediu duplicação no segundo clique.'
        : `FALHA: res1Replayed=${res1.idempotentReplayed}, res2Replayed=${res2.idempotentReplayed}, matchingCount=${matching.length}`,
      { res1Replayed: res1.idempotentReplayed, res2Replayed: res2.idempotentReplayed },
    )
  }

  // =========================================================================
  // SN-10: reload preserva propostas.
  // =========================================================================
  {
    const state = createMockCareerState('car_sn10')
    const { updatedState, proposals: initProposals } = await getOrInitializeSponsorProposals({
      careerState: state,
      teamId: 'team_rb',
      currentYear: 2026,
      currentRound: 2,
      annualBudget: 60_000_000,
    })

    // Simula reload da tela chamando novamente getOrInitializeSponsorProposals com o estado persistido
    const { proposals: reloadProposals } = await getOrInitializeSponsorProposals({
      careerState: updatedState,
      teamId: 'team_rb',
      currentYear: 2026,
      currentRound: 2,
      annualBudget: 60_000_000,
    })

    const sameCount = initProposals.length === reloadProposals.length
    const sameIds = initProposals.every((p, idx) => p.id === reloadProposals[idx].id)

    const passed = sameCount && sameIds
    register(
      'SN-10',
      'Reload preserva propostas abertas no ledger sem regenerar ofertas novas',
      passed,
      passed
        ? `APROVADO: ${reloadProposals.length} propostas preservadas identicamente após reload.`
        : 'FALHA: Propostas foram regeneradas após reload.',
      { count: reloadProposals.length },
    )
  }

  // =========================================================================
  // SN-11: aceitação não duplica pagamento imediato.
  // =========================================================================
  {
    const career = createMockCareer('car_sn11', 'team_ferrari')
    const initialCash = 15_000_000
    const state = createMockCareerState(career.id, initialCash)
    const adapter = new IsolatedSeasonTransitionAdapter('usr_sn_test')
    adapter.seedCareer(career)
    adapter.seedCareerState(state)

    const proposals = generateSponsorProposals({
      careerId: career.id,
      teamId: 'team_ferrari',
      currentYear: 2026,
      currentRound: 1,
      tierId: 'TOP_TEAM',
    })
    const prop = proposals[0]
    state.contracts_ledger!.sponsorProposals = [prop]

    const res = await acceptSponsorProposal({
      career,
      careerState: state,
      proposalId: prop.id,
      adapter,
    })

    const finalState = (await adapter.getCareerState(career.id))!

    // Aceitar a proposta NÃO deposita o valor anual adiantado no cash_balance (income: 0)
    const passed = finalState.cash_balance === initialCash
    register(
      'SN-11',
      'Assinatura não credita saldo mágico imediatamente; pagamentos fluem por etapa',
      passed,
      passed
        ? `APROVADO: Saldo permaneceu em US$ ${(initialCash / 1_000_000).toFixed(0)}M; formalização sem dinheiro adiantado.`
        : `FALHA: finalCash=${finalState.cash_balance}, expected=${initialCash}`,
      { finalCash: finalState.cash_balance },
    )
  }

  // =========================================================================
  // SN-12: renovação só afeta período futuro.
  // =========================================================================
  {
    const career = createMockCareer('car_sn12', 'team_mercedes')
    const activeContract: SponsorContract = {
      id: 'SPON_MAIN_2026',
      sponsorName: 'Petronas Global',
      type: 'MAIN',
      team_id: 'team_mercedes',
      career_id: career.id,
      season_year: 2026,
      status: 'ACTIVE',
      fixedPaymentUsd: 1_200_000,
      paymentFrequency: 'PER_RACE',
    }

    const state = createMockCareerState(career.id, 25_000_000, {
      sponsorContracts: [activeContract],
    })
    const adapter = new IsolatedSeasonTransitionAdapter('usr_sn_test')
    adapter.seedCareer(career)
    adapter.seedCareerState(state)

    // Gera proposta de renovação para 2027 (temporada futura)
    const renewalProposals = generateSponsorProposals({
      careerId: career.id,
      teamId: 'team_mercedes',
      currentYear: 2027,
      currentRound: 22,
      tierId: 'TOP_TEAM',
      isRenewal: true,
      existingContractId: activeContract.id,
    })
    const renewalProp = renewalProposals[0]
    state.contracts_ledger!.sponsorProposals = [renewalProp]

    const res = await acceptSponsorProposal({
      career,
      careerState: state,
      proposalId: renewalProp.id,
      adapter,
    })

    const contracts = res.updatedState.contracts_ledger?.sponsorContracts || []
    const active2026 = contracts.find((c) => c.id === 'SPON_MAIN_2026')
    const future2027 = contracts.find((c) => c.season_year === 2027)

    const passed = active2026?.status === 'ACTIVE' && future2027?.season_year === 2027

    register(
      'SN-12',
      'Renovação antecipada preserva vigência atual e aplica-se à temporada futura',
      passed,
      passed
        ? 'APROVADO: Contrato de 2026 permaneceu ativo; novo contrato assinado para 2027.'
        : `FALHA: active2026Status=${active2026?.status}, futureYear=${future2027?.season_year}`,
      { active2026Status: active2026?.status, futureYear: future2027?.season_year },
    )
  }

  // =========================================================================
  // SN-13: IA saudável seleciona contrato coerente.
  // =========================================================================
  {
    const proposals = generateSponsorProposals({
      careerId: 'car_sn13',
      teamId: 'team_ferrari',
      currentYear: 2026,
      currentRound: 1,
      tierId: 'TOP_TEAM',
    })

    const selected = selectBestProposalForAi(proposals, 'HEALTHY')
    const passed =
      selected !== null &&
      (selected.riskProfile === 'BALANCED' || selected.riskProfile === 'AGGRESSIVE')

    register(
      'SN-13',
      'IA em estado HEALTHY seleciona contrato balanceado/agressivo buscando maior retorno',
      passed,
      passed
        ? `APROVADO: IA selecionou proposta [${selected?.riskProfile}] (${selected?.sponsorName}) com bônus ambiciosos.`
        : `FALHA: profile=${selected?.riskProfile}`,
      { selectedProfile: selected?.riskProfile, sponsorName: selected?.sponsorName },
    )
  }

  // =========================================================================
  // SN-14: IA em crise prioriza segurança.
  // =========================================================================
  {
    const proposals = generateSponsorProposals({
      careerId: 'car_sn14',
      teamId: 'team_haas',
      currentYear: 2026,
      currentRound: 1,
      tierId: 'BACKMARKER',
    })

    const selected = selectBestProposalForAi(proposals, 'DISTRESSED')
    const passed = selected !== null && selected.riskProfile === 'CONSERVATIVE'

    register(
      'SN-14',
      'IA em crise (DISTRESSED/RECOVERY) prioriza proposta conservadora com fixo garantido',
      passed,
      passed
        ? `APROVADO: IA escolheu proposta estritamente CONSERVATIVE com metas de baixo risco.`
        : `FALHA: profile=${selected?.riskProfile}`,
      { selectedProfile: selected?.riskProfile, fixedAnnual: selected?.fixedValueAnnual },
    )
  }

  // =========================================================================
  // SN-15: FIN-SPONSOR continua processando pagamentos idempotentes.
  // =========================================================================
  {
    const career = createMockCareer('car_sn15', 'team_williams')
    const contract: SponsorContract = {
      id: 'SPON_MAIN_SN15',
      sponsorName: 'Williams Partner',
      type: 'MAIN',
      team_id: 'team_williams',
      career_id: career.id,
      season_year: 2026,
      status: 'ACTIVE',
      fixedPaymentUsd: 600_000,
      paymentFrequency: 'PER_RACE',
      startRound: 1,
      endRound: 24,
    }

    const state = createMockCareerState(career.id, 10_000_000, {
      sponsorContracts: [contract],
    })
    const adapter = new IsolatedSeasonTransitionAdapter('usr_sn_test')
    adapter.seedCareer(career)
    adapter.seedCareerState(state)

    const raceOutcome: RaceOutcomeForBonus = {
      eventId: 'evt_sn15',
      round: 1,
      teamId: 'team_williams',
      driverResults: [
        { driverId: 'drv_1', teamId: 'team_williams', position: 8, status: 'FINISHED', points: 4 },
      ],
    }

    // Processa pagamento canônico
    const res1 = await processRaceSponsorRevenues({
      career,
      careerState: state,
      teamId: 'team_williams',
      round: 1,
      eventId: 'evt_sn15',
      raceOutcome,
      adapter,
    })

    // Reprocessa para verificar idempotência
    const stateAfter = (await adapter.getCareerState(career.id))!
    const res2 = await processRaceSponsorRevenues({
      career,
      careerState: stateAfter,
      teamId: 'team_williams',
      round: 1,
      eventId: 'evt_sn15',
      raceOutcome,
      adapter,
    })

    const passed = res1.totalIncomeUsd === 600_000 && res2.totalIncomeUsd === 0
    register(
      'SN-15',
      'FIN-SPONSOR continua processando pagamentos de corrida de forma perfeitamente idempotente',
      passed,
      passed
        ? 'APROVADO: GP 1 pagou exatamente US$ 600k e reprocessamento gerou US$ 0.'
        : `FALHA: res1=${res1.totalIncomeUsd}, res2=${res2.totalIncomeUsd}`,
      { res1Income: res1.totalIncomeUsd, res2Income: res2.totalIncomeUsd },
    )
  }

  // =========================================================================
  // SN-16: audit permanece dentro das faixas macro.
  // =========================================================================
  {
    const audit = economyAuditService.runGlobalEconomyAudit()
    const topTeamSponsor = audit.profiles.TOP_TEAM.sponsorAudit
    const midfieldSponsor = audit.profiles.MIDFIELD_TEAM.sponsorAudit
    const crisisSponsor = audit.profiles.CRISIS_TEAM.sponsorAudit

    // Auditoria discriminou campos novos sem distorcer o macro calibrado
    const hasAuditFields =
      topTeamSponsor.sponsorBaseValue !== undefined &&
      topTeamSponsor.negotiatedValue !== undefined &&
      topTeamSponsor.bonusPotential !== undefined

    const sharesBalanced =
      topTeamSponsor.sponsorShareOfRevenue < 65 &&
      midfieldSponsor.sponsorShareOfRevenue < 70 &&
      crisisSponsor.totalSponsorAnnual >= 18_000_000

    const passed = hasAuditFields && sharesBalanced
    register(
      'SN-16',
      'Auditoria econômica discrimina sponsorBaseValue/negotiatedValue e preserva equilíbrio macro',
      passed,
      passed
        ? `APROVADO: Ponta com ${topTeamSponsor.sponsorShareOfRevenue.toFixed(1)}% e Crise com US$ ${(crisisSponsor.totalSponsorAnnual / 1_000_000).toFixed(1)}M/ano.`
        : `FALHA: hasFields=${hasAuditFields}, sharesBalanced=${sharesBalanced}`,
      {
        topShare: topTeamSponsor.sponsorShareOfRevenue,
        crisisTotal: crisisSponsor.totalSponsorAnnual,
      },
    )
  }

  const checksPassed = scenarios.filter((s) => s.passed).length
  const totalChecks = scenarios.length

  return {
    suiteName: 'NEGOTIATION-SPONSOR-01 Test Suite (SN-01..SN-16)',
    version: 'v0.0.272',
    timestamp: new Date().toISOString(),
    passed: checksPassed === totalChecks,
    checksPassed,
    totalChecks,
    scenarios,
  }
}
