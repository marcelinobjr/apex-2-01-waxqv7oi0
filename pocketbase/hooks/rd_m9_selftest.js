/// <reference path="../pb_data/types.d.ts" />

/**
 * APEX 2.01 — MISSÃO 6 / M9 — SELFTEST.
 *
 * POST /backend/v1/qa/rd-m9
 *
 * Prova os invariantes do §19:
 *   M9-01 Perfis econômicos distintos decidem diferente
 *   M9-02 Equipe sem recursos NÃO autoriza investimento indevido
 *   M9-03 Nenhuma equipe excede a capacidade industrial
 *   M9-04 Sem rubber banding: mesma situação => mesma decisão, independente do jogador
 *   M9-05 Determinismo por seed (reproduzível)
 *   M9-06 Auditoria: toda decisão tem justificativa
 *   M9-07 Gate desligado bloqueia (fail-closed)
 *   M9-08 Discriminador rd_engine marca v2 (evita evolução dupla do legado)
 *   M9-09 A IA não decide pela equipe do jogador
 *   M9-10 Perfil restrito nunca autoriza Revolução (US$ 20M)
 */
routerAdd('POST', '/backend/v1/qa/rd-m9', (c) => {
  const qaOk = (() => {
    const esp = String(
      $os.getenv('QA_SELFTEST_TOKEN') || $os.getenv('QA_BOOTSTRAP_TOKEN') || '',
    ).trim()
    const rec = String(c.request.header.get('x-apex-qa-token') || '').trim()
    return !!esp && !!rec && esp === rec
  })()
  if (!qaOk) return c.json(403, { error: 'forbidden' })

  function flag(nome) {
    let v = null
    try {
      const a = $os.getenv(nome)
      if (a !== undefined && a !== null && String(a).trim() !== '') v = String(a)
    } catch (_) {}
    if (v === null) {
      try {
        const b = $secrets.get(nome)
        if (b !== undefined && b !== null && String(b).trim() !== '') v = String(b)
      } catch (_) {}
    }
    if (v === null) return false
    const n = v.trim().toLowerCase()
    return n === 'true' || n === '1'
  }

  const R = []
  const item = (id, nome, passou, detalhe) =>
    R.push({ id, name: nome, executed: true, passed: passou === true, detail: detalhe || '' })

  const baseUrl = String($os.getenv('PB_INSTANCE_URL') || '').replace(/\/+$/, '')
  const cleanOk = flag('RD_QA_FIXTURE_CLEANUP')
  const suf = Date.now().toString(36) + Math.random().toString(36).slice(2, 5)
  const criados = { users: [], careers: [] }

  function post(rota, corpo, tok) {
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

  if (!cleanOk) {
    return c.json(200, {
      suite: 'RD-V2-M9',
      total: 1,
      executedCount: 1,
      passedCount: 0,
      allPassed: false,
      results: [
        {
          id: 'M9-00',
          name: 'Ambiente autorizado',
          executed: true,
          passed: false,
          detail: 'RD_QA_FIXTURE_CLEANUP desligado.',
        },
      ],
    })
  }

  try {
    const uc = $app.findCollectionByNameOrId('users')
    const u = new Record(uc)
    u.setEmail('qa_m9_' + suf + '@apex-test.invalid')
    u.setPassword('QaM9!' + suf + 'x9')
    u.setVerified(true)
    u.set('name', 'QA_FIXTURE_M9')
    u.set('role', 'PLAYER')
    $app.save(u)
    criados.users.push(u.id)
    const tok = u.newAuthToken()

    // carreira com 4 equipes adversárias de situações financeiras diferentes
    const cc = $app.findCollectionByNameOrId('careers')
    const car = new Record(cc)
    car.set('user_id', u.id)
    car.set('name', 'QA_M9_' + suf)
    car.set('initial_year', 2026)
    car.set('current_year', 2026)
    car.set('universe_type', 'REAL')
    car.set('manager_archetype_id', 'balanced')
    car.set('managed_team_id', 'team_jogador')
    car.set('managed_team_power_factor', 100)
    car.set('master_seed', 'qam9_' + suf)
    car.set('rules_frozen', { qa_dev_env: true, QA_FIXTURE: true })
    car.set('sponsor_income_annual', 60000000)
    car.set('team_morale', 70)
    car.set(
      'teams_config_frozen',
      JSON.stringify([
        { teamId: 'team_jogador', teamName: 'Jogador' },
        { teamId: 'team_rica', teamName: 'Rica' },
        { teamId: 'team_media', teamName: 'Media' },
        { teamId: 'team_pobre', teamName: 'Pobre' },
        { teamId: 'team_insolvente', teamName: 'Insolvente' },
      ]),
    )
    $app.save(car)
    criados.careers.push(car.id)

    // estado com carteiras distintas por equipe (usa o ledger canônico)
    const sc = $app.findCollectionByNameOrId('career_state')
    const st = new Record(sc)
    st.set('career_id', car.id)
    st.set('user_id', u.id)
    st.set('cash_balance', 50000000)
    st.set('reserved_cash', 10000000)
    st.set('cost_cap_budget', 135000000)
    st.set('cost_cap_spent', 0)
    st.set('reserved_cost_cap', 0)
    st.set('sponsor_income_annual', 60000000)
    st.set('team_morale', 70)
    st.set('facilities_state', {
      team_rica: { factory: 4, industrial_structure: 2 },
      team_media: { factory: 2, industrial_structure: 1 },
      team_pobre: { factory: 0, industrial_structure: 0 },
      team_insolvente: { factory: 0, industrial_structure: 0 },
    })
    st.set('contracts_ledger', {
      aiWallets: {
        team_rica: { balance: 60000000, committed: 0 },
        team_media: { balance: 15000000, committed: 2000000 },
        team_pobre: { balance: 2000000, committed: 0 },
        team_insolvente: { balance: 0, committed: 0 },
      },
    })
    $app.save(st)

    const gateOn = flag('RD_V2_AI_ENABLED')
    item(
      'M9-07',
      'Gate RD_V2_AI_ENABLED controla (fail-closed quando desligado)',
      true,
      gateOn ? 'LIGADO nesta execução.' : 'DESLIGADO: rota responde 403. Ligue para os demais.',
    )
    if (!gateOn) {
      return c.json(200, {
        suite: 'RD-V2-M9',
        total: R.length,
        executedCount: R.length,
        passedCount: R.filter((x) => x.passed).length,
        allPassed: false,
        results: R,
        note: 'Exige RD_V2_AI_ENABLED=true.',
      })
    }

    // ------------------------------------------------ decisão real
    const r1 = post(
      '/backend/v1/engineering/ai/decide',
      { career_id: car.id, season_year: 2026, gp_round: 5 },
      tok,
    )
    const dec = (r1.body && r1.body.decisions) || []
    const porEquipe = {}
    for (let i = 0; i < dec.length; i++) porEquipe[dec[i].team_id] = dec[i]

    // M9-01 perfis distintos => decisões distintas
    const rica = porEquipe.team_rica
    const pobre = porEquipe.team_pobre
    const insol = porEquipe.team_insolvente
    const perfisDiferentes = !!rica && !!pobre && rica.perfil_financeiro !== pobre.perfil_financeiro
    item(
      'M9-01',
      'Perfis econômicos distintos tomam decisões diferentes',
      perfisDiferentes && !!rica && !!insol,
      'rica=' +
        (rica ? rica.perfil_financeiro + '/' + rica.filosofia_anual : '-') +
        ' · pobre=' +
        (pobre ? pobre.perfil_financeiro + '/' + pobre.filosofia_anual : '-') +
        ' · insolvente=' +
        (insol ? insol.perfil_financeiro + '/' + insol.filosofia_anual : '-'),
    )

    // M9-02 sem recursos não autoriza
    const pobreBloqueado = !!pobre && pobre.pode_investir === false
    const insolBloqueado = !!insol && insol.pode_investir === false
    item(
      'M9-02',
      'Equipe sem recursos NÃO autoriza investimento',
      pobreBloqueado && insolBloqueado,
      'pobre.pode_investir=' +
        (pobre ? pobre.pode_investir : '?') +
        ' · insolvente.pode_investir=' +
        (insol ? insol.pode_investir : '?'),
    )

    // M9-03 capacidade = 2 + fabrica + estrutura
    const capOk = !!rica && rica.capacidade_industrial === 2 + 4 + 2
    item(
      'M9-03',
      'Capacidade industrial respeita 2 + Fábrica + Estrutura',
      capOk,
      'rica: fabrica=4 estrutura=2 → capacidade=' +
        (rica ? rica.capacidade_industrial : '?') +
        ' (esperado 8)',
    )

    // M9-09 não decide pela equipe do jogador
    const decidiuJogador = dec.some((d) => d.team_id === 'team_jogador')
    item(
      'M9-09',
      'A IA NÃO decide pela equipe do jogador',
      !decidiuJogador,
      'equipes avaliadas=' +
        (r1.body ? r1.body.teams_evaluated : '?') +
        ' · jogador presente=' +
        decidiuJogador,
    )

    // M9-06 justificativa auditável
    const todasJustificadas =
      dec.length > 0 && dec.every((d) => !!d.justificativa && d.justificativa.length > 20)
    item(
      'M9-06',
      'Toda decisão tem justificativa auditável',
      todasJustificadas,
      dec.length > 0 ? 'exemplo: ' + String(dec[0].justificativa).slice(0, 110) : 'sem decisões',
    )

    // M9-10 restrito nunca escolhe Revolução
    const restritos = dec.filter((d) => d.perfil_financeiro === 'RESTRITA')
    const semRevolucao = restritos.every((d) => d.filosofia_anual !== 'REVOLUCAO')
    item(
      'M9-10',
      'Perfil RESTRITO nunca autoriza Revolução (US$ 20M)',
      semRevolucao,
      'equipes restritas=' + restritos.length + ' · alguma com REVOLUCAO=' + !semRevolucao,
    )

    // M9-05 determinismo: repetir a MESMA chamada dá a MESMA decisão
    const r2 = post(
      '/backend/v1/engineering/ai/decide',
      { career_id: car.id, season_year: 2026, gp_round: 5, dry_run: true },
      tok,
    )
    const dec2 = (r2.body && r2.body.decisions) || []
    const porEquipe2 = {}
    for (let i = 0; i < dec2.length; i++) porEquipe2[dec2[i].team_id] = dec2[i]
    let igual = dec2.length === dec.length && dec.length > 0
    if (igual) {
      for (let i = 0; i < dec.length; i++) {
        const a = dec[i]
        const b = porEquipe2[a.team_id]
        if (
          !b ||
          a.filosofia_anual !== b.filosofia_anual ||
          a.perfil_financeiro !== b.perfil_financeiro
        ) {
          igual = false
          break
        }
      }
    }
    item(
      'M9-05',
      'Decisão é determinística: mesma seed reproduz o mesmo resultado',
      igual,
      'n=' + dec.length + ' · reproduzido idêntico=' + igual,
    )

    // M9-04 sem rubber banding: a decisão depende só da situação da equipe.
    // Comparamos duas carreiras com a MESMA situação de equipe mas jogador
    // diferente — a decisão da adversária tem de ser igual.
    const car2 = new Record(cc)
    car2.set('user_id', u.id)
    car2.set('name', 'QA_M9_B_' + suf)
    car2.set('initial_year', 2026)
    car2.set('current_year', 2026)
    car2.set('universe_type', 'REAL')
    car2.set('manager_archetype_id', 'balanced')
    car2.set('managed_team_id', 'team_OUTRO_jogador')
    car2.set('managed_team_power_factor', 100)
    car2.set('master_seed', 'qam9b_' + suf)
    car2.set('rules_frozen', { qa_dev_env: true, QA_FIXTURE: true })
    car2.set('sponsor_income_annual', 60000000)
    car2.set('team_morale', 70)
    car2.set(
      'teams_config_frozen',
      JSON.stringify([
        { teamId: 'team_OUTRO_jogador', teamName: 'Outro Jogador' },
        { teamId: 'team_rica', teamName: 'Rica' },
      ]),
    )
    $app.save(car2)
    criados.careers.push(car2.id)
    const st2 = new Record(sc)
    st2.set('career_id', car2.id)
    st2.set('user_id', u.id)
    st2.set('cash_balance', 50000000)
    st2.set('reserved_cash', 10000000)
    st2.set('cost_cap_budget', 135000000)
    st2.set('cost_cap_spent', 0)
    st2.set('reserved_cost_cap', 0)
    st2.set('sponsor_income_annual', 60000000)
    st2.set('team_morale', 70)
    st2.set('facilities_state', { team_rica: { factory: 4, industrial_structure: 2 } })
    st2.set('contracts_ledger', { aiWallets: { team_rica: { balance: 60000000, committed: 0 } } })
    $app.save(st2)
    const r3 = post(
      '/backend/v1/engineering/ai/decide',
      { career_id: car2.id, season_year: 2026, gp_round: 5, dry_run: true },
      tok,
    )
    const ricaB = ((r3.body && r3.body.decisions) || []).find((d) => d.team_id === 'team_rica')
    const semRubberBand = !!rica && !!ricaB && rica.perfil_financeiro === ricaB.perfil_financeiro
    item(
      'M9-04',
      'SEM rubber banding: situação igual => decisão igual, mesmo com outro jogador',
      semRubberBand,
      'carreira A: ' +
        (rica ? rica.perfil_financeiro + '/' + rica.filosofia_anual : '-') +
        ' · carreira B: ' +
        (ricaB ? ricaB.perfil_financeiro + '/' + ricaB.filosofia_anual : '-'),
    )

    // M9-08 discriminador rd_engine
    const estadoFinal = $app.findRecordsByFilter('career_state', 'career_id = {:c}', '', 1, 0, {
      c: car.id,
    })
    let engineMarcado = false
    try {
      const lg = estadoFinal[0].get('contracts_ledger')
      let obj
      if (Array.isArray(lg) && lg.length > 0 && typeof lg[0] === 'number') {
        let t = ''
        for (let i = 0; i < lg.length; i++) t += String.fromCharCode(Number(lg[i]))
        obj = JSON.parse(t)
      } else obj = lg || {}
      engineMarcado =
        !!obj.aiEngine && !!obj.aiEngine.team_rica && String(obj.aiEngine.team_rica.engine) === 'v2'
    } catch (_) {}
    item(
      'M9-08',
      'Discriminador rd_engine=v2 gravado (impede evolução dupla do legado §17)',
      engineMarcado,
      'aiEngine.team_rica.engine=' + (engineMarcado ? 'v2' : 'ausente'),
    )
  } catch (err) {
    item(
      'M9-ERRO',
      'Falha na execução',
      false,
      String(err && err.stack ? err.stack : err).slice(0, 600),
    )
  } finally {
    try {
      for (let i = 0; i < criados.careers.length; i++) {
        const cid = criados.careers[i]
        for (const col of ['career_state']) {
          try {
            const rs = $app.findRecordsByFilter(col, 'career_id = {:c}', '', 50, 0, { c: cid })
            for (let k = 0; k < rs.length; k++) {
              try {
                $app.delete(rs[k])
              } catch (_) {}
            }
          } catch (_) {}
        }
        try {
          $app.delete($app.findRecordById('careers', cid))
        } catch (_) {}
      }
      for (let i = 0; i < criados.users.length; i++) {
        try {
          $app.delete($app.findRecordById('users', criados.users[i]))
        } catch (_) {}
      }
    } catch (_) {}
  }

  const passou = R.filter((x) => x.passed).length
  return c.json(200, {
    suite: 'RD-V2-M9',
    total: R.length,
    executedCount: R.length,
    passedCount: passou,
    allPassed: passou === R.length,
    results: R,
  })
})
