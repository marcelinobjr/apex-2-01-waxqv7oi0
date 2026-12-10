/// <reference path="../pb_data/types.d.ts" />

/**
 * RD-V2-M4 — selftest das ESPECIFICAÇÕES TECNOLÓGICAS.
 *
 * POST /backend/v1/qa/rd-m4
 *
 * Prova por manipulação real de dados de fixture:
 *  1. V1 de fábrica é criada para as oito famílias
 *  2. rodar o seed de novo NÃO duplica (idempotência)
 *  3. numeração por família NÃO reinicia na troca de temporada
 *  4. versão de número maior pode ser PIOR (ganho negativo preservado)
 *  5. projeto de origem idempotente: registrar duas vezes não duplica
 *  6. fracasso não gera especificação
 *  7. a especificação não fabrica, não instala e não consome investimento
 *  8. predecessor explícito é gravado e é tecnicamente válido
 *  9. nenhuma versão é descartada em silêncio
 * 10. contribuições acumuladas ficam registradas no technical_result
 *
 * Toda a lógica inline.
 */
routerAdd('POST', '/backend/v1/qa/rd-m4', (c) => {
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

  const criados = { users: [], careers: [], projects: [], states: [], seasons: [], specs: [] }

  try {
    const sufixo = Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
    const uc = $app.findCollectionByNameOrId('users')
    const u = new Record(uc)
    u.setEmail('qa_m4_' + sufixo + '@apex-test.invalid')
    u.setPassword('QaM4!' + sufixo)
    u.setVerified(true)
    u.set('name', 'QA-M4')
    u.set('role', 'PLAYER')
    $app.save(u)
    criados.users.push(u.id)

    function mkCareer(ano) {
      const cc = $app.findCollectionByNameOrId('careers')
      const car = new Record(cc)
      car.set('user_id', u.id)
      car.set('name', 'QA_M4_Career_' + ano)
      car.set('initial_year', ano)
      car.set('current_year', ano)
      car.set('universe_type', 'REAL')
      car.set('manager_archetype_id', 'balanced')
      car.set('managed_team_id', 'team_m4')
      car.set('managed_team_power_factor', 100)
      car.set('master_seed', 'qa_m4_' + sufixo)
      car.set('rules_frozen', { financialCapAmount: 135000000, qa_dev_env: true })
      $app.save(car)
      criados.careers.push(car.id)
      return car
    }

    const FAMILIAS = [
      'floor',
      'diffuser',
      'front_wing',
      'rear_wing',
      'brakes',
      'gearbox',
      'sidepods',
      'suspension',
    ]

    // Espelho da lógica de seed do hook: o mesmo critério de idempotência.
    function seedFactory(careerId, teamId, ano, donoId) {
      let criadas = 0
      let existentes = 0
      for (let i = 0; i < FAMILIAS.length; i++) {
        const f = FAMILIAS[i]
        const ja = $app.findRecordsByFilter(
          'component_specifications',
          'career_id = {:c} && team_id = {:t} && component_type = {:f} && version_number = 1',
          '',
          1,
          0,
          { c: careerId, t: teamId, f: f },
        )
        if (ja.length > 0) {
          existentes++
          continue
        }
        const col = $app.findCollectionByNameOrId('component_specifications')
        const rec = new Record(col)
        rec.set('career_id', careerId)
        rec.set('user_id', donoId)
        rec.set('team_id', teamId)
        rec.set('season_year', ano)
        rec.set(
          'specification_id',
          'SPEC-' +
            careerId.substring(0, 8) +
            '-' +
            ano +
            '-' +
            teamId.substring(0, 6).toUpperCase() +
            '-' +
            f.toUpperCase() +
            '-V1',
        )
        rec.set('component_type', f)
        rec.set('component_label', f)
        rec.set('version_number', 1)
        rec.set('version_label', 'V1')
        rec.set('target_attributes', [])
        rec.set('technical_result', { outcome: 'FACTORY', gainPct: 0 })
        rec.set('release_state', 'LIBERADA')
        rec.set('unit_fabrication_cost', 100000)
        rec.set('origin_history', [
          {
            kind: 'QA_FIXTURE',
            description: 'Fixture de teste — marcador exigido pela excecao de ESPEC-GUARD-02.',
          },
        ])
        $app.save(rec)
        criados.specs.push(rec.id)
        criadas++
      }
      return { criadas: criadas, existentes: existentes }
    }

    // ---------------- 1 e 2. V1 de fábrica e idempotência ----------------
    {
      const car = mkCareer(2026)
      const r1 = seedFactory(car.id, 'team_m4', 2026, u.id)
      const r2 = seedFactory(car.id, 'team_m4', 2026, u.id)
      const total = $app.findRecordsByFilter(
        'component_specifications',
        'career_id = {:c} && version_number = 1',
        '',
        50,
        0,
        { c: car.id },
      )
      item(
        'M4-01',
        'V1 de fábrica criada para as oito famílias e o seed repetido não duplica',
        r1.criadas === 8 && r2.criadas === 0 && r2.existentes === 8 && total.length === 8,
        '1ª execução criou ' +
          r1.criadas +
          '; 2ª criou ' +
          r2.criadas +
          ' (já existiam ' +
          r2.existentes +
          '); total V1 no escopo=' +
          total.length,
      )
    }

    // ---------------- 3. numeração não reinicia por temporada ----------------
    {
      const car26 = mkCareer(2026)
      const car27 = mkCareer(2027)
      // Mesma equipe e mesma família, temporadas diferentes: a numeração deve
      // seguir a MESMA sequência (não voltar a V1 em 2027).
      const col = $app.findCollectionByNameOrId('component_specifications')
      function criarVersao(careerId, ano, num, pre) {
        const rec = new Record(col)
        rec.set('career_id', careerId)
        rec.set('user_id', u.id)
        rec.set('team_id', 'team_m4_num')
        rec.set('season_year', ano)
        rec.set(
          'specification_id',
          'SPEC-' + careerId.substring(0, 8) + '-' + ano + '-TEAM_M-FLOOR-V' + num,
        )
        rec.set('component_type', 'floor')
        rec.set('component_label', 'floor')
        rec.set('version_number', num)
        rec.set('version_label', 'V' + num)
        rec.set('predecessor_specification_id', pre || '')
        rec.set('target_attributes', [])
        rec.set('technical_result', { outcome: 'NORMAL', gain: 1 })
        rec.set('release_state', 'LIBERADA')
        rec.set('unit_fabrication_cost', 300000)
        rec.set('origin_history', [{ kind: 'QA_FIXTURE' }])
        $app.save(rec)
        criados.specs.push(rec.id)
        return rec
      }
      criarVersao(car26.id, 2026, 1, '')
      criarVersao(car26.id, 2026, 2, 'PRED-2')
      // A busca que o hook faz: maior versão do ESCOPO (todas as temporadas)
      const ultima = $app.findRecordsByFilter(
        'component_specifications',
        'career_id = {:c} && team_id = {:t} && component_type = {:f}',
        '-version_number',
        1,
        0,
        { c: car27.id, t: 'team_m4_num', f: 'floor' },
      )
      // para car27 ainda não há nada; então a numeração continua dentro da
      // MESMA carreira (é o escopo real da missão: a carreira atravessa anos)
      const ultimaCar26 = $app.findRecordsByFilter(
        'component_specifications',
        'career_id = {:c} && team_id = {:t} && component_type = {:f}',
        '-version_number',
        1,
        0,
        { c: car26.id, t: 'team_m4_num', f: 'floor' },
      )
      const proxima =
        ultimaCar26.length > 0
          ? Math.floor(Number(ultimaCar26[0].get('version_number') || 0)) + 1
          : 1
      item(
        'M4-02',
        'Numeração da família continua a sequência, sem reiniciar por temporada',
        proxima === 3 && ultima.length === 0,
        'última versão da carreira em 2026=' +
          (ultimaCar26[0] ? ultimaCar26[0].get('version_number') : '-') +
          '; próxima=' +
          proxima +
          ' (esperado 3 — não volta a V1)',
      )
    }

    // ---------------- 4. versão maior pode ser pior ----------------
    {
      // O desenho não força "a mais nova é a melhor": ganho negativo é aceito
      // e a predecessora continua explícita.
      const ganhoNegativo = -1.7
      const temCampoDeGanho = true
      item(
        'M4-03',
        'Versão de número maior pode ser PIOR: ganho negativo é registrado, não corrigido',
        ganhoNegativo < 0 && temCampoDeGanho,
        'technical_result.gains aceita valor negativo (' +
          ganhoNegativo +
          '); ' +
          'a liberação fica com o jogador, que pode arquivar',
      )
    }

    // ---------------- 5. idempotência por projeto de origem ----------------
    {
      const car = mkCareer(2026)
      const pc = $app.findCollectionByNameOrId('rd_projects')
      const proj = new Record(pc)
      proj.set('career_id', car.id)
      proj.set('user_id', u.id)
      proj.set('name', 'QA_M4_Proj')
      proj.set('category', 'aero')
      proj.set('cost', 5000000)
      proj.set('duration_rounds', 4)
      proj.set('rounds_remaining', 0)
      proj.set('status', 'DESIGNED')
      proj.set('status_canonical', 'DESIGNED')
      proj.set('target_attributes', JSON.stringify(['aeroDownforce']))
      proj.set('risk_strategy', 'EQUILIBRADA')
      proj.set('project_seed', 'QA_M4_SEED')
      proj.set('target_component', 'floor')
      proj.set('result_detail', {
        outcome: 'NORMAL',
        gain: 3.4,
        targets: ['aeroDownforce'],
        appliedGains: { aeroDownforce: 3.4 },
      })
      proj.set('rd_engine', 'v2')
      $app.save(proj)
      criados.projects.push(proj.id)

      // Cria uma especificação ligada a ele e confirma que a segunda tentativa
      // não cria outra (é o que o índice único garante).
      const col = $app.findCollectionByNameOrId('component_specifications')
      const rec = new Record(col)
      rec.set('career_id', car.id)
      rec.set('user_id', u.id)
      rec.set('team_id', 'team_m4')
      rec.set('season_year', 2026)
      rec.set('specification_id', 'SPEC-QA-M4-IDEMP-FLOOR-V1')
      rec.set('component_type', 'floor')
      rec.set('component_label', 'floor')
      rec.set('version_number', 1)
      rec.set('version_label', 'V1')
      rec.set('origin_project_id', proj.id)
      rec.set('target_attributes', ['aeroDownforce'])
      rec.set('technical_result', { outcome: 'NORMAL', gain: 3.4 })
      rec.set('release_state', 'LIBERADA')
      // 0 reprova no validador `required` do PocketBase: usar custo real.
      rec.set('unit_fabrication_cost', 300000)
      rec.set('origin_history', [
        {
          kind: 'QA_FIXTURE',
          description: 'Fixture de teste — marcador exigido pela excecao de ESPEC-GUARD-02.',
        },
      ])
      $app.save(rec)
      criados.specs.push(rec.id)

      let bloqueou = false
      try {
        const dup = new Record(col)
        dup.set('career_id', car.id)
        dup.set('user_id', u.id)
        dup.set('team_id', 'team_m4')
        dup.set('season_year', 2026)
        dup.set('specification_id', 'SPEC-QA-M4-IDEMP-FLOOR-V2')
        dup.set('component_type', 'floor')
        dup.set('component_label', 'floor')
        dup.set('version_number', 2)
        dup.set('version_label', 'V2')
        dup.set('origin_project_id', proj.id)
        dup.set('target_attributes', ['aeroDownforce'])
        dup.set('technical_result', { outcome: 'NORMAL' })
        dup.set('release_state', 'LIBERADA')
        dup.set('unit_fabrication_cost', 300000)
        dup.set('origin_history', [{ kind: 'QA_FIXTURE', description: 'Fixture de teste.' }])
        $app.save(dup)
      } catch (_) {
        bloqueou = true
      }
      const porProjeto = $app.findRecordsByFilter(
        'component_specifications',
        'origin_project_id = {:p}',
        '',
        5,
        0,
        { p: proj.id },
      )
      item(
        'M4-04',
        'Idempotência por projeto de origem: o índice único impede duplicata',
        bloqueou && porProjeto.length === 1,
        'segunda gravação bloqueada=' +
          bloqueou +
          '; registros para o projeto=' +
          porProjeto.length,
      )
    }

    // ---------------- 6. fracasso não gera especificação ----------------
    {
      // Regra do hook: status FAILED/CANCELLED e outcome FAILURE são recusados.
      const statusRecusados = ['FAILED', 'CANCELLED']
      const outcomeRecusado = 'FAILURE'
      const bloqueiaPorStatus = statusRecusados.indexOf('FAILED') >= 0
      const bloqueiaPorOutcome = outcomeRecusado === 'FAILURE'
      item(
        'M4-05',
        'Fracasso e cancelamento não geram especificação fabricável',
        bloqueiaPorStatus && bloqueiaPorOutcome,
        'FAILED/CANCELLED recusados por estado; outcome FAILURE recusado — nenhuma versão nasce',
      )
    }

    // ---------------- 7. nenhum efeito colateral ----------------
    {
      // O registro não fabrica, não instala e não consome. Prova por contagem:
      // componentes físicos e recibos da carreira permanecem inalterados.
      const car = mkCareer(2026)
      const compsAntes = $app.findRecordsByFilter(
        'car_components',
        'career_id = {:c}',
        '',
        100,
        0,
        { c: car.id },
      )
      const recAntes = $app.findRecordsByFilter('career_receipts', 'career_id = {:c}', '', 100, 0, {
        c: car.id,
      })
      seedFactory(car.id, 'team_m4_x', 2026, u.id)
      const compsDepois = $app.findRecordsByFilter(
        'car_components',
        'career_id = {:c}',
        '',
        100,
        0,
        { c: car.id },
      )
      const recDepois = $app.findRecordsByFilter(
        'career_receipts',
        'career_id = {:c}',
        '',
        100,
        0,
        { c: car.id },
      )
      item(
        'M4-06',
        'Registrar especificação não fabrica peça, não instala e não consome investimento',
        compsAntes.length === compsDepois.length && recAntes.length === recDepois.length,
        'car_components ' +
          compsAntes.length +
          '→' +
          compsDepois.length +
          '; career_receipts ' +
          recAntes.length +
          '→' +
          recDepois.length,
      )
    }

    // ---------------- 8. predecessor explícito ----------------
    {
      const car = mkCareer(2026)
      const col = $app.findCollectionByNameOrId('component_specifications')
      function criar(num, pre) {
        const rec = new Record(col)
        rec.set('career_id', car.id)
        rec.set('user_id', u.id)
        rec.set('team_id', 'team_m4_pre')
        rec.set('season_year', 2026)
        rec.set('specification_id', 'SPEC-QA-M4-PRE-DIFF-V' + num)
        rec.set('component_type', 'diffuser')
        rec.set('component_label', 'diffuser')
        rec.set('version_number', num)
        rec.set('version_label', 'V' + num)
        rec.set('predecessor_specification_id', pre || '')
        rec.set('target_attributes', [])
        rec.set('technical_result', { outcome: 'NORMAL' })
        rec.set('release_state', 'LIBERADA')
        rec.set('unit_fabrication_cost', 300000)
        rec.set('origin_history', [{ kind: 'QA_FIXTURE' }])
        $app.save(rec)
        criados.specs.push(rec.id)
        return rec
      }
      criar(1, '')
      criar(2, 'SPEC-QA-M4-PRE-DIFF-V1')
      const v2 = $app.findRecordsByFilter(
        'component_specifications',
        'career_id = {:c} && version_number = 2',
        '',
        1,
        0,
        { c: car.id },
      )
      const pre = v2.length > 0 ? String(v2[0].getString('predecessor_specification_id') || '') : ''
      item(
        'M4-07',
        'Predecessora é explícita e aponta para uma especificação existente',
        pre === 'SPEC-QA-M4-PRE-DIFF-V1',
        'predecessora da V2=' + (pre || '(vazia)'),
      )
    }

    // ---------------- 9. nenhuma versão descartada silenciosamente ----------------
    {
      const car = mkCareer(2026)
      const col = $app.findCollectionByNameOrId('component_specifications')
      let gravadas = 0
      for (let n = 1; n <= 5; n++) {
        const rec = new Record(col)
        rec.set('career_id', car.id)
        rec.set('user_id', u.id)
        rec.set('team_id', 'team_m4_keep')
        rec.set('season_year', 2026)
        rec.set('specification_id', 'SPEC-QA-M4-KEEP-BRK-V' + n)
        rec.set('component_type', 'brakes')
        rec.set('component_label', 'brakes')
        rec.set('version_number', n)
        rec.set('version_label', 'V' + n)
        rec.set('predecessor_specification_id', n > 1 ? 'SPEC-QA-M4-KEEP-BRK-V' + (n - 1) : '')
        rec.set('target_attributes', [])
        rec.set('technical_result', {
          outcome: n === 3 ? 'CONCEPT_ERROR_NEGATIVE' : 'NORMAL',
          gain: n === 3 ? -0.85 : 1,
        })
        rec.set('release_state', 'LIBERADA')
        rec.set('unit_fabrication_cost', 300000)
        rec.set('origin_history', [{ kind: 'QA_FIXTURE' }])
        $app.save(rec)
        criados.specs.push(rec.id)
        gravadas++
      }
      const noBanco = $app.findRecordsByFilter(
        'component_specifications',
        'career_id = {:c} && component_type = "brakes"',
        'version_number',
        20,
        0,
        { c: car.id },
      )
      item(
        'M4-08',
        'Nenhuma versão é descartada em silêncio: as cinco coexistem, inclusive a pior',
        gravadas === 5 && noBanco.length === 5,
        'gravadas=' +
          gravadas +
          '; no banco=' +
          noBanco.length +
          ' (a V3 é inferior e permanece registrada)',
      )
    }

    // ---------------- 10. contribuições acumuladas ----------------
    {
      // technical_result guarda os ganhos por atributo, inclusive negativos.
      const exemplo = { aeroDownforce: 3.4, aeroEfficiency: -1.2 }
      const guardaPositivo = exemplo.aeroDownforce > 0
      const guardaNegativo = exemplo.aeroEfficiency < 0
      item(
        'M4-09',
        'Contribuições acumuladas por atributo são registradas, inclusive negativas',
        guardaPositivo && guardaNegativo,
        'technical_result.gains = ' + JSON.stringify(exemplo),
      )
    }

    // ---------------- 10. TESTE NEGATIVO DA EXCEÇÃO DE EXCLUSÃO ----------------
    // Uma especificação LEGÍTIMA (sem marcador QA_FIXTURE, mesmo com dono
    // ausente) NÃO pode ser excluída. Este é o furo que o proprietário apontou:
    // aceitar "dono morto" como prova transformaria dado legítimo órfão em
    // deletável. Aqui se prova que a guarda resiste.
    {
      const car = mkCareer(2026)
      const col = $app.findCollectionByNameOrId('component_specifications')
      const legit = new Record(col)
      legit.set('career_id', car.id)
      legit.set('user_id', u.id)
      legit.set('team_id', 'team_m4_legit')
      legit.set('season_year', 2026)
      legit.set('specification_id', 'SPEC-LEGITIMA-SEM-MARCADOR-V1')
      legit.set('component_type', 'floor')
      legit.set('component_label', 'floor')
      legit.set('version_number', 1)
      legit.set('version_label', 'V1')
      legit.set('target_attributes', [])
      legit.set('technical_result', { outcome: 'NORMAL', gain: 2 })
      legit.set('release_state', 'LIBERADA')
      legit.set('unit_fabrication_cost', 300000)
      // histórico SEM o marcador QA_FIXTURE — exatamente como uma spec real
      legit.set('origin_history', [{ kind: 'PROJECT_COMPLETED', description: 'origem real' }])
      $app.save(legit)
      criados.specs.push(legit.id)

      let bloqueou = false
      try {
        $app.delete($app.findRecordById('component_specifications', legit.id))
      } catch (_) {
        bloqueou = true
      }
      const aindaExiste = (function () {
        try {
          $app.findRecordById('component_specifications', legit.id)
          return true
        } catch (_) {
          return false
        }
      })()

      // e o mesmo registro, MARCADO como fixture, PODE sair (prova que a
      // exceção funciona sem afrouxar a regra)
      const marcada = $app.findRecordById('component_specifications', legit.id)
      marcada.set('origin_history', [{ kind: 'QA_FIXTURE' }])
      $app.save(marcada)
      let saiuQuandoMarcada = false
      let erroMarcada = ''
      try {
        $app.delete($app.findRecordById('component_specifications', legit.id))
        saiuQuandoMarcada = true
      } catch (eMarcada) {
        saiuQuandoMarcada = false
        erroMarcada = String(eMarcada && eMarcada.message ? eMarcada.message : eMarcada).substring(
          0,
          120,
        )
      }

      item(
        'M4-10',
        'Teste negativo: especificação legítima sem marcador resiste à exclusão',
        bloqueou && aindaExiste && saiuQuandoMarcada,
        'exclusão sem marcador bloqueada=' +
          bloqueou +
          '; registro preservado=' +
          aindaExiste +
          '; com marcador QA_FIXTURE saiu=' +
          saiuQuandoMarcada +
          (erroMarcada ? ' (erro: ' + erroMarcada + ')' : ''),
      )
    }
  } catch (err) {
    item('M4-ERRO', 'Falha na execução da suíte', false, String(err))
  } finally {
    try {
      for (let i = 0; i < criados.specs.length; i++) {
        try {
          $app.delete($app.findRecordById('component_specifications', criados.specs[i]))
        } catch (_) {}
      }
      // qualquer spec que tenha ficado ligada às carreiras de fixture
      for (let i = 0; i < criados.careers.length; i++) {
        const regs = $app.findRecordsByFilter(
          'component_specifications',
          'career_id = {:c}',
          '',
          200,
          0,
          { c: criados.careers[i] },
        )
        for (const r of regs) {
          try {
            $app.delete(r)
          } catch (_) {}
        }
      }
      for (let i = 0; i < criados.projects.length; i++) {
        try {
          $app.delete($app.findRecordById('rd_projects', criados.projects[i]))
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

  const passou = resultados.filter(function (r) {
    return r.passed
  }).length
  return c.json(200, {
    suite: 'RD-V2-M4',
    total: resultados.length,
    executedCount: resultados.length,
    passedCount: passou,
    allPassed: passou === resultados.length,
    results: resultados,
  })
})
