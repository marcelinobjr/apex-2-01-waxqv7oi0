// pocketbase/hooks/apex21_game_clock.js
// APEX GP MANAGER 2.01 — APEX_21 / R03 — RELÓGIO DO JOGO
//
// Fonte temporal única por carreira, persistida em career_state (game_date +
// game_clock). Este arquivo NÃO processa esporte: não concede pontos, não move
// dinheiro, não instala peças e não homologa resultado. Ele move a DATA e
// devolve o estado da agenda. Quem aplica efeito esportivo continua sendo
// season_events / weekendStateService / raceEngine, como antes.
//
// ARQUITETURA OBRIGATÓRIA DO JSVM
// O PocketBase executa cada callback em um pool de VM separado: funções e
// constantes declaradas no topo do arquivo NÃO existem dentro do callback
// (ReferenceError em runtime, embora o build passe). Por isso TODA a lógica
// vive dentro de cada handler, repetida — é o padrão dos outros hooks deste
// projeto. Não extraia helpers para o topo.
//
// IDEMPOTÊNCIA
// Cada avanço grava um recibo em career_receipts com chave derivada de
// (carreira, data de origem, destino, tipo). Repetir o clique, dar refresh ou
// abrir duas abas devolve already_applied = true sem mover a data duas vezes.
//
// MONOTONIA E FUSO
// O destino nunca é anterior à data corrente, e a data é AAAA-MM-DD em texto:
// o relógio do navegador nunca entra na conta.
//
// ROTAS
// GET  /backend/v1/career/clock?career_id=...   → estado temporal + agenda
// POST /backend/v1/career/advance               → avança a data

routerAdd('GET', '/backend/v1/career/clock', (c) => {
  const careerId = c.request.url.query().get('career_id') || ''
  if (!careerId) throw new BadRequestError('career_id é obrigatório.')

  // ---- autorização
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

  // ---- helpers locais (escopo do callback)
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

  function addDays(isoDate, days) {
    const parts = String(isoDate).split('-')
    const base = Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]))
    return new Date(base + days * 86400000).toISOString().slice(0, 10)
  }

  let careerState = null
  try {
    careerState = $app.findFirstRecordByFilter('career_state', 'career_id = "' + careerId + '"')
  } catch (_) {
    throw new BadRequestError('Carreira sem estado (career_state). Abra Minha Equipe uma vez.')
  }

  let season = null
  try {
    const list = $app.findRecordsByFilter(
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

  // Calendário REAL da carreira (snapshot canônico da criação).
  const frozen = readJson(career, 'calendar_frozen', null)
  const calendar =
    frozen && Array.isArray(frozen.rounds) && frozen.rounds.length > 0
      ? {
          year: frozen.year || career.getInt('current_year') || 2026,
          rounds: frozen.rounds,
          roundsCount: frozen.roundsCount || frozen.rounds.length,
        }
      : null

  // ---- contexto esportivo (sem recálculo)
  const phase = {
    phase: 'PRE_SEASON',
    currentRound: season ? season.getInt('current_round') || 1 : 1,
    totalRounds: season ? season.getInt('total_rounds') || 0 : 0,
    eventId: '',
    weekendStage: '',
    weekendFormat: '',
    blocked: false,
    blockedReason: '',
    blockedRoute: '',
    homologatedRounds: 0,
  }

  if (season) {
    let events = []
    try {
      events = $app.findRecordsByFilter(
        'season_events',
        'season_id = "' + season.id + '"',
        'round',
        0,
        0,
      )
    } catch (_) {
      events = []
    }

    let homologadas = 0
    let current = null
    for (let i = 0; i < events.length; i++) {
      const r = readJson(events[i], 'results', {}) || {}
      if (r.homologatedResult) homologadas = homologadas + 1
      if (events[i].getInt('round') === phase.currentRound) current = events[i]
    }
    phase.homologatedRounds = homologadas

    if (current) {
      const res = readJson(current, 'results', {}) || {}
      phase.eventId = current.id
      phase.weekendFormat = current.getString('weekend_format') || ''
      const progress = res.weekendProgress || null

      if (res.homologatedResult) {
        phase.phase = 'POST_GP'
      } else if (progress && progress.currentStage) {
        phase.weekendStage = progress.currentStage
        phase.phase = progress.currentStage === 'BRIEFING' ? 'GP_PREP' : 'WEEKEND'
        if (progress.currentStage !== 'BRIEFING' && progress.currentStage !== 'Podium') {
          phase.blocked = true
          phase.blockedReason =
            'O fim de semana da rodada ' +
            phase.currentRound +
            ' está em andamento (etapa ' +
            progress.currentStage +
            '). Conclua a sessão antes de avançar a data.'
          phase.blockedRoute = '/temporada/fim-de-semana/' + current.id
        }
      } else {
        phase.phase = 'GP_PREP'
      }
    }
  }

  // ---- agenda projetada a partir do calendário REAL
  const agenda = []
  if (calendar) {
    const start = Date.UTC(calendar.year, 2, 8) // 8 de março do ano da temporada
    for (let i = 0; i < calendar.rounds.length; i++) {
      const round = calendar.rounds[i]
      const roundNumber = round.round || i + 1
      const gpIso = new Date(start + (roundNumber - 1) * 7 * 86400000).toISOString().slice(0, 10)
      const nome =
        round.circuitName || round.trackName || round.circuitId || 'Rodada ' + roundNumber
      agenda.push({
        id: 'GP_R' + roundNumber,
        date: gpIso,
        kind: 'GP',
        title: 'GP — ' + nome,
        ownerModule: 'temporada',
        actionRoute: '/temporada',
        status:
          roundNumber < phase.currentRound
            ? 'DONE'
            : roundNumber === phase.currentRound
              ? 'CURRENT'
              : 'PLANNED',
        mandatory: true,
        refId: 'R' + roundNumber,
        meta: {
          round: roundNumber,
          circuitId: round.circuitId || '',
          format: round.format || round.weekendFormat || 'CONVENTIONAL',
        },
      })
    }
  }

  // ---- data corrente: a gravada manda; sem data, deriva da agenda
  const storedDate = careerState.getString('game_date') || ''
  const clock = readJson(careerState, 'game_clock', {}) || {}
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

  const seasonYear = season ? season.getInt('year') : career.getInt('current_year') || 2026

  return c.json(200, {
    ok: true,
    careerId: careerId,
    seasonYear: seasonYear,
    seasonId: season ? season.id : '',
    gameDate: gameDate,
    derived: derived,
    phase: phase.phase,
    currentRound: phase.currentRound,
    totalRounds: phase.totalRounds || (calendar ? calendar.roundsCount : 0),
    eventId: phase.eventId,
    weekendStage: phase.weekendStage,
    weekendFormat: phase.weekendFormat,
    homologatedRounds: phase.homologatedRounds,
    blocked: phase.blocked,
    blockedReason: phase.blockedReason,
    blockedRoute: phase.blockedRoute,
    nextEvent: nextEvent,
    agenda: agenda,
    calendarAvailable: !!calendar,
    lastAdvanceAt: clock.lastAdvanceAt || '',
    lastAdvanceKind: clock.lastAdvanceKind || '',
  })
})
