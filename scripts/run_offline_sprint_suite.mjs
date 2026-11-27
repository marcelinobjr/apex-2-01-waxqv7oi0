/**
 * APEX GP MANAGER 2.0 — OFFLINE-05
 * Runner Node.js para validação dos cenários OS-01 a OS-24 da Corrida Sprint Offline.
 */

import { executeOfflineSprintTestSuite } from '../src/data/isolatedOfflineSprintTests.js'

async function run() {
  console.log('===================================================================')
  console.log('APEX GP MANAGER 2.0 — SUÍTE DE TESTES SPRINT OFFLINE (OS-01..24)')
  console.log('===================================================================')

  const report = await executeOfflineSprintTestSuite()

  console.log(`Versão: ${report.version}`)
  console.log(`Executado em: ${report.executedAt}`)
  console.log(`Ambiente: ${report.environment}`)
  console.log(`IndexedDB Nativo Disponível: ${report.isRealIndexedDBAvailable}`)
  console.log('-------------------------------------------------------------------')

  for (const s of report.scenarios) {
    const icon = s.status === 'PASS' ? '✅' : s.status === 'BLOCKED' ? '⚠️' : '❌'
    console.log(`${icon} [${s.id}] ${s.name} => ${s.status}`)
    console.log(`   Detalhes: ${s.details}`)
  }

  console.log('===================================================================')
  console.log(
    `RESUMO: PASS=${report.totalPassed} | FAIL=${report.totalFailed} | BLOCKED=${report.totalBlocked}`,
  )
  console.log('===================================================================')
}

run().catch((err) => {
  console.error('Falha na execução do runner da suíte de sprint offline:', err)
  process.exit(1)
})
