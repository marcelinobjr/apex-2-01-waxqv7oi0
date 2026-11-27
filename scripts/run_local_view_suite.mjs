// scripts/run_local_view_suite.mjs
// APEX GP Manager 2.0 — Execução da suíte canônica OFFLINE-02A (LOCAL-VIEW-01 a 04)
// Executável isoladamente em ambiente Node para verificação contínua da lógica de projeção.

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const rootDir = path.resolve(__dirname, '..')

// Garantir polyfill mínimo de localStorage para ambiente Node puro de testes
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
  console.log('🏎️  APEX GP MANAGER 2.0 — SUÍTE CANÔNICA OFFLINE-02A')
  console.log('   Cenários: LOCAL-VIEW-01, LOCAL-VIEW-02, LOCAL-VIEW-03, LOCAL-VIEW-04')
  console.log('======================================================================\n')

  try {
    const { executeLocalViewTestSuite } = await import('../src/data/isolatedLocalViewTests.ts')
    const report = await executeLocalViewTestSuite()

    console.log('📊 RESULTADO DA SUÍTE DE PROJEÇÃO LOCAL:')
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
      console.error(`❌ Falha em ${report.failedCount} cenário(s) da suíte LOCAL-VIEW.`)
      process.exit(1)
    }

    console.log('✅ Todos os cenários de lógica LOCAL-VIEW-01 a 04 foram APROVADOS!')
  } catch (err) {
    console.error('❌ Falha crítica ao executar executeLocalViewTestSuite:', err)
    process.exit(1)
  }
}

main().catch((err) => {
  console.error('Erro geral:', err)
  process.exit(1)
})
