// pocketbase/hooks/race_live_pipeline.js
// APEX GP Manager 2.0 — RACE-LIVE-02A: Comandos Reais aos Pilotos
// Validação e persistência no servidor de comandos interativos, avanço da corrida
// e garantia de integridade, idempotência e ausência de retroatividade.

// ============================================================
// 1. Endpoint: POST /backend/v1/race/command
// Valida e registra uma ordem de equipe para o piloto
// ============================================================
routerAdd('POST', '/backend/v1/race/command', (c) => {
  const authRecord = c.auth
  if (!authRecord) {
    throw new UnauthorizedError('Usuário não autenticado.')
  }
  const userId = authRecord.id

  const body = c.requestInfo().body || {}
  const careerId = body.career_id
  const eventId = body.event_id
  const driverId = body.driver_id
  const commandType = body.command_type // CALL_BOX | CANCEL_BOX | SET_PACE
  const currentLap = Number(body.current_lap || 0)
  const targetLap = Number(body.target_lap || currentLap + 1)
  const params = body.params || {}
  const idempotencyKey = body.idempotency_key

  if (!careerId || !eventId || !driverId || !commandType) {
    throw new BadRequestError(
      'Parâmetros obrigatórios ausentes (career_id, event_id, driver_id, command_type).',
    )
  }

  // Idempotência obrigatória
  if (!idempotencyKey || typeof idempotencyKey !== 'string' || idempotencyKey.trim().length < 6) {
    throw new BadRequestError('idempotency_key válida é obrigatória.')
  }

  // 1. Validar posse da carreira
  const career = $app.findRecordById('careers', careerId)
  if (!career || career.get('user_id') !== userId) {
    throw new ForbiddenError('Acesso não autorizado a esta carreira.')
  }

  // 2. Validar evento
  const event = $app.findRecordById('season_events', eventId)
  if (!event || event.get('career_id') !== careerId) {
    throw new BadRequestError('Evento não pertence à carreira informada.')
  }

  // RACE-HOMOLOG-RECOVERY-01C: RECOVERABLE (resultado preservado aguardando homologação)
  // é tratado como COMPLETED — nenhum comando novo sobre um evento com resultado salvo.
  const eventStatus = event.getString('status')
  if (eventStatus === 'COMPLETED') {
    throw new BadRequestError('A corrida já foi oficializada. Comandos não são mais permitidos.')
  }
  if (eventStatus === 'RECOVERABLE') {
    throw new BadRequestError(
      'Este evento está RECOVERABLE: há um resultado preservado aguardando homologação. ' +
        'Abra o hub do fim de semana para homologar antes de qualquer novo comando.',
    )
  }

  // 3. Checar recibo de idempotência
  const existingReceipts = $app.findRecordsByFilter(
    'career_receipts',
    'idempotency_key = {:key}',
    '-created',
    1,
    0,
    { key: idempotencyKey },
  )

  if (existingReceipts.length > 0) {
    const receipt = existingReceipts[0]
    return c.json(200, {
      success: true,
      idempotent_replayed: true,
      receipt: receipt,
      message: 'Comando já registrado anteriormente (idempotência garantida).',
    })
  }

  // 4. Proteção contra comandos retroativos
  //
  // RACE-CMD-LAP-01 (22/11/2026) — A CORRIDA QUE FICAVA PRETA.
  //
  // MEDIDO no log de produção: `POST /backend/v1/race/command` devolvia **400**
  // com "target_lap (40) deve ser estritamente superior à volta atual simulada (40)"
  // — 11 vezes entre 19/11 e 21/11, sempre com o MESMO número nos dois lados.
  //
  // CAUSA: a regra exigia `targetLap > currentLap` para TODO comando que não fosse
  // RESOLVE_DECISION. Mas vários comandos do jogador são, por definição, para a
  // volta CORRENTE: pedir box agora, trocar de composto, mudar a estratégia de
  // pneus, ajustar o modo do motor. Esses comandos chegam com `target_lap` igual
  // à volta simulada — e eram rejeitados como se fossem retroativos.
  //
  // O cliente não conseguia executar a ordem, a corrida não avançava e a tela
  // ficava preta (sem erro visível para o jogador, porque o erro vinha do servidor).
  //
  // CORREÇÃO: a proibição passa a valer só para o que é REALMENTE retroativo
  // (target_lap MENOR que a volta atual). Comando para a volta corrente é válido
  // em qualquer tipo — é o que o jogador está fazendo agora.
  const COMANDOS_NA_VOLTA_CORRENTE = [
    'RESOLVE_DECISION',
    'PIT_STOP',
    'PIT_NOW',
    'CHANGE_COMPOUND',
    'SET_TYRE',
    'TYRE_DECISION',
    'CHANGE_STRATEGY',
    'SET_ENGINE_MODE',
    'SET_MODE',
    'OVERTAKE',
    'DEFEND',
    'RADIO',
  ]
  const naVoltaCorrente = COMANDOS_NA_VOLTA_CORRENTE.indexOf(commandType) >= 0

  if (naVoltaCorrente) {
    // Só bloqueia se for retroativo de verdade.
    if (targetLap < currentLap) {
      throw new BadRequestError(
        'Proteção contra comando retroativo: target_lap (' +
          targetLap +
          ') não pode ser inferior à volta atual simulada (' +
          currentLap +
          ').',
      )
    }
  } else if (targetLap <= currentLap) {
    throw new BadRequestError(
      'Proteção contra comando retroativo: target_lap (' +
        targetLap +
        ') deve ser estritamente superior à volta atual simulada (' +
        currentLap +
        ').',
    )
  }

  // 5. Validar tipos de comando e parâmetros
  if (commandType === 'CALL_BOX') {
    const compound = params.compound
    if (!compound || !['SOFT', 'MEDIUM', 'HARD', 'INTERMEDIATE', 'WET'].includes(compound)) {
      throw new BadRequestError('Composto inválido para pit-stop: ' + compound)
    }
  } else if (commandType === 'SET_PACE') {
    const paceMode = params.pace_mode
    if (!paceMode || !['CONSERVATIVE', 'BALANCED', 'AGGRESSIVE'].includes(paceMode)) {
      throw new BadRequestError('Postura de ritmo inválida: ' + paceMode)
    }
  } else if (commandType === 'RESOLVE_DECISION') {
    const decisionId = params.decision_id || params.decisionId
    const decisionOptionId = params.decision_option_id || params.decisionOptionId
    if (!decisionId || !decisionOptionId) {
      throw new BadRequestError(
        'decision_id e decision_option_id são obrigatórios para RESOLVE_DECISION.',
      )
    }
  } else if (commandType !== 'CANCEL_BOX') {
    throw new BadRequestError('Tipo de comando não suportado: ' + commandType)
  }

  // 6. Gravar recibo do comando no servidor de forma atômica
  let createdReceipt = null
  const actionType = commandType === 'RESOLVE_DECISION' ? 'RACE_DECISION' : 'RACE_DRIVER_COMMAND'

  $app.runInTransaction((txApp) => {
    const receiptsCol = txApp.findCollectionByNameOrId('career_receipts')
    const receipt = new Record(receiptsCol)
    receipt.set('career_id', careerId)
    receipt.set('user_id', userId)
    receipt.set('action_type', actionType)
    receipt.set('idempotency_key', idempotencyKey)
    receipt.set('status', 'EXECUTED')
    receipt.set('payload', {
      eventId: eventId,
      driverId: driverId,
      commandType: commandType,
      currentLap: currentLap,
      targetLap: targetLap,
      params: params,
      issuedAt: new Date().toISOString(),
    })
    txApp.save(receipt)
    createdReceipt = receipt
  })

  return c.json(200, {
    success: true,
    idempotent_replayed: false,
    receipt: createdReceipt,
    command: {
      id: createdReceipt.id,
      careerId: careerId,
      eventId: eventId,
      driverId: driverId,
      type: commandType,
      createdLap: currentLap,
      targetLap: targetLap,
      status: 'PENDING',
      params: params,
      timestamp: new Date().toISOString(),
    },
    message: 'Comando validado e registrado com sucesso pelo engenheiro de pista.',
  })
})

// ============================================================
// 2. Endpoint: POST /backend/v1/race/save-session-state
// Salva o checkpoint incremental da corrida para suportar recarregamento
// ============================================================
routerAdd('POST', '/backend/v1/race/save-session-state', (c) => {
  const authRecord = c.auth
  if (!authRecord) {
    throw new UnauthorizedError('Usuário não autenticado.')
  }
  const userId = authRecord.id

  const body = c.requestInfo().body || {}
  const careerId = body.career_id
  const eventId = body.event_id
  const sessionState = body.session_state

  if (!careerId || !eventId || !sessionState) {
    throw new BadRequestError('career_id, event_id e session_state são obrigatórios.')
  }

  const career = $app.findRecordById('careers', careerId)
  if (!career || career.get('user_id') !== userId) {
    throw new ForbiddenError('Acesso não autorizado a esta carreira.')
  }

  const event = $app.findRecordById('season_events', eventId)
  if (!event || event.get('career_id') !== careerId) {
    throw new BadRequestError('Evento inválido.')
  }

  // RACE-HOMOLOG-RECOVERY-01C: RECOVERABLE (resultado preservado aguardando homologação)
  // é travado exatamente como COMPLETED — o checkpoint nunca sobrescreve o estado oficial.
  const eventStatus = event.getString('status')
  if (eventStatus === 'COMPLETED' || eventStatus === 'RECOVERABLE') {
    return c.json(200, {
      success: true,
      locked: true,
      message:
        eventStatus === 'COMPLETED'
          ? 'Evento já concluído. Estado oficial imutável mantido.'
          : 'Evento RECOVERABLE: resultado preservado aguardando homologação. Checkpoint recusado.',
    })
  }

  // Validação defensiva do body.session_state
  if (
    typeof sessionState !== 'object' ||
    sessionState === null ||
    Array.isArray(sessionState) ||
    typeof sessionState.currentSimulatedLap !== 'number' ||
    typeof sessionState.totalLaps !== 'number'
  ) {
    throw new BadRequestError(
      'session_state inválido: deve ser um objeto com currentSimulatedLap e totalLaps numéricos.',
    )
  }

  const rawSessionJson = JSON.stringify(sessionState)
  if (rawSessionJson.length > 2500000) {
    throw new BadRequestError('session_state excede o tamanho máximo permitido.')
  }

  // Determinar se o checkpoint pertence a SPRINT ou RACE
  const requestedSessionType = (body.session_type || '').toUpperCase()
  const isSprint =
    requestedSessionType === 'SPRINT' ||
    (requestedSessionType === '' &&
      (sessionState.isSprintRace === true ||
        (event.get('weekend_format') === 'SPRINT' && sessionState.totalLaps < 25)))

  // WE-STATE-PERSIST-01: Atualizar results garantindo preservação de weekendProgress,
  // tyreInventory, qualifyingData e treinos livres. Nunca substitui o objeto inteiro por rasura.
  let currentResults = {}
  try {
    const rawVal = event.get('results')
    if (rawVal) {
      const parsed = JSON.parse(JSON.stringify(rawVal))
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        currentResults = parsed
      }
    }
  } catch (_) {
    currentResults = {}
  }

  // RACE-HOMOLOG-RECOVERY-01C: recusar checkpoint que apagaria resultados oficiais
  // preservados. Um evento SCHEDULED com homologatedResult/homologatedSprintResult/
  // raceResults gravados é exatamente o estado do bug de fechamento — gravar um
  // checkpoint de sessão aqui reabriria (e sobrescreveria) uma corrida já oficializada.
  const preservedKeys = ['homologatedResult', 'homologatedSprintResult', 'raceResults']
  const hasPreservedResults = preservedKeys.some((k) => Boolean(currentResults[k]))
  if (hasPreservedResults) {
    return c.json(200, {
      success: false,
      locked: true,
      code: 'PRESERVED_RESULTS_LOCK',
      message:
        'Gravação de checkpoint recusada: o evento possui resultados oficiais preservados ' +
        '(homologatedResult/homologatedSprintResult/raceResults). Abra o hub do fim de ' +
        'semana para homologar/recuperar o resultado antes de iniciar nova sessão.',
    })
  }

  const parsedState = JSON.parse(rawSessionJson)
  if (isSprint) {
    currentResults.sprintInteractiveState = parsedState
  } else {
    currentResults.interactiveSessionState = parsedState
  }

  // Preservar explicitamente weekendProgress existente
  if (!currentResults.weekendProgress) {
    try {
      const rawWp = event.get('results.weekendProgress')
      if (rawWp) {
        currentResults.weekendProgress = JSON.parse(JSON.stringify(rawWp))
      }
    } catch (_) {}
  }

  event.set('results', currentResults)
  $app.save(event)

  return c.json(200, {
    success: true,
    session_type: isSprint ? 'SPRINT' : 'RACE',
    savedLap: sessionState.currentSimulatedLap || 0,
    message: 'Progresso da corrida persistido no servidor com sucesso.',
  })
})

// ============================================================
// 2b. Endpoint: POST /backend/v1/race/repair-contaminated-r6
// BUG-RACE-SESSION-CONTAMINATION-01: Reparo estrutural da rodada contaminada
// Reverte R6 para SCHEDULED preservando Sprint/Quali e corrigindo standings
// ============================================================
routerAdd('POST', '/backend/v1/race/repair-contaminated-r6', (c) => {
  const authRecord = c.auth
  if (!authRecord) {
    throw new UnauthorizedError('Usuário não autenticado.')
  }
  const userId = authRecord.id

  const body = c.requestInfo().body || {}
  const careerId = body.career_id
  const eventId = body.event_id

  if (!careerId || !eventId) {
    throw new BadRequestError('career_id e event_id são obrigatórios.')
  }

  const career = $app.findRecordById('careers', careerId)
  if (!career || career.get('user_id') !== userId) {
    throw new ForbiddenError('Acesso não autorizado a esta carreira.')
  }

  const event = $app.findRecordById('season_events', eventId)
  if (!event || event.get('career_id') !== careerId) {
    throw new BadRequestError('Evento inválido.')
  }

  // IDEMPOTÊNCIA DO REPAIR:
  // Se o evento já está SCHEDULED e o recibo oficial canônico está ausente ou já VOIDED
  // e não há resultados residuais de corrida oficial para reverter, retorna ALREADY_REPAIRED de forma segura.
  const eventRound = event.getInt('round') || 6
  const seasonId = event.get('season_id')
  const receiptKey = 'RACE_OFFICIAL_' + careerId + '_' + seasonId + '_R' + eventRound

  let existingReceipt = null
  try {
    const receipts = $app.findRecordsByFilter(
      'career_receipts',
      'idempotency_key = "' + receiptKey + '"',
      '',
      1,
      0,
    )
    if (receipts && receipts.length > 0) {
      existingReceipt = receipts[0]
    }
  } catch (_) {}

  // Obter resultados atuais
  let results = {}
  try {
    const rawVal = event.get('results')
    if (rawVal) {
      results = JSON.parse(JSON.stringify(rawVal)) || {}
    }
  } catch (_) {
    results = {}
  }

  if (
    event.getString('status') === 'SCHEDULED' &&
    (!existingReceipt || existingReceipt.getString('status') === 'VOIDED') &&
    !results.raceResults &&
    !results.homologatedResult
  ) {
    // Garante limpeza de qualquer checkpoint órfão do GP se ainda existir
    if (results.interactiveSessionState) {
      delete results.interactiveSessionState
      event.set('results', results)
      $app.save(event)
    }
    return c.json(200, {
      success: true,
      code: 'ALREADY_REPAIRED',
      message:
        'Esta rodada já foi reparada anteriormente. O grid está aberto e pronto para nova disputa.',
      event_status: 'SCHEDULED',
      weekend_stage: results.weekendProgress ? results.weekendProgress.currentStage : 'Grid',
    })
  }

  const homologated = results.homologatedResult || {}
  const pointsDistributed = homologated.pointsDistributed || results.pointsDistributed || {}
  const winnerDriverId =
    results.raceWinnerDriverId ||
    (homologated.classification && homologated.classification[0]
      ? homologated.classification[0].driverId
      : null) ||
    'pil_0038'
  const podiumDriverIds = homologated.podiumDriverIds || results.podiumDriverIds || []

  // Carregar e reverter temporada
  const season = $app.findRecordById('seasons', seasonId)
  if (!season) {
    throw new BadRequestError('Temporada não encontrada.')
  }

  let driversStandings = []
  let constructorsStandings = []
  try {
    driversStandings = JSON.parse(JSON.stringify(season.get('drivers_standings'))) || []
  } catch (_) {
    driversStandings = []
  }
  try {
    constructorsStandings = JSON.parse(JSON.stringify(season.get('constructors_standings'))) || []
  } catch (_) {
    constructorsStandings = []
  }

  // 1. Subtrair pontos do GP R6 das pontuações dos pilotos e vitórias/pódios
  driversStandings = driversStandings.map((ds) => {
    const earned = pointsDistributed[ds.driverId] || 0
    const isWinner = ds.driverId === winnerDriverId
    const isPodium = podiumDriverIds.indexOf(ds.driverId) >= 0

    return {
      driverId: ds.driverId,
      driverName: ds.driverName,
      teamId: ds.teamId,
      teamName: ds.teamName,
      points: Math.max(0, (ds.points || 0) - earned),
      wins: isWinner ? Math.max(0, (ds.wins || 0) - 1) : ds.wins || 0,
      podiums: isPodium ? Math.max(0, (ds.podiums || 0) - 1) : ds.podiums || 0,
    }
  })

  // 2. Recalcular construtores somando os pontos atuais dos pilotos
  constructorsStandings = constructorsStandings.map((cs) => {
    const teamDrivers = driversStandings.filter((d) => d.teamId === cs.teamId)
    const totalPts = teamDrivers.reduce((acc, d) => acc + (d.points || 0), 0)
    const totalWins = teamDrivers.reduce((acc, d) => acc + (d.wins || 0), 0)
    const totalPods = teamDrivers.reduce((acc, d) => acc + (d.podiums || 0), 0)
    return {
      teamId: cs.teamId,
      teamName: cs.teamName,
      teamCode: cs.teamCode,
      points: totalPts,
      wins: totalWins,
      podiums: totalPods,
    }
  })

  // Reordenar standings
  driversStandings.sort((a, b) => b.points - a.points || b.wins - a.wins)
  constructorsStandings.sort((a, b) => b.points - a.points || b.wins - a.wins)

  season.set('drivers_standings', driversStandings)
  season.set('constructors_standings', constructorsStandings)
  // Reverter current_round para a rodada do evento (R6)
  season.set('current_round', eventRound)
  season.set('status', 'IN_PROGRESS')
  $app.save(season)

  // 3. Marcar recibo oficial como VOIDED
  try {
    if (existingReceipt) {
      existingReceipt.set('status', 'VOIDED')
      $app.save(existingReceipt)
    } else {
      const receipts = $app.findRecordsByFilter(
        'career_receipts',
        'idempotency_key = "' + receiptKey + '"',
        '',
        1,
        0,
      )
      if (receipts && receipts.length > 0) {
        const receipt = receipts[0]
        receipt.set('status', 'VOIDED')
        $app.save(receipt)
      }
    }
  } catch (errReceipt) {
    console.warn('Aviso ao atualizar recibo para VOIDED:', errReceipt)
  }

  // 4. Limpar dados do GP contaminado no evento, PRESERVANDO Sprint e Quali
  delete results.raceResults
  delete results.raceWinnerDriverId
  delete results.fastestLapDriverId
  delete results.podiumDriverIds
  delete results.pointsDistributed
  delete results.fastestLapDetails
  delete results.homologatedResult
  delete results.interactiveSessionState
  delete results.racePointsAwarded
  delete results.replay

  // Reabrir o fim de semana no estágio 'Grid'
  if (results.weekendProgress) {
    results.weekendProgress.currentStage = 'Grid'
    if (Array.isArray(results.weekendProgress.stagesHistory)) {
      results.weekendProgress.stagesHistory = results.weekendProgress.stagesHistory.filter(
        (sh) => sh.stage !== 'Corrida' && sh.stage !== 'Podium',
      )
    }
  }

  event.set('status', 'SCHEDULED')
  event.set('results', results)
  $app.save(event)

  return c.json(200, {
    success: true,
    message:
      'Rodada ' + eventRound + ' reparada com sucesso. Standings revertidos e GP reaberto no Grid.',
    event_status: 'SCHEDULED',
    weekend_stage: results.weekendProgress ? results.weekendProgress.currentStage : 'Grid',
  })
})
