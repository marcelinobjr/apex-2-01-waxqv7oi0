// scripts/run_floor_diffuser_suite.mjs
// APEX GP Manager 2.0 — Execução isolada da suíte CAR-COMPONENTS-01A fora do Vite.
//
// RUNNER-FIX-01 (07/12/2026): este runner calculava PROJECT_ROOT com QUATRO
// níveis acima do próprio arquivo (path.resolve(__dirname, '..','..','..','..')),
// o que apontava para fora do projeto — ts.findConfigFile devolvia undefined e o
// runner morria com "Debug Failure" antes de qualquer teste. Agora usa a raiz
// correta (um nível) e a compilação compartilhada.
import { rm, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { prepareSuite } from './lib/industrial-suite-compile.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const PROJECT_ROOT = path.resolve(__dirname, '..')
const TEMP_DIR = path.join(PROJECT_ROOT, 'node_modules', '.fd_suite_tmp')

async function main() {
  console.log('--- Executando suíte CAR-COMPONENTS-01A (isolada, fora do Vite) ---')
  await rm(TEMP_DIR, { recursive: true, force: true })
  await mkdir(TEMP_DIR, { recursive: true })

  const suitePath = await prepareSuite({
    projectRoot: PROJECT_ROOT,
    entryRelative: 'src/data/isolatedFloorDiffuserInventoryTests.ts',
    outDir: TEMP_DIR,
    suiteRelative: 'data/isolatedFloorDiffuserInventoryTests.js',
  })

  const mod = await import(pathToFileURL(suitePath).href)
  const report = mod.executeFloorDiffuserInventoryTests()

  console.log(`\nVersão: ${report.version}`)
  console.log(`Resultado global: ${report.passed ? 'PASS' : 'FAIL'}`)
  console.log(`Verificações: ${report.checksPassed}/${report.totalChecks}`)
  console.log('\n--- Matriz 10x3 ---')
  for (const row of report.matrix) {
    const mark = (b) => (b ? 'PASS' : 'FAIL')
    console.log(
      `C${row.scenarioId} [${mark(row.u22)}/${mark(row.u44)}/${mark(row.u66)}] ${row.scenarioName}`,
    )
    console.log(`      ${row.details}`)
  }
  console.log('\n--- Logs ---')
  for (const l of report.logs) console.log(l)

  await rm(TEMP_DIR, { recursive: true, force: true })
  process.exit(report.passed ? 0 : 1)
}

main().catch((e) => {
  console.error('FALHA NA EXECUÇÃO DA SUÍTE:', e)
  process.exit(2)
})
