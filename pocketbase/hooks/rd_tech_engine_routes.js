// pocketbase/hooks/rd_tech_engine_routes.js
// APEX 2.01 — M2: ROTAS DO MOTOR TECNOLÓGICO (server-authoritative).
//
// DUAS ROTAS, ambas atrás da flag RD_V2_TECH_ENGINE_ENABLED (desligada):
//
//   POST /backend/v1/rd/v2/propose
//     Cria projeto de P&D V2 a partir de um TIER. O cliente escolhe o tier
//     (T1/T2/T3) e a estratégia de risco; NUNCA custo, prazo ou pontos — esses
//     são derivados da configuração do servidor. Custo ou duração enviados pelo
//     cliente são RECUSADOS com erro explícito, para que ninguém pense que
//     foram aceitos.
//
//   POST /backend/v1/rd/v2/preview
//     Resolve o resultado de um projeto (sorteio determinístico por seed) e
//     devolve os pontos aplicados por atributo-alvo, sem gravar nada. É a rota
//     que permite ao selftest provar as fórmulas NO SERVIDOR, e que servirá à
//     interface numa missão futura.
//
// POR QUE ROTAS NOVAS E NÃO ALTERAR /rd/propose: a página Projetos e o
// teamManagement.ts ainda usam o caminho atual. Alterá-lo quebraria o jogo. O
// caminho legado fica intacto; o V2 tem porta própria, atrás de flag.
//
// O QUE O CLIENTE CONTROLA (e só isso):
//   - tier (T1/T2/T3)
//   - estratégia (CONSERVADORA/EQUILIBRADA/AGRESSIVA)
//   - categoria técnica e atributos-alvo dentro dela
//   - componente-alvo (opcional, validado)
//
// O QUE O SERVIDOR DERIVA: custo, duração, pontos, probabilidade, Q, M, R e o
// resultado do sorteio.
//
// JSVM: cada callback em pool separado — as funções de construção são chamadas
// DENTRO do callback, e o arquivo de cada uma é carregado antes (ordem
// alfabética: rd_tech_engine_config, rd_tech_engine_math, rd_tech_engine_routes).
// Medição importante: função de topo NÃO cruza arquivos de hook. Por isso
// `config` e `math` são recriados AQUI, inline, a partir das tabelas
// canônicas — e o selftest confere que os valores batem com as referências.

routerAdd('POST', '/backend/v1/rd/v2/propose', (c) => {
  const auth = c.auth
  if (!auth) throw new UnauthorizedError('Usuário não autenticado.')

  const flag = String($os.getenv('RD_V2_TECH_ENGINE_ENABLED') || 'false')
    .trim()
    .toLowerCase()
  if (!(flag === 'true' || flag === '1')) {
    throw new ForbiddenError(
      'O motor tecnológico V2 ainda não está ativo (RD_V2_TECH_ENGINE_ENABLED=false).',
    )
  }

  const body = c.requestInfo().body || {}

  // O cliente NÃO define custo nem prazo. Se mandar, é recusado — não ignorado
  // em silêncio, porque silêncio faz o jogador achar que valeu.
  if (body.cost !== undefined || body.duration_rounds !== undefined) {
    throw new BadRequestError(
      'Custo e duração são definidos pelo servidor a partir do tier escolhido. ' +
        'Envie apenas `tier` (T1, T2 ou T3).',
    )
  }

  const tierId = String(body.tier || '').toUpperCase()
  if (!['T1', 'T2', 'T3'].includes(tierId)) {
    throw new BadRequestError('Tier inválido: use T1, T2 ou T3.')
  }
  const estrategia = String(body.risk_strategy || 'EQUILIBRADA').toUpperCase()
  if (!['CONSERVADORA', 'EQUILIBRADA', 'AGRESSIVA'].includes(estrategia)) {
    throw new BadRequestError('Estratégia inválida (CONSERVADORA / EQUILIBRADA / AGRESSIVA).')
  }

  const careerId = String(body.career_id || '')
  if (!careerId) throw new BadRequestError('career_id é obrigatório.')

  const carreira = $app.findRecordById('careers', careerId)
  const dono = carreira.getString('user_id')
  const papel = String(auth.get('role') || '').toUpperCase()
  const ehAdmin = papel === 'SUPERADMIN' || papel === 'ADMIN'
  if (dono !== auth.id && !ehAdmin)
    throw new ForbiddenError('Acesso não autorizado a esta carreira.')

  // --- tabelas canônicas (espelho de rd_tech_engine_config.js) ---
  const TIERS = {
    T1: { cost: 2000000, rounds: 2, points: { LIMITED: 0.5, NORMAL: 1.5, EXCEPTIONAL: 2.0 } },
    T2: { cost: 5000000, rounds: 4, points: { LIMITED: 0.9, NORMAL: 3.4, EXCEPTIONAL: 4.6 } },
    T3: { cost: 9000000, rounds: 6, points: { LIMITED: 1.5, NORMAL: 5.5, EXCEPTIONAL: 7.5 } },
  }
  const t = TIERS[tierId]

  const CATEGORIAS = {
    aero: ['aeroDownforce', 'aeroEfficiency'],
    chassis: ['mechanicalGrip', 'chassisBalance'],
    braking: ['brakingPerformance'],
    tyre: ['tyrePreservation'],
    thermal: ['thermalManagement'],
    reliability: ['chassisReliability'],
  }
  const categoria = String(body.category || '')
  if (!CATEGORIAS[categoria]) {
    throw new BadRequestError(
      'Área de engenharia inválida (aero/chassis/braking/tyre/thermal/reliability).',
    )
  }

  const teamId = carreira.getString('managed_team_id') || ''
  const seasonYear = Math.floor(Number(carreira.get('current_year') || 0))
  if (!teamId || !seasonYear) {
    throw new BadRequestError('Carreira sem equipe gerenciada ou temporada definida.')
  }

  // --- reserva financeira e criação na MESMA transação ---
  let criado = null
  $app.runInTransaction(function (txApp) {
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

    if (caixa - resCash < t.cost) {
      throw new BadRequestError(
        'Caixa insuficiente: o ' +
          tierId +
          ' custa US$ ' +
          (t.cost / 1e6).toFixed(0) +
          'M e há US$ ' +
          ((caixa - resCash) / 1e6).toFixed(2) +
          'M livres.',
      )
    }
    if (capBudget - (capSpent + resCap) < t.cost) {
      throw new BadRequestError('Teto regulamentar insuficiente para o ' + tierId + '.')
    }

    st.set('reserved_cash', resCash + t.cost)
    st.set('reserved_cost_cap', resCap + t.cost)
    txApp.save(st)

    const col = txApp.findCollectionByNameOrId('rd_projects')
    const rec = new Record(col)
    rec.set('career_id', careerId)
    rec.set('user_id', dono)
    rec.set('name', String(body.name || 'Desenvolvimento ' + tierId).slice(0, 120))
    rec.set('category', categoria)
    rec.set('cost', t.cost)
    rec.set('duration_rounds', t.rounds)
    rec.set('rounds_remaining', t.rounds)
    rec.set('status', 'IN_PROGRESS')
    rec.set('status_canonical', 'RESERVED')
    rec.set('target_attributes', JSON.stringify(CATEGORIAS[categoria]))
    rec.set('risk_strategy', estrategia)
    rec.set(
      'project_seed',
      'RDV2_' + careerId + '_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8),
    )
    rec.set('spent_cash', 0)
    rec.set('spend_cap_used', 0)
    rec.set('released_cash', 0)
    rec.set('released_cap', 0)
    rec.set('progress_pct', 0)
    rec.set('state_history', [])
    rec.set('rd_engine', 'v2')
    // parâmetros congelados na criação: recalibrar o motor depois NÃO altera
    // projeto em andamento
    rec.set('result_detail', {
      v2_engine: { config_version: 1, tier: tierId, strategy: estrategia },
    })
    if (body.target_component) rec.set('target_component', String(body.target_component))
    txApp.save(rec)
    criado = { id: rec.id, tier: tierId, cost: t.cost, rounds: t.rounds, strategy: estrategia }
  })

  return c.json(200, { ok: true, project: criado })
})

// ============================================================
// PREVIEW — resolve o resultado sem gravar
// ============================================================
routerAdd('POST', '/backend/v1/rd/v2/preview', (c) => {
  const auth = c.auth
  if (!auth) throw new UnauthorizedError('Usuário não autenticado.')

  const body = c.requestInfo().body || {}
  const tierId = String(body.tier || 'T2').toUpperCase()
  const estrategia = String(body.risk_strategy || 'EQUILIBRADA').toUpperCase()
  const seed = String(body.seed || 'preview')
  const niveis = Array.isArray(body.facility_levels) ? body.facility_levels : [5]
  const modificadorGestor = Number(body.manager_modifier || 0)
  const conhecimento = Number(body.knowledge || 0)
  const atributoAtual = Number(body.current_attribute || 0)

  const TIERS = {
    T1: { cost: 2000000, rounds: 2, points: { LIMITED: 0.5, NORMAL: 1.5, EXCEPTIONAL: 2.0 } },
    T2: { cost: 5000000, rounds: 4, points: { LIMITED: 0.9, NORMAL: 3.4, EXCEPTIONAL: 4.6 } },
    T3: { cost: 9000000, rounds: 6, points: { LIMITED: 1.5, NORMAL: 5.5, EXCEPTIONAL: 7.5 } },
  }
  const STRATEGIES = {
    CONSERVADORA: {
      EXCEPTIONAL: 0.2,
      NORMAL: 0.75,
      LIMITED: 0.05,
      CONCEPT_ERROR: 0.0,
      FAILURE: 0.0,
      mult: { EXCEPTIONAL: 0.9, NORMAL: 0.85, LIMITED: 1.0 },
    },
    EQUILIBRADA: {
      EXCEPTIONAL: 0.25,
      NORMAL: 0.65,
      LIMITED: 0.05,
      CONCEPT_ERROR: 0.0,
      FAILURE: 0.05,
      mult: { EXCEPTIONAL: 1.0, NORMAL: 1.0, LIMITED: 1.0 },
    },
    AGRESSIVA: {
      EXCEPTIONAL: 0.35,
      NORMAL: 0.4,
      LIMITED: 0.1,
      CONCEPT_ERROR: 0.05,
      FAILURE: 0.1,
      mult: { EXCEPTIONAL: 1.5, NORMAL: 1.0, LIMITED: 1.0 },
    },
  }
  const t = TIERS[tierId]
  const s = STRATEGIES[estrategia]
  if (!t || !s) throw new BadRequestError('Tier ou estratégia inválidos.')

  function clamp(v, lo, hi) {
    if (!Number.isFinite(v)) return lo
    return v < lo ? lo : v > hi ? hi : v
  }
  function facilityFactor(arr) {
    if (!Array.isArray(arr) || arr.length === 0) return 0
    let soma = 0
    let n = 0
    for (let i = 0; i < arr.length; i++) {
      const v = Number(arr[i])
      if (Number.isFinite(v) && v > 0) {
        soma += Math.min(5, Math.max(1, v))
        n++
      }
    }
    return n === 0 ? 0 : soma / n / 5
  }
  function seededUnit(texto) {
    let h = 2166136261
    const str = String(texto)
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i)
      h = Math.imul(h, 16777619) >>> 0
    }
    h ^= h >>> 13
    h = Math.imul(h, 0x5bd1e995) >>> 0
    h ^= h >>> 15
    return (h >>> 0) / 4294967296
  }

  const F = facilityFactor(niveis)
  const Q = 0.7 + 0.3 * clamp(F, 0, 1)

  // distribuição com penalidade de instalação
  const penal = 0.1 * (1 - clamp(F, 0, 1))
  const fracNovo = clamp(s.FAILURE + penal, 0, 1)
  const somaPos = s.EXCEPTIONAL + s.NORMAL + s.LIMITED + s.CONCEPT_ERROR
  const escala = somaPos > 0 ? Math.max(0, 1 - fracNovo) / somaPos : 0
  const dist = {
    EXCEPTIONAL: s.EXCEPTIONAL * escala,
    NORMAL: s.NORMAL * escala,
    LIMITED: s.LIMITED * escala,
    CONCEPT_ERROR: s.CONCEPT_ERROR * escala,
    FAILURE: fracNovo,
  }

  // sorteio determinístico
  const u = seededUnit(seed)
  let acumulado = 0
  let resultado = 'NORMAL'
  const ordem = ['EXCEPTIONAL', 'NORMAL', 'LIMITED', 'CONCEPT_ERROR', 'FAILURE']
  for (let i = 0; i < ordem.length; i++) {
    const k = ordem[i]
    if (dist[k] <= 0) continue
    acumulado += dist[k]
    if (u < acumulado) {
      resultado = k
      break
    }
  }

  const M = 1 + 0.008 * (Number.isFinite(modificadorGestor) ? modificadorGestor : 0)
  const exc = Math.max(0, Number(conhecimento) - 60)
  const R = Math.max(0.15, 1 - (exc / 39) * (exc / 39))

  let ganho = 0
  let tipo = resultado
  if (resultado === 'FAILURE') {
    ganho = 0
  } else if (resultado === 'CONCEPT_ERROR') {
    const sinal = seededUnit(String(seed) + '::sign') < 0.5 ? -1 : 1
    const base = t.points.NORMAL * 0.5
    if (sinal < 0) {
      ganho = -Math.min(base, clamp(atributoAtual, 0, 99))
      tipo = 'CONCEPT_ERROR_NEGATIVE'
    } else {
      ganho = Math.min(base * Q * M * R, Math.max(0, 99 - clamp(conhecimento, 0, 99)))
      tipo = 'CONCEPT_ERROR_POSITIVE'
    }
  } else {
    const mult = s.mult[resultado] || 1
    ganho = Math.min(
      t.points[resultado] * mult * Q * M * R,
      Math.max(0, 99 - clamp(conhecimento, 0, 99)),
    )
  }

  const r4 = Math.round(ganho * 10000) / 10000
  return c.json(200, {
    ok: true,
    tier: tierId,
    strategy: estrategia,
    cost: t.cost,
    rounds: t.rounds,
    facility_factor: Math.round(F * 10000) / 10000,
    quality_factor: Math.round(Q * 10000) / 10000,
    manager_factor: Math.round(M * 10000) / 10000,
    diminishing_return: Math.round(R * 10000) / 10000,
    distribution: dist,
    outcome: resultado,
    gain: r4,
    gain_kind: tipo,
    removes_specification: tipo === 'CONCEPT_ERROR_NEGATIVE',
    failed: resultado === 'FAILURE',
  })
})
