/// <reference path="../pb_data/types.d.ts" />
/** @type {import('../../pb_data/types').MigrateCommand} */
/**
 * Migração 0121: COMMISSIONER-SWAP-NEXTGP-01 — backfill CORRETIVO (idempotente).
 *
 * A 0120 rodou como NO-OP: foi aplicada com o guarda de etapa que recusava
 * `TL1`, mas o evento alvo (Barcelona, rodada 9, briefing feito) está exatamente
 * em `currentStage = 'TL1'` com o cronômetro parado (0/60 min, 0 km — a
 * reconciliação do serviço frontend usa os mesmos guardas e é a rede de
 * segurança para os próximos GPs). Esta 0121 reexecuta a MESMA operação da 0120
 * com o guarda corrigido: TL1 é reconciliável APENAS quando nenhuma sessão
 * rodou (>0 min, >0 km, stints ou voltas reais ⇒ recusa).
 *
 * Idempotente: rodar de novo com o grid já conforme é no-op.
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
    console.log('[0121] contratos ilegíveis: ' + err)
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

    let evento = null
    try {
      evento = app.findRecordById('season_events', EVENT_ID)
    } catch (err) {
      console.log('[0121] evento ' + EVENT_ID + ' não encontrado: ' + err)
      return
    }
    if (String(evento.getString('career_id')) !== CAREER_ID) {
      console.log('[0121] evento não pertence à carreira alvo — nada feito.')
      return
    }

    let results = {}
    try {
      results = evento.get('results')
      if (!results || typeof results !== 'object' || results.length !== undefined) {
        results = JSON.parse(evento.getString('results') || '{}')
      }
    } catch (err) {
      console.log('[0121] results ilegível: ' + err)
      return
    }

    // Guarda 1: nunca mexer em evento com resultados homologados.
    if (results.homologatedResult || results.homologatedSprintResult || results.raceResults) {
      console.log('[0121] evento já possui resultados — nada feito.')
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
      console.log('[0121] etapa ' + stage + ' — fim de semana já iniciado — nada feito.')
      return
    }

    // Guarda 2: nada rodado (0 min, 0 km, sem stints nem voltas reais).
    if (sessaoJaRodou(wp)) {
      console.log('[0121] sessão já rodada (min/km/stints) — grid intocado.')
      return
    }

    // Contratos ACTIVE vigentes no ano corrente da carreira (2028).
    let career = null
    try {
      career = app.findRecordById('careers', CAREER_ID)
    } catch (err) {
      console.log('[0121] carreira alvo não encontrada: ' + err)
      return
    }
    const year = Number(career.getInt('current_year') || 2026)
    const porEquipe = contratosAtivosPorEquipe(app, CAREER_ID, year)
    const alvo = (porEquipe[TEAM_ID] || {})['PRIMARY_2']
    if (!alvo) {
      console.log('[0121] sem contrato PRIMARY_2 ACTIVE para ' + TEAM_ID + ' — nada feito.')
      return
    }

    const grid = wp.officialGrid
    if (!Array.isArray(grid) || grid.length === 0) {
      console.log('[0121] officialGrid ausente — nada feito.')
      return
    }

    let mudou = 0
    let slot2Nome = '?'
    for (const slot of grid) {
      if (!slot || String(slot.teamId) !== TEAM_ID || Number(slot.carIndex) !== 2) continue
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
          if (!e || String(e.teamId) !== TEAM_ID) continue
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
      console.log('[0121] grid já conforme os contratos vigentes — no-op (idempotente).')
      return
    }

    wp.officialGrid = grid
    results.weekendProgress = wp
    evento.set('results', results)
    app.save(evento)
    console.log(
      '[0121] backfill aplicado: ' +
        mudou +
        ' slot(s) do grid, ' +
        lbMudou +
        ' entrada(s) de treino. Carro #2 ' +
        TEAM_ID +
        ': ' +
        slot2Nome +
        ' (' +
        alvo +
        ').',
    )
  },
  (app) => {
    // Down no-op: repor Antonelli reintroduziria o defeito reportado.
    console.log('[0121 down] no-op: não se desfaz backfill de grid ainda não rodado.')
  },
)
