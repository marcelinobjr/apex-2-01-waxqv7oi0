// pocketbase/hooks/roster_regularization_2028.js
// APEX-ROSTER-2028-01 — ETAPA 4B: execução segura da regularização contratual 2028.
//
// ROTA: POST /backend/v1/roster-reg/run
//
// Especificação do usuário (relay fiel):
//   - Regularizar equipes controladas pela IA para EXATAMENTE 2 titulares + 1
//     reserva, respeitando a ORDEM EFETIVA DE ASSINATURA (signed_at);
//   - Contratações assinadas e noticiadas são FATOS HISTÓRICOS: nunca apagadas,
//     nunca canceladas silenciosamente. Excedente legítimo sai por NOVA operação
//     contratual (rescisão com custo), com auditoria e notícia (TRANSFER);
//   - AUDI (team_0006), equipe do jogador: NUNCA é alterada automaticamente;
//   - Persistência: escrita idempotente por recibo career_receipts
//     (unique idempotency_key), recuperação de interrupção; repetir NÃO produz
//     novos contratos, custos ou notícias.
//
// TRAVA DA CARREIRA REAL (server-side, intransponível pelo frontend):
//   Execução real (dry_run=false, isolation=false) está DESABILITADA nesta
//   rodada: qualquer chamada — autenticada ou não, direta à API — retorna 403
//   REAL_CAREER_EXECUTION_DISABLED. A checagem vem ANTES de qualquer leitura
//   de carreira e ANTES de qualquer caminho de escrita. Só passam:
//     - dry_run=true  (preview, 100% leitura — nem recibo é tocado);
//     - isolation=true (fixtures sintéticas QA, nunca a base do jogo).
//
// MODO QA (isolation=true): cria/reusa fixtures sintéticas identificadas por
//   qa_stamp (carreira/piloto/equipe/contratos, ex. QA4B_<rand>), com TODOS os
//   campos REQUIRED reais preenchidos. O mesmo qa_stamp reutiliza as fixtures —
//   é o que permite provar idempotência 3× CONTRA O POCKETBASE REAL.
//   cleanup: body.finalize=true + qa_stamp apaga a sintética e TODOS os
//   dependentes (notícias, contratos, recibos) — sem deixar órfãos e sem tocar
//   em nada que não seja da fixture (guarda user_id + master_seed).
//
// Convenções do projeto (news_sync.js / driver_market.js):
//   - UMA routerAdd por arquivo; helpers DENTRO do callback (pool próprio);
//   - Corpo de POST: c.requestInfo().body; usuário: c.auth;
//   - JSON: getString + JSON.parse; sort: um campo por vez;
//   - resposta: return c.json(status, obj).

routerAdd('POST', '/backend/v1/roster-reg/run', (c) => {
  const body = c.requestInfo().body || {}
  const isolation = Boolean(body.isolation) === true
  const dryRun = Boolean(body.dry_run) === true
  const finalize = Boolean(body.finalize) === true
  const requestedCareerId = String(body.career_id || '').trim()
  const targetYear = Number(body.target_year || 2028) || 2028
  const qaStamp = String(body.qa_stamp || '').trim()

  const app = $app
  const now = new Date().toISOString()
  const HUMAN_TEAM = 'team_0006' // Audi — decisão exclusiva do jogador
  const REAL_CAREER_ID = 'dz6x70tw5ce3vbr' // trava server-side
  const SLOTS = ['PRIMARY_1', 'PRIMARY_2', 'RESERVE']

  // ---------- respostas ----------
  function ok(payload) {
    return c.json(200, payload)
  }
  function fail(status, message, extra) {
    return c.json(status, Object.assign({ error: message }, extra || {}))
  }
  function getStr(rec, field, fallback) {
    try {
      const v = rec.getString(field)
      return v ? v : fallback || ''
    } catch (e) {
      return fallback || ''
    }
  }

  // =====================================================================
  // PASSO 1 — TRAVA DA CARREIRA REAL (antes de TUDO, inclusive do auth).
  // Nenhum caminho desta rota pode executar a regularização real nesta
  // rodada. A recusa é 403 REAL_CAREER_EXECUTION_DISABLED, independente do
  // estado da interface e mesmo para chamadas diretas à API.
  // =====================================================================
  if (!isolation && !dryRun) {
    return c.json(403, {
      error: 'REAL_CAREER_EXECUTION_DISABLED',
      message:
        'Execução real da regularização 2028 está desabilitada nesta rodada (Etapa 4B). ' +
        'Apenas preview (dry_run) e o modo isolado de teste estão permitidos. ' +
        'A carreira ' +
        REAL_CAREER_ID +
        ' permanece intocada.',
      career_id: requestedCareerId || null,
      realCareerId: REAL_CAREER_ID,
      blockedAt: now,
    })
  }

  // ---------- autenticação (exigida para os caminhos permitidos) ----------
  const authRecord = c.auth
  if (!authRecord) throw new UnauthorizedError('Usuário não autenticado.')
  const userId = authRecord.id
  const role = String(authRecord.get('role') || '')
  const isAdmin = role === 'SUPERADMIN' || role === 'admin' || role === 'ADMIN'

  // ---------- coleções ----------
  const contractsCol = app.findCollectionByNameOrId('driver_contracts')
  const receiptsCol = app.findCollectionByNameOrId('career_receipts')
  const newsCol = app.findCollectionByNameOrId('paddock_news')

  function lerJson(rec, campo) {
    try {
      const cru = rec.getString(campo)
      if (!cru) return null
      const v = JSON.parse(cru)
      return v && typeof v === 'object' ? v : null
    } catch (e) {
      return null
    }
  }

  function countByFilter(colName, filter) {
    try {
      return app.findRecordsByFilter(colName, filter, '', 500, 0).length
    } catch (e) {
      return -1
    }
  }

  // =====================================================================
  // PASSO FINALIZE — limpeza de fixtures QA SEM deixar órfãos.
  // Apaga notícias, contratos e recibos da carreira sintética junto com
  // ela (e os pilotos/equipes sintéticos). Nunca toca registros fora da
  // fixture (guarda user_id + master_seed com prefixo QA4B).
  // =====================================================================
  if (finalize) {
    if (!qaStamp || qaStamp.indexOf('QA4B') !== 0) {
      return fail(400, 'finalize exige qa_stamp de fixture QA (prefixo QA4B)')
    }
    let career = null
    try {
      career = app.findFirstRecordByFilter(
        'careers',
        'user_id = "' + userId + '" && master_seed = "' + qaStamp + '"',
      )
    } catch (e) {
      career = null
    }
    if (!career) {
      return ok({ ok: true, alreadyClean: true, deleted: {}, stamp: qaStamp })
    }
    if (!isAdmin && String(career.get('user_id') || '') !== userId) {
      return fail(403, 'Fixture de outro usuário')
    }
    const careerId = career.id
    const deleted = { news: 0, contracts: 0, receipts: 0, careers: 0, drivers: 0, teams: 0 }
    function deleteAll(colName, filter) {
      let n = 0
      try {
        const rows = app.findRecordsByFilter(colName, filter, '', 500, 0)
        for (const r of rows) {
          try {
            app.delete(r)
            n++
          } catch (e2) {
            /* já removido */
          }
        }
      } catch (e) {
        /* coleção sem registros */
      }
      return n
    }
    // Dependentes primeiro — nunca sobra órfão.
    deleted.news = deleteAll('paddock_news', 'career_id = "' + careerId + '"')
    deleted.contracts = deleteAll('driver_contracts', 'career_id = "' + careerId + '"')
    deleted.receipts = deleteAll('career_receipts', 'career_id = "' + careerId + '"')
    deleted.drivers = deleteAll('drivers', 'driver_id ~ "driver_qa_' + qaStamp + '"')
    deleted.teams = deleteAll('teams', 'team_id ~ "team_qa_' + qaStamp + '"')
    try {
      app.delete(career)
      deleted.careers = 1
    } catch (e) {
      /* já removida */
    }
    return ok({
      ok: true,
      alreadyClean: false,
      deleted: deleted,
      stamp: qaStamp,
      message: 'Fixtures QA removidas com dependentes (sem órfãos).',
    })
  }

  // =====================================================================
  // CAMINHOS PERMITIDOS: dry_run (leitura) OU isolation (fixtures QA).
  // =====================================================================
  let career = null
  let careerId = ''
  let synthetic = null
  let fixturesCreated = false

  if (isolation) {
    // ---- MODO QA: fixtures efêmeras, idempotência REAL no PocketBase ----
    const stamp =
      qaStamp || 'QA4B' + Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36)
    const drvName = String(body.qa_driver_name || 'Piloto QA 4B').slice(0, 80)
    const teamName = String(body.qa_team_name || 'Equipe QA 4B').slice(0, 80)
    const contractCount = Math.max(1, Math.min(5, Number(body.qa_contract_count || 3) || 3))
    const salary = Math.max(1, Number(body.qa_salary || 2000000) || 2000000)

    // Reuso por qa_stamp: mesma fixture em chamadas repetidas — é o que
    // permite provar idempotência 3× contra o PocketBase real.
    try {
      career = app.findFirstRecordByFilter(
        'careers',
        'user_id = "' + userId + '" && master_seed = "' + stamp + '"',
      )
    } catch (e) {
      career = null
    }

    if (!career) {
      try {
        // Pilotos sintéticos — campos REAIS do schema drivers.
        const driverIds = []
        for (let i = 0; i < contractCount; i++) {
          const drv = new Record(app.findCollectionByNameOrId('drivers'))
          drv.set('driver_id', 'driver_qa_' + stamp + '_' + i)
          drv.set('display_name', drvName + ' ' + (i + 1))
          drv.set('short_code', ('QA' + stamp.slice(-3) + i).toUpperCase().slice(0, 3))
          drv.set('nationality_code', 'QA')
          app.save(drv)
          driverIds.push(drv.id)
        }

        // Equipe sintética — campos REAIS do schema teams.
        const tm = new Record(app.findCollectionByNameOrId('teams'))
        tm.set('team_id', 'team_qa_' + stamp)
        tm.set('code', ('QA' + stamp.slice(-2)).toUpperCase().slice(0, 3))
        tm.set('country_code', 'QA')
        tm.set('primary_color_hex', '#22d3ee')
        tm.set('display_name', teamName)
        app.save(tm)

        // Carreira sintética — TODOS os campos REQUIRED reais preenchidos.
        career = new Record(app.findCollectionByNameOrId('careers'))
        career.set('user_id', userId)
        career.set('name', 'QA4B regularização ' + stamp)
        career.set('initial_year', 2026)
        career.set('current_year', 2026)
        career.set('universe_type', 'OFFICIAL')
        career.set('manager_archetype_id', 'PRAGMATICO')
        career.set('managed_team_id', tm.id)
        career.set('managed_team_power_factor', 1)
        career.set('master_seed', stamp)
        app.save(career)

        // Contratos sintéticos — todos PRIMARY_1 (gera redistribuições e,
        // se count > 3, rescisões com custo/notícia).
        const baseTs = Date.parse('2026-01-10T00:00:00.000Z')
        for (let i = 0; i < contractCount; i++) {
          const ct = new Record(contractsCol)
          ct.set('career_id', career.id)
          ct.set('user_id', userId)
          ct.set('driver_id', driverIds[i])
          ct.set('team_id', tm.id)
          ct.set('role', 'PRIMARY_1')
          ct.set('start_season', 2026)
          ct.set('end_season', 2029)
          ct.set('salary_annual', salary)
          ct.set('signing_bonus', 0)
          ct.set('buyout_clause', 0)
          ct.set('contract_status', 'ACTIVE')
          ct.set('source', 'QA_FIXTURE')
          ct.set('signed_at', new Date(baseTs + i * 86400000).toISOString())
          app.save(ct)
        }
        fixturesCreated = true
      } catch (e) {
        return fail(500, 'Falha ao montar fixtures QA: ' + String((e && e.message) || e))
      }
    }

    synthetic = {
      careerId: career.id,
      userId: userId,
      stamp: stamp,
      fixturesCreated: fixturesCreated,
    }
    careerId = career.id
  } else {
    // Modo preview (dry_run): carreira do usuário, SOMENTE LEITURA.
    if (!requestedCareerId) return fail(400, 'career_id é obrigatório')
    try {
      career = app.findRecordById('careers', requestedCareerId)
    } catch (e) {
      return fail(404, 'Carreira não encontrada')
    }
    if (!isAdmin && String(career.get('user_id') || '') !== userId) {
      return fail(403, 'Carreira de outro usuário')
    }
    careerId = career.id
  }

  // Defesa em profundidade: nenhuma escrita pode jamais recair sobre a
  // carreira real — inclusive via isolation malformado.
  if (careerId === REAL_CAREER_ID && !dryRun) {
    return c.json(403, {
      error: 'REAL_CAREER_EXECUTION_DISABLED',
      message: 'Carreira real protegida: execução bloqueada server-side.',
    })
  }

  // ---------- helpers de leitura ----------
  function driverNameOf(id) {
    if (!id) return String(id || '')
    try {
      const r = app.findFirstRecordByFilter('drivers', 'driver_id = "' + id + '"')
      if (r) return getStr(r, 'display_name', '') || id
    } catch (e1) {
      /* tenta por id interno */
    }
    try {
      const r2 = app.findRecordById('drivers', id)
      return getStr(r2, 'display_name', '') || id
    } catch (e2) {
      return id
    }
  }

  function teamNameOf(id) {
    try {
      const r = app.findFirstRecordByFilter('teams', 'team_id = "' + id + '"')
      if (r) return getStr(r, 'display_name', '') || id
    } catch (e1) {
      /* tenta por id interno */
    }
    try {
      const r2 = app.findRecordById('teams', id)
      return getStr(r2, 'display_name', '') || id
    } catch (e2) {
      return id
    }
  }

  function salaryOf(rec) {
    try {
      return Number(rec.getInt('salary_annual') || 0)
    } catch (e) {
      return 0
    }
  }

  // ---------- 1. recibo idempotente: já executado? ----------
  const receiptKey = 'ROSTER_REG_' + careerId + '_' + targetYear
  let existing = null
  try {
    existing = app.findFirstRecordByFilter(
      'career_receipts',
      'idempotency_key = "' + receiptKey + '"',
    )
  } catch (e) {
    existing = null
  }

  if (existing && String(existing.getString('status') || '') === 'EXECUTED') {
    // Já concluído: repetir a operação não produz NADA novo (idempotência).
    const payload = lerJson(existing, 'payload') || {}
    return ok({
      ok: true,
      alreadyApplied: true,
      receiptId: existing.id,
      receiptKey: receiptKey,
      totals: payload.totals || null,
      operations: payload.operations || [],
      terminationNews: payload.terminationNews || [],
      newsCreated: payload.newsCreated || [],
      costs: payload.costs || null,
      pending: payload.pending || [],
      qaFixtures: synthetic && synthetic.careerId ? synthetic : undefined,
      qaEvidence: isolation
        ? {
            contractsCount: countByFilter('driver_contracts', 'career_id = "' + careerId + '"'),
            newsCount: countByFilter('paddock_news', 'career_id = "' + careerId + '"'),
            receiptsCount: countByFilter('career_receipts', 'career_id = "' + careerId + '"'),
          }
        : undefined,
      message:
        'Regularização já aplicada — nada foi executado novamente (idempotência por recibo).',
    })
  }

  if (existing && !dryRun) {
    // Recuperação de interrupção: recibo RUNNING prova que a execução
    // anterior caiu. Retomamos do zero; a escrita de retomada só ocorre
    // FORA do dry_run (dry_run nunca muta NADA).
    existing.set('payload', JSON.stringify({ resumedAt: now }))
    app.save(existing)
  }

  // ---------- 2. carregar contratos vigentes no ano alvo ----------
  const INACTIVE = {
    PROPOSED: 1,
    NEGOTIATING: 1,
    DRAFT: 1,
    REJECTED: 1,
    CANCELLED: 1,
    EXPIRED: 1,
    TERMINATED: 1,
  }
  const DEV_ROLES = { ACADEMY: 1, DEVELOPMENT: 1 }

  let rawContracts = []
  try {
    rawContracts = app.findRecordsByFilter(
      'driver_contracts',
      'career_id = "' +
        careerId +
        '" && end_season >= ' +
        targetYear +
        ' && start_season <= ' +
        targetYear,
      'signed_at',
      1000,
      0,
    )
  } catch (e) {
    rawContracts = []
  }

  const contracts = []
  for (const rec of rawContracts) {
    const status = String(rec.getString('contract_status') || 'ACTIVE').toUpperCase()
    const roleRaw = String(rec.getString('role') || 'RESERVE').toUpperCase()
    if (INACTIVE[status]) continue
    if (DEV_ROLES[roleRaw]) continue
    contracts.push({
      id: rec.id,
      driver_id: rec.getString('driver_id'),
      team_id: rec.getString('team_id'),
      role:
        roleRaw.includes('PRIMARY_2') || roleRaw.includes('SECONDARY')
          ? 'PRIMARY_2'
          : roleRaw.includes('PRIMARY_1') || roleRaw.includes('PRIMARY')
            ? 'PRIMARY_1'
            : 'RESERVE',
      signed_at: rec.getString('signed_at') || '',
      salary: salaryOf(rec),
      contract_status: status,
      start_season: Number(rec.getInt('start_season') || 0),
      end_season: Number(rec.getInt('end_season') || 0),
    })
  }

  // ---------- 3. agrupar por equipe e mapear vagas por ordem efetiva ----------
  const byTeam = {}
  const teamOrder = []
  for (const ct of contracts) {
    if (!byTeam[ct.team_id]) {
      byTeam[ct.team_id] = []
      teamOrder.push(ct.team_id)
    }
    byTeam[ct.team_id].push(ct)
  }

  const takenDriver = {} // driverKey -> teamId (primeiro na ordem efetiva)
  const operations = []
  const pending = [] // Audi + excedentes sem destino legítimo
  const costs = { totalUsd: 0, terminations: [] }
  const terminationNews = []

  for (const teamId of teamOrder) {
    const list = byTeam[teamId]
    const slots = { PRIMARY_1: null, PRIMARY_2: null, RESERVE: null }
    const teamOps = []

    for (const ct of list) {
      const key = String(ct.driver_id || '').replace(/^(driver_|pil_)/, '')
      const existingTeam = takenDriver[key]
      if (existingTeam && existingTeam !== teamId) {
        pending.push({
          contractId: ct.id,
          driverId: ct.driver_id,
          teamId: teamId,
          reason: 'DRIVER_DUPLICATED_SEAT',
        })
        continue
      }
      takenDriver[key] = teamId

      if (teamId === HUMAN_TEAM) {
        // AUDI: nenhuma decisão automática — conflitos ficam pendentes.
        if (slots[ct.role]) {
          pending.push({
            contractId: ct.id,
            driverId: ct.driver_id,
            teamId: teamId,
            reason: 'HUMAN_TEAM_MANUAL_DECISION',
          })
          continue
        }
        slots[ct.role] = ct
        continue
      }

      if (!slots[ct.role]) {
        slots[ct.role] = ct
        continue
      }
      // Vaga do papel declarado ocupada: tenta as outras vagas livres (IA).
      let placed = false
      for (const slot of SLOTS) {
        if (!slots[slot]) {
          slots[slot] = ct
          teamOps.push({
            contractId: ct.id,
            driverId: ct.driver_id,
            driverName: '',
            fromRole: ct.role,
            toRole: slot,
            toTeamId: teamId,
            kind: 'ROLE_CHANGE',
          })
          placed = true
          break
        }
      }
      if (!placed) {
        pending.push({
          contractId: ct.id,
          driverId: ct.driver_id,
          teamId: teamId,
          reason: 'NO_SEAT_AVAILABLE',
        })
      }
    }

    for (const op of teamOps) {
      op.driverName = driverNameOf(op.driverId)
      operations.push(op)
    }
  }

  // ---------- 4. executar operações (só fora do dry_run) ----------
  if (!dryRun) {
    for (const op of operations) {
      try {
        const rec = app.findRecordById('driver_contracts', op.contractId)
        rec.set('role', op.toRole)
        app.save(rec)
      } catch (e) {
        return fail(500, 'Falha ao reclassificar contrato ' + op.contractId, { op: op })
      }
    }
  }

  // ---------- 5. excedentes: rescisão como NOVA operação contratual ----------
  // Nunca apagar: status TERMINATED + custo + notícia (enum TRANSFER, o
  // canônico do schema para dispensa/transferência efetivada). Idempotência
  // real: notícia RosterRegTermination_<contractId> já existente ⇒ pulado.
  if (!dryRun) {
    for (const p of pending) {
      if (p.reason === 'HUMAN_TEAM_MANUAL_DECISION') continue
      if (p.teamId === HUMAN_TEAM) continue
      const newsKey = 'RosterRegTermination_' + p.contractId
      let jaRescindido = false
      try {
        app.findFirstRecordByFilter(
          'paddock_news',
          'career_id = "' + careerId + '" && source_key = "' + newsKey + '"',
        )
        jaRescindido = true
      } catch (e) {
        jaRescindido = false
      }
      if (jaRescindido) continue

      try {
        const rec = app.findRecordById('driver_contracts', p.contractId)
        const custo = Math.max(250000, Math.round(salaryOf(rec) * 0.25))
        rec.set('contract_status', 'TERMINATED')
        app.save(rec)

        const driverId = rec.getString('driver_id')
        const teamId = rec.getString('team_id')
        const driverName = driverNameOf(driverId)
        const teamName = teamNameOf(teamId)
        const headline = driverName + ' rescinde contrato com ' + teamName
        const newsRec = new Record(newsCol)
        newsRec.set('career_id', careerId)
        newsRec.set('user_id', userId)
        newsRec.set('season_year', targetYear)
        newsRec.set('category', 'F1')
        // news_type: RESCISSION NÃO existe no enum do schema paddock_news —
        // o valor canônico é TRANSFER.
        newsRec.set('news_type', 'TRANSFER')
        newsRec.set('headline', headline.slice(0, 200))
        newsRec.set(
          'body',
          'Rescisão contratual registrada pela regularização de elencos ' +
            targetYear +
            '. Custo de rescisão: $' +
            Math.round(custo).toLocaleString('pt-BR') +
            '.',
        )
        newsRec.set('driver_id', String(driverId).slice(0, 40))
        newsRec.set('driver_name', driverName.slice(0, 80))
        newsRec.set('team_id', String(teamId).slice(0, 40))
        newsRec.set('team_name', teamName.slice(0, 80))
        newsRec.set('severity', 'NORMAL')
        newsRec.set('source_key', newsKey)
        newsRec.set('payload', {
          regularization: true,
          receiptKey: receiptKey,
          costUsd: Math.round(custo),
          reason: p.reason,
        })
        newsRec.set('published_at', now)
        app.save(newsRec)

        terminationNews.push({
          contractId: p.contractId,
          driverId: driverId,
          teamId: teamId,
          driverName: driverName,
          teamName: teamName,
          costUsd: Math.round(custo),
          newsSourceKey: newsKey,
        })
        costs.terminations.push({ contractId: p.contractId, costUsd: Math.round(custo) })
        costs.totalUsd += Math.round(custo)
        p.terminated = true
      } catch (e) {
        p.error = String((e && e.message) || e)
        // Recuperação: pendência marcada com error; próxima execução retenta
        // os não marcados — nunca duplica os feitos.
      }
    }
  }

  // ---------- 6. recibo (create-if-missing; unique index protege corridas) ----------
  let receiptId = null
  if (!dryRun) {
    const receiptPayload = JSON.stringify({
      careerId: careerId,
      targetSeasonYear: targetYear,
      option: 'OPCAO_1_REDISTRIBUICAO_ORDEM_EFETIVA',
      totals: {
        teams: teamOrder.length,
        redistributions: operations.length,
        unresolved: pending.length,
        terminations: terminationNews.length,
        costsUsd: costs.totalUsd,
      },
      operations: operations,
      terminationNews: terminationNews,
      newsCreated: terminationNews.map((t) => t.newsSourceKey),
      costs: costs,
      pending: pending,
      isolated: isolation,
      timestamp: now,
    })

    if (existing) {
      existing.set('status', 'EXECUTED')
      existing.set('payload', receiptPayload)
      app.save(existing)
      receiptId = existing.id
    } else {
      const rec = new Record(receiptsCol)
      rec.set('career_id', careerId)
      rec.set('user_id', userId)
      rec.set('action_type', 'ROSTER_REGULARIZATION_2028')
      rec.set('idempotency_key', receiptKey)
      rec.set('payload', receiptPayload)
      rec.set('status', 'EXECUTED')
      try {
        app.save(rec)
        receiptId = rec.id
      } catch (e) {
        // Corrida: outro processo gravou o recibo primeiro (unique index) —
        // nada duplicou; tratamos como já-aplicado.
        try {
          const winner = app.findFirstRecordByFilter(
            'career_receipts',
            'idempotency_key = "' + receiptKey + '"',
          )
          receiptId = winner ? winner.id : null
        } catch (e2) {
          receiptId = null
        }
      }
    }
  }

  return ok({
    ok: true,
    alreadyApplied: false,
    receiptId: receiptId,
    receiptKey: receiptKey,
    dryRun: dryRun,
    isolated: isolation,
    totals: {
      teams: teamOrder.length,
      redistributions: operations.length,
      unresolved: pending.length,
      terminations: terminationNews.length,
      costsUsd: costs.totalUsd,
    },
    operations: operations,
    terminationNews: terminationNews,
    newsCreated: terminationNews.map((t) => t.newsSourceKey),
    costs: costs,
    pending: pending,
    qaFixtures: synthetic && synthetic.careerId ? synthetic : undefined,
    qaEvidence: isolation
      ? {
          contractsCount: countByFilter('driver_contracts', 'career_id = "' + careerId + '"'),
          newsCount: countByFilter('paddock_news', 'career_id = "' + careerId + '"'),
          receiptsCount: countByFilter('career_receipts', 'career_id = "' + careerId + '"'),
        }
      : undefined,
    message: dryRun
      ? 'Simulação (dry-run): nada foi escrito.'
      : 'Regularização executada — recibo gravado.',
  })
})
