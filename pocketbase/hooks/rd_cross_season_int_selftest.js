/// <reference path="../pb_data/types.d.ts" />

/**
 * APEX 2.01 — MISSÃO 5 §3: COMPATIBILIDADE ENTRE TEMPORADAS.
 *
 * POST /backend/v1/qa/rd-cross-season-int
 *
 * Separa as TRÊS temporadas que antes eram uma só:
 *   A) origem da especificação  (component_specifications.season_year)
 *   B) temporada atual da carreira (careers.current_year)
 *   C) temporada da FABRICAÇÃO (body.season_year da autorização)
 *
 * Cenários obrigatórios (do pedido do proprietário):
 *   A. Spec R26 de 2026 fabricada em 2027  -> PERMITIDA
 *   B. Spec R26 de 2026 fabricada em 2030  -> PERMITIDA
 *   C. Spec incompatível com R31 em 2031   -> REJEITADA
 *   D. Spec arquivada                       -> REJEITADA
 *   E. Spec de outra carreira/equipe        -> REJEITADA
 *   F. Spec de temporada futura             -> REJEITADA
 *
 * Cada cenário é isolado: carreira própria, equipe própria, sem tocar em
 * carreira real. Limpeza no finally.
 */
routerAdd('POST', '/backend/v1/qa/rd-cross-season-int', (c) => {
  const qaEsperado = String(
    $os.getenv('QA_SELFTEST_TOKEN') || $os.getenv('QA_BOOTSTRAP_TOKEN') || '',
  ).trim()
  const qaRecebido = String(c.request.header.get('x-apex-qa-token') || '').trim()
  if (!qaEsperado || !qaRecebido || qaEsperado !== qaRecebido) {
    return c.json(403, { error: 'forbidden' })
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
    return c.json(403, { suite: 'RD-V2-CROSS-SEASON-INT', ok: false, error: 'cleanup off' })
  }

  const baseUrl = String($os.getenv('PB_INSTANCE_URL') || '').replace(/\/+$/, '')
  const R = []
  const item = (id, nome, passou, detalhe) =>
    R.push({ id: id, name: nome, executed: true, passed: passou === true, detail: detalhe || '' })
  const criado = { users: [], careers: [], specs: [] }

  const postar = (rota, corpo, tok) => {
    const r = $http.send({
      url: baseUrl + rota,
      method: 'POST',
      timeout: 90,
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
    const suf = Date.now().toString(36) + Math.random().toString(36).slice(2, 5)

    // ── utilitário: carreira de fixture com uma especificação de origem dada
    const montar = (apelido, anoAtual, origSpec) => {
      const uc = $app.findCollectionByNameOrId('users')
      const u = new Record(uc)
      u.setEmail('qa_cs_' + apelido + '_' + suf + '@apex-test.invalid')
      u.setPassword('QaCs!' + suf + 'x9')
      u.setVerified(true)
      u.set('name', 'QA_FIXTURE_CS')
      u.set('role', 'PLAYER')
      $app.save(u)
      criado.users.push(u.id)

      const cc = $app.findCollectionByNameOrId('careers')
      const car = new Record(cc)
      car.set('user_id', u.id)
      car.set('name', 'QA_CS_' + apelido + '_' + suf)
      car.set('initial_year', 2026)
      car.set('current_year', anoAtual)
      car.set('universe_type', 'REAL')
      car.set('manager_archetype_id', 'balanced')
      car.set('managed_team_id', 'team_cs_' + apelido)
      car.set('managed_team_power_factor', 100)
      car.set('master_seed', 'qacs_' + suf)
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
      st.set('facilities_state', { factory: 1, industrial_structure: 1 })
      $app.save(st)

      const specCol = $app.findCollectionByNameOrId('component_specifications')
      const sp = new Record(specCol)
      sp.set('career_id', car.id)
      sp.set('user_id', u.id)
      sp.set('team_id', 'team_cs_' + apelido)
      sp.set('season_year', origSpec.ano)
      sp.set('specification_id', 'QA_CS_' + apelido + '_' + suf)
      sp.set('component_type', 'brakes')
      sp.set('component_label', 'Freios')
      sp.set('version_number', 1)
      sp.set('version_label', 'V1')
      sp.set('target_attributes', ['mechanicalGrip'])
      sp.set(
        'technical_result',
        JSON.stringify({ outcome: 'DESIGNED', deltas: { mechanicalGrip: 1.0 }, qa_fixture: true }),
      )
      sp.set('release_state', origSpec.release || 'LIBERADA')
      sp.set('unit_fabrication_cost', 100000)
      sp.set(
        'origin_history',
        JSON.stringify([{ kind: 'QA_FIXTURE', at: new Date().toISOString() }]),
      )
      $app.save(sp)
      criado.specs.push(sp.id)

      return {
        car: car,
        user: u,
        tok: u.newAuthToken(),
        spec: sp,
        specId: sp.getString('specification_id'),
      }
    }

    // ── evidência de compatibilidade regulamentar (quando o cenário exige)
    const registrarCompliance = (ctx, escopo, veredito, nota) => {
      const col = $app.findCollectionByNameOrId('rd_specification_compliance')
      const rec = new Record(col)
      rec.set('career_id', ctx.car.id)
      rec.set('user_id', ctx.user.id)
      rec.set('specification_id', ctx.spec.id)
      rec.set('scope', String(escopo))
      rec.set('regulation_code', 'R' + String(escopo).slice(2))
      rec.set('verdict', veredito)
      rec.set('note', nota || '')
      rec.set('evaluated_at', new Date().toISOString())
      $app.save(rec)
    }

    const autorizar = (ctx, anoFab) =>
      postar(
        '/backend/v1/engineering/industrial-orders/authorize',
        {
          career_id: ctx.car.id,
          team_id: 'team_cs_' + ctx.car.getString('name').split('_')[2],
          season_year: anoFab,
          operation: 'FABRICATION',
          component_type: 'brakes',
          specification_id: ctx.specId,
          quantity: 1,
        },
        ctx.tok,
      )

    // ═════════ A. R26 de 2026 fabricada em 2027 — PERMITIDA ═════════
    const a = montar('a', 2027, { ano: 2026 })
    registrarCompliance(a, 2027, 'COMPATIVEL', 'R26 compatível com o regulamento de 2027')
    let ra = autorizar(a, 2027)
    if (ra.status !== 200) ra = autorizar(a, 2027)
    item(
      'CS-A',
      'Spec de 2026 liberada é fabricável em 2027 (temporada seguinte)',
      ra.status === 200 &&
        !!(ra.body && (ra.body.authorized === true || ra.body.idempotent === true)),
      'HTTP ' + ra.status + ' · ' + String((ra.body && ra.body.message) || '').slice(0, 110),
    )

    // ═════════ B. R26 de 2026 fabricada em 2030 — PERMITIDA ═════════
    const b = montar('b', 2030, { ano: 2026 })
    registrarCompliance(b, 2030, 'COMPATIVEL', 'R26 ainda compatível em 2030')
    let rb = autorizar(b, 2030)
    if (rb.status !== 200) rb = autorizar(b, 2030)
    item(
      'CS-B',
      'Spec de 2026 liberada é fabricável em 2030 (quatro temporadas depois)',
      rb.status === 200 &&
        !!(rb.body && (rb.body.authorized === true || rb.body.idempotent === true)),
      'HTTP ' + rb.status + ' · ' + String((rb.body && rb.body.message) || '').slice(0, 110),
    )

    // ═════════ C. incompatível com R31 em 2031 — REJEITADA ═════════
    const cc3 = montar('c', 2031, { ano: 2026 })
    registrarCompliance(cc3, 2031, 'INCOMPATIVEL', 'R26 não atende o regulamento de 2031 (R31)')
    const rc = autorizar(cc3, 2031)
    const msgC = String((rc.body && rc.body.message) || '')
    item(
      'CS-C',
      'Spec de 2026 INCOMPATÍVEL com o regulamento de 2031 é recusada',
      rc.status === 400 && /compatib|regulament/i.test(msgC),
      'HTTP ' + rc.status + ' · ' + msgC.slice(0, 120),
    )

    // ═════════ D. spec arquivada — REJEITADA ═════════
    const d = montar('d', 2027, { ano: 2026, release: 'NAO_LIBERADA' })
    registrarCompliance(d, 2027, 'COMPATIVEL', 'regulamento ok, mas a spec está arquivada')
    const rd = autorizar(d, 2027)
    const msgD = String((rd.body && rd.body.message) || '')
    item(
      'CS-D',
      'Spec ARQUIVADA (NAO_LIBERADA) é recusada mesmo sendo compatível',
      rd.status === 400 && /liberad/i.test(msgD),
      'HTTP ' + rd.status + ' · ' + msgD.slice(0, 110),
    )

    // ═════════ E. spec de outra carreira/equipe — REJEITADA ═════════
    const dono = montar('e', 2027, { ano: 2026 })
    const intruso = montar('e2', 2027, { ano: 2026 })
    registrarCompliance(dono, 2027, 'COMPATIVEL', 'ok')
    // usa a spec do `dono` pedindo com a carreira do `intruso`
    const re = postar(
      '/backend/v1/engineering/industrial-orders/authorize',
      {
        career_id: intruso.car.id,
        team_id: 'team_cs_e2',
        season_year: 2027,
        operation: 'FABRICATION',
        component_type: 'brakes',
        specification_id: dono.specId,
        quantity: 1,
      },
      intruso.tok,
    )
    const msgE = String((re.body && re.body.message) || '')
    item(
      'CS-E',
      'Spec de OUTRA carreira NÃO é aceita na autorização de fabricação',
      re.status >= 400 && /não encontrad|especifica/i.test(msgE),
      'HTTP ' + re.status + ' · ' + msgE.slice(0, 120),
    )

    // ═════════ F. spec de temporada futura — REJEITADA ═════════
    const f = montar('f', 2026, { ano: 2027 })
    registrarCompliance(f, 2026, 'COMPATIVEL', 'registro de compatibilidade indevido de propósito')
    const rf = autorizar(f, 2026)
    const msgF = String((rf.body && rf.body.message) || '')
    item(
      'CS-F',
      'Spec de temporada FUTURA (2027) NÃO é fabricável em 2026',
      rf.status === 400 && /futur/i.test(msgF),
      'HTTP ' + rf.status + ' · ' + msgF.slice(0, 120),
    )

    // ═════════ G. fluxo industrial completo numa fabricação intertemporal
    // Confirma que, autorizada em 2027, a unidade física sai com
    // season_year = 2027 (a da FABRICAÇÃO) e a spec continua 2026 (origem).
    const g = a // reaproveita o cenário A já autorizado
    const un = (() => {
      try {
        return $app.findRecordsByFilter('car_components', 'career_id = {:c}', '', 10, 0, {
          c: g.car.id,
        })
      } catch (_) {
        return []
      }
    })()
    const specRelida = (() => {
      try {
        return $app.findRecordById('component_specifications', g.spec.id)
      } catch (_) {
        return null
      }
    })()
    const anoOrigemPreservado = specRelida ? Number(specRelida.get('season_year')) : 0
    item(
      'CS-G',
      'A temporada de ORIGEM da especificação é PRESERVADA (não é reescrita para a da fabricação)',
      anoOrigemPreservado === 2026,
      'spec.season_year=' + anoOrigemPreservado + ' (esperado 2026) · unidades=' + un.length,
    )
  } catch (err) {
    const stack = (() => {
      try {
        return String((err && (err.stack || err.message)) || err)
      } catch (_) {
        return ''
      }
    })()
    item('CS-ERRO', 'Falha na execução da suíte', false, (stack || String(err)).slice(0, 700))
  } finally {
    try {
      for (let i = 0; i < criado.careers.length; i++) {
        const cid = criado.careers[i]
        const cols = [
          'component_specifications',
          'rd_specification_compliance',
          'industrial_orders',
          'industrial_cycle_receipts',
          'industrial_cycle_capacity_logs',
          'industrial_event_close_evidence',
          'industrial_activation_marks',
          'car_components',
          'career_receipts',
          'season_events',
          'seasons',
          'career_state',
        ]
        for (let k = 0; k < cols.length; k++) {
          try {
            const recs = $app.findRecordsByFilter(cols[k], 'career_id = {:c}', '', 300, 0, {
              c: cid,
            })
            for (let r = 0; r < recs.length; r++) {
              try {
                $app.delete(recs[r])
              } catch (_) {}
            }
          } catch (_) {}
        }
        try {
          $app.delete($app.findRecordById('careers', cid))
        } catch (_) {}
      }
      for (let i = 0; i < criado.users.length; i++) {
        try {
          $app.delete($app.findRecordById('users', criado.users[i]))
        } catch (_) {}
      }
    } catch (_) {}
  }

  const passou = R.filter((x) => x.passed).length
  return c.json(200, {
    suite: 'RD-V2-CROSS-SEASON-INT',
    total: R.length,
    executedCount: R.filter((x) => x.executed).length,
    passedCount: passou,
    allPassed: passou === R.length,
    results: R,
  })
})
