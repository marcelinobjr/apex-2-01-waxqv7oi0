// pocketbase/hooks/rd02_qa_autorun.js
// APEX 2.01 — RD-02: gatilho interno (cronAdd) que EXECUTA a suíte de homologação
// RD01–RD08 e persiste o laudo individual em qa_selftest_runs (suite='RD02-HOMOLOG').
//
// DIFERENÇAS PARA O rd_qa_autorun (M1A/M1B):
//   - roda a suíte RD02 completa (RD01..RD08) via loopback HTTP autenticado;
//   - trava separada: consulta suite='RD02-HOMOLOG' (não interfere no M1A/M1B);
//   - a execução é PERIÓDICA enquanto houver reprovação — quando os 8 testes
//     passam, o cron fica silencioso (idempotente e sem repetição infinita);
//   - cada ciclo persiste o laudo completo (status PASSED/FAILED + results[]).
//
// LEMBRETE CRÍTICO JSVM: callbacks de cronAdd rodam em pool VM separado — toda a
// lógica está INLINE no corpo do callback (nenhuma função/var top-level compartilhada).
cronAdd('rd02_qa_autorun', '*/5 * * * *', () => {
  // ---- credencial (secreta; nunca logada, nunca retornada) ----
  const credencial = String(
    $os.getenv('QA_SELFTEST_TOKEN') || $os.getenv('QA_BOOTSTRAP_TOKEN') || '',
  ).trim()
  if (!credencial) {
    console.log('[rd02_qa_autorun] credencial de QA ausente no runtime — nada a fazer.')
    return
  }

  const baseUrl = String($os.getenv('PB_INSTANCE_URL') || '').replace(/\/+$/, '')
  if (!baseUrl) {
    console.log('[rd02_qa_autorun] PB_INSTANCE_URL ausente — loopback impossível.')
    return
  }

  // ---- trava de execução única (coleção qa_selftest_runs, superuser-only) ----
  let markerCol = null
  try {
    markerCol = $app.findCollectionByNameOrId('qa_selftest_runs')
  } catch (_) {
    console.log('[rd02_qa_autorun] coleção qa_selftest_runs inexistente (migração 0135).')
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

  function safeNumber(v) {
    const n = Number(v)
    return isFinite(n) ? Math.floor(n) : 0
  }

  const rd02Marker = findMarker('RD02-HOMOLOG')
  if (rd02Marker && rd02Marker.getString('status') === 'PASSED') {
    return // suíte RD02 já 100% verde: silencioso para sempre.
  }

  // ---- execução da suíte RD01..RD08 via loopback HTTP autenticado ----
  try {
    const res = $http.send({
      url: baseUrl + '/backend/v1/qa/rd02-homolog',
      method: 'POST',
      timeout: 600,
      headers: { 'Content-Type': 'application/json', 'x-apex-qa-token': credencial },
      body: JSON.stringify({
        tests: ['RD01', 'RD02', 'RD03', 'RD04', 'RD05', 'RD06', 'RD07', 'RD08'],
        keep_fixtures: false,
        _qa_token: credencial,
        _origin: 'RD02_QA_AUTORUN',
      }),
    })

    let json = null
    try {
      json = JSON.parse(res.raw ? res.raw.toString() : String(res.body))
    } catch (_) {
      json = null
    }

    console.log(
      '[rd02_qa_autorun] suíte RD02 HTTP ' +
        res.statusCode +
        ' passedCount=' +
        (json && json.passedCount !== undefined ? json.passedCount : '?') +
        ' executedCount=' +
        (json && json.executedCount !== undefined ? json.executedCount : '?'),
    )

    if (!json || !Array.isArray(json.results)) {
      console.log(
        '[rd02_qa_autorun] resposta sem JSON utilizável — nova tentativa no próximo ciclo.',
      )
      return
    }

    const resultados = json.results
    const executedCount = safeNumber(json.executedCount) || resultados.length
    let contagemPass = 0
    for (let i = 0; i < resultados.length; i++) {
      if (resultados[i] && resultados[i].passed === true) contagemPass++
    }
    const passedCount = safeNumber(json.passedCount) || contagemPass
    const allPassed = passedCount === executedCount && executedCount === 8

    // ---- persiste o laudo completo (status PASSED/FAILED + results[]) ----
    let rec = findMarker('RD02-HOMOLOG')
    if (!rec || rec.getString('status') === 'PASSED') {
      rec = new Record(markerCol)
      rec.set('suite', 'RD02-HOMOLOG')
    }
    rec.set('status', allPassed ? 'PASSED' : 'FAILED')
    rec.set('passed_count', passedCount)
    rec.set('executed_count', executedCount)
    rec.set('detail', {
      http_status: safeNumber(res.statusCode),
      all_passed: allPassed,
      total: resultados.length,
      error: '',
      results: resultados.map(function (r) {
        return {
          id: String(r.id || 'TEST-?'),
          name: String(r.name || ''),
          executed: r.executed === true,
          passed: r.passed === true,
          detail: String(r.detail || '').slice(0, 300),
        }
      }),
    })
    $app.save(rec)

    // ---- linhas individuais (suite='RD02-HOMOLOG~RD01', etc.) ----
    for (let j = 0; j < resultados.length; j++) {
      const r = resultados[j]
      const sufixo = String(r.id || 'TEST-' + j)
      let line = findMarker('RD02-HOMOLOG~' + sufixo)
      if (!line || line.getString('status') === 'PASSED') {
        line = new Record(markerCol)
        line.set('suite', 'RD02-HOMOLOG~' + sufixo)
      }
      line.set('status', r.passed === true ? 'PASSED' : 'FAILED')
      line.set('passed_count', r.passed === true ? 1 : 0)
      line.set('executed_count', r.executed === true ? 1 : 0)
      line.set('detail', {
        http_status: safeNumber(res.statusCode),
        all_passed: r.passed === true,
        total: resultados.length,
        error: '',
        note: String(r.detail || '').slice(0, 300),
        results: [],
      })
      $app.save(line)
    }
  } catch (e) {
    console.log('[rd02_qa_autorun] erro no ciclo: ' + (e && e.message ? e.message : String(e)))
  }
})
