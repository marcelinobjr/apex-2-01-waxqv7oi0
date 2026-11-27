// pocketbase/hooks/qualifying_wear_batch.js
// APEX GP MANAGER 2.0 — QUALI-SAVE-PERF-01
// Endpoint batch transacional atômico para persistência otimizada de desgaste de componentes da Qualificação (Q1, Q2, Q3, SQ1, SQ2, SQ3).

routerAdd('POST', '/backend/v1/career/qualifying-wear-batch', (c) => {
  const authRecord = c.auth
  if (!authRecord) {
    throw new UnauthorizedError('Usuário não autenticado.')
  }
  const userId = authRecord.id

  const body = c.requestInfo().body || {}
  const careerId = body.career_id
  const eventId = body.event_id
  const sessionCode = body.session_code || 'Q1'
  const operationId = body.operation_id || 'op_' + Date.now().toString(36)
  const items = Array.isArray(body.items) ? body.items : []

  if (!careerId || !eventId) {
    throw new BadRequestError('career_id e event_id são obrigatórios.')
  }

  let career = null
  try {
    career = $app.findRecordById('careers', careerId)
  } catch (_) {
    throw new BadRequestError('Carreira não encontrada: ' + careerId)
  }
  const careerUserId = career.getString('user_id') || career.get('user_id')
  if (careerUserId !== userId) {
    throw new ForbiddenError('Acesso não autorizado a esta carreira.')
  }

  let event = null
  try {
    event = $app.findRecordById('season_events', eventId)
  } catch (_) {
    throw new BadRequestError('Evento não encontrado: ' + eventId)
  }
  const eventCareerId = event.getString('career_id') || event.get('career_id')
  if (eventCareerId !== careerId) {
    throw new BadRequestError('Evento não pertence à carreira informada.')
  }

  const idempotencyKey =
    body.idempotency_key ||
    `QUALI_COMPONENT_WEAR_${careerId}_${eventId}_${sessionCode}_${operationId}`

  // 1. Verificação de Idempotência: Receipt existente impede reaplicação
  try {
    const existingReceipt = $app.findFirstRecordByFilter(
      'career_receipts',
      `idempotency_key = {:key}`,
      { key: idempotencyKey },
    )
    if (existingReceipt) {
      return c.json(200, {
        success: true,
        already_applied: true,
        idempotency_key: idempotencyKey,
        receipt_id: existingReceipt.id,
        items_count: items.length,
        message: 'Lote de desgaste já processado anteriormente (idempotência preservada).',
      })
    }
  } catch (_) {
    // Registro não encontrado — prossegue com aplicação
  }

  if (items.length === 0) {
    return c.json(200, {
      success: true,
      already_applied: false,
      idempotency_key: idempotencyKey,
      items_count: 0,
      message: 'Nenhum componente com desgaste nesta sessão.',
    })
  }

  const receiptsCol = $app.findCollectionByNameOrId('career_receipts')
  const nowIso = new Date().toISOString()
  const appliedSummary = []

  // 2. Transação Atômica: todos os componentes são atualizados ou nenhum
  $app.runInTransaction((txApp) => {
    for (let i = 0; i < items.length; i++) {
      const item = items[i]
      const compId = item.component_id
      const wearDelta = Number(item.wear_delta) || 0
      const effectiveKm = Number(item.effective_km) || 0
      const sessionType = item.session_type || 'QUALIFYING'
      const trackName = item.track_name || event.getString('track_name') || 'Qualifying'
      const round = Number(item.round) || Number(event.getInt('round')) || 1
      const circuitId = item.circuit_id || event.getString('circuit_id') || ''

      let comp = null
      try {
        comp = txApp.findRecordById('car_components', compId)
      } catch (_) {
        throw new BadRequestError(`Componente ${compId} não encontrado no banco.`)
      }
      const compCareerId = comp.getString('career_id') || comp.get('career_id')
      if (compCareerId !== careerId) {
        throw new BadRequestError(`Componente ${compId} inválido ou não pertence à carreira.`)
      }

      const prevCond =
        Number(comp.getFloat('condition_pct')) || Number(comp.get('condition_pct')) || 100
      const prevMileage = Number(comp.getFloat('mileage_km')) || Number(comp.get('mileage_km')) || 0

      // WEAR-FLOOR-01 (13/11/2026): o piso é 0.1, NÃO 0.
      //
      // Medido em produção: `car_components.condition_pct` era `required: true` e o
      // PocketBase trata ZERO como valor VAZIO em campo numérico required (é o `omitempty`
      // do Go). Então a peça que chegava a 0% não podia ser gravada — e como este lote é
      // atômico (`runInTransaction`), UMA peça em 0% derrubava o salvamento de TODAS as
      // peças da sessão com "condition_pct: cannot be blank". É o erro dos logs de
      // 13/11 03:56-04:01, repetido quatro vezes.
      //
      // O schema já foi corrigido (migração 0097: required = false). Este piso fica como
      // segunda barreira: 0,1% é o menor valor com significado físico e sempre grava.
      const newCond = Math.max(0.1, Math.round((prevCond - wearDelta) * 10) / 10)
      const newMileage = Math.round((prevMileage + effectiveKm) * 10) / 10

      // HIST-FIX-01 (11/11/2026): leitura endurecida do histórico.
      //
      // Diagnóstico medido: em várias peças o campo guardava um array de NÚMEROS
      // (ex.: [44,49,49,54,...]) que, decodificado como texto, revela apenas o
      // RABO de um JSON antigo (",\"wearDeltaPct\":0.1}]") — fragmento truncado,
      // não eventos. Ao ler isso como histórico e dar push, o array misturava
      // números com objetos e o lixo era regravado para sempre.
      //
      // Regra agora: só entram e permanecem no histórico as entradas que são
      // OBJETOS de evento (têm sessionType/timestamp/wearDeltaPct). Fragmento
      // numérico é descartado — não é histórico, é resto de gravação antiga.
      //
      // NÃO existe teto aqui: por decisão do dono, todo evento de uso é
      // preservado (decisão de 11/11/2026).
      let usageHistory = []
      let fragmentosDescartados = 0
      try {
        const rawHistoryStr = comp.getString('usage_history')
        if (rawHistoryStr) {
          const parsed = JSON.parse(rawHistoryStr)
          if (Array.isArray(parsed)) {
            for (let h = 0; h < parsed.length; h++) {
              const entrada = parsed[h]
              const ehEvento =
                entrada &&
                typeof entrada === 'object' &&
                !Array.isArray(entrada) &&
                (entrada.sessionType || entrada.timestamp || entrada.wearDeltaPct !== undefined)
              if (ehEvento) {
                usageHistory.push(entrada)
              } else {
                fragmentosDescartados++
              }
            }
          }
        }
      } catch (_) {
        usageHistory = []
      }

      usageHistory.push({
        sessionType,
        round,
        circuitId,
        trackName: `${trackName} (${sessionCode})`,
        distanceKm: effectiveKm,
        wearDeltaPct: wearDelta,
        conditionBeforePct: prevCond,
        conditionAfterPct: newCond,
        idempotencyKey,
        timestamp: nowIso,
      })

      // HISTÓRICO PRESERVADO (decisão do dono, 11/11/2026): sem teto, sem poda.
      // Nenhum EVENTO de uso é descartado. O ganho de salvamento vem do replay.
      // Só o fragmento numérico inválido é limpo (ver HIST-FIX-01 acima).

      comp.set('condition_pct', newCond)
      comp.set('mileage_km', newMileage)
      comp.set('usage_history', usageHistory)
      txApp.save(comp)

      appliedSummary.push({
        component_id: compId,
        component_type: comp.getString('component_type'),
        driver_id: comp.getString('driver_id'),
        car_index: comp.getInt('car_index'),
        wear_delta: wearDelta,
        condition_before: prevCond,
        condition_after: newCond,
        mileage_delta: effectiveKm,
        new_mileage: newMileage,
      })
    }

    // 3. Receipt Único por Operação de Save
    const receipt = new Record(receiptsCol)
    receipt.set('career_id', careerId)
    receipt.set('user_id', userId)
    receipt.set('action_type', 'QUALI_COMPONENT_WEAR_BATCH_RECORDED')
    receipt.set('idempotency_key', idempotencyKey)
    receipt.set('payload', {
      eventId,
      sessionCode,
      operationId,
      itemsCount: items.length,
      appliedSummary,
      timestamp: nowIso,
    })
    receipt.set('status', 'EXECUTED')
    txApp.save(receipt)
  })

  return c.json(200, {
    success: true,
    already_applied: false,
    idempotency_key: idempotencyKey,
    session_code: sessionCode,
    items_count: items.length,
    components_updated: appliedSummary.length,
    message: `Batch atômico de ${appliedSummary.length} componentes persistido com sucesso sob receipt único.`,
  })
})
