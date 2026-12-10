// pocketbase/hooks/rd_v2_ui_routes.js
// APEX 2.01 — RD-UI: rotas de LEITURA que alimentam as quatro abas do módulo
// P&D (Projetos, Versões de Projeto, Fabricação, Próxima Temporada).
//
// PRINCÍPIO: o frontend não calcula economia. Toda decisão de custo, prazo,
// probabilidade, potencial, capacidade e compatibilidade sai daqui.
//
// AUTENTICAÇÃO: exigem usuário autenticado e conferem a posse da carreira.
//
// GATES: as rotas de LEITURA não dependem de gate — conhecer o próprio estado
// nunca é perigoso, e a aba precisa existir desde o início da temporada mesmo
// com os gates desligados. As rotas de ESCRITA ficam atrás de
// RD_V2_ANNUAL_ENABLED.

const RDV2UI_ATRIBUTOS = [
  'aeroDownforce',
  'aeroEfficiency',
  'mechanicalGrip',
  'chassisBalance',
  'brakingPerformance',
  'tyrePreservation',
  'thermalManagement',
  'chassisReliability',
]

function rdv2uiFilosofias() {
  return {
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
}

function rdv2uiFlagLigada(nome) {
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

function rdv2uiCarreiraAutorizada(c, careerId) {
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
  const ehAdmin = papel === 'SUPERADMIN' || papel === 'ADMIN'
  if (dono !== auth.id && !ehAdmin) {
    throw new ForbiddenError('Acesso não autorizado a esta carreira.')
  }
  return carreira
}

function rdv2uiCiclo(ano, escopo) {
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

// ============================================================================
// GET /backend/v1/rd/v2/annual/status
// ============================================================================
routerAdd('GET', '/backend/v1/rd/v2/annual/status', (c) => {
  const careerId = String(c.queryParam('career_id') || '')
  if (!careerId) throw new BadRequestError('career_id é obrigatório.')
  const carreira = rdv2uiCarreiraAutorizada(c, careerId)
  const teamId = carreira.getString('managed_team_id') || ''
  const seasonAtual = Math.floor(Number(carreira.get('current_year') || 0))
  const seasonAlvo = seasonAtual + 1

  let totalGps = 0
  let gpsEncerrados = 0
  try {
    const seasonRecs = $app.findRecordsByFilter(
      'seasons',
      'career_id = {:c} && year = {:y}',
      '',
      1,
      0,
      {
        c: careerId,
        y: seasonAtual,
      },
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

  const regAtualCh = rdv2uiCiclo(seasonAtual, 'CHASSI')
  const regAlvoCh = rdv2uiCiclo(seasonAlvo, 'CHASSI')
  const regAtualPu = rdv2uiCiclo(seasonAtual, 'PU')
  const regAlvoPu = rdv2uiCiclo(seasonAlvo, 'PU')

  function anunciado(alvo, atual) {
    if (!alvo) return false
    if (alvo.exige_conceito_novo) return atual >= alvo.anuncio
    return true
  }

  let nivelEfetivo = 1
  try {
    const facs = $app.findRecordsByFilter('facilities_state', 'career_id = {:c}', '', 100, 0, {
      c: careerId,
    })
    let soma = 0
    let n = 0
    for (let i = 0; i < facs.length; i++) {
      const lvl = Number(facs[i].get('level') || 0)
      if (Number.isFinite(lvl) && lvl > 0) {
        soma += Math.min(5, Math.max(1, lvl))
        n++
      }
    }
    if (n > 0) nivelEfetivo = soma / n
  } catch (_) {}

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

  const FILOSOFIAS = rdv2uiFilosofias()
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

    let disponivel = true
    let motivo = null
    if (!destravado && f.id !== 'CONTINUIDADE') {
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
    if (regAlvoCh && regAlvoCh.exige_conceito_novo && f.id === 'CONTINUIDADE') {
      disponivel = false
      motivo = 'O conceito atual não é compatível com o próximo regulamento'
    }
    if (regAlvoCh && !anunciado(regAlvoCh, seasonAtual) && f.id !== 'CONTINUIDADE') {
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
      compativel_regulamento: !(
        regAlvoCh &&
        regAlvoCh.exige_conceito_novo &&
        f.id === 'CONTINUIDADE'
      ),
    })
  }

  function serializarProjeto(p) {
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
    const pct = duracao > 0 ? Math.min(100, Math.round((processados / duracao) * 100)) : 0
    // Progresso por área: DERIVADO do progresso global. O servidor não mede
    // área separadamente — e a interface declara isso, em vez de fingir medição.
    const areas = [
      'aerodinamica',
      'chassi_suspensao',
      'transmissao_freios',
      'integracao_pu',
      'gestao_termica',
      'confiabilidade',
    ].map(function (id) {
      return { id: id, label: id, pct: pct }
    })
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
      forecast_freeze_gp: Number(p.get('unlocked_after_gp') || 0) + duracao,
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
      {
        c: careerId,
      },
    )
    for (let i = 0; i < projetos.length; i++) {
      const s = serializarProjeto(projetos[i])
      if ((s.state === 'OPEN' || s.state === 'RUNNING') && !ativo) ativo = s
      else if (s.state !== 'OPEN' && s.state !== 'RUNNING') historico.push(s)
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
      cycles: rdv2uiFlagLigada('RD_V2_CYCLES_ENABLED'),
      annual: rdv2uiFlagLigada('RD_V2_ANNUAL_ENABLED'),
    },
  })
})

// ============================================================================
// GET /backend/v1/rd/v2/facilities
// ============================================================================
routerAdd('GET', '/backend/v1/rd/v2/facilities', (c) => {
  const careerId = String(c.queryParam('career_id') || '')
  if (!careerId) throw new BadRequestError('career_id é obrigatório.')
  rdv2uiCarreiraAutorizada(c, careerId)

  let fabrica = 0
  let estrutura = 0
  const investigacao = []
  try {
    const facs = $app.findRecordsByFilter('facilities_state', 'career_id = {:c}', '', 100, 0, {
      c: careerId,
    })
    for (let i = 0; i < facs.length; i++) {
      const f = facs[i]
      const code = String(f.getString('facility_code') || f.getString('code') || '')
      const nivel = Number(f.get('level') || 0)
      const nome = String(f.getString('name') || code)
      if (code === 'factory') fabrica = nivel
      if (code === 'structure' || code === 'industrial_structure') estrutura = nivel
      investigacao.push({
        code: code,
        label: nome,
        level: nivel,
        committed: Number(f.get('committed_capacity') || 0),
        eligible: ['cfd_cluster', 'wind_tunnel', 'design_center', 'factory'].indexOf(code) >= 0,
      })
    }
  } catch (_) {}

  const total = 2 + fabrica + estrutura
  let comprometida = 0
  for (let i = 0; i < investigacao.length; i++) {
    const v = Number(investigacao[i].committed)
    if (Number.isFinite(v) && v > 0) comprometida += v
  }

  return c.json(200, {
    success: true,
    capability_total: total,
    capability_committed: comprometida,
    capability_free: Math.max(0, total - comprometida),
    industrial_breakdown: { factory_level: fabrica, structure_level: estrutura, base: 2 },
    research: investigacao.filter(function (f) {
      return f.eligible
    }),
  })
})

// ============================================================================
// GET /backend/v1/rd/v2/fabrication
// ============================================================================
routerAdd('GET', '/backend/v1/rd/v2/fabrication', (c) => {
  const careerId = String(c.queryParam('career_id') || '')
  if (!careerId) throw new BadRequestError('career_id é obrigatório.')
  rdv2uiCarreiraAutorizada(c, careerId)

  let fabrica = 0
  let estrutura = 0
  try {
    const facs = $app.findRecordsByFilter('facilities_state', 'career_id = {:c}', '', 100, 0, {
      c: careerId,
    })
    for (let i = 0; i < facs.length; i++) {
      const f = facs[i]
      const code = String(f.getString('facility_code') || f.getString('code') || '')
      const nivel = Number(f.get('level') || 0)
      if (code === 'factory') fabrica = nivel
      if (code === 'structure' || code === 'industrial_structure') estrutura = nivel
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
      {
        c: careerId,
      },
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

  const industrialLigado = rdv2uiFlagLigada('INDUSTRIAL_ORDERS_ENABLED')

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
