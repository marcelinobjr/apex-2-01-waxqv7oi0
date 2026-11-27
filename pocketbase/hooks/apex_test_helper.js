// pocketbase/hooks/apex_test_helper.js
// APEX-QA-01: helper de teste — cria convite beta e carreira completa para um
// e-mail, para o dono testar o jogo sem passar pelo fluxo manual do painel.
//
// Rotas (exigem x-apex-qa-token = secret APEX_QA_TOKEN):
//   POST /backend/v1/qa/grant-beta   { email }
//   POST /backend/v1/qa/create-career { email, name, teamId, archetype }
//
// TUDO INLINE: PocketBase roda cada callback em VM separada.

routerAdd('POST', '/backend/v1/qa/grant-beta', (e) => {
  const esperado = String($os.getenv('APEX_QA_TOKEN') || '').trim()
  const recebido = String(e.request.header.get('x-apex-qa-token') || '').trim()
  if (!esperado || !recebido || esperado !== recebido) {
    return e.json(403, { error: 'forbidden' })
  }
  const body = e.requestInfo().body || {}
  const email = String(body.email || '')
    .trim()
    .toLowerCase()
  if (!email) return e.json(400, { error: 'missing_email' })

  // 1. convite beta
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
    try {
      $app.save(rec)
      invite = rec
    } catch (err) {
      return e.json(500, { error: 'invite_failed', message: String(err) })
    }
  } else if (invite.getString('status') !== 'ACCEPTED') {
    invite.set('status', 'ACCEPTED')
    invite.set('accepted_at', new Date().toISOString())
    $app.save(invite)
  }

  return e.json(200, {
    success: true,
    email: email,
    inviteCode: invite.getString('invite_code'),
    status: invite.getString('status'),
  })
})

routerAdd('POST', '/backend/v1/qa/create-career', (e) => {
  const esperado = String($os.getenv('APEX_QA_TOKEN') || '').trim()
  const recebido = String(e.request.header.get('x-apex-qa-token') || '').trim()
  if (!esperado || !recebido || esperado !== recebido) {
    return e.json(403, { error: 'forbidden' })
  }
  const body = e.requestInfo().body || {}
  const email = String(body.email || '')
    .trim()
    .toLowerCase()
  if (!email) return e.json(400, { error: 'missing_email' })

  let user = null
  try {
    user = $app.findFirstRecordByData('users', 'email', email)
  } catch (_) {}
  if (!user) return e.json(404, { error: 'user_not_found', email: email })

  // dados do time
  const teamId = String(body.teamId || 'riccs6neh1sgs0q').trim()
  const archetype = String(body.archetype || 'estrategista').trim()
  const careerName = String(body.name || 'Carreira de Teste').trim()

  // remove carreiras anteriores deste usuário para não duplicar
  let antigas = []
  try {
    antigas = $app.findRecordsByFilter('careers', "user_id = '" + user.id + "'", '-created', 50, 0)
  } catch (_) {}
  for (const a of antigas) {
    try {
      $app.delete(a)
    } catch (_) {}
  }

  const col = $app.findCollectionByNameOrId('careers')
  const rec = new Record(col)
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

  return e.json(200, {
    success: true,
    careerId: rec.id,
    userId: user.id,
    name: careerName,
    note: 'Carreira criada pelo servidor. Abra /carreiras no jogo para continuar o fluxo.',
  })
})
