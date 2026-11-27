// pocketbase/hooks/simulator_pipeline.js
// SIMULATOR-INTEGRATION-01 — fase 1 (Preparação para GP)
//
// Aplica a alocação de horas do Simulador para UM GP:
//  - valida capacidade do nível, bloco de 4h, teto de 12h por piloto;
//  - reserva caixa e teto regulamentar (mesmo caminho do upgrade de instalação);
//  - grava a alocação em season_events.results.weekendProgress.simulatorState;
//  - é idempotente por recibo SIMULATOR_{career}_{event}: reaplicar não cobra de novo.
//
// Os efeitos (feedback do piloto e pace da Preparação para GP) são consumidos no
// frontend por weekendStateService/simulatorService — o backend só guarda a decisão e
// garante o dinheiro.
//
// Observação de plataforma: a JSVM executa cada callback em pool separado; toda a lógica
// fica inline dentro do callback (nenhum helper de topo).

routerAdd('POST', '/backend/v1/simulator/apply', (c) => {
  // Mesma tabela de simladorService.ts — se mudar lá, muda aqui.
  const LEVELS = {
    1: { hours: 8, cost: 150000, fidelity: 0.6, bonus: 0 },
    2: { hours: 16, cost: 300000, fidelity: 0.7, bonus: 0.03 },
    3: { hours: 24, cost: 500000, fidelity: 0.8, bonus: 0.06 },
    4: { hours: 32, cost: 750000, fidelity: 0.9, bonus: 0.1 },
    5: { hours: 40, cost: 1050000, fidelity: 0.95, bonus: 0.15 },
  }
  const HOURS_PER_SESSION = 4
  const MAX_HOURS_PER_DRIVER = 12
  const MAX_GAIN_S = 0.05

  function lerJson(rec, campo) {
    let b = null
    try {
      b = rec.getString(campo)
    } catch (_) {
      b = null
    }
    if (!b) return null
    try {
      return JSON.parse(b)
    } catch (_) {
      return null
    }
  }

  const auth = c.auth
  if (!auth) throw new UnauthorizedError('Usuário não autenticado.')
  const userId = auth.id

  // A JSVM desta instância não expõe `$apis.requestInfo` (confirmado no log de produção:
  // "TypeError: Object has no member 'requestInfo'"). `c.requestInfo().body` é o acesso
  // canônico aqui — o mesmo que os hooks de facilities usam para query.
  let body = {}
  try {
    body = c.requestInfo().body || c.requestInfo().data || {}
  } catch (reqErr) {
    body = {}
  }
  const careerId = String(body.career_id || '')
  const eventId = String(body.event_id || '')
  const allocations = Array.isArray(body.allocations) ? body.allocations : []
  if (!careerId) throw new BadRequestError('career_id é obrigatório.')
  if (!eventId) throw new BadRequestError('event_id é obrigatório.')

  // Posse da carreira
  const career = $app.findRecordById('careers', careerId)
  if (!career) throw new NotFoundError('Carreira não encontrada.')
  const isOwner = career.get('user_id') === userId
  const role = String(auth.get('role') || '').toUpperCase()
  const isAdmin = role === 'SUPERADMIN' || role === 'ADMIN'
  if (!isOwner && !isAdmin) throw new ForbiddenError('Acesso não autorizado a esta carreira.')

  const states = $app.findRecordsByFilter('career_state', 'career_id = {:cid}', '', 1, 0, {
    cid: careerId,
  })
  if (states.length === 0) throw new NotFoundError('career_state não encontrado.')
  const state = states[0]

  // Nível do simulador: career_state manda (é a equipe do jogador).
  const facilities = lerJson(state, 'facilities_state') || {}
  if (Array.isArray(facilities)) throw new BadRequestError('facilities_state corrompido.')
  let nivel = facilities.simulator
  if (nivel === undefined || nivel === null) nivel = facilities.STR_008
  nivel = Number(nivel)
  if (!Number.isFinite(nivel) || nivel < 1 || nivel > 5) nivel = 3 // neutro
  const spec = LEVELS[Math.round(nivel)]

  // Idempotência: o treino de um GP é aplicado uma vez só.
  const receiptKey = 'SIMULATOR_' + careerId + '_' + eventId
  const jaAplicado = $app.findRecordsByFilter(
    'career_receipts',
    'idempotency_key = {:k}',
    '',
    1,
    0,
    { k: receiptKey },
  )
  if (jaAplicado.length > 0) {
    return c.json(200, {
      success: true,
      already_applied: true,
      receipt_key: receiptKey,
      message: 'As horas de simulador deste GP já foram aplicadas. Nada foi cobrado de novo.',
    })
  }

  // Validação das regras (mirror de computeSimulatorAllocation)
  if (allocations.length === 0) {
    throw new BadRequestError('Nenhuma hora alocada: informe ao menos uma sessão de 4h.')
  }
  const hoursByDriver = {}
  let hoursUsed = 0
  for (let i = 0; i < allocations.length; i++) {
    const a = allocations[i] || {}
    const driverId = String(a.driver_id || '')
    const hours = Number(a.hours || 0)
    if (!driverId) throw new BadRequestError('Alocação sem piloto.')
    if (hours <= 0 || hours % HOURS_PER_SESSION !== 0) {
      throw new BadRequestError(
        'Cada sessão consome ' +
          HOURS_PER_SESSION +
          'h; ' +
          hours +
          'h informadas para ' +
          driverId +
          ' é inválido.',
      )
    }
    if (!a.training) throw new BadRequestError('Alocação sem objetivo de treino.')
    hoursUsed += hours
    hoursByDriver[driverId] = (hoursByDriver[driverId] || 0) + hours
  }
  if (hoursUsed > spec.hours) {
    throw new BadRequestError(
      'Capacidade excedida: ' +
        hoursUsed +
        'h alocadas para ' +
        spec.hours +
        'h disponíveis no nível ' +
        Math.round(nivel) +
        '.',
    )
  }
  const driverIds = Object.keys(hoursByDriver)
  for (let i = 0; i < driverIds.length; i++) {
    const d = driverIds[i]
    if (hoursByDriver[d] > MAX_HOURS_PER_DRIVER) {
      throw new BadRequestError(
        d +
          ': ' +
          hoursByDriver[d] +
          'h excede o teto de ' +
          MAX_HOURS_PER_DRIVER +
          'h por piloto por GP.',
      )
    }
  }

  // Reserva de caixa e teto (mesmas invariantes INV-04/INV-05 do upgrade de instalação)
  const cost = spec.cost
  const cash = Number(state.get('cash_balance') || 0)
  const resCash = Number(state.get('reserved_cash') || 0)
  const capSpent = Number(state.get('cost_cap_spent') || 0)
  const capBudget = Number(state.get('cost_cap_budget') || 135000000)
  const resCap = Number(state.get('reserved_cost_cap') || 0)
  if (cash - resCash < cost) {
    throw new BadRequestError(
      'Saldo em caixa insuficiente para o simulador: são US$ ' +
        Math.round(cost / 1000) +
        ' mil e há US$ ' +
        Math.round((cash - resCash) / 1000) +
        ' mil livres.',
    )
  }
  if (capBudget - (capSpent + resCap) < cost) {
    throw new BadRequestError(
      'Teto regulamentar anual insuficiente (após reservas) para o simulador.',
    )
  }

  // Sessões e efeitos
  const sessions = []
  const feedbackByDriver = {}
  const paceByDriver = {}
  const appliedAt = new Date().toISOString()
  const countsByDriver = {}
  for (let i = 0; i < allocations.length; i++) {
    const a = allocations[i]
    const driverId = String(a.driver_id)
    const training = String(a.training)
    const qtd = Number(a.hours) / HOURS_PER_SESSION
    for (let k = 0; k < qtd; k++) {
      countsByDriver[driverId] = (countsByDriver[driverId] || 0) + 1
      sessions.push({
        id: 'sim_' + eventId + '_' + driverId + '_' + training + '_' + countsByDriver[driverId],
        driverId: driverId,
        training: training,
        hours: HOURS_PER_SESSION,
        fidelityPct: Math.round(spec.fidelity * 100),
        paceGainS: 0,
        appliedAt: appliedAt,
      })
    }
    feedbackByDriver[driverId] = spec.bonus
    if (training === 'GP_PREP') {
      const ratio = Math.min(1, Number(a.hours) / MAX_HOURS_PER_DRIVER)
      paceByDriver[driverId] = Math.round(MAX_GAIN_S * ratio * spec.fidelity * 1000) / 1000
    }
  }
  for (let i = 0; i < sessions.length; i++) {
    const s = sessions[i]
    if (s.training === 'GP_PREP') s.paceGainS = paceByDriver[s.driverId] || 0
  }

  // Grava a alocação no evento (weekendProgress.simulatorState)
  const event = $app.findRecordById('season_events', eventId)
  const results = lerJson(event, 'results') || {}
  if (!results.weekendProgress) {
    throw new BadRequestError(
      'O fim de semana deste GP ainda não foi iniciado. Abra o briefing antes de alocar horas.',
    )
  }
  results.weekendProgress.simulatorState = {
    level: Math.round(nivel),
    hoursBudget: spec.hours,
    hoursUsed: hoursUsed,
    costUsd: cost,
    sessions: sessions,
    feedbackAccuracyByDriver: feedbackByDriver,
    paceGainByDriver: paceByDriver,
    appliedReceiptKey: receiptKey,
    appliedAt: appliedAt,
  }

  // Transação: debita, grava evento e recibo juntos
  $app.runInTransaction(function (txApp) {
    const ev = txApp.findRecordById('season_events', eventId)
    ev.set('results', results)
    txApp.save(ev)

    const st = txApp.findRecordById('career_state', state.id)
    st.set('cash_balance', cash - cost)
    st.set('cost_cap_spent', capSpent + cost)
    txApp.save(st)

    const recCol = txApp.findCollectionByNameOrId('career_receipts')
    const rec = new Record(recCol)
    rec.set('career_id', careerId)
    rec.set('user_id', userId)
    rec.set('action_type', 'SIMULATOR_HOURS_APPLIED')
    rec.set('idempotency_key', receiptKey)
    rec.set('status', 'EXECUTED')
    rec.set('payload', {
      eventId: eventId,
      level: Math.round(nivel),
      hoursUsed: hoursUsed,
      costUsd: cost,
      sessions: sessions.length,
      paceGainByDriver: paceByDriver,
    })
    txApp.save(rec)
  })

  return c.json(200, {
    success: true,
    already_applied: false,
    receipt_key: receiptKey,
    level: Math.round(nivel),
    hours_budget: spec.hours,
    hours_used: hoursUsed,
    hours_remaining: spec.hours - hoursUsed,
    cost_usd: cost,
    sessions: sessions,
    feedback_accuracy_by_driver: feedbackByDriver,
    pace_gain_by_driver: paceByDriver,
  })
})
