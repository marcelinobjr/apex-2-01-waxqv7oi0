/// <reference path="../pb_data/types.d.ts" />
/**
 * Migração 0091: ROOKIE-ID-COLLISION-01 — limpa os pilotos repetidos no grid do F3
 *
 * CAUSA RAIZ (encontrada em 12/11/2026, no `rookieGenerationService`):
 * o ID do novato era `gen_<seedHash>_<season>_<index>`, com `index` sendo a posição DENTRO
 * do lote pedido. Quem chama pede **1 rookie por vez** (`requestedCount: 1`, como faz
 * `recruitDriver` no feeder), então o índice era SEMPRE 1 e todo novato gerado recebia o
 * MESMO id. Efeito medido nesta carreira: 14 entradas em `generatedRookies` com apenas 5 ids
 * — e um grid de F3 com o mesmo "Bryn McCullum" dez vezes.
 *
 * A correção do gerador (id derivado do rng da classe) já está no código. Esta migração
 * limpa o RESÍDUO do dado:
 *   1. remove as repetições do grid do F3 (mantém a primeira ocorrência de cada id);
 *   2. deduplica `generatedRookies` por id (mantém a entrada mais recente).
 *
 * O grid fica abaixo de 20 depois da limpeza — e isso é intencional: quem completa é o
 * `ensureFeederSeasonInitialized`, chamado pela sincronização da tela de base
 * (FEEDER-SYNC-02), agora com o gerador corrigido, produzindo ids distintos.
 *
 * NÃO TOCA em: pontos, standings, roundResults, champions, histórico, F1, Academy, finanças.
 */

migrate(
  (app) => {
    const careerId = 'dz6x70tw5ce3vbr'
    const receiptKey = 'ROOKIE_ID_COLLISION_01_' + careerId

    try {
      const ex = app.findRecordsByFilter(
        'career_receipts',
        'idempotency_key = "' + receiptKey + '"',
        '',
        1,
        0,
      )
      if (ex && ex.length > 0) {
        console.log('[0091] Recibo já existe. Limpeza já aplicada, pulando.')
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
      console.log('[0091] career_state não encontrado. Abortando.')
      return
    }
    const state = states[0]

    let ledger = null
    try {
      ledger = JSON.parse(state.getString('contracts_ledger') || '{}')
    } catch (e) {
      console.log('[0091] contracts_ledger ilegível. Abortando sem tocar.')
      return
    }
    if (!ledger || !ledger.feederState) {
      console.log('[0091] feederState ausente. Abortando.')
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
    fs.tiers.F3.gridDriverIds = dF3.lista
    fs.tiers.F2.gridDriverIds = dF2.lista

    // Deduplicar generatedRookies por id (mantém a entrada mais recente)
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

    state.set('contracts_ledger', ledger)
    app.save(state)

    const col = app.findCollectionByNameOrId('career_receipts')
    const rec = new Record(col)
    rec.set('career_id', careerId)
    rec.set('user_id', state.getString('user_id') || 'system')
    rec.set('action_type', 'ROOKIE_ID_COLLISION_CLEAN')
    rec.set('idempotency_key', receiptKey)
    rec.set('status', 'EXECUTED')
    rec.set('payload', {
      acao: 'ROOKIE_ID_COLLISION_01',
      causa:
        'generateRookieClass derivava o id do índice DENTRO do lote; chamadas com requestedCount=1 geravam sempre o mesmo id',
      gridF3: {
        antes: antesF3.length,
        depois: dF3.lista.length,
        duplicatasRemovidas: dF3.duplicatas.length,
      },
      gridF2: {
        antes: antesF2.length,
        depois: dF2.lista.length,
        duplicatasRemovidas: dF2.duplicatas.length,
      },
      rookies: { antes: rookiesAntes.length, depois: rookiesDepois.length },
      proximoPasso:
        'ensureFeederSeasonInitialized completa o grid ate 20 gerando rookies com id distinto (gerador corrigido)',
      executadoEm: new Date().toISOString(),
    })
    app.save(rec)

    console.log(
      '[0091] ROOKIE-ID-COLLISION-01: F3 ' +
        antesF3.length +
        ' -> ' +
        dF3.lista.length +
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
        'idempotency_key = "ROOKIE_ID_COLLISION_01_dz6x70tw5ce3vbr"',
        '',
        1,
        0,
      )
      if (r && r.length > 0) app.delete(r[0])
    } catch (_) {}
  },
)
