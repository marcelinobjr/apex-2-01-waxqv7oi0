// pocketbase/hooks/component_specifications_router.js
// APEX 2.01 — Engenharia V2, Etapa D2-A: rota AUTORIZADA pelo servidor para
// registrar especificações técnicas de forma IDEMPOTENTE.
//
// A criação NUNCA é exposta como comando livre da interface do jogador:
// a coleção tem createRule/updateRule/deleteRule NULOS e a única porta de
// entrada é esta rota autenticada, que:
//  1. valida escopo (carreira/equipe/temporada/família) e DONO da carreira;
//  2. executa o plano canônico da D1 (idempotência por projeto de origem,
//     liberação permitida, resultado técnico) — mesma semântica de
//     planSpecificationFromProject em src/services/componentSpecificationRegistry.ts;
//  3. grava com $app.save (bypass das regras de API, com validação do modelo)
//     e conta com os índices únicos parciais do banco como última linha de
//     defesa da idempotência (requisições concorrentes/reprocessamento).
//
// NENHUM efeito colateral operacional nesta rodada: não debita caixa, não
// fabrica componente, não altera rd_projects nem car_components. A chamada
// automática na conclusão de pesquisas fica para a D2-B.

routerAdd('POST', '/backend/v1/engineering/specifications/register', (c) => {
  const authRecord = c.auth
  if (!authRecord) {
    throw new UnauthorizedError('Usuário não autenticado.')
  }

  const body = c.requestInfo().body || {}
  const careerId = String(body.career_id || '')
  const teamId = String(body.team_id || '')
  const seasonYear = Number(body.season_year || 0)
  const componentType = String(body.component_type || '')
  const originProjectId = String(body.origin_project_id || '')

  if (!careerId || !teamId || !componentType || !originProjectId || !seasonYear) {
    throw new BadRequestError(
      'Registro de especificação incompleto: carreira, equipe, temporada, família do componente e projeto de P&D de origem são obrigatórios.',
    )
  }

  const FAMILIES = [
    'floor',
    'diffuser',
    'brakes',
    'front_wing',
    'rear_wing',
    'gearbox',
    'sidepods',
    'suspension',
  ]
  if (!FAMILIES.includes(componentType)) {
    throw new BadRequestError(
      'Família de componente inválida: ' +
        componentType +
        '. Use uma das famílias canônicas não-PU (' +
        FAMILIES.join(', ') +
        ').',
    )
  }

  // Dono da carreira: a carreira precisa pertencer ao usuário autenticado.
  let career = null
  try {
    career = $app.findRecordById('careers', careerId)
  } catch (_) {
    throw new NotFoundError('Carreira não encontrada.')
  }
  const ownerId = career.getString('user_id')
  const role = String(authRecord.get('role') || '')
  const isAdmin = role === 'SUPERADMIN' || role === 'admin' || role === 'ADMIN'
  if (ownerId !== authRecord.id && !isAdmin) {
    throw new ForbiddenError('Acesso negado: esta especificação pertence a outra carreira/usuário.')
  }

  // Projeto de origem precisa existir e pertencer à mesma carreira.
  let project = null
  try {
    project = $app.findRecordById('rd_projects', originProjectId)
  } catch (_) {
    throw new NotFoundError('Projeto de P&D de origem não encontrado.')
  }
  if (project.getString('career_id') !== careerId) {
    throw new BadRequestError('Projeto de P&D de origem não pertence à carreira informada.')
  }

  // Estado de liberação canônico (mesma semântica de isSpecificationReleaseAllowed).
  const RELEASE_ALLOWED = ['DESIGNED', 'MANUFACTURING', 'READY', 'INSTALLED']
  const statusCanonical = project.getString('status_canonical')

  // Idempotência PRIMEIRO: reprocessar a conclusão do MESMO projeto não duplica
  // (consulta pelo origin_project_id — espelha findSpecificationByOriginProject da D1).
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

  // Resultado técnico: preserva campos e semântica de result_detail do P&D,
  // sem converter unidades (mesma semântica de extractSpecificationTechnicalResult).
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

  // Versão: independente por família; V1 é a especificação original de fábrica
  // (Etapa B1) — um projeto de P&D cria a PRÓXIMA versão, nunca sobrescreve.
  const familyRecords = $app.findRecordsByFilter(
    'component_specifications',
    'career_id = {:cid} && team_id = {:tid} && component_type = {:ct}',
    '-version_number',
    1,
    0,
    { cid: careerId, tid: teamId, ct: componentType },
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
  // (inline — o JSVM do PocketBase não compartilha declarações top-level com callbacks).
  const specificationId =
    'SPEC-' +
    careerId.substring(0, 8) +
    '-' +
    seasonYear +
    '-' +
    teamId.substring(0, 6).toUpperCase() +
    '-' +
    componentType.toUpperCase() +
    '-V' +
    versionNumber

  const now = new Date().toISOString()
  const history = [
    {
      at: now,
      kind: 'PROJECT_COMPLETED',
      description:
        'Especificação ' +
        LABELS[componentType] +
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
  record.set('component_type', componentType)
  record.set('component_label', LABELS[componentType])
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
  record.set('unit_fabrication_cost', FABRICATION_COSTS[componentType])
  record.set('origin_history', history)

  try {
    $app.save(record)
  } catch (err) {
    // Idempotência PELO BANCO: corrida com outra requisição que registrou a
    // mesma especificação primeiro (índices únicos parciais) → no-op idempotente.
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
    specification: {
      id: record.id,
      specificationId: specificationId,
      versionLabel: versionLabel,
      releaseState: 'LIBERADA',
    },
  })
})
