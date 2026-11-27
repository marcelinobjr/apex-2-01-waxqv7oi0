// src/data/__exec__/runFloorDiffuserSuite.js
// Execução isolada da suíte CAR-COMPONENTS-01A fora do Vite
// Reescreve os aliases '@/...' para caminhos relativos reais e executa via Node ESM.

import { readFile, writeFile, mkdir, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import ts from 'typescript'

const require = createRequire(import.meta.url)
const __dirname = path.dirname(fileURLToPath(import.meta.url))

const PROJECT_ROOT = path.resolve(__dirname, '..', '..', '..', '..')
const SRC_DIR = path.join(PROJECT_ROOT, 'src')

// ---- 1. Compilar os módulos TS para CJS temporário -------------------------
const TEMP_DIR = path.join(PROJECT_ROOT, 'node_modules', '.fd_suite_tmp')

async function compile() {
  const cfgPath = ts.findConfigFile(PROJECT_ROOT, ts.sys.fileExists, 'tsconfig.json')
  const cfg = ts.readConfigFile(cfgPath, ts.sys.readFile)
  const parsed = ts.parseJsonConfigFileContent(cfg.config, ts.sys, PROJECT_ROOT)

  // Apenas os arquivos da suíte e suas dependências (paths com '@/...')
  const entry = path.join(SRC_DIR, 'data', 'isolatedFloorDiffuserInventoryTests.ts')
  const allSources = [...parsed.fileNames.filter((f) => f.includes('src')), entry]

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

// ---- 2. Reescrever require('@/x') para require relativo --------------------
async function rewriteAliases(dir) {
  const files = []
  const walk = async (d) => {
    for (const f of await readdir(d)) {
      const full = path.join(d, f)
      if ((await stat(full)).isDirectory()) await walk(full)
      else if (f.endsWith('.js')) files.push(full)
    }
  }
  const { readdir, stat } = await import('node:fs/promises')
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

// ---- 3. Executar a suíte --------------------------------------------------
async function main() {
  console.log('--- Executando suíte CAR-COMPONENTS-01A (isolada, fora do Vite) ---')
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

  const suitePath = path.join(TEMP_DIR, 'data', 'isolatedFloorDiffuserInventoryTests.js')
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
  process.exit(3)
})
