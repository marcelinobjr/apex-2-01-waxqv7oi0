/// <reference path="../pb_data/types.d.ts" />
/**
 * Migração 0092: ROOKIE-SEED-COLLISION-01 — limpa as cópias repetidas do grid do F3
 *
 * CAUSA RAIZ (segunda camada — a primeira correção não bastou):
 * `generateRookieClass` montava a semente com `careerSeed + seasonYear + versão`, sem nada
 * que distinguisse uma chamada da outra. Como o feeder pede 1 novato por vez SEMPRE com o
 * mesmo `careerSeed` (`${masterSeed}_feeder_${tier}`), toda chamada devolvia o MESMO piloto:
 * mesmo nome, mesmos atributos e mesmo id. Medido: o grid do F3 chegou a ter 9 cópias de
 * `gen_86d890_2027_43683`.
 *
 * O código já foi corrigido (parâmetro `seedSalt`, passado pelo preenchimento de grid).
 * Esta migração remove o RESÍDUO: tira do grid do F3 e do F2 as repetições do mesmo id e
 * deduplica `generatedRookies`. Quem recompleta o grid é a sincronização da tela de base
 * (FEEDER-SYNC-02), agora com o gerador capaz de produzir pilotos distintos.
 *
 * NÃO TOCA em: pontos, standings, roundResults, champions, histórico, F1, Academy, finanças.
 */

migrate(
  (app) => {
    const careerId = 'dz6x70tw5ce3vbr'
    const receiptKey = 'ROOKIE_SEED_COLLISION_01_' + careerId

    try {
      const ex = app.findRecordsByFilter(
        'career_receipts',
        'idempotency_key = "' + receiptKey + '"',
        '',
        1,
        0,
      )
      if (ex && ex.length > 0) {
        console.log('[0092] Recibo já existe. Limpeza já aplicada, pulando.')
        return
      }
    } catch (_) {}

    const states = app.findRecordsByFilter(
      'career_state',
      'career_id = "' + careerId + '"',
      '',
      1,
      0,
    )
    if (!states || states.length === 0) {
      console.log('[0092] career_state não encontrado. Abortando.')
      return
    }
    const state = states[0]

    let ledger = null
    try {
      ledger = JSON.parse(state.getString('contracts_ledger') || '{}')
    } catch (e) {
      console.log('[0092] contracts_ledger ilegível. Abortando sem tocar.')
      return
    }
    if (!ledger || !ledger.feederState) {
      console.log('[0092] feederState ausente. Abortando.')
      return
    }
    const fs = ledger.feederState

    function dedupe(lista) {
      const vistos = {}
      const out = []
      const dup = []
      for (let i = 0; i < lista.length; i++) {
        const id = lista[i]
        if (!id) continue
        if (vistos[id]) {
          dup.push(id)
          continue
        }
        vistos[id] = true
        out.push(id)
      }
      return { lista: out, duplicatas: dup }
    }

    const antesF3 = Array.isArray(fs.tiers.F3.gridDriverIds)
      ? fs.tiers.F3.gridDriverIds.slice()
      : []
    const antesF2 = Array.isArray(fs.tiers.F2.gridDriverIds)
      ? fs.tiers.F2.gridDriverIds.slice()
      : []
    const dF3 = dedupe(antesF3)
    const dF2 = dedupe(antesF2)

    // Remove também do grid qualquer id de novato que NÃO exista mais no ledger de rookies
    // após a deduplicação (referência órfã herdada da limpeza anterior).
    const rookiesAntes = Array.isArray(ledger.generatedRookies) ? ledger.generatedRookies : []
    const porId = {}
    const ordem = []
    for (let i = 0; i < rookiesAntes.length; i++) {
      const r = rookiesAntes[i] || {}
      const id = r.id || r.driverId
      if (!id) continue
      if (porId[id] === undefined) ordem.push(id)
      porId[id] = r
    }
    const rookiesDepois = []
    for (let i = 0; i < ordem.length; i++) rookiesDepois.push(porId[ordem[i]])
    ledger.generatedRookies = rookiesDepois

    const idsRookieValidos = {}
    for (let i = 0; i < rookiesDepois.length; i++) {
      idsRookieValidos[rookiesDepois[i].id] = true
    }
    function semOrfaos(lista) {
      const out = []
      const orfaos = []
      for (let i = 0; i < lista.length; i++) {
        const id = lista[i]
        if (id && id.indexOf('gen_') === 0 && !idsRookieValidos[id]) {
          orfaos.push(id)
          continue
        }
        out.push(id)
      }
      return { lista: out, orfaos: orfaos }
    }
    const oF3 = semOrfaos(dF3.lista)
    const oF2 = semOrfaos(dF2.lista)

    fs.tiers.F3.gridDriverIds = oF3.lista
    fs.tiers.F2.gridDriverIds = oF2.lista

    state.set('contracts_ledger', ledger)
    app.save(state)

    const col = app.findCollectionByNameOrId('career_receipts')
    const rec = new Record(col)
    rec.set('career_id', careerId)
    rec.set('user_id', state.getString('user_id') || 'system')
    rec.set('action_type', 'ROOKIE_SEED_COLLISION_CLEAN')
    rec.set('idempotency_key', receiptKey)
    rec.set('status', 'EXECUTED')
    rec.set('payload', {
      acao: 'ROOKIE_SEED_COLLISION_01',
      causa:
        'semente de generateRookieClass sem salt: chamadas com requestedCount=1 e mesmo careerSeed devolviam o mesmo piloto',
      gridF3: {
        antes: antesF3.length,
        depois: oF3.lista.length,
        duplicatas: dF3.duplicatas,
        orfaos: oF3.orfaos,
      },
      gridF2: {
        antes: antesF2.length,
        depois: oF2.lista.length,
        duplicatas: dF2.duplicatas,
        orfaos: oF2.orfaos,
      },
      rookies: { antes: rookiesAntes.length, depois: rookiesDepois.length },
      proximoPasso:
        'abrir /categorias-base uma vez: FEEDER-SYNC-02 completa ate 20 com rookies distintos (seedSalt)',
      executadoEm: new Date().toISOString(),
    })
    app.save(rec)

    console.log(
      '[0092] ROOKIE-SEED-COLLISION-01: F3 ' +
        antesF3.length +
        ' -> ' +
        oF3.lista.length +
        ' | F2 ' +
        antesF2.length +
        ' -> ' +
        oF2.lista.length +
        ' | rookies ' +
        rookiesAntes.length +
        ' -> ' +
        rookiesDepois.length,
    )
  },
  (app) => {
    try {
      const r = app.findRecordsByFilter(
        'career_receipts',
        'idempotency_key = "ROOKIE_SEED_COLLISION_01_dz6x70tw5ce3vbr"',
        '',
        1,
        0,
      )
      if (r && r.length > 0) app.delete(r[0])
    } catch (_) {}
  },
)
