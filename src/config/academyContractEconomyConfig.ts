/**
 * src/config/academyContractEconomyConfig.ts
 * APEX GP Manager 2.0 — ACADEMY-CONTRACT-BALANCE-01
 *
 * Configuração centralizada da economia de contratos de pilotos da Academia.
 *
 * DIRETRIZES ECONÔMICAS:
 * - Pilotos da Academy não são gratuitos (representam bolsa/salário + suporte técnico + estrutura).
 * - O custo NÃO compete com salários de titulares de F1 (que variam de 3M a 25M+).
 * - Faixas anuais de referência:
 *   * Prospecto básico: US$ 150k – 300k
 *   * Prospecto intermediário: US$ 300k – 600k
 *   * Prospecto forte: US$ 600k – 1.2M
 *   * Elite / top prospect: US$ 1.2M – 2.0M
 * - Duração:
 *   * 1 ano: base (1.0x)
 *   * 2 anos: pequeno desconto anual (0.95x)
 *   * 3 anos: desconto anual moderado (0.90x)
 * - Proibição absoluta de novos contratos com custo zerado.
 */

export type AcademyProspectTier = 'BASIC' | 'INTERMEDIATE' | 'STRONG' | 'ELITE'

export interface AcademyProspectTierConfig {
  tier: AcademyProspectTier
  label: string
  minAnnualCost: number
  maxAnnualCost: number
  baseAnnualCost: number
}

export interface AcademyContractEconomyConfig {
  /** Faixas anuais por nível de prospecto */
  prospectTiers: Record<AcademyProspectTier, AcademyProspectTierConfig>
  /** Fatores multiplicadores por duração do vínculo (desconto por compromisso plurianual) */
  durationMultipliers: Record<number, number>
  /** Taxa de entrada/inscrição padrão (signing fee) como percentual do custo anual */
  signingFeePercentage: number
  /** Categoria canônica para lançamentos em career_receipts / ledger */
  actionTypes: {
    SIGNING_FEE: string
    RENEWAL_FEE: string
    PERIODIC_PAYMENT: string
    ANNUAL_MAINTENANCE: string
  }
}

export const ACADEMY_CONTRACT_ECONOMY_CONFIG: AcademyContractEconomyConfig = {
  prospectTiers: {
    BASIC: {
      tier: 'BASIC',
      label: 'Prospecto Básico',
      minAnnualCost: 150_000,
      maxAnnualCost: 300_000,
      baseAnnualCost: 200_000,
    },
    INTERMEDIATE: {
      tier: 'INTERMEDIATE',
      label: 'Prospecto Intermediário',
      minAnnualCost: 300_000,
      maxAnnualCost: 600_000,
      baseAnnualCost: 450_000,
    },
    STRONG: {
      tier: 'STRONG',
      label: 'Prospecto Forte',
      minAnnualCost: 600_000,
      maxAnnualCost: 1_200_000,
      baseAnnualCost: 850_000,
    },
    ELITE: {
      tier: 'ELITE',
      label: 'Elite / Top Prospect',
      minAnnualCost: 1_200_000,
      maxAnnualCost: 2_000_000,
      baseAnnualCost: 1_500_000,
    },
  },
  durationMultipliers: {
    1: 1.0, // 1 ano: custo base anual integral
    2: 0.95, // 2 anos: 5% de desconto anual
    3: 0.9, // 3 anos: 10% de desconto anual
  },
  signingFeePercentage: 0.15, // 15% do valor anual debitado na assinatura como taxa de admissão
  actionTypes: {
    SIGNING_FEE: 'ACADEMY_SIGNING_FEE',
    RENEWAL_FEE: 'ACADEMY_RENEWAL_FEE',
    PERIODIC_PAYMENT: 'ACADEMY_CONTRACT_COST',
    ANNUAL_MAINTENANCE: 'ACADEMY_ANNUAL_MAINTENANCE',
  },
}

/**
 * Classifica o nível do prospecto com base em OVR atual e Potencial Máximo.
 */
export function classifyAcademyProspectTier(
  overall: number,
  potentialMax?: number,
): AcademyProspectTier {
  const pot = potentialMax ?? overall
  const combinedScore = overall * 0.45 + pot * 0.55

  if (combinedScore >= 78 || overall >= 72 || pot >= 86) {
    return 'ELITE'
  }
  if (combinedScore >= 68 || overall >= 63 || pot >= 76) {
    return 'STRONG'
  }
  if (combinedScore >= 56 || overall >= 52 || pot >= 66) {
    return 'INTERMEDIATE'
  }
  return 'BASIC'
}

export interface CalculateAcademyCostParams {
  overall: number
  potentialMax?: number
  age?: number | null
  durationSeasons?: number
  teamTier?: 'TOP' | 'MIDFIELD' | 'SMALL' | 'CRISIS'
}

export interface AcademyContractCostBreakdown {
  prospectTier: AcademyProspectTier
  prospectLabel: string
  annualCostUsd: number
  monthlyCostUsd: number
  initialSigningFeeUsd: number
  totalCommitmentUsd: number
  durationSeasons: number
  durationDiscountPct: number
}

/**
 * Fórmula canônica determinística para cálculo de custos de contrato da Academia.
 * Sem valores mágicos espalhados e garantindo respeito estrito às faixas contratuais.
 */
export function calculateAcademyContractCost(
  params: CalculateAcademyCostParams,
): AcademyContractCostBreakdown {
  const { overall, potentialMax, age, durationSeasons = 1, teamTier } = params

  const safeDuration = Math.max(1, Math.min(3, Math.round(durationSeasons)))
  const prospectTier = classifyAcademyProspectTier(overall, potentialMax)
  const tierConfig = ACADEMY_CONTRACT_ECONOMY_CONFIG.prospectTiers[prospectTier]

  // Fator base do tier
  let cost = tierConfig.baseAnnualCost

  // Ajuste fino por OVR dentro da faixa (sensibilidade linear proporcional)
  const safeOvr = Math.max(30, Math.min(85, overall))
  const pot = potentialMax ?? overall
  const safePot = Math.max(safeOvr, Math.min(99, pot))

  // Escala de interpolação no tier
  const potBonus = Math.max(0, (safePot - 60) * 8_000)
  const ovrBonus = Math.max(0, (safeOvr - 50) * 10_000)

  // Pilotos muito jovens (16-17 anos) com alto potencial exigem investimento de formação
  const youthFactor = age !== undefined && age !== null && age <= 17 ? 1.05 : 1.0

  // Ajuste leve por tier da equipe contratante (equipes de ponta oferecem bolsas/suporte maiores)
  let tierTeamMult = 1.0
  if (teamTier === 'TOP') tierTeamMult = 1.1
  else if (teamTier === 'MIDFIELD') tierTeamMult = 1.0
  else if (teamTier === 'SMALL') tierTeamMult = 0.95
  else if (teamTier === 'CRISIS') tierTeamMult = 0.9

  cost = Math.round((cost + (potBonus + ovrBonus) * 0.25) * youthFactor * tierTeamMult)

  // Clamping rigoroso para NUNCA sair da faixa regulamentar do tier
  cost = Math.max(tierConfig.minAnnualCost, Math.min(tierConfig.maxAnnualCost, cost))

  // Aplicar desconto plurianual
  const durationMult = ACADEMY_CONTRACT_ECONOMY_CONFIG.durationMultipliers[safeDuration] ?? 1.0
  const annualCostUsd = Math.round(cost * durationMult)
  const monthlyCostUsd = Math.round(annualCostUsd / 12)
  const durationDiscountPct = Math.round((1 - durationMult) * 100)

  // Taxa inicial de entrada
  const initialSigningFeeUsd = Math.round(
    annualCostUsd * ACADEMY_CONTRACT_ECONOMY_CONFIG.signingFeePercentage,
  )
  const totalCommitmentUsd = annualCostUsd * safeDuration + initialSigningFeeUsd

  return {
    prospectTier,
    prospectLabel: tierConfig.label,
    annualCostUsd,
    monthlyCostUsd,
    initialSigningFeeUsd,
    totalCommitmentUsd,
    durationSeasons: safeDuration,
    durationDiscountPct,
  }
}
