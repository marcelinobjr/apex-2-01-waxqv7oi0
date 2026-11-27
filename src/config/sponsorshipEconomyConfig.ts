/**
 * src/config/sponsorshipEconomyConfig.ts
 *
 * Configuração centralizada da economia de patrocínios (REC-03 / ECON-BALANCE-01-C).
 *
 * REQUISITOS ECON-BALANCE-01-C (REC-03):
 * 1. Faixas de referência por tier:
 *    - TOP_TEAM (Ponta)
 *    - UPPER_MIDFIELD (Média-Alta)
 *    - MIDFIELD (Média)
 *    - LOWER_MIDFIELD (Média-Baixa)
 *    - BACKMARKER (Fundo / Crise)
 * 2. Redução estrutural escalonada da dependência excessiva de patrocínios:
 *    - Equipe de ponta sofre redução maior (absorvida pelo Prize Money FIA REC-01).
 *    - Equipe média redução moderada.
 *    - Equipe pequena redução suave.
 *    - Equipe de fundo/crise redução mínima ou nula para evitar insolvência imediata.
 * 3. Metas indicativas de dependência comercial:
 *    - Ponta: 45%–60% da receita operacional
 *    - Média: 50%–65% da receita operacional
 *    - Pequena: 55%–70% da receita operacional
 *    - Crise: sem dominância de 90%+
 * 4. Bônus por desempenho esportivo preservados e calibrados.
 * 5. Valores aplicados a contratos FUTUROS e RENOVAÇÕES; contratos ativos preservados.
 */

export type SponsorshipTierId =
  | 'TOP_TEAM'
  | 'UPPER_MIDFIELD'
  | 'MIDFIELD'
  | 'LOWER_MIDFIELD'
  | 'BACKMARKER'

export interface SponsorContractTierConfig {
  tierId: SponsorshipTierId
  label: string
  /**
   * Faixa de valor anual para o Patrocinador Principal (USD)
   */
  mainSponsorAnnualRange: {
    min: number
    max: number
    baseline: number
  }
  /**
   * Faixa de valor anual para o Secundário 1 (Per-Race / USD)
   */
  secondary1AnnualRange: {
    min: number
    max: number
    baseline: number
  }
  /**
   * Faixa de valor anual para o Secundário 2 (Monthly / USD)
   */
  secondary2AnnualRange: {
    min: number
    max: number
    baseline: number
  }
  /**
   * Meta de dependência comercial indicativa (% da receita total)
   */
  targetSponsorDependencyPct: {
    min: number
    max: number
  }
}

export interface PerformanceBonusRewardConfig {
  pointsRewardUsd: number
  q3RewardUsd: number
  top10RewardUsd: number
  podiumRewardUsd: number
  victoryRewardUsd: number
  poleRewardUsd: number
}

export interface SponsorshipEconomyConfig {
  tiers: Record<SponsorshipTierId, SponsorContractTierConfig>
  bonuses: PerformanceBonusRewardConfig
  /**
   * Determina o tier padrão para mapear um perfil ou equipe
   */
  defaultTier: SponsorshipTierId
}

/**
 * Escala econômica canônica de patrocínios (REC-03)
 *
 * Comparações com valores pré-REC-03:
 * TOP_TEAM:
 *   Anterior: Main 55M + Sec1 22M + Sec2 18M = 95M fixo (Total ~133M com bônus -> 86,5% dependência)
 *   Novo:     Main 32M + Sec1 13M + Sec2 10M = 55M fixo (Total ~74M com bônus -> 51,7% dependência)
 *   Redução fixa: -42,1%
 *
 * MIDFIELD_TEAM:
 *   Anterior: Main 34M + Sec1 15M + Sec2 12M = 61M fixo (Total ~67,7M com bônus -> 84,3% dependência)
 *   Novo:     Main 22M + Sec1 10M + Sec2 8M = 40M fixo (Total ~44,5M com bônus -> 64,5% dependência)
 *   Redução fixa: -34,4%
 *
 * SMALL_TEAM:
 *   Anterior: Main 22M + Sec1 8M + Sec2 6M = 36M fixo (Total ~37,8M com bônus -> 87,3% dependência)
 *   Novo:     Main 16M + Sec1 6M + Sec2 4,5M = 26,5M fixo (Total ~27,8M com bônus -> 63,4% dependência)
 *   Redução fixa: -26,4%
 *
 * BACKMARKER (Equipe em Crise):
 *   Anterior: Main 14M + Sec1 4M + Sec2 3M = 21M fixo (Total ~21,4M com bônus -> 89,0% dependência)
 *   Novo:     Main 13M + Sec1 3,8M + Sec2 2,7M = 19,5M fixo (Total ~19,9M com bônus -> 76,7% dependência)
 *   Redução fixa: -7,1% (mínima para preservar solvência de equipe próxima do break-even)
 */
export const SPONSORSHIP_ECONOMY_CONFIG: SponsorshipEconomyConfig = {
  defaultTier: 'MIDFIELD',
  tiers: {
    TOP_TEAM: {
      tierId: 'TOP_TEAM',
      label: 'Equipe de Ponta (Top 3 Construtores)',
      mainSponsorAnnualRange: {
        min: 28_000_000,
        max: 36_000_000,
        baseline: 32_000_000,
      },
      secondary1AnnualRange: {
        min: 11_000_000,
        max: 15_000_000,
        baseline: 13_000_000,
      },
      secondary2AnnualRange: {
        min: 8_000_000,
        max: 12_000_000,
        baseline: 10_000_000,
      },
      targetSponsorDependencyPct: {
        min: 45,
        max: 60,
      },
    },
    UPPER_MIDFIELD: {
      tierId: 'UPPER_MIDFIELD',
      label: 'Pelotão Médio-Alto (P4–P5)',
      mainSponsorAnnualRange: {
        min: 22_000_000,
        max: 28_000_000,
        baseline: 25_000_000,
      },
      secondary1AnnualRange: {
        min: 9_000_000,
        max: 13_000_000,
        baseline: 11_000_000,
      },
      secondary2AnnualRange: {
        min: 7_000_000,
        max: 10_000_000,
        baseline: 8_500_000,
      },
      targetSponsorDependencyPct: {
        min: 50,
        max: 62,
      },
    },
    MIDFIELD: {
      tierId: 'MIDFIELD',
      label: 'Pelotão Intermediário (P5–P7)',
      mainSponsorAnnualRange: {
        min: 18_000_000,
        max: 24_000_000,
        baseline: 22_000_000,
      },
      secondary1AnnualRange: {
        min: 8_000_000,
        max: 12_000_000,
        baseline: 10_000_000,
      },
      secondary2AnnualRange: {
        min: 6_000_000,
        max: 9_000_000,
        baseline: 8_000_000,
      },
      targetSponsorDependencyPct: {
        min: 50,
        max: 65,
      },
    },
    LOWER_MIDFIELD: {
      tierId: 'LOWER_MIDFIELD',
      label: 'Pelotão Médio-Baixo (P7–P8)',
      mainSponsorAnnualRange: {
        min: 15_000_000,
        max: 20_000_000,
        baseline: 18_000_000,
      },
      secondary1AnnualRange: {
        min: 6_000_000,
        max: 9_000_000,
        baseline: 7_000_000,
      },
      secondary2AnnualRange: {
        min: 4_500_000,
        max: 7_000_000,
        baseline: 5_500_000,
      },
      targetSponsorDependencyPct: {
        min: 55,
        max: 68,
      },
    },
    BACKMARKER: {
      tierId: 'BACKMARKER',
      label: 'Fundo de Grid / Equipe em Crise (P9–P10+)',
      mainSponsorAnnualRange: {
        min: 11_000_000,
        max: 15_000_000,
        baseline: 13_000_000,
      },
      secondary1AnnualRange: {
        min: 3_000_000,
        max: 4_500_000,
        baseline: 3_800_000,
      },
      secondary2AnnualRange: {
        min: 2_200_000,
        max: 3_500_000,
        baseline: 2_700_000,
      },
      targetSponsorDependencyPct: {
        min: 55,
        max: 78,
      },
    },
  },
  bonuses: {
    pointsRewardUsd: 120_000,
    q3RewardUsd: 80_000,
    top10RewardUsd: 150_000,
    podiumRewardUsd: 400_000,
    victoryRewardUsd: 800_000,
    poleRewardUsd: 250_000,
  },
}

/**
 * Mapeia uma equipe ou posição para o Tier de Patrocínio correspondente
 */
export function resolveSponsorshipTier(params: {
  teamId?: string
  position?: number
  annualBudget?: number
}): SponsorshipTierId {
  const { position, annualBudget } = params

  if (position !== undefined && position > 0) {
    if (position <= 3) return 'TOP_TEAM'
    if (position <= 5) return 'UPPER_MIDFIELD'
    if (position <= 7) return 'MIDFIELD'
    if (position <= 8) return 'LOWER_MIDFIELD'
    return 'BACKMARKER'
  }

  if (annualBudget !== undefined) {
    if (annualBudget >= 80_000_000) return 'TOP_TEAM'
    if (annualBudget >= 65_000_000) return 'UPPER_MIDFIELD'
    if (annualBudget >= 50_000_000) return 'MIDFIELD'
    if (annualBudget >= 35_000_000) return 'LOWER_MIDFIELD'
    return 'BACKMARKER'
  }

  return SPONSORSHIP_ECONOMY_CONFIG.defaultTier
}

/**
 * Retorna a configuração do tier de patrocínio
 */
export function getSponsorshipTierConfig(tierId: SponsorshipTierId): SponsorContractTierConfig {
  return SPONSORSHIP_ECONOMY_CONFIG.tiers[tierId] ?? SPONSORSHIP_ECONOMY_CONFIG.tiers.MIDFIELD
}
