/**
 * src/data/isolatedIndustrialCycleRecoveryTests.ts
 *
 * APEX 2.01 — E3-B2-B-R2C: SUÍTE DE REGRESSÃO TEMPORAL E OPERACIONAL DOS
 * CICLOS INDUSTRIAIS (16 grupos, E3B2C-01 a E3B2C-16).
 *
 * A suíte NÃO implementa uma segunda lógica industrial: cada cenário exercita
 * os contratos reais — src/services/industrialPolicy.ts (motor canônico E1),
 * src/services/industrialStates.ts (estados/chaves E2) — e os códigos de
 * backend homologados em pocketbase/hooks/industrial_cycle_core.js,
 * industrial_cycle_recovery.js, industrial_capacity_capture.js,
 * industrial_orders.js e migrações 0128–0133, que NÃO podem ser importados
 * aqui (JSVM/pb_hooks). Onde o comportamento só existe em hook/transação
 * server-side, o cenário é classificado como FUNCIONAL-REQUER BACKEND e é
 * DECLARADO pendente de homologação — jamais "aprovado por simulação".
 *
 * Classificação dos 16 grupos:
 * - UNITÁRIO ................ 02, 04, 14, 15, 16
 * - SIMULAÇÃO TRANSACIONAL .. 07, 09, 10
 * - FUNCIONAL-REQUER BACKEND. 01, 03, 05, 06, 08, 11, 12, 13
 *
 * Runner: scripts/run_industrial_cycle_recovery_suite.mjs (padrão E1/D1/B1).
 */

import type {
  IndustrialCycleRecoveryReport,
  IndustrialScenarioResult,
} from '@/data/industrialCycleRecoveryContracts'
import { APP_VERSION } from '@/config/version'
import {
  scenarioE3B2C01,
  scenarioE3B2C02,
  scenarioE3B2C03,
  scenarioE3B2C04,
} from '@/data/industrialCycleRecoveryCasesTimeline'
import {
  scenarioE3B2C05,
  scenarioE3B2C06,
  scenarioE3B2C07,
  scenarioE3B2C08,
} from '@/data/industrialCycleRecoveryCasesHistory'
import {
  scenarioE3B2C09,
  scenarioE3B2C10,
  scenarioE3B2C11,
  scenarioE3B2C12,
} from '@/data/industrialCycleRecoveryCasesQueue'
import {
  scenarioE3B2C13,
  scenarioE3B2C14,
  scenarioE3B2C15,
  scenarioE3B2C16,
} from '@/data/industrialCycleRecoveryCasesGovernance'

const SUITE_NAME = 'E3-B2-B-R2C — Regressão temporal e operacional dos ciclos industriais'

/** Executa os 16 grupos da suíte e devolve o relatório agregado. */
export function executeIndustrialCycleRecoveryTestSuite(): IndustrialCycleRecoveryReport {
  const scenarios: IndustrialScenarioResult[] = [
    scenarioE3B2C01(),
    scenarioE3B2C02(),
    scenarioE3B2C03(),
    scenarioE3B2C04(),
    scenarioE3B2C05(),
    scenarioE3B2C06(),
    scenarioE3B2C07(),
    scenarioE3B2C08(),
    scenarioE3B2C09(),
    scenarioE3B2C10(),
    scenarioE3B2C11(),
    scenarioE3B2C12(),
    scenarioE3B2C13(),
    scenarioE3B2C14(),
    scenarioE3B2C15(),
    scenarioE3B2C16(),
  ]

  const totalChecks = scenarios.reduce((acc, s) => acc + s.checks.length, 0)
  const checksPassed = scenarios.reduce(
    (acc, s) => acc + s.checks.filter((c) => c.passed).length,
    0,
  )
  const failedScenarios = scenarios.filter((s) => !s.passed)
  const functionalPendingCount = scenarios.filter((s) => s.functionalPending).length

  const classificationTotals = scenarios.reduce(
    (acc, s) => {
      acc[s.classification] = (acc[s.classification] ?? 0) + 1
      return acc
    },
    {} as IndustrialCycleRecoveryReport['classificationTotals'],
  )

  return {
    suiteName: SUITE_NAME,
    version: APP_VERSION,
    timestamp: new Date().toISOString(),
    totalChecks,
    checksPassed,
    passed: failedScenarios.length === 0,
    functionalPendingCount,
    classificationTotals,
    scenarios,
  }
}
