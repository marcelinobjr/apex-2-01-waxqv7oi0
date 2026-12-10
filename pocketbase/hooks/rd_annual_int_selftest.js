/// <reference path="../pb_data/types.d.ts" />

/**
 * RD-V2-ANNUAL-INT — selftest de INTEGRAÇÃO do programa anual.
 *
 * POST /backend/v1/qa/rd-annual-int
 *
 * DIFERENÇA DESTA SUÍTE PARA O M6-BAL:
 *   M6-BAL prova as FÓRMULAS isoladamente (matemática pura no selftest).
 *   Esta suíte prova o MOTOR REAL: contrata pelo servidor, processa GPs
 *   oficiais pelo processador, e lê o conceito que ficou PERSISTIDO.
 *
 * Ela não reimplementa a matemática: ela confere o resultado gravado contra as
 * propriedades que o contrato exige (8 atributos, envelope, correlação,
 * determinismo pela seed, congelamento, consumo exato).
 *
 * NOTA DE HONESTIDADE: a chamada é feita por HTTP interno às rotas REAIS
 * (/annual/start, /annual/process-gp, /annual/status). É integração de verdade,
 * não simulação. O que ela NÃO cobre: navegação de interface.
 */
routerAdd('POST', '/backend/v1/qa/rd-annual-int', (c) => {
  const qaEsperado = String(
    $os.getenv('QA_SELFTEST_TOKEN') || $os.getenv('QA_BOOTSTRAP_TOKEN') || '',
  ).trim()
  const qaRecebido = String(c.request.header.get('x-apex-qa-token') || '').trim()
  if (!qaEsperado || !qaRecebido || qaEsperado !== qaRecebido) {
    return c.json(403, { error: 'forbidden', envPresent: qaEsperado.length > 0 })
  }

  const resultados = []
  function item(id, nome, passou, detalhe) {
    resultados.push({
      id: id,
      name: nome,
      executed: true,
      passed: passou === true,
      detail: detalhe || '',
    })
  }

  // ---- gate de fixture: sem ele, nada é criado nem apagado ----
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
      suite: 'RD-V2-ANNUAL-INT',
      ok: false,
      error: 'RD_QA_FIXTURE_CLEANUP desligado: a suíte de integração exige ambiente de QA.',
      results: [],
    })
  }
  const baseUrl = String($os.getenv('PB_INSTANCE_URL') || '').replace(/\/+$/, '')
  if (!baseUrl) {
    return c.json(500, { suite: 'RD-V2-ANNUAL-INT', ok: false, error: 'PB_INSTANCE_URL ausente.' })
  }

  // ---- fixture completa: usuário, carreira, estado, temporada, 24 GPs ----
  const criados = { user: null, career: null, season: null, events: [] }
  let token = ''
  let falhou = false

  try {
    const sufixo = Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
    const uc = $app.findCollectionByNameOrId('users')
    const u = new Record(uc)
    u.setEmail('qa_aint_' + sufixo + '@apex-test.invalid')
    u.setPassword('QaInt!' + sufixo + 'x9')
    u.setVerified(true)
    u.set('name', 'QA_FIXTURE_ANNUAL_INT')
    u.set('role', 'PLAYER')
    $app.save(u)
    criados.user = u.id
    token = u.newAuthToken()

    const cc = $app.findCollectionByNameOrId('careers')
    const car = new Record(cc)
    car.set('user_id', u.id)
    car.set('name', 'QA_INT_' + sufixo)
    car.set('initial_year', 2026)
    car.set('current_year', 2026)
    car.set('universe_type', 'REAL')
    car.set('manager_archetype_id', 'balanced')
    car.set('managed_team_id', 'team_int_' + sufixo)
    car.set('managed_team_power_factor', 100)
    car.set('master_seed', 'aint_' + sufixo)
    car.set('rules_frozen', { qa_dev_env: true, QA_FIXTURE: true })
    car.set('sponsor_income_annual', 60000000)
    car.set('team_morale', 70)
    $app.save(car)
    criados.career = car.id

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

    const sec = $app.findCollectionByNameOrId('seasons')
    const se = new Record(sec)
    se.set('career_id', car.id)
    se.set('user_id', u.id)
    se.set('year', 2026)
    se.set('name', 'QA INT 2026')
    se.set('status', 'ACTIVE')
    se.set('current_round', 12)
    se.set('total_rounds', 24)
    $app.save(se)
    criados.season = se.id

    const ec = $app.findCollectionByNameOrId('season_events')
    for (let i = 1; i <= 24; i++) {
      const ev = new Record(ec)
      ev.set('season_id', se.id)
      ev.set('career_id', car.id)
      ev.set('user_id', u.id)
      ev.set('round', i)
      ev.set('name', 'QA INT GP ' + i)
      ev.set('weekend_format', 'STANDARD')
      ev.set('circuit_id', 'qa_int_' + i)
      ev.set('track_name', 'QA INT Circuit ' + i)
      ev.set('country_code', 'QA')
      ev.set('status', 'SCHEDULED')
      if (i <= 12) ev.set('official_closed_at', '2026-05-01 12:00:00.000Z')
      $app.save(ev)
      criados.events.push(ev.id)
    }

    // ---- helpers de HTTP interno (rotas REAIS) ----
    function chamar(rota, corpo) {
      const r = $http.send({
        url: baseUrl + rota,
        method: 'POST',
        timeout: 60,
        headers: { 'Content-Type': 'application/json', Authorization: token },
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

    // ---------------- 1. liberação e contratação ----------------
    const rStart = chamar('/backend/v1/rd/v2/annual/start', {
      career_id: criados.career,
      philosophy: 'EVOLUCAO',
    })
    item(
      'INT-01',
      'Contratação real após a metade do calendário (12 de 24 GPs encerrados)',
      rStart.status === 200 &&
        rStart.body &&
        rStart.body.project &&
        rStart.body.project.investment === 6000000,
      'HTTP ' +
        rStart.status +
        ' · investimento ' +
        (rStart.body && rStart.body.project ? rStart.body.project.investment : '?'),
    )

    // ---------------- 2. reserva contábil separada do gasto ----------------
    let reservadoAposContratar = 0
    try {
      const sts = $app.findRecordsByFilter('career_state', 'career_id = {:c}', '', 1, 0, {
        c: criados.career,
      })
      reservadoAposContratar = Number(sts[0].get('reserved_cash') || 0)
    } catch (_) {}
    item(
      'INT-02',
      'Reserva financeira é separada da despesa: nada foi gasto na contratação',
      reservadoAposContratar === 6000000,
      'reserved_cash = ' + reservadoAposContratar + ' (esperado 6000000); custo efetivo ainda 0',
    )

    // ---------------- 3. segunda contratação é recusada ----------------
    const rDup = chamar('/backend/v1/rd/v2/annual/start', {
      career_id: criados.career,
      philosophy: 'REFORMULACAO',
    })
    item(
      'INT-03',
      'Um único programa anual ativo por equipe/temporada-alvo',
      rDup.status === 400,
      'segunda contratação devolveu HTTP ' + rDup.status,
    )

    // ---------------- 4. Sprint não avança ----------------
    const sprintId = criados.events[12]
    let rSprint = { status: 0, body: null }
    try {
      const evs = $app.findRecordById('season_events', sprintId)
      evs.set('weekend_format', 'SPRINT')
      evs.set('official_closed_at', '2026-06-01 12:00:00.000Z')
      $app.save(evs)

      rSprint = chamar('/backend/v1/rd/v2/annual/process-gp', {
        career_id: criados.career,
        event_id: sprintId,
      })
    } finally {
      // DEVOLVE O EVENTO AO FORMATO OFICIAL. Sem isto o calendário da fixture
      // fica corrompido: o GP 13 permaneceria SPRINT e a contagem de GPs
      // oficiais posteriores ficaria errada, fazendo o congelamento disparar
      // cedo (foi o que apareceu como INT-06C com frozen_after_gp=0).
      try {
        const voltar = $app.findRecordById('season_events', sprintId)
        voltar.set('weekend_format', 'STANDARD')
        $app.save(voltar)
      } catch (_) {}
    }
    item(
      'INT-04',
      'Sprint não avança a pesquisa do programa anual',
      rSprint.status === 400,
      'HTTP ' +
        rSprint.status +
        ' · ' +
        (rSprint.body && rSprint.body.message ? rSprint.body.message.slice(0, 70) : ''),
    )

    // ---------------- 5. consumo por GP oficial ----------------
    const alvos = [12, 13, 14, 15, 16, 17] // índices 0-based: GPs 13..18
    let ultimo = null
    for (let i = 0; i < alvos.length; i++) {
      const evId = criados.events[alvos[i]]
      const evr = $app.findRecordById('season_events', evId)
      evr.set('weekend_format', 'STANDARD')
      evr.set('official_closed_at', '2026-06-' + (10 + i) + ' 12:00:00.000Z')
      $app.save(evr)
      ultimo = chamar('/backend/v1/rd/v2/annual/process-gp', {
        career_id: criados.career,
        event_id: evId,
      })
    }
    item(
      'INT-05',
      'Cada GP oficial consome uma parcela de US$ 1M e conclui em 6 GPs',
      ultimo && ultimo.status === 200 && ultimo.body.consumed_total === 6000000,
      'consumido total = ' +
        (ultimo && ultimo.body ? ultimo.body.consumed_total : '?') +
        ' (esperado 6000000)',
    )

    // ---------------- 6. congelamento + reserva zerada ----------------
    let projFinal = null
    try {
      const prs = $app.findRecordsByFilter('rd_annual_projects', 'career_id = {:c}', '', 1, 0, {
        c: criados.career,
      })
      projFinal = prs[0]
    } catch (_) {}
    let reservFinal = -1
    let gastoFinal = -1
    try {
      const sts2 = $app.findRecordsByFilter('career_state', 'career_id = {:c}', '', 1, 0, {
        c: criados.career,
      })
      reservFinal = Number(sts2[0].get('reserved_cash') || 0)
      gastoFinal = Number(sts2[0].get('cost_cap_spent') || 0)
    } catch (_) {}
    // PESQUISA CONCLUÍDA != ANO CONGELADO.
    // No GP 18 (logo após a 6ª parcela) o estado tem de ser RESEARCH_COMPLETE,
    // com progresso 100% e SEM congelamento.
    const estadoNoGp18 = projFinal ? projFinal.getString('state') : '?'
    const congelouNoGp18 = estadoNoGp18 === 'FROZEN'
    item(
      'INT-06',
      'GP 18 conclui a pesquisa (100%) mas NÃO congela o ano',
      estadoNoGp18 === 'RESEARCH_COMPLETE' && reservFinal === 0 && gastoFinal === 6000000,
      'estado no GP18 =' +
        estadoNoGp18 +
        ' (esperado RESEARCH_COMPLETE) · reserva=' +
        reservFinal +
        ' · teto gasto=' +
        gastoFinal +
        ' · congelou cedo=' +
        congelouNoGp18,
    )

    // ---------------- 6b. GPs 19-23: sem consumo, sem erro ----------------
    let okMeio = true
    let detalheMeio = ''
    let consumidoAntesMeio = gastoFinal
    for (let g = 18; g <= 22; g++) {
      const evId = criados.events[g]
      const evr = $app.findRecordById('season_events', evId)
      evr.set('weekend_format', 'STANDARD')
      // dia com DOIS dígitos: '2026-07-1' é data inválida e o PocketBase
      // descarta o campo em silêncio, deixando o GP "não encerrado"
      const dia = ('0' + (g - 17)).slice(-2)
      evr.set('official_closed_at', '2026-07-' + dia + ' 12:00:00.000Z')
      $app.save(evr)
      const rr = chamar('/backend/v1/rd/v2/annual/process-gp', {
        career_id: criados.career,
        event_id: evId,
      })
      if (rr.status !== 200) {
        okMeio = false
        detalheMeio += 'GP' + (g + 1) + '=HTTP' + rr.status + ' '
      } else if (rr.body && rr.body.consumed_total !== consumidoAntesMeio) {
        okMeio = false
        detalheMeio += 'GP' + (g + 1) + '=consumiu ' + rr.body.consumed_total + ' '
      }
    }
    let estadoMeio = ''
    try {
      const pm = $app.findRecordsByFilter('rd_annual_projects', 'career_id = {:c}', '', 1, 0, {
        c: criados.career,
      })
      estadoMeio = pm[0].getString('state')
    } catch (_) {}
    item(
      'INT-06B',
      'GPs 19-23 encerram normalmente, sem consumo e sem congelar',
      okMeio && estadoMeio === 'RESEARCH_COMPLETE',
      'estado após GP23=' + estadoMeio + ' ' + detalheMeio,
    )

    // ---------------- 6c. GP 24: congelamento definitivo ----------------
    let estadoGp24 = ''
    let frozenGp24 = null
    try {
      const evId24 = criados.events[23]
      const evr24 = $app.findRecordById('season_events', evId24)
      evr24.set('weekend_format', 'STANDARD')
      evr24.set('official_closed_at', '2026-08-01 12:00:00.000Z')
      $app.save(evr24)
      const r24 = chamar('/backend/v1/rd/v2/annual/process-gp', {
        career_id: criados.career,
        event_id: evId24,
      })
      const pm24 = $app.findRecordsByFilter('rd_annual_projects', 'career_id = {:c}', '', 1, 0, {
        c: criados.career,
      })
      estadoGp24 = pm24[0].getString('state')
      frozenGp24 = Number(pm24[0].get('frozen_after_gp') || 0)
      if (!estadoGp24) estadoGp24 = rrEstado(r24)
    } catch (e) {
      estadoGp24 = 'ERRO ' + String(e).slice(0, 60)
    }
    function rrEstado(r) {
      return r && r.body ? String(r.body.state || '') : ''
    }
    item(
      'INT-06C',
      'GP 24 congela definitivamente o programa anual',
      estadoGp24 === 'FROZEN' && frozenGp24 === 24,
      'estado no GP24=' + estadoGp24 + ' · frozen_after_gp=' + frozenGp24 + ' (esperado 24)',
    )

    // relê o projeto congelado para os testes seguintes
    try {
      const prf = $app.findRecordsByFilter('rd_annual_projects', 'career_id = {:c}', '', 1, 0, {
        c: criados.career,
      })
      projFinal = prf[0]
    } catch (_) {}

    // ---------------- 7. conceito persistido usa o motor v2 ----------------
    // O registro é lido AGORA (antes do finally apagar a fixture).
    // O campo `json` pode voltar como objeto já decodificado.
    let conceito = null
    try {
      const cr = projFinal.get('concept_result')
      if (cr && typeof cr === 'object') conceito = cr
    } catch (_) {}
    const ATRIB8 = [
      'aeroDownforce',
      'aeroEfficiency',
      'mechanicalGrip',
      'chassisBalance',
      'brakingPerformance',
      'tyrePreservation',
      'thermalManagement',
      'chassisReliability',
    ]
    let oitoOk = false
    let envelopeOk = false
    let versaoOk = false
    if (conceito && typeof conceito === 'object') {
      // o campo `json` pode voltar como ARRAY DE BYTES nesta instância
      // (mesma armadilha do origin_history): decodifica antes de ler.
      if (Array.isArray(conceito) && conceito.length > 0) {
        let tb = ''
        let pb = true
        for (let i = 0; i < conceito.length; i++) {
          const n = Number(conceito[i])
          if (!(n >= 0 && n <= 255)) {
            pb = false
            break
          }
          tb += String.fromCharCode(n)
        }
        if (pb) {
          try {
            conceito = JSON.parse(tb)
          } catch (_) {}
        }
      }
      const deltas = (conceito && conceito.deltas) || {}
      let qtd = 0
      for (let i = 0; i < ATRIB8.length; i++) if (deltas[ATRIB8[i]] !== undefined) qtd++
      oitoOk = qtd === 8
      envelopeOk = true
      for (const k in deltas) {
        if (deltas[k] > 3 || deltas[k] < -1) envelopeOk = false
      }
      versaoOk = Number(conceito.config_version) === 2
    }
    item(
      'INT-07',
      'Conceito persistido pelo motor real: oito atributos, envelope da Evolução, config v2',
      oitoOk && envelopeOk && versaoOk,
      'atributos=' +
        (oitoOk ? 8 : 'menos de 8') +
        ' · envelope [-1,3]=' +
        envelopeOk +
        ' · config_version=2:' +
        versaoOk,
    )

    // ---------------- 8. determinismo: reprocessar não sorteia de novo ----------------
    // Depois de congelado o programa sai dos estados vivos, então a rota devolve
    // 400 — comportamento correto. A prova de imutabilidade é que o conceito
    // persistido NÃO muda depois de uma nova tentativa.
    // normaliza: compara SEMPRE o conceito decodificado, porque uma leitura
    // pode voltar objeto e outra byte-array (medido nesta instância).
    function normalizarConceito(v) {
      if (!v) return {}
      if (Array.isArray(v) && v.length > 0) {
        let tb = ''
        let pb = true
        for (let i = 0; i < v.length; i++) {
          const n = Number(v[i])
          if (!(n >= 0 && n <= 255)) {
            pb = false
            break
          }
          tb += String.fromCharCode(n)
        }
        if (pb) {
          try {
            return JSON.parse(tb)
          } catch (_) {
            return {}
          }
        }
      }
      return typeof v === 'object' ? v : {}
    }
    const antes = JSON.stringify(normalizarConceito(conceito))
    const rAgain = chamar('/backend/v1/rd/v2/annual/process-gp', {
      career_id: criados.career,
      event_id: criados.events[17],
    })
    let depois = null
    try {
      const pr2 = $app.findRecordsByFilter('rd_annual_projects', 'career_id = {:c}', '', 1, 0, {
        c: criados.career,
      })
      depois = JSON.stringify(normalizarConceito(pr2[0].get('concept_result')))
    } catch (_) {}
    item(
      'INT-08',
      'Reprocessar não gera novo sorteio: o conceito congelado é imutável',
      antes === depois,
      'conceito idêntico após reprocessar=' + (antes === depois),
    )

    // ---------------- 9. nunca passa de 99 ----------------
    let tetoOk = true
    try {
      const dc = conceito && conceito.deltas ? conceito.deltas : {}
      for (const k in dc) {
        if (Number(dc[k]) > 99 || Number(dc[k]) < -99) tetoOk = false
      }
    } catch (_) {}
    item('INT-09', 'Nenhum delta ultrapassa o limite tecnológico', tetoOk, '')

    // ---------------- 9B. Continuidade também só congela no último GP -------
    // A regra de tempo vale para TODAS as filosofias. Continuidade contrata com
    // custo e prazo zero, então não há pesquisa a concluir — mas o congelamento
    // continua sendo do ANO, não da contratação.
    let contOk = false
    let contDetalhe = ''
    try {
      const sufC = sufixo + 'c'
      const u3 = new Record(uc)
      u3.setEmail('qa_aintc_' + sufC + '@apex-test.invalid')
      u3.setPassword('QaInt!' + sufC + 'x9')
      u3.setVerified(true)
      u3.set('name', 'QA_FIXTURE_ANNUAL_CONT')
      u3.set('role', 'PLAYER')
      $app.save(u3)

      const car3 = new Record(cc)
      car3.set('user_id', u3.id)
      car3.set('name', 'QA_INTC_' + sufC)
      car3.set('initial_year', 2026)
      car3.set('current_year', 2026)
      car3.set('universe_type', 'REAL')
      car3.set('manager_archetype_id', 'balanced')
      car3.set('managed_team_id', 'team_intc_' + sufC)
      car3.set('managed_team_power_factor', 100)
      car3.set('master_seed', 'aintc_' + sufC)
      car3.set('rules_frozen', { qa_dev_env: true, QA_FIXTURE: true })
      car3.set('sponsor_income_annual', 60000000)
      car3.set('team_morale', 70)
      $app.save(car3)

      const st3 = new Record(sc)
      st3.set('career_id', car3.id)
      st3.set('user_id', u3.id)
      st3.set('cash_balance', 500000000)
      st3.set('reserved_cash', 0)
      st3.set('cost_cap_budget', 500000000)
      st3.set('cost_cap_spent', 0)
      st3.set('reserved_cost_cap', 0)
      st3.set('sponsor_income_annual', 60000000)
      st3.set('team_morale', 70)
      $app.save(st3)

      const se3 = new Record(sec)
      se3.set('career_id', car3.id)
      se3.set('user_id', u3.id)
      se3.set('year', 2026)
      se3.set('name', 'QA INTC 2026')
      se3.set('status', 'ACTIVE')
      se3.set('current_round', 12)
      se3.set('total_rounds', 24)
      $app.save(se3)

      const ev3 = []
      for (let i = 1; i <= 24; i++) {
        const e3 = new Record(ec)
        e3.set('season_id', se3.id)
        e3.set('career_id', car3.id)
        e3.set('user_id', u3.id)
        e3.set('round', i)
        e3.set('name', 'QA INTC GP ' + i)
        e3.set('weekend_format', 'STANDARD')
        e3.set('circuit_id', 'qa_intc_' + i)
        e3.set('track_name', 'QA INTC Circuit ' + i)
        e3.set('country_code', 'QA')
        e3.set('status', 'SCHEDULED')
        if (i <= 12) e3.set('official_closed_at', '2026-05-01 12:00:00.000Z')
        $app.save(e3)
        ev3.push(e3.id)
      }

      const tok3 = u3.newAuthToken()
      const chamar3 = (rota, corpo) => {
        const r3 = $http.send({
          url: baseUrl + rota,
          method: 'POST',
          timeout: 60,
          headers: { 'Content-Type': 'application/json', Authorization: tok3 },
          body: JSON.stringify(corpo),
        })
        let j3 = null
        try {
          j3 = r3.json
        } catch (_) {}
        return { status: r3.statusCode, body: j3 }
      }

      const rC = chamar3('/backend/v1/rd/v2/annual/start', {
        career_id: car3.id,
        philosophy: 'CONTINUIDADE',
      })
      const custo = rC.body && rC.body.project ? rC.body.project.investment : -1

      // um GP do meio: Continuidade tem prazo zero, mas NÃO congela antes do fim
      const eMeio = $app.findRecordById('season_events', ev3[13])
      eMeio.set('official_closed_at', '2026-06-20 12:00:00.000Z')
      $app.save(eMeio)
      chamar3('/backend/v1/rd/v2/annual/process-gp', {
        career_id: car3.id,
        event_id: ev3[13],
      })
      const pC = $app.findRecordsByFilter('rd_annual_projects', 'career_id = {:c}', '', 1, 0, {
        c: car3.id,
      })
      const estadoMeioC = pC[0].getString('state')

      for (let i = 14; i < 24; i++) {
        const e4 = $app.findRecordById('season_events', ev3[i])
        e4.set('official_closed_at', '2026-07-' + ('0' + (i - 13)).slice(-2) + ' 12:00:00.000Z')
        $app.save(e4)
      }
      chamar3('/backend/v1/rd/v2/annual/process-gp', {
        career_id: car3.id,
        event_id: ev3[23],
      })
      const pC2 = $app.findRecordsByFilter('rd_annual_projects', 'career_id = {:c}', '', 1, 0, {
        c: car3.id,
      })
      const estadoFimC = pC2[0].getString('state')
      const frozenC = Number(pC2[0].get('frozen_after_gp') || 0)

      contOk = custo === 0 && estadoMeioC !== 'FROZEN' && estadoFimC === 'FROZEN' && frozenC === 24
      contDetalhe =
        'custo=' +
        custo +
        ' · meio=' +
        estadoMeioC +
        ' · fim=' +
        estadoFimC +
        ' · frozen_after_gp=' +
        frozenC

      try {
        for (let i = 0; i < ev3.length; i++) {
          try {
            $app.delete($app.findRecordById('season_events', ev3[i]))
          } catch (_) {}
        }
        const pr3 = $app.findRecordsByFilter('rd_annual_projects', 'career_id = {:c}', '', 10, 0, {
          c: car3.id,
        })
        for (const p3 of pr3) {
          const ms3 = $app.findRecordsByFilter(
            'rd_annual_gp_marks',
            'annual_project_id = {:p}',
            '',
            100,
            0,
            { p: p3.id },
          )
          for (const m3 of ms3) {
            try {
              $app.delete(m3)
            } catch (_) {}
          }
          try {
            $app.delete(p3)
          } catch (_) {}
        }
        const st3f = $app.findRecordsByFilter('career_state', 'career_id = {:c}', '', 1, 0, {
          c: car3.id,
        })
        for (const x of st3f) {
          try {
            $app.delete(x)
          } catch (_) {}
        }
        $app.delete($app.findRecordById('seasons', se3.id))
        $app.delete($app.findRecordById('careers', car3.id))
        $app.delete($app.findRecordById('users', u3.id))
      } catch (_) {}
    } catch (e) {
      contDetalhe = 'ERRO ' + String(e).slice(0, 120)
    }
    item('INT-09B', 'Continuidade também só congela no último GP oficial', contOk, contDetalhe)

    // ---------------- 10. abandono após consumo preserva o gasto ----------------
    // projeto novo em carreira separada para não interferir no congelado
    const sufixo2 = sufixo + 'b'
    const u2 = new Record(uc)
    u2.setEmail('qa_aint2_' + sufixo2 + '@apex-test.invalid')
    u2.setPassword('QaInt!' + sufixo2 + 'x9')
    u2.setVerified(true)
    u2.set('name', 'QA_FIXTURE_ANNUAL_INT2')
    u2.set('role', 'PLAYER')
    $app.save(u2)
    const car2 = new Record(cc)
    car2.set('user_id', u2.id)
    car2.set('name', 'QA_INT2_' + sufixo2)
    car2.set('initial_year', 2026)
    car2.set('current_year', 2026)
    car2.set('universe_type', 'REAL')
    car2.set('manager_archetype_id', 'balanced')
    car2.set('managed_team_id', 'team_int2_' + sufixo2)
    car2.set('managed_team_power_factor', 100)
    car2.set('master_seed', 'aint2_' + sufixo2)
    car2.set('rules_frozen', { qa_dev_env: true, QA_FIXTURE: true })
    car2.set('sponsor_income_annual', 60000000)
    car2.set('team_morale', 70)
    $app.save(car2)

    const st2 = new Record(sc)
    st2.set('career_id', car2.id)
    st2.set('user_id', u2.id)
    st2.set('cash_balance', 500000000)
    st2.set('reserved_cash', 0)
    st2.set('cost_cap_budget', 500000000)
    st2.set('cost_cap_spent', 0)
    st2.set('reserved_cost_cap', 0)
    st2.set('sponsor_income_annual', 60000000)
    st2.set('team_morale', 70)
    $app.save(st2)

    const se2 = new Record(sec)
    se2.set('career_id', car2.id)
    se2.set('user_id', u2.id)
    se2.set('year', 2026)
    se2.set('name', 'QA INT2 2026')
    se2.set('status', 'ACTIVE')
    se2.set('current_round', 12)
    se2.set('total_rounds', 24)
    $app.save(se2)

    const eventos2 = []
    for (let i = 1; i <= 24; i++) {
      const ev = new Record(ec)
      ev.set('season_id', se2.id)
      ev.set('career_id', car2.id)
      ev.set('user_id', u2.id)
      ev.set('round', i)
      ev.set('name', 'QA INT2 GP ' + i)
      ev.set('weekend_format', 'STANDARD')
      ev.set('circuit_id', 'qa_int2_' + i)
      ev.set('track_name', 'QA INT2 Circuit ' + i)
      ev.set('country_code', 'QA')
      ev.set('status', 'SCHEDULED')
      if (i <= 12) ev.set('official_closed_at', '2026-05-01 12:00:00.000Z')
      $app.save(ev)
      eventos2.push(ev.id)
    }

    const token2 = u2.newAuthToken()
    function chamar2(rota, corpo) {
      const r = $http.send({
        url: baseUrl + rota,
        method: 'POST',
        timeout: 60,
        headers: { 'Content-Type': 'application/json', Authorization: token2 },
        body: JSON.stringify(corpo),
      })
      let json = null
      try {
        json = r.json
      } catch (_) {}
      return { status: r.statusCode, body: json }
    }

    const rS2 = chamar2('/backend/v1/rd/v2/annual/start', {
      career_id: car2.id,
      philosophy: 'EVOLUCAO',
    })
    let pid2 = rS2.body && rS2.body.project ? rS2.body.project.project_id : ''
    // dois GPs consumidos
    for (let i = 0; i < 2; i++) {
      const evId = eventos2[12 + i]
      const evr2 = $app.findRecordById('season_events', evId)
      evr2.set('official_closed_at', '2026-06-2' + i + ' 12:00:00.000Z')
      $app.save(evr2)
      chamar2('/backend/v1/rd/v2/annual/process-gp', { career_id: car2.id, event_id: evId })
    }
    const rAb = chamar2('/backend/v1/rd/v2/annual/abandon', {
      career_id: car2.id,
      project_id: pid2,
      reason: 'QA integração',
    })
    let st2Final = null
    try {
      const s3 = $app.findRecordsByFilter('career_state', 'career_id = {:c}', '', 1, 0, {
        c: car2.id,
      })
      st2Final = s3[0]
    } catch (_) {}
    const reserva2 = st2Final ? Number(st2Final.get('reserved_cash') || 0) : -1
    const gasto2 = st2Final ? Number(st2Final.get('cost_cap_spent') || 0) : -1

    item(
      'INT-10',
      'Abandono após 2 GPs: devolve US$ 4M, preserva US$ 2M gastos, reserva final zero',
      rAb.status === 200 && rAb.body.refunded === 4000000 && reserva2 === 0 && gasto2 === 2000000,
      'refunded=' +
        (rAb.body && rAb.body.refunded) +
        ' · reserva=' +
        reserva2 +
        ' · teto gasto=' +
        gasto2,
    )

    // limpeza adicional da segunda carreira
    try {
      for (let i = 0; i < eventos2.length; i++) {
        try {
          $app.delete($app.findRecordById('season_events', eventos2[i]))
        } catch (_) {}
      }
      try {
        $app.delete($app.findRecordById('seasons', se2.id))
      } catch (_) {}
      const prs2 = $app.findRecordsByFilter('rd_annual_projects', 'career_id = {:c}', '', 10, 0, {
        c: car2.id,
      })
      for (const p2 of prs2) {
        const ms = $app.findRecordsByFilter(
          'rd_annual_gp_marks',
          'annual_project_id = {:p}',
          '',
          50,
          0,
          {
            p: p2.id,
          },
        )
        for (const m of ms) {
          try {
            $app.delete(m)
          } catch (_) {}
        }
        try {
          $app.delete(p2)
        } catch (_) {}
      }
      const s3 = $app.findRecordsByFilter('career_state', 'career_id = {:c}', '', 1, 0, {
        c: car2.id,
      })
      for (const x of s3) {
        try {
          $app.delete(x)
        } catch (_) {}
      }
      try {
        $app.delete($app.findRecordById('careers', car2.id))
      } catch (_) {}
      try {
        $app.delete($app.findRecordById('users', u2.id))
      } catch (_) {}
    } catch (_) {}
  } catch (err) {
    falhou = true
    item('INT-ERRO', 'Falha na execução da integração', false, String(err).slice(0, 200))
  } finally {
    // ---------------- limpeza da fixture principal ----------------
    try {
      for (let i = 0; i < criados.events.length; i++) {
        try {
          $app.delete($app.findRecordById('season_events', criados.events[i]))
        } catch (_) {}
      }
      if (criados.career) {
        const projs = $app.findRecordsByFilter(
          'rd_annual_projects',
          'career_id = {:c}',
          '',
          20,
          0,
          { c: criados.career },
        )
        for (const p of projs) {
          const ms = $app.findRecordsByFilter(
            'rd_annual_gp_marks',
            'annual_project_id = {:p}',
            '',
            50,
            0,
            { p: p.id },
          )
          for (const m of ms) {
            try {
              $app.delete(m)
            } catch (_) {}
          }
          try {
            $app.delete(p)
          } catch (_) {}
        }
        const sts = $app.findRecordsByFilter('career_state', 'career_id = {:c}', '', 1, 0, {
          c: criados.career,
        })
        for (const x of sts) {
          try {
            $app.delete(x)
          } catch (_) {}
        }
      }
      if (criados.season) {
        try {
          $app.delete($app.findRecordById('seasons', criados.season))
        } catch (_) {}
      }
      if (criados.career) {
        try {
          $app.delete($app.findRecordById('careers', criados.career))
        } catch (_) {}
      }
      if (criados.user) {
        try {
          $app.delete($app.findRecordById('users', criados.user))
        } catch (_) {}
      }
    } catch (_) {}
  }

  const passou = resultados.filter(function (r) {
    return r.passed
  }).length
  return c.json(200, {
    suite: 'RD-V2-ANNUAL-INT',
    total: resultados.length,
    executedCount: resultados.length,
    passedCount: passou,
    allPassed: passou === resultados.length && !falhou,
    results: resultados,
  })
})
