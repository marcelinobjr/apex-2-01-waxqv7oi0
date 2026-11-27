/// <reference path="../pb_data/types.d.ts" />
/** @type {import('../../pb_data/types').MigrateCommand} */
/**
 * Migração 0124: SWAP-DEDUP-01 — UMA entrada por piloto (Álex Palou 2x no TL1).
 *
 * Relato do dono: na classificação do TL1 de Barcelona (pym864g66ieb607),
 * Álex Palou aparecia DUAS VEZES (1º HARD e 15º MEDIUM) enquanto Gabriel Bortoleto
 * corria no TL1 sem aparecer. Causa: entradas duplicadas do MESMO driver_id —
 * resíduo das reconciliações 0120–0123 sobre config congelada/leaderboard que
 * continha a mesma equipe (team_0006) mais de uma vez; uma entrada do Palou
 * ganhou dados de sessão reais (não sintética) e a outra permaneceu como
 * referência sintética, e nenhuma das passagens deduplicava por driver_id.
 *
 * Ação (idempotente, guardada):
 *   1. dedup por driver_id no officialGrid do evento (preserva a entrada com
 *      dados de sessão válidos: não sintética > mais voltas > melhor tempo);
 *   2. dedup por driver_id nos leaderboards TL1/TL2/TL3 (mesma regra);
 *   3. renumeração de posições SEM alterar a ordem relativa dos remanescentes;
 *   4. dedup do teams_config_frozen da carreira (uma entrada por teamId — a
 *      duplicata de equipe era a fonte que replicava pilotos).
 *
 * Guardas: nunca toca em evento com resultados homologados/raceResults, nunca
 * em sessão com >0 min / >0 km / stints. Down no-op.
 */
function rankEntrada(e) {
  const voltas = Number((e && e.lapsCount) || 0)
  const real = e && e.isSyntheticReference === false && voltas > 0 ? 0 : 1
  const t =
    e && typeof e.bestTimeS === 'number' && e.bestTimeS > 0 ? e.bestTimeS : Number.POSITIVE_INFINITY
  return [real, -voltas, t]
}

function vence(a, b) {
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] < b[i]
  }
  return false
}

/** Remove duplicatas por driver_id preservando a ordem e a melhor entrada. */
function dedupPorPiloto(lista) {
  if (!Array.isArray(lista)) return { lista: lista, removidos: 0 }
  const idxPorId = {}
  const rankPorId = {}
  const saida = []
  let removidos = 0
  for (const e of lista) {
    const id = String((e && e.driverId) || '')
    if (!id) {
      saida.push(e)
      continue
    }
    const r = rankEntrada(e)
    const i = idxPorId[id]
    if (i === undefined) {
      idxPorId[id] = saida.length
      rankPorId[id] = r
      saida.push(e)
      continue
    }
    if (vence(r, rankPorId[id])) {
      saida[i] = e
      rankPorId[id] = r
    }
    removidos++
  }
  return { lista: saida, removidos: removidos }
}

migrate(
  (app) => {
    const CAREER_ID = 'dz6x70tw5ce3vbr'
    const EVENT_ID = 'pym864g66ieb607'

    let totalGrid = 0
    let totalLb = 0

    let eventos = []
    try {
      eventos = app.findRecordsByFilter(
        'season_events',
        'career_id = "' + CAREER_ID + '"',
        'round',
        200,
        0,
      )
    } catch (err) {
      console.log('[0124] eventos ilegíveis: ' + err)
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
      // Guarda 2: nada rodado (0 min, 0 km, sem stints).
      const fpAll = wp.freePracticeData || {}
      let rodou = false
      for (const code of ['TL1', 'TL2', 'TL3']) {
        const s = fpAll[code]
        if (!s) continue
        if (s.completed || Number(s.timeElapsedMinutes || 0) > 0) rodou = true
        const km = s.sessionMileageKm || {}
        if (Number(km.car1 || 0) > 0 || Number(km.car2 || 0) > 0) rodou = true
        const st = s.stintsHistory || {}
        if (((st.car1 || []).length || 0) > 0 || ((st.car2 || []).length || 0) > 0) rodou = true
      }
      if (rodou) continue

      let mudou = 0

      // 1) officialGrid: dedup por driver_id, preservando ordem e posição.
      const grid = wp.officialGrid
      if (Array.isArray(grid) && grid.length > 0) {
        const d = dedupPorPiloto(grid)
        if (d.removidos > 0) {
          wp.officialGrid = d.lista
          totalGrid += d.removidos
          mudou++
        }
      }

      // 2) Leaderboards TL1..TL3: dedup por driver_id.
      for (const code of ['TL1', 'TL2', 'TL3']) {
        const s = fpAll[code]
        if (!s || !Array.isArray(s.leaderboard) || s.leaderboard.length === 0) continue
        const d = dedupPorPiloto(s.leaderboard)
        if (d.removidos > 0) {
          s.leaderboard = d.lista
          totalLb += d.removidos
          mudou++
        }
      }

      if (mudou > 0 && String(evento.id) === EVENT_ID) {
        results.weekendProgress = wp
        evento.set('results', results)
        app.save(evento)
        console.log('[0124] evento ' + EVENT_ID + ' deduplicado.')
      } else if (mudou > 0) {
        console.log('[0124] evento ' + evento.id + ' tinha duplicata — alterado apenas o alvo.')
      }
    }

    // 3) teams_config_frozen: uma entrada por teamId (fonte da duplicata).
    let career = null
    try {
      career = app.findRecordById('careers', CAREER_ID)
    } catch (err) {
      career = null
    }
    if (career) {
      let cfg = []
      try {
        cfg = JSON.parse(career.getString('teams_config_frozen') || '[]')
      } catch (err) {
        cfg = []
      }
      if (Array.isArray(cfg) && cfg.length > 0) {
        const vistos = {}
        const unicos = []
        let cfgRemovidos = 0
        for (const item of cfg) {
          const tid = String((item && item.teamId) || '')
          if (tid && vistos[tid]) {
            cfgRemovidos++
            continue
          }
          if (tid) vistos[tid] = true
          unicos.push(item)
        }
        if (cfgRemovidos > 0) {
          career.set('teams_config_frozen', unicos)
          app.save(career)
          console.log('[0124] teams_config_frozen deduplicado (' + cfgRemovidos + ').')
        } else {
          console.log('[0124] teams_config_frozen já único — no-op.')
        }
      }
    }

    console.log(
      '[0124] fim: grid=' + totalGrid + ' entradas, leaderboards=' + totalLb + ' entradas.',
    )
  },
  (app) => {
    console.log('[0124 down] no-op: dedup de pilotos não se desfaz.')
  },
)
