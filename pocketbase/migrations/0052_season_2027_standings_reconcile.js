migrate(
  (app) => {
    const careerId = 'dz6x70tw5ce3vbr'
    const idempotencyKey = `SEASON_2027_STANDINGS_RECONCILE_${careerId}`

    // 1. Idempotência estrita: verificar se já foi aplicado
    try {
      const existing = app.findFirstRecordByFilter(
        'career_receipts',
        `career_id = '${careerId}' && idempotency_key = '${idempotencyKey}'`,
      )
      if (existing) {
        console.log('SEASON-2027-STANDINGS-RECONCILE: Recibo já existe, nada a fazer.')
        return
      }
    } catch (_) {
      // Recibo não existe, prosseguir
    }

    // 2. Localizar a carreira e a temporada 2027
    let career = null
    try {
      career = app.findRecordById('careers', careerId)
    } catch (_) {
      console.log('SEASON-2027-STANDINGS-RECONCILE: Carreira não encontrada, ignorando.')
      return
    }

    let season2027 = null
    try {
      season2027 = app.findFirstRecordByFilter(
        'seasons',
        `career_id = '${careerId}' && year = 2027`,
      )
    } catch (_) {
      console.log('SEASON-2027-STANDINGS-RECONCILE: Temporada 2027 não encontrada, ignorando.')
      return
    }

    // 3. Buscar contratos ativos de 2027
    const activeContracts = app.findRecordsByFilter(
      'driver_contracts',
      `career_id = '${careerId}' && contract_status = 'ACTIVE' && start_season <= 2027 && end_season >= 2027`,
      'team_id',
      100,
      0,
    )

    // Mapear pilotos oficiais titulares (PRIMARY_1 e PRIMARY_2) por equipe
    // e conjunto de IDs canônicos autorizados na F1 2027
    const officialDrivers = [] // { driverId, driverName, teamId, teamName }
    const driverToTeam = new Map()

    for (const c of activeContracts) {
      const role = c.getString('role')
      if (role === 'PRIMARY_1' || role === 'PRIMARY_2') {
        const dId = c.getString('driver_id')
        const dName = c.getString('driver_name')
        const tId = c.getString('team_id')
        const tName = c.getString('team_name')
        officialDrivers.push({ driverId: dId, driverName: dName, teamId: tId, teamName: tName })
        driverToTeam.set(dId, { driverName: dName, teamId: tId, teamName: tName })
      }
    }

    // Obter standings atuais de 2027
    let currentDriverStandings = []
    try {
      currentDriverStandings = JSON.parse(season2027.getString('drivers_standings')) ?? []
    } catch (_) {
      currentDriverStandings = []
    }

    let currentConstructorStandings = []
    try {
      currentConstructorStandings = JSON.parse(season2027.getString('constructors_standings')) ?? []
    } catch (_) {
      currentConstructorStandings = []
    }

    // Mapear estatísticas existentes por driverId
    const statsByDriverId = new Map()
    for (const ds of currentDriverStandings) {
      statsByDriverId.set(ds.driverId, ds)
    }

    // 4. Reconciliar drivers_standings:
    // Somente pilotos com contrato ativo em 2027 (PRIMARY_1 ou PRIMARY_2)
    // Preservar por identidade permanente (driverId): points, wins, podiums
    const reconciledDrivers = []
    const removedDrivers = []
    const addedDrivers = []

    for (const ds of currentDriverStandings) {
      if (!driverToTeam.has(ds.driverId)) {
        removedDrivers.push(ds)
      }
    }

    for (const off of officialDrivers) {
      const existingStat = statsByDriverId.get(off.driverId)
      if (existingStat) {
        reconciledDrivers.push({
          driverId: off.driverId,
          driverName: off.driverName || existingStat.driverName,
          teamId: off.teamId,
          teamName: off.teamName || existingStat.teamName,
          points: Number(existingStat.points || 0),
          wins: Number(existingStat.wins || 0),
          podiums: Number(existingStat.podiums || 0),
        })
      } else {
        addedDrivers.push(off)
        reconciledDrivers.push({
          driverId: off.driverId,
          driverName: off.driverName,
          teamId: off.teamId,
          teamName: off.teamName,
          points: 0,
          wins: 0,
          podiums: 0,
        })
      }
    }

    // Ordenar pilotos por pontos decrescentes, depois vitórias, depois pódios
    reconciledDrivers.sort(
      (a, b) => b.points - a.points || b.wins - a.wins || b.podiums - a.podiums,
    )

    // 5. Reconciliar constructors_standings:
    // Obter equipes ativas da grade 2027 a partir dos contratos e teams_config_frozen
    const activeTeamIds = new Set()
    const teamNamesById = new Map()

    for (const off of officialDrivers) {
      activeTeamIds.add(off.teamId)
      teamNamesById.set(off.teamId, off.teamName)
    }

    // Reconciliar construtores recalculando pontos da soma dos pilotos ativos
    const reconciledConstructors = []
    const removedConstructors = []
    const addedConstructors = []

    for (const cs of currentConstructorStandings) {
      if (!activeTeamIds.has(cs.teamId)) {
        removedConstructors.push(cs)
      }
    }

    for (const teamId of activeTeamIds) {
      const teamDrivers = reconciledDrivers.filter((d) => d.teamId === teamId)
      const teamPoints = teamDrivers.reduce((sum, d) => sum + (d.points || 0), 0)
      const teamWins = teamDrivers.reduce((sum, d) => sum + (d.wins || 0), 0)
      const teamPodiums = teamDrivers.reduce((sum, d) => sum + (d.podiums || 0), 0)

      const existingCs = currentConstructorStandings.find((c) => c.teamId === teamId)
      const teamName = teamNamesById.get(teamId) || existingCs?.teamName || teamId
      const teamCode = existingCs?.teamCode || teamName.substring(0, 3).toUpperCase()

      if (!existingCs) {
        addedConstructors.push({ teamId, teamName })
      }

      reconciledConstructors.push({
        teamId,
        teamName,
        teamCode,
        points: teamPoints,
        wins: teamWins,
        podiums: teamPodiums,
      })
    }

    // Ordenar construtores por pontos decrescentes, depois vitórias, depois pódios
    reconciledConstructors.sort(
      (a, b) => b.points - a.points || b.wins - a.wins || b.podiums - a.podiums,
    )

    // 6. Atualizar a temporada 2027
    season2027.set('drivers_standings', reconciledDrivers)
    season2027.set('constructors_standings', reconciledConstructors)
    app.save(season2027)

    // 7. Atualizar driver_career_records se necessário para garantir coerência
    const dossiers = app.findRecordsByFilter(
      'driver_career_records',
      `career_id = '${careerId}'`,
      'driver_id',
      100,
      0,
    )

    let dossiersUpdated = 0
    for (const dos of dossiers) {
      const dId = dos.getString('driver_id')
      const off = driverToTeam.get(dId)
      if (off) {
        if (dos.getString('current_team_id') !== off.teamId) {
          dos.set('current_team_id', off.teamId)
          app.save(dos)
          dossiersUpdated++
        }
      } else {
        // Piloto não ativo na F1 2027
        if (dos.getString('current_team_id') !== '') {
          dos.set('current_team_id', '')
          app.save(dos)
          dossiersUpdated++
        }
      }
    }

    // 8. Gravar recibo canônico SEASON_2027_STANDINGS_RECONCILE_{careerId}
    const userId = career.getString('user_id')
    const receiptsCol = app.findCollectionByNameOrId('career_receipts')
    const receipt = new Record(receiptsCol)
    receipt.set('career_id', careerId)
    receipt.set('user_id', userId)
    receipt.set('action_type', 'SEASON_2027_STANDINGS_RECONCILE')
    receipt.set('idempotency_key', idempotencyKey)
    receipt.set('status', 'EXECUTED')
    receipt.set('payload', {
      seasonId: season2027.id,
      year: 2027,
      removedDriversCount: removedDrivers.length,
      removedDrivers: removedDrivers.map((d) => d.driverId),
      addedDriversCount: addedDrivers.length,
      addedDrivers: addedDrivers.map((d) => d.driverId),
      reconciledDriversCount: reconciledDrivers.length,
      removedConstructorsCount: removedConstructors.length,
      removedConstructors: removedConstructors.map((c) => c.teamId),
      addedConstructorsCount: addedConstructors.length,
      addedConstructors: addedConstructors.map((c) => c.teamId),
      reconciledConstructorsCount: reconciledConstructors.length,
      dossiersUpdated,
      timestamp: new Date().toISOString(),
    })
    app.save(receipt)

    console.log(
      `SEASON-2027-STANDINGS-RECONCILE concluído: ${removedDrivers.length} pilotos removidos, ${reconciledDrivers.length} pilotos ativos, ${reconciledConstructors.length} construtores.`,
    )
  },
  (app) => {
    // Reversão
  },
)
