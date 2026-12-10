// pocketbase/hooks/industrial_cycle_core.js
// APEX 2.01 — Engenharia V2, Etapa E3-B2-B-R2B.1: NÚCLEO TRANSACIONAL COMPARTILHADO
// do processamento industrial (extraído do handler da rota process-cycle de
// industrial_orders.js, SEM alteração de comportamento).
//
// JSVM (goja) — nenhum import/export de Node: o arquivo define um único global
// `industrialCycleCore`, reutilizável por qualquer callback de hook (rota atual e
// futuro job server-side R2B.2). A JSVM executa cada callback em pool separado —
// o núcleo também é definido/atribuído DENTRO da função de inicialização chamada
// por cada consumidor, seguindo a mesma observação de plataforma de industrial_orders.js.
//
// ASSINATURA COMPARTILHADA (não depende de objeto de requisição HTTP nem de
// autenticação de jogador — dados estruturados):
//
//   processIndustrialCycle(coreApp, params)
//     coreApp → PocketBase app/txApp (o consumidor decide: $app fora da
//               transação ou txApp DENTRO de app.runInTransaction)
//     params  → { careerId, teamId, seasonYear, gpId, userId }
//               - careerId/teamId/gpId: identificadores canônicos já validados
//                 pelo consumidor (equipe gerenciada + temporada corrente);
//               - gpId: 'R<n>' canônico da rodada;
//               - userId: proprietário da carreira (autoria dos registros;
//                 NÃO é autenticação — apenas valor persistido nos campos user_id).
//     Retorno: { receipt, orders, officialEventId, officialClosedAt,
//                capacityProvenance, capacityPoints, consumedPoints, idlePoints }
//     Falhas: lançam BadRequestError/NotFoundError em pt-BR (rollback integral
//     quando chamado dentro de runInTransaction).
//
// PRESERVAÇÃO INTEGRAL DAS PROTEÇÕES (sem alteração de comportamento):
// - Homologação oficial comprovada no SERVIDOR (season_events COMPLETED +
//   results.homologatedResult — RESULT-AUTHORITY-01);
// - Autoridade do encerramento oficial: official_closed_at + prova real em
//   industrial_event_close_evidence (0132 — backfill da 0130 é inelegível);
// - Capacidade histórica de industrial_cycle_capacity_logs (0131) com bloqueio
//   integral da recuperação tardia sem evidência válida — o fallback
//   CURRENT_AT_PROCESSING permanece REMOVIDO e NÃO é reintroduzido;
// - Marco de ativação industrial_activation_marks (0130);
// - Elegibilidade temporal das ordens (evidência server-side de autorização:
//   history.FINANCE_AUTHORIZED ou career_receipts.created — nunca `updated`);
// - Sequência cronológica dos ciclos (guard via industrial_cycle_receipts);
// - Idempotência pelo BANCO (índice único carreira+equipe+temporada+GP;
//   reprocessamento devolve o recibo original intacto);
// - Entrega física com chave determinística (0129) e revisões;
// - Rollback integral em qualquer falha (transação do consumidor);
// - Recibo industrial definitivo na MESMA transação;
// - Ciclo sem ordens elegíveis ⇒ recibo com produção zero.
// API suportada: findRecordsByFilter/findByFilter/save/findCollectionByNameOrId
// (resolvidas por duck-typing em resolveAppRecord).
// ============================================================

function buildIndustrialCycleCore() {
  // --- tabelas canônicas (espelho EXATO de industrialPolicy.ts / economyComponentCosts.ts) ---
  var FAMILIES = [
    'floor',
    'diffuser',
    'brakes',
    'front_wing',
    'rear_wing',
    'gearbox',
    'sidepods',
    'suspension',
  ]
  var FAB_POINTS = {
    floor: 4,
    diffuser: 3,
    brakes: 1,
    front_wing: 2,
    rear_wing: 2,
    gearbox: 6,
    sidepods: 3,
    suspension: 2,
  }
  var REV_POINTS = {
    floor: 2,
    diffuser: 2,
    brakes: 1,
    front_wing: 1,
    rear_wing: 1,
    gearbox: 3,
    sidepods: 2,
    suspension: 1,
  }
  // E3-B1: rótulos canônicos das famílias (component_name da unidade física).
  var FAMILY_LABELS = {
    floor: 'Assoalho',
    diffuser: 'Difusor',
    brakes: 'Freios',
    front_wing: 'Asa Dianteira',
    rear_wing: 'Asa Traseira',
    gearbox: 'Câmbio',
    sidepods: 'Pontonas',
    suspension: 'Suspensão',
  }
  // Máquina de estados canônica (espelho de industrialStates.ts).
  var TRANSITIONS = {
    AGUARDANDO_AUTORIZACAO: ['NA_FILA', 'CANCELADA'],
    NA_FILA: ['EM_EXECUCAO', 'CANCELADA'],
    EM_EXECUCAO: ['CONCLUIDA', 'CANCELADA'],
    CONCLUIDA: [],
    CANCELADA: [],
  }
  var PROCESSING_WINDOW_MS = 5 * 60 * 1000

  function industrialEnabled() {
    var flag = String($os.getenv('INDUSTRIAL_ORDERS_ENABLED') || 'false')
      .trim()
      .toLowerCase()
    return flag === 'true' || flag === '1'
  }

  function asObject(v) {
    if (v && typeof v === 'object' && !Array.isArray(v)) return v
    try {
      var p = JSON.parse(String(v || '{}'))
      return p && typeof p === 'object' && !Array.isArray(p) ? p : {}
    } catch (_) {
      return {}
    }
  }

  function asArray(v) {
    if (Array.isArray(v)) return v
    try {
      var p = JSON.parse(String(v || '[]'))
      return Array.isArray(p) ? p : []
    } catch (_) {
      return []
    }
  }

  // Duck-typing de app/txApp: findRecordsByFilter, findRecordById e
  // findCollectionByNameOrId estão nos dois níveis da API do PocketBase, mas a
  // JSVM não expõe Object.keys em protótipos Go — resolve o método presente.
  function resolveAppRecord(app) {
    var methods = ['findRecordsByFilter', 'findRecordById', 'findCollectionByNameOrId']
    var found = {}
    for (var m = 0; m < methods.length; m++) {
      var name = methods[m]
      if (typeof app[name] === 'function') {
        found[name] = app[name].bind(app)
        continue
      }
      // Alguns envelopes (proxies de transação) expõem o app em .app/.txApp.
      var inner = app.app || app.txApp
      if (inner && typeof inner[name] === 'function') {
        found[name] = inner[name].bind(inner)
        continue
      }
      throw new Error(
        'Método ' + name + ' indisponível no app/txApp informado ao núcleo industrial.',
      )
    }
    return found
  }

  // Hash determinístico (djb2) para o serial único da unidade fabricada.
  function hash32(s) {
    var h = 5381
    for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0
    return (h >>> 0).toString(16).toUpperCase()
  }

  // E3-A3-R1 (CORREÇÃO 1): SEM fallback arbitrário de nível 1. O nível só é
  // válido quando está efetivamente REGISTRADO em career_state.facilities_state
  // (campos factory e industrial_structure, inteiros 1..5). Na ausência de um
  // nível válido registrado, o processamento é BLOQUEADO com mensagem em pt-BR:
  // a capacidade NUNCA sai de suposição (nem 1, nem 3, nem qualquer default).
  // Os níveis registrados e a fórmula C = 2 + Fábrica + Estrutura Industrial
  // permanecem intocados. facilities_state só é válido para a equipe
  // gerenciada (já garantido antes da chamada).
  function facilityLevel(fac, aliases) {
    for (var i = 0; i < aliases.length; i++) {
      var v = fac[aliases[i]]
      if (v === null || v === undefined || v === '') continue
      var n = Number(v)
      if (Number.isFinite(n) && Number.isInteger(n) && n >= 1 && n <= 5) return n
    }
    return null // NENHUM nível válido registrado — bloquear, não supor
  }

  // Capacidade canônica da E1 (inalterada): C = 2 + Fábrica + Estrutura Industrial.
  // Lança BadRequestError quando um nível não está registrado em facilities_state.
  function computeCapacity(stateRec) {
    var fac = asObject(stateRec.get('facilities_state'))
    var factory = facilityLevel(fac, ['factory', 'factoryLevel'])
    if (factory === null) {
      throw new BadRequestError(
        'Nível de FÁBRICA não registrado em facilities_state — processamento industrial ' +
          'bloqueado: a capacidade não é assumida por suposição. Registre o nível da ' +
          'instalação antes de processar o ciclo produtivo.',
      )
    }
    var industrial = facilityLevel(fac, ['industrial_structure', 'industrialStructure'])
    if (industrial === null) {
      throw new BadRequestError(
        'Nível de ESTRUTURA INDUSTRIAL não registrado em facilities_state — processamento ' +
          'industrial bloqueado: a capacidade não é assumida por suposição. Registre o ' +
          'nível da instalação antes de processar o ciclo produtivo.',
      )
    }
    return 2 + factory + industrial
  }

  function loadState(app, cid) {
    var states = app.findRecordsByFilter('career_state', 'career_id = {:cid}', '', 1, 0, {
      cid: cid,
    })
    if (states.length === 0) {
      throw new NotFoundError('Estado da carreira (career_state) não encontrado.')
    }
    return states[0]
  }

  function receiptDto(rec) {
    return {
      id: rec.get('id'),
      cycleKey: String(rec.get('cycle_key') || ''),
      capacityPoints: Number(rec.get('capacity_points') || 0),
      consumedPoints: Number(rec.get('consumed_points') || 0),
      idlePoints: Number(rec.get('idle_points') || 0),
      processedOrderIds: asArray(rec.get('processed_order_ids')).map(String),
    }
  }

  function orderDto(rec) {
    return {
      id: rec.get('id'),
      idempotencyKey: String(rec.get('idempotency_key') || ''),
      state: String(rec.get('state') || ''),
      financeState: String(rec.get('finance_state') || ''),
      unitCostAuthorized: Number(rec.get('unit_cost_authorized') || 0),
      totalCostAuthorized: Number(rec.get('total_cost_authorized') || 0),
      pointsRequired: Number(rec.get('points_required') || 0),
      unitProgress: asArray(rec.get('unit_progress')),
    }
  }

  function appendHistory(current, event) {
    var history = asArray(current)
    history.push(event)
    return history
  }

  // -----------------------------------------------------------------
  // E3-B2-B-R1 — PROTEÇÕES TEMPORAIS DO CICLO INDUSTRIAL (helpers).
  // Toda a evidência temporal vem de registros PERSISTIDOS gravados pelo
  // SERVIDOR: nunca o campo `updated`, nunca horário informado pelo cliente.
  // -----------------------------------------------------------------
  function parseInstant(v) {
    if (v === null || v === undefined) return null
    var s = String(v).trim()
    if (!s) return null
    // DateTime do PocketBase serializa com espaço: normalizar para ISO parseável.
    if (/^\d{4}-\d{2}-\d{2} /.test(s)) s = s.replace(' ', 'T')
    var t = Date.parse(s)
    return Number.isFinite(t) ? t : null
  }

  // Instante OFICIAL persistido do encerramento do GP (season_events).
  function officialCloseInstant(ev) {
    return parseInstant(ev.get('official_closed_at'))
  }

  // Registro canônico da AUTORIZAÇÃO FINANCEIRA da ordem, em ordem de
  // preferência:
  //   1) evento FINANCE_AUTHORIZED do histórico da ordem — gravado pelo
  //      SERVIDOR na autorização E3-A1, na MESMA transação do débito;
  //   2) recibo canônico career_receipts (finance_entry_id → created, que é
  //      autodate do SERVIDOR no ato da autorização).
  // Nunca `updated` (mutável) e nunca parâmetro do cliente.
  function authorizedInstant(app, ord) {
    var hist = asArray(ord.get('history'))
    for (var i = hist.length - 1; i >= 0; i--) {
      var e = hist[i]
      if (e && e.kind === 'FINANCE_AUTHORIZED' && parseInstant(e.at) !== null) {
        return { at: parseInstant(e.at), source: 'history:FINANCE_AUTHORIZED' }
      }
    }
    var entryId = String(ord.get('finance_entry_id') || '')
    if (entryId) {
      var recs = app.findRecordsByFilter('career_receipts', 'idempotency_key = {:k}', '', 1, 0, {
        k: entryId,
      })
      if (recs.length > 0) {
        var t = parseInstant(recs[0].get('created'))
        if (t !== null) return { at: t, source: 'career_receipts.created' }
      }
    }
    return null
  }

  // -----------------------------------------------------------------
  // E3-A3-R1 (CORREÇÃO 2): HOMOLOGAÇÃO OFICIAL COMPROVADA NO SERVIDOR.
  // O parâmetro official_close enviado pelo cliente NÃO é aceito como prova.
  // O backend consulta o registro canônico de encerramento oficial do GP no
  // próprio banco: season_events da carreira/temporada, exigindo
  //   status = 'COMPLETED' (evento encerrado) E
  //   results.homologatedResult presente (RESULT-AUTHORITY-01 — homologação
  //   canônica da corrida oficial, gravada pelo fechamento do GP em
  //   teamManagement.ts). A homologação deve ser de RACE (o campo
  //   homologatedSprintResult cobre Sprint; treino/classificação nunca geram
  //   homologação de corrida). Sem esse registro canônico, o ciclo é RECUSADO —
  //   o cliente não dispara o processamento industrial arbitrariamente.
  // -----------------------------------------------------------------
  function homologationOfficial(app, cid, sy, gp) {
    // gp_id chega como identificador canônico do GP (ex.: 'R3', 'R12');
    // casa com season_events.round (número) da carreira/temporada.
    var roundNo = null
    var m = /^R(\d+)$/.exec(String(gp))
    if (m) roundNo = Math.floor(Number(m[1]))
    if (roundNo === null || !Number.isFinite(roundNo) || roundNo <= 0) {
      throw new BadRequestError(
        'gp_id inválido para o ciclo produtivo: use o identificador canônico da rodada (ex.: R3).',
      )
    }
    var seasons = app.findRecordsByFilter(
      'seasons',
      'career_id = {:cid} && year = {:sy}',
      '',
      1,
      0,
      { cid: cid, sy: sy },
    )
    if (seasons.length === 0) {
      throw new NotFoundError(
        'Temporada ' + sy + ' não encontrada no calendário oficial desta carreira.',
      )
    }
    var seasonId = String(seasons[0].get('id') || '')
    var events = app.findRecordsByFilter(
      'season_events',
      'season_id = {:sid} && round = {:rd}',
      '',
      1,
      0,
      { sid: seasonId, rd: roundNo },
    )
    if (events.length === 0) {
      throw new NotFoundError(
        'Evento do GP ' + gp + ' não encontrado no calendário oficial da temporada ' + sy + '.',
      )
    }
    var ev = events[0]
    if (String(ev.get('status') || '') !== 'COMPLETED') {
      throw new BadRequestError(
        'O GP ' +
          gp +
          ' ainda NÃO foi encerrado oficialmente ' +
          '(status atual: ' +
          (String(ev.get('status') || '—') || '—') +
          '). ' +
          'O ciclo produtivo só é processado após a homologação oficial da corrida.',
      )
    }
    var evResults = asObject(ev.get('results'))
    var homologated = asObject(evResults.homologatedResult)
    var hasHomologated = Object.keys(homologated).length > 0
    if (!hasHomologated) {
      throw new BadRequestError(
        'O GP ' +
          gp +
          ' não possui homologação oficial de resultado (RESULT-AUTHORITY-01) ' +
          'registrada — treino, classificação ou corrida não homologada NÃO autorizam o ' +
          'ciclo produtivo.',
      )
    }
    return { ev: ev, seasonId: seasonId, roundNo: roundNo }
  }

  // ===================================================================
  // NÚCLEO: processIndustrialCycle(app, params) — 100% server-side.
  // Deve ser executado DENTRO de app.runInTransaction (rollback integral).
  // ===================================================================
  function processIndustrialCycle(app, params) {
    var api = resolveAppRecord(app)
    var careerId = String(params.careerId || '').trim()
    var teamId = String(params.teamId || '').trim()
    var seasonYear = Math.floor(Number(params.seasonYear || 0))
    var gpId = String(params.gpId || '')
      .trim()
      .toUpperCase()
    var userId = String(params.userId || '')

    if (!careerId) throw new BadRequestError('career_id é obrigatório.')
    if (!teamId) throw new BadRequestError('team_id é obrigatório.')
    if (!Number.isInteger(seasonYear) || seasonYear <= 0) {
      throw new BadRequestError('season_year deve ser um ano inteiro válido.')
    }
    if (!gpId) throw new BadRequestError('gp_id é obrigatório (identificador canônico do GP).')
    if (!userId) throw new BadRequestError('userId (proprietário da carreira) é obrigatório.')

    var homologation = homologationOfficial(app, careerId, seasonYear, gpId)
    var officialEvent = homologation.ev
    var officialSeasonId = homologation.seasonId
    var officialRoundNo = homologation.roundNo
    var officialEventId = String(officialEvent.get('id') || '')

    var state = loadState(app, careerId)

    var shortCareer = careerId.substring(0, 8)
    var shortTeam = teamId.substring(0, 6).toUpperCase()
    var cycleKey =
      'IND-' + shortCareer + '-' + seasonYear + '-' + shortTeam + '-' + gpId.toUpperCase()

    var now = new Date().toISOString()
    var receiptsCol = api.findCollectionByNameOrId('industrial_cycle_receipts')

    // IDEMPOTÊNCIA DO CICLO (índice único carreira+equipe+temporada+GP):
    // reprocessar o MESMO GP devolve o recibo existente SEM capacidade nova.
    var existing = app.findRecordsByFilter(
      'industrial_cycle_receipts',
      'cycle_key = {:k}',
      '',
      1,
      0,
      { k: cycleKey },
    )
    if (existing.length > 0) {
      return {
        idempotent: true,
        noopReason:
          'Ciclo produtivo deste GP já foi processado — recibo existente devolvido intacto.',
        receipt: receiptDto(existing[0]),
        orders: [],
        officialEventId: officialEventId,
        officialClosedAt: officialEvent.get('official_closed_at') || '',
        capacityProvenance: '',
        capacityPoints: 0,
        consumedPoints: 0,
        idlePoints: 0,
      }
    }

    // ===================================================================
    // E3-B2-B-R1 — PROTEÇÕES TEMPORAIS DO CICLO (DENTRO DA TRANSAÇÃO).
    // Toda verificação temporal/sequencial acontece na MESMA transação do
    // processamento (rollback integral em qualquer bloqueio) e usa apenas
    // registros persistidos gravados pelo SERVIDOR — chamada manual ao
    // endpoint não contorna nenhuma delas.
    // ===================================================================

    // [PROTEÇÃO 2 — MARCO DE ATIVAÇÃO] Escopo carreira+equipe+temporada,
    // persistido e escrito EXCLUSIVAMENTE pelo servidor (RLS de escrita nula).
    // A simples existência de evento COMPLETED com resultado homologado NÃO
    // autoriza recuperação de capacidade de época em que a Engenharia V2
    // estava DESATIVADA: sem marco vigente, o ciclo é bloqueado.
    var marks = app.findRecordsByFilter(
      'industrial_activation_marks',
      'career_id = {:cid} && team_id = {:tid} && season_year = {:sy}',
      '-activated_at',
      1,
      0,
      { cid: careerId, tid: teamId, sy: seasonYear },
    )
    if (marks.length === 0) {
      console.log(
        '[IND-TEMPORAL] Inconsistência registrada: ciclo do GP ' +
          gpId +
          ' sem MARCO DE ATIVAÇÃO persistido (carreira ' +
          shortCareer +
          ').',
      )
      throw new BadRequestError(
        'Ciclo industrial bloqueado: a Engenharia V2 não possui MARCO DE ATIVAÇÃO ' +
          'persistido para esta carreira/equipe/temporada. GPs encerrados antes da ' +
          'ativação não podem ser processados retroativamente — a existência de ' +
          'resultado homologado não autoriza a recuperação de capacidade de época ' +
          'em que o sistema estava desativado.',
      )
    }
    var activationAt = parseInstant(marks[0].get('activated_at'))

    // [PROTEÇÃO 1 — BLOQUEIO DE PRODUÇÃO RETROATIVA] O instante oficial do
    // encerramento vem de season_events.official_closed_at (gravado pelo
    // SERVIDOR no fechamento homologado — nunca `updated`, nunca horário do
    // cliente). Sem evidência temporal válida: bloqueio + inconsistência
    // registrada em pt-BR.
    var officialCloseAt = officialCloseInstant(officialEvent)
    if (officialCloseAt === null) {
      console.log(
        '[IND-TEMPORAL] Inconsistência registrada: GP ' +
          gpId +
          ' encerrado sem INSTANTE OFICIAL persistido (official_closed_at vazio).',
      )
      throw new BadRequestError(
        'Ciclo industrial bloqueado: o encerramento oficial do GP ' +
          gpId +
          ' não possui INSTANTE OFICIAL persistido (season_events.official_closed_at). ' +
          'Na ausência de evidência temporal válida o processamento é recusado e a ' +
          'inconsistência fica registrada — produção retroativa não é permitida.',
      )
    }
    if (activationAt === null || officialCloseAt < activationAt) {
      throw new BadRequestError(
        'Ciclo industrial bloqueado: o GP ' +
          gpId +
          ' foi encerrado oficialmente ANTES ' +
          'do marco de ativação da Engenharia V2 desta temporada — processamento ' +
          'retroativo de época desativada é proibido.',
      )
    }

    // [PROTEÇÃO 3 — SEQUÊNCIA CRONOLÓGICA] Um ciclo posterior não pode
    // ultrapassar um ciclo anterior oficialmente encerrado, elegível (dentro
    // do marco de ativação) e ainda PENDENTE (sem recibo industrial). Escopo
    // da mesma temporada (transição entre temporadas não é escopo desta
    // entrega). O recibo — não localStorage — é a autoridade de pendências.
    // O ÚLTIMO GP da temporada não é impedido: o guard só compara rodadas
    // ESTRITAMENTE anteriores à rodada atual.
    var blockedByRound = null
    var roundMatch = /^R(\d+)$/i.exec(String(gpId || ''))
    var currentRoundNo = roundMatch ? parseInt(roundMatch[1], 10) : NaN
    if (Number.isInteger(currentRoundNo) && currentRoundNo > 1) {
      var closedEvents = app.findRecordsByFilter(
        'season_events',
        "career_id = {:cid} && season_id = {:sid} && status = 'COMPLETED' && round < {:r} && official_closed_at != ''",
        'round',
        250,
        0,
        { cid: careerId, sid: officialSeasonId, r: currentRoundNo },
      )
      for (var e = 0; e < closedEvents.length; e++) {
        var evGuard = closedEvents[e]
        var evClose = parseInstant(evGuard.get('official_closed_at'))
        if (evClose === null) continue
        if (activationAt !== null && evClose < activationAt) continue // pré-ativação: elegível nunca mais
        var evGp = 'R' + Math.floor(Number(evGuard.get('round') || 0))
        var done = app.findRecordsByFilter(
          'industrial_cycle_receipts',
          'career_id = {:cid} && team_id = {:tid} && season_year = {:sy} && gp_id = {:gp}',
          '',
          1,
          0,
          { cid: careerId, tid: teamId, sy: seasonYear, gp: evGp },
        )
        if (done.length === 0) {
          blockedByRound = evGp
          break
        }
      }
    }
    if (blockedByRound !== null) {
      throw new BadRequestError(
        'Ciclo industrial fora de ordem: o GP ' +
          blockedByRound +
          ' já foi encerrado ' +
          'oficialmente e continua PENDENTE de ciclo industrial. Recupere primeiro o ' +
          'ciclo de ' +
          blockedByRound +
          ' — um ciclo posterior não pode ultrapassar um ' +
          'ciclo anterior oficialmente encerrado, elegível e ainda pendente.',
      )
    }

    // [PROTEÇÃO 4 — CAPACIDADE HISTÓRICA] E3-B2-B-R2A: o fallback de capacidade
    // corrente em recuperação tardia foi ELIMINADO. A capacidade consumida por
    // um ciclo é EXCLUSIVAMENTE a comprovada por registro persistido gravado
    // pelo SERVIDOR em industrial_cycle_capacity_logs (migração 0131):
    //   - log com evidência válida (OFFICIAL_CLOSE_CAPTURE ou
    //     PROCESS_CYCLE_AT_OFFICIAL_CLOSE): sua capacidade é IMUTÁVEL —
    //     ampliações posteriores de instalações, reprocessamento, recarga de
    //     página, retomada da carreira ou outro dispositivo NÃO a alteram;
    //   - ciclo processado NA JANELA do encerramento (≤ 5 min), prova real
    //     gravada e log ainda não capturado: a capacidade corrente É a do
    //     encerramento e o próprio ciclo a registra como evidência;
    //   - ciclo RECUPERADO SEM log histórico válido: BLOQUEIO INTEGRAL —
    //     nenhuma suposição, nenhum nível inventado, nenhum ponto consumido,
    //     nenhuma movimentação física, nenhum recibo definitivo. A pendência
    //     permanece e a inconsistência é registrada em pt-BR.
    var processedAt = Date.parse(now)
    var delayedRecovery = processedAt - officialCloseAt > PROCESSING_WINDOW_MS

    // [E3-B2-B-R2A — PROVA REAL DE ENCERRAMENTO] O instante oficial só é
    // evidência quando acompanhado do registro de prova (migração 0132),
    // gravado pelo SERVIDOR na primeira fixação de official_closed_at.
    // Eventos preenchidos pelo backfill da 0130 (instante da MIGRAÇÃO, não do
    // encerramento real) NÃO têm prova → INELEGÍVEIS para produção retroativa.
    var closeEvidence = app.findRecordsByFilter(
      'industrial_event_close_evidence',
      'event_id = {:eid}',
      '',
      1,
      0,
      { eid: officialEventId },
    )
    if (closeEvidence.length === 0) {
      console.log(
        '[IND-TEMPORAL] Inconsistência registrada: GP ' +
          gpId +
          ' (carreira ' +
          shortCareer +
          ') sem PROVA REAL de encerramento (industrial_event_close_evidence) — ' +
          'instante proveniente de backfill da migração 0130 não é evidência do ' +
          'encerramento real; evento INELEGÍVEL para produção retroativa.',
      )
      throw new BadRequestError(
        'Ciclo industrial bloqueado: o GP ' +
          gpId +
          ' não possui PROVA REAL de encerramento oficial registrada pelo servidor ' +
          '(industrial_event_close_evidence). O instante persistido em ' +
          'season_events.official_closed_at provém do backfill da migração 0130 e NÃO ' +
          'comprova o encerramento real do GP — sem evidência suficiente, o evento é ' +
          'INELEGÍVEL para produção retroativa: nenhum ponto é consumido, nenhum ' +
          'componente é movimentado e nenhum recibo definitivo é registrado. O ' +
          'resultado esportivo homologado segue intacto.',
      )
    }

    var capLogs = app.findRecordsByFilter(
      'industrial_cycle_capacity_logs',
      'career_id = {:cid} && team_id = {:tid} && season_year = {:sy} && gp_id = {:gp}',
      '-created',
      1,
      0,
      { cid: careerId, tid: teamId, sy: seasonYear, gp: gpId },
    )
    var histLog = capLogs.length > 0 ? capLogs[0] : null
    var histCapacity = 0
    if (histLog !== null) {
      var fl = Math.floor(Number(histLog.get('factory_level') || 0))
      var il = Math.floor(Number(histLog.get('industrial_structure_level') || 0))
      var logCap = Math.floor(Number(histLog.get('capacity_points') || 0))
      // Validade integral: níveis registrados 1..5 e capacidade compatível com a
      // fórmula canônica C = 2 + Fábrica + Estrutura Industrial. Registro sem
      // níveis válidos (nunca deveria existir) NÃO é evidência.
      var formula = 2 + fl + il
      if (fl >= 1 && fl <= 5 && il >= 1 && il <= 5 && logCap > 0 && logCap === formula) {
        histCapacity = logCap
      }
    }
    var capacity = 0
    var capacityProvenance = ''
    if (histCapacity > 0) {
      // Capacidade HISTÓRICA comprovada — o estado corrente das instalações é
      // IRRELEVANTE para este ciclo (imutabilidade da evidência).
      capacity = histCapacity
      var evSource = String(histLog.get('evidence_source') || '')
      capacityProvenance =
        'HISTORICAL_EVIDENCE (' +
        (evSource || 'registro persistido') +
        ') — capacidade vigente NO encerramento oficial do GP ' +
        gpId +
        ', registrada pelo servidor em industrial_cycle_capacity_logs; imutável a ' +
        'ampliações posteriores de instalações, reprocessamento ou recuperação.'
    } else if (!delayedRecovery) {
      // Janela do encerramento, com prova real gravada: a capacidade corrente É
      // a do encerramento. O ciclo registra essa evidência adiante (antes do
      // recibo), completando a captura que a gravação do evento não fez.
      capacity = computeCapacity(state)
      capacityProvenance =
        'CURRENT_AT_OFFICIAL_CLOSE — processado na janela do encerramento oficial ' +
        '(prova real gravada); níveis vigentes registrados em ' +
        'industrial_cycle_capacity_logs nesta transação.'
    } else {
      // Recuperação tardia SEM evidência histórica válida — BLOQUEIO INTEGRAL.
      // Nada é consumido, movimentado ou recebido; a transação é revertida e a
      // pendência industrial permanece para reprocessamento com evidência.
      console.log(
        '[IND-TEMPORAL] Inconsistência registrada: ciclo do GP ' +
          gpId +
          ' (carreira ' +
          shortCareer +
          ') sem LOG HISTÓRICO de capacidade válido — recuperação tardia bloqueada ' +
          'sem fallback de capacidade corrente (E3-B2-B-R2A).',
      )
      throw new BadRequestError(
        'Ciclo industrial bloqueado: o GP ' +
          gpId +
          ' não possui LOG HISTÓRICO de capacidade registrado pelo servidor ' +
          '(industrial_cycle_capacity_logs) comprovando os níveis de Fábrica e ' +
          'Estrutura Industrial vigentes no instante do encerramento oficial. Sem ' +
          'essa evidência a capacidade histórica NÃO é assumida por suposição: ' +
          'nenhum ponto é consumido, nenhum componente é movimentado e nenhum ' +
          'recibo definitivo é registrado. A pendência permanece e o resultado ' +
          'esportivo homologado segue intacto. (Se o encerramento ocorreu com a ' +
          'Engenharia V2 desativada ou antes da captura automática, o evento é ' +
          'INELEGÍVEL para produção retroativa.)',
      )
    }
    var capacityEvidenceAtClose = histCapacity > 0
    var remaining = capacity
    var consumedTotal = 0

    // Fila autorizada: SEM autorização financeira a ordem NÃO consome
    // capacidade (finance_state = AUTORIZADA — nada é simulado na E2).
    var orders = app.findRecordsByFilter(
      'industrial_orders',
      "career_id = {:cid} && team_id = {:tid} && season_year = {:sy} && finance_state = 'AUTORIZADA' && (state = 'NA_FILA' || state = 'EM_EXECUCAO')",
      'queue_priority,id',
      500,
      0,
      { cid: careerId, tid: teamId, sy: seasonYear },
    )

    var processedIds = []
    var resultsOut = []
    var orderSummaries = []

    for (var idx = 0; idx < orders.length; idx++) {
      var ord = orders[idx]
      var orderId = ord.get('id')
      var op = String(ord.get('operation') || '')
      var componentType = String(ord.get('component_type') || '')
      // E3-B2-A (defesa em profundidade): ordem emergencial NUNCA é processada
      // pela fila convencional — ela nasce CONCLUIDA com entrega física imediata
      // na rota /emergency. O filtro da consulta já exclui (só NA_FILA/
      // EM_EXECUCAO); este guard rejeita explicitamente qualquer desvio.
      if (op === 'EMERGENCY_FABRICATION') {
        throw new BadRequestError(
          'Ordem emergencial não pode ser processada pelo ciclo produtivo convencional ' +
            '(rota process-cycle): ela é CONCLUÍDA na própria rota /emergency.',
        )
      }
      if (FAMILIES.indexOf(componentType) < 0) {
        throw new BadRequestError(
          'Ordem industrial corrompida (família inválida): ' + componentType + '.',
        )
      }
      // [PROTEÇÃO 1 — por ordem] A ordem só consome a capacidade deste GP se a
      // AUTORIZAÇÃO FINANCEIRA for ANTERIOR ao encerramento oficial dele
      // (registro canônico: history.FINANCE_AUTHORIZED gravado pelo SERVIDOR na
      // E3-A1, ou career_receipts.created — nunca `updated`, nunca o cliente).
      var authEvidence = authorizedInstant(app, ord)
      if (authEvidence === null) {
        console.log(
          '[IND-TEMPORAL] Inconsistência registrada: ordem ' +
            orderId +
            ' sem registro canônico de autorização financeira.',
        )
        throw new BadRequestError(
          'Ordem industrial ' +
            orderId +
            ' sem registro canônico de autorização ' +
            'financeira (histórico FINANCE_AUTHORIZED ou recibo career_receipts). ' +
            'Sem evidência temporal válida a ordem não pode participar do ciclo — ' +
            'inconsistência registrada e processamento bloqueado (rollback integral).',
        )
      }
      if (authEvidence.at >= officialCloseAt) {
        // Ordem autorizada APÓS o encerramento do GP: NÃO consome a capacidade
        // deste ciclo (ex.: nova fabricação autorizada depois de Mônaco
        // encerrado não pode consumir a capacidade de Mônaco). Permanece na
        // fila para o próximo GP elegível. Recibo definitivo segue com
        // produção zero — capacidade ociosa não é reprocessável depois.
        resultsOut.push({
          orderId: orderId,
          kind: op === 'REVISION' ? 'REVISION' : 'FABRICATION',
          componentType: componentType,
          requestedPoints: 0,
          consumedPoints: 0,
          pendingPoints: 0,
          completedUnits: 0,
          completed: false,
          skipped: true,
          reason:
            'Autorizada financeiramente APÓS o encerramento oficial do GP ' +
            gpId +
            ' — não consome a capacidade deste ciclo; permanece na fila para o ' +
            'próximo GP elegível.',
        })
        orderSummaries.push({
          id: orderId,
          state: String(ord.get('state') || ''),
          pointsConsumed: Math.max(0, Math.floor(Number(ord.get('points_consumed') || 0))),
          pointsRequired: Math.max(0, Math.floor(Number(ord.get('points_required') || 0))),
          completedUnits: Math.max(0, Math.floor(Number(ord.get('quantity_completed') || 0))),
        })
        continue
      }
      var kind = op === 'REVISION' ? 'REVISION' : 'FABRICATION'
      var unitPoints = kind === 'REVISION' ? REV_POINTS[componentType] : FAB_POINTS[componentType]
      var qty = Math.max(1, Math.floor(Number(ord.get('quantity_requested') || 1)))
      var pointsRequiredTotal = Number(ord.get('points_required') || unitPoints * qty)
      var consumedBefore = Math.max(0, Math.floor(Number(ord.get('points_consumed') || 0)))
      var orderRemaining = pointsRequiredTotal - consumedBefore
      if (orderRemaining <= 0) continue

      var consume = Math.min(orderRemaining, Math.max(0, remaining))
      var consumedAfter = consumedBefore + consume
      remaining -= consume
      consumedTotal += consume

      var prevState = String(ord.get('state') || '')
      var newState = prevState
      if (consume > 0 && prevState === 'NA_FILA') newState = 'EM_EXECUCAO'
      var finished = orderRemaining - consume === 0
      if (finished) newState = 'CONCLUIDA'
      // E3-B1-R1 (CORREÇÃO CRÍTICA): o guard usa ordUnitId (physical_unit_id DA
      // ORDEM, lido abaixo no bloco de entrega). A variável physicalUnitId NÃO
      // existe no escopo do process-cycle — referenciá-la lançava ReferenceError
      // em toda revisão concluída em runtime.
      if (kind === 'REVISION' && finished && !String(ord.get('physical_unit_id') || '')) {
        throw new BadRequestError(
          'Ordem de revisão sem unidade física vinculada — entrega bloqueada.',
        )
      }
      if (newState !== prevState) {
        var allowed = (TRANSITIONS[prevState] || []).indexOf(newState) >= 0
        if (!allowed) {
          throw new BadRequestError(
            'Transição de estado industrial proibida: ' + prevState + ' → ' + newState + '.',
          )
        }
      }

      // Progresso individual por unidade (identificador determinístico preservado).
      var unitProgress = asArray(ord.get('unit_progress'))
      var completedUnits
      if (kind === 'REVISION') {
        completedUnits = finished ? 1 : 0
        if (consume > 0 && unitProgress.length > 0) {
          var up = unitProgress[0]
          up.pointsDone = consume
          up.workCompleted = finished
        }
      } else {
        var doneBefore = Math.floor(consumedBefore / unitPoints)
        var doneAfter = Math.floor(consumedAfter / unitPoints)
        for (var u = doneBefore; u < doneAfter; u++) {
          if (unitProgress[u]) {
            unitProgress[u].pointsDone = unitPoints
            unitProgress[u].workCompleted = true
          }
        }
        var partial = consumedAfter % unitPoints
        if (partial > 0 && unitProgress[doneAfter]) {
          unitProgress[doneAfter].pointsDone = partial
        }
        completedUnits = doneAfter
      }

      var history = appendHistory(ord.get('history'), {
        at: now,
        kind: finished ? 'ORDER_COMPLETED' : 'CYCLE_PROGRESS',
        description: finished
          ? 'Ordem CONCLUÍDA no ciclo do GP ' + gpId + ' (' + consume + ' pontos neste ciclo).'
          : 'Progresso no ciclo do GP ' + gpId + ': ' + consume + ' pontos consumidos.',
        gpId: gpId,
      })

      ord.set('points_consumed', consumedAfter)
      ord.set('quantity_completed', completedUnits)
      ord.set('state', newState)
      ord.set('unit_progress', unitProgress)
      ord.set('history', history)
      if (prevState === 'NA_FILA' && newState === 'EM_EXECUCAO') {
        ord.set('start_gp_id', gpId)
      }
      if (finished) {
        ord.set('completion_gp_id', gpId)
      }
      app.save(ord)

      // -------------------------------------------------------------------
      // E3-B1 — ENTREGA FÍSICA na MESMA transação do ciclo (rollback
      // integral em qualquer falha). Apenas unidades com workCompleted=true
      // e delivered=false recebem registro físico — nunca antes da criação
      // física efetiva, nunca em duplicidade (índice único delivery_key).
      // -------------------------------------------------------------------
      if (consume > 0 && unitProgress.length > 0) {
        var carComponentsCol = api.findCollectionByNameOrId('car_components')
        var ordSpecId = String(ord.get('specification_id') || '')
        var ordUnitId = String(ord.get('physical_unit_id') || '')
        for (var i2 = 0; i2 < unitProgress.length; i2++) {
          var up2 = unitProgress[i2]
          if (!up2 || up2.workCompleted !== true || up2.delivered === true) continue
          var deliveryKey = String(up2.unitKey || '')
          if (!deliveryKey) continue
          // Idempotência PELO BANCO: a mesma delivery_key nunca gera segunda
          // unidade física (índice único idx_car_comp_delivery_key da 0129).
          var alreadyDelivered = app.findRecordsByFilter(
            'car_components',
            'delivery_key = {:dk}',
            '',
            1,
            0,
            { dk: deliveryKey },
          )
          if (alreadyDelivered.length > 0) {
            up2.delivered = true
            continue
          }
          var shortId = careerId.substring(0, 8)
          var serial =
            'PART-' +
            shortId +
            '-' +
            seasonYear +
            '-IND-' +
            hash32(deliveryKey).toString(16).toUpperCase()
          if (kind === 'REVISION') {
            // -----------------------------------------------------------
            // CONCLUSÃO DA REVISÃO (E3-B1): a MESMA unidade física é
            // recuperada — nunca nova unidade, nunca nova cobrança.
            // Preserva serial, especificação, versão, quilometragem e
            // histórico; restaura a integridade para 100% e devolve a
            // unidade ao estoque disponível (AVAILABLE_BENCH), registrando
            // o evento de manutenção no histórico de utilização.
            // -----------------------------------------------------------
            var revUnits = app.findRecordsByFilter(
              'car_components',
              'career_id = {:cid} && physical_serial = {:ser}',
              '',
              1,
              0,
              { cid: careerId, ser: ordUnitId },
            )
            if (revUnits.length === 0) {
              throw new NotFoundError(
                'Unidade física da revisão não encontrada (' +
                  ordUnitId +
                  ') — entrega bloqueada e ciclo revertido.',
              )
            }
            var revUnit = revUnits[0]
            var usageHist = asArray(revUnit.get('usage_history'))
            usageHist.push({
              action: 'MAINTENANCE_COMPLETED',
              timestamp: now,
              gpId: gpId,
              orderKey: String(ord.get('idempotency_key') || ''),
              description: 'Revisão concluída: integridade restaurada para 100%.',
            })
            revUnit.set('condition_pct', 100)
            revUnit.set('status', 'AVAILABLE_BENCH')
            revUnit.set('is_installed', false)
            revUnit.set('usage_history', usageHist)
            app.save(revUnit)
          } else {
            // -----------------------------------------------------------
            // FABRICAÇÃO CONVENCIONAL: NOVA unidade física — integridade
            // 100%, 0 km, no estoque compartilhado, vinculada à ordem e à
            // especificação técnica, SEM cobrança adicional (débito integral
            // já lançado na autorização E3-A1) e SEM instalação automática.
            // -----------------------------------------------------------
            var unit = new Record(carComponentsCol)
            unit.set('career_id', careerId)
            unit.set('user_id', userId)
            unit.set('team_id', teamId)
            unit.set('car_index', 1)
            unit.set('component_type', componentType)
            unit.set('component_name', FAMILY_LABELS[componentType] || componentType)
            unit.set('level', 1)
            unit.set('condition_pct', 100)
            unit.set('physical_serial', serial)
            unit.set('season_year', seasonYear)
            unit.set('manufacturer_id', teamId)
            unit.set('status', 'AVAILABLE_BENCH')
            unit.set('mileage_km', 0)
            unit.set('penalty_incurred', false)
            unit.set('is_installed', false)
            unit.set('specification_id', ordSpecId)
            unit.set('industrial_order_id', orderId)
            unit.set('industrial_order_key', String(ord.get('idempotency_key') || ''))
            unit.set('industrial_unit_position', Number(up2.position || i2 + 1))
            unit.set('delivery_key', deliveryKey)
            unit.set('usage_history', [])
            unit.set('installation_history', [
              {
                car_index: 0,
                action: 'BENCH_ALLOCATION',
                timestamp: now,
                reason:
                  'Entrega física da ordem industrial ' + String(ord.get('idempotency_key') || ''),
              },
            ])
            try {
              app.save(unit)
            } catch (unitErr) {
              // Corrida concorrente: o índice único da 0129 decidiu — a unidade
              // já existe. LANÇAR força o ROLLBACK INTEGRAL do ciclo; o cliente
              // repete o process-cycle e cai no caminho idempotente do recibo.
              throw new BadRequestError(
                'A entrega física desta unidade acabou de ser registrada por outra requisição ' +
                  '(chave única de entrega). Repita o processamento do ciclo: a chamada ' +
                  'idempotente devolverá o recibo original intacto.',
              )
            }
          }
          up2.delivered = true
          ord.set('unit_progress', unitProgress)
          ord.set(
            'history',
            appendHistory(ord.get('history'), {
              at: now,
              kind: 'UNIT_DELIVERED',
              description:
                'Unidade ' +
                deliveryKey +
                (kind === 'REVISION'
                  ? ' — revisão concluída e unidade devolvida ao estoque.'
                  : ' — nova unidade física entregue ao estoque compartilhado.'),
              gpId: gpId,
            }),
          )
        }
        app.save(ord)
      }

      if (consume > 0 && processedIds.indexOf(orderId) < 0) processedIds.push(orderId)
      resultsOut.push({
        orderId: orderId,
        kind: kind,
        componentType: componentType,
        requestedPoints: pointsRequiredTotal,
        consumedPoints: consume,
        pendingPoints: orderRemaining - consume,
        completedUnits: completedUnits,
        completed: finished,
        reason: finished
          ? undefined
          : consume === 0
            ? 'Capacidade do ciclo esgotada antes desta ordem — permanece na fila.'
            : 'Progresso parcial: a ordem continua no próximo ciclo com os pontos restantes.',
      })
      orderSummaries.push({
        id: orderId,
        state: newState,
        pointsConsumed: consumedAfter,
        pointsRequired: pointsRequiredTotal,
        completedUnits: completedUnits,
      })
    }

    // [PROTEÇÃO 4 — EVIDÊNCIA NA JANELA] Ciclo processado na janela do
    // encerramento sem log de captura: esta MESMA transação grava os níveis
    // vigentes como evidência histórica (OFFICIAL_CLOSE_CAPTURE), imutável —
    // preserva a prova mesmo se a captura do fechamento não rodou.
    if (!capacityEvidenceAtClose && capacity > 0) {
      var capLogCol = api.findCollectionByNameOrId('industrial_cycle_capacity_logs')
      var capLog = new Record(capLogCol)
      capLog.set('career_id', careerId)
      capLog.set('user_id', userId)
      capLog.set('team_id', teamId)
      capLog.set('season_year', seasonYear)
      capLog.set('gp_id', gpId)
      capLog.set('event_id', officialEventId)
      capLog.set('round', officialEvent.get('round') || 0)
      capLog.set('official_closed_at', officialEvent.get('official_closed_at') || '')
      // E3-B2-B-R2A (correção): `state` é um Record de career_state — os níveis
      // são lidos de facilities_state com os MESMOS aliases do computeCapacity
      // (que já validou estes valores nesta transação, na janela). Record não
      // expõe factoryLevel/industrialStructureLevel como propriedade direta.
      var evFac = asObject(state.get('facilities_state'))
      var evFactory = facilityLevel(evFac, ['factory', 'factoryLevel'])
      var evIndustrial = facilityLevel(evFac, ['industrial_structure', 'industrialStructure'])
      if (
        evFactory === null ||
        evIndustrial === null ||
        capacity !== 2 + evFactory + evIndustrial
      ) {
        throw new BadRequestError(
          'Ciclo industrial bloqueado ao registrar evidência de capacidade: os níveis de ' +
            'Fábrica e Estrutura Industrial vigentes não são consistentes com a capacidade ' +
            'comprovada nesta transação — nenhuma evidência parcial é gravada (rollback integral).',
        )
      }
      capLog.set('factory_level', evFactory)
      capLog.set('industrial_structure_level', evIndustrial)
      capLog.set('capacity_points', capacity)
      capLog.set('evidence_source', 'OFFICIAL_CLOSE_CAPTURE')
      capLog.set(
        'evidence_note',
        'Captura registrada na transação do process-cycle dentro da janela do encerramento oficial.',
      )
      app.save(capLog)
    }

    // RECIBO do ciclo — MESMA transação das ordens (rollback integral em falha).
    var receipt = new Record(receiptsCol)
    receipt.set('career_id', careerId)
    receipt.set('user_id', userId)
    receipt.set('team_id', teamId)
    receipt.set('season_year', seasonYear)
    receipt.set('gp_id', gpId)
    receipt.set('cycle_key', cycleKey)
    receipt.set('capacity_points', capacity)
    receipt.set('consumed_points', consumedTotal)
    receipt.set('idle_points', Math.max(0, capacity - consumedTotal))
    receipt.set('processed_order_ids', processedIds)
    receipt.set('results', resultsOut)
    app.save(receipt)

    return {
      idempotent: false,
      officialEventId: officialEventId,
      homologation:
        'Comprovada no servidor via season_events (status COMPLETED + homologatedResult).',
      officialClosedAt: officialEvent.get('official_closed_at') || '',
      temporalProtections:
        'E3-B2-B-R2A: marco de ativação + bloqueio de produção retroativa + ' +
        'sequência cronológica + capacidade HISTÓRICA comprovada verificados nesta transação.',
      capacityProvenance: capacityProvenance,
      receipt: receiptDto(receipt),
      orders: orderSummaries,
      capacityPoints: capacity,
      consumedPoints: consumedTotal,
      idlePoints: Math.max(0, capacity - consumedTotal),
    }
  }

  return {
    processIndustrialCycle: processIndustrialCycle,
    receiptDto: receiptDto,
    orderDto: orderDto,
    homologationOfficial: homologationOfficial,
    parseInstant: parseInstant,
    computeCapacity: computeCapacity,
    industrialEnabled: industrialEnabled,
  }
}

// MISSÃO 5 (10/12/2026) — PONTE DE ESCOPO ENTRE POOLS DE VM.
// O PocketBase executa o callback do hook em um pool de VM SEPARADO do que
// avalia este arquivo, então uma `function` de nível de arquivo é INVISÍVEL
// dentro do handler (hooks_guide §2) — foi por isso que a rota process-cycle
// respondia `ReferenceError: buildIndustrialCycleCore is not defined` em 100%
// das chamadas. Objetos pendurados no globalThis ATRAVESSAM os pools (é o mesmo
// mecanismo de routerAdd/cronAdd/$app, que são globais e funcionam nos
// callbacks). Assim o núcleo continua num único lugar, sem duplicação.
if (typeof globalThis !== 'undefined') {
  globalThis.buildIndustrialCycleCore = buildIndustrialCycleCore
}
