// pocketbase/hooks/rd_qa_cleanup_users.js
// APEX 2.01 — limpeza dos usuários de fixture de QA (UI, integração, indústria).
//
// POST /backend/v1/qa/rd-cleanup-users
//
// ════════════════════════════════════════════════════════════════════════
// CAUSA DO RESÍDUO (MEDIDA 10/12/2026) — ordem de exclusão invertida
// ════════════════════════════════════════════════════════════════════════
// `component_specifications.career_id` é uma RELAÇÃO OBRIGATÓRIA com
// `cascadeDelete: false` (conferido em skip_cloud_get_collection_details,
// pbc_292731341). A versão anterior apagava a CARREIRA antes das especificações;
// o PocketBase recusava com "required reference", o `catch (_) {}` engolia o
// erro e a carreira ficava presa — arrastando o usuário junto. Sobraram 19.
//
// A ordem correta, derivada da estrutura referencial EFETIVA:
//   1. dependentes das especificações (nenhum existe hoje);
//   2. especificações  ← ANTES da carreira, porque a referência é obrigatória;
//   3. demais dependentes da carreira (industrial, estoque, temporada);
//   4. carreiras;
//   5. usuários.
//
// ════════════════════════════════════════════════════════════════════════
// PROVENIÊNCIA — o domínio sozinho NÃO autoriza
// ════════════════════════════════════════════════════════════════════════
// Estar em @apex-test.invalid prova que o e-mail não é real, mas não prova que
// o registro veio de fixture. Esta rota exige, além do domínio, AO MENOS UMA
// evidência de origem:
//   - nome do usuário com prefixo QA_FIXTURE;
//   - e-mail começando pelo padrão que as suítes usam (qa_ / qa- );
//   - existência de especificação da carreira com marcador QA_FIXTURE em
//     origin_history.
// Sem qualquer evidência, o usuário é PRESERVADO e aparece em `recusados`.
//
// Preservações mantidas: credencial de QA, RD_QA_FIXTURE_CLEANUP ligado
// (fail-closed), e nenhuma exceção nova nas guardas append-only — as coleções
// append-only só são tocadas quando o registro pertence a uma carreira que já
// foi comprovada como fixture.

routerAdd('POST', '/backend/v1/qa/rd-cleanup-users', (c) => {
  const qaEsperado = String(
    $os.getenv('QA_SELFTEST_TOKEN') || $os.getenv('QA_BOOTSTRAP_TOKEN') || '',
  ).trim()
  const qaRecebido = String(c.request.header.get('x-apex-qa-token') || '').trim()
  if (!qaEsperado || !qaRecebido || qaEsperado !== qaRecebido) {
    return c.json(403, { error: 'forbidden', envPresent: qaEsperado.length > 0 })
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

  // ===== decodificador de campo json (mesmo comprovado na missão 5) =====
  // Campos json chegam ao goja como array de bytes; Array.isArray responde
  // true para ele. Sem decodificar, `origin_history` seria lido como lista de
  // números e nenhum marcador QA_FIXTURE seria encontrado.
  function ehByteArray(v) {
    if (!Array.isArray(v) || v.length === 0) return false
    for (let i = 0; i < v.length; i++) {
      const n = Number(v[i])
      if (!(n >= 0 && n <= 255)) return false
    }
    return true
  }
  function decodificarJson(v, padrao) {
    if (v === null || v === undefined) return padrao
    if (typeof v === 'string') {
      try {
        const p = JSON.parse(v)
        return p === null || p === undefined ? padrao : p
      } catch (_) {
        return padrao
      }
    }
    if (ehByteArray(v)) {
      let txt = ''
      for (let i = 0; i < v.length; i++) txt += String.fromCharCode(Number(v[i]))
      try {
        const q = JSON.parse(txt)
        return q === null || q === undefined ? padrao : q
      } catch (_) {
        return padrao
      }
    }
    return v
  }
  function marcadorFixture(rec) {
    const bruto = decodificarJson(rec.get('origin_history'), [])
    const lista = Array.isArray(bruto) ? bruto : [bruto]
    for (let i = 0; i < lista.length; i++) {
      if (
        String(lista[i] || '')
          .toUpperCase()
          .indexOf('QA_FIXTURE') >= 0
      )
        return true
    }
    return false
  }

  const apagados = []
  const falhas = []
  const recusados = []
  const semProveniencia = []

  let usuarios = []
  try {
    usuarios = $app.findRecordsByFilter('users', 'email ~ "@apex-test.invalid"', '', 200, 0, {})
  } catch (e) {
    return c.json(500, { ok: false, error: String(e) })
  }

  // Coleções dependentes da CARREIRA, na ordem em que podem ser apagadas.
  // As de evidência industrial são append-only na API pública; aqui só são
  // tocadas porque o registro pertence a uma carreira JÁ comprovada como
  // fixture. As guardas da API não são alteradas.
  const DEPENDENTES_DA_CARREIRA = [
    'industrial_recovery_attempts',
    'rd_gp_processing_marks',
    'industrial_cycle_capacity_logs',
    'industrial_event_close_evidence',
    'industrial_activation_marks',
    'industrial_cycle_receipts',
    'industrial_orders',
    'car_components',
    'career_receipts',
    'rd_specification_compliance',
    'rd_regulation_applications',
    'rd_annual_gp_marks',
    'rd_annual_projects',
    'facility_projects',
    'team_technical_state',
    'driver_contracts',
    'driver_negotiations',
    'driver_career_records',
    'academy_contracts',
    'season_events',
    'seasons',
    'career_state',
  ]

  const apagarPorCarreira = (colecao, cid) => {
    let n = 0
    try {
      let recs = []
      try {
        recs = $app.findRecordsByFilter(colecao, 'career_id = {:c}', '', 500, 0, { c: cid })
      } catch (_) {
        recs = []
      }
      for (let i = 0; i < recs.length; i++) {
        try {
          $app.delete(recs[i])
          n++
        } catch (_) {}
      }
    } catch (_) {}
    return n
  }

  for (let i = 0; i < usuarios.length; i++) {
    const u = usuarios[i]
    const uid = u.id
    const email = String(u.getString('email') || '')
    if (email.indexOf('@apex-test.invalid') < 0) continue

    // ===== PROVENIÊNCIA =====
    const nome = String(u.getString('name') || '')
    const carreiras = (() => {
      try {
        return $app.findRecordsByFilter('careers', 'user_id = {:u}', '', 100, 0, { u: uid })
      } catch (_) {
        return []
      }
    })()

    let prova = null
    if (/^QA_FIXTURE/i.test(nome)) prova = 'name:QA_FIXTURE'
    if (prova === null && /^qa[_-]/i.test(email)) prova = 'email:padrao_das_suites'
    if (prova === null) {
      for (let k = 0; k < carreiras.length && prova === null; k++) {
        try {
          const specs = $app.findRecordsByFilter(
            'component_specifications',
            'career_id = {:c}',
            '',
            20,
            0,
            { c: carreiras[k].id },
          )
          for (let s = 0; s < specs.length; s++) {
            if (marcadorFixture(specs[s])) {
              prova = 'spec.origin_history:QA_FIXTURE'
              break
            }
          }
        } catch (_) {}
      }
    }
    if (prova === null) {
      semProveniencia.push(email)
      continue
    }

    try {
      const detalhe = []

      for (let k = 0; k < carreiras.length; k++) {
        const cid = carreiras[k].id

        // 3) demais dependentes da carreira
        for (let d = 0; d < DEPENDENTES_DA_CARREIRA.length; d++) {
          const n = apagarPorCarreira(DEPENDENTES_DA_CARREIRA[d], cid)
          if (n > 0) detalhe.push(DEPENDENTES_DA_CARREIRA[d] + ':' + n)
        }

        // 2) ESPECIFICAÇÕES — ANTES da carreira. `career_id` é obrigatório e
        //    sem cascade: apagar a carreira primeiro deixa a spec órfã e o
        //    delete falha com "required reference". Era ESTA a causa do resíduo.
        const specsDesta = (() => {
          try {
            return $app.findRecordsByFilter(
              'component_specifications',
              'career_id = {:c}',
              '',
              500,
              0,
              { c: cid },
            )
          } catch (_) {
            return []
          }
        })()
        let specsApagadas = 0
        for (let s = 0; s < specsDesta.length; s++) {
          try {
            $app.delete(specsDesta[s])
            specsApagadas++
          } catch (_) {}
        }
        if (specsApagadas > 0) detalhe.push('component_specifications:' + specsApagadas)

        // 4) carreira
        try {
          $app.delete(carreiras[k])
          detalhe.push('careers:1')
        } catch (e) {
          falhas.push(email + ' careers/' + cid + ': ' + String(e).slice(0, 90))
        }
      }

      // última referência por user_id (sessões, entitlements, grants…)
      const COLECOES_USER = [
        'user_play_sessions',
        'user_entitlements',
        'beta_invites',
        'administrative_grants',
        'grant_audit_logs',
        'admin_audit_logs',
        'access_log',
        'rd_projects',
        'official_calendars',
      ]
      for (let k = 0; k < COLECOES_USER.length; k++) {
        try {
          const sobras = $app.findRecordsByFilter(COLECOES_USER[k], 'user_id = {:u}', '', 300, 0, {
            u: uid,
          })
          for (let s = 0; s < sobras.length; s++) {
            try {
              $app.delete(sobras[s])
              detalhe.push(COLECOES_USER[k] + ':1')
            } catch (_) {}
          }
        } catch (_) {}
      }

      // 5) usuário
      $app.delete(u)
      apagados.push(email + ' [' + prova + '] -> ' + detalhe.join(', '))
    } catch (e) {
      falhas.push(email + ': ' + String(e).slice(0, 120))
    }
  }

  // ===== releitura autenticada do estado final =====
  let restantes = 0
  let restantesEmails = []
  try {
    const sobra = $app.findRecordsByFilter('users', 'email ~ "@apex-test.invalid"', '', 200, 0, {})
    restantes = sobra.length
    restantesEmails = sobra.map((x) => String(x.getString('email') || ''))
  } catch (_) {}

  return c.json(200, {
    ok: true,
    apagados: apagados.length,
    falhas: falhas,
    recusados: recusados.length,
    semProveniencia: semProveniencia,
    emails: apagados,
    usuariosRestantes: restantes,
    restantesEmails: restantesEmails,
  })
})
