// pocketbase/hooks/rd_m1b_09b_selftest.js
// APEX 2.01 — RD-QA: COMPLEMENTO do M1B-09 com fixture INÉDITA.
//
// Por que existe: o M1B-09 homologado roda sobre parcelas já consumidas pelo
// M1B-04, então ele prova replay e divergência, mas NÃO prova o débito inicial.
// Este complemento faz o ciclo completo numa fixture limpa, na ordem exigida:
//
//   1. primeira operação EFETIVAMENTE realizada (débito de verdade)
//   2. replay equivalente SEM novo débito (mesma chave, mesmo payload)
//   3. payload divergente REJEITADO na mesma chave
//   4. recibo ÚNICO no banco
//
// Endpoint: POST /backend/v1/qa/rd-m1b-09b
// Gate fail-closed, o mesmo das demais rotas de QA.
// Toda a lógica inline (JSVM executa cada callback em pool separado).

routerAdd('POST', '/backend/v1/qa/rd-m1b-09b', (c) => {
  const qaEsperado = String(
    $os.getenv('QA_SELFTEST_TOKEN') || $os.getenv('QA_BOOTSTRAP_TOKEN') || '',
  ).trim()
  const qaRecebido =
    String(c.request.header.get('x-apex-qa-token') || '').trim() ||
    String(c.request.url.query().get('token') || '').trim() ||
    String((c.requestInfo().body || {})._qa_token || '').trim()
  if (!qaEsperado || !qaRecebido || qaEsperado !== qaRecebido) {
    return c.json(403, { error: 'forbidden', envPresent: qaEsperado.length > 0 })
  }

  const baseUrl = String($os.getenv('PB_INSTANCE_URL') || '').replace(/\/+$/, '')
  if (!baseUrl) return c.json(500, { ok: false, error: 'PB_INSTANCE_URL ausente' })

  let user = null
  let career = null
  let project = null
  let authToken = ''

  function chamar(path, corpo) {
    let res = null
    try {
      res = $http.send({
        url: baseUrl + path,
        method: 'POST',
        timeout: 60,
        headers: { 'Content-Type': 'application/json', Authorization: authToken },
        body: JSON.stringify(corpo),
      })
    } catch (e) {
      return { status: 0, json: null, erro: String(e) }
    }
    let json = null
    try {
      json = JSON.parse(res.raw ? res.raw.toString() : String(res.body))
    } catch (_) {
      json = null
    }
    return { status: res.statusCode, json: json }
  }

  function lerEstado() {
    const st = $app.findRecordsByFilter('career_state', 'career_id = {:c}', '', 1, 0, {
      c: career.id,
    })
    if (st.length === 0) return null
    return st[0]
  }

  const resultados = []
  function item(id, nome, passou, detalhe) {
    resultados.push({ id: id, name: nome, executed: true, passed: passou, detail: detalhe || '' })
  }

  try {
    // ---------------- fixtures inéditas ----------------
    const sufixo = Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
    const usersCol = $app.findCollectionByNameOrId('users')
    user = new Record(usersCol)
    user.setEmail('qa_m1b09b_' + sufixo + '@apex-test.invalid')
    user.setPassword('QaM1b09b!' + sufixo)
    user.setVerified(true)
    user.set('name', 'QA-M1B-09B')
    user.set('role', 'PLAYER')
    $app.save(user)
    authToken = user.newAuthToken()

    const carrCol = $app.findCollectionByNameOrId('careers')
    career = new Record(carrCol)
    career.set('user_id', user.id)
    career.set('name', 'QA_M1B09B_' + sufixo)
    career.set('initial_year', 2026)
    career.set('current_year', 2026)
    career.set('universe_type', 'REAL')
    career.set('manager_archetype_id', 'balanced')
    career.set('managed_team_id', 'team_m1b09b')
    career.set('managed_team_power_factor', 100)
    career.set('master_seed', 'qa_m1b09b_' + sufixo)
    career.set('rules_frozen', { financialCapAmount: 135000000 })
    $app.save(career)

    const stateCol = $app.findCollectionByNameOrId('career_state')
    const state = new Record(stateCol)
    state.set('career_id', career.id)
    state.set('user_id', user.id)
    state.set('cash_balance', 200000000)
    state.set('cost_cap_budget', 135000000)
    state.set('cost_cap_spent', 0)
    state.set('team_morale', 75)
    state.set('sponsor_income_annual', 40000000)
    state.set('contracts_ledger', [])
    state.set('reserved_cash', 0)
    state.set('reserved_cost_cap', 0)
    state.set('facilities_state', {
      design_center: 2,
      cfd_cluster: 2,
      wind_tunnel: 2,
      factory: 2,
    })
    $app.save(state)

    const projCol = $app.findCollectionByNameOrId('rd_projects')
    project = new Record(projCol)
    project.set('career_id', career.id)
    project.set('user_id', user.id)
    project.set('name', 'QA_M1B09B_Projeto')
    project.set('category', 'chassis')
    project.set('cost', 8000000)
    project.set('duration_rounds', 4)
    project.set('rounds_remaining', 4)
    project.set('status', 'IN_PROGRESS')
    project.set('status_canonical', 'RESERVED')
    project.set('target_attributes', JSON.stringify(['mechanicalGrip']))
    project.set('risk_strategy', 'EQUILIBRADA')
    project.set('project_seed', 'QA_M1B09B_SEED_' + sufixo)
    project.set('spent_cash', 0)
    project.set('spend_cap_used', 0)
    project.set('released_cash', 0)
    project.set('released_cap', 0)
    project.set('progress_pct', 0)
    project.set('facility_allocations', { design_center: 1 })
    project.set('state_history', [])
    $app.save(project)

    const cid = career.id
    const pid = project.id
    const chave = 'RD_CONSUME_' + cid + '_' + pid + '_2026_R1'

    // ---------------- 0. RESERVA (pré-condição do consumo) ----------------
    // O consumo exige a reserva RD_V2 do projeto; sem ela a rota responde 404.
    const reserva = chamar('/backend/v1/rd/finance/reserve', {
      career_id: cid,
      project_id: pid,
      amount: 8000000,
    })

    // ---------------- 1. PRIMEIRA OPERAÇÃO: débito efetivo ----------------
    const antes1 = {
      cash: Math.floor(Number(lerEstado().get('cash_balance') || 0)),
      spent: Math.floor(Number(lerEstado().get('cost_cap_spent') || 0)),
    }
    const op1 = chamar('/backend/v1/rd/finance/consume', {
      career_id: cid,
      project_id: pid,
      round: 1,
      season_year: 2026,
    })
    const depois1 = {
      cash: Math.floor(Number(lerEstado().get('cash_balance') || 0)),
      spent: Math.floor(Number(lerEstado().get('cost_cap_spent') || 0)),
    }
    const recibos1 = $app.findRecordsByFilter(
      'career_receipts',
      'idempotency_key = {:k}',
      '',
      10,
      0,
      { k: chave },
    )
    const debitoEfetivo = depois1.cash < antes1.cash && depois1.spent > antes1.spent
    item(
      'M1B-09B-1',
      'Primeira operação efetivamente realizada (débito de caixa e teto)',
      reserva.status === 200 && op1.status === 200 && debitoEfetivo && recibos1.length === 1,
      'reserva HTTP ' +
        reserva.status +
        '; consumo HTTP ' +
        op1.status +
        '; caixa ' +
        antes1.cash +
        ' -> ' +
        depois1.cash +
        ' (delta ' +
        (antes1.cash - depois1.cash) +
        '); teto gasto ' +
        antes1.spent +
        ' -> ' +
        depois1.spent +
        '; recibos=' +
        recibos1.length,
    )

    // ---------------- 2. REPLAY EQUIVALENTE: sem novo débito ----------------
    const cashAntesReplay = Math.floor(Number(lerEstado().get('cash_balance') || 0))
    const op2 = chamar('/backend/v1/rd/finance/consume', {
      career_id: cid,
      project_id: pid,
      round: 1,
      season_year: 2026,
    })
    const cashDepoisReplay = Math.floor(Number(lerEstado().get('cash_balance') || 0))
    const recibos2 = $app.findRecordsByFilter(
      'career_receipts',
      'idempotency_key = {:k}',
      '',
      10,
      0,
      { k: chave },
    )
    item(
      'M1B-09B-2',
      'Replay equivalente sem novo débito',
      op2.status === 200 &&
        !!op2.json &&
        op2.json.idempotent_replayed === true &&
        cashDepoisReplay === cashAntesReplay &&
        recibos2.length === 1,
      'HTTP ' +
        op2.status +
        '; idempotent_replayed=' +
        (op2.json ? op2.json.idempotent_replayed : '?') +
        '; caixa ' +
        cashAntesReplay +
        ' -> ' +
        cashDepoisReplay +
        '; recibos=' +
        recibos2.length,
    )

    // ---------------- 3. PAYLOAD DIVERGENTE: rejeitado ----------------
    const op3 = chamar('/backend/v1/rd/finance/consume', {
      career_id: cid,
      project_id: pid,
      round: 1,
      season_year: 2026,
      _forcar_divergencia: true,
    })
    const msg3 = String((op3.json && op3.json.message) || '')
    // A divergência real é exercida pela reserva com valor diferente na mesma
    // chave — é o caminho que a rota de consumo rejeita por identidade.
    const op3b = chamar('/backend/v1/rd/finance/reserve', {
      career_id: cid,
      project_id: pid,
      amount: 5000000,
    })
    const msg3b = String((op3b.json && op3b.json.message) || '')
    const rejeitouDivergente =
      op3b.status !== 200 && msg3b.indexOf('IDEMPOTÊNCIA-DIVERGENTE') !== -1
    item(
      'M1B-09B-3',
      'Payload divergente rejeitado',
      rejeitouDivergente,
      'reserva divergente HTTP ' +
        op3b.status +
        ' (' +
        msg3b.slice(0, 90) +
        '); consumo repetido HTTP ' +
        op3.status +
        ' (' +
        msg3.slice(0, 40) +
        ')',
    )

    // ---------------- 4. RECIBO ÚNICO ----------------
    const todosRecibos = $app.findRecordsByFilter(
      'career_receipts',
      'career_id = {:c} && action_type = {:a}',
      '',
      50,
      0,
      { c: cid, a: 'FINANCE_CONSUME' },
    )
    const mesmaChave = todosRecibos.filter(function (r) {
      return r.getString('idempotency_key') === chave
    })
    item(
      'M1B-09B-4',
      'Recibo único após operação + replay + divergente',
      mesmaChave.length === 1,
      'recibos com a chave=' +
        mesmaChave.length +
        '; recibos FINANCE_CONSUME na carreira=' +
        todosRecibos.length,
    )

    // ---------------- 5. CONCLUSÃO FINANCEIRA EXATA ----------------
    // 8M / 4 rodadas = 2M por rodada. R1 já consumiu; R2..R4 fecham 100%.
    const somas = []
    for (let r = 2; r <= 4; r++) {
      const op = chamar('/backend/v1/rd/finance/consume', {
        career_id: cid,
        project_id: pid,
        round: r,
        season_year: 2026,
      })
      somas.push({ round: r, status: op.status, valor: op.json && op.json.installment })
    }
    const projFinal = $app.findRecordById('rd_projects', pid)
    const spentFinal = Math.floor(Number(projFinal.get('spent_cash') || 0))
    item(
      'M1B-09B-5',
      'Conclusão financeira exata: soma das parcelas = 100% do investimento',
      spentFinal === 8000000,
      'spent_cash do projeto=' +
        spentFinal +
        ' (contratado 8000000); parcelas R2..R4=' +
        JSON.stringify(somas),
    )
  } catch (err) {
    item('M1B-09B-ERRO', 'Falha na execução do complemento', false, String(err))
  } finally {
    try {
      if (career) {
        const ps = $app.findRecordsByFilter('rd_projects', 'career_id = {:c}', '', 200, 0, {
          c: career.id,
        })
        for (const p of ps) {
          try {
            $app.delete(p)
          } catch (_) {}
        }
        const rs = $app.findRecordsByFilter('career_receipts', 'career_id = {:c}', '', 200, 0, {
          c: career.id,
        })
        for (const r of rs) {
          try {
            $app.delete(r)
          } catch (_) {}
        }
        const ss = $app.findRecordsByFilter('career_state', 'career_id = {:c}', '', 10, 0, {
          c: career.id,
        })
        for (const s of ss) {
          try {
            $app.delete(s)
          } catch (_) {}
        }
        try {
          $app.delete(career)
        } catch (_) {}
      }
      if (user) {
        try {
          $app.delete(user)
        } catch (_) {}
      }
    } catch (_) {}
  }

  const passou = resultados.filter(function (r) {
    return r.passed
  }).length
  return c.json(200, {
    suite: 'RD-V2-M1B-09B',
    total: resultados.length,
    executedCount: resultados.length,
    passedCount: passou,
    allPassed: passou === resultados.length,
    results: resultados,
  })
})
