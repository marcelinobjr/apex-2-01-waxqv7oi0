// pocketbase/hooks/rd_qa_ref_scan.js
// APEX 2.01 — diagnóstico de resíduo (SOMENTE LEITURA).
//
// POST /backend/v1/qa/rd-ref-scan   { career_id? }
//
// Responde: quais registros AINDA existem para esta carreira, e — para cada
// especificação — o conteúdo REAL de `origin_history`, decodificado, porque é
// ele que a ESPEC-GUARD-02 exige como prova de fixture.

routerAdd('POST', '/backend/v1/qa/rd-ref-scan', (c) => {
  const qaEsperado = String(
    $os.getenv('QA_SELFTEST_TOKEN') || $os.getenv('QA_BOOTSTRAP_TOKEN') || '',
  ).trim()
  const qaRecebido = String(c.request.header.get('x-apex-qa-token') || '').trim()
  if (!qaEsperado || !qaRecebido || qaEsperado !== qaRecebido) {
    return c.json(403, { error: 'forbidden' })
  }
  const body = c.requestInfo().body || {}
  const cid = String(body.career_id || '').trim()

  function textoDeJson(bruto, padrao) {
    if (bruto === null || bruto === undefined) return padrao
    if (typeof bruto === 'string') return bruto
    if (Array.isArray(bruto) && bruto.length > 0) {
      let ehBytes = true
      for (let i = 0; i < bruto.length; i++) {
        const n = Number(bruto[i])
        if (!(n >= 0 && n <= 255)) {
          ehBytes = false
          break
        }
      }
      if (ehBytes) {
        let dec = ''
        for (let i = 0; i < bruto.length; i++) dec += String.fromCharCode(Number(bruto[i]))
        return dec
      }
      return JSON.stringify(bruto)
    }
    return JSON.stringify(bruto)
  }

  const COLEÇOES_CARREIRA = [
    'component_specifications',
    'industrial_orders',
    'industrial_cycle_receipts',
    'industrial_cycle_capacity_logs',
    'industrial_activation_marks',
    'industrial_event_close_evidence',
    'industrial_recovery_attempts',
    'car_components',
    'career_receipts',
    'rd_specification_compliance',
    'rd_regulation_applications',
    'rd_annual_gp_marks',
    'rd_annual_projects',
    'rd_projects',
    'facility_projects',
    'team_technical_state',
    'driver_contracts',
    'driver_negotiations',
    'driver_career_records',
    'academy_contracts',
    'season_events',
    'seasons',
    'career_state',
    'careers',
    'user_play_sessions',
    'rd_gp_processing_marks',
  ]

  const restantes = []
  if (cid) {
    for (let i = 0; i < COLEÇOES_CARREIRA.length; i++) {
      const nome = COLEÇOES_CARREIRA[i]
      let n = -1
      try {
        n = $app.findRecordsByFilter(nome, 'career_id = {:v}', '', 500, 0, { v: cid }).length
      } catch (_) {
        try {
          n = $app.findRecordsByFilter(nome, 'id = {:v}', '', 500, 0, { v: cid }).length
        } catch (_) {
          n = -1
        }
      }
      if (n > 0) restantes.push({ colecao: nome, registros: n })
    }
  }

  // specs: conteúdo REAL de origin_history (a prova que a guarda exige)
  const specs = []
  if (cid) {
    try {
      const ss = $app.findRecordsByFilter(
        'component_specifications',
        'career_id = {:v}',
        '',
        50,
        0,
        { v: cid },
      )
      for (let i = 0; i < ss.length; i++) {
        let bruto = null
        try {
          bruto = ss[i].get('origin_history')
        } catch (_) {}
        const texto = textoDeJson(bruto, '')
        specs.push({
          id: ss[i].id,
          specification_id: String(ss[i].getString('specification_id') || ''),
          release_state: String(ss[i].getString('release_state') || ''),
          origin_history_texto: String(texto).slice(0, 240),
          temMarcador: String(texto).indexOf('QA_FIXTURE') >= 0,
        })
      }
    } catch (e) {
      specs.push({ erro: String(e).slice(0, 140) })
    }
  }

  // carreira: o que ainda a referencia
  return c.json(200, {
    ok: true,
    career_id: cid,
    registrosRestantesPorColecao: restantes,
    specsDestaCarreira: specs,
  })
})
