/**
 * Executa a suíte APEX-ROSTER-2028-01 — TESTE A (ADG-01 a ADG-17) de verdade:
 * 1. Garante dependências (node_modules presente; npm ci com lockfile, senão npm install).
 * 2. Roda scripts/run_academy_dynamic_grid_suite.mjs (que compila o TS da suíte,
 *    executa as funções reais de seleção/pool/grid e imprime PASS/FAIL de ADG-01..17).
 * A saída completa do runner é a evidência de execução real da homologação.
 */
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'

if (existsSync('node_modules/typescript/package.json')) {
  console.log('[TESTE A] node_modules já presente — pulando instalação.')
} else if (existsSync('package-lock.json')) {
  console.log('[TESTE A] Passo 1: npm ci (instalação de dependências)...')
  execFileSync('npm', ['ci', '--no-audit', '--no-fund'], { stdio: 'inherit' })
  console.log('[TESTE A] Dependências instaladas.\n')
} else {
  console.log(
    '[TESTE A] Passo 1: npm install (sem package-lock.json — instalando a partir de package.json)...',
  )
  execFileSync('npm', ['install', '--no-audit', '--no-fund'], { stdio: 'inherit' })
  console.log('[TESTE A] Dependências instaladas.\n')
}

console.log('[TESTE A] Passo 2: executando run_academy_dynamic_grid_suite.mjs...')
execFileSync('node', ['scripts/run_academy_dynamic_grid_suite.mjs'], { stdio: 'inherit' })
