/// <reference path="../pb_data/types.d.ts" />
/** @type {import('../../pb_data/types').MigrateCommand} */
/**
 * Migração 0120: COMMISSIONER-SWAP-NEXTGP-01 — backfill pontual e IDEMPOTENTE.
 *
 * Carreira dz6x70tw5ce3vbr · Barcelona (CIR-0009), rodada 9, evento
 * pym864g66ieb607. O weekendProgress.officialGrid ainda traz Antonelli
 * (pil_0003) no Carro #2 da team_0006, mas desde o swap do Comissário
 * (16:45 de 23/11) o contrato ACTIVE vigente para o cockpit 2 é o de
 * Bortoleto (pil_0009). O TL1 está em 0/60 min e 0 km: nada rodado,
 * nada retroativo.
 *
 * O QUE FAZ (só neste evento, só neste campo):
 *   1. Guardas rígidos: evento com resultados/homologação ou com qualquer
 *      sessão rodada (>0 min, >0 km, stints) -> recusa (no-op);
 *   2. Troca APENAS o slot do Carro #2 da team_0006 no officialGrid (e a
 *      entrada correspondente na leaderboard do TL1, se já inicializada e
 *      sem alocação de reserva) pelo piloto do contrato PRIMARY_2 ACTIVE;
 *   3. Persiste results.weekendProgress do evento alvo.
 *
 * NÃO toca em Mônaco nem em resultados homologados anteriores.
 * Rodar de novo: no-op (grid já conforme os contratos vigentes).
 */

function contratosAtivosPorEquipe(app, careerId, year) {
  const mapa = {} // teamId -> { PRIMARY_1: driverId, PRIMARY_2: driverId, RESERVE: driverId }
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
    console.log('[0120] contratos ilegíveis: ' + err)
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

/** Nome/sigla canônicos pelo driverId (drivers + driversData). */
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
  }
  return false
}

migrate(
  (app) => {
    const CAREER_ID = 'dz6x70tw5ce3vbr'
    const EVENT_ID = 'pym864g66ieb607'

    let evento = null
    try {
      evento = app.findRecordById('season_events', EVENT_ID)
    } catch (err) {
      console.log('[0120] evento ' + EVENT_ID + ' não encontrado: ' + err)
      return
    }
    if (String(evento.getString('career_id')) !== CAREER_ID) {
      console.log('[0120] evento não pertence à carreira alvo — nada feito.')
      return
    }

    let results = {}
    try {
      results = JSON.parse(evento.getString('results') || '{}')
    } catch (err) {
      console.log('[0120] results ilegível: ' + err)
      return
    }

    // Guarda 1: nunca mexer em evento com resultados homologados.
    if (results.homologatedResult || results.homologatedSprintResult || results.raceResults) {
      console.log('[0120] evento já possui resultados — nada feito.')
      return
    }

    const wp = results.weekendProgress || {}
    const stage = String(wp.currentStage || '').toUpperCase()
    // TL1 aceito APENAS com o cronômetro ainda em 0 (sessaoJaRodou abaixo):
    // é o caso real do evento alvo — briefing feito, etapa TL1, 0/60 min, 0 km.
    if (
      stage &&
      stage !== 'GRID' &&
      stage !== 'SCHEDULED' &&
      stage !== 'BRIEFING' &&
      stage !== 'TL1'
    ) {
      console.log('[0120] etapa ' + stage + ' — fim de semana já iniciado — nada feito.')
      return
    }

    // Guarda 2: nada rodado (0 min, 0 km, sem stints). Etapa TL1 com o
    // cronômetro parado em 0/60 (briefing feito) é reconciliável: nenhuma
    // volta aconteceu, nada é retroativo.
    if (sessaoJaRodou(wp)) {
      console.log('[0120] sessão já rodada (min/km/stints) — grid intocado.')
      return
    }

    // Contratos ACTIVE vigentes no ano corrente da carreira.
    let career = null
    try {
      career = app.findRecordById('careers', CAREER_ID)
    } catch (err) {
      console.log('[0120] carreira alvo não encontrada: ' + err)
      return
    }
    // Carreira está em 2028 (current_year); contratos do swap têm start 2028.
    const year = Number(career.getInt('current_year') || 2026) || 2026
    const porEquipe = contratosAtivosPorEquipe(app, CAREER_ID, year)
    const alvo = (porEquipe['team_0006'] || {})['PRIMARY_2']
    if (!alvo) {
      console.log('[0120] sem contrato PRIMARY_2 ACTIVE para team_0006 — nada feito.')
      return
    }

    let grid = wp.officialGrid
    if (!Array.isArray(grid) || grid.length === 0) {
      console.log('[0120] officialGrid ausente — nada feito.')
      return
    }

    let mudou = 0
    let slot2Nome = '?'
    for (const slot of grid) {
      if (!slot || String(slot.teamId) !== 'team_0006' || Number(slot.carIndex) !== 2) continue
      if (String(slot.driverId) === alvo) {
        slot2Nome = String(slot.driverName || slot.driverId)
        continue
      }
      const idt = identidade(app, alvo, slot.driverNumber)
      slot.driverId = idt.driverId
      slot.driverName = idt.driverName
      slot.driverShort = idt.driverShort
      if (idt.driverNumber) slot.driverNumber = idt.driverNumber
      mudou++
      slot2Nome = idt.driverName
    }

    // Leaderboard do TL1 (se já inicializada e sem alocação de reserva): mesma troca.
    let lbMudou = 0
    const tl1 = (wp.freePracticeData || {}).TL1
    const assign = wp.tl1ReserveAssignment
    if (tl1 && Array.isArray(tl1.leaderboard) && tl1.leaderboard.length > 0) {
      if (!(assign && assign.selected)) {
        for (const e of tl1.leaderboard) {
          if (!e || String(e.teamId) !== 'team_0006') continue
          if (String(e.driverId) === alvo) continue
          // só o cockpit 2 da equipe (o outro carro fica intacto)
          if (Number(e.carIndex) === 2) {
            const idt = identidade(app, alvo, e.driverNumber)
            e.driverId = idt.driverId
            e.driverName = idt.driverName
            e.driverShort = idt.driverShort
            if (idt.driverNumber) e.driverNumber = idt.driverNumber
            lbMudou++
          }
        }
      }
    }

    if (mudou === 0 && lbMudou === 0) {
      console.log('[0120] grid já conforme os contratos vigentes — no-op (idempotente).')
      return
    }

    wp.officialGrid = grid
    results.weekendProgress = wp
    evento.set('results', results)
    app.save(evento)
    console.log(
      '[0120] backfill aplicado: ' +
        mudou +
        ' slot(s) do grid, ' +
        lbMudou +
        ' entrada(s) de treino. Carro #2 team_0006: ' +
        slot2Nome +
        ' (' +
        alvo +
        ').',
    )
  },
  (app) => {
    // Down no-op: repor Antonelli reintroduziria o defeito reportado.
    console.log('[0120 down] no-op: não se desfaz backfill de grid já homologável.')
  },
)
