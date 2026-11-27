// pocketbase/hooks/qa_commissioner_swap_selftest.js
// APEX — COMMISSIONER-01 (v0.0.786): self-test server-side da rota corrigida
// POST /backend/v1/commissioner/swap.
//
// Endpoint: POST /backend/v1/qa/commissioner-swap-selftest
// (exige x-apex-qa-token = APEX_QA_TOKEN; a resposta não contém segredos).
//
// Prova REAL e isolada, dentro do runtime PocketBase:
//   1. Cria usuário efêmero, carreira isolada, career_state, temporada 2026 e
//      24 season_events: rounds 1–6 COMPLETED com homologatedResult; 7–24
//      SCHEDULED com results VAZIO (buffer de bytes vazio no JSVM).
//   2. Cria 3 driver_contracts canônicos (PRIMARY_1/PRIMARY_2/RESERVE).
//   3. Hash das rodadas 1–6 ANTES.
//   4. POST HTTP REAL (via $http.send no próprio loopback, com auth token
//      emitido server-side por newAuthToken) executando a inversão
//      PRIMARY_2 ↔ RESERVE.
//   5. Releitura INDEPENDENTE via $app (fora do contexto do request) dos
//      driver_contracts — prova de gravação efetiva.
//   6. Repete o MESMO command_id → idempotent_replayed:true, nenhum recibo novo.
//   7. Re-hash das rodadas 1–6 DEPOIS — deve ser byte-a-byte igual.
//   8. Cleanup completo (a menos que keep=true no corpo).
//
// TUDO INLINE: PocketBase roda cada callback em VM separada.

routerAdd('POST', '/backend/v1/qa/commissioner-swap-selftest', (c) => {
  const esperado = String($os.getenv('APEX_QA_TOKEN') || '').trim()
  const recebido = String(c.request.header.get('x-apex-qa-token') || '').trim()
  if (!esperado || !recebido || esperado !== recebido) {
    return c.json(403, { error: 'forbidden' })
  }

  const results = []
  function record(id, name, passed, detail) {
    results.push({ id: id, name: name, passed: passed, detail: detail || '' })
  }

  const body = c.requestInfo().body || {}
  const suffix = String(Date.now().toString(36)) + Math.random().toString(36).slice(2, 8)
  const cleanup = []
  let careerId = ''
  let commandId = ''

  try {
    // ------------------------------------------------------------------
    // 1. Usuário efêmero
    // ------------------------------------------------------------------
    const usersCol = $app.findCollectionByNameOrId('users')
    const testUser = new Record(usersCol)
    testUser.setEmail('cmswap786_' + suffix + '@apex.invalid')
    testUser.setPassword('Skip@Pass123')
    testUser.setVerified(true)
    testUser.set('name', 'QA Commissioner Swap 786')
    testUser.set('role', 'PLAYER')
    $app.save(testUser)
    cleanup.push({ collection: 'users', id: testUser.id })
    record('S0', 'Usuário efêmero criado', true, 'user ' + testUser.id)

    // ------------------------------------------------------------------
    // 2. Carreira isolada
    // ------------------------------------------------------------------
    const careersCol = $app.findCollectionByNameOrId('careers')
    const career = new Record(careersCol)
    career.set('user_id', testUser.id)
    career.set('name', 'COMMISSIONER-01 selftest v0.0.786')
    career.set('initial_year', 2026)
    career.set('current_year', 2026)
    career.set('universe_type', 'canonico')
    career.set('manager_archetype_id', 'estrategista')
    career.set('managed_team_id', 'riccs6neh1sgs0q') // Mercedes
    career.set('managed_team_power_factor', 100)
    career.set('master_seed', 'qa-cmswap-786-' + suffix)
    $app.save(career)
    careerId = career.id
    cleanup.push({ collection: 'careers', id: careerId })
    record('S1', 'Carreira isolada criada', true, 'career ' + careerId)

    // ------------------------------------------------------------------
    // 3. career_state (contracts_ledger vazio)
    // ------------------------------------------------------------------
    const stateCol = $app.findCollectionByNameOrId('career_state')
    const state = new Record(stateCol)
    state.set('career_id', careerId)
    state.set('user_id', testUser.id)
    state.set('cash_balance', 5000000)
    state.set('cost_cap_budget', 135000000)
    state.set('cost_cap_spent', 0)
    state.set('team_morale', 80)
    state.set('sponsor_income_annual', 0)
    state.set('contracts_ledger', { interventions: [], driverProgressions: {} })
    state.set('facilities_state', {})
    $app.save(state)
    cleanup.push({ collection: 'career_state', id: state.id })
    record('S2', 'career_state criada (contracts_ledger vazio)', true, 'state ' + state.id)

    // ------------------------------------------------------------------
    // 4. Temporada 2026 corrente
    // ------------------------------------------------------------------
    const seasonsCol = $app.findCollectionByNameOrId('seasons')
    const season = new Record(seasonsCol)
    season.set('career_id', careerId)
    season.set('user_id', testUser.id)
    season.set('year', 2026)
    season.set('status', 'IN_PROGRESS')
    season.set('current_round', 6)
    season.set('total_rounds', 24)
    season.set('drivers_standings', [])
    season.set('constructors_standings', [])
    $app.save(season)
    cleanup.push({ collection: 'seasons', id: season.id })
    record('S3', 'Temporada 2026 criada (corrente)', true, 'season ' + season.id)

    // ------------------------------------------------------------------
    // 5. 24 season_events: 1–6 COMPLETED homologadas; 7–24 SCHEDULED com
    //    results vazio (buffer de bytes vazio no JSVM)
    // ------------------------------------------------------------------
    const eventsCol = $app.findCollectionByNameOrId('season_events')
    const roundIds = []
    for (let round = 1; round <= 24; round++) {
      const completed = round <= 6
      const ev = new Record(eventsCol)
      ev.set('career_id', careerId)
      ev.set('season_id', season.id)
      ev.set('user_id', testUser.id)
      ev.set('round', round)
      ev.set('circuit_id', 'CIR-000' + (((round - 1) % 9) + 1))
      ev.set('track_name', 'Rodada ' + round + ' (selftest 786)')
      ev.set('country_code', 'AU')
      ev.set('status', completed ? 'COMPLETED' : 'SCHEDULED')
      ev.set(
        'results',
        completed
          ? {
              homologatedResult: {
                round: round,
                finalized: true,
                classification: [{ position: 1, driverId: 'pil_0001', points: 25 }],
              },
            }
          : {},
      )
      ev.set('weather', { condition: 'SECO', airTempC: 24, trackTempC: 35 })
      $app.save(ev)
      roundIds.push(ev.id)
      cleanup.push({ collection: 'season_events', id: ev.id })
    }
    record(
      'S4',
      '24 season_events criados (1–6 COMPLETED homologadas; 7–24 SCHEDULED results vazio)',
      roundIds.length === 24,
      roundIds.length + ' eventos',
    )

    // ------------------------------------------------------------------
    // 6. 3 driver_contracts canônicos na Mercedes
    // ------------------------------------------------------------------
    const contractsCol = $app.findCollectionByNameOrId('driver_contracts')
    const roles = [
      { role: 'PRIMARY_1', driver_id: 'pil_0001' },
      { role: 'PRIMARY_2', driver_id: 'pil_0002' },
      { role: 'RESERVE', driver_id: 'pil_0090' },
    ]
    const contractIds = []
    for (const r of roles) {
      const ct = new Record(contractsCol)
      ct.set('career_id', careerId)
      ct.set('user_id', testUser.id)
      ct.set('driver_id', r.driver_id)
      ct.set('team_id', 'riccs6neh1sgs0q')
      ct.set('role', r.role)
      ct.set('start_season', 2026)
      ct.set('end_season', 2026)
      ct.set('salary_annual', 1000000)
      ct.set('contract_status', 'ACTIVE')
      ct.set('source', 'COMMISSIONER_SELFTEST_786')
      $app.save(ct)
      contractIds.push(ct.id)
      cleanup.push({ collection: 'driver_contracts', id: ct.id })
    }
    record(
      'S5',
      '3 contratos canônicos (PRIMARY_1/PRIMARY_2/RESERVE)',
      contractIds.length === 3,
      contractIds.join(','),
    )

    // ------------------------------------------------------------------
    // 7. Hash das rodadas 1–6 ANTES
    // ------------------------------------------------------------------
    function hashRounds16() {
      const evs = $app.findRecordsByFilter(
        'season_events',
        "career_id = '" + careerId + "' && round <= 6",
        'round',
        10,
        0,
      )
      const parts = []
      for (let i = 0; i < evs.length; i++) {
        const ev = evs[i]
        parts.push(
          ev.id +
            '|' +
            ev.getString('status') +
            '|' +
            JSON.stringify(ev.get('results')) +
            '|' +
            String(ev.get('updated')),
        )
      }
      return parts.join(';;')
    }
    const hashBefore = hashRounds16()
    record('S6', 'Hash das rodadas 1–6 antes do swap', true, hashBefore.slice(0, 120) + '…')

    // ------------------------------------------------------------------
    // 8. POST HTTP REAL da inversão (loopback) — buffer vazio é o alvo
    // ------------------------------------------------------------------
    const baseUrl = String($os.getenv('PB_INSTANCE_URL') || '').replace(/\/+$/, '')
    if (!baseUrl) {
      return c.json(500, {
        ok: false,
        error: 'PB_INSTANCE_URL ausente no servidor',
        results: results,
      })
    }
    commandId = 'CSE-SELFTEST-786-' + String(Date.now().toString(36)).toUpperCase()
    const swapBody = {
      career_id: careerId,
      team_id: 'riccs6neh1sgs0q',
      season_year: 2026,
      primary_driver_id: 'pil_0002', // PRIMARY_2
      reserve_driver_id: 'pil_0090', // RESERVE
      command_id: commandId,
    }
    const authToken = testUser.newAuthToken()
    const swapRes = $http.send({
      url: baseUrl + '/backend/v1/commissioner/swap',
      method: 'POST',
      timeout: 60,
      headers: {
        'Content-Type': 'application/json',
        Authorization: authToken,
      },
      body: JSON.stringify(swapBody),
    })
    let swapJson = null
    try {
      swapJson = JSON.parse(swapRes.raw ? swapRes.raw.toString() : String(swapRes.body))
    } catch (_) {
      swapJson = null
    }
    record(
      'S7',
      'POST /backend/v1/commissioner/swap respondeu 200 (hook corrigido no ar)',
      swapRes.statusCode === 200 && swapJson && swapJson.success === true,
      'status ' + swapRes.statusCode + ' corpo: ' + JSON.stringify(swapJson).slice(0, 300),
    )
    record(
      'S8',
      'Primeira execução não é replay',
      swapJson && swapJson.idempotent_replayed === false,
      '',
    )

    // ------------------------------------------------------------------
    // 9. Releitura INDEPENDENTE (sem token, direto no $app) dos contratos
    // ------------------------------------------------------------------
    const after = $app.findRecordsByFilter(
      'driver_contracts',
      "career_id = '" + careerId + "' && team_id = 'riccs6neh1sgs0q' && contract_status = 'ACTIVE'",
      '',
      10,
      0,
    )
    const porPiloto = {}
    for (let i = 0; i < after.length; i++) {
      porPiloto[after[i].getString('driver_id')] = after[i].getString('role')
    }
    record(
      'S9',
      'GRAVAÇÃO CONFIRMADA: PRIMARY_2 (pil_0002) virou RESERVE',
      porPiloto['pil_0002'] === 'RESERVE',
      'papéis: ' + JSON.stringify(porPiloto),
    )
    record(
      'S10',
      'GRAVAÇÃO CONFIRMADA: RESERVE (pil_0090) virou PRIMARY_2',
      porPiloto['pil_0090'] === 'PRIMARY_2',
      '',
    )
    record(
      'S11',
      'PRIMARY_1 (pil_0001) permanece PRIMARY_1',
      porPiloto['pil_0001'] === 'PRIMARY_1',
      '',
    )

    // ------------------------------------------------------------------
    // 10. Recibo no banco (leitura independente)
    // ------------------------------------------------------------------
    const receipts = $app.findRecordsByFilter(
      'career_receipts',
      "career_id = '" + careerId + "'",
      '',
      5,
      0,
    )
    let receiptOk = receipts.length === 1
    if (receiptOk) {
      receiptOk =
        receipts[0].getString('idempotency_key') === commandId &&
        receipts[0].getString('status') === 'EXECUTED' &&
        receipts[0].id === (swapJson && swapJson.receipt_id)
    }
    record(
      'S12',
      'Recibo CSE_* gravado e consistente (idempotency_key = command_id, status EXECUTED)',
      receiptOk,
      receipts.length === 1
        ? JSON.stringify(receipts[0].get('payload')).slice(0, 200)
        : 'recebidos: ' + receipts.length,
    )

    // ------------------------------------------------------------------
    // 11. IDEMPOTÊNCIA — mesmo command_id
    // ------------------------------------------------------------------
    const swapRes2 = $http.send({
      url: baseUrl + '/backend/v1/commissioner/swap',
      method: 'POST',
      timeout: 60,
      headers: {
        'Content-Type': 'application/json',
        Authorization: authToken,
      },
      body: JSON.stringify(swapBody),
    })
    let swapJson2 = null
    try {
      swapJson2 = JSON.parse(swapRes2.raw ? swapRes2.raw.toString() : String(swapRes2.body))
    } catch (_) {
      swapJson2 = null
    }
    record(
      'S13',
      'Mesmo command_id → 200 + idempotent_replayed:true',
      swapRes2.statusCode === 200 && swapJson2 && swapJson2.idempotent_replayed === true,
      'status ' + swapRes2.statusCode,
    )
    record(
      'S14',
      'Mesmo receipt_id na repetição (nenhum segundo recibo)',
      swapJson2 && swapJson2.receipt_id === (swapJson && swapJson.receipt_id),
      '',
    )
    const receiptsAfter2 = $app.findRecordsByFilter(
      'career_receipts',
      "career_id = '" + careerId + "'",
      '',
      5,
      0,
    )
    record(
      'S15',
      'Ainda exatamente 1 recibo (nenhum efeito duplicado)',
      receiptsAfter2.length === 1,
      '',
    )
    const after2 = $app.findRecordsByFilter(
      'driver_contracts',
      "career_id = '" + careerId + "' && contract_status = 'ACTIVE'",
      '',
      10,
      0,
    )
    const porPiloto2 = {}
    for (let i = 0; i < after2.length; i++) {
      porPiloto2[after2[i].getString('driver_id')] = after2[i].getString('role')
    }
    record(
      'S16',
      'Papéis inalterados pela repetição (nenhuma segunda troca)',
      porPiloto2['pil_0002'] === 'RESERVE' && porPiloto2['pil_0090'] === 'PRIMARY_2',
      '',
    )

    // ------------------------------------------------------------------
    // 12. Rodadas 1–6 inalteradas
    // ------------------------------------------------------------------
    const hashAfter = hashRounds16()
    record(
      'S17',
      'Rodadas 1–6 COMPLETED homologadas rigorosamente inalteradas (hash antes × depois)',
      hashAfter === hashBefore,
      '',
    )

    // ------------------------------------------------------------------
    // 13. Ledger de intervenção em career_state.contracts_ledger
    // ------------------------------------------------------------------
    const stateAfter = $app.findFirstRecordByFilter(
      'career_state',
      "career_id = '" + careerId + "'",
    )
    const ledger = stateAfter.get('contracts_ledger') || {}
    const interventions =
      Object.prototype.toString.call(ledger.interventions) === '[object Array]'
        ? ledger.interventions
        : []
    record(
      'S18',
      'contracts_ledger.interventions tem a intervenção do swap',
      interventions.length === 1 && interventions[0].commandId === commandId,
      'interventions: ' + interventions.length,
    )

    const falhas = results.filter((r) => !r.passed)
    return c.json(200, {
      ok: falhas.length === 0,
      career_id: careerId,
      command_id: commandId,
      receipt_id: swapJson && swapJson.receipt_id,
      total: results.length,
      passed: results.length - falhas.length,
      failed: falhas.length,
      results: results,
      cleanupCount: cleanup.length,
      checkedAt: new Date().toISOString(),
    })
  } catch (err) {
    return c.json(500, {
      ok: false,
      error: String((err && err.message) || err),
      career_id: careerId,
      command_id: commandId,
      results: results,
    })
  } finally {
    const keep = body.keep === true
    if (!keep) {
      for (let i = cleanup.length - 1; i >= 0; i--) {
        try {
          $app.delete($app.findRecordById(cleanup[i].collection, cleanup[i].id))
        } catch (_) {}
      }
    }
  }
})
