// pocketbase/hooks/rd_evidence_test.js
// SONDA DE TESTE — 27/12/2026. REMOVER depois.
//
// Duas funções, ambas restritas à carreira de QA (lista fechada), nenhuma toca a
// carreira do dono:
//
//   POST /backend/v1/qa/rd-evidence-test
//     Cria a PROVA DE ENCERRAMENTO (o cliente não pode: 403 "Only superusers"),
//     com o instante que recebe por parâmetro. Existe porque o campo
//     `season_events.official_closed_at` é reescrito pelo servidor em qualquer
//     PATCH — não dá para preparar um cenário de avanço pelo cliente.
//
//   POST /backend/v1/qa/rd-run-advance
//     Executa O MESMO laço do gatilho (rd_gp_advance_trigger.js) contra um
//     evento, para provar o avanço sem depender de o servidor reescrever o
//     encerramento na hora. É a lógica do gatilho copiada — se divergir, o teste
//     deixa de valer e o aviso fica no relatório.
routerAdd('POST', '/backend/v1/qa/rd-evidence-test', (c) => {
  const esperado = String($secrets.get('RD_EVIDENCE_TEST_TOKEN') || '').trim()
  const recebido = String(c.request.header.get('x-evidence-token') || '').trim()
  if (!esperado || !recebido || esperado !== recebido) {
    return c.json(403, { error: 'forbidden' })
  }

  const body = c.requestInfo().body || {}
  const careerId = String(body.career_id || '')
  const eventId = String(body.event_id || '')
  if (['47wyits55w4vzuf'].indexOf(careerId) < 0) {
    return c.json(403, { error: 'somente carreira de QA' })
  }

  const carreira = $app.findRecordById('careers', careerId)
  const evento = $app.findRecordById('season_events', eventId)
  const quando = String(body.official_closed_at || evento.getString('official_closed_at') || '')

  const col = $app.findCollectionByNameOrId('industrial_event_close_evidence')
  const rec = new Record(col)
  rec.set('career_id', careerId)
  rec.set('user_id', carreira.getString('user_id'))
  rec.set('season_id', String(evento.getString('season_id') || ''))
  rec.set('event_id', eventId)
  rec.set('season_year', Number(carreira.get('current_year') || 2026))
  rec.set('round', Number(evento.get('round') || 1))
  rec.set('gp_id', String(evento.get('round') || 1))
  rec.set('official_closed_at', quando)
  rec.set('evidence_source', 'QA_GP_ADVANCE_TRIGGER_TEST')
  $app.save(rec)

  return c.json(200, { ok: true, evidence_id: rec.id, official_closed_at: quando })
})

// ---------------------------------------------------------------------------
// Executa o laço do gatilho contra um evento (mesma lógica do hook de registo).
// ---------------------------------------------------------------------------
routerAdd('POST', '/backend/v1/qa/rd-run-advance', (c) => {
  const esperado = String($secrets.get('RD_EVIDENCE_TEST_TOKEN') || '').trim()
  const recebido = String(c.request.header.get('x-evidence-token') || '').trim()
  if (!esperado || !recebido || esperado !== recebido) {
    return c.json(403, { error: 'forbidden' })
  }

  const body = c.requestInfo().body || {}
  const careerId = String(body.career_id || '')
  const eventId = String(body.event_id || '')
  const instanteOverride = String(body.official_closed_at || '')
  if (['47wyits55w4vzuf'].indexOf(careerId) < 0) {
    return c.json(403, { error: 'somente carreira de QA' })
  }

  const app = $app
  const evento = app.findRecordById('season_events', eventId)
  const career = app.findRecordById('careers', careerId)
  const userId = career.getString('user_id')
  const teamId = career.getString('managed_team_id') || ''
  const seasonYear = Number(career.get('current_year') || 2026)
  const round = Number(evento.get('round') || 0)
  const closed = instanteOverride || String(evento.getString('official_closed_at') || '')
  const instanteFechamento = Date.parse(closed)
  if (!Number.isFinite(instanteFechamento)) {
    return c.json(422, { error: 'instante invalido', closed: closed })
  }

  const provas = app.findRecordsByFilter(
    'industrial_event_close_evidence',
    'event_id = {:eid}',
    '',
    1,
    0,
    { eid: eventId },
  )
  if (provas.length === 0) {
    return c.json(422, { error: 'SEM_PROVA_ENCERRAMENTO' })
  }

  const projetos = app.findRecordsByFilter('rd_projects', 'career_id = {:c}', 'created', 500, 0, {
    c: careerId,
  })

  const avancados = []
  const ignorados = []
  const recusados = []

  for (let i = 0; i < projetos.length; i++) {
    const proj = projetos[i]
    const projId = proj.id

    if (String(proj.getString('rd_engine') || '') !== 'v2') {
      ignorados.push({ projeto: projId, motivo: 'legacy' })
      continue
    }
    const statusCanon = String(proj.getString('status_canonical') || '')
    if (statusCanon !== 'RESERVED' && statusCanon !== 'RESEARCHING') {
      ignorados.push({ projeto: projId, motivo: 'status:' + statusCanon })
      continue
    }
    const restantes = Number(proj.get('rounds_remaining') || 0)
    if (restantes <= 0) {
      ignorados.push({ projeto: projId, motivo: 'sem_rodadas' })
      continue
    }
    const criado = Date.parse(String(proj.getString('created') || ''))
    if (!Number.isFinite(criado) || criado > instanteFechamento) {
      recusados.push({
        projeto: projId,
        motivo: 'criado_apos_encerramento',
        detalhe: 'criado ' + proj.getString('created') + ' > encerrado ' + closed,
      })
      continue
    }

    const processingKey =
      'RDGP_' + careerId + '_' + teamId + '_' + seasonYear + '_' + eventId + '_' + projId
    const ja = app.findRecordsByFilter(
      'rd_gp_processing_marks',
      'processing_key = {:k}',
      '',
      1,
      0,
      { k: processingKey },
    )
    if (ja.length > 0) {
      ignorados.push({ projeto: projId, motivo: 'ja_processado' })
      continue
    }

    const roundsTotal = Number(proj.get('duration_rounds') || 1)
    const consumidas = roundsTotal - restantes
    const roundParcela = consumidas + 1
    if (roundParcela > roundsTotal) {
      ignorados.push({ projeto: projId, motivo: 'todas_rodadas_consumidas' })
      continue
    }
    const totalAmount = Number(proj.get('cost') || 0)
    const base = Math.floor(totalAmount / roundsTotal)
    const installment = roundParcela === roundsTotal ? totalAmount - base * (roundsTotal - 1) : base

    let feito = null
    try {
      app.runInTransaction(function (txApp) {
        const sts = txApp.findRecordsByFilter('career_state', 'career_id = {:c}', '', 1, 0, {
          c: careerId,
        })
        if (sts.length === 0) throw new Error('sem career_state')
        const st = sts[0]
        const cash = Number(st.get('cash_balance') || 0)
        const capSpent = Number(st.get('cost_cap_spent') || 0)
        const capBudget = Number(st.get('cost_cap_budget') || 135000000)
        const resCash = Number(st.get('reserved_cash') || 0)
        const resCap = Number(st.get('reserved_cost_cap') || 0)

        if (installment > 0 && cash - resCash < installment) {
          throw new Error('caixa insuficiente para a parcela R' + roundParcela)
        }
        if (installment > 0 && capBudget - (capSpent + resCap) < installment) {
          throw new Error('teto insuficiente para a parcela R' + roundParcela)
        }

        st.set('cash_balance', cash - installment)
        st.set('cost_cap_spent', capSpent + installment)
        st.set('reserved_cash', Math.max(0, resCash - installment))
        st.set('reserved_cost_cap', Math.max(0, resCap - installment))
        txApp.save(st)

        const p = txApp.findRecordById('rd_projects', projId)
        const antes = Number(p.get('rounds_remaining') || 0)
        const depois = Math.max(0, antes - 1)
        p.set('rounds_remaining', depois)
        p.set('spent_cash', Number(p.get('spent_cash') || 0) + installment)
        p.set('spend_cap_used', Number(p.get('spend_cap_used') || 0) + installment)
        p.set(
          'progress_pct',
          roundsTotal > 0
            ? Math.min(100, Math.round(((roundsTotal - depois) / roundsTotal) * 100))
            : 0,
        )

        if (depois === 0) {
          p.set('status_canonical', 'DESIGNED')
          p.set('status', 'DESIGNED')
        } else if (String(p.getString('status_canonical')) === 'RESERVED') {
          p.set('status_canonical', 'RESEARCHING')
          p.set('status', 'IN_PROGRESS')
        }

        let hist = []
        try {
          const a = JSON.parse(String(p.get('state_history') || '[]'))
          hist = Array.isArray(a) ? a : []
        } catch (_) {
          hist = []
        }
        hist.push({
          state: depois === 0 ? 'DESIGNED' : 'RESEARCHING',
          at: new Date().toISOString(),
          note:
            'GP R' +
            round +
            ': parcela R' +
            roundParcela +
            ' de $' +
            (installment / 1000000).toFixed(2) +
            'M consumida; ' +
            depois +
            ' rodada(s) restante(s). [avanco automatico]',
        })
        p.set('state_history', hist)
        txApp.save(p)

        const consumeKey =
          'RD_CONSUME_' + careerId + '_' + projId + '_' + seasonYear + '_R' + roundParcela
        const rc = txApp.findCollectionByNameOrId('career_receipts')
        const rec = new Record(rc)
        rec.set('career_id', careerId)
        rec.set('user_id', userId)
        rec.set('action_type', 'FINANCE_CONSUME')
        rec.set('idempotency_key', consumeKey)
        rec.set('status', 'EXECUTED')
        rec.set('payload', {
          source: 'RD_V2_GP_TRIGGER',
          careerId: careerId,
          projectId: projId,
          eventId: eventId,
          seasonYear: seasonYear,
          round: roundParcela,
          installment: installment,
          executedAt: new Date().toISOString(),
        })
        txApp.save(rec)

        const mc = txApp.findCollectionByNameOrId('rd_gp_processing_marks')
        const marca = new Record(mc)
        marca.set('career_id', careerId)
        marca.set('user_id', userId)
        marca.set('season_id', String(evento.getString('season_id') || ''))
        marca.set('event_id', eventId)
        marca.set('gp_id', String(round))
        marca.set('team_id', teamId)
        marca.set('project_id', projId)
        marca.set('processing_key', processingKey)
        marca.set('engine', 'v2')
        marca.set('season_year', seasonYear)
        marca.set('round', round)
        marca.set('installment', installment)
        marca.set('rounds_before', antes)
        marca.set('rounds_after', depois)
        marca.set('official_closed_at', closed)
        marca.set('processed_at', new Date().toISOString())
        marca.set('status', 'PROCESSED')
        marca.set('evidence_source', provas[0].getString('evidence_source') || '')
        txApp.save(marca)

        feito = {
          projeto: projId,
          parcela: roundParcela,
          valor: installment,
          rounds_before: antes,
          rounds_after: depois,
          status: depois === 0 ? 'DESIGNED' : 'RESEARCHING',
        }
      })
    } catch (e) {
      recusados.push({ projeto: projId, motivo: 'transacao_falhou', detalhe: String(e) })
      continue
    }
    if (feito) avancados.push(feito)
  }

  return c.json(200, {
    ok: true,
    event_id: eventId,
    closed: closed,
    evidencia: provas[0].getString('evidence_source') || '',
    avancados: avancados,
    ignorados: ignorados,
    recusados: recusados,
  })
})
