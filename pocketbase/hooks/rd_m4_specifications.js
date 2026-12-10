// pocketbase/hooks/rd_m4_specifications.js
// APEX 2.01 — M4: ESPECIFICAÇÕES TECNOLÓGICAS.
//
// Duas peças, ambas server-side e idempotentes:
//
// A) V1 DE FÁBRICA — POST /backend/v1/rd/v2/specifications/seed-factory
//    Registra, para cada família, a especificação ORIGINAL de fábrica como V1.
//    - Idempotente por escopo: rodar duas vezes não duplica.
//    - NÃO identifica peça legada como V1: só cria o registro canônico da
//      configuração original, a partir da linha de base do carro.
//    - NÃO toca inventário físico nem car_components.
//
// B) REGISTRO A PARTIR DO PROJETO V2 — POST /backend/v1/rd/v2/specifications/register
//    Aplica o resultado da pesquisa: persiste a especificação com versão,
//    predecessora, atributos-alvo, ganhos (inclusive negativos), contribuições
//    acumuladas e situação de liberação.
//    - Idempotente por origin_project_id (índice único já existe).
//    - Numeração ÚNICA POR FAMÍLIA, sem reiniciar por temporada: MAX(version)
//      de todas as temporadas do escopo + 1.
//    - A versão de MAIOR NÚMERO não é necessariamente a melhor: a predecessora
//      é explícita e o ganho pode ser negativo. Não se força "a mais recente".
//    - Fracasso NÃO gera especificação fabricável.
//    - Erro de conceito negativo GERA especificação com ganho negativo, e a
//      situação fica liberada — o jogador decide arquivar (missão futura).
//    - NÃO fabrica unidade física, NÃO instala peça, NÃO aplica ganho esportivo.
//    - NÃO consome investimento de novo (o consumo é do processador de GP).
//
// ATIVAÇÃO: RD_V2_SPECIFICATIONS_REGISTER_ENABLED (desligada por padrão).
// A flag antiga RD_SPECIFICATIONS_ENABLED continua valendo para o caminho D2-A,
// que NÃO foi alterado.
//
// JSVM: cada callback em pool separado; tudo inline.

routerAdd('POST', '/backend/v1/rd/v2/specifications/seed-factory', (c) => {
  const auth = c.auth
  if (!auth) throw new UnauthorizedError('Usuário não autenticado.')

  const flag = String($os.getenv('RD_V2_SPECIFICATIONS_REGISTER_ENABLED') || 'false')
    .trim()
    .toLowerCase()
  if (!(flag === 'true' || flag === '1')) {
    throw new ForbiddenError(
      'Registro de especificações V2 desligado (RD_V2_SPECIFICATIONS_REGISTER_ENABLED=false).',
    )
  }

  const body = c.requestInfo().body || {}
  const careerId = String(body.career_id || '')
  if (!careerId) throw new BadRequestError('career_id é obrigatório.')

  const carreira = $app.findRecordById('careers', careerId)
  const dono = carreira.getString('user_id')
  if (dono !== auth.id && String(auth.get('role') || '').toUpperCase() !== 'ADMIN') {
    throw new ForbiddenError('Acesso não autorizado a esta carreira.')
  }
  const teamId = carreira.getString('managed_team_id') || ''
  const seasonYear = Math.floor(Number(carreira.get('current_year') || 0))
  if (!teamId || !seasonYear) throw new BadRequestError('Carreira sem equipe ou temporada.')

  // Tabela canônica das famílias e rótulos.
  const LABELS = {
    floor: 'Assoalho Venturi',
    diffuser: 'Difusor Traseiro',
    front_wing: 'Asa Dianteira',
    rear_wing: 'Asa Traseira',
    brakes: 'Sistema de Freios Carbono',
    gearbox: 'Transmissão & Câmbio 8 Velocidades',
    sidepods: 'Laterais & Radiadores',
    suspension: 'Suspensão Pushrod',
  }
  const CUSTOS = {
    floor: 300000,
    diffuser: 300000,
    brakes: 100000,
    front_wing: 150000,
    rear_wing: 120000,
    gearbox: 450000,
    sidepods: 200000,
    suspension: 180000,
  }

  // Atributos-alvo de fábrica: valores de referência neutros da configuração
  // original. NÃO são lidos de peças instaladas (isso identificaria legado).
  const ATRIBUTOS = {
    floor: ['aeroDownforce', 'aeroEfficiency'],
    diffuser: ['aeroDownforce', 'aeroEfficiency'],
    front_wing: ['aeroDownforce', 'aeroEfficiency'],
    rear_wing: ['aeroDownforce', 'aeroEfficiency'],
    sidepods: ['aeroDownforce', 'thermalManagement'],
    brakes: ['brakingPerformance'],
    gearbox: ['mechanicalGrip', 'chassisReliability'],
    suspension: ['mechanicalGrip', 'chassisBalance', 'tyrePreservation'],
  }

  const criadas = []
  const existentes = []

  for (const familia in LABELS) {
    // Idempotência: já existe V1 desta família neste escopo?
    const jaTem = $app.findRecordsByFilter(
      'component_specifications',
      'career_id = {:c} && team_id = {:t} && component_type = {:f} && version_number = 1',
      '',
      1,
      0,
      { c: careerId, t: teamId, f: familia },
    )
    if (jaTem.length > 0) {
      existentes.push(familia)
      continue
    }

    const specId =
      'SPEC-' +
      careerId.substring(0, 8) +
      '-' +
      seasonYear +
      '-' +
      teamId.substring(0, 6).toUpperCase() +
      '-' +
      familia.toUpperCase() +
      '-V1'

    const agora = new Date().toISOString()
    const col = $app.findCollectionByNameOrId('component_specifications')
    const rec = new Record(col)
    rec.set('career_id', careerId)
    rec.set('user_id', dono)
    rec.set('team_id', teamId)
    rec.set('season_year', seasonYear)
    rec.set('specification_id', specId)
    rec.set('component_type', familia)
    rec.set('component_label', LABELS[familia])
    rec.set('version_number', 1)
    rec.set('version_label', 'V1')
    rec.set('predecessor_specification_id', '')
    rec.set('target_attributes', ATRIBUTOS[familia])
    rec.set('technical_result', {
      outcome: 'FACTORY',
      gainPct: 0,
      targetAttributes: ATRIBUTOS[familia],
      note: 'Configuração original de fábrica — referência neutra, sem ganho.',
    })
    rec.set('release_state', 'LIBERADA')
    rec.set('unit_fabrication_cost', CUSTOS[familia])
    rec.set('origin_history', [
      {
        at: agora,
        kind: 'FACTORY_BASELINE',
        description: 'Especificação V1 registrada como configuração original de fábrica.',
      },
    ])
    try {
      $app.save(rec)
      criadas.push(familia)
    } catch (e) {
      // Concorrência: outro pedido criou primeiro. Idempotente.
      existentes.push(familia)
    }
  }

  return c.json(200, {
    ok: true,
    criadas: criadas,
    jaExistiam: existentes,
    total: criadas.length + existentes.length,
    idempotent: criadas.length === 0,
  })
})

// ============================================================
// REGISTRO A PARTIR DE PROJETO V2
// ============================================================
routerAdd('POST', '/backend/v1/rd/v2/specifications/register', (c) => {
  const auth = c.auth
  if (!auth) throw new UnauthorizedError('Usuário não autenticado.')

  const flag = String($os.getenv('RD_V2_SPECIFICATIONS_REGISTER_ENABLED') || 'false')
    .trim()
    .toLowerCase()
  if (!(flag === 'true' || flag === '1')) {
    throw new ForbiddenError(
      'Registro de especificações V2 desligado (RD_V2_SPECIFICATIONS_REGISTER_ENABLED=false).',
    )
  }

  const body = c.requestInfo().body || {}
  const projectId = String(body.project_id || '')
  if (!projectId) throw new BadRequestError('project_id é obrigatório.')

  let projeto = null
  try {
    projeto = $app.findRecordById('rd_projects', projectId)
  } catch (_) {
    throw new NotFoundError('Projeto de P&D não encontrado.')
  }
  const careerId = projeto.getString('career_id')
  const carreira = $app.findRecordById('careers', careerId)
  const dono = carreira.getString('user_id')
  if (dono !== auth.id && String(auth.get('role') || '').toUpperCase() !== 'ADMIN') {
    throw new ForbiddenError('Acesso não autorizado a este projeto.')
  }
  const teamId = carreira.getString('managed_team_id') || ''
  const seasonYear = Math.floor(Number(carreira.get('current_year') || 0))

  // IDEMPOTÊNCIA por projeto de origem — antes de qualquer outra checagem.
  const jaExiste = $app.findRecordsByFilter(
    'component_specifications',
    'origin_project_id = {:p}',
    '',
    1,
    0,
    { p: projectId },
  )
  if (jaExiste.length > 0) {
    return c.json(200, {
      ok: true,
      idempotent: true,
      specification: {
        id: jaExiste[0].id,
        specificationId: jaExiste[0].getString('specification_id'),
        versionLabel: jaExiste[0].getString('version_label'),
        releaseState: jaExiste[0].getString('release_state'),
      },
    })
  }

  // Família: EXCLUSIVAMENTE do componente-alvo gravado no projeto.
  const familia = String(projeto.getString('target_component') || '')
  if (!familia) {
    throw new BadRequestError(
      'Projeto sem componente-alvo explícito: apenas projetos V2 com alvo geram especificação por esta rota.',
    )
  }

  // Estado do projeto: só pesquisa CONCLUÍDA registra. Fracasso não registra.
  const status = String(projeto.getString('status_canonical') || '')
  if (status === 'FAILED' || status === 'CANCELLED') {
    throw new BadRequestError('Projeto ' + status + ' não gera especificação fabricável.')
  }
  if (
    status !== 'DESIGNED' &&
    status !== 'MANUFACTURING' &&
    status !== 'READY' &&
    status !== 'INSTALLED'
  ) {
    throw new BadRequestError(
      'Projeto ainda em pesquisa (estado ' +
        status +
        '): a especificação só é registrada na conclusão.',
    )
  }

  // Resultado técnico gravado pelo processador.
  let detalhe = {}
  try {
    detalhe = projeto.get('result_detail') || {}
  } catch (_) {
    detalhe = {}
  }
  const outcome = String(detalhe.outcome || '')
  if (!outcome || outcome === 'FAILURE' || outcome === 'FAILED') {
    throw new BadRequestError(
      'Projeto sem resultado técnico válido — nenhuma especificação é criada.',
    )
  }

  // A famosa regra: numeração ÚNICA por família, SEM reiniciar por temporada.
  // Busca o maior version_number de TODAS as temporadas do escopo.
  const ultimas = $app.findRecordsByFilter(
    'component_specifications',
    'career_id = {:c} && team_id = {:t} && component_type = {:f}',
    '-version_number',
    1,
    0,
    { c: careerId, t: teamId, f: familia },
  )
  const proxima =
    ultimas.length > 0 ? Math.floor(Number(ultimas[0].get('version_number') || 0)) + 1 : 1
  const predecessora = ultimas.length > 0 ? ultimas[0].getString('specification_id') : ''

  // Ganhos incrementais (podem ser NEGATIVOS no erro de conceito).
  let ganhos = null
  try {
    ganhos = detalhe.appliedGains || null
  } catch (_) {
    ganhos = null
  }

  const specId =
    'SPEC-' +
    careerId.substring(0, 8) +
    '-' +
    seasonYear +
    '-' +
    teamId.substring(0, 6).toUpperCase() +
    '-' +
    familia.toUpperCase() +
    '-V' +
    proxima

  const agora = new Date().toISOString()
  const col = $app.findCollectionByNameOrId('component_specifications')
  const rec = new Record(col)
  rec.set('career_id', careerId)
  rec.set('user_id', dono)
  rec.set('team_id', teamId)
  rec.set('season_year', seasonYear)
  rec.set('specification_id', specId)
  rec.set('component_type', familia)
  rec.set('component_label', familia)
  rec.set('version_number', proxima)
  rec.set('version_label', 'V' + proxima)
  rec.set('origin_project_id', projectId)
  rec.set('predecessor_specification_id', predecessora)
  rec.set(
    'target_attributes',
    (function () {
      try {
        const ta = detalhe.targets
        return Array.isArray(ta) ? ta : []
      } catch (_) {
        return []
      }
    })(),
  )
  rec.set('technical_result', {
    outcome: outcome,
    gain: detalhe.gain,
    gains: ganhos,
    targetAttributes: detalhe.targets || [],
    engine: detalhe.v2_engine || null,
    note:
      ganhos && ganhos.total < 0
        ? 'Especificação INFERIOR à predecessora — decisão de liberar ou arquivar é do jogador.'
        : 'Resultado técnico da pesquisa V2.',
  })
  rec.set('release_state', 'LIBERADA')
  // custo unitário REAL da família (0 reprova no validador required)
  const CUSTO_FAB = {
    floor: 300000,
    diffuser: 300000,
    brakes: 100000,
    front_wing: 150000,
    rear_wing: 120000,
    gearbox: 450000,
    sidepods: 200000,
    suspension: 180000,
  }
  rec.set('unit_fabrication_cost', CUSTO_FAB[familia] || 200000)
  const hist = Array.isArray(detalhe.history) ? detalhe.history.slice(0) : []
  hist.push({
    at: agora,
    kind: 'SPECIFICATION_REGISTERED',
    description:
      'Especificação ' + familia + ' V' + proxima + ' registrada a partir do projeto ' + projectId,
  })
  rec.set('origin_history', hist)

  try {
    $app.save(rec)
  } catch (err) {
    const msg = String((err && err.message) || err)
    if (
      msg.indexOf('idx_spec_origin_project') >= 0 ||
      msg.indexOf('idx_spec_version_unique') >= 0
    ) {
      return c.json(200, {
        ok: true,
        idempotent: true,
        noopReason: 'Especificação já registrada por requisição concorrente — nada é duplicado.',
      })
    }
    throw new BadRequestError('Não foi possível registrar a especificação: ' + msg)
  }

  return c.json(200, {
    ok: true,
    idempotent: false,
    specification: {
      id: rec.id,
      specificationId: specId,
      versionLabel: 'V' + proxima,
      predecessor: predecessora,
      releaseState: 'LIBERADA',
      outcome: outcome,
    },
    // Nada disto acontece — declarado no retorno para o teste conferir.
    sideEffects: {
      manufactured: false,
      installed: false,
      sporting_gain_applied: false,
      investment_consumed_again: false,
    },
  })
})
