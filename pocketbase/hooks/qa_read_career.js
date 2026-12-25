// pocketbase/hooks/qa_read_career.js
// APEX 2.01 — LEITURA DIAGNÓSTICA DE CARREIRA (SOMENTE LEITURA).
//
// POST /backend/v1/qa/rd-read-career
//   header: x-apex-qa-token
//   body:   { careerId?: string }
//
// POR QUE EXISTE
// --------------
// `careers` tem RLS `user_id = @request.auth.id`. O assistente entra como
// usuário de fixture de QA, então só enxerga a carreira de fixture — e não
// consegue investigar uma carreira real do dono (elenco, grid, classificação).
// Esta rota lê pelo `$app`, que NÃO passa pelas regras de API.
//
// SEGURANÇA
// ---------
// - Exige o token de QA (mesmo esquema das outras rotas /qa/*).
// - É SOMENTE LEITURA: nenhum set/save/delete de carreira, evento ou piloto.
// - Sem `careerId`, devolve apenas a LISTA (id, nome, equipe, dono) para
//   localizar a carreira; com `careerId`, devolve o retrato do fim de semana.
// - Não devolve e-mail completo do dono: só o início + domínio.
//
// TUDO INLINE: PocketBase executa cada callback numa VM separada, então
// funções declaradas no topo do arquivo não existem em tempo de execução.

routerAdd('POST', '/backend/v1/qa/rd-read-career', (c) => {
  const esperado = String(
    $os.getenv('QA_SELFTEST_TOKEN') || $os.getenv('APEX_QA_TOKEN') || '',
  ).trim()
  const recebido = String(c.request.header.get('x-apex-qa-token') || '').trim()
  if (!esperado || !recebido || esperado !== recebido) {
    return c.json(403, { error: 'forbidden', envPresent: esperado.length > 0 })
  }

  // Decodificador de campo json: no goja o campo chega como ARRAY DE BYTES e
  // `Array.isArray` responde true para ele. Sem decodificar, a leitura devolve
  // lista de números (o primeiro é o byte 91 = '[').
  const decodifica = (bruto, padrao) => {
    if (bruto === null || bruto === undefined) return padrao
    if (typeof bruto === 'string') {
      try {
        return JSON.parse(bruto)
      } catch (_) {
        return padrao
      }
    }
    if (Array.isArray(bruto)) {
      let ehBytes = bruto.length > 0
      for (let i = 0; i < bruto.length; i++) {
        const n = Number(bruto[i])
        if (!(n >= 0 && n <= 255)) {
          ehBytes = false
          break
        }
      }
      if (ehBytes) {
        let dec = ''
        for (let i = 0; i < bruto.length; i++) dec += String.fromCharCode(Number(bruto[i]))
        try {
          return JSON.parse(dec)
        } catch (_) {
          return padrao
        }
      }
      return bruto
    }
    return padrao
  }

  const body = c.requestInfo().body || {}
  const careerId = String(body.careerId || '').trim()
  const eventId = String(body.eventId || '').trim()

  // ---------- MODO GRID DE UM EVENTO ----------
  if (eventId) {
    let ev = null
    try {
      ev = $app.findRecordById('season_events', eventId)
    } catch (e) {
      return c.json(404, { ok: false, error: 'event_not_found' })
    }
    const res = decodifica(ev.get('results'), {}) || {}
    const wp = res.weekendProgress || {}
    const grid = Array.isArray(wp.officialGrid) ? wp.officialGrid : []
    const linhas = []
    for (let i = 0; i < grid.length; i++) {
      const g = grid[i]
      linhas.push({
        pos: Number(g.gridPosition || i + 1),
        driverId: String(g.driverId || ''),
        nome: String(g.driverName || ''),
        equipe: String(g.teamName || ''),
        carIndex: g.carIndex === undefined ? null : Number(g.carIndex),
        isPlayerTeam: Boolean(g.isPlayerTeam),
        fase: String(g.phaseReached || ''),
      })
    }
    // Contagem por equipe, para revelar cockpit vazio
    const porEquipe = {}
    for (let i = 0; i < linhas.length; i++) {
      const t = linhas[i].equipe || '?'
      if (!porEquipe[t]) porEquipe[t] = []
      porEquipe[t].push(linhas[i].driverId)
    }
    return c.json(200, {
      ok: true,
      event: {
        id: ev.id,
        round: Number(ev.get('round')),
        track: String(ev.getString('track_name') || ''),
        status: String(ev.getString('status') || ''),
        etapa: String(wp.currentStage || ''),
        formato: String(ev.getString('weekend_format') || ''),
      },
      gridSize: linhas.length,
      grid: linhas,
      porEquipe,
      temPlano: Boolean(res.strategyPlan),
      estrategia: res.strategyPlan || null,
      estadoCorrida: res.interactiveSessionState
        ? {
            pilotoNoEstado: Array.isArray(res.interactiveSessionState.drivers)
              ? res.interactiveSessionState.drivers.length
              : 0,
            volta: Number(res.interactiveSessionState.currentSimulatedLap || 0),
            terminou: Boolean(res.interactiveSessionState.isFinished),
            oficializado: Boolean(res.interactiveSessionState.isOfficialized),
          }
        : null,
      inventarioPneus: Object.keys(wp.tyreInventory || {}).length,
      splitsDaQuaili: Object.keys(wp.qualifyingData || {}).length,
    })
  }

  // ---------- MODO LISTA ----------
  if (!careerId) {
    let carreiras = []
    try {
      carreiras = $app.findRecordsByFilter('careers', '', '-updated', 200, 0, {})
    } catch (e) {
      return c.json(500, { ok: false, error: String(e) })
    }
    const lista = []
    for (let i = 0; i < carreiras.length; i++) {
      const r = carreiras[i]
      const dono = String(r.getString('user_id') || '')
      let donoDesc = '?'
      try {
        const u = $app.findRecordById('users', dono)
        const email = String(u.getString('email') || '')
        const partes = email.split('@')
        donoDesc = String(partes[0] || '').slice(0, 3) + '***@' + String(partes[1] || '')
      } catch (_) {}
      const tf = decodifica(r.get('teams_config_frozen'), [])
      lista.push({
        id: r.id,
        name: String(r.getString('name') || ''),
        managedTeamId: String(r.getString('managed_team_id') || ''),
        universe: String(r.getString('universe_type') || ''),
        currentYear: Number(r.get('current_year')),
        equipesCongeladas: Array.isArray(tf) ? tf.length : 0,
        dono: donoDesc,
        updated: String(r.getString('updated') || ''),
      })
    }
    return c.json(200, { ok: true, total: lista.length, carreiras: lista })
  }

  // ---------- MODO RETRATO DO FIM DE SEMANA ----------
  let career = null
  try {
    career = $app.findRecordById('careers', careerId)
  } catch (e) {
    return c.json(404, { ok: false, error: 'career_not_found' })
  }

  const tf = decodifica(career.get('teams_config_frozen'), [])
  const managed = String(career.getString('managed_team_id') || '')
  const minhaEquipe = (Array.isArray(tf) ? tf : []).find((t) => String(t.teamId || '') === managed)

  let eventos = []
  try {
    eventos = $app.findRecordsByFilter('season_events', 'career_id = {:c}', 'round', 60, 0, {
      c: careerId,
    })
  } catch (_) {}

  const resumoEventos = []
  for (let i = 0; i < eventos.length; i++) {
    const ev = eventos[i]
    const res = decodifica(ev.get('results'), {}) || {}
    const wp = res.weekendProgress || {}
    const grid = Array.isArray(wp.officialGrid) ? wp.officialGrid : []
    const cl = (res.homologatedResult && res.homologatedResult.classification) || []
    resumoEventos.push({
      id: ev.id,
      round: Number(ev.get('round')),
      track: String(ev.getString('track_name') || ''),
      status: String(ev.getString('status') || ''),
      etapa: String(wp.currentStage || ''),
      formato: String(ev.getString('weekend_format') || ''),
      gridSize: grid.length,
      classificados: Array.isArray(cl) ? cl.length : 0,
      temPlanoEstrategia: Boolean(res.strategyPlan),
    })
  }

  return c.json(200, {
    ok: true,
    career: {
      id: career.id,
      name: String(career.getString('name') || ''),
      universe: String(career.getString('universe_type') || ''),
      currentYear: Number(career.get('current_year')),
      managedTeamId: managed,
    },
    minhaEquipe: minhaEquipe || null,
    equipesCongeladas: Array.isArray(tf) ? tf.length : 0,
    eventos: resumoEventos,
  })
})
