/// <reference path="../pb_data/types.d.ts" />
/**
 * Migração 0085: LEDGER-BYTES-REPAIR-01
 *
 * PROBLEMA (medido, não suposto):
 * `career_state.contracts_ledger` da carreira dz6x70tw5ce3vbr estava gravado como um
 * OBJETO com 37.921 chaves numéricas sequenciais ("0".."37920") cujos valores são bytes
 * (32..196). Decodificando byte a byte, a sequência forma um JSON VÁLIDO e completo:
 *
 *   {"academyDrivers":[...],"aiWallets":{...},"driver1":{...},"driver2":{...},
 *    "engineSupplier":{...},"feederState":{...},"generatedRookies":[...],
 *    "homologatedMileageLedger":[...],"initialRookieV0Batch":{...},"reserveDriver":{...}}
 *
 * Ou seja: os dados NÃO foram perdidos — o campo foi serializado como array de bytes em
 * vez de JSON. Efeito visível: `driver1`/`driver2`/`reserveDriver` "desapareceram" para
 * qualquer leitura por chave (o app cai em fallback) e o campo passou de 1,87 MB para
 * 626 KB de lixo.
 *
 * Assinatura exata: TODAS as chaves são inteiros contíguos 0..N-1 e TODOS os valores são
 * inteiros 0..255. Nenhum ledger legítimo tem essa forma (as chaves reais são nomes como
 * driver1, aiWallets, feederState). Por isso o reparo é seguro e determinístico.
 *
 * O QUE ESTA MIGRAÇÃO FAZ:
 *  1. Detecta a assinatura (chaves numéricas contíguas + valores 0..255 por 100%).
 *  2. Reconstrói a string, parseia o JSON e valida que o resultado tem as chaves
 *     canônicas esperadas (driver1, driver2, aiWallets, etc.). Se não validar, ABORTA
 *     sem gravar nada.
 *  3. Grava o objeto recuperado — por json_set pontual, não regravando o registro.
 *  4. Grava recibo idempotente LEDGER_BYTES_REPAIR_<careerId> com o diagnóstico.
 *
 * O QUE NÃO FAZ: não apaga nenhum piloto, contrato, salário ou histórico; não toca em
 * driver_contracts, season_events, standings ou resultados. `down` só remove o recibo.
 */

migrate(
  (app) => {
    const careerId = 'dz6x70tw5ce3vbr'
    const receiptKey = 'LEDGER_BYTES_REPAIR_01_' + careerId

    // 1. Idempotência
    try {
      const existing = app.findFirstRecordByFilter(
        'career_receipts',
        'idempotency_key = "' + receiptKey + '"',
      )
      if (existing) {
        console.log('[0085] Recibo já existe. Reparo já aplicado, pulando.')
        return
      }
    } catch (_) {}

    // 2. Ler o campo cru via SQL (o registro é grande)
    const model = new DynamicModel({ id: '', user_id: '', contracts_ledger: '' })
    try {
      app
        .db()
        .newQuery(
          'SELECT id, user_id, contracts_ledger FROM career_state WHERE career_id = {:careerId} LIMIT 1',
        )
        .bind({ careerId: careerId })
        .one(model)
    } catch (err) {
      console.log('[0085] career_state não encontrado: ' + String(err))
      return
    }
    if (!model.id) {
      console.log('[0085] career_state sem id. Abortando.')
      return
    }

    // 3. Parse do valor atual
    let atual = null
    try {
      atual = JSON.parse(model.contracts_ledger || '{}')
    } catch (e) {
      console.log('[0085] contracts_ledger não é JSON: ' + String(e))
      return
    }
    if (!atual || typeof atual !== 'object') {
      console.log('[0085] contracts_ledger não é objeto. Nada a fazer.')
      return
    }

    const chaves = Object.keys(atual)
    const total = chaves.length

    // 4. Já está saudável? (tem chaves canônicas)
    const canon = ['driver1', 'driver2', 'aiWallets', 'feederState', 'academyDrivers']
    let canonicasPresentes = 0
    for (let i = 0; i < canon.length; i++) {
      if (chaves.indexOf(canon[i]) >= 0) canonicasPresentes++
    }
    if (canonicasPresentes >= 3) {
      console.log(
        '[0085] Ledger já saudável (' + canonicasPresentes + ' chaves canônicas). Nada a fazer.',
      )
      return
    }

    // 5. Verificar a assinatura de byte array
    //    a) nenhuma chave canônica
    //    b) todas as chaves são inteiros (via teste de regex de dígitos)
    //    c) todas as chaves formam 0..N-1
    //    d) todos os valores são inteiros 0..255
    let todasNumericas = true
    for (let i = 0; i < total; i++) {
      if (!/^[0-9]+$/.test(chaves[i])) {
        todasNumericas = false
        break
      }
    }
    if (!todasNumericas) {
      console.log(
        '[0085] Chaves não numéricas — não é o padrão de byte array. Abortando sem tocar.',
      )
      return
    }
    let contiguo = true
    for (let i = 0; i < total; i++) {
      if (String(i) in atual === false) {
        contiguo = false
        break
      }
    }
    if (!contiguo) {
      console.log('[0085] Chaves numéricas não contíguas 0..N-1. Abortando sem tocar.')
      return
    }
    let todosBytes = true
    for (let i = 0; i < total; i++) {
      const v = atual[String(i)]
      if (typeof v !== 'number' || v < 0 || v > 255 || Math.floor(v) !== v) {
        todosBytes = false
        break
      }
    }
    if (!todosBytes) {
      console.log('[0085] Valores não são bytes 0..255. Abortando sem tocar.')
      return
    }

    // 6. Reconstruir a string e parsear
    let texto = ''
    for (let i = 0; i < total; i++) {
      texto += String.fromCharCode(atual[String(i)])
    }

    let recuperado = null
    try {
      recuperado = JSON.parse(texto)
    } catch (e) {
      console.log(
        '[0085] Byte array não forma JSON válido: ' + String(e) + '. Abortando sem tocar.',
      )
      return
    }
    if (!recuperado || typeof recuperado !== 'object') {
      console.log('[0085] Recuperado não é objeto. Abortando.')
      return
    }

    // 7. Validação de segurança: o recuperado precisa ter as chaves canônicas
    let recuperadas = 0
    for (let i = 0; i < canon.length; i++) {
      if (Object.prototype.hasOwnProperty.call(recuperado, canon[i])) recuperadas++
    }
    if (recuperadas < 3) {
      console.log(
        '[0085] Recuperado não tem chaves canônicas suficientes (' +
          recuperadas +
          '/5). Abortando sem tocar.',
      )
      return
    }

    // 8. Gravação pontual (json_set), sem regravar o registro inteiro
    app
      .db()
      .newQuery(
        "UPDATE career_state SET contracts_ledger = json({:ledger}), updated = datetime('now') WHERE id = {:stateId}",
      )
      .bind({ ledger: texto, stateId: model.id })
      .execute()

    // 9. Recibo com o diagnóstico completo
    const receiptCol = app.findCollectionByNameOrId('career_receipts')
    const rec = new Record(receiptCol)
    rec.set('career_id', careerId)
    rec.set('user_id', model.user_id || 'system')
    rec.set('action_type', 'LEDGER_BYTES_REPAIR')
    rec.set('idempotency_key', receiptKey)
    rec.set('status', 'EXECUTED')
    rec.set('payload', {
      acao: 'LEDGER_BYTES_REPAIR_01',
      motivo:
        'contracts_ledger gravado como objeto de chaves numéricas (bytes serializados) em vez de JSON',
      chavesNumericasRemovidas: total,
      bytesTotais: texto.length,
      chavesRecuperadas: Object.keys(recuperado),
      temDriver1: Object.prototype.hasOwnProperty.call(recuperado, 'driver1'),
      temDriver2: Object.prototype.hasOwnProperty.call(recuperado, 'driver2'),
      temReserveDriver: Object.prototype.hasOwnProperty.call(recuperado, 'reserveDriver'),
      academyDriversRecuperados: Array.isArray(recuperado.academyDrivers)
        ? recuperado.academyDrivers.length
        : 0,
      mileageRecuperado: Array.isArray(recuperado.homologatedMileageLedger)
        ? recuperado.homologatedMileageLedger.length
        : 0,
      executadoEm: new Date().toISOString(),
    })
    app.save(rec)

    console.log(
      '[0085] LEDGER-BYTES-REPAIR-01 concluído: ' +
        total +
        ' chaves de byte substituídas por ' +
        Object.keys(recuperado).length +
        ' chaves canônicas.',
    )
  },
  (app) => {
    try {
      const r = app.findRecordsByFilter(
        'career_receipts',
        'idempotency_key = "LEDGER_BYTES_REPAIR_01_dz6x70tw5ce3vbr"',
        '',
        1,
        0,
      )
      if (r && r.length > 0) app.delete(r[0])
    } catch (_) {}
  },
)
