// scripts/run_commissioner_swap_integration_test.mjs
// COMMISSIONER-01 — v0.0.786: TESTE INTEGRADO HTTP da rota corrigida
// POST /backend/v1/commissioner/swap, numa CARREIRA ISOLADA (nunca na
// dz6x70tw5ce3vbr — a homologação real é do usuário).
//
// Fluxo (aceite da tarefa):
//   1. Autentica o usuário de teste (credenciais via env APEX_QA_EMAIL /
//      APEX_QA_PASSWORD — nunca escritas no código).
//   2. Cria carreira isolada via /backend/v1/qa/create-career (apaga as antigas
//      do usuário de teste — isolamento garantido pela criação).
//   3. Monta o cenário EXIGIDO diretamente no banco: temporada corrente com
//      rounds 1–6 COMPLETED e homologatedResult gravado; rounds 7–24 SCHEDULED
//      com results vazio (buffer de bytes vazio — a face corrigida v0.0.786).
//   4. POST da inversão PRIMARY_2 ↔ RESERVE → 200 + recibo CSE_*.
//   5. Releitura INDEPENDENTE (via API HTTP autenticada) dos driver_contracts
//      para provar a gravação efetiva dos papéis.
//   6. Repete o MESMO command_id → 200 + idempotent_replayed:true, sem segunda
//      gravação (nenhum recibo novo).
//   7. Confere que rounds 1–6 permanecem rigorosamente inalteradas (hash antes
//      × depois) e que seasons não mudou.
//
// Uso (o token de QA é secret do servidor; credenciais do usuário de teste são
// passadas por env pelo operador):
//   APEX_QA_EMAIL=teste.carreira@apex.test APEX_QA_PASSWORD=... \
//   node scripts/run_commissioner_swap_integration_test.mjs
//
// NOTA: este teste escreve dados REAIS numa carreira isolada criada por ele
// mesmo e apaga carreiras antigas do usuário de teste em /backend/v1/qa/create-career.

const BASE_URL =
  process.env.APEX_BACKEND_URL || 'https://apex-gp-manager-20-copy-5c087.shrd01.internal.goskip.dev'
const QA_EMAIL = process.env.APEX_QA_EMAIL || ''
const QA_PASSWORD = process.env.APEX_QA_PASSWORD || ''
const REAL_CAREER_ID = 'dz6x70tw5ce3vbr' // PROIBIDO usar — salvaguarda abaixo

if (!QA_EMAIL || !QA_PASSWORD) {
  console.error(
    'FALHA: APEX_QA_EMAIL/APEX_QA_PASSWORD não definidas — abortando sem tocar no servidor.',
  )
  process.exit(2)
}

async function api(path, options = {}) {
  const res = await fetch(BASE_URL + path, options)
  const text = await res.text()
  let json = null
  try {
    json = JSON.parse(text)
  } catch (_) {}
  return { status: res.status, json, text }
}

function assert(cond, label) {
  if (!cond) {
    console.error('❌ ' + label)
    process.exit(1)
  }
  console.log('✅ ' + label)
}

async function main() {
  // 0. salvaguarda: o teste inteiro nunca referência a carreira real
  assert(BASE_URL && !BASE_URL.includes(REAL_CAREER_ID), 'URL base não contém a carreira real')

  // 1. autenticação (cria o usuário de teste se ainda não existir: tenta auth
  //    direto e, sem conta, usa o MESMO fluxo de signup do app — signUp em
  //    src/contexts/AuthContext.tsx — para tornar o teste auto-suficiente)
  let token = ''
  let userId = ''
  const auth = await api('/api/collections/users/auth-with-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identity: QA_EMAIL, password: QA_PASSWORD }),
  })
  if (auth.status === 200) {
    token = auth.json.token
    userId = auth.json.record.id
    console.log('✅ Autenticado usuário de teste existente (' + QA_EMAIL + ')')
  } else {
    // signup público (mesma chamada do app em signUp): cria + auth
    const created = await api('/api/collections/users/records', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Teste Integrado COMMISSIONER-01',
        email: QA_EMAIL,
        password: QA_PASSWORD,
        passwordConfirm: QA_PASSWORD,
        role: 'PLAYER',
      }),
    })
    assert(
      created.status === 200,
      'Usuário de teste criado via signup público (status ' +
        created.status +
        ' ' +
        (created.json && created.json.error ? created.json.error : '') +
        ')',
    )
    const auth2 = await api('/api/collections/users/auth-with-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identity: QA_EMAIL, password: QA_PASSWORD }),
    })
    assert(auth2.status === 200, 'Autenticação pós-signup (status ' + auth2.status + ')')
    token = auth2.json.token
    userId = auth2.json.record.id
  }
  const authHeaders = { Authorization: token, 'Content-Type': 'application/json' }
  assert(userId !== '' && token !== '', 'Sessão autenticada (user ' + userId + ')')

  // 2. carreira isolada — usa o token de QA do próprio usuário via rota /qa
  //    (essa rota exige x-apex-qa-token, que só o SERVIDOR conhece: em testes
  //    de integração do browser-less o operador passa APEX_QA_TOKEN_HEADER).
  //    Alternativa robusta: criar a carreira via API normal do usuário (regra
  //    createRule de careers permite o dono) e montar o cenário direto por lá.
  let careerId = ''
  const qaTokenHeader = process.env.APEX_QA_TOKEN_HEADER || ''
  if (qaTokenHeader) {
    const created = await api('/backend/v1/qa/create-career', {
      method: 'POST',
      headers: { ...authHeaders, 'x-apex-qa-token': qaTokenHeader },
      body: JSON.stringify({
        email: QA_EMAIL,
        name: 'COMMISSIONER-01 isolada (teste integrado v0.0.786)',
        teamId: 'riccs6neh1sgs0q',
        archetype: 'estrategista',
      }),
    })
    assert(
      created.status === 200 && created.json.success,
      'Carreira isolada criada via /qa/create-career',
    )
    careerId = created.json.careerId
  } else {
    const created = await api('/api/collections/careers/records', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        user_id: userId,
        name: 'COMMISSIONER-01 isolada (teste integrado v0.0.786)',
        initial_year: 2026,
        current_year: 2026,
        universe_type: 'canonico',
        manager_archetype_id: 'estrategista',
        managed_team_id: 'riccs6neh1sgs0q',
        managed_team_power_factor: 100,
        master_seed: 'qa-commissioner-786',
      }),
    })
    assert(
      created.status === 200,
      'Carreira isolada criada via API do usuário (status ' + created.status + ')',
    )
    careerId = created.json.id
  }
  assert(careerId && careerId !== REAL_CAREER_ID, 'careerId isolada ≠ carreira real')

  // 3. cenário: temporada + estado + 24 eventos (1–6 COMPLETED homologadas;
  //    7–24 SCHEDULED com results VAZIO — buffer de bytes vazio no JSVM).
  const season = await api('/api/collections/seasons/records', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      career_id: careerId,
      user_id: userId,
      year: 2026,
      status: 'IN_PROGRESS',
      current_round: 6,
      total_rounds: 24,
      drivers_standings: [],
      constructors_standings: [],
    }),
  })
  assert(season.status === 200, 'Temporada 2026 criada (status ' + season.status + ')')
  const seasonId = season.json.id

  const state = await api('/api/collections/career_state/records', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      career_id: careerId,
      user_id: userId,
      cash_balance: 5000000,
      cost_cap_budget: 135000000,
      cost_cap_spent: 0,
      team_morale: 80,
      sponsor_income_annual: 0,
      contracts_ledger: { interventions: [], driverProgressions: {} },
      facilities_state: {},
    }),
  })
  assert(state.status === 200, 'career_state criada (status ' + state.status + ')')

  const circuits = await api('/api/collections/circuits/records?perPage=24', {
    headers: { Authorization: token },
  })
  assert(
    circuits.status === 200 && circuits.json.items.length >= 10,
    'Catálogo de circuitos lido (' + circuits.json.items.length + ')',
  )

  const circuitIds = circuits.json.items.map((c) => c.circuit_id || c.id)
  for (let round = 1; round <= 24; round++) {
    const completed = round <= 6
    const results = completed
      ? {
          homologatedResult: {
            round: round,
            finalized: true,
            classification: [{ position: 1, driver_id: 'placeholder' }],
          },
        }
      : {}
    const ev = await api('/api/collections/season_events/records', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        career_id: careerId,
        season_id: seasonId,
        user_id: userId,
        round: round,
        circuit_id: circuitIds[(round - 1) % circuitIds.length] || 'unknown',
        track_name: 'Rodada ' + round,
        country_code: 'BR',
        status: completed ? 'COMPLETED' : 'SCHEDULED',
        results,
        weather: {},
      }),
    })
    assert(
      ev.status === 200,
      'season_event round ' +
        round +
        ' (' +
        (completed ? 'COMPLETED/homologada' : 'SCHEDULED/results vazio') +
        ') status ' +
        ev.status,
    )
  }

  // 4. hash do histórico 1–6 ANTES do swap (leitura independente, via API)
  const eventsBefore = await api(
    '/api/collections/season_events/records?perPage=30&filter=career_id%3D%27' +
      careerId +
      '%27%26%26season_id%3D%27' +
      seasonId +
      '%27%26%26round%3C%3D6&sort=round',
    { headers: { Authorization: token } },
  )
  assert(
    eventsBefore.status === 200 && eventsBefore.json.items.length === 6,
    '6 eventos COMPLETED homologadas visíveis antes do swap',
  )
  const hashBefore = JSON.stringify(eventsBefore.json.items)

  // 5. pilotos: precisa de 3 contratos canônicos. Usar os DRIVERS reais do
  //    catálogo (primeiros 3 ativos) — a carreira isolada é de teste; os
  //    contratos são criados aqui com a composição canônica.
  const drivers = await api('/api/collections/drivers/records?perPage=5&filter=active%3Dtrue', {
    headers: { Authorization: token },
  })
  assert(drivers.status === 200 && drivers.json.items.length >= 3, 'Pilotos do catálogo lidos')
  const [d1, d2, d3] = drivers.json.items
  const contracts = [
    { role: 'PRIMARY_1', driver_id: d1.driver_id },
    { role: 'PRIMARY_2', driver_id: d2.driver_id },
    { role: 'RESERVE', driver_id: d3.driver_id },
  ]
  const createdContracts = []
  for (const c of contracts) {
    const res = await api('/api/collections/driver_contracts/records', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        career_id: careerId,
        user_id: userId,
        driver_id: c.driver_id,
        team_id: 'riccs6neh1sgs0q',
        role: c.role,
        start_season: 2026,
        end_season: 2026,
        salary_annual: 1000000,
        signing_bonus: 0,
        buyout_clause: 0,
        contract_status: 'ACTIVE',
        source: 'COMMISSIONER_INTEGRATION_TEST',
      }),
    })
    assert(
      res.status === 200,
      'Contrato ' + c.role + ' criado para ' + c.driver_id + ' (status ' + res.status + ')',
    )
    createdContracts.push(res.json.id)
  }
  assert(
    createdContracts.length === 3,
    '3 contratos canônicos criados (PRIMARY_1/PRIMARY_2/RESERVE)',
  )

  const commandId = 'CSE-INT-786-' + Date.now().toString(36).toUpperCase()
  const swapBody = {
    career_id: careerId,
    team_id: 'riccs6neh1sgs0q',
    season_year: 2026,
    primary_driver_id: d2.driver_id, // PRIMARY_2
    reserve_driver_id: d3.driver_id, // RESERVE
    command_id: commandId,
  }

  // 6. POST da inversão — o teste do buffer vazio é AQUI: o hook varre as 24
  //    season_events e não pode cair em "formato JSON desconhecido (object)".
  const swap1 = await api('/backend/v1/commissioner/swap', {
    method: 'POST',
    headers: { Authorization: token, 'Content-Type': 'application/json' },
    body: JSON.stringify(swapBody),
  })
  console.log('   resposta do swap: ' + swap1.status + ' ' + JSON.stringify(swap1.json))
  assert(swap1.status === 200, 'Inversão aceita pelo hook corrigido (status ' + swap1.status + ')')
  assert(swap1.json && swap1.json.success === true, 'Resposta com success:true')
  assert(
    swap1.json.receipt_id && String(swap1.json.receipt_id).startsWith('c'),
    'receipt_id presente (padrão CSE_*)',
  )
  assert(swap1.json.idempotent_replayed === false, 'Primeira execução NÃO é replay')

  // 7. PROVA DE GRAVAÇÃO — releitura independente dos contratos via API.
  const contractsAfter = await api(
    '/api/collections/driver_contracts/records?perPage=10&filter=career_id%3D%27' +
      careerId +
      '%27%26%26team_id%3D%27riccs6neh1sgs0q%27%26%26contract_status%3D%27ACTIVE%27',
    { headers: { Authorization: token } },
  )
  assert(
    contractsAfter.status === 200,
    'Releitura independente dos contratos (status ' + contractsAfter.status + ')',
  )
  const porPiloto = {}
  for (const ct of contractsAfter.json.items) {
    porPiloto[ct.driver_id] = ct.role
  }
  assert(
    porPiloto[d2.driver_id] === 'RESERVE',
    'PRIMARY_2 (' + d2.driver_id + ') virou RESERVE — GRAVADO no banco',
  )
  assert(
    porPiloto[d3.driver_id] === 'PRIMARY_2',
    'RESERVE (' + d3.driver_id + ') virou PRIMARY_2 — GRAVADO no banco',
  )
  assert(
    porPiloto[d1.driver_id] === 'PRIMARY_1',
    'PRIMARY_1 (' + d1.driver_id + ') permanece PRIMARY_1 — intacto',
  )

  // 8. recibo no banco (leitura independente) + ledger de intervenção
  const receipts = await api(
    '/api/collections/career_receipts/records?perPage=5&filter=career_id%3D%27' + careerId + '%27',
    { headers: { Authorization: token } },
  )
  assert(
    receipts.status === 200 && receipts.json.items.length === 1,
    'Exatamente 1 recibo gravado (idempotency_key = command_id CSE_*)',
  )
  assert(
    receipts.json.items[0].id === swap1.json.receipt_id,
    'Recibo confere com o receipt_id da resposta',
  )
  assert(receipts.json.items[0].status === 'EXECUTED', 'Recibo status EXECUTED')
  assert(
    receipts.json.items[0].idempotency_key === commandId,
    'Recibo idempotency_key = command_id CSE-INT-786-*',
  )

  // 9. IDEMPOTÊNCIA — mesmo command_id
  const swap2 = await api('/backend/v1/commissioner/swap', {
    method: 'POST',
    headers: { Authorization: token, 'Content-Type': 'application/json' },
    body: JSON.stringify(swapBody),
  })
  assert(
    swap2.status === 200,
    'Repetição do MESMO command_id responde 200 (status ' + swap2.status + ')',
  )
  assert(
    swap2.json && swap2.json.idempotent_replayed === true,
    'idempotent_replayed:true na repetição',
  )
  assert(
    swap2.json.receipt_id === swap1.json.receipt_id,
    'Mesmo receipt_id (nenhum segundo recibo)',
  )

  const receiptsAfter2 = await api(
    '/api/collections/career_receipts/records?perPage=5&filter=career_id%3D%27' + careerId + '%27',
    { headers: { Authorization: token } },
  )
  assert(
    receiptsAfter2.json.items.length === 1,
    'Ainda exatamente 1 recibo após a repetição (nenhum efeito duplicado)',
  )

  // 10. papéis não mudaram de novo (idempotência de estado)
  const contractsAfter2 = await api(
    '/api/collections/driver_contracts/records?perPage=10&filter=career_id%3D%27' +
      careerId +
      '%27%26%26contract_status%3D%27ACTIVE%27',
    { headers: { Authorization: token } },
  )
  const porPiloto2 = {}
  for (const ct of contractsAfter2.json.items) porPiloto2[ct.driver_id] = ct.role
  assert(
    porPiloto2[d2.driver_id] === 'RESERVE' && porPiloto2[d3.driver_id] === 'PRIMARY_2',
    'Papéis inalterados pela repetição (nenhuma segunda troca)',
  )

  // 11. HISTÓRICO 1–6 INTACTO — hash depois igual ao hash antes
  const eventsAfter = await api(
    '/api/collections/season_events/records?perPage=30&filter=career_id%3D%27' +
      careerId +
      '%27%26%26season_id%3D%27' +
      seasonId +
      '%27%26%26round%3C%3D6&sort=round',
    { headers: { Authorization: token } },
  )
  const hashAfter = JSON.stringify(eventsAfter.json.items)
  assert(
    hashAfter === hashBefore,
    'Rodadas 1–6 COMPLETED homologadas rigorosamente inalteradas (hash antes × depois)',
  )

  console.log(
    '\nSUCESSO: teste integrado COMMISSIONER-01 v0.0.786 passou em carreira isolada ' + careerId,
  )
  console.log('- swap PRIMARY_2↔RESERVE gravado e confirmado por releitura independente')
  console.log('- idempotência comprovada (mesmo command_id → replay, 1 recibo, estado intacto)')
  console.log('- histórico 1–6 homologado permaneceu byte-a-byte igual')
}

main().catch((e) => {
  console.error('FALHA CRÍTICA NO TESTE INTEGRADO COMMISSIONER SWAP:', e)
  process.exit(3)
})
