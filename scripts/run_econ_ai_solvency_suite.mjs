/**
 * scripts/run_econ_ai_solvency_suite.mjs
 * APEX GP Manager 2.0 — ECON-AI-SOLVENCY-01
 *
 * Runner CLI da suíte canônica de testes de solvência da IA (AIS-01 a AIS-16).
 */

import { runAiSolvencyTestSuite } from '../src/data/isolatedAiSolvencyTests.ts'

console.log('='.repeat(78))
console.log('APEX GP MANAGER 2.0 — SUÍTE DE TESTES: ECON-AI-SOLVENCY-01')
console.log('='.repeat(78))

try {
  const result = runAiSolvencyTestSuite()

  console.log(`\nVersão: ${result.version}`)
  console.log(`Data/Hora: ${result.timestamp}`)
  console.log(`Total de verificações: ${result.totalChecks}`)
  console.log(`Aprovadas: ${result.checksPassed}/${result.totalChecks}\n`)

  console.log('-'.repeat(78))
  for (const sc of result.scenarios) {
    const statusTag = sc.passed ? '[PASS]' : '[FAIL]'
    console.log(`${statusTag} ${sc.code}: ${sc.title}`)
    console.log(`       ${sc.message}`)
    if (sc.details) {
      console.log(`       Detalhes: ${JSON.stringify(sc.details)}`)
    }
  }
  console.log('-'.repeat(78))

  if (result.passed) {
    console.log('\n✅ RESULTADO: TODOS OS TESTES AIS-01 A AIS-16 PASSARAM COM SUCESSO!\n')
    process.exit(0)
  } else {
    console.error('\n❌ RESULTADO: ALGUNS TESTES FALHARAM.\n')
    process.exit(1)
  }
} catch (err) {
  console.error('\n❌ ERRO FATAL AO EXECUTAR A SUÍTE DE TESTES:', err)
  process.exit(1)
}
