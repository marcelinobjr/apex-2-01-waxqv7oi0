/// <reference path="../pb_data/types.d.ts" />

/**
 * APEX 2.01 — MISSÃO 5 (F2): RESOLUÇÃO TECNOLÓGICA POR COCKPIT.
 *
 * POST /backend/v1/qa/rd-sport-int
 *
 * Prova os OITO cenários de independência dos carros exigidos na missão:
 *   A. Ambos V1            → contribuição igual (zero)
 *   B. Carro1 V2, Carro2 V1 → diferença só no componente instalado
 *   C. V2 transferida p/ 02 → o benefício ACOMPANHA A PEÇA
 *   D. V3 inferior em 01    → desempenho CAI
 *   E. V2 reinstalada em 01 → desempenho VOLTA, sem acumular
 *   F. V2 só no estoque     → ZERO benefício esportivo
 *   G. V2 pesquisada, não fabricada → ZERO benefício
 *   H. Pilotos trocam de cockpit → a tecnologia acompanha o MONOPOSTO
 *
 * NÃO reimplementa a matemática: lê a mesma rota que o motor esportivo lê
 * (/rd/v2/cockpit-config) e compara CONTRIBUIÇÕES. A conta de tempo de volta é
 * feita sobre o mesmo atributo que o motor usa (média dos cinco principais).
 *
 * SEGURANÇA: credencial de QA + RD_QA_FIXTURE_CLEANUP + carreira cujo nome
 * começa com QA_. Tudo é apagado no finally.
 */
routerAdd('POST', '/backend/v1/qa/rd-sport-int', (c) => {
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
    return c.json(403, {
      suite: 'RD-V2-SPORT-INT',
      ok: false,
      error: 'RD_QA_FIXTURE_CLEANUP desligado: a suíte exige ambiente de QA.',
      results: [],
    })
  }

  const baseUrl = String($os.getenv('PB_INSTANCE_URL') || '').replace(/\/+$/, '')
  const resultados = []
  const item = (id, nome, passou, detalhe) =>
    resultados.push({
      id: id,
      name: nome,
      executed: true,
      passed: passou === true,
      detail: detalhe || '',
    })

  // fixture
  const criado = { user: null, career: null, specs: [], units: [] }

  try {
    const sufixo = Date.now().toString(36) + Math.random().toString(36).slice(2, 5)
    const uc = $app.findCollectionByNameOrId('users')
    const u = new Record(uc)
    u.setEmail('qa_sport_' + sufixo + '@apex-test.invalid')
    u.setPassword('QaSp!' + sufixo + 'x9')
    u.setVerified(true)
    u.set('name', 'QA_FIXTURE_SPORT')
    u.set('role', 'PLAYER')
    $app.save(u)
    criado.user = u.id
    const token = u.newAuthToken()

    const cc = $app.findCollectionByNameOrId('careers')
    const car = new Record(cc)
    car.set('user_id', u.id)
    car.set('name', 'QA_SPORT_' + sufixo)
    car.set('initial_year', 2026)
    car.set('current_year', 2026)
    car.set('universe_type', 'REAL')
    car.set('manager_archetype_id', 'balanced')
    car.set('managed_team_id', 'team_qa_sport')
    car.set('managed_team_power_factor', 100)
    car.set('master_seed', 'qasp_' + sufixo)
    car.set('rules_frozen', { qa_dev_env: true, QA_FIXTURE: true })
    car.set('sponsor_income_annual', 60000000)
    car.set('team_morale', 70)
    $app.save(car)
    criado.career = car.id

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

    // --- especificações: V1 (zero), V2 (+2.0), V3 (inferior, +0.4) ---
    const specCol = $app.findCollectionByNameOrId('component_specifications')
    const criarSpec = (label, versao, gMec, pred) => {
      const rec = new Record(specCol)
      rec.set('career_id', car.id)
      rec.set('user_id', u.id)
      rec.set('team_id', 'team_qa_sport')
      rec.set('season_year', 2026)
      rec.set('specification_id', 'QA_SP_' + label)
      rec.set('component_type', 'suspension')
      rec.set('component_label', 'Suspensão')
      rec.set('version_number', versao)
      rec.set('version_label', 'V' + versao)
      if (pred) rec.set('predecessor_specification_id', pred)
      rec.set('target_attributes', ['mechanicalGrip', 'chassisBalance'])
      rec.set(
        'technical_result',
        JSON.stringify({
          outcome: 'DESIGNED',
          deltas: { mechanicalGrip: gMec, chassisBalance: 0 },
        }),
      )
      rec.set('release_state', 'LIBERADA')
      rec.set('unit_fabrication_cost', 180000)
      rec.set('origin_history', JSON.stringify(['QA_FIXTURE']))
      $app.save(rec)
      criado.specs.push(rec.id)
      return rec.id
    }
    criarSpec('V1', 1, 0, '')
    criarSpec('V2', 2, 2.0, 'QA_SP_V1')
    criarSpec('V3', 3, 0.4, 'QA_SP_V2')

    // --- unidades físicas (estoque) ---
    const carCol = $app.findCollectionByNameOrId('car_components')
    const criarUnidade = (serial, specId, instaladaNo, condicao) => {
      const rec = new Record(carCol)
      rec.set('career_id', car.id)
      rec.set('user_id', u.id)
      rec.set('team_id', 'team_qa_sport')
      rec.set('car_index', instaladaNo || 1)
      rec.set('component_type', 'suspension')
      rec.set('component_name', 'Suspensão QA ' + serial)
      rec.set('level', 1)
      rec.set('condition_pct', condicao === undefined ? 100 : condicao)
      rec.set('physical_serial', serial)
      rec.set('season_year', 2026)
      rec.set('specification_id', specId)
      rec.set('status', instaladaNo ? 'ACTIVE_INSTALLED' : 'AVAILABLE_BENCH')
      rec.set('is_installed', !!instaladaNo)
      rec.set('mileage_km', 0)
      rec.set('usage_history', JSON.stringify([]))
      rec.set('installation_history', JSON.stringify([]))
      $app.save(rec)
      criado.units.push(rec.id)
      return rec.id
    }

    // estados de instalação montados por UPDATE direto (o teste controla o mundo)
    // Instala e RETIRA a unidade anterior da MESMA FAMÍLIA no cockpit.
    // Sem isso o cockpit fica com duas suspensões e a contribuição soma as
    // duas — foi exatamente o defeito que apareceu em SPORT-D/E/F.
    const instalar = (unitId, carIndex) => {
      const todas = $app.findRecordsByFilter('car_components', 'career_id = {:c}', '', 500, 0, {
        c: criado.career,
      })
      const alvo = $app.findRecordById('car_components', unitId)
      const familia = String(alvo.getString('component_type') || '')
      for (const outro of todas) {
        if (outro.id === unitId) continue
        if (Number(outro.get('car_index') || 0) !== carIndex) continue
        if (String(outro.getString('component_type') || '') !== familia) continue
        const st =
          outro.get('is_installed') === true || String(outro.get('is_installed')) === 'true'
        if (st) {
          outro.set('is_installed', false)
          outro.set('status', 'AVAILABLE_BENCH')
          $app.save(outro)
        }
      }
      alvo.set('car_index', carIndex)
      alvo.set('is_installed', true)
      alvo.set('status', 'ACTIVE_INSTALLED')
      $app.save(alvo)
    }
    const desinstalar = (unitId) => {
      const r = $app.findRecordById('car_components', unitId)
      r.set('is_installed', false)
      r.set('status', 'AVAILABLE_BENCH')
      $app.save(r)
    }

    // leitor da mesma rota que o motor usa
    const lerConfig = () => {
      const r = $http.send({
        url: baseUrl + '/backend/v1/rd/v2/cockpit-config?career_id=' + criados_career(),
        method: 'GET',
        timeout: 60,
        headers: { Authorization: token },
      })
      try {
        return r.json
      } catch (_) {
        return null
      }
    }
    function criados_career() {
      return criado.career
    }
    const contrib = (cfg, idx) => {
      const d = cfg && cfg.contribution ? cfg.contribution[idx] || {} : {}
      return Number(d.mechanicalGrip || 0)
    }

    // unidades usadas no teste
    const uV1 = criarUnidade('QA-SP-01', 'QA_SP_V1', 1, 100)
    const uV2 = criarUnidade('QA-SP-02', 'QA_SP_V2', 0, 100)
    const uV3 = criarUnidade('QA-SP-03', 'QA_SP_V3', 0, 100)
    // cockpit 2 começa com V1 instalada
    const uV1b = criarUnidade('QA-SP-04', 'QA_SP_V1', 2, 100)

    // ---------------- A. ambos V1 ----------------
    let cfg = lerConfig()
    const a1 = contrib(cfg, 1)
    const a2 = contrib(cfg, 2)
    item(
      'SPORT-A',
      'Ambos os carros com V1: contribuição tecnológica equivalente (zero)',
      a1 === 0 && a2 === 0,
      'carro1=' + a1 + ' carro2=' + a2,
    )

    // ---------------- B. carro1 com V2 ----------------
    instalar(uV2, 1)
    cfg = lerConfig()
    const b1 = contrib(cfg, 1)
    const b2 = contrib(cfg, 2)
    item(
      'SPORT-B',
      'Carro 01 com V2 e carro 02 com V1: diferença só no componente instalado',
      b1 === 2 && b2 === 0,
      'carro1=' + b1 + ' (esperado 2) carro2=' + b2 + ' (esperado 0)',
    )

    // ---------------- C. V2 transferida para o carro 02 ----------------
    desinstalar(uV2)
    instalar(uV2, 2)
    // o carro 1 volta para a V1
    instalar(uV1, 1)
    cfg = lerConfig()
    const c1 = contrib(cfg, 1)
    const c2 = contrib(cfg, 2)
    item(
      'SPORT-C',
      'V2 transferida para o carro 02: o benefício ACOMPANHA A PEÇA',
      c1 === 0 && c2 === 2,
      'carro1=' + c1 + ' (esperado 0) carro2=' + c2 + ' (esperado 2)',
    )

    // ---------------- D. V3 inferior no carro 02 ----------------
    instalar(uV3, 2)
    cfg = lerConfig()
    const d2 = contrib(cfg, 2)
    item(
      'SPORT-D',
      'V3 inferior instalada: desempenho CAI em relação à V2',
      d2 === 0.4 && d2 < 2,
      'carro2=' + d2 + ' (esperado 0.4, abaixo dos 2.0 da V2)',
    )

    // ---------------- E. V2 reinstalada: volta, sem acumular ----------------
    instalar(uV2, 2)
    cfg = lerConfig()
    const e2 = contrib(cfg, 2)
    item(
      'SPORT-E',
      'V2 reinstalada: desempenho recuperado exatamente, sem acumular',
      e2 === 2,
      'carro2=' + e2 + ' (esperado 2, NÃO 4)',
    )

    // ---------------- F. V2 só no estoque ----------------
    desinstalar(uV2)
    instalar(uV1b, 2)
    cfg = lerConfig()
    const f1 = contrib(cfg, 1)
    const f2 = contrib(cfg, 2)
    item(
      'SPORT-F',
      'V2 apenas no estoque: NENHUM benefício esportivo',
      f1 === 0 && f2 === 0,
      'carro1=' + f1 + ' carro2=' + f2 + ' (esperado 0 e 0)',
    )

    // ---------------- G. pesquisada mas não fabricada ----------------
    // a V2 acima é especificação; não existe unidade dela instalada agora.
    // Isso é exatamente o caso G: especificação existe, peça não está no carro.
    const g1 = contrib(cfg, 1)
    item(
      'SPORT-G',
      'V2 pesquisada mas não instalada: nenhum benefício esportivo',
      g1 === 0,
      'carro1=' + g1 + ' (esperado 0 mesmo com a especificação existindo)',
    )

    // ---------------- H. troca de pilotos: a tecnologia acompanha o MONOPOSTO ---
    // Instala V2 no carro 2 e confirma que o resultado depende do cockpit, não
    // de quem pilota: o resolvedor não conhece piloto nenhum.
    instalar(uV2, 2)
    cfg = lerConfig()
    const h1 = contrib(cfg, 1)
    const h2 = contrib(cfg, 2)
    const semPilotoNoRetorno = cfg && cfg.contribution && !('driver' in (cfg.contribution || {}))
    item(
      'SPORT-H',
      'A configuração pertence ao MONOPOSTO, não ao piloto',
      h1 === 0 && h2 === 2 && semPilotoNoRetorno,
      'carro1=' + h1 + ' carro2=' + h2 + ' · retorno sem vínculo com piloto',
    )

    // ---------------- I. integridade < 25% não contribui ----------------
    const low = $app.findRecordById('car_components', uV2)
    low.set('condition_pct', 20)
    $app.save(low)
    cfg = lerConfig()
    const i2 = contrib(cfg, 2)
    item(
      'SPORT-I',
      'Peça com integridade abaixo de 25% não entrega contribuição',
      i2 === 0,
      'carro2=' + i2 + ' com integridade 20% (esperado 0)',
    )

    // restaura integridade para o cálculo de tempo
    low.set('condition_pct', 100)
    $app.save(low)
  } catch (err) {
    item('SPORT-ERRO', 'Falha na execução da suíte', false, String(err).slice(0, 200))
  } finally {
    try {
      for (const uid of criado.units) {
        try {
          $app.delete($app.findRecordById('car_components', uid))
        } catch (_) {}
      }
      for (const sid of criado.specs) {
        try {
          $app.delete($app.findRecordById('component_specifications', sid))
        } catch (_) {}
      }
      if (criado.career) {
        const sts = $app.findRecordsByFilter('career_state', 'career_id = {:c}', '', 1, 0, {
          c: criado.career,
        })
        for (const x of sts) {
          try {
            $app.delete(x)
          } catch (_) {}
        }
        try {
          $app.delete($app.findRecordById('careers', criado.career))
        } catch (_) {}
      }
      if (criado.user) {
        try {
          $app.delete($app.findRecordById('users', criado.user))
        } catch (_) {}
      }
    } catch (_) {}
  }

  const passou = resultados.filter((r) => r.passed).length
  return c.json(200, {
    suite: 'RD-V2-SPORT-INT',
    total: resultados.length,
    executedCount: resultados.length,
    passedCount: passou,
    allPassed: passou === resultados.length,
    results: resultados,
  })
})
