// pocketbase/hooks/rd_v2_ui_routes.js
// APEX 2.01 — RD-UI: rotas de LEITURA do módulo P&D.
//
// PRINCÍPIO: o frontend NÃO calcula economia. Custo, prazo, probabilidade,
// potencial, capacidade e compatibilidade saem daqui.
//
// AUTENTICAÇÃO: exigem usuário autenticado e conferem a posse da carreira.
//
// GATES: as rotas de LEITURA não dependem de gate — conhecer o próprio estado
// nunca é perigoso, e a aba Próxima Temporada precisa existir desde o início
// da temporada, mesmo com os gates desligados.
//
// JSVM: PocketBase executa cada callback em pool separado, então função de
// topo NÃO é acessível dentro do callback. Todo apoio é declarado DENTRO de
// cada callback (helpers nomeados localmente).

// ============================================================================
// GET /backend/v1/rd/v2/annual/status
// ============================================================================
routerAdd('GET', '/backend/v1/rd/v2/annual/status', (c) => {
  const careerId = String(c.request.url.query().get('career_id') || '')
  if (!careerId) throw new BadRequestError('career_id é obrigatório.')

  const auth = c.auth
  if (!auth) throw new UnauthorizedError('Usuário não autenticado.')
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

  const flagLigada = (nome) => {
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

  // Regulamento por escopo: ciclo de 5 temporadas, base 2026, determinístico.
  const ciclo = (ano, escopo) => {
    const base = 2026
    const a = Math.floor(Number(ano))
    if (!Number.isFinite(a) || a < base) return null
    const inicio = a - ((a - base) % 5)
    const transicao = inicio === a && a > base
    const areasChassi = [
      'aerodinamica',
      'chassi_suspensao',
      'transmissao_freios',
      'gestao_termica',
      'confiabilidade',
    ]
    const areasPu = ['integracao_pu', 'gestao_termica', 'confiabilidade']
    return {
      escopo: escopo,
      codigo: 'R' + (inicio - 2000),
      ano: a,
      natureza: transicao ? 'GRANDE_MUDANCA' : 'ESTABILIDADE',
      areas_afetadas: escopo === 'PU' ? areasPu : areasChassi,
      inicio_vigencia: inicio,
      fim_vigencia: inicio + 4,
      anuncio: inicio - 2,
      exige_conceito_novo: transicao,
    }
  }

  // Filosofias do programa anual (CONFIG_VERSION 2).
  const FILOSOFIAS = {
    CONTINUIDADE: {
      id: 'CONTINUIDADE',
      label: 'Continuidade',
      investimento: 0,
      gps24: 0,
      min: 0,
      mode: 0,
      max: 0,
      risco: null,
    },
    EVOLUCAO: {
      id: 'EVOLUCAO',
      label: 'Evolução',
      investimento: 6000000,
      gps24: 6,
      min: -1,
      mode: 1.5,
      max: 3,
      risco: { 1: 0.15, 2: 0.12, 3: 0.09, 4: 0.06, 5: 0.03 },
    },
    REFORMULACAO: {
      id: 'REFORMULACAO',
      label: 'Reformulação',
      investimento: 12000000,
      gps24: 8,
      min: -4,
      mode: 3,
      max: 6,
      risco: { 1: 0.3, 2: 0.24, 3: 0.18, 4: 0.12, 5: 0.08 },
    },
    REVOLUCAO: {
      id: 'REVOLUCAO',
      label: 'Revolução',
      investimento: 20000000,
      gps24: 10,
      min: -8,
      mode: 7,
      max: 10,
      risco: { 1: 0.5, 2: 0.4, 3: 0.3, 4: 0.22, 5: 0.15 },
    },
  }

  const teamId = carreira.getString('managed_team_id') || ''
  const seasonAtual = Math.floor(Number(carreira.get('current_year') || 0))
  const seasonAlvo = seasonAtual + 1

  // ---- quantos GPs oficiais já encerraram (sprint não conta) ----
  let totalGps = 0
  let gpsEncerrados = 0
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
      const eventos = $app.findRecordsByFilter('season_events', 'season_id = {:s}', '', 500, 0, {
        s: seasonRecs[0].id,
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

  const metade = totalGps > 0 ? Math.ceil(totalGps / 2) : null
  const destravado = metade !== null && gpsEncerrados >= metade

  const regAtualCh = ciclo(seasonAtual, 'CHASSI')
  const regAlvoCh = ciclo(seasonAlvo, 'CHASSI')
  const regAtualPu = ciclo(seasonAtual, 'PU')
  const regAlvoPu = ciclo(seasonAlvo, 'PU')

  const anunciado = (alvo, atual) => {
    if (!alvo) return false
    if (alvo.exige_conceito_novo) return atual >= alvo.anuncio
    return true
  }

  // ---- nível efetivo das instalações ----
  // RD-FACILITY-SOURCE-01 (27/12/2026): a coleção `facilities_state` NÃO EXISTE.
  // O nível das 9 instalações vive em `career_state.facilities_state` (JSON),
  // a mesma fonte de /backend/v1/facilities/state. Ler a coleção fantasma
  // estourava dentro do try e o catch engolia: nivelEfetivo ficava 1 e o risco
  // de conceito do programa anual era calculado como se a equipe não tivesse
  // nenhuma instalação construída.
  let nivelEfetivo = 1
  try {
    const stsFac = $app.findRecordsByFilter('career_state', 'career_id = {:c}', '', 1, 0, {
      c: careerId,
    })
    if (stsFac.length > 0) {
      // MEDIDO: `record.get('facilities_state')` devolve ARRAY DE BYTES neste
      // PocketBase; a leitura correta é `getString()` (JSON de verdade).
      const bruto = stsFac[0].getString('facilities_state')
      let mapa = {}
      if (bruto && bruto.trim() !== '') {
        const parsed = JSON.parse(bruto)
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) mapa = parsed
      }
      let soma = 0
      let n = 0
      for (const chave in mapa) {
        const lvl = Number(mapa[chave])
        if (Number.isFinite(lvl) && lvl > 0) {
          soma += Math.min(5, Math.max(1, lvl))
          n++
        }
      }
      if (n > 0) nivelEfetivo = soma / n
    }
  } catch (_) {}

  // ---- caixa e teto livres ----
  let caixaLivre = 0
  let tetoLivre = 0
  try {
    const sts = $app.findRecordsByFilter('career_state', 'career_id = {:c}', '', 1, 0, {
      c: careerId,
    })
    if (sts.length > 0) {
      const st = sts[0]
      caixaLivre = Number(st.get('cash_balance') || 0) - Number(st.get('reserved_cash') || 0)
      tetoLivre =
        Number(st.get('cost_cap_budget') || 135000000) -
        (Number(st.get('cost_cap_spent') || 0) + Number(st.get('reserved_cost_cap') || 0))
    }
  } catch (_) {}

  // ---- opções de filosofia ----
  const opcoes = []
  for (const chave in FILOSOFIAS) {
    const f = FILOSOFIAS[chave]
    const prazo = f.gps24 === 0 ? 0 : totalGps > 0 ? Math.ceil((f.gps24 * totalGps) / 24) : f.gps24

    let risco = 0
    if (f.risco) {
      const n = Math.min(5, Math.max(1, nivelEfetivo))
      const baixo = Math.floor(n)
      const alto = Math.ceil(n)
      risco =
        baixo === alto
          ? f.risco[baixo]
          : f.risco[baixo] * (1 - (n - baixo)) + f.risco[alto] * (n - baixo)
    }

    const potencial = f.id === 'CONTINUIDADE' ? 0 : f.mode
    const ehContinuidade = f.id === 'CONTINUIDADE'

    let disponivel = true
    let motivo = null
    if (!destravado && !ehContinuidade) {
      disponivel = false
      motivo = 'Liberado após o GP ' + (metade === null ? '—' : metade)
    } else if (f.investimento > 0 && caixaLivre < f.investimento) {
      disponivel = false
      motivo =
        'Caixa insuficiente: faltam US$ ' + ((f.investimento - caixaLivre) / 1e6).toFixed(1) + 'M'
    } else if (f.investimento > 0 && tetoLivre < f.investimento) {
      disponivel = false
      motivo = 'Teto regulamentar insuficiente'
    } else if (f.investimento > 0 && prazo > 0 && destravado && prazo > totalGps - gpsEncerrados) {
      disponivel = false
      motivo = 'Não cabe: precisa de ' + prazo + ' GPs e restam ' + (totalGps - gpsEncerrados)
    }

    if (regAlvoCh && regAlvoCh.exige_conceito_novo && ehContinuidade) {
      disponivel = false
      motivo = 'O conceito atual não é compatível com o próximo regulamento'
    }
    if (regAlvoCh && !anunciado(regAlvoCh, seasonAtual) && !ehContinuidade) {
      disponivel = false
      motivo = 'O próximo regulamento ainda não foi anunciado'
    }

    opcoes.push({
      id: f.id,
      label: f.label,
      investimento: f.investimento,
      prazo_ajustado: prazo,
      envelope_min: f.min,
      envelope_max: f.max,
      potencial_medio: Math.round(potencial * 1000) / 1000,
      risco_conceito: Math.round(risco * 10000) / 10000,
      disponivel: disponivel,
      motivo_indisponivel: motivo,
      compativel_regulamento: !(regAlvoCh && regAlvoCh.exige_conceito_novo && ehContinuidade),
    })
  }

  // ---- projetos anuais ----
  const serializar = (p) => {
    let resultado = null
    try {
      resultado = p.get('concept_result') || null
    } catch (_) {}
    let relatorios = []
    try {
      relatorios = p.get('technical_reports') || []
    } catch (_) {}
    const duracao = Number(p.get('duration_gps') || 0)
    const processados = Number(p.get('gps_processed') || 0)
    const estado = String(p.getString('state') || 'OPEN')
    // RESEARCH_COMPLETE = pesquisa 100% concluída, aguardando o último GP para
    // congelar. Nesse estado o progresso é 100 mesmo antes do congelamento.
    const pct =
      estado === 'RESEARCH_COMPLETE' || estado === 'FROZEN'
        ? 100
        : duracao > 0
          ? Math.min(100, Math.round((processados / duracao) * 100))
          : 0
    // Progresso por área é DERIVADO do progresso global: o servidor não mede
    // área separadamente e a interface declara isso em vez de fingir medição.
    const areas = [
      'aerodinamica',
      'chassi_suspensao',
      'transmissao_freios',
      'integracao_pu',
      'gestao_termica',
      'confiabilidade',
    ].map((id) => ({ id: id, pct: pct }))
    return {
      id: p.id,
      philosophy: p.getString('philosophy'),
      origin_season: Number(p.get('origin_season') || 0),
      target_season: Number(p.get('target_season') || 0),
      regulation_code: p.getString('regulation_code'),
      state: estado,
      authorized_investment: Number(p.get('authorized_investment') || 0),
      consumed_investment: Number(p.get('consumed_investment') || 0),
      reserved_investment:
        Number(p.get('authorized_investment') || 0) - Number(p.get('consumed_investment') || 0),
      duration_gps: duracao,
      gps_processed: processados,
      progress_pct: pct,
      frozen_at: String(p.getString('frozen_at') || '') || null,
      area_progress: areas,
      reports: relatorios,
      concept_result: resultado,
      // o congelamento acontece no ÚLTIMO GP oficial (total_gps), não ao fim do
      // prazo da pesquisa: são momentos distintos por definição do produto.
      forecast_freeze_gp: Number(p.get('total_gps') || 0),
      research_completed_after_gp: Number(p.get('research_completed_after_gp') || 0) || null,
      frozen_after_gp: Number(p.get('frozen_after_gp') || 0) || null,
    }
  }

  let ativo = null
  const historico = []
  try {
    const projetos = $app.findRecordsByFilter(
      'rd_annual_projects',
      'career_id = {:c}',
      '-created',
      50,
      0,
      { c: careerId },
    )
    for (let i = 0; i < projetos.length; i++) {
      const s = serializar(projetos[i])
      const vivo = s.state === 'OPEN' || s.state === 'RUNNING' || s.state === 'RESEARCH_COMPLETE'
      if (vivo && !ativo) ativo = s
      else if (!vivo) historico.push(s)
    }
  } catch (_) {}

  return c.json(200, {
    success: true,
    career_id: careerId,
    team_id: teamId,
    season_current: seasonAtual,
    season_target: seasonAlvo,
    total_gps: totalGps,
    gps_official_closed: gpsEncerrados,
    unlocked_after_gp: metade,
    unlocked: destravado,
    regulations: {
      CHASSI: {
        vigente: regAtualCh,
        alvo: regAlvoCh,
        anunciado: anunciado(regAlvoCh, seasonAtual),
      },
      PU: { vigente: regAtualPu, alvo: regAlvoPu, anunciado: anunciado(regAlvoPu, seasonAtual) },
    },
    philosophies: opcoes,
    active_project: ativo,
    projects_history: historico,
    facility_level_effective: Math.round(nivelEfetivo * 100) / 100,
    finance: { cash_free: caixaLivre, cap_free: tetoLivre },
    gates: {
      cycles: flagLigada('RD_V2_CYCLES_ENABLED'),
      annual: flagLigada('RD_V2_ANNUAL_ENABLED'),
    },
  })
})

// ============================================================================
// GET /backend/v1/rd/v2/facilities
// ============================================================================
routerAdd('GET', '/backend/v1/rd/v2/facilities', (c) => {
  const careerId = String(c.request.url.query().get('career_id') || '')
  if (!careerId) throw new BadRequestError('career_id é obrigatório.')

  const auth = c.auth
  if (!auth) throw new UnauthorizedError('Usuário não autenticado.')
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

  // RD-FACILITY-SOURCE-01 (27/12/2026): as instalações NÃO são uma coleção.
  // Vivem em `career_state.facilities_state` (JSON code -> nível). Este bloco
  // lia a coleção `facilities_state`, que não existe: o find estourava, o catch
  // engolia e a Fábrica e a Estrutura Industrial chegavam como nível 0 — com
  // isso a capacidade industrial de fabricação era calculada com metade do
  // valor real (o efeito é o número de peças em fabricação simultânea).
  const LABEL_INSTALACAO = {
    design_center: 'Centro de Design',
    cfd_cluster: 'Cluster de CFD',
    wind_tunnel: 'Túnel de Vento',
    industrial_structure: 'Estrutura Industrial',
    factory: 'Fábrica',
    operations_center: 'Centro de Operações',
    pit_stop_center: 'Centro de Pit-Stop',
    simulator: 'Simulador',
    driver_academy: 'Academia de Pilotos',
  }
  let fabrica = 0
  let estrutura = 0
  const inst = []
  try {
    const stsFac = $app.findRecordsByFilter('career_state', 'career_id = {:c}', '', 1, 0, {
      c: careerId,
    })
    if (stsFac.length > 0) {
      // MEDIDO: `record.get('facilities_state')` devolve ARRAY DE BYTES neste
      // PocketBase; `getString()` é a via que entrega o JSON.
      const bruto = stsFac[0].getString('facilities_state')
      let mapa = {}
      if (bruto && bruto.trim() !== '') {
        const parsed = JSON.parse(bruto)
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) mapa = parsed
      }
      for (const code in mapa) {
        const nivel = Number(mapa[code]) || 0
        if (code === 'factory') fabrica = nivel
        if (code === 'structure' || code === 'industrial_structure') estrutura = nivel
        inst.push({
          code: code,
          label: LABEL_INSTALACAO[code] || code,
          level: nivel,
          // `committed_capacity` vem de outro dono (slots ocupados por pesquisa
          // em andamento); aqui não há como derivar sem inventar. Zero explícito.
          committed: 0,
          eligible: ['cfd_cluster', 'wind_tunnel', 'design_center', 'factory'].indexOf(code) >= 0,
        })
      }
    }
  } catch (_) {}

  // Capacidade industrial = 2 + nível da Fábrica + nível da Estrutura Industrial.
  const total = 2 + fabrica + estrutura
  let comprometida = 0
  for (let i = 0; i < inst.length; i++) {
    const v = Number(inst[i].committed)
    if (Number.isFinite(v) && v > 0) comprometida += v
  }

  return c.json(200, {
    success: true,
    capability_total: total,
    capability_committed: comprometida,
    capability_free: Math.max(0, total - comprometida),
    industrial_breakdown: { factory_level: fabrica, structure_level: estrutura, base: 2 },
    research: inst.filter((f) => f.eligible),
  })
})

// ============================================================================
// GET /backend/v1/rd/v2/fabrication
// ============================================================================
routerAdd('GET', '/backend/v1/rd/v2/fabrication', (c) => {
  const careerId = String(c.request.url.query().get('career_id') || '')
  if (!careerId) throw new BadRequestError('career_id é obrigatório.')

  const auth = c.auth
  if (!auth) throw new UnauthorizedError('Usuário não autenticado.')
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

  const flagLigada = (nome) => {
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

  // RD-FACILITY-SOURCE-01 (27/12/2026): terceira ocorrência da coleção fantasma.
  // As instalações vivem em `career_state.facilities_state` (JSON code -> nível).
  // Aqui o efeito era a CAPACIDADE INDUSTRIAL de fabricação: com Fábrica e
  // Estrutura Industrial em nível 5 chegando como 0, a conta `2 + fabrica +
  // estrutura` dava 2 em vez de 12 — o jogador só podia ter 2 ordens industriais
  // simultâneas quando tinha direito a 12.
  let fabrica = 0
  let estrutura = 0
  try {
    const stsFac = $app.findRecordsByFilter('career_state', 'career_id = {:c}', '', 1, 0, {
      c: careerId,
    })
    if (stsFac.length > 0) {
      // MEDIDO: `record.get('facilities_state')` devolve ARRAY DE BYTES neste
      // PocketBase; `getString()` é a via que entrega o JSON.
      const bruto = stsFac[0].getString('facilities_state')
      let mapa = {}
      if (bruto && bruto.trim() !== '') {
        const parsed = JSON.parse(bruto)
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) mapa = parsed
      }
      fabrica = Number(mapa['factory']) || 0
      estrutura = Number(mapa['industrial_structure']) || Number(mapa['structure']) || 0
    }
  } catch (_) {}
  const capacidade = 2 + fabrica + estrutura

  const ordens = []
  let comprometida = 0
  let aviso = null
  try {
    const recs = $app.findRecordsByFilter(
      'industrial_orders',
      'career_id = {:c}',
      '-created',
      100,
      0,
      { c: careerId },
    )
    for (let i = 0; i < recs.length; i++) {
      const r = recs[i]
      const estado = String(r.getString('state') || r.getString('status') || '')
      const pontos = Number(r.get('points_required') || r.get('points') || 0)
      const processados = Number(r.get('points_processed') || 0)
      const ativo = ['COMPLETED', 'CANCELLED', 'DELIVERED', 'CLOSED'].indexOf(estado) < 0
      if (ativo) comprometida += Math.max(0, pontos - processados)
      ordens.push({
        id: r.id,
        kind: String(
          r.getString('order_kind') || r.getString('kind') || 'FABRICACAO',
        ).toUpperCase(),
        specification_id: String(r.getString('specification_id') || ''),
        component_label: String(
          r.getString('component_label') || r.getString('component_type') || '',
        ),
        priority: Number(r.get('priority') || 0),
        points_required: pontos,
        points_processed: processados,
        quantity_authorized: Number(r.get('quantity_authorized') || r.get('quantity') || 0),
        quantity_delivered: Number(r.get('quantity_delivered') || 0),
        investment: Number(r.get('investment') || r.get('cost') || 0),
        state: estado,
        forecast_gps: Number(r.get('forecast_gps') || 0),
      })
    }
  } catch (err) {
    aviso = 'Coleção industrial_orders indisponível: ' + String(err)
  }

  const industrialLigado = flagLigada('INDUSTRIAL_ORDERS_ENABLED')

  return c.json(200, {
    success: true,
    capability_total: capacidade,
    capability_committed: comprometida,
    capability_free: Math.max(0, capacidade - comprometida),
    orders: ordens,
    can_authorize: industrialLigado,
    blocked_reason: industrialLigado
      ? null
      : 'Autorização industrial desligada (INDUSTRIAL_ORDERS_ENABLED=false).',
    data_warning: aviso,
  })
})
