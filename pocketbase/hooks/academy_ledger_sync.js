// pocketbase/hooks/academy_ledger_sync.js
// APEX GP MANAGER 2.0 — ACADEMY-LEDGER-SYNC-01
//
// Endpoint server-side de reconciliação entre `academy_contracts` (coleção canônica)
// e `contracts_ledger.academyDrivers` (campo JSON de ~1 MB em career_state).
//
// BUG corrigido: o fluxo de liberação/promoção podia atualizar academy_contracts mas
// deixar a entrada correspondente em academyDrivers com status ACTIVE — a piloto
// continuava aparecendo em "Minha Academia" (que lê o ledger).
//
// Regras:
// - A decisão usa APENAS o status do contrato canônico (ACTIVE = vínculo vigente);
//   todo estado diferente (RELEASED, PROMOTED, EXPIRED, TERMINATED...) libera a vaga.
// - A entrada do ledger NUNCA é apagada: histórico (trainingHistory, superlicencePoints,
//   snapshots) é preservado; apenas status/metadados de encerramento são gravados.
// - O ledger é regravado por atualização PONTUAL via SQLite json_set() (padrão da
//   migração 0065), nunca pelo registro inteiro — respeita o limite de 1 MB.
// - Idempotência estrita: recibo ACADEMY_LEDGER_SYNC_ com chave derivada do conteúdo
//   (hash dos driverIds+status processados). Reexecutar não altera nada e devolve
//   already_applied = true.
// - Não toca em driver_contracts, mercado de pilotos ou season_events.

routerAdd('POST', '/backend/v1/academy/reconcile', (c) => {
  const authRecord = c.auth
  if (!authRecord) {
    throw new UnauthorizedError('Usuário não autenticado.')
  }

  const body = c.requestInfo().body || {}
  const careerId = String(body.career_id || '').trim()
  const teamId = String(body.team_id || '').trim()

  if (!careerId) {
    throw new BadRequestError('career_id é obrigatório.')
  }

  // 0. Autorização: a carreira precisa pertencer ao usuário autenticado
  let career = null
  try {
    career = $app.findRecordById('careers', careerId)
  } catch (_) {
    throw new BadRequestError('Carreira não encontrada: ' + careerId)
  }
  const careerUserId = career.getString('user_id') || career.get('user_id')
  if (careerUserId !== authRecord.id) {
    throw new ForbiddenError('Acesso não autorizado a esta carreira.')
  }

  // 1. Carregar contratos canônicos da carreira (coleção academy_contracts)
  //    Apenas o status vigente mais recente por (driver, team) decide o vínculo.
  let contracts = []
  try {
    const baseFilter = teamId
      ? 'career_id = {:careerId} && team_id = {:teamId}'
      : 'career_id = {:careerId}'
    const bindParams = teamId ? { careerId: careerId, teamId: teamId } : { careerId: careerId }
    contracts = $app.findRecordsByFilter(
      'academy_contracts',
      baseFilter,
      '-created',
      500,
      0,
      bindParams,
    )
  } catch (cErr) {
    console.log('[ACADEMY-LEDGER-SYNC] Aviso ao buscar academy_contracts: ' + String(cErr))
    contracts = []
  }

  // 2. Status vigente por driverId (contrato mais recente vence; ACTIVE sempre vence
  //    sobre encerramentos antigos do mesmo piloto — recontratação é legítima).
  const canonicalStatusByDriver = {}
  for (let i = 0; i < contracts.length; i++) {
    const ct = contracts[i]
    const driverId = ct.getString('driver_id')
    const status = ct.getString('status')
    if (!driverId) continue
    const prev = canonicalStatusByDriver[driverId]
    if (!prev) {
      canonicalStatusByDriver[driverId] = status
    } else if (status === 'ACTIVE') {
      canonicalStatusByDriver[driverId] = 'ACTIVE'
    }
  }

  // 3. Carregar career_state e o ledger atual via raw SQL (registro tem ~1 MB)
  const stateQueryModel = new DynamicModel({
    id: '',
    user_id: '',
    contracts_ledger: '',
  })
  try {
    $app
      .db()
      .newQuery(
        'SELECT id, user_id, contracts_ledger FROM career_state WHERE career_id = {:cid} LIMIT 1',
      )
      .bind({ cid: careerId })
      .one(stateQueryModel)
  } catch (err) {
    throw new NotFoundError('Estado da carreira (career_state) não encontrado.')
  }

  if (!stateQueryModel.id) {
    throw new NotFoundError('Estado da carreira (career_state) sem id.')
  }

  let ledger = {}
  try {
    ledger = JSON.parse(stateQueryModel.contracts_ledger || '{}') || {}
  } catch (parseErr) {
    throw new BadRequestError('contracts_ledger corrompido (JSON inválido) na career_state.')
  }

  const preAcademyDrivers = Array.isArray(ledger.academyDrivers) ? ledger.academyDrivers : []

  // 4. Reconciliação: entrada ACTIVE (ou sem status) cujo contrato canônico não está
  //    ACTIVE passa a RELEASED, preservando todo o resto do histórico.
  const nowIso = new Date().toISOString()
  let changedCount = 0
  const changedDrivers = []

  const postAcademyDrivers = preAcademyDrivers.map((item) => {
    if (!item || typeof item !== 'object') return item
    const dId = item.driverId || item.id
    if (!dId) return item

    const canonicalStatus = canonicalStatusByDriver[dId]

    // Sem contrato canônico registrado para este driver: nada a fazer nesta
    // reconciliação (vínculos legados anteriores à coleção ficam intactos).
    if (canonicalStatus === undefined) return item
    if (canonicalStatus === 'ACTIVE') {
      // Reconciliação também reativa: se o contrato é ACTIVE e a entrada ficou
      // RELEASED/PROMOTED por dessincronismo, restaura ACTIVE.
      if (item.status === 'ACTIVE' || item.status === undefined) return item
      changedCount++
      changedDrivers.push({ driverId: dId, from: item.status, to: 'ACTIVE' })
      return { ...item, status: 'ACTIVE', restoredAt: nowIso, syncSource: 'ACADEMY_LEDGER_SYNC_01' }
    }

    if (item.status === canonicalStatus) return item
    if (item.status !== 'ACTIVE' && item.status !== undefined) return item

    changedCount++
    changedDrivers.push({ driverId: dId, from: item.status || 'ACTIVE', to: canonicalStatus })
    return {
      ...item,
      status: canonicalStatus,
      syncedAt: nowIso,
      syncSource: 'ACADEMY_LEDGER_SYNC_01',
      ...(canonicalStatus === 'RELEASED'
        ? { releasedAt: nowIso, releaseReason: 'ACADEMY_LEDGER_SYNC_01' }
        : {}),
    }
  })

  // 5. Chave idempotente derivada do CONTEÚDO processado: se nada mudou, a chave é
  //    igual à da última execução e a reexecução devolve already_applied sem gravar.
  const contentSignature = changedDrivers
    .map((d) => d.driverId + ':' + d.from + '>' + d.to)
    .sort()
    .join('|')
  const receiptKey =
    'ACADEMY_LEDGER_SYNC_01_' +
    careerId +
    '_' +
    (contentSignature ? $security.sha256(contentSignature).slice(0, 16) : 'NOOP')

  if (changedCount === 0) {
    // Nada a reconciliar: grava recibo NOOP apenas na primeira execução
    let alreadyApplied = false
    try {
      const existing = $app.findFirstRecordByFilter('career_receipts', 'idempotency_key = {:key}', {
        key: receiptKey,
      })
      if (existing) alreadyApplied = true
    } catch (_) {}

    if (!alreadyApplied) {
      try {
        const receiptsCol = $app.findCollectionByNameOrId('career_receipts')
        const receipt = new Record(receiptsCol)
        receipt.set('career_id', careerId)
        receipt.set('user_id', authRecord.id)
        receipt.set('action_type', 'ACADEMY_LEDGER_SYNC')
        receipt.set('idempotency_key', receiptKey)
        receipt.set('status', 'EXECUTED')
        receipt.set('payload', {
          careerId,
          teamId: teamId || null,
          changedCount: 0,
          activeInLedger: postAcademyDrivers.filter(
            (d) => d && (d.status === 'ACTIVE' || d.status === undefined),
          ).length,
          executedAt: nowIso,
        })
        $app.save(receipt)
      } catch (rErr) {
        console.log('[ACADEMY-LEDGER-SYNC] Recibo NOOP não gravado: ' + String(rErr))
      }
    }

    return c.json(200, {
      success: true,
      already_applied: alreadyApplied,
      changed_count: 0,
      active_in_ledger: postAcademyDrivers.filter(
        (d) => d && (d.status === 'ACTIVE' || d.status === undefined),
      ).length,
      idempotency_key: receiptKey,
      message: 'Ledger da Academy já consistente com academy_contracts.',
    })
  }

  // 6. Idempotência prévia: mesmo conjunto de mudanças já aplicado anteriormente?
  try {
    const existing = $app.findFirstRecordByFilter('career_receipts', 'idempotency_key = {:key}', {
      key: receiptKey,
    })
    if (existing) {
      return c.json(200, {
        success: true,
        already_applied: true,
        changed_count: 0,
        idempotency_key: receiptKey,
        message: 'Reconciliação idêntica já aplicada anteriormente (idempotência preservada).',
      })
    }
  } catch (_) {}

  // 7. Gravação PONTUAL: json_set apenas em $.academyDrivers (padrão migração 0065,
  //    evita regravar o JSON de ~1 MB inteiro e o erro de limite de tamanho).
  const updatedAcademyDriversJson = JSON.stringify(postAcademyDrivers)
  $app
    .db()
    .newQuery(
      "UPDATE career_state SET contracts_ledger = json_set(contracts_ledger, '$.academyDrivers', json({:academyDrivers})), updated = datetime('now') WHERE id = {:stateId}",
    )
    .bind({
      academyDrivers: updatedAcademyDriversJson,
      stateId: stateQueryModel.id,
    })
    .execute()

  // 8. Recibo idempotente com snapshot das mudanças
  try {
    const receiptsCol = $app.findCollectionByNameOrId('career_receipts')
    const receipt = new Record(receiptsCol)
    receipt.set('career_id', careerId)
    receipt.set('user_id', authRecord.id)
    receipt.set('action_type', 'ACADEMY_LEDGER_SYNC')
    receipt.set('idempotency_key', receiptKey)
    receipt.set('status', 'EXECUTED')
    receipt.set('payload', {
      careerId,
      teamId: teamId || null,
      changedCount,
      changedDrivers,
      activeBefore: preAcademyDrivers.filter(
        (d) => d && (d.status === 'ACTIVE' || d.status === undefined),
      ).length,
      activeAfter: postAcademyDrivers.filter(
        (d) => d && (d.status === 'ACTIVE' || d.status === undefined),
      ).length,
      executedAt: nowIso,
    })
    $app.save(receipt)
  } catch (rErr) {
    // Recibo é auditoria: falha não desfaz a reconciliação já gravada
    console.log('[ACADEMY-LEDGER-SYNC] Recibo não gravado: ' + String(rErr))
  }

  return c.json(200, {
    success: true,
    already_applied: false,
    changed_count: changedCount,
    changed_drivers: changedDrivers,
    active_in_ledger: postAcademyDrivers.filter(
      (d) => d && (d.status === 'ACTIVE' || d.status === undefined),
    ).length,
    idempotency_key: receiptKey,
    message: 'Reconciliação aplicada: ' + changedCount + ' entrada(s) sincronizada(s).',
  })
})
