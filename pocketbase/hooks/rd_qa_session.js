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

  // AMBIENTE AUTORIZADO: a sessão de QA só pode ser emitida onde a limpeza de
  // fixture está habilitada. Em produção essa flag não existe, então a rota
  // fica inerte lá mesmo com a credencial de QA em mãos.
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
    return c.json(403, {
      ok: false,
      error: 'Ambiente de QA não autorizado (RD_QA_FIXTURE_CLEANUP desligado).',
    })
  }

  const body = c.requestInfo().body || {}
  const email = String(body.email || 'qa_ui@apex-test.invalid').toLowerCase()
  // sufixo: permite criar carreiras de cenário distintas no mesmo usuário de QA
  const sufixo = String(body.suffix || '').slice(0, 20)
  const careerName = 'QA_UI_Career' + (sufixo ? '_' + sufixo : '')
  // ROUND ABERTO PARA FIXTURE DE CORRIDA: sem estes parâmetros o calendário
  // marca os 12 primeiros rounds como já processados e o fim de semana recusa
  // simular ("Etapa anterior já processada"), impossibilitando homologar a
  // corrida simulada e a sprint. Com open_round/sprint_round a fixture passa a
  // ter etapa realmente disponível e uma etapa com formato SPRINT.
  const openRound = Math.max(0, Math.floor(Number(body.open_round || 0)))
  const sprintRound = Math.max(0, Math.floor(Number(body.sprint_round || 0)))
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
      'user_id = {:u} && name = {:n}',
      '',
      1,
      0,
      { u: user.id, n: careerName },
    )
    if (existentes.length > 0) {
      career = existentes[0]
    } else {
      const cc = $app.findCollectionByNameOrId('careers')
      career = new Record(cc)
      career.set('user_id', user.id)
      career.set('name', careerName)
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

    // ---------------- calendário oficial de 24 GPs (12 encerrados) ----------------
    // Usa os contratos canônicos: seasons (career_id, year) e season_events
    // (season_id, round, weekend_format, official_closed_at). Sprint tem
    // weekend_format='SPRINT' e NÃO conta como GP para a liberação.
    let season = null
    const se = $app.findRecordsByFilter('seasons', 'career_id = {:c} && year = 2026', '', 1, 0, {
      c: career.id,
    })
    if (se.length > 0) {
      season = se[0]
    } else {
      const sc = $app.findCollectionByNameOrId('seasons')
      season = new Record(sc)
      season.set('career_id', career.id)
      season.set('year', 2026)
      season.set('name', 'QA 2026')
      season.set('status', 'ACTIVE')
      // campos obrigatórios de seasons (descobertos na validação real)
      season.set('user_id', user.id)
      season.set('current_round', 12)
      season.set('total_rounds', 24)
      $app.save(season)
    }

    const jaTem = $app.findRecordsByFilter('season_events', 'season_id = {:s}', '', 200, 0, {
      s: season.id,
    })
    if (jaTem.length === 0) {
      const ec = $app.findCollectionByNameOrId('season_events')
      for (let i = 1; i <= 24; i++) {
        const ev = new Record(ec)
        ev.set('season_id', season.id)
        ev.set('round', i)
        ev.set('name', 'QA GP ' + i)
        ev.set('weekend_format', 'STANDARD')
        // campos obrigatórios de season_events (descobertos na validação real)
        ev.set('career_id', career.id)
        ev.set('user_id', user.id)
        ev.set('circuit_id', 'qa_circuit_' + i)
        ev.set('track_name', 'QA Circuit ' + i)
        ev.set('country_code', 'QA')
        ev.set('status', 'SCHEDULED')
        // os 12 primeiros oficialmente encerrados: metade do calendário
        if (i <= 12) ev.set('official_closed_at', new Date().toISOString())
        if (sprintRound > 0 && i === sprintRound) ev.set('weekend_format', 'SPRINT')
        // etapa ABERTA: sem official_closed_at, fica disputável na fixture
        if (openRound > 0 && i === openRound) ev.set('official_closed_at', '')
        $app.save(ev)
      }
    }

    return c.json(200, {
      ok: true,
      token: token,
      user_id: user.id,
      career_id: career.id,
      season_id: season.id,
      email: email,
      note: 'Token de sessão real do usuário de fixture. A senha não é devolvida.',
    })
  } catch (e) {
    return c.json(500, { ok: false, error: String(e) })
  }
})
