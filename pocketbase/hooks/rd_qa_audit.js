// pocketbase/hooks/rd_qa_audit.js
// APEX 2.01 — RD-QA: auditoria de resíduos das suítes de P&D.
//
// Uma única rota, usada pelo comando unificado `npm run qa:rd`, para responder a
// pergunta que nenhuma consulta anônima responde (RLS devolve 0 e parece vazio):
// SOBROU ALGUM FIXTURE DE TESTE NO BANCO?
//
// Conta o que existe com marcadores inequívocos de fixture:
//   - carreiras com master_seed de run de QA (m1ca_, prova_, residuo_, pc3_, pc4_)
//     ou nome QA_M1A_/QA_M1B_/QA_M1CA_
//   - usuários @apex-test.invalid
//   - rd_projects órfãos desses runs
//   - career_receipts com idempotency_key RD_RESERVE_* desses runs
//
// Gate fail-closed, o mesmo das outras rotas de QA.

routerAdd('GET', '/backend/v1/qa/rd-audit', (c) => {
  const qaEsperado = String(
    $os.getenv('QA_SELFTEST_TOKEN') || $os.getenv('QA_BOOTSTRAP_TOKEN') || '',
  ).trim()
  const qaRecebido =
    String(c.request.header.get('x-apex-qa-token') || '').trim() ||
    String(c.request.url.query().get('token') || '').trim()
  if (!qaEsperado || !qaRecebido || qaEsperado !== qaRecebido) {
    return c.json(403, { error: 'forbidden', envPresent: qaEsperado.length > 0 })
  }

  try {
    // ---- carreiras de fixture ----
    const prefixosSeed = ['m1ca_', 'prova_', 'prova2_', 'prova_rb_', 'residuo_', 'pc3_', 'pc4_']
    const nomesQA = ['QA_M1A_', 'QA_M1B_', 'QA_M1CA', 'QA_M1C']

    const todasCarreiras = $app.findRecordsByFilter('careers', '', 'created', 500, 0)
    const carreirasFixture = []
    for (const cr of todasCarreiras) {
      const seed = cr.getString('master_seed')
      const nome = cr.getString('name')
      let ehFixture = false
      for (const p of prefixosSeed) {
        if (seed.indexOf(p) === 0) ehFixture = true
      }
      for (const n of nomesQA) {
        if (nome.indexOf(n) === 0) ehFixture = true
      }
      if (ehFixture) {
        carreirasFixture.push({ id: cr.id, nome: nome, seed: seed })
      }
    }

    // ---- usuários de teste ----
    const usuarios = $app.findRecordsByFilter('users', 'email ~ {:s}', '', 200, 0, {
      s: 'apex-test.invalid',
    })

    // ---- resíduos pendurados nas carreiras de fixture ----
    let projetosOrfaos = 0
    let recibosOrfaos = 0
    let estadosOrfaos = 0
    for (const cr of carreirasFixture) {
      const p = $app.findRecordsByFilter('rd_projects', 'career_id = {:c}', '', 500, 0, {
        c: cr.id,
      })
      projetosOrfaos += p.length
      const r = $app.findRecordsByFilter('career_receipts', 'career_id = {:c}', '', 500, 0, {
        c: cr.id,
      })
      recibosOrfaos += r.length
      const s = $app.findRecordsByFilter('career_state', 'career_id = {:c}', '', 50, 0, {
        c: cr.id,
      })
      estadosOrfaos += s.length
    }

    // ---- projetos/recibos de QA cuja carreira já sumiu (órfãos de verdade) ----
    const todosProjetos = $app.findRecordsByFilter('rd_projects', '', 'created', 2000, 0)
    let projetosQA = 0
    for (const p of todosProjetos) {
      const nome = p.getString('name')
      if (nome.indexOf('QA_M1') === 0 || nome.indexOf('Projeto M1C-A') === 0) projetosQA++
    }

    const todosRecibos = $app.findRecordsByFilter('career_receipts', '', 'created', 2000, 0)
    let recibosQA = 0
    for (const r of todosRecibos) {
      const k = r.getString('idempotency_key')
      if (k.indexOf('RD_RESERVE_') === 0) recibosQA++
    }

    const totalResiduo =
      carreirasFixture.length + usuarios.length + projetosOrfaos + recibosOrfaos + estadosOrfaos

    return c.json(200, {
      limpo: totalResiduo === 0,
      total_residuo: totalResiduo,
      detalhe: {
        carreiras_fixture: carreirasFixture.length,
        usuarios_teste: usuarios.length,
        projetos_das_carreiras: projetosOrfaos,
        recibos_das_carreiras: recibosOrfaos,
        estados_das_carreiras: estadosOrfaos,
        projetos_com_nome_qa: projetosQA,
        recibos_reserva_total: recibosQA,
      },
      carreiras_fixture: carreirasFixture,
      usuarios: usuarios.map(function (u) {
        return u.getString('email')
      }),
      observacao:
        'recibos_reserva_total/projetos_com_nome_qa contam TUDO com o marcador, ' +
        'inclusive dados legítimos de carreiras reais; o veredito de limpeza usa ' +
        'apenas os itens ligados às carreiras de fixture e aos usuários de teste.',
    })
  } catch (err) {
    return c.json(500, { error: 'audit falhou: ' + String(err) })
  }
})
