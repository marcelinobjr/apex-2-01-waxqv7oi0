/// <reference path="../pb_data/types.d.ts" />

/**
 * RD-V2-M1C-B — selftest do processamento oficial por GP.
 *
 * POST /backend/v1/qa/rd-m1c-b
 *
 * Prova, em fixtures efêmeras (prefixo QA_M1CB_, tudo apagado no finally):
 *   1. avanço único por GP oficial
 *   2. reprocessamento sem novo débito
 *   3. sprint não avança
 *   4. evento não homologado não avança (sem fecho e sem prova)
 *   5. isolamento entre projetos, equipes e temporadas
 *   6. ausência de progresso retroativo
 *   7. legado não é processado (nenhum duplo caminho)
 *   8. rollback integral
 *   9. conclusão financeira exata
 *  10. recuperação após interrupção
 *
 * ORDEM TEMPORAL: todo projeto é criado ANTES do encerramento do GP que vai
 * consumi-lo, e o encerramento é datado 5s no futuro para que a comparação
 * (created <= official_closed_at) seja inequívoca. Isso NÃO enfraquece a
 * proteção contra progresso retroativo — o cenário 6 a prova com data de
 * 2026-01-01 e o projeto nascendo depois.
 *
 * Toda a lógica inline (JSVM executa cada callback em pool separado).
 */

routerAdd('POST', '/backend/v1/qa/rd-m1c-b', (c) => {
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
  const resultados = []
  function item(id, nome, passou, detalhe) {
    resultados.push({ id: id, name: nome, executed: true, passed: passou, detail: detalhe || '' })
  }

  const criados = {
    users: [],
    careers: [],
    states: [],
    projects: [],
    events: [],
    evidence: [],
    seasons: [],
  }

  let authToken = ''

  function chamarProcessador(careerId, eventId) {
    let res = null
    try {
      res = $http.send({
        url: baseUrl + '/backend/v1/rd/gp/process',
        method: 'POST',
        timeout: 90,
        headers: {
          'Content-Type': 'application/json',
          Authorization: authToken,
          'x-apex-qa-token': qaEsperado,
        },
        body: JSON.stringify({ career_id: careerId, event_id: eventId, _qa_token: qaEsperado }),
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

  // Chama as rotas financeiras REAIS de rd_finance_v2 (reserva e consumo).
  function chamarFinanceiro(path, corpo) {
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

  function estadoDe(careerId) {
    const st = $app.findRecordsByFilter('career_state', 'career_id = {:c}', '', 1, 0, {
      c: careerId,
    })
    return st.length ? st[0] : null
  }
  function num(careerId, campo) {
    const st = estadoDe(careerId)
    return st ? Math.floor(Number(st.get(campo) || 0)) : -1
  }
  function rodadas(projId) {
    return Number($app.findRecordById('rd_projects', projId).get('rounds_remaining') || 0)
  }

  // temporada por carreira (unique: career_id + year). Declarada antes dos
  // helpers: mkState e mkEvent dependem dela.
  const seasonsPorCarreira = {}

  try {
    const sufixo = Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
    const usersCol = $app.findCollectionByNameOrId('users')
    const user = new Record(usersCol)
    user.setEmail('qa_m1cb_' + sufixo + '@apex-test.invalid')
    user.setPassword('QaM1cb!' + sufixo)
    user.setVerified(true)
    user.set('name', 'QA-M1C-B')
    user.set('role', 'PLAYER')
    $app.save(user)
    criados.users.push(user.id)
    authToken = user.newAuthToken()

    function mkSeason(career, year) {
      const col = $app.findCollectionByNameOrId('seasons')
      const rec = new Record(col)
      rec.set('career_id', career.id)
      rec.set('user_id', user.id)
      rec.set('year', year)
      rec.set('status', 'ACTIVE')
      rec.set('current_round', 1)
      rec.set('total_rounds', 24)
      $app.save(rec)
      criados.seasons.push(rec.id)
      seasonsPorCarreira[career.id] = rec
      return rec
    }
    function mkCareer(nome, team) {
      const col = $app.findCollectionByNameOrId('careers')
      const rec = new Record(col)
      rec.set('user_id', user.id)
      rec.set('name', nome)
      rec.set('initial_year', 2026)
      rec.set('current_year', 2026)
      rec.set('universe_type', 'REAL')
      rec.set('manager_archetype_id', 'balanced')
      rec.set('managed_team_id', team)
      rec.set('managed_team_power_factor', 100)
      rec.set('master_seed', 'qa_m1cb_' + sufixo)
      rec.set('rules_frozen', { financialCapAmount: 135000000, qa_dev_env: true })
      $app.save(rec)
      criados.careers.push(rec.id)
      mkSeason(rec, 2026)
      return rec
    }
    function mkState(career) {
      const col = $app.findCollectionByNameOrId('career_state')
      const rec = new Record(col)
      rec.set('career_id', career.id)
      rec.set('user_id', user.id)
      rec.set('cash_balance', 200000000)
      rec.set('cost_cap_budget', 135000000)
      rec.set('cost_cap_spent', 0)
      rec.set('team_morale', 75)
      rec.set('sponsor_income_annual', 40000000)
      rec.set('contracts_ledger', [])
      rec.set('reserved_cash', 0)
      rec.set('reserved_cost_cap', 0)
      rec.set('facilities_state', {
        design_center: 2,
        cfd_cluster: 2,
        wind_tunnel: 2,
        factory: 2,
      })
      $app.save(rec)
      criados.states.push(rec.id)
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
      rec.set('project_seed', 'QA_M1CB_SEED_' + nome)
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
    // season_events: circuit_id, track_name, country_code e status são
    // obrigatórios; o índice único é (season_id, round). Não existe `name` nem
    // `event_type` — o rótulo vai em track_name e o formato em weekend_format.
    function mkEvent(career, nome, oficial, tipo, roundEv) {
      const col = $app.findCollectionByNameOrId('season_events')
      const rec = new Record(col)
      rec.set('career_id', career.id)
      rec.set('season_id', seasonsPorCarreira[career.id].id)
      rec.set('user_id', user.id)
      rec.set('round', roundEv || 1)
      rec.set('circuit_id', 'qa_circuit')
      rec.set('track_name', nome)
      rec.set('country_code', 'BR')
      rec.set('status', 'COMPLETED')
      rec.set('weekend_format', tipo || 'GP')
      if (oficial) rec.set('official_closed_at', oficial)
      $app.save(rec)
      criados.events.push(rec.id)
      return rec
    }
    function mkEvidencia(career, eventId, quando, round) {
      const col = $app.findCollectionByNameOrId('industrial_event_close_evidence')
      const rec = new Record(col)
      rec.set('career_id', career.id)
      rec.set('user_id', user.id)
      rec.set('season_id', seasonsPorCarreira[career.id].id)
      rec.set('event_id', eventId)
      rec.set('season_year', 2026)
      rec.set('round', round || 1)
      rec.set('gp_id', String(round || 1))
      rec.set('official_closed_at', quando)
      rec.set('evidence_source', 'QA_M1CB_SELFTEST')
      $app.save(rec)
      criados.evidence.push(rec.id)
      return rec
    }

    // ============================================================
    // CENÁRIO BASE
    // ============================================================
    const mcAtual = mkCareer('QA_M1CB_A', 'team_m1cb')
    mkState(mcAtual)
    const agora = new Date(Date.now() + 5000).toISOString()
    const projBase = mkProject(mcAtual, 'QA_M1CB_ProjBase', 8000000, 4, 'v2')
    const gpOk = mkEvent(mcAtual, 'QA_M1CB_GP_01', agora, 'GP', 1)
    mkEvidencia(mcAtual, gpOk.id, agora, 1)

    // ---------------- 1. AVANÇO ÚNICO POR GP OFICIAL ----------------
    {
      const r = chamarProcessador(mcAtual.id, gpOk.id)
      const restantes = rodadas(projBase.id)
      const parcelou = num(mcAtual.id, 'cash_balance') < 200000000
      item(
        'M1C-B-01',
        'Avanço único por GP oficial encerrado',
        r.status === 200 && r.json && r.json.processados === 1 && restantes === 3 && parcelou,
        'HTTP ' +
          r.status +
          '; processados=' +
          (r.json ? r.json.processados : '?') +
          '; rodadas restantes=' +
          restantes +
          ' (esperado 3); caixa debitado=' +
          parcelou,
      )
    }

    // ---------------- 2. REPROCESSAMENTO SEM NOVO DÉBITO ----------------
    {
      const caixaAntes = num(mcAtual.id, 'cash_balance')
      const r = chamarProcessador(mcAtual.id, gpOk.id)
      const caixaDepois = num(mcAtual.id, 'cash_balance')
      const rest = rodadas(projBase.id)
      const replay =
        r.json && r.json.detalhe_processados && r.json.detalhe_processados[0]
          ? r.json.detalhe_processados[0].replay
          : '?'
      item(
        'M1C-B-02',
        'Reprocessamento não avança nem debita de novo',
        r.status === 200 && caixaDepois === caixaAntes && rest === 3 && replay === true,
        'caixa ' + caixaAntes + ' -> ' + caixaDepois + '; rodadas=' + rest + '; replay=' + replay,
      )
    }

    // ---------------- 3. SPRINT NÃO AVANÇA ----------------
    {
      const sprint = mkEvent(mcAtual, 'QA_M1CB_SPRINT', agora, 'SPRINT', 2)
      mkEvidencia(mcAtual, sprint.id, agora, 2)
      const antes = rodadas(projBase.id)
      const r = chamarProcessador(mcAtual.id, sprint.id)
      const depois = rodadas(projBase.id)
      item(
        'M1C-B-03',
        'Sprint não avança a pesquisa',
        r.status === 422 && antes === depois,
        'HTTP ' +
          r.status +
          ' (' +
          (r.json && r.json.error) +
          '); rodadas ' +
          antes +
          ' -> ' +
          depois,
      )
    }

    // ---------------- 4. EVENTO NÃO HOMOLOGADO NÃO AVANÇA ----------------
    {
      const solto = mkEvent(mcAtual, 'QA_M1CB_GP_SEM_FECHO', null, 'GP', 3)
      const antes = rodadas(projBase.id)
      const r = chamarProcessador(mcAtual.id, solto.id)
      const depois = rodadas(projBase.id)
      item(
        'M1C-B-04a',
        'GP sem encerramento oficial não avança',
        r.status === 422 && antes === depois,
        'HTTP ' + r.status + ' (' + (r.json && r.json.error) + ')',
      )

      const backfill = mkEvent(mcAtual, 'QA_M1CB_GP_BACKFILL', agora, 'GP', 4)
      const antes2 = rodadas(projBase.id)
      const r2 = chamarProcessador(mcAtual.id, backfill.id)
      const depois2 = rodadas(projBase.id)
      item(
        'M1C-B-04b',
        'GP com instante de backfill e SEM prova real é inelegível',
        r2.status === 422 &&
          r2.json &&
          r2.json.error === 'SEM_PROVA_ENCERRAMENTO' &&
          antes2 === depois2,
        'HTTP ' + r2.status + ' (' + (r2.json && r2.json.error) + ')',
      )
    }

    // ---------------- 5. ISOLAMENTO ----------------
    {
      const mcB = mkCareer('QA_M1CB_B', 'team_m1cb_outra')
      mkState(mcB)
      const projB = mkProject(mcB, 'QA_M1CB_ProjB', 4000000, 2, 'v2')
      const gpB = mkEvent(mcB, 'QA_M1CB_GP_B', agora, 'GP', 1)
      mkEvidencia(mcB, gpB.id, agora, 1)
      const r = chamarProcessador(mcB.id, gpB.id)
      const a = rodadas(projBase.id)
      const b = rodadas(projB.id)
      item(
        'M1C-B-05',
        'Isolamento entre carreiras/equipes: o GP de B não move o projeto de A',
        r.status === 200 && r.json.processados === 1 && a === 3 && b === 1,
        'A rodadas=' + a + ' (esperado 3); B rodadas=' + b + ' (esperado 1)',
      )
    }

    // ---------------- 6. SEM PROGRESSO RETROATIVO ----------------
    {
      const gpAntigo = mkEvent(mcAtual, 'QA_M1CB_GP_ANTIGO', '2026-01-01T00:00:00.000Z', 'GP', 5)
      mkEvidencia(mcAtual, gpAntigo.id, '2026-01-01T00:00:00.000Z', 5)
      const novo = mkProject(mcAtual, 'QA_M1CB_ProjNovo', 4000000, 2, 'v2')
      const r = chamarProcessador(mcAtual.id, gpAntigo.id)
      const recusado =
        r.json &&
        r.json.detalhe_recusados &&
        r.json.detalhe_recusados.some(function (x) {
          return x.projeto === novo.id && x.motivo === 'criado_apos_encerramento'
        })
      item(
        'M1C-B-06',
        'Projeto criado após o GP não recebe progresso retroativo',
        !!recusado && rodadas(novo.id) === 2,
        'rodadas do projeto novo=' + rodadas(novo.id) + ' (esperado 2); recusado=' + !!recusado,
      )
    }

    // ---------------- 7. LEGADO NÃO É PROCESSADO ----------------
    {
      const legado = mkProject(mcAtual, 'QA_M1CB_ProjLegado', 4000000, 2, 'legacy')
      const gpNovo = mkEvent(mcAtual, 'QA_M1CB_GP_03', agora, 'GP', 6)
      mkEvidencia(mcAtual, gpNovo.id, agora, 6)
      const r = chamarProcessador(mcAtual.id, gpNovo.id)
      const ignorado =
        r.json &&
        r.json.detalhe_ignorados &&
        r.json.detalhe_ignorados.some(function (x) {
          return x.projeto === legado.id && x.motivo === 'legacy'
        })
      item(
        'M1C-B-07',
        'Projeto legado é ignorado pelo V2 (nenhum processamento duplo)',
        !!ignorado && rodadas(legado.id) === 2,
        'legado rodadas=' + rodadas(legado.id) + ' (esperado 2, intocado); ignorado=' + !!ignorado,
      )
    }

    // ---------------- 8. ROLLBACK INTEGRAL ----------------
    {
      const mcC = mkCareer('QA_M1CB_C_pobre', 'team_m1cb_c')
      const stC = mkState(mcC)
      stC.set('cash_balance', 1000) // insuficiente para a parcela de 2M
      $app.save(stC)
      const projC = mkProject(mcC, 'QA_M1CB_ProjC', 8000000, 4, 'v2')
      // A reserva é do PROJETO; sem ela o consumo falharia por outro motivo e o
      // teste não provaria o rollback que se quer provar (caixa insuficiente).
      chamarFinanceiro('/backend/v1/rd/finance/reserve', {
        career_id: mcC.id,
        project_id: projC.id,
        amount: 8000000,
      })
      const gpC = mkEvent(mcC, 'QA_M1CB_GP_C', agora, 'GP', 1)
      mkEvidencia(mcC, gpC.id, agora, 1)
      const r = chamarProcessador(mcC.id, gpC.id)
      const pc = $app.findRecordById('rd_projects', projC.id)
      const marcas = $app.findRecordsByFilter(
        'rd_gp_processing_marks',
        'project_id = {:p}',
        '',
        5,
        0,
        { p: projC.id },
      )
      const recibos = $app.findRecordsByFilter('career_receipts', 'career_id = {:c}', '', 5, 0, {
        c: mcC.id,
      })
      const ok =
        rodadas(projC.id) === 4 &&
        Math.floor(Number(pc.get('spent_cash') || 0)) === 0 &&
        marcas.length === 0 &&
        recibos.length === 0 &&
        num(mcC.id, 'cash_balance') === 1000
      item(
        'M1C-B-08',
        'Rollback integral quando a parcela não cabe no caixa',
        ok,
        'rodadas=' +
          rodadas(projC.id) +
          ' (esperado 4); spent=' +
          Math.floor(Number(pc.get('spent_cash') || 0)) +
          '; marcas=' +
          marcas.length +
          '; recibos=' +
          recibos.length +
          '; caixa=' +
          num(mcC.id, 'cash_balance'),
      )
    }

    // ---------------- 9. CONCLUSÃO FINANCEIRA EXATA ----------------
    // Cenário canônico: 8M em 4 GPs = 4 parcelas de 2M; teto consumido 8M;
    // reserva final zero; projeto COMPLETED; reprocessar não move nada.
    {
      const mcD = mkCareer('QA_M1CB_D', 'team_m1cb_d')
      mkState(mcD)
      const projD = mkProject(mcD, 'QA_M1CB_ProjD', 8000000, 4, 'v2')

      // reserva os 8M ANTES: é ela que o processador consome parcela a parcela
      chamarFinanceiro('/backend/v1/rd/finance/reserve', {
        career_id: mcD.id,
        project_id: projD.id,
        amount: 8000000,
      })

      const caixaInicial = num(mcD.id, 'cash_balance')
      const tetoInicial = num(mcD.id, 'cost_cap_spent')
      const diagGp = []
      let ultimoId = ''
      for (let g = 1; g <= 4; g++) {
        const quando = new Date(Date.now() + 5000).toISOString()
        const evGp = mkEvent(mcD, 'QA_M1CB_GP_D' + g, quando, 'GP', g)
        mkEvidencia(mcD, evGp.id, quando, g)
        const rG = chamarProcessador(mcD.id, evGp.id)
        ultimoId = evGp.id
        diagGp.push({
          g: g,
          status: rG.status,
          proc: rG.json && rG.json.processados,
          recusados: rG.json && rG.json.detalhe_recusados ? rG.json.detalhe_recusados : [],
        })
      }
      // reprocessa o último GP: não pode avançar nem debitar
      const caixaAntesReplay = num(mcD.id, 'cash_balance')
      chamarProcessador(mcD.id, ultimoId)
      const caixaDepoisReplay = num(mcD.id, 'cash_balance')

      const pd = $app.findRecordById('rd_projects', projD.id)
      const spentD = Math.floor(Number(pd.get('spent_cash') || 0))
      const restD = rodadas(projD.id)
      const caixaFinal = num(mcD.id, 'cash_balance')
      const tetoFinal = num(mcD.id, 'cost_cap_spent')
      const resCashFinal = num(mcD.id, 'reserved_cash')
      const resCapFinal = num(mcD.id, 'reserved_cost_cap')
      const marcas = $app.findRecordsByFilter(
        'rd_gp_processing_marks',
        'project_id = {:p}',
        '',
        10,
        0,
        { p: projD.id },
      )

      const ok =
        spentD === 8000000 &&
        restD === 0 &&
        caixaInicial - caixaFinal === 8000000 &&
        tetoFinal - tetoInicial === 8000000 &&
        resCashFinal === 0 &&
        resCapFinal === 0 &&
        String(pd.get('status_canonical')) === 'COMPLETED' &&
        marcas.length === 4 &&
        caixaDepoisReplay === caixaAntesReplay

      item(
        'M1C-B-09',
        'Conclusão financeira exata: 4 GPs de 2M = 8M, teto 8M, reserva zero, COMPLETED',
        ok,
        'spent=' +
          spentD +
          '/8000000; rodadas=' +
          restD +
          '; caixa delta=' +
          (caixaInicial - caixaFinal) +
          '/8000000; teto delta=' +
          (tetoFinal - tetoInicial) +
          '/8000000; reserva caixa=' +
          resCashFinal +
          ' teto=' +
          resCapFinal +
          '; status=' +
          pd.get('status_canonical') +
          '; marcas=' +
          marcas.length +
          '/4; replay estavel=' +
          (caixaDepoisReplay === caixaAntesReplay) +
          '; diag=' +
          JSON.stringify(diagGp),
      )
    }

    // ---------------- 10. RECUPERAÇÃO APÓS INTERRUPÇÃO ----------------
    {
      const mcE = mkCareer('QA_M1CB_E', 'team_m1cb_e')
      mkState(mcE)
      const projE = mkProject(mcE, 'QA_M1CB_ProjE', 4000000, 2, 'v2')
      chamarFinanceiro('/backend/v1/rd/finance/reserve', {
        career_id: mcE.id,
        project_id: projE.id,
        amount: 4000000,
      })
      const quando = new Date(Date.now() + 5000).toISOString()
      const gpE = mkEvent(mcE, 'QA_M1CB_GP_E', quando, 'GP', 1)
      mkEvidencia(mcE, gpE.id, quando, 1)
      const r1 = chamarProcessador(mcE.id, gpE.id)
      const caixa1 = num(mcE.id, 'cash_balance')
      const r2 = chamarProcessador(mcE.id, gpE.id)
      const r3 = chamarProcessador(mcE.id, gpE.id)
      const caixa2 = num(mcE.id, 'cash_balance')
      const marcas = $app.findRecordsByFilter(
        'rd_gp_processing_marks',
        'project_id = {:p}',
        '',
        5,
        0,
        { p: projE.id },
      )
      const ok =
        r1.status === 200 &&
        r2.status === 200 &&
        r3.status === 200 &&
        caixa1 === caixa2 &&
        marcas.length === 1 &&
        rodadas(projE.id) === 1
      item(
        'M1C-B-10',
        'Recuperação segura: reprocessar não duplica marca nem débito',
        ok,
        'caixa estavel=' +
          (caixa1 === caixa2) +
          '; marcas=' +
          marcas.length +
          ' (esperado 1); rodadas=' +
          rodadas(projE.id) +
          ' (esperado 1)',
      )
    }
  } catch (err) {
    item('M1C-B-ERRO', 'Falha na execução da suíte', false, String(err))
  } finally {
    try {
      const ordenado = [
        ['rd_gp_processing_marks', 'career_id'],
        ['rd_projects', 'career_id'],
        ['career_receipts', 'career_id'],
        ['career_state', 'career_id'],
      ]
      for (let i = 0; i < criados.careers.length; i++) {
        const cid = criados.careers[i]
        for (let j = 0; j < ordenado.length; j++) {
          const regs = $app.findRecordsByFilter(
            ordenado[j][0],
            ordenado[j][1] + ' = {:c}',
            '',
            500,
            0,
            { c: cid },
          )
          for (const r of regs) {
            try {
              $app.delete(r)
            } catch (_) {}
          }
        }
      }
      for (const id of criados.events) {
        try {
          $app.delete($app.findRecordById('season_events', id))
        } catch (_) {}
      }
      for (const id of criados.evidence) {
        try {
          $app.delete($app.findRecordById('industrial_event_close_evidence', id))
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

  const passou = resultados.filter(function (r) {
    return r.passed
  }).length
  return c.json(200, {
    suite: 'RD-V2-M1C-B',
    total: resultados.length,
    executedCount: resultados.length,
    passedCount: passou,
    allPassed: passou === resultados.length,
    results: resultados,
  })
})
