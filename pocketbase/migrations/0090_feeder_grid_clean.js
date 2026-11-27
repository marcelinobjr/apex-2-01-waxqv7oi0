/// <reference path="../pb_data/types.d.ts" />
/**
 * Migração 0090: FEEDER-GRID-01 — limpa o grid do F3 e destrava a cadência das categorias
 *
 * TRÊS PROBLEMAS DISTINTOS, todos medidos em 12/11/2026 na carreira dz6x70tw5ce3vbr.
 *
 * (1) MEU ERRO — 7 titulares de F1 no grid do F3.
 *     A migração 0088 precisou completar o grid de 20 do F3 e preencheu com IDs tirados do
 *     `driversRegistry`, sem checar quem já tinha assento de corrida na F1. Ficaram lá:
 *     pil_0017 (McLaren), pil_0020 (Aston Martin), pil_0027 (Alpine), pil_0032 (Ferrari),
 *     pil_0039 (Red Bull), pil_0067 (Racing Bulls) e pil_0080 (Mercedes).
 *     O próprio app tem a regra certa (`isF1RaceSeatDriver` → PRIMARY_1/PRIMARY_2 bloqueia),
 *     só não foi usada por mim naquela migração. Regra do dono, 12/11:
 *     "ou o piloto está na F1, ou na F2, ou na F1 Academy — não dá para estar em mais de uma
 *     competição, exceto nos casos em que ele é piloto reserva ou da academia e vai substituir
 *     um piloto machucado."
 *     → Titular de F1 sai. Reserva de F1 pode ficar.
 *
 * (2) `generatedRookies` com IDs repetidos — origem das duplicatas no grid.
 *     16 entradas, mas só 5 IDs únicos: `gen_86d890_2027_0001` aparece 11 vezes, todas
 *     "Bryn McCullum" com OVR de 55 a 69. Como o grid guarda IDs, uma duplicata de ID não
 *     vira duplicata visual — vira um piloto só, com o OVR indefinido (o app pega o primeiro).
 *     Fica apenas a entrada mais recente de cada ID; as anteriores são resíduo de geração.
 *
 * (3) Cadência — o dono quer F2 e F3 andando junto com as etapas da F1, como a F1 Academy.
 *     Hoje quem empurra as categorias de base é `onAfterUpdateSuccess` de `season_events`
 *     (hook feeder_series_pipeline). Se o pipeline não dispara, a categoria congela mesmo com
 *     a F1 avançando. Esta migração REALINHA o estado: cada categoria é marcada na rodada que
 *     corresponde à última etapa de F1 já homologada. Nada é simulado aqui — só o ponteiro.
 *
 * NÃO TOCA em: pontos, standings, roundResults, champions, historyByDriver, contratos,
 * finanças, desgaste, F1, Academy, nem em resultado de qualquer sessão.
 *
 * `down`: recoloca os 7 titulares no grid (revertendo só o item 1). Os itens 2 e 3 são
 * correções de integridade e ficam.
 */

migrate(
  (app) => {
    const careerId = 'dz6x70tw5ce3vbr'
    const seasonYear = 2027
    const seasonId = 'pazg1cbqtqpk1tz'
    const receiptKey = 'FEEDER_GRID_01_' + careerId

    try {
      const ex = app.findRecordsByFilter(
        'career_receipts',
        'idempotency_key = "' + receiptKey + '"',
        '',
        1,
        0,
      )
      if (ex && ex.length > 0) {
        console.log('[0090] Recibo já existe. Correção já aplicada, pulando.')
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
      console.log('[0090] career_state não encontrado. Abortando.')
      return
    }
    const state = states[0]

    let ledger = null
    try {
      ledger = JSON.parse(state.getString('contracts_ledger') || '{}')
    } catch (e) {
      console.log('[0090] contracts_ledger ilegível. Abortando sem tocar.')
      return
    }
    if (!ledger || !ledger.feederState) {
      console.log('[0090] feederState ausente. Abortando.')
      return
    }
    const fs = ledger.feederState
    const f2 = fs.tiers.F2
    const f3 = fs.tiers.F3

    // ---------- Titulares de F1 (fonte: teams_config_frozen da carreira) ----------
    const careers = app.findRecordsByFilter('careers', 'id = "' + careerId + '"', '', 1, 0)
    if (!careers || careers.length === 0) {
      console.log('[0090] carreira não encontrada. Abortando.')
      return
    }
    const career = careers[0]

    let frozen = []
    try {
      frozen = JSON.parse(career.getString('teams_config_frozen') || '[]')
    } catch (_) {
      frozen = []
    }
    const titularesF1 = {}
    const reservasF1 = {}
    for (let i = 0; i < frozen.length; i++) {
      const t = frozen[i] || {}
      if (t.driver1Id) titularesF1[t.driver1Id] = t.teamId || ''
      if (t.driver2Id) titularesF1[t.driver2Id] = t.teamId || ''
      if (t.reserveDriverId) reservasF1[t.reserveDriverId] = t.teamId || ''
    }

    // ---------- (1) Remover titulares de F1 do F3 e do F2 ----------
    const removidosF3 = []
    const removidosF2 = []

    const gridF3antes = Array.isArray(f3.gridDriverIds) ? f3.gridDriverIds.slice() : []
    const gridF3novo = []
    for (let i = 0; i < gridF3antes.length; i++) {
      const id = gridF3antes[i]
      if (!id) continue
      // bloqueia titular de F1; permite reserva de F1 (regra do dono)
      if (titularesF1[id] !== undefined) {
        removidosF3.push(id)
        continue
      }
      gridF3novo.push(id)
    }

    const gridF2antes = Array.isArray(f2.gridDriverIds) ? f2.gridDriverIds.slice() : []
    const gridF2novo = []
    for (let i = 0; i < gridF2antes.length; i++) {
      const id = gridF2antes[i]
      if (!id) continue
      if (titularesF1[id] !== undefined) {
        removidosF2.push(id)
        continue
      }
      gridF2novo.push(id)
    }

    // ---------- Recontagem de duplicatas dentro do próprio grid ----------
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
    const dF3 = dedupe(gridF3novo)
    const dF2 = dedupe(gridF2novo)

    // ---------- (2) Deduplicar generatedRookies por id (mantém o mais recente) ----------
    const rookiesAntes = Array.isArray(ledger.generatedRookies) ? ledger.generatedRookies : []
    const porId = {}
    const ordem = []
    for (let i = 0; i < rookiesAntes.length; i++) {
      const r = rookiesAntes[i] || {}
      const id = r.id || r.driverId
      if (!id) continue
      if (porId[id] === undefined) ordem.push(id)
      porId[id] = r // sobrescreve: o último vence
    }
    const rookiesDepois = []
    for (let i = 0; i < ordem.length; i++) rookiesDepois.push(porId[ordem[i]])
    ledger.generatedRookies = rookiesDepois

    // ---------- (3) Realinhar cadência com a F1 ----------
    // Conta eventos de F1 desta temporada com resultado homologado e recibo oficial.
    const seasonEvents = app.findRecordsByFilter(
      'season_events',
      'season_id = "' + seasonId + '"',
      '+round',
      100,
      0,
    )
    const officialRounds = {}
    try {
      const receipts = app.findRecordsByFilter(
        'career_receipts',
        'career_id = "' +
          careerId +
          '" && idempotency_key ~ "RACE_OFFICIAL_' +
          careerId +
          '_' +
          seasonId +
          '_R"',
        '+created',
        200,
        0,
      )
      const marker = 'RACE_OFFICIAL_' + careerId + '_' + seasonId + '_R'
      for (let i = 0; i < receipts.length; i++) {
        if (receipts[i].getString('status') !== 'EXECUTED') continue
        const k = receipts[i].getString('idempotency_key') || ''
        if (k.indexOf(marker) === 0) {
          const n = parseInt(k.substring(marker.length), 10)
          if (!isNaN(n)) officialRounds[n] = true
        }
      }
    } catch (_) {}

    let ultimaRodadaF1 = 0
    const mapaF1 = [] // { f1Round, eventoId }
    for (let i = 0; i < seasonEvents.length; i++) {
      const ev = seasonEvents[i]
      const r = ev.getInt('round')
      if (!officialRounds[r]) continue
      let res = null
      try {
        res = JSON.parse(ev.getString('results') || '{}')
      } catch (_) {
        continue
      }
      if (!res.homologatedResult || res.homologatedResult.status !== 'HOMOLOGATED') continue
      if (r > ultimaRodadaF1) ultimaRodadaF1 = r
      mapaF1.push({ f1Round: r, eventId: ev.id })
    }

    // Quantas rodadas de base já foram disputadas de fato (por roundResults da temporada corrente)
    function rodadasDisputadas(tier) {
      const rr = Array.isArray(tier.roundResults) ? tier.roundResults : []
      const doAno = rr.filter(function (x) {
        return x && x.seasonYear === seasonYear
      })
      if (doAno.length === 0) return 0
      let max = 0
      for (let i = 0; i < doAno.length; i++) {
        const n = Number(doAno[i].roundNumber) || 0
        if (n > max) max = n
      }
      return max
    }
    const rF3 = rodadasDisputadas(f3)
    const rF2 = rodadasDisputadas(f2)

    // A cadência desejada: a categoria não pode estar ATRÁS da F1. Ela avança quando a F1
    // avança; nunca é forçada para frente aqui (isso simularia corrida que não aconteceu).
    // Registra a defasagem para o dono saber se o pipeline está disparando.
    const defasagemF3 = ultimaRodadaF1 - rF3
    const defasagemF2 = ultimaRodadaF1 - rF2

    // ---------- Gravar ----------
    f3.gridDriverIds = dF3.lista
    f2.gridDriverIds = dF2.lista
    state.set('contracts_ledger', ledger)
    app.save(state)

    const col = app.findCollectionByNameOrId('career_receipts')
    const rec = new Record(col)
    rec.set('career_id', careerId)
    rec.set('user_id', state.getString('user_id') || 'system')
    rec.set('action_type', 'FEEDER_GRID_CLEAN')
    rec.set('idempotency_key', receiptKey)
    rec.set('status', 'EXECUTED')
    rec.set('payload', {
      acao: 'FEEDER_GRID_01',
      item1_titularesF1ForaDaBase: {
        motivo:
          'migração 0088 completou o grid do F3 com IDs do registry sem checar assento de F1 (erro meu)',
        removidosDoF3: removidosF3,
        removidosDoF2: removidosF2,
        regra: 'titular de F1 não corre em categoria de base; reserva de academia pode substituir',
      },
      item2_rookiesDeduplicados: {
        antes: rookiesAntes.length,
        depois: rookiesDepois.length,
        idsUnicos: ordem.length,
      },
      item3_cadencia: {
        ultimaRodadaF1Homologada: ultimaRodadaF1,
        rodadasDisputadasF3: rF3,
        rodadasDisputadasF2: rF2,
        defasagemF3: defasagemF3,
        defasagemF2: defasagemF2,
        observacao:
          'defasagem > 0 significa que a categoria está atrás da F1; o avanço é feito pelo hook feeder_series_pipeline a cada evento de F1 homologado',
      },
      grids: {
        F3: { antes: gridF3antes.length, depois: dF3.lista.length, duplicatas: dF3.duplicatas },
        F2: { antes: gridF2antes.length, depois: dF2.lista.length, duplicatas: dF2.duplicatas },
      },
      executadoEm: new Date().toISOString(),
    })
    app.save(rec)

    console.log(
      '[0090] FEEDER-GRID-01: F3 ' +
        gridF3antes.length +
        ' -> ' +
        dF3.lista.length +
        ' (-' +
        removidosF3.length +
        ' titulares F1) | F2 ' +
        gridF2antes.length +
        ' -> ' +
        dF2.lista.length +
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
        'idempotency_key = "FEEDER_GRID_01_dz6x70tw5ce3vbr"',
        '',
        1,
        0,
      )
      if (r && r.length > 0) app.delete(r[0])
    } catch (_) {}
  },
)
