// scripts/run_academy_dynamic_grid_suite.mjs
// APEX-ROSTER-2028-01 — TESTE A: homologação da F1 Academy dinâmica (ADG-01 a ADG-17).
// Executa REALMENTE as funções de seleção de equipes, formação de pool e grid
// (selectAcademyTeams / buildAcademyDriverPool / complementPoolWithCatalogYouths /
// buildAcademyGrid / ensureAcademySeasonInitialized) sobre cenários isolados em memória.
// NÃO toca na carreira real do usuário (dz6x70tw5ce3vbr) — mock store em memória.

import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises'
import ts from 'typescript'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const rootDir = path.resolve(__dirname, '..')
const srcDir = path.join(rootDir, 'src')

const TEMP_DIR = path.join(rootDir, 'node_modules', '.acad_dynamic_grid_suite_tmp')

async function compile() {
  const cfgPath = ts.findConfigFile(rootDir, ts.sys.fileExists, 'tsconfig.json')
  const cfg = ts.readConfigFile(cfgPath, ts.sys.readFile)
  const parsed = ts.parseJsonConfigFileContent(cfg.config, ts.sys, rootDir)

  const entry = path.join(srcDir, 'data', 'isolatedAcademyDynamicGridTests.ts')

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
  const errors = diags.filter((d) => {
    if (d.category !== ts.DiagnosticCategory.Error) return false
    // TS1343 ("import.meta só é permitido em ESM") é artefato da emissão CommonJS
    // deste runner: no build real o Vite substitui import.meta.env. O emit segue
    // válido e o literal import.meta.env é reescrito em rewriteAliases abaixo.
    if (d.code === 1343) return false
    return true
  })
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
    let changed = false
    if (code.includes('@/')) {
      code = code.replace(/require\("@\/([^"]+)"\)/g, (_, p) => {
        const abs = path.join(TEMP_DIR, p)
        const rel = path.relative(path.dirname(file), abs).split(path.sep).join('/')
        return `require("${rel.startsWith('.') ? rel : './' + rel}")`
      })
      changed = true
    }
    if (code.includes('import.meta.env')) {
      // Shim de node puro: o client PocketBase é usado pela suíte apenas dentro de
      // funções async (preloadCanonicalNames), nunca no nível de módulo.
      code = code.replace(/import\.meta\.env\??\.(\w+)/g, 'process.env.$1')
      changed = true
    }
    if (changed) await writeFile(file, code)
  }
}

async function main() {
  console.log('======================================================================')
  console.log('🏎️  APEX GP MANAGER 2.0 — TESTE A: F1 ACADEMY DINÂMICA (ADG-01 a ADG-17)')
  console.log('   Homologação APEX-ROSTER-2028-01 — execução real, cenários isolados')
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

  const suitePath = path.join(TEMP_DIR, 'data', 'isolatedAcademyDynamicGridTests.js')
  const mod = await import(pathToFileURL(suitePath).href)

  const { passed, failed, results } = await mod.runAcademyDynamicGridTests()

  for (const r of results) {
    const mark = r.ok ? '✅' : '❌'
    console.log(`${mark} [${r.id}] ${r.description} — ${r.ok ? 'PASS' : 'FAIL'}`)
    console.log(`   ${r.details}`)
  }

  await rm(TEMP_DIR, { recursive: true, force: true })

  console.log(`\n======================================================================`)
  console.log(`📊 TESTE A: ${passed} PASS | ${failed} FAIL | total=${results.length}`)
  console.log(`   Parecer: ${failed === 0 ? 'APROVADO' : 'REPROVADO'}`)
  console.log(`======================================================================`)

  if (failed > 0) process.exit(1)
  process.exit(0)
}

main().catch((e) => {
  console.error('Falha inesperada no runner do Teste A:', e)
  process.exit(2)
})
