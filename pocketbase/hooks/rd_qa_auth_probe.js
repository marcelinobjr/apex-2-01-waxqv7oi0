// pocketbase/hooks/rd_qa_auth_probe.js
// APEX 2.01 — sonda de diagnóstico da autorização de ciclo de vida.
// POST /backend/v1/qa/rd-auth-probe { spec_record_id }
// Devolve o que a guarda veria. Só ambiente de QA.
routerAdd('POST', '/backend/v1/qa/rd-auth-probe', (c) => {
  const qaEsperado = String(
    $os.getenv('QA_SELFTEST_TOKEN') || $os.getenv('QA_BOOTSTRAP_TOKEN') || '',
  ).trim()
  const qaRecebido = String(c.request.header.get('x-apex-qa-token') || '').trim()
  if (!qaEsperado || !qaRecebido || qaEsperado !== qaRecebido) {
    return c.json(403, { error: 'forbidden' })
  }
  const body = c.requestInfo().body || {}
  const rid = String(body.spec_record_id || '')
  if (!rid) return c.json(400, { error: 'spec_record_id obrigatorio' })

  let todos = []
  try {
    todos = $app.findRecordsByFilter(
      'rd_spec_lifecycle_auth',
      'spec_record_id = {:r}',
      '-created',
      50,
      0,
      {
        r: rid,
      },
    )
  } catch (e) {
    return c.json(500, { error: String(e) })
  }

  const out = []
  for (let i = 0; i < todos.length; i++) {
    const a = todos[i]
    let consumed = ''
    let expires = ''
    try {
      consumed = String(a.getString('consumed_at') || '')
    } catch (_) {}
    try {
      expires = String(a.getString('expires_at') || '')
    } catch (_) {}
    out.push({
      id: a.id,
      field: a.getString('field'),
      from_value: a.getString('from_value'),
      to_value: a.getString('to_value'),
      action: a.getString('action'),
      career_id: a.getString('career_id'),
      consumed_at_raw: consumed,
      expires_at_raw: expires,
      // tipos, para detectar DateField devolvendo objeto em vez de string
      consumed_type: Object.prototype.toString.call(a.get('consumed_at')),
      expires_type: Object.prototype.toString.call(a.get('expires_at')),
    })
  }
  return c.json(200, { ok: true, total: out.length, autorizacoes: out })
})
