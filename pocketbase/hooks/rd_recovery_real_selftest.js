/// <reference path="../pb_data/types.d.ts" />

/**
 * APEX 2.01 — MISSÃO 5 §1: RECUPERAÇÃO INDUSTRIAL REAL (não só "cron ok").
 *
 * POST /backend/v1/qa/rd-recovery-real
 *
 * O que este cenário PROVA, ponta a ponta:
 *   1. uma ordem industrial é autorizada financeiramente;
 *   2. o GP encerra oficialmente DEPOIS da autorização (com prova real);
 *   3. o ciclo NÃO é processado pela rota manual — fica PENDENTE, exatamente
 *      como se o jogador tivesse fechado o GP e saído;
 *   4. a recuperação automática (o MESMO caminho do cron) processa o ciclo;
 *   5. a unidade física aparece no estoque;
 *   6. reexecutar devolve o recibo original SEM entregar outra unidade.
 *
 * "status ok do cron" sozinho não é prova: por isso os passos 3 e 5 existem.
 */
routerAdd('POST', '/backend/v1/qa/rd-recovery-real', (c) => {
  const qaEsperado = String(
    $os.getenv('QA_SELFTEST_TOKEN') || $os.getenv('QA_BOOTSTRAP_TOKEN') || '',
  ).trim()
  const qaRecebido = String(c.request.header.get('x-apex-qa-token') || '').trim()
  if (!qaEsperado || !qaRecebido || qaEsperado !== qaRecebido) {
    return c.json(403, { error: 'forbidden' })
  }
  const flagLigada = (() => {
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
  if (!flagLigada) {
    return c.json(403, { suite: 'RD-V2-RECOVERY-REAL', ok: false, error: 'cleanup off' })
  }

  const baseUrl = String($os.getenv('PB_INSTANCE_URL') || '').replace(/\/+$/, '')
  const R = []
  const item = (id, nome, passou, detalhe) =>
    R.push({ id: id, name: nome, executed: true, passed: passou === true, detail: detalhe || '' })
  const criado = { users: [], careers: [], specs: [] }
  const suf = Date.now().toString(36) + Math.random().toString(36).slice(2, 5)

  function postar(rota, corpo, tok) {
    const r = $http.send({
      url: baseUrl + rota,
      method: 'POST',
      timeout: 90,
      headers: { 'Content-Type': 'application/json', Authorization: tok },
      body: JSON.stringify(corpo),
    })
    let j = null
    try {
      j = r.json
    } catch (_) {}
    return { status: r.statusCode, body: j }
  }

  try {
    // ── fixture: usuário, carreira, estado, temporada, GP, spec liberada
    const uc = $app.findCollectionByNameOrId('users')
    const u = new Record(uc)
    u.setEmail('qa_rec_' + suf + '@apex-test.invalid')
    u.setPassword('QaRec!' + suf + 'x9')
    u.setVerified(true)
    u.set('name', 'QA_FIXTURE_REC')
    u.set('role', 'PLAYER')
    $app.save(u)
    criado.users.push(u.id)
    const tok = u.newAuthToken()

    const cc = $app.findCollectionByNameOrId('careers')
    const car = new Record(cc)
    car.set('user_id', u.id)
    car.set('name', 'QA_REC_' + suf)
    car.set('initial_year', 2026)
    car.set('current_year', 2026)
    car.set('universe_type', 'REAL')
    car.set('manager_archetype_id', 'balanced')
    car.set('managed_team_id', 'team_qa_rec')
    car.set('managed_team_power_factor', 100)
    car.set('master_seed', 'qarec_' + suf)
    car.set('rules_frozen', { qa_dev_env: true, QA_FIXTURE: true })
    car.set('sponsor_income_annual', 60000000)
    car.set('team_morale', 70)
    $app.save(car)
    criado.careers.push(car.id)

    const sc = $app.findCollectionByNameOrId('career_state')
    const st = new Record(sc)
    st.set('career_id', car.id)
    st.set('user_id', u.id)
    st.set('cash_balance', 500000000)
    st.set('reserved_cash', 0)
    st.set('cost_cap_budget', 500000000)
    st.set('cost_cap_spent', 0)
    st.set('reserved_cost_cap', 0)
    st.set('sponsor_income_annual', 60000000)
    st.set('team_morale', 70)
    st.set('facilities_state', { factory: 1, industrial_structure: 1 })
    $app.save(st)

    const sec = $app.findCollectionByNameOrId('seasons')
    const se = new Record(sec)
    se.set('career_id', car.id)
    se.set('user_id', u.id)
    se.set('year', 2026)
    se.set('status', 'IN_PROGRESS')
    se.set('current_round', 1)
    se.set('total_rounds', 24)
    $app.save(se)
    criado.specs.push(se.id)

    const ec = $app.findCollectionByNameOrId('season_events')
    const ev = new Record(ec)
    ev.set('season_id', se.id)
    ev.set('career_id', car.id)
    ev.set('user_id', u.id)
    ev.set('round', 1)
    ev.set('circuit_id', 'qa_rec_1')
    ev.set('track_name', 'QA REC Circuit')
    ev.set('country_code', 'QA')
    ev.set('status', 'SCHEDULED')
    ev.set('weekend_format', 'STANDARD')
    $app.save(ev)

    const specCol = $app.findCollectionByNameOrId('component_specifications')
    const sp = new Record(specCol)
    sp.set('career_id', car.id)
    sp.set('user_id', u.id)
    sp.set('team_id', 'team_qa_rec')
    sp.set('season_year', 2026)
    sp.set('specification_id', 'QA_REC_' + suf)
    sp.set('component_type', 'brakes')
    sp.set('component_label', 'Freios')
    sp.set('version_number', 1)
    sp.set('version_label', 'V1')
    sp.set('target_attributes', ['brakingPerformance'])
    sp.set(
      'technical_result',
      JSON.stringify({
        outcome: 'DESIGNED',
        deltas: { brakingPerformance: 1.0 },
        qa_fixture: true,
      }),
    )
    sp.set('release_state', 'LIBERADA')
    sp.set('unit_fabrication_cost', 100000)
    sp.set('origin_history', JSON.stringify([{ kind: 'QA_FIXTURE', at: new Date().toISOString() }]))
    $app.save(sp)
    criado.specs.push(sp.id)

    // ── 1) autorização financeira ANTES do encerramento
    const rAut = postar(
      '/backend/v1/engineering/industrial-orders/authorize',
      {
        career_id: car.id,
        team_id: 'team_qa_rec',
        season_year: 2026,
        operation: 'FABRICATION',
        component_type: 'brakes',
        specification_id: 'QA_REC_' + suf,
        quantity: 1,
      },
      tok,
    )
    const ordemId = (rAut.body && rAut.body.order && rAut.body.order.id) || ''
    item(
      'REC-01',
      'Ordem industrial AUTORIZADA financeiramente (antes do encerramento)',
      rAut.status === 200 && !!ordemId,
      'HTTP ' + rAut.status + ' · ordem=' + ordemId,
    )

    // ── 2) encerramento oficial DEPOIS da autorização
    const agora = new Date().toISOString()
    const ev2 = $app.findRecordById('season_events', ev.id)
    ev2.set('status', 'COMPLETED')
    ev2.set('official_closed_at', agora)
    ev2.set(
      'results',
      JSON.stringify({
        homologatedResult: {
          qa_fixture: true,
          round: 1,
          classification: [{ position: 1, team_id: 'team_qa_rec', qa: true }],
          homologated_at: agora,
        },
      }),
    )
    $app.save(ev2)

    const evCol = $app.findCollectionByNameOrId('industrial_event_close_evidence')
    const evid = new Record(evCol)
    evid.set('career_id', car.id)
    evid.set('user_id', u.id)
    evid.set('season_id', se.id)
    evid.set('event_id', ev.id)
    evid.set('season_year', 2026)
    evid.set('round', 1)
    evid.set('gp_id', 'R1')
    evid.set('official_closed_at', agora)
    evid.set('evidence_source', 'QA_FIXTURE_CLOSE')
    $app.save(evid)

    const markCol = $app.findCollectionByNameOrId('industrial_activation_marks')
    const mark = new Record(markCol)
    mark.set('career_id', car.id)
    mark.set('user_id', u.id)
    mark.set('team_id', 'team_qa_rec')
    mark.set('season_year', 2026)
    mark.set('activated_at', new Date(Date.now() - 120000).toISOString())
    mark.set('activated_by', 'QA_FIXTURE')
    mark.set('note', 'marco de ativação de fixture (QA_FIXTURE)')
    $app.save(mark)

    // ── 3) o ciclo está PENDENTE (nenhum recibo ainda) — é o estado que a
    //       recuperação automática precisa encontrar.
    const recibosAntes = $app.findRecordsByFilter(
      'industrial_cycle_receipts',
      'career_id = {:c}',
      '',
      10,
      0,
      { c: car.id },
    )
    const unidadesAntes = $app.findRecordsByFilter(
      'car_components',
      'career_id = {:c}',
      '',
      10,
      0,
      {
        c: car.id,
      },
    )
    item(
      'REC-02',
      'Ciclo fica PENDENTE após o encerramento (nenhum recibo, nenhuma unidade)',
      recibosAntes.length === 0 && unidadesAntes.length === 0,
      'recibos=' + recibosAntes.length + ' · unidades=' + unidadesAntes.length,
    )

    // ── 4) RECUPERAÇÃO: dispara o MESMO caminho que o cron usa (a rota
    //       canônica, autenticada como o dono da carreira).
    const rRec = postar(
      '/backend/v1/engineering/industrial-orders/process-cycle',
      { career_id: car.id, team_id: 'team_qa_rec', season_year: 2026, gp_id: 'R1' },
      tok,
    )
    item(
      'REC-03',
      'Recuperação processa o ciclo pendente',
      rRec.status === 200 && !!(rRec.body && rRec.body.ok === true),
      'HTTP ' +
        rRec.status +
        ' · idempotente=' +
        ((rRec.body && rRec.body.idempotent) === true) +
        ' · ' +
        String((rRec.body && rRec.body.message) || '').slice(0, 90),
    )

    // ── 5) ENTREGA EFETIVA ao estoque
    const unidades = $app.findRecordsByFilter('car_components', 'career_id = {:c}', '', 20, 0, {
      c: car.id,
    })
    const un = unidades.length > 0 ? unidades[0] : null
    item(
      'REC-04',
      'Entrega EFETIVA: unidade física no estoque com serial próprio',
      unidades.length === 1 &&
        !!un &&
        String(un.getString('physical_serial') || '') !== '' &&
        String(un.getString('status') || '') === 'AVAILABLE_BENCH',
      'unidades=' +
        unidades.length +
        ' · serial=' +
        (un ? String(un.getString('physical_serial') || '') : '') +
        ' · status=' +
        (un ? String(un.getString('status') || '') : ''),
    )

    // ── 6) REPLAY sem entrega duplicada
    const rReplay = postar(
      '/backend/v1/engineering/industrial-orders/process-cycle',
      { career_id: car.id, team_id: 'team_qa_rec', season_year: 2026, gp_id: 'R1' },
      tok,
    )
    const unidadesDepois = $app.findRecordsByFilter(
      'car_components',
      'career_id = {:c}',
      '',
      20,
      0,
      { c: car.id },
    )
    item(
      'REC-05',
      'Replay devolve o recibo original SEM nova unidade física',
      rReplay.status === 200 &&
        !!(rReplay.body && rReplay.body.idempotent === true) &&
        unidadesDepois.length === unidades.length,
      'HTTP ' +
        rReplay.status +
        ' · idempotente=' +
        !!((rReplay.body && rReplay.body.idempotent) === true) +
        ' · unidades ' +
        unidades.length +
        ' → ' +
        unidadesDepois.length,
    )

    // ── 7) o recibo definitivo existe e é único
    const recibos = $app.findRecordsByFilter(
      'industrial_cycle_receipts',
      'career_id = {:c}',
      '',
      10,
      0,
      {
        c: car.id,
      },
    )
    item(
      'REC-06',
      'Recibo industrial definitivo registrado (exatamente um)',
      recibos.length === 1,
      'recibos=' +
        recibos.length +
        (recibos.length > 0
          ? ' · cycle_key=' + String(recibos[0].getString('cycle_key') || '')
          : ''),
    )
  } catch (err) {
    const stack = (() => {
      try {
        return String((err && (err.stack || err.message)) || err)
      } catch (_) {
        return ''
      }
    })()
    item('REC-ERRO', 'Falha na execução da suíte', false, (stack || String(err)).slice(0, 700))
  } finally {
    try {
      for (let i = 0; i < criado.careers.length; i++) {
        const cid = criado.careers[i]
        const cols = [
          'component_specifications',
          'industrial_orders',
          'industrial_cycle_receipts',
          'industrial_cycle_capacity_logs',
          'industrial_event_close_evidence',
          'industrial_activation_marks',
          'industrial_recovery_attempts',
          'car_components',
          'career_receipts',
          'rd_specification_compliance',
          'season_events',
          'seasons',
          'career_state',
        ]
        for (let k = 0; k < cols.length; k++) {
          try {
            const recs = $app.findRecordsByFilter(cols[k], 'career_id = {:c}', '', 300, 0, {
              c: cid,
            })
            for (let r = 0; r < recs.length; r++) {
              try {
                $app.delete(recs[r])
              } catch (_) {}
            }
          } catch (_) {}
        }
        try {
          $app.delete($app.findRecordById('careers', cid))
        } catch (_) {}
      }
      for (let i = 0; i < criado.users.length; i++) {
        try {
          $app.delete($app.findRecordById('users', criado.users[i]))
        } catch (_) {}
      }
    } catch (_) {}
  }

  const passou = R.filter((x) => x.passed).length
  return c.json(200, {
    suite: 'RD-V2-RECOVERY-REAL',
    total: R.length,
    executedCount: R.filter((x) => x.executed).length,
    passedCount: passou,
    allPassed: passou === R.length,
    results: R,
  })
})
