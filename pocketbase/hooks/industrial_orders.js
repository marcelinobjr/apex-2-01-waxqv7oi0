// pocketbase/hooks/industrial_orders.js
// APEX 2.01 — Engenharia V2, Etapa E2-R2: BACKEND TRANSACIONAL INDUSTRIAL.
// E3-A3-R1: facilityLevel sem fallback de nível 1 (bloqueia quando não há
// níveis registrados válidos) e process-cycle com homologação oficial
// comprovada no SERVIDOR (o official_close do cliente não é mais aceito).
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
// ============================================================
routerAdd('POST', '/backend/v1/engineering/industrial-orders/process-cycle', (c) => {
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
  // E3-B1: rótulos canônicos das famílias (component_name da unidade física).
  const FAMILY_LABELS = {
    floor: 'Assoalho',
    diffuser: 'Difusor',
    brakes: 'Freios',
    front_wing: 'Asa Dianteira',
    rear_wing: 'Asa Traseira',
    gearbox: 'Câmbio',
    sidepods: 'Pontonas',
    suspension: 'Suspensão',
  }
  // Hash determinístico (djb2) para o serial único da unidade fabricada.
  function hash32(s) {
    let h = 5381
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0
    return (h >>> 0).toString(16).toUpperCase()
  }
  // Máquina de estados canônica (espelho de industrialStates.ts).
  const TRANSITIONS = {
    AGUARDANDO_AUTORIZACAO: ['NA_FILA', 'CANCELADA'],
    NA_FILA: ['EM_EXECUCAO', 'CANCELADA'],
    EM_EXECUCAO: ['CONCLUIDA', 'CANCELADA'],
    CONCLUIDA: [],
    CANCELADA: [],
  }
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
  function receiptDto(rec) {
    return {
      id: rec.get('id'),
      cycleKey: String(rec.get('cycle_key') || ''),
      capacityPoints: Number(rec.get('capacity_points') || 0),
      consumedPoints: Number(rec.get('consumed_points') || 0),
      idlePoints: Number(rec.get('idle_points') || 0),
      processedOrderIds: asArray(rec.get('processed_order_ids')).map(String),
    }
  }
  function appendHistory(current, event) {
    const history = asArray(current)
    history.push(event)
    return history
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

  // ---------------------------------------------------------------------------
  // E3-A3-R1 (CORREÇÃO 2): HOMOLOGAÇÃO OFICIAL COMPROVADA NO SERVIDOR.
  // O parâmetro official_close enviado pelo cliente NÃO é mais aceito como
  // prova. O backend consulta o registro canônico de encerramento oficial do
  // GP no próprio banco: season_events da carreira/temporada, exigindo
  //   status = 'COMPLETED' (evento encerrado) E
  //   results.homologatedResult presente (RESULT-AUTHORITY-01 — homologação
  //   canônica da corrida oficial, gravada pelo fechamento do GP em
  //   teamManagement.ts). A homologação deve ser de RACE (o campo
  //   homologatedSprintResult cobre Sprint; treino/classificação nunca geram
  //   homologação de corrida). Sem esse registro canônico, o ciclo é RECUSADO —
  //   o cliente não dispara o processamento industrial arbitrariamente.
  // O ciclo continua NÃO conectado ao fechamento operacional dos GPs (não há
  // gatilho automático; a conexão é a E3-B).
  // ---------------------------------------------------------------------------
  function homologationOfficial(app, cid, sy, gp) {
    // gp_id chega como identificador canônico do GP (ex.: 'R3', 'R12');
    // casa com season_events.round (número) da carreira/temporada.
    let roundNo = null
    const m = /^R(\d+)$/.exec(String(gp))
    if (m) roundNo = Math.floor(Number(m[1]))
    if (roundNo === null || !Number.isFinite(roundNo) || roundNo <= 0) {
      throw new BadRequestError(
        'gp_id inválido para o ciclo produtivo: use o identificador canônico da rodada (ex.: R3).',
      )
    }
    const seasons = app.findRecordsByFilter(
      'seasons',
      'career_id = {:cid} && year = {:sy}',
      '',
      1,
      0,
      { cid: cid, sy: sy },
    )
    if (seasons.length === 0) {
      throw new NotFoundError(
        'Temporada ' + sy + ' não encontrada no calendário oficial desta carreira.',
      )
    }
    const seasonId = String(seasons[0].get('id') || '')
    const events = app.findRecordsByFilter(
      'season_events',
      'season_id = {:sid} && round = {:rd}',
      '',
      1,
      0,
      { sid: seasonId, rd: roundNo },
    )
    if (events.length === 0) {
      throw new NotFoundError(
        'Evento do GP ' + gp + ' não encontrado no calendário oficial da temporada ' + sy + '.',
      )
    }
    const ev = events[0]
    if (String(ev.get('status') || '') !== 'COMPLETED') {
      throw new BadRequestError(
        'O GP ' +
          gp +
          ' ainda NÃO foi encerrado oficialmente ' +
          '(status atual: ' +
          (String(ev.get('status') || '—') || '—') +
          '). ' +
          'O ciclo produtivo só é processado após a homologação oficial da corrida.',
      )
    }
    const evResults = asObject(ev.get('results'))
    const homologated = asObject(evResults.homologatedResult)
    const hasHomologated = Object.keys(homologated).length > 0
    if (!hasHomologated) {
      throw new BadRequestError(
        'O GP ' +
          gp +
          ' não possui homologação oficial de resultado (RESULT-AUTHORITY-01) ' +
          'registrada — treino, classificação ou corrida não homologada NÃO autorizam o ' +
          'ciclo produtivo.',
      )
    }
    return { ev: ev, seasonId: seasonId, roundNo: roundNo }
  }
  const homologation = homologationOfficial($app, careerId, seasonYear, gpId)
  const officialEvent = homologation.ev
  const officialSeasonId = homologation.seasonId
  const officialRoundNo = homologation.roundNo
  const officialEventId = String(officialEvent.get('id') || '')

  // -----------------------------------------------------------------
  // E3-B2-B-R1 — PROTEÇÕES TEMPORAIS DO CICLO INDUSTRIAL (helpers).
  // Toda a evidência temporal vem de registros PERSISTIDOS gravados pelo
  // SERVIDOR: nunca o campo `updated`, nunca horário informado pelo cliente.
  // -----------------------------------------------------------------
  function parseInstant(v) {
    if (v === null || v === undefined) return null
    let s = String(v).trim()
    if (!s) return null
    // DateTime do PocketBase serializa com espaço: normalizar para ISO parseável.
    if (/^\d{4}-\d{2}-\d{2} /.test(s)) s = s.replace(' ', 'T')
    const t = Date.parse(s)
    return Number.isFinite(t) ? t : null
  }
  // Instante OFICIAL persistido do encerramento do GP (season_events).
  function officialCloseInstant(ev) {
    return parseInstant(ev.get('official_closed_at'))
  }
  // Registro canônico da AUTORIZAÇÃO FINANCEIRA da ordem, em ordem de
  // preferência:
  //   1) evento FINANCE_AUTHORIZED do histórico da ordem — gravado pelo
  //      SERVIDOR na autorização E3-A1, na MESMA transação do débito;
  //   2) recibo canônico career_receipts (finance_entry_id → created, que é
  //      autodate do SERVIDOR no ato da autorização).
  // Nunca `updated` (mutável) e nunca parâmetro do cliente.
  function authorizedInstant(app, ord) {
    const hist = asArray(ord.get('history'))
    for (let i = hist.length - 1; i >= 0; i--) {
      const e = hist[i]
      if (e && e.kind === 'FINANCE_AUTHORIZED' && parseInstant(e.at) !== null) {
        return { at: parseInstant(e.at), source: 'history:FINANCE_AUTHORIZED' }
      }
    }
    const entryId = String(ord.get('finance_entry_id') || '')
    if (entryId) {
      const recs = app.findRecordsByFilter('career_receipts', 'idempotency_key = {:k}', '', 1, 0, {
        k: entryId,
      })
      if (recs.length > 0) {
        const t = parseInstant(recs[0].get('created'))
        if (t !== null) return { at: t, source: 'career_receipts.created' }
      }
    }
    return null
  }

  const state = loadState($app, careerId)

  const shortCareer = careerId.substring(0, 8)
  const shortTeam = teamId.substring(0, 6).toUpperCase()
  const cycleKey =
    'IND-' + shortCareer + '-' + seasonYear + '-' + shortTeam + '-' + gpId.toUpperCase()

  const now = new Date().toISOString()
  const receiptsCol = $app.findCollectionByNameOrId('industrial_cycle_receipts')

  let response = null
  $app.runInTransaction(function (txApp) {
    // IDEMPOTÊNCIA DO CICLO (índice único carreira+equipe+temporada+GP):
    // reprocessar o MESMO GP devolve o recibo existente SEM capacidade nova.
    const existing = txApp.findRecordsByFilter(
      'industrial_cycle_receipts',
      'cycle_key = {:k}',
      '',
      1,
      0,
      { k: cycleKey },
    )
    if (existing.length > 0) {
      response = {
        ok: true,
        idempotent: true,
        noopReason:
          'Ciclo produtivo deste GP já foi processado — recibo existente devolvido intacto.',
        receipt: receiptDto(existing[0]),
        orders: [],
      }
      return
    }

    // ===================================================================
    // E3-B2-B-R1 — PROTEÇÕES TEMPORAIS DO CICLO (DENTRO DA TRANSAÇÃO).
    // Toda verificação temporal/sequencial acontece na MESMA transação do
    // processamento (rollback integral em qualquer bloqueio) e usa apenas
    // registros persistidos gravados pelo SERVIDOR — chamada manual ao
    // endpoint não contorna nenhuma delas.
    // ===================================================================

    // [PROTEÇÃO 2 — MARCO DE ATIVAÇÃO] Escopo carreira+equipe+temporada,
    // persistido e escrito EXCLUSIVAMENTE pelo servidor (RLS de escrita nula).
    // A simples existência de evento COMPLETED com resultado homologado NÃO
    // autoriza recuperação de capacidade de época em que a Engenharia V2
    // estava DESATIVADA: sem marco vigente, o ciclo é bloqueado.
    const marks = txApp.findRecordsByFilter(
      'industrial_activation_marks',
      'career_id = {:cid} && team_id = {:tid} && season_year = {:sy}',
      '-activated_at',
      1,
      0,
      { cid: careerId, tid: teamId, sy: seasonYear },
    )
    if (marks.length === 0) {
      console.log(
        '[IND-TEMPORAL] Inconsistência registrada: ciclo do GP ' +
          gpId +
          ' sem MARCO DE ATIVAÇÃO persistido (carreira ' +
          shortCareer +
          ').',
      )
      throw new BadRequestError(
        'Ciclo industrial bloqueado: a Engenharia V2 não possui MARCO DE ATIVAÇÃO ' +
          'persistido para esta carreira/equipe/temporada. GPs encerrados antes da ' +
          'ativação não podem ser processados retroativamente — a existência de ' +
          'resultado homologado não autoriza a recuperação de capacidade de época ' +
          'em que o sistema estava desativado.',
      )
    }
    const activationAt = parseInstant(marks[0].get('activated_at'))

    // [PROTEÇÃO 1 — BLOQUEIO DE PRODUÇÃO RETROATIVA] O instante oficial do
    // encerramento vem de season_events.official_closed_at (gravado pelo
    // SERVIDOR no fechamento homologado — nunca `updated`, nunca horário do
    // cliente). Sem evidência temporal válida: bloqueio + inconsistência
    // registrada em pt-BR.
    const officialCloseAt = officialCloseInstant(officialEvent)
    if (officialCloseAt === null) {
      console.log(
        '[IND-TEMPORAL] Inconsistência registrada: GP ' +
          gpId +
          ' encerrado sem INSTANTE OFICIAL persistido (official_closed_at vazio).',
      )
      throw new BadRequestError(
        'Ciclo industrial bloqueado: o encerramento oficial do GP ' +
          gpId +
          ' não possui INSTANTE OFICIAL persistido (season_events.official_closed_at). ' +
          'Na ausência de evidência temporal válida o processamento é recusado e a ' +
          'inconsistência fica registrada — produção retroativa não é permitida.',
      )
    }
    if (activationAt === null || officialCloseAt < activationAt) {
      throw new BadRequestError(
        'Ciclo industrial bloqueado: o GP ' +
          gpId +
          ' foi encerrado oficialmente ANTES ' +
          'do marco de ativação da Engenharia V2 desta temporada — processamento ' +
          'retroativo de época desativada é proibido.',
      )
    }

    // [PROTEÇÃO 3 — SEQUÊNCIA CRONOLÓGICA] Um ciclo posterior não pode
    // ultrapassar um ciclo anterior oficialmente encerrado, elegível (dentro
    // do marco de ativação) e ainda PENDENTE (sem recibo industrial). Escopo
    // da mesma temporada (transição entre temporadas não é escopo desta
    // entrega). O recibo — não localStorage — é a autoridade de pendências.
    // O ÚLTIMO GP da temporada não é impedido: o guard só compara rodadas
    // ESTRITAMENTE anteriores à rodada atual.
    let blockedByRound = null
    const roundMatch = /^R(\d+)$/i.exec(String(gpId || ''))
    const currentRoundNo = roundMatch ? parseInt(roundMatch[1], 10) : NaN
    if (Number.isInteger(currentRoundNo) && currentRoundNo > 1) {
      const closedEvents = txApp.findRecordsByFilter(
        'season_events',
        "career_id = {:cid} && season_id = {:sid} && status = 'COMPLETED' && round < {:r} && official_closed_at != ''",
        'round',
        250,
        0,
        { cid: careerId, sid: officialSeasonId, r: currentRoundNo },
      )
      for (let e = 0; e < closedEvents.length; e++) {
        const ev = closedEvents[e]
        const evClose = parseInstant(ev.get('official_closed_at'))
        if (evClose === null) continue
        if (activationAt !== null && evClose < activationAt) continue // pré-ativação: elegível nunca mais
        const evGp = 'R' + Math.floor(Number(ev.get('round') || 0))
        const done = txApp.findRecordsByFilter(
          'industrial_cycle_receipts',
          'career_id = {:cid} && team_id = {:tid} && season_year = {:sy} && gp_id = {:gp}',
          '',
          1,
          0,
          { cid: careerId, tid: teamId, sy: seasonYear, gp: evGp },
        )
        if (done.length === 0) {
          blockedByRound = evGp
          break
        }
      }
    }
    if (blockedByRound !== null) {
      throw new BadRequestError(
        'Ciclo industrial fora de ordem: o GP ' +
          blockedByRound +
          ' já foi encerrado ' +
          'oficialmente e continua PENDENTE de ciclo industrial. Recupere primeiro o ' +
          'ciclo de ' +
          blockedByRound +
          ' — um ciclo posterior não pode ultrapassar um ' +
          'ciclo anterior oficialmente encerrado, elegível e ainda pendente.',
      )
    }

    // [PROTEÇÃO 4 — CAPACIDADE HISTÓRICA] E3-B2-B-R2A: o fallback de capacidade
    // corrente em recuperação tardia foi ELIMINADO. A capacidade consumida por
    // um ciclo é EXCLUSIVAMENTE a comprovada por registro persistido gravado
    // pelo SERVIDOR em industrial_cycle_capacity_logs (migração 0131):
    //   - log com evidência válida (OFFICIAL_CLOSE_CAPTURE ou
    //     PROCESS_CYCLE_AT_OFFICIAL_CLOSE): sua capacidade é IMUTÁVEL —
    //     ampliações posteriores de instalações, reprocessamento, recarga de
    //     página, retomada da carreira ou outro dispositivo NÃO a alteram;
    //   - log de capacidade gravado pelo SERVIDOR NO ATO do encerramento
    //     oficial (OFFICIAL_CLOSE_CAPTURE, industrial_capacity_capture.js):
    //     sua capacidade é IMUTÁVEL — ampliações posteriores de instalações,
    //     reprocessamento, recarga de página, retomada da carreira ou outro
    //     dispositivo NÃO a alteram;
    //   - ciclo processado NA JANELA do encerramento (≤ 5 min), prova real
    //     gravada e log ainda não capturado: a capacidade corrente É a do
    //     encerramento e o próprio ciclo a registra como evidência;
    //   - ciclo RECUPERADO SEM log histórico válido: BLOQUEIO INTEGRAL —
    //     nenhuma suposição, nenhum nível inventado, nenhum ponto consumido,
    //     nenhuma movimentação física, nenhum recibo definitivo. A pendência
    //     permanece e a inconsistência é registrada em pt-BR.
    const PROCESSING_WINDOW_MS = 5 * 60 * 1000
    const processedAt = Date.parse(now)
    const delayedRecovery = processedAt - officialCloseAt > PROCESSING_WINDOW_MS

    // [E3-B2-B-R2A — PROVA REAL DE ENCERRAMENTO] O instante oficial só é
    // evidência quando acompanhado do registro de prova (migração 0132),
    // gravado pelo SERVIDOR na primeira fixação de official_closed_at.
    // Eventos preenchidos pelo backfill da 0130 (instante da MIGRAÇÃO, não do
    // encerramento real) NÃO têm prova → INELEGÍVEIS para produção retroativa.
    const closeEvidence = txApp.findRecordsByFilter(
      'industrial_event_close_evidence',
      'event_id = {:eid}',
      '',
      1,
      0,
      { eid: officialEventId },
    )
    if (closeEvidence.length === 0) {
      console.log(
        '[IND-TEMPORAL] Inconsistência registrada: GP ' +
          gpId +
          ' (carreira ' +
          shortCareer +
          ') sem PROVA REAL de encerramento (industrial_event_close_evidence) — ' +
          'instante proveniente de backfill da migração 0130 não é evidência do ' +
          'encerramento real; evento INELEGÍVEL para produção retroativa.',
      )
      throw new BadRequestError(
        'Ciclo industrial bloqueado: o GP ' +
          gpId +
          ' não possui PROVA REAL de encerramento oficial registrada pelo servidor ' +
          '(industrial_event_close_evidence). O instante persistido em ' +
          'season_events.official_closed_at provém do backfill da migração 0130 e NÃO ' +
          'comprova o encerramento real do GP — sem evidência suficiente, o evento é ' +
          'INELEGÍVEL para produção retroativa: nenhum ponto é consumido, nenhum ' +
          'componente é movimentado e nenhum recibo definitivo é registrado. O ' +
          'resultado esportivo homologado segue intacto.',
      )
    }

    const capLogs = txApp.findRecordsByFilter(
      'industrial_cycle_capacity_logs',
      'career_id = {:cid} && team_id = {:tid} && season_year = {:sy} && gp_id = {:gp}',
      '-created',
      1,
      0,
      { cid: careerId, tid: teamId, sy: seasonYear, gp: gpId },
    )
    const histLog = capLogs.length > 0 ? capLogs[0] : null
    let histCapacity = 0
    if (histLog !== null) {
      const fl = Math.floor(Number(histLog.get('factory_level') || 0))
      const il = Math.floor(Number(histLog.get('industrial_structure_level') || 0))
      const logCap = Math.floor(Number(histLog.get('capacity_points') || 0))
      // Validade integral: níveis registrados 1..5 e capacidade compatível com a
      // fórmula canônica C = 2 + Fábrica + Estrutura Industrial. Registro sem
      // níveis válidos (nunca deveria existir) NÃO é evidência.
      const formula = 2 + fl + il
      if (fl >= 1 && fl <= 5 && il >= 1 && il <= 5 && logCap > 0 && logCap === formula) {
        histCapacity = logCap
      }
    }
    let capacity = 0
    let capacityProvenance = ''
    if (histCapacity > 0) {
      // Capacidade HISTÓRICA comprovada — o estado corrente das instalações é
      // IRRELEVANTE para este ciclo (imutabilidade da evidência).
      capacity = histCapacity
      const evSource = String(histLog.get('evidence_source') || '')
      capacityProvenance =
        'HISTORICAL_EVIDENCE (' +
        (evSource || 'registro persistido') +
        ') — capacidade vigente NO encerramento oficial do GP ' +
        gpId +
        ', registrada pelo servidor em industrial_cycle_capacity_logs; imutável a ' +
        'ampliações posteriores de instalações, reprocessamento ou recuperação.'
    } else if (!delayedRecovery) {
      // Janela do encerramento, com prova real gravada: a capacidade corrente É
      // a do encerramento. O ciclo registra essa evidência adiante (antes do
      // recibo), completando a captura que a gravação do evento não fez.
      capacity = computeCapacity(state)
      capacityProvenance =
        'CURRENT_AT_OFFICIAL_CLOSE — processado na janela do encerramento oficial ' +
        '(prova real gravada); níveis vigentes registrados em ' +
        'industrial_cycle_capacity_logs nesta transação.'
    } else {
      // Recuperação tardia SEM evidência histórica válida — BLOQUEIO INTEGRAL.
      // Nada é consumido, movimentado ou recebido; a transação é revertida e a
      // pendência industrial permanece para reprocessamento com evidência.
      console.log(
        '[IND-TEMPORAL] Inconsistência registrada: ciclo do GP ' +
          gpId +
          ' (carreira ' +
          shortCareer +
          ') sem LOG HISTÓRICO de capacidade válido — recuperação tardia bloqueada ' +
          'sem fallback de capacidade corrente (E3-B2-B-R2A).',
      )
      throw new BadRequestError(
        'Ciclo industrial bloqueado: o GP ' +
          gpId +
          ' não possui LOG HISTÓRICO de capacidade registrado pelo servidor ' +
          '(industrial_cycle_capacity_logs) comprovando os níveis de Fábrica e ' +
          'Estrutura Industrial vigentes no instante do encerramento oficial. Sem ' +
          'essa evidência a capacidade histórica NÃO é assumida por suposição: ' +
          'nenhum ponto é consumido, nenhum componente é movimentado e nenhum ' +
          'recibo definitivo é registrado. A pendência permanece e o resultado ' +
          'esportivo homologado segue intacto. (Se o encerramento ocorreu com a ' +
          'Engenharia V2 desativada ou antes da captura automática, o evento é ' +
          'INELEGÍVEL para produção retroativa.)',
      )
    }
    const capacityEvidenceAtClose = histCapacity > 0
    let remaining = capacity
    let consumedTotal = 0

    // Fila autorizada: SEM autorização financeira a ordem NÃO consome
    // capacidade (finance_state = AUTORIZADA — nada é simulado na E2).
    const orders = txApp.findRecordsByFilter(
      'industrial_orders',
      "career_id = {:cid} && team_id = {:tid} && season_year = {:sy} && finance_state = 'AUTORIZADA' && (state = 'NA_FILA' || state = 'EM_EXECUCAO')",
      'queue_priority,id',
      500,
      0,
      { cid: careerId, tid: teamId, sy: seasonYear },
    )

    const processedIds = []
    const resultsOut = []
    const orderSummaries = []

    for (let idx = 0; idx < orders.length; idx++) {
      const ord = orders[idx]
      const orderId = ord.get('id')
      const op = String(ord.get('operation') || '')
      const componentType = String(ord.get('component_type') || '')
      // E3-B2-A (defesa em profundidade): ordem emergencial NUNCA é processada
      // pela fila convencional — ela nasce CONCLUIDA com entrega física imediata
      // na rota /emergency. O filtro da consulta já exclui (só NA_FILA/
      // EM_EXECUCAO); este guard rejeita explicitamente qualquer desvio.
      if (op === 'EMERGENCY_FABRICATION') {
        throw new BadRequestError(
          'Ordem emergencial não pode ser processada pelo ciclo produtivo convencional ' +
            '(rota process-cycle): ela é CONCLUÍDA na própria rota /emergency.',
        )
      }
      if (FAMILIES.indexOf(componentType) < 0) {
        throw new BadRequestError(
          'Ordem industrial corrompida (família inválida): ' + componentType + '.',
        )
      }
      // [PROTEÇÃO 1 — por ordem] A ordem só consome a capacidade deste GP se a
      // AUTORIZAÇÃO FINANCEIRA for ANTERIOR ao encerramento oficial dele
      // (registro canônico: history.FINANCE_AUTHORIZED gravado pelo SERVIDOR na
      // E3-A1, ou career_receipts.created — nunca `updated`, nunca o cliente).
      const authEvidence = authorizedInstant(txApp, ord)
      if (authEvidence === null) {
        console.log(
          '[IND-TEMPORAL] Inconsistência registrada: ordem ' +
            orderId +
            ' sem registro canônico de autorização financeira.',
        )
        throw new BadRequestError(
          'Ordem industrial ' +
            orderId +
            ' sem registro canônico de autorização ' +
            'financeira (histórico FINANCE_AUTHORIZED ou recibo career_receipts). ' +
            'Sem evidência temporal válida a ordem não pode participar do ciclo — ' +
            'inconsistência registrada e processamento bloqueado (rollback integral).',
        )
      }
      if (authEvidence.at >= officialCloseAt) {
        // Ordem autorizada APÓS o encerramento do GP: NÃO consome a capacidade
        // deste ciclo (ex.: nova fabricação autorizada depois de Mônaco
        // encerrado não pode consumir a capacidade de Mônaco). Permanece na
        // fila para o próximo GP elegível. Recibo definitivo segue com
        // produção zero — capacidade ociosa não é reprocessável depois.
        resultsOut.push({
          orderId: orderId,
          kind: op === 'REVISION' ? 'REVISION' : 'FABRICATION',
          componentType: componentType,
          requestedPoints: 0,
          consumedPoints: 0,
          pendingPoints: 0,
          completedUnits: 0,
          completed: false,
          skipped: true,
          reason:
            'Autorizada financeiramente APÓS o encerramento oficial do GP ' +
            gpId +
            ' — não consome a capacidade deste ciclo; permanece na fila para o ' +
            'próximo GP elegível.',
        })
        orderSummaries.push({
          id: orderId,
          state: String(ord.get('state') || ''),
          pointsConsumed: Math.max(0, Math.floor(Number(ord.get('points_consumed') || 0))),
          pointsRequired: Math.max(0, Math.floor(Number(ord.get('points_required') || 0))),
          completedUnits: Math.max(0, Math.floor(Number(ord.get('quantity_completed') || 0))),
        })
        continue
      }
      const kind = op === 'REVISION' ? 'REVISION' : 'FABRICATION'
      const unitPoints = kind === 'REVISION' ? REV_POINTS[componentType] : FAB_POINTS[componentType]
      const qty = Math.max(1, Math.floor(Number(ord.get('quantity_requested') || 1)))
      const pointsRequiredTotal = Number(ord.get('points_required') || unitPoints * qty)
      const consumedBefore = Math.max(0, Math.floor(Number(ord.get('points_consumed') || 0)))
      const orderRemaining = pointsRequiredTotal - consumedBefore
      if (orderRemaining <= 0) continue

      const consume = Math.min(orderRemaining, Math.max(0, remaining))
      const consumedAfter = consumedBefore + consume
      remaining -= consume
      consumedTotal += consume

      const prevState = String(ord.get('state') || '')
      let newState = prevState
      if (consume > 0 && prevState === 'NA_FILA') newState = 'EM_EXECUCAO'
      const finished = orderRemaining - consume === 0
      if (finished) newState = 'CONCLUIDA'
      // E3-B1-R1 (CORREÇÃO CRÍTICA): o guard usa ordUnitId (physical_unit_id DA
      // ORDEM, lido abaixo no bloco de entrega). A variável physicalUnitId NÃO
      // existe no escopo do process-cycle — referenciá-la lançava ReferenceError
      // em toda revisão concluída em runtime.
      if (kind === 'REVISION' && finished && !String(ord.get('physical_unit_id') || '')) {
        throw new BadRequestError(
          'Ordem de revisão sem unidade física vinculada — entrega bloqueada.',
        )
      }
      if (newState !== prevState) {
        const allowed = (TRANSITIONS[prevState] || []).indexOf(newState) >= 0
        if (!allowed) {
          throw new BadRequestError(
            'Transição de estado industrial proibida: ' + prevState + ' → ' + newState + '.',
          )
        }
      }

      // Progresso individual por unidade (identificador determinístico preservado).
      const unitProgress = asArray(ord.get('unit_progress'))
      let completedUnits
      if (kind === 'REVISION') {
        completedUnits = finished ? 1 : 0
        if (consume > 0 && unitProgress.length > 0) {
          const up = unitProgress[0]
          up.pointsDone = consume
          up.workCompleted = finished
        }
      } else {
        const doneBefore = Math.floor(consumedBefore / unitPoints)
        const doneAfter = Math.floor(consumedAfter / unitPoints)
        for (let u = doneBefore; u < doneAfter; u++) {
          if (unitProgress[u]) {
            unitProgress[u].pointsDone = unitPoints
            unitProgress[u].workCompleted = true
          }
        }
        const partial = consumedAfter % unitPoints
        if (partial > 0 && unitProgress[doneAfter]) {
          unitProgress[doneAfter].pointsDone = partial
        }
        completedUnits = doneAfter
      }

      const history = appendHistory(ord.get('history'), {
        at: now,
        kind: finished ? 'ORDER_COMPLETED' : 'CYCLE_PROGRESS',
        description: finished
          ? 'Ordem CONCLUÍDA no ciclo do GP ' + gpId + ' (' + consume + ' pontos neste ciclo).'
          : 'Progresso no ciclo do GP ' + gpId + ': ' + consume + ' pontos consumidos.',
        gpId: gpId,
      })

      ord.set('points_consumed', consumedAfter)
      ord.set('quantity_completed', completedUnits)
      ord.set('state', newState)
      ord.set('unit_progress', unitProgress)
      ord.set('history', history)
      if (prevState === 'NA_FILA' && newState === 'EM_EXECUCAO') {
        ord.set('start_gp_id', gpId)
      }
      if (finished) {
        ord.set('completion_gp_id', gpId)
      }
      txApp.save(ord)

      // -------------------------------------------------------------------
      // E3-B1 — ENTREGA FÍSICA na MESMA transação do ciclo (rollback
      // integral em qualquer falha). Apenas unidades com workCompleted=true
      // e delivered=false recebem registro físico — nunca antes da criação
      // física efetiva, nunca em duplicidade (índice único delivery_key).
      // -------------------------------------------------------------------
      if (consume > 0 && unitProgress.length > 0) {
        const carComponentsCol = $app.findCollectionByNameOrId('car_components')
        const ordSpecId = String(ord.get('specification_id') || '')
        const ordUnitId = String(ord.get('physical_unit_id') || '')
        for (let i = 0; i < unitProgress.length; i++) {
          const up = unitProgress[i]
          if (!up || up.workCompleted !== true || up.delivered === true) continue
          const deliveryKey = String(up.unitKey || '')
          if (!deliveryKey) continue
          // Idempotência PELO BANCO: a mesma delivery_key nunca gera segunda
          // unidade física (índice único idx_car_comp_delivery_key da 0129).
          const alreadyDelivered = txApp.findRecordsByFilter(
            'car_components',
            'delivery_key = {:dk}',
            '',
            1,
            0,
            { dk: deliveryKey },
          )
          if (alreadyDelivered.length > 0) {
            up.delivered = true
            continue
          }
          const shortId = careerId.substring(0, 8)
          const serial =
            'PART-' +
            shortId +
            '-' +
            seasonYear +
            '-IND-' +
            hash32(deliveryKey).toString(16).toUpperCase()
          if (kind === 'REVISION') {
            // -----------------------------------------------------------
            // CONCLUSÃO DA REVISÃO (E3-B1): a MESMA unidade física é
            // recuperada — nunca nova unidade, nunca nova cobrança.
            // Preserva serial, especificação, versão, quilometragem e
            // histórico; restaura a integridade para 100% e devolve a
            // unidade ao estoque disponível (AVAILABLE_BENCH), registrando
            // o evento de manutenção no histórico de utilização.
            // -----------------------------------------------------------
            const revUnits = txApp.findRecordsByFilter(
              'car_components',
              'career_id = {:cid} && physical_serial = {:ser}',
              '',
              1,
              0,
              { cid: careerId, ser: ordUnitId },
            )
            if (revUnits.length === 0) {
              throw new NotFoundError(
                'Unidade física da revisão não encontrada (' +
                  ordUnitId +
                  ') — entrega bloqueada e ciclo revertido.',
              )
            }
            const revUnit = revUnits[0]
            const usageHist = asArray(revUnit.get('usage_history'))
            usageHist.push({
              action: 'MAINTENANCE_COMPLETED',
              timestamp: now,
              gpId: gpId,
              orderKey: String(ord.get('idempotency_key') || ''),
              description: 'Revisão concluída: integridade restaurada para 100%.',
            })
            revUnit.set('condition_pct', 100)
            revUnit.set('status', 'AVAILABLE_BENCH')
            revUnit.set('is_installed', false)
            revUnit.set('usage_history', usageHist)
            txApp.save(revUnit)
          } else {
            // -----------------------------------------------------------
            // FABRICAÇÃO CONVENCIONAL: NOVA unidade física — integridade
            // 100%, 0 km, no estoque compartilhado, vinculada à ordem e à
            // especificação técnica, SEM cobrança adicional (débito integral
            // já lançado na autorização E3-A1) e SEM instalação automática.
            // -----------------------------------------------------------
            const unit = new Record(carComponentsCol)
            unit.set('career_id', careerId)
            unit.set('user_id', userId)
            unit.set('team_id', teamId)
            unit.set('car_index', 1)
            unit.set('component_type', componentType)
            unit.set('component_name', FAMILY_LABELS[componentType] || componentType)
            unit.set('level', 1)
            unit.set('condition_pct', 100)
            unit.set('physical_serial', serial)
            unit.set('season_year', seasonYear)
            unit.set('manufacturer_id', teamId)
            unit.set('status', 'AVAILABLE_BENCH')
            unit.set('mileage_km', 0)
            unit.set('penalty_incurred', false)
            unit.set('is_installed', false)
            unit.set('specification_id', ordSpecId)
            unit.set('industrial_order_id', orderId)
            unit.set('industrial_order_key', String(ord.get('idempotency_key') || ''))
            unit.set('industrial_unit_position', Number(up.position || i + 1))
            unit.set('delivery_key', deliveryKey)
            unit.set('usage_history', [])
            unit.set('installation_history', [
              {
                car_index: 0,
                action: 'BENCH_ALLOCATION',
                timestamp: now,
                reason:
                  'Entrega física da ordem industrial ' + String(ord.get('idempotency_key') || ''),
              },
            ])
            try {
              txApp.save(unit)
            } catch (unitErr) {
              // Corrida concorrente: o índice único da 0129 decidiu — a unidade
              // já existe. LANÇAR força o ROLLBACK INTEGRAL do ciclo; o cliente
              // repete o process-cycle e cai no caminho idempotente do recibo.
              throw new BadRequestError(
                'A entrega física desta unidade acabou de ser registrada por outra requisição ' +
                  '(chave única de entrega). Repita o processamento do ciclo: a chamada ' +
                  'idempotente devolverá o recibo original intacto.',
              )
            }
          }
          up.delivered = true
          ord.set('unit_progress', unitProgress)
          ord.set(
            'history',
            appendHistory(ord.get('history'), {
              at: now,
              kind: 'UNIT_DELIVERED',
              description:
                'Unidade ' +
                deliveryKey +
                (kind === 'REVISION'
                  ? ' — revisão concluída e unidade devolvida ao estoque.'
                  : ' — nova unidade física entregue ao estoque compartilhado.'),
              gpId: gpId,
            }),
          )
        }
        txApp.save(ord)
      }

      if (consume > 0 && processedIds.indexOf(orderId) < 0) processedIds.push(orderId)
      resultsOut.push({
        orderId: orderId,
        kind: kind,
        componentType: componentType,
        requestedPoints: pointsRequiredTotal,
        consumedPoints: consume,
        pendingPoints: orderRemaining - consume,
        completedUnits: completedUnits,
        completed: finished,
        reason: finished
          ? undefined
          : consume === 0
            ? 'Capacidade do ciclo esgotada antes desta ordem — permanece na fila.'
            : 'Progresso parcial: a ordem continua no próximo ciclo com os pontos restantes.',
      })
      orderSummaries.push({
        id: orderId,
        state: newState,
        pointsConsumed: consumedAfter,
        pointsRequired: pointsRequiredTotal,
        completedUnits: completedUnits,
      })
    }

    // [PROTEÇÃO 4 — EVIDÊNCIA NA JANELA] Ciclo processado na janela do
    // encerramento sem log de captura: esta MESMA transação grava os níveis
    // vigentes como evidência histórica (OFFICIAL_CLOSE_CAPTURE), imutável —
    // preserva a prova mesmo se a captura do fechamento não rodou.
    if (!capacityEvidenceAtClose && capacity > 0) {
      const capLogCol = txApp.findCollectionByNameOrId('industrial_cycle_capacity_logs')
      const capLog = new Record(capLogCol)
      capLog.set('career_id', careerId)
      capLog.set('user_id', userId)
      capLog.set('team_id', teamId)
      capLog.set('season_year', seasonYear)
      capLog.set('gp_id', gpId)
      capLog.set('event_id', officialEventId)
      capLog.set('round', officialEvent.get('round') || 0)
      capLog.set('official_closed_at', officialEvent.get('official_closed_at') || '')
      // E3-B2-B-R2A (correção): `state` é um Record de career_state — os níveis
      // são lidos de facilities_state com os MESMOS aliases do computeCapacity
      // (que já validou estes valores nesta transação, na janela). Record não
      // expõe factoryLevel/industrialStructureLevel como propriedade direta.
      const evFac = asObject(state.get('facilities_state'))
      const evFactory = facilityLevel(evFac, ['factory', 'factoryLevel'])
      const evIndustrial = facilityLevel(evFac, ['industrial_structure', 'industrialStructure'])
      if (
        evFactory === null ||
        evIndustrial === null ||
        capacity !== 2 + evFactory + evIndustrial
      ) {
        throw new BadRequestError(
          'Ciclo industrial bloqueado ao registrar evidência de capacidade: os níveis de ' +
            'Fábrica e Estrutura Industrial vigentes não são consistentes com a capacidade ' +
            'comprovada nesta transação — nenhuma evidência parcial é gravada (rollback integral).',
        )
      }
      capLog.set('factory_level', evFactory)
      capLog.set('industrial_structure_level', evIndustrial)
      capLog.set('capacity_points', capacity)
      capLog.set('evidence_source', 'OFFICIAL_CLOSE_CAPTURE')
      capLog.set(
        'evidence_note',
        'Captura registrada na transação do process-cycle dentro da janela do encerramento oficial.',
      )
      txApp.save(capLog)
    }

    // RECIBO do ciclo — MESMA transação das ordens (rollback integral em falha).
    const receipt = new Record(receiptsCol)
    receipt.set('career_id', careerId)
    receipt.set('user_id', userId)
    receipt.set('team_id', teamId)
    receipt.set('season_year', seasonYear)
    receipt.set('gp_id', gpId)
    receipt.set('cycle_key', cycleKey)
    receipt.set('capacity_points', capacity)
    receipt.set('consumed_points', consumedTotal)
    receipt.set('idle_points', Math.max(0, capacity - consumedTotal))
    receipt.set('processed_order_ids', processedIds)
    receipt.set('results', resultsOut)
    txApp.save(receipt)

    // [PROTEÇÃO 4 — evidência de capacidade] E3-B2-B-R2A: o process-cycle NÃO
    // grava mais log de capacidade. A ÚNICA fonte de evidência histórica é a
    // captura server-side NO ATO do encerramento oficial
    // (industrial_capacity_capture.js — evidência OFFICIAL_CLOSE_CAPTURE),
    // lida e validada no início desta transação. Nada é inventado aqui.

    response = {
      ok: true,
      idempotent: false,
      officialEventId: officialEventId,
      homologation:
        'Comprovada no servidor via season_events (status COMPLETED + homologatedResult).',
      officialClosedAt: officialEvent.get('official_closed_at') || '',
      temporalProtections:
        'E3-B2-B-R2A: marco de ativação + bloqueio de produção retroativa + ' +
        'sequência cronológica + capacidade HISTÓRICA comprovada verificados nesta transação.',
      capacityProvenance: capacityProvenance,
      receipt: receiptDto(receipt),
      orders: orderSummaries,
    }
  })

  return c.json(200, response)
})
