/**
 * src/services/sponsorNegotiationService.ts
 * APEX GP Manager 2.0 — NEGOTIATION-SPONSOR-01
 *
 * Módulo canônico de negociação de patrocinadores.
 * Regras e Diretrizes:
 * 1. Opera DENTRO das faixas já definidas em SPONSORSHIP_ECONOMY_CONFIG (REC-03).
 * 2. Suporta Patrocinador Principal (MAIN) e Secundários (SECONDARY).
 * 3. Propostas divididas em espectro real de risco x retorno (Conservador, Balanceado, Agressivo).
 * 4. Contratos de 1, 2 ou 3 temporadas:
 *    - 1 temporada: flexibilidade máxima, valor anual nominal ligeiramente superior (+5%).
 *    - 2 temporadas: estabilidade padrão (valor baseline do tier).
 *    - 3 temporadas: alta previsibilidade plurianual, valor anual com desconto de segurança (-6%).
 * 5. Metas canônicas reutilizadas do FIN-SPONSOR-01 (POINTS, Q3, TOP_10, PODIUM, VICTORY, POLE_POSITION, CHAMPIONSHIP_MIN_POS).
 * 6. Contrapropostas limitadas a no máximo 4 rodadas (padrão driverNegotiationEngine).
 * 7. Decisão determinística de contraproposta: ACCEPTED / COUNTER / REJECTED.
 * 8. Limite estrito de mercado: nenhuma negociação ultrapassa a faixa máxima do tier.
 * 9. Exclusividade: 1 patrocinador principal ativo; se assinar outro, começa no próximo ano/término do atual.
 * 10. Limite de secundários: máximo de 3 ou 4 ativos simultâneos.
 * 11. Recibo de assinatura idempotente: "SPONSOR_CONTRACT_ACCEPTED_{careerId}_{proposalId}".
 * 12. Persistência em contracts_ledger.sponsorProposals (sobrevive a reload sem regenerar propostas abertas).
 * 13. Expiração de propostas: propostas têm validade por rodada/data.
 * 14. Seleção de IA integrada com aiSolvencyService.
 */

import { CareerRecord, CareerStateRecord, ContractsLedger } from '@/services/career'
import {
  SPONSORSHIP_ECONOMY_CONFIG,
  resolveSponsorshipTier,
  getSponsorshipTierConfig,
  type SponsorshipTierId,
} from '@/config/sponsorshipEconomyConfig'
import {
  SponsorContract,
  SponsorContractType,
  PaymentFrequency,
  PerformanceBonusObjective,
  PerformanceBonusType,
  FinancialAdapter,
  getDefaultFinancialAdapter,
  getTeamSponsorContracts,
} from '@/services/sponsorRevenueService'
import { AiFinancialStatus } from '@/services/aiSolvencyService'

export type ProposalRiskProfile = 'CONSERVATIVE' | 'BALANCED' | 'AGGRESSIVE'
export type SponsorProposalStatus = 'OPEN' | 'ACCEPTED' | 'REJECTED' | 'EXPIRED'
export type NegotiationResponse = 'ACCEPTED' | 'COUNTER' | 'REJECTED'

export interface SponsorProposalRoundHistory {
  round: number
  fixedValueAnnual: number
  durationYears: number
  primaryBonusReward: number
  requestedBy: 'PLAYER' | 'SPONSOR'
  response?: NegotiationResponse
  message: string
}

export interface SponsorProposal {
  id: string
  careerId: string
  teamId: string
  sponsorId: string
  sponsorName: string
  sponsorType: SponsorContractType
  riskProfile: ProposalRiskProfile
  status: SponsorProposalStatus
  fixedValueAnnual: number
  durationYears: number // 1, 2 ou 3
  paymentFrequency: PaymentFrequency
  performanceTargets: string[]
  bonuses: PerformanceBonusObjective[]
  expiryRound: number
  targetSeasonYear: number
  negotiationRound: number
  maxNegotiationRounds: number
  negotiationHistory: SponsorProposalRoundHistory[]
  isRenewal?: boolean
  replacesContractId?: string
  tierId: SponsorshipTierId
  baseValueTier: number
}

export const MAX_SPONSOR_NEGOTIATION_ROUNDS = 4
export const MAX_ACTIVE_SECONDARY_SPONSORS = 3

// Nomes temáticos de patrocinadores canônicos para variedade do mercado
const SPONSOR_NAMES_CATALOG: Record<SponsorContractType, string[]> = {
  MAIN: [
    'Apex Telecom Global',
    'Aether Energy & Petroleum',
    'Vanguard Financial Group',
    'Titan Automotriz Internacional',
    'Hyperion Global Logistics',
    'Zenith Cloud Computing',
    'Chronos Prime Financial',
    'Quantum Data Systems',
  ],
  SECONDARY: [
    'Chronos Swiss Watches',
    'Quantum Cloud Technologies',
    'Volt Battery Solutions',
    'Nexus Microelectronics',
    'AeroDynamics Lab Pro',
    'CyberShield Security',
    'Apex Lubricants & Fuels',
    'Vector Precision Tools',
    'Vortex Audio Systems',
    'Solstice Carbon Optics',
  ],
}

/**
 * Calcula o multiplicador de duração plurianual:
 * 1 ano: +5% (maior risco de mercado para o patrocinador)
 * 2 anos: 1.0 (baseline)
 * 3 anos: -6% (previsibilidade orçamentária e estabilidade garantida)
 */
export function getDurationMultiplier(durationYears: number): number {
  if (durationYears === 1) return 1.05
  if (durationYears === 3) return 0.94
  return 1.0
}

/**
 * Gera as propostas de patrocínio abertas para a equipe com base em tier e performance.
 * Gera de 2 a 4 propostas para o Patrocinador Principal e de 3 a 6 para Secundários.
 */
export function generateSponsorProposals(params: {
  careerId: string
  teamId: string
  currentYear: number
  currentRound: number
  tierId?: SponsorshipTierId
  teamPosition?: number
  annualBudget?: number
  isRenewal?: boolean
  existingContractId?: string
  roundsCount?: number
}): SponsorProposal[] {
  const {
    careerId,
    teamId,
    currentYear,
    currentRound,
    tierId: explicitTier,
    teamPosition,
    annualBudget,
    isRenewal = false,
    existingContractId,
    roundsCount = 24,
  } = params

  const tier =
    explicitTier ||
    resolveSponsorshipTier({
      teamId,
      position: teamPosition,
      annualBudget,
    })

  const tierCfg = getSponsorshipTierConfig(tier)
  const bonusCfg = SPONSORSHIP_ECONOMY_CONFIG.bonuses

  const mainBaseline = tierCfg.mainSponsorAnnualRange.baseline
  const mainMin = tierCfg.mainSponsorAnnualRange.min
  const mainMax = tierCfg.mainSponsorAnnualRange.max

  const sec1Baseline = tierCfg.secondary1AnnualRange.baseline
  const sec1Min = tierCfg.secondary1AnnualRange.min
  const sec1Max = tierCfg.secondary1AnnualRange.max

  const sec2Baseline = tierCfg.secondary2AnnualRange.baseline
  const sec2Min = tierCfg.secondary2AnnualRange.min
  const sec2Max = tierCfg.secondary2AnnualRange.max

  const proposals: SponsorProposal[] = []
  const expiryRound = currentRound + 6 // validade de 6 etapas

  // 1. PROPOSTAS PARA PATROCINADOR PRINCIPAL (3 opções espectro real: Conservadora, Balanceada, Agressiva)
  // Oferta A (Conservadora): Fixo seguro (ligeiramente menor), metas fáceis (Top 10 / Pontos), bônus moderado, duração 2-3 anos
  const mainConservativeAnnual = Math.round(
    ((mainMin + mainBaseline) / 2) * getDurationMultiplier(3),
  )
  proposals.push({
    id: `PROP_MAIN_CONS_${careerId}_${teamId}_${currentYear}_${currentRound}`,
    careerId,
    teamId,
    sponsorId: 'SPON_CORP_CONS_MAIN',
    sponsorName: SPONSOR_NAMES_CATALOG.MAIN[0],
    sponsorType: 'MAIN',
    riskProfile: 'CONSERVATIVE',
    status: 'OPEN',
    fixedValueAnnual: mainConservativeAnnual,
    durationYears: 3,
    paymentFrequency: 'PER_RACE',
    performanceTargets: ['Pontuar regularmente em corrida', 'Terminar corridas no Top 10'],
    bonuses: [
      {
        type: 'POINTS',
        description: 'Pontos marcados no GP',
        rewardUsd: Math.round(bonusCfg.pointsRewardUsd * 0.9),
      },
      {
        type: 'TOP_10',
        description: 'Chegada no Top 10',
        rewardUsd: Math.round(bonusCfg.top10RewardUsd * 0.9),
      },
    ],
    expiryRound,
    targetSeasonYear: currentYear,
    negotiationRound: 1,
    maxNegotiationRounds: MAX_SPONSOR_NEGOTIATION_ROUNDS,
    negotiationHistory: [],
    isRenewal,
    replacesContractId: existingContractId,
    tierId: tier,
    baseValueTier: mainBaseline,
  })

  // Oferta B (Balanceada): Fixo calibrado no baseline, metas equilibradas (Pontos, Q3, Top 10), bônus padrão, duração 2 anos
  const mainBalancedAnnual = Math.round(mainBaseline * getDurationMultiplier(2))
  proposals.push({
    id: `PROP_MAIN_BAL_${careerId}_${teamId}_${currentYear}_${currentRound}`,
    careerId,
    teamId,
    sponsorId: 'SPON_CORP_BAL_MAIN',
    sponsorName: SPONSOR_NAMES_CATALOG.MAIN[1],
    sponsorType: 'MAIN',
    riskProfile: 'BALANCED',
    status: 'OPEN',
    fixedValueAnnual: mainBalancedAnnual,
    durationYears: 2,
    paymentFrequency: 'PER_RACE',
    performanceTargets: ['Pontuar regularmente', 'Classificar no Q3', 'Top 10 frequente'],
    bonuses: [
      {
        type: 'POINTS',
        description: 'Pontos marcados no GP',
        rewardUsd: bonusCfg.pointsRewardUsd,
      },
      {
        type: 'Q3',
        description: 'Presença no Q3',
        rewardUsd: bonusCfg.q3RewardUsd,
      },
      {
        type: 'TOP_10',
        description: 'Top 10 no GP',
        rewardUsd: bonusCfg.top10RewardUsd,
      },
      {
        type: 'PODIUM',
        description: 'Pódio no GP (P1, P2 ou P3)',
        rewardUsd: bonusCfg.podiumRewardUsd,
      },
    ],
    expiryRound,
    targetSeasonYear: currentYear,
    negotiationRound: 1,
    maxNegotiationRounds: MAX_SPONSOR_NEGOTIATION_ROUNDS,
    negotiationHistory: [],
    isRenewal,
    replacesContractId: existingContractId,
    tierId: tier,
    baseValueTier: mainBaseline,
  })

  // Oferta C (Agressiva): Fixo mais alto (próximo ao max), metas ambiciosas (Pódios, Vitórias, Pole), bônus altos, 1 temporada
  const mainAggressiveAnnual = Math.round(mainMax * getDurationMultiplier(1))
  proposals.push({
    id: `PROP_MAIN_AGG_${careerId}_${teamId}_${currentYear}_${currentRound}`,
    careerId,
    teamId,
    sponsorId: 'SPON_CORP_AGG_MAIN',
    sponsorName: SPONSOR_NAMES_CATALOG.MAIN[2],
    sponsorType: 'MAIN',
    riskProfile: 'AGGRESSIVE',
    status: 'OPEN',
    fixedValueAnnual: mainAggressiveAnnual,
    durationYears: 1,
    paymentFrequency: 'PER_RACE',
    performanceTargets: ['Lutar por pódios', 'Vitórias e Pole Positions', 'Chegar ao Q3'],
    bonuses: [
      {
        type: 'Q3',
        description: 'Chegar ao Q3',
        rewardUsd: Math.round(bonusCfg.q3RewardUsd * 1.25),
      },
      {
        type: 'PODIUM',
        description: 'Pódio no GP (P1-P3)',
        rewardUsd: Math.round(bonusCfg.podiumRewardUsd * 1.3),
      },
      {
        type: 'VICTORY',
        description: 'Vitória no GP',
        rewardUsd: Math.round(bonusCfg.victoryRewardUsd * 1.25),
      },
      {
        type: 'POLE_POSITION',
        description: 'Pole Position',
        rewardUsd: Math.round(bonusCfg.poleRewardUsd * 1.25),
      },
    ],
    expiryRound,
    targetSeasonYear: currentYear,
    negotiationRound: 1,
    maxNegotiationRounds: MAX_SPONSOR_NEGOTIATION_ROUNDS,
    negotiationHistory: [],
    isRenewal,
    replacesContractId: existingContractId,
    tierId: tier,
    baseValueTier: mainBaseline,
  })

  // 2. PROPOSTAS PARA PATROCINADORES SECUNDÁRIOS (4 opções diversificadas)
  // Secundário 1A (Conservador - Mensal, 2 anos)
  proposals.push({
    id: `PROP_SEC_1_CONS_${careerId}_${teamId}_${currentYear}_${currentRound}`,
    careerId,
    teamId,
    sponsorId: 'SPON_CORP_SEC_1',
    sponsorName: SPONSOR_NAMES_CATALOG.SECONDARY[0],
    sponsorType: 'SECONDARY',
    riskProfile: 'CONSERVATIVE',
    status: 'OPEN',
    fixedValueAnnual: Math.round(sec2Baseline * getDurationMultiplier(2)),
    durationYears: 2,
    paymentFrequency: 'MONTHLY',
    performanceTargets: ['Presença institucional contínua'],
    bonuses: [],
    expiryRound,
    targetSeasonYear: currentYear,
    negotiationRound: 1,
    maxNegotiationRounds: MAX_SPONSOR_NEGOTIATION_ROUNDS,
    negotiationHistory: [],
    tierId: tier,
    baseValueTier: sec2Baseline,
  })

  // Secundário 2A (Balanceado - Por corrida, 1 ano)
  proposals.push({
    id: `PROP_SEC_2_BAL_${careerId}_${teamId}_${currentYear}_${currentRound}`,
    careerId,
    teamId,
    sponsorId: 'SPON_CORP_SEC_2',
    sponsorName: SPONSOR_NAMES_CATALOG.SECONDARY[1],
    sponsorType: 'SECONDARY',
    riskProfile: 'BALANCED',
    status: 'OPEN',
    fixedValueAnnual: Math.round(sec1Baseline * getDurationMultiplier(1)),
    durationYears: 1,
    paymentFrequency: 'PER_RACE',
    performanceTargets: ['Visibilidade em corrida e Top 10'],
    bonuses: [
      {
        type: 'TOP_10',
        description: 'Top 10 no GP',
        rewardUsd: Math.round(bonusCfg.top10RewardUsd * 0.7),
      },
    ],
    expiryRound,
    targetSeasonYear: currentYear,
    negotiationRound: 1,
    maxNegotiationRounds: MAX_SPONSOR_NEGOTIATION_ROUNDS,
    negotiationHistory: [],
    tierId: tier,
    baseValueTier: sec1Baseline,
  })

  // Secundário 3A (Agressivo - Por corrida, metas Q3 e Pódio, 1 ano)
  proposals.push({
    id: `PROP_SEC_3_AGG_${careerId}_${teamId}_${currentYear}_${currentRound}`,
    careerId,
    teamId,
    sponsorId: 'SPON_CORP_SEC_3',
    sponsorName: SPONSOR_NAMES_CATALOG.SECONDARY[2],
    sponsorType: 'SECONDARY',
    riskProfile: 'AGGRESSIVE',
    status: 'OPEN',
    fixedValueAnnual: Math.round(sec1Max * getDurationMultiplier(1)),
    durationYears: 1,
    paymentFrequency: 'PER_RACE',
    performanceTargets: ['Q3 e pódios em destaque'],
    bonuses: [
      {
        type: 'Q3',
        description: 'Presença no Q3',
        rewardUsd: Math.round(bonusCfg.q3RewardUsd * 1.1),
      },
      {
        type: 'PODIUM',
        description: 'Pódio em GP',
        rewardUsd: Math.round(bonusCfg.podiumRewardUsd * 1.15),
      },
    ],
    expiryRound,
    targetSeasonYear: currentYear,
    negotiationRound: 1,
    maxNegotiationRounds: MAX_SPONSOR_NEGOTIATION_ROUNDS,
    negotiationHistory: [],
    tierId: tier,
    baseValueTier: sec1Baseline,
  })

  // Secundário 4A (Estabilidade de longo prazo - 3 anos)
  proposals.push({
    id: `PROP_SEC_4_LONG_${careerId}_${teamId}_${currentYear}_${currentRound}`,
    careerId,
    teamId,
    sponsorId: 'SPON_CORP_SEC_4',
    sponsorName: SPONSOR_NAMES_CATALOG.SECONDARY[3],
    sponsorType: 'SECONDARY',
    riskProfile: 'CONSERVATIVE',
    status: 'OPEN',
    fixedValueAnnual: Math.round(((sec1Baseline + sec2Baseline) / 2) * getDurationMultiplier(3)),
    durationYears: 3,
    paymentFrequency: 'MONTHLY',
    performanceTargets: ['Parceria técnica e institucional'],
    bonuses: [
      {
        type: 'POINTS',
        description: 'Pontos marcados no GP',
        rewardUsd: Math.round(bonusCfg.pointsRewardUsd * 0.75),
      },
    ],
    expiryRound,
    targetSeasonYear: currentYear,
    negotiationRound: 1,
    maxNegotiationRounds: MAX_SPONSOR_NEGOTIATION_ROUNDS,
    negotiationHistory: [],
    tierId: tier,
    baseValueTier: (sec1Baseline + sec2Baseline) / 2,
  })

  return proposals
}

/**
 * Garante ou recupera as propostas ativas da equipe no contracts_ledger sem regenerar a cada reload
 */
export function getOrInitializeSponsorProposals(params: {
  careerState: CareerStateRecord
  teamId: string
  currentYear: number
  currentRound: number
  teamPosition?: number
  annualBudget?: number
}): { updatedState: CareerStateRecord; proposals: SponsorProposal[] } {
  const { careerState, teamId, currentYear, currentRound, teamPosition, annualBudget } = params
  const ledger = (careerState.contracts_ledger || {}) as ContractsLedger & {
    sponsorProposals?: SponsorProposal[]
  }

  const existing = ledger.sponsorProposals || []
  const teamProposals = existing.filter((p) => p.teamId === teamId)

  // Se já existem propostas para esta equipe, apenas atualiza status de expiração conforme round
  if (teamProposals.length > 0) {
    const updatedTeamProposals = teamProposals.map((p) => {
      if (p.status === 'OPEN' && currentRound > p.expiryRound) {
        return { ...p, status: 'EXPIRED' as SponsorProposalStatus }
      }
      return p
    })

    const otherProposals = existing.filter((p) => p.teamId !== teamId)
    const newAll = [...otherProposals, ...updatedTeamProposals]
    const updatedState: CareerStateRecord = {
      ...careerState,
      contracts_ledger: {
        ...ledger,
        sponsorProposals: newAll,
      },
    }

    return { updatedState, proposals: updatedTeamProposals }
  }

  // Gera novas propostas canônicas se não existirem no ledger
  const generated = generateSponsorProposals({
    careerId: careerState.career_id,
    teamId,
    currentYear,
    currentRound,
    teamPosition,
    annualBudget,
  })

  const newAll = [...existing, ...generated]
  const updatedState: CareerStateRecord = {
    ...careerState,
    contracts_ledger: {
      ...ledger,
      sponsorProposals: newAll,
    },
  }

  return { updatedState, proposals: generated }
}

export interface CounterProposalInput {
  proposalId: string
  requestedFixedAnnual: number
  requestedDurationYears: number
  requestedPrimaryBonusReward?: number
  careerState: CareerStateRecord
  currentRound: number
}

export interface CounterProposalResult {
  updatedProposal: SponsorProposal
  response: NegotiationResponse
  message: string
  counterOffer?: {
    fixedAnnual: number
    durationYears: number
    primaryBonusReward?: number
  }
}

/**
 * Avalia de forma determinística uma contraproposta submetida pelo jogador.
 * Respeita teto econômico do tier, risco, duração e limite de 4 rodadas.
 */
export function evaluateSponsorCounterProposal(
  params: CounterProposalInput,
): CounterProposalResult {
  const {
    proposalId,
    requestedFixedAnnual,
    requestedDurationYears,
    requestedPrimaryBonusReward,
    careerState,
    currentRound,
  } = params

  const ledger = (careerState.contracts_ledger || {}) as ContractsLedger & {
    sponsorProposals?: SponsorProposal[]
  }
  const existingProposals = ledger.sponsorProposals || []
  const proposal = existingProposals.find((p) => p.id === proposalId)

  if (!proposal) {
    throw new Error(`Proposta com ID ${proposalId} não encontrada.`)
  }

  // Verificação de expiração ou status não aberto
  if (proposal.status !== 'OPEN') {
    return {
      updatedProposal: proposal,
      response: 'REJECTED',
      message: `A proposta encontra-se ${proposal.status} e não permite novas contrapropostas.`,
    }
  }

  if (currentRound > proposal.expiryRound) {
    const expiredProposal: SponsorProposal = { ...proposal, status: 'EXPIRED' }
    return {
      updatedProposal: expiredProposal,
      response: 'REJECTED',
      message: 'A proposta comercial expirou devido ao prazo regulamentar.',
    }
  }

  // Verificação do limite de rodadas (máximo 4 rodadas)
  if (proposal.negotiationRound >= MAX_SPONSOR_NEGOTIATION_ROUNDS) {
    const terminatedProposal: SponsorProposal = {
      ...proposal,
      status: 'REJECTED',
    }
    return {
      updatedProposal: terminatedProposal,
      response: 'REJECTED',
      message: `Limite de ${MAX_SPONSOR_NEGOTIATION_ROUNDS} rodadas atingido. O patrocinador encerrou as negociações sem acordo.`,
    }
  }

  const tierCfg = getSponsorshipTierConfig(proposal.tierId)
  const isMain = proposal.sponsorType === 'MAIN'
  const range = isMain ? tierCfg.mainSponsorAnnualRange : tierCfg.secondary1AnnualRange

  // Limite estrito de mercado: nenhuma oferta pode exceder +12% do teto máximo do tier
  const absoluteMarketCap = range.max * 1.12
  const requestedCapRatio = requestedFixedAnnual / proposal.fixedValueAnnual

  const history = [...proposal.negotiationHistory]

  // Adiciona a rodada do jogador ao histórico
  history.push({
    round: proposal.negotiationRound,
    fixedValueAnnual: requestedFixedAnnual,
    durationYears: requestedDurationYears,
    primaryBonusReward: requestedPrimaryBonusReward || 0,
    requestedBy: 'PLAYER',
    message: `Jogador solicitou US$ ${(requestedFixedAnnual / 1_000_000).toFixed(2)}M/ano por ${requestedDurationYears} ano(s).`,
  })

  // 1. Proposta absurda (> absoluteMarketCap ou aumento > 30% em relação ao valor da oferta inicial)
  if (requestedFixedAnnual > absoluteMarketCap || requestedCapRatio > 1.35) {
    const rejectedProposal: SponsorProposal = {
      ...proposal,
      status: 'REJECTED',
      negotiationRound: proposal.negotiationRound + 1,
      negotiationHistory: [
        ...history,
        {
          round: proposal.negotiationRound,
          fixedValueAnnual: requestedFixedAnnual,
          durationYears: requestedDurationYears,
          primaryBonusReward: requestedPrimaryBonusReward || 0,
          requestedBy: 'SPONSOR',
          response: 'REJECTED',
          message: `Contraproposta irrealista e fora dos limites orçamentários do setor (${proposal.sponsorName} recusou e encerrou as tratativas).`,
        },
      ],
    }
    return {
      updatedProposal: rejectedProposal,
      response: 'REJECTED',
      message: `A proposta de US$ ${(requestedFixedAnnual / 1_000_000).toFixed(2)}M foi considerada inaceitável por ${proposal.sponsorName}. Negociação encerrada.`,
    }
  }

  // 2. Proposta aceitável imediatamente (aumento <= 4% sobre a última oferta do patrocinador e dentro da margem)
  const isAcceptableDirectly =
    requestedFixedAnnual <= range.max && requestedFixedAnnual <= proposal.fixedValueAnnual * 1.05

  if (isAcceptableDirectly) {
    const acceptedProposal: SponsorProposal = {
      ...proposal,
      fixedValueAnnual: requestedFixedAnnual,
      durationYears: requestedDurationYears,
      negotiationRound: proposal.negotiationRound + 1,
      negotiationHistory: [
        ...history,
        {
          round: proposal.negotiationRound,
          fixedValueAnnual: requestedFixedAnnual,
          durationYears: requestedDurationYears,
          primaryBonusReward: requestedPrimaryBonusReward || 0,
          requestedBy: 'SPONSOR',
          response: 'ACCEPTED',
          message: `${proposal.sponsorName} aceitou as condições propostas pela equipe.`,
        },
      ],
    }
    return {
      updatedProposal: acceptedProposal,
      response: 'ACCEPTED',
      message: `${proposal.sponsorName} aceitou sua contraproposta de US$ ${(requestedFixedAnnual / 1_000_000).toFixed(2)}M/ano!`,
    }
  }

  // 3. Patrocinador contrapropõe (ponto médio de concessão)
  const concessionStep = 0.5 // aproximação de 50% entre o valor atual e o pedido
  const counterFixed = Math.round(
    Math.min(
      range.max,
      proposal.fixedValueAnnual +
        (requestedFixedAnnual - proposal.fixedValueAnnual) * concessionStep,
    ),
  )

  const nextRound = proposal.negotiationRound + 1
  const counterProposal: SponsorProposal = {
    ...proposal,
    fixedValueAnnual: counterFixed,
    durationYears: requestedDurationYears,
    negotiationRound: nextRound,
    negotiationHistory: [
      ...history,
      {
        round: proposal.negotiationRound,
        fixedValueAnnual: counterFixed,
        durationYears: requestedDurationYears,
        primaryBonusReward: requestedPrimaryBonusReward || 0,
        requestedBy: 'SPONSOR',
        response: 'COUNTER',
        message: `${proposal.sponsorName} apresentou contraoferta de US$ ${(counterFixed / 1_000_000).toFixed(2)}M/ano.`,
      },
    ],
  }

  return {
    updatedProposal: counterProposal,
    response: 'COUNTER',
    message: `${proposal.sponsorName} contrapropôs US$ ${(counterFixed / 1_000_000).toFixed(2)}M/ano para fechar o acordo.`,
    counterOffer: {
      fixedAnnual: counterFixed,
      durationYears: requestedDurationYears,
      primaryBonusReward: requestedPrimaryBonusReward,
    },
  }
}

export interface AcceptSponsorProposalParams {
  career: CareerRecord
  careerState: CareerStateRecord
  proposalId: string
  adapter?: FinancialAdapter
}

export interface AcceptSponsorProposalResult {
  updatedState: CareerStateRecord
  acceptedProposal: SponsorProposal
  newContract: SponsorContract
  idempotencyReceiptKey: string
  idempotentReplayed: boolean
  message: string
}

/**
 * Assina e formaliza a proposta de patrocínio no contracts_ledger.
 * Preserva estrita idempotência com recibo "SPONSOR_CONTRACT_ACCEPTED_{careerId}_{proposalId}".
 * Exclusividade do Principal: 1 ativo simultâneo.
 * Secundários: respeita limite de no máximo 3 ou 4 ativos.
 * Nenhum pagamento integral imediato é depositado (fluxo segue FIN-SPONSOR-01 via sponsorRevenueService).
 */
export async function acceptSponsorProposal(
  params: AcceptSponsorProposalParams,
): Promise<AcceptSponsorProposalResult> {
  const { career, careerState, proposalId } = params
  const adapter = params.adapter || getDefaultFinancialAdapter()

  const ledger = (careerState.contracts_ledger || {}) as ContractsLedger & {
    sponsorContracts?: SponsorContract[]
    sponsorProposals?: SponsorProposal[]
  }

  const proposals = ledger.sponsorProposals || []
  const proposal = proposals.find((p) => p.id === proposalId)

  if (!proposal) {
    throw new Error(`Proposta ${proposalId} não encontrada no contracts_ledger.`)
  }

  if (proposal.status === 'EXPIRED') {
    throw new Error('Proposta expirada não pode ser aceita.')
  }

  const idempotencyKey = `SPONSOR_CONTRACT_ACCEPTED_${career.id}_${proposal.id}`

  // 1. Executa operação no ledger com verificação de idempotência (duplo clique / replay protegido)
  const finOp = await adapter.executeFinancialOperation({
    careerId: career.id,
    idempotencyKey,
    actionType: 'SPONSOR_CONTRACT_FORMALIZED',
    cost: 0,
    income: 0, // Não injeta dinheiro mágico adiantado
    countsAgainstCostCap: false,
    description: `Formalização contratual — Patrocinador ${proposal.sponsorName} (${proposal.sponsorType})`,
    metadata: {
      proposalId: proposal.id,
      sponsorName: proposal.sponsorName,
      type: proposal.sponsorType,
      fixedValueAnnual: proposal.fixedValueAnnual,
      durationYears: proposal.durationYears,
      frequency: proposal.paymentFrequency,
    },
  })

  // Se já foi executado e processado anteriormente (duplo clique / idempotência)
  if (finOp.idempotentReplayed) {
    const existingContracts = ledger.sponsorContracts || []
    const existingContract = existingContracts.find((c) => c.id.includes(proposal.id))
    return {
      updatedState: careerState,
      acceptedProposal: proposal,
      newContract: existingContract || ({} as SponsorContract),
      idempotencyReceiptKey: idempotencyKey,
      idempotentReplayed: true,
      message: 'Contrato já formalizado anteriormente (ação idempotente).',
    }
  }

  const existingContracts = ledger.sponsorContracts || []
  const teamContracts = existingContracts.filter((c) => c.team_id === proposal.teamId)

  // 2. Regras de Exclusividade e Limites
  if (proposal.sponsorType === 'MAIN') {
    const activeMain = teamContracts.find(
      (c) =>
        c.type === 'MAIN' && c.status === 'ACTIVE' && c.season_year === proposal.targetSeasonYear,
    )
    if (activeMain && !proposal.isRenewal) {
      // Exclusividade do Principal: encerra ou marca anterior como substituído
      activeMain.status = 'TERMINATED'
    }
  } else {
    // Patrocinadores secundários: limite de no máximo MAX_ACTIVE_SECONDARY_SPONSORS ativos simultâneos
    const activeSecondaries = teamContracts.filter(
      (c) => c.type === 'SECONDARY' && c.status === 'ACTIVE',
    )
    if (activeSecondaries.length >= MAX_ACTIVE_SECONDARY_SPONSORS) {
      throw new Error(
        `Limite máximo de ${MAX_ACTIVE_SECONDARY_SPONSORS} patrocinadores secundários simultâneos já atingido.`,
      )
    }
  }

  // 3. Criação do contrato no modelo canônico do FIN-SPONSOR-01
  const roundsCount = 24
  const fixedPerPeriod =
    proposal.paymentFrequency === 'PER_RACE'
      ? Math.round(proposal.fixedValueAnnual / roundsCount)
      : proposal.paymentFrequency === 'MONTHLY'
        ? Math.round(proposal.fixedValueAnnual / 12)
        : proposal.fixedValueAnnual

  const newContract: SponsorContract = {
    id: `SPON_${proposal.sponsorType}_${career.id}_${proposal.teamId}_${proposal.targetSeasonYear}_${proposal.id}`,
    sponsorName: proposal.sponsorName,
    type: proposal.sponsorType,
    team_id: proposal.teamId,
    career_id: career.id,
    season_year: proposal.targetSeasonYear,
    startRound: 1,
    endRound: roundsCount,
    startMonth: 1,
    endMonth: 12,
    status: 'ACTIVE',
    fixedPaymentUsd: fixedPerPeriod,
    paymentFrequency: proposal.paymentFrequency,
    objectives: proposal.performanceTargets,
    bonuses: proposal.bonuses,
  }

  // 4. Atualização de status da proposta e invalidação de propostas concorrentes diretas
  const updatedProposals = proposals.map((p) => {
    if (p.id === proposal.id) {
      return { ...p, status: 'ACCEPTED' as SponsorProposalStatus }
    }
    // Invalida outras propostas concorrentes do mesmo tipo para o mesmo ano
    if (
      p.teamId === proposal.teamId &&
      p.sponsorType === proposal.sponsorType &&
      p.targetSeasonYear === proposal.targetSeasonYear &&
      p.status === 'OPEN'
    ) {
      return { ...p, status: 'REJECTED' as SponsorProposalStatus }
    }
    return p
  })

  const updatedContracts = [...existingContracts, newContract]

  const updatedLedger: ContractsLedger = {
    ...ledger,
    sponsorContracts: updatedContracts,
    sponsorProposals: updatedProposals,
  }

  const updatedState: CareerStateRecord = {
    ...careerState,
    contracts_ledger: updatedLedger,
  }

  if (adapter.updateCareerState) {
    await adapter.updateCareerState(careerState.id || career.id, {
      contracts_ledger: updatedLedger,
    })
  }

  return {
    updatedState,
    acceptedProposal: { ...proposal, status: 'ACCEPTED' },
    newContract,
    idempotencyReceiptKey: idempotencyKey,
    idempotentReplayed: false,
    message: `Contrato assinado com ${proposal.sponsorName} com sucesso!`,
  }
}

/**
 * Lógica da IA para selecionar propostas de patrocínio com base no estado financeiro (aiSolvencyService).
 * - HEALTHY: busca melhor retorno balanceado / bônus moderados.
 * - WATCH: prioriza previsibilidade e contratos de maior duração.
 * - DISTRESSED / RECOVERY: prioriza valor fixo garantido e metas de baixo risco (CONSERVATIVE).
 * - FAILED / ADMINISTRATION: recusa propostas agressivas especulativas; prioriza fixo e segurança total.
 */
export function selectBestProposalForAi(
  proposals: SponsorProposal[],
  aiStatus: AiFinancialStatus = 'HEALTHY',
): SponsorProposal | null {
  const openProposals = proposals.filter((p) => p.status === 'OPEN')
  if (openProposals.length === 0) return null

  // 1. Em crise severa ou sob intervenção (DISTRESSED / RECOVERY / FAILED / INSOLVENT)
  if (
    aiStatus === 'DISTRESSED' ||
    aiStatus === 'RECOVERY' ||
    aiStatus === 'FAILED' ||
    aiStatus === 'INSOLVENT'
  ) {
    // Escolhe estritamente propostas conservadoras com maior fixo garantido e metas fáceis
    const conservative = openProposals.filter((p) => p.riskProfile === 'CONSERVATIVE')
    if (conservative.length > 0) {
      // Ordena por maior fixo garantido
      return conservative.sort((a, b) => b.fixedValueAnnual - a.fixedValueAnnual)[0]
    }
    // Fallback: proposta com menor risco disponível
    return openProposals.sort((a, b) => b.fixedValueAnnual - a.fixedValueAnnual)[0]
  }

  // 2. Em observação (WATCH)
  if (aiStatus === 'WATCH') {
    // Prioriza previsibilidade: contratos mais longos (3 ou 2 anos) e perfil balanceado/conservador
    return openProposals.sort((a, b) => {
      if (b.durationYears !== a.durationYears) {
        return b.durationYears - a.durationYears
      }
      return b.fixedValueAnnual - a.fixedValueAnnual
    })[0]
  }

  // 3. Saudável (HEALTHY)
  // Busca o melhor equilíbrio entre fixo e potencial de bônus (BALANCED ou AGGRESSIVE)
  return openProposals.sort((a, b) => {
    const aTotalBonus = a.bonuses.reduce((acc, curr) => acc + curr.rewardUsd, 0)
    const bTotalBonus = b.bonuses.reduce((acc, curr) => acc + curr.rewardUsd, 0)
    const scoreA = a.fixedValueAnnual + aTotalBonus * 0.4
    const scoreB = b.fixedValueAnnual + bTotalBonus * 0.4
    return scoreB - scoreA
  })[0]
}
