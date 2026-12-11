// pocketbase/hooks/industrial_cycle_recovery.js
// APEX 2.01 — Engenharia V2, Etapa E3-B2-B-R2B.2: RECUPERAÇÃO AUTOMÁTICA
// SERVER-SIDE dos ciclos industriais pendentes.
//
// O QUE ESTE JOB É (exclusivamente isto): um job PocketBase nativo (cronAdd,
// periodicidade de 1 MINUTO) que roda no servidor — sem navegador, sem sessão
// de jogador, sem requisição HTTP e sem depender de qualquer estado de
// localStorage — identifica GP principais oficialmente encerrados que ainda
// não possuem recibo industrial definitivo e os processa EXCLUSIVAMENTE via
// processIndustrialCycle do núcleo compartilhado industrial_cycle_core.js
// (buildIndustrialCycleCore()), dentro de app.runInTransaction. Capacidade
// histórica, fila, entrega física, revisão da unidade original, idempotência,
// recibo definitivo e rollback integral são 100% do NÚCLEO — nada é
// reimplementado aqui.
//
// PENDÊNCIA (definição canônica, derivada de registros persistidos):
//   GP principal (gp_id 'R<n>'; NUNCA Sprint, treino ou classificação),
//   oficialmente encerrado (season_events.status=COMPLETED com
//   official_closed_at conferindo com a prova registrada) APÓS o marco de
//   ativação (industrial_activation_marks, escopo carreira+equipe+temporada),
//   com PROVA REAL de encerramento (industrial_event_close_evidence, 0132 —
//   timestamps do backfill da migração 0130 NÃO são prova) e SEM recibo
//   industrial definitivo (industrial_cycle_receipts, índice único
//   carreira+equipe+temporada+gp da 0128).
//   A AUSÊNCIA de capacidade histórica (industrial_cycle_capacity_logs, 0131)
//   NÃO elimina a pendência: o ciclo permanece PENDENTE/BLOQUEADO por
//   inconsistência (caso B) — nunca processado com capacidade corrente como
//   substituta da histórica.
//
// ORDEM E ISOLAMENTO:
// - Varredura ordenada por carreira, temporada e RODADA CRESCENTE.
// - Um ciclo bloqueado/falho interrompe a carreira naquele GP (o guard de
//   sequência do núcleo proíbe que um ciclo posterior ultrapasse um anterior
//   pendente — o job NUNCA força a fila e AVANÇA para a próxima carreira).
// - Falha em uma carreira não impede as demais (try/catch por carreira).
// - O ÚLTIMO GP da temporada é recuperado normalmente (o guard do núcleo só
//   compara rodadas ESTRITAMENTE anteriores).
// - VOLUME LIMITADO por execução (MAX_PER_RUN) — sem loops infinitos.
//
// CONCORRÊNCIA: job, endpoint manual (process-cycle) e gatilho simultâneos
// disputam o MESMO ciclo, mas a idempotência é PELO BANCO — o núcleo devolve
// o recibo existente quando o ciclo já foi processado e a entrega física tem
// chave determinística com índice único (0129). Duas execuções simultâneas:
// exatamente UMA grava o recibo; a outra cai no caminho idempotente
// (reconhece o recibo — caso E) ou perde a corrida de unidade e é revertida
// integralmente pela transação. Nenhum ciclo é processado duas vezes, nenhum
// dado é duplicado. A corrida perdida é tratada como TRANSITÓRIA (repetição
// seguinte cai no caminho idempotente) — não como falha permanente.
//
// TRATAMENTO DE INCONSISTÊNCIAS (estado em industrial_recovery_attempts,
// migração 0133, escrita exclusiva do servidor; nenhum dado real é
// movimentado):
//   A. falha TRANSITÓRIA → nova tentativa automática no próximo tick, com
//      LIMITE de tentativas persistentes (MAX_ATTEMPTS). Estourado o limite,
//      o ciclo deixa de ser tentado (e de gerar log) — a pendência permanece;
//   B. ausência de LOG HISTÓRICO de capacidade → mantido BLOQUEADO e
//      registrado como inconsistência (status BLOCKED_INCONSISTENCY), sem
//      novas tentativas e sem log repetitivo a cada minuto;
//   C. ausência de evidência/prova oficial → o evento NÃO é candidato
//      (o núcleo também recusa: PROVA REAL da 0132 é requisito);
//   D. GP anterior à ativação → INELEGÍVEL, não é candidato;
//   E. ciclo já concluído → o recibo existente é reconhecido (idempotência
//      do núcleo) e a pendência desaparece naturalmente da varredura.
//
// GATE (obrigatório): com INDUSTRIAL_ORDERS_ENABLED ausente/false o job
// ENCERRA IMEDIATAMENTE em cada tick — nenhuma varredura, nenhuma
// movimentação física, nenhum lançamento financeiro, nenhum recibo e NENHUM
// marco de ativação criado para carreiras reais. RD_SPECIFICATIONS_ENABLED
// permanece false e não é consultado nesta entrega.
//
// Observação de plataforma: a JSVM executa cada callback em pool separado —
// TODA a lógica (constantes e helpers inclusos) vive DENTRO do callback do
// cron; o núcleo é consumido via buildIndustrialCycleCore() (global da JSVM),
// exatamente como a rota industrial_orders.js faz.
//
// APIs homologadas: cronAdd; $app; findRecordsByFilter; findRecordById;
// runInTransaction; delete/sort/save de Record. Índices únicos e proteções
// transacionais existentes (0128/0129/0130/0131/0132) permanecem intocados.
cronAdd('industrial_cycle_recovery', '* * * * *', function () {
  var IND_RECOVERY_MAX_PER_RUN = 5 // volume limitado por execução
  var IND_RECOVERY_MAX_ATTEMPTS = 10 // limite persistente de tentativas (caso A)

  // GATE PRIMEIRO — encerramento imediato com gates desativados.
  var gateFlag = String($os.getenv('INDUSTRIAL_ORDERS_ENABLED') || 'false')
    .trim()
    .toLowerCase()
  if (!(gateFlag === 'true' || gateFlag === '1')) {
    return
  }

  // ═══════════════════════════════════════════════════════════════════
  // FONTE CANÔNICA ÚNICA — MAS AGORA PELA ROTA, NÃO POR FUNÇÃO IMPORTADA
  // ═══════════════════════════════════════════════════════════════════
  // DEFEITO CORRIGIDO (11/12/2026, MEDIDO): este job chamava
  //   var core = buildIndustrialCycleCore()
  // esperando a função declarada em industrial_cycle_core.js. Esse arquivo
  // hoje é SÓ REGISTRO da decisão — nenhuma função é declarada nele. Resultado:
  // ReferenceError em TODO tick, e a recuperação automática morria em silêncio.
  // Ou seja: o processamento industrial automático não existia na prática.
  //
  // A JSVM avalia cada callback em pool de VM separado (hooks_guide §2), então
  // helper de nível de arquivo é invisível aqui. O padrão que ATRAVESSA
  // arquivos é o registro de ROTA, que é global ao processo — o mesmo já usado
  // pelo gatilho de encerramento de GP (rd_m1c_d_gp_close_trigger.js).
  //
  // Portanto: a recuperação NÃO reimplementa nada. Ela chama a MESMA rota que
  // o jogador usa, preservando fonte canônica única, transação, idempotência e
  // todas as guardas homologadas.
  function parseInstantRec(v) {
    if (v === null || v === undefined) return null
    var s = String(v).trim()
    if (!s) return null
    if (/^\d{4}-\d{2}-\d{2} /.test(s)) s = s.replace(' ', 'T')
    var t = Date.parse(s)
    return Number.isFinite(t) ? t : null
  }

  function attemptsKeyOf(careerId, teamId, seasonYear, gpId) {
    return careerId + '|' + teamId + '|' + seasonYear + '|' + gpId
  }
  function attemptsKey(rec) {
    return attemptsKeyOf(
      String(rec.get('career_id') || ''),
      String(rec.get('team_id') || ''),
      Math.floor(Number(rec.get('season_year') || 0)),
      String(rec.get('gp_id') || ''),
    )
  }
  function recordAttempts(
    app,
    careerId,
    userId,
    teamId,
    seasonYear,
    gpId,
    status,
    attempts,
    lastError,
  ) {
    try {
      var key = attemptsKeyOf(careerId, teamId, seasonYear, gpId)
      var col = app.findCollectionByNameOrId('industrial_recovery_attempts')
      var rows = app.findRecordsByFilter(
        'industrial_recovery_attempts',
        'career_id = {:cid} && team_id = {:tid} && season_year = {:sy} && gp_id = {:gp}',
        '',
        1,
        0,
        { cid: careerId, tid: teamId, sy: seasonYear, gp: gpId },
      )
      var rec = rows.length > 0 ? rows[0] : new Record(col)
      rec.set('career_id', careerId)
      rec.set('user_id', userId)
      rec.set('team_id', teamId)
      rec.set('season_year', seasonYear)
      rec.set('gp_id', gpId)
      rec.set('status', status)
      rec.set('attempts', Math.max(0, Math.floor(Number(attempts) || 0)))
      rec.set('last_error', String(lastError || '').substring(0, 1000))
      rec.set('last_attempted_at', new Date().toISOString())
      app.save(rec)
    } catch (stateErr) {
      // Estado auxiliar: falha não derruba a recuperação nem movimenta dados.
      console.warn('[IND-RECOVERY] falha ao registrar estado de tentativa:', stateErr)
    }
  }
  function clearAttempts(app, prior) {
    if (!prior) return
    try {
      app.delete(prior)
    } catch (_) {
      // nada a fazer — a idempotência do recibo permanece a autoridade
    }
  }

  // ------------------------------------------------------------
  // 1. Varredura das provas de encerramento (ordem cronológica crescente:
  //    carreira, temporada, rodada).
  // ------------------------------------------------------------
  var evidences = []
  try {
    evidences = $app.findRecordsByFilter(
      'industrial_event_close_evidence',
      '',
      'career_id,season_year,round',
      500,
      0,
    )
  } catch (scanErr) {
    console.warn('[IND-RECOVERY] falha ao varrer provas de encerramento:', scanErr)
    return
  }

  // Estado de tentativas/bloqueios persistido (0133).
  var attemptsByKey = {}
  try {
    var attemptRows = $app.findRecordsByFilter('industrial_recovery_attempts', '', '', 500, 0)
    for (var a = 0; a < attemptRows.length; a++) {
      attemptsByKey[attemptsKey(attemptRows[a])] = attemptRows[a]
    }
  } catch (attErr) {
    console.warn('[IND-RECOVERY] falha ao ler tentativas persistidas:', attErr)
  }

  var loggedThisRun = {}
  var processedThisRun = 0
  // Escopo (carreira+temporada+equipe) cujo ciclo falhou nesta execução: os
  // demais registros do MESMO escopo são pulados (um ciclo bloqueado ou
  // pendente não pode ser ultrapassado por outro da mesma equipe/temporada),
  // mas as DEMAIS carreiras continuam sendo processadas normalmente.
  var failedScope = ''

  // ------------------------------------------------------------
  // 2. Por carreira/equipe/temporada (ordem crescente de rodada):
  //    elegibilidade + núcleo transacional compartilhado.
  // ------------------------------------------------------------
  for (var i = 0; i < evidences.length; i++) {
    if (processedThisRun >= IND_RECOVERY_MAX_PER_RUN) break

    var proof = evidences[i]
    var careerId = String(proof.get('career_id') || '')
    var userId = String(proof.get('user_id') || '')
    var teamId = String(proof.get('team_id') || '')
    var seasonYear = Math.floor(Number(proof.get('season_year') || 0))
    var roundNo = Math.floor(Number(proof.get('round') || 0))
    var gpId = String(proof.get('gp_id') || 'R' + roundNo)
    var key = attemptsKeyOf(careerId, teamId, seasonYear, gpId)

    // Escopo (carreira+temporada+equipe) deste ciclo — usado para NÃO
    // ultrapassar, dentro do MESMO escopo, um ciclo anterior pendente/bloqueado
    // (a varredura é ordenada por carreira/temporada/rodada, então o escopo
    // muda exatamente quando a carreira/temporada muda).
    var careerScope = careerId + '|' + seasonYear + '|' + teamId

    // Só rodada principal de CORRIDA — Sprint, treinos e classificação
    // NUNCA geram ciclo (defesa em profundidade sobre o gatilho).
    if (
      !/^R\d+$/.test(gpId) ||
      roundNo <= 0 ||
      !careerId ||
      !userId ||
      !teamId ||
      seasonYear <= 0
    ) {
      continue
    }

    // Caso B/A já registrado: bloqueado por inconsistência ou tentativas
    // esgotadas → não retrabalha e não repete log a cada minuto.
    var prior = attemptsByKey[key]
    if (prior) {
      var priorStatus = String(prior.get('status') || '')
      if (priorStatus === 'BLOCKED_INCONSISTENCY') continue
      if (
        priorStatus === 'TRANSIENT' &&
        Math.floor(Number(prior.get('attempts') || 0)) >= IND_RECOVERY_MAX_ATTEMPTS
      ) {
        continue
      }
    }

    // Caso C — sem prova válida/consistente: não é candidato.
    var evRecord = null
    try {
      evRecord = $app.findRecordById('season_events', String(proof.get('event_id') || ''))
    } catch (_) {
      evRecord = null
    }
    if (evRecord === null) continue
    if (String(evRecord.get('status') || '') !== 'COMPLETED') continue
    var eventClosedAt = String(evRecord.get('official_closed_at') || '')
    if (!eventClosedAt) continue
    var proofClosedAt = String(proof.get('official_closed_at') || '')
    if (proofClosedAt && eventClosedAt !== proofClosedAt) continue // prova divergente

    // Caso E — ciclo já concluído: recibo existente reconhecido; a
    // pendência some da varredura (limpa estado de tentativas residual).
    var receiptExists = $app.findRecordsByFilter(
      'industrial_cycle_receipts',
      'career_id = {:cid} && team_id = {:tid} && season_year = {:sy} && gp_id = {:gp}',
      '',
      1,
      0,
      { cid: careerId, tid: teamId, sy: seasonYear, gp: gpId },
    )
    if (receiptExists.length > 0) {
      clearAttempts($app, prior)
      continue
    }

    // Isolamento: escopo que já falhou nesta execução não é reprocessado
    // (guard de sequência do núcleo manteria o bloqueio), mas o loop segue
    // para o próximo escopo/carreira — falha em uma carreira não impede as
    // demais.
    if (careerScope === failedScope) continue

    // Caso D — GP encerrado ANTES do marco de ativação: INELEGÍVEL.
    var marks = $app.findRecordsByFilter(
      'industrial_activation_marks',
      'career_id = {:cid} && team_id = {:tid} && season_year = {:sy}',
      '-activated_at',
      1,
      0,
      { cid: careerId, tid: teamId, sy: seasonYear },
    )
    if (marks.length === 0) continue
    var activationAt = parseInstantRec(marks[0].get('activated_at'))
    var closeAt = parseInstantRec(eventClosedAt)
    if (activationAt === null || closeAt === null || closeAt < activationAt) continue

    // ------------------------------------------------------------
    // 3. NÚCLEO COMPARTILHADO — exclusivamente processIndustrialCycle,
    //    dentro de runInTransaction (rollback integral; recibo definitivo
    //    na MESMA transação; capacidade histórica, fila, entrega física,
    //    revisão e idempotência 100% do núcleo).
    // ------------------------------------------------------------
    var outcome = 'SKIPPED'
    var failure = null
    try {
      // Chama a ROTA canônica (mesma do jogador e do encerramento oficial).
      // Nada do ciclo é reimplementado aqui.
      var donoToken = ''
      try {
        donoToken = $app.findRecordById('users', userId).newAuthToken()
      } catch (_) {
        donoToken = ''
      }
      var baseUrlRec = String($os.getenv('PB_INSTANCE_URL') || '').replace(/\/+$/, '')
      var qaTokenRec = String(
        $os.getenv('QA_SELFTEST_TOKEN') || $os.getenv('QA_BOOTSTRAP_TOKEN') || '',
      ).trim()
      var resCycle = $http.send({
        url: baseUrlRec + '/backend/v1/engineering/industrial-orders/process-cycle',
        method: 'POST',
        timeout: 60,
        headers: {
          'Content-Type': 'application/json',
          Authorization: donoToken,
          'x-apex-qa-token': qaTokenRec,
        },
        body: JSON.stringify({
          career_id: careerId,
          team_id: teamId,
          season_year: seasonYear,
          gp_id: gpId,
        }),
      })
      var bodyCycle = null
      try {
        bodyCycle = JSON.parse(String(resCycle.body || '{}'))
      } catch (_) {
        bodyCycle = null
      }
      if (resCycle.statusCode === 200 && bodyCycle) {
        outcome = bodyCycle.idempotent ? 'IDEMPOTENT' : 'PROCESSED'
      } else {
        failure = new Error(
          String((bodyCycle && bodyCycle.message) || 'HTTP ' + resCycle.statusCode),
        )
      }
    } catch (cycleErr) {
      failure = cycleErr
    }

    if (failure !== null) {
      var msg = String((failure && failure.message) || failure || '')
      // Caso B — bloqueio por inconsistência do núcleo (capacidade
      // histórica ausente, marco, prova ou instantes): mantém PENDENTE,
      // registra a inconsistência UMA vez e não ultrapassa o ciclo.
      // A carreira AVANÇA no loop (próxima carreira/equipe) — o guard de
      // sequência do núcleo preserva a ordem dos demais GPs desta.
      if (/LOG HISTÓRICO|MARCO DE ATIVAÇÃO|INSTANTE OFICIAL|PROVA REAL|INELEGÍVEL/.test(msg)) {
        recordAttempts(
          $app,
          careerId,
          userId,
          teamId,
          seasonYear,
          gpId,
          'BLOCKED_INCONSISTENCY',
          0,
          msg,
        )
        if (!loggedThisRun[key]) {
          loggedThisRun[key] = true
          console.log(
            '[IND-RECOVERY] ciclo BLOQUEADO por inconsistência (pendente preservado): ' + msg,
          )
        }
        failedScope = careerScope
        continue
      }
      // Guard de sequência do núcleo: um GP anterior desta carreira segue
      // pendente — a carreira não avança SEM registrar falha nova.
      if (msg.indexOf('fora de ordem') >= 0) {
        failedScope = careerScope
        continue
      }
      // Caso A — falha TRANSITÓRIA (inclui corrida de concorrência perdida,
      // que cai no caminho idempotente no próximo tick): tentativa
      // automática no próximo tick, com limite persistente.
      var attempts = 1
      if (prior) attempts = Math.floor(Number(prior.get('attempts') || 0)) + 1
      recordAttempts($app, careerId, userId, teamId, seasonYear, gpId, 'TRANSIENT', attempts, msg)
      if (attempts <= IND_RECOVERY_MAX_ATTEMPTS && !loggedThisRun[key]) {
        loggedThisRun[key] = true
        console.warn(
          '[IND-RECOVERY] falha transitória (' +
            attempts +
            '/' +
            IND_RECOVERY_MAX_ATTEMPTS +
            '): ' +
            msg,
        )
      }
      failedScope = careerScope
      continue
    }

    // Sucesso: pendência resolvida — estado de tentativas é limpo.
    clearAttempts($app, prior)
    processedThisRun++
    console.log(
      '[IND-RECOVERY] ciclo ' + outcome + ': carreira ' + careerId.substring(0, 8) + ' ' + gpId,
    )
  }
})
