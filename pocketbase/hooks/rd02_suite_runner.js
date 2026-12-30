/// <reference path="../pb_data/types.d.ts" />

// APEX 2.01 — RD-02: RODA DE HOMOLOGAÇÃO DA SUÍTE RD01–RD08.
//
// A suíte completa (rd02_homolog_hook.js) cria fixtures, executa os cenários e
// limpa tudo. Mas cada cenário depende de múltiplos GPs OFICIAIS — e
// oficializar GP é uma operação lenta (simulação, grid, classificação). Esta
// roda existe para EXECUTAR E REPORTAR cada teste INDIVIDUALMENTE, um por vez,
// para o operador de QA acompanhar passo a passo e nada ficar "não executado".
//
// POST /backend/v1/qa/rd02-suite  { test: 'RD01' | 'RD02' | ... | 'RD08' | 'ALL' }
//
// Delega TODA a execução para a suíte oficial (rd02_homolog_hook.js) via rota
// interna: a suíte aceita `tests` (lista) e `keep_fixtures` no corpo, cria as
// fixtures necessárias e limpa ao fim. A resposta traz o resultado INDIVIDUAL
// de cada teste com pass/fail + evidência — nada é declarado aprovado sem ter
// rodado.

routerAdd('POST', '/backend/v1/qa/rd02-suite', (c) => {
  const qaEsperado = String(
    $os.getenv('QA_SELFTEST_TOKEN') || $os.getenv('QA_BOOTSTRAP_TOKEN') || '',
  ).trim()
  const qaRecebido =
    String(c.request.header.get('x-apex-qa-token') || '').trim() ||
    String(c.request.url.query().get('token') || '').trim() ||
    String((c.requestInfo().body || {})._qa_token || '').trim()
  if (!qaEsperado || !qaRecebido || qaEsperado !== qaRecebido) {
    return c.json(403, { error: 'forbidden', envPresent: qaEsperado.length > 0 })
  }

  const body = c.requestInfo().body || {}
  const pedido = String(body.test || 'ALL')
    .trim()
    .toUpperCase()

  const baseUrl = String($os.getenv('PB_INSTANCE_URL') || '').replace(/\/+$/, '')
  const res = $http.send({
    url: baseUrl + '/backend/v1/qa/rd02-homolog',
    method: 'POST',
    timeout: 600,
    headers: {
      'Content-Type': 'application/json',
      'x-apex-qa-token': qaRecebido,
    },
    body: JSON.stringify({
      tests:
        pedido === 'ALL'
          ? ['RD01', 'RD02', 'RD03', 'RD04', 'RD05', 'RD06', 'RD07', 'RD08']
          : [pedido],
      keep_fixtures: false,
      _qa_token: qaRecebido,
      _origin: 'RD02_SUITE_RUNNER',
    }),
  })

  let resposta = null
  try {
    resposta = JSON.parse(res.raw ? res.raw.toString() : String(res.body))
  } catch (_) {
    resposta = { parse_error: true, raw_snippet: String(res.body).substring(0, 2000) }
  }

  console.log(
    '[RD02-SUITE] pedido=' +
      pedido +
      ' HTTP ' +
      res.statusCode +
      ' aprovados=' +
      (resposta && resposta.aprovados !== undefined ? resposta.aprovados : '?') +
      ' reprovados=' +
      (resposta && resposta.reprovados !== undefined ? resposta.reprovados : '?'),
  )

  return c.json(res.statusCode, resposta)
})
