/**
 * src/data/industrialCycleRecoveryContracts.ts
 *
 * APEX 2.01 — E3-B2-B-R2C: CONTRATOS DA SUÍTE DE REGRESSÃO TEMPORAL E
 * OPERACIONAL DOS CICLOS INDUSTRIAIS (tipos, classificação e helpers).
 *
 * A suíte NÃO implementa uma segunda lógica industrial: reutiliza as funções
 * puras canônicas de src/services/industrialPolicy.ts e
 * src/services/industrialStates.ts. Cenários que exigem execução real de
 * hooks/transações no backend são classificados como FUNCIONAL-REQUER BACKEND
 * e NUNCA são declarados aprovados por simulação em memória.
 */

import {
  buildIndustrialCycleKey,
  computeIndustrialCapacity,
  type IndustrialQueueOrder,
} from '@/services/industrialPolicy'

/** Classificação canônica de cada cenário da suíte R2C. */
export type IndustrialScenarioClassification =
  | 'UNITÁRIO'
  | 'SIMULAÇÃO TRANSACIONAL'
  | 'FUNCIONAL-REQUER BACKEND'

/** Resultado de UMA verificação dentro de um cenário. */
export interface IndustrialCheckResult {
  label: string
  passed: boolean
  detail?: string
}

/** Resultado de UM cenário (grupo E3B2C-xx). */
export interface IndustrialScenarioResult {
  code: string
  title: string
  classification: IndustrialScenarioClassification
  passed: boolean
  functionalPending: boolean
  message: string
  checks: IndustrialCheckResult[]
}

/** Relatório agregado da suíte (formato consumido pelo runner .mjs). */
export interface IndustrialCycleRecoveryReport {
  suiteName: string
  version: string
  timestamp: string
  totalChecks: number
  checksPassed: number
  passed: boolean
  functionalPendingCount: number
  classificationTotals: Record<IndustrialScenarioClassification, number>
  scenarios: IndustrialScenarioResult[]
}

// ---------------------------------------------------------------------------
// Identidade canônica reutilizada por todos os cenários (dados de teste)
// ---------------------------------------------------------------------------

export const QA_CAREER_ID = 'qa-recovery-career-0001'
export const QA_TEAM_ID = 'qa-iso-team-0001'
export const QA_SEASON = 2027

/** Capacidade canônica via contrato real, com snapshot histórico de instalações. */
export function capacityFor(factoryLevel: number, industrialLevel: number): number {
  return computeIndustrialCapacity({
    teamId: QA_TEAM_ID,
    careerState: {
      facilities_state: { factory: factoryLevel, industrial_structure: industrialLevel },
    },
    career: { managed_team_id: QA_TEAM_ID },
  })
}

/** Chave de ciclo oficial (carreira/equipe/temporada/GP) via contrato real. */
export function officialCycleKey(gpId: string): string {
  return buildIndustrialCycleKey({
    careerId: QA_CAREER_ID,
    teamId: QA_TEAM_ID,
    seasonYear: QA_SEASON,
    gpId,
  })
}

/** Ordem de fabricação de teste (contrato IndustrialQueueOrder real). */
export function fabricationOrder(
  id: string,
  componentType: IndustrialQueueOrder['componentType'],
  quantity: number,
  priority = 1,
): IndustrialQueueOrder {
  return { id, kind: 'FABRICATION', componentType, priority, quantity }
}

// ---------------------------------------------------------------------------
// Helpers de verificação (sem `any`, sem casts)
// ---------------------------------------------------------------------------

export function check(label: string, passed: boolean, detail?: string): IndustrialCheckResult {
  return passed ? { label, passed } : { label, passed, detail: detail ?? 'verificação falhou' }
}

export function checkEqual(
  label: string,
  actual: unknown,
  expected: unknown,
): IndustrialCheckResult {
  const ok = actual === expected || JSON.stringify(actual) === JSON.stringify(expected)
  return check(
    label,
    ok,
    ok ? undefined : `esperado ${JSON.stringify(expected)}, obtido ${JSON.stringify(actual)}`,
  )
}

export function checkThrows(label: string, fn: () => unknown): IndustrialCheckResult {
  try {
    fn()
    return check(label, false, 'a chamada deveria lançar erro e não lançou')
  } catch {
    return check(label, true)
  }
}

/** Monta o resultado de um cenário a partir das verificações executadas. */
export function runScenario(params: {
  code: string
  title: string
  classification: IndustrialScenarioClassification
  checks: IndustrialCheckResult[]
  pendingNote?: string
}): IndustrialScenarioResult {
  const total = params.checks.length
  const passedCount = params.checks.filter((c) => c.passed).length
  const failed = params.checks.filter((c) => !c.passed)
  const functional = params.classification === 'FUNCIONAL-REQUER BACKEND'
  const parts = [`${passedCount}/${total} verificações executadas (${params.classification}).`]
  if (failed.length > 0) {
    parts.push(`Falhas: ${failed.map((f) => f.label).join('; ')}.`)
  }
  if (functional) {
    parts.push(
      `PENDENTE DE HOMOLOGAÇÃO FUNCIONAL: os comportamentos deste grupo (hooks, transações e persistência reais) NÃO foram executados contra o backend nesta suíte — ${params.pendingNote ?? 'homologação exigida em backend isolado'}.`,
    )
  }
  return {
    code: params.code,
    title: params.title,
    classification: params.classification,
    passed: failed.length === 0,
    functionalPending: functional,
    message: parts.join(' '),
    checks: params.checks,
  }
}
