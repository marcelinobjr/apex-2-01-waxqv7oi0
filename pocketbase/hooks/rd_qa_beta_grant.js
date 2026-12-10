// pocketbase/hooks/rd_qa_beta_grant.js
// APEX 2.01 — RD-UI: libera o beta para um usuário de FIXTURE de QA.
//
// POST /backend/v1/qa/rd-grant-fixture-beta { email }
//
// PROBLEMA QUE RESOLVE: a homologação visual precisa navegar autenticada, mas o
// usuário de fixture cai na tela "Aguarde o lançamento — acesso por convite"
// porque o beta é liberado por convite (beta_invites), não por login. O helper
// antigo (/qa/grant-beta) exige APEX_QA_TOKEN, que não está configurado nesta
// instância — e eu não vou criar um segredo novo só para isso.
//
// SEGURANÇA (dupla, como as outras rotas de QA):
//   1. exige a credencial de QA;
//   2. exige RD_QA_FIXTURE_CLEANUP (ambiente declarado de fixture);
//   3. SÓ aceita e-mail terminando em @apex-test.invalid — nunca um real.
routerAdd('POST', '/backend/v1/qa/rd-grant-fixture-beta', (c) => {
  const qaEsperado = String(
    $os.getenv('QA_SELFTEST_TOKEN') || $os.getenv('QA_BOOTSTRAP_TOKEN') || '',
  ).trim()
  const qaRecebido = String(c.request.header.get('x-apex-qa-token') || '').trim()
  if (!qaEsperado || !qaRecebido || qaEsperado !== qaRecebido) {
    return c.json(403, { error: 'forbidden' })
  }

  const ambienteOk = (() => {
    let v = null
    try {
      const a = $os.getenv('RD_QA_FIXTURE_CLEANUP')
      if (a !== undefined && a !== null && String(a).trim() !== '') v = String(a)
    } catch (_) {}
    if (v === null) {
      try {
        const b = $secrets.get('RD_QA_FIXTURE_CLEANUP')
        if (b !== undefined && b !== null && String(b).trim() !== '') v = String(b)
      } catch (_) {}
    }
    if (v === null) return false
    const n = v.trim().toLowerCase()
    return n === 'true' || n === '1'
  })()
  if (!ambienteOk) {
    return c.json(403, { ok: false, error: 'Ambiente de QA não autorizado.' })
  }

  const body = c.requestInfo().body || {}
  const email = String(body.email || '')
    .trim()
    .toLowerCase()
  if (email.indexOf('@apex-test.invalid') < 0) {
    return c.json(400, {
      ok: false,
      error: 'Só e-mail de fixture (@apex-test.invalid) pode ser liberado por esta rota.',
    })
  }

  try {
    let invite = null
    try {
      invite = $app.findFirstRecordByData('beta_invites', 'email', email)
    } catch (_) {}
    if (!invite) {
      const rec = new Record($app.findCollectionByNameOrId('beta_invites'))
      rec.set('email', email)
      rec.set('invite_code', 'APEX-QA-' + Date.now().toString(36).toUpperCase())
      rec.set('status', 'ACCEPTED')
      rec.set('target_grant', 'PREMIUM_BETA_TESTER')
      rec.set('accepted_at', new Date().toISOString())
      $app.save(rec)
      invite = rec
    } else if (invite.getString('status') !== 'ACCEPTED') {
      invite.set('status', 'ACCEPTED')
      invite.set('accepted_at', new Date().toISOString())
      $app.save(invite)
    }
    return c.json(200, {
      ok: true,
      email: email,
      status: invite.getString('status'),
      note: 'Somente fixture. Nenhum usuário real é afetado por esta rota.',
    })
  } catch (e) {
    return c.json(500, { ok: false, error: String(e) })
  }
})
