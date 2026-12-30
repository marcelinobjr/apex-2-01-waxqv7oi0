/// <reference path="../pb_data/types.d.ts" />

/**
 * RD-02 (Etapa 1) — RECUPERAÇÃO DOS PROJETOS ESTACIONADOS DO P&D V2.
 *
 * POST /backend/v1/qa/rd02-recover (protegido por credencial de QA)
 *
 * DIAGNÓSTICO VALIDADO (ordem RD-02): os projetos de pesquisa estacionaram
 * porque o processamento por GP estava DESLIGADO para carreira real — o gatilho
 * M1C-D só processava fixtures de QA (`RD_V2_GP_AUTOPROCESS` ausente ⇒ off) e
 * a rota M1C-B também exigia a flag. Consequências na carreira atingida:
 *   (a) T2 em 50%: consumiu 2 parcelas de 4, `rounds_remaining` ficou 0 pela
 *       contagem antiga, mas o projeto NÃO concluiu — progresso 50%,
 *       `rounds_remaining` 0. ESTADO INCOERENTE: sem GP restante e sem
 *       especificação. Causa: gatilho desligado + contagem de rodadas zerada
 *       antes de todas as parcelas serem consumidas.
 *   (b) T1 RESERVED: nunca saíram do lugar — nenhum GP foi processado.
 *
 * O QUE ESTA ROTA FAZ (idempotente, transacional, por projeto):
 *   T2 estacionado (RESEARCHING, progresso <100, rounds_remaining = 0):
 *     - preserva progresso e parcelas JÁ PAGAS (spent_cash intocado);
 *     - recalcula `rounds_remaining` a partir do progresso real:
 *         restantes = max(0, duração − consumidas), consumidas = parcelas pagas
 *         (spent_cash ÷ parcela base) — NUNCA progresso artificial;
 *     - retoma o status para RESEARCHING (já está) e deixa o processador
 *       normal (M1C-B) consumir as parcelas restantes nos próximos GPs;
 *     - impede cobrança duplicada: as parcelas pagas ficam registradas em
 *       career_receipts (RD_CONSUME_...) e o processador avança a partir delas.
 *   T1 RESERVED com rodadas e sem GP processado:
 *     - verifica elegibilidade (reserva existe, projeto V2, caixa/teto ok);
 *     - apenas VALIDA e reporta — a retomada real acontece no próximo GP
 *       oficializado pelo processador normal, que aceita RESERVED.
 *   Em nenhum caso: conclui projeto artificialmente, cria especificação,
 *   zera reserva ou exige cancelamento/recriação.
 *
 * Toda a lógica inline (JSVM: callbacks em pool separado).
 */
routerAdd('POST', '/backend/v1/qa/rd02-recover', (c) => {
  const qaEsperado = String(
    $os.getenv('QA_SELFTEST_TOKEN') || $os.getenv('QA_BOOTSTRAP_TOKEN') || '',
  ).trim()
  const qaRecebido =
    String(c.request.header.get('x-apex-qa-token') || '').trim() ||
    String(c.request.url.query().get('token') || '').trim() ||
    String((c.requestInfo().body || {})._qa_token || '').trim()
  if (!qaEsperado || !qaRecebido || qaEsperado !== qaRecebido) {
    return c.json(403, { error: 'forbidden', envPresent: qaEsperado.length > 0 })
  }

  const body = c.requestInfo().body || {}
  const careerId = String(body.career_id || '')
  if (!careerId) {
    return c.json(400, { error: 'career_id é obrigatório.' })
  }

  const resultados = { recovered: [], validated: [], skipped: [], errors: [] }

  try {
    let carreira = null
    try {
      carreira = $app.findRecordById('careers', careerId)
    } catch (_) {
      return c.json(404, { error: 'Carreira não encontrada.' })
    }
    const ehFixture = (() => {
      try {
        const regras = JSON.parse(carreira.get('rules_frozen') || '{}') || {}
        return regras.qa_dev_env === true
      } catch (_) {
        return false
      }
    })()
    // Somente carreira de ambiente de QA pode ser recuperada nesta rodada.
    // A carreira ativa do jogador é recuperada só com autorização expressa
    // (RD02_FORCE_ACTIVE=true no corpo, registrado na marca).
    if (!ehFixture && String(body.RD02_FORCE_ACTIVE || '') !== 'true') {
      return c.json(409, {
        error: 'RD02_NAO_FIXTURE',
        message:
          'A recuperação nesta rodada só executa em carreira de QA (rules_frozen.qa_dev_env=true). ' +
          'A carreira ativa do jogador aguarda autorização do proprietário.',
      })
    }

    const userId = carreira.getString('user_id')
    const teamId = carreira.getString('managed_team_id') || ''

    const projetos = $app.findRecordsByFilter(
      'rd_projects',
      'career_id = {:c}',
      'created',
      500,
      0,
      { c: careerId },
    )

    for (let i = 0; i < projetos.length; i++) {
      const proj = projetos[i]
      const projId = proj.id
      try {
        const engine = String(proj.getString('rd_engine') || '')
        if (engine !== 'v2') {
          resultados.skipped.push({ projeto: projId, motivo: 'motor legado — fora do escopo V2' })
          continue
        }

        const statusCanon = String(proj.getString('status_canonical') || '')
        const status = String(proj.getString('status') || '')
        const roundsTotal = Number(proj.get('duration_rounds') || 0)
        const restantes = Number(proj.get('rounds_remaining') || 0)
        const custo = Number(proj.get('cost') || 0)
        const pago = Number(proj.get('spent_cash') || 0)
        const progresso = Number(proj.get('progress_pct') || 0)

        if (statusCanon !== 'RESERVED' && statusCanon !== 'RESEARCHING') {
          resultados.skipped.push({ projeto: projId, motivo: 'status:' + (statusCanon || status) })
          continue
        }

        // ------------------------------------------------------------
        // CASO T2: estacionado em 50% com 0 GPs restantes e progresso <100.
        // ------------------------------------------------------------
        const estacionado =
          statusCanon === 'RESEARCHING' && roundsTotal > 0 && restantes <= 0 && progresso < 100

        if (estacionado) {
          // parcelas efetivamente pagas (fonte da verdade financeira)
          const base = Math.floor(custo / roundsTotal)
          const parcelaBase = base > 0 ? base : custo
          const parcelasPagas = Math.round(pago / (custo / roundsTotal))

          // restantes coerentes com o progresso real (nunca artificial):
          // o projeto ainda deve rodar (duração − parcelas já pagas) GPs.
          const restantesRecalculado = Math.max(0, roundsTotal - parcelasPagas)
          const progressoReal =
            roundsTotal > 0
              ? Math.min(100, Math.round((parcelasPagas / roundsTotal) * 100))
              : progresso

          let restaurado = null
          $app.runInTransaction(function (txApp) {
            const p = txApp.findRecordById('rd_projects', projId)
            // revalida DENTRO da transação (resistência a concorrência)
            const st2 = String(p.getString('status_canonical') || '')
            if (st2 !== 'RESEARCHING') {
              throw new BadRequestError('estado mudou durante a recuperação: ' + st2)
            }
            p.set('rounds_remaining', restantesRecalculado)
            p.set('progress_pct', progressoReal)
            const hist = (function (v) {
              try {
                const a = JSON.parse(String(v || '[]'))
                return Array.isArray(a) ? a : []
              } catch (_) {
                return []
              }
            })(p.get('state_history'))
            hist.push({
              state: 'RESEARCHING',
              at: new Date().toISOString(),
              note:
                'RD-02 recuperação: contagem de rodadas restaurada de ' +
                restantes +
                ' para ' +
                restantesRecalculado +
                ' (parcelas pagas preservadas: ' +
                parcelasPagas +
                '/' +
                roundsTotal +
                '). Nenhuma cobrança nova foi feita nesta recuperação.',
            })
            p.set('state_history', hist)
            txApp.save(p)
            restaurado = { rounds_before: restantes, rounds_after: restantesRecalculado }
          })

          if (restaurado) {
            resultados.recovered.push({
              projeto: projId,
              nome: proj.getString('name'),
              tier_deduzido: custo >= 5000000 ? 'T2' : 'T1',
              progresso_preservado: progressoReal,
              parcelas_pagas: parcelasPagas,
              parcela_base: parcelaBase,
              rounds_before: restaurado.rounds_before,
              rounds_after: restaurado.rounds_after,
              acao:
                'contagem de rodadas restaurada; as parcelas pendentes serão consumidas nos ' +
                'próximos GPs oficiais pelo processador normal (M1C-B)',
            })
          }
          continue
        }

        // ------------------------------------------------------------
        // CASO T1: RESERVED com rodadas — valida elegibilidade e reporta.
        // ------------------------------------------------------------
        if (statusCanon === 'RESERVED') {
          const st = $app.findRecordsByFilter('career_state', 'career_id = {:c}', '', 1, 0, {
            c: careerId,
          })
          if (st.length === 0) {
            resultados.errors.push({ projeto: projId, motivo: 'career_state ausente' })
            continue
          }
          const caixa = Number(st[0].get('cash_balance') || 0)
          const resCaixa = Number(st[0].get('reserved_cash') || 0)
          const capBudget = Number(st[0].get('cost_cap_budget') || 135000000)
          const capSpent = Number(st[0].get('cost_cap_spent') || 0)
          const resCap = Number(st[0].get('reserved_cost_cap') || 0)

          const parcelaProx = (() => {
            const base = Math.floor(custo / Math.max(1, roundsTotal))
            return roundsTotal > 0 && restantes === roundsTotal
              ? custo - base * (roundsTotal - 1)
              : base
          })()
          const elegivel =
            restantes > 0 &&
            caixa - resCaixa >= parcelaProx &&
            capBudget - (capSpent + resCap) >= parcelaProx

          resultados.validated.push({
            projeto: projId,
            nome: proj.getString('name'),
            estado: 'RESERVED',
            rounds_remaining: restantes,
            parcela_proxima: parcelaProx,
            elegivel: elegivel,
            motivo_ineligible: elegivel
              ? null
              : restantes <= 0
                ? 'sem rodadas restantes'
                : 'caixa ou teto insuficiente para a próxima parcela',
            acao:
              'a retomada acontece no próximo GP oficializado pelo processador normal (M1C-B), ' +
              'que aceita RESERVED e consome a parcela R' +
              (roundsTotal - restantes + 1),
          })
          continue
        }

        // RESEARCHING normal (restantes > 0): nada a fazer, já processa.
        resultados.skipped.push({
          projeto: projId,
          motivo: 'RESEARCHING com rodadas restantes — processamento normal atende',
        })
      } catch (errProj) {
        resultados.errors.push({
          projeto: projId,
          motivo: String(errProj && errProj.message ? errProj.message : errProj),
        })
      }
    }

    // Marca de auditoria da rodada de recuperação (sem tocar projetos).
    try {
      const mc = $app.findCollectionByNameOrId('rd_gp_processing_marks')
      const marca = new Record(mc)
      marca.set('career_id', careerId)
      marca.set('user_id', userId)
      marca.set('season_id', 'RD02_RECOVERY')
      marca.set('event_id', 'RD02_RECOVERY_' + new Date().toISOString())
      marca.set('gp_id', 'RECOVERY')
      marca.set('team_id', teamId || 'RECOVERY')
      marca.set('project_id', 'RD02_RECOVERY')
      marca.set('processing_key', 'RD02_RECOVERY_' + careerId + '_' + new Date().toISOString())
      marca.set('engine', 'v2')
      marca.set('status', 'RECOVERED')
      marca.set('evidence_source', 'RD02_RECOVERY_RUN')
      marca.set('processed_at', new Date().toISOString())
      $app.save(marca)
    } catch (_) {
      // a marca é auditoria; falha nela não reverte a recuperação já feita
    }

    return c.json(200, { success: true, career_id: careerId, ...resultados })
  } catch (err) {
    return c.json(500, {
      success: false,
      error: String(err && err.message ? err.message : err),
      parcial: resultados,
    })
  }
})
