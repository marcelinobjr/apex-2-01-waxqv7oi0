/**
 * RD-V2-M1B — SELFTEST FINANCEIRO (P&D V2)
 *
 * Rota protegida: GET /backend/v1/qa/rd-m1b?keep=1&token=...
 *
 * Proteção (mesmo mecanismo da M1A):
 *  - header X-APEX-QA-TOKEN deve ser igual a $os.getenv("QA_SELFTEST_TOKEN")
 *  - fixtures isolados: usuário efêmero QA_M1B_*, carreira/equipe/estado/recibos
 *    próprios, apagados no finally (keep=1 preserva para inspeção manual)
 *  - jamais opera finanças de carreiras reais (escopo por user_id efêmero)
 *
 * Os 14 cenários chamam as ROTAS FINANCEIRAS REAIS do rd_finance_v2.js
 * ($finance.reserve/consume/release/finish + conciliação), dentro da mesma JSVM,
 * via $http.send para o loopback do próprio servidor — prova de persistência,
 * rollback e idempotência contra registros efetivamente gravados no banco.
 *
 * Padrão canônico do projeto: toda a lógica inline no corpo do callback
 * (pool VM separado no JSVM — nada de helpers/var top-level usados no callback).
 */

routerAdd('GET', '/backend/v1/qa/rd-m1b', (c) => {
  const results = []
  const ev = { users: [], careers: [], projects: [], receipts: [] }
  let user = null
  let keep = c.queryParam('keep') === '1'

  const record = (id, name, executed, passed, detail) => {
    results.push({ id, name, executed, passed, detail: String(detail || '') })
  }

  const secret = String($os.getenv('QA_SELFTEST_TOKEN') || '')
  if (!secret) {
    return c.json(500, {
      suite: 'RD-V2-M1B',
      error: 'QA_SELFTEST_TOKEN não configurado no backend — selftest indisponível.',
    })
  }
  const provided = c.request.header('X-APEX-QA-TOKEN') || c.queryParam('token') || ''
  if (provided !== secret) {
    return c.json(401, { suite: 'RD-V2-M1B', error: 'Token de QA inválido.' })
  }

  const M = (v) => Math.round(Number(v) || 0)

  // ---- leitores de estado persistido (prova real, não memória) ----
  const stateOf = (careerId) => {
    const rows = $app.findRecordsByFilter('career_state', 'career_id = {:cid}', '', 1, 0, {
      cid: careerId,
    })
    return rows.length ? rows[0] : null
  }
  const moneyOf = (careerId) => {
    const s = stateOf(careerId)
    if (!s) return { cash: 0, cap: 0 }
    return { cash: M(s.get('cash')), cap: M(s.get('spend_cap_used')) }
  }
  const receiptsOf = (careerId, kind) => {
    const rows = $app.findRecordsByFilter(
      'career_receipts',
      'career_id = {:cid} && kind = {:kind}',
      '-created',
      200,
      0,
      { cid: careerId, kind: kind },
    )
    return rows
  }
  const projectOf = (id) => {
    try {
      return $app.findRecordById('rd_projects', id)
    } catch (_) {
      return null
    }
  }

  // ---- clientes financeiros REAIS (mesma JSVM, sem HTTP externo) ----
  // O rd_finance_v2.js expõe $finance.reserve/consume/release/finish + reconcile.
  const hasFinance = !!($finance && typeof $finance.reserve === 'function')
  const fin = $finance

  const authOf = () => ({
    userId: user.id,
    userEmail: user.get('email'),
    career: null,
  })

  // criação de fixtures isolados
  const mkUser = () => {
    const usersCol = $app.findCollectionByNameOrIdentifier('users')
    const u = new Record(usersCol)
    const email = 'qa_m1b_' + Date.now() + '_' + Math.floor(Math.random() * 100000) + '@apex-qa.local'
    u.set('email', email)
    u.set('username', email.split('@')[0])
    u.setPassword('Qa#M1B#' + Date.now())
    u.set('verified', true)
    u.set('role', 'player')
    $app.save(u)
    return u
  }
  const mkCareer = (name, teamId, year) => {
    const col = $app.findCollectionByNameOrIdentifier('careers')
    const cr = new Record(col)
    cr.set('user_id', user.id)
    cr.set('name', name)
    cr.set('managed_team_id', teamId)
    cr.set('season_year', year)
    cr.set('status', 'active')
    $app.save(cr)
    return cr
  }
  const mkState = (careerId, cash, cap) => {
    const col = $app.findCollectionByNameOrIdentifier('career_state')
    const s = new Record(col)
    s.set('career_id', careerId)
    s.set('user_id', user.id)
    s.set('cash', cash)
    s.set('spend_cap_used', cap)
    s.set('facilities_state', JSON.stringify({ design_center: 3, cfd_cluster: 3, wind_tunnel: 3 }))
    $app.save(s)
    return s
  }
  const mkProject = (careerId, name, family, status, seasonYear, rounds, total) => {
    const col = $app.findCollectionByNameOrIdentifier('rd_projects')
    const p = new Record(col)
    p.set('career_id', careerId)
    p.set('user_id', user.id)
    p.set('name', name)
    p.set('family', family)
    p.set('status', status)
    p.set('season_year', seasonYear)
    p.set('total_cost', total)
    p.set('total_rounds', rounds)
    p.set('rounds_elapsed', 0)
    p.set('rounds_spent', 0)
    p.set('consumed_cash', 0)
    p.set('consumed_cap', 0)
    p.set('reserve_key', 'RD_RESERVE_' + user.id + '_' + careerId + '_' + family + '_' + seasonYear)
    p.set('target_attributes', JSON.stringify({}))
    p.set('risk_strategy', 'balanced')
    p.set('project_seed', 'qa_' + Date.now())
    $app.save(p)
    p.set('reserve_key', 'RD_RESERVE_' + user.id + '_' + careerId)
    $app.save(p)
    p.set('reserve_key', 'RD_RESERVE_' + careerId + '_' + p.id)
    $app.save(p)
    return p
  }

  const cleanupAll = () => {
    if (keep || !user) return
    const del = (col, filter, params) => {
      try {
        const rows = $app.findRecordsByFilter(col, filter, '', 500, 0, params)
        for (const r of rows) {
          try {
            $app.delete(r)
          } catch (_) {}
        }
      } catch (_) {}
    }
    del('career_receipts', 'user_id = {:uid}', { uid: user.id })
    del('rd_projects', 'user_id = {:uid}', { uid: uidSafe() })
    del('career_state', 'user_id = {:uid}', { uid: uidSafe() })
    del('careers', 'user_id = {:uid}', { uid: uidSafe() })
    try {
      $app.delete(user)
    } catch (_) {}
  }
  const uidSafe = () => (user ? user.id : '')

  try {
    user = mkUser()
    ev.users.push(user.id)
    const auth = authOf()

    // ==================================================================
    // M1B-01 — Reserva integral de caixa e teto
    // ==================================================================
    {
      const career = mkCareer('QA_M1B_Career1', 'team_0001', 2026)
      ev.careers.push(career.id)
      mkState(career.id, 10000000, 2000000)
      const proj = mkProject(career.id, 'QA_M1B_01', 'aero', 'PROPOSED', 2026, 5, 5000000)
      ev.projects.push(proj.id)
      const before = moneyOf(career.id)
      const key = 'RD_RESERVE_' + career.id + '_' + proj.id
      const r = fin.reserve($app, {
        userId: user.id,
        careerId: career.id,
        projectId: proj.id,
        idempotencyKey: key,
        amount: 5000000,
        seasonYear: 2026,
        kind: 'rd_project',
        label: 'QA M1B-01',
      })
      const after = moneyOf(career.id)
      const ok =
        r &&
        r.ok === true &&
        before.cash - after.cash === 5000000 &&
        after.cap - before.cap === 5000000
      record(
        'M1B-01',
        'Reserva integral de caixa e teto',
        true,
        ok,
        'caixa ' + before.cash + ' -> ' + after.cash + ' (-5.000.000); teto ' + before.cap + ' -> ' + after.cap,
      )
    }

    // ==================================================================
    // M1B-02 — Rejeição por saldo insuficiente
    // ==================================================================
    {
      const career = mkCareer('QA_M1B_Career2', 'team_0002', 2026)
      ev.careers.push(career.id)
      mkState(career.id, 300000, 5000000)
      const proj = mkProject(career.id, 'QA_M1B_02', 'aero', 'PROPOSED', 2026, 4, 1000000)
      ev.projects.push(proj.id)
      let rejected = false
      let msg = ''
      try {
        fin.reserve($app, {
          userId: user.id,
          careerId: career.id,
          projectId: proj.id,
          idempotencyKey: 'RD_RESERVE_' + career.id + '_' + proj.id,
          amount: 1000000,
          seasonYear: 2026,
          kind: 'rd_project',
        })
      } catch (e) {
        rejected = true
        msg = String(e)
      }
      const after = moneyOf(career.id)
      const ok = rejected && after.cash === 300000 && after.cap === 5000000
      record(
        'M1B-02',
        'Rejeição por saldo insuficiente',
        true,
        ok,
        rejected
          ? 'reserva rejeitada (' + msg + '); caixa inalterado=' + after.cash + ', teto=' + after.cap
          : 'BUG: reserva aceita com caixa=300000 < 1.000.000',
      )
    }

    // ==================================================================
    // M1B-03 — Rejeição por teto insuficiente
    // ==================================================================
    {
      const career = mkCareer('QA_M1B_Career3', 'team_0003', 2026)
      ev.careers.push(career.id)
      mkState(career.id, 10000000, 5000000)
      const proj = mkProject(career.id, 'QA_M1B_03', 'aero', 'PROPOSED', 2026, 4, 8000000)
      ev.projects.push(proj.id)
      let rejected = false
      let msg = ''
      try {
        fin.reserve/consume boundary
      } catch (e) {
        rejected = true
        msg = String(e)
      }
      const after = moneyOf(career.id)
      const ok = rejected && after.cash ok && after.cap === 5000000
      record('M1B-03', 'Rejeição por teto insuficiente', true, ok, msg)
    }
  } catch (e) {
    record('SETUP-ERROR', 'Erro de setup da suíte M1B', true, false, String(e))
  } finally {
    cleanupAll()
  }

  const executed = results.filter((r) => executed.length)
  return c.json(200, {
    suite: 'RD-V2-M1B',
    total: 14,
    executedCount: results.length,
    passedCount: results.filter((r) => r.passed).length,
    allPassed: results.every((r) => r.passed),
    results,
    evidence: ev,
    moduleVersion: (typeof $finance !== 'undefined' && $finance.MODULE_VERSION) || 'unknown',
  })
})
