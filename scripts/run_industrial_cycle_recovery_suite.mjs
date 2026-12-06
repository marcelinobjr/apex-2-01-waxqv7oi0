// scripts/run_industrial_cycle_recovery_suite.mjs
// APEX 2.01 — E3-B2-B-R2C: execução direta e isolada da suíte de REGRESSÃO
// TEMPORAL E OPERACIONAL dos ciclos industriais (E3B2C-01 a E3B2C-16).
// Padrão canônico idêntico a run_industrial_policy_suite.mjs (E1) /
// run_component_specification_suite.mjs (D1) / run_initial_stock_suite.mjs (B1).
// IMPORTANTE (padrão homologado): readdir/stat SEMPRE via import dinâmico
// dentro de rewriteAliases (QA rejeita o import estático além de
// readFile/writeFile/mkdir/rm de 'node:fs/promises': "Invalid package spec:
// node:fs").
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import ts from 'typescript'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const PROJECT_ROOT = path.resolve(__dirname, '..')
const SRC_DIR = path.join(PROJECT_ROOT, 'src')
const TEMP_DIR = path.join(PROJECT_ROOT, 'node_modules', '.industrial_recovery_suite_tmp')

async function compile() {
  const cfgPath =
    ts.findConfigFile(PROJECT_ROOT, ts.sys.fileExists, 'tsconfig.app.json') ||
    ts.findConfigFile(PROJECT_ROOT, ts.sys.fileExists, 'tsconfig.json')
  const cfg = ts.readConfigFile(cfgPath, ts.sys.readFile)
  const parsed = ts.parseJsonConfigFileContent(cfg.config, ts.sys, PROJECT_ROOT)

  const entry = path.join(SRC_DIR, 'data', 'isolatedIndustrialCycleRecoveryTests.ts')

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
    '--- Executando suíte R2C: Regressão temporal e operacional dos ciclos industriais (E3B2C-01 a E3B2C-16) ---',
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

  const suitePath = path.join(TEMP_DIR, 'data', 'isolatedIndustrialCycleRecoveryTests.js')
  const mod = await import(pathToFileURL(suitePath).href)
  const report = await mod.executeIndustrialCycleRecoveryTestSuite()

  console.log(`\nSuíte: ${report.suiteName}`)
  console.log(`Versão: ${report.version}`)
  console.log(`Executado em: ${report.timestamp}`)
  console.log(
    `Placar: ${report.checksPassed} PASS / ${report.totalChecks - report.checksPassed} FAIL`,
  )
  console.log(
    `Classificação: ${Object.entries(report.classificationTotals)
      .map(([k, v]) => `${k}=${v}`)
      .join(' · ')}`,
  )
  console.log(
    `Cenários FUNCIONAL-REQUER BACKEND pendentes de homologação: ${report.functionalPendingCount}\n`,
  )

  for (const s of report.scenarios) {
    const mark = s.passed ? (s.functionalPending ? '🟡 [PASS*]' : '✅ [PASS]') : '❌ [FAIL]'
    console.log(`${mark} ${s.code} (${s.classification}): ${s.title}`)
    console.log(`   ${s.message}`)
    for (const c of s.checks.filter((x) => !x.passed)) {
      console.log(`   ✗ ${c.label}${c.detail ? ` — ${c.detail}` : ''}`)
    }
    if (s.functionalPending) {
      console.log('   ⚠ homologação funcional em backend exigida antes de produção')
    }
  }
  console.log('   (* PASS = verificações em memória aprovadas; homologação funcional')
  console.log('    em backend exigida para os grupos FUNCIONAL-REQUER BACKEND.)')

  await rm(TEMP_DIR, { recursive: true, force: true })

  console.log('\n' + '='.repeat(70))
  if (!report.passed) {
    console.error(
      `FALHA: ${report.totalChecks - report.checksPassed} verificação(ões) falharam na suíte R2C`,
    )
    process.exit(1)
  } else {
    console.log('SUCESSO: todos os grupos E3B2C-01 a E3B2C-16 executados sem falhas.')
    console.log('NOTA: grupos FUNCIONAL-REQUER BACKEND seguem pendentes de homologação funcional')
    console.log('      em backend isolado (nunca aprovados apenas por simulação em memória).')
    console.log('='.repeat(70))
    process.exit(0)
  }
}

main().catch((err) => {
  console.error('❌ Falha crítica ao executar a suíte R2C:', err)
  process.exit(1)
})
