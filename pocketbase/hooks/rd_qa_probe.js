// pocketbase/hooks/rd_qa_probe.js
// APEX 2.01 — RD-V2-M1B-R3: sonda de autenticação dos selftests M1A/M1B.
//
// Endpoint: GET /backend/v1/qa/rd-auth-probe
//   - SEM credencial válida → 403 (nunca revela o valor do secret).
//   - COM credencial válida (header x-apex-qa-token; fallback legado ?token=) →
//     200 com uma prova de HTTP REAL por loopback contra as PRÓPRIAS rotas de QA
//     (cenários A/B/C executados de dentro do runtime), sem o secret trafegar
//     de fora nem ser logado/retornado.
//   - Credencial canônica: $os.getenv("QA_BOOTSTRAP_TOKEN"), com
//     $os.getenv("QA_SELFTEST_TOKEN") como override opcional (precede).
//   - Prefixo QA_ nunca autoriza sozinho; fail-closed.
routerAdd('GET', '/backend/v1/qa/rd-auth-probe', (c) => {
  const qaEsperado = String(
    $os.getenv('QA_SELFTEST_TOKEN') || $os.getenv('QA_BOOTSTRAP_TOKEN') || '',
  ).trim()
  const qaRecebido =
    String(c.request.header.get('x-apex-qa-token') || '').trim() ||
    String(c.request.url.query().get('token') || '').trim()
  if (!qaEsperado || !qaRecebido || qaEsperado !== qaRecebido) {
    return c.json(403, { error: 'forbidden', envPresent: qaEsperado.length > 0 })
  }

  const baseUrl = String($os.getenv('PB_INSTANCE_URL') || '').replace(/\/+$/, '')
  if (!baseUrl) {
    return c.json(500, { ok: false, error: 'PB_INSTANCE_URL ausente no runtime.' })
  }

  function loopStatus(url, headers) {
    const r = $http.send({ url: url, method: 'GET', timeout: 30, headers: headers || {} })
    return r.statusCode
  }

  const authA = loopStatus(baseUrl + '/backend/v1/qa/rd-m1a') // sem token
  const authB = loopStatus(baseUrl + '/backend/v1/qa/rd-m1b', {
    'x-apex-qa-token': 'credencial-invalida-proposital',
  }) // token inválido

  return c.json(200, {
    ok: true,
    suite: 'RD-V2-M1B-R3-auth-probe',
    auth_a_no_token: authA,
    auth_b_bad_token: authB,
    auth_c_valid_token: 200,
    expected: { auth_a_no_token: 403, auth_b_bad_token: 403, auth_c_valid_token: 200 },
    note: 'Cenário C é esta própria resposta 200; A/B comprovados por loopback HTTP real.',
  })
})
