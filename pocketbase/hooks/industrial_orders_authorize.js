// pocketbase/hooks/industrial_orders_authorize.js
// APEX 2.01 — Engenharia V2, Etapa E3-A1: AUTORIZAÇÃO FINANCEIRA DE ORDENS
// INDUSTRIAIS (rota authorize — espelho obrigatório de
// src/services/industrialFinancePolicy.ts).
//
// Rota (mesmo padrão das rotas de industrial_orders.js):
// - POST /backend/v1/engineering/industrial-orders/authorize
//
// Em UMA ÚNICA $app.runInTransaction esta rota:
// 1. Registra/recupera IDEMPOTENTEMENTE a ordem (índices únicos da 0128 —
//    migração NUNCA modificada; mesma normalização de chave da rota create).
// 2. Calcula o custo SERVER-SIDE pela Política Industrial V1:
//    - FABRICATION          = quantidade × custo unitário canônico
//    - REVISION             = custo novo × (0,10 + 0,80 × desgaste), 1 unidade,
//      integridade lida do BANCO (car_components), nunca do cliente
//    - EMERGENCY_FABRICATION= custo novo × 1,50 (sempre 1 unidade)
//    (o JSVM não importa TS do frontend — os valores canônicos são replicados
//    EXATAMENTE como na rota create, equivalência garantida pela suíte E3-A.)
// 3. Valida DENTRO da transação: propriedade da carreira, equipe/temporada,
//    família, quantidade, spec liberada quando aplicável, elegibilidade da
//    unidade (revisão), ausência de revisão simultânea, emergencial
//    1/equipe/GP, saldo suficiente (INV-05, com reservas) e teto (INV-04,
//    com reservas) — mesmo padrão do financial_integrity.js.
// 4. Débito INTEGRAL no ledger canônico career_receipts (recibo FIN#<chave>,
//    índice único idx_career_receipts_key), consumo de cash_balance /
//    cost_cap_spent, estado financeiro AUTORIZADA e encaminhamento à fila
//    (NA_FILA). Qualquer falha ⇒ rollback integral. NUNCA há chamada HTTP ao
//    endpoint financeiro nem segundo ledger.
// 5. Reprocessar a MESMA solicitação devolve a ordem/recibo ORIGINAIS sem
//    segunda ordem, débito, recibo ou consumo de teto. Reutilizar a mesma
//    chave com parâmetros DIFERENTES é rejeitado.
// - O cliente NUNCA informa custo, estado financeiro ou pontos: qualquer
//   valor enviado nessas circunstâncias é IGNORADO — tudo é derivado aqui.
// - GATE: env INDUSTRIAL_ORDERS_ENABLED (default 'false'). Desativada, a rota
//   responde EXPLICITAMENTE (pt-BR) que está desativada, SEM nenhum efeito
//   financeiro. Nenhum parâmetro do cliente contorna o gate.
//
// Observação de plataforma: a JSVM executa cada callback em pool separado —
// todos os helpers e tabelas canônicas ficam DENTRO deste callback.

routerAdd('POST', '/backend/v1/engineering/industrial-orders/authorize', (c) => {
  // --- tabelas canônicas (espelho EXATO de industrialPolicy.ts / economyComponentCosts.ts / industrialFinancePolicy.ts) ---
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
  const EMERGENCY_MULTIPLIER = 1.5
  const OPERATIONS = ['FABRICATION', 'REVISION', 'EMERGENCY_FABRICATION']
  // Máquina de estados canônica (espelho de industrialStates.ts / TRANSITIONS).
  const TRANSITIONS = {
    AGUARDANDO_AUTORIZACAO: ['NA_FILA', 'CANCELADA'],
    NA_FILA: ['EM_EXECUCAO', 'CANCELADA'],
    EM_EXECUCAO: ['CONCLUIDA', 'CANCELADA'],
    CONCLUIDA: [],
    CANCELADA: [],
  }
  const GATE_DISABLED_MSG =
    'Operações industriais estão DESATIVADAS nesta temporada: nenhuma ordem real é ' +
    'autorizada enquanto a engenharia V2 estiver desativada. Nenhum efeito financeiro ' +
    'foi produzido.'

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
      financeEntryId: String(rec.get('finance_entry_id') || ''),
      unitProgress: asArray(rec.get('unit_progress')),
    }
  }
  function receiptDto(rec) {
    return {
      id: rec.get('id'),
      idempotencyKey: String(rec.get('idempotency_key') || ''),
      actionType: String(rec.get('action_type') || ''),
      status: String(rec.get('status') || ''),
      payload: rec.get('payload') || {},
    }
  }
  function stateDto(rec) {
    return {
      cashBalance: Number(rec.get('cash_balance') || 0),
      costCapSpent: Number(rec.get('cost_cap_spent') || 0),
      costCapBudget: Number(rec.get('cost_cap_budget') || 0),
      reservedCash: Number(rec.get('reserved_cash') || 0),
      reservedCostCap: Number(rec.get('reserved_cost_cap') || 0),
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
  const operation = String(body.operation || '')
    .trim()
    .toUpperCase()
  const componentType = String(body.component_type || '').trim()
  const specificationId = String(body.specification_id || '').trim()
  const physicalUnitId = String(body.physical_unit_id || '').trim()
  const requestGpId = String(body.request_gp_id || '').trim()

  // GATE — responde EXPLICITAMENTE que está desativada, sem nenhum efeito
  // financeiro. Nenhum parâmetro do cliente contorna o bloqueio.
  if (!industrialEnabled()) {
    return c.json(200, {
      ok: false,
      disabled: true,
      authorized: false,
      reason: GATE_DISABLED_MSG,
    })
  }

  if (!careerId) throw new BadRequestError('career_id é obrigatório.')
  if (!teamId) throw new BadRequestError('team_id é obrigatório.')
  if (!Number.isInteger(seasonYear) || seasonYear <= 0) {
    throw new BadRequestError('season_year deve ser um ano inteiro válido.')
  }
  if (OPERATIONS.indexOf(operation) < 0) {
    throw new BadRequestError(
      'Operação industrial inválida: use FABRICATION, REVISION ou EMERGENCY_FABRICATION.',
    )
  }
  if (FAMILIES.indexOf(componentType) < 0) {
    throw new BadRequestError(
      'Família inválida ou fora da Política Industrial V1 (PU excluídas): ' + componentType + '.',
    )
  }

  const career = loadCareer($app, careerId, userId)
  if (String(career.get('managed_team_id') || '') !== teamId) {
    throw new ForbiddenError(
      'Equipe não autorizada para autorização financeira industrial: somente a equipe gerenciada.',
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
  if (operation === 'REVISION' || operation === 'EMERGENCY_FABRICATION') {
    quantity = 1 // revisão e emergencial são SEMPRE 1 unidade
  }
  if (operation === 'REVISION' && !physicalUnitId) {
    throw new BadRequestError('Revisão exige a unidade física (physical_unit_id/serial).')
  }
  if (operation === 'EMERGENCY_FABRICATION' && !requestGpId) {
    throw new BadRequestError(
      'Fabricação emergencial exige o identificador canônico do GP (request_gp_id).',
    )
  }

  // Chave canônica de idempotência — MESMA normalização da rota create
  // (buildIndustrialOrderKey de industrialStates.ts).
  const gpSegment = requestGpId || 'NOROUND'
  const shortCareer = careerId.substring(0, 8)
  const shortTeam = teamId.substring(0, 6).toUpperCase()
  const cycleSegment =
    'IND-' + shortCareer + '-' + seasonYear + '-' + shortTeam + '-' + gpSegment.trim().toUpperCase()
  const keyParts = [cycleSegment, operation, componentType]
  if (physicalUnitId) keyParts.push(physicalUnitId)
  const idempotencyKey = keyParts.join('#')

  // Recibo financeiro: referência INEQUÍVOCA à ordem de origem (FIN#<chave>),
  // idempotente pelo índice único idx_career_receipts_key da migração 0107.
  const financeReceiptKey = 'FIN#' + idempotencyKey

  let queuePriority = Math.floor(Number(body.queue_priority || 100))
  if (!Number.isInteger(queuePriority)) queuePriority = 100

  const now = new Date().toISOString()
  const ordersCol = $app.findCollectionByNameOrId('industrial_orders')
  const receiptsCol = $app.findCollectionByNameOrId('career_receipts')

  let response = null
  $app.runInTransaction(function (txApp) {
    // ---------------------------------------------------------------
    // 1) IDEMPOTÊNCIA DA ORDEM (índice único idx_ind_order_idem)
    // ---------------------------------------------------------------
    const existing = txApp.findRecordsByFilter(
      'industrial_orders',
      'idempotency_key = {:k}',
      '',
      1,
      0,
      { k: idempotencyKey },
    )

    let order = null
    let unitCost = 0
    let totalCost = 0
    let pointsRequired = 0
    let integrityPct = 100
    let createdFresh = false

    if (existing.length > 0) {
      // -------------------------------------------------------------
      // Ordem já existe: MESMOS parâmetros obrigatórios — reutilizar a
      // mesma chave com parâmetros diferentes é REJEITADO.
      // -------------------------------------------------------------
      order = existing[0]
      const storedOp = String(order.get('operation') || '')
      const storedFamily = String(order.get('component_type') || '')
      const storedUnit = String(order.get('physical_unit_id') || '')
      const storedQty = Math.max(1, Math.floor(Number(order.get('quantity_requested') || 1)))
      if (
        storedOp !== operation ||
        storedFamily !== componentType ||
        storedUnit !== physicalUnitId ||
        storedQty !== quantity
      ) {
        throw new BadRequestError(
          'A chave de idempotência corresponde a uma ordem industrial com parâmetros ' +
            'diferentes (operação, família, unidade ou quantidade). Solicitação rejeitada.',
        )
      }
      const storedState = String(order.get('state') || '')
      const storedFinance = String(order.get('finance_state') || '')
      if (storedFinance === 'AUTORIZADA') {
        // Reprocessamento puro: devolve ordem/recibo ORIGINAIS, sem segunda
        // ordem, débito, recibo ou consumo de teto.
        const receipts = txApp.findRecordsByFilter(
          'career_receipts',
          'idempotency_key = {:k}',
          '',
          1,
          0,
          { k: financeReceiptKey },
        )
        if (receipts.length === 0) {
          throw new NotFoundError(
            'Ordem autorizada sem recibo financeiro correspondente (' +
              financeReceiptKey +
              ') — integridade do ledger comprometida.',
          )
        }
        response = {
          ok: true,
          idempotent: true,
          order: orderDto(order),
          receipt: receiptDto(receipts[0]),
          state: stateDto(loadState(txApp, careerId)),
          message: 'Autorização já processada anteriormente — ordem e recibo originais devolvidos.',
        }
        return
      }
      if (storedFinance !== 'PENDENTE' || storedState !== 'AGUARDANDO_AUTORIZACAO') {
        throw new BadRequestError(
          'Ordem industrial em estado inconsistente para autorização (estado ' +
            storedState +
            ', financeiro ' +
            storedFinance +
            ').',
        )
      }
      // Ordem criada pela rota create (E2) e ainda não autorizada: os custos
      // foram DERIVADOS no servidor no registro — são reutilizados intactos.
      unitCost = Number(order.get('unit_cost_authorized') || 0)
      totalCost = Number(order.get('total_cost_authorized') || 0)
      pointsRequired = Number(order.get('points_required') || 0)
      // Revalida as restrições críticas EXCLUINDO a própria ordem.
      if (storedOp === 'REVISION') {
        const activeRev = txApp.findRecordsByFilter(
          'industrial_orders',
          "career_id = {:cid} && team_id = {:tid} && season_year = {:sy} && operation = 'REVISION' && physical_unit_id = {:uid} && state != 'CANCELADA' && id != {:oid}",
          '',
          1,
          0,
          { cid: careerId, tid: teamId, sy: seasonYear, uid: physicalUnitId, oid: order.get('id') },
        )
        if (activeRev.length > 0) {
          throw new BadRequestError(
            'Já existe uma revisão ativa para esta unidade física — revisões simultâneas da mesma peça não são permitidas.',
          )
        }
      }
      if (storedOp === 'EMERGENCY_FABRICATION') {
        const used = txApp.findRecordsByFilter(
          'industrial_orders',
          "career_id = {:cid} && team_id = {:tid} && season_year = {:sy} && operation = 'EMERGENCY_FABRICATION' && request_gp_id = {:gp} && state != 'CANCELADA' && id != {:oid}",
          '',
          1,
          0,
          { cid: careerId, tid: teamId, sy: seasonYear, gp: requestGpId, oid: order.get('id') },
        )
        if (used.length > 0) {
          throw new BadRequestError(
            'A equipe já utilizou sua fabricação emergencial neste GP (limite de 1 por GP).',
          )
        }
      }
    } else {
      // -------------------------------------------------------------
      // Ordem NOVA: validações completas + custos derivados server-side.
      // -------------------------------------------------------------
      if (operation === 'REVISION') {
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
        if (unit.getBool('is_installed')) {
          throw new BadRequestError(
            'Revisão recusada: a unidade física ' +
              physicalUnitId +
              ' está INSTALADA em um chassi. Desinstale-a antes de autorizar a revisão.',
          )
        }
        if (String(unit.get('status') || '') === 'MAINTENANCE') {
          throw new BadRequestError(
            'Revisão recusada: a unidade física ' +
              physicalUnitId +
              ' já está EM MANUTENÇÃO (indisponível). Aguarde a liberação para nova revisão.',
          )
        }
        const unitCondition = Math.min(
          100,
          Math.max(0, Number(unit.get('condition_pct') == null ? 100 : unit.get('condition_pct'))),
        )
        if (unitCondition <= 0) {
          throw new BadRequestError(
            'Revisão recusada: a unidade física ' +
              physicalUnitId +
              ' está DESTRUÍDA (integridade 0%) — entrega bloqueada.',
          )
        }
        // Integridade SEMPRE do banco — o valor do cliente é ignorado.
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

      // ESPECIFICAÇÃO LIBERADA (quando informada; obrigatória na emergencial).
      if (specificationId || operation === 'EMERGENCY_FABRICATION') {
        if (!specificationId) {
          throw new BadRequestError(
            'Fabricação emergencial exige a especificação técnica previamente liberada.',
          )
        }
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

      // EMERGENCIAL: 1 por equipe por GP (índice parcial da 0128).
      if (operation === 'EMERGENCY_FABRICATION') {
        const used = txApp.findRecordsByFilter(
          'industrial_orders',
          "career_id = {:cid} && team_id = {:tid} && season_year = {:sy} && operation = 'EMERGENCY_FABRICATION' && request_gp_id = {:gp} && state != 'CANCELADA'",
          '',
          1,
          0,
          { cid: careerId, tid: teamId, sy: seasonYear, gp: requestGpId },
        )
        if (used.length > 0) {
          throw new BadRequestError(
            'A equipe já utilizou sua fabricação emergencial neste GP (limite de 1 por GP).',
          )
        }
      }

      // Custos e pontos — SEMPRE derivados no servidor (nunca do cliente).
      const fabCost = FAB_COSTS[componentType]
      let unitPoints = 0
      if (operation === 'REVISION') {
        const wear = Math.min(1, Math.max(0, (100 - integrityPct) / 100))
        unitCost = Math.round(fabCost * (REVISION_COST_BASE_RATE + REVISION_COST_WEAR_RATE * wear))
        unitPoints = REV_POINTS[componentType]
      } else if (operation === 'EMERGENCY_FABRICATION') {
        unitCost = Math.round(fabCost * EMERGENCY_MULTIPLIER)
        unitPoints = FAB_POINTS[componentType]
      } else {
        unitCost = fabCost
        unitPoints = FAB_POINTS[componentType]
      }
      totalCost = unitCost * quantity
      pointsRequired = unitPoints * quantity
      createdFresh = true
    }

    // ---------------------------------------------------------------
    // 2) SALDO (INV-05) e TETO (INV-04) — DENTRO da transação, com
    //    reservas, no padrão do financial_integrity.js.
    // ---------------------------------------------------------------
    const state = loadState(txApp, careerId)
    const currentCash = Number(state.get('cash_balance') || 0)
    const currentCapSpent = Number(state.get('cost_cap_spent') || 0)
    const rulesFrozen = career.get('rules_frozen') || {}
    const frozenBudget = Number(rulesFrozen.financialCapAmount || 135000000)
    const capBudget = Number(state.get('cost_cap_budget') || frozenBudget)
    const reservedCash = Number(state.get('reserved_cash') || 0)
    const reservedCap = Number(state.get('reserved_cost_cap') || 0)
    const effectiveAvailableCash = currentCash - reservedCash
    if (totalCost > 0 && effectiveAvailableCash < totalCost) {
      throw new BadRequestError(
        'Rejeição INV-05: Saldo em caixa insuficiente. Requer $' +
          (totalCost / 1000000).toFixed(2) +
          'M, disponível $' +
          (effectiveAvailableCash / 1000000).toFixed(2) +
          'M (após reservas de $' +
          (reservedCash / 1000000).toFixed(2) +
          'M).',
      )
    }
    const remainingCap = capBudget - (currentCapSpent + reservedCap)
    if (totalCost > remainingCap) {
      throw new BadRequestError(
        'Rejeição INV-04: Operação excede o teto regulamentar anual. Custo: $' +
          (totalCost / 1000000).toFixed(2) +
          'M, margem no teto: $' +
          (remainingCap / 1000000).toFixed(2) +
          'M (teto: $' +
          (capBudget / 1000000).toFixed(0) +
          'M, gasto acumulado: $' +
          (currentCapSpent / 1000000).toFixed(2) +
          'M).',
      )
    }

    // ---------------------------------------------------------------
    // 3) DÉBITO INTEGRAL (caixa + teto) — MESMA transação.
    // ---------------------------------------------------------------
    const newCash = currentCash - totalCost
    const newCapSpent = currentCapSpent + totalCost
    state.set('cash_balance', newCash)
    state.set('cost_cap_spent', newCapSpent)
    txApp.save(state)

    // ---------------------------------------------------------------
    // 3.1) E3-B1-R1 — REVISÃO: indisponibilidade física da unidade na
    //    MESMA transação (após o débito, antes do save da ordem).
    //    status → MAINTENANCE + evento no usage_history. Qualquer falha
    //    aqui reverte TAMBÉM o débito (rollback integral). A leitura é
    //    refeita DENTRO da transação nos dois caminhos (ordem nova e
    //    re-autorização).
    // ---------------------------------------------------------------
    if (operation === 'REVISION') {
      const revUnits = txApp.findRecordsByFilter(
        'car_components',
        'career_id = {:cid} && physical_serial = {:ser}',
        '',
        1,
        0,
        { cid: careerId, ser: physicalUnitId },
      )
      if (revUnits.length === 0) {
        throw new NotFoundError(
          'Unidade física da revisão não encontrada nesta carreira (' +
            physicalUnitId +
            ') — autorização bloqueada.',
        )
      }
      const revUnit = revUnits[0]
      if (revUnit.getBool('is_installed')) {
        throw new BadRequestError(
          'Revisão recusada: a unidade física ' +
            physicalUnitId +
            ' está INSTALADA em um chassi — autorização bloqueada.',
        )
      }
      if (String(revUnit.get('status') || '') === 'MAINTENANCE') {
        throw new BadRequestError(
          'Revisão recusada: a unidade física ' +
            physicalUnitId +
            ' já está EM MANUTENÇÃO — autorização bloqueada.',
        )
      }
      const revUsage = appendHistory(revUnit.get('usage_history'), {
        action: 'MAINTENANCE_STARTED',
        timestamp: now,
        orderKey: idempotencyKey,
        description:
          'Revisão industrial autorizada: unidade indisponível (MAINTENANCE) até a conclusão da ordem.',
      })
      revUnit.set('status', 'MAINTENANCE')
      revUnit.set('usage_history', revUsage)
      txApp.save(revUnit)
    }

    // ---------------------------------------------------------------
    // 4) ORDEM: cria (nova) ou autoriza (pendente) — finance_state
    //    AUTORIZADA + encaminhamento à fila (NA_FILA), sempre pela
    //    máquina de estados canônica.
    // ---------------------------------------------------------------
    if (createdFresh) {
      // Progresso individual por unidade: <idempotency_key>#U<n>.
      const unitProgress = []
      const unitPoints = Math.round(pointsRequired / quantity)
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
      let queuePriority = 100
      order = new Record(ordersCol)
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
      order.set('state', 'NA_FILA')
      order.set('finance_state', 'AUTORIZADA')
      order.set('finance_entry_id', financeReceiptKey)
      order.set('request_gp_id', requestGpId)
      order.set('start_gp_id', '')
      order.set('completion_gp_id', '')
      order.set('unit_progress', unitProgress)
      order.set('history', [
        {
          at: now,
          kind: 'ORDER_CREATED',
          description:
            'Ordem industrial registrada com autorização financeira (E3-A1): ' +
            operation +
            ' — ' +
            componentType +
            ' × ' +
            quantity +
            '.',
          gpId: requestGpId || undefined,
        },
        {
          at: now,
          kind: 'FINANCE_AUTHORIZED',
          description:
            'Autorização financeira integral: débito de $' +
            totalCost +
            ' no caixa e no teto orçamentário (recibo ' +
            financeReceiptKey +
            '). Ordem encaminhada à fila industrial.',
          gpId: requestGpId || undefined,
        },
      ])
      try {
        txApp.save(order)
      } catch (saveErr) {
        // Corrida concorrente: o índice único da 0128 decidiu. LANÇAR o erro
        // força o ROLLBACK INTEGRAL desta transação (débito incluído) —
        // commitar aqui gravaria um débito sem recibo. O cliente repete a
        // chamada e cai no caminho idempotente, que devolve os originais.
        throw new BadRequestError(
          'A ordem industrial acabou de ser registrada por outra requisição (índice único). ' +
            'Repita a autorização: a chamada idempotente devolverá a ordem e o recibo originais.',
        )
      }
    } else {
      const prevState = String(order.get('state') || '')
      const allowed = (TRANSITIONS[prevState] || []).indexOf('NA_FILA') >= 0
      if (!allowed) {
        throw new BadRequestError(
          'Transição de estado industrial proibida: ' + prevState + ' → NA_FILA.',
        )
      }
      order.set('state', 'NA_FILA')
      order.set('finance_state', 'AUTORIZADA')
      order.set('finance_entry_id', financeReceiptKey)
      order.set(
        'history',
        appendHistory(order.get('history'), {
          at: now,
          kind: 'FINANCE_AUTHORIZED',
          description:
            'Autorização financeira integral: débito de $' +
            totalCost +
            ' no caixa e no teto orçamentário (recibo ' +
            financeReceiptKey +
            '). Ordem encaminhada à fila industrial.',
          gpId: requestGpId || undefined,
        }),
      )
      txApp.save(order)
    }

    // ---------------------------------------------------------------
    // 5) RECIBO FINANCEIRO canônico em career_receipts — MESMA
    //    transação; índice único idx_career_receipts_key garante que
    //    o débito nunca é lançado duas vezes.
    // ---------------------------------------------------------------
    const receipt = new Record(receiptsCol)
    receipt.set('career_id', careerId)
    receipt.set('user_id', userId)
    receipt.set('action_type', 'INDUSTRIAL_ORDER_AUTHORIZED')
    receipt.set('idempotency_key', financeReceiptKey)
    receipt.set('status', 'EXECUTED')
    receipt.set('payload', {
      origin: 'industrial_orders',
      order_id: order.get('id'),
      order_idempotency_key: idempotencyKey,
      operation: operation,
      component_type: componentType,
      quantity: quantity,
      unit_cost_authorized: unitCost,
      total_cost_authorized: totalCost,
      points_required: pointsRequired,
      season_year: seasonYear,
      request_gp_id: requestGpId || 'NOROUND',
      countsAgainstCostCap: true,
      previousCash: currentCash,
      newCash: newCash,
      previousCapSpent: currentCapSpent,
      newCapSpent: newCapSpent,
      capBudget: capBudget,
      executedAt: now,
    })
    try {
      txApp.save(receipt)
    } catch (receiptErr) {
      // Corrida concorrente no recibo: o índice único idx_career_receipts_key
      // decidiu. LANÇAR o erro força o ROLLBACK INTEGRAL (débito e estado da
      // ordem incluídos) — nunca há débito sem recibo nem recibo sem débito.
      throw new BadRequestError(
        'O recibo financeiro desta autorização acabou de ser lançado por outra requisição ' +
          '(índice único). Repita a autorização: a chamada idempotente devolverá os originais.',
      )
    }

    response = {
      ok: true,
      idempotent: false,
      order: orderDto(order),
      receipt: receiptDto(receipt),
      state: stateDto(state),
      message: 'Ordem industrial autorizada: débito integral, teto consumido e ordem na fila.',
    }
  })

  return c.json(200, response)
})
