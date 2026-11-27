/// <reference path="../pb_data/types.d.ts" />
/**
 * Migração 0095: NEWS-BACKFILL-01 — publica as notícias que já existem na carreira
 *
 * PEDIDO DO DONO (13/11/2026): "cadê as notícias, não achei" + "toda temporada nova tem que
 * surgir novos pilotos e isto tem que aparecer nas notícias, assim como aposentadorias e
 * transferências".
 *
 * Por que MIGRAÇÃO e não hook: a tentativa de hook (`paddock_news.js`) não subiu para o
 * backend e a rota devolvia 404. Migração roda no servidor com acesso total, de forma
 * determinística e auditável — e é o caminho já comprovado neste projeto.
 *
 * O QUE PUBLICA (tudo a partir de fato gravado, nada inventado):
 *   1. SAFRAS DE NOVATOS  — `contracts_ledger.generatedRookies`, agrupadas por ano de geração
 *   2. APOSENTADORIAS     — `contracts_ledger.driverLifecycles` com status RETIRED
 *   3. TRANSFERÊNCIAS     — `driver_contracts` ACTIVE com role de titular/reserva
 *   4. RESULTADOS DE GP   — `season_events.results.homologatedResult` HOMOLOGATED
 *
 * Idempotente: `source_key` único por carreira garante que rodar de novo não duplica. Esta é a
 * base que a tela `/noticias` lê.
 */

migrate(
  (app) => {
    const careerId = 'dz6x70tw5ce3vbr'

    const careers = app.findRecordsByFilter('careers', 'id = "' + careerId + '"', '', 1, 0)
    if (!careers || careers.length === 0) {
      console.log('[0095] carreira não encontrada. Abortando.')
      return
    }
    const career = careers[0]
    const userId = career.getString('user_id')
    const anoCorrente = career.getInt('current_year') || 2026

    const newsCol = app.findCollectionByNameOrId('paddock_news')
    let criadas = 0
    const porTipo = { rookies: 0, aposentadorias: 0, transferencias: 0, resultados: 0 }

    // -----------------------------------------------------------------
    const publicar = function (d) {
      try {
        const jaTem = app.findRecordsByFilter(
          'paddock_news',
          'career_id = "' + careerId + '" && source_key = "' + d.sourceKey + '"',
          '',
          1,
          0,
        )
        if (jaTem && jaTem.length > 0) return false
      } catch (_) {}

      const rec = new Record(newsCol)
      rec.set('career_id', careerId)
      rec.set('user_id', userId)
      rec.set('season_year', d.seasonYear)
      rec.set('category', d.category)
      rec.set('news_type', d.newsType)
      rec.set('headline', d.headline)
      if (d.body) rec.set('body', d.body)
      if (d.roundNumber !== undefined && d.roundNumber !== null) {
        rec.set('round_number', d.roundNumber)
      }
      if (d.trackName) rec.set('track_name', d.trackName)
      if (d.driverId) rec.set('driver_id', d.driverId)
      if (d.driverName) rec.set('driver_name', d.driverName)
      if (d.teamId) rec.set('team_id', d.teamId)
      if (d.teamName) rec.set('team_name', d.teamName)
      if (d.position !== undefined) rec.set('position', d.position)
      rec.set('severity', d.severity || 'NORMAL')
      rec.set('source_key', d.sourceKey)
      if (d.payload) rec.set('payload', d.payload)
      rec.set('published_at', d.publishedAt || new Date().toISOString())
      app.save(rec)
      criadas++
      return true
    }

    // -----------------------------------------------------------------
    // 1. SAFRAS DE NOVATOS
    // -----------------------------------------------------------------
    let ledger = {}
    try {
      const states = app.findRecordsByFilter(
        'career_state',
        'career_id = "' + careerId + '"',
        '',
        1,
        0,
      )
      if (states && states.length > 0) {
        ledger = JSON.parse(states[0].getString('contracts_ledger') || '{}')
      }
    } catch (_) {
      ledger = {}
    }

    const rookies = Array.isArray(ledger.generatedRookies) ? ledger.generatedRookies : []
    const porAno = {}
    for (let i = 0; i < rookies.length; i++) {
      const r = rookies[i] || {}
      const ano = r.generationSeasonYear
      if (!ano) continue
      if (!porAno[ano]) porAno[ano] = []
      porAno[ano].push(r)
    }
    const anosRookie = Object.keys(porAno)
    for (let a = 0; a < anosRookie.length; a++) {
      const ano = Number(anosRookie[a])
      const lista = porAno[anosRookie[a]]
      const nomes = lista
        .map(function (r) {
          return r.nome || r.driverName || r.id
        })
        .slice(0, 6)
      const total = lista.length
      const ok = publicar({
        seasonYear: ano,
        category: 'GERAL',
        newsType: 'ROOKIE_BATCH',
        severity: 'DESTAQUE',
        headline:
          total === 1
            ? nomes[0] + ' é o novo nome da safra ' + ano
            : 'Safra ' + ano + ': ' + total + ' novos pilotos chegam ao automobilismo',
        body:
          total === 1
            ? 'O novato ' + nomes[0] + ' foi gerado para a temporada ' + ano + '.'
            : 'A safra ' +
              ano +
              ' traz ' +
              total +
              ' novatos: ' +
              nomes.join(', ') +
              (total > 6 ? ' e outros ' + (total - 6) + '.' : '.'),
        sourceKey: 'ROOKIE_BATCH_' + ano,
        payload: {
          total: total,
          driverIds: lista.map(function (r) {
            return r.id
          }),
        },
      })
      if (ok) porTipo.rookies++
    }

    // -----------------------------------------------------------------
    // 2. APOSENTADORIAS
    // -----------------------------------------------------------------
    const lifecycles = ledger.driverLifecycles || {}
    const idsLc = Object.keys(lifecycles)
    for (let i = 0; i < idsLc.length; i++) {
      const id = idsLc[i]
      const lc = lifecycles[id] || {}
      if (lc.status !== 'RETIRED') continue
      let nome = id
      try {
        const drv = app.findFirstRecordByFilter('drivers', 'driver_id = "' + id + '"')
        if (drv) nome = drv.getString('display_name') || id
      } catch (_) {}
      const ok = publicar({
        seasonYear: anoCorrente,
        category: 'F1',
        newsType: 'RETIREMENT',
        severity: 'DESTAQUE',
        headline: nome + ' anuncia aposentadoria',
        body: 'Encerra a carreira nas pistas. O assento fica livre no mercado de pilotos.',
        driverId: id,
        driverName: nome,
        sourceKey: 'RETIREMENT_' + id,
        payload: { lifecycle: lc },
      })
      if (ok) porTipo.aposentadorias++
    }

    // -----------------------------------------------------------------
    // 3. TRANSFERÊNCIAS
    // -----------------------------------------------------------------
    const teamsPorId = {}
    try {
      const todosTimes = app.findRecordsByFilter('teams', '', '', 200, 0)
      for (let i = 0; i < todosTimes.length; i++) {
        teamsPorId[todosTimes[i].id] = todosTimes[i].getString('display_name')
      }
    } catch (_) {}

    try {
      const contratos = app.findRecordsByFilter(
        'driver_contracts',
        'career_id = "' + careerId + '" && contract_status = "ACTIVE"',
        '+created',
        500,
        0,
      )
      for (let i = 0; i < contratos.length; i++) {
        const c = contratos[i]
        const did = c.getString('driver_id')
        const tid = c.getString('team_id')
        const role = c.getString('role')
        if (!did || !tid) continue
        if (role !== 'PRIMARY_1' && role !== 'PRIMARY_2' && role !== 'RESERVE') continue
        let nome = did
        try {
          const drv = app.findFirstRecordByFilter('drivers', 'driver_id = "' + did + '"')
          if (drv) nome = drv.getString('display_name') || did
        } catch (_) {}
        const nomeTime = teamsPorId[tid] || tid
        const ok = publicar({
          seasonYear: anoCorrente,
          category: 'F1',
          newsType: 'TRANSFER',
          severity: 'NORMAL',
          headline: nome + ' assina com ' + nomeTime,
          body:
            role === 'RESERVE'
              ? 'Chega como piloto reserva da equipe.'
              : 'Assume o cockpit titular da equipe.',
          driverId: did,
          driverName: nome,
          teamId: tid,
          teamName: nomeTime,
          sourceKey: 'TRANSFER_' + c.id,
          payload: { role: role, contractId: c.id },
        })
        if (ok) porTipo.transferencias++
      }
    } catch (_) {}

    // -----------------------------------------------------------------
    // 4. RESULTADOS DE GP HOMOLOGADOS
    // -----------------------------------------------------------------
    try {
      const seasons = app.findRecordsByFilter(
        'seasons',
        'career_id = "' + careerId + '"',
        '-year',
        20,
        0,
      )
      for (let s = 0; s < seasons.length; s++) {
        const season = seasons[s]
        const ano = season.getInt('year')
        const eventos = app.findRecordsByFilter(
          'season_events',
          'season_id = "' + season.id + '"',
          '+round',
          100,
          0,
        )
        for (let e = 0; e < eventos.length; e++) {
          const ev = eventos[e]
          let res = {}
          try {
            res = JSON.parse(ev.getString('results') || '{}')
          } catch (_) {
            continue
          }
          const race = res.homologatedResult
          if (!race || race.status !== 'HOMOLOGATED') continue
          const cls = race.classification || []
          if (cls.length === 0) continue
          const vencedor = cls[0]
          const podio = cls
            .slice(0, 3)
            .map(function (x) {
              return x.driverName || x.driverId
            })
            .join(' · ')
          const ok = publicar({
            seasonYear: ano,
            category: 'F1',
            newsType: 'RACE_RESULT',
            severity: 'DESTAQUE',
            headline:
              (vencedor.driverName || vencedor.driverId) +
              ' vence em ' +
              (ev.getString('track_name') || ''),
            body: 'Pódio: ' + podio,
            roundNumber: ev.getInt('round'),
            trackName: ev.getString('track_name'),
            driverId: vencedor.driverId,
            driverName: vencedor.driverName,
            teamId: vencedor.teamId,
            teamName: vencedor.teamName,
            position: 1,
            sourceKey: 'RACE_RESULT_' + ano + '_R' + ev.getInt('round'),
            payload: {
              podium: cls.slice(0, 3).map(function (x) {
                return {
                  driverId: x.driverId,
                  driverName: x.driverName,
                  teamName: x.teamName,
                }
              }),
            },
            publishedAt: race.homologatedAt || undefined,
          })
          if (ok) porTipo.resultados++
        }
      }
    } catch (_) {}

    // -----------------------------------------------------------------
    console.log(
      '[0095] NEWS-BACKFILL-01: ' +
        criadas +
        ' notícias publicadas (novatos ' +
        porTipo.rookies +
        ', aposentadorias ' +
        porTipo.aposentadorias +
        ', transferências ' +
        porTipo.transferencias +
        ', resultados ' +
        porTipo.resultados +
        ').',
    )
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('paddock_news')
      if (!col) return
      const todos = app.findRecordsByFilter('paddock_news', '', '', 500, 0)
      for (let i = 0; i < todos.length; i++) {
        app.delete(todos[i])
      }
    } catch (_) {}
  },
)
