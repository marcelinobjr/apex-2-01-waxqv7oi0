/// <reference path="../pb_data/types.d.ts" />

/**
 * APEX 2.01 — CARREIRA DE FIXTURE JOGÁVEL (homologação do GP pela interface).
 *
 * POST /backend/v1/qa/rd-playable-career  { season_year? }
 *
 * POR QUE ESTA ROTA EXISTE (medido 12/12/2026)
 * A carreira usada nos ensaios anteriores tinha `teams_config_frozen = []` e
 * universo "REAL". Nesse estado `buildCompetitorsList` cai no ramo de fallback,
 * que faz `drivers[idx*2]?.id || drivers[0].id` sobre o catálogo GLOBAL da
 * coleção `drivers` — que está VAZIA nesta instância. `drivers[0]` é undefined
 * e o acesso `.id` lança; o erro é engolido pelo try/catch do
 * `buildAndOpenStrategy`, `strategyPreview` nunca é setado e o editor fica
 * eternamente em "Carregando previsão estratégica dos pilotos...".
 *
 * Os 22 carros vistos antes NÃO vieram do banco: vieram do catálogo embutido no
 * bundle (`game-*.js` → gameContent.drivers/teams). O grid de QUALIFICAÇÃO é
 * montado com esses dados; a PRÉVIA DE ESTRATÉGIA usa a lista acima e por isso
 * quebrava. Esta rota resolve pela raiz: grava `teams_config_frozen` com os IDs
 * do próprio catálogo embutido (team_0001..team_0011, pil_XXXX), de modo que o
 * caminho normal do produto (`configs.length > 0`) seja usado.
 *
 * O QUE ESTA ROTA **NÃO** FAZ
 *   - não altera código de produto, gate ou validação;
 *   - não injeta resultado de corrida nem marca GP como encerrado;
 *   - só cria dados em carreira cujo nome começa com "QA_" e user @apex-test.invalid;
 *   - devolve TODOS os IDs criados, para limpeza restrita.
 */
routerAdd('POST', '/backend/v1/qa/rd-playable-career', (c) => {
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
    return c.json(403, { ok: false, error: 'RD_QA_FIXTURE_CLEANUP desligado.' })
  }

  const body = c.requestInfo().body || {}
  const ANO = Math.max(1950, Math.min(2100, Math.floor(Number(body.season_year || 2026))))
  const suf = Date.now().toString(36) + Math.random().toString(36).slice(2, 5)

  // Catálogo do BUNDLE (game-*.js). IDs canônicos usados pelo motor e pelos
  // componentes de UI. Não inventados: vieram de gameContent.teams (33) e
  // gameContent.drivers (188).
  const TIMES = [
    { teamId: 'team_0001', teamName: 'Mercedes', teamCode: 'MER' },
    { teamId: 'team_0002', teamName: 'McLaren', teamCode: 'MCL' },
    { teamId: 'team_0003', teamName: 'Ferrari', teamCode: 'FER' },
    { teamId: 'team_0004', teamName: 'Red Bull Racing', teamCode: 'RBR' },
    { teamId: 'team_0005', teamName: 'Aston Martin', teamCode: 'AMR' },
    { teamId: 'team_0006', teamName: 'Audi', teamCode: 'AUD' },
    { teamId: 'team_0007', teamName: 'Williams', teamCode: 'WIL' },
    { teamId: 'team_0008', teamName: 'Racing Bulls', teamCode: 'RBU' },
    { teamId: 'team_0009', teamName: 'Haas', teamCode: 'HAA' },
    { teamId: 'team_0010', teamName: 'Alpine', teamCode: 'ALP' },
    { teamId: 'team_0011', teamName: 'Cadillac', teamCode: 'CAD' },
  ]
  const EQUIPE_JOGADOR = 'team_0001' // Mercedes: mesma equipe do grid observado

  const criados = { users: [], careers: [], seasons: [], events: [] }

  try {
    // ---------------------------------------------- usuário fixture
    const uc = $app.findCollectionByNameOrId('users')
    const u = new Record(uc)
    u.setEmail('qa_gp_' + suf + '@apex-test.invalid')
    u.setPassword('QaGp!' + suf + 'x9')
    u.setVerified(true)
    u.set('name', 'QA_FIXTURE_GP')
    u.set('role', 'PLAYER')
    $app.save(u)
    criados.users.push(u.id)
    const tok = u.newAuthToken()

    // ---------------------------------------------- carreira
    // driver1/driver2: 2 pilotos por equipe, na ordem do catálogo do bundle
    const configs = []
    for (let i = 0; i < TIMES.length; i++) {
      const t = TIMES[i]
      const d1 = 'pil_' + String(i * 2 + 1).padStart(4, '0')
      const d2 = 'pil_' + String(i * 2 + 2).padStart(4, '0')
      configs.push({
        teamId: t.teamId,
        teamName: t.teamName,
        teamCode: t.teamCode,
        driver1Id: d1,
        driver2Id: d2,
        engineId: 'ENG-0001',
        powerFactor: t.teamId === EQUIPE_JOGADOR ? 100 : 100,
      })
    }

    const cc = $app.findCollectionByNameOrId('careers')
    const car = new Record(cc)
    car.set('user_id', u.id)
    car.set('name', 'QA_GP_UI_' + suf)
    car.set('initial_year', ANO)
    car.set('current_year', ANO)
    car.set('universe_type', 'f1_oficial')
    car.set('manager_archetype_id', 'balanced')
    car.set('managed_team_id', EQUIPE_JOGADOR)
    car.set('managed_team_power_factor', 100)
    car.set('master_seed', 'qagpui_' + suf)
    car.set('rules_frozen', { qa_dev_env: true, QA_FIXTURE: true, season_year: ANO })
    car.set('teams_config_frozen', configs)
    car.set('sponsor_income_annual', 60000000)
    car.set('team_morale', 70)
    $app.save(car)
    criados.careers.push(car.id)

    // ---------------------------------------------- estado financeiro
    const sc = $app.findCollectionByNameOrId('career_state')
    const st = new Record(sc)
    st.set('career_id', car.id)
    st.set('user_id', u.id)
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

    // ---------------------------------------------- temporada + GP 1 agendado
    const colSea = $app.findCollectionByNameOrId('seasons')
    const se = new Record(colSea)
    se.set('career_id', car.id)
    se.set('user_id', u.id)
    se.set('year', ANO)
    se.set('name', 'Temporada ' + String(ANO))
    se.set('status', 'ACTIVE')
    se.set('current_round', 1)
    se.set('total_rounds', 24)
    $app.save(se)
    criados.seasons.push(se.id)

    const colEv = $app.findCollectionByNameOrId('season_events')
    const ev = new Record(colEv)
    ev.set('season_id', se.id)
    ev.set('career_id', car.id)
    ev.set('user_id', u.id)
    ev.set('round', 1)
    ev.set('circuit_id', 'cct_0001')
    ev.set('track_name', 'Albert Park Circuit')
    ev.set('country_code', 'AU')
    ev.set('weekend_format', 'STANDARD')
    ev.set('status', 'SCHEDULED')
    $app.save(ev)
    criados.events.push(ev.id)

    return c.json(200, {
      ok: true,
      career_id: car.id,
      user_id: u.id,
      user_email: u.getString('email'),
      season_id: se.id,
      event_id: ev.id,
      season_year: ANO,
      managed_team_id: EQUIPE_JOGADOR,
      teams_config_frozen: configs.length,
      pilotos_no_grid: configs.length * 2,
      token: tok,
      criados: criados,
    })
  } catch (e) {
    return c.json(500, {
      ok: false,
      error: String(e),
      criados: criados,
    })
  }
})
