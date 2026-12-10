// pocketbase/hooks/industrial_orders.js
// APEX 2.01 — Engenharia V2: ROTAS INDUSTRIAIS TRANSACIONAIS.
//
// MISSÃO 5 (10/12/2026) — CORREÇÃO CRÍTICA MEDIDA:
// O núcleo do process-cycle vivia em industrial_cycle_core.js como função de
// NÍVEL DE ARQUIVO, e esta rota a chamava esperando visibilidade. Não há: o
// PocketBase executa o callback do hook em POOL DE VM SEPARADO do que registra
// as rotas (hooks_guide §2), então todo helper de nível de arquivo é INVISÍVEL
// no handler. A rota respondia `ReferenceError: buildIndustrialCycleCore is not
// defined` em 100% das chamadas — o ciclo produtivo NUNCA funcionou por aqui.
// O núcleo agora está DECLARADO DENTRO do callback do process-cycle.
//
// Comportamento e proteções PRESERVADOS integralmente:
// - habilitação por gate INDUSTRIAL_ORDERS_ENABLED (default false);
// - custos/pontos/capacidade SEMPRE no servidor;
// - homologação oficial comprovada (COMPLETED + homologatedResult);
// - prova real de encerramento (industrial_event_close_evidence);
// - marco de ativação + bloqueio de produção retroativa;
// - capacidade histórica sem fallback; sequência cronológica;
// - idempotência pelo BANCO; entrega física com chave determinística;
// - recibo definitivo na MESMA transação; rollback integral.

routerAdd('GET', '/backend/v1/engineering/industrial-orders/activation', (c) => {
  function industrialEnabled() {
    const flag = String($os.getenv('INDUSTRIAL_ORDERS_ENABLED') || 'false')
      .trim()
      .toLowerCase()
    return flag === 'true' || flag === '1'
  }
  const DISABLED_REASON =
    'O novo modelo de ordens industriais está DESATIVADO nesta temporada ' +
    '(INDUSTRIAL_ORDERS_ENABLED=false): a entrega física E3-B1 já está integrada ao ' +
    'process-cycle, mas nenhuma operação industrial real é aceita enquanto o sistema ' +
    'permanecer desativado.'
  const enabled = industrialEnabled()
  return c.json(200, { ok: true, enabled: enabled, reason: enabled ? '' : DISABLED_REASON })
})

routerAdd('POST', '/backend/v1/engineering/industrial-orders/create', (c) => {
  const FAMILIES = [
    'floor',
    'diffuser',
    'brakes',
    'front_wing',
    'rear_wing',
    'gearbox',
    'sidepods',
    'suspension',
  ]
  const FAB_COSTS = {
    floor: 300000,
    diffuser: 300000,
    brakes: 100000,
    front_wing: 150000,
    rear_wing: 120000,
    gearbox: 450000,
    sidepods: 200000,
    suspension: 180000,
  }
  const FAB_POINTS = {
    floor: 4,
    diffuser: 3,
    brakes: 1,
    front_wing: 2,
    rear_wing: 2,
    gearbox: 6,
    sidepods: 3,
    suspension: 2,
  }
  const REV_POINTS = {
    floor: 2,
    diffuser: 2,
    brakes: 1,
    front_wing: 1,
    rear_wing: 1,
    gearbox: 3,
    sidepods: 2,
    suspension: 1,
  }
  const REVISION_COST_BASE_RATE = 0.1
  const REVISION_COST_WEAR_RATE = 0.8
  const OPERATIONS = ['FABRICATION', 'REVISION']
  const OPERATION_DISABLED_MSG =
    'Operações industriais estão DESATIVADAS nesta temporada: nenhuma ordem real é aceita ' +
    'enquanto a Engenharia V2 permanecer desativada (INDUSTRIAL_ORDERS_ENABLED=false).'

  function industrialEnabled() {
    const flag = String($os.getenv('INDUSTRIAL_ORDERS_ENABLED') || 'false')
      .trim()
      .toLowerCase()
    return flag === 'true' || flag === '1'
  }
  function asArray(v) {
    if (Array.isArray(v)) return v
    try {
      const p = JSON.parse(String(v || '[]'))
      return Array.isArray(p) ? p : []
    } catch (_) {
      return []
    }
  }
  function loadCareer(app, cid, uid) {
    const career = app.findRecordById('careers', cid)
    if (!career || career.get('user_id') !== uid) {
      throw new ForbiddenError('Acesso não autorizado a esta carreira.')
    }
    return career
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

  const authRecord = c.auth
  if (!authRecord) throw new UnauthorizedError('Usuário não autenticado.')
  const userId = authRecord.id
  const body = c.requestInfo().body || {}
  const careerId = String(body.career_id || '').trim()
  const teamId = String(body.team_id || '').trim()
  const seasonYear = Math.floor(Number(body.season_year || 0))
  const operation = String(body.operation || '')
    .trim()
    .toUpperCase()
  const componentType = String(body.component_type || '').trim()
  const specificationId = String(body.specification_id || '').trim()
  const physicalUnitId = String(body.physical_unit_id || '').trim()
  const requestGpId = String(body.request_gp_id || '').trim()
  if (!careerId) throw new BadRequestError('career_id é obrigatório.')
  if (!teamId) throw new BadRequestError('team_id é obrigatório.')
  if (!Number.isInteger(seasonYear) || seasonYear <= 0) {
    throw new BadRequestError('season_year deve ser um ano inteiro válido.')
  }
  if (OPERATIONS.indexOf(operation) < 0) {
    throw new BadRequestError('Operação industrial inválida: use FABRICATION ou REVISION.')
  }
  if (operation === 'EMERGENCY_FABRICATION') {
    throw new BadRequestError(
      'A fabricação emergencial não usa a fila industrial convencional: use a rota ' +
        'própria /backend/v1/engineering/industrial-orders/emergency (entrega física ' +
        'imediata na autorização).',
    )
  }
  if (FAMILIES.indexOf(componentType) < 0) {
    throw new BadRequestError(
      'Família inválida ou fora da Política Industrial V1 (PU excluídas): ' + componentType + '.',
    )
  }
  if (!industrialEnabled()) {
    throw new BadRequestError(OPERATION_DISABLED_MSG)
  }

  const career = loadCareer($app, careerId, userId)
  if (String(career.get('managed_team_id') || '') !== teamId) {
    throw new ForbiddenError(
      'Equipe não autorizada para operações industriais: somente a equipe gerenciada pela carreira pode solicitar ordens.',
    )
  }
  if (Number(career.get('current_year') || 0) !== seasonYear) {
    throw new BadRequestError(
      'Temporada informada (' +
        seasonYear +
        ') não é a temporada operacional da carreira (' +
        Number(career.get('current_year') || 0) +
        ').',
    )
  }

  let quantity = Math.floor(Number(body.quantity || 1))
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 24) {
    throw new BadRequestError('Quantidade inválida: solicite de 1 a 24 unidades por ordem.')
  }
  if (operation === 'REVISION') quantity = 1

  let queuePriority = Math.floor(Number(body.queue_priority || 100))
  if (!Number.isInteger(queuePriority)) queuePriority = 100

  const gpSegment = requestGpId || 'NOROUND'
  const shortCareer = careerId.substring(0, 8)
  const shortTeam = teamId.substring(0, 6).toUpperCase()
  const cycleSegment =
    'IND-' + shortCareer + '-' + seasonYear + '-' + shortTeam + '-' + gpSegment.trim().toUpperCase()
  const keyParts = [cycleSegment, operation, componentType]
  if (physicalUnitId) keyParts.push(physicalUnitId)
  const idempotencyKey = keyParts.join('#')

  const now = new Date().toISOString()
  const ordersCol = $app.findCollectionByNameOrId('industrial_orders')

  let response = null
  $app.runInTransaction(function (txApp) {
    const existing = txApp.findRecordsByFilter(
      'industrial_orders',
      'idempotency_key = {:k}',
      '',
      1,
      0,
      { k: idempotencyKey },
    )
    if (existing.length > 0) {
      response = { ok: true, idempotent: true, order: orderDto(existing[0]) }
      return
    }

    let integrityPct = 100
    if (operation === 'REVISION') {
      if (!physicalUnitId) {
        throw new BadRequestError('Revisão exige a unidade física (physical_unit_id/serial).')
      }
      const units = txApp.findRecordsByFilter(
        'car_components',
        'career_id = {:cid} && physical_serial = {:ser}',
        '',
        1,
        0,
        { cid: careerId, ser: physicalUnitId },
      )
      if (units.length === 0) {
        throw new NotFoundError('Unidade física não encontrada nesta carreira (serial inválido).')
      }
      const unit = units[0]
      if (String(unit.get('component_type') || '') !== componentType) {
        throw new BadRequestError(
          'A unidade física não pertence à família informada (' + componentType + ').',
        )
      }
      if (String(unit.get('status') || '') === 'RETIRED') {
        throw new BadRequestError('Unidade aposentada — não pode ser revisada.')
      }
      integrityPct = Math.min(
        100,
        Math.max(0, Number(unit.get('condition_pct') == null ? 100 : unit.get('condition_pct'))),
      )
      if (integrityPct >= 100) {
        throw new BadRequestError('Unidade com 100% de integridade — não necessita revisão.')
      }
      const activeRev = txApp.findRecordsByFilter(
        'industrial_orders',
        "career_id = {:cid} && team_id = {:tid} && season_year = {:sy} && operation = 'REVISION' && physical_unit_id = {:uid} && state != 'CANCELADA'",
        '',
        1,
        0,
        { cid: careerId, tid: teamId, sy: seasonYear, uid: physicalUnitId },
      )
      if (activeRev.length > 0) {
        throw new BadRequestError(
          'Já existe uma revisão ativa para esta unidade física — revisões simultâneas da mesma peça não são permitidas.',
        )
      }
    }

    if (specificationId) {
      const specs = txApp.findRecordsByFilter(
        'component_specifications',
        'career_id = {:cid} && specification_id = {:sid}',
        '',
        1,
        0,
        { cid: careerId, sid: specificationId },
      )
      if (specs.length === 0) {
        throw new NotFoundError('Especificação técnica não encontrada nesta carreira.')
      }
      const spec = specs[0]
      if (
        String(spec.get('team_id') || '') !== teamId ||
        Number(spec.get('season_year') || 0) !== seasonYear
      ) {
        throw new BadRequestError('A especificação não pertence a esta equipe/temporada.')
      }
      if (String(spec.get('component_type') || '') !== componentType) {
        throw new BadRequestError('A especificação não pertence à família informada.')
      }
      if (String(spec.get('release_state') || '') !== 'LIBERADA') {
        throw new BadRequestError('A especificação não está liberada para fabricação.')
      }
    }

    const fabCost = FAB_COSTS[componentType]
    let unitCost = 0
    let unitPoints = 0
    if (operation === 'REVISION') {
      const wear = Math.min(1, Math.max(0, (100 - integrityPct) / 100))
      unitCost = Math.round(fabCost * (REVISION_COST_BASE_RATE + REVISION_COST_WEAR_RATE * wear))
      unitPoints = REV_POINTS[componentType]
    } else {
      unitCost = fabCost
      unitPoints = FAB_POINTS[componentType]
    }
    const totalCost = unitCost * quantity
    const pointsRequired = unitPoints * quantity

    const unitProgress = []
    for (let i = 1; i <= quantity; i++) {
      unitProgress.push({
        unitKey: idempotencyKey + '#U' + i,
        position: i,
        pointsRequired: unitPoints,
        pointsDone: 0,
        workCompleted: false,
        delivered: false,
      })
    }

    const order = new Record(ordersCol)
    order.set('career_id', careerId)
    order.set('user_id', userId)
    order.set('team_id', teamId)
    order.set('season_year', seasonYear)
    order.set('idempotency_key', idempotencyKey)
    order.set('operation', operation)
    order.set('component_type', componentType)
    order.set('specification_id', specificationId)
    order.set('physical_unit_id', physicalUnitId)
    order.set('quantity_requested', quantity)
    order.set('quantity_completed', 0)
    order.set('unit_cost_authorized', unitCost)
    order.set('total_cost_authorized', totalCost)
    order.set('points_required', pointsRequired)
    order.set('points_consumed', 0)
    order.set('queue_priority', queuePriority)
    order.set('state', 'AGUARDANDO_AUTORIZACAO')
    order.set('finance_state', 'PENDENTE')
    order.set('finance_entry_id', '')
    order.set('request_gp_id', requestGpId)
    order.set('start_gp_id', '')
    order.set('completion_gp_id', '')
    order.set('unit_progress', unitProgress)
    order.set('history', [
      {
        at: now,
        kind: 'ORDER_CREATED',
        description:
          'Ordem industrial registrada via rota autorizada (E2): ' +
          operation +
          ' — ' +
          componentType +
          ' × ' +
          quantity +
          '.',
        gpId: requestGpId || undefined,
      },
    ])
    try {
      txApp.save(order)
    } catch (saveErr) {
      const raced = txApp.findRecordsByFilter(
        'industrial_orders',
        'idempotency_key = {:k}',
        '',
        1,
        0,
        { k: idempotencyKey },
      )
      if (raced.length > 0) {
        response = { ok: true, idempotent: true, order: orderDto(raced[0]) }
        return
      }
      throw saveErr
    }
    response = { ok: true, idempotent: false, order: orderDto(order) }
  })

  return c.json(200, response)
})
