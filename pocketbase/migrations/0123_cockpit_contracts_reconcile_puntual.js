/// <reference path="../pb_data/types.d.ts" />
/** @type {import('../../pb_data/types').MigrateCommand} */
/**
 * Migração 0123: COMMISSIONER-SWAP-BACKFILL-GAP-01 — reconciliação de cockpitos
 * PONTUAL e IDEMPOTENTE.
 *
 * Depois do backfill 0121 (officialGrid/leaderboard conforme os contratos), a
 * tela "CARRO 2 — SETUP" do TL1 de Barcelona ainda mostrava "Kimi Antonelli".
 * Causa: a tela deriva os pilotos do time gerenciado de
 * `careers.teams_config_frozen` — retrato CONGELADO que não acompanha o swap do
 * Comissário (só driver_contracts mudam de role). O frontend passa a resolver os
 * cockpits vigentes direto dos contratos (weekendGridReconciliation.ts); esta
 * migração elimina a raiz congelada que alimentava a tela:
 *   1. verifica o evento alvo (pym864g66ieb607, rodada 9, nada rodado);
 *   2. reconfirma officialGrid/leaderboards TL1..TL3 conforme os contratos
 *      ACTIVE (mesma operação da 0121, idempotente — no-op se já conforme);
 *   3. ALINHA `teams_config_frozen` da carreira ao contrato PRIMARY ACTIVE
 *      (troca driver1Id/driver2Id do time gerenciado se divergentes).
 *
 * Guardas: nunca toca em evento com resultados homologados/raceResults, nunca
 * em sessão com >0 min / >0 km / stints / voltas reais. Down no-op.
 */
function contratosAtivosPorEquipe(app, careerId, year) {
  const mapa = {}
  let contratos = []
  try {
    contratos = app.findRecordsByFilter(
      'driver_contracts',
      'career_id = "' + careerId + '" && contract_status = "ACTIVE"',
      '-end_season',
      500,
      0,
    )
  } catch (err) {
    console.log('[0123] contratos ilegíveis: ' + err)
    return mapa
  }
  for (const c of contratos) {
    const role = String(c.getString('role') || '').toUpperCase()
    if (role !== 'PRIMARY_1' && role !== 'PRIMARY_2' && role !== 'RESERVE') continue
    const start = Number(c.getInt('start_season') || 0)
    const end = Number(c.getInt('end_season') || 0)
    if (start > year || end < year) continue
    const tid = String(c.getString('team_id') || '')
    if (!mapa[tid]) mapa[tid] = {}
    if (!mapa[tid][role]) mapa[tid][role] = String(c.getString('driver_id') || '')
  }
  return mapa
}

function identidade(app, driverId, fallbackNumber) {
  let nome = driverId
  let sigla = String(driverId).substring(0, 3).toUpperCase()
  let numero = fallbackNumber
  try {
    const drv = app.findFirstRecordByFilter('drivers', 'driver_id = "' + driverId + '"')
    if (drv) {
      nome = drv.getString('display_name') || nome
      numero = Number(drv.getInt('preferred_number') || 0) || numero
    }
  } catch (e) {
    /* mantém fallback */
  }
  return { driverId: driverId, driverName: nome, driverShort: sigla, driverNumber: numero }
}

function sessaoJaRodou(wp) {
  const fp = (wp && wp.freePracticeData) || {}
  for (const code of ['TL1', 'TL2', 'TL3']) {
    const s = fp[code]
    if (!s) continue
    if (s.completed) return true
    if (Number(s.timeElapsedMinutes || 0) > 0) return true
    const km = s.sessionMileageKm || {}
    if (Number(km.car1 || 0) > 0 || Number(km.car2 || 0) > 0) return true
    const st = s.stintsHistory || {}
    if (((st.car1 || []).length || 0) > 0 || ((st.car2 || []).length || 0) > 0) return true
    if (Array.isArray(s.leaderboard)) {
      const voltasReais = s.leaderboard.some(
        (e) => Number((e && e.lapsCount) || 0) > 0 && e.isSyntheticReference === false,
      )
      if (voltasReais) return true
    }
  }
  return false
}

migrate(
  (app) => {
    const CAREER_ID = 'dz6x70tw5ce3vbr'
    const EVENT_ID = 'pym864g66ieb607'
    const TEAM_ID = 'team_0006'

    let career = null
    try {
      career = app.findRecordById('careers', CAREER_ID)
    } catch (err) {
      console.log('[0123] carreira alvo não encontrada: ' + err)
      return
    }
    const year = Number(career.getInt('current_year') || 2026)
    const porEquipe = contratosAtivosPorEquipe(app, CAREER_ID, year)
    const alvo2 = (porEquipe[TEAM_ID] || {})['PRIMARY_2']
    const alvo1 = (porEquipe[TEAM_ID] || {})['PRIMARY_1']
    if (!alvo1 && !alvo2) {
      console.log('[0123] sem contratos PRIMARY ACTIVE para ' + TEAM_ID + ' — nada feito.')
      return
    }

    let eventos = []
    try {
      eventos = app.findRecordsByFilter(
        'season_events',
        'career_id = "' + CAREER_ID + '"',
        'round',
        100,
        0,
      )
    } catch (err) {
      console.log('[0123] eventos ilegíveis: ' + err)
      return
    }

    for (const evento of eventos) {
      let results = {}
      try {
        results = evento.get('results')
        if (!results || typeof results !== 'object' || results.length !== undefined) {
          results = JSON.parse(evento.getString('results') || '{}')
        }
      } catch (err) {
        continue
      }
      if (!results || typeof results !== 'object') continue

      // Guarda 1: nunca mexer em evento com resultados.
      if (results.homologatedResult || results.homologatedSprintResult || results.raceResults) {
        continue
      }
      const wp = results.weekendProgress || {}
      const stage = String(wp.currentStage || '').toUpperCase()
      if (
        stage &&
        stage !== 'GRID' &&
        stage !== 'SCHEDULED' &&
        stage !== 'BRIEFING' &&
        stage !== 'TL1'
      ) {
        continue
      }
      // Guarda 2: nada rodado (0 min, 0 km, sem stints nem voltas reais).
      if (sessaoJaRodou(wp)) continue

      let mudou = 0

      const grid = wp.officialGrid
      if (Array.isArray(grid) && grid.length > 0) {
        for (const slot of grid) {
          if (!slot || String(slot.teamId) !== TEAM_ID) continue
          const alvo = Number(slot.carIndex) === 2 ? alvo2 : alvo1
          if (!alvo || String(slot.driverId) === alvo) continue
          const idt = identidade(app, alvo, slot.driverNumber)
          slot.driverId = idt.driverId
          slot.driverName = idt.driverName
          slot.driverShort = idt.driverShort
          if (idt.driverNumber) slot.driverNumber = idt.driverNumber
          mudou++
        }
        if (mudou > 0) wp.officialGrid = grid
      }

      // Leaderboards de treino ainda não rodados (sem alocação de reserva).
      const assign = wp.tl1ReserveAssignment
      const fp = wp.freePracticeData || {}
      for (const code of ['TL1', 'TL2', 'TL3']) {
        const s = fp[code]
        if (!s || !Array.isArray(s.leaderboard) || s.leaderboard.length === 0) continue
        if (code === 'TL1' && assign && assign.selected) continue
        for (const e of s.leaderboard) {
          if (!e || String(e.teamId) !== TEAM_ID) continue
          if (e.isSubstitute) continue
          const alvo = Number(e.carIndex) === 2 ? alvo2 : alvo1
          if (!alvo || String(e.driverId) === alvo) continue
          const idt = identidade(app, alvo, e.driverNumber)
          e.driverId = idt.driverId
          e.driverName = idt.driverName
          e.driverShort = idt.driverShort
          if (idt.driverNumber) e.driverNumber = idt.driverNumber
          mudou++
        }
      }

      if (mudou > 0) {
        results.weekendProgress = wp
        evento.set('results', results)
        app.save(evento)
        console.log('[0123] evento ' + evento.getString('id') + ': ' + mudou + ' entrada(s).')
      }
    }

    // teams_config_frozen: alinha o time gerenciado aos contratos vigentes.
    let cfg = []
    try {
      cfg = JSON.parse(career.getString('teams_config_frozen') || '[]')
    } catch (err) {
      console.log('[0123] teams_config_frozen ilegível: ' + err)
      cfg = []
    }
    if (!Array.isArray(cfg)) cfg = []
    let cfgMudou = 0
    for (const item of cfg) {
      if (!item || String(item.teamId) !== TEAM_ID) continue
      if (alvo1 && String(item.driver1Id || '') !== alvo1) {
        item.driver1Id = alvo1
        cfgMudou++
      }
      if (alvo2 && String(item.driver2Id || '') !== alvo2) {
        item.driver2Id = alvo2
        cfgMudou++
      }
    }
    if (cfgMudou > 0) {
      career.set('teams_config_frozen', cfg)
      app.save(career)
      console.log('[0123] teams_config_frozen alinhado (' + cfgMudou + ' cockpit(s)).')
    } else {
      console.log('[0123] teams_config_frozen já conforme — no-op.')
    }
  },
  (app) => {
    console.log('[0123 down] no-op: reconciliação de contratos não se desfaz.')
  },
)
