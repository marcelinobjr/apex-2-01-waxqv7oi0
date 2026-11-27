// SEASON-2027-NAMES-REPAIR-01 — Migração idempotente de REPAIR dos nomes JÁ PERSISTIDOS.
// Escopo estrito: campos de EXIBIÇÃO de nome (driverName/teamName/teamCode) em
// drivers_standings e constructors_standings da temporada 2027 de cada carreira.
// Troca IDs (team_XXXX, team_9, pil_XXXX, drv_XXXX, driver_XXXX) e strings vazias
// pelos nomes canônicos das coleções teams/drivers (display_name) do próprio banco.
// PRESERVA INTEGRALMENTE: pontos, vitórias, pódios, posições/ordem, season_events,
// resultados oficiais (RESULT-AUTHORITY), temporada 2026 e eventos futuros.
// Regras canônicas via coleções — NUNCA hardcode de nomes.
// Recibo idempotente: SEASON_2027_NAMES_REPAIR_{careerId} em career_receipts.

migrate(
  (app) => {
    const YEAR = 2027
    const ID_LIKE_RE = /^(?:team|pil|drv|driver)_?\d+$/i

    const isBadName = (v) => {
      const s = String(v ?? '').trim()
      return !s || ID_LIKE_RE.test(s)
    }

    // ------------------------------------------------------------------
    // Carregar dicionários canônicos do banco (teams/drivers)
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
    for (let offset = 0; ; offset += 500) {
      const rows = app.findRecordsByFilter('drivers', '', 'driver_id', 500, offset)
      if (!rows || rows.length === 0) break
      for (const r of rows) {
        const id = r.getString('driver_id')
        if (!id) continue
        driverNameById.set(id, r.getString('display_name') || '')
      }
      if (rows.length < 500) break
    }

    // ------------------------------------------------------------------
    // Para cada carreira com temporada 2027, aplicar o repair
    // ------------------------------------------------------------------
    const careers = app.findRecordsByFilter('careers', '', 'created', 500, 0)
    for (const career of careers) {
      const careerId = career.id

      const idempotencyKey = `SEASON_2027_NAMES_REPAIR_${careerId}`
      try {
        const existing = app.findFirstRecordByFilter(
          'career_receipts',
          `career_id = '${careerId}' && idempotency_key = '${idempotencyKey}'`,
        )
        if (existing) {
          console.log(`SEASON-2027-NAMES-REPAIR: recibo já existe para ${careerId}, nada a fazer.`)
          continue
        }
      } catch (_) {
        // recibo inexistente — prosseguir
      }

      let season = null
      try {
        season = app.findFirstRecordByFilter(
          'seasons',
          `career_id = '${careerId}' && year = ${YEAR}`,
        )
      } catch (_) {
        continue // sem temporada 2027 — nada a reparar
      }
      if (!season) continue

      const parseJson = (name) => {
        try {
          const raw = season.get(name)
          if (!raw) return []
          if (typeof raw === 'string') return JSON.parse(raw) || []
          if (Array.isArray(raw)) return raw
          return []
        } catch (_) {
          return []
        }
      }

      const driversStandings = parseJson('drivers_standings')
      const constructorsStandings = parseJson('constructors_standings')
      if (!Array.isArray(driversStandings) && !Array.isArray(constructorsStandings)) continue

      const changes = []
      let driversChanged = 0
      let constructorsChanged = 0

      // --- drivers_standings: apenas campos de nome -------------------
      for (const ds of driversStandings) {
        if (!ds || typeof ds !== 'object') continue
        const driverId = String(ds.driverId ?? ds.driver_id ?? '').trim()
        const teamId = String(ds.teamId ?? ds.team_id ?? '').trim()

        const curDriverName = String(ds.driverName ?? '')
        if (isBadName(curDriverName)) {
          const resolved = driverNameById.get(driverId) || ''
          if (resolved) {
            changes.push({
              scope: 'driver',
              id: driverId,
              field: 'driverName',
              from: curDriverName,
              to: resolved,
            })
            ds.driverName = resolved
          } else if (!curDriverName.trim() && driverId) {
            // sem fonte canônica: mantém o ID (fallback explícito, sem inventar nome)
            ds.driverName = driverId
            changes.push({
              scope: 'driver',
              id: driverId,
              field: 'driverName',
              from: curDriverName,
              to: driverId,
            })
          }
        }

        const curTeamName = String(ds.teamName ?? '')
        if (isBadName(curTeamName)) {
          const resolved = teamNameById.get(teamId) || teamNameById.get(curTeamName.trim()) || ''
          if (resolved) {
            changes.push({
              scope: 'driver',
              id: driverId,
              field: 'teamName',
              from: curTeamName,
              to: resolved,
            })
            ds.teamName = resolved
          }
        }
      }

      // --- constructors_standings: teamName/teamCode ------------------
      for (const cs of constructorsStandings) {
        if (!cs || typeof cs !== 'object') continue
        const teamId = String(cs.teamId ?? cs.team_id ?? '').trim()

        const curTeamName = String(cs.teamName ?? '')
        if (isBadName(curTeamName)) {
          const resolved = teamNameById.get(teamId) || teamNameById.get(curTeamName.trim()) || ''
          if (resolved) {
            changes.push({
              scope: 'constructor',
              id: teamId,
              field: 'teamName',
              from: curTeamName,
              to: resolved,
            })
            cs.teamName = resolved
          }
        }

        const curTeamCode = String(cs.teamCode ?? '').trim()
        if (!curTeamCode || ID_LIKE_RE.test(curTeamCode)) {
          const resolvedCode = teamCodeById.get(teamId) || ''
          if (resolvedCode) {
            changes.push({
              scope: 'constructor',
              id: teamId,
              field: 'teamCode',
              from: curTeamCode,
              to: resolvedCode,
            })
            cs.teamCode = resolvedCode
          }
        }
      }

      driversChanged = changes.filter((c) => c.scope === 'driver').length
      constructorsChanged = changes.filter((c) => c.scope === 'constructor').length
      if (changes.length === 0) {
        console.log(`SEASON-2027-NAMES-REPAIR: nenhum nome a corrigir em ${careerId}.`)
      } else {
        // Grava SOMENTE os campos de nome; pontos/vitórias/pódios/ordem intactos.
        season.set('drivers_standings', driversStandings)
        season.set('constructors_standings', constructorsStandings)
        app.save(season)
      }

      // --- Recibo idempotente com PRÉVIA (de → para) ------------------
      try {
        const receiptsCol = app.findCollectionByNameOrId('career_receipts')
        const receipt = new Record(receiptsCol)
        receipt.set('career_id', careerId)
        receipt.set('user_id', career.getString('user_id'))
        receipt.set('action_type', 'SEASON_2027_NAMES_REPAIR')
        receipt.set('idempotency_key', idempotencyKey)
        receipt.set('status', 'EXECUTED')
        receipt.set('payload', {
          seasonId: season.id,
          year: YEAR,
          driversChanged,
          constructorsChanged,
          changes,
          timestamp: new Date().toISOString(),
        })
        app.save(receipt)
      } catch (e) {
        console.log(`SEASON-2027-NAMES-REPAIR: falha ao gravar recibo para ${careerId}: ${e}`)
      }

      console.log(
        `SEASON-2027-NAMES-REPAIR concluído para ${careerId}: ${driversChanged} campos de pilotos, ${constructorsChanged} campos de construtores.`,
      )
    }
  },
  (app) => {
    // Reversão no-op: o repair só altera campos de exibição de nome.
  },
)
