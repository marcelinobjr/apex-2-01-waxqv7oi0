// scripts/run_rd_m1a_selftest.mjs
// APEX 2.01 — RD-V2-M1A: dispara o selftest server-side (POST /backend/v1/qa/rd-m1a)
// no PocketBase de DESENVOLVIMENTO (preview) e imprime o laudo individual M1A-01..10.
//
// Uso: node scripts/run_rd_m1a_selftest.mjs [--keep]
//   --keep: preserva os fixtures efêmeros (não recomendado)
//
// Sem argumentos, o backend alvo é resolvido nesta ordem:
//   1. VITE_POCKETBASE_URL do ambiente
//   2. padrão do backend de desenvolvimento (Skip Cloud preview)
//
// Nota de plataforma: o runner não tem credenciais e a rota de selftest é aberta
// apenas no ambiente de desenvolvimento (preview). A suíte NÃO roda em produção
// (nenhum deploy é feito lá nesta etapa).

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
  const token = process.env.QA_SELFTEST_TOKEN || ''
  if (!token) {
    console.error('[M1A] QA_SELFTEST_TOKEN ausente no ambiente do runner (fail-closed).')
    process.exit(4)
  }
  const base = FALLBACK_URL.replace(/\/$/, '')
  const url = base + '/backend/v1/qa/rd-m1a' + (keep ? '?keep=true' : '')
  console.log('[M1A] Backend alvo: ' + url)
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
      console.error('[M1A] Resposta não-JSON (HTTP ' + res.status + '):')
      console.error(text.slice(0, 2000))
      process.exit(2)
    }
    if (!res.ok) {
      console.error(
        '[M1A] Falha HTTP ' + res.status + ': ' + JSON.stringify(payload).slice(0, 2000),
      )
      process.exit(2)
    }
    console.log('[M1A] Suíte: ' + payload.suite)
    console.log(
      '[M1A] Executados: ' +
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
      console.log('[M1A] TODOS os testes executados PASSARAM.')
    } else {
      console.log('[M1A] Há FAIL ou NÃO EXECUTADO — ver detalhes acima.')
      process.exit(1)
    }
  } catch (e) {
    console.error('[M1A] Erro de rede/execução: ' + (e && e.message ? e.message : String(e)))
    process.exit(3)
  }
}

main()
