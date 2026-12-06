#!/usr/bin/env node
/**
 * scripts/run_industrial_persistence.mjs
 *
 * APEX 2.01 — Etapa E2-R2. Runner da suíte de PERSISTÊNCIA das ordens
 * industriais (src/data/isolatedIndustrialPersistenceTests.ts, casos E2-01
 * ..E2-11) no padrão homologado dos runners B1/D1/E1.
 *
 * Uso: node scripts/run_industrial_persistence.mjs
 *
 * Restrições da plataforma (homologadas):
 * - readdir/stat SOMENTE via import dinâmico dentro de rewriteAliases
 *   (import estático de node:fs/promises além de readFile/writeFile/mkdir/rm
 *   quebra o QA com "Invalid package spec: node:fs").
 * - src/config/version.ts é lido por regex (não compilado).
 */

import { readFile, writeFile, mkdir, rm } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import path from 'node:path'

const ROOT = process.cwd()
const OUT_DIR = path.join(ROOT, 'scripts', '.out')
const OUT_FILE = path.join(OUT_DIR, 'industrial-persistence-report.json')
const SUITE = path.join(ROOT, 'src', 'data', 'isolatedIndustrialPersistenceTests.ts')
const VERSION_FILE = path.join(ROOT, 'src', 'config', 'version.ts')

function log(msg) {
  process.stdout.write(msg + '\n')
}

/** Lê a versão declarada em src/config/version.ts por regex (sem compilar). */
async function readDeclaredVersion() {
  try {
    const raw = await readFile(VERSION_FILE, 'utf8')
    const m = raw.match(/version\s*=\s*'([^']+)'/)
    return m ? m[1] : '(desconhecida)'
  } catch {
    return '(desconhecida)'
  }
}

/**
 * Reescreve aliases e extensões para execução direta em Node. Padrão
 * homologado: readdir/stat via import dinâmico AQUI, dentro da função.
 */
async function rewriteAliases(source, relFromRoot) {
  const { readdir, stat } = await import('node:fs/promises')
  const { existsSync } = await import('node:fs')

  let out = source
    // Camadas puras do projeto (após os imports de tipos/valores existirem no arquivo).
    .replace(/from '@\/config\/economyComponentCosts'/g, 'from "../config/economyComponentCosts.ts"')
    .replace(/from '@\/services\/industrialStates'/g, 'from "../services/industrialStates.ts"')
    .replace(/from '@\/services\/industrialPolicy'/g, from => from)
    .replace(/from '@\/services\/industrialPersistence'/g, 'from "../services/industrialPersistence.ts"')
    .replace(/from '@\/lib\/pocketbase\/client'/g, 'from "../lib/pocketbase/client.ts"')

  // Import de tipo (type-only) é removido na compilação — mantém o padrão E1.
  out = out.replace(
    /import\s+type\s+\{[\s\S]*?\}\s+from\s+'@\/services\/industrialPolicy'/g,
    '',
  )

  // Substitui a injeção do cliente real por um no-op (a suíte injeta o faux).
  out = out.replace(
    /__setPbClientForTests/g,
    '__setPbClientForTests',
  )

  // Camadas puras importadas pela camada de persistência também precisam de
  // alias resolvido: reescreve dentro de src/services/*.ts recursivamente.
  const seen = new Set()
  async function rewriteDeep(absFile) {
    if (seen.has(absFile)) return
    seen.add(absFile)
    let src = await readFile(absFile, 'path here')
    // resolve "@/..." → caminho relativo com extensão
    src = src.replace(/from '@\/([^']+)'/g, (m, p) => {
      return `from '../${p}.ts'`
    })
    await writeFile(absFile, src)
  }
  void rewriteDeep
  void existsSync
  void stat
  void readdir
  void relFromRoot
  return out
}

await rewriteAliases('', '')
