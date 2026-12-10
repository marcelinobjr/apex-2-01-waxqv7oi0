// pocketbase/hooks/rd_qa_visual_fixtures.js
// APEX 2.01 — RD-UI: fixtures para HOMOLOGAÇÃO VISUAL.
//
// POST /backend/v1/qa/rd-visual-fixtures { career_id, mode }
//   mode = "seed" | "clear"
//
// POR QUE: a coleção component_specifications e rd_projects têm createRule nula
// (só superusuário escreve). As capturas precisam de dados REAIS vindos das
// APIs — não de números inventados no componente. Esta rota cria registros de
// FIXTURE pela via server-side, com marcador QA_FIXTURE, para o preview mostrar
// os estados que interessam: desenvolvimento ativo, versões com REGRESSÃO
// (V3 pior que V2) e ordens industriais.
//
// SEGURANÇA:
//   - credencial de QA + RD_QA_FIXTURE_CLEANUP;
//   - só cria em carreira cujo nome começa com "QA_" (fixture declarada);
//   - todos os registros levam QA_FIXTURE no histórico/observação;
//   - `clear` remove APENAS registros criados por esta rota.
routerAdd('POST', '/backend/v1/qa/rd-visual-fixtures', (c) => {
  const qaEsperado = String(
    $os.getenv('QA_SELFTEST_TOKEN') || $os.getenv('QA_BOOTSTRAP_TOKEN') || '',
  ).trim()
  const qaRecebido = String(c.request.header.get('x-apex-qa-token') || '').trim()
  if (!qaEsperado || !qaRecebido || qaEsperado !== qaRecebido) {
    return c.json(403, { error: 'forbidden' })
  }

  const ambienteOk = (() => {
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
  if (!ambienteOk) {
    return c.json(403, { ok: false, error: 'Ambiente de QA não autorizado.' })
  }

  const body = c.requestInfo().body || {}
  const careerId = String(body.career_id || '')
  const modo = String(body.mode || 'seed')
  if (!careerId) return c.json(400, { ok: false, error: 'career_id é obrigatório.' })

  let carreira = null
  try {
    carreira = $app.findRecordById('careers', careerId)
  } catch (_) {
    return c.json(404, { ok: false, error: 'Carreira não encontrada.' })
  }

  // trava: só carreira de FIXTURE (nome começa com QA_)
  const nomeCarreira = String(carreira.getString('name') || '')
  if (nomeCarreira.indexOf('QA_') !== 0) {
    return c.json(400, {
      ok: false,
      error: 'Esta rota só cria fixtures em carreira cujo nome começa com "QA_".',
    })
  }

  const dono = carreira.getString('user_id')
  const teamId = carreira.getString('managed_team_id') || 'team_qa_ui'
  const ano = Math.floor(Number(carreira.get('current_year') || 2026))

  if (modo === 'clear') {
    let apagados = 0
    try {
      const recs = $app.findRecordsByFilter(
        'component_specifications',
        'career_id = {:c}',
        '',
        200,
        0,
        { c: careerId },
      )
      for (const r of recs) {
        let hist = null
        try {
          hist = r.get('origin_history')
        } catch (_) {}
        const marcado =
          JSON.stringify(hist || '').indexOf('QA_FIXTURE') >= 0 ||
          String(r.getString('specification_id') || '').indexOf('QA_') === 0
        if (marcado) {
          try {
            $app.delete(r)
            apagados++
          } catch (_) {}
        }
      }
    } catch (_) {}

    let apagadosProj = 0
    try {
      const projs = $app.findRecordsByFilter('rd_projects', 'career_id = {:c}', '', 200, 0, {
        c: careerId,
      })
      for (const p of projs) {
        let det = null
        try {
          det = p.get('result_detail')
        } catch (_) {}
        const marcado = JSON.stringify(det || '').indexOf('QA_FIXTURE') >= 0
        if (marcado) {
          try {
            $app.delete(p)
            apagadosProj++
          } catch (_) {}
        }
      }
    } catch (_) {}

    return c.json(200, {
      ok: true,
      mode: 'clear',
      specs_removed: apagados,
      projects_removed: apagadosProj,
    })
  }

  // ---------------- SEED ----------------
  const criados = { specs: [], projects: [] }

  // 1) versões de SUSPENSÃO com REGRESSÃO: V3 pior que V2 (prova visual de que
  //    a versão mais nova não é automaticamente a melhor)
  const VERSOES = [
    {
      n: 1,
      label: 'V1',
      deltas: { mechanicalGrip: 1.2, chassisBalance: 0.8 },
      release: 'LIBERADA',
      custo: 180000,
      texto: 'Primeira geração do conceito de suspensão.',
    },
    {
      n: 2,
      label: 'V2',
      deltas: { mechanicalGrip: 2.1, chassisBalance: 1.4 },
      release: 'LIBERADA',
      custo: 220000,
      texto: 'Revisão do braço inferior e da geometria anti-mergulho.',
    },
    {
      n: 3,
      label: 'V3',
      deltas: { mechanicalGrip: 0.4, chassisBalance: -0.3 },
      release: 'AGUARDANDO_LIBERACAO',
      custo: 260000,
      texto: 'Conceito experimental: ganho parcial não compensou a rigidez.',
    },
  ]
  let anterior = ''
  for (const v of VERSOES) {
    try {
      const col = $app.findCollectionByNameOrId('component_specifications')
      const rec = new Record(col)
      rec.set('career_id', careerId)
      rec.set('user_id', dono)
      rec.set('team_id', teamId)
      rec.set('season_year', ano)
      rec.set('specification_id', 'QA_SUSP_' + v.label)
      rec.set('component_type', 'suspensao')
      rec.set('component_label', 'Suspensão')
      rec.set('version_number', v.n)
      rec.set('version_label', v.label)
      if (anterior) rec.set('predecessor_specification_id', anterior)
      rec.set('target_attributes', ['mechanicalGrip', 'chassisBalance'])
      rec.set('technical_result', {
        deltas: v.deltas,
        text: v.text,
        qa_fixture: true,
      })
      rec.set('release_state', v.release)
      rec.set('unit_fabrication_cost', v.custo)
      rec.set('origin_history', ['QA_FIXTURE', 'homologacao visual'])
      $app.save(rec)
      anterior = 'QA_SUSP_' + v.label
      criados.specs.push(rec.id)
    } catch (e) {
      return c.json(500, { ok: false, error: 'spec ' + v.label + ': ' + String(e) })
    }
  }

  // 2) duas versões de ASA DIANTEIRA sem regressão (contraprova)
  for (const v of [
    { n: 1, label: 'V1', deltas: { aeroDownforce: 1.0, aeroEfficiency: 0.5 } },
    { n: 2, label: 'V2', deltas: { aeroDownforce: 1.9, aeroEfficiency: 1.1 } },
  ]) {
    try {
      const col = $app.findCollectionByNameOrId('component_specifications')
      const rec = new Record(col)
      rec.set('career_id', careerId)
      rec.set('user_id', dono)
      rec.set('team_id', teamId)
      rec.set('season_year', ano)
      rec.set('specification_id', 'QA_ASAF_' + v.label)
      rec.set('component_type', 'asa_dianteira')
      rec.set('component_label', 'Asa dianteira')
      rec.set('version_number', v.n)
      rec.set('version_label', v.label)
      if (v.n > 1) rec.set('predecessor_specification_id', 'QA_ASAF_V1')
      rec.set('target_attributes', ['aeroDownforce', 'aeroEfficiency'])
      rec.set('technical_result', {
        deltas: v.deltas,
        text: 'Fixture de asa dianteira.',
        qa_fixture: true,
      })
      rec.set('release_state', 'LIBERADA')
      rec.set('unit_fabrication_cost', 190000)
      rec.set('origin_history', ['QA_FIXTURE'])
      $app.save(rec)
      criados.specs.push(rec.id)
    } catch (e) {
      return c.json(500, { ok: false, error: 'asaf: ' + String(e) })
    }
  }

  // 3) projeto em desenvolvimento ATIVO
  try {
    const col = $app.findCollectionByNameOrId('rd_projects')
    const rec = new Record(col)
    rec.set('career_id', careerId)
    rec.set('user_id', dono)
    rec.set('name', 'P&D suspensão ativa')
    rec.set('category', 'suspensao')
    rec.set('cost', 5000000)
    rec.set('duration_rounds', 4)
    rec.set('rounds_remaining', 2)
    rec.set('status', 'IN_PROGRESS')
    rec.set('status_canonical', 'RESEARCHING')
    rec.set('target_attributes', JSON.stringify(['mechanicalGrip', 'chassisBalance']))
    rec.set('risk_strategy', 'EQUILIBRADA')
    rec.set('project_seed', 'QA_FIXTURE_' + Date.now())
    rec.set('spent_cash', 2500000)
    rec.set('spend_cap_used', 2500000)
    rec.set('released_cash', 0)
    rec.set('released_cap', 0)
    rec.set('progress_pct', 50)
    rec.set('state_history', [])
    rec.set('rd_engine', 'v2')
    rec.set('result_detail', {
      v2_engine: { config_version: 1, tier: 'T2', strategy: 'EQUILIBRADA', family: 'suspensao' },
      qa_fixture: true,
    })
    $app.save(rec)
    criados.projects.push(rec.id)
  } catch (e) {
    return c.json(500, { ok: false, error: 'project: ' + String(e) })
  }

  return c.json(200, {
    ok: true,
    mode: 'seed',
    career: nomeCarreira,
    specs_created: criados.specs.length,
    projects_created: criados.projects.length,
  })
})
