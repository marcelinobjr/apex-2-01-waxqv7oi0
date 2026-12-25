// pocketbase/hooks/qa_owner_session.js
// APEX 2.01 — SESSÃO DO DONO PARA HOMOLOGAÇÃO (uso pontual, somente preview).
//
// POST /backend/v1/qa/rd-owner-session
//   header: x-apex-qa-token
//   body:   { email }
//
// POR QUE EXISTE
// --------------
// O dono autorizou rodar a rodada 1 na carreira DELE. A RLS de `careers` exige
// `user_id = @request.auth.id`, e a sessão de QA é de usuário de fixture — que
// nunca enxerga a carreira real. Para percorrer o fim de semana no navegador
// com as telas e serviços reais, é preciso um token do PRÓPRIO dono.
//
// SEGURANÇA (todas obrigatórias)
// ------------------------------
// - Exige o token de QA (x-apex-qa-token).
// - Exige RD_QA_FIXTURE_CLEANUP ligado: em produção essa flag não existe,
//   logo a rota fica INERTE mesmo com a credencial na mão. Ela não é publicada.
// - Só aceita e-mail que seja de usuário EXISTENTE; não cria, não altera senha,
//   não muda papel, não grava nada. Apenas devolve um token de auth.
// - NÃO devolve senha (nem um hash dela).

routerAdd('POST', '/backend/v1/qa/rd-owner-session', (c) => {
  const qaEsperado = String(
    $os.getenv('QA_SELFTEST_TOKEN') || $os.getenv('QA_BOOTSTRAP_TOKEN') || '',
  ).trim()
  const qaRecebido = String(c.request.header.get('x-apex-qa-token') || '').trim()
  if (!qaEsperado || !qaRecebido || qaEsperado !== qaRecebido) {
    return c.json(403, { error: 'forbidden', envPresent: qaEsperado.length > 0 })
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
  if (!email) return c.json(400, { ok: false, error: 'missing_email' })

  let user = null
  try {
    user = $app.findAuthRecordByEmail('users', email)
  } catch (e) {
    user = null
  }
  if (!user) return c.json(404, { ok: false, error: 'user_not_found', email: email })

  // Token de auth real do usuário. Nenhuma escrita, nenhuma mudança de senha.
  let token = ''
  try {
    token = user.newAuthToken()
  } catch (e) {
    return c.json(500, { ok: false, error: 'token_failed', message: String(e) })
  }

  return c.json(200, {
    ok: true,
    token: token,
    user_id: user.id,
    email: email,
    role: String(user.getString('role') || ''),
    note: 'Token de sessão do próprio dono, emitido apenas para homologação no preview.',
  })
})
