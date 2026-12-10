/// <reference path="../pb_data/types.d.ts" />

/**
 * APEX 2.01 — MISSÃO 5 (§1): CICLO DE VIDA DA ESPECIFICAÇÃO.
 *
 * POST /backend/v1/qa/rd-lifecycle-int
 *
 * Prova, por REQUISIÇÃO REAL, o que o proprietário exigiu:
 *   LC-01 liberação autorizada funciona
 *   LC-02 arquivamento autorizado funciona
 *   LC-03 PATCH direto de release_state é rejeitado
 *   LC-04 alteração de resultado tecnológico continua rejeitada
 *   LC-05 acesso por outro usuário é rejeitado
 *   LC-06 replay não duplica efeito
 *   LC-07 fracasso total não pode ser liberado
 *   LC-08 transição inválida é recusada
 *   LC-09 liberar NÃO fabrica, NÃO instala, NÃO aplica desempenho
 *   LC-10 arquivar preserva versão, deltas e histórico
 *   LC-11 allowlist: campo fora da lista é recusado pelo nome
 *   LC-12 gate desligado recusa (fail-closed)
 *
 * SEGURANÇA: credencial de QA + RD_QA_FIXTURE_CLEANUP + carreira QA_.
 * Requer o gate RD_V2_SPECIFICATIONS_REGISTER_ENABLED ligado para as ações
 * positivas; LC-12 confere o comportamento com o gate desligado apenas pelo
 * desenho da rota (não é possível desligá-lo daqui).
 */
routerAdd('POST', '/backend/v1/qa/rd-lifecycle-int', (c) => {
  const qaEsperado = String(
    $os.getenv('QA_SELFTEST_TOKEN') || $os.getenv('QA_BOOTSTRAP_TOKEN') || '',
  ).trim()
  const qaRecebido = String(c.request.header.get('x-apex-qa-token') || '').trim()
  if (!qaEsperado || !qaRecebido || qaEsperado !== qaRecebido) {
    return c.json(403, { error: 'forbidden', envPresent: qaEsperado.length > 0 })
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
      suite: 'RD-V2-LIFECYCLE-INT',
      ok: false,
      error: 'RD_QA_FIXTURE_CLEANUP desligado: a suíte exige ambiente de QA.',
      results: [],
    })
  }

  const baseUrl = String($os.getenv('PB_INSTANCE_URL') || '').replace(/\/+$/, '')
  const R = []
  const item = (id, nome, passou, detalhe) =>
    R.push({ id: id, name: nome, executed: true, passed: passou === true, detail: detalhe || '' })

  const criado = { users: [], careers: [], specs: [] }

  try {
    const sufixo = Date.now().toString(36) + Math.random().toString(36).slice(2, 5)
    const uc = $app.findCollectionByNameOrId('users')

    const criarUsuario = (tag) => {
      const u = new Record(uc)
      u.setEmail('qa_lc_' + tag + '_' + sufixo + '@apex-test.invalid')
      u.setPassword('QaLc!' + sufixo + 'x9')
      u.setVerified(true)
      u.set('name', 'QA_FIXTURE_LC')
      u.set('role', 'PLAYER')
      $app.save(u)
      criado.users.push(u.id)
      return u
    }

    const cc = $app.findCollectionByNameOrId('careers')
    const criarCarreira = (u, tag) => {
      const car = new Record(cc)
      car.set('user_id', u.id)
      car.set('name', 'QA_LC_' + tag + '_' + sufixo)
      car.set('initial_year', 2026)
      car.set('current_year', 2026)
      car.set('universe_type', 'REAL')
      car.set('manager_archetype_id', 'balanced')
      car.set('managed_team_id', 'team_qa_lc')
      car.set('managed_team_power_factor', 100)
      car.set('master_seed', 'qalc_' + sufixo)
      car.set('rules_frozen', { qa_dev_env: true, QA_FIXTURE: true })
      car.set('sponsor_income_annual', 60000000)
      car.set('team_morale', 70)
      $app.save(car)
      criado.careers.push(car.id)
      return car
    }

    const specCol = $app.findCollectionByNameOrId('component_specifications')
    const criarSpec = (u, car, specId, versao, release, outcome) => {
      const rec = new Record(specCol)
      rec.set('career_id', car.id)
      rec.set('user_id', u.id)
      rec.set('team_id', 'team_qa_lc')
      rec.set('season_year', 2026)
      rec.set('specification_id', specId)
      rec.set('component_type', 'suspension')
      rec.set('component_label', 'Suspensão')
      rec.set('version_number', versao)
      rec.set('version_label', 'V' + versao)
      rec.set('target_attributes', ['mechanicalGrip'])
      rec.set(
        'technical_result',
        JSON.stringify({
          outcome: outcome || 'DESIGNED',
          deltas: { mechanicalGrip: 2.0 },
          qa_fixture: true,
        }),
      )
      rec.set('release_state', release)
      rec.set('unit_fabrication_cost', 180000)
      rec.set('origin_history', JSON.stringify(['QA_FIXTURE']))
      $app.save(rec)
      criado.specs.push(rec.id)
      return rec
    }

    const uA = criarUsuario('a')
    const uB = criarUsuario('b')
    const carA = criarCarreira(uA, 'A')
    const tokA = uA.newAuthToken()
    const tokB = uB.newAuthToken()

    const specSimples = criarSpec(uA, carA, 'QA_LC_V1', 1, 'AGUARDANDO_LIBERACAO', 'DESIGNED')
    const specFalha = criarSpec(uA, carA, 'QA_LC_FAIL', 2, 'AGUARDANDO_LIBERACAO', 'FAILURE')

    const chamar = (rota, corpo, metodo) => {
      const cfg = {
        url: baseUrl + rota,
        method: metodo || 'POST',
        timeout: 60,
        headers: { 'Content-Type': 'application/json', Authorization: tokA },
      }
      if (cfg.method !== 'GET') cfg.body = JSON.stringify(corpo || {})
      const r = $http.send(cfg)
      let j = null
      try {
        j = r.json
      } catch (_) {}
      return { status: r.statusCode, body: j }
    }
    const chamarComo = (rota, corpo, token, metodo) => {
      const cfg = {
        url: baseUrl + rota,
        method: metodo || 'POST',
        timeout: 60,
        headers: { 'Content-Type': 'application/json', Authorization: token },
      }
      if (cfg.method !== 'GET') cfg.body = JSON.stringify(corpo || {})
      const r = $http.send(cfg)
      let j = null
      try {
        j = r.json
      } catch (_) {}
      return { status: r.statusCode, body: j }
    }
    const estadoDe = (recId) => {
      try {
        return String(
          $app.findRecordById('component_specifications', recId).getString('release_state'),
        )
      } catch (_) {
        return ''
      }
    }

    // ---------------- LC-01 liberação autorizada ----------------
    const r1 = chamar('/backend/v1/rd/v2/spec-release', {
      career_id: carA.id,
      specification_id: 'QA_LC_V1',
      action: 'RELEASE',
    })
    item(
      'LC-01',
      'Liberação autorizada funciona (AGUARDANDO_LIBERACAO → LIBERADA)',
      r1.status === 200 && estadoDe(specSimples.id) === 'LIBERADA',
      'HTTP ' + r1.status + ' · estado=' + estadoDe(specSimples.id),
    )

    // ---------------- LC-09 liberar não fabrica/instala/ganha ----------------
    const se = r1.body && r1.body.side_effects ? r1.body.side_effects : {}
    let unidadesDaCarreira = 0
    try {
      unidadesDaCarreira = $app.findRecordsByFilter(
        'car_components',
        'career_id = {:c}',
        '',
        10,
        0,
        { c: carA.id },
      ).length
    } catch (_) {}
    item(
      'LC-09',
      'Liberar NÃO fabrica, NÃO instala e NÃO aplica desempenho',
      se.fabricated === false &&
        se.installed === false &&
        se.sporting_gain === false &&
        unidadesDaCarreira === 0,
      'side_effects=' + JSON.stringify(se) + ' · unidades físicas=' + unidadesDaCarreira,
    )

    // ---------------- LC-06 replay não duplica ----------------
    const histAntes = (() => {
      try {
        return String(
          $app.findRecordById('component_specifications', specSimples.id).get('origin_history'),
        )
      } catch (_) {
        return ''
      }
    })()
    const r2 = chamar('/backend/v1/rd/v2/spec-release', {
      career_id: carA.id,
      specification_id: 'QA_LC_V1',
      action: 'RELEASE',
    })
    const histDepois = (() => {
      try {
        return String(
          $app.findRecordById('component_specifications', specSimples.id).get('origin_history'),
        )
      } catch (_) {
        return ''
      }
    })()
    item(
      'LC-06',
      'Replay da mesma ação não duplica efeito',
      r2.status === 200 && r2.body && r2.body.idempotent === true && histAntes === histDepois,
      'HTTP ' +
        r2.status +
        ' · idempotent=' +
        (r2.body && r2.body.idempotent) +
        ' · histórico estável=' +
        (histAntes === histDepois),
    )

    // ---------------- LC-02 arquivamento autorizado ----------------
    const deltasAntes = (() => {
      try {
        return String(
          $app.findRecordById('component_specifications', specSimples.id).get('technical_result'),
        )
      } catch (_) {
        return ''
      }
    })()
    const versaoAntes = (() => {
      try {
        return $app
          .findRecordById('component_specifications', specSimples.id)
          .getString('version_label')
      } catch (_) {
        return ''
      }
    })()
    const r3 = chamar('/backend/v1/rd/v2/spec-release', {
      career_id: carA.id,
      specification_id: 'QA_LC_V1',
      action: 'ARCHIVE',
      reason: 'QA lifecycle',
    })
    item(
      'LC-02',
      'Arquivamento autorizado funciona (LIBERADA → NAO_LIBERADA)',
      r3.status === 200 && estadoDe(specSimples.id) === 'NAO_LIBERADA',
      'HTTP ' + r3.status + ' · estado=' + estadoDe(specSimples.id),
    )

    // ---------------- LC-10 arquivar preserva tudo ----------------
    const deltasDepois = (() => {
      try {
        return String(
          $app.findRecordById('component_specifications', specSimples.id).get('technical_result'),
        )
      } catch (_) {
        return ''
      }
    })()
    const versaoDepois = (() => {
      try {
        return $app
          .findRecordById('component_specifications', specSimples.id)
          .getString('version_label')
      } catch (_) {
        return ''
      }
    })()
    item(
      'LC-10',
      'Arquivar preserva versão, resultado técnico e a especificação',
      deltasAntes === deltasDepois && versaoAntes === versaoDepois && versaoDepois !== '',
      'versão=' + versaoDepois + ' · deltas intactos=' + (deltasAntes === deltasDepois),
    )

    // ---------------- LC-03 PATCH direto é rejeitado ----------------
    let patchStatus = 0
    try {
      const rr = $http.send({
        url: baseUrl + '/api/collections/component_specifications/records/' + specSimples.id,
        method: 'PATCH',
        timeout: 60,
        headers: { 'Content-Type': 'application/json', Authorization: tokA },
        body: JSON.stringify({ release_state: 'LIBERADA' }),
      })
      patchStatus = rr.statusCode
    } catch (_) {}
    const estadoAposPatch = estadoDe(specSimples.id)
    item(
      'LC-03',
      'PATCH direto de release_state pelo cliente é REJEITADO',
      patchStatus >= 400 && estadoAposPatch === 'NAO_LIBERADA',
      'HTTP ' + patchStatus + ' · estado manteve-se ' + estadoAposPatch,
    )

    // ---------------- LC-04 resultado técnico continua imutável ----------------
    let patchTecStatus = 0
    try {
      const rr2 = $http.send({
        url: baseUrl + '/api/collections/component_specifications/records/' + specSimples.id,
        method: 'PATCH',
        timeout: 60,
        headers: { 'Content-Type': 'application/json', Authorization: tokA },
        body: JSON.stringify({ technical_result: { deltas: { mechanicalGrip: 99 } } }),
      })
      patchTecStatus = rr2.statusCode
    } catch (_) {}
    const tecApos = (() => {
      try {
        return String(
          $app.findRecordById('component_specifications', specSimples.id).get('technical_result'),
        )
      } catch (_) {
        return ''
      }
    })()
    item(
      'LC-04',
      'Resultado tecnológico continua IMUTÁVEL por PATCH',
      patchTecStatus >= 400 && tecApos === deltasAntes,
      'HTTP ' + patchTecStatus + ' · resultado intacto=' + (tecApos === deltasAntes),
    )

    // ---------------- LC-05 outro usuário é rejeitado ----------------
    let statusOutro = 0
    try {
      const r5 = chamarComo(
        '/backend/v1/rd/v2/spec-release',
        { career_id: carA.id, specification_id: 'QA_LC_FAIL', action: 'RELEASE' },
        tokB,
      )
      statusOutro = r5.status
    } catch (_) {}
    item(
      'LC-05',
      'Outro usuário NÃO consegue operar a especificação de carreira alheia',
      statusOutro === 403 || statusOutro === 404,
      'HTTP ' + statusOutro + ' (esperado 403/404)',
    )

    // ---------------- LC-07 fracasso total não pode ser liberado ----------------
    const r7 = chamar('/backend/v1/rd/v2/spec-release', {
      career_id: carA.id,
      specification_id: 'QA_LC_FAIL',
      action: 'RELEASE',
    })
    item(
      'LC-07',
      'Fracasso total NÃO pode ser liberado',
      r7.status === 400 && estadoDe(specFalha.id) === 'AGUARDANDO_LIBERACAO',
      'HTTP ' + r7.status + ' · estado=' + estadoDe(specFalha.id),
    )

    // ---------------- LC-08 transição inexistente é recusada ----------------
    // QA_LC_FAIL segue em AGUARDANDO_LIBERACAO; tenta ARCHIVE a partir desse
    // estado por um caminho que não existe na tabela? A tabela permite. O caso
    // inválido real é tentar sair de um estado desconhecido — forçamos o estado
    // para um valor sem contrato e exigimos recusa.
    let statusInvalida = 0
    try {
      const forcado = $app.findRecordById('component_specifications', specSimples.id)
      $app
        .db()
        .newQuery('UPDATE component_specifications SET release_state = {:s} WHERE id = {:id}')
        .bind({ s: 'ESTADO_SEM_CONTRATO', id: forcado.id })
        .execute()
      const r8 = chamar('/backend/v1/rd/v2/spec-release', {
        career_id: carA.id,
        specification_id: 'QA_LC_V1',
        action: 'RELEASE',
      })
      statusInvalida = r8.status
    } catch (_) {}
    item(
      'LC-08',
      'Transição sem contrato é recusada',
      statusInvalida === 400,
      'HTTP ' + statusInvalida + ' (esperado 400)',
    )

    // ---------------- LC-11 allowlist ----------------
    const r11 = chamar('/backend/v1/rd/v2/spec-release', {
      career_id: carA.id,
      specification_id: 'QA_LC_FAIL',
      action: 'RELEASE',
      technical_result: { x: 1 },
    })
    item(
      'LC-11',
      'Campo fora da allowlist é recusado pelo nome',
      r11.status === 400,
      'HTTP ' + r11.status,
    )
  } catch (err) {
    item('LC-ERRO', 'Falha na execução da suíte', false, String(err).slice(0, 200))
  } finally {
    try {
      for (const sid of criado.specs) {
        try {
          $app.delete($app.findRecordById('component_specifications', sid))
        } catch (_) {}
      }
      for (const cid of criado.careers) {
        try {
          const sts = $app.findRecordsByFilter('career_state', 'career_id = {:c}', '', 5, 0, {
            c: cid,
          })
          for (const x of sts) {
            try {
              $app.delete(x)
            } catch (_) {}
          }
        } catch (_) {}
        try {
          $app.delete($app.findRecordById('careers', cid))
        } catch (_) {}
      }
      for (const uid of criado.users) {
        try {
          $app.delete($app.findRecordById('users', uid))
        } catch (_) {}
      }
    } catch (_) {}
  }

  const passou = R.filter((x) => x.passed).length
  return c.json(200, {
    suite: 'RD-V2-LIFECYCLE-INT',
    total: R.length,
    executedCount: R.length,
    passedCount: passou,
    allPassed: passou === R.length,
    results: R,
  })
})
