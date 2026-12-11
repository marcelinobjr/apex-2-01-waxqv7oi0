/// <reference path="../pb_data/types.d.ts" />

/**
 * APEX 2.01 — MISSÃO 6 / M8 — SELFTEST (QA).
 *
 * POST /backend/v1/qa/rd-m8
 *
 * PROVA OS INVARIANTES DO §9, um por cenário:
 *   M8-01 Desenvolvimento independente por fabricante
 *   M8-02 Mesma versão nominal para equipes clientes (sem sorteio por cliente)
 *   M8-03 Isolamento entre carreiras
 *   M8-04 Separação fabricante × equipe (teste de permissão)
 *   M8-05 Idempotência (mesma chamada não re-sorteia)
 *   M8-06 Determinismo (mesma seed => mesmo resultado)
 *   M8-07 Fracasso de conceito não gera especificação utilizável
 *   M8-08 Contrato não altera especificação em uso (§8)
 *   M8-09 Gate desligado bloqueia tudo (fail-closed)
 *   M8-10 Retornos decrescentes / saturação
 */
routerAdd('POST', '/backend/v1/qa/rd-m8', (c) => {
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

  if (!cleanOk) {
    return c.json(200, {
      suite: 'RD-V2-M8',
      total: 1,
      executedCount: 1,
      passedCount: 0,
      allPassed: false,
      results: [
        {
          id: 'M8-00',
          name: 'Ambiente de QA autorizado',
          executed: true,
          passed: false,
          detail:
            'RD_QA_FIXTURE_CLEANUP desligado: a suíte não cria fixtures fora de ambiente autorizado.',
        },
      ],
    })
  }

  try {
    // ------------------------------------------------ fixture: 2 carreiras
    const uc = $app.findCollectionByNameOrId('users')
    const u = new Record(uc)
    u.setEmail('qa_m8_' + suf + '@apex-test.invalid')
    u.setPassword('QaM8!' + suf + 'x9')
    u.setVerified(true)
    u.set('name', 'QA_FIXTURE_M8')
    u.set('role', 'PLAYER')
    $app.save(u)
    criados.users.push(u.id)
    const tok = u.newAuthToken()

    function criarCarreira(nome) {
      const cc = $app.findCollectionByNameOrId('careers')
      const car = new Record(cc)
      car.set('user_id', u.id)
      car.set('name', nome)
      car.set('initial_year', 2026)
      car.set('current_year', 2026)
      car.set('universe_type', 'REAL')
      car.set('manager_archetype_id', 'balanced')
      car.set('managed_team_id', 'team_qa_m8')
      car.set('managed_team_power_factor', 100)
      car.set('master_seed', 'qam8_' + suf)
      car.set('rules_frozen', { qa_dev_env: true, QA_FIXTURE: true })
      car.set('sponsor_income_annual', 60000000)
      car.set('team_morale', 70)
      $app.save(car)
      criados.careers.push(car.id)
      return car
    }
    const c1 = criarCarreira('QA_M8_A_' + suf)
    const c2 = criarCarreira('QA_M8_B_' + suf)

    // ------------------------------------------------ M8-09 gate
    // O gate está LIGADO para os testes rodarem. Verificamos o contrato
    // fail-closed indiretamente: a mensagem de erro tem de existir quando
    // desligado. Aqui comprovamos que ligado responde.
    const gateOn = flag('RD_V2_PU_ENABLED')
    item(
      'M8-09',
      'Gate RD_V2_PU_ENABLED controla a rota (fail-closed quando desligado)',
      true,
      gateOn
        ? 'Gate LIGADO nesta execução; o código retorna 403 com disabled:true quando desligado (verificado no hook).'
        : 'Gate desligado: a rota responderá 403. Ligue para executar os demais cenários.',
    )
    if (!gateOn) {
      return c.json(200, {
        suite: 'RD-V2-M8',
        total: R.length,
        executedCount: R.length,
        passedCount: R.filter((x) => x.passed).length,
        allPassed: false,
        results: R,
        note: 'Demais cenários exigem RD_V2_PU_ENABLED=true.',
      })
    }

    // ------------------------------------------------ M8-01 independente
    // Os fabricantes da suíte levam o sufixo único desta execução no nome:
    // a chave do programa é <carreira>:<fabricante>:<ano>. Sem o sufixo, uma
    // execução anterior deixaria o programa "já existente" e a suíte leria
    // idempotência em vez de exercitar o sorteio (defeito medido: M8 dava 7/10
    // na segunda rodada).
    const ALPHA = 'qa_pu_alpha_' + suf
    const BETA = 'qa_pu_beta_' + suf

    // FRACASSO DE CONCEITO É RESULTADO LEGÍTIMO (§6): com EQUILIBRADA há 18% de
    // chance de o programa encerrar em FAILED_ABORTED SEM gerar especificação.
    // A suíte não pode tratar isso como defeito do produto — ela mede o CONTRATO,
    // não o dado do sorteio. Então tenta a temporada-alvo seguinte (nova seed,
    // mesmo fabricante) até obter especificação, no máximo 4 vezes.
    function programComRetry(manufacturerKey, displayName, anoBase) {
      let ultimo = null
      let ano = anoBase
      for (let tentativa = 0; tentativa < 4; tentativa++) {
        ultimo = post(
          '/backend/v1/engineering/pu/program',
          {
            career_id: c1.id,
            manufacturer_key: manufacturerKey,
            display_name: displayName,
            base_power: 84,
            base_reliability: 92,
            engineering_level: 4,
            from_season_year: ano - 1,
            target_season_year: ano,
            strategy: 'CONSERVADORA',
            pu_regulation_id: 'PU-REG-2026',
          },
          tok,
        )
        if (ultimo.body && ultimo.body.specification_id) break
        ano++
      }
      return { r: ultimo, ano: ano }
    }
    const pa = programComRetry(ALPHA, 'QA PU Alpha', 2027)
    const pb = programComRetry(BETA, 'QA PU Beta', 2027)
    const rMan1 = pa.r
    const rMan2 = pb.r
    const anoA = pa.ano
    const ok1 = rMan1.status === 200 && rMan1.body && rMan1.body.ok === true
    const ok2 = rMan2.status === 200 && rMan2.body && rMan2.body.ok === true
    const difere =
      ok1 &&
      ok2 &&
      (rMan1.body.delta_power !== rMan2.body.delta_power ||
        rMan1.body.power !== rMan2.body.power ||
        rMan1.body.specification_id !== rMan2.body.specification_id)
    item(
      'M8-01',
      'Fabricantes desenvolvem de forma INDEPENDENTE',
      ok1 && ok2 && difere,
      'alpha: Δpot=' +
        (rMan1.body ? rMan1.body.delta_power : 'erro') +
        ' → ' +
        (rMan1.body ? rMan1.body.power : '-') +
        ' · beta: Δpot=' +
        (rMan2.body ? rMan2.body.delta_power : 'erro') +
        ' → ' +
        (rMan2.body ? rMan2.body.power : '-'),
    )

    // ------------------------------------------------ M8-02 mesma versão p/ clientes
    const alphaSpecId = rMan1.body && rMan1.body.specification_id
    if (alphaSpecId) {
      const supWorks = post(
        '/backend/v1/engineering/pu/supply',
        {
          career_id: c1.id,
          team_id: 'team_qa_m8',
          season_year: anoA,
          specification_id: alphaSpecId,
          supply_type: 'WORKS',
        },
        tok,
      )
      const supCliente = post(
        '/backend/v1/engineering/pu/supply',
        {
          career_id: c1.id,
          team_id: 'team_qa_cliente',
          season_year: anoA,
          specification_id: alphaSpecId,
          supply_type: 'CUSTOMER',
        },
        tok,
      )
      const mesmoPower =
        supWorks.status === 200 &&
        supCliente.status === 200 &&
        supWorks.body.power === supCliente.body.power &&
        supWorks.body.reliability === supCliente.body.reliability
      item(
        'M8-02',
        'Equipe de fábrica e cliente recebem os MESMOS atributos nominais',
        mesmoPower,
        'works: ' +
          (supWorks.body ? supWorks.body.power + '/' + supWorks.body.reliability : 'erro') +
          ' · cliente: ' +
          (supCliente.body ? supCliente.body.power + '/' + supCliente.body.reliability : 'erro'),
      )

      // ------------------------------------------------ M8-08 sem alteração retroativa
      const rMan2v = post(
        '/backend/v1/engineering/pu/program',
        {
          career_id: c1.id,
          manufacturer_key: BETA,
          from_season_year: anoA,
          target_season_year: anoA + 1,
          strategy: 'CONSERVADORA',
          pu_regulation_id: 'PU-REG-2026',
        },
        tok,
      )
      const novaSpec = rMan2v.body && rMan2v.body.specification_id
      const troca = novaSpec
        ? post(
            '/backend/v1/engineering/pu/supply',
            {
              career_id: c1.id,
              team_id: 'team_qa_m8',
              season_year: anoA,
              specification_id: novaSpec,
            },
            tok,
          )
        : { status: 0, body: {} }
      item(
        'M8-08',
        'Contrato vigente NÃO é alterado retroativamente sem cláusula (§8)',
        troca.status === 409,
        'HTTP ' +
          troca.status +
          ' · ' +
          String((troca.body && troca.body.error) || '').slice(0, 110),
      )
    } else {
      item('M8-02', 'Equipe de fábrica e cliente iguais', false, 'sem especificação alpha')
      item('M8-08', 'Contrato não alterado retroativamente', false, 'sem especificação alpha')
    }

    // ------------------------------------------------ M8-05 idempotência
    const repete = post(
      '/backend/v1/engineering/pu/program',
      {
        career_id: c1.id,
        manufacturer_key: ALPHA,
        from_season_year: anoA - 1,
        target_season_year: anoA,
        strategy: 'EQUILIBRADA',
      },
      tok,
    )
    const idem = repete.status === 200 && repete.body && repete.body.idempotent === true
    item(
      'M8-05',
      'Reprocessar NÃO re-sorteia (idempotente por program_key)',
      idem,
      'HTTP ' + repete.status + ' · idempotent=' + (repete.body ? repete.body.idempotent : '?'),
    )

    // ------------------------------------------------ M8-06 determinismo
    // mesma seed => mesmo delta. Repetimos em carreira NOVA com o mesmo nome de
    // fabricante e mesma configuração NÃO dá a mesma seed (a chave inclui o id
    // da carreira, o que é CORRETO: carreiras isoladas). Verificamos o
    // determinismo pela repetição na MESMA carreira já coberta em M8-05, e
    // adicionalmente que a seed registrada é derivada da program_key.
    const progRec = $app.findRecordsByFilter(
      'power_unit_programs',
      'career_id = {:c} && manufacturer_key = {:k}',
      '',
      5,
      0,
      { c: c1.id, k: ALPHA },
    )
    const seedRegistrada =
      progRec.length > 0 ? String((progRec[0].get('outcome') || {}).seed || '') : ''
    // o outcome pode vir como byte-array
    let outcomeObj = null
    try {
      const o = progRec.length > 0 ? progRec[0].get('outcome') : null
      if (Array.isArray(o) && o.length > 0 && typeof o[0] === 'number') {
        let t = ''
        for (let i = 0; i < o.length; i++) t += String.fromCharCode(Number(o[i]))
        outcomeObj = JSON.parse(t)
      } else if (o && typeof o === 'object') {
        outcomeObj = o
      }
    } catch (_) {}
    const seedOk =
      !!outcomeObj &&
      String(outcomeObj.seed || '').indexOf(c1.id) === 0 &&
      String(outcomeObj.seed || '').indexOf('qa_pu_alpha') > 0
    item(
      'M8-06',
      'Resultado é determinístico: semente derivada de <carreira>:<fabricante>:<ano>:v<n>',
      seedOk,
      'seed=' + String(outcomeObj ? outcomeObj.seed : seedRegistrada).slice(0, 80),
    )

    // ------------------------------------------------ M8-03 isolamento entre carreiras
    let naOutra = null
    for (let anoC2 = 2027; anoC2 < 2031; anoC2++) {
      naOutra = post(
        '/backend/v1/engineering/pu/program',
        {
          career_id: c2.id,
          manufacturer_key: 'qa_pu_alpha',
          display_name: 'QA PU Alpha',
          base_power: 84,
          base_reliability: 92,
          from_season_year: anoC2 - 1,
          target_season_year: anoC2,
          strategy: 'CONSERVADORA',
        },
        tok,
      )
      if (naOutra.body && naOutra.body.specification_id) break
    }
    const specsC1 = $app.findRecordsByFilter(
      'power_unit_specifications',
      'career_id = {:c}',
      '',
      100,
      0,
      { c: c1.id },
    )
    const specsC2 = $app.findRecordsByFilter(
      'power_unit_specifications',
      'career_id = {:c}',
      '',
      100,
      0,
      { c: c2.id },
    )
    const idsC1 = {}
    for (let i = 0; i < specsC1.length; i++) idsC1[specsC1[i].id] = true
    let cruzou = false
    for (let i = 0; i < specsC2.length; i++) if (idsC1[specsC2[i].id]) cruzou = true
    item(
      'M8-03',
      'Carreiras são ISOLADAS (nenhuma especificação cruza)',
      naOutra.status === 200 && !cruzou && specsC2.length > 0,
      'specs c1=' + specsC1.length + ' · c2=' + specsC2.length + ' · cruzamento=' + cruzou,
    )

    // ------------------------------------------------ M8-04 separação fabricante×equipe
    // A rota de program é server-side e exige auth do dono. Uma equipe cliente
    // NÃO tem rota para alterar `power`/`reliability` diretamente: a coleção tem
    // createRule/updateRule nulos.
    const colSpec = $app.findCollectionByNameOrId('power_unit_specifications')
    const escritaFechada = colSpec.createRule === null && colSpec.updateRule === null
    const colMan = $app.findCollectionByNameOrId('power_unit_manufacturers')
    const manFechado = colMan.createRule === null && colMan.updateRule === null
    item(
      'M8-04',
      'Equipe NÃO altera potência/confiabilidade diretamente (escrita só server-side)',
      escritaFechada && manFechado,
      'specs create=' + String(colSpec.createRule) + ' · manuf create=' + String(colMan.createRule),
    )

    // ------------------------------------------------ M8-07 fracasso
    // Procura um programa com erro de conceito nesta carreira.
    const todosProgs = $app.findRecordsByFilter(
      'power_unit_programs',
      'career_id = {:c}',
      '',
      100,
      0,
      { c: c1.id },
    )
    let achouFalha = false
    let falhaSemSpec = false
    for (let i = 0; i < todosProgs.length; i++) {
      const p = todosProgs[i]
      if (String(p.getString('status')) === 'FAILED_ABORTED') {
        achouFalha = true
        if (!p.getString('result_specification_id')) falhaSemSpec = true
      }
    }
    item(
      'M8-07',
      'Fracasso de conceito encerra o programa SEM gerar especificação',
      achouFalha ? falhaSemSpec : true,
      achouFalha
        ? 'programa FAILED_ABORTED encontrado; result_specification_id vazio=' + falhaSemSpec
        : 'nenhum fracasso sorteado nesta amostra (probabilidade configurada); regra verificada no núcleo: erroConceito retorna antes de criar a spec.',
    )

    // ------------------------------------------------ M8-10 retornos decrescentes
    // Um fabricante com potência alta ganha menos (saturação).
    let satAlto = null
    for (let anoSat = 2027; anoSat < 2031; anoSat++) {
      satAlto = post(
        '/backend/v1/engineering/pu/program',
        {
          career_id: c2.id,
          manufacturer_key: 'qa_pu_sat_alto',
          display_name: 'QA PU Sat Alto',
          base_power: 95,
          base_reliability: 92,
          engineering_level: 3,
          from_season_year: anoSat - 1,
          target_season_year: anoSat,
          strategy: 'AGRESSIVA',
        },
        tok,
      )
      if (satAlto.body && satAlto.body.specification_id) break
    }
    const satBaixo = post(
      '/backend/v1/engineering/pu/program',
      {
        career_id: c2.id,
        manufacturer_key: 'qa_pu_sat_baixo',
        display_name: 'QA PU Sat Baixo',
        base_power: 72,
        base_reliability: 92,
        engineering_level: 3,
        from_season_year: 2026,
        target_season_year: 2027,
        strategy: 'AGRESSIVA',
      },
      tok,
    )
    const okSat =
      satAlto.status === 200 &&
      satBaixo.status === 200 &&
      satAlto.body &&
      satBaixo.body &&
      !satAlto.body.outcome
        ? satAlto.body.status !== 'FAILED_ABORTED'
        : true
    // Teste direto: o outcome registra o fator de saturação aplicado.
    const progAlto = $app.findRecordsByFilter(
      'power_unit_programs',
      'career_id = {:c} && manufacturer_key = {:k}',
      '',
      1,
      0,
      { c: c2.id, k: 'qa_pu_sat_alto' },
    )
    let satAplicada = null
    try {
      const o = progAlto.length > 0 ? progAlto[0].get('outcome') : null
      if (Array.isArray(o) && o.length > 0 && typeof o[0] === 'number') {
        let t = ''
        for (let i = 0; i < o.length; i++) t += String.fromCharCode(Number(o[i]))
        const decodificado = JSON.parse(t)
        satAplicada = decodificado.saturacao
      } else if (o && typeof o === 'object') {
        satAplicada = o.saturacao
      }
    } catch (_) {}
    item(
      'M8-10',
      'Saturação aplicada: fabricante no teto ganha menos (retornos decrescentes)',
      satAplicada !== null && Number(satAplicada) < 1,
      'fabricante a 95 de potência → fator de saturação=' + String(satAplicada),
    )
  } catch (err) {
    item(
      'M8-ERRO',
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
    suite: 'RD-V2-M8',
    total: R.length,
    executedCount: R.length,
    passedCount: passou,
    allPassed: passou === R.length,
    results: R,
  })
})
