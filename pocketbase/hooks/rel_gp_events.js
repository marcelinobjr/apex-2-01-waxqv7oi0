// pocketbase/hooks/rel_gp_events.js
// APEX GP Manager 2.0 — REL-01: GATILHOS REAIS NO FECHAMENTO DE GP
//
// PONTO DE ENTRADA ÚNICO DOS GATILHOS ESPORTIVOS.
//
// POR QUE UM HOOK DE FECHAMENTO
// ----------------------------
// A spec é explícita: "Não adicionar consultas ao banco por volta, por oponente
// ou por mensagem de rádio. Pré-carregue ou derive os dados no contexto da
// sessão; acumule e persista os eventos pelo fluxo existente de
// fechamento/checkpoint." E: "Não degradar o desempenho do fechamento de GP,
// especialmente as otimizações de batch já homologadas."
//
// Então os gatilhos rodam UMA vez por GP, sobre o resultado JÁ GRAVADO, sem
// tocar no caminho crítico da corrida. Custo: 3 leituras + N escritas
// pequenas, no máximo 6 eventos por equipe por GP.
//
// FONTES (todas fatos já registrados — nada inferido de rádio ou notícia):
//   season_events.results  -> classificação, pontos, incidentes com otherDriverId
//   driver_contracts       -> hierarquia (PRIMARY_1 / PRIMARY_2)
//   driver_relation_events -> idempotência por event_key
//
// GATILHOS AQUI:  HIERARCHY · TITLE_FIGHT · ON_TRACK
// GATILHOS NO CLIENTE (dependem do estado da corrida, que só a sessão tem):
//                 TEAM_ORDER (teamOrdersService)
//
// O que NÃO existe e portanto não é gerado:
//   UPGRADE_PRIORITY — o carro é da equipe, não há upgrade por piloto (T09).

// ============================================================================
// POST /backend/v1/relations/process-gp
// ============================================================================
routerAdd('POST', '/backend/v1/relations/process-gp', (c) => {
  const authRecord = c.auth
  if (!authRecord) throw new UnauthorizedError('Usuário não autenticado.')
  const userId = authRecord.id

  const body = c.requestInfo().body || {}
  const careerId = String(body.career_id || '').trim()
  const eventId = String(body.event_id || '').trim()

  if (!careerId || !eventId) {
    throw new BadRequestError('career_id e event_id são obrigatórios.')
  }

  let career
  try {
    career = $app.findRecordById('careers', careerId)
  } catch (e) {
    return c.json(404, { error: 'Carreira não encontrada' })
  }
  const role = String(authRecord.get('role') || '')
  const isAdmin = role === 'SUPERADMIN' || role === 'admin'
  if (!isAdmin && String(career.get('user_id') || '') !== userId) {
    return c.json(403, { error: 'Carreira de outro usuário' })
  }

  const managedTeamId = String(career.get('managed_team_id') || '')
  if (!managedTeamId) {
    return c.json(200, { success: true, created: 0, reason: 'Carreira sem equipe gerenciada.' })
  }

  // ---------------------------------------------------------------
  // 1. Resultado do evento
  // ---------------------------------------------------------------
  let event
  try {
    event = $app.findRecordById('season_events', eventId)
  } catch (e) {
    return c.json(404, { error: 'Evento não encontrado' })
  }
  if (String(event.get('career_id') || '') !== careerId) {
    return c.json(400, { error: 'Evento não pertence à carreira.' })
  }

  const status = String(event.get('status') || '')
  if (status !== 'COMPLETED' && status !== 'RECOVERABLE') {
    return c.json(200, {
      success: true,
      created: 0,
      reason: 'Evento ainda não homologado (status ' + status + '). Nada a processar.',
    })
  }

  const seasonYear = Number(event.get('year') || career.get('current_year') || 0)
  const round = Number(event.get('round') || 0)

  // LIMITAÇÃO CONHECIDA DO POCKETBASE NESTE PROJETO (medida em 25/12/2026):
  // `record.get('campo_json')` NÃO devolve o JSON em hooks — devolve null ou o
  // JSON explodido em array de caracteres. É a mesma armadilha que já quebrou o
  // `/race/save-session-state` (que apagava o `weekendProgress`).
  //
  // Tentamos os três acessores, do mais bruto ao mais alto nível, e ficamos com
  // o primeiro que der um objeto:
  //   1. event.getRaw('results')   -> valor cru da coluna
  //   2. event.getString('results')-> texto JSON da coluna
  //   3. event.get('results')      -> último recurso
  let results = null
  try {
    const raw = event.getRaw('results')
    if (raw != null) results = raw
  } catch (e) {
    /* segue */
  }
  if (results == null) {
    try {
      const txt = event.getString('results')
      if (txt) results = txt
    } catch (e) {
      /* segue */
    }
  }
  if (results == null) {
    try {
      results = event.get('results')
    } catch (e) {
      results = null
    }
  }

  // MEDIDO NO BANCO (25/12/2026): `event.get('results')` no PocketBase 0.36
  // pode chegar como STRING JSON e, em alguns caminhos, como ARRAY DE
  // CARACTERES (o JSON explodido em índices "0".."N"). O primeiro teste real
  // devolveu `resultKeys: ["0","1",...]` — 132 caracteres, não um objeto.
  //
  // Normalização defensiva: string → parse; array de caracteres → join e parse;
  // array de um objeto → primeiro item. Sem isto o hook "não acha" o resultado
  // de um GP que existe.
  if (Array.isArray(results)) {
    const soString = results.every((x) => typeof x === 'string' && x.length <= 2)
    if (soString) {
      try {
        results = JSON.parse(results.join(''))
      } catch (e) {
        results = null
      }
    } else if (results.length === 1 && typeof results[0] === 'object') {
      results = results[0]
    } else {
      results = null
    }
  } else if (typeof results === 'string') {
    try {
      results = JSON.parse(results)
    } catch (e) {
      results = null
    }
  }
  // FALLBACK CANÔNICO: se o hook não conseguiu ler o JSON do registro (defeito
  // conhecido do PocketBase 0.36 com campos JSON), aceitamos o resultado vindo
  // no corpo. A tela de fechamento de GP JÁ TEM esse objeto em memória
  // (`interactiveState`), então ela é a fonte natural — e isso evita depender de
  // um acessor que este ambiente não entrega.
  //
  // REGRA: o payload enviado é o ÚNICO caminho que funciona hoje aqui. O código
  // de leitura acima fica como best-effort para quando o acessor funcionar.
  if ((!results || typeof results !== 'object') && body.results_payload) {
    let p = body.results_payload
    if (typeof p === 'string') {
      try {
        p = JSON.parse(p)
      } catch (e) {
        p = null
      }
    }
    if (p && typeof p === 'object') results = p
  }

  if (!results || typeof results !== 'object') {
    return c.json(200, {
      success: true,
      created: 0,
      reason:
        'Evento sem resultado legível. Envie `results_payload` no corpo (o hook não ' +
        'consegue ler o campo JSON `results` neste PocketBase).',
    })
  }

  // FORMATO REAL MEDIDO NO BANCO (25/12/2026): o motor grava
  // `results.raceResults` — NÃO `classification`. Cada item traz
  // { driverId, driverName, position, points, status, gapToWinnerS, ... }.
  //
  // A primeira versão deste hook procurava `classification` e recebia
  // "Resultado sem classificação" com 22 pilotos gravados. Corrigido aqui, com
  // os nomes conferidos no registro real do GP da China (o8oudzm4b2g62fb):
  //   results.raceResults[0] = { driverId: 'pil_0057', position: 1, points: 25, ... }
  //
  // Aceitamos também `homologatedResult.classification` se existir, e o antigo
  // `classification` como último recurso, para não quebrar formato futuro.
  let classification =
    results.raceResults || results.classification || results.finalClassification || []
  if ((!classification || classification.length === 0) && results.homologatedResult) {
    const hom = results.homologatedResult
    classification = hom.classification || hom.raceResults || hom.results || []
  }
  if (!Array.isArray(classification) || classification.length === 0) {
    return c.json(200, {
      success: true,
      created: 0,
      reason: 'Resultado sem classificação (procurado em raceResults/classification).',
      resultKeys: Object.keys(results || {}),
    })
  }

  function driverIdOf(item) {
    return String(item.driverId || item.driver_id || item.id || '').trim()
  }
  function positionOf(item) {
    return Number(item.position || item.finalPosition || item.pos || 0)
  }
  function pointsOf(item) {
    return Number(item.points || 0)
  }

  const posByDriver = {}
  const ptsByDriver = {}
  for (const item of classification) {
    const id = driverIdOf(item)
    if (!id) continue
    posByDriver[id] = positionOf(item)
    ptsByDriver[id] = pointsOf(item)
  }

  // ---------------------------------------------------------------
  // 2. Os dois pilotos do jogador (hierarquia REAL do contrato)
  // ---------------------------------------------------------------
  const contracts = $app.findRecordsByFilter(
    'driver_contracts',
    'career_id = {:cid} && team_id = {:tid} && contract_status = "ACTIVE"',
    '',
    20,
    0,
    { cid: careerId, tid: managedTeamId },
  )

  const primary1 = contracts.find
    ? contracts.find((r) => r.getString('role') === 'PRIMARY_1')
    : null
  const primary2 = contracts.find
    ? contracts.find((r) => r.getString('role') === 'PRIMARY_2')
    : null

  // ===============================================================
  // Helpers de gravação (idempotentes)
  // ===============================================================
  const created = []
  const skipped = []

  function findDriverName(driverId) {
    try {
      const d = $app.findRecordById('drivers', driverId)
      return d.getString('nome') || d.getString('name') || driverId
    } catch (e) {
      return driverId
    }
  }

  /** Já existe este acontecimento nesta carreira? */
  function exists(eventKey) {
    const found = $app.findRecordsByFilter(
      'driver_relation_events',
      'career_id = {:cid} && event_key = {:k}',
      '',
      1,
      0,
      { cid: careerId, k: eventKey },
    )
    return found.length > 0
  }

  function stateOf(s) {
    if (s >= 80) return 'ALLY'
    if (s >= 65) return 'GOOD'
    if (s >= 45) return 'NEUTRAL'
    if (s >= 30) return 'TENSION'
    if (s >= 15) return 'RIVALRY'
    return 'HOSTILE'
  }

  /**
   * Aplica um evento numa direção, com o MESMO teto por GP do hook principal
   * (±16/pareamento/GP). Não faz chamada HTTP: grava direto, para o fechamento
   * ser UMA passada.
   */
  function applyEvent(params) {
    const from = String(params.fromDriverId || '')
    const to = String(params.toDriverId || '')
    if (!from || !to || from === to) return

    if (exists(params.eventKey)) {
      skipped.push({ eventKey: params.eventKey, reason: 'já aplicado' })
      return
    }

    const relCol = $app.findCollectionByNameOrId('driver_relations')
    const evtCol = $app.findCollectionByNameOrId('driver_relation_events')

    const found = $app.findRecordsByFilter(
      'driver_relations',
      'career_id = {:cid} && from_driver_id = {:f} && to_driver_id = {:t}',
      '',
      1,
      0,
      { cid: careerId, f: from, t: to },
    )
    let rel = found.length > 0 ? found[0] : null
    const scoreBefore = rel ? Number(rel.get('score') || 50) : 50

    // teto por GP para este par/direção
    let jaAplicado = 0
    if (seasonYear && round) {
      const destaGp = $app.findRecordsByFilter(
        'driver_relation_events',
        'career_id = {:cid} && from_driver_id = {:f} && to_driver_id = {:t} && season_year = {:y} && round = {:r}',
        '',
        100,
        0,
        { cid: careerId, f: from, t: to, y: seasonYear, r: round },
      )
      for (const e of destaGp) jaAplicado = jaAplicado + Math.abs(Number(e.get('delta')) || 0)
    }

    let delta = Math.round(Number(params.delta) || 0)
    const restante = Math.max(0, 16 - jaAplicado)
    if (Math.abs(delta) > restante) delta = delta > 0 ? restante : -restante
    if (delta === 0) {
      skipped.push({ eventKey: params.eventKey, reason: 'teto por GP atingido' })
      return
    }

    const scoreAfter = Math.max(0, Math.min(100, scoreBefore + delta))

    if (!rel) {
      rel = new Record(relCol)
      rel.set('career_id', careerId)
      rel.set('user_id', userId)
      rel.set('from_driver_id', from)
      rel.set('to_driver_id', to)
      rel.set('hierarchy_grudges', 0)
      rel.set('order_complied', 0)
      rel.set('order_reluctant', 0)
      rel.set('order_refused', 0)
      rel.set('on_track_incidents', 0)
      rel.set('positive_events', 0)
      rel.set('conflicts_active', 0)
    }
    rel.set('score', scoreAfter)
    rel.set('state', stateOf(scoreAfter))
    rel.set('last_reason_label', String(params.reasonLabel || '').slice(0, 120))
    rel.set('last_reason', String(params.reason || '').slice(0, 300))
    rel.set('last_event_key', params.eventKey)
    rel.set('last_delta', delta)
    if (seasonYear) rel.set('last_season_year', seasonYear)
    if (round) rel.set('last_round', round)

    if (params.counter) {
      const atual = Number(rel.get(params.counter) || 0)
      rel.set(params.counter, atual + 1)
    }
    if (delta < 0) {
      if (seasonYear) {
        rel.set('last_conflict_season', seasonYear)
        rel.set('recovery_anchor_season', seasonYear)
      }
      if (round) {
        rel.set('last_conflict_round', round)
        rel.set('recovery_anchor_round', round)
      }
    }

    $app.save(rel)

    const evt = new Record(evtCol)
    evt.set('career_id', careerId)
    evt.set('user_id', userId)
    evt.set('from_driver_id', from)
    evt.set('to_driver_id', to)
    evt.set('event_key', params.eventKey)
    evt.set('trigger', params.trigger)
    evt.set('delta', delta)
    evt.set('score_before', scoreBefore)
    evt.set('score_after', scoreAfter)
    evt.set('reason_label', String(params.reasonLabel || '').slice(0, 120))
    evt.set('reason', String(params.reason || '').slice(0, 300))
    if (seasonYear) evt.set('season_year', seasonYear)
    if (round) evt.set('round', round)
    evt.set('event_id', eventId)
    $app.save(evt)

    created.push({
      eventKey: params.eventKey,
      from: from,
      to: to,
      delta: delta,
      trigger: params.trigger,
    })
  }

  // ===============================================================
  // GATILHO A — HIERARQUIA (seção 4.A da spec)
  // ===============================================================
  //
  // "Segundo piloto pode se sentir injustiçado quando supera repetidamente o
  //  primeiro e continua preterido."
  //
  // FATO NECESSÁRIO: o segundo tem mais pontos ACUMULADOS no campeonato que o
  // primeiro. Pontos da temporada, não desta prova: o sentimento é de
  // temporada, não de domingo.
  let hierarchyInfo = null
  if (primary1 && primary2) {
    const p1 = primary1.getString('driver_id')
    const p2 = primary2.getString('driver_id')

    // REL-PERF-01 (26/12/2026) — ESTA FUNÇÃO CAUSAVA OS 34 SEGUNDOS.
    //
    // MEDIDO nos logs de produção (26/12/2026 03:01:55):
    //   POST /backend/v1/relations/process-gp ....... 34,01 s
    //   erro: "write: connection reset by peer"
    //
    // O jogador fechou o GP e a tela ficou travada. A causa: `seasonPoints(driverId)`
    // era chamada DUAS vezes (uma por piloto) e, em cada chamada, relia os 60
    // eventos da temporada do banco E fazia JSON.parse do `results` de cada um
    // — o mesmo dado caro, duas vezes, para responder a mesma pergunta.
    //
    // Agora é UMA passada: lê os eventos uma vez e soma o acumulado dos dois
    // pilotos no mesmo laço. Resposta idêntica, metade das leituras.
    function seasonPointsPair(idA, idB) {
      const totals = { a: 0, b: 0 }

      // REL-STANDINGS-PAYLOAD-01 (26/12/2026) — O ACUMULADO TEM DE VIR DO CLIENTE.
      //
      // FATO MEDIDO: este PocketBase NÃO ENTREGA o campo JSON `results` de um
      // `findRecordById`/`findRecordsByFilter` de outro evento — é a mesma
      // limitação que o `process-gp` já documenta para o evento corrente (por
      // isso ele exige `results_payload` no corpo). Consequência: qualquer
      // varredura de temporada feita AQUI lê `results` vazio e soma 0.
      //
      // O cliente (a tela) LÊ todos os eventos antes de chamar esta rota. Então
      // ele manda o acumulado pronto em `season_points` = { driverId: pontos }.
      // Sem esse mapa, cai na varredura abaixo (que pode dar 0) — e nesse caso
      // o gatilho de HIERARQUIA simplesmente não dispara, em vez de disparar
      // com número inventado.
      const mapaPontos = body.season_points
      if (mapaPontos && typeof mapaPontos === 'object') {
        const a = Number(mapaPontos[idA] || 0)
        const b = Number(mapaPontos[idB] || 0)
        if (Number.isFinite(a) && Number.isFinite(b) && (a > 0 || b > 0)) {
          totals.a = a
          totals.b = b
          return totals
        }
      }

      let events = []
      // REL-SCHEMA-01 (26/12/2026) — A CONSULTA ESTAVA SEMPRE VAZIA.
      //
      // MEDIDO: a coleção `season_events` NÃO TEM campo `year`. Ela tem
      // `season_id`. O filtro `year = {:y}` recebia `undefined`, voltava zero
      // linhas, e por isso `pts1`/`pts2` davam 0 em toda chamada — mesmo depois
      // de corrigir o caminho da classificação.
      //
      // Agora: filtra por `career_id` (que existe) e separa a temporada pelo
      // `season_id` em memória, que é o vínculo real.
      try {
        events = $app.findRecordsByFilter('season_events', 'career_id = {:cid}', '', 200, 0, {
          cid: careerId,
        })
      } catch (e) {
        return totals
      }
      // season_id do evento que está sendo processado — só ele conta.
      let seasonIdAtual = ''
      try {
        seasonIdAtual = String($app.findRecordById('season_events', eventId).get('season_id') || '')
      } catch (e) {
        seasonIdAtual = ''
      }
      for (const ev of events) {
        const st = String(ev.get('status') || '')
        if (st !== 'COMPLETED' && st !== 'RECOVERABLE') continue
        if (seasonIdAtual && String(ev.get('season_id') || '') !== seasonIdAtual) continue
        let res = null
        try {
          res = ev.get('results')
        } catch (e) {
          res = null
        }
        if (res && typeof res === 'string') {
          try {
            res = JSON.parse(res)
          } catch (e) {
            res = null
          }
        }
        if (!res || typeof res !== 'object') continue

        // REL-CLASSIF-PATH-01 (26/12/2026) — O CAMINHO CERTO DA CLASSIFICAÇÃO.
        //
        // MEDIDO no GP do Japão (rodada 3): `results.classification` NÃO existe.
        // A classificação oficial é gravada em `results.homologatedResult.classification`
        // (22 linhas, com `points`). Lendo só a raiz, `pts1` e `pts2` voltavam
        // SEMPRE 0, a vantagem nunca passava de 6 e o gatilho de HIERARQUIA
        // nunca disparava — o sistema parecia pronto e não fazia nada.
        //
        // Aqui lemos as duas formas, sem duplicar contagem: a primeira que
        // existir é a oficial.
        const fontes = [
          res.homologatedResult && res.homologatedResult.classification,
          res.classification,
          res.finalClassification,
          res.drivers,
        ]
        let cls = null
        for (const f of fontes) {
          if (Array.isArray(f) && f.length > 0) {
            cls = f
            break
          }
        }
        if (!cls) continue
        for (const it of cls) {
          const id = String(it.driverId || it.driver_id || it.id || '')
          if (id === idA) totals.a = totals.a + Number(it.points || 0)
          else if (id === idB) totals.b = totals.b + Number(it.points || 0)
        }
      }
      return totals
    }

    const somaPontos = seasonPointsPair(p1, p2)
    const pts1 = somaPontos.a
    const pts2 = somaPontos.b

    hierarchyInfo = { p1, p2, pts1, pts2 }

    const vantagem = pts2 - pts1
    if (vantagem > 6) {
      // reincidência: o contador vem da própria relação
      const relFound = $app.findRecordsByFilter(
        'driver_relations',
        'career_id = {:cid} && from_driver_id = {:f} && to_driver_id = {:t}',
        '',
        1,
        0,
        { cid: careerId, f: p2, t: p1 },
      )
      const grudges = relFound.length > 0 ? Number(relFound[0].get('hierarchy_grudges') || 0) : 0
      const magnitude = Math.max(1, Math.round(5 / (1 + grudges * 0.6)))

      applyEvent({
        fromDriverId: p2,
        toDriverId: p1,
        eventKey: 'HIERARCHY_' + seasonYear + '_R' + round + '_' + p2 + '_' + p1,
        trigger: 'HIERARCHY',
        delta: -magnitude,
        reasonLabel: 'Preterido apesar de estar à frente',
        reason:
          findDriverName(p2) +
          ' tem ' +
          Math.round(vantagem) +
          ' ponto(s) a mais que ' +
          findDriverName(p1) +
          ' e segue como segundo piloto.',
        counter: 'hierarchy_grudges',
      })
    }
  }

  // ===============================================================
  // GATILHO B — DISPUTA PELO TÍTULO (seção 4.B)
  // ===============================================================
  //
  // Exige OS DOIS: disputa real (≤40 pts) E confronto direto nesta prova
  // (posições finais a até 2 lugares). Proximidade sozinha NÃO dispara — é o
  // que impede a espiral de que a spec fala (T08).
  if (primary1 && primary2 && hierarchyInfo) {
    const { p1, p2, pts1, pts2 } = hierarchyInfo
    const pos1 = posByDriver[p1] || 0
    const pos2 = posByDriver[p2] || 0

    if (pos1 > 0 && pos2 > 0) {
      const leaderId = pts1 >= pts2 ? p1 : p2
      const chaserId = pts1 >= pts2 ? p2 : p1
      const leaderPts = Math.max(pts1, pts2)
      const chaserPts = Math.min(pts1, pts2)
      const diff = leaderPts - chaserPts

      // voltas restantes: total_rounds - round atual
      let remaining = 0
      try {
        const seasons = $app.findRecordsByFilter(
          'seasons',
          'career_id = {:cid} && year = {:y}',
          '',
          1,
          0,
          { cid: careerId, y: seasonYear },
        )
        if (seasons.length > 0) {
          remaining = (seasons[0].getInt('total_rounds') || 24) - round
        }
      } catch (e) {
        remaining = 0
      }

      const confrontoDireto = Math.abs(pos1 - pos2) <= 2
      if (diff <= 40 && remaining > 0 && confrontoDireto) {
        const apertado = diff <= 10 ? 1 : diff <= 25 ? 0.7 : 0.45
        const magnitude = Math.max(1, Math.round(7 * apertado))

        applyEvent({
          fromDriverId: leaderId,
          toDriverId: chaserId,
          eventKey: 'TITLE_' + seasonYear + '_R' + round + '_' + leaderId + '_' + chaserId,
          trigger: 'TITLE_FIGHT',
          delta: -magnitude,
          reasonLabel: 'Disputa direta pelo título',
          reason:
            'Briga real pelo campeonato: ' +
            diff +
            ' ponto(s) de diferença e disputa roda a roda na etapa.',
        })
      }
    }
  }

  // ===============================================================
  // GATILHO E — PISTA (seção 4.E)
  // ===============================================================
  //
  // Percorre os incidentes do resultado. Só gera relação quando o incidente
  // envolve DOIS pilotos identificados, e aplica nas DUAS direções com a MESMA
  // magnitude: o motor não registra culpa, então não inventamos (T11).
  //
  // Filtro: só incidente com pelo menos um piloto do jogador ou entre pilotos
  // da mesma equipe — o resto do grid não vira matriz N×N (T16).
  const incidents = results.incidentsHistory || results.incidents || []
  if (Array.isArray(incidents)) {
    for (const inc of incidents) {
      const a = String(inc.driverId || '').trim()
      const b = String(inc.otherDriverId || '').trim()
      if (!a || !b || a === b) continue

      const sev = String(inc.severity || 'LIGHT')
      const magnitude = sev === 'SEVERE' ? 9 : sev === 'MODERATE' ? 5 : 2

      // escopo: interessa se um dos dois é da equipe do jogador OU se os dois
      // são companheiros da mesma equipe do jogador
      const aIsMine =
        a === (primary1 && primary1.getString('driver_id')) ||
        a === (primary2 && primary2.getString('driver_id'))
      const bIsMine =
        b === (primary1 && primary1.getString('driver_id')) ||
        b === (primary2 && primary2.getString('driver_id'))
      if (!aIsMine && !bIsMine) continue

      const incId = String(inc.id || inc.lap || '') + '_' + sev

      applyEvent({
        fromDriverId: a,
        toDriverId: b,
        eventKey: 'TRACK_' + seasonYear + '_R' + round + '_' + a + '_' + b + '_' + incId,
        trigger: 'ON_TRACK',
        delta: -magnitude,
        reasonLabel:
          sev === 'SEVERE'
            ? 'Acidente grave na pista'
            : sev === 'MODERATE'
              ? 'Toque na pista'
              : 'Disputa dura na pista',
        reason: String(inc.description || 'Contato em pista entre os dois carros.'),
        counter: 'on_track_incidents',
      })
      // a outra direção, mesma magnitude (sem culpa fabricada)
      applyEvent({
        fromDriverId: b,
        toDriverId: a,
        eventKey: 'TRACK_' + seasonYear + '_R' + round + '_' + b + '_' + a + '_' + incId,
        trigger: 'ON_TRACK',
        delta: -magnitude,
        reasonLabel:
          sev === 'SEVERE'
            ? 'Acidente grave na pista'
            : sev === 'MODERATE'
              ? 'Toque na pista'
              : 'Disputa dura na pista',
        reason: String(inc.description || 'Contato em pista entre os dois carros.'),
        counter: 'on_track_incidents',
      })
    }
  }

  return c.json(200, {
    success: true,
    career_id: careerId,
    event_id: eventId,
    season_year: seasonYear,
    round: round,
    created_count: created.length,
    created: created,
    skipped: skipped,
    hierarchy: hierarchyInfo,
  })
})
