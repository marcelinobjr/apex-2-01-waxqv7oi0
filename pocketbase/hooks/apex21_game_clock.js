// pocketbase/hooks/apex21_game_clock.js
// APEX GP MANAGER 2.01 — APEX_21 / R03 — RELÓGIO DO JOGO (leitura)
//
// Estado temporal da carreira ativa: data do jogo, fase da temporada, agenda
// projetada e bloqueio legítimo. Persistido em career_state (game_date +
// game_clock). Este arquivo NÃO processa esporte: pontos, dinheiro, peças,
// contratos e homologação continuam nos serviços canônicos.
//
// ARQUITETURA DO JSVM
// O PocketBase roda cada callback num pool de VM separado: nada declarado no
// topo do arquivo existe dentro do handler. Por isso a lógica vive inteira
// dentro do callback — e o avanço da data mora em arquivo próprio
// (apex21_game_clock_advance.js), que repete o que precisa.
//
// FONTE DAS RODADAS (importante)
// A agenda sai de `season_events` da temporada da carreira — são as rodadas
// REALMENTE criadas, com circuito e formato reais. `careers.calendar_frozen`
// é usado como fallback (carreiras antigas sem eventos). `official_calendars`
// NÃO é lido: está vazio neste projeto e não é a fonte da carreira.
//
// FUSO: a data é AAAA-MM-DD em texto. O relógio do navegador nunca entra.

routerAdd('GET', '/backend/v1/career/clock', (c) => {
  const careerId = c.request.url.query().get('career_id') || ''
  if (!careerId) throw new BadRequestError('career_id é obrigatório.')

  // ---- autorização: a carreira precisa pertencer ao usuário autenticado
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

  const currentRound = season ? season.getInt('current_round') || 1 : 1
  const seasonYear = season ? season.getInt('year') : career.getInt('current_year') || 2026

  // ---- RODADAS: season_events é a fonte real da carreira
  let events = []
  if (season) {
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
  }

  // ---- FASE E BLOQUEIO (lidos do progresso canônico do fim de semana)
  let phase = 'PRE_SEASON'
  let blocked = false
  let blockedReason = ''
  let blockedRoute = ''
  let weekendStage = ''
  let weekendFormat = ''
  let eventId = ''
  let homologatedRounds = 0

  for (let i = 0; i < events.length; i++) {
    const r = readJson(events[i], 'results', {}) || {}
    if (r.homologatedResult) homologatedRounds = homologatedRounds + 1
    if (events[i].getInt('round') !== currentRound) continue

    eventId = events[i].id
    weekendFormat = events[i].getString('weekend_format') || ''
    const progress = r.weekendProgress || null

    if (r.homologatedResult) {
      // Rodada corrente homologada: pós-GP. Avanço liberado até a próxima.
      phase = 'POST_GP'
    } else if (progress && progress.currentStage) {
      weekendStage = progress.currentStage
      if (progress.currentStage === 'BRIEFING') {
        phase = 'GP_PREP'
      } else if (progress.currentStage === 'Podium') {
        // Pódio sem homologação = resultado aguardando homologação oficial.
        phase = 'POST_GP'
      } else {
        phase = 'WEEKEND'
        blocked = true
        blockedReason =
          'O fim de semana da rodada ' +
          currentRound +
          ' está em andamento (etapa ' +
          progress.currentStage +
          '). Conclua a sessão antes de avançar a data.'
        blockedRoute = '/temporada/fim-de-semana/' + events[i].id
      }
    } else {
      phase = 'GP_PREP'
    }
  }

  // ---- AGENDA projetada. Datas são PROJEÇÃO de calendário (uma rodada por
  // semana a partir de 8 de março do ano da temporada), nunca fato esportivo:
  // resultado continua vindo de season_events.
  const agenda = []
  const totalRounds = events.length
  if (totalRounds > 0) {
    const start = Date.UTC(seasonYear, 2, 8)
    for (let i = 0; i < events.length; i++) {
      const roundNumber = events[i].getInt('round') || i + 1
      const gpIso = new Date(start + (roundNumber - 1) * 7 * 86400000).toISOString().slice(0, 10)
      const circuitId = events[i].getString('circuit_id') || ''
      const trackName = events[i].getString('track_name') || 'Rodada ' + roundNumber
      const fmt = events[i].getString('weekend_format') || 'STANDARD'

      agenda.push({
        id: 'GP_R' + roundNumber,
        date: gpIso,
        kind: 'GP',
        title: 'GP — ' + trackName,
        ownerModule: 'temporada',
        actionRoute: '/temporada',
        status:
          roundNumber < currentRound
            ? 'DONE'
            : roundNumber === currentRound
              ? 'CURRENT'
              : 'PLANNED',
        mandatory: true,
        refId: 'R' + roundNumber,
        meta: {
          round: roundNumber,
          circuitId: circuitId,
          format: fmt === 'SPRINT' ? 'SPRINT' : 'CONVENTIONAL',
        },
      })
    }
  }

  // ---- DATA: a gravada manda. Sem data (carreira legada), deriva da rodada
  // corrente — sem gravar: leitura não tem efeito colateral.
  const storedDate = careerState.getString('game_date') || ''
  const clock = readJson(careerState, 'game_clock', {}) || {}
  let gameDate = storedDate
  let derived = false
  if (!gameDate) {
    derived = true
    const start = Date.UTC(seasonYear, 2, 8)
    const roundGp = new Date(start + (currentRound - 1) * 7 * 86400000).toISOString().slice(0, 10)
    gameDate = addDays(roundGp, -4)
  }

  let nextEvent = null
  for (let i = 0; i < agenda.length; i++) {
    if (agenda[i].date >= gameDate) {
      nextEvent = agenda[i]
      break
    }
  }

  return c.json(200, {
    ok: true,
    careerId: careerId,
    seasonYear: seasonYear,
    seasonId: season ? season.id : '',
    gameDate: gameDate,
    derived: derived,
    phase: phase,
    currentRound: currentRound,
    totalRounds: totalRounds,
    eventId: eventId,
    weekendStage: weekendStage,
    weekendFormat: weekendFormat,
    homologatedRounds: homologatedRounds,
    blocked: blocked,
    blockedReason: blockedReason,
    blockedRoute: blockedRoute,
    nextEvent: nextEvent,
    agenda: agenda,
    calendarAvailable: totalRounds > 0,
    lastAdvanceAt: clock.lastAdvanceAt || '',
    lastAdvanceKind: clock.lastAdvanceKind || '',
  })
})
