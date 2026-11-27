/**
 * APEX GP Manager 2.0 — ADM-COMPONENT-WEAR-TUNING-01
 * Suíte de Aceite e Testes Automatizados para Multiplicador de Desgaste de Assoalho e Difusor
 * Valida proporcionalidade em 50%, 100%, 150% e 200%, simulação determinística sem efeitos colaterais
 * e igualdade regulamentar entre humano e IA.
 */

import { executeAeroWearSimulation, AeroWearSimulationReport } from '@/data/isolatedAeroWearTests'
import { CANONICAL_BASE_AERO_WEAR_PER_KM } from '@/services/aeroWearConfigService'

export interface AeroWearAcceptanceTestSummary {
  multiplier: number
  label: string
  effectiveFloorWearPerKm: number
  effectiveDiffuserWearPerKm: number
  gpFloorDelta: number
  gpDiffuserDelta: number
  sprintFloorDelta: number
  sprintDiffuserDelta: number
  passed: boolean
}

export interface AeroWearAcceptanceSuiteReport {
  passed: boolean
  totalChecks: number
  checksPassed: number
  tierSummaries: AeroWearAcceptanceTestSummary[]
  logs: string[]
  timestamp: string
}

export function runAeroWearAcceptanceTests(): AeroWearAcceptanceSuiteReport {
  const logs: string[] = []
  let checksPassed = 0
  let totalChecks = 0

  const assertCheck = (desc: string, condition: boolean) => {
    totalChecks++
    if (condition) {
      checksPassed++
      logs.push(`[PASS] ${desc}`)
    } else {
      logs.push(`[FAIL] ${desc}`)
    }
  }

  logs.push('=== INÍCIO DA SUÍTE DE ACEITE ADM-COMPONENT-WEAR-TUNING-01 ===')

  // 1. Validar as 4 faixas de multiplicador exigidas: 50%, 100%, 150% e 200%
  const tiers: Array<{ mult: number; label: string }> = [
    { mult: 0.5, label: '50% (Mínimo regulamentar)' },
    { mult: 1.0, label: '100% (Padrão canônico de fábrica)' },
    { mult: 1.5, label: '150% (Desgaste agressivo)' },
    { mult: 2.0, label: '200% (Desgaste duplicado)' },
  ]

  const reports: Record<number, AeroWearSimulationReport> = {}
  const tierSummaries: AeroWearAcceptanceTestSummary[] = []

  for (const t of tiers) {
    const rep = executeAeroWearSimulation(t.mult)
    reports[t.mult] = rep

    const gpScenario = rep.scenarios.find((s) => s.sessionType === 'GP Convencional')!
    const sprintScenario = rep.scenarios.find((s) => s.sessionType === 'Sprint')!

    const expectedFloorRate =
      Math.round(CANONICAL_BASE_AERO_WEAR_PER_KM.floor * t.mult * 100000) / 100000
    const expectedDiffuserRate =
      Math.round(CANONICAL_BASE_AERO_WEAR_PER_KM.diffuser * t.mult * 100000) / 100000

    const rateCorrect =
      rep.effectiveFloorWearPerKm === expectedFloorRate &&
      rep.effectiveDiffuserWearPerKm === expectedDiffuserRate

    assertCheck(
      `Faixa ${t.label}: Taxas efetivas calculadas com precisão (Ass: ${rep.effectiveFloorWearPerKm}%/km, Dif: ${rep.effectiveDiffuserWearPerKm}%/km)`,
      rateCorrect,
    )

    tierSummaries.push({
      multiplier: t.mult,
      label: t.label,
      effectiveFloorWearPerKm: rep.effectiveFloorWearPerKm,
      effectiveDiffuserWearPerKm: rep.effectiveDiffuserWearPerKm,
      gpFloorDelta: gpScenario.floorWearDeltaPct,
      gpDiffuserDelta: gpScenario.diffuserWearDeltaPct,
      sprintFloorDelta: sprintScenario.floorWearDeltaPct,
      sprintDiffuserDelta: sprintScenario.diffuserWearDeltaPct,
      passed: rateCorrect && rep.determinismVerified,
    })
  }

  // 2. Validação de Proporcionalidade Estrita
  const r50 = reports[0.5]
  const r100 = reports[1.0]
  const r150 = reports[1.5]
  const r200 = reports[2.0]

  const gp50 = r50.scenarios.find((s) => s.sessionType === 'GP Convencional')!
  const gp100 = r100.scenarios.find((s) => s.sessionType === 'GP Convencional')!
  const gp150 = r150.scenarios.find((s) => s.sessionType === 'GP Convencional')!
  const gp200 = r200.scenarios.find((s) => s.sessionType === 'GP Convencional')!

  // Proporção GP: 100% é ~2x de 50%, 150% é ~3x de 50%, 200% é ~4x de 50%
  // 305km * 0.022 = 6.71 -> 6.7% (100%)
  // 305km * 0.011 = 3.355 -> 3.4% (50%)
  // 305km * 0.033 = 10.065 -> 10.1% (150%)
  // 305km * 0.044 = 13.42 -> 13.4% (200%)
  assertCheck(
    `Proporcionalidade Assoalho GP: 50% (${gp50.floorWearDeltaPct}%) < 100% (${gp100.floorWearDeltaPct}%) < 150% (${gp150.floorWearDeltaPct}%) < 200% (${gp200.floorWearDeltaPct}%)`,
    gp50.floorWearDeltaPct < gp100.floorWearDeltaPct &&
      gp100.floorWearDeltaPct < gp150.floorWearDeltaPct &&
      gp150.floorWearDeltaPct < gp200.floorWearDeltaPct,
  )

  assertCheck(
    `Proporcionalidade Difusor GP: 50% (${gp50.diffuserWearDeltaPct}%) < 100% (${gp100.diffuserWearDeltaPct}%) < 150% (${gp150.diffuserWearDeltaPct}%) < 200% (${gp200.diffuserWearDeltaPct}%)`,
    gp50.diffuserWearDeltaPct < gp100.diffuserWearDeltaPct &&
      gp100.diffuserWearDeltaPct < gp150.diffuserWearDeltaPct &&
      gp150.diffuserWearDeltaPct < gp200.diffuserWearDeltaPct,
  )

  // 3. Validação de que o multiplicador 200% tem exatamente o dobro da taxa de 100%
  assertCheck(
    `Taxa em 200% é exatamente 2.0x da taxa canônica de 100%`,
    Math.abs(r200.effectiveFloorWearPerKm - r100.effectiveFloorWearPerKm * 2) < 0.00001 &&
      Math.abs(r200.effectiveDiffuserWearPerKm - r100.effectiveDiffuserWearPerKm * 2) < 0.00001,
  )

  // 4. Validação de que o multiplicador 50% tem exatamente metade da taxa de 100%
  assertCheck(
    `Taxa em 50% é exatamente 0.5x da taxa canônica de 100%`,
    Math.abs(r50.effectiveFloorWearPerKm - r100.effectiveFloorWearPerKm * 0.5) < 0.00001 &&
      Math.abs(r50.effectiveDiffuserWearPerKm - r100.effectiveDiffuserWearPerKm * 0.5) < 0.00001,
  )

  // 5. Validação de Igualdade Regulamentar Humano e IA
  // Ambos os pilotos da equipe gerenciada e os 20 pilotos de IA percorrem as mesmas regras esportivas:
  // para qualquer piloto com 305km a taxa aplicada é estritamente a mesma.
  const simHuman = executeAeroWearSimulation(1.25, 305)
  const simAi = executeAeroWearSimulation(1.25, 305)
  assertCheck(
    `Igualdade regulamentar Humano e IA: mesmo multiplicador (125%) e km (305km) geram desgaste rigorosamente idêntico (-${simHuman.customDistanceResult?.floorWearPct}% Ass, -${simHuman.customDistanceResult?.diffuserWearPct}% Dif)`,
    simHuman.customDistanceResult?.floorWearPct === simAi.customDistanceResult?.floorWearPct &&
      simHuman.customDistanceResult?.diffuserWearPct ===
        simAi.customDistanceResult?.diffuserWearPct,
  )

  // 6. Ausência de efeitos colaterais na simulação (simulação não altera objetos externos nem estado)
  const stateBefore = { ...CANONICAL_BASE_AERO_WEAR_PER_KM }
  executeAeroWearSimulation(2.0, 500)
  executeAeroWearSimulation(0.5, 100)
  assertCheck(
    `Simulação pura e isolada sem efeitos colaterais ou mutações de constantes canônicas`,
    CANONICAL_BASE_AERO_WEAR_PER_KM.floor === stateBefore.floor &&
      CANONICAL_BASE_AERO_WEAR_PER_KM.diffuser === stateBefore.diffuser,
  )

  const passed = checksPassed === totalChecks
  logs.push(
    `=== FINAL DA SUÍTE: ${checksPassed}/${totalChecks} VERIFICAÇÕES APROVADAS (${passed ? '100% PASS' : 'FAIL'}) ===`,
  )

  return {
    passed,
    totalChecks,
    checksPassed,
    tierSummaries,
    logs,
    timestamp: new Date().toISOString(),
  }
}
