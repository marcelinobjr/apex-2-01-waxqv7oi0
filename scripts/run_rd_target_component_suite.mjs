// scripts/run_rd_target_component_suite.mjs
// APEX GP Manager 2.0 — Execução direta e isolada da suíte D2-B1
// (COMPONENTE-ALVO EXPLÍCITO — Engenharia V2). Padrão canônico idêntico a
// run_component_specification_suite.mjs (D1).
// Diferença D2-B1: os fontes dos hooks (JSVM) são lidos aqui, no runner,
// e passados como parâmetros para a suíte — o TS do projeto não tem @types/node.
// NOTA (D2-B1-R2): o import estático de nível superior segue EXATAMENTE o
// padrão dos runners validados pela ferramenta de QA (apenas readFile,
// writeFile, mkdir, rm de 'node:fs/promises'); readdir/stat são obtidos por
// dynamic import DENTRO de rewriteAliases — import estático com nomes
// adicionais dispara "Invalid package spec: node:fs" na ferramenta de QA.
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import ts from 'typescript'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const PROJECT_ROOT = path.resolve(__dirname, '..')
const SRC_DIR = path.join(PROJECT_ROOT, 'src')
const HOOKS_DIR = path.join(PROJECT_ROOT, 'pocketbase', 'hooks')
const TEMP_DIR = path.join(PROJECT_ROOT, 'node_modules', '.rd_target_component_suite_tmp')

const HOOK_FILES = [
  'rd_specifications_gateway.js',
  'rd_specifications_register.js',
  'rd_pipeline_target_component.js',
  'rd_pipeline.js',
]

async function readHookSources() {
  const sources = {}
  for (const name of HOOK_FILES) {
    sources[name] = await readFile(path.join(HOOKS_DIR, name), 'utf8')
  }
  return sources
}

async function compile() {
  const cfgPath =
    ts.findConfigFile(PROJECT_ROOT, ts.sys.fileExists, 'tsconfig.app.json') ||
    ts.findConfigFile(PROJECT_ROOT, ts.sys.fileExists, 'tsconfig.json')
  const cfg = ts.readConfigFile(cfgPath, ts.sys.readFile)
  const parsed = ts.parseJsonConfigFileContent(cfg.config, ts.sys, PROJECT_ROOT)

  const entry = path.join(SRC_DIR, 'data', 'isolatedRdTargetComponentTests.ts')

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
    '--- Executando suíte D2-B1: Componente-Alvo Explícito no P&D (D2B1-01 a D2B1-10) ---',
  )
  await rm(TEMP_DIR, { recursive: true, force: true })
  await mkdir(TEMP_DIR, { recursive: true })

  const hookSources = await readHookSources()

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

  const suitePath = path.join(TEMP_DIR, 'data', 'isolatedRdTargetComponentTests.js')
  const mod = await import(pathToFileURL(suitePath).href)
  const report = await mod.executeRdTargetComponentTestSuite(hookSources)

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
    console.error(
      `FALHA: ${report.totalChecks - report.checksPassed} teste(s) falharam na suíte D2-B1`,
    )
    process.exit(1)
  } else {
    console.log('SUCESSO: Todos os testes D2B1-01 a D2B1-10 foram homologados com 100% de sucesso!')
    console.log('='.repeat(70))
    process.exit(0)
  }
}

main().catch((err) => {
  console.error('❌ Falha crítica ao executar a suíte D2-B1:', err)
  process.exit(1)
})
