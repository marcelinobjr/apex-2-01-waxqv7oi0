// scripts/lib/industrial-suite-compile.mjs
// APEX 2.01 — RUNNER-FIX-01 (07/12/2026)
//
// POR QUE ESTE ARQUIVO EXISTE
// Os 11 runners de `scripts/run_industrial_*.mjs` do workflow
// `.github/workflows/industrial-regression.yml` saíam TODOS com exit 2, antes de
// executar um único teste. O workflow classifica exit 2 como "erro de execução"
// (corretamente — não vira verde falso), então a regressão industrial inteira não
// produzia evidência nenhuma.
//
// MEDIDO (07/12/2026), o compile() de cada runner falhava com 5 erros, dos quais
// 3 eram de CONFIGURAÇÃO e 2 de código real:
//
//   1. "Option 'allowImportingTsExtensions' can only be used when one of
//      'noEmit', 'emitDeclarationOnly' or 'rewriteRelativeImportExtensions'"
//      → o runner precisa EMITIR (noEmit:false) mas herdava a opção do tsconfig.
//        Correção: allowImportingTsExtensions:false.
//   2. "Option 'baseUrl' is deprecated and will stop functioning in TS 7.0"
//   3. "Option 'moduleResolution=node10' is deprecated ... "
//      → correção única para as duas: ignoreDeprecations:'6.0' e
//        moduleResolution: Bundler (que também resolve '@/*' via paths).
//   4. "The 'import.meta' meta-property is only allowed when the '--module'
//      option is 'es2020' ..."   ← estava usando CommonJS
//   5. "Property 'env' does not exist on type 'ImportMeta'"
//      → Vite declara ImportMeta.env em `vite/client`, referenciado por
//        `src/vite-env.d.ts`. O programa do runner só incluía o ENTRY, então o
//        .d.ts nunca entrava. Correção: incluir `src/vite-env.d.ts` no rootNames.
//
// Por que ESNext e não CommonJS: `package.json` tem `"type": "module"`, então o
// runner é ESM. Emitir CommonJS exigia reescrever `require("@/...")`, e o emit
// em ESM mantinha `from "@/..."` — a reescrita antiga não cobria isso e o import
// falhava em runtime. ESM + reescrita de `from`/`import()` resolve os dois.
//
// A EXTENSÃO .js É OBRIGATÓRIA: o Node em ESM não resolve `./services/x` sem
// extensão. O emit do TypeScript com moduleResolution Bundler sai SEM extensão,
// então a reescrita acrescenta `.js` nos imports relativos sem extensão.

import { readFile, writeFile, readdir, stat, rm } from 'node:fs/promises'
import path from 'node:path'
import ts from 'typescript'

/**
 * Compila o ENTRY da suíte para um diretório temporário, em ESM, sem erros.
 *
 * @param {object} params
 * @param {string} params.projectRoot  raiz do projeto
 * @param {string} params.entry       caminho absoluto do arquivo da suíte
 * @param {string} params.outDir      diretório temporário de saída
 * @returns {Promise<{errors: import('typescript').Diagnostic[]}>}
 */
export async function compileSuite({ projectRoot, entry, outDir }) {
  const cfgPath =
    ts.findConfigFile(projectRoot, ts.sys.fileExists, 'tsconfig.app.json') ||
    ts.findConfigFile(projectRoot, ts.sys.fileExists, 'tsconfig.json')
  const cfg = ts.readConfigFile(cfgPath, ts.sys.readFile)
  const parsed = ts.parseJsonConfigFileContent(cfg.config, ts.sys, projectRoot)

  // `src/vite-env.d.ts` traz `/// <reference types="vite/client" />`, que declara
  // ImportMeta.env. Sem ele no programa, qualquer arquivo que use
  // `import.meta.env` (src/lib/pocketbase/client.ts) quebra a compilação.
  const envTypes = path.join(projectRoot, 'src', 'vite-env.d.ts')

  const program = ts.createProgram({
    rootNames: [entry, envTypes],
    options: {
      ...parsed.options,
      // Emitindo código real, esta opção é incompatível (erro 1).
      allowImportingTsExtensions: false,
      // Silencia os avisos de depreciação do TS 6 (erros 2 e 3).
      ignoreDeprecations: '6.0',
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      target: ts.ScriptTarget.ES2020,
      outDir,
      // `jsx: React` (clássico) exige `React` no escopo de CADA arquivo — e o
      // `.tsx` importado pela suíte (RdFabricationPanel) é compilado junto, o que
      // gerava centenas de TS2686 "'React' refers to a UMD global". O projeto usa
      // "jsx": "react-jsx" (automático): o emit injeta `react/jsx-runtime` e
      // nenhum arquivo precisa declarar `React`.
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
      skipLibCheck: true,
      noEmit: false,
      baseUrl: path.join(projectRoot, 'src'),
      paths: { '@/*': ['./*'] },
    },
  })

  const emitResult = program.emit()
  const diagnostics = ts.getPreEmitDiagnostics(program)
  const errors = diagnostics.filter((d) => d.category === ts.DiagnosticCategory.Error)
  return { errors, emitSkipped: emitResult.emitSkipped }
}

/** Lista recursivamente os arquivos `.js` produzidos. */
async function listEmittedJs(dir) {
  const out = []
  const walk = async (current) => {
    for (const name of await readdir(current)) {
      const full = path.join(current, name)
      if ((await stat(full)).isDirectory()) await walk(full)
      else if (name.endsWith('.js')) out.push(full)
    }
  }
  await walk(dir)
  return out
}

/**
 * Reescreve os imports do código emitido para o Node ESM conseguir resolver:
 *   - `@/x`  → caminho relativo dentro do diretório temporário;
 *   - `./x`  → `./x.js` quando falta extensão (Node ESM exige).
 *
 * Cobre `from '...'`, `import('...')` e `require('...')` — o emit é ESM, mas a
 * terceira forma é mantida para não regredir nenhum script que ainda a use.
 */
export async function rewriteEmittedImports(outDir) {
  const files = await listEmittedJs(outDir)

  for (const file of files) {
    const original = await readFile(file, 'utf8')
    let code = original

    // 1. Alias '@/' → relativo ao diretório de saída.
    if (code.includes('@/')) {
      code = code.replace(
        /(from\s*|import\s*\(\s*|require\()(['"])@\/([^'"]+)\2/g,
        (_match, prefix, quote, specifier) => {
          const absolute = path.join(outDir, specifier)
          let relative = path.relative(path.dirname(file), absolute).split(path.sep).join('/')
          if (!relative.startsWith('.')) relative = `./${relative}`
          return `${prefix}${quote}${relative}${quote}`
        },
      )
    }

    // 2. Extensão .js nos imports relativos que não a têm.
    code = code.replace(
      /(from\s*|import\s*\(\s*)(['"])(\.\.?\/[^'"]*?)\2/g,
      (match, prefix, quote, specifier) => {
        if (/\.(js|mjs|cjs|json)$/.test(specifier)) return match
        return `${prefix}${quote}${specifier}.js${quote}`
      },
    )

    // 3. `import.meta.env` (Vite) não existe no Node puro: `import.meta.env`
    //    vem undefined e qualquer `import.meta.env.VITE_*` estoura em runtime.
    //    As suítes nunca chamam o PocketBase de verdade; o runner pode fornecer
    //    valores por `globalThis.__APEX_SUITE_ENV__`. Só afeta o código emitido
    //    para teste — nada de produção passa por esta reescrita.
    if (code.includes('import.meta.env')) {
      code = code.replace(/import\.meta\.env/g, '(globalThis.__APEX_SUITE_ENV__ ?? {})')
    }

    if (code !== original) await writeFile(file, code)
  }
}

/**
 * Compila, reescreve e devolve o caminho do módulo executável.
 * Em caso de erro de compilação, imprime no formato que o workflow lê e lança.
 */
export async function prepareSuite({ projectRoot, entryRelative, outDir, suiteRelative }) {
  const { errors } = await compileSuite({
    projectRoot,
    entry: path.join(projectRoot, entryRelative),
    outDir,
  })

  if (errors.length > 0) {
    await rm(outDir, { recursive: true, force: true })

    console.error('Erros de compilação TypeScript:')
    for (const d of errors) {
      const where = d.file
        ? `${d.file.fileName}:${d.file.getLineAndCharacterOfPosition(d.start).line + 1}`
        : '<sistema>'
      console.error(`  ${where} - ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`)
    }
    const failure = new Error(`compilação falhou com ${errors.length} erro(s)`)
    failure.compilationErrors = errors
    throw failure
  }

  await rewriteEmittedImports(outDir)

  const mounted = path.join(outDir, suiteRelative)
  return mounted
}
