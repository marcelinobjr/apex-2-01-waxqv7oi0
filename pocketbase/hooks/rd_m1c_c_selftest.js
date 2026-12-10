/// <reference path="../pb_data/types.d.ts" />

/**
 * RD-V2-M1C-C — selftest da proteção server-side dos projetos.
 *
 * POST /backend/v1/qa/rd-m1c-c
 *
 * A prova é por EXECUÇÃO: o teste se autentica como o próprio dono da carreira
 * e tenta PATCH na API real, exatamente como um cliente faria. A recusa vem da
 * API (403), não de leitura de código.
 *
 * Como a flag RD_V2_PROJECTS_LOCKED nasce desligada, o teste liga a proteção
 * para a sua própria carreira de fixture através do marcador
 * `rules_frozen.qa_projects_locked = true`, que o hook consulta. Carreira real
 * não tem esse marcador — logo a proteção de fixture não vaza para jogador.
 *
 * Casos:
 *   1. cliente NÃO altera progresso de projeto V2
 *   2. cliente NÃO altera valores financeiros de projeto V2
 *   3. cliente NÃO altera o discriminador rd_engine (v2 -> legacy)
 *   4. cliente NÃO ativa V2 num projeto legado (legacy -> v2)
 *   5. cliente NÃO altera campos financeiros de projeto legado
 *   6. legado continua podendo decrementar rounds_remaining (compatibilidade)
 *   7. servidor (processador) continua podendo avançar projeto V2
 *   8. leitura continua liberada para o dono (nenhuma página quebra)
 *   9. carreira de outro dono não enxerga nem altera o projeto
 *  10. projeto sem discriminador é tratado como legado (fail-safe)
 *
 * Toda a lógica inline.
 */

routerAdd('POST', '/backend/v1/qa/rd-m1c-c', (c) => {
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

  const criados = { users: [], careers: [], states: [], projects: [], seasons: [] }

  // PATCH autenticado COMO USUÁRIO (é o caminho que o cliente usa).
  function patchComoUsuario(token, projectId, corpo) {
    let res = null
    try {
      res = $http.send({
        url: baseUrl + '/api/collections/rd_projects/records/' + projectId,
        method: 'PATCH',
        timeout: 60,
        headers: { 'Content-Type': 'application/json', Authorization: token },
        body: JSON.stringify(corpo),
      })
    } catch (e) {
      return { status: 0, erro: String(e) }
    }
    return { status: res.statusCode }
  }
  function getComoUsuario(token, projectId) {
    let res = null
    try {
      res = $http.send({
        url: baseUrl + '/api/collections/rd_projects/records/' + projectId,
        method: 'GET',
        timeout: 60,
        headers: { 'Content-Type': 'application/json', Authorization: token },
      })
    } catch (e) {
      return { status: 0, erro: String(e) }
    }
    return { status: res.statusCode }
  }
  function chamarProcessador(token, careerId, eventId) {
    let res = null
    try {
      res = $http.send({
        url: baseUrl + '/backend/v1/rd/gp/process',
        method: 'POST',
        timeout: 90,
        headers: {
          'Content-Type': 'application/json',
          Authorization: token,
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

  try {
    const sufixo = Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
    const usersCol = $app.findCollectionByNameOrId('users')

    // Dono da carreira (o "cliente" que vai tentar burlar) e um terceiro.
    const user = new Record(usersCol)
    user.setEmail('qa_m1cc_' + sufixo + '@apex-test.invalid')
    user.setPassword('QaM1cc!' + sufixo)
    user.setVerified(true)
    user.set('name', 'QA-M1C-C')
    user.set('role', 'PLAYER')
    $app.save(user)
    criados.users.push(user.id)
    const tokenDono = user.newAuthToken()

    const outro = new Record(usersCol)
    outro.setEmail('qa_m1cc_outro_' + sufixo + '@apex-test.invalid')
    outro.setPassword('QaM1cc!' + sufixo)
    outro.setVerified(true)
    outro.set('name', 'QA-M1C-C-Outro')
    outro.set('role', 'PLAYER')
    $app.save(outro)
    criados.users.push(outro.id)
    const tokenOutro = outro.newAuthToken()

    function mkCareer(dono, nome) {
      const col = $app.findCollectionByNameOrId('careers')
      const rec = new Record(col)
      rec.set('user_id', dono.id)
      rec.set('name', nome)
      rec.set('initial_year', 2026)
      rec.set('current_year', 2026)
      rec.set('universe_type', 'REAL')
      rec.set('manager_archetype_id', 'balanced')
      rec.set('managed_team_id', 'team_m1cc')
      rec.set('managed_team_power_factor', 100)
      rec.set('master_seed', 'qa_m1cc_' + sufixo)
      // marcadores: ambiente de dev + proteção ativa SÓ para esta fixture
      rec.set('rules_frozen', {
        financialCapAmount: 135000000,
        qa_dev_env: true,
        qa_projects_locked: true,
      })
      $app.save(rec)
      criados.careers.push(rec.id)

      const seasonsCol = $app.findCollectionByNameOrId('seasons')
      const ss = new Record(seasonsCol)
      ss.set('career_id', rec.id)
      ss.set('user_id', dono.id)
      ss.set('year', 2026)
      ss.set('status', 'ACTIVE')
      ss.set('current_round', 1)
      ss.set('total_rounds', 24)
      $app.save(ss)
      criados.seasons.push(ss.id)

      const stCol = $app.findCollectionByNameOrId('career_state')
      const st = new Record(stCol)
      st.set('career_id', rec.id)
      st.set('user_id', dono.id)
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
    function mkProject(dono, career, nome, engine) {
      const col = $app.findCollectionByNameOrId('rd_projects')
      const rec = new Record(col)
      rec.set('career_id', career.id)
      rec.set('user_id', dono.id)
      rec.set('name', nome)
      rec.set('category', 'chassis')
      rec.set('cost', 8000000)
      rec.set('duration_rounds', 4)
      rec.set('rounds_remaining', 4)
      rec.set('status', 'IN_PROGRESS')
      rec.set('status_canonical', 'RESERVED')
      rec.set('target_attributes', JSON.stringify(['mechanicalGrip']))
      rec.set('risk_strategy', 'EQUILIBRADA')
      rec.set('project_seed', 'QA_M1CC_SEED_' + nome)
      rec.set('spent_cash', 0)
      rec.set('spend_cap_used', 0)
      rec.set('released_cash', 0)
      rec.set('released_cap', 0)
      rec.set('progress_pct', 0)
      rec.set('facility_allocations', { design_center: 1 })
      rec.set('state_history', [])
      if (engine) rec.set('rd_engine', engine)
      $app.save(rec)
      criados.projects.push(rec.id)
      return rec
    }

    const carreira = mkCareer(user, 'QA_M1CC_A')
    const projV2 = mkProject(user, carreira, 'QA_M1CC_V2', 'v2')
    const projLegado = mkProject(user, carreira, 'QA_M1CC_LEGADO', 'legacy')
    const projSemEngine = mkProject(user, carreira, 'QA_M1CC_SEM_ENGINE', '')

    // ---------------- 1. progresso de V2 ----------------
    {
      const r = patchComoUsuario(tokenDono, projV2.id, { rounds_remaining: 0 })
      const p = $app.findRecordById('rd_projects', projV2.id)
      const rest = Number(p.get('rounds_remaining') || 0)
      item(
        'M1C-C-01',
        'Cliente não altera progresso de projeto V2',
        r.status === 403 && rest === 4,
        'PATCH rounds_remaining=0 -> HTTP ' + r.status + ' (esperado 403); rodadas=' + rest,
      )
    }

    // ---------------- 2. financeiro de V2 ----------------
    {
      const r = (pay) => pay
      const r1 = patchComoUsuario(tokenDono, projV2.id, { spent_cash: 1 })
      const r2 = patchComoUsuario(tokenDono, projV2.id, { spend_cap_used: 1 })
      const p = $app.findRecordById('rd_projects', projV2.id)
      const ok =
        r1.status === 403 &&
        r2.status === 403 &&
        Math.floor(Number(p.get('spent_cash') || 0)) === 0 &&
        Math.floor(Number(p.get('spend_cap_used') || 0)) === 0
      item(
        'M1C-C-02',
        'Cliente não altera valores financeiros de projeto V2',
        ok,
        'PATCH spent_cash -> ' +
          r1.status +
          '; PATCH spend_cap_used -> ' +
          r2.status +
          '; valores no banco: spent=' +
          Math.floor(Number(p.get('spent_cash') || 0)) +
          ' cap=' +
          Math.floor(Number(p.get('spend_cap_used') || 0)),
      )
    }

    // ---------------- 3. discriminador v2 -> legacy ----------------
    {
      const r = patchComoUsuario(tokenDono, projV2.id, { rd_engine: 'legacy' })
      const p = $app.findRecordById('rd_projects', projV2.id)
      item(
        'M1C-C-03',
        'Cliente não rebaixa projeto V2 para legacy',
        r.status === 403 && String(p.get('rd_engine')) === 'v2',
        'PATCH rd_engine=legacy -> HTTP ' + r.status + '; engine=' + p.get('rd_engine'),
      )
    }

    // ---------------- 4. discriminador legacy -> v2 ----------------
    {
      const r = patchComoUsuario(tokenDono, projLegado.id, { rd_engine: 'v2' })
      const p = $app.findRecordById('rd_projects', projLegado.id)
      item(
        'M1C-C-04',
        'Cliente não ativa V2 num projeto legado (sem migração financeira)',
        r.status === 403 && String(p.get('rd_engine')) === 'legacy',
        'PATCH rd_engine=v2 -> HTTP ' + r.status + '; engine=' + p.get('rd_engine'),
      )
    }

    // ---------------- 5. financeiro de legado ----------------
    {
      const r = patchComoUsuario(tokenDono, projLegado.id, { spent_cash: 999 })
      const p = $app.findRecordById('rd_projects', projLegado.id)
      item(
        'M1C-C-05',
        'Cliente não altera campo financeiro de projeto legado',
        r.status === 403 && Math.floor(Number(p.get('spent_cash') || 0)) === 0,
        'PATCH spent_cash=999 -> HTTP ' +
          r.status +
          '; spent=' +
          Math.floor(Number(p.get('spent_cash') || 0)),
      )
    }

    // ---------------- 6. compatibilidade do legado ----------------
    {
      // É exatamente o que teamManagement.ts faz ao fechar o GP.
      const r = patchComoUsuario(tokenDono, projLegado.id, { rounds_remaining: 3 })
      const p = $app.findRecordById('rd_projects', projLegado.id)
      const rest = Number(p.get('rounds_remaining') || 0)
      item(
        'M1C-C-06',
        'Legado continua podendo decrementar rounds_remaining (compatibilidade)',
        r.status === 200 && rest === 3,
        'PATCH rounds_remaining=3 -> HTTP ' + r.status + ' (esperado 200); rodadas=' + rest,
      )
    }

    // ---------------- 7. servidor continua podendo avançar V2 ----------------
    {
      // Evento oficial + prova, projeto existindo antes do encerramento
      const quando = new Date(Date.now() + 5000).toISOString()
      const eventsCol = $app.findCollectionByNameOrId('season_events')
      const ev = new Record(eventsCol)
      ev.set('career_id', carreira.id)
      ev.set('season_id', criados.seasons[0])
      ev.set('user_id', user.id)
      ev.set('round', 1)
      ev.set('circuit_id', 'qa_circuit')
      ev.set('track_name', 'QA_M1CC_GP')
      ev.set('country_code', 'BR')
      ev.set('status', 'COMPLETED')
      ev.set('weekend_format', 'GP')
      ev.set('official_closed_at', quando)
      $app.save(ev)
      criados.events = [ev.id]

      const evCol = $app.findCollectionByNameOrId('industrial_event_close_evidence')
      const prova = new Record(evCol)
      prova.set('career_id', carreira.id)
      prova.set('user_id', user.id)
      prova.set('season_id', criados.seasons[0])
      prova.set('event_id', ev.id)
      prova.set('season_year', 2026)
      prova.set('round', 1)
      prova.set('gp_id', '1')
      prova.set('official_closed_at', quando)
      prova.set('evidence_source', 'QA_M1CC_SELFTEST')
      $app.save(prova)
      criados.evidence = [prova.id]

      const r = chamarProcessador(tokenDono, carreira.id, ev.id)
      const p = $app.findRecordById('rd_projects', projV2.id)
      const rest = Number(p.get('rounds_remaining') || 0)
      const legadoIntacto = Number(
        $app.findRecordById('rd_projects', projLegado.id).get('rounds_remaining') || 0,
      )
      item(
        'M1C-C-07',
        'Servidor (processador) continua avançando o V2 com o cliente bloqueado',
        r.status === 200 && rest === 3 && legadoIntacto === 3,
        'processador HTTP ' +
          r.status +
          '; V2 rodadas=' +
          rest +
          ' (esperado 3); ' +
          'legado rodadas=' +
          legadoIntacto +
          ' (esperado 3, intocado)',
      )
    }

    // ---------------- 8. leitura liberada ----------------
    {
      const r = getComoUsuario(tokenDono, projV2.id)
      item(
        'M1C-C-08',
        'Leitura do próprio projeto continua liberada (nenhuma página quebra)',
        r.status === 200,
        'GET como dono -> HTTP ' + r.status,
      )
    }

    // ---------------- 9. outro dono não enxerga nem altera ----------------
    {
      const rGet = getComoUsuario(tokenOutro, projV2.id)
      const rPatch = patchComoUsuario(tokenOutro, projV2.id, { rounds_remaining: 0 })
      item(
        'M1C-C-09',
        'Outro usuário não lê nem altera o projeto (escopo por dono)',
        (rGet.status === 404 || rGet.status === 403) && rPatch.status !== 200,
        'GET outro -> HTTP ' + rGet.status + '; PATCH outro -> HTTP ' + rPatch.status,
      )
    }

    // ---------------- 10. sem discriminador = legado (fail-safe) ----------------
    {
      const rFin = patchComoUsuario(tokenDono, projSemEngine.id, { spent_cash: 500 })
      const rProg = patchComoUsuario(tokenDono, projSemEngine.id, { rounds_remaining: 2 })
      const p = $app.findRecordById('rd_projects', projSemEngine.id)
      const ok =
        rFin.status === 403 &&
        rProg.status === 200 &&
        Number(p.get('rounds_remaining') || 0) === 2 &&
        Math.floor(Number(p.get('spent_cash') || 0)) === 0
      item(
        'M1C-C-10',
        'Projeto sem discriminador é tratado como legado (fail-safe)',
        ok,
        'PATCH spent_cash -> ' +
          rFin.status +
          ' (esperado 403); ' +
          'PATCH rounds_remaining -> ' +
          rProg.status +
          ' (esperado 200); rodadas=' +
          Number(p.get('rounds_remaining') || 0),
      )
    }
  } catch (err) {
    item('M1C-C-ERRO', 'Falha na execução da suíte', false, String(err))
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
      if (criados.events) {
        for (const id of criados.events) {
          try {
            $app.delete($app.findRecordById('season_events', id))
          } catch (_) {}
        }
      }
      if (criados.evidence) {
        for (const id of criados.evidence) {
          try {
            $app.delete($app.findRecordById('industrial_event_close_evidence', id))
          } catch (_) {}
        }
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
    suite: 'RD-V2-M1C-C',
    total: resultados.length,
    executedCount: resultados.length,
    passedCount: passou,
    allPassed: passou === resultados.length,
    results: resultados,
  })
})
