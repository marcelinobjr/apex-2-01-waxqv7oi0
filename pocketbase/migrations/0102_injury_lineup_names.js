/// <reference path="../pb_data/types.d.ts" />
/**
 * Migração 0102: INJURY-LINEUP-NAMES-01 — devolve o nome do substituto ao resultado da R14.
 *
 * O DEFEITO
 * ---------
 * A classificação homologada da R14/2027 gravou o SUBSTITUTO com o identificador técnico
 * no campo do nome:
 *   driverId:    "pil_0003"
 *   driverName:  "pil_0003"    <- deveria ser "Kimi Antonelli"
 *   driverShort: "003"         <- deveria ser "ANT"
 *
 * A tela de resultado mostrava "pil_0003 (IT)". A causa estava em
 * `injuryLineupService.applyInjuryLineupToField`, que fazia
 * `driverName: resolution.substituteDriverId` — corrigido na v0.0.662, mas o dado
 * já gravado não se corrige sozinho.
 *
 * O QUE É ALTERADO
 * ----------------
 * Só os campos `driverName` e `driverShort` das entradas cujo `driverId` é um ID técnico
 * (`pil_NNNN`) ou cujo `driverShort` é numérico (o sintoma exato). Posição, tempos, pontos,
 * equipe e identificadores NÃO são tocados.
 *
 * A exibição também foi corrigida de forma defensiva (resolve pelo catálogo quando o valor
 * persistido é um ID), então esta migração é um conserto de DADO, não a única proteção.
 *
 * ESCOPO: `season_events.results.homologatedResult.classification`,
 * `results.raceResults` e `results.weekendProgress.officialGrid` de TODOS os eventos da
 * carreira `dz6x70tw5ce3vbr` que apresentem o sintoma. Não altera nenhum outro campo.
 */

migrate(
  (app) => {
    const careerId = 'dz6x70tw5ce3vbr'

    // Mapa id -> nome canônico, lido da coleção `drivers` (fonte de verdade no servidor).
    const nomes = {}
    try {
      const rows = app.findRecordsByFilter('drivers', 'id != ""', '', 2000, 0)
      for (const r of rows) {
        const did = r.getString('driver_id')
        const nome = r.getString('display_name')
        if (did && nome) nomes[did] = nome
      }
    } catch (e) {
      console.log('[0102] aviso: não consegui ler a coleção drivers: ' + e)
    }

    // Siglas: sem fonte no servidor, derivamos do nome (3 primeiras letras).
    const siglaDe = (nome) => {
      if (!nome) return ''
      const limpo = String(nome).trim()
      return limpo.slice(0, 3).toUpperCase()
    }

    const ehIdTecnico = (v) => /^(pil|drv|driver)_\d+$/i.test(String(v || '').trim())

    const events = app.findRecordsByFilter(
      'season_events',
      'career_id = "' + careerId + '"',
      '',
      200,
      0,
    )
    let corrigidos = 0
    let eventosTocados = 0

    for (const ev of events) {
      let results = {}
      try {
        // `JSON.parse('null')` devolve null (não lança) — foi o que derrubou a
        // primeira tentativa desta migração. Normaliza para objeto sempre.
        const bruto = JSON.parse(ev.getString('results') || '{}')
        results = bruto && typeof bruto === 'object' ? bruto : {}
      } catch (_) {
        continue
      }

      let mudou = false

      const consertarLista = (lista) => {
        if (!Array.isArray(lista)) return
        for (const c of lista) {
          if (!c || !c.driverId) continue
          if (!ehIdTecnico(c.driverName)) continue
          const nome = nomes[c.driverId]
          if (!nome) continue
          c.driverName = nome
          if (!c.driverShort || /^\d{3}$/.test(String(c.driverShort))) {
            c.driverShort = siglaDe(nome)
          }
          corrigidos++
          mudou = true
        }
      }

      const hr = results.homologatedResult
      if (hr) consertarLista(hr.classification)
      const spr = results.homologatedSprintResult
      if (spr) consertarLista(spr.classification)
      consertarLista(results.raceResults)

      const wp = results.weekendProgress
      if (wp) {
        consertarLista(wp.officialGrid)
        consertarLista(wp.sprintGrid)
      }

      if (mudou) {
        ev.set('results', results)
        app.save(ev)
        eventosTocados++
      }
    }

    console.log(
      '[0102] INJURY-LINEUP-NAMES-01: ' +
        corrigidos +
        ' entrada(s) corrigida(s) em ' +
        eventosTocados +
        ' evento(s).',
    )
  },
  (app) => {
    // Down propositalmente vazio: reverter devolveria o ID cru ao lugar do nome,
    // o que só reintroduziria o defeito. O estado anterior está descrito acima.
    console.log('[0102 down] no-op: não devolvemos IDs ao lugar de nomes.')
  },
)
