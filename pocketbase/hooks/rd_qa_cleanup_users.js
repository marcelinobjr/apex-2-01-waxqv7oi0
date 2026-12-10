// pocketbase/hooks/rd_qa_cleanup_users.js
// APEX 2.01 — RD-UI: limpeza dos usuários de fixture de UI/integração.
//
// POST /backend/v1/qa/rd-cleanup-users
//
// PROBLEMA QUE RESOLVE: as suítes de integração criam usuários
// @apex-test.invalid e, se abortarem no meio, podem deixá-los para trás. A rota
// de limpeza geral (rd_qa_cleanup.js) só apaga o que tem marcador QA_FIXTURE em
// coleções específicas, e usuários ficaram de fora.
//
// Esta rota apaga EXCLUSIVAMENTE usuários cujo e-mail termina em
// @apex-test.invalid — domínio que não existe e que só as fixtures usam. Nunca
// toca em usuário real. Antes de apagar, remove os dados dependentes de QA.
//
// Exige: credencial de QA + RD_QA_FIXTURE_CLEANUP ligado (fail-closed).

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

  const apagados = []
  const falhas = []

  // diagnóstico: quais coleções ainda referenciam estes usuários
  const refs = []

  // 1. usuários de fixture
  let usuarios = []
  try {
    usuarios = $app.findRecordsByFilter('users', 'email ~ "@apex-test.invalid"', '', 200, 0, {})
  } catch (e) {
    return c.json(500, { ok: false, error: String(e) })
  }

  for (let i = 0; i < usuarios.length; i++) {
    const u = usuarios[i]
    const uid = u.id
    const email = String(u.getString('email') || '')
    // guarda dupla: só apaga o domínio de fixture
    if (email.indexOf('@apex-test.invalid') < 0) continue

    try {
      // dependentes, na ordem que não quebra referência
      const carreiras = $app.findRecordsByFilter('careers', 'user_id = {:u}', '', 100, 0, {
        u: uid,
      })
      for (const car of carreiras) {
        const cid = car.id
        try {
          const projs = $app.findRecordsByFilter(
            'rd_annual_projects',
            'career_id = {:c}',
            '',
            50,
            0,
            { c: cid },
          )
          for (const p of projs) {
            const ms = $app.findRecordsByFilter(
              'rd_annual_gp_marks',
              'annual_project_id = {:p}',
              '',
              100,
              0,
              { p: p.id },
            )
            for (const m of ms) {
              try {
                $app.delete(m)
              } catch (_) {}
            }
            try {
              $app.delete(p)
            } catch (_) {}
          }
        } catch (_) {}
        try {
          const evs = $app.findRecordsByFilter('season_events', 'career_id = {:c}', '', 200, 0, {
            c: cid,
          })
          for (const e of evs) {
            try {
              $app.delete(e)
            } catch (_) {}
          }
        } catch (_) {}
        try {
          const ses = $app.findRecordsByFilter('seasons', 'career_id = {:c}', '', 20, 0, { c: cid })
          for (const s of ses) {
            try {
              $app.delete(s)
            } catch (_) {}
          }
        } catch (_) {}
        try {
          const sts = $app.findRecordsByFilter('career_state', 'career_id = {:c}', '', 5, 0, {
            c: cid,
          })
          for (const s of sts) {
            try {
              $app.delete(s)
            } catch (_) {}
          }
        } catch (_) {}

        // EVIDÊNCIA INDUSTRIAL: coleção append-only gerada pelo encerramento de
        // GP de fixture. Ela referencia career_id e user_id — sem apagar, o
        // usuário nunca sai ("required reference"). Só é tocada quando o
        // registro pertence a uma carreira de fixture.
        try {
          const evid = $app.findRecordsByFilter(
            'industrial_event_close_evidence',
            'career_id = {:c}',
            '',
            200,
            0,
            { c: cid },
          )
          for (const e of evid) {
            try {
              $app.delete(e)
            } catch (_) {}
          }
        } catch (_) {}
        try {
          $app.delete(car)
        } catch (_) {}
      }
      // VARREDURA GENÉRICA: últimas referências obrigatórias que impedem a
      // exclusão do usuário. Percorre TODAS as coleções que têm user_id e apaga
      // os registros DESTE usuário de fixture, uma vez por coleção.
      const COLECOES_USER = [
        'user_play_sessions',
        'user_entitlements',
        'beta_invites',
        'administrative_grants',
        'grant_audit_logs',
        'admin_audit_logs',
        'access_log',
        'rd_projects',
        'rd_annual_projects',
        'rd_annual_gp_marks',
        'rd_gp_processing_marks',
        'rd_regulation_applications',
        'rd_specification_compliance',
        'component_specifications',
        'car_components',
        'industrial_orders',
        'industrial_cycle_receipts',
        'industrial_activation_marks',
        'industrial_cycle_capacity_logs',
        'industrial_event_close_evidence',
        'industrial_recovery_attempts',
        'career_receipts',
        'facility_projects',
        'team_technical_state',
        'driver_contracts',
        'driver_negotiations',
        'driver_career_records',
        'academy_contracts',
        'seasons',
        'season_events',
        'career_state',
        'careers',
      ]
      for (const nomeCol of COLECOES_USER) {
        try {
          const sobras = $app.findRecordsByFilter(nomeCol, 'user_id = {:u}', '', 300, 0, { u: uid })
          for (const s of sobras) {
            try {
              $app.delete(s)
            } catch (_) {}
          }
        } catch (_) {}
      }

      $app.delete(u)
      apagados.push(email)
    } catch (e) {
      falhas.push(email + ': ' + String(e).slice(0, 80))
    }
  }

  // DETALHE DO BLOQUEIO: antes de tentar apagar, listar quais coleções ainda
  // referenciam o usuário. Sem isso o erro só diz "required reference" e não
  // diz DE ONDE. Esta varredura é a que revela a coleção exata.
  const pendentes = []
  if (usuarios.length > 0) {
    const colecoesComUser = [
      'careers',
      'career_state',
      'seasons',
      'season_events',
      'rd_projects',
      'car_components',
      'facility_projects',
      'team_technical_state',
      'driver_contracts',
      'driver_negotiations',
      'driver_career_records',
      'academy_contracts',
      'rd_annual_projects',
      'component_specifications',
      'industrial_orders',
      'user_play_sessions',
      'official_calendars',
      'access_log',
      'admin_audit_logs',
      'grant_audit_logs',
      'administrative_grants',
      'user_entitlements',
      'rd_gp_processing_marks',
      'rd_regulation_applications',
      'rd_specification_compliance',
      'rd_annual_gp_marks',
      'industrial_cycle_receipts',
      'industrial_activation_marks',
      'industrial_cycle_capacity_logs',
      'industrial_event_close_evidence',
      'industrial_recovery_attempts',
      'career_receipts',
    ]
    for (const u2 of usuarios) {
      for (const nomeCol of colecoesComUser) {
        try {
          const achados = $app.findRecordsByFilter(nomeCol, 'user_id = {:u}', '', 3, 0, {
            u: u2.id,
          })
          if (achados.length > 0) {
            pendentes.push(nomeCol + ':' + achados.length + ' (' + u2.getString('email') + ')')
          }
        } catch (_) {}
      }
    }
  }

  return c.json(200, {
    ok: true,
    apagados: apagados.length,
    falhas: falhas,
    emails: apagados,
    pendentes: pendentes,
  })
})
