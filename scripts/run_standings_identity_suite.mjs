// scripts/run_standings_identity_suite.mjs
// FASE 0.2-B1.1 (29/11/2026) — runner REAL da suíte STANDINGS-IDENTITY-01
// (INT-01..09, REV-01..03, ISO-01, COB-01).
//
// Compila a suíte com o TypeScript do próprio projeto e executa contra o
// acumulador REAL (src/services/seasonStandingsAccumulator.ts). Sem banco, sem
// stub: todas as funções exercitadas aqui são puras. Fecha a limitação declarada
// na FASE 0.2-B1 (lá os testes rodaram sobre um arquivo local, não sobre o do
// projeto).
//
// NÃO está no `npm test` porque scripts/test.js exige a árvore inteira do app e
// este runner é isolado, como os demais scripts/run_*_suite.mjs.
//
// Uso:  node scripts/run_standings_identity_suite.mjs
import { readFile, writeFile, mkdir, rm, readdir, stat } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import ts from 'typescript'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const PROJECT_ROOT = path.resolve(__dirname, '..')
const SRC_DIR = path.join(PROJECT_ROOT, 'src')
const TEMP_DIR = path.join(PROJECT_ROOT, 'node_modules', '.standings_identity_suite_tmp')

async function compile(entryRel) {
  const program = ts.createProgram({
    rootNames: [path.join(SRC_DIR, entryRel)],
    options: {
      module: ts.ModuleKind.CommonJS,
      moduleResolution: ts.ModuleResolutionKind.Node10,
      target: ts.ScriptTarget.ES2020,
      outDir: TEMP_DIR,
      jsx: ts.JsxEmit.React,
      esModuleInterop: true,
      skipLibCheck: true,
      noEmit: false,
      strict: false,
      ignoreDeprecations: '6.0',
      baseUrl: SRC_DIR,
      paths: { '@/*': ['./*'] },
    },
  })
  program.emit()
  return ts
    .getPreEmitDiagnostics(program)
    .filter((d) => d.category === ts.DiagnosticCategory.Error && d.code !== 1343)
    .map((d) => {
      const f = d.file ? d.file.fileName.replace(PROJECT_ROOT, '.') : '<sistema>'
      const p = d.file ? d.file.getLineAndCharacterOfPosition(d.start) : { line: 0, character: 0 }
      return `${f}:${p.line + 1} - ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`
    })
}

async function rewriteAliases(dir) {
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
    if (!code.includes('@/')) continue
    code = code.replace(/require\("@\/([^"]+)"\)/g, (_, p) => {
      const abs = path.join(TEMP_DIR, p)
      const rel = path.relative(path.dirname(file), abs).split(path.sep).join('/')
      return `require("${rel.startsWith('.') ? rel : './' + rel}")`
    })
    code = code.replace(/import\.meta\.env\??\.(\w+)/g, 'process.env.$1')
    await writeFile(file, code)
  }
}

async function main() {
  const entry = 'data/isolatedStandingsIdentityTests.ts'
  console.log('--- STANDINGS-IDENTITY-01: integridade por identidade, 3 estados, revisão ---')
  await rm(TEMP_DIR, { recursive: true, force: true })
  await mkdir(TEMP_DIR, { recursive: true })

  const errors = await compile(entry)
  if (errors.length > 0) {
    console.error('Erros de compilação TypeScript:')
    for (const e of errors.slice(0, 15)) console.error('  ' + e)
    process.exit(2)
  }
  await rewriteAliases(TEMP_DIR)

  const mod = await import(
    pathToFileURL(path.join(TEMP_DIR, 'data', 'isolatedStandingsIdentityTests.js')).href
  )
  const results = mod.runStandingsIdentityTestSuite()
  const passed = results.filter((r) => r.passed).length
  for (const r of results) {
    console.log(`  [${r.passed ? 'PASS' : 'FAIL'}] ${r.id}: ${r.title}`)
    if (!r.passed) console.log(`       → ${r.details}`)
  }
  console.log(`\nPlacar: ${passed}/${results.length}`)
  await rm(TEMP_DIR, { recursive: true, force: true })
  if (passed !== results.length) {
    console.error('FALHA: a suíte STANDINGS-IDENTITY-01 não obteve 100% de aprovação.')
    process.exit(1)
  }
  console.log('SUCESSO: INT-01..09, REV-01..03, ISO-01 e COB-01 aprovados.')
}

main().catch((e) => {
  console.error('FALHA CRÍTICA NA SUÍTE STANDINGS-IDENTITY-01:', e)
  process.exit(3)
})
