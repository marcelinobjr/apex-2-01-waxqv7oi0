// scripts/run_physical_inventory_suite.mjs
// APEX GP Manager 2.0 — Execução direta e isolada da suíte B2
// (FUNDAMENTOS DO INVENTÁRIO FÍSICO COMPARTILHADO — componentes não-PU).
// Padrão canônico idêntico a run_initial_stock_suite.mjs (Etapa B1).
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import ts from 'typescript'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const PROJECT_ROOT = path.resolve(__dirname, '..')
const SRC_DIR = path.join(PROJECT_ROOT, 'src')
const TEMP_DIR = path.join(PROJECT_ROOT, 'node_modules', '.physical_inventory_suite_tmp')

async function compile() {
  const cfgPath =
    ts.findConfigFile(PROJECT_ROOT, ts.sys.fileExists, 'tsconfig.app.json') ||
    ts.findConfigFile(PROJECT_ROOT, ts.sys.fileExists, 'tsconfig.json')
  const cfg = ts.readConfigFile(cfgPath, ts.sys.readFile)
  const parsed = ts.parseJsonConfigFileContent(cfg.config, ts.sys, PROJECT_ROOT)

  const entry = path.join(SRC_DIR, 'data', 'isolatedPhysicalComponentInventoryTests.ts')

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
  console.log(
    '--- Executando suíte B2: Fundamentos do Inventário Físico Compartilhado (B2-01 a B2-10) ---',
  )
  await rm(TEMP_DIR, { recursive: true, force: true })
  await mkdir(TEMP_DIR, { recursive: true })

  const { errors } = await compile()
  if (errors.length > 0) {
    console.error('Erros de compilação TypeScript (bloqueiam a suíte B2):')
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

  const suitePath = path.join(TEMP_DIR, 'data', 'isolatedPhysicalComponentInventoryTests.js')
  const mod = await import(pathToFileURL(suitePath).href)
  const report = await mod.executePhysicalComponentInventoryTestSuite()

  console.log(`\nSuíte: ${report.suiteName}`)
  console.log(`Versão APEX: ${report.apexVersion}`)
  console.log(`Executado em: ${report.timestamp}`)
  console.log(
    `Placar: ${report.checksPassed} PASS / ${report.totalChecks - report.checksPassed} FAIL\n`,
  )

  for (const sc of report.scenarios) {
    const statusTag = sc.passed ? 'PASS' : 'FAIL'
    console.log(`[${statusTag}] ${sc.code}: ${sc.title}`)
    console.log(`  Mensagem: ${sc.message}`)
    if (sc.details) {
      console.log(`  Detalhes:`, JSON.stringify(sc.details))
    }
    console.log('')
  }

  await rm(TEMP_DIR, { recursive: true, force: true })

  if (!report.passed) {
    console.error(
      'FALHA: A suíte B2 (Inventário Físico Compartilhado) não obteve 100% de aprovação.',
    )
    process.exit(1)
  }
  console.log('SUCESSO: Todos os testes B2-01 a B2-10 foram aprovados.')
}

main().catch((e) => {
  console.error('FALHA CRÍTICA AO EXECUTAR SUÍTE B2 (INVENTÁRIO FÍSICO COMPARTILHADO):', e)
  process.exit(3)
})
