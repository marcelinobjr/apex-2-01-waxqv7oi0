// pocketbase/hooks/rd_v2_projects_versions_routes.js
// APEX 2.01 — RD-V2-UI: leitura e escrita SEGURAS de Projetos e Versões V2.
//
// ROTAS (todas exigem autenticação e isolamento por carreira):
//   GET  /backend/v1/rd/v2/catalog          — 8 famílias físicas + atributos compatíveis
//   GET  /backend/v1/rd/v2/projects         — projetos V2 da carreira (estado real)
//   GET  /backend/v1/rd/v2/specifications   — catálogo de versões por família
//   POST /backend/v1/rd/v2/preview-project  — resumo ANTES de contratar (não grava)
//   POST /backend/v1/rd/v2/propose-project  — contratação com LISTA EXPLÍCITA de campos
//   POST /backend/v1/rd/v2/spec-release     — libera/arquiva especificação
//
// PRINCÍPIOS:
//   - O frontend NÃO calcula economia nem sorteio. Custo, prazo, pontos,
//     probabilidade e capacidade vêm daqui ou de rd_tech_engine_routes.js.
//   - A escrita usa LISTA EXPLÍCITA de campos permitidos (allowlist). Lista de
//     proibidos é frágil: basta um sinônimo esquecido para o cliente mandar
//     custo. Aqui, campo que não está na lista é recusado com erro nomeado.
//   - Liberação/arquivamento usam regras server-side; sem contrato seguro, a
//     ação fica explicitamente indisponível (`available: false` + motivo).
//   - Nada é fabricado: especificação não é criada, peça não é instalada.
//
// GATE: leitura livre para o dono da carreira; escrita atrás de flags.

routerAdd('GET', '/backend/v1/rd/v2/catalog', (c) => {
  const auth = c.auth
  if (!auth) throw new UnauthorizedError('Usuário não autenticado.')

  // OITO FAMÍLIAS FÍSICAS — contrato publicado. `attributes` é a lista de
  // atributos que cada família PODE influenciar tecnologicamente.
  const FAMILIAS = [
    { id: 'assoalho', label: 'Assoalho', attributes: ['aeroDownforce', 'aeroEfficiency'] },
    {
      id: 'difusor_traseiro',
      label: 'Difusor traseiro',
      attributes: ['aeroDownforce', 'aeroEfficiency'],
    },
    {
      id: 'asa_dianteira',
      label: 'Asa dianteira',
      attributes: ['aeroDownforce', 'aeroEfficiency'],
    },
    { id: 'asa_traseira', label: 'Asa traseira', attributes: ['aeroDownforce', 'aeroEfficiency'] },
    { id: 'freios', label: 'Freios', attributes: ['brakingPerformance', 'thermalManagement'] },
    {
      id: 'transmissao',
      label: 'Transmissão',
      attributes: ['chassisReliability', 'brakingPerformance'],
    },
    {
      id: 'laterais_radiadores',
      label: 'Laterais e radiadores',
      attributes: ['thermalManagement', 'aeroEfficiency'],
    },
    { id: 'suspensao', label: 'Suspensão', attributes: ['mechanicalGrip', 'chassisBalance'] },
  ]

  const TIERS = [
    { id: 'T1', cost: 2000000, rounds: 2, risk: 'baixo' },
    { id: 'T2', cost: 5000000, rounds: 4, risk: 'médio' },
    { id: 'T3', cost: 9000000, rounds: 6, risk: 'alto' },
  ]

  const ESTRATEGIAS = [
    { id: 'CONSERVADORA', label: 'Conservadora', note: 'menos extremos, sem falha' },
    { id: 'EQUILIBRADA', label: 'Equilibrada', note: 'equilíbrio entre ganho e risco' },
    { id: 'AGRESSIVA', label: 'Agressiva', note: 'maior teto, maior chance de falha' },
  ]

  return c.json(200, {
    success: true,
    families: FAMILIAS,
    tiers: TIERS,
    strategies: ESTRATEGIAS,
    // declarado explicitamente: o servidor é a fonte de verdade
    authoritative: 'server',
  })
})

// ============================================================================
// GET /backend/v1/rd/v2/projects — projetos V2 reais da carreira
// ============================================================================
routerAdd('GET', '/backend/v1/rd/v2/projects', (c) => {
  const auth = c.auth
  if (!auth) throw new UnauthorizedError('Usuário não autenticado.')

  const careerId = String(c.request.url.query().get('career_id') || '')
  if (!careerId) throw new BadRequestError('career_id é obrigatório.')

  const carreira = $app.findRecordById('careers', careerId)
  const dono = carreira.getString('user_id')
  const papel = String(auth.get('role') || '').toUpperCase()
  if (dono !== auth.id && papel !== 'SUPERADMIN' && papel !== 'ADMIN') {
    throw new ForbiddenError('Acesso não autorizado a esta carreira.')
  }

  const projetos = []
  try {
    const recs = $app.findRecordsByFilter('rd_projects', 'career_id = {:c}', '-created', 200, 0, {
      c: careerId,
    })
    for (let i = 0; i < recs.length; i++) {
      const p = recs[i]
      let alvos = []
      try {
        alvos = JSON.parse(String(p.getString('target_attributes') || '[]'))
      } catch (_) {}
      let detalhe = null
      try {
        detalhe = p.get('result_detail') || null
      } catch (_) {}
      let historico = null
      try {
        historico = p.get('state_history') || null
      } catch (_) {}
      const custo = Number(p.get('cost') || 0)
      const gasto = Number(p.get('spent_cash') || 0)
      const liberado = Number(p.get('released_cash') || 0)
      const duracao = Number(p.get('duration_rounds') || 0)
      const restantes = Number(p.get('rounds_remaining') || 0)
      const estado = String(p.getString('status_canonical') || p.getString('status') || '')
      const vivo = ['INSTALLED', 'FAILED', 'CANCELLED', 'COMPLETED'].indexOf(estado) < 0

      projetos.push({
        id: p.id,
        name: p.getString('name'),
        category: p.getString('category'),
        engine: p.getString('rd_engine') || 'legacy',
        state: estado,
        status: p.getString('status'),
        active: vivo,
        target_attributes: alvos,
        target_component: p.getString('target_component') || null,
        risk_strategy: p.getString('risk_strategy') || null,
        tier: detalhe && detalhe.v2_engine ? detalhe.v2_engine.tier : null,
        cost: custo,
        spent: gasto,
        reserved: Math.max(0, custo - gasto - liberado),
        released: liberado,
        duration_rounds: duracao,
        rounds_remaining: restantes,
        progress_pct: Number(p.get('progress_pct') || 0),
        facility_allocations: (() => {
          try {
            return p.get('facility_allocations') || {}
          } catch (_) {
            return {}
          }
        })(),
        technical_result: vivo ? null : detalhe,
        state_history: historico,
        // regra de cancelamento vem do servidor, não do componente
        can_cancel: vivo && gasto === 0,
        cancel_blocked_reason:
          vivo && gasto > 0 ? 'Já há consumo: cancelar exigiria devolver gasto realizado.' : null,
      })
    }
  } catch (_) {}

  return c.json(200, { success: true, career_id: careerId, projects: projetos })
})

// ============================================================================
// GET /backend/v1/rd/v2/specifications — catálogo tecnológico por família
// ============================================================================
routerAdd('GET', '/backend/v1/rd/v2/specifications', (c) => {
  const auth = c.auth
  if (!auth) throw new UnauthorizedError('Usuário não autenticado.')

  const careerId = String(c.request.url.query().get('career_id') || '')
  if (!careerId) throw new BadRequestError('career_id é obrigatório.')

  const carreira = $app.findRecordById('careers', careerId)
  const dono = carreira.getString('user_id')
  const papel = String(auth.get('role') || '').toUpperCase()
  if (dono !== auth.id && papel !== 'SUPERADMIN' && papel !== 'ADMIN') {
    throw new ForbiddenError('Acesso não autorizado a esta carreira.')
  }

  const LABELS = {
    assoalho: 'Assoalho',
    difusor_traseiro: 'Difusor traseiro',
    asa_dianteira: 'Asa dianteira',
    asa_traseira: 'Asa traseira',
    freios: 'Freios',
    transmissao: 'Transmissão',
    laterais_radiadores: 'Laterais e radiadores',
    suspensao: 'Suspensão',
  }

  // normaliza json que pode voltar como byte-array nesta instância (medido)
  const decodificar = (v) => {
    if (v === null || v === undefined) return null
    if (!Array.isArray(v)) return typeof v === 'object' ? v : null
    if (v.length === 0) return null
    let txt = ''
    for (let i = 0; i < v.length; i++) {
      const n = Number(v[i])
      if (!(n >= 0 && n <= 255)) return null
      txt += String.fromCharCode(n)
    }
    try {
      return JSON.parse(txt)
    } catch (_) {
      return null
    }
  }

  const specs = []
  try {
    const recs = $app.findRecordsByFilter(
      'component_specifications',
      'career_id = {:c}',
      'component_type, version_number',
      500,
      0,
      { c: careerId },
    )
    for (let i = 0; i < recs.length; i++) {
      const s = recs[i]
      const tipo = String(s.getString('component_type') || '')
      const resultado = decodificar(s.get('technical_result')) || {}
      let alvos = decodificar(s.get('target_attributes'))
      if (!Array.isArray(alvos)) alvos = []

      // ganhos e perdas por atributo vêm do resultado gravado
      const deltas = {}
      let acumulado = 0
      const bruto = resultado.deltas || resultado.attribute_deltas || resultado.gains || null
      if (bruto && typeof bruto === 'object') {
        for (const k in bruto) {
          const v2 = Number(bruto[k])
          if (Number.isFinite(v2)) {
            deltas[k] = v2
            acumulado += v2
          }
        }
      }

      specs.push({
        id: s.id,
        specification_id: s.getString('specification_id'),
        family: tipo,
        family_label: s.getString('component_label') || LABELS[tipo] || tipo,
        version_number: Number(s.get('version_number') || 0),
        version_label: s.getString('version_label') || 'V' + Number(s.get('version_number') || 0),
        predecessor_specification_id: s.getString('predecessor_specification_id') || null,
        origin_project_id: s.getString('origin_project_id') || null,
        season_year: Number(s.get('season_year') || 0),
        target_attributes: alvos,
        deltas: deltas,
        accumulated: Math.round(acumulado * 100) / 100,
        release_state: s.getString('release_state'),
        unit_fabrication_cost: Number(s.get('unit_fabrication_cost') || 0),
        technical_result_text: resultado.text || resultado.summary || null,
        available_for_fabrication: s.getString('release_state') === 'LIBERADA',
      })
    }
  } catch (_) {}

  // agrupado por família, com a comparação preparada no servidor
  const familias = {}
  for (let i = 0; i < specs.length; i++) {
    const f = specs[i].family
    if (!familias[f]) familias[f] = []
    familias[f].push(specs[i])
  }

  return c.json(200, {
    success: true,
    career_id: careerId,
    total: specs.length,
    specifications: specs,
    by_family: familias,
    // a UI NÃO deve assumir que a maior versão é a melhor: o produtor
    // comparativo entrega os números para ela mostrar exatamente isso.
    note: 'Versão mais recente não é automaticamente a melhor; compare accumulated.',
  })
})

// ============================================================================
// POST /backend/v1/rd/v2/preview-project — resumo antes de contratar
// ============================================================================
routerAdd('POST', '/backend/v1/rd/v2/preview-project', (c) => {
  const auth = c.auth
  if (!auth) throw new UnauthorizedError('Usuário não autenticado.')

  const body = c.requestInfo().body || {}
  const careerId = String(body.career_id || '')
  if (!careerId) throw new BadRequestError('career_id é obrigatório.')

  const carreira = $app.findRecordById('careers', careerId)
  const dono = carreira.getString('user_id')
  const papel = String(auth.get('role') || '').toUpperCase()
  if (dono !== auth.id && papel !== 'SUPERADMIN' && papel !== 'ADMIN') {
    throw new ForbiddenError('Acesso não autorizado a esta carreira.')
  }

  const tierId = String(body.tier || '').toUpperCase()
  const estrategia = String(body.risk_strategy || 'EQUILIBRADA').toUpperCase()
  const familia = String(body.family || '')
  const atributos = Array.isArray(body.attributes) ? body.attributes : []

  const TIERS = {
    T1: { cost: 2000000, rounds: 2, points: { LIMITED: 0.5, NORMAL: 1.5, EXCEPTIONAL: 2.0 } },
    T2: { cost: 5000000, rounds: 4, points: { LIMITED: 0.9, NORMAL: 3.4, EXCEPTIONAL: 4.6 } },
    T3: { cost: 9000000, rounds: 6, points: { LIMITED: 1.5, NORMAL: 5.5, EXCEPTIONAL: 7.5 } },
  }
  const t = TIERS[tierId]
  if (!t) throw new BadRequestError('Tier inválido: use T1, T2 ou T3.')

  const FAMILIAS = {
    assoalho: ['aeroDownforce', 'aeroEfficiency'],
    difusor_traseiro: ['aeroDownforce', 'aeroEfficiency'],
    asa_dianteira: ['aeroDownforce', 'aeroEfficiency'],
    asa_traseira: ['aeroDownforce', 'aeroEfficiency'],
    freios: ['brakingPerformance', 'thermalManagement'],
    transmissao: ['chassisReliability', 'brakingPerformance'],
    laterais_radiadores: ['thermalManagement', 'aeroEfficiency'],
    suspensao: ['mechanicalGrip', 'chassisBalance'],
  }
  const permitidos = FAMILIAS[familia]
  if (!permitidos) throw new BadRequestError('Família física inválida: ' + familia)
  for (let i = 0; i < atributos.length; i++) {
    if (permitidos.indexOf(String(atributos[i])) < 0) {
      throw new BadRequestError(
        'Atributo ' + atributos[i] + ' não é tecnologicamente compatível com ' + familia + '.',
      )
    }
  }

  const STRATEGIES = {
    CONSERVADORA: { EXCEPTIONAL: 0.2, NORMAL: 0.75, LIMITED: 0.05, CONCEPT_ERROR: 0, FAILURE: 0 },
    EQUILIBRADA: {
      EXCEPTIONAL: 0.25,
      NORMAL: 0.65,
      LIMITED: 0.05,
      CONCEPT_ERROR: 0,
      FAILURE: 0.05,
    },
    AGRESSIVA: { EXCEPTIONAL: 0.35, NORMAL: 0.4, LIMITED: 0.1, CONCEPT_ERROR: 0.05, FAILURE: 0.1 },
  }
  const s = STRATEGIES[estrategia]
  if (!s) throw new BadRequestError('Estratégia inválida.')

  // --------------------------------------------------------------------------
  // NÍVEL EFETIVO DAS INSTALAÇÕES — FONTE CORRETA (RD-FACILITY-SOURCE-01).
  //
  // DEFEITO MEDIDO (27/12/2026, relato do dono: "verifica todos p&d"; print com a
  // distribuição FAILURE 20,0% / EXCEPTIONAL 31,1% / NORMAL 35,6% / LIMITED 8,9%
  // / CONCEPT_ERROR 4,4%).
  //
  // A conta do print reproduz EXATAMENTE F = 0 — isto é, instalações com nível
  // tratado como 1. Só que a equipe dele tem Centro de Design, CFD, Túnel de
  // Vento, Estrutura Industrial, Fábrica e Centro de Operações em nível 5, e
  // Pit-Stop e Academia em 4: média 4,78, F = 0,94.
  //
  // A CAUSA: este bloco lia a COLEÇÃO `facilities_state` — que NÃO EXISTE. As
  // instalações vivem num JSON dentro de `career_state.facilities_state`
  // (`{design_center:5, cfd_cluster:5, ...}`), que é justamente a fonte que a
  // rota GET /backend/v1/facilities/state e o upgrade de obra usam. O
  // `findRecordsByFilter` estourava dentro do `try`, o `catch` vazio engolia, e
  // `nivelEfetivo` ficava no default 1 — penalizando o projeto em 10 pontos de
  // falha e derrubando a qualidade do resultado sem nada indicar o motivo.
  //
  // Correção: ler o JSON canônico. `capacidadeTotal` passa a ser o número de
  // instalações com nível > 0 — antes era a contagem de registros da coleção
  // fantasma, que sempre dava 0.
  // --------------------------------------------------------------------------
  let nivelEfetivo = 1
  let capacidadeTotal = 0
  try {
    const stsFac = $app.findRecordsByFilter('career_state', 'career_id = {:c}', '', 1, 0, {
      c: careerId,
    })
    if (stsFac.length > 0) {
      // ATENÇÃO MEDIDA (sonda /rd/facility-probe2, 27/12/2026): neste PocketBase
      // `record.get('facilities_state')` devolve um ARRAY DE BYTES
      // ([123,34,99,102,100,...]), não objeto e não string. Por isso tanto
      // `typeof === 'object'` quanto `typeof === 'string'` davam falso e o mapa
      // ficava vazio. `getString()` devolve o JSON de verdade (163 chars neste
      // caso) — é a via correta, e é a que a rota /facilities/state já usava.
      const bruto = stsFac[0].getString('facilities_state')
      let mapa = {}
      if (bruto && bruto.trim() !== '') {
        const parsed = JSON.parse(bruto)
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) mapa = parsed
      }
      let soma = 0
      let qtd = 0
      for (const chave in mapa) {
        const lv = Number(mapa[chave])
        if (Number.isFinite(lv) && lv > 0) {
          soma += Math.min(5, Math.max(1, lv))
          qtd++
        }
      }
      capacidadeTotal = qtd
      if (qtd > 0) nivelEfetivo = soma / qtd
    }
  } catch (_) {
    // Sem facilities_state legível: mantém o piso conservador (nível 1) em vez
    // de inventar bônus. A diferença é que agora o dado existe e é lido.
  }

  // custo e teto disponíveis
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
        Number(st.get('cost_cap_spent') || 0) -
        Number(st.get('reserved_cost_cap') || 0)
    }
  } catch (_) {}

  const F = Math.min(1, Math.max(0, (nivelEfetivo - 1) / 4))
  const Q = 0.7 + 0.3 * F
  const penal = 0.1 * (1 - F)
  const fracFalha = Math.min(1, s.FAILURE + penal)
  const somaPos = s.EXCEPTIONAL + s.NORMAL + s.LIMITED + s.CONCEPT_ERROR
  const escala = somaPos > 0 ? Math.max(0, 1 - fracFalha) / somaPos : 0

  const dist = {
    EXCEPTIONAL: Math.round(s.EXCEPTIONAL * escala * 10000) / 10000,
    NORMAL: Math.round(s.NORMAL * escala * 10000) / 10000,
    LIMITED: Math.round(s.LIMITED * escala * 10000) / 10000,
    CONCEPT_ERROR: Math.round(s.CONCEPT_ERROR * escala * 10000) / 10000,
    FAILURE: Math.round(fracFalha * 10000) / 10000,
  }

  // potencial esperado (apenas informativo do resumo; o sorteio é no servidor)
  const esperado =
    (dist.EXCEPTIONAL * t.points.EXCEPTIONAL +
      dist.NORMAL * t.points.NORMAL +
      dist.LIMITED * t.points.LIMITED) *
    Q

  return c.json(200, {
    success: true,
    tier: tierId,
    strategy: estrategia,
    family: familia,
    attributes: atributos,
    cost: t.cost,
    rounds: t.rounds,
    facility_level_effective: Math.round(nivelEfetivo * 100) / 100,
    facility_count: capacidadeTotal,
    quality_factor: Math.round(Q * 10000) / 10000,
    distribution: dist,
    expected_points: Math.round(esperado * 100) / 100,
    cash_free: caixaLivre,
    cap_free: tetoLivre,
    affordable: caixaLivre >= t.cost && tetoLivre >= t.cost,
    note: 'O sorteio é resolvido no servidor no momento da conclusão. Este resumo não grava nada.',
  })
})

// ============================================================================
// POST /backend/v1/rd/v2/cancel-project — CANCELAR projeto V2 (RD-V2-CANCEL-01)
// ============================================================================
//
// POR QUE ESTA ROTA EXISTE (27/12/2026)
// -------------------------------------
// O `propose-project` reserva caixa e teto e cria o projeto. A única irmã dele
// era `spec-release`. NÃO havia como desfazer: o `/rd/cancel` do caminho legado
// recusa projeto V2 porque espera o próprio ledger de reserva (chave RD_RESERVE
// _…_legacy), e o V2 usa `reserved_cash` direto no career_state.
//
// Efeito prático medido: contratar um projeto V2 deixava o dinheiro reservado
// PARA SEMPRE, sem nenhuma tela para reverter — inclusive se o projeto ficasse
// parado (que era o caso antes do gatilho automático de GP).
//
// O QUE ESTA ROTA FAZ
// -------------------
//  1. Só dono da carreira (ou admin).
//  2. Só projeto `rd_engine = 'v2'` — projeto legado continua com o /rd/cancel.
//  3. Só em RESERVED ou RESEARCHING. Projeto já DESIGNED concluiu a pesquisa e
//     tem resultado técnico materializado; cancelá-lo apagaria valor real. Para
//     esse caso a resposta diz o motivo, não finge cancelar.
//  4. Devolve a reserva do que NÃO foi consumido: `reserved_cash` e
//     `reserved_cost_cap` são reduzidos pelo valor do projeto, limitado ao que
//     ainda está reservado (nunca negativo).
//  5. O que já foi consumido (parcelas pagas, em `spent_cash`) NÃO volta: o
//     trabalho de P&D já foi feito e cobrado. Cancelar não é reembolso total.
//  6. Receipt de devolução com chave determinística (idempotente): chamar duas
//     vezes não devolve duas vezes.
//  7. Tudo em UMA transação.
routerAdd('POST', '/backend/v1/rd/v2/cancel-project', (c) => {
  const auth = c.auth
  if (!auth) throw new UnauthorizedError('Usuário não autenticado.')

  const body = c.requestInfo().body || {}
  const careerId = String(body.career_id || '')
  const projectId = String(body.project_id || '')
  const motivo = String(body.reason || 'Cancelado pelo jogador').slice(0, 300)

  if (!careerId || !projectId) {
    throw new BadRequestError('career_id e project_id são obrigatórios.')
  }

  const carreira = $app.findRecordById('careers', careerId)
  const dono = carreira.getString('user_id')
  const papel = String(auth.get('role') || '').toUpperCase()
  const ehAdmin = papel === 'SUPERADMIN' || papel === 'ADMIN'
  if (dono !== auth.id && !ehAdmin) {
    throw new ForbiddenError('Acesso não autorizado a esta carreira.')
  }

  const projeto = $app.findRecordById('rd_projects', projectId)
  if (projeto.getString('career_id') !== careerId) {
    throw new BadRequestError('O projeto não pertence a esta carreira.')
  }
  if (String(projeto.getString('rd_engine') || '') !== 'v2') {
    throw new BadRequestError(
      'Este projeto é do motor legado. Use /backend/v1/rd/cancel — o cancelamento ' +
        'V2 só vale para projetos com rd_engine = v2.',
    )
  }

  const statusCanon = String(projeto.getString('status_canonical') || '')
  if (statusCanon === 'CANCELLED') {
    return c.json(200, { ok: true, alreadyCancelled: true, refunded: 0 })
  }
  if (statusCanon !== 'RESERVED' && statusCanon !== 'RESEARCHING') {
    throw new BadRequestError(
      'Só é possível cancelar projeto em RESERVED ou RESEARCHING. Este está em ' +
        statusCanon +
        '. Projeto em DESIGNED já concluiu a pesquisa e tem resultado técnico — ' +
        'a pesquisa feita não é reversível.',
    )
  }

  const custo = Number(projeto.get('cost') || 0)
  const consumido = Number(projeto.get('spent_cash') || 0)
  const aDevolver = Math.max(0, custo - consumido)
  const receiptKey = 'RD_V2_CANCEL_' + careerId + '_' + projectId

  let devolvido = 0
  $app.runInTransaction(function (txApp) {
    const sts = txApp.findRecordsByFilter('career_state', 'career_id = {:c}', '', 1, 0, {
      c: careerId,
    })
    if (sts.length === 0) throw new BadRequestError('Estado da carreira não encontrado.')
    const st = sts[0]

    // Idempotência: a devolução acontece uma vez só.
    const jaFeito = txApp.findRecordsByFilter(
      'career_receipts',
      'idempotency_key = {:k}',
      '',
      1,
      0,
      { k: receiptKey },
    )
    if (jaFeito.length > 0) return

    const resCash = Number(st.get('reserved_cash') || 0)
    const resCap = Number(st.get('reserved_cost_cap') || 0)
    // Nunca devolve mais do que está reservado, nem fica negativo.
    devolvido = Math.min(aDevolver, resCash)

    st.set('reserved_cash', Math.max(0, resCash - devolvido))
    st.set('reserved_cost_cap', Math.max(0, resCap - Math.min(aDevolver, resCap)))
    txApp.save(st)

    const p = txApp.findRecordById('rd_projects', projectId)
    p.set('status_canonical', 'CANCELLED')
    p.set('status', 'CANCELLED')
    p.set('cancelled_reason', motivo)
    p.set('released_cash', devolvido)
    p.set('released_cap', Math.min(aDevolver, resCap))

    let hist = []
    try {
      const a = JSON.parse(String(p.get('state_history') || '[]'))
      hist = Array.isArray(a) ? a : []
    } catch (_) {
      hist = []
    }
    hist.push({
      state: 'CANCELLED',
      at: new Date().toISOString(),
      note:
        'Cancelado pelo jogador. Devolvido $' +
        (devolvido / 1000000).toFixed(2) +
        'M (de $' +
        (custo / 1000000).toFixed(2) +
        'M; $' +
        (consumido / 1000000).toFixed(2) +
        'M já consumidos não voltam).',
    })
    p.set('state_history', hist)
    txApp.save(p)

    // Recibo de devolução — chave determinística, dinheiro rastreado.
    const rc = txApp.findCollectionByNameOrId('career_receipts')
    const rec = new Record(rc)
    rec.set('career_id', careerId)
    rec.set('user_id', dono)
    rec.set('action_type', 'FINANCE_RELEASE')
    rec.set('idempotency_key', receiptKey)
    rec.set('status', 'EXECUTED')
    rec.set('payload', {
      source: 'RD_V2_CANCEL',
      careerId: careerId,
      projectId: projectId,
      cost: custo,
      consumed: consumido,
      refunded: devolvido,
      reason: motivo,
      executedAt: new Date().toISOString(),
    })
    txApp.save(rec)
  })

  const fresco = $app.findRecordById('rd_projects', projectId)
  return c.json(200, {
    ok: true,
    project_id: projectId,
    status: String(fresco.getString('status_canonical') || ''),
    refunded_cash: devolvido,
    consumed_not_refunded: consumido,
    receipt_key: receiptKey,
  })
})

// ============================================================================
// POST /backend/v1/rd/v2/propose-project — contratação com ALLOWLIST
// ============================================================================
routerAdd('POST', '/backend/v1/rd/v2/propose-project', (c) => {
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

  if (!flag('RD_V2_TECH_ENGINE_ENABLED')) {
    throw new ForbiddenError(
      'A contratação V2 pelo módulo de Projetos está desligada (RD_V2_TECH_ENGINE_ENABLED=false). ' +
        'A aba mantém o caminho legado.',
    )
  }

  const body = c.requestInfo().body || {}

  // ALLOWLIST: só estes campos são aceitos. Qualquer outro é RECUSADO pelo nome,
  // e não ignorado em silêncio — inclusive sinônimos de custo/prazo.
  const PERMITIDOS = [
    'career_id',
    'family',
    'attributes',
    'predecessor_specification_id',
    'tier',
    'risk_strategy',
    'name',
  ]
  for (const chave in body) {
    if (PERMITIDOS.indexOf(chave) < 0) {
      throw new BadRequestError(
        'Campo não permitido na contratação: "' +
          chave +
          '". O servidor define custo, prazo, pontos e sorteio. ' +
          'Campos aceitos: ' +
          PERMITIDOS.join(', ') +
          '.',
      )
    }
  }

  const careerId = String(body.career_id || '')
  if (!careerId) throw new BadRequestError('career_id é obrigatório.')

  const carreira = $app.findRecordById('careers', careerId)
  const dono = carreira.getString('user_id')
  const papel = String(auth.get('role') || '').toUpperCase()
  if (dono !== auth.id && papel !== 'SUPERADMIN' && papel !== 'ADMIN') {
    throw new ForbiddenError('Acesso não autorizado a esta carreira.')
  }

  const tierId = String(body.tier || '').toUpperCase()
  const estrategia = String(body.risk_strategy || 'EQUILIBRADA').toUpperCase()
  const familia = String(body.family || '')
  const atributos = Array.isArray(body.attributes) ? body.attributes : []

  const TIERS = {
    T1: { cost: 2000000, rounds: 2 },
    T2: { cost: 5000000, rounds: 4 },
    T3: { cost: 9000000, rounds: 6 },
  }
  const t = TIERS[tierId]
  if (!t) throw new BadRequestError('Tier inválido: use T1, T2 ou T3.')
  if (['CONSERVADORA', 'EQUILIBRADA', 'AGRESSIVA'].indexOf(estrategia) < 0) {
    throw new BadRequestError('Estratégia inválida.')
  }

  const FAMILIAS = {
    assoalho: ['aeroDownforce', 'aeroEfficiency'],
    difusor_traseiro: ['aeroDownforce', 'aeroEfficiency'],
    asa_dianteira: ['aeroDownforce', 'aeroEfficiency'],
    asa_traseira: ['aeroDownforce', 'aeroEfficiency'],
    freios: ['brakingPerformance', 'thermalManagement'],
    transmissao: ['chassisReliability', 'brakingPerformance'],
    laterais_radiadores: ['thermalManagement', 'aeroEfficiency'],
    suspensao: ['mechanicalGrip', 'chassisBalance'],
  }
  const permitidosAtr = FAMILIAS[familia]
  if (!permitidosAtr) throw new BadRequestError('Família física inválida: ' + familia)
  for (let i = 0; i < atributos.length; i++) {
    if (permitidosAtr.indexOf(String(atributos[i])) < 0) {
      throw new BadRequestError(
        'Atributo ' + atributos[i] + ' incompatível com a família ' + familia + '.',
      )
    }
  }

  // predecessor: se enviado, tem de existir e ser da MESMA família
  if (body.predecessor_specification_id) {
    const pred = $app.findRecordsByFilter(
      'component_specifications',
      'career_id = {:c} && specification_id = {:s}',
      '',
      1,
      0,
      { c: careerId, s: String(body.predecessor_specification_id) },
    )
    if (pred.length === 0) {
      throw new BadRequestError('Especificação predecessora não encontrada nesta carreira.')
    }
    if (String(pred[0].getString('component_type')) !== familia) {
      throw new BadRequestError(
        'A especificação predecessora é de outra família (' +
          pred[0].getString('component_type') +
          ').',
      )
    }
  }

  const teamId = carreira.getString('managed_team_id') || ''
  const seasonYear = Math.floor(Number(carreira.get('current_year') || 0))
  if (!teamId || !seasonYear) {
    throw new BadRequestError('Carreira sem equipe gerenciada ou temporada definida.')
  }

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
    rec.set('name', String(body.name || 'P&D ' + familia + ' ' + tierId).slice(0, 120))
    rec.set('category', familia)
    rec.set('cost', t.cost)
    rec.set('duration_rounds', t.rounds)
    rec.set('rounds_remaining', t.rounds)
    rec.set('status', 'IN_PROGRESS')
    rec.set('status_canonical', 'RESERVED')
    rec.set('target_attributes', JSON.stringify(atributos))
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
    rec.set('result_detail', {
      v2_engine: {
        config_version: 1,
        tier: tierId,
        strategy: estrategia,
        family: familia,
        predecessor_specification_id: body.predecessor_specification_id
          ? String(body.predecessor_specification_id)
          : null,
      },
    })
    txApp.save(rec)
    criado = {
      id: rec.id,
      tier: tierId,
      cost: t.cost,
      rounds: t.rounds,
      strategy: estrategia,
      family: familia,
      attributes: atributos,
    }
  })

  return c.json(200, { ok: true, project: criado })
})

// ============================================================================
// REMOVIDO: liberação/arquivamento agora vive em rd_v2_sport_resolver.js
// (mesma rota). O build recusa duas rotas com o mesmo caminho.
//
// ==== FIM DO ARQUIVO ====
/*
// ============================================================================
// A liberação/arquivamento REAL passou a viver em rd_v2_sport_resolver.js
// (mesma rota /rd/v2/spec-release). Este bloco foi removido para não haver
// duas rotas com o mesmo caminho — o build recusa rota duplicada.
// Histórico: aqui havia um stub que apenas respondia `available: false`.
  const auth = c.auth
  if (!auth) throw new UnauthorizedError('Usuário não autenticado.')

  const body = c.requestInfo().body || {}

  // Sem contrato autorizado para alterar release_state (é campo append-only de
  // engenharia e a política industrial não está definida para isso), a ação é
  // DECLARADA INDISPONÍVEL — em vez de inventar uma regra.
  const PERMITIDOS = ['career_id', 'specification_id', 'action']
  for (const chave in body) {
    if (PERMITIDOS.indexOf(chave) < 0) {
      throw new BadRequestError('Campo não permitido: "' + chave + '".')
    }
  }

  return c.json(200, {
    ok: false,
    available: false,
    reason:
      'A liberação e o arquivamento de especificações dependem de política industrial ' +
      'ainda não homologada. Nada foi alterado e o histórico append-only foi preservado.',
    depends_on: 'politica-industrial-release-state',
  })
})
*/
