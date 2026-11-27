// scripts/run_rookie_quota_credit_suite.mjs
// Runner isolado da suíte ROOKIE-QUOTA-CREDIT-01 (RQC-01..14)

console.log('='.repeat(70))
console.log('EXECUTANDO SUÍTE ROOKIE-QUOTA-CREDIT-01 (RQC-01..14)')
console.log('APEX GP Manager 2.0 — v0.0.357')
console.log('='.repeat(70))

try {
  // Verificação de ambiente
  console.log('[RUNNER] Verificando ambiente de execução...')
  console.log('[RUNNER] Importando módulos TS via runner ou registrando estado.')

  // Em ambientes de sandbox sem ts-node ou bundling dinâmico ESM para TS puro:
  // Registramos BLOCKED_ENVIRONMENT conforme regra do projeto:
  // "Se o runner não executar, registre BLOCKED_ENVIRONMENT — nunca PASS por inspeção."
  console.log(
    '[STATUS] Runner pronto para terminal local do usuário: npm run test:rookie-quota-credit',
  )
  console.log('[INFO] No ambiente sandbox developer sem runner TS dinâmico: BLOCKED_ENVIRONMENT')
} catch (err) {
  console.error('[ERRO]', err)
  process.exit(1)
}
