// pocketbase/hooks/industrial_capacity_capture.js
// APEX 2.01 — Engenharia V2, Etapa E3-B2-B-R2A: CAPTURA DA CAPACIDADE HISTÓRICA
// NO ENCERRAMENTO OFICIAL DO GP + AUTORIDADE DO INSTANTE OFICIAL.
//
// O que este hook faz (E3-B2-B-R2A — exclusivamente isto):
// 1) CAPTURA SERVER-SIDE DA CAPACIDADE HISTÓRICA: na PRIMEIRA fixação de
//    season_events.official_closed_at (transição vazio → instante, na MESMA
//    gravação do status COMPLETED + results.homologatedResult), os níveis de
//    Fábrica e Estrutura Industrial vigentes NAQUELE momento — lidos
//    EXCLUSIVAMENTE de career_state.facilities_state — são gravados em
//    industrial_cycle_capacity_logs (migração 0131), com a fórmula canônica
//    Capacidade = 2 + Fábrica + Estrutura Industrial. Evidência
//    OFFICIAL_CLOSE_CAPTURE. Idempotente PELO BANCO (índice único
//    carreira+equipe+temporada+GP da 0131) — reprocessamento, recarga,
//    retomada da carreira ou outro dispositivo jamais duplicam ou alteram o
//    registro: a capacidade de um GP é IMUTÁVEL depois de capturada.
// 2) AUTORIDADE DO INSTANTE OFICIAL: em toda atualização de season_events
//    vinda do cliente (onRecordUpdateRequest), um official_closed_at JÁ
//    persistido é preservado intacto (imutável em reprocessamentos/recargas)
//    e um official_closed_at ENVIADO PELO CLIENTE para um evento ainda sem
//    instante é SUBSTITUÍDO pelo instante do SERVIDOR — o horário do cliente
//    nunca é aceito como evidência temporal.
//
// GATE (obrigatório): a CAPACIDADE OPERACIONAL só é capturada com
// INDUSTRIAL_ORDERS_ENABLED=true. Com os gates desativados (estado atual:
// false), NENHUM registro de capacidade é gravado e o encerramento esportivo
// legado segue intocado — mesma postura conservadora das rotas industriais.
// A PROVA REAL DE ENCERRAMENTO (industrial_event_close_evidence, migração
// 0132), porém, é gravada sempre: mesmo com gates false ela distingue um GP
// encerrado de verdade de um evento preenchido pelo backfill da 0130 — e a
// AUSÊNCIA de prova torna o GP INELEGÍVEL para produção retroativa.
//
// ATOMICIDADE: a captura roda DENTRO da transação da gravação do evento
// (onRecordUpdate core hook), porém é best-effort em relação ao esporte:
// qualquer falha vira console.warn (inconsistência industrial identificável,
// recuperável pelo gatilho seguinte) e NUNCA aborta, altera ou invalida o
// resultado esportivo homologado. Nenhum nível é inventado: sem
// facilities_state válido, NÃO há registro — e o process-cycle (sem log
// histórico) bloqueia o ciclo, em vez de usar capacidade fictícia.
//
// GPs LEGADOS (backfill 0130): o UPDATE direto por SQL da migração não passa
// por este hook — eventos pré-existentes ficam com official_closed_at do
// instante da MIGRAÇÃO e SEM log de capacidade. Essa ausência é exatamente a
// distinção desejada (sem flag nova, sem tocar a 0130): na recuperação, o
// process-cycle exige log histórico com evidência válida e recusa produção
// retroativa sem evidência real de encerramento.
//
// Observação de plataforma: a JSVM executa cada callback em pool separado —
// todos os helpers ficam declarados DENTRO de cada callback.

// ============================================================
// 1. AUTORIDADE DO INSTANTE OFICIAL (nunca o horário do cliente)
// ============================================================
onRecordUpdateRequest((e) => {
  try {
    if (e.record && e.record.collection().name === 'season_events') {
      let originalClose = ''
      try {
        originalClose = String(e.record.original().get('official_closed_at') || '')
      } catch (_) {
        originalClose = ''
      }
      const incomingClose = String(e.record.get('official_closed_at') || '')
      if (originalClose) {
        // IMUTABILIDADE: o instante oficial já persistido não muda — nem em
        // reprocessamento, nem em recarga, nem por solicitação do cliente.
        e.record.set('official_closed_at', e.record.original().get('official_closed_at'))
      } else if (incomingClose) {
        // SERVIDOR determina o instante: qualquer timestamp enviado pelo
        // cliente é substituído pelo instante real do servidor.
        e.record.set('official_closed_at', new Date().toISOString())
      }
    }
  } catch (authErr) {
    console.warn('[IND-CAP-AUTHORITY] falha ao blindar official_closed_at:', authErr)
  }
  e.next()
}, 'season_events')

// ============================================================
// 2. CAPTURA DA CAPACIDADE HISTÓRICA (mesma transação do encerramento)
// ============================================================
onRecordUpdate((e) => {
  try {
    const ev = e.record
    if (!ev || ev.collection().name !== 'season_events') {
      e.next()
      return
    }

    let originalClose = ''
    try {
      originalClose = String(ev.original().get('official_closed_at') || '')
    } catch (_) {
      originalClose = ''
    }
    const newClose = String(ev.get('official_closed_at') || '')
    // Somente a PRIMEIRA fixação do instante oficial dispara a captura.
    if (!newClose || originalClose) {
      e.next()
      return
    }

    // Grava a PROVA REAL DE ENCERRAMENTO (industrial_event_close_evidence,
    // migração 0132). Server-write-only; unicidade por event_id (imutável).
    // Distancia encerramento REAL do backfill da 0130: evento sem prova aqui
    // é INELEGÍVEL para produção retroativa. Best-effort: falha vira warn e
    // deixa o evento sem prova (inelegível) — nunca derruba o esporte.
    function recordCloseEvidence(app, eventRec, closedAt, source) {
      try {
        const evCareerId = String(eventRec.get('career_id') || '')
        if (!evCareerId) {
          console.warn(
            '[IND-CAP-EVIDENCE] Falha de prova de encerramento: season_events sem career_id.',
          )
          return
        }
        const evCareer = app.findRecordById('careers', evCareerId)
        const evTeamId = String(evCareer.get('managed_team_id') || '')
        const evUserId = String(evCareer.get('user_id') || '')
        const evSeasonId = String(eventRec.get('season_id') || '')
        let evSeasonYear = 0
        try {
          evSeasonYear = Math.floor(
            Number(app.findRecordById('seasons', evSeasonId).get('year') || 0),
          )
        } catch (_) {
          evSeasonYear = 0
        }
        const evRound = Math.floor(Number(eventRec.get('round') || 0))
        if (!evTeamId || !evUserId || evSeasonYear <= 0 || evRound <= 0) {
          console.warn(
            '[IND-CAP-EVIDENCE] Falha de prova de encerramento: escopo incompleto ' +
              '(carreira ' +
              evCareerId.substring(0, 8) +
              ', rodada ' +
              evRound +
              ') — evento fica SEM prova (inelegível para produção retroativa).',
          )
          return
        }
        const dup = app.findRecordsByFilter(
          'industrial_event_close_evidence',
          'event_id = {:eid}',
          '',
          1,
          0,
          { eid: String(eventRec.get('id') || '') },
        )
        if (dup.length > 0) return
        const evCol = app.findCollectionByNameOrId('industrial_event_close_evidence')
        const evRec = new Record(evCol)
        evRec.set('career_id', evCareerId)
        evRec.set('user_id', evUserId)
        evRec.set('season_id', evSeasonId)
        evRec.set('event_id', String(eventRec.get('id') || ''))
        evRec.set('season_year', evSeasonYear)
        evRec.set('round', evRound)
        evRec.set('gp_id', 'R' + evRound)
        evRec.set('official_closed_at', closedAt)
        evRec.set('evidence_source', source)
        app.save(evRec)
        console.log(
          '[IND-CAP-EVIDENCE] Prova real de encerramento registrada (' +
            source +
            '): GP R' +
            evRound +
            ' carreira ' +
            evCareerId.substring(0, 8) +
            '.',
        )
      } catch (evErr) {
        console.warn(
          '[IND-CAP-EVIDENCE] falha ao gravar prova de encerramento (evento fica sem ' +
            'prova real — inelegível para produção retroativa):',
          evErr,
        )
      }
    }

    // GATE — com os gates desativados nenhum registro OPERACIONAL (capacidade,
    // ordens, movimentação) é criado. A PROVA REAL DE ENCERRAMENTO
    // (industrial_event_close_evidence), porém, é sempre gravada pelo servidor:
    // é ela que distingue encerramento REAL de backfill da migração 0130 e torna
    // inelegível para produção retroativa o GP fechado fora do controle.
    const flag = String($os.getenv('INDUSTRIAL_ORDERS_ENABLED') || 'false')
      .trim()
      .toLowerCase()
    const gateOn = flag === 'true' || flag === '1'
    if (!gateOn) {
      recordCloseEvidence(e.app, ev, newClose, 'OFFICIAL_CLOSE_NO_GATE')
      e.next()
      return
    }

    // Só encerramento OFICIAL homologado (RESULT-AUTHORITY-01) é evidência.
    const status = String(ev.get('status') || '')
    let homologated = false
    try {
      const rawResults = ev.get('results')
      const resultsObj =
        typeof rawResults === 'string' ? JSON.parse(rawResults || '{}') : rawResults
      homologated =
        !!resultsObj &&
        typeof resultsObj === 'object' &&
        !Array.isArray(resultsObj) &&
        !!resultsObj.homologatedResult
    } catch (_) {
      homologated = false
    }
    if (status !== 'COMPLETED' || !homologated) {
      e.next()
      return
    }

    const careerId = String(ev.get('career_id') || '')
    if (!careerId) {
      console.warn(
        '[IND-CAP-CAPTURE] Falha de captura: season_events sem career_id — ' +
          'inconsistência industrial identificável; nenhum nível é inventado.',
      )
      e.next()
      return
    }
    const career = e.app.findRecordById('careers', careerId)
    const teamId = String(career.get('managed_team_id') || '')
    const userId = String(career.get('user_id') || '')
    const seasonId = String(ev.get('season_id') || '')
    let seasonYear = 0
    try {
      seasonYear = Math.floor(Number(e.app.findRecordById('seasons', seasonId).get('year') || 0))
    } catch (_) {
      seasonYear = 0
    }
    const roundNo = Math.floor(Number(ev.get('round') || 0))
    const gpId = 'R' + roundNo
    if (!teamId || !userId || seasonYear <= 0 || roundNo <= 0) {
      console.warn(
        '[IND-CAP-CAPTURE] Falha de captura: escopo incompleto (carreira ' +
          careerId +
          ', GP ' +
          gpId +
          ') — inconsistência industrial identificável; nenhum nível é inventado.',
      )
      e.next()
      return
    }

    // Níveis vigentes EXCLUSIVAMENTE de career_state.facilities_state —
    // sem fallback, sem default, sem leitura posterior do estado corrente.
    const states = e.app.findRecordsByFilter('career_state', 'career_id = {:cid}', '', 1, 0, {
      cid: careerId,
    })
    if (states.length === 0) {
      console.warn(
        '[IND-CAP-CAPTURE] Falha de captura: career_state não encontrado (carreira ' +
          careerId +
          ') — nenhum nível é inventado; o ciclo correspondente ficará bloqueado ' +
          'sem capacidade histórica.',
      )
      e.next()
      return
    }
    let fac = states[0].get('facilities_state')
    if (typeof fac === 'string') {
      try {
        fac = JSON.parse(fac || '{}')
      } catch (_) {
        fac = {}
      }
    }
    if (!fac || typeof fac !== 'object' || Array.isArray(fac)) fac = {}
    function capLevel(aliases) {
      for (let i = 0; i < aliases.length; i++) {
        const v = fac[aliases[i]]
        if (v === null || v === undefined || v === '') continue
        const n = Number(v)
        if (Number.isFinite(n) && Number.isInteger(n) && n >= 1 && n <= 5) return n
      }
      return null
    }
    const factory = capLevel(['factory', 'factoryLevel'])
    const industrial = capLevel(['industrial_structure', 'industrialStructure'])
    if (factory === null || industrial === null) {
      console.warn(
        '[IND-CAP-CAPTURE] Falha de captura: nível de Fábrica ou Estrutura Industrial ' +
          'não registrado em facilities_state (carreira ' +
          careerId +
          ', GP ' +
          gpId +
          ') — NENHUM registro é gravado (nunca inventar níveis); o ciclo ' +
          'correspondente permanecerá bloqueado sem capacidade histórica.',
      )
      e.next()
      return
    }

    // Idempotência PELO BANCO: unicidade carreira+equipe+temporada+GP (0131).
    const existing = e.app.findRecordsByFilter(
      'industrial_cycle_capacity_logs',
      'career_id = {:cid} && team_id = {:tid} && season_year = {:sy} && gp_id = {:gp}',
      '',
      1,
      0,
      { cid: careerId, tid: teamId, sy: seasonYear, gp: gpId },
    )
    if (existing.length > 0) {
      e.next()
      return
    }

    const capCol = e.app.findCollectionByNameOrId('industrial_cycle_capacity_logs')
    const capLog = new Record(capCol)
    capLog.set('career_id', careerId)
    capLog.set('user_id', userId)
    capLog.set('team_id', teamId)
    capLog.set('season_year', seasonYear)
    capLog.set('gp_id', gpId)
    capLog.set('round', roundNo)
    capLog.set('factory_level', factory)
    capLog.set('industrial_structure_level', industrial)
    // Fórmula canônica da E1 (inalterada): C = 2 + Fábrica + Estrutura Industrial.
    capLog.set('capacity_points', 2 + factory + industrial)
    capLog.set('evidence_source', 'OFFICIAL_CLOSE_CAPTURE')
    capLog.set('captured_at', newClose)
    e.app.save(capLog)
    // Prova real de encerramento (migração 0132) — mesmo ciclo, mesma origem.
    recordCloseEvidence(e.app, ev, newClose, 'OFFICIAL_CLOSE_CAPTURE')
    console.log(
      '[IND-CAP-CAPTURE] Capacidade histórica registrada no encerramento oficial do GP ' +
        gpId +
        ' (carreira ' +
        careerId.substring(0, 8) +
        '): Fábrica=' +
        factory +
        ' Estrutura=' +
        industrial +
        ' Capacidade=' +
        (2 + factory + industrial) +
        '.',
    )
    e.next()
  } catch (capErr) {
    // Best-effort em relação ao ESPORTE: falha de captura nunca aborta, altera
    // ou invalida o resultado homologado — vira inconsistência industrial
    // identificável nos logs (o ciclo sem log histórico será bloqueado).
    console.warn(
      '[IND-CAP-CAPTURE] falha na captura da capacidade histórica (encerramento ' +
        'esportivo preservado):',
      capErr,
    )
    e.next()
  }
}, 'season_events')
