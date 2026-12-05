// pocketbase/hooks/rd_specifications_register.js
// APEX 2.01 — Engenharia V2, Etapa D2-B1: ROTA /backend/v1/rd/specifications/register
//
// Derivação INTEGRAL pelo backend (o cliente NUNCA fornece resultado técnico,
// família final, versão ou custo):
//  - carreira/equipe: de careers (dono da carreira) e careers.managed_team_id;
//  - família: de rd_projects.target_component (validada contra a categoria
//    técnica do projeto); projeto legado sem alvo = rejeitado com erro pt-BR;
//  - temporada: de careers.current_year;
//  - especificação predecessora: da especificação anterior da MESMA família
//    no MESMO escopo (carreira+equipe+temporada), quando comprovada;
//  - número da nova versão: MAX(version_number) do escopo + 1 (índice único
//    0126 como última linha de defesa);
//  - custo unitário canônico: tabela de fabricação (economyComponentCosts —
//    floor/diffuser 300k, brakes 100k, front_wing 150k, rear_wing 120k,
//    gearbox 450k, sidepods 200k, suspension 180k);
//  - resultado técnico: de rd_projects.result_detail (somente conclusão
//    bem-sucedida EXCELLENT/NORMAL/POOR em estado liberável).
//
// Reutiliza (não duplica) o mecanismo de persistência da D2-A
// (/backend/v1/engineering/specifications/register): mesma coleção
// component_specifications, mesma semântica de idempotência por
// origin_project_id, mesma composição de specification_id e histórico.
//
// GATE: o novo modelo só é acionável com RD_SPECIFICATIONS_ENABLED ativa no
// backend (variável de ambiente, default 'false' — o cliente não contorna).
//
// RESTRIÇÃO DA JSVM: cada callback executa em pool separado — toda função,
// constante e tabela vive DENTRO do corpo do callback.

routerAdd('POST', '/backend/v1/rd/specifications/register', (c) => {
  // --- constantes e helpers (DENTRO do callback por exigência da JSVM) ---
  const RD_SPECIFICATIONS_DISABLED_MESSAGE =
    'O novo modelo de especificações técnicas ainda não está ativo nesta temporada.'

  function isRdSpecificationsEnabled() {
    const raw = $os.getenv('RD_SPECIFICATIONS_ENABLED')
    if (raw === undefined || raw === null) return false
    const value = String(raw).trim().toLowerCase()
    return value === '1' || value === 'true' || value === 'yes' || value === 'on'
  }

  // Custos canônicos de fabricação aprovados (APEX 2.01 — economyComponentCosts).
  const FABRICATION_COSTS = {
    floor: 300000,
    diffuser: 300000,
    brakes: 100000,
    front_wing: 150000,
    rear_wing: 120000,
    gearbox: 450000,
    sidepods: 200000,
    suspension: 180000,
  }
  const LABELS = {
    floor: 'Assoalho Venturi',
    diffuser: 'Difusor Traseiro',
    brakes: 'Sistema de Freios Carbono',
    front_wing: 'Asa Dianteira',
    rear_wing: 'Asa Traseira',
    gearbox: 'Transmissão & Câmbio 8 Velocidades',
    sidepods: 'Laterais & Radiadores',
    suspension: 'Suspensão Pushrod',
  }
  const RD_TARGET_FAMILIES = [
    'floor',
    'diffuser',
    'brakes',
    'front_wing',
    'rear_wing',
    'gearbox',
    'sidepods',
    'suspension',
  ]
  const RD_FAMILY_ATTRIBUTES = {
    floor: ['aeroDownforce', 'aeroEfficiency'],
    diffuser: ['aeroDownforce', 'aeroEfficiency'],
    front_wing: ['aeroDownforce', 'aeroEfficiency'],
    rear_wing: ['aeroDownforce', 'aeroEfficiency'],
    sidepods: ['aeroDownforce', 'thermalManagement'],
    brakes: ['brakingPerformance'],
    gearbox: ['mechanicalGrip', 'chassisReliability'],
    suspension: ['mechanicalGrip', 'chassisBalance'],
  }
  const RD_CATEGORY_TARGETS = {
    aero: ['aeroDownforce', 'aeroEfficiency'],
    chassis: ['mechanicalGrip', 'chassisBalance'],
    braking: ['brakingPerformance'],
    tyre: ['tyrePreservation'],
    thermal: ['thermalManagement'],
    reliability: ['chassisReliability'],
  }
  const RELEASE_ALLOWED = ['DESIGNED', 'MANUFACTURING', 'READY', 'INSTALLED']

  function readStoredTargetComponent(value) {
    if (value === null || value === undefined) return null
    const raw = String(value).trim()
    if (raw === '') return null
    if (!RD_TARGET_FAMILIES.includes(raw)) return null
    return raw
  }

  function isFamilyCompatibleWithCategory(family, category) {
    const familyAttributes = RD_FAMILY_ATTRIBUTES[family] || []
    const categoryTargets = RD_CATEGORY_TARGETS[category] || []
    return familyAttributes.some((attr) => categoryTargets.includes(attr))
  }

  // --- gate de ativação (backend-authoritative) ---
  if (!isRdSpecificationsEnabled()) {
    throw new ForbiddenError(RD_SPECIFICATIONS_DISABLED_MESSAGE)
  }

  // --- execução ---
  const authRecord = c.auth
  if (!authRecord) {
    throw new UnauthorizedError('Usuário não autenticado.')
  }

  const body = c.requestInfo().body || {}
  // ÚNICO dado aceito do cliente: o projeto de P&D de origem. Todo o resto é
  // derivado de careers e rd_projects pelo servidor.
  const originProjectId = String(body.origin_project_id || '')
  if (!originProjectId) {
    throw new BadRequestError(
      'Registro de especificação incompleto: o projeto de P&D de origem é obrigatório.',
    )
  }

  // Projeto de origem precisa existir; a carreira e a equipe são derivadas DELE.
  let project = null
  try {
    project = $app.findRecordById('rd_projects', originProjectId)
  } catch (_) {
    throw new NotFoundError('Projeto de P&D de origem não encontrado.')
  }
  const careerId = project.getString('career_id')

  let career = null
  try {
    career = $app.findRecordById('careers', careerId)
  } catch (_) {
    throw new NotFoundError('Carreira do projeto de P&D não encontrada.')
  }
  const ownerId = career.getString('user_id')
  const role = String(authRecord.get('role') || '')
  const isAdmin = role === 'SUPERADMIN' || role === 'admin' || role === 'ADMIN'
  if (ownerId !== authRecord.id && !isAdmin) {
    throw new ForbiddenError('Acesso negado: esta especificação pertence a outra carreira/usuário.')
  }

  const teamId = career.getString('managed_team_id')
  const seasonYear = Math.floor(Number(career.get('current_year') || 0))
  if (!teamId || !seasonYear) {
    throw new BadRequestError(
      'Carreira sem equipe gerenciada ou temporada definida — especificação não pode ser derivada.',
    )
  }

  // Família: EXCLUSIVAMENTE do componente-alvo gravado no projeto (sem inferência).
  const family = readStoredTargetComponent(project.get('target_component'))
  if (!family) {
    throw new BadRequestError(
      'Projeto sem componente-alvo explícito gravado — apenas projetos do novo modelo (com componente-alvo definido na criação) geram especificação aqui.',
    )
  }
  const category = project.getString('category')
  if (!isFamilyCompatibleWithCategory(family, category)) {
    throw new BadRequestError(
      'Componente-alvo gravado no projeto é incompatível com a área de engenharia "' +
        category +
        '" — registro bloqueado pelo servidor.',
    )
  }

  // Estado de liberação canônico (mesma semântica de isSpecificationReleaseAllowed).
  const statusCanonical = project.getString('status_canonical')

  // Idempotência PRIMEIRO (mesma semântica da rota da D2-A): reprocessar a
  // conclusão do MESMO projeto não duplica.
  const existing = $app.findRecordsByFilter(
    'component_specifications',
    'origin_project_id = {:pid}',
    '',
    1,
    0,
    { pid: originProjectId },
  )
  if (existing.length > 0) {
    const rec = existing[0]
    return c.json(200, {
      ok: true,
      idempotent: true,
      noopReason: 'Projeto de origem já possui especificação registrada — nada é duplicado.',
      specification: {
        id: rec.id,
        specificationId: rec.getString('specification_id'),
        versionLabel: rec.getString('version_label'),
        releaseState: rec.getString('release_state'),
      },
    })
  }

  if (!RELEASE_ALLOWED.includes(statusCanonical)) {
    throw new BadRequestError(
      'Projeto não concluído com sucesso (estado ' +
        statusCanonical +
        ') — não gera especificação liberada para fabricação.',
    )
  }

  // Resultado técnico: preserva campos e semântica de result_detail do P&D.
  let resultDetail = {}
  try {
    resultDetail = project.get('result_detail') || {}
  } catch (_) {
    resultDetail = {}
  }
  const outcome = resultDetail.outcome
  if (outcome !== 'EXCELLENT' && outcome !== 'NORMAL' && outcome !== 'POOR') {
    throw new BadRequestError(
      'Projeto sem resultado técnico válido para gerar especificação (somente conclusão bem-sucedida: EXCELLENT, NORMAL ou POOR).',
    )
  }

  // Versão: independente por família; V1 é a especificação original de fábrica
  // (Etapa B1) — um projeto de P&D cria a PRÓXIMA versão, nunca sobrescreve.
  const familyRecords = $app.findRecordsByFilter(
    'component_specifications',
    'career_id = {:cid} && team_id = {:tid} && component_type = {:ct}',
    '-version_number',
    1,
    0,
    { cid: careerId, tid: teamId, ct: family },
  )
  let versionNumber = 1
  if (familyRecords.length > 0) {
    versionNumber = Math.floor(Number(familyRecords[0].get('version_number') || 0)) + 1
  }
  const versionLabel = 'V' + versionNumber

  // Alvo: string JSON ou array, como vem do registro (normalização local).
  let targetAttributes = []
  try {
    const ta = resultDetail.targets
    if (Array.isArray(ta)) targetAttributes = ta.filter((a) => typeof a === 'string')
  } catch (_) {
    targetAttributes = []
  }

  // Identificador canônico da D1: SPEC-{career8}-{season}-{TEAM6}-{FAMILY}-V{n}
  const specificationId =
    'SPEC-' +
    careerId.substring(0, 8) +
    '-' +
    seasonYear +
    '-' +
    teamId.substring(0, 6).toUpperCase() +
    '-' +
    family.toUpperCase() +
    '-V' +
    versionNumber

  const now = new Date().toISOString()
  const history = [
    {
      at: now,
      kind: 'PROJECT_COMPLETED',
      description:
        'Especificação ' +
        LABELS[family] +
        ' ' +
        versionLabel +
        ' originada do projeto de P&D concluído com sucesso.',
      originProjectId: originProjectId,
    },
    {
      at: now,
      kind: 'RELEASE_GRANTED',
      description: 'Liberação para fabricação concedida na conclusão do projeto.',
      originProjectId: originProjectId,
    },
  ]

  const collection = $app.findCollectionByNameOrId('component_specifications')
  const record = new Record(collection)
  record.set('career_id', careerId)
  record.set('user_id', ownerId)
  record.set('team_id', teamId)
  record.set('season_year', seasonYear)
  record.set('specification_id', specificationId)
  record.set('component_type', family)
  record.set('component_label', LABELS[family])
  record.set('version_number', versionNumber)
  record.set('version_label', versionLabel)
  record.set('origin_project_id', originProjectId)
  record.set(
    'predecessor_specification_id',
    familyRecords.length > 0 ? familyRecords[0].getString('specification_id') : '',
  )
  record.set('target_attributes', targetAttributes)
  record.set('technical_result', {
    outcome: outcome,
    gainPct: Number(resultDetail.gainPct || 0),
    targetAttributes: targetAttributes,
    appliedGains: resultDetail.appliedGains || undefined,
    riskStrategy: typeof resultDetail.strategy === 'string' ? resultDetail.strategy : undefined,
    raw: resultDetail,
  })
  record.set('release_state', 'LIBERADA')
  record.set('unit_fabrication_cost', FABRICATION_COSTS[family])
  record.set('origin_history', history)

  try {
    $app.save(record)
  } catch (err) {
    // Idempotência PELO BANCO: corrida com outra requisição que registrou a
    // mesma especificação primeiro (índices únicos) → no-op idempotente.
    const msg = String((err && err.message) || err)
    if (msg.includes('idx_spec_origin_project') || msg.includes('idx_spec_version_unique')) {
      return c.json(200, {
        ok: true,
        idempotent: true,
        noopReason: 'Especificação já registrada por requisição concorrente — nada é duplicado.',
      })
    }
    throw new BadRequestError('Não foi possível registrar a especificação técnica: ' + msg)
  }

  return c.json(200, {
    ok: true,
    idempotent: false,
    derived: {
      careerId: careerId,
      teamId: teamId,
      seasonYear: seasonYear,
      family: family,
      versionNumber: versionNumber,
      versionLabel: versionLabel,
      unitFabricationCost: FABRICATION_COSTS[family],
      predecessorSpecificationId:
        familyRecords.length > 0 ? familyRecords[0].getString('specification_id') : '',
    },
    specification: {
      id: record.id,
      specificationId: specificationId,
      versionLabel: versionLabel,
      releaseState: 'LIBERADA',
    },
  })
})
