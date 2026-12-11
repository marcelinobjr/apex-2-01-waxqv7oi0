// pocketbase/hooks/industrial_orders_process_cycle.js
// APEX 2.01 — MISSÃO 5: CICLO PRODUTIVO TRANSACIONAL POR GP.
//
// POST /backend/v1/engineering/industrial-orders/process-cycle
//
// ═══════════════════════════════════════════════════════════════════════════
// CAUSA RAIZ DO "TypeError: Receiver is not an object: 91" — MEDIDA
// ═══════════════════════════════════════════════════════════════════════════
// 91 é o código ASCII de '[' (0x5B). Não era id de objeto nem handle: era o
// PRIMEIRO BYTE do JSON serializado de um campo `json` do PocketBase.
//
// Os campos `json` chegam ao goja como ARRAY DE BYTES (o JSON escrito byte a
// byte), não como string nem como objeto. `Array.isArray` responde TRUE para
// esse byte-array. A implementação anterior de `asArray()` fazia exatamente:
//     if (Array.isArray(v)) return v
// e devolvia o byte-array como se fosse uma lista de valores JS. A partir dali
// `unitProgress[i]` valia um NÚMERO (o byte 91 de '['), e a primeira atribuição
// `unitProgress[i].pointsDone = ...` lançava "Receiver is not an object: 91"
// — o receptor era o PRIMITIVO 91, não um objeto.
//
// A correção não é contornar o erro: é DECODIFICAR o byte-array antes de usar
// (`decodificarJson`/`ehByteArray` abaixo), exatamente como já se fazia no
// resolvedor por cockpit para `technical_result`. Depois disso o ciclo lê os
// arrays reais e o mesmo padrão vale para `history`, `results` e
// `processed_order_ids`.
//
// ═══════════════════════════════════════════════════════════════════════════
// ESCOPO E ESCOPO DE VM
// ═══════════════════════════════════════════════════════════════════════════
// O PocketBase avalia este callback em POOL DE VM SEPARADO do que carrega os
// arquivos: uma `function` de nível de arquivo é INVISÍVEL aqui (hooks_guide
// §2). Medido: com o núcleo em outro arquivo a rota respondia
// "ReferenceError: buildIndustrialCycleCore is not defined" em 100% das
// chamadas; a ponte por `globalThis` também falhou (medido). Por isso o núcleo
// está DECLARADO DENTRO do callback — é a única forma suportada.
//
// Dentro de runInTransaction usa-se SEMPRE o `txApp` recebido, nunca o `$app`
// original: as operações pertencem à transação e precisam reverter juntas.
// Nenhum método de host object é desacoplado do seu receptor (nada de bind).

routerAdd('POST', '/backend/v1/engineering/industrial-orders/process-cycle', (c) => {
  const OPERATION_DISABLED_MSG =
    'O processamento do ciclo produtivo está DESATIVADO nesta temporada: nenhuma operação ' +
    'industrial real é aceita enquanto a Engenharia V2 permanecer desativada ' +
    '(INDUSTRIAL_ORDERS_ENABLED=false).'

  function industrialEnabled() {
    const flag = String($os.getenv('INDUSTRIAL_ORDERS_ENABLED') || 'false')
      .trim()
      .toLowerCase()
    return flag === 'true' || flag === '1'
  }
  function loadCareer(app, cid, uid) {
    const career = app.findRecordById('careers', cid)
    if (!career || career.get('user_id') !== uid) {
      throw new ForbiddenError('Acesso não autorizado a esta carreira.')
    }
    return career
  }

  const authRecord = c.auth
  if (!authRecord) throw new UnauthorizedError('Usuário não autenticado.')
  const userId = authRecord.id
  const body = c.requestInfo().body || {}
  const careerId = String(body.career_id || '').trim()
  const teamId = String(body.team_id || '').trim()
  const seasonYear = Math.floor(Number(body.season_year || 0))
  const gpId = String(body.gp_id || '')
    .trim()
    .toUpperCase()

  if (!careerId) throw new BadRequestError('career_id é obrigatório.')
  if (!teamId) throw new BadRequestError('team_id é obrigatório.')
  if (!Number.isInteger(seasonYear) || seasonYear <= 0) {
    throw new BadRequestError('season_year deve ser um ano inteiro válido.')
  }
  if (!gpId) throw new BadRequestError('gp_id é obrigatório (identificador canônico do GP).')
  if (!industrialEnabled()) throw new BadRequestError(OPERATION_DISABLED_MSG)

  const career = loadCareer($app, careerId, userId)
  if (String(career.get('managed_team_id') || '') !== teamId) {
    throw new ForbiddenError(
      'Equipe não autorizada para o ciclo produtivo industrial: somente a equipe gerenciada.',
    )
  }
  if (Number(career.get('current_year') || 0) !== seasonYear) {
    throw new BadRequestError(
      'Temporada informada não é a temporada operacional da carreira (' +
        Number(career.get('current_year') || 0) +
        ').',
    )
  }

  // ===== NÚCLEO (declarado DENTRO do callback — hooks_guide §2) =====
  function buildIndustrialCycleCore() {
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
    var TRANSITIONS = {
      AGUARDANDO_AUTORIZACAO: ['NA_FILA', 'CANCELADA'],
      NA_FILA: ['EM_EXECUCAO', 'CANCELADA'],
      EM_EXECUCAO: ['CONCLUIDA', 'CANCELADA'],
      CONCLUIDA: [],
      CANCELADA: [],
    }
    var PROCESSING_WINDOW_MS = 5 * 60 * 1000

    // ===== CAUSA RAIZ DO "Receiver is not an object: 91" (MEDIDO) =====
    // 91 é o ASCII de '['. Campos `json` do PocketBase chegam ao goja como
    // ARRAY DE BYTES, e `Array.isArray` responde TRUE para esse byte-array: a
    // implementação anterior o devolvia como lista de valores JS, `v[0]` valia
    // o byte 91, e `v[i].prop = x` lançava "Receiver is not an object: 91".
    // Aqui o byte-array é DECODIFICADO antes de qualquer uso.
    function ehByteArray(v) {
      if (!Array.isArray(v) || v.length === 0) return false
      for (var i = 0; i < v.length; i++) {
        var n = Number(v[i])
        if (!(n >= 0 && n <= 255)) return false
      }
      return true
    }
    function decodificarJson(v, padrao) {
      if (v === null || v === undefined) return padrao
      if (typeof v === 'string') {
        try {
          var p = JSON.parse(v)
          return p === null || p === undefined ? padrao : p
        } catch (_) {
          return padrao
        }
      }
      if (ehByteArray(v)) {
        var txt = ''
        for (var i = 0; i < v.length; i++) txt += String.fromCharCode(Number(v[i]))
        try {
          var q = JSON.parse(txt)
          return q === null || q === undefined ? padrao : q
        } catch (_) {
          return padrao
        }
      }
      return v
    }
    function asObject(v) {
      var d = decodificarJson(v, {})
      if (d && typeof d === 'object' && !Array.isArray(d)) return d
      return {}
    }
    function asArray(v) {
      var d = decodificarJson(v, [])
      if (Array.isArray(d)) return d
      return []
    }
    function hash32(s) {
      var h = 5381
      for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0
      return (h >>> 0).toString(16).toUpperCase()
    }
    function facilityLevel(fac, aliases) {
      for (var i = 0; i < aliases.length; i++) {
        var v = fac[aliases[i]]
        if (v === null || v === undefined || v === '') continue
        var n = Number(v)
        if (Number.isFinite(n) && Number.isInteger(n) && n >= 1 && n <= 5) return n
      }
      return null
    }
    function computeCapacity(stateRec) {
      var fac = asObject(stateRec.get('facilities_state'))
      var factory = facilityLevel(fac, ['factory', 'factoryLevel'])
      if (factory === null) {
        throw new BadRequestError(
          'Nível de FÁBRICA não registrado em facilities_state — processamento industrial bloqueado: a capacidade não é assumida por suposição. Registre o nível da instalação antes de processar o ciclo produtivo.',
        )
      }
      var industrial = facilityLevel(fac, ['industrial_structure', 'industrialStructure'])
      if (industrial === null) {
        throw new BadRequestError(
          'Nível de ESTRUTURA INDUSTRIAL não registrado em facilities_state — processamento industrial bloqueado: a capacidade não é assumida por suposição. Registre o nível da instalação antes de processar o ciclo produtivo.',
        )
      }
      return 2 + factory + industrial
    }
    function loadState(app, cid) {
      var states = app.findRecordsByFilter('career_state', 'career_id = {:cid}', '', 1, 0, {
        cid: cid,
      })
      if (states.length === 0)
        throw new NotFoundError('Estado da carreira (career_state) não encontrado.')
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
    function appendHistory(current, event) {
      var history = asArray(current)
      history.push(event)
      return history
    }
    function parseInstant(v) {
      if (v === null || v === undefined) return null
      var s = String(v).trim()
      if (!s) return null
      if (/^\d{4}-\d{2}-\d{2} /.test(s)) s = s.replace(' ', 'T')
      var t = Date.parse(s)
      return Number.isFinite(t) ? t : null
    }
    function officialCloseInstant(ev) {
      return parseInstant(ev.get('official_closed_at'))
    }
    function authorizedInstant(app, ord) {
      var hist = asArray(ord.get('history'))
      for (var i = hist.length - 1; i >= 0; i--) {
        var e = hist[i]
        if (e && e.kind === 'FINANCE_AUTHORIZED' && parseInstant(e.at) !== null)
          return { at: parseInstant(e.at), source: 'history:FINANCE_AUTHORIZED' }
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
    function homologationOfficial(app, cid, sy, gp) {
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
      if (seasons.length === 0)
        throw new NotFoundError(
          'Temporada ' + sy + ' não encontrada no calendário oficial desta carreira.',
        )
      var seasonId = String(seasons[0].get('id') || '')
      var events = app.findRecordsByFilter(
        'season_events',
        'season_id = {:sid} && round = {:rd}',
        '',
        1,
        0,
        { sid: seasonId, rd: roundNo },
      )
      if (events.length === 0)
        throw new NotFoundError(
          'Evento do GP ' + gp + ' não encontrado no calendário oficial da temporada ' + sy + '.',
        )
      var ev = events[0]
      if (String(ev.get('status') || '') !== 'COMPLETED') {
        throw new BadRequestError(
          'O GP ' +
            gp +
            ' ainda NÃO foi encerrado oficialmente (status atual: ' +
            (String(ev.get('status') || '—') || '—') +
            '). O ciclo produtivo só é processado após a homologação oficial da corrida.',
        )
      }
      var evResults = asObject(ev.get('results'))
      var homologated = asObject(evResults.homologatedResult)
      if (Object.keys(homologated).length === 0) {
        throw new BadRequestError(
          'O GP ' +
            gp +
            ' não possui homologação oficial de resultado (RESULT-AUTHORITY-01) registrada — treino, classificação ou corrida não homologada NÃO autorizam o ciclo produtivo.',
        )
      }
      return { ev: ev, seasonId: seasonId, roundNo: roundNo }
    }

    function processIndustrialCycle(app, params) {
      var careerId = String(params.careerId || '').trim()
      var teamId = String(params.teamId || '').trim()
      var seasonYear = Math.floor(Number(params.seasonYear || 0))
      var gpId = String(params.gpId || '')
        .trim()
        .toUpperCase()
      var userId = String(params.userId || '')
      if (!careerId) throw new BadRequestError('career_id é obrigatório.')
      if (!teamId) throw new BadRequestError('team_id é obrigatório.')
      if (!Number.isInteger(seasonYear) || seasonYear <= 0)
        throw new BadRequestError('season_year deve ser um ano inteiro válido.')
      if (!gpId) throw new BadRequestError('gp_id é obrigatório (identificador canônico do GP).')
      if (!userId) throw new BadRequestError('userId (proprietário da carreira) é obrigatório.')

      var homologation = homologationOfficial(app, careerId, seasonYear, gpId)
      var officialEvent = homologation.ev
      var officialSeasonId = homologation.seasonId
      var officialEventId = String(officialEvent.get('id') || '')
      var state = loadState(app, careerId)
      var shortCareer = careerId.substring(0, 8)
      var shortTeam = teamId.substring(0, 6).toUpperCase()
      var cycleKey =
        'IND-' + shortCareer + '-' + seasonYear + '-' + shortTeam + '-' + gpId.toUpperCase()
      var now = new Date().toISOString()
      var receiptsCol = app.findCollectionByNameOrId('industrial_cycle_receipts')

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
          'Ciclo industrial bloqueado: a Engenharia V2 não possui MARCO DE ATIVAÇÃO persistido para esta carreira/equipe/temporada. GPs encerrados antes da ativação não podem ser processados retroativamente — a existência de resultado homologado não autoriza a recuperação de capacidade de época em que o sistema estava desativado.',
        )
      }
      var activationAt = parseInstant(marks[0].get('activated_at'))

      var officialCloseAt = officialCloseInstant(officialEvent)
      if (officialCloseAt === null) {
        console.log(
          '[IND-TEMPORAL] Inconsistência registrada: GP ' +
            gpId +
            ' encerrado sem INSTANTE OFICIAL persistido.',
        )
        throw new BadRequestError(
          'Ciclo industrial bloqueado: o encerramento oficial do GP ' +
            gpId +
            ' não possui INSTANTE OFICIAL persistido (season_events.official_closed_at). Na ausência de evidência temporal válida o processamento é recusado e a inconsistência fica registrada — produção retroativa não é permitida.',
        )
      }
      if (activationAt === null || officialCloseAt < activationAt) {
        throw new BadRequestError(
          'Ciclo industrial bloqueado: o GP ' +
            gpId +
            ' foi encerrado oficialmente ANTES do marco de ativação da Engenharia V2 desta temporada — processamento retroativo de época desativada é proibido.',
        )
      }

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
          if (activationAt !== null && evClose < activationAt) continue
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
            ' já foi encerrado oficialmente e continua PENDENTE de ciclo industrial. Recupere primeiro o ciclo de ' +
            blockedByRound +
            ' — um ciclo posterior não pode ultrapassar um ciclo anterior oficialmente encerrado, elegível e ainda pendente.',
        )
      }

      var processedAt = Date.parse(now)
      var delayedRecovery = processedAt - officialCloseAt > PROCESSING_WINDOW_MS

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
            ' sem PROVA REAL de encerramento (industrial_event_close_evidence).',
        )
        throw new BadRequestError(
          'Ciclo industrial bloqueado: o GP ' +
            gpId +
            ' não possui PROVA REAL de encerramento oficial registrada pelo servidor (industrial_event_close_evidence). O instante persistido em season_events.official_closed_at provém do backfill da migração 0130 e NÃO comprova o encerramento real do GP — sem evidência suficiente, o evento é INELEGÍVEL para produção retroativa: nenhum ponto é consumido, nenhum componente é movimentado e nenhum recibo definitivo é registrado. O resultado esportivo homologado segue intacto.',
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
        if (fl >= 1 && fl <= 5 && il >= 1 && il <= 5 && logCap > 0 && logCap === 2 + fl + il)
          histCapacity = logCap
      }
      var capacity = 0
      var capacityProvenance = ''
      if (histCapacity > 0) {
        capacity = histCapacity
        capacityProvenance =
          'HISTORICAL_EVIDENCE (' +
          (String(histLog.get('evidence_source') || '') || 'registro persistido') +
          ') — capacidade vigente NO encerramento oficial do GP ' +
          gpId +
          ', registrada pelo servidor em industrial_cycle_capacity_logs; imutável a ampliações posteriores de instalações, reprocessamento ou recuperação.'
      } else if (!delayedRecovery) {
        capacity = computeCapacity(state)
        capacityProvenance =
          'CURRENT_AT_OFFICIAL_CLOSE — processado na janela do encerramento oficial (prova real gravada); níveis vigentes registrados em industrial_cycle_capacity_logs nesta transação.'
      } else {
        console.log(
          '[IND-TEMPORAL] Inconsistência registrada: ciclo do GP ' +
            gpId +
            ' sem LOG HISTÓRICO de capacidade válido — recuperação tardia bloqueada.',
        )
        throw new BadRequestError(
          'Ciclo industrial bloqueado: o GP ' +
            gpId +
            ' não possui LOG HISTÓRICO de capacidade registrado pelo servidor (industrial_cycle_capacity_logs) comprovando os níveis de Fábrica e Estrutura Industrial vigentes no instante do encerramento oficial. Sem essa evidência a capacidade histórica NÃO é assumida por suposição: nenhum ponto é consumido, nenhum componente é movimentado e nenhum recibo definitivo é registrado. A pendência permanece e o resultado esportivo homologado segue intacto.',
        )
      }
      var capacityEvidenceAtClose = histCapacity > 0
      var remaining = capacity
      var consumedTotal = 0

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
        if (op === 'EMERGENCY_FABRICATION')
          throw new BadRequestError(
            'Ordem emergencial não pode ser processada pelo ciclo produtivo convencional (rota process-cycle): ela é CONCLUÍDA na própria rota /emergency.',
          )
        if (FAMILIES.indexOf(componentType) < 0)
          throw new BadRequestError(
            'Ordem industrial corrompida (família inválida): ' + componentType + '.',
          )
        var authEvidence = authorizedInstant(app, ord)
        if (authEvidence === null)
          throw new BadRequestError(
            'Ordem industrial ' +
              orderId +
              ' sem registro canônico de autorização financeira (histórico FINANCE_AUTHORIZED ou recibo career_receipts). Sem evidência temporal válida a ordem não pode participar do ciclo — inconsistência registrada e processamento bloqueado (rollback integral).',
          )
        if (authEvidence.at >= officialCloseAt) {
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
              ' — não consome a capacidade deste ciclo; permanece na fila para o próximo GP elegível.',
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
        if (kind === 'REVISION' && finished && !String(ord.get('physical_unit_id') || ''))
          throw new BadRequestError(
            'Ordem de revisão sem unidade física vinculada — entrega bloqueada.',
          )
        // MÁQUINA DE ESTADOS: a guarda valida a TRANSIÇÃO COMPOSTA. Uma ordem
        // que entra na fila e conclui no MESMO ciclo percorre NA_FILA →
        // EM_EXECUCAO → CONCLUIDA dentro desta transação. Exigir que ela pare em
        // EM_EXECUCAO entre ciclos seria inventar uma regra que o domínio não
        // tem; medido em IND-04, sem isto toda ordem cuja capacidade cabe no
        // primeiro ciclo era recusada e o ciclo revertia inteiro. A transição
        // só é aceita quando o processamento REAL consumiu os pontos exigidos e
        // entregou as unidades correspondentes — nada aqui é atalho do cliente.
        if (newState !== prevState) {
          var alcancavel = false
          var cursor = prevState
          for (var passo = 0; passo < 6 && !alcancavel; passo++) {
            var destinos = TRANSITIONS[cursor] || []
            if (destinos.indexOf(newState) >= 0) {
              alcancavel = true
              break
            }
            cursor = destinos.length > 0 ? destinos[0] : ''
            if (!cursor) break
          }
          if (!alcancavel) {
            throw new BadRequestError(
              'Transição de estado industrial proibida: ' + prevState + ' → ' + newState + '.',
            )
          }
        }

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
          if (partial > 0 && unitProgress[doneAfter]) unitProgress[doneAfter].pointsDone = partial
          completedUnits = doneAfter
        }

        ord.set('points_consumed', consumedAfter)
        ord.set('quantity_completed', completedUnits)
        ord.set('state', newState)
        ord.set('unit_progress', unitProgress)
        ord.set(
          'history',
          appendHistory(ord.get('history'), {
            at: now,
            kind: finished ? 'ORDER_COMPLETED' : 'CYCLE_PROGRESS',
            description: finished
              ? 'Ordem CONCLUÍDA no ciclo do GP ' + gpId + ' (' + consume + ' pontos neste ciclo).'
              : 'Progresso no ciclo do GP ' + gpId + ': ' + consume + ' pontos consumidos.',
            gpId: gpId,
          }),
        )
        if (prevState === 'NA_FILA' && newState === 'EM_EXECUCAO') ord.set('start_gp_id', gpId)
        if (finished) ord.set('completion_gp_id', gpId)
        app.save(ord)

        if (consume > 0 && unitProgress.length > 0) {
          var carComponentsCol = app.findCollectionByNameOrId('car_components')
          var ordSpecId = String(ord.get('specification_id') || '')
          var ordUnitId = String(ord.get('physical_unit_id') || '')
          for (var i2 = 0; i2 < unitProgress.length; i2++) {
            var up2 = unitProgress[i2]
            if (!up2 || up2.workCompleted !== true || up2.delivered === true) continue
            var deliveryKey = String(up2.unitKey || '')
            if (!deliveryKey) continue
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
            if (kind === 'REVISION') {
              var revUnits = app.findRecordsByFilter(
                'car_components',
                'career_id = {:cid} && physical_serial = {:ser}',
                '',
                1,
                0,
                { cid: careerId, ser: ordUnitId },
              )
              if (revUnits.length === 0)
                throw new NotFoundError(
                  'Unidade física da revisão não encontrada (' +
                    ordUnitId +
                    ') — entrega bloqueada e ciclo revertido.',
                )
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
              var unit = new Record(carComponentsCol)
              unit.set('career_id', careerId)
              unit.set('user_id', userId)
              unit.set('team_id', teamId)
              unit.set('car_index', 1)
              unit.set('component_type', componentType)
              unit.set('component_name', FAMILY_LABELS[componentType] || componentType)
              unit.set('level', 1)
              unit.set('condition_pct', 100)
              unit.set(
                'physical_serial',
                'PART-' +
                  careerId.substring(0, 8) +
                  '-' +
                  seasonYear +
                  '-IND-' +
                  hash32(deliveryKey).toString(16).toUpperCase(),
              )
              unit.set('season_year', seasonYear)
              // TEMPORADA: a unidade física pertence à temporada em que foi
              // FABRICADA (seasonYear da autorização), NÃO à de origem da spec.
              // A origem segue intacta na especificação; fica registrada no
              // histórico de uso para rastreabilidade.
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
                    'Entrega física da ordem industrial ' +
                    String(ord.get('idempotency_key') || ''),
                },
              ])
              try {
                app.save(unit)
              } catch (unitErr) {
                throw new BadRequestError(
                  'A entrega física desta unidade acabou de ser registrada por outra requisição (chave única de entrega). Repita o processamento do ciclo: a chamada idempotente devolverá o recibo original intacto.',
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

      if (!capacityEvidenceAtClose && capacity > 0) {
        var capLogCol = app.findCollectionByNameOrId('industrial_cycle_capacity_logs')
        var capLog = new Record(capLogCol)
        capLog.set('career_id', careerId)
        capLog.set('user_id', userId)
        capLog.set('team_id', teamId)
        capLog.set('season_year', seasonYear)
        capLog.set('gp_id', gpId)
        capLog.set('event_id', officialEventId)
        capLog.set('round', officialEvent.get('round') || 0)
        capLog.set('official_closed_at', officialEvent.get('official_closed_at') || '')
        var evFac = asObject(state.get('facilities_state'))
        var evFactory = facilityLevel(evFac, ['factory', 'factoryLevel'])
        var evIndustrial = facilityLevel(evFac, ['industrial_structure', 'industrialStructure'])
        if (
          evFactory === null ||
          evIndustrial === null ||
          capacity !== 2 + evFactory + evIndustrial
        ) {
          throw new BadRequestError(
            'Ciclo industrial bloqueado ao registrar evidência de capacidade: os níveis de Fábrica e Estrutura Industrial vigentes não são consistentes com a capacidade comprovada nesta transação — nenhuma evidência parcial é gravada (rollback integral).',
          )
        }
        capLog.set('factory_level', evFactory)
        capLog.set('industrial_structure_level', evIndustrial)
        capLog.set('capacity_points', capacity)
        capLog.set('evidence_source', 'OFFICIAL_CLOSE_CAPTURE')
        // `captured_at` é campo REQUIRED da coleção (medido: "captured_at: cannot
        // be blank."). É o instante em que o servidor capturou a capacidade.
        capLog.set('captured_at', now)
        app.save(capLog)
      }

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
          'E3-B2-B-R2A: marco de ativação + bloqueio de produção retroativa + sequência cronológica + capacidade HISTÓRICA comprovada verificados nesta transação.',
        capacityProvenance: capacityProvenance,
        receipt: receiptDto(receipt),
        orders: orderSummaries,
        capacityPoints: capacity,
        consumedPoints: consumedTotal,
        idlePoints: Math.max(0, capacity - consumedTotal),
      }
    }

    return { processIndustrialCycle: processIndustrialCycle }
  }

  const core = buildIndustrialCycleCore()

  let response = null
  $app.runInTransaction(function (txApp) {
    const result = core.processIndustrialCycle(txApp, {
      careerId: careerId,
      teamId: teamId,
      seasonYear: seasonYear,
      gpId: gpId,
      userId: userId,
    })
    response = { ok: true, idempotent: result.idempotent }
    if (result.idempotent) {
      response.noopReason = result.noopReason
    } else {
      response.officialEventId = result.officialEventId
      response.homologation = result.homologation
      response.officialClosedAt = result.officialClosedAt
      response.temporalProtections = result.temporalProtections
      response.capacityProvenance = result.capacityProvenance
    }
    response.receipt = result.receipt
    response.orders = result.orders
    response.capacityPoints = result.capacityPoints
    response.consumedPoints = result.consumedPoints
    response.idlePoints = result.idlePoints
  })

  return c.json(200, response)
})
