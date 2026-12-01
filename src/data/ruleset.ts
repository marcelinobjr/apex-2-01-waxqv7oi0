/**
 * Sistema Canônico de Regulamento Versionado (Ruleset) - APEX GP Manager 2.0
 * Conforme Documento Mestre v2.2 (MBJ, 15/10/2026) e Lote QA-GESTAO-05B
 *
 * Princípios de Design:
 * 1. Regulamentos são versionados (ex: '2026.1_PROVISIONAL').
 * 2. Cada carreira ao ser criada (/carreira/nova) recebe um snapshot congelado
 *    de suas regras (FrozenRules) gravado em 'careers.rules_frozen'.
 * 3. O teto orçamentário anual (financialCapAmount) provisório é mantido em US$ 135 milhões
 *    até aprovação explícita do usuário.
 * 4. Carreiras já existentes e em andamento NUNCA têm seus limites retroativamente
 *    ou silenciosamente alterados: o motor e a UI consultam o snapshot congelado da carreira
 *    ou career_state.cost_cap_budget.
 * 5. Validação independente de Teto Regulamentar (INV-04) e Caixa Disponível (INV-05).
 */

import {
  FIA_2026_SCORING_POLICY,
  RAPID_CAREER_2026_SCORING_POLICY,
} from '@/services/scoringPolicyService'

export interface VersionedRuleset {
  version: string
  codeName: string
  effectiveYear: number
  description: string
  financialCapAmount: number // Teto regulamentar anual em USD (ex: 135_000_000)
  financialCapStrict: boolean // INV-04: bloqueio estrito contra ultrapassagem
  scoringSystem: string // Canônico: '25-18-15-12-10-8-6-4-2-1'
  pointsForFastestLap: boolean // Ponto extra no Top 10
  engineFreeze: boolean // Congelamento técnico de motores
  freeToPlayDoesNotAlterPhysics: boolean // INV-07: integridade física
  minWeightKg: number // Peso mínimo homologado do chassi
  isProvisional: boolean // Flag de aprovação provisória pendente
  // Regulamentação técnica e desportiva da Corrida Sprint (Doc Mestre e FIA APEX 2026)
  sprintLapsRatio: number // Ratio de voltas da Sprint em relação ao GP: 0.30 (ceil(0.30 * voltas))
  sprintScoringSystem: string // Canônico Sprint: '8-7-6-5-4-3-2-1' (Top 8)
  sprintMandatoryTyreCompoundChange: boolean // false: Sprint não exige troca de composto de slicks
  sprintPointsForFastestLap: boolean // false: sem ponto extra de volta mais rápida na Sprint
  // Regulamentação técnica e desportiva de Unidades de Potência (Doc Mestre 13.3 / 13.4 e FIA Art. 28.3)
  engineAllocationPerDriver: number // 4 motores físicos por piloto por temporada
  fifthEngineSanctionPending: boolean // Mantido para compatibilidade histórica (false na v2.0 homologada)
  fifthEngineSanctionDescription: string // Descrição oficial da penalidade
  fifthEngineGridPenalty: number // Perda de 10 posições no grid na primeira introdução oficial da 5ª PU (FIA Art. 28.3)
  subsequentEngineGridPenalty: number // Perda de 5 posições no grid para a 6ª PU e subsequentes (FIA Art. 28.3)
  engineExtraUnitCostUsd: number // Custo financeiro por unidade adicional: US$ 1.500.000
  // Regulamentação esportiva de Bandeira Vermelha e Parque Fechado (FIA Art. 57.4 e RACE-CONTROL-01C2C2A)
  redFlagAllowedInterventions: string[] // ex: ['FRONT_WING_REPLACEMENT', 'TYRE_CHANGE', 'COOLING_CLEANING', 'MINOR_DEBRIS_CLEARING']
  redFlagParcFermeRestrictions: string[] // ex: ['ENGINE_RESTORATION', 'SUSPENSION_REBUILD', 'REFUELING', 'PARTS_GEOMETRY_CHANGE']
  redFlagFrontWingRepairCostUsd: number // Custo da asa reserva: US$ 150.000
  // Regulamentação esportiva para Corrida Interrompida sem Retomada (FIA Art. A2.2.1 e B5.14.2 / RACE-CONTROL-01C2C3A)
  suspendedRaceMinConsecutiveGreenLaps: number // Mínimo de voltas completas e consecutivas sem SC/VSC para atribuir pontos (2)
  suspendedRacePointsScaleUnder25: number[] // Faixa < 25%: [6, 4, 3, 2, 1]
  suspendedRacePointsScale25To50: number[] // Faixa [25%, 50%): [13, 10, 8, 6, 5, 4, 3, 2, 1]
  suspendedRacePointsScale50To75: number[] // Faixa [50%, 75%): [19, 14, 12, 10, 8, 6, 4, 3, 2, 1]
  suspendedRacePointsScale75Plus: number[] // Faixa >= 75%: [25, 18, 15, 12, 10, 8, 6, 4, 2, 1]
  // ROOKIE-FP-QUOTA-01A: Regulamentação de cotas de pilotos novatos em treinos livres
  rookieMaxAge?: number // Limite padrão: 22 anos, inclusive
  rookieFpFineUsd?: number // Multa padrão por participação faltante: US$ 100.000
}

/**
 * Catálogo Canônico de Regulamentos Versionados
 * O valor de US$ 135.000.000 é centralizado aqui e mantido provisório.
 * Sanção de Grid para Unidades de Potência Excedentes (FIA F1 Sporting Regulations Art. 28.3):
 * - 5ª Unidade de Potência: Perda de 10 posições no Grid da Corrida Principal (GP).
 * - 6ª Unidade e posteriores: Perda de 5 posições no Grid da Corrida Principal (GP).
 */
export const OFFICIAL_RULESETS: Record<string, VersionedRuleset> = {
  '2026.1_PROVISIONAL': {
    version: '2026.1_PROVISIONAL',
    codeName: 'FIA APEX World Championship 2026 (Homologado PUs)',
    effectiveYear: 2026,
    description:
      'Regulamento Financeiro, Técnico e Desportivo Canônico 2026. Teto de US$ 135M mantido provisório. Penalidades de PU homologadas conforme FIA Art. 28.3.',
    financialCapAmount: 135_000_000, // US$ 135 milhões canônico mantido provisório
    financialCapStrict: true,
    scoringSystem: '25-18-15-12-10-8-6-4-2-1',
    pointsForFastestLap: true,
    engineFreeze: false,
    freeToPlayDoesNotAlterPhysics: true,
    minWeightKg: 798,
    isProvisional: true,
    sprintLapsRatio: 0.3,
    sprintScoringSystem: '8-7-6-5-4-3-2-1',
    sprintMandatoryTyreCompoundChange: false,
    sprintPointsForFastestLap: false,
    engineAllocationPerDriver: 4,
    fifthEngineSanctionPending: false,
    fifthEngineSanctionDescription:
      'REGULAMENTO FIA ART. 28.3: A primeira utilização de uma 5ª unidade de potência distinta acarreta a perda de 10 posições no grid de largada da corrida principal. Unidades adicionais subsequentes (6ª PU em diante) acarretam a perda de 5 posições no grid.',
    fifthEngineGridPenalty: 10,
    subsequentEngineGridPenalty: 5,
    engineExtraUnitCostUsd: 1_500_000,
    redFlagAllowedInterventions: [
      'FRONT_WING_REPLACEMENT',
      'TYRE_CHANGE',
      'COOLING_CLEANING',
      'MINOR_DEBRIS_CLEARING',
    ],
    redFlagParcFermeRestrictions: [
      'ENGINE_RESTORATION',
      'SUSPENSION_REBUILD',
      'REFUELING',
      'PARTS_GEOMETRY_CHANGE',
    ],
    redFlagFrontWingRepairCostUsd: 150_000,
    suspendedRaceMinConsecutiveGreenLaps: 2,
    suspendedRacePointsScaleUnder25: [6, 4, 3, 2, 1],
    suspendedRacePointsScale25To50: [13, 10, 8, 6, 5, 4, 3, 2, 1],
    suspendedRacePointsScale50To75: [19, 14, 12, 10, 8, 6, 4, 3, 2, 1],
    suspendedRacePointsScale75Plus: [25, 18, 15, 12, 10, 8, 6, 4, 2, 1],
    rookieMaxAge: 22,
    rookieFpFineUsd: 100_000,
  },
}

/**
 * Regulamento padrão em vigor para novas carreiras
 */
export const CURRENT_DEFAULT_RULESET_ID = '2026.1_PROVISIONAL'

export function getDefaultRuleset(): VersionedRuleset {
  return OFFICIAL_RULESETS[CURRENT_DEFAULT_RULESET_ID]
}

/**
 * Obtém regras versionadas pelo ID ou fallback para o padrão
 */
export function getRulesetByVersion(version?: string): VersionedRuleset {
  if (version && OFFICIAL_RULESETS[version]) {
    return OFFICIAL_RULESETS[version]
  }
  return getDefaultRuleset()
}

/**
 * Snapshot congelado a ser gravado em `careers.rules_frozen`
 */
export interface FrozenRulesSnapshot {
  rulesetVersion: string
  /**
   * ENTREGA-01: política de pontuação congelada nesta temporada.
   * Opcional — snapshots antigos não a têm e continuam válidos
   * (`resolveScoringPolicy` deriva da notação histórica `scoringSystem`).
   */
  scoring_policy?: import('../services/scoringPolicyService').ScoringPolicy
  financialCapAmount: number
  financialCapStrict: boolean
  scoringSystem: string
  pointsForFastestLap: boolean
  engineFreeze: boolean
  freeToPlayDoesNotAlterPhysics: boolean
  minWeightKg: number
  sprintLapsRatio?: number
  sprintScoringSystem?: string
  sprintMandatoryTyreCompoundChange?: boolean
  sprintPointsForFastestLap?: boolean
  engineAllocationPerDriver?: number
  fifthEngineSanctionPending?: boolean
  fifthEngineSanctionDescription?: string
  fifthEngineGridPenalty?: number
  subsequentEngineGridPenalty?: number
  engineExtraUnitCostUsd?: number
  redFlagAllowedInterventions?: string[]
  redFlagParcFermeRestrictions?: string[]
  redFlagFrontWingRepairCostUsd?: number
  suspendedRaceMinConsecutiveGreenLaps?: number
  suspendedRacePointsScaleUnder25?: number[]
  suspendedRacePointsScale25To50?: number[]
  suspendedRacePointsScale50To75?: number[]
  suspendedRacePointsScale75Plus?: number[]
  rookieMaxAge?: number
  rookieFpFineUsd?: number
  frozenAt?: string
}

/**
 * Cria snapshot congelado a partir de um ruleset versionado para gravar na carreira
 */
export function createFrozenRulesSnapshot(
  ruleset: VersionedRuleset = getDefaultRuleset(),
  /**
   * ENTREGA-01: política explícita a congelar. Quando omitida, é derivada do
   * próprio ruleset — logo uma carreira nova nasce com a política gravada e
   * imutável, e qualquer regra futura só vale para temporadas criadas depois.
   */
  scoringPolicy?: import('../services/scoringPolicyService').ScoringPolicy,
): FrozenRulesSnapshot {
  return {
    rulesetVersion: ruleset.version,
    scoring_policy:
      scoringPolicy ||
      (ruleset.pointsForFastestLap === false
        ? { ...RAPID_CAREER_2026_SCORING_POLICY }
        : { ...FIA_2026_SCORING_POLICY }),
    financialCapAmount: ruleset.financialCapAmount,
    financialCapStrict: ruleset.financialCapStrict,
    scoringSystem: ruleset.scoringSystem,
    pointsForFastestLap: ruleset.pointsForFastestLap,
    engineFreeze: ruleset.engineFreeze,
    freeToPlayDoesNotAlterPhysics: ruleset.freeToPlayDoesNotAlterPhysics,
    minWeightKg: ruleset.minWeightKg,
    sprintLapsRatio: ruleset.sprintLapsRatio ?? 0.3,
    sprintScoringSystem: ruleset.sprintScoringSystem ?? '8-7-6-5-4-3-2-1',
    sprintMandatoryTyreCompoundChange: ruleset.sprintMandatoryTyreCompoundChange ?? false,
    sprintPointsForFastestLap: ruleset.sprintPointsForFastestLap ?? false,
    engineAllocationPerDriver: ruleset.engineAllocationPerDriver ?? 4,
    fifthEngineSanctionPending: ruleset.fifthEngineSanctionPending ?? false,
    fifthEngineSanctionDescription:
      ruleset.fifthEngineSanctionDescription ||
      'REGULAMENTO FIA ART. 28.3: 5ª PU acarreta 10 posições no grid; 6ª ou posterior acarreta 5 posições.',
    fifthEngineGridPenalty: ruleset.fifthEngineGridPenalty ?? 10,
    subsequentEngineGridPenalty: ruleset.subsequentEngineGridPenalty ?? 5,
    engineExtraUnitCostUsd: ruleset.engineExtraUnitCostUsd ?? 1_500_000,
    redFlagAllowedInterventions: ruleset.redFlagAllowedInterventions ?? [
      'FRONT_WING_REPLACEMENT',
      'TYRE_CHANGE',
      'COOLING_CLEANING',
      'MINOR_DEBRIS_CLEARING',
    ],
    redFlagParcFermeRestrictions: ruleset.redFlagParcFermeRestrictions ?? [
      'ENGINE_RESTORATION',
      'SUSPENSION_REBUILD',
      'REFUELING',
      'PARTS_GEOMETRY_CHANGE',
    ],
    redFlagFrontWingRepairCostUsd: ruleset.redFlagFrontWingRepairCostUsd ?? 150_000,
    suspendedRaceMinConsecutiveGreenLaps: ruleset.suspendedRaceMinConsecutiveGreenLaps ?? 2,
    suspendedRacePointsScaleUnder25: ruleset.suspendedRacePointsScaleUnder25 ?? [6, 4, 3, 2, 1],
    suspendedRacePointsScale25To50: ruleset.suspendedRacePointsScale25To50 ?? [
      13, 10, 8, 6, 5, 4, 3, 2, 1,
    ],
    suspendedRacePointsScale50To75: ruleset.suspendedRacePointsScale50To75 ?? [
      19, 14, 12, 10, 8, 6, 4, 3, 2, 1,
    ],
    suspendedRacePointsScale75Plus: ruleset.suspendedRacePointsScale75Plus ?? [
      25, 18, 15, 12, 10, 8, 6, 4, 2, 1,
    ],
    rookieMaxAge: ruleset.rookieMaxAge ?? 22,
    rookieFpFineUsd: ruleset.rookieFpFineUsd ?? 100_000,
    frozenAt: new Date().toISOString(),
  }
}

/**
 * Escalas Canônicas FIA 2026 para Corridas Interrompidas (Art. A2.2.1 / B5.14.2)
 * ATENÇÃO: NÃO multiplicar os pontos normais por porcentagens. São tabelas específicas regulamentares.
 */
export const FIA_SUSPENDED_RACE_POINTS = {
  UNDER_25: [6, 4, 3, 2, 1],
  TIER_25_TO_50: [13, 10, 8, 6, 5, 4, 3, 2, 1],
  TIER_50_TO_75: [19, 14, 12, 10, 8, 6, 4, 3, 2, 1],
  TIER_75_PLUS: [25, 18, 15, 12, 10, 8, 6, 4, 2, 1],
} as const

/**
 * Formata valor monetário de milhões de dólares (ex: $135M ou $135.000.000)
 */
export function formatCurrencyMillions(amount: number): string {
  return `$${(amount / 1_000_000).toFixed(0)}M`
}

export function formatCurrencyFull(amount: number): string {
  return `$${amount.toLocaleString('pt-BR')} / ano`
}

/**
 * Escala de pontuação oficial do Grande Prêmio Principal FIA / APEX 2026: 25, 18, 15, 12, 10, 8, 6, 4, 2, 1
 */
export const FIA_GP_POINTS_SCALE = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1]

/**
 * Escala de pontuação oficial da Sprint FIA / APEX 2026: 8, 7, 6, 5, 4, 3, 2, 1
 */
export const FIA_SPRINT_POINTS_SCALE = [8, 7, 6, 5, 4, 3, 2, 1]

/**
 * Calcula a distância da Corrida Sprint conforme regulamento versionado:
 * Voltas Sprint = ceil(sprintLapsRatio * voltas do GP principal)
 */
export function computeSprintLaps(mainGrandPrixLaps: number, ruleset?: VersionedRuleset): number {
  const ratio = ruleset?.sprintLapsRatio ?? 0.3
  return Math.max(1, Math.ceil(mainGrandPrixLaps * ratio))
}

/**
 * Validação financeira dupla e independente:
 * 1. Disponibilidade de Caixa (INV-05: sem dinheiro mágico)
 * 2. Teto de Gastos Regulamentar Anual (INV-04: bloqueio de teto orçamentário)
 */
export interface FinancialCheckResult {
  allowed: boolean
  reason?: string
  cashCheck: {
    passed: boolean
    required: number
    available: number
    reserved: number
    effectiveAvailable: number
  }
  costCapCheck: {
    passed: boolean
    cost: number
    spent: number
    capBudget: number
    reservedCap: number
    remainingCap: number
    projectedSpent: number
    isCapStrict: boolean
  }
}

export function validateFinancialOperation(params: {
  cost: number
  currentCash: number
  costCapSpent: number
  costCapBudget: number
  costCapStrict?: boolean
  reservedCash?: number
  reservedCostCap?: number
  countsAgainstCostCap?: boolean
}): FinancialCheckResult {
  const {
    cost,
    currentCash,
    costCapSpent,
    costCapBudget,
    costCapStrict = true,
    reservedCash = 0,
    reservedCostCap = 0,
    countsAgainstCostCap = true,
  } = params

  const effectiveAvailableCash = currentCash - reservedCash
  const cashPassed = effectiveAvailableCash >= cost

  const remainingCap = costCapBudget - (costCapSpent + reservedCostCap)
  const projectedSpent = costCapSpent + (countsAgainstCostCap ? cost : 0)
  const capPassed = !costCapStrict || !countsAgainstCostCap || cost <= remainingCap

  let reason: string | undefined
  if (!cashPassed) {
    reason = `Saldo em caixa insuficiente: requer $${(cost / 1_000_000).toFixed(2)}M, disponível $${(
      effectiveAvailableCash / 1_000_000
    ).toFixed(
      2,
    )}M${reservedCash > 0 ? ` (reservas: $${(reservedCash / 1_000_000).toFixed(2)}M)` : ''}.`
  } else if (!capPassed) {
    reason = `Bloqueio de Teto de Gastos (INV-04): a operação totalizaria $${(
      projectedSpent / 1_000_000
    ).toFixed(
      2,
    )}M, excedendo o teto anual de $${(costCapBudget / 1_000_000).toFixed(0)}M (margem restante: $${(
      remainingCap / 1_000_000
    ).toFixed(2)}M).`
  }

  return {
    allowed: cashPassed && capPassed,
    reason,
    cashCheck: {
      passed: cashPassed,
      required: cost,
      available: currentCash,
      reserved: reservedCash,
      effectiveAvailable: effectiveAvailableCash,
    },
    costCapCheck: {
      passed: capPassed,
      cost: countsAgainstCostCap ? cost : 0,
      spent: costCapSpent,
      capBudget: costCapBudget,
      reservedCap: reservedCostCap,
      remainingCap,
      projectedSpent,
      isCapStrict: costCapStrict,
    },
  }
}
