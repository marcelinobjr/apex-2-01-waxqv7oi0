/// <reference path="../pb_data/types.d.ts" />

/**
 * APEX 2.01 — MISSÃO 6 / REPETIÇÃO DA TRANSIÇÃO (foco).
 *
 * POST /backend/v1/qa/rd-transition-repeat
 *
 * PERGUNTA QUE ESTE TESTE RESPONDE
 * O fechamento da temporada N está vinculado à sua ORIGEM? Repetir a operação
 * original de N depois que N+1 já está apto ao próprio fechamento fecha N+1?
 *
 * CONTRATO LIDO NO CÓDIGO (rd_season_transition.js):
 *   chave = 'TRANSITION:' + careerId + ':' + anoAtual + ':' + (anoAtual+1)
 * Ou seja: a chave é derivada do ANO CORRENTE NO MOMENTO DA CHAMADA, não da
 * operação que se pretende repetir. O corpo da requisição só carrega career_id.
 *
 * DESENHO DO TESTE
 *   1. carreira com GP encerrado em N. Chama a transição  -> N→N+1, recibo K1.
 *   2. repete IMEDIATAMENTE (mesmo corpo)                  -> espera-se §21/400.
 *   3. prepara N+1 com GP encerrado (legítimo).
 *   4. repete DE NOVO a operação original de N (mesmo corpo, byte a byte).
 *      Se o serviço distinguir a origem, NÃO pode avançar.
 *      Se não distinguir, avança N+1→N+2 — que é o defeito a documentar.
 */
routerAdd('POST', '/backend/v1/qa/rd-transition-repeat', (c) => {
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

  if (!flag('RD_QA_FIXTURE_CLEANUP')) {
    return c.json(200, { ok: false, error: 'RD_QA_FIXTURE_CLEANUP desligado.' })
  }
  if (!flag('RD_V2_TRANSITION_ENABLED')) {
    return c.json(200, { ok: false, error: 'RD_V2_TRANSITION_ENABLED=false.' })
  }

  const baseUrl = String($os.getenv('PB_INSTANCE_URL') || '').replace(/\/+$/, '')
  const suf = Date.now().toString(36) + Math.random().toString(36).slice(2, 5)
  const ANO = 2026
  const passos = []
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

  try {
    // ---------------- fixture
    const uc = $app.findCollectionByNameOrId('users')
    user = new Record(uc)
    user.setEmail('qa_rep_' + suf + '@apex-test.invalid')
    user.setPassword('QaRep!' + suf + 'x9')
    user.setVerified(true)
    user.set('name', 'QA_FIXTURE_REPEAT')
    user.set('role', 'PLAYER')
    $app.save(user)
    const tok = user.newAuthToken()

    const cc = $app.findCollectionByNameOrId('careers')
    car = new Record(cc)
    car.set('user_id', user.id)
    car.set('name', 'QA_REPEAT_' + suf)
    car.set('initial_year', ANO)
    car.set('current_year', ANO)
    car.set('universe_type', 'REAL')
    car.set('manager_archetype_id', 'balanced')
    car.set('managed_team_id', 'team_rep')
    car.set('managed_team_power_factor', 100)
    car.set('master_seed', 'qarep_' + suf)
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

    function prepararAno(ano) {
      const ex = $app.findRecordsByFilter('seasons', 'career_id = {:c} && year = {:y}', '', 1, 0, {
        c: car.id,
        y: ano,
      })
      let se = null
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
        ev.set('circuit_id', 'qa_rep')
        ev.set('track_name', 'QA REP')
        ev.set('country_code', 'QA')
        ev.set('weekend_format', 'STANDARD')
        ev.set('status', 'COMPLETED')
        ev.set('official_closed_at', new Date().toISOString())
        $app.save(ev)
      }
      return se
    }

    function anoAtual() {
      return Math.floor(Number($app.findRecordById('careers', car.id).get('current_year')))
    }
    function recibos() {
      try {
        return $app.findRecordsByFilter('career_receipts', 'career_id = {:c}', '', 200, 0, {
          c: car.id,
        })
      } catch (_) {
        return []
      }
    }
    function chavesDeRecibo() {
      const out = []
      const rs = recibos()
      for (let i = 0; i < rs.length; i++) out.push(String(rs[i].getString('idempotency_key')))
      return out
    }

    prepararAno(ANO)

    // ---------------- PASSO 1: fechar N
    const corpoOriginal = { career_id: car.id } // corpo que o cliente envia
    const r1 = post('/backend/v1/engineering/season/transition', corpoOriginal, tok)
    const ano1 = anoAtual()
    const rec1 = recibos().length
    passos.push({
      passo: 1,
      operacao: 'fechar N (' + ANO + '→' + (ANO + 1) + ')',
      http: r1.status,
      ok: !!(r1.body && r1.body.ok),
      idempotent: r1.body ? r1.body.idempotent : null,
      chave: r1.body ? r1.body.idempotency_key : null,
      ano_depois: ano1,
      recibos: rec1,
    })

    // ---------------- PASSO 2: repetir imediatamente (N+1 sem GP)
    const r2 = post('/backend/v1/engineering/season/transition', corpoOriginal, tok)
    const ano2 = anoAtual()
    const rec2 = recibos().length
    passos.push({
      passo: 2,
      operacao: 'repetir IMEDIATAMENTE (N+1 sem GP)',
      http: r2.status,
      erro: r2.body ? String(r2.body.error || '').slice(0, 120) : '',
      idempotent: r2.body ? r2.body.idempotent : null,
      ano_depois: ano2,
      recibos: rec2,
      avancou: ano2 !== ano1,
      duplicou: rec2 !== rec1,
    })

    // ---------------- PASSO 3: preparar N+1 legitimamente
    prepararAno(ano2)
    passos.push({
      passo: 3,
      operacao: 'preparar ' + ano2 + ' com GP encerrado',
      ano_depois: anoAtual(),
    })

    // ---------------- PASSO 4: repetir a operação ORIGINAL de N (declarando a origem)
    // MESMO objeto de operação: from_year/to_year identificam N→N+1.
    const corpoComOrigem = { career_id: car.id, from_year: ANO, to_year: ANO + 1 }
    const r4 = post('/backend/v1/engineering/season/transition', corpoComOrigem, tok)
    const ano4 = anoAtual()
    const rec4 = recibos().length
    passos.push({
      passo: 4,
      operacao:
        'repetir a operação ORIGINAL de N (from_year=' +
        ANO +
        ', to_year=' +
        (ANO + 1) +
        ') com N+1 apto',
      http: r4.status,
      ok: !!(r4.body && r4.body.ok),
      idempotent: r4.body ? r4.body.idempotent : null,
      chave: r4.body ? r4.body.idempotency_key : null,
      ano_depois: ano4,
      recibos: rec4,
      avancou_novamente: ano4 !== ano2,
      duplicou: rec4 !== rec2,
    })

    const repeticaoReconhecida = r4.body && r4.body.idempotent === true && ano4 === ano2
    const avancouIndevidamente = ano4 !== ano2

    return c.json(200, {
      ok: true,
      career_id: car.id,
      user_id: user.id,
      versao_fixture: suf,
      contrato_da_chave:
        'TRANSITION:<career>:<anoAtual>:<anoAtual+1> (derivada do ANO CORRENTE na chamada)',
      corpo_enviado: corpoOriginal,
      passos: passos,
      chaves_de_recibo: chavesDeRecibo(),
      repeticao_reconhecida: repeticaoReconhecida,
      avancou_indevidamente: avancouIndevidamente,
      veredito: repeticaoReconhecida
        ? 'OK: a repetição tardia da operação original foi reconhecida e não avançou.'
        : avancouIndevidamente
          ? 'LACUNA: a repetição da operação original de N fechou N+1 como se fosse nova operação.'
          : 'PARCIAL: repetição não avançou, mas não foi reconhecida como idempotente.',
    })
  } catch (e) {
    return c.json(500, {
      ok: false,
      error: String(e),
      passos: passos,
      career_id: car ? car.id : null,
      user_id: user ? user.id : null,
    })
  }
})
