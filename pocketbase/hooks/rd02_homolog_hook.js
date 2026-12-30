/// <reference path="../pb_data/types.d.ts" />

/**
 * RD02 — Suíte de homologação RD01–RD08 (Etapa 1, RD-02).
 *
 * POST /backend/v1/qa/rd02-homolog
 *
 * Roda exclusivamente em carreiras de fixture (qa_dev_env) criadas na hora e
 * apagadas no finally. A carreira ativa do jogador NÃO é tocada.
 *
 * RD01 oficializar GP → elegível avança (parcela, progresso, marca)
 * RD02 reprocessar mesmo GP → não avança nem cobra de novo
 * RD03 oficializar Sprint → regra vigente, sem cobrança indevida
 * RD04 T2 em 50% travado → retoma com parcelas pendentes corretas
 * RD05 T1 reservado → inicia conforme elegibilidade
 * RD06 concluir projeto → especificação gerada uma única vez
 * RD07 falha no processamento → rollback seguro e retomada
 * RD08 carreiras diferentes → processamento isolado
 *
 * Toda a lógica inline (JSVM: callbacks em pool separado).
 */
routerAdd('POST', '/backend/v1/qa/rd02-homolog', (c) => {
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
  const seasonPorCarreira = {}

  try {
    const sufixo = Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
    const usersCol = $app.findCollectionByNameOrId('users')
    const user = new Record(usersCol)
    user.setEmail('qa_rd02_' + sufixo + '@apex-test.invalid')
    user.setPassword('QaRd02!' + sufixo)
    user.setVerified(true)
    user.set('name', 'QA-RD02')
    user.set('role', 'PLAYER')
    $app.save(user)
    criados.users.push(user.id)

    function mkCareer(nome) {
      const col = $app.findCollectionByNameOrId('careers')
      const rec = new Record(col)
      rec.set('user_id', user.id)
      rec.set('name', nome)
      rec.set('initial_year', 2026)
      rec.set('current_year', 2026)
      rec.set('universe_type', 'REAL')
      rec.set('manager_archetype_id', 'balanced')
      rec.set('managed_team_id', 'team_rd02')
      rec.set('managed_team_power_factor', 100)
      rec.set('master_seed', 'qa_rd02_' + sufixo + '_' + nome)
      rec.set('rules_frozen', { financialCapAmount: 135000000, qa_dev_env: true })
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
      seasonPorCarreira[rec.id] = ss.id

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
      st.set('facilities_state', { design_center: 2, cfd_cluster: 2, wind_tunnel: 2, factory: 2 })
      $app.save(st)
      criados.states.push(st.id)
      return rec.id
    }

    function caixaDe(careerId) {
      const st = $app.findRecordsByFilter('career_state', 'career_id = {:c}', '', 1, 0, {
        c: careerId,
      })
      return st.length ? Math.floor(Number(st[0].get('cash_balance') || 0)) : -1
    }

    function reservadoDe(careerId) {
      const st = $app.findRecordsByFilter('career_state', 'career_id = {:c}', '', 1, 0, {
        c: careerId,
      })
      return st.length ? Math.floor(Number(st[0].get('reserved_cash') || 0)) : -1
    }

    function mkEvent(careerId, nome, round, formato) {
      const col = $app.findCollectionByNameOrId('season_events')
      const rec = new Record(col)
      rec.set('career_id', careerId)
      rec.set('season_id', seasonPorCarreira[careerId])
      rec.set('user_id', user.id)
      rec.set('round', round)
      rec.set('circuit_id', 'qa_circuit')
      rec.set('track_name', nome)
      rec.set('country_code', 'BR')
      rec.set('status', 'SCHEDULED')
      rec.set('weekend_format', formato || 'GP')
      $app.save(rec)
      criados.events.push(rec.id)
      return rec.id
    }

    // Encerra COMO O JOGO FAZ: status COMPLETED + official_closed_at. O gatilho
    // de P&D (onRecordAfterUpdateSuccess) faz o resto.
    function encerrar(eventId) {
      const ev = $app.findRecordById('season_events', eventId)
      ev.set('status', 'COMPLETED')
      ev.set('official_closed_at', new Date(Date.now() + 3000).toISOString())
      $app.save(ev)
      return ev
    }

    // Projeto em processamento normal (elegível, v2).
    function mkProjeto(careerId, nome, cost, rounds) {
      const col = $app.findCollectionByNameOrId('rd_projects')
      const rec = new Record(col)
      rec.set('career_id', careerId)
      rec.set('user_id', user.id)
      rec.set('name', nome)
      rec.set('category', 'chassis')
      rec.set('component', 'front_wing')
      rec.set('cost', cost)
      rec.set('duration_rounds', rounds)
      rec.set('rounds_remaining', rounds)
      rec.set('status', 'IN_PROGRESS')
      rec.set('status_canonical', 'IN_PROGRESS')
      rec.set('target_attributes', JSON.stringify(['mechanicalGrip']))
      rec.set('risk_strategy', 'EQUILIBRADA')
      rec.set('project_seed', 'QA_RD02_SEED_' + nome)
      rec.set('spent_cash', 0)
      rec.set('spend_cap_used', 0)
      rec.set('released_cash', 0)
      rec.set('released_cap', 0)
      rec.set('progress_pct', 0)
      rec.set('installments_paid', 0)
      rec.set('facility_allocations', { design_center: 1 })
      rec.set('state_history', [])
      rec.set('rd_engine', 'v2')
      $app.save(rec)
      criados.projects.push(rec.id)
      return rec.id
    }

    // Réplica do estado real dos T2: 2 parcelas pagas, 50% de progresso,
    // 0 GPs restantes — estacionado (o motor cobrava a 3ª parcela no GP 2 e
    // depois parou de ser chamado pela causa raiz do RD-02).
    function mkProjetoT2Parado(careerId, nome) {
      const id = mkProjeto(careerId, nome, 5000000, 4)
      const rec = $app.findRecordById('rd_projects', id)
      rec.set('progress_pct', 50)
      rec.set('rounds_remaining', 0)
      rec.set('installments_paid', 2)
      rec.set('spent_cash', 2500000)
      rec.set('status_canonical', 'IN_PROGRESS')
      $app.save(rec)
      return id
    }

    // Réplica do estado real dos T1: reservado, progresso 0.
    function mkProjetoT1Reservado(careerId, nome, custo) {
      const col = $app.findCollectionByNameOrId('rd_projects')
      const rec = new Record(col)
      rec.set('career_id', careerId)
      rec.set('user_id', user.id)
      rec.set('name', nome)
      rec.set('category', 'chassis')
      rec.set('component', 'floor')
      rec.set('cost', custo)
      rec.set('duration_rounds', 8)
      rec.set('rounds_remaining', 8)
      rec.set('status', 'RESERVED')
      rec.set('status_canonical', 'RESERVED')
      rec.set('target_attributes', JSON.stringify(['mechanicalGrip']))
      rec.set('risk_strategy', 'EQUILIBRADA')
      rec.set('project_seed', 'QA_RD02_SEED_' + nome)
      rec.set('spent_cash', 0)
      rec.set('spend_cap_used', 0)
      rec.set('released_cash', 0)
      rec.set('released_cap', 0)
      rec.set('progress_pct', 0)
      rec.set('installments_paid', 0)
      rec.set('facility_allocations', { design_center: 1 })
      rec.set('state_history', [])
      rec.set('rd_engine', 'v2')
      rec.set('reserved_at', new Date().toISOString())
      $app.save(rec)
      criados.projects.push(rec.id)
      return rec.id
    }

    function projetoDe(id) {
      return $app.findRecordById('rd_projects', id)
    }

    function num(v) {
      return Math.floor(Number(v || 0))
    }

    // Verificações reutilizáveis.
    function estadoDoProjeto(id) {
      const p = projetoDe(id)
      return {
        restantes: num(p.get('rounds_remaining')),
        progresso: num(p.get('progress_pct')),
        parcelas: num(p.get('installments_paid')),
        statusCanon: String(p.get('status_canonical') || ''),
      }
    }

    function marcaExiste(careerId, eventId) {
      const m = $app.findRecordsByFilter(
        'rd_gp_processing_marks',
        'career_id = {:c} && event_id = {:e}',
        '',
        1,
        0,
        { c: careerId, e: eventId },
      )
      return m.length > 0
    }

    function especificacoesDe(projectId) {
      return $app.findRecordsByFilter('rd_specifications', 'project_id = {:p}', '', 10, 0, {
        p: projectId,
      }).length
    }

    // ============================================================
    // RD01 — oficializar GP → elegível avança
    // ============================================================
    {
      const car = mkCareer('QA_RD01')
      const proj = mkProjeto(car, 'QA_RD01_Proj', 8000000, 4)
      const ev = mkEvent(car, 'QA_RD01_GP', 1, 'GP')
      const caixaAntes = caixaDe(car)
      encerrar(ev.id)
      const e1 = estadoDoProjeto(proj)
      const caixaDepois = caixaDe(car)
      item(
        'RD01',
        'Oficializar GP avança projeto elegível (parcela consumida, progresso, marca)',
        e1.restantes === 3 &&
          e1.parcelas === 1 &&
          e1.progresso === 25 &&
          caixaAntes - caixaDepois === 2000000 &&
          marcaExiste(car, ev),
        'rodadas 4->' +
          e1.restantes +
          '; parcelas=' +
          e1.parcelas +
          '; progresso=' +
          e1.progresso +
          '%; caixa delta=' +
          (caixaAntes - caixaDepois) +
          '; marca=' +
          marcaExiste(car, ev),
      )
    }

    // ============================================================
    // RD02 — reprocessar mesmo GP não duplica
    // ============================================================
    {
      const car = mkCareer('QA_RD02')
      const proj = mkProjeto(car, 'QA_RD02_Proj', 4000000, 2)
      const ev = mkEvent(car, 'QA_RD02_GP', 2, 'GP')
      encerrar(ev.id)
      const antes = estadoDoProjeto(proj)
      const caixa1 = caixaDe(car)
      // regravar o evento (recarga): o instante já foi fixado, não refaz
      const ev2 = $app.findRecordById('season_events', ev)
      ev2.set('track_name', 'QA_RD02_GP_reload')
      $app.save(ev2)
      // e uma reexecução direta do processador também não pode duplicar
      const ev3 = $app.findRecordById('season_events', ev)
      ev3.set('status', 'COMPLETED')
      ev3.set('official_closed_at', new Date(Date.now() + 9000).toISOString())
      ev3.set(
        'original_official_closed_at',
        $app.findRecordById('season_events', ev).get('official_closed_at'),
      )
      $app.save(ev3)
      const depois = estadoDoProjeto(proj)
      const caixa2 = caixaDe(car)
      item(
        'RD02',
        'Reprocessar o mesmo GP não avança nem cobra de novo',
        antes.restantes === depois.restantes &&
          antes.parcelas === depois.parcelas &&
          caixa1 === caixa2 &&
          antes.progresso === depois.progresso,
        'rodadas ' +
          antes.restantes +
          '->' +
          depois.restantes +
          '; parcelas ' +
          antes.parcelas +
          '->' +
          depois.parcelas +
          '; progresso ' +
          antes.progresso +
          '->' +
          depois.progresso +
          '; caixa ' +
          caixa1 +
          '->' +
          caixa2,
      )
    }

    // ============================================================
    // RD03 — Sprint não consome parcela
    // ============================================================
    {
      const car = mkCareer('QA_RD03')
      const proj = mkProjeto(car, 'QA_RD03_Proj', 4000000, 2)
      const ev = mkEvent(car, 'QA_RD03_SPRINT', 3, 'SPRINT')
      const caixaAntes = caixaDe(car)
      encerrar(ev.id)
      const e1 = estadoDoProjeto(proj)
      const caixaDepois = caixaDe(car)
      item(
        'RD03',
        'Oficializar Sprint não consome parcela (regra vigente)',
        e1.restantes === 2 && e1.parcelas === 0 && caixaAntes === caixaDepois,
        'rodadas=' +
          e1.restantes +
          ' (intacto); parcelas=' +
          e1.parcelas +
          '; caixa delta=' +
          (caixaAntes - caixaDepois),
      )
    }

    // ============================================================
    // RD04 — T2 em 50% travado retoma com parcelas pendentes corretas
    // ============================================================
    {
      const car = mkCareer('QA_RD04')
      const proj = mkProjetoT2Parado(car, 'QA_RD04_T2')
      const ev = mkEvent(car, 'QA_RD04_GP', 4, 'GP')
      const caixaAntes = caixaDe(car)
      encerrar(ev.id)
      const e1 = estadoDoProjeto(proj)
      const caixaDepois = caixaDe(car)
      item(
        'RD04',
        'T2 travado em 50% retoma: parcela pendente consumida corretamente',
        e1.restantes === 2 &&
          e1.parcelas === 3 &&
          e1.progresso === 75 &&
          caixaAntes - caixaDepois === 1250000,
        'rodadas 0->' +
          e1.restantes +
          '; parcelas 2->' +
          e1.parcelas +
          ' (a 3ª de 4); progresso 50->' +
          e1.progresso +
          '%; caixa delta=' +
          (caixaAntes - caixaDepois),
      )
    }

    // ============================================================
    // RD05 — T1 reservado inicia conforme elegibilidade
    // ============================================================
    {
      const car = mkCareer('QA_RD05')
      const proj = mkProjetoT1Reservado(car, 'QA_RD05_T1', 4000000)
      const ev = mkEvent(car, 'QA_RD05_GP', 5, 'GP')
      encerrar(ev.id)
      const e1 = estadoDoProjeto(proj)
      item(
        'RD05',
        'T1 RESERVED inicia no próximo GP conforme elegibilidade',
        e1.restantes === 7 &&
          e1.parcelas === 1 &&
          e1.progresso > 0 &&
          e1.statusCanon !== 'RESERVED',
        'rodadas 8->' +
          e1.restantes +
          '; parcelas=' +
          e1.parcelas +
          '; progresso=' +
          e1.progresso +
          '%; status=' +
          e1.statusCanon,
      )
    }

    // ============================================================
    // RD06 — concluir projeto gera especificação uma única vez
    // ============================================================
    {
      const car = mkCareer('QA_RD06')
      const proj = mkProjeto(car, 'QA_RD06_Proj', 8000000, 2)
      const evA = mkEvent(car, 'QA_RD06_GP_A', 6, 'GP')
      encerrar(evA.id)
      const evB = mkEvent(car, 'QA_RD06_GP_B', 7, 'GP')
      encerrar(evB.id)
      const e1 = estadoDoProjeto(proj)
      const specsPrimeira = especificacoesDe(proj)
      // regravar o último encerramento: nenhuma especificação nova
      const evB2 = $app.findRecordById('season_events', evB)
      evB2.set('track_name', 'QA_RD06_GP_B_reload')
      $app.save(evB2)
      const specsSegunda = especificacoesDe(proj)
      item(
        'RD06',
        'Projeto concluído gera especificação técnica uma única vez',
        e1.progresso >= 100 && e1.restantes === 0 && specsPrimeira === 1 && specsSegunda === 1,
        'progresso=' +
          e1.progresso +
          '%; rodadas=' +
          e1.restantes +
          '; especificações=' +
          specsPrimeira +
          '->' +
          specsSegunda,
      )
    }

    // ============================================================
    // RD07 — falha no processamento: rollback e retomada
    // ============================================================
    {
      const car = mkCareer('QA_RD07')
      const proj = mkProjeto(car, 'QA_RD07_Proj', 8000000, 4)
      const st = $app.findRecordsByFilter('career_state', 'career_id = {:c}', '', 1, 0, {
        c: car,
      })[0]
      st.set('cash_balance', 1000) // caixa insuficiente: parcela é recusada
      $app.save(st)
      const ev = mkEvent(car, 'QA_RD07_GP', 8, 'GP')
      encerrar(ev.id)
      const e1 = estadoDoProjeto(proj)
      const caixa = caixaDe(car)
      const evDepois = $app.findRecordById('season_events', ev)
      const esportivoPreservado =
        String(evDepois.get('status') || '') === 'COMPLETED' &&
        String(evDepois.get('official_closed_at') || '') !== '' &&
        !marcaExiste(car, ev)
      // retomada: caixa reposta, próximo GP processa normalmente
      st = $app.findRecordsByFilter('career_state', 'career_id = {:c}', '', 1, 0, { c: car })[0]
      st.set('cash_balance', 200000000)
      $app.save(st)
      const ev2 = mkEvent(car, 'QA_RD07_GP_B', 9, 'GP')
      encerrar(ev2.id)
      const e2 = estadoDoProjeto(proj)
      item(
        'RD07',
        'Falha no processamento faz rollback seguro e retoma no GP seguinte',
        e1.restantes === 4 &&
          e1.parcelas === 0 &&
          esportivoPreservado &&
          e2.restantes === 3 &&
          e2.parcelas === 1,
        'após falha: rodadas=' +
          e1.restantes +
          ', parcelas=' +
          e1.parcelas +
          ', caixa=' +
          caixa +
          ', esportivo preservado=' +
          esportivoPreservado +
          '; após repor caixa: rodadas=' +
          e2.restantes +
          ', parcelas=' +
          e2.parcelas,
      )
    }

    // ============================================================
    // RD08 — carreiras diferentes processam isoladas
    // ============================================================
    {
      const carA = mkCareer('QA_RD08_A')
      const carB = mkCareer('QA_RD08_B')
      const projA = mkProjeto(carA, 'QA_RD08_ProjA', 4000000, 2)
      const projB = mkProjeto(carB, 'QA_RD08_ProjB', 4000000, 2)
      const evA = mkEvent(carA, 'QA_RD08_GP_A', 10, 'GP')
      encerrar(evA.id)
      const ea = estadoDoProjeto(projA)
      const eb = estadoDoProjeto(projB)
      const caixaA = caixaDe(carA)
      const caixaB = caixaDe(carB)
      item(
        'RD08',
        'Carreiras diferentes processam isoladamente',
        ea.restantes === 1 &&
          ea.parcelas === 1 &&
          eb.restantes === 2 &&
          eb.parcelas === 0 &&
          caixaB === 200000000,
        'carreira A: rodadas=' +
          ea.restantes +
          ', parcelas=' +
          ea.parcelas +
          ', caixa=' +
          caixaA +
          '; carreira B: rodadas=' +
          eb.restantes +
          ', parcelas=' +
          eb.parcelas +
          ', caixa=' +
          caixaB,
      )
    }
  } catch (err) {
    item('RD02-ERRO', 'Falha na execução da suíte', false, String(err))
  } finally {
    try {
      const ord = ['rd_gp_processing_marks', 'rd_specifications', 'rd_projects', 'career_state']
      for (let i = 0; i < criados.careers.length; i++) {
        const cid = criados.careers[i]
        for (let j = 0; j < ord.length; j++) {
          let regs = []
          try {
            regs = $app.findRecordsByFilter(ord[j], 'career_id = {:c}', '', 500, 0, { c: cid })
          } catch (_) {
            continue
          }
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
    suite: 'RD02-HOMOLOG',
    total: resultados.length,
    executedCount: executados.length,
    passedCount: passou,
    allPassed: passou === executados.length,
    results: resultados,
  })
})
