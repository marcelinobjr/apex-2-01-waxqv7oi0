// scripts/run_aero_performance_suite.mjs
// APEX GP Manager 2.0 — Execução direta da suíte CAR-COMPONENTS-01C3A
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import ts from 'typescript'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const PROJECT_ROOT = path.resolve(__dirname, '..')
const SRC_DIR = path.join(PROJECT_ROOT, 'src')
const TEMP_DIR = path.join(PROJECT_ROOT, 'node_modules', '.aero_suite_tmp')

async function compile() {
  const cfgPath =
    ts.findConfigFile(PROJECT_ROOT, ts.sys.fileExists, 'tsconfig.app.json') ||
    ts.findConfigFile(PROJECT_ROOT, ts.sys.fileExists, 'tsconfig.json')
  const cfg = ts.readConfigFile(cfgPath, ts.sys.readFile)
  const parsed = ts.parseJsonConfigFileContent(cfg.config, ts.sys, PROJECT_ROOT)

  const entry = path.join(SRC_DIR, 'data', 'isolatedAeroPerformanceTests.ts')

  const program = ts.createProgram({
    rootNames: [entry],
    options: {
      ...parsed.options,
      module: ts.ModuleKind.CommonJS,
      moduleResolution: ts.ModuleResolutionKind.Node10,
      target: ts.ScriptTarget.ES2020,
      outDir: TEMP_DIR,
      jsx: ts.JsxEmit.React,
      esModuleInterop: true,
      skipLibCheck: true,
      noEmit: false,
      baseUrl: SRC_DIR,
      paths: { '@/*': ['./*'] },
    },
  })
  const emitResult = program.emit()
  const diags = ts.getPreEmitDiagnostics(program)
  const errors = diags.filter((d) => d.category === ts.DiagnosticCategory.Error)
  return { errors, emitSkipped: emitResult.emitSkipped }
}

async function rewriteAliases(dir) {
  const files = []
  const { readdir, stat } = await import('node:fs/promises')
  const walk = async (d) => {
    for (const f of await readdir(d)) {
      const full = path.join(d, f)
      if ((await stat(full)).isDirectory()) await walk(full)
      else if (f.endsWith('.js')) files.push(full)
    }
  }
  await walk(dir)
  for (const file of files) {
    let code = await readFile(file, 'utf8')
    if (code.includes('@/')) {
      code = code.replace(/require\("@\/([^"]+)"\)/g, (_, p) => {
        const abs = path.join(TEMP_DIR, p)
        const rel = path.relative(path.dirname(file), abs).split(path.sep).join('/')
        return `require("${rel.startsWith('.') ? rel : './' + rel}")`
      })
      await writeFile(file, code)
    }
  }
}

async function main() {
  console.log('--- Executando suíte CAR-COMPONENTS-01C3A: Homologação Impacto Aerodinâmico ---')
  await rm(TEMP_DIR, { recursive: true, force: true })
  await mkdir(TEMP_DIR, { recursive: true })

  const { errors } = await compile()
  if (errors.length > 0) {
    console.error('Erros de compilação TypeScript:')
    for (const d of errors) {
      const f = d.file ? `${d.file.fileName}` : '<sistema>'
      const { line, character } = d.file ? d.file.getLineAndCharacterOfPosition(d.start) : {}
      console.error(
        `  ${f}:${line + 1}:${character + 1} - ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`,
      )
    }
    process.exit(2)
  }

  await rewriteAliases(TEMP_DIR)

  const suitePath = path.join(TEMP_DIR, 'data', 'isolatedAeroPerformanceTests.js')
  const mod = await import(pathToFileURL(suitePath).href)
  const report = mod.executeAeroPerformanceTestSuite()

  console.log(`\nVersão da Suíte: ${report.version}`)
  console.log(`Resultado Global: ${report.passed ? 'PASS' : 'FAIL'}`)
  console.log(`Verificações Aprovadas: ${report.checksPassed} de ${report.totalChecks}`)
  console.log('\n--- MATRIZ 10 CENÁRIOS × 3 UNIVERSOS ---')
  for (const row of report.matrix) {
    const mark = (b) => (b ? 'PASS' : 'FAIL')
    console.log(
      `C${row.scenarioId} [U22: ${mark(row.u22)} | U44: ${mark(row.u44)} | U66: ${mark(row.u66)}] ${row.scenarioName}`,
    )
    console.log(`      Detalhes: ${row.details}`)
  }

  console.log('\n--- COMPARAÇÃO NUMÉRICA NOMINAL ---')
  console.log(
    `Condição 100% (Desgaste 0%): +${report.numericComparison.cond100_wear0.toFixed(3)}s (deadband 8%)`,
  )
  console.log(
    `Condição  90% (Desgaste 10%): +${report.numericComparison.cond90_wear10.toFixed(3)}s (perda leve)`,
  )
  console.log(
    `Condição  70% (Desgaste 30%): +${report.numericComparison.cond70_wear30.toFixed(3)}s (progressão)`,
  )
  console.log(
    `Condição  40% (Desgaste 60%): +${report.numericComparison.cond40_wear60.toFixed(3)}s (perda severa)`,
  )
  console.log(
    `Apenas Assoalho (Desgaste 30%): +${report.numericComparison.floorOnlyWear30.toFixed(3)}s`,
  )
  console.log(
    `Apenas Difusor  (Desgaste 30%): +${report.numericComparison.diffuserOnlyWear30.toFixed(3)}s`,
  )

  console.log('\n--- EVIDÊNCIA EM MOTORES DE CORRIDA REAIS ---')
  console.log(
    `raceInteractiveEngine lapDelta (Volta 1): +${report.engineEvidence.interactiveEngineDeltaS.toFixed(3)}s`,
  )
  console.log(
    `raceEngine batchDelta (GP Total): +${report.engineEvidence.batchEngineDeltaS.toFixed(3)}s`,
  )
  console.log(
    `Peças físicas instaladas refletidas: ${report.engineEvidence.installedConditionReflected ? 'SIM' : 'NÃO'}`,
  )

  console.log('\n--- RESUMO DE UNIVERSOS ---')
  console.log(
    `Universo 22 Pilotos: ${report.universeSummary.u22.passed}/${report.universeSummary.u22.total}`,
  )
  console.log(
    `Universo 44 Pilotos: ${report.universeSummary.u44.passed}/${report.universeSummary.u44.total}`,
  )
  console.log(
    `Universo 66 Pilotos: ${report.universeSummary.u66.passed}/${report.universeSummary.u66.total}`,
  )

  await rm(TEMP_DIR, { recursive: true, force: true })
  process.exit(report.passed ? 0 : 1)
}

main().catch((e) => {
  console.error('FALHA CRÍTICA AO EXECUTAR SUÍTE:', e)
  process.exit(3)
})
