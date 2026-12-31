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
    // A carreira ativa do jogador é recuperada só com AUTORIZAÇÃO EXPRESSA do
    // proprietário: RD02_FORCE_ACTIVE=true E a citação literal da autorização
    // (chave de força homologada em RD-02 v0.0.1033) no corpo — registrada na
    // marca de auditoria.
    const autorizacaoExpressa = String(body.autorizacao_expressa || '')
    if (
      !ehFixture &&
      (String(body.RD02_FORCE_ACTIVE || '') !== 'true' ||
        autorizacaoExpressa.indexOf('procedimento homologado no RD-02') < 0)
    ) {
      return c.json(409, {
        error: 'RD02_NAO_FIXTURE',
        message:
          'A recuperação nesta rodada só executa em carreira de QA (rules_frozen.qa_dev_env=true). ' +
          'A carreira ativa do jogador exige RD02_FORCE_ACTIVE=true e a autorização expressa ' +
          'literal do proprietário (autorizacao_expressa) no corpo da chamada.',
      })
    }

    const userId = carreira.getString('user_id')
    const teamId = carreira.getString('managed_team_id') || ''

    // Auditoria: a autorização expressa (quando carreira real) fica registrada
    // na marca de recuperação da rodada.
    const citacaoAutorizacao = ehFixture ? '' : autorizacaoExpressa

    // SNAPSHOT DE AUDITÓRIA (reutiliza qa_selftest_runs — nenhuma coleção nova):
    // estado completo dos dados afetados da carreira, consultável depois para a
    // tabela antes/depois. body.phase ('BEFORE'|'AFTER') rotula o momento.
    const fase = String(body.phase || 'BEFORE').toUpperCase() === 'AFTER' ? 'AFTER' : 'BEFORE'
    const soSnapshot = body.snapshot_only === true

    // Filtros por campo de RELAÇÃO não casam nesta instância (medido na suíte
    // RD02): lê tudo e compara career_id EM CÓDIGO.
    const lerDaCarreira = function (colecao, limite) {
      const saida = []
      let regs = []
      try {
        regs = $app.findRecordsByFilter(colecao, 'id != ""', 'created', limite || 3000, 0)
      } catch (_) {
        return saida
      }
      for (let i = 0; i < regs.length; i++) {
        try {
          if (String(regs[i].getString('career_id') || '') === careerId) saida.push(regs[i])
        } catch (_) {}
      }
      return saida
    }

    function montarSnapshot() {
      const st = lerDaCarreira('career_state', 5)
      const financa = st.length
        ? {
            cash_balance: Number(st[0].get('cash_balance') || 0),
            reserved_cash: Number(st[0].get('reserved_cash') || 0),
            cost_cap_budget: Number(st[0].get('cost_cap_budget') || 0),
            cost_cap_spent: Number(st[0].get('cost_cap_spent') || 0),
            reserved_cost_cap: Number(st[0].get('reserved_cost_cap') || 0),
          }
        : null
      const projetosSnap = lerDaCarreira('rd_projects', 500).map(function (p) {
        return {
          id: p.id,
          name: p.getString('name'),
          engine: p.getString('rd_engine'),
          status: p.getString('status_canonical'),
          status_ui: p.getString('status'),
          duration_rounds: Number(p.get('duration_rounds') || 0),
          rounds_remaining: Number(p.get('rounds_remaining') || 0),
          progress_pct: Number(p.get('progress_pct') || 0),
          cost: Number(p.get('cost') || 0),
          spent_cash: Number(p.get('spent_cash') || 0),
          target_component: (() => {
            try {
              return String(p.getString('target_component') || p.getString('component_type') || '')
            } catch (_) {
              return ''
            }
          })(),
        }
      })
      const specsSnap = lerDaCarreira('component_specifications', 500).map(function (s) {
        return {
          id: s.id,
          specification_id: s.getString('specification_id'),
          component_type: s.getString('component_type'),
          version_number: Number(s.get('version_number') || 0),
          release_state: s.getString('release_state'),
          origin_project_id: (() => {
            try {
              return String(s.getString('origin_project_id') || '')
            } catch (_) {
              return ''
            }
          })(),
        }
      })
      const compsSnap = lerDaCarreira('car_components', 500).map(function (cc) {
        return {
          id: cc.id,
          team_id: cc.getString('team_id'),
          car_index: Number(cc.get('car_index') || 0),
          component_type: cc.getString('component_type'),
          component_name: cc.getString('component_name'),
          condition_pct: Number(cc.get('condition_pct') || 0),
          level: Number(cc.get('level') || 0),
          specification_id: (() => {
            try {
              return String(cc.getString('specification_id') || '')
            } catch (_) {
              return ''
            }
          })(),
        }
      })
      return {
        career_id: careerId,
        phase: fase,
        autorizacao_expressa: citacaoAutorizacao,
        finance: financa,
        projects: projetosSnap,
        specifications: specsSnap,
        components: compsSnap,
        generated_at: new Date().toISOString(),
      }
    }

    let snapshotId = null
    try {
      const snap = montarSnapshot()
      const qcol = $app.findCollectionByNameOrId('qa_selftest_runs')
      const qrec = new Record(qcol)
      qrec.set('suite', 'RD02-RECOVERY-SNAPSHOT')
      qrec.set('status', fase)
      qrec.set('passed_count', 0)
      qrec.set('executed_count', 0)
      qrec.set('detail', snap)
      $app.save(qrec)
      snapshotId = qrec.id
    } catch (errSnap) {
      // Sem snapshot não há recuperação: aborta ANTES de mutar qualquer dado.
      return c.json(500, {
        success: false,
        error:
          'snapshot de auditoria falhou — recuperação abortada sem mutar dados: ' + String(errSnap),
      })
    }

    if (soSnapshot) {
      return c.json(200, { success: true, career_id: careerId, snapshot_id: snapshotId })
    }
    // PROJETOS da carreira (a variável que o laço abaixo consome). Lê tudo e
    // filtra por career_id EM CÓDIGO — filtro por relação não casa nesta
    // instância (medido na suíte RD02).
    const projetos = lerDaCarreira('rd_projects', 500)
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
        // ESTACIONADO (mesma incoerência, dois rótulos): o estado congelado da
        // carreira ativa gravou os T2 com status_canonical RESERVED (não
        // RESEARCHING) — mesma assinatura: 0 rodadas restantes, progresso
        // parcial, projeto não concluído. Ambos os rótulos são recuperáveis.
        const estacionado =
          (statusCanon === 'RESEARCHING' || statusCanon === 'RESERVED') &&
          roundsTotal > 0 &&
          restantes <= 0 &&
          progresso > 0 &&
          progresso < 100

        if (estacionado) {
          // Parcelas efetivamente pagas. Fonte primária: spent_cash ÷ parcela
          // base. Na carreira atingida o congelamento zerou spent_cash mas
          // preservou progress_pct — o progresso real é a evidência de quantas
          // parcelas foram consumidas (nunca avança: pega o MENOR? não — pega
          // o MÁXIMO das duas fontes, pois progresso>0 prova consumo; zero
          // spent_cash com progresso 50% é o bug, não o estado verdadeiro).
          const base = Math.floor(custo / roundsTotal)
          const parcelaBase = base > 0 ? base : custo
          const parcelasPagasPorCaixa = custo > 0 ? Math.round(pago / (custo / roundsTotal)) : 0
          const parcelasPagasPorProgresso = Math.round((progresso / 100) * roundsTotal)
          const parcelasPagas = Math.max(parcelasPagasPorCaixa, parcelasPagasPorProgresso)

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
            if (st2 !== 'RESEARCHING' && st2 !== 'RESERVED') {
              throw new BadRequestError('estado mudou durante a recuperação: ' + st2)
            }
            p.set('rounds_remaining', restantesRecalculado)
            p.set('progress_pct', progressoReal)
            // DESBLOQUEIO de estado (nunca progresso): RESERVED estacionado
            // volta a RESEARCHING para o processador normal (M1C-B) retomar.
            if (st2 === 'RESERVED') {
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

          // Um projeto ativo por família (RD-OS-01): se outro projeto V2 da
          // mesma família de componente já está RESEARCHING/DESIGNED/MANUFACTURING
          // (ex.: os T2 recuperados), este T1 fica com o motivo registrado.
          const familia = (() => {
            try {
              return String(
                proj.getString('target_component') || proj.getString('component_type') || '',
              )
            } catch (_) {
              return ''
            }
          })()
          let familiaOcupada = null
          if (familia) {
            for (let j = 0; j < projetos.length; j++) {
              if (j === i) continue
              const outro = projetos[j]
              try {
                if (String(outro.getString('rd_engine') || '') !== 'v2') continue
                const stOutro = String(outro.getString('status_canonical') || '')
                if (
                  stOutro !== 'RESEARCHING' &&
                  stOutro !== 'DESIGNED' &&
                  stOutro !== 'MANUFACTURING'
                )
                  continue
                const famOutro = (() => {
                  try {
                    return String(
                      outro.getString('target_component') ||
                        outro.getString('component_type') ||
                        '',
                    )
                  } catch (_) {
                    return ''
                  }
                })()
                if (famOutro === familia && String(outro.id) !== projId) {
                  familiaOcupada = String(outro.id)
                  break
                }
              } catch (_) {}
            }
          }

          const parcelaProx = (() => {
            const base = Math.floor(custo / Math.max(1, roundsTotal))
            return roundsTotal > 0 && restantes === roundsTotal
              ? custo - base * (roundsTotal - 1)
              : base
          })()
          const elegivel =
            restantes > 0 &&
            !familiaOcupada &&
            caixa - resCaixa >= parcelaProx &&
            capBudget - (capSpent + resCap) >= parcelaProx

          resultados.validated.push({
            projeto: projId,
            nome: proj.getString('name'),
            familia: familia,
            estado: 'RESERVED',
            rounds_remaining: restantes,
            parcela_proxima: parcelaProx,
            elegivel: elegivel,
            motivo_ineligible: elegivel
              ? null
              : familiaOcupada
                ? 'família ' +
                  familia +
                  ' já tem projeto ativo (' +
                  familiaOcupada +
                  ') — RD-OS-01 um ativo por família'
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
      if (citacaoAutorizacao) {
        marca.set('official_closed_at', citacaoAutorizacao)
      }
      $app.save(marca)
    } catch (_) {
      // a marca é auditoria; falha nela não reverte a recuperação já feita
    }

    return c.json(200, {
      success: true,
      career_id: careerId,
      phase: fase,
      snapshot_id: snapshotId,
      snapshot_id_pre: body.snapshot_id_pre ? String(body.snapshot_id_pre) : null,
      ...resultados,
    })
  } catch (err) {
    return c.json(500, {
      success: false,
      error: String(err && err.message ? err.message : err),
      parcial: resultados,
    })
  }
})
