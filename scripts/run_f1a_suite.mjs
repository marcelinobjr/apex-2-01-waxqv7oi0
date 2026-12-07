// scripts/run_f1a_suite.mjs
// APEX GP Manager 2.0 — Execução direta e isolada da suíte F1A-01..20
// (INSTALAÇÃO FÍSICA TRANSACIONAL POR COCKPIT — Engenharia V2, Etapa F).
// Padrão canônico idêntico a run_industrial_emergency_suite.mjs (E3-B2-A-R2),
// com a compilação compartilhada de scripts/lib/industrial-suite-compile.mjs.
//
// Lembrete de QA respeitado: import estático de node:fs/promises somente para
// readFile/writeFile/mkdir/rm — readdir/stat ficam na lib (uso interno).
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { rm, mkdir } from 'node:fs/promises'
import { prepareSuite } from './lib/industrial-suite-compile.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const PROJECT_ROOT = path.resolve(__dirname, '..')
const TEMP_DIR = path.join(PROJECT_ROOT, 'node_modules', '.f1a_suite_tmp')

async function main() {
  console.log('--- Executando suíte F1A-01..20: Instalação Física por Cockpit (Engenharia V2) ---')
  await rm(TEMP_DIR, { recursive: true, force: true })
  await mkdir(TEMP_DIR, { recursive: true })

  const suitePath = await prepareSuite({
    projectRoot: PROJECT_ROOT,
    entryRelative: 'src/data/isolatedPhysicalInstallationF1ATests.ts',
    outDir: TEMP_DIR,
    suiteRelative: 'data/isolatedPhysicalInstallationF1ATests.js',
  })

  const mod = await import(pathToFileURL(suitePath).href)
  const report = await mod.executePhysicalInstallationF1ATestSuite()

  console.log(`\nSuíte: ${report.suiteName}`)
  console.log(`Versão: ${report.version}`)
  console.log(`Executado em: ${report.timestamp}`)
  console.log(
    `Placar: ${report.checksPassed} PASS / ${report.totalChecks - report.checksPassed} FAIL\n`,
  )

  for (const s of report.scenarios) {
    const mark = s.passed ? '✅ [PASS]' : '❌ [FAIL]'
    const backendTag = s.requiresBackend ? ' [requer backend]' : ''
    console.log(`${mark} ${s.code}${backendTag}: ${s.title}`)
    console.log(`   (${s.kind}) ${s.message}`)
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
  if (err && err.compilationErrors) process.exit(2)
  process.exit(2)
})
