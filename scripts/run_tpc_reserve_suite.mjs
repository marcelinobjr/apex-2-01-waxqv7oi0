// scripts/run_tpc_reserve_suite.mjs
// APEX GP Manager 2.0 — Execução da suíte isolada TPC-RESERVE-01-B2 (TPC-R01 a TPC-R10)
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises'
import ts from 'typescript'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const rootDir = path.resolve(__dirname, '..')
const srcDir = path.join(rootDir, 'src')

const TEMP_DIR = path.join(rootDir, 'node_modules', '.tpc_reserve_suite_tmp')

async function compile() {
  const cfgPath =
    ts.findConfigFile(rootDir, ts.sys.fileExists, 'tsconfig.app.json') ||
    ts.findConfigFile(rootDir, ts.sys.fileExists, 'tsconfig.json')
  const cfg = ts.readConfigFile(cfgPath, ts.sys.readFile)
  const parsed = ts.parseJsonConfigFileContent(cfg.config, ts.sys, rootDir)

  const entry = path.join(srcDir, 'data', 'isolatedTpcReserveTests.ts')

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
      baseUrl: srcDir,
      paths: { '@/*': ['./*'] },
    },
  })
  const emitResult = program.emit()
  const diags = ts.getPreEmitDiagnostics(program)
  const errors = diags.filter((d) => d.category === ts.DiagnosticCategory.Error)
  return { errors, emitSkipped: emitResult.emitSkipped }
}

async function rewriteAliases(dir) {
  const { readdir, stat } = await import('node:fs/promises')
  const files = []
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
  console.log('======================================================================')
  console.log('🏎️  APEX GP MANAGER 2.0 — SUÍTE TPC-RESERVE (TPC-R01 a TPC-R10)')
  console.log('   Elegibilidade e Fluxo Canônico TPC para Piloto Reserva')
  console.log('======================================================================\n')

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

  const suitePath = path.join(TEMP_DIR, 'data', 'isolatedTpcReserveTests.js')
  const mod = await import(pathToFileURL(suitePath).href)

  const report = await mod.executeTpcReserveTestSuite()

  console.log(`📊 SUÍTE: ${report.suiteName}`)
  console.log(
    `- Status Geral: ${report.passed ? 'PASS' : 'FAIL'} (${report.checksPassed}/${report.totalChecks})\n`,
  )

  let passed = 0
  let failed = 0
  const blocked = 0

  for (const sc of report.scenarios) {
    const status = sc.passed ? 'PASS' : 'FAIL'
    const mark = sc.passed ? '✅' : '❌'
    console.log(`${mark} [${status}] ${sc.scenarioId}: ${sc.scenarioName}`)
    console.log(`   ${sc.details}`)
    if (sc.metrics) {
      console.log(`   Métricas:`, JSON.stringify(sc.metrics))
    }
    if (sc.passed) passed++
    else failed++
  }

  await rm(TEMP_DIR, { recursive: true, force: true })

  console.log(`\n======================================================================`)
  console.log(
    `📊 TOTAL: ${passed}/${report.scenarios.length} PASS | ${failed} FAIL | ${blocked} BLOCKED`,
  )
  console.log(`======================================================================`)

  if (!report.passed || failed > 0) {
    console.error('\n❌ Falha na execução da suíte TPC-RESERVE.')
    process.exit(1)
  }

  console.log('\n✅ Suíte TPC-RESERVE executada com sucesso!')
  process.exit(0)
}

main().catch((err) => {
  console.error('❌ Falha crítica ao executar a suíte:', err)
  process.exit(1)
})
