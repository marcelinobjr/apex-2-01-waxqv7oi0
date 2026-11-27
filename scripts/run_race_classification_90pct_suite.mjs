// scripts/run_race_classification_90pct_suite.mjs
// APEX GP Manager 2.0 — Execução direta e isolada da suíte RACE-CLASSIFICATION-90PCT-01 (RC90-01 a RC90-18)
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import ts from 'typescript'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const PROJECT_ROOT = path.resolve(__dirname, '..')
const SRC_DIR = path.join(PROJECT_ROOT, 'src')
const TEMP_DIR = path.join(PROJECT_ROOT, 'node_modules', '.race_classification_90pct_tmp')

async function compile() {
  const cfgPath =
    ts.findConfigFile(PROJECT_ROOT, ts.sys.fileExists, 'tsconfig.app.json') ||
    ts.findConfigFile(PROJECT_ROOT, ts.sys.fileExists, 'tsconfig.json')
  const cfg = ts.readConfigFile(cfgPath, ts.sys.readFile)
  const parsed = ts.parseJsonConfigFileContent(cfg.config, ts.sys, PROJECT_ROOT)

  const entry = path.join(SRC_DIR, 'data', 'isolatedRaceClassification90PctTests.ts')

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
  console.log('='.repeat(70))
  console.log('APEX GP MANAGER 2.0 — SUÍTE RACE-CLASSIFICATION-90PCT-01')
  console.log('Classificação NC pela Regra dos 90% (RC90-01 a RC90-18)')
  console.log('='.repeat(70))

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

  const suitePath = path.join(TEMP_DIR, 'data', 'isolatedRaceClassification90PctTests.js')
  const mod = await import(pathToFileURL(suitePath).href)
  const result = mod.runRaceClassification90PctTests()

  console.log(`\nResultados: ${result.passed}/${result.total} testes passaram.\n`)

  for (const t of result.results) {
    const mark = t.passed ? '✓ PASS' : '✗ FAIL'
    console.log(`  [${mark}] ${t.id}: ${t.name}`)
    if (!t.passed && t.details) {
      console.log(`         ERRO: ${t.details}`)
    }
  }

  await rm(TEMP_DIR, { recursive: true, force: true })

  console.log('\n' + '='.repeat(70))
  if (result.failed === 0) {
    console.log(`SUCESSO: Todos os ${result.total} testes foram aprovados!`)
    console.log('='.repeat(70))
    process.exit(0)
  } else {
    console.error(`FALHA: ${result.failed} teste(s) falharam.`)
    console.log('='.repeat(70))
    process.exit(1)
  }
}

main().catch((e) => {
  console.error('FALHA CRÍTICA AO EXECUTAR SUÍTE RACE-CLASSIFICATION-90PCT-01:', e)
  process.exit(3)
})
