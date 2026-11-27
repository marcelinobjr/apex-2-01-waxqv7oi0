// pocketbase/migrations/0059_season_2027_sauber_audi_repair.js
// APEX GP MANAGER — REPAIR DEFINITIVO SAUBER/AUDI 2027.
// Corrige o catálogo trocado na migração 0058 (onde team_0010 foi chamado de Sauber e team_0006 de Alpine).
//
// Regras canônicas e invioláveis:
// - team_0006: Audi (AUD)
// - team_0010: Alpine (ALP)
// - team_0027: Sauber (SAU) — preservada no catálogo histórico, mas fora do grid F1 2027
// - team_0008: Racing Bulls (RBU)
// - team_0009: Haas (HAA)
// - team_0019: Toyota (TOY)
//
// Rebuild canônico atômico e idempotente para a temporada 2027 (dz6x70tw5ce3vbr).

migrate(
  (app) => {
    const careerId = 'dz6x70tw5ce3vbr'
    const receiptKey = 'SEASON_2027_SAUBER_AUDI_REPAIR_' + careerId

    // 1. Guard de idempotência estrita
    try {
      const existing = app.findFirstRecordByFilter(
        'career_receipts',
        'idempotency_key = "' + receiptKey + '"',
      )
      if (existing) {
        console.log('[0059] Recibo ' + receiptKey + ' já existe. Migração já aplicada, pulando.')
        return
      }
    } catch (_) {}

    // 2. Carregar temporada 2027
    let season = null
    try {
      season = app.findFirstRecordByFilter(
        'seasons',
        'career_id = "' + careerId + '" && year = 2027',
      )
    } catch (_) {}

    if (!season) {
      console.log('[0059] Temporada 2027 da carreira ' + careerId + ' não encontrada.')
      return
    }

    const seasonId = season.id

    // 3. Grid oficial autorizado da F1 2027 (11 equipes canônicas)
    const GRID_2027_TEAM_IDS = {
      team_0001: true, // Mercedes
      team_0002: true, // McLaren
      team_0003: true, // Ferrari
      team_0004: true, // Red Bull Racing
      team_0005: true, // Aston Martin
      team_0006: true, // Audi
      team_0007: true, // Williams
      team_0008: true, // Racing Bulls
      team_0009: true, // Haas
      team_0010: true, // Alpine
      team_0019: true, // Toyota
    }

    // Catálogo canônico estrito F1 (alinhado com src/data/game.ts e coleções PB)
    const CANONICAL_TEAMS = {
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

    const CANONICAL_DRIVERS = {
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

    // Carregar customizados da tabela teams se existirem
    try {
      const dbTeams = app.findRecordsByFilter('teams', '', '', 100, 0)
      if (dbTeams) {
        for (let t = 0; t < dbTeams.length; t++) {
          const rec = dbTeams[t]
          const id = rec.getString('team_id') || rec.id
          const name = rec.getString('display_name') || rec.getString('name')
          const code = rec.getString('code')
          if (id && name) {
            CANONICAL_TEAMS[id] = {
              name: name,
              code: code || (CANONICAL_TEAMS[id] ? CANONICAL_TEAMS[id].code : ''),
            }
          }
        }
      }
    } catch (_) {}

    // Carregar customizados da tabela drivers se existirem
    try {
      const dbDrivers = app.findRecordsByFilter('drivers', '', '', 200, 0)
      if (dbDrivers) {
        for (let d = 0; d < dbDrivers.length; d++) {
          const rec = dbDrivers[d]
          const id = rec.getString('driver_id') || rec.id
          const name = rec.getString('display_name') || rec.getString('name')
          if (id && name) {
            CANONICAL_DRIVERS[id] = name
          }
        }
      }
    } catch (_) {}

    // 4. Carregar contratos ativos da temporada 2027 para determinar equipe legítima de cada piloto
    const contracts = app.findRecordsByFilter(
      'driver_contracts',
      'career_id = "' +
        careerId +
        '" && contract_status = "ACTIVE" && start_season <= 2027 && end_season >= 2027',
      'team_id',
      100,
      0,
    )
    const driverContractTeam = {}
    if (contracts && contracts.length > 0) {
      for (let i = 0; i < contracts.length; i++) {
        const c = contracts[i]
        const dId = c.getString('driver_id')
        const tId = c.getString('team_id')
        const role = c.getString('role')
        if (
          dId &&
          tId &&
          (role === 'PRIMARY_1' || role === 'PRIMARY_2' || !driverContractTeam[dId])
        ) {
          driverContractTeam[dId] = tId
        }
      }
    }

    // 5. Carregar eventos e recibos oficiais
    const events = app.findRecordsByFilter(
      'season_events',
      'season_id = "' + seasonId + '"',
      '+round',
      100,
      0,
    )
    if (!events || events.length === 0) {
      console.log('[0059] Nenhum evento encontrado para temporada ' + seasonId)
      return
    }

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
        if (r.getString('status') !== 'EXECUTED') continue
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

    const resolveDriverName = function (driverId, fallback) {
      if (CANONICAL_DRIVERS[driverId]) return CANONICAL_DRIVERS[driverId]
      if (fallback && fallback.indexOf('pil_') !== 0 && fallback.indexOf('driver_') !== 0) {
        return fallback
      }
      return driverId
    }

    const resolveTeam = function (teamId, fallbackName, fallbackCode) {
      const cat = CANONICAL_TEAMS[teamId]
      let name = cat ? cat.name : fallbackName || teamId
      let code = cat ? cat.code : fallbackCode || ''
      if (!code && name) {
        code = name.substring(0, 3).toUpperCase()
      }
      return { name: name, code: code }
    }

    // 6. Agregação canônica estrita
    const driversMap = {}
    const constructorsMap = {}
    const eventsConsidered = []
    const rejectedAssignments = []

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
        let tId = entry.teamId || ''
        // Se a equipe no resultado for inexistente ou fora do grid 2027, verifica o contrato
        if (!tId || (!GRID_2027_TEAM_IDS[tId] && driverContractTeam[entry.driverId])) {
          tId = driverContractTeam[entry.driverId]
        }
        const tMeta = resolveTeam(tId, entry.teamName, entry.teamCode)
        driverTeamByRound[entry.driverId] = {
          teamId: tId,
          teamName: tMeta.name,
          teamCode: tMeta.code,
        }
      }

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
        const isWin = entry.driverId === race.winnerDriverId ? 1 : 0
        const isPod = (race.podiumDriverIds || []).indexOf(entry.driverId) >= 0 ? 1 : 0

        if (!driversMap[entry.driverId]) {
          driversMap[entry.driverId] = {
            driverId: entry.driverId,
            driverName: dName,
            teamId: teamRef.teamId,
            teamName: teamRef.teamName,
            points: pts,
            wins: isWin,
            podiums: isPod,
          }
        } else {
          driversMap[entry.driverId].points += pts
          driversMap[entry.driverId].wins += isWin
          driversMap[entry.driverId].podiums += isPod
          if (teamRef.teamId) {
            driversMap[entry.driverId].teamId = teamRef.teamId
            driversMap[entry.driverId].teamName = teamRef.teamName
          }
          if (dName && dName.indexOf('pil_') !== 0) {
            driversMap[entry.driverId].driverName = dName
          }
        }
      }

      // Pontos do Construtor para este GP
      for (let c = 0; c < classification.length; c++) {
        const entry = classification[c]
        const teamRef = driverTeamByRound[entry.driverId]
        if (!teamRef || !teamRef.teamId) continue
        const tId = teamRef.teamId
        const pts = Number(entry.points) || 0
        const isWin = entry.driverId === race.winnerDriverId ? 1 : 0
        const isPod = (race.podiumDriverIds || []).indexOf(entry.driverId) >= 0 ? 1 : 0

        // Validação estrita: equipe fora do grid 2027 é rejeitada se não for participante legítima
        if (!GRID_2027_TEAM_IDS[tId]) {
          rejectedAssignments.push({
            round: evRound,
            driverId: entry.driverId,
            rejectedTeamId: tId,
            points: pts,
            reason: 'Equipe fora do grid 2027 sem justificativa histórica',
          })
          continue
        }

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
          if (tMeta.name) constructorsMap[tId].teamName = tMeta.name
        }
      }

      // Pontos da Sprint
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
          const tId = teamRef.teamId

          if (driversMap[dId]) {
            driversMap[dId].points += sPts
          }
          if (tId && GRID_2027_TEAM_IDS[tId] && constructorsMap[tId]) {
            constructorsMap[tId].points += sPts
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

    // Garantir que todas as 11 equipes do grid 2027 existam no construtores (mesmo com 0 pts)
    const gridTeamIds = Object.keys(GRID_2027_TEAM_IDS)
    for (let g = 0; g < gridTeamIds.length; g++) {
      const gId = gridTeamIds[g]
      if (!constructorsMap[gId]) {
        const meta = resolveTeam(gId, '', '')
        constructorsMap[gId] = {
          teamId: gId,
          teamName: meta.name,
          teamCode: meta.code,
          points: 0,
          wins: 0,
          podiums: 0,
        }
      }
    }

    // Ordenar tabelas
    const driversList = Object.keys(driversMap).map((k) => driversMap[k])
    driversList.sort((a, b) => b.points - a.points || b.wins - a.wins)

    const constructorsList = Object.keys(constructorsMap).map((k) => constructorsMap[k])
    constructorsList.sort((a, b) => b.points - a.points || b.wins - a.wins)

    // Snapshot antes / depois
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
      rejectedAssignments: rejectedAssignments,
      totals: {
        driversPoints: driversList.reduce((acc, d) => acc + d.points, 0),
        constructorsPoints: constructorsList.reduce((acc, c) => acc + c.points, 0),
        roundsCount: eventsConsidered.length,
      },
      corrections: {
        sauberInConstructorsBefore: prevConstructors.some(
          (c) => c.teamId === 'team_0027' || c.teamName === 'Sauber',
        ),
        sauberInConstructorsAfter: constructorsList.some(
          (c) => c.teamId === 'team_0027' || c.teamName === 'Sauber',
        ),
        audiInConstructorsAfter: constructorsList.find(
          (c) => c.teamId === 'team_0006' || c.teamName === 'Audi',
        ),
        alpineInConstructorsAfter: constructorsList.find(
          (c) => c.teamId === 'team_0010' || c.teamName === 'Alpine',
        ),
      },
    }

    // Salvar na temporada
    season.set('drivers_standings', driversList)
    season.set('constructors_standings', constructorsList)
    app.save(season)

    // Gravar recibo oficial
    const receiptCol = app.findCollectionByNameOrId('career_receipts')
    const receiptRec = new Record(receiptCol)
    receiptRec.set('career_id', careerId)
    receiptRec.set('user_id', season.getString('user_id') || 'system')
    receiptRec.set('action_type', 'SEASON_2027_SAUBER_AUDI_REPAIR')
    receiptRec.set('idempotency_key', receiptKey)
    receiptRec.set('status', 'EXECUTED')
    receiptRec.set('payload', auditSnapshot)
    app.save(receiptRec)

    console.log('[0059] Sucesso: Sauber/Audi 2027 reparado com sucesso. Recibo: ' + receiptKey)
  },
  (app) => {
    // Rollback / down
    const careerId = 'dz6x70tw5ce3vbr'
    const receiptKey = 'SEASON_2027_SAUBER_AUDI_REPAIR_' + careerId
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
