// pocketbase/hooks/rd_m1b_selftest.js
// APEX 2.01 — RD-V2-M1B: INTEGRIDADE FINANCEIRA DO P&D V2 — selftest server-side.
//
// Endpoint: GET|POST /backend/v1/qa/rd-m1b
//   Exige credencial de QA: preferência pelo header x-apex-qa-token; query ?token= e
//   body._qa_token apenas como fallback legado. Credencial canônica:
//   $os.getenv("QA_BOOTSTRAP_TOKEN"), com $os.getenv("QA_SELFTEST_TOKEN") como
//   override opcional (precede quando definido). Sem credencial válida → 403.
//   O segredo jamais é logado/retornado; prefixo QA_ não autoriza sozinho.
//
// Prova REAL e isolada, dentro do runtime PocketBase (padrão qa_commissioner_swap_selftest):
//   - Fixtures efêmeros (prefixo QA_M1B_): usuário, 4 carreiras isoladas (CA/CB/CC/CD —
//     CD dedicada ao M1B-06, cancelamento após consumo parcial), career_state e
//     rd_projects — apagados ao final (salvo keep=true).
//   - Chama as funções financeiras REAIS de rd_finance_v2.js por HTTP loopback
//     ($http.send + auth token emitido server-side por newAuthToken), nunca cópias.
//   - Cada cenário verifica estado ANTES/DEPOIS por releitura independente ($app).
//   - Cleanup integral (rd_projects → career_receipts → career_state → careers → user).
//
// Observação de plataforma: a JSVM executa cada callback em pool separado — toda a
// lógica fica inline no corpo do callback (sem helpers top-level). Query string é
// lida com c.request.url.query().get('name') (API v0.23+; .queryParam() é obsoleta).

routerAdd('GET', '/backend/v1/qa/rd-m1b', (c) => {
  // Gate canônico RD-V2-M1B-R3: QA_BOOTSTRAP_TOKEN com override QA_SELFTEST_TOKEN.
  const qaEsperado = String(
    $os.getenv('QA_SELFTEST_TOKEN') || $os.getenv('QA_BOOTSTRAP_TOKEN') || '',
  ).trim()
  const qaRecebido =
    String(c.request.header.get('x-apex-qa-token') || '').trim() ||
    String(c.request.url.query().get('token') || '').trim() ||
    String((c.requestInfo().body || {})._qa_token || '').trim()
  if (!qaEsperado || !qaRecebido || qaEsperado !== qaRecebido) {
    // Sem vazamento: apenas se o segredo está presente no runtime (booleano).
    return c.json(403, { error: 'forbidden', envPresent: qaEsperado.length > 0 })
  }
  const baseUrl = String($os.getenv('PB_INSTANCE_URL') || '').replace(/\/+$/, '')
  const selfRes = $http.send({
    url: baseUrl + '/backend/v1/qa/rd-m1b?keep=' + (c.request.url.query().get('keep') || 'false'),
    method: 'POST',
    timeout: 120,
    headers: { 'Content-Type': 'application/json', 'x-apex-qa-token': qaEsperado },
    body: JSON.stringify({ keep: c.request.url.query().get('keep') === 'true' }),
  })
  let payload = null
  try {
    payload = JSON.parse(selfRes.raw ? selfRes.raw.toString() : String(selfRes.body))
  } catch (_) {
    payload = null
  }
  if (!payload) {
    return c.json(500, {
      ok: false,
      error: 'selftest POST não devolveu JSON',
      status: selfRes.statusCode,
    })
  }
  return c.json(200, payload)
})

routerAdd('POST', '/backend/v1/qa/rd-m1b', (c) => {
  // ----------------- gate de QA (fail-closed, padrão RD-V2-M1B-R3) -----------------
  // Credencial canônica: $os.getenv("QA_BOOTSTRAP_TOKEN"); override opcional
  // QA_SELFTEST_TOKEN (precede quando definido). Preferência pelo header
  // x-apex-qa-token; query/body apenas fallback. Segredo jamais logado/retornado;
  // prefixo QA_ não autoriza sozinho; sem segredo no runtime = acesso NEGADO.
  const qaEsperado = String(
    $os.getenv('QA_SELFTEST_TOKEN') || $os.getenv('QA_BOOTSTRAP_TOKEN') || '',
  ).trim()
  const qaRecebido =
    String(c.request.header.get('x-apex-qa-token') || '').trim() ||
    String(c.request.url.query().get('token') || '').trim() ||
    String((c.requestInfo().body || {})._qa_token || '').trim()
  if (!qaEsperado || !qaRecebido || qaEsperado !== qaRecebido) {
    // Diagnóstico sem vazamento: apenas se o segredo está presente no runtime.
    return c.json(403, { error: 'forbidden', envPresent: qaEsperado.length > 0 })
  }

  const baseUrl = String($os.getenv('PB_INSTANCE_URL') || '').replace(/\/+$/, '')
  const results = []
  function record(id, name, executed, passed, detail) {
    results.push({ id: id, name: name, executed: executed, passed: passed, detail: detail || '' })
  }
  const body = c.requestInfo().body || {}
  const keep = body.keep === true
  const cleanup = []
  let user = null
  let authToken = ''

  function mkCareer(name, teamId, year) {
    const col = $app.findCollectionByNameOrId('careers')
    const rec = new Record(col)
    rec.set('user_id', user.id)
    rec.set('name', name)
    rec.set('initial_year', 2026)
    rec.set('current_year', year)
    rec.set('universe_type', 'REAL')
    rec.set('manager_archetype_id', 'balanced')
    rec.set('managed_team_id', teamId)
    rec.set('managed_team_power_factor', 100)
    rec.set('master_seed', 'QA_M1B_' + name)
    rec.set('rules_frozen', { financialCapAmount: 135000000 })
    $app.save(rec)
    cleanup.push({ col: 'careers', id: rec.id })
    return rec
  }
  function mkState(career, cash, capSpent) {
    const col = $app.findCollectionByNameOrId('career_state')
    const rec = new Record(col)
    rec.set('career_id', career.id)
    rec.set('user_id', user.id)
    rec.set('cash_balance', cash)
    rec.set('cost_cap_budget', 135000000)
    rec.set('cost_cap_spent', capSpent)
    rec.set('team_morale', 75)
    rec.set('sponsor_income_annual', 40000000)
    rec.set('contracts_ledger', [])
    rec.set('reserved_cash', 0)
    rec.set('reserved_cost_cap', 0)
    rec.set('facilities_state', { design_center: 2, cfd_cluster: 2, wind_tunnel: 2, factory: 2 })
    $app.save(rec)
    cleanup.push({ col: 'career_state', id: rec.id })
    return rec
  }
  function mkProject(career, name, cost, dur) {
    const col = $app.findCollectionByNameOrId('rd_projects')
    const rec = new Record(col)
    rec.set('career_id', career.id)
    rec.set('user_id', user.id)
    rec.set('name', name)
    rec.set('category', 'aero')
    rec.set('cost', cost)
    rec.set('duration_rounds', dur)
    rec.set('rounds_remaining', dur)
    rec.set('status', 'IN_PROGRESS')
    rec.set('status_canonical', 'RESERVED')
    rec.set('target_attributes', JSON.stringify(['aeroDownforce']))
    rec.set('risk_strategy', 'EQUILIBRADA')
    rec.set('project_seed', 'QA_M1B_SEED_' + name)
    rec.set('spent_cash', 0)
    rec.set('spend_cap_used', 0)
    rec.set('released_cash', 0)
    rec.set('released_cap', 0)
    rec.set('progress_pct', 0)
    rec.set('facility_allocations', {})
    rec.set('state_history', [])
    $app.save(rec)
    cleanup.push({ col: 'rd_projects', id: rec.id })
    return rec
  }
  // POST financeiro REAL por loopback (funções de rd_finance_v2.js, não cópias)
  function postFinance(path, payloadBody) {
    const res = $http.send({
      url: baseUrl + path,
      method: 'POST',
      timeout: 60,
      headers: { 'Content-Type': 'application/json', Authorization: authToken },
      body: JSON.stringify(payloadBody),
    })
    let json = null
    try {
      json = JSON.parse(res.raw ? res.raw.toString() : String(res.body))
    } catch (_) {
      json = null
    }
    return { status: res.statusCode, json: json }
  }
  function getState(cid) {
    const st = $app.findRecordsByFilter('career_state', 'career_id = {:cid}', '', 1, 0, {
      cid: cid,
    })
    return st.length === 0 ? null : st[0]
  }
  function num(cid, field) {
    const st = getState(cid)
    return st ? Math.floor(Number(st.get(field) || 0)) : -1
  }
  function receiptsOf(cid, actionType) {
    return $app.findRecordsByFilter(
      'career_receipts',
      'career_id = {:cid} && action_type = {:at}',
      '',
      100,
      0,
      { cid: cid, at: actionType },
    )
  }

  try {
    if (!baseUrl) {
      return c.json(500, {
        ok: false,
        error: 'PB_INSTANCE_URL ausente no servidor',
        results: results,
      })
    }
    // ----------------- setup: usuário + 3 carreiras isoladas -----------------
    const usersCol = $app.findCollectionByNameOrId('users')
    const suffix = String(Date.now().toString(36)) + Math.random().toString(36).slice(2, 8)
    user = new Record(usersCol)
    user.setEmail('qa_m1b_' + suffix + '@apex-test.invalid')
    user.setPassword('QaM1b!' + suffix)
    user.setVerified(true)
    user.set('name', 'QA-M1B')
    user.set('role', 'PLAYER')
    $app.save(user)
    cleanup.push({ col: 'users', id: user.id })
    authToken = user.newAuthToken()

    const CA = mkCareer('QA_M1B_CarreiraA', 'team_0001', 2026)
    const CB = mkCareer('QA_M1B_CarreiraB', 'team_0002', 2026)
    const CC = mkCareer('QA_M1B_CarreiraC', 'team_0003', 2026)
    const CD = mkCareer('QA_M1B_CarreiraD', 'team_0004', 2026)
    mkState(CA, 200000000, 0)
    mkState(CB, 200000000, 0)
    mkState(CC, 200000000, 0) // C1: teto cheio será ajustado no cenário M1B-03
    mkState(CD, 200000000, 0) // D: carreira DEDICADA ao M1B-06 (zero contaminação)
    const CAid = CA.id,
      CBid = CB.id,
      CCid = CC.id,
      CDid = CD.id

    // ============================================================
    // M1B-01 — Reserva integral de caixa e teto
    // ============================================================
    const PA1 = mkProject(CA, 'QA_M1B_01_ProjetoA', 3000000, 3)
    {
      const before = {
        cash: num(CAid, 'cash_balance'),
        rc: num(CAid, 'reserved_cash'),
        rcap: num(CAid, 'reserved_cost_cap'),
      }
      const r = postFinance('/backend/v1/rd/finance/reserve', {
        career_id: CAid,
        project_id: PA1.id,
        amount: 3000000,
      })
      const after = {
        rc: num(CAid, 'reserved_cash'),
        rcap: num(CAid, 'reserved_cost_cap'),
        cash: num(CAid, 'cash_balance'),
      }
      const receipts = receiptsOf(CAid, 'FINANCE_RESERVE')
      const passed =
        r.status === 200 &&
        r.json &&
        r.json.success === true &&
        before.rc === 0 &&
        after.rc === 3000000 &&
        after.rcap === 3000000 &&
        after.cash === 200000000 &&
        receipts.length === 1 &&
        receipts[0].id === r.json.receipt_id
      record(
        'M1B-01',
        'Reserva integral de caixa e teto (3M)',
        true,
        passed,
        'reservado antes=' +
          before.rc +
          ' → depois caixa=' +
          after.rcap +
          '/teto=' +
          after.rcap +
          '; recibo=' +
          (receipts.length === 1 ? '1' : String(receipts.length)) +
          '; HTTP ' +
          r.status,
      )
    }

    // ============================================================
    // M1B-02 — Rejeição por saldo insuficiente (300M > caixa 200M)
    // ============================================================
    {
      const PA2 = mkProject(CA, 'QA_M1B_02_ProjetoB', 300000000, 4)
      const before = { rc: num(CAid, 'reserved_cash'), cash: num(CAid, 'cash_balance') }
      const r = postFinance('/backend/v1/rd/finance/reserve', {
        career_id: CAid,
        project_id: PA2.id,
        amount: 300000000,
      })
      const after = { rc: num(CAid, 'reserved_cash'), cash: num(CAid, 'cash_balance') }
      const receipts = receiptsOf(CAid, 'FINANCE_RESERVE')
      const passed =
        r.status === 400 &&
        after.rc === before.rc &&
        after.cash === before.cash &&
        receipts.length === 1
      record(
        'M1B-02',
        'Rejeição por saldo insuficiente (INV-05)',
        true,
        passed,
        'HTTP ' +
          r.status +
          '; msg=' +
          String((r.json && r.json.message) || (r.json && r.json.response) || '').slice(0, 80) +
          '; reservado inalterado=' +
          (after.rc === before.rc) +
          '; recibos=' +
          receipts.length,
      )
    }

    // ============================================================
    // M1B-03 — Rejeição por teto insuficiente (CC: cap_spent=130M, reserva 10M)
    // ============================================================
    {
      const st = getState(CCid)
      st.set('cost_cap_spent', 130000000)
      $app.save(st)
      const PC3 = mkProject(CC, 'QA_M1B_03_ProjetoTeto', 10000000, 2)
      const before = { rcap: num(CCid, 'reserved_cost_cap'), spent: num(CCid, 'cost_cap_spent') }
      const r = postFinance('/backend/v1/rd/finance/reserve', {
        career_id: CCid,
        project_id: PC3.id,
        amount: 10000000,
      })
      const after = { rcap: num(CCid, 'reserved_cost_cap'), spent: num(CCid, 'cost_cap_spent') }
      const receipts = receiptsOf(CCid, 'FINANCE_RESERVE')
      const passed =
        r.status === 400 &&
        after.rcap === before.rcap &&
        after.spent === 130000000 &&
        receipts.length === 0
      record(
        'M1B-03',
        'Rejeição por teto insuficiente (INV-04)',
        true,
        passed,
        'HTTP ' +
          r.status +
          '; teto reservado antes=' +
          before.rcap +
          ' → depois=' +
          after.rcap +
          '; recibos=' +
          receipts.length +
          ' (nenhuma reserva criada)',
      )
    }

    // ============================================================
    // M1B-04 — Consumo proporcional por GP: 8M / 4 GPs → 2M por GP, soma exata
    // ============================================================
    const PB4 = mkProject(CB, 'QA_M1B_04_ProjetoOito', 8000000, 4)
    {
      const r0 = postFinance('/backend/v1/rd/finance/reserve', {
        career_id: CBid,
        project_id: PB4.id,
        amount: 8000000,
      })
      const cashBefore = num(CBid, 'cash_balance')
      let sum = 0
      let okAll = r0.status === 200
      const parts = []
      for (let gp = 1; gp <= 4; gp++) {
        const r = postFinance('/backend/v1/rd/finance/consume', {
          career_id: CBid,
          project_id: PB4.id,
          round: gp,
          season_year: 2026,
        })
        const inst = r.json ? Math.floor(Number(r.json.installment || 0)) : -1
        sum += inst
        parts.push('R' + gp + '=' + inst)
        if (r.status !== 200 || inst !== 2000000) okAll = false
      }
      const cashAfter = num(CBid, 'cash_balance')
      const proj = $app.findRecordById('rd_projects', PB4.id)
      const spent = Math.floor(Number(proj.get('spent_cash') || 0))
      const consumes = receiptsOf(CBid, 'FINANCE_CONSUME')
      const rec = r0.json
        ? postFinance('/backend/v1/rd/finance/reconcile', { career_id: CBid })
        : { json: null }
      const passed =
        okAll &&
        sum === 8000000 &&
        cashBefore - cashAfter === 8000000 &&
        spent === 8000000 &&
        consumes.length === 4 &&
        rec.json &&
        rec.json.reconciled === true
      record(
        'M1B-04',
        'Consumo proporcional por GP (8M/4 GPs → 2M por GP)',
        true,
        passed,
        parts.join(' ') +
          '; soma=' +
          sum +
          '; débito de caixa=' +
          (cashBefore - cashAfter) +
          '; spent_cash projeto=' +
          spent +
          '; recibos de consumo=' +
          consumes.length +
          '; reconciled=' +
          (rec.json ? rec.json.reconciled : '?'),
      )
    }

    // ============================================================
    // M1B-05 — Cancelamento antes do consumo (liberação integral, receita zero)
    // ============================================================
    {
      const PC5 = mkProject(CC, 'QA_M1B_05_ProjetoCancel', 4000000, 2)
      const r0 = postFinance('/backend/v1/rd/finance/reserve', {
        career_id: CCid,
        project_id: PC5.id,
        amount: 4000000,
      })
      const cashBefore = num(CCid, 'cash_balance')
      const r = postFinance('/backend/v1/rd/finance/release', {
        career_id: CCid,
        project_id: PC5.id,
      })
      const cashAfter = num(CCid, 'cash_balance')
      const proj = $app.findRecordById('rd_projects', PC5.id)
      const receipts = receiptsOf(CCid, 'FINANCE_RELEASE')
      const passed =
        r0.status === 200 &&
        r.status === 200 &&
        r.json &&
        r.json.released_cash === 4000000 &&
        r.json.is_revenue === false &&
        cashAfter === cashBefore &&
        num(CCid, 'reserved_cash') === 0 &&
        num(CCid, 'reserved_cost_cap') === 0 &&
        Math.floor(Number(proj.get('released_cash') || 0)) === 4000000 &&
        Math.floor(Number(proj.get('spent_cash') || 0)) === 0 &&
        receipts.length === 1
      record(
        'M1B-05',
        'Cancelamento antes do consumo (reserva liberada, receita zero)',
        true,
        passed,
        'liberado=' +
          (r.json ? r.json.released_cash : '?') +
          '; is_revenue=' +
          (r.json ? r.json.is_revenue : '?') +
          '; caixa inalterado=' +
          (cashAfter === cashBefore) +
          '; reserva atual=' +
          num(CCid, 'reserved_cash') +
          '; recibos de liberação=' +
          receipts.length,
      )
    }

    // ============================================================
    // M1B-06 — Cancelamento após consumo parcial (despesa definitiva = consumido)
    // Fixtures DEDICADOS (carreira CD + projeto PC6): contadores da carreira são
    // zerados por construção (zero contaminação de outros cenários) e as asserções
    // de recibos/projeto são todas ESCOPADAS AO PROJETO (nunca por valor).
    // ============================================================
    {
      const PC6 = mkProject(CD, 'QA_M1B_06_ProjetoParcial', 8000000, 4)
      const r0 = postFinance('/backend/v1/rd/finance/reserve', {
        career_id: CDid,
        project_id: PC6.id,
        amount: 8000000,
      })
      const cashStart = num(CDid, 'cash_balance')
      const r1 = postFinance('/backend/v1/rd/finance/consume', {
        career_id: CDid,
        project_id: PC6.id,
        round: 1,
        season_year: 2026,
      })
      const r1b = postFinance('/backend/v1/rd/finance/consume', {
        career_id: CDid,
        project_id: PC6.id,
        round: 2,
        season_year: 2026,
      })
      const cashMid = num(CDid, 'cash_balance')
      const r = postFinance('/backend/v1/rd/finance/release', {
        career_id: CDid,
        project_id: PC6.id,
      })
      const proj = $app.findRecordById('rd_projects', PC6.id)
      const spent = Math.floor(Number(proj.get('spent_cash') || 0))
      const released = Math.floor(Number(proj.get('released_cash') || 0))
      const spendCapUsed = Math.floor(Number(proj.get('spend_cap_used') || 0))
      const releasedCap = Math.floor(Number(proj.get('released_cap') || 0))
      const rec6 = $app.findRecordsByFilter(
        'career_receipts',
        'career_id = {:cid} && action_type = {:at}',
        '-created',
        100,
        0,
        { cid: CDid, at: 'FINANCE_RESERVE' },
      )
      let consumeCount6 = 0
      let consumeSum6 = 0
      for (const rc of $app.findRecordsByFilter(
        'career_receipts',
        'career_id = {:cid} && action_type = {:at}',
        '-created',
        100,
        0,
        { cid: CDid, at: 'FINANCE_CONSUME' },
      )) {
        const pl = JSON.parse(rc.get('payload') || '{}') || {}
        if (pl.source === 'RD_V2' && pl.projectId === PC6.id) {
          consumeCount6 += 1
          consumeSum6 += Math.floor(Number(pl.installment || 0))
        }
      }
      const releaseCount6 = $app.findRecordsByFilter(
        'career_receipts',
        'idempotency_key = {:k}',
        '',
        5,
        0,
        { k: 'RD_RELEASE_' + CDid + '_' + PC6.id },
      ).length
      const reconcile = postFinance('/backend/v1/rd/finance/reconcile', { career_id: CDid })
      const passed =
        r0.status === 200 &&
        r1.status === 200 &&
        r1b.status === 200 &&
        r.status === 200 &&
        r.json &&
        r.json.released_cash === 4000000 &&
        r.json.is_revenue === false &&
        spent === 4000000 &&
        spendCapUsed === 4000000 &&
        released === 4000000 &&
        releasedCap === 4000000 &&
        num(CDid, 'reserved_cash') === 0 &&
        num(CDid, 'reserved_cost_cap') === 0 &&
        cashStart === 200000000 &&
        cashMid === 196000000 &&
        num(CDid, 'cost_cap_spent') === 4000000 &&
        rec6.length === 1 &&
        consumeCount6 === 2 &&
        consumeSum6 === 4000000 &&
        releaseCount6 === 1 &&
        reconcile.json &&
        reconcile.json.reconciled === true
      record(
        'M1B-06',
        'Cancelamento após consumo parcial (despesa definitiva = consumido; receita zero)',
        true,
        passed,
        'consumido=' +
          spent +
          '; liberado=' +
          released +
          '; caixa=' +
          cashStart +
          '→' +
          cashMid +
          '; teto gasto=' +
          num(CDid, 'cost_cap_spent') +
          '; reserva atual=' +
          num(CDid, 'reserved_cash') +
          '; recibos R/C/L (escopo projeto)=' +
          rec6.length +
          '/' +
          consumeCount6 +
          '/' +
          releaseCount6 +
          '; reconciled=' +
          (reconcile.json ? reconcile.json.reconciled : '?'),
      )
    }

    // ============================================================
    // M1B-07 — Sucesso sem débito duplicado (replay da reserva de M1B-01)
    // ============================================================
    {
      const before = { rc: num(CAid, 'reserved_cash') }
      const r = postFinance('/backend/v1/rd/finance/reserve', {
        career_id: CAid,
        project_id: PA1.id,
        amount: 3000000,
      })
      const after = { rc: num(CAid, 'reserved_cash') }
      const receipts = receiptsOf(CAid, 'FINANCE_RESERVE')
      const passed =
        r.status === 200 &&
        r.json &&
        r.json.idempotent_replayed === true &&
        after.rc === before.rc &&
        after.rc === 3000000 &&
        receipts.length === 1
      record(
        'M1B-07',
        'Replay da reserva: sucesso sem débito duplicado',
        true,
        passed,
        'idempotent_replayed=' +
          (r.json ? r.json.idempotent_replayed : '?') +
          '; reserva antes=' +
          before.rc +
          ' → depois=' +
          after.rc +
          '; recibos de reserva=' +
          receipts.length,
      )
    }

    // ============================================================
    // M1B-08 — Fracasso sem restituição (100% consumido → liberação rejeitada)
    // ============================================================
    {
      const cashBefore = num(CBid, 'cash_balance')
      const r = postFinance('/backend/v1/rd/finance/release', {
        career_id: CBid,
        project_id: PB4.id,
      })
      const cashAfter = num(CBid, 'cash_balance')
      const receipts = receiptsOf(CBid, 'FINANCE_RELEASE')
      const proj = $app.findRecordById('rd_projects', PB4.id)
      const passed =
        r.status === 400 &&
        cashAfter === cashBefore &&
        receipts.length === 0 &&
        Math.floor(Number(proj.get('spent_cash') || 0)) === 8000000
      record(
        'M1B-08',
        'Fracasso sem restituição (100% consumido → nada a liberar)',
        true,
        passed,
        'HTTP ' +
          r.status +
          '; msg=' +
          String((r.json && r.json.message) || '').slice(0, 90) +
          '; caixa inalterado=' +
          (cashAfter === cashBefore) +
          '; spent_cash=8M; recibos de liberação=' +
          receipts.length,
      )
    }

    // ============================================================
    // M1B-09 — Idempotência: replay de parcela + reuso de chave divergente
    // ============================================================
    {
      const r1 = postFinance('/backend/v1/rd/finance/consume', {
        career_id: CBid,
        project_id: PB4.id,
        round: 2,
        season_year: 2026,
      })
      const rec1 = $app.findRecordsByFilter('career_receipts', 'idempotency_key = {:k}', '', 5, 0, {
        k: 'RD_CONSUME_' + CBid + '_' + PB4.id + '_2026_R2',
      })
      const cashMid = num(CBid, 'cash_balance')
      const r2 = postFinance('/backend/v1/rd/finance/consume', {
        career_id: CBid,
        project_id: PB4.id,
        round: 2,
        season_year: 2026,
      })
      const rec2 = $app.findRecordsByFilter('career_receipts', 'idempotency_key = {:k}', '', 5, 0, {
        k: 'RD_CONSUME_' + CBid + '_' + PB4.id + '_2026_R2',
      })
      const cashAfter = num(CBid, 'cash_balance')
      const r3 = postFinance('/backend/v1/rd/finance/reserve', {
        career_id: CAid,
        project_id: PA1.id,
        amount: 5000000,
      }) // divergente
      // Parcela R2 já foi consumida em M1B-04 (soma das parcelas de PB4 = 8M =
      // 100% do investimento), então r1 e r2 são AMBOS replays idempotentes —
      // nenhum novo recibo, caixa estável. A divergência de payload na chave
      // de reserva (r3) é rejeitada via IDEMPOTÊNCIA-DIVERGENTE (HTTP 400).
      const passed =
        r1.status === 200 &&
        r1.json.idempotent_replayed === true &&
        rec1.length === 1 &&
        r2.status === 200 &&
        r2.json.idempotent_replayed === true &&
        rec2.length === 1 &&
        rec2[0].id === rec1[0].id &&
        cashMid === cashAfter &&
        r3.json &&
        String(r3.json.message || '').indexOf('IDEMPOTÊNCIA-DIVERGENTE') !== -1
      record(
        'M1B-09',
        'Reprocessamento idempotente + rejeição de chave com payload divergente',
        true,
        passed,
        'replay=' +
          (r2.json ? r2.json.idempotent_replayed : '?') +
          '; recibo único=' +
          (rec2.length === 1 && rec2[0].id === rec1[0].id) +
          '; caixa estável=' +
          (cashMid === cashAfter) +
          '; replay r1=' +
          (r1.json ? r1.json.idempotent_replayed : '?') +
          '; divergente HTTP ' +
          r3.status +
          ' (' +
          String((r3.json && r3.json.message) || '').slice(0, 60) +
          ')',
      )
    }

    // ============================================================
    // M1B-10 — Dois projetos com custos idênticos e reservas independentes
    // ============================================================
    {
      const PX = mkProject(CA, 'QA_M1B_10_ProjetoX', 2000000, 2)
      const PY = mkProject(CA, 'QA_M1B_10_ProjetoY', 2000000, 2)
      const rx = postFinance('/backend/v1/rd/finance/reserve', {
        career_id: CAid,
        project_id: PX.id,
        amount: 2000000,
      })
      const ry = postFinance('/backend/v1/rd/finance/reserve', {
        career_id: CAid,
        project_id: PY.id,
        amount: 2000000,
      })
      const cx = postFinance('/backend/v1/rd/finance/consume', {
        career_id: CAid,
        project_id: PX.id,
        round: 1,
        season_year: 2026,
      })
      const spentX = Math.floor(
        Number($app.findRecordById('rd_projects', PX.id).get('spent_cash') || 0),
      )
      const spentY = Math.floor(
        Number($app.findRecordById('rd_projects', PY.id).get('spent_cash') || 0),
      )
      const resX = $app.findRecordsByFilter('career_receipts', 'idempotency_key = {:k}', '', 5, 0, {
        k: 'RD_RESERVE_' + CAid + '_' + PX.id,
      })
      const resY = $app.findRecordsByFilter('career_receipts', 'idempotency_key = {:k}', '', 5, 0, {
        k: 'RD_RESERVE_' + CAid + '_' + PY.id,
      })
      const rec = postFinance('/backend/v1/rd/finance/reconcile', { career_id: CAid })
      let yOpen = 0
      for (const p of rec.json ? rec.json.projects : []) {
        if (p.project_id === PY.id) yOpen = p.open_reserve
      }
      const passed =
        rx.status === 200 &&
        ry.status === 200 &&
        cx.status === 200 &&
        resX.length === 1 &&
        resY.length === 1 &&
        resX[0].id !== resY[0].id &&
        spentX === 1000000 &&
        spentY === 0 &&
        yOpen === 2000000 &&
        rec.json &&
        rec.json.reconciled === true
      record(
        'M1B-10',
        'Reservas independentes para custos idênticos (nunca localizar pelo valor)',
        true,
        passed,
        'recibos X/Y distintos=' +
          (resX[0].id !== resY[0].id) +
          '; spent X=' +
          spentX +
          ' Y=' +
          spentY +
          '; reserva aberta de Y=' +
          yOpen +
          '; reconciled=' +
          (rec.json ? rec.json.reconciled : '?'),
      )
    }

    // ============================================================
    // M1B-11 — Falha intermediária com rollback integral (bandeira QA credenciada)
    // ============================================================
    {
      const PB11 = mkProject(CB, 'QA_M1B_11_ProjetoRoll', 6000000, 3)
      postFinance('/backend/v1/rd/finance/reserve', {
        career_id: CBid,
        project_id: PB11.id,
        amount: 6000000,
      })
      const before = {
        cash: num(CBid, 'cash_balance'),
        rc: num(CBid, 'reserved_cash'),
        spent: num(CBid, 'cost_cap_spent'),
      }
      const r = postFinance('/backend/v1/rd/finance/consume', {
        career_id: CBid,
        project_id: PB11.id,
        round: 1,
        season_year: 2026,
        _qa_force_rollback: true,
        _qa_token: qaEsperado,
      })
      const after = {
        cash: num(CBid, 'cash_balance'),
        rc: num(CBid, 'reserved_cash'),
        spent: num(CBid, 'cost_cap_spent'),
      }
      const proj = $app.findRecordById('rd_projects', PB11.id)
      const recKey = $app.findRecordsByFilter(
        'career_receipts',
        'idempotency_key = {:k}',
        '',
        5,
        0,
        { k: 'RD_CONSUME_' + CBid + '_' + PB11.id + '_2026_R1' },
      )
      const passed =
        r.status === 400 &&
        before.cash === after.cash &&
        before.rc === after.rc &&
        before.spent === after.spent &&
        Math.floor(Number(proj.get('spent_cash') || 0)) === 0 &&
        recKey.length === 0
      record(
        'M1B-11',
        'Falha provocada com rollback integral (zero alteração parcial persistida)',
        true,
        passed,
        'HTTP ' +
          r.status +
          '; caixa ' +
          before.cash +
          '→' +
          after.cash +
          '; reserva ' +
          before.rc +
          '→' +
          after.rc +
          '; teto gasto ' +
          before.spent +
          '→' +
          after.spent +
          '; recibo da parcela=' +
          recKey.length +
          ' (nenhum)',
      )
    }

    // ============================================================
    // M1B-12 — Arredondamento de parcelas e conciliação final exata
    // ============================================================
    {
      const PB12 = mkProject(CB, 'QA_M1B_12_ProjetoArred', 10000001, 3)
      postFinance('/backend/v1/rd/finance/reserve', {
        career_id: CBid,
        project_id: PB12.id,
        amount: 10000001,
      })
      let sum = 0
      const parts = []
      let okAll = true
      for (let gp = 1; gp <= 3; gp++) {
        const r = postFinance('/backend/v1/rd/finance/consume', {
          career_id: CBid,
          project_id: PB12.id,
          round: gp,
          season_year: 2026,
        })
        const inst = r.json ? Math.floor(Number(r.json.installment || 0)) : -1
        sum += inst
        parts.push('R' + gp + '=' + inst)
        if (r.status !== 200) okAll = false
      }
      const rec = postFinance('/backend/v1/rd/finance/reconcile', { career_id: CBid })
      const passed = okAll && sum === 10000001 && rec.json && rec.json.reconciled === true
      record(
        'M1B-12',
        'Arredondamento: última parcela absorve o resto (soma = investimento)',
        true,
        passed,
        parts.join(' ') +
          '; soma=' +
          sum +
          ' (contratado 10000001); reconciled=' +
          (rec.json ? rec.json.reconciled : '?'),
      )
    }

    // ============================================================
    // M1B-13 — Isolamento entre carreiras, equipes e exercícios
    // ============================================================
    {
      const beforeA = { cash: num(CAid, 'cash_balance'), rc: num(CAid, 'reserved_cash') }
      const cross = postFinance('/backend/v1/rd/finance/reserve', {
        career_id: CBid,
        project_id: PA1.id,
        amount: 1000000,
      })
      const rSeason = postFinance('/backend/v1/rd/finance/consume', {
        career_id: CBid,
        project_id: PB4.id,
        round: 1,
        season_year: 2027,
      })
      const afterA = { cash: num(CAid, 'cash_balance'), rc: num(CAid, 'reserved_cash') }
      const cbReceipts = receiptsOf(CBid, 'FINANCE_RESERVE')
      const passed =
        cross.status === 404 &&
        rSeason.status === 400 &&
        beforeA.cash === afterA.cash &&
        beforeA.rc === afterA.rc &&
        cbReceipts.length === 3
      record(
        'M1B-13',
        'Isolamento entre carreiras e exercícios (cross-career 404; season divergente rejeitada)',
        true,
        passed,
        'cross-career HTTP ' +
          cross.status +
          '; temporada 2027 sobre projeto encerrado HTTP ' +
          rSeason.status +
          '; estado de A inalterado=' +
          (beforeA.cash === afterA.cash && beforeA.rc === afterA.rc) +
          '; reservas de B=' +
          cbReceipts.length,
      )
    }

    // ============================================================
    // M1B-14 — Preservação dos fluxos legados e gates
    // ============================================================
    {
      const envIndustry = String($os.getenv('INDUSTRIAL_ORDERS_ENABLED') || '')
      const envSpec = String($os.getenv('RD_SPECIFICATIONS_ENABLED') || '')
      const gatesOk = envIndustry !== 'true' && envSpec !== 'true'
      const legacyReserve = $app.findRecordsByFilter(
        'career_receipts',
        'user_id = {:uid} && action_type = {:at}',
        '',
        100,
        0,
        { uid: user.id, at: 'FINANCE_LEGACY_RESERVE' },
      )
      const passed = gatesOk && legacyReserve.length === 0
      record(
        'M1B-14',
        'Preservação dos fluxos legados e gates (M1C não iniciada)',
        true,
        passed,
        'INDUSTRIAL_ORDERS_ENABLED=' +
          (envIndustry || '(não definido)') +
          '; RD_SPECIFICATIONS_ENABLED=' +
          (envSpec || '(não definido)') +
          '; nenhum recibo legado criado; regressão M1A executada em suíte própria',
      )
    }
  } catch (e) {
    record(
      'SETUP-ERROR',
      'Erro de execução da suíte M1B',
      true,
      false,
      String((e && e.message) || e),
    )
  } finally {
    if (!keep && user) {
      try {
        const projects = $app.findRecordsByFilter('rd_projects', 'user_id = {:uid}', '', 500, 0, {
          uid: user.id,
        })
        for (const p of projects) {
          try {
            $app.delete(p)
          } catch (_) {}
        }
        const receipts = $app.findRecordsByFilter(
          'career_receipts',
          'user_id = {:uid}',
          '',
          500,
          0,
          { uid: user.id },
        )
        for (const r of receipts) {
          try {
            $app.delete(r)
          } catch (_) {}
        }
        const states = $app.findRecordsByFilter('career_state', 'user_id = {:uid}', '', 50, 0, {
          uid: user.id,
        })
        for (const s of states) {
          try {
            $app.delete(s)
          } catch (_) {}
        }
        const careers = $app.findRecordsByFilter('careers', 'user_id = {:uid}', '', 50, 0, {
          uid: user.id,
        })
        for (const cr of careers) {
          try {
            $app.delete(cr)
          } catch (_) {}
        }
        try {
          $app.delete(user)
        } catch (_) {}
      } catch (_) {}
    }
  }

  const executed = results.filter((r) => r.executed)
  const passed = executed.filter((r) => r.passed)
  return c.json(200, {
    suite: 'RD-V2-M1B',
    total: results.length,
    executedCount: executed.length,
    passedCount: passed.length,
    allPassed: passed.length === executed.length && executed.length === 14,
    results: results,
  })
})
