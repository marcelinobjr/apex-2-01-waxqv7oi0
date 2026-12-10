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
//   - O LAUDO COMPLETO é SEMPRE persistido em qa_selftest_runs (status PASSED ou
//     FAILED), com executed_count/passed_count NUMÉRICOS e o array completo de
//     resultados individuais por teste (id, name, executed, passed, detail).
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

  function safeNumber(v) {
    const n = Number(v)
    return isFinite(n) ? Math.floor(n) : 0
  }

  // Normaliza o array de resultados individuais da suíte para persistência.
  function normalizeResults(results) {
    const out = []
    const arr = Array.isArray(results) ? results : []
    for (let i = 0; i < arr.length; i++) {
      const r = arr[i] || {}
      out.push({
        id: String(r.id || 'TEST-' + (i + 1)),
        name: String(r.name || ''),
        executed: r.executed === true,
        passed: r.passed === true,
        detail: String(r.detail || ''),
      })
    }
    return out
  }

  // Persiste o laudo completo com contagens numéricas e resultados por teste.
  // Chamada em TODOS os desfechos (PASSED e FAILED), para que o laudo nunca se
  // perca — inclusive quando a suíte falha. Se já existe um marcador FAILED da
  // mesma suíte, ele é ATUALIZADO (evita crescimento ilimitado de registros).
  function persistReport(suite, status, jsonPayload, httpStatus, extraError, authA, authB, authC) {
    let rec = findMarker(suite)
    if (!rec || rec.getString('status') === 'PASSED') {
      rec = new Record(markerCol)
      rec.set('suite', suite)
    }
    rec.set('status', status)
    rec.set('passed_count', safeNumber(jsonPayload && jsonPayload.passedCount))
    rec.set('executed_count', safeNumber(jsonPayload && jsonPayload.executedCount))
    rec.set('detail', {
      http_status: safeNumber(httpStatus),
      all_passed: (jsonPayload && jsonPayload.allPassed) === true,
      total: safeNumber(jsonPayload && jsonPayload.total),
      error: extraError ? String(extraError) : '',
      results: normalizeResults(jsonPayload && jsonPayload.results),
    })
    rec.set('auth_a_no_token', safeNumber(authA))
    rec.set('auth_b_bad_token', safeNumber(authB))
    rec.set('auth_c_valid_token', safeNumber(authC))
    $app.save(rec)

    // Linhas diagnósticas individuais (suite = "SUITE~ID_DO_TESTE"), uma por
    // teste, para leitura direta por consulta sem depender do JSON truncado.
    try {
      const results = normalizeResults(jsonPayload && jsonPayload.results)
      for (let i = 0; i < results.length; i++) {
        const r = results[i]
        let line = findMarker(suite + '~' + r.id)
        if (!line || line.getString('status') === 'PASSED') {
          line = new Record(markerCol)
          line.set('suite', suite + '~' + r.id)
        }
        line.set('status', r.passed ? 'PASSED' : 'FAILED')
        line.set('passed_count', r.passed ? 1 : 0)
        line.set('executed_count', r.executed ? 1 : 0)
        line.set('detail', {
          http_status: safeNumber(httpStatus),
          all_passed: false,
          total: results.length,
          error: String(r.detail || '').slice(0, 120),
          results: [],
        })
        line.set('auth_a_no_token', safeNumber(authA))
        line.set('auth_b_bad_token', safeNumber(authB))
        line.set('auth_c_valid_token', safeNumber(authC))
        $app.save(line)
      }
    } catch (lineErr) {
      console.log(
        '[rd_qa_autorun] falha ao gravar linhas individuais: ' +
          (lineErr && lineErr.message ? lineErr.message : String(lineErr)),
      )
    }
    return rec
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
      persistReport(
        'GATE',
        'FAILED',
        null,
        0,
        'gate A/B != 403 (A=' + authA + ', B=' + authB + ')',
        authA,
        authB,
        0,
      )
      return
    }

    // ---- cenário C + suíte M1A (regressão, 9 testes) ----
    const m1a = callSuite('/backend/v1/qa/rd-m1a')
    console.log('[rd_qa_autorun] cenário C (token válido, M1A) status=' + m1a.status)
    if (!m1a.json) {
      console.log('[rd_qa_autorun] M1A sem JSON de resposta (status=' + m1a.status + ')')
      persistReport(
        'M1A',
        'FAILED',
        null,
        m1a.status,
        'resposta sem JSON',
        authA,
        authB,
        m1a.status,
      )
    } else {
      const m1aOk =
        m1a.status === 200 &&
        m1a.json.allPassed === true &&
        safeNumber(m1a.json.passedCount) === safeNumber(m1a.json.executedCount) &&
        safeNumber(m1a.json.executedCount) >= 9
      persistReport(
        'M1A',
        m1aOk ? 'PASSED' : 'FAILED',
        m1a.json,
        m1a.status,
        '',
        authA,
        authB,
        m1a.status,
      )
      console.log('[rd_qa_autorun] M1A resultado: ' + JSON.stringify(m1a.json).slice(0, 2048))
    }

    // ---- cenário C + suíte M1B (integridade financeira, 14 testes) ----
    const m1b = callSuite('/backend/v1/qa/rd-m1b')
    console.log('[rd_qa_autorun] cenário C (token válido, M1B) status=' + m1b.status)
    if (!m1b.json) {
      console.log('[rd_qa_autorun] M1B sem JSON de resposta (status=' + m1b.status + ')')
      persistReport(
        'M1B',
        'FAILED',
        null,
        m1b.status,
        'resposta sem JSON',
        authA,
        authB,
        m1b.status,
      )
    } else {
      const m1bOk =
        m1b.status === 200 &&
        m1b.json.allPassed === true &&
        safeNumber(m1b.json.passedCount) === safeNumber(m1b.json.executedCount) &&
        safeNumber(m1b.json.executedCount) === 14
      persistReport(
        'M1B',
        m1bOk ? 'PASSED' : 'FAILED',
        m1b.json,
        m1b.status,
        '',
        authA,
        authB,
        m1b.status,
      )
      console.log('[rd_qa_autorun] M1B resultado: ' + JSON.stringify(m1b.json).slice(0, 2048))
    }
  } catch (e) {
    console.log('[rd_qa_autorun] erro no ciclo: ' + (e && e.message ? e.message : String(e)))
    // sem marcador PASSED gravado → o próximo ciclo tenta novamente.
  }
})
