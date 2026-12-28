/**
 * src/services/sponsorNegotiationService.ts
 * APEX GP Manager 2.0 — NEGOTIATION-SPONSOR-01
 *
 * SPONSOR-SLOTS-01 (28/12/2026) — TODO LUGAR É CONTRATÁVEL, SE HOUVER OFERTA.
 *
 * PEDIDO DO DONO: "tenho que poder contratar patrocinios para todos os lugares
 * disponíveis se tiver oferta."
 *
 * O DEFEITO MEDIDO nesta carreira (28/12/2026):
 *   - `MAX_ACTIVE_SECONDARY_SPONSORS = 3` bloqueava o 4º secundário, com 24
 *     lugares desenhados na aba Identidade Comercial e vazios.
 *   - `acceptSponsorProposal` marcava REJECTED todas as outras ofertas do mesmo
 *     tipo: assinar um secundário matava os outros cinco da lista.
 *   - `getOrInitializeSponsorProposals` só gerava ofertas quando a equipe não
 *     tinha NENHUMA. Resultado medido: 3 contratos ativos, **0 propostas**, e o
 *     mercado travado para sempre — o jogador nunca mais conseguia contratar.
 *
 * O MODELO AGORA
 * ---------------
 *   - 25 lugares: 1 título (exclusivo) + 24 posições de patrocinador.
 *   - Cada contrato ocupa um slot; slot ocupado não recebe oferta.
 *   - Assinar um slot não invalida ofertas de outros slots.
 *   - O mercado se recompõe: assinou, o próximo lugar ganha oferta.
 *   - O valor de cada lugar reflete o peso da área (peito > asa > halo) aplicado
 *     sobre a faixa do tier — o teto econômico continua sendo o do tier.
 *
 * Regras mantidas do desenho original:
 *   1. Opera DENTRO das faixas de SPONSORSHIP_ECONOMY_CONFIG (REC-03).
 *   2. Propostas em espectro de risco x retorno (Conservador, Equilibrado, Agressivo).
 *   3. Contratos de 1, 2 ou 3 temporadas (1: +5%, 2: base, 3: -6%).
 *   4. Contrapropostas limitadas a 4 rodadas, decisão determinística.
 *   5. 1 patrocinador principal ativo (title) por equipe.
 *   6. Recibo de assinatura idempotente: SPONSOR_CONTRACT_ACCEPTED_{careerId}_{proposalId}.
 */

import pb from '@/lib/pocketbase/client'
import { CareerRecord, CareerStateRecord, ContractsLedger } from '@/services/career'
import {
  SPONSORSHIP_ECONOMY_CONFIG,
  resolveSponsorshipTier,
  getSponsorshipTierConfig,
  type SponsorshipTierId,
} from '@/config/sponsorshipEconomyConfig'
import {
  TITLE_SLOT_ID,
  SPONSOR_SLOTS,
  MAX_OPEN_OFFERS_PER_TEAM,
  availableSlots,
  type SponsorSlot,
} from '@/config/sponsorSlotsConfig'
import {
  SponsorContract,
  SponsorContractType,
  PaymentFrequency,
  PerformanceBonusObjective,
  PerformanceBonusType,
  FinancialAdapter,
  getDefaultFinancialAdapter,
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
  /** SPONSOR-SLOTS-01: lugar que esta oferta ocupa. */
  slot?: string
  /** Rótulo do lugar, para a tela. */
  slotLabel?: string
}

export const MAX_SPONSOR_NEGOTIATION_ROUNDS = 4

/**
 * SPONSOR-SLOTS-01: o limite de 3 secundários MORREU.
 *
 * Com 24 lugares no carro e no macacão, um teto de 3 deixava 21 superfícies
 * impossíveis de vender. O limite real agora é o número de lugares livres, que é
 * calculado por `availableSlots` a partir dos slots já ocupados.
 */
export const MAX_ACTIVE_SECONDARY_SPONSORS = SPONSOR_SLOTS.length

// Nomes temáticos de patrocinadores canônicos (determinístico: mesma ordem, mesma oferta)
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
    'Helios Solar Group',
    'Meridian Insurance',
    'Northwind Airlines',
    'Cobalt Industrial',
    'Pinnacle Fitness Group',
    'Argent Energy Drinks',
    'Sable Textiles',
    'Orion Semiconductors',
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

/** Slots já ocupados por contratos ativos de uma equipe. */
export function occupiedSlotsForTeam(
  contracts: SponsorContract[],
  teamId: string,
  seasonYear?: number,
): string[] {
  return contracts
    .filter(
      (c) =>
        c.team_id === teamId &&
        c.status === 'ACTIVE' &&
        (seasonYear === undefined || c.season_year === seasonYear),
    )
    .map((c) => {
      // SPONSOR-SLOTS-01: contrato antigo não tem `slot`, mas se for MAIN ocupa o
      // título. Sem isto a tela mostra "Título: Ocupado" e o mercado oferece o
      // título de novo — uma contradição visível na primeira tela.
      if (c.slot) return c.slot
      return c.type === 'MAIN' ? TITLE_SLOT_ID : ''
    })
    .filter(Boolean)
}

/**
 * Gera ofertas para os lugares LIVRES de uma equipe.
 *
 * A ordem é determinística: os lugares mais valiosos recebem oferta primeiro,
 * até o teto de `MAX_OPEN_OFFERS_PER_TEAM` ofertas simultâneas. Se o título está
 * livre, a primeira oferta é sempre para ele.
 */
export function generateSponsorProposals(params: {
  careerId: string
  teamId: string
  currentYear: number
  currentRound: number
  tierId?: SponsorshipTierId
  teamPosition?: number
  annualBudget?: number
  /** Slots já ocupados — nenhuma oferta é gerada para eles. */
  occupiedSlots?: string[]
  /** Quantas ofertas gerar (padrão MAX_OPEN_OFFERS_PER_TEAM). */
  limit?: number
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
    occupiedSlots = [],
    limit = MAX_OPEN_OFFERS_PER_TEAM,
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
  const sec1Baseline = tierCfg.secondary1AnnualRange.baseline
  const sec2Baseline = tierCfg.secondary2AnnualRange.baseline
  const sec1Max = tierCfg.secondary1AnnualRange.max

  const ocupados = new Set(occupiedSlots.filter(Boolean))
  const livres = availableSlots([...ocupados])
  const expiryRound = currentRound + 6

  // O título tem prioridade absoluta na fila.
  const tituloLivre = !ocupados.has(TITLE_SLOT_ID)
  const filaSecundarios = livres
    .filter((s) => s.category !== 'SUPPORT' || livres.length <= limit)
    .sort((a, b) => b.valueWeight - a.valueWeight)

  const propostas: SponsorProposal[] = []
  const baseId = `${careerId}_${teamId}_${currentYear}_${currentRound}`

  // ---------- TÍTULO (patrocinador principal) ----------
  if (tituloLivre) {
    const mainMin = tierCfg.mainSponsorAnnualRange.min
    const mainMax = tierCfg.mainSponsorAnnualRange.max

    // A (Conservadora): fixo seguro, metas fáceis, 3 anos
    propostas.push({
      id: `PROP_TITLE_CONS_${baseId}`,
      careerId,
      teamId,
      sponsorId: 'SPON_TITLE_CONS',
      sponsorName: SPONSOR_NAMES_CATALOG.MAIN[0],
      sponsorType: 'MAIN',
      riskProfile: 'CONSERVATIVE',
      status: 'OPEN',
      fixedValueAnnual: Math.round(((mainMin + mainBaseline) / 2) * getDurationMultiplier(3)),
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
      slot: TITLE_SLOT_ID,
      slotLabel: 'Patrocinador principal (title)',
    })

    // B (Equilibrada): baseline, metas equilibradas, 2 anos
    propostas.push({
      id: `PROP_TITLE_BAL_${baseId}`,
      careerId,
      teamId,
      sponsorId: 'SPON_TITLE_BAL',
      sponsorName: SPONSOR_NAMES_CATALOG.MAIN[1],
      sponsorType: 'MAIN',
      riskProfile: 'BALANCED',
      status: 'OPEN',
      fixedValueAnnual: Math.round(mainBaseline * getDurationMultiplier(2)),
      durationYears: 2,
      paymentFrequency: 'PER_RACE',
      performanceTargets: ['Pontuar regularmente', 'Classificar no Q3', 'Top 10 frequente'],
      bonuses: [
        {
          type: 'POINTS',
          description: 'Pontos marcados no GP',
          rewardUsd: bonusCfg.pointsRewardUsd,
        },
        { type: 'Q3', description: 'Presença no Q3', rewardUsd: bonusCfg.q3RewardUsd },
        { type: 'TOP_10', description: 'Top 10 no GP', rewardUsd: bonusCfg.top10RewardUsd },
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
      slot: TITLE_SLOT_ID,
      slotLabel: 'Patrocinador principal (title)',
    })

    // C (Agressiva): fixo no teto, metas ambiciosas, 1 ano
    propostas.push({
      id: `PROP_TITLE_AGG_${baseId}`,
      careerId,
      teamId,
      sponsorId: 'SPON_TITLE_AGG',
      sponsorName: SPONSOR_NAMES_CATALOG.MAIN[2],
      sponsorType: 'MAIN',
      riskProfile: 'AGGRESSIVE',
      status: 'OPEN',
      fixedValueAnnual: Math.round(mainMax * getDurationMultiplier(1)),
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
      slot: TITLE_SLOT_ID,
      slotLabel: 'Patrocinador principal (title)',
    })
  }

  // ---------- LUGARES SECUNDÁRIOS ----------
  // Cada lugar recebe UMA oferta. O valor sai do peso do lugar na faixa do tier.
  const vagasParaOferta = Math.max(0, limit - propostas.length)
  const slotsParaOfertar = filaSecundarios.slice(0, vagasParaOferta)

  slotsParaOfertar.forEach((slot, idx) => {
    // Faixa do secundário: o peso do lugar escolhe entre o piso do secundário 2
    // (áreas de apoio) e o teto do secundário 1 (áreas nobres).
    const peso = slot.valueWeight
    const anual = Math.round(
      (sec2Baseline + (peso / 1.25) * (sec1Max - sec2Baseline)) * getDurationMultiplier(2),
    )

    // Perfil de risco alterna por posição na fila, para o mercado não ser uniforme.
    const perfil: ProposalRiskProfile =
      idx % 3 === 0 ? 'CONSERVATIVE' : idx % 3 === 1 ? 'BALANCED' : 'AGGRESSIVE'

    const bonusSet: PerformanceBonusObjective[] =
      perfil === 'CONSERVATIVE'
        ? []
        : perfil === 'BALANCED'
          ? [
              {
                type: 'TOP_10',
                description: 'Top 10 no GP',
                rewardUsd: Math.round(bonusCfg.top10RewardUsd * peso),
              },
            ]
          : [
              {
                type: 'Q3',
                description: 'Presença no Q3',
                rewardUsd: Math.round(bonusCfg.q3RewardUsd * peso),
              },
              {
                type: 'PODIUM',
                description: 'Pódio em GP',
                rewardUsd: Math.round(bonusCfg.podiumRewardUsd * peso),
              },
            ]

    const nomeIndice = idx % SPONSOR_NAMES_CATALOG.SECONDARY.length
    propostas.push({
      id: `PROP_SLOT_${slot.id.toUpperCase().replace(/-/g, '_')}_${baseId}`,
      careerId,
      teamId,
      sponsorId: `SPON_SLOT_${slot.id.toUpperCase()}`,
      sponsorName: SPONSOR_NAMES_CATALOG.SECONDARY[nomeIndice],
      sponsorType: 'SECONDARY',
      riskProfile: perfil,
      status: 'OPEN',
      fixedValueAnnual: anual,
      durationYears: perfil === 'AGGRESSIVE' ? 1 : perfil === 'CONSERVATIVE' ? 3 : 2,
      paymentFrequency: idx % 4 === 0 ? 'MONTHLY' : 'PER_RACE',
      performanceTargets: [`Visibilidade em ${slot.label.toLowerCase()}`, slot.surface],
      bonuses: bonusSet,
      expiryRound,
      targetSeasonYear: currentYear,
      negotiationRound: 1,
      maxNegotiationRounds: MAX_SPONSOR_NEGOTIATION_ROUNDS,
      negotiationHistory: [],
      tierId: tier,
      baseValueTier: sec1Baseline,
      slot: slot.id,
      slotLabel: slot.label,
    })
  })

  return propostas
}

/**
 * Garante que existam ofertas para os lugares livres da equipe.
 *
 * SPONSOR-SLOTS-01 — O MERCADO SE RECOMPÕE.
 *
 * ANTES: se havia QUALQUER proposta para a equipe, nada era gerado. Medido nesta
 * carreira: 3 contratos ativos, 0 propostas, mercado travado para sempre.
 *
 * AGORA: a cada chamada, as ofertas abertas são mantidas, as vencidas são
 * marcadas EXPIRED, e os lugares livres recebem oferta nova até o teto de
 * `MAX_OPEN_OFFERS_PER_TEAM`. Assinar um lugar abre oferta para o próximo.
 */
export async function getOrInitializeSponsorProposals(params: {
  careerState: CareerStateRecord
  teamId: string
  currentYear: number
  currentRound: number
  teamPosition?: number
  annualBudget?: number
}): Promise<{ updatedState: CareerStateRecord; proposals: SponsorProposal[] }> {
  const { careerState, teamId, currentYear, currentRound, teamPosition, annualBudget } = params
  const ledger = (careerState.contracts_ledger || {}) as ContractsLedger & {
    sponsorProposals?: SponsorProposal[]
    sponsorContracts?: SponsorContract[]
  }

  const existing = ledger.sponsorProposals || []
  const contratos = ledger.sponsorContracts || []

  // 1. Atualiza expiração das ofertas da equipe
  const atualizadas = existing.map((p) => {
    if (p.teamId !== teamId) return p
    if (p.status === 'OPEN' && currentRound > p.expiryRound) {
      return { ...p, status: 'EXPIRED' as SponsorProposalStatus }
    }
    return p
  })

  // 2. Slots já ocupados por contrato ativo OU por oferta aceita
  const ocupadosContrato = occupiedSlotsForTeam(contratos, teamId, currentYear)
  const ocupadosProposta = atualizadas
    .filter((p) => p.teamId === teamId && p.status === 'ACCEPTED' && p.slot)
    .map((p) => p.slot as string)
  const ocupados = new Set([...ocupadosContrato, ...ocupadosProposta])

  // 3. Quantas ofertas abertas a equipe já tem
  const abertas = atualizadas.filter((p) => p.teamId === teamId && p.status === 'OPEN')

  // 4. Gera ofertas para os lugares livres, se houver espaço
  const vagas = MAX_OPEN_OFFERS_PER_TEAM - abertas.length
  let geradas: SponsorProposal[] = []
  if (vagas > 0) {
    geradas = generateSponsorProposals({
      careerId: careerState.career_id,
      teamId,
      currentYear,
      currentRound,
      teamPosition,
      annualBudget,
      occupiedSlots: [...ocupados],
      limit: vagas,
    })
  }

  const outras = atualizadas.filter((p) => p.teamId !== teamId)
  const daEquipe = [...atualizadas.filter((p) => p.teamId === teamId), ...geradas]

  const updatedState: CareerStateRecord = {
    ...careerState,
    contracts_ledger: {
      ...ledger,
      sponsorProposals: [...outras, ...daEquipe],
    },
  }

  // SPONSOR-MAP-03/04 (28/12/2026) — AS OFERTAS PRECISAM EXISTIR NO BANCO.
  //
  // MEDIDO: `contracts_ledger.sponsorProposals` tinha ZERO registros nesta
  // carreira, e a tela mostrava 8 ofertas. A função gerava em memória e devolvia
  // para o React sem gravar. Recarregar regenerava tudo (id determinístico) e
  // parecia funcionar, mas nada do que o jogador via estava registrado.
  //
  // Grava pelo ID do registro: `careerService.updateCareerState` fazia um
  // `getFirstListItem('career_id = ...')` antes do update, esse GET falhava e o
  // catch vazio da função engolia — nenhum PATCH saía.
  // SPONSOR-MAP-05 (28/12/2026) — A GRAVAÇÃO NÃO PODE DERRUBAR A TELA.
  //
  // MEDIDO: depois de passar a gravar aqui, a aba Identidade caía no
  // PageErrorBoundary com "Cannot read properties of undefined (reading
  // 'cash_balance')". O PATCH devolve o registro inteiro e o React passava a
  // trabalhar com um estado sem os campos que a tela espera — trocar o estado da
  // carreira no meio do carregamento quebrou o consumidor.
  //
  // Correção: grava SÓ as ofertas, com um update dedicado, e devolve à tela o
  // estado que ela já tinha (só com a lista de propostas atualizada). O estado
  // financeiro continua vindo do carregamento normal.
  if (geradas.length > 0 && careerState.id) {
    try {
      await pb.collection('career_state').update(careerState.id, {
        contracts_ledger: updatedState.contracts_ledger,
      })
    } catch (err) {
      console.warn('[SPONSOR-MAP-03] falha ao persistir ofertas geradas:', err)
    }
  }

  return { updatedState, proposals: daEquipe }
}

/** Slots livres informados para a tela (mapa lugar -> oferta, se houver). */
export function slotBoard(params: {
  contracts: SponsorContract[]
  proposals: SponsorProposal[]
  teamId: string
  seasonYear: number
}): Array<{
  slot: SponsorSlot
  contract: SponsorContract | null
  proposal: SponsorProposal | null
}> {
  const { contracts, proposals, teamId, seasonYear } = params
  const ativos = contracts.filter(
    (c) => c.team_id === teamId && c.status === 'ACTIVE' && c.season_year === seasonYear,
  )
  const abertas = proposals.filter((p) => p.teamId === teamId && p.status === 'OPEN')

  return SPONSOR_SLOTS.map((slot) => ({
    slot,
    contract: ativos.find((c) => c.slot === slot.id) || null,
    proposal: abertas.find((p) => p.slot === slot.id) || null,
  }))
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

  history.push({
    round: proposal.negotiationRound,
    fixedValueAnnual: requestedFixedAnnual,
    durationYears: requestedDurationYears,
    primaryBonusReward: requestedPrimaryBonusReward || 0,
    requestedBy: 'PLAYER',
    message: `Jogador solicitou US$ ${(requestedFixedAnnual / 1_000_000).toFixed(2)}M/ano por ${requestedDurationYears} ano(s).`,
  })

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

  const concessionStep = 0.5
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
 *
 * SPONSOR-SLOTS-01 — O QUE MUDOU:
 *   ANTES: assinar invalidava (REJECTED) todas as outras ofertas do mesmo tipo.
 *          Um secundário assinado matava os outros cinco da lista.
 *   AGORA: só as ofertas do MESMO SLOT são invalidadas (não faz sentido ter duas
 *          ofertas disputando a mesma superfície). Os outros lugares seguem.
 *
 * Exclusividade do título mantida: 1 principal ativo por equipe.
 * Nenhum pagamento integral imediato é depositado (fluxo segue via sponsorRevenueService).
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
      slot: proposal.slot || null,
      fixedValueAnnual: proposal.fixedValueAnnual,
      durationYears: proposal.durationYears,
      frequency: proposal.paymentFrequency,
    },
  })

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

  // 2. Regras por slot
  if (proposal.sponsorType === 'MAIN') {
    const activeMain = teamContracts.find(
      (c) =>
        c.type === 'MAIN' && c.status === 'ACTIVE' && c.season_year === proposal.targetSeasonYear,
    )
    if (activeMain && !proposal.isRenewal) {
      activeMain.status = 'TERMINATED'
    }
  } else {
    // SPONSOR-SLOTS-01: o limite agora é o dos LUGARES, não uma constante de 3.
    const slotAlvo = proposal.slot || ''
    if (slotAlvo) {
      const jaOcupado = teamContracts.find(
        (c) =>
          c.status === 'ACTIVE' &&
          c.season_year === proposal.targetSeasonYear &&
          c.slot === slotAlvo,
      )
      if (jaOcupado) {
        throw new Error(`O lugar "${proposal.slotLabel || slotAlvo}" já tem patrocinador ativo.`)
      }
    }
    const activeSecondaries = teamContracts.filter(
      (c) => c.type === 'SECONDARY' && c.status === 'ACTIVE',
    )
    if (activeSecondaries.length >= MAX_ACTIVE_SECONDARY_SPONSORS) {
      throw new Error(
        `Todos os ${MAX_ACTIVE_SECONDARY_SPONSORS} lugares de patrocínio já estão ocupados.`,
      )
    }
  }

  // 3. Contrato canônico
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
    slot: proposal.slot,
    annualValueUsd: proposal.fixedValueAnnual,
  }

  // 4. Só invalida as ofertas do MESMO slot. Os outros lugares seguem em aberto.
  const updatedProposals = proposals.map((p) => {
    if (p.id === proposal.id) {
      return { ...p, status: 'ACCEPTED' as SponsorProposalStatus }
    }
    if (
      p.teamId === proposal.teamId &&
      p.targetSeasonYear === proposal.targetSeasonYear &&
      p.status === 'OPEN' &&
      (p.slot || '') === (proposal.slot || '') &&
      (proposal.slot || '') !== ''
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

  // SPONSOR-MAP-04: grava pelo ID do registro, não por career_id.
  if (careerState.id) {
    await pb.collection('career_state').update(careerState.id, {
      contracts_ledger: updatedLedger,
    })
  }

  return {
    updatedState,
    acceptedProposal: { ...proposal, status: 'ACCEPTED' },
    newContract,
    idempotencyReceiptKey: idempotencyKey,
    idempotentReplayed: false,
    message: `Contrato assinado com ${proposal.sponsorName} para ${proposal.slotLabel || 'o patrocínio'}!`,
  }
}

/**
 * Lógica da IA para selecionar propostas de patrocínio com base no estado financeiro (aiSolvencyService).
 */
export function selectBestProposalForAi(
  proposals: SponsorProposal[],
  aiStatus: AiFinancialStatus = 'HEALTHY',
): SponsorProposal | null {
  const openProposals = proposals.filter((p) => p.status === 'OPEN')
  if (openProposals.length === 0) return null

  if (
    aiStatus === 'DISTRESSED' ||
    aiStatus === 'RECOVERY' ||
    aiStatus === 'FAILED' ||
    aiStatus === 'INSOLVENT'
  ) {
    const conservative = openProposals.filter((p) => p.riskProfile === 'CONSERVATIVE')
    if (conservative.length > 0) {
      return conservative.sort((a, b) => b.fixedValueAnnual - a.fixedValueAnnual)[0]
    }
    return openProposals.sort((a, b) => b.fixedValueAnnual - a.fixedValueAnnual)[0]
  }

  if (aiStatus === 'WATCH') {
    return openProposals.sort((a, b) => {
      if (b.durationYears !== a.durationYears) {
        return b.durationYears - a.durationYears
      }
      return b.fixedValueAnnual - a.fixedValueAnnual
    })[0]
  }

  return openProposals.sort((a, b) => {
    const aTotalBonus = a.bonuses.reduce((acc, curr) => acc + curr.rewardUsd, 0)
    const bTotalBonus = b.bonuses.reduce((acc, curr) => acc + curr.rewardUsd, 0)
    const scoreA = a.fixedValueAnnual + aTotalBonus * 0.4
    const scoreB = b.fixedValueAnnual + bTotalBonus * 0.4
    return scoreB - scoreA
  })[0]
}

/**
 * SPONSOR-MAP-01 (28/12/2026) — ENCERRAR UM CONTRATO.
 *
 * O mapa de lugares precisa deixar o lugar vago de novo — sem isso, um
 * patrocinador mal assinado fica preso até o fim da temporada, porque a
 * rescisão não existia em lugar nenhum do código.
 *
 * O contrato vira TERMINATED (não é apagado: o histórico de quem pagou o quê
 * é registro contábil) e o lugar fica livre para um novo acordo.
 */
export async function terminateSponsorContract(params: {
  career: CareerRecord
  careerState: CareerStateRecord
  contractId: string
  adapter?: FinancialAdapter
}): Promise<{ updatedState: CareerStateRecord; message: string }> {
  const { career, careerState, contractId } = params
  const adapter = params.adapter || getDefaultFinancialAdapter()

  const ledger = (careerState.contracts_ledger || {}) as ContractsLedger & {
    sponsorContracts?: SponsorContract[]
  }
  const contratos = ledger.sponsorContracts || []
  const alvo = contratos.find((c) => c.id === contractId)

  if (!alvo) {
    throw new Error('Contrato não encontrado no ledger.')
  }
  if (alvo.status !== 'ACTIVE') {
    throw new Error('Este contrato já não está ativo.')
  }

  await adapter.executeFinancialOperation({
    careerId: career.id,
    idempotencyKey: `SPONSOR_CONTRACT_TERMINATED_${career.id}_${contractId}`,
    actionType: 'SPONSOR_CONTRACT_TERMINATED',
    cost: 0,
    income: 0,
    countsAgainstCostCap: false,
    description: `Encerramento do contrato com ${alvo.sponsorName}`,
    metadata: { contractId, sponsorName: alvo.sponsorName, slot: alvo.slot || null },
  })

  const atualizados = contratos.map((c) =>
    c.id === contractId ? { ...c, status: 'TERMINATED' as const } : c,
  )

  const updatedLedger = { ...ledger, sponsorContracts: atualizados }
  const updatedState: CareerStateRecord = { ...careerState, contracts_ledger: updatedLedger }

  // SPONSOR-MAP-04: grava pelo ID do registro, não por career_id.
  if (careerState.id) {
    await pb.collection('career_state').update(careerState.id, {
      contracts_ledger: updatedLedger,
    })
  }

  return {
    updatedState,
    message: `Contrato com ${alvo.sponsorName} encerrado. O lugar está livre novamente.`,
  }
}

/**
 * SPONSOR-MAP-01 — PEDIR OFERTA PARA UM LUGAR ESPECÍFICO.
 *
 * O mercado só abria oferta para os lugares mais valiosos (oito por vez). Se o
 * jogador quisesse vender justamente o halo ou a coxa, não havia como pedir.
 *
 * Aqui a oferta é gerada SOB DEMANDA para o lugar pedido, com um nome de
 * patrocinador diferente dos já usados (para dois lugares não receberem o mesmo
 * nome). A oferta entra no ledger como as outras, com a mesma validade.
 */
export async function requestOfferForSlot(params: {
  careerState: CareerStateRecord
  teamId: string
  slotId: string
  currentYear: number
  currentRound: number
  teamPosition?: number
  annualBudget?: number
  slot?: SponsorSlot
}): Promise<{
  updatedState: CareerStateRecord
  proposal: SponsorProposal | null
  message: string
}> {
  const { careerState, teamId, slotId, currentYear, currentRound } = params
  const ledger = (careerState.contracts_ledger || {}) as ContractsLedger & {
    sponsorProposals?: SponsorProposal[]
    sponsorContracts?: SponsorContract[]
  }
  const propostas = ledger.sponsorProposals || []
  const contratos = ledger.sponsorContracts || []

  const ocupados = new Set(occupiedSlotsForTeam(contratos, teamId, currentYear))
  if (ocupados.has(slotId)) {
    return { updatedState: careerState, proposal: null, message: 'Este lugar já tem patrocinador.' }
  }

  const jaTemOferta = propostas.find(
    (p) => p.teamId === teamId && p.slot === slotId && p.status === 'OPEN',
  )
  if (jaTemOferta) {
    return {
      updatedState: careerState,
      proposal: jaTemOferta,
      message: 'Já existe oferta para este lugar.',
    }
  }

  // Gera apenas para o lugar pedido: usa o gerador com o slot como único alvo.
  const slot = params.slot || SPONSOR_SLOTS.find((s) => s.id === slotId) || null
  if (!slot) {
    return { updatedState: careerState, proposal: null, message: 'Lugar desconhecido.' }
  }

  const tier = resolveSponsorshipTier({
    teamId,
    position: params.teamPosition,
    annualBudget: params.annualBudget,
  })
  const tierCfg = getSponsorshipTierConfig(tier)
  const bonusCfg = SPONSORSHIP_ECONOMY_CONFIG.bonuses
  const peso = slot.valueWeight
  const anual = Math.round(
    tierCfg.secondary2AnnualRange.baseline +
      (peso / 1.25) * (tierCfg.secondary1AnnualRange.max - tierCfg.secondary2AnnualRange.baseline),
  )

  // Nome diferente dos já usados nesta equipe, para não repetir patrocinador.
  const nomesUsados = new Set([
    ...propostas.filter((p) => p.teamId === teamId).map((p) => p.sponsorName),
    ...contratos.filter((c) => c.team_id === teamId).map((c) => c.sponsorName),
  ])
  const livre = SPONSOR_NAMES_CATALOG.SECONDARY.find((n) => !nomesUsados.has(n))
  if (!livre) {
    return {
      updatedState: careerState,
      proposal: null,
      message: 'Não há patrocinador disponível no mercado para este lugar agora.',
    }
  }

  const nova: SponsorProposal = {
    id: `PROP_ONDEMAND_${slot.id.toUpperCase().replace(/-/g, '_')}_${teamId}_${currentYear}_${currentRound}`,
    careerId: careerState.career_id,
    teamId,
    sponsorId: `SPON_ONDEMAND_${slot.id.toUpperCase()}`,
    sponsorName: livre,
    sponsorType: 'SECONDARY',
    riskProfile: 'BALANCED',
    status: 'OPEN',
    fixedValueAnnual: anual,
    durationYears: 2,
    paymentFrequency: 'PER_RACE',
    performanceTargets: [`Visibilidade em ${slot.label.toLowerCase()}`, slot.surface],
    bonuses: [
      {
        type: 'TOP_10',
        description: 'Top 10 no GP',
        rewardUsd: Math.round(bonusCfg.top10RewardUsd * peso),
      },
    ],
    expiryRound: currentRound + 6,
    targetSeasonYear: currentYear,
    negotiationRound: 1,
    maxNegotiationRounds: MAX_SPONSOR_NEGOTIATION_ROUNDS,
    negotiationHistory: [],
    tierId: tier,
    baseValueTier: tierCfg.secondary1AnnualRange.baseline,
    slot: slot.id,
    slotLabel: slot.label,
  }

  const updatedState: CareerStateRecord = {
    ...careerState,
    contracts_ledger: {
      ...ledger,
      sponsorProposals: [...propostas, nova],
    },
  }

  // SPONSOR-MAP-02 (28/12/2026) — A OFERTA SOB DEMANDA PRECISA SOBREVIVER AO RELOAD.
  //
  // MEDIDO: o botão "Buscar oferta" gerava a proposta em memória e a tela
  // recarregava em seguida — como nada tinha ido para o banco, o lugar voltava a
  // "VAGO". Só o que está gravado em `contracts_ledger` existe.
  // SPONSOR-MAP-04 (28/12/2026) — GRAVAR PELO ID DO REGISTRO, NÃO POR career_id.
  //
  // MEDIDO nos logs: `careerService.updateCareerState` NÃO enviava PATCH nenhum.
  // A causa: ela faz `getFirstListItem('career_id = ...')` antes do update, e esse
  // GET falhava (o catch vazio da função engolia) — então o `update` nunca rodava.
  // Aqui o id do career_state já está na mão (`careerState.id`), então o update é
  // direto: uma requisição, sem descoberta, sem catch mudo.
  const alvoId = careerState.id
  if (!alvoId) {
    return {
      updatedState: careerState,
      proposal: null,
      message: 'Estado da carreira sem identificador — não foi possível salvar.',
    }
  }
  try {
    await pb.collection('career_state').update(alvoId, {
      contracts_ledger: updatedState.contracts_ledger,
    })
  } catch (err) {
    console.warn('[SPONSOR-MAP-04] falha ao persistir a oferta sob demanda:', err)
    return {
      updatedState: careerState,
      proposal: null,
      message: 'Não foi possível registrar a oferta no servidor. Tente novamente.',
    }
  }

  return {
    updatedState,
    proposal: nova,
    message: `Oferta de ${livre} para ${slot.label}: US$ ${(anual / 1_000_000).toFixed(2)}M/ano.`,
  }
}
