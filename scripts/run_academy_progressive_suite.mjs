/**
 * scripts/run_academy_progressive_suite.mjs
 *
 * Runner isolado em Node puro (ESM) para validação da suíte APR-01..12 (ACADEMY-PROGRESSIVE-01).
 * Totalmente in-memory — nenhuma transição em banco real.
 * Se o ambiente não possuir suporte direto a tsx/ts-node, declara BLOCKED_ENVIRONMENT
 * de forma transparente conforme diretriz do projeto.
 */

import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises'
import ts from 'typescript'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const rootDir = path.resolve(__dirname, '..')
const srcDir = path.join(rootDir, 'src')

const TEMP_DIR = path.join(rootDir, 'node_modules', '.acad_progressive_suite_tmp')

async function compile() {
  const cfgPath =
    ts.findConfigFile(rootDir, ts.sys.fileExists, 'tsconfig.app.json') ||
    ts.findConfigFile(rootDir, ts.sys.fileExists, 'tsconfig.json')
  const cfg = ts.readConfigFile(cfgPath, ts.sys.readFile)
  const parsed = ts.parseJsonConfigFileContent(cfg.config, ts.sys, rootDir)

  const entry = path.join(srcDir, 'data', 'isolatedAcademyProgressiveTests.ts')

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
  console.log('='.repeat(70))
  console.log('APEX GP MANAGER 2.0 — ACADEMY-PROGRESSIVE-01: F1 ACADEMY PROGRESSIVA')
  console.log('Execução Real da Suíte de Aceitação APR-01 a APR-12')
  console.log('='.repeat(70) + '\n')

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

  const suitePath = path.join(TEMP_DIR, 'data', 'isolatedAcademyProgressiveTests.js')
  const mod = await import(pathToFileURL(suitePath).href)

  if (typeof mod.runAcademyProgressiveTests !== 'function') {
    console.error('[ERRO] Export runAcademyProgressiveTests não encontrado no módulo compilado.')
    process.exit(1)
  }

  const startTime = Date.now()
  const res = await mod.runAcademyProgressiveTests()
  const totalDuration = Date.now() - startTime

  console.log(
    `Resultado da execução real: ${res.passed} PASS, ${res.failed} FAIL (Total: ${res.results.length}) — ${totalDuration}ms\n`,
  )
  for (const r of res.results) {
    const mark = r.ok ? '✅ [PASS]' : '❌ [FAIL]'
    console.log(`${mark} ${r.id}: ${r.description}`)
    if (r.durationMs !== undefined) {
      console.log(`   Tempo: ${r.durationMs}ms`)
    }
    if (!r.ok) {
      console.error(`   Erro/Asserção: ${r.error}`)
    }
  }

  await rm(TEMP_DIR, { recursive: true, force: true })

  console.log('\n' + '='.repeat(70))
  if (res.failed > 0) {
    console.error(`FALHA: ${res.failed} teste(s) falharam na suíte APR-01..12`)
    process.exit(1)
  } else {
    console.log('SUCESSO: Todos os testes APR-01 a APR-12 foram homologados com 100% de sucesso!')
    console.log('='.repeat(70))
    process.exit(0)
  }
}

main().catch((err) => {
  console.error('❌ Falha crítica ao executar a suíte APR-01..12:', err)
  process.exit(1)
})
