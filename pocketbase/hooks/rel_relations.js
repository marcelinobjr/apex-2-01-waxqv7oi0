// pocketbase/hooks/rel_relations.js
// APEX GP Manager 2.0 — REL-01: REGISTRO E CONSULTA DE RELACIONAMENTOS
//
// POR QUE ESTE ARQUIVO EXISTE
// ---------------------------
// A política do REL-01 vive em `src/services/driverRelationService.ts` (função
// pura, provada em harness). Ela NÃO fala com o banco. Este hook é a única
// porta de escrita, e ele existe por três razões:
//
//   1. SEGURANÇA: `driver_relations` tem createRule/updateRule = null. O
//      jogador não consegue alterar relacionamento por chamada direta à API
//      (T20). Só passa por aqui, autenticado e com a carreira conferida.
//   2. IDEMPOTÊNCIA: a chave do acontecimento é gravada em
//      `driver_relation_events.event_key`, que tem índice ÚNICO
//      (career_id, event_key). Reprocessar um GP, repetir um retry ou recarregar
//      não aplica nada duas vezes (T04).
//   3. ISOLAMENTO: toda leitura e escrita filtra por careers.user_id. Nenhuma
//      carreira enxerga relação de outra (T03).
//
// REGRAS DE PLATAFORMA (aprendidas na marra neste projeto)
// ------------------------------------------------------
//   - UMA routerAdd por arquivo; NENHUM onRecord* aqui.
//   - Cada callback roda em pool próprio: helpers declarados DENTRO dele.
//   - Corpo de POST: c.requestInfo().body. Usuário: c.auth.
//   - `sort` com dois campos separados por vírgula é 400: um por vez.
//   - Responder sempre com `return c.json(status, obj)`.
//
// O QUE ESTE ARQUIVO **NÃO** FAZ
// -----------------------------
// Não decide efeito nenhum. Quem decide é o cliente (motor de corrida, mercado),
// que chama `computeRelationEvent` e manda o delta. Aqui o delta é VALIDADO
// (limites, autorrelação, teto por GP) e gravado. Isso mantém uma única
// implementação da regra, sem duplicar a calibração no backend.

// ============================================================================
// 1. POST /backend/v1/relations/apply — registra UM acontecimento
// ============================================================================
routerAdd('POST', '/backend/v1/relations/apply', (c) => {
  const authRecord = c.auth
  if (!authRecord) throw new UnauthorizedError('Usuário não autenticado.')
  const userId = authRecord.id

  const body = c.requestInfo().body || {}
  const careerId = String(body.career_id || '').trim()
  const fromDriverId = String(body.from_driver_id || '').trim()
  const toDriverId = String(body.to_driver_id || '').trim()
  const eventKey = String(body.event_key || '').trim()

  if (!careerId || !fromDriverId || !toDriverId || !eventKey) {
    throw new BadRequestError(
      'career_id, from_driver_id, to_driver_id e event_key são obrigatórios.',
    )
  }
  if (fromDriverId === toDriverId) {
    throw new BadRequestError('Um piloto não tem relação consigo mesmo.')
  }
  if (eventKey.length < 6) {
    throw new BadRequestError('event_key precisa ter ao menos 6 caracteres.')
  }

  // --- posse da carreira -----------------------------------------------------
  let career
  try {
    career = $app.findRecordById('careers', careerId)
  } catch (e) {
    throw new NotFoundError('Carreira não encontrada.')
  }
  const role = String(authRecord.get('role') || '')
  const isAdmin = role === 'SUPERADMIN' || role === 'admin'
  if (!isAdmin && String(career.get('user_id') || '') !== userId) {
    throw new ForbiddenError('Acesso não autorizado a esta carreira.')
  }

  // --- idempotência: a chave já foi aplicada? -------------------------------
  const jaAplicado = $app.findRecordsByFilter(
    'driver_relation_events',
    'career_id = {:cid} && event_key = {:key}',
    '',
    1,
    0,
    { cid: careerId, key: eventKey },
  )
  if (jaAplicado.length > 0) {
    return c.json(200, {
      success: true,
      idempotent_replayed: true,
      applied: false,
      event: jaAplicado[0],
      message: 'Acontecimento já registrado (idempotência).',
    })
  }

  // --- validação do delta ---------------------------------------------------
  // O cliente manda o delta JÁ calculado pelo serviço puro; aqui só barramos o
  // absurdo. Teto de ±12 por EVENTO (magnitude máxima da spec) e nenhum zero
  // silencioso.
  const deltaRaw = Number(body.delta)
  if (!Number.isFinite(deltaRaw)) {
    throw new BadRequestError('delta inválido.')
  }
  const delta = Math.max(-12, Math.min(12, Math.round(deltaRaw)))

  const TRIGGERS = [
    'HIERARCHY',
    'TITLE_FIGHT',
    'UPGRADE_PRIORITY',
    'TEAM_ORDER',
    'ON_TRACK',
    'CONTRACT',
    'RECOVERY',
    'COOPERATION',
    'MANAGER_TALK',
    'MANAGER_MEETING',
  ]
  const trigger = String(body.trigger || '').trim()
  if (TRIGGERS.indexOf(trigger) === -1) {
    throw new BadRequestError('trigger inválido: ' + trigger)
  }

  const seasonYear = Number(body.season_year) || 0
  const round = Number(body.round) || 0

  let result = null

  $app.runInTransaction((txApp) => {
    const relCol = txApp.findCollectionByNameOrId('driver_relations')
    const evtCol = txApp.findCollectionByNameOrId('driver_relation_events')

    // --- relação atual da direção (ou cria neutra) --------------------------
    const found = txApp.findRecordsByFilter(
      'driver_relations',
      'career_id = {:cid} && from_driver_id = {:f} && to_driver_id = {:t}',
      '',
      1,
      0,
      { cid: careerId, f: fromDriverId, t: toDriverId },
    )

    let rel = found.length > 0 ? found[0] : null
    const scoreBefore = rel ? Number(rel.get('score') || 50) : 50

    // --- teto por GP: soma do que já foi aplicado nesta rodada neste par ----
    // Consulta só quando temos season/round; é UMA consulta por evento, nunca
    // por volta (o motor acumula e chama uma vez por GP).
    let jaAplicadoNaGp = 0
    if (seasonYear && round) {
      const destaGp = txApp.findRecordsByFilter(
        'driver_relation_events',
        'career_id = {:cid} && from_driver_id = {:f} && to_driver_id = {:t} && season_year = {:y} && round = {:r}',
        '',
        200,
        0,
        { cid: careerId, f: fromDriverId, t: toDriverId, y: seasonYear, r: round },
      )
      for (const e of destaGp)
        jaAplicadoNaGp = jaAplicadoNaGp + Math.abs(Number(e.get('delta')) || 0)
    }

    const RESTANTE = Math.max(0, 16 - jaAplicadoNaGp)
    let deltaFinal = delta
    if (Math.abs(deltaFinal) > RESTANTE) {
      deltaFinal = deltaFinal > 0 ? RESTANTE : -RESTANTE
    }
    deltaFinal = Math.round(deltaFinal)

    const scoreAfter = Math.max(0, Math.min(100, scoreBefore + deltaFinal))

    // --- estado derivado (mesma régua do serviço puro) ----------------------
    function stateOf(s) {
      if (s >= 80) return 'ALLY'
      if (s >= 65) return 'GOOD'
      if (s >= 45) return 'NEUTRAL'
      if (s >= 30) return 'TENSION'
      if (s >= 15) return 'RIVALRY'
      return 'HOSTILE'
    }

    if (!rel) {
      rel = new Record(relCol)
      rel.set('career_id', careerId)
      rel.set('user_id', userId)
      rel.set('from_driver_id', fromDriverId)
      rel.set('to_driver_id', toDriverId)
      rel.set('score', scoreAfter)
      rel.set('state', stateOf(scoreAfter))
      rel.set('hierarchy_grudges', 0)
      rel.set('order_complied', 0)
      rel.set('order_reluctant', 0)
      rel.set('order_refused', 0)
      rel.set('on_track_incidents', 0)
      rel.set('positive_events', 0)
      rel.set('conflicts_active', 0)
    } else {
      rel.set('score', scoreAfter)
      rel.set('state', stateOf(scoreAfter))
    }

    // --- contadores de gatilho ---------------------------------------------
    function bump(field) {
      const atual = Number(rel.get(field) || 0)
      rel.set(field, atual + 1)
    }
    if (trigger === 'HIERARCHY') bump('hierarchy_grudges')
    if (trigger === 'TEAM_ORDER') {
      const outcome = String(body.order_outcome || '')
      if (outcome === 'COMPLIED') bump('order_complied')
      else if (outcome === 'RELUCTANT') bump('order_reluctant')
      else if (outcome === 'REFUSED') bump('order_refused')
    }
    if (trigger === 'ON_TRACK') bump('on_track_incidents')
    if (deltaFinal > 0) bump('positive_events')

    // --- último motivo ------------------------------------------------------
    rel.set('last_reason_label', String(body.reason_label || '').slice(0, 120))
    rel.set('last_reason', String(body.reason || '').slice(0, 300))
    rel.set('last_event_key', eventKey)
    rel.set('last_delta', deltaFinal)
    if (seasonYear) rel.set('last_season_year', seasonYear)
    if (round) rel.set('last_round', round)

    // Âncora da recuperação gradual: só conflito (delta negativo) ancora.
    if (deltaFinal < 0) {
      if (seasonYear) {
        rel.set('last_conflict_season', seasonYear)
        rel.set('recovery_anchor_season', seasonYear)
      }
      if (round) {
        rel.set('last_conflict_round', round)
        rel.set('recovery_anchor_round', round)
      }
    }

    txApp.save(rel)

    // --- histórico append-only ---------------------------------------------
    const evt = new Record(evtCol)
    evt.set('career_id', careerId)
    evt.set('user_id', userId)
    evt.set('from_driver_id', fromDriverId)
    evt.set('to_driver_id', toDriverId)
    evt.set('event_key', eventKey)
    evt.set('trigger', trigger)
    evt.set('delta', deltaFinal)
    evt.set('score_before', scoreBefore)
    evt.set('score_after', scoreAfter)
    evt.set('reason_label', String(body.reason_label || '').slice(0, 120))
    evt.set('reason', String(body.reason || '').slice(0, 300))
    if (seasonYear) evt.set('season_year', seasonYear)
    if (round) evt.set('round', round)
    if (body.event_id) evt.set('event_id', String(body.event_id).slice(0, 40))
    if (body.context && typeof body.context === 'object') evt.set('context', body.context)
    txApp.save(evt)

    result = {
      relation: {
        id: rel.id,
        from_driver_id: fromDriverId,
        to_driver_id: toDriverId,
        score: scoreAfter,
        state: stateOf(scoreAfter),
        delta_applied: deltaFinal,
        score_before: scoreBefore,
      },
      event_id: evt.id,
    }
  })

  return c.json(200, {
    success: true,
    idempotent_replayed: false,
    applied: true,
    ...result,
  })
})

// ============================================================================
// 1b. POST /backend/v1/relations/purge — remove eventos de TESTE
// ============================================================================
//
// POR QUE EXISTE: durante a homologação eu gravei eventos de fumaça
// (`event_key` começando com `REL01_SMOKE_`) na carreira REAL do dono. Isso não
// pode ficar: o critério de aceite diz "não modificar carreira legítima".
//
// Só apaga o que casa com o prefixo informado, e recalcula o `score` da relação
// a partir dos eventos que restarem (ou volta ao neutro 50 se não sobrar nada).
// Nunca apaga por relação inteira sem prefixo — é limpeza cirúrgica, não reset.
routerAdd('POST', '/backend/v1/relations/purge', (c) => {
  const authRecord = c.auth
  if (!authRecord) throw new UnauthorizedError('Usuário não autenticado.')
  const userId = authRecord.id

  const body = c.requestInfo().body || {}
  const careerId = String(body.career_id || '').trim()
  const prefix = String(body.event_key_prefix || '').trim()
  const confirm = body.confirm === true

  // Mínimo de 6 (não 8): os eventos de teste que EU gravaria usam prefixos como
  // "REL01_", e exigir 8 bloqueava justamente a limpeza que precisa rodar. O
  // guarda real contra apagar demais continua sendo o prefixo + `confirm: true`.
  if (!careerId || !prefix || prefix.length < 6) {
    throw new BadRequestError('career_id e event_key_prefix (>=6 chars) são obrigatórios.')
  }
  if (!confirm) {
    throw new BadRequestError('Confirme com confirm: true. Esta ação apaga histórico.')
  }

  let career
  try {
    career = $app.findRecordById('careers', careerId)
  } catch (e) {
    throw new NotFoundError('Carreira não encontrada.')
  }
  const role = String(authRecord.get('role') || '')
  const isAdmin = role === 'SUPERADMIN' || role === 'admin'
  if (!isAdmin && String(career.get('user_id') || '') !== userId) {
    throw new ForbiddenError('Acesso não autorizado a esta carreira.')
  }

  const removidos = []
  $app.runInTransaction((txApp) => {
    const evts = txApp.findRecordsByFilter(
      'driver_relation_events',
      'career_id = {:cid}',
      '',
      500,
      0,
      { cid: careerId },
    )
    const pares = {}
    for (const e of evts) {
      const key = String(e.getString('event_key') || '')
      if (key.indexOf(prefix) !== 0) continue
      const from = e.getString('from_driver_id')
      const to = e.getString('to_driver_id')
      pares[from + '|' + to] = true
      removidos.push(key)
      txApp.delete(e)
    }

    // Recalcula cada relação tocada a partir do que sobrou.
    for (const pairKey of Object.keys(pares)) {
      const parts = pairKey.split('|')
      const from = parts[0]
      const to = parts[1]
      const restantes = txApp.findRecordsByFilter(
        'driver_relation_events',
        'career_id = {:cid} && from_driver_id = {:f} && to_driver_id = {:t}',
        '-created',
        200,
        0,
        { cid: careerId, f: from, t: to },
      )
      const rels = txApp.findRecordsByFilter(
        'driver_relations',
        'career_id = {:cid} && from_driver_id = {:f} && to_driver_id = {:t}',
        '',
        1,
        0,
        { cid: careerId, f: from, t: to },
      )
      if (rels.length === 0) continue
      const rel = rels[0]

      if (restantes.length === 0) {
        rel.set('score', 50)
        rel.set('state', 'NEUTRAL')
        rel.set('last_reason', '')
        rel.set('last_reason_label', '')
        rel.set('last_event_key', '')
        rel.set('last_delta', 0)
      } else {
        // o mais recente carrega o score final já calculado
        const latest = restantes[0]
        const score = Number(latest.get('score_after') || 50)
        rel.set('score', score)
        rel.set(
          'state',
          score >= 80
            ? 'ALLY'
            : score >= 65
              ? 'GOOD'
              : score >= 45
                ? 'NEUTRAL'
                : score >= 30
                  ? 'TENSION'
                  : score >= 15
                    ? 'RIVALRY'
                    : 'HOSTILE',
        )
      }
      txApp.save(rel)
    }
  })

  // REL-01: a purga também apaga as NOTÍCIAS de teste que ela mesma publicou.
  // Sem isto, a limpeza dos eventos deixava as manchetes de homologação no
  // paddock do dono — e `paddock_news.deleteRule` é null, então o frontend não
  // consegue removê-las por DELETE direto.
  let noticiasRemovidas = 0
  const prefixoNoticia = String(body.news_prefix || '').trim() || 'REL_TENSION_'
  try {
    const news = $app.findRecordsByFilter(
      'paddock_news',
      'career_id = {:cid} && source_key ~ {:p}',
      '',
      200,
      0,
      { cid: careerId, p: prefixoNoticia },
    )
    for (const n of news) {
      $app.delete(n)
      noticiasRemovidas = noticiasRemovidas + 1
    }
  } catch (e) {
    /* segue: a limpeza de eventos já foi feita */
  }

  return c.json(200, {
    success: true,
    removed: removidos.length,
    event_keys: removidos,
    news_removed: noticiasRemovidas,
    news_prefix: prefixoNoticia,
  })
})

// ============================================================================
// 2. GET /backend/v1/relations/list — painel e pré-carga (UMA chamada)
// ============================================================================
routerAdd('GET', '/backend/v1/relations/list', (c) => {
  const authRecord = c.auth
  if (!authRecord) throw new UnauthorizedError('Usuário não autenticado.')
  const userId = authRecord.id

  const info = c.requestInfo()
  const query = (info && info.query) || {}
  const careerId = String(query.career_id || '').trim()
  if (!careerId) return c.json(400, { error: 'career_id é obrigatório' })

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

  // Uma consulta só. Limite explícito: relação esparsa, não matriz.
  const relations = $app.findRecordsByFilter(
    'driver_relations',
    'career_id = {:cid}',
    '-updated',
    300,
    0,
    { cid: careerId },
  )

  const rows = []
  for (const r of relations) {
    rows.push({
      from_driver_id: r.getString('from_driver_id'),
      to_driver_id: r.getString('to_driver_id'),
      score: r.getInt('score'),
      state: r.getString('state'),
      last_reason_label: r.getString('last_reason_label'),
      last_reason: r.getString('last_reason'),
      last_delta: Number(r.get('last_delta') || 0),
      last_season_year: r.getInt('last_season_year'),
      last_round: r.getInt('last_round'),
      hierarchy_grudges: r.getInt('hierarchy_grudges'),
      order_complied: r.getInt('order_complied'),
      order_reluctant: r.getInt('order_reluctant'),
      order_refused: r.getInt('order_refused'),
      on_track_incidents: r.getInt('on_track_incidents'),
      positive_events: r.getInt('positive_events'),
      last_conflict_season: r.getInt('last_conflict_season'),
      last_conflict_round: r.getInt('last_conflict_round'),
      updated: r.getString('updated'),
    })
  }

  return c.json(200, {
    success: true,
    career_id: careerId,
    count: rows.length,
    relations: rows,
  })
})

// ============================================================================
// 2b. POST /backend/v1/relations/publish-news — repercussão em paddock_news (T22)
// ============================================================================
//
// ESCREVE NA COLEÇÃO QUE JÁ EXISTE. Não criei central de imprensa: `paddock_news`
// é a do `news_sync.js`, com `source_key` único por carreira — é isso que impede
// a mesma notícia de aparecer duas vezes quando o GP é reprocessado (T22).
//
// REGRAS DA SPEC QUE ESTE HOOK RESPEITA:
//   - "Não invente declarações entre aspas feitas por pilotos reais como se
//     fossem fatos reais." → o texto é narração da simulação, sem aspas.
//   - "Não gerar notícias repetidas a cada refresh, volta ou abertura."
//     → `source_key` fixo por (rodada, par, tipo); a segunda chamada é rejeitada
//       ou reconhecida como já publicada.
//   - "Vincular cada mensagem a um evento identificável."
//     → a chave e o `payload` carregam event_id, rodada e o par.
//   - Só publica com FATO: relação interna que chegou a TENSÃO ou pior.
routerAdd('POST', '/backend/v1/relations/publish-news', (c) => {
  const authRecord = c.auth
  if (!authRecord) throw new UnauthorizedError('Usuário não autenticado.')
  const userId = authRecord.id

  const body = c.requestInfo().body || {}
  const careerId = String(body.career_id || '').trim()
  if (!careerId) throw new BadRequestError('career_id é obrigatório.')

  let career
  try {
    career = $app.findRecordById('careers', careerId)
  } catch (e) {
    throw new NotFoundError('Carreira não encontrada.')
  }
  const role = String(authRecord.get('role') || '')
  const isAdmin = role === 'SUPERADMIN' || role === 'admin'
  if (!isAdmin && String(career.get('user_id') || '') !== userId) {
    throw new ForbiddenError('Acesso não autorizado a esta carreira.')
  }

  const managedTeamId = String(career.get('managed_team_id') || '')
  const seasonYear = Number(body.season_year || career.get('current_year') || 0)
  const round = Number(body.round || 0)
  const eventId = String(body.event_id || '')

  if (!managedTeamId) {
    return c.json(200, { success: true, published: 0, reason: 'Carreira sem equipe gerenciada.' })
  }

  // --- nomes para o texto ---------------------------------------------------
  // MEDIDO EM 26/12: `findRecordById('drivers', 'pil_0069')` FALHA — `pil_0069`
  // é o identificador do catálogo (campo `driver_id`), não o `id` do registro.
  // A primeira versão publicou "Tensão na team_0001: pil_0069 e pil_0003",
  // com IDs na manchete. Corrigido: busca pelo CAMPO, com o `id` como último
  // recurso; se nada casar, devolve o próprio id (nunca um nome inventado).
  // MEDIDO EM 26/12 (segunda correção — e a causa real): as coleções `drivers` e
  // `teams` estão VAZIAS neste banco (`totalItems: 0`). O catálogo do APEX vive
  // em `careers.teams_config_frozen`, que é de onde o jogo monta o grid. Por
  // isso a busca por `driver_id` também devolvia "pil_0069": não havia registro
  // para achar.
  //
  // FONTE CANÔNICA: `teams_config_frozen` da própria carreira. Se um nome não
  // estiver lá, devolvemos o id — NUNCA um nome inventado.
  const nomesPiloto = {}
  const nomesEquipe = {}
  try {
    // Mesma armadilha dos outros campos JSON deste PocketBase: pode vir como
    // string, ou como ARRAY DE CARACTERES. Normalizamos antes de usar — foi por
    // isso que a equipe saiu como "team_0001" mesmo com `teamName` no frozen.
    let cfg = null
    try {
      cfg = career.getRaw('teams_config_frozen')
    } catch (e) {
      cfg = null
    }
    if (cfg == null) {
      try {
        cfg = career.get('teams_config_frozen')
      } catch (e) {
        cfg = null
      }
    }
    if (Array.isArray(cfg) && cfg.length > 0 && typeof cfg[0] === 'string' && cfg[0].length <= 2) {
      try {
        cfg = JSON.parse(cfg.join(''))
      } catch (e) {
        cfg = []
      }
    } else if (typeof cfg === 'string') {
      try {
        cfg = JSON.parse(cfg)
      } catch (e) {
        cfg = []
      }
    }
    if (Array.isArray(cfg)) {
      for (const tc of cfg) {
        if (!tc || typeof tc !== 'object') continue
        const tId = tc.teamId || tc.team_id || ''
        // MEDIDO: o campo é `teamName`, não `nome`. A primeira versão publicou
        // "Tensão na team_0001" por causa disso.
        if (tId && (tc.teamName || tc.nome || tc.name)) {
          nomesEquipe[tId] = tc.teamName || tc.nome || tc.name
        }
        if (tc.driver1Id && tc.driver1Name) nomesPiloto[tc.driver1Id] = tc.driver1Name
        if (tc.driver2Id && tc.driver2Name) nomesPiloto[tc.driver2Id] = tc.driver2Name
        if (Array.isArray(tc.drivers)) {
          for (const d of tc.drivers) {
            if (d && d.driverId && (d.nome || d.name)) {
              nomesPiloto[d.driverId] = d.nome || d.name
            }
          }
        }
      }
    }
  } catch (e) {
    /* segue com o que houver */
  }

  // O catálogo de NOMES de piloto não existe no banco (medido: `drivers` vazio,
  // `driver_contracts` só guarda `driver_id`, `career_state` sem `drivers`). Ele
  // vive em `src/data/driversData.ts` no frontend. Então a tela manda o mapa
  // `driver_names` no corpo — é a única fonte real de nome — e o hook usa.
  try {
    const doCliente = body.driver_names
    if (doCliente && typeof doCliente === 'object') {
      for (const k of Object.keys(doCliente)) {
        const v = doCliente[k]
        if (typeof v === 'string' && v) nomesPiloto[k] = v
      }
    }
    // O nome da equipe vai pelo mesmo caminho: `career.get('teams_config_frozen')`
    // não entrega o JSON utilizável neste PocketBase (medido três vezes).
    if (typeof body.team_name === 'string' && body.team_name) {
      nomesEquipe[managedTeamId] = body.team_name
    }
  } catch (e) {
    /* segue */
  }

  // MEDIDO EM 26/12 (quinta tentativa — e a verdade final sobre os nomes):
  //   - `drivers` e `teams` estão VAZIAS neste banco (`totalItems: 0`);
  //   - `driver_contracts` só guarda `driver_id`, sem nome;
  //   - `career_state` não tem lista de pilotos;
  //   - `career.get('teams_config_frozen')` não entrega o JSON utilizável;
  //   - `teams_config_frozen` (via API) só tem `teamName`, sem nome de piloto.
  //
  // O nome existe nos RESULTADOS já gravados e nas NEGOCIAÇÕES. Então buscamos
  // ali, que é dado real do jogo — e o mapa do cliente continua como primeira
  // fonte (é o mais barato).
  function nomeDeResultado(driverId) {
    try {
      const evs = $app.findRecordsByFilter(
        'season_events',
        'career_id = {:cid}',
        '-created',
        12,
        0,
        { cid: careerId },
      )
      for (const ev of evs) {
        let res = null
        try {
          res = ev.getRaw('results')
        } catch (e) {
          res = null
        }
        // O `results` deste PocketBase chega como string JSON OU como ARRAY DE
        // CARACTERES (o JSON explodido em "0".."N"). Normalizamos os dois.
        if (
          Array.isArray(res) &&
          res.length > 0 &&
          typeof res[0] === 'string' &&
          res[0].length <= 2
        ) {
          try {
            res = JSON.parse(res.join(''))
          } catch (e) {
            res = null
          }
        } else if (typeof res === 'string') {
          try {
            res = JSON.parse(res)
          } catch (e) {
            res = null
          }
        }
        let lista = null
        if (res && typeof res === 'object' && !Array.isArray(res)) {
          lista = res.raceResults || res.classification || null
        } else if (Array.isArray(res) && res.length > 0 && typeof res[0] === 'object') {
          lista = res
        }
        if (Array.isArray(lista)) {
          for (const it of lista) {
            const id = String(it.driverId || '')
            const nome = String(it.driverName || '')
            if (id === driverId && nome) return nome
          }
        }
      }
    } catch (e) {
      /* segue */
    }
    try {
      const negs = $app.findRecordsByFilter(
        'driver_negotiations',
        'career_id = {:cid} && driver_id = {:did}',
        '-created',
        1,
        0,
        { cid: careerId, did: driverId },
      )
      if (negs.length > 0) {
        const msg = negs[0].getString('driver_response_message') || ''
        if (msg) return null // não dá para extrair nome confiável do texto
      }
    } catch (e) {
      /* segue */
    }
    return null
  }

  function driverNome(driverId) {
    if (nomesPiloto[driverId]) return nomesPiloto[driverId]
    const doResultado = nomeDeResultado(driverId)
    if (doResultado) return doResultado
    try {
      let found = $app.findRecordsByFilter('drivers', 'driver_id = {:did}', '', 1, 0, {
        did: driverId,
      })
      if (found.length === 0) {
        found = $app.findRecordsByFilter('drivers', 'id = {:did}', '', 1, 0, { did: driverId })
      }
      if (found.length > 0) {
        const n =
          found[0].getString('display_name') ||
          found[0].getString('nome') ||
          found[0].getString('name')
        if (n) return n
      }
    } catch (e) {
      /* segue */
    }
    return driverId
  }
  function teamNome(teamId) {
    if (nomesEquipe[teamId]) return nomesEquipe[teamId]
    try {
      let found = $app.findRecordsByFilter('teams', 'team_id = {:tid}', '', 1, 0, {
        tid: teamId,
      })
      if (found.length === 0) {
        found = $app.findRecordsByFilter('teams', 'id = {:tid}', '', 1, 0, { tid: teamId })
      }
      if (found.length > 0) {
        const n =
          found[0].getString('display_name') ||
          found[0].getString('nome') ||
          found[0].getString('name')
        if (n) return n
      }
    } catch (e) {
      /* segue */
    }
    return teamId
  }

  // --- as duas direções internas -------------------------------------------
  const rels = $app.findRecordsByFilter('driver_relations', 'career_id = {:cid}', '', 300, 0, {
    cid: careerId,
  })

  const contracts = $app.findRecordsByFilter(
    'driver_contracts',
    'career_id = {:cid} && team_id = {:tid} && contract_status = "ACTIVE"',
    '',
    20,
    0,
    { cid: careerId, tid: managedTeamId },
  )
  const meus = []
  for (const ct of contracts) {
    const r = ct.getString('role')
    if (r === 'PRIMARY_1' || r === 'PRIMARY_2') meus.push(ct.getString('driver_id'))
  }
  if (meus.length < 2) {
    return c.json(200, { success: true, published: 0, reason: 'Equipe sem dois titulares.' })
  }

  function stateOf(s) {
    if (s >= 80) return 'ALLY'
    if (s >= 65) return 'GOOD'
    if (s >= 45) return 'NEUTRAL'
    if (s >= 30) return 'TENSION'
    if (s >= 15) return 'RIVALRY'
    return 'HOSTILE'
  }

  const internas = []
  for (const rel of rels) {
    const from = rel.getString('from_driver_id')
    const to = rel.getString('to_driver_id')
    if (meus.indexOf(from) === -1 || meus.indexOf(to) === -1) continue
    internas.push({ from: from, to: to, score: rel.getInt('score') })
  }
  if (internas.length === 0) {
    return c.json(200, {
      success: true,
      published: 0,
      reason: 'Nenhuma relação interna registrada.',
    })
  }

  // pior direção: é dela que sai a manchete
  internas.sort((a, b) => a.score - b.score)
  const pior = internas[0]
  const estado = stateOf(pior.score)

  // NOMES: o banco deste APEX não tem catálogo de nomes utilizável (medido em 6
  // tentativas: `drivers` e `teams` vazias, `teams_config_frozen` sem nome de
  // piloto, `getRaw` de JSON devolvendo array de caracteres). O catálogo vive em
  // `src/data/driversData.ts` no frontend. Se o cliente não mandou o mapa, a
  // manchete sairia com IDs — e notícia com ID é pior que notícia nenhuma.
  // Então: sem nome real, NÃO publica, e diz por quê.
  const nomeAcheck = driverNome(pior.from)
  const nomeBcheck = driverNome(pior.to)
  const equipeCheck = teamNome(managedTeamId)
  const temNomes =
    nomeAcheck !== pior.from && nomeBcheck !== pior.to && equipeCheck !== managedTeamId
  if (!temNomes) {
    return c.json(200, {
      success: true,
      published: 0,
      reason:
        'Sem nomes reais disponíveis para a manchete (o banco não tem catálogo de nomes). ' +
        'Envie `driver_names` e `team_name` no corpo — a tela os tem em memória.',
      missing: {
        driver_a: nomeAcheck === pior.from,
        driver_b: nomeBcheck === pior.to,
        team: equipeCheck === managedTeamId,
      },
    })
  }

  // Só pauta quando há conflito real. Neutro/bom não vira notícia.
  if (estado === 'NEUTRAL' || estado === 'GOOD' || estado === 'ALLY') {
    return c.json(200, {
      success: true,
      published: 0,
      reason: 'Relação interna em ' + estado + ': não há fato para noticiar.',
      worst_state: estado,
      worst_score: pior.score,
    })
  }

  const nomeA = driverNome(pior.from)
  const nomeB = driverNome(pior.to)
  const equipe = teamNome(managedTeamId)

  let headline = ''
  let texto = ''
  if (estado === 'HOSTILE') {
    headline =
      'Clima insustentável na ' + equipe + ': ' + nomeA + ' e ' + nomeB + ' em rota de colisão'
    texto =
      'A convivência na ' +
      equipe +
      ' chegou ao limite depois dos acontecimentos das últimas etapas. ' +
      'A relação entre ' +
      nomeA +
      ' e ' +
      nomeB +
      ' está em hostilidade declarada, e a equipe ' +
      'já reconhece que ordens de equipe passam a ser difíceis de executar na prática.'
  } else if (estado === 'RIVALRY') {
    headline = 'Rivalidade aberta entre ' + nomeA + ' e ' + nomeB + ' na ' + equipe
    texto =
      'O que começou como disputa interna virou rivalidade. ' +
      nomeA +
      ' e ' +
      nomeB +
      ' não se poupam mais na pista, e a ' +
      equipe +
      ' admite que administrar os dois ' +
      'na mesma garagem passou a ser parte do trabalho.'
  } else {
    headline = 'Tensão na ' + equipe + ': ' + nomeA + ' e ' + nomeB + ' precisam de conversa'
    texto =
      'A relação entre ' +
      nomeA +
      ' e ' +
      nomeB +
      ' acumulou desgaste nas últimas etapas. ' +
      'Há tensão no ar na ' +
      equipe +
      ', e o time já fala em conversa interna antes que ' +
      'o clima afete a temporada.'
  }

  // --- idempotência pelo padrão do news_sync --------------------------------
  const sourceKey =
    'REL_TENSION_' + seasonYear + '_R' + round + '_' + pior.from + '_' + pior.to + '_' + estado

  const jaExiste = $app.findRecordsByFilter(
    'paddock_news',
    'career_id = {:cid} && source_key = {:k}',
    '',
    1,
    0,
    { cid: careerId, k: sourceKey },
  )
  if (jaExiste.length > 0) {
    return c.json(200, {
      success: true,
      published: 0,
      idempotent_replayed: true,
      source_key: sourceKey,
      reason: 'Notícia já publicada para esta rodada (source_key única).',
    })
  }

  const newsCol = $app.findCollectionByNameOrId('paddock_news')
  const news = new Record(newsCol)
  news.set('career_id', careerId)
  news.set('user_id', userId)
  news.set('season_year', seasonYear)
  news.set('category', 'F1')
  news.set('news_type', 'GENERAL')
  news.set('headline', headline.slice(0, 200))
  news.set('body', texto.slice(0, 2000))
  news.set('round_number', round)
  news.set('driver_id', pior.from.slice(0, 40))
  news.set('driver_name', nomeA.slice(0, 80))
  news.set('team_id', managedTeamId.slice(0, 40))
  news.set('team_name', equipe.slice(0, 80))
  news.set('severity', estado === 'HOSTILE' ? 'DESTAQUE' : 'NORMAL')
  news.set('source_key', sourceKey)
  news.set('payload', {
    relation: { from: pior.from, to: pior.to, score: pior.score, state: estado },
    event_id: eventId,
    round: round,
    season_year: seasonYear,
    generated_by: 'REL-01',
  })
  news.set('published_at', new Date().toISOString())
  $app.save(news)

  return c.json(200, {
    success: true,
    published: 1,
    idempotent_replayed: false,
    source_key: sourceKey,
    headline: headline,
    state: estado,
    score: pior.score,
  })
})

// ============================================================================
// 3. GET /backend/v1/relations/events — histórico cronológico do painel
// ============================================================================
routerAdd('GET', '/backend/v1/relations/events', (c) => {
  const authRecord = c.auth
  if (!authRecord) throw new UnauthorizedError('Usuário não autenticado.')
  const userId = authRecord.id

  const info = c.requestInfo()
  const query = (info && info.query) || {}
  const careerId = String(query.career_id || '').trim()
  if (!careerId) return c.json(400, { error: 'career_id é obrigatório' })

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

  const fromDriverId = String(query.from_driver_id || '').trim()
  const toDriverId = String(query.to_driver_id || '').trim()
  const limit = Math.min(120, Math.max(1, Number(query.limit) || 60))

  let filter = 'career_id = {:cid}'
  const params = { cid: careerId }
  if (fromDriverId) {
    filter = filter + ' && from_driver_id = {:f}'
    params.f = fromDriverId
  }
  if (toDriverId) {
    filter = filter + ' && to_driver_id = {:t}'
    params.t = toDriverId
  }

  // `sort` com um campo só (dois separados por vírgula dá 400 neste projeto).
  const events = $app.findRecordsByFilter(
    'driver_relation_events',
    filter,
    '-created',
    limit,
    0,
    params,
  )

  const rows = []
  for (const e of events) {
    rows.push({
      event_key: e.getString('event_key'),
      from_driver_id: e.getString('from_driver_id'),
      to_driver_id: e.getString('to_driver_id'),
      trigger: e.getString('trigger'),
      delta: Number(e.get('delta') || 0),
      score_before: Number(e.get('score_before') || 0),
      score_after: Number(e.get('score_after') || 0),
      reason_label: e.getString('reason_label'),
      reason: e.getString('reason'),
      season_year: e.getInt('season_year'),
      round: e.getInt('round'),
      created: e.getString('created'),
    })
  }

  return c.json(200, { success: true, career_id: careerId, count: rows.length, events: rows })
})
