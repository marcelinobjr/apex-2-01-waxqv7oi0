// pocketbase/hooks/industrial_orders.js
// APEX 2.01 — Engenharia V2, Etapa E2-R2: BACKEND TRANSACIONAL INDUSTRIAL.
// E3-A3-R1: facilityLevel sem fallback de nível 1 (bloqueia quando não há
// níveis registrados válidos) e process-cycle com homologação oficial
// comprovada no SERVIDOR (o official_close do cliente não é mais aceito).
// E3-B2-B-R2B.1: o NÚCLEO TRANSACIONAL do process-cycle foi EXTRAÍDO para
// pocketbase/hooks/industrial_cycle_core.js (processIndustrialCycle) e é
// reutilizado por esta rota SEM duplicação de lógica de produção. A rota
// mantém EXCLUSIVAMENTE autenticação, autorização, isolamento entre
// carreiras, gate e validação de entrada; toda a produção, proteções
// temporais, idempotência, entrega física e recibo são do núcleo.
//
// Rotas (mesmo padrão das rotas de especificações /backend/v1/engineering/...):
// - GET  /backend/v1/engineering/industrial-orders/activation     → estado do gate
// - POST /backend/v1/engineering/industrial-orders/create         → registro idempotente
// - POST /backend/v1/engineering/industrial-orders/process-cycle  → ciclo produtivo transacional
//
// Regras fundamentais (Política Industrial V1 — espelho da E1):
// - O cliente NUNCA informa custos, pontos, progresso, capacidade, estados
//   financeiros ou quantidades concluídas: TUDO é derivado no servidor das
//   tabelas canônicas (espelho obrigatório de industrialPolicy.ts /
//   economyComponentCosts.ts — equivalência garantida pela suíte E1/E2).
// - Idempotência REAL no banco: índices únicos da migração 0128
//   (idempotency_key; revisão ativa por unidade; emergencial por equipe+GP;
//   recibo por carreira+equipe+temporada+GP). Requisições repetidas devolvem
//   o registro existente — nunca duplicam.
// - Progresso das ordens e recibo do ciclo são gravados na MESMA transação
//   (app.runInTransaction) — qualquer falha faz rollback integral.
// - Identificador determinístico das unidades: <idempotency_key>#U<n>.
//   E3-B1: a entrega física está INTEGRADA — cada unidade concluída de uma
//   ordem paga cria EXATAMENTE UMA unidade física em car_components, com
//   chave determinística `<chave-da-ordem>#U<n>` e idempotência garantida
//   PELO BANCO (índice único idx_car_comp_delivery_key, migração 0129).
//   A peça ingressa no estoque compartilhado da equipe (nunca instalada em
//   cockpit) e NENHUM lançamento financeiro novo é executado aqui — o
//   pagamento integral ocorreu na autorização financeira (E3-A).
// - GATE: enquanto a integração financeira e a entrega física não existirem,
//   as operações industriais reais permanecem DESATIVADAS (variável de
//   ambiente INDUSTRIAL_ORDERS_ENABLED, default 'false'). A rota de ativação
//   responde EXPLICITAMENTE o estado (o cliente não precisa mais cair no
//   fallback conservador por falha de rota). Nenhuma rota contorna o bloqueio.
// - O processamento do ciclo NÃO é disparado pelo fechamento dos GPs (não há
//   gatilho automático), mas EXIGE homologação oficial comprovada no SERVIDOR
//   (season_events: status COMPLETED + results.homologatedResult do
//   RESULT-AUTHORITY-01). O parâmetro official_close do cliente NÃO é prova; o
//   cliente não pode invocar o avanço da produção arbitrariamente.
//
// Observação de plataforma: a JSVM executa cada callback em pool separado —
// todos os helpers e tabelas estão declarados DENTRO de cada callback.
// APIs homologadas: removeIndex/addIndex/save/findRecordsByFilter/
// runInTransaction — nunca col.set('indexes', ...).

// ============================================================
// GET /backend/v1/engineering/industrial-orders/activation
// ============================================================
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
  return c.json(200, {
    ok: true,
    enabled: enabled,
    reason: enabled ? '' : DISABLED_REASON,
  })
})

// ============================================================
// POST /backend/v1/engineering/industrial-orders/create
// Registro IDEMPOTENTE de ordem (FABRICATION | REVISION).
// E3-B2-A: EMERGENCY_FABRICATION NÃO é aceita aqui — a modalidade emergencial
// tem rota transacional própria (industrial_orders_emergency.js) com entrega
// física imediata; a fila convencional jamais recebe ordens emergenciais.
// ============================================================
routerAdd('POST', '/backend/v1/engineering/industrial-orders/create', (c) => {
  // --- tabelas canônicas (espelho EXATO de industrialPolicy.ts / economyComponentCosts.ts) ---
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
  // Pontos de UMA revisão = teto(pontos de fabricação / 2).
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
  function asObject(v) {
    if (v && typeof v === 'object' && !Array.isArray(v)) return v
    try {
      const p = JSON.parse(String(v || '{}'))
      return p && typeof p === 'object' && !Array.isArray(p) ? p : {}
    } catch (_) {
      return {}
    }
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
  // E3-A3-R1 (CORREÇÃO 1): SEM fallback arbitrário de nível 1. O nível só é
  // válido quando está efetivamente REGISTRADO em career_state.facilities_state
  // (campos factory e industrial_structure, inteiros 1..5). Na ausência de um
  // nível válido registrado, o processamento é BLOQUEADO com mensagem em pt-BR:
  // a capacidade NUNCA sai de suposição (nem 1, nem 3, nem qualquer default).
  // Os níveis registrados e a fórmula C = 2 + Fábrica + Estrutura Industrial
  // permanecem intocados. facilities_state só é válido para a equipe
  // gerenciada (já garantido antes da chamada).
  function facilityLevel(fac, aliases) {
    for (let i = 0; i < aliases.length; i++) {
      const v = fac[aliases[i]]
      if (v === null || v === undefined || v === '') continue
      const n = Number(v)
      if (Number.isFinite(n) && Number.isInteger(n) && n >= 1 && n <= 5) return n
    }
    return null // NENHUM nível válido registrado — bloquear, não supor
  }
  // Capacidade canônica da E1 (inalterada): C = 2 + Fábrica + Estrutura Industrial.
  // Lança BadRequestError quando um nível não está registrado em facilities_state.
  function computeCapacity(stateRec) {
    const fac = asObject(stateRec.get('facilities_state'))
    const factory = facilityLevel(fac, ['factory', 'factoryLevel'])
    if (factory === null) {
      throw new BadRequestError(
        'Nível de FÁBRICA não registrado em facilities_state — processamento industrial ' +
          'bloqueado: a capacidade não é assumida por suposição. Registre o nível da ' +
          'instalação antes de processar o ciclo produtivo.',
      )
    }
    const industrial = facilityLevel(fac, ['industrial_structure', 'industrialStructure'])
    if (industrial === null) {
      throw new BadRequestError(
        'Nível de ESTRUTURA INDUSTRIAL não registrado em facilities_state — processamento ' +
          'industrial bloqueado: a capacidade não é assumida por suposição. Registre o ' +
          'nível da instalação antes de processar o ciclo produtivo.',
      )
    }
    return 2 + factory + industrial
  }
  function loadCareer(app, cid, uid) {
    const career = app.findRecordById('careers', cid)
    if (!career || career.get('user_id') !== uid) {
      throw new ForbiddenError('Acesso não autorizado a esta carreira.')
    }
    return career
  }
  function loadState(app, cid) {
    const states = app.findRecordsByFilter('career_state', 'career_id = {:cid}', '', 1, 0, {
      cid: cid,
    })
    if (states.length === 0) {
      throw new NotFoundError('Estado da carreira (career_state) não encontrado.')
    }
    return states[0]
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
  // E3-B2-A: a fabricação emergencial NUNCA é encaminhada à fila industrial
  // convencional nem autorizada financeiramente por esta rota — toda
  // solicitação emergencial usa a rota transacional própria
  // (/backend/v1/engineering/industrial-orders/emergency), que debita, registra
  // o recibo FIN# e entrega a unidade física na MESMA transação.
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

  // GATE — nenhuma operação industrial real é aceita enquanto desativado.
  if (!industrialEnabled()) {
    throw new BadRequestError(OPERATION_DISABLED_MSG)
  }

  const career = loadCareer($app, careerId, userId)
  // Equipe autorizada: somente a equipe gerenciada da carreira.
  if (String(career.get('managed_team_id') || '') !== teamId) {
    throw new ForbiddenError(
      'Equipe não autorizada para operações industriais: somente a equipe gerenciada pela carreira pode solicitar ordens.',
    )
  }
  // Temporada operacional: somente a temporada corrente da carreira.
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
  if (operation === 'REVISION') {
    quantity = 1 // revisão é SEMPRE 1 unidade
  }

  let queuePriority = Math.floor(Number(body.queue_priority || 100))
  if (!Number.isInteger(queuePriority)) queuePriority = 100

  // Chave canônica de idempotência (mesma normalização de buildIndustrialOrderKey).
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
    // IDEMPOTÊNCIA: mesma solicitação devolve a ordem existente (nunca duplica).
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

    // REVISÃO: unidade física elegível (serial preservado; integridade do BANCO).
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
      // Uma única revisão ATIVA por unidade (índice parcial da 0128 no banco).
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

    // ESPECIFICAÇÃO LIBERADA (quando informada).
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

    // Custos e pontos — SEMPRE derivados no servidor (nunca do cliente).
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

    // Progresso individual por unidade: <idempotency_key>#U<n>.
    const unitProgress = []
    for (let i = 1; i <= quantity; i++) {
      unitProgress.push({
        unitKey: idempotencyKey + '#U' + i,
        position: i,
        pointsRequired: unitPoints,
        pointsDone: 0,
        workCompleted: false,
        delivered: false, // entrega física é a E3 — SEMPRE false aqui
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
    order.set('finance_state', 'PENDENTE') // execução financeira é a E3 — nada é simulado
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
      // Corrida concorrente: o índice único da 0128 decidiu — devolve a existente.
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

// ============================================================
// POST /backend/v1/engineering/industrial-orders/process-cycle
// Ciclo produtivo TRANSACIONAL por GP (ordens + recibo na MESMA transação).
//
// E3-B2-B-R2B.1: o núcleo transacional foi EXTRAÍDO para
// industrial_cycle_core.js (processIndustrialCycle) e é reutilizado aqui sem
// duplicação. Esta rota mantém SOMENTE: autenticação do jogador, gate,
// validação de entrada e autorização/isolamento entre carreiras (equipe
// gerenciada + temporada operacional) — exatamente na mesma ordem e com as
// mesmas mensagens do handler original. O núcleo executa a produção inteira
// DENTRO de $app.runInTransaction desta rota (rollback integral em qualquer
// falha), com todas as proteções E3-B2-B-R1/R2A preservadas: marco de
// ativação, bloqueio de produção retroativa, prova real de encerramento
// (industrial_event_close_evidence/0132), capacidade HISTÓRICA
// (industrial_cycle_capacity_logs/0131 — SEM fallback CURRENT_AT_PROCESSING),
// elegibilidade temporal das ordens (evidência server-side de autorização),
// sequência cronológica, idempotência pelo BANCO, entrega física (chave
// determinística/0129) e recibo definitivo na MESMA transação.
// ============================================================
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

  // GATE — o cliente NUNCA pode invocar o avanço da produção arbitrariamente.
  if (!industrialEnabled()) {
    throw new BadRequestError(OPERATION_DISABLED_MSG)
  }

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

  // Núcleo compartilhado (industrial_cycle_core.js): declaração global avaliada
  // no carregamento dos hooks — visível a este callback na mesma JSVM.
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
    response = {
      ok: true,
      idempotent: result.idempotent,
    }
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
  })

  return c.json(200, response)
})
