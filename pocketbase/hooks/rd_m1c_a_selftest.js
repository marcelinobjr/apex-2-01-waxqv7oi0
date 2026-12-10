// pocketbase/hooks/rd_m1c_a_selftest.js
// APEX 2.01 — RD-V2-M1C-A-R1: criação transacional e concorrência.
//
// Estrutura (reaproveita o mecanismo homologado do rd_m1b_selftest):
//   POST /backend/v1/qa/rd-m1c-a/setup    cria fixtures isolados de UM cenário
//   POST /backend/v1/qa/rd-m1c-a/state    lê o estado persistido de uma carreira
//   POST /backend/v1/qa/rd-m1c-a/cleanup  apaga tudo do run
//
// A CONCORRÊNCIA NÃO É SIMULADA AQUI. Este hook só prepara e lê. As requisições
// simultâneas são disparadas pelo runner externo (scripts/run_rd_m1c_a_suite.mjs)
// contra a rota real POST /backend/v1/rd/propose, em paralelo de rede — $http.send
// aqui é bloqueante e não produziria concorrência de verdade.
//
// Gate: QA_SELFTEST_TOKEN || QA_BOOTSTRAP_TOKEN, header x-apex-qa-token,
// fail-closed. As carreiras criadas carregam rules_frozen.qa_dev_env = true, que é
// o que autoriza as injeções _qa_fail_after / _qa_race_delay_ms no propose.

routerAdd('POST', '/backend/v1/qa/rd-m1c-a/setup', (c) => {
  const qaEsperado = String(
    $os.getenv('QA_SELFTEST_TOKEN') || $os.getenv('QA_BOOTSTRAP_TOKEN') || '',
  ).trim()
  const qaRecebido = String(c.request.header.get('x-apex-qa-token') || '').trim()
  if (!qaEsperado || !qaRecebido || qaEsperado !== qaRecebido) {
    return c.json(403, { error: 'forbidden', envPresent: qaEsperado.length > 0 })
  }

  const body = c.requestInfo().body || {}
  const runId = String(body.runId || '').trim()
  const cenario = String(body.cenario || '').trim()
  if (!runId || !cenario) return c.json(400, { error: 'runId e cenario são obrigatórios' })

  try {
    const usersCol = $app.findCollectionByNameOrId('users')
    const user = new Record(usersCol)
    user.setEmail(runId + '@apex-test.invalid')
    user.setPassword('QaM1ca!' + runId.slice(-8))
    user.setVerified(true)
    user.set('name', 'QA-M1C-A ' + runId)
    user.set('role', 'PLAYER')
    $app.save(user)

    function mkCareer(nome) {
      const col = $app.findCollectionByNameOrId('careers')
      const rec = new Record(col)
      rec.set('user_id', user.id)
      rec.set('name', nome)
      rec.set('initial_year', 2026)
      rec.set('current_year', 2026)
      rec.set('universe_type', 'REAL')
      rec.set('manager_archetype_id', 'balanced')
      rec.set('managed_team_id', 'team_m1c_a')
      rec.set('managed_team_power_factor', 100)
      rec.set('master_seed', runId)
      // marcador de ambiente de desenvolvimento — é o que autoriza as injeções
      rec.set('rules_frozen', { financialCapAmount: 135000000, qa_dev_env: true })
      $app.save(rec)
      return rec
    }

    function mkState(career, cash, capBudget, capSpent, facilities) {
      const col = $app.findCollectionByNameOrId('career_state')
      const rec = new Record(col)
      rec.set('career_id', career.id)
      rec.set('user_id', user.id)
      rec.set('cash_balance', cash)
      rec.set('cost_cap_budget', capBudget)
      rec.set('cost_cap_spent', capSpent)
      rec.set('team_morale', 75)
      rec.set('sponsor_income_annual', 40000000)
      rec.set('contracts_ledger', [])
      rec.set('reserved_cash', 0)
      rec.set('reserved_cost_cap', 0)
      rec.set('facilities_state', facilities)
      $app.save(rec)
      return rec
    }

    function mkProject(career, nome, cost, opts) {
      const o = opts || {}
      const col = $app.findCollectionByNameOrId('rd_projects')
      const rec = new Record(col)
      rec.set('career_id', career.id)
      rec.set('user_id', user.id)
      rec.set('name', nome)
      rec.set('category', o.category || 'chassis')
      rec.set('cost', cost)
      rec.set('duration_rounds', 3)
      rec.set('rounds_remaining', 3)
      rec.set('status', 'IN_PROGRESS')
      rec.set('status_canonical', o.status_canonical || 'RESERVED')
      rec.set('target_attributes', JSON.stringify(['mechanicalGrip']))
      rec.set('risk_strategy', 'EQUILIBRADA')
      rec.set('project_seed', 'QA_M1CA_' + nome)
      rec.set('spent_cash', 0)
      rec.set('spend_cap_used', 0)
      rec.set('released_cash', 0)
      rec.set('released_cap', 0)
      rec.set('progress_pct', 0)
      rec.set('facility_allocations', o.facility_allocations || { design_center: 1 })
      rec.set('state_history', [])
      $app.save(rec)
      return rec
    }

    const F2 = { design_center: 2, cfd_cluster: 2, wind_tunnel: 2, factory: 2 }
    const F1 = { design_center: 1, cfd_cluster: 1, wind_tunnel: 1, factory: 1 }
    const F4 = { design_center: 4, cfd_cluster: 4, wind_tunnel: 4, factory: 4 }

    const out = { runId: runId, cenario: cenario, userId: user.id }

    if (cenario === 'normal') {
      const ca = mkCareer('QA_M1CA_normal')
      mkState(ca, 200000000, 135000000, 0, F2)
      out.careers = { A: ca.id }
    } else if (cenario === 'ultimo_slot') {
      // capacidade 2, já 1 ocupada por projeto existente -> resta 1 slot
      const ca = mkCareer('QA_M1CA_ultimo_slot')
      mkState(ca, 400000000, 135000000, 0, F2)
      const ocupado = mkProject(ca, 'QA_M1CA_ocupante', 1000000, {})
      out.careers = { A: ca.id }
      out.existente = ocupado.id
    } else if (cenario === 'capacidade_suficiente') {
      const ca = mkCareer('QA_M1CA_capacidade_suficiente')
      mkState(ca, 400000000, 135000000, 0, F4)
      out.careers = { A: ca.id }
    } else if (cenario === 'caixa_insuficiente') {
      // caixa para um projeto só
      const ca = mkCareer('QA_M1CA_caixa_insuficiente')
      mkState(ca, 5000000, 135000000, 0, F4)
      out.careers = { A: ca.id }
    } else if (cenario === 'teto_insuficiente') {
      // teto quase todo gasto: resta 5M
      const ca = mkCareer('QA_M1CA_teto_insuficiente')
      mkState(ca, 400000000, 135000000, 130000000, F4)
      out.careers = { A: ca.id }
    } else if (cenario === 'rollback') {
      const ca = mkCareer('QA_M1CA_rollback')
      mkState(ca, 200000000, 135000000, 0, F2)
      out.careers = { A: ca.id }
    } else if (cenario === 'isolamento') {
      const ca = mkCareer('QA_M1CA_iso_A')
      const cb = mkCareer('QA_M1CA_iso_B')
      mkState(ca, 200000000, 135000000, 0, F2)
      mkState(cb, 200000000, 135000000, 0, F2)
      out.careers = { A: ca.id, B: cb.id }
    } else if (cenario === 'mesmo_valor') {
      const ca = mkCareer('QA_M1CA_mesmo_valor')
      mkState(ca, 200000000, 135000000, 0, F4)
      out.careers = { A: ca.id }
    } else if (cenario === 'legado') {
      // projeto legado em MANUFACTURING ocupando apenas fábrica + estrutura
      const ca = mkCareer('QA_M1CA_legado')
      mkState(ca, 200000000, 135000000, 0, F2)
      const legado = mkProject(ca, 'QA_M1CA_legado_mfg', 2000000, {
        status_canonical: 'MANUFACTURING',
        facility_allocations: { factory: 1, industrial_structure: 1 },
      })
      out.careers = { A: ca.id }
      out.legado = legado.id
    } else {
      try {
        $app.delete(user)
      } catch (_) {}
      return c.json(400, { error: 'cenario desconhecido: ' + cenario })
    }

    out.userToken = user.newAuthToken()
    return c.json(200, out)
  } catch (err) {
    return c.json(500, { error: 'setup falhou: ' + String(err) })
  }
})

routerAdd('POST', '/backend/v1/qa/rd-m1c-a/state', (c) => {
  const qaEsperado = String(
    $os.getenv('QA_SELFTEST_TOKEN') || $os.getenv('QA_BOOTSTRAP_TOKEN') || '',
  ).trim()
  const qaRecebido = String(c.request.header.get('x-apex-qa-token') || '').trim()
  if (!qaEsperado || !qaRecebido || qaEsperado !== qaRecebido) {
    return c.json(403, { error: 'forbidden' })
  }
  const body = c.requestInfo().body || {}
  const careerId = String(body.careerId || '').trim()
  if (!careerId) return c.json(400, { error: 'careerId é obrigatório' })

  try {
    const st = $app.findRecordsByFilter('career_state', 'career_id = {:cid}', '', 1, 0, {
      cid: careerId,
    })
    if (st.length === 0) return c.json(404, { error: 'career_state ausente' })
    const s = st[0]

    const projetos = $app.findRecordsByFilter(
      'rd_projects',
      'career_id = {:cid}',
      'created',
      200,
      0,
      { cid: careerId },
    )
    const recibos = $app.findRecordsByFilter(
      'career_receipts',
      'career_id = {:cid}',
      'created',
      200,
      0,
      { cid: careerId },
    )

    return c.json(200, {
      reserved_cash: Math.floor(Number(s.get('reserved_cash') || 0)),
      reserved_cost_cap: Math.floor(Number(s.get('reserved_cost_cap') || 0)),
      cash_balance: Math.floor(Number(s.get('cash_balance') || 0)),
      cost_cap_spent: Math.floor(Number(s.get('cost_cap_spent') || 0)),
      cost_cap_budget: Math.floor(Number(s.get('cost_cap_budget') || 0)),
      projetos: projetos.map(function (p) {
        return {
          id: p.id,
          nome: p.getString('name'),
          status_canonical: p.getString('status_canonical'),
          facility_allocations: p.getString('facility_allocations'),
        }
      }),
      recibos_reserva: recibos.filter(function (r) {
        return r.getString('action_type') === 'FINANCE_RESERVE'
      }).length,
      recibos_total: recibos.length,
      recibos: recibos.map(function (r) {
        return { tipo: r.getString('action_type'), chave: r.getString('idempotency_key') }
      }),
    })
  } catch (err) {
    return c.json(500, { error: 'state falhou: ' + String(err) })
  }
})

routerAdd('POST', '/backend/v1/qa/rd-m1c-a/cleanup', (c) => {
  const qaEsperado = String(
    $os.getenv('QA_SELFTEST_TOKEN') || $os.getenv('QA_BOOTSTRAP_TOKEN') || '',
  ).trim()
  const qaRecebido = String(c.request.header.get('x-apex-qa-token') || '').trim()
  if (!qaEsperado || !qaRecebido || qaEsperado !== qaRecebido) {
    return c.json(403, { error: 'forbidden' })
  }
  const body = c.requestInfo().body || {}
  const runId = String(body.runId || '').trim()
  if (!runId) return c.json(400, { error: 'runId é obrigatório' })

  const apagados = { projetos: 0, recibos: 0, estados: 0, carreiras: 0, usuarios: 0 }

  try {
    // As carreiras do run são identificadas por master_seed == runId.
    const carreiras = $app.findRecordsByFilter('careers', 'master_seed = {:s}', '', 100, 0, {
      s: runId,
    })
    const ids = carreiras.map(function (cr) {
      return cr.id
    })

    for (const cid of ids) {
      const projetos = $app.findRecordsByFilter('rd_projects', 'career_id = {:c}', '', 500, 0, {
        c: cid,
      })
      for (const p of projetos) {
        try {
          $app.delete(p)
          apagados.projetos++
        } catch (_) {}
      }
      const recibos = $app.findRecordsByFilter('career_receipts', 'career_id = {:c}', '', 500, 0, {
        c: cid,
      })
      for (const r of recibos) {
        try {
          $app.delete(r)
          apagados.recibos++
        } catch (_) {}
      }
      const estados = $app.findRecordsByFilter('career_state', 'career_id = {:c}', '', 50, 0, {
        c: cid,
      })
      for (const s of estados) {
        try {
          $app.delete(s)
          apagados.estados++
        } catch (_) {}
      }
    }

    for (const cr of carreiras) {
      try {
        $app.delete(cr)
        apagados.carreiras++
      } catch (_) {}
    }

    const usuarios = $app.findRecordsByFilter('users', 'email ~ {:e}', '', 10, 0, { e: runId })
    for (const u of usuarios) {
      try {
        $app.delete(u)
        apagados.usuarios++
      } catch (_) {}
    }

    return c.json(200, { ok: true, apagados: apagados })
  } catch (err) {
    return c.json(500, { error: 'cleanup falhou: ' + String(err), apagados: apagados })
  }
})
