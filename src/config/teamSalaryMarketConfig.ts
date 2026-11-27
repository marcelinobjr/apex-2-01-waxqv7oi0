/**
 * src/config/teamSalaryMarketConfig.ts
 *
 * Configuração centralizada de modulação de mercado salarial por equipe (ECON-BALANCE-01-E).
 * Foco: Salários futuros de fundo de grid, crise financeira e recuperação estrutural.
 *
 * REQUISITOS ECON-BALANCE-01-E:
 * 1. NÃO fazer corte global generalizado. TOP e MIDFIELD saudáveis não sofrem corte sem justificativa.
 * 2. Faixas-alvo de modulação salarial da proposta da equipe:
 *    - TOP_TEAM (Ponta): 1.00x (0% de desconto — mantém premium competitivo de elite)
 *    - MIDFIELD (Média saudável): 0.95x a 1.00x (~0% a 5% de ajuste)
 *    - SMALL (Pequena saudável): 0.75x a 0.85x (~15% a 25% de redução sustentável)
 *    - BACKMARKER / CRISIS (Fundo / Crise): 0.65x a 0.75x (~25% a 35% de redução)
 *    - RECOVERY / FAILED (Recuperação / Administração): 0.60x a 0.70x (~30% a 40% de redução)
 * 3. Piso mínimo de mercado (MARKET SALARY FLOOR):
 *    - O salário NUNCA cai abaixo de um piso coerente com o overall, experiência e status do piloto.
 *    - Piloto de elite (ex: overall 85+) não aceita salário de rookie apenas porque a equipe está em crise.
 * 4. Papel contratual:
 *    - PRIMARY_1 / PRIMARY_2: titulares completos.
 *    - RESERVE: piloto de reserva tem fator base ~0.40x.
 *    - ACADEMY / DEVELOPMENT: vínculo de formação ~0.20x a 0.25x.
 * 5. Experiência e idade:
 *    - Veteranos possuem maior expectativa de estabilidade e piso que novatos de mesmo overall.
 * 6. Aplicado ESTRITAMENTE a novos contratos, propostas futuras e renovações.
 *    - Contratos vigentes e histórico permanecem INTACTOS.
 * 7. Paridade Jogador x IA:
 *    - A mesma regra se aplica ao jogador e à IA com base na posição, orçamento e status financeiro.
 */

import { AiFinancialStatus } from '@/services/aiSolvencyService'

export type TeamSalaryTierId = 'TOP' | 'MIDFIELD' | 'SMALL' | 'CRISIS' | 'RECOVERY'

export interface TeamSalaryTierConfig {
  tierId: TeamSalaryTierId
  label: string
  /**
   * Modulador salarial canônico aplicado à expectativa base da equipe
   * Ex: TOP = 1.00, SMALL = 0.80 (-20%), CRISIS = 0.70 (-30%), RECOVERY = 0.65 (-35%)
   */
  marketSalaryFactor: number
  /**
   * Faixa indicativa de redução esperada em relação ao padrão irrestrito
   */
  targetReductionPctRange: {
    min: number
    max: number
  }
  /**
   * Teto salarial máximo recomendado por assento para este tier (USD/ano)
   * Evita que equipes em crise/pequenas se comprometam com contratos impagáveis
   */
  maxRecommendedSeatSalary: number
}

export interface DriverRoleSalaryMultipliers {
  PRIMARY_1: number
  PRIMARY_2: number
  RESERVE: number
  ACADEMY: number
}

export interface TeamSalaryMarketConfig {
  defaultTier: TeamSalaryTierId
  tiers: Record<TeamSalaryTierId, TeamSalaryTierConfig>
  roleMultipliers: DriverRoleSalaryMultipliers
  baseSalaryMultiplierPerOverall: number
}

/**
 * Tabela canônica de fatores salariais de mercado por tier (TEAM_SALARY_MARKET_FACTOR)
 */
export const TEAM_SALARY_MARKET_CONFIG: TeamSalaryMarketConfig = {
  defaultTier: 'MIDFIELD',
  tiers: {
    TOP: {
      tierId: 'TOP',
      label: 'Equipe de Ponta (Top Tier)',
      marketSalaryFactor: 1.0, // 0% de corte — ponta paga valor de mercado pleno
      targetReductionPctRange: { min: 0, max: 0 },
      maxRecommendedSeatSalary: 35_000_000,
    },
    MIDFIELD: {
      tierId: 'MIDFIELD',
      label: 'Pelotão Intermediário Saudável (Midfield)',
      marketSalaryFactor: 0.95, // ~5% de modulação técnica
      targetReductionPctRange: { min: 0, max: 10 },
      maxRecommendedSeatSalary: 16_000_000,
    },
    SMALL: {
      tierId: 'SMALL',
      label: 'Equipe Pequena Saudável (Small Team)',
      marketSalaryFactor: 0.8, // -20% (faixa-alvo 15%–25%)
      targetReductionPctRange: { min: 15, max: 25 },
      maxRecommendedSeatSalary: 6_000_000,
    },
    CRISIS: {
      tierId: 'CRISIS',
      label: 'Fundo de Grid / Equipe em Crise (Backmarker)',
      marketSalaryFactor: 0.7, // -30% (faixa-alvo 25%–35%)
      targetReductionPctRange: { min: 25, max: 35 },
      maxRecommendedSeatSalary: 4_000_000,
    },
    RECOVERY: {
      tierId: 'RECOVERY',
      label: 'Recuperação Financeira / Administração Judicial',
      marketSalaryFactor: 0.65, // -35% (faixa-alvo 30%–40%)
      targetReductionPctRange: { min: 30, max: 40 },
      maxRecommendedSeatSalary: 2_500_000,
    },
  },
  roleMultipliers: {
    PRIMARY_1: 1.0,
    PRIMARY_2: 0.9,
    RESERVE: 0.4,
    ACADEMY: 0.2,
  },
  baseSalaryMultiplierPerOverall: 160_000,
}

/**
 * Resolve o tier salarial de uma equipe a partir de suas métricas esportivas, orçamentárias e de solvência.
 */
export function resolveTeamSalaryTier(params: {
  teamId?: string
  profileId?: string
  position?: number
  annualBudget?: number
  financialStatus?: AiFinancialStatus | string
  underAdministration?: boolean
}): TeamSalaryTierId {
  const { profileId, position, annualBudget, financialStatus, underAdministration } = params

  // 1. Regime de emergência / recuperação / falência tem prioridade máxima
  if (underAdministration || financialStatus === 'FAILED' || financialStatus === 'RECOVERY') {
    return 'RECOVERY'
  }
  if (financialStatus === 'DISTRESSED' || profileId === 'CRISIS_TEAM' || profileId === 'CRISIS') {
    return 'CRISIS'
  }

  // 2. Mapeamento por perfil direto de auditoria
  if (profileId === 'TOP_TEAM' || profileId === 'TOP') return 'TOP'
  if (profileId === 'MIDFIELD_TEAM' || profileId === 'MIDFIELD') return 'MIDFIELD'
  if (profileId === 'SMALL_TEAM' || profileId === 'SMALL') return 'SMALL'

  // 3. Posição no campeonato de construtores
  if (position !== undefined && position > 0) {
    if (position <= 3) return 'TOP'
    if (position <= 6) return 'MIDFIELD'
    if (position <= 8) return 'SMALL'
    return 'CRISIS'
  }

  // 4. Orçamento anual
  if (annualBudget !== undefined) {
    if (annualBudget >= 80_000_000) return 'TOP'
    if (annualBudget >= 45_000_000) return 'MIDFIELD'
    if (annualBudget >= 25_000_000) return 'SMALL'
    return 'CRISIS'
  }

  // 5. Status financeiro de observação
  if (financialStatus === 'WATCH') {
    return 'SMALL'
  }

  return TEAM_SALARY_MARKET_CONFIG.defaultTier
}

/**
 * Obtém a configuração do tier salarial
 */
export function getTeamSalaryTierConfig(tierId: TeamSalaryTierId): TeamSalaryTierConfig {
  return TEAM_SALARY_MARKET_CONFIG.tiers[tierId] ?? TEAM_SALARY_MARKET_CONFIG.tiers.MIDFIELD
}

/**
 * Calcula o piso de mercado mínimo e irredutível para um piloto com base no seu overall e experiência.
 * Um piloto de elite (ex: overall 85) tem piso inegociável para impedir salários irrealistas.
 */
export function calculateDriverMarketSalaryFloor(params: {
  overall: number
  role: 'PRIMARY_1' | 'PRIMARY_2' | 'RESERVE' | 'ACADEMY'
  age?: number
  isElite?: boolean
}): number {
  const { overall, role, age = 26 } = params
  const roleFactor = TEAM_SALARY_MARKET_CONFIG.roleMultipliers[role] ?? 1.0

  // Pilotos de elite (overall >= 84) possuem piso estrutural alto
  if (overall >= 88) {
    // Super-elite (Verstappen, Hamilton, Alonso)
    return Math.round(18_000_000 * roleFactor)
  }
  if (overall >= 84) {
    // Elite (Norris, Leclerc, Russell, Piastri)
    return Math.round(10_000_000 * roleFactor)
  }
  if (overall >= 78) {
    // Piloto sênior estabelecido
    return Math.round(4_000_000 * roleFactor)
  }
  if (overall >= 70) {
    // Piloto regular de grid
    return Math.round(1_800_000 * roleFactor)
  }

  // Novatos e reservas jovens (overall < 70)
  const rookieMin = age < 23 ? 500_000 : 800_000
  return Math.round(rookieMin * roleFactor)
}

/**
 * Calcula a expectativa de salário modulada para uma equipe específica em um novo contrato ou renovação.
 * Combina qualidade do piloto, papel, fator de mercado da equipe e piso inviolável.
 */
export function calculateTeamModulatedSalary(params: {
  baseExpectedSalary: number
  overall: number
  role: 'PRIMARY_1' | 'PRIMARY_2' | 'RESERVE' | 'ACADEMY'
  teamTierId: TeamSalaryTierId
  age?: number
}): {
  modulatedSalary: number
  salaryFloor: number
  appliedFactor: number
  tierId: TeamSalaryTierId
  isFloorProtected: boolean
} {
  const { baseExpectedSalary, overall, role, teamTierId, age = 26 } = params
  const tierConfig = getTeamSalaryTierConfig(teamTierId)
  const appliedFactor = tierConfig.marketSalaryFactor

  // 1. Aplicação do fator da equipe
  const rawSalary = Math.round(baseExpectedSalary * appliedFactor)

  // 2. Proteção por piso de mercado do piloto
  const salaryFloor = calculateDriverMarketSalaryFloor({ overall, role, age })
  const isFloorProtected = rawSalary < salaryFloor
  const modulatedSalary = Math.max(salaryFloor, rawSalary)

  return {
    modulatedSalary,
    salaryFloor,
    appliedFactor,
    tierId: teamTierId,
    isFloorProtected,
  }
}
