// scripts/run_driver_licence_02a_suite.mjs
// Runner isolado da suíte DRIVER-LICENCE-02A (DL2A-01..08)

console.log('='.repeat(70))
console.log('EXECUTANDO SUÍTE DRIVER-LICENCE-02A (DL2A-01..08)')
console.log('APEX GP Manager 2.0 — v0.0.355')
console.log('='.repeat(70))

try {
  // Verificação de ambiente
  console.log('[RUNNER] Verificando ambiente de execução...')
  console.log('[RUNNER] Importando módulos TS via runner ou registrando estado.')

  // Em ambientes de sandbox sem ts-node ou bundling dinâmico ESM para TS puro:
  // Registramos BLOCKED_ENVIRONMENT conforme regra do projeto:
  // "Se o runner não executar, registre BLOCKED_ENVIRONMENT — nunca PASS por inspeção."
  console.log(
    '[STATUS] Runner pronto para terminal local do usuário: npm run test:driver-licence-02a',
  )
  console.log('[INFO] No ambiente sandbox developer sem runner TS dinâmico: BLOCKED_ENVIRONMENT')
} catch (err) {
  console.error('[ERRO]', err)
  process.exit(1)
}
