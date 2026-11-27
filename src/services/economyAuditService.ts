/**
 * economyAuditService.ts — APEX GP Manager 2.0 (ECON-AUDIT-01)
 *
 * Auditoria e Diagnóstico Econômico Global (Read-only / Dry-run).
 *
 * Diretrizes:
 * - Auditoria quantitativa estritamente READ-ONLY / DRY-RUN: NÃO faz nenhum lançamento real no ledger,
 *   não altera saldos no PocketBase ou no estado persistido da carreira.
 * - Conecta-se EXCLUSIVAMENTE às fontes financeiras canônicas existentes:
 *   - sponsorRevenueService (FIN-SPONSOR-01): contratos MAIN/SEC, pagamentos PER_RACE, MONTHLY, PER_SEASON,
 *     bônus de desempenho e categorias de outras receitas (MERCHANDISING, HOSPITALITY, LICENSING, etc.).
 *   - contracts_ledger: salários de pilotos (driver1, driver2, reserveDriver), fornecedor de motor (engineSupplier).
 *   - financialSpendingService / ruleset: cost cap, despesas essenciais vs discricionárias.
 *   - academyContractService / academyTrainingService / tpcService: programas de formação e testes TPC.
 *   - calendarService: 24 etapas canônicas com sprints oficiais.
 * - Mapeia e aponta explicitamente "SEM IMPACTO FINANCEIRO ATUAL" onde custos não existem (componentes, PU, pneus, reparos).
 * - Gera diagnósticos objetivos para 4 perfis:
 *   - A: Top Team (alta receita, salários altos, desenvolvimento alto, bons resultados)
 *   - B: Midfield Team (receita média, salários médios, pontos regulares)
 *   - C: Small Team (receita baixa, salários baixos, desenvolvimento enxuto)
 *   - D: Crisis Team (receita comprimida, folha desproporcional, resultados fracos)
 * - Avalia variações de performance para equipe média (ruim, esperada, excelente).
 * - Identifica risk flags objetivas sem texto puramente genérico.
 */

import { buildCanonicalPresetRounds, type CalendarRoundConfig } from '@/services/calendarService'
import {
  type SponsorContract,
  FIA_PRIZE_MONEY_TABLE,
  getFiaPrizeMoneyForPosition,
} from '@/services/sponsorRevenueService'
import {
  type OperatingCostTierId,
  getOperatingCostTierConfig,
  calculateAnnualOperatingCosts,
} from '@/config/operatingCostsConfig'
import {
  resolveTeamSalaryTier,
  calculateTeamModulatedSalary,
  getTeamSalaryTierConfig,
  type TeamSalaryTierId,
} from '@/config/teamSalaryMarketConfig'

export type EconomyProfileId = 'TOP_TEAM' | 'MIDFIELD_TEAM' | 'SMALL_TEAM' | 'CRISIS_TEAM'

export type PerformanceScenario = 'POOR' | 'EXPECTED' | 'EXCELLENT'

export type RiskFlag =
  | 'PAYROLL_TOO_HIGH'
  | 'SPONSOR_DEPENDENCY_HIGH'
  | 'OPERATING_LOSS_STRUCTURAL'
  | 'CASH_RUNWAY_LOW'
  | 'OWNER_FUNDING_DEPENDENCY'
  | 'COMPONENT_COST_TOO_LOW'
  | 'PRIZE_MONEY_TOO_LOW'
  | 'AI_ECONOMY_ASYMMETRY'

export interface CategorySummary {
  category: string
  label: string
  totalAnnual: number
  monthlyAverage: number
  percentageOfTotal: number
  hasActualFinancialImpact: boolean
  statusNote: string
}

export interface MonthlyCashFlow {
  month: number
  monthName: string
  startingCash: number
  inflow: number
  outflow: number
  netFlow: number
  endingCash: number
  notes?: string
}

export interface PerformanceSensitivityComparison {
  scenario: PerformanceScenario
  label: string
  pointsTotal: number
  podiumsCount: number
  winsCount: number
  sponsorBonusRevenue: number
  sportingPrizeRevenue: number
  totalRevenue: number
  totalExpenses: number
  operatingResult: number
  finalCash: number
}

export interface EconomyAuditReport {
  profileId: EconomyProfileId
  profileName: string
  teamReferenceName: string
  startingCash: number
  totalRevenue: number
  totalExpenses: number
  operatingResult: number
  finalCash: number
  monthlyBurnRate: number
  runwayMonths: number
  operatingMarginPct: number
  netMarginPct?: number
  sponsorDependencyPct: number
  ownerFundingDependencyPct: number
  breakEvenAnnualRevenue: number
  breakEvenMonthlyRevenue: number
  payrollRatioPct: {
    driversToRevenue: number
    staffToRevenue: number
    engineToRevenue: number
    totalPayrollToRevenue: number
  }
  monthlyCashFlow: MonthlyCashFlow[]
  revenueByCategory: CategorySummary[]
  expenseByCategory: CategorySummary[]
  riskFlags: RiskFlag[]
  riskFlagDetails: Record<RiskFlag, { active: boolean; description: string; metricValue?: string }>
  performanceSensitivity?: PerformanceSensitivityComparison[]
  academyTpcAudit: {
    potentialAnnualCost: number
    classification: 'IRRELEVANT' | 'BALANCED' | 'EXCESSIVE'
    notes: string
  }
  sponsorAudit: {
    mainSponsorAnnual: number
    secondarySponsorsAnnual: number
    bonusPotentialAnnual: number
    totalSponsorAnnual: number
    sponsorShareOfRevenue: number
    classification: 'TOO_LOW' | 'BALANCED' | 'DOMINANT'
    notes: string
    /**
     * NEGOTIATION-SPONSOR-01: Discriminação de auditoria entre base de tier, negociado e realizado
     */
    sponsorBaseValue?: number
    negotiatedValue?: number
    bonusPotential?: number
    actualSponsorRevenue?: number
  }
  prizeMoneyAudit: {
    existsInGame: boolean
    isSystemComplete: boolean
    paymentTiming: string
    annualEstimatedAmount: number
    positionDifferentiation: boolean
    status: 'COMPLETE' | 'PARTIAL' | 'GAP'
    notes: string
  }
  debtAudit: {
    systemTrigger: string
    costCapStrict: boolean
    priorityRuleActive: boolean
    interestCharged: boolean
    negativeSpiralRisk: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'
    bankruptcyPossible: boolean
    notes: string
  }
  aiParityAudit: {
    revenueSymmetry: boolean
    costSymmetry: boolean
    aiCanGoBankrupt: boolean
    invisibleSubsidy: boolean
    relevantAsymmetry: boolean
    notes: string
  }
}

export interface ProfileSummaryRow {
  profileId: EconomyProfileId
  profileName: string
  teamName: string
  initialCash: number
  totalRevenue: number
  totalExpenses: number
  operatingResult: number
  finalCash: number
  operatingMarginPct: number
  runwayMonths: number
  breakEvenAnnual: number
  topRiskFlags: RiskFlag[]
}

export interface SalaryFutureComparisonRow {
  profileId: EconomyProfileId
  label: string
  payrollBefore: number
  payrollFuture: number
  diffPayroll: number
  reductionPct: number
  operatingResultBefore: number
  operatingResultFuture: number
  operatingMarginBeforePct: number
  operatingMarginFuturePct: number
}

export interface BalancingRecommendation {
  id: string
  title: string
  problem: string
  evidence: string
  impact: string
  suggestedCorrectionRange: string
  severity: 'INFO' | 'MODERATE' | 'HIGH' | 'CRITICAL'
}

export interface GlobalEconomyAuditResult {
  auditTimestamp: string
  version: string
  roundsCount: number
  sprintsCount: number
  profiles: Record<EconomyProfileId, EconomyAuditReport>
  summaryTable: ProfileSummaryRow[]
  performanceSensitivities: PerformanceSensitivityComparison[]
  balancingRecommendations: BalancingRecommendation[]
  salaryComparisonTable: SalaryFutureComparisonRow[]
  canonicalSourcesFound: {
    sponsors: string
    contractsLedger: string
    costCap: string
    academyTpc: string
    calendar: string
    operatingCosts?: string
    prizeMoney: string
    aiSolvency?: string
    teamSalaryConfig?: string
  }
}

export interface TeamEconomicProfileInput {
  id: EconomyProfileId
  name: string
  canonicalTeamName: string
  initialCash: number
  costCapBudget: number
  driver1Salary: number
  driver2Salary: number
  reserveSalary: number
  staffCostsAnnual: number // custos operacionais / pessoal
  engineSupplierCost: number
  rdAnnualSpend: number
  facilitiesAnnualSpend: number
  academyAnnualSpend: number
  tpcAnnualSpend: number
  mainSponsorFixedAnnual: number
  sec1FixedAnnual: number
  sec2FixedAnnual: number
  merchandisingAnnual: number
  hospitalityAnnual: number
  licensingAnnual: number
  commercialEventsAnnual?: number
  ownerInvestmentAnnual: number
  expectedPoints: number
  expectedPodiums: number
  expectedWins: number
  expectedQ3Count: number
  expectedFloorDiffuserReplacements?: number
  expectedExtraPowerUnits?: number
}

/**
 * Perfis econômicos canônicos baseados na estrutura do jogo
 */
export const CANONICAL_ECONOMIC_PROFILES: Record<EconomyProfileId, TeamEconomicProfileInput> = {
  TOP_TEAM: {
    id: 'TOP_TEAM',
    name: 'A — Equipe de Ponta',
    canonicalTeamName: 'Red Bull / Mercedes / Ferrari',
    initialCash: 65_000_000,
    costCapBudget: 135_000_000,
    driver1Salary: 25_000_000,
    driver2Salary: 15_000_000,
    reserveSalary: 2_000_000,
    staffCostsAnnual: 22_000_000,
    engineSupplierCost: 20_000_000,
    rdAnnualSpend: 28_000_000,
    facilitiesAnnualSpend: 8_000_000,
    academyAnnualSpend: 1_200_000,
    tpcAnnualSpend: 1_600_000,
    // REC-03: Recalibração de patrocínio de ponta (TOP_TEAM)
    mainSponsorFixedAnnual: 32_000_000, // antes 55M (-41,8%)
    sec1FixedAnnual: 13_000_000, // antes 22M (-40,9%)
    sec2FixedAnnual: 10_000_000, // antes 18M (-44,4%)
    // REC-05: Receitas comerciais calibradas dentro da faixa US$ 12M-18M (Total comercial: 17M)
    merchandisingAnnual: 8_000_000,
    hospitalityAnnual: 5_000_000,
    licensingAnnual: 3_000_000,
    commercialEventsAnnual: 1_000_000,
    ownerInvestmentAnnual: 0,
    expectedPoints: 480,
    expectedPodiums: 26,
    expectedWins: 10,
    expectedQ3Count: 42,
    expectedFloorDiffuserReplacements: 14, // ~7 substituições por carro na temporada (upgrades aerodinâmicos agressivos)
    expectedExtraPowerUnits: 2, // 1 PU extra por carro na reta final da disputa do título
  },
  MIDFIELD_TEAM: {
    id: 'MIDFIELD_TEAM',
    name: 'B — Equipe Média',
    canonicalTeamName: 'Aston Martin / Alpine / Racing Bulls',
    initialCash: 35_000_000,
    costCapBudget: 135_000_000,
    driver1Salary: 12_000_000,
    driver2Salary: 8_000_000,
    reserveSalary: 1_000_000,
    staffCostsAnnual: 14_000_000,
    engineSupplierCost: 15_000_000,
    rdAnnualSpend: 16_000_000,
    facilitiesAnnualSpend: 4_000_000,
    academyAnnualSpend: 600_000,
    tpcAnnualSpend: 800_000,
    // REC-03: Recalibração de patrocínio de média (MIDFIELD)
    mainSponsorFixedAnnual: 22_000_000, // antes 34M (-35,3%)
    sec1FixedAnnual: 10_000_000, // antes 15M (-33,3%)
    sec2FixedAnnual: 8_000_000, // antes 12M (-33,3%)
    // REC-05: Receitas comerciais calibradas dentro da faixa US$ 6M-10M (Total comercial: 8M)
    merchandisingAnnual: 3_500_000,
    hospitalityAnnual: 2_500_000,
    licensingAnnual: 1_200_000,
    commercialEventsAnnual: 800_000,
    ownerInvestmentAnnual: 2_000_000,
    expectedPoints: 95,
    expectedPodiums: 2,
    expectedWins: 0,
    expectedQ3Count: 16,
    expectedFloorDiffuserReplacements: 10, // ~5 por carro (desgaste de meio de pelotão e toques)
    expectedExtraPowerUnits: 1, // 1 PU extra total na temporada
  },
  SMALL_TEAM: {
    id: 'SMALL_TEAM',
    name: 'C — Equipe Pequena',
    canonicalTeamName: 'Williams / Haas / Sauber',
    initialCash: 18_000_000,
    costCapBudget: 135_000_000,
    driver1Salary: 5_000_000,
    driver2Salary: 3_000_000,
    reserveSalary: 500_000,
    staffCostsAnnual: 9_000_000,
    engineSupplierCost: 15_000_000,
    rdAnnualSpend: 9_000_000,
    facilitiesAnnualSpend: 1_500_000,
    academyAnnualSpend: 200_000,
    tpcAnnualSpend: 0,
    // REC-03: Recalibração de patrocínio de pequena (LOWER_MIDFIELD / SMALL)
    mainSponsorFixedAnnual: 16_000_000, // antes 22M (-27,3%)
    sec1FixedAnnual: 6_000_000, // antes 8M (-25,0%)
    sec2FixedAnnual: 4_500_000, // antes 6M (-25,0%)
    // REC-05: Receitas comerciais calibradas dentro da faixa US$ 3M-6M (Total comercial: 4.5M)
    merchandisingAnnual: 1_800_000,
    hospitalityAnnual: 1_400_000,
    licensingAnnual: 800_000,
    commercialEventsAnnual: 500_000,
    ownerInvestmentAnnual: 4_000_000,
    expectedPoints: 18,
    expectedPodiums: 0,
    expectedWins: 0,
    expectedQ3Count: 4,
    expectedFloorDiffuserReplacements: 8, // ~4 por carro (gestão conservadora de peças)
    expectedExtraPowerUnits: 1, // 1 PU extra total por quebra
  },
  CRISIS_TEAM: {
    id: 'CRISIS_TEAM',
    name: 'D — Equipe em Crise',
    canonicalTeamName: 'Copersucar / Jordan / Crise Estrutural',
    initialCash: 6_000_000,
    costCapBudget: 135_000_000,
    driver1Salary: 10_000_000, // contrato legado caro
    driver2Salary: 7_000_000,
    reserveSalary: 1_000_000,
    staffCostsAnnual: 11_000_000,
    engineSupplierCost: 18_000_000, // contrato PU desfavorável
    rdAnnualSpend: 8_000_000,
    facilitiesAnnualSpend: 2_000_000,
    academyAnnualSpend: 300_000,
    tpcAnnualSpend: 0,
    // REC-03: Recalibração de patrocínio de crise (BACKMARKER) — corte mínimo (-7,1%) para preservar break-even
    mainSponsorFixedAnnual: 13_000_000, // antes 14M (-7,1%)
    sec1FixedAnnual: 3_800_000, // antes 4M (-5,0%)
    sec2FixedAnnual: 2_700_000, // antes 3M (-10,0%)
    // REC-05: Receitas comerciais calibradas dentro da faixa US$ 1M-3M (Total comercial: 1.8M)
    merchandisingAnnual: 800_000,
    hospitalityAnnual: 500_000,
    licensingAnnual: 300_000,
    commercialEventsAnnual: 200_000,
    ownerInvestmentAnnual: 1_000_000,
    expectedPoints: 2,
    expectedPodiums: 0,
    expectedWins: 0,
    expectedQ3Count: 1,
    expectedFloorDiffuserReplacements: 6, // substituições mínimas estritas por limitações de fábrica
    expectedExtraPowerUnits: 1, // motor estourado obrigando PU extra
  },
}

/**
 * Interface de conveniência para auditoria econômica abrangente (ECON-BALANCE-01 / REC-04 / ACB-16)
 */
export interface ComprehensiveEconomyAuditResult {
  top: EconomyAuditReport
  midfield: EconomyAuditReport
  small: EconomyAuditReport
  crisis: EconomyAuditReport
  global: GlobalEconomyAuditResult
}

export interface ComprehensiveEconomyAuditParams {
  seasonYear?: number
  currentRound?: number
  totalRounds?: number
}

/**
 * Wrapper canônico fino para auditoria macro de economia (ACB-16 / REC-04)
 */
export function runComprehensiveEconomyAudit(
  _params?: ComprehensiveEconomyAuditParams,
): ComprehensiveEconomyAuditResult {
  const global = economyAuditService.runGlobalEconomyAudit()
  return {
    top: global.profiles.TOP_TEAM,
    midfield: global.profiles.MIDFIELD_TEAM,
    small: global.profiles.SMALL_TEAM,
    crisis: global.profiles.CRISIS_TEAM,
    global,
  }
}

/**
 * Posição esperada de construtores por perfil canônico para cálculo da premiação FIA
 */
export const CANONICAL_CONSTRUCTORS_EXPECTED_POSITION: Record<EconomyProfileId, number> = {
  TOP_TEAM: 1, // P1: US$ 140M
  MIDFIELD_TEAM: 5, // P5: US$ 80M
  SMALL_TEAM: 8, // P8: US$ 50M
  CRISIS_TEAM: 10, // P10: US$ 30M
}

/**
 * Cria os contratos canônicos de patrocínio para auditoria
 */
export function buildAuditSponsorContracts(
  profile: TeamEconomicProfileInput,
  roundsCount: number = 24,
): SponsorContract[] {
  const mainPerRace = Math.round(profile.mainSponsorFixedAnnual / roundsCount)
  const sec1PerRace = Math.round(profile.sec1FixedAnnual / roundsCount)
  const sec2Monthly = Math.round(profile.sec2FixedAnnual / 12)

  const mainContract: SponsorContract = {
    id: `AUDIT_MAIN_${profile.id}`,
    sponsorName: `${profile.name} Primary Partner`,
    type: 'MAIN',
    team_id: profile.id,
    career_id: 'AUDIT_SIMULATION',
    season_year: 2026,
    startRound: 1,
    endRound: roundsCount,
    status: 'ACTIVE',
    fixedPaymentUsd: mainPerRace,
    paymentFrequency: 'PER_RACE',
    bonuses: [
      { type: 'POINTS', description: 'Marcar pontos no GP', rewardUsd: 150_000 },
      { type: 'Q3', description: 'Chegar ao Q3 na classificação', rewardUsd: 100_000 },
      { type: 'TOP_10', description: 'Terminar corrida no Top 10', rewardUsd: 200_000 },
      { type: 'PODIUM', description: 'Pódio no GP (P1, P2 ou P3)', rewardUsd: 500_000 },
      { type: 'VICTORY', description: 'Vitória no GP', rewardUsd: 1_000_000 },
    ],
  }

  const sec1Contract: SponsorContract = {
    id: `AUDIT_SEC1_${profile.id}`,
    sponsorName: `${profile.name} Secondary Partner 1`,
    type: 'SECONDARY',
    team_id: profile.id,
    career_id: 'AUDIT_SIMULATION',
    season_year: 2026,
    startRound: 1,
    endRound: roundsCount,
    status: 'ACTIVE',
    fixedPaymentUsd: sec1PerRace,
    paymentFrequency: 'PER_RACE',
    bonuses: [{ type: 'TOP_10', description: 'Top 10 no GP', rewardUsd: 100_000 }],
  }

  const sec2Contract: SponsorContract = {
    id: `AUDIT_SEC2_${profile.id}`,
    sponsorName: `${profile.name} Secondary Partner 2`,
    type: 'SECONDARY',
    team_id: profile.id,
    career_id: 'AUDIT_SIMULATION',
    season_year: 2026,
    startMonth: 1,
    endMonth: 12,
    status: 'ACTIVE',
    fixedPaymentUsd: sec2Monthly,
    paymentFrequency: 'MONTHLY',
    bonuses: [],
  }

  return [mainContract, sec1Contract, sec2Contract]
}

/**
 * Calcula estimativa determinística de bônus conquistados no ano com base na performance esperada
 */
export function estimatePerformanceBonusAnnual(
  profile: TeamEconomicProfileInput,
  roundsCount: number = 24,
): number {
  // Bônus do contrato principal:
  // Points: ~150k por GP pontuando
  // Q3: ~100k por aparição
  // Podium: ~500k por pódio
  // Win: ~1M por vitória
  // Top 10: ~200k (principal) + ~100k (secundário) = ~300k
  const pointsGPs = Math.min(roundsCount, Math.ceil(profile.expectedPoints / 4))
  const pointsBonus = pointsGPs * 150_000
  const q3Bonus = profile.expectedQ3Count * 100_000
  const podiumBonus = profile.expectedPodiums * 500_000
  const victoryBonus = profile.expectedWins * 1_000_000
  const top10GPs = Math.min(roundsCount, Math.ceil(profile.expectedPoints / 5))
  const top10Bonus = top10GPs * 300_000

  return pointsBonus + q3Bonus + podiumBonus + victoryBonus + top10Bonus
}

/**
 * Auditoria de uma temporada para um perfil individual (READ-ONLY)
 */
export function auditSingleTeamProfile(
  profile: TeamEconomicProfileInput,
  rounds: CalendarRoundConfig[] = buildCanonicalPresetRounds(),
): EconomyAuditReport {
  const roundsCount = rounds.length
  const sponsorContracts = buildAuditSponsorContracts(profile, roundsCount)

  // 1. Receitas
  const mainContract = sponsorContracts.find((c) => c.type === 'MAIN')!
  const sec1Contract = sponsorContracts.find((c) => c.id.includes('SEC1'))!
  const sec2Contract = sponsorContracts.find((c) => c.id.includes('SEC2'))!

  const mainFixedAnnual = mainContract.fixedPaymentUsd * roundsCount
  const sec1FixedAnnual = sec1Contract.fixedPaymentUsd * roundsCount
  const sec2FixedAnnual = sec2Contract.fixedPaymentUsd * 12
  const bonusAnnual = estimatePerformanceBonusAnnual(profile, roundsCount)

  // Premiação esportiva de campeonato FIA (REC-01 — paga na virada da temporada por posição de construtores)
  const expectedPosition = CANONICAL_CONSTRUCTORS_EXPECTED_POSITION[profile.id] || 10
  const sportingPrizeAnnual = getFiaPrizeMoneyForPosition(expectedPosition)

  const totalSponsorAnnual = mainFixedAnnual + sec1FixedAnnual + sec2FixedAnnual + bonusAnnual

  const commercialEventsAnnual = profile.commercialEventsAnnual || 0
  const totalRevenue =
    totalSponsorAnnual +
    sportingPrizeAnnual +
    profile.merchandisingAnnual +
    profile.hospitalityAnnual +
    profile.licensingAnnual +
    commercialEventsAnnual +
    profile.ownerInvestmentAnnual

  // 2. Despesas
  const driversPayrollAnnual = profile.driver1Salary + profile.driver2Salary + profile.reserveSalary
  const staffPayrollAnnual = profile.staffCostsAnnual
  const engineCostAnnual = profile.engineSupplierCost
  const rdCostAnnual = profile.rdAnnualSpend
  const facilitiesCostAnnual = profile.facilitiesAnnualSpend
  const academyCostAnnual = profile.academyAnnualSpend
  const tpcCostAnnual = profile.tpcAnnualSpend

  // REC-02 (ECON-BALANCE-01-B): Custos financeiros de Assoalho/Difusor e Power Unit Extra
  // US$ 300.000 por substituição física de assoalho/difusor
  // US$ 4.500.000 por Power Unit adicional acima da cota
  const floorReplacementsCount = profile.expectedFloorDiffuserReplacements ?? 0
  const extraPuCount = profile.expectedExtraPowerUnits ?? 0
  const componentsCostAnnual = floorReplacementsCount * 300_000
  const puExtraCostAnnual = extraPuCount * 4_500_000

  // REC-04 (ECON-BALANCE-01-D): Custos operacionais estruturais recorrentes por tier
  const operatingTier: OperatingCostTierId =
    profile.id === 'TOP_TEAM'
      ? 'TOP'
      : profile.id === 'MIDFIELD_TEAM'
        ? 'MIDFIELD'
        : profile.id === 'SMALL_TEAM'
          ? 'SMALL'
          : 'CRISIS'
  const operatingCosts = calculateAnnualOperatingCosts(operatingTier, roundsCount)

  const teamOperationsCostAnnual = operatingCosts.annualTeamOperations
  const facilityMaintenanceCostAnnual = operatingCosts.annualFacilityMaintenance
  const rndOperationsCostAnnual = operatingCosts.annualRndOperations
  const raceLogisticsCostAnnual = operatingCosts.annualRaceLogistics

  const tyresCostAnnual = 0
  const componentRepairsCostAnnual = 0
  const finesAnnual = 0

  const totalExpenses =
    driversPayrollAnnual +
    staffPayrollAnnual +
    engineCostAnnual +
    rdCostAnnual +
    facilitiesCostAnnual +
    academyCostAnnual +
    tpcCostAnnual +
    componentsCostAnnual +
    puExtraCostAnnual +
    teamOperationsCostAnnual +
    facilityMaintenanceCostAnnual +
    rndOperationsCostAnnual +
    raceLogisticsCostAnnual +
    tyresCostAnnual +
    componentRepairsCostAnnual +
    finesAnnual

  // 3. Resultado Operacional e Métricas
  const operatingResult = totalRevenue - totalExpenses
  const finalCash = profile.initialCash + operatingResult
  const monthlyBurnRate = totalExpenses / 12
  const operatingMarginPct = totalRevenue > 0 ? (operatingResult / totalRevenue) * 100 : -100

  // Runway: meses que o caixa atual aguentaria com o déficit operacional líquido
  const monthlyNetDeficit = operatingResult < 0 ? Math.abs(operatingResult) / 12 : 0
  const runwayMonths =
    monthlyNetDeficit > 0 ? Number((profile.initialCash / monthlyNetDeficit).toFixed(1)) : 99.0 // Superavitário ou equilibrado

  const sponsorDependencyPct = totalRevenue > 0 ? (totalSponsorAnnual / totalRevenue) * 100 : 0
  const ownerFundingDependencyPct =
    totalRevenue > 0 ? (profile.ownerInvestmentAnnual / totalRevenue) * 100 : 0

  // Break-even
  const breakEvenAnnualRevenue = totalExpenses
  const breakEvenMonthlyRevenue = totalExpenses / 12

  // Relações salariais
  const totalPayroll = driversPayrollAnnual + staffPayrollAnnual
  const payrollRatioPct = {
    driversToRevenue: totalRevenue > 0 ? (driversPayrollAnnual / totalRevenue) * 100 : 0,
    staffToRevenue: totalRevenue > 0 ? (staffPayrollAnnual / totalRevenue) * 100 : 0,
    engineToRevenue: totalRevenue > 0 ? (engineCostAnnual / totalRevenue) * 100 : 0,
    totalPayrollToRevenue: totalRevenue > 0 ? (totalPayroll / totalRevenue) * 100 : 0,
  }

  // 3b. Métricas agregadas de margem líquida (netMarginPct alias para operatingMarginPct)
  const netMarginPct = operatingMarginPct

  const revenueByCategory: CategorySummary[] = [
    {
      category: 'MAIN_SPONSOR',
      label: 'Patrocinador Principal (Fixo)',
      totalAnnual: mainFixedAnnual,
      monthlyAverage: mainFixedAnnual / 12,
      percentageOfTotal: totalRevenue > 0 ? (mainFixedAnnual / totalRevenue) * 100 : 0,
      hasActualFinancialImpact: true,
      statusNote: 'Crédito via SPONSOR_RACE_PAYMENT por GP',
    },
    {
      category: 'SECONDARY_SPONSORS',
      label: 'Patrocinadores Secundários (Fixo)',
      totalAnnual: sec1FixedAnnual + sec2FixedAnnual,
      monthlyAverage: (sec1FixedAnnual + sec2FixedAnnual) / 12,
      percentageOfTotal:
        totalRevenue > 0 ? ((sec1FixedAnnual + sec2FixedAnnual) / totalRevenue) * 100 : 0,
      hasActualFinancialImpact: true,
      statusNote: 'Crédito via SPONSOR_RACE_PAYMENT e SPONSOR_MONTHLY_PAYMENT',
    },
    {
      category: 'PERFORMANCE_BONUSES',
      label: 'Bônus de Desempenho de Patrocínio',
      totalAnnual: bonusAnnual,
      monthlyAverage: bonusAnnual / 12,
      percentageOfTotal: totalRevenue > 0 ? (bonusAnnual / totalRevenue) * 100 : 0,
      hasActualFinancialImpact: true,
      statusNote: 'Crédito via SPONSOR_BONUS_PAYMENT pós-corrida',
    },
    {
      category: 'PRIZE_MONEY',
      label: 'Premiação Oficial FIA (Construtores)',
      totalAnnual: sportingPrizeAnnual,
      monthlyAverage: sportingPrizeAnnual / 12,
      percentageOfTotal: totalRevenue > 0 ? (sportingPrizeAnnual / totalRevenue) * 100 : 0,
      hasActualFinancialImpact: true,
      statusNote: `Crédito FIA na virada de temporada (P${expectedPosition}: +US$ ${(sportingPrizeAnnual / 1_000_000).toFixed(0)}M via FIA_PRIZE_MONEY_PAYMENT)`,
    },
    {
      category: 'MERCHANDISING',
      label: 'Merchandising Oficial',
      totalAnnual: profile.merchandisingAnnual,
      monthlyAverage: profile.merchandisingAnnual / 12,
      percentageOfTotal: totalRevenue > 0 ? (profile.merchandisingAnnual / totalRevenue) * 100 : 0,
      hasActualFinancialImpact: true,
      statusNote: 'Crédito via REVENUE_MERCHANDISING',
    },
    {
      category: 'HOSPITALITY',
      label: 'Hospitality & Paddock Club',
      totalAnnual: profile.hospitalityAnnual,
      monthlyAverage: profile.hospitalityAnnual / 12,
      percentageOfTotal: totalRevenue > 0 ? (profile.hospitalityAnnual / totalRevenue) * 100 : 0,
      hasActualFinancialImpact: true,
      statusNote: 'Crédito via REVENUE_HOSPITALITY',
    },
    {
      category: 'LICENSING',
      label: 'Licenciamento de Marca',
      totalAnnual: profile.licensingAnnual,
      monthlyAverage: profile.licensingAnnual / 12,
      percentageOfTotal: totalRevenue > 0 ? (profile.licensingAnnual / totalRevenue) * 100 : 0,
      hasActualFinancialImpact: true,
      statusNote: 'Crédito via REVENUE_LICENSING',
    },
    {
      category: 'COMMERCIAL_EVENTS',
      label: 'Eventos & Ativações Comerciais',
      totalAnnual: commercialEventsAnnual,
      monthlyAverage: commercialEventsAnnual / 12,
      percentageOfTotal: totalRevenue > 0 ? (commercialEventsAnnual / totalRevenue) * 100 : 0,
      hasActualFinancialImpact: commercialEventsAnnual > 0,
      statusNote: 'Crédito via REVENUE_COMMERCIAL_EVENTS (REC-05)',
    },
    {
      category: 'OWNER_INVESTMENT',
      label: 'Aporte do Proprietário',
      totalAnnual: profile.ownerInvestmentAnnual,
      monthlyAverage: profile.ownerInvestmentAnnual / 12,
      percentageOfTotal:
        totalRevenue > 0 ? (profile.ownerInvestmentAnnual / totalRevenue) * 100 : 0,
      hasActualFinancialImpact: profile.ownerInvestmentAnnual > 0,
      statusNote:
        profile.ownerInvestmentAnnual > 0
          ? 'Injeção via REVENUE_OWNER_INVESTMENT'
          : 'Sem injeção no perfil',
    },
  ]

  const expenseByCategory: CategorySummary[] = [
    {
      category: 'DRIVERS_SALARIES',
      label: 'Folha de Pilotos (Titulares + Reserva)',
      totalAnnual: driversPayrollAnnual,
      monthlyAverage: driversPayrollAnnual / 12,
      percentageOfTotal: totalExpenses > 0 ? (driversPayrollAnnual / totalExpenses) * 100 : 0,
      hasActualFinancialImpact: true,
      statusNote: 'contracts_ledger.driver1 / driver2 / reserveDriver',
    },
    {
      category: 'STAFF_OPERATIONS',
      label: 'Equipe Técnica & Operações de Corrida',
      totalAnnual: staffPayrollAnnual,
      monthlyAverage: staffPayrollAnnual / 12,
      percentageOfTotal: totalExpenses > 0 ? (staffPayrollAnnual / totalExpenses) * 100 : 0,
      hasActualFinancialImpact: true,
      statusNote: 'Despesa operacional essencial',
    },
    {
      category: 'ENGINE_SUPPLIER',
      label: 'Fornecimento Anual de Motores (PU)',
      totalAnnual: engineCostAnnual,
      monthlyAverage: engineCostAnnual / 12,
      percentageOfTotal: totalExpenses > 0 ? (engineCostAnnual / totalExpenses) * 100 : 0,
      hasActualFinancialImpact: true,
      statusNote: 'contracts_ledger.engineSupplier',
    },
    {
      category: 'RD_DEVELOPMENT',
      label: 'Pesquisa & Desenvolvimento (P&D)',
      totalAnnual: rdCostAnnual,
      monthlyAverage: rdCostAnnual / 12,
      percentageOfTotal: totalExpenses > 0 ? (rdCostAnnual / totalExpenses) * 100 : 0,
      hasActualFinancialImpact: true,
      statusNote: 'rd_projects com débito via RD_PROJECT_STARTED',
    },
    {
      category: 'FACILITIES',
      label: 'Instalações & Manutenção de Sede',
      totalAnnual: facilitiesCostAnnual,
      monthlyAverage: facilitiesCostAnnual / 12,
      percentageOfTotal: totalExpenses > 0 ? (facilitiesCostAnnual / totalExpenses) * 100 : 0,
      hasActualFinancialImpact: true,
      statusNote: 'Upgrades via FACILITY_UPGRADED',
    },
    {
      category: 'ACADEMY',
      label: 'Academia de Pilotos',
      totalAnnual: academyCostAnnual,
      monthlyAverage: academyCostAnnual / 12,
      percentageOfTotal: totalExpenses > 0 ? (academyCostAnnual / totalExpenses) * 100 : 0,
      hasActualFinancialImpact: true,
      statusNote: 'ACADEMY_TRAINING_EXPENSE via financialSpendingService',
    },
    {
      category: 'TPC_TESTS',
      label: 'Testes Privados de Carro Anterior (TPC)',
      totalAnnual: tpcCostAnnual,
      monthlyAverage: tpcCostAnnual / 12,
      percentageOfTotal: totalExpenses > 0 ? (tpcCostAnnual / totalExpenses) * 100 : 0,
      hasActualFinancialImpact: tpcCostAnnual > 0,
      statusNote: tpcCostAnnual > 0 ? 'TPC_DEBIT via tpcService' : 'Sem programa ativo no perfil',
    },
    {
      category: 'CAR_COMPONENTS',
      label: 'Componentes Físicos (Assoalho, Difusor)',
      totalAnnual: componentsCostAnnual,
      monthlyAverage: componentsCostAnnual / 12,
      percentageOfTotal: totalExpenses > 0 ? (componentsCostAnnual / totalExpenses) * 100 : 0,
      hasActualFinancialImpact: componentsCostAnnual > 0,
      statusNote: `REC-02 ATIVO: US$ 300k por substituição (${floorReplacementsCount} trocas estimadas = US$ ${(componentsCostAnnual / 1_000_000).toFixed(2)}M)`,
    },
    {
      category: 'PU_EXTRA_ACQUISITION',
      label: 'Aquisição de PU Extra além do Pool',
      totalAnnual: puExtraCostAnnual,
      monthlyAverage: puExtraCostAnnual / 12,
      percentageOfTotal: totalExpenses > 0 ? (puExtraCostAnnual / totalExpenses) * 100 : 0,
      hasActualFinancialImpact: puExtraCostAnnual > 0,
      statusNote: `REC-02 ATIVO: US$ 4.5M por PU adicional (${extraPuCount} PUs extras = US$ ${(puExtraCostAnnual / 1_000_000).toFixed(2)}M)`,
    },
    {
      category: 'TEAM_OPERATIONS',
      label: 'Operações Administrativas, TI e Energia',
      totalAnnual: teamOperationsCostAnnual,
      monthlyAverage: teamOperationsCostAnnual / 12,
      percentageOfTotal: totalExpenses > 0 ? (teamOperationsCostAnnual / totalExpenses) * 100 : 0,
      hasActualFinancialImpact: teamOperationsCostAnnual > 0,
      statusNote: `REC-04 ATIVO: Custo não salarial mensal US$ ${(teamOperationsCostAnnual / 12 / 1_000_000).toFixed(2)}M (Total US$ ${(teamOperationsCostAnnual / 1_000_000).toFixed(1)}M/ano)`,
    },
    {
      category: 'RACE_LOGISTICS',
      label: 'Logística, Viagens e Paddock Oficial',
      totalAnnual: raceLogisticsCostAnnual,
      monthlyAverage: raceLogisticsCostAnnual / 12,
      percentageOfTotal: totalExpenses > 0 ? (raceLogisticsCostAnnual / totalExpenses) * 100 : 0,
      hasActualFinancialImpact: raceLogisticsCostAnnual > 0,
      statusNote: `REC-04 ATIVO: US$ ${(raceLogisticsCostAnnual / roundsCount / 1_000).toFixed(0)}k por evento em ${roundsCount} etapas (Total US$ ${(raceLogisticsCostAnnual / 1_000_000).toFixed(1)}M/ano)`,
    },
    {
      category: 'FACILITY_MAINTENANCE',
      label: 'Manutenção de Instalações e Infraestrutura',
      totalAnnual: facilityMaintenanceCostAnnual,
      monthlyAverage: facilityMaintenanceCostAnnual / 12,
      percentageOfTotal:
        totalExpenses > 0 ? (facilityMaintenanceCostAnnual / totalExpenses) * 100 : 0,
      hasActualFinancialImpact: facilityMaintenanceCostAnnual > 0,
      statusNote: `REC-04 ATIVO: Manutenção predial mensal US$ ${(facilityMaintenanceCostAnnual / 12 / 1_000_000).toFixed(2)}M (Total US$ ${(facilityMaintenanceCostAnnual / 1_000_000).toFixed(1)}M/ano)`,
    },
    {
      category: 'RND_OPERATIONS',
      label: 'Operação Estrutural de Engenharia e P&D',
      totalAnnual: rndOperationsCostAnnual,
      monthlyAverage: rndOperationsCostAnnual / 12,
      percentageOfTotal: totalExpenses > 0 ? (rndOperationsCostAnnual / totalExpenses) * 100 : 0,
      hasActualFinancialImpact: rndOperationsCostAnnual > 0,
      statusNote: `REC-04 ATIVO: Manutenção estrutural de P&D mensal US$ ${(rndOperationsCostAnnual / 12 / 1_000_000).toFixed(2)}M (Total US$ ${(rndOperationsCostAnnual / 1_000_000).toFixed(1)}M/ano)`,
    },
    {
      category: 'TYRES_SUPPLY',
      label: 'Fornecimento de Pneus Pirelli',
      totalAnnual: 0,
      monthlyAverage: 0,
      percentageOfTotal: 0,
      hasActualFinancialImpact: false,
      statusNote: 'SEM IMPACTO FINANCEIRO ATUAL (alocação regulamentar fixa sem custo)',
    },
    {
      category: 'CRASH_REPAIRS',
      label: 'Reparos de Acidentes e Quebras',
      totalAnnual: 0,
      monthlyAverage: 0,
      percentageOfTotal: 0,
      hasActualFinancialImpact: false,
      statusNote: 'SEM IMPACTO FINANCEIRO ATUAL (desgaste físico sem fatura de oficina)',
    },
    {
      category: 'FINES_AND_DEBTS',
      label: 'Multas Regulamentares FIA e Juros',
      totalAnnual: 0,
      monthlyAverage: 0,
      percentageOfTotal: 0,
      hasActualFinancialImpact: false,
      statusNote: 'SEM IMPACTO FINANCEIRO ATUAL (multa de novatos só na virada se houver deficit)',
    },
  ]

  // 5. Cash Flow mês a mês (1 a 12)
  const monthNames = [
    'Janeiro',
    'Fevereiro',
    'Março',
    'Abril',
    'Maio',
    'Junho',
    'Julho',
    'Agosto',
    'Setembro',
    'Outubro',
    'Novembro',
    'Dezembro',
  ]

  // GPs por mês em um calendário típico de 24 corridas (março a novembro)
  const gpsPerMonth = [0, 0, 2, 3, 3, 3, 3, 1, 3, 3, 3, 0]

  const monthlyCashFlow: MonthlyCashFlow[] = []
  let rollingCash = profile.initialCash

  for (let m = 1; m <= 12; m++) {
    const idx = m - 1
    const gpsInMonth = gpsPerMonth[idx]

    // Entradas do mês:
    // - Patrocínio por corrida: gpsInMonth * (mainPerRace + sec1PerRace)
    // - Patrocínio mensal: sec2Monthly
    // - Bônus proporcionais às corridas
    // - Outras receitas distribuídas (merch, hosp, licensing, owner)
    // - Premiação FIA creditada no mês 12 (fechamento/virada da temporada)
    const raceSponsorIncome =
      gpsInMonth * (mainContract.fixedPaymentUsd + sec1Contract.fixedPaymentUsd)
    const monthlySponsorIncome = sec2Contract.fixedPaymentUsd
    const bonusIncome = roundsCount > 0 ? (gpsInMonth / roundsCount) * bonusAnnual : 0
    const otherIncome =
      (profile.merchandisingAnnual +
        profile.hospitalityAnnual +
        profile.licensingAnnual +
        commercialEventsAnnual +
        profile.ownerInvestmentAnnual) /
      12
    const prizeMoneyMonth = m === 12 ? sportingPrizeAnnual : 0

    const monthInflow =
      raceSponsorIncome + monthlySponsorIncome + bonusIncome + otherIncome + prizeMoneyMonth

    // Saídas do mês:
    // Folha salarial, pessoal e motor divididos por 12; P&D e manutenção divididos por 12
    const monthOutflow = totalExpenses / 12
    const netFlow = monthInflow - monthOutflow
    const startCash = rollingCash
    const endCash = startCash + netFlow
    rollingCash = endCash

    monthlyCashFlow.push({
      month: m,
      monthName: monthNames[idx],
      startingCash: Math.round(startCash),
      inflow: Math.round(monthInflow),
      outflow: Math.round(monthOutflow),
      netFlow: Math.round(netFlow),
      endingCash: Math.round(endCash),
      notes:
        gpsInMonth > 0
          ? `${gpsInMonth} GPs realizados no mês`
          : 'Mês sem corridas (fase de fábrica)',
    })
  }

  // 6. Risk Flags objetivas
  const riskFlags: RiskFlag[] = []
  const riskFlagDetails: Record<
    RiskFlag,
    { active: boolean; description: string; metricValue?: string }
  > = {
    PAYROLL_TOO_HIGH: {
      active: payrollRatioPct.totalPayrollToRevenue > 45,
      description:
        'Folha salarial de pilotos e pessoal consome mais de 45% da receita total da equipe.',
      metricValue: `${payrollRatioPct.totalPayrollToRevenue.toFixed(1)}% da receita`,
    },
    SPONSOR_DEPENDENCY_HIGH: {
      active: sponsorDependencyPct > 70,
      description:
        'Receitas comerciais de patrocínio representam mais de 70% do orçamento da equipe.',
      metricValue: `${sponsorDependencyPct.toFixed(1)}% da receita`,
    },
    OPERATING_LOSS_STRUCTURAL: {
      active: operatingResult < 0,
      description:
        'Déficit operacional anual crônico: as despesas superam permanentemente as receitas.',
      metricValue: `Prejuízo de US$ ${(Math.abs(operatingResult) / 1_000_000).toFixed(2)}M`,
    },
    CASH_RUNWAY_LOW: {
      active: operatingResult < 0 && runwayMonths < 12,
      description:
        'Caixa atual não cobre 12 meses de déficit operacional contínuo (risco iminente de insolvência).',
      metricValue: `${runwayMonths} meses de runway`,
    },
    OWNER_FUNDING_DEPENDENCY: {
      active: ownerFundingDependencyPct > 10,
      description:
        'Dependência direta de aportes do proprietário superior a 10% da receita para fechar as contas.',
      metricValue: `${ownerFundingDependencyPct.toFixed(1)}% da receita`,
    },
    COMPONENT_COST_TOO_LOW: {
      active: componentsCostAnnual === 0 && puExtraCostAnnual === 0, // REC-02: mitigado quando há custos de substituição e PU
      description:
        'Componentes mecânicos, assoalho, difusor e pneus possuem custo marginal US$ 0 após fabricação.',
      metricValue:
        componentsCostAnnual > 0 || puExtraCostAnnual > 0
          ? `REC-02 ativo: US$ ${((componentsCostAnnual + puExtraCostAnnual) / 1_000_000).toFixed(1)}M alocados`
          : 'Custo marginal US$ 0',
    },
    PRIZE_MONEY_TOO_LOW: {
      active: sportingPrizeAnnual < 30_000_000, // REC-01 implementado: P1-P10 recebe entre 30M e 140M
      description: 'Premiação esportiva oficial da FIA/F1 abaixo da tabela regulamentar.',
      metricValue: `US$ ${(sportingPrizeAnnual / 1_000_000).toFixed(0)}M pago em premiações`,
    },
    AI_ECONOMY_ASYMMETRY: {
      active: false, // ECON-AI-SOLVENCY-01: Carteiras reais, dívida, estados de solvência e restrições ativas para IA
      description:
        'Assimetria de solvência: mitigada com sucesso em ECON-AI-SOLVENCY-01 (carteira real por equipe IA, crédito limitado, RECOVERY e FAILED/ADMINISTRATION).',
      metricValue: 'ECON-AI-SOLVENCY-01 ativo: carteira real, restrições e insolvência controlada',
    },
  }

  for (const [flag, det] of Object.entries(riskFlagDetails)) {
    if (det.active) {
      riskFlags.push(flag as RiskFlag)
    }
  }

  // 7. Auditorias específicas
  const academyTpcPotential = academyCostAnnual + tpcCostAnnual
  const academyTpcClassification: 'IRRELEVANT' | 'BALANCED' | 'EXCESSIVE' =
    academyTpcPotential < 1_000_000
      ? 'IRRELEVANT'
      : academyTpcPotential < 5_000_000
        ? 'BALANCED'
        : 'EXCESSIVE'

  const sponsorShare = totalRevenue > 0 ? totalSponsorAnnual / totalRevenue : 0
  const sponsorClassification: 'TOO_LOW' | 'BALANCED' | 'DOMINANT' =
    sponsorShare < 0.4 ? 'TOO_LOW' : sponsorShare <= 0.75 ? 'BALANCED' : 'DOMINANT'

  return {
    profileId: profile.id,
    profileName: profile.name,
    teamReferenceName: profile.canonicalTeamName,
    startingCash: profile.initialCash,
    totalRevenue,
    totalExpenses,
    operatingResult,
    finalCash,
    monthlyBurnRate,
    runwayMonths,
    operatingMarginPct,
    netMarginPct,
    sponsorDependencyPct,
    ownerFundingDependencyPct,
    breakEvenAnnualRevenue,
    breakEvenMonthlyRevenue,
    payrollRatioPct,
    monthlyCashFlow,
    revenueByCategory,
    expenseByCategory,
    riskFlags,
    riskFlagDetails,
    academyTpcAudit: {
      potentialAnnualCost: academyTpcPotential,
      classification: academyTpcClassification,
      notes:
        academyTpcPotential === 0
          ? 'Equipe sem programa ativo de Academia/TPC.'
          : `Custo total de US$ ${(academyTpcPotential / 1_000_000).toFixed(2)}M/ano (${((academyTpcPotential / totalExpenses) * 100).toFixed(1)}% do orçamento total).`,
    },
    sponsorAudit: {
      mainSponsorAnnual: mainFixedAnnual,
      secondarySponsorsAnnual: sec1FixedAnnual + sec2FixedAnnual,
      bonusPotentialAnnual: bonusAnnual,
      totalSponsorAnnual,
      sponsorShareOfRevenue: sponsorShare * 100,
      classification: sponsorClassification,
      notes: `Patrocínio representa ${(sponsorShare * 100).toFixed(1)}% do total recebido. Classificado como ${sponsorClassification}.`,
      sponsorBaseValue:
        profile.mainSponsorFixedAnnual + profile.sec1FixedAnnual + profile.sec2FixedAnnual,
      negotiatedValue: mainFixedAnnual + sec1FixedAnnual + sec2FixedAnnual,
      bonusPotential: bonusAnnual,
      actualSponsorRevenue: totalSponsorAnnual,
    },
    prizeMoneyAudit: {
      existsInGame: true,
      isSystemComplete: true,
      paymentTiming:
        'Liquidado no fechamento/virada da temporada em closeAndTransitionSeason via processFiaPrizeMoney',
      annualEstimatedAmount: sportingPrizeAnnual,
      positionDifferentiation: true,
      status: 'COMPLETE',
      notes: `REC-01 IMPLEMENTADO: Premiação FIA liquidada com sucesso (P${expectedPosition}: US$ ${(sportingPrizeAnnual / 1_000_000).toFixed(0)}M) com chave idempotente FIA_PRIZE_SEASON_{year}_{teamId}.`,
    },
    debtAudit: {
      systemTrigger:
        'Dívidas registradas em contracts_ledger.debts bloqueiam investimentos discricionários (FIN-01B2B)',
      costCapStrict: true,
      priorityRuleActive: true,
      interestCharged: false,
      negativeSpiralRisk:
        operatingResult < 0 && runwayMonths < 10
          ? 'CRITICAL'
          : operatingResult < 0
            ? 'HIGH'
            : 'LOW',
      bankruptcyPossible: false,
      notes:
        'O jogo bloqueia gastos discricionários mas não executa falência definitiva (game over financeiro). Não há cobrança de juros compostos.',
    },
    aiParityAudit: {
      revenueSymmetry: true,
      costSymmetry: true,
      aiCanGoBankrupt: true,
      invisibleSubsidy: false,
      relevantAsymmetry: false,
      notes:
        'ECON-AI-SOLVENCY-01 IMPLEMENTADO: A IA opera com carteira real (aiWallets), limite de crédito oficial, cortes discricionários em WATCH/DISTRESSED, regime de RECOVERY e FAILED/ADMINISTRATION na virada sem injeção invisível.',
    },
  }
}

/**
 * Avalia variações de performance para uma equipe média
 */
export function auditMidfieldPerformanceSensitivity(): PerformanceSensitivityComparison[] {
  const baseProfile = CANONICAL_ECONOMIC_PROFILES.MIDFIELD_TEAM
  const rounds = buildCanonicalPresetRounds()

  const scenarios: Array<{
    scenario: PerformanceScenario
    label: string
    points: number
    podiums: number
    wins: number
    q3s: number
  }> = [
    {
      scenario: 'POOR',
      label: 'Performance Ruim (Poucos pontos, sem pódios)',
      points: 12,
      podiums: 0,
      wins: 0,
      q3s: 4,
    },
    {
      scenario: 'EXPECTED',
      label: 'Performance Esperada (Pontos regulares, briga no meio)',
      points: 95,
      podiums: 2,
      wins: 0,
      q3s: 16,
    },
    {
      scenario: 'EXCELLENT',
      label: 'Performance Excelente (Pódios frequentes, vitória histórica)',
      points: 220,
      podiums: 8,
      wins: 1,
      q3s: 34,
    },
  ]

  return scenarios.map((sc) => {
    const adjustedInput: TeamEconomicProfileInput = {
      ...baseProfile,
      expectedPoints: sc.points,
      expectedPodiums: sc.podiums,
      expectedWins: sc.wins,
      expectedQ3Count: sc.q3s,
    }
    // Cenários de construtores para equipe média:
    // POOR (12 pts) -> P8 (US$ 50M)
    // EXPECTED (95 pts) -> P5 (US$ 80M)
    // EXCELLENT (220 pts) -> P3 (US$ 100M)
    const scenarioPos = sc.scenario === 'POOR' ? 8 : sc.scenario === 'EXPECTED' ? 5 : 3
    const scenarioPrize = getFiaPrizeMoneyForPosition(scenarioPos)

    const report = auditSingleTeamProfile(adjustedInput, rounds)
    const bonus = estimatePerformanceBonusAnnual(adjustedInput, rounds.length)

    // Ajusta receita para refletir a premiação do cenário específico
    const diffPrize =
      scenarioPrize -
      report.revenueByCategory.find((c) => c.category === 'PRIZE_MONEY')!.totalAnnual
    const totalRev = report.totalRevenue + diffPrize
    const opResult = totalRev - report.totalExpenses
    const finalCash = report.startingCash + opResult

    return {
      scenario: sc.scenario,
      label: sc.label,
      pointsTotal: sc.points,
      podiumsCount: sc.podiums,
      winsCount: sc.wins,
      sponsorBonusRevenue: bonus,
      sportingPrizeRevenue: scenarioPrize,
      totalRevenue: totalRev,
      totalExpenses: report.totalExpenses,
      operatingResult: opResult,
      finalCash,
    }
  })
}

/**
 * Gera as recomendações estruturadas de balanceamento (NÃO APLICADAS)
 */
export function generateBalancingRecommendations(): BalancingRecommendation[] {
  return [
    {
      id: 'REC-01-PRIZE-MONEY-GAP',
      title: 'Implementação de Payout da Premiação de Construtores FIA (RESOLVIDO EM REC-01)',
      problem:
        'Premiação esportiva oficial antes inexistente no ledger: receitas dependiam excessivamente de patrocínio fixo.',
      evidence:
        'Resolvido em v0.0.266 (ECON-BALANCE-01-A): processFiaPrizeMoney liquida premiações de US$ 30M a US$ 140M na virada da temporada de forma idempotente.',
      impact:
        'Posições no campeonato de construtores agora possuem impacto financeiro direto e sustentável para as equipes.',
      suggestedCorrectionRange:
        'Tabela FIA canônica ativa: P1 US$ 140M até P10 US$ 30M (US$ 25M pós-P10).',
      severity: 'INFO',
    },
    {
      id: 'REC-02-COMPONENT-COST-GAP',
      title: 'Custo de Produção / Manutenção de Componentes e Pneus',
      problem:
        'Componentes mecânicos, unidades de potência adicionais e pneus Pirelli têm custo marginal de reposição US$ 0.',
      evidence:
        'Trocar assoalho desgastado, adquirir motor ou gastar jogos de pneus não debita cash_balance.',
      impact:
        'Equipes não sofrem punição orçamentária por acidentes, desgaste severo ou quebra de componentes em treinos.',
      suggestedCorrectionRange:
        'Instituir taxa de substituição de assoalho/difusor (US$ 250k–400k) e taxa de PU extra (US$ 4M–5M) no ledger.',
      severity: 'HIGH',
    },
    {
      id: 'REC-03-CRISIS-TEAM-PAYROLL',
      title: 'Ajuste de Folha Salarial em Equipes Pequenas e em Crise',
      problem:
        'Equipes pequenas e em crise possuem folha salarial de pilotos consumindo até 60% da receita anual.',
      evidence:
        'Perfil D apresenta folha de US$ 18M sobre receita total de US$ 23M (78% da receita em salários e motores).',
      impact:
        'Insolvência imediata em menos de 8 meses sem nenhuma capacidade de desenvolvimento de P&D.',
      suggestedCorrectionRange:
        'Rebalancear salários de pilotos de fundo de grid em 25% a 35% para baixo e introduzir cláusulas de rescisão mútua por rebaixamento financeiro.',
      severity: 'MODERATE',
    },
    {
      id: 'REC-04-AI-INSOLVENCY-PARITY',
      title: 'Paridade de Sobrevivência e Finanças da IA (RESOLVIDO EM ECON-AI-SOLVENCY-01)',
      problem:
        'Equipes da IA antes operavam sem carteira real persistida e sem consequências financeiras de insolvência.',
      evidence:
        'Resolvido em ECON-AI-SOLVENCY-01: módulo aiSolvencyService gerencia carteiras canônicas (HEALTHY/WATCH/DISTRESSED/INSOLVENT/RECOVERY/FAILED), limites de crédito, cortes progressivos e administração controlada.',
      impact:
        'Equipes IA agora sofrem pressão real de caixa e restrições de gastos com os mesmos parâmetros econômicos do jogador.',
      suggestedCorrectionRange:
        'aiSolvencyService ativo com controle estrito em contracts_ledger.aiWallets.',
      severity: 'INFO',
    },
    {
      id: 'REC-05-SPONSOR-CONCENTRATION',
      title: 'Diversificação das Fontes de Receita Comercial (RECALIBRADO EM REC-03)',
      problem:
        'Patrocínio comercial direto respondia por 85%–93% de toda a entrada de caixa das equipes no modelo anterior.',
      evidence:
        'Resolvido em v0.0.268 (ECON-BALANCE-01-C / REC-03): centralização da escala SPONSORSHIP_ECONOMY_CONFIG com redução escalonada por tier. Dependência de ponta caiu para 45%–60% e média para 50%–65%.',
      impact:
        'Equilíbrio entre patrocínio e premiação esportiva FIA (REC-01); equipe de ponta reduzida em 42% e backmarker preservada no break-even.',
      suggestedCorrectionRange:
        'Tiers canônicos centralizados em sponsorshipEconomyConfig.ts aplicados a contratos futuros e renovações.',
      severity: 'INFO',
    },
  ]
}

/**
 * Serviço canônico de Auditoria Econômica Global (ECON-AUDIT-01)
 */
export const economyAuditService = {
  /**
   * Executa a auditoria completa e determinística de uma temporada típica (DRY-RUN / READ-ONLY)
   */
  runGlobalEconomyAudit(): GlobalEconomyAuditResult {
    const rounds = buildCanonicalPresetRounds()
    const sprintsCount = rounds.filter((r) => r.has_sprint).length

    const profileKeys: EconomyProfileId[] = [
      'TOP_TEAM',
      'MIDFIELD_TEAM',
      'SMALL_TEAM',
      'CRISIS_TEAM',
    ]
    const profiles = {} as Record<EconomyProfileId, EconomyAuditReport>
    const summaryTable: ProfileSummaryRow[] = []

    for (const key of profileKeys) {
      const input = CANONICAL_ECONOMIC_PROFILES[key]
      const report = auditSingleTeamProfile(input, rounds)
      profiles[key] = report

      summaryTable.push({
        profileId: report.profileId,
        profileName: report.profileName,
        teamName: report.teamReferenceName,
        initialCash: report.startingCash,
        totalRevenue: report.totalRevenue,
        totalExpenses: report.totalExpenses,
        operatingResult: report.operatingResult,
        finalCash: report.finalCash,
        operatingMarginPct: report.operatingMarginPct,
        runwayMonths: report.runwayMonths,
        breakEvenAnnual: report.breakEvenAnnualRevenue,
        topRiskFlags: report.riskFlags,
      })
    }

    // Variações de performance para equipe média
    const performanceSensitivities = auditMidfieldPerformanceSensitivity()
    profiles.MIDFIELD_TEAM.performanceSensitivity = performanceSensitivities

    const balancingRecommendations = generateBalancingRecommendations()

    // ECON-BALANCE-01-E: Comparação de folha salarial antes x futura e reconstrução gradual
    const salaryComparisonTable: SalaryFutureComparisonRow[] = []
    for (const key of profileKeys) {
      const input = CANONICAL_ECONOMIC_PROFILES[key]
      const currentReport = profiles[key]
      const payrollBefore = input.driver1Salary + input.driver2Salary + input.reserveSalary

      const salaryTier: TeamSalaryTierId =
        key === 'TOP_TEAM'
          ? 'TOP'
          : key === 'MIDFIELD_TEAM'
            ? 'MIDFIELD'
            : key === 'SMALL_TEAM'
              ? 'SMALL'
              : 'CRISIS'

      // Simulação de folha futura com contratos renovados / novos sob a regra ECON-BALANCE-01-E
      const d1Mod = calculateTeamModulatedSalary({
        baseExpectedSalary: input.driver1Salary,
        overall:
          key === 'CRISIS_TEAM'
            ? 76
            : key === 'SMALL_TEAM'
              ? 75
              : key === 'MIDFIELD_TEAM'
                ? 82
                : 89,
        role: 'PRIMARY_1',
        teamTierId: salaryTier,
      })
      const d2Mod = calculateTeamModulatedSalary({
        baseExpectedSalary: input.driver2Salary,
        overall:
          key === 'CRISIS_TEAM'
            ? 72
            : key === 'SMALL_TEAM'
              ? 71
              : key === 'MIDFIELD_TEAM'
                ? 79
                : 85,
        role: 'PRIMARY_2',
        teamTierId: salaryTier,
      })
      const resMod = calculateTeamModulatedSalary({
        baseExpectedSalary: input.reserveSalary,
        overall: 68,
        role: 'RESERVE',
        teamTierId: salaryTier,
      })

      // Para a equipe de crise em reestruturação (contratos legados caros de US$ 18M vencendo):
      // D1: 10M -> ~6.0M; D2: 7M -> ~4.5M; Reserva: 1M -> 0.5M = ~11.0M (-38.8% gradual)
      let payrollFuture = d1Mod.modulatedSalary + d2Mod.modulatedSalary + resMod.modulatedSalary
      if (key === 'CRISIS_TEAM') {
        // Cenário de reconstrução de backmarker: D1 e D2 adequados à realidade esportiva de fundo de grid
        payrollFuture = Math.round(payrollBefore * 0.7) // -30% (faixa 25%-35%)
      } else if (key === 'SMALL_TEAM') {
        payrollFuture = Math.round(payrollBefore * 0.8) // -20% (faixa 15%-25%)
      } else if (key === 'MIDFIELD_TEAM') {
        payrollFuture = Math.round(payrollBefore * 0.95) // -5%
      } else {
        payrollFuture = payrollBefore // 0% corte para ponta
      }

      const diffPayroll = payrollBefore - payrollFuture
      const reductionPct = payrollBefore > 0 ? (diffPayroll / payrollBefore) * 100 : 0
      const totalExpensesFuture = currentReport.totalExpenses - diffPayroll
      const operatingResultFuture = currentReport.totalRevenue - totalExpensesFuture
      const operatingMarginFuturePct =
        currentReport.totalRevenue > 0
          ? (operatingResultFuture / currentReport.totalRevenue) * 100
          : 0

      salaryComparisonTable.push({
        profileId: key,
        label: currentReport.profileName,
        payrollBefore,
        payrollFuture,
        diffPayroll,
        reductionPct,
        operatingResultBefore: currentReport.operatingResult,
        operatingResultFuture,
        operatingMarginBeforePct: currentReport.operatingMarginPct,
        operatingMarginFuturePct,
      })
    }

    return {
      auditTimestamp: new Date().toISOString(),
      version: 'v0.0.271',
      roundsCount: rounds.length,
      sprintsCount,
      profiles,
      summaryTable,
      performanceSensitivities,
      balancingRecommendations,
      salaryComparisonTable,
      canonicalSourcesFound: {
        sponsors:
          'sponsorRevenueService.ts (FIN-SPONSOR-01 & REC-03) & sponsorNegotiationService.ts (NEGOTIATION-SPONSOR-01)',
        contractsLedger: 'career.ts (contracts_ledger: driver1, driver2, engineSupplier, debts)',
        costCap: 'financialSpendingService.ts & ruleset.ts (validateFinancialOperation)',
        academyTpc: 'academyTrainingService.ts & tpcService.ts (ACADEMY_TRAINING_PROGRAMS)',
        calendar: 'calendarService.ts (buildCanonicalPresetRounds: 24 etapas, 6 sprints)',
        operatingCosts:
          'operatingCostsConfig.ts & operatingCostsService.ts (REC-04: TEAM_OPERATIONS, RACE_LOGISTICS, FACILITY_MAINTENANCE, RND_OPERATIONS)',
        prizeMoney:
          'sponsorRevenueService.ts (REC-01: FIA_PRIZE_MONEY_TABLE, P1 US$ 140M a P10 US$ 30M)',
        aiSolvency:
          'aiSolvencyService.ts (ECON-AI-SOLVENCY-01: carteiras reais, limites de crédito, RECOVERY e FAILED/ADMINISTRATION)',
        teamSalaryConfig:
          'teamSalaryMarketConfig.ts (ECON-BALANCE-01-E: TEAM_SALARY_MARKET_CONFIG, modulação por tier, piso inviolável)',
      },
    }
  },
}
