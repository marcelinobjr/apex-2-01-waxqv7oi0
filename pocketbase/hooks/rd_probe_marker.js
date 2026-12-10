/// <reference path="../pb_data/types.d.ts" />

/**
 * RD-QA — sondagem do marcador de fixture (somente leitura após gravar 1).
 *
 * POST /backend/v1/qa/rd-probe-marker
 *
 * Por que existe: a guarda ESPEC-GUARD-02 recusou dizendo
 * `ambienteOk=true marcadoComoFixture=false`, mesmo a suíte gravando
 * `origin_history = [{kind:'QA_FIXTURE'}]`. É preciso descobrir se a gravação
 * do campo funciona, se ele volta de outro tipo, ou se a leitura no hook vê
 * outra coisa. Esta rota grava UM registro de fixture e o relê, devolvendo o
 * valor bruto e o tipo.
 */
routerAdd('POST', '/backend/v1/qa/rd-probe-marker', (c) => {
  const qaEsperado = String(
    $os.getenv('QA_SELFTEST_TOKEN') || $os.getenv('QA_BOOTSTRAP_TOKEN') || '',
  ).trim()
  const qaRecebido = String(c.request.header.get('x-apex-qa-token') || '').trim()
  if (!qaEsperado || !qaRecebido || qaEsperado !== qaRecebido) {
    return c.json(403, { error: 'forbidden', envPresent: qaEsperado.length > 0 })
  }

  const criados = []
  try {
    // carreira e usuário mínimos de fixture
    const uc = $app.findCollectionByNameOrId('users')
    const u = new Record(uc)
    const sufixo = Date.now().toString(36)
    u.setEmail('qa_probe_' + sufixo + '@apex-test.invalid')
    u.setPassword('QaProbe!' + sufixo)
    u.setVerified(true)
    u.set('name', 'QA-PROBE')
    u.set('role', 'PLAYER')
    $app.save(u)
    criados.push(['users', u.id])

    const cc = $app.findCollectionByNameOrId('careers')
    const car = new Record(cc)
    car.set('user_id', u.id)
    car.set('name', 'QA_PROBE_Career')
    car.set('initial_year', 2026)
    car.set('current_year', 2026)
    car.set('universe_type', 'REAL')
    car.set('manager_archetype_id', 'balanced')
    car.set('managed_team_id', 'team_probe')
    car.set('managed_team_power_factor', 100)
    car.set('master_seed', 'qa_probe_' + sufixo)
    car.set('rules_frozen', { qa_dev_env: true })
    $app.save(car)
    criados.push(['careers', car.id])

    const col = $app.findCollectionByNameOrId('component_specifications')
    const rec = new Record(col)
    rec.set('career_id', car.id)
    rec.set('user_id', u.id)
    rec.set('team_id', 'team_probe')
    rec.set('season_year', 2026)
    rec.set('specification_id', 'SPEC-PROBE-MARKER-V1')
    rec.set('component_type', 'floor')
    rec.set('component_label', 'floor')
    rec.set('version_number', 1)
    rec.set('version_label', 'V1')
    rec.set('target_attributes', [])
    rec.set('technical_result', { outcome: 'NORMAL' })
    rec.set('release_state', 'LIBERADA')
    rec.set('unit_fabrication_cost', 300000)
    rec.set('origin_history', [{ kind: 'QA_FIXTURE', description: 'sonda' }])
    $app.save(rec)
    criados.push(['component_specifications', rec.id])

    // relê do banco
    const relido = $app.findRecordById('component_specifications', rec.id)
    let bruto = null
    let tipo = 'null'
    let texto = ''
    try {
      bruto = relido.get('origin_history')
      tipo = typeof bruto
      texto = JSON.stringify(bruto)
    } catch (e) {
      texto = 'ERRO: ' + String(e)
    }

    return c.json(200, {
      ok: true,
      id: rec.id,
      origin_history_tipo: tipo,
      origin_history_json: texto,
      contem_marcador: texto.indexOf('QA_FIXTURE') >= 0,
      // o mesmo teste que a guarda faz
      guarda_veria: texto.indexOf('QA_FIXTURE') >= 0,
    })
  } catch (e) {
    return c.json(500, { ok: false, error: String(e) })
  } finally {
    // limpa o que criou (a spec não sai: guarda). Remove carreira e usuário.
    for (let i = criados.length - 1; i >= 0; i--) {
      try {
        $app.delete($app.findRecordById(criados[i][0], criados[i][1]))
      } catch (_) {}
    }
  }
})
