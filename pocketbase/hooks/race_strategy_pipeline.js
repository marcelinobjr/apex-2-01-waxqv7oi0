// pocketbase/hooks/race_strategy_pipeline.js
// APEX GP Manager 2.0 — RACE-STRATEGY-01: Estratégia Pré-Corrida Persistida
// Endpoint: POST /backend/v1/race/strategy-plan
// Persiste o plano de estratégia pré-corrida confirmado pelo jogador no
// season_event (results.strategyPlan), garantindo que o Race Engine consuma
// exatamente os dados escolhidos mesmo após recarregamento da página.

routerAdd('POST', '/backend/v1/race/strategy-plan', (c) => {
  const authRecord = c.auth
  if (!authRecord) {
    throw new UnauthorizedError('Usuário não autenticado.')
  }
  const userId = authRecord.id

  const body = c.requestInfo().body || {}
  const careerId = body.career_id
  const eventId = body.event_id
  const plan = body.plan

  if (!careerId || !eventId || !plan) {
    throw new BadRequestError('career_id, event_id e plan são obrigatórios.')
  }

  if (!Array.isArray(plan.drivers) || plan.drivers.length === 0) {
    throw new BadRequestError('O plano de estratégia precisa conter ao menos um piloto.')
  }

  // Validar estrutura canônica de cada piloto do plano
  for (const drv of plan.drivers) {
    if (!drv.driverId || !Array.isArray(drv.stints) || drv.stints.length === 0) {
      throw new BadRequestError('Plano inválido: piloto sem stints definidos.')
    }
    for (const stint of drv.stints) {
      if (
        !stint.compound ||
        !['SOFT', 'MEDIUM', 'HARD', 'INTERMEDIATE', 'WET'].includes(stint.compound)
      ) {
        throw new BadRequestError('Composto inválido no plano de estratégia: ' + stint.compound)
      }
      if (typeof stint.plannedStartLap !== 'number' || stint.plannedStartLap < 1) {
        throw new BadRequestError('Volta planejada inválida no plano de estratégia.')
      }
    }
    if (!['CONSERVATIVE', 'BALANCED', 'AGGRESSIVE'].includes(drv.paceMode)) {
      throw new BadRequestError('Postura de ritmo inválida no plano: ' + drv.paceMode)
    }
  }

  const career = $app.findRecordById('careers', careerId)
  if (!career || career.get('user_id') !== userId) {
    throw new ForbiddenError('Acesso não autorizado a esta carreira.')
  }

  const event = $app.findRecordById('season_events', eventId)
  if (!event || event.get('career_id') !== careerId) {
    throw new BadRequestError('Evento não pertence à carreira informada.')
  }

  if (event.get('status') === 'COMPLETED') {
    throw new BadRequestError(
      'A corrida já foi oficializada. A estratégia pré-corrida não pode mais ser alterada.',
    )
  }

  const confirmedAt = plan.confirmedAt || new Date().toISOString()
  const canonicalPlan = {
    careerId: careerId,
    eventId: eventId,
    confirmedAt: confirmedAt,
    drivers: plan.drivers,
  }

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

  currentResults.strategyPlan = canonicalPlan
  currentResults.strategyConfirmedAt = confirmedAt
  event.set('results', currentResults)
  $app.save(event)

  return c.json(200, {
    success: true,
    plan: canonicalPlan,
    message: 'Estratégia pré-corrida persistida no evento com sucesso.',
  })
})
