// pocketbase/hooks/rd_gp_processor_core.js
// APEX 2.01 — M1C-D: NÚCLEO do processamento oficial de P&D por GP.
//
// MOTIVO DA EXTRAÇÃO: o mesmo processamento agora tem DOIS consumidores —
//   (a) a rota administrativa /backend/v1/rd/gp/process (M1C-B, já homologada);
//   (b) o GATILHO no encerramento oficial do GP (M1C-D), que roda no próprio
//       evento de gravação de season_events.
// Duplicar a lógica criaria dois caminhos que podem divergir — exatamente o que
// a missão proíbe. O núcleo é UM só; os consumidores só decidem QUANDO chamar.
//
// JSVM (goja): declarações de FUNÇÃO de topo sobrevivem ao carregamento dos
// hooks e ficam visíveis dentro dos callbacks (é o mesmo padrão já homologado de
// `buildIndustrialCycleCore`, em industrial_cycle_core.js). Variáveis `const`/
// `let` de topo NÃO sobrevivem — por isso não há nenhuma aqui, e todo o estado
// (tabelas, helpers) é criado DENTRO desta função de construção.
//
// ASSINATURA
//   processGp(app, params)
//     app    → PocketBase app/txApp ($app fora de transação, ou txApp dentro)
//     params → { careerId, eventId }
//   Retorno → { ok, status, ... } — nunca lança para o chamador decidir.
//
// INVARIANTES PRESERVADAS (as mesmas que passaram 11/11 no M1C-B):
//  - UM avanço por projeto e GP oficial elegível;
//  - Sprint/treino/classificação NÃO avançam (só `weekend_format` de GP com
//    `official_closed_at` E prova real em industrial_event_close_evidence);
//  - sem progresso retroativo (projeto precisa existir antes do encerramento);
//  - idempotência determinística em rd_gp_processing_marks.processing_key;
//  - consumo financeiro atômico com recibo único;
//  - projeto `legacy` nunca é tocado (nenhum duplo caminho);
//  - conclusão da pesquisa grava o estado canônico DESIGNED (nunca COMPLETED).

function buildRdGpProcessorCore() {
  // ---------------------------------------------------------------- helpers
  function numOuZero(v) {
    const n = Number(v)
    return Number.isFinite(n) ? n : 0
  }
  function lerArray(v) {
    try {
      const a = JSON.parse(String(v || '[]'))
      return Array.isArray(a) ? a : []
    } catch (_) {
      return []
    }
  }

  // ---------------------------------------------------------------- núcleo
  function processGp(app, params) {
    const careerId = String((params && params.careerId) || '')
    const eventId = String((params && params.eventId) || '')
    if (!careerId || !eventId) {
      return { ok: false, status: 400, error: 'career_id e event_id são obrigatórios.' }
    }

    let career = null
    try {
      career = app.findRecordById('careers', careerId)
    } catch (_) {
      return { ok: false, status: 404, error: 'Carreira não encontrada.' }
    }
    const userId = career.getString('user_id')
    const teamId = career.getString('managed_team_id') || ''
    const seasonYear = Number(career.get('current_year') || 2026)

    let evento = null
    try {
      evento = app.findRecordById('season_events', eventId)
    } catch (_) {
      return { ok: false, status: 404, error: 'Evento não encontrado.' }
    }
    if (evento.getString('career_id') !== careerId) {
      return { ok: false, status: 400, error: 'O evento não pertence a esta carreira.' }
    }
    const seasonId = evento.getString('season_id')
    const round = Number(evento.get('round') || 0)

    // ---- só GP encerrado ----
    // A coleção não tem `event_type`; o formato fica em `weekend_format`.
    const formato = String(evento.getString('weekend_format') || '').toUpperCase()
    if (formato.indexOf('SPRINT') >= 0) {
      return {
        ok: false,
        status: 422,
        error: 'NAO_E_GP',
        message: 'O evento é um Sprint (' + formato + '), não um GP. Nenhum avanço.',
      }
    }
    const fechadoEm = String(evento.getString('official_closed_at') || '')
    if (!fechadoEm) {
      return {
        ok: false,
        status: 422,
        error: 'GP_NAO_ENCERRADO',
        message: 'O GP não está oficialmente encerrado. Nenhum avanço.',
      }
    }
    const instanteFechamento = Date.parse(fechadoEm)
    if (!Number.isFinite(instanteFechamento)) {
      return {
        ok: false,
        status: 422,
        error: 'ENCERRAMENTO_INVALIDO',
        message: 'O instante de encerramento é inválido. Nenhum avanço.',
      }
    }

    // ---- prova real de encerramento (mesmo critério do industrial) ----
    const provas = app.findRecordsByFilter(
      'industrial_event_close_evidence',
      'event_id = {:eid}',
      '',
      1,
      0,
      { eid: eventId },
    )
    if (provas.length === 0) {
      return {
        ok: false,
        status: 422,
        error: 'SEM_PROVA_ENCERRAMENTO',
        message:
          'O GP não possui prova real de encerramento registrada pelo servidor ' +
          '(industrial_event_close_evidence). Um instante de backfill não comprova o ' +
          'encerramento real — evento inelegível. Nenhum avanço.',
      }
    }
    const evidenceSource = provas[0].getString('evidence_source') || ''

    // ---- projetos ----
    const projetos = app.findRecordsByFilter('rd_projects', 'career_id = {:c}', 'created', 500, 0, {
      c: careerId,
    })

    const processados = []
    const recusados = []
    const ignorados = []

    for (let i = 0; i < projetos.length; i++) {
      const proj = projetos[i]
      const projId = proj.id

      // (a) discriminador: só V2. Legado fica intocado.
      if (String(proj.getString('rd_engine') || '') !== 'v2') {
        ignorados.push({ projeto: projId, motivo: 'legacy' })
        continue
      }

      // (b) só projeto em pesquisa ativa
      const statusCanon = String(proj.getString('status_canonical') || '')
      if (statusCanon !== 'RESERVED' && statusCanon !== 'RESEARCHING') {
        ignorados.push({ projeto: projId, motivo: 'status:' + statusCanon })
        continue
      }

      const restantes = numOuZero(proj.get('rounds_remaining'))
      if (restantes <= 0) {
        ignorados.push({ projeto: projId, motivo: 'sem_rodadas' })
        continue
      }

      // (c) SEM PROGRESSO RETROATIVO
      const criado = Date.parse(String(proj.getString('created') || ''))
      if (!Number.isFinite(criado) || criado > instanteFechamento) {
        recusados.push({
          projeto: projId,
          motivo: 'criado_apos_encerramento',
          detalhe:
            'projeto criado em ' +
            proj.getString('created') +
            ' após o GP encerrar em ' +
            fechadoEm,
        })
        continue
      }

      // (d) idempotência
      const processingKey =
        'RDGP_' + careerId + '_' + teamId + '_' + seasonYear + '_' + eventId + '_' + projId
      const jaProcessado = app.findRecordsByFilter(
        'rd_gp_processing_marks',
        'processing_key = {:k}',
        '',
        1,
        0,
        { k: processingKey },
      )
      if (jaProcessado.length > 0) {
        processados.push({
          projeto: projId,
          replay: true,
          processing_key: processingKey,
          installment: numOuZero(jaProcessado[0].get('installment')),
        })
        continue
      }

      // (e) próxima parcela
      const roundsTotal = Number(proj.get('duration_rounds') || 1)
      const consumidas = roundsTotal - restantes
      const roundParcela = consumidas + 1
      if (roundParcela > roundsTotal) {
        ignorados.push({ projeto: projId, motivo: 'todas_rodadas_consumidas' })
        continue
      }

      const totalAmount = numOuZero(proj.get('cost'))
      const base = Math.floor(totalAmount / roundsTotal)
      const installment =
        roundParcela === roundsTotal ? totalAmount - base * (roundsTotal - 1) : base

      // (f) MESMA TRANSAÇÃO
      let resultadoTx = null
      try {
        app.runInTransaction(function (txApp) {
          const sts = txApp.findRecordsByFilter('career_state', 'career_id = {:c}', '', 1, 0, {
            c: careerId,
          })
          if (sts.length === 0) throw new BadRequestError('Estado da carreira não encontrado.')
          const st = sts[0]
          const cash = numOuZero(st.get('cash_balance'))
          const capSpent = numOuZero(st.get('cost_cap_spent'))
          const capBudget = Number(st.get('cost_cap_budget') || 135000000)
          const resCash = numOuZero(st.get('reserved_cash'))
          const resCap = numOuZero(st.get('reserved_cost_cap'))

          if (installment > 0 && cash - resCash < installment) {
            throw new BadRequestError(
              'Rejeição INV-05: caixa insuficiente para a parcela R' + roundParcela + '.',
            )
          }
          if (installment > 0 && capBudget - (capSpent + resCap) < installment) {
            throw new BadRequestError(
              'Rejeição INV-04: teto insuficiente para a parcela R' + roundParcela + '.',
            )
          }

          st.set('cash_balance', cash - installment)
          st.set('cost_cap_spent', capSpent + installment)
          st.set('reserved_cash', Math.max(0, resCash - installment))
          st.set('reserved_cost_cap', Math.max(0, resCap - installment))
          txApp.save(st)

          const p = txApp.findRecordById('rd_projects', projId)
          const antes = numOuZero(p.get('rounds_remaining'))
          const depois = Math.max(0, antes - 1)
          p.set('rounds_remaining', depois)
          p.set('spent_cash', numOuZero(p.get('spent_cash')) + installment)
          p.set('spend_cap_used', numOuZero(p.get('spend_cap_used')) + installment)

          const progresso =
            roundsTotal > 0
              ? Math.min(100, Math.round(((roundsTotal - depois) / roundsTotal) * 100))
              : 0
          p.set('progress_pct', progresso)

          // Conclusão da pesquisa: o domínio canônico é DESIGNED. Não existe
          // "COMPLETED" no select de status_canonical.
          if (depois === 0) {
            p.set('status_canonical', 'DESIGNED')
            p.set('status', 'DESIGNED')
          } else if (String(p.getString('status_canonical')) === 'RESERVED') {
            p.set('status_canonical', 'RESEARCHING')
            p.set('status', 'IN_PROGRESS')
          }

          const hist = lerArray(p.get('state_history'))
          hist.push({
            state: depois === 0 ? 'DESIGNED' : 'RESEARCHING',
            at: new Date().toISOString(),
            note:
              'GP R' +
              round +
              ': parcela R' +
              roundParcela +
              ' de $' +
              (installment / 1000000).toFixed(2) +
              'M consumida; ' +
              depois +
              ' rodada(s) restante(s).',
          })
          p.set('state_history', hist)
          txApp.save(p)

          // recibo financeiro — mesma chave canônica do rd_finance_v2
          const consumeKey =
            'RD_CONSUME_' + careerId + '_' + projId + '_' + seasonYear + '_R' + roundParcela
          const rc = txApp.findCollectionByNameOrId('career_receipts')
          const rec = new Record(rc)
          rec.set('career_id', careerId)
          rec.set('user_id', userId)
          rec.set('action_type', 'FINANCE_CONSUME')
          rec.set('idempotency_key', consumeKey)
          rec.set('status', 'EXECUTED')
          rec.set('payload', {
            source: 'RD_V2_GP_PROCESSOR',
            careerId: careerId,
            projectId: projId,
            eventId: eventId,
            seasonYear: seasonYear,
            round: roundParcela,
            installment: installment,
            totalAmount: totalAmount,
            totalRounds: roundsTotal,
            executedAt: new Date().toISOString(),
          })
          txApp.save(rec)

          // marca de processamento
          const mc = txApp.findCollectionByNameOrId('rd_gp_processing_marks')
          const marca = new Record(mc)
          marca.set('career_id', careerId)
          marca.set('user_id', userId)
          marca.set('season_id', seasonId)
          marca.set('event_id', eventId)
          marca.set('gp_id', String(round))
          marca.set('team_id', teamId)
          marca.set('project_id', projId)
          marca.set('processing_key', processingKey)
          marca.set('engine', 'v2')
          marca.set('season_year', seasonYear)
          marca.set('round', round)
          marca.set('installment', installment)
          marca.set('rounds_before', antes)
          marca.set('rounds_after', depois)
          marca.set('official_closed_at', fechadoEm)
          marca.set('processed_at', new Date().toISOString())
          marca.set('status', 'PROCESSED')
          marca.set('evidence_source', evidenceSource)
          txApp.save(marca)

          resultadoTx = {
            installment: installment,
            round: roundParcela,
            rounds_before: antes,
            rounds_after: depois,
            progress_pct: progresso,
            concluido: depois === 0,
          }
        })
      } catch (errTx) {
        recusados.push({
          projeto: projId,
          motivo: 'transacao',
          detalhe: String(errTx && errTx.message ? errTx.message : errTx),
        })
        continue
      }

      processados.push({
        projeto: projId,
        replay: false,
        processing_key: processingKey,
        installment: resultadoTx.installment,
        round: resultadoTx.round,
        rounds_after: resultadoTx.rounds_after,
        progress_pct: resultadoTx.progress_pct,
        concluido: resultadoTx.concluido,
      })
    }

    return {
      ok: true,
      status: 200,
      event_id: eventId,
      official_closed_at: fechadoEm,
      evidence_source: evidenceSource,
      processados: processados.length,
      recusados: recusados.length,
      ignorados: ignorados.length,
      detalhe_processados: processados,
      detalhe_recusados: recusados,
      detalhe_ignorados: ignorados,
    }
  }

  return {
    processGp: processGp,
    // exposto para o selftest provar a regra sem depender do loop
    isSprintFormat: function (formato) {
      return (
        String(formato || '')
          .toUpperCase()
          .indexOf('SPRINT') >= 0
      )
    },
  }
}
