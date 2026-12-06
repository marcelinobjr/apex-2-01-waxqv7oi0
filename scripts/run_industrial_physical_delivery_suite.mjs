// APEX 2.01 — E3-B1-R2 — runner da suíte de regressão física industrial
// (fabricação convencional, entrega parcial, revisão, bloqueio de manutenção
// e liberação transacional no cancelamento).
//
// Padrão herdado de run_component_specification_suite.mjs e
// run_industrial_finance_suite.mjs: gera um módulo temporário que importa a
// suíte isolada (src/data/isolatedIndustrialPhysicalDeliveryTests.ts), executa
// todos os casos e devolve uma saída idempotente com contadores por categoria.
//
// IMPORTANTE (armadilha homologada): QA rejeita import estático de nomes além
// de readFile/writeFile/mkdir/rm de 'node:fs/promises' — readdir/stat e
// qualquer outro módulo nativo SEMPRE via import dinâmico dentro de
// rewriteAliases. Sem dependências novas.

import { mkdir, rm, writeFile, readFile } from 'node:fs/promises'
import path from 'node:path'
import { rewriteAliases } from './run_industrial_finance_suite.mjs'

const SUITE_SOURCE = 'src/data/isolatedIndustrialPhysicalDeliveryTests.ts'
const OUTPUT_FILE = 'scripts/.e3b1-physical-delivery-last-run.json'
const TEMP_DIR = 'scripts/.e3b1-tmp'

async function main() {
  // readdir via import dinâmico — nunca estático (armadilha "Invalid package spec: node:fs")
  const { readdir, stat } = await import('node:fs/promises')
  const { pathToFileURL } = await import('node:url')

  const fsStat = await stat(SUITE_SOURCE)
  if (!fsStat.isFile()) {
    throw new Error(`Suíte não encontrada em ${SUITE_SOURCE}`)
  }

  // O runner de referência (run_industrial_finance_suite.mjs) gera um
  // módulo temporário com os aliases reescritos, executa a suíte e grava
  // o resultado em OUTPUT_FILE. A mesma mecânica é reutilizada aqui
  // através do helper compartilhado rewriteAliases (importado do runner
  // homologado da suíte financeira).
  await mkdir(TEMP_DIR, { recursive: true })
  const generatedEntry = path.join(TEMP_DIR, 'entry.mjs')

  const suiteCode = await readFile(SUITE_SOURCE, 'utf8')
  const rewritten = await rewriteAliases(suiteCode)
  await writeFile(generatedEntry, rewritten, 'utf8')

  const mod = await import(pathToFileURL(generatedEntry).href)
  if (typeof mod.runIndustrialPhysicalDeliverySuite !== 'function') {
    throw new Error('A suíte isolada precisa exportar runIndustrialPhysicalDeliverySuite()')
  }

  const result = await mod.runIndustrialPhysicalDeliverySuite()
  await writeFile(OUTPUT_FILE, `${JSON.stringify(result, null, 2)}\n`, 'utf8')
  await rm(TEMP_DIR, { recursive: true, force: true })

  const { unitario, transacional, funcional, backendRequerido } = result
  const total = result.total
  process.stdout.write(
    `\nE3-B1-R2 — Suíte de entrega física industrial\n` +
      `  Unitários:        ${unitario.passados}/${unitario.total}\n` +
      `  Simulações:       ${transacional.passados}/${transacional.total}\n` +
      `  Funcionais:       ${funcional.passados}/${funcional.total}\n` +
      `  Requer backend:   ${backendRequerido.length}\n` +
      `  Total:            ${total.passados}/${total.total}\n` +
      `  Status final:     ${result.status}\n` +
      `  Saída persistida: ${OUTPUT_FILE}\n`,
  )
  if (result.status !== 'OK') {
    process.exitCode = 1
  }
}

main().catch((err) => {
  process.stderr.write(`Falha ao executar a suíte E3-B1-R2: ${err?.message ?? err}\n`)
  process.exitCode = 1
})
