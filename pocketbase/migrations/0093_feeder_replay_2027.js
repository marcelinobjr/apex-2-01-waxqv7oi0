/// <reference path="../pb_data/types.d.ts" />
/**
 * Migração 0093: FEEDER-REPLAY-2027-01 — zera as etapas de 2027 de F3 e F2
 *
 * PEDIDO DO DONO (12/11/2026): "ainda aparece todas as etapas da f2 e da f3 completadas
 * com os pilotos antigos, tem que zerar e refazer as etapas devida com os novos pilotos".
 *
 * O QUE ACONTECEU
 * ---------------
 * As etapas de 2027 foram simuladas com o grid antigo — que, por dois bugs meus (titulares
 * de F1 no grid em 0088 e ids repetidos de novato em 0091/0092), tinha 7 pilotos de F1 e
 * cópias do mesmo novato. Depois que o grid foi corrigido, os resultados gravados ficaram
 * contando com pilotos que não pertencem mais à categoria:
 *   F3: 13 pilotos pontuando no Mundial sem estar no grid atual;
 *   F2: 3 pilotos na mesma situação.
 *
 * O QUE ESTA MIGRAÇÃO FAZ
 * -----------------------
 * Remove as etapas de 2027 de F3 e F2 (`roundResults`), zera as `standings` dessas categorias,
 * volta `currentRound` para 0 e apaga os recibos `FEEDER_ROUND_PROCESSED` de 2027 — para que o
 * avanço progressivo possa simular de novo, agora com o grid correto.
 *
 * A F1 (e a F1 Academy) não é tocada. A temporada 2026 das bases é PRESERVADA: é histórico
 * legítimo, disputado com o grid certo.
 *
 * Depois desta migração, a próxima sincronização (FEEDER-SYNC-02, disparada ao abrir
 * /categorias-base) refaz as etapas de 2027 do zero com os pilotos atuais.
 */

migrate(
  (app) => {
    const careerId = 'dz6x70tw5ce3vbr'
    const seasonYear = 2027
    const receiptKey = 'FEEDER_REPLAY_2027_01_' + careerId

    try {
      const ex = app.findRecordsByFilter(
        'career_receipts',
        'idempotency_key = "' + receiptKey + '"',
        '',
        1,
        0,
      )
      if (ex && ex.length > 0) {
        console.log('[0093] Recibo já existe. Replay já preparado, pulando.')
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
      console.log('[0093] career_state não encontrado. Abortando.')
      return
    }
    const state = states[0]

    let ledger = null
    try {
      ledger = JSON.parse(state.getString('contracts_ledger') || '{}')
    } catch (e) {
      console.log('[0093] contracts_ledger ilegível. Abortando sem tocar.')
      return
    }
    if (!ledger || !ledger.feederState) {
      console.log('[0093] feederState ausente. Abortando.')
      return
    }
    const fs = ledger.feederState

    const resumo = {}

    for (let tIdx = 0; tIdx < 2; tIdx++) {
      const tier = tIdx === 0 ? 'F3' : 'F2'
      const d = fs.tiers[tier]
      if (!d) continue

      const rrAntes = Array.isArray(d.roundResults) ? d.roundResults : []
      const stAntes = Array.isArray(d.standings) ? d.standings : []

      // Mantém apenas o que NÃO é da temporada a refazer
      const rrDepois = rrAntes.filter(function (x) {
        return x && x.seasonYear !== seasonYear
      })
      d.roundResults = rrDepois

      // Standings da temporada corrente zeram (serão reconstruídas do replay).
      // As de 2026 não vivem aqui — `standings` é sempre da temporada corrente.
      d.standings = []
      d.currentRound = 0
      d.isCompleted = false

      // Apaga recordação de etapas processadas em 2027, senão a idempotência impede o replay
      const pref = String(seasonYear) + '_' + tier + '_'
      const procAntes = Array.isArray(fs.processedRounds) ? fs.processedRounds : []
      const procDepois = procAntes.filter(function (k) {
        return String(k).indexOf(pref) !== 0
      })
      fs.processedRounds = procDepois

      resumo[tier] = {
        roundResultsAntes: rrAntes.length,
        roundResultsDepois: rrDepois.length,
        etapas2027Removidas: rrAntes.length - rrDepois.length,
        standingsAntes: stAntes.length,
        standingsDepois: 0,
        processedRoundsRemovidos: procAntes.length - procDepois.length,
      }
    }

    state.set('contracts_ledger', ledger)
    app.save(state)

    // Apagar recibos de etapa processada de 2027 das categorias de base.
    // Sem isso o pipeline considera a etapa já feita e não simula de novo.
    let recibosApagados = 0
    try {
      const recibos = app.findRecordsByFilter(
        'career_receipts',
        'career_id = "' +
          careerId +
          '" && action_type = "FEEDER_ROUND_PROCESSED" && idempotency_key ~ "_' +
          seasonYear +
          '_"',
        '',
        200,
        0,
      )
      for (let i = 0; i < recibos.length; i++) {
        try {
          app.delete(recibos[i])
          recibosApagados++
        } catch (_) {}
      }
    } catch (e) {
      console.log('[0093] Aviso ao apagar recibos de etapa: ' + String(e))
    }

    const col = app.findCollectionByNameOrId('career_receipts')
    const rec = new Record(col)
    rec.set('career_id', careerId)
    rec.set('user_id', state.getString('user_id') || 'system')
    rec.set('action_type', 'FEEDER_REPLAY_PREPARED')
    rec.set('idempotency_key', receiptKey)
    rec.set('status', 'EXECUTED')
    rec.set('payload', {
      acao: 'FEEDER_REPLAY_2027_01',
      motivo:
        'etapas de 2027 simuladas com grid antigo (7 titulares de F1 e novatos repetidos); dono pediu refazer com os pilotos atuais',
      resumo: resumo,
      recibosDeEtapaApagados: recibosApagados,
      preservado: 'temporada 2026 das bases, F1 e F1 Academy',
      proximoPasso:
        'abrir /categorias-base: FEEDER-SYNC-02 simula as etapas de 2027 do zero com o grid atual',
      executadoEm: new Date().toISOString(),
    })
    app.save(rec)

    console.log('[0093] FEEDER-REPLAY-2027-01: etapas de 2027 zeradas para refazer.')
  },
  (app) => {
    try {
      const r = app.findRecordsByFilter(
        'career_receipts',
        'idempotency_key = "FEEDER_REPLAY_2027_01_dz6x70tw5ce3vbr"',
        '',
        1,
        0,
      )
      if (r && r.length > 0) app.delete(r[0])
    } catch (_) {}
  },
)
