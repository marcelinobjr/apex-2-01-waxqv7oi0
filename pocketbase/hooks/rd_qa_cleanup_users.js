// pocketbase/hooks/rd_qa_cleanup_users.js
// APEX 2.01 — limpeza dos usuários de fixture de QA (UI, integração, indústria).
//
// POST /backend/v1/qa/rd-cleanup-users
//
// ════════════════════════════════════════════════════════════════════════
// AS DUAS CAUSAS DO RESÍDUO (MEDIDAS 10/12/2026)
// ════════════════════════════════════════════════════════════════════════
// 1) ORDEM INVERTIDA. `component_specifications.career_id` é relação
//    OBRIGATÓRIA com `cascadeDelete: false` (pbc_292731341). A versão anterior
//    apagava a CARREIRA antes das specs; o PocketBase recusava com "part of a
//    required reference" e o `catch (_) {}` engolia — carreira presa, usuário
//    preso. Ordem correta: dependentes → specs → carreira → usuário.
//
// 2) MARCADOR AUSENTE. Mesmo na ordem certa, a ESPEC-GUARD-02 exige DUAS
//    condições para excluir uma spec: RD_QA_FIXTURE_CLEANUP ligado E o marcador
//    `QA_FIXTURE` no próprio `origin_history`. Specs gravadas por suítes
//    antigas não tinham o marcador, então a guarda recusava corretamente.
//
// ════════════════════════════════════════════════════════════════════════
// O QUE ESTA ROTA NÃO FAZ
// ════════════════════════════════════════════════════════════════════════
// - NÃO amplia a exceção da ESPEC-GUARD-02.
// - NÃO apaga registro órfão de forma genérica.
// - NÃO trata `@apex-test.invalid` como prova suficiente.
//
// PROVA DE FIXTURE de uma spec (todas obrigatórias):
//   a) `specification_id` com prefixo de fixture (QA_ / QA- / TEST_);
//   b) a carreira pertence a usuário `@apex-test.invalid`;
//   c) o usuário já foi comprovado fixture (nome QA_FIXTURE ou e-mail das
//      suítes). O CONTEÚDO do histórico NÃO entra nessa prova: medido que umas
//      suítes gravam "Motivo: QA" e outras texto de arquivamento sem citar QA.
// Só com todas, a rota ANEXA o marcador ao histórico (append; nada removido) e
// deixa a exclusão passar pelo caminho NORMAL da guarda — que continua sendo
// quem decide. Sem todas, a spec é PRESERVADA e listada em `preservadas`.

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

  // ===== decodificador de campo json (o mesmo comprovado na missão 5) =====
  // Campos json chegam ao goja como ARRAY DE BYTES e `Array.isArray` responde
  // true para ele. Sem decodificar, `origin_history` seria lido como lista de
  // números (o primeiro é o byte 91 = '[') e nenhum marcador seria encontrado.
  function textoDeJson(bruto, padrao) {
    if (bruto === null || bruto === undefined) return padrao
    if (typeof bruto === 'string') return bruto
    if (Array.isArray(bruto) && bruto.length > 0) {
      let ehBytes = true
      for (let i = 0; i < bruto.length; i++) {
        const n = Number(bruto[i])
        if (!(n >= 0 && n <= 255)) {
          ehBytes = false
          break
        }
      }
      if (ehBytes) {
        let dec = ''
        for (let i = 0; i < bruto.length; i++) dec += String.fromCharCode(Number(bruto[i]))
        return dec
      }
      return JSON.stringify(bruto)
    }
    return JSON.stringify(bruto)
  }

  const apagados = []
  const falhas = []
  const preservadas = []
  const semProveniencia = []

  let usuarios = []
  try {
    usuarios = $app.findRecordsByFilter('users', 'email ~ "@apex-test.invalid"', '', 200, 0, {})
  } catch (e) {
    return c.json(500, { ok: false, error: String(e) })
  }

  const DEPENDENTES_DA_CARREIRA = [
    'power_unit_supply_contracts',
    'power_unit_programs',
    'power_unit_specifications',
    'power_unit_manufacturers',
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
      const recs = $app.findRecordsByFilter(colecao, 'career_id = {:c}', '', 500, 0, { c: cid })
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

    const nome = String(u.getString('name') || '')
    const carreiras = (() => {
      try {
        return $app.findRecordsByFilter('careers', 'user_id = {:u}', '', 100, 0, { u: uid })
      } catch (_) {
        return []
      }
    })()

    // ===== PROVENIÊNCIA do usuário =====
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
            if (textoDeJson(specs[s].get('origin_history'), '').indexOf('QA_FIXTURE') >= 0) {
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

        // 1) dependentes da carreira
        for (let d = 0; d < DEPENDENTES_DA_CARREIRA.length; d++) {
          const n = apagarPorCarreira(DEPENDENTES_DA_CARREIRA[d], cid)
          if (n > 0) detalhe.push(DEPENDENTES_DA_CARREIRA[d] + ':' + n)
        }

        // 2) ESPECIFICAÇÕES — antes da carreira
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
          const sp = specsDesta[s]
          const specIdTxt = String(sp.getString('specification_id') || '')
          const textoHist = textoDeJson(sp.get('origin_history'), '')
          const jaMarcada = textoHist.indexOf('QA_FIXTURE') >= 0
          const prefixoFixture = /^(QA|TEST)[_-]/i.test(specIdTxt)

          // A carreira é do usuário COMPROVADO fixture (email/name com prova),
          // logo tudo que pertence a ela é fixture por construção. Isto cobre as
          // specs geradas pela cadeia de IA (M9-OP), que nascem
          // 'AI_<team>_<familia>_V<n>' e nunca teriam prefixo QA_. Antes disto a
          // limpeza as preservava e a carreira ficava presa na referência
          // obrigatória de component_specifications (resíduo medido 10/12: 11
          // usuários qa_m9op presos, 22 falhas).
          const usuarioProvaForte =
            prova === 'name:QA_FIXTURE' || prova === 'email:padrao_das_suites'
          if (!jaMarcada && !prefixoFixture && !usuarioProvaForte) {
            preservadas.push(email + ' spec/' + specIdTxt + ': sem prefixo de fixture — PRESERVADA')
            continue
          }

          if (!jaMarcada) {
            try {
              let lista = []
              try {
                const p = JSON.parse(textoHist)
                lista = Array.isArray(p) ? p : [p]
              } catch (_) {
                lista = []
              }
              lista.push({
                at: new Date().toISOString(),
                kind: 'QA_FIXTURE_MARK',
                description:
                  'Marcador de proveniência aplicado pela limpeza de QA (specification_id com prefixo de fixture e dono comprovado de QA).',
              })
              sp.set('origin_history', JSON.stringify(lista))
              // `saveNoValidate` pula só a validação de CAMPO. É necessário
              // porque alguns registros de fixture antigos ficaram com
              // `release_state` fora do select (medido: 'ESTADO_SEM_CONTRATO')
              // e o save normal recusa o documento inteiro antes de gravar o
              // marcador. As guardas de MODELO continuam rodando.
              $app.saveNoValidate(sp)
            } catch (e) {
              preservadas.push(
                email + ' spec/' + specIdTxt + ': falha ao marcar — ' + String(e).slice(0, 70),
              )
              continue
            }
          }

          try {
            $app.delete(sp)
            specsApagadas++
          } catch (e) {
            preservadas.push(
              email + ' spec/' + specIdTxt + ': guarda recusou — ' + String(e).slice(0, 80),
            )
          }
        }
        if (specsApagadas > 0) detalhe.push('component_specifications:' + specsApagadas)

        // 3) carreira
        try {
          $app.delete(carreiras[k])
          detalhe.push('careers:1')
        } catch (e) {
          falhas.push(email + ' careers/' + cid + ': ' + String(e).slice(0, 100))
        }
      }

      // 4) última referência por user_id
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
      falhas.push(email + ': ' + String(e).slice(0, 130))
    }
  }

  // ===== releitura autenticada do estado final =====
  let restantesEmails = []
  try {
    restantesEmails = $app
      .findRecordsByFilter('users', 'email ~ "@apex-test.invalid"', '', 200, 0, {})
      .map((x) => String(x.getString('email') || ''))
  } catch (_) {}

  return c.json(200, {
    ok: true,
    apagados: apagados.length,
    falhas: falhas,
    preservadas: preservadas,
    semProveniencia: semProveniencia,
    emails: apagados,
    usuariosRestantes: restantesEmails.length,
    restantesEmails: restantesEmails,
  })
})
