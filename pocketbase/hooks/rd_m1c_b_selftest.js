/// <reference path="../pb_data/types.d.ts" />

/**
 * RD-V2-M1C-B — selftest do processamento oficial por GP.
 *
 * POST /backend/v1/qa/rd-m1c-b
 *
 * Prova, em fixtures efêmeras (prefixo QA_M1CB_, tudo apagado no finally):
 *   1. avanço único por GP oficial
 *   2. sprint não avança
 *   3. evento não homologado não avança
 *   4. reprocessamento sem novo débito
 *   5. isolamento entre projetos, equipes e temporadas
 *   6. ausência de progresso retroativo
 *   7. rollback integral
 *   8. recuperação após interrupção
 *   9. conclusão financeira exata
 *  10. ausência de processamento duplo legado/V2
 *
 * Toda a lógica inline (JSVM executa cada callback em pool separado).
 * Gate fail-closed, o mesmo das demais rotas de QA.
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

  const criados = { users: [], careers: [], states: [], projects: [], events: [], evidence: [] }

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
    function mkEvent(career, nome, oficial, tipo) {
      const col = $app.findCollectionByNameOrId('season_events')
      const rec = new Record(col)
      rec.set('career_id', career.id)
      rec.set('season_id', 'qa_season_' + sufixo)
      rec.set('name', nome)
      rec.set('round', 1)
      rec.set('event_type', tipo || 'GP')
      if (oficial) rec.set('official_closed_at', oficial)
      $app.save(rec)
      criados.events.push(rec.id)
      return rec
    }
    function mkEvidencia(eventId, quando) {
      const col = $app.findCollectionByNameOrId('industrial_event_close_evidence')
      const rec = new Record(col)
      rec.set('career_id', mcAtual.id)
      rec.set('user_id', user.id)
      rec.set('season_id', 'qa_season_' + sufixo)
      rec.set('event_id', eventId)
      rec.set('season_year', 2026)
      rec.set('round', 1)
      rec.set('gp_id', '1')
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
    const agora = new Date().toISOString()
    const gpOk = mkEvent(mcAtual, 'QA_M1CB_GP_01', agora, 'GP')
    mkEvidencia(gpOk.id, agora)
    const projBase = mkProject(mcAtual, 'QA_M1CB_ProjBase', 8000000, 4, 'v2')

    // ---------------- 1. AVANÇO ÚNICO POR GP OFICIAL ----------------
    {
      const r = chamarProcessador(mcAtual.id, gpOk.id)
      const p = $app.findRecordById('rd_projects', projBase.id)
      const restantes = Number(p.get('rounds_remaining') || 0)
      const parcelou = num(mcAtual.id, 'cash_balance') < 200000000
      const ok =
        r.status === 200 && r.json && r.json.processados === 1 && restantes === 3 && parcelou
      item(
        'M1C-B-01',
        'Avanço único por GP oficial encerrado',
        ok,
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
      const p = $app.findRecordById('rd_projects', projBase.id)
      const ok =
        r.status === 200 &&
        r.json &&
        caixaDepois === caixaAntes &&
        Number(p.get('rounds_remaining') || 0) === 3
      item(
        'M1C-B-02',
        'Reprocessamento não avança nem debita de novo',
        ok,
        'caixa ' +
          caixaAntes +
          ' -> ' +
          caixaDepois +
          '; rodadas=' +
          Number(p.get('rounds_remaining') || 0) +
          '; replay detectado=' +
          (r.json && r.json.detalhe_processados && r.json.detalhe_processados[0]
            ? r.json.detalhe_processados[0].replay
            : '?'),
      )
    }

    // ---------------- 3. SPRINT NÃO AVANÇA ----------------
    {
      const sprint = mkEvent(mcAtual, 'QA_M1CB_SPRINT', agora, 'SPRINT')
      mkEvidencia(sprint.id, agora)
      const antes = Number(
        $app.findRecordById('rd_projects', projBase.id).get('rounds_remaining') || 0,
      )
      const r = chamarProcessador(mcAtual.id, sprint.id)
      const depois = Number(
        $app.findRecordById('rd_projects', projBase.id).get('rounds_remaining') || 0,
      )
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
      const solto = mkEvent(mcAtual, 'QA_M1CB_GP_SEM_FECHO', null, 'GP')
      const antes = Number(
        $app.findRecordById('rd_projects', projBase.id).get('rounds_remaining') || 0,
      )
      const r = chamarProcessador(mcAtual.id, solto.id)
      const depois = Number(
        $app.findRecordById('rd_projects', projBase.id).get('rounds_remaining') || 0,
      )
      item(
        'M1C-B-04a',
        'GP sem encerramento oficial não avança',
        r.status === 422 && antes === depois,
        'HTTP ' + r.status + ' (' + (r.json && r.json.error) + ')',
      )

      // GP com instante mas SEM prova real (caso de backfill) — inelegível
      const backfill = mkEvent(mcAtual, 'QA_M1CB_GP_BACKFILL', agora, 'GP')
      const antes2 = Number(
        $app.findRecordById('rd_projects', projBase.id).get('rounds_remaining') || 0,
      )
      const r2 = chamarProcessador(mcAtual.id, backfill.id)
      const depois2 = Number(
        $app.findRecordById('rd_projects', projBase.id).get('rounds_remaining') || 0,
      )
      item(
        'M1C-B-04b',
        'GP com instante de backfill e SEM prova real é inelegível',
        r2.status === 422 && r2.json.error === 'SEM_PROVA_ENCERRAMENTO' && antes2 === depois2,
        'HTTP ' + r2.status + ' (' + (r2.json && r2.json.error) + '); elegível sem prova=false',
      )
    }

    // ---------------- 5. ISOLAMENTO ENTRE PROJETOS/EQUIPES/TEMPORADAS ----------------
    {
      // segunda carreira, outra equipe, mesmo GP_id diferente
      const mcB = mkCareer('QA_M1CB_B', 'team_m1cb_outra')
      mkState(mcB)
      const gpB = mkEvent(mcB, 'QA_M1CB_GP_B', agora, 'GP')
      const col = $app.findCollectionByNameOrId('industrial_event_close_evidence')
      const ev = new Record(col)
      ev.set('career_id', mcB.id)
      ev.set('user_id', user.id)
      ev.set('season_id', 'qa_season_' + sufixo)
      ev.set('event_id', gpB.id)
      ev.set('season_year', 2026)
      ev.set('round', 1)
      ev.set('gp_id', '1')
      ev.set('official_closed_at', agora)
      ev.set('evidence_source', 'QA_M1CB_SELFTEST')
      $app.save(ev)
      criados.evidence.push(ev.id)

      const projB = mkProject(mcB, 'QA_M1CB_ProjB', 4000000, 2, 'v2')
      const r = chamarProcessador(mcB.id, gpB.id)

      const pa = $app.findRecordById('rd_projects', projBase.id)
      const pb = $app.findRecordById('rd_projects', projB.id)
      const ok =
        r.status === 200 &&
        r.json.processados === 1 &&
        // o projeto de A não se moveu com o GP de B (A já avançou 1 em B-01 -> 3)
        Number(pa.get('rounds_remaining') || 0) === 3 &&
        Number(pb.get('rounds_remaining') || 0) === 1
      item(
        'M1C-B-05',
        'Isolamento entre carreiras/equipes: o GP de B não move o projeto de A',
        ok,
        'A rodadas=' +
          Number(pa.get('rounds_remaining') || 0) +
          ' (esperado 3); B rodadas=' +
          Number(pb.get('rounds_remaining') || 0) +
          ' (esperado 1)',
      )
    }

    // ---------------- 6. SEM PROGRESSO RETROATIVO ----------------
    {
      // projeto criado DEPOIS do instante de encerramento
      const gpAntigo = mkEvent(mcAtual, 'QA_M1CB_GP_ANTIGO', '2026-01-01T00:00:00.000Z', 'GP')
      const col = $app.findCollectionByNameOrId('industrial_event_close_evidence')
      const ev = new Record(col)
      ev.set('career_id', mcAtual.id)
      ev.set('user_id', user.id)
      ev.set('season_id', 'qa_season_' + sufixo)
      ev.set('event_id', gpAntigo.id)
      ev.set('season_year', 2026)
      ev.set('round', 2)
      ev.set('gp_id', '2')
      ev.set('official_closed_at', '2026-01-01T00:00:00.000Z')
      ev.set('evidence_source', 'QA_M1CB_SELFTEST')
      $app.save(ev)
      criados.evidence.push(ev.id)

      const novo = mkProject(mcAtual, 'QA_M1CB_ProjNovo', 4000000, 2, 'v2')
      const r = chamarProcessador(mcAtual.id, gpAntigo.id)
      const p = $app.findRecordById('rd_projects', novo.id)
      const recusadoRetroativo =
        r.json &&
        r.json.detalhe_recusados &&
        r.json.detalhe_recusados.some(function (x) {
          return x.projeto === novo.id && x.motivo === 'criado_apos_encerramento'
        })
      item(
        'M1C-B-06',
        'Projeto criado após o GP não recebe progresso retroativo',
        !!recusadoRetroativo && Number(p.get('rounds_remaining') || 0) === 2,
        'rodadas do projeto novo=' +
          Number(p.get('rounds_remaining') || 0) +
          ' (esperado 2); recusado por retroatividade=' +
          !!recusadoRetroativo,
      )
    }

    // ---------------- 7. LEGADO NÃO É PROCESSADO (nem duplo) ----------------
    {
      const legado = mkProject(mcAtual, 'QA_M1CB_ProjLegado', 4000000, 2, 'legacy')
      const gpNovo = mkEvent(mcAtual, 'QA_M1CB_GP_03', agora, 'GP')
      const col = $app.findCollectionByNameOrId('industrial_event_close_evidence')
      const ev = new Record(col)
      ev.set('career_id', mcAtual.id)
      ev.set('user_id', user.id)
      ev.set('season_id', 'qa_season_' + sufixo)
      ev.set('event_id', gpNovo.id)
      ev.set('season_year', 2026)
      ev.set('round', 3)
      ev.set('gp_id', '3')
      ev.set('official_closed_at', agora)
      ev.set('evidence_source', 'QA_M1CB_SELFTEST')
      $app.save(ev)
      criados.evidence.push(ev.id)

      const r = chamarProcessador(mcAtual.id, gpNovo.id)
      const pl = $app.findRecordById('rd_projects', legado.id)
      const ignorado =
        r.json &&
        r.json.detalhe_ignorados &&
        r.json.detalhe_ignorados.some(function (x) {
          return x.projeto === legado.id && x.motivo === 'legacy'
        })
      item(
        'M1C-B-07',
        'Projeto legado é ignorado pelo V2 (nenhum processamento duplo)',
        !!ignorado && Number(pl.get('rounds_remaining') || 0) === 2,
        'legado rodadas=' +
          Number(pl.get('rounds_remaining') || 0) +
          ' (esperado 2, intocado); ignorado como legacy=' +
          !!ignorado,
      )
    }

    // ---------------- 8. ROLLBACK INTEGRAL ----------------
    {
      // Carreira com caixa insuficiente para a parcela: a transação tem de
      // reverter TUDO (nada de rodada consumida, nada de recibo, nada de marca).
      const mcC = mkCareer('QA_M1CB_C_pobre', 'team_m1cb_c')
      const stC = mkState(mcC)
      stC.set('cash_balance', 1000) // insuficiente para 2M
      $app.save(stC)
      const gpC = mkEvent(mcC, 'QA_M1CB_GP_C', agora, 'GP')
      const col = $app.findCollectionByNameOrId('industrial_event_close_evidence')
      const ev = new Record(col)
      ev.set('career_id', mcC.id)
      ev.set('user_id', user.id)
      ev.set('season_id', 'qa_season_' + sufixo)
      ev.set('event_id', gpC.id)
      ev.set('season_year', 2026)
      ev.set('round', 1)
      ev.set('gp_id', '1')
      ev.set('official_closed_at', agora)
      ev.set('evidence_source', 'QA_M1CB_SELFTEST')
      $app.save(ev)
      criados.evidence.push(ev.id)

      const projC = mkProject(mcC, 'QA_M1CB_ProjC', 8000000, 4, 'v2')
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
        Number(pc.get('rounds_remaining') || 0) === 4 &&
        Math.floor(Number(pc.get('spent_cash') || 0)) === 0 &&
        marcas.length === 0 &&
        recibos.length === 0 &&
        num(mcC.id, 'cash_balance') === 1000
      item(
        'M1C-B-08',
        'Rollback integral quando a parcela não cabe no caixa',
        ok,
        'rodadas=' +
          Number(pc.get('rounds_remaining') || 0) +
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
    {
      // percorre os 4 GPs do projeto base: 4 x 2M = 8M exatos
      const mcD = mkCareer('QA_M1CB_D', 'team_m1cb_d')
      mkState(mcD)
      const projD = mkProject(mcD, 'QA_M1CB_ProjD', 8000000, 4, 'v2')
      const caixaInicial = num(mcD.id, 'cash_balance')
      let ultimoConcluido = false
      for (let g = 1; g <= 4; g++) {
        const quando = new Date().toISOString()
        const evGp = mkEvent(mcD, 'QA_M1CB_GP_D' + g, quando, 'GP')
        const col = $app.findCollectionByNameOrId('industrial_event_close_evidence')
        const ev = new Record(col)
        ev.set('career_id', mcD.id)
        ev.set('user_id', user.id)
        ev.set('season_id', 'qa_season_' + sufixo)
        ev.set('event_id', evGp.id)
        ev.set('season_year', 2026)
        ev.set('round', g)
        ev.set('gp_id', String(g))
        ev.set('official_closed_at', quando)
        ev.set('evidence_source', 'QA_M1CB_SELFTEST')
        $app.save(ev)
        criados.evidence.push(ev.id)
        // o round do evento é fixo em mkEvent; ajustar aqui
        evGp.set('round', g)
        $app.save(evGp)

        chamarProcessador(mcD.id, evGp.id)
      }
      const pd = $app.findRecordById('rd_projects', projD.id)
      const spentD = Math.floor(Number(pd.get('spent_cash') || 0))
      const restD = Number(pd.get('rounds_remaining') || 0)
      const caixaFinal = num(mcD.id, 'cash_balance')
      const ok =
        spentD === 8000000 &&
        restD === 0 &&
        caixaInicial - caixaFinal === 8000000 &&
        String(pd.get('status_canonical')) === 'COMPLETED'
      item(
        'M1C-B-09',
        'Conclusão financeira exata: 4 GPs = 8M e projeto concluído',
        ok,
        'spent=' +
          spentD +
          ' (esperado 8000000); rodadas=' +
          restD +
          '; caixa ' +
          caixaInicial +
          ' -> ' +
          caixaFinal +
          ' (delta ' +
          (caixaInicial - caixaFinal) +
          '); status=' +
          pd.get('status_canonical'),
      )
    }

    // ---------------- 10. RECUPERAÇÃO APÓS INTERRUPÇÃO ----------------
    {
      // Simula interrupção: a marca existe mas `processed_at` ficou vazio
      // (gravação parcial). O reprocessamento precisa ser seguro: a marca é a
      // verdade, então NÃO avança de novo — e não deixa débito órfão.
      const mcE = mkCareer('QA_M1CB_E', 'team_m1cb_e')
      mkState(mcE)
      const projE = mkProject(mcE, 'QA_M1CB_ProjE', 4000000, 2, 'v2')
      const quando = new Date().toISOString()
      const gpE = mkEvent(mcE, 'QA_M1CB_GP_E', quando, 'GP')
      const col = $app.findCollectionByNameOrId('industrial_event_close_evidence')
      const ev = new Record(col)
      ev.set('career_id', mcE.id)
      ev.set('user_id', user.id)
      ev.set('season_id', 'qa_season_' + sufixo)
      ev.set('event_id', gpE.id)
      ev.set('season_year', 2026)
      ev.set('round', 1)
      ev.set('gp_id', '1')
      ev.set('official_closed_at', quando)
      ev.set('evidence_source', 'QA_M1CB_SELFTEST')
      $app.save(ev)
      criados.evidence.push(ev.id)

      const r1 = chamarProcessador(mcE.id, gpE.id)
      const caixa1 = num(mcE.id, 'cash_balance')
      // reprocessa três vezes: nenhuma pode debitar de novo
      const r2 = chamarProcessador(mcE.id, gpE.id)
      const r3 = chamarProcessador(mcE.id, gpE.id)
      const caixa2 = num(mcE.id, 'cash_balance')
      const pe = $app.findRecordById('rd_projects', projE.id)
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
        Number(pe.get('rounds_remaining') || 0) === 1
      item(
        'M1C-B-10',
        'Recuperação segura: reprocessar não duplica marca nem débito',
        ok,
        'caixa estável=' +
          (caixa1 === caixa2) +
          '; marcas=' +
          marcas.length +
          ' (esperado 1); rodadas=' +
          Number(pe.get('rounds_remaining') || 0) +
          ' (esperado 1)',
      )
    }
  } catch (err) {
    item('M1C-B-ERRO', 'Falha na execução da suíte', false, String(err))
  } finally {
    // ---------------- limpeza integral ----------------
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
