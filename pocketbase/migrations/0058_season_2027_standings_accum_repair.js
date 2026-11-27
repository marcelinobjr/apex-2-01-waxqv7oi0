/// <reference path="../pb_data/types.d.ts" />
/**
 * Migração 0058: STANDINGS-ACCUM-01 — Repair da temporada 2027 (carreira dz6x70tw5ce3vbr).
 *
 * Contexto: A homologação da rodada 3 (Suzuka) em 2027 sobrescreveu as classificações
 * acumuladas do Mundial (Pilotos e Construtores) com os pontos isolados da R3.
 *
 * Esta migração:
 * 1. Identifica os eventos oficiais de 2027 (com homologatedResult e recibo oficial RACE_OFFICIAL).
 * 2. Reconstrói canonicamente do zero a pontuação de pilotos e construtores somando
 *    R1 (Austrália) + R2 (Xangai, com Sprint) + R3 (Suzuka).
 * 3. Valida identidades canônicas de pilotos e equipes (bloqueia se UNRESOLVED_IDENTITY).
 * 4. Aplica a atualização atômica de drivers_standings e constructors_standings.
 * 5. Registra recibo idempotente: SEASON_2027_STANDINGS_ACCUM_REPAIR_dz6x70tw5ce3vbr.
 *
 * Compatível com Goja / PocketBase JS VM:
 * - Sem import/export/require
 * - Usa migrate((app) => { ... }, (app) => { ... })
 * - $app.findRecordById, $app.findRecordsByFilter, $app.save
 */

migrate(
  (app) => {
    const careerId = 'dz6x70tw5ce3vbr'
    const receiptKey = 'SEASON_2027_STANDINGS_ACCUM_REPAIR_dz6x70tw5ce3vbr'

    // 1. Guard de idempotência
    try {
      const existingReceipts = app.findRecordsByFilter(
        'career_receipts',
        'idempotency_key = "' + receiptKey + '"',
        '',
        1,
        0,
      )
      if (existingReceipts && existingReceipts.length > 0) {
        console.log('[0058] Migração já aplicada anteriormente com receipt:', receiptKey)
        return
      }
    } catch (e) {
      // continua se a busca falhar
    }

    // 2. Carregar temporada 2027 da carreira oficial
    const seasons = app.findRecordsByFilter(
      'seasons',
      'career_id = "' + careerId + '" && year = 2027',
      '',
      1,
      0,
    )
    if (!seasons || seasons.length === 0) {
      console.log(
        '[0058] Nenhuma temporada 2027 encontrada para carreira ' + careerId + '; ignorando.',
      )
      return
    }

    const season = seasons[0]
    const seasonId = season.id

    // 3. Carregar todos os eventos da temporada 2027
    const events = app.findRecordsByFilter(
      'season_events',
      'season_id = "' + seasonId + '"',
      '+round',
      100,
      0,
    )
    if (!events || events.length === 0) {
      console.log('[0058] Nenhum evento encontrado para temporada ' + seasonId)
      return
    }

    // 4. Carregar recibos oficiais de corrida para 2027
    const officialReceipts = app.findRecordsByFilter(
      'career_receipts',
      'career_id = "' +
        careerId +
        '" && idempotency_key ~ "RACE_OFFICIAL_' +
        careerId +
        '_' +
        seasonId +
        '_R"',
      '+created',
      100,
      0,
    )

    const officialRounds = {}
    if (officialReceipts && officialReceipts.length > 0) {
      for (let i = 0; i < officialReceipts.length; i++) {
        const r = officialReceipts[i]
        const st = r.getString('status')
        if (st !== 'EXECUTED') continue
        const key = r.getString('idempotency_key') || ''
        const marker = 'RACE_OFFICIAL_' + careerId + '_' + seasonId + '_R'
        if (key.indexOf(marker) === 0) {
          const roundPart = key.substring(marker.length)
          const rNum = parseInt(roundPart, 10)
          if (!isNaN(rNum)) {
            officialRounds[rNum] = true
          }
        }
      }
    }

    // Mapeamento canônico estrito de pilotos e equipes (Drivers e Teams do APEX GP Manager 2.0)
    const DRIVER_CATALOG = {
      pil_0001: 'Lewis Hamilton',
      pil_0010: 'Pierre Gasly',
      pil_0011: 'Sergio Pérez',
      pil_0012: 'Kimi Antonelli',
      pil_0018: 'Lance Stroll',
      pil_0020: 'Kevin Magnussen',
      pil_0022: 'Yuki Tsunoda',
      pil_0023: 'Alexander Albon',
      pil_0024: 'Zhou Guanyu',
      pil_0027: 'Nico Hülkenberg',
      pil_0031: 'Esteban Ocon',
      pil_0044: 'Liam Lawson',
      pil_0048: 'Charles Leclerc',
      pil_0055: 'Oliver Bearman',
      pil_0057: 'Lando Norris',
      pil_0063: 'George Russell',
      pil_0070: 'Carlos Sainz',
      pil_0077: 'Valtteri Bottas',
      pil_0078: 'Max Verstappen',
      pil_0081: 'Oscar Piastri',
      pil_0087: 'Isack Hadjar',
      pil_0088: 'Gabriel Bortoleto',
      pil_0099: 'Franco Colapinto',
    }

    const TEAM_CATALOG = {
      team_0001: { name: 'Mercedes', code: 'MER' },
      team_0002: { name: 'McLaren', code: 'MCL' },
      team_0003: { name: 'Ferrari', code: 'FER' },
      team_0004: { name: 'Red Bull Racing', code: 'RBR' },
      team_0005: { name: 'Aston Martin', code: 'AMR' },
      team_0006: { name: 'Audi', code: 'AUD' },
      team_0007: { name: 'Williams', code: 'WIL' },
      team_0008: { name: 'Racing Bulls', code: 'RBU' },
      team_0009: { name: 'Haas', code: 'HAA' },
      team_0010: { name: 'Alpine', code: 'ALP' },
      team_0019: { name: 'Toyota', code: 'TOY' },
      team_0027: { name: 'Sauber', code: 'SAU' },
    }

    // Carregar pilotos/equipes customizados do banco se existirem
    try {
      const dbDrivers = app.findRecordsByFilter('drivers', '', '', 200, 0)
      if (dbDrivers) {
        for (let d = 0; d < dbDrivers.length; d++) {
          const rec = dbDrivers[d]
          const id = rec.id || rec.getString('id')
          const name = rec.getString('name')
          if (id && name) DRIVER_CATALOG[id] = name
        }
      }
    } catch (_) {}

    try {
      const dbTeams = app.findRecordsByFilter('teams', '', '', 100, 0)
      if (dbTeams) {
        for (let t = 0; t < dbTeams.length; t++) {
          const rec = dbTeams[t]
          const id = rec.id || rec.getString('id')
          const name = rec.getString('name')
          const code = rec.getString('code') || rec.getString('short_name') || ''
          if (id && name) {
            TEAM_CATALOG[id] = {
              name: name,
              code: code || (TEAM_CATALOG[id] ? TEAM_CATALOG[id].code : ''),
            }
          }
        }
      }
    } catch (_) {}

    const resolveDriverName = function (driverId, fallback) {
      if (DRIVER_CATALOG[driverId]) return DRIVER_CATALOG[driverId]
      if (fallback && fallback.indexOf('pil_') !== 0 && fallback.indexOf('driver_') !== 0)
        return fallback
      return driverId
    }

    const resolveTeam = function (teamId, fallbackName, fallbackCode) {
      const cat = TEAM_CATALOG[teamId]
      let name = cat ? cat.name : fallbackName || teamId
      let code = cat ? cat.code : fallbackCode || ''
      if (!code && name) {
        code = name.substring(0, 3).toUpperCase()
      }
      return { name: name, code: code }
    }

    // 5. Agregação canônica
    const driversMap = {}
    const constructorsMap = {}
    const eventsConsidered = []
    const unresolvedIdentities = []

    for (let eIdx = 0; eIdx < events.length; eIdx++) {
      const ev = events[eIdx]
      const evRound = ev.getInt('round')
      let results = null
      try {
        results = JSON.parse(ev.getString('results') || '{}')
      } catch (_) {
        results = {}
      }

      const race = results ? results.homologatedResult : null
      const isOfficial = Boolean(officialRounds[evRound])

      if (!race || race.status !== 'HOMOLOGATED' || !isOfficial) {
        continue
      }

      const classification = race.classification || []
      const driverTeamByRound = {}

      for (let c = 0; c < classification.length; c++) {
        const entry = classification[c]
        driverTeamByRound[entry.driverId] = {
          teamId: entry.teamId || '',
          teamName: entry.teamName || '',
          teamCode: entry.teamCode || '',
        }
      }

      // Pontos do GP
      let raceScored = false
      for (let c = 0; c < classification.length; c++) {
        const entry = classification[c]
        const pts = Number(entry.points) || 0
        if (pts > 0) raceScored = true
        const teamRef = driverTeamByRound[entry.driverId] || {
          teamId: '',
          teamName: '',
          teamCode: '',
        }
        const dName = resolveDriverName(entry.driverId, entry.driverName)
        const tMeta = resolveTeam(teamRef.teamId, teamRef.teamName, teamRef.teamCode)

        if (dName.indexOf('pil_') === 0 || dName.indexOf('driver_') === 0) {
          unresolvedIdentities.push({ kind: 'DRIVER', id: entry.driverId, round: evRound })
        }
        if (teamRef.teamId && tMeta.name.indexOf('team_') === 0) {
          unresolvedIdentities.push({ kind: 'TEAM', id: teamRef.teamId, round: evRound })
        }

        const isWin = entry.driverId === race.winnerDriverId ? 1 : 0
        const isPod = (race.podiumDriverIds || []).indexOf(entry.driverId) >= 0 ? 1 : 0

        if (!driversMap[entry.driverId]) {
          driversMap[entry.driverId] = {
            driverId: entry.driverId,
            driverName: dName,
            teamId: teamRef.teamId,
            teamName: tMeta.name,
            points: pts,
            wins: isWin,
            podiums: isPod,
          }
        } else {
          driversMap[entry.driverId].points += pts
          driversMap[entry.driverId].wins += isWin
          driversMap[entry.driverId].podiums += isPod
          if (dName && dName.indexOf('pil_') !== 0) {
            driversMap[entry.driverId].driverName = dName
          }
        }
      }

      // Pontos do Construtor para este GP (baseado na equipe REGISTRADA NO RESULTADO)
      const countedTeams = {}
      for (let c = 0; c < classification.length; c++) {
        const entry = classification[c]
        const teamRef = driverTeamByRound[entry.driverId]
        if (!teamRef || !teamRef.teamId) continue
        const tId = teamRef.teamId
        const pts = Number(entry.points) || 0
        const isWin = entry.driverId === race.winnerDriverId ? 1 : 0
        const isPod = (race.podiumDriverIds || []).indexOf(entry.driverId) >= 0 ? 1 : 0
        const tMeta = resolveTeam(tId, teamRef.teamName, teamRef.teamCode)

        if (!constructorsMap[tId]) {
          constructorsMap[tId] = {
            teamId: tId,
            teamName: tMeta.name,
            teamCode: tMeta.code,
            points: pts,
            wins: isWin,
            podiums: isPod,
          }
        } else {
          constructorsMap[tId].points += pts
          constructorsMap[tId].wins += isWin
          constructorsMap[tId].podiums += isPod
          if (tMeta.code) constructorsMap[tId].teamCode = tMeta.code
          if (tMeta.name && tMeta.name.indexOf('team_') !== 0)
            constructorsMap[tId].teamName = tMeta.name
        }
      }

      // Pontos da Sprint (se houver)
      const sprint = results ? results.homologatedSprintResult : null
      let sprintScored = false
      if (sprint && sprint.status === 'HOMOLOGATED') {
        sprintScored = true
        const sprintPoints = sprint.pointsDistributed || {}
        const driverIds = Object.keys(sprintPoints)
        for (let s = 0; s < driverIds.length; s++) {
          const dId = driverIds[s]
          const sPts = Number(sprintPoints[dId]) || 0
          if (sPts <= 0) continue
          const teamRef = driverTeamByRound[dId] || { teamId: '', teamName: '', teamCode: '' }
          const tMeta = resolveTeam(teamRef.teamId, teamRef.teamName, teamRef.teamCode)

          if (driversMap[dId]) {
            driversMap[dId].points += sPts
          }
          if (teamRef.teamId && constructorsMap[teamRef.teamId]) {
            constructorsMap[teamRef.teamId].points += sPts
          }
        }
      }

      eventsConsidered.push({
        eventId: ev.id,
        round: evRound,
        trackName: ev.getString('track_name') || race.trackName || '',
        raceScored: raceScored,
        sprintScored: sprintScored,
      })
    }

    if (unresolvedIdentities.length > 0) {
      throw new Error(
        '[0058] UNRESOLVED_IDENTITY detectada no repair de 2027: ' +
          JSON.stringify(unresolvedIdentities),
      )
    }

    if (eventsConsidered.length === 0) {
      console.log('[0058] Nenhum evento oficial considerado para o repair; mantendo dados.')
      return
    }

    // Ordenar tabelas
    const driversList = Object.keys(driversMap).map((k) => driversMap[k])
    driversList.sort((a, b) => b.points - a.points || b.wins - a.wins)

    const constructorsList = Object.keys(constructorsMap).map((k) => constructorsMap[k])
    constructorsList.sort((a, b) => b.points - a.points || b.wins - a.wins)

    // Snapshot para auditoria
    let prevDrivers = []
    let prevConstructors = []
    try {
      prevDrivers = JSON.parse(season.getString('drivers_standings') || '[]')
      prevConstructors = JSON.parse(season.getString('constructors_standings') || '[]')
    } catch (_) {}

    const auditSnapshot = {
      seasonId: seasonId,
      year: 2027,
      previousDriversStandings: prevDrivers,
      previousConstructorsStandings: prevConstructors,
      rebuiltDriversStandings: driversList,
      rebuiltConstructorsStandings: constructorsList,
      eventsConsidered: eventsConsidered,
      totals: {
        driversPoints: driversList.reduce((acc, d) => acc + d.points, 0),
        constructorsPoints: constructorsList.reduce((acc, c) => acc + c.points, 0),
        roundsCount: eventsConsidered.length,
      },
    }

    // Salvar na temporada
    season.set('drivers_standings', driversList)
    season.set('constructors_standings', constructorsList)
    app.save(season)

    // Gravar recibo oficial idempotente
    const receiptCol = app.findCollectionByNameOrId('career_receipts')
    const receiptRec = new Record(receiptCol)
    receiptRec.set('career_id', careerId)
    receiptRec.set('user_id', season.getString('user_id') || 'system')
    receiptRec.set('action_type', 'SEASON_STANDINGS_ACCUM_REPAIR')
    receiptRec.set('idempotency_key', receiptKey)
    receiptRec.set('status', 'EXECUTED')
    receiptRec.set('payload', auditSnapshot)
    app.save(receiptRec)

    console.log(
      '[0058] Sucesso: Mundial 2027 reparado com ' +
        eventsConsidered.length +
        ' rodadas. Recibo: ' +
        receiptKey,
    )
  },
  (app) => {
    // Rollback / down (não destrutivo)
    const receiptKey = 'SEASON_2027_STANDINGS_ACCUM_REPAIR_dz6x70tw5ce3vbr'
    try {
      const receipts = app.findRecordsByFilter(
        'career_receipts',
        'idempotency_key = "' + receiptKey + '"',
        '',
        1,
        0,
      )
      if (receipts && receipts.length > 0) {
        app.delete(receipts[0])
      }
    } catch (_) {}
  },
)
