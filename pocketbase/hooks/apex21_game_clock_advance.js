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

  // ---- CLOCK-STAGE-SYNC (30/12/2026): paridade exata com a leitura
  // (apex21_game_clock.js). Quando a rodada corrente está EM ANDAMENTO (etapa
  // mapeável a um dia canônico) e o avanço NÃO está bloqueado — i.e. Podium,
  // que a leitura classifica como POST_GP — a data de partida sobe para o dia
  // canônico da etapa antes de calcular o destino. Sem isso, um "Avançar 1
  // dia" a partir do pódio gravaria a data ATRÁS da que a Central já mostra
  // (domingo da corrida). NUNCA recua; sem etapa mapeável, nada muda.
  {
    let etapaCorrente = ''
    for (let i = 0; i < events.length; i++) {
      if (events[i].getInt('round') !== currentRound) continue
      const res = readJson(events[i], 'results', {}) || {}
      const progress = res.weekendProgress || null
      if (progress && progress.currentStage) etapaCorrente = progress.currentStage
      break
    }
    if (etapaCorrente && etapaCorrente !== 'BRIEFING') {
      const gpDaRodada = new Date(Date.UTC(seasonYear, 2, 8) + (currentRound - 1) * 7 * 86400000)
        .toISOString()
        .slice(0, 10)
      const offsetDoDia = {
        TL1: -2,
        TL2: -2,
        TL3: -1,
        SQ1: -1,
        SQ2: -1,
        SQ3: -1,
        GridSprint: -1,
        Sprint: -1,
        'Resultado Sprint': -1,
        Q1: -1,
        Q2: -1,
        Q3: -1,
        Grid: 0,
        Strategy: 0,
        Corrida: 0,
        Podium: 0,
      }[etapaCorrente]
      if (offsetDoDia !== undefined) {
        const diaCanonico = addDays(gpDaRodada, offsetDoDia)
        if (diaCanonico > storedDate) {
          storedDate = diaCanonico
          dateReconciled = true
        }
      }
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

  // ---- RECIBO COMPLETO: devolve o relógio inteiro, igual ao GET /clock.
  //
  // CAUSA-RAIZ do relato de 29/12/2026 ("cliquei em avançar 1 dia e não foi para
  // quinta 23/04"): a resposta do avanço NÃO trazia objeto `clock`, e a Central
  // só re-renderiza a data a partir de `res.clock`. O banco até movia (recibo
  // 2026-04-22 → 2026-04-23 DAY), mas a tela não atualizava: efeito "botão sem
  // efeito" na percepção do dono.
  //
  // Regra: o avanço NÃO decide fase nem inventa data — os valores derivados aqui
  // replicam EXATAMENTE a leitura canônica (apex21_game_clock.js), mesma fonte
  // (season_events), mesma sequência de etapas, mesma projeção 8/3 + 7d/rodada.
  // A Central re-renderiza deste objeto; se algo divergir, basta recarregar.
  let fresh = null
  try {
    fresh = $app.findFirstRecordByFilter('career_state', 'career_id = "' + careerId + '"')
  } catch (_) {
    fresh = null
  }
  const novaData = fresh ? fresh.getString('game_date') || target : target

  // ---- fase e progresso da rodada corrente (mesma leitura do GET /clock)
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
    if (progress && progress.currentStage) weekendStage = progress.currentStage
  }

  let phaseOut = phase
  let blockedOut = false
  let blockedReasonOut = ''
  let blockedRouteOut = ''
  if (phase === 'WEEKEND') {
    blockedOut = true
    blockedReasonOut = blockedReason
    blockedRouteOut = blockedRoute
  } else if (weekendStage === 'Podium') {
    phaseOut = 'POST_GP'
  }

  // ---- próxima sessão (mesma sequência canônica do GET /clock)
  let nextStage = ''
  let nextStageLabel = ''
  let stageIndex = -1
  let stageTotal = 0
  {
    const isSprint = (weekendFormat || '').toUpperCase() === 'SPRINT'
    const seq = isSprint
      ? [
          'BRIEFING',
          'TL1',
          'SQ1',
          'SQ2',
          'SQ3',
          'GridSprint',
          'Sprint',
          'Resultado Sprint',
          'Q1',
          'Q2',
          'Q3',
          'Grid',
          'Strategy',
          'Corrida',
          'Podium',
        ]
      : ['BRIEFING', 'TL1', 'TL2', 'TL3', 'Q1', 'Q2', 'Q3', 'Grid', 'Strategy', 'Corrida', 'Podium']
    const rotulos = {
      BRIEFING: 'Briefing técnico',
      TL1: 'Treino Livre 1 (TL1)',
      TL2: 'Treino Livre 2 (TL2)',
      TL3: 'Treino Livre 3 (TL3)',
      SQ1: 'Qualificação Sprint 1 (SQ1)',
      SQ2: 'Qualificação Sprint 2 (SQ2)',
      SQ3: 'Qualificação Sprint 3 (SQ3)',
      GridSprint: 'Grid da Sprint',
      Sprint: 'Sprint',
      'Resultado Sprint': 'Resultado da Sprint',
      Q1: 'Qualificação 1 (Q1)',
      Q2: 'Qualificação 2 (Q2)',
      Q3: 'Qualificação 3 (Q3)',
      Grid: 'Grid de largada',
      Strategy: 'Estratégia pré-corrida',
      Corrida: 'Corrida',
      Podium: 'Pódio',
    }
    stageTotal = seq.length
    const atual = weekendStage || seq[0]
    const idx = seq.indexOf(atual)
    if (idx >= 0 && idx < seq.length - 1) {
      nextStage = seq[idx + 1]
      stageIndex = idx + 1
    } else if (idx === seq.length - 1) {
      nextStage = ''
      stageIndex = idx
    } else {
      nextStage = seq[1] || ''
      stageIndex = 1
    }
    nextStageLabel = nextStage ? rotulos[nextStage] || nextStage : ''
  }

  // ---- agenda (mesma projeção do GET /clock)
  const agendaOut = []
  const startOut = Date.UTC(seasonYear, 2, 8)
  for (let i = 0; i < events.length; i++) {
    const roundNumber = events[i].getInt('round') || i + 1
    const gpIso = new Date(startOut + (roundNumber - 1) * 7 * 86400000).toISOString().slice(0, 10)
    const roundStatus =
      roundNumber < currentRound ? 'DONE' : roundNumber === currentRound ? 'CURRENT' : 'PLANNED'
    agendaOut.push({
      id: 'GP_R' + roundNumber,
      date: gpIso,
      kind: 'GP',
      title: 'GP — ' + (events[i].getString('track_name') || 'Rodada ' + roundNumber),
      ownerModule: 'temporada',
      actionRoute: '/temporada',
      status: roundStatus,
      mandatory: true,
      refId: 'R' + roundNumber,
      meta: {
        round: roundNumber,
        circuitId: events[i].getString('circuit_id') || '',
        format:
          (events[i].getString('weekend_format') || 'STANDARD') === 'SPRINT'
            ? 'SPRINT'
            : 'CONVENTIONAL',
        type: 'ESPORTIVO',
      },
    })
  }

  let nextEventOut = null
  for (let i = 0; i < agendaOut.length; i++) {
    if (agendaOut[i].kind !== 'GP') continue
    const rodadaDoItem = agendaOut[i].meta && agendaOut[i].meta.round
    if (rodadaDoItem === currentRound && agendaOut[i].status !== 'DONE') {
      nextEventOut = agendaOut[i]
      break
    }
  }
  if (!nextEventOut) {
    for (let i = 0; i < agendaOut.length; i++) {
      if (agendaOut[i].kind !== 'GP') continue
      const rodadaDoItem = agendaOut[i].meta && agendaOut[i].meta.round
      if (typeof rodadaDoItem === 'number' && rodadaDoItem > currentRound) {
        nextEventOut = agendaOut[i]
        break
      }
    }
  }

  // ---- plano do fim de semana (dias × sessões; idêntico ao GET /clock)
  let weekendPlanOut = []
  {
    const gpDaRodada = new Date(startOut + (currentRound - 1) * 7 * 86400000)
      .toISOString()
      .slice(0, 10)
    const isSprintFmt = (weekendFormat || '').toUpperCase() === 'SPRINT'
    const seqFmt = isSprintFmt
      ? [
          'BRIEFING',
          'TL1',
          'SQ1',
          'SQ2',
          'SQ3',
          'GridSprint',
          'Sprint',
          'Resultado Sprint',
          'Q1',
          'Q2',
          'Q3',
          'Grid',
          'Strategy',
          'Corrida',
          'Podium',
        ]
      : ['BRIEFING', 'TL1', 'TL2', 'TL3', 'Q1', 'Q2', 'Q3', 'Grid', 'Strategy', 'Corrida', 'Podium']
    const diaDaEtapa = {
      BRIEFING: 0,
      TL1: 1,
      TL2: 1,
      TL3: 2,
      SQ1: 2,
      SQ2: 2,
      SQ3: 2,
      GridSprint: 2,
      Sprint: 2,
      'Resultado Sprint': 2,
      Q1: 2,
      Q2: 2,
      Q3: 2,
      Grid: 3,
      Strategy: 3,
      Corrida: 3,
      Podium: 3,
    }
    const nomeCurto = {
      BRIEFING: 'Briefing',
      TL1: 'TL1',
      TL2: 'TL2',
      TL3: 'TL3',
      SQ1: 'Qualif. Sprint',
      SQ2: 'Qualif. Sprint',
      SQ3: 'Qualif. Sprint',
      GridSprint: 'Grid da Sprint',
      Sprint: 'Sprint',
      'Resultado Sprint': 'Resultado da Sprint',
      Q1: 'Qualificação',
      Q2: 'Qualificação',
      Q3: 'Qualificação',
      Grid: 'Grid de largada',
      Strategy: 'Estratégia',
      Corrida: 'Corrida',
      Podium: 'Pódio',
    }
    const dias = [
      { offset: -3, fixo: 'Chegada e preparação', stages: [] },
      { offset: -2, fixo: '', stages: [] },
      { offset: -1, fixo: '', stages: [] },
      { offset: 0, fixo: 'Corrida', stages: [] },
    ]
    for (let s = 0; s < seqFmt.length; s++) {
      const etapa = seqFmt[s]
      const dia = diaDaEtapa[etapa]
      if (dia === undefined) continue
      const nome = nomeCurto[etapa] || etapa
      if (dias[dia].stages.indexOf(nome) === -1) dias[dia].stages.push(nome)
    }
    for (let d = 0; d < dias.length; d++) {
      const data = addDays(gpDaRodada, dias[d].offset)
      const label = dias[d].fixo || (dias[d].stages.length > 0 ? dias[d].stages.join(' + ') : '')
      weekendPlanOut.push({
        date: data,
        label: label,
        stages: dias[d].stages,
        isCurrent: data === novaData,
      })
    }
  }

  const clockOut = {
    careerId: careerId,
    seasonYear: seasonYear,
    seasonId: season ? season.id : '',
    gameDate: novaData,
    derived: false,
    storedGameDate: novaData,
    dateReconciled: dateReconciled,
    phase: phaseOut,
    currentRound: currentRound,
    totalRounds: totalRounds,
    eventId: eventId,
    weekendStage: weekendStage,
    weekendFormat: weekendFormat,
    nextStage: nextStage,
    nextStageLabel: nextStageLabel,
    stageIndex: stageIndex,
    stageTotal: stageTotal,
    homologatedRounds: homologatedRounds,
    blocked: blockedOut,
    blockedReason: blockedReasonOut,
    blockedRoute: blockedRouteOut,
    nextEvent: nextEventOut,
    agenda: agendaOut,
    weekendPlan: weekendPlanOut,
    calendarAvailable: totalRounds > 0,
    lastAdvanceAt: new Date().toISOString(),
    lastAdvanceKind: kind,
  }

  return c.json(200, {
    ok: true,
    alreadyApplied: alreadyApplied,
    from: storedDate,
    to: novaData,
    kind: kind,
    receiptKey: receiptKey,
    phase: phaseOut,
    clock: clockOut,
  })
})
