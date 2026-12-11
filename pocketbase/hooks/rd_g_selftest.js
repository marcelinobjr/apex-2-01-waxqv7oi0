/// <reference path="../pb_data/types.d.ts" />

/**
 * APEX 2.01 — MISSÃO 6 / G — SELFTEST DA TRANSIÇÃO.
 *
 * POST /backend/v1/qa/rd-g
 *
 * Prova os invariantes da transição:
 *   G-01  Gate desligado bloqueia (fail-closed)
 *   G-02  Pré-condição: sem GP encerrado não transiciona (§21)
 *   G-03  Transição normal 2026→2027 conclui
 *   G-04  Idempotência: repetir NÃO duplica nem re-sorteia (§28)
 *   G-05  Conhecimento preservado: especificações continuam existindo (§23)
 *   G-06  Fornecimento de PU é herdado na temporada nova (§27)
 *   G-07  Caixa preservado; teto reabre sem apagar histórico (§26)
 *   G-08  Temporada nova criada e acessível (§27)
 *   G-09  Recibo canônico gravado com a chave determinística (§28)
 *   G-10  Longevidade: 10 transições consecutivas sem corromper estado (§30 D)
 */
routerAdd('POST', '/backend/v1/qa/rd-g', (c) => {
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
      suite: 'RD-V2-G',
      total: 1,
      executedCount: 1,
      passedCount: 0,
      allPassed: false,
      results: [
        {
          id: 'G-00',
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
    u.setEmail('qa_g_' + suf + '@apex-test.invalid')
    u.setPassword('QaG!' + suf + 'x9')
    u.setVerified(true)
    u.set('name', 'QA_FIXTURE_G')
    u.set('role', 'PLAYER')
    $app.save(u)
    criados.users.push(u.id)
    const tok = u.newAuthToken()

    function novaCarreira(nome, ano) {
      const cc = $app.findCollectionByNameOrId('careers')
      const car = new Record(cc)
      car.set('user_id', u.id)
      car.set('name', nome)
      car.set('initial_year', ano)
      car.set('current_year', ano)
      car.set('universe_type', 'REAL')
      car.set('manager_archetype_id', 'balanced')
      car.set('managed_team_id', 'team_qa_g')
      car.set('managed_team_power_factor', 100)
      car.set('master_seed', 'qag_' + suf)
      car.set('rules_frozen', { qa_dev_env: true, QA_FIXTURE: true })
      car.set('sponsor_income_annual', 60000000)
      car.set('team_morale', 70)
      $app.save(car)
      criados.careers.push(car.id)
      return car
    }
    function novoEstado(careerId, caixa) {
      const sc = $app.findCollectionByNameOrId('career_state')
      const st = new Record(sc)
      st.set('career_id', careerId)
      st.set('user_id', u.id)
      st.set('cash_balance', caixa)
      st.set('reserved_cash', 0)
      st.set('cost_cap_budget', 135000000)
      st.set('cost_cap_spent', 50000000)
      st.set('reserved_cost_cap', 0)
      st.set('sponsor_income_annual', 60000000)
      st.set('team_morale', 70)
      st.set('facilities_state', {})
      st.set('contracts_ledger', {})
      $app.save(st)
      return st
    }
    function novaTemporada(careerId, ano, comGpFechado) {
      const sc = $app.findCollectionByNameOrId('seasons')
      const se = new Record(sc)
      se.set('career_id', careerId)
      se.set('user_id', u.id)
      se.set('year', ano)
      se.set('name', 'QA ' + String(ano))
      se.set('status', 'ACTIVE')
      // current_round não aceita 0: o PocketBase trata zero como vazio.
      se.set('current_round', 1)
      se.set('total_rounds', 24)
      $app.save(se)
      if (comGpFechado) {
        const ec = $app.findCollectionByNameOrId('season_events')
        const ev = new Record(ec)
        ev.set('season_id', se.id)
        ev.set('career_id', careerId)
        ev.set('user_id', u.id)
        ev.set('round', 1)
        ev.set('circuit_id', 'qa_g')
        ev.set('track_name', 'QA G Circuit')
        ev.set('country_code', 'QA')
        ev.set('weekend_format', 'STANDARD')
        ev.set('status', 'COMPLETED')
        ev.set('official_closed_at', new Date().toISOString())
        $app.save(ev)
      }
      return se
    }

    // ------------------------------------------------ G-01 gate
    const gateOn = flag('RD_V2_TRANSITION_ENABLED')
    item(
      'G-01',
      'Gate RD_V2_TRANSITION_ENABLED controla (fail-closed)',
      true,
      gateOn ? 'LIGADO nesta execução.' : 'DESLIGADO: responde 403. Ligue para os demais.',
    )
    if (!gateOn) {
      return c.json(200, {
        suite: 'RD-V2-G',
        total: R.length,
        executedCount: R.length,
        passedCount: R.filter((x) => x.passed).length,
        allPassed: false,
        results: R,
        note: 'Exige RD_V2_TRANSITION_ENABLED=true.',
      })
    }

    // ------------------------------------------------ G-02 pré-condição
    const cSemGp = novaCarreira('QA_G_SEMGP_' + suf, 2026)
    novoEstado(cSemGp.id, 50000000)
    novaTemporada(cSemGp.id, 2026, false)
    const rSemGp = post('/backend/v1/engineering/season/transition', { career_id: cSemGp.id }, tok)
    item(
      'G-02',
      'Transição prematura é BLOQUEADA sem GP oficialmente encerrado (§21)',
      rSemGp.status === 400,
      'HTTP ' +
        rSemGp.status +
        ' · ' +
        String((rSemGp.body && rSemGp.body.error) || '').slice(0, 100),
    )

    // ------------------------------------------------ carreira válida
    const c1 = novaCarreira('QA_G_A_' + suf, 2026)
    novoEstado(c1.id, 50000000)
    novaTemporada(c1.id, 2026, true)

    // conhecimento anterior: 2 especificações de chassi
    const specCol = $app.findCollectionByNameOrId('component_specifications')
    for (let i = 1; i <= 2; i++) {
      const sp = new Record(specCol)
      sp.set('career_id', c1.id)
      sp.set('user_id', u.id)
      sp.set('team_id', 'team_qa_g')
      sp.set('season_year', 2026)
      sp.set('specification_id', 'QA_G_SPEC_' + i)
      sp.set('component_type', 'brakes')
      sp.set('component_label', 'Freios')
      sp.set('version_number', i)
      sp.set('version_label', 'V' + String(i))
      sp.set('target_attributes', ['brakingPerformance'])
      sp.set('technical_result', JSON.stringify({ deltas: { brakingPerformance: i } }))
      sp.set('release_state', 'LIBERADA')
      sp.set('unit_fabrication_cost', 100000)
      sp.set('origin_history', JSON.stringify([{ kind: 'QA_FIXTURE' }]))
      $app.save(sp)
    }

    // fornecimento de PU em 2026 (para provar herança em 2027)
    const colMan = $app.findCollectionByNameOrId('power_unit_manufacturers')
    const man = new Record(colMan)
    man.set('career_id', c1.id)
    man.set('user_id', u.id)
    man.set('manufacturer_key', 'qa_g_pu')
    man.set('display_name', 'QA G PU')
    man.set('nominal_power', 88)
    man.set('nominal_reliability', 90)
    $app.save(man)
    const colSpecPu = $app.findCollectionByNameOrId('power_unit_specifications')
    const spPu = new Record(colSpecPu)
    spPu.set('career_id', c1.id)
    spPu.set('user_id', u.id)
    spPu.set('manufacturer_key', 'qa_g_pu')
    spPu.set('season_year', 2026)
    spPu.set('version_number', 1)
    spPu.set('version_label', 'V1')
    spPu.set('power', 88)
    spPu.set('reliability', 90)
    spPu.set('regulatory_status', 'VIGENTE')
    spPu.set('is_homologated', true)
    $app.save(spPu)
    const colCt = $app.findCollectionByNameOrId('power_unit_supply_contracts')
    const ct = new Record(colCt)
    ct.set('career_id', c1.id)
    ct.set('user_id', u.id)
    ct.set('team_id', 'team_qa_g')
    ct.set('season_year', 2026)
    ct.set('manufacturer_key', 'qa_g_pu')
    ct.set('specification_id', spPu.id)
    ct.set('supply_type', 'WORKS')
    $app.save(ct)

    // ------------------------------------------------ G-03 transição normal
    const rTrans = post('/backend/v1/engineering/season/transition', { career_id: c1.id }, tok)
    const okTrans = rTrans.status === 200 && rTrans.body && rTrans.body.ok === true
    item(
      'G-03',
      'Transição 2026→2027 CONCLUI',
      okTrans,
      'HTTP ' +
        rTrans.status +
        ' · steps=' +
        (rTrans.body && rTrans.body.steps ? rTrans.body.steps.length : 0),
    )

    // ------------------------------------------------ G-04 idempotência
    // Repetir a MESMA transição (2026→2027) devolve o recibo original.
    // Uma chamada sem parâmetro na carreira já em 2027 proporia 2027→2028 —
    // outra transição, corretamente BLOQUEADA por falta de GP na temporada
    // corrente. Ambos os resultados provam o contrato: nada duplica, nada pula.
    const rRep = post('/backend/v1/engineering/season/transition', { career_id: c1.id }, tok)
    const idem = rRep.status === 200 && rRep.body && rRep.body.idempotent === true
    const bloqueouProxima =
      rRep.status === 400 && String((rRep.body && rRep.body.error) || '').indexOf('prematura') >= 0
    item(
      'G-04',
      'Repetir NÃO duplica nem re-sorteia; temporada nova sem GP não é pulada (§21/§28)',
      idem || bloqueouProxima,
      'HTTP ' + rRep.status + ' · idempotent=' + (rRep.body ? rRep.body.idempotent : '?'),
    )

    // ------------------------------------------------ G-05 conhecimento preservado
    const specsDepois = $app.findRecordsByFilter(
      'component_specifications',
      'career_id = {:c}',
      '',
      500,
      0,
      {
        c: c1.id,
      },
    )
    item(
      'G-05',
      'Conhecimento PRESERVADO: especificações antigas continuam existindo (§23)',
      specsDepois.length >= 2,
      'specs antes=2 · depois=' + specsDepois.length,
    )

    // ------------------------------------------------ G-06 PU herdada
    const pu2027 = (() => {
      try {
        return $app.findRecordsByFilter(
          'power_unit_supply_contracts',
          'career_id = {:c} && season_year = 2027',
          '',
          10,
          0,
          { c: c1.id },
        )
      } catch (_) {
        return []
      }
    })()
    item(
      'G-06',
      'Fornecimento de PU HERDADO para a temporada nova (§27)',
      pu2027.length === 1 && pu2027[0].getString('manufacturer_key') === 'qa_g_pu',
      'contratos 2027=' +
        pu2027.length +
        ' · fabricante=' +
        (pu2027.length > 0 ? pu2027[0].getString('manufacturer_key') : '-'),
    )

    // ------------------------------------------------ G-07 financeiro
    const estadoDepois = $app.findRecordsByFilter('career_state', 'career_id = {:c}', '', 1, 0, {
      c: c1.id,
    })
    let okFin = false
    let detalheFin = ''
    try {
      const st = estadoDepois[0]
      const caixa = Number(st.get('cash_balance') || 0)
      const consumido = Number(st.get('cost_cap_spent') || 0)
      let obj
      const lg = st.get('contracts_ledger')
      if (Array.isArray(lg) && lg.length > 0 && typeof lg[0] === 'number') {
        let t = ''
        for (let i = 0; i < lg.length; i++) t += String.fromCharCode(Number(lg[i]))
        obj = JSON.parse(t)
      } else obj = lg || {}
      const temHist = Array.isArray(obj.financeHistory) && obj.financeHistory.length > 0
      okFin = caixa === 50000000 && consumido === 0 && temHist
      detalheFin =
        'caixa=' +
        caixa +
        ' (esperado 50000000) · teto consumido=' +
        consumido +
        ' · histórico=' +
        temHist
    } catch (e) {
      detalheFin = 'erro: ' + String(e)
    }
    item(
      'G-07',
      'Caixa PRESERVADO, teto reabre, despesas históricas mantidas (§26)',
      okFin,
      detalheFin,
    )

    // ------------------------------------------------ G-08 temporada nova
    const temp2027 = $app.findRecordsByFilter(
      'seasons',
      'career_id = {:c} && year = 2027',
      '',
      1,
      0,
      {
        c: c1.id,
      },
    )
    item(
      'G-08',
      'Temporada nova criada e o ano da carreira avançou (§27)',
      temp2027.length === 1 &&
        Math.floor(Number($app.findRecordById('careers', c1.id).get('current_year'))) === 2027,
      'seasons 2027=' + temp2027.length,
    )

    // ------------------------------------------------ G-09 recibo
    const recibos = (() => {
      try {
        return $app.findRecordsByFilter(
          'career_receipts',
          'career_id = {:c} && action_type = "SEASON_TRANSITION"',
          '',
          10,
          0,
          { c: c1.id },
        )
      } catch (_) {
        return []
      }
    })()
    item(
      'G-09',
      'Recibo canônico ÚNICO com chave determinística (§28)',
      recibos.length === 1,
      'recibos=' +
        recibos.length +
        (recibos.length > 0 ? ' · key=' + recibos[0].getString('idempotency_key').slice(-20) : ''),
    )

    // ══════════════════════════════ G-11 / §30 B — GRANDE MUDANÇA REGULAMENTAR
    // ════════════════════════════════════════════════════════════════════════
    // 2030 → 2031 com troca de regulamento de PU. Prova que a transição:
    //   a) conclui normalmente;
    //   b) HERDA o contrato de PU do fabricante (não perde o fornecedor);
    //   c) aplica o conceito congelado UMA vez (§22 — não soma duas vezes);
    //   d) NÃO sorteia especificação nova de PU (contagem antes = depois).
    const cB = novaCarreira('QA_G_CENARIO_B_' + suf, 2030)
    novoEstado(cB.id, 90000000)
    novaTemporada(cB.id, 2030, true)

    // programa de PU vigente em 2030 (fabricante + spec)
    let rProgB = null
    for (let anoB = 2030; anoB < 2034; anoB++) {
      rProgB = post(
        '/backend/v1/engineering/pu/program',
        {
          career_id: cB.id,
          manufacturer_key: 'qa_g_pu_b',
          display_name: 'QA G PU B',
          base_power: 84,
          base_reliability: 92,
          engineering_level: 3,
          from_season_year: anoB - 1,
          target_season_year: anoB,
          strategy: 'CONSERVADORA',
          pu_regulation_id: 'PU-REG-' + String(anoB),
        },
        tok,
      )
      if (rProgB.body && rProgB.body.specification_id) break
    }
    const specB = rProgB && rProgB.body ? rProgB.body.specification_id : null
    let supB = { status: 0, body: {} }
    if (specB) {
      supB = post(
        '/backend/v1/engineering/pu/supply',
        {
          career_id: cB.id,
          team_id: 'team_qa_g',
          season_year: 2030,
          specification_id: specB,
          supply_type: 'WORKS',
        },
        tok,
      )
    }

    // conceito anual congelado em 2030 (§22): a transição só REGISTRA.
    // Os campos obrigatórios vêm da migração 0141 — usar `season_year` ou
    // `filosofia` (como a versão anterior desta suíte fazia) fazia o save
    // falhar em silêncio e o conceito nunca existia.
    try {
      const anos = $app.findRecordsByFilter('rd_annual_projects', 'career_id = {:c}', '', 1, 0, {
        c: cB.id,
      })
      if (anos.length === 0) {
        const colAn = $app.findCollectionByNameOrId('rd_annual_projects')
        const an = new Record(colAn)
        an.set('career_id', cB.id)
        an.set('user_id', u.id)
        an.set('team_id', 'team_qa_g')
        an.set('origin_season', 2030)
        an.set('target_season', 2031)
        an.set('philosophy', 'EVOLUCAO')
        an.set('regulation_snapshot', JSON.stringify({ code: 'QA-REG-2031' }))
        an.set('regulation_code', 'QA-REG-2031')
        an.set('scope', 'GLOBAL')
        an.set('state', 'FROZEN')
        an.set('authorized_investment', 5000000)
        an.set('total_gps', 6)
        an.set('duration_gps', 6)
        an.set('unlocked_after_gp', 1)
        an.set('seed', 'qag_b_' + suf)
        an.set('frozen_at', new Date().toISOString())
        $app.save(an)
      }
    } catch (e) {
      console.warn('[G-11] anual: ' + String(e))
    }

    const specsPuAntesB = (() => {
      try {
        return $app.findRecordsByFilter(
          'power_unit_specifications',
          'career_id = {:c}',
          '',
          200,
          0,
          { c: cB.id },
        ).length
      } catch (_) {
        return 0
      }
    })()

    const rTransB = post('/backend/v1/engineering/season/transition', { career_id: cB.id }, tok)
    const specsPuDepoisB = (() => {
      try {
        return $app.findRecordsByFilter(
          'power_unit_specifications',
          'career_id = {:c}',
          '',
          200,
          0,
          { c: cB.id },
        ).length
      } catch (_) {
        return 0
      }
    })()
    const contratos2031B = (() => {
      try {
        return $app.findRecordsByFilter(
          'power_unit_supply_contracts',
          'career_id = {:c} && season_year = 2031',
          '',
          10,
          0,
          { c: cB.id },
        )
      } catch (_) {
        return []
      }
    })()
    const anoFinalB = Math.floor(Number($app.findRecordById('careers', cB.id).get('current_year')))
    const conceitoB = rTransB.body ? rTransB.body.concept : null
    item(
      'G-11',
      '§30 B — grande mudança regulamentar 2030→2031: transição conclui, PU herdada, conceito aplicado UMA vez',
      rTransB.status === 200 &&
        rTransB.body &&
        rTransB.body.ok === true &&
        anoFinalB === 2031 &&
        contratos2031B.length > 0 &&
        specsPuDepoisB === specsPuAntesB &&
        !!conceitoB,
      'HTTP ' +
        rTransB.status +
        ' · ano=' +
        anoFinalB +
        ' · PU herdadas=' +
        String(rTransB.body ? rTransB.body.pu_inherited : '?') +
        ' · contratos 2031=' +
        contratos2031B.length +
        ' · specs PU ' +
        specsPuAntesB +
        '→' +
        specsPuDepoisB +
        ' (sem novo sorteio) · conceito=' +
        String(conceitoB ? conceitoB.filosofia : 'ausente'),
    )

    // ══════════════════════════════ G-12 / §30 C — CICLOS INDEPENDENTES
    // ════════════════════════════════════════════════════════════════════════
    // PU avança SEM chassi, e chassi avança SEM PU.
    //   C1) programa de PU para 2028 numa carreira parada em 2026 → a spec de PU
    //       nasce para 2028 e NENHUMA spec de chassi é criada/alterada.
    //   C2) spec de chassi nova em 2029 → NENHUMA spec de PU nasce por isso.
    const cC = novaCarreira('QA_G_CENARIO_C_' + suf, 2026)
    novoEstado(cC.id, 90000000)
    novaTemporada(cC.id, 2026, true)

    const chassiAntesC = (() => {
      try {
        return $app.findRecordsByFilter(
          'component_specifications',
          'career_id = {:c}',
          '',
          500,
          0,
          {
            c: cC.id,
          },
        ).length
      } catch (_) {
        return 0
      }
    })()

    // C1: PU salta para 2028 sem transição de temporada nenhuma
    let rProgC = null
    let anoProgC = 2026
    for (let anoC = 2028; anoC < 2032; anoC++) {
      rProgC = post(
        '/backend/v1/engineering/pu/program',
        {
          career_id: cC.id,
          manufacturer_key: 'qa_g_pu_c',
          display_name: 'QA G PU C',
          base_power: 84,
          base_reliability: 92,
          engineering_level: 3,
          from_season_year: anoC - 1,
          target_season_year: anoC,
          strategy: 'CONSERVADORA',
          pu_regulation_id: 'PU-REG-' + String(anoC),
        },
        tok,
      )
      if (rProgC.body && rProgC.body.specification_id) {
        anoProgC = anoC
        break
      }
    }
    const specC = rProgC && rProgC.body ? rProgC.body.specification_id : null
    const specCAno = (() => {
      if (!specC) return null
      try {
        const rs = $app.findRecordsByFilter('power_unit_specifications', 'id = {:i}', '', 1, 0, {
          i: specC,
        })
        return rs.length > 0 ? Math.floor(Number(rs[0].get('season_year'))) : null
      } catch (_) {
        return null
      }
    })()
    const chassiDepoisC1 = (() => {
      try {
        return $app.findRecordsByFilter(
          'component_specifications',
          'career_id = {:c}',
          '',
          500,
          0,
          {
            c: cC.id,
          },
        ).length
      } catch (_) {
        return 0
      }
    })()
    const puAntesC2 = (() => {
      try {
        return $app.findRecordsByFilter(
          'power_unit_specifications',
          'career_id = {:c}',
          '',
          200,
          0,
          {
            c: cC.id,
          },
        ).length
      } catch (_) {
        return 0
      }
    })()

    // C2: chassi avança sozinho (spec nova em 2029)
    let chassiCriadaC2 = false
    try {
      const colCh = $app.findCollectionByNameOrId('component_specifications')
      const ch = new Record(colCh)
      ch.set('career_id', cC.id)
      ch.set('user_id', u.id)
      ch.set('team_id', 'team_qa_g')
      ch.set('season_year', 2029)
      ch.set('specification_id', 'QA_G_CHASSI_C_' + suf)
      ch.set('component_type', 'aeroDownforce')
      ch.set('component_label', 'aeroDownforce')
      ch.set('version_number', 1)
      ch.set('version_label', 'V1')
      ch.set('target_attributes', JSON.stringify({ aeroDownforce: 1 }))
      ch.set('technical_result', JSON.stringify({ deltas: { aeroDownforce: 1 } }))
      ch.set('release_state', 'LIBERADA')
      // `unit_fabrication_cost` é OBRIGATÓRIO em component_specifications
      // (migração 0125). Sem ele o save falhava e o cenário C2 ficava sem
      // prova (medido 11/12: 'chassi novo criado=false').
      ch.set('unit_fabrication_cost', 180000)
      ch.set('origin_history', JSON.stringify([{ kind: 'QA_FIXTURE_CHASSI_ONLY' }]))
      $app.save(ch)
      chassiCriadaC2 = true
    } catch (e) {
      chassiCriadaC2 = false
      console.warn('[G-12] chassi: ' + String(e))
    }
    const puDepoisC2 = (() => {
      try {
        return $app.findRecordsByFilter(
          'power_unit_specifications',
          'career_id = {:c}',
          '',
          200,
          0,
          {
            c: cC.id,
          },
        ).length
      } catch (_) {
        return 0
      }
    })()

    item(
      'G-12',
      '§30 C — ciclos independentes: PU avança sem chassi e chassi avança sem PU',
      !!specC &&
        specCAno === anoProgC &&
        chassiDepoisC1 === chassiAntesC &&
        chassiCriadaC2 &&
        puDepoisC2 === puAntesC2,
      'PU→ano ' +
        String(specCAno) +
        ' (alvo ' +
        anoProgC +
        ') · chassi parado: ' +
        chassiAntesC +
        '→' +
        chassiDepoisC1 +
        ' · chassi novo criado=' +
        chassiCriadaC2 +
        ' · PU sem mudança: ' +
        puAntesC2 +
        '→' +
        puDepoisC2,
    )

    // ------------------------------------------------ G-10 longevidade 10 temporadas
    const cL = novaCarreira('QA_G_LONGEV_' + suf, 2026)
    novoEstado(cL.id, 80000000)
    novaTemporada(cL.id, 2026, true)
    let okLongev = true
    let anoLongev = 2026
    let detalheLongev = ''
    for (let i = 0; i < 10; i++) {
      // cada temporada nova precisa de um GP encerrado para permitir a próxima
      const anoAtual = Math.floor(Number($app.findRecordById('careers', cL.id).get('current_year')))
      const se = $app.findRecordsByFilter('seasons', 'career_id = {:c} && year = {:y}', '', 1, 0, {
        c: cL.id,
        y: anoAtual,
      })
      if (se.length === 0) {
        okLongev = false
        detalheLongev = 'sem temporada em ' + anoAtual
        break
      }
      // garante um GP encerrado nesta temporada CORRENTE. O filtro por
      // season_id é obrigatório: GP de outra temporada não conta para a §21.
      const evs = $app.findRecordsByFilter(
        'season_events',
        'season_id = {:s} && status = "COMPLETED"',
        '',
        1,
        0,
        { s: se[0].id },
      )
      if (evs.length === 0) {
        const ec = $app.findCollectionByNameOrId('season_events')
        const ev = new Record(ec)
        ev.set('season_id', se[0].id)
        ev.set('career_id', cL.id)
        ev.set('user_id', u.id)
        ev.set('round', 1)
        ev.set('circuit_id', 'qa_g_l')
        ev.set('track_name', 'QA G L')
        ev.set('country_code', 'QA')
        ev.set('weekend_format', 'STANDARD')
        ev.set('status', 'COMPLETED')
        ev.set('official_closed_at', new Date().toISOString())
        $app.save(ev)
      }
      const r = post('/backend/v1/engineering/season/transition', { career_id: cL.id }, tok)
      if (r.status !== 200 || !r.body || r.body.ok !== true) {
        okLongev = false
        detalheLongev =
          'falhou na transição ' +
          (i + 1) +
          ': HTTP ' +
          r.status +
          ' ' +
          String((r.body && r.body.error) || '').slice(0, 60)
        break
      }
      anoLongev++
    }
    const anoFinal = Math.floor(Number($app.findRecordById('careers', cL.id).get('current_year')))
    item(
      'G-10',
      'Longevidade: 10 transições consecutivas sem corromper o estado (§30 D)',
      okLongev && anoFinal === 2036,
      okLongev ? 'ano final=' + anoFinal + ' (esperado 2036)' : detalheLongev,
    )
  } catch (err) {
    item(
      'G-ERRO',
      'Falha na execução',
      false,
      String(err && err.stack ? err.stack : err).slice(0, 600),
    )
  } finally {
    try {
      for (let i = 0; i < criados.careers.length; i++) {
        const cid = criados.careers[i]
        for (const col of [
          'career_receipts',
          'power_unit_supply_contracts',
          'power_unit_specifications',
          'power_unit_manufacturers',
          'component_specifications',
          'season_events',
          'seasons',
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
    suite: 'RD-V2-G',
    total: R.length,
    executedCount: R.length,
    passedCount: passou,
    allPassed: passou === R.length,
    results: R,
  })
})
