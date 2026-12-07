// scripts/run_component_specification_persistence_suite.mjs
// APEX GP Manager 2.0 — Execução direta e isolada da suíte D2 de PERSISTÊNCIA das especificações de componente.
//
// RUNNER-FIX-01 (07/12/2026): compilação extraída para
// `scripts/lib/industrial-suite-compile.mjs` — os 11 runners saíam com exit 2
// antes de rodar um teste (TS 6 + import.meta sem vite/client + emit CJS num
// projeto "type": "module"). A correção vive num lugar só.
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { rm, mkdir } from 'node:fs/promises'
import { prepareSuite } from './lib/industrial-suite-compile.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const PROJECT_ROOT = path.resolve(__dirname, '..')
const TEMP_DIR = path.join(PROJECT_ROOT, 'node_modules', '.component_spec_persistence_tmp')

async function main() {
  await rm(TEMP_DIR, { recursive: true, force: true })
  await mkdir(TEMP_DIR, { recursive: true })

  const suitePath = await prepareSuite({
    projectRoot: PROJECT_ROOT,
    entryRelative: 'src/data/isolatedComponentSpecificationPersistenceTests.ts',
    outDir: TEMP_DIR,
    suiteRelative: 'data/isolatedComponentSpecificationPersistenceTests.js',
  })

  const mod = await import(pathToFileURL(suitePath).href)
  const report = await mod.executeComponentSpecificationPersistenceTestSuite()

  console.log(`\nSuíte: ${report.suiteName}`)
  console.log(`Versão: ${report.version}`)
  console.log(`Executado em: ${report.timestamp}`)
  console.log(
    `Placar: ${report.checksPassed} PASS / ${report.totalChecks - report.checksPassed} FAIL\n`,
  )

  for (const s of report.scenarios) {
    const mark = s.passed ? '✅ [PASS]' : '❌ [FAIL]'
    console.log(`${mark} ${s.code}: ${s.title}`)
    console.log(`   ${s.message}`)
    if (s.details) console.log(`   Detalhes: ${JSON.stringify(s.details)}`)
  }

  await rm(TEMP_DIR, { recursive: true, force: true })

  console.log('\n' + '='.repeat(70))
  if (!report.passed) {
    console.error(`FALHA: ${report.totalChecks - report.checksPassed} teste(s) falharam`)
    process.exit(1)
  }
  console.log('SUCESSO: todos os testes foram homologados.')
  console.log('='.repeat(70))
  process.exit(0)
}

main().catch((err) => {
  console.error('❌ Falha crítica ao executar a suíte:', err)
  process.exit(2)
})
