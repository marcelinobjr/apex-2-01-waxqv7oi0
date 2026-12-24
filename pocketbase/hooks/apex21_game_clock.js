// pocketbase/hooks/apex21_game_clock.js
// APEX GP MANAGER 2.01 — APEX_21 / R03 — RELÓGIO DO JOGO
//
// Fonte temporal única por carreira, persistida em career_state (game_date +
// game_clock). Este arquivo NÃO processa esporte: não concede pontos, não move
// dinheiro, não instala peças e não homologa resultado. Ele move a DATA e
// devolve o estado da agenda. Quem aplica efeito esportivo continua sendo
// season_events / weekendStateService / raceEngine, como antes.
//
// POR QUE ASSIM
// -------------
// - Idempotência: cada avanço grava um recibo em career_receipts com chave
//   derivada de (carreira, data de origem, destino, tipo). Repetir o clique,
//   dar refresh ou abrir duas abas devolve already_applied = true sem mover a
//   data duas vezes — o defeito clássico de relógio em frontend.
// - Monotônico: o destino nunca é anterior à data corrente. Não há como voltar
//   o tempo por URL, duplo clique ou fuso do aparelho.
// - Fuso: a data é AAAA-MM-DD em texto. O relógio do navegador não entra na
//   conta; "hoje" é o que está gravado no banco.
// - Bloqueio legítimo: se a fase atual exige uma sessão obrigatória (fim de
//   semana em andamento), o avanço é RECUSADO com motivo e rota — nunca
//   "simula sucesso" pulando a etapa.
//
// ROTAS
// -----
// GET  /backend/v1/career/clock?career_id=...   → estado temporal + agenda
// POST /backend/v1/career/advance               → avança a data

const CLOCK_VERSION = 1
const ADVANCE_KINDS = ['DAY', 'EVENT', 'SESSION', 'GP', 'SEASON']

/** Soma dias a uma data AAAA-MM-DD, sem depender do fuso do processo. */
function addDays(isoDate, days) {
  const parts = String(isoDate).split('-')
  const base = Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]))
  const next = new Date(base + days * 86400000)
  return next.toISOString().slice(0, 10)
}

/** Lê o JSON do banco CRU (bytes no JSVM) e devolve objeto. */
function readJson(record, field, fallback) {
  try {
    const raw = record.getString(field)
    if (!raw || raw === 'null') return fallback
    const parsed = JSON.parse(raw)
    return parsed === null ? fallback : parsed
  } catch (_) {
    return fallback
  }
}

/**
 * Calendário real da carreira: usa careers.calendar_frozen (snapshot canônico
 * gravado na criação). Nunca fixa ano, número de corridas nem formato.
 */
function readCalendar(career) {
  const frozen = readJson(career, 'calendar_frozen', null)
  if (!frozen || !Array.isArray(frozen.rounds) || frozen.rounds.length === 0) {
    return null
  }
  return {
    year: frozen.year || career.getInt('current_year') || 2026,
    rounds: frozen.rounds,
    roundsCount: frozen.roundsCount || frozen.rounds.length,
  }
}

/**
 * Gera a agenda projetada da temporada a partir do calendário real.
 * A data de cada rodada é uma PROJEÇÃO de calendário (uma semana por rodada),
 * não um fato esportivo: resultados continuam vindo de season_events.
 */
function buildSeasonAgenda(career, calendar, currentRound) {
  if (!calendar) return []
  const year = calendar.year
  const start = new Date(Date.UTC(year, 2, 8)) // 8 de março do ano da temporada
  const agenda = []

  for (let i = 0; i < calendar.rounds.length; i++) {
    const round = calendar.rounds[i]
    const roundNumber = round.round || i + 1
    const gpDate = new Date(start.getTime() + (roundNumber - 1) * 7 * 86400000)
    const gpIso = gpDate.toISOString().slice(0, 10)
    const format = round.format || round.weekendFormat || 'CONVENTIONAL'
    const nome = round.circuitName || round.trackName || round.circuitId || 'Rodada ' + roundNumber

    agenda.push({
      id: 'GP_R' + roundNumber,
      date: gpIso,
      kind: 'GP',
      title: 'GP — ' + nome,
      ownerModule: 'temporada',
      actionRoute: '/temporada',
      status:
        roundNumber < currentRound ? 'DONE' : roundNumber === currentRound ? 'CURRENT' : 'PLANNED',
      mandatory: true,
      refId: 'R' + roundNumber,
      meta: { round: roundNumber, circuitId: round.circuitId || '', format: format },
    })
  }
  return agenda
}

/**
 * Contexto esportivo atual, lido das fontes canônicas (sem recálculo).
 * Devolve a fase e se há bloqueio legítimo ao avanço da DATA.
 */
function readSportContext(app, careerId, season) {
  const out = {
    phase: 'PRE_SEASON',
    currentRound: season ? season.getInt('current_round') || 1 : 1,
    totalRounds: season ? season.getInt('total_rounds') || 0 : 0,
    eventId: '',
    weekendStage: '',
    weekendFormat: '',
    blocked: false,
    blockedReason: '',
    blockedRoute: '',
    lastHomologatedRound: 0,
  }
  if (!season) return out

  let events = []
  try {
    events = app.findRecordsByFilter(
      'season_events',
      'season_id = "' + season.id + '"',
      'round',
      0,
      0,
    )
  } catch (_) {
    return out
  }
  if (events.length === 0) return out

  // Rodada corrente sem resultado homologado = semana de GP em andamento.
  let current = null
  for (let i = 0; i < events.length; i++) {
    if (events[i].getInt('round') === out.currentRound) {
      current = events[i]
      break
    }
  }

  let homologadas = 0
  for (let i = 0; i < events.length; i++) {
    const results = readJson(events[i], 'results', {}) || {}
    if (results.homologatedResult) homologadas = homologadas + 1
  }
  out.lastHomologatedRound = homologadas

  if (!current) return out

  const results = readJson(current, 'results', {}) || {}
  const progress = results.weekendProgress || null
  out.eventId = current.id
  out.weekendFormat = current.getString('weekend_format') || ''

  if (results.homologatedResult) {
    // GP da rodada corrente já homologado: pós-GP, avanço liberado até a próxima.
    out.phase = 'POST_GP'
    return out
  }

  if (progress && progress.currentStage) {
    out.weekendStage = progress.currentStage
    out.phase = progress.currentStage === 'BRIEFING' ? 'GP_PREP' : 'WEEKEND'
    // Bloqueio: fim de semana começou (passou do briefing) e não terminou.
    if (progress.currentStage !== 'BRIEFING' && progress.currentStage !== 'Podium') {
      out.blocked = true
      out.blockedReason =
        'O fim de semana da rodada ' +
        out.currentRound +
        ' está em andamento (etapa ' +
        progress.currentStage +
        '). Conclua a sessão antes de avançar a data.'
      out.blockedRoute = '/temporada/fim-de-semana/' + current.id
    }
    return out
  }

  // Sem progresso e sem homologação: semana de GP ainda não iniciada.
  out.phase = 'GP_PREP'
  return out
}

/** Estado temporal completo de uma carreira. */
function buildClockState(app, career) {
  const careerId = career.id
  let state = null
  try {
    state = app.findFirstRecordByFilter('career_state', 'career_id = "' + careerId + '"')
  } catch (_) {
    return { ok: false, reason: 'NO_CAREER_STATE' }
  }

  let season = null
  try {
    const list = app.findRecordsByFilter(
      'seasons',
      'career_id = "' + careerId + '"',
      '-year,-created',
      1,
      0,
    )
    if (list.length > 0) season = list[0]
  } catch (_) {
    /* segue sem temporada */
  }

  const clock = readJson(state, 'game_clock', {}) || {}
  const storedDate = state.getString('game_date') || ''
  const calendar = readCalendar(career)
  const sport = readSportContext(app, careerId, season)
  const seasonYear = season ? season.getInt('year') : career.getInt('current_year') || 2026

  const agenda = buildSeasonAgenda(career, calendar, sport.currentRound)

  // A data gravada manda. Se não houver data (carreira legada), derivamos uma
  // coerente com a agenda — sem gravar: leitura não tem efeito colateral.
  let gameDate = storedDate
  let derived = false
  if (!gameDate) {
    derived = true
    const firstGp = agenda.length > 0 ? agenda[0].date : ''
    gameDate = firstGp ? addDays(firstGp, -4) : ''
  }

  let nextEvent = null
  for (let i = 0; i < agenda.length; i++) {
    if (agenda[i].date >= gameDate) {
      nextEvent = agenda[i]
      break
    }
  }

  return {
    ok: true,
    careerId: careerId,
    seasonYear: seasonYear,
    seasonId: season ? season.id : '',
    gameDate: gameDate,
    derived: derived,
    phase: sport.phase,
    currentRound: sport.currentRound,
    totalRounds: sport.totalRounds || (calendar ? calendar.roundsCount : 0),
    eventId: sport.eventId,
    weekendStage: sport.weekendStage,
    weekendFormat: sport.weekendFormat,
    homologatedRounds: sport.lastHomologatedRound,
    blocked: sport.blocked,
    blockedReason: sport.blockedReason,
    blockedRoute: sport.blockedRoute,
    nextEvent: nextEvent,
    agenda: agenda,
    calendarAvailable: !!calendar,
    lastAdvanceAt: clock.lastAdvanceAt || '',
    lastAdvanceKind: clock.lastAdvanceKind || '',
  }
}

/** Autoriza: a carreira precisa pertencer ao usuário autenticado. */
function requireOwnedCareer(c, careerId) {
  if (!c.auth) throw new UnauthorizedError('Usuário não autenticado.')
  let career = null
  try {
    career = $app.findRecordById('careers', careerId)
  } catch (_) {
    throw new BadRequestError('Carreira não encontrada: ' + careerId)
  }
  const owner = career.getString('user_id')
  const role = c.auth.getString('role')
  const isAdmin = role === 'SUPERADMIN' || role === 'admin' || role === 'ADMIN'
  if (owner !== c.auth.id && !isAdmin) {
    throw new ForbiddenError('Acesso não autorizado a esta carreira.')
  }
  return career
}

routerAdd('GET', '/backend/v1/career/clock', (c) => {
  const careerId = c.request.url.query().get('career_id') || ''
  if (!careerId) throw new BadRequestError('career_id é obrigatório.')
  const career = requireOwnedCareer(c, careerId)
  const state = buildClockState($app, career)
  if (!state.ok) {
    throw new BadRequestError('Carreira sem estado (career_state). Abra Minha Equipe uma vez.')
  }
  return c.json(200, state)
})

routerAdd('POST', '/backend/v1/career/advance', (c) => {
  const body = c.requestInfo().body || {}
  const careerId = String(body.career_id || '').trim()
  const kind = String(body.kind || 'DAY').toUpperCase()

  if (!careerId) throw new BadRequestError('career_id é obrigatório.')
  if (ADVANCE_KINDS.indexOf(kind) === -1) {
    throw new BadRequestError('kind inválido. Use DAY, EVENT, SESSION, GP ou SEASON.')
  }

  const career = requireOwnedCareer(c, careerId)
  const before = buildClockState($app, career)
  if (!before.ok) {
    throw new BadRequestError('Carreira sem estado (career_state). Abra Minha Equipe uma vez.')
  }

  // Sem calendário não há para onde avançar: não inventamos GP nem data.
  if (!before.calendarAvailable) {
    return c.json(200, {
      ok: false,
      reason: 'NO_CALENDAR',
      message: 'Esta carreira não tem calendário congelado. A agenda não pode ser projetada.',
      clock: before,
    })
  }

  // Bloqueio legítimo: etapa esportiva obrigatória em aberto.
  if (before.blocked) {
    return c.json(200, {
      ok: false,
      reason: 'BLOCKED_BY_SPORT',
      message: before.blockedReason,
      route: before.blockedRoute,
      clock: before,
    })
  }

  let target = before.gameDate

  if (kind === 'DAY') {
    target = addDays(before.gameDate, 1)
    // Não passa por cima de um GP: para na véspera.
    if (before.nextEvent && target >= before.nextEvent.date) {
      target = addDays(before.nextEvent.date, -1)
      if (target < before.gameDate) target = before.gameDate
    }
  } else if (kind === 'EVENT' || kind === 'GP') {
    if (before.nextEvent) target = before.nextEvent.date
  } else if (kind === 'SESSION' || kind === 'SEASON') {
    // A sessão é conduzida pelo WeekendHubPage (serviço canônico) e a virada
    // anual pelo encerramento oficial. Mover data aqui seria simular sucesso.
    return c.json(200, {
      ok: false,
      reason: 'USE_SPORT_FLOW',
      message:
        kind === 'SESSION'
          ? 'Avanço de sessão acontece dentro do fim de semana, na tela do evento.'
          : 'A virada de temporada é feita pelo encerramento anual oficial.',
      route: '/temporada',
      clock: before,
    })
  }

  if (target <= before.gameDate) {
    return c.json(200, {
      ok: false,
      reason: 'NOTHING_TO_ADVANCE',
      message: 'Não há para onde avançar: a data já está no próximo compromisso.',
      clock: before,
    })
  }

  const movedTo = target

  // --- Idempotência: carreira + origem + destino + tipo.
  const receiptKey = 'APEX21_CLOCK_' + careerId + '_' + before.gameDate + '_' + movedTo + '_' + kind

  let alreadyApplied = false
  try {
    const existing = $app.findFirstRecordByFilter(
      'career_receipts',
      'idempotency_key = "' + receiptKey + '"',
    )
    if (existing) alreadyApplied = true
  } catch (_) {
    /* não existe: segue */
  }

  if (!alreadyApplied) {
    try {
      const state = $app.findFirstRecordByFilter('career_state', 'career_id = "' + careerId + '"')
      const clock = readJson(state, 'game_clock', {}) || {}

      // Recibo ANTES de mover: um retry encontra a marca.
      const receiptsCol = $app.findCollectionByNameOrId('career_receipts')
      const receipt = new Record(receiptsCol)
      receipt.set('career_id', careerId)
      receipt.set('user_id', career.get('user_id'))
      receipt.set('action_type', 'APEX21_CLOCK_ADVANCE')
      receipt.set('idempotency_key', receiptKey)
      receipt.set('status', 'EXECUTED')
      receipt.set('payload', {
        from: before.gameDate,
        to: movedTo,
        kind: kind,
        at: new Date().toISOString(),
      })
      $app.save(receipt)

      state.set('game_date', movedTo)
      state.set('game_clock', {
        version: CLOCK_VERSION,
        seasonYear: clock.seasonYear || before.seasonYear,
        currentRound: before.currentRound,
        totalRounds: before.totalRounds,
        lastAdvanceAt: new Date().toISOString(),
        lastAdvanceKind: kind,
        lastReceiptKey: receiptKey,
        agenda: clock.agenda || [],
      })
      $app.save(state)
    } catch (e) {
      // Falha parcial: a data NÃO avançou. Devolvemos o estado real.
      return c.json(500, {
        ok: false,
        reason: 'PERSIST_FAILED',
        message: 'Não foi possível gravar o avanço: ' + String(e && e.message ? e.message : e),
        clock: buildClockState($app, career),
      })
    }
  }

  const after = buildClockState($app, career)
  return c.json(200, {
    ok: true,
    alreadyApplied: alreadyApplied,
    from: before.gameDate,
    to: movedTo,
    kind: kind,
    receiptKey: receiptKey,
    clock: after,
  })
})
