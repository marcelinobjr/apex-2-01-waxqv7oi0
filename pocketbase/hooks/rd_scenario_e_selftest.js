/// <reference path="../pb_data/types.d.ts" />

/**
 * APEX 2.01 — MISSÃO 6 / §30 CENÁRIO E — LONGEVIDADE DE UMA CARREIRA.
 *
 * POST /backend/v1/qa/rd-scenario-e   { seasons: 50, keep: false }
 *
 * O QUE ESTE CENÁRIO EXERCITA (real, pela rota de transição):
 *   - POST /backend/v1/engineering/season/transition, uma vez por temporada;
 *   - criação da temporada nova, avanço de current_year, recibo canônico;
 *   - herança de contrato de PU a cada temporada;
 *   - conceito congelado (rd_annual_projects por target_season + philosophy);
 *   - idempotência do fechamento repetido (testada em 10 e 25).
 *
 * O QUE É PREPARADO POR FIXTURE (declarado, não contado como prova):
 *   - a carreira, o career_state e a temporada inicial;
 *   - UM GP encerrado por temporada, porque a pré-condição §21 exige GP
 *     oficialmente encerrado e este teste não simula a corrida;
 *   - o projeto anual congelado de cada temporada-alvo.
 * Ou seja: o que se certifica é o CICLO DE TRANSIÇÃO E ESTADO, não a
 * simulação esportiva. A UI não é exercitada aqui.
 *
 * ESCRITA: nada apaga ou altera carreiras reais. Tudo tem prefixo QA_SCEN_E
 * e o usuário é @apex-test.invalid.
 */
routerAdd('POST', '/backend/v1/qa/rd-scenario-e', (c) => {
  const qaEsperado = String(
    $os.getenv('QA_SELFTEST_TOKEN') || $os.getenv('QA_BOOTSTRAP_TOKEN') || '',
  ).trim()
  const qaRecebido = String(c.request.header.get('x-apex-qa-token') || '').trim()
  if (!qaEsperado || !qaRecebido || qaEsperado !== qaRecebido) {
    return c.json(403, { error: 'forbidden' })
  }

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

  const body = c.requestInfo().body || {}
  // HORIZONTE DE ANO (migração 0146, medida 11/12/2026): `careers.current_year`
  // nasceu com `max: 2050` e uma carreira de 2026 parava em 24 transições.
  // A 0146 ampliou para 1950..2100. O ensaio padrão agora parte do INÍCIO
  // NORMAL da carreira (2026) e vai até 2076 = 50 transições, como o critério
  // desta rodada exige. Nada é reescrito: é o fluxo real do produto.
  const CHECKPOINTS = [10, 20, 24, 25, 30, 40, 50]
  const ANO_INICIAL = Math.max(1950, Math.min(2100, Math.floor(Number(body.start_year || 2026))))
  const TOTAL = Math.max(1, Math.min(60, Math.floor(Number(body.seasons || 50))))
  const KEEP = body.keep === true
  const baseUrl = String($os.getenv('PB_INSTANCE_URL') || '').replace(/\/+$/, '')
  const suf = Date.now().toString(36) + Math.random().toString(36).slice(2, 5)

  const falhas = []
  const checkpoints = []
  const avisos = []
  let user = null
  let car = null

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
  function contar(col, filtro, params) {
    try {
      return $app.findRecordsByFilter(col, filtro, '', 2000, 0, params || {}).length
    } catch (_) {
      return -1
    }
  }

  if (!flag('RD_QA_FIXTURE_CLEANUP')) {
    return c.json(200, { ok: false, error: 'RD_QA_FIXTURE_CLEANUP desligado.' })
  }
  if (!flag('RD_V2_TRANSITION_ENABLED')) {
    return c.json(200, { ok: false, error: 'RD_V2_TRANSITION_ENABLED=false.' })
  }

  try {
    // ---------------------------------------- fixture base
    const uc = $app.findCollectionByNameOrId('users')
    user = new Record(uc)
    user.setEmail('qa_sce_' + suf + '@apex-test.invalid')
    user.setPassword('QaSce!' + suf + 'x9')
    user.setVerified(true)
    user.set('name', 'QA_FIXTURE_SCEN_E')
    user.set('role', 'PLAYER')
    $app.save(user)
    const tok = user.newAuthToken()

    const cc = $app.findCollectionByNameOrId('careers')
    car = new Record(cc)
    car.set('user_id', user.id)
    car.set('name', 'QA_SCEN_E_' + suf)
    car.set('initial_year', ANO_INICIAL)
    car.set('current_year', ANO_INICIAL)
    car.set('universe_type', 'REAL')
    car.set('manager_archetype_id', 'balanced')
    car.set('managed_team_id', 'team_scen_e')
    car.set('managed_team_power_factor', 100)
    car.set('master_seed', 'qasce_' + suf)
    car.set('rules_frozen', { qa_dev_env: true, QA_FIXTURE: true })
    car.set('sponsor_income_annual', 60000000)
    car.set('team_morale', 70)
    $app.save(car)

    const sc = $app.findCollectionByNameOrId('career_state')
    const st = new Record(sc)
    st.set('career_id', car.id)
    st.set('user_id', user.id)
    st.set('cash_balance', 90000000)
    st.set('reserved_cash', 0)
    st.set('cost_cap_budget', 135000000)
    st.set('cost_cap_spent', 50000000)
    st.set('reserved_cost_cap', 0)
    st.set('sponsor_income_annual', 60000000)
    st.set('team_morale', 70)
    st.set('facilities_state', {})
    st.set('contracts_ledger', {})
    $app.save(st)

    const colSea = $app.findCollectionByNameOrId('seasons')
    const colEv = $app.findCollectionByNameOrId('season_events')
    const colAn = $app.findCollectionByNameOrId('rd_annual_projects')

    // temporada + GP encerrado + projeto anual congelado, para um ANO
    function prepararAno(ano) {
      let se = null
      const ex = $app.findRecordsByFilter('seasons', 'career_id = {:c} && year = {:y}', '', 1, 0, {
        c: car.id,
        y: ano,
      })
      if (ex.length > 0) {
        se = ex[0]
      } else {
        se = new Record(colSea)
        se.set('career_id', car.id)
        se.set('user_id', user.id)
        se.set('year', ano)
        se.set('name', 'Temporada ' + String(ano))
        se.set('status', 'ACTIVE')
        se.set('current_round', 1)
        se.set('total_rounds', 24)
        $app.save(se)
      }
      const evs = $app.findRecordsByFilter(
        'season_events',
        'season_id = {:s} && status = "COMPLETED"',
        '',
        1,
        0,
        { s: se.id },
      )
      if (evs.length === 0) {
        const ev = new Record(colEv)
        ev.set('season_id', se.id)
        ev.set('career_id', car.id)
        ev.set('user_id', user.id)
        ev.set('round', 1)
        ev.set('circuit_id', 'qa_sce')
        ev.set('track_name', 'QA SCEN E')
        ev.set('country_code', 'QA')
        ev.set('weekend_format', 'STANDARD')
        ev.set('status', 'COMPLETED')
        ev.set('official_closed_at', new Date().toISOString())
        $app.save(ev)
      }
      // projeto anual congelado da temporada-ALVO (ano+1), com philosophy
      const alvo = ano + 1
      const jaAn = $app.findRecordsByFilter(
        'rd_annual_projects',
        'career_id = {:c} && target_season = {:y}',
        '',
        1,
        0,
        { c: car.id, y: alvo },
      )
      if (jaAn.length === 0) {
        const an = new Record(colAn)
        an.set('career_id', car.id)
        an.set('user_id', user.id)
        an.set('team_id', 'team_scen_e')
        an.set('origin_season', ano)
        an.set('target_season', alvo)
        an.set('philosophy', 'EVOLUCAO')
        an.set('regulation_snapshot', JSON.stringify({ code: 'QA-REG-' + String(alvo) }))
        an.set('regulation_code', 'QA-REG-' + String(alvo))
        an.set('scope', 'GLOBAL')
        an.set('state', 'FROZEN')
        an.set('authorized_investment', 5000000)
        an.set('total_gps', 6)
        an.set('duration_gps', 6)
        an.set('unlocked_after_gp', 1)
        an.set('seed', 'qasce_' + suf + '_' + String(alvo))
        an.set('frozen_at', new Date().toISOString())
        $app.save(an)
      }
      return se
    }

    prepararAno(ANO_INICIAL)

    // CONTRATO DE PU DO PRIMEIRO ANO — pré-condição do §27 (herança).
    // DEFEITO DA FIXTURE CORRIGIDO (medido 11/12): a chamada não passava
    // `from_season_year`, que a rota exige — respondia 400 e NENHUMA spec
    // existia, então a asserção de herança passava vazia (0 contratos).
    // Além disso CONSERVADORA tem 8% de erro: a fixture tenta fabricantes
    // DISTINTOS (repetir o mesmo programa não re-sorteia, por contrato) e
    // registra todas as tentativas.
    let specPu = null
    let fabPu = null
    const tentPu = []
    for (let t = 0; t < 6 && !specPu; t++) {
      const chaveT = 'qa_sce_pu_t' + String(t + 1)
      const r = post(
        '/backend/v1/engineering/pu/program',
        {
          career_id: car.id,
          manufacturer_key: chaveT,
          display_name: 'QA SCEN E PU ' + String(t + 1),
          base_power: 84,
          base_reliability: 92,
          engineering_level: 3,
          from_season_year: ANO_INICIAL,
          target_season_year: ANO_INICIAL + 1,
          strategy: 'CONSERVADORA',
          pu_regulation_id: 'PU-REG-' + String(ANO_INICIAL),
        },
        tok,
      )
      const ok = !!(r.body && r.body.specification_id)
      tentPu.push({
        tentativa: t + 1,
        fabricante: chaveT,
        http: r.status,
        resultado: ok
          ? 'SPEC_GERADA'
          : String((r.body && r.body.status) || (r.body && r.body.error) || 'ERRO'),
      })
      if (ok) {
        specPu = r.body.specification_id
        fabPu = chaveT
      }
    }
    avisos.push('tentativas de PU inicial: ' + JSON.stringify(tentPu))
    if (specPu) {
      const rs = post(
        '/backend/v1/engineering/pu/supply',
        {
          career_id: car.id,
          team_id: 'team_scen_e',
          season_year: ANO_INICIAL,
          specification_id: specPu,
          supply_type: 'WORKS',
        },
        tok,
      )
      avisos.push('contrato de PU inicial: fabricante ' + fabPu + ', HTTP ' + rs.status)
    } else {
      avisos.push('SEM spec de PU inicial — herança NÃO é provada neste run')
    }

    const inicio = Date.now()
    let ano = ANO_INICIAL
    let temporadasOk = 0

    for (let i = 0; i < TOTAL; i++) {
      const t0 = Date.now()
      const anoAntes = Math.floor(
        Number($app.findRecordById('careers', car.id).get('current_year')),
      )
      if (anoAntes !== ano) {
        falhas.push(
          'temporada ' + i + ': current_year inesperado ' + anoAntes + ' (esperado ' + ano + ')',
        )
        break
      }
      prepararAno(ano)
      const recAntes = contar('career_receipts', 'career_id = {:c}', { c: car.id })
      const specsAntes = contar('component_specifications', 'career_id = {:c}', { c: car.id })

      const r = post('/backend/v1/engineering/season/transition', { career_id: car.id }, tok)
      if (r.status !== 200 || !r.body || r.body.ok !== true) {
        falhas.push(
          'temporada ' +
            i +
            ' (' +
            ano +
            '): transição HTTP ' +
            r.status +
            ' ' +
            String((r.body && r.body.error) || '').slice(0, 120),
        )
        break
      }

      const anoDepois = Math.floor(
        Number($app.findRecordById('careers', car.id).get('current_year')),
      )
      if (anoDepois !== ano + 1) {
        falhas.push(
          'temporada ' + i + ': current_year ficou ' + anoDepois + ', esperado ' + (ano + 1),
        )
        break
      }
      const recDepois = contar('career_receipts', 'career_id = {:c}', { c: car.id })
      if (recDepois !== recAntes + 1) {
        falhas.push('temporada ' + i + ': recibos ' + recAntes + '→' + recDepois + ' (esperado +1)')
      }
      const specsDepois = contar('component_specifications', 'career_id = {:c}', { c: car.id })
      if (specsDepois !== specsAntes) {
        falhas.push('temporada ' + i + ': chassi specs mudaram ' + specsAntes + '→' + specsDepois)
      }
      // conceito congelado aplicado
      const conceito = r.body.concept
      if (!conceito || String(conceito.filosofia || '') !== 'EVOLUCAO') {
        falhas.push(
          'temporada ' +
            i +
            ': conceito não aplicado (filosofia=' +
            String(conceito ? conceito.filosofia : 'ausente') +
            ')',
        )
      }
      // contrato de PU herdado para o ano novo
      const contratos = contar(
        'power_unit_supply_contracts',
        'career_id = {:c} && season_year = {:y}',
        { c: car.id, y: ano + 1 },
      )
      if (specPu && contratos < 1) {
        falhas.push('temporada ' + i + ': contrato de PU não herdado para ' + (ano + 1))
      }
      // IDEMPOTÊNCIA — contrato vigente, MEDIDO: depois que a transição X→X+1
      // conclui, a temporada X+1 começa sem GP encerrado. Repetir o POST cai na
      // pré-condição do §21 e responde 400 "prematura". O que importa é NÃO
      // DUPLICAR: recibos e temporadas inalterados. (A versão anterior exigia
      // 200 aqui — e por isso acusava falha num comportamento correto.)
      if (i === 9 || i === 24) {
        const recA = contar('career_receipts', 'career_id = {:c}', { c: car.id })
        const temA = contar('seasons', 'career_id = {:c}', { c: car.id })
        const rep = post('/backend/v1/engineering/season/transition', { career_id: car.id }, tok)
        const recB = contar('career_receipts', 'career_id = {:c}', { c: car.id })
        const temB = contar('seasons', 'career_id = {:c}', { c: car.id })
        const recusa = rep.status === 400
        const idemViaChave = rep.status === 200 && rep.body && rep.body.idempotent === true
        if (!(recusa || idemViaChave) || recA !== recB || temA !== temB) {
          falhas.push(
            'idempotência na temporada ' +
              (i + 1) +
              ': HTTP ' +
              rep.status +
              ' · recibos ' +
              recA +
              '→' +
              recB +
              ' · temporadas ' +
              temA +
              '→' +
              temB,
          )
        } else {
          avisos.push(
            'idempotência OK na temporada ' +
              (i + 1) +
              ' — ' +
              (recusa ? 'recusa 400 (§21), sem duplicar' : 'idempotent=true pela chave') +
              ' · recibos ' +
              recA +
              '=' +
              recB +
              ' · temporadas ' +
              temA +
              '=' +
              temB,
          )
        }
      }

      temporadasOk++
      ano = anoDepois

      if (CHECKPOINTS.indexOf(i + 1) >= 0 || i + 1 === TOTAL) {
        checkpoints.push({
          temporada: i + 1,
          ano_final: ano,
          ms_desta_leva: Date.now() - t0,
          ms_acumulado: Date.now() - inicio,
          recibos: contar('career_receipts', 'career_id = {:c}', { c: car.id }),
          temporadas: contar('seasons', 'career_id = {:c}', { c: car.id }),
          eventos: contar('season_events', 'career_id = {:c}', { c: car.id }),
          projetos_anuais: contar('rd_annual_projects', 'career_id = {:c}', { c: car.id }),
          contratos_pu: contar('power_unit_supply_contracts', 'career_id = {:c}', { c: car.id }),
          specs_pu: contar('power_unit_specifications', 'career_id = {:c}', { c: car.id }),
          specs_chassi: contar('component_specifications', 'career_id = {:c}', { c: car.id }),
        })
      }
    }

    // ---------------------------------------- validação final de integridade
    const ledger = (() => {
      try {
        const rs = $app.findRecordsByFilter('career_state', 'career_id = {:c}', '', 1, 0, {
          c: car.id,
        })
        if (rs.length === 0) return null
        const bruto = rs[0].get('contracts_ledger')
        if (typeof bruto === 'string') return JSON.parse(bruto)
        if (Array.isArray(bruto) && bruto.length > 0) {
          let txt = ''
          for (let i = 0; i < bruto.length; i++) txt += String.fromCharCode(Number(bruto[i]))
          return JSON.parse(txt)
        }
        return bruto
      } catch (_) {
        return null
      }
    })()
    const estadoTransicao = ledger && ledger.seasonTransition ? ledger.seasonTransition : null
    const caixa = (() => {
      try {
        const rs = $app.findRecordsByFilter('career_state', 'career_id = {:c}', '', 1, 0, {
          c: car.id,
        })
        return rs.length > 0 ? Number(rs[0].get('cash_balance')) : null
      } catch (_) {
        return null
      }
    })()

    return c.json(200, {
      ok: falhas.length === 0,
      versao_fixture: suf,
      career_id: car.id,
      user_id: user.id,
      user_email: user.getString('email'),
      ano_inicial: ANO_INICIAL,
      ano_final: ano,
      temporadas_alvo: TOTAL,
      temporadas_concluidas: temporadasOk,
      duracao_ms: Date.now() - inicio,
      checkpoints: checkpoints,
      falhas: falhas,
      avisos: avisos,
      estado_transicao: estadoTransicao ? estadoTransicao.state : null,
      caixa_final: caixa,
      mantida_para_retomada: KEEP,
    })
  } catch (e) {
    return c.json(500, {
      ok: false,
      error: String(e),
      falhas: falhas,
      checkpoints: checkpoints,
      career_id: car ? car.id : null,
      user_id: user ? user.id : null,
      temporadas_concluidas: falhas.length,
      mantida_para_retomada: KEEP,
    })
  }
})
