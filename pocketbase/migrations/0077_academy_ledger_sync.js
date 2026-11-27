/// <reference path="../pb_data/types.d.ts" />
/**
 * Migração 0077: ACADEMY-LEDGER-SYNC-01 — Reconciliação pontual do ledger da Academia
 * (carreira ativa dz6x70tw5ce3vbr).
 *
 * Causa-raiz (bug corrigido): a liberação (dispensa institucional, rodada 1 de 2027)
 * atualizou academy_contracts.status = RELEASED para pil_0027 (Rafaela Ferreira), mas a
 * entrada correspondente em contracts_ledger.academyDrivers continuou ACTIVE — e a
 * listagem "Minha Academia" lê o ledger.
 *
 * Regras:
 * - Decide APENAS pelo status do contrato canônico: todo estado != ACTIVE libera a
 *   entrada do ledger; ACTIVE restaura/conserva a entrada.
 * - NUNCA apaga a entrada: histórico (trainingHistory, superlicencePoints etc.) preservado.
 * - Atualização PONTUAL via SQLite json_set() (padrão 0065) — evita o limite de 1 MB
 *   do campo contracts_ledger.
 * - Recibo idempotente ACADEMY_LEDGER_SYNC_01_<careerId>; reexecutar é no-op.
 * - Não toca em driver_contracts, mercado de pilotos ou season_events (Jeddah intacta).
 */

migrate(
  (app) => {
    const careerId = 'dz6x70tw5ce3vbr'
    const receiptKey = 'ACADEMY_LEDGER_SYNC_01_' + careerId

    // 1. Idempotência estrita
    try {
      const existing = app.findFirstRecordByFilter(
        'career_receipts',
        'idempotency_key = "' + receiptKey + '"',
      )
      if (existing) {
        console.log('[0077] Recibo ' + receiptKey + ' já existe. Migração já aplicada, pulando.')
        return
      }
    } catch (_) {}

    // 2. Status canônico vigente por piloto (coleção academy_contracts)
    let contracts = []
    try {
      contracts = app.findRecordsByFilter(
        'academy_contracts',
        'career_id = "' + careerId + '"',
        '-created',
        500,
        0,
      )
    } catch (cErr) {
      console.log('[0077] Aviso ao buscar academy_contracts:', cErr)
    }

    const canonicalStatusByDriver = {}
    for (let i = 0; i < contracts.length; i++) {
      const dId = contracts[i].getString('driver_id')
      const status = contracts[i].getString('status')
      if (!dId) continue
      if (!canonicalStatusByDriver[dId]) {
        canonicalStatusByDriver[dId] = status
      } else if (status === 'ACTIVE') {
        canonicalStatusByDriver[dId] = 'ACTIVE'
      }
    }

    // 3. Ler ledger via raw SQL (registro grande)
    const stateQueryModel = new DynamicModel({ id: '', user_id: '', contracts_ledger: '' })
    try {
      app
        .db()
        .newQuery(
          'SELECT id, user_id, contracts_ledger FROM career_state WHERE career_id = {:careerId} LIMIT 1',
        )
        .bind({ careerId: careerId })
        .one(stateQueryModel)
    } catch (err) {
      console.log('[0077] career_state não encontrado para ' + careerId + ':', err)
      return
    }
    if (!stateQueryModel.id) {
      console.log('[0077] career_state sem id para ' + careerId + '. Abortando.')
      return
    }

    let rawLedger = {}
    try {
      rawLedger = JSON.parse(stateQueryModel.contracts_ledger || '{}') || {}
    } catch (e) {
      console.log('[0077] Erro ao parsear contracts_ledger:', e)
      return
    }

    const preAcademyDrivers = Array.isArray(rawLedger.academyDrivers)
      ? rawLedger.academyDrivers
      : []
    const nowIso = new Date().toISOString()

    let changedCount = 0
    const changedDrivers = []

    const postAcademyDrivers = preAcademyDrivers.map((item) => {
      if (!item || typeof item !== 'object') return item
      const dId = item.driverId || item.id
      if (!dId) return item

      const canonicalStatus = canonicalStatusByDriver[dId]
      if (canonicalStatus === undefined) return item

      if (canonicalStatus === 'ACTIVE') {
        if (item.status === 'ACTIVE' || item.status === undefined) return item
        changedCount++
        changedDrivers.push({ driverId: dId, from: item.status, to: 'ACTIVE' })
        return { ...item, status: 'ACTIVE', restoredAt: nowIso }
      }

      if (item.status === canonicalStatus) return item
      if (item.status !== 'ACTIVE' && item.status !== undefined) return item

      changedCount++
      changedDrivers.push({ driverId: dId, from: item.status || 'ACTIVE', to: canonicalStatus })
      return {
        ...item,
        status: canonicalStatus,
        syncedAt: nowIso,
        ...(canonicalStatus === 'RELEASED'
          ? { releasedAt: nowIso, releaseReason: 'ACADEMY_LEDGER_SYNC_01' }
          : {}),
      }
    })

    if (changedCount > 0) {
      const updatedAcademyDriversJson = JSON.stringify(postAcademyDrivers)
      app
        .db()
        .newQuery(
          "UPDATE career_state SET contracts_ledger = json_set(contracts_ledger, '$.academyDrivers', json({:academyDrivers})), updated = datetime('now') WHERE id = {:stateId}",
        )
        .bind({
          academyDrivers: updatedAcademyDriversJson,
          stateId: stateQueryModel.id,
        })
        .execute()
    }

    const preActiveCount = preAcademyDrivers.filter(
      (d) => d && (d.status === 'ACTIVE' || d.status === undefined),
    ).length
    const postActiveCount = postAcademyDrivers.filter(
      (d) => d && (d.status === 'ACTIVE' || d.status === undefined),
    ).length

    // 4. Recibo idempotente (gravado mesmo sem mudanças: marca a migração como aplicada)
    const receiptCol = app.findCollectionByNameOrId('career_receipts')
    const receiptRec = new Record(receiptCol)
    receiptRec.set('career_id', careerId)
    receiptRec.set('user_id', stateQueryModel.user_id || 'system')
    receiptRec.set('action_type', 'ACADEMY_LEDGER_SYNC')
    receiptRec.set('idempotency_key', receiptKey)
    receiptRec.set('status', 'EXECUTED')
    receiptRec.set('payload', {
      careerId: careerId,
      action: 'ACADEMY_LEDGER_SYNC_01',
      executedAt: nowIso,
      changedCount: changedCount,
      changedDrivers: changedDrivers,
      preActiveCount: preActiveCount,
      postActiveCount: postActiveCount,
      preservedDrivers: postAcademyDrivers
        .filter((d) => d && (d.status === 'ACTIVE' || d.status === undefined))
        .map((d) => ({ id: d.driverId || d.id, status: d.status })),
    })
    app.save(receiptRec)

    console.log(
      '[0077] ACADEMY-LEDGER-SYNC-01 concluído. Entradas ativas no ledger: ' +
        preActiveCount +
        ' -> ' +
        postActiveCount +
        '. Recibo: ' +
        receiptKey,
    )
  },
  (app) => {
    const receiptKey = 'ACADEMY_LEDGER_SYNC_01_dz6x70tw5ce3vbr'
    try {
      const receipts = app.findRecordsByFilter(
        'career_receipts',
        'idempotency_key = "' + receiptKey + '"',
        '',
        1,
        0,
      )
      if (receipts && receipts.length > 0) {
        app.delete(receipts[0])
      }
    } catch (_) {}
  },
)
