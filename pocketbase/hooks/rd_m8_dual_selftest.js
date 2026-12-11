/// <reference path="../pb_data/types.d.ts" />

/**
 * APEX 2.01 — MISSÃO 6 / M8-DUAL — OS DOIS CAMINHOS DO DESENVOLVIMENTO DE PU.
 *
 * POST /backend/v1/qa/rd-m8-dual
 *
 * POR QUE ESTA SUÍTE EXISTE
 * A suíte M8 provava os invariantes com retry: quando o sorteio dava erro de
 * conceito ela tentava a temporada seguinte para conseguir uma especificação.
 * Isso é legítimo para medir o CONTRATO, mas deixava o ramo de ABORTO sem
 * asserção própria — que é justamente o §6. Esta suíte exercita os dois ramos
 * SEPARADAMENTE e registra TODAS as tentativas, inclusive as abortadas.
 *
 * M8D-01 CAMINHO DE SUCESSO — spec gerada e vinculada corretamente
 * M8D-02 CAMINHO DE SUCESSO — repetir a mesma chamada NÃO re-sorteia
 * M8D-03 CAMINHO DE ABORTO — programa termina FAILED_ABORTED
 * M8D-04 CAMINHO DE ABORTO — NENHUMA especificação indevida é criada
 * M8D-05 CAMINHO DE ABORTO — resultado persistido (não some ao ler de novo)
 * M8D-06 CAMINHO DE ABORTO — repetir não concede novo sorteio
 * M8D-07 REGISTRO DE TENTATIVAS — toda tentativa fica no resultado
 *
 * NÃO altera probabilidade nenhuma do produto: usa as estratégias existentes.
 */
routerAdd('POST', '/backend/v1/qa/rd-m8-dual', (c) => {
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

  const R = []
  const item = (id, nome, passou, detalhe) =>
    R.push({ id, name: nome, executed: true, passed: passou === true, detail: detalhe || '' })

  const baseUrl = String($os.getenv('PB_INSTANCE_URL') || '').replace(/\/+$/, '')
  const suf = Date.now().toString(36) + Math.random().toString(36).slice(2, 5)
  const criados = { users: [], careers: [] }
  const tentativas = []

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

  if (!flag('RD_QA_FIXTURE_CLEANUP')) {
    return c.json(200, {
      suite: 'RD-V2-M8-DUAL',
      total: 1,
      executedCount: 1,
      passedCount: 0,
      results: [
        {
          id: 'M8D-00',
          name: 'Ambiente autorizado',
          executed: true,
          passed: false,
          detail: 'RD_QA_FIXTURE_CLEANUP desligado.',
        },
      ],
    })
  }
  if (!flag('RD_V2_PU_ENABLED')) {
    return c.json(200, {
      suite: 'RD-V2-M8-DUAL',
      total: 1,
      executedCount: 1,
      passedCount: 0,
      results: [
        {
          id: 'M8D-00',
          name: 'Gate ligado',
          executed: true,
          passed: false,
          detail: 'Exige RD_V2_PU_ENABLED=true.',
        },
      ],
    })
  }

  try {
    const uc = $app.findCollectionByNameOrId('users')
    const u = new Record(uc)
    u.setEmail('qa_m8d_' + suf + '@apex-test.invalid')
    u.setPassword('QaM8d!' + suf + 'x9')
    u.setVerified(true)
    u.set('name', 'QA_FIXTURE_M8D')
    u.set('role', 'PLAYER')
    $app.save(u)
    criados.users.push(u.id)
    const tok = u.newAuthToken()

    const cc = $app.findCollectionByNameOrId('careers')
    const car = new Record(cc)
    car.set('user_id', u.id)
    car.set('name', 'QA_M8D_' + suf)
    car.set('initial_year', 2026)
    car.set('current_year', 2026)
    car.set('universe_type', 'REAL')
    car.set('manager_archetype_id', 'balanced')
    car.set('managed_team_id', 'team_qa_m8d')
    car.set('managed_team_power_factor', 100)
    car.set('master_seed', 'qam8d_' + suf)
    car.set('rules_frozen', { qa_dev_env: true, QA_FIXTURE: true })
    car.set('sponsor_income_annual', 60000000)
    car.set('team_morale', 70)
    $app.save(car)
    criados.careers.push(car.id)

    function specsDoFabricante(chave) {
      try {
        return $app.findRecordsByFilter(
          'power_unit_specifications',
          'career_id = {:c} && manufacturer_key = {:k}',
          '',
          100,
          0,
          { c: car.id, k: chave },
        )
      } catch (_) {
        return []
      }
    }
    function programaDa(chave) {
      try {
        const rs = $app.findRecordsByFilter(
          'power_unit_programs',
          'career_id = {:c} && manufacturer_key = {:k}',
          '',
          1,
          0,
          { c: car.id, k: chave },
        )
        return rs.length > 0 ? rs[0] : null
      } catch (_) {
        return null
      }
    }

    // ══════════════════════════════ CAMINHO DE SUCESSO ═══════════════════════
    // CONSERVADORA tem 8% de erro: a chance de achar sucesso em poucas
    // temporadas é alta. Cada tentativa é REGISTRADA, com o motivo.
    const chaveOk = 'qa_m8d_ok_' + suf
    let rOk = null
    let anoOk = 2027
    for (let t = 0; t < 6; t++) {
      const r = post(
        '/backend/v1/engineering/pu/program',
        {
          career_id: car.id,
          manufacturer_key: chaveOk,
          display_name: 'QA M8D OK',
          base_power: 84,
          base_reliability: 92,
          engineering_level: 3,
          from_season_year: anoOk - 1,
          target_season_year: anoOk,
          strategy: 'CONSERVADORA',
          pu_regulation_id: 'PU-REG-' + String(anoOk),
        },
        tok,
      )
      const abortou = !!(
        r.body &&
        (r.body.status === 'FAILED_ABORTED' || (r.body.outcome && r.body.outcome.erro_conceito))
      )
      const temSpec = !!(r.body && r.body.specification_id)
      tentativas.push({
        caminho: 'sucesso',
        tentativa: t + 1,
        temporada_alvo: anoOk,
        status: r.status,
        resultado: abortou ? 'FAILED_ABORTED' : temSpec ? 'SPEC_GERADA' : 'OUTRO',
        spec: temSpec ? r.body.specification_id : null,
        seed: r.body && r.body.outcome ? r.body.outcome.seed || null : null,
      })
      if (temSpec) {
        rOk = r
        break
      }
      anoOk++
    }
    const specOk = rOk && rOk.body ? rOk.body.specification_id : null
    const specRecord =
      specOk &&
      (() => {
        try {
          return $app.findRecordById('power_unit_specifications', specOk)
        } catch (_) {
          return null
        }
      })()
    const vinculoOk =
      !!specRecord &&
      specRecord.getString('career_id') === car.id &&
      specRecord.getString('manufacturer_key') === chaveOk &&
      Math.floor(Number(specRecord.get('season_year'))) === anoOk &&
      rOk.body.specification_id === specRecord.id
    item(
      'M8D-01',
      'SUCESSO: especificação gerada e vinculada a carreira, fabricante e temporada corretos',
      !!specOk && vinculoOk,
      specOk
        ? 'spec=' +
            specOk +
            ' · career ok=' +
            (specRecord.getString('career_id') === car.id) +
            ' · fabricante=' +
            specRecord.getString('manufacturer_key') +
            ' · season_year=' +
            Math.floor(Number(specRecord.get('season_year'))) +
            ' · power=' +
            (rOk.body.power !== undefined ? rOk.body.power : '-')
        : 'nenhuma especificação obtida em 6 tentativas (ver tentativas)',
    )

    // M8D-02 idempotência do sucesso: repetir a MESMA chamada
    let idemOk = false
    let detalheIdem = 'sem spec para repetir'
    if (specOk) {
      const rep = post(
        '/backend/v1/engineering/pu/program',
        {
          career_id: car.id,
          manufacturer_key: chaveOk,
          from_season_year: anoOk - 1,
          target_season_year: anoOk,
          strategy: 'CONSERVADORA',
        },
        tok,
      )
      const specsDepois = specsDoFabricante(chaveOk).length
      // OBSERVAÇÃO DE CONTRATO (medida 11/12): a resposta de SUCESSO novo devolve
      // `specification_id`, mas a resposta IDEMPOTENTE devolve o mesmo dado como
      // `result_specification_id`. Os dois são o mesmo registro; a asserção
      // aceita qualquer um dos dois e compara com o id já gravado.
      const idDevolvido = rep.body.specification_id || rep.body.result_specification_id || null
      idemOk =
        rep.status === 200 &&
        !!rep.body &&
        rep.body.idempotent === true &&
        idDevolvido === specOk &&
        specsDepois === 1
      detalheIdem =
        'HTTP ' +
        rep.status +
        ' · idempotent=' +
        (rep.body ? rep.body.idempotent : '?') +
        ' · spec devolvida=' +
        String(idDevolvido) +
        ' · igual à gravada=' +
        (idDevolvido === specOk) +
        ' · specs no fabricante=' +
        specsDepois
    }
    item(
      'M8D-02',
      'SUCESSO: repetir a mesma chamada NÃO re-sorteia nem duplica a especificação',
      idemOk,
      detalheIdem,
    )

    // ══════════════════════════════ CAMINHO DE ABORTO ════════════════════════
    // AGRESSIVA tem 34% de erro de conceito. Cada tentativa é registrada; o
    // ramo de aborto só é aceito se cumprir TODAS as asserções dele.
    // DEFEITO DE ASSERÇÃO CORRIGIDO (medido 11/12): a primeira versão insistia no
    // MESMO fabricante e avançava a temporada. Quando a tentativa anterior dava
    // SUCESSO, criava uma spec do mesmo fabricante — e o exame do aborto lia
    // "specs=1" e "status=COMPLETED" de OUTRO programa (3/7 intermitente sem
    // defeito real no produto). Agora cada tentativa usa um fabricante NOVO e
    // ISOLADO, na mesma temporada: assim as asserções do aborto falam só dele.
    let chaveAb = null
    let rAb = null
    let anoAb = 2027
    let tentativasAborto = 0
    for (let t = 0; t < 12; t++) {
      const chaveT = 'qa_m8d_ab_' + suf + '_t' + String(t + 1)
      const r = post(
        '/backend/v1/engineering/pu/program',
        {
          career_id: car.id,
          manufacturer_key: chaveT,
          display_name: 'QA M8D AB ' + String(t + 1),
          base_power: 84,
          base_reliability: 92,
          engineering_level: 3,
          from_season_year: anoAb - 1,
          target_season_year: anoAb,
          strategy: 'AGRESSIVA',
          pu_regulation_id: 'PU-REG-' + String(anoAb),
        },
        tok,
      )
      tentativasAborto++
      const abortou = !!(
        r.body &&
        (r.body.status === 'FAILED_ABORTED' || (r.body.outcome && r.body.outcome.erro_conceito))
      )
      const temSpec = !!(r.body && r.body.specification_id)
      tentativas.push({
        caminho: 'aborto',
        tentativa: t + 1,
        fabricante: chaveT,
        temporada_alvo: anoAb,
        status: r.status,
        resultado: abortou ? 'FAILED_ABORTED' : temSpec ? 'SPEC_GERADA' : 'OUTRO',
        spec: temSpec ? r.body.specification_id : null,
        seed: r.body && r.body.outcome ? r.body.outcome.seed || null : null,
        delta_potencia: r.body && r.body.outcome ? r.body.outcome.delta_potencia : null,
        erro_conceito: r.body && r.body.outcome ? r.body.outcome.erro_conceito : null,
      })
      if (abortou && !temSpec) {
        rAb = r
        chaveAb = chaveT
        break
      }
      anoAb++
    }

    // M8D-03 o programa termina em FAILED_ABORTED
    const progAb = programaDa(chaveAb)
    item(
      'M8D-03',
      'ABORTO: o programa termina registrado como FAILED_ABORTED',
      !!rAb && !!progAb && String(progAb.getString('status')) === 'FAILED_ABORTED',
      rAb
        ? 'status da rota=' +
            String(rAb.body.status) +
            ' · status persistido=' +
            (progAb ? String(progAb.getString('status')) : 'sem registro')
        : 'nenhum aborto em ' + tentativasAborto + ' tentativas (ver tentativas)',
    )

    // M8D-04 nenhuma especificação indevida
    const specsAb = specsDoFabricante(chaveAb)
    const specAbIndevida = progAb ? String(progAb.getString('result_specification_id') || '') : ''
    item(
      'M8D-04',
      'ABORTO: NENHUMA especificação indevida é criada nem vinculada ao programa',
      specsAb.length === 0 && specAbIndevida === '',
      'specs do fabricante=' +
        specsAb.length +
        ' · result_specification_id="' +
        specAbIndevida +
        '"' +
        (rAb ? '' : ' · (sem aborto observado nesta amostra)'),
    )

    // M8D-05 resultado persistido (relido do banco)
    const outAb = (() => {
      if (!progAb) return null
      const bruto = progAb.get('outcome')
      if (bruto === null || bruto === undefined) return null
      if (typeof bruto === 'string') {
        try {
          return JSON.parse(bruto)
        } catch (_) {
          return null
        }
      }
      if (Array.isArray(bruto) && bruto.length > 0) {
        let txt = ''
        for (let i = 0; i < bruto.length; i++) txt += String.fromCharCode(Number(bruto[i]))
        try {
          return JSON.parse(txt)
        } catch (_) {
          return null
        }
      }
      return bruto
    })()
    item(
      'M8D-05',
      'ABORTO: o resultado fica PERSISTIDO no programa (não some ao reler do banco)',
      !!outAb && outAb.erro_conceito === true,
      outAb
        ? 'erro_conceito=' +
            outAb.erro_conceito +
            ' · delta_potencia=' +
            outAb.delta_potencia +
            ' · seed=' +
            String(outAb.seed || '').slice(0, 40)
        : 'sem outcome persistido',
    )

    // M8D-06 repetir não concede novo sorteio
    let abortoIdem = false
    let detalheAbIdem = 'sem aborto para repetir'
    if (rAb && progAb) {
      const rep = post(
        '/backend/v1/engineering/pu/program',
        {
          career_id: car.id,
          manufacturer_key: chaveAb,
          from_season_year: anoAb - 1,
          target_season_year: anoAb,
          strategy: 'AGRESSIVA',
        },
        tok,
      )
      const aindaAbortado =
        String(programaDa(chaveAb).getString('status')) === 'FAILED_ABORTED' &&
        specsDoFabricante(chaveAb).length === 0
      abortoIdem = rep.status === 200 && !!rep.body && rep.body.idempotent === true && aindaAbortado
      detalheAbIdem =
        'HTTP ' +
        rep.status +
        ' · idempotent=' +
        (rep.body ? rep.body.idempotent : '?') +
        ' · segue abortado=' +
        aindaAbortado +
        ' · specs=' +
        specsDoFabricante(chaveAb).length
    }
    item(
      'M8D-06',
      'ABORTO: repetir a chamada NÃO sorteia de novo (resultado persistido é respeitado)',
      abortoIdem,
      detalheAbIdem,
    )

    // M8D-07 registro de tentativas
    const comAborto = tentativas.filter((t) => t.resultado === 'FAILED_ABORTED').length
    const comSpec = tentativas.filter((t) => t.resultado === 'SPEC_GERADA').length
    item(
      'M8D-07',
      'REGISTRO: toda tentativa (inclusive as abortadas) fica registrada no resultado',
      tentativas.length > 0 && comAborto + comSpec === tentativas.length,
      'tentativas=' + tentativas.length + ' · abortadas=' + comAborto + ' · com spec=' + comSpec,
    )
  } catch (err) {
    item(
      'M8D-ERRO',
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
    suite: 'RD-V2-M8-DUAL',
    total: R.length,
    executedCount: R.length,
    passedCount: passou,
    allPassed: passou === R.length,
    tentativas: tentativas,
    results: R,
  })
})
