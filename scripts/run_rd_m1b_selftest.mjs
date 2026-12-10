// scripts/run_rd_m1b_selftest.mjs
// APEX 2.01 — RD-V2-M1B: dispara o selftest server-side (POST /backend/v1/qa/rd-m1b)
// no PocketBase de DESENVOLVIMENTO (preview) e imprime o laudo individual M1B-01..14.
//
// Uso: node scripts/run_rd_m1b_selftest.mjs [--keep]
//   --keep: preserva os fixtures efêmeros (não recomendado)
//
// A credencial é lida do ambiente do runner: QA_SELFTEST_TOKEN com fallback para
// QA_BOOTSTRAP_TOKEN (mesma precedência do gate server-side). Fail-closed.
// A nota de plataforma da M1A segue válida: a suíte NÃO roda em produção.

const FALLBACK_URL =
  process.env.VITE_POCKETBASE_URL ||
  'https://apex-gp-manager-20-copy-copy-17599.shrd01.internal.goskip.dev'

function parseArgs() {
  const args = process.argv.slice(2)
  return {
    keep: args.includes('--keep'),
  }
}

async function main() {
  const { keep } = parseArgs()
  const token = String(process.env.QA_SELFTEST_TOKEN || process.env.QA_BOOTSTRAP_TOKEN || '').trim()
  if (!token) {
    console.error('[M1B] Credencial de QA ausente no ambiente do runner (fail-closed).')
    process.exit(4)
  }
  const base = FALLBACK_URL.replace(/\/$/, '')
  const url = base + '/backend/v1/qa/rd-m1b' + (keep ? '?keep=true' : '')
  console.log('[M1B] Backend alvo: ' + url)
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-apex-qa-token': token },
      body: JSON.stringify({ keep, _qa_token: token }),
    })
    const text = await res.text()
    let payload = null
    try {
      payload = JSON.parse(text)
    } catch (_) {
      console.error('[M1B] Resposta não-JSON (HTTP ' + res.status + '):')
      console.error(text.slice(0, 2000))
      process.exit(2)
    }
    if (!res.ok) {
      console.error(
        '[M1B] Falha HTTP ' + res.status + ': ' + JSON.stringify(payload).slice(0, 2000),
      )
      process.exit(2)
    }
    console.log('[M1B] Suíte: ' + payload.suite)
    console.log(
      '[M1B] Executados: ' +
        payload.executedCount +
        '/' +
        payload.total +
        ' | aprovados: ' +
        payload.passedCount,
    )
    for (const r of payload.results || []) {
      const state = !r.executed ? 'NÃO EXECUTADO' : r.passed ? 'PASS' : 'FAIL'
      console.log(
        '  [' + state + '] ' + r.id + ' — ' + r.name + (r.detail ? ' :: ' + r.detail : ''),
      )
    }
    if (payload.allPassed) {
      console.log('[M1B] TODOS os 14 testes executados PASSARAM.')
    } else {
      console.log('[M1B] Há FAIL ou NÃO EXECUTADO — ver detalhes acima.')
      process.exit(1)
    }
  } catch (e) {
    console.error('[M1B] Erro de rede/execução: ' + (e && e.message ? e.message : String(e)))
    process.exit(3)
  }
}

main()
