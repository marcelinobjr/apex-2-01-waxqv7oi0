/**
 * APEX GP MANAGER 2.0 — TAREFA CATALOG-CIRCUITS-01
 * Runner de Terminal para a Suíte Canônica do Catálogo de Circuitos (CC-01 a CC-06).
 *
 * Comando: npm run test:circuit-catalog
 */

import { executeCircuitCatalogTestSuite } from '../src/data/isolatedCircuitCatalogTests.ts'

async function run() {
  console.log('='.repeat(80))
  console.log(
    'APEX GP MANAGER 2.0 — SUÍTE DE TESTES DO CATÁLOGO DE CIRCUITOS (CATALOG-CIRCUITS-01)',
  )
  console.log('Validando cenários CC-01 a CC-06 contra o catálogo canônico (CSV/PocketBase/SVG)...')
  console.log('='.repeat(80))

  const report = executeCircuitCatalogTestSuite()

  console.log(`\nVersão do Sistema: ${report.version}`)
  console.log(`Executado em: ${report.timestamp}`)
  console.log(`Suíte: ${report.suiteName}`)
  console.log('-'.repeat(80))

  for (const s of report.scenarios) {
    const statusIcon = s.passed ? '✅ PASS' : '❌ FAIL'
    console.log(`[${s.scenarioId}] ${statusIcon}: ${s.scenarioName}`)
    console.log(`     Detalhes: ${s.details}`)
    if (s.metrics) {
      console.log(`     Métricas: ${JSON.stringify(s.metrics)}`)
    }
  }

  console.log('='.repeat(80))
  console.log(
    `TOTAL: ${report.totalChecks} | PASS: ${report.checksPassed} | FAIL: ${report.totalChecks - report.checksPassed}`,
  )
  console.log('='.repeat(80))

  if (!report.passed) {
    console.error('\n[RESULTADO OFICIAL]: FALHA na suíte de testes do catálogo de circuitos.')
    process.exit(1)
  } else {
    console.log('\n[RESULTADO OFICIAL]: APROVADO 100% — Catálogo de circuitos canônico homologado.')
    process.exit(0)
  }
}

run().catch((err) => {
  console.error('Erro fatal durante a execução do runner:', err)
  process.exit(1)
})
