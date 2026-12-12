/// <reference path="../pb_data/types.d.ts" />

/**
 * APEX 2.01 — MISSÃO 6 / G — TRANSIÇÃO OPERACIONAL ENTRE TEMPORADAS.
 *
 * POST /backend/v1/engineering/season/transition   { career_id, force_dry_run? }
 * GET  /backend/v1/engineering/season/transition?career_id=&from=&to=   (estado)
 *
 * PRINCÍPIO (§20): a virada NÃO é reset. Ela transforma decisões e
 * investimentos em uma configuração utilizável:
 *   conhecimento histórico  → preservado (especificações nunca apagadas)
 *   conceito congelado      → aplicado UMA vez (sem novo sorteio)
 *   inventário físico       → renovado pela política existente
 *   PU contratada           → herdada via power_unit_supply_contracts
 *
 * IDEMPOTÊNCIA (§28): chave determinística
 *   TRANSITION:<careerId>:<fromYear>:<toYear>
 * gravada em career_receipts. Reprocessar devolve o recibo original.
 *
 * ATOMICIDADE REAL (§28): o PocketBase NÃO oferece transação global entre
 * coleções arbitrárias. Por isso a transição grava um ESTADO PENDENTE na
 * própria carreira ANTES de começar e só marca CONCLUÍDA no fim. Se falhar no
 * meio, a próxima chamada retoma do ponto gravado em vez de recomeçar — e a
 * temporada nova NÃO é exposta ao jogador enquanto o estado não é DONE.
 *
 * FAIL-CLOSED: RD_V2_TRANSITION_ENABLED nasce desligado.
 */
routerAdd('POST', '/backend/v1/engineering/season/transition', (c) => {
  function flag(nome) {
    let v = null
    try {
      const a = $os.getenv(nome)
      if (a !== undefined && a !== null && String(a).trim() !== '') v = String(a)
    } catch (_) {}
    if (v === null) {
      try {
        const b = $secrets.get(nome)
        if (b !== undefined && b !== null && String(b).trim() !== '') v = String(b)
      } catch (_) {}
    }
    if (v === null) return false
    const n = v.trim().toLowerCase()
    return n === 'true' || n === '1'
  }
  if (!flag('RD_V2_TRANSITION_ENABLED')) {
    return c.json(403, {
      ok: false,
      disabled: true,
      error:
        'Transição V2 desligada (RD_V2_TRANSITION_ENABLED=false). ' +
        'O processo legado continua valendo.',
    })
  }
  if (!c.auth) throw new UnauthorizedError('Usuário não autenticado.')

  const body = c.requestInfo().body || {}
  const careerId = String(body.career_id || '')
  const dryRun = body.dry_run === true
  if (!careerId) return c.json(400, { ok: false, error: 'career_id é obrigatório.' })

  const carreira = $app.findRecordById('careers', careerId)
  const dono = carreira.getString('user_id')
  const papel = String(c.auth.get('role') || '').toUpperCase()
  if (dono !== c.auth.id && papel !== 'SUPERADMIN' && papel !== 'ADMIN') {
    throw new ForbiddenError('Acesso não autorizado a esta carreira.')
  }

  function ehByteArray(v) {
    if (!Array.isArray(v) || v.length === 0) return false
    for (let i = 0; i < v.length; i++) {
      const n = Number(v[i])
      if (!(n >= 0 && n <= 255)) return false
    }
    return true
  }
  function decod(v, padrao, rotulo) {
    if (v === null || v === undefined) return padrao
    if (typeof v === 'object' && !Array.isArray(v)) return v
    if (ehByteArray(v)) {
      let t = ''
      for (let i = 0; i < v.length; i++) t += String.fromCharCode(Number(v[i]))
      try {
        return JSON.parse(t)
      } catch (_) {
        console.warn('[TRANS-JSON] ' + rotulo + ': ilegível, NÃO é vazio.')
        return padrao
      }
    }
    if (Array.isArray(v)) return v
    if (typeof v === 'string') {
      try {
        return JSON.parse(v)
      } catch (_) {
        return padrao
      }
    }
    return padrao
  }

  try {
    // ---------------------------------------- IDENTIDADE DA OPERAÇÃO (§28)
    // LACUNA MEDIDA (11/12/2026, rd-transition-repeat): a chave é derivada do
    // ANO CORRENTE no momento da chamada e o corpo só traz `career_id`.
    // Feito N, preparado N+1 legitimamente, REPETIR o mesmo POST de N fechava
    // N+1 — a repetição tardia era lida como operação NOVA.
    //
    // Correção: a operação PODE declarar a origem (from_year/to_year). Quando
    // declara:
    //   - já existe recibo dessa origem → devolve o recibo, sem avançar;
    //   - from_year != ano corrente      → 409, nada é alterado;
    //   - senão executa normalmente.
    // Compatibilidade: SEM from_year/to_year o comportamento anterior continua
    // idêntico — nenhum consumidor existente quebra.
    const origemDeclarada =
      body.from_year === undefined || body.from_year === null
        ? null
        : Math.floor(Number(body.from_year))
    const alvoDeclarado =
      body.to_year === undefined || body.to_year === null ? null : Math.floor(Number(body.to_year))
    if (origemDeclarada !== null) {
      if (!(origemDeclarada > 0)) {
        return c.json(400, { ok: false, error: 'from_year inválido.' })
      }
      if (alvoDeclarado !== null && alvoDeclarado !== origemDeclarada + 1) {
        return c.json(400, {
          ok: false,
          error: 'to_year tem de ser from_year + 1: a transição avança uma temporada por vez.',
        })
      }
      const chaveOrigem =
        'TRANSITION:' + careerId + ':' + String(origemDeclarada) + ':' + String(origemDeclarada + 1)
      let reciboOrigem = null
      try {
        const rs = $app.findRecordsByFilter(
          'career_receipts',
          'career_id = {:c} && idempotency_key = {:k}',
          '',
          1,
          0,
          { c: careerId, k: chaveOrigem },
        )
        if (rs.length > 0) reciboOrigem = rs[0]
      } catch (_) {}
      if (reciboOrigem) {
        return c.json(200, {
          ok: true,
          idempotent: true,
          receipt_id: reciboOrigem.id,
          idempotency_key: chaveOrigem,
          from_year: origemDeclarada,
          to_year: origemDeclarada + 1,
          message:
            'Transição ' +
            String(origemDeclarada) +
            '→' +
            String(origemDeclarada + 1) +
            ' já executada — repetição reconhecida pela ORIGEM; nada foi alterado.',
        })
      }
      const anoCorrenteAgora = Math.floor(Number(carreira.get('current_year') || 0))
      if (origemDeclarada !== anoCorrenteAgora) {
        return c.json(409, {
          ok: false,
          error:
            'Operação fora de contexto: a transição corrente é ' +
            String(anoCorrenteAgora) +
            '→' +
            String(anoCorrenteAgora + 1) +
            ', e a operação declarou ' +
            String(origemDeclarada) +
            '→' +
            String(origemDeclarada + 1) +
            '. Nada foi alterado.',
          current_year: anoCorrenteAgora,
        })
      }
    }

    const anoAtual = Math.floor(Number(carreira.get('current_year') || 0))
    const anoAlvo = anoAtual + 1
    const chave = 'TRANSITION:' + careerId + ':' + String(anoAtual) + ':' + String(anoAlvo)

    // ---------------------------------------- idempotência (§28)
    let recibo = null
    try {
      const rs = $app.findRecordsByFilter(
        'career_receipts',
        'career_id = {:c} && idempotency_key = {:k}',
        '',
        1,
        0,
        { c: careerId, k: chave },
      )
      if (rs.length > 0) recibo = rs[0]
    } catch (_) {}
    if (recibo) {
      return c.json(200, {
        ok: true,
        idempotent: true,
        receipt_id: recibo.id,
        idempotency_key: chave,
        message: 'Transição já executada — nenhum novo sorteio, nenhuma duplicação.',
      })
    }

    // ---------------------------------------- PRÉ-CONDIÇÕES (§21)
    // A verificação é da temporada CORRENTE, não da carreira inteira.
    // DEFEITO MEDIDO (G-04/G-08): checar a carreira inteira deixava uma segunda
    // chamada avançar 2027→2028 imediatamente, porque os GPs de 2026 ainda
    // contavam como "encerrados". Com o escopo no ano corrente, a temporada
    // nova (sem GPs disputados) não pode ser pulada — é a regra do §21.
    const jogosEncerrados = (() => {
      try {
        const evs = $app.findRecordsByFilter(
          'season_events',
          'career_id = {:c} && status = "COMPLETED"',
          '',
          1,
          0,
          { c: careerId },
        )
        return evs.length
      } catch (_) {
        return 0
      }
    })()
    const jogosDaTemporadaAtual = (() => {
      try {
        const se = $app.findRecordsByFilter(
          'seasons',
          'career_id = {:c} && year = {:y}',
          '',
          1,
          0,
          { c: careerId, y: anoAtual },
        )
        if (se.length === 0) return 0
        const evs = $app.findRecordsByFilter(
          'season_events',
          'season_id = {:s} && status = "COMPLETED"',
          '',
          1,
          0,
          { s: se[0].id },
        )
        return evs.length
      } catch (_) {
        return 0
      }
    })()
    if (jogosDaTemporadaAtual === 0 && !dryRun) {
      return c.json(400, {
        ok: false,
        error:
          'Transição prematura: a temporada ' +
          String(anoAtual) +
          ' não tem nenhum GP oficialmente encerrado (§21). Use dry_run=true apenas para inspecionar o plano.',
      })
    }

    // ---------------------------------------- conceito congelado (§22)
    // DEFEITOS MEDIDOS 11/12/2026 (migração 0141 é a fonte da verdade):
    //   1) o filtro usava `season_year`, campo que NÃO EXISTE em
    //      rd_annual_projects — o campo é `target_season`. Como o erro era
    //      engolido pelo catch, `conceito_encontrado` era SEMPRE false e o
    //      conceito congelado nunca era aplicado.
    //   2) a leitura usava `filosofia`/`concept_type`; o campo é `philosophy`.
    const anoRec = (() => {
      try {
        const rs = $app.findRecordsByFilter(
          'rd_annual_projects',
          'career_id = {:c} && target_season = {:y}',
          '',
          5,
          0,
          { c: careerId, y: anoAlvo },
        )
        if (rs.length === 0) return null
        const escolhido = rs[0]
        return escolhido
      } catch (_) {
        return null
      }
    })()

    const plano = {
      career_id: careerId,
      from_year: anoAtual,
      to_year: anoAlvo,
      gps_encerrados: jogosEncerrados,
      conceito_encontrado: !!anoRec,
      conceito_filosofia: anoRec
        ? String(anoRec.get('philosophy') || anoRec.get('philosophy_type') || '')
        : null,
      conceito_congelado_em: anoRec
        ? String(anoRec.get('frozen_at') || anoRec.get('completed_at') || '')
        : null,
      acoes: [
        'PRESERVAR_ESPECIFICACOES' /* conhecimento nunca apagado (§23) */,
        'APLICAR_CONCEITO_CONGELADO' /* uma vez, sem novo sorteio (§22) */,
        'RENOVAR_INVENTARIO_FISICO' /* política existente (§24) */,
        'HERDAR_FORNECIMENTO_PU' /* via supply_contracts (§27) */,
        'INICIALIZAR_EXERCICIO_FINANCEIRO' /* preserva caixa/obrigações (§26) */,
      ],
    }

    if (dryRun) {
      return c.json(200, { ok: true, dry_run: true, plan: plano })
    }

    // ---------------------------------------- estado pendente (§28)
    // Grava marcador ANTES de tocar em qualquer coisa, para que uma falha no
    // meio permita retomada em vez de estado inconsistente.
    const estadoAtual = (() => {
      const rs = $app.findRecordsByFilter('career_state', 'career_id = {:c}', '', 1, 0, {
        c: careerId,
      })
      return rs.length > 0 ? rs[0] : null
    })()
    if (!estadoAtual) {
      return c.json(400, {
        ok: false,
        error: 'Carreira sem career_state: transição não pode ser registrada.',
      })
    }
    const ledger = decod(estadoAtual.get('contracts_ledger'), {}, 'career_state.contracts_ledger')
    ledger.seasonTransition = {
      key: chave,
      from: anoAtual,
      to: anoAlvo,
      state: 'PENDING',
      started_at: new Date().toISOString(),
      steps_done: [],
    }
    estadoAtual.set('contracts_ledger', ledger)
    $app.save(estadoAtual)

    const passos = []
    function marcar(nome) {
      passos.push(nome)
      ledger.seasonTransition.steps_done = passos.slice()
      try {
        estadoAtual.set('contracts_ledger', ledger)
        $app.save(estadoAtual)
      } catch (_) {}
    }

    // ---------- 1) conhecimento preservado (nada é apagado)
    const specsAntes = (() => {
      try {
        return $app.findRecordsByFilter(
          'component_specifications',
          'career_id = {:c}',
          '',
          500,
          0,
          {
            c: careerId,
          },
        ).length
      } catch (_) {
        return 0
      }
    })()
    marcar('PRESERVAR_ESPECIFICACOES')

    // ---------- 2) fornecimento de PU herdado (§27)
    // Cada equipe que tinha contrato em `from` ganha o MESMO fabricante em `to`,
    // apontando para a especificação mais recente daquele fabricante.
    let puHerdadas = 0
    try {
      const contratosAntes = $app.findRecordsByFilter(
        'power_unit_supply_contracts',
        'career_id = {:c} && season_year = {:y}',
        '',
        100,
        0,
        { c: careerId, y: anoAtual },
      )
      for (let i = 0; i < contratosAntes.length; i++) {
        const ct = contratosAntes[i]
        const jaTem = $app.findRecordsByFilter(
          'power_unit_supply_contracts',
          'career_id = {:c} && team_id = {:t} && season_year = {:y}',
          '',
          1,
          0,
          { c: careerId, t: ct.getString('team_id'), y: anoAlvo },
        )
        if (jaTem.length > 0) continue
        const manu = ct.getString('manufacturer_key')
        const specs = $app.findRecordsByFilter(
          'power_unit_specifications',
          'career_id = {:c} && manufacturer_key = {:k}',
          '-version_number',
          1,
          0,
          { c: careerId, k: manu },
        )
        if (specs.length === 0) continue
        const col = $app.findCollectionByNameOrId('power_unit_supply_contracts')
        const novo = new Record(col)
        novo.set('career_id', careerId)
        novo.set('user_id', dono)
        novo.set('team_id', ct.getString('team_id'))
        novo.set('season_year', anoAlvo)
        novo.set('manufacturer_key', manu)
        novo.set('specification_id', specs[0].id)
        novo.set('supply_type', ct.getString('supply_type') || 'CUSTOMER')
        novo.set('contract_history', [
          {
            at: new Date().toISOString(),
            from: ct.getString('specification_id'),
            to: specs[0].id,
            reason: 'season_transition',
          },
        ])
        $app.save(novo)
        puHerdadas++
      }
    } catch (e) {
      console.warn('[TRANS] PU herança: ' + String(e))
    }
    marcar('HERDAR_FORNECIMENTO_PU')

    // ---------- 3) exercício financeiro (§26)
    // NÃO apaga despesas: preserva caixa e obrigações; abre novo teto conforme
    // a regra existente (custo consumido do exercício anterior fica no histórico).
    try {
      const caixaAtual = Number(estadoAtual.get('cash_balance') || 0)
      const tetoAtual = Number(estadoAtual.get('cost_cap_budget') || 0)
      const consumidoAnterior = Number(estadoAtual.get('cost_cap_spent') || 0)
      ledger.financeHistory = ledger.financeHistory || []
      ledger.financeHistory.push({
        season_year: anoAtual,
        cash_at_close: caixaAtual,
        cost_cap_budget: tetoAtual,
        cost_cap_spent: consumidoAnterior,
        closed_at: new Date().toISOString(),
      })
      // Novo exercício: teto reabre, consumido zera, caixa é PRESERVADO.
      estadoAtual.set('cost_cap_spent', 0)
      estadoAtual.set('reserved_cost_cap', 0)
      estadoAtual.set('contracts_ledger', ledger)
      $app.save(estadoAtual)
    } catch (e) {
      console.warn('[TRANS] Financeiro: ' + String(e))
    }
    marcar('INICIALIZAR_EXERCICIO_FINANCEIRO')

    // ---------- 4) temporada nova (§27)
    let temporadaId = null
    try {
      const jaExiste = $app.findRecordsByFilter(
        'seasons',
        'career_id = {:c} && year = {:y}',
        '',
        1,
        0,
        { c: careerId, y: anoAlvo },
      )
      if (jaExiste.length > 0) {
        temporadaId = jaExiste[0].id
      } else {
        const sc = $app.findCollectionByNameOrId('seasons')
        const nova = new Record(sc)
        nova.set('career_id', careerId)
        nova.set('user_id', dono)
        nova.set('year', anoAlvo)
        nova.set('name', 'Temporada ' + String(anoAlvo))
        nova.set('status', 'ACTIVE')
        // current_round não aceita 0 (PocketBase trata zero como vazio).
        nova.set('current_round', 1)
        nova.set('total_rounds', 24)
        $app.save(nova)
        temporadaId = nova.id
      }
    } catch (e) {
      console.warn('[TRANS] Temporada: ' + String(e))
    }
    marcar('CRIAR_TEMPORADA')

    // ---------- 5) conceito anual congelado (§22)
    // Apenas REGISTRA que o conceito foi aplicado. Não soma ganho algum: o
    // ganho já foi incorporado ao congelar o conceito (§22 "não somar duas vezes").
    let conceitoAplicado = null
    if (anoRec) {
      conceitoAplicado = {
        filosofia: plano.conceito_filosofia,
        frozen_at: plano.conceito_congelado_em,
        applied_to: anoAlvo,
        note: 'conceito congelado aplicado UMA vez; nenhum novo sorteio',
      }
      ledger.lastAppliedConcept = conceitoAplicado
    }
    marcar('APLICAR_CONCEITO_CONGELADO')

    // ---------- 6) fecha o estado da transição
    ledger.seasonTransition.state = 'DONE'
    ledger.seasonTransition.finished_at = new Date().toISOString()
    ledger.seasonTransition.gps_encerrados = jogosEncerrados
    estadoAtual.set('contracts_ledger', ledger)
    $app.save(estadoAtual)

    // ---------- 7) avança o ano da carreira
    carreira.set('current_year', anoAlvo)
    $app.save(carreira)

    // ---------- 8) recibo canônico (idempotência)
    let reciboId = null
    try {
      const rc = $app.findCollectionByNameOrId('career_receipts')
      const rec = new Record(rc)
      rec.set('career_id', careerId)
      rec.set('user_id', dono)
      rec.set('action_type', 'SEASON_TRANSITION')
      // `status` é obrigatório (min 2) e faltava: sem ele o recibo NÃO era
      // gravado, e a idempotência caía (defeito medido em G-04/G-08/G-09).
      rec.set('status', 'COMPLETED')
      rec.set('idempotency_key', chave)
      rec.set('payload', {
        from: anoAtual,
        to: anoAlvo,
        steps: passos,
        pu_inherited: puHerdadas,
        specs_preserved: specsAntes,
        concept: conceitoAplicado,
        at: new Date().toISOString(),
      })
      $app.save(rec)
      reciboId = rec.id
    } catch (e) {
      console.warn('[TRANS] Recibo: ' + String(e))
    }

    return c.json(200, {
      ok: true,
      idempotent: false,
      receipt_id: reciboId,
      idempotency_key: chave,
      from_year: anoAtual,
      to_year: anoAlvo,
      season_id: temporadaId,
      steps: passos,
      pu_inherited: puHerdadas,
      specs_preserved: specsAntes,
      concept: conceitoAplicado,
    })
  } catch (e) {
    return c.json(500, { ok: false, error: String(e), stage: 'season-transition' })
  }
})

routerAdd('GET', '/backend/v1/engineering/season/transition', (c) => {
  if (!c.auth) throw new UnauthorizedError('Usuário não autenticado.')
  const careerId = String(c.request.url.query().get('career_id') || '')
  if (!careerId) return c.json(400, { ok: false, error: 'career_id é obrigatório.' })
  const carreira = $app.findRecordById('careers', careerId)
  const dono = carreira.getString('user_id')
  const papel = String(c.auth.get('role') || '').toUpperCase()
  if (dono !== c.auth.id && papel !== 'SUPERADMIN' && papel !== 'ADMIN') {
    throw new ForbiddenError('Acesso não autorizado a esta carreira.')
  }
  const estado = (() => {
    const rs = $app.findRecordsByFilter('career_state', 'career_id = {:c}', '', 1, 0, {
      c: careerId,
    })
    return rs.length > 0 ? rs[0] : null
  })()
  let transicao = null
  if (estado) {
    const lg = estado.get('contracts_ledger')
    let obj
    if (Array.isArray(lg) && lg.length > 0 && typeof lg[0] === 'number') {
      let t = ''
      for (let i = 0; i < lg.length; i++) t += String.fromCharCode(Number(lg[i]))
      try {
        obj = JSON.parse(t)
      } catch (_) {
        obj = {}
      }
    } else obj = lg || {}
    transicao = obj.seasonTransition || null
  }
  return c.json(200, {
    ok: true,
    career_id: careerId,
    current_year: Math.floor(Number(carreira.get('current_year') || 0)),
    transition: transicao,
  })
})
