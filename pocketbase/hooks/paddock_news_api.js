/// <reference path="../pb_data/types.d.ts" />
/**
 * paddock_news_api.js — APEX GP Manager 2.0
 * TICKET: NEWS-04 (13/11/2026)
 *
 * Garante o pedido do dono: "toda temporada nova tem que surgir novos pilotos e isto tem que
 * aparecer nas notícias, assim como aposentadorias e transferências".
 *
 * Duas partes, ambas inline (escopo de callback do JSVM — nada de função de topo):
 *
 *  1. ROTA  POST /backend/v1/news/backfill { careerId }
 *     Varre o que já aconteceu e publica o que faltar. Idempotente por `source_key`.
 *
 *  2. HOOK  onRecordAfterUpdateSuccess em `careers`
 *     Quando `current_year` muda (virada de temporada), publica automaticamente a safra de
 *     novatos, as aposentadorias e as transferências da temporada que começou. É isto que faz
 *     a notícia aparecer sozinha, sem depender de migração nem de clique.
 *
 * Nada é inventado: cada notícia nasce de um fato gravado (`generatedRookies`,
 * `driverLifecycles`, `driver_contracts`, `season_events.results`).
 */

// ---------------------------------------------------------------------------
// A função de publicação é repetida nas duas partes porque callbacks do JSVM
// rodam em escopos separados: uma função declarada fora não é visível dentro.
// ---------------------------------------------------------------------------

routerAdd(
  'POST',
  '/backend/v1/news/backfill',
  (c) => {
    const body = c.requestInfo().body || {}
    const careerId = String(body.careerId || '').trim()
    if (!careerId) return c.json(400, { error: 'careerId é obrigatório' })

    const career = $app.findRecordById('careers', careerId)
    const userId = career.getString('user_id')
    const anoCorrente = career.getInt('current_year') || 2026
    const newsCol = $app.findCollectionByNameOrId('paddock_news')
    let criadas = 0

    const publicar = (d) => {
      try {
        const ja = $app.findRecordsByFilter(
          'paddock_news',
          'career_id = "' + careerId + '" && source_key = "' + d.sourceKey + '"',
          '',
          1,
          0,
        )
        if (ja && ja.length > 0) return false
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
      $app.save(rec)
      criadas++
      return true
    }

    // --- mapas de nome corretos (teams usa team_id, não o id interno) ---
    const nomeTime = {}
    try {
      const times = $app.findRecordsByFilter('teams', '', '', 300, 0)
      for (let i = 0; i < times.length; i++) {
        const n = times[i].getString('display_name')
        const tid = times[i].getString('team_id')
        if (n && tid) nomeTime[tid] = n
        if (n) nomeTime[times[i].id] = n
      }
    } catch (_) {}

    const nomePiloto = {}
    try {
      const drvs = $app.findRecordsByFilter('drivers', '', '', 500, 0)
      for (let i = 0; i < drvs.length; i++) {
        const n = drvs[i].getString('display_name')
        const did = drvs[i].getString('driver_id')
        if (n && did) nomePiloto[did] = n
        if (n) nomePiloto[drvs[i].id] = n
      }
    } catch (_) {}

    let ledger = {}
    try {
      const states = $app.findRecordsByFilter(
        'career_state',
        'career_id = "' + careerId + '"',
        '',
        1,
        0,
      )
      if (states && states.length > 0) {
        ledger = JSON.parse(states[0].getString('contracts_ledger') || '{}')
      }
    } catch (_) {}

    const rookies = Array.isArray(ledger.generatedRookies) ? ledger.generatedRookies : []
    for (let i = 0; i < rookies.length; i++) {
      const r = rookies[i] || {}
      if (r.id && (r.nome || r.driverName)) nomePiloto[r.id] = r.nome || r.driverName
    }

    // --- 1. safras de novatos ---
    const porAno = {}
    for (let i = 0; i < rookies.length; i++) {
      const r = rookies[i] || {}
      const ano = r.generationSeasonYear
      if (!ano) continue
      if (!porAno[ano]) porAno[ano] = []
      porAno[ano].push(r)
    }
    const anos = Object.keys(porAno)
    for (let a = 0; a < anos.length; a++) {
      const ano = Number(anos[a])
      const lista = porAno[anos[a]]
      const nomes = lista.map((r) => r.nome || r.driverName || r.id).slice(0, 6)
      const total = lista.length
      publicar({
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
        payload: { total: total },
      })
    }

    // --- 2. aposentadorias ---
    const lifecycles = ledger.driverLifecycles || {}
    const idsLc = Object.keys(lifecycles)
    for (let i = 0; i < idsLc.length; i++) {
      const id = idsLc[i]
      const lc = lifecycles[id] || {}
      if (lc.status !== 'RETIRED') continue
      const nome = nomePiloto[id] || id
      publicar({
        seasonYear: anoCorrente,
        category: 'F1',
        newsType: 'RETIREMENT',
        severity: 'DESTAQUE',
        headline: nome + ' anuncia aposentadoria',
        body: 'Encerra a carreira nas pistas. O assento fica livre no mercado de pilotos.',
        driverId: id,
        driverName: nome,
        sourceKey: 'RETIREMENT_' + id,
      })
    }

    // --- 3. transferências ---
    try {
      const contratos = $app.findRecordsByFilter(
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
        const nome = nomePiloto[did] || did
        const nomeT = nomeTime[tid] || tid
        publicar({
          seasonYear: anoCorrente,
          category: 'F1',
          newsType: 'TRANSFER',
          severity: 'NORMAL',
          headline: nome + ' assina com ' + nomeT,
          body:
            role === 'RESERVE'
              ? 'Chega como piloto reserva da equipe.'
              : 'Assume o cockpit titular da equipe.',
          driverId: did,
          driverName: nome,
          teamId: tid,
          teamName: nomeT,
          sourceKey: 'TRANSFER_' + c.id,
        })
      }
    } catch (_) {}

    // --- 4. resultados de GP homologados ---
    try {
      const seasons = $app.findRecordsByFilter(
        'seasons',
        'career_id = "' + careerId + '"',
        '-year',
        20,
        0,
      )
      for (let s = 0; s < seasons.length; s++) {
        const season = seasons[s]
        const ano = season.getInt('year')
        const eventos = $app.findRecordsByFilter(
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
          const v = cls[0]
          publicar({
            seasonYear: ano,
            category: 'F1',
            newsType: 'RACE_RESULT',
            severity: 'DESTAQUE',
            headline:
              nomePiloto[v.driverId] || v.driverName || v.driverId
                ? (nomePiloto[v.driverId] || v.driverName || v.driverId) +
                  ' vence em ' +
                  (ev.getString('track_name') || '')
                : 'Resultado homologado',
            body:
              'Pódio: ' +
              cls
                .slice(0, 3)
                .map((x) => nomePiloto[x.driverId] || x.driverName || x.driverId)
                .join(' · '),
            roundNumber: ev.getInt('round'),
            trackName: ev.getString('track_name'),
            driverId: v.driverId,
            driverName: nomePiloto[v.driverId] || v.driverName || v.driverId,
            teamId: v.teamId,
            teamName: nomeTime[v.teamId] || v.teamName || '',
            position: 1,
            sourceKey: 'RACE_RESULT_' + ano + '_R' + ev.getInt('round'),
            publishedAt: race.homologatedAt || undefined,
          })
        }
      }
    } catch (_) {}

    return c.json(200, { ok: true, criadas: criadas })
  },
  $apis.requireRecordAuth(),
)

// ---------------------------------------------------------------------------
// VIRADA DE TEMPORADA: gera as notícias da temporada nova automaticamente.
// Dispara quando `careers.current_year` muda — é o momento em que a safra de
// novatos é gerada, pilotos se aposentam e o mercado se move.
// ---------------------------------------------------------------------------
onRecordAfterUpdateSuccess((e) => {
  // NEWS-04: `e.next()` OBRIGATÓRIO. Sem ele o PocketBase avisa que os handlers seguintes e o
  // update em tempo real dos clientes conectados nunca rodam. O trabalho é feito e a cadeia
  // continua mesmo se algo falhar aqui dentro.
  try {
    const rec = e.record
    let anoAntes = 0
    try {
      const orig = rec.original()
      anoAntes = orig ? orig.getInt('current_year') : 0
    } catch (_) {
      anoAntes = 0
    }
    const anoDepois = rec.getInt('current_year')
    if (!anoDepois || anoDepois === anoAntes) return

    const careerId = rec.id
    const userId = rec.getString('user_id')
    const newsCol = $app.findCollectionByNameOrId('paddock_news')

    const publicar = (d) => {
      try {
        const ja = $app.findRecordsByFilter(
          'paddock_news',
          'career_id = "' + careerId + '" && source_key = "' + d.sourceKey + '"',
          '',
          1,
          0,
        )
        if (ja && ja.length > 0) return false
      } catch (_) {}
      const novo = new Record(newsCol)
      novo.set('career_id', careerId)
      novo.set('user_id', userId)
      novo.set('season_year', d.seasonYear)
      novo.set('category', d.category)
      novo.set('news_type', d.newsType)
      novo.set('headline', d.headline)
      if (d.body) novo.set('body', d.body)
      if (d.driverId) novo.set('driver_id', d.driverId)
      if (d.driverName) novo.set('driver_name', d.driverName)
      if (d.teamId) novo.set('team_id', d.teamId)
      if (d.teamName) novo.set('team_name', d.teamName)
      novo.set('severity', d.severity || 'NORMAL')
      novo.set('source_key', d.sourceKey)
      novo.set('published_at', new Date().toISOString())
      $app.save(novo)
      return true
    }

    const nomePiloto = {}
    try {
      const drvs = $app.findRecordsByFilter('drivers', '', '', 500, 0)
      for (let i = 0; i < drvs.length; i++) {
        const n = drvs[i].getString('display_name')
        const did = drvs[i].getString('driver_id')
        if (n && did) nomePiloto[did] = n
      }
    } catch (_) {}

    const nomeTime = {}
    try {
      const times = $app.findRecordsByFilter('teams', '', '', 300, 0)
      for (let i = 0; i < times.length; i++) {
        const n = times[i].getString('display_name')
        const tid = times[i].getString('team_id')
        if (n && tid) nomeTime[tid] = n
      }
    } catch (_) {}

    let ledger = {}
    try {
      const states = $app.findRecordsByFilter(
        'career_state',
        'career_id = "' + careerId + '"',
        '',
        1,
        0,
      )
      if (states && states.length > 0) {
        ledger = JSON.parse(states[0].getString('contracts_ledger') || '{}')
      }
    } catch (_) {}

    const rookies = Array.isArray(ledger.generatedRookies) ? ledger.generatedRookies : []
    for (let i = 0; i < rookies.length; i++) {
      const r = rookies[i] || {}
      if (r.id && (r.nome || r.driverName)) nomePiloto[r.id] = r.nome || r.driverName
    }

    // Notícia da virada
    publicar({
      seasonYear: anoDepois,
      category: 'GERAL',
      newsType: 'GENERAL',
      severity: 'DESTAQUE',
      headline: 'Temporada ' + anoDepois + ' começa no paddock',
      body:
        'Encerrada a temporada ' +
        (anoAntes || anoDepois - 1) +
        '. O mercado abre, a safra de ' +
        'novatos chega e as equipes se reposicionam para o novo ano.',
      sourceKey: 'SEASON_START_' + anoDepois,
    })

    // Safra de novatos do ano novo
    const novatosDoAno = rookies.filter((r) => r.generationSeasonYear === anoDepois)
    if (novatosDoAno.length > 0) {
      const nomes = novatosDoAno.map((r) => r.nome || r.driverName || r.id).slice(0, 6)
      publicar({
        seasonYear: anoDepois,
        category: 'GERAL',
        newsType: 'ROOKIE_BATCH',
        severity: 'DESTAQUE',
        headline:
          novatosDoAno.length === 1
            ? nomes[0] + ' é o novo nome da safra ' + anoDepois
            : 'Safra ' +
              anoDepois +
              ': ' +
              novatosDoAno.length +
              ' novos pilotos chegam ao automobilismo',
        body:
          'A safra ' +
          anoDepois +
          ' traz ' +
          novatosDoAno.length +
          ' novatos: ' +
          nomes.join(', ') +
          (novatosDoAno.length > 6 ? ' e outros ' + (novatosDoAno.length - 6) + '.' : '.'),
        sourceKey: 'ROOKIE_BATCH_' + anoDepois,
      })
    }

    // Aposentadorias
    const lifecycles = ledger.driverLifecycles || {}
    const idsLc = Object.keys(lifecycles)
    for (let i = 0; i < idsLc.length; i++) {
      const id = idsLc[i]
      const lc = lifecycles[id] || {}
      if (lc.status !== 'RETIRED') continue
      const nome = nomePiloto[id] || id
      publicar({
        seasonYear: anoDepois,
        category: 'F1',
        newsType: 'RETIREMENT',
        severity: 'DESTAQUE',
        headline: nome + ' anuncia aposentadoria',
        body: 'Encerra a carreira nas pistas. O assento fica livre no mercado de pilotos.',
        driverId: id,
        driverName: nome,
        sourceKey: 'RETIREMENT_' + id,
      })
    }

    // Transferências da temporada nova
    try {
      const contratos = $app.findRecordsByFilter(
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
        const nome = nomePiloto[did] || did
        const nomeT = nomeTime[tid] || tid
        publicar({
          seasonYear: anoDepois,
          category: 'F1',
          newsType: 'TRANSFER',
          severity: 'NORMAL',
          headline: nome + ' assina com ' + nomeT,
          body:
            role === 'RESERVE'
              ? 'Chega como piloto reserva da equipe.'
              : 'Assume o cockpit titular da equipe.',
          driverId: did,
          driverName: nome,
          teamId: tid,
          teamName: nomeT,
          sourceKey: 'TRANSFER_' + c.id,
        })
      }
    } catch (_) {}
  } catch (err) {
    console.log('[NEWS-04] Falha ao publicar notícias da virada de temporada: ' + String(err))
  } finally {
    // A cadeia do PocketBase SEMPRE continua, mesmo com erro na publicação.
    e.next()
  }
}, 'careers')
