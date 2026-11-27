// pocketbase/migrations/0055_season_2027_standings_identity_repair_v2.js
// SEASON-2027-STANDINGS-IDENTITY-REPAIR-V2 — repair server-side das linhas malformadas
// dos standings 2027, com recibo idempotente
// SEASON_2027_STANDINGS_IDENTITY_REPAIR_V2_{careerId}.
//
// Regras (espelham season2027StandingsIdentityRepair.ts do frontend):
// - Detecta: nome vazio, nome == ID, nome ID-like (pil_/team_/drv_/driver_),
//   teamCode vazio, ID-like ou derivado de teamId ("team_0019" → "TEA").
// - Resolução: coleção teams (display_name/code) → coleção drivers (display_name)
//   → catálogo estático embutido (mesmo mapa do frontend, caso concreto
//   team_0019 = Toyota/TOY). Nunca inventa identidade.
// - Reconstrói a LINHA INTEIRA com identidade canônica e copia APENAS os dados
//   esportivos legítimos (points/wins/podiums). Sem desempate novo: ordenação
//   pela regra existente (pontos desc, wins desc, podiums desc).
// - Identidade irresolvível → unresolved; UNRESOLVED > 0 bloqueia a aplicação
//   e NÃO grava recibo (nada de aplicação silenciosa).
// - NÃO toca em resultados oficiais, sessões OFFICIAL/HOMOLOGATED, temporada
//   2026, lógica de pontos, ordem além da regra de standings existente.
//
// Formato PocketBase (goja): migrate(up, down), sem import/export/module.exports.

migrate(
  (app) => {
    const YEAR = 2027
    const ID_LIKE_RE = /^(?:team|pil|drv|driver)_?\d+$/i

    // Catálogo estático — APENAS fallback quando a coleção teams não tem o registro.
    // Espelho EXATO de teamsRaw (src/data/game.ts) — validado contra a coleção teams.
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

    const isIdLikeOrEmpty = (value) => {
      const s = String(value ?? '').trim()
      return !s || ID_LIKE_RE.test(s)
    }

    /** teamCode vazio, ID-like ou derivado do teamId ("team_0019" → "TEA") é inválido. */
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

    const isMalformedDriverLine = (line) => {
      if (!line || typeof line !== 'object') return true
      if (!String(line.driverId ?? '').trim()) return true
      if (isIdLikeOrEmpty(line.driverName)) return true
      if (isIdLikeOrEmpty(line.teamName)) return true
      return false
    }

    const isMalformedConstructorLine = (line) => {
      if (!line || typeof line !== 'object') return true
      if (!String(line.teamId ?? '').trim()) return true
      if (isIdLikeOrEmpty(line.teamName)) return true
      if (isInvalidTeamCode(line.teamName, line.teamCode)) return true
      return false
    }

    /** Cópia apenas dos dados esportivos legítimos — nunca inventa valor. */
    const sportsDataOf = (line) => ({
      points: Number(line?.points ?? 0) || 0,
      wins: Number(line?.wins ?? 0) || 0,
      podiums: Number(line?.podiums ?? 0) || 0,
    })

    // ------------------------------------------------------------------
    // Dicionários canônicos do banco (fonte primária)
    // ------------------------------------------------------------------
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
    // Alias canônico: listas antigas usam pil_XXXX; coleção drivers usa driver_XXXX
    // (mesma regra de findCanonicalDriver() do frontend). Resolve ambos.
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
        // Código da coleção é canônico; se vazio/inválido, usa o catálogo estático.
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
    /** Recibo EXECUTED bloqueia; BLOCKED_UNRESOLVED/UNKNOWN de rodada anterior reprocessa. */
    const hasExecutedReceipt = (careerId) => {
      try {
        const rec = app.findFirstRecordByFilter(
          'career_receipts',
          `career_id = '${careerId}' && idempotency_key = '${receiptKeyFor(careerId)}'`,
        )
        return !!rec && rec.getString('status') === 'EXECUTED'
      } catch (_) {
        return false
      }
    }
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
        // Chave única: reaproveita recibo BLOCKED de rodada anterior em vez de duplicar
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
        console.log(`[0055] falha ao gravar recibo para ${career.id}: ${e}`)
        return false
      }
    }

    // ------------------------------------------------------------------
    // Alvo: carreira(s) com temporada 2027. O filtro por current_year é apenas
    // uma otimização: se falhar (campo pode ser numérico/texto), o loop por
    // seasons year=2027 prevalece — nunca depender do tipo do campo.
    // ------------------------------------------------------------------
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
      // fallback defensivo (filtro inesperado)
      collectSeasons('year = 2027')
    }
    if (seasonsByCareer.size === 0) {
      // último recurso: varre seasons sem filtro e filtra year em memória
      for (let offset = 0; ; offset += 500) {
        const rows = app.findRecordsByFilter('seasons', '', '-updated', 500, offset)
        if (!rows || rows.length === 0) break
        for (const s of rows) {
          const y = Number(s.get('year') ?? 0)
          if (y !== YEAR) continue
          const cid = s.getString('career_id') || ''
          if (!cid) continue
          careerIds.add(cid)
          if (!seasonsByCareer.has(cid)) seasonsByCareer.set(cid, [])
          seasonsByCareer.get(cid).push(s)
        }
        if (rows.length < 500) break
      }
    }

    if (careerIds.size === 0) {
      console.log('[0055] nenhuma temporada 2027 — nada a reparar')
      return
    }

    for (const careerId of careerIds) {
      let career = null
      try {
        career = app.findFirstRecordByFilter('careers', `id = '${careerId}'`)
      } catch (_) {
        career = null
      }
      const seasons = seasonsByCareer.get(careerId) || []
      if (seasons.length === 0) continue

      // Idempotência: recibo V2 por carreira (nunca reusar o recibo da 0054)
      if (hasExecutedReceipt(careerId)) {
        console.log(`[0055] ${careerId}: recibo V2 já EXECUTED — nada a fazer`)
        continue
      }

      for (const season of seasons) {
        const seasonId = season.id
        // IMPORTANTE: standings são armazenados como JSON string em seasons; campos
        // ausentes podem vir com QUALQUER chave (driverId/driver_id, teamId/team_id,
        // teamCode/team_code) conforme a versão que gravou a linha. Normalizar
        // ANTES de avaliar — sem isso, linha válida é classificada como sem driverId.
        const normLine = (line) => {
          if (!line || typeof line !== 'object') return line
          return {
            driverId: line.driverId ?? line.driver_id ?? '',
            driverName: line.driverName ?? line.driver_name ?? '',
            teamId: line.teamId ?? line.team_id ?? '',
            teamName: line.teamName ?? line.team_name ?? '',
            teamCode: line.teamCode ?? line.team_code ?? '',
            points: line.points ?? 0,
            wins: line.wins ?? 0,
            podiums: line.podiums ?? 0,
          }
        }

        const driversStandings = parseStandings(season, 'drivers_standings').map(normLine)
        const constructorsStandings = parseStandings(season, 'constructors_standings').map(normLine)

        const nextDrivers = []
        const nextConstructors = []
        const driverRepairs = []
        const constructorRepairs = []
        const unresolved = []

        for (const line of driversStandings) {
          if (!isMalformedDriverLine(line)) {
            nextDrivers.push({
              driverId: line.driverId,
              driverName: line.driverName,
              teamId: line.teamId,
              teamName: line.teamName,
              points: line.points,
              wins: line.wins,
              podiums: line.podiums,
            })
            continue
          }
          const driverId = String(line?.driverId ?? '').trim()
          if (!driverId) {
            unresolved.push({ kind: 'driver', id: '(sem driverId)', reason: 'DRIVER_ID_MISSING' })
            continue
          }
          const driverName = resolveDriverName(driverId)
          const teamId = String(line?.teamId ?? '').trim()
          const team = teamId ? resolveTeamIdentity(teamId) : null
          if (!driverName || !team) {
            unresolved.push({
              kind: 'driver',
              id: driverId,
              reason: !driverName ? 'DRIVER_NAME_UNRESOLVED' : `TEAM_IDENTITY_UNRESOLVED:${teamId}`,
            })
            continue
          }
          const sports = sportsDataOf(line)
          driverRepairs.push({
            kind: 'driver',
            driverId,
            from: String(line?.driverName ?? '') || '(vazio)',
            to: driverName,
            teamId,
            teamFrom: String(line?.teamName ?? '') || '(vazio)',
            teamTo: team.name,
            points: sports.points,
            wins: sports.wins,
            podiums: sports.podiums,
          })
          nextDrivers.push({
            driverId,
            driverName,
            teamId: team.teamId,
            teamName: team.name,
            ...sports,
          })
        }

        for (const line of constructorsStandings) {
          if (!isMalformedConstructorLine(line)) {
            nextConstructors.push({
              teamId: line.teamId,
              teamName: line.teamName,
              teamCode: line.teamCode,
              points: line.points,
              wins: line.wins,
              podiums: line.podiums,
            })
            continue
          }
          const teamId = String(line?.teamId ?? '').trim()
          if (!teamId) {
            unresolved.push({ kind: 'team', id: '(sem teamId)', reason: 'TEAM_ID_MISSING' })
            continue
          }
          const team = resolveTeamIdentity(teamId)
          if (!team) {
            unresolved.push({ kind: 'team', id: teamId, reason: 'TEAM_IDENTITY_UNRESOLVED' })
            continue
          }
          const sports = sportsDataOf(line)
          constructorRepairs.push({
            kind: 'team',
            teamId,
            from: String(line?.teamName ?? '') || '(vazio)',
            to: team.name,
            codeFrom: String(line?.teamCode ?? '') || '(vazio)',
            codeTo: team.code,
            points: sports.points,
            wins: sports.wins,
            podiums: sports.podiums,
          })
          nextConstructors.push({
            teamId,
            teamName: team.name,
            teamCode: team.code,
            ...sports,
          })
        }

        // BLOQUEIO: UNRESOLVED > 0 → NÃO aplica e NÃO grava recibo EXECUTED.
        if (unresolved.length > 0) {
          console.warn(
            `[0055] season ${seasonId}: ${unresolved.length} identidade(s) não resolvida(s) — aplicação bloqueada: ${JSON.stringify(unresolved)}`,
          )
          saveReceipt(career, season, { seasonId, unresolved, applied: false }, false)
          continue
        }

        if (driverRepairs.length === 0 && constructorRepairs.length === 0) {
          // Nada a reparar: recibo EXECUTED com changes vazio (idempotente)
          saveReceipt(
            career,
            season,
            {
              seasonId,
              year: YEAR,
              driversRebuilt: 0,
              teamsRebuilt: 0,
              changes: [],
              unresolved: [],
              applied: true,
            },
            true,
          )
          console.log(`[0055] season ${seasonId}: nada a reparar — recibo EXECUTED changes:[]`)
          continue
        }

        // Ordenação pela regra de standings existente (sem desempate novo):
        // pontos desc, wins desc, podiums desc
        nextDrivers.sort((a, b) => b.points - a.points || b.wins - a.wins || b.podiums - a.podiums)
        nextConstructors.sort(
          (a, b) => b.points - a.points || b.wins - a.wins || b.podiums - a.podiums,
        )

        season.set('drivers_standings', nextDrivers)
        season.set('constructors_standings', nextConstructors)
        app.save(season)

        saveReceipt(
          career,
          season,
          {
            seasonId,
            year: YEAR,
            driversRebuilt: driverRepairs.length,
            teamsRebuilt: constructorRepairs.length,
            changes: driverRepairs.concat(constructorRepairs),
            unresolved: [],
            applied: true,
          },
          true,
        )

        console.log(
          `[0055] season ${seasonId}: ${driverRepairs.length} linha(s) de piloto + ${constructorRepairs.length} de construtor reconstruídas`,
        )
      }
    }
  },
  (app) => {
    // Reversão no-op: repair apenas reescreve campos de identidade das linhas.
  },
)
