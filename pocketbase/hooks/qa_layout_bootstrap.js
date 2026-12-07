// pocketbase/hooks/qa_layout_bootstrap.js
//
// POR QUE ESTE HOOK EXISTE
// Para validar layout eu preciso VER a página renderizada (/equipe/carro) e
// comparar com a prancha do PDF. O portão de Beta Fechada exige convite
// ACCEPTED, e o helper antigo (`apex_test_helper.js`) lê o token por
// `$os.getenv`, que só recarrega quando o processo do backend reinicia — o que
// não acontece num deploy que muda só frontend/código.
//
// Este hook usa `$secrets.get`, lido em RUNTIME, então funciona sem restart.
//
// ROTAS (exigem header x-qa-token = secret QA_BOOTSTRAP_TOKEN):
//   POST /backend/v1/qa/bootstrap-beta    { email }
//   POST /backend/v1/qa/bootstrap-career  { email, name?, teamId?, archetype? }
//
// ESCOPO: só e-mails @apex.test. Toca apenas `beta_invites` e `careers` do
// próprio usuário de teste. Nenhum schema é alterado.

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

routerAdd('POST', '/backend/v1/qa/bootstrap-career', (e) => {
  const esperado = String($secrets.get('QA_BOOTSTRAP_TOKEN') || '').trim()
  const recebido = String(e.request.header.get('x-qa-token') || '').trim()
  if (!esperado || !recebido || esperado !== recebido) {
    return e.json(403, { error: 'forbidden' })
  }

  const body = e.requestInfo().body || {}
  const email = String(body.email || '')
    .trim()
    .toLowerCase()
  if (!email.endsWith('@apex.test')) {
    return e.json(400, { error: 'email_fora_do_escopo_qa' })
  }

  let user = null
  try {
    user = $app.findFirstRecordByData('users', 'email', email)
  } catch (_) {
    user = null
  }
  if (!user) return e.json(404, { error: 'user_not_found', email: email })

  const teamId = String(body.teamId || 'riccs6neh1sgs0q').trim()
  const archetype = String(body.archetype || 'estrategista').trim()
  const careerName = String(body.name || 'QA Layout').trim()

  let antigas = []
  try {
    antigas = $app.findRecordsByFilter('careers', "user_id = '" + user.id + "'", '-created', 50, 0)
  } catch (_) {
    antigas = []
  }
  for (const a of antigas) {
    try {
      $app.delete(a)
    } catch (_) {}
  }

  const rec = new Record($app.findCollectionByNameOrId('careers'))
  rec.set('user_id', user.id)
  rec.set('name', careerName)
  rec.set('initial_year', 2026)
  rec.set('current_year', 2026)
  rec.set('universe_type', 'canonico')
  rec.set('manager_archetype_id', archetype)
  rec.set('managed_team_id', teamId)
  rec.set('managed_team_power_factor', 100)
  rec.set('master_seed', 'qa-' + Date.now().toString(36))
  try {
    $app.save(rec)
  } catch (err) {
    return e.json(500, { error: 'career_failed', message: String(err) })
  }

  return e.json(200, { success: true, careerId: rec.id, userId: user.id })
})
