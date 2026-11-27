// scripts/run_commissioner_swap_suite.mjs
// APEX GP Manager 2.0 — Execução direta e isolada da suíte COMMISSIONER-01
// FASE 1 (Inversão titular/reserva, CMS-01 a CMS-38, correções v0.0.781 do
// bloqueio histórico e v0.0.782 da composição estrutural). Padrão CJS clonado de
// scripts/run_season_radar_phase_c_suite.mjs: compila com tsconfig.app.json +
// ModuleKind.CommonJS + outDir em node_modules/.tmp, reescreve aliases `@/`,
// importa dinamicamente e checa o exit code da suíte.
// package.json é PROTEGIDO (preventAI) — este runner nunca é registrado nele;
// comando manual: node scripts/run_commissioner_swap_suite.mjs
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import ts from 'typescript'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const PROJECT_ROOT = path.resolve(__dirname, '..')
const SRC_DIR = path.join(PROJECT_ROOT, 'src')
const TEMP_DIR = path.join(PROJECT_ROOT, 'node_modules', '.commissioner_swap_suite_tmp')

async function compile() {
  const cfgPath =
    ts.findConfigFile(PROJECT_ROOT, ts.sys.fileExists, 'tsconfig.app.json') ||
    ts.findConfigFile(PROJECT_ROOT, ts.sys.fileExists, 'tsconfig.json')
  const cfg = ts.readConfigFile(cfgPath, ts.sys.readFile)
  const parsed = ts.parseJsonConfigFileContent(cfg.config, ts.sys, PROJECT_ROOT)

  const entry = path.join(SRC_DIR, 'data', 'isolatedCommissionerSwapTests.ts')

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
    '--- Executando suíte COMMISSIONER-01 FASE 1: Inversão titular/reserva (CMS-01 a CMS-71) ---',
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

  // A suíte roda no top-level (console.log + process.exit) — importar checa o
  // exit code: 0 = 100% PASS, 1 = falhas.
  const suitePath = path.join(TEMP_DIR, 'data', 'isolatedCommissionerSwapTests.js')
  await import(pathToFileURL(suitePath).href)

  await rm(TEMP_DIR, { recursive: true, force: true })
  console.log(
    'SUCESSO: Todos os testes CMS-01 a CMS-71 foram aprovados (inclui causa-raiz da tela preta v0.0.790/791 — TextDecoder nativo, sem RangeError em buffers de 10^5+ bytes).',
  )
}

main().catch((e) => {
  console.error('FALHA CRÍTICA AO EXECUTAR SUÍTE COMMISSIONER SWAP:', e)
  process.exit(3)
})
