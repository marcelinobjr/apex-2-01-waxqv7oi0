/**
 * scripts/run_commercial_revenue_suite.mjs
 * Runner de validação autônoma do BLOCO A (REC-05).
 */

import { runCommercialRevenueTests } from '../src/data/isolatedCommercialRevenueTests.ts'

console.log('========================================================')
console.log('APEX GP MANAGER 2.0 — REC-05 COMMERCIAL REVENUE SUITE')
console.log('========================================================\n')

const results = runCommercialRevenueTests()
let passedCount = 0

for (const r of results) {
  const status = r.passed ? '✓ PASS' : '✗ FAIL'
  console.log(`[${r.code}] ${status} — ${r.name}`)
  console.log(`     Nota: ${r.message}`)
  if (r.details) {
    console.log(`     Detalhes: ${JSON.stringify(r.details)}`)
  }
  if (r.passed) passedCount++
}

console.log('\n--------------------------------------------------------')
console.log(`Resultado: ${passedCount}/${results.length} testes aprovados.`)
console.log('========================================================')

if (passedCount !== results.length) {
  process.exit(1)
}
