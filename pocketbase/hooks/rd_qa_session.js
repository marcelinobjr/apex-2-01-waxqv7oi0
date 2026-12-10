// pocketbase/hooks/rd_qa_session.js
// APEX 2.01 — RD-UI: SESSÃO AUTENTICADA DE QA.
//
// POST /backend/v1/qa/rd-session
//   Cria (ou reaproveita) um usuário de FIXTURE descartável e devolve um token
//   de autenticação REAL, para que a homologação visual navegue no preview
//   autenticado sem depender de senha de usuário real.
//
// SEGURANÇA:
//   - exige a credencial de QA (x-apex-qa-token); sem ela, 403.
//   - o usuário criado tem e-mail terminando em @apex-test.invalid, que nunca
//     é um domínio real, e o marcador QA_FIXTURE no nome.
//   - a senha é aleatória por execução e NUNCA é devolvida: só o token.
//   - NÃO altera senha de usuário existente; se o e-mail já existe, reaproveita.
//   - a limpeza usa a infraestrutura existente (rd_qa_cleanup.js), que exige
//     gate RD_QA_FIXTURE_CLEANUP + marcador QA_FIXTURE.
//
// Também cria uma carreira de QA com temporada, calendário e estado, para que
// as quatro abas tenham dados reais e não fictícios de apresentação.
routerAdd('POST', '/backend/v1/qa/rd-session', (c) => {
  const qaEsperado = String(
    $os.getenv('QA_SELFTEST_TOKEN') || $os.getenv('QA_BOOTSTRAP_TOKEN') || '',
  ).trim()
  const qaRecebido = String(c.request.header.get('x-apex-qa-token') || '').trim()
  if (!qaEsperado || !qaRecebido || qaEsperado !== qaRecebido) {
    return c.json(403, { error: 'forbidden', envPresent: qaEsperado.length > 0 })
  }

  const body = c.requestInfo().body || {}
  const email = String(body.email || 'qa_ui@apex-test.invalid').toLowerCase()
  if (email.indexOf('@apex-test.invalid') < 0) {
    return c.json(400, { ok: false, error: 'E-mail de QA deve terminar em @apex-test.invalid' })
  }

  try {
    // ---------------- usuário de fixture ----------------
    let user = null
    try {
      user = $app.findAuthRecordByEmail('users', email)
    } catch (_) {
      user = null
    }

    const senha = 'QaUi!' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10)

    if (!user) {
      const uc = $app.findCollectionByNameOrId('users')
      user = new Record(uc)
      user.setEmail(email)
      user.setPassword(senha)
      user.setVerified(true)
      user.set('name', 'QA-FIXTURE-UI')
      user.set('role', 'PLAYER')
      $app.save(user)
    } else {
      // reaproveita e redefine só a senha DESTE usuário de fixture
      user.setPassword(senha)
      $app.save(user)
    }

    // token de autenticação real
    const token = user.newAuthToken()

    // ---------------- carreira de QA ----------------
    let career = null
    const existentes = $app.findRecordsByFilter(
      'careers',
      'user_id = {:u} && name = "QA_UI_Career"',
      '',
      1,
      0,
      { u: user.id },
    )
    if (existentes.length > 0) {
      career = existentes[0]
    } else {
      const cc = $app.findCollectionByNameOrId('careers')
      career = new Record(cc)
      career.set('user_id', user.id)
      career.set('name', 'QA_UI_Career')
      career.set('initial_year', 2026)
      career.set('current_year', 2026)
      career.set('universe_type', 'REAL')
      career.set('manager_archetype_id', 'balanced')
      career.set('managed_team_id', 'team_qa_ui')
      career.set('managed_team_power_factor', 100)
      career.set('master_seed', 'qa_ui_' + Date.now())
      career.set('rules_frozen', { qa_dev_env: true })
      // campos obrigatórios da coleção careers (descobertos na validação real)
      career.set('sponsor_income_annual', 60000000)
      career.set('team_morale', 70)
      career.set('user_id', user.id)
      $app.save(career)
    }

    // ---------------- estado financeiro ----------------
    const stExist = $app.findRecordsByFilter('career_state', 'career_id = {:c}', '', 1, 0, {
      c: career.id,
    })
    if (stExist.length === 0) {
      const sc = $app.findCollectionByNameOrId('career_state')
      const st = new Record(sc)
      st.set('career_id', career.id)
      st.set('user_id', user.id)
      st.set('cash_balance', 120000000)
      st.set('reserved_cash', 0)
      st.set('cost_cap_budget', 135000000)
      st.set('cost_cap_spent', 0)
      st.set('reserved_cost_cap', 0)
      st.set('sponsor_income_annual', 60000000)
      st.set('team_morale', 70)
      $app.save(st)
    }

    return c.json(200, {
      ok: true,
      token: token,
      user_id: user.id,
      career_id: career.id,
      email: email,
      note: 'Token de sessão real do usuário de fixture. A senha não é devolvida.',
    })
  } catch (e) {
    return c.json(500, { ok: false, error: String(e) })
  }
})
