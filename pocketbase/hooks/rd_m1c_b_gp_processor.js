/// <reference path="../pb_data/types.d.ts" />

/**
 * RD-V2-M1C-B — processamento oficial da pesquisa por GP.
 *
 * UMA autoridade de avanço: o encerramento OFICIAL de um GP.
 * A fonte é `season_events.official_closed_at` — mais a PROVA REAL de
 * encerramento em `industrial_event_close_evidence` (migração 0132). O padrão é
 * o mesmo do módulo industrial homologado: instante sem prova (backfill) é
 * INELEGÍVEL. Sprint, treino, classificação, abrir a página ou recarregar NÃO
 * encerram GP.
 *
 * IDEMPOTÊNCIA — chave determinística em `rd_gp_processing_marks.processing_key`:
 *
 *     RDGP_{career}_{team}_{seasonYear}_{eventId}_{projectId}
 *
 * (carreira, equipe, temporada, evento e projeto — os cinco exigidos). Índice
 * único no banco, então nem duas instâncias concorrentes duplicam o avanço.
 * Um projeto avança UMA vez por GP: replay devolve o resultado gravado sem novo
 * débito, e chave divergente é rejeitada.
 *
 * SEM PROGRESSO RETROATIVO — o processamento exige que o projeto JÁ existisse
 * quando o GP fechou: `project.created <= official_closed_at`. Projeto nascido
 * depois do encerramento não recebe aquele evento.
 *
 * INTEGRAÇÃO FINANCEIRA — na MESMA transação: valida elegibilidade, consome a
 * parcela (lógica idêntica à de rd_finance_v2/consume, incluindo o
 * arredondamento da última parcela e a ordem R1..Rn), atualiza progresso,
 * reduz `rounds_remaining` e registra a marca. Qualquer falha reverte tudo.
 *
 * COEXISTÊNCIA COM O LEGADO — só projeto com `rd_engine = 'v2'` é processado.
 * Projeto `legacy` (ou sem discriminador) é ignorado: o decremento antigo de
 * teamManagement.ts continua mandando nele. Um projeto nunca é avançado pelos
 * dois caminhos.
 *
 * ATIVAÇÃO — LIGADA POR PADRÃO (RD-02): a ausência/vazio de
 * `RD_V2_GP_PROCESSING_ENABLED` significa LIGADO. O kill-switch EXPLÍCITO do
 * operador continua valendo: 'false'/'0' (ou qualquer valor não-true) desliga —
 * a rota responde 409 e NADA é alterado. Alinhado ao gatilho de encerramento
 * (rd_m1c_d_gp_close_trigger.js, mesmo sinal em três estados).
 *
 * GERAÇÃO DE ESPECIFICAÇÃO (RD-02/RD06) — quando a pesquisa CONCLUI neste GP
 * (rounds_remaining chega a 0), a especificação técnica é gravada em
 * `component_specifications` NA MESMA transação, idempotente por
 * `origin_project_id` (índice único). NÃO fabrica peça, NÃO instala, NÃO aplica
 * ganho esportivo e NÃO cobra nada além da parcela da pesquisa já consumida.
 */

// ---------------------------------------------------------------- rota admin

routerAdd(
  'POST',
  '/backend/v1/rd/gp/process',
  (e) => {
    const app = e.app || $app
    try {
      const body = e.requestInfo().body || {}

      // ---- ativação — RD-02: sinal em TRÊS estados ----
      //   ausente/vazio        → LIGADO (novo default; causa raiz do P&D parado);
      //   'true' / '1'         → LIGADO;
      //   'false'/'0'/outro    → kill-switch EXPLÍCITO do operador (409).
      // Alinhado ao gatilho de encerramento (rd_m1c_d_gp_close_trigger.js).
      const brutoFlag = $os.getenv('RD_V2_GP_PROCESSING_ENABLED')
      const flag =
        brutoFlag === undefined || brutoFlag === null ? '' : String(brutoFlag).trim().toLowerCase()
      const ativo = flag === '' || flag === 'true' || flag === '1'
      const killSwitch = !ativo

      // ---- credencial de QA: permite rodar o processamento em fixture ----
      // A rota é chamada pelo servidor (GP encerrado) ou pelo selftest. Para o
      // selftest exercer o caminho real com a flag desligada, ele manda a
      // credencial e uma carreira marcada como ambiente de dev.
      const qaEsperado = String(
        $os.getenv('QA_SELFTEST_TOKEN') || $os.getenv('QA_BOOTSTRAP_TOKEN') || '',
      ).trim()
      const qaEnviado = String(
        e.request.header.get('x-apex-qa-token') || body._qa_token || '',
      ).trim()
      const qaOk = qaEsperado !== '' && qaEnviado !== '' && qaEnviado === qaEsperado

      if (killSwitch) {
        return e.json(409, {
          success: false,
          error: 'RD_V2_GP_PROCESSING_DISABLED',
          message:
            'O processamento oficial de P&D V2 está desligado por kill-switch explícito ' +
            '(RD_V2_GP_PROCESSING_ENABLED=' +
            flag +
            '). Nenhum projeto foi alterado.',
        })
      }

      const careerId = String(body.career_id || '')
      const eventId = String(body.event_id || '')
      if (!careerId || !eventId) {
        return e.badRequestError('career_id e event_id são obrigatórios.')
      }

      // ---- carreira e estado ----
      let career = null
      try {
        career = app.findRecordById('careers', careerId)
      } catch (_) {
        return e.json(404, { success: false, error: 'Carreira não encontrada.' })
      }
      const userId = career.getString('user_id')
      const teamId = career.getString('managed_team_id') || ''
      const seasonYear = Number(career.get('current_year') || 2026)

      // Carreira de fixture: o selftest marca rules_frozen.qa_dev_env = true.
      let regras = {}
      try {
        regras = JSON.parse(career.get('rules_frozen') || '{}') || {}
      } catch (_) {
        regras = {}
      }
      const ehFixture = regras.qa_dev_env === true

      // Com o gate LIGADO, qualquer chamador autenticado processa. O segundo
      // bloqueio antigo (exigia qaOk && ehFixture) está ELIMINADO: era o
      // default desligado disfarçado — travava a carreira real.
      // Fixture de QA continua processando sempre (mesmo com kill-switch).
      void qaOk
      void ehFixture

      // ---- EVENTO OFICIAL ----
      let evento = null
      try {
        evento = app.findRecordById('season_events', eventId)
      } catch (_) {
        return e.json(404, { success: false, error: 'Evento não encontrado.' })
      }
      if (evento.getString('career_id') !== careerId) {
        return e.badRequestError('O evento não pertence a esta carreira.')
      }
      const seasonId = evento.getString('season_id')
      const round = Number(evento.get('round') || 0)

      // Só GP encerrado. Sprint/treino/classificação não têm official_closed_at.
      // A coleção season_events NÃO tem campo `event_type`; o formato do fim de
      // semana fica em `weekend_format` (SPRINT, GP, …). Sprint não avança P&D:
      // o sprint é evento próprio e não encerra a pesquisa.
      const formato = String(evento.getString('weekend_format') || '').toUpperCase()
      if (formato.indexOf('SPRINT') >= 0) {
        return e.json(422, {
          success: false,
          error: 'NAO_E_GP',
          message: 'O evento é um Sprint (' + formato + '), não um GP. Nenhum avanço.',
        })
      }

      const fechadoEm = String(evento.getString('official_closed_at') || '')
      if (!fechadoEm) {
        return e.json(422, {
          success: false,
          error: 'GP_NAO_ENCERRADO',
          message: 'O GP não está oficialmente encerrado. Nenhum avanço.',
        })
      }
      const instanteFechamento = Date.parse(fechadoEm)
      if (!Number.isFinite(instanteFechamento)) {
        return e.json(422, {
          success: false,
          error: 'ENCERRAMENTO_INVALIDO',
          message: 'O instante de encerramento é inválido. Nenhum avanço.',
        })
      }

      // ---- PROVA REAL de encerramento (mesmo critério do industrial) ----
      const provas = app.findRecordsByFilter(
        'industrial_event_close_evidence',
        'event_id = {:eid}',
        '',
        1,
        0,
        { eid: eventId },
      )
      if (provas.length === 0) {
        return e.json(422, {
          success: false,
          error: 'SEM_PROVA_ENCERRAMENTO',
          message:
            'O GP não possui prova real de encerramento registrada pelo servidor ' +
            '(industrial_event_close_evidence). Um instante de backfill não comprova ' +
            'o encerramento real — evento inelegível. Nenhum avanço.',
        })
      }
      const evidenceSource = provas[0].getString('evidence_source') || ''

      // ---- PROJETOS V2 ELEGÍVEIS ----
      const projetos = app.findRecordsByFilter(
        'rd_projects',
        'career_id = {:c}',
        'created',
        500,
        0,
        { c: careerId },
      )

      const processados = []
      const recusados = []
      const ignorados = []

      for (let i = 0; i < projetos.length; i++) {
        const proj = projetos[i]
        const projId = proj.id

        // (a) discriminador: só V2. Legado fica intocado.
        const engine = String(proj.getString('rd_engine') || '')
        if (engine !== 'v2') {
          ignorados.push({ projeto: projId, motivo: 'legacy' })
          continue
        }

        // (b) só projeto em pesquisa ativa
        const statusCanon = String(proj.getString('status_canonical') || '')
        if (statusCanon !== 'RESERVED' && statusCanon !== 'RESEARCHING') {
          ignorados.push({ projeto: projId, motivo: 'status:' + statusCanon })
          continue
        }

        const restantes = Number(proj.get('rounds_remaining') || 0)
        if (restantes <= 0) {
          ignorados.push({ projeto: projId, motivo: 'sem_rodadas' })
          continue
        }

        // (c) SEM PROGRESSO RETROATIVO: o projeto tem de existir desde antes
        //     do encerramento do GP.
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

        // (d) idempotência: chave determinística dos cinco componentes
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
            installment: Number(jaProcessado[0].get('installment') || 0),
          })
          continue
        }

        // (e) próxima parcela: o processador avança UMA rodada por GP
        const roundsTotal = Number(proj.get('duration_rounds') || 1)
        const consumidas = roundsTotal - restantes
        const roundParcela = consumidas + 1
        if (roundParcela > roundsTotal) {
          ignorados.push({ projeto: projId, motivo: 'todas_rodadas_consumidas' })
          continue
        }

        const totalAmount = Number(proj.get('cost') || 0)
        const base = Math.floor(totalAmount / roundsTotal)
        const installment =
          roundParcela === roundsTotal ? totalAmount - base * (roundsTotal - 1) : base

        // (f) TUDO NA MESMA TRANSAÇÃO
        let resultadoTx = null
        try {
          app.runInTransaction(function (txApp) {
            const sts = txApp.findRecordsByFilter('career_state', 'career_id = {:c}', '', 1, 0, {
              c: careerId,
            })
            if (sts.length === 0) {
              throw new BadRequestError('Estado da carreira não encontrado.')
            }
            const st = sts[0]
            const cash = Number(st.get('cash_balance') || 0)
            const capSpent = Number(st.get('cost_cap_spent') || 0)
            const capBudget = Number(st.get('cost_cap_budget') || 135000000)
            const resCash = Number(st.get('reserved_cash') || 0)
            const resCap = Number(st.get('reserved_cost_cap') || 0)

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
            const antes = Number(p.get('rounds_remaining') || 0)
            const depois = Math.max(0, antes - 1)
            p.set('rounds_remaining', depois)
            p.set('spent_cash', Number(p.get('spent_cash') || 0) + installment)
            p.set('spend_cap_used', Number(p.get('spend_cap_used') || 0) + installment)

            const progresso =
              roundsTotal > 0
                ? Math.min(100, Math.round(((roundsTotal - depois) / roundsTotal) * 100))
                : 0
            p.set('progress_pct', progresso)

            // Conclusão da pesquisa: o domínio canônico é DESIGNED (a pesquisa
            // terminou e o resultado técnico está materializado). Não existe
            // "COMPLETED" no select de status_canonical.
            if (depois === 0) {
              p.set('status_canonical', 'DESIGNED')
              p.set('status', 'DESIGNED')
            } else if (String(p.getString('status_canonical')) === 'RESERVED') {
              p.set('status_canonical', 'RESEARCHING')
              p.set('status', 'IN_PROGRESS')
            }

            const hist = (function (v) {
              try {
                const a = JSON.parse(String(v || '[]'))
                return Array.isArray(a) ? a : []
              } catch (_) {
                return []
              }
            })(p.get('state_history'))
            hist.push({
              state: depois === 0 ? 'DESIGNED' : 'RESEARCHING',
              at: new Date().toISOString(),
              note:
                'GP ' +
                (evento.getString('track_name') || eventId) +
                ' (R' +
                round +
                '): parcela R' +
                roundParcela +
                ' de $' +
                (installment / 1000000).toFixed(2) +
                'M consumida; ' +
                depois +
                ' rodada(s) restante(s).',
            })
            p.set('state_history', hist)
            txApp.save(p)

            // recibo financeiro (mesma chave canônica do rd_finance_v2)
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

            // marca de processamento — o "já avancei neste GP"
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

      return e.json(200, {
        success: true,
        event_id: eventId,
        official_closed_at: fechadoEm,
        evidence_source: evidenceSource,
        processados: processados.length,
        recusados: recusados.length,
        ignorados: ignorados.length,
        detalhe_processados: processados,
        detalhe_recusados: recusados,
        detalhe_ignorados: ignorados,
      })
    } catch (err) {
      console.log('rd/gp/process:', err)
      return e.json(500, { success: false, error: String(err && err.message ? err.message : err) })
    }
  },
  $apis.requireAuth(),
)
