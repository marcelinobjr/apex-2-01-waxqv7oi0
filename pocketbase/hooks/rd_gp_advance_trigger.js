// pocketbase/hooks/rd_gp_advance_trigger.js
// RD-GP-ADVANCE-TRIGGER-01 (27/12/2026)
//
// PEDIDO DO DONO: "quer que eu implemente os dois itens que faltam? — quero".
//
// O DEFEITO QUE ESTE ARQUIVO FECHA
// -------------------------------
// Um projeto de P&D V2 era contratado, reservava caixa e teto, e PARAVA.
// O único código que reduz `rounds_remaining` e move `status_canonical`
// (RESERVED -> RESEARCHING -> DESIGNED) é `POST /backend/v1/rd/gp/process`.
// Medido em 27/12: NENHUM arquivo do frontend chama essa rota — só os
// selftests. O caminho legado ignora projeto v2 de propósito ("um projeto nunca
// é avançado pelos dois caminhos"). Resultado: projeto contratado ficava em
// RESERVED para sempre, com o dinheiro reservado e sem cancelamento disponível.
//
// POR QUE UM GATILHO DE REGISTRO E NÃO UM BOTÃO
// --------------------------------------------
// O ciclo industrial já provou o padrão: o avanço tem de acontecer sozinho
// quando o GP é encerrado oficialmente, senão o jogador precisa lembrar de
// clicar em algo que não deveria ser uma decisão dele. Aqui o gatilho observa
// `season_events` e, quando `official_closed_at` aparece preenchido, roda o
// avanço dentro da MESMA requisição de fechamento.
//
// REGRAS PRESERVADAS (as mesmas da rota oficial, não uma versão nova)
// ------------------------------------------------------------------
//  - Só GP: `weekend_format` com SPRINT é recusado — Sprint não encerra pesquisa.
//  - Só com `official_closed_at` preenchido e data válida.
//  - Só com PROVA REAL de encerramento (`industrial_event_close_evidence`),
//    o mesmo critério do módulo industrial: instante de backfill não comprova.
//  - Só projeto `rd_engine = 'v2'`; legado fica intocado.
//  - Só projeto em RESERVED/RESEARCHING com rodadas restantes.
//  - SEM PROGRESSO RETROATIVO: projeto criado depois do encerramento não recebe
//    aquele GP.
//  - Idempotência por `rd_gp_processing_marks.processing_key` (índice único):
//    o gatilho e a rota manual nunca avançam o mesmo projeto duas vezes no
//    mesmo GP.
//  - Tudo em UMA transação por projeto: parcela, progresso e marca juntos.
//
// REGRAS DE SEGURANÇA DESTE ARQUIVO
// ---------------------------------
//  - `e.next()` SEMPRE e em primeiro lugar: um hook de registro que não chama
//    next() mata os handlers seguintes e o realtime.
//  - NUNCA lança erro para o chamador: falha aqui não pode impedir a
//    homologação do GP. O erro vira log e, no pior caso, o avanço pode ser
//    reprocessado pela rota manual (idempotência garante).
//  - Só roda com `RD_V2_GP_PROCESSING_ENABLED` ligado. Desligado, o arquivo
//    fica inerte — exatamente como a rota oficial.

onRecordAfterUpdateRequest((e) => {
  // 1) Sempre liberar a cadeia. Se algo abaixo falhar, o PocketBase segue.
  e.next()

  try {
    // 2) Filtro barato: só season_events que acabaram de ganhar o instante
    //    oficial de encerramento.
    if (e.collection && e.collection.name !== 'season_events') return

    const closed = String(e.record.getString('official_closed_at') || '')
    if (!closed) return

    // Se já estava fechado antes, não é um novo encerramento.
    let anterior = ''
    try {
      anterior = String(e.record.original().getString('official_closed_at') || '')
    } catch (_) {
      anterior = ''
    }
    if (anterior !== '') return

    // 3) Gate. Desligado, nada acontece.
    const flag = String($os.getenv('RD_V2_GP_PROCESSING_ENABLED') || 'false')
      .trim()
      .toLowerCase()
    if (!(flag === 'true' || flag === '1')) return

    const app = $app
    const eventId = e.record.id
    const careerId = String(e.record.getString('career_id') || '')
    if (!careerId) return

    // 4) Não é Sprint: sprint não encerra pesquisa.
    const formato = String(e.record.getString('weekend_format') || '').toUpperCase()
    if (formato.indexOf('SPRINT') >= 0) return

    // 5) Instante válido.
    const instanteFechamento = Date.parse(closed)
    if (!Number.isFinite(instanteFechamento)) return

    // 6) Prova REAL de encerramento — mesmo critério do ciclo industrial.
    const provas = app.findRecordsByFilter(
      'industrial_event_close_evidence',
      'event_id = {:eid}',
      '',
      1,
      0,
      { eid: eventId },
    )
    if (provas.length === 0) return

    // 7) Carreira e equipe.
    let career = null
    try {
      career = app.findRecordById('careers', careerId)
    } catch (_) {
      return
    }
    const userId = career.getString('user_id')
    const teamId = career.getString('managed_team_id') || ''
    const seasonYear = Number(career.get('current_year') || 2026)
    const round = Number(e.record.get('round') || 0)

    // 8) Projetos V2 da carreira.
    const projetos = app.findRecordsByFilter('rd_projects', 'career_id = {:c}', 'created', 500, 0, {
      c: careerId,
    })

    for (let i = 0; i < projetos.length; i++) {
      const proj = projetos[i]
      const projId = proj.id

      // (a) só V2
      if (String(proj.getString('rd_engine') || '') !== 'v2') continue

      // (b) só em pesquisa ativa
      const statusCanon = String(proj.getString('status_canonical') || '')
      if (statusCanon !== 'RESERVED' && statusCanon !== 'RESEARCHING') continue

      const restantes = Number(proj.get('rounds_remaining') || 0)
      if (restantes <= 0) continue

      // (c) sem progresso retroativo
      const criado = Date.parse(String(proj.getString('created') || ''))
      if (!Number.isFinite(criado) || criado > instanteFechamento) continue

      // (d) idempotência: a MESMA chave da rota oficial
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
      if (jaProcessado.length > 0) continue

      // (e) parcela
      const roundsTotal = Number(proj.get('duration_rounds') || 1)
      const consumidas = roundsTotal - restantes
      const roundParcela = consumidas + 1
      if (roundParcela > roundsTotal) continue

      const totalAmount = Number(proj.get('cost') || 0)
      const base = Math.floor(totalAmount / roundsTotal)
      const installment =
        roundParcela === roundsTotal ? totalAmount - base * (roundsTotal - 1) : base

      // (f) tudo em UMA transação
      try {
        app.runInTransaction(function (txApp) {
          const sts = txApp.findRecordsByFilter('career_state', 'career_id = {:c}', '', 1, 0, {
            c: careerId,
          })
          if (sts.length === 0) return
          const st = sts[0]
          const cash = Number(st.get('cash_balance') || 0)
          const capSpent = Number(st.get('cost_cap_spent') || 0)
          const capBudget = Number(st.get('cost_cap_budget') || 135000000)
          const resCash = Number(st.get('reserved_cash') || 0)
          const resCap = Number(st.get('reserved_cost_cap') || 0)

          if (installment > 0 && cash - resCash < installment) return
          if (installment > 0 && capBudget - (capSpent + resCap) < installment) return

          st.set('cash_balance', cash - installment)
          st.set('cost_cap_spent', capSpent + installment)
          st.set('reserved_cash', Math.max(0, resCash - installment))
          st.set('reserved_cost_cap', Math.max(0, resCap - installment))
          txApp.save(st)

          const p = txApp.findRecordById('rd_projects', projId)
          const antes = Number(p.get('rounds_remaining') || 0)
          const depois = Math.max(0, antes - 1)
          p.set('rounds_remaining', depois)
          p.set('spent_cash', Number(p.get('spent_cash') || 0) + installment)
          p.set('spend_cap_used', Number(p.get('spend_cap_used') || 0) + installment)
          p.set(
            'progress_pct',
            roundsTotal > 0
              ? Math.min(100, Math.round(((roundsTotal - depois) / roundsTotal) * 100))
              : 0,
          )

          if (depois === 0) {
            p.set('status_canonical', 'DESIGNED')
            p.set('status', 'DESIGNED')
          } else if (String(p.getString('status_canonical')) === 'RESERVED') {
            p.set('status_canonical', 'RESEARCHING')
            p.set('status', 'IN_PROGRESS')
          }

          let hist = []
          try {
            const a = JSON.parse(String(p.get('state_history') || '[]'))
            hist = Array.isArray(a) ? a : []
          } catch (_) {
            hist = []
          }
          hist.push({
            state: depois === 0 ? 'DESIGNED' : 'RESEARCHING',
            at: new Date().toISOString(),
            note:
              'GP ' +
              (e.record.getString('name') || eventId) +
              ' (R' +
              round +
              '): parcela R' +
              roundParcela +
              ' de $' +
              (installment / 1000000).toFixed(2) +
              'M consumida; ' +
              depois +
              ' rodada(s) restante(s). [avanço automático]',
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
            source: 'RD_V2_GP_TRIGGER',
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

          // marca de processamento — o "já avancei neste GP".
          // Campos IDÊNTICOS aos que a rota oficial POST /rd/gp/process grava,
          // senão as duas vias divergem no registro de auditoria.
          const mc = txApp.findCollectionByNameOrId('rd_gp_processing_marks')
          const marca = new Record(mc)
          marca.set('career_id', careerId)
          marca.set('user_id', userId)
          marca.set('season_id', String(e.record.getString('season_id') || ''))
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
          marca.set('official_closed_at', closed)
          marca.set('processed_at', new Date().toISOString())
          marca.set('status', 'PROCESSED')
          marca.set('evidence_source', provas[0].getString('evidence_source') || '')
          txApp.save(marca)
        })
      } catch (errTx) {
        // Um projeto que falha não impede os outros nem a homologação.
        console.log('[RD-GP-ADVANCE] projeto ' + projId + ' não avançou: ' + String(errTx))
      }
    }
  } catch (err) {
    // Nunca derruba o fechamento do GP por causa do P&D.
    console.log('[RD-GP-ADVANCE] falha silenciosa: ' + String(err))
  }
})
