// pocketbase/hooks/rd_v2_annual_routes.js
// APEX 2.01 — RD-UI: ESCRITA do programa anual (annual/start, annual/abandon).
//
// REUTILIZA a infraestrutura homologada — não cria motor paralelo:
//   - reserva/consumo: mesmo padrão de career_state (reserved_cash /
//     reserved_cost_cap) usado por rd_tech_engine_routes.js e rd_finance_v2.js;
//   - capacidade: fábrica + estrutura industrial, a MESMA conta industrial;
//   - registro: coleção rd_annual_projects (migração 0141), único por
//     (career_id, team_id, target_season) — o índice único é a garantia final
//     contra dois programas ativos.
//
// O CLIENTE SÓ ENVIA `career_id` E `philosophy`. Custo, prazo, risco e
// requisitos são derivados aqui. Qualquer campo de valor enviado é RECUSADO
// com erro explícito (não ignorado em silêncio — silêncio faz o jogador achar
// que valeu).
//
// GATE: RD_V2_ANNUAL_ENABLED (nasce desligado, fail-closed).
//
// JSVM: helpers declarados DENTRO de cada callback.

// ============================================================================
// POST /backend/v1/rd/v2/annual/start
// ============================================================================
routerAdd('POST', '/backend/v1/rd/v2/annual/start', (c) => {
  const auth = c.auth
  if (!auth) throw new UnauthorizedError('Usuário não autenticado.')

  const flag = (nome) => {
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

  if (!flag('RD_V2_ANNUAL_ENABLED')) {
    throw new ForbiddenError(
      'O programa anual ainda não está ativo (RD_V2_ANNUAL_ENABLED=false). Nada foi gravado.',
    )
  }

  const body = c.requestInfo().body || {}
  const careerId = String(body.career_id || '')
  const filosofia = String(body.philosophy || '').toUpperCase()

  // valores do cliente NÃO são aceitos
  // valores do cliente NÃO são aceitos — em PT e EN, porque o cliente real
  // pode mandar qualquer um dos dois e ambos têm de ser recusados
  const proibidos = [
    'cost',
    'cust',
    'investment',
    'investimento',
    'invest',
    'duration',
    'duration_gps',
    'duracao',
    'risk',
    'risco',
    'seed',
    'authorized_investment',
    'consumed_investment',
  ]
  for (let i = 0; i < proibidos.length; i++) {
    if (body[proibidos[i]] !== undefined) {
      throw new BadRequestError(
        'Custo, prazo, risco e seed são definidos pelo servidor. Envie apenas career_id e philosophy.',
      )
    }
  }

  if (!careerId) throw new BadRequestError('career_id é obrigatório.')

  // Tabela das filosofias (CONFIG_VERSION 2) — declarada DENTRO do callback
  // porque a JSVM do PocketBase não compartilha função de topo com callbacks.
  const TABELA = {
    CONTINUIDADE: { investimento: 0, gps24: 0, min: 0, mode: 0, max: 0, risco: null },
    EVOLUCAO: {
      investimento: 6000000,
      gps24: 6,
      min: -1,
      mode: 1.5,
      max: 3,
      risco: { 1: 0.15, 2: 0.12, 3: 0.09, 4: 0.06, 5: 0.03 },
    },
    REFORMULACAO: {
      investimento: 12000000,
      gps24: 8,
      min: -4,
      mode: 3,
      max: 6,
      risco: { 1: 0.3, 2: 0.24, 3: 0.18, 4: 0.12, 5: 0.08 },
    },
    REVOLUCAO: {
      investimento: 20000000,
      gps24: 10,
      min: -8,
      mode: 7,
      max: 10,
      risco: { 1: 0.5, 2: 0.4, 3: 0.3, 4: 0.22, 5: 0.15 },
    },
  }
  const f = TABELA[filosofia]
  if (!f) {
    throw new BadRequestError(
      'Filosofia inválida (CONTINUIDADE / EVOLUCAO / REFORMULACAO / REVOLUCAO).',
    )
  }

  // ---------------- carreira e propriedade ----------------
  let carreira = null
  try {
    carreira = $app.findRecordById('careers', careerId)
  } catch (_) {
    throw new NotFoundError('Carreira não encontrada.')
  }
  const dono = carreira.getString('user_id')
  const papel = String(auth.get('role') || '').toUpperCase()
  if (dono !== auth.id && papel !== 'SUPERADMIN' && papel !== 'ADMIN') {
    throw new ForbiddenError('Acesso não autorizado a esta carreira.')
  }

  const teamId = carreira.getString('managed_team_id') || ''
  const seasonAtual = Math.floor(Number(carreira.get('current_year') || 0))
  const seasonAlvo = seasonAtual + 1
  if (!teamId || !seasonAtual) {
    throw new BadRequestError('Carreira sem equipe gerenciada ou temporada definida.')
  }

  // ---------------- GPs oficiais encerrados (sprint não conta) ----------------
  let totalGps = 0
  let gpsEncerrados = 0
  let seasonId = ''
  try {
    const seasonRecs = $app.findRecordsByFilter(
      'seasons',
      'career_id = {:c} && year = {:y}',
      '',
      1,
      0,
      { c: careerId, y: seasonAtual },
    )
    if (seasonRecs.length > 0) {
      seasonId = seasonRecs[0].id
      const eventos = $app.findRecordsByFilter('season_events', 'season_id = {:s}', '', 500, 0, {
        s: seasonId,
      })
      for (let i = 0; i < eventos.length; i++) {
        const ev = eventos[i]
        let formato = ''
        try {
          formato = String(ev.getString('weekend_format') || '').toUpperCase()
        } catch (_) {}
        if (formato === 'SPRINT') continue
        totalGps++
        let fechado = ''
        try {
          fechado = String(ev.getString('official_closed_at') || '')
        } catch (_) {}
        if (fechado) gpsEncerrados++
      }
    }
  } catch (_) {}

  if (totalGps === 0) {
    throw new BadRequestError('A temporada não tem calendário oficial definido. Nada foi gravado.')
  }

  const metade = Math.ceil(totalGps / 2)
  if (gpsEncerrados < metade) {
    throw new BadRequestError(
      'Programa anual liberado após o encerramento de metade dos GPs: ' +
        gpsEncerrados +
        ' de ' +
        metade +
        ' necessários.',
    )
  }

  // ---------------- compatibilidade regulamentar ----------------
  // Regulamento-alvo pela mesma cadência determinística dos ciclos (base 2026,
  // ciclo de 5, transição = grande mudança).
  const inicioCiclo = seasonAlvo - ((seasonAlvo - 2026) % 5)
  const transicao = inicioCiclo === seasonAlvo && seasonAlvo > 2026
  const codigoReg = 'R' + (inicioCiclo - 2000)
  if (transicao && filosofia === 'CONTINUIDADE') {
    throw new BadRequestError(
      'O regulamento ' +
        codigoReg +
        ' é uma grande mudança: exige conceito novo. Continuidade não é compatível.',
    )
  }

  // ---------------- prazo e janela ----------------
  const prazo = f.gps24 === 0 ? 0 : Math.ceil((f.gps24 * totalGps) / 24)
  const gpsRestantes = totalGps - gpsEncerrados
  if (prazo > 0 && prazo > gpsRestantes) {
    throw new BadRequestError(
      'Não há janela suficiente: a filosofia precisa de ' +
        prazo +
        ' GPs e restam ' +
        gpsRestantes +
        '. Nada foi gravado.',
    )
  }

  // ---------------- capacidade das instalações ----------------
  let somaNiveis = 0
  let contaNiveis = 0
  try {
    const facs = $app.findRecordsByFilter('facilities_state', 'career_id = {:c}', '', 100, 0, {
      c: careerId,
    })
    for (let i = 0; i < facs.length; i++) {
      const lvl = Number(facs[i].get('level') || 0)
      if (Number.isFinite(lvl) && lvl > 0) {
        somaNiveis += Math.min(5, Math.max(1, lvl))
        contaNiveis++
      }
    }
  } catch (_) {}
  const nivelEfetivo = contaNiveis > 0 ? somaNiveis / contaNiveis : 1

  // ---------------- transação única ----------------
  let criado = null
  $app.runInTransaction(function (txApp) {
    // (a) nenhum programa ativo para a mesma temporada-alvo
    const ativos = txApp.findRecordsByFilter(
      'rd_annual_projects',
      'career_id = {:c} && target_season = {:t}',
      '',
      10,
      0,
      { c: careerId, t: seasonAlvo },
    )
    for (let i = 0; i < ativos.length; i++) {
      const st = String(ativos[i].getString('state') || '')
      if (st === 'OPEN' || st === 'RUNNING') {
        throw new BadRequestError(
          'Já existe um programa anual ativo para a temporada ' + seasonAlvo + '.',
        )
      }
    }

    // (b) reserva financeira (contabilidade e teto; continuidade não reserva)
    if (f.investimento > 0) {
      const sts = txApp.findRecordsByFilter('career_state', 'career_id = {:c}', '', 1, 0, {
        c: careerId,
      })
      if (sts.length === 0) throw new BadRequestError('Estado da carreira não encontrado.')
      const st = sts[0]
      const caixa = Number(st.get('cash_balance') || 0)
      const resCash = Number(st.get('reserved_cash') || 0)
      const capSpent = Number(st.get('cost_cap_spent') || 0)
      const capBudget = Number(st.get('cost_cap_budget') || 135000000)
      const resCap = Number(st.get('reserved_cost_cap') || 0)

      if (caixa - resCash < f.investimento) {
        throw new BadRequestError(
          'Caixa insuficiente: a filosofia custa US$ ' +
            (f.investimento / 1e6).toFixed(1) +
            'M e há US$ ' +
            ((caixa - resCash) / 1e6).toFixed(2) +
            'M livres.',
        )
      }
      if (capBudget - (capSpent + resCap) < f.investimento) {
        throw new BadRequestError('Teto regulamentar insuficiente para esta filosofia.')
      }

      st.set('reserved_cash', resCash + f.investimento)
      st.set('reserved_cost_cap', resCap + f.investimento)
      txApp.save(st)
    }

    // (c) o programa
    const col = txApp.findCollectionByNameOrId('rd_annual_projects')
    const rec = new Record(col)
    rec.set('career_id', careerId)
    rec.set('user_id', dono)
    rec.set('team_id', teamId)
    rec.set('origin_season', seasonAtual)
    rec.set('target_season', seasonAlvo)
    rec.set('philosophy', filosofia)
    rec.set('regulation_snapshot', {
      codigo: codigoReg,
      escopo: 'CHASSI',
      inicio_vigencia: inicioCiclo,
      fim_vigencia: inicioCiclo + 4,
      grande_mudanca: transicao,
      congelado_em: new Date().toISOString(),
    })
    rec.set('regulation_code', codigoReg)
    rec.set('scope', 'CHASSI')
    rec.set('state', 'RUNNING')
    rec.set('authorized_investment', f.investimento)
    rec.set('consumed_investment', 0)
    rec.set('total_gps', totalGps)
    rec.set('duration_gps', prazo)
    rec.set('gps_processed', 0)
    rec.set('progress_pct', 0)
    rec.set('unlocked_after_gp', metade)
    // campos `json` nascem como array vazio (o PocketBase recusa valor vazio
    // nesses campos — medido: technical_reports dava validation_invalid_json)
    rec.set('technical_reports', [])
    // seed determinística e persistida: recarregar/reprocessar não sorteia de novo
    rec.set('seed', 'RDA_' + careerId + '_' + seasonAlvo + '_' + Date.now())
    rec.set('config_version', 2)
    txApp.save(rec)

    criado = {
      project_id: rec.id,
      philosophy: filosofia,
      investment: f.investimento,
      prazo_gps: prazo,
      regulation_code: codigoReg,
      target_season: seasonAlvo,
      total_gps: totalGps,
      unlocked_after_gp: metade,
      facility_level: Math.round(nivelEfetivo * 100) / 100,
    }
  })

  return c.json(200, { ok: true, idempotent: false, project: criado })
})

// ============================================================================
// POST /backend/v1/rd/v2/annual/abandon
// ============================================================================
routerAdd('POST', '/backend/v1/rd/v2/annual/abandon', (c) => {
  const auth = c.auth
  if (!auth) throw new UnauthorizedError('Usuário não autenticado.')

  const flag = (nome) => {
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

  if (!flag('RD_V2_ANNUAL_ENABLED')) {
    throw new ForbiddenError(
      'O programa anual ainda não está ativo (RD_V2_ANNUAL_ENABLED=false). Nada foi alterado.',
    )
  }

  const body = c.requestInfo().body || {}
  const careerId = String(body.career_id || '')
  const projectId = String(body.project_id || '')
  const motivo = String(body.reason || '').slice(0, 200)
  if (!careerId || !projectId) throw new BadRequestError('career_id e project_id são obrigatórios.')

  let carreira = null
  try {
    carreira = $app.findRecordById('careers', careerId)
  } catch (_) {
    throw new NotFoundError('Carreira não encontrada.')
  }
  const dono = carreira.getString('user_id')
  const papel = String(auth.get('role') || '').toUpperCase()
  if (dono !== auth.id && papel !== 'SUPERADMIN' && papel !== 'ADMIN') {
    throw new ForbiddenError('Acesso não autorizado a esta carreira.')
  }

  let devolvido = 0
  let consumidoNoAbandono = 0

  $app.runInTransaction(function (txApp) {
    let proj = null
    try {
      proj = txApp.findRecordById('rd_annual_projects', projectId)
    } catch (_) {
      throw new NotFoundError('Programa anual não encontrado.')
    }
    if (proj.getString('career_id') !== careerId) {
      throw new BadRequestError('O programa não pertence a esta carreira.')
    }
    const estado = String(proj.getString('state') || '')
    if (estado === 'FROZEN') {
      throw new BadRequestError(
        'Programa congelado não pode ser abandonado: o resultado é definitivo e o histórico é preservado.',
      )
    }
    if (estado === 'ABANDONED') {
      throw new BadRequestError('Este programa já foi abandonado (idempotência: nada a fazer).')
    }

    const autorizado = Number(proj.get('authorized_investment') || 0)
    const consumido = Number(proj.get('consumed_investment') || 0)
    const restante = Math.max(0, autorizado - consumido)
    consumidoNoAbandono = consumido

    // devolve SOMENTE o reservado ainda não consumido; o gasto fica gasto
    if (restante > 0) {
      const sts = txApp.findRecordsByFilter('career_state', 'career_id = {:c}', '', 1, 0, {
        c: careerId,
      })
      if (sts.length > 0) {
        const st = sts[0]
        const resCash = Number(st.get('reserved_cash') || 0)
        const resCap = Number(st.get('reserved_cost_cap') || 0)
        st.set('reserved_cash', Math.max(0, resCash - restante))
        st.set('reserved_cost_cap', Math.max(0, resCap - restante))
        txApp.save(st)
        devolvido = restante
      }
    }

    proj.set('state', 'ABANDONED')
    proj.set('abandoned_at', new Date().toISOString())
    proj.set('technical_reports', [
      {
        at: new Date().toISOString(),
        text: 'Projeto abandonado' + (motivo ? ': ' + motivo : '.'),
        precision: 0,
      },
    ])
    txApp.save(proj)
  })

  return c.json(200, {
    ok: true,
    refunded: devolvido,
    consumed_kept: consumidoNoAbandono,
    note: 'Recursos consumidos não são devolvidos; a reserva restante foi liberada.',
  })
})
