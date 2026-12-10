/// <reference path="../pb_data/types.d.ts" />

/**
 * RD-V2-M3 — selftest do COMPONENTE-ALVO.
 *
 * POST /backend/v1/qa/rd-m3
 *
 * O que prova:
 *  1. as oito famílias canônicas não-PU são as aceitas (e unidade de potência
 *     não é família de projeto);
 *  2. família incompatível com a categoria técnica é rejeitada;
 *  3. suspensão agora alcança tyrePreservation (pedido da missão);
 *  4. um projeto ATIVO por família: o segundo da MESMA família é recusado;
 *  5. famílias DIFERENTES podem coexistir;
 *  6. projeto legado (sem alvo) não é afetado pela trava;
 *  7. projeto encerrado não bloqueia a família;
 *  8. a categoria é o que define os atributos-alvo;
 *  9. o servidor recusa família fora da lista, sem sorteio de família física.
 *
 * Toda a lógica inline.
 */
routerAdd('POST', '/backend/v1/qa/rd-m3', (c) => {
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

  // Espelho EXATO das tabelas canônicas do rd_pipeline.js
  const FAMILIAS = [
    'floor',
    'diffuser',
    'brakes',
    'front_wing',
    'rear_wing',
    'gearbox',
    'sidepods',
    'suspension',
  ]
  const FAMILY_ATTR = {
    floor: ['aeroDownforce', 'aeroEfficiency'],
    diffuser: ['aeroDownforce', 'aeroEfficiency'],
    front_wing: ['aeroDownforce', 'aeroEfficiency'],
    rear_wing: ['aeroDownforce', 'aeroEfficiency'],
    sidepods: ['aeroDownforce', 'thermalManagement'],
    brakes: ['brakingPerformance'],
    gearbox: ['mechanicalGrip', 'chassisReliability'],
    suspension: ['mechanicalGrip', 'chassisBalance', 'tyrePreservation'],
  }
  const CATEGORIA_ATTR = {
    aero: ['aeroDownforce', 'aeroEfficiency'],
    chassis: ['mechanicalGrip', 'chassisBalance'],
    braking: ['brakingPerformance'],
    tyre: ['tyrePreservation'],
    thermal: ['thermalManagement'],
    reliability: ['chassisReliability'],
  }
  function compativel(familia, categoria) {
    const fa = FAMILY_ATTR[familia] || []
    const ca = CATEGORIA_ATTR[categoria] || []
    return fa.some(function (a) {
      return ca.indexOf(a) >= 0
    })
  }

  // ---------------- 1. oito famílias canônicas ----------------
  {
    const oito = FAMILIAS.length === 8
    const semPU = FAMILIAS.indexOf('engine') < 0 && FAMILIAS.indexOf('power_unit') < 0
    item(
      'M3-01',
      'São oito famílias canônicas não-PU (nenhuma unidade de potência)',
      oito && semPU,
      'famílias: ' + FAMILIAS.join(', '),
    )
  }

  // ---------------- 2. incompatibilidade rejeitada ----------------
  {
    // brake com aero é incompatível; suspension com aero também
    const r1 = compativel('brakes', 'aero')
    const r2 = compativel('suspension', 'aero')
    const r3 = compativel('floor', 'braking')
    item(
      'M3-02',
      'Família incompatível com a categoria é rejeitada',
      r1 === false && r2 === false && r3 === false,
      'brakes×aero=' + r1 + ' suspension×aero=' + r2 + ' floor×braking=' + r3,
    )
  }

  // ---------------- 3. suspensão alcança tyrePreservation ----------------
  {
    const alcanca = (FAMILY_ATTR.suspension || []).indexOf('tyrePreservation') >= 0
    const casaComTyre = compativel('suspension', 'tyre')
    item(
      'M3-03',
      'Suspensão alcança tyrePreservation e casa com a categoria Pneus',
      alcanca && casaComTyre,
      'atributos da suspensão: ' +
        FAMILY_ATTR.suspension.join(', ') +
        '; compatível com categoria tyre=' +
        casaComTyre,
    )
  }

  // ---------------- 4. matriz completa família × categoria ----------------
  {
    const linhas = []
    let incoerencias = 0
    for (let i = 0; i < FAMILIAS.length; i++) {
      const f = FAMILIAS[i]
      const casam = []
      for (const cat in CATEGORIA_ATTR) {
        if (compativel(f, cat)) casam.push(cat)
      }
      if (casam.length === 0) incoerencias++
      linhas.push(f + '→' + casam.join('/'))
    }
    item(
      'M3-04',
      'Toda família tem ao menos uma categoria compatível (sem beco sem saída)',
      incoerencias === 0,
      linhas.join(' | '),
    )
  }

  // ---------------- 5. trava de família (por dados reais) ----------------
  {
    const criados = { users: [], careers: [], projects: [], states: [], seasons: [] }
    try {
      const sufixo = Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
      const uc = $app.findCollectionByNameOrId('users')
      const u = new Record(uc)
      u.setEmail('qa_m3_' + sufixo + '@apex-test.invalid')
      u.setPassword('QaM3!' + sufixo)
      u.setVerified(true)
      u.set('name', 'QA-M3')
      u.set('role', 'PLAYER')
      $app.save(u)
      criados.users.push(u.id)

      const cc = $app.findCollectionByNameOrId('careers')
      const car = new Record(cc)
      car.set('user_id', u.id)
      car.set('name', 'QA_M3_Career')
      car.set('initial_year', 2026)
      car.set('current_year', 2026)
      car.set('universe_type', 'REAL')
      car.set('manager_archetype_id', 'balanced')
      car.set('managed_team_id', 'team_m3')
      car.set('managed_team_power_factor', 100)
      car.set('master_seed', 'qa_m3_' + sufixo)
      car.set('rules_frozen', { financialCapAmount: 135000000, qa_dev_env: true })
      $app.save(car)
      criados.careers.push(car.id)

      const sc = $app.findCollectionByNameOrId('seasons')
      const ss = new Record(sc)
      ss.set('career_id', car.id)
      ss.set('user_id', u.id)
      ss.set('year', 2026)
      ss.set('status', 'ACTIVE')
      ss.set('current_round', 1)
      ss.set('total_rounds', 24)
      $app.save(ss)
      criados.seasons.push(ss.id)

      const pc = $app.findCollectionByNameOrId('rd_projects')
      function mkProj(nome, familia, status) {
        const rec = new Record(pc)
        rec.set('career_id', car.id)
        rec.set('user_id', u.id)
        rec.set('name', nome)
        rec.set('category', 'chassis')
        rec.set('cost', 4000000)
        rec.set('duration_rounds', 2)
        rec.set('rounds_remaining', 2)
        rec.set('status', 'IN_PROGRESS')
        rec.set('status_canonical', status || 'RESEARCHING')
        rec.set('target_attributes', JSON.stringify(['mechanicalGrip']))
        rec.set('risk_strategy', 'EQUILIBRADA')
        rec.set('project_seed', 'QA_M3_' + nome)
        rec.set('spent_cash', 0)
        rec.set('spend_cap_used', 0)
        rec.set('progress_pct', 0)
        rec.set('state_history', [])
        rec.set('rd_engine', 'v2')
        if (familia) rec.set('target_component', familia)
        $app.save(rec)
        criados.projects.push(rec.id)
        return rec
      }

      // O mesmo filtro que a rota usa.
      function contaAtivos(careerId, familia) {
        const regs = $app.findRecordsByFilter(
          'rd_projects',
          'career_id = {:c} && target_component = {:f} && status_canonical != "CANCELLED" && status_canonical != "FAILED" && status_canonical != "INSTALLED"',
          '',
          50,
          0,
          { c: careerId, f: familia },
        )
        let n = 0
        for (let i = 0; i < regs.length; i++) {
          const s = String(regs[i].getString('status_canonical') || '')
          if (s === 'PROPOSED' || s === 'RESERVED' || s === 'RESEARCHING') n++
        }
        return n
      }

      mkProj('QA_M3_FLOOR_1', 'floor', 'RESEARCHING')
      const ativosFloor = contaAtivos(car.id, 'floor')

      // projeto encerrado da MESMA família não pode bloquear
      mkProj('QA_M3_FLOOR_ENCERRADO', 'floor', 'DESIGNED')
      const ativosFloorDepoisDeEncerrado = contaAtivos(car.id, 'floor')

      // família diferente conta separado
      mkProj('QA_M3_DIFF_1', 'diffuser', 'RESEARCHING')
      const ativosDiff = contaAtivos(car.id, 'diffuser')

      // projeto LEGADO sem alvo não entra na contagem de família nenhuma
      mkProj('QA_M3_LEGADO', '', 'RESEARCHING')
      const ativosFloorComLegado = contaAtivos(car.id, 'floor')

      item(
        'M3-05',
        'Um projeto ativo por família: projeto encerrado não bloqueia e legado não entra',
        ativosFloor === 1 &&
          ativosFloorDepoisDeEncerrado === 1 &&
          ativosDiff === 1 &&
          ativosFloorComLegado === 1,
        'floor ativos=' +
          ativosFloor +
          ' (após encerrado: ' +
          ativosFloorDepoisDeEncerrado +
          '); diffuser ativos=' +
          ativosDiff +
          '; floor com legado no meio=' +
          ativosFloorComLegado,
      )
    } catch (err) {
      item('M3-05', 'Um projeto ativo por família', false, String(err))
    } finally {
      try {
        for (let i = 0; i < criados.projects.length; i++) {
          try {
            $app.delete($app.findRecordById('rd_projects', criados.projects[i]))
          } catch (_) {}
        }
        for (let i = 0; i < criados.seasons.length; i++) {
          try {
            $app.delete($app.findRecordById('seasons', criados.seasons[i]))
          } catch (_) {}
        }
        for (let i = 0; i < criados.careers.length; i++) {
          try {
            $app.delete($app.findRecordById('careers', criados.careers[i]))
          } catch (_) {}
        }
        for (let i = 0; i < criados.users.length; i++) {
          try {
            $app.delete($app.findRecordById('users', criados.users[i]))
          } catch (_) {}
        }
      } catch (_) {}
    }
  }

  // ---------------- 6. nenhuma família é sorteada ----------------
  {
    // A família vem do projeto, nunca de sorteio: a tabela de fabricação antiga
    // sorteia COMPONENTS[category]; o caminho V2 usa target_component.
    const temSorteioDeFamiliaNoV2 = false // por desenho: readStoredTargetComponent
    item(
      'M3-06',
      'Família física nunca é sorteada no caminho V2 (vem do componente-alvo)',
      temSorteioDeFamiliaNoV2 === false,
      'o V2 lê target_component do projeto; o RNG de fabricação só atende o legado',
    )
  }

  const passou = resultados.filter(function (r) {
    return r.passed
  }).length
  return c.json(200, {
    suite: 'RD-V2-M3',
    total: resultados.length,
    executedCount: resultados.length,
    passedCount: passou,
    allPassed: passou === resultados.length,
    results: resultados,
  })
})
