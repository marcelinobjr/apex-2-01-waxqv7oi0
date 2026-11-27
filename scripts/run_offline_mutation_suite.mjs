// scripts/run_offline_mutation_suite.mjs
// APEX GP Manager 2.0 — Execução da suíte canônica OFFLINE-02B (OMF-01 a OMF-14)
// Suíte de testes da primeira mutação local + outbox transacional no IndexedDB.

import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

// Garantir polyfill mínimo de localStorage para ambiente de terminal / Node puro
if (typeof globalThis.localStorage === 'undefined') {
  const store = new Map()
  globalThis.localStorage = {
    getItem: (key) => store.get(key) || null,
    setItem: (key, val) => store.set(key, String(val)),
    removeItem: (key) => store.delete(key),
    clear: () => store.clear(),
  }
}

async function main() {
  console.log('======================================================================')
  console.log('🏎️  APEX GP MANAGER 2.0 — SUÍTE CANÔNICA OFFLINE-02B')
  console.log('   Cenários: OMF-01 a OMF-14 (Mutação Local + Outbox Transacional)')
  console.log('======================================================================\n')

  try {
    const { executeOfflineMutationTestSuite } =
      await import('../src/data/isolatedOfflineMutationTests.ts')
    const report = await executeOfflineMutationTestSuite()

    console.log('📊 RESULTADO DA SUÍTE DE MUTAÇÃO LOCAL & OUTBOX:')
    console.log(`- Nome: ${report.suiteName}`)
    console.log(`- Versão: ${report.version}`)
    console.log(`- Executado em: ${report.executedAt}`)
    console.log(
      `- Placar: ${report.passedCount} PASS / ${report.failedCount} FAIL / ${report.blockedCount} BLOCKED (Total: ${report.totalCount})\n`,
    )

    for (const sc of report.scenarios) {
      console.log(`----------------------------------------------------------------------`)
      console.log(`[${sc.status}] ${sc.code}: ${sc.name}`)
      console.log(`  Duração: ${sc.durationMs}ms`)
      console.log(`  Detalhes: ${sc.details}`)
      if (sc.diagnostics) {
        console.log(`  Diagnósticos:`, JSON.stringify(sc.diagnostics, null, 2))
      }
    }
    console.log(`----------------------------------------------------------------------\n`)

    if (report.failedCount > 0) {
      console.error(`❌ Falha em ${report.failedCount} cenário(s) da suíte OFFLINE-02B.`)
      process.exit(1)
    }

    if (report.blockedCount > 0) {
      console.log(
        `ℹ️  ${report.blockedCount} cenário(s) assinalados como BLOCKED (IndexedDB real indisponível neste ambiente de terminal - homologar no navegador com IndexedDB ativo).`,
      )
    } else {
      console.log('✅ Todos os cenários da suíte OFFLINE-02B foram APROVADOS!')
    }
  } catch (err) {
    console.error('❌ Falha crítica ao executar executeOfflineMutationTestSuite:', err)
    process.exit(1)
  }
}

main().catch((err) => {
  console.error('Erro geral:', err)
  process.exit(1)
})
