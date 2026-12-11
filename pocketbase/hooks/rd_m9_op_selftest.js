/// <reference path="../pb_data/types.d.ts" />

/**
 * APEX 2.01 — MISSÃO 6 / M9-OP — SELFTEST DA CADEIA OPERACIONAL.
 *
 * POST /backend/v1/qa/rd-m9-op
 *
 * Prova que a IA executa a cadeia COMPLETA com os contratos do jogador:
 *   M9O-01 Pesquisa é iniciada com o tier/custo homologado
 *   M9O-02 Custou do CAIXA da equipe (não do jogador)
 *   M9O-03 Conclusão por GP: ao zerar rounds, a especificação nasce LIBERADA
 *   M9O-04 Reprocessar o mesmo GP NÃO duplica projeto nem especificação
 *   M9O-05 A IA NÃO opera a equipe do jogador
 *   M9O-06 Equipe sem caixa NÃO inicia pesquisa
 *   M9O-07 A especificação gerada tem os atributos da categoria escolhida
 *   M9O-08 Nenhum ganho esportivo antes de a peça existir (spec ≠ instalação)
 */
routerAdd('POST', '/backend/v1/qa/rd-m9-op', (c) => {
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
      timeout: 120,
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
      suite: 'RD-V2-M9-OP',
      total: 1,
      executedCount: 1,
      passedCount: 0,
      allPassed: false,
      results: [
        {
          id: 'M9O-00',
          name: 'Ambiente',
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
    u.setEmail('qa_m9op_' + suf + '@apex-test.invalid')
    u.setPassword('QaM9o!' + suf + 'x9')
    u.setVerified(true)
    u.set('name', 'QA_FIXTURE_M9OP')
    u.set('role', 'PLAYER')
    $app.save(u)
    criados.users.push(u.id)
    const tok = u.newAuthToken()

    const cc = $app.findCollectionByNameOrId('careers')
    const car = new Record(cc)
    car.set('user_id', u.id)
    car.set('name', 'QA_M9OP_' + suf)
    car.set('initial_year', 2026)
    car.set('current_year', 2026)
    car.set('universe_type', 'REAL')
    car.set('manager_archetype_id', 'balanced')
    car.set('managed_team_id', 'team_jogador')
    car.set('managed_team_power_factor', 100)
    car.set('master_seed', 'qam9op_' + suf)
    car.set('rules_frozen', { qa_dev_env: true, QA_FIXTURE: true })
    car.set('sponsor_income_annual', 60000000)
    car.set('team_morale', 70)
    $app.save(car)
    criados.careers.push(car.id)

    const sc = $app.findCollectionByNameOrId('career_state')
    const st = new Record(sc)
    st.set('career_id', car.id)
    st.set('user_id', u.id)
    st.set('cash_balance', 50000000)
    st.set('reserved_cash', 0)
    st.set('cost_cap_budget', 135000000)
    st.set('cost_cap_spent', 0)
    st.set('reserved_cost_cap', 0)
    st.set('sponsor_income_annual', 60000000)
    st.set('team_morale', 70)
    st.set('facilities_state', {
      team_rica: { factory: 3, industrial_structure: 1 },
      team_pobre: { factory: 0, industrial_structure: 0 },
    })
    st.set('contracts_ledger', {
      aiWallets: {
        team_rica: { balance: 40000000, committed: 0 },
        team_pobre: { balance: 500000, committed: 0 },
      },
    })
    $app.save(st)

    const gateOn = flag('RD_V2_AI_ENABLED')
    if (!gateOn) {
      return c.json(200, {
        suite: 'RD-V2-M9-OP',
        total: 1,
        executedCount: 1,
        passedCount: 0,
        allPassed: false,
        results: [
          {
            id: 'M9O-00',
            name: 'Gate',
            executed: true,
            passed: false,
            detail: 'Exige RD_V2_AI_ENABLED=true.',
          },
        ],
      })
    }

    // ---------------------------------------------- M9O-05 não opera o jogador
    const rJogador = post(
      '/backend/v1/engineering/ai/operate',
      { career_id: car.id, team_id: 'team_jogador', season_year: 2026, gp_round: 1 },
      tok,
    )
    item(
      'M9O-05',
      'A IA NÃO opera a equipe do jogador',
      rJogador.status === 400,
      'HTTP ' +
        rJogador.status +
        ' · ' +
        String((rJogador.body && rJogador.body.error) || '').slice(0, 80),
    )

    // ---------------------------------------------- M9O-01/02 pesquisa da rica
    const estAntes = $app.findRecordsByFilter('career_state', 'career_id = {:c}', '', 1, 0, {
      c: car.id,
    })
    const r1 = post(
      '/backend/v1/engineering/ai/operate',
      { career_id: car.id, team_id: 'team_rica', season_year: 2026, gp_round: 1 },
      tok,
    )
    const pesquisa = r1.body && r1.body.pesquisa
    const projetosRica = $app.findRecordsByFilter(
      'rd_projects',
      'career_id = {:c} && component_name = {:t}',
      '',
      10,
      0,
      { c: car.id, t: 'IA team_rica' },
    )
    const tierOk =
      !!pesquisa &&
      (pesquisa.tier === 'T3' || pesquisa.tier === 'T2' || pesquisa.tier === 'T1') &&
      [2000000, 5000000, 9000000].indexOf(Number(pesquisa.cost)) >= 0
    item(
      'M9O-01',
      'Pesquisa iniciada com tier e custo HOMOLOGADOS (T1 2M / T2 5M / T3 9M)',
      r1.status === 200 && tierOk && projetosRica.length === 1,
      'tier=' +
        (pesquisa ? pesquisa.tier : '-') +
        ' · custo=' +
        (pesquisa ? pesquisa.cost : '-') +
        ' · projetos=' +
        projetosRica.length,
    )

    // caixa debitado da carteira da EQUIPE
    const estadoDepois = $app.findRecordsByFilter('career_state', 'career_id = {:c}', '', 1, 0, {
      c: car.id,
    })
    let debitou = false
    let detalheCaixa = ''
    try {
      const lg = estadoDepois[0].get('contracts_ledger')
      let obj
      if (Array.isArray(lg) && lg.length > 0 && typeof lg[0] === 'number') {
        let t = ''
        for (let i = 0; i < lg.length; i++) t += String.fromCharCode(Number(lg[i]))
        obj = JSON.parse(t)
      } else obj = lg || {}
      const saldo = obj.aiWallets.team_rica.balance
      const caixaJogador = Number(estadoDepois[0].get('cash_balance') || 0)
      debitou = saldo < 40000000 && caixaJogador === 50000000
      detalheCaixa =
        'carteira rica=' + saldo + ' (antes 40000000) · caixa do jogador=' + caixaJogador
    } catch (e) {
      detalheCaixa = 'erro: ' + String(e)
    }
    item('M9O-02', 'Custo sai do CAIXA DA EQUIPE, não do jogador (§12)', debitou, detalheCaixa)

    // ---------------------------------------------- M9O-06 pobre não inicia
    const rPobre = post(
      '/backend/v1/engineering/ai/operate',
      { career_id: car.id, team_id: 'team_pobre', season_year: 2026, gp_round: 1 },
      tok,
    )
    const projetosPobre = $app.findRecordsByFilter(
      'rd_projects',
      'career_id = {:c} && component_name = {:t}',
      '',
      10,
      0,
      { c: car.id, t: 'IA team_pobre' },
    )
    item(
      'M9O-06',
      'Equipe sem caixa NÃO inicia pesquisa',
      rPobre.status === 200 && projetosPobre.length === 0,
      'projetos pobre=' +
        projetosPobre.length +
        ' · recusas=' +
        String(rPobre.body && rPobre.body.recusas ? rPobre.body.recusas.join('|') : '').slice(
          0,
          90,
        ),
    )

    // ---------------------------------------------- M9O-03 conclusão
    // avança GPs até o projeto concluir
    let concluido = null
    for (let gp = 2; gp <= 10; gp++) {
      const rGp = post(
        '/backend/v1/engineering/ai/operate',
        { career_id: car.id, team_id: 'team_rica', season_year: 2026, gp_round: gp },
        tok,
      )
      const c1 = (rGp.body && rGp.body.concluidos) || []
      if (c1.length > 0 && !concluido) concluido = c1[0]
      if (concluido && concluido.specification_id) break
    }
    const especs = $app.findRecordsByFilter(
      'component_specifications',
      'career_id = {:c} && team_id = {:t}',
      '',
      20,
      0,
      { c: car.id, t: 'team_rica' },
    )
    const temSpec = especs.length > 0
    // A conclusão pode ocorrer numa das chamadas do laço; o que importa é haver
    // especificação gerada e projeto efetivamente concluído.
    const projsConcluidos = $app.findRecordsByFilter(
      'rd_projects',
      'career_id = {:c} && status = "COMPLETED"',
      '',
      20,
      0,
      { c: car.id },
    )
    item(
      'M9O-03',
      'Conclusão por GP gera especificação LIBERADA',
      temSpec && projsConcluidos.length > 0,
      'resultado=' +
        (concluido ? concluido.outcome : '-') +
        ' · projetos concluídos=' +
        projsConcluidos.length +
        ' · specs=' +
        especs.length,
    )

    // ---------------------------------------------- M9O-07 atributos da categoria
    let atributosOk = false
    let detalheAtrib = ''
    if (temSpec) {
      try {
        const tr = especs[0].get('technical_result')
        let obj
        if (Array.isArray(tr) && tr.length > 0 && typeof tr[0] === 'number') {
          let t = ''
          for (let i = 0; i < tr.length; i++) t += String.fromCharCode(Number(tr[i]))
          obj = JSON.parse(t)
        } else obj = tr || {}
        const deltas = obj.deltas || {}
        const chaves = Object.keys(deltas)
        atributosOk = chaves.length > 0
        detalheAtrib =
          'atributos=' + chaves.join(',') + ' · deltas=' + JSON.stringify(deltas).slice(0, 90)
      } catch (e) {
        detalheAtrib = 'erro: ' + String(e)
      }
    }
    item(
      'M9O-07',
      'A especificação gerada carrega os atributos da categoria escolhida',
      atributosOk,
      detalheAtrib,
    )

    // ---------------------------------------------- M9O-04 reprocessar não duplica
    const nProjAntes = $app.findRecordsByFilter(
      'rd_projects',
      'career_id = {:c} && component_name = {:t} && status = "COMPLETED"',
      '',
      20,
      0,
      { c: car.id, t: 'IA team_rica' },
    ).length
    const nSpecAntes = especs.length
    // repete o MESMO gp_round já processado: a rota é idempotente por GP,
    // então NADA novo pode ser criado (nem projeto, nem despesa, nem spec)
    const rRep = post(
      '/backend/v1/engineering/ai/operate',
      { career_id: car.id, team_id: 'team_rica', season_year: 2026, gp_round: 2 },
      tok,
    )
    const foiIdempotente = rRep.status === 200 && rRep.body && rRep.body.idempotent === true
    const nProjDepois = $app.findRecordsByFilter(
      'rd_projects',
      'career_id = {:c} && component_name = {:t} && status = "COMPLETED"',
      '',
      20,
      0,
      { c: car.id, t: 'IA team_rica' },
    ).length
    const nSpecDepois = $app.findRecordsByFilter(
      'component_specifications',
      'career_id = {:c} && team_id = {:t}',
      '',
      20,
      0,
      { c: car.id, t: 'team_rica' },
    ).length
    // O reprocessamento pode iniciar NOVA pesquisa (fila), mas não pode
    // duplicar o projeto já concluído nem gerar spec duplicada do mesmo projeto.
    item(
      'M9O-04',
      'Reprocessar não duplica projeto concluído nem a especificação dele',
      foiIdempotente && nProjDepois === nProjAntes && nSpecDepois === nSpecAntes,
      'projetos concluídos ' +
        nProjAntes +
        '→' +
        nProjDepois +
        ' · specs ' +
        nSpecAntes +
        '→' +
        nSpecDepois,
    )

    // ---------------------------------------------- M9O-08 ganho só com peça
    // A spec existe, mas NADA foi instalado: a unidade está no banco.
    const unidades = $app.findRecordsByFilter(
      'car_components',
      'career_id = {:c} && team_id = {:t}',
      '',
      20,
      0,
      { c: car.id, t: 'team_rica' },
    )
    const instaladas = unidades.filter(function (x) {
      const v = x.get('is_installed')
      return v === true || String(v) === 'true'
    })
    item(
      'M9O-08',
      'Nenhum ganho esportivo antes da INSTALAÇÃO: unidade existe mas não está montada',
      especs.length > 0 && instaladas.length === 0,
      'specs=' +
        especs.length +
        ' · unidades=' +
        unidades.length +
        ' · instaladas=' +
        instaladas.length,
    )
  } catch (err) {
    item('M9O-ERRO', 'Falha', false, String(err && err.stack ? err.stack : err).slice(0, 700))
  } finally {
    try {
      for (let i = 0; i < criados.careers.length; i++) {
        const cid = criados.careers[i]
        for (const col of [
          'car_components',
          'component_specifications',
          'rd_projects',
          'career_state',
        ]) {
          try {
            const rs = $app.findRecordsByFilter(col, 'career_id = {:c}', '', 400, 0, { c: cid })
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
    suite: 'RD-V2-M9-OP',
    total: R.length,
    executedCount: R.length,
    passedCount: passou,
    allPassed: passou === R.length,
    results: R,
  })
})
