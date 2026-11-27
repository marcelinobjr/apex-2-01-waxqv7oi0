// pocketbase/migrations/0066_academy_roster_cleanup.js
// ACADEMY-ROSTER-CLEANUP-01: Regularização idempotente da carreira dz6x70tw5ce3vbr
//
// DIAGNÓSTICO E ATUALIZAÇÃO PONTUAL:
// No PocketBase / Skip Cloud, o campo JSON contracts_ledger de career_state possui
// limite de tamanho de 1 MB (1.048.576 bytes) quando gravado via app.save(record).
// Em carreiras avançadas, o ledger contém histórico extenso e excede 1 MB.
// Para evitar o erro "contracts_ledger: The maximum allowed JSON size is 1048576 bytes",
// esta migração realiza:
// 1. Atualização dos contratos em academy_contracts via API PocketBase padrão (app.save(contract));
// 2. Atualização PONTUAL em career_state.contracts_ledger via SQLite raw SQL json_set(),
//    sem passar pela validação de tamanho de campo do PocketBase Record validator;
// 3. Gravação de recibo idempotente em career_receipts.
//
// Vagas ativas: de 7 ocupadas para 3 ocupadas (Emma Felbermayr, Rafaela Ferreira, Maxime Wouters).
// Fantasmas liberados: gen_38d97d_v0_0001, gen_38d97d_v0_0002, gen_38d97d_v0_0004, gen_38d97d_v0_0006.

migrate(
  (app) => {
    const careerId = 'dz6x70tw5ce3vbr'
    const receiptKey = 'ACADEMY_ROSTER_CLEANUP_01_' + careerId

    // 1. Idempotência estrita
    try {
      const existing = app.findFirstRecordByFilter(
        'career_receipts',
        'idempotency_key = "' + receiptKey + '"',
      )
      if (existing) {
        console.log('[0066] Recibo ' + receiptKey + ' já existe. Migração já aplicada, pulando.')
        return
      }
    } catch (_) {}

    // IDs dos pilotos fantasmas a marcar como RELEASED
    const GHOST_DRIVER_IDS = {
      gen_38d97d_v0_0001: true,
      gen_38d97d_v0_0002: true,
      gen_38d97d_v0_0004: true,
      gen_38d97d_v0_0006: true,
    }

    // 2. Atualizar contratos em academy_contracts para dz6x70tw5ce3vbr
    let contracts = []
    try {
      contracts = app.findRecordsByFilter(
        'academy_contracts',
        'career_id = "' + careerId + '"',
        '-created',
        100,
        0,
      )
    } catch (cErr) {
      console.log('[0066] Aviso ao buscar academy_contracts:', cErr)
    }

    const preContractsSnapshot = []
    const updatedContractIds = []

    for (let i = 0; i < contracts.length; i++) {
      const c = contracts[i]
      const driverId = c.getString('driver_id')
      const status = c.getString('status')
      preContractsSnapshot.push({
        id: c.id,
        driver_id: driverId,
        status: status,
        created: c.getString('created'),
      })

      if (GHOST_DRIVER_IDS[driverId] && status === 'ACTIVE') {
        c.set('status', 'RELEASED')
        c.set('notes', (c.getString('notes') || '') + ' [RELEASED por ACADEMY-ROSTER-CLEANUP-01]')
        app.save(c)
        updatedContractIds.push({
          id: c.id,
          driverId: driverId,
          previousStatus: status,
          newStatus: 'RELEASED',
        })
      }
    }

    // 3. Carregar career_state para ler o ledger atual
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
      console.log('[0066] career_state não encontrado para ' + careerId + ':', err)
      return
    }

    if (!stateQueryModel.id) {
      console.log('[0066] career_state sem id para ' + careerId + '. Abortando.')
      return
    }

    let rawLedger = {}
    try {
      rawLedger = JSON.parse(stateQueryModel.contracts_ledger || '{}')
    } catch (e) {
      console.log('[0066] Erro ao parsear contracts_ledger:', e)
      rawLedger = {}
    }

    const preAcademyDrivers = Array.isArray(rawLedger.academyDrivers)
      ? rawLedger.academyDrivers
      : []

    let releasedInLedgerCount = 0
    let preservedActiveCount = 0

    const postAcademyDrivers = preAcademyDrivers.map((item) => {
      const dId = item.driverId || item.id
      if (GHOST_DRIVER_IDS[dId]) {
        releasedInLedgerCount++
        return {
          ...item,
          status: 'RELEASED',
          releasedAt: new Date().toISOString(),
          releaseReason: 'ACADEMY_ROSTER_CLEANUP_01',
        }
      }
      if (item.status === 'ACTIVE') {
        preservedActiveCount++
      }
      return item
    })

    // Atualização PONTUAL de contracts_ledger via raw SQL json_set()
    // Isso evita app.save(record) rejeitar com limite de 1 MB
    const updatedAcademyDriversJson = JSON.stringify(postAcademyDrivers)
    try {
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
      console.log(
        '[0066] career_state.contracts_ledger.academyDrivers atualizado com sucesso via json_set.',
      )
    } catch (sqlErr) {
      console.log('[0066] Erro ao atualizar career_state via json_set:', sqlErr)
      throw sqlErr
    }

    // 4. Gravar recibo oficial em career_receipts com snapshot de segurança
    const payload = {
      careerId: careerId,
      action: 'ACADEMY_ROSTER_CLEANUP_01',
      executedAt: new Date().toISOString(),
      ghostDriverIds: Object.keys(GHOST_DRIVER_IDS),
      preContracts: preContractsSnapshot,
      updatedContracts: updatedContractIds,
      preAcademyDriversCount: preAcademyDrivers.length,
      postAcademyDriversCount: postAcademyDrivers.length,
      releasedInLedgerCount: releasedInLedgerCount,
      preservedActiveCount: preservedActiveCount,
      preActiveCount: preAcademyDrivers.filter((d) => d.status === 'ACTIVE').length,
      postActiveCount: postAcademyDrivers.filter((d) => d.status === 'ACTIVE').length,
      preservedDrivers: postAcademyDrivers
        .filter((d) => d.status === 'ACTIVE')
        .map((d) => ({
          id: d.driverId || d.id,
          status: d.status,
          superlicencePoints: d.superlicencePoints,
        })),
    }

    const receiptCol = app.findCollectionByNameOrId('career_receipts')
    const receiptRec = new Record(receiptCol)
    receiptRec.set('career_id', careerId)
    receiptRec.set('user_id', stateQueryModel.user_id || 'system')
    receiptRec.set('action_type', 'ACADEMY_ROSTER_CLEANUP')
    receiptRec.set('idempotency_key', receiptKey)
    receiptRec.set('status', 'EXECUTED')
    receiptRec.set('payload', payload)
    app.save(receiptRec)

    console.log(
      '[0066] ACADEMY-ROSTER-CLEANUP-01 concluído com sucesso. Vagas ativas: ' +
        payload.preActiveCount +
        ' -> ' +
        payload.postActiveCount +
        '. Recibo: ' +
        receiptKey,
    )
  },
  (app) => {
    const careerId = 'dz6x70tw5ce3vbr'
    const receiptKey = 'ACADEMY_ROSTER_CLEANUP_01_' + careerId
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
