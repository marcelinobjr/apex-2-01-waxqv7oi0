// pocketbase/hooks/rd_finance_v2.js
// APEX 2.01 — RD-V2-M1B: INTEGRIDADE FINANCEIRA DO P&D V2 (contrato server-side reutilizável)
//
// Quatro operações transacionais REUTILIZÁVEIS (nenhuma conectada ao encerramento
// oficial de GPs — isso é M1C; nenhum fluxo operacional aciona este contrato hoje):
//   (a) POST /backend/v1/rd/finance/reserve   — reserva integral em caixa E teto
//   (b) POST /backend/v1/rd/finance/consume   — consome parcela proporcional por GP
//   (c) POST /backend/v1/rd/finance/release   — libera SALDO NÃO CONSUMIDO (não é receita)
//   (d) POST /backend/v1/rd/finance/reconcile — concilia caixa, teto, projeto e ledger
//
// REGRAS FINANCEIRAS (RD-BAL-02):
//   - Reserva identifica o projeto por career_id + project_id (NUNCA pelo valor).
//   - Consumo proporcional de 100% do investimento ao longo dos GPs previstos;
//     precisão monetária canônica = inteiros (reais); a ÚLTIMA parcela absorve o
//     arredondamento — soma das parcelas = exatamente o investimento contratado.
//   - Cada parcela debita caixa, consome teto, reduz a reserva, atualiza o
//     consumido do projeto (spent_cash/spend_cap_used) e gera recibo ÚNICO —
//     tudo na MESMA transação (falha em qualquer etapa = rollback integral).
//   - Cancelamento libera EXCLUSIVAMENTE o saldo não consumido; a liberação
//     NÃO é receita (nenhum lançamento de receita é gerado).
//   - Fracasso tecnológico após conclusão: investimento 100% consumido, ZERO
//     restituição de caixa ou teto (a antiga devolução de 50% não existe no V2).
//   - Sucesso: nenhum débito adicional (fabricação é despesa independente;
//     instalação é gratuita).
//
// IDEMPOTÊNCIA (padrão canônico de career_receipts, índice único idempotency_key):
//   RD_RESERVE_{careerId}_{projectId}
//   RD_CONSUME_{careerId}_{projectId}_{seasonYear}_R{round}
//   RD_RELEASE_{careerId}_{projectId}
//   Repetição com payload equivalente = idempotente (nenhum novo recibo/lançamento);
//   mesma chave com payload DIVERGENTE = rejeitada (IDEMPOTÊNCIA-DIVERGENTE).
//
// COMPATIBILIDADE: projetos LEGADOS não são migrados nem recalculados — o contrato
// só opera sobre reservas que ele próprio criou (payload.source = 'RD_V2'); os
// fluxos financeiros legados (FINANCE_RESERVE/COMMIT/RELEASE de 05C3 e o pipeline
// M1A em rd_pipeline.js) permanecem intocados, sem caminho concorrente para o
// mesmo projeto (uma reserva RD_V2 exige que não exista liberação prévia e o
// pipeline legado continua operando apenas nos seus próprios recebos).
//
// Observação de plataforma: a JSVM executa cada callback em pool separado —
// todos os helpers ficam DENTRO de cada callback (declarações top-level não são
// visíveis neles).

// ============================================================
// (a) RESERVA — POST /backend/v1/rd/finance/reserve
// ============================================================
routerAdd('POST', '/backend/v1/rd/finance/reserve', (c) => {
  function loadState(app, cid) {
    const states = app.findRecordsByFilter('career_state', 'career_id = {:cid}', '', 1, 0, {
      cid: cid,
    })
    if (states.length === 0) {
      throw new NotFoundError('Estado da carreira (career_state) não encontrado.')
    }
    return states[0]
  }

  const authRecord = c.auth
  if (!authRecord) throw new UnauthorizedError('Usuário não autenticado.')
  const userId = authRecord.id
  const body = c.requestInfo().body || {}
  const careerId = String(body.career_id || '')
  const projectId = String(body.project_id || '')
  const amount = Math.floor(Number(body.amount || 0))
  if (!careerId || !projectId) {
    throw new BadRequestError('career_id e project_id são obrigatórios.')
  }
  if (!isFinite(amount) || amount < 0) {
    throw new BadRequestError('amount deve ser um valor monetário inteiro não-negativo.')
  }

  const career = $app.findRecordById('careers', careerId)
  if (!career || career.get('user_id') !== userId) {
    throw new ForbiddenError('Acesso não autorizado a esta carreira.')
  }
  const project = $app.findRecordById('rd_projects', projectId)
  if (!project || project.get('career_id') !== careerId) {
    throw new NotFoundError('Projeto de P&D não encontrado nesta carreira.')
  }

  const reserveKey = 'RD_RESERVE_' + careerId + '_' + projectId
  const signature = JSON.stringify({
    source: 'RD_V2',
    careerId: careerId,
    projectId: projectId,
    amount: amount,
  })

  // Idempotência: mesma chave com payload equivalente = replay; divergente = rejeitada
  const existing = $app.findRecordsByFilter('career_receipts', 'idempotency_key = {:k}', '', 1, 0, {
    k: reserveKey,
  })
  if (existing.length > 0) {
    const prev = JSON.parse(existing[0].get('payload') || '{}') || {}
    const prevSig = JSON.stringify({
      source: prev.source || null,
      careerId: prev.careerId || null,
      projectId: prev.projectId || null,
      amount: Math.floor(Number(prev.amount || 0)),
    })
    if (prevSig !== signature) {
      throw new BadRequestError(
        'IDEMPOTÊNCIA-DIVERGENTE: a chave ' +
          reserveKey +
          ' já está registrada com payload distinto. Reserva rejeitada.',
      )
    }
    return c.json(200, {
      success: true,
      idempotent_replayed: true,
      reserve_key: reserveKey,
      receipt_id: existing[0].id,
      state: loadState($app, careerId),
      message: 'Reserva já registrada anteriormente (payload equivalente).',
    })
  }

  let result = null
  $app.runInTransaction(function (txApp) {
    const st = loadState(txApp, careerId)
    const cash = Number(st.get('cash_balance') || 0)
    const capSpent = Number(st.get('cost_cap_spent') || 0)
    const capBudget = Number(st.get('cost_cap_budget') || 135000000)
    const resCash = Number(st.get('reserved_cash') || 0)
    const resCap = Number(st.get('reserved_cost_cap') || 0)
    if (amount > 0 && cash - resCash < amount) {
      throw new BadRequestError(
        'Rejeição INV-05: Saldo em caixa insuficiente (após reservas). Requer $' +
          (amount / 1000000).toFixed(2) +
          'M, disponível $' +
          ((cash - resCash) / 1000000).toFixed(2) +
          'M.',
      )
    }
    if (amount > 0 && capBudget - (capSpent + resCap) < amount) {
      throw new BadRequestError(
        'Rejeição INV-04: Teto regulamentar anual insuficiente (após reservas).',
      )
    }
    st.set('reserved_cash', resCash + amount)
    st.set('reserved_cost_cap', resCap + amount)
    txApp.save(st)
    const rc = txApp.findCollectionByNameOrId('career_receipts')
    const rec = new Record(rc)
    rec.set('career_id', careerId)
    rec.set('user_id', userId)
    rec.set('action_type', 'FINANCE_RESERVE')
    rec.set('idempotency_key', reserveKey)
    rec.set('status', 'RESERVED')
    rec.set('payload', {
      source: 'RD_V2',
      careerId: careerId,
      projectId: projectId,
      amount: amount,
      costCap: amount,
      reservedAt: new Date().toISOString(),
    })
    txApp.save(rec)
    result = { receipt_id: rec.id, state: st }
  })

  return c.json(200, {
    success: true,
    idempotent_replayed: false,
    reserve_key: reserveKey,
    receipt_id: result.receipt_id,
    state: result.state,
    message: 'Reserva integral registrada em caixa e teto (RD_V2).',
  })
})

// ============================================================
// (b) CONSUMO PARCELADO — POST /backend/v1/rd/finance/consume
// ============================================================
routerAdd('POST', '/backend/v1/rd/finance/consume', (c) => {
  function loadState(app, cid) {
    const states = app.findRecordsByFilter('career_state', 'career_id = {:cid}', '', 1, 0, {
      cid: cid,
    })
    if (states.length === 0) {
      throw new NotFoundError('Estado da carreira (career_state) não encontrado.')
    }
    return states[0]
  }

  const authRecord = c.auth
  if (!authRecord) throw new UnauthorizedError('Usuário não autenticado.')
  const userId = authRecord.id
  const body = c.requestInfo().body || {}
  const careerId = String(body.career_id || '')
  const projectId = String(body.project_id || '')
  const round = Math.floor(Number(body.round || 0))
  const seasonYear = Math.floor(Number(body.season_year || 0))
  if (!careerId || !projectId || round < 1 || seasonYear < 2000) {
    throw new BadRequestError('career_id, project_id, round (>=1) e season_year são obrigatórios.')
  }

  const career = $app.findRecordById('careers', careerId)
  if (!career || career.get('user_id') !== userId) {
    throw new ForbiddenError('Acesso não autorizado a esta carreira.')
  }
  const project = $app.findRecordById('rd_projects', projectId)
  if (!project || project.get('career_id') !== careerId) {
    throw new NotFoundError('Projeto de P&D não encontrado nesta carreira.')
  }

  // Bandeira EXCLUSIVA de QA (selftest M1B-11): provoca falha DENTRO da transação,
  // após as gravações de estado — prova o rollback integral. Sem efeito permanente.
  // Segurança (RD-V2-M1B-R2): o prefixo QA_ no nome do projeto SOZINHO não autoriza
  // — a bandeira exige CREDENCIAL de QA válida:
  //   body._qa_token === credencial de QA do runtime (padrão RD-V2-M1B-R3:
  //   $os.getenv("QA_BOOTSTRAP_TOKEN"), com override opcional QA_SELFTEST_TOKEN).
  // Requisições sem credencial válida recebem 403 e nenhum estado é alterado.
  const qaSecret = String(
    $os.getenv('QA_SELFTEST_TOKEN') || $os.getenv('QA_BOOTSTRAP_TOKEN') || '',
  ).trim()
  let qaForceRollback = false
  if (body._qa_force_rollback === true) {
    const qaProvided = String(body._qa_token || '').trim()
    if (!qaSecret || !qaProvided || qaProvided !== qaSecret) {
      throw new ForbiddenError('Acesso não autorizado à bandeira de QA (rollback forçado).')
    }
    qaForceRollback = String(project.get('name') || '').indexOf('QA_') === 0
  }

  const consumeKey = 'RD_CONSUME_' + careerId + '_' + projectId + '_' + seasonYear + '_R' + round
  const reserveKey = 'RD_RESERVE_' + careerId + '_' + projectId

  // Replay de parcela já consumida (vale mesmo após liberação posterior)
  const existing = $app.findRecordsByFilter('career_receipts', 'idempotency_key = {:k}', '', 1, 0, {
    k: consumeKey,
  })
  if (existing.length > 0) {
    const prev = JSON.parse(existing[0].get('payload') || '{}') || {}
    return c.json(200, {
      success: true,
      idempotent_replayed: true,
      consume_key: consumeKey,
      receipt_id: existing[0].id,
      installment: Math.floor(Number(prev.installment || 0)),
      message: 'Parcela já consumida anteriormente (payload equivalente).',
    })
  }

  // Reserva RD_V2 do projeto (localização por career_id + project_id, NUNCA por valor)
  const reserveReceipts = $app.findRecordsByFilter(
    'career_receipts',
    'idempotency_key = {:k}',
    '',
    1,
    0,
    { k: reserveKey },
  )
  if (reserveReceipts.length === 0) {
    throw new NotFoundError(
      'Reserva RD_V2 não encontrada para o projeto (chave ' + reserveKey + ').',
    )
  }
  const reservePayload = JSON.parse(reserveReceipts[0].get('payload') || '{}') || {}
  const totalAmount = Math.floor(Number(reservePayload.amount || 0))
  const totalRounds = Math.max(1, Math.floor(Number(project.get('duration_rounds') || 1)))

  // Reserva já liberada (cancelamento): nenhum consumo adicional é permitido
  const releaseReceipts = $app.findRecordsByFilter(
    'career_receipts',
    'idempotency_key = {:k}',
    '',
    1,
    0,
    { k: 'RD_RELEASE_' + careerId + '_' + projectId },
  )
  if (releaseReceipts.length > 0) {
    throw new BadRequestError(
      'Reserva do projeto já foi liberada (cancelamento); consumo não é permitido.',
    )
  }

  // Parcelas anteriores: consumo é estritamente em ordem (R1, R2, ...)
  const priorConsumes = $app.findRecordsByFilter(
    'career_receipts',
    'career_id = {:cid} && action_type = {:at}',
    '-created',
    500,
    0,
    { cid: careerId, at: 'FINANCE_CONSUME' },
  )
  let maxConsumedRound = 0
  for (const r of priorConsumes) {
    const pl = JSON.parse(r.get('payload') || '{}') || {}
    if (pl.source === 'RD_V2' && pl.projectId === projectId) {
      const pr = Math.floor(Number(pl.round || 0))
      if (pr > maxConsumedRound) maxConsumedRound = pr
    }
  }
  if (round > totalRounds) {
    throw new BadRequestError(
      'Parcela R' + round + ' excede os GPs previstos (' + totalRounds + ').',
    )
  }
  if (round !== maxConsumedRound + 1) {
    throw new BadRequestError(
      'Consumo fora de ordem: esperado R' + (maxConsumedRound + 1) + ', recebido R' + round + '.',
    )
  }

  // Parcela proporcional: base inteira; a ÚLTIMA parcela absorve o arredondamento
  const base = Math.floor(totalAmount / totalRounds)
  const installment = round === totalRounds ? totalAmount - base * (totalRounds - 1) : base

  let result = null
  $app.runInTransaction(function (txApp) {
    const st = loadState(txApp, careerId)
    const cash = Number(st.get('cash_balance') || 0)
    const capSpent = Number(st.get('cost_cap_spent') || 0)
    const capBudget = Number(st.get('cost_cap_budget') || 135000000)
    const resCash = Number(st.get('reserved_cash') || 0)
    const resCap = Number(st.get('reserved_cost_cap') || 0)
    if (installment > 0 && cash - resCash < installment) {
      throw new BadRequestError(
        'Rejeição INV-05: Saldo em caixa insuficiente para a parcela (após reservas).',
      )
    }
    if (installment > 0 && capBudget - (capSpent + resCap) < installment) {
      throw new BadRequestError(
        'Rejeição INV-04: Teto regulamentar anual insuficiente para a parcela.',
      )
    }
    st.set('cash_balance', cash - installment)
    st.set('cost_cap_spent', capSpent + installment)
    st.set('reserved_cash', Math.max(0, resCash - installment))
    st.set('reserved_cost_cap', Math.max(0, resCap - installment))
    txApp.save(st)

    const proj = txApp.findRecordById('rd_projects', projectId)
    proj.set('spent_cash', Number(proj.get('spent_cash') || 0) + installment)
    proj.set('spend_cap_used', Number(proj.get('spend_cap_used') || 0) + installment)
    txApp.save(proj)

    const rc = txApp.findCollectionByNameOrId('career_receipts')
    const rec = new Record(rc)
    rec.set('career_id', careerId)
    rec.set('user_id', userId)
    rec.set('action_type', 'FINANCE_CONSUME')
    rec.set('idempotency_key', consumeKey)
    rec.set('status', 'EXECUTED')
    rec.set('payload', {
      source: 'RD_V2',
      careerId: careerId,
      projectId: projectId,
      round: round,
      seasonYear: seasonYear,
      installment: installment,
      totalAmount: totalAmount,
      totalRounds: totalRounds,
      executedAt: new Date().toISOString(),
    })
    txApp.save(rec)

    if (qaForceRollback) {
      throw new BadRequestError(
        'QA_FORCED_ROLLBACK: falha provocada após as gravações — nenhuma alteração deve permanecer.',
      )
    }
    result = { installment: installment, state: st }
  })

  return c.json(200, {
    success: true,
    idempotent_replayed: false,
    consume_key: consumeKey,
    installment: installment,
    state: result.state,
    message:
      'Parcela R' +
      round +
      ' consumida ($' +
      (installment / 1000000).toFixed(2) +
      'M): caixa debitado, teto consumido, reserva reduzida, projeto atualizado e recibo único.',
  })
})

// ============================================================
// (c) LIBERAÇÃO DE SALDO NÃO CONSUMIDO — POST /backend/v1/rd/finance/release
// ============================================================
routerAdd('POST', '/backend/v1/rd/finance/release', (c) => {
  function loadState(app, cid) {
    const states = app.findRecordsByFilter('career_state', 'career_id = {:cid}', '', 1, 0, {
      cid: cid,
    })
    if (states.length === 0) {
      throw new NotFoundError('Estado da carreira (career_state) não encontrado.')
    }
    return states[0]
  }

  const authRecord = c.auth
  if (!authRecord) throw new UnauthorizedError('Usuário não autenticado.')
  const userId = authRecord.id
  const body = c.requestInfo().body || {}
  const careerId = String(body.career_id || '')
  const projectId = String(body.project_id || '')
  if (!careerId || !projectId) {
    throw new BadRequestError('career_id e project_id são obrigatórios.')
  }

  const career = $app.findRecordById('careers', careerId)
  if (!career || career.get('user_id') !== userId) {
    throw new ForbiddenError('Acesso não autorizado a esta carreira.')
  }
  const project = $app.findRecordById('rd_projects', projectId)
  if (!project || project.get('career_id') !== careerId) {
    throw new NotFoundError('Projeto de P&D não encontrado nesta carreira.')
  }

  const releaseKey = 'RD_RELEASE_' + careerId + '_' + projectId
  const reserveKey = 'RD_RESERVE_' + careerId + '_' + projectId

  // Idempotência: liberação já registrada = replay (nenhuma nova liberação)
  const existing = $app.findRecordsByFilter('career_receipts', 'idempotency_key = {:k}', '', 1, 0, {
    k: releaseKey,
  })
  if (existing.length > 0) {
    const prev = JSON.parse(existing[0].get('payload') || '{}') || {}
    return c.json(200, {
      success: true,
      idempotent_replayed: true,
      release_key: releaseKey,
      receipt_id: existing[0].id,
      released_cash: Math.floor(Number(prev.releasedCash || 0)),
      message: 'Liberação já registrada anteriormente (payload equivalente).',
    })
  }

  const reserveReceipts = $app.findRecordsByFilter(
    'career_receipts',
    'idempotency_key = {:k}',
    '',
    1,
    0,
    { k: reserveKey },
  )
  if (reserveReceipts.length === 0) {
    throw new NotFoundError(
      'Reserva RD_V2 não encontrada para o projeto (chave ' + reserveKey + ').',
    )
  }
  const reservePayload = JSON.parse(reserveReceipts[0].get('payload') || '{}') || {}
  const totalAmount = Math.floor(Number(reservePayload.amount || 0))

  // Consumido = soma das parcelas RD_V2 do projeto (por project_id, nunca por valor)
  const consumes = $app.findRecordsByFilter(
    'career_receipts',
    'career_id = {:cid} && action_type = {:at}',
    '-created',
    500,
    0,
    { cid: careerId, at: 'FINANCE_CONSUME' },
  )
  let consumedTotal = 0
  for (const r of consumes) {
    const pl = JSON.parse(r.get('payload') || '{}') || {}
    if (pl.source === 'RD_V2' && pl.projectId === projectId) {
      consumedTotal += Math.floor(Number(pl.installment || 0))
    }
  }
  const remaining = totalAmount - consumedTotal
  if (remaining <= 0) {
    throw new BadRequestError(
      'Nada a liberar: o investimento do projeto já foi 100% consumido (restituição ZERO — RD-BAL-02).',
    )
  }

  let result = null
  $app.runInTransaction(function (txApp) {
    const st = loadState(txApp, careerId)
    st.set('reserved_cash', Math.max(0, Number(st.get('reserved_cash') || 0) - remaining))
    st.set('reserved_cost_cap', Math.max(0, Number(st.get('reserved_cost_cap') || 0) - remaining))
    txApp.save(st)

    const proj = txApp.findRecordById('rd_projects', projectId)
    proj.set('released_cash', Number(proj.get('released_cash') || 0) + remaining)
    proj.set('released_cap', Number(proj.get('released_cap') || 0) + remaining)
    txApp.save(proj)

    const rc = txApp.findCollectionByNameOrId('career_receipts')
    const rec = new Record(rc)
    rec.set('career_id', careerId)
    rec.set('user_id', userId)
    rec.set('action_type', 'FINANCE_RELEASE')
    rec.set('idempotency_key', releaseKey)
    rec.set('status', 'EXECUTED')
    rec.set('payload', {
      source: 'RD_V2',
      careerId: careerId,
      projectId: projectId,
      releasedCash: remaining,
      releasedCap: remaining,
      isRevenue: false,
      consumedTotal: consumedTotal,
      totalAmount: totalAmount,
      timestamp: new Date().toISOString(),
    })
    txApp.save(rec)
    result = { released: remaining, state: st }
  })

  return c.json(200, {
    success: true,
    idempotent_replayed: false,
    release_key: releaseKey,
    released_cash: remaining,
    is_revenue: false,
    state: result.state,
    message:
      'Saldo não consumido liberado ($' +
      (remaining / 1000000).toFixed(2) +
      'M). A liberação NÃO é receita; despesa já consumida permanece.',
  })
})

// ============================================================
// (d) CONCILIAÇÃO — POST /backend/v1/rd/finance/reconcile
// Concilia caixa, teto, projeto e ledger para todas as reservas RD_V2 da carreira.
// ============================================================
routerAdd('POST', '/backend/v1/rd/finance/reconcile', (c) => {
  function loadState(app, cid) {
    const states = app.findRecordsByFilter('career_state', 'career_id = {:cid}', '', 1, 0, {
      cid: cid,
    })
    if (states.length === 0) {
      throw new NotFoundError('Estado da carreira (career_state) não encontrado.')
    }
    return states[0]
  }

  const authRecord = c.auth
  if (!authRecord) throw new UnauthorizedError('Usuário não autenticado.')
  const userId = authRecord.id
  const body = c.requestInfo().body || {}
  const careerId = String(body.career_id || '')
  if (!careerId) throw new BadRequestError('career_id é obrigatório.')

  const career = $app.findRecordById('careers', careerId)
  if (!career || career.get('user_id') !== userId) {
    throw new ForbiddenError('Acesso não autorizado a esta carreira.')
  }

  const st = loadState($app, careerId)
  const cash = Number(st.get('cash_balance') || 0)
  const capSpent = Number(st.get('cost_cap_spent') || 0)
  const capBudget = Number(st.get('cost_cap_budget') || 135000000)
  const resCash = Number(st.get('reserved_cash') || 0)
  const resCap = Number(st.get('reserved_cost_cap') || 0)

  const rdReceipts = $app.findRecordsByFilter(
    'career_receipts',
    'career_id = {:cid}',
    '-created',
    500,
    0,
    { cid: careerId },
  )
  const projects = {}
  for (const r of rdReceipts) {
    const pl = JSON.parse(r.get('payload') || '{}') || {}
    if (pl.source !== 'RD_V2') continue
    const pid = String(pl.projectId || '')
    if (!pid) continue
    if (!projects[pid]) {
      projects[pid] = {
        project_id: pid,
        reserved: 0,
        consumed: 0,
        released: 0,
        open_reserve: 0,
        receipts: 0,
      }
    }
    projects[pid].receipts += 1
    if (r.get('action_type') === 'FINANCE_RESERVE') {
      projects[pid].reserved += Math.floor(Number(pl.amount || 0))
    } else if (r.get('action_type') === 'FINANCE_CONSUME') {
      projects[pid].consumed += Math.floor(Number(pl.installment || 0))
    } else if (r.get('action_type') === 'FINANCE_RELEASE') {
      projects[pid].released += Math.floor(Number(pl.releasedCash || 0))
    }
  }

  let expectedReserved = 0
  let projectsConsistent = true
  const projectRows = []
  for (const pid of Object.keys(projects)) {
    const p = projects[pid]
    p.open_reserve = p.reserved - p.consumed - p.released
    expectedReserved += p.open_reserve
    let spentMatches = null
    try {
      const proj = $app.findRecordById('rd_projects', pid)
      spentMatches =
        Number(proj.get('spent_cash') || 0) === p.consumed &&
        Number(proj.get('spend_cap_used') || 0) === p.consumed &&
        Number(proj.get('released_cash') || 0) === p.released
    } catch (_) {
      spentMatches = false
    }
    if (!spentMatches) projectsConsistent = false
    p.project_ledger_consistent = spentMatches
    projectRows.push(p)
  }

  const reconciled =
    expectedReserved === resCash &&
    projectsConsistent &&
    cash >= 0 &&
    capSpent <= capBudget &&
    capSpent + resCap <= capBudget

  return c.json(200, {
    success: true,
    reconciled: reconciled,
    career: {
      career_id: careerId,
      cash_balance: cash,
      cost_cap_spent: capSpent,
      cost_cap_budget: capBudget,
      reserved_cash: resCash,
      reserved_cost_cap: resCap,
      reserved_expected_from_ledger: expectedReserved,
      inv04_cap_ok: capSpent + resCap <= capBudget,
      inv05_cash_ok: cash >= 0,
    },
    projects: projectRows,
  })
})
