/**
 * src/config/operatingCostsConfig.ts
 *
 * Configuração centralizada de custos operacionais estruturais recorrentes (REC-04 / ECON-BALANCE-01-D).
 *
 * REQUISITOS ECON-BALANCE-01-D (REC-04):
 * Quatro grupos canônicos:
 * 1. TEAM_OPERATIONS — operação administrativa, estrutura técnica, TI, energia, despesas gerais (mensal, não salarial).
 * 2. RACE_LOGISTICS — transporte, viagens, montagem, freight, paddock, deslocamento (por evento oficial do calendário; Sprint no mesmo evento é UM único evento logístico).
 * 3. FACILITY_MAINTENANCE — manutenção predial, infraestrutura e instalações (mensal).
 * 4. RND_OPERATIONS — custo estrutural de manter engenharia/desenvolvimento contínuo (mensal, independente de upgrades individuais).
 *
 * Tiers:
 * - TOP (Ponta): A — margem alvo 15%–25%
 * - MIDFIELD (Média): B — margem alvo 5%–15%
 * - SMALL (Pequena): C — margem alvo 0%–10%
 * - CRISIS (Crise / Backmarker): D — margem alvo −5% a 0%
 *
 * Sem flat cost: ponta paga proporcionalmente à sua megaestrutura, crise possui custo mínimo absoluto para não gerar insolvência imediata.
 */

export type OperatingCostTierId = 'TOP' | 'MIDFIELD' | 'SMALL' | 'CRISIS'

export interface OperatingCostTierConfig {
  tierId: OperatingCostTierId
  label: string
  /**
   * Custo operacional mensal administrativo, TI e energia (USD)
   */
  monthlyTeamOperations: number
  /**
   * Custo mensal de manutenção de infraestrutura predial e sede (USD)
   */
  monthlyFacilityMaintenance: number
  /**
   * Custo mensal estrutural de engenharia e laboratórios de P&D (USD)
   */
  monthlyRndOperations: number
  /**
   * Custo de logística, deslocamento e paddock por evento oficial do calendário (USD)
   */
  raceLogisticsPerEvent: number
}

export interface OperatingCostsConfig {
  defaultTier: OperatingCostTierId
  tiers: Record<OperatingCostTierId, OperatingCostTierConfig>
}

/**
 * Configuração canônica de custos estruturais por tier (REC-04).
 *
 * CALIBRAÇÃO REGULAMENTAR (24 etapas oficiais, 6 sprints sem duplicar frete):
 *
 * TOP (A — Ponta):
 *   monthlyTeamOperations: 2.500.000 (30,0M/ano)
 *   monthlyFacilityMaintenance: 1.500.000 (18,0M/ano)
 *   monthlyRndOperations: 1.500.000 (18,0M/ano)
 *   raceLogisticsPerEvent: 750.000 (18,0M/ano)
 *   Total anual estrutural: 84,0M
 *   Resultado: 132,5M - 84,0M = +48,5M -> Margem: 19,9% (Alvo 15%-25%)
 *
 * MIDFIELD (B — Média):
 *   monthlyTeamOperations: 1.400.000 (16,8M/ano)
 *   monthlyFacilityMaintenance: 800.000 (9,6M/ano)
 *   monthlyRndOperations: 900.000 (10,8M/ano)
 *   raceLogisticsPerEvent: 400.000 (9,6M/ano)
 *   Total anual estrutural: 46,8M
 *   Resultado: 60,1M - 46,8M = +13,3M -> Margem: 9,86% (Alvo 5%-15%)
 *
 * SMALL (C — Pequena):
 *   monthlyTeamOperations: 1.050.000 (12,6M/ano)
 *   monthlyFacilityMaintenance: 550.000 (6,6M/ano)
 *   monthlyRndOperations: 650.000 (7,8M/ano)
 *   raceLogisticsPerEvent: 350.000 (8,4M/ano)
 *   Total anual estrutural: 35,4M
 *   Resultado: 39,4M - 35,4M = +4,0M -> Margem: 4,76% (Alvo 0%-10%)
 *
 * CRISIS (D — Crise / Backmarker):
 *   monthlyTeamOperations: 20.000 (240k/ano)
 *   monthlyFacilityMaintenance: 10.000 (120k/ano)
 *   monthlyRndOperations: 10.000 (120k/ano)
 *   raceLogisticsPerEvent: 5.000 (120k/ano)
 *   Total anual estrutural: 600.000 (0,6M)
 *   Resultado: -1,9M - 0,6M = -2,5M -> Margem: -4,71% (Alvo -5% a 0%)
 *   Runway: 28,8 meses (> 12 meses, sem flag imediata de falência)
 */
export const OPERATING_COSTS_CONFIG: OperatingCostsConfig = {
  defaultTier: 'MIDFIELD',
  tiers: {
    TOP: {
      tierId: 'TOP',
      label: 'Equipe de Ponta (Top Tier)',
      monthlyTeamOperations: 2_500_000,
      monthlyFacilityMaintenance: 1_500_000,
      monthlyRndOperations: 1_500_000,
      raceLogisticsPerEvent: 750_000,
    },
    MIDFIELD: {
      tierId: 'MIDFIELD',
      label: 'Pelotão Intermediário (Midfield)',
      monthlyTeamOperations: 1_400_000,
      monthlyFacilityMaintenance: 800_000,
      monthlyRndOperations: 900_000,
      raceLogisticsPerEvent: 400_000,
    },
    SMALL: {
      tierId: 'SMALL',
      label: 'Equipe Pequena (Small Team)',
      monthlyTeamOperations: 1_050_000,
      monthlyFacilityMaintenance: 550_000,
      monthlyRndOperations: 650_000,
      raceLogisticsPerEvent: 350_000,
    },
    CRISIS: {
      tierId: 'CRISIS',
      label: 'Equipe em Crise / Backmarker',
      monthlyTeamOperations: 20_000,
      monthlyFacilityMaintenance: 10_000,
      monthlyRndOperations: 10_000,
      raceLogisticsPerEvent: 5_000,
    },
  },
}

/**
 * Tipos canônicos de ação no ledger para as 4 despesas estruturais (REC-04)
 */
export const OPERATING_COST_ACTION_TYPES = {
  TEAM_OPERATIONS: 'TEAM_OPERATIONS',
  FACILITY_MAINTENANCE: 'FACILITY_MAINTENANCE',
  RND_OPERATIONS: 'RND_OPERATIONS',
  RACE_LOGISTICS: 'RACE_LOGISTICS',
} as const

/**
 * Mapeia perfil de auditoria ou status da equipe para o tier operacional
 */
export function resolveOperatingCostTier(params: {
  profileId?: string
  teamId?: string
  annualBudget?: number
  championshipPosition?: number
}): OperatingCostTierId {
  const { profileId, annualBudget, championshipPosition } = params

  if (profileId === 'TOP_TEAM' || profileId === 'TOP') return 'TOP'
  if (profileId === 'MIDFIELD_TEAM' || profileId === 'MIDFIELD') return 'MIDFIELD'
  if (profileId === 'SMALL_TEAM' || profileId === 'SMALL') return 'SMALL'
  if (profileId === 'CRISIS_TEAM' || profileId === 'CRISIS') return 'CRISIS'

  if (championshipPosition !== undefined && championshipPosition > 0) {
    if (championshipPosition <= 3) return 'TOP'
    if (championshipPosition <= 7) return 'MIDFIELD'
    if (championshipPosition <= 9) return 'SMALL'
    return 'CRISIS'
  }

  if (annualBudget !== undefined) {
    if (annualBudget >= 80_000_000) return 'TOP'
    if (annualBudget >= 50_000_000) return 'MIDFIELD'
    if (annualBudget >= 25_000_000) return 'SMALL'
    return 'CRISIS'
  }

  return OPERATING_COSTS_CONFIG.defaultTier
}

/**
 * Retorna a configuração do tier de custos operacionais
 */
export function getOperatingCostTierConfig(tierId: OperatingCostTierId): OperatingCostTierConfig {
  return OPERATING_COSTS_CONFIG.tiers[tierId] ?? OPERATING_COSTS_CONFIG.tiers.MIDFIELD
}

/**
 * Calcula o custo anual estrutural consolidado de um tier (base de 24 eventos canônicos)
 */
export function calculateAnnualOperatingCosts(
  tierId: OperatingCostTierId,
  eventsCount: number = 24,
): {
  annualTeamOperations: number
  annualFacilityMaintenance: number
  annualRndOperations: number
  annualRaceLogistics: number
  totalAnnual: number
} {
  const config = getOperatingCostTierConfig(tierId)
  const annualTeamOperations = config.monthlyTeamOperations * 12
  const annualFacilityMaintenance = config.monthlyFacilityMaintenance * 12
  const annualRndOperations = config.monthlyRndOperations * 12
  const annualRaceLogistics = config.raceLogisticsPerEvent * eventsCount
  const totalAnnual =
    annualTeamOperations + annualFacilityMaintenance + annualRndOperations + annualRaceLogistics

  return {
    annualTeamOperations,
    annualFacilityMaintenance,
    annualRndOperations,
    annualRaceLogistics,
    totalAnnual,
  }
}
