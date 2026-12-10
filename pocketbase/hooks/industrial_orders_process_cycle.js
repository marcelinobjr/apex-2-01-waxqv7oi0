// pocketbase/hooks/industrial_orders_process_cycle.js
// APEX 2.01 — MISSÃO 5 (10/12/2026): CICLO PRODUTIVO TRANSACIONAL POR GP.
//
// POST /backend/v1/engineering/industrial-orders/process-cycle
//
// CORREÇÃO CRÍTICA MEDIDA NESTA MISSÃO:
// A rota chamava `buildIndustrialCycleCore()` esperando que a função de nível de
// arquivo de industrial_cycle_core.js fosse visível dentro do handler. NÃO é: o
// PocketBase avalia os callbacks em um POOL DE VM SEPARADO do que carrega os
// arquivos (hooks_guide §2). Resultado medido nos logs de produção:
//   ReferenceError: buildIndustrialCycleCore is not defined
// em 100% das chamadas — o ciclo produtivo NUNCA funcionou por este caminho.
//
// A ponte correta é o globalThis, que atravessa os pools (é o mesmo mecanismo de
// routerAdd/cronAdd/$app). industrial_cycle_core.js registra
// `globalThis.buildIndustrialCycleCore` e esta rota o consome. Núcleo único, sem
// duplicação de lógica de produção.
//
// Esta rota mantém SOMENTE autenticação, gate, validação de entrada e
// autorização/isolamento entre carreiras. Toda a produção — proteções temporais,
// idempotência, entrega física e recibo definitivo — é do núcleo, executada
// DENTRO de $app.runInTransaction (rollback integral em qualquer falha).

routerAdd('POST', '/backend/v1/engineering/industrial-orders/process-cycle', (c) => {
  const OPERATION_DISABLED_MSG =
    'O processamento do ciclo produtivo está DESATIVADO nesta temporada: nenhuma operação ' +
    'industrial real é aceita enquanto a Engenharia V2 permanecer desativada ' +
    '(INDUSTRIAL_ORDERS_ENABLED=false).'

  function industrialEnabled() {
    const flag = String($os.getenv('INDUSTRIAL_ORDERS_ENABLED') || 'false')
      .trim()
      .toLowerCase()
    return flag === 'true' || flag === '1'
  }
  function loadCareer(app, cid, uid) {
    const career = app.findRecordById('careers', cid)
    if (!career || career.get('user_id') !== uid) {
      throw new ForbiddenError('Acesso não autorizado a esta carreira.')
    }
    return career
  }

  const authRecord = c.auth
  if (!authRecord) throw new UnauthorizedError('Usuário não autenticado.')
  const userId = authRecord.id
  const body = c.requestInfo().body || {}
  const careerId = String(body.career_id || '').trim()
  const teamId = String(body.team_id || '').trim()
  const seasonYear = Math.floor(Number(body.season_year || 0))
  const gpId = String(body.gp_id || '')
    .trim()
    .toUpperCase()

  if (!careerId) throw new BadRequestError('career_id é obrigatório.')
  if (!teamId) throw new BadRequestError('team_id é obrigatório.')
  if (!Number.isInteger(seasonYear) || seasonYear <= 0) {
    throw new BadRequestError('season_year deve ser um ano inteiro válido.')
  }
  if (!gpId) throw new BadRequestError('gp_id é obrigatório (identificador canônico do GP).')

  // GATE — o cliente NUNCA pode invocar o avanço da produção arbitrariamente.
  if (!industrialEnabled()) {
    throw new BadRequestError(OPERATION_DISABLED_MSG)
  }

  const career = loadCareer($app, careerId, userId)
  if (String(career.get('managed_team_id') || '') !== teamId) {
    throw new ForbiddenError(
      'Equipe não autorizada para o ciclo produtivo industrial: somente a equipe gerenciada.',
    )
  }
  if (Number(career.get('current_year') || 0) !== seasonYear) {
    throw new BadRequestError(
      'Temporada informada não é a temporada operacional da carreira (' +
        Number(career.get('current_year') || 0) +
        ').',
    )
  }

  // Núcleo compartilhado, publicado em industrial_cycle_core.js via globalThis.
  const buildCore = globalThis.buildIndustrialCycleCore
  if (typeof buildCore !== 'function') {
    throw new BadRequestError(
      'Núcleo do ciclo industrial indisponível nesta instância (industrial_cycle_core.js não ' +
        'publicou buildIndustrialCycleCore). Processamento RECUSADO — nenhum ponto é ' +
        'consumido e nenhuma unidade é movimentada.',
    )
  }
  const core = buildCore()

  let response = null
  $app.runInTransaction(function (txApp) {
    const result = core.processIndustrialCycle(txApp, {
      careerId: careerId,
      teamId: teamId,
      seasonYear: seasonYear,
      gpId: gpId,
      userId: userId,
    })
    response = { ok: true, idempotent: result.idempotent }
    if (result.idempotent) {
      response.noopReason = result.noopReason
    } else {
      response.officialEventId = result.officialEventId
      response.homologation = result.homologation
      response.officialClosedAt = result.officialClosedAt
      response.temporalProtections = result.temporalProtections
      response.capacityProvenance = result.capacityProvenance
    }
    response.receipt = result.receipt
    response.orders = result.orders
  })

  return c.json(200, response)
})
