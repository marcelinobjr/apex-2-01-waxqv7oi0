/**
 * APEX GP Manager 2.0 — Suíte SIMULATOR-INTEGRATION-01 (fase 1)
 *
 * Valida o que foi aprovado em 11/11/2026:
 * 1. Capacidade de horas e custo por GP sobem com o nível (custo ~10x o original).
 * 2. Bloco de 4h por sessão; orçamento de horas do nível é respeitado.
 * 3. Teto de 12h por piloto por GP.
 * 4. A fidelidade aumenta a precisão efetiva do feedback do piloto.
 * 5. A precisão resultante NUNCA passa do teto do motor (0.99).
 * 6. A Preparação para GP rende pace, com teto absoluto de 0,05s.
 * 7. Sem alocação, o comportamento é idêntico ao anterior (bônus zero).
 * 8. O custo anual do nível 5 é relevante frente ao teto (restrição real, não decorativa).
 */

import {
  applyFeedbackBonus,
  computeSimulatorAllocation,
  getSimulatorLevelSpec,
  GP_PREP_MAX_GAIN_S,
  HOURS_PER_SESSION,
  MAX_HOURS_PER_DRIVER,
  SIMULATOR_LEVELS,
} from '@/services/simulatorService'

export interface SimulatorIntegrationTestReport {
  timestamp: string
  passed: boolean
  checksPassed: number
  totalChecks: number
  logs: string[]
}

export function executeSimulatorIntegrationTests(): SimulatorIntegrationTestReport {
  const logs: string[] = []
  const results: boolean[] = []
  const check = (id: string, name: string, ok: boolean, detail = '') => {
    logs.push(`[${ok ? 'PASS' : 'FAIL'}] ${id} ${name}${detail ? ` — ${detail}` : ''}`)
    results.push(ok)
  }

  logs.push('=== INICIANDO SUÍTE SIMULATOR-INTEGRATION-01 (fase 1) ===')

  // 1. Capacidade e custo crescentes.
  const horas = [1, 2, 3, 4, 5].map((lv) => getSimulatorLevelSpec(lv).hoursPerGp)
  const custos = [1, 2, 3, 4, 5].map((lv) => getSimulatorLevelSpec(lv).costPerGpUsd)
  const crescente = horas.every((h, i) => i === 0 || h > horas[i - 1])
  const custoCrescente = custos.every((c, i) => i === 0 || c > custos[i - 1])
  check(
    'SIM-01',
    'Horas por GP e custo crescem com o nível',
    crescente && custoCrescente,
    `horas=${horas.join('/')} · custo=US$ ${custos.map((c) => c / 1000).join('/')}k`,
  )

  // 2. Custo escalado ~10x (decisão do dono: dinheiro volta a limitar).
  const custoNv5 = getSimulatorLevelSpec(5).costPerGpUsd
  const custoAnualNv5 = custoNv5 * 24
  const tetoAnual = 135_000_000
  const pctTeto = Math.round((custoAnualNv5 / tetoAnual) * 1000) / 10
  check(
    'SIM-02',
    'Custo do nível 5 em 24 GPs representa fatia relevante do teto (>10%)',
    pctTeto > 10,
    `US$ ${(custoAnualNv5 / 1e6).toFixed(1)}M por temporada = ${pctTeto}% do teto de US$ 135M`,
  )

  // 3. Orçamento de horas respeitado.
  const nivel3 = computeSimulatorAllocation({
    level: 3,
    eventKey: 'evt_test',
    allocations: [
      { driverId: 'pil_0001', training: 'GP_PREP', hours: 12 },
      { driverId: 'pil_0002', training: 'GP_PREP', hours: 12 },
    ],
  })
  check(
    'SIM-03',
    'Alocação dentro do orçamento é aceita (24h de 24h no nível 3)',
    nivel3.valid && nivel3.hoursUsed === 24 && nivel3.hoursRemaining === 0,
    `usadas=${nivel3.hoursUsed}h · restantes=${nivel3.hoursRemaining}h`,
  )

  // 4. Excesso de horas é recusado, não truncado em silêncio.
  const excesso = computeSimulatorAllocation({
    level: 2,
    eventKey: 'evt_test',
    allocations: [{ driverId: 'pil_0001', training: 'GP_PREP', hours: 20 }],
  })
  check(
    'SIM-04',
    'Exceder a capacidade do nível é recusado com erro explícito',
    !excesso.valid && excesso.errors.length > 0,
    excesso.errors[0] || 'sem erro (falha)',
  )

  // 5. Bloco de 4h.
  const blocoInvalido = computeSimulatorAllocation({
    level: 3,
    eventKey: 'evt_test',
    allocations: [{ driverId: 'pil_0001', training: 'GP_PREP', hours: 6 }],
  })
  check(
    'SIM-05',
    `Sessão fora do bloco de ${HOURS_PER_SESSION}h é recusada`,
    !blocoInvalido.valid,
    blocoInvalido.errors[0] || 'sem erro (falha)',
  )

  // 6. Teto por piloto.
  const tetoPiloto = computeSimulatorAllocation({
    level: 5,
    eventKey: 'evt_test',
    allocations: [{ driverId: 'pil_0001', training: 'GP_PREP', hours: 16 }],
  })
  check(
    'SIM-06',
    `Teto de ${MAX_HOURS_PER_DRIVER}h por piloto é aplicado (16h em 40h de capacidade)`,
    !tetoPiloto.valid,
    tetoPiloto.errors[0] || 'sem erro (falha)',
  )

  // 7. Fidelidade aumenta a precisão do feedback.
  const base = 0.7
  const comNv5 = applyFeedbackBonus(base, getSimulatorLevelSpec(5).feedbackAccuracyBonus)
  const comNv1 = applyFeedbackBonus(base, getSimulatorLevelSpec(1).feedbackAccuracyBonus)
  check(
    'SIM-07',
    'Fidelidade do nível 5 melhora a precisão do feedback; nível 1 não altera',
    comNv5 > base && comNv1 === base,
    `base=${base} · nv1=${comNv1} · nv5=${comNv5}`,
  )

  // 8. Precisão nunca passa do teto do motor.
  const noTeto = applyFeedbackBonus(0.98, getSimulatorLevelSpec(5).feedbackAccuracyBonus)
  check(
    'SIM-08',
    'Bônus de fidelidade nunca ultrapassa o teto de 0,99 do motor',
    noTeto <= 0.99,
    `0.98 + bônus = ${noTeto}`,
  )

  // 9. Pace da Preparação para GP respeita o teto absoluto.
  const prep = computeSimulatorAllocation({
    level: 5,
    eventKey: 'evt_test',
    allocations: [{ driverId: 'pil_0001', training: 'GP_PREP', hours: MAX_HOURS_PER_DRIVER }],
  })
  const ganho = prep.paceGainByDriver['pil_0001'] || 0
  check(
    'SIM-09',
    `Ganho de Preparação para GP respeita o teto de ${GP_PREP_MAX_GAIN_S}s/volta`,
    ganho > 0 && ganho <= GP_PREP_MAX_GAIN_S,
    `${ganho}s por volta no nível 5`,
  )

  // 10. Fidelidade menor rende menos pace que fidelidade maior.
  const prepNv1 = computeSimulatorAllocation({
    level: 1,
    eventKey: 'evt_test',
    allocations: [{ driverId: 'pil_0001', training: 'GP_PREP', hours: 8 }],
  })
  const ganhoNv1 = prepNv1.paceGainByDriver['pil_0001'] || 0
  check(
    'SIM-10',
    'Simulador de nível 1 rende menos pace que o de nível 5',
    ganhoNv1 < ganho,
    `nv1=${ganhoNv1}s vs nv5=${ganho}s`,
  )

  // 11. Sem alocação, nada muda (retrocompatibilidade).
  const vazio = computeSimulatorAllocation({ level: 3, eventKey: 'evt_test', allocations: [] })
  check(
    'SIM-11',
    'Sem horas alocadas, nenhum bônus é aplicado (comportamento anterior preservado)',
    vazio.valid &&
      Object.keys(vazio.feedbackAccuracyByDriver).length === 0 &&
      Object.keys(vazio.paceGainByDriver).length === 0,
  )

  // 12. Treino que não é Preparação para GP não inventa pace.
  const semPace = computeSimulatorAllocation({
    level: 5,
    eventKey: 'evt_test',
    allocations: [{ driverId: 'pil_0001', training: 'TYRE_MANAGEMENT', hours: 8 }],
  })
  check(
    'SIM-12',
    'Treino sem ganho de pace implementado não gera pace (fase 2 ainda não existe)',
    (semPace.paceGainByDriver['pil_0001'] || 0) === 0,
  )

  // 13. Os cinco níveis existem e têm fidelidade crescente.
  const fidelidades = [1, 2, 3, 4, 5].map((lv) => SIMULATOR_LEVELS[lv].fidelity)
  const fidelCrescente = fidelidades.every((f, i) => i === 0 || f > fidelidades[i - 1])
  check(
    'SIM-13',
    'Fidelidade cresce de 60% a 95% ao longo dos cinco níveis',
    fidelCrescente && fidelidades[0] === 0.6 && fidelidades[4] === 0.95,
    fidelidades.map((f) => `${Math.round(f * 100)}%`).join('/'),
  )

  const checksPassed = results.filter(Boolean).length
  const totalChecks = results.length
  const passed = checksPassed === totalChecks
  logs.push(
    `=== SIMULATOR-INTEGRATION-01: ${passed ? 'TODOS OS TESTES APROVADOS (PASS)' : `FALHA (${checksPassed}/${totalChecks})`} ===`,
  )

  return { timestamp: new Date().toISOString(), passed, checksPassed, totalChecks, logs }
}
