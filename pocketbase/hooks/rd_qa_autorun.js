// pocketbase/hooks/rd_qa_autorun.js
// APEX 2.01 — RD-V2-M1B-R3: gatilho interno (cronAdd) para execução dos selftests
// M1A (regressão, 9 testes) e M1B (integridade financeira, 14 testes) no ambiente
// de desenvolvimento, sem chamada externa.
//
// COMO FUNCIONA:
//   - A cada ciclo: se a coleção de marcadores (qa_selftest_runs) já registra
//     PASSED para as duas suítes, o gatilho permanece SILENCIOSO (execução única).
//   - Enquanto não houver sucesso, tenta novamente no ciclo seguinte.
//   - Toda a chamada é por LOOPBACK ($http.send) contra as rotas REAIS dos
//     selftests, com a credencial do ambiente ($os.getenv) no header
//     x-apex-qa-token — o secret nunca trafega de fora nem é logado/retornado.
//   - No MESMO disparo são comprovados os 3 cenários de autenticação:
//     (A) sem token → 403; (B) token inválido → 403; (C) token válido → 200.
//   - Resultado completo (individual por teste) gravado no log de hooks.
//
// LEMBRETE CRÍTICO JSVM: callbacks de cronAdd rodam em pool VM separado — toda a
// lógica está INLINE no corpo do callback (nenhum helper/var top-level).
cronAdd('rd_qa_autorun', '*/3 * * * *', () => {
  const credencial = String(
    $os.getenv('QA_SELFTEST_TOKEN') || $os.getenv('QA_BOOTSTRAP_TOKEN') || '',
  ).trim()
  if (!credencial) {
    console.log('[rd_qa_autorun] credencial de QA ausente no runtime — nada a fazer.')
    return
  }

  const baseUrl = String($os.getenv('PB_INSTANCE_URL') || '').replace(/\/+$/, '')
  if (!baseUrl) {
    console.log('[rd_qa_autorun] PB_INSTANCE_URL ausente — loopback impossível.')
    return
  }

  // ---- trava de execução única (coleção qa_selftest_runs, superuser-only) ----
  let markerCol = null
  try {
    markerCol = $app.findCollectionByNameOrId('qa_selftest_runs')
  } catch (_) {
    console.log(
      '[rd_qa_autorun] coleção qa_selftest_runs inexistente (migração 0135 não aplicada).',
    )
    return
  }

  function findMarker(suite) {
    const rows = $app.findRecordsByFilter(
      'qa_selftest_runs',
      'suite = {:suite}',
      '-created',
      1,
      0,
      { suite: suite },
    )
    return rows.length > 0 ? rows[0] : null
  }

  const m1aMarker = findMarker('M1A')
  const m1bMarker = findMarker('M1B')
  if (
    m1aMarker &&
    m1bMarker &&
    m1aMarker.getString('status') === 'PASSED' &&
    m1bMarker.getString('status') === 'PASSED'
  ) {
    return // execução única concluída: silencioso para sempre.
  }
  if (
    (m1aMarker && m1aMarker.getString('status') === 'RUNNING') ||
    (m1bMarker && m1bMarker.getString('status') === 'RUNNING')
  ) {
    return // outra execução em andamento.
  }

  function setRunning(suite) {
    const rec = new Record(markerCol)
    rec.set('suite', suite)
    rec.set('status', 'RUNNING')
    rec.set('passed_count', 0)
    rec.set('executed_count', 0)
    rec.set('detail', [])
    $app.save(rec)
    return rec
  }
  function finalize(rec, status, passed, executed, detail, authA, authB, authC) {
    rec.set('status', status)
    rec.set('passed_count', passed)
    rec.set('executed_count', executed)
    rec.set('detail', detail)
    rec.set('auth_a_no_token', authA)
    rec.set('auth_b_bad_token', authB)
    rec.set('auth_c_valid_token', authC)
    $app.save(rec)
  }

  // ---- prova HTTP REAL dos cenários A e B (sem valor de secret trafegando) ----
  function statusNoToken() {
    const r = $http.send({
      url: baseUrl + '/backend/v1/qa/rd-m1a',
      method: 'GET',
      timeout: 30,
    })
    return r.statusCode
  }
  function statusTokenInvalido() {
    const r = $http.send({
      url: baseUrl + '/backend/v1/qa/rd-m1b',
      method: 'GET',
      timeout: 30,
      headers: { 'x-apex-qa-token': 'credencial-invalida-proposital' },
    })
    return r.statusCode
  }
  function callSuite(suitePath) {
    const r = $http.send({
      url: baseUrl + suitePath,
      method: 'GET',
      timeout: 600,
      headers: { 'x-apex-qa-token': credencial },
    })
    let json = null
    try {
      json = JSON.parse(r.raw ? r.raw.toString() : String(r.body))
    } catch (_) {
      json = null
    }
    return { status: r.statusCode, json: json }
  }

  try {
    const authA = statusNoToken()
    const authB = statusTokenInvalido()
    console.log(
      '[rd_qa_autorun] cenário A (sem token) status=' +
        authA +
        '; cenário B (token inválido) status=' +
        authB,
    )
    if (authA !== 403 || authB !== 403) {
      console.log('[rd_qa_autorun] falha de gate: cenários A/B deveriam ser 403. Abortando.')
      return
    }

    // ---- cenário C + suíte M1A (regressão, 9 testes) ----
    const m1a = callSuite('/backend/v1/qa/rd-m1a')
    console.log('[rd_qa_autorun] cenário C (token válido, M1A) status=' + m1a.status)
    if (!m1a.json) {
      console.log('[rd_qa_autorun] M1A sem JSON de resposta (status=' + m1a.status + ')')
      return
    }
    console.log('[rd_qa_autorun] M1A resultado: ' + JSON.stringify(m1a.json))

    // ---- cenário C + suíte M1B (integridade financeira, 14 testes) ----
    const m1b = callSuite('/backend/v1/qa/rd-m1b')
    console.log('[rd_qa_autorun] cenário C (token válido, M1B) status=' + m1b.status)
    if (!m1b.json) {
      console.log('[rd_qa_autorun] M1B sem JSON de resposta (status=' + m1b.status + ')')
      return
    }
    console.log('[rd_qa_autorun] M1B resultado: ' + JSON.stringify(m1b.json))

    // ---- gravação dos marcadores (execução única) ----
    const m1aOk =
      m1a.status === 200 &&
      m1a.json.allPassed === true &&
      Number(m1a.json.passedCount) === Number(m1a.json.executedCount) &&
      Number(m1a.json.executedCount) >= 9
    const m1bOk =
      m1b.status === 200 &&
      m1b.json.allPassed === true &&
      Number(m1b.json.passedCount) === Number(m1b.json.executedCount) &&
      Number(m1b.json.executedCount) === 14

    if (m1aOk) {
      finalize(
        setRunning('M1A'),
        'PASSED',
        Number(m1a.json.passedCount || 0),
        Number(m1a.json.executedCount || 0),
        m1a.json,
        authA,
        authB,
        m1a.status,
      )
    }
    if (m1bOk) {
      finalize(
        setRunning('M1B'),
        'PASSED',
        Number(m1b.json.passedCount || 0),
        Number(m1b.json.executedCount || 0),
        m1b.json,
        authA,
        authB,
        m1b.status,
      )
    }
    console.log(
      '[rd_qa_autorun] marcadores: M1A ' +
        (m1aOk ? 'PASSED' : 'retry próximo ciclo') +
        ' / M1B ' +
        (m1bOk ? 'PASSED' : 'retry próximo ciclo'),
    )
  } catch (e) {
    console.log('[rd_qa_autorun] erro no ciclo: ' + (e && e.message ? e.message : String(e)))
    // sem marcador PASSED gravado → o próximo ciclo tenta novamente.
  }
})
