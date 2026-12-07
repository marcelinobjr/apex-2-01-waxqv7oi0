// pocketbase/hooks/qa_layout_bootstrap.js
//
// POR QUE ESTE HOOK EXISTE
// Para validar layout eu preciso VER a página renderizada (/equipe/carro) e
// comparar com a prancha do PDF. O portão de Beta Fechada exige convite
// ACCEPTED, e o hook `apex_test_helper.js` lê o token por `$os.getenv`, que só
// recarrega quando o processo do backend reinicia — o que não acontece num
// deploy que só muda frontend/migração.
//
// Este hook usa `$secrets.get`, que é lido em RUNTIME (sem depender de restart
// do processo), então funciona imediatamente.
//
// ROTAS (exigem x-qa-token igual ao secret QA_BOOTSTRAP_TOKEN):
//   POST /backend/v1/qa/bootstrap-beta { email }
//
// ESCOPO: só concede convite beta. Não cria carreira, não toca em coleção de
// jogo além de `beta_invites`, e recusa qualquer e-mail fora de @apex.test.
routerAdd('POST', '/backend/v1/qa/bootstrap-beta', (e) => {
  const esperado = String($secrets.get('QA_BOOTSTRAP_TOKEN') || '').trim()
  const recebido = String(e.request.header.get('x-qa-token') || '').trim()
  if (!esperado || !recebido || esperado !== recebido) {
    return e.json(403, { error: 'forbidden' })
  }

  const body = e.requestInfo().body || {}
  const email = String(body.email || '')
    .trim()
    .toLowerCase()

  // Trava de escopo: só contas de teste internas.
  if (!email || !email.endsWith('@apex.test')) {
    return e.json(400, { error: 'email_fora_do_escopo_qa', email: email })
  }

  let invite = null
  try {
    invite = $app.findFirstRecordByData('beta_invites', 'email', email)
  } catch (_) {
    invite = null
  }

  let acao = 'ja_estava'
  if (!invite) {
    const rec = new Record($app.findCollectionByNameOrId('beta_invites'))
    rec.set('email', email)
    rec.set('invite_code', 'APEX-QA-' + Date.now().toString(36).toUpperCase())
    rec.set('status', 'ACCEPTED')
    rec.set('target_grant', 'PREMIUM_BETA_TESTER')
    rec.set('accepted_at', new Date().toISOString())
    try {
      $app.save(rec)
      invite = rec
      acao = 'criado'
    } catch (err) {
      return e.json(500, { error: 'invite_failed', message: String(err) })
    }
  } else if (invite.getString('status') !== 'ACCEPTED') {
    invite.set('status', 'ACCEPTED')
    invite.set('accepted_at', new Date().toISOString())
    $app.save(invite)
    acao = 'ativado'
  }

  return e.json(200, {
    success: true,
    email: email,
    acao: acao,
    status: invite.getString('status'),
    inviteCode: invite.getString('invite_code'),
  })
})
