// scripts/run_industrial_emergency_suite.mjs
// APEX GP Manager 2.0 — Execução direta e isolada da suíte E3-B2-A-R2
// (REGRESSÃO DA FABRICAÇÃO EMERGENCIAL — E3B2A-01 a E3B2A-14 + E3B2A-C1 a E3B2A-C6).
// Padrão canônico idêntico a run_industrial_physical_delivery_suite.mjs (E3-B1-R2) /
// run_industrial_finance_suite.mjs (E3-A).
// IMPORTANTE (padrão homologado): readdir/stat SEMPRE via import dinâmico
// dentro de rewriteAliases (QA rejeita o import estático além de
// readFile/writeFile/mkdir/rm de 'node:fs/promises': "Invalid package spec: node:fs").
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import ts from 'typescript'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const PROJECT_ROOT = path.resolve(__dirname, '..')
const SRC_DIR = path.join(PROJECT_ROOT, 'src')
const TEMP_DIR = path.join(PROJECT_ROOT, 'node_modules', '.industrial_emergency_suite_tmp')

async function compile() {
  const cfgPath =
    ts.findConfigFile(PROJECT_ROOT, ts.sys.fileExists, 'tsconfig.app.json') ||
    ts.findConfigFile(PROJECT_ROOT, ts.sys.fileExists, 'tsconfig.json')
  const cfg = ts.readConfigFile(cfgPath, ts.sys.readFile)
  const parsed = ts.parseJsonConfigFileContent(cfg.config, ts.sys, PROJECT_ROOT)

  const entry = path.join(SRC_DIR, 'data', 'isolatedIndustrialEmergencyTests.ts')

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
    '--- Executando suíte E3-B2-A-R2: Fabricação Emergencial (E3B2A-01 a E3B2A-14 + E3B2A-C1 a E3B2A-C6) ---',
  )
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

  const suitePath = path.join(TEMP_DIR, 'data', 'isolatedIndustrialEmergencyTests.js')
  const mod = await import(pathToFileURL(suitePath).href)
  const report = await mod.executeIndustrialEmergencyTestSuite()

  console.log(`\nSuíte: ${report.suiteName}`)
  console.log(`Versão: ${report.version}`)
  console.log(`Executado em: ${report.timestamp}`)

  const backendCases = report.scenarios.filter((s) => s.requiresBackend)
  const unitCases = report.scenarios.filter((s) => !s.requiresBackend)
  console.log(
    `Placar: ${report.checksPassed} PASS / ${report.totalChecks - report.checksPassed} FAIL ` +
      `(${unitCases.length} unitários • ${backendCases.length} requerem backend)\n`,
  )

  for (const s of report.scenarios) {
    const mark = s.passed ? '✅ [PASS]' : '❌ [FAIL]'
    const tag = s.requiresBackend ? ' [requer execução contra backend]' : ''
    console.log(`${mark} ${s.code}: ${s.title}${tag}`)
    console.log(`   ${s.message}`)
    if (s.details) console.log(`   Detalhes: ${JSON.stringify(s.details)}`)
  }

  await rm(TEMP_DIR, { recursive: true, force: true })

  console.log('\n' + '='.repeat(70))
  if (!report.passed) {
    console.error(
      `FALHA: ${report.totalChecks - report.checksPassed} teste(s) falharam na suíte E3-B2-A-R2`,
    )
    process.exit(1)
  } else {
    console.log(
      'SUCESSO: Todos os testes E3B2A-01 a E3B2A-14 (+ E3B2A-C1 a E3B2A-C6) foram homologados com 100% de sucesso!',
    )
    console.log(
      `NOTA: ${backendCases.length} casos são espelhos transacionais rotulados "requer execução contra backend" ` +
        '(índices únicos, releitura transacional do calendário, rotas convencionais, gate server-side).',
    )
    console.log('='.repeat(70))
    process.exit(0)
  }
}

main().catch((err) => {
  console.error('❌ Falha crítica ao executar a suíte E3-B2-A-R2:', err)
  process.exit(1)
})
