// TEMPORARIO — APEX-PNEUS-01: cria estoque de pneus de FIXTURE para
// homologacao visual da pagina. APAGAR depois da captura.
//
// POST /backend/v1/qa/rd-tyre-fixture?career_id=...&mode=seed|clear
// Seguranca: credencial de QA + RD_QA_FIXTURE_CLEANUP + carreira "QA_".
routerAdd('POST', '/backend/v1/qa/rd-tyre-fixture', (c) => {
  const qaEsperado = String(
    $os.getenv('QA_SELFTEST_TOKEN') || $os.getenv('QA_BOOTSTRAP_TOKEN') || '',
  ).trim()
  const qaRecebido = String(c.request.header.get('x-apex-qa-token') || '').trim()
  if (!qaEsperado || !qaRecebido || qaEsperado !== qaRecebido) {
    return c.json(403, { error: 'forbidden' })
  }
  let ambiente = ''
  try {
    ambiente = String($os.getenv('RD_QA_FIXTURE_CLEANUP') || '')
  } catch (_) {}
  if (ambiente === '') {
    try {
      ambiente = String($secrets.get('RD_QA_FIXTURE_CLEANUP') || '')
    } catch (_) {}
  }
  const n = ambiente.trim().toLowerCase()
  if (!(n === 'true' || n === '1')) {
    return c.json(403, { ok: false, error: 'Ambiente de QA nao autorizado.' })
  }

  const q = c.request.url.query()
  const careerId = String(q.get('career_id') || '').trim()
  const modo = String(q.get('mode') || 'seed')
  if (!careerId) return c.json(400, { ok: false, error: 'career_id obrigatorio.' })

  let carreira = null
  try {
    carreira = $app.findRecordById('careers', careerId)
  } catch (_) {
    return c.json(404, { ok: false, error: 'Carreira nao encontrada.' })
  }
  const nomeCarreira = String(carreira.getString('name') || '')
  if (nomeCarreira.indexOf('QA_') !== 0 && nomeCarreira.indexOf('QA ') !== 0) {
    return c.json(400, { ok: false, error: 'Somente carreira de fixture pode receber estoque de QA.' })
  }

  // evento aberto da temporada do ano corrente
  let season = null
  try {
    season = $app.findFirstRecordByData(
      'seasons',
      'career_id',
      careerId,
    )
  } catch (_) {
    season = null
  }
  if (!season) return c.json(404, { ok: false, error: 'Temporada nao encontrada.' })

  let evento = null
  try {
    const evs = $app.findRecordsByFilter(
      'season_events',
      'season_id = {:s}',
      'round',
      1,
      0,
      { s: season.id },
    )
    evento = evs.length ? evs[0] : null
  } catch (_) {
    evento = null
  }
  if (!evento) return c.json(404, { ok: false, error: 'Evento nao encontrado.' })

  // cockpit do jogador
  const cockpit = []
  try {
    const cs = $app.findRecordsByFilter(
      'driver_contracts',
      'career_id = {:c}',
      'role',
      10,
      0,
      { c: careerId },
    )
    for (const r of cs) {
      const role = String(r.getString('role') || '')
      if (role === 'PRIMARY_1' || role === 'PRIMARY_2') {
        cockpit.push({
          driverId: String(r.getString('driver_id') || ''),
          carIndex: role === 'PRIMARY_1' ? 1 : 2,
        })
      }
    }
  } catch (_) {}

  if (modo === 'clear') {
    try {
      const res = (evento.get('results') || {}) as Record<string, unknown>
      const progress = (res.weekendProgress || {}) as Record<string, unknown>
      delete progress.tyreInventory
      const novo = { ...res, weekendProgress: progress, __qa_tyre_fixture: false }
      evento.set('results', novo)
      $app.save(evento)
      return c.json(200, { ok: true, mode: 'clear' })
    } catch (e) {
      return c.json(500, { ok: false, error: String(e) })
    }
  }

  // SEED: 19 jogos no perfil da arte (5 S, 4 M, 4 H, 3 I, 3 W)
  const plano = [
    ['SOFT', 5],
    ['MEDIUM', 4],
    ['HARD', 4],
    ['INTERMEDIATE', 3],
    ['WET', 3],
  ]
  const usados = {
    'S-02': { wearPct: 22, lapsUsed: 8 },
    'M-01': { wearPct: 36, lapsUsed: 18 },
  }
  try {
    const res = (evento.get('results') || {}) as Record<string, unknown>
    const progress = (res.weekendProgress || {}) as Record<string, unknown>
    const inv = {}
    for (const par of plano) {
      const comp = par[0]
      const total = par[1]
      const prefixo = comp.charAt(0)
      const lista = []
      for (let i = 1; i <= total; i++) {
        const id = prefixo + '-' + (i < 10 ? '0' + i : String(i))
        const usado = usados[id]
        const wear = usado ? usado.wearPct : 0
        const laps = usado ? usado.lapsUsed : 0
        lista.push({
          id: id,
          compound: comp,
          setNumber: i,
          wearPct: wear,
          lifePct: 100 - wear,
          condition: wear === 0 ? 'NOVO' : wear < 30 ? 'POUCO_USO' : 'USADO',
          isNew: wear === 0,
          isAvailable: !(id === 'M-01'),
          allocatedToDriverId: cockpit.length ? cockpit[0].driverId : '',
          allocatedToCarIndex: 1,
          lapsUsed: laps,
        })
      }
      inv[comp] = lista
    }

    // o inventario real e indexado por PILOTO
    const porPiloto = {}
    for (const ck of cockpit) {
      if (ck.carIndex !== 1) continue
      porPiloto[ck.driverId] = []
      for (const comp of Object.keys(inv)) {
        for (const set of inv[comp]) porPiloto[ck.driverId].push(set)
      }
    }
    if (Object.keys(porPiloto).length === 0) {
      porPiloto['qa_driver_1'] = []
      for (const comp of Object.keys(inv)) {
        for (const set of inv[comp]) porPiloto['qa_driver_1'].push(set)
      }
    }

    const novoProgress = { ...progress, tyreInventory: porPiloto }
    const novoRes = { ...res, weekendProgress: novoProgress, __qa_tyre_fixture: true }
    evento.set('results', novoRes)
    $app.save(evento)

    return c.json(200, {
      ok: true,
      mode: 'seed',
      career: nomeCarreira,
      event: evento.id,
      drivers: Object.keys(porPiloto),
      total_sets: Object.keys(porPiloto).length
        ? porPiloto[Object.keys(porPiloto)[0]].length
        : 0,
    })
  } catch (e) {
    return c.json(500, { ok: false, error: String(e) })
  }
})
