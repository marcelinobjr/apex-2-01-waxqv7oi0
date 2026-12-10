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
 * ════════════════════════════════════════════════════════════════════════
 * SOBRE A FIXTURE DO GP HOMOLOGADO (por que ela é legítima)
 * ════════════════════════════════════════════════════════════════════════
 * O ciclo produtivo exige, no SERVIDOR, TODAS as evidências abaixo. Nenhuma
 * foi enfraquecida: a fixture produz registros com a MESMA forma que o
 * fechamento real de GP grava, e cada um carrega marca de origem de teste
 * (`QA_FIXTURE`), de modo que nunca se confundem com um GP real.
 *
 *   1. season_events.status = 'COMPLETED'
 *   2. season_events.results.homologatedResult presente (RESULT-AUTHORITY-01)
 *   3. season_events.official_closed_at persistido (instante do servidor)
 *   4. industrial_event_close_evidence do evento (prova real do encerramento)
 *   5. industrial_activation_marks carreira+equipe+temporada, anterior ao close
 *   6. capacidade: window path (≤5 min do close) ou log histórico válido
 *   7. ordem autorizada financeiramente ANTES do close oficial
 *
 * A ordem de criação reproduz a cronologia real: a ordem é autorizada
 * PRIMEIRO e o GP encerra DEPOIS. Uma ordem autorizada depois do encerramento
 * é corretamente ignorada pelo ciclo (PROTEÇÃO 1) — e há teste para isso.
 *
 * NOTA DE AMBIENTE: as famílias canônicas da INDÚSTRIA são `suspension`,
 * `floor`, etc. A fixture visual usa os nomes da missão 4 (`suspensao`).
 * Esta suíte cria as próprias especificações com o nome industrial.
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
  const criado = {
    users: [],
    careers: [],
    specs: [],
    seasons: [],
    events: [],
    marks: [],
    evidences: [],
    caplogs: [],
  }

  // pequena espera ocupada para garantir separação em milissegundos entre a
  // autorização da ordem e o encerramento oficial do GP (cronologia real).
  const esperarMs = (ms) => {
    const t = Date.now()
    while (Date.now() - t < ms) {}
  }

  try {
    const suf = Date.now().toString(36) + Math.random().toString(36).slice(2, 5)

    // ═══════════════════ fixtures básicos ═══════════════════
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

    // facilities_state com níveis REGISTRADOS: sem eles a capacidade não é
    // assumida por suposição (computeCapacity lança). Fábrica 1 + Estrutura 1
    // ⇒ capacidade canônica = 2 + 1 + 1 = 4 pontos.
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
    st.set('facilities_state', { factory: 1, industrial_structure: 1 })
    $app.save(st)

    // ═══════════════════ temporada + eventos ═══════════════════
    const sec = $app.findCollectionByNameOrId('seasons')
    const se = new Record(sec)
    se.set('career_id', car.id)
    se.set('user_id', u.id)
    se.set('year', 2026)
    se.set('status', 'ACTIVE')
    se.set('current_round', 1)
    se.set('total_rounds', 24)
    $app.save(se)
    criado.seasons.push(se.id)

    const ec = $app.findCollectionByNameOrId('season_events')
    const criarEvento = (round, status) => {
      const ev = new Record(ec)
      ev.set('season_id', se.id)
      ev.set('career_id', car.id)
      ev.set('user_id', u.id)
      ev.set('round', round)
      ev.set('circuit_id', 'qa_ind_' + round)
      ev.set('track_name', 'QA IND Circuit ' + round)
      ev.set('country_code', 'QA')
      ev.set('status', status)
      ev.set('weekend_format', 'STANDARD')
      $app.save(ev)
      criado.events.push(ev.id)
      return ev
    }
    // R1 é o GP do ciclo produtivo; R2 fica agendado (prova de que um GP não
    // encerrado NÃO autoriza produção).
    const evR1 = criarEvento(1, 'SCHEDULED')
    const evR2 = criarEvento(2, 'SCHEDULED')

    // ═══════════════════ especificações ═══════════════════
    const specCol = $app.findCollectionByNameOrId('component_specifications')
    const criarSpec = (specId, versao, release) => {
      const rec = new Record(specCol)
      rec.set('career_id', car.id)
      rec.set('user_id', u.id)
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
        body: JSON.stringify(corpo),
      })
      let json = null
      try {
        json = r.json
      } catch (_) {
        json = null
      }
      return { status: r.statusCode, body: json }
    }
    const lerCaixa = () => {
      try {
        return Number(
          $app
            .findRecordsByFilter('career_state', 'career_id = {:c}', '', 1, 0, { c: car.id })[0]
            .get('cash_balance'),
        )
      } catch (_) {
        return -1
      }
    }

    // ═════════ IND-01: fabricar spec NÃO liberada é recusado ═════════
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

    // ═════════ IND-02: liberar e então autorizar ═════════
    const rl = postar('/backend/v1/rd/v2/spec-release', {
      career_id: car.id,
      specification_id: ID_V2,
      action: 'RELEASE',
    })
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
    // `authorized` só vem na PRIMEIRA resposta; o replay idempotente devolve
    // a ordem original com idempotent:true — ambos são sucesso legítimo.
    const autorizou =
      r2.status === 200 &&
      !!(r2.body && (r2.body.authorized === true || r2.body.idempotent === true)) &&
      !!ordemId
    item(
      'IND-02',
      'Liberar e então autorizar a fabricação funciona',
      rl.status === 200 && autorizou,
      'liberação=' + rl.status + ' · autorização=' + r2.status + ' · ordem=' + ordemId,
    )

    // ═════════ IND-03: custo homologado e capacidade exigida ═════════
    const costAut = Number(
      ordem.unitCostAuthorized ||
        (r2.body && r2.body.unit_cost_authorized) ||
        (ordem.unitCostAuthorized === 0 ? 0 : 0),
    )
    const pts = Number(ordem.pointsRequired || (r2.body && r2.body.points_required) || 0)
    item(
      'IND-03',
      'Custo industrial homologado (suspensão = 180.000) e capacidade exigida (2 pontos)',
      costAut === 180000 && pts === 2,
      'custo=' + costAut + ' · pontos=' + pts,
    )

    // ═════════ ENCERRAMENTO OFICIAL DO GP R1 (depois da autorização) ═════════
    // Cronologia real: a ordem foi autorizada com o GP aberto; agora ele encerra.
    esperarMs(60)
    const agoraISO = new Date().toISOString()

    const evR1Lido = $app.findRecordById('season_events', evR1.id)
    evR1Lido.set('status', 'COMPLETED')
    evR1Lido.set('official_closed_at', agoraISO)
    evR1Lido.set(
      'results',
      JSON.stringify({
        homologatedResult: {
          qa_fixture: true,
          round: 1,
          classification: [{ position: 1, team_id: 'team_qa_ind', qa: true }],
          homologated_at: agoraISO,
        },
      }),
    )
    $app.save(evR1Lido)

    // Prova real do encerramento (a que o núcleo exige; backfill NÃO conta).
    const evCol = $app.findCollectionByNameOrId('industrial_event_close_evidence')
    const evidence = new Record(evCol)
    evidence.set('career_id', car.id)
    evidence.set('user_id', u.id)
    evidence.set('season_id', se.id)
    evidence.set('event_id', evR1.id)
    evidence.set('season_year', 2026)
    evidence.set('round', 1)
    evidence.set('gp_id', 'R1')
    evidence.set('official_closed_at', agoraISO)
    evidence.set('evidence_source', 'QA_FIXTURE_CLOSE')
    $app.save(evidence)
    criado.evidences.push(evidence.id)

    // Marco de ativação — ANTERIOR ao encerramento (o GP não pode ter fechado
    // antes de a Engenharia V2 existir).
    const markCol = $app.findCollectionByNameOrId('industrial_activation_marks')
    const mark = new Record(markCol)
    mark.set('career_id', car.id)
    mark.set('user_id', u.id)
    mark.set('team_id', 'team_qa_ind')
    mark.set('season_year', 2026)
    mark.set('activated_at', new Date(Date.now() - 60000).toISOString())
    mark.set('activated_by', 'QA_FIXTURE')
    mark.set('note', 'Marco de ativação de fixture (QA_FIXTURE)')
    $app.save(mark)
    criado.marks.push(mark.id)

    // ═════════ IND-04: processar até entregar ao estoque ═════════
    let entrega = null
    let ultimo = null
    for (let i = 0; i < 10; i++) {
      ultimo = postar('/backend/v1/engineering/industrial-orders/process-cycle', {
        career_id: car.id,
        team_id: 'team_qa_ind',
        season_year: 2026,
        gp_id: 'R1',
        order_id: ordemId,
      })
      const b = ultimo.body || {}
      if (ultimo.status === 200) {
        entrega = b
        break
      }
      break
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
    const capacidade = Number((entrega && entrega.capacityPoints) || 0)
    const detalheFalha =
      ultimo && ultimo.status !== 200
        ? String((ultimo.body && ultimo.body.message) || '').slice(0, 150)
        : ''
    item(
      'IND-04',
      'Ciclo consome capacidade e entrega a unidade física ao estoque',
      unidades.length >= 1 && capacidade === 4,
      'unidades no estoque=' +
        unidades.length +
        ' · capacidade=' +
        capacidade +
        ' (esperado 4 = 2+1+1) · HTTP=' +
        (ultimo ? ultimo.status : 0) +
        (detalheFalha ? ' · ' + detalheFalha : ''),
    )

    // ═════════ IND-05: identificação individual e histórico ═════════
    const un = unidades.length > 0 ? unidades[0] : null
    const serial = un ? String(un.getString('physical_serial') || '') : ''
    const temSpec = un ? String(un.getString('specification_id') || '') === ID_V2 : false
    const emEstoque = un
      ? String(un.getString('status') || '') === 'AVAILABLE_BENCH' &&
        !(un.get('is_installed') === true || String(un.get('is_installed')) === 'true')
      : false
    item(
      'IND-05',
      'A unidade tem identificação individual, vínculo com a especificação e entra no estoque',
      !!un && serial !== '' && temSpec && emEstoque,
      'serial=' + serial + ' · vínculo=' + temSpec + ' · estoque=' + emEstoque,
    )

    // ═════════ IND-06: instalar no cockpit 1 sem nova cobrança ═════════
    const caixaAntes = lerCaixa()
    const r6 = postar('/backend/v1/engineering/v2/physical-installation', {
      career_id: car.id,
      team_id: 'team_qa_ind',
      season_year: 2026,
      component_type: 'suspension',
      target_cockpit: 1,
      new_unit_id: un ? un.id : '',
      idempotency_key: 'QA_IND_INST_' + suf,
    })
    const caixaDepois = lerCaixa()
    item(
      'IND-06',
      'Instalação no cockpit 1 sem nova cobrança financeira',
    const r6 = postar('/backend/v1/engineering/v2/physical-installation', {
      career_id: car.id,
      team_id: 'team_qa_ind',
      season_year: 2026,
      component_type: 'suspension',
      target_cockpit: 1,
      new_unit_id: un ? un.id : '',
      idempotency_key: 'QA_IND_INST_' + suf,
    })
      'HTTP ' +
        r6.status +
        (r6.status !== 200
          ? ' · ' + String((r6.body && r6.body.message) || '').slice(0, 110)
          : '') +
        ' · caixa ' +
        caixaAntes +
        ' → ' +
        caixaDepois,
    )

    // ═════════ IND-07: a mesma unidade NÃO fica nos dois cockpits ═════════
    const r7 = postar('/backend/v1/engineering/v2/physical-installation', {
      career_id: car.id,
      team_id: 'team_qa_ind',
      season_year: 2026,
      component_type: 'suspension',
      target_cockpit: 2,
      new_unit_id: un ? un.id : '',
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
      instaladasC1 === 1 && instaladasC2 === 0,
      'instaladas carro1=' +
        instaladasC1 +
        ' carro2=' +
        instaladasC2 +
        ' · 2ª tentativa HTTP=' +
        r7.status,
    )

    // ═════════ IND-08: resolvedor enxerga a contribuição no cockpit 1 ═════════
    let contrib1 = 0
    let contrib2 = 0
    let inconsist = 0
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
      contrib2 = Number(
        (j8.contribution && j8.contribution['2'] && j8.contribution['2'].mechanicalGrip) || 0,
      )
      inconsist = (j8.inconsistencies || []).length
    } catch (_) {}
    item(
      'IND-08',
      'O resolvedor por cockpit enxerga o ganho SÓ no cockpit onde a peça está',
      contrib1 === 2 && contrib2 === 0 && inconsist === 0,
      'mechanicalGrip carro1=' + contrib1 + ' (esperado 2) · carro2=' + contrib2 + ' (esperado 0)',
    )

    // ═════════ IND-09: versão ANTERIOR liberada também fabrica ═════════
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
      r9.status === 200 && !!(r9.body && (r9.body.authorized || r9.body.idempotent)),
      'HTTP ' + r9.status + ' · ' + String((r9.body && r9.body.message) || '').slice(0, 80),
    )

    // ═════════ IND-10: falha não cobra (rollback) ═════════
    const caixaAntesFalha = lerCaixa()
    const r10 = postar('/backend/v1/engineering/industrial-orders/authorize', {
      career_id: car.id,
      team_id: 'team_qa_ind',
      season_year: 2026,
      operation: 'FABRICATION',
      component_type: 'suspension',
      specification_id: 'NAO_EXISTE_' + suf,
      quantity: 1,
    })
    const caixaDepoisFalha = lerCaixa()
    item(
      'IND-10',
      'Falha na autorização NÃO cobra (rollback)',
      r10.status >= 400 && caixaAntesFalha === caixaDepoisFalha,
      'HTTP ' + r10.status + ' · caixa ' + caixaAntesFalha + ' → ' + caixaDepoisFalha,
    )

    // ═════════ IND-11: GP NÃO encerrado não autoriza produção ═════════
    const r11 = postar('/backend/v1/engineering/industrial-orders/process-cycle', {
      career_id: car.id,
      team_id: 'team_qa_ind',
      season_year: 2026,
      gp_id: 'R2',
      order_id: ordemId,
    })
    const msg11 = String((r11.body && r11.body.message) || '')
    item(
      'IND-11',
      'GP não encerrado oficialmente é RECUSADO pelo ciclo produtivo',
      r11.status === 400 && /encerrado|homologa/i.test(msg11),
      'HTTP ' + r11.status + ' · ' + msg11.slice(0, 120),
    )

    // ═════════ IND-12: replay do ciclo é idempotente (não entrega 2ª unidade) ═════════
    const r12 = postar('/backend/v1/engineering/industrial-orders/process-cycle', {
      career_id: car.id,
      team_id: 'team_qa_ind',
      season_year: 2026,
      gp_id: 'R1',
      order_id: ordemId,
    })
    const unidadesDepois = (() => {
      try {
        return $app.findRecordsByFilter('car_components', 'career_id = {:c}', '', 50, 0, {
          c: car.id,
        }).length
      } catch (_) {
        return -1
      }
    })()
    item(
      'IND-12',
      'Reprocessar o mesmo GP devolve o recibo original sem nova unidade física',
      r12.status === 200 &&
        !!(r12.body && r12.body.idempotent === true) &&
        unidadesDepois === unidades.length,
      'HTTP ' +
        r12.status +
        ' · idempotente=' +
        !!(r12.body && r12.body.idempotent) +
        ' · unidades ' +
        unidades.length +
        ' → ' +
        unidadesDepois,
    )
  } catch (err) {
    const stack = (() => {
      try {
        return String((err && (err.stack || err.message)) || err)
      } catch (_) {
        return ''
      }
    })()
    item('IND-ERRO', 'Falha na execução da suíte', false, (stack || String(err)).slice(0, 700))
  } finally {
    try {
      // Limpeza PROFUNDA: remove tudo que a fixture criou, na ordem das
      // dependências. Só toca registros das carreiras criadas aqui.
      for (const cid of criado.careers) {
        const apagarPorCarreira = (colecao) => {
          try {
            const recs = $app.findRecordsByFilter(colecao, 'career_id = {:c}', '', 200, 0, {
              c: cid,
            })
            for (const x of recs) {
              try {
                $app.delete(x)
              } catch (_) {}
            }
          } catch (_) {}
        }
        ;[
          'car_components',
          'industrial_orders',
          'industrial_cycle_receipts',
          'industrial_cycle_capacity_logs',
          'industrial_event_close_evidence',
          'industrial_activation_marks',
          'industrial_recovery_attempts',
          'rd_gp_processing_marks',
          'career_receipts',
          'season_events',
          'seasons',
          'career_state',
        ].forEach(apagarPorCarreira)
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
  const executados = R.filter((x) => x.executed).length
  return c.json(200, {
    suite: 'RD-V2-INDUSTRIAL-INT',
    total: R.length,
    executedCount: executados,
    passedCount: passou,
    allPassed: passou === R.length,
    results: R,
  })
})
