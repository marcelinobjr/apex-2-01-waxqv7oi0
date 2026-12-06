// pocketbase/hooks/industrial_orders_cancel.js
// APEX 2.01 — Engenharia V2, Etapa E3-A2: CANCELAMENTO E ESTORNO DE ORDENS
// INDUSTRIAIS (Política Financeira Industrial V1 aprovada pelo proprietário).
//
// Rota (mesmo padrão das rotas de industrial_orders.js / authorize):
// - POST /backend/v1/engineering/industrial-orders/cancel
//
// Em UMA ÚNICA $app.runInTransaction esta rota:
// 1. Valida o GATE (INDUSTRIAL_ORDERS_ENABLED env, default 'false'): desativada,
//    a rota responde EXPLICITAMENTE (pt-BR) que está desativada, SEM nenhum
//    efeito financeiro. Nenhum parâmetro do cliente contorna o gate.
// 2. Localiza a ordem por chave de idempotência (mesma normalização da rota
//    create/authorize) e valida propriedade da carreira/equipe/temporada.
// 3. Bloqueia CANCELAMENTO APÓS O INÍCIO — dentro da transação: qualquer ponto
//    industrial consumido, unidade concluída/entregue ou ordem concluída
//    impede o cancelamento. NUNCA há cancelamento parcial, estorno
//    proporcional, exclusão de ordem/lançamento, nem reabertura de ordem
//    cancelada (CANCELADA é terminal).
// 4. Ordem NÃO PAGA (finance_state PENDENTE): estado → CANCELADA, histórico
//    preservado, NENHUM lançamento financeiro.
//    Ordem PAGA (finance_state AUTORIZADA): ESTORNO INTEGRAL do valor
//    EFETIVAMENTE PAGO — lido do payload do recibo original (FIN#<chave>),
//    NUNCA recalculado nem enviado pelo cliente — com crédito no caixa,
//    recomposição do teto orçamentário (cost_cap_spent), recibo financeiro
//    compensatório (EST#<chave>, índice único idx_career_receipts_key) e
//    estado → CANCELADA, tudo na MESMA transação. O lançamento ORIGINAL é
//    preservado integralmente (nunca excluído nem editado).
// 5. IDEMPOTÊNCIA: chave determinística EST#<chave da ordem>. Reprocessar o
//    cancelamento devolve o resultado original sem segundo estorno, segundo
//    crédito, recomposição duplicada do teto ou recibo duplicado (o índice
//    único do ledger decide corridas concorrentes — erro forçado ⇒ rollback).
// - Mecanismo financeiro canônico reutilizado: career_receipts +
//    espelho dos invariantes do financial_integrity.js. NUNCA há chamada HTTP
//    ao endpoint financeiro nem segundo ledger.
//
// Observação de plataforma: a JSVM executa cada callback em pool separado —
// todos os helpers ficam DENTRO deste callback.

routerAdd('POST', '/backend/v1/engineering/industrial-orders/cancel', (c) => {
  const GATE_DISABLED_MSG =
    'Operações industriais estão DESATIVADAS nesta temporada: nenhuma ordem real é ' +
    'cancelada enquanto a engenharia V2 estiver desativada. Nenhum efeito financeiro ' +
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
      pointsConsumed: Number(rec.get('points_consumed') || 0),
      quantityCompleted: Number(rec.get('quantity_completed') || 0),
      financeEntryId: String(rec.get('finance_entry_id') || ''),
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
  const physicalUnitId = String(body.physical_unit_id || '').trim()
  const requestGpId = String(body.request_gp_id || '').trim()
  const orderId = String(body.order_id || '').trim()

  // GATE — idêntico ao da autorização: nenhum parâmetro do cliente contorna.
  if (!industrialEnabled()) {
    return c.json(200, {
      ok: false,
      disabled: true,
      cancelled: false,
      refunded: false,
      reason: GATE_DISABLED_MSG,
    })
  }

  if (!careerId) throw new BadRequestError('career_id é obrigatório.')
  if (!teamId) throw new BadRequestError('team_id é obrigatório.')
  if (!Number.isInteger(seasonYear) || seasonYear <= 0) {
    throw new BadRequestError('season_year deve ser um ano inteiro válido.')
  }
  if (!orderId && !operation) {
    throw new BadRequestError(
      'Informe a ordem (order_id) ou os parâmetros canônicos (operation + component_type…).',
    )
  }

  const career = loadCareer($app, careerId, userId)
  if (String(career.get('managed_team_id') || '') !== teamId) {
    throw new ForbiddenError(
      'Equipe não autorizada para cancelamento industrial: somente a equipe gerenciada.',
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

  // ---------------------------------------------------------------
  // Chave canônica — MESMA normalização de buildIndustrialOrderKey
  // (create/authorize). Quando o cliente passa order_id, a ordem é
  // localizada pelo id; a chave vem SEMPRE do registro (nunca do cliente).
  // ---------------------------------------------------------------
  let order = null
  if (orderId) {
    order = $app.findRecordById('industrial_orders', orderId)
    if (!order || String(order.get('career_id') || '') !== careerId) {
      throw new NotFoundError('Ordem industrial não encontrada nesta carreira.')
    }
  } else {
    const gpSegment = requestGpId || 'NOROUND'
    const shortCareer = careerId.substring(0, 8)
    const shortTeam = teamId.substring(0, 6).toUpperCase()
    const cycleSegment =
      'IND-' +
      shortCareer +
      '-' +
      seasonYear +
      '-' +
      shortTeam +
      '-' +
      gpSegment.trim().toUpperCase()
    const keyParts = [cycleSegment, operation, componentType]
    if (physicalUnitId) keyParts.push(physicalUnitId)
    const idempotencyKey = keyParts.join('#')
    const found = $app.findRecordsByFilter(
      'industrial_orders',
      'idempotency_key = {:k} && career_id = {:cid}',
      '',
      1,
      0,
      { k: idempotencyKey, cid: careerId },
    )
    if (found.length === 0) {
      throw new NotFoundError('Ordem industrial não encontrada para os parâmetros informados.')
    }
    order = found[0]
  }

  if (String(order.get('team_id') || '') !== teamId) {
    throw new BadRequestError('A ordem não pertence à equipe informada.')
  }
  if (Number(order.get('season_year') || 0) !== seasonYear) {
    throw new BadRequestError('A ordem não pertence à temporada informada.')
  }

  const idempotencyKey = String(order.get('idempotency_key') || '')
  // Recibo compensatório: referência INEQUÍVOCA e DISTINTA da do pagamento
  // original (FIN#<chave>) — EST#<chave>, idempotente pelo índice único
  // idx_career_receipts_key da migração 0107.
  const refundReceiptKey = 'EST#' + idempotencyKey

  const now = new Date().toISOString()
  const receiptsCol = $app.findCollectionByNameOrId('career_receipts')

  // Referência ao recibo compensatório criado DENTRO da transação (para o DTO).
  let refundReceipt = null

  let response = null
  $app.runInTransaction(function (txApp) {
    // ---------------------------------------------------------------
    // 1) IDEMPOTÊNCIA DO CANCELAMENTO (releitura DENTRO da transação):
    //    ordem já CANCELADA com recibo EST# devolve o resultado original.
    // ---------------------------------------------------------------
    const orderRef = txApp.findRecordById('industrial_orders', order.get('id'))
    const prevState = String(orderRef.get('state') || '')
    const prevFinance = String(orderRef.get('finance_state') || '')

    const priorRefunds = txApp.findRecordsByFilter(
      'career_receipts',
      'idempotency_key = {:k}',
      '',
      1,
      0,
      { k: refundReceiptKey },
    )
    if (prevState === 'CANCELADA') {
      if (prevFinance === 'AUTORIZADA' || priorRefunds.length > 0) {
        if (priorRefunds.length === 0) {
          throw new NotFoundError(
            'Ordem cancelada sem recibo compensatório correspondente (' +
              refundReceiptKey +
              ') — integridade do ledger comprometida.',
          )
        }
        response = {
          ok: true,
          idempotent: true,
          cancelled: true,
          refunded: priorRefunds[0].get('action_type') === 'INDUSTRIAL_ORDER_REFUND',
          order: orderDto(orderRef),
          refundReceipt: receiptDto(priorRefunds[0]),
          state: stateDto(loadState(txApp, careerId)),
          message:
            'Cancelamento já processado anteriormente — ordem, estorno e recibos originais devolvidos.',
        }
      } else {
        // Ordem não paga, já cancelada: devolve o resultado original.
        response = {
          ok: true,
          idempotent: true,
          cancelled: true,
          refunded: false,
          order: orderDto(orderRef),
          refundReceipt: null,
          state: stateDto(loadState(txApp, careerId)),
          message: 'Cancelamento já processado anteriormente — ordem original devolvida.',
        }
      }
      return
    }

    // ---------------------------------------------------------------
    // 2) BLOQUEIO APÓS O INÍCIO — verificações críticas DENTRO da
    //    transação (proteção contra concorrência cancelamento × produção).
    //    Ordens NA_FILA/EM_EXECUCAO sem NENHUM progresso ainda podem ser
    //    canceladas; qualquer progresso industrial bloqueia.
    //    E3-B2-A (prova): a FABRICAÇÃO EMERGENCIAL nasce CONCLUIDA com
    //    entrega física imediata na MESMA transação da autorização
    //    (industrial_orders_emergency.js) — logo, o guard genérico abaixo
    //    (estado fora de AGUARDANDO_AUTORIZACAO/NA_FILA/EM_EXECUCAO) já a
    //    bloqueia. O guard específico a seguir apenas torna a mensagem
    //    explícita para a modalidade: cancelamento/estorno voluntário de
    //    emergencial CONCLUÍDA é proibido (a unidade já existe no estoque).
    // ---------------------------------------------------------------
    if (
      String(orderRef.get('operation') || '') === 'EMERGENCY_FABRICATION' &&
      prevState === 'CONCLUIDA'
    ) {
      throw new BadRequestError(
        'Fabricação emergencial CONCLUÍDA não pode ser cancelada nem estornada: a unidade foi ' +
          'entregue imediatamente na autorização e já integra o estoque compartilhado. ' +
          'Cancelamento/estorno voluntário é proibido nesta modalidade.',
      )
    }
    if (!['AGUARDANDO_AUTORIZACAO', 'NA_FILA', 'EM_EXECUCAO'].includes(prevState)) {
      throw new BadRequestError('Ordem industrial em estado não cancelável (' + prevState + ').')
    }
    const pointsConsumed = Math.floor(Number(orderRef.get('points_consumed') || 0))
    const qtyCompleted = Math.floor(Number(orderRef.get('quantity_completed') || 0))
    const unitProgress = asArray(orderRef.get('unit_progress'))
    let unitsCompletedOrDelivered = 0
    for (let i = 0; i < unitProgress.length; i++) {
      const u = unitProgress[i] || {}
      if (u.workCompleted === true || u.delivered === true) unitsCompletedOrDelivered++
    }
    if (pointsConsumed > 0 || qtyCompleted > 0 || unitsCompletedOrDelivered > 0) {
      throw new BadRequestError(
        'Cancelamento APÓS O INÍCIO é proibido: a ordem já consumiu ' +
          pointsConsumed +
          ' ponto(s) industrial(is) e/ou concluiu/entregou ' +
          Math.max(qtyCompleted, unitsCompletedOrDelivered) +
          ' unidade(s). Não há cancelamento parcial nem estorno proporcional.',
      )
    }
    // Histórico pode registrar produção iniciada mesmo sem progresso agregado.
    const history = asArray(orderRef.get('history'))
    for (let h = 0; h < history.length; h++) {
      const kind = String((history[h] || {}).kind || '')
      if (kind === 'PRODUCTION_STARTED' || kind === 'UNIT_COMPLETED' || kind === 'UNIT_DELIVERED') {
        throw new BadRequestError(
          'Cancelamento APÓS O INÍCIO é proibido: o histórico registra produção iniciada/concluída.',
        )
      }
    }

    // ---------------------------------------------------------------
    // 2.1) E3-B1-R1 — REVISÃO: devolução da unidade À MESMA transação
    //    do cancelamento/estorno. O status MAINTENANCE é restaurado para
    //    o estado anterior (AVAILABLE_BENCH) APENAS quando a causa da
    //    indisponibilidade é ESTA ordem — provada pelo evento
    //    MAINTENANCE_STARTED no usage_history com orderKey igual à chave
    //    da ordem (gravado pela autorização). Indisponibilidade por
    //    outro motivo (outra ordem, avaria, bloco manual) NUNCA é
    //    liberada aqui. CANCELADA é terminal: se a unidade já foi
    //    devolvida por um cancelamento anterior, nada é feito (não há
    //    segunda devolução — o evento MAINTENANCE_STARTED não existe
    //    mais de uma vez com a mesma orderKey).
    // ---------------------------------------------------------------
    if (operation === 'REVISION' && physicalUnitId) {
      const cancelUnits = txApp.findRecordsByFilter(
        'car_components',
        'career_id = {:cid} && physical_serial = {:ser}',
        '',
        1,
        0,
        { cid: careerId, ser: physicalUnitId },
      )
      if (cancelUnits.length > 0) {
        const cancelUnit = cancelUnits[0]
        const cancelUsage = asArray(cancelUnit.get('usage_history'))
        let causedByThisOrder = false
        for (let uh = 0; uh < cancelUsage.length; uh++) {
          const ev = cancelUsage[uh] || {}
          if (
            String(ev.action || '') === 'MAINTENANCE_STARTED' &&
            String(ev.orderKey || '') === idempotencyKey
          ) {
            causedByThisOrder = true
            break
          }
        }
        if (causedByThisOrder && String(cancelUnit.get('status') || '') === 'MAINTENANCE') {
          cancelUsage.push({
            action: 'MAINTENANCE_CANCELLED',
            timestamp: now,
            orderKey: idempotencyKey,
            description:
              'Cancelamento ANTES DO INÍCIO da ordem ' +
              idempotencyKey +
              ': manutenção da revisão liberada, unidade devolvida ao estoque disponível.',
          })
          cancelUnit.set('status', 'AVAILABLE_BENCH')
          cancelUnit.set('usage_history', cancelUsage)
          txApp.save(cancelUnit)
        }
      }
    }

    // ---------------------------------------------------------------
    // 3) Recibo de pagamento ORIGINAL — fonte EXCLUSIVA do valor do
    //    estorno (nunca recálculo de custo, nunca valor do cliente).
    // ---------------------------------------------------------------
    const financeReceiptKey = String(orderRef.get('finance_entry_id') || '')
    let paidReceipt = null
    if (prevFinance === 'AUTORIZADA') {
      if (!financeReceiptKey) {
        throw new NotFoundError(
          'Ordem autorizada sem referência de recibo financeiro (finance_entry_id vazio).',
        )
      }
      const paid = txApp.findRecordsByFilter(
        'career_receipts',
        'idempotency_key = {:k} && action_type = {:at}',
        '',
        1,
        0,
        { k: financeReceiptKey, at: 'INDUSTRIAL_ORDER_AUTHORIZED' },
      )
      if (paid.length === 0) {
        throw new NotFoundError(
          'Recibo de pagamento original (' +
            financeReceiptKey +
            ') não encontrado — integridade do ledger comprometida.',
        )
      }
      paidReceipt = paid[0]
    }

    const orderRec = orderRef
    const paidPayload = paidReceipt ? paidReceipt.get('payload') || {} : null
    const refundAmount = paidPayload
      ? Math.round(Number(paidPayload.total_cost_authorized || 0))
      : 0
    if (prevFinance === 'AUTORIZADA' && (!paidPayload || refundAmount <= 0)) {
      throw new BadRequestError(
        'Valor pago não identificado no recibo original — estorno bloqueado (nunca recalculamos custos).',
      )
    }
    // Consistência contábil ordem × recibo original (E3-A3): o estorno parte
    // EXATAMENTE do valor registrado no recibo FIN# — se a ordem divergir do
    // recibo, a operação é REJEITADA com rollback integral (nunca mascarada).
    const orderCostAuthorized = Math.round(Number(orderRef.get('total_cost_authorized') || 0))
    if (prevFinance === 'AUTORIZADA' && orderCostAuthorized !== refundAmount) {
      throw new BadRequestError(
        'Divergência contábil: a ordem registra $' +
          orderCostAuthorized +
          ' autorizados, mas o recibo original ' +
          financeReceiptKey +
          ' registra $' +
          refundAmount +
          '. Estorno bloqueado — integridade do ledger comprometida.',
      )
    }

    // ---------------------------------------------------------------
    // 4) ESTORNO INTEGRAL + estado — MESMA transação.
    // ---------------------------------------------------------------
    const state = loadState(txApp, careerId)
    let newCash = Number(state.get('cash_balance') || 0)
    let newCapSpent = Number(state.get('cost_cap_spent') || 0)

    if (paidReceipt) {
      // Crédito no caixa + recomposição do teto (mecanismo canônico,
      // espelho dos invariantes de financial_integrity.js).
      // O piso zero NUNCA mascara divergência contábil (E3-A3): se o consumo
      // de teto registrado é inferior ao valor contabilizado no recibo
      // original (teto já recomposto ou ledger divergente), a recomposição
      // exata ficaria impossível — REJEITAR com rollback integral.
      const capRecomposto = newCapSpent - refundAmount
      if (capRecomposto < 0) {
        throw new BadRequestError(
          'Divergência contábil: o teto orçamentário registra $' +
            newCapSpent +
            ' consumidos, menos que os $' +
            refundAmount +
            ' contabilizados no recibo original ' +
            financeReceiptKey +
            '. Estorno bloqueado — recomposição exata impossível.',
        )
      }
      newCash = newCash + refundAmount
      newCapSpent = capRecomposto
      state.set('cash_balance', newCash)
      state.set('cost_cap_spent', newCapSpent)
      txApp.save(state)

      // Recibo financeiro COMPENSATÓRIO no ledger canônico career_receipts
      // (mesma coleção do débito; NUNCA segundo ledger). Índice único
      // idx_career_receipts_key decide corridas concorrentes: erro ⇒
      // rollback integral — nunca há segundo crédito nem teto duplicado.
      const receipt = new Record(receiptsCol)
      receipt.set('career_id', careerId)
      receipt.set('user_id', userId)
      receipt.set('action_type', 'INDUSTRIAL_ORDER_REFUND')
      receipt.set('idempotency_key', refundReceiptKey)
      receipt.set('status', 'EXECUTED')
      receipt.set('payload', {
        origin: 'industrial_orders',
        order_id: orderRec.get('id'),
        order_idempotency_key: idempotencyKey,
        refund_of: financeReceiptKey,
        operation: String(orderRec.get('operation') || ''),
        component_type: String(orderRef.get('component_type') || ''),
        quantity: Math.floor(Number(orderRef.get('quantity_requested') || 1)),
        total_refunded: refundAmount,
        original_receipt_payload_total: refundAmount,
        season_year: Number(orderRef.get('season_year') || 0),
        request_gp_id: String(orderRef.get('request_gp_id') || 'NOROUND'),
        previousCash: Number(paidPayload.previousCash || 0),
        previousCapSpent: Number(paidPayload.newCapSpent || 0),
        newCash: newCash,
        newCapSpent: newCapSpent,
        executedAt: now,
      })
      try {
        txApp.save(receipt)
      } catch (receiptErr) {
        throw new BadRequestError(
          'O recibo compensatório deste cancelamento acabou de ser lançado por outra requisição ' +
            '(índice único). Repita o cancelamento: a chamada idempotente devolverá os originais.',
        )
      }
      refundReceipt = receipt
      orderRec.set('finance_entry_id', financeReceiptKey + '+' + refundReceiptKey)
    }

    orderRec.set('state', 'CANCELADA')
    orderRec.set('finance_state', prevFinance === 'AUTORIZADA' ? 'AUTORIZADA' : 'PENDENTE')
    orderRec.set(
      'history',
      appendHistory(orderRec.get('history'), {
        at: now,
        kind: 'ORDER_CANCELLED',
        description: paidReceipt
          ? 'Cancelamento ANTES DO INÍCIO aprovado: estorno integral de $' +
            refundAmount +
            ' (recibo compensatório ' +
            refundReceiptKey +
            '). Lançamento original ' +
            financeReceiptKey +
            ' preservado.'
          : 'Cancelamento ANTES DO INÍCIO aprovado: ordem não paga, nenhum lançamento financeiro.',
        gpId: requestGpId || undefined,
      }),
    )
    try {
      txApp.save(orderRec)
    } catch (orderErr) {
      throw new BadRequestError('Falha ao gravar o cancelamento da ordem industrial.')
    }

    response = {
      ok: true,
      idempotent: false,
      cancelled: true,
      refunded: !!paidReceipt,
      refundedAmount: paidReceipt ? refundAmount : 0,
      order: orderDto(orderRec),
      refundReceipt: paidReceipt ? receiptDto(refundReceipt) : null,
      state: stateDto(loadState(txApp, careerId)),
      message: paidReceipt
        ? 'Ordem industrial cancelada: estorno integral de $' +
          refundAmount +
          ', caixa e teto orçamentário recompostos (recibo ' +
          refundReceiptKey +
          ').'
        : 'Ordem industrial cancelada: nenhum lançamento financeiro (ordem não paga).',
    }
  })

  return c.json(200, response)
})
