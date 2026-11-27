// scripts/prepare_commissioner_swap_career.mjs
// COMMISSIONER-01 — v0.0.789: preparação da carreira ISOLADA "Carreira de Teste"
// (f0podvyhf9wudqb) para o teste integrado HTTP da rota corrigida
// POST /backend/v1/commissioner/swap.
//
// A carreira existe (dono gier8qtsu1vqii7, Mercedes) mas estava SEM a temporada
// e SEM os eventos do cenário. Este script monta, via API HTTP autenticada do
// próprio usuário, EXATAMENTE o estado exigido pelo aceite:
//   - Temporada corrente 2026 (IN_PROGRESS, round corrente 6);
//   - career_state com contracts_ledger vazio;
//   - 24 season_events: rounds 1–6 COMPLETED com homologatedResult gravado;
//     rounds 7–24 SCHEDULED com results VAZIO (a face corrigida v0.0.786);
//   - 3 driver_contracts canônicos na Mercedes (PRIMARY_1/PRIMARY_2/RESERVE),
//     com salários e vigências que o teste depois confere intactos.
// Idempotente: se a temporada/estado/contratos já existem, reutiliza em vez de
// duplicar (limpa os season_events antigos da carreira antes de recriar).
//
// Uso: APEX_QA_EMAIL=... APEX_QA_PASSWORD=... node scripts/prepare_commissioner_swap_career.mjs

const BASE_URL =
  process.env.APEX_BACKEND_URL || 'https://apex-gp-manager-20-copy-5c087.shrd01.internal.goskip.dev'
const QA_EMAIL = process.env.APEX_QA_EMAIL || ''
const QA_PASSWORD = process.env.APEX_QA_PASSWORD || ''
const CAREER_ID = process.env.APEX_TEST_CAREER_ID || 'f0podvyhf9wudqb'
const REAL_CAREER_ID = 'dz6x70tw5ce3vbr'
const TEAM_ID = 'riccs6neh1sgs0q'
const YEAR = 2026

if (CAREER_ID === REAL_CAREER_ID) {
  console.error('FALHA: carreira real dz6x70tw5ce3vbr é PROIBIDA — abortando.')
  process.exit(2)
}
if (!QA_EMAIL || !QA_PASSWORD) {
  console.error('FALHA: APEX_QA_EMAIL/APEX_QA_PASSWORD não definidas — abortando.')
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
  const auth = await api('/api/collections/users/auth-with-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identity: QA_EMAIL, password: QA_PASSWORD }),
  })
  assert(auth.status === 200, 'Autenticado usuário de teste (status ' + auth.status + ')')
  const token = auth.json.token
  const userId = auth.json.record.id
  const headers = { Authorization: token, 'Content-Type': 'application/json' }

  const career = await api('/api/collections/careers/records?filter=id%3D%27' + CAREER_ID + '%27', {
    headers: { Authorization: token },
  })
  assert(
    career.status === 200 && career.json.items && career.json.items.length === 1,
    'Carreira isolada ' + CAREER_ID + ' localizada',
  )
  assert(career.json.items[0].user_id === userId, 'Carreira pertence ao usuário de teste')

  // 1. Temporada corrente — reutiliza se já existir
  let seasonId = ''
  const existingSeasons = await api(
    '/api/collections/seasons/records?filter=career_id%3D%27' +
      CAREER_ID +
      '%27%26%26year%3D' +
      YEAR,
    { headers: { Authorization: token } },
  )
  if (
    existingSeasons.status === 200 &&
    existingSeasons.json.items &&
    existingSeasons.json.items.length > 0
  ) {
    seasonId = existingSeasons.json.items[0].id
    console.log('ℹ️  Temporada 2026 já existe (' + seasonId + ') — reutilizando')
  } else {
    const season = await api('/api/collections/seasons/records', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        career_id: CAREER_ID,
        user_id: userId,
        year: YEAR,
        status: 'IN_PROGRESS',
        current_round: 6,
        total_rounds: 24,
        drivers_standings: [],
        constructors_standings: [],
      }),
    })
    assert(season.status === 200, 'Temporada 2026 criada (status ' + season.status + ')')
    seasonId = season.json.id
  }

  // 2. career_state — reutiliza se já existir
  const existingStates = await api(
    '/api/collections/career_state/records?filter=career_id%3D%27' + CAREER_ID + '%27',
    { headers: { Authorization: token } },
  )
  if (
    existingStates.status === 200 &&
    existingStates.json.items &&
    existingStates.json.items.length > 0
  ) {
    console.log(
      'ℹ️  career_state já existe (' + existingStates.json.items[0].id + ') — reutilizando',
    )
  } else {
    const state = await api('/api/collections/career_state/records', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        career_id: CAREER_ID,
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
  }

  // 3. 24 season_events — limpa os antigos da carreira antes (idempotência)
  const oldEvents = await api(
    '/api/collections/season_events/records?perPage=200&filter=career_id%3D%27' + CAREER_ID + '%27',
    { headers: { Authorization: token } },
  )
  if (oldEvents.status === 200 && oldEvents.json.items) {
    for (const ev of oldEvents.json.items) {
      const del = await api('/api/collections/season_events/records/' + ev.id, {
        method: 'DELETE',
        headers: { Authorization: token },
      })
      if (del.status !== 204 && del.status !== 200) {
        console.error(
          '❌ Falha ao apagar season_event antigo ' + ev.id + ' (status ' + del.status + ')',
        )
        process.exit(1)
      }
    }
    if (oldEvents.json.items.length > 0)
      console.log('ℹ️  ' + oldEvents.json.items.length + ' season_events antigos apagados')
  }

  const circuits = await api('/api/collections/circuits/records?perPage=24', {
    headers: { Authorization: token },
  })
  assert(
    circuits.status === 200 && circuits.json.items && circuits.json.items.length >= 10,
    'Catálogo de circuitos lido (' + (circuits.json.items ? circuits.json.items.length : 0) + ')',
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
      headers,
      body: JSON.stringify({
        career_id: CAREER_ID,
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

  // 4. 3 driver_contracts canônicos — reutiliza se já existirem na composição
  const existingContracts = await api(
    '/api/collections/driver_contracts/records?perPage=10&filter=career_id%3D%27' +
      CAREER_ID +
      '%27%26%26contract_status%3D%27ACTIVE%27',
    { headers: { Authorization: token } },
  )
  let contracts =
    existingContracts.status === 200 && existingContracts.json.items
      ? existingContracts.json.items
      : []
  if (contracts.length === 3) {
    console.log(
      'ℹ️  3 contratos canônicos já existem — reutilizando (' +
        contracts.map((c) => c.role + ':' + c.driver_id).join(', ') +
        ')',
    )
  } else {
    if (contracts.length > 0) {
      for (const ct of contracts) {
        const del = await api('/api/collections/driver_contracts/records/' + ct.id, {
          method: 'DELETE',
          headers: { Authorization: token },
        })
        if (del.status !== 204 && del.status !== 200) {
          console.error(
            '❌ Falha ao apagar contrato antigo ' + ct.id + ' (status ' + del.status + ')',
          )
          process.exit(1)
        }
      }
      console.log(
        'ℹ️  ' + contracts.length + ' contratos antigos apagados (composição não-canônica)',
      )
    }
    const drivers = await api('/api/collections/drivers/records?perPage=5&filter=active%3Dtrue', {
      headers: { Authorization: token },
    })
    assert(
      drivers.status === 200 && drivers.json.items && drivers.json.items.length >= 3,
      'Pilotos do catálogo lidos',
    )
    const roles = [
      { role: 'PRIMARY_1', driver: drivers.json.items[0] },
      { role: 'PRIMARY_2', driver: drivers.json.items[1] },
      { role: 'RESERVE', driver: drivers.json.items[2] },
    ]
    contracts = []
    for (const r of roles) {
      const res = await api('/api/collections/driver_contracts/records', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          career_id: CAREER_ID,
          user_id: userId,
          driver_id: r.driver.driver_id || r.driver.id,
          team_id: TEAM_ID,
          role: r.role,
          start_season: YEAR,
          end_season: YEAR,
          salary_annual: 1000000,
          signing_bonus: 0,
          buyout_clause: 0,
          contract_status: 'ACTIVE',
          source: 'COMMISSIONER_INTEGRATION_TEST',
        }),
      })
      assert(res.status === 200, 'Contrato ' + r.role + ' criado (status ' + res.status + ')')
      contracts.push(res.json)
    }
  }

  const primary2 = contracts.find((c) => c.role === 'PRIMARY_2')
  const reserve = contracts.find((c) => c.role === 'RESERVE')
  assert(primary2 && reserve, 'Composição canônica pronta (PRIMARY_2 + RESERVE definidos)')

  console.log('\nPRONTO: carreira isolada preparada.')
  console.log('career_id: ' + CAREER_ID)
  console.log('season_id: ' + seasonId)
  console.log('team_id: ' + TEAM_ID + ' | season_year: ' + YEAR)
  console.log('primary_driver_id (PRIMARY_2): ' + primary2.driver_id)
  console.log('reserve_driver_id (RESERVE): ' + reserve.driver_id)
  console.log(
    '\nAgora rode: APEX_QA_EMAIL=... APEX_QA_PASSWORD=... node scripts/run_commissioner_swap_integration_test.mjs',
  )
}

main().catch((e) => {
  console.error('FALHA CRÍTICA NA PREPARAÇÃO:', e)
  process.exit(3)
})
