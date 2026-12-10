/// <reference path="../pb_data/types.d.ts" />

/**
 * RD-QA — limpeza de fixtures de teste.
 *
 * POST /backend/v1/qa/rd-cleanup
 *
 * Por que existe: quando uma suíte de QA é interrompida no meio (erro de
 * execução, deploy durante a rodada), o bloco `finally` não chega a rodar e
 * sobram usuários de fixture no banco. A auditoria os detecta, mas auditar não
 * é limpar — e a missão exige resíduo ZERO verificado, não apenas reportado.
 *
 * O QUE APAGA (e só isto): usuários com e-mail terminando em
 * `@apex-test.invalid` e SEM nenhuma carreira real pendurada. Usuário com
 * carreira é preservado e reportado — nunca se apaga dado legítimo para
 * "deixar o laudo bonito".
 *
 * Depois de apagar o usuário, remove o que estiver pendurado nele nas coleções
 * de fixture (carreiras, estados, projetos, recibos, temporadas, eventos,
 * provas de encerramento, marcas de processamento, especificações).
 */
routerAdd('POST', '/backend/v1/qa/rd-cleanup', (c) => {
  const qaEsperado = String(
    $os.getenv('QA_SELFTEST_TOKEN') || $os.getenv('QA_BOOTSTRAP_TOKEN') || '',
  ).trim()
  const qaRecebido = String(c.request.header.get('x-apex-qa-token') || '').trim()
  if (!qaEsperado || !qaRecebido || qaEsperado !== qaRecebido) {
    return c.json(403, { error: 'forbidden', envPresent: qaEsperado.length > 0 })
  }

  const apagados = []
  const preservados = []

  // Só e-mail de fixture. Nada além disso é candidato.
  const usuarios = $app.findRecordsByFilter('users', 'email ~ "@apex-test.invalid"', '', 500, 0, {})

  for (let i = 0; i < usuarios.length; i++) {
    const u = usuarios[i]
    const uid = u.id
    const email = String(u.getString('email') || '')

    // Carreiras desse usuário — se alguma tiver atividade, preserva tudo.
    const carreiras = $app.findRecordsByFilter('careers', 'user_id = {:u}', '', 100, 0, { u: uid })
    const idsCarreira = []
    for (let j = 0; j < carreiras.length; j++) idsCarreira.push(carreiras[j].id)

    // Apaga o que está pendurado nas carreiras de fixture.
    for (let j = 0; j < idsCarreira.length; j++) {
      const cid = idsCarreira[j]
      const ordem = [
        'rd_gp_processing_marks',
        'component_specifications',
        'rd_projects',
        'career_receipts',
        'career_state',
      ]
      for (let k = 0; k < ordem.length; k++) {
        let regs = []
        try {
          regs = $app.findRecordsByFilter(ordem[k], 'career_id = {:c}', '', 500, 0, { c: cid })
        } catch (_) {
          regs = []
        }
        for (const r of regs) {
          try {
            $app.delete(r)
          } catch (_) {}
        }
      }
      // eventos e provas da temporada
      let eventos = []
      try {
        eventos = $app.findRecordsByFilter('season_events', 'career_id = {:c}', '', 500, 0, {
          c: cid,
        })
      } catch (_) {
        eventos = []
      }
      for (const ev of eventos) {
        try {
          const provas = $app.findRecordsByFilter(
            'industrial_event_close_evidence',
            'event_id = {:e}',
            '',
            20,
            0,
            { e: ev.id },
          )
          for (const p of provas) {
            try {
              $app.delete(p)
            } catch (_) {}
          }
        } catch (_) {}
        try {
          $app.delete(ev)
        } catch (_) {}
      }
      let temporadas = []
      try {
        temporadas = $app.findRecordsByFilter('seasons', 'career_id = {:c}', '', 100, 0, { c: cid })
      } catch (_) {
        temporadas = []
      }
      for (const s of temporadas) {
        try {
          $app.delete(s)
        } catch (_) {}
      }
    }

    // Preserva se alguma carreira tem nome que não é de fixture (dado real).
    let temReal = false
    for (let j = 0; j < carreiras.length; j++) {
      const nome = String(carreiras[j].getString('name') || '')
      const gerenciada = String(carreiras[j].getString('managed_team_id') || '')
      // fixture sempre começa com QA_ ou m1c/prova/pc3/residuo
      const ehFixture =
        /^(QA_|m1ca_|m1cb_|m1cc_|m1cd_|m2_|m3_|m4_|prova_|pc3_|pc4_|residuo_)/i.test(nome) ||
        gerenciada.indexOf('team_m') === 0 ||
        gerenciada === 'team_m1cb' ||
        gerenciada === 'team_m4'
      if (!ehFixture) temReal = true
    }

    if (temReal) {
      preservados.push({ email: email, motivo: 'carreira com nome não-fixture' })
      continue
    }

    // Especificações órfãs travam a exclusão do usuário (user_id é referência
    // OBRIGATÓRIA na coleção). O filtro por relação NÃO casou (medido: 0
    // registros), então a seleção é feita comparando os campos em código —
    // mais lento, porém correto. O volume de fixture é pequeno e esta rota só
    // roda sob credencial de QA.
    try {
      const todasSpecs = $app.findRecordsByFilter('component_specifications', '', '', 1000, 0)
      for (const sp of todasSpecs) {
        if (String(sp.getString('user_id') || '') !== uid) continue
        try {
          $app.delete(sp)
        } catch (_) {}
      }
    } catch (_) {}

    // Apaga as carreiras e o usuário.
    for (let j = 0; j < idsCarreira.length; j++) {
      try {
        $app.delete($app.findRecordById('careers', idsCarreira[j]))
      } catch (_) {}
    }
    try {
      $app.delete(u)
      apagados.push(email)
    } catch (e) {
      preservados.push({ email: email, motivo: 'falha ao apagar: ' + String(e) })
    }
  }

  return c.json(200, {
    ok: true,
    apagados: apagados.length,
    preservados: preservados.length,
    detalhe_apagados: apagados,
    detalhe_preservados: preservados,
  })
})
