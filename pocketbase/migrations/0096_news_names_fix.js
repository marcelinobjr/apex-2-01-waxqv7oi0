/// <reference path="../pb_data/types.d.ts" />
/**
 * Migração 0096: NEWS-NAMES-01 — corrige nome de equipe e de novato nas notícias
 *
 * PROBLEMA MEDIDO (13/11/2026), depois da 0095 publicar 46 notícias:
 *   headline: "Nick Cassidy assina com team_0010"            <- id cru, não o nome
 *   headline: "gen_38d97d_v0_0006 assina com team_0001"      <- id cru nos dois lados
 *
 * CAUSA: na 0095 o mapa de equipes foi montado com `teams.<id interno>` (ex.: `riccs6neh1sgs0q`),
 * mas os contratos referenciam `team_id` (ex.: `team_0001`). O mapa nunca encontrava a chave e
 * caía no fallback `|| tid`, que é o id cru. O mesmo aconteceu com novatos: `driver_contracts`
 * guarda o id de novato (`gen_...`), que não existe na coleção `drivers` (só no ledger).
 *
 * O QUE FAZ: reescreve `headline`, `body`, `team_name` e `driver_name` das notícias existentes,
 * usando três fontes na ordem: `teams.team_id` -> `drivers.driver_id` -> `generatedRookies`.
 * Não cria nem apaga notícia; não toca em dado esportivo.
 */

migrate(
  (app) => {
    const careerId = 'dz6x70tw5ce3vbr'

    // ---- mapas corretos ----
    const nomeTime = {}
    try {
      const times = app.findRecordsByFilter('teams', '', '', 300, 0)
      for (let i = 0; i < times.length; i++) {
        const t = times[i]
        const nome = t.getString('display_name')
        const tid = t.getString('team_id')
        if (!nome) continue
        if (tid) nomeTime[tid] = nome
        nomeTime[t.id] = nome
      }
    } catch (_) {}

    const nomePiloto = {}
    try {
      const drvs = app.findRecordsByFilter('drivers', '', '', 500, 0)
      for (let i = 0; i < drvs.length; i++) {
        const d = drvs[i]
        const nome = d.getString('display_name')
        const did = d.getString('driver_id')
        if (!nome) continue
        if (did) nomePiloto[did] = nome
        nomePiloto[d.id] = nome
      }
    } catch (_) {}

    try {
      const states = app.findRecordsByFilter(
        'career_state',
        'career_id = "' + careerId + '"',
        '',
        1,
        0,
      )
      if (states && states.length > 0) {
        const ledger = JSON.parse(states[0].getString('contracts_ledger') || '{}')
        const rookies = Array.isArray(ledger.generatedRookies) ? ledger.generatedRookies : []
        for (let i = 0; i < rookies.length; i++) {
          const r = rookies[i] || {}
          if (r.id && (r.nome || r.driverName)) {
            nomePiloto[r.id] = r.nome || r.driverName
          }
        }
      }
    } catch (_) {}

    const noticias = app.findRecordsByFilter(
      'paddock_news',
      'career_id = "' + careerId + '"',
      '',
      500,
      0,
    )

    let corrigidas = 0
    const exemplos = []

    for (let i = 0; i < noticias.length; i++) {
      const n = noticias[i]
      let mexeu = false

      const driverId = n.getString('driver_id')
      const teamId = n.getString('team_id')
      const nomeD = driverId ? nomePiloto[driverId] : ''
      const nomeT = teamId ? nomeTime[teamId] : ''

      // 1. team_name
      if (teamId && nomeT && n.getString('team_name') !== nomeT) {
        n.set('team_name', nomeT)
        mexeu = true
      }
      // 2. driver_name
      if (driverId && nomeD && n.getString('driver_name') !== nomeD) {
        n.set('driver_name', nomeD)
        mexeu = true
      }

      // 3. headline — remonta as duas frases que usam os nomes
      const headline = n.getString('headline')
      const tipo = n.getString('news_type')

      if (tipo === 'TRANSFER' && nomeD && nomeT) {
        const nova = nomeD + ' assina com ' + nomeT
        if (nova !== headline) {
          n.set('headline', nova)
          mexeu = true
          if (exemplos.length < 4) exemplos.push(headline + ' -> ' + nova)
        }
      }

      if (tipo === 'RETIREMENT' && nomeD) {
        const nova = nomeD + ' anuncia aposentadoria'
        if (nova !== headline) {
          n.set('headline', nova)
          mexeu = true
        }
      }

      // 4. body de transferência cita apenas cargo; o de corrida cita pódio com nomes possíveis
      // de id cru. Corrige ids crus que tenham sobrado no corpo.
      const body = n.getString('body')
      if (body && body.indexOf('gen_') >= 0) {
        const partes = body.split(' · ')
        const partesCorrigidas = partes.map(function (p) {
          return nomePiloto[p.trim()] || p.trim()
        })
        const novoBody = partesCorrigidas.join(' · ')
        if (novoBody !== body) {
          n.set('body', novoBody)
          mexeu = true
        }
      }

      if (mexeu) {
        app.save(n)
        corrigidas++
      }
    }

    console.log(
      '[0096] NEWS-NAMES-01: ' + corrigidas + ' de ' + noticias.length + ' notícias corrigidas.',
    )
    if (exemplos.length > 0) {
      console.log('[0096] exemplos: ' + JSON.stringify(exemplos))
    }
  },
  (app) => {
    // Sem rollback: reescrever nomes errados de volta não traz valor.
  },
)
