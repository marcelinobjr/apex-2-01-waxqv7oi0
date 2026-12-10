/// <reference path="../pb_data/types.d.ts" />

/**
 * APEX 2.01 — MISSÃO 5 (§2): CICLO FÍSICO COMPLETO, ponta a ponta.
 *
 * POST /backend/v1/qa/rd-industrial-int
 *
 * Percorre o fluxo REAL, sem atalho de fixture:
 *
 *   especificação (AGUARDANDO_LIBERACAO)
 *     → liberação (rota de ciclo de vida)
 *     → ordem de fabricação (rota industrial)
 *     → autorização financeira (na própria rota, transacional)
 *     → consumo de capacidade (process-cycle)
 *     → entrega ao estoque (unidade física com serial próprio)
 *     → instalação no cockpit (rota de instalação física V2)
 *     → conferência no resolvedor por cockpit
 *
 * Prove ainda: fabricação de versão anterior liberada, recusa de spec não
 * liberada, identificação individual da unidade, histórico, ausência de nova
 * cobrança na instalação, impossibilidade de instalar a mesma unidade nos dois
 * carros, e rollback quando a operação falha.
 *
 * NOTA DE AMBIENTE: as famílias canônicas da INDÚSTRIA são `suspension`,
 * `floor`, etc. A fixture visual usa os nomes da missão 4 (`suspensao`). Esta
 * suíte cria as próprias especificações com o nome industrial — é o contrato
 * que a rota industrial exige.
 */
routerAdd('POST', '/backend/v1/qa/rd-industrial-int', (c) => {
  const qaEsperado = String(
    $os.getenv('QA_SELFTEST_TOKEN') || $os.getenv('QA_BOOTSTRAP_TOKEN') || '',
  ).trim()
  const qaRecebido = String(c.request.header.get('x-apex-qa-token') || '').trim()
  if (!qaEsperado || !qaRecebido || qaEsperado !== qaRecebido) {
    return c.json(403, { error: 'forbidden', envPresent: qaEsperado.length > 0 })
  }

  const flagLigada = (() => {
    let v = null
    try {
      const a = $os.getenv('RD_QA_FIXTURE_CLEANUP')
      if (a !== undefined && a !== null && String(a).trim() !== '') v = String(a)
    } catch (_) {}
    if (v === null) {
      try {
        const b = $secrets.get('RD_QA_FIXTURE_CLEANUP')
        if (b !== undefined && b !== null && String(b).trim() !== '') v = String(b)
      } catch (_) {}
    }
    if (v === null) return false
    const n = v.trim().toLowerCase()
    return n === 'true' || n === '1'
  })()
  if (!flagLigada) {
    return c.json(403, {
      suite: 'RD-V2-INDUSTRIAL-INT',
      ok: false,
      error: 'RD_QA_FIXTURE_CLEANUP desligado.',
      results: [],
    })
  }

  const baseUrl = String($os.getenv('PB_INSTANCE_URL') || '').replace(/\/+$/, '')
  const R = []
  const item = (id, nome, passou, detalhe) =>
    R.push({ id: id, name: nome, executed: true, passed: passou === true, detail: detalhe || '' })
  const criado = { users: [], careers: [], specs: [] }

  try {
    const suf = Date.now().toString(36) + Math.random().toString(36).slice(2, 5)

    // ---------- fixtures ----------
    const uc = $app.findCollectionByNameOrId('users')
    const u = new Record(uc)
    u.setEmail('qa_ind_' + suf + '@apex-test.invalid')
    u.setPassword('QaInd!' + suf + 'x9')
    u.setVerified(true)
    u.set('name', 'QA_FIXTURE_IND')
    u.set('role', 'PLAYER')
    $app.save(u)
    criado.users.push(u.id)
    const tok = u.newAuthToken()

    const cc = $app.findCollectionByNameOrId('careers')
    const car = new Record(cc)
    car.set('user_id', u.id)
    car.set('name', 'QA_IND_' + suf)
    car.set('initial_year', 2026)
    car.set('current_year', 2026)
    car.set('universe_type', 'REAL')
    car.set('manager_archetype_id', 'balanced')
    car.set('managed_team_id', 'team_qa_ind')
    car.set('managed_team_power_factor', 100)
    car.set('master_seed', 'qaind_' + suf)
    car.set('rules_frozen', { qa_dev_env: true, QA_FIXTURE: true })
    car.set('sponsor_income_annual', 60000000)
    car.set('team_morale', 70)
    $app.save(car)
    criado.careers.push(car.id)

    const sc = $app.findCollectionByNameOrId('career_state')
    const st = new Record(sc)
    st.set('career_id', car.id)
    st.set('user_id', u.id)
    st.set('cash_balance', 500000000)
    st.set('reserved_cash', 0)
    st.set('cost_cap_budget', 500000000)
    st.set('cost_cap_spent', 0)
    st.set('reserved_cost_cap', 0)
    st.set('sponsor_income_annual', 60000000)
    st.set('team_morale', 70)
    $app.save(st)

    // especificações com o NOME INDUSTRIAL (suspension)
    const specCol = $app.findCollectionByNameOrId('component_specifications')
    const criarSpec = (specId, versao, release) => {
      const rec = new Record(specCol)
      rec.set('career_id', car.id)
      rec.set('user_id', u.id)
      // A rota industrial exige que a especificação pertença à equipe e à
      // temporada da carreira. Usa o MESMO team_id gerenciado, não um literal.
      rec.set('team_id', car.getString('managed_team_id'))
      rec.set('season_year', 2026)
      rec.set('specification_id', specId)
      rec.set('component_type', 'suspension')
      rec.set('component_label', 'Suspensão')
      rec.set('version_number', versao)
      rec.set('version_label', 'V' + versao)
      rec.set('target_attributes', ['mechanicalGrip', 'chassisBalance'])
      rec.set(
        'technical_result',
        JSON.stringify({
          outcome: 'DESIGNED',
          deltas: { mechanicalGrip: 2.0, chassisBalance: 1.0 },
          qa_fixture: true,
        }),
      )
      rec.set('release_state', release)
      rec.set('unit_fabrication_cost', 180000)
      rec.set('origin_history', JSON.stringify(['QA_FIXTURE']))
      $app.save(rec)
      criado.specs.push(rec.id)
      return rec
    }
    // version_number tem minimo 1 na colecao (medido). A "versao anterior" e a
    // V1 (ja liberada); a nova e a V2 (que sera liberada no teste).
    // specification_id ÚNICO por carreira (o índice exige)
    const specOld = criarSpec('QA_IND_' + suf + '_V1', 1, 'LIBERADA')
    const specBloq = criarSpec('QA_IND_' + suf + '_V2', 2, 'AGUARDANDO_LIBERACAO')
    const ID_V1 = specOld.getString('specification_id')
    const ID_V2 = specBloq.getString('specification_id')

    const postar = (rota, corpo) => {
      const r = $http.send({
        url: baseUrl + rota,
        method: 'POST',
        timeout: 90,
        headers: { 'Content-Type': 'application/json', Authorization: tok },
        body: JSON.stringify(corpo || {}),
      })
      let j = null
      try {
        j = r.json
      } catch (_) {}
      return { status: r.statusCode, body: j }
    }

    // ---------- IND-01: fabricar spec NÃO liberada é recusado ----------
    const r1 = postar('/backend/v1/engineering/industrial-orders/authorize', {
      career_id: car.id,
      team_id: 'team_qa_ind',
      season_year: 2026,
      operation: 'FABRICATION',
      component_type: 'suspension',
      specification_id: ID_V2,
      quantity: 1,
    })
    item(
      'IND-01',
      'Fabricação de especificação NÃO liberada é recusada',
      r1.status === 400,
      'HTTP ' + r1.status + ' · ' + String((r1.body && r1.body.message) || '').slice(0, 90),
    )

    // ---------- IND-02: liberar, então autorizar ----------
    const rl = postar('/backend/v1/rd/v2/spec-release', {
      career_id: car.id,
      specification_id: ID_V2,
      action: 'RELEASE',
    })
    // A rota devolve, em caso de corrida, a instrução explícita de repetir: a
    // segunda chamada é idempotente e devolve a ordem original. O teste repete
    // uma vez, como um cliente real faria.
    let r2 = postar('/backend/v1/engineering/industrial-orders/authorize', {
      career_id: car.id,
      team_id: 'team_qa_ind',
      season_year: 2026,
      operation: 'FABRICATION',
      component_type: 'suspension',
      specification_id: ID_V2,
      quantity: 1,
    })
    if (r2.status !== 200) {
      r2 = postar('/backend/v1/engineering/industrial-orders/authorize', {
        career_id: car.id,
        team_id: 'team_qa_ind',
        season_year: 2026,
        operation: 'FABRICATION',
        component_type: 'suspension',
        specification_id: ID_V2,
        quantity: 1,
      })
    }
    const ordem = (r2.body && (r2.body.order || r2.body.order_dto)) || {}
    const ordemId = ordem.id || (r2.body && r2.body.orderId) || ''
    item(
      'IND-02',
      'Liberar e então autorizar a fabricação funciona',
      rl.status === 200 && r2.status === 200 && !!(r2.body && r2.body.authorized) && !!ordemId,
      'liberação=' + rl.status + ' · autorização=' + r2.status + ' · ordem=' + ordemId,
    )

    // ---------- IND-03: cobrança e capacidade ----------
    const costAut = Number(
      ordem.unitCostAuthorized || (r2.body && r2.body.unit_cost_authorized) || 0,
    )
    const pts = Number(ordem.pointsRequired || (r2.body && r2.body.points_required) || 0)
    item(
      'IND-03',
      'Custo industrial homologado (suspensão = 180.000) e capacidade exigida (2 pontos)',
      costAut === 180000 && pts === 2,
      'custo=' + costAut + ' · pontos=' + pts,
    )

    // ---------- IND-04: processar até entregar ao estoque ----------
    let entrega = null
    let ultimo = null
    for (let i = 0; i < 20; i++) {
      ultimo = postar('/backend/v1/engineering/industrial-orders/process-cycle', {
        career_id: car.id,
        team_id: 'team_qa_ind',
        season_year: 2026,
        order_id: ordemId,
      })
      const b = ultimo.body || {}
      const estados = String(b.state || (b.order && b.order.state) || '')
      if (estados === 'CONCLUIDA') {
        entrega = b
        break
      }
      if (ultimo.status !== 200) break
    }
    const unidades = (() => {
      try {
        return $app.findRecordsByFilter('car_components', 'career_id = {:c}', '', 50, 0, {
          c: car.id,
        })
      } catch (_) {
        return []
      }
    })()
    item(
      'IND-04',
      'Ciclo consome capacidade e entrega a unidade física ao estoque',
      unidades.length >= 1,
      'unidades no estoque=' + unidades.length + ' · último HTTP=' + (ultimo ? ultimo.status : 0),
    )

    // ---------- IND-05: identificação individual e histórico ----------
    const un = unidades.length > 0 ? unidades[0] : null
    const serial = un ? String(un.getString('physical_serial') || '') : ''
    const temSpec = un ? String(un.getString('specification_id') || '') === ID_V2 : false
    item(
      'IND-05',
      'A unidade tem identificação individual e vínculo com a especificação',
      !!un && serial !== '' && temSpec,
      'serial=' + serial + ' · vínculo=' + temSpec,
    )

    // ---------- IND-06: instalar no cockpit 1 sem nova cobrança ----------
    const caixaAntes = (() => {
      try {
        return Number(
          $app
            .findRecordsByFilter('career_state', 'career_id = {:c}', '', 1, 0, { c: car.id })[0]
            .get('cash_balance'),
        )
      } catch (_) {
        return -1
      }
    })()
    const r6 = postar('/backend/v1/engineering/v2/physical-installation', {
      career_id: car.id,
      car_index: 1,
      physical_unit_id: un ? un.id : '',
      component_type: 'suspension',
      idempotency_key: 'QA_IND_INST_' + suf,
    })
    const caixaDepois = (() => {
      try {
        return Number(
          $app
            .findRecordsByFilter('career_state', 'career_id = {:c}', '', 1, 0, { c: car.id })[0]
            .get('cash_balance'),
        )
      } catch (_) {
        return -1
      }
    })()
    item(
      'IND-06',
      'Instalação no cockpit 1 sem nova cobrança financeira',
      r6.status === 200 && caixaAntes === caixaDepois,
      'HTTP ' + r6.status + ' · caixa ' + caixaAntes + ' → ' + caixaDepois,
    )

    // ---------- IND-07: mesma unidade NÃO pode estar em dois carros ----------
    const r7 = postar('/backend/v1/engineering/v2/physical-installation', {
      career_id: car.id,
      car_index: 2,
      physical_unit_id: un ? un.id : '',
      component_type: 'suspension',
      idempotency_key: 'QA_IND_INST2_' + suf,
    })
    let instaladasC1 = 0
    let instaladasC2 = 0
    try {
      const todas = $app.findRecordsByFilter('car_components', 'career_id = {:c}', '', 50, 0, {
        c: car.id,
      })
      for (const x of todas) {
        const inst = x.get('is_installed') === true || String(x.get('is_installed')) === 'true'
        if (!inst) continue
        const idx = Number(x.get('car_index') || 0)
        if (idx === 1) instaladasC1++
        if (idx === 2) instaladasC2++
      }
    } catch (_) {}
    item(
      'IND-07',
      'A mesma unidade NÃO fica nos dois cockpits ao mesmo tempo',
      instaladasC1 + instaladasC2 <= 1,
      'instaladas carro1=' +
        instaladasC1 +
        ' carro2=' +
        instaladasC2 +
        ' · 2ª tentativa HTTP=' +
        r7.status,
    )

    // ---------- IND-08: resolvedor enxerga a contribuição do cockpit 1 ----------
    let contrib1 = 0
    try {
      const r8 = $http.send({
        url: baseUrl + '/backend/v1/rd/v2/cockpit-config?career_id=' + car.id,
        method: 'GET',
        timeout: 60,
        headers: { Authorization: tok },
      })
      const j8 = r8.json || {}
      contrib1 = Number(
        (j8.contribution && j8.contribution['1'] && j8.contribution['1'].mechanicalGrip) || 0,
      )
    } catch (_) {}
    item(
      'IND-08',
      'O resolvedor por cockpit enxerga o ganho da peça instalada',
      contrib1 === 2,
      'contribuição mechanicalGrip no carro 1 = ' + contrib1 + ' (esperado 2.0)',
    )

    // ---------- IND-09: versão anterior liberada também fabrica ----------
    const r9 = postar('/backend/v1/engineering/industrial-orders/authorize', {
      career_id: car.id,
      team_id: 'team_qa_ind',
      season_year: 2026,
      operation: 'FABRICATION',
      component_type: 'suspension',
      specification_id: ID_V1,
      quantity: 1,
    })
    item(
      'IND-09',
      'Versão ANTERIOR liberada também pode ser fabricada',
      r9.status === 200 && !!(r9.body && r9.body.authorized),
      'HTTP ' + r9.status,
    )

    // ---------- IND-10: fabricar spec inexistente falha e não cobra ----------
    const caixaAntesFalha = (() => {
      try {
        return Number(
          $app
            .findRecordsByFilter('career_state', 'career_id = {:c}', '', 1, 0, { c: car.id })[0]
            .get('cash_balance'),
        )
      } catch (_) {
        return -1
      }
    })()
    const r10 = postar('/backend/v1/engineering/industrial-orders/authorize', {
      career_id: car.id,
      team_id: 'team_qa_ind',
      season_year: 2026,
      operation: 'FABRICATION',
      component_type: 'suspension',
      specification_id: 'NAO_EXISTE_' + suf,
      quantity: 1,
    })
    const caixaDepoisFalha = (() => {
      try {
        return Number(
          $app
            .findRecordsByFilter('career_state', 'career_id = {:c}', '', 1, 0, { c: car.id })[0]
            .get('cash_balance'),
        )
      } catch (_) {
        return -1
      }
    })()
    item(
      'IND-10',
      'Falha na autorização NÃO cobra (rollback)',
      r10.status >= 400 && caixaAntesFalha === caixaDepoisFalha,
      'HTTP ' + r10.status + ' · caixa ' + caixaAntesFalha + ' → ' + caixaDepoisFalha,
    )
  } catch (err) {
    item('IND-ERRO', 'Falha na execução', false, String(err).slice(0, 200))
  } finally {
    try {
      for (const cid of criado.careers) {
        try {
          const comps = $app.findRecordsByFilter('car_components', 'career_id = {:c}', '', 100, 0, {
            c: cid,
          })
          for (const x of comps) {
            try {
              $app.delete(x)
            } catch (_) {}
          }
        } catch (_) {}
        try {
          const ords = $app.findRecordsByFilter(
            'industrial_orders',
            'career_id = {:c}',
            '',
            100,
            0,
            {
              c: cid,
            },
          )
          for (const x of ords) {
            try {
              $app.delete(x)
            } catch (_) {}
          }
        } catch (_) {}
        try {
          const sts = $app.findRecordsByFilter('career_state', 'career_id = {:c}', '', 5, 0, {
            c: cid,
          })
          for (const x of sts) {
            try {
              $app.delete(x)
            } catch (_) {}
          }
        } catch (_) {}
      }
      for (const sid of criado.specs) {
        try {
          $app.delete($app.findRecordById('component_specifications', sid))
        } catch (_) {}
      }
      for (const cid of criado.careers) {
        try {
          $app.delete($app.findRecordById('careers', cid))
        } catch (_) {}
      }
      for (const uid of criado.users) {
        try {
          $app.delete($app.findRecordById('users', uid))
        } catch (_) {}
      }
    } catch (_) {}
  }

  const passou = R.filter((x) => x.passed).length
  return c.json(200, {
    suite: 'RD-V2-INDUSTRIAL-INT',
    total: R.length,
    executedCount: R.length,
    passedCount: passou,
    allPassed: passou === R.length,
    results: R,
  })
})
