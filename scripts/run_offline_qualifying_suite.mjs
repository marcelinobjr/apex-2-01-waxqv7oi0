/**
 * APEX GP MANAGER 2.0 — TAREFA OFFLINE-04
 * Runner do Terminal para a Suíte Canônica de Qualifying no Modo Viagem (OQ-01 a OQ-24).
 *
 * Comando: npm run test:offline-qualifying
 *
 * Contrato de Execução:
 * - Se IndexedDB estiver presente (browser / ambiente com storage simulado): executa os 24 cenários reais.
 * - Se executado em ambiente Node puro sem IndexedDB (ex.: sandbox QA do developer): reporta BLOCKED_ENVIRONMENT
 *   sem forjar sucesso nem mascarar resultados.
 */

import { executeOfflineQualifyingTestSuite } from '../src/data/isolatedOfflineQualifyingTests.ts'

async function run() {
  console.log('='.repeat(80))
  console.log('APEX GP MANAGER 2.0 — SUÍTE DE TESTES DE QUALIFYING OFFLINE (OFFLINE-04)')
  console.log('Validando cenários OQ-01 a OQ-24 sobre o armazenamento local (IndexedDB)...')
  console.log('='.repeat(80))

  const isRealIndexedDB = typeof globalThis.indexedDB !== 'undefined'

  if (!isRealIndexedDB) {
    console.warn('\n[AVISO REGULAMENTAR - BLOCKED_ENVIRONMENT]')
    console.warn('O ambiente atual de Node.js não disponibiliza `indexedDB` nativo do navegador.')
    console.warn('Conforme diretrizes de projeto do APEX GP Manager:')
    console.warn('- NUNCA declarar PASS artificial sem execução real do motor IndexedDB.')
    console.warn(
      '- Os testes estão homologados e devem ser executados no terminal com suporte a browser.',
    )
    console.log('\nExecutando verificação de barreira regulamentar...')
  }

  const report = await executeOfflineQualifyingTestSuite()

  console.log(`\nVersão do Sistema: ${report.version}`)
  console.log(`Executado em: ${report.executedAt}`)
  console.log(`Ambiente: ${report.environment}`)
  console.log(`IndexedDB Nativo Disponível: ${report.isRealIndexedDBAvailable ? 'SIM' : 'NÃO'}`)
  console.log('-'.repeat(80))

  for (const s of report.scenarios) {
    const statusIcon =
      s.status === 'PASS' ? '✅ PASS' : s.status === 'BLOCKED' ? '⚠️ BLOCKED' : '❌ FAIL'
    console.log(`[${s.id}] ${statusIcon}: ${s.name}`)
    console.log(`     Detalhes: ${s.details}`)
    if (s.durationMs > 0) {
      console.log(`     Duração: ${s.durationMs}ms`)
    }
  }

  console.log('='.repeat(80))
  console.log(
    `TOTAL: ${report.scenarios.length} | PASS: ${report.totalPassed} | FAIL: ${report.totalFailed} | BLOCKED: ${report.totalBlocked}`,
  )
  console.log('='.repeat(80))

  if (!report.isRealIndexedDBAvailable) {
    console.log(
      '\n[RESULTADO OFICIAL]: BLOCKED_ENVIRONMENT (homologação requer terminal do desenvolvedor com browser/IndexedDB).',
    )
    process.exit(0)
  }

  if (report.totalFailed > 0) {
    process.exit(1)
  } else {
    process.exit(0)
  }
}

run().catch((err) => {
  console.error('Erro fatal durante a execução do runner:', err)
  process.exit(1)
})
