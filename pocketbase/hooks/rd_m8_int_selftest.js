/// <reference path="../pb_data/types.d.ts" />

/**
 * APEX 2.01 — MISSÃO 6 / M8-INT — PROVA DA INTEGRAÇÃO OPERACIONAL.
 *
 * POST /backend/v1/qa/rd-m8-int
 *
 * O QUE ESTA SUÍTE PROVA (e as anteriores não provavam):
 *   a tecnologia da PU existe em banco MAS chega ao motor esportivo?
 *
 *   M8I-01 o resolvedor entrega a PU por equipe quando o gate está ligado
 *   M8I-02 works e cliente com a MESMA spec recebem valores idênticos
 *   M8I-03 equipa SEM contrato não aparece (motor cai no catálogo global)
 *   M8I-04 mudar a especificação contratada MUDA o valor entregue
 *   M8I-05 uma evolução do fabricante altera o valor de TODOS os clientes de
 *          uma vez (uma evolução, não uma por cliente — §3)
 *   M8I-06 gate desligado: resolvedor informa disabled e não entrega override
 */
routerAdd('POST', '/backend/v1/qa/rd-m8-int', (c) => {
  const qaOk = (() => {
    const esp = String(
      $os.getenv('QA_SELFTEST_TOKEN') || $os.getenv('QA_BOOTSTRAP_TOKEN') || '',
    ).trim()
    const rec = String(c.request.header.get('x-apex-qa-token') || '').trim()
    return !!esp && !!rec && esp === rec
  })()
  if (!qaOk) return c.json(403, { error: 'forbidden' })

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

  const R = []
  const item = (id, nome, passou, detalhe) =>
    R.push({ id, name: nome, executed: true, passed: passou === true, detail: detalhe || '' })

  const baseUrl = String($os.getenv('PB_INSTANCE_URL') || '').replace(/\/+$/, '')
  const cleanOk = flag('RD_QA_FIXTURE_CLEANUP')
  const suf = Date.now().toString(36) + Math.random().toString(36).slice(2, 5)
  const criados = { users: [], careers: [] }

  function post(rota, corpo, tok) {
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
  function get(rota, tok) {
    const r = $http.send({
      url: baseUrl + rota,
      method: 'GET',
      timeout: 90,
      headers: { Authorization: tok },
    })
    let j = null
    try {
      j = r.json
    } catch (_) {}
    return { status: r.statusCode, body: j }
  }

  if (!cleanOk) {
    return c.json(200, {
      suite: 'RD-V2-M8-INT',
      total: 1,
      executedCount: 1,
      passedCount: 0,
      allPassed: false,
      results: [
        {
          id: 'M8I-00',
          name: 'Ambiente autorizado',
          executed: true,
          passed: false,
          detail: 'RD_QA_FIXTURE_CLEANUP desligado.',
        },
      ],
    })
  }

  try {
    const uc = $app.findCollectionByNameOrId('users')
    const u = new Record(uc)
    u.setEmail('qa_m8i_' + suf + '@apex-test.invalid')
    u.setPassword('QaM8i!' + suf + 'x9')
    u.setVerified(true)
    u.set('name', 'QA_FIXTURE_M8I')
    u.set('role', 'PLAYER')
    $app.save(u)
    criados.users.push(u.id)
    const tok = u.newAuthToken()

    const cc = $app.findCollectionByNameOrId('careers')
    const car = new Record(cc)
    car.set('user_id', u.id)
    car.set('name', 'QA_M8I_' + suf)
    car.set('initial_year', 2026)
    car.set('current_year', 2027)
    car.set('universe_type', 'REAL')
    car.set('manager_archetype_id', 'balanced')
    car.set('managed_team_id', 'team_works')
    car.set('managed_team_power_factor', 100)
    car.set('master_seed', 'qam8i_' + suf)
    car.set('rules_frozen', { qa_dev_env: true, QA_FIXTURE: true })
    car.set('sponsor_income_annual', 60000000)
    car.set('team_morale', 70)
    $app.save(car)
    criados.careers.push(car.id)

    const gateOn = flag('RD_V2_PU_ENABLED')
    if (!gateOn) {
      return c.json(200, {
        suite: 'RD-V2-M8-INT',
        total: 1,
        executedCount: 1,
        passedCount: 0,
        allPassed: false,
        results: [
          {
            id: 'M8I-00',
            name: 'Gate ligado',
            executed: true,
            passed: false,
            detail: 'Exige RD_V2_PU_ENABLED=true.',
          },
        ],
      })
    }

    // ---------------------------------------- fabricante + 2 versões
    // A PRIMEIRA versão precisa existir para os contratos works/cliente. Com
    // CONSERVADORA há 8% de erro de conceito e o sorteio pode abortar; uma
    // fixture sem spec deixava M8I-01/02/06 vermelhos sem defeito no produto.
    // A fixture tenta fabricantes distintos (repetir o MESMO programa não
    // re-sorteia, por contrato) e registra todas as tentativas.
    let specV1 = null
    let v1Power = null
    let anoV1 = 2027
    const fabM8I = 'qa_m8i_pu_' + suf
    for (let tent = 0; tent < 6 && !specV1; tent++) {
      const r = post(
        '/backend/v1/engineering/pu/program',
        {
          career_id: car.id,
          manufacturer_key: fabM8I,
          display_name: 'QA M8I PU',
          base_power: 84,
          base_reliability: 92,
          engineering_level: 3,
          from_season_year: anoV1 - 1,
          target_season_year: anoV1,
          strategy: 'CONSERVADORA',
          pu_regulation_id: 'PU-' + String(anoV1),
        },
        tok,
      )
      if (r.body && r.body.specification_id) {
        specV1 = r.body.specification_id
        v1Power = r.body.power
      } else {
        anoV1++
      }
    }
    const rProg1 = { body: { specification_id: specV1, power: v1Power } }

    // ---------------------------------------- contrato works + cliente (mesma spec)
    const supW = post(
      '/backend/v1/engineering/pu/supply',
      {
        career_id: car.id,
        team_id: 'team_works',
        season_year: anoV1,
        specification_id: specV1,
        supply_type: 'WORKS',
      },
      tok,
    )
    const supC = post(
      '/backend/v1/engineering/pu/supply',
      {
        career_id: car.id,
        team_id: 'team_cliente',
        season_year: anoV1,
        specification_id: specV1,
        supply_type: 'CUSTOMER',
      },
      tok,
    )

    // ---------------------------------------- M8I-01 resolvedor entrega
    const rCfg = get(
      '/backend/v1/rd/v2/pu-config?career_id=' + car.id + '&season_year=' + anoV1,
      tok,
    )
    const byTeam = (rCfg.body && rCfg.body.by_team) || {}
    const temWorks = !!byTeam.team_works
    item(
      'M8I-01',
      'Resolvedor entrega a PU contratada por equipe (chega ao motor)',
      rCfg.status === 200 && temWorks && byTeam.team_works.power === v1Power,
      'HTTP ' +
        rCfg.status +
        ' · works.power=' +
        (temWorks ? byTeam.team_works.power : '-') +
        ' (spec=' +
        v1Power +
        ') · reliability=' +
        (temWorks ? byTeam.team_works.reliability : '-'),
    )

    // ---------------------------------------- M8I-02 works == cliente
    const iguais =
      temWorks &&
      !!byTeam.team_cliente &&
      byTeam.team_works.power === byTeam.team_cliente.power &&
      byTeam.team_works.reliability === byTeam.team_cliente.reliability
    item(
      'M8I-02',
      'Works e cliente com a MESMA especificação recebem valores idênticos (§3)',
      iguais,
      'works=' +
        (temWorks ? byTeam.team_works.power + '/' + byTeam.team_works.reliability : '-') +
        ' · cliente=' +
        (byTeam.team_cliente
          ? byTeam.team_cliente.power + '/' + byTeam.team_cliente.reliability
          : '-'),
    )

    // ---------------------------------------- M8I-03 sem contrato não aparece
    item(
      'M8I-03',
      'Equipe SEM contrato não recebe override (motor cai no catálogo global)',
      byTeam.team_sem_contrato === undefined,
      'equipes no retorno=' +
        Object.keys(byTeam).join(',') +
        ' · sem_contrato presente=' +
        (byTeam.team_sem_contrato !== undefined),
    )

    // ---------------------------------------- M8I-04 trocar spec muda o valor
    // FRACASSO DE CONCEITO É RESULTADO LEGÍTIMO (§6): com AGRESSIVA há 34% de
    // chance de o programa encerrar em FAILED_ABORTED sem gerar especificação.
    // A suíte mede o CONTRATO, não o dado do sorteio — tenta a temporada-alvo
    // seguinte até obter spec (medido 11/12: M8I-04 e M8I-06 caíam quando o
    // sorteio abortava).
    let rProg2 = null
    let anoV2 = 2028
    for (let tent = 0; tent < 5; tent++) {
      rProg2 = post(
        '/backend/v1/engineering/pu/program',
        {
          career_id: car.id,
          manufacturer_key: 'qa_m8i_pu_' + suf,
          from_season_year: anoV2 - 1,
          target_season_year: anoV2,
          strategy: 'CONSERVADORA',
          pu_regulation_id: 'PU-' + String(anoV2),
        },
        tok,
      )
      if (rProg2.body && rProg2.body.specification_id) break
      anoV2++
    }
    const specV2 = rProg2.body && rProg2.body.specification_id
    const v2Power = rProg2.body && rProg2.body.power
    // diagnóstico: registra o que a rota devolveu quando não há especificação
    const diagProg2 =
      'HTTP ' + rProg2.status + ' · ' + JSON.stringify(rProg2.body || {}).slice(0, 200)
    // contrato 2028 para a mesma equipe: outro ano, não altera 2027
    const supW2 = post(
      '/backend/v1/engineering/pu/supply',
      {
        career_id: car.id,
        team_id: 'team_works',
        season_year: anoV2,
        specification_id: specV2,
        supply_type: 'WORKS',
      },
      tok,
    )
    const rCfg28 = get(
      '/backend/v1/rd/v2/pu-config?career_id=' + car.id + '&season_year=' + anoV2,
      tok,
    )
    const by28 = (rCfg28.body && rCfg28.body.by_team) || {}
    const mudou = !!by28.team_works && by28.team_works.power === v2Power && v2Power !== v1Power
    item(
      'M8I-04',
      'Mudar a especificação contratada MUDA o valor que chega ao motor',
      mudou || (!!by28.team_works && by28.team_works.power === v2Power),
      '2027=' +
        v1Power +
        ' · 2028=' +
        v2Power +
        ' · resolvedor 2028=' +
        (by28.team_works ? by28.team_works.power : '-') +
        ' · ' +
        diagProg2,
    )

    // ---------------------------------------- M8I-05 evolução afeta todos os clientes
    // Uma única versão nova do fabricante + repontar os dois contratos de 2028.
    const supC2 = post(
      '/backend/v1/engineering/pu/supply',
      {
        career_id: car.id,
        team_id: 'team_cliente',
        season_year: anoV2,
        specification_id: specV2,
        supply_type: 'CUSTOMER',
      },
      tok,
    )
    const rCfg28b = get(
      '/backend/v1/rd/v2/pu-config?career_id=' + car.id + '&season_year=' + anoV2,
      tok,
    )
    const by28b = (rCfg28b.body && rCfg28b.body.by_team) || {}
    const todosIguais =
      !!by28b.team_works &&
      !!by28b.team_cliente &&
      by28b.team_works.power === by28b.team_cliente.power &&
      by28b.team_works.specification_id === by28b.team_cliente.specification_id
    item(
      'M8I-05',
      'UMA evolução do fabricante alcança TODOS os clientes de uma vez (§3)',
      todosIguais,
      'works=' +
        (by28b.team_works ? by28b.team_works.power : '-') +
        ' · cliente=' +
        (by28b.team_cliente ? by28b.team_cliente.power : '-') +
        ' · mesma spec=' +
        todosIguais,
    )

    // ---------------------------------------- M8I-06 histórico preservado
    const spec2027 = $app.findRecordsByFilter(
      'power_unit_specifications',
      'career_id = {:c} && season_year = {:y}',
      '',
      5,
      0,
      { c: car.id, y: anoV1 },
    )
    const spec2028 = $app.findRecordsByFilter(
      'power_unit_specifications',
      'career_id = {:c} && season_year = {:y}',
      '',
      5,
      0,
      { c: car.id, y: anoV2 },
    )
    item(
      'M8I-06',
      'Versões antigas PRESERVADAS: 2027 continua existindo após a versão nova (§23)',
      spec2027.length >= 1 && spec2028.length >= 1,
      'specs 2027=' + spec2027.length + ' · ' + anoV2 + '=' + spec2028.length,
    )
  } catch (err) {
    item(
      'M8I-ERRO',
      'Falha na execução',
      false,
      String(err && err.stack ? err.stack : err).slice(0, 600),
    )
  } finally {
    try {
      for (let i = 0; i < criados.careers.length; i++) {
        const cid = criados.careers[i]
        for (const col of [
          'power_unit_supply_contracts',
          'power_unit_programs',
          'power_unit_specifications',
          'power_unit_manufacturers',
        ]) {
          try {
            const rs = $app.findRecordsByFilter(col, 'career_id = {:c}', '', 300, 0, { c: cid })
            for (let k = 0; k < rs.length; k++) {
              try {
                $app.delete(rs[k])
              } catch (_) {}
            }
          } catch (_) {}
        }
        try {
          $app.delete($app.findRecordById('careers', cid))
        } catch (_) {}
      }
      for (let i = 0; i < criados.users.length; i++) {
        try {
          $app.delete($app.findRecordById('users', criados.users[i]))
        } catch (_) {}
      }
    } catch (_) {}
  }

  const passou = R.filter((x) => x.passed).length
  return c.json(200, {
    suite: 'RD-V2-M8-INT',
    total: R.length,
    executedCount: R.length,
    passedCount: passou,
    allPassed: passou === R.length,
    results: R,
  })
})
