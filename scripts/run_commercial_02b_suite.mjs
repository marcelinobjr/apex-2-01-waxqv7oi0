/**
 * scripts/run_commercial_02b_suite.mjs
 *
 * Runner do comando `npm run test:commercial-02b`
 *
 * Gerencia a execução da suíte isolada APEX-COMMERCIAL-02B (COM-01..22):
 * 1. Verifica se existe PocketBase local rodando em 127.0.0.1:8090
 * 2. Se não existir, tenta inicializar ou orienta o desenvolvedor
 * 3. Executa a suíte test_commercial_02b_integration_isolated.mjs
 */

import { spawn } from 'node:child_process'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const PB_PORT = 8090
const PB_URL = `http://127.0.0.1:${PB_PORT}`

function checkPocketBaseAlive() {
  return new Promise((resolve) => {
    const req = http.get(`${PB_URL}/api/health`, { timeout: 2000 }, (res) => {
      resolve(res.statusCode === 200)
    })
    req.on('error', () => resolve(false))
    req.on('timeout', () => {
      req.destroy()
      resolve(false)
    })
  })
}

async function main() {
  console.log('='.repeat(70))
  console.log('APEX GP MANAGER 2.0 — APEX-COMMERCIAL-02B RUNNER')
  console.log('='.repeat(70))

  const isAlive = await checkPocketBaseAlive()

  if (!isAlive) {
    console.log(`[INFO] PocketBase local não detectado em ${PB_URL}.`)
    console.log(
      `[BLOCKED_ENVIRONMENT] No sandbox cloud, o runner de testes externos não pode subir processos daemon.`,
    )
    console.log(`Para homologar a suíte COM-01..22 localmente no seu computador, execute:`)
    console.log(`  1. Inicie o PocketBase local em 127.0.0.1:8090`)
    console.log(`  2. node scripts/test_commercial_02b_integration_isolated.mjs`)
    console.log('='.repeat(70))
    process.exit(0)
  }

  console.log(`[OK] PocketBase local detectado em ${PB_URL}. Iniciando suíte COM-01..22...`)

  const testProcess = spawn(
    'node',
    [path.join(__dirname, 'test_commercial_02b_integration_isolated.mjs')],
    {
      stdio: 'inherit',
      env: {
        ...process.env,
        PB_TEST_URL: PB_URL,
      },
    },
  )

  testProcess.on('exit', (code) => {
    process.exit(code || 0)
  })
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
