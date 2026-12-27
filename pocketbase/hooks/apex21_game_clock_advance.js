// pocketbase/hooks/apex21_game_clock_advance.js
// APEX GP MANAGER 2.01 — APEX_21 / R03 — AVANÇO DO RELÓGIO DO JOGO
//
// Par do apex21_game_clock.js (que serve GET /clock). Separado porque o JSVM do
// PocketBase roda cada callback num pool de VM separado: helpers de topo não
// existem dentro do handler, então cada um carrega a própria lógica.
//
// O QUE FAZ
// Move career_state.game_date, com recibo idempotente em career_receipts.
// NÃO processa esporte: pontos, dinheiro, peças, contratos e homologação
// continuam pertencendo aos serviços canônicos.
//
// REGRAS
// - Monotônico: nunca volta no tempo (nem com duplo clique, retry ou fuso).
// - Idempotente: chave (carreira, origem, destino, tipo); repetir devolve
//   alreadyApplied = true sem mover de novo.
// - Bloqueio legítimo: fim de semana em andamento recusa o avanço com motivo e
//   rota. Nunca "simula sucesso" pulando etapa obrigatória.
// - SESSION e SEASON não movem data: pertencem ao fluxo esportivo canônico.
// - Fonte das rodadas: season_events da temporada (as rodadas realmente
//   criadas). Sem eventos, não há agenda — e não inventamos GP.

routerAdd('POST', '/backend/v1/career/advance', (c) => {
  const ADVANCE_KINDS = ['DAY', 'EVENT', 'SESSION', 'GP', 'SEASON']
  const body = c.requestInfo().body || {}
  const careerId = String(body.career_id || '').trim()
  const kind = String(body.kind || 'DAY').toUpperCase()

  if (!careerId) throw new BadRequestError('career_id é obrigatório.')
  if (ADVANCE_KINDS.indexOf(kind) === -1) {
    throw new BadRequestError('kind inválido. Use DAY, EVENT, SESSION, GP ou SEASON.')
  }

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

  // ---- helpers locais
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

  // ---- rodadas REAIS da carreira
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

  if (events.length === 0) {
    return c.json(200, {
      ok: false,
      reason: 'NO_CALENDAR',
      message: 'Esta carreira não tem rodadas criadas. A agenda não pode ser projetada.',
    })
  }

  const currentRound = season ? season.getInt('current_round') || 1 : 1
  const seasonYear = season ? season.getInt('year') : career.getInt('current_year') || 2026
  const totalRounds = events.length

  // ---- fase e bloqueio (do progresso canônico do fim de semana)
  let blocked = false
  let blockedReason = ''
  let blockedRoute = ''
  let phase = 'PRE_SEASON'

  for (let i = 0; i < events.length; i++) {
    if (events[i].getInt('round') !== currentRound) continue
    const res = readJson(events[i], 'results', {}) || {}
    const progress = res.weekendProgress || null

    if (res.homologatedResult) {
      phase = 'POST_GP'
    } else if (progress && progress.currentStage) {
      if (progress.currentStage === 'BRIEFING' || progress.currentStage === 'Podium') {
        phase = progress.currentStage === 'BRIEFING' ? 'GP_PREP' : 'POST_GP'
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

  if (blocked) {
    return c.json(200, {
      ok: false,
      reason: 'BLOCKED_BY_SPORT',
      message: blockedReason,
      route: blockedRoute,
    })
  }

  // ---- agenda: próxima rodada a partir da data corrente
  const start = Date.UTC(seasonYear, 2, 8)
  let nextDate = ''
  for (let i = 0; i < events.length; i++) {
    const roundNumber = events[i].getInt('round') || i + 1
    const gpIso = new Date(start + (roundNumber - 1) * 7 * 86400000).toISOString().slice(0, 10)
    if (gpIso >= nextDate) {
      /* no-op: apenas para deixar claro que a ordem é por round */
    }
    if (roundNumber >= currentRound) {
      nextDate = gpIso
      break
    }
  }

  // DATA DE PARTIDA: a gravada manda, EXCETO quando o esporte já andou além dela.
  //
  // Paridade com a leitura (apex21_game_clock.js): homologar um GP não move o
  // relógio, então `game_date` fica presa na rodada 1 enquanto a temporada vai
  // para a 5. Sem esta correção o avanço recusava com NOTHING_TO_ADVANCE, porque
  // o destino calculado era anterior à data gravada — a "central parada".
  //
  // A regra é a mesma da leitura: véspera da rodada corrente, quando a rodada
  // anterior está homologada. O `storedDate` continua sendo o valor GRAVADO (é
  // ele que entra na chave de idempotência); o que muda é o ponto de partida do
  // cálculo (`baseDate`).
  let storedDate = careerState.getString('game_date') || ''
  let dateReconciled = false
  {
    const startBase = Date.UTC(seasonYear, 2, 8)
    const roundGp = new Date(startBase + (currentRound - 1) * 7 * 86400000)
      .toISOString()
      .slice(0, 10)
    const vespera = addDays(roundGp, -4)

    let homologated = 0
    for (let i = 0; i < events.length; i++) {
      const res = readJson(events[i], 'results', {}) || {}
      if (res.homologatedResult) homologated = homologated + 1
    }

    if (!storedDate) {
      storedDate = vespera
      dateReconciled = true
    } else if (storedDate < vespera && homologated >= currentRound - 1) {
      storedDate = vespera
      dateReconciled = true
    }
  }

  let target = storedDate

  if (kind === 'DAY') {
    target = addDays(storedDate, 1)
    // Não passa por cima de um GP: para na véspera.
    if (nextDate && target >= nextDate) {
      target = addDays(nextDate, -1)
      if (target < storedDate) target = storedDate
    }
  } else if (kind === 'EVENT' || kind === 'GP') {
    if (nextDate && nextDate > storedDate) {
      target = nextDate
    } else {
      // Rodada corrente já no dia dela: procura a rodada seguinte.
      for (let i = 0; i < events.length; i++) {
        const roundNumber = events[i].getInt('round') || i + 1
        if (roundNumber <= currentRound) continue
        target = new Date(start + (roundNumber - 1) * 7 * 86400000).toISOString().slice(0, 10)
        break
      }
    }
  } else {
    return c.json(200, {
      ok: false,
      reason: 'USE_SPORT_FLOW',
      message:
        kind === 'SESSION'
          ? 'Avanço de sessão acontece dentro do fim de semana, na tela do evento.'
          : 'A virada de temporada é feita pelo encerramento anual oficial.',
      route: '/temporada',
    })
  }

  if (target <= storedDate) {
    return c.json(200, {
      ok: false,
      reason: 'NOTHING_TO_ADVANCE',
      message: 'Não há para onde avançar: a data já está no próximo compromisso.',
    })
  }

  // ---- idempotência
  const receiptKey = 'APEX21_CLOCK_' + careerId + '_' + storedDate + '_' + target + '_' + kind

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
      // Recibo ANTES de mover: um retry encontra a marca.
      const receiptsCol = $app.findCollectionByNameOrId('career_receipts')
      const receipt = new Record(receiptsCol)
      receipt.set('career_id', careerId)
      receipt.set('user_id', career.get('user_id'))
      receipt.set('action_type', 'APEX21_CLOCK_ADVANCE')
      receipt.set('idempotency_key', receiptKey)
      receipt.set('status', 'EXECUTED')
      receipt.set('payload', {
        from: storedDate,
        to: target,
        kind: kind,
        at: new Date().toISOString(),
      })
      $app.save(receipt)

      const clock = readJson(careerState, 'game_clock', {}) || {}
      careerState.set('game_date', target)
      careerState.set('game_clock', {
        version: 1,
        seasonYear: seasonYear,
        currentRound: currentRound,
        totalRounds: totalRounds,
        lastAdvanceAt: new Date().toISOString(),
        lastAdvanceKind: kind,
        lastReceiptKey: receiptKey,
        agenda: clock.agenda || [],
      })
      $app.save(careerState)
    } catch (e) {
      // Falha parcial: a data NÃO avançou.
      return c.json(500, {
        ok: false,
        reason: 'PERSIST_FAILED',
        message: 'Não foi possível gravar o avanço: ' + String(e && e.message ? e.message : e),
      })
    }
  }

  const fresh = $app.findFirstRecordByFilter('career_state', 'career_id = "' + careerId + '"')

  return c.json(200, {
    ok: true,
    alreadyApplied: alreadyApplied,
    from: storedDate,
    to: fresh.getString('game_date') || target,
    kind: kind,
    receiptKey: receiptKey,
    phase: phase,
  })
})
