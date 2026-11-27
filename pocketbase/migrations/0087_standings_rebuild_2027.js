/// <reference path="../pb_data/types.d.ts" />
/**
 * Migração 0087: STANDINGS-REBUILD-01 — reconstrução do Mundial 2027 (dz6x70tw5ce3vbr)
 *
 * DIAGNÓSTICO MEDIDO (12/11/2026):
 * `seasons.drivers_standings` da temporada 2027 (pazg1cbqtqpk1tz) estava defasado em
 * relação aos resultados homologados. Comparando a soma das 6 etapas com o que estava
 * gravado, a diferença batia exatamente com a R6 (Miami) — e havia uma anomalia isolada
 * (Rafael Câmara, pil_0013, com 7 pontos a MAIS que a soma real).
 *
 * Sintoma que o dono viu: Gabriel Bortoleto (pil_0009) aparecia com 1 vitória e 57 pts,
 * quando venceu R5 (Jeddah) e R6 (Miami) e soma 76 pts.
 *
 * ESTRATÉGIA: reconstruir do ZERO a partir dos artefatos oficiais — resultado homologado
 * (status HOMOLOGATED) de cada evento com recibo RACE_OFFICIAL EXECUTED. Não corrigir
 * incrementalmente: reconstrução elimina qualquer resíduo histórico (como os 7 pts do
 * Câmara), que é o que 0058 já fazia para outra janela.
 *
 * REGRAS:
 *  - Só pontua evento com homologatedResult.status === 'HOMOLOGATED' E recibo oficial.
 *  - Vitória = winnerDriverId; pódio = podiumDriverIds (listas do próprio artefato).
 *  - Sprint: homologatedSprintResult, quando existir. Hoje NÃO existe em nenhum dos 6
 *    eventos (verificado) — as sprints de Xangai e Miami não foram homologadas como
 *    sessão separada. A migração registra isso no recibo em vez de inventar pontos.
 *  - Identidade: nome do piloto/equipe vem do próprio resultado; se vier como ID cru,
 *    cai no catálogo do banco (drivers/teams). Bloqueia se sobrar identidade não resolvida.
 *  - Idempotente por recibo STANDINGS_REBUILD_2027_<careerId>.
 *
 * NÃO TOCA em: season_events, resultados, contratos, career_state ou standings de 2026.
 */

migrate(
  (app) => {
    const careerId = 'dz6x70tw5ce3vbr'
    const seasonYear = 2027
    const receiptKey = 'STANDINGS_REBUILD_' + seasonYear + '_' + careerId

    // 1. Idempotência
    try {
      const existing = app.findRecordsByFilter(
        'career_receipts',
        'idempotency_key = "' + receiptKey + '"',
        '',
        1,
        0,
      )
      if (existing && existing.length > 0) {
        console.log('[0087] Recibo já existe. Reconstrução já aplicada, pulando.')
        return
      }
    } catch (_) {}

    // 2. Temporada
    const seasons = app.findRecordsByFilter(
      'seasons',
      'career_id = "' + careerId + '" && year = ' + seasonYear,
      '',
      1,
      0,
    )
    if (!seasons || seasons.length === 0) {
      console.log('[0087] Temporada ' + seasonYear + ' não encontrada. Abortando.')
      return
    }
    const season = seasons[0]
    const seasonId = season.id

    // 3. Eventos da temporada
    const events = app.findRecordsByFilter(
      'season_events',
      'season_id = "' + seasonId + '"',
      '+round',
      100,
      0,
    )
    if (!events || events.length === 0) {
      console.log('[0087] Nenhum evento na temporada. Abortando.')
      return
    }

    // 4. Recibos oficiais EXECUTED desta temporada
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
        const key = receipts[i].getString('idempotency_key') || ''
        if (key.indexOf(marker) === 0) {
          const n = parseInt(key.substring(marker.length), 10)
          if (!isNaN(n)) officialRounds[n] = true
        }
      }
    } catch (rErr) {
      console.log('[0087] Aviso ao ler recibos: ' + String(rErr))
    }

    // 5. Catálogo de nomes (fallback para identidade)
    const DRIVER_NAMES = {}
    const TEAM_META = {}
    try {
      const ds = app.findRecordsByFilter('drivers', '', '', 500, 0)
      for (let i = 0; i < ds.length; i++) {
        const id = ds[i].id
        const nm = ds[i].getString('name')
        if (id && nm) DRIVER_NAMES[id] = nm
      }
    } catch (_) {}
    try {
      const ts = app.findRecordsByFilter('teams', '', '', 100, 0)
      for (let i = 0; i < ts.length; i++) {
        const id = ts[i].id
        const nm = ts[i].getString('display_name')
        if (id && nm) TEAM_META[id] = { name: nm, code: ts[i].getString('code') || '' }
      }
    } catch (_) {}

    function nomePiloto(driverId, doResultado) {
      if (
        doResultado &&
        doResultado.indexOf('pil_') !== 0 &&
        doResultado.indexOf('driver_') !== 0 &&
        doResultado.indexOf('gen_') !== 0
      ) {
        return doResultado
      }
      if (DRIVER_NAMES[driverId]) return DRIVER_NAMES[driverId]
      return doResultado || driverId
    }
    function nomeEquipe(teamId, doResultado, codigoDoResultado) {
      if (TEAM_META[teamId]) {
        const m = TEAM_META[teamId]
        return { name: m.name, code: m.code || codigoDoResultado || '' }
      }
      const nm = doResultado || teamId
      let code = codigoDoResultado || ''
      if (!code && nm) code = nm.substring(0, 3).toUpperCase()
      return { name: nm, code: code }
    }

    // 6. Agregação do zero
    const drivers = {}
    const constructors = {}
    const porRodada = []
    const identidadesNaoResolvidas = []

    for (let i = 0; i < events.length; i++) {
      const ev = events[i]
      const round = ev.getInt('round')
      if (!officialRounds[round]) continue

      let results = null
      try {
        results = JSON.parse(ev.getString('results') || '{}')
      } catch (_) {
        results = null
      }
      if (!results) continue

      const race = results.homologatedResult
      if (!race || race.status !== 'HOMOLOGATED') continue

      const classification = race.classification || []
      const teamDoPiloto = {}
      for (let c = 0; c < classification.length; c++) {
        teamDoPiloto[classification[c].driverId] = {
          teamId: classification[c].teamId || '',
          teamName: classification[c].teamName || '',
          teamCode: classification[c].teamCode || '',
        }
      }

      let pontosGP = 0
      for (let c = 0; c < classification.length; c++) {
        const e = classification[c]
        const dId = e.driverId
        if (!dId) continue
        const pts = Number(e.points) || 0
        pontosGP += pts
        const ref = teamDoPiloto[dId] || { teamId: '', teamName: '', teamCode: '' }
        const nm = nomePiloto(dId, e.driverName)
        const tm = nomeEquipe(ref.teamId, ref.teamName, ref.teamCode)
        if (nm.indexOf('pil_') === 0 || nm.indexOf('driver_') === 0) {
          identidadesNaoResolvidas.push({ kind: 'DRIVER', id: dId, round: round })
        }
        const vitoria = dId === race.winnerDriverId ? 1 : 0
        const podio = (race.podiumDriverIds || []).indexOf(dId) >= 0 ? 1 : 0

        if (!drivers[dId]) {
          drivers[dId] = {
            driverId: dId,
            driverName: nm,
            teamId: ref.teamId,
            teamName: tm.name,
            points: 0,
            wins: 0,
            podiums: 0,
          }
        }
        drivers[dId].points += pts
        drivers[dId].wins += vitoria
        drivers[dId].podiums += podio
        if (nm && nm.indexOf('pil_') !== 0) drivers[dId].driverName = nm
        if (ref.teamId) {
          drivers[dId].teamId = ref.teamId
          drivers[dId].teamName = tm.name
        }
      }

      // Construtores: soma por equipe registrada no resultado desta rodada
      for (let c = 0; c < classification.length; c++) {
        const e = classification[c]
        const ref = teamDoPiloto[e.driverId]
        if (!ref || !ref.teamId) continue
        const pts = Number(e.points) || 0
        const tm = nomeEquipe(ref.teamId, ref.teamName, ref.teamCode)
        const vitoria = e.driverId === race.winnerDriverId ? 1 : 0
        const podio = (race.podiumDriverIds || []).indexOf(e.driverId) >= 0 ? 1 : 0
        if (!constructors[ref.teamId]) {
          constructors[ref.teamId] = {
            teamId: ref.teamId,
            teamName: tm.name,
            teamCode: tm.code,
            points: 0,
            wins: 0,
            podiums: 0,
          }
        }
        constructors[ref.teamId].points += pts
        constructors[ref.teamId].wins += vitoria
        constructors[ref.teamId].podiums += podio
        if (tm.code) constructors[ref.teamId].teamCode = tm.code
        if (tm.name && tm.name.indexOf('team_') !== 0) constructors[ref.teamId].teamName = tm.name
      }

      // Sprint (só se realmente homologada)
      const sprint = results.homologatedSprintResult
      let sprintPontuou = false
      if (sprint && sprint.status === 'HOMOLOGATED') {
        const sp = sprint.pointsDistributed || {}
        const ids = Object.keys(sp)
        for (let s = 0; s < ids.length; s++) {
          const dId = ids[s]
          const pts = Number(sp[dId]) || 0
          if (pts <= 0) continue
          sprintPontuou = true
          if (drivers[dId]) drivers[dId].points += pts
          const ref = teamDoPiloto[dId]
          if (ref && ref.teamId && constructors[ref.teamId]) {
            constructors[ref.teamId].points += pts
          }
        }
      }

      porRodada.push({
        round: round,
        eventId: ev.id,
        trackName: ev.getString('track_name'),
        format: ev.getString('weekend_format'),
        pontosGP: pontosGP,
        vencedor: race.winnerDriverId,
        sprintHomologada: Boolean(sprint && sprint.status === 'HOMOLOGATED'),
        sprintPontuou: sprintPontuou,
      })
    }

    if (identidadesNaoResolvidas.length > 0) {
      throw new Error(
        '[0087] Identidades não resolvidas: ' + JSON.stringify(identidadesNaoResolvidas),
      )
    }
    if (porRodada.length === 0) {
      console.log('[0087] Nenhuma rodada oficial pontuável. Abortando sem alterar.')
      return
    }

    // 7. Ordenar (pontos, depois vitórias, depois pódios)
    const listaPilotos = Object.keys(drivers).map(function (k) {
      return drivers[k]
    })
    listaPilotos.sort(function (a, b) {
      return b.points - a.points || b.wins - a.wins || b.podiums - a.podiums
    })
    const listaEquipes = Object.keys(constructors).map(function (k) {
      return constructors[k]
    })
    listaEquipes.sort(function (a, b) {
      return b.points - a.points || b.wins - a.wins || b.podiums - a.podiums
    })

    // 8. Snapshot ANTES (para o recibo e para comparação)
    let antesPilotos = []
    let antesEquipes = []
    try {
      antesPilotos = JSON.parse(season.getString('drivers_standings') || '[]')
    } catch (_) {}
    try {
      antesEquipes = JSON.parse(season.getString('constructors_standings') || '[]')
    } catch (_) {}

    const antesPorPiloto = {}
    for (let i = 0; i < antesPilotos.length; i++) {
      const d = antesPilotos[i]
      if (d && d.driverId) {
        antesPorPiloto[d.driverId] = { points: d.points, wins: d.wins, podiums: d.podiums }
      }
    }
    const deltas = []
    for (let i = 0; i < listaPilotos.length; i++) {
      const d = listaPilotos[i]
      const a = antesPorPiloto[d.driverId]
      if (!a) {
        deltas.push({ driverId: d.driverId, driverName: d.driverName, de: null, para: d.points })
        continue
      }
      if (a.points !== d.points || a.wins !== d.wins || a.podiums !== d.podiums) {
        deltas.push({
          driverId: d.driverId,
          driverName: d.driverName,
          de: a,
          para: { points: d.points, wins: d.wins, podiums: d.podiums },
        })
      }
    }

    // 9. Gravar
    season.set('drivers_standings', listaPilotos)
    season.set('constructors_standings', listaEquipes)
    app.save(season)

    // 10. Recibo com auditoria completa
    const receiptCol = app.findCollectionByNameOrId('career_receipts')
    const rec = new Record(receiptCol)
    rec.set('career_id', careerId)
    rec.set('user_id', season.getString('user_id') || 'system')
    rec.set('action_type', 'STANDINGS_REBUILD')
    rec.set('idempotency_key', receiptKey)
    rec.set('status', 'EXECUTED')
    rec.set('payload', {
      acao: 'STANDINGS_REBUILD_01',
      temporada: seasonYear,
      seasonId: seasonId,
      rodadasConsideradas: porRodada,
      rodadasReconstruidas: porRodada.length,
      deltasAplicados: deltas,
      totalPontosPilotos: listaPilotos.reduce(function (s, d) {
        return s + d.points
      }, 0),
      totalPontosEquipes: listaEquipes.reduce(function (s, c) {
        return s + c.points
      }, 0),
      liderPilotos: listaPilotos.length > 0 ? listaPilotos[0] : null,
      liderEquipes: listaEquipes.length > 0 ? listaEquipes[0] : null,
      executadoEm: new Date().toISOString(),
    })
    app.save(rec)

    console.log(
      '[0087] STANDINGS-REBUILD-01: ' +
        porRodada.length +
        ' rodadas reconstruídas, ' +
        deltas.length +
        ' pilotos com delta. Recibo: ' +
        receiptKey,
    )
  },
  (app) => {
    try {
      const r = app.findRecordsByFilter(
        'career_receipts',
        'idempotency_key = "STANDINGS_REBUILD_2027_dz6x70tw5ce3vbr"',
        '',
        1,
        0,
      )
      if (r && r.length > 0) app.delete(r[0])
    } catch (_) {}
  },
)
