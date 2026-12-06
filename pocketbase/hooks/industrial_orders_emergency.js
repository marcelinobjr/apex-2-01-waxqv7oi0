// pocketbase/hooks/industrial_orders_emergency.js
// APEX 2.01 — Engenharia V2, Etapa E3-B2-A: FABRICAÇÃO EMERGENCIAL
// (Política Industrial V1 aprovada — modalidade emergencial).
//
// Rota (mesmo padrão das rotas create/authorize/cancel/process-cycle):
// - POST /backend/v1/engineering/industrial-orders/emergency
//
// Em UMA ÚNICA $app.runInTransaction esta rota:
// 1. Valida o GATE (INDUSTRIAL_ORDERS_ENABLED env, default 'false'): desativada,
//    a rota responde EXPLICITAMENTE (pt-BR) que está desativada, SEM nenhum
//    efeito. Nenhum parâmetro do cliente contorna o gate.
// 2. ELEGIBILIDADE (tudo DENTRO da transação, lido do BANCO — nunca do cliente):
//    propriedade da carreira, equipe gerenciada, temporada operacional,
//    família válida da Política V1 (unidades de potência EXCLUÍDAS),
//    especificação técnica previamente LIBERADA (component_specifications),
//    ausência de qualquer RESERVA ELEGÍVEL da família no estoque compartilhado
//    (car_components AVAILABLE_BENCH não instalada), disponibilidade do limite
//    emergencial (1 por equipe por GP — índice parcial da 0128), saldo
//    suficiente (INV-05, com reservas) e teto suficiente (INV-04, com reservas).
// 3. GP OPERACIONAL EFETIVO derivado do ESTADO PERSISTIDO da carreira: o
//    cliente NÃO escolhe GP anterior/futuro para contornar o limite. O backend
//    localiza o evento CORRENTE (não COMPLETED) em season_events da
//    carreira/temporada e EXIGE que request_gp_id corresponda EXATAMENTE a ele.
//    Sem dados válidos de janela operacional ⇒ a contratação é BLOQUEADA
//    (mensagem pt-BR). Parque fechado: quando o evento corrente já registra
//    homologação de resultado (results.homologatedResult — RESULT-AUTHORITY-01)
//    a janela está fechada ⇒ bloqueio.
// 4. AUTORIZAÇÃO + ENTREGA IMEDIATA na MESMA transação:
//    (a) validação de elegibilidade; (b) registro IDEMPOTENTE da ordem
//    (índice único da 0128; chave = normalização canônica de
//    buildIndustrialOrderKey com operation EMERGENCY_FABRICATION);
//    (c) DÉBITO INTEGRAL no ledger canônico career_receipts (FIN#<chave>,
//    índice único idx_career_receipts_key da 0107) com consumo de cash_balance
//    e cost_cap_spent (incidência INTEGRAL no teto); (d) criação da UNIDADE
//    FÍSICA (chave determinística de entrega <chave-da-ordem>#U1, índice único
//    idx_car_comp_delivery_key da 0129): serial único, integridade 100%,
//    0 km, estado AVAILABLE_BENCH (estoque compartilhado, SEM instalação
//    automática), vínculo com a ordem e com a especificação/versão, histórico
//    de fabricação emergencial; (e) ordem → CONCLUIDA (NUNCA entra na fila
//    convencional; NÃO consome pontos da capacidade industrial — o
//    process-cycle ignora ordens fora de NA_FILA/EM_EXECUCAO).
//    Qualquer falha ⇒ ROLLBACK INTEGRAL: o débito JAMAIS efetiva sem a
//    entrega física correspondente (e vice-versa).
// 5. CUSTO: 150% do custo convencional da família (1,5×), calculado
//    SERVER-SIDE a partir da tabela canônica (espelho EXATO de
//    industrialPolicy.ts / economyComponentCosts.ts). Sem novo P&D, sem ganhos
//    esportivos, sem nova despesa na entrega. Modalidade TERCEIRIZADA.
// 6. IDEMPOTÊNCIA: reprocessar a MESMA solicitação devolve a ordem/recibo
//    ORIGINAIS sem segunda ordem, débito, recibo, consumo de teto ou segunda
//    unidade. Duas solicitações concorrentes: o índice único decide — o erro
//    forçado faz o ROLLBACK do vencedor da corrida e a repetição cai no
//    caminho idempotente (o limite de 1/equipe/GP nunca é ultrapassado).
//    Reutilizar a mesma chave com parâmetros DIFERENTES é REJEITADO.
// 7. CANCELAMENTO: fabricação emergencial CONCLUÍDA não é cancelável nem
//    estornável (produção/entrega imediatas) — o bloqueio é aplicado na rota
//    cancel (industrial_orders_cancel.js); CANCELADA é terminal aqui também.
//
// Observação de plataforma: a JSVM executa cada callback em pool separado —
// todos os helpers e tabelas ficam DENTRO deste callback. APIs homologadas:
// findRecordsByFilter/save/runInTransaction/new Record/NotFoundError etc.
//
// E3-B2-A (consolidação): TODO o bloco de janela operacional e de GP
// operacional efetivo (temporada, evento corrente, homologação/parque
// fechado) foi movido PARA DENTRO da runInTransaction — qualquer falha nesse
// bloco reverte a transação inteira, e a releitura transacional do calendário
// elimina a corrida "fechamento do GP × janela emergencial". As rotas
// convencionais (create/authorize/process-cycle) REJEITAM
// EMERGENCY_FABRICATION: toda solicitação emergencial usa a rota
// /emergency exclusiva (ver industrial_orders.js / industrial_orders_authorize.js).

routerAdd('POST', '/backend/v1/engineering/industrial-orders/emergency', (c) => {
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
  const EMERGENCY_MULTIPLIER = 1.5
  const GATE_DISABLED_MSG =
    'A fabricação emergencial está DESATIVADA nesta temporada: nenhuma ordem real é ' +
    'aceita enquanto a Engenharia V2 estiver desativada (INDUSTRIAL_ORDERS_ENABLED=false). ' +
    'Nenhum efeito financeiro ou físico foi produzido.'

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
  function asObject(v) {
    if (v && typeof v === 'object' && !Array.isArray(v)) return v
    try {
      const p = JSON.parse(String(v || '{}'))
      return p && typeof p === 'object' && !Array.isArray(p) ? p : {}
    } catch (_) {
      return {}
    }
  }
  function hash32(s) {
    let h = 5381
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0
    return (h >>> 0).toString(16).toUpperCase()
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
      operation: String(rec.get('operation') || ''),
      componentType: String(rec.get('component_type') || ''),
      specificationId: String(rec.get('specification_id') || ''),
      unitCostAuthorized: Number(rec.get('unit_cost_authorized') || 0),
      totalCostAuthorized: Number(rec.get('total_cost_authorized') || 0),
      quantityCompleted: Number(rec.get('quantity_completed') || 0),
      financeEntryId: String(rec.get('finance_entry_id') || ''),
      requestGpId: String(rec.get('request_gp_id') || ''),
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
  function unitDto(rec) {
    return {
      id: rec.get('id'),
      physicalSerial: String(rec.get('physical_serial') || ''),
      componentType: String(rec.get('component_type') || ''),
      componentVersion: String(rec.get('component_version') || ''),
      specificationId: String(rec.get('specification_id') || ''),
      conditionPct: Number(rec.get('condition_pct') || 0),
      mileageKm: Number(rec.get('mileage_km') || 0),
      status: String(rec.get('status') || ''),
      isInstalled: !!rec.getBool('is_installed'),
      deliveryKey: String(rec.get('delivery_key') || ''),
      industrialOrderId: String(rec.get('industrial_order_id') || ''),
      industrialOrderKey: String(rec.get('industrial_order_key') || ''),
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
  const componentType = String(body.component_type || '').trim()
  const specificationId = String(body.specification_id || '').trim()
  const requestGpId = String(body.request_gp_id || '').trim()

  // GATE — responde EXPLICITAMENTE que está desativada, sem nenhum efeito.
  // Nenhum parâmetro do cliente contorna o bloqueio.
  if (!industrialEnabled()) {
    return c.json(200, {
      ok: false,
      disabled: true,
      authorized: false,
      delivered: false,
      reason: GATE_DISABLED_MSG,
    })
  }

  if (!careerId) throw new BadRequestError('career_id é obrigatório.')
  if (!teamId) throw new BadRequestError('team_id é obrigatório.')
  if (!Number.isInteger(seasonYear) || seasonYear <= 0) {
    throw new BadRequestError('season_year deve ser um ano inteiro válido.')
  }
  if (!specificationId) {
    throw new BadRequestError(
      'Fabricação emergencial exige a especificação técnica previamente liberada.',
    )
  }
  if (!requestGpId) {
    throw new BadRequestError(
      'Fabricação emergencial exige o identificador canônico do GP (request_gp_id).',
    )
  }
  if (FAMILIES.indexOf(componentType) < 0) {
    throw new BadRequestError(
      'Família inválida ou fora da Política Industrial V1 (unidades de potência ' +
        'EXCLUÍDAS da modalidade emergencial): ' +
        componentType +
        '.',
    )
  }

  const career = loadCareer($app, careerId, userId)
  if (String(career.get('managed_team_id') || '') !== teamId) {
    throw new ForbiddenError(
      'Equipe não autorizada para fabricação emergencial: somente a equipe gerenciada pela carreira.',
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

  // GP OPERACIONAL EFETIVO e JANELA OPERACIONAL são resolvidos DENTRO da
  // transação (ver passo 2-e): qualquer falha reverte a transação inteira.
  const shortCareer = careerId.substring(0, 8)
  const shortTeam = teamId.substring(0, 6).toUpperCase()
  const cycleSegment =
    'IND-' + shortCareer + '-' + seasonYear + '-' + shortTeam + '-' + requestGpId.toUpperCase()
  const idempotencyKey = [cycleSegment, 'EMERGENCY_FABRICATION', componentType].join('#')
  const deliveryKey = idempotencyKey + '#U1'
  const financeReceiptKey = 'FIN#' + idempotencyKey

  const now = new Date().toISOString()
  const ordersCol = $app.findCollectionByNameOrId('industrial_orders')
  const receiptsCol = $app.findCollectionByNameOrId('career_receipts')
  const carComponentsCol = $app.findCollectionByNameOrId('car_components')

  let response = null
  $app.runInTransaction(function (txApp) {
    // ---------------------------------------------------------------
    // 1) IDEMPOTÊNCIA DA ORDEM (índice único idx_ind_order_idem, 0128)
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
    let totalCost = 0
    let createdFresh = false

    if (existing.length > 0) {
      order = existing[0]
      const storedOp = String(order.get('operation') || '')
      const storedFamily = String(order.get('component_type') || '')
      const storedSpec = String(order.get('specification_id') || '')
      const storedGp = String(order.get('request_gp_id') || '')
      if (
        storedOp !== 'EMERGENCY_FABRICATION' ||
        storedFamily !== componentType ||
        storedSpec !== specificationId ||
        storedGp.toUpperCase() !== requestGpId.toUpperCase()
      ) {
        throw new BadRequestError(
          'A chave de idempotência corresponde a uma ordem emergencial com parâmetros ' +
            'diferentes (família, especificação ou GP). Solicitação rejeitada.',
        )
      }
      const storedState = String(order.get('state') || '')
      const storedFinance = String(order.get('finance_state') || '')
      if (storedFinance === 'AUTORIZADA' && storedState === 'CONCLUIDA') {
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
            'Ordem emergencial autorizada sem recibo financeiro correspondente (' +
              financeReceiptKey +
              ') — integridade do ledger comprometida.',
          )
        }
        const deliveredUnits = txApp.findRecordsByFilter(
          'car_components',
          'delivery_key = {:dk}',
          '',
          1,
          0,
          { dk: deliveryKey },
        )
        if (deliveredUnits.length === 0) {
          throw new NotFoundError(
            'Ordem emergencial CONCLUÍDA sem unidade física correspondente (' +
              deliveryKey +
              ') — integridade da entrega física comprometida.',
          )
        }
        response = {
          ok: true,
          idempotent: true,
          order: orderDto(order),
          receipt: receiptDto(receipts[0]),
          unit: unitDto(deliveredUnits[0]),
          state: stateDto(loadState(txApp, careerId)),
          message:
            'Fabricação emergencial já processada anteriormente — ordem, recibo e unidade ' +
            'originais devolvidos. Nenhum segundo débito, recibo, consumo de teto ou unidade.',
        }
        return
      }
      // Ordem emergencial existente mas não concluída: estado inconsistente
      // para esta modalidade (a entrega é IMEDIATA na autorização).
      throw new BadRequestError(
        'Ordem emergencial em estado inconsistente (' +
          storedState +
          ', financeiro ' +
          storedFinance +
          '): a entrega imediata não pode ser retomada parcialmente.',
      )
    }

    // ---------------------------------------------------------------
    // 2) ELEGIBILIDADE — ordem NOVA, tudo DENTRO da transação:
    //    2a) especificação técnica LIBERADA (do banco, do cliente só o id);
    //    2b) ausência de RESERVA ELEGÍVEL da família no estoque compartilhado;
    //    2c) limite emergencial 1/equipe/GP (índice parcial da 0128 + releitura);
    //    2d) saldo (INV-05) e teto (INV-04) com reservas;
    //    2e) GP OPERACIONAL EFETIVO e JANELA OPERACIONAL — derivados do
    //        ESTADO PERSISTIDO da carreira (temporada + evento corrente do
    //        calendário oficial). O cliente não pode escolher GP
    //        anterior/futuro para contornar o limite: o request_gp_id tem de
    //        corresponder EXATAMENTE ao evento corrente (não COMPLETED).
    //        Janela operacional: o evento corrente deve existir, ainda não
    //        ter sido encerrado (status != COMPLETED) e não ter homologação
    //        oficial de resultado (parque fechado). Sem dados válidos ⇒
    //        BLOQUEAR (pt-BR). Tudo DENTRO da transação: qualquer falha
    //        reverte a transação inteira e a releitura transacional elimina
    //        a corrida "fechamento do GP × janela emergencial".
    // ---------------------------------------------------------------
    const seasons = txApp.findRecordsByFilter(
      'seasons',
      'career_id = {:cid} && year = {:sy}',
      '',
      1,
      0,
      { cid: careerId, sy: seasonYear },
    )
    if (seasons.length === 0) {
      throw new NotFoundError(
        'Temporada ' +
          seasonYear +
          ' não encontrada no calendário oficial desta carreira — fabricação emergencial bloqueada (sem janela operacional válida).',
      )
    }
    const seasonId = String(seasons[0].get('id') || '')
    const openEvents = txApp.findRecordsByFilter(
      'season_events',
      "season_id = {:sid} && status != 'COMPLETED'",
      'round',
      1,
      0,
      { sid: seasonId },
    )
    if (openEvents.length === 0) {
      throw new BadRequestError(
        'Nenhum GP em janela operacional no calendário da temporada ' +
          seasonYear +
          ' — fabricação emergencial bloqueada (sem dados válidos de janela operacional).',
      )
    }
    const currentEvent = openEvents[0]
    const currentRound = Math.floor(Number(currentEvent.get('round') || 0))
    const currentGpId = 'R' + currentRound
    if (requestGpId.toUpperCase() !== currentGpId) {
      throw new BadRequestError(
        'GP informado (' +
          requestGpId.toUpperCase() +
          ') não é o GP operacional efetivo da carreira (' +
          currentGpId +
          ', derivado do estado persistido). O cliente não pode escolher GP anterior/futuro.',
      )
    }
    if (String(currentEvent.get('status') || '') === 'COMPLETED') {
      throw new BadRequestError(
        'O GP ' + currentGpId + ' já foi encerrado oficialmente — janela emergencial fechada.',
      )
    }
    const evResults = asObject(currentEvent.get('results'))
    const evHomologated = asObject(evResults.homologatedResult)
    if (Object.keys(evHomologated).length > 0) {
      throw new BadRequestError(
        'O GP ' +
          currentGpId +
          ' já registrou homologação oficial de resultado (parque fechado) — fabricação emergencial bloqueada nesta janela.',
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
      throw new BadRequestError(
        'Fabricação emergencial bloqueada: a especificação técnica não está LIBERADA para fabricação.',
      )
    }
    const specVersion = String(spec.get('component_version') || '')
    if (!specVersion) {
      throw new BadRequestError(
        'Especificação sem versão registrada — fabricação emergencial bloqueada ' +
          '(nunca há especificação/versão por inferência).',
      )
    }

    const eligibleReserve = txApp.findRecordsByFilter(
      'car_components',
      "career_id = {:cid} && team_id = {:tid} && component_type = {:ct} && status = 'AVAILABLE_BENCH' && is_installed = false",
      '',
      1,
      0,
      { cid: careerId, tid: teamId, ct: componentType },
    )
    if (eligibleReserve.length > 0) {
      throw new BadRequestError(
        'Fabricação emergencial bloqueada: a equipe já possui uma RESERVA ELEGÍVEL da família ' +
          componentType +
          ' no estoque compartilhado (serial ' +
          String(eligibleReserve[0].get('physical_serial') || '') +
          '). A modalidade só existe quando não há reserva disponível.',
      )
    }

    const used = txApp.findRecordsByFilter(
      'industrial_orders',
      "career_id = {:cid} && team_id = {:tid} && season_year = {:sy} && operation = 'EMERGENCY_FABRICATION' && request_gp_id = {:gp} && state != 'CANCELADA'",
      '',
      1,
      0,
      { cid: careerId, tid: teamId, sy: seasonYear, gp: requestGpId.toUpperCase() },
    )
    if (used.length > 0) {
      throw new BadRequestError(
        'A equipe já utilizou sua fabricação emergencial neste GP (limite de 1 por equipe por GP).',
      )
    }

    // Custo emergencial — SEMPRE derivado no servidor (nunca do cliente):
    // 150% do custo convencional da família (1,5×). Exatamente 1 unidade.
    const fabCost = FAB_COSTS[componentType]
    const unitCost = Math.round(fabCost * EMERGENCY_MULTIPLIER)
    totalCost = unitCost // quantity = 1 (modalidade emergencial é SEMPRE 1 unidade)

    const state = loadState(txApp, careerId)
    const currentCash = Number(state.get('cash_balance') || 0)
    const currentCapSpent = Number(state.get('cost_cap_spent') || 0)
    const rulesFrozen = career.get('rules_frozen') || {}
    const frozenBudget = Number(rulesFrozen.financialCapAmount || 135000000)
    const capBudget = Number(state.get('cost_cap_budget') || frozenBudget)
    const reservedCash = Number(state.get('reserved_cash') || 0)
    const reservedCap = Number(state.get('reserved_cost_cap') || 0)
    const effectiveAvailableCash = currentCash - reservedCash
    if (effectiveAvailableCash < totalCost) {
      throw new BadRequestError(
        'Rejeição INV-05: Saldo em caixa insuficiente para a fabricação emergencial. ' +
          'Requer $' +
          (totalCost / 1000000).toFixed(2) +
          'M (150% do custo convencional), disponível $' +
          (effectiveAvailableCash / 1000000).toFixed(2) +
          'M (após reservas de $' +
          (reservedCash / 1000000).toFixed(2) +
          'M).',
      )
    }
    const remainingCap = capBudget - (currentCapSpent + reservedCap)
    if (totalCost > remainingCap) {
      throw new BadRequestError(
        'Rejeição INV-04: A fabricação emergencial excede o teto regulamentar anual. ' +
          'Custo: $' +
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
    // 3) DÉBITO INTEGRAL (caixa + teto, incidência INTEGRAL) — MESMA
    //    transação da entrega física.
    // ---------------------------------------------------------------
    const newCash = currentCash - totalCost
    const newCapSpent = currentCapSpent + totalCost
    state.set('cash_balance', newCash)
    state.set('cost_cap_spent', newCapSpent)
    txApp.save(state)

    // ---------------------------------------------------------------
    // 4) RECIBO FINANCEIRO canônico (career_receipts, FIN#<chave>).
    // ---------------------------------------------------------------
    const receipt = new Record(receiptsCol)
    receipt.set('career_id', careerId)
    receipt.set('user_id', userId)
    receipt.set('action_type', 'INDUSTRIAL_ORDER_AUTHORIZED')
    receipt.set('idempotency_key', financeReceiptKey)
    receipt.set('status', 'EXECUTED')
    receipt.set('payload', {
      origin: 'industrial_orders',
      modality: 'EMERGENCY_FABRICATION',
      operation: 'EMERGENCY_FABRICATION',
      component_type: componentType,
      quantity: 1,
      unit_cost_authorized: unitCost,
      total_cost_authorized: totalCost,
      conventional_cost_base: fabCost,
      emergency_multiplier: EMERGENCY_MULTIPLIER,
      points_required: 0, // emergencial NÃO consome capacidade industrial convencional
      season_year: seasonYear,
      request_gp_id: currentGpId,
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
      // Corrida concorrente no recibo: índice único decide ⇒ ROLLBACK
      // INTEGRAL (débito incluído). Nunca há débito sem recibo.
      throw new BadRequestError(
        'O recibo financeiro desta fabricação emergencial acabou de ser lançado por outra ' +
          'requisição (índice único). Repita a solicitação: a chamada idempotente devolverá ' +
          'a ordem, o recibo e a unidade originais.',
      )
    }

    // ---------------------------------------------------------------
    // 5) ENTREGA FÍSICA IMEDIATA — unidade criada na MESMA transação
    //    (chave determinística <chave-da-ordem>#U1; índice único
    //    idx_car_comp_delivery_key da 0129 decide corridas: erro ⇒
    //    ROLLBACK INTEGRAL, o débito acima é revertido junto).
    // ---------------------------------------------------------------
    const serial =
      'PART-' +
      shortCareer +
      '-' +
      seasonYear +
      '-IND-' +
      hash32(deliveryKey).toString(16).toUpperCase()

    const unitProgress = [
      {
        unitKey: deliveryKey,
        position: 1,
        pointsRequired: 0,
        pointsDone: 0,
        workCompleted: true,
        delivered: true, // entrega IMEDIATA na autorização
      },
    ]

    order = new Record(ordersCol)
    order.set('career_id', careerId)
    order.set('user_id', userId)
    order.set('team_id', teamId)
    order.set('season_year', seasonYear)
    order.set('idempotency_key', idempotencyKey)
    order.set('operation', 'EMERGENCY_FABRICATION')
    order.set('component_type', componentType)
    order.set('specification_id', specificationId)
    order.set('physical_unit_id', '')
    order.set('quantity_requested', 1)
    order.set('quantity_completed', 1)
    order.set('unit_cost_authorized', unitCost)
    order.set('total_cost_authorized', totalCost)
    order.set('points_required', 0) // NÃO consome pontos da capacidade convencional
    order.set('points_consumed', 0)
    order.set('queue_priority', 100)
    order.set('state', 'CONCLUIDA') // NUNCA entra na fila convencional
    order.set('finance_state', 'AUTORIZADA')
    order.set('finance_entry_id', financeReceiptKey)
    order.set('request_gp_id', currentGpId)
    order.set('start_gp_id', currentGpId)
    order.set('completion_gp_id', currentGpId)
    order.set('unit_progress', unitProgress)
    order.set('history', [
      {
        at: now,
        kind: 'ORDER_CREATED',
        description:
          'Fabricação EMERGENCIAL registrada (E3-B2-A): ' +
          componentType +
          ' × 1, custo 150% do convencional ($' +
          totalCost +
          '), pagamento integral na autorização.',
        gpId: currentGpId,
      },
      {
        at: now,
        kind: 'FINANCE_AUTHORIZED',
        description:
          'Débito integral de $' +
          totalCost +
          ' no caixa e no teto orçamentário (recibo ' +
          financeReceiptKey +
          '). Modalidade terceirizada: não consome capacidade industrial convencional.',
        gpId: currentGpId,
      },
    ])
    try {
      txApp.save(order)
    } catch (orderErr) {
      // Corrida concorrente: o índice único da 0128 decidiu ⇒ ROLLBACK
      // INTEGRAL (débito e recibo incluídos). O limite de 1/equipe/GP
      // NUNCA é ultrapassado: a repetição cai no caminho idempotente.
      throw new BadRequestError(
        'A ordem emergencial acabou de ser registrada por outra requisição (índice único). ' +
          'Repita a solicitação: a chamada idempotente devolverá a ordem, o recibo e a unidade originais.',
      )
    }

    const unit = new Record(carComponentsCol)
    unit.set('career_id', careerId)
    unit.set('user_id', userId)
    unit.set('team_id', teamId)
    unit.set('car_index', 1)
    unit.set('component_type', componentType)
    unit.set('component_name', FAMILY_LABELS[componentType] || componentType)
    unit.set('component_version', specVersion)
    unit.set('level', 1)
    unit.set('condition_pct', 100)
    unit.set('physical_serial', serial)
    unit.set('season_year', seasonYear)
    unit.set('manufacturer_id', teamId)
    unit.set('status', 'AVAILABLE_BENCH') // SEM instalação automática
    unit.set('mileage_km', 0)
    unit.set('penalty_incurred', false)
    unit.set('is_installed', false)
    unit.set('specification_id', specificationId)
    unit.set('industrial_order_id', order.get('id'))
    unit.set('industrial_order_key', idempotencyKey)
    unit.set('industrial_unit_position', 1)
    unit.set('delivery_key', deliveryKey)
    unit.set('usage_history', [
      {
        action: 'EMERGENCY_FABRICATION_DELIVERED',
        timestamp: now,
        gpId: currentGpId,
        orderKey: idempotencyKey,
        description:
          'Entrega física IMEDIATA da fabricação emergencial: unidade nova (100%, 0 km) ' +
          'ingressou no estoque compartilhado. Fabricação terceirizada — sem consumo de ' +
          'capacidade industrial convencional e sem ganhos esportivos.',
      },
    ])
    unit.set('installation_history', [
      {
        car_index: 0,
        action: 'BENCH_ALLOCATION',
        timestamp: now,
        reason:
          'Entrega física imediata da ordem emergencial ' +
          idempotencyKey +
          ' (sem instalação automática).',
      },
    ])
    try {
      txApp.save(unit)
    } catch (unitErr) {
      // Corrida concorrente: o índice único da 0129 decidiu ⇒ ROLLBACK
      // INTEGRAL: o débito, o recibo e a ordem desta chamada são revertidos
      // — o débito JAMAIS efetiva sem a entrega física correspondente.
      throw new BadRequestError(
        'A entrega física desta unidade emergencial acabou de ser registrada por outra ' +
          'requisição (chave única de entrega). O débito desta chamada foi integralmente ' +
          'revertido; repita a solicitação para receber os originais (caminho idempotente).',
      )
    }

    // ---------------------------------------------------------------
    // 6) HISTÓRICO de fabricação emergencial + ordem CONCLUIDA (junto
    //    da entrega — MESMA transação).
    // ---------------------------------------------------------------
    order.set(
      'history',
      appendHistory(order.get('history'), {
        at: now,
        kind: 'UNIT_DELIVERED',
        description:
          'Entrega física IMEDIATA concluída: unidade ' +
          deliveryKey +
          ' (serial ' +
          serial +
          ', versão ' +
          specVersion +
          ') entregue ao estoque compartilhado. Ordem CONCLUÍDA na autorização — ' +
          'cancelamento/estorno voluntário NÃO permitido nesta modalidade.',
        gpId: currentGpId,
      }),
    )
    txApp.save(order)

    response = {
      ok: true,
      idempotent: false,
      order: orderDto(order),
      receipt: receiptDto(receipt),
      unit: unitDto(unit),
      state: stateDto(state),
      message:
        'Fabricação emergencial autorizada e ENTREGUE IMEDIATAMENTE: débito integral de $' +
        totalCost +
        ' (150% do convencional), teto consumido integralmente, unidade ' +
        serial +
        ' no estoque compartilhado (sem instalação automática, sem consumo de capacidade convencional).',
    }
  })

  return c.json(200, response)
})
