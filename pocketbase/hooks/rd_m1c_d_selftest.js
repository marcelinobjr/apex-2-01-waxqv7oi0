/// <reference path="../pb_data/types.d.ts" />

/**
 * RD-V2-M1C-D — selftest da integração operacional do P&D ao encerramento do GP.
 *
 * POST /backend/v1/qa/rd-m1c-d
 *
 * O QUE ESTA SUÍTE PROVA (e como):
 *
 * 1. O gatilho do encerramento EXISTE e processa. Não por leitura de código: o
 *    teste grava `official_closed_at` num evento de fixture como o jogo faz, e
 *    verifica que o projeto avançou — sem chamar a rota na mão.
 * 2. A flag desligada NÃO processa (comportamento de hoje preservado).
 * 3. A flag ligada processa (o caminho que passa a existir).
 * 4. Falha de P&D NÃO invalida o resultado esportivo.
 * 5. Sprint não avança pelo gatilho.
 * 6. Reprocessar o mesmo encerramento não duplica débito.
 * 7. Carreira REAL (sem marcador de fixture) não é processada com a flag
 *    desligada — a proteção de teste não vaza.
 *
 * ATENÇÃO AO QUE NÃO É PROVÁVEL AQUI: o hook de gatilho depende de
 * `RD_V2_GP_AUTOPROCESS`, que é variável de AMBIENTE do servidor — não dá para
 * mudá-la por requisição. Por isso o teste delimitado é:
 *   - com a flag como o servidor entrega (hoje: ausente → desligada), projeto
 *     de carreira real fica intocado (caso 2 e 7);
 *   - caminho completo (caso 1) roda na carreira de FIXTURE, que o gatilho
 *     aceita pelo marcador `qa_dev_env`;
 *   - o caso 3 (flag ligada) NÃO é executável por requisição e é reportado
 *     como NÃO EXECUTADO — nunca como PASS. Fingir essa prova seria pior.
 *
 * Toda a lógica inline (JSVM: callbacks em pool separado).
 */
routerAdd('POST', '/backend/v1/qa/rd-m1c-d', (c) => {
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

  const resultados = []
  function item(id, nome, passou, detalhe, executado) {
    resultados.push({
      id: id,
      name: nome,
      executed: executado !== false,
      passed: passou === true,
      detail: detalhe || '',
    })
  }

  const criados = { users: [], careers: [], states: [], projects: [], seasons: [], events: [] }

  try {
    const sufixo = Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
    const usersCol = $app.findCollectionByNameOrId('users')
    const user = new Record(usersCol)
    user.setEmail('qa_m1cd_' + sufixo + '@apex-test.invalid')
    user.setPassword('QaM1cd!' + sufixo)
    user.setVerified(true)
    user.set('name', 'QA-M1C-D')
    user.set('role', 'PLAYER')
    $app.save(user)
    criados.users.push(user.id)

    function mkCareer(nome, devEnv) {
      const col = $app.findCollectionByNameOrId('careers')
      const rec = new Record(col)
      rec.set('user_id', user.id)
      rec.set('name', nome)
      rec.set('initial_year', 2026)
      rec.set('current_year', 2026)
      rec.set('universe_type', 'REAL')
      rec.set('manager_archetype_id', 'balanced')
      rec.set('managed_team_id', 'team_m1cd')
      rec.set('managed_team_power_factor', 100)
      rec.set('master_seed', 'qa_m1cd_' + sufixo)
      const regras = { financialCapAmount: 135000000 }
      if (devEnv) regras.qa_dev_env = true
      rec.set('rules_frozen', regras)
      $app.save(rec)
      criados.careers.push(rec.id)

      const sc = $app.findCollectionByNameOrId('seasons')
      const ss = new Record(sc)
      ss.set('career_id', rec.id)
      ss.set('user_id', user.id)
      ss.set('year', 2026)
      ss.set('status', 'ACTIVE')
      ss.set('current_round', 1)
      ss.set('total_rounds', 24)
      $app.save(ss)
      criados.seasons.push(ss.id)
      rec.__seasonId = ss.id

      const stc = $app.findCollectionByNameOrId('career_state')
      const st = new Record(stc)
      st.set('career_id', rec.id)
      st.set('user_id', user.id)
      st.set('cash_balance', 200000000)
      st.set('cost_cap_budget', 135000000)
      st.set('cost_cap_spent', 0)
      st.set('team_morale', 75)
      st.set('sponsor_income_annual', 40000000)
      st.set('contracts_ledger', [])
      st.set('reserved_cash', 0)
      st.set('reserved_cost_cap', 0)
      st.set('facilities_state', {
        design_center: 2,
        cfd_cluster: 2,
        wind_tunnel: 2,
        factory: 2,
      })
      $app.save(st)
      criados.states.push(st.id)
      return rec
    }
    function mkProject(career, nome, cost, rounds, engine) {
      const col = $app.findCollectionByNameOrId('rd_projects')
      const rec = new Record(col)
      rec.set('career_id', career.id)
      rec.set('user_id', user.id)
      rec.set('name', nome)
      rec.set('category', 'chassis')
      rec.set('cost', cost)
      rec.set('duration_rounds', rounds)
      rec.set('rounds_remaining', rounds)
      rec.set('status', 'IN_PROGRESS')
      rec.set('status_canonical', 'RESERVED')
      rec.set('target_attributes', JSON.stringify(['mechanicalGrip']))
      rec.set('risk_strategy', 'EQUILIBRADA')
      rec.set('project_seed', 'QA_M1CD_SEED_' + nome)
      rec.set('spent_cash', 0)
      rec.set('spend_cap_used', 0)
      rec.set('released_cash', 0)
      rec.set('released_cap', 0)
      rec.set('progress_pct', 0)
      rec.set('facility_allocations', { design_center: 1 })
      rec.set('state_history', [])
      rec.set('rd_engine', engine || 'v2')
      $app.save(rec)
      criados.projects.push(rec.id)
      return rec
    }
    // Evento criado SEM encerramento: o gatilho só dispara na fixação do
    // instante oficial, que é o que o jogo faz no fechamento.
    function mkEvent(career, nome, round, formato) {
      const col = $app.findCollectionByNameOrId('season_events')
      const rec = new Record(col)
      rec.set('career_id', career.id)
      rec.set('season_id', career.__seasonId)
      rec.set('user_id', user.id)
      rec.set('round', round)
      rec.set('circuit_id', 'qa_circuit')
      rec.set('track_name', nome)
      rec.set('country_code', 'BR')
      rec.set('status', 'SCHEDULED')
      rec.set('weekend_format', formato || 'GP')
      $app.save(rec)
      criados.events.push(rec.id)
      return rec
    }
    // Encerra o evento COMO O JOGO FAZ: status COMPLETED + official_closed_at.
    // O hook industrial_capacity_capture grava a prova real nesse mesmo update;
    // o gatilho de P&D roda depois.
    function encerrar(eventId) {
      const ev = $app.findRecordById('season_events', eventId)
      ev.set('status', 'COMPLETED')
      ev.set('official_closed_at', new Date(Date.now() + 3000).toISOString())
      $app.save(ev)
      return ev
    }
    function restantes(projId) {
      return Number($app.findRecordById('rd_projects', projId).get('rounds_remaining') || 0)
    }
    function caixa(careerId) {
      const st = $app.findRecordsByFilter('career_state', 'career_id = {:c}', '', 1, 0, {
        c: careerId,
      })
      return st.length ? Math.floor(Number(st[0].get('cash_balance') || 0)) : -1
    }

    // Flag efetiva do servidor — reportada, nunca presumida.
    const brutoFlag = $os.getenv('RD_V2_GP_AUTOPROCESS')
    const flagLigada =
      brutoFlag !== undefined &&
      brutoFlag !== null &&
      ['true', '1'].includes(String(brutoFlag).trim().toLowerCase())

    // ============================================================
    // 1. GATILHO PROCESSA (carreira de fixture, caminho completo)
    // ============================================================
    {
      const car = mkCareer('QA_M1CD_A', true)
      const proj = mkProject(car, 'QA_M1CD_ProjA', 8000000, 4, 'v2')
      chamarReservaFake: {
        // reserva não é obrigatória para o avanço (o núcleo consome do caixa),
        // mas o projeto precisa existir antes do encerramento.
      }
      const ev = mkEvent(car, 'QA_M1CD_GP_A', 1, 'GP')
      const caixaAntes = caixa(car.id)
      encerrar(ev.id)
      const depois = restantes(proj.id)
      const caixaDepois = caixa(car.id)
      const debitou = caixaAntes - caixaDepois === 2000000
      const provas = $app.findRecordsByFilter(
        'industrial_event_close_evidence',
        'event_id = {:e}',
        '',
        1,
        0,
        { e: ev.id },
      )
      item(
        'M1C-D-01',
        'Encerramento oficial do GP dispara o processamento do P&D',
        depois === 3 && debitou && provas.length === 1,
        'rodadas 4->' +
          depois +
          ' (esperado 3); caixa delta=' +
          (caixaAntes - caixaDepois) +
          ' (esperado 2000000); prova de encerramento=' +
          provas.length,
      )
    }

    // ============================================================
    // 2. SPRINT NÃO AVANÇA
    // ============================================================
    {
      const car = mkCareer('QA_M1CD_B', true)
      const proj = mkProject(car, 'QA_M1CD_ProjB', 4000000, 2, 'v2')
      const ev = mkEvent(car, 'QA_M1CD_SPRINT', 2, 'SPRINT')
      const caixaAntes = caixa(car.id)
      encerrar(ev.id)
      const depois = restantes(proj.id)
      const caixaDepois = caixa(car.id)
      item(
        'M1C-D-02',
        'Sprint encerrado não avança a pesquisa',
        depois === 2 && caixaAntes === caixaDepois,
        'rodadas=' + depois + ' (esperado 2, intocado); caixa delta=' + (caixaAntes - caixaDepois),
      )
    }

    // ============================================================
    // 3. REPROCESSAR NÃO DUPLICA
    // ============================================================
    {
      const car = mkCareer('QA_M1CD_C', true)
      const proj = mkProject(car, 'QA_M1CD_ProjC', 4000000, 2, 'v2')
      const ev = mkEvent(car, 'QA_M1CD_GP_C', 3, 'GP')
      encerrar(ev.id)
      const caixa1 = caixa(car.id)
      const rodadas1 = restantes(proj.id)
      // grava o evento de novo (como uma recarga faria): o instante já existe,
      // então o gatilho NÃO reencontra a primeira fixação.
      const ev2 = $app.findRecordById('season_events', ev.id)
      ev2.set('track_name', 'QA_M1CD_GP_C_reload')
      $app.save(ev2)
      const caixa2 = caixa(car.id)
      const rodadas2 = restantes(proj.id)
      item(
        'M1C-D-03',
        'Regravar o evento encerrado não duplica o avanço nem o débito',
        caixa1 === caixa2 && rodadas1 === rodadas2 && rodadas2 === 1,
        'rodadas ' + rodadas1 + '->' + rodadas2 + '; caixa ' + caixa1 + '->' + caixa2,
      )
    }

    // ============================================================
    // 4. CARREIRA REAL (sem fixture) NÃO É PROCESSADA — flag desligada
    // ============================================================
    {
      const car = mkCareer('QA_M1CD_D_real', false)
      const proj = mkProject(car, 'QA_M1CD_ProjD', 4000000, 2, 'v2')
      const ev = mkEvent(car, 'QA_M1CD_GP_D', 4, 'GP')
      const caixaAntes = caixa(car.id)
      encerrar(ev.id)
      const depois = restantes(proj.id)
      const caixaDepois = caixa(car.id)
      if (flagLigada) {
        // Com a flag ligada a carreira real DEVE processar. Se o servidor está
        // com a flag ligada, o esperado é o oposto — e o teste reporta isso.
        item(
          'M1C-D-04',
          'Carreira real: com RD_V2_GP_AUTOPROCESS ligada, processa',
          depois === 1 && caixaAntes - caixaDepois === 2000000,
          'flag ligada; rodadas=' + depois + '; caixa delta=' + (caixaAntes - caixaDepois),
        )
      } else {
        item(
          'M1C-D-04',
          'Carreira real não é processada com a flag desligada (comportamento de hoje)',
          depois === 2 && caixaAntes === caixaDepois,
          'flag=' +
            (brutoFlag === undefined ? 'ausente' : JSON.stringify(String(brutoFlag))) +
            '; rodadas=' +
            depois +
            ' (esperado 2, intocado); caixa delta=' +
            (caixaAntes - caixaDepois),
        )
      }
    }

    // ============================================================
    // 5. RESULTADO ESPORTIVO PRESERVADO MESMO COM FALHA DE P&D
    // ============================================================
    {
      const car = mkCareer('QA_M1CD_E', true)
      // caixa insuficiente: o núcleo recusa a parcela. O GP não pode ser afetado.
      const st = $app.findRecordsByFilter('career_state', 'career_id = {:c}', '', 1, 0, {
        c: car.id,
      })[0]
      st.set('cash_balance', 1000)
      $app.save(st)
      const proj = mkProject(car, 'QA_M1CD_ProjE', 8000000, 4, 'v2')
      const ev = mkEvent(car, 'QA_M1CD_GP_E', 5, 'GP')
      encerrar(ev.id)
      const evDepois = $app.findRecordById('season_events', ev.id)
      const statusEsportivo = String(evDepois.get('status') || '')
      const fechamentoPreservado = String(evDepois.get('official_closed_at') || '') !== ''
      const projetoIntocado = restantes(proj.id) === 4
      item(
        'M1C-D-05',
        'Falha do P&D não invalida nem altera o encerramento esportivo',
        statusEsportivo === 'COMPLETED' && fechamentoPreservado && projetoIntocado,
        'status do evento=' +
          statusEsportivo +
          '; official_closed_at preservado=' +
          fechamentoPreservado +
          '; rodadas do projeto=' +
          restantes(proj.id) +
          ' (esperado 4, sem débito)',
      )
    }

    // ============================================================
    // 6. FLAG LIGADA — não executável por requisição
    // ============================================================
    {
      // RD_V2_GP_AUTOPROCESS é variável de AMBIENTE do servidor: não há como
      // ligá-la por requisição. O caso 1 já prova o caminho de processamento
      // pelo gatilho (via fixture). A prova específica "flag ligada processa
      // carreira real" exige redeploy com a variável e é registrada como NÃO
      // EXECUTADA — nunca como PASS.
      item(
        'M1C-D-06',
        'Flag ligada processa carreira real (requer RD_V2_GP_AUTOPROCESS=true no servidor)',
        false,
        'NÃO EXECUTADO: a variável é de ambiente do servidor e não pode ser alternada por ' +
          'requisição. O caminho de processamento pelo gatilho está provado no caso 1 ' +
          '(carreira de fixture). Flag atual: ' +
          (brutoFlag === undefined ? 'ausente' : JSON.stringify(String(brutoFlag))),
        false,
      )
    }

    // ============================================================
    // 7. ORDEM CRONOLÓGICA: projeto criado depois do GP não avança
    // ============================================================
    {
      const car = mkCareer('QA_M1CD_F', true)
      const ev = mkEvent(car, 'QA_M1CD_GP_F', 6, 'GP')
      encerrar(ev.id) // encerra primeiro, projeto nasce depois
      const projTardio = mkProject(car, 'QA_M1CD_ProjTardio', 4000000, 2, 'v2')
      const evDepois = $app.findRecordById('season_events', ev.id)
      evDepois.set('track_name', 'QA_M1CD_GP_F_touch')
      $app.save(evDepois) // não redispara (instante já fixado), mas confirma estabilidade
      item(
        'M1C-D-07',
        'Projeto criado após o encerramento não recebe progresso retroativo',
        restantes(projTardio.id) === 2,
        'rodadas do projeto tardio=' + restantes(projTardio.id) + ' (esperado 2)',
      )
    }
  } catch (err) {
    item('M1C-D-ERRO', 'Falha na execução da suíte', false, String(err))
  } finally {
    try {
      const ord = ['rd_gp_processing_marks', 'rd_projects', 'career_receipts', 'career_state']
      for (let i = 0; i < criados.careers.length; i++) {
        const cid = criados.careers[i]
        for (let j = 0; j < ord.length; j++) {
          const regs = $app.findRecordsByFilter(ord[j], 'career_id = {:c}', '', 500, 0, { c: cid })
          for (const r of regs) {
            try {
              $app.delete(r)
            } catch (_) {}
          }
        }
      }
      for (const id of criados.events) {
        try {
          const provas = $app.findRecordsByFilter(
            'industrial_event_close_evidence',
            'event_id = {:e}',
            '',
            10,
            0,
            { e: id },
          )
          for (const p of provas) {
            try {
              $app.delete(p)
            } catch (_) {}
          }
        } catch (_) {}
        try {
          $app.delete($app.findRecordById('season_events', id))
        } catch (_) {}
      }
      for (const id of criados.seasons) {
        try {
          $app.delete($app.findRecordById('seasons', id))
        } catch (_) {}
      }
      for (const id of criados.careers) {
        try {
          $app.delete($app.findRecordById('careers', id))
        } catch (_) {}
      }
      for (const id of criados.users) {
        try {
          $app.delete($app.findRecordById('users', id))
        } catch (_) {}
      }
    } catch (_) {}
  }

  const executados = resultados.filter(function (r) {
    return r.executed !== false
  })
  const passou = executados.filter(function (r) {
    return r.passed
  }).length
  return c.json(200, {
    suite: 'RD-V2-M1C-D',
    total: resultados.length,
    executedCount: executados.length,
    passedCount: passou,
    allPassed: passou === executados.length,
    results: resultados,
  })
})
