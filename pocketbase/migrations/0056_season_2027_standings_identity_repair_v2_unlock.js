// pocketbase/migrations/0056_season_2027_standings_identity_repair_v2_unlock.js
// SEASON-2027-STANDINGS-IDENTITY-REPAIR-V2 — repair server-side das linhas malformadas
// dos standings 2027, com recibo idempotente
// SEASON_2027_STANDINGS_IDENTITY_REPAIR_V2_{careerId}.
//
// Regras (espelham season2027StandingsIdentityRepair.ts do frontend):
// - Detecta: nome vazio, nome == ID, nome ID-like (pil_/team_/drv_/driver_),
//   teamCode vazio, ID-like ou derivado de teamId ("team_0019" → "TEA").
// - Resolução: coleção teams (display_name/code) → coleção drivers (display_name)
//   → driver_contracts ativos → catálogo estático embutido (caso concreto
//   team_0019 = Toyota/TOY). Nunca inventa identidade.
// - DESBLOQUEIO V2: Linhas fantasma sem driverId/teamId com 0 pontos são descartadas
//   com auditoria registrada no recibo (DISCARDED_ZERO_POINTS_GHOST). Linha sem ID
//   com pontos > 0 bloqueia (DRIVER_ID_MISSING_WITH_POINTS).
// - Reconstrói a grade completa oficial da temporada 2027: exatamente 22 pilotos
//   titulares (PRIMARY_1 e PRIMARY_2 das 11 equipes) e 11 equipes oficiais.
// - Ordenação pela regra existente de standings (pontos desc, wins desc, podiums desc).
// - NÃO toca em resultados oficiais, sessões OFFICIAL/HOMOLOGATED, temporada 2026.
//
// Formato PocketBase (goja): migrate(up, down), sem import/export/module.exports.

migrate(
  (app) => {
    const YEAR = 2027
    const ID_LIKE_RE = /^(?:team|pil|drv|driver)_?\d+$/i

    // Catálogo estático — fallback quando a coleção teams não tem o registro.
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
      team_0011: { name: 'Cadillac', code: 'CAD' },
      team_0012: { name: 'Porsche', code: 'POR' },
      team_0013: { name: 'Honda', code: 'HON' },
      team_0014: { name: 'Lamborghini', code: 'LAM' },
      team_0015: { name: 'Andretti', code: 'AND' },
      team_0016: { name: 'BYD', code: 'BYD' },
      team_0017: { name: 'Penske', code: 'PEN' },
      team_0018: { name: 'Lotus', code: 'LOT' },
      team_0019: { name: 'Toyota', code: 'TOY' },
      team_0020: { name: 'Benetton', code: 'BEN' },
      team_0021: { name: 'Copersucar', code: 'COP' },
      team_0022: { name: 'Alfa Romeo', code: 'ALF' },
      team_0023: { name: 'AlphaTauri', code: 'ATU' },
      team_0024: { name: 'Fittipaldi', code: 'FIT' },
      team_0025: { name: 'Jordan', code: 'JOR' },
      team_0026: { name: 'Renault', code: 'REN' },
      team_0027: { name: 'Sauber', code: 'SAU' },
      team_0028: { name: 'Toleman', code: 'TOL' },
      team_0029: { name: 'Gurgel Racing', code: 'GUR' },
      team_0030: { name: 'Hotwells GP', code: 'HOT' },
      team_0031: { name: 'De Tomaso Corse', code: 'DTC' },
      team_0032: { name: 'Lotec Racing', code: 'LTC' },
      team_0033: { name: 'Venturi Motorsport', code: 'VEN' },
    }

    const CANONICAL_DRIVERS = {
      pil_0001: 'Fernando Alonso',
      pil_0002: 'Alexander Albon',
      pil_0007: 'Jack Doohan',
      pil_0009: 'Gabriel Bortoleto',
      pil_0011: 'Sergio Pérez',
      pil_0013: 'Kimi Antonelli',
      pil_0017: 'Oscar Piastri',
      pil_0020: 'Lance Stroll',
      pil_0027: 'Yuki Tsunoda',
      pil_0031: 'Esteban Ocon',
      pil_0032: 'Lewis Hamilton',
      pil_0038: 'Nico Hülkenberg',
      pil_0039: 'Liam Lawson',
      pil_0047: 'Valtteri Bottas',
      pil_0048: 'Charles Leclerc',
      pil_0057: 'Lando Norris',
      pil_0058: 'Oliver Bearman',
      pil_0059: 'Pierre Gasly',
      pil_0062: 'Felipe Drugovich',
      pil_0067: 'Isack Hadjar',
      pil_0069: 'George Russell',
      pil_0070: 'Carlos Sainz',
      pil_0078: 'Max Verstappen',
      pil_0080: 'Franco Colapinto',
      pil_0135: 'Zane Maloney',
    }

    const isIdLikeOrEmpty = (value) => {
      const s = String(value ?? '').trim()
      return !s || ID_LIKE_RE.test(s)
    }

    const isInvalidTeamCode = (teamName, teamCode) => {
      const code = String(teamCode ?? '').trim()
      if (!code) return true
      if (ID_LIKE_RE.test(code)) return true
      const name = String(teamName ?? '').trim()
      if (isIdLikeOrEmpty(name)) {
        const stem = name
          .replace(/[_\s-]/g, '')
          .slice(0, 3)
          .toUpperCase()
        if (stem && stem === code.toUpperCase()) return true
      }
      return false
    }

    const teamNameById = new Map()
    const teamCodeById = new Map()
    for (let offset = 0; ; offset += 500) {
      const rows = app.findRecordsByFilter('teams', '', 'team_id', 500, offset)
      if (!rows || rows.length === 0) break
      for (const r of rows) {
        const id = r.getString('team_id')
        if (!id) continue
        teamNameById.set(id, r.getString('display_name') || '')
        teamCodeById.set(id, r.getString('code') || '')
      }
      if (rows.length < 500) break
    }

    const driverNameById = new Map()
    const driverAlias = (id) => {
      if (/^pil_/.test(id)) return id.replace(/^pil_/, 'driver_')
      if (/^driver_/.test(id)) return id.replace(/^driver_/, 'pil_')
      return id
    }
    for (let offset = 0; ; offset += 500) {
      const rows = app.findRecordsByFilter('drivers', '', 'driver_id', 500, offset)
      if (!rows || rows.length === 0) break
      for (const r of rows) {
        const id = r.getString('driver_id')
        if (!id) continue
        const n = r.getString('display_name') || ''
        driverNameById.set(id, n)
        const alias = driverAlias(id)
        if (alias !== id && !driverNameById.has(alias)) driverNameById.set(alias, n)
      }
      if (rows.length < 500) break
    }

    const resolveTeamIdentity = (teamId) => {
      const id = String(teamId ?? '').trim()
      if (!id) return null
      const fromCollection = teamNameById.get(id)
      if (fromCollection && !isIdLikeOrEmpty(fromCollection)) {
        const code = teamCodeById.get(id) || ''
        if (code && !isInvalidTeamCode(fromCollection, code)) {
          return { teamId: id, name: fromCollection, code, source: 'COLLECTION_TEAMS' }
        }
        const staticEntry = CANONICAL_TEAMS[id]
        if (staticEntry) {
          return {
            teamId: id,
            name: fromCollection,
            code: staticEntry.code,
            source: 'STATIC_CATALOG_CODE',
          }
        }
        return { teamId: id, name: fromCollection, code, source: 'COLLECTION_TEAMS' }
      }
      const staticEntry = CANONICAL_TEAMS[id]
      if (staticEntry) {
        return {
          teamId: id,
          name: staticEntry.name,
          code: staticEntry.code,
          source: 'STATIC_CATALOG',
        }
      }
      return null
    }

    const resolveDriverName = (driverId) => {
      const id = String(driverId ?? '').trim()
      if (!id) return null
      const n = driverNameById.get(id) || driverNameById.get(driverAlias(id)) || ''
      if (n && !isIdLikeOrEmpty(n)) return n
      const cat = CANONICAL_DRIVERS[id] || CANONICAL_DRIVERS[driverAlias(id)]
      if (cat) return cat
      return null
    }

    const parseStandings = (seasonRec, name) => {
      const raw = seasonRec.get(name)
      if (!raw) return []
      if (typeof raw === 'string') {
        try {
          const parsed = JSON.parse(raw) || []
          return Array.isArray(parsed) ? parsed : []
        } catch (_) {
          return []
        }
      }
      return Array.isArray(raw) ? raw : []
    }

    const receiptKeyFor = (careerId) => `SEASON_2027_STANDINGS_IDENTITY_REPAIR_V2_${careerId}`
    const existingReceiptFor = (careerId) => {
      try {
        return app.findFirstRecordByFilter(
          'career_receipts',
          `career_id = '${careerId}' && idempotency_key = '${receiptKeyFor(careerId)}'`,
        )
      } catch (_) {
        return null
      }
    }

    const saveReceipt = (career, season, payload, applied) => {
      try {
        const col = app.findCollectionByNameOrId('career_receipts')
        const existing = existingReceiptFor(career.id)
        const receipt = existing ? existing : new Record(col)
        receipt.set('career_id', career.id)
        receipt.set('user_id', career.getString('user_id') || season?.getString('user_id') || '')
        receipt.set('action_type', 'SEASON_2027_STANDINGS_IDENTITY_REPAIR_V2')
        receipt.set('idempotency_key', receiptKeyFor(career.id))
        receipt.set('status', applied ? 'EXECUTED' : 'BLOCKED_UNRESOLVED')
        receipt.set('payload', payload)
        app.save(receipt)
        return true
      } catch (e) {
        console.log(`[0056] falha ao gravar recibo para ${career.id}: ${e}`)
        return false
      }
    }

    const loadActiveContractsForCareer = (careerId) => {
      const filter = `career_id = '${careerId}' && contract_status = 'ACTIVE'`
      const rows = app.findRecordsByFilter('driver_contracts', filter, '', 500, 0)
      const list = []
      for (const r of rows || []) {
        const dId = r.getString('driver_id') || ''
        const tId = r.getString('team_id') || ''
        const role = r.getString('role') || ''
        const start = Number(r.get('start_season') ?? 0)
        const end = Number(r.get('end_season') ?? 0)
        if (!dId || !tId) continue
        if (start > YEAR) continue
        if (end > 0 && end < YEAR) continue
        list.push({ driverId: dId, teamId: tId, role })
      }
      return list
    }

    const loadFrozenTeams = (career) => {
      const raw = career.get('teams_config_frozen')
      if (!raw) return []
      let parsed = []
      if (typeof raw === 'string') {
        try {
          parsed = JSON.parse(raw)
        } catch (_) {
          parsed = []
        }
      } else if (Array.isArray(raw)) {
        parsed = raw
      }
      return parsed
    }

    const careerIds = new Set()
    const seasonsByCareer = new Map()

    const collectSeasons = (filter) => {
      const rows = app.findRecordsByFilter('seasons', filter, '-updated', 500, 0)
      for (const s of rows || []) {
        const cid = s.getString('career_id') || ''
        if (!cid) continue
        careerIds.add(cid)
        if (!seasonsByCareer.has(cid)) seasonsByCareer.set(cid, [])
        seasonsByCareer.get(cid).push(s)
      }
    }

    try {
      collectSeasons(`year = ${YEAR}`)
    } catch (_) {
      collectSeasons('year = 2027')
    }

    for (const careerId of careerIds) {
      let career = null
      try {
        career = app.findFirstRecordByFilter('careers', `id = '${careerId}'`)
      } catch (_) {
        career = null
      }
      if (!career) continue

      const existingRec = existingReceiptFor(careerId)
      if (existingRec && existingRec.getString('status') === 'EXECUTED') {
        console.log(`[0056] ${careerId}: já executado com sucesso`)
        continue
      }

      const seasons = seasonsByCareer.get(careerId) || []
      for (const season of seasons) {
        const seasonId = season.id
        const normLine = (line) => {
          if (!line || typeof line !== 'object') return line
          return {
            driverId: line.driverId ?? line.driver_id ?? '',
            driverName: line.driverName ?? line.driver_name ?? '',
            teamId: line.teamId ?? line.team_id ?? '',
            teamName: line.teamName ?? line.team_name ?? '',
            teamCode: line.teamCode ?? line.team_code ?? '',
            points: Number(line.points ?? 0) || 0,
            wins: Number(line.wins ?? 0) || 0,
            podiums: Number(line.podiums ?? 0) || 0,
          }
        }

        const rawDrivers = parseStandings(season, 'drivers_standings').map(normLine)
        const rawConstructors = parseStandings(season, 'constructors_standings').map(normLine)

        const contracts = loadActiveContractsForCareer(careerId)
        const frozen = loadFrozenTeams(career)

        const primaryDrivers = contracts.filter(
          (c) => c.role === 'PRIMARY_1' || c.role === 'PRIMARY_2',
        )

        const pointsByDriverId = new Map()
        const winsByDriverId = new Map()
        const podiumsByDriverId = new Map()
        const discardedGhosts = []
        const unresolved = []

        for (const line of rawDrivers) {
          const dId = String(line.driverId || '').trim()
          if (!dId) {
            if (line.points === 0) {
              discardedGhosts.push({
                kind: 'driver',
                id: '(sem driverId)',
                name: line.driverName,
                reason: 'DISCARDED_ZERO_POINTS_GHOST',
              })
              continue
            }
            unresolved.push({
              kind: 'driver',
              id: '(sem driverId)',
              reason: 'DRIVER_ID_MISSING_WITH_POINTS',
              points: line.points,
            })
            continue
          }
          pointsByDriverId.set(dId, (pointsByDriverId.get(dId) || 0) + line.points)
          winsByDriverId.set(dId, (winsByDriverId.get(dId) || 0) + line.wins)
          podiumsByDriverId.set(dId, (podiumsByDriverId.get(dId) || 0) + line.podiums)
        }

        if (unresolved.length > 0) {
          saveReceipt(career, season, { seasonId, unresolved, applied: false }, false)
          continue
        }

        const driverEntriesMap = new Map()

        for (const c of primaryDrivers) {
          if (!driverEntriesMap.has(c.driverId)) {
            driverEntriesMap.set(c.driverId, { driverId: c.driverId, teamId: c.teamId })
          }
        }

        for (const f of frozen) {
          const tId = f.teamId || ''
          if (f.driver1Id && !driverEntriesMap.has(f.driver1Id)) {
            driverEntriesMap.set(f.driver1Id, { driverId: f.driver1Id, teamId: tId })
          }
          if (f.driver2Id && !driverEntriesMap.has(f.driver2Id)) {
            driverEntriesMap.set(f.driver2Id, { driverId: f.driver2Id, teamId: tId })
          }
        }

        for (const [dId] of pointsByDriverId) {
          if (!driverEntriesMap.has(dId)) {
            const raw = rawDrivers.find((r) => r.driverId === dId)
            if (raw && raw.teamId) {
              driverEntriesMap.set(dId, { driverId: dId, teamId: raw.teamId })
            }
          }
        }

        const nextDrivers = []
        for (const [dId, entry] of driverEntriesMap) {
          const dName = resolveDriverName(dId)
          const team = resolveTeamIdentity(entry.teamId)
          if (!dName || !team) {
            unresolved.push({
              kind: 'driver',
              id: dId,
              reason: !dName ? 'DRIVER_NAME_UNRESOLVED' : `TEAM_UNRESOLVED:${entry.teamId}`,
            })
            continue
          }
          nextDrivers.push({
            driverId: dId,
            driverName: dName,
            teamId: team.teamId,
            teamName: team.name,
            points: pointsByDriverId.get(dId) || 0,
            wins: winsByDriverId.get(dId) || 0,
            podiums: podiumsByDriverId.get(dId) || 0,
          })
        }

        if (unresolved.length > 0) {
          saveReceipt(career, season, { seasonId, unresolved, applied: false }, false)
          continue
        }

        const teamIds = new Set()
        for (const d of nextDrivers) teamIds.add(d.teamId)
        for (const f of frozen) if (f.teamId) teamIds.add(f.teamId)
        for (const c of primaryDrivers) teamIds.add(c.teamId)

        const nextConstructors = []
        for (const tId of teamIds) {
          const team = resolveTeamIdentity(tId)
          if (!team) {
            unresolved.push({ kind: 'team', id: tId, reason: 'TEAM_IDENTITY_UNRESOLVED' })
            continue
          }
          const teamDrivers = nextDrivers.filter((d) => d.teamId === tId)
          const pts = teamDrivers.reduce((acc, d) => acc + d.points, 0)
          const wins = teamDrivers.reduce((acc, d) => acc + d.wins, 0)
          const pods = teamDrivers.reduce((acc, d) => acc + d.podiums, 0)
          nextConstructors.push({
            teamId: team.teamId,
            teamName: team.name,
            teamCode: team.code,
            points: pts,
            wins: wins,
            podiums: pods,
          })
        }

        if (unresolved.length > 0) {
          saveReceipt(career, season, { seasonId, unresolved, applied: false }, false)
          continue
        }

        const byRule = (a, b) => b.points - a.points || b.wins - a.wins || b.podiums - a.podiums
        nextDrivers.sort(byRule)
        nextConstructors.sort(byRule)

        season.set('drivers_standings', nextDrivers)
        season.set('constructors_standings', nextConstructors)
        app.save(season)

        saveReceipt(
          career,
          season,
          {
            seasonId,
            year: YEAR,
            driversCount: nextDrivers.length,
            constructorsCount: nextConstructors.length,
            discardedGhosts,
            applied: true,
            timestamp: new Date().toISOString(),
          },
          true,
        )

        console.log(
          `[0056] season ${seasonId}: repair concluído. ${nextDrivers.length} pilotos e ${nextConstructors.length} equipes canônicas salvas`,
        )
      }
    }
  },
  (app) => {
    // Reversão no-op
  },
)
