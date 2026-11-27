/// <reference path="../pb_data/types.d.ts" />
/**
 * Migração 0086: LEDGER-BYTES-RESIDUE-01
 *
 * CONTEXTO (medido em 12/11/2026):
 * A migração 0085 detectou um bloco de bytes dentro de `career_state.contracts_ledger`
 * (37.921 chaves numéricas "0".."37920" com valores 0..255), mas ABORTOU sem gravar:
 * o ledger já tinha 3 chaves canônicas ao lado do bloco de bytes (aiWallets, feederState,
 * academyDrivers), e o guard de "já está saudável" disparou. Falso negativo meu.
 *
 * O que a investigação mostrou:
 *  - O bloco de bytes decodifica para um JSON com driver1/driver2/reserveDriver e um
 *    academyDrivers de 4 entradas, aiWallets VAZIO e 12 km homologados: um RETRATO
 *    ANTIGO do ledger (provavelmente um buffering interno serializado por engano).
 *  - O ledger que o jogo realmente usa está nas chaves canônicas atuais, e elas são MAIS
 *    NOVAS e corretas: academyDrivers 6 (não 4), aiWallets 11 (não 0), km 109 (não 12).
 *    `driver_contracts` confirma a escalação vigente (Audi: pil_0009 + pil_0013, reserva
 *    pil_0026) — as mesmas de teams_config_frozen.
 *
 * AÇÃO: remove SOMENTE as chaves numéricas do objeto, preservando integralmente todas as
 * chaves canônicas. Não apaga piloto, contrato, salário, km ou histórico.
 *
 * SEGURANÇA: aborta sem gravar se (a) não houver bloco numérico contíguo 0..N-1 com
 * valores 0..255, ou (b) o ledger não tiver as chaves canônicas essenciais — nesse caso
 * apagar o bloco poderia destruir dado real.
 *
 * `down` é no-op: os bytes removidos eram resíduo de serialização e não são restauráveis
 * de forma útil (o conteúdo deles é um retrato antigo, não a verdade vigente).
 */

migrate(
  (app) => {
    const careerId = 'dz6x70tw5ce3vbr'
    const receiptKey = 'LEDGER_BYTES_RESIDUE_01_' + careerId

    // 1. Idempotência
    try {
      const existing = app.findFirstRecordByFilter(
        'career_receipts',
        'idempotency_key = "' + receiptKey + '"',
      )
      if (existing) {
        console.log('[0086] Recibo já existe. Resíduo já removido, pulando.')
        return
      }
    } catch (_) {}

    // 2. Ler o campo cru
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
      console.log('[0086] career_state não encontrado: ' + String(err))
      return
    }
    if (!model.id) {
      console.log('[0086] career_state sem id. Abortando.')
      return
    }

    let ledger = null
    try {
      ledger = JSON.parse(model.contracts_ledger || '{}')
    } catch (e) {
      console.log(
        '[0086] contracts_ledger não é JSON legível: ' + String(e) + '. Abortando sem tocar.',
      )
      return
    }
    if (!ledger || typeof ledger !== 'object' || Array.isArray(ledger)) {
      console.log('[0086] contracts_ledger não é objeto. Nada a fazer.')
      return
    }

    const chaves = Object.keys(ledger)

    // 3. Identificar o bloco numérico
    const numericas = []
    const canonicas = []
    for (let i = 0; i < chaves.length; i++) {
      if (/^[0-9]+$/.test(chaves[i])) numericas.push(chaves[i])
      else canonicas.push(chaves[i])
    }

    if (numericas.length === 0) {
      console.log('[0086] Não há chaves numéricas. Nada a fazer.')
      return
    }

    // 4. Prova de que o bloco numérico é byte array: contíguo 0..N-1 e valores 0..255
    numericas.sort(function (a, b) {
      return Number(a) - Number(b)
    })
    let contiguo = true
    for (let i = 0; i < numericas.length; i++) {
      if (Number(numericas[i]) !== i) {
        contiguo = false
        break
      }
    }
    if (!contiguo) {
      console.log('[0086] Bloco numérico não é 0..N-1. Não é byte array. Abortando sem tocar.')
      return
    }
    let todosBytes = true
    for (let i = 0; i < numericas.length; i++) {
      const v = ledger[numericas[i]]
      if (typeof v !== 'number' || v < 0 || v > 255 || Math.floor(v) !== v) {
        todosBytes = false
        break
      }
    }
    if (!todosBytes) {
      console.log('[0086] Valores numéricos fora de 0..255. Abortando sem tocar.')
      return
    }

    // 5. Trava de segurança: só remove se o ledger tiver as chaves canônicas essenciais.
    //    Sem elas, apagar o bloco poderia apagar o único dado existente.
    const essenciais = ['aiWallets', 'feederState', 'academyDrivers', 'homologatedMileageLedger']
    let essenciaisPresentes = 0
    for (let i = 0; i < essenciais.length; i++) {
      if (canonicas.indexOf(essenciais[i]) >= 0) essenciaisPresentes++
    }
    if (essenciaisPresentes < 4) {
      console.log(
        '[0086] Ledger sem as 4 chaves canônicas essenciais (' +
          essenciaisPresentes +
          '/4). Abortando sem tocar — remover seria destrutivo.',
      )
      return
    }

    // 6. Guardar evidência do que está sendo removido (amostra + tamanho) antes de apagar
    let assinatura = ''
    try {
      let texto = ''
      for (let i = 0; i < numericas.length; i++) {
        texto += String.fromCharCode(ledger[numericas[i]])
      }
      assinatura = texto.slice(0, 80)
    } catch (_) {}

    // 7. Montar o objeto limpo, só com as chaves canônicas
    const limpo = {}
    for (let i = 0; i < canonicas.length; i++) {
      limpo[canonicas[i]] = ledger[canonicas[i]]
    }

    // 8. Gravação pontual
    app
      .db()
      .newQuery(
        "UPDATE career_state SET contracts_ledger = json({:ledger}), updated = datetime('now') WHERE id = {:stateId}",
      )
      .bind({ ledger: JSON.stringify(limpo), stateId: model.id })
      .execute()

    // 9. Recibo com o diagnóstico completo
    const receiptCol = app.findCollectionByNameOrId('career_receipts')
    const rec = new Record(receiptCol)
    rec.set('career_id', careerId)
    rec.set('user_id', model.user_id || 'system')
    rec.set('action_type', 'LEDGER_BYTES_RESIDUE')
    rec.set('idempotency_key', receiptKey)
    rec.set('status', 'EXECUTED')
    rec.set('payload', {
      acao: 'LEDGER_BYTES_RESIDUE_01',
      motivo:
        'Resíduo de byte array (retrato antigo serializado) convivendo com o ledger canônico atual',
      chavesNumericasRemovidas: numericas.length,
      assinaturaDoBloco: assinatura,
      chavesCanonicasPreservadas: canonicas,
      academyDriversPreservados: Array.isArray(limpo.academyDrivers)
        ? limpo.academyDrivers.length
        : 0,
      aiWalletsPreservados:
        limpo.aiWallets && typeof limpo.aiWallets === 'object'
          ? Object.keys(limpo.aiWallets).length
          : 0,
      mileagePreservado: Array.isArray(limpo.homologatedMileageLedger)
        ? limpo.homologatedMileageLedger.length
        : 0,
      executadoEm: new Date().toISOString(),
    })
    app.save(rec)

    console.log(
      '[0086] LEDGER-BYTES-RESIDUE-01: ' +
        numericas.length +
        ' chaves de byte removidas; ' +
        canonicas.length +
        ' chaves canônicas preservadas.',
    )
  },
  (app) => {
    // No-op por decisão: o conteúdo removido era retrato antigo, não a verdade vigente.
    try {
      const r = app.findRecordsByFilter(
        'career_receipts',
        'idempotency_key = "LEDGER_BYTES_RESIDUE_01_dz6x70tw5ce3vbr"',
        '',
        1,
        0,
      )
      if (r && r.length > 0) app.delete(r[0])
    } catch (_) {}
  },
)
